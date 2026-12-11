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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.geometric.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorepoints.code.tex
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.multipart.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the plans of the shapes ellipse and diamond (their frames,
 *    compasses and background paths) in the numbers of JavaScript, which ellipse split and diamond split share; the
 *    sizes and the points of the shapes star, regular polygon, trapezium, semicircle, isosceles triangle, kite, dart,
 *    circular sector and cylinder, with their anchors on one outline of each shape (the corners moved out by the outer
 *    separation, OutlineShape.ts), and the custom fill of a cylinder; the outline of the border of every shape (the ellipse of \pgfpointborderellipse, the
 *    sides of a diamond, and the outlines of the others).
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes of the library shapes.geometric (pgflibraryshapes.geometric.code.tex; section 28 of the specification).

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import {
	boxOf,
	compassOf,
	halfSizes,
	minimumHalf,
	minimumHalfSizes,
	minimumRadius,
	minimumScale,
	outerSep,
	outerSeps,
	planAroundText,
	textCenter
} from "../NodeShapes.js";
import type {ShapeGeometry, ShapeInput, ShapeKeys, ShapePlan, ShapeUse} from "../NodeShapes.js";
import {Outlines} from "./Outline.js";
import type {Outline} from "./Outline.js";
import {
	RAD,
	borderFrame,
	cornerEllipse,
	cot,
	incircleRadius,
	middles,
	offsetCorners,
	outlineGeometry,
	polygonGeometry,
	turn,
	turnVector
} from "./OutlineShape.js";
import type {AnchorEntries, Corner} from "./OutlineShape.js";

/**
 * The declaration of ellipse (12-196): the radii are those of the ellipse through the corners of the half box with the
 * inner seps (cornerEllipse), at least the half of the minimum size, and the outer seps added (the saved anchor \radius,
 * 14-44); its geometry EllipseGeometry, the levels at the x of east and west.
 */
export function ellipse(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input);
	var o = outerSeps(k);
	var R = Geometry.add(minimumHalfSizes(cornerEllipse(halfSizes(s, k)), k), o);
	return planAroundText(input.ex, ellipseGeometry(c, R, o), "at east and west");
}

/**
 * EllipseGeometry(c, R, o, anchors): the geometry of the ellipse of the center c and the radii R (with the outer seps
 * o): its outline that ellipse, its compass on it in the directions of the radii (the corners √½ times them), its own
 * anchors, and its background path the ellipse without the outer seps (ellipse 67-195, ellipse split,
 * pgflibraryshapes.multipart.code.tex 1442-1468).
 */
export function ellipseGeometry(c: Point, R: Point, o: Point, anchors: AnchorEntries = []): ShapeGeometry {
	var outline: Outline = [Outlines.arc(c, {x: R.x, y: 0}, {x: 0, y: R.y}, 0, 360)];
	return outlineGeometry(c, outline, Piece.ellipse(c, {x: R.x - o.x, y: 0}, {x: 0, y: R.y - o.y}), anchors, R);
}

/**
 * The declaration of diamond (234-341): its center is the center of the text box (PGF puts its center at the origin and
 * its text anchor at (−w/2, −(h − d)/2), 286-302: the same anchors relative to one another, as every other shape around
 * its text places them); its outer corner is DiamondCorner of the half box with the inner seps, and its geometry
 * DiamondGeometry; its base and mid at the baseline of the text, without the levels (286-302).
 */
export function diamond(input: ShapeInput): ShapePlan {
	var a = halfSizes(boxOf(input.boxes, "text"), input.keys);
	return planAroundText(input.ex, diamondGeometry(textCenter(input), diamondCorner(a, input), outerSeps(input.keys)), "none");
}

/**
 * DiamondCorner(a, input): the outer corner (\outernortheast) of a diamond around the half sizes a: (a.x + aspect·a.y,
 * a.x/aspect + a.y), at least the half of the minimum size, with the outer seps added (diamond 236-276, diamond split,
 * pgflibraryshapes.multipart.code.tex 347-377).
 */
export function diamondCorner(a: Point, input: ShapeInput): Point {
	var k = input.keys;
	// (\pgfshapeaspect and its inverse, \pgfsetshapeaspect, 221-230: the inverse in the numbers of JavaScript)
	var aspect = k.get("shapeAspect");
	return Geometry.add(minimumHalfSizes({x: a.x + aspect * a.y, y: a.x / aspect + a.y}, k), outerSeps(k));
}

