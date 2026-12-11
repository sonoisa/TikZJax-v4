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
 *    tex/generic/pgf/modules/pgfmoduledecorations.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.pathmorphing.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.pathreplacing.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.markings.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.footprints.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.shapes.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.fractals.code.tex
 *    tex/generic/pgf/libraries/decorations/pgflibrarydecorations.text.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.text.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarymindmap.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the decoration automaton (the input segments of the decorated
 *    path, the movement along them, the states and their options, the meta-decoration of pre and post) over paths of
 *    segments, the meta-decorations (tikz@internal, straight zigzag), and the decorations lineto, moveto, curveto,
 *    the path morphing ones (zigzag, saw, random steps, bent, snake, coil, bumps), the path replacing ones (ticks,
 *    expanding waves, waves, border, brace, show path construction), markings (with the reading of the positions of
 *    its marks), footprints (with the paths of its feet, written as SVG path data), triangles, crosses, shape
 *    backgrounds (with its computations of the sizes and the seps), text along path (the alignment of its boxes),
 *    text effects along path (the fitting and scaling of its characters, and its path from text),
 *    the fractals (their patterns as data) and circle connection bar written as data.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The decorations (section 32 of the specification): the automaton of PGF walks along the decorated path, in states
// that each draw a piece of the decoration in the coordinates of the place on the path (x along it, y to its left)
// and move on by their widths. It works in the canvas coordinates.

import type TexError from "@mathjax/src/js/input/tex/TexError.js";
import {divisionByZero, error, illegalState, unknownKind} from "../../core/tikz/TikzError.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point, Segment, PathData, Cubic, Transform} from "../../util/tikz/Geometry.js";
import {circleArc} from "./NodeShapes.js";
import {Piece, specialRect} from "../../util/tikz/PathConstruction.js";
import type {NodeShape} from "./NodeShapes.js";
import {SvgPath} from "../../util/tikz/SvgPath.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";

/**
 * A segment transformation: code that changes the transformation to the place on the input segment, run after it
 * (\pgf@decorate@transformtoinputsegment, then \pgf@decorate@additionaltransform: pgfmoduledecorations.code.tex
 * 807-809). The code of the keys may also drop the rotation of the segment (shift only).
 */
export type SegmentTransform = (T: Transform) => Transform;

/** The segment transformation that changes nothing. */
export const noSegmentTransform: SegmentTransform = (T) => T;

/** The settings of the decorations (the keys of /pgf/decoration/, evaluated; lengths in pt). */
export interface DecorationSettings {
	name: string;
	pre: string;
	post: string;
	preLength: number;
	postLength: number;
	amplitude: number;
	segmentLength: number;
	angle: number;
	aspect: number;
	metaAmplitude: number;
	metaSegmentLength: number;
	startRadius: number;
	endRadius: number;
	// (path has corners, \ifpgfdecoratepathhascorners)
	hasCorners: boolean;
	// (reverse path, \ifpgf@decorate@inputsegmentobjects@reverse)
	reversePath: boolean;
	// the keys of footprints: foot length, stride length, foot sep (pt), foot angle (degrees), foot of (the kind)
	footLength: number;
	strideLength: number;
	footSep: number;
	footAngle: number;
	// the name of the foot, read where the feet are drawn (a name without a foot is an error there)
	footOf: () => string;
	// the sizes of the shapes of decorations.shapes: shape start width, shape start height, shape end width, shape end
	// height (pt)
	shapeStartWidth: number;
	shapeStartHeight: number;
	shapeEndWidth: number;
	shapeEndHeight: number;
	// the keys of shape backgrounds: shape sep and shape evenly spread (an amount, a length or an integer, and a
	// keyword; no spread: undefined),
	// shape sloped, shape scaled, and the shape of the key shape at the anchor of the key anchor
	// (read when the shapes start, as the values that the keys keep as written)
	shapeSep: () => {amount: number; keyword: string};
	shapeSpread: () => {amount: number; keyword: string} | undefined;
	shapeSloped: boolean;
	shapeScaled: boolean;
	shapeBackground: () => ShapeBackground;
	// the keys of text along path: the boxes of the characters of the text (made when the decoration starts), the
	// alignment (left, right, center), the left and right indents (pt), fit to path, fit to path stretching spaces
	textItems: () => TextItem[];
	textAlign: () => string;
	textLeftIndent: number;
	textRightIndent: number;
	textFit: boolean;
	textStretch: boolean;
	// the text of text effects along path: its characters, each a node, and the keys of text effects (made once, when
	// the decoration first needs it)
	textEffects: () => TextEffects;
	// the segment transformation of raise, mirror and transform (\pgfsetdecorationsegmenttransformation): code that
	// changes the transformation to the place on the input segment, as TikZ runs it there
	transform: SegmentTransform;
	// rand of pgfmath (−1 to 1), as the decorations compute it
	rand: () => number;
	// the codes of show path construction: the code of the kind of an input segment, run with its points (in the
	// canvas coordinates)
	inputSegmentCode: (kind: InputSegmentKind, points: InputSegmentPoints) => void;
	// the marks of the decoration markings, in their order (/pgf/decoration/mark)
	marks: DecorationMark[];
	// the points of the border of mark connection node left and right of the place of a mark, whose transformation is
	// T (\pgf@lib@mark@connect@node); undefined without the node
	markConnection: ((T: Transform) => {left: Point; right: Point}) | undefined;
	// the radius of rounded corners where the decoration is made (Λ.rc), which decides how the rectangles of the
	// decoration are made (SpecialRect)
	cornerRadius: number;
	// each piece of the decorated path, when it is made (in the canvas coordinates)
	output: (x: Piece) => void;
}

/** A position of a mark as it is written: its value, and whether it has a unit (\ifpgfmathunitsdeclared). */
export interface MarkPosition {
	v: number;
	u: boolean;
}

/**
 * A mark of the decoration markings: at one position ([at]), or between two positions by a step ([from, to, step]);
 * its code runs with the transformation T of its place and the mark info.
 */
export interface DecorationMark {
	between: boolean;
	positions: MarkPosition[];
	code: (T: Transform, info: MarkInfo) => void;
}

/** The mark info of a mark (/pgf/decoration/mark info/): its number from 1, and its distance from the start. */
export interface MarkInfo {
	sequenceNumber: number;
	distanceFromStart: number;
}

/**
 * The registers of the decoration markings (the macros of pgflibrarydecorations.markings.code.tex): the marks still to
 * place, the distance of the next one, its code, the state after the skipper, and the mark info.
 */
interface MarkRegisters {
	queue: DecorationMark[];
	width: number;
	code: ((T: Transform, info: MarkInfo) => void) | undefined;
	next: string;
	info: MarkInfo;
}

/**
 * The shape of shape backgrounds (pgflibrarydecorations.shapes.code.tex 163-206): the shape made with inner sep 50pt,
 * minimum size 1pt and an empty text, the size of its background path as it is made (with the control points), and
 * the point of the anchor.
 */
export interface ShapeBackground {
	shape: NodeShape;
	size: Point;
	anchor: Point;
}

/**
 * The registers of shape backgrounds (the macros \pgf@lib@shapedecoration@…): the shape, the width of the state
 * initialise, the widths before and after a shape, the sep, whether the sep is between borders, and the sizes (the
 * start, the current one and the change to the end) with the step of the width of an even spread by borders.
 */
interface ShapeRegisters {
	bg: ShapeBackground | undefined;
	initialise: number;
	beforeShape: number;
	afterShape: number;
	sep: number;
	betweenBorders: boolean;
	// whether the shapes are spread evenly (shape evenly spread is not empty), read when the shapes start
	evenlySpread: boolean;
	startWidth: number;
	width: number;
	widthChange: number;
	initialHeight: number;
	height: number;
	heightChange: number;
	specialWidth: number;
}

/**
 * A box of a character of text along path (\pgf@lib@dec@text@box, pgflibrarydecorations.text.code.tex 312-324): its
 * width, whether it is a space of the text (which fit to path stretching spaces widens), and the drawing of the box
 * with its left end of the base line at the origin of the canvas transformation T (\pgfqboxsynced: the box does not
 * count in the size of the picture).
 */
export interface TextItem {
	width: number;
	space: boolean;
	draw: (T: Transform) => void;
}

/**
 * The text of text effects along path (tikzlibrarydecorations.text.code.tex 169-244, 457-476): its characters in their
 * order, each with the width of its node and the drawing of its node scaled by a factor at the origin of a canvas
 * transformation T; the times to repeat the text (-1: to the end of the path); scale text to path and fit text to
 * path; and the end of the line that path from text makes from a point (undefined without path from text).
 */
export interface TextEffects {
	characters: {width: number; draw: (T: Transform, scale: number) => void}[];
	repeat: number;
	scale: boolean;
	fit: boolean;
	lineFrom: ((p: Point) => Point) | undefined;
}

/**
 * A unit of a text placed along a path (text along path: a box of a character; text effects along path: the node of a
 * character): the distance to move before it, its drawing at the place reached (the canvas transformation T of the
 * place), and the distance to move after it.
 */
interface TextUnit {
	before: number;
	draw: (T: Transform) => void;
	after: number;
}

/**
 * The registers of the decorations of a text (the macros \pgf@lib@dec@text@… and \tikz@lib@dec@te@…): the units, the
 * next one, the unit of the state (undefined after the last one), the distance to move before the first unit, and the
 * times to repeat the units (-1: to the end of the path).
 */
interface TextRegisters {
	units: TextUnit[];
	next: number;
	unit: TextUnit | undefined;
	first: number;
	repeat: number;
}

/** The kinds of the input segments (\pgfdecorationcurrentinputsegment, pgfmoduledecorations.code.tex 1305-1313). */
export type InputSegmentKind = "moveto" | "lineto" | "curveto" | "closepath";

/** The points of an input segment (\pgf@decorate@inputsegment@first, …last, …supporta, …supportb). */
export interface InputSegmentPoints {
	first: Point;
	last: Point;
	supporta: Point;
	supportb: Point;
}

/**
 * An input segment of the decorated path (the input segment objects of pgfmoduledecorations.code.tex 1309-1408). An
 * end (\pgf@decorate@inputsegmentobject@endofinputsegments) only marks the end: it keeps the points, the length and
 * the movement of the segment before it.
 */
interface InputSegment {
	readonly kind: InputSegmentKind;
	readonly length: number;
	readonly first: Point;
	readonly a: Point;
	readonly b: Point;
	readonly last: Point;
	readonly end?: boolean;
}

/**
 * The width of a state, read where it is used, as PGF keeps the width as its text and reads it for the switch to final
 * when the options are read and again when the state moves, after its persistent computations (\def\pgf@decorate@width{#1}
 * and \pgf@decorate@movealongpath{\pgf@decorate@width}, pgfmoduledecorations.code.tex 929, 943): a length given by the
 * option width is the same each time (FixedWidth).
 */
type Width = (r: DecorationRun) => number;

/** The width of the length w, the same each time it is read. */
function fixedWidth(w: number): Width {
	return function () {
		return w;
	};
}

/**
 * An option of a state (/pgf/decoration automaton/, pgfmoduledecorations.code.tex 935-959): width is a length, and
 * readWidth a width read where it is used (Width).
 */
export type StateOption =
	| {kind: "width"; width: number}
	| {kind: "readWidth"; readWidth: Width}
	| {kind: "switchIfLessThan"; switchIfLessThan: number; to: string}
	| {kind: "switchIfInputSegmentLessThan"; switchIfInputSegmentLessThan: number; to: string}
	| {kind: "nextState"; nextState: string}
	| {kind: "repeatState"; repeatState: number}
	| {kind: "persistentPre"; persistentPre: (r: DecorationRun) => void}
	| {kind: "persistentPost"; persistentPost: (r: DecorationRun) => void}
	| {kind: "ifInputSegmentIsClosepath"; ifInputSegmentIsClosepath: StateOption[]}
	| {kind: "autoEndOnLength"; autoEndOnLength: number}
	| {kind: "autoCornerOnLength"; autoCornerOnLength: number};

/** A state of a decoration: its options (computed when the state starts) and its code, which draws with the pen. */
export interface DecorationState {
	options?: (r: DecorationRun) => StateOption[];
	code?: (pen: Pen, r: DecorationRun) => void;
}

/**
 * A step of the automaton: the state (another one when the options redirect it), the next state, the width, and the
 * persistent computations of the state.
 */
