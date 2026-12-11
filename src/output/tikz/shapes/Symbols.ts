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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.symbols.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the sizes and the points of the shapes forbidden sign, correct
 *    forbidden sign, magnifying glass, starburst, cloud, signal, tape and magnetic tape, in the numbers of JavaScript,
 *    with their anchors on one outline of each shape (OutlineShape.ts), and their background and foreground paths.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes of the library shapes.symbols (pgflibraryshapes.symbols.code.tex; section 28 of the specification).

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import type {Side, TapeBend} from "../../../util/tikz/ShapeKeyDeclarations.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import {
	COMPASS,
	boxOf,
	compassOf,
	compassSigns,
	halfSizes,
	isSide,
	minimumHalf,
	minimumHalfSizes,
	minimumRadius,
	onCircle,
	outerSep,
	outerSeps,
	planAroundText,
	sideOf,
	textCenter
} from "../NodeShapes.js";
import type {ShapeGeometry, ShapeInput, ShapePlan} from "../NodeShapes.js";
import {circleGeometry, circleOfText} from "./Core.js";
import {Outlines} from "./Outline.js";
import type {Outline, OutlinePart} from "./Outline.js";
import {
	RAD,
	borderFrame,
	cornerEllipse,
	cot,
	incircleRadius,
	offsetCorners,
	outlineGeometry,
	polygonGeometry,
	turn,
	withCompass
} from "./OutlineShape.js";

/**
 * The plan of a shape on the circle of circle with a foreground path: the anchors, the border and the background path
 * of circle; the foreground path that the center and the radius of the circle without the outer sep give.
 */
function circleWith(input: ShapeInput, foreground: (c: Point, r: number) => Piece[]): ShapePlan {
	var {c, r} = circleOfText(input);
	return planAroundText(input.ex, circleGeometry(c, r, outerSep(input.keys)), "at east and west", {
		foreground: foreground(c, r)
	});
}

/**
 * The declaration of forbidden sign (12-49): circle with the diagonal from the lower left to the upper right of the
 * circle without the outer sep as its foreground path.
 */
export function forbiddenSign(input: ShapeInput): ShapePlan {
	return circleWith(input, (c, r) => [Piece.move(onCircle(c, r, {x: -1, y: -1})), Piece.line(onCircle(c, r, {x: 1, y: 1}))]);
}

/** The declaration of correct forbidden sign (52-89): forbidden sign with the diagonal from the lower right to the upper left. */
export function correctForbiddenSign(input: ShapeInput): ShapePlan {
	return circleWith(input, (c, r) => [Piece.move(onCircle(c, r, {x: 1, y: -1})), Piece.line(onCircle(c, r, {x: -1, y: 1}))]);
}

/**
 * The declaration of magnifying glass (2569-2613): circle with a handle, the segment in the direction of the handle
 * angle from the circle without the outer sep to 1 + aspect times its radius.
 */
export function magnifyingGlass(input: ShapeInput): ShapePlan {
	var k = input.keys;
	var angle = k.get("magnifyingGlassHandleAngle"),
		aspect = k.get("magnifyingGlassHandleAspect");
	return circleWith(input, (c, r) => [
		Piece.move(Geometry.add(c, Geometry.polar(angle, r))),
		Piece.line(Geometry.add(c, Geometry.polar(angle, r + r * aspect)))
	]);
}

/**
 * The declaration of starburst (130-566): 2N points from the top, anticlockwise by 180/N degrees, the outer points on
 * the ellipse of the half sizes (√2 times those of the text box, unless the border uses the incircle) widened by the
 * height of each point, the inner points on that ellipse; the height of each outer point is drawn from the random
 * numbers of the seed (0: the whole height), as PGF draws one rnd for each outer point after it sets the seed. The
 * outline is turned by the border rotation, and so is the path (section 38, issue-starburst-path-rotate).
 */
export function starburst(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		f = borderFrame(halfSizes(s, k), k);
	var H = k.get("starburstPointHeight");
	var r = minimumHalfSizes(f.incircle ? {x: f.X, y: f.Y} : cornerEllipse({x: f.X, y: f.Y}), k, {x: H, y: H});
	var n = Math.trunc(k.get("starburstPoints"));
	var seed = k.get("randomStarburst");
	var heights = seed === 0 ? Array.from({length: n}, () => H) : input.random(seed, n).map((x) => 0.75 * H * x + 0.25 * H);
	var corners = offsetCorners(
		Array.from({length: 2 * n}, function (_, j) {
			var d = Geometry.dir(90 + (j * 180) / n);
			var h = j % 2 === 0 ? heights[j / 2]! : 0;
			return [
				`${j % 2 === 0 ? "outer" : "inner"} point ${Math.floor(j / 2) + 1}`,
				turn(c, f.rotate, {x: (r.x + h) * d.x, y: (r.y + h) * d.y})
			] as const;
		}),
		outerSep(k)
	);
	return planAroundText(input.ex, polygonGeometry(c, corners), "none");
}

