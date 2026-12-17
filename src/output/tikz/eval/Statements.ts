/*************************************************************
 *
 *  Copyright (c) 2026 Isao Sonobe <sonoisa@gmail.com>
 *
 *  Licensed under the Apache License, Version 2.0 (the "License");
 *  you may not use this file except in compliance with the License.
 *  You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 *
 *  ----------------------------------------------------------
 *  This file contains code derived from PGF/TikZ 3.1.12:
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *    tex/generic/pgf/basiclayer/pgfcoretransparency.code.tex
 *    tex/generic/pgf/utilities/pgffor.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypatterns.meta.code.tex
 *    tex/generic/pgf/libraries/pgflibrarypatterns.meta.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, Copyright (c) Mark Wibrow
 *    (pgffor.code.tex, tikzlibrarypatterns.meta.code.tex, pgflibrarypatterns.meta.code.tex), and
 *    Copyright (c) Jannis Pohlmann (tikzlibrarygraphs.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the pictures, the scopes and the statements, the codes of the
 *    scopes and of the pictures, the iterations of \foreach (in a path, as a
 *    scope of the path), the keys of the options of \foreach (var, count, evaluate, assign, evaluate once, assign
 *    once, remember, parse, expand list),
 *    the checks and the declaration of \tikzdeclarepattern, \tikzgraphforeachcolorednode, and the declaration of
 *    \pgfdeclarefading, written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The statements of the evaluation (Part II of docs/tikz_language_specification.html, sections 21 and 36): the
// picture, the scopes, the statements, \foreach, and the entries from MathJax (the commands of a math, and the
// colors of the page).

import {
	error,
	illegalState,
	nameTaken,
	reportMacroProblem,
	unknownKind,
	unusable
} from "../../../core/tikz/TikzError.js";
import {fixedPattern} from "../Patterns.js";
import type {DeclaredPattern, PatternUse} from "../Patterns.js";
import type {List} from "../../../fp/List.js";
import {Work} from "../../../fp/Work.js";
import {AST} from "../../../input/tikz/TikzNodes.js";
import type {TikzCommand} from "../../../input/tikz/TikzNodes.js";
import {Code, defineKeyFamily, none} from "../Env.js";
import {openMeaningText} from "../MeaningText.js";
import type {
	CommandSite,
	DefinitionResult,
	Env,
	GivenArgument,
	LoopOptions,
	Meaning,
	PgfValue,
	Timer,
	ValuePart
} from "../Env.js";
import {DrawingContext, discardText} from "../DrawingContext.js";
import type {EvaluationState} from "../EvaluationState.js";
import {itemValue, keyText} from "../Repositories.js";
import {usePgfLibrary, useTikzLibrary} from "../Libraries.js";
import {Page} from "../Page.js";
import {Keys} from "../Keys.js";
import type {KeyArg} from "../Keys.js";
import {Shape} from "../Shapes.js";
import {checkPicture} from "../PictureCheck.js";
import type {TikzResult} from "../Shapes.js";
import {constant, shadingPicture} from "../Fadings.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {TikzMmlNode} from "../TikzMmlNodes.js";
import {Typesetter} from "../Typeset.js";
import {augment, evaluateCommand, inPicture} from "./Kinds.js";
import type {PlaceNext} from "./Kinds.js";
import {ppName, scanPoint} from "./Coordinates.js";
import {Read, readAngle, withReadValue} from "../Read.js";
import {
	addLoopVariable,
	baseText,
	callFunction,
	countStart,
	defineColor,
	loop,
	mathSetValue,
	nextInteger,
	randomInteger,
	requireValue,
	resolveFunction,
	setSeed,
	texCount
} from "./Values.js";
import {printNumber} from "./NumberPrinting.js";
import {TikzParser, mathCommands} from "../../../input/tikz/TikzParser.js";
import {
	Made,
	setRandomItem,
	expandTokens,
	letDefinition,
	macroArguments,
	putExpansion,
	resolveMeaning,
	restOf,
	setMathResult,
	setPrintedNumber,
	userMeaning
} from "../Macros.js";
import {foreachIteration, hookKey, onLayer, scopeEnv, withHooks} from "./Scopes.js";
import {groupElements} from "./Paths.js";
import {applyFontDecls} from "./Nodes.js";
import {select} from "../Fonts.js";
import {declarationShading, declaredInstance, namedShading} from "./PathUses.js";
import {Colors} from "../../../util/tikz/Colors.js";
import {TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";

/** The kind of a declaration (\def and the like, or \let), which Define reads: a method of the kinds tells it. */
type Declaration = {kind: "def"; d: AST.Def} | {kind: "let"; l: AST.Let};

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface Picture {
			evaluate(context: DrawingContext): TikzResult;
		}
		interface UseLibrary {
			evaluate(context: DrawingContext): void;
		}
		interface DeclareLayer {
			evaluate(context: DrawingContext): void;
		}
		interface SetLayers {
			evaluate(context: DrawingContext): void;
		}
		interface TikzSet {
			evaluate(context: DrawingContext): void;
		}
		interface PgfKeys {
			evaluate(context: DrawingContext): void;
		}
		interface KeysAlso {
			evaluate(context: DrawingContext): void;
		}
		interface MathSet {
			evaluate(context: DrawingContext): void;
		}
		interface PrintNumberTo {
			evaluate(context: DrawingContext): void;
		}
		interface MathCommand {
			evaluate(context: DrawingContext): void;
		}
		interface BaseCommand {
			evaluate(context: DrawingContext): void;
		}
		interface SetBaseNumberLength {
			evaluate(context: DrawingContext): void;
		}
		interface GenerateRandom {
			evaluate(context: DrawingContext): void;
		}
		interface RandomInteger {
			evaluate(context: DrawingContext): void;
		}
		interface DeclareRandomList {
			evaluate(context: DrawingContext): void;
		}
		interface RandomItem {
			evaluate(context: DrawingContext): void;
		}
		interface If {
			evaluate(context: DrawingContext): void;
		}
		// Holds: whether the condition of a conditional of TeX holds
		interface Compare {
			holds(context: DrawingContext): boolean;
		}
		interface Odd {
			holds(context: DrawingContext): boolean;
		}
		interface Native {
			evaluate(context: DrawingContext): void;
		}
		interface TikzStyle {
			evaluate(context: DrawingContext): void;
		}
		interface Def {
			evaluate(context: DrawingContext): void;
			defineInText(context: DrawingContext): boolean;
			declaration(): Declaration;
		}
		interface Let {
			evaluate(context: DrawingContext): void;
			defineInText(context: DrawingContext): boolean;
			declaration(): Declaration;
		}
		interface ColorLet {
			evaluate(context: DrawingContext): void;
		}
		interface DefineColor {
			evaluate(context: DrawingContext): void;
		}
		interface SetSeed {
			evaluate(context: DrawingContext): void;
		}
		interface FadingPicture {
			evaluate(context: DrawingContext): void;
		}
		interface TikzFading {
			evaluate(context: DrawingContext): void;
		}
		interface DeclareFading {
			evaluate(context: DrawingContext): void;
		}
		interface DeclarePattern {
			evaluate(context: DrawingContext): void;
		}
		interface Scope {
			evaluate(context: DrawingContext): void;
		}
		interface Layer {
			evaluate(context: DrawingContext): void;
		}
		interface Group {
			evaluate(context: DrawingContext): void;
		}
		interface FontDecl {
			evaluate(context: DrawingContext): void;
		}
		interface Nop {
			evaluate(context: DrawingContext): void;
		}
		interface MacroStmt {
			evaluate(context: DrawingContext): void;
		}
		interface KeyHead {
			evaluate(context: DrawingContext): void;
		}
		interface KeyProse {
			evaluate(context: DrawingContext): void;
		}
		interface OpenStmt {
			evaluate(context: DrawingContext): void;
		}
		interface PictureStmt {
			evaluate(context: DrawingContext): void;
		}
		interface ForEachColoredNode {
			evaluate(context: DrawingContext): void;
		}
		// the statement as an open statement (OpenStmt reads on after the one at the end of the statements it reads)
		interface Parsed {
			openStatement(): OpenStmt | undefined;
		}
		interface ResetBoundingBox {
			evaluate(context: DrawingContext): void;
		}
		interface Foreach {
			evaluate(context: DrawingContext): void;
		}
		interface BreakForeach {
			evaluate(context: DrawingContext): void;
		}
		namespace Path {
			interface Foreach {
				evaluate(context: DrawingContext, place: PlaceNext): PlaceNext;
			}
			interface NodeForeach {
				evaluate(context: DrawingContext, place: PlaceNext): PlaceNext;
				place(context: DrawingContext, timer: Timer | undefined, inherit: boolean): void;
			}
		}
		// a picture of a place where MathJax reads it, drawn into its node (evaluateCommand of Kinds)
		interface Picture {
			drawInto(node: TikzMmlNode | undefined, context: DrawingContext): void;
		}
		// the command as a picture (a TikZ command where MathJax reads it: evaluateCommand of Kinds, and the kind of
		// its node in the configuration)
		interface Parsed {
			asPicture(): Picture | undefined;
		}
		interface Picture {
			asPicture(): Picture;
		}
	}
}