interface StateStep {
	state: string;
	next: string;
	width: Width;
	redirect: boolean;
	pre?: (r: DecorationRun) => void;
	post?: (r: DecorationRun) => void;
}

/**
 * The registers of a run that the movement along the path changes, the output and whether the run looks ahead
 * (DecorationRun.position): the fields that placeAfter restores.
 */
interface RunPosition {
	index: number;
	segment: InputSegment;
	nextSegment: InputSegment;
	segRemaining: number;
	segCompleted: number;
	time: number;
	angle: number;
	angleToNext: number;
	isClosepath: boolean;
	afterMove: boolean;
	completed: number;
	remaining: number;
	out: Segment[];
	lookingAhead: boolean;
}

/** A decoration (\pgfdeclaredecoration): its initial state and its states (the state final ends it). */
export interface Decoration {
	initial: string;
	states: Record<string, DecorationState>;
	// the end of the line that replaces a decorated path of one move to the point p (canvas), with the settings s;
	// undefined, or a decoration without it: the line of 0.0001pt of Start (path from text of text effects along path,
	// tikzlibrarydecorations.text.code.tex 619-647)
	lineFrom?: (s: DecorationSettings) => ((p: Point) => Point) | undefined;
}

/**
 * A state of a meta-decoration: its options (width, switch if less than, switch if input segment less than, next
 * state: /pgf/meta-decoration automaton/, pgfmoduledecorations.code.tex 1144-1149) and its code, which names the
 * decoration of the section (moveto without one) and may set the segment transformation.
 */
export interface MetaDecorationState {
	options?: (r: DecorationRun) => StateOption[];
	code?: (r: DecorationRun) => string | undefined;
}

/** A meta-decoration (\pgfdeclaremetadecoration): its initial state and its states (the state final ends it). */
export interface MetaDecoration {
	initial: string;
	states: Record<string, MetaDecorationState>;
}

/**
 * 1sp of TeX, in pt. The distances and the lengths of the decorations compare in sp as TeX compares lengths (\ifdim;
 * TikzUtil.compareDimensions), so that the rounding of the numbers does not decide a switch (a rest that a width
 * divides is the width), and a place at the sp of the end of its input segment is at its end, so a state that the
 * length of a segment divides starts the next segment at its corner (section 38, issue-decoration-corner).
 */
var SP = 1 / 65536;

/**
 * The states that a run may make in a row without moving along the path: more is a run that does not end (a state of
 * width 0 that is its own next state). TeX runs out of its memory there, or does not end (section 38,
 * issue-decoration-stalled); the states of markings stay at one place once for each mark at that place.
 */
var STALLED_STATES = 10000;

/**
 * The figures of triangles and crosses: their lines, in the units of half the shape start width and half the shape
 * start height, and whether each line is closed (pgflibrarydecorations.shapes.code.tex 70-73, 107-110): a triangle
 * from half the height up to the width ahead, closed; a cross of the two diagonals about the place.
 */
const FIGURES: Record<"triangle" | "cross", {lines: [number, number][][]; closed: boolean}> = {
	"triangle": {
		lines: [
			[
				[0, 1],
				[2, 0],
				[0, -1]
			]
		],
		closed: true
	},
	"cross": {
		lines: [
			[
				[-1, 1],
				[1, -1]
			],
			[
				[-1, -1],
				[1, 1]
			]
		],
		closed: false
	}
};

/** Figure(kind): a figure of triangles or crosses (FIGURES) of the shape start width and height, at the place. */
/** @spec Figure */
function figure(pen: Pen, s: DecorationSettings, kind: keyof typeof FIGURES): void {
	/** @branch Figure[run] */
	var f = FIGURES[kind],
		w = s.shapeStartWidth / 2,
		h = s.shapeStartHeight / 2;
	f.lines.forEach(function (line) {
		line.forEach(function (u, i) {
			var p = {x: u[0] * w, y: u[1] * h};
			if (i === 0) {
				pen.moveto(p);
			} else {
				pen.lineto(p);
			}
		});
		if (f.closed) {
			pen.close();
		}
	});
}

/**
 * The persistent precomputation of the state initialise of shape backgrounds (pgflibrarydecorations.shapes.code.tex
 * 157-306): the shape, the sizes, and the sep: the amount of shape sep, between borders when its keyword is between
 * borders; or, with shape evenly spread of n shapes (by borders when its keyword is by borders), the sep that puts the
 * n shapes from the start to the end of the path (by borders: the rest without the mean width of the shapes, divided
 * by n − 1 in sp, a little less than it, .9999, as PGF); one shape is in the middle of the path, by centers (the
 * state initialise moves there); no shape moves past the end.
 */
/** @spec InitialiseShapes */
function initialiseShapes(r: DecorationRun): void {
	/** @branch InitialiseShapes[run] */
	var s = r.settings,
		R = r.shapes;
	R.bg = s.shapeBackground();
	R.beforeShape = 0;
	R.afterShape = 0;
	R.startWidth = R.width = s.shapeStartWidth;
	R.widthChange = s.shapeEndWidth - s.shapeStartWidth;
	R.initialHeight = R.height = s.shapeStartHeight;
	R.heightChange = s.shapeEndHeight - s.shapeStartHeight;
	var spread = s.shapeSpread();
	R.evenlySpread = spread !== undefined;
	if (spread === undefined) {
		/** @branch InitialiseShapes[if not S.evenlySpread] */
		var sep = s.shapeSep();
		R.betweenBorders = sep.keyword === "between borders";
		R.sep = sep.amount;
		return;
	}
	R.betweenBorders = spread.keyword === "by borders";
	var n = spread.amount;
	var x = r.remaining;
	if (n > 1) {
		/** @branch InitialiseShapes[if n > 1] */
		n -= 1;
		if (R.betweenBorders) {
			/** @branch InitialiseShapes[if S.betweenBorders] */
			var mean = (s.shapeStartWidth + (s.shapeScaled ? s.shapeEndWidth : s.shapeStartWidth)) / 2;
			x = 0.9999 * divide(r.remaining - n * mean, n);
			if (s.shapeScaled) {
				/** @branch InitialiseShapes[if Λ.decoShapeScaled] */
				R.specialWidth = divide(R.widthChange, n);
			}
		} else {
			/** @branch InitialiseShapes[else of if S.betweenBorders] */
			x = divide(x, n);
		}
	} else {
		/** @branch InitialiseShapes[else of if n > 1] */
		R.betweenBorders = false;
		R.initialise = n === 1 ? x / 2 : x + 5;
	}
	R.sep = x;
}

/** Divide(x, n): \divide of a length (pt) by a count: the length in sp divided, truncated to sp. */
function divide(x: number, n: number): number {
	return Math.trunc(Math.round(x * 65536) / n) / 65536;
}

/**
 * The persistent precomputation of the state before shape (pgflibrarydecorations.shapes.code.tex 313-391): a scaled
 * shape has the size at the ratio R of the place: the completed distance to the whole path; between borders without
 * a spread, the ratio of the center of the shape, (c + W/2)/(c + r − w/2); evenly spread by borders, the width grows
 * by its step and R is the ratio of that width. The width before the shape is half its width between borders.
 */
function beforeShape(r: DecorationRun): void {
	var s = r.settings,
		R = r.shapes;
	if (s.shapeScaled) {
		var c = r.completed,
			ratio = 0;
		if (!R.betweenBorders) {
			ratio = c / (c + r.remaining);
		} else if (!R.evenlySpread) {
			ratio = (c + R.startWidth / 2) / (c + r.remaining - R.widthChange / 2);
		}
		if (R.evenlySpread && R.betweenBorders) {
			R.width = R.width + R.specialWidth;
			if (TikzUtil.sameDimension(R.widthChange, 0)) {
				throw divisionByZero(
					"shape backgrounds evenly spread by borders and scaled, with shape start width = shape end width"
				);
			}
			ratio = (R.width - R.startWidth) / R.widthChange;
		} else {
			R.width = R.widthChange * ratio + R.startWidth;
		}
		R.height = R.heightChange * ratio + R.initialHeight;
	}
	R.beforeShape = R.betweenBorders ? R.width / 2 : 0;
}

/**
 * DrawShapeBackground, the code of the state shape (pgflibrarydecorations.shapes.code.tex 393-428): the background path of the shape,
 * not turned along the path unless shape sloped, scaled to the width and the height, with its anchor at the place. Its
 * rectangles are made as \pgfpathrectangle makes them there (SpecialRect of that transformation and the corners).
 */
function drawShapeBackground(pen: Pen, r: DecorationRun): void {
	var R = r.shapes,
		bg = R.bg!;
	var U = Geometry.composeAll(
		r.settings.shapeSloped ? Geometry.identity : Geometry.rotate(-r.angle),
		Geometry.scale(R.width / bg.size.x, R.height / bg.size.y),
		Geometry.shift(Geometry.mul(-1, bg.anchor))
	);
	pen.within(U, function (p) {
		p.path(bg.shape.backgroundPath(p.specialRect())!);
	});
}

/**
 * The persistent precomputation of the state initial of text along path (pgflibrarydecorations.text.code.tex 50-100):
 * the path is shortened by the right indent; with fit to path, the rest without the left indent and the width of the
 * text is divided among the spaces (stretching spaces) or among the gaps between the characters (Divide, in sp: a
 * text without a space or with one character divides by zero, where TeX stops), and a text longer than the path is not
 * fitted; otherwise the left indent places the text at the left, at the right, or in the middle of the rest.
 */
/** @spec InitialiseText */
function initialiseText(r: DecorationRun): void {
	/** @branch InitialiseText[run] */
	var s = r.settings,
		t = r.text;
	var items = s.textItems();
	var first = s.textLeftIndent,
		fit = s.textFit,
		stretch = s.textStretch;
	r.shortenTo(r.pathLength - s.textRightIndent);
	var x = 0,
		spaces = 0;
	items.forEach(function (item) {
		x += item.width;
		if (item.space) {
			spaces++;
		}
	});
	var y = r.remaining;
	// (the shift of fit to path, after each box, or after each space with stretching spaces)
	var shift = 0;
	if (fit) {
		/** @branch InitialiseText[if Λ.decoTextFit] */
		var n = stretch ? spaces : items.length - 1;
		if (n === 0) {
			throw divisionByZero("text along path fitted to the path, with " + (stretch ? "no space" : "one character"));
		}
		shift = divide(y - first - x, n);
		// (a text longer than the path is not fitted: \ifdim, pgflibrarydecorations.text.code.tex 76)
		if (TikzUtil.compareDimensions(shift, 0) < 0) {
			/** @branch InitialiseText[if Sp(shift) < 0] */
			shift = 0;
		}
	} else {
		var align = s.textAlign();
		if (align === "right") {
			/** @branch InitialiseText[if Name(Λ.decoTextAlign) = "right"] */
			first = y - x;
		} else if (align === "center") {
			/** @branch InitialiseText[if Name(Λ.decoTextAlign) = "center"] */
			first = (y - x - first) / 2 + first;
		}
	}
	// (each box centered at the place half its width ahead, then the shift of fit to path after it: the states before
	// typeset, typeset, after typeset and shift, 108-140)
	startText(
		t,
		first,
		0,
		items.map(function (item) {
			return {
				before: item.width / 2,
				draw: function (T) {
					item.draw(Geometry.compose(T, Geometry.shift({x: -item.width / 2, y: 0})));
				},
				after: item.width / 2 + (item.space || !stretch ? shift : 0)
			};
		})
	);
}

/**
 * The persistent precomputation of the state setup of text effects along path (tikzlibrarydecorations.text.code.tex
 * 505-617): each character takes half the width of its node before it and half after it; scale text to path scales
 * the widths and the nodes by the length of the path over the width of the text (\pgfmathdivide); else fit text to path
 * spreads the widths between the first and the last characters over the rest of the path; else the alignment moves the
 * text right by the rest of the path (none when the text is longer), or by half of it with center. A path that path
 * from text made is as long as the text, where none of them changes a width.
 */
