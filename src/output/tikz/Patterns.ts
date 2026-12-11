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
 *    tex/generic/pgf/libraries/pgflibrarypatterns.code.tex
 *    tex/generic/pgf/libraries/pgflibrarypatterns.meta.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the patterns of the libraries, written as data: their tiles,
 *    their bounding boxes, their tile transformations, the defaults of their parameters and the paths of their
 *    contents.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The patterns of the page (Π.patterns of the specification, section 19): those of the libraries patterns and
// patterns.meta, which are always there (section 38, issue-libraries), and those that \tikzdeclarepattern declares
// (globally, as \pgfdeclarepattern defines them with \global\let). A pattern is a tile that is repeated over the canvas
// of the picture; its contents are drawn in the coordinates of the tile, clipped to its bounding box (which may be
// larger than the tile), as the tiling patterns of PDF (section 26, "パターン").

import type {Point, Segment, PathData} from "../../util/tikz/Geometry.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Color} from "../../util/tikz/Colors.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import type {CodeText, UserText} from "../../util/tikz/TikzUtil.js";
import {Piece} from "../../util/tikz/PathConstruction.js";
import type {AST} from "../../input/tikz/TikzNodes.js";
import {Code} from "./Env.js";
import type {KeyArg, ValuePart} from "./Env.js";
import {Shape} from "./Shapes.js";
import type {Drawable, Pattern} from "./Graphics.js";
import {PageRepository} from "./Repositories.js";

/**
 * A use of a pattern, after the keys of its parameters are set (PatternInstance): a TikZ value read here as a length
 * or a number (the values of the keys under /pgf/pattern keys/, \pgfkeysvalueof), and the instance of a pattern of
 * \tikzdeclarepattern made here (DeclaredInstance).
 */
export interface PatternUse {
	length<S extends string>(value: CodeText<S>): number;
	number<S extends string>(value: CodeText<S>): number;
	// (an angle that the user wrote, the value of a key, in degrees: ReadAngle)
	angle<S extends string>(value: CodeText<S>): number;
	declared(d: DeclaredPattern): Pattern;
}

/**
 * A pattern of \tikzdeclarepattern: its type, its box (the points of its bounding box and of its tile, or the padding
 * around the bounding box of its code when the box is inferred), the keys of its tile transformation, the units x and
 * y of its code, its set up code and its code (the keys of tikzlibrarypatterns.meta.code.tex 32-60 and of
 * pgflibrarypatterns.meta.code.tex 14-48).
 */
export interface DeclaredPattern {
	readonly colored: boolean;
	readonly box:
		| {
				readonly kind: "points";
				readonly ll: ValuePart<AST.CoordExprType, AST.PatternBox, "ll">;
				readonly ur: ValuePart<AST.CoordExprType, AST.PatternBox, "ur">;
				readonly tile: KeyArg<AST.CoordExprType>;
		  }
		| {readonly kind: "inferred"; readonly padding: KeyArg<AST.Expr>};
	readonly transformation: KeyArg<AST.KeyList> | undefined;
	readonly x: KeyArg<AST.Expr> | undefined;
	readonly y: KeyArg<AST.Expr> | undefined;
	readonly setup: KeyArg<AST.Text<UserText>> | undefined;
	readonly code: KeyArg<AST.Text<UserText>>;
}

/**
 * A pattern of the page (PatternDecl⟨defaults, make⟩ of the specification). A pattern with parameters has the keys of
 * its defaults (under /pgf/pattern keys/), which each use sets before the options written after its name; its instance
 * is made from the values of the keys then (\pgfsetfillpattern, pgflibrarypatterns.meta.code.tex 235-257). One
 * without parameters (defaults undefined) is the same instance at every use, whatever options follow its name.
 */
export interface PatternDeclaration {
	readonly defaults: KeyArg<AST.KeyList> | undefined;
	readonly make: (use: PatternUse) => Pattern;
}

/** A declaration of a pattern without parameters: its instance at every use. */
export function fixedPattern(p: Pattern): PatternDeclaration {
	return {
		defaults: undefined,
		make: function () {
			return p;
		}
	};
}