/** A puff of a cloud: the circle of its arc, and the points where it starts and ends. */
interface Puff {
	readonly start: Point;
	readonly end: Point;
	readonly center: Point;
	readonly radius: number;
	readonly slope: number;
}

/**
 * The declaration of cloud (574-1416): the puffs between the points of the inner ellipse, each an arc of the puff arc
 * over its chord, the outer ellipse (X, Y) of the puffs from the text box (√2 times its half sizes, kept to the aspect
 * unless cloud ignores aspect), widened to the minimum sizes, and the inner ellipse found back from it. The border is
 * the outer side of the circles of the puffs widened by the outer sep, and the compass on it in the directions of the
 * half axes of the outer ellipse (823-878); the background path draws each puff by two curves, whose control points are
 * κ·ρ·tan(arc/4) from their ends, κ that of the curves of a quarter circle (the first curve without rounded corners).
 */
export function cloud(input: ShapeInput): ShapePlan {
	return planAroundText(input.ex, cloudOf(input).geometry, "none");
}

/**
 * CloudOf(input): the geometry of a cloud (Cloud), and its outer ellipse (X, Y) and inner ellipse, which the pointer of a
 * cloud callout reads (pgflibraryshapes.callouts.code.tex 807-932).
 */
export function cloudOf(input: ShapeInput): {geometry: ShapeGeometry; outer: Point; inner: Point} {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input);
	var puffs = k.get("cloudPuffs"),
		n = Math.trunc(puffs),
		step = 360 / puffs,
		arc = k.get("cloudPuffArc"),
		o = outerSep(k);
	var box = cornerEllipse(halfSizes(s, k));
	var e = k.get("cloudIgnoresAspect") ? box : keptToAspect(box, k.get("shapeAspect"));
	// (the outer ellipse that the puffs reach, and the inner ellipse of their ends found back from it, 651-710)
	var ch = Math.cos((step / 2) * RAD),
		q = (Math.sin((step / 2) * RAD) * (1 - Math.cos((arc / 2) * RAD))) / Math.sin((arc / 2) * RAD);
	var {x: X, y: Y} = minimumHalfSizes({x: ch * e.x + q * e.y, y: ch * e.y + q * e.x}, k);
	var det = ch * ch - q * q;
	var inner = {x: (ch * X - q * Y) / det, y: (ch * Y - q * X) / det};
	var at = function (theta: number): Point {
		var d = Geometry.dir(theta);
		return {x: c.x + inner.x * d.x, y: c.y + inner.y * d.y};
	};
	var list: Puff[] = Array.from({length: n}, function (_, j) {
		var a0 = 90 - step / 2 + j * step;
		var start = at(a0),
			end = j === n - 1 ? at(90 - step / 2) : at(a0 + step);
		var slope = Geometry.angle(Geometry.sub(start, end));
		var chord = Geometry.len(Geometry.sub(start, end));
		var radius = chord / (2 * Math.sin((arc / 2) * RAD));
		var height = radius * (1 - Math.cos((arc / 2) * RAD));
		var center = Geometry.add(start, Outlines.rotateAround({x: -chord / 2, y: height - radius}, {x: 0, y: 0}, slope));
		return {start: start, end: end, center: center, radius: radius, slope: slope};
	});
	var outline = list.map((p) => Outlines.arc(p.center, {x: p.radius + o, y: 0}, {x: 0, y: p.radius + o}, 0, 360));
	var anchors = list.map((p, j): [string, Point] => [
		`puff ${j + 1}`,
		Geometry.add(p.center, Geometry.polar(p.slope + 90, p.radius + o))
	]);
	return {
		geometry: outlineGeometry(c, outline, cloudPath(list, arc), anchors, {x: X, y: Y}),
		outer: {x: X, y: Y},
		inner: inner
	};
}

/**
 * KeptToAspect(e, a): the half axes e of an ellipse kept to the aspect a (x over y), each at least that of e, as \ifdim
 * compares them (cloud, 640-650).
 */