/** @spec InitialiseTextEffects */
function initialiseTextEffects(r: DecorationRun): void {
	var s = r.settings,
		e = s.textEffects();
	var chars = e.characters,
		n = chars.length;
	var pre = chars.map((c) => c.width / 2),
		post = chars.map((c) => c.width / 2);
	var width = chars.reduce((w, c) => w + c.width, 0),
		L = r.remaining,
		factor = 1;
	if (e.scale) {
		if (width === 0) {
			throw divisionByZero("text effects along path scaled to the path, with a text of no width");
		}
		factor = L / width;
		pre = pre.map((w) => w * factor);
		post = post.map((w) => w * factor);
	} else if (e.fit && n > 0) {
		// (the first character stays at the start and the last at the end: the widths between them are scaled)
		var ends = post[0] + pre[n - 1];
		if (TikzUtil.sameDimension(width - ends, 0)) {
			throw divisionByZero("text effects along path fitted to the path, with one character");
		}
		var k = (L - ends) / (width - ends);
		pre = pre.map((w, i) => (i > 0 ? w * k : w));
		post = post.map((w, i) => (i < n - 1 ? w * k : w));
	} else if (n > 0) {
		var rest = TikzUtil.maxDimension(0, L - width);
		var align = s.textAlign();
		if (align === "center") {
			pre[0] += rest / 2;
			post[n - 1] += rest / 2;
		} else if (align === "right") {
			pre[0] += rest;
		}
	}
	startText(
		r.text,
		0,
		e.repeat,
		chars.map(function (c, i) {
			return {
				before: pre[i],
				draw: function (T) {
					c.draw(T, factor);
				},
				after: post[i]
			};
		})
	);
}

/**
 * StartText(first, repeat, units): the registers of a text placed along a path, with its units, the distance before
 * the first, and the repeats.
 */
/** @spec StartText */
function startText(t: TextRegisters, first: number, repeat: number, units: TextUnit[]): void {
	Object.assign(t, {units: units, next: 0, unit: undefined, first: first, repeat: repeat});
}

/**
 * The persistent precomputation of the state scan of a text along a path (\pgf@lib@dec@text@scanchar,
 * pgflibrarydecorations.text.code.tex 179-195, 108-111; the state scan, tikzlibrarydecorations.text.code.tex
 * 654-671): the next unit; after the last one, the first again while the text repeats (each time one repeat less, -1
 * never ends), else none, whose distance before it, 16383pt, the next state does not reach (the state final).
 */
/** @spec ScanText */
function scanText(r: DecorationRun): void {
	var t = r.text;
	if (t.next >= t.units.length && t.repeat !== 0 && t.units.length > 0) {
		t.repeat--;
		t.next = 0;
	}
	t.unit = t.next < t.units.length ? t.units[t.next++] : undefined;
}

/**
 * The patterns of the fractal decorations (pgflibrarydecorations.fractals.code.tex 14-61): the points that replace an
 * input segment of length d, as fractions of d along it and to its left, each reached by a line (L) or a move (M), with
 * the fractions of PGF (.33333 in the Koch curve type 1, .3333 in the others).
 */
const FRACTALS: Record<string, ["L" | "M", number, number][]> = {
	"Koch curve type 1": [
		["L", 0.33333, 0],
		["L", 0.33333, 0.33333],
		["L", 0.66666, 0.33333],
		["L", 0.66666, 0],
		["L", 1, 0]
	],
	"Koch curve type 2": [
		["L", 0.25, 0],
		["L", 0.25, 0.25],
		["L", 0.5, 0.25],
		["L", 0.5, 0],
		["L", 0.5, -0.25],
		["L", 0.75, -0.25],
		["L", 0.75, 0],
		["L", 1, 0]
	],
	"Koch snowflake": [
		["L", 0.3333, 0],
		["L", 0.5, 0.2886751347],
		["L", 0.6666, 0],
		["L", 1, 0]
	],
	"Cantor set": [
		["L", 0.3333, 0],
		["M", 0.6666, 0],
		["L", 1, 0]
	]
};

/**
 * TextAlong(initialise): a decoration that places the units of a text along its path (text along path, text effects
 * along path): initialise makes them, then the distance before the first, and for each unit the distance before it,
 * its drawing, and the distance after it (the states of pgflibrarydecorations.text.code.tex 103-140 and
 * tikzlibrarydecorations.text.code.tex 650-679).
 */
function textAlong(initialise: (r: DecorationRun) => void): Decoration {
	return {
		initial: "initial",
		states: {
			"initial": {
				options: function () {
					return [
						{kind: "width", width: 0},
						{kind: "nextState", nextState: "first"},
						{kind: "persistentPre", persistentPre: initialise}
					];
				}
			},
			"first": {
				options: function () {
					return [
						{
							kind: "readWidth",
							readWidth: function (q) {
								return q.text.first;
							}
						},
						{kind: "nextState", nextState: "scan"}
					];
				}
			},
			"scan": {
				options: function () {
					return [
						{kind: "width", width: 0},
						{kind: "nextState", nextState: "before"},
						{kind: "persistentPre", persistentPre: scanText}
					];
				}
			},
			"before": {
				options: function () {
					return [
						{
							kind: "readWidth",
							readWidth: function (q) {
								return q.text.unit !== undefined ? q.text.unit.before : 16383;
							}
						},
						{kind: "nextState", nextState: "draw"}
					];
				}
			},
			"draw": {
				options: function () {
					return [
						{kind: "width", width: 0},
						{kind: "nextState", nextState: "after"}
					];
				},
				code: function (pen, r) {
					r.text.unit!.draw(pen.T);
				}
			},
			"after": {
				options: function () {
					return [
						{
							kind: "readWidth",
							readWidth: function (q) {
								return q.text.unit!.after;
							}
						},
						{kind: "nextState", nextState: "scan"}
					];
				}
			},
			"final": {}
		}
	};
}

/**
 * Fractal(kind): a fractal decoration: one state of the width of the rest of the input segment, d, which draws the
 * pattern of the kind scaled by d (\pgfdecoratedinputsegmentremainingdistance).
 */
function fractal(kind: string): Decoration {
	return {
		initial: "init",
		states: {
			"init": {
				options: function (r) {
					return [{kind: "width", width: r.segRemaining}];
				},
				code: function (pen, r) {
					var d = r.segRemaining;
					FRACTALS[kind].forEach(function (s) {
						var p = {x: s[1] * d, y: s[2] * d};
						if (s[0] === "L") {
							pen.lineto(p);
						} else {
							pen.moveto(p);
						}
					});
				}
			}
		}
	};
}

/** The error of a run that does not move along the path. */
function stalled(): TexError {
	return error("the decoration does not move along the path (its states have no width)");
}

/**
 * A width that the automaton always tells from 0 (for the 1sp of TeX that a state of markings moves: a width that
 * rounds to 1sp may lie next to a rest that rounds to the same sp): a state of this width before the end of the path
 * is not the end.
 */
var STEP = 2 * SP;

/** Bézier point of a curve at the time t, with the two points of the last step of de Casteljau (q0, q1). */
function curveAt(c: Cubic, t: number): {p: Point; q0: Point; q1: Point} {
	var s = 1 - t;
	var mix = function (u: Point, v: Point): Point {
		return {x: s * u.x + t * v.x, y: s * u.y + t * v.y};
	};
	var p01 = mix(c[0], c[1]),
		p12 = mix(c[1], c[2]),
		p23 = mix(c[2], c[3]);
	var q0 = mix(p01, p12),
		q1 = mix(p12, p23);
	return {p: mix(q0, q1), q0: q0, q1: q1};
}

/**
 * The angle from p to q in degrees (\pgfmathanglebetweenpoints, pgfmoduledecorations.code.tex 1267: the atan2 of
 * pgfmath, Geometry.angle, so that a segment of length 0 has the angle 90).
 */
function angleBetween(p: Point, q: Point): number {
	return Geometry.angle(Geometry.sub(q, p));
}

/**
 * The length of a curve, as PGF measures it: halves of the curve until the chord of a piece is less than 1pt in x
 * and in y, the sum of their chords (\pgf@decorate@curvelength, pgfmoduledecorations.code.tex 1843-1962).
 */
function curveLength(c: Cubic): number {
	var piece = function (q: Cubic): number {
		var dx = Math.abs(q[3].x - q[0].x),
			dy = Math.abs(q[3].y - q[0].y);
		// (the chord within 1pt as dimensions, 1882-1892)
		return Geometry.within({x: dx, y: dy}, 1) ? Math.hypot(dx, dy) : halves(q);
	};
	var halves = function (q: Cubic): number {
		var h = Geometry.cubicSplit(q, 0.5);
		return piece(h[0]) + piece(h[1]);
	};
	return halves(c);
}

/**
 * The input segments of a decorated path (\pgf@decorate@parsesoftpath, pgfmoduledecorations.code.tex 1609-1810): a
 * path that is one move is a line to the point that lineFrom gives (the decoration's, else 0.0001pt along x:
 * \pgf@decorate@path@check@moveto, 614-629); of several moves in a row only the last is kept, and a move at the end
 * is dropped; a path that does not start with a move starts at the last point of the path before it (existingLast),
 * and its close paths before its first move close to the last move of that path (existingMove). Two ends close the
 * list.
 */
function inputSegments(
	path: PathData,
	existingLast: Point,
	existingMove: Point,
	lineFrom: ((p: Point) => Point) | undefined = undefined
): {list: InputSegment[]; total: number; first: Point; last: Point} {
	var segs = path;
	if (segs.length === 1 && segs[0].op === "M") {
		var p = segs[0].p;
		segs = [segs[0], {op: "L", p: lineFrom !== undefined ? lineFrom(p) : {x: p.x + 0.0001, y: p.y}}];
	}
	var list: InputSegment[] = [];
	var total = 0;
	var lastParsed = existingLast,
		lastNonMove: Point = Geometry.origin,
		lastMove = existingMove;
	var queued: InputSegment | undefined = undefined;
	var first: Point | undefined = undefined;
	var add = function (s: InputSegment): void {
		if (queued !== undefined) {
			var q = queued;
			queued = undefined;
			add(q);
		}
		if (first === undefined) {
			first = s.first;
		}
		list.push(s);
	};
	var line = function (kind: "lineto" | "closepath", p: Point): void {
		var len = Geometry.len(Geometry.sub(p, lastParsed));
		total += len;
		var d = Geometry.sub(p, lastParsed);
		// (the supports, so that the line as a curve has equal times for equal distances)
		add({
			kind: kind,
			length: len,
			first: lastParsed,
			a: Geometry.add(lastParsed, Geometry.mul(0.333333, d)),
			b: Geometry.add(lastParsed, Geometry.mul(0.666666, d)),
			last: p
		});
		lastParsed = lastNonMove = p;
	};
	for (var i = 0; i < segs.length; i++) {
		var s = segs[i];
		switch (s.op) {
			case "M":
				queued = {kind: "moveto", length: 0, first: s.p, a: s.p, b: s.p, last: s.p};
				lastParsed = lastMove = s.p;
				break;
			case "L":
				line("lineto", s.p);
				break;
			case "C":
				var c: Cubic = [lastParsed, s.c1, s.c2, s.p];
				var len = curveLength(c);
				total += len;
				add({kind: "curveto", length: len, first: lastParsed, a: s.c1, b: s.c2, last: s.p});
				lastParsed = lastNonMove = s.p;
				break;
			case "Z":
				line("closepath", lastMove);
				break;
		}
	}
	var end: InputSegment = {
		kind: "lineto",
		length: 0,
		first: lastParsed,
		a: lastParsed,
		b: lastParsed,
		last: lastParsed,
		end: true
	};
	list.push(end, end);
	return {list: list, total: total, first: first ?? existingLast, last: lastNonMove};
}

/**
 * ReverseInputSegments(list): the input segments of reverse path (\pgf@decorate@inputsegmentobjects@reverse,
 * pgfmoduledecorations.code.tex 1964-2087): in the reverse order, each from its end to its start (a curve with its
 * supports exchanged), a move to the end of the first one of each subpath; a closed subpath stays closed: its
 * closepath becomes a line, and the segment before the move a closepath (a curve stays a curve, and its closepath
 * comes at the move, from the end of the subpath to the move, with the length of the closepath, as PGF makes it).
 * The two ends of the list stay at its end.
 */
