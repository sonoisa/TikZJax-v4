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
 *    tex/generic/pgf/basiclayer/pgfcorearrows.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryshadows.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.pathreplacing.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.markings.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.markings.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarysnakes.code.tex
 *    tex/generic/pgf/modules/pgfmoduledecorations.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Mark Wibrow
 *    (tikzlibrarydecorations.code.tex, pgfmoduledecorations.code.tex),
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the keys of the decorations and the shadows, the decoration of
 *    a path with its segment transformation, the codes of show path construction, and the code of a mark of markings
 *    with its mark info, its connection node and its \arrow drawn as \pgfarrowdraw, the keys of the snakes and the
 *    snake of a line, written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The decorations of the evaluation (Part II of docs/tikz_language_specification.html, section 32): the keys of the
// decorations and the shadows, the decoration of a path (decorate), and the codes that the decorations run.

import {constantSpan, lexTeX} from "../../../input/tikz/TexInput.js";
import {error, notRight, reportMacroProblem} from "../../../core/tikz/TikzError.js";
import {AST, isMissing} from "../../../input/tikz/TikzNodes.js";
import type {NoValue} from "../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../input/tikz/TikzParser.js";
import {Degrees, TikzUtil} from "../../../util/tikz/TikzUtil.js";
import type {UserText} from "../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point, Transform} from "../../../util/tikz/Geometry.js";
import {Env, Code} from "../Env.js";
import type {AngleValue, PathPiece} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys, runUserStatements} from "../Keys.js";
import type {KeyArg, KeyUse} from "../Keys.js";
import {keyText} from "../Repositories.js";
import {Made} from "../Macros.js";
import {Read, readAngle, readOperand, withReadValue} from "../Read.js";
import {Shape} from "../Shapes.js";
import {emptyBox} from "../NodeShapes.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {
	DECORATIONS,
	DecorationRun,
	META_DECORATIONS,
	TIKZ_INTERNAL,
	decoration,
	noSegmentTransform
} from "../Decorations.js";
import type {
	DecorationMark,
	DecorationSettings,
	InputSegmentKind,
	InputSegmentPoints,
	MarkInfo,
	ShapeBackground,
	TextEffects
} from "../Decorations.js";
import {augment} from "./Kinds.js";
import {anchorOf, findNodeAsWritten} from "./Coordinates.js";
import {nodeShape} from "./ShapeKeys.js";
import {pathScope, scopeEnv, transformCode} from "./Scopes.js";
import {border, cur, emitCanvas, groupElements, round} from "./Paths.js";
import {drawTips, readSide, rigid, sideTips} from "./Arrows.js";
import type {TipPlacement} from "./Arrows.js";

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface Arrow {
			evaluate(context: DrawingContext): void;
		}
		namespace Path {
			interface Decorate {
				evaluate(context: DrawingContext): void;
			}
		}
	}
}

/** The fields of the decorations and the shadows (section 32). */
interface DecorationEnvFields {
	// (the name, decoName, is a field of Env: the lookup of the keys sets it)
	// (the values that TikZ computes where the key is set, pgfmoduledecorations.code.tex 50-56: the amplitude and the
	// segment length, lengths in pt that \pgfmathsetlength puts in their registers, the amplitude named by
	// \pgfsnakesegmentamplitude too, 2176; the angle in degrees and the aspect, numbers that \pgfmathparse computes)
	decoAmplitude: number;
	decoSegment: number;
	decoAngle: number;
	decoAspect: number;
	decoMetaAmplitude: KeyArg<AST.Expr>;
	decoMetaSegment: KeyArg<AST.Expr>;
	decoHasCorners: boolean;
	decoReversePath: boolean;
	// the keys of footprints (foot length, stride length, foot sep, foot angle, foot of)
	decoFootLength: KeyArg<AST.Expr>;
	decoStrideLength: KeyArg<AST.Expr>;
	decoFootSep: KeyArg<AST.Expr>;
	decoFootAngle: AngleValue;
	decoFootOf: KeyArg<AST.Text>;
	// the sizes of the shapes of decorations.shapes (shape start width, shape start height, shape end width, shape end
	// height)
	decoShapeStartWidth: KeyArg<AST.Expr>;
	decoShapeStartHeight: KeyArg<AST.Expr>;
	decoShapeEndWidth: KeyArg<AST.Expr>;
	decoShapeEndHeight: KeyArg<AST.Expr>;
	// the keys of shape backgrounds: shape and anchor (the ASTs of the names, read when the decoration starts), shape
	// sep and shape evenly spread (the ASTs of their values, read then: \pgf@lib@shapedecoration@sep and …@spread),
	// shape sloped, shape scaled
	decoShape: KeyArg<AST.Text>;
	// (the anchor: the value of the key, or the initial name)
	decoAnchor: KeyArg<AST.Expr | AST.Name>;
	decoShapeSep: KeyArg<AST.AmountAndKeyword>;
	decoShapeSpread: KeyArg<AST.AmountAndKeyword | AST.Text<"">>;
	decoShapeSloped: boolean;
	decoShapeScaled: boolean;
	// the keys of text along path: the text, its color, the delimiters of its formats, the alignment, the indents,
	// fit to path and fit to path stretching spaces
	decoText: KeyArg<AST.Tokens>;
	decoTextColor: KeyArg<AST.ColorExpr>;
	decoTextDelimiters: [string, string];
	decoTextAlign: KeyArg<AST.Text<"left" | "right" | "center">>;
	decoTextLeftIndent: KeyArg<AST.Expr>;
	decoTextRightIndent: KeyArg<AST.Expr>;
	decoTextFit: boolean;
	decoTextStretch: boolean;
	// the codes of show path construction by the kinds of the input segments (moveto code and the others), as written
	// (<stmts-text>, read as statements where they run)
	decoCodes: Partial<Record<InputSegmentKind, KeyArg<AST.Text<UserText>>>>;
	// the marks of markings (\pgf@lib@dec@mark@marks) and the name of mark connection node (empty: none)
	decoMarks: KeyArg<AST.Mark>[];
	decoMarkNode: KeyArg<AST.Name | AST.Text<"">>;
	// whether \arrow and \arrowreversed are defined: in the code of a mark (pgflibrarydecorations.markings.code.tex 67-68)
	markArrows: boolean;
	decoStartRadius: KeyArg<AST.Expr>;
	decoEndRadius: KeyArg<AST.Expr>;
	decoPre: KeyArg<AST.Text>;
	decoPost: KeyArg<AST.Text>;
	decoPreLength: KeyArg<AST.Expr>;
	decoPostLength: KeyArg<AST.Expr>;
	// the segment transformation (\tikz@dec@shift, \tikz@dec@mirror and \tikz@dec@user@transform,
	// tikzlibrarydecorations.code.tex 26-45, 54-57)
	decoRaise: KeyArg<AST.Expr> | undefined;
	decoMirror: boolean;
	decoTransform: KeyArg<AST.KeyList> | undefined;
	// the keys of the snakes (tikzlibrarysnakes.code.tex 21-67): the name of the snake (\tikz@snake), the parts before
	// and after it (\tikz@presnake, \tikz@postsnake; undefined: none), raise snake and mirror snake; the name is the
	// value of the key as its type is, which the key keeps only when it is a value (ValueKind)
	snakeName: KeyArg<AST.Text | NoValue>;
	snakePre: SnakePart | undefined;
	snakePost: SnakePart | undefined;
	snakeRaise: KeyArg<AST.Expr>;
	snakeMirror: boolean;
}

