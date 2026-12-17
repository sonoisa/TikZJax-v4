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
 *    tex/generic/pgf/modules/pgfmodulematrix.code.tex
 *    tex/generic/pgf/modules/pgfmoduleshapes.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypositioning.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.text.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryfit.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarymatrix.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, Copyright (c) Mark Wibrow
 *    (pgflibrarydecorations.text.code.tex), and Copyright (c) Jannis Pohlmann (tikzlibrarygraphs.code.tex), used under
 *    the LaTeX Project Public License 1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the placement and the background paths of the nodes, the
 *    labels, the placement of the matrices, the nodes made aside (the cells of a matrix, the nodes of a layout), the pics, and the boxes of the characters of text along path (the
 *    reading of its text), the box of fit with the angle of rotate fit, the sets of nodes of graphs (new set, set), and the delimiters of
 *    the matrices,
 *    written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The nodes of the evaluation (Part II of docs/tikz_language_specification.html, sections 28, 29, 33 and the pics of
// 35): the nodes and their texts, their positions on the paths and in the picture, the labels, the matrices, and the
// pics.

import {error, illegalState, notRight, unknownKind} from "../../../core/tikz/TikzError.js";
import {NameTable} from "../../../core/tikz/NameTable.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {AST, NOVALUE, isMissing} from "../../../input/tikz/TikzNodes.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import {Degrees, NameText, TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";
import type {ExpansionText} from "../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {PathData, Point, Transform} from "../../../util/tikz/Geometry.js";
import {AUTO_ANCHOR, Env, Code, fieldOf, nameAST, nodeCoordAST} from "../Env.js";
import type {AfterParameters, Font, FontKeyValue, Hook, EnvField, NodeFont, Timer, PathModes} from "../Env.js";
import {fontAxis, select, simpleSelection} from "../Fonts.js";
import type {Selection} from "../Fonts.js";
import {DrawingContext} from "../DrawingContext.js";
import {Page} from "../Page.js";
import {applyTextDepth, applyTextHeight, Keys, runUserStatements} from "../Keys.js";
import type {KeyArg} from "../Keys.js";
import {keyText} from "../Repositories.js";
import type {TextSizeReader} from "../Repositories.js";
import {
	Made,
	expandTokens,
	followSpecs,
	giveRest,
	macroArguments,
	passCall,
	readRequired,
	resolveMeaning
} from "../Macros.js";
import type {CallRest} from "../Macros.js";
import {constantSpan, lexTeX} from "../../../input/tikz/TexInput.js";
import {TikzParser, textRule} from "../../../input/tikz/TikzParser.js";
import {Shape} from "../Shapes.js";
import type {TextItem} from "../Decorations.js";
import type {TextLine} from "../Graphics.js";
import {
	Anchor,
	COMPASS,
	NodeShape,
	boxOf,
	compassAround,
	compassName,
	compassSigns,
	partBoxName
} from "../NodeShapes.js";
import type {CompassName} from "../../../util/tikz/ShapeKeyDeclarations.js";
import {hboxExtents} from "../Typeset.js";
import type {
	BeforeText,
	LineForm,
	NodeTextEvaluation,
	NodeTextPart,
	TextEvaluation,
	TextLatex,
	TypesetLine
} from "../Typeset.js";
import type {AsideBox, NodeBoxes, NodeRecord, NodeRef, TextBox, TextExtents} from "../NodeShapes.js";
import {augment, evaluateCommand} from "./Kinds.js";
import type {PlaceNext} from "./Kinds.js";
import {collectOptions, defineTextExtent, foregroundOf, runTransforms, textColor} from "./Values.js";
import {Colors} from "../../../util/tikz/Colors.js";
import type {ForegroundColor} from "../../../util/tikz/Colors.js";
import {
	anchorOf,
	nodeAnchor,
	sideAnchors,
	atPoint,
	findNode,
	findNodeAsWritten,
	localName,
	ppName,
	scanAt,
	scanPoint,
	setName,
	startAt
} from "./Coordinates.js";
import type {AtTaker} from "./Coordinates.js";
import {nodeShape} from "./ShapeKeys.js";
import {Read, readAngle, withReadValue} from "../Read.js";
import {Transforms} from "../Transforms.js";
import type {AnchorValue} from "../Env.js";
import {
	canvasScope,
	claimId,
	hookKey,
	idScope,
	layerCanvasScope,
	openTarget,
	pathScope,
	scopeEnv,
	targetOf,
	useOptions,
	withHooks
} from "./Scopes.js";
import type {PartOf} from "./Scopes.js";
import {border, emitCanvas, localPath, pathElements} from "./Paths.js";
import {finish, keepObject, pathStatement, shapeUse} from "./PathUses.js";
import {Piece, specialRect} from "../../../util/tikz/PathConstruction.js";

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		// the first amount before of (ShiftOf): the amount, or the node distance for the empty amount, used by use (with
		// the tree read from the node distance)
		interface Expr {
			shiftOf<R>(context: DrawingContext, s: AndPair<Expr | NoAmount>, use: (y: AndPair) => R): R;
		}
		interface NoAmount {
			shiftOf<R>(context: DrawingContext, s: AndPair<Expr | NoAmount>, use: (y: AndPair) => R): R;
		}
		// PlacementItem(it): an item of a node, coordinate, pic or calendar (PlacementItems); PassItem(it): the item of
		// one that is not placed (PassItems)
		interface Options {
			placementItem(context: DrawingContext): void;
			passItem(context: DrawingContext): void;
		}
		namespace NodeItem {
			interface Name {
				placementItem(context: DrawingContext): void;
				passItem(context: DrawingContext): void;
			}
			interface At {
				placementItem(context: DrawingContext): void;
				passItem(context: DrawingContext): void;
			}
		}
		namespace Path {
			interface Node {
				evaluate(context: DrawingContext, place: PlaceNext): PlaceNext;
				// Place(timer, inherit): placed on the path (a label on a segment inherits Λ.pos)
				place(context: DrawingContext, timer: Timer | undefined, inherit: boolean): void;
				// Pass(): not placed (PassItems): the text after it that the level around reads
				pass(context: DrawingContext): CallRest | undefined;
			}
			interface Pic {
				evaluate(context: DrawingContext, place: PlaceNext): PlaceNext;
				place(context: DrawingContext, timer: Timer | undefined, inherit: boolean): void;
				pass(context: DrawingContext): CallRest | undefined;
			}
			interface NodeAlso {
				evaluate(context: DrawingContext): void;
			}
		}
		// TextAlongPath(t, delimiters, color): the boxes of the characters of the text of text along path, in the color
		// that ReadOperand read first
		interface Tokens {
			textAlongPath(
				context: DrawingContext,
				delimiters: [string, string],
				color: AST.ReadValue<AST.ColorExpr>
			): TextItem[];
		}
	}
}

/** The fields of the matrices (section 33). */
interface MatrixEnvFields {
	// (the values of row sep and column sep as the keys keep them, read where the matrix is laid out)
	rowSep: KeyArg<AST.Captured<AST.Spacing>>;
	columnSep: KeyArg<AST.Captured<AST.Spacing>>;
	// the full name of the matrix whose cells are being made (\tikzmatrixname, tikz.code.tex 3999), undefined outside a
	// matrix
	matrixName: NameText | undefined;
	// whether the cells of a matrix are read as nodes (matrix of nodes, tikzlibrarymatrix.code.tex 15-22), and whether an
	// empty cell then has a node (nodes in empty cells, 68-70)
	cellNodes: boolean;
	nodesInEmptyCells: boolean;
	// the anchor of the matrix, apart from that of its cells (undefined: the anchor; matrix anchor, tikz.code.tex 1462):
	// the value of the key, read where the matrix is placed
	matrixAnchor: KeyArg<AST.Text<""> | AST.NodeCoord | AST.Expr | AST.Name> | undefined;
	// the codes of the cells: before and after a cell, and of an empty cell, each the list of the codes that execute at
	// begin cell and the others append (tikz.code.tex 1496-1510), run around the cell by WithHooks (MakeCell); each
	// item is the Run that CodeHook makes of the code of the user, which keeps the AST of the value of <stmts-text> and
	// reads it as statements of its own where it runs (section 14, the parts of code; section 21, CodeHook)
	beginCell: Hook[];
	// (the Runs of the codes of the user: as beginCell)
	endCell: Hook[];
	// (the Runs of the codes of the user: as beginCell)
	emptyCell: Hook[];
	// the names of the inner styles of the cells, in the order they are used (matrix/inner style order, 3975-3982): the
	// AST of the value of <name-list>, each name read by Name where a cell is made
	cellStyleOrder: KeyArg<AST.Items<AST.Text>>;
	// whether the node being placed is a matrix (the key matrix: its content is read as the rows of a matrix)
	isMatrix: boolean;
}

/**
 * A code of a pic: statements, those that a procedure of TikZJax makes (the setup code of pics/angle, and the codes
 * that it sets), or a procedure of TikZJax that runs the code of the user as written (<stmts-text>, read as statements
 * where it runs: RunUserStatements).
 */
type PicCodeValue = List<AST.StmtType>;

/** The fields of the pics (section 35). */
interface PicEnvFields {
	picSetup: PicCodeValue | undefined;
	picCode: PicCodeValue | undefined;
	picBg: PicCodeValue | undefined;
	picFg: PicCodeValue | undefined;
	// the mode of the options of the pic (\tikz@picmode: all of \tikz@mode, the flags, the codes and path picture)
	picMode: PathModes;
}

/** The fields of the library fit (section 29). */
interface FitEnvFields {
	// Λ.fitRotate: the angle of rotate fit, read when the key is used, the direction in which fit measures its box
	// (\tikz@lib@fit@rotate, tikzlibraryfit.code.tex 14-19)
	fitRotate: Degrees;
}

declare module "../Env.js" {
	interface Env extends MatrixEnvFields, PicEnvFields, FitEnvFields {}
	// (the operation of a collection of graph drawing that a node calls: section 34; the library graph drawing implements
	// it, eval/lib/GraphDrawing.ts)
	interface LayoutHost {
		// VertexPlace(Λ.layout.graph, λ(n, o): NewVertex(Λ.layout, n, o)): where a node made in the collection goes
		nodePlace(context: DrawingContext): NodePlace;
	}
}

Env.initializers.push(function (env) {
	var matrix: MatrixEnvFields = {
		rowSep: new AST.Spacing(List.empty),
		columnSep: new AST.Spacing(List.empty),
		matrixName: undefined,
		cellNodes: false,
		nodesInEmptyCells: false,
		matrixAnchor: undefined,
		beginCell: [],
		endCell: [],
		emptyCell: [],
		cellStyleOrder: Code.read(
			TikzParser.nameList,
			constantSpan("every cell, column, even odd column, row, even odd row, cell")
		),
		isMatrix: false
	};
	var pic: PicEnvFields = {
		picSetup: undefined,
		picCode: undefined,
		picBg: undefined,
		picFg: undefined,
		picMode: {modes: new Set(), modesOff: new Set(), modeCodes: [], picture: undefined}
	};
	var fit: FitEnvFields = {fitRotate: Degrees.of(0)};
	Object.assign(env, matrix, pic, fit);
});

// ======== 28. nodes

/** The options made by a procedure, [opts: ⟪keys⟫] (an item of a node, of a path or of a to). */
export function optionsItem(...parts: AST.KeyList[]): AST.Options {
	// (the parts are one list of keys, one [ … ] of TikZ)
	var items: Option<AST.KeyItemType>[] = [];
	parts.forEach(function (k) {
		items = items.concat(k.items.toArray());
	});
	return new AST.Options(new AST.KeyList(List.fromArray(items)));
}

/**
 * PlacementItems(items, e, use): the items of a node, coordinate, pic or calendar, in their order (use of each:
 * PlacementItem where the object is placed, PassItem where it is not), and e, what follows them (endOf gives it for the
 * rest of the object). (n) puts the name in the state of the key name, and at c uses the key at. Where the reading of
 * the last item stopped at an open call (at c), the rule of e reads the rest of the object where the call is read, and
 * its items follow (FollowSpecs): the value read last (the text or body that the object takes) and the text after it,
 * which the object gives to the level around when it is made (GiveRest; ⊥ where no reading stopped).
 */
/** @spec PlacementItems */
export function placementItems<I extends AST.CalendarItemType, S extends {items: List<I>}, V>(
	context: DrawingContext,
	items: I[],
	e: AST.Following<V, S>,
	use: (it: I) => void,
	endOf: (s: S) => AST.Following<V, S>
): {value: V; rest: CallRest | undefined} {
	/** @branch PlacementItems[run] */
	items.forEach(use);
	return followSpecs(context, e, function (s) {
		s.items.toArray().forEach(use);
		return endOf(s);
	});
}

/**
 * PassItems(items, e): the text after the items of a node or pic that is not placed (the item of a node foreach of
 * no rounds), which the level around reads: where their reading stopped at an open call, the call is read with its
 * definition at this time (PassItem), and the rest of the object by the rule of e, as where the object is placed
 * (PlacementItems).
 */
/** @spec PassItems */
function passItems<S extends {items: List<AST.NodeItemType>; end: AST.Following<V, S>}, V>(
	context: DrawingContext,
	items: AST.NodeItemType[],
	e: AST.Following<V, S>
): CallRest | undefined {
	/** @branch PassItems[run] */
	return placementItems(
		context,
		items,
		e,
		function (it) {
			it.passItem(context);
		},
		(s) => s.end
	).rest;
}

augment(AST.Options, {
	/** @spec PlacementItem⟦opts⟧ */
	placementItem: function (context) {
		/** @branch PlacementItem⟦opts⟧[run] */
		Keys.styledOptions(context, [], List.empty.prepend(this));
	},
	/** @spec PassItem⟦opts⟧ */
	passItem: function () {
		// (the options of an object not placed are not used, and their reading has no text after it)
		/** @branch PassItem⟦opts⟧[run] */
		return;
	}
});
augment(AST.NodeItem.Name, {
	/** @spec PlacementItem⟦'(' name ')'⟧ */
	placementItem: function (context) {
		/** @branch PlacementItem⟦'(' name ')'⟧[run] */
		setName(context, Read.name(context, this.name));
	},
	/** @spec PassItem⟦'(' name ')'⟧ */
	passItem: function () {
		// (the name of an object not placed is not given, and its reading has no text after it)
		/** @branch PassItem⟦'(' name ')'⟧[run] */
		return;
	}
});
augment(AST.NodeItem.At, {
	/**
	 * PlacementItem⟦w'at' c⟧: the key at, with c as written (at={c}: section 22, the forms that are keys), so that it is
	 * the desired place of a vertex of a layout, as the key is (PlaceAt; section 38, issue-graph-layout; TikZ puts the
	 * point in \tikz@node@at without the key, tikz.code.tex 3827-3830). Where the reading of c stopped at an open call, its definition reads
	 * its arguments now, which end the value, and the text after them goes to the level around (PassCall). The value
	 * is read in a level of its own, which ends what a call in it leaves (Level).
	 */
	/** @spec PlacementItem⟦w'at' c⟧ */
	placementItem: function (context) {
		/** @branch PlacementItem⟦w'at' c⟧[run] */
		let r = this.span;
		const u = this.at.stoppedCall();
		if (u !== undefined) {
			/** @branch PlacementItem⟦w'at' c⟧[if u ≠ ⊥] */
			r = r.input.span(r.start, passCall(context, u).start);
		}
		const written = r;
		context.level(() => Keys.applyKey(context, "/tikz/at", keyText(written)));
	},
	/** @spec PassItem⟦w'at' c⟧ */
	passItem: function (context) {
		/** @branch PassItem⟦w'at' c⟧[run] */
		// (the reading of c stops at an open call at its start or after its + or ++)
		const u = this.at.stoppedCall();
		if (u !== undefined) {
			/** @branch PassItem⟦w'at' c⟧[if u ≠ ⊥] */
			passCall(context, u);
		}
	}
});

/** The item of the name of a node. */
export function nameItem(name: NameText): AST.NodeItemType {
	return new AST.NodeItem.Name(nameAST(name));
}

/** A name of a node that has none (tikz@f@n, as TikZ; also the nodes of a graph without a name: GraphName). */
export function anonymousName(context: DrawingContext): NameText {
	// (Π.anon of the document)
	var page = context.typesetter.page;
	var name = NameText.join(NameText.constant("tikz@f@"), NameText.number(page.anon));
	page.anon++;
	return name;
}

/**
 * PlaceTransform(pt, θ): Λ.T becomes the transformation of a node, coordinate or pic placed at pt
 * (\tikz@node@transformations, tikz.code.tex 4157-4173): the shift to pt, the turn of the timer, then the collected
 * transformations, the first of which is the shift of the positioning library, Λ.posShift (\tikz@lib@pos@call,
 * tikzlibrarypositioning.code.tex 29).
 */
function placeTransform(context: DrawingContext, placed: Placed): void {
	var env = context.env;
	var Ls = env.transformShape ? Geometry.linear(env.T) : Geometry.identity;
	env.T = Geometry.composeAll(Geometry.shift(placed.pt), Ls, Geometry.rotate(placed.theta), env.posShift);
	runTransforms(context);
}

/**
 * StartPlacement(inherit, take): the state of the keys of an object placed on a path or in a picture (a node, a
 * coordinate, a pic) before its options; inherit keeps Λ.pos (the labels on a segment), and take takes the value of
 * the key at (StartAt). The objects start from it alike, so that a key means the same in each of them. The codes of
 * the scope around are not those of the object (a pic runs its own: \tikz@normal@fig, tikz.code.tex 3795-3796).
 */
function startPlacement(env: Env, inherit: boolean, take: AtTaker): void {
	env.posShift = Geometry.identity;
	env.atBeginScope = [];
	env.atEndScope = [];
	env.name = undefined;
	env.idName = "";
	env.aliases = [];
	env.nodeContents = undefined;
	startAt(env, take);
	env.after = [];
	env.isMatrix = false;
	if (!inherit) {
		env.pos = undefined;
	}
}

/**
 * The content of a node with a text: the boxes of the parts of the text, or, for a matrix (the key matrix), the box of
 * the rows of the matrix read from the text, the box of the part text (\path node[matrix] {…} is \matrix {…}; section
 * 3, section 33; the matrix is the box of the text, pgfmodulematrix.code.tex 24).
 */