function reverseInputSegments(list: InputSegment[]): InputSegment[] {
	var objs = list.slice(0, list.length - 2).reverse();
	var out: InputSegment[] = [];
	var moveWaiting = true,
		closeWaiting = false,
		closeLength = 0;
	var last: Point = Geometry.origin;
	for (var k = 0; k < objs.length; k++) {
		var s = objs[k],
			next = objs[k + 1];
		if (s.kind === "moveto") {
			if (closeWaiting) {
				out.push({kind: "closepath", length: closeLength, first: last, a: last, b: s.first, last: s.first});
				closeWaiting = false;
			}
			moveWaiting = true;
			continue;
		}
		if (moveWaiting) {
			out.push({kind: "moveto", length: 0, first: s.last, a: s.last, b: s.last, last: s.last});
			moveWaiting = false;
		}
		if (s.kind === "curveto") {
			out.push({kind: "curveto", length: s.length, first: s.last, a: s.b, b: s.a, last: s.first});
		} else {
			if (s.kind === "closepath") {
				closeWaiting = true;
				closeLength = s.length;
			}
			var kind: InputSegmentKind = "lineto";
			if (next !== undefined && next.kind === "moveto" && closeWaiting) {
				kind = "closepath";
				closeWaiting = false;
			}
			out.push({kind: kind, length: s.length, first: s.last, a: s.b, b: s.a, last: s.first});
		}
		last = s.first;
	}
	return out.concat(list.slice(list.length - 2));
}

/**
 * The pen of the code of a state: paths in the coordinates of the place on the decorated path (T: the transformation
 * to the input segment and the segment transformation), appended to the output in the canvas coordinates.
 */
export class Pen {
	run: DecorationRun;
	T: Transform;

	constructor(run: DecorationRun, T: Transform) {
		this.run = run;
		this.T = T;
	}

	/** The pieces of the constructions of the path (PathConstruction), in the coordinates of the pen, put out. */
	private put(pieces: Piece[]): void {
		var T = this.T,
			run = this.run;
		Piece.map(function (p) {
			return Geometry.apply(T, p);
		}, pieces).forEach(function (x) {
			run.put(x);
		});
	}

	moveto(p: Point): void {
		this.put([Piece.move(p)]);
	}
	lineto(p: Point): void {
		this.put([Piece.line(p)]);
	}
	curveto(c1: Point, c2: Point, p: Point): void {
		this.put([Piece.curve(c1, c2, p)]);
	}
	close(): void {
		this.put([Piece.close()]);
	}

	/** Whether \pgfpathrectangle makes a rectangle as \pgf@specialrect in the coordinates of the pen (SpecialRect). */
	specialRect(): boolean {
		return specialRect(this.T, this.run.settings.cornerRadius);
	}

	/** The current point of the output, in the coordinates of the pen. */
	current(): Point {
		return Geometry.apply(Geometry.inverse(this.T), this.run.currentPoint());
	}

	/**
	 * A sine or cosine curve from the current point by the vector v (\pgfpathsine and \pgfpathcosine: the controls are
	 * fractions of v, mapped by the linear part of T from the current point, pgfcorepathconstruct.code.tex 1331-1368).
	 */
	sine(v: Point, cosine: boolean): void {
		var o = this.current();
		var c1 = cosine ? {x: 0.362 * v.x, y: 0} : {x: 0.326 * v.x, y: 0.512 * v.y};
		var c2 = cosine ? {x: 0.674 * v.x, y: 0.488 * v.y} : {x: 0.638 * v.x, y: v.y};
		this.curveto(Geometry.add(o, c1), Geometry.add(o, c2), Geometry.add(o, v));
	}

	/** An arc from the current point, from the angle a to b of the radius r (\pgfpatharc). */
	arc(a: number, b: number, r: number): void {
		var o = this.current();
		var center = Geometry.sub(o, Geometry.polar(a, r));
		this.put(circleArc(center, r, a, b));
	}

	/** A rectangle from the corner p of the size d (\pgfpathrectangle, as it makes it in the coordinates of the pen). */
	rectangle(p: Point, d: Point): void {
		this.put(Piece.rectangle(p, Geometry.add(p, d), this.specialRect()));
	}

	/** The pieces of a path that the constructions made, in the coordinates of the pen. */
	path(pieces: Piece[]): void {
		this.put(pieces);
	}

	/** f with the pen in the coordinates of T ∘ U (a transformation in a group of the code of a state). */
	within(U: Transform, f: (pen: Pen) => void): void {
		f(new Pen(this.run, Geometry.compose(this.T, U)));
	}

	/** A point of the canvas in the coordinates of the pen (\pgfpointdecoratedpathlast and the others). */
	local(p: Point): Point {
		return Geometry.apply(Geometry.inverse(this.T), p);
	}
}

/**
 * A run of the automaton over a decorated path (\pgfdecoration … \endpgfdecoration and \pgfmetadecoration): its
 * input segments, the registers that the decorations read, and the output path.
 */
export class DecorationRun {
	settings: DecorationSettings;
	private out: Segment[];
	private list: InputSegment[];
	private index: number;
	total: number;
	private totalFirst: Point;
	private totalLast: Point;
	// (\pgf@decorated@remainingdistance: the distance to the end of the whole path)
	private globalRemaining: number;
	// the registers of the section that a decoration decorates (\pgfdecoratedpathlength, …remainingdistance,
	// …completeddistance). The fields that placeAfter restores are private, or readonly where the decorations read them
	// (the run writes those by Object.assign)
	pathLength: number;
	readonly remaining: number;
	readonly completed: number;
	pathFirst: Point;
	pathLast: Point;
	// the current input segment (\pgfdecoratedinputsegment…) and its kinds
	readonly segment: InputSegment;
	private nextSegment: InputSegment;
	readonly segRemaining: number;
	private segCompleted: number;
	private time: number;
	readonly angle: number;
	private angleToNext: number;
	private isClosepath: boolean;
	// whether a move came before the current input segment (\pgfdecorationpreviousinputsegment is moveto: 1231-1242)
	readonly afterMove: boolean;
	hasCorners: boolean;
	// the segment transformation of the next section (\pgf@decorate@additionaltransform: set by the keys and by the
	// states of a meta-decoration, and reset after each section, 820)
	segmentTransform: SegmentTransform;
	// the registers of the decoration markings (the marks of the keys, \pgf@lib@dec@mark@marks)
	marks: MarkRegisters;
	// the registers of the decoration shape backgrounds
	shapes: ShapeRegisters;
	// the registers of the decoration text along path
	text: TextRegisters;
	private distanceToMove: number;
	private repeat: number;
	// the last point of the path before the decorated one (the current point before the output)
	private existingLast: Point;
	// whether placeAfter looks ahead (its moves are not put out)
	private lookingAhead: boolean;

	constructor(
		path: PathData,
		existingLast: Point,
		existingMove: Point,
		settings: DecorationSettings,
		lineFrom: ((p: Point) => Point) | undefined = undefined
	) {
		this.settings = settings;
		this.out = [];
		this.existingLast = existingLast;
		this.lookingAhead = false;
		var parsed = inputSegments(path, existingLast, existingMove, lineFrom);
		// (the first and the last points of a reversed path are those of the reversed path, its last and first: PGF
		// keeps those of the path as it is written, 668-676, so that a decoration ends with a line back to the end of
		// that path; section 38, issue-reverse-path-ends)
		var reverse = settings.reversePath;
		this.list = reverse ? reverseInputSegments(parsed.list) : parsed.list;
		this.total = parsed.total;
		this.totalFirst = reverse ? parsed.last : parsed.first;
		this.totalLast = reverse ? parsed.first : parsed.last;
		this.globalRemaining = this.total;
		this.pathLength = this.remaining = this.total;
		this.completed = 0;
		this.pathFirst = this.totalFirst;
		this.pathLast = this.totalLast;
		this.index = 0;
		this.segment = this.list[0];
		this.nextSegment = this.list[0];
		this.segRemaining = this.segCompleted = 0;
		this.time = 0;
		this.angle = this.angleToNext = 0;
		this.isClosepath = false;
		this.afterMove = false;
		this.hasCorners = settings.hasCorners;
		this.segmentTransform = settings.transform;
		this.marks = {
			queue: settings.marks.slice(),
			width: 0,
			code: undefined,
			next: "final",
			info: {sequenceNumber: 0, distanceFromStart: 0}
		};
		// (\pgf@lib@shapedecoration@initialise is 0pt before the first state, 148)
		this.shapes = {
			bg: undefined,
			initialise: 0,
			beforeShape: 0,
			afterShape: 0,
			sep: 0,
			betweenBorders: false,
			evenlySpread: false,
			startWidth: 0,
			width: 0,
			widthChange: 0,
			initialHeight: 0,
			height: 0,
			heightChange: 0,
			specialWidth: 0
		};
		this.text = {units: [], next: 0, unit: undefined, first: 0, repeat: 0};
		this.distanceToMove = 0;
		this.repeat = -1;
		// (the first input segment: \pgf@decoration@endenv, 674-680)
		this.nextSegment = this.list[this.index++];
		this.processNext();
	}

	/** Whether the input segments are all used (\pgf@decorate@currentinputsegmentobjects is empty). */
	private done(): boolean {
		return this.index >= this.list.length;
	}

	/**
	 * A piece of the output (in the canvas), to the output of the settings when it is made (not while placeAfter
	 * looks ahead).
	 */
	put(x: Piece): void {
		this.out.push(x.s);
		if (!this.lookingAhead) {
			this.settings.output(x);
		}
	}

	/** The current point of the path (\pgf@path@lastx: of the output, or the end of the path before it). */
	currentPoint(): Point {
		for (var i = this.out.length - 1; i >= 0; i--) {
			var s = this.out[i];
			if (s.op !== "Z") {
				return s.p;
			}
		}
		return this.existingLast;
	}

	/** The points of a segment that the angles are measured on (a move or an end keeps those of the current one). */
	private anglePoints(s: InputSegment): InputSegment {
		return s.kind === "moveto" || s.end === true ? this.segment : s;
	}

	/** The next input segment becomes the current one (an end keeps the current one, marked as the end). */
	private take(): void {
		Object.assign(this, {segment: this.nextSegment.end === true ? {...this.segment, end: true} : this.nextSegment});
		this.nextSegment = this.done() ? this.nextSegment : this.list[this.index++];
		this.isClosepath = this.segment.kind === "closepath" && this.segment.end !== true;
	}

	/** \pgf@decorate@processnextinputsegmentobject (pgfmoduledecorations.code.tex 1230-1300). */
	private processNext(): void {
		this.take();
		Object.assign(this, {afterMove: this.segment.kind === "moveto" && this.segment.end !== true});
		if (this.afterMove) {
			this.put(Piece.move(this.segment.first));
			this.take();
		}
		// (a segment of no length has 0.05pt, as PGF has it)
		var len = this.segment.length;
		if (TikzUtil.sameDimension(len, 0)) {
			len = 0.05;
			Object.assign(this, {segment: {...this.segment, length: len}});
		}
		// (after the end of the input segments, the place is the end of the last one: a state that ends at the end of
		// the path, to the same sp, is at the end of its segment, as at a corner, section 38, issue-decoration-corner;
		// TikZ resets the place to the start of the last segment, \pgfdecoratedinputsegmentcompleteddistance0pt of
		// 1255, but its widths in sp end a few sp before the end, so that it does not reach it there)
		var atEnd = this.segment.end === true;
		Object.assign(this, {segRemaining: atEnd ? 0 : len});
		this.segCompleted = atEnd ? len : 0;
		this.time = atEnd ? 1 : 0;
		var s = this.anglePoints(this.segment);
		Object.assign(this, {angle: s.kind === "curveto" ? angleBetween(s.first, s.a) : angleBetween(s.first, s.last)});
		var n = this.anglePoints(this.nextSegment);
		this.angleToNext = (n.kind === "curveto" ? angleBetween(n.first, n.a) : angleBetween(n.first, n.last)) - this.angle;
	}

	/** The length of the current input segment (\pgfdecoratedinputsegmentlength). */
	get segLength(): number {
		return this.segment.length;
	}

	/** The transformation to the current place on the input segment (\pgf@decorate@transformtoinputsegment). */
	private toSegment(): Transform {
		var s = this.segment;
		if (s.kind === "curveto") {
			var c = curveAt([s.first, s.a, s.b, s.last], this.time);
			var u = Geometry.unit(Geometry.sub(c.q1, c.q0));
			return Geometry.compose(Geometry.shift(c.p), {a: u.x, b: u.y, c: -u.y, d: u.x, e: 0, f: 0});
		}
		// (the point at the completed distance toward the end, \pgfpointlineatdistance with its Unit: 1549-1554)
		var p = Geometry.add(s.first, Geometry.mul(this.segCompleted, Geometry.unit(Geometry.sub(s.last, s.first))));
		return Geometry.compose(Geometry.shift(p), Geometry.rotate(this.angle));
	}

	/** The pen of the code of a state at the current place (the segment transformation after the segment). */
	pen(): Pen {
		return new Pen(this, this.segmentTransform(this.toSegment()));
	}