/**
 * DiamondGeometry(c, X, o, anchors): the geometry of the diamond of the center c and the outer corner X (with the outer
 * seps o): its outline the four outer corners (303-322), its compass the outer corners on its sides and halfway to them
 * on its corners (286-302), its own anchors, and its background path the corners without √2 times the outer seps
 * (328-340; PGF writes √2 as 1.414213, section 39, policy-numbers).
 */
export function diamondGeometry(c: Point, X: Point, o: Point, anchors: AnchorEntries = []): ShapeGeometry {
	var drawn = {x: X.x - Math.SQRT2 * o.x, y: X.y - Math.SQRT2 * o.y};
	var at = (d: Point, p: Point): Point => ({x: c.x + d.x * p.x, y: c.y + d.y * p.y});
	// (the outer corners east, north, west and south, drawn and on the border)
	var corners = [
		{x: 1, y: 0},
		{x: 0, y: 1},
		{x: -1, y: 0},
		{x: 0, y: -1}
	].map((d): Corner => ({name: undefined, drawn: at(d, drawn), border: at(d, X)}));
	var compass = compassOf((d) => (d.x !== 0 && d.y !== 0 ? at(d, Geometry.mul(0.5, X)) : at(d, X)));
	return polygonGeometry(c, corners, () => anchors, compass);
}

// ---- The shapes on an outline: star, regular polygon, trapezium, semicircle, isosceles triangle, kite, dart, circular
// sector and cylinder (352-4417). Each declaration finds the points of its shape around the center of the text box
// (\centerpoint), turned about it by shape border rotate, and gives its geometry: its outline (the border of its
// anchors, with the outer separation), its compass on the border, its own anchors, and its background path
// (OutlineShape.ts); and where it puts the anchors level with mid and base.

/**
 * star (349-668): the incircle r = √2·max(X, Y), the outer radius R = ratio·r or r + height (by the key set last), at
 * least half the larger minimum size, and then r = R/ratio or R − height; 2n corners from 90 + shape border rotate (not
 * rounded), every other on R, named outer point k and inner point k.
 */
export function star(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input);
	var n = Math.trunc(k.get("starPoints")),
		step = 180 / n;
	var r0 = incircleRadius(halfSizes(s, k));
	var point = k.get("starPointRatio");
	var R0 = point.by === "ratio" ? point.value * r0 : r0 + point.value;
	var R = minimumRadius(R0, k);
	// (the inner radius from the outer radius widened to the minimum sizes, else as it was)
	var r =
		TikzUtil.compareDimensions(R, R0) > 0 ? (point.by === "ratio" ? R / point.value : R - point.value) : r0;
	var start = 90 + k.get("shapeBorderRotate");
	var corners = offsetCorners(
		Array.from({length: 2 * n}, (_, i) => [
			`${i % 2 === 0 ? "outer" : "inner"} point ${Math.floor(i / 2) + 1}`,
			Geometry.add(c, Geometry.polar(start + i * step, i % 2 === 0 ? R : r))
		] as const),
		outerSep(k)
	);
	return planAroundText(input.ex, polygonGeometry(c, corners), "none");
}

/**
 * regular polygon (677-921): the radius √2·max(X, Y)·sec(180/s), at least half the larger minimum size; s corners
 * from 90 (s odd) or 90 − 180/s (s even), plus shape border rotate (not rounded), named corner k; side k the middle of
 * corners k and k + 1.
 */
export function regularPolygon(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input);
	var n = Math.trunc(k.get("regularPolygonSides")),
		step = 360 / n;
	var i = incircleRadius(halfSizes(s, k));
	var R = minimumRadius(i / Geometry.dir(180 / n).x, k);
	var start = (n % 2 === 1 ? 90 : 90 - step / 2) + k.get("shapeBorderRotate");
	var corner = (j: number) => `corner ${(j % n) + 1}`;
	var corners = offsetCorners(
		Array.from({length: n}, (_, j) => [corner(j), Geometry.add(c, Geometry.polar(start + j * step, R))] as const),
		outerSep(k)
	);
	return planAroundText(
		input.ex,
		polygonGeometry(c, corners, (named) =>
			Array.from({length: n}, (_, j): [string, Point] => [
				`side ${j + 1}`,
				Outlines.middle(named.get(corner(j))!, named.get(corner(j + 1))!)
			])
		),
		"none"
	);
}