// ======== 21. pictures, scopes and statements

augment(AST.Picture, {
	asPicture: function () {
		return this;
	},
	// (it starts from the state of its place: on the page, a copy of the page state, with the font of its place, which
	// the page command gives (the size of the text mode or of the math mode before it: section 19, TextCommand), and
	// neither a size nor the scriptlevel of the math around it scales it, as TikZ puts a picture in a box of its own
	// sizes; in the text of a node, the state of the text (the scope around the node, with the font of its place,
	// section 18), as a nested picture (Env.nestedPictureStart). It leaves the state of its place as it is. Its result
	// is stored on the MathML node, with its texts in line-index order)
	drawInto: function (node, context) {
		if (node === undefined) {
			return;
		}
		var self = this;
		var start = new DrawingContext(
			context.page ? context.env.duplicate() : context.env.nestedPictureStart(),
			context.typesetter,
			resolveMeaning,
			context.evaluation
		);
		var done = start.typesetter.collect(function () {
			return self.evaluate(start);
		});
		node.setPicture(
			done.result,
			done.texts.map((t) => t.mml)
		);
	},
	/** @spec Picture */
	evaluate: function (context) {
		/** @branch Picture[run] */
		var opts = this.opts,
			body = this.body;
		// (the whole picture is a level of the evaluation: Nested; its context is a picture, Γ.place, made where it
		// starts, and a print in it reads no text, and \tikz is not defined in it: discardText)
		return context.withOutput(discardText, () =>
			context.evaluation.nested(function () {
				context.env.startPicture();
				context.env.init = context.env.drawAttrState();
				// (\scope[every picture, opts], whose codes of the scope are around those of the picture: tikz.code.tex
				// 1732-1740; the codes of the picture added in the body at its level run at its end; the baseline and the
				// trims of that level are kept out of the scope, \pgf@shift@baseline@smuggle and \pgf@trimleft@final@smuggle,
				// 1741-1751)
				var kept: BoxValue[] = [];
				var name: string | undefined = undefined;
				var order: readonly string[] = [];
				scopeEnv(
					context,
					function () {
						Keys.styledOptions(context, [Keys.styleTry("every picture")], opts);
					},
					function () {
						withHooks(
							context,
							context.env.atBeginPicture,
							function () {
								context.statements(body);
							},
							function () {
								return context.env.atEndPicture;
							}
						);
						kept = [context.env.baseline, context.env.trimLeft, context.env.trimRight];
						// (the name of the picture, \tikz@fig@name, which \endtikzfadingfrompicture reads)
						name = context.env.name;
						// (the order of the layers of that level too: \pgf@remember@layerlist@globally, tikz.code.tex 1745, 1751)
						order = context.env.layerList;
					}
				);
				return result(context, kept[0], kept[1], kept[2], name, order);
			})
		);
	}
});

augment(AST.PictureStmt, {
	// (where a command of the page or of a node text runs the statement, its output places the picture after the
	// element of the command, as TikZ typesets \tikz and the environment tikzpicture where they run; in a picture and
	// where nothing places it, the statement in either form is the undefined \tikz: section 38,
	// issue-picture-statement-in-picture)
	/** @spec Stmt⟦AST.PictureStmt(p)⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦AST.PictureStmt(p)⟧[run] */
		const output = context.output;
		if (output?.kind === "command") {
			/** @branch Stmt⟦AST.PictureStmt(p)⟧[if Γ.output.kind = command] */
			output.picture(context, this.picture);
		} else {
			/** @branch Stmt⟦AST.PictureStmt(p)⟧[else of if Γ.output.kind = command] */
			throw reportMacroProblem("\\tikz", "command not defined");
		}
	}
});

/** A value of baseline, trim left or trim right that the state holds (undefined without the key). */
type BoxValue = KeyArg<AST.Text<"default"> | AST.CoordType | AST.Expr> | undefined;

/**
 * Result(b, l, r, n, o): the result of the picture, from the layers in the order o (from the back), its bounding box (a
 * point at the origin when nothing counted), its baseline and its trims (the sides of the bounding box by default),
 * and its name; CheckPicture makes sure the output can write it. A name twice in o is drawn at its first place (\box
 * empties the box), a layer out of o is not drawn, and a name of o that is not declared is an unknown layer
 * (\pgf@insertlayers, pgfcorelayers.code.tex 158-176).
 */
/** @spec Result */
function result(
	context: DrawingContext,
	b: BoxValue,
	l: BoxValue,
	r: BoxValue,
	n: string | undefined,
	o: readonly string[]
): TikzResult {
	/** @branch Result[run] */
	var names = [...new Set(o)];
	var table = context.layerTable();
	names.forEach(function (m) {
		table.get(m);
	});
	var layers = names.map(function (m) {
		return context.drawing.layers.layerGroup(m).group;
	});
	var bb = context.currentBox().rect ?? {x0: 0, y0: 0, x1: 0, y1: 0};
	var R: TikzResult = {
		layers: layers,
		bbox: bb,
		baseline: boxPosition(context, b, "y"),
		trim: {left: boxPosition(context, l, "x") ?? bb.x0, right: boxPosition(context, r, "x") ?? bb.x1},
		name: n
	};
	checkPicture(R);
	return R;
}

/**
 * BoxPosition(v, axis): the y of the baseline, or the x of a trim, of a picture, read after its scope, without its
 * transformations (\pgf@process of \pgf@baseline, \pgf@trimleft and \pgf@trimright in \endpgfpicture,
 * pgfcorescopes.code.tex 263-280): undefined (the side of the bounding box) for no key or default; the length of an
 * expression (\pgfsetbaseline, \pgfsettrimleft, 374-430); the coordinate on the axis of a point (\tikz@baseline@coordinate
 * and \tikz@trim@coordinate, tikz.code.tex 92-98). A value omitted is the default value 0pt of the key.
 */
/** @spec BoxPosition */
function boxPosition(context: DrawingContext, v: BoxValue, axis: "x" | "y"): number | undefined {
	/** @branch BoxPosition[run] */
	const value = v ?? AST.Text.constant("default");
	return withReadValue<AST.Text<"default"> | AST.Coord | AST.Expr, number | undefined>(context, value, (x) => {
		switch (x.kind) {
			case "text":
				/** @branch BoxPosition[case: ⊥ or AST.Text("default")] */
				return undefined;
			case "expr":
				/** @branch BoxPosition[case: AST.Expr e] */
				return Read.length(context, x);
			case "coord":
				/** @branch BoxPosition[case: 点 c] */
				return scanPoint(context, x, context.pathEnv.S)[axis];
			default:
				throw unknownKind(x);
		}
	});
}

// (\tikzoption{baseline}[0pt], tikz.code.tex 88-93; default is the bottom of the picture: \pgfsetbaseline{default},
// pgfcorescopes.code.tex 374-382; \tikzoption{trim left}[0pt] and \tikzoption{trim right}, tikz.code.tex 95-98, the
// left and the right of the bounding box by default: \pgfsettrimleft{default}, pgfcorescopes.code.tex 403-430)
Keys.define("/tikz/baseline", function (c, v) {
	c.env.baseline = v;
});
Keys.define("/tikz/trim left", function (c, v) {
	c.env.trimLeft = v;
});
Keys.define("/tikz/trim right", function (c, v) {
	c.env.trimRight = v;
});