	/** \pgf@decorate@movealongpath (1166-1211). */
	private moveAlongPath(d: number): void {
		this.distanceToMove = d;
		Object.assign(this, {completed: this.completed + d, remaining: this.remaining - d});
		for (;;) {
			this.segCompleted += this.distanceToMove;
			Object.assign(this, {segRemaining: this.segRemaining - this.distanceToMove});
			if (TikzUtil.compareDimensions(this.segRemaining, 0) > 0) {
				this.moveAlongSegment(this.distanceToMove);
				this.distanceToMove = 0;
				if (TikzUtil.compareDimensions(this.time, 1) > 0) {
					var t = this.time;
					this.processNext();
					this.time = t - 1;
					if (this.done()) {
						Object.assign(this, {remaining: 0});
					}
				}
				return;
			}
			this.distanceToMove = TikzUtil.maxDimension(0, -this.segRemaining);
			this.processNext();
			if (this.done()) {
				Object.assign(this, {remaining: 0});
				return;
			}
		}
	}

	/**
	 * The movement along a curve by the distance d: steps of the time from the current one, back and forth with halved
	 * steps, until the steps are 0 (in sp, as TeX halves them), adding the chords (\pgf@decorate@movealonginputsegment
	 * @curve, 1415-1504). On a line there is nothing to do (its place is its completed distance).
	 */
	private moveAlongSegment(d: number): void {
		var s = this.segment;
		if (s.kind !== "curveto" || TikzUtil.sameDimension(d, 0)) {
			return;
		}
		var c: Cubic = [s.first, s.a, s.b, s.last];
		var prev = curveAt(c, this.time).p;
		var t = this.time;
		var L = this.pathLength;
		// (the step of the time in sp: .03125pt, .015625pt, .00390625pt or .0009765625pt; the lengths compare as
		// dimensions, 1416-1482)
		var step =
			TikzUtil.compareDimensions(L, 128) < 0
				? 2048
				: TikzUtil.compareDimensions(L, 512) < 0
					? 1024
					: TikzUtil.compareDimensions(L, 2048) < 0
						? 256
						: 64;
		var dir = 1;
		var sum = 0;
		while (step !== 0) {
			t += (dir * step) / 65536;
			var q = curveAt(c, t).p;
			sum += dir * Geometry.len(Geometry.sub(q, prev));
			prev = q;
			if (dir * TikzUtil.compareDimensions(sum, d) > 0) {
				dir = -dir;
				step = Math.trunc(step / 2);
			}
		}
		this.time = t;
		var at = curveAt(c, t);
		Object.assign(this, {angle: angleBetween(at.q0, at.q1)});
	}

	/** The state goes to the state to, without its code (\pgf@decorate@if@redirect). */
	private switchTo(st: StateStep, to: string): void {
		st.state = to;
		this.repeat = -1;
		st.redirect = true;
	}

	/** The option width w of the state st: the state is final when the rest of the path is shorter than w (929-934). */
	private setWidth(st: StateStep, w: Width): void {
		st.width = w;
		if (
			!st.redirect &&
			(TikzUtil.compareDimensions(this.remaining, 0) <= 0 || TikzUtil.compareDimensions(this.remaining, w(this)) < 0)
		) {
			this.switchTo(st, "final");
		}
	}

	/** The options of a state, in order (\pgf@decorate@do@state and the keys of the automaton, 897-1057). */
	private applyOptions(opts: StateOption[], st: StateStep): void {
		for (var i = 0; i < opts.length; i++) {
			var o = opts[i];
			switch (o.kind) {
				case "width":
					this.setWidth(st, fixedWidth(o.width));
					break;
				case "readWidth":
					this.setWidth(st, o.readWidth);
					break;
				case "switchIfLessThan":
					if (
						!st.redirect &&
						(TikzUtil.compareDimensions(this.remaining, 0) <= 0 ||
							TikzUtil.compareDimensions(this.remaining, o.switchIfLessThan) < 0)
					) {
						this.switchTo(st, o.to);
					}
					break;
				case "switchIfInputSegmentLessThan":
					if (!st.redirect && TikzUtil.compareDimensions(this.segRemaining, o.switchIfInputSegmentLessThan) < 0) {
						this.switchTo(st, o.to);
					}
					break;
				case "nextState":
					st.next = o.nextState;
					break;
				case "repeatState":
					if (this.repeat === -1) {
						this.repeat = o.repeatState;
					}
					break;
				case "persistentPre":
					st.pre = o.persistentPre;
					break;
				case "persistentPost":
					st.post = o.persistentPost;
					break;
				case "ifInputSegmentIsClosepath":
					if (this.isClosepath) {
						this.applyOptions(o.ifInputSegmentIsClosepath, st);
					}
					break;
				case "autoEndOnLength":
					this.autoEnd(o.autoEndOnLength, st);
					break;
				case "autoCornerOnLength":
					this.autoCorner(o.autoCornerOnLength, st);
					break;
				default:
					throw unknownKind(o);
			}
		}
	}

	/** auto end on length (\pgf@decorate@auto@end, 963-998). */
	private autoEnd(x: number, st: StateStep): void {
		if (st.redirect) {
			return;
		}
		if (this.isClosepath) {
			if (TikzUtil.compareDimensions(x, this.remaining) < 0) {
				if (TikzUtil.compareDimensions(x, this.segRemaining) >= 0) {
					this.put(Piece.close());
					this.moveAlongPath(this.segRemaining);
					this.switchTo(st, st.state);
				}
			} else {
				this.put(Piece.close());
				st.width = fixedWidth(this.remaining);
				this.switchTo(st, "final");
			}
		} else if (TikzUtil.compareDimensions(x, this.remaining) >= 0) {
			this.pen().lineto({x: this.remaining, y: 0});
			st.width = fixedWidth(this.remaining);
			this.switchTo(st, "final");
		}
	}

	/** auto corner on length (\pgf@decorate@auto@corner, 1000-1018): the state again after the corner. */
	private autoCorner(x: number, st: StateStep): void {
		if (this.hasCorners && !st.redirect && TikzUtil.compareDimensions(x, this.segRemaining) >= 0) {
			this.pen().lineto({x: this.segRemaining, y: 0});
			this.moveAlongPath(this.segRemaining);
			this.switchTo(st, st.state);
		}
	}

	/** \pgf@decorate@run (889-933): the states up to final. */
	private runStates(dec: Decoration): void {
		var state = dec.initial;
		var farthest = this.completed,
			still = 0;
		while (state !== "final") {
			if (TikzUtil.compareDimensions(farthest, this.completed) < 0) {
				farthest = this.completed;
				still = 0;
			} else if (++still > STALLED_STATES) {
				throw stalled();
			}
			var decl = dec.states[state];
			if (decl === undefined) {
				throw illegalState("the decoration has no state " + state);
			}
			var st: StateStep = {state: state, next: state, width: fixedWidth(0), redirect: false};
			this.applyOptions(decl.options !== undefined ? decl.options(this) : [], st);
			if (st.redirect) {
				state = st.state;
				continue;
			}
			if (st.pre !== undefined) {
				st.pre(this);
			}
			if (decl.code !== undefined) {
				decl.code(this.pen(), this);
			}
			if (st.post !== undefined) {
				st.post(this);
			}
			this.moveAlongPath(st.width(this));
			if (this.repeat > 0) {
				this.repeat--;
			} else {
				this.repeat = -1;
				state = st.next;
			}
		}
	}

	/**
	 * Invoke(dec, distance) (\pgf@decorate@invoke, 732-831): the decoration over the next section of the path, up to
	 * distance (at most the rest of the path), with the segment transformation of the run, which is then reset.
	 */
	invoke(dec: Decoration, distance: number): void {
		// (a section is not shorter than 0: TikZ takes a negative distance, when pre length and post length are longer
		// than the path, and moves back along a curve; section 38, issue-decoration-negative-section)
		var L = TikzUtil.maxDimension(0, TikzUtil.minDimension(distance, this.globalRemaining));
		this.globalRemaining -= L;
		this.pathLength = L;
		Object.assign(this, {remaining: L, completed: 0});
		this.runStates(dec);
		// (the end of the section, and then the place there, after the rest of the section along the path, on a line
		// too: TikZ moves only along a curve, and only on its input segment, so on a line its next section starts at
		// the place of the last state (\pgf@decorate@movealonginputsegment@line, 1411); section 38,
		// issue-decoration-section-end)
		this.pathLast =
			TikzUtil.compareDimensions(this.globalRemaining, 1) < 0 ? this.totalLast : this.placeAfter(this.remaining);
		var fin = dec.states["final"];
		if (fin !== undefined && fin.code !== undefined) {
			fin.code(this.pen(), this);
		}
		this.moveAlongPath(this.remaining);
		this.segmentTransform = noSegmentTransform;
		this.pathFirst = this.pathLast;
	}

	/**
	 * The section ends at the length L from here: the remaining distance and the length of the section are L (a
	 * decoration that shortens its path, as text along path by its right indent, pgflibrarydecorations.text.code.tex 50-60).
	 */
	shortenTo(L: number): void {
		Object.assign(this, {remaining: L});
		this.pathLength = L;
	}

	/** The place at the distance d along the path from the current one, by the movement of MoveAlongPath. */
	private placeAfter(d: number): Point {
		var self = this,
			now = this.position();
		// (the registers are restored after the look-ahead; its moves go to a copy of the output, and are not put out)
		return TikzUtil.withFields<RunPosition, Point>(
			now,
			function (c) {
				Object.assign(self, c);
			},
			{...now, out: this.out.slice(), lookingAhead: true},
			function () {
				self.moveAlongPath(d);
				return self.done() ? self.totalLast : Geometry.apply(self.toSegment(), Geometry.origin);
			}
		);
	}

	/** The registers that the movement changes, the output and whether the run looks ahead, as they are now. */
	private position(): RunPosition {
		return {
			index: this.index,
			segment: this.segment,
			nextSegment: this.nextSegment,
			segRemaining: this.segRemaining,
			segCompleted: this.segCompleted,
			time: this.time,
			angle: this.angle,
			angleToNext: this.angleToNext,
			isClosepath: this.isClosepath,
			afterMove: this.afterMove,
			completed: this.completed,
			remaining: this.remaining,
			out: this.out,
			lookingAhead: this.lookingAhead
		};
	}

	/** The rest of the whole path (\pgf@decorated@remainingdistance, \pgfmetadecoratedremainingdistance). */
	get rest(): number {
		return this.globalRemaining;
	}

	/**
	 * RunMeta(meta) (\endpgfmetadecoration 552-600, \pgf@metadecoration@run 1080-1142): the states of the
	 * meta-decoration up to final, each invoking its decoration (moveto when its code names none) over its width; the
	 * state final invokes its decoration over the rest. A width, or a switch, longer than the rest goes to the state.
	 */
	/** @spec RunMeta */
	runMeta(meta: MetaDecoration): void {
		/** @branch RunMeta[run] */
		var state = meta.initial;
		var nearest = this.globalRemaining,
			still = 0;
		while (state !== "final") {
			if (TikzUtil.compareDimensions(this.globalRemaining, nearest) < 0) {
				nearest = this.globalRemaining;
				still = 0;
			} else if (++still > STALLED_STATES) {
				throw stalled();
			}
			var decl = meta.states[state];
			if (decl === undefined) {
				throw illegalState("the meta-decoration has no state " + state);
			}
			var st: StateStep = {state: state, next: state, width: fixedWidth(0), redirect: false};
			var opts = decl.options !== undefined ? decl.options(this) : [];
			for (var i = 0; i < opts.length; i++) {
				var o = opts[i];
				switch (o.kind) {
					case "width":
						st.width = fixedWidth(o.width);
						this.metaSwitch(st, TikzUtil.compareDimensions(this.globalRemaining, st.width(this)) < 0, "final");
						break;
					case "readWidth":
						st.width = o.readWidth;
						this.metaSwitch(st, TikzUtil.compareDimensions(this.globalRemaining, st.width(this)) < 0, "final");
						break;
					case "switchIfLessThan":
						this.metaSwitch(st, TikzUtil.compareDimensions(this.globalRemaining, o.switchIfLessThan) < 0, o.to);
						break;
					case "switchIfInputSegmentLessThan":
						this.metaSwitch(
							st,
							TikzUtil.compareDimensions(this.segRemaining, o.switchIfInputSegmentLessThan) < 0,
							o.to
						);
						break;
					case "nextState":
						st.next = o.nextState;
						break;
					default:
						// (the other options of the states of the decorations are not options of a meta-decoration)
						break;
				}
			}
			if (st.redirect) {
				/** @branch RunMeta[if s.redirect] */
				state = st.state;
				continue;
			}
			this.invoke(decoration(decl.code !== undefined ? decl.code(this) : undefined), st.width(this));
			state = st.next;
		}
		var fin = meta.states["final"];
		this.invoke(
			decoration(fin !== undefined && fin.code !== undefined ? fin.code(this) : undefined),
			this.globalRemaining
		);
	}

