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
 *    tex/generic/pgf/basiclayer/pgfcorepathusage.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypatterns.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypatterns.meta.code.tex
 *    tex/generic/pgf/libraries/pgflibrarypatterns.meta.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Mark Wibrow
 *    (tikzlibrarypatterns.meta.code.tex, pgflibrarypatterns.meta.code.tex),
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the steps of the use of a path (\tikz@finish: the actions,
 *    the scope of its options, the clip), the codes of the mode of a path, the dashes (the keys that set the dash of
 *    the path, and the off part that dash expand off makes longer), the double lines, the fading of a path, and the
 *    fill of a pattern with the pattern color when the options are used (with the options of the parameters of its
 *    name, set over their defaults), the keys of \tikzdeclarepattern, and the instance of a declared pattern from its
 *    code, written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The use of the paths of the evaluation (Part II of docs/tikz_language_specification.html, section 26): the path
// statement, the steps of the use of a path (Finish), the dashes, the patterns, the shadings and the fadings.

import {error, unknownKind} from "../../../core/tikz/TikzError.js";
import {NameTable} from "../../../core/tikz/NameTable.js";
import type {DeclaredPattern, PatternUse} from "../Patterns.js";
import type {Pattern} from "../Graphics.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {AST, NOVALUE, isMissing} from "../../../input/tikz/TikzNodes.js";
import type {NoValue} from "../../../input/tikz/TikzNodes.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import {TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";
import type {CodeText} from "../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point, Transform, Rect, Segment, PathData} from "../../../util/tikz/Geometry.js";
import {Code, SOLID, SoftMask, fillColorOf} from "../Env.js";
import type {Env, PathEnv, PathPiece, GraphicState, ModeCode, DashLengths, ValuePart} from "../Env.js";
import {DrawingContext} from "../DrawingContext.js";
import {Keys, runUserStatements} from "../Keys.js";
import type {KeyArg} from "../Keys.js";
import {Made, expandTokens, follow, resolveMeaning} from "../Macros.js";
import {Read, part, readAngle, withReadValue} from "../Read.js";
import {Modes} from "../Modes.js";
import type {Animation, AnimationValue} from "../Graphics.js";
import {sample} from "../Graphics.js";
import type {Contour} from "../Objects.js";
import {Shape, fadingFit, isGradient} from "../Shapes.js";
import type {MarkerSet, DrawAttrs, Shading, ShadingStop, Fading} from "../Shapes.js";
import {Colors} from "../../../util/tikz/Colors.js";
import type {Color} from "../../../util/tikz/Colors.js";
import type {ShapeUse} from "../NodeShapes.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {Decorations} from "../Decorations.js";
import {augment, inPicture} from "./Kinds.js";
import {degree} from "./Values.js";
import {scanPoint} from "./Coordinates.js";
// The canvases opened by Finish belong to the layer on which that path is used.
import {canvasTransform, claimId, idScope, layerCanvasScope as canvasScope, useOptions} from "./Scopes.js";
import type {PartOf} from "./Scopes.js";
import {emit, emitCanvas, pathElements, round} from "./Paths.js";
import {arrows} from "./Arrows.js";
import {decorate} from "./Decorating.js";

/** BaseContour(geometry): later explicit values override earlier ones on the same element. */
/** @spec BaseContour */
function baseContour(geometry?: readonly Contour[]): Contour | undefined {
	return geometry?.filter((a) => a.base).at(-1);
}

/** DataOfFirst(geometry): the first timed path supplies bounds if there is no resting path. */
/** @spec DataOfFirst */
function dataOfFirst(geometry?: readonly Contour[]): PathData {
	for (const a of geometry ?? []) for (const v of a.values) if (v.kind === "path") return v.path;
	return [];
}

/** PathAnimations(geometry): keep evaluated arrow options out of the drawing and of MathML. */
/** @spec PathAnimations */
function pathAnimations(geometry?: readonly Contour[]): Animation[] | undefined {
	return geometry?.map(({tips: _tips, frame: _frame, ...a}) => a);
}

/** Bounded(geometry): a resource with fixed bounds needs a finite range. */
/** @spec Bounded */
function bounded(geometry?: readonly Animation[]): void {
	const track = geometry?.find(
		(a) => a.repeat?.accumulate && a.repeat.count === undefined && a.repeat.dur === undefined
	);
	if (track)
		throw error(
			`An accumulating ${track.attribute === "stroke-width" ? "line width" : "path"} here needs a repeat count or duration`
		);
}

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface PathStmt {
			evaluate(context: DrawingContext): void;
		}
	}
}

// ======== the path statement

augment(AST.PathStmt, {
	/** @spec Stmt⟦<path-stmt>⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦<path-stmt>⟧[run] */
		pathStmt(context, this.cmd, this.elems, this.end);
	}
});

/**
 * PathStmt⟦c elems e⟧: the commands of the statements are expanded into the elements when they are read (section 3);
 * out of a picture, the error names the command c written.
 */
/** @spec PathStmt⟦c elems e⟧ */
function pathStmt(context: DrawingContext, c: string, elems: List<AST.PathElemType>, e: AST.PathStmt["end"]): void {
	/** @branch PathStmt⟦c elems e⟧[run] */
	inPicture(context, c);
	pathStatement(context, function () {
		pathElements(context, elems);
		// (a path whose reading stopped at an open call: its end, the end of a path in the body around, after the
		// elements read where the call is used)
		follow(context, e, function () {
			return;
		});
	});
}

/**
 * PathStatement(body): a statement \path …; — written, or made by a procedure (a node and an edge of a graph, a day of
 * a calendar): a group with the path of SubPath(body).
 */
/** @spec PathStatement */
export function pathStatement(context: DrawingContext, body: () => void): void {
	/** @branch PathStatement[run] */
	var freeze = false,
		endMove = context.lastMove;
	var scopeMask: Fading | undefined = undefined;
	context.group(function () {
		var done = subPath(context, body);
		freeze = done.path.usedModes.has("clip") || done.path.usedModes.has("bb");
		endMove = done.lastMove;
		scopeMask = done.path.scopeMask;
	});
	// (the path of a statement is not an interrupted path: its last move-to stays, as \pgfsyssoftpath@lastmoveto)
	context.moved(endMove);
	if (freeze) {
		/** @branch PathStatement[if freeze] */
		context.bbFrozen = true;
	}
	// (the scope fading of the path stays in its scope, as the soft mask of the graphics state: tikz.code.tex 2263-2276)
	if (scopeMask !== undefined) {
		/** @branch PathStatement[if mask ≠ ⊥] */
		context.env.setGraphic({softMask: SoftMask.of(scopeMask)});
	}
}

// ======== 26. the use of the paths

/** DrawAttrs(data): the drawing attributes of Λ for the use of the path data. */
function drawAttrs(context: DrawingContext, data: PathData): Partial<DrawAttrs> {
	// (the drawing state written since the box started (Λ.outState: in full outside of the objects of a path), and the
	// rule, which PGF reads when it paints, \ifpgfsys@eorule: pgfsys-common-pdf.def 27-29)
	var env = context.env;
	return {...env.outState, rule: env.rule};
}