/** @spec WrittenContent */
export function writtenContent(context: DrawingContext, text: KeyArg<AST.Tokens>): NodeSource {
	/** @branch WrittenContent[run] */
	return {
		text: () => writtenText(context, nodeContents(context, text)),
		matrix: () =>
			withReadValue(context, nodeContents(context, text), (t) => matrixBox(context, Code.matrixRows(t.span)))
	};
}

/**
 * NodeContents(own): what a node or a pic reads in place of its own content own after its options: the value of node
 * contents or pic type (Λ.nodeContents), else own (the text of the node: WrittenContent; none for a pic, whose body
 * is a key list read when it was parsed, not a written value, which Pic reads itself). It only chooses: its reader
 * reads what it gives.
 */
/** @spec NodeContents */
export function nodeContents<T>(context: DrawingContext, own: T): T | KeyArg<AST.Tokens> {
	const c = context.env.nodeContents;
	if (c !== undefined) {
		return c;
	}
	return own;
}

/**
 * WrittenText(t), the text t of a node as written, which MathJax reads: the one place where a written value (a written
 * text, a whole macro) becomes the box of the part text of a node (WithReadValue, NodeText, TextPart).
 */
export function writtenText(context: DrawingContext, t: KeyArg<AST.Tokens>): NodeBody {
	return withReadValue(context, t, (x) => textPart(context, nodeText(context, x.span, "as written")));
}

export interface NodeSource {
	text(): NodeBody;
	matrix?(): NodeBody;
}

/** What follows the items of a node (Node): its content, or the rest of the node after an open call at at. */
export type NodeEnd = AST.Following<NodeSource, AST.NodeSpec>;

/** The content of a node made by a procedure, which follows its items (NodeEnd). */
export function madeContent(content: NodeSource): NodeEnd {
	return new AST.ParsedPart(content);
}

/**
 * NodeEnd(e): what follows the items of a node read: the content of its text written (WrittenContent), or the rest of
 * the node after an open call at at, as read (<node-rest>, <coordinate-end>).
 */
/** @spec NodeEnd */
export function nodeEnd(context: DrawingContext, e: AST.NodeSpec["end"]): NodeEnd {
	/** @branch NodeEnd[run] */
	return AST.byFollowing<AST.Tokens, AST.NodeSpec, NodeEnd>(
		e,
		function (t) {
			return madeContent(writtenContent(context, t));
		},
		function (a) {
			return a;
		}
	);
}

/**
 * The content of a node in its two steps: the first reads what TikZ reads before it places the node, the second what
 * it reads in the id scope of the node, after it is placed and has claimed its id. The text box of a node is made when
 * its text is read, before the transformation of the node (\tikz@fig@main, tikz.code.tex 3842-3872; then
 * \tikz@node@transformations and the id hook in \tikz@fig@continue, 4101 and 4112); the cells of a matrix after the transformation and the id hook
 * (\tikz@do@matrix, 3978-3991).
 */
type NodeContentSteps = () => () => NodePart;

/** @spec NodeContent */
function nodeContent(context: DrawingContext, source: NodeSource): NodeContentSteps {
	/** @branch NodeContent[run] */
	if (context.env.isMatrix) {
		/** @branch NodeContent[if Λ.isMatrix] */
		Keys.styledOptions(context, [Keys.styleTry("every matrix")]);
		return () => () => {
			const body = (source.matrix ?? source.text)();
			const anchorKey = context.env.matrixAnchor;
			return {
				...body,
				frame: () => Keys.styledOptions(context, [Keys.styleTry("every outer matrix")]),
				placement(sh, anchor) {
					const position = context.env.T;
					const A = matrixAnchorPoint(context, sh, body.origins, anchor, anchorKey);
					return anchored(Geometry.shift({x: position.e, y: position.f}), A);
				}
			};
		};
	}
	return () => {
		const body = source.text();
		return () => ({
			...body,
			frame: () => {},
			placement: (sh, anchor) => anchored(context.env.T, sh.shapeAnchor(anchorOf(context, anchor)))
		});
	};
}

/** @spec TextPart */
export function textPart(context: DrawingContext, boxes: NodeBoxes): NodeBody {
	/** @branch TextPart[run] */
	return {
		boxes,
		draw(sh, M, textColor, partOf) {
			var parts = placedParts(sh);
			var env = context.env;
			// (the data-latex of the whole text is on the first text that is put out: section 39, policy-data-latex)
			var latex = parts.find(function (b) {
				return b.lines.length > 0;
			})?.latex;
			parts.forEach(function (b) {
				if (b.lines.length > 0) {
					/** @branch TextPart[if b.lines ≠ []] */
					// (each part is a text of its own, as \pgfmultipartnode puts each box with the type of its name:
					// pgfmoduleshapes.code.tex 93-101; in the canvas of the first use of the options, as the box:
					// CanvasScope. The element of the text is the target of the part: TargetOf)
					layerCanvasScope(context, function () {
						// (the color of the key text of the part, whose reference color is the reference color of the text
						// (ApplyBase), else that color; the text opacity of the part, and the drawing state written in
						// the box: the fill opacity,
						// the blend mode and the soft mask, over those where the box is put out)
						var color =
							b.color === undefined
								? /** @branch TextPart[if b.color = ⊥] */ textColor
								: /** @branch TextPart[else of if b.color = ⊥] */ Colors.applyBase(b.color, textColor);
						context.emit(
							new Shape.Text(b.lines, M, color, b.opacity, {...env.outState}, latex, targetOf(partOf(b.name)))
						);
					});
					latex = undefined;
				}
			});
		}
	};
}

/**
 * The body of a node: the boxes of its parts, the origins of the nodes in its cells (a matrix), and how it draws its
 * parts with the shape sh, at M, in the reference color of its text; partOf gives each text part of the node by its name
 * (the target of the part: OpenTarget, TextPart).
 */
export interface NodeBody {
	boxes: NodeBoxes;
	origins?: ReadonlyMap<NodeRecord, Point>;
	draw(sh: NodeShape, M: Transform, color: Env["cur"], partOf: (name: string) => PartOf): void;
}

interface NodePart extends NodeBody {
	frame(): void;
	placement(sh: NodeShape, anchor: AnchorValue): Transform;
}

function anchored(transform: Transform, point: Point): Transform {
	return Geometry.compose(transform, Geometry.shift(Geometry.mul(-1, point)));
}

/**
 * TextOpacity(): the text opacity (Λ.top, as written) parsed now, where the text is made (\pgfsetfillopacity
 * {\tikz@textopacity}, tikz.code.tex 3878-3882, which parses it); undefined without it (the fill opacity is used).
 */
/** @spec TextOpacity */
function textOpacity(context: DrawingContext): number | undefined {
	/** @branch TextOpacity[run] */
	var t = context.env.top;
	return t === undefined
		? /** @branch TextOpacity[if Λ.top = ⊥] */ undefined
		: /** @branch TextOpacity[else of if Λ.top = ⊥] */ Read.number(context, t);
}

/**
 * Node(items, end, timer, inherit): select the content after reading the node options. end is what follows the items:
 * the content, or the rest of the node after an open call (NodeEnd). Inherit says whether Λ.pos is inherited (the
 * labels on a segment). In a layout, the node is the node of a new vertex of the layout (NewVertex); else it is put in
 * the picture where it is made.
 */
/** @spec Node */
export function node(
	context: DrawingContext,
	items: AST.NodeItemType[],
	end: NodeEnd,
	timer: Timer | undefined,
	inherit: boolean = false
): NodeRef {
	/** @branch Node[run] */
	const layout = context.env.layout;
	var place: NodePlace;
	if (layout !== undefined) {
		/** @branch Node[if Λ.layout ≠ ⊥] */
		place = layout.nodePlace(context);
	} else {
		/** @branch Node[else of if Λ.layout ≠ ⊥] */
		place = {
			contentBox: (read) => read(),
			accept: (draw, after, behind) => {
				const {group, value: ref} = context.childSequence(draw);
				return {
					ref,
					finish: () => {
						keepObject(context, group, behind);
						afterPlacement(context, ref.name, after);
					}
				};
			},
			// (the key at is the place of the node)
			takeAt: scanAt
		};
	}
	return nodeAt(context, items, end, timer, inherit, place);
}

/**
 * NodeAt(items, end, timer, inherit, place): the node made with its options and its content (MakeNode), its contents
 * boxed, its key at taken and the node kept where place says.
 */
/** @spec NodeAt */
export function nodeAt(
	context: DrawingContext,
	items: AST.NodeItemType[],
	end: NodeEnd,
	timer: Timer | undefined,
	inherit: boolean,
	place: NodePlace
): NodeRef {
	/** @branch NodeAt[run] */
	// (the whole node, to the end of what it keeps, is a level of the evaluation: Nested)
	return context.evaluation.nested(function () {
		var host = context.pathEnv.host ?? context.pathEnv;
		var result = context.group(() => {
			context.env.startBox();
			return context.newpath(() => makeNode(context, items, end, timer, inherit, place), host);
		});
		context.last = result.ref;
		context.pathEnv.lastNode = result.ref;
		result.finish();
		return result.ref;
	});
}

/**
 * Where a node goes (NodeAt): how its contents are boxed, how the node made is kept, and how it takes the value of the
 * key at (PlaceAt).
 */
export interface NodePlace {
	contentBox: <T>(read: () => T) => T;
	accept: NodeDestination;
	takeAt: AtTaker;
}

type NodeDestination = (draw: () => NodeRef, after: After, behind: boolean) => MadeNode;
interface MadeNode {
	ref: NodeRef;
	finish(): void;
}

/**
 * A begin hook of a node (\tikz@node@begin@hook, tikz.code.tex 3858 and 4453): what a library does in a node after its
 * options and the style of its shape, before its content, and in the late options after their keys (the chain of the
 * library chains: ChainHook).
 */
export type NodeBeginHook = (context: DrawingContext) => void;

const nodeBeginHooks: NodeBeginHook[] = [];

/** Registers the begin hook of a node of a library (TikZ appends it to \tikz@node@begin@hook when it is loaded). */
export function addNodeBeginHook(h: NodeBeginHook): void {
	nodeBeginHooks.push(h);
}

/** The begin hooks of the libraries, in the order of their registration. */
function nodeBegin(context: DrawingContext): void {
	for (const h of nodeBeginHooks) h(context);
}

/** @spec MakeNode */
function makeNode(
	context: DrawingContext,
	items: AST.NodeItemType[],
	end: NodeEnd,
	timer: Timer | undefined,
	inherit: boolean,
	place: NodePlace
): MadeNode {
	/** @branch MakeNode[run] */
	var env = context.env;
	startPlacement(env, inherit, place.takeAt);
	var left: CallRest | undefined = undefined;
	var build = collectOptions(context, "node", function () {
		// (each style is a list of its own: tikz.code.tex 3817, 3856, 3979)
		Keys.styledOptions(context, [Keys.styleTry("every node")]);
		// (a node whose reading stopped at an open call after at: the rest of the node, its items and its text after the
		// call (nothing after the at of a coordinate), read where the call is used; the text after them goes to the level
		// around when the node is made)
		const more = placementItems(
			context,
			items,
			end,
			function (it) {
				it.placementItem(context);
			},
			(s) => nodeEnd(context, s.end)
		);
		left = more.rest;
		Keys.styledOptions(context, [Keys.styleTry("every " + context.env.shape + " node")]);
		// (the begin hook of the libraries, after the style of the shape and before the content: tikz.code.tex 3858)
		nodeBegin(context);
		// (a matrix: every matrix after the options of the matrix; section 33)
		return nodeContent(context, more.value);
	});
	// (the name, decided after the options and before the content, which the cells of a matrix read: the matrix is named
	// before its cells, \tikz@fig@mustbenamed, tikz.code.tex 3981; a node without a name has an internal name, which is
	// no id: Λ.idName stays)
	const name =
		env.name === undefined || env.name === ""
			? /** @branch MakeNode[if Λ.name = ⊥ or Λ.name = ""] */ anonymousName(context)
			: /** @branch MakeNode[else of if Λ.name = ⊥ or Λ.name = ""] */ env.name; // (with the prefix: SetName)
	env.name = name;
	const nodeFont = env.nodeFont;
	if (nodeFont !== undefined) {
		/** @branch MakeNode[if Λ.nodeFont ≠ ⊥] */
		// (the text of the node reads the code again from the font before it: PartCodes)
		const incoming = env.font;
		env.font = withReadValue(context, nodeFont.code, (t) => {
			env.nodeFont = {code: nodeFont.code, applied: {incoming: incoming, span: t.span}};
			return fontDecls(context, t, incoming);
		});
	}
	var placed = nodePoint(context, timer !== undefined);
	var auto = autoAnchor(context);
	// (the value of the anchor is read here, before the outer style of a matrix: \edef\tikz@m@anchor, tikz.code.tex 4000;
	// section 38, issue-matrix-anchor-at-placement)
	var anchor =
		auto !== undefined ? Anchor.named(auto) : withReadValue(context, env.anchor, (a) => anchorOf(context, a));
	// (the text box before the node is placed: NodeContentSteps)
	var inScope = place.contentBox(build);
	context.pathEnv.shapePoint = env.T;
	placeTransform(context, placed);
	// (the node claims its id after its options and its transformation (\tikz@call@id@hook: tikz.code.tex 4112 for a
	// node, 3991 for a matrix), so the cells of a matrix are in the id scope of the matrix; the text of a node claims
	// no id of the picture. It draws in its target when it is drawn: IdScope below)
	const claim = claimId(context, "node");
	// (the boxes of the parts include the dimensions assigned to the text part, tikz.code.tex 4082-4096)
	var part = place.contentBox(inScope);
	var boxes = part.boxes;
	part.frame();
	for (var j = 0; j < env.afterPlace.length; j++) {
		env.afterPlace[j](placed.pt);
	}
	// (the options of the node are used for its box after its text, before its shape is made (\tikz@options,
	// tikz.code.tex 4109), and for its frame (\tikz@finish, 2286), each from the state before them: TikZ uses
	// them for the frame over the first use (section 38, issue-node-options-twice))
	var nodeOptions = env.pending,
		before = env.graphicState();
	useOptions(context, []);
	// (the reference color of the text: the current color; the color of the key text is that of the code before the text
	// and of the text, which Typeset gives them, not that of the code after the text: tikz.code.tex 3892-3925)
	var textColor = env.cur;
	// (TikZ repacks the text part for the color changes after assigning its size: tikz.code.tex 4119-4132)
	var box = boxOf(boxes, "text");
	// (the node is placed by the anchors of the body of its shape, and records and draws the shape placed: ShapeMeasure)
	var measured = nodeShape(context, env.shape, {...boxes, text: {...box, ...hboxExtents([box])}}, true);
	var M = part.placement(measured.body, anchor);
	var sh = measured.place(M);
	const made = place.accept(
		function () {
			var made = {name: name, node: {shape: env.shape, sh: sh, M: M}};
			context.defineNode(name, made.node);
			addAliases(context, made, env.aliases);
			// (the id scope of the node with the id that it claimed, tikz.code.tex 4110-4115; its background path and its
			// text are parts of it: \pgfusetype{.background}, pgfmoduleshapes.code.tex 79-108, and .text, 4126-4130)
			idScope(context, claim, function (specs, id) {
				// (the background path opens the background in its use, after its options: IdScope; each text part is
				// the target of its part, TextPart)
				drawFrame(context, sh, M, {pending: nodeOptions, from: before, around: {id, part: "background", specs}}, () =>
					part.draw(sh, M, textColor, (name) => ({id, part: name, specs}))
				);
			});
			return made;
		},
		collectAfter(context),
		env.behindPath
	);
	const rest = left;
	return {
		ref: made.ref,
		finish: () => {
			made.finish();
			if (rest !== undefined) {
				/** @branch MakeNode[if left ≠ ⊥] */
				giveRest(context, rest);
			}
		}
	};
}

/**
 * DrawFrame(sh, M, options, drawText): the layers of the node in their order (\pgfmultipartnode,
 * pgfmoduleshapes.code.tex 78-108): the paths that the shape uses itself behind its background path, the background
 * path, the paths that it uses itself after it, the text (drawText), and the foreground path.
 */
/** @spec DrawFrame */
function drawFrame(
	context: DrawingContext,
	sh: NodeShape,
	M: Transform,
	options: NonNullable<Parameters<typeof finish>[1]>,
	drawText: () => void
): void {
	/** @branch DrawFrame[run] */
	// (the paths that the shape uses itself before its background path, as those after it: pgfmoduleshapes.code.tex
	// 78-79)
	sh.behindBackgroundPath().forEach(function (u) {
		layerCanvasScope(context, () => shapeUse(context, u, M));
	});
	// (the rectangles of the background path are SpecialRect in the transformation of the node)
	useNodePath(context, sh.backgroundPath(specialRect(M, context.env.rc)), M, options);
	// (the paths that the shape uses itself after its background path, in the drawing state of the node and in the
	// canvas of the first use of its options, as the box, each in a scope of its own: pgfmoduleshapes.code.tex 91-92)
	sh.beforeBackgroundPath().forEach(function (u) {
		layerCanvasScope(context, () => shapeUse(context, u, M));
	});
	drawText();
	// (the foreground path, after the text, as the background path in its own part: \pgfusetype{.foreground},
	// pgfmoduleshapes.code.tex 103-106)
	useNodePath(context, sh.foregroundPath(), M, {...options, around: {...options.around, part: "foreground"}});
}

/**
 * UseNodePath(pieces, M, options): a path of the node that its shape gives (the background path or the foreground
 * path), used as the node is drawn (Finish with the options of the node, in the part of options). Nothing for a shape
 * that gives none (pgfmoduleshapes.code.tex 80-90, 103-104). The pieces are put in the path of the node in its
 * transformation M, as any path (EmitCanvas: the marks of the rounded corners that the constructions put, and its
 * points in the size of the picture as it is made, before it is used: \pgfusepath adds half the line width when the
 * size is not empty, pgfcorepathusage.code.tex 118). A path of a shape has no arrow tips (the code of the foreground
 * paths sets none, \pgfsetarrowsstart{} and \pgfsetarrowsend{}: pgflibraryshapes.misc.code.tex 40-41,
 * pgflibraryshapes.symbols.code.tex 46-47; a background path is closed, which has none either). The path is empty
 * after its use, as \pgfusepath leaves it (pgfcorepathusage.code.tex 175-176), for the next path of the node.
 */
