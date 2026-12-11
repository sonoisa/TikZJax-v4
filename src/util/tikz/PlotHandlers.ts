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
 *    tex/generic/pgf/modules/pgfmoduleplot.code.tex
 *    tex/generic/pgf/libraries/pgflibraryplothandlers.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the plot handlers (lines, polygons, smooth and closed curves,
 *    the constant and jump plots, the combs and the bars) and the points that have marks, written as functions from
 *    the points of a plot to the pieces of a path (src/util/tikz/PathConstruction.ts).
 *  This is a modified version and is not the original PGF/TikZ.
 */

import {Geometry} from "./Geometry.js";
import type {Point, Segment, PathData} from "./Geometry.js";
import {Piece} from "./PathConstruction.js";

/** The names of the plot handlers (the keys of TikZ that choose them: tikz.code.tex 1233-1266). */
export type PlotHandlerName =
	| "lineto"
	| "polygon"
	| "curveto"
	| "closedcurve"
	| "xcomb"
	| "ycomb"
	| "polarcomb"
	| "ybar"
	| "xbar"
	| "ybarinterval"
	| "xbarinterval"
	| "const"
	| "constright"
	| "constmid"
	| "jumpleft"
	| "jumpright"
	| "jumpmid"
	| "discard";

/** The parameters of the plot handlers: the tension of the curves and the sizes of the bars. */
export interface PlotParams {
	// the factor of the curves, 0.2775 of the tension (\pgfsetplottension)
	tension: number;
	// bar width and bar shift (in the coordinates of the points), bar interval width and bar interval shift (factors)
	barWidth: number;
	barShift: number;
	intervalWidth: number;
	intervalShift: number;
	// whether \pgfpathrectangle makes the bars as \pgf@specialrect (SpecialRect of the plot)
	specialRect: boolean;
}

/** The bar of \pgfpathrectangle{c}{(w, h)} (Piece.rectangle). */
function bar(c: Point, w: number, h: number, params: PlotParams): Piece[] {
	return Piece.rectangle(c, {x: c.x + w, y: c.y + h}, params.specialRect);
}

/**
 * PlotPath(h, ps, line, params): the pieces of the path that the handler h makes of the points ps of a plot (in the
 * coordinates of the plot, before its transformation): the bars are \pgfpathrectangle, the others are made by
 * \pgfpathmoveto, \pgfpathlineto, \pgfpathcurveto and \pgfpathclose (Piece.made). The first point is a move-to, or a
 * line-to with line (--plot: \pgfsetlinetofirstplotpoint) for the handlers that start with the first action. The zero
 * level of the combs and the bars is 0 (\pgfplotyzerolevelstreamconstant{0pt}).
 */
export function plotPath(h: PlotHandlerName, ps: Point[], line: boolean, params: PlotParams): Piece[] {
	switch (h) {
		case "ybar":
			return ps.flatMap(function (p) {
				return bar({x: p.x - params.barWidth / 2 + params.barShift, y: 0}, params.barWidth, p.y, params);
			});
		case "xbar":
			return ps.flatMap(function (p) {
				return bar({x: 0, y: p.y - params.barWidth / 2 + params.barShift}, p.x, params.barWidth, params);
			});
		case "ybarinterval":
		case "xbarinterval":
			return barInterval(ps, params, h === "ybarinterval");
		default:
			return lineSegments(h, ps, line, params).map(Piece.made);
	}
}

/** The segments of the handlers h other than the bars (PlotPath). */
function lineSegments(h: PlotHandlerName, ps: Point[], line: boolean, params: PlotParams): PathData {
	var out: Segment[] = [];
	var first = function (p: Point): void {
		out.push(line ? {op: "L", p: p} : {op: "M", p: p});
	};
	var n = ps.length;
	switch (h) {
		case "lineto":
			ps.forEach(function (p, i) {
				if (i === 0) {
					first(p);
				} else {
					out.push({op: "L", p: p});
				}
			});
			return out;
		case "polygon":
			ps.forEach(function (p, i) {
				out.push(i === 0 ? {op: "M", p: p} : {op: "L", p: p});
			});
			if (n > 0) {
				out.push({op: "Z"});
			}
			return out;
		case "curveto":
			return curveTo(ps, first, out, params.tension);
		case "closedcurve":
			return closedCurve(ps, out, params.tension);
		case "ycomb":
			ps.forEach(function (p) {
				out.push({op: "M", p: {x: p.x, y: 0}}, {op: "L", p: p});
			});
			return out;
		case "xcomb":
			ps.forEach(function (p) {
				out.push({op: "M", p: {x: 0, y: p.y}}, {op: "L", p: p});
			});
			return out;
		case "polarcomb":
			ps.forEach(function (p) {
				out.push({op: "M", p: {x: 0, y: 0}}, {op: "L", p: p});
			});
			return out;
		case "discard":
			return out;
		default:
			return stepPlot(h, ps, first, out);
	}
}

