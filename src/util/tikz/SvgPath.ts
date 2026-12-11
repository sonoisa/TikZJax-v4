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
 *    tex/generic/pgf/libraries/pgflibrarysvg.path.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorepathconstruct.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Jonathan P. Spratte
 *    (pgflibrarysvg.path.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the reading of SVG path data (the numbers, the repeated
 *    commands, the smooth curves) and the center of an arc of SVG, in the numbers of JavaScript.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import type TexError from "@mathjax/src/js/input/tex/TexError.js";
import {error} from "../../core/tikz/TikzError.js";
import {Geometry} from "./Geometry.js";
import type {Point} from "./Geometry.js";
import {TikzUtil} from "./TikzUtil.js";

/**
 * A piece of an SVG path, in its coordinates (pt, before the transformations): a move, a line, a cubic curve, a
 * close, or an arc of an ellipse whose center is c and whose half axes are va and vb, from the angle s to e (degrees).
 */
export type SvgPiece =
	| {op: "M"; p: Point}
	| {op: "L"; p: Point}
	| {op: "C"; c1: Point; c2: Point; p: Point}
	| {op: "Z"}
	| {op: "A"; c: Point; va: Point; vb: Point; s: number; e: number; p: Point};

/** The numbers that each command reads at once (\pgf@lib@svg@read@nums). */
const ARITY: Record<string, number> = {M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0};

/** A token of SVG path data: a command (its letter), or a number. */
type SvgToken = {kind: "command"; command: string} | {kind: "number"; value: number};

/**
 * The tokens of SVG path data: the commands, and the numbers (a sign, the digits with one '.', and an exponent; a
 * second '.' or a sign begins the next number), with spaces and commas between them.
 */
function tokens(data: string): SvgToken[] {
	var out: SvgToken[] = [];
	var re = /\s+|,|([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(.)/g;
	var m: RegExpExecArray | null;
	while ((m = re.exec(data)) !== null) {
		if (m[1] !== undefined) {
			out.push({kind: "command", command: m[1]});
		} else if (m[2] !== undefined) {
			// (as Finite of the expressions: TikZ stops with Number too big)
			if (!isFinite(Number(m[2]))) {
				throw error("the number " + m[2] + " of SVG path data is not a finite number");
			}
			out.push({kind: "number", value: Number(m[2])});
		} else if (m[3] !== undefined) {
			throw error("the character " + m[3] + " is not in SVG path data");
		}
	}
	return out;
}

export const SvgPath = {
	/**
	 * The pieces of the SVG path data, from the point start (the last point of the path, used when the data does not
	 * begin with a move; subpath is the start of the subpath of the path, where z goes before a move): each command
	 * reads its numbers again while there are enough, a move then going on as a line (\pgfpathsvg,
	 * pgflibrarysvg.path.code.tex).
	 */
	read: function (data: string, start: Point, subpath: Point): SvgPiece[] {
		var out: SvgPiece[] = [];
		var cur = start,
			initial = subpath;
		// the last control point of a cubic and of a quadratic curve, for S and T (undefined after the other commands)
		var cubicLast: Point | undefined = undefined,
			quadLast: Point | undefined = undefined;
		var ts = tokens(data);
		// (numbers that no command reads are an error: TikZ reads them with the numbers of the commands before, a bug,
		// section 38, issue-svg-incomplete)
		var stray = function (): TexError {
			return error("a number of SVG path data is not read by a command (" + data.trim() + ")");
		};
		// (the n numbers from the token j, if there are n numbers there)
		var numbersAt = function (j: number, n: number): number[] | undefined {
			var out: number[] = [];
			for (var k = j; k < j + n; k++) {
				var t = ts[k];
				if (t === undefined || t.kind !== "number") {
					return undefined;
				}
				out.push(t.value);
			}
			return out;
		};
		var i = 0;
		while (i < ts.length) {
			var token = ts[i++];
			if (token.kind === "number") {
				throw stray();
			}
			var cmd = token.command;
			var upper = cmd.toUpperCase(),
				rel = cmd !== upper;
			var n = ARITY[upper];
			if (upper === "Z") {
				out.push({op: "Z"});
				cur = initial;
				cubicLast = quadLast = undefined;
				continue;
			}
			var first = true;
			for (var a = numbersAt(i, n); a !== undefined; a = numbersAt(i, n)) {
				const nums = a;
				i += n;
				var base = rel ? cur : {x: 0, y: 0};
				var pt = function (k: number): Point {
					return Geometry.add(base, {x: nums[k], y: nums[k + 1]});
				};
				var kind = upper === "M" && !first ? "L" : upper;
				first = false;
				switch (kind) {
					case "M":
						cur = initial = pt(0);
						out.push({op: "M", p: cur});
						cubicLast = quadLast = undefined;
						break;
					case "L":
						cur = pt(0);
						out.push({op: "L", p: cur});
						cubicLast = quadLast = undefined;
						break;
					case "H":
						cur = {x: (rel ? cur.x : 0) + nums[0], y: cur.y};
						out.push({op: "L", p: cur});
						cubicLast = quadLast = undefined;
						break;
					case "V":
						cur = {x: cur.x, y: (rel ? cur.y : 0) + nums[0]};
						out.push({op: "L", p: cur});
						cubicLast = quadLast = undefined;
						break;
					case "C":
					case "S":
						var c1: Point =
							kind === "C" ? pt(0) : cubicLast !== undefined ? Geometry.sub(Geometry.mul(2, cur), cubicLast) : cur;
						var c2 = pt(kind === "C" ? 2 : 0),
							p = pt(kind === "C" ? 4 : 2);
						out.push({op: "C", c1: c1, c2: c2, p: p});
						cubicLast = c2;
						quadLast = undefined;
						cur = p;
						break;
					case "Q":
					case "T":
						var q: Point =
							kind === "Q" ? pt(0) : quadLast !== undefined ? Geometry.sub(Geometry.mul(2, cur), quadLast) : cur;
						var e = pt(kind === "Q" ? 2 : 0);
						// (\pgfpathquadraticcurveto, pgfcorepathconstruct.code.tex 251-269)
						out.push({
							op: "C",
							c1: Geometry.add(Geometry.mul(1 / 3, cur), Geometry.mul(2 / 3, q)),
							c2: Geometry.add(Geometry.mul(2 / 3, q), Geometry.mul(1 / 3, e)),
							p: e
						});
						quadLast = q;
						cubicLast = undefined;
						cur = e;
						break;
					case "A":
						var target = pt(5);
						// (a flag is set when it is not 0 as a dimension: pgfcorepathconstruct.code.tex 478-486)
						var arc = SvgPath.arc(
							cur,
							nums[0],
							nums[1],
							nums[2],
							!TikzUtil.sameDimension(nums[3], 0),
							!TikzUtil.sameDimension(nums[4], 0),
							target
						);
						if (arc !== undefined) {
							out.push(arc);
						}
						cubicLast = quadLast = undefined;
						cur = target;
						break;
				}
			}
			if (i < ts.length && ts[i].kind === "number") {
				throw stray();
			}
		}
		return out;
	},

	/**
	 * The arc of SVG from a to b, with the radii rx and ry, the turn phi of the x axis and the flags: a line for a radius
	 * of 0, nothing from a point to itself, else the ellipse of the center and the angles of the conversion of SVG 1.1
	 * F.6.5, with the radii scaled up when they are too small (F.6.6; \pgfpatharcto, pgfcorepathconstruct.code.tex
	 * 460-674). The center is found on the unit circle that the ellipse is scaled to, so that no number of the way
	 * overflows; the sweep flag gives the direction (F.6.5.6: PGF takes it from the large flag and the difference of
	 * the angles, which rounding decides for the end points of a diameter, section 38 issue-svg-arc-sweep). An arc
	 * whose end the numbers do not reach (radii too large for the angles to tell the end points apart) is an error.
	 */
	arc: function (
		a: Point,
		rx0: number,
		ry0: number,
		phi: number,
		large: boolean,
		sweep: boolean,
		b: Point
	): SvgPiece | undefined {
		var rx = Math.abs(rx0),
			ry = Math.abs(ry0);
		// (the radii and their scaling are the numbers of SVG 1.1 F.6.6, not dimensions: section 38,
		// issue-svg-arc-radii; the end points are points and compare as dimensions: \ifx of the points of
		// \pgfpatharcto, 499-501)
		if (rx === 0 || ry === 0) {
			return {op: "L", p: b};
		}
		if (Geometry.equals(a, b)) {
			return undefined;
		}
		var h = Geometry.applyLinear(Geometry.rotate(-phi), Geometry.mul(0.5, Geometry.sub(a, b)));
		// (the half chord on the unit circle, and its length)
		var u = {x: h.x / rx, y: h.y / ry};
		var L = Math.hypot(u.x, u.y);
		if (L > 1) {
			rx *= L;
			ry *= L;
			u = {x: u.x / L, y: u.y / L};
			L = 1;
		}
		// (the center on the unit circle is at the distance sqrt(1 - L²) from the middle of the chord, across it)
		var d = (Math.sqrt(Math.max(0, 1 - L * L)) * (large === sweep ? -1 : 1)) / L;
		var cu = {x: d * u.y, y: -d * u.x};
		var c = Geometry.add(
			Geometry.applyLinear(Geometry.rotate(phi), {x: rx * cu.x, y: ry * cu.y}),
			Geometry.mul(0.5, Geometry.add(a, b))
		);
		// (angles of points of the unit circle, numbers without a unit)
		var s = TikzUtil.numberAtan2(u.y - cu.y, u.x - cu.x);
		var delta = TikzUtil.numberAtan2(-u.y - cu.y, -u.x - cu.x) - s;
		if (!sweep && delta > 0) {
			delta -= 360;
		} else if (sweep && delta < 0) {
			delta += 360;
		}
		var e = s + delta;
		var va = Geometry.polar(phi, rx),
			vb = Geometry.polar(phi + 90, ry);
		var end = Geometry.add(Geometry.sub(a, Geometry.ellipsePoint(va, vb, s)), Geometry.ellipsePoint(va, vb, e));
		var size = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
		if (!(Math.hypot(end.x - b.x, end.y - b.y) <= 1e-9 * size)) {
			throw error(
				"the arc of SVG path data with the radii " +
					rx0 +
					" and " +
					ry0 +
					" cannot be computed with the numbers (its end is not reached)"
			);
		}
		return {op: "A", c: c, va: va, vb: vb, s: s, e: e, p: b};
	}
};