// (local bounding box=name: the rectangle of name is what is drawn after it in this scope, from nothing; a node of
// that name made before is replaced. /tikz/ names it with the prefix of the pic, \tikz@pp@name, tikz.code.tex 954;
// /pgf/local bounding box, pgfmoduleshapes.code.tex 1147-1160)
var localBox = function (c: DrawingContext, name: string): void {
	c.nodes.delete(name);
	c.localBoxes.set(name, undefined);
	c.env.localBoxes = c.env.localBoxes.concat([name]);
};
Keys.define("/pgf/local bounding box", function (c, v) {
	localBox(c, Read.name(c, v));
});
Keys.define("/tikz/local bounding box", function (c, v) {
	localBox(c, ppName(c, Read.name(c, v)));
});

augment(AST.Scope, {
	/** @spec Stmt⟦w'\begin' '{' w'scope' '}' opts body w'\end' '{' w'scope' '}'⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\begin' '{' w'scope' '}' opts body w'\end' '{' w'scope' '}'⟧[run] */
		inPicture(context, "\\scope");
		var opts = this.opts,
			body = this.body;
		// (a scope that the user wrote is a level of the evaluation: Nested)
		context.evaluation.nested(function () {
			scopeEnv(
				context,
				function () {
					Keys.styledOptions(context, [], opts);
				},
				function () {
					context.statements(body);
				}
			);
		});
	}
});

// (each adds its code after those before: tikz.code.tex 1486-1489)
Keys.define("/tikz/execute at begin scope", hookKey("atBeginScope"));
Keys.define("/tikz/execute at end scope", hookKey("atEndScope"));
Keys.define("/tikz/execute at begin picture", hookKey("atBeginPicture"));
Keys.define("/tikz/execute at end picture", hookKey("atEndPicture"));
// (tikz.code.tex 1490-1491; they run around the path of a to and of an edge: Connections.ts)
Keys.define("/tikz/execute at begin to", hookKey("atBeginTo"));
Keys.define("/tikz/execute at end to", hookKey("atEndTo"));

augment(AST.Group, {
	/** @spec Stmt⟦'{' body '}'⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦'{' body '}'⟧[run] */
		var body = this.body;
		// (a level of the evaluation, Nested, around a group of the state, which is no level itself)
		context.evaluation.nested(() =>
			context.group(function () {
				context.statements(body);
			})
		);
	}
});

augment(AST.Layer, {
	/** @spec Stmt⟦w'\begin' '{' w'pgfonlayer' '}' '{' layer '}' body w'\end' '{' w'pgfonlayer' '}'⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\begin' '{' w'pgfonlayer' '}' '{' layer '}' body w'\end' '{' w'pgfonlayer' '}'⟧[run] */
		var layer = this.layer,
			body = this.body;
		// (a level of the evaluation: Nested)
		context.evaluation.nested(() =>
			context.group(function () {
				onLayer(context, layer, function () {
					context.statements(body);
				});
			})
		);
	}
});

augment(AST.DeclareLayer, {
	/** @spec Stmt⟦w'\pgfdeclarelayer' d⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\pgfdeclarelayer' d⟧[run] */
		declareLayer(context, this.name);
	}
});

/**
 * DeclareLayer(name): the layer is declared for the whole page, also in a picture (\newbox makes its boxes globally,
 * pgfcorelayers.code.tex 23-29); a name declared already stays as it is.
 */
/** @spec DeclareLayer */
function declareLayer(context: DrawingContext, name: string): void {
	/** @branch DeclareLayer[run] */
	var page = context.typesetter.page;
	page.layers = new Set([...page.layers, name]);
}

augment(AST.SetLayers, {
	/** @spec Stmt⟦w'\pgfsetlayers' s⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\pgfsetlayers' s⟧[run] */
		setLayers(context, this.names);
	}
});

/**
 * SetLayers(names): the order of the layers, to the end of the group (\let and \edef, pgfcorelayers.code.tex 47-63);
 * an empty item is skipped. The names are checked where they are used: OnLayer and Result.
 */
/** @spec SetLayers */
function setLayers(context: DrawingContext, names: AST.SetLayers["names"]): void {
	/** @branch SetLayers[run] */
	context.env.layerList = names
		.toArray()
		.filter(function (o) {
			return o.isSome();
		})
		.map(function (o) {
			return o.get;
		});
}

augment(AST.TikzSet, {
	// (the keys set K where they are, and add their drawing code to Λ.pending, \tikz@addoption, tikz.code.tex 47: the
	// object being read uses it at its end, or the next object drops it)
	/** @spec Stmt⟦w'\tikzset' t⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\tikzset' t⟧[run] */
		Keys.keys(context, this.keys);
	}
});

augment(AST.KeysAlso, {
	// (the keys under the path now, Λ.path: \pgfkeysalso, pgfkeys.code.tex 639)
	/** @spec Stmt⟦w'\pgfkeysalso' k⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\pgfkeysalso' k⟧[run] */
		Keys.applyKeyList(context, this.keys);
	}
});

augment(AST.PgfKeys, {
	// (the keys under the root, or under the path /pgf of \pgfset, which is given back after them: pgfkeys.code.tex
	// 352-356, 621-622)
	/** @spec Stmt⟦w'\pgfkeys' k⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\pgfkeys' k⟧[run] */
		Keys.keys(
			context,
			this.keys,
			this.path.isSome()
				? /** @branch Stmt⟦w'\pgfkeys' k⟧[if k.path ≠ None] */ this.path.get + "/"
				: /** @branch Stmt⟦w'\pgfkeys' k⟧[else of if k.path ≠ None] */ "/"
		);
	}
});

augment(AST.MathSet, {
	// (at the page too, for the pictures after it)
	// (the text of the value, set to \pgfmathresult or to the macro, local to the group, as \def; the macros are set
	// in a group of pgfmath, so that \pgfmathresult stays: pgfmathcalc.code.tex 197-235)
	// (the expression is read as <x-full>, with its macros a written value (section 38, issue-variable-value); an empty one is
	// an expression that cannot be read, as any other (section 38, issue-empty-expression): pgfmathcalc.code.tex 197-235)
	/** @spec Stmt⟦m:AST.MathSet⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦m:AST.MathSet⟧[run] */
		var r = withReadValue(context, this.e, (e) => e.pgfValue(context));
		setMathResult(context, this, mathSetValue(context, r, this.command));
	}
});

augment(AST.PrintNumberTo, {
	/** @spec Stmt⟦p:AST.PrintNumberTo⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦p:AST.PrintNumberTo⟧[run] */
		const keys = this.o.map((o) => o.keys).getOrElse(Code.keys(""));
		setPrintedNumber(context, this, printNumber(context, keys, this.e));
	}
});

augment(AST.MathCommand, {
	// (the command form of a function: each argument is a comma list of expressions, which pgfmath parses as one, and
	// the values of all of them are the arguments of the function, whose value \pgfmathresult gets as by \pgfmathparse:
	// pgfmathfunctions.code.tex 64-103)
	/** @spec Stmt⟦m:AST.MathCommand⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦m:AST.MathCommand⟧[run] */
		var f = mathCommands[this.command.slice(1)].f;
		var rs: PgfValue[] = [];
		this.args.foreach(function (a) {
			withReadValue(context, a, function (es) {
				es.items.foreach(function (e) {
					rs.push(e.pgfValue(context));
				});
			});
		});
		var F = resolveFunction(context, f, "function");
		setMathResult(context, this, {kind: "pgfmath", r: requireValue(callFunction(context, F, rs, f + "(…)"), f)});
	}
});

augment(AST.BaseCommand, {
	// (the macro gets the text of the digits, local to the group: \edef, pgfmathfunctions.base.code.tex 68-326; the
	// numbers and the bases are counts of TeX)
	/** @spec Stmt⟦b:AST.BaseCommand⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦b:AST.BaseCommand⟧[run] */
		var ds = this.digits.toArray().flatMap((x) => withReadValue(context, x, (t) => t.digits.toArray()));
		var ns = this.numbers.toArray().map((n) => texCount(context, Read.pgfEval(context, n)));
		setMathResult(context, this, {kind: "pgfmath", r: {kind: "text", t: baseText(context, this.command, ds, ns)}});
	}
});