/** DashLengths(pattern): evaluate the alternating lengths with the current line width. */
/** @spec DashLengths */
export function dashLengths(context: DrawingContext, pattern: AST.DashPattern): number[] {
	return pattern.parts.toArray().map((p) => Read.length(context, p.len));
}

/** PendingDash(d): resolve the pattern of either a dash or a dash pattern at its use. */
/** @spec PendingDash */
export function pendingDash(context: DrawingContext, d: NonNullable<Env["dash"]>): number[] {
	/** @branch PendingDash[run] */
	return part(context, d, (v) => withReadValue(context, v, (pattern) => dashLengths(context, pattern)));
}

/**
 * SetDash(): the \pgfsetdash that dash pattern, dash phase and dash add to the options (Λ.pending), with Λ.dash: when
 * the options are used, the dash of the graphic state is its lengths and the phase Λ.dashPhase then (with the line
 * width then); no parts is solid.
 */
/** @spec SetDash */
function setDash(context: DrawingContext): void {
	/** @branch SetDash[run] */
	var d = context.env.dash;
	// (the lengths are read when the options are used, \the\pgflinewidth too: section 38, issue-kept-value-timing)
	context.env.addOption(function () {
		if (d === undefined) {
			/** @branch SetDash[if d = ⊥] */
			context.env.setGraphic({dashState: SOLID});
		} else {
			/** @branch SetDash[else of if d = ⊥] */
			// (the lengths of the on and off parts of the dash pattern, as written)
			var ds = pendingDash(context, d);
			context.env.setGraphic({
				dashState:
					ds.length === 0
						? /** @branch SetDash[if ds = []] */ SOLID
						: /** @branch SetDash[else of if ds = []] */ {dash: ds, phase: phase(context)}
			});
		}
	});
}

/** Phase(): the phase of the dash now (Λ.dashPhase; none is 0pt). */
/** @spec Phase */
export function phase(context: DrawingContext): number {
	/** @branch Phase[run] */
	var p = context.env.dashPhase;
	return p === undefined
		? /** @branch Phase[if Λ.dashPhase = ⊥] */ 0
		: /** @branch Phase[else of if Λ.dashPhase = ⊥] */ part(context, p, (x) => Read.length(context, x));
}

Keys.define("/tikz/dash pattern", function (c, v) {
	c.env.dash = {kind: "whole", v: v};
	setDash(c);
});
Keys.define("/tikz/dash phase", function (c, v) {
	c.env.dashPhase = {kind: "whole", v: v};
	setDash(c);
});
Keys.define("/tikz/dash", function (c, v) {
	c.env.dash = {kind: "part", v: v, p: "pattern"};
	c.env.dashPhase = {kind: "part", v: v, p: "phase"};
	setDash(c);
});
// (the decorations library is not needed: the features of the libraries are there without \usetikzlibrary)
// (\pgfsetdash with the pattern and the phase made to fit the path when the options are used, tikz.code.tex 158)
Keys.define("/tikz/dash expand off", function (c) {
	c.env.addOption(function (data) {
		c.env.setGraphic({dashState: expandedDash(c, data)});
	});
});

// (the patterns: pattern color keeps the AST of its value, made a color when a pattern uses it (section 22, the reading
// of the values of keys: TikZ expands it when it is set, \edef\tikz@pattern@color{#1}, tikzlibrarypatterns.code.tex 14;
// section 38, issue-kept-value-timing), and pattern adds to the options \pgfsetfillpattern with the pattern of its name
// and that color, over the fill color of the state; no value or an empty value fills only; tikzlibrarypatterns.code.tex
// 14-29, pgfcorepatterns.code.tex 217-220, 266)
Keys.define("/tikz/pattern color", function (c, v) {
	c.env.patternColor = v;
});

// (the keys of \tikzdeclarepattern: each sets its value in its field of Λ (pat…), which DeclarePattern reads in its
// group, as pgfkeys stores them with .store in: pgflibrarypatterns.meta.code.tex 14-48, tikzlibrarypatterns.meta.code.tex
// 32-60; the keys of PGF are reached from /tikz/patterns/ by its unknown keys (below); the type colored and inherently
// colored is colored, the others form only)
Keys.define("/pgf/patterns/name", function (c, v) {
	c.env.patName = Read.name(c, v);
});
Keys.define("/pgf/patterns/type", function (c, v) {
	var t = Read.word(c, v);
	c.env.patColored = t === "colored" || t === "inherently colored";
});
Keys.define("/tikz/patterns/bottom left", function (c, v) {
	c.env.patLl = {kind: "whole", v: v};
});
Keys.define("/tikz/patterns/top right", function (c, v) {
	c.env.patUr = {kind: "whole", v: v};
});
Keys.define("/tikz/patterns/bounding box", function (c, v) {
	c.env.patLl = {kind: "part", v: v, p: "ll"};
	c.env.patUr = {kind: "part", v: v, p: "ur"};
});
Keys.define("/tikz/patterns/tile size", function (c, v) {
	c.env.patTile = v;
});
Keys.define("/tikz/patterns/tile transformation", function (c, v) {
	c.env.patTransformation = v;
});
Keys.define("/pgf/patterns/defaults", function (c, v) {
	c.env.patDefaults = v;
});
// (the parameters name the instances of a pattern in TikZ, which makes one for each of their values; TikZJax makes
// the instance at each use: only whether there are parameters counts, PatternInstance)
Keys.define("/pgf/patterns/parameters", function (c) {
	c.env.patParameters = true;
});
// (the code as written, read as statements where the instance is made: section 14, the parts of code)
Keys.define("/pgf/patterns/code", function (c, v) {
	c.env.patCode = v;
});
Keys.define("/pgf/patterns/set up code", function (c, v) {
	c.env.patSetup = v;
});
// (the units of the code, \pgfsetxvec and \pgfsetyvec before it: pgflibrarypatterns.meta.code.tex 135-137)
Keys.define("/pgf/patterns/x", function (c, v) {
	c.env.patX = v;
});
Keys.define("/pgf/patterns/y", function (c, v) {
	c.env.patY = v;
});
// (the bounding box of the code, with the padding around it, is the bounding box of the pattern, and its size the
// tile: tikzlibrarypatterns.meta.code.tex 47-60)
Keys.define("/tikz/patterns/infer tile bounding box", function (c, v) {
	c.env.patInfer = v;
});
// (an unknown key of \tikzdeclarepattern is the key of /pgf/patterns/, tried: /tikz/patterns/.unknown of
// tikzlibrarypatterns.meta.code.tex 32-35, \pgfkeys{/pgf/patterns/n/.try})
Keys.defineUnknown("/tikz/patterns", function (c, n) {
	return Keys.tryUnder(c, "/pgf/patterns/", n);
});
// (a name makes the key one of the options of the path: the value is read and the pattern made when they are used)
Keys.define("/tikz/pattern", function (c, v) {
	Modes.modeOfValue(c, "fill", v, function () {
		c.env.pathOptions = true;
		c.env.addOption(() => withReadValue(c, v, (x) => usePattern(c, x)));
	});
});

