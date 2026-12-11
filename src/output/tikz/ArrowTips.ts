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
 *    tex/generic/pgf/basiclayer/pgfcorearrows.code.tex
 *    tex/generic/pgf/libraries/pgflibraryarrows.meta.code.tex
 *    tex/generic/pgf/libraries/pgflibraryarrows.code.tex
 *    tex/generic/pgf/libraries/pgflibraryarrows.spaced.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the reading of the specifications of the arrow tips (their
 *    names, the shorthands, the dot and the options), the state of the arrow keys with their order and the codes of
 *    the keys, the setup and drawing code of the old tips of PGF (to, to reversed, latex, stealth, @bar, space) and
 *    of the tips of arrows.meta (Classical TikZ Rightarrow, Computer Modern Rightarrow, Implies, Stealth, Latex,
 *    Kite, Square, Circle, Straight Barb, Tee Barb, Arc Barb, Hooks, the caps and Rays, with their harpoons and open
 *    forms) and of the library arrows (square bracket, ), the angles, the triangles, the diamonds, the squares, the
 *    circles, latex', stealth', the halves of to, the hooks, serif cm, the caps and implies), written as the outlines
 *    of their parts and the ends of the tips, and their dimensions on a double line, and the names that PGF, TikZ,
 *    arrows.meta, arrows and arrows.spaced define by means, with the sides that are names as a whole.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The arrow tips (section 27 of the specification, "矢印"): the reading of a side of an arrow specification into the
// tips of the side, the state of the arrow keys of a tip, and the shapes of the tips. A tip points to +x in its own
// coordinates; tip, back and line are the x of its point, its back end, and the end of the line.

import {divisionByZero, error, illegalState} from "../../core/tikz/TikzError.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import {Option} from "../../fp/Option.js";
import type {AST} from "../../input/tikz/TikzNodes.js";
import {lexTeX} from "../../input/tikz/TexInput.js";
import {keyPart} from "./Repositories.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import {TikzUtil, type UserText} from "../../util/tikz/TikzUtil.js";
import type {Point, Segment} from "../../util/tikz/Geometry.js";
import type {Color} from "../../util/tikz/Colors.js";
import {Piece, arcCurves} from "../../util/tikz/PathConstruction.js";

/**
 * A color of a tip as written, read when the tip is drawn (in the state then, Read.paint): undefined where the value
 * read then is no color, as no color given (the color of the line; for the fill, the color of the tip).
 */
export type TipColor = () => Color | undefined;

/**
 * The state of the arrow keys of a tip, which its options set in their order (the registers and the flags of
 * pgfcorearrows.code.tex and pgflibraryarrows.meta.code.tex): the line width lw and the inner line width of the
 * path, the dimensions of the tip, its flags, its separation from the next tip, its color, and the late options
 * (\pgfarrowsaddtolateoptions), which run after the others.
 */
export interface TipState {
	lw: number;
	inner: number;
	length: number;
	width: number;
	inset: number;
	lineWidth: number;
	roundCap: boolean;
	roundJoin: boolean;
	reversed: boolean;
	// the upper half only (harpoon), mirrored in y (swap), not filled (open)
	harpoon: boolean;
	swap: boolean;
	open: boolean;
	sep: number;
	// the factors of the length (and the inset) and of the width, after the other options, and the slant
	lengthScale: number;
	widthScale: number;
	slant: number;
	// the angle of the arc of Arc Barb and Hooks, in degrees (\pgfarrowarc, initially 180), and the number of the rays
	// of Rays (\pgfarrown, initially 4)
	arc: number;
	n: number;
	// how the tip follows a curved end (\pgf@arrow@flex@mode, initially quick: pgfcorepathusage.code.tex 70-71), and
	// the rigidity of flex and flex' (\pgf@arrows@the@rigidity, initially 0: pgfmodulebending.code.tex 37)
	flexMode: FlexMode;
	rigidity: number;
	// the color of the tip (its stroke, and its fill unless fill is given) and its fill, as written: each evaluates its
	// color when the tip is drawn (\pgf@arrows@color@setup); undefined: the color of the line
	color: TipColor | undefined;
	fill: TipColor | undefined;
	late: TipKey[];
}

/**
 * How a tip follows a curved end: quick (straight along the last direction), flex and flex' (rigid, turned to points
 * on the curve), bend (the tip itself bent along the curve) (pgfmodulebending.code.tex 23-35).
 */
export type FlexMode = "quick" | "flex" | "flex'" | "bend";

/**
 * When a path gets its tips (the values of the key tips; false is never): on a drawn path (on draw), also on a path
 * that is used without drawing, filling or clipping (true), and those two only on a proper path (on proper draw,
 * proper): pgfcorepathusage.code.tex 48-64, 86-237.
 */
export type TipsMode = "never" | "on draw" | "true" | "on proper draw" | "proper";

/** An option of a tip: the code that a key of /pgf/arrow keys/ adds to the options (\pgfarrowsaddtooptions). */
export type TipKey = (s: TipState) => void;

/** A dimension of a tip, d f g (\pgfarrowsthreeparameters). */
export interface TipDimension {
	d: number;
	f: number;
	g: number;
}

/**
 * Whether the tip is on a double line: its inner line width is above 0 as a dimension (\ifdim\pgfinnerlinewidth>0pt:
 * pgfcorearrows.code.tex 589, 1122, 1202, pgflibraryarrows.meta.code.tex 977).
 */
function doubleLine(s: TipState): boolean {
	return TikzUtil.compareDimensions(s.inner, 0) > 0;
}

/**
 * The dimension d + f·(the line width) of a tip, with the line width lw − g/2·(lw + the inner line width) on a double
 * line (\pgfarrowslinewidthdependent, pgfcorearrows.code.tex 587-608).
 */
function lineWidthDependent(s: TipState, x: TipDimension): number {
	return x.d + x.f * (doubleLine(s) ? s.lw - (x.g / 2) * (s.lw + s.inner) : s.lw);
}

/** The dimension d + f·(the length) + g·(the line width) of a tip (\pgfarrowslengthdependent, 609-614). */
function lengthDependent(s: TipState, x: TipDimension): number {
	return x.d + x.f * s.length + x.g * s.lw;
}

/** An option that runs late, after the others (\pgfarrowsaddtolateoptions). */
function late(op: TipKey): TipKey {
	return function (s) {
		s.late.push(op);
	};
}

/**
 * The options of the arrow keys, from their values (the codes of the keys of pgfcorearrows.code.tex 476-537 and
 * pgflibraryarrows.meta.code.tex 33-78): length and angle run at once, the width, the inset and the line width late.
 */
export const TipOps = {
	length: function (x: TipDimension): TipKey {
		return function (s) {
			s.length = lineWidthDependent(s, x);
		};
	},
	width: function (x: TipDimension): TipKey {
		return late(function (s) {
			s.width = lineWidthDependent(s, x);
		});
	},
	widthPrimed: function (x: TipDimension): TipKey {
		return late(function (s) {
			s.width = lengthDependent(s, x);
		});
	},
	inset: function (x: TipDimension): TipKey {
		return late(function (s) {
			s.inset = lineWidthDependent(s, x);
		});
	},
	insetPrimed: function (x: TipDimension): TipKey {
		return late(function (s) {
			s.inset = lengthDependent(s, x);
		});
	},
	lineWidth: function (x: TipDimension): TipKey {
		return late(function (s) {
			s.lineWidth = lineWidthDependent(s, x);
		});
	},
	lineWidthPrimed: function (x: TipDimension): TipKey {
		return late(function (s) {
			s.lineWidth = lengthDependent(s, x);
		});
	},
	/**
	 * angle=a:d f g: the sides of the length d f g at the angle a from each other: the length r·cos(a/2), and late the
	 * width 2r·sin(a/2) (\pgfarrows@angle@setup, pgfcorearrows.code.tex 568-577).
	 */
	angle: function (a: number, x: TipDimension): TipKey {
		return function (s) {
			var r = lineWidthDependent(s, x),
				d = Geometry.dir(a / 2),
				w = 2 * r * d.y;
			s.length = r * d.x;
			s.late.push(function (t) {
				t.width = w;
			});
		};
	},
	/**
	 * angle'=a: late, the width that makes the angle a with the length (\pgfarrows@angle@setup@prime, 579-585); the
	 * tangent divides by the cosine, which is 0 at a quarter turn (\pgfmathtan@).
	 */
	anglePrimed: function (a: number): TipKey {
		return late(function (s) {
			var d = Geometry.dir(a / 2);
			if (TikzUtil.sameDimension(d.x, 0)) {
				throw divisionByZero("the key angle'=" + a + " has no tangent of half its angle");
			}
			s.width = 2 * (d.y / d.x) * s.length;
		});
	},
	lineCap: function (round: boolean): TipKey {
		return function (s) {
			s.roundCap = round;
		};
	},
	lineJoin: function (round: boolean): TipKey {
		return function (s) {
			s.roundJoin = round;
		};
	},
	sep: function (x: TipDimension): TipKey {
		return function (s) {
			s.sep = lineWidthDependent(s, x);
		};
	},
	/** reversed: the tip turns around (\pgfarrowreversed toggled, pgfcorearrows.code.tex 501). */
	reversed: function (s: TipState): void {
		s.reversed = !s.reversed;
	},
	swap: function (s: TipState): void {
		s.swap = !s.swap;
	},
	harpoon: function (on: boolean): TipKey {
		return function (s) {
			s.harpoon = on;
		};
	},
	scale: function (f: number): TipKey {
		return function (s) {
			s.lengthScale = f;
			s.widthScale = f;
		};
	},
	scaleLength: function (f: number): TipKey {
		return function (s) {
			s.lengthScale = f;
		};
	},
	scaleWidth: function (f: number): TipKey {
		return function (s) {
			s.widthScale = f;
		};
	},
	slant: function (f: number): TipKey {
		return function (s) {
			s.slant = f;
		};
	},
	/** arc=a: the angle of the arc of Arc Barb and Hooks (pgflibraryarrows.meta.code.tex 211-218). */
	arc: function (a: number): TipKey {
		return function (s) {
			s.arc = a;
		};
	},
	/** n=k: the number of the rays of Rays, the integer part of the value (pgflibraryarrows.meta.code.tex 1504-1511). */
	n: function (k: number): TipKey {
		return function (s) {
			s.n = Math.trunc(k);
		};
	},
	/**
	 * cap angle=a: the length of the cap that makes the angle a at its point, lw/(2·tan(a/2)), at once; the tangent
	 * and its reciprocal divide by zero at the quarter turns of a/2 (pgflibraryarrows.meta.code.tex 1363-1372).
	 */
	capAngle: function (a: number): TipKey {
		var d = Geometry.dir(a / 2);
		if (TikzUtil.sameDimension(d.x, 0) || TikzUtil.sameDimension(d.y, 0)) {
			throw divisionByZero("the key cap angle=" + a + " has no tangent of half its angle or no reciprocal of it");
		}
		var f = d.x / d.y / 2;
		return function (s) {
			s.length = lineWidthDependent(s, D(0, f, 0));
		};
	},
	/**
	 * quick, flex=r, flex'=r and bend: how the tip follows a curved end; quick keeps the rigidity
	 * (pgfcorepathusage.code.tex 45, pgfmodulebending.code.tex 23-30).
	 */
	quick: function (s: TipState): void {
		s.flexMode = "quick";
	},
	flex: function (r: number): TipKey {
		return function (s) {
			s.flexMode = "flex";
			s.rigidity = r;
		};
	},
	flexPrimed: function (r: number): TipKey {
		return function (s) {
			s.flexMode = "flex'";
			s.rigidity = r;
		};
	},
	bend: function (s: TipState): void {
		s.flexMode = "bend";
	},
	color: function (c: TipColor | undefined): TipKey {
		return function (s) {
			s.color = c;
		};
	},
	/** fill=c: filled with c; open (fill=none) or not (an empty fill), without changing the color of the fill. */
	fill: function (c: TipColor): TipKey {
		return function (s) {
			s.open = false;
			s.fill = c;
		};
	},
	open: function (on: boolean): TipKey {
		return function (s) {
			s.open = on;
		};
	}
};

/** A dimension d f g of a tip. */
const D = function (d: number, f: number, g: number = 0): TipDimension {
	return {d: d, f: f, g: g};
};

/** The keys round and sharp (pgflibraryarrows.meta.code.tex 77-78). */
const ROUND = [TipOps.lineCap(true), TipOps.lineJoin(true)];

/** The default of the key sep, 0.88pt .3 1 (pgfcorearrows.code.tex 498). */
export const SEP_DEFAULT = D(0.88, 0.3, 1);

/**
 * A tip of a side, as the specification is read: a tip of a name with its options, a shorthand (a name defined by
 * means, whose meaning is looked up when the tip is drawn) with the options for the tips in it, or the dot.
 */