/** @spec UseNodePath */
function useNodePath(
	context: DrawingContext,
	pieces: Piece[] | undefined,
	M: Transform,
	options: Parameters<typeof finish>[1]
): void {
	/** @branch UseNodePath[run] */
	if (pieces === undefined) {
		/** @branch UseNodePath[if pieces = ⊥] */
		return;
	}
	// (the other fields that the use sets stay: the mask of a scope fading, for the text after it)
	context.env.bind({tipsStart: [], tipsEnd: []}, function () {
		pieces.forEach(function (x) {
			emitCanvas(context, Piece.map((p) => Geometry.apply(M, p), [x])[0]);
		});
		finish(context, options);
	});
	context.pathEnv.segs = [];
	context.pathEnv.bbox = undefined;
}

/** Resolve the shared origin, then transfer the nodes created here to the enclosing box. */
/** @spec PutAside */
export function putAside(context: DrawingContext, a: AsideBox, K: Transform): void {
	a.resolve(K);
	a.nodes.forEach(function (node) {
		node.M = Geometry.compose(K, node.M);
		context.target.own(node);
	});
}

/**
 * PlacedParts(sh): the boxes of the parts of the shape (sh.parts(), in their order, each the box of its name in
 * sh.boxes, by BoxOf), each with its lines moved to the anchor of the name of its part (\pgfmultipartnode
 * puts the box of each part there, pgfmoduleshapes.code.tex 93-101), in the coordinates of the shape, with the name of
 * its part. Each box keeps its own text opacity (that of the state of its part). A shape without parts (coordinate,
 * \nodeparts{}) has none.
 */
function placedParts(sh: NodeShape): (TextBox & {name: string})[] {
	return sh.parts().map(function (n) {
		var b = boxOf(sh.boxes, n);
		var o = sh.shapeAnchor(Anchor.named(n));
		return {
			...b,
			name: n,
			lines: b.lines.map(function (l) {
				return {...l, x: l.x + o.x, y: l.y + o.y};
			})
		};
	});
}

/**
 * AfterPlacement(name, after): after a node or a pic (\tikz@node@finish, tikz.code.tex 4175-4187): \tikzlastnode is
 * its name ("" for a pic without a name), and what comes after it is in braces, a scope of the path
 * (\tikz@do@after@path@smuggle, 4193-4203).
 */
/** @spec AfterPlacement */
export function afterPlacement(context: DrawingContext, name: NameText, after: After): void {
	/** @branch AfterPlacement[run] */
	context.env.lastNodeName = name;
	pathScope(context, () => afterPath(context, after));
}

/**
 * What comes after an object (After): the paths of Λ.after, and the settings that they receive, Λ.afterParameters, of
 * the object when its options and its content are read.
 */
export interface After {
	readonly paths: KeyArg<AST.PathValue>[];
	readonly parameters: AfterParameters;
}

/** CollectAfter(): what comes after the object now (Λ.after and Λ.afterParameters), as one value. */
/** @spec CollectAfter */
export function collectAfter(context: DrawingContext): After {
	return {paths: context.env.after, parameters: context.env.afterParameters};
}

/**
 * AfterPath(after): what comes after a node, a to or an edge, in the order of the keys (the paths of append after
 * command, and of the keys made with it, label): they continue the path, as \tikz@scan@next@command
 * \tikz@after@path@smuggle of tikz.code.tex (3083 for an edge, 3088-3099 for a to; after a node, in braces, 4203),
 * with the settings that the object gave them (\tikzaddafternodepathoption, tikz.code.tex 991); the rest of Λ is that
 * of the place of the paths.
 */
/** @spec AfterPath */
export function afterPath(context: DrawingContext, after: After): void {
	/** @branch AfterPath[run] */
	context.env.afterParameters = after.parameters;
	for (var i = 0; i < after.paths.length; i++) {
		withReadValue(context, after.paths[i], (a) => pathElements(context, a.elems));
	}
}

/** LineForm: how the text of a node is arranged in lines, from the text width read by Read.textSize (TextBox Size). */
function lineForm(width: number | undefined): LineForm {
	return {paragraph: width !== undefined};
}

/** TextBox(t). */
augment(AST.Tokens, {
	// (TextAlongPath: the text, its variables replaced, is read by the tokens of TeX (TexToken): a space is a space of
	// the text; a group is one character; \space and \  are a space that fit to path stretching spaces does not
	// stretch; a control sequence is one character, its box (section 38, issue-text-along-path-commands); the format
	// delimiter starts a format, up to the closing delimiter (the same one if it is empty), an argument of TeX (a
	// group is its contents), which replaces the format, or adds to it after + (its rest an argument again, appended as
	// TeX appends the tokens: JoinTeX, 264-267); a format without its closing delimiter is an error of the value of the
	// key text (NotRight), where TeX stops (File ended while scanning use of \pgf@next: 162-166, 256-267); $ switches
	// the math mode; another character is one character (179-304). The box of a character is typeset with the format,
	// in math mode when it is on, in the color of the key text color, with the font of the picture (the box is not that
	// of a node: \pgfinterruptpicture, 312-324); the box of a space is the space of the font (none in math mode). The
	// format and the characters are texts of the input, joined into the code of a box as the codes of a node text are
	// (JoinTeX))
	/** @spec TextAlongPath */
	textAlongPath: function (context, delimiters, color) {
		var items: TextItem[] = [];
		var format = UserText.constant(""),
			math = false;
		// (the macros of the picture in the text expanded (ExpandTokens: the commands of MathJax have no meaning of the
		// picture and stay, each the box of its command))
		var written = this.writtenText();
		var t = expandTokens(context, written);
		var latex = decorationTextLatex(this.span);
		// (the code of the box of the character c: c after the format, in math mode when it is on)
		var code = function (c: UserText): UserText {
			var x = TikzUtil.joinTeX(TikzUtil.joinTeX(format, UserText.constant("{}")), c);
			return math ? TikzUtil.joinTeX(TikzUtil.joinTeX(UserText.constant("$"), x), UserText.constant("$")) : x;
		};
		// (the box of the character c, or of a space of the font for undefined)
		var item = function (c: UserText | undefined, space: boolean): void {
			var boxed = context.group(function () {
				var env = context.env;
				var opacity = textOpacity(context);
				// (a box of PGF, not the text of a node: charBox; the color of the key text color is that of the box, before its
				// format: \pgfsetcolor, so that a \color of the format colors the character, unlike the color of the key text of a
				// node)
				// (the box of the first character with a text has the text as written: DecorationTextLatex)
				var box = latex(
					(l) => charBox(context, code(c ?? UserText.constant("x\\ x")), l),
					(b) => c !== undefined && b.lines.length > 0
				);
				var width = c === undefined ? (math ? 0 : box.w - charBox(context, code(UserText.constant("xx"))).w) : box.w;
				return {box: box, width: width, color: Read.color(context, color), opacity: opacity, gs: {...env.outState}};
			});
			items.push({
				width: boxed.width,
				space: space,
				draw: function (T) {
					if (c !== undefined && boxed.box.lines.length > 0) {
						context.emit(
							new Shape.Text(boxed.box.lines, T, boxed.color, boxed.opacity, boxed.gs, boxed.box.latex, undefined)
						);
					}
				}
			});
		};
		// (the items read by <along-text>, the format from the delimiter to the closing one, the same one if it is empty)
		var close = delimiters[1] === "" ? delimiters[0] : delimiters[1];
		var read = Code.readStart(function () {
			return TikzParser.alongText(delimiters[0], close);
		}, this.span.withText(t));
		if (read === undefined || read.end !== t.length) {
			throw illegalState("<along-text> reads every text");
		}
		read.value.foreach(function (x) {
			switch (x.kind) {
				case "space":
					item(undefined, true);
					break;
				case "char":
					// (\space and \  are spaces that fit to path stretching spaces does not stretch)
					item(x.text === "\\space" || x.text === "\\ " ? undefined : x.text, false);
					break;
				case "format":
					format = x.text;
					break;
				case "add":
					format = TikzUtil.joinTeX(format, x.text);
					break;
				case "unclosed":
					throw notRight("/pgf/decoration/text", written);
				case "math":
					math = !math;
					break;
				default:
					throw unknownKind(x);
			}
		});
		return items;
	}
});

/**
 * DecorationTextLatex(t) (section 39, policy-data-latex): the typesetting of the pieces of the text t of a decoration
 * (where it is written) that draws it piece by piece (a box of text along path, the node of a character of text effects
 * along path). Each piece is typeset (typeset) with the data-latex of the text t of the decoration until a piece that
 * shows a text (shown) has had it, and with none after it: the text as written, once, on the first piece with a text.
 */
/** The typesetting of the pieces of the text of a decoration (DecorationTextLatex). */
export type DecorationLatex = <B>(typeset: (latex: TextLatex) => B, shown: (b: B) => boolean) => B;

/** @spec DecorationTextLatex */
export function decorationTextLatex(t: AST.SourceSpan): DecorationLatex {
	var given = false;
	return function (typeset, shown) {
		var b = typeset(given ? "none" : {decoration: t});
		given ||= shown(b);
		return b;
	};
}

/**
 * KeyColor(s): the color of the key text in the state s of a text (Λ.textc, read as written there: \tikz@textcolor),
 * as a color of the text (ForegroundOf): mixed with the color . once, section 38, issue-text-color-mixed-once; undefined
 * for none.
 */
/** @spec KeyColor */
function keyColor(context: DrawingContext, state: Env): ForegroundColor | undefined {
	/** @branch KeyColor[run] */
	return context.withTextState(state, () =>
		Read.colorOrDefault(context, state.textc) === undefined
			? undefined
			: foregroundOf(context, () => Read.colorOrDefault(context, state.textc)!)
	);
}

/**
 * The evaluation of the places of a text of a node (TextEvaluation of the text), which MathJax reads where the context c
 * of the node is, on the states of the text. The text starts from the state of the node with its options, as TikZ
 * typesets the text in the scope of the node after its options are read (tikz.code.tex 3872; the owner's decision,
 * 2026-11-11): its keys (K) are those of the node, and the drawing code of its options (P) is not used yet, so the
 * drawing state is that before the node. With the procedures of a text (TextEvaluation: the date of the day of a
 * calendar for \% is a meaning, section 36), the part that a \nodepart starts and the color of the key text (KeyColor).
 */
function nodeTextEvaluation(context: DrawingContext): NodeTextEvaluation {
	var evaluation = textEvaluation(context);
	var start = evaluation.start;
	return {
		...evaluation,
		// (the part that a \nodepart starts: from the state of the text, PartState of the name written (its style every
		// <name> node part, tikz.code.tex 4306) and PartCodes, with the node font of the node, in whose scope TikZ makes
		// every part, tikz.code.tex 3857; the part is that of the box of the name, PartBoxName: \nodepart{one} is the part
		// text, pgflibraryshapes.multipart.code.tex 433-440)
		part: function (name, options) {
			const state = partState(context, start, name, options);
			return context.withTextState(state, () =>
				nodeTextPart(context, partBoxName(name), start.nodeFont, nodeCodes(state))
			);
		},
		keyColor: (state) => keyColor(context, state)
	};
}

/**
 * TextEvaluation(c): the evaluation of the places of a text (of a node, or the group of a print: ReadGroup), which
 * MathJax reads where the context c is, on the states of the text, from the state of c: a TikZ command of the text with
 * the font of its place, a color of the text (TextColor), the meaning of a name at its place (ResolveMeaning, for
 * TextMeaning), the steps of PictureMacros (MacroArguments, and the context of the evaluation at its place, where
 * PictureMacros puts the text of a meaning), the state of the font after a declaration, and a definition, evaluated as
 * the statement of the picture.
 */
export function textEvaluation(context: DrawingContext): TextEvaluation {
	var start = context.env.duplicate();
	return {
		start: start,
		fontDeclaration: function (state, lookup, font, source, input) {
			return context.withTextState(state, () =>
				context.withMeaning(lookup, () => {
					const declaration =
						source.kind === "simple"
							? source
							: Code.read(
									TikzParser.fontDecl,
									source.span,
									input && {key: input.key, text: input.span, rule: TikzParser.fontDecl}
								).declaration;
					return readFontDecl(context, font, declaration, input);
				})
			);
		},
		command: function (command, site, state, font, lookup) {
			return Page.command(state, font, function (env) {
				return context.withTextState(env, () =>
					context.withMeaning(lookup, () => {
						evaluateCommand(command, site, context);
						return context.env;
					})
				);
			});
		},
		color: function (P, m, c, state) {
			return context.withTextState(state, () => textColor(context, P, m, c));
		},
		meaning: function (state, n) {
			return resolveMeaning(state, n, context);
		},
		macroArguments: macroArguments,
		inContext: function (state, lookup, run) {
			return context.withTextState(state, () => context.withMeaning(lookup, () => run(context)));
		},
		define: function (state, stmt, lookup) {
			// (a \let of a name without a meaning of the picture is MathJax's, which reads it)
			return context.withTextState(state, () =>
				context.withMeaning(lookup, () => (stmt.defineInText(context) ? context.env : undefined))
			);
		}
	};
}

/**
 * FontDecls(t, f) (section 19): the font that the value t of node font requests from the font f before it, which places
 * the node (the lengths of its keys): t expanded (\def\myfont{\small} of node font=\myfont) and read again by
 * <font-value>; the rest of its TeX code is MathJax's, which reads the code as written (PartCodes).
 */
/** @spec FontDecls */
function fontDecls(context: DrawingContext, s: AST.Tokens, initial: Font): Font {
	/** @branch FontDecls[run] */
	const input: FontKeyValue = {key: "/tikz/node font", span: s.span};
	const expanded = expandTokens(context, s.writtenText(), false, input);
	const parts = readRequired(context, TikzParser.fontValue, s.span.withText(expanded), input.key, input.span);
	const decls = parts.toArray().flatMap((x) => (x.isSome() ? [x.get] : []));
	return applyFontDecls(context, select(initial), decls, input).requested;
}

/** ApplyFontDecls(s, ds, i): the state s of the font after the declarations ds, the first one first. */
/** @spec ApplyFontDecls */
export function applyFontDecls(
	context: DrawingContext,
	state: Selection,
	decls: AST.FontDecl[],
	input?: FontKeyValue
): Selection {
	/** @branch ApplyFontDecls[run] */
	return decls.reduce((s, d) => readFontDecl(context, s, d.declaration, input), state);
}

/**
 * ReadFontDecl(s, d, i): the state s of the font after the declaration d (latex.ltx 10057-10068, 11000-11050):
 * \fontencoding, \fontfamily, \fontseries, \fontshape and \fontsize request what they say, which the next command that
 * selects (\selectfont, \usefont, a size, \bfseries) gives the letters. The lengths of \fontsize are those of the font
 * selected. input is the value of font or node font that d is in, which the errors name.
 */
/** @spec ReadFontDecl */
function readFontDecl(
	context: DrawingContext,
	state: Selection,
	d: AST.FontDeclaration,
	input?: FontKeyValue
): Selection {
	/** @branch ReadFontDecl[run] */
	const requested = state.requested;
	const name = (n: AST.Captured<AST.Text>) => Read.name(context, n);
	switch (d.kind) {
		case "simple":
			/** @branch ReadFontDecl[case d: simple(n)] */
			return simpleSelection(state, d.name.slice(1), (cs) =>
				Read.name(
					context,
					readRequired(context, textRule(TikzParser.tableName), lexTeX(expandTokens(context, cs)).span(), input?.key)
				)
			);
		case "axis":
			/** @branch ReadFontDecl[case d: axis(n, v)] */
			return {...state, requested: {...requested, ...fontAxis(d.name, name(d.value))}};
		case "use":
			/** @branch ReadFontDecl[case d: use(e, m, b, s)] */
			return select({
				...requested,
				...fontAxis("\\fontencoding", name(d.encoding)),
				...fontAxis("\\fontfamily", name(d.family)),
				...fontAxis("\\fontseries", name(d.series)),
				...fontAxis("\\fontshape", name(d.shape))
			});
		case "size":
			/** @branch ReadFontDecl[case d: size(a, b)] */
			return context.env.bind({font: state.selected}, () => {
				const length = (operand: AST.Captured<AST.Expr>, absolute: boolean) =>
					context.env.bind({fontArgument: input && {operand: operand, input: input, absolute: absolute}}, () =>
						Read.length(context, operand)
					);
				// (node font of a matrix acts for the matrix and again for each of its cells, which would multiply a size in em
				// or ex: section 33)
				const size = length(d.size, context.env.isMatrix && input?.key === "/tikz/node font");
				if (!(size > 0) || !Number.isFinite(size)) {
					/** @branch ReadFontDecl[if n が正の有限の数でない] */
					throw notRight(input?.key, input?.span.text ?? String(size));
				}
				// (the distance of the lines is read for its errors only: section 39, policy-baselineskip)
				length(d.skip, false);
				return {...state, requested: {...requested, size: size}};
			});
	}
}

/**
 * The texts as written (WrittenText) of a list of Tokens (the codes of execute at begin node and at end node), joined by
 * JoinTeX, so that the tokens of each stay its tokens, as TikZ appends the token lists (tikz.code.tex 1492-1493).
 */
function writtenTexts(context: DrawingContext, xs: KeyArg<AST.Tokens>[]): UserText {
	return xs.reduce(function (s, x) {
		return TikzUtil.joinTeX(
			s,
			withReadValue(context, x, (t) => t.writtenText())
		);
	}, UserText.constant(""));
}

/**
 * NodeText(t, l) (section 28): the boxes of the parts of the text t of a node, by their names: the first part, text,
 * from the state of the text with every text node part (PartState; TikZ tries it in the box of the text, tikz.code.tex
 * 3877), and the parts that a \nodepart in t starts (Typeset), each laid out from its own state (TextBox). An empty
 * text without codes that draw is the empty box of the part text, as wide as text width.
 */