/** The pattern of the value x as the fill; a value that names none sets nothing, as one without a name. */
function usePattern(c: DrawingContext, x: AST.PatternValue | AST.Missing): void {
	if (isMissing(x) || Read.valueKind(c, x) !== "value") {
		return;
	}
	var env = c.env,
		color = env.patternColor;
	var value = color !== undefined ? Read.color(c, color) : Colors.base;
	env.setGraphic({
		fillc: {
			kind: "pattern",
			pattern: patternInstance(c, Read.name(c, x.name), x.opts),
			color: value,
			fillColor: fillColorOf(env.fillc)
		}
	});
}

/**
 * PatternInstance(name, o): the pattern of the name for a use, with the options o written after its name. A name that
 * no pattern of the page has is an error, as \pgfsetfillpattern stops (Undefined pattern: pgfcorepatterns.code.tex
 * 217-220). A pattern with parameters is made in a group, after its defaults and then the options o are set under
 * /pgf/pattern keys/; one without parameters ignores o (\pgfsetfillpattern of pgflibrarypatterns.meta.code.tex
 * 223-264).
 */
/** @spec PatternInstance */
export function patternInstance(context: DrawingContext, name: string, o: Option<AST.Options>): Pattern {
	/** @branch PatternInstance[run] */
	var d = context.typesetter.page.patterns.table.get(name);
	var defaults = d.defaults;
	if (defaults === undefined) {
		/** @branch PatternInstance[if d.defaults = ⊥] */
		return d.make(patternUse(context));
	}
	var keys = defaults;
	return context.group(function () {
		withReadValue(context, keys, (k) => Keys.keys(context, k, "/pgf/pattern keys/"));
		if (o.isSome()) {
			/** @branch PatternInstance[if o ≠ ⊥] */
			Keys.keys(context, o.get.keys, "/pgf/pattern keys/");
		}
		return d.make(patternUse(context));
	});
}

/** The use of a pattern here (PatternUse): the keys of its parameters, and the patterns of \tikzdeclarepattern. */
function patternUse(context: DrawingContext): PatternUse {
	// (a value of TikZJax, read as the values of the macros: its text expanded, then read by ReadRequired)
	var expr = function <S extends string>(value: CodeText<S>): AST.Expr {
		return Read.textExpr(context, expandTokens(context, UserText.constant(value)));
	};
	return {
		length: function (value) {
			return Read.length(context, expr(value));
		},
		number: function (value) {
			return Read.number(context, expr(value));
		},
		angle: function (value) {
			return readAngle(context, expr(value));
		},
		declared: function (d) {
			return declaredInstance(context, d);
		}
	};
}

/**
 * DeclaredInstance(d): the pattern of \tikzdeclarepattern d, made here. Its code is a picture of its own (from the
 * state of the start of a picture, with the keys and the macros of here and no arrow tips: the code of
 * \pgf@pat@declare, pgflibrarypatterns.meta.code.tex 130-155, runs without the transformation and the arrow tips of
 * the place; every picture applies, then the options of its start: section 38, issue-pattern-picture). At its
 * start, the units are x and y of the pattern (1cm when not written, 135-137), the set up code runs (138), and the
 * points (bottom left, top right, tile size) and the tile transformation are read, without the transformation of the
 * place (section 38, issue-pattern-picture); then the code runs. An inferred box is the bounding box of the picture
 * with the padding around it, and its size the tile (tikzlibrarypatterns.meta.code.tex 47-60). A pattern has no
 * texts: a node in its code stops.
 */
/** @spec DeclaredInstance */
export function declaredInstance(context: DrawingContext, d: DeclaredPattern): Pattern {
	/** @branch DeclaredInstance[run] */
	var read: {box?: {ll: Point; ur: Point; tile: Point}; padding: number; T: Transform}[] = [];
	// (the start of the picture of a pattern, its options after every picture: no arrow tips, \pgfsetarrows{-}; the
	// transformation is the identity, \pgftransformreset of tikzlibrarypatterns.meta.code.tex 66-67 and
	// pgflibrarypatterns.meta.code.tex 142; the line width is 1bp, that of a stream of PDF that sets none, as in the
	// figures of the manual, and \pgflinewidth says it too (section 38, issue-pattern-picture: the owner's decision);
	// the units are x and y of the pattern, \pgfsetxvec{\pgfpoint{x}{0pt}}, which is the key x of a length (135-137))
	var units = Keys.native("pattern units", function (c) {
		var unit = function (v: KeyArg<AST.Expr> | undefined): Made<AST.Expr> {
			return Made.number(v === undefined ? 72 / 2.54 : Read.length(c, v), "pt");
		};
		Keys.applyKey(c, "/tikz/x", unit(d.x));
		Keys.applyKey(c, "/tikz/y", unit(d.y));
	});
	var start = AST.keyList(
		...Code.keys("-, reset cm, line width=1bp").items.toArray(),
		new Option.Some<AST.KeyItemType>(units)
	);
	var points = new AST.Native("pattern box", function (pc) {
		var c = pc as DrawingContext;
		var at = (ce: KeyArg<AST.CoordExprType>): Point => scanPoint(c, ce, Geometry.origin);
		var corner = (p: ValuePart<AST.CoordExprType, AST.PatternBox, "ll" | "ur">): Point => part(c, p, at);
		var b = d.box;
		var t = d.transformation;
		var T =
			t !== undefined ? withReadValue(c, t, (keys) => canvasTransform(c, keys)(Geometry.identity)) : Geometry.identity;
		switch (b.kind) {
			case "points":
				read.push({box: {ll: corner(b.ll), ur: corner(b.ur), tile: at(b.tile)}, padding: 0, T: T});
				break;
			case "inferred":
				read.push({box: undefined, padding: Read.length(c, b.padding), T: T});
				break;
		}
	});
	// (each code is read where it was in the body)
	var codeOf = function (name: string, code: KeyArg<AST.Text<UserText>>): AST.StmtType {
		return Keys.native(name, function (c) {
			withReadValue(c, code, (t) => runUserStatements(c, t.span));
		});
	};
	var setup: List<AST.StmtType> =
		d.setup !== undefined ? List.empty.prepend<AST.StmtType>(codeOf("pattern set up code", d.setup)) : List.empty;
	var body: List<AST.StmtType> = setup.concat(List.fromArray<AST.StmtType>([points, codeOf("pattern code", d.code)]));
	var picture = new AST.Picture(new Option.Some(new AST.Options(start)), body);
	var typesetter = context.typesetter;
	var done = typesetter.collect(function () {
		return picture.evaluate(
			new DrawingContext(context.env.nestedPictureStart(), typesetter, resolveMeaning, context.evaluation)
		);
	});
	if (done.texts.length > 0) {
		/** @branch DeclaredInstance[if r に文字がある] */
		// (a pattern has no texts: TikZ stops at a node, \tikz@fig of tikzlibrarypatterns.meta.code.tex 73)
		throw error("You cannot use `\\node' inside a pattern");
	}
	var result = done.result;
	var r = read[0];
	var bb = result.bbox,
		p = r.padding;
	var box = r.box ?? {
		ll: {x: bb.x0 - p, y: bb.y0 - p},
		ur: {x: bb.x1 + p, y: bb.y1 + p},
		tile: {x: bb.x1 - bb.x0, y: bb.y1 - bb.y0}
	};
	return {colored: d.colored, ll: box.ll, ur: box.ur, tile: box.tile, T: r.T, items: result.layers};
}