/**
 * The smooth curve (\pgfplothandlercurveto): each inner point has the support points along the line between its
 * neighbours, the tension times that difference.
 */
function curveTo(ps: Point[], first: (p: Point) => void, out: Segment[], t: number): PathData {
	if (ps.length === 0) {
		return out;
	}
	first(ps[0]);
	if (ps.length === 1) {
		return out;
	}
	var a = ps[0],
		b = ps[1],
		support = ps[0];
	for (var i = 2; i < ps.length; i++) {
		var d = Geometry.mul(t, Geometry.sub(ps[i], a));
		out.push({op: "C", c1: support, c2: Geometry.sub(b, d), p: b});
		support = Geometry.add(b, d);
		a = b;
		b = ps[i];
	}
	out.push({op: "C", c1: support, c2: b, p: b});
	return out;
}

/**
 * The closed smooth curve (\pgfplothandlerclosedcurve): the curve through the points from the second, around to the
 * first and the second again, closed; the supports of each point along the line between its neighbours, as curveTo.
 */
function closedCurve(ps: Point[], out: Segment[], t: number): PathData {
	if (ps.length < 2) {
		return out;
	}
	out.push({op: "M", p: ps[1]});
	if (ps.length < 3) {
		return out;
	}
	var around = ps.slice(1).concat([ps[0], ps[1]]);
	// (the support before the second point, from the first and the third)
	var d0 = Geometry.mul(t, Geometry.sub(ps[2], ps[0]));
	var presupport = Geometry.sub(ps[1], d0);
	var support = Geometry.add(ps[1], d0);
	for (var i = 1; i < around.length - 1; i++) {
		var d = Geometry.mul(t, Geometry.sub(around[i + 1], around[i - 1]));
		out.push({op: "C", c1: support, c2: Geometry.sub(around[i], d), p: around[i]});
		support = Geometry.add(around[i], d);
	}
	out.push({op: "C", c1: support, c2: presupport, p: ps[1]});
	out.push({op: "Z"});
	return out;
}

/** The bars of the intervals between the points (\pgfplothandlerybarinterval, \pgfplothandlerxbarinterval). */
function barInterval(ps: Point[], params: PlotParams, y: boolean): Piece[] {
	var out: Piece[] = [];
	for (var i = 1; i < ps.length; i++) {
		var s = y ? ps[i - 1].x : ps[i - 1].y,
			e = y ? ps[i].x : ps[i].y,
			height = y ? ps[i - 1].y : ps[i - 1].x;
		var w = params.intervalWidth * (e - s);
		var start = s + params.intervalShift * (e - s) - w / 2;
		out.push(...(y ? bar({x: start, y: 0}, w, height, params) : bar({x: 0, y: start}, height, w, params)));
	}
	return out;
}

/** The constant and the jump plots: the steps between the points (\pgfplothandlerconstantlineto and the others). */
function stepPlot(h: PlotHandlerName, ps: Point[], first: (p: Point) => void, out: Segment[]): PathData {
	ps.forEach(function (p, i) {
		if (i === 0) {
			first(p);
			return;
		}
		var q = ps[i - 1],
			mid = (q.x + p.x) / 2;
		switch (h) {
			case "const":
				out.push({op: "L", p: {x: p.x, y: q.y}}, {op: "L", p: p});
				break;
			case "constright":
				out.push({op: "L", p: {x: q.x, y: p.y}}, {op: "L", p: p});
				break;
			case "constmid":
				out.push({op: "L", p: {x: mid, y: q.y}}, {op: "L", p: {x: mid, y: p.y}}, {op: "L", p: p});
				break;
			case "jumpleft":
				out.push({op: "L", p: {x: p.x, y: q.y}}, {op: "M", p: p});
				break;
			case "jumpright":
				out.push({op: "M", p: {x: q.x, y: p.y}}, {op: "L", p: p});
				break;
			case "jumpmid":
				out.push({op: "L", p: {x: mid, y: q.y}}, {op: "M", p: {x: mid, y: p.y}}, {op: "L", p: p});
				break;
		}
	});
	return out;
}

/**
 * MarkedPoints(n, repeat, phase, indices): the numbers (from 1) of the points of a plot of n points that have marks:
 * every repeat-th from the phase-th (\pgfplothandlermark), or those in the list of indices
 * (\pgfplothandlermarklisted, whose count starts at repeat − phase as well).
 */
export function markedPoints(n: number, repeat: number, phase: number, indices: number[] | undefined): number[] {
	var out: number[] = [];
	var count = repeat - phase;
	for (var i = 1; i <= n; i++) {
		count++;
		if (indices !== undefined) {
			if (indices.indexOf(count) >= 0) {
				out.push(i);
			}
		} else if (count >= repeat) {
			count = 0;
			out.push(i);
		}
	}
	return out;
}