/** @spec NodeText */
export function nodeText(context: DrawingContext, text: AST.SourceSpan, latex: TextLatex): NodeBoxes {
	/** @branch NodeText[run] */
	// (the text as it is written: MathJax reads the macros of the picture where the text uses them, TextEvaluation)
	var t = text.trim();
	const nodeState = context.env;
	const env = partState(context, nodeState, "text", undefined);
	// (node font of the node, not of the part: TikZ runs it once for the node, before the boxes of the parts, which are
	// all in its scope, tikz.code.tex 3857)
	const part = context.withTextState(env, () => nodeTextPart(context, "text", nodeState.nodeFont, nodeCodes(env)));
	// (the codes of execute at begin node and at end node are typeset with the text, also when it is empty)
	// (the code of font draws what it has besides its declarations, also with an empty text: font=P draws P)
	if (
		t.text === "" &&
		part.before.next === undefined &&
		TikzUtil.trim(part.before.span.text) === "" &&
		TikzUtil.trim(part.after.text) === ""
	) {
		/** @branch NodeText[if t = "" and 前後のコードがどれも空] */
		// (the box of the part text without lines: text width, text height and text depth give its size, as TikZ sets
		// them on the empty box, tikz.code.tex 4082-4096)
		return {text: context.withTextState(env, () => textBox(context, [], part, part.start, undefined, nodeState))};
	}
	return typesetParts(context, part, t, latex);
}

/**
 * PartState(n, o) (section 28): the state where the part n of a text of a node starts: the state Λₜ of the text (that
 * of the context: the node after its options) with the style every n node part and the options o of the \nodepart, as TikZ
 * sets them in the box of the part (tikz.code.tex 3877, 4312-4313). They are local to the part.
 */
/** @spec PartState */
function partState(context: DrawingContext, start: Env, name: string, options: AST.SourceSpan | undefined): Env {
	/** @branch PartState[run] */
	// (in the picture, also for a \nodepart read in the text: TikZ uses the style and the options before it takes the
	// commands of the pictures away in the box of the part, tikz.code.tex 3877 and 3905, 4306 and 4332)
	return context.withPlace({kind: "picture"}, () =>
		context.withTextState(start.duplicate(), () => {
			Keys.styledOptions(context, [Keys.styleTry("every " + name + " node part")]);
			if (options !== undefined) {
				/** @branch PartState[if o ≠ ⊥] */
				Keys.keys(context, Code.read(Code.keylistRule, options));
			}
			return context.env;
		})
	);
}

/**
 * PartCodes (section 28): the part n of a text of a node, from its state S (the state of the context): the code nf of
 * node font (that of the node, for every part: TikZ runs it once for the node, before the boxes of the parts, which are
 * all in its scope, tikz.code.tex 3857 (\color{red} there colors every part), so a node font of the style of a part
 * does nothing), then that of font, then
 * execute at begin node, as TikZ runs them: the code as written, which MathJax reads (its declarations give the font
 * that TikZJax gives: the size and the axes of Λ.font, node font applied by the node, font here), and the rest of it
 * (\color{red}) acts on the text; with the key text (Λ.textc), the colors of that code give no color to the text. The
 * text comes after that code, as TikZ puts \bgroup after \tikz@atbegin@node (tikz.code.tex 3892-3902, 4330-4340): a
 * command at the end of the code that reads a text argument takes the text, and one that reads a value reads the end of
 * the code (Typeset, BodyArgument). The code of execute at end node is after the group of the text
 * (\tikz@fig@boxdone, 3924-3925). The code before the text is read from the font before the declarations of font
 * (font={P\bfseries} leaves P as it is, as TikZ runs the code of font in the box of the text, 3883-3885), and the lines
 * of a text without text width are at the side of Λ.lineAlign, the paragraph of a text with text width at that of
 * Λ.align (TextBox).
 */
/**
 * The codes of a box around its text (the argument cs of PartCodes): those of execute at begin node and at end node of
 * the state of a part of a node, none for a box of PGF that is no node (\hbox: a character of text along path,
 * pgflibrarydecorations.text.code.tex 312-323, and the text of width, height and depth, pgfmathfunctions.misc.code.tex
 * 267-299, run no code of a node).
 */
interface BoxCodes {
	begin: KeyArg<AST.Tokens>[];
	end: KeyArg<AST.Tokens>[];
}

/** The codes of the box of a part of a node in the state env: its codes of execute at begin node and at end node. */
function nodeCodes(env: Env): BoxCodes {
	return {begin: env.beginNode, end: env.endNode};
}

/** @spec PartCodes */
function nodeTextPart(context: DrawingContext, name: string, nf: NodeFont | undefined, codes: BoxCodes): NodeTextPart {
	var env = context.env;
	const code = (xs: KeyArg<AST.Tokens>[]) =>
		xs.length === 1 ? withReadValue(context, xs[0], (t) => t.span) : lexTeX(writtenTexts(context, xs)).span();
	// (from the last of the codes to the first)
	const begin: BeforeText = {key: undefined, span: code(codes.begin)};
	let before = TikzUtil.trim(begin.span.text) === "" ? undefined : begin;
	if (env.textFont !== undefined) {
		before = {key: "/tikz/font", span: code([env.textFont]), next: before};
	}
	if (nf !== undefined) {
		before = {key: "/tikz/node font", span: nf.applied?.span ?? code([nf.code]), next: before};
	}
	return {
		name: name,
		// (a part without a code has the empty one)
		before: before ?? begin,
		after: code(codes.end),
		incoming: nf?.applied?.incoming ?? env.font,
		start: env.font,
		form: lineForm(Read.textSize(context, env.textWidth)),
		state: env
	};
}

/**
 * The boxes of the parts of a text, from its first part (NodeText): the text is read once by MathJax, and the lines of
 * each part are those of its MathML (Typeset, Lines). The colors and the TikZ commands of the text are evaluated where
 * MathJax reads them, in the state of the text there (TextEvaluation), local to the groups of the text: each line
 * without text width starts again from the state at the start of the text of its part, as \tikz@start@align makes each
 * a group (tikz.code.tex 4231-4241: lineBreak), and a paragraph of text width is one group (lineForm).
 */
/** @spec TypesetParts */
function typesetParts(context: DrawingContext, first: NodeTextPart, t: AST.SourceSpan, latex: TextLatex): NodeBoxes {
	/** @branch TypesetParts[run] */
	// (the reading of the text by MathJax is a level of the evaluation, Nested; the boxes after it are not. The text is a
	// place of its own in the picture, where the commands of the pictures are not defined, set once for the whole reading
	// (WithPlace), and where a print has no output but that of a command of the text: neither the discard of the picture
	// nor the output of a command outside reaches it)
	var read = context.evaluation.nested(() =>
		context.withPlace({kind: "text", origin: "picture"}, () =>
			context.withOutput(undefined, () => context.typesetter.typeset(first, t, nodeTextEvaluation(context), latex))
		)
	);
	var boxes: {[part: string]: TextBox} = {};
	const nodeState = context.env;
	read.parts.forEach(function (p) {
		boxes[p.part.name] = context.withTextState(p.part.state, () =>
			textBox(context, p.lines, p.part, p.spacing, read.latex, nodeState)
		);
	});
	return boxes;
}

/**
 * The box of the code c of a character of a text along path (TextAlongPath), and of the text of width, height and
 * depth of pgfmath (section 23): a box of PGF in the state of the context, typeset as the part text of a node is,
 * without the style of the part (\pgfbox and \hbox are no box of a node) and the keys of the text of a node around it
 * (TextReset), whose font it has (Λ.font); its data-latex is latex (none for the text of width, height and depth).
 */
/** @spec CharBox */
function charBox(context: DrawingContext, c: ExpansionText, latex: TextLatex = "none"): TextBox {
	/** @branch CharBox[run] */
	const env = context.env.duplicate();
	env.textReset();
	return context.withTextState(env, () =>
		boxOf(
			typesetParts(context, nodeTextPart(context, "text", undefined, {begin: [], end: []}), lexTeX(c).span(), latex),
			"text"
		)
	);
}
defineTextExtent(charBox);

/**
 * TextBox(lines, P) (section 28): the box of the part P of a text of a node, its typeset lines laid out in the state of
 * the part (the state of the context): the lines stacked, each at the side of its alignment, the width text width or
 * that of the widest line; text height and text depth set the height and the depth of the box of the part text only
 * (\tikz@fig@continue, tikz.code.tex 4082-4096). spacing is the font of the distances of the lines (that after the
 * code of font: Typeset).
 */
/** @spec TextBox */
function textBox(
	context: DrawingContext,
	all: TypesetLine[],
	part: NodeTextPart,
	spacing: Font,
	latex: string | undefined,
	node: Env
): TextBox {
	/** @branch TextBox[run] */
	var env = context.env;
	// (the codes before and after the text, out of its lines (Lines, without text width): TikZ puts them in the box of the
	// part on either side of the box of the lines, on its baseline, tikz.code.tex 3892-3916, 4239-4264 and 3924-3925)
	var before = all.find(function (line) {
		return line.code === "before";
	});
	var after = all.find(function (line) {
		return line.code === "after";
	});
	var typeset = all.filter(function (line) {
		return line.code === undefined;
	});
	var cb = before?.w ?? 0;
	const form = part.form;
	var width = Read.textSize(context, env.textWidth);
	// (the length d of a \\[d], in the font where TikZ reads it: that of the text after a line without text width,
	// whose group has ended (\egroup, then \pgfmathparse{d}: tikz.code.tex 4231-4241), and that of the paragraph where
	// it is with text width)
	var space = function (code: UserText, font: Font): number {
		return context.group(function () {
			context.env.font = font;
			return Read.length(context, Read.textExpr(context, code));
		});
	};
	var extras = typeset.map(function (line) {
		return line.end?.extra === undefined
			? /** @branch TextBox[if lines[i] を終える \\ の d = ⊥] */ 0
			: /** @branch TextBox[else of if lines[i] を終える \\ の d = ⊥] */ space(
					line.end.extra,
					line.end.lengthFont ?? spacing
				);
	});
	var n = typeset.length;
	var W = 0;
	if (width !== undefined) {
		W = width;
	} else {
		for (var i = 0; i < n; i++) {
			W = TikzUtil.maxDimension(W, typeset[i].w);
		}
	}
	var a =
		(form.paragraph
			? /** @branch TextBox[if F.paragraph] */ env.align
			: /** @branch TextBox[else of if F.paragraph] */ env.lineAlign) ?? "left";
	const e = spacing.size;
	// (the options of the output of MathJax: the line leading, and the place of a display, whatever the alignment;
	// section 39, policy-line-leading and policy-display-align)
	var out = context.typesetter.outputOptions();
	var m = TikzUtil.lineMetrics(e, out.lineLeading);
	// (the height and the depth of a line in the box: a display has the padding of a display of MathJax)
	var pad = TikzConstants.displayPadding * e;
	var hs: number[] = [],
		ds: number[] = [];
	for (var p = 0; p < n; p++) {
		hs.push(typeset[p].h);
		ds.push(typeset[p].d);
		if (typeset[p].display) {
			/** @branch TextBox[if lines[i] が display] */
			hs[p] += pad;
			ds[p] += pad;
		}
	}
	// (the lines are stacked as MathJax stacks broken lines; between a display and another line, the margin of a
	// display of MathJax, which two displays share)
	var ys: number[] = [0];
	for (var j = 1; j < n; j++) {
		var s: number;
		if (!typeset[j - 1].display && !typeset[j].display) {
			/** @branch TextBox[if lines[i − 1] も lines[i] も display でない] */
			s = TikzUtil.maxDimension(m.minDepth, ds[j - 1]) + m.leading + TikzUtil.maxDimension(m.minHeight, hs[j]);
		} else {
			/** @branch TextBox[else of if lines[i − 1] も lines[i] も display でない] */
			s = ds[j - 1] + TikzConstants.displayMargin * e + hs[j];
		}
		ys.push(ys[j - 1] - (s + extras[j - 1]));
	}
	var b =
		n === 1 || width !== undefined
			? /** @branch TextBox[if n = 1 or tw ≠ ⊥] */ ys[0]
			: /** @branch TextBox[else of if n = 1 or tw ≠ ⊥] */ ys[n - 1];
	var lines: TextLine[] = [];
	const extents: TextExtents[] = [];
	for (var k = 0; k < n; k++) {
		var w = typeset[k].w,
			x: number;
		if (typeset[k].display) {
			/** @branch TextBox[if lines[i] が display #2] */
			// (a display is placed by the output options displayAlign and displayIndent, whatever the alignment)
			var indent = out.displayIndent * e;
			switch (out.displayAlign) {
				case "left":
					/** @branch TextBox[case displayAlign: left] */
					x = indent;
					break;
				case "right":
					/** @branch TextBox[case displayAlign: right] */
					x = W - w - indent;
					break;
				default:
					/** @branch TextBox[case displayAlign: center] */
					// (center, the default of MathJax)
					x = (W - w) / 2;
					break;
			}
		} else {
			/** @branch TextBox[else of if lines[i] が display] */
			switch (a) {
				case "center":
					/** @branch TextBox[case a: center] */
					x = (W - w) / 2;
					break;
				case "right":
					/** @branch TextBox[case a: right] */
					x = W - w;
					break;
				default:
					/** @branch TextBox[case a: left] */
					// (left: align and the keys of the text give left, center or right only)
					x = 0;
					break;
			}
		}
		var y = ys[k] - b;
		lines.push({id: typeset[k].id, x: cb + x, y: y, w: w, h: typeset[k].h, d: typeset[k].d});
		extents.push({h: y + hs[k], d: ds[k] - y});
	}
	// (a code is on the baseline of the box of the lines, before or after it)
	var placed = function (code: TypesetLine, x: number): TextLine {
		extents.push(code);
		return {id: code.id, x: x, y: 0, w: code.w, h: code.h, d: code.d};
	};
	if (before !== undefined) {
		/** @branch TextBox[if B ≠ ⊥] */
		lines.unshift(placed(before, 0));
	}
	if (after !== undefined) {
		/** @branch TextBox[if A ≠ ⊥] */
		lines.push(placed(after, cb + W));
	}
	W = cb + W + (after?.w ?? 0);
	var box = W;
	var {h, d} = hboxExtents(extents);
	if (part.name === "text") {
		/** @branch TextBox[if P.name = text] */
		// (text width, text height and text depth of the node, not of the part: TikZ sets them on the box of the text
		// after the boxes of the parts are made, in the scope of the node (\tikz@fig@continue, tikz.code.tex 4082-4096),
		// where a key of the part (every text node part) has ended with the box of the part)
		context.withTextState(node, () => {
			box = Read.textSize(context, node.textWidth) ?? W;
			const readSize: TextSizeReader = (value) => Read.textSize(context, value);
			h = node.textHeight?.(readSize, {h, d}) ?? h;
			d = node.textDepth?.(readSize, {h, d}) ?? d;
		});
	}
	// (the text opacity of the part, in its state: TikZ sets it in the box of each part, tikz.code.tex 3878-3882 and
	// 4308-4312; and the color of the key text of the part, which TikZ sets around the box of the part, 4117-4124 and
	// 4314-4322: the color of its text, Text)
	return {
		w: box,
		h: h,
		d: d,
		lines: lines,
		latex: latex,
		opacity: textOpacity(context),
		color: keyColor(context, env)?.around
	};
}

augment(AST.Path.Node, {
	/** @spec Path⟦x:(w'node' n)⟧ */
	evaluate: function (context, place) {
		/** @branch Path⟦x:(w'node' n)⟧[run] */
		place(context, this);
		return place;
	},
	/** @spec Place⟦w'node' n⟧ */
	place: function (context, timer, inherit) {
		/** @branch Place⟦w'node' n⟧[run] */
		node(context, this.n.items.toArray(), nodeEnd(context, this.n.end), timer, inherit);
	},
	/** @spec Pass⟦w'node' n⟧ */
	pass: function (context) {
		/** @branch Pass⟦w'node' n⟧[run] */
		return passItems(context, this.n.items.toArray(), this.n.end);
	}
});

// ======== 29. the positions of the nodes, the nodes on the paths, and the labels

/** The place of an object placed on a path or in a picture: the position (canvas) and the angle of sloped. */
interface Placed {
	pt: Point;
	theta: number;
}

/**
 * NodePoint(onSegment): the place of the object (Placed), at the positions of the path it is on (the path of a node
 * keeps them: newpath); on a segment, the last segment of that path when the object is placed (insert path in its
 * options adds one: \tikz@timer).
 */
/** @spec NodePoint */
function nodePoint(context: DrawingContext, onSegment: boolean): Placed {
	/** @branch NodePoint[run] */
	var env = context.env;
	var timer = onSegment
		? /** @branch NodePoint[if onSegment] */ (context.pathEnv.host ?? context.pathEnv).timer
		: /** @branch NodePoint[else of if onSegment] */ undefined;
	env.tangent = undefined;
	// (without a segment, pos has no effect: section 38, issue-pos-without-segment)
	if (env.pos !== undefined && timer !== undefined) {
		/** @branch NodePoint[if Λ.pos ≠ ⊥ and timer ≠ ⊥] */
		var s = Read.number(context, env.pos);
		var tp = timerPoint(timer, s);
		var theta = env.sloped
			? /** @branch NodePoint[if Λ.sloped] */ slope(
					context,
					Geometry.applyLinear(Geometry.inverse(Geometry.linear(env.T)), tp.v)
				)
			: /** @branch NodePoint[else of if Λ.sloped] */ 0;
		env.tangent = tp.v;
		return {pt: tp.q, theta: theta};
	}
	if (env.atCanvas !== undefined) {
		/** @branch NodePoint[if Λ.atCanvas ≠ ⊥] */
		return {pt: env.atCanvas, theta: 0};
	}
	return {pt: Geometry.apply(env.T, atPoint(context, context.pathEnv.L)), theta: 0};
}

