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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.arrows.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the sizes and the points of the shapes single arrow, double
 *    arrow and arrow box, in the numbers of JavaScript, with their anchors on one outline of each shape
 *    (OutlineShape.ts); the points of the three on their borders moved out by the outer xsep and ysep as PGF moves them.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes of the library shapes.arrows (pgflibraryshapes.arrows.code.tex; section 28 of the specification).

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {SHAPE_KEY_DECLARATIONS} from "../../../util/tikz/ShapeKeyDeclarations.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import {
	boxOf,
	compassAround,
	compassName,
	compassOf,
	halfSizes,
	isSide,
	minimumHalf,
	minimumHalfSizes,
	minimumScale,
	outerSep,
	outerSeps,
	planAroundText,
	textCenter
} from "../NodeShapes.js";
import type {ArrowLength, ShapeInput, ShapePlan} from "../NodeShapes.js";
import {Outlines} from "./Outline.js";
import {RAD, borderFrame, cot, polygonGeometry, turn} from "./OutlineShape.js";
import type {AnchorEntries, Corner, CornerPoints} from "./OutlineShape.js";

/** The keys of the head of a single or a double arrow. */
interface ArrowHead {
	readonly tipAngle: number;
	readonly extend: number;
	readonly indent: number;
}

/**
 * ArrowPoints(input, head, tips): the points of the upper half of the head of an arrow along the x axis, from the
 * center, and the frame turned by the border rotation (single arrow 25-169, double arrow 563-783): the half sizes of
 * the text box with the inner seps and half the line width; the head of the half width Y + extend, widened to the
 * minimum width by one scale of Y, the extend and the length Y·cot(tip angle/2) of the tip; and the half length xa of
 * the shaft, which the total length that the arrow gives (lengths of the shaft and of the tips) widens to the minimum
 * height. The outer seps along the
 * arrow and across it (32-92): the outer xsep and ysep, swapped at 90 and 270, and both the larger with shape border
 * uses incircle.
 */
function arrowPoints(input: ShapeInput, head: ArrowHead, tips: 1 | 2) {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		h = halfSizes(s, k);
	var f = borderFrame({x: h.x + input.lw / 2, y: h.y + input.lw / 2}, k);
	var o = outerSeps(k);
	var seps = f.incircle
		? {along: outerSep(k), across: outerSep(k)}
		: f.rotate === 90 || f.rotate === 270
			? {along: o.y, across: o.x}
			: {along: o.x, across: o.y};
	var c = cot(head.tipAngle / 2);
	// (the head of the half width Y + extend, widened to the minimum width by one scale of its parts)
	var gw = minimumScale(k, "minimumWidth", f.Y + head.extend);
	var ya = f.Y * gw,
		e = head.extend * gw,
		xb = f.Y * c * gw;
	// (the length along the arrow, with its heads kept, at least the minimum height)
	var xa = minimumHalf(k, "minimumHeight", f.X, tips === 1 ? xb / 2 : xb);
	// (the tip, the corner before it and the back of the head moved out by the outer sep along the arrow, 191-235)
	var points = headPoints(
		{x: xa + xb, y: 0},
		{x: xa - e * c, y: ya + e},
		{x: xa - e * c + head.indent, y: ya},
		{tipMiter: head.tipAngle / 2, headMiter: headAngle(e, head.indent) / 2},
		seps.along,
		seps.along
	);
	return {turn: f.rotate, seps: seps, ...points, tail: {x: -xa, y: ya}};
}

/** The half angles of the outline of the head of an arrow at its tip and at the back of its head. */
interface HeadMiters {
	readonly tipMiter: number;
	readonly headMiter: number;
}

/**
 * The points of the upper half of the head of an arrow along the x axis, drawn and on the border (single arrow 191-235,
 * double arrow 727-772, arrow box 1211-1270 and 1416-1990): its tip moved out along the arrow by a·cosec(tip miter);
 * the back of the head along the miter of the shaft and the back, by a; the corner before the tip along the miter of
 * the back and the side of the tip (halfway between them), by b. Each corner by its own miter, as PGF moves it, so that
 * the backs of the two heads of a double arrow that pass each other are moved as in PGF (Offset would turn them).
 */