var pt = function (x: number, y: number): Point {
	return {x: x, y: y};
};
var line = function (pts: Point[][]): PathData {
	var out: Segment[] = [];
	pts.forEach(function (ps) {
		out.push({op: "M", p: ps[0]});
		for (var i = 1; i < ps.length; i++) {
			out.push({op: "L", p: ps[i]});
		}
	});
	return out;
};
var circles = function (cs: [number, number, number][]): PathData {
	var out: Segment[] = [];
	cs.forEach(function (c) {
		out = out.concat(Piece.segments(Piece.ellipse(pt(c[0], c[1]), pt(c[2], 0), pt(0, c[2]))));
	});
	return out;
};
/** The rectangles (x, y, w, h) of \pgfpathrectangle: right, up and left from (x, y) (\pgfsyssoftpath@rect). */
var rects = function (rs: [number, number, number, number][]): PathData {
	var out: Segment[] = [];
	rs.forEach(function (r) {
		var x = r[0],
			y = r[1],
			X = r[0] + r[2],
			Y = r[1] + r[3];
		out.push({op: "M", p: pt(x, y)}, {op: "L", p: pt(X, y)}, {op: "L", p: pt(X, Y)}, {op: "L", p: pt(x, Y)}, {op: "Z"});
	});
	return out;
};
// (a path of the contents, stroked with its line width or filled; without a color of its own, in the color of the
// contents: that of the use of a form only pattern, black in a colored one)
var stroked = function (path: PathData, lw: number): Drawable {
	return new Shape.Paint(path, false, true, {lw: lw});
};
var filled = function (path: PathData, color?: Color): Drawable {
	return new Shape.Paint(path, true, false, color !== undefined ? {fill: color} : {});
};
/** The closed star of the points at the angles, with the radius 1mm around (1mm, 1mm). */
var star = function (angles: number[][], mm: number): PathData {
	var out: Segment[] = [];
	angles.forEach(function (as) {
		as.forEach(function (a, i) {
			var p = Geometry.add(pt(mm, mm), Geometry.polar(a, mm));
			out.push(i === 0 ? {op: "M", p: p} : {op: "L", p: p});
		});
		out.push({op: "Z"});
	});
	return out;
};

var black = Colors.gray(0),
	white = Colors.gray(1),
	blue = Colors.rgb(0, 0, 1);
var shade = function (c: Color, p: number): Color {
	return Colors.mix(c, p, white);
};
var steel = Colors.rgb(0.6875, 0.765625, 0.8671875);
var darkSteel = Colors.mix(black, 50, steel);

/** A pattern of the library patterns, by its name. */
interface Named {
	readonly name: string;
	readonly pattern: Pattern;
}
var declare = function (colored: boolean) {
	return function (name: string, ll: Point, ur: Point, tile: Point, items: Drawable[]): Named {
		return {name: name, pattern: {colored: colored, ll: ll, ur: ur, tile: tile, T: Geometry.identity, items: items}};
	};
};
// (\pgfdeclarepatternformonly and \pgfdeclarepatterninherentlycolored, pgfcorepatterns.code.tex 112-114)
var formOnly = declare(false);
var colored = declare(true);
/** The horizontal lines of two shades (the patterns horizontal lines light gray and the others). */
var twoShades = function (name: string, c1: Color, c2: Color): Named {
	return colored(name, pt(0, 0), pt(100, 4), pt(100, 4), [
		filled(rects([[0, 0, 100, 2.5]]), c1),
		filled(rects([[0, 2, 100, 2.5]]), c2)
	]);
};
/** The crosshatch dots on a background (the patterns crosshatch dots gray and crosshatch dots light steel blue). */
var dotsOn = function (name: string, back: Color, c1: Color, c2: Color): Named {
	return colored(name, pt(0, 0), pt(8, 8), pt(8, 8), [
		filled(rects([[0, 0, 8, 8]]), back),
		filled(
			circles([
				[2, 1.75, 1],
				[6, 5.75, 1]
			]),
			c1
		),
		filled(
			circles([
				[2, 2.25, 1],
				[6, 6.25, 1]
			]),
			c2
		)
	]);
};