/**
 * trapezium (930-1518): the extensions of the lower corners 2Y·cot of the left and the right angles; a minimum height
 * stretches the height (trapezium stretches, trapezium stretches body) or scales the whole shape, and a minimum width
 * widens the body (trapezium stretches body) or scales the width, with the height unless trapezium stretches. The
 * corners from the lower left, turned by the frame; the anchors are the corners of the outline and the middles of its
 * sides.
 */
export function trapezium(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k);
	// (an angle of 0 extends the side by 0: \ifdim of the angle taken to [0, 360), 1005-1022)
	var extension = (a: number) =>
		TikzUtil.sameDimension(Outlines.mod360(a), 0) ? 0 : 2 * f.Y * cot(Outlines.mod360(a));
	var stretches = k.get("trapeziumStretches"),
		body = k.get("trapeziumStretchesBody");
	// (the height up to the minimum: the height alone when the trapezium stretches (1029-1033), else the whole shape by
	// the ratio gh (1034-1041))
	var gh = stretches || body ? 1 : minimumScale(k, "minimumHeight", f.Y);
	var X1 = f.X * gh,
		Y1 = stretches || body ? minimumHalf(k, "minimumHeight", f.Y) : f.Y * gh,
		eL1 = extension(k.get("trapeziumLeftAngle")) * gh,
		eR1 = extension(k.get("trapeziumRightAngle")) * gh;
	// (the width up to the minimum: the body alone when the body stretches (1058-1061), else the body and the sides by the
	// ratio gw, with the height unless the trapezium stretches (1062-1071))
	// (each extension with its sign turned where \ifdim finds it below 0, 1047-1056)
	var sides = (TikzUtil.maxDimension(eL1, -eL1) + TikzUtil.maxDimension(eR1, -eR1)) / 2;
	var gw = body ? 1 : minimumScale(k, "minimumWidth", X1 + sides);
	var X = body ? minimumHalf(k, "minimumWidth", X1, sides) : X1 * gw,
		Y = stretches ? Y1 : Y1 * gw,
		eL = eL1 * gw,
		eR = eR1 * gw;
	var corners = offsetCorners(
		[
			// (each extension added where \ifdim finds it beyond 0, 1120-1151)
			["bottom left corner", turn(c, f.rotate, {x: -X - TikzUtil.maxDimension(0, eL), y: -Y})],
			["top left corner", turn(c, f.rotate, {x: -X + TikzUtil.minDimension(0, eL), y: Y})],
			["top right corner", turn(c, f.rotate, {x: X - TikzUtil.minDimension(0, eR), y: Y})],
			["bottom right corner", turn(c, f.rotate, {x: X + TikzUtil.maxDimension(0, eR), y: -Y})]
		],
		outerSep(k)
	);
	return planAroundText(
		input.ex,
		polygonGeometry(c, corners, (named) =>
			middles(named, [
				["left side", "bottom left corner", "top left corner"],
				["right side", "bottom right corner", "top right corner"],
				["top side", "top left corner", "top right corner"],
				["bottom side", "bottom left corner", "bottom right corner"]
			])
		),
		"on the outline"
	);
}

/**
 * semicircle (1525-1980): the radius r₀ = 2t with the incircle t (the chord at t below the center), else √(X² + (2Y)²)
 * (the chord at Y below it), at least half the minimum width and the minimum height; the center of the arc lowered by
 * 0.4 of the enlargement. The outline is the arc with the outer separation and the chord below it by that much.
 */