augment(AST.SetBaseNumberLength, {
	// (\def, local to the group: pgfmathfunctions.base.code.tex 302)
	/** @spec Stmt⟦s:AST.SetBaseNumberLength⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦s:AST.SetBaseNumberLength⟧[run] */
		context.env.baseNumberLength = texCount(context, Read.pgfEval(context, this.n));
	}
});

augment(AST.GenerateRandom, {
	// (\pgfmathresult gets the next integer: pgfmathfunctions.random.code.tex 68-90)
	/** @spec Stmt⟦AST.GenerateRandom⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦AST.GenerateRandom⟧[run] */
		setMathResult(context, this, {kind: "number", v: nextInteger(context)});
	}
});

augment(AST.RandomInteger, {
	// (the macro gets a random integer from the lesser bound to the greater, local to the group: \edef,
	// pgfmathfunctions.random.code.tex 181-206; the bounds are expressions made counts, \pgfmathsetcount)
	/** @spec Stmt⟦r:AST.RandomInteger⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦r:AST.RandomInteger⟧[run] */
		var a = texCount(context, Read.pgfEval(context, this.a));
		var b = texCount(context, Read.pgfEval(context, this.b));
		setMathResult(context, this, {kind: "number", v: randomInteger(context, a, b)});
	}
});

augment(AST.DeclareRandomList, {
	// (the list of the page, declared globally: \gdef and \xdef, pgfmathfunctions.random.code.tex 215-234)
	/** @spec Stmt⟦d:AST.DeclareRandomList⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦d:AST.DeclareRandomList⟧[run] */
		context.typesetter.page.randomLists.define(Read.name(context, this.name), this.items.toArray());
	}
});

augment(AST.RandomItem, {
	// (the macro gets an item of the list chosen at random, as written, local to the group: \def,
	// pgfmathfunctions.random.code.tex 242-246; a name that no list has is UnknownName, as TikZ stops)
	/** @spec Stmt⟦r:AST.RandomItem⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦r:AST.RandomItem⟧[run] */
		var items = context.typesetter.page.randomLists.table.get(Read.name(context, this.name));
		setRandomItem(context, this, items[randomInteger(context, 1, items.length) - 1].writtenText());
	}
});

augment(AST.If, {
	/** @spec Stmt⟦i:AST.If⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦i:AST.If⟧[run] */
		// (the branch chosen runs where the \if is, as a body of control, without a level of the evaluation of its own)
		if (this.cond.holds(context)) {
			/** @branch Stmt⟦i:AST.If⟧[if Holds⟦i.cond⟧] */
			context.statements(this.yes);
		} else {
			/** @branch Stmt⟦i:AST.If⟧[else of if Holds⟦i.cond⟧] */
			context.statements(this.no);
		}
	}
});

augment(AST.Compare, {
	// (\ifnum compares the numbers, \ifdim the lengths made whole sp, as TeX holds them; the values are read as the
	// numbers and the lengths elsewhere: a written value is expanded and read where it is used, ReadAt)
	/** @spec Holds⟦c:AST.Compare⟧ */
	holds: function (context) {
		/** @branch Holds⟦c:AST.Compare⟧[run] */
		// (the order of a and b: −1, 0 or 1)
		var o: number;
		if (this.command === "ifnum") {
			/** @branch Holds⟦c:AST.Compare⟧[if c.command = "ifnum"] */
			o = Math.sign(Read.number(context, this.a) - Read.number(context, this.b));
		} else {
			/** @branch Holds⟦c:AST.Compare⟧[else of if c.command = "ifnum"] */
			o = TikzUtil.compareDimensions(Read.length(context, this.a), Read.length(context, this.b));
		}
		return (this.rel === "<" && o < 0) || (this.rel === "=" && o === 0) || (this.rel === ">" && o > 0);
	}
});

augment(AST.Odd, {
	// (\ifodd: the number read as that of \ifnum, whose whole part is odd; TeX reads the digits of an integer only,
	// section 38, issue-ifodd-decimal)
	/** @spec Holds⟦AST.Odd(a)⟧ */
	holds: function (context) {
		/** @branch Holds⟦AST.Odd(a)⟧[run] */
		return Math.trunc(Read.number(context, this.a)) % 2 !== 0;
	}
});

augment(AST.Native, {
	// (a procedure of TikZJax as a statement: the setup code of a pic that a library sets, Keys.native)
	/** @spec Stmt⟦AST.Native(n, f)⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦AST.Native(n, f)⟧[run] */
		this.run(context);
	}
});

augment(AST.TikzStyle, {
	/** @spec Stmt⟦w'\tikzstyle' t⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\tikzstyle' t⟧[run] */
		tikzStyle(context, this);
	}
});

/**
 * TikzStyle⟦t⟧: \tikzstyle defines a style as \tikzset{name/.style=…} does, under /tikz/ (\tikz@style@parseA,
 * tikz.code.tex 1527-1548); [default] is name/.default (1536-1537) and + appends to the style. Both forms of
 * <tikzstyle> make one AST (name = [keys] is the braced form without a default and without +). A name that starts
 * with / is a full name, as in \tikzset (TikZ puts /tikz/ before it, \pgfkeys{/tikz/#1/.style}, and stops at
 * /tikz//foo/.style).
 */
/** @spec TikzStyle⟦'{' name '}' ( '[' defval ']' )? add '=' '[' keys ']'⟧ */
function tikzStyle(context: DrawingContext, t: AST.TikzStyle): void {
	/** @branch TikzStyle⟦'{' name '}' ( '[' defval ']' )? add '=' '[' keys ']'⟧[run] */
	Keys.underPath(context, "/tikz/", function () {
		var n = Keys.keyName(context, t.nameRange);
		if (t.defaultRange.isSome()) {
			/** @branch TikzStyle⟦'{' name '}' ( '[' defval ']' )? add '=' '[' keys ']'⟧[if defval ≠ ⊥] */
			Keys.applyKey(context, n + "/.default", itemValue(keyText(t.defaultRange.get)));
		}
		if (t.add.isSome()) {
			/** @branch TikzStyle⟦'{' name '}' ( '[' defval ']' )? add '=' '[' keys ']'⟧[if add ≠ ⊥] */
			Keys.applyKey(context, n + "/.append style", itemValue(keyText(t.keyRange)));
		} else {
			/** @branch TikzStyle⟦'{' name '}' ( '[' defval ']' )? add '=' '[' keys ']'⟧[else of if add ≠ ⊥] */
			Keys.applyKey(context, n + "/.style", itemValue(keyText(t.keyRange)));
		}
	});
}

// (the declarations \def, \edef, \newcommand, \renewcommand and \let: one procedure, Define, gives what each defines,
// and SetDefinition writes it, in the picture, in a node text and on the page alike)
// (the declarations \def, \edef, \newcommand, \renewcommand (AST.Def) and \let (AST.Let), each augmented as the other
// classes of this module: at the page too, for the pictures after it, as MathJax defines it for the math (TODO.md ③);
// in the math of a node text, a definition of the text, which PictureMacros alone reads (defineInText, the names
// looked up by TextMeaning, Γ.meaning of the text, section 19, Typeset), where a \let of a name without a meaning of the picture (a command of
// MathJax, a character) defines nothing: it is MathJax's, whose \let reads it after TikZJax, with MathJax's reach (the
// table of the definitions in the text of a node, section 19); the kind of the declaration, which Define reads)
augment(AST.Def, {
	defineInText: function (context) {
		return setDefinition(context, define(context, this, false));
	},
	evaluate: function (context) {
		declarationStatement(context, this);
	},
	declaration: function () {
		return {kind: "def", d: this};
	}
});

augment(AST.Let, {
	defineInText: function (context) {
		return setDefinition(context, define(context, this, false));
	},
	evaluate: function (context) {
		declarationStatement(context, this);
	},
	declaration: function () {
		return {kind: "let", l: this};
	}
});