/** The patterns, with the millimeter mm (in pt: that of the table of the units when they are used). */
var patterns = function (mm: number): Named[] {
	return [
		formOnly("horizontal lines", pt(0, 0), pt(100, 1), pt(100, 3), [stroked(line([[pt(0, 0.5), pt(100, 0.5)]]), 0.4)]),
		formOnly("vertical lines", pt(0, 0), pt(1, 100), pt(3, 100), [stroked(line([[pt(0.5, 0), pt(0.5, 100)]]), 0.4)]),
		formOnly("north east lines", pt(-1, -1), pt(4, 4), pt(3, 3), [stroked(line([[pt(0, 0), pt(3.1, 3.1)]]), 0.4)]),
		formOnly("north west lines", pt(-1, -1), pt(4, 4), pt(3, 3), [stroked(line([[pt(0, 3), pt(3.1, -0.1)]]), 0.4)]),
		formOnly("grid", pt(-1, -1), pt(4, 4), pt(3, 3), [
			stroked(
				line([
					[pt(0, 0), pt(0, 3.1)],
					[pt(0, 0), pt(3.1, 0)]
				]),
				0.4
			)
		]),
		formOnly("crosshatch", pt(-1, -1), pt(4, 4), pt(3, 3), [
			stroked(
				line([
					[pt(3.1, 0), pt(0, 3.1)],
					[pt(0, 0), pt(3.1, 3.1)]
				]),
				0.4
			)
		]),
		formOnly("dots", pt(-1, -1), pt(1, 1), pt(3, 3), [filled(circles([[0, 0, 0.5]]))]),
		formOnly("crosshatch dots", pt(-1, -1), pt(2.5, 2.5), pt(3, 3), [
			filled(
				circles([
					[0, 0, 0.5],
					[1.5, 1.5, 0.5]
				])
			)
		]),
		formOnly("fivepointed stars", pt(0, 0), pt(3 * mm, 3 * mm), pt(3 * mm, 3 * mm), [
			filled(star([[18, 162, 306, 90, 234]], mm))
		]),
		formOnly("sixpointed stars", pt(0, 0), pt(3 * mm, 3 * mm), pt(3 * mm, 3 * mm), [
			filled(
				star(
					[
						[30, 150, 270],
						[-30, -270, -150]
					],
					mm
				)
			)
		]),
		formOnly("bricks", pt(-1, -1), pt(5 * mm, 5 * mm), pt(4 * mm, 4 * mm), [
			stroked(
				line([
					[pt(0, mm), pt(4 * mm, mm)],
					[pt(0, 3 * mm), pt(4 * mm, 3 * mm)],
					[pt(mm, 0), pt(mm, mm)],
					[pt(3 * mm, mm), pt(3 * mm, 3 * mm)],
					[pt(mm, 3 * mm), pt(mm, 4 * mm)]
				]),
				0.8
			)
		]),
		formOnly("checkerboard", pt(0, 0), pt(4 * mm, 4 * mm), pt(4 * mm, 4 * mm), [
			filled(
				rects([
					[0, 0, 2 * mm, 2 * mm],
					[2 * mm, 2 * mm, 2 * mm, 2 * mm]
				])
			)
		]),
		// (the first square has no color of its own: the initial color, black, as TikZ draws it; the line that sets it
		// is a comment in pgflibrarypatterns.code.tex)
		colored("checkerboard light gray", pt(0, 0), pt(4 * mm, 4 * mm), pt(4 * mm, 4 * mm), [
			filled(rects([[0, 0, 4.1 * mm, 4.1 * mm]])),
			filled(
				rects([
					[0, 0, 2 * mm, 2 * mm],
					[2 * mm, 2 * mm, 2 * mm, 2 * mm]
				]),
				shade(black, 20)
			)
		]),
		twoShades("horizontal lines light gray", shade(black, 10), shade(black, 15)),
		twoShades("horizontal lines gray", shade(black, 30), shade(black, 35)),
		twoShades("horizontal lines dark gray", shade(black, 90), shade(black, 85)),
		twoShades("horizontal lines light blue", shade(blue, 10), shade(blue, 15)),
		twoShades("horizontal lines dark blue", shade(blue, 90), shade(blue, 85)),
		dotsOn("crosshatch dots gray", shade(black, 20), shade(black, 10), shade(black, 70)),
		dotsOn("crosshatch dots light steel blue", steel, shade(darkSteel, 10), shade(darkSteel, 70))
	];
};

// (the patterns of the library patterns, made again when the millimeter of the table of the units changes)
var made: {mm: number; byName: Map<string, Pattern>} | undefined = undefined;

/** The pattern of the library patterns of the name, with the millimeter of the table of the units now. */
function libraryPattern(name: string): Pattern {
	var mm = TikzConstants.units.mm;
	if (made === undefined || made.mm !== mm) {
		var byName = new Map<string, Pattern>();
		patterns(mm).forEach(function (p) {
			byName.set(p.name, p.pattern);
		});
		made = {mm: mm, byName: byName};
	}
	return made.byName.get(name) as Pattern;
}

