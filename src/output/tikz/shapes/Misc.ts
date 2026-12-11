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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.misc.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the plan of the shape rounded rectangle (its sizes, compass,
 *    the outline of its border, and background path made by the constructions of the path,
 *    src/util/tikz/PathConstruction.ts); the shapes cross out and strike out (the foreground paths on the box of
 *    rectangle) and chamfered rectangle (its points drawn, and on its border moved out by the outer xsep and ysep as
 *    PGF moves them).
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes of the library shapes.misc (pgflibraryshapes.misc.code.tex; section 28 of the specification).

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import type {CompassName} from "../../../util/tikz/ShapeKeyDeclarations.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import {
	NO_BACKGROUND,
	boxOf,
	circleArc,
	compassAround,
	compassName,
	compassOf,
	halfSizes,
	isCorner,
	minimumHalf,
	minimumHalfSizes,
	outerSeps,
	planAroundText,
	textCenter
} from "../NodeShapes.js";
import type {ShapeInput, ShapePlan} from "../NodeShapes.js";
import {rectangleCorners, rectangleGeometry} from "./Core.js";
import {Outlines} from "./Outline.js";
import type {Outline, OutlinePart} from "./Outline.js";
import {RAD, cot, polygonGeometry, withCompass} from "./OutlineShape.js";
import type {Corner} from "./OutlineShape.js";

/** e(side) of the specification: how far the side of the kind reaches out of the straight sides. */
function extent(kind: string, chord: number, arcw: number): number {
	return kind === "convex" ? chord : kind === "concave" ? arcw : 0;
}

/**
 * The declaration of rounded rectangle (88-393): its sizes from the text box and the keys (89-246): half the arc
 * length, the half height, the radius of the arcs, the width of an arc, the chord over the text, the half width of the
 * straight part, and the kinds of its west and east sides; its geometry (RoundedRectangleGeometry); the levels at the x
 * of east and west.
 */
export function roundedRectangle(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys;
	// (the keys of the shape, read where it is made: \edef\westarc{…}, 89-94)
	var alpha = k.get("roundedRectangleArcLength") / 2;
	var west = k.get("roundedRectangleWestArc");
	var east = k.get("roundedRectangleEastArc");
	var ixsep = k.get("innerXsep"),
		minw = k.get("minimumWidth"),
		half = halfSizes(s, k);
	var hx0 = half.x;
	var hy = minimumHalf(k, "minimumHeight", half.y);
	var t = (s.h + s.d) / 2;
	var r = hy / Math.sin(alpha * RAD);
	var arcw = r - r * Math.cos(alpha * RAD);
	var chord = r - r * Math.cos(Math.asin(Math.min(1, t / r)));
	var tot = 2 * hx0 + extent(west, chord, arcw) + extent(east, chord, arcw);
	// (not MinimumHalf: for a minimum width, the offset of the sides from the text is (minw − tot)/2 in place of the
	// inner sep, not added to it, so that the node is 2·ixsep narrower than minw (157-181); and the sides move out when
	// the convex arcs meet (186-192). The tutorial of the chains relies on it: its terminals are rounded rectangles of a
	// minimum size, pgfmanual-en-tutorial-chains.tex 254-262 and 785-787)
	var offset = TikzUtil.compareDimensions(tot, minw) < 0 ? (minw - tot) / 2 : ixsep;
	var xoff = TikzUtil.compareDimensions(r - chord, s.w / 2 + offset) > 0 ? r - chord - s.w / 2 : offset;
	return planAroundText(
		input.ex,
		roundedRectangleGeometry(textCenter(input), outerSeps(k), {
			alpha: alpha,
			hy: hy,
			r: r,
			arcw: arcw,
			chord: chord,
			hw: s.w / 2 + xoff,
			west: west,
			east: east
		}),
		"at east and west"
	);
}