/** A part before or after a snake: a gap (moveto) or a line (lineto) over the length, as written. */
interface SnakePart {
	kind: "moveto" | "lineto";
	length: KeyArg<AST.Expr>;
}

declare module "../Env.js" {
	interface Env extends DecorationEnvFields {}
}

Env.initializers.push(function (env) {
	var decoration: DecorationEnvFields = {
		// (pgfmoduledecorations.code.tex 40-45)
		decoAmplitude: 2.5,
		decoSegment: 10,
		decoAngle: 45,
		decoAspect: 0.5,
		decoMetaAmplitude: Code.xFull("2.5pt"),
		decoMetaSegment: Code.xFull("1cm"),
		decoHasCorners: false,
		decoReversePath: false,
		// (pgflibrarydecorations.footprints.code.tex 13-19)
		decoFootLength: Code.xFull("10pt"),
		decoStrideLength: Code.xFull("30pt"),
		decoFootSep: Code.xFull("4pt"),
		decoFootAngle: Degrees.of(10),
		decoFootOf: AST.Text.constant("human"),
		// (pgflibrarydecorations.shapes.code.tex 19-22)
		decoShapeStartWidth: Code.xFull("2.5pt"),
		decoShapeStartHeight: Code.xFull("2.5pt"),
		decoShapeEndWidth: Code.xFull("2.5pt"),
		decoShapeEndHeight: Code.xFull("2.5pt"),
		// (17-18, 49-53)
		decoShape: AST.Text.constant("circle"),
		decoAnchor: Code.read(TikzParser.anchorPlaceValue, constantSpan("center")),
		decoShapeSep: Code.read(TikzParser.amountAndKeyword, constantSpan(".25cm, between centers")),
		decoShapeSpread: AST.Text.constant(""),
		decoShapeSloped: true,
		decoShapeScaled: false,
		// (pgflibrarydecorations.text.code.tex 15-44, 170, 175)
		decoText: Code.tokens(""),
		decoTextColor: Code.color("black"),
		decoTextDelimiters: ["|", ""],
		decoTextAlign: AST.Text.constant("left"),
		decoTextLeftIndent: Code.xFull("0pt"),
		decoTextRightIndent: Code.xFull("0pt"),
		decoTextFit: false,
		decoTextStretch: false,
		decoCodes: {},
		decoMarks: [],
		decoMarkNode: AST.Text.constant(""),
		markArrows: false,
		decoStartRadius: Code.xFull("2.5pt"),
		decoEndRadius: Code.xFull("2.5pt"),
		decoPre: AST.Text.constant("lineto"),
		decoPost: AST.Text.constant("lineto"),
		decoPreLength: Code.xFull("0pt"),
		decoPostLength: Code.xFull("0pt"),
		decoRaise: undefined,
		decoMirror: false,
		decoTransform: undefined,
		// (tikzlibrarysnakes.code.tex 59-67)
		snakeName: AST.Text.constant("zigzag"),
		snakePre: undefined,
		snakePost: undefined,
		snakeRaise: Code.xFull("0pt"),
		snakeMirror: false
	};
	Object.assign(env, decoration);
});

/**
 * DecorationCode(c, T, setup): a code that a decoration runs (the code as written, read as statements where it runs:
 * Stmts), in a group with the transformation T and the state that setup sets, while the path is read (its paths are
 * paths of their own).
 */
/** @spec DecorationCode */
export function decorationCode(
	context: DrawingContext,
	c: AST.Text<UserText>,
	T: Transform,
	setup: (env: Env) => void
): void {
	/** @branch DecorationCode[run] */
	context.group(function () {
		context.env.T = T;
		setup(context.env);
		runUserStatements(context, c.span);
	});
}

/**
 * InputSegmentCode(k, points) of show path construction: the code of the kind k, if any, as DecorationCode with the
 * transformation reset (the decorations run with it reset: \pgf@decoration@endenv, pgfmoduledecorations.code.tex 633)
 * and \tikzinputsegmentfirst, …last, …supporta and …supportb the points of the input segment (xpt,ypt, in the canvas:
 * \tikz@lib@dec@installinputsegmentpoints, tikzlibrarydecorations.pathreplacing.code.tex 14-27).
 */