function keptToAspect(e: Point, aspect: number): Point {
	var x = TikzUtil.maxDimension(aspect * e.y, e.x),
		y = x / aspect;
	return TikzUtil.compareDimensions(y, e.y) < 0 ? {x: aspect * e.y, y: e.y} : {x: x, y: y};
}

/** CloudPath(puffs, α): the background path of a cloud, each puff by its two curves (850-1081). */
function cloudPath(list: readonly Puff[], arc: number): Piece[] {
	var quarter = arc / 4;
	var out: Piece[] = [Piece.move(list[0]!.start)];
	list.forEach(function (p) {
		var scale = TikzConstants.circleKappa * p.radius * Math.tan(quarter * RAD);
		var lever = function (from: Point, theta: number, sign: number): Point {
			var v = {x: scale * Math.sin(quarter * RAD), y: sign * scale * Math.cos(quarter * RAD)};
			return Geometry.add(from, Outlines.rotateAround(v, {x: 0, y: 0}, theta));
		};
		var chord = Geometry.len(Geometry.sub(p.start, p.end));
		var height = p.radius * (1 - Math.cos((arc / 2) * RAD));
		var mid = Geometry.add(p.start, Outlines.rotateAround({x: -chord / 2, y: height}, {x: 0, y: 0}, p.slope));
		var r1 = 90 - quarter + p.slope,
			r2 = 90 + quarter + p.slope;
		// (the first curve without rounded corners: \pgfsetcornersarced{\pgfpointorigin}, 952-955)
		out.push(Piece.plain({op: "C", c1: lever(p.start, r1, 1), c2: lever(mid, r1, -1), p: mid}));
		out.push(Piece.curve(lever(mid, r2, 1), lever(p.end, r2, -1), p.end));
	});
	out.push(Piece.close());
	return out;
}

/** What a side of a signal is: none, the side that it points from (a notch), or the side that it points to. */
type SignalSide = "nowhere" | "from" | "to";

/**
 * SignalSides(from, to): the sides of a signal from its directions (1426-1493): every side none, then each direction
 * of from, then each of to; a side east or west puts north and south back to none, and a side north or south puts east
 * and west back to none.
 */
function signalSides(from: readonly Side[], to: readonly Side[]): Record<Side, SignalSide> {
	var sides: Record<Side, SignalSide> = {north: "nowhere", south: "nowhere", east: "nowhere", west: "nowhere"};
	var put = function (ds: readonly Side[], what: SignalSide) {
		ds.forEach(function (d) {
			sides[d] = what;
			// (the sides across d, those of the other axis)
			COMPASS.filter(isSide)
				.filter((p) => (p.d.x === 0) !== (compassSigns(d).x === 0))
				.forEach(function (p) {
					sides[p.name] = "nowhere";
				});
		});
	};
	put(from, "from");
	put(to, "to");
	return sides;
}

/**
 * The declaration of signal (1483-2091): the box of the half sizes (xa, ya), each side that it points to drawn out to a
 * point by the pointer angle, each side that it points from cut in by the same length, the sizes widened to the
 * minimum sizes with the points. Its corners are its eight points of the compass, clockwise from north (1586-1676): the
 * middle of a side, out by the pointer if the side points to; a corner, out along each axis by the pointer if the side
 * of that axis points from. Its compass is those corners moved out by the outer sep, the levels on its outline.
 */
export function signal(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		h = halfSizes(s, k);
	var sides = signalSides(k.get("signalFrom"), k.get("signalTo"));
	var t = cot(k.get("signalPointerAngle") / 2);
	var vertical = (sides.north !== "nowhere" ? 1 : 0) + (sides.south !== "nowhere" ? 1 : 0),
		horizontal = (sides.east !== "nowhere" ? 1 : 0) + (sides.west !== "nowhere" ? 1 : 0);
	// (the height first, with the pointers north and south of the half width of the text, and then the width with the
	// pointers east and west of that height)
	var ya = minimumHalf(k, "minimumHeight", h.y, (vertical * (t * h.x)) / 2),
		xb = t * ya;
	var xa = minimumHalf(k, "minimumWidth", h.x, (horizontal * xb) / 2);
	var half = {x: xa, y: ya},
		pointer = {x: xb, y: t * xa};
	var pointAt = function (d: Point): Point {
		var what: SignalSide = d.x === 0 || d.y === 0 ? "to" : "from";
		var along = (a: "x" | "y") => (d[a] === 0 ? 0 : d[a] * (half[a] + (sides[sideOf(a, d[a])] === what ? pointer[a] : 0)));
		return {x: c.x + along("x"), y: c.y + along("y")};
	};
	// (the corners in the order of the compass, which they are on the border)
	var corners = offsetCorners(
		COMPASS.map((p) => [undefined, pointAt(p.d)] as const),
		outerSep(k)
	);
	var compass = new Map(COMPASS.map((p, i) => [p.name, corners[i]!.border]));
	return planAroundText(input.ex, polygonGeometry(c, corners, undefined, compass), "on the outline");
}