/** TimerPoint(timer, s). */
function timerPoint(timer: Timer, s: number): {q: Point; v: Point} {
	var G = Geometry;
	switch (timer.kind) {
		case "line":
			return {q: G.add(timer.a, G.mul(s, G.sub(timer.b, timer.a))), v: G.sub(timer.b, timer.a)};
		case "corner":
			// (the first half compares the time as a dimension: \tikz@timer@vhline, tikz.code.tex 4900)
			if (TikzUtil.compareDimensions(s, 0.5) < 0) {
				return {q: G.add(timer.a, G.mul(2 * s, G.sub(timer.k, timer.a))), v: G.sub(timer.k, timer.a)};
			}
			return {q: G.add(timer.k, G.mul(2 * s - 1, G.sub(timer.b, timer.k))), v: G.sub(timer.b, timer.k)};
		case "curve":
			var r = G.cubicPointAndTangent([timer.a, timer.b, timer.c, timer.d], s);
			return {q: r[0], v: r[1]};
		case "arc":
			// (the point at the angle s of the way from the start angle to the end angle, and the direction of the
			// arc there, turned back when the start angle is above the end angle as a dimension: \pgfpointarcaxesattime,
			// pgfcorepoints.code.tex 588-618)
			var th = timer.s + s * (timer.e - timer.s);
			var sg = TikzUtil.compareDimensions(timer.s, timer.e) > 0 ? -1 : 1;
			return {
				q: G.add(timer.c, G.ellipsePoint(timer.ax, timer.ay, th)),
				v: G.mul(sg, G.ellipsePoint(timer.ax, timer.ay, th + 90))
			};
	}
}

/** Slope(v): the angle of v, turned back when it points left and upside down is not allowed (90 for length 0). */
function slope(context: DrawingContext, v: Point): number {
	var w = !context.env.upsideDown && TikzUtil.compareDimensions(v.x, 0) < 0 ? Geometry.mul(-1, v) : v;
	return Geometry.angle(w);
}

/** AutoAnchor(). */
function autoAnchor(context: DrawingContext): CompassName | undefined {
	var env = context.env;
	if (!env.autoOn || env.tangent === undefined) {
		return undefined;
	}
	var t = env.sloped ? {x: 1, y: 0} : Geometry.unit(env.tangent);
	// (the side of auto=left, and of auto=right across from it: \tikz@auto@anchor and \tikz@auto@anchor@prime)
	var left = anchorToward(t),
		right = opposite(left);
	return env.autoDir === "left" ? left : right;
}

/**
 * AnchorToward(v): \tikz@auto@anchor (tikz.code.tex 4486-4510), the anchor of auto, of a label and of a tick of data
 * visualization: each coordinate of v compares with ±0.05pt as a dimension, and, between, the sign of y decides. The
 * anchor is the point of the compass of the signs (sy, −sx): south for v to the east, with east or west by the sign of
 * y; east or west by the sign of y alone when x is between.
 */
export function anchorToward(v: Point): CompassName {
	var side = (a: number): -1 | 0 | 1 =>
		TikzUtil.compareDimensions(a, 0.05) > 0 ? 1 : TikzUtil.compareDimensions(a, -0.05) < 0 ? -1 : 0;
	var sx = side(v.x),
		sy = side(v.y);
	return compassName(sx !== 0 ? {x: sy, y: -sx} : {x: TikzUtil.compareDimensions(v.y, 0) > 0 ? 1 : -1, y: 0});
}

/**
 * Opposite(a): the point of the compass across from a, of the signs of a turned (\tikz@auto@anchor@prime is Opposite
 * of AnchorToward).
 */
export function opposite(a: CompassName): CompassName {
	var d = compassSigns(a);
	return compassName({x: -d.x, y: -d.y});
}

/**
 * A key of position (the table of section 29): the signs (sx, sy) of its shift, the factor of a value of one amount,
 * and the level that its anchors name (base and mid of base left, mid right, …; none for the points of the compass).
 */
interface Placement {
	readonly sx: number;
	readonly sy: number;
	readonly k: number;
	readonly level?: "base" | "mid";
}

// the positions of the keys above, below, … (the table of section 29)
const placements = {
	"above": {sx: 0, sy: 1, k: 1},
	"below": {sx: 0, sy: -1, k: 1},
	"left": {sx: -1, sy: 0, k: 1},
	"right": {sx: 1, sy: 0, k: 1},
	"above left": {sx: -1, sy: 1, k: 0.707106781},
	"above right": {sx: 1, sy: 1, k: 0.707106781},
	"below left": {sx: -1, sy: -1, k: 0.707106781},
	"below right": {sx: 1, sy: -1, k: 0.707106781},
	"base left": {sx: -1, sy: 0, k: 1, level: "base"},
	"base right": {sx: 1, sy: 0, k: 1, level: "base"},
	"mid left": {sx: -1, sy: 0, k: 1, level: "mid"},
	"mid right": {sx: 1, sy: 0, k: 1, level: "mid"}
} satisfies Record<string, Placement>;

/** A word of position: a key of placements without a level (above, below left, …). */
type PositionWord = "above" | "below" | "left" | "right" | "above left" | "above right" | "below left" | "below right";

/** The words of position, in the order of placements. */
const POSITION_WORDS = TikzUtil.keysOf(placements).filter(
	(w): w is PositionWord => (placements[w] as Placement).level === undefined
);

/**
 * PositionAngle(w): the angle of the word of position w, that of the point of the compass of its signs (COMPASS), an
 * angle of TikZJax itself, in degrees in either trig format (ReadAngle).
 */
function positionAngle(w: PositionWord): Degrees {
	var name = compassName({x: placements[w].sx, y: placements[w].sy});
	return COMPASS.find((p) => p.name === name)!.angle;
}

/**
 * The anchor of a key of position at the signs s (sx, sy) for the other node, (−sx, −sy) for its own: the point of the
 * compass of those signs, after the level of the key (base west).
 */
function placementAnchor(pl: Placement, s: number): NameText {
	var name = NameText.constant(compassName({x: s * pl.sx, y: s * pl.sy}));
	return pl.level === undefined ? name : NameText.join(NameText.constant(pl.level), NameText.constant(" "), name);
}

/**
 * Positioning(key, v) (\tikz@lib@place@handle@ of tikzlibrarypositioning.code.tex): the anchor; the shift by the
 * distance before "of" (the node distance when "of" has nothing before it); nothing more without a value.
 */
/** @spec Positioning */
function positioning(context: DrawingContext, key: keyof typeof placements, v: AST.Position | undefined): void {
	/** @branch Positioning[run] */
	var pl = placements[key];
	var env = context.env;
	env.anchor = nameAST(placementAnchor(pl, -1));
	env.autoOn = false;
	if (v === undefined) {
		/** @branch Positioning[if v = Missing] */
		return;
	}
	// (the amounts of the shift, read from their value and evaluated)
	var amounts = function (y: AST.AndPair) {
		var a = Read.eval(context, y.a);
		return {a: a, b: Read.eval(context, y.b.getOrElse(y.a)), hasB: y.b.isSome()};
	};
	var y = v.shift.isSome()
		? /** @branch Positioning[if v.shift ≠ ⊥] */ ((s) =>
				withReadValue(context, s.a, (x) => x.shiftOf(context, s, amounts)))(v.shift.get)
		: /** @branch Positioning[else of if v.shift ≠ ⊥] */ withReadValue(context, env.nodeDistance, amounts);
	var a = y.a;
	var b = y.b;
	// (the distance with a unit is along the axis; without one, it is the multiple of the vector of x or y)
	var w = Geometry.add(
		b.u
			? /** @branch Positioning[if b.u] */ {x: b.v, y: 0}
			: /** @branch Positioning[else of if b.u] */ Geometry.mul(b.v, env.X),
		a.u
			? /** @branch Positioning[if a.u] */ {x: 0, y: a.v}
			: /** @branch Positioning[else of if a.u] */ Geometry.mul(a.v, env.Y)
	);
	var X = w.x,
		Y = w.y;
	if (!y.hasB) {
		/** @branch Positioning[if y.b = ⊥] */
		X = pl.k * X;
		Y = pl.k * Y;
	}
	env.posShift = Geometry.shift({x: pl.sx * X, y: pl.sy * Y});
	if (v.target.isSome()) {
		/** @branch Positioning[if v.target ≠ ⊥] */
		var c = v.target.get;
		// (the target is scanned now; when it is the border of a node (\iftikz@shapeborder: a node without an
		// anchor, not a coordinate), the position is the anchor of the node, read when the object is placed, as
		// \pgfpointanchor in \tikz@node@at: tikzlibrarypositioning.code.tex 102-111)
		scanAt(context, c);
		var border = context.pathEnv.border;
		if (border !== undefined) {
			/** @branch Positioning[if Ρ.border ≠ ⊥] */
			// (the node of the border, as it was found)
			var N = border.node;
			var anchor = Anchor.named(
				env.onGrid
					? /** @branch Positioning[if Λ.onGrid] */ "center"
					: /** @branch Positioning[else of if Λ.onGrid] */ placementAnchor(pl, 1)
			);
			if (env.onGrid) {
				/** @branch Positioning[if Λ.onGrid #2] */
				env.anchor = nameAST("center");
			}
			env.at = function () {
				return Geometry.apply(Geometry.inverse(context.env.T), nodeAnchor(context, N, anchor));
			};
		}
	}
}

// (ShiftOf: the amount before of s, whose first amount is read: an empty amount is none written, the node distance)
augment(AST.Expr, {
	/** @spec ShiftOf⟦e:AST.Expr⟧ */
	shiftOf: function (_context, s, use) {
		return use(new AST.AndPair(this, s.b));
	}
});
augment(AST.NoAmount, {
	/** @spec ShiftOf⟦AST.NoAmount⟧ */
	shiftOf: function <R>(
		context: DrawingContext,
		_s: AST.AndPair<AST.Expr | AST.NoAmount>,
		use: (y: AST.AndPair) => R
	): R {
		return withReadValue<AST.AndPair, R>(context, context.env.nodeDistance, use);
	}
});

TikzUtil.keysOf(placements).forEach(function (key) {
	Keys.define(`/tikz/${key}`, function (context, value) {
		// (positioning is loaded from the start: section 38, issue-initial-libraries)
		withReadValue(context, value, function (x) {
			positioning(context, key, isMissing(x) ? undefined : x);
		});
	});
});

// (centered: the anchor center, tikz.code.tex 1022)
Keys.define("/tikz/centered", function (context) {
	context.env.anchor = nameAST("center");
});

/**
 * OldOf(n, θ): the node at the center of the node n, shifted by the first part of the node distance at the angle θ
 * (ReadAngle) when the transformations run, with the anchor center and without auto (\tikz@of, tikz.code.tex
 * 1036-1044).
 */
/** @spec OldOf */
function oldOf(context: DrawingContext, n: NameText, theta: Degrees): void {
	/** @branch OldOf[run] */
	var env = context.env;
	env.anchor = nameAST("center");
	env.autoOn = false;
	Transforms.transform(context, function () {
		var d = withReadValue(context, context.env.nodeDistance, (y) => Read.eval(context, y.a).v);
		return Geometry.shift(Geometry.polar(readAngle(context, theta), d));
	});
	env.at = function () {
		return Geometry.apply(
			Geometry.inverse(context.env.T),
			nodeAnchor(context, findNode(context, n).node, Anchor.named("center"))
		);
	};
}

// (the old keys above of, below of, …, each at the angle of its word of position: tikz.code.tex 1028-1035)
POSITION_WORDS.forEach(function (w) {
	Keys.define(`/tikz/${w} of`, function (context, v) {
		oldOf(context, Read.name(context, v), positionAngle(w));
	});
});

/**
 * Alias(n): another name n of the node, with the prefix and the suffix of the names (the key alias, tikz.code.tex
 * 977-988; the aliases of a node on a chain too).
 */
/** @spec Alias */
export function alias(context: DrawingContext, n: NameText): void {
	/** @branch Alias[run] */
	context.env.aliases = context.env.aliases.concat([{kind: "alias", name: ppName(context, n)}]);
}

Keys.define("/tikz/alias", function (context, v) {
	alias(context, Read.name(context, v));
});

// (the sets of nodes of the library graphs, tikzlibrarygraphs.code.tex 81-91: new set makes an empty one, also where one
// of the name was, and set puts the node in it when the node is made, as alias names it; section 38,
// issue-graph-sets-picture)
Keys.define("/tikz/new set", function (context, v) {
	context.sets = new Map(context.sets).set(Read.name(context, v), []);
});
Keys.define("/tikz/set", function (context, v) {
	const name = Read.name(context, v);
	nodeSets(context).get(name);
	context.env.aliases = context.env.aliases.concat([{kind: "set", name}]);
});

/** The sets of nodes of the picture as a table of names (Lookup: a name that it does not have is Unknown node set). */
export function nodeSets(context: DrawingContext): NameTable<readonly NameText[]> {
	return new NameTable("node set", context.sets);
}

/**
 * AddAliases(r, aliases): the aliases stand for the node r from now on: an alias is a name of the node as it is now, the
 * record itself, which a matrix moves with its cell (\pgfnodealias copies the macros of the node and gives the names to
 * the callback of the matrix, pgfmoduleshapes.code.tex 377-388), and a set has the name of the node, once, after those
 * of the nodes put in it before.
 */
/** @spec AddAliases */
function addAliases(context: DrawingContext, r: NodeRef, aliases: Env["aliases"]): void {
	aliases.forEach(function (a) {
		switch (a.kind) {
			case "alias":
				context.nodes.set(a.name, r.node);
				break;
			case "set": {
				const names = nodeSets(context).get(a.name);
				context.sets = new Map(context.sets).set(a.name, names.includes(r.name) ? names : [...names, r.name]);
				break;
			}
			default:
				throw unknownKind(a.kind);
		}
	});
}

/**
 * LateOptions(n, keys): the options of a node made before (\tikz@late@options, tikz.code.tex 4430-4458): a node that is
 * not made, named by the name n (node also), by the keys (name=…) or by the border of the node before
 * (\iftikz@shapeborder), with every node and the keys; its aliases name that node, it is the last node, and what comes
 * after it (label, append after command) continues the path, in a path only (outside a path, TikZ draws it nowhere).
 */
/** @spec LateOptions */
export function lateOptions(context: DrawingContext, n: AST.Name | undefined, keys: List<AST.Options>): void {
	/** @branch LateOptions[run] */
	var name: NameText | undefined,
		aliases: Env["aliases"] = [],
		after: After | undefined;
	var border = context.pathEnv.border;
	context.groupWithOptionList(function () {
		var env = context.env;
		env.name = border?.name;
		env.aliases = [];
		env.after = [];
		env.transforms = [];
		Keys.styledOptions(context, [Keys.styleTry("every node")]);
		if (n !== undefined) {
			/** @branch LateOptions[if n ≠ ⊥] */
			setName(context, Read.name(context, n));
		}
		// (\tikzset{every node/.try,#1}, tikz.code.tex 4449: under /tikz/, also in the code of a key of another path)
		keys.foreach(function (o) {
			Keys.keys(context, o.keys);
		});
		// (the begin hook of the libraries, after the keys: tikz.code.tex 4453)
		nodeBegin(context);
		name = env.name;
		aliases = env.aliases;
		after = collectAfter(context);
	});
	if (name === undefined || name === "") {
		/** @branch LateOptions[if name = ⊥ or name = ""] */
		throw error("Late options must reference some existing node");
	}
	// (the node of the name, with the prefix that SetName gave it; the border is the node found before)
	var ref =
		border !== undefined && border.name === name
			? /** @branch LateOptions[if b ≠ ⊥ and name = b.name] */ border
			: /** @branch LateOptions[else of if b ≠ ⊥ and name = b.name] */ findNodeAsWritten(context, name);
	addAliases(context, ref, aliases);
	context.last = ref;
	if (context.inPath()) {
		/** @branch LateOptions[if InPath()] */
		var made = name,
			collected = after!;
		context.readIntoHost(function () {
			afterPlacement(context, made, collected);
		});
	}
}

Keys.define("/tikz/late options", function (context, v) {
	withReadValue(context, v, function (keys) {
		lateOptions(context, undefined, List.empty.prepend(new AST.Options(keys)));
	});
});

// (node also [o] (n): late options={name=n, o}, tikz.code.tex 4270-4277)
augment(AST.Path.NodeAlso, {
	/** @spec Path⟦AST.Path.NodeAlso(opts, name)⟧ */
	evaluate: function (context) {
		/** @branch Path⟦AST.Path.NodeAlso(opts, name)⟧[run] */
		withReadValue(context, this.name, (name) => lateOptions(context, name, this.opts));
	}
});

// the angles of the label positions, those of the words of position (a position that is not one is an expression)
const labelAngles = new Map<string, Degrees>(POSITION_WORDS.map((w) => [w, positionAngle(w)]));

/**
 * LabelAngle(x): a number is itself (the number of an expression: AnchorOf), a name the angle of its direction word
 * (ReadAngle); another name is the value of the function without arguments of that name, else a value that is not
 * right (TikZ gives the name to pgfmath as an angle, and stops when it is no function).
 */
export function labelAngle(context: DrawingContext, x: Anchor): number {
	switch (x.kind) {
		case "angle":
			return x.angle;
		case "named":
			var a = labelAngles.get(x.name);
			if (a !== undefined) {
				return readAngle(context, a);
			}
			if (x.orAngle !== undefined) {
				return x.orAngle();
			}
			throw notRight(undefined, x.name);
		default:
			throw unknownKind(x);
	}
}

/**
 * The kinds of the nodes that a label and a pin add (LabelNode): the style, the keys after the options of the node, the
 * key before the node, the keys after it, and whether an empty position is no position (tikz.code.tex 736-754,
 * 828-905). After a label, the main node is the last node again (\tikz@save@last@fig@name, 868, 874); after a pin,
 * the pin node stays the last node, and an edge from the main node to the pin node comes after the pin node. An empty
 * text before the colon of a label is its label position (\tikz@parse@label@nonactive, 879-891); that of a pin is
 * the position itself (\tikz@parse@pin@nonactive, 727-735, has no such case).
 */
const labelKinds = {
	label: {
		every: "every label" as const,
		post: labelPost,
		emptyIsDefault: true,
		// (\let\tikz@save@last@fig@name=\tikz@last@fig@name, and back after the label node: tikz.code.tex 868, 874)
		save: saveLast,
		restore: restoreLast
	},
	pin: {
		every: "every pin" as const,
		post: pinPost,
		emptyIsDefault: false,
		// (\let\tikz@save@last@node=\tikzlastnode, tikz.code.tex 741: the main node, for the edge of the pin)
		save: function (c: DrawingContext, s: LabelSaved) {
			s.main = lastNode(c);
		},
		restore: function () {
			return;
		}
	}
};

/**
 * What the save of a label or a pin keeps (s of LabelNode): the last node, which a label restores, or the name of the
 * main node, for the edge of a pin.
 */
interface LabelSaved extends LastSaved {
	main: NameText | undefined;
}