/**
 * The sizes of a rounded rectangle: half the arc length, the half height, the radius of the arcs, the width of an arc,
 * the chord over the text, the half width of the straight part, and the kinds of its west and east sides.
 */
interface RoundedSizes {
	readonly alpha: number;
	readonly hy: number;
	readonly r: number;
	readonly arcw: number;
	readonly chord: number;
	readonly hw: number;
	readonly west: string;
	readonly east: string;
}

/**
 * RoundedRectangleGeometry(c, o, sizes): the geometry of the rounded rectangle of the sizes around the center c with
 * the outer seps o. Its compass (261-367): at the top and the bottom with the outer ysep, its sides at the ends of the
 * east and the west sides and its corners at their corners, each with the outer xsep as the side applies it. Its
 * outline: the top and the bottom lines between the corners, and each side, a convex one the ellipse around the center
 * of its arc (the radii with the outer seps) between the rays from the center to its corners, another the line between
 * its corners (\anchorborder, 400-470). Its background path: the lines and the arcs of its sides, which take the rounded
 * corners (\pgfpathmoveto, \pgfpathlineto, \pgfpatharc and \pgfpathclose, 372-393).
 */
function roundedRectangleGeometry(c: Point, o: Point, s: RoundedSizes) {
	var top = s.hy + o.y;
	var P = (x: number, y: number): Point => ({x: c.x + x, y: c.y + y});
	// (the x from the center of the end of the side of the kind, and of its corner)
	var sideX = function (kind: string): number {
		switch (kind) {
			case "convex":
				return s.hw + s.chord + o.x;
			case "concave":
				// (no miter for a half arc angle of 90, as \ifdim finds it, 215)
				return s.hw + s.arcw + (TikzUtil.sameDimension(s.alpha, 90) ? 0 : o.x * cot((90 - s.alpha) / 2));
		}
		return s.hw + o.x;
	};
	var cornerX = (kind: string): number => (kind === "convex" ? s.hw + s.chord - s.arcw + o.x * cot((90 + s.alpha) / 2) : sideX(kind));
	var compass = compassOf(function (d) {
		var kind = d.x > 0 ? s.east : s.west;
		var x = d.x === 0 ? 0 : d.y === 0 ? sideX(kind) : cornerX(kind);
		return P(d.x * x, d.y * top);
	});
	var outlineSide = function (sx: 1 | -1, kind: string): OutlinePart {
		if (kind !== "convex") {
			return Outlines.line(P(sx * sideX(kind), top), P(sx * sideX(kind), -top));
		}
		var center = P(sx * (s.hw + s.chord - s.r), 0),
			va = {x: s.r + o.x, y: 0},
			vb = {x: 0, y: s.r + o.y};
		// (the angle on the ellipse of its point toward the upper corner; the arc goes through the side between it and
		// its mirror below)
		var q = Outlines.ray([Outlines.arc(center, va, vb, 0, 360)], c, {x: sx * cornerX(kind), y: top});
		// (the angle of a point of the unit circle of the frame of the ellipse: a number without a unit)
		var theta = TikzUtil.numberAtan2((q.y - center.y) / vb.y, (q.x - center.x) / va.x);
		return sx > 0 ? Outlines.arc(center, va, vb, -theta, theta) : Outlines.arc(center, va, vb, theta, 360 - theta);
	};
	var outline: Outline = [
		Outlines.line(P(-cornerX(s.west), top), P(cornerX(s.east), top)),
		outlineSide(1, s.east),
		Outlines.line(P(cornerX(s.east), -top), P(-cornerX(s.west), -top)),
		outlineSide(-1, s.west)
	];
	var hy = s.hy;
	var path: Piece[] = [Piece.move(P(0, hy))];
	// (each side from the top to the bottom of its end: the east side, then the west side)
	var pathSide = function (sx: number, kind: string): void {
		var hw = s.hw;
		if (kind === "convex") {
			path.push(Piece.line(P(sx * (hw + s.chord - s.arcw), sx * hy)));
			var start = sx > 0 ? s.alpha : 180 + s.alpha;
			path.push(...circleArc(P(sx * (hw + s.chord - s.r), 0), s.r, start, start - 2 * s.alpha));
		} else if (kind === "concave") {
			path.push(Piece.line(P(sx * (hw + s.arcw), sx * hy)));
			var s0 = sx > 0 ? 180 - s.alpha : -s.alpha;
			path.push(...circleArc(P(sx * (hw + s.r), 0), s.r, s0, s0 + 2 * s.alpha));
		} else {
			path.push(Piece.line(P(sx * hw, sx * hy)));
			path.push(Piece.line(P(sx * hw, -sx * hy)));
		}
	};
	pathSide(1, s.east);
	pathSide(-1, s.west);
	path.push(Piece.close());
	return withCompass(c, outline, compass, path, []);
}