export function semicircle(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k),
		o = outerSep(k);
	var H = f.Y;
	var r0 = f.incircle ? 2 * f.Y : Math.hypot(f.X, 2 * f.Y);
	// (the radius is the half width and the whole height of a semicircle: widened to half the minimum width, and its
	// half to half the minimum height, 1597-1604)
	var r = 2 * minimumHalf(k, "minimumHeight", minimumHalf(k, "minimumWidth", r0) / 2);
	var R = r + o;
	var below = -0.4 * (r - r0) - H;
	var C = turn(c, f.rotate, {x: 0, y: below});
	var startBorder = turn(c, f.rotate, {x: R, y: below}),
		endBorder = turn(c, f.rotate, {x: -R, y: below}),
		startCorner = turn(c, f.rotate, {x: R, y: below - o}),
		endCorner = turn(c, f.rotate, {x: -R, y: below - o});
	var outline: Outline = [
		Outlines.arc(C, turnVector(f.rotate, {x: R, y: 0}), turnVector(f.rotate, {x: 0, y: R}), 0, 180),
		Outlines.line(endBorder, endCorner),
		Outlines.line(endCorner, startCorner),
		Outlines.line(startCorner, startBorder)
	];
	var path = [
		Piece.move(Geometry.add(C, Geometry.polar(f.rotate, r))),
		...Piece.arc(C, turnVector(f.rotate, {x: r, y: 0}), turnVector(f.rotate, {x: 0, y: r}), 0, 180),
		Piece.close()
	];
	return planAroundText(
		input.ex,
		outlineGeometry(c, outline, path, [
			["apex", Geometry.add(C, Geometry.polar(f.rotate + 90, R))],
			["arc start", startCorner],
			["arc end", endCorner],
			["chord center", Outlines.middle(startCorner, endCorner)]
		]),
		"on the outline"
	);
}

/**
 * isosceles triangle (1986-2335): the apex to the east at the length L and the half base B, from the half apex angle b:
 * with the incircle t, L = t + t·cosec b and B = L·tan b; else L = 2X + Y·cot b and B = 2X·tan b + Y. A minimum width or
 * height changes b (isosceles triangle stretches) or scales the triangle; the base is h' behind the center. The outline
 * moves each side out by the outer separation, with the apex angle after the stretch (section 38,
 * issue-isosceles-stretches-apex).
 */
export function isoscelesTriangle(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k);
	var b0 = k.get("isoscelesTriangleApexAngle") / 2;
	var X = f.X,
		Y = f.Y;
	// (the length and the half base, B = L·tan b0: 2029, 2052-2055)
	var L0 = f.incircle ? X + X / Geometry.dir(b0).y : 2 * X + Y * cot(b0);
	var B0 = Math.tan(b0 * RAD) * L0;
	var stretches = k.get("isoscelesTriangleStretches");
	var minw2 = k.get("minimumWidth") / 2;
	// (a node without text and inner sep has no length: PGF starts it from the minimum height, with no base (2058-2060),
	// which a minimum width then sets with the length from the angle unless it stretches (2063-2074))
	var start = !TikzUtil.sameDimension(L0, 0)
		? {B: B0, L: L0}
		: !stretches && TikzUtil.compareDimensions(0, minw2) < 0
			? {B: minw2, L: cot(b0) * minw2}
			: {B: B0, L: k.get("minimumHeight")};
	var {B, L, b} = stretches ? stretchedTriangle(k, start, b0) : scaledTriangle(k, start, b0);
	var sinb = Geometry.dir(b).y,
		cosb = Geometry.dir(b).x;
	var h = f.incircle ? (L * sinb) / (1 + sinb) : X + ((B - Y) * cosb - 2 * X * sinb) / (1 + sinb);
	var corners = offsetCorners(
		[
			["apex", turn(c, f.rotate, {x: L - h, y: 0})],
			["left corner", turn(c, f.rotate, {x: -h, y: B})],
			["right corner", turn(c, f.rotate, {x: -h, y: -B})]
		],
		outerSep(k)
	);
	return planAroundText(
		input.ex,
		polygonGeometry(c, corners, (named) =>
			middles(named, [
				["left side", "left corner", "apex"],
				["right side", "right corner", "apex"],
				["lower side", "left corner", "right corner"]
			])
		),
		"on the outline"
	);
}

/** The half base B and the length L of an isosceles triangle, and its half apex angle b. */
interface TriangleSize {
	readonly B: number;
	readonly L: number;
	readonly b: number;
}

/**
 * StretchedTriangle(start, b0): the triangle that stretches (isosceles triangle stretches): each length widened to its
 * minimum, and the half apex angle from the two lengths when one of them changed, else b0 (2064-2084).
 */