/**
 * PutOut(objects): the box of the objects of a path, put out in a group with the drawing state written so far
 * (Λ.outState): the paintings in the boxes take from it what their own boxes did not write (\box\tikz@figbox).
 */
/** @spec PutOut */
function putOut(context: DrawingContext, objects: Shape.Group[]): void {
	const state = context.env.outState;
	for (const group of objects) {
		context.emit(new Shape.Group([group], Geometry.identity, state));
	}
}

/**
 * KeepObject(g, behind): an object of the path (a node, a pic, an edge, a child) is kept to be drawn with it: behind,
 * in Ρ.behind, before the path (\tikz@figbox@bg, Step 1 of \tikz@finish); else in Ρ.front, after it (\tikz@figbox,
 * Step 13). behind is Λ.behindPath where TikZ chooses the box, \tikz@whichbox (tikz.code.tex 965-968).
 */
export function keepObject(context: DrawingContext, group: Shape.Group, behind: boolean): void {
	var path = context.pathEnv;
	(behind ? path.behind : path.front).push(group);
}

// (behind path and in front of path, tikz.code.tex 965-966)
Keys.define("/tikz/behind path", function (c) {
	c.env.behindPath = true;
});
Keys.define("/tikz/in front of path", function (c) {
	c.env.behindPath = false;
});

/**
 * ExpandedDash(data): the dash of dash expand off for the path data, with the phase now: the off part of the first on
 * and off of Λ.dash is made longer, so that the dashes fit the length of the path (tikz.code.tex 150-184).
 */
/** @spec ExpandedDash */
function expandedDash(context: DrawingContext, data: PathData): DashLengths {
	/** @branch ExpandedDash[run] */
	var env = context.env;
	var phi = phase(context);
	// (one on and one off: \pgfutil@firstoftwo and \pgfutil@secondoftwo of the pattern, 164-165; TikZ stops otherwise)
	const lengths = env.dash === undefined ? [] : pendingDash(context, env.dash);
	if (lengths.length !== 2) throw error("dash expand off needs a dash pattern of one on and one off");
	const [on, off] = lengths;
	// (the rest is divided by on + off, 175-177: TikZ stops when it is 0, \pgfmathdivide@ of
	// pgfmathfunctions.basic.code.tex 71)
	if (TikzUtil.sameDimension(on + off, 0)) {
		/** @branch ExpandedDash[if Sp(on + off) = 0] */
		throw error("dash expand off needs a dash pattern whose on and off do not add up to 0");
	}
	// (the lengths as \pgfmathmax@ chooses them, comparing dimensions: tikz.code.tex 166-181; the count n as it is)
	var start = TikzUtil.maxDimension(on - phi, 0);
	var rest = Decorations.length(data) - on + 2 * start;
	var n = Math.max(Math.floor(rest / (on + off)), 1);
	return {dash: [on, TikzUtil.maxDimension(rest / n - on, off)], phase: start};
}

/**
 * Finish(o, inherited): take the contour from this path or its enclosing action. The use of the path, in the steps of \tikz@finish of tikz.code.tex: the background (Step 1), the
 * decoration (2), the preactions (3), then, in the scope of the options of the path (5': transform canvas and
 * path fading), the fill, the shading, the path picture, the stroke with its tips and the clip (6–10), the
 * postactions (12) and the nodes (13). options, when it is given, are the options that the path uses and the graphic
 * state they are used from (the frame of a node, from the state before the first use of its options: section 38,
 * issue-node-options-twice), and the part of the object around that the path draws (the background of the node).
 */
/** @spec Finish */
export function finish(
	context: DrawingContext,
	options?: {pending: ((data: PathData) => void)[]; from: GraphicState; around: PartOf},
	inherited?: readonly Contour[]
): void {
	/** @branch Finish[run] */
	var path = context.pathEnv;
	// (the ways of using the path, of Λ: its modes, the codes of the mode and the actions)
	var uses = context.env,
		mode = uses.modes;
	path.usedModes = mode;
	// (Step 1: the box of the objects behind the path, put out in the drawing state before its options, tikz.code.tex 2213)
	putOut(context, path.behind);
	if (uses.decorate) {
		/** @branch Finish[if Λ.decorate] */
		// (the whole path, which starts with its move: \tikz@lib@dec@decorate@path, tikzlibrarydecorations.code.tex
		// 135-161)
		// (the decoration makes a new path with the constructions of the path, \pgfpathlineto and the others, which put
		// their pieces in it as any path (EmitCanvas: the marks of the rounded corners, and the points in the size of
		// the picture when they are made, so that a code of show path construction that resets the bounding box comes
		// after the points before it); it is rounded when it is used, as any path. No decoration leaves the path.)
		var input = path.segs;
		path.segs = [];
		if (
			!decorate(context, input, Geometry.origin, Geometry.origin, function (x) {
				emitCanvas(context, x);
			})
		) {
			/** @branch Finish[if not Decorate(input, 原点, 原点, λ x: EmitCanvas(x))] */
			path.segs = input;
		}
	}
	var data = round(path.segs);
	// (the preactions come before the options of the path are used, so that they start from the drawing state
	// before them, which is that of now: \tikz@preactions; the frame of a node: from the state of the first use of the
	// options of the node, in which TikZ runs its \tikz@finish, tikz.code.tex 4109, 4132-4135)
	// (the actions use the path before the codes of the mode: \tikz@actions@path, tikz.code.tex 2223, 2461-2479)
	const claim = claimId(context, "path", options?.around);
	const part = options?.around;
	const specs = part?.specs ?? claim.specs;
	const tracks = specs.animations.get(part?.part ?? "object") ?? [];
	const own = tracks.filter((a) => a.attribute === "d").map((a) => ({...a, ...specs.contours.get(a)}));
	const geometry = own.length ? own : inherited;
	const value = baseContour(geometry)?.base;
	const widths = tracks.filter((a) => a.attribute === "stroke-width");
	const base = value?.kind === "path" ? value.path : undefined;
	const actionPath = base ?? data;
	const actions = geometry?.map((a) => ({...a, id: undefined}));
	if (mode.has("clip") && claim.id !== undefined) {
		/** @branch Finish[if clip ∈ mode and claim.id ≠ ⊥] */
		context.clipTarget(claim.id);
	}
	// (in the canvas where the path is used: that of the box of a node, tikz.code.tex 4109, 2230; none for a path,
	// whose options are used after them)
	canvasScope(context, function () {
		for (var a = 0; a < uses.preactions.length; a++) {
			action(context, actionPath, uses.preactions[a], actions);
		}
	});
	// (the codes of the mode, in their order, after the preactions: \tikz@mode, tikz.code.tex 2247)
	for (var n = 0; n < uses.modeCodes.length; n++) {
		data = modeCode(context, uses.modeCodes[n], data);
	}
	var env = context.env;
	// (a fading counts as an option when the path is used, \iftikz@mode@fade@path, tikz.code.tex 2245-2250)
	if (mode.has("clip") && (env.pathOptions || mode.has("fade"))) {
		/** @branch Finish[if clip ∈ mode and (Λ.pathOptions or fade ∈ mode)] */
		throw error("extra options are not allowed for a clipping path (as in TikZ)");
	}
	// (the scope fading, Step 5: the soft mask of the scope of the path, before its options are used, for the paintings
	// of the path and those after it in that scope, tikz.code.tex 2263-2276; the line width is the register
	// \pgflinewidth, which the key line width of the path has set as it was read, \pgfmathsetlength in
	// \tikz@semiaddlinewidth, 103)
	if (mode.has("scopefade")) {
		/** @branch Finish[if scopefade ∈ mode] */
		path.scopeMask = fade(context, env.scopeFading, env.lw);
		env.setGraphic({softMask: SoftMask.of(path.scopeMask)});
	}
	context.group(function () {
		// (the options of the path are used now, Step 5': its dash is fixed with its line width and the whole path, and
		// the path picture, Step 8, and the postactions, Step 12, draw in it, in its canvas; UseOptions, CanvasScope)
		if (options !== undefined) {
			/** @branch Finish[if o ≠ ⊥] */
			context.env.setGraphicState(options.from);
			context.env.pending = options.pending;
			// (the scope fading of Step 5 is before the options of Step 5': the state before them has its mask)
			if (path.scopeMask !== undefined) {
				/** @branch Finish[if Ρ.scopeMask ≠ ⊥] */
				context.env.setGraphic({softMask: SoftMask.of(path.scopeMask)});
			}
		}
		useOptions(context, data);
		canvasScope(context, function () {
			// (Step 5'': the id scope of the path, after its options, 2288-2297; none for a clip)
			idScope(
				context,
				claim,
				function () {
					// (the fading of the path, when it has the mode: an option of the path, \iftikz@mode@fade@path,
					// tikz.code.tex 2248-2259; the soft mask of the graphics state, which each painting uses)
					if (mode.has("fade")) {
						/** @branch Finish[if fade ∈ mode] */
						context.env.setGraphic({
							softMask: SoftMask.of(fade(context, context.env.fading, context.env.lw, geometry, widths))
						});
					}
					const main = base ?? data;
					use(context, main, mode, geometry, data);
					if (mode.has("clip")) {
						/** @branch Finish[if clip ∈ mode] */
						bounded(geometry);
						context.clip(main, context.env.rule, pathAnimations(geometry));
					}
					for (var b = 0; b < uses.postactions.length; b++) {
						action(context, actionPath, uses.postactions[b], actions);
					}
					// (Step 13: the box of the objects of the path, put out in the drawing state after its options, 2415)
					putOut(context, path.front);
				},
				!mode.has("clip")
			);
		});
	});
}