/** Stmt⟦w'\def' s⟧ … Stmt⟦w'\let' s⟧ (section 21): SetDefinition(Define(s, not Γ.page)). */
/** @spec Stmt⟦w'\def' s⟧ */
function declarationStatement(context: DrawingContext, s: AST.Def | AST.Let): void {
	/** @branch Stmt⟦w'\def' s⟧[run] */
	setDefinition(context, define(context, s, !context.page));
}

/**
 * Define(s, picture) (section 21): what the declaration s defines (DefinitionResult), the names looked up by Γ.meaning
 * (ResolveMeaning in the picture and on the page, TextMeaning in a text reading, a node text or a group of print:
 * section 19), once:
 * - \let: the meaning of the other name now (FixMeaning), or none for a name without a meaning of the picture;
 * - \def, \edef, \newcommand, \renewcommand: a macro, as the variables: TeX reads its body when it is used; \edef puts
 *   the values of the macros in it now. picture: whether it is a definition of the picture alone (not one of the page
 *   or of a node text, which MathJax defines too and reads with its delimited parameters): a parameter text of the
 *   picture with other tokens than the parameters (an argument delimited by them) is an error.
 */
/** @spec Define */
function define(context: DrawingContext, s: AST.Def | AST.Let, picture: boolean): DefinitionResult {
	/** @branch Define[run] */
	var k = s.declaration();
	switch (k.kind) {
		case "let" /** @branch Define[case s: let(l)] */:
			// (a procedure of Macros.ts, which makes the meanings: the copy of the text of a meaning now)
			return letDefinition(context, k.l);
		case "def": /** @branch Define[case s: def(d)] */ {
			var d = k.d;
			var body = d.expandsBody()
				? /** @branch Define[if d.command = "edef"] */ expandTokens(context, d.body.writtenText(), true)
				: /** @branch Define[else of if d.command = "edef"] */ d.body.writtenText();
			TikzUtil.checkDefinition(d.cs, d.params, body);
			if (
				picture &&
				TikzUtil.parameterTextTokens(d.params).some(function (t) {
					return t.kind !== "param";
				})
			) {
				/** @branch Define[if picture and ParameterTextTokens(d.params) にパラメー…e67c25] */
				// (a definition of the picture whose arguments are delimited is not kept: .claude/rules/macro-design.md, the
				// uses not supported)
				throw error("the parameters of " + d.cs + " are delimited");
			}
			return {
				kind: "defined",
				name: d.cs,
				meaning: userMeaning(
					d.params,
					new AST.Text<UserText>(d.body.span.withText(body)),
					d.defaultRange.map((span) => new AST.Text<UserText>(span)).getOrElse(undefined)
				),
				copy: undefined
			};
		}
	}
}

/**
 * SetDefinition(r) (section 21): Λ.V with the definition r, local to the group (a command of the page notes it in
 * Λ.made); whether r defines a name.
 */
/** @spec SetDefinition */
function setDefinition(context: DrawingContext, r: DefinitionResult): boolean {
	/** @branch SetDefinition[run] */
	if (r.kind === "none") {
		/** @branch SetDefinition[if r = none] */
		return false;
	}
	context.env.setMeaning(r.name, r.meaning, r.copy);
	return true;
}

augment(AST.ColorLet, {
	/** @spec Stmt⟦w'\colorlet' c⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\colorlet' c⟧[run] */
		withReadValue(context, this.color, (c) => context.env.defineColor(this.name, c.color(context)));
	}
});

augment(AST.DefineColor, {
	/** @spec Stmt⟦w'\definecolor' c⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\definecolor' c⟧[run] */
		context.env.defineColor(this.name, defineColor(context, this.color));
	}
});

augment(AST.SetSeed, {
	/** @spec Stmt⟦w'\pgfmathsetseed' s⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\pgfmathsetseed' s⟧[run] */
		// (a count of TeX: \pgfmath@setseed keeps the integer part of the value, pgfmathfunctions.random.code.tex 45-50,
		// which the next number puts into a count register, 70)
		setSeed(context, texCount(context, Read.pgfEval(context, this.e)));
	}
});

augment(AST.FadingPicture, {
	/** @spec Stmt⟦w'\begin' '{' w'tikzfadingfrompicture' '}' f⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\begin' '{' w'tikzfadingfrompicture' '}' f⟧[run] */
		fadingPicture(context, this);
	}
});

/**
 * FadingPicture(f): a fading of the page, declared globally (\pgfsys@fadingfrombox defines it with \xdef). The picture
 * of tikzfadingfrompicture is a picture of its own, in a box (tikzlibraryfadings.code.tex 18-29), centered on its box
 * (\pgfsys@fadingfrombox, pgfsys-pdftex.def 272-281), and named by the name of the picture. Its name is known when it
 * is evaluated here; it is evaluated again, in the state of here, by the typesetter of each picture that uses it,
 * whose texts its texts are. The colors of here are set back to the reference color, black in a fading (FadingStart).
 */
/** @spec FadingPicture */
function fadingPicture(context: DrawingContext, f: AST.FadingPicture): void {
	/** @branch FadingPicture[run] */
	var picture = f.picture,
		here = context.env.nestedPictureStart();
	here.fadingStart();
	var page = context.typesetter.page,
		start = Page.snapshot(context.typesetter.data.document);
	var evaluate = function (typesetter: Typesetter, evaluation: EvaluationState): TikzResult {
		return picture.evaluate(new DrawingContext(here.duplicate(), typesetter, resolveMeaning, evaluation));
	};
	// (here, as TikZ evaluates it: its random numbers and its names count on the page; its texts are not kept)
	var named = context.typesetter.collect(function () {
		return evaluate(context.typesetter, context.evaluation);
	}).result;
	page.fadings.define(named.name ?? "", function (typesetter, evaluation) {
		// (again from the state of here, with the fadings of here: the same picture, which changes nothing on the page;
		// in the evaluation of the picture that uses it)
		var result = Page.from(page, start, function () {
			return evaluate(typesetter as Typesetter, evaluation);
		});
		var b = result.bbox;
		var c = {x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2};
		return {
			items: [new Shape.Group(result.layers, Geometry.shift({x: -c.x, y: -c.y}))],
			box: {x0: b.x0 - c.x, y0: b.y0 - c.y, x1: b.x1 - c.x, y1: b.y1 - c.y}
		};
	});
}

augment(AST.TikzFading, {
	/** @spec Stmt⟦w'\tikzfading' f⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\tikzfading' f⟧[run] */
		tikzFading(context, this.keys);
	}
});

/**
 * TikzFading(keys): \tikzfading, the shading of the shading keys in the box of 100bp, turned by shading angle, named
 * by name (tikzlibraryfadings.code.tex 35-45); the keys are in a group, which starts with the colors of the place set
 * back to the reference color, black in a fading (FadingStart: . in the keys is that color).
 */
/** @spec TikzFading */
function tikzFading(context: DrawingContext, keys: AST.KeyList): void {
	/** @branch TikzFading[run] */
	context.group(function () {
		context.env.fadingStart();
		Keys.keys(context, keys);
		context.typesetter.page.fadings.define(
			context.env.name ?? "",
			constant(shadingPicture(namedShading(context, Geometry.rotate(readAngle(context, context.env.shadingAngle)))))
		);
	});
}

augment(AST.DeclareFading, {
	/** @spec Stmt⟦w'\pgfdeclarefading' d⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\pgfdeclarefading' d⟧[run] */
		declareFading(context, this);
	}
});

/**
 * DeclareFading(d): \pgfdeclarefading{name}{\tikzset{keys}\pgfuseshading{shading}}, the shading of the argument of
 * \pgfuseshading with the colors of the keys, in the box of 100bp, not turned. The keys are in a group, which starts
 * with the current color white, as the box of the fading (pgfcoretransparency.code.tex 108-111); the key name does not
 * change the name, which is the first argument.
 */
/** @spec DeclareFading */
function declareFading(context: DrawingContext, d: AST.DeclareFading): void {
	/** @branch DeclareFading[run] */
	context.group(function () {
		const name = Read.name(context, d.name);
		context.env.setGraphic({cur: Colors.gray(1)});
		Keys.keys(context, d.keys);
		context.typesetter.page.fadings.define(
			name,
			constant(shadingPicture(declarationShading(context.env, Read.name(context, d.shading))))
		);
	});
}