/** The last node kept by a node that comes after another and does not become the last node (SaveLast). */
interface LastSaved {
	last: NodeRef | undefined;
}

/**
 * SaveLast(s) and RestoreLast(s): the last node kept in s, and made the last node again after a node that comes after
 * it: a label (\tikz@save@last@fig@name, tikz.code.tex 868, 874) and a delimiter (tikzlibrarymatrix.code.tex 128, 135).
 */
function saveLast(c: DrawingContext, s: LastSaved): void {
	s.last = c.last;
}
function restoreLast(c: DrawingContext, s: LastSaved): void {
	c.last = s.last;
}

/**
 * LabelNode(v, kind): an append after command (AfterNative) that runs, as a local path (LocalPath), the elements
 * [current point is local=true, save] node[angle, anchor, every, opts, post] {text} [restore], where save, angle,
 * anchor, post and restore are procedures of TikZJax (one list, as the node[…] of TikZ):
 * - anchor sets the anchor not decided yet (Auto, which LabelPlace decides) and turns auto off, as TikZ's
 *   anchor=@auto (\tikz@auto@text) does; anchor=@auto written by the user is not right (@ is outside the names);
 * - save keeps the last node, which restore makes the last node again after a label (\tikz@save@last@fig@name,
 *   tikz.code.tex 868, 874); a pin keeps the main node (\tikzlastnode) for its edge (\tikz@save@last@node);
 * - angle sets the position of the label; without one, it has none: the label position or the pin position of the
 *   node, as \tikz@label@default@pos.
 * l is the value v read (WithReadValue): the path of the label is made of its parts, as \tikz@parse@label@nonactive
 * splits the value of the key.
 */
/** @spec LabelNode */
function labelNode(context: DrawingContext, l: AST.LabelValue, kind: keyof typeof labelKinds): void {
	/** @branch LabelNode[run] */
	var k = labelKinds[kind];
	// (an empty position is decided by its written form: TikZ compares it without expanding it, tikz.code.tex 879-891)
	var p = l.pos.isSome() ? l.pos.get : undefined;
	var pos =
		p !== undefined && p.emptyPlace() && k.emptyIsDefault
			? /** @branch LabelNode[if v.pos = AST.Name([]) and empty = 既定] */ undefined
			: /** @branch LabelNode[else of if v.pos = AST.Name([]) and empty = 既定] */ p;
	var saved: LabelSaved = {last: undefined, main: undefined};
	var save = nativeKeys(kind + " save", function (c) {
		k.save(c, saved);
	});
	var restore = nativeKeys(kind + " restore", function (c) {
		k.restore(c, saved);
	});
	// (the position as its AST, read where the label is placed: LabelPlace)
	var angle = nativeKeys(kind + " angle", function (c) {
		c.env.labelAngle = pos;
	});
	var items: AST.NodeItemType[] = [
		optionsItem(
			angle,
			nativeKeys(kind + " anchor", function (c) {
				c.env.anchor = AUTO_ANCHOR;
				c.env.autoOn = false;
			}),
			AST.keyList(AST.keyItem(k.every)),
			...l.opts
				.map(function (o) {
					return [o.keys];
				})
				.getOrElse([]),
			nativeKeys(kind + " post", function (c) {
				k.post(c, saved);
			})
		)
	];
	var body = List.fromArray<AST.PathElemType>([
		new AST.Path.Options(optionsItem(Code.keys("current point is local=true"), save)),
		new AST.Path.Node(new AST.NodeSpec(List.fromArray(items), new AST.ParsedPart(l.text))),
		new AST.Path.Options(optionsItem(restore))
	]);
	// (a local path of TikZJax, no level of the evaluation: the label node is one, NodeAt)
	afterNative(context, kind, (c) => localPath(c, body));
}

/** The key list of one item, the procedure f of TikZJax (Keys.native), also put by a graph in the options it writes. */
export function nativeKeys(name: string, f: (context: DrawingContext) => void): AST.KeyList {
	return new AST.KeyList(List.fromArray<Option<AST.KeyItemType>>([new Option.Some(Keys.native(name, f))]));
}

/** The name of the last node (Λ.lastNodeName, \tikzlastnode): a label and a pin come after their node. */
function lastNode(context: DrawingContext): NameText {
	return context.env.lastNodeName ?? NameText.constant("");
}

/** @spec Key label */
Keys.define("/tikz/label", function (context, v) {
	/** @branch Key label[run] */
	withReadValue(context, v, (l) => labelNode(context, l, "label"));
});
/** @spec Key pin */
Keys.define("/tikz/pin", function (context, v) {
	/** @branch Key pin[run] */
	withReadValue(context, v, (l) => labelNode(context, l, "pin"));
});

/**
 * LabelPost(): the position of a label node, from the main node \tikzlastnode (LabelPlace with the label distance:
 * tikz@label@post, tikz.code.tex 768-818, reads \tikzlastnode, which a pin before the label does not change).
 */
/** @spec LabelPost */
function labelPost(context: DrawingContext): void {
	/** @branch LabelPost[run] */
	var env = context.env;
	labelPlace(context, lastNode(context), env.labelAngle ?? env.labelPosition, env.labelDistance);
}

/**
 * PinPost(s): the position of a pin node (LabelPlace with the pin distance and the pin position), and its edge from the
 * main node s.main, after the pin node, with the pin edge of the pin node (tikz.code.tex 665-670, 744-753; TikZ reads
 * the pin edge of the pin made last, a global: section 38, issue-nested-pin-edge).
 */
/** @spec PinPost */
function pinPost(context: DrawingContext, s: LabelSaved): void {
	/** @branch PinPost[run] */
	var env = context.env;
	labelPlace(context, lastNode(context), env.labelAngle ?? env.pinPosition, env.pinDistance);
	// (the edge, after the pin node: append after command of the pin node, tikz.code.tex 744-753; the keys of pin edge
	// that the key keeps, tikz@pre@pin@edge, 666-669, 718)
	var main = s.main ?? NameText.constant(""),
		e = env.pinEdge;
	afterNative(context, "pin edge", function (c) {
		pinEdge(c, main, e);
	});
}

/**
 * The procedure f of TikZJax after the object being made (append after command with ⟪[Native(f)]⟫): a pin edge, a
 * join of a chain.
 */
export function afterNative(context: DrawingContext, name: string, f: (context: DrawingContext) => void): void {
	context.env.after = context.env.after.concat([
		new AST.PathValue(List.fromArray<AST.PathElemType>([new AST.Path.Options(optionsItem(nativeKeys(name, f)))]))
	]);
}

/**
 * PinEdge(m, e): the edge of a pin, after the pin node, from the main node m to the pin node (\tikzlastnode, which a pin
 * of the pin node does not change, as it changes Γ.last): TikZ's (\tikz@save@last@node) edge[every pin edge, …]
 * (\tikzlastnode), tikz.code.tex 748-750.
 */
/** @spec PinEdge */
function pinEdge(context: DrawingContext, m: NameText, e: KeyArg<AST.KeyList>): void {
	/** @branch PinEdge[run] */
	edgeBetween(context, nodeCoordAST(m), lastNode(context), [
		Code.keys("every pin edge"),
		Keys.kept("pin edge keys", e)
	]);
}

/**
 * EdgeBetween(m, n, opts): ⟪(⟨m⟩) edge[⟨opts⟩] (⟨n⟩)⟫ made directly, read as elements of the path being read: an edge from
 * the node of the coordinate m to the node of the name n, with the options opts (the style of the edge and the keys of
 * the user). The edge of a pin (PinEdge) and the join of a chain (JoinEdge).
 */
/** @spec EdgeBetween */
export function edgeBetween(context: DrawingContext, m: AST.NodeCoord, n: NameText, opts: AST.KeyList[]): void {
	/** @branch EdgeBetween[run] */
	var at = function (x: AST.NodeCoord): AST.CoordExpr {
		return new AST.CoordExpr("", new AST.Coord(Option.empty, x));
	};
	pathElements(
		context,
		List.fromArray<AST.PathElemType>([
			new AST.Path.Move(at(m)),
			new AST.Path.Edge(
				new AST.ToSpec(
					List.fromArray([optionsItem(...opts)]),
					List.empty,
					new AST.Target(new AST.ToTargetSpec(new Option.Some(at(nodeCoordAST(n))), Option.empty))
				)
			)
		])
	);
}

/**
 * LabelPlace(main, pos) (tikz@label@post of tikz.code.tex): the position is the label position of the label node
 * when it is not given; a direction word is its angle; center is the center; otherwise it is an anchor of the main
 * node (a name, or an angle: a point of the border). The label is placed at the distance from that point, in the
 * direction from the center of the node to it. The anchor of the label is decided only when it is still Auto (the
 * label sets it, as TikZ's anchor=@auto, and the keys after it may change it: \ifx\tikz@anchor\tikz@auto@text of
 * tikz.code.tex 917).
 */
/** @spec LabelPlace */
function labelPlace(
	context: DrawingContext,
	main: NameText,
	place: KeyArg<AST.Expr | AST.Name>,
	distance: KeyArg<AST.Expr>
): void {
	/** @branch LabelPlace[run] */
	var env = context.env;
	// (a written position or a whole macro is expanded and read here, as TikZ expands it: \edef\tikz@label@angle and
	// \pgfkeys@spdef, tikz.code.tex 771-772; AnchorOf gives the name of a name, or the number of an expression)
	var anchor = withReadValue(context, place, (pos) => anchorOf(context, pos));
	// (the name of a position that is a name: a direction word, center, the name of an anchor; none for an expression)
	var w =
		anchor.kind === "named"
			? /** @branch LabelPlace[if pos が名前] */ anchor.name
			: /** @branch LabelPlace[else of if pos が名前] */ undefined;
	// (the main node may be gone since it was made: local bounding box of its name in the options of the label, with
	// nothing counted; section 38, issue-empty-box)
	var m = findNodeAsWritten(context, main).node;
	var C = nodeAnchor(context, m, Anchor.named("center"));
	var dist = Read.length(context, distance);
	if (w !== "center" && env.absolute) {
		/** @branch LabelPlace[if w ≠ "center" and Λ.absolute] */
		// (absolute: the angle is that of the canvas: the point of the border of the node in that direction, without
		// the transformations, and the anchor of the direction: tikz.code.tex 779-786)
		var theta = labelAngle(context, anchor);
		env.T = Geometry.identity;
		env.atCanvas = border(context, m, Geometry.add(C, Geometry.dir(theta)));
		Transforms.transform(context, function () {
			return Geometry.shift(Geometry.polar(theta, dist));
		});
		if (env.anchor === AUTO_ANCHOR) {
			/** @branch LabelPlace[if Λ.anchor = Auto] */
			env.anchor = nameAST(angleAnchor(theta));
		}
		return;
	}
	if (w === "center") {
		/** @branch LabelPlace[if w = "center"] */
		env.atCanvas = C;
		if (env.anchor === AUTO_ANCHOR) {
			/** @branch LabelPlace[if Λ.anchor = Auto #2] */
			env.anchor = nameAST("center");
		}
		return;
	}
	// (a direction word is its angle, another position its anchor: a name of the shape or an angle)
	var word = w === undefined ? undefined : labelAngles.get(w);
	var a = word !== undefined ? Anchor.angle(readAngle(context, word)) : anchor;
	var P = nodeAnchor(context, m, a);
	// (the label is at the point, and the distance is a collected transformation, which runs after the
	// transformations of the options of the label: \tikz@addtransform{\pgftransformshift{…}}, tikz.code.tex 785-807)
	env.atCanvas = P;
	// (the point is the centre when it is so as dimensions: \ifdim, tikz.code.tex 795-796)
	if (Geometry.equals(P, C)) {
		/** @branch LabelPlace[if Sp(P) = Sp(C)] */
		// (the shift by the angle as it is, \pgfpointpolar; the anchor by its integer part, AngleAnchor: tikz.code.tex
		// 800-802)
		var angle = labelAngle(context, a);
		var d = Geometry.polar(angle, dist);
		Transforms.transform(context, function () {
			return Geometry.shift(d);
		});
		if (env.anchor === AUTO_ANCHOR) {
			/** @branch LabelPlace[if Λ.anchor = Auto #3] */
			env.anchor = nameAST(angleAnchor(angle));
		}
	} else {
		/** @branch LabelPlace[else of if Sp(P) = Sp(C)] */
		var u = Geometry.unit(Geometry.sub(P, C));
		var shift = Geometry.mul(dist, u);
		Transforms.transform(context, function () {
			return Geometry.shift(shift);
		});
		if (env.anchor === AUTO_ANCHOR) {
			/** @branch LabelPlace[if Λ.anchor = Auto #4] */
			// (the direction turned before the anchor of auto: tikz.code.tex 809-816)
			env.anchor = nameAST(anchorToward({x: u.y, y: -u.x}));
		}
	}
}

/**
 * AngleAnchor(θ): the anchor of the direction θ, by its integer part (\pgfmathsetcount, tikz.code.tex 919) taken
 * modulo 360 (TikZ adds or subtracts 360 only once, 920-925: section 38 issue-label-angle-turns).
 */
export function angleAnchor(theta: number): CompassName {
	var t = ((Math.trunc(theta) % 360) + 360) % 360;
	// (the points of the compass anticlockwise from west, each up to its end; west again from 357 on)
	var i = ANGLE_ANCHOR_ENDS.findIndex((e) => t < e);
	return compassAround("west", -1)[i < 0 ? 0 : i]!.name;
}

/** The ends of the angles of the anchors of AngleAnchor, of west, south west, …, north west in turn. */
const ANGLE_ANCHOR_ENDS = [4, 87, 94, 177, 184, 267, 274, 357];

/** Read a point used to size a shape in the enclosing coordinates, including when its frame is already placed. */
/** @spec ShapeSizePoint */
function shapeSizePoint(context: DrawingContext, coord: AST.CoordExprType | AST.CoordType): Point {
	/** @branch ShapeSizePoint[run] */
	const T = context.pathEnv.shapePoint ?? context.env.T;
	return context.env.bind({T}, () => Geometry.apply(T, scanPoint(context, coord, context.pathEnv.S)));
}

/** @spec Key circle through */
Keys.define("/tikz/circle through", function (context, v) {
	/** @branch Key circle through[run] */
	var q = withReadValue(context, v, function (through) {
		// (in the list, as \pgfkeysalso: tikzlibrarythrough.code.tex 15)
		Keys.applyKeyList(context, Code.keys("shape=circle, inner sep=0pt, outer sep=0pt"));
		return shapeSizePoint(context, through);
	});
	context.env.afterPlace = context.env.afterPlace.concat([
		function (pt) {
			// (minimum size/.expanded=\pgfmathresult of 2*veclen, a number of pt written by TeXNum, as pgfmath writes
			// \pgfmathresult: ⟪⟨d⟩⟫, tikzlibrarythrough.code.tex 20-34)
			Keys.applyKey(context, "/pgf/minimum size", Made.number(2 * Geometry.len(Geometry.sub(q, pt)), "", "texnum"));
		}
	]);
});

/** @spec Key fit */
Keys.define("/tikz/fit", function (context, v) {
	/** @branch Key fit[run] */
	var env = context.env;
	var ps: Point[] = [];
	// (the points turned back by the angle of rotate fit in the local coordinates, the identity for the angle 0:
	// tikzlibraryfit.code.tex 97-116)
	var invT = Geometry.inverse(env.T);
	var theta = readAngle(context, env.fitRotate);
	var R = Geometry.composeAll(env.T, Geometry.rotate(-theta), invT);
	withReadValue(context, v, (fit) =>
		fit.items.foreach(function (c) {
			var p = shapeSizePoint(context, c);
			var b = context.pathEnv.border;
			if (b !== undefined) {
				/** @branch Key fit[if Ρ.border ≠ ⊥] */
				for (const q of sideAnchors(context, b.node)) ps.push(Geometry.apply(R, q));
			} else {
				/** @branch Key fit[else of if Ρ.border ≠ ⊥] */
				ps.push(Geometry.apply(R, p));
			}
		})
	);
	if (ps.length === 0) {
		/** @branch Key fit[if ps = []] */
		// (no coordinate: nothing; TikZ stops with Dimension too large, section 38 issue-fit-empty)
		return;
	}
	var box = Geometry.extend(undefined, ps[0]);
	for (var i = 1; i < ps.length; i++) {
		box = Geometry.extend(box, ps[i]);
	}
	var W = box.x1 - box.x0,
		H = box.y1 - box.y0;
	// (TikZ converts the center back to local coordinates, turned to the direction of the box, and sets \tikz@node@at:
	// tikzlibraryfit.code.tex 35-67; the node is turned by the rotate that rotate fit adds)
	const center = {x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2};
	scanAt(context, AST.pointCoord(Geometry.apply(Geometry.rotate(theta), Geometry.apply(invT, center))));
	// (the keys are used in the current list, before every fit: tikzlibraryfit.code.tex 67-76)
	Keys.applyKeyList(context, Code.keys("/tikz/anchor=center, /tikz/text badly centered"));
	Keys.applyKey(context, "/tikz/text width", Made.number(W, "pt", "texnum"));
	Keys.applyKeyList(context, Code.keys("/tikz/transform shape=false"));
	applyTextHeight(context, Made.textExtent(H / 2, 0.5, "d"));
	applyTextDepth(context, Made.textExtent(H, 1, "h"));
	Keys.applyKeyList(context, Code.keys("every fit/.try"));
});

// (rotate fit/.code: the angle read once, \pgfmathsetmacro, which fit reads, and the key rotate given the angle read,
// \pgfkeysalso{/tikz/rotate=\tikz@lib@fit@rotate}: tikzlibraryfit.code.tex 14-17; both read it in the unit of the trig
// format, \pgftransformrotate and sin of pgfmath: pgfcoretransformations.code.tex 412-418,
// pgfmathfunctions.trigonometric.code.tex 88-97)
Keys.define("/tikz/rotate fit", function (context, v) {
	var a = readAngle(context, v);
	context.env.fitRotate = Degrees.of(a);
	Keys.applyKey(context, "/tikz/rotate", Made.angle(a));
});

// ======== 33. matrices

// (the key matrix makes the node a matrix, or not with false: its content is the rows of a matrix; Node.
// \tikzoption{matrix}[true] of tikz.code.tex, reset for each node in \tikz@normal@fig and read after every shape node)
Keys.define("/tikz/matrix", function (c, v) {
	c.env.isMatrix = Read.bool(c, v);
});