/** ModeCode(m, data): the path after the code m of the mode on the path data. */
/** @spec ModeCode */
function modeCode(context: DrawingContext, m: ModeCode, data: PathData): PathData {
	/** @branch ModeCode[run] */
	switch (m.kind) {
		case "name":
			/** @branch ModeCode[case m: ⟨name, n, global⟩] */
			context.namePath(m.name, data, m.global);
			return data;
		case "save":
			/** @branch ModeCode[case m: ⟨save, n⟩] */
			context.savePath(m.name, data);
			return data;
		case "use":
			// (the path saved by save path with the name replaces the path, tikz.code.tex 537)
			/** @branch ModeCode[case m: ⟨use, n⟩] */
			return context.savedPaths().get(m.name);
	}
}

/**
 * Action(path, keys, geometry): a preaction or a postaction, which is a path \path[keys]; on the path (with every path, its own
 * decoration, actions and nodes: \tikz@extra@preaction), from the drawing state where it runs: before the options of
 * the path are used for a preaction, after them for a postaction.
 */
/** @spec Action */
function action(
	context: DrawingContext,
	data: PathData,
	keys: KeyArg<AST.KeyList>,
	geometry?: readonly Contour[]
): void {
	/** @branch Action[run] */
	var main = context.pathEnv;
	context.group(function () {
		subPath(
			context,
			function () {
				var path = context.pathEnv;
				path.segs = data.slice();
				path.bbox = main.bbox;
				path.start = main.start;
				withReadValue(context, keys, (k) => Keys.keys(context, k));
			},
			geometry
		);
	});
}

/**
 * SubPath(body, geometry): a path, \path …; — of a statement (PathStatement), or made by a procedure (an edge, the edge of a
 * child, the node of a child, an action): a new path in which every path and body are evaluated, then Finish.
 * It gives the state of the finished path and Γ.lastMove at its end (which newpath restores).
 */
/** @spec SubPath */
export function subPath(
	context: DrawingContext,
	body: () => void,
	geometry?: readonly Contour[]
): {path: PathEnv; lastMove: Point} {
	/** @branch SubPath[run] */
	return context.newpath(function () {
		context.pathEnv.read = true;
		// (a path starts at the origin: \tikz@lastx and \tikz@lastxsaved are 0pt, tikz.code.tex 2114-2117)
		context.pathEnv.L = {x: 0, y: 0};
		context.pathEnv.S = {x: 0, y: 0};
		Keys.styledOptions(context, [Keys.styleTry("every path")]);
		body();
		finish(context, undefined, geometry);
		return {path: context.pathEnv, lastMove: context.lastMove};
	});
}

/**
 * Use(path, mode, geometry, original): the fill, the shading, the path picture, and the stroke with its tips (Steps 6–10 of
 * \tikz@finish). A stroke adds half its line width around the path to the size of the picture (\pgfusepath).
 */
/** @spec Use */
function use(
	context: DrawingContext,
	data: PathData,
	mode: Set<string>,
	geometry?: readonly Contour[],
	original = data
): void {
	/** @branch Use[run] */
	var path = context.pathEnv;
	var items: Shape[] = [];
	const animations = pathAnimations(geometry);
	if (mode.has("fill") && (mode.has("shade") || mode.has("pathpicture"))) {
		/** @branch Use[if fill ∈ mode and (shade ∈ mode or pathpicture ∈ mode)] */
		items.push(new Shape.Paint(data, true, false, drawAttrs(context, data), animations));
	}
	function shade(sh: Shading): void {
		if (!isGradient(sh)) {
			/** @branch Use[if not IsGradient(s)] */
			bounded(geometry);
		}
		items.push(new Shape.Shade(data, sh, drawAttrs(context, data), animations));
	}
	if (mode.has("shade")) {
		/** @branch Use[if shade ∈ mode] */
		var sh = shading(context, path.bbox ?? Geometry.pathRange(data) ?? Geometry.pathRange(dataOfFirst(geometry)));
		if (sh !== undefined) {
			shade(sh);
		}
	}
	if (path.bar !== undefined) {
		shade(path.bar);
	}
	for (var i = 0; i < items.length; i++) {
		context.emit(items[i]);
	}
	if (mode.has("pathpicture")) {
		/** @branch Use[if pathpicture ∈ mode] */
		pathPicture(context, original);
	}
	var f = mode.has("fill") && !mode.has("shade") && !mode.has("pathpicture");
	var d = mode.has("draw");
	if (f || d) {
		// (a double line: the setup of Step 9 in a group around the stroke, \tikz@double@setup, tikz.code.tex 2376-2405)
		/** @branch Use[if f or d] */
		context.group(function () {
			if (d && mode.has("double")) {
				/** @branch Use[if d and double ∈ mode] */
				doubleSetup(context);
			}
			stroke(context, data, f, d, mode.has("clip"), true, geometry);
		});
	} else if (!mode.has("clip") && getsTips(context, data, false)) {
		// (a path used without drawing, filling or clipping gets its tips only, with tips=true or proper: the branch
		// of no action of \pgfusepath, pgfcorepathusage.code.tex 133-145)
		/** @branch Use[if clip ∉ mode and GetsTips(path, 偽)] */
		arrows(context, data).tips.forEach(function (t) {
			context.emit(t);
		});
	}
}