	/** A switch of a state of a meta-decoration (\pgf@metadecoration@switch@if, 1151-1160): the first one counts. */
	private metaSwitch(st: StateStep, when: boolean, to: string): void {
		if (!st.redirect && when) {
			st.state = to;
			st.redirect = true;
		}
	}
}

/** The decorations of the module and of the libraries (the path morphing ones, and mindmap), by their names. */
export const DECORATIONS = new NameTable(
	"decoration",
	new Map(
		Object.entries<Decoration>({
			// (pgfmoduledecorations.code.tex 2118-2145)
			"lineto": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							return [
								{kind: "switchIfInputSegmentLessThan", switchIfInputSegmentLessThan: r.remaining, to: "input segment"},
								{kind: "width", width: r.remaining}
							];
						}
					},
					"input segment": {
						options: function (r) {
							return [
								{kind: "width", width: r.segLength},
								{kind: "nextState", nextState: "initial"}
							];
						},
						code: function (pen) {
							pen.lineto(pen.local(pen.run.segment.last));
						}
					},
					"final": {
						code: function (pen, r) {
							pen.lineto(pen.local(r.pathLast));
						}
					}
				}
			},
			"moveto": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							return [{kind: "width", width: r.remaining}];
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			"curveto": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							return [{kind: "width", width: r.segLength / 100}];
						},
						code: function (pen) {
							pen.lineto(Geometry.origin);
						}
					},
					"final": {
						code: function (pen, r) {
							pen.lineto(pen.local(r.pathLast));
						}
					}
				}
			},
			// (the path morphing decorations, pgflibrarydecorations.pathmorphing.code.tex: zigzag 30-56, saw 64-78, random
			// steps 87-103, bent 133-149, snake 162-212, coil 214-260, bumps 271-292)
			"zigzag": {
				initial: "up from center",
				states: {
					"up from center": {
						options: function (r) {
							return [
								{kind: "width", width: 0.5 * r.settings.segmentLength},
								{kind: "nextState", nextState: "big down"}
							];
						},
						code: function (pen, r) {
							pen.lineto({x: 0.25 * r.settings.segmentLength, y: r.settings.amplitude});
						}
					},
					"big down": zigzagHalf(-1, "big up"),
					"big up": zigzagHalf(1, "big down"),
					"center finish": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen) {
							pen.lineto(Geometry.origin);
						}
					},
					"final": {
						code: function (pen, r) {
							pen.lineto(pen.local(r.pathLast));
						}
					}
				}
			},
			"saw": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "autoEndOnLength", autoEndOnLength: L},
								{kind: "autoCornerOnLength", autoCornerOnLength: L},
								{kind: "width", width: L}
							];
						},
						code: function (pen, r) {
							var L = r.settings.segmentLength;
							pen.lineto({x: L, y: r.settings.amplitude});
							pen.lineto({x: L, y: 0});
						}
					},
					"final": {}
				}
			},
			"random steps": {
				initial: "start",
				states: {
					"start": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "step"},
								{
									kind: "persistentPre",
									persistentPre: function (r) {
										r.hasCorners = true;
									}
								}
							];
						}
					},
					"step": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "autoEndOnLength", autoEndOnLength: 1.5 * L},
								{kind: "autoCornerOnLength", autoCornerOnLength: 1.5 * L},
								{kind: "width", width: L}
							];
						},
						code: function (pen, r) {
							var A = r.settings.amplitude;
							// (\pgfpointadd{\pgfpoint{L}{0pt}}{\pgfpoint{rand*A}{rand*A}}: x first)
							var x = r.settings.rand() * A,
								y = r.settings.rand() * A;
							pen.lineto({x: r.settings.segmentLength + x, y: y});
						}
					},
					"final": {}
				}
			},
			"bent": {
				initial: "bent",
				states: {
					"bent": {
						options: function (r) {
							return [{kind: "width", width: r.segRemaining}];
						},
						code: function (pen, r) {
							var d = r.segRemaining,
								a = r.settings.aspect,
								A = r.settings.amplitude;
							pen.curveto({x: a * d, y: A}, {x: d - a * d, y: A}, {x: d, y: 0});
						}
					},
					"final": {}
				}
			},
			"coil": {
				initial: "coil",
				states: {
					"coil": {
						options: function (r) {
							var s = r.settings;
							return [
								{
									kind: "switchIfLessThan",
									switchIfLessThan: 1.5 * s.segmentLength + 2 * s.aspect * s.amplitude,
									to: "last"
								},
								{kind: "width", width: s.segmentLength}
							];
						},
						code: function (pen, r) {
							coil(pen, r.settings, COIL.length);
						}
					},
					"last": {
						options: function (r) {
							var s = r.settings;
							return [
								{kind: "width", width: 0.5 * s.segmentLength + 2 * s.aspect * s.amplitude},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen, r) {
							coil(pen, r.settings, 2);
						}
					},
					"final": {
						code: function (pen, r) {
							pen.lineto(pen.local(r.pathLast));
						}
					}
				}
			},
			"bumps": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "autoEndOnLength", autoEndOnLength: 0.51 * L},
								{kind: "autoCornerOnLength", autoCornerOnLength: 0.51 * L},
								{kind: "width", width: 0.5 * L}
							];
						},
						code: function (pen, r) {
							var L = r.settings.segmentLength,
								A = r.settings.amplitude;
							pen.curveto({x: 0, y: 0.555 * A}, {x: 0.11125 * L, y: A}, {x: 0.25 * L, y: A});
							pen.curveto({x: 0.38875 * L, y: A}, {x: 0.5 * L, y: 0.5 * A}, {x: 0.5 * L, y: 0});
						}
					},
					"final": {
						code: function (pen, r) {
							pen.lineto(pen.local(r.pathLast));
						}
					}
				}
			},
			"snake": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "switchIfLessThan", switchIfLessThan: 0.625 * L, to: "final"},
								{kind: "width", width: 0.3125 * L},
								{kind: "nextState", nextState: "down"}
							];
						},
						code: function (pen, r) {
							var L = r.settings.segmentLength,
								A = r.settings.amplitude;
							pen.curveto({x: 0.125 * L, y: 0}, {x: 0.1875 * L, y: A}, {x: 0.3125 * L, y: A});
						}
					},
					"down": snakeHalf(-1, "end down", "up"),
					"up": snakeHalf(1, "end up", "down"),
					"end down": snakeEnd(1),
					"end up": snakeEnd(-1),
					"final": {
						code: function (pen, r) {
							pen.lineto(pen.local(r.pathLast));
						}
					}
				}
			},
			// (the path replacing decorations, pgflibrarydecorations.pathreplacing.code.tex: ticks 35-48, expanding waves 56-84,
			// waves 88-104, border 110-130, brace 140-183, show path construction 189-213)
			"ticks": {
				initial: "ticks",
				states: {
					"ticks": {
						options: function (r) {
							return [{kind: "width", width: r.settings.segmentLength}];
						},
						code: function (pen, r) {
							tick(pen, r.settings.amplitude);
						}
					},
					"final": {
						code: function (pen, r) {
							tick(pen, r.settings.amplitude);
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			"expanding waves": {
				initial: "initial",
				states: {
					"initial": {
						options: function (r) {
							return [
								{kind: "width", width: r.settings.segmentLength},
								{kind: "nextState", nextState: "wave"}
							];
						}
					},
					"wave": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "switchIfLessThan", switchIfLessThan: L, to: "last"},
								{kind: "width", width: L}
							];
						},
						code: function (pen, r) {
							wave(pen, r.settings.angle, r.completed);
						}
					},
					"last": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen, r) {
							wave(pen, r.settings.angle, r.completed);
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			"waves": {
				initial: "wave",
				states: {
					"wave": {
						options: function (r) {
							return [{kind: "width", width: r.settings.segmentLength}];
						},
						code: function (pen, r) {
							pen.within(Geometry.shift({x: r.settings.segmentLength, y: 0}), function (p) {
								wave(p, r.settings.angle, r.settings.startRadius);
							});
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			"border": {
				initial: "tick",
				states: {
					"tick": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "switchIfLessThan", switchIfLessThan: L, to: "last"},
								{kind: "width", width: L}
							];
						},
						code: function (pen, r) {
							borderTick(pen, r.settings);
						}
					},
					"last": {
						options: function (r) {
							return [
								{kind: "width", width: r.settings.amplitude},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen, r) {
							borderTick(pen, r.settings);
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			"brace": {
				initial: "brace",
				states: {
					"brace": {
						options: function (r) {
							return [
								{kind: "width", width: r.remaining},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen, r) {
							brace(pen, r.remaining, r.settings);
						}
					},
					"final": {}
				}
			},
			"show path construction": {
				initial: "check for moveto",
				states: {
					"check for moveto": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "segment"},
								{
									kind: "persistentPre",
									persistentPre: function (r) {
										if (r.afterMove) {
											r.settings.inputSegmentCode("moveto", segmentPoints(r));
										}
									}
								}
							];
						}
					},
					"segment": {
						options: function (r) {
							return [
								{kind: "width", width: r.segRemaining},
								{kind: "nextState", nextState: "check for moveto"},
								{
									kind: "persistentPre",
									persistentPre: function (q) {
										q.settings.inputSegmentCode(q.segment.kind, segmentPoints(q));
									}
								}
							];
						}
					},
					"final": {
						code: function (pen, r) {
							// (the end of the input segments has no code: \pgfdecoratedinputsegmentlastcode is not defined)
							if (r.segment.end !== true) {
								r.settings.inputSegmentCode(r.segment.kind, segmentPoints(r));
							}
						}
					}
				}
			},
			// (pgflibrarydecorations.markings.code.tex 48-109: each mark is placed by skipper, which moves to STEP before its
			// distance, and main, which moves STEP and runs its code)
			"markings": {
				initial: "init",
				states: {
					"init": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{
									kind: "persistentPre",
									persistentPre: function (r) {
										r.marks.info = {sequenceNumber: 0, distanceFromStart: 0};
									}
								},
								{kind: "nextState", nextState: "pre"}
							];
						}
					},
					"pre": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "persistentPre", persistentPre: nextMark},
								{kind: "nextState", nextState: "skipper"}
							];
						}
					},
					"skipper": {
						options: function (r) {
							return [
								{kind: "width", width: r.marks.width - r.completed - STEP},
								{kind: "nextState", nextState: r.marks.next}
							];
						}
					},
					"main": {
						options: function () {
							return [
								{kind: "width", width: STEP},
								{kind: "nextState", nextState: "pre"},
								{
									kind: "persistentPre",
									persistentPre: function (r) {
										r.marks.info = {sequenceNumber: r.marks.info.sequenceNumber + 1, distanceFromStart: r.marks.width};
									}
								}
							];
						},
						code: function (pen, r) {
							r.marks.code!(pen.T, r.marks.info);
							var connect = r.settings.markConnection;
							if (connect !== undefined) {
								var ends = connect(pen.T);
								pen.lineto(pen.local(ends.left));
								pen.moveto(pen.local(ends.right));
							}
						}
					},
					"final": {
						code: function (pen, r) {
							var last = pen.local(r.pathLast);
							if (r.settings.markConnection === undefined) {
								pen.moveto(last);
							} else {
								pen.lineto(last);
							}
						}
					}
				}
			},
			// (pgflibrarydecorations.footprints.code.tex 21-42: a foot every half stride, the left one and the right one
			// mirrored)
			"footprints": {
				initial: "left",
				states: {
					"left": {
						options: function (r) {
							return [
								{kind: "width", width: r.settings.strideLength / 2},
								{kind: "nextState", nextState: "right"}
							];
						},
						code: function (pen, r) {
							foot(pen, r.settings, false);
						}
					},
					"right": {
						options: function (r) {
							return [
								{kind: "width", width: r.settings.strideLength / 2},
								{kind: "nextState", nextState: "left"}
							];
						},
						code: function (pen, r) {
							foot(pen, r.settings, true);
						}
					}
				}
			},
			// (pgflibrarydecorations.shapes.code.tex 59-89: a triangle every segment length, pointing along the path, of the
			// shape start width and height; a last one where the rest is not shorter than its width, then a move to the end)
			"triangles": {
				initial: "init",
				states: {
					"init": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "triangle"}
							];
						}
					},
					"triangle": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "switchIfLessThan", switchIfLessThan: L, to: "last"},
								{kind: "width", width: L}
							];
						},
						code: function (pen, r) {
							figure(pen, r.settings, "triangle");
						}
					},
					"last": {
						options: function (r) {
							return [
								{kind: "switchIfLessThan", switchIfLessThan: r.settings.shapeStartWidth, to: "skip"},
								{kind: "width", width: r.remaining},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen, r) {
							figure(pen, r.settings, "triangle");
						}
					},
					"skip": {
						options: function (r) {
							return [{kind: "width", width: r.remaining}];
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			// (pgflibrarydecorations.shapes.code.tex 96-122: a cross every segment length, of the shape start width and height,
			// and one at the rest, then a move to the end)
			"crosses": {
				initial: "init",
				states: {
					"init": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "crosses"}
							];
						}
					},
					"crosses": {
						options: function (r) {
							var L = r.settings.segmentLength;
							return [
								{kind: "switchIfLessThan", switchIfLessThan: L, to: "last"},
								{kind: "width", width: L}
							];
						},
						code: function (pen, r) {
							figure(pen, r.settings, "cross");
						}
					},
					"last": {
						options: function (r) {
							return [{kind: "width", width: r.remaining}];
						},
						code: function (pen, r) {
							figure(pen, r.settings, "cross");
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			// (pgflibrarydecorations.shapes.code.tex 150-452: the background path of a shape, then the sep, again; the widths
			// before and after a shape are half its width when the sep is between borders; each width is read when the state
			// moves, after its persistent computation, as PGF reads its text: Width)
			"shape backgrounds": {
				initial: "initialise",
				states: {
					"initialise": {
						options: function () {
							return [
								{
									kind: "readWidth",
									readWidth: function (q) {
										return q.shapes.initialise;
									}
								},
								{kind: "nextState", nextState: "shape"},
								{kind: "persistentPre", persistentPre: initialiseShapes}
							];
						}
					},
					"before shape": {
						options: function () {
							return [
								{
									kind: "readWidth",
									readWidth: function (q) {
										return q.shapes.beforeShape - SP;
									}
								},
								{kind: "nextState", nextState: "shape"},
								{kind: "persistentPre", persistentPre: beforeShape}
							];
						}
					},
					"shape": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "after shape"}
							];
						},
						code: drawShapeBackground
					},
					"after shape": {
						options: function () {
							return [
								{
									kind: "readWidth",
									readWidth: function (q) {
										return q.shapes.afterShape - SP;
									}
								},
								{kind: "nextState", nextState: "sep"},
								{
									kind: "persistentPre",
									persistentPre: function (r) {
										r.shapes.afterShape = r.shapes.betweenBorders ? r.shapes.width / 2 : 0;
									}
								}
							];
						}
					},
					"sep": {
						options: function (r) {
							return [
								{kind: "width", width: r.shapes.sep},
								{kind: "nextState", nextState: "before shape"},
								{
									kind: "persistentPre",
									persistentPre: function (q) {
										q.shapes.beforeShape = 0;
									}
								}
							];
						}
					},
					"final": {
						code: function (pen, r) {
							pen.moveto(pen.local(r.pathLast));
						}
					}
				}
			},
			// (pgflibrarydecorations.text.code.tex 49-140: a box for each character, centered at the place half its width
			// ahead, then the shift of fit to path; the path itself is not drawn)
			"text along path": textAlong(initialiseText),
			// (tikzlibrarydecorations.text.code.tex 650-679: a node for each character, between its widths before and
			// after it; the path itself is not drawn; a path of one point is the line of path from text)
			"text effects along path": {
				...textAlong(initialiseTextEffects),
				lineFrom: function (s) {
					return s.textEffects().lineFrom;
				}
			},
			// (pgflibrarydecorations.fractals.code.tex 14-61)
			"Koch curve type 1": fractal("Koch curve type 1"),
			"Koch curve type 2": fractal("Koch curve type 2"),
			"Koch snowflake": fractal("Koch snowflake"),
			"Cantor set": fractal("Cantor set"),
			// (tikzlibrarymindmap.code.tex 19-96)
			"circle connection bar": {
				initial: "initial",
				states: {
					"initial": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "bar"}
							];
						},
						code: function (pen, r) {
							var rs = r.settings.startRadius;
							pen.within(Geometry.shift({x: -rs, y: 0}), function (p) {
								flare(p, rs, r.settings);
							});
						}
					},
					"bar": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "end"}
							];
						},
						code: function (pen, r) {
							var rs = r.settings.startRadius,
								re = r.settings.endRadius,
								a = r.settings.amplitude;
							pen.rectangle({x: 0.5 * rs, y: -0.5 * a}, {x: r.remaining - 0.5 * re - 0.5 * rs, y: a});
						}
					},
					"end": {
						options: function () {
							return [
								{kind: "width", width: 0},
								{kind: "nextState", nextState: "final"}
							];
						},
						code: function (pen, r) {
							var re = r.settings.endRadius;
							var U = Geometry.composeAll(
								Geometry.shift({x: r.remaining, y: 0}),
								Geometry.scale(-1, 1),
								Geometry.shift({x: -re, y: 0})
							);
							pen.within(U, function (p) {
								flare(p, re, r.settings);
							});
						}
					}
				}
			}
		})
	)
);