export type TipItem =
	| {kind: "tip"; name: string; opts: TipKey[]}
	| {kind: "shorthand"; name: string; opts: TipKey[]}
	| {kind: "dot"};

/**
 * The names of the tips (Λ.tipNames): the names declared with their code now (\pgf@ar@code@…: to and _,
 * and the tips of arrows.meta when it is loaded), the meaning of each end name defined by means, and the end name of
 * each start name (\pgf@ar@means@… and \pgf@ar@start@…).
 */
export interface TipNames {
	codes: ReadonlySet<string>;
	means: ReadonlyMap<string, TipItem[]>;
	startOf: ReadonlyMap<string, string>;
}

/** The geometry of a tip: the parts that it paints, in their order, and its ends and hull. */
export interface TipGeometry extends TipEnds {
	parts: TipPart[];
}

/** A part of a tip: an outline painted so (a tip paints one, or several in different ways). */
export interface TipPart extends TipPaint {
	outline: Segment[];
}

/** How a part of a tip is painted. */
interface TipPaint {
	fill: boolean;
	stroke: boolean;
	// the line width of the tip; undefined if the tip does not set it (that of the graphic state is used)
	lineWidth: number | undefined;
	// the line cap (a name of TikZ: butt, round, rect) and the line join of the tip; undefined if the tip does not set
	// it (that of the path is used)
	cap: string | undefined;
	join: string | undefined;
}

/**
 * The ends of a tip, and the points of its hull counted in the bounding box (none for the old tips). The visual ends,
 * which a flexed tip turns to the curve, are the tip and the back ends unless the tip sets them
 * (\pgfarrowssetvisualtipend, \pgfarrowssetvisualbackend: pgfcorearrows.code.tex 706-716, 775-776).
 */
interface TipEnds {
	tip: number;
	back: number;
	line: number;
	bboxPoints: Point[];
	visualTip?: number;
	visualBack?: number;
}

/** The outline of a tip of one part, and its ends. */
interface TipShape extends TipEnds {
	outline: Segment[];
}

/** The geometry of a tip of one part painted so, of the shape. */
function tipGeometry(paint: TipPaint, shape: TipShape): TipGeometry {
	var {outline, ...ends} = shape;
	return {parts: [{...paint, outline: outline}], ...ends};
}

/**
 * A tip declared with its code: the keys of its defaults, its shape from the state of its keys, and how it is bent
 * along a curve (the key bending mode of \pgfdeclarearrow, orthogonal unless the tip says polar: pgfcorearrows.code.tex
 * 95, 169-172).
 */
interface TipDecl {
	// the library that declares the tip ("" for PGF itself)
	library: string;
	defaults: TipKey[];
	geometry: (s: TipState) => TipGeometry;
	bending?: BendingMode;
	// the start name of the tip when it is not its name (\pgfarrowsdeclare{(}{)}: the start side reads ( as the tip ))
	start?: string;
}

/** How a bent tip maps its coordinates to the curve (\pgfpointcurvilinearbezierorthogonal or …polar). */
export type BendingMode = "orthogonal" | "polar";

const P = function (x: number, y: number): Point {
	return {x: x, y: y};
};

/** The geometry of a tip that draws nothing (_, \pgfdeclarearrow without drawing code). */
function nothing(): TipGeometry {
	return {parts: [], tip: 0, back: 0, line: 0, bboxPoints: []};
}