/**
 * A pattern of the library patterns.meta (pgflibrarypatterns.meta.code.tex 279-453): the keys of its defaults (TeX
 * code, as the library writes them: its parameters distance, angle, xshift and yshift, and its own); its bounding box
 * and its tile are the square of the side distance around the origin, and its tile is shifted by (xshift, yshift) and
 * turned by angle (the shift after the rotation on the points of the tile).
 */
function metaPattern(defaults: AST.KeyList, items: (use: PatternUse, d: number) => Drawable[]): PatternDeclaration {
	return {
		defaults: defaults,
		make: function (use) {
			var d = use.length("\\pgfkeysvalueof{/pgf/pattern keys/distance}");
			var shift = pt(
				use.length("\\pgfkeysvalueof{/pgf/pattern keys/xshift}"),
				use.length("\\pgfkeysvalueof{/pgf/pattern keys/yshift}")
			);
			return {
				colored: false,
				ll: pt(-d / 2, -d / 2),
				ur: pt(d / 2, d / 2),
				tile: pt(d, d),
				T: Geometry.compose(
					Geometry.shift(shift),
					Geometry.rotate(use.angle("\\pgfkeysvalueof{/pgf/pattern keys/angle}"))
				),
				items: items(use, d)
			};
		}
	};
}

/** The closed star of the points: radius r and r/2 by turns, from the angle 90, each a = 180/n further (Stars). */
function metaStar(n: number, r: number): PathData {
	var a = 180 / n;
	var out: Segment[] = [{op: "M", p: Geometry.polar(90, r)}];
	for (var i = 1; i <= n; i++) {
		out.push({op: "L", p: Geometry.polar(90 + 2 * i * a - a, r / 2)}, {op: "L", p: Geometry.polar(90 + 2 * i * a, r)});
	}
	out.push({op: "Z"});
	return out;
}

/** The patterns of the libraries, by their names. */
function libraryPatterns(): [string, PatternDeclaration][] {
	var old = patterns(TikzConstants.units.mm).map(function (p): [string, PatternDeclaration] {
		return [
			p.name,
			{
				defaults: undefined,
				make: function () {
					return libraryPattern(p.name);
				}
			}
		];
	});
	var lines = function (use: PatternUse, d: number, ends: Point[][]): Drawable[] {
		var lw = use.length("\\pgfkeysvalueof{/pgf/pattern keys/line width}");
		return [
			stroked(
				line(
					ends.map(function (e) {
						return e.map(function (q) {
							return Geometry.mul(d / 2, q);
						});
					})
				),
				lw
			)
		];
	};
	// (the defaults of each are a built-in style, Keys.embeddedStyles)
	var meta: [string, PatternDeclaration][] = [
		[
			"Lines",
			metaPattern(Code.keys("/pgf/patterns/Lines/defaults"), function (use, d) {
				return lines(use, d, [[pt(-1, 0), pt(1, 0)]]);
			})
		],
		[
			"Hatch",
			metaPattern(Code.keys("/pgf/patterns/Hatch/defaults"), function (use, d) {
				return lines(use, d, [
					[pt(-1, 0), pt(1, 0)],
					[pt(0, -1), pt(0, 1)]
				]);
			})
		],
		[
			"Dots",
			metaPattern(Code.keys("/pgf/patterns/Dots/defaults"), function (use) {
				return [filled(circles([[0, 0, use.length("\\pgfkeysvalueof{/pgf/pattern keys/radius}")]]))];
			})
		],
		[
			"Stars",
			metaPattern(Code.keys("/pgf/patterns/Stars/defaults"), function (use) {
				return [
					filled(
						metaStar(
							use.number("\\pgfkeysvalueof{/pgf/pattern keys/points}"),
							use.length("\\pgfkeysvalueof{/pgf/pattern keys/radius}")
						)
					)
				];
			})
		]
	];
	return old.concat(meta);
}

/** The patterns of the page (Π.patterns): Lookup(name) and Define(name, declaration). */
export class PatternRepository extends PageRepository<PatternDeclaration> {
	// (Lookup: a name that no pattern has is UnknownName, as \pgfsetfillpattern stops: Undefined pattern)
	readonly table: NameTable<PatternDeclaration>;

	constructor() {
		super(libraryPatterns());
		var self = this;
		this.table = new NameTable<PatternDeclaration>("pattern", {
			get: function (n) {
				return self.entry(n);
			}
		});
	}
}