/**
 * The next mark of markings (\pgf@lib@dec@domark and \pgf@lib@dec@dobetweenmark, pgflibrarydecorations.markings.code.tex
 * 111-139): its distance, its code and the state main; without one, the state final. A mark between positions whose
 * end is before its start is passed; otherwise it stays, from its start plus its step. A step that is not longer than
 * 0 is an error: TikZ places the same mark again without end (section 38, issue-mark-step).
 */
function nextMark(r: DecorationRun): void {
	var m = r.marks;
	m.width = 0;
	for (;;) {
		var mark = m.queue.shift();
		if (mark === undefined) {
			m.next = "final";
			return;
		}
		var start = markDistance(mark.positions[0], r.pathLength);
		if (mark.between) {
			var end = markDistance(mark.positions[1], r.pathLength);
			if (TikzUtil.compareDimensions(end, start) < 0) {
				continue;
			}
			var step = markDistance(mark.positions[2], r.pathLength);
			if (TikzUtil.compareDimensions(step, 0) <= 0) {
				throw error("the step of the marks between positions is not positive");
			}
			m.queue.unshift({
				between: true,
				positions: [
					{v: start + step, u: true},
					{v: end, u: true},
					{v: step, u: true}
				],
				code: mark.code
			});
		}
		m.width = start;
		m.code = mark.code;
		m.next = "main";
		return;
	}
}

/**
 * The distance of a position of a mark on the path of the length L (\pgf@lib@dec@parsenum, 141-157): with a unit, the
 * distance from the start, or from the end if it is negative; without a unit, the fraction of L, or from the end.
 */
function markDistance(p: MarkPosition, L: number): number {
	var d = p.u ? p.v : p.v * L;
	return TikzUtil.compareDimensions(p.v, 0) < 0 ? L + d : d;
}

/**
 * The feet of footprints by the names of foot of: the transformation of the foot and its path, in SVG path data
 * (\pgf@lib@foot@of@bird, …felis silvestris, …human, pgflibrarydecorations.footprints.code.tex 81-226). The foot gnome
 * of PGF is not here: its coordinates come from a logo under the LGPL whose author is unknown (61-62), which this
 * project does not take (section 38, issue-unknown-names).
 */
const FEET = new NameTable(
	"foot",
	new Map(
		Object.entries<{T: Transform; path: string}>({
			"bird": {
				T: {a: 0, b: 0.11, c: 0.11, d: 0, e: 0.37, f: 0.52},
				path: "M -.886 1.652 C -.4632 2.669 -.5092 4.3712 -.4512 5.6734 C -.4374 5.9842 -.3182 6.0686 -.2484 5.644 C -.0534 4.459 .087 3.0132 .5206 1.8464 C .714 1.326 .692 1.416 1.0864 1.759 C 1.7662 2.3504 2.665 3.1756 3.2028 4.02 C 3.4708 4.4408 3.4258 4.0814 3.3366 3.8708 C 2.9068 2.8562 .8502 .645 .4808 -.0864 C .0808 -.8788 .1664 -2.1246 .0024 -2.7868 C -.172 -3.4908 -.2726 -3.704 -.3812 -2.9558 C -.5316 -1.9202 -.88 -.256 -1.332 .128 C -1.716 .4542 -3.7928 2.3136 -4.5044 3.3524 C -4.7618 3.728 -4.709 3.7864 -4.4212 3.5818 C -3.4844 2.9162 -2.6164 1.654 -1.454 1.3886 C -1.0876 1.305 -1.0296 1.3066 -.886 1.652 Z"
			},
			"felis silvestris": {
				T: {a: 0, b: 0.1, c: 0.1, d: 0, e: 0.48, f: 0.5},
				path: "M 2.7312 -1.992 C 1.8716 -1.4226 2.1404 .0436 .9202 .0436 C -.1146 .0436 -.7386 .0178 -1.319 -1.0288 C -1.7922 -1.8822 -2.072 -1.5488 -2.9638 -1.968 C -3.9244 -2.4198 -4.4394 -3.348 -4.1136 -4.041 C -3.3862 -5.5882 -1.6156 -3.83 -1.1684 -4.312 C -.5806 -4.9454 .5032 -4.8822 1.1748 -4.2878 C 1.5822 -3.9272 2.6524 -5.0652 3.3506 -4.1066 C 3.839 -3.4356 3.1192 -2.249 2.7312 -1.992 Z M 5.0576 .4996 C 4.6056 .6536 4.0596 .2516 3.8382 -.398 C 3.6168 -1.0478 3.8038 -1.6996 4.2558 -1.8536 C 4.7078 -2.0076 5.2538 -1.6056 5.4752 -.9558 C 5.6966 -.3062 5.5096 .3456 5.0576 .4996 Z M 3.1212 3.5542 C 2.5874 3.6726 1.975 3.1756 1.7538 2.4442 C 1.5324 1.7128 1.7858 1.0238 2.3196 .9052 C 2.8534 .7868 3.4658 1.2838 3.6872 2.0152 C 3.9084 2.7466 3.655 3.4358 3.1212 3.5542 Z M -.6182 5.0456 C -1.2132 5.0456 -1.6956 4.3104 -1.6956 3.4038 C -1.6956 2.4972 -1.2132 1.7618 -.6182 1.7618 C -.0232 1.7618 .4592 2.4972 .4592 3.4038 C .4592 4.3104 -.0232 5.0456 -.6182 5.0456 Z M -4.1176 1.8248 C -4.6334 1.7534 -4.9806 1.0312 -4.8928 .212 C -4.8052 -.6072 -4.3158 -1.2136 -3.8 -1.1422 C -3.2842 -1.0708 -2.9372 -.3486 -3.0248 .4706 C -3.1126 1.2898 -3.6018 1.8962 -4.1176 1.8248 Z"
			},
			"human": {
				T: {a: 0, b: 0.5, c: 0.5, d: 0, e: 0.48, f: 0.2},
				path: "M .20175 -.72633 C .16314 -.88194 .07386 -1.0167 -.08385 -1.0167 C -.24153 -1.0167 -.36942 -.84897 -.36942 -.72633 C -.36942 -.60372 -.32505 -.54825 -.27633 -.51192 C -.23937 -.48435 -.17031 -.46539 -.10611 -.40323 C -.04191 -.3411 .00495 -.27783 .00495 -.14787 C .00495 -.01794 -.08526 .12648 -.22194 .22467 C -.35862 .32286 -.40863 .50226 -.32703 .5979 C -.24543 .69354 -.00564 .66543 .17172 .53484 C .34908 .40422 .39363 .27192 .37416 .10971 C .35472 -.0525 .26736 -.46203 .20175 -.72633 Z M -.27138 1.01451 C -.21198 1.01451 -.1638 .94509 -.1638 .8595 C -.1638 .77388 -.21198 .70446 -.27138 .70446 C -.33078 .70446 -.37896 .77388 -.37896 .8595 C -.37896 .94509 -.33078 1.01451 -.27138 1.01451 Z M -.05769 .90573 C -.01659 .90573 .01674 .86445 .01674 .81354 C .01674 .7626 -.01659 .72132 -.05769 .72132 C -.09879 .72132 -.13209 .7626 -.13209 .81354 C -.13209 .86445 -.09879 .90573 -.05769 .90573 Z M .10497 .81636 C .14214 .81096 .16722 .77193 .16104 .72918 C .15483 .68646 .11964 .65619 .08247 .66159 C .0453 .66699 .02019 .70602 .0264 .74874 C .03261 .79149 .0678 .82176 .10497 .81636 Z M .24054 .70842 C .27513 .70842 .30318 .67686 .30318 .63795 C .30318 .59904 .27513 .56751 .24054 .56751 C .20598 .56751 .17793 .59904 .17793 .63795 C .17793 .67686 .20598 .70842 .24054 .70842 Z M .35973 .57501 C .3918 .57501 .41781 .54852 .41781 .51585 C .41781 .48318 .3918 .45669 .35973 .45669 C .32769 .45669 .30168 .48318 .30168 .51585 C .30168 .54852 .32769 .57501 .35973 .57501 Z"
			}
		})
	)
);