/** The tips declared with their code (\pgfdeclarearrow with drawing code). */
const DECLS: Record<string, TipDecl> = {
	/**
	 * The tip to. It reads no arrow keys of its shape: PGF declares it in the old way, \pgfarrowsdeclare{to}{to}
	 * (pgfcorearrows.code.tex 1143-1169).
	 */
	"to": oldDecl("", function (s) {
		var a = toUnit(s);
		return {
			parts: [
				part(toPaint(s), [
					moveTo(-3 * a, 4 * a),
					curveTo(-2.75 * a, 2.5 * a, 0, 0.25 * a, 0.75 * a, 0),
					curveTo(0, -0.25 * a, -2.75 * a, -2.5 * a, -3 * a, -4 * a)
				])
			],
			tip: 0.21 + 0.625 * s.lw,
			back: -0.84 - 1.3 * s.lw
		};
	}),

	/** The tip Computer Modern Rightarrow of arrows.meta (pgflibraryarrows.meta.code.tex 663-759). */
	"Computer Modern Rightarrow": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(1.6, 2.2)), TipOps.widthPrimed(D(0, 2.096774)), TipOps.lineWidth(D(0, 1, 1))].concat(
			ROUND
		),
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = s.lineWidth;
			var A = L - t,
				B = W - t;
			// (PGF divides by B for the front miter when the join is not round, and stops when it is 0:
			// \pgfmathdivide@, pgflibraryarrows.meta.code.tex 683-685)
			if (!s.roundJoin && TikzUtil.sameDimension(B, 0)) {
				throw divisionByZero("the tip Computer Modern Rightarrow has no width past its line width");
			}
			// (the front end: half the line width with a round join, else the front miter, and on a harpoon the
			// extra miter of its point)
			var front = s.roundJoin
				? t / 2
				: (t / 2) * Math.sqrt(1 + 49.44662 * (A / B) * (A / B)) + (s.harpoon ? 3.51591 * (A / B) * t : 0);
			var upper: Segment[] = [
				{op: "M", p: P(-A, 0.5 * B)},
				{op: "C", c1: P(-0.81731 * A, 0.2 * B), c2: P(-0.41019 * A, 0.05833333 * B), p: P(0, 0)}
			];
			return tipGeometry(strokedPaint(s, t), {
				outline: upper.concat(
					s.harpoon
						? [{op: "L", p: P(s.reversed ? t / 2 : -t, 0)}]
						: [{op: "C", c1: P(-0.41019 * A, -0.05833333 * B), c2: P(-0.81731 * A, -0.2 * B), p: P(-A, -0.5 * B)}]
				),
				tip: front,
				back: -A - t / 2,
				visualBack: t / 2,
				line: s.reversed && s.harpoon ? t / 2 : -t / 2,
				bboxPoints: [P(front, t / 2), P(front, -t / 2)]
					.concat(upperHull(s, P(-A + t / 2, B / 2 + t / 2)), upperHull(s, P(-A - t / 2, B / 2 + t / 2)))
					.concat(s.harpoon ? [P(-t, -t / 2), P(-A - t / 2, B / 2 - t / 2)] : [])
			});
		}
	},

	/** The tip Stealth of arrows.meta (pgflibraryarrows.meta.code.tex 903-1029). */
	"Stealth": {
		library: "arrows.meta",
		defaults: [
			TipOps.length(D(3, 4.5, 0.8)),
			TipOps.widthPrimed(D(0, 0.75)),
			TipOps.insetPrimed(D(0, 0.325)),
			TipOps.lineWidth(D(0, 1, 1))
		],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				I = s.inset;
			var round = s.roundJoin;
			var t = TikzUtil.minDimension(s.lineWidth, (L - I) / 4);
			// (PGF divides by the width and by the tangent of the half angle between the point and the inset, and stops
			// when one is 0: \pgfmathdivide@ and \pgfmathreciprocal@, pgflibraryarrows.meta.code.tex 920, 938; the angles
			// are the atan2 of pgfmath of the dimensions, 932-934)
			var a1 = Geometry.angle(P(W / 2, L)),
				a2 = Geometry.angle(P(W / 2, I));
			var h = (a1 - a2) / 2,
				phi = a2 + h,
				dh = Geometry.dir(h),
				dphi = Geometry.dir(phi);
			if (TikzUtil.sameDimension(W, 0) || TikzUtil.sameDimension(dh.y, 0)) {
				throw divisionByZero(
					"the tip Stealth has no " + (TikzUtil.sameDimension(W, 0) ? "width" : "length past its inset")
				);
			}
			// (the front miter, and the extra miter of the point of a harpoon)
			var mf = (t / 2) * Math.sqrt(1 + 4 * (L / W) * (L / W)),
				mh = (L / W) * t;
			var r = ((t / 2) * dh.x) / dh.y;
			var mb = TikzUtil.sameDimension(I, 0) ? t / 2 : r * dphi.y;
			var mt = r * dphi.x;
			var mi = (t / 2) * Math.sqrt(1 + 4 * (I / W) * (I / W));
			var B = W / 2 - mt;
			// (a harpoon ends the line at its inset and half the line width; a reversed tip at its point, or at its
			// inset on a double line)
			var line = s.harpoon ? I + mi + t / 2 : !s.reversed ? I + mi - t / 4 : doubleLine(s) ? I : L - mf - t / 4;
			var point = L + (!round && s.harpoon ? mh : 0),
				low = s.harpoon ? -t / 2 : 0;
			return tipGeometry(filledPaint(s, t), {
				outline: (
					[
						{op: "M", p: P(L - mf, 0)},
						{op: "L", p: P(mb, B)},
						{op: "L", p: P(I + mi, 0)}
					] as Segment[]
				).concat(s.harpoon ? [] : [{op: "L", p: P(mb, -B)}], [{op: "Z"}]),
				tip: round ? L - mf + t / 2 : point,
				back: round ? mb - t / 2 : 0,
				visualBack: I,
				line: line,
				bboxPoints: [P(point, low)].concat(upperHull(s, P(0, W / 2)), [P(I, low)])
			});
		}
	},

	/** The tip Latex of arrows.meta (pgflibraryarrows.meta.code.tex 809-900). */
	"Latex": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(3, 4.5, 0.8)), TipOps.widthPrimed(D(0, 0.75)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = TikzUtil.minDimension(s.lineWidth, 0.2 * L);
			// (PGF divides by the width, and by the x of the normal of the back, which is 0 when the length is:
			// \pgfmathdivide@, pgflibraryarrows.meta.code.tex 823, 860)
			if (TikzUtil.sameDimension(W, 0) || TikzUtil.sameDimension(L, 0)) {
				throw divisionByZero("the tip Latex has no " + (TikzUtil.sameDimension(W, 0) ? "width" : "length"));
			}
			// (the front miter, the extra miter of the point of a harpoon, the inner length, and the back miter from the
			// normal of the back of the curve)
			var q = L / W,
				mf = Math.sqrt(9 * q * q + 1) * t,
				mh = q * t;
			var A = L - 0.5 * mf - 0.5 * t;
			// (\pgfpointnormalised, 857)
			var nv = Geometry.unit(P(0.3 * L, 0.2333333 * W));
			var B = W / 2 - 0.5 * ((nv.y + 1) / nv.x) * t;
			var point = L - t / 2 + (!s.roundJoin && s.harpoon ? 1.5 * mh : 0),
				low = s.harpoon ? -t / 2 : 0;
			var upper: Segment[] = [
				{op: "M", p: P(A, 0)},
				{op: "C", c1: P(0.877192 * A, 0.077922 * B), c2: P(0.337381 * A, 0.51948 * B), p: P(0, B)}
			];
			return tipGeometry(filledPaint(s, t), {
				outline: upper.concat(
					s.harpoon
						? [{op: "L", p: P(0, 0)}]
						: [
								{op: "L", p: P(0, -B)},
								{op: "C", c1: P(0.337381 * A, -0.51948 * B), c2: P(0.877192 * A, -0.077922 * B), p: P(A, 0)}
							],
					[{op: "Z"}]
				),
				tip: s.roundJoin ? A + t / 2 : point,
				back: -t / 2,
				// (a reversed tip ends the line at its point, at the line width of the path; on a double line at 0)
				line: s.reversed && TikzUtil.sameDimension(s.inner, 0) ? A - s.lw / 2 : 0,
				bboxPoints: [P(point, low), P(-t / 2, W / 2 - (s.harpoon ? t / 2 : 0)), P(-t / 2, s.harpoon ? -t / 2 : -W / 2)]
			});
		}
	},

	/** The tip Kite of arrows.meta, whose inset counts from its back (pgflibraryarrows.meta.code.tex 1031-1159). */
	"Kite": {
		library: "arrows.meta",
		defaults: [
			TipOps.length(D(3.6, 5.4)),
			TipOps.widthPrimed(D(0, 0.5)),
			TipOps.insetPrimed(D(0, 0.25)),
			TipOps.lineWidth(D(0, 1, 1))
		],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				I = s.inset;
			var t = TikzUtil.minDimension(s.lineWidth, 0.4 * L, 0.4 * W);
			// (the half angle at the side; PGF divides by the width and by the sine of the half angle, which is 0 when the
			// length is: \pgfmathdivide@, \pgfmathreciprocal@, pgflibraryarrows.meta.code.tex 1061, 1087; the angles are
			// the atan2 of pgfmath of the dimensions, 1077-1079)
			var a1 = Geometry.angle(P(W / 2, L - I)),
				a2 = Geometry.angle(P(W / 2, I));
			var half = (a1 + a2) / 2,
				dhalf = Geometry.dir(half);
			if (TikzUtil.sameDimension(W, 0) || TikzUtil.sameDimension(dhalf.y, 0)) {
				throw divisionByZero("the tip Kite has no " + (TikzUtil.sameDimension(W, 0) ? "width" : "length"));
			}
			// (the front miter and its extra on a harpoon, the back miter and its extra, and the top miter from the half
			// angle)
			var q1 = (L - I) / W,
				mf = 0.5 * Math.sqrt(4 * q1 * q1 + 1) * t,
				mh = q1 * t;
			var q2 = I / W,
				mb = 0.5 * Math.sqrt(4 * q2 * q2 + 1) * t,
				mbh = q2 * t;
			var r = (TikzUtil.sameDimension(half, 45) ? 1.414213 : 1 / dhalf.y) * t * 0.5;
			var {x: xb, y: yb} = Geometry.polar(-a2 - 90 + half, r);
			var A = L - mf,
				B = W / 2 + yb,
				I2 = I + xb;
			var point = L + (!s.roundJoin && s.harpoon ? mh : 0),
				low = s.harpoon ? -t / 2 : 0;
			return tipGeometry(filledPaint(s, t), {
				outline: (
					[
						{op: "M", p: P(A, 0)},
						{op: "L", p: P(I2, B)},
						{op: "L", p: P(mb, 0)}
					] as Segment[]
				).concat(s.harpoon ? [] : [{op: "L", p: P(I2, -B)}], [{op: "Z"}]),
				tip: s.roundJoin ? A + t / 2 : point,
				back: s.roundJoin ? mbh - t / 2 : 0,
				// (the line ends inside the tip by the line width of the path less that of the tip)
				line: s.reversed ? A - s.lw + t : mb + s.lw - t,
				bboxPoints: [P(point, low)].concat(upperHull(s, P(I, W / 2)), [P(0, low)])
			});
		}
	},

	/** The tip Square of arrows.meta (pgflibraryarrows.meta.code.tex 1163-1212). */
	"Square": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(2.12132, 2.828427)), TipOps.widthPrimed(D(0, 1)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = TikzUtil.minDimension(s.lineWidth, 0.5 * L);
			var top = W / 2 - t / 2,
				bottom = s.harpoon ? 0 : -W / 2 + t / 2,
				low = s.harpoon ? -t / 2 : -W / 2;
			return tipGeometry(filledPaint(s, t), {
				outline: [
					{op: "M", p: P(L - t / 2, top)},
					{op: "L", p: P(t / 2, top)},
					{op: "L", p: P(t / 2, bottom)},
					{op: "L", p: P(L - t / 2, bottom)},
					{op: "Z"}
				],
				tip: L,
				back: 0,
				line: s.reversed ? L - t / 2 : t / 2,
				bboxPoints: [P(L, W / 2), P(0, W / 2), P(L, low), P(0, low)]
			});
		}
	},

	/** The tip Circle of arrows.meta (pgflibraryarrows.meta.code.tex 1216-1281). */
	"Circle": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(2.39365, 3.191538)), TipOps.widthPrimed(D(0, 1)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = TikzUtil.minDimension(s.lineWidth, 0.5 * L);
			// (the ellipse in the tip, or its upper half closed on a harpoon: \pgfpathellipse, \pgfpatharc{0}{180})
			var e = Piece.segments(Piece.ellipse(P(L / 2, 0), P(L / 2 - t / 2, 0), P(0, W / 2 - t / 2)));
			return tipGeometry(filledPaint(s, t), {
				outline: s.harpoon ? e.slice(0, 3).concat([{op: "Z"}]) : e,
				tip: L,
				back: 0,
				line: s.reversed ? L - t / 2 : t / 2,
				bboxPoints: upperHull(s, P(L, W / 4)).concat(
					upperHull(s, P(0.75 * L, W / 2)),
					upperHull(s, P(0.25 * L, W / 2)),
					upperHull(s, P(0, W / 4)),
					s.harpoon ? [P(0, -t / 2), P(L, -t / 2)] : []
				)
			});
		}
	},

	/** The tip Straight Barb of arrows.meta (pgflibraryarrows.meta.code.tex 129-204). */
	"Straight Barb": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(1.5, 2)), TipOps.widthPrimed(D(0, 2)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = s.lineWidth;
			if (TikzUtil.sameDimension(W, 0)) {
				throw divisionByZero("the tip Straight Barb has no width");
			}
			// (the front miter, and the extra miter of the point of a harpoon)
			var q = L / W,
				mf = 0.5 * Math.sqrt(4 * q * q + 1) * t,
				mh = q * t;
			var low = s.harpoon ? -t / 2 : 0;
			return tipGeometry(strokedPaint(s, t), {
				outline: (
					[
						{op: "M", p: P(0, W / 2)},
						{op: "L", p: P(L, 0)}
					] as Segment[]
				).concat([{op: "L", p: s.harpoon ? P(L + (s.reversed ? t : -t), 0) : P(0, -W / 2)}]),
				tip: s.roundJoin ? L + t / 2 : L + mf + (s.harpoon ? mh : 0),
				back: -t / 2,
				visualBack: L + t / 2,
				line: s.reversed ? L + (s.harpoon ? t / 2 : 0) : L - t / 2,
				// (the hull of a sharp point adds the extra miter of a harpoon also without one, as PGF does)
				bboxPoints: [P(s.roundJoin ? L + t / 2 : L + mf + mh, low)].concat(
					upperHull(s, P(t / 2, W / 2 + t / 2)),
					upperHull(s, P(-t / 2, W / 2 + t / 2)),
					s.harpoon ? [P(-t / 2, -t / 2)] : []
				)
			});
		}
	},

	/**
	 * The tip Tee Barb of arrows.meta: a bar across the line, with arms forward to the length and back to the inset
	 * (pgflibraryarrows.meta.code.tex 439-518).
	 */
	"Tee Barb": {
		library: "arrows.meta",
		defaults: [
			TipOps.length(D(1.5, 2)),
			TipOps.width(D(3, 4)),
			TipOps.insetPrimed(D(0, 0.5)),
			TipOps.lineWidth(D(0, 1, 1))
		],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				I = s.inset,
				t = s.lineWidth;
			// (the ends of the arms, at least half the line width from the bar; whether each was so cut; the cases of the
			// drawing: the dimensions compare with \ifdim, pgflibraryarrows.meta.code.tex 452-453, 476, 480)
			var front = TikzUtil.maxDimension(L - I, t / 2),
				back = TikzUtil.minDimension(-I, -t / 2);
			var frontCut = TikzUtil.compareDimensions(L - I, t / 2) < 0,
				backCut = TikzUtil.compareDimensions(-I, -t / 2) > 0;
			var tip = front + (s.roundCap && !frontCut ? t / 2 : 0),
				end = back - (s.roundCap && !backCut ? t / 2 : 0);
			var top = W / 2 - t / 2,
				low = s.harpoon ? -s.lw / 2 : -top;
			var outline: Segment[];
			if (TikzUtil.sameDimension(front - t / 2, back + t / 2)) {
				// (no arms: the bar only)
				outline = [
					{op: "M", p: P(0, W / 2)},
					{op: "L", p: P(0, s.harpoon ? -t / 2 : -W / 2)}
				];
			} else if (TikzUtil.sameDimension(front, t / 2)) {
				// (the arms back only)
				outline = (
					[
						{op: "M", p: P(back, top)},
						{op: "L", p: P(0, top)},
						{op: "L", p: P(0, low)}
					] as Segment[]
				).concat(s.harpoon ? [] : [{op: "L", p: P(back, -top)}]);
			} else {
				// (the arms both ways)
				outline = (
					[
						{op: "M", p: P(back, top)},
						{op: "L", p: P(front, top)},
						{op: "M", p: P(0, top)},
						{op: "L", p: P(0, low)}
					] as Segment[]
				).concat(
					s.harpoon
						? []
						: [
								{op: "M", p: P(back, -top)},
								{op: "L", p: P(front, -top)}
							]
				);
			}
			return tipGeometry(strokedPaint(s, t), {
				outline: outline,
				tip: tip,
				back: end,
				visualBack: t / 2,
				line: s.reversed ? 0.25 * t : -0.25 * t,
				bboxPoints: upperHull(s, P(tip, W / 2)).concat(upperHull(s, P(end, W / 2)), s.harpoon ? [P(t / 2, -t / 2)] : [])
			});
		},
		bending: "polar"
	},

	/** The tip Arc Barb of arrows.meta: an arc of the ellipse in the tip (pgflibraryarrows.meta.code.tex 333-434). */
	"Arc Barb": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(1.5, 2)), TipOps.widthPrimed(D(0, 2)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = s.lineWidth,
				a = s.arc / 2,
				d = Geometry.dir(a);
			var hull: Point[] = upperHull(s, P(L, W / 4)).concat(
				s.harpoon ? [P(L, -s.lw / 2)] : [],
				upperHull(s, P(d.x * L, (d.y * W) / 2))
			);
			// (the angle compares as a dimension: \ifdim\pgfarrowarc pt, pgflibraryarrows.meta.code.tex 355-386)
			var below90 = TikzUtil.compareDimensions(a, 90) < 0;
			if (TikzUtil.compareDimensions(a, 60) > 0) {
				hull = hull.concat(upperHull(s, P(L / 2, below90 ? (d.y * W) / 2 : W / 2)));
			}
			if (TikzUtil.compareDimensions(a, 90) > 0) {
				hull = hull.concat(
					TikzUtil.compareDimensions(a, 120) < 0
						? upperHull(s, P(d.x * L, W / 2))
						: upperHull(s, P(-L / 2, W / 2)).concat(
								TikzUtil.compareDimensions(a, 150) > 0 ? upperHull(s, P(-L, W / 4)) : []
							)
				);
			}
			if (below90 || s.harpoon) {
				hull = hull.concat(upperHull(s, P(d.x * (L - t), d.y * (W / 2 - t))));
			}
			var back = s.roundCap ? d.x * (L - t / 2) - t / 2 : d.x * (below90 ? L - t : L);
			// (the arc on the ellipse of the length and the half width less the line width)
			var va = P(L - t / 2, 0),
				vb = P(0, (W - t) / 2);
			var outline: Segment[] = [{op: "M", p: Geometry.ellipsePoint(va, vb, a)}];
			outline.push(...arcCurves(P(0, 0), va, vb, a, s.harpoon ? 0 : -a));
			if (s.harpoon) {
				// (\pgflinewidth is the line width of the tip here, set before the drawing: 408, 420)
				outline.push({op: "L", p: P(L - t / 2 + (s.reversed ? t / 2 : -t / 2), 0)});
			}
			return tipGeometry(strokedPaint(s, t), {
				outline: outline,
				tip: L,
				back: back,
				visualBack: L,
				line: L - t / 2,
				bboxPoints: hull
			});
		}
	},

	/**
	 * The tip Hooks of arrows.meta: arcs forward from the line that curve back by the angle arc
	 * (pgflibraryarrows.meta.code.tex 221-331).
	 */
	"Hooks": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(0.75, 1.25)), TipOps.widthPrimed(D(0, 4, -1)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = s.lineWidth,
				A = s.arc;
			var capX = s.roundCap ? -t / 2 : 0;
			// (the angle compares as a dimension: \ifdim\pgfarrowarc pt, pgflibraryarrows.meta.code.tex 233-271)
			var hull: Point[] = (s.harpoon ? [P(L / 2, -t / 2), P(L, -t / 2 + W / 8)] : []).concat(
				TikzUtil.compareDimensions(A, 90.1) < 0
					? upperHull(s, P(0, W / 4 - (s.roundCap ? 0 : t / 4))).concat(
							upperHull(s, P(L, W / 4 - (s.roundCap ? 0 : t / 4)))
						)
					: upperHull(s, P(L, (3 * W) / 8)).concat(
							upperHull(s, P(L / 2, W / 2)),
							TikzUtil.compareDimensions(A, 180) > 0
								? upperHull(s, P(-L / 2, W / 2)).concat(upperHull(s, P(-L, (3 * W) / 8)), upperHull(s, P(-L, W / 4)))
								: upperHull(s, P(capX, W / 4)).concat(upperHull(s, P(capX, W / 2)))
						)
			);
			// (the length and the width less the line width; the ends by the interval of the angle)
			var L2 = L - t / 2,
				W2 = W - t;
			var tip = L2 + t / 2,
				back = s.reversed && s.roundJoin ? -t / 2 : 0;
			if (TikzUtil.compareDimensions(A, 90) < 0) {
				tip = Geometry.dir(A).y * L2 + t / 2;
			} else if (TikzUtil.compareDimensions(A, 180) <= 0) {
				back = s.roundCap ? -t / 2 : back;
			} else if (TikzUtil.compareDimensions(A, 270) < 0) {
				back = Geometry.dir(A).y * L2 - t / 2;
			} else {
				back = -L2 - t / 2;
			}
			// (the upper arc about (0, W2/4) from arc − 90 down to the line, and the lower one about (0, −W2/4))
			var va = P(L2, 0),
				vb = P(0, W2 / 4),
				b = A - 90;
			var outline: Segment[] = [{op: "M", p: Geometry.add(P(0, W2 / 4), Geometry.ellipsePoint(va, vb, b))}];
			outline.push(...arcCurves(P(0, W2 / 4), va, vb, b, -90));
			if (!s.harpoon) {
				outline.push(...arcCurves(P(0, -W2 / 4), va, vb, 90, -b));
			} else if (s.reversed) {
				// (\pgflinewidth is the line width of the tip here, set before the drawing: 305, 317)
				outline.push({op: "L", p: P(t, 0)});
			}
			return tipGeometry(strokedPaint(s, t), {
				outline: outline,
				tip: tip,
				back: back,
				line: s.reversed ? t / 2 : s.harpoon ? 0 : t / 4,
				bboxPoints: hull
			});
		}
	},

	/**
	 * The tip @bar, that Bar means without arrows.meta: a bar across the line of the line width, with square caps; it
	 * reads no arrow keys of its shape, as PGF declares it in the old way (\pgfarrowsdeclare{@bar}{@bar},
	 * pgfcorearrows.code.tex 1229-1242).
	 */
	"@bar": oldDecl("", function (s) {
		var a = 2 + 1.5 * s.lw;
		// (its drawing code sets the dash and the cap only: the line width and the join are those of the path)
		return {
			parts: [part(strokeOnly("rect", undefined), [moveTo(0.25 * s.lw, -a), lineTo(0.25 * s.lw, a)])],
			tip: 0.75 * s.lw,
			back: -0.25 * s.lw
		};
	}),

	/** The old tip latex, filled (\pgfarrowsdeclare{latex}{latex}, pgfcorearrows.code.tex 1198-1227). */
	"latex": oldDecl("", function (s) {
		var a = filledUnit(s);
		return {
			parts: [
				part(fillOnly(), [
					moveTo(9 * a, 0),
					curveTo(6.3333 * a, 0.5 * a, 2 * a, 2 * a, -a, 3.75 * a),
					lineTo(-a, -3.75 * a),
					curveTo(2 * a, -2 * a, 6.3333 * a, -0.5 * a, 9 * a, 0)
				])
			],
			tip: 9 * a,
			back: -a
		};
	}),

	/** The old tip stealth, filled (\pgfarrowsdeclare{stealth}{stealth}, pgfcorearrows.code.tex 1118-1141). */
	"stealth": oldDecl("", function (s) {
		var a = filledUnit(s);
		return {
			parts: [part(fillOnly(), [moveTo(5 * a, 0), lineTo(-3 * a, 4 * a), lineTo(0, 0), lineTo(-3 * a, -4 * a)])],
			tip: 5 * a,
			back: -3 * a
		};
	}),

	/** The old tip to reversed (\pgfarrowsdeclare{to reversed}{to reversed}, pgfcorearrows.code.tex 1171-1197). */
	"to reversed": oldDecl("", function (s) {
		var a = toUnit(s);
		return {
			parts: [
				part(toPaint(s), [
					moveTo(3.5 * a, 4 * a),
					curveTo(3.25 * a, 2.5 * a, 0.5 * a, 0.25 * a, -0.25 * a, 0),
					curveTo(0.5 * a, -0.25 * a, 3.25 * a, -2.5 * a, 3.5 * a, -4 * a)
				])
			],
			tip: 0.98 + 1.45 * s.lw,
			back: -0.21 - 0.475 * s.lw
		};
	}),

	/** The old tip space: no shape, the space 0.88pt + 0.3·lw (pgfcorearrows.code.tex 1244-1251). */
	"space": oldDecl("", function (s) {
		return {parts: [], tip: 0.88 + 0.3 * s.lw, back: 0};
	}),

	/**
	 * The tip Classical TikZ Rightarrow of arrows.meta, the old \rightarrow of TikZ; a harpoon has a round join, and
	 * a reversed harpoon is drawn in two parts: its curves at the line width of the tip, and a stub of the line at
	 * that of the path with a round cap (pgflibraryarrows.meta.code.tex 528-656).
	 */
	"Classical TikZ Rightarrow": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(1.05, 1.925)), TipOps.widthPrimed(D(0, 1.9237)), TipOps.lineWidth(D(0, 0.8, 1))].concat(
			ROUND
		),
		geometry: function (s) {
			var t = s.lineWidth,
				A = s.length - t,
				B = s.width - t;
			var round = s.roundJoin || s.harpoon;
			if (!round && TikzUtil.sameDimension(B, 0)) {
				throw divisionByZero("the tip Classical TikZ Rightarrow has no width past its line width");
			}
			var front = round ? t / 2 : 0.5 * Math.sqrt(40.96 * (A / B) * (A / B) + 1) * t;
			// (the line width of the tip when it is not \pgflinewidth (591); the tip without a harpoon sets it before it
			// strokes (608), and the stub of a reversed harpoon sets that of the path, \pgf@orig@linewidth (651))
			var paint: TipPaint = {
				fill: false,
				stroke: true,
				lineWidth: widthIfOther(s, t),
				cap: s.roundCap ? "round" : "butt",
				join: round ? "round" : "miter"
			};
			var upper = function (y: number): Segment {
				return {op: "C", c1: P(0.066666 * A, 0.3125 * B), c2: P(0.8 * A, 0.03125 * B), p: P(A, y)};
			};
			var parts: TipPart[];
			if (!s.harpoon) {
				parts = [
					{
						...paint,
						lineWidth: t,
						outline: [
							{op: "M", p: P(0, B / 2)},
							upper(0),
							{op: "C", c1: P(0.8 * A, -0.03125 * B), c2: P(0.066666 * A, -0.3125 * B), p: P(0, -B / 2)}
						]
					}
				];
			} else if (!s.reversed) {
				// (the hook of the harpoon at the line width of the tip: \pgflinewidth is that of the tip here)
				parts = [
					{
						...paint,
						outline: [
							{op: "M", p: P(0, B / 2)},
							upper(0),
							{op: "C", c1: P(0.95 * A, -0.125 * t), c2: P(0.933333 * A, -0.125 * t), p: P(0.933333 * A, -0.125 * t)},
							{op: "L", p: P(0.8 * A - 0.5 * t, -0.125 * t)}
						]
					}
				];
			} else {
				// (\pgf@arrows@old@tikz@harpoon@reversed: the two curves, then the line of the path to the point)
				parts = [
					{
						...paint,
						outline: [{op: "M", p: P(0, B / 2)}, upper(0.125 * t), {op: "M", p: P(0, B / 2)}, upper(-0.125 * t)]
					},
					{
						...paint,
						lineWidth: s.lw,
						cap: "round",
						outline: [
							{op: "M", p: P(A + 0.6 * s.lw, 0)},
							{op: "L", p: P(A, 0)}
						]
					}
				];
			}
			return {
				parts: parts,
				tip: A + front,
				back: -t / 2,
				visualBack: A + t / 2,
				line: s.reversed ? (s.harpoon ? A + s.lw / 2 : A - 0.25 * s.lw) : A - 0.6 * s.lw,
				bboxPoints: [P(A + front, t / 2), P(A + front, -t / 2)].concat(
					upperHull(s, P(t / 2, B / 2 + t / 2)),
					upperHull(s, P(-t / 2, B / 2 + t / 2)),
					s.harpoon ? [P(A - s.lw, -s.lw / 2), P(-t / 2, B / 2 - s.lw / 2)] : []
				)
			};
		}
	},

	/**
	 * The tip Implies of arrows.meta, for a double line: its size from the line widths, drawn shifted forward by
	 * .06a (pgflibraryarrows.meta.code.tex 761-794).
	 */
	"Implies": {
		library: "arrows.meta",
		defaults: [],
		geometry: function (s) {
			var a = 0.25 * s.lw + 0.25 * s.inner,
				b = 0.5 * s.lw - 0.5 * s.inner,
				x = 0.06 * a;
			return tipGeometry(
				{fill: false, stroke: true, lineWidth: b, cap: "round", join: "round"},
				{
					outline: [
						{op: "M", p: P(x - 1.4 * a, 2.65 * a)},
						{op: "C", c1: P(x - 0.75 * a, 1.25 * a), c2: P(x + a, 0.05 * a), p: P(x + 2 * a, 0)},
						{op: "C", c1: P(x + a, -0.05 * a), c2: P(x - 0.75 * a, -1.25 * a), p: P(x - 1.4 * a, -2.65 * a)}
					],
					tip: 2.06 * a + b / 2,
					back: -1.36 * a + b / 2,
					line: 0,
					bboxPoints: upperHull(s, P(-1.4 * a, 2.8 * a)).concat(upperHull(s, P(2 * a, b / 2)))
				}
			);
		}
	},

	/**
	 * The cap Round Cap: half an ellipse of the length and the line width after the line; reversed, its drawing code
	 * draws it from the other end (pgflibraryarrows.meta.code.tex 1285-1330).
	 */
	"Round Cap": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(0, 0.5))],
		geometry: function (s) {
			var L = s.length,
				h = s.lw / 2;
			return capTip(
				s,
				capStart(s).concat([
					{op: "C", c1: P(CAP_K * L, h), c2: P(L, CAP_K * h), p: P(L, 0)},
					{op: "C", c1: P(L, -CAP_K * h), c2: P(CAP_K * L, -h), p: P(0, -h)},
					{op: "L", p: P(capBack(s), -h)}
				]),
				L,
				capLine(s),
				upperHull(s, P(L, h))
			);
		}
	},

	/** The cap Butt Cap: a rectangle of the length after the line (pgflibraryarrows.meta.code.tex 1334-1357). */
	"Butt Cap": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(0, 0.5))],
		geometry: function (s) {
			var L = s.length,
				h = s.lw / 2;
			// (its line end does not change when it is reversed: 1341)
			return capTip(
				s,
				[
					{op: "M", p: P(-0.75 * s.lw, h)},
					{op: "L", p: P(0, h)},
					{op: "L", p: P(L, h)},
					{op: "L", p: P(L, -h)},
					{op: "L", p: P(-0.75 * s.lw, -h)}
				],
				L,
				-h,
				upperHull(s, P(L, h))
			);
		}
	},

	/**
	 * The cap Triangle Cap: a triangle of the length after the line; reversed, its drawing code draws it from the
	 * other end (pgflibraryarrows.meta.code.tex 1376-1418). Its length is set by cap angle too.
	 */
	"Triangle Cap": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(0, 0.5))],
		geometry: function (s) {
			var L = s.length,
				h = s.lw / 2;
			return capTip(
				s,
				capStart(s).concat(
					[{op: "L", p: P(L, 0)}],
					s.reversed
						? [
								{op: "L", p: P(0, -h)},
								{op: "L", p: P(L, -h)}
							]
						: [{op: "L", p: P(0, -h)}],
					[{op: "L", p: P(capBack(s), -h)}]
				),
				L,
				capLine(s),
				[P(L, 0)]
			);
		}
	},

	/**
	 * The tip Fast Triangle: a triangle after the inset, and the notch of the triangle before it, filled
	 * (pgflibraryarrows.meta.code.tex 1422-1449).
	 */
	"Fast Triangle": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(0, 0.5)), TipOps.inset(D(0, 0.5))],
		geometry: function (s) {
			var L = s.length,
				I = s.inset,
				h = s.lw / 2;
			return fastTip(
				s,
				[
					{op: "M", p: P(0, h)},
					{op: "L", p: P(I, h)},
					{op: "L", p: P(I + L, 0)},
					{op: "L", p: P(I, -h)},
					{op: "L", p: P(0, -h)},
					{op: "L", p: P(L, 0)}
				],
				upperHull(s, P(I, h)).concat([P(L + I, 0)])
			);
		}
	},

	/** The tip Fast Round: Round Cap after the inset, and its notch before it (pgflibraryarrows.meta.code.tex 1452-1490). */
	"Fast Round": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(0, 0.5)), TipOps.inset(D(0, 0.5))],
		geometry: function (s) {
			var L = s.length,
				I = s.inset,
				h = s.lw / 2;
			return fastTip(
				s,
				[
					{op: "M", p: P(0, h)},
					{op: "L", p: P(I, h)},
					{op: "C", c1: P(I + CAP_K * L, h), c2: P(I + L, CAP_K * h), p: P(I + L, 0)},
					{op: "C", c1: P(I + L, -CAP_K * h), c2: P(I + CAP_K * L, -h), p: P(I, -h)},
					{op: "L", p: P(0, -h)},
					{op: "C", c1: P(CAP_K * L, -h), c2: P(L, -CAP_K * h), p: P(L, 0)},
					{op: "C", c1: P(L, CAP_K * h), c2: P(CAP_K * L, h), p: P(0, h)}
				],
				upperHull(s, P(L + I, h))
			);
		}
	},

	/**
	 * The tip Rays: n rays from its middle on the ellipse of the length and the width, the first at a quarter (n odd)
	 * or a half of the angle between the rays; a harpoon draws those of the upper half, the first with a stub of the
	 * line (pgflibraryarrows.meta.code.tex 1515-1585). A count of no rays is an error, as PGF divides 360 by it; a
	 * negative count is an error too, as TikZ counts the angle down until it is too large a dimension (1567-1573).
	 */
	"Rays": {
		library: "arrows.meta",
		defaults: [TipOps.length(D(3, 4)), TipOps.widthPrimed(D(0, 1)), TipOps.lineWidth(D(0, 1, 1))],
		geometry: function (s) {
			var L = s.length,
				W = s.width,
				t = s.lineWidth;
			if (s.n === 0) {
				throw divisionByZero("the tip Rays has no rays");
			}
			if (s.n < 0) {
				throw error("the tip Rays has a negative number of rays: Dimension too large");
			}
			var inc = 360 / s.n,
				first = s.n % 2 !== 0 ? inc / 4 : inc / 2,
				d = Geometry.dir(first);
			// (\pgfpointnormalised: the unit vector, (0, 1) for the zero vector, 1534)
			var ny = Geometry.unit(P(d.x * L, d.y * W)).y;
			var end = (d.x * L) / 2 + (s.roundCap ? t / 2 : (ny * t) / 2),
				cap = s.roundCap ? t / 2 : 0;
			var outline: Segment[] = [];
			// (the angles compare as dimensions: \ifdim, pgflibraryarrows.meta.code.tex 1568, 1571)
			for (var a = first; TikzUtil.compareDimensions(a, s.harpoon ? 180 : 360) < 0; a += inc) {
				var p = Geometry.dir(a);
				outline.push({op: "M", p: P((p.x * L) / 2, (p.y * W) / 2)}, {op: "L", p: P(0, 0)});
				if (s.harpoon && TikzUtil.compareDimensions(a, inc) <= 0) {
					outline.push({op: "L", p: P(-t / 2, 0)});
				}
			}
			return tipGeometry(
				{fill: false, stroke: true, lineWidth: widthIfOther(s, t), cap: s.roundCap ? "round" : "butt", join: undefined},
				{
					outline: outline,
					tip: end,
					back: -end,
					line: 0,
					bboxPoints: upperHull(s, P(end, W / 4)).concat(
						upperHull(s, P(L / 4, W / 2 + cap)),
						upperHull(s, P(-L / 4, W / 2 + cap)),
						upperHull(s, P(-end, W / 4)),
						s.harpoon ? [P(-L / 2 - cap, -t / 2), P(L / 2 + cap, -t / 2)] : []
					)
				}
			);
		}
	},

	/** The tip _: no shape, with the separation sep of its default value (pgfcorearrows.code.tex 1053-1062). */
	"_": {library: "", defaults: [TipOps.sep(SEP_DEFAULT)], geometry: nothing},

	// The tips of the library arrows, declared in the old way (pgflibraryarrows.code.tex). Their dimensions grow with
	// the line width of the path; the stroked ones are drawn at it unless their code sets another.

	/** The tip square bracket: a bracket open backwards, with butt caps and miter joins (15-35). */
	"square bracket": oldDecl("arrows", function (s) {
		var a = 2 + 1.5 * s.lw,
			b = a + s.lw;
		return {
			parts: [
				part(strokeOnly("butt", "miter"), [moveTo(-0.5 * b, -a), lineTo(0, -a), lineTo(0, a), lineTo(-0.5 * b, a)])
			],
			tip: 0.5 * s.lw,
			back: -1 - 1.25 * s.lw
		};
	}),

	/** The tip ), whose start name is ( (\pgfarrowsdeclare{(}{)}): an arc forward, with round caps (43-63). */
	")": oldDecl(
		"arrows",
		function (s) {
			var a = 2 + 1.5 * s.lw;
			return {
				parts: [
					part(strokeOnly("round", undefined), [
						moveTo(-0.5 * a, -a),
						curveTo(0.25 * a, -0.5 * a, 0.25 * a, 0.5 * a, -0.5 * a, a)
					])
				],
				tip: 0.0625 * a + 0.5 * s.lw,
				back: -0.5 * a - 0.5 * s.lw
			};
		},
		"("
	),

	/** The tip angle 90: two lines to the point, with round caps and miter joins (72-91). */
	"angle 90": oldDecl("arrows", function (s) {
		var a = 0.3 + 0.25 * s.lw;
		return {
			parts: [
				part(strokeOnly("round", "miter"), [moveTo(-5.5 * a, -6 * a), lineTo(0.5 * a, 0), lineTo(-5.5 * a, 6 * a)])
			],
			tip: 0.5 * a + 0.707 * s.lw,
			back: -5.5 * a - 0.5 * s.lw
		};
	}),

	/** The tip angle 60 (96-115). */
	"angle 60": oldDecl("arrows", function (s) {
		var a = 0.3 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly("round", "miter"), wedge(0.5 * a, 150, 9 * a, false))],
			tip: 0.5 * a + s.lw,
			back: -7.29 * a - 0.5 * s.lw
		};
	}),

	/** The tip angle 45 (121-140). */
	"angle 45": oldDecl("arrows", function (s) {
		var a = 0.3 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly("round", "miter"), wedge(0.5 * a, 157, 10 * a, false))],
			tip: 0.5 * a + 1.28 * s.lw,
			back: -8.705 * a - 0.5 * s.lw
		};
	}),

	/** The tip *: a disk behind the point, filled and stroked (148-163). */
	"*": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.2 * s.lw;
		return {
			parts: [part(fillStroke(undefined), circleAt(-3 * a, 4.5 * a))],
			tip: 1.5 * a + 0.5 * s.lw,
			back: -7.5 * a - 0.5 * s.lw
		};
	}),

	/** The tip o: a circle after the end of the line, stroked (168-182). */
	"o": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.2 * s.lw;
		return {
			parts: [part(strokeOnly(undefined, undefined), circleAt(4.5 * a, 4.5 * a))],
			tip: 9 * a + 0.5 * s.lw,
			back: -0.5 * s.lw
		};
	}),

	/** The tip diamond: filled and stroked, with round joins (188-208). */
	"diamond": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.275 * s.lw;
		return {
			parts: [
				part(fillStroke("round"), [
					moveTo(a, 0),
					lineTo(-6 * a, 4 * a),
					lineTo(-13 * a, 0),
					lineTo(-6 * a, -4 * a),
					close()
				])
			],
			tip: a + 0.5 * s.lw,
			back: -13 * a - 0.5 * s.lw
		};
	}),

	/** The tip open diamond: after the end of the line, stroked (210-229). */
	"open diamond": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.275 * s.lw;
		return {
			parts: [
				part(strokeOnly(undefined, "round"), [
					moveTo(14 * a, 0),
					lineTo(7 * a, 4 * a),
					lineTo(0, 0),
					lineTo(7 * a, -4 * a),
					close()
				])
			],
			tip: 14 * a + 0.5 * s.lw,
			back: -0.5 * s.lw
		};
	}),

	/** The tip square: filled and stroked, with round joins (234-253). */
	"square": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.275 * s.lw;
		return {
			parts: [
				part(fillStroke("round"), [
					moveTo(a, 4 * a),
					lineTo(-7 * a, 4 * a),
					lineTo(-7 * a, -4 * a),
					lineTo(a, -4 * a),
					close()
				])
			],
			tip: a + 0.5 * s.lw,
			back: -7 * a - 0.5 * s.lw
		};
	}),

	/** The tip open square: after the end of the line, stroked (256-276). */
	"open square": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.275 * s.lw;
		return {
			parts: [
				part(strokeOnly(undefined, "round"), [
					moveTo(8 * a, 4 * a),
					lineTo(0, 4 * a),
					lineTo(0, -4 * a),
					lineTo(8 * a, -4 * a),
					close()
				])
			],
			tip: 8 * a + 0.5 * s.lw,
			back: -0.5 * s.lw
		};
	}),

	/** The tip triangle 90: filled and stroked, with miter joins (282-301). */
	"triangle 90": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [
				part(fillStroke("miter"), [moveTo(-5.5 * a, -6 * a), lineTo(0.5 * a, 0), lineTo(-5.5 * a, 6 * a), close()])
			],
			tip: 0.5 * a + 0.707 * s.lw,
			back: -5.5 * a - 0.5 * s.lw
		};
	}),

	/** The tip triangle 60 (306-325). */
	"triangle 60": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(fillStroke("miter"), wedge(0.5 * a, 150, 9 * a, true))],
			tip: 0.5 * a + s.lw,
			back: -7.29 * a - 0.5 * s.lw
		};
	}),

	/** The tip triangle 45 (332-351). */
	"triangle 45": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(fillStroke("miter"), wedge(0.5 * a, 157, 10 * a, true))],
			tip: 0.5 * a + 1.28 * s.lw,
			back: -8.705 * a - 0.5 * s.lw
		};
	}),

	/** The tip open triangle 90: after the end of the line, stroked, with miter joins (358-376). */
	"open triangle 90": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly(undefined, "miter"), [moveTo(0, -6 * a), lineTo(6 * a, 0), lineTo(0, 6 * a), close()])],
			tip: 6 * a + 0.707 * s.lw,
			back: -0.5 * s.lw
		};
	}),

	/** The tip open triangle 90 reversed (378-396). */
	"open triangle 90 reversed": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [
				part(strokeOnly(undefined, "miter"), [moveTo(6 * a, -6 * a), lineTo(0, 0), lineTo(6 * a, 6 * a), close()])
			],
			tip: 6 * a + 0.5 * s.lw,
			back: -0.707 * s.lw
		};
	}),

	/** The tip open triangle 60 (400-418). */
	"open triangle 60": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly(undefined, "miter"), wedge(7.794 * a, 150, 9 * a, true))],
			tip: 7.794 * a + s.lw,
			back: -0.5 * s.lw
		};
	}),

	/** The tip open triangle 60 reversed (422-440). */
	"open triangle 60 reversed": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly(undefined, "miter"), wedge(0, 30, 9 * a, true))],
			tip: 7.794 * a + 0.5 * s.lw,
			back: -s.lw
		};
	}),

	/** The tip open triangle 45 (444-462). */
	"open triangle 45": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly(undefined, "miter"), wedge(9.205 * a, 157, 10 * a, true))],
			tip: 9.205 * a + 1.28 * s.lw,
			back: -0.5 * s.lw
		};
	}),

	/** The tip open triangle 45 reversed (466-484). */
	"open triangle 45 reversed": oldDecl("arrows", function (s) {
		var a = 0.5 + 0.25 * s.lw;
		return {
			parts: [part(strokeOnly(undefined, "miter"), wedge(0, 23, 10 * a, true))],
			tip: 9.205 * a + 0.5 * s.lw,
			back: -1.28 * s.lw
		};
	}),

	/** The tip latex': a variant of latex, filled (490-515). */
	"latex'": oldDecl("arrows", function (s) {
		var a = toUnit(s);
		return {
			parts: [
				part(fillOnly(), [
					moveTo(6 * a, 0),
					curveTo(3.5 * a, 0.5 * a, -a, 1.5 * a, -4 * a, 3.75 * a),
					curveTo(-1.5 * a, a, -1.5 * a, -a, -4 * a, -3.75 * a),
					curveTo(-a, -1.5 * a, 3.5 * a, -0.5 * a, 6 * a, 0),
					close()
				])
			],
			tip: 6 * a,
			back: -4 * a
		};
	}),

	/** The tip stealth': a rounded stealth, filled and stroked, with round joins (522-551). */
	"stealth'": oldDecl("arrows", function (s) {
		var a = toUnit(s);
		return {
			parts: [
				part(fillStroke("round"), [
					moveTo(2 * a, 0),
					curveTo(-0.5 * a, 0.5 * a, -3 * a, 1.5 * a, -6 * a, 3.25 * a),
					curveTo(-3 * a, a, -3 * a, -a, -6 * a, -3.25 * a),
					curveTo(-3 * a, -1.5 * a, -0.5 * a, -0.5 * a, 2 * a, 0),
					close()
				])
			],
			tip: 2 * a + 0.5 * s.lw,
			back: -6 * a - 0.5 * s.lw
		};
	}),

	/** The tip left to: the upper half of to (559-586). */
	"left to": oldDecl("arrows", leftTo),

	/** The tip right to: the lower half of to (589-616). */
	"right to": oldDecl("arrows", function (s) {
		return mirroredShape(leftTo(s));
	}),

	/** The tip left to reversed (622-648). */
	"left to reversed": oldDecl("arrows", leftToReversed),

	/** The tip right to reversed (650-676). */
	"right to reversed": oldDecl("arrows", function (s) {
		return mirroredShape(leftToReversed(s));
	}),

	/** The tip left hook (682-700). */
	"left hook": oldDecl("arrows", leftHook),

	/** The tip right hook (708-726). */
	"right hook": oldDecl("arrows", function (s) {
		return mirroredShape(leftHook(s));
	}),

	/** The tip hooks: the upper and the lower hook (733-754). */
	"hooks": oldDecl("arrows", function (s) {
		var a = hookUnit(s),
			h = leftHook(s);
		var lower = [moveTo(0.75 * a, 0)].concat(mirrorY(upperHook(a)));
		return {parts: [{...h.parts[0], outline: h.parts[0].outline.concat(lower)}], tip: h.tip, back: h.back};
	}),

	/** The tip serif cm: a serif of the font Computer Modern, filled, shifted forward by .04·lw (761-789). */
	"serif cm": oldDecl("arrows", function (s) {
		var a = 0.4 + 0.45 * s.lw,
			w = s.lw,
			x = 0.04 * w;
		return {
			parts: [
				part(fillOnly(), [
					moveTo(x - 0.75 * a, 0.5 * w),
					curveTo(x - 0.375 * a, 0.5 * w, x - 0.375 * a, 0.7 * w, x - 0.375 * a, 1.95 * a),
					lineTo(x, 1.95 * a),
					curveTo(x - 0.04 * w, 0.5 * a, x - 0.04 * w, -0.5 * a, x, -1.95 * a),
					lineTo(x - 0.375 * a, -1.95 * a),
					curveTo(x - 0.375 * a, -0.7 * w, x - 0.375 * a, -0.5 * w, x - 0.75 * a, -0.5 * w),
					close()
				])
			],
			tip: x,
			back: -0.75 * a
		};
	}),

	/** The tip round cap: the line on by half the line width, with a round cap (795-803). */
	"round cap": oldDecl("arrows", function (s) {
		return {
			parts: [part(strokeOnly("round", undefined), [moveTo(0, 0), lineTo(0.5 * s.lw, 0)])],
			tip: s.lw,
			back: 0
		};
	}),

	/** The tip butt cap: the line on by half the line width, with a butt cap (808-816). */
	"butt cap": oldDecl("arrows", function (s) {
		return {
			parts: [part(strokeOnly("butt", undefined), [moveTo(-0.1 * s.lw, 0), lineTo(0.5 * s.lw, 0)])],
			tip: 0.5 * s.lw,
			back: -0.1 * s.lw
		};
	}),

	/** The tip triangle 90 cap, filled (822-832). */
	"triangle 90 cap": oldDecl(
		"arrows",
		oldCap(
			[
				[
					[-0.1, 0.5],
					[0.5, 0.5],
					[1, 0],
					[0.5, -0.5],
					[-0.1, -0.5]
				]
			],
			1
		)
	),

	/** The tip triangle 90 cap reversed, filled (837-847). */
	"triangle 90 cap reversed": oldDecl(
		"arrows",
		oldCap(
			[
				[
					[1, 0.5],
					[-0.1, 0.5],
					[-0.1, -0.5],
					[1, -0.5],
					[0.5, 0]
				]
			],
			1
		)
	),

	/** The tip fast cap: the triangle cap and a chevron after it, filled (853-870). */
	"fast cap": oldDecl(
		"arrows",
		oldCap(
			[
				[
					[-0.1, 0.5],
					[0.5, 0.5],
					[1, 0],
					[0.5, -0.5],
					[-0.1, -0.5]
				],
				[
					[1, 0.5],
					[1.5, 0.5],
					[2, 0],
					[1.5, -0.5],
					[1, -0.5],
					[1.5, 0]
				]
			],
			2
		)
	),

	/** The tip fast cap reversed, filled (873-890). */
	"fast cap reversed": oldDecl(
		"arrows",
		oldCap(
			[
				[
					[-0.1, 0.5],
					[1, 0.5],
					[0.5, 0],
					[1, -0.5],
					[-0.1, -0.5]
				],
				[
					[1.5, 0.5],
					[2, 0.5],
					[1.5, 0],
					[2, -0.5],
					[1.5, -0.5],
					[1, 0]
				]
			],
			2
		)
	),

	/**
	 * The tip implies, for a double line: the curves of Implies at the line width between the lines, shifted forward by
	 * .06a (907-932); unlike Implies, it has no hull.
	 */
	"implies": oldDecl("arrows", function (s) {
		var a = 0.25 * s.lw + 0.25 * s.inner,
			b = 0.5 * s.lw - 0.5 * s.inner,
			x = 0.06 * a;
		return {
			parts: [
				part(strokeOnly("round", "round", b), [
					moveTo(x - 1.4 * a, 2.65 * a),
					curveTo(x - 0.75 * a, 1.25 * a, x + a, 0.05 * a, x + 2 * a, 0),
					curveTo(x + a, -0.05 * a, x - 0.75 * a, -1.25 * a, x - 1.4 * a, -2.65 * a)
				])
			],
			tip: 2.06 * a + 0.5 * b,
			back: -1.36 * a - 0.5 * b
		};
	})
};