/** @spec InputSegmentCode */
function inputSegmentCode(context: DrawingContext, k: InputSegmentKind, points: InputSegmentPoints): void {
	/** @branch InputSegmentCode[run] */
	var code = context.env.decoCodes[k];
	if (code === undefined) {
		/** @branch InputSegmentCode[if c = ⊥] */
		return;
	}
	withReadValue(context, code, function (c) {
		decorationCode(context, c, Geometry.identity, function (env) {
			env.inputSegment = points;
		});
	});
}

/**
 * MarkCode(c, T, info) of markings: DecorationCode with the transformation T of the place of the mark, no marks
 * (a decoration markings in it starts without them), \arrow defined, and the values of the keys of the mark info: the
 * number, and the distance as \pgfmathresult pt (pgflibrarydecorations.markings.code.tex 50-56, 67-68, 79-95).
 */
/** @spec MarkCode */
function markCode(context: DrawingContext, c: AST.Text<UserText>, T: Transform, info: MarkInfo): void {
	/** @branch MarkCode[run] */
	// (the code after with, as written, read as statements where the mark is placed: Stmts of section 21; TikZ runs it
	// there too)
	decorationCode(context, c, T, function (env) {
		env.decoMarks = [];
		env.markArrows = true;
		// (⟪⟨n⟩⟫ and ⟪⟨d⟩pt⟫, the distance written by TeXNum: \pgfmathresult pt of a length)
		Keys.storeTableValue(context, "/pgf/decoration/mark info/sequence number", Made.number(info.sequenceNumber));
		Keys.storeTableValue(
			context,
			"/pgf/decoration/mark info/distance from start",
			Made.number(info.distanceFromStart, "pt", "texnum")
		);
	});
}

/**
 * The connection of the marks to the node of the name n of mark connection node, none for the empty name
 * (\ifx\pgf@lib@mark@node\pgfutil@empty, pgflibrarydecorations.markings.code.tex 169-170).
 */
function markConnectionOf(
	context: DrawingContext,
	n: string
): ((T: Transform) => {left: Point; right: Point}) | undefined {
	return n === ""
		? undefined
		: function (T: Transform) {
				return markConnection(context, n, T);
			};
}

/**
 * The points of the border of the node n left and right of the place whose transformation is T: in the directions of
 * (−1pt,0) and (1pt,0) there (\pgfpointshapeborder in \pgf@lib@mark@connect@node,
 * pgflibrarydecorations.markings.code.tex 171-177).
 */
/** @spec MarkConnection */
function markConnection(context: DrawingContext, n: string, T: Transform): {left: Point; right: Point} {
	/** @branch MarkConnection[run] */
	var ends = {left: Geometry.origin, right: Geometry.origin};
	var N = findNodeAsWritten(context, n).node;
	context.group(function () {
		context.env.T = T;
		ends.left = Geometry.apply(T, border(context, N, {x: -1, y: 0}));
		ends.right = Geometry.apply(T, border(context, N, {x: 1, y: 0}));
	});
	return ends;
}

augment(AST.Arrow, {
	// (\arrow[options]{tip} and \arrowreversed in the code of a mark: the end tip drawn at the origin, in the direction
	// of x, or of −x, in a scope of the options (\tikz@lib@dec@doarrowhead, tikzlibrarydecorations.markings.code.tex
	// 13-29; \pgf@lib@dec@arrowhead, pgflibrarydecorations.markings.code.tex 35-46); \pgfarrowdraw draws the tips
	// rigid, without the shortening of the line (pgfcorearrows.code.tex 215-221, 876-912))
	/** @spec Arrow */
	evaluate: function (context) {
		/** @branch Arrow[run] */
		var opts = this.opts,
			tip = this.tip,
			sign = this.cmd === "\\arrowreversed" ? -1 : 1;
		if (!context.env.markArrows) {
			/** @branch Arrow[if not Λ.markArrows] */
			// (the decoration markings defines them in the code of a mark only: TikZ stops with Undefined control sequence)
			throw reportMacroProblem(this.cmd, "undefined");
		}
		scopeEnv(
			context,
			function () {
				Keys.styledOptions(context, [], opts);
			},
			function () {
				var env = context.env;
				var T = Geometry.compose(env.T, Geometry.scale(sign, 1));
				// (the side read by ReadSide; \arrow has no key)
				var tips = sideTips(context, readSide(context, tip, "end", undefined));
				var shapes = drawTips(context, tips.T, tips.length, function (t, xa) {
					return lowLevel(T, rigid(t.s, {x: -xa, y: 0}, {x: 1, y: 0}));
				});
				context.emit(new Shape.Group(shapes, T));
			}
		);
	}
});

/**
 * The placement of a tip drawn in the low-level transformation T, which transforms its line widths too
 * (\pgflowlevelsynccm of \pgf@arrow@drawer, pgfcorearrows.code.tex 906): its outline stays in the coordinates of T,
 * in a group of the canvas T, and its points count in the size of the picture through T.
 */
function lowLevel(T: Transform, at: TipPlacement): TipPlacement {
	return {
		point: function (p) {
			return Geometry.apply(T, at.point(p));
		},
		outline: at.outline
	};
}

/**
 * The choice of a decoration (DecorationChoice of decorate, SnakeChoice of a snake): the name of the decoration, the
 * decorations before and after it over their lengths (pt) and the segment transformation; DecorateWith takes the other
 * settings from Λ.
 */
type DecorationChoiceOf = Pick<DecorationSettings, "name" | "pre" | "post" | "preLength" | "postLength" | "transform">;

/**
 * Decorate(path, last, lastMove, output) with the keys of /pgf/decoration/ of Λ (DecorationChoice): DecorateWith; the
 * name none is no decoration (\tikz@nonetext): the path itself, and false.
 */