function stretchedTriangle(k: ShapeKeys, start: {B: number; L: number}, b0: number): TriangleSize {
	var B = minimumHalf(k, "minimumWidth", start.B),
		L = 2 * minimumHalf(k, "minimumHeight", start.L / 2);
	var changed = !TikzUtil.sameDimension(B, start.B) || !TikzUtil.sameDimension(L, start.L);
	return {B: B, L: L, b: changed ? Math.atan(B / L) / RAD : b0};
}

/**
 * ScaledTriangle(start, b0): the triangle that keeps its shape: scaled by the ratio of its half base to half the
 * minimum width, then by that of half its length to half the minimum height (2064-2090).
 */
function scaledTriangle(k: ShapeKeys, start: {B: number; L: number}, b0: number): TriangleSize {
	var gw = minimumScale(k, "minimumWidth", start.B);
	var gh = minimumScale(k, "minimumHeight", (start.L * gw) / 2);
	return {B: start.B * gw * gh, L: start.L * gw * gh, b: b0};
}

/**
 * kite (2342-2990): the half vertex angles p (upper) and q (lower); the height U above and the depth D below the
 * crossing of the diagonals, which is δ above the center, and the half width V, from the incircle or from the text box
 * (which reaches into both triangles), scaled to the minimum height (U + D) and the minimum width (2V). The anchors are
 * the corners of the outline and the middles of its sides.
 */
export function kite(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k);
	var p = k.get("kiteUpperVertexAngle") / 2,
		q = k.get("kiteLowerVertexAngle") / 2;
	var sinp = Geometry.dir(p).y,
		cosp = Geometry.dir(p).x,
		sinq = Geometry.dir(q).y,
		sinpq = Geometry.dir(p + q).y;
	// (the incircle of the radius r, or the box of the width W and the height H)
	var r = f.X,
		W = 2 * f.X,
		H = 2 * f.Y;
	var u = (H * cosp * sinq) / sinpq;
	var delta = f.incircle ? r / sinp - ((r / sinpq) * (sinp + sinq) * cosp) / sinp : H / 2 - u;
	var U0 = f.incircle ? r / sinp - delta : u + (W / 2) * cot(p),
		D0 = f.incircle ? r / sinq + delta : H - u + (W / 2) * cot(q),
		V0 = f.incircle ? (sinp / cosp) * U0 : W / 2 + (sinp / cosp) * u;
	// (all the lengths by the ratio gh of the half height (U + D)/2, and then by the ratio gw of the half width V)
	var gh = minimumScale(k, "minimumHeight", (U0 + D0) / 2);
	var gw = minimumScale(k, "minimumWidth", V0 * gh);
	var U = U0 * gh * gw,
		D = D0 * gh * gw,
		V = V0 * gh * gw;
	var corners = offsetCorners(
		[
			["upper vertex", turn(c, f.rotate, {x: 0, y: delta + U})],
			["left vertex", turn(c, f.rotate, {x: -V, y: delta})],
			["lower vertex", turn(c, f.rotate, {x: 0, y: delta - D})],
			["right vertex", turn(c, f.rotate, {x: V, y: delta})]
		],
		outerSep(k)
	);
	return planAroundText(
		input.ex,
		polygonGeometry(c, corners, (named) =>
			middles(named, [
				["upper left side", "upper vertex", "left vertex"],
				["lower left side", "lower vertex", "left vertex"],
				["upper right side", "upper vertex", "right vertex"],
				["lower right side", "lower vertex", "right vertex"]
			])
		),
		"on the outline"
	);
}

/**
 * dart (2996-3540): the half tip angle τ and the half tail angle σ; the length ℓ from the tail center to the tip and the
 * distance Δ of the tail center behind the center, from the incircle (ℓ = t·cot τ + t, Δ = t) or the text box
 * (ℓ = Y·cot τ + 2X, Δ = X); the half separation P of the tails and their length behind the tail center; scaled to the
 * minimum height (the whole length) and the minimum width (2P). The anchors are the corners of the outline and the
 * middles of its sides at the tip.
 */
