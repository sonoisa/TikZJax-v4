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
 *    tex/generic/pgf/libraries/pgflibraryintersections.code.tex
 *    tex/generic/pgf/math/pgfmathfunctions.trigonometric.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorepoints.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the intersections of two paths by the subdivision of their
 *    curves, with the time of each on the first path, in the numbers of JavaScript; the angle of a vector as atan2
 *    of pgfmath gives it near the axes, and the normalised vector, with the coordinates compared in sp.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import {TikzUtil} from "./TikzUtil.js";

/** A point or a vector (pt; x to the right, y up). */
export interface Point {
	readonly x: number;
	readonly y: number;
}

/** An affine transformation: (x, y) is mapped to (a x + c y + e, b x + d y + f). */
export interface Transform {
	readonly a: number;
	readonly b: number;
	readonly c: number;
	readonly d: number;
	readonly e: number;
	readonly f: number;
}

/** A piece of a path (the points are in the canvas coordinates). */
export type Segment =
	| {readonly op: "M"; readonly p: Point}
	| {readonly op: "L"; readonly p: Point}
	| {readonly op: "C"; readonly c1: Point; readonly c2: Point; readonly p: Point}
	| {readonly op: "Z"};

/** A path: the subpaths, each of which starts with "M". */
export type PathData = readonly Segment[];

/** A rectangle (pt). */
export interface Rect {
	readonly x0: number;
	readonly y0: number;
	readonly x1: number;
	readonly y1: number;
}

/** A cubic Bezier curve. */
export type Cubic = [Point, Point, Point, Point];

/** An intersection of two paths, with its time on the first path (Geometry.intersections). */
export interface Solution {
	p: Point;
	t: number;
}

/** The directions of 0°, 90°, 180° and 270°. */
const QUARTER_TURNS: Point[] = [
	{x: 1, y: 0},
	{x: 0, y: 1},
	{x: -1, y: 0},
	{x: 0, y: -1}
];