/**
 * The plan of a shape on the box of rectangle without a background path (draw draws no frame: RectangleGeometry with
 * none) and with the foreground path that the corners of the box with the outer seps (\southwest and \northeast) give.
 */
function crossedBox(input: ShapeInput, foreground: (sw: Point, ne: Point) => Piece[]): ShapePlan {
	var {sw, ne} = rectangleCorners(input);
	return planAroundText(input.ex, rectangleGeometry(sw, ne, NO_BACKGROUND), "at east and west", {
		foreground: foreground(sw, ne)
	});
}

/**
 * The declaration of cross out (13-45): the anchors and the border of rectangle, without a background path; its
 * foreground path the two diagonals between the corners with the outer seps.
 */
export function crossOut(input: ShapeInput): ShapePlan {
	return crossedBox(input, (SW, NE) => [
		Piece.move(SW),
		Piece.line(NE),
		Piece.move({x: SW.x, y: NE.y}),
		Piece.line({x: NE.x, y: SW.y})
	]);
}

/** The declaration of strike out (48-76): cross out with only the diagonal from \southwest to \northeast. */
export function strikeOut(input: ShapeInput): ShapePlan {
	return crossedBox(input, (SW, NE) => [Piece.move(SW), Piece.line(NE)]);
}

/**
 * The declaration of chamfered rectangle (560-1135): around the center of the text box, the half sizes with the inner
 * seps (xa, ya), the chamfer of each side cut at the half size of the other side, the sides widened to the minimum
 * sizes (561-614); its geometry (ChamferedRectangleGeometry); the levels on its outline.
 */
export function chamferedRectangle(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		h = halfSizes(s, k);
	// (the angle kept between 1 and 89 as \ifdim compares it, 574-581)
	var tau = 90 - TikzUtil.minDimension(89, TikzUtil.maxDimension(k.get("chamferedRectangleAngle"), 1));
	// (the chamfer of each side, cut at the half size of the other side, 580-603)
	var x = chamfer(k.get("chamferedRectangleXsep"), Math.tan(tau * RAD), h.y, cot(tau)),
		y = chamfer(k.get("chamferedRectangleYsep"), cot(tau), h.x, Math.tan(tau * RAD));
	var half = minimumHalfSizes(h, k, {x: x.along, y: y.along});
	return planAroundText(
		input.ex,
		chamferedRectangleGeometry(
			textCenter(input),
			outerSeps(k),
			{xa: half.x, ya: half.y, xb: x.along, yb: y.along, xc: y.across, yc: x.across},
			k.get("chamferedRectangleCorners")
		),
		"on the outline"
	);
}

/**
 * Chamfer(ℓ, r, m, r′): the chamfer of a side of the length ℓ along it, which cuts r·ℓ off the other side; if that is
 * more than m (as \ifdim compares them), it cuts m off the other side and is r′·m along its own (580-603).
 */
function chamfer(length: number, r: number, m: number, back: number): {along: number; across: number} {
	var across = r * length;
	return TikzUtil.compareDimensions(across, m) > 0 ? {along: back * m, across: m} : {along: length, across: across};
}

