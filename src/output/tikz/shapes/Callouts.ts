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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.callouts.code.tex
 *  Original work: Copyright (c) Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the plans of the shapes rectangle callout, ellipse callout and
 *    cloud callout, each the body of rectangle, ellipse or cloud with a pointer (its tip from a relative pointer, or
 *    from a point of the picture once the node is placed, shortened, the points where it leaves the body and its
 *    anchor), made by the constructions of the path (src/util/tikz/PathConstruction.ts).
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes of the library shapes.callouts (pgflibraryshapes.callouts.code.tex; section 28 of the specification).

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {
	boxOf,
	halfSizes,
	minimumHalfSizes,
	outerSep,
	outerSeps,
	placedAnywhere,
	planAroundText,
	planOnFrame,
	textCenter,
	textFrameAt
} from "../NodeShapes.js";
import type {PointerSize, ShapeGeometry, ShapeInput, ShapeMeasure, ShapePlan} from "../NodeShapes.js";
import {rectangleCorners, rectangleGeometry, rectanglePath} from "./Core.js";
import {ellipseGeometry} from "./Geometric.js";
import {Outlines} from "./Outline.js";
import type {Outline} from "./Outline.js";
import {RAD, cornerEllipse} from "./OutlineShape.js";
import {cloudOf} from "./Symbols.js";

/**
 * Callout(input, c, L, plan): the measure of a callout of the center c, whose pointer starts from the border L of its
 * path (without the outer seps), and whose plan with the tip t of its pointer is plan(t) (plan(⊥): its body without
 * the pointer). A relative pointer v has its tip in the coordinates of the shape (RelativeTip), so that its body is its
 * place; an absolute pointer P, a point of the picture, has its tip M⁻¹(P) once the node is placed by M (ShapeMeasure).
 * Either tip is then moved toward c by callout pointer shorten (\pgf@lib@callouts@shortenpointer: pgflibraryshapes.
 * callouts.code.tex 375-393; once for every callout: section 38, issue-cloud-callout-pointer).
 */
function callout(
	input: ShapeInput,
	c: Point,
	L: Outline,
	plan: (tip: Point | undefined) => ShapePlan
): ShapeMeasure<ShapePlan> {
	var k = input.keys;
	var pointer = k.get("calloutRelativePointer"),
		shorten = k.get("calloutPointerShorten");
	var shortened = (t: Point): Point => Geometry.add(t, Geometry.polar(Geometry.angle(Geometry.sub(c, t)), shorten));
	if (pointer.by === "relative") {
		return placedAnywhere(plan(shortened(relativeTip(c, L, pointer.vector))));
	}
	var P = pointer.point;
	return {body: plan(undefined), place: (M) => plan(shortened(Geometry.apply(Geometry.inverse(M), P)))};
}

/**
 * RelativeTip(c, L, v): the tip of the relative pointer v: the point B of the border L in the direction v from c, moved
 * on by |v| in the direction of B from c (pgflibraryshapes.callouts.code.tex 122-139, 434-453, 821-840).
 */
function relativeTip(c: Point, L: Outline, v: Point): Point {
	var B = Geometry.sub(Outlines.ray(L, c, v), c);
	return Geometry.add(c, Geometry.add(B, Geometry.polar(Geometry.angle(B), Geometry.len(v))));
}

/**
 * PointerAnchor(t, before, after, o): the anchor pointer of a pointer of the tip t, which leaves the border at before and
 * comes back at after (anticlockwise): from t, outward on the bisector of the angle at t, at o over the sine of half the
 * angle (o the larger outer sep: the point where the borders widened by o meet; \pgf@lib@callouts@pointeranchor,
 * pgflibraryshapes.callouts.code.tex 345-372, with its aspect 1: section 38, issue-shape-keys-outside-manual).
 */
function pointerAnchor(t: Point, before: Point, after: Point, o: number): Point {
	var a = Outlines.mod360(Geometry.angle(Geometry.sub(after, t))),
		b = Outlines.mod360(Geometry.angle(Geometry.sub(before, t)));
	var half = ((a > b ? b + 360 : b) - a) / 2;
	return Geometry.add(t, Geometry.polar(a + half + 180, o / Math.sin(half * RAD)));
}

/**
 * The declaration of rectangle callout (396-620): the box of rectangle (RectangleGeometry, its border on the box: section
 * 38, issue-rectangle-callout-border), the levels at the x of east and west, mid 0.5em above the baseline (476), and its
 * pointer, which leaves the side of the box that the tip points at (RectanglePointer): the path goes from the point
 * before the pointer to its tip and the point after it, then round the four corners anticlockwise; the tip and the
 * corners are rounded by rounded corners, the points of the pointer on the side and the closing point not (589-608).
 */