export const Geometry = {
	point: function (x: number, y: number): Point {
		return {x: x, y: y};
	},

	origin: {x: 0, y: 0} as Point,

	add: function (p: Point, q: Point): Point {
		return {x: p.x + q.x, y: p.y + q.y};
	},

	sub: function (p: Point, q: Point): Point {
		return {x: p.x - q.x, y: p.y - q.y};
	},

	mul: function (k: number, p: Point): Point {
		return {x: k * p.x, y: k * p.y};
	},

	len: function (p: Point): number {
		return Math.sqrt(p.x * p.x + p.y * p.y);
	},

	dot: function (p: Point, q: Point): number {
		return p.x * q.x + p.y * q.y;
	},

	/**
	 * Whether p and q are the same point as TeX holds them, each coordinate in whole sp (Sp): PGF compares the points of
	 * a path as dimensions (\ifdim, or \ifx on their texts), and a point reached by two sums of numbers may differ
	 * from the other only in the last bits of a number of JavaScript.
	 */
	equals: function (p: Point, q: Point): boolean {
		return TikzUtil.sameDimension(p.x, q.x) && TikzUtil.sameDimension(p.y, q.y);
	},

	/**
	 * Whether both coordinates of v are strictly between −e and e as dimensions (Sp): the test of PGF that a difference of
	 * points is within e (\ifdim x<e\ifdim x>-e … for each coordinate).
	 */
	within: function (v: Point, e: number): boolean {
		return (
			TikzUtil.compareDimensions(v.x, e) < 0 &&
			TikzUtil.compareDimensions(v.x, -e) > 0 &&
			TikzUtil.compareDimensions(v.y, e) < 0 &&
			TikzUtil.compareDimensions(v.y, -e) > 0
		);
	},

	/**
	 * angle(p): the angle in degrees of the point p of pt dimensions, in (-180, 180], as the atan2 of pgfmath compares
	 * (pgfmathfunctions.trigonometric.code.tex 362-411): when Sp(p.y) is strictly between Sp(−0.001) and Sp(0.001),
	 * 180 for p.x below 0, 0 for p.x above 0, else −90 for p.y below 0 and 90 otherwise (so 90 for a segment of length
	 * 0); else the atan2 of the numbers (TikzUtil.numberAtan2). The angle of numbers without a unit (the math of the
	 * user, the points of the unit circle) is TikzUtil.numberAtan2.
	 */
	angle: function (p: Point): number {
		if (TikzUtil.compareDimensions(p.y, 0.001) < 0 && TikzUtil.compareDimensions(p.y, -0.001) > 0) {
			var sx = TikzUtil.compareDimensions(p.x, 0);
			return sx < 0 ? 180 : sx > 0 ? 0 : TikzUtil.compareDimensions(p.y, 0) < 0 ? -90 : 90;
		}
		return TikzUtil.numberAtan2(p.y, p.x);
	},

	/** (cos θ, sin θ), θ in degrees; exact at the quarter turns, as the sine and the cosine of PGF are there. */
	dir: function (degree: number): Point {
		var q = degree / 90;
		if (Number.isInteger(q)) {
			return QUARTER_TURNS[((q % 4) + 4) % 4];
		}
		var r = (degree * Math.PI) / 180;
		return {x: Math.cos(r), y: Math.sin(r)};
	},

	/** The point at the distance r from the origin in the direction θ (degrees): r·dir(θ) (\pgfpointpolar). */
	polar: function (degree: number, r: number): Point {
		return Geometry.mul(r, Geometry.dir(degree));
	},

	/**
	 * E(θ) = cos θ·va + sin θ·vb, θ in degrees: the point of the ellipse of the axes va and vb at the angle θ, from
	 * its center (its direction there is E(θ + 90) for the angles going up).
	 */
	ellipsePoint: function (va: Point, vb: Point, degree: number): Point {
		var d = Geometry.dir(degree);
		return {x: d.x * va.x + d.y * vb.x, y: d.x * va.y + d.y * vb.y};
	},

	/**
	 * Unit(w): the direction of a vector of pt dimensions, as \pgfpointnormalised (pgfcorepoints.code.tex 944-952):
	 * dir(angle(w)), a quarter turn for |Sp(w.y)| under Sp(0.001), and (0, 1) for (0, 0).
	 */
	unit: function (w: Point): Point {
		return Geometry.dir(Geometry.angle(w));
	},

	// ---- transformations

	identity: {a: 1, b: 0, c: 0, d: 1, e: 0, f: 0} as Transform,

	shift: function (v: Point): Transform {
		return {a: 1, b: 0, c: 0, d: 1, e: v.x, f: v.y};
	},

	/** The anticlockwise rotation by θ degrees. */
	rotate: function (degree: number): Transform {
		var r = (degree * Math.PI) / 180;
		var c = Math.cos(r),
			s = Math.sin(r);
		return {a: c, b: s, c: -s, d: c, e: 0, f: 0};
	},

	scale: function (sx: number, sy: number): Transform {
		return {a: sx, b: 0, c: 0, d: sy, e: 0, f: 0};
	},

	/** T ∘ U: (T ∘ U)(p) = T(U(p)). */
	compose: function (t: Transform, u: Transform): Transform {
		return {
			a: t.a * u.a + t.c * u.b,
			b: t.b * u.a + t.d * u.b,
			c: t.a * u.c + t.c * u.d,
			d: t.b * u.c + t.d * u.d,
			e: t.a * u.e + t.c * u.f + t.e,
			f: t.b * u.e + t.d * u.f + t.f
		};
	},

	/** The composition of the transformations, from the outside: compose(T1, compose(T2, ...)). */
	composeAll: function (...ts: Transform[]): Transform {
		var r = Geometry.identity;
		for (var i = 0; i < ts.length; i++) {
			r = Geometry.compose(r, ts[i]);
		}
		return r;
	},

	apply: function (t: Transform, p: Point): Point {
		return {x: t.a * p.x + t.c * p.y + t.e, y: t.b * p.x + t.d * p.y + t.f};
	},

	/** The segment with f applied to each of its points (with the control points): a new segment. */
	mapSegment: function (f: (p: Point) => Point, s: Segment): Segment {
		switch (s.op) {
			case "M":
				return {op: "M", p: f(s.p)};
			case "L":
				return {op: "L", p: f(s.p)};
			case "C":
				return {op: "C", c1: f(s.c1), c2: f(s.c2), p: f(s.p)};
			case "Z":
				return {op: "Z"};
		}
	},

	/** The linear part applied to the vector. */
	applyLinear: function (t: Transform, p: Point): Point {
		return {x: t.a * p.x + t.c * p.y, y: t.b * p.x + t.d * p.y};
	},

	inverse: function (t: Transform): Transform {
		var det = t.a * t.d - t.b * t.c;
		if (det === 0) {
			// (a degenerate transformation; its inverse maps every point to the translation)
			return {a: 0, b: 0, c: 0, d: 0, e: -t.e, f: -t.f};
		}
		var a = t.d / det,
			b = -t.b / det,
			c = -t.c / det,
			d = t.a / det;
		return {a: a, b: b, c: c, d: d, e: -(a * t.e + c * t.f), f: -(b * t.e + d * t.f)};
	},

	/** lin(T): T without its translation. */
	linear: function (t: Transform): Transform {
		return {a: t.a, b: t.b, c: t.c, d: t.d, e: 0, f: 0};
	},

	/**
	 * Whether the transformation only moves (its linear part is the identity: \ifpgf@pt@identity of PGF, which compares
	 * the texts of its parts, dimensions written in sp: pgfcoretransformations.code.tex 83-95, 270-273).
	 */
	isTranslation: function (t: Transform): boolean {
		return (
			TikzUtil.sameDimension(t.a, 1) &&
			TikzUtil.sameDimension(t.b, 0) &&
			TikzUtil.sameDimension(t.c, 0) &&
			TikzUtil.sameDimension(t.d, 1)
		);
	},

	isIdentity: function (t: Transform): boolean {
		return t.a === 1 && t.b === 0 && t.c === 0 && t.d === 1 && t.e === 0 && t.f === 0;
	},

	// ---- rectangles

	/**
	 * The rectangle extended to include the point (a new rectangle; undefined is the empty rectangle): the sides are the
	 * smallest and the largest coordinates as dimensions (\pgf@protocolsizes, pgfcorepathconstruct.code.tex 129-140).
	 */
	extend: function (r: Rect | undefined, p: Point): Rect {
		if (r === undefined) {
			return {x0: p.x, y0: p.y, x1: p.x, y1: p.y};
		}
		return {
			x0: TikzUtil.minDimension(r.x0, p.x),
			y0: TikzUtil.minDimension(r.y0, p.y),
			x1: TikzUtil.maxDimension(r.x1, p.x),
			y1: TikzUtil.maxDimension(r.y1, p.y)
		};
	},

	/**
	 * SegmentPoints(s): the points of a segment, the control points of a curve with its end (none for a close): the
	 * points that the size of a path counts as it is made (\pgf@protocolsizes, pgfcorepathconstruct.code.tex 85-97).
	 */
	segmentPoints: function (s: Segment): Point[] {
		switch (s.op) {
			case "M":
			case "L":
				return [s.p];
			case "C":
				return [s.c1, s.c2, s.p];
			case "Z":
				return [];
		}
	},

	/** PathRange(path): the range of the points of the segments of a path (undefined for a path without points). */
	pathRange: function (path: readonly Segment[]): Rect | undefined {
		var r: Rect | undefined = undefined;
		for (var i = 0; i < path.length; i++) {
			Geometry.segmentPoints(path[i]).forEach(function (p) {
				r = Geometry.extend(r, p);
			});
		}
		return r;
	},

	// ---- Bezier curves

	/** The points of de Casteljau of the cubic curve at the parameter t: m is the point of the curve at t. */
	deCasteljau: function (
		q: Cubic,
		t: number
	): {p01: Point; p12: Point; p23: Point; p012: Point; p123: Point; m: Point} {
		var lerp = function (p: Point, r: Point): Point {
			return {x: p.x + t * (r.x - p.x), y: p.y + t * (r.y - p.y)};
		};
		var p01 = lerp(q[0], q[1]),
			p12 = lerp(q[1], q[2]),
			p23 = lerp(q[2], q[3]);
		var p012 = lerp(p01, p12),
			p123 = lerp(p12, p23);
		return {p01: p01, p12: p12, p23: p23, p012: p012, p123: p123, m: lerp(p012, p123)};
	},

	/** The point at the parameter t of the cubic curve. */
	cubicPoint: function (q: Cubic, t: number): Point {
		return Geometry.deCasteljau(q, t).m;
	},

	/** The two halves of the cubic curve divided at the parameter t. */
	cubicSplit: function (q: Cubic, t: number): [Cubic, Cubic] {
		var d = Geometry.deCasteljau(q, t);
		return [
			[q[0], d.p01, d.p012, d.m],
			[d.m, d.p123, d.p23, q[3]]
		];
	},

	/**
	 * The point at the parameter t and the tangent there (the difference of the last two points of de Casteljau), of
	 * length 0 where they meet: its direction is that of Unit (\pgftransformcurveattime, pgfcoretransformations.code.tex
	 * 566-590, normalises it with \pgfpointnormalised).
	 */
	cubicPointAndTangent: function (q: Cubic, t: number): [Point, Point] {
		var d = Geometry.deCasteljau(q, t);
		return [d.m, Geometry.sub(d.p123, d.p012)];
	},

	// ---- intersections (section 35 of the specification)

	/**
	 * The intersections of two paths given as their pieces (lines as 2 points, cubics as 4 points), in the order
	 * they are found, each with its time on the first path: the index of its piece and its parameter there (the time
	 * that sort by sorts by, \pgf@intersect@time@a of pgflibraryintersections.code.tex).
	 */
	intersections: function (ps: Point[][], qs: Point[][]): Solution[] {
		var res: Solution[] = [];
		for (var i = 0; i < ps.length; i++) {
			for (var j = 0; j < qs.length; j++) {
				var p = ps[i],
					q = qs[j];
				if (p.length === 2 && q.length === 2) {
					Geometry.lineLine(p[0], p[1], q[0], q[1], i, res);
				} else {
					Geometry.curveCurve(Geometry.asCubic(p), [i, i + 1], Geometry.asCubic(q), [0, 1], true, res);
				}
			}
		}
		return res;
	},

	/** The line piece (a, b) as a cubic curve, or the cubic itself. */
	asCubic: function (p: Point[]): Cubic {
		if (p.length === 4) {
			return [p[0], p[1], p[2], p[3]];
		}
		var a = p[0],
			b = p[1];
		var d = Geometry.sub(b, a);
		return [a, Geometry.add(a, Geometry.mul(1 / 3, d)), Geometry.add(a, Geometry.mul(2 / 3, d)), b];
	},

	/**
	 * The intersection of the lines (a, b) and (c, d), whose time is offset + its parameter on (a, b). The boxes, the
	 * parameters and the tolerance of 0.1pt compare as dimensions, as \pgf@iflinesintersect does (\ifdim:
	 * pgflibraryintersections.code.tex 556-606, 807-826).
	 */
	lineLine: function (a: Point, b: Point, c: Point, d: Point, offset: number, res: Solution[]): void {
		var e = 0.1;
		// (the ranges of the two lines, widened by e, do not meet)
		var ab = Geometry.extend(Geometry.extend(undefined, a), b),
			cd = Geometry.extend(Geometry.extend(undefined, c), d);
		if (
			TikzUtil.compareDimensions(ab.x1 + e, cd.x0) < 0 ||
			TikzUtil.compareDimensions(cd.x1 + e, ab.x0) < 0 ||
			TikzUtil.compareDimensions(ab.y1 + e, cd.y0) < 0 ||
			TikzUtil.compareDimensions(cd.y1 + e, ab.y0) < 0
		) {
			return;
		}
		var r = Geometry.sub(b, a),
			s = Geometry.sub(d, c);
		var den = r.x * s.y - r.y * s.x;
		if (den === 0) {
			return;
		}
		var w = Geometry.sub(c, a);
		var u = (w.x * s.y - w.y * s.x) / den;
		var v = (w.x * r.y - w.y * r.x) / den;
		// (each parameter is in [0, 1], or outside it by less than e along its line)
		var params: [number, Point][] = [
			[u, r],
			[v, s]
		];
		for (var [t, delta] of params) {
			var out = TikzUtil.compareDimensions(t, 0) < 0 ? -t : TikzUtil.compareDimensions(t, 1) > 0 ? t - 1 : 0;
			if (out !== 0 && TikzUtil.compareDimensions(out * (Math.abs(delta.x) + Math.abs(delta.y)), e) >= 0) {
				return;
			}
		}
		Geometry.addIntersection({p: Geometry.add(a, Geometry.mul(u, r)), t: offset + u}, res);
	},

	/**
	 * The intersections of the curves x and y, whose times are the ranges xt and yt; xFirst tells which is a piece of
	 * the first path (the curves change places at each split), whose time a solution takes (the middle of its range).
	 */
	curveCurve: function (
		x: Cubic,
		xt: [number, number],
		y: Cubic,
		yt: [number, number],
		xFirst: boolean,
		res: Solution[]
	): void {
		var bx = Geometry.controlBox(x),
			by = Geometry.controlBox(y);
		// (the boxes, and whether they are small, compare as dimensions, as \pgf@intersect@boundingbox@ifoverlap and
		// \pgf@@@intersectionofcurves do (\ifdim: pgflibraryintersections.code.tex 884-887): boxes that touch overlap,
		// also where the splits of the floating numbers leave a gap of 1e-12 at a point where the curves cross)
		if (
			TikzUtil.compareDimensions(bx.x1, by.x0) < 0 ||
			TikzUtil.compareDimensions(by.x1, bx.x0) < 0 ||
			TikzUtil.compareDimensions(bx.y1, by.y0) < 0 ||
			TikzUtil.compareDimensions(by.y1, bx.y0) < 0
		) {
			return;
		}
		if (
			[bx, by].every(
				(b) =>
					TikzUtil.compareDimensions(b.x1 - b.x0, 0.1) < 0 && TikzUtil.compareDimensions(b.y1 - b.y0, 0.1) < 0
			)
		) {
			var ft = xFirst ? xt : yt;
			Geometry.addIntersection(
				{
					p: {
						x: (bx.x0 + bx.x1 + by.x0 + by.x1) / 4,
						y: (bx.y0 + bx.y1 + by.y0 + by.y1) / 4
					},
					t: (ft[0] + ft[1]) / 2
				},
				res
			);
			return;
		}
		var halves = Geometry.cubicSplit(y, 0.5);
		var ym = (yt[0] + yt[1]) / 2;
		Geometry.curveCurve(halves[0], [yt[0], ym], x, xt, !xFirst, res);
		Geometry.curveCurve(halves[1], [ym, yt[1]], x, xt, !xFirst, res);
	},

	controlBox: function (q: Cubic): Rect {
		var r: Rect | undefined = undefined;
		for (var i = 0; i < 4; i++) {
			r = Geometry.extend(r, q[i]);
		}
		return r as Rect;
	},

	/**
	 * Adds a solution unless one is already within 1pt in both coordinates: PGF compares 0.1 of each difference with the
	 * tolerance 0.1pt as dimensions (\pgf@ifsolution@duplicate@, pgflibraryintersections.code.tex 1120-1132).
	 */
	addIntersection: function (s: Solution, res: Solution[]): void {
		for (var i = 0; i < res.length; i++) {
			if (
				TikzUtil.compareDimensions(0.1 * Math.abs(s.p.x - res[i].p.x), 0.1) < 0 &&
				TikzUtil.compareDimensions(0.1 * Math.abs(s.p.y - res[i].p.y), 0.1) < 0
			) {
				return;
			}
		}
		res.push(s);
	}
};