/**
 * DoubleSetup(): the line width of the path becomes that of the two lines and the space between them, and the inner
 * line has the width of the space (\tikz@double@setup: 0.6pt by default, double distance, double distance between line
 * centers; tikz.code.tex 204-232).
 */
function doubleSetup(context: DrawingContext): void {
	var env = context.env,
		lw = env.lw,
		s = env.doubleSetup;
	var d = s !== undefined ? s.d : 0.6;
	// (\pgflinewidth=…, \pgfsetlinewidth{\pgflinewidth}: the register and the graphic state)
	if (s !== undefined && s.centers) {
		env.lw = lw + d;
		env.innerLw = d - lw;
	} else {
		env.lw = 2 * lw + d;
		env.innerLw = d;
	}
	env.setGraphic({lwState: env.lw});
}

/** SamePath(a, b): compare the commands and all their points, including the controls. */
/** @spec SamePath */
function samePath(a: PathData, b: PathData): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (a[i].op !== b[i].op) return false;
		const points = Geometry.segmentPoints(b[i]);
		if (Geometry.segmentPoints(a[i]).some((p, k) => !Geometry.equals(p, points[k]))) return false;
	}
	return true;
}

/**
 * Stroke(data, f, d, c, t, geometry): the fill and the stroke of the path with its tips (Step 10, \pgfusepath): the inner line of
 * a double line is stroked after the path, before the tips (\pgf@stroke@inner@line, pgfcorepathusage.code.tex 159-166,
 * 256-266). A path that clips (c) is used as it is, with no tips and no inner line (the branch of the clip, 168-172).
 * A path that a shape uses itself (not t) has no tips and no shortening (\pgfsetarrows{-} and \pgfsetshortenstart{0pt}
 * in its code, ShapeUse). A stroke adds half its line width around the path to the size of the picture.
 */
/** @spec Stroke */
function stroke(
	context: DrawingContext,
	data: PathData,
	f: boolean,
	d: boolean,
	c: boolean,
	t: boolean,
	geometry?: readonly Contour[]
): void {
	/** @branch Stroke[run] */
	var env = context.env,
		path = context.pathEnv;
	function prepare(p: PathData) {
		return d && !c && t && getsTips(context, p, true)
			? /** @branch Stroke[if d and not c and t and GetsTips(path, 真)] */ arrows(context, p, !!geometry)
			: /** @branch Stroke[else of if d and not c and t and GetsTips(path, 真)] */ {path: p, tips: []};
	}
	const resting = baseContour(geometry);
	const shortened = env.bind(resting?.tips ?? {}, () => prepare(data));
	let strokePath = shortened.path;
	const attrs = drawAttrs(context, data);
	const markers: MarkerSet[] = [];
	if (!resting?.frame && shortened.markers)
		markers.push({resting: true, start: shortened.markers.start ?? [], end: shortened.markers.end ?? []});
	const contours = geometry?.map((track, index) => {
		const {tips, frame, ...a} = track;
		const source = frame?.source ?? a;
		if (!source.times.length) return {...a, base: undefined};
		const local = {
			...source,
			id: undefined,
			base: undefined,
			repeat: source.repeat && {...source.repeat, accumulate: false}
		};
		const frames = env.bind(tips ?? {}, () =>
			source.values.map((v) => (v.kind === "path" ? prepare(v.path) : undefined))
		);
		// The movie interpolates shortened paths and marker outlines, in their respective coordinates.
		function atSnapshot(values: AnimationValue[], fallback: PathData, clock = source): PathData {
			if (!frame) return fallback;
			const {value: v} = sample({...clock, values}, frame.time, frame.after, frame.start);
			return v?.kind === "path" ? v.path : fallback;
		}
		function side(name: "start" | "end"): Shape.Paint[] {
			const first = frames.find((f) => f?.markers?.[name]?.length)?.markers?.[name] ?? [];
			return first.map((tip, i) => {
				const paths = frames.map((f) => f?.markers?.[name]?.[i]?.path ?? [{op: "M" as const, p: Geometry.origin}]);
				if (paths.every((p) => samePath(p, tip.path))) return tip;
				const values = paths.map((path): AnimationValue => ({kind: "path", path}));
				if (frame) return new Shape.Paint(atSnapshot(values, tip.path, local), tip.fill, tip.stroke, tip.gs);
				return new Shape.Paint(tip.path, tip.fill, tip.stroke, tip.gs, [{...local, values}]);
			});
		}
		const start = side("start"),
			end = side("end");
		markers.push({index, resting: !!frame, start, end});
		const values = source.values.map((v, i): AnimationValue => {
			const frame = frames[i];
			return frame ? {kind: "path", path: frame.path} : v;
		});
		if (frame) {
			strokePath = atSnapshot(values, strokePath);
			return {...a, base: undefined, values: []};
		}
		return {...a, base: undefined, values};
	});
	const ends = markers.some((m) => m.start.length || m.end.length) ? markers : undefined;
	var items: Shape[] = [new Shape.Paint(strokePath, f, d, attrs, contours, ends)];
	if (d && !c && TikzUtil.compareDimensions(env.innerLw, 0) > 0) {
		// (the inner color, as written, evaluated now: \pgf@stroke@inner@line, pgfcorepathusage.code.tex 256)
		/** @branch Stroke[if d and not c and Sp(Λ.innerLw) > 0] */
		var p = Read.paint(
			context,
			env.innerColor === undefined
				? /** @branch Stroke[if Λ.innerColor = ⊥] */ NOVALUE
				: /** @branch Stroke[else of if Λ.innerColor = ⊥] */ env.innerColor
		);
		var inner =
			p === undefined
				? /** @branch Stroke[if x = ⊥ or x が色でない] */ Colors.gray(1)
				: /** @branch Stroke[else of if x = ⊥ or x が色でない] */ p;
		items.push(
			new Shape.Paint(strokePath, false, true, Object.assign({}, attrs, {stroke: inner, lw: env.innerLw}), contours)
		);
	}
	items = items.concat(shortened.tips);
	for (var i = 0; i < items.length; i++) {
		context.emit(items[i]);
	}
	// (half the line width is added when the size of the picture is not empty: \ifdim\pgf@picmaxx=-16000pt,
	// pgfcorepathusage.code.tex 118)
	if (d && path.bbox !== undefined && context.currentBox().rect !== undefined) {
		/** @branch Stroke[if d and CurrentBox() が空でない] */
		var h = env.lw / 2;
		var bb = path.bbox;
		[
			{x: bb.x0 - h, y: bb.y0 - h},
			{x: bb.x1 + h, y: bb.y1 + h}
		].forEach(function (p) {
			context.addbbOnly(p);
		});
	}
}