/** @spec Decorate */
export function decorate(
	context: DrawingContext,
	segs: readonly PathPiece[],
	existingLast: Point,
	existingMove: Point,
	output: (x: Piece) => void
): boolean {
	/** @branch Decorate[run] */
	var name = Read.name(context, context.env.decoName);
	if (name === "none") {
		/** @branch Decorate[if d = none] */
		// (no decoration: the path stays as it is, with its marks, and is rounded when it is used (\tikz@decoration@name
		// is \tikz@nonetext: tikzlibrarydecorations.code.tex 124, 139-140))
		return false;
	}
	decorateWith(context, decorationChoice(context, name), segs, existingLast, existingMove, output);
	return true;
}

/** DecorationChoice(d): the choice of decorate, from the keys of /pgf/decoration/ (the name d read by Decorate). */
/** @spec DecorationChoice */
function decorationChoice(context: DrawingContext, name: string): DecorationChoiceOf {
	/** @branch DecorationChoice[run] */
	var env = context.env;
	// (the segment transformation: transform, then mirror, then raise, applied to the points in the reverse order:
	// \tikz@dec@user@transform\tikz@dec@mirror\tikz@dec@shift, tikzlibrarydecorations.code.tex 54; the keys of
	// transform are code run on the transformation to the place, so shift only drops the rotation of the segment)
	var user =
		env.decoTransform !== undefined
			? /** @branch DecorationChoice[if Λ.decoTransform ≠ ⊥] */ withReadValue(context, env.decoTransform, (keys) =>
					transformCode(context, keys)
				)
			: /** @branch DecorationChoice[else of if Λ.decoTransform ≠ ⊥] */ noSegmentTransform;
	var after = mirrorAndRaise(context, env.decoMirror, env.decoRaise);
	return {
		name: name,
		pre: Read.name(context, env.decoPre),
		post: Read.name(context, env.decoPost),
		preLength: Read.length(context, env.decoPreLength),
		postLength: Read.length(context, env.decoPostLength),
		transform: (P) => Geometry.compose(user(P), after)
	};
}

/** The transformation of mirror and raise (in this order for the points: mirror, then raise; raise ⊥ is 0pt). */
function mirrorAndRaise(context: DrawingContext, mirror: boolean, raise: KeyArg<AST.Expr> | undefined): Transform {
	return Geometry.compose(
		Geometry.scale(1, mirror ? -1 : 1),
		Geometry.shift({x: 0, y: raise !== undefined ? Read.length(context, raise) : 0})
	);
}

/**
 * SnakeChoice(): the choice of a snake (tikzlibrarysnakes.code.tex 21-62): the decorations before and after are moveto
 * or lineto over their lengths, none is a lineto over 0pt (the main part is over the rest less the length after:
 * \tikz@mainsnakelength), and the segment transformation is mirror and raise of the snake, for every part
 * (\tikz@snake@install@trans).
 */
/** @spec SnakeChoice */
function snakeChoice(context: DrawingContext): DecorationChoiceOf {
	/** @branch SnakeChoice[run] */
	var env = context.env;
	var p = env.snakePre,
		q = env.snakePost;
	var pre =
		p !== undefined
			? /** @branch SnakeChoice[if Λ.snakePre ≠ ⊥] */ {kind: p.kind, length: Read.length(context, p.length)}
			: /** @branch SnakeChoice[else of if Λ.snakePre ≠ ⊥] */ {kind: "lineto", length: 0};
	var post =
		q !== undefined
			? /** @branch SnakeChoice[if Λ.snakePost ≠ ⊥] */ {kind: q.kind, length: Read.length(context, q.length)}
			: /** @branch SnakeChoice[else of if Λ.snakePost ≠ ⊥] */ {kind: "lineto", length: 0};
	var after = mirrorAndRaise(context, env.snakeMirror, env.snakeRaise);
	return {
		// (the key keeps no missing value, so the empty name is never read: as Fade reads path fading)
		name: withReadValue(context, env.snakeName, (x) => (isMissing(x) ? "" : Read.name(context, x))),
		pre: pre.kind,
		post: post.kind,
		preLength: pre.length,
		postLength: post.length,
		transform: (P) => Geometry.compose(P, after)
	};
}

/**
 * SnakeLine(q, output): the procedure of Λ.snaked, the line from the current point to the point q on the canvas as a
 * snake (\pgfpathsnakesto, pgfmoduledecorations.code.tex 2156-2160: that line alone is decorated), going on from the
 * current point without a move, each piece to output (the caller tells whether its moves are the start of the subpath).
 */
/** @spec SnakeLine */
function snakeLine(hc: {readonly env: Env}, q: Point, output: (x: Piece) => void): void {
	/** @branch SnakeLine[run] */
	var context = hc as DrawingContext;
	decorateWith(context, snakeChoice(context), [{op: "L", p: q}], cur(context), context.lastMove, output);
}

/**
 * DecorateWith(c, path, last, lastMove, output) with the choice c and the other keys of /pgf/decoration/ of Λ: each
 * segment of the decorated path to output, when the decoration makes it (a path that does not start with a move goes
 * on from last; its cycle before its first move closes to lastMove). As TikZ runs it (\tikz@lib@do@dec and
 * \tikz@lib@dec@startdecoration, tikzlibrarydecorations.code.tex 107-120, 164-184): a meta-decoration of the name; a
 * decoration with a length before or after through the meta-decoration tikz@internal; else the decoration over the
 * whole path. The segment transformation of the choice is that of the first section.
 */