// (matrix of nodes: a matrix whose cells are nodes, anchored at their base lines, tikzlibrarymatrix.code.tex 15-22; the
// codes of the cells that make the nodes are MakeCell, which reads a cell by <cell-of-nodes> under Λ.cellNodes; the
// code at the beginning of the matrix switches the active characters of TeX, which TikZJax does not have)
Keys.define("/tikz/matrix of nodes", function (c) {
	Keys.applyKey(c, "/tikz/matrix", NOVALUE);
	Keys.applyKey(c, "/tikz/cells", keyText(constantSpan("anchor=base")));
	c.env.cellNodes = true;
});

// (\tikzoption{nodes in empty cells}[true], tikzlibrarymatrix.code.tex 68-70)
Keys.define("/tikz/nodes in empty cells", function (c, v) {
	c.env.nodesInEmptyCells = Read.bool(c, v);
});

/**
 * The delimiters of a node, by their sides (tikzlibrarymatrix.code.tex 86-124): the keys of the delimiter node before
 * its place (with its anchor), the anchor of the last node where it is, its styles, the rotation after them (rotate=-90
 * of above and below: an angle of TikZJax, in degrees in any trig format, Made.angle; 0 for left and right, which TikZ
 * does not rotate), the two anchors of the last node whose distance along the axis is the height of the delimiter, and
 * the place of the delimiter in \left…\right (0: after \left, 1: after \right).
 */
const delimiterSides = {
	left: {
		keys: "outer sep=0pt, inner sep=0pt, draw=none, fill=none, anchor=south east",
		at: "south west",
		styles: "every delimiter, every left delimiter",
		turn: 0,
		from: "south",
		to: "north",
		axis: "y",
		slot: 0
	},
	right: {
		keys: "outer sep=0pt, inner sep=0pt, draw=none, fill=none, anchor=south west",
		at: "south east",
		styles: "every delimiter, every right delimiter",
		turn: 0,
		from: "south",
		to: "north",
		axis: "y",
		slot: 1
	},
	above: {
		keys: "outer sep=0pt, inner sep=0pt, draw=none, fill=none, anchor=south east",
		at: "north west",
		styles: "every delimiter, every above delimiter",
		turn: -90,
		from: "west",
		to: "east",
		axis: "x",
		slot: 0
	},
	below: {
		keys: "outer sep=0pt, inner sep=0pt, draw=none, fill=none, anchor=south west",
		at: "south west",
		styles: "every delimiter, every below delimiter",
		turn: -90,
		from: "west",
		to: "east",
		axis: "x",
		slot: 1
	}
} as const;

/**
 * Delimiter(d, side): an append after command (AfterNative) that runs, in a scope of the path (PathScope), the save of
 * the last node, DelimiterNode(d, side) and the restore: the delimiter after the node, as a label (LabelNode;
 * \tikz@delimiter, tikzlibrarymatrix.code.tex 126-136, keeps \tikz@last@fig@name in \pgfextra before and after the
 * node). The node is made by a procedure, as its text is made where it is read (DelimiterNode).
 */
/** @spec Delimiter */
function delimiter(context: DrawingContext, d: AST.Tokens, side: keyof typeof delimiterSides): void {
	/** @branch Delimiter[run] */
	var saved: LastSaved = {last: undefined};
	// (a scope of the path that TikZJax makes, no level of the evaluation: the delimiter node is one, NodeAt)
	afterNative(context, side + " delimiter", function (c) {
		pathScope(c, function () {
			saveLast(c, saved);
			delimiterNode(c, d, delimiterSides[side]);
			restoreLast(c, saved);
		});
	});
}

/**
 * DelimiterNode(d, k): the node of the delimiter d at the last node (\tikzlastnode): its text is the math of the
 * delimiter by \left and \right around a strut as high as the distance between the two anchors of the last node,
 * measured in the picture where the text is read, as TikZ measures it in the text typeset with the transformation reset
 * (\pgfinterruptpicture, tikz.code.tex 3874). The codes that the styles give are outside the text, as in TikZ.
 * TikZJax makes the text, which has no data-latex (section 39, policy-data-latex).
 */
/** @spec DelimiterNode */
function delimiterNode(
	context: DrawingContext,
	d: AST.Tokens,
	k: (typeof delimiterSides)[keyof typeof delimiterSides]
): void {
	/** @branch DelimiterNode[run] */
	var main = findNodeAsWritten(context, lastNode(context)).node;
	node(
		context,
		[
			optionsItem(
				Code.keys(k.keys),
				// (at=(\tikz@last@fig@name.#2): the point of the anchor of the last node, as a node coordinate is)
				nativeKeys("delimiter at", function (c) {
					c.env.atCanvas = nodeAnchor(c, main, Anchor.named(k.at));
				}),
				Code.keys(k.styles),
				AST.keyList(Keys.madeItem("rotate", Made.angle(k.turn)))
			)
		],
		madeContent({text: () => textPart(context, nodeText(context, delimiterMath(context, d, k, main), "none"))}),
		undefined
	);
}

/**
 * DelimiterMath(d, k, N): the text of the node of the delimiter d, made where it is read: the math of the delimiter by
 * \left and \right around a strut as high as the distance between the two anchors of the node N along the axis.
 */
/** @spec DelimiterMath */
function delimiterMath(
	context: DrawingContext,
	d: AST.Tokens,
	k: (typeof delimiterSides)[keyof typeof delimiterSides],
	main: NodeRecord
): AST.SourceSpan {
	/** @branch DelimiterMath[run] */
	var a = nodeAnchor(context, main, Anchor.named(k.from)),
		b = nodeAnchor(context, main, Anchor.named(k.to));
	// (a strut of the height centered on the axis, as \vcenter{\hrule height .5H depth .5H width0pt}: a box, so that TeX
	// does not start a paragraph in \vcenter)
	var strut = "\\vcenter{\\hbox{\\rule{0pt}{" + TikzUtil.num(b[k.axis] - a[k.axis]) + "pt}}}";
	// (the delimiter as written after \left or after \right, the other one empty: #6 and #7 of \tikz@delimiter; a text
	// that TikZJax made of the delimiter as written, read where the delimiter was written)
	var math =
		k.slot === 0
			? TikzUtil.joinTeX<string>(TikzUtil.joinTeX<string>("$\\left", d.writtenText()), strut + "\\right.$")
			: TikzUtil.joinTeX<string>(TikzUtil.joinTeX<string>("$\\left." + strut + "\\right", d.writtenText()), "$");
	return d.span.withText(math);
}

// (the keys of the delimiters: Delimiter with the value as written, the code that \left and \right read)
Keys.define("/tikz/left delimiter", function (c, v) {
	withReadValue(c, v, (d) => delimiter(c, d, "left"));
});
Keys.define("/tikz/right delimiter", function (c, v) {
	withReadValue(c, v, (d) => delimiter(c, d, "right"));
});
Keys.define("/tikz/above delimiter", function (c, v) {
	withReadValue(c, v, (d) => delimiter(c, d, "above"));
});
Keys.define("/tikz/below delimiter", function (c, v) {
	withReadValue(c, v, (d) => delimiter(c, d, "below"));
});

/**
 * MatrixBox(rows): the box of a matrix: each cell made with the transformation reset, the columns and the rows from
 * the ranges of the cells and their spacings (pgfmodulematrix.code.tex), and the cells at their origins.
 */
/** @spec MatrixBox */
function matrixBox(context: DrawingContext, rows: List<AST.MatrixRow>): NodeBody {
	/** @branch MatrixBox[run] */
	var env = context.env;
	if (env.matrixName !== undefined) {
		/** @branch MatrixBox[if Λ.matrixName ≠ ⊥] */
		throw error("a matrix cannot be in a matrix");
	}
	// (the name of the matrix, which MakeNode decided before its content: \let\tikzmatrixname=\tikz@fig@name,
	// tikz.code.tex 3999; the names of the nodes of its cells are made from it)
	env.matrixName = env.name;
	var rowArray = rows.toArray();
	var R = rowArray.length;
	var columns: {len: number; fixed: boolean; firstRow: number}[] = [];
	var gaps: Spacing[] = [];
	var cells: {aside: AsideBox; group: Shape.Group; r: number; c: number}[] = [];
	var C = 0;
	context.group(function () {
		// The matrix uses its drawing options before the first cell (tikz.code.tex 3988).
		useOptions(context, []);
		for (var r = 0; r < R; r++) {
			var cellArray = rowArray[r].cells.toArray();
			C = Math.max(C, cellArray.length);
			for (var c = 0; c < cellArray.length; c++) {
				var cell = cellArray[c];
				var next = cellArray[c + 1];
				const rowsep = rowArray[r].rowsep;
				var readGap: (() => Spacing) | undefined;
				if (next !== undefined) {
					/** @branch MatrixBox[if c < セルの数] */
					readGap =
						columns[c + 1] === undefined
							? /** @branch MatrixBox[if c + 1 ∉ columns] */ () =>
									matrixSpacing(context, context.env.columnSep, next.colsep)
							: /** @branch MatrixBox[else of if c + 1 ∉ columns] */ undefined;
				} else if (r < R - 1) {
					/** @branch MatrixBox[if r < R] */
					readGap = () => matrixSpacing(context, context.env.rowSep, rowsep);
				} else {
					/** @branch MatrixBox[else of if r < R] */
					readGap = rowsep.isSome()
						? /** @branch MatrixBox[if d ≠ ⊥] */ () => matrixSpacing(context, rowsep.get)
						: /** @branch MatrixBox[else of if d ≠ ⊥] */ undefined;
				}
				var rr = r + 1,
					cc = c + 1;
				// (a cell counts its paths, also in a matrix with overlay: pgfmodulematrix.code.tex 352-355; the nodes that it
				// names are those of \pgf@nodecallback, 340, 493-500: Aside)
				const aside = context.aside();
				var made = context.group(() =>
					context.childSequence(() =>
						canvasScope(context, () =>
							aside.run(function () {
								var e = context.env;
								e.T = Geometry.identity;
								// (the nodes of a cell are placed in the cell, not given to a layout around the matrix: section 38,
								// issue-graph-layout)
								e.layout = undefined;
								// (the transformations of a cell apply at once, though the options of its node collect them:
								// \let\tikz@transform=\relax, tikz.code.tex 4007)
								e.transforms = undefined;
								// (the cells are in the interrupted path of the matrix, \pgfinterruptpath, tikz.code.tex 3985-4058; their
								// styles are set with \tikzset, 3940-3965)
								return context.newpath(() => makeCell(context, cell, rr, cc, readGap));
							})
						)
					)
				);
				cells.push({aside, group: made.group, r, c});
				const gap = made.value;
				if (gap !== undefined) {
					if (next !== undefined) columns[c + 1] = {...gap, firstRow: r};
					else gaps[r] = gap;
				}
			}
		}
	});
	var L: number[] = [],
		Rc: number[] = [],
		H: number[] = [],
		D: number[] = [];
	for (var i = 0; i < C; i++) {
		L[i] = -Infinity;
		Rc[i] = -Infinity;
	}
	for (var j = 0; j < R; j++) {
		H[j] = 0;
		D[j] = 0;
	}
	for (var k = 0; k < cells.length; k++) {
		var x = cells[k];
		var box = x.aside.box;
		var left = columns[x.c],
			right = columns[x.c + 1];
		// (the greatest as dimensions: \ifdim, pgfmodulematrix.code.tex 441-446, 462-467)
		L[x.c] = TikzUtil.maxDimension(
			L[x.c],
			(left?.len ?? 0) -
				(left?.fixed
					? /** @branch MatrixBox[if left.fixed] */ 0
					: /** @branch MatrixBox[else of if left.fixed] */ box.x0)
		);
		Rc[x.c] = TikzUtil.maxDimension(
			Rc[x.c],
			right?.fixed && x.r >= right.firstRow
				? /** @branch MatrixBox[if right.fixed and r ≥ right.firstRow] */ 0
				: /** @branch MatrixBox[else of if right.fixed and r ≥ right.firstRow] */ box.x1
		);
		H[x.r] = TikzUtil.maxDimension(
			H[x.r],
			gaps[x.r - 1]?.fixed
				? /** @branch MatrixBox[if gaps[r−1].fixed] */ 0
				: /** @branch MatrixBox[else of if gaps[r−1].fixed] */ box.y1
		);
		D[x.r] = TikzUtil.maxDimension(D[x.r], -box.y0);
	}
	var X: number[] = [L[0]];
	for (var i3 = 1; i3 < C; i3++) {
		X[i3] = X[i3 - 1] + Rc[i3 - 1] + L[i3];
	}
	var Y: number[] = [];
	Y[R - 1] = 0;
	for (var j2 = R - 2; j2 >= 0; j2--) {
		Y[j2] =
			Y[j2 + 1] +
			H[j2 + 1] +
			(gaps[j2].fixed
				? /** @branch MatrixBox[if gaps[r].fixed] */ 0
				: /** @branch MatrixBox[else of if gaps[r].fixed] */ D[j2]) +
			gaps[j2].len;
	}
	var parts = cells.map((cell) => ({drawing: cell.aside, group: cell.group, origin: {x: X[cell.c], y: Y[cell.r]}}));
	var origins = new Map<NodeRecord, Point>();
	for (var part of parts) {
		for (var record of part.drawing.nodes) origins.set(record, part.origin);
	}
	return {
		boxes: {text: {w: X[C - 1] + Rc[C - 1], h: Y[0] + H[0], d: D[R - 1], lines: []}},
		origins,
		draw(sh, M, _color, partOf) {
			if (sh.parts().includes("text")) {
				// (the cells are in the box of the text part: its target)
				var text = Geometry.compose(M, Geometry.shift(sh.shapeAnchor(Anchor.named("text"))));
				openTarget(context, partOf("text"), function () {
					for (var cell of parts) {
						putAside(context, cell.drawing, Geometry.compose(text, Geometry.shift(cell.origin)));
						context.emit(cell.group);
					}
				});
			}
		}
	};
}

type Spacing = {len: number; fixed: boolean};

/**
 * MakeCell(cell, r, c, readGap): draw the cell and read its spacing before its end hook. The counters of the cell, \pgfmatrixcurrentrow and \pgfmatrixcurrentcolumn,
 * and its inner styles in order, including their drawing options (\tikz@common@matrix@code, tikz.code.tex 4026-4038).
 * In that canvas, run the cell between execute at begin cell and at end cell, or execute at empty cell for a cell with
 * nothing (\pgfmatrixbegincode, \pgfmatrixendcode and \pgfmatrixemptycode, 4020-4048; pgfmodulematrix.code.tex 339-376).
 * The code of the cell alone is read where it is in the input, so that a syntax error is told at its place.
 */
/** @spec MakeCell */
function makeCell(
	context: DrawingContext,
	cell: AST.MatrixCell,
	r: number,
	c: number,
	readGap: (() => Spacing) | undefined
): Spacing | undefined {
	/** @branch MakeCell[run] */
	var env = context.env;
	env.matrixRow = r;
	env.matrixColumn = c;
	withReadValue(context, env.cellStyleOrder, (order) =>
		order.items.foreach(function (x) {
			var n = Read.name(context, x);
			if (n !== "") {
				Keys.applyKey(context, "/tikz/matrix/inner style/" + n, NOVALUE);
			}
		})
	);
	useOptions(context, []);
	return canvasScope(context, function () {
		if (TikzUtil.trim(cell.code.writtenText()) === "") {
			/** @branch MakeCell[if Trim(t) = ""] */
			return withHooks(
				context,
				context.env.emptyCell,
				() => {
					if (env.cellNodes && env.nodesInEmptyCells) {
						/** @branch MakeCell[if Λ.cellNodes and Λ.nodesInEmptyCells] */
						cellNode(context, r, c, new AST.CellNode(List.empty, Code.tokens("")));
					}
					return readGap?.();
				},
				() => []
			);
		} else {
			/** @branch MakeCell[else of if Trim(t) = ""] */
			return withHooks(
				context,
				context.env.beginCell,
				() => {
					// (the rule chosen by the state when the cell is made: the parser reads no state)
					if (env.cellNodes) {
						/** @branch MakeCell[if Λ.cellNodes] */
						const s = Code.cellOfNodesAt(cell.code.span);
						switch (s.kind) {
							case "node":
								/** @branch MakeCell[case s: { kind: "node" }] */
								cellNode(context, r, c, s);
								break;
							case "stmts":
								/** @branch MakeCell[case s: { kind: "stmts", stmts: l }] */
								context.statements(s.stmts);
								break;
						}
					} else {
						/** @branch MakeCell[else of if Λ.cellNodes] */
						context.statements(Code.stmtsAt(cell.code.span));
					}
					return readGap?.();
				},
				() => context.env.endCell
			);
		}
	});
}

/**
 * CellNode(r, c, n): the node of the cell (r, c) of a matrix of nodes, a statement \path node: named after the matrix,
 * <matrix>-r-c, with the prefix of the names given once (the name made from the full name of the matrix, as the days
 * of a calendar), then the items of its head |…|, so that a name there replaces it (tikzlibrarymatrix.code.tex 24,
 * 31-32), and its text as written.
 */
/** @spec CellNode */
function cellNode(context: DrawingContext, r: number, c: number, n: AST.CellNode): void {
	/** @branch CellNode[run] */
	pathStatement(context, function () {
		var dash = NameText.constant("-");
		var name = NameText.join(context.env.matrixName!, dash, NameText.number(r), dash, NameText.number(c));
		node(
			context,
			[nameItem(localName(context, name)), ...n.items.toArray()],
			madeContent(writtenContent(context, n.text)),
			undefined
		);
	});
}

/**
 * MatrixAnchorPoint(sh, origins, anchor, placementAnchor) (\tikz@m@anchor and \tikz@matrix@split, tikz.code.tex 4000-4006, 4077-4080): the
 * anchor of a matrix is matrix anchor, or the anchor of the node (anchor, or that of auto); a name of a node of a cell
 * and an anchor of it, n.a, is the point of that anchor in the matrix (the matrix is placed with its text anchor
 * shifted by it). Section 38 specifies the validation of the outer style and expansion at placement.
 */