/**
 * The tips declared with their code, by their names (DECLS): a constant map, which the table of the tips of a side
 * (TipsOf) reads with the names that the state declares.
 */
const tipDecls = new Map(Object.entries(DECLS));

/** The declaration of a tip that KindOf has found to be declared with its code. */
function declOf(name: string): TipDecl {
	var decl = tipDecls.get(name);
	if (decl === undefined) {
		throw illegalState("the tip " + name + " is not declared with its code");
	}
	return decl;
}

/**
 * The paint of a filled tip of arrows.meta of the line width t: filled unless it is open, stroked when it is open or
 * with a line of a width (\ifpgfarrowopen\pgfusepathqstroke\else\ifdim\pgfarrowlinewidth>0pt\pgfusepathqfillstroke
 * \else\pgfusepathqfill, pgflibraryarrows.meta.code.tex 897 and the others), with the join of its state and the cap of
 * the path (the drawing codes set the join only).
 */
function filledPaint(s: TipState, t: number): TipPaint {
	return {
		fill: !s.open,
		stroke: s.open || TikzUtil.compareDimensions(t, 0) > 0,
		lineWidth: widthIfOther(s, t),
		cap: undefined,
		join: s.roundJoin ? "round" : "miter"
	};
}

/**
 * The paint of a barb of arrows.meta of the line width t: its line only, with the cap and the join of its state
 * (\ifpgfarrowroundcap\pgfsetroundcap\else\pgfsetbuttcap, \ifpgfarrowroundjoin…, \pgfusepathqstroke).
 */