/** @spec DecorateWith */
function decorateWith(
	context: DrawingContext,
	choice: DecorationChoiceOf,
	segs: readonly PathPiece[],
	existingLast: Point,
	existingMove: Point,
	output: (x: Piece) => void
): void {
	/** @branch DecorateWith[run] */
	var env = context.env;
	var name = choice.name;
	// (the input path is rounded first, \pgfprocessround of \pgfdecoratedpath: pgfmoduledecorations.code.tex 658)
	var data = round(segs);
	var effects: TextEffects | undefined = undefined;
	var settings: DecorationSettings = {
		...choice,
		amplitude: env.decoAmplitude,
		segmentLength: env.decoSegment,
		angle: env.decoAngle,
		aspect: env.decoAspect,
		metaAmplitude: Read.length(context, env.decoMetaAmplitude),
		metaSegmentLength: Read.length(context, env.decoMetaSegment),
		hasCorners: env.decoHasCorners,
		reversePath: env.decoReversePath,
		footLength: Read.length(context, env.decoFootLength),
		strideLength: Read.length(context, env.decoStrideLength),
		footSep: Read.length(context, env.decoFootSep),
		footAngle: readAngle(context, env.decoFootAngle),
		footOf: function () {
			return footOf(context);
		},
		shapeStartWidth: Read.length(context, env.decoShapeStartWidth),
		shapeStartHeight: Read.length(context, env.decoShapeStartHeight),
		shapeEndWidth: Read.length(context, env.decoShapeEndWidth),
		shapeEndHeight: Read.length(context, env.decoShapeEndHeight),
		// (the rule of shape sep, <amount-and-keyword>, has no empty value)
		shapeSep: function () {
			return amountAndKeyword(context, "/pgf/decoration/shape sep", env.decoShapeSep, "dimension")!;
		},
		shapeSpread: function () {
			return amountAndKeyword(context, "/pgf/decoration/shape evenly spread", env.decoShapeSpread, "count");
		},
		shapeSloped: env.decoShapeSloped,
		shapeScaled: env.decoShapeScaled,
		shapeBackground: function () {
			return shapeBackground(context);
		},
		textItems: function () {
			// (the color is read before the text, so that the name of a macro of the color is not in use while the
			// text is read; the text uses it in the scope of its own macros: ReadOperand, section 20)
			var color = readOperand(context, env.decoTextColor);
			return withReadValue(context, env.decoText, (t) => t.textAlongPath(context, env.decoTextDelimiters, color));
		},
		textAlign: function () {
			return Read.name(context, env.decoTextAlign);
		},
		textLeftIndent: Read.length(context, env.decoTextLeftIndent),
		textRightIndent: Read.length(context, env.decoTextRightIndent),
		textFit: env.decoTextFit,
		textStretch: env.decoTextStretch,
		// (the characters are measured once, where the decoration first needs them: path from text, or its setup)
		textEffects: function () {
			effects ??= withReadValue(context, env.decoText, (t) => t.textEffects(context));
			return effects;
		},
		rand: function () {
			return Read.number(context, Read.textExpr(context, "rand"));
		},
		inputSegmentCode: function (kind, points) {
			inputSegmentCode(context, kind, points);
		},
		marks: env.decoMarks.map(function (mark): DecorationMark {
			return withReadValue(context, mark, function (m, resume): DecorationMark {
				return {
					between: m.kind === "between positions",
					positions: m.positions.toArray().map(function (e) {
						return withReadValue(context, e, (x) => x.value(context));
					}),
					code: function (U, info) {
						// (the code of the mark, in the scope of the macros of the value of mark again)
						resume(() => markCode(context, m.code, U, info));
					}
				};
			});
		}),
		// (an empty name is no node: Name(Λ.decoMarkNode), read where the decoration starts)
		markConnection: markConnectionOf(context, Read.name(context, env.decoMarkNode)),
		startRadius: Read.length(context, env.decoStartRadius),
		endRadius: Read.length(context, env.decoEndRadius),
		cornerRadius: env.rc,
		output: output
	};
	// (a name that is no meta-decoration is looked up in the table of the decorations, whose missing name is the error)
	var M = META_DECORATIONS.get(name);
	var D =
		M === undefined
			? /** @branch DecorateWith[if M = ⊥] */ decoration(name)
			: /** @branch DecorateWith[else of if M = ⊥] */ undefined;
	// (a path of one point is the line of the decoration of the name, if it makes one: path from text)
	var R = new DecorationRun(data, existingLast, existingMove, settings, D?.lineFrom?.(settings));
	if (M !== undefined) {
		/** @branch DecorateWith[if M ≠ ⊥] */
		R.runMeta(M);
	} else if (!TikzUtil.sameDimension(settings.preLength, 0) || !TikzUtil.sameDimension(settings.postLength, 0)) {
		/** @branch DecorateWith[if Sp(c.preLength) ≠ 0 or Sp(c.postLength) ≠ 0] */
		R.runMeta(TIKZ_INTERNAL);
	} else {
		/** @branch DecorateWith[else of if Sp(c.preLength) ≠ 0 or Sp(c.postLength) ≠ 0] */
		// (D is the decoration of the name: M is ⊥ here)
		R.invoke(D!, R.total);
	}
}

/**
 * AmountAndKeyword(P, v, kind): the amount and the keyword of the value v of shape sep (kind dimension) and shape
 * evenly spread (kind count), the AST of <amount-and-keyword> that the key keeps, read here (a written value or a whole
 * macro is read now: F⟦v⟧ of section 20); undefined for the empty value (\pgf@lib@shapedecoration@setkeyword,
 * pgflibrarydecorations.shapes.code.tex 227, 231-241, 454-464). The amount is a length (kind dimension) or an integer
 * (kind count: another number is NotRight); the keyword is the name after the comma (Name; a part with a macro is
 * read here, section 38, issue-variable-value). TikZ reads the amount by an assignment of TeX (section 38,
 * issue-tex-number-syntax).
 */