function headPoints(tip: Point, beforeTip: Point, head: Point, m: HeadMiters, a: number, b: number) {
	var beforeTipMiter = (90 - m.tipMiter + (2 * m.headMiter - 90)) / 2;
	var out = (p: Point, angle: number, miter: number, d: number): CornerPoints => ({
		drawn: p,
		border: Geometry.add(p, Geometry.polar(angle, d / Geometry.dir(miter).y))
	});
	return {
		tip: out(tip, 0, m.tipMiter, a),
		beforeTip: out(beforeTip, 180 - m.tipMiter - beforeTipMiter, beforeTipMiter, b),
		beforeHead: out(head, 180 - m.headMiter, m.headMiter, a)
	};
}

/**
 * ArrowShape(input, θ, corners, more): the plan of an arrow: the polygon of the named corners along the x axis from
 * the center, drawn and on the border, turned by θ about the center (Turn); with the compass on the border, the
 * anchors level with mid and base on it, and those that more gives from the named anchors.
 */
function arrowShape(
	input: ShapeInput,
	theta: number,
	corners: readonly Corner[],
	more: (named: ReadonlyMap<string, Point>) => AnchorEntries = () => []
): ShapePlan {
	var c = textCenter(input);
	var turned = corners.map(
		(k): Corner => ({name: k.name, drawn: turn(c, theta, k.drawn), border: turn(c, theta, k.border)})
	);
	return planAroundText(input.ex, polygonGeometry(c, turned, more), "on the outline");
}

/** The points of an arrow mirrored in the x axis. */
function flipY(p: CornerPoints): CornerPoints {
	return {drawn: {x: p.drawn.x, y: -p.drawn.y}, border: {x: p.border.x, y: -p.border.y}};
}

/** The points of an arrow mirrored in the y axis. */
function flipX(p: CornerPoints): CornerPoints {
	return {drawn: {x: -p.drawn.x, y: p.drawn.y}, border: {x: -p.border.x, y: p.border.y}};
}

/**
 * The declaration of single arrow (19-556): the polygon of its tip, the two corners of its head on each side and its
 * tail, turned by the border rotation; its anchors are those points on the border, the tip and the head moved out by
 * the outer sep along the arrow (headPoints) and the corners of the tail back along it by that and across it by the
 * outer sep across it (238-244), tail the middle of the two at the tail, the compass on its border and the anchors
 * level with mid and base.
 */
export function singleArrow(input: ShapeInput): ShapePlan {
	var k = input.keys;
	var a = arrowPoints(
		input,
		{
			tipAngle: k.get("singleArrowTipAngle"),
			extend: k.get("singleArrowHeadExtend"),
			indent: k.get("singleArrowHeadIndent")
		},
		1
	);
	var tail: CornerPoints = {drawn: a.tail, border: {x: a.tail.x - a.seps.along, y: a.tail.y + a.seps.across}};
	return arrowShape(
		input,
		a.turn,
		[
			{name: "tip", ...a.tip},
			{name: "before tip", ...a.beforeTip},
			{name: "before head", ...a.beforeHead},
			{name: "after tail", ...tail},
			{name: "before tail", ...flipY(tail)},
			{name: "after head", ...flipY(a.beforeHead)},
			{name: "after tip", ...flipY(a.beforeTip)}
		],
		(named) => [["tail", Outlines.middle(named.get("after tail")!, named.get("before tail")!)]]
	);
}

/**
 * The declaration of double arrow (558-1057): the polygon of its two tips, each with the two corners of its head on each
 * side, turned by the border rotation; its anchors are those points moved out by the outer sep along the arrow
 * (headPoints), the compass on its border and the anchors level with mid and base.
 */