/**
 * The declaration of tape (2113-2555): the box of the half sizes (widened to the minimum sizes with the bends), whose
 * top and bottom sides bend by quarter arcs of the ellipse (√½·hw, (2 + √2)·b/2) between their ends and their
 * middles, in and out (the left half in), out and in, or not (none); the bottom is the top turned by 180 degrees (the
 * height of a bottom of none as that of a top of none: section 38, issue-tape-bottom-none). The border is the outline
 * of the drawn sides moved out by the outer seps (the arcs that bend out widened, those that dip in narrowed), and the
 * anchors at an angle are on it also where the side dips in (section 38, issue-tape-valley-anchors). Its compass: the
 * corners at the ends of the sides moved out along their miters, each by the bend of its own side (section 38,
 * issue-tape-south-anchors), north and south at the center between them, east and west on its border; the levels at
 * the x of east and west.
 */
export function tape(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input),
		h = halfSizes(s, k),
		o = outerSeps(k);
	var top = k.get("tapeBendTop"),
		bottom = k.get("tapeBendBottom");
	var b2 = k.get("tapeBendHeight") / 2;
	var bends = (top !== "none" ? 1 : 0) + (bottom !== "none" ? 1 : 0);
	var {x: hw, y: hh} = minimumHalfSizes(h, k, {x: 0, y: bends * b2});
	var ry = (2 + Math.SQRT2) * b2,
		rx = Math.SQRT1_2 * hw;
	// (half the angle of the ratio of the radii: a number without a unit, 2194-2200)
	var half = TikzUtil.numberAtan2(ry, rx) / 2;
	var cotIn = cot(45 - half),
		cotOut = cot(90 - half);
	// (the height of a corner of a side of the bend: its end and the outer sep along the miter of its arc, 2246-2334)
	var cornerY = function (bend: TapeBend, inAtCorner: boolean): number {
		return bend === "none" ? o.y : b2 + (inAtCorner ? cotIn : cotOut) * o.y;
	};
	var at = (x: number, y: number): Point => ({x: c.x + x, y: c.y + y});
	// (the corner of the signs d: on the side of its sign along y, which bends in at the corner where its bend begins
	// with in on that end: out and in at north east and south west, in and out at north west and south east)
	var corner = function (d: Point): Point {
		var bend = d.y > 0 ? top : bottom;
		return at(d.x * (hw + o.x), d.y * (hh + cornerY(bend, bend === (d.x * d.y > 0 ? "out and in" : "in and out"))));
	};
	var path: Piece[] = [Piece.move(at(-hw, 0)), Piece.line(at(-hw, hh))];
	var outline: OutlinePart[] = [];
	// (a side, sy 1 the top and −1 the bottom, drawn from its end at x = −sy·hw; it gives the points where its outline
	// meets the left and the right sides, which are the lines x = ∓(hw + outer xsep), 2377-2555)
	var side = function (bend: TapeBend, sy: number): {left: Point; right: Point} {
		if (bend === "none") {
			path.push(Piece.line(at(sy * hw, sy * hh)));
			var l = at(-hw - o.x, sy * (hh + o.y)),
				r = at(hw + o.x, sy * (hh + o.y));
			outline.push(Outlines.line(l, r));
			return {left: l, right: r};
		}
		var y = sy * (hh + b2);
		path.push(Piece.line(at(-sy * hw, y)));
		var halves: [boolean, number][] = [
			[bend === "in and out", -sy * hw],
			[bend !== "in and out", 0]
		];
		var ends: Point[] = [];
		halves.forEach(function ([dips, x0], i) {
			// (an arc that dips in goes from 225 to 315 on the top, an arc that bends out from 135 to 45; the bottom
			// is the top turned by 180 degrees)
			var a = sy > 0 ? (dips ? 225 : 135) : dips ? 45 : 315,
				b = sy > 0 ? (dips ? 315 : 45) : dips ? 135 : 225;
			var d = Geometry.dir(a);
			var center = at(x0 - rx * d.x, y - ry * d.y);
			path.push(...Piece.arc(center, {x: rx, y: 0}, {x: 0, y: ry}, a, b));
			// (on the border, the arc of the ellipse widened by the outer seps where it bends out and narrowed where
			// it dips in, from the middle of the side, where the two arcs meet, to where it meets the left or the
			// right side, as PGF takes the arcs on to 5 and 175 or 185 and 355 degrees)
			var m = dips ? -1 : 1;
			var radii = {x: rx + m * o.x, y: ry + m * o.y};
			var outer = i === 0 ? a : b,
				middle = i === 0 ? b : a;
			var sideX = Math.sign(Geometry.dir(outer).x) * (hw + o.x);
			var k = Math.min(Math.max((c.x + sideX - center.x) / radii.x, -1), 1);
			var phi = Geometry.dir(outer).y > 0 ? Math.acos(k) / RAD : 360 - Math.acos(k) / RAD;
			var end = Geometry.add(center, {x: radii.x * Geometry.dir(phi).x, y: radii.y * Geometry.dir(phi).y});
			var onSide = {x: c.x + sideX, y: end.y};
			outline.push(
				Outlines.arc(center, {x: radii.x, y: 0}, {x: 0, y: radii.y}, Math.min(phi, middle), Math.max(phi, middle)),
				Outlines.line(end, onSide)
			);
			ends.push(onSide);
		});
		return sy > 0 ? {left: ends[0]!, right: ends[1]!} : {left: ends[1]!, right: ends[0]!};
	};
	var upper = side(top, 1);
	path.push(Piece.line(at(hw, -hh)));
	var lower = side(bottom, -1);
	path.push(Piece.close());
	outline.push(Outlines.line(lower.right, upper.right), Outlines.line(upper.left, lower.left));
	var compass = compassOf(function (d) {
		if (d.x !== 0 && d.y !== 0) {
			return corner(d);
		}
		// (north and south at the center between the two corners of their side, east and west on the border)
		return d.y !== 0
			? {x: c.x, y: (corner({x: 1, y: d.y}).y + corner({x: -1, y: d.y}).y) / 2}
			: Outlines.ray(outline, c, d);
	});
	return planAroundText(input.ex, withCompass(c, outline, compass, path, []), "at east and west");
}