function strokedPaint(s: TipState, t: number): TipPaint {
	return {
		fill: false,
		stroke: true,
		lineWidth: widthIfOther(s, t),
		cap: s.roundCap ? "round" : "butt",
		join: s.roundJoin ? "round" : "miter"
	};
}

/**
 * The line width t of a tip of arrows.meta, which its drawing code sets only when it is not \pgflinewidth (the register
 * Λ.lw): \ifdim\pgfarrowlinewidth=\pgflinewidth\else\pgfsetlinewidth{+\pgfarrowlinewidth}\fi (as 186, 1006 of
 * pgflibraryarrows.meta.code.tex); undefined (the line width of the graphic state) when they are the same in sp.
 */
function widthIfOther(s: TipState, t: number): number | undefined {
	return TikzUtil.sameDimension(t, s.lw) ? undefined : t;
}

/** The factor of the control points of a quarter of an ellipse in the caps (0.55228475, as the caps of PGF). */
const CAP_K = 0.55228475;

/**
 * A cap of arrows.meta (the caps and the fast tips), filled on the line: its outline closed, its tip, its line end,
 * and its hull from 0 up to half the line width with the points of its end (pgflibraryarrows.meta.code.tex
 * 1285-1490).
 */
function capTip(s: TipState, outline: Segment[], tip: number, line: number, hull: Point[]): TipGeometry {
	return tipGeometry(fillOnly(), {
		outline: outline.concat([{op: "Z"}]),
		tip: tip,
		back: 0,
		line: line,
		bboxPoints: upperHull(s, P(0, s.lw / 2)).concat(hull)
	});
}