/** @spec MatrixAnchorPoint */
function matrixAnchorPoint(
	context: DrawingContext,
	sh: NodeShape,
	origins: ReadonlyMap<NodeRecord, Point> | undefined,
	anchor: AnchorValue,
	placementAnchor: Env["matrixAnchor"]
): Point {
	/** @branch MatrixAnchorPoint[run] */
	var frameAnchor = context.env.matrixAnchor;
	if (frameAnchor !== undefined && frameAnchor !== placementAnchor) {
		/** @branch MatrixAnchorPoint[if frameAnchor ≠ ⊥ and frameAnchor ≠ a] */
		withReadValue(context, frameAnchor, (m) => matrixAnchorAt(context, sh, origins, anchor, m));
	}
	var m = placementAnchor;
	return m !== undefined
		? /** @branch MatrixAnchorPoint[if a ≠ ⊥] */ withReadValue(context, m, (x) =>
				matrixAnchorAt(context, sh, origins, anchor, x)
			)
		: /** @branch MatrixAnchorPoint[else of if a ≠ ⊥] */ matrixAnchorAt(
				context,
				sh,
				origins,
				anchor,
				AST.Text.constant("")
			);
}

/**
 * MatrixAnchorAt(sh, origins, anchor, m): the anchor point for the expanded value m of matrix anchor.
 * An empty value selects the placement anchor; a node of a cell and its anchor, n.a, is the point of that anchor in the
 * matrix (\tikz@matrix@split, 4077-4080); another is an anchor of the matrix (AnchorOf).
 */
/** @spec MatrixAnchorAt */
function matrixAnchorAt(
	context: DrawingContext,
	sh: NodeShape,
	origins: ReadonlyMap<NodeRecord, Point> | undefined,
	anchor: AnchorValue,
	m: AST.Text<""> | AST.NodeCoord | AST.Expr | AST.Name
): Point {
	/** @branch MatrixAnchorAt[run] */
	switch (m.kind) {
		case "text":
			/** @branch MatrixAnchorAt[case m: AST.Text("")] */
			// (the anchor of the node: \tikz@m@anchor is \tikz@anchor, tikz.code.tex 4000)
			return sh.shapeAnchor(anchorOf(context, anchor));
		case "node":
			/** @branch MatrixAnchorAt[case m: AST.NodeCoord(n, b)] */
			// (the nodes of the cells of the matrix, by their names: the node of the name, with the origin of the cell that created it)
			var cellNodes = new NameTable("node", {
				get: function (n: string) {
					var r = context.nodes.get(n);
					if (r === undefined) {
						return undefined;
					}
					var origin = origins?.get(r);
					return origin === undefined ? undefined : {origin, record: r};
				}
			});
			var found = cellNodes.get(Read.name(context, m.name));
			var origin = found.origin,
				record = found.record;
			return Geometry.add(
				sh.shapeAnchor(Anchor.named("text")),
				Geometry.add(origin, nodeAnchor(context, record, m.anchor.isSome() ? m.anchor.get : Anchor.named("center")))
			);
		case "expr":
		case "name":
			/** @branch MatrixAnchorAt[case m: a] */
			return sh.shapeAnchor(anchorOf(context, m));
		default:
			throw unknownKind(m);
	}
}

/**
 * MatrixSpacing(first, extra): combine the first spacing list with the optional separator argument:
 * the sum of their lengths, and whether it is between origins (the last of the words between origins and between
 * borders; between borders without them: \pgf@matrix@addtolength, pgfmodulematrix.code.tex 286-310).
 */
/** @spec MatrixSpacing */
function matrixSpacing(
	context: DrawingContext,
	first: KeyArg<AST.Captured<AST.Spacing>>,
	extra: Option<AST.Captured<AST.Spacing>> = Option.empty
): {len: number; fixed: boolean} {
	/** @branch MatrixSpacing[run] */
	var len = 0,
		fixed = false;
	var lists = [first];
	extra.foreach(function (s) {
		lists.push(s);
	});
	lists.forEach(function (s) {
		// (a spacing with a macro is read here: a whole macro expanded once, a written value expanded and split; the
		// empty items are none)
		withReadValue(context, s, (w) =>
			w.items.foreach(function (o) {
				o.foreach(function (x) {
					switch (x) {
						case "between origins":
							/** @branch MatrixSpacing[case x: "between origins"] */
							fixed = true;
							break;
						case "between borders":
							/** @branch MatrixSpacing[case x: "between borders"] */
							fixed = false;
							break;
						default:
							/** @branch MatrixSpacing[case x: e] */
							len += Read.length(context, x);
					}
				});
			})
		);
	});
	return {len: len, fixed: fixed};
}

Keys.define("/tikz/row sep", function (c, v) {
	c.env.rowSep = v;
});
Keys.define("/tikz/column sep", function (c, v) {
	c.env.columnSep = v;
});
// (\def\tikz@matrix@anchor{#1}, tikz.code.tex 1462: the value, read where the matrix is placed, 4000-4006)
Keys.define("/tikz/matrix anchor", function (c, v) {
	c.env.matrixAnchor = v;
});
// (each code of the cells is added to the end of its list: tikz.code.tex 1496-1498)
Keys.define("/tikz/execute at begin cell", hookKey("beginCell"));
Keys.define("/tikz/execute at end cell", hookKey("endCell"));
Keys.define("/tikz/execute at empty cell", hookKey("emptyCell"));
// (.store in=\tikz@common@matrix@code@styleorder, tikz.code.tex 3967: read where a cell is made)
Keys.define("/tikz/matrix/inner style order", function (c, v) {
	c.env.cellStyleOrder = v;
});

/**
 * The inner styles of a cell (matrix/inner style/…, tikz.code.tex 3940-3974): every cell with the row and the column,
 * column n, every odd or even column, row n, every odd or even row, and row n column m, of the counters of the cell.
 */
function cellCounters(context: DrawingContext): {r: string; c: string} {
	return {r: TikzUtil.num(context.env.matrixRow as number), c: TikzUtil.num(context.env.matrixColumn as number)};
}
// (the value of every cell is the constant of TikZ, the counters as \the of their registers, which the style expands
// where it uses them: every cell/.try={\the\pgfmatrixcurrentrow}{\the\pgfmatrixcurrentcolumn}, tikz.code.tex 3942;
// the other styles are names of keys)
Keys.define("/tikz/matrix/inner style/every cell", function (c) {
	Keys.styledOptions(c, [Keys.styleTry("every cell", "{\\the\\pgfmatrixcurrentrow}{\\the\\pgfmatrixcurrentcolumn}")]);
});
Keys.define("/tikz/matrix/inner style/column", function (c) {
	Keys.styledOptions(c, [Keys.styleTry("column " + cellCounters(c).c)]);
});
Keys.define("/tikz/matrix/inner style/even odd column", function (c) {
	Keys.styledOptions(c, [
		Keys.styleTry(Number(cellCounters(c).c) % 2 === 1 ? "every odd column" : "every even column")
	]);
});
Keys.define("/tikz/matrix/inner style/row", function (c) {
	Keys.styledOptions(c, [Keys.styleTry("row " + cellCounters(c).r)]);
});
Keys.define("/tikz/matrix/inner style/even odd row", function (c) {
	Keys.styledOptions(c, [Keys.styleTry(Number(cellCounters(c).r) % 2 === 1 ? "every odd row" : "every even row")]);
});
Keys.define("/tikz/matrix/inner style/cell", function (c) {
	var n = cellCounters(c);
	Keys.styledOptions(c, [Keys.styleTry("row " + n.r + " column " + n.c)]);
});

// ======== 35. pics

augment(AST.Path.Pic, {
	/** @spec Path⟦x:(w'pic' p)⟧ */
	evaluate: function (context, place) {
		/** @branch Path⟦x:(w'pic' p)⟧[run] */
		// (a pic on a path is placed as a node on it: pos, sloped and the others use the segment before it)
		place(context, this);
		return place;
	},
	/** @spec Place⟦w'pic' p⟧ */
	place: function (context, timer, inherit) {
		/** @branch Place⟦w'pic' p⟧[run] */
		// (the whole pic, with its codes, is a level of the evaluation: Nested)
		context.evaluation.nested(() => pic(context, this.p, timer, inherit));
	},
	/** @spec Pass⟦w'pic' p⟧ */
	pass: function (context) {
		/** @branch Pass⟦w'pic' p⟧[run] */
		return passItems(context, this.p.items.toArray(), this.p.end);
	}
});

/**
 * StartPic(): the state of a pic before its keys (after StartPlacement): no code (the codes of the pic are their
 * initial empty texts, tikz.code.tex 4874-4877, also in a pic in the code of another, which TikZ gives the codes of
 * that pic: section 38, issue-pic-codes; the macros of pic text are kept, as TikZ sets them only at its load).
 */
/** @spec StartPic */
function startPic(context: DrawingContext): void {
	/** @branch StartPic[run] */
	// (the codes are empty, and so none: StoreKeyValue gives the value to the key, picCodeKey)
	(["setup code", "code", "background code", "foreground code"] as const).forEach(function (k) {
		Keys.storeTableValue(context, `/tikz/pics/${k}`, keyText(constantSpan("")));
	});
}

/**
 * A name that the state holds, given to the key name prefix of a pic as TikZ gives it, the text of the name after
 * .expanded (tikz.code.tex 4795-4797): the prefix of the names read now (\pgfkeysvalueof{/tikz/name prefix}, which
 * name prefix .. gives back), or the name of the pic (\tikz@fig@name, the name with the prefix and the suffix of the
 * names: PpName). A name is the key of the table of the nodes, which TikZ keeps as the text of a macro: the text of
 * the input that the user wrote for it (with the prefix and the suffix that the user gave), no computed value.
 */
function picPrefix(context: DrawingContext, of: "prefix" | "pic"): UserText {
	var env = context.env;
	var n = of === "prefix" ? Read.name(context, env.namePrefix) : env.name;
	if (n === undefined) {
		throw illegalState("the name of a pic without a name");
	}
	return UserText.of(n);
}

/**
 * Pic(p, timer, inherit): the pic p, placed as a node (timer: the segment it is on; inherit: whether Λ.pos is
 * inherited), its codes run in the order of \tikz@subpicture@handle@ (tikz.code.tex 4790-4866).
 */
/** @spec Pic */
function pic(context: DrawingContext, p: AST.PicSpec, timer: Timer | undefined, inherit: boolean = false): void {
	/** @branch Pic[run] */
	var name = NameText.constant(""),
		after: After | undefined,
		behind = false;
	var left: CallRest | undefined = undefined;
	const drawings = context.groupWithOptionList(function () {
		// (a pic starts with no drawing code of options, as a node: \let\tikz@options=\pgfutil@empty, tikz.code.tex 3798;
		// each of its codes is a box put out with the path, StartBox: 4800-4860)
		var env = context.env;
		// (and with no ways of using a path, as a node: tikz.code.tex 3803-3806)
		env.startUses();
		// (the key at shifts the origin of the pic, also in a layout: section 38, issue-graph-layout)
		startPlacement(env, inherit, scanAt);
		startPic(context);
		var items = p.items.toArray();
		var body = new AST.KeyList(List.empty);
		collectOptions(context, "pic", function () {
			// (a pic whose reading stopped at an open call after at: the rest of the pic, its items and its body after the
			// call, read where the call is used; the text after them goes to the level around when the pic is made)
			const more = placementItems(
				context,
				items,
				p.end,
				function (it) {
					it.placementItem(context);
				},
				(s) => s.end
			);
			body = more.value;
			left = more.rest;
		});
		// (in the order of \tikz@subpicture@handle@, tikz.code.tex 4790-4798: the keys of the body, under /tikz/pics/
		// (the type given by pic type comes instead of the body: \tikz@node@content, 961, 3838), so that the code of a
		// key there runs before the transformations and the names of the pic; then the transformations of the node, the
		// mode of the pic, and the prefix of the names)
		// (the TeX code of pic type in place of the body, read as a key list where it is used, else the key list of the
		// body, read when the pic was parsed: NodeContents chooses)
		const typed = nodeContents(context, undefined);
		if (typed === undefined) {
			/** @branch Pic[if NodeContents(⊥) = ⊥] */
			Keys.keys(context, body, "/tikz/pics/");
		} else {
			/** @branch Pic[else of if NodeContents(⊥) = ⊥] */
			withReadValue(context, typed, (t) => Keys.keys(context, Code.read(Code.keylistRule, t.span), "/tikz/pics/"));
		}
		var placed = nodePoint(context, timer !== undefined);
		placeTransform(context, placed);
		// (\let\tikz@picmode\tikz@mode, 4794)
		env.picMode = env.pathModes();
		// (name prefix .. gives back the prefix outside the pic, and the name of the pic, with the prefix of the names
		// outside it, is the prefix of the names of the nodes in it)
		// (.style/.expanded: the prefix read now, tikz.code.tex 4795, given to name prefix as the name that it is, ⟪⟨n⟩⟫)
		var outer = picPrefix(context, "prefix");
		Keys.setNativeCode(context, "/tikz/name prefix ..", function (c) {
			Keys.applyKey(c, "/tikz/name prefix", keyText(lexTeX(outer).span()));
		});
		if (env.name !== undefined) {
			/** @branch Pic[if Λ.name ≠ ⊥] */
			// (name prefix/.expanded=\tikz@fig@name)
			Keys.applyKey(context, "/tikz/name prefix", keyText(lexTeX(picPrefix(context, "pic")).span()));
			name = env.name;
		}
		after = collectAfter(context);
		// (the setup code is in the group of the pic, and each code of a pic is in a scope environment in the
		// interrupted path, \pgfinterruptpath\pgfscope … \scope[every pic/.try] … \endscope, in the order code,
		// foreground code, background code: tikz.code.tex 4799-4864; the path of the pic is not changed by them)
		var setup = env.picSetup;
		// (the drawing code that the options of the pic collect: each code box uses it at its start, \tikz@options of
		// tikz.code.tex 4808, 4830, 4852)
		var picOptions = env.pending;
		return context.newpath(function () {
			if (setup !== undefined) {
				/** @branch Pic[if Λ.picSetup ≠ ⊥] */
				context.statements(setup);
			}
			// (the codes are read after the setup code, which may set them: \pgfkeysgetvalue{/tikz/pics/code},
			// tikz.code.tex 4800)
			var bgCode = context.env.picBg,
				code = context.env.picCode,
				fgCode = context.env.picFg;
			// (the code is in the box that the options and the setup code choose, the foreground code in front and
			// the background code behind: tikz.code.tex 4802, 4824, 4846)
			behind = context.env.behindPath;
			const main = context.childSequence(function () {
				if (code !== undefined) {
					/** @branch Pic[if Λ.picCode ≠ ⊥] */
					picCode(context, "every pic", code, picOptions);
				}
			});
			const fg = context.childSequence(function () {
				if (fgCode !== undefined) {
					/** @branch Pic[if Λ.picFg ≠ ⊥] */
					picCode(context, "every front pic", fgCode, picOptions);
				}
			});
			const bg = context.childSequence(function () {
				if (bgCode !== undefined) {
					/** @branch Pic[if Λ.picBg ≠ ⊥] */
					picCode(context, "every behind pic", bgCode, picOptions);
				}
			});
			return {main: main.group, fg: fg.group, bg: bg.group};
		});
	});
	keepObject(context, drawings.main, behind);
	keepObject(context, drawings.fg, false);
	keepObject(context, drawings.bg, true);
	afterPlacement(context, name, after!);
	if (left !== undefined) {
		/** @branch Pic[if left ≠ ⊥] */
		giveRest(context, left);
	}
}

/**
 * PicCode(style, code): one code of a pic, in a box put out with the path (StartBox), which uses the drawing code of
 * the options of the pic (options) at its start; the codes of the scope run around it, and the code is in a scope
 * environment with the style (\scope[every pic/.try] …, tikz.code.tex 4800-4860).
 */
/** @spec PicCode */
function picCode(
	context: DrawingContext,
	style: string,
	code: PicCodeValue,
	options: ((data: PathData) => void)[]
): void {
	/** @branch PicCode[run] */
	context.group(function () {
		context.env.startBox();
		context.env.pending = options;
		useOptions(context, []);
		withHooks(
			context,
			context.env.atBeginScope,
			function () {
				scopeEnv(
					context,
					function () {
						Keys.styledOptions(context, [Keys.styleTry(style)]);
					},
					function () {
						context.statements(code);
					}
				);
			},
			function () {
				return context.env.atEndScope;
			}
		);
	});
}

// (the Tokens of the text and the key list of its options, as pin edge and text mark style: .store in=\tikzpictext and
// \tikzpictextoptions, tikz.code.tex 996-999)
Keys.define("/tikz/pic text", function (c, v) {
	c.env.picText = v;
});
Keys.define("/tikz/pic text options", function (c, v) {
	c.env.picTextOptions = v;
});
Keys.define("/tikz/pic actions", function (c) {
	// (\tikz@addmode{\tikz@picmode}, tikz.code.tex 4869: its flags, its codes after those before, and its path picture)
	c.env.addPathModes(c.env.picMode);
});
// (the code as written, <stmts-text>, read as statements where it runs; an empty code is no code, and pgfkeys takes the
// spaces off the value: \ifx\tikz@pic@code\pgfutil@empty, tikz.code.tex 4801-4802, 4824, 4846). Running the code that
// the user gave is a level of the evaluation (Nested), as a cell hook or the code of an operator; the native step that
// holds it, and the drawing codes of the built-in pics, are not.
var picCodeKey = function (name: EnvField<"picSetup" | "picCode" | "picBg" | "picFg">, P: string) {
	var field = fieldOf(name);
	return function (c: DrawingContext, v: KeyArg<AST.Text<UserText>>): void {
		c.env[field] =
			TikzUtil.trim(Read.text(c, v)) === ""
				? undefined
				: List.fromArray<AST.StmtType>([
						Keys.native(P, function (x) {
							x.evaluation.nested(() => withReadValue(x, v, (t) => runUserStatements(x, t.span)));
						})
					]);
	};
};
Keys.define("/tikz/pics/setup code", picCodeKey("picSetup", "/tikz/pics/setup code"));
Keys.define("/tikz/pics/code", picCodeKey("picCode", "/tikz/pics/code"));
Keys.define("/tikz/pics/background code", picCodeKey("picBg", "/tikz/pics/background code"));
Keys.define("/tikz/pics/foreground code", picCodeKey("picFg", "/tikz/pics/foreground code"));
