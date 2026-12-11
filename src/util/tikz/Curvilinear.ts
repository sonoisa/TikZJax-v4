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
 *    tex/generic/pgf/libraries/pgflibrarycurvilinear.code.tex
 *    tex/generic/pgf/modules/pgfmodulenonlineartransformations.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the distances along a Bézier curve by the table of four lengths,
 *    the Bézier-orthogonal and Bézier-polar points, and the nonlinear transformation of a path with its division of
 *    the curves by the flatness, written over points and segments.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The curvilinear coordinates along a Bézier curve, and the nonlinear transformation of paths (section 27 of the
// specification, the bending of the tips).

import {divisionByZero} from "../../core/tikz/TikzError.js";
import {Geometry} from "./Geometry.js";
import type {Cubic, Point, Segment} from "./Geometry.js";
import {TikzUtil} from "./TikzUtil.js";

/**
 * A Bézier curve installed for curvilinear coordinates (\pgfsetcurvilinearbeziercurve, pgflibrarycurvilinear.code.tex
 * 67-149; a curve of no length in sp is an error, as PGF divides by its length, 98): the times of the lengths of the curve
 * are a table of four lengths, at the time t₁ = 1/(the length of the control polygon) and at 2t₁, 4t₁ and 8t₁, and a
 * distance is the time interpolated linearly in it. PGF means to divide t₁ by its length when that is over 1pt
 * (106-119), but its test \ifdim is expanded while TeX still reads the unit of the length before it (106-107), so that
 * it compares the length that the register held before, 0pt where no table was made before in the group; t₁ is not
 * divided here, as TikZ does not divide the table of the end of a path (section 27, CurveTable). TikZ divides that of
 * the start after a table of the end whose length is over 1pt, which is not copied (section 38,
 * issue-curve-table-both-ends).
 */
export class Curvilinear {
	readonly curve: Cubic;
	private time: number;
	private lengths: [number, number, number, number];

	constructor(curve: Cubic) {
		this.curve = curve;
		var a = curve[0];
		var total =
			Geometry.len(Geometry.sub(curve[1], curve[0])) +
			Geometry.len(Geometry.sub(curve[2], curve[1])) +
			Geometry.len(Geometry.sub(curve[3], curve[2]));
		if (TikzUtil.sameDimension(total, 0)) {
			throw divisionByZero("the curve of the bending of a tip has no length");
		}
		var t = 1 / total;
		var la = Geometry.len(Geometry.sub(this.point(t), a));
		var lb = Geometry.len(Geometry.sub(this.point(2 * t), this.point(t))) + la;
		var lc = Geometry.len(Geometry.sub(this.point(4 * t), this.point(2 * t))) + lb;
		var ld = Geometry.len(Geometry.sub(this.point(8 * t), this.point(4 * t))) + lc;
		this.time = t;
		this.lengths = [la, lb, lc, ld];
	}

	/** The point of the curve at the time t. */
	point(t: number): Point {
		return Geometry.cubicPoint(this.curve, t);
	}

	/**
	 * DistanceToTime(x): the time at the distance x along the curve, linear in the pieces of the table
	 * (\pgfcurvilineardistancetotime, 243-258, and \pgf@curvilinear@comp@a…e, 156-228).
	 */
	distanceToTime(x: number): number {
		var t = this.time,
			l = this.lengths;
		// (the distance compares with the lengths of the table as dimensions: \ifdim, 245-253)
		if (TikzUtil.compareDimensions(x, l[2]) < 0) {
			if (TikzUtil.compareDimensions(x, l[0]) < 0) {
				return x * (t / l[0]);
			}
			if (TikzUtil.compareDimensions(x, l[1]) < 0) {
				var qb = t / (l[1] - l[0]);
				return x * qb + (t - qb * l[0]);
			}
			var qc = t / ((l[2] - l[1]) / 2);
			return x * qc + (2 * t - qc * l[1]);
		}
		if (TikzUtil.compareDimensions(x, l[3]) < 0) {
			var qd = t / ((l[3] - l[2]) / 4);
			return x * qd + (4 * t - qd * l[2]);
		}
		return x * ((8 * t) / l[3]);
	}

	/**
	 * The point at the time t, with the direction back to the start of the curve there: the difference of the two
	 * points of the second step of de Casteljau, the earlier less the later (\pgfpointcurveattime, pgfcorepoints.code.tex
	 * 528-563, leaves them in \pgf@xb and \pgf@xa).
	 */
	pointAndBack(t: number): {p: Point; back: Point} {
		var d = Geometry.deCasteljau(this.curve, t);
		return {p: d.m, back: Geometry.sub(d.p012, d.p123)};
	}

	/**
	 * Orthogonal(x, y): the point at the distance x along the curve, moved by y along the normal of the curve there; a
	 * degenerate tangent (both coordinates within 0.0001pt) is taken from the start to the second control point, or to
	 * the end (\pgfpointcurvilinearbezierorthogonal, \pgf@diff@curvi@ac, 284-319).
	 */
	orthogonal(x: number, y: number): Point {
		var r = this.pointAndBack(this.distanceToTime(x));
		var v = r.back;
		if (Geometry.within(v, 0.0001)) {
			var c = this.curve;
			v = Geometry.sub(c[2], c[0]);
			if (Geometry.within(v, 0.0001)) {
				v = Geometry.sub(c[3], c[0]);
			}
			v = Geometry.mul(-1, v);
		}
		var n = Geometry.unit({x: v.y, y: -v.x});
		return Geometry.add(r.p, Geometry.mul(y, n));
	}

	/**
	 * Polar(x, y): the point at the distance |(x, y)| along the curve (negative when x < 0), turned about the start of
	 * the curve by the angle of (x, y) (of (−x, −y) when x < 0; 0 for the origin, both in sp) (\pgfpointcurvilinearbezierpolar,
	 * 335-375).
	 */
	polar(x: number, y: number): Point {
		var u = TikzUtil.sameDimension(x, 0) && TikzUtil.sameDimension(y, 0) ? {x: 1, y: 0} : Geometry.unit({x: x, y: y});
		var back = TikzUtil.compareDimensions(x, 0) < 0;
		if (back) {
			u = Geometry.mul(-1, u);
		}
		var d = Math.hypot(x, y) * (back ? -1 : 1);
		var a = this.curve[0],
			b = Geometry.sub(this.point(this.distanceToTime(d)), a);
		return Geometry.add(a, {x: u.x * b.x - u.y * b.y, y: u.y * b.x + u.x * b.y});
	}
}

/** The flatness of the division of the curves in a nonlinear transformation (\pgftransformnonlinearflatness, 5pt). */
const FLATNESS = 5;

/**
 * NonlinearPath(path, f): the path transformed by the nonlinear transformation f
 * (pgfmodulenonlineartransformations.code.tex 154-340): a move is its point transformed; a line between points within
 * 0.1pt is a line, and else the curve with its supports at a third and two thirds; a curve whose supports are further
 * than the flatness from each other or from its ends is divided at its middle, and else its points are transformed;
 * a close draws the line back to the start when it is not within 0.01pt.
 */
export function nonlinearPath(path: Segment[], f: (p: Point) => Point): Segment[] {
	var out: Segment[] = [];
	var start: Point = {x: 0, y: 0},
		last: Point = {x: 0, y: 0};
	// (the points within a distance, and the supports within the flatness, compare as dimensions: 193, 253-264, 333)
	var curve = function (s1: Point, s2: Point, e: Point): void {
		var supports = [Geometry.sub(s1, s2), Geometry.sub(s1, last), Geometry.sub(s2, e)];
		if (
			supports.some(
				(v) =>
					TikzUtil.compareDimensions(v.x, FLATNESS) > 0 ||
					TikzUtil.compareDimensions(v.x, -FLATNESS) < 0 ||
					TikzUtil.compareDimensions(v.y, FLATNESS) > 0 ||
					TikzUtil.compareDimensions(v.y, -FLATNESS) < 0
			)
		) {
			var d = Geometry.deCasteljau([last, s1, s2, e], 0.5);
			curve(Geometry.mul(0.5, Geometry.add(last, s1)), d.p012, d.m);
			curve(d.p123, Geometry.mul(0.5, Geometry.add(s2, e)), e);
			return;
		}
		out.push({op: "C", c1: f(s1), c2: f(s2), p: f(e)});
		last = e;
	};
	var line = function (p: Point): void {
		if (Geometry.within(Geometry.sub(last, p), 0.1)) {
			out.push({op: "L", p: f(p)});
			last = p;
			return;
		}
		curve(
			Geometry.add(Geometry.mul(2 / 3, last), Geometry.mul(1 / 3, p)),
			Geometry.add(Geometry.mul(1 / 3, last), Geometry.mul(2 / 3, p)),
			p
		);
	};
	path.forEach(function (s) {
		if (s.op === "M") {
			out.push({op: "M", p: f(s.p)});
			start = s.p;
			last = s.p;
		} else if (s.op === "L") {
			line(s.p);
		} else if (s.op === "C") {
			curve(s.c1, s.c2, s.p);
		} else {
			if (!Geometry.within(Geometry.sub(last, start), 0.01)) {
				line(start);
			}
			out.push({op: "Z"});
		}
	});
	return out;
}