/**
 * The line end of Round Cap and Triangle Cap: half the line width behind the cap, or, reversed, half the line width
 * past its length (1291-1297, 1382-1388).
 */
function capLine(s: TipState): number {
	return s.reversed ? s.length + s.lw / 2 : -s.lw / 2;
}

/**
 * The x where the outline of Round Cap and Triangle Cap starts and ends, .75 of the line width behind the cap; when
 * reversed, the drawing code draws in x' = L − x (\pgftransformxscale{-1}\pgftransformxshift{-L}).
 */
function capBack(s: TipState): number {
	return s.reversed ? s.length + 0.75 * s.lw : -0.75 * s.lw;
}

/**
 * The start of the outline of Round Cap and Triangle Cap: from behind the cap to its start at the top, in x' = L − x
 * when reversed, and then back over the cap to x = 0 (the part drawn without the transformation, in a group).
 */
function capStart(s: TipState): Segment[] {
	var h = s.lw / 2,
		L = s.length;
	return (
		[
			{op: "M", p: P(capBack(s), h)},
			{op: "L", p: P(s.reversed ? L : 0, h)}
		] as Segment[]
	).concat(s.reversed ? [{op: "L", p: P(0, h)}] : []);
}

/**
 * A fast tip of arrows.meta: a cap whose tip is at the length past the inset, where the line ends when it is
 * reversed (else at 0: 1430, 1460).
 */
function fastTip(s: TipState, outline: Segment[], hull: Point[]): TipGeometry {
	var end = s.length + s.inset;
	return capTip(s, outline, end, s.reversed ? end : 0, hull);
}

/**
 * The drawing of a tip declared in the old way (\pgfarrowsdeclare): the parts that its drawing code paints, and its
 * extends to the right (tip) and to the left (back).
 */
interface OldShape {
	parts: TipPart[];
	tip: number;
	back: number;
}

/**
 * A tip declared in the old way, by its library, its drawing from the state, and its start name when that is not its
 * name (\pgfarrowsdeclare{start}{end}, pgfcorearrows.code.tex 1096-1098): it reads no arrow keys of its shape, as its
 * code reads only the line widths of the path; the line ends at 0, and it has no hull (it is not counted in the picture).
 */
function oldDecl(library: string, draw: (s: TipState) => OldShape, start?: string): TipDecl {
	return {
		library: library,
		defaults: [],
		geometry: function (s) {
			var o = draw(s);
			return {parts: o.parts, tip: o.tip, back: o.back, line: 0, bboxPoints: []};
		},
		start: start
	};
}

/** A part of a tip: the outline painted so. */
function part(paint: TipPaint, outline: Segment[]): TipPart {
	return {...paint, outline: outline};
}

/**
 * The paint of an old tip that strokes its outline (\pgfusepathqstroke) at the line width w (undefined: that of the
 * path), with the cap and the join that its code sets (undefined: those of the path).
 */
function strokeOnly(cap: string | undefined, join: string | undefined, w?: number): TipPaint {
	return {fill: false, stroke: true, lineWidth: w, cap: cap, join: join};
}

/** The paint of an old tip that fills and strokes its outline at the line width of the path (\pgfusepathqfillstroke). */
function fillStroke(join: string | undefined): TipPaint {
	return {fill: true, stroke: true, lineWidth: undefined, cap: undefined, join: join};
}

/** The segments of an outline: a move, a line, a curve and the close (\pgfpathmoveto, …lineto, …curveto, …close). */
function moveTo(x: number, y: number): Segment {
	return {op: "M", p: P(x, y)};
}
function lineTo(x: number, y: number): Segment {
	return {op: "L", p: P(x, y)};
}
function curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): Segment {
	return {op: "C", c1: P(x1, y1), c2: P(x2, y2), p: P(x, y)};
}
function close(): Segment {
	return {op: "Z"};
}

/** The point at the distance r from (x, 0) in the direction of the angle (\pgfpointadd with \pgfqpointpolar). */
function polarFrom(x: number, angle: number, r: number): Point {
	return Geometry.add(P(x, 0), Geometry.polar(angle, r));
}