/** @spec AmountAndKeyword */
function amountAndKeyword(
	context: DrawingContext,
	P: string,
	v: KeyArg<AST.AmountAndKeyword | AST.Text<"">>,
	kind: "dimension" | "count"
): {amount: number; keyword: string} | undefined {
	/** @branch AmountAndKeyword[run] */
	return withReadValue(context, v, function (aw) {
		if (aw.kind === "text") {
			/** @branch AmountAndKeyword[if v = AST.Text("")] */
			return undefined;
		}
		var a =
			kind === "dimension"
				? /** @branch AmountAndKeyword[if kind が寸法] */ Read.length(context, aw.a)
				: /** @branch AmountAndKeyword[else of if kind が寸法] */ Read.number(context, aw.a);
		if (kind === "count" && !Number.isInteger(a)) {
			/** @branch AmountAndKeyword[if kind が整数 and a が整数でない] */
			throw notRight(P, TikzUtil.num(a));
		}
		return {amount: a, keyword: aw.w.isSome() ? Read.name(context, aw.w.get) : ""};
	});
}

/**
 * The name of the foot of footprints, read where the feet are drawn, which look it up in the table of the feet.
 */
function footOf(context: DrawingContext): string {
	return Read.name(context, context.env.decoFootOf);
}

/**
 * ShapeBackground(): the shape of shape backgrounds (pgflibrarydecorations.shapes.code.tex 163-206, 420): the shape of the key shape,
 * made with inner sep 50pt, minimum size 1pt and an empty text in the other keys of the moment, the size of its
 * background path as PGF counts it while it makes it (with the control points), and the point of the key anchor. A
 * name that is no shape (the lookup of the shape, nodeShape), or a shape without a background path, is the error of PGF.
 */
/** @spec ShapeBackground */
function shapeBackground(context: DrawingContext): ShapeBackground {
	/** @branch ShapeBackground[run] */
	var env = context.env;
	var name = Read.name(context, env.decoShape);
	var place = env.decoAnchor;
	var bg: ShapeBackground | undefined;
	context.group(function () {
		Keys.keys(context, Code.keys("/pgf/inner sep=50pt, /pgf/minimum size=1pt"), "/");
		// (the shape is not placed: the decoration places its background path itself, ShapeMeasure)
		var sh = nodeShape(context, name, {text: emptyBox()}, false).place(Geometry.identity);
		var path = sh.backgroundPath(false);
		if (path !== undefined) {
			// (the range of the background path as it is made: PathRange)
			var r = Geometry.pathRange(Piece.segments(path))!;
			// (the place, an angle or a name, read here as an anchor is read where it is used: WithReadValue)
			var anchor = withReadValue(context, place, (a) => sh.shapeAnchor(anchorOf(context, a)));
			bg = {shape: sh, size: {x: r.x1 - r.x0, y: r.y1 - r.y0}, anchor: anchor};
		}
	});
	if (bg === undefined) {
		throw error("the shape " + name + " has no background path, so it cannot be used in a decoration");
	}
	return bg;
}

augment(AST.Path.Decorate, {
	/** @spec Path⟦w'decorate' opts '{' elems '}'⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'decorate' opts '{' elems '}'⟧[run] */
		var opts = this.opts,
			elems = this.elems;
		// (the options and the body are in groups that let the saved position, the waiting move and the border out, as
		// a scope of the path: \tikz@lib@decoration, tikzlibrarydecorations.code.tex 82-96; TikZ 3.1.12 continues from
		// the end of the body)
		pathScope(context, function () {
			Keys.styledOptions(context, [], opts);
			var path = context.pathEnv;
			var k = path.segs.length;
			var c0 = cur(context);
			var start0 = path.start;
			groupElements(context, elems);
			var body = path.segs.slice(k),
				sub = body;
			path.segs = path.segs.slice(0, k);
			// (the decorated path begins with a move at the current point when the path is empty before it:
			// tikzlibrarydecorations.code.tex 117-119; its moves are those of the output. Otherwise a body that does
			// not begin with a move goes on from the end of the path, and its cycle before its first move closes to the
			// last move of the path, which the soft path keeps (\pgfsyssoftpath@lastmoveto, pgfsyssoftpath.code.tex
			// 179-181; pgfmoduledecorations.code.tex 1609-1617))
			if (k === 0 && (sub.length === 0 || sub[0].op !== "M")) {
				/** @branch Path⟦w'decorate' opts '{' elems '}'⟧[if k = 0 and sub が move で始まらない] */
				sub = ([{op: "M", p: c0}] as PathPiece[]).concat(sub);
			}
			// (no decoration leaves the body in the path as it is, with its marks: \tikz@enddecoration ignores it,
			// tikzlibrarydecorations.code.tex 124-125)
			if (
				!decorate(context, sub, c0, start0 ?? c0, function (x) {
					emitCanvas(context, x);
				})
			) {
				/** @branch Path⟦w'decorate' opts '{' elems '}'⟧[if not Decorate(sub, c0, s0 ?? c0, λ x: EmitCanvas(x))] */
				path.segs = path.segs.concat(body);
			}
		});
	}
});

// (a flag of its own, not of the mode: decorate/.is if=tikz@decoratepath, tikzlibrarydecorations.code.tex 15)
Keys.define("/tikz/decorate", function (c, v) {
	c.env.decorate = Read.bool(c, v);
});