/**
 * The lengths of a chamfered rectangle: the half sizes (xa, ya), and the chamfer of the north east corner, xb out
 * along x and yc down along y on the east side, xc in along x and yb up along y on the north side.
 */
interface Chamfers {
	readonly xa: number;
	readonly ya: number;
	readonly xb: number;
	readonly yb: number;
	readonly xc: number;
	readonly yc: number;
}

/**
 * ChamferedRectangleGeometry(c, o, lengths, chamfered): the geometry of a chamfered rectangle around c. Each corner has
 * a point on its east or west side and one on its north or south side, drawn (the ends of its chamfer, 615-690), and on
 * the border (690-830): the point on the east or west side moved out by the outer xsep from that side and from the line
 * of the chamfer (their miter), the point on the north or south side by the outer ysep from that side and from the
 * chamfer, whether the corner is chamfered or not. A chamfered corner is drawn on its chamfer at (xa, ya) and on the
 * border is the middle of its two points; an unchamfered corner is drawn at (xa + xb, ya + yb) and on the border moved
 * out by the outer xsep and ysep along their axes. Each corner's anchors before and after it are its two points on the
 * border, in the order of the outline anticlockwise from the east. The compass: the corners on the border, the sides at
 * the center level with the points on the border of the north east and the south west corners (946-998). The outline is
 * the polygon of the points on the border (\anchorborder, 1014-1135); the background path that of the points drawn.
 */
function chamferedRectangleGeometry(c: Point, o: Point, l: Chamfers, chamfered: ReadonlySet<string>) {
	// (the angle of the chamfer from the x axis, and the miters of its two ends)
	var phi = Geometry.angle({x: l.xb + l.xc, y: l.yb + l.yc});
	var sideDrawn = {x: l.xa + l.xb, y: l.ya - l.yc},
		topDrawn = {x: l.xa - l.xc, y: l.ya + l.yb};
	var sideBorder = {x: sideDrawn.x + o.x, y: sideDrawn.y + o.x * Math.tan((45 - phi / 2) * RAD)},
		topBorder = {x: topDrawn.x + o.y * Math.tan((phi / 2) * RAD), y: topDrawn.y + o.y};
	var at = (d: Point, p: Point): Point => ({x: c.x + d.x * p.x, y: c.y + d.y * p.y});
	var ends = new Map<CompassName, Point>();
	// (each corner anticlockwise from the north east: its point before it, itself, its point after it)
	var corners = compassAround("north east", -1)
		.filter(isCorner)
		.flatMap(function ({name, d}): Corner[] {
			var east = d.x * d.y > 0;
			var [before, after] = east ? [sideBorder, topBorder] : [topBorder, sideBorder];
			var [beforeDrawn, afterDrawn] = east ? [sideDrawn, topDrawn] : [topDrawn, sideDrawn];
			var corner = chamfered.has(name)
				? {name: undefined, drawn: at(d, {x: l.xa, y: l.ya}), border: Outlines.middle(at(d, before), at(d, after))}
				: {
						name: undefined,
						drawn: at(d, {x: l.xa + l.xb, y: l.ya + l.yb}),
						border: at(d, {x: l.xa + l.xb + o.x, y: l.ya + l.yb + o.y})
					};
			ends.set(name, corner.border);
			return [
				{name: `before ${name}`, drawn: at(d, beforeDrawn), border: at(d, before)},
				corner,
				{name: `after ${name}`, drawn: at(d, afterDrawn), border: at(d, after)}
			];
		});
	var compass = compassOf((d) =>
		d.x !== 0 && d.y !== 0 ? ends.get(compassName(d))! : {x: c.x + d.x * sideBorder.x, y: c.y + d.y * topBorder.y}
	);
	return polygonGeometry(c, corners, undefined, compass);
}