/**
 * ShapeUse(u, M): a path that a shape uses itself (ShapeUse of NodeShapes.ts), in a path of its own: its pieces put in
 * the canvas by M, the transformation of the node, and filled and stroked in the drawing state of the node, without tips
 * and shortening (the code of a layer of the shape, \pgfusepath in it: pgfmoduleshapes.code.tex 78-79, 91-92), filled
 * in the fill color of u if it has one (the code of the layer in its scope sets it: \pgfsetfillcolor).
 */
/** @spec ShapeUse */
export function shapeUse(context: DrawingContext, u: ShapeUse, M: Transform): void {
	/** @branch ShapeUse[run] */
	context.group(function () {
		if (u.fillColor !== undefined) {
			/** @branch ShapeUse[if u.fillColor ≠ ⊥] */
			context.env.setGraphic({fillc: u.fillColor});
		}
		context.newpath(function () {
			u.pieces.forEach(function (x) {
				emitCanvas(
					context,
					Piece.map(
						function (p) {
							return Geometry.apply(M, p);
						},
						[x]
					)[0]
				);
			});
			if (u.fill || u.stroke) {
				/** @branch ShapeUse[if u.fill or u.stroke] */
				stroke(context, round(context.pathEnv.segs), u.fill, u.stroke, false, false);
			}
		});
	});
}

/**
 * QuickUse(data, fill, stroke): a path of its own (data before Λ.T) filled and stroked at once in the drawing
 * attributes of Λ, without the tips, the shortening and the options of a path, and without half the line width in the
 * size: only the points of the path count (\pgfusepathqfillstroke and the others, pgfcorequick.code.tex 85-125: the
 * plot marks). The quick use does not round the corners: it draws the soft path as it is (pgfcorequick.code.tex
 * 100-126), where the marks of the rounded corners draw nothing (pgfsyssoftpath.code.tex 195): DropMarks.
 */
export function quickUse(context: DrawingContext, data: PathData, fill: boolean, stroke: boolean): void {
	context.newpath(function () {
		data.forEach(function (s) {
			emit(context, Piece.made(s));
		});
		var segs = dropMarks(context.pathEnv.segs);
		context.emit(new Shape.Paint(segs, fill, stroke, drawAttrs(context, segs)));
	});
}

/** DropMarks(segs): the path without its marks of rounded corners (as the quick use draws it). */
function dropMarks(segs: readonly PathPiece[]): PathData {
	return segs.filter(function (s): s is Segment {
		return s.op !== "R";
	});
}

/**
 * GetsTips(path, drawn): whether the path gets its tips by the key tips (Λ.tipsMode): a drawn path unless never, a
 * path that is not drawn with true or proper; and with on proper draw or proper, only a proper path
 * (\pgf@path@setup@tempswa, \pgf@path@check@proper, pgfcorepathusage.code.tex 175-237).
 */
function getsTips(context: DrawingContext, data: PathData, drawn: boolean): boolean {
	var m = context.env.tipsMode;
	var on = drawn ? m !== "never" : m === "true" || m === "proper";
	return on && (m === "on proper draw" || m === "proper" ? proper(data) : true);
}

/**
 * Proper(path): whether the last subpath of the path has a point other than its start (\pgf@path@check@proper@: a
 * move to sets the start again; pgfcorepathusage.code.tex 220-237).
 */
function proper(data: PathData): boolean {
	var start: Point | undefined,
		moved = false;
	data.forEach(function (s) {
		if (s.op === "M") {
			start = s.p;
			moved = false;
		} else if (start !== undefined) {
			moved =
				moved ||
				Geometry.segmentPoints(s).some(function (p) {
					return !Geometry.equals(p, start as Point);
				});
		}
	});
	return moved;
}

/** Shading(bb): the shading of Λ.shading over the range bb of the path, turned by Λ.shadingAngle (read now: ReadAngle). */
/** @spec Shading */
function shading(context: DrawingContext, bb: Rect | undefined): Shading | undefined {
	/** @branch Shading[run] */
	if (bb === undefined) {
		return undefined;
	}
	var w = bb.x1 - bb.x0,
		h = bb.y1 - bb.y0;
	var C = {x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2};
	var a = readAngle(context, context.env.shadingAngle);
	var ca = Math.abs(Math.cos(a * degree)),
		sa = Math.abs(Math.sin(a * degree));
	var q = ca + sa;
	var bp50 = 50 * TikzConstants.units.bp;
	var sx = (w * ca + h * sa) / q / bp50;
	var sy = (w * sa + h * ca) / q / bp50;
	if (TikzUtil.compareDimensions(sx, 0.0001) < 0 || TikzUtil.compareDimensions(sy, 0.0001) < 0) {
		/** @branch Shading[if Sp(sx) < Sp(0.0001) or Sp(sy) < Sp(0.0001)] */
		return undefined;
	}
	return namedShading(context, Geometry.composeAll(Geometry.shift(C), Geometry.rotate(a), Geometry.scale(sx, sy)));
}

/**
 * NamedShading(T): the shading of the name Λ.shading with the colors of the shading keys in Λ, mapped by T (the
 * declarations of TikZ: axis a vertical shading, radial and ball radial ones, tikz.code.tex 628-652; bilinear
 * interpolation of the library shadings a bilinear one, pgflibraryshadings.code.tex 271-305). The name is the
 * AST of the value of the key shading (\def\tikz@shading{#1}, tikz.code.tex 600), or a name that a color key puts,
 * read here (Name); a name that is not in the table is UnknownName, as \pgfuseshading stops (Undefined shading,
 * pgfcoreshade.code.tex 774-778).
 */
/** @spec NamedShading */
export function namedShading(context: DrawingContext, T: Transform): Shading {
	/** @branch NamedShading[run] */
	return namedShadings.get(Read.name(context, context.env.shading))(context.env, T);
}

/** The table of the named shadings of TikZ (tikz.code.tex 628-652): the shading of a name with the colors of the state s, mapped by T. */
const namedShadings = new NameTable(
	"shading",
	new Map(
		Object.entries<(s: Env, T: Transform) => Shading>(
			(function () {
				var white = Colors.gray(1),
					black = Colors.gray(0);
				var stops = function (list: [number, Color][]): ShadingStop[] {
					return list.map(function (x) {
						return {at: x[0], color: x[1]};
					});
				};
				return {
					"axis": function (s, T) {
						return {
							kind: "vertical",
							focus: Geometry.origin,
							T: T,
							stops: stops([
								[0, s.shadeBottom],
								[0.25, s.shadeBottom],
								[0.5, s.shadeMiddle],
								[0.75, s.shadeTop],
								[1, s.shadeTop]
							])
						};
					},
					"radial": function (s, T) {
						return {
							kind: "radial",
							stops: stops([
								[0, s.shadeInner],
								[0.5, s.shadeOuter],
								[1, s.shadeOuter]
							]),
							focus: Geometry.origin,
							T: T
						};
					},
					"ball": function (s, T) {
						// (bp read where the shading is made: the table of the units is that of the evaluation)
						var bp = TikzConstants.units.bp;
						return {
							kind: "radial",
							focus: {x: -10 * bp, y: 10 * bp},
							T: T,
							stops: stops([
								[0, Colors.mix(s.shadeBall, 15, white)],
								[0.18, Colors.mix(s.shadeBall, 75, white)],
								[0.36, Colors.mix(s.shadeBall, 70, black)],
								[0.5, Colors.mix(s.shadeBall, 50, black)],
								[1, black]
							])
						};
					},
					// (the library shadings: the colors of the four corners, pgflibraryshadings.code.tex 271-305)
					"bilinear interpolation": function (s, T) {
						return {
							kind: "bilinear",
							corners: {ll: s.shadeLowerLeft, lr: s.shadeLowerRight, ul: s.shadeUpperLeft, ur: s.shadeUpperRight},
							T: T
						};
					}
				};
			})()
		)
	)
);