/** The outline mirrored in y: the right tip of a left one (right to, right hook, right to reversed). */
function mirrorY(outline: Segment[]): Segment[] {
	return outline.map(function (seg) {
		return Geometry.mapSegment(function (p) {
			return P(p.x, -p.y);
		}, seg);
	});
}

/**
 * An angle or a triangle of the library arrows: the lines from the polar point of the angle about (x, 0) to (x, 0) and
 * back to the mirror of that point, closed for a triangle (pgflibraryarrows.code.tex 96-140, 306-351, 400-484).
 */
function wedge(x: number, angle: number, r: number, closed: boolean): Segment[] {
	var p = polarFrom(x, angle, r);
	return [moveTo(p.x, p.y), lineTo(x, 0), lineTo(p.x, -p.y)].concat(closed ? [close()] : []);
}

/** The outline of the circle of the center (x, 0) and the radius r (\pgfpathcircle). */
function circleAt(x: number, r: number): Segment[] {
	return Piece.segments(Piece.ellipse(P(x, 0), P(r, 0), P(0, r)));
}

/**
 * The unit 0.28pt + 0.3·lw of to, its halves, latex' and stealth' (pgfcorearrows.code.tex 1153-1154,
 * pgflibraryarrows.code.tex 492, 524, 569).
 */
function toUnit(s: TipState): number {
	return 0.28 + 0.3 * s.lw;
}

/** The paint of to and its halves: the line at .8·lw, with round caps and joins. */
function toPaint(s: TipState): TipPaint {
	return strokeOnly("round", "round", 0.8 * s.lw);
}

/**
 * The left half of to (left to, pgflibraryarrows.code.tex 559-586): the upper curve of to, and back below the line by
 * an eighth of the line width of the tip, .8·lw (its code sets that line width before it makes the outline, 571).
 */
function leftTo(s: TipState): OldShape {
	var a = toUnit(s),
		h = -0.125 * 0.8 * s.lw;
	return {
		parts: [
			part(toPaint(s), [
				moveTo(-3 * a, 4 * a),
				curveTo(-2.75 * a, 2.5 * a, 0, 0.25 * a, 0.75 * a, 0),
				curveTo(0.55 * a, h, 0.5 * a, h, 0.5 * a, h),
				lineTo(0, h)
			])
		],
		tip: 0.21 + 0.625 * s.lw,
		back: -0.84 - 1.3 * s.lw
	};
}

/**
 * The left half of to reversed (left to reversed, pgflibraryarrows.code.tex 622-648): a stub of the line with a butt
 * cap at the line width of the path, and then, at the line width w = .8·lw with round caps, two curves from the upper
 * end, shifted forward by .625·w and ending an eighth of w off the line (the code sets w before it makes them, 640).
 */
function leftToReversed(s: TipState): OldShape {
	var a = toUnit(s),
		w = 0.8 * s.lw,
		x = 0.625 * w,
		h = 0.125 * w;
	return {
		parts: [
			part(strokeOnly("butt", "round"), [moveTo(0.5 * s.lw, 0), lineTo(-0.1 * s.lw, 0)]),
			part(strokeOnly("round", "round", w), [
				moveTo(x + 3.75 * a, 4 * a),
				curveTo(x + 3.5 * a, 2.5 * a, x + 0.75 * a, 0.25 * a, x, h),
				moveTo(x + 3.75 * a, 4 * a),
				curveTo(x + 3.5 * a, 2.5 * a, x + 0.75 * a, 0.25 * a, x, -h)
			])
		],
		tip: 3.75 * a + 0.9 * s.lw,
		back: -0.1 * s.lw
	};
}

/** A tip of the shape mirrored in y (right to, right to reversed, right hook). */
function mirroredShape(o: OldShape): OldShape {
	return {
		parts: o.parts.map(function (p) {
			return {...p, outline: mirrorY(p.outline)};
		}),
		tip: o.tip,
		back: o.back
	};
}

/** The unit of the hooks of the library arrows, 0.4pt + 0.2·lw (pgflibraryarrows.code.tex 682-754). */
function hookUnit(s: TipState): number {
	return 0.4 + 0.2 * s.lw;
}

/** The upper hook: a curve forward from the line and back above it (left hook). */
function upperHook(a: number): Segment[] {
	return [
		curveTo(2.415 * a, 0, 3.75 * a, 1.665 * a, 3.75 * a, 3 * a),
		curveTo(3.75 * a, 4.665 * a, 2.415 * a, 6 * a, 0.75 * a, 6 * a)
	];
}

/** A hook of the library arrows: the line to .75a, and the upper hook, with round caps. */
function leftHook(s: TipState): OldShape {
	var a = hookUnit(s);
	return {
		parts: [part(strokeOnly("round", undefined), [moveTo(0, 0), lineTo(0.75 * a, 0)].concat(upperHook(a)))],
		tip: 3.75 * a + 0.5 * s.lw,
		back: -0.5 * s.lw
	};
}

/** The outline of a cap of the library arrows: its polygons, each closed, of points in units of the line width. */
function capPolygons(s: TipState, polygons: number[][][]): Segment[] {
	var w = s.lw;
	return polygons.flatMap(function (pts) {
		return pts
			.map(function (q, i) {
				return i === 0 ? moveTo(q[0] * w, q[1] * w) : lineTo(q[0] * w, q[1] * w);
			})
			.concat([close()]);
	});
}

/** A cap of the library arrows, filled: its polygons in units of the line width, and its tip (back −.1·lw). */
function oldCap(polygons: number[][][], tip: number): (s: TipState) => OldShape {
	return function (s) {
		return {parts: [part(fillOnly(), capPolygons(s, polygons))], tip: tip * s.lw, back: -0.1 * s.lw};
	};
}

/**
 * The unit of the filled old tips, 0.28pt + 0.3·w: w is the line width, and on a double line .6·lw − .4·(the inner
 * line width) (pgfcorearrows.code.tex 1120-1125, 1200-1205).
 */
function filledUnit(s: TipState): number {
	return 0.28 + 0.3 * (doubleLine(s) ? 0.6 * s.lw - 0.4 * s.inner : s.lw);
}

/** The paint of the filled old tips: the fill only (\pgfusepathqfill). */
function fillOnly(): TipPaint {
	return {fill: true, stroke: false, lineWidth: 0, cap: undefined, join: undefined};
}

/**
 * UpperHull(s, p): a point of the convex hull above the line and its mirror below, which a harpoon does not have
 * (\pgfarrowsupperhullpoint, pgfcorearrows.code.tex 761-770).
 */
function upperHull(s: TipState, p: Point): Point[] {
	return TikzUtil.compareDimensions(p.y, 0) > 0 && !s.harpoon ? [p, P(p.x, -p.y)] : [p];
}

/** A tip of the name with the options. */
const tip = function (name: string, opts: TipKey[]): TipItem {
	return {kind: "tip", name: name, opts: opts};
};

/** The names that arrows.meta defines by means (pgflibraryarrows.meta.code.tex 1591-1602). */
const META_MEANS: [string, TipItem[]][] = [
	["LaTeX", [tip("Latex", [])]],
	["Triangle", [tip("Stealth", [TipOps.inset(D(0, 0)), TipOps.angle(60, D(2.7, 3.6))])]],
	["Rectangle", [tip("Square", [TipOps.length(D(3, 4.5)), TipOps.widthPrimed(D(0, 0.5))])]],
	["Ellipse", [tip("Circle", [TipOps.length(D(3.3, 4.95)), TipOps.widthPrimed(D(0, 0.5))])]],
	["Diamond", [tip("Kite", [TipOps.insetPrimed(D(0, 0.5))])]],
	[
		"Turned Square",
		[tip("Kite", [TipOps.length(D(3, 4)), TipOps.widthPrimed(D(0, 1)), TipOps.insetPrimed(D(0, 0.5))])]
	],
	["Bracket", [tip("Tee Barb", [TipOps.insetPrimed(D(0, 1)), TipOps.length(D(0.75, 1))])]],
	["Parenthesis", [tip("Arc Barb", [TipOps.arc(120), TipOps.length(D(1.725, 2.3))])]]
];

/**
 * The names that PGF and TikZ define by means at the start: To is to, > (start <) is To, < (start >) is >[reversed],
 * | is Bar, Bar is @bar (pgfcorearrows.code.tex 1068-1075, 1170, 1243), and |<->| is >[sep=0pt].| (tikz.code.tex 1196).
 */
const CORE_MEANS: [string, TipItem[]][] = [
	["To", [tip("to", [])]],
	["<->", [{kind: "shorthand", name: "To", opts: []}]],
	[">-<", [{kind: "shorthand", name: ">", opts: [TipOps.reversed]}]],
	["|", [{kind: "shorthand", name: "Bar", opts: []}]],
	["Bar", [tip("@bar", [])]],
	["latex reversed", [tip("latex", [TipOps.reversed])]],
	["stealth reversed", [tip("stealth", [TipOps.reversed])]],
	[
		"|<->|",
		[
			{kind: "shorthand", name: ">", opts: [TipOps.sep(D(0, 0))]},
			{kind: "dot"},
			{kind: "shorthand", name: "|", opts: []}
		]
	]
];

/**
 * The names that the library arrows defines by means: the reversed tips (\pgfarrowsdeclarereversed{n reversed}{…}{n}{n}
 * means n[reversed], pgfcorearrows.code.tex 1102), and the brackets: ] is square bracket and [ (start ]) is ][reversed],
 * ( (start )) is )[reversed] (pgflibraryarrows.code.tex 36-38, 65).
 */
const ARROWS_MEANS: [string, TipItem[]][] = [
	"angle 90",
	"angle 60",
	"angle 45",
	"triangle 90",
	"triangle 60",
	"triangle 45",
	"latex'",
	"stealth'",
	"left hook",
	"right hook",
	"hooks"
]
	.map(function (n): [string, TipItem[]] {
		return [n + " reversed", [tip(n, [TipOps.reversed])]];
	})
	.concat([
		["[-]", [tip("square bracket", [])]],
		["]-[", [{kind: "shorthand", name: "]", opts: [TipOps.reversed]}]],
		[")-(", [tip(")", [TipOps.reversed])]]
	]);

/**
 * The name of a side defined to mean the tip of the end name x (a tip, or a name defined by means) without its
 * separation, the dot, and the space after it: x[sep=0pt].space (\pgfarrowsdeclarecombine*, pgfcorearrows.code.tex
 * 1108-1110).
 */
function spaced(name: string, x: string): [string, TipItem[]] {
	return [
		name,
		[
			{kind: tipDecls.has(x) ? "tip" : "shorthand", name: x, opts: [TipOps.sep(D(0, 0))]},
			{kind: "dot"},
			tip("space", [])
		]
	];
}

/**
 * The names that the library arrows.spaced defines by means: spaced n means n spaced; the end name spaced ) (whose
 * start name is spaced () means ) spaced, and spaced ( (start spaced )) means ( spaced; the end name spaced ] (start
 * spaced [) means square bracket[].space, and spaced [ (start spaced ]) means square bracket[reversed].space
 * (pgflibraryarrows.spaced.code.tex 24-88).
 */
const SPACED_MEANS: [string, TipItem[]][] = [
	"to",
	"to reversed",
	"implies",
	"latex",
	"latex reversed",
	"latex'",
	"latex' reversed",
	"stealth",
	"stealth reversed",
	"stealth'",
	"stealth' reversed",
	"triangle 90",
	"triangle 90 reversed",
	"triangle 60",
	"triangle 60 reversed",
	"triangle 45",
	"triangle 45 reversed",
	"open triangle 90",
	"open triangle 90 reversed",
	"open triangle 60",
	"open triangle 60 reversed",
	"open triangle 45",
	"open triangle 45 reversed",
	"angle 90",
	"angle 90 reversed",
	"angle 60",
	"angle 60 reversed",
	"angle 45",
	"angle 45 reversed",
	"hooks",
	"hooks reversed",
	"o",
	"*",
	"diamond",
	"open diamond",
	"square",
	"open square",
	"serif cm",
	"left to",
	"left to reversed",
	"right to",
	"right to reversed",
	"left hook",
	"left hook reversed",
	"right hook",
	"right hook reversed",
	"round cap",
	"butt cap",
	"triangle 90 cap",
	"triangle 90 cap reversed",
	"fast cap",
	"fast cap reversed",
	"|"
]
	.map(function (n) {
		return spaced("spaced " + n, n);
	})
	.concat([
		spaced("spaced (-spaced )", ")"),
		spaced("spaced )-spaced (", "("),
		["spaced [-spaced ]", [tip("square bracket", []), {kind: "dot"}, tip("space", [])]],
		["spaced ]-spaced [", [tip("square bracket", [TipOps.reversed]), {kind: "dot"}, tip("space", [])]]
	]);