// (the snakes, the old form of the decorations: tikzlibrarysnakes.code.tex 21-58. snake without a value keeps the name
// and turns the snake on, none turns it off, and a name is kept as written, read by SnakeChoice where a line is drawn)
Keys.define("/tikz/snake", function (c, v) {
	var kind = Read.valueKind(c, v);
	c.env.snaked = kind === "none" ? undefined : snakeLine;
	if (kind === "value") {
		c.env.snakeName = v;
	}
});
Keys.define("/tikz/raise snake", function (c, v) {
	c.env.snakeRaise = v;
});
Keys.define("/tikz/mirror snake", function (c, v) {
	c.env.snakeMirror = Read.bool(c, v);
});
// (gap … and line … snake: a moveto or a lineto over the length, before, after or around the snake)
function snakeParts(kind: SnakePart["kind"], before: boolean, after: boolean) {
	return function (c: DrawingContext, v: KeyArg<AST.Expr>): void {
		if (before) {
			c.env.snakePre = {kind: kind, length: v};
		}
		if (after) {
			c.env.snakePost = {kind: kind, length: v};
		}
	};
}
Keys.define("/tikz/gap before snake", snakeParts("moveto", true, false));
Keys.define("/tikz/line before snake", snakeParts("lineto", true, false));
Keys.define("/tikz/gap after snake", snakeParts("moveto", false, true));
Keys.define("/tikz/line after snake", snakeParts("lineto", false, true));
Keys.define("/tikz/gap around snake", snakeParts("moveto", true, true));
Keys.define("/tikz/line around snake", snakeParts("lineto", true, true));
Keys.define("/pgf/decoration", function (c, v) {
	withReadValue(c, v, (keys) => Keys.keys(c, keys, "/pgf/decoration/"));
});

/**
 * DecorationUnknown(n): the use of the unknown key n of /pgf/decoration/ (/pgf/decoration/.unknown of
 * tikzlibrarydecorations.code.tex 17-25): the name of a decoration (\pgfifdecoration); else undefined (none is no
 * decoration, so decoration=none is an unknown key).
 */