export function doubleArrow(input: ShapeInput): ShapePlan {
	var k = input.keys;
	var a = arrowPoints(
		input,
		{
			tipAngle: k.get("doubleArrowTipAngle"),
			extend: k.get("doubleArrowHeadExtend"),
			indent: k.get("doubleArrowHeadIndent")
		},
		2
	);
	var both = (p: CornerPoints) => flipX(flipY(p));
	return arrowShape(input, a.turn, [
		{name: "tip 1", ...a.tip},
		{name: "before tip 1", ...a.beforeTip},
		{name: "before head 1", ...a.beforeHead},
		{name: "after head 2", ...flipX(a.beforeHead)},
		{name: "after tip 2", ...flipX(a.beforeTip)},
		{name: "tip 2", ...flipX(a.tip)},
		{name: "before tip 2", ...both(a.beforeTip)},
		{name: "before head 2", ...both(a.beforeHead)},
		{name: "after head 1", ...flipY(a.beforeHead)},
		{name: "after tip 1", ...flipY(a.beforeTip)}
	]);
}

/**
 * The sides of an arrow box in the order of its outline, clockwise from the east, each with the item of the key of its
 * arrow: the key of the place of its name in the declaration of arrow box arrows.
 */
const BOX_SIDES = compassAround("east", 1)
	.filter(isSide)
	.map(function ({name, d}) {
		var arrows = SHAPE_KEY_DECLARATIONS["arrow box arrows"];
		return {side: name, d: d, key: TikzUtil.tableItem(arrows.keys[arrows.names.indexOf(name)]!)};
	});

/** The names of the anchors of an arrow of an arrow box, from before it to after it ($ the name of its side). */
const ARROW_ANCHORS = [
	"before $ arrow",
	"before $ arrow head",
	"before $ arrow tip",
	"$ arrow tip",
	"after $ arrow tip",
	"after $ arrow head",
	"after $ arrow"
];

/**
 * The declaration of arrow box (1065-2356): the box of the half sizes of the text box with the inner seps (widened to the
 * minimum sizes), and on each side whose arrow has a length, from the border of the box with the outer seps or from the
 * center (1161-1203), an arrow: its shaft of the shaft width, its head of the head extend on each side, its tip of the
 * tip angle; its geometry (ArrowBoxGeometry); the levels on its outline.
 */
export function arrowBox(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		o = outerSeps(k);
	var half = minimumHalfSizes(halfSizes(s, k), k);
	var extent = (a: ArrowLength, out: number) =>
		!a.fromCenter && TikzUtil.compareDimensions(a.length, 0) > 0 ? a.length + out : a.length;
	// (the length of the arrow of each side from the center, from the half size of the box with the outer sep along the
	// side; none if it has no arrow, a length that \ifdim finds not above 0, 1065-1088)
	var lengths = BOX_SIDES.map(({d, key}) => extent(k.get(key), d.x !== 0 ? half.x + o.x : half.y + o.y));
	var w = k.get("arrowBoxShaftWidth") / 2,
		extend = k.get("arrowBoxHeadExtend"),
		tipAngle = k.get("arrowBoxTipAngle");
	return planAroundText(
		input.ex,
		arrowBoxGeometry(c, half, o, lengths, {
			w: w,
			by: w + extend,
			bx: cot(tipAngle / 2) * (w + extend),
			indent: k.get("arrowBoxHeadIndent"),
			tipMiter: tipAngle / 2,
			// (the angle between the shaft and the back of the head, halved: 90 without an indent, and on the side of the
			// indent, 1235-1250)
			headMiter: headAngle(extend, k.get("arrowBoxHeadIndent")) / 2
		}),
		"on the outline"
	);
}

/**
 * HeadAngle(e, i): the angle between the shaft and the back of the head of the extend e and the indent i: 90 without
 * an indent (1238-1250).
 */
function headAngle(extend: number, indent: number): number {
	var sign = TikzUtil.compareDimensions(indent, 0);
	return sign === 0 ? 90 : Math.atan(extend / indent) / RAD + (sign < 0 ? 180 : 0);
}