// the values of the keys of \tikzdeclarepattern (the keys under /tikz/patterns/, which DeclarePattern reads;
// tikzlibrarypatterns.meta.code.tex 32-46): the name, whether it is colored, the points of its bounding box and of its
// tile, the keys of its tile transformation and of its defaults, whether it has parameters, its code and its set up
// code, its units, and the padding of an inferred box
const PATTERN_KEYS = {
	patName: none<string>(),
	patColored: none<boolean>(),
	patLl: none<ValuePart<AST.CoordExprType, AST.PatternBox, "ll">>(),
	patUr: none<ValuePart<AST.CoordExprType, AST.PatternBox, "ur">>(),
	patTile: none<KeyArg<AST.CoordExprType>>(),
	patTransformation: none<KeyArg<AST.KeyList>>(),
	patDefaults: none<KeyArg<AST.KeyList>>(),
	patParameters: none<boolean>(),
	patCode: none<KeyArg<AST.Text<UserText>>>(),
	patSetup: none<KeyArg<AST.Text<UserText>>>(),
	patX: none<KeyArg<AST.Expr>>(),
	patY: none<KeyArg<AST.Expr>>(),
	patInfer: none<KeyArg<AST.Expr>>()
};
type PatternKeys = typeof PATTERN_KEYS;

declare module "../Env.js" {
	interface KeyFamilies {
		pattern: PatternKeys;
	}
	interface Env extends PatternKeys {}
}

defineKeyFamily("pattern", PATTERN_KEYS);

augment(AST.DeclarePattern, {
	/** @spec Stmt⟦w'\tikzdeclarepattern' d⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\tikzdeclarepattern' d⟧[run] */
		declarePattern(context, this.keys);
	}
});

/**
 * DeclarePattern(keys): \tikzdeclarepattern, a pattern of the page declared globally by the keys under
 * /tikz/patterns/, in a group (\pgfdeclarepattern, pgflibrarypatterns.meta.code.tex 85-124; tikzlibrarypatterns.meta.code.tex
 * 63-81). Its name, its bounding box, its tile and its code are required. A pattern with parameters is made at each
 * use, from the keys of its defaults and of the options of the use; one without parameters is made here.
 */
/** @spec DeclarePattern */
function declarePattern(context: DrawingContext, keys: AST.KeyList): void {
	/** @branch DeclarePattern[run] */
	context.group(function () {
		Keys.keysOf(context, "pattern", keys, "/tikz/patterns/");
		var k = context.env;
		var read = declaredOf(k);
		if (read.kind === "unset") {
			/** @branch DeclarePattern[if 名前、範囲、タイル、コードのどれかがない] */
			throw error(read.message);
		}
		var patterns = context.typesetter.page.patterns;
		if (patterns.entry(read.name) !== undefined) {
			/** @branch DeclarePattern[if k.patName ∈ Π.patterns] */
			throw nameTaken("pattern", read.name);
		}
		var d = read.pattern;
		patterns.define(
			read.name,
			k.patParameters === true
				? /** @branch DeclarePattern[if パラメーターがある] */ {
						defaults: k.patDefaults ?? Code.keys(""),
						make: function (use: PatternUse) {
							return use.declared(d);
						}
					}
				: /** @branch DeclarePattern[else of if パラメーターがある] */ fixedPattern(declaredInstance(context, d))
		);
	});
}

/**
 * The pattern of the values of the keys of \tikzdeclarepattern in the state k (its fields pat…), or the first value
 * that is missing, with the error of TikZ (pgflibrarypatterns.meta.code.tex 90-104). An inferred box needs no points
 * (tikzlibrarypatterns.meta.code.tex 47-60; section 38, issue-pattern-infer-box).
 */
function declaredOf(
	k: Env
): {kind: "unset"; message: string} | {kind: "declared"; name: string; pattern: DeclaredPattern} {
	var missing = function (message: string): {kind: "unset"; message: string} {
		return {kind: "unset", message: message};
	};
	if (k.patName === undefined || k.patName === "") {
		return missing("Declaring unnamed pattern");
	}
	var box: DeclaredPattern["box"];
	if (k.patInfer !== undefined) {
		box = {kind: "inferred", padding: k.patInfer};
	} else if (k.patLl === undefined) {
		return missing("Bottom left corner of the bounding box unset");
	} else if (k.patUr === undefined) {
		return missing("Top right corner of the bounding box unset");
	} else if (k.patTile === undefined) {
		return missing("Tile size unset");
	} else {
		box = {kind: "points", ll: k.patLl, ur: k.patUr, tile: k.patTile};
	}
	if (k.patCode === undefined) {
		return missing("Pattern code is empty");
	}
	return {
		kind: "declared",
		name: k.patName,
		pattern: {
			colored: k.patColored ?? false,
			box: box,
			transformation: k.patTransformation,
			x: k.patX,
			y: k.patY,
			setup: k.patSetup,
			code: k.patCode
		}
	};
}

augment(AST.FontDecl, {
	/** @spec Stmt⟦<font-decl>⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦<font-decl>⟧[run] */
		// (as a declaration of TeX: to the end of the group; the texts of the nodes and the lengths of the picture select the
		// font requested where they start: pgfcorescopes.code.tex 741-757, pgfmathparser.code.tex 132)
		context.env.font = applyFontDecls(context, select(context.env.font), [this]).requested;
	}
});

augment(AST.Nop, {
	// (\makeatletter, \makeatother, \relax)
	/** @spec Stmt⟦w'\makeatletter'⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\makeatletter'⟧[run] */
		return;
	}
});

augment(AST.Parsed, {
	openStatement: function () {
		return undefined;
	},
	asPicture: function () {
		return undefined;
	}
});

augment(AST.MacroStmt, {
	// (a macro in the place of a statement: ExpandStatement)
	/** @spec Stmt⟦m:AST.MacroStmt⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦m:AST.MacroStmt⟧[run] */
		expandStatement(context, statementMeaning(context, this.name), {
			name: this.name,
			span: this.span,
			body: this.body,
			source: {kind: "written", rest: this.restRange}
		});
	}
});

augment(AST.KeyHead, {
	// (a control sequence that is no command at the start of a statement of the code of a key: a macro statement if it
	// has a meaning, whose body is read by <key-body-open>, which reads the text of the code of a key too (rule 7 of the
	// macros); else the start of a text of the code, from the name up to where <key-prose> ends (the rest after it is
	// read by the rule of the body around: AST.OpenStmt). In a picture, out of the texts of its nodes, a name without a
	// meaning begins a text only where the text mode has it (HasTextCommand, the error of the key: KeyCodeText); another
	// is the error of the name (a name of the table of the names not usable in TikZJax first: ReportMacroProblem))
	/** @spec Stmt⟦h:AST.KeyHead⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦h:AST.KeyHead⟧[run] */
		const u = context.meaning(this.name);
		if (u !== undefined) {
			/** @branch Stmt⟦h:AST.KeyHead⟧[if u ≠ ⊥] */
			expandStatement(context, checkStatementMeaning(this.name, u), {
				name: this.name,
				span: this.span,
				body: TikzParser.keyBodyOpen,
				source: {kind: "written", rest: this.restRange}
			});
			return;
		}
		if (context.output?.kind !== "command" && (unusable(this.name) || !context.typesetter.hasTextCommand(this.name))) {
			/** @branch Stmt⟦h:AST.KeyHead⟧[if Γ.output.kind ≠ command and (Unusable(h.name) or n…554da8] */
			throw reportMacroProblem(this.name, "undefined");
		}
		const prose = Code.readOn(() => TikzParser.keyProse(TikzParser.stmtsEnd), this.span);
		prose.value.evaluate(context);
		context.callRest = {span: prose.rest, value: undefined};
	}
});

augment(AST.KeyProse, {
	/** @spec Stmt⟦AST.KeyProse(t)⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦AST.KeyProse(t)⟧[run] */
		Keys.keyCodeText(context, this.textRange);
	}
});