/** @spec DecorationUnknown */
function decorationUnknown(context: DrawingContext, n: string): KeyUse | undefined {
	/** @branch DecorationUnknown[run] */
	// (\pgfifdecoration, then \pgfifmetadecoration)
	if (DECORATIONS.find(n) !== undefined || META_DECORATIONS.has(n)) {
		/** @branch DecorationUnknown[if n が装飾の名前] */
		return function () {
			context.env.decoName = new AST.Text(lexTeX(n).span());
		};
	}
	return undefined;
}
Keys.defineUnknown("/pgf/decoration", decorationUnknown);
// (name/.store in, pre/.initial, post/.initial, tikzlibrarydecorations.code.tex 16, 46-47: the ASTs of the names, read
// by Name where the path is decorated)
Keys.define("/pgf/decoration/name", function (c, v) {
	c.env.decoName = v;
});
Keys.define("/pgf/decoration/pre", function (c, v) {
	c.env.decoPre = v;
});
Keys.define("/pgf/decoration/post", function (c, v) {
	c.env.decoPost = v;
});
Keys.define("/pgf/decoration/pre length", function (c, v) {
	c.env.decoPreLength = v;
});
Keys.define("/pgf/decoration/post length", function (c, v) {
	c.env.decoPostLength = v;
});
// (the value now: \pgfmathsetlength of the amplitude and the segment length, \pgfmathparse of the angle and the aspect,
// pgfmoduledecorations.code.tex 51-56)
Keys.define("/pgf/decoration/amplitude", function (c, v) {
	c.env.decoAmplitude = Read.length(c, v);
});
Keys.define("/pgf/decoration/segment length", function (c, v) {
	c.env.decoSegment = Read.length(c, v);
});
Keys.define("/pgf/decoration/angle", function (c, v) {
	c.env.decoAngle = readAngle(c, v);
});
Keys.define("/pgf/decoration/aspect", function (c, v) {
	c.env.decoAspect = Read.number(c, v);
});
Keys.define("/pgf/decoration/meta-amplitude", function (c, v) {
	c.env.decoMetaAmplitude = v;
});
Keys.define("/pgf/decoration/meta-segment length", function (c, v) {
	c.env.decoMetaSegment = v;
});
Keys.define("/pgf/decoration/path has corners", function (c, v) {
	c.env.decoHasCorners = Read.bool(c, v);
});
// (pgfmoduledecorations.code.tex 61, 64)
Keys.define("/pgf/decoration/reverse path", function (c, v) {
	c.env.decoReversePath = Read.bool(c, v);
});
// (the keys of footprints: pgflibrarydecorations.footprints.code.tex 13-19)
Keys.define("/pgf/decoration/foot length", function (c, v) {
	c.env.decoFootLength = v;
});
Keys.define("/pgf/decoration/stride length", function (c, v) {
	c.env.decoStrideLength = v;
});
Keys.define("/pgf/decoration/foot sep", function (c, v) {
	c.env.decoFootSep = v;
});
Keys.define("/pgf/decoration/foot angle", function (c, v) {
	c.env.decoFootAngle = v;
});
// (.initial=human, pgflibrarydecorations.footprints.code.tex 24: the AST of the name, read where the feet are drawn,
// footOf)
Keys.define("/pgf/decoration/foot of", function (c, v) {
	c.env.decoFootOf = v;
});
// (the sizes of the shapes of decorations.shapes, and the keys that give their values to two of them:
// pgflibrarydecorations.shapes.code.tex 15-47)
Keys.define("/pgf/decoration/shape start width", function (c, v) {
	c.env.decoShapeStartWidth = v;
});
Keys.define("/pgf/decoration/shape start height", function (c, v) {
	c.env.decoShapeStartHeight = v;
});
Keys.define("/pgf/decoration/shape end width", function (c, v) {
	c.env.decoShapeEndWidth = v;
});
Keys.define("/pgf/decoration/shape end height", function (c, v) {
	c.env.decoShapeEndHeight = v;
});
Keys.define("/pgf/decoration/shape start size", function (c, v, V) {
	Keys.passOn(c, V, ["/pgf/decoration/shape start width", "/pgf/decoration/shape start height"]);
});
Keys.define("/pgf/decoration/shape end size", function (c, v, V) {
	Keys.passOn(c, V, ["/pgf/decoration/shape end width", "/pgf/decoration/shape end height"]);
});
Keys.define("/pgf/decoration/shape size", function (c, v, V) {
	Keys.passOn(c, V, ["/pgf/decoration/shape start size", "/pgf/decoration/shape end size"]);
});
Keys.define("/pgf/decoration/shape width", function (c, v, V) {
	Keys.passOn(c, V, ["/pgf/decoration/shape start width", "/pgf/decoration/shape end width"]);
});
Keys.define("/pgf/decoration/shape height", function (c, v, V) {
	Keys.passOn(c, V, ["/pgf/decoration/shape start height", "/pgf/decoration/shape end height"]);
});
// (the keys of shape backgrounds: 15-26)
// (.initial and .store in: the ASTs of the values, read where the decoration starts: ShapeBackground, AmountAndKeyword)
Keys.define("/pgf/decoration/shape", function (c, v) {
	c.env.decoShape = v;
});
// (.initial: the place (an anchor name or an angle), read where the shapes are placed, ShapeBackground)
Keys.define("/pgf/decoration/anchor", function (c, v) {
	c.env.decoAnchor = v;
});
Keys.define("/pgf/decoration/shape sep", function (c, v) {
	c.env.decoShapeSep = v;
});
Keys.define("/pgf/decoration/shape evenly spread", function (c, v) {
	c.env.decoShapeSpread = v;
});
Keys.define("/pgf/decoration/shape sloped", function (c, v) {
	c.env.decoShapeSloped = Read.bool(c, v);
});
Keys.define("/pgf/decoration/shape scaled", function (c, v) {
	c.env.decoShapeScaled = Read.bool(c, v);
});
// (the keys of text along path: pgflibrarydecorations.text.code.tex 15-34; text align takes the keys of its path)
// (text/.store in: the Tokens of the value, read where the decoration starts: TextAlongPath)
Keys.define("/pgf/decoration/text", function (c, v) {
	c.env.decoText = v;
});
// (the value kept as written, read where the text is drawn: \pgf@lib@decorationtextcolor, .store in,
// pgflibrarydecorations.text.code.tex 18, 316)
Keys.define("/pgf/decoration/text color", function (c, v) {
	c.env.decoTextColor = v;
});
Keys.define("/pgf/decoration/text format delimiters", function (c, v) {
	c.env.decoTextDelimiters = withReadValue(c, v, (d): [string, string] => [d.before, d.after]);
});
Keys.define("/pgf/decoration/text align", function (c, v) {
	withReadValue(c, v, (keys) => Keys.keys(c, keys, "/pgf/decoration/text align/"));
});
// (.initial=left, pgflibrarydecorations.text.code.tex 22: the AST of the value, read by Name where the decoration starts)
Keys.define("/pgf/decoration/text align/align", function (c, v) {
	c.env.decoTextAlign = v;
});
(["left", "right", "center"] as const).forEach(function (a) {
	Keys.define(`/pgf/decoration/text align/${a}`, function (c) {
		Keys.applyKey(c, "/pgf/decoration/text align/align", keyText(constantSpan(a)));
	});
});
Keys.define("/pgf/decoration/text align/left indent", function (c, v) {
	c.env.decoTextLeftIndent = v;
});
Keys.define("/pgf/decoration/text align/right indent", function (c, v) {
	c.env.decoTextRightIndent = v;
});
Keys.define("/pgf/decoration/text align/fit to path", function (c, v) {
	c.env.decoTextFit = Read.bool(c, v);
});
Keys.define("/pgf/decoration/text align/fit to path stretching spaces", function (c, v) {
	c.env.decoTextFit = c.env.decoTextStretch = Read.bool(c, v);
});
// (the codes of show path construction replace the code of their kind: tikzlibrarydecorations.pathreplacing.code.tex
// 29-35)
(["moveto", "lineto", "curveto", "closepath"] as const satisfies readonly InputSegmentKind[]).forEach(function (kind) {
	Keys.define(`/pgf/decoration/${kind} code`, function (c, v) {
		c.env.decoCodes = {...c.env.decoCodes, [kind]: v};
	});
});
// (the marks of markings: mark adds one, reset marks removes them; mark connection node, empty for none, its initial
// value: pgflibrarydecorations.markings.code.tex 16-19, 169-170)
Keys.define("/pgf/decoration/mark", function (c, v) {
	c.env.decoMarks = c.env.decoMarks.concat([v]);
});
Keys.define("/pgf/decoration/reset marks", function (c) {
	c.env.decoMarks = [];
});
// (.store in=\pgf@lib@mark@node, pgflibrarydecorations.markings.code.tex 169)
Keys.define("/pgf/decoration/mark connection node", function (c, v) {
	c.env.decoMarkNode = v;
});
// (start radius and end radius, and radius, which gives its value to both: pgfmoduledecorations.code.tex 57-59)
Keys.define("/pgf/decoration/start radius", function (c, v) {
	c.env.decoStartRadius = v;
});
Keys.define("/pgf/decoration/end radius", function (c, v) {
	c.env.decoEndRadius = v;
});
Keys.define("/pgf/decoration/radius", function (c, v, V) {
	Keys.passOn(c, V, ["/pgf/decoration/start radius", "/pgf/decoration/end radius"]);
});
// (the segment transformation of TikZ, tikzlibrarydecorations.code.tex 26-45)
Keys.define("/pgf/decoration/raise", function (c, v) {
	c.env.decoRaise = v;
});
Keys.define("/pgf/decoration/mirror", function (c, v) {
	c.env.decoMirror = Read.bool(c, v);
});
Keys.define("/pgf/decoration/transform", function (c, v) {
	c.env.decoTransform = v;
});

// (the shadow keys only keep their values, which the style general shadow reads by \pgfkeysvalueof (Keys.embeddedStyles,
// tikzlibraryshadows.code.tex 17-34); the keys of decorations keep fields of Λ because TikZJax's procedures of the
// decorations read them)
(["/tikz/shadow scale", "/tikz/shadow xshift", "/tikz/shadow yshift"] as const).forEach(function (k) {
	Keys.define(k, function () {
		/* the value is kept by the key (.initial) */
	});
});