/**
 * The sides that are names of tips as a whole, before the side is read (its [ would be options): [, ], spaced [ and
 * spaced ], each the name defined by means that it reads on its side, without options
 * (\pgf@arrows@direct@name@…, pgfcorearrows.code.tex 275, 439, 1083-1092).
 */
const DIRECT_NAMES: Record<"start" | "end", ReadonlyMap<string, string>> = {
	start: new Map([
		["[", "]"],
		["]", "["],
		["spaced [", "spaced ]"],
		["spaced ]", "spaced ["]
	]),
	end: new Map([
		["[", "["],
		["]", "]"],
		["spaced [", "spaced ["],
		["spaced ]", "spaced ]"]
	])
};

/** The names of PGF that arrows.meta defines again when it is loaded (pgflibraryarrows.meta.code.tex 1598-1599). */
const META_REDEFINED: [string, TipItem[]][] = [
	["To", [tip("Computer Modern Rightarrow", [])]],
	["Bar", [tip("Tee Barb", [TipOps.length(D(0, 0))])]]
];

/**
 * The names that a library of PGF defines by means as it is read (TikZ runs \pgfdeclarearrow and .tip in the file):
 * arrows.meta its new names and To and Bar again (pgflibraryarrows.meta.code.tex 1591-1602), arrows its reversed names
 * and brackets, arrows.spaced its spaced names.
 */
const LIBRARY_MEANS: {readonly [library: string]: [string, TipItem[]][]} = {
	"arrows.meta": META_MEANS.concat(META_REDEFINED),
	"arrows": ARROWS_MEANS,
	"arrows.spaced": SPACED_MEANS
};

/** The names with those of the table defined by means. */
function declareAll(names: TipNames, table: [string, TipItem[]][]): TipNames {
	return table.reduce(function (n, m) {
		var s = ArrowTips.nameSides(m[0]);
		return ArrowTips.declareMeans(n, s.start, s.end, m[1]);
	}, names);
}

/** The names of the tips that the library declares with their code ("" for PGF itself). */
function declaredBy(library: string): string[] {
	return Object.keys(DECLS).filter(function (n) {
		return DECLS[n].library === library;
	});
}

export const ArrowTips = {
	/**
	 * InitialNames(): the names of the tips at the start of the page: the tips of PGF are declared with their code
	 * (to, @bar, _, and the dot ".", which PGF declares with an empty code, pgfcorearrows.code.tex 1050-1053; TipsOf
	 * reads the dot before it looks a name up), the start names of the tips whose start name is another (( of )), and
	 * the names of PGF and TikZ (CORE_MEANS), the new names of arrows.meta (META_MEANS) and the names of arrows and
	 * arrows.spaced (ARROWS_MEANS, SPACED_MEANS) are defined by means: the libraries are always there. The tips of the
	 * libraries are declared with their code when the library is loaded (LoadTips).
	 */
	initialNames: function (): TipNames {
		var starts = new Map<string, string>();
		for (var n of Object.keys(DECLS)) {
			var start = DECLS[n].start;
			if (start !== undefined) {
				starts.set(start, n);
			}
		}
		var names: TipNames = {codes: new Set([".", ...declaredBy("")]), means: new Map(), startOf: starts};
		return [CORE_MEANS, META_MEANS, ARROWS_MEANS, SPACED_MEANS].reduce(declareAll, names);
	},

	/**
	 * DirectTip(t, side): the tip of a side whose text t is a name as a whole ([, ], spaced [, spaced ]), the name
	 * defined by means that it reads on the side, without options; undefined for another text (DIRECT_NAMES).
	 */
	/** @spec DirectTip */
	directTip: function (t: UserText, side: "start" | "end"): TipItem | undefined {
		var n = DIRECT_NAMES[side].get(t);
		return n !== undefined ? {kind: "shorthand", name: n, opts: []} : undefined;
	},

	/**
	 * LoadTips(names, library): the names after the library of PGF is loaded: the tips that it declares with their code
	 * are declared (declaredBy), and the names that it defines by means are defined again (LIBRARY_MEANS); a library
	 * without tips changes no name.
	 */
	/** @spec LoadTips */
	loadTips: function (names: TipNames, library: string): TipNames {
		/** @branch LoadTips[run] */
		var loaded: TipNames = {
			codes: new Set([...names.codes, ...declaredBy(library)]),
			means: names.means,
			startOf: names.startOf
		};
		return declareAll(loaded, LIBRARY_MEANS[library] || []);
	},

	/**
	 * KindOf(names, n): what the name n is: a tip declared with its code now, a name defined by means, or a tip of a
	 * library that is not loaded (the libraries are always there, Π.libs of section 19; a name defined by means comes first, as
	 * in TikZ without the library); undefined when it is none.
	 */
	kindOf: function (names: TipNames, n: string): "tip" | "shorthand" | undefined {
		if (names.codes.has(n)) {
			return "tip";
		}
		if (names.means.has(n)) {
			return "shorthand";
		}
		return tipDecls.has(n) ? "tip" : undefined;
	},

	/** The options of the defaults of a tip declared with its code. */
	defaults: function (name: string): TipKey[] {
		return declOf(name).defaults;
	},

	/** The geometry of the tip of the name for the state of its keys, reversed if the state says so. */
	geometry: function (name: string, s: TipState): TipGeometry {
		var g = declOf(name).geometry(s);
		return s.reversed ? ArrowTips.reverse(g) : g;
	},

	/**
	 * The tip reversed: its shape mirrored in x, with tip' = −back, back' = −tip, line' = −line, and the visual ends
	 * so (\pgf@arrows@handle@reverse, pgfcorearrows.code.tex 719-735).
	 */
	reverse: function (g: TipGeometry): TipGeometry {
		var flip = function (p: Point): Point {
			return {x: -p.x, y: p.y};
		};
		var visual = ArrowTips.visualEnds(g);
		return {
			parts: g.parts.map(function (part) {
				return {
					...part,
					outline: part.outline.map(function (s) {
						return Geometry.mapSegment(flip, s);
					})
				};
			}),
			tip: -g.back,
			back: -g.tip,
			line: -g.line,
			bboxPoints: g.bboxPoints.map(flip),
			visualTip: -visual.back,
			visualBack: -visual.tip
		};
	},

	/** The visual ends of the tip: those it sets, else its tip and back ends. */
	visualEnds: function (g: TipGeometry): {tip: number; back: number} {
		return {
			tip: g.visualTip !== undefined ? g.visualTip : g.tip,
			back: g.visualBack !== undefined ? g.visualBack : g.back
		};
	},

	/** How the tip of the name is bent along a curve. */
	bendingMode: function (name: string): BendingMode {
		return declOf(name).bending || "orthogonal";
	},

	/**
	 * TipsOf(a, side, names, tipKeys): the tips of the side a read by ReadSide (\pgfsetarrowsend and
	 * \pgfsetarrowsstart, pgfcorearrows.code.tex 272-470), by the names of the tips now (whether a name is a tip or a
	 * shorthand is decided here, not by the grammar). The options at the start of the side are those of every tip of
	 * it (tipKeys gives what their keys add: TipKeys). A name is the dot, a tip declared with its code, or a name
	 * defined by means, with its [ ]; otherwise its first letter (or group) is such a name, without options, and the
	 * rest of it is read on with the [ ]. The start side reads each name as its start name (\pgf@arrow@swapper) and
	 * puts the tips in the reverse order, so that the last tip of both sides is the one at the end of the path.
	 */
	/** @spec TipsOf */
	tipsOf: function (
		a: AST.ArrowSide,
		side: "start" | "end",
		names: TipNames,
		tipKeys: (o: AST.Options) => TipKey[]
	): TipItem[] {
		/** @branch TipsOf[run] */
		var initial: TipKey[] = a.init.isSome()
			? /** @branch TipsOf[if a.init ≠ None] */ tipKeys(a.init.get)
			: /** @branch TipsOf[else of if a.init ≠ None] */ [];
		var out: TipItem[] = [];
		// (PutTip: both sides end with the tip at the end of the path)
		var put = function (x: TipItem): void {
			if (side === "start") {
				out.unshift(x);
			} else {
				out.push(x);
			}
		};
		// the name as it is read on the side: a start name is the end name of its tip, which is the same name for a
		// tip declared with its code (undefined when there is none: \pgf@arrow@swapper)
		var translate = function (n: string): string | undefined {
			if (side === "end") {
				return n;
			}
			var e = names.startOf.get(n);
			return e !== undefined ? e : ArrowTips.kindOf(names, n) === "tip" ? n : undefined;
		};
		// (the tips of the side, as a table of names: the row of a name is the name as the side reads it, of a tip or a
		// shorthand: KnownTip(TipName(n, side)))
		var tips = new NameTable("arrow tip kind", {
			get: function (n: string) {
				var t = translate(n);
				return t !== undefined && ArrowTips.kindOf(names, t) !== undefined ? t : undefined;
			}
		});
		var work = a.chunks.toArray();
		while (work.length > 0) {
			var chunk = work.shift()!;
			// (the name before [ is a delimited argument, read again by \pgfkeys@spdef, as pgfkeys reads a key:
			// \pgfarrows@parser#1[, pgfcorearrows.code.tex 298-299)
			var name = keyPart(lexTeX(chunk.name).span()).text;
			var whole = tips.find(name);
			if (name === "") {
				/** @branch TipsOf[if name = ""] */
				// (\pgf@arrows@empty)
				continue;
			} else if (name === ".") {
				/** @branch TipsOf[if name = "."] */
				// (the dot before the names: \pgf@dot@text, pgfcorearrows.code.tex 299)
				put({kind: "dot"});
			} else if (whole !== undefined) {
				/** @branch TipsOf[if name ∈ 矢じり] */
				put(ArrowTips.parsedTip(names, whole, chunk.options, initial, tipKeys));
			} else {
				/** @branch TipsOf[else of if name ∈ 矢じり] */
				// (the first letter, or group, is a name without options, and the rest goes back with the [ ] of the
				// chunk: \pgf@arrows@single@char@parser, pgfcorearrows.code.tex 332-353; a group is its content)
				var x = TikzUtil.texArgument(name, 0);
				var c = x !== undefined ? x.text : "",
					after = x !== undefined ? name.slice(x.end) : "";
				// (the letter is a tip, else the error names it with the rest, '#1#2' of \pgf@arrows@unknown, 354-356;
				// the rest goes back with the [ ] of the chunk)
				put(
					c === "."
						? /** @branch TipsOf[if c = "."] */ {kind: "dot"}
						: /** @branch TipsOf[else of if c = "."] */ ArrowTips.parsedTip(
								names,
								tips.get(c, c + after),
								Option.empty,
								initial,
								tipKeys
							)
				);
				work.unshift({name: after, options: chunk.options});
			}
		}
		return out;
	},

	/**
	 * ParsedTip(n, o, initial): the tip of the name n, with the options at the start of its side and its own [ ] o
	 * (none without one), in their order (\pgf@arrows@meta@parsed and \pgf@arrows@shorthand@parsed,
	 * pgfcorearrows.code.tex 358); whether it is a tip or a shorthand is decided by the names now (KindOf).
	 */
	/** @spec ParsedTip */
	parsedTip: function (
		names: TipNames,
		n: string,
		o: Option<AST.Options>,
		initial: TipKey[],
		tipKeys: (o: AST.Options) => TipKey[]
	): TipItem {
		/** @branch ParsedTip[run] */
		return {
			kind: ArrowTips.kindOf(names, n) as "tip" | "shorthand",
			name: n,
			opts: initial.concat(
				o.isSome()
					? /** @branch ParsedTip[if o ≠ None] */ tipKeys(o.get)
					: /** @branch ParsedTip[else of if o ≠ None] */ []
			)
		};
	},

	/**
	 * The start name and the end name of a name of a tip defined by means: a name start-end has both, another name is
	 * both (\pgf@decl@arrow@name@start and @end of \pgfdeclarearrow, pgfcorearrows.code.tex 87-147).
	 */
	nameSides: function (name: string): {start: string; end: string} {
		var i = name.indexOf("-");
		return {start: i >= 0 ? name.slice(0, i) : name, end: i >= 0 ? name.slice(i + 1) : name};
	},

	/**
	 * DeclareMeans(names, start, end, items): the names with the end name defined to mean the tips, and the start name
	 * read as it (name/.tip, and \pgfdeclarearrow{name=…, means=…}, pgfcorearrows.code.tex 87-147, 194-198).
	 */
	declareMeans: function (names: TipNames, start: string, end: string, items: TipItem[]): TipNames {
		return {
			codes: names.codes,
			means: new Map(names.means).set(end, items),
			startOf: new Map(names.startOf).set(start, end)
		};
	}
};