/** The shadings that \pgfdeclarefading may use (section 38, issue-fading-declaration), which are those of namedShadings. */
const declarationShadings = new NameTable(
	"shading",
	new Map(["axis", "radial"].map((name) => [name, namedShadings.get(name)] as const))
);

/**
 * DeclarationShading(n): the shading of the name n of \pgfuseshading in \pgfdeclarefading, with the colors of the
 * shading keys in the state s; it is not turned (\pgfuseshading puts the shading as it is, pgfcoreshade.code.tex
 * 774-814).
 */
/** @spec DeclarationShading */
export function declarationShading(s: Env, name: string): Shading {
	/** @branch DeclarationShading[run] */
	return declarationShadings.get(name)(s, Geometry.identity);
}

/**
 * ShadingAlong(S, E, stops): a horizontal shading laid from S to E (its x from −50bp to 50bp on the segment), as
 * the bar of mindmap (tikz@shade@bar, tikzlibrarymindmap.code.tex 181-210, 248-250).
 */
export function shadingAlong(S: Point, E: Point, stops: ShadingStop[]): Shading {
	var d = Geometry.sub(E, S);
	var T = Geometry.composeAll(
		Geometry.shift(Geometry.mul(0.5, Geometry.add(S, E))),
		Geometry.rotate(Geometry.angle(d)),
		Geometry.scale(Geometry.len(d) / (100 * TikzConstants.units.bp), 1)
	);
	return {kind: "horizontal", stops: stops, focus: Geometry.origin, T: T};
}

/** PathPicture(path): the code of path picture, read as statements here (Stmts), in the clip of the path. */
/** @spec PathPicture */
function pathPicture(context: DrawingContext, data: PathData): void {
	/** @branch PathPicture[run] */
	// (the path clips with the rule of the path: \pgfsys@clipnext uses the even odd rule when it is set)
	var stmts = context.env.picture;
	var bb = context.pathEnv.bbox || {x0: 0, y0: 0, x1: 0, y1: 0};
	context.group(function () {
		context.bbFrozen = true;
		context.env.pathPictureBox = bb;
		// (in the interrupted path, \pgfinterruptpath, tikz.code.tex 2366-2368)
		context.drawingScope(function () {
			context.clip(data, context.env.rule);
			context.newpath(function () {
				switch (stmts?.kind) {
					case undefined:
						break;
					case "native":
						/** @branch PathPicture[case stmts: AST.Native(n, f)] */
						stmts.run(context);
						break;
					case "code": /** @branch PathPicture[case stmts: Code⟨c⟩] */ {
						// (the code of the user is a level of the evaluation: Nested)
						const written = stmts.code;
						context.evaluation.nested(() =>
							withReadValue(context, written, (code) => runUserStatements(context, code.span))
						);
						break;
					}
					default:
						throw unknownKind(stmts);
				}
			});
		});
	});
}

/**
 * Fade(name, lw, geometry, widths): the fading of the name for the current path (\pgfsetfadingforcurrentpath and its stroked form, or
 * \pgfsetfading without fit fading: pgfcoretransparency.code.tex 20-90). Its picture is fitted to the box of the path
 * (widened by lw, the line width, when the path is drawn), each side of 100bp to 2% of the side of the box (at least
 * 0.1pt); a path without points, or fit fading=false, leaves it at its own size at the origin. The keys of fading
 * transform change that transformation at once (\tikz@do@fade@transform, tikz.code.tex 588; run after the fitting,
 * pgfcoretransparency.code.tex 200, 245), so that shift only drops the scaling of the fit. A name that no fading
 * has is an error, as \pgfsys@usefading stops.
 */
/** @spec Fade */
function fade(
	context: DrawingContext,
	name: KeyArg<AST.Text | NoValue> | undefined,
	lw: number,
	geometry?: readonly Contour[],
	widths: readonly Animation[] = []
): Fading {
	/** @branch Fade[run] */
	var env = context.env;
	// (Name: the value of path fading and scope fading, read here, its spaces as TeX reads them; a macro whose value is
	// empty now is the empty name)
	var key = name === undefined ? "" : withReadValue(context, name, (x) => (isMissing(x) ? "" : Read.name(context, x)));
	// (the declaration that has the name now, and its picture: the one that the picture made already, or a new one)
	var source = context.typesetter.page.fadings.table.get(key);
	var picture = context.fadings.get(source) ?? source(context.typesetter, context.evaluation);
	context.fadings.set(source, picture);
	var F: Transform;
	var bb = context.pathEnv.bbox;
	const stroke = env.modes.has("draw");
	const extra = stroke ? /** @branch Fade[if draw ∈ Λ.modes] */ lw : /** @branch Fade[else of if draw ∈ Λ.modes] */ 0;
	const lineWidths = stroke ? widths : [];
	const base = baseContour(geometry)?.base;
	const bounds =
		(base?.kind === "path" && Geometry.pathRange(base.path)) || bb || Geometry.pathRange(dataOfFirst(geometry));
	const fit =
		env.fadeFit && bounds && (geometry || lineWidths.length)
			? {
					bounds,
					extra,
					geometry: pathAnimations(geometry) ?? [],
					widths: lineWidths
				}
			: undefined;
	if (fit) bounded([...fit.geometry, ...fit.widths]);
	if (!env.fadeFit || bb === undefined || fit) {
		/** @branch Fade[if not Λ.fadeFit or Ρ.bbox = ⊥ or fit ≠ ⊥] */
		F = Geometry.identity;
	} else {
		/** @branch Fade[else of if not Λ.fadeFit or Ρ.bbox = ⊥ or fit ≠ ⊥] */
		F = fadingFit(bb, extra);
	}
	// (the keys of fading transform change at once the transformation that fits the fading: \tikz@do@fade@transform,
	// tikz.code.tex 588, run after it, pgfcoretransparency.code.tex 200, 245)
	var T =
		env.fadeTransform !== undefined
			? /** @branch Fade[if Λ.fadeTransform ≠ ⊥] */ withReadValue(context, env.fadeTransform, (keys) =>
					canvasTransform(context, keys)(F)
				)
			: /** @branch Fade[else of if Λ.fadeTransform ≠ ⊥] */ F;
	return {picture: picture, T: T, fit};
}

// (the keys of \pgfusepath: \pgfusepath sets back what they set before it uses them, so they do nothing in the
// options; pgfcorepathusage.code.tex 35-41, 80-87)
(["stroke", "draw", "fill", "clip", "discard", "use as bounding box"] as const).forEach(function (n) {
	Keys.define(`/pgf/${n}`, function () {});
});