export function rectangleCallout(input: ShapeInput): ShapeMeasure<ShapePlan> {
	var {sw, ne, o} = rectangleCorners(input);
	var c = Outlines.middle(sw, ne);
	var h = {x: (ne.x - sw.x) / 2 - o.x, y: (ne.y - sw.y) / 2 - o.y};
	var corners = [h, {x: -h.x, y: h.y}, {x: -h.x, y: -h.y}, {x: h.x, y: -h.y}];
	var L = Outlines.polygon(corners.map((q) => Geometry.add(c, q)));
	var frame = textFrameAt(c.x, 0.5 * input.em);
	var width = input.keys.get("calloutPointerWidth");
	return callout(input, c, L, function (tip) {
		if (tip === undefined) {
			return planOnFrame(frame, rectangleGeometry(sw, ne, rectanglePath(sw, ne, o)), "at east and west");
		}
		var p = rectanglePointer(c, corners, Geometry.sub(Outlines.ray(L, c, Geometry.sub(tip, c)), c), width, input.rc);
		var path = [
			Piece.move(p.before),
			Piece.line(tip),
			Piece.plain({op: "L", p: p.after}),
			...p.corners.map((q) => Piece.line(q)),
			Piece.plain({op: "Z"})
		];
		var anchors: [string, Point][] = [["pointer", pointerAnchor(tip, p.before, p.after, outerSep(input.keys))]];
		return planOnFrame(frame, rectangleGeometry(sw, ne, () => path, anchors), "at east and west");
	});
}

/**
 * RectanglePointer(c, corners, b, w, rc): where the pointer of a rectangle callout of the center c leaves its box, for
 * the point b of the border (from c) in the direction of the tip (\pgf@lib@rectanglecallout@pointer, 634-758). The
 * corners of the box (from c) are north east, north west, south west and south east; the side of b is the first whose
 * corner has a larger angle than b, anticlockwise from the east (the east past the south east corner). b is kept on its
 * side at most its half length less w and rc from the middle of the side: each half of the east side keeps it off its
 * own corner only, the other sides off both, the upper first. The points before and after are b less and more w/2 along
 * the side anticlockwise, and the corners of the path are those of the box from the corner after that side.
 */
function rectanglePointer(
	c: Point,
	corners: readonly Point[],
	b: Point,
	w: number,
	rc: number
): {before: Point; after: Point; corners: Point[]} {
	var theta = Outlines.mod360(Geometry.angle(b));
	var k = corners.findIndex((q) => theta < Outlines.mod360(Geometry.angle(q)));
	var side = k < 0 ? corners.length : k;
	var from = corners[(side + 3) % 4]!,
		to = corners[side % 4]!;
	var along = {x: Math.sign(to.x - from.x), y: Math.sign(to.y - from.y)};
	var axis: "x" | "y" = along.x !== 0 ? "x" : "y";
	var limit = Math.abs(to[axis]) - w - rc;
	var v = b[axis];
	var kept = side === 0 ? Math.min(v, limit) : side === 4 ? Math.max(v, -limit) : v > limit ? limit : v < -limit ? -limit : v;
	var base = Geometry.add(c, axis === "x" ? {x: kept, y: b.y} : {x: b.x, y: kept});
	var half = Geometry.mul(w / 2, along);
	return {
		before: Geometry.sub(base, half),
		after: Geometry.add(base, half),
		corners: [0, 1, 2, 3].map((j) => Geometry.add(c, corners[(side + j) % 4]!))
	};
}

/**
 * The declaration of ellipse callout (61-278): the ellipse of ellipse (EllipseGeometry), its levels on the outline (the
 * lines of mid and base meet the outer ellipse, 162-240), and its pointer, which leaves the ellipse of the path between
 * the angles half the callout pointer arc before and after that of the point of the ellipse in the direction of the tip
 * (\pgf@lib@ellipsecallout@getpoints, 291-331: the angles of the parametrization of the ellipse): the path goes from the
 * tip to the point after the pointer, along the ellipse anticlockwise to the point before it, and closes (262-270).
 */