/**
 * The lengths of the arrows of an arrow box: half the shaft width w, the half width by of the head and the length bx of
 * its tip, the head indent, and the miters, the half angles of the outline at the tip and at the back of the head.
 */
interface ArrowBoxHead extends HeadMiters {
	readonly w: number;
	readonly by: number;
	readonly bx: number;
	readonly indent: number;
}

/**
 * ArrowBoxGeometry(c, half, o, lengths, head): the geometry of the arrow box of the half sizes of its box around c, with
 * an arrow of the length on each side that has one (BOX_SIDES). Its points, clockwise from the east, are each arrow and
 * the corner after it; each drawn (the background path, 1985-2179) and on the border (1356-1990), along the arrow by
 * the outer sep a along it and across it by the other b: the corners by each outer sep along its axis; the ends of the
 * shaft across by b; the head by a, but the corner before the tip by b (headPoints). The compass:
 * the corners, and the tips of the arrows, or the middles of the sides with the outer seps where there is no arrow, as
 * the anchors of the arrow that the side does not have (section 38, issue-arrow-box-anchors). The outline is the
 * polygon of the points on the border (\anchorborder, 2180-2356).
 */
function arrowBoxGeometry(c: Point, half: Point, o: Point, lengths: readonly number[], h: ArrowBoxHead) {
	// (the points of an arrow on the east side of the length E, from before it to after it, of the half size X of the box
	// along it, drawn and on the border; the other sides turn them)
	var eastArrow = function (E: number, X: number, a: number, b: number): CornerPoints[] {
		var head = headPoints({x: E, y: 0}, {x: E - h.bx, y: h.by}, {x: E - h.bx + h.indent, y: h.w}, h, a, b);
		var upper: CornerPoints[] = [
			{drawn: {x: X, y: h.w}, border: {x: X + a, y: h.w + b}},
			head.beforeHead,
			head.beforeTip
		];
		return [...upper, head.tip, ...upper.map(flipY).reverse()];
	};
	var at = (p: Point): Point => Geometry.add(c, p);
	// (the middle of the side d on the border: the anchors of an arrow that it does not have)
	var middle = (d: Point): Point => at({x: d.x * (half.x + o.x), y: d.y * (half.y + o.y)});
	var tips = new Map<string, Point>();
	var corners = BOX_SIDES.flatMap(function ({side, d}, j): Corner[] {
		var E = lengths[j]!;
		var [X, a, b] = d.x !== 0 ? [half.x, o.x, o.y] : [half.y, o.y, o.x];
		// (the east arrow turned to the side d, so that each arrow goes clockwise as the polygon)
		var toSide = (q: Point): Point => at({x: q.x * d.x - q.y * d.y, y: q.x * d.y + q.y * d.x});
		var arrow = (TikzUtil.compareDimensions(E, 0) > 0 ? eastArrow(E, X, a, b) : []).map(
			(p, i): Corner => ({
				name: ARROW_ANCHORS[i]!.replace("$", side),
				drawn: toSide(p.drawn),
				border: toSide(p.border)
			})
		);
		tips.set(side, arrow[3]?.border ?? middle(d));
		// (the corner after the side, clockwise: the direction of the side and that of the side after it)
		var e = {x: d.x + d.y, y: d.y - d.x};
		return [
			...arrow,
			{
				name: undefined,
				drawn: at({x: e.x * half.x, y: e.y * half.y}),
				border: at({x: e.x * (half.x + o.x), y: e.y * (half.y + o.y)})
			}
		];
	});
	var missing = BOX_SIDES.filter((_, j) => TikzUtil.compareDimensions(lengths[j]!, 0) <= 0);
	var compass = compassOf((d) => (d.x !== 0 && d.y !== 0 ? middle(d) : tips.get(compassName(d))!));
	return polygonGeometry(
		c,
		corners,
		() => missing.flatMap(({side, d}) => ARROW_ANCHORS.map((n): [string, Point] => [n.replace("$", side), middle(d)])),
		compass
	);
}