/**
 * A foot of footprints at the current place (21-42): shifted by half the foot sep to the left (mirrored for the right
 * foot), scaled by the foot length, turned by the foot angle. A name without a foot is UnknownName, as the other names
 * looked up in a table (TikZ draws nothing, as its macro is \relax; section 38, issue-unknown-names).
 */
/** @spec Foot */
function foot(pen: Pen, s: DecorationSettings, right: boolean): void {
	/** @branch Foot[run] */
	var kind = FEET.get(s.footOf());
	var U = Geometry.composeAll(
		Geometry.scale(1, right ? -1 : 1),
		Geometry.shift({x: 0, y: s.footSep / 2}),
		Geometry.scale(s.footLength, s.footLength),
		Geometry.rotate(s.footAngle),
		kind.T
	);
	var pieces = SvgPath.read(kind.path, Geometry.origin, Geometry.origin);
	pen.within(U, function (p) {
		pieces.forEach(function (piece) {
			switch (piece.op) {
				case "M":
					p.moveto(piece.p);
					break;
				case "L":
					p.lineto(piece.p);
					break;
				case "C":
					p.curveto(piece.c1, piece.c2, piece.p);
					break;
				case "Z":
					p.close();
					break;
			}
		});
	});
}

/** A tick of ticks, across the path at the current place (37-38). */
function tick(pen: Pen, A: number): void {
	pen.moveto({x: 0, y: A});
	pen.lineto({x: 0, y: -A});
}

/** A wave of expanding waves and waves: the arc of the radius r about (−r, 0), from the angle a to −a (65-68). */
function wave(pen: Pen, a: number, r: number): void {
	pen.moveto(Geometry.add({x: -r, y: 0}, Geometry.polar(a, r)));
	pen.arc(a, -a, r);
}

/** A tick of border, from the path at the angle (116-117). */
function borderTick(pen: Pen, s: DecorationSettings): void {
	pen.moveto(Geometry.origin);
	pen.lineto(Geometry.polar(s.angle, s.amplitude));
}

/**
 * Brace(d): the brace over the distance d (144-181): its tip at the aspect of d, the curves of the half widths yc and
 * xc on the two sides (a half of the side, or the amplitude when the side is longer than twice of it).
 */
/** @spec Brace */
function brace(pen: Pen, d: number, s: DecorationSettings): void {
	/** @branch Brace[run] */
	var A = s.amplitude,
		tip = s.aspect * d;
	// (the sides compare with twice the amplitude as dimensions: \ifdim, pgflibrarydecorations.pathreplacing.code.tex
	// 145, 152)
	var yc =
		TikzUtil.compareDimensions(2 * A, tip) > 0
			? /** @branch Brace[if Sp(2A) > Sp(a·d)] */ 0.5 * tip
			: /** @branch Brace[else of if Sp(2A) > Sp(a·d)] */ A;
	var xc =
		TikzUtil.compareDimensions(-2 * A, tip - d) < 0
			? /** @branch Brace[if Sp(−2A) < Sp(a·d − d)] */ -0.5 * (tip - d)
			: /** @branch Brace[else of if Sp(−2A) < Sp(a·d − d)] */ A;
	pen.moveto(Geometry.origin);
	pen.curveto({x: 0.15 * yc, y: 0.3 * A}, {x: 0.5 * yc, y: 0.5 * A}, {x: yc, y: 0.5 * A});
	pen.within(Geometry.shift({x: tip, y: 0}), function (p) {
		p.lineto({x: -yc, y: 0.5 * A});
		p.curveto({x: -0.5 * yc, y: 0.5 * A}, {x: -0.15 * yc, y: 0.7 * A}, {x: 0, y: A});
		p.curveto({x: 0.15 * xc, y: 0.7 * A}, {x: 0.5 * xc, y: 0.5 * A}, {x: xc, y: 0.5 * A});
	});
	pen.within(Geometry.shift({x: d, y: 0}), function (p) {
		p.lineto({x: -xc, y: 0.5 * A});
		p.curveto({x: -0.5 * xc, y: 0.5 * A}, {x: -0.15 * xc, y: 0.3 * A}, Geometry.origin);
	});
}

/** The points of the current input segment, for its code (\pgf@lib@decoraions@installinputsegmentpoints, 228-233). */
function segmentPoints(r: DecorationRun): InputSegmentPoints {
	var s = r.segment;
	return {first: s.first, last: s.last, supporta: s.a, supportb: s.b};
}

/** The states big down and big up of zigzag (36-47): to the other side, or to the center at the end. */
function zigzagHalf(sign: number, next: string): DecorationState {
	return {
		options: function (r) {
			var L = r.settings.segmentLength;
			return [
				{kind: "switchIfLessThan", switchIfLessThan: 0.5 * L, to: "center finish"},
				{kind: "width", width: 0.5 * L},
				{kind: "nextState", nextState: next}
			];
		},
		code: function (pen, r) {
			pen.lineto({x: 0.25 * r.settings.segmentLength, y: sign * r.settings.amplitude});
		}
	};
}

/**
 * The points of a turn of coil (\pgfpoint@oncoil, 255-261): (u, v, k) is (u·aspect·A + k·L/12, v·A); each row is a
 * curve, of the controls and the end.
 */
var COIL: [number, number, number][][] = [
	[
		[0, 0.555, 1],
		[0.445, 1, 2],
		[1, 1, 3]
	],
	[
		[1.555, 1, 4],
		[2, 0.555, 5],
		[2, 0, 6]
	],
	[
		[2, -0.555, 7],
		[1.555, -1, 8],
		[1, -1, 9]
	],
	[
		[0.445, -1, 10],
		[0, -0.555, 11],
		[0, 0, 12]
	]
];

/** Coil(n): the first n curves of a turn of coil. */
/** @spec Coil */
function coil(pen: Pen, s: DecorationSettings, n: number): void {
	/** @branch Coil[run] */
	var at = function (c: [number, number, number]): Point {
		return {x: c[0] * s.aspect * s.amplitude + c[2] * 0.083333333333 * s.segmentLength, y: c[1] * s.amplitude};
	};
	for (var i = 0; i < n; i++) {
		pen.curveto(at(COIL[i][0]), at(COIL[i][1]), at(COIL[i][2]));
	}
}

/** The states down and up of snake: a cosine and a sine of a quarter of the segment each (174-189). */
function snakeHalf(sign: number, end: string, next: string): DecorationState {
	return {
		options: function (r) {
			var L = r.settings.segmentLength;
			return [
				{kind: "switchIfLessThan", switchIfLessThan: 0.8125 * L, to: end},
				{kind: "width", width: 0.5 * L},
				{kind: "nextState", nextState: next}
			];
		},
		code: function (pen, r) {
			var v = {x: 0.25 * r.settings.segmentLength, y: sign * r.settings.amplitude};
			pen.sine(v, true);
			pen.sine(v, false);
		}
	};
}

/** The states end down and end up of snake (190-205): from the height y0 back to the path. */
function snakeEnd(sign: number): DecorationState {
	return {
		options: function (r) {
			return [
				{kind: "width", width: 0.3125 * r.settings.segmentLength},
				{kind: "nextState", nextState: "final"}
			];
		},
		code: function (pen, r) {
			var L = r.settings.segmentLength;
			pen.curveto({x: 0.125 * L, y: sign * r.settings.amplitude}, {x: 0.1875 * L, y: 0}, {x: 0.3125 * L, y: 0});
		}
	};
}

/**
 * The flare of the bar of mindmap at a circle of the radius r (the code of the states initial and end): an arc of the
 * circle, and the curves to the bar of the width amplitude.
 */
function flare(pen: Pen, r: number, s: DecorationSettings): void {
	var theta = s.angle,
		a = s.amplitude;
	pen.moveto(Geometry.polar(theta, r));
	pen.arc(theta, -theta, r);
	pen.curveto(
		Geometry.add(Geometry.polar(-theta, r), Geometry.polar(90 - theta, 0.25 * r)),
		{x: 1.25 * r, y: -0.5 * a},
		{x: 1.5 * r, y: -0.5 * a}
	);
	pen.lineto({x: 1.5 * r, y: 0.5 * a});
	pen.curveto(
		{x: 1.25 * r, y: 0.5 * a},
		Geometry.add(Geometry.polar(theta, r), Geometry.polar(theta - 90, 0.25 * r)),
		Geometry.polar(theta, r)
	);
	pen.close();
}

/**
 * The meta-decorations, by their names: tikz@internal of TikZ (pre over pre length, the decoration up to post length
 * before the end, post over the rest, each with the segment transformation of the keys: tikzlibrarydecorations.code.tex
 * 59-75) and straight zigzag (pgflibrarydecorations.pathmorphing.code.tex 106-120). A constant map of names: a name
 * that is not a meta-decoration is looked up in the table of the decorations, whose missing name is the error.
 * Decorate runs tikz@internal for pre length and post length.
 */
export const TIKZ_INTERNAL: MetaDecoration = {
	initial: "pre",
	states: {
		"pre": {
			options: function (r) {
				return [
					{kind: "width", width: r.settings.preLength},
					{kind: "nextState", nextState: "main"}
				];
			},
			code: function (r) {
				return withKeysTransform(r, r.settings.pre);
			}
		},
		"main": {
			options: function (r) {
				return [
					{kind: "width", width: r.rest - r.settings.postLength},
					{kind: "nextState", nextState: "final"}
				];
			},
			code: function (r) {
				return withKeysTransform(r, r.settings.name);
			}
		},
		"final": {
			code: function (r) {
				return withKeysTransform(r, r.settings.post);
			}
		}
	}
};
export const META_DECORATIONS = new Map(
	Object.entries<MetaDecoration>({
		"tikz@internal": TIKZ_INTERNAL,
		"straight zigzag": {
			initial: "line to",
			states: {
				"line to": {
					options: function (r) {
						return [
							{kind: "width", width: r.settings.metaSegmentLength},
							{kind: "nextState", nextState: "zigzag"}
						];
					},
					code: function () {
						return "curveto";
					}
				},
				"zigzag": {
					options: function (r) {
						return [
							{kind: "width", width: r.settings.metaSegmentLength},
							{kind: "nextState", nextState: "line to"}
						];
					},
					code: function () {
						return "zigzag";
					}
				},
				"final": {
					code: function () {
						return "curveto";
					}
				}
			}
		}
	})
);

/** The decoration of a state of tikz@internal, with the segment transformation of the keys (\tikz@dec@trans). */
function withKeysTransform(r: DecorationRun, name: string): string {
	r.segmentTransform = r.settings.transform;
	return name;
}

/**
 * Decoration(n): the decoration of the name n, looked up in the table of the decorations (UnknownName for another);
 * moveto when a state of a meta-decoration names none (\pgf@decorate@invoke 736-739).
 */
/** @spec Decoration */
export function decoration(n: string | undefined): Decoration {
	/** @branch Decoration[run] */
	return DECORATIONS.get(n ?? "moveto");
}

export const Decorations = {
	/** The length of the path, as the decorations measure it (\pgf@decorate@totalpathlength). */
	length: function (path: PathData): number {
		return inputSegments(path, Geometry.origin, Geometry.origin).total;
	}
};