export function dart(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k);
	var tau = k.get("dartTipAngle") / 2,
		sigma = k.get("dartTailAngle") / 2;
	var l0 = f.incircle ? f.X * cot(tau) + f.X : f.Y * cot(tau) + 2 * f.X;
	var P0 = (l0 / Geometry.dir(sigma - tau).y) * Geometry.dir(tau).y * Geometry.dir(tau).x;
	var total = cot(tau) * P0;
	// (all the lengths by the ratio gh of half the whole length, and then by the ratio gw of the half separation P of the
	// tails)
	var gh = minimumScale(k, "minimumHeight", total / 2);
	var gw = minimumScale(k, "minimumWidth", P0 * gh);
	var l = l0 * gh * gw,
		tail = (total - l0) * gh * gw,
		P = P0 * gh * gw,
		delta = f.X * gh * gw;
	var corners = offsetCorners(
		[
			["tip", turn(c, f.rotate, {x: l - delta, y: 0})],
			["left tail", turn(c, f.rotate, {x: -delta - tail, y: P})],
			["tail center", turn(c, f.rotate, {x: -delta, y: 0})],
			["right tail", turn(c, f.rotate, {x: -delta - tail, y: -P})]
		],
		outerSep(k)
	);
	return planAroundText(
		input.ex,
		polygonGeometry(c, corners, (named) =>
			middles(named, [
				["left side", "tip", "left tail"],
				["right side", "tip", "right tail"]
			])
		),
		"on the outline"
	);
}

/**
 * circular sector (3544-3925): the half angle h of the sector; the radius r and the distance b of the center of the
 * sector east of the center, from the incircle (b = t·cosec h, r = b + t) or the text box (b = Y·cot h + X,
 * r = √((b + X)² + Y²)), scaled to the minimum width (|b·sec h| at least its half) and the minimum height (r). The
 * outline is the arc with the outer separation, the sides moved out by it, and the corners between them (3700-3760);
 * arc center is on it opposite the arc. No anchors level with mid and base.
 */
export function circularSector(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k),
		o = outerSep(k);
	var h = Outlines.mod360(k.get("circularSectorAngle")) / 2;
	// (h is in [0, 180): the absolute value of PGF, 3586, leaves it as it is)
	var sinh = Geometry.dir(h).y,
		cosh = Geometry.dir(h).x;
	var b0 = f.incircle ? f.X / sinh : (f.Y * cosh) / sinh + f.X;
	var r0 = f.incircle ? b0 + f.X : Math.hypot(b0 + f.X, f.Y);
	// (r and b by the ratio of the half width |b·sec h| (its sign turned where \ifdim finds it below 0, 3683-3685), and
	// then by that of the half height r/2: the radius is the whole height)
	var bSec = b0 / Geometry.dir(h).x;
	var gw = minimumScale(k, "minimumWidth", TikzUtil.maxDimension(bSec, -bSec));
	var gh = minimumScale(k, "minimumHeight", (r0 * gw) / 2);
	var r = r0 * gw * gh,
		b = b0 * gw * gh;
	var start = 180 - h,
		end = 180 + h,
		corner = r + o + (o * cosh) / sinh;
	var center = turn(c, f.rotate, {x: b, y: 0}),
		centerBorder = turn(c, f.rotate, {x: b + o / sinh, y: 0});
	var at = (from: Point, theta: number, R: number) => Geometry.add(from, Geometry.polar(theta + f.rotate, R));
	var startBorder = at(center, start, r + o),
		endBorder = at(center, end, r + o),
		startCorner = at(centerBorder, start, corner),
		endCorner = at(centerBorder, end, corner);
	var outline: Outline = [
		Outlines.line(centerBorder, startCorner),
		Outlines.line(startCorner, startBorder),
		Outlines.arc(center, turnVector(f.rotate, {x: r + o, y: 0}), turnVector(f.rotate, {x: 0, y: r + o}), start, end),
		Outlines.line(endBorder, endCorner),
		Outlines.line(endCorner, centerBorder)
	];
	// (the arc of the background path from the angles with the turn, as one arc; TikZ splits it at 360 and draws the
	// second part from 0 to the end angle, a whole turn more: 3912-3922, section 38, issue-circular-sector-full-turn)
	var arcs = Piece.arc(center, {x: r, y: 0}, {x: 0, y: r}, start + f.rotate, end + f.rotate);
	return planAroundText(
		input.ex,
		outlineGeometry(c, outline, [Piece.move(center), Piece.line(at(center, start, r)), ...arcs, Piece.close()], [
			["arc start", startCorner],
			["arc end", endCorner],
			["sector center", centerBorder],
			["arc center", Outlines.ray(outline, c, Geometry.dir(f.rotate + 180))]
		]),
		"none"
	);
}

