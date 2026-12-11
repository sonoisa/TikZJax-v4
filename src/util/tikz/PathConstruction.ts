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
 *    tex/generic/pgf/basiclayer/pgfcorepathconstruct.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the constructions of a path (\pgfpathmoveto, \pgfpathlineto,
 *    \pgfpathcurveto, \pgfpathclose, \pgfpatharc, \pgfpatharcto, \pgfpathellipse, \pgfpathrectangle with
 *    \pgf@specialrect), each with the corner mark that it puts before its segment (\pgf@roundcornerifneeded), written
 *    as functions that return the pieces of a path.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The constructions of a path (section 25 of the specification, the constructions of the pieces): each returns the
// pieces that it makes, a segment with whether the corner at its end may be rounded. PGF decides this in the
// construction, which puts the mark of a rounded corner before its segment (\pgf@roundcornerifneeded,
// pgfcorepathconstruct.code.tex 75-77), not by the kind of the segment.

import {Geometry} from "./Geometry.js";
import type {Point, Segment, Transform} from "./Geometry.js";
import {TikzConstants} from "./TikzConstants.js";
import {TikzUtil} from "./TikzUtil.js";

/**
 * A piece of a path (Piece⟨s, mark⟩ of the specification): the segment s, and whether the corner at its end is rounded
 * when the path is used, by the radius of rounded corners where the piece is put in the path (EmitCanvas).
 */
export interface Piece {
	readonly s: Segment;
	readonly mark: boolean;
}

/** The arc of the ellipse of the axes va and vb about c from the angle a to b (in degrees), as its curves (ArcCurves). */
export function arcCurves(center: Point, va: Point, vb: Point, a: number, b: number): Segment[] {
	// (pieces of 90 degrees while more than 90 are left, 60 when 115 or less are left, then the rest: \pgfpatharc,
	// pgfcorepathconstruct.code.tex 289-335; \ifdim compares the angles left as lengths, in sp, so that an angle that a
	// computation leaves a little above 90, as that of an arc of SVG path data, is 90)
	var E = function (theta: number): Point {
		return Geometry.ellipsePoint(va, vb, theta);
	};
	var alpha = a;
	var pieces: [number, number][] = [];
	while (TikzUtil.compareDimensions(Math.abs(b - alpha), 90) > 0) {
		var step = TikzUtil.compareDimensions(Math.abs(b - alpha), 115) > 0 ? 90 : 60;
		var beta = alpha + step * TikzUtil.compareDimensions(b, alpha);
		pieces.push([alpha, beta]);
		alpha = beta;
	}
	pieces.push([alpha, b]);
	return pieces.map(function (piece): Segment {
		var p0 = piece[0],
			p1 = piece[1];
		var delta = Math.abs(p1 - p0);
		var sigma = TikzUtil.compareDimensions(p1, p0);
		var k = (4 / 3) * Math.tan(((delta / 4) * Math.PI) / 180);
		var A = Geometry.add(center, E(p0));
		var B = Geometry.add(center, E(p1));
		return {
			op: "C",
			c1: Geometry.add(A, Geometry.mul(k, E(p0 + 90 * sigma))),
			c2: Geometry.add(B, Geometry.mul(k, E(p1 - 90 * sigma))),
			p: B
		};
	});
}

/**
 * SpecialRect(T): whether \pgfpathrectangle makes the rectangle as \pgf@specialrect (lines that the corners round)
 * under the transformation T and the radius rc of rounded corners: when the linear part of T is not the identity or
 * the corners are rounded (pgfcorepathconstruct.code.tex 1039-1050; \ifpgf@pt@identity, pgfcoretransformations.code.tex
 * 83-95).
 */
export function specialRect(T: Transform, rc: number): boolean {
	return !Geometry.isTranslation(T) || cornersRounded(rc);
}

/**
 * CornersRounded(rc): whether the corners are rounded with the radius rc of rounded corners: when it is not 0 as a
 * dimension (\pgfsetcornersarced, pgfcorepathconstruct.code.tex 64-73, compares each radius with 0pt).
 */
export function cornersRounded(rc: number): boolean {
	return !TikzUtil.sameDimension(rc, 0);
}