/**
 * The declaration of magnetic tape (2620-2771): the circle of the radius r (half the diagonal of the box with the inner
 * seps, or the minimum sizes) and its tail of the thickness tail·r to the right of its bottom, extended by tail extend;
 * the border the outline of the drawn shape moved out by the outer sep (section 38, issue-magnetic-tape-tail-border);
 * its compass on the circle of the radius R = r + the outer sep (OnCircle), but south east at the corner of the box of
 * that circle, under the tail (2700-2712); the levels at the x of east and west.
 */
export function magneticTape(input: ShapeInput): ShapePlan {
	var s = boxOf(input.boxes, "text"),
		k = input.keys,
		c = textCenter(input);
	var r = minimumRadius(incircleRadius(halfSizes(s, k)), k);
	// (the max and the min of pgfmath, which compare as \ifdim does, 2651-2655)
	var extend = TikzUtil.maxDimension(k.get("magneticTapeTailExtend"), 0),
		th = TikzUtil.minDimension(TikzUtil.maxDimension(k.get("magneticTapeTail"), 0), 1) * r,
		o = outerSep(k),
		R = r + o;
	var tailAngle = 360 - Math.asin((r - th) / r) / RAD;
	var right = r + extend + o;
	var at = (x: number, y: number): Point => ({x: c.x + x, y: c.y + y});
	var outline: Outline = [
		Outlines.arc(c, {x: R, y: 0}, {x: 0, y: R}, 0, 360),
		Outlines.line(at(0, -R), at(right, -R)),
		Outlines.line(at(right, -R), at(right, -r + th + o)),
		Outlines.line(at(0, -r + th + o), at(right, -r + th + o))
	];
	var compass = compassOf((d) => (d.x > 0 && d.y < 0 ? at(R, -R) : onCircle(c, R, d)));
	var path = [
		Piece.move(Geometry.add(c, Geometry.polar(tailAngle, r))),
		...Piece.arc(c, {x: r, y: 0}, {x: 0, y: r}, tailAngle, 360),
		...Piece.arc(c, {x: r, y: 0}, {x: 0, y: r}, 0, 270),
		Piece.line(at(r + extend, -r)),
		Piece.line(at(r + extend, -r + th)),
		Piece.close()
	];
	return planAroundText(
		input.ex,
		withCompass(c, outline, compass, path, [
			["tail east", at(right, -R + o + th / 2)],
			["tail south east", at(right, -R)],
			["tail north east", at(right, -R + o + th + o)]
		]),
		"at east and west"
	);
}