augment(AST.OpenStmt, {
	// (a statement whose reading stopped at an open call: the statements after the text that the call and the statement
	// read, read by the rule of the body around; an open statement at the end of them is read the same way after them,
	// not nested, as statements written side by side are)
	/** @spec Stmt⟦AST.OpenStmt(s, B)⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦AST.OpenStmt(s, B)⟧[run] */
		var x: AST.OpenStmt | undefined = this;
		while (x !== undefined) {
			x.stmt.evaluate(context);
			const r = context.takeCallRest();
			if (r === undefined) {
				// (the call where the reading stopped is read where its value is used, and where it is not: PassItems)
				throw illegalState("a statement stopped at a call that was not read");
			}
			const e = Code.read(x.rule, r.span, r.value).toArray();
			const last: AST.OpenStmt | undefined = e.length === 0 ? undefined : e[e.length - 1].openStatement();
			(last === undefined ? e : e.slice(0, -1)).forEach(function (s) {
				s.evaluate(context);
			});
			x = last;
		}
	},
	openStatement: function () {
		return this;
	}
});

augment(AST.ForEachColoredNode, {
	/** @spec Stmt⟦f:AST.ForEachColoredNode⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦f:AST.ForEachColoredNode⟧[run] */
		forEachColoredNode(context, this);
	}
});

/**
 * StatementMeaning(n): the meaning of the macro n used as statements: a macro statement, and the macro that
 * \tikzgraphforeachcolorednode calls.
 */
/** @spec StatementMeaning */
function statementMeaning(context: DrawingContext, n: string): Meaning {
	/** @branch StatementMeaning[run] */
	return checkStatementMeaning(n, context.meaning(n));
}

/**
 * CheckStatementMeaning(n, u): the meaning u of the macro n, looked up (Γ.meaning), checked as that of statements: a
 * name without a meaning is undefined, a number or a length is no statement.
 */
/** @spec CheckStatementMeaning */
function checkStatementMeaning(n: string, u: Meaning | undefined): Meaning {
	/** @branch CheckStatementMeaning[run] */
	if (u === undefined) {
		/** @branch CheckStatementMeaning[if u = ⊥] */
		throw reportMacroProblem(n, "undefined");
	}
	if (u.type !== undefined) {
		/** @branch CheckStatementMeaning[if u.type ≠ ⊥] */
		// (a number or a length is a value, no statement)
		throw reportMacroProblem(n, "not usable at this place");
	}
	return u;
}

/**
 * A call of a macro as statements: its name, the place of the call in the input, the rule of the statements that it
 * stands for, and where its arguments are: in the input after it (written), or the one that TikZJax gives it (given).
 */
interface StatementCall {
	readonly name: string;
	readonly span: AST.SourceSpan;
	readonly body: AST.Rule<List<AST.StmtType>>;
	readonly source: {readonly kind: "written"; readonly rest: AST.SourceSpan} | GivenArgument;
}

/**
 * ExpandStatement(u, m) (section 21): the call m of a macro of the meaning u (StatementMeaning) that stands for whole
 * statements: a macro statement AST.MacroStmt(name, rest, body), or the call of a macro with the name of a node
 * (ForEachColoredNode). The macro reads its arguments only from the input after it, or has the one given
 * (MacroArguments); the tokens that its meaning puts are read alone by the rule of the statements that it stands for
 * (m.body: in a picture, statements whose last path may end without ';', <stmts-open>; in \tikzmath, its statements,
 * <math-stmts>), and run as a level of the evaluation (Nested of section 17: the macro statements in them are nested,
 * and counted by the depth); the input after the arguments written is left to the body around the macro (Γ.callRest:
 * AST.OpenStmt). The text of the tokens put is counted (putExpansion, Charge of section 20): a macro whose value grows
 * at each expansion stops by the total size before its depth is reached. The text that the meaning puts may be the text
 * of a computed value (MadeText: a meaning of the tables of section 20), and the name given is one, which become a text
 * read as statements here, as an expansion: so it is not exported.
 */
/** @spec ExpandStatement */
function expandStatement(context: DrawingContext, u: Meaning, m: StatementCall): void {
	/** @branch ExpandStatement[run] */
	const source = m.source;
	let call: {args: UserText[]; omitted: boolean; rest: AST.SourceSpan | undefined};
	if (source.kind === "given") {
		/** @branch ExpandStatement[if m.source が given] */
		// (the name as TikZ writes it, the text of a computed value: Made.name)
		const a = macroArguments(m.name, u, source);
		const args = a.args.map((x) => UserText.of(Made.name(x).text));
		call = {args, omitted: a.omitted, rest: undefined};
	} else {
		/** @branch ExpandStatement[else of if m.source が given] */
		const a = macroArguments(m.name, u, {kind: "written", text: AST.writtenTextOf({span: source.rest})});
		call = {args: a.args, omitted: a.omitted, rest: restOf(source.rest, a.rest)};
	}
	Work.expansions++;
	const emitted = u.emit(context, call.args, call.omitted);
	const expanded = UserText.of(putExpansion(context, openMeaningText(emitted), UserText.constant("")));
	var b = Code.stmts(emitted.asCode(expanded, m.span).span, m.body);
	context.evaluation.nested(function () {
		context.statements(b);
	});
	if (call.rest !== undefined) {
		/** @branch ExpandStatement[if m.source が written] */
		context.callRest = {span: call.rest, value: undefined};
	}
}

/**
 * ForEachColoredNode(f) (section 21): the statement \tikzgraphforeachcolorednode{c}{\m} of the code of an operator of a
 * graph (UserOperator of section 34): the macro \m, looked up once, called with the full name of each node of the color
 * class c among the nodes that the operator runs over (Γ.graphNodes), in their order. A call is no group: a definition
 * of the macro is seen by the next one (tikzlibrarygraphs.code.tex 1566-1583, whose \let reads the macro once).
 */
/** @spec ForEachColoredNode */
function forEachColoredNode(context: DrawingContext, f: AST.ForEachColoredNode): void {
	/** @branch ForEachColoredNode[run] */
	const nodesOf = context.graphNodes;
	if (nodesOf === undefined) {
		/** @branch ForEachColoredNode[if Γ.graphNodes = ⊥] */
		throw reportMacroProblem("\\tikzgraphforeachcolorednode", "not usable at this place");
	}
	const u = statementMeaning(context, f.macro);
	for (const x of nodesOf(Read.name(context, f.name)))
		expandStatement(context, u, {
			name: f.macro,
			span: f.span,
			body: TikzParser.stmtsOpen,
			source: {kind: "given", name: x}
		});
}

// (the size of the picture is empty again, \pgfresetboundingbox, pgfcorescopes.code.tex 199-204: in a cell of a
// matrix, that of the cell, as the cell is in \pgfinterruptboundingbox)
augment(AST.ResetBoundingBox, {
	evaluate: function (context) {
		context.currentBox().rect = undefined;
	}
});

augment(AST.UseLibrary, {
	/** @spec Stmt⟦w'\usetikzlibrary' u⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\usetikzlibrary' u⟧[run] */
		useLibrary(context, this);
	}
});

/**
 * UseLibrary(u): the libraries of u, each loaded with the libraries that it loads; an empty item is skipped
 * (\pgfutil@for in \use@@tikzlibrary and \use@@pgflibrary, tikz.code.tex 5566-5572, pgfutil-common.tex 363-368).
 */
/** @spec UseLibrary */
function useLibrary(context: DrawingContext, u: AST.UseLibrary): void {
	/** @branch UseLibrary[run] */
	if (u.layer === "gd") {
		/** @branch UseLibrary[if u.layer = "gd"] */
		// (the algorithms of graph drawing are built in: \usegdlibrary only loads their files in TikZ,
		// pgflibrarygraphdrawing.code.tex 1095-1106)
		return;
	}
	u.names
		.toArray()
		.filter(function (o) {
			return o.isSome();
		})
		.map(function (o) {
			return o.get;
		})
		.forEach(function (n) {
			if (u.layer === "pgf") {
				/** @branch UseLibrary[if u.layer = "pgf"] */
				usePgfLibrary(context.env, n);
			} else {
				/** @branch UseLibrary[else of if u.layer = "pgf"] */
				useTikzLibrary(context.typesetter.page.libs, context.env, n);
			}
		});
}