/** The constructions of the pieces of a path. */
export const Piece = {
	/** \pgfpathmoveto (pgfcorepathconstruct.code.tex 120-125): no mark. */
	move: function (p: Point): Piece {
		return {s: {op: "M", p: p}, mark: false};
	},
	/** \pgfpathlineto (179-185): a mark. */
	line: function (p: Point): Piece {
		return {s: {op: "L", p: p}, mark: true};
	},
	/** \pgfpathcurveto (223-237): a mark. */
	curve: function (c1: Point, c2: Point, p: Point): Piece {
		return {s: {op: "C", c1: c1, c2: c2, p: p}, mark: true};
	},
	/** \pgfpathclose (204-207): a mark. */
	close: function (): Piece {
		return {s: {op: "Z"}, mark: true};
	},
	/** The segment made by the construction of its kind (Move, Line, Curve, Close). */
	made: function (s: Segment): Piece {
		return {s: s, mark: s.op !== "M"};
	},
	/**
	 * A segment made without a mark: by the low level constructions (\pgf@nlt@lineto and the others, which a grid uses,
	 * 1127-1224), or with the corners off (the first curve of a parabola, \pgf@arccornersfalse, 1270-1282).
	 */
	plain: function (s: Segment): Piece {
		return {s: s, mark: false};
	},
	/**
	 * \pgfpatharc (289-335): the curves of ArcCurves, the last with a mark (331). The arc of SVG path data is the same
	 * (\pgfpatharcto makes it with \pgfpatharcaxes, 422-425, 659).
	 */
	arc: function (center: Point, va: Point, vb: Point, a: number, b: number): Piece[] {
		var cs = arcCurves(center, va, vb, a, b);
		return cs.map(function (s, i) {
			return {s: s, mark: i === cs.length - 1};
		});
	},
	/**
	 * \pgfpathellipse (907-1009): the 4 curves of the ellipse of the center c and the half axes va and vb from va,
	 * closed, then a move to c, all without a mark (\pgf@nlt@moveto, \pgf@nlt@curveto, \pgf@nlt@closepath).
	 */
	ellipse: function (c: Point, va: Point, vb: Point): Piece[] {
		var k = TikzConstants.circleKappa;
		var at = function (a: number, b: number): Point {
			return {x: c.x + a * va.x + b * vb.x, y: c.y + a * va.y + b * vb.y};
		};
		var segments: Segment[] = [
			{op: "M", p: at(1, 0)},
			{op: "C", c1: at(1, k), c2: at(k, 1), p: at(0, 1)},
			{op: "C", c1: at(-k, 1), c2: at(-1, k), p: at(-1, 0)},
			{op: "C", c1: at(-1, -k), c2: at(-k, -1), p: at(0, -1)},
			{op: "C", c1: at(k, -1), c2: at(1, -k), p: at(1, 0)},
			{op: "Z"},
			{op: "M", p: c}
		];
		return segments.map(Piece.plain);
	},
	/**
	 * \pgfpathrectangle (1039-1079) with the corner p and the opposite corner q: special (SpecialRect) is
	 * \pgf@specialrect, from q to the left first, lines and a close with marks and a move to p at the end; otherwise
	 * the rectangle of the soft path, from p along x first (as the drivers draw it, \pgfsys@rect, pgfsys-common-svg.def
	 * 54-59, and the decorations read it, \pgf@decorate@parserect, pgfmoduledecorations.code.tex 1755-1808), without
	 * marks.
	 */
	rectangle: function (p: Point, q: Point, special: boolean): Piece[] {
		if (special) {
			return [
				Piece.move(q),
				Piece.line({x: p.x, y: q.y}),
				Piece.line(p),
				Piece.line({x: q.x, y: p.y}),
				Piece.close(),
				Piece.move(p)
			];
		}
		var segments: Segment[] = [
			{op: "M", p: p},
			{op: "L", p: {x: q.x, y: p.y}},
			{op: "L", p: q},
			{op: "L", p: {x: p.x, y: q.y}},
			{op: "Z"}
		];
		return segments.map(Piece.plain);
	},
	/** The pieces mapped by f. */
	map: function (f: (p: Point) => Point, pieces: readonly Piece[]): Piece[] {
		return pieces.map(function (x) {
			return {s: Geometry.mapSegment(f, x.s), mark: x.mark};
		});
	},
	/** The segments of the pieces, for a path that is not rounded (an arrow tip, a pattern, a clip of a fading). */
	segments: function (pieces: readonly Piece[]): Segment[] {
		return pieces.map(function (x) {
			return x.s;
		});
	}
};