/**
 * cylinder (4024-4420): lying along x, its ends ellipses of the radii ρx = aspect·Y and ρy = Y (at least half the minimum
 * width), the near end from the incircle or the text box, the body lengthened to the minimum height; the outline is the
 * half ellipses of the ends with the outer separation and the lines between them; the path is the body and the half of
 * the near end that shows. With cylinder uses custom fill, the body and the near end are filled behind it in their
 * colors (4304-4331).
 */
export function cylinder(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k);
	var iy = f.innerYsep;
	var Y = f.Y;
	var rx = k.get("shapeAspect") * Y,
		ry = minimumHalf(k, "minimumWidth", Y);
	var lw = input.lw;
	var eps = rx * Math.cos(Math.asin((ry - iy) / ry));
	// (the length lw/2 + 2X + 3rx − eps at least the minimum height: X widened, the rest kept)
	var X = minimumHalf(k, "minimumHeight", f.X, (lw / 2 + 3 * rx - eps) / 2);
	var o = outerSep(k),
		oy = outerSeps(k).y;
	var Rx = rx + o,
		Ry = ry + o;
	var top = X + rx + lw / 2,
		bottom = -X + eps;
	var near = turn(c, f.rotate, {x: top, y: 0}),
		far = turn(c, f.rotate, {x: bottom, y: 0}),
		ax = turnVector(f.rotate, {x: Rx, y: 0}),
		ay = turnVector(f.rotate, {x: 0, y: Ry});
	var beforeTop = turn(c, f.rotate, {x: top, y: ry + oy}),
		afterTop = turn(c, f.rotate, {x: top, y: -ry - oy}),
		beforeBottom = turn(c, f.rotate, {x: bottom, y: -ry - oy}),
		afterBottom = turn(c, f.rotate, {x: bottom, y: ry + oy});
	// (the paths in the frame of the shape, shifted to the center and turned: 4284-4331)
	var inFrame = (pieces: Piece[]) => Piece.map((p) => turn(c, f.rotate, p), pieces);
	var end = (from: number, to: number) => Piece.arc({x: top, y: 0}, {x: rx, y: 0}, {x: 0, y: ry}, from, to);
	var farEnd = Piece.arc({x: bottom, y: 0}, {x: rx, y: 0}, {x: 0, y: ry}, 90, 270);
	var behind: ShapeUse[] = k.get("cylinderUsesCustomFill")
		? [
				{
					pieces: inFrame([
						Piece.move({x: bottom, y: ry}),
						...farEnd,
						Piece.line({x: top, y: -ry}),
						...end(270, 90),
						Piece.close()
					]),
					fill: true,
					stroke: false,
					fillColor: k.get("cylinderBodyFill")
				},
				{
					pieces: inFrame([Piece.move({x: top, y: ry}), ...end(90, -270), Piece.close()]),
					fill: true,
					stroke: false,
					fillColor: k.get("cylinderEndFill")
				}
			]
		: [];
	var outline: Outline = [
		Outlines.arc(near, ax, ay, -90, 90),
		Outlines.line(beforeTop, afterBottom),
		Outlines.arc(far, ax, ay, 90, 270),
		Outlines.line(beforeBottom, afterTop)
	];
	var path = inFrame([
		Piece.move({x: bottom, y: ry}),
		...farEnd,
		Piece.line({x: top, y: -ry}),
		...end(-90, 90),
		Piece.close(),
		Piece.move({x: top, y: ry}),
		...end(90, 270)
	]);
	return planAroundText(
		input.ex,
		outlineGeometry(c, outline, path, [
			["shape center", turn(c, f.rotate, {x: (rx + lw / 2 + eps) / 2, y: 0})],
			["before top", beforeTop],
			["top", turn(c, f.rotate, {x: top + Rx, y: 0})],
			["after top", afterTop],
			["before bottom", beforeBottom],
			["bottom", turn(c, f.rotate, {x: bottom - Rx, y: 0})],
			["after bottom", afterBottom]
		]),
		"on the outline",
		{behindBackground: behind}
	);
}