export function ellipseCallout(input: ShapeInput): ShapeMeasure<ShapePlan> {
	var k = input.keys,
		c = textCenter(input),
		o = outerSeps(k);
	var r = minimumHalfSizes(cornerEllipse(halfSizes(boxOf(input.boxes, "text"), k)), k);
	var R = Geometry.add(r, o);
	var va = {x: r.x, y: 0},
		vb = {x: 0, y: r.y};
	var L = [Outlines.arc(c, va, vb, 0, 360)];
	var arc = k.get("calloutPointerArc");
	return callout(input, c, L, function (tip) {
		if (tip === undefined) {
			return planAroundText(input.ex, ellipseGeometry(c, R, o), "on the outline");
		}
		var B = Geometry.sub(Outlines.ray(L, c, Geometry.sub(tip, c)), c);
		var t = Outlines.mod360(Math.atan2(B.y / r.y, B.x / r.x) / RAD);
		var before = Outlines.mod360(t - arc / 2),
			after = before + arc >= 360 ? before + arc - 360 : before + arc;
		var at = (a: number): Point => Geometry.add(c, Geometry.ellipsePoint(va, vb, a));
		var around =
			after < before
				? Piece.arc(c, va, vb, after, before)
				: [...Piece.arc(c, va, vb, after, 360), ...Piece.arc(c, va, vb, 0, before)];
		var path = [Piece.move(tip), Piece.line(at(after)), ...around, Piece.close()];
		var anchors: [string, Point][] = [["pointer", pointerAnchor(tip, at(before), at(after), outerSep(k))]];
		var g: ShapeGeometry = {...ellipseGeometry(c, R, o, anchors), background: () => [...path]};
		return planAroundText(input.ex, g, "on the outline");
	});
}

/**
 * The declaration of cloud callout (807-949): the body of cloud (CloudOf: its anchors, its border and its path), the tip
 * of its pointer found on its outer ellipse, and its pointer, the ellipses of callout pointer segments (PointerEllipses),
 * added to its background path; the anchor pointer is the tip (843; also for an absolute pointer: section 38,
 * issue-cloud-callout-pointer).
 */
export function cloudCallout(input: ShapeInput): ShapeMeasure<ShapePlan> {
	var k = input.keys,
		c = textCenter(input);
	var cloud = cloudOf(input);
	var L = [Outlines.arc(c, {x: cloud.outer.x, y: 0}, {x: 0, y: cloud.outer.y}, 0, 360)];
	// (the sizes of callout pointer start size and end size of callout are those of the outer ellipse in x and of the
	// inner ellipse in y, twice their half axes: 892-895)
	var base = {x: 2 * cloud.outer.x, y: 2 * cloud.inner.y};
	return callout(input, c, L, function (tip) {
		var g = cloud.geometry;
		if (tip === undefined) {
			return planAroundText(input.ex, g, "none");
		}
		var ellipses = pointerEllipses(
			tip,
			c,
			Outlines.ray(L, c, Geometry.sub(tip, c)),
			sizeOf(k.get("calloutPointerStartSize"), base),
			sizeOf(k.get("calloutPointerEndSize"), base),
			Math.trunc(k.get("calloutPointerSegments"))
		);
		var pointer: ShapeGeometry = {
			...g,
			anchors: [...g.anchors, ["pointer", tip]],
			background: (special) => [...(g.background(special) ?? []), ...ellipses]
		};
		return planAroundText(input.ex, pointer, "none");
	});
}

/** The size that a size of the pointer gives for the size base of the callout: its factor of base, or its own size. */
function sizeOf(s: PointerSize, base: Point): Point {
	return s.by === "callout" ? Geometry.mul(s.factor, base) : s.size;
}

/**
 * PointerEllipses(t, c, B, S, E, n): the n ellipses of the pointer of a cloud callout of the tip t and the center c,
 * whose border point in the direction of the tip is B: the ellipse j (from 0) is j/n of |B − t| from t toward c, of the
 * size E + j(S − E)/n (its half axes half of it); the size S itself is not drawn (878-932).
 */
function pointerEllipses(t: Point, c: Point, B: Point, S: Point, E: Point, n: number): Piece[] {
	var toward = Geometry.angle(Geometry.sub(c, t)),
		step = Geometry.len(Geometry.sub(B, t)) / n;
	var grow = Geometry.mul(1 / n, Geometry.sub(S, E));
	return Array.from({length: n}, function (_, j) {
		var size = Geometry.add(E, Geometry.mul(j, grow));
		return Piece.ellipse(
			Geometry.add(t, Geometry.polar(toward, j * step)),
			{x: size.x / 2, y: 0},
			{x: 0, y: size.y / 2}
		);
	}).flat();
}