// ======== 36. \foreach

// Foreach⟦w'\foreach' head w'in' list body⟧: each iteration in its group (RunLoop)
augment(AST.Foreach, {
	/** @spec Stmt⟦<foreach-stmt>⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦<foreach-stmt>⟧[run] */
		foreach(context, this);
	}
});

/** @spec Foreach⟦w'\foreach' head w'in' list body⟧ */
function foreach(context: DrawingContext, f: AST.Foreach): void {
	/** @branch Foreach⟦w'\foreach' head w'in' list body⟧[run] */
	var body = f.body;
	loop(
		context,
		f.head,
		f.list,
		function (r) {
			context.group(r);
		},
		function (k, run) {
			context.group(run);
		},
		function () {
			context.statements(body);
		}
	);
}

// Stmt⟦AST.BreakForeach()⟧: the record of the innermost loop is stopped (\global\pgffor@continuefalse, pgffor.code.tex
// 411); outside of a loop, nothing, as in TikZ (the next loop starts with the flag again: pgffor.code.tex 95, 197)
augment(AST.BreakForeach, {
	/** @spec Stmt⟦AST.BreakForeach()⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦AST.BreakForeach()⟧[run] */
		var L = context.env.loop;
		if (L !== undefined) {
			/** @branch Stmt⟦AST.BreakForeach()⟧[if Λ.loop ≠ ⊥] */
			L.stop = true;
		}
	}
});

// the options of \foreach: the values in Λ.loopOpts, which LoopStart reads (a key of /pgf/foreach/ outside of the head
// of a \foreach has no loop to set: nothing); count also gives the first value of its counter, its from read here, as
// TikZ reads it in the code of the key (CountStart)
var loopOption = function (c: DrawingContext, f: (o: LoopOptions) => void): void {
	var o = c.env.loopOpts;
	if (o !== undefined) {
		f(o);
	}
};
// (var adds a variable as a written one does: AddLoopVariable; var/.code=\pgffor@var@add#1\pgffor@stop, pgffor.code.tex
// 609)
Keys.define("/pgf/foreach/var", function (c, v) {
	loopOption(c, function () {
		addLoopVariable(
			c,
			withReadValue(c, v, (x) => x.text)
		);
	});
});
Keys.define("/pgf/foreach/count", function (c, v) {
	loopOption(c, function (o) {
		o.before = o.before.concat([{kind: "count", code: v, counter: o.counter.length}]);
		o.counter = o.counter.concat([withReadValue(c, v, (x) => countStart(c, x))]);
	});
});
// (evaluate and assign run in each iteration in their order with count, evaluate once and assign once in the first one:
// \pgffor@assign@before@code and \pgffor@assign@once@code, pgffor.code.tex 619-622, 664-680)
Keys.define("/pgf/foreach/evaluate", function (c, v) {
	loopOption(c, function (o) {
		o.before = o.before.concat([{kind: "evaluate", code: v}]);
	});
});
Keys.define("/pgf/foreach/assign", function (c, v) {
	loopOption(c, function (o) {
		o.before = o.before.concat([{kind: "assign", code: v}]);
	});
});
Keys.define("/pgf/foreach/evaluate once", function (c, v) {
	loopOption(c, function (o) {
		o.once = o.once.concat([{kind: "evaluate", code: v}]);
	});
});
Keys.define("/pgf/foreach/assign once", function (c, v) {
	loopOption(c, function (o) {
		o.once = o.once.concat([{kind: "assign", code: v}]);
	});
});
Keys.define("/pgf/foreach/remember", function (c, v) {
	loopOption(c, function (o) {
		o.remember = o.remember.concat([v]);
	});
});
// (the ends of ... are read as expressions without it, so the key reads its value and does nothing: section 38,
// issue-foreach-range-expr)
Keys.define("/pgf/foreach/parse", function (c, v) {
	Read.bool(c, v);
});
// (the list of a later \foreach expanded as a whole before its items are read, until the group ends: Λ.expandList, read by
// LoopStart; expand list/.is if, pgffor.code.tex 627-629, a conditional that \foreach does not reset, 49-57)
Keys.define("/pgf/foreach/expand list", function (c, v) {
	c.env.expandList = Read.bool(c, v);
});

augment(AST.Path.Foreach, {
	/** @spec Path⟦(w'\foreach' | w'foreach') f⟧ */
	evaluate: function (context, place) {
		/** @branch Path⟦(w'\foreach' | w'foreach') f⟧[run] */
		pathForeach(context, this.f, function (g) {
			groupElements(context, g.body, place);
		});
		return place;
	}
});

// (node foreach, pic foreach: the item is placed in each iteration of the loops, as TikZ puts node … in the body of
// the \foreach of each loop, tikz.code.tex 4410-4421; on a segment, as a label of it)
augment(AST.Path.NodeForeach, {
	/** @spec Path⟦AST.Path.NodeForeach(f, item)⟧ */
	evaluate: function (context, place) {
		/** @branch Path⟦AST.Path.NodeForeach(f, item)⟧[run] */
		place(context, this);
		return place;
	},
	/** @spec Place⟦AST.Path.NodeForeach(f, item)⟧ */
	place: function (context, timer, inherit) {
		/** @branch Place⟦AST.Path.NodeForeach(f, item)⟧[run] */
		var item = this.item;
		// (an item whose reading stopped at an open call leaves the text after it in each round, the same text: the
		// level around reads it once, after the loop, OpenRest; with no rounds, the item is not placed, and the call is
		// read with its definition after the loop, Pass, so that the reading goes on after it as with rounds: TikZ draws
		// the path after a node foreach of no rounds)
		var left: DrawingContext["callRest"] = undefined;
		var rounds = 0;
		pathForeach(context, this.f, function () {
			rounds++;
			item.place(context, timer, inherit);
			left = context.takeCallRest() ?? left;
		});
		if (rounds === 0) {
			/** @branch Place⟦AST.Path.NodeForeach(f, item)⟧[if 回がない] */
			left = item.pass(context);
		}
		context.callRest = left;
	}
});

/**
 * PathForeach(f, run): the loops of f, each iteration in its group (ForeachIteration, by RunLoop), with the inner loop
 * or run(g) in the innermost loop g as its body.
 */
/** @spec PathForeach */
function pathForeach(context: DrawingContext, f: AST.PathForeach, run: (g: AST.PathForeach) => void): void {
	/** @branch PathForeach[run] */
	loop(
		context,
		f.head,
		f.list,
		function (r) {
			foreachIteration(context, r);
		},
		function (k, r) {
			foreachIteration(context, r);
		},
		function () {
			if (f.inner.isSome()) {
				/** @branch PathForeach[if f.inner ≠ ⊥] */
				pathForeach(context, f.inner.get, run);
			} else {
				/** @branch PathForeach[else of if f.inner ≠ ⊥] */
				run(f);
			}
		}
	);
}

// ======== the entries

/**
 * Evaluates a command of the page where MathJax reads it (evaluateCommand of Kinds, with Γ.page), on env, the page
 * state of its place, and gives the page state after it (Π.libs is changed as the command runs; a picture leaves env as
 * it is). A definition of the page that MathJax runs too is evaluated so, without a node, for the meaning that TikZJax
 * attaches to MathJax's definition (CommitDefinition of section 21).
 */
export function evaluateAtPage(
	command: TikzCommand,
	site: CommandSite | undefined,
	env: Env,
	typesetter: Typesetter,
	evaluation: EvaluationState
): Env {
	var context = pageContext(env, typesetter, evaluation);
	evaluateCommand(command, site, context);
	return context.env;
}

/**
 * The drawing context of the page on env, the page state of a place (Γ.page): where the page evaluates and gives the
 * text of a meaning (MathJaxEdef), in the state of the evaluation of the command that it is for (section 19).
 */
export function pageContext(env: Env, typesetter: Typesetter, evaluation: EvaluationState): DrawingContext {
	return new DrawingContext(env, typesetter, resolveMeaning, evaluation, {kind: "text", origin: "page"});
}
