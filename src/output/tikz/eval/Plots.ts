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
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *    tex/generic/pgf/libraries/pgflibraryplothandlers.code.tex
 *    tex/generic/pgf/libraries/pgflibraryplotmarks.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the plot path operation, the samples of an expression, the
 *    keys of the plots, the plot marks of the plot handlers and of the library plotmarks, and the mark text, written
 *    over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The plots (section 25 of docs/tikz_language_specification.html, Plots): plot and --plot, their samples, their handlers and
// their marks.

import {constantSpan} from "../../../input/tikz/TexInput.js";
import {error, unknownKind} from "../../../core/tikz/TikzError.js";
import {NameTable} from "../../../core/tikz/NameTable.js";
import {AST} from "../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../input/tikz/TikzParser.js";
import {TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point, PathData, Segment, Transform} from "../../../util/tikz/Geometry.js";
import {Colors} from "../../../util/tikz/Colors.js";
import type {Color} from "../../../util/tikz/Colors.js";
import {plotPath, markedPoints} from "../../../util/tikz/PlotHandlers.js";
import {Piece, arcCurves, specialRect} from "../../../util/tikz/PathConstruction.js";
import type {PlotHandlerName} from "../../../util/tikz/PlotHandlers.js";
import {Env, Code} from "../Env.js";
import type {KeyArg} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import {Read, readAngle, readOperand, withReadValue} from "../Read.js";
import {augment} from "./Kinds.js";
import {numberValues} from "./Values.js";
import {Made, openRest, setPlotSample} from "../Macros.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {makeLastPosition, point} from "./Coordinates.js";
import {canvasScope, useOptions} from "./Scopes.js";
import {emit, flush, tangentLookup} from "./Paths.js";
import {keepObject, quickUse} from "./PathUses.js";
declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		namespace Path {
			interface Plot {
				evaluate(context: DrawingContext): void;
			}
		}
		// Points: the points of an item of plot coordinates
		interface PlotPoint {
			points(context: DrawingContext): Point[];
		}
		interface PlotPoints {
			points(context: DrawingContext): Point[];
		}
	}
}

/** The fields of the plots (section 25). */
interface PlotEnvFields {
	// the handler of the plots (sharp plot, smooth and the others: \tikz@plot@handler; a string because it is a name
	// that the keys set, not a value of the user)
	plotHandler: PlotHandlerName;
	// the tension of the smooth curves (\pgfsetplottension: the factor is 0.2775 of it)
	plotTension: number;
	// the samples: their number, the domain (the value of the key, <domain-value>), and the list of the values (the value
	// of samples at, <number-list>: \tikz@plot@samplesat), undefined when samples and domain make it (SamplesAt); the
	// variable of an expression (the name of the macro)
	plotSamples: number;
	plotDomain: KeyArg<AST.DomainValue>;
	plotSamplesAt: KeyArg<AST.Items<AST.ForeachItemType>> | undefined;
	// (a string because the value of <macro-name> is the name of a macro itself, which is not expanded)
	plotVariable: string;
	// the mark (the value of the key, <table-name>; "" and none: no mark), its size, its repeat and phase, and its
	// indices (the value of the key, <number-list>; undefined: every repeat-th)
	plotMark: KeyArg<AST.Text>;
	markSize: number;
	markRepeat: number;
	markPhase: number;
	markIndices: KeyArg<AST.Items<AST.ForeachItemType>> | undefined;
	// bar width, bar shift, bar interval width and bar interval shift (/pgf/…)
	barWidth: KeyArg<AST.Expr>;
	barShift: KeyArg<AST.Expr>;
	barIntervalWidth: KeyArg<AST.Expr>;
	barIntervalShift: KeyArg<AST.Expr>;
	// the keys of the library plotmarks: the AST of the mark color (<mark-color>: the default color is white, none no
	// color), the Tokens of the mark text, the key list of its style, and whether it is a node (pgflibraryplotmarks.code.tex
	// 249-286)
	markColor: KeyArg<AST.Text<"none"> | AST.ColorExpr | AST.DefaultColor>;
	textMark: KeyArg<AST.Tokens>;
	textMarkStyle: KeyArg<AST.KeyList>;
	textMarkAsNode: boolean;
	// the sides of the box of \pgftext that its keys choose ("center", or the anchor: \pgf@text@hshift and vshift; a
	// string because it is a word that the keys without a value set, not a value of the user)
	pgfTextH: "west" | "east" | "center";
	// (a string because it is a word that the keys without a value set: as pgfTextH)
	pgfTextV: "north" | "south" | "base" | "center";
}

declare module "../Env.js" {
	interface Env extends PlotEnvFields {}
}

Env.initializers.push(function (env) {
	var plot: PlotEnvFields = {
		plotHandler: "lineto",
		plotTension: 0.2775 * 0.5,
		plotSamples: 25,
		plotDomain: Code.read(TikzParser.domainValue, constantSpan("-5:5")),
		plotSamplesAt: undefined,
		plotVariable: "\\x",
		plotMark: AST.Text.constant(""),
		markSize: 2,
		markRepeat: 1,
		markPhase: 1,
		markIndices: undefined,
		barWidth: Code.xFull("10pt"),
		barShift: Code.xFull("0pt"),
		barIntervalWidth: Code.xFull("1"),
		barIntervalShift: Code.xFull("0.5"),
		markColor: new AST.DefaultColor(),
		textMark: Code.tokens("p"),
		textMarkStyle: Code.keys(""),
		textMarkAsNode: false,
		pgfTextH: "center",
		pgfTextV: "center"
	};
	Object.assign(env, plot);
});

// ======== 25. plots

augment(AST.Path.Plot, {
	/**
	 * Plot (\tikz@@plot and \tikz@@@plot, tikz.code.tex 3336-3436): the pending move is put out; in a group, every plot
	 * and the options of the plot (their transformations apply to the points; the options that the path uses are
	 * not used), then the points of the data, the path of the handler (the first point a line-to with --plot), and
	 * the marks, drawn with the path; after the group, the last point of the plot is the current point.
	 */
	/** @spec Path⟦AST.Path.Plot(start, opts, data)⟧ */
	evaluate: function (context) {
		/** @branch Path⟦AST.Path.Plot(start, opts, data)⟧[run] */
		var self = this;
		var path = context.pathEnv;
		flush(context, undefined);
		var last: Point = {x: 0, y: 0};
		context.groupWithOptionList(function () {
			var env = context.env;
			Keys.styledOptions(context, [Keys.styleTry("every plot")], self.opts);
			var ps = plotPoints(context, self.data);
			plotPath(env.plotHandler, ps, self.start === "--", {
				tension: env.plotTension,
				barWidth: Read.length(context, env.barWidth),
				barShift: Read.length(context, env.barShift),
				intervalWidth: Read.number(context, env.barIntervalWidth),
				intervalShift: Read.number(context, env.barIntervalShift),
				specialRect: specialRect(env.T, env.rc)
			}).forEach(function (x) {
				emit(context, x);
			});
			if (ps.length > 0) {
				/** @branch Path⟦AST.Path.Plot(start, opts, data)⟧[if ps ≠ []] */
				last = ps[ps.length - 1];
			}
			if (markName(context, env.plotMark) !== "") {
				/** @branch Path⟦AST.Path.Plot(start, opts, data)⟧[if MarkName(Λ.plotMark) ≠ ""] */
				keepMarks(context, ps);
			}
		});
		makeLastPosition(context, last);
		path.tangent = tangentLookup(context);
	}
});

augment(AST.PlotPoint, {
	/** @spec Points⟦AST.PlotPoint(c)⟧ */
	points: function (context) {
		/** @branch Points⟦AST.PlotPoint(c)⟧[run] */
		return [point(context, this.c)];
	}
});

augment(AST.PlotPoints, {
	// (a macro in the points: the points of its value, read where it is used)
	/** @spec Points⟦AST.PlotPoints(u)⟧ */
	points: function (context) {
		/** @branch Points⟦AST.PlotPoints(u)⟧[run] */
		return withReadValue(context, this.u, (v) => coordinatePoints(context, v.points));
	}
});

/**
 * CoordinatePoints(cs): the points of plot coordinates {…}, each item its points (Points: a macro there is the points
 * of its value), and the points after one whose reading stopped at an open call, read where it is used
 * (OpenRest(<plot-points>)), to the end of the braces or of the value (EndReading).
 */
/** @spec CoordinatePoints */
function coordinatePoints(context: DrawingContext, cs: List<AST.PlotPointType>): Point[] {
	/** @branch CoordinatePoints[run] */
	const ps = cs.toArray().flatMap((c) => c.points(context));
	openRest(context, TikzParser.plotPoints, (more) => {
		ps.push(...coordinatePoints(context, more.points));
	});
	context.endReading();
	return ps;
}

/**
 * PlotPoints(data): the points of the data of a plot (before Λ.T): the coordinates, or the expression read for each
 * value of the samples, with the variable of the plot set to it (\pgfplotfunction, pgfmoduleplot.code.tex: a
 * \foreach over the samples). gnuplot and the files are not in TikZJax.
 */
/** @spec PlotPoints */
function plotPoints(context: DrawingContext, data: AST.PlotDataType): Point[] {
	/** @branch PlotPoints[run] */
	switch (data.kind) {
		case "coordinates":
			/** @branch PlotPoints[case data: AST.PlotData.Coordinates] */
			return coordinatePoints(context, data.points);
		case "external":
			/** @branch PlotPoints[case data: AST.PlotData.External] */
			throw error("plot " + data.source + " needs gnuplot or a file, which TikZJax does not have");
		case "expression":
			/** @branch PlotPoints[case data: AST.PlotData.Expression] */
			var env = context.env;
			var at = env.plotSamplesAt;
			// (the list is read where it is used, expanded: \edef\tikz@plot@data{… {\tikz@plot@samplesat}}, tikz.code.tex 3398)
			// (the samples that TikZJax computes are numbers, the meanings of their texts as \foreach makes them, ValueText)
			var xs: ({kind: "number"; v: number} | {kind: "text"; t: UserText})[] =
				at === undefined
					? /** @branch PlotPoints[if Λ.plotSamplesAt = ⊥] */ samplesAt(context).map(function (x) {
							return {kind: "number" as const, v: x};
						})
					: /** @branch PlotPoints[else of if Λ.plotSamplesAt = ⊥] */ numberValues(context, at).map(function (t) {
							return {kind: "text" as const, t: t};
						});
			// (the variable is the name written, \expandafter\noexpand\tikz@plot@var, tikz.code.tex 3398)
			var variable = TikzUtil.trim(env.plotVariable);
			var e = data;
			return xs.map(function (m) {
				return context.group(function () {
					// (\pgfplotfunction: \foreach of the variable over the samples, pgfmoduleplot.code.tex 550-559)
					setPlotSample(context, variable, m);
					return point(context, e.point);
				});
			});
		default:
			throw unknownKind(data);
	}
}

/**
 * KeepMarks(ps): the marks of the points of a plot, drawn with the path after it (\tikz@@@plot: the box of the marks
 * is put out with the nodes of the path, in its drawing attributes). Each mark is in a scope with every mark, whose
 * transformations are collected and apply after the point (\pgfplothandlermark{\tikz@transform\pgfuseplotmark…}).
 */
/** @spec KeepMarks */
function keepMarks(context: DrawingContext, ps: Point[]): void {
	/** @branch KeepMarks[run] */
	var env = context.env;
	// (the box of the marks is made in the plot, as the path is read, out of the path (\tikz@plot@mark into
	// \tikz@figbox, in \pgfinterruptpath: tikz.code.tex 3409-3414): its keys, the register \pgflinewidth and the counting
	// in the size of the picture are those of the plot, and the drawing state that it does not write is that of the
	// path where the box is put out: StartBox, KeepObject. TikZ is still reading the path there, so insert path in the
	// options of the marks reads into their interrupted path, which is not used: it counts in the size only)
	var T = env.T;
	var list = env.markIndices;
	var ns =
		list === undefined
			? /** @branch KeepMarks[if Λ.markIndices = ⊥] */ []
			: // (\edef … \foreach \pgf@temp in{#2}: the list expanded where the marks are drawn, pgflibraryplothandlers.code.tex
				// 1039)
				/** @branch KeepMarks[else of if Λ.markIndices = ⊥] */ numberValues(context, list).map(function (t) {
					return Read.number(context, Read.textExpr(context, t));
				});
	var indices =
		ns.length === 0 ? /** @branch KeepMarks[if ns = []] */ undefined : /** @branch KeepMarks[else of if ns = []] */ ns;
	var marked = markedPoints(ps.length, env.markRepeat, env.markPhase, indices);
	const {group} = context.childSequence(function () {
		context.group(function () {
			context.env.startBox();
			context.newpath(function () {
				context.pathEnv.read = true;
				marked.forEach(function (i) {
					markAt(context, Geometry.compose(T, Geometry.shift(ps[i - 1])));
				});
			});
		});
	});
	keepObject(context, group, env.behindPath);
}

/**
 * MarkAt(T): a mark of the plot at T, in its scope, which starts with no drawing code of options and uses those of
 * every mark (\let\tikz@options=\pgfutil@empty, \tikzset{every mark}, \tikz@options, tikz.code.tex 3415-3418).
 */
/** @spec MarkAt */
function markAt(context: DrawingContext, T: Transform): void {
	/** @branch MarkAt[run] */
	context.groupWithOptionList(function () {
		var e = context.env;
		e.transforms = [];
		Keys.styledOptions(context, [Keys.styleTry("every mark")]);
		useOptions(context, []);
		var collected = e.transforms;
		e.transforms = undefined;
		e.T = T;
		collected.forEach(function (f) {
			f();
		});
		canvasScope(context, function () {
			plotMark(context, e.plotMark, e.markSize);
		});
	});
}

/**
 * A use of a path of a mark: filled, stroked, or filled with the mark color (\pgf@set@mark@color: white without it,
 * nothing with none).
 */
interface MarkUse {
	path: PathData;
	use: "fill" | "stroke" | "fillstroke" | "markcolor";
}

/** The path of the points p, q, … : lines, from a move to the first. */
function lines(...ps: Point[]): PathData {
	return ps.map(function (p, i): Segment {
		return i === 0 ? {op: "M", p: p} : {op: "L", p: p};
	});
}
/** The lower or the upper half of the circle of radius s, from its left or right end (\pgfpatharc). */
function halfCircle(s: number, from: number): PathData {
	var start: Segment[] = [{op: "M", p: Geometry.polar(from, s)}];
	return start.concat(arcCurves({x: 0, y: 0}, {x: s, y: 0}, {x: 0, y: s}, from, from + 180));
}
/** The circle of radius s (\pgfpathcircle). */
function circle(s: number): PathData {
	return Piece.segments(Piece.ellipse({x: 0, y: 0}, {x: s, y: 0}, {x: 0, y: s}));
}
/** The path closed. */
function closed(p: PathData): PathData {
	return p.concat([{op: "Z"}]);
}
/** The path of a filled half and the outline of a mark whose other half has the mark color. */
function halves(s: number, filled: PathData, other: PathData, outline: PathData): MarkUse[] {
	return [use(filled, "fill"), use(other, "markcolor"), use(outline, "stroke")];
}
/** A use of a path. */
function use(path: PathData, how: MarkUse["use"]): MarkUse {
	return {path: path, use: how};
}

/**
 * The plot marks (\pgfdeclareplotmark): * + and x of the plot handlers, and those of the library plotmarks
 * (pgflibraryplotmarks.code.tex), each the uses of its paths at the origin for the size s. The marks of the library are
 * always there, as the other features of the libraries (section 38, issue-libraries). Each draws the mark of the size s
 * at the origin (MarkPaths); ball and text are marks too (below).
 */
var plotMarkRows = new Map<string, (context: DrawingContext, s: number) => void>();
const plotMarks = new NameTable("plot mark", plotMarkRows);
function mark(names: string[], uses: (s: number, special: boolean) => MarkUse[]): void {
	// (special: SpecialRect where the mark is drawn, for its rectangles, \pgfpathrectangle)
	names.forEach(function (n) {
		plotMarkRows.set(n, function (context, s) {
			markPaths(context, uses(s, specialRect(context.env.T, context.env.rc)));
		});
	});
}
mark(["*"], function (s) {
	return [use(circle(s), "fillstroke")];
});
mark(["+"], function (s) {
	return [use(lines({x: -s, y: 0}, {x: s, y: 0}).concat(lines({x: 0, y: s}, {x: 0, y: -s})), "stroke")];
});
mark(["x"], function (s) {
	var k = 0.70710678 * s;
	return [use(lines({x: -k, y: -k}, {x: k, y: k}).concat(lines({x: -k, y: k}, {x: k, y: -k})), "stroke")];
});
mark(["o"], function (s) {
	return [use(circle(s), "stroke")];
});
[
	["Mercedes star", [90, -30, -150]],
	["Mercedes star flipped", [-90, 30, 150]]
].forEach(function (m) {
	mark([m[0] as string], function (s) {
		return [
			use(
				(m[1] as number[]).flatMap(function (a) {
					return lines(Geometry.polar(a, s), {x: 0, y: 0});
				}),
				"stroke"
			)
		];
	});
});
mark(["asterisk"], function (s) {
	return [
		use(
			lines({x: 0, y: -s}, {x: 0, y: s}).concat(
				lines(Geometry.polar(30, s), Geometry.polar(210, s)),
				lines(Geometry.polar(-30, s), Geometry.polar(-210, s))
			),
			"stroke"
		)
	];
});
mark(["star"], function (s) {
	return [
		use(
			[90, 18, -54, 234, 162].flatMap(function (a) {
				return lines({x: 0, y: 0}, a === 90 ? {x: 0, y: s} : Geometry.polar(a, s));
			}),
			"stroke"
		)
	];
});
mark(["10-pointed star"], function (s) {
	return [
		use(
			lines({x: 0, y: -s}, {x: 0, y: s}).concat(
				...[18, -54, 234, 162].map(function (a) {
					return lines(Geometry.polar(a, -s), Geometry.polar(a, s));
				})
			),
			"stroke"
		)
	];
});
["oplus", "oplus*", "otimes", "otimes*"].forEach(function (n) {
	mark([n], function (s) {
		var k = 0.70710678 * s;
		var cross = n.startsWith("otimes")
			? lines({x: -k, y: -k}, {x: k, y: k}).concat(lines({x: -k, y: k}, {x: k, y: -k}))
			: lines({x: -s, y: 0}, {x: s, y: 0}).concat(lines({x: 0, y: s}, {x: 0, y: -s}));
		return [use(circle(s).concat(cross), n.endsWith("*") ? "fillstroke" : "stroke")];
	});
});
mark(["|"], function (s) {
	return [use(lines({x: 0, y: s}, {x: 0, y: -s}), "stroke")];
});
mark(["-"], function (s) {
	return [use(lines({x: s, y: 0}, {x: -s, y: 0}), "stroke")];
});
["square", "square*"].forEach(function (n) {
	// (\pgfpathrectangle, pgflibraryplotmarks.code.tex: the order of its corners shows in a dash pattern)
	mark([n], function (s, special) {
		return [
			use(
				Piece.segments(Piece.rectangle({x: -s, y: -s}, {x: s, y: s}, special)),
				n.endsWith("*") ? "fillstroke" : "stroke"
			)
		];
	});
});
[
	["triangle", [{x: 0, y: 1}, Geometry.dir(-30), Geometry.dir(-150)]],
	[
		"diamond",
		[
			{x: 0, y: 1},
			{x: 0.75, y: 0},
			{x: 0, y: -1},
			{x: -0.75, y: 0}
		]
	],
	["pentagon", [{x: 0, y: 1}, Geometry.dir(18), Geometry.dir(-54), Geometry.dir(234), Geometry.dir(162)]]
].forEach(function (shape) {
	var name = shape[0] as string,
		unit = shape[1] as Point[];
	[name, name + "*"].forEach(function (n) {
		mark([n], function (s) {
			return [
				use(
					closed(
						lines(
							...unit.map(function (p) {
								return Geometry.mul(s, p);
							})
						)
					),
					n.endsWith("*") ? "fillstroke" : "stroke"
				)
			];
		});
	});
});
mark(["halfcircle"], function (s) {
	return [use(halfCircle(s, 180), "markcolor"), use(lines({x: -s, y: 0}, {x: s, y: 0}).concat(circle(s)), "stroke")];
});
mark(["halfcircle*"], function (s) {
	return halves(s, closed(halfCircle(s, 0)), halfCircle(s, 180), circle(s));
});
mark(["halfdiamond*"], function (s) {
	var l = 0.75 * s;
	return halves(
		s,
		lines({x: -l, y: 0}, {x: 0, y: -s}, {x: l, y: 0}),
		lines({x: l, y: 0}, {x: 0, y: s}, {x: -l, y: 0}),
		closed(lines({x: l, y: 0}, {x: 0, y: s}, {x: -l, y: 0}, {x: 0, y: -s}))
	);
});
[
	[
		"halfsquare*",
		[
			[-1, 0],
			[0, -1],
			[1, 0]
		],
		[
			[1, 0],
			[0, 1],
			[-1, 0]
		]
	],
	[
		"halfsquare right*",
		[
			[0, -1],
			[1, 0],
			[0, 1]
		],
		[
			[0, -1],
			[-1, 0],
			[0, 1]
		]
	],
	[
		"halfsquare left*",
		[
			[0, -1],
			[-1, 0],
			[0, 1]
		],
		[
			[0, -1],
			[1, 0],
			[0, 1]
		]
	]
].forEach(function (m) {
	var at = function (s: number, ps: number[][]): Point[] {
		return ps.map(function (p) {
			return {x: p[0] * s, y: p[1] * s};
		});
	};
	mark([m[0] as string], function (s) {
		return halves(
			s,
			lines(...at(s, m[1] as number[][])),
			lines(...at(s, m[2] as number[][])),
			closed(lines({x: s, y: 0}, {x: 0, y: s}, {x: -s, y: 0}, {x: 0, y: -s}))
		);
	});
});
mark(["heart"], function (s) {
	var q = function (x: number, y: number): Point {
		return {x: x * s, y: y * s};
	};
	var c = function (a: Point, b: Point, p: Point): Segment {
		return {op: "C", c1: a, c2: b, p: p};
	};
	return [
		use(
			[
				{op: "M", p: q(0, -1.75)},
				c(q(0, -1.75), q(0, -1.66), q(-0.5, -1.165)),
				c(q(-0.5, -1.165), q(-1, -0.75), q(-1, 0)),
				c(q(-1, 0), q(-1, 0.5825), q(-0.5825, 0.5825)),
				c(q(-0.5825, 0.5825), q(0, 0.5825), q(0, 0)),
				c(q(0, 0), q(0, 0.5825), q(0.5825, 0.5825)),
				c(q(0.5825, 0.5825), q(1, 0.5825), q(1, 0)),
				c(q(1, 0), q(1, -0.75), q(0.5, -1.165)),
				c(q(0.5, -1.165), q(0, -1.66), q(0, -1.75)),
				{op: "Z"}
			],
			"fillstroke"
		)
	];
});

// (ball: a shading of the ball, \shade (0pt,0pt) circle (\pgfplotmarksize), tikz.code.tex 3440-3444; text: the text
// mark of the library plotmarks)
plotMarkRows.set("ball", function (context, s) {
	// (⟪\shade[shading=ball] (0pt,0pt) circle (⟨s⟩pt);⟫, made directly: \shade is \path[shade])
	var circle = new AST.Path.Circle(
		"circle",
		new AST.Path.CircleSize(new AST.AndPair(AST.numberExpr(s, "pt"), Option.empty))
	);
	context.statements(
		List.fromArray<AST.StmtType>([
			new AST.PathStmt(
				"\\shade",
				List.fromArray<AST.PathElemType>([
					new AST.Path.Options(new AST.Options(Code.keys("shade"))),
					new AST.Path.Options(new AST.Options(Code.keys("shading=ball"))),
					new AST.Path.Move(AST.pointCoord({x: 0, y: 0})),
					circle
				]),
				new AST.ParsedPart(Option.empty)
			)
		])
	);
});
plotMarkRows.set("text", function (context) {
	textMark(context);
});

/**
 * MarkName(w): the name of the value of the key mark (w, <table-name>), read where the marks are drawn (Name: a macro
 * read again, the spaces as TeX reads them); none and nothing are no mark, "" (tikz.code.tex 1268-1274; a macro whose
 * value is none is no mark too, as \pgfuseplotmark of none draws nothing).
 */
function markName(context: DrawingContext, w: KeyArg<AST.Text>): string {
	var name = Read.name(context, w);
	return name === "none" ? "" : name;
}

/**
 * PlotMark(w, s): the plot mark of the name that the key mark keeps as its AST (w, read here by Name) and of the
 * size s at the origin (\pgfuseplotmark), looked up in the table of the plot marks. Another name is UnknownName, as
 * the other names looked up in a table: TikZ draws nothing, as its mark is \relax (section 38, issue-unknown-names).
 */
/** @spec PlotMark */
function plotMark(context: DrawingContext, w: KeyArg<AST.Text>, s: number): void {
	/** @branch PlotMark[run] */
	var name = markName(context, w);
	if (name === "") {
		/** @branch PlotMark[if n = ""] */
		return;
	}
	plotMarks.get(name)(context, s);
}

/** MarkPaths(m): the uses of the paths m of a plot mark of the table (\pgfusepathq…). */
/** @spec MarkPaths */
function markPaths(context: DrawingContext, m: MarkUse[]): void {
	/** @branch MarkPaths[run] */
	var env = context.env;
	m.forEach(function (u) {
		switch (u.use) {
			case "fill":
				/** @branch MarkPaths[case use: fill] */
				quickUse(context, u.path, true, false);
				break;
			case "stroke":
				/** @branch MarkPaths[case use: stroke] */
				quickUse(context, u.path, false, true);
				break;
			case "fillstroke":
				/** @branch MarkPaths[case use: fillstroke] */
				quickUse(context, u.path, true, true);
				break;
			case "markcolor":
				// (\pgf@set@mark@color, pgflibraryplotmarks.code.tex 278-286)
				/** @branch MarkPaths[case use: markcolor] */
				var c = markFill(context, env.markColor);
				if (c !== undefined) {
					/** @branch MarkPaths[if c ≠ ⊥] */
					context.group(function () {
						context.env.setGraphic({fillc: c as Color});
						quickUse(context, u.path, true, false);
					});
				}
		}
	});
}

/**
 * MarkFill(x): the fill of the value x of mark color (<mark-color>): none does not fill, and the default color is
 * white. The value is read here (a written value too: section 20).
 */
/** @spec MarkFill */
function markFill(
	context: DrawingContext,
	x: KeyArg<AST.Text<"none"> | AST.ColorExpr | AST.DefaultColor>
): Color | undefined {
	/** @branch MarkFill[run] */
	return withReadValue(context, x, (v) =>
		v.kind === "text"
			? /** @branch MarkFill[if x = AST.Text("none")] */ undefined
			: /** @branch MarkFill[else of if x = AST.Text("none")] */ (v.color(context) ?? Colors.gray(1))
	);
}

/**
 * TextMark(): the mark text (pgflibraryplotmarks.code.tex 249-268): a node of the text mark with the text mark style,
 * or its \pgftext, whose keys of /pgf/text/ (the text mark style) choose the side of the box and transform it
 * (pgfcorescopes.code.tex 112-148): a box of the text without its inner sep, at the anchor of the side, in the
 * transformations (transform shape: the box of \pgftext is synced with them, \pgfqboxsynced).
 */
/** @spec TextMark */
function textMark(context: DrawingContext): void {
	/** @branch TextMark[run] */
	var env = context.env;
	if (env.textMarkAsNode) {
		/** @branch TextMark[if Λ.textMarkAsNode] */
		// (the style is read before the text, so that the name of a macro of the style is not in use while the text is
		// read; the node runs its keys in the scope of its own macros: ReadOperand, section 20)
		var style = Keys.kept("text mark style", readOperand(context, env.textMarkStyle));
		withReadValue(context, env.textMark, (t) => context.statements(nodeStatement(style, t)));
		return;
	}
	context.group(function () {
		var e = context.env;
		e.pgfTextH = "center";
		e.pgfTextV = "center";
		withReadValue(context, env.textMarkStyle, (style) => Keys.keys(context, style, "/pgf/text/"));
		var h = e.pgfTextH,
			v = e.pgfTextV;
		// (the anchor of the side: the vertical side and the horizontal side, or the one that is not center; the name
		// made of its parts, ⟪⟨v⟩ ⟨h⟩⟫)
		var anchor = v === "center" ? Made.name(h) : h === "center" ? Made.name(v) : Made.name(v, " ", h);
		var keys = AST.keyList(
			...Code.keys("inner sep=0pt, outer sep=0pt, transform shape").items.toArray(),
			Keys.madeItem("anchor", anchor)
		);
		withReadValue(context, env.textMark, (t) => context.statements(nodeStatement(keys, t)));
	});
}

/** ⟪\node[⟨keys⟩] {⟨t⟩};⟫: the statement of a node with the options keys and the text t, an AST made directly. */
function nodeStatement(keys: AST.KeyList, t: AST.Tokens): List<AST.StmtType> {
	var spec = new AST.NodeSpec(List.fromArray<AST.NodeItemType>([new AST.Options(keys)]), new AST.ParsedPart(t));
	return List.fromArray<AST.StmtType>([
		new AST.PathStmt(
			"\\node",
			List.fromArray<AST.PathElemType>([new AST.Path.Node(spec)]),
			new AST.ParsedPart(Option.empty)
		)
	]);
}

// (the keys of \pgftext: pgfcorescopes.code.tex 139-148; the sides are those of the anchors of the box)
(
	[
		["left", "west"],
		["right", "east"],
		["center", "center"]
	] as const
).forEach(function (k) {
	Keys.define(`/pgf/text/${k[0]}`, function (c) {
		c.env.pgfTextH = k[1];
	});
});
(
	[
		["top", "north"],
		["bottom", "south"],
		["base", "base"]
	] as const
).forEach(function (k) {
	Keys.define(`/pgf/text/${k[0]}`, function (c) {
		c.env.pgfTextV = k[1];
	});
});
/** @spec Key /pgf/text/x */
Keys.define("/pgf/text/x", function (c, v) {
	/** @branch Key /pgf/text/x[run] */
	c.env.T = Geometry.compose(c.env.T, Geometry.shift({x: Read.length(c, v), y: 0}));
});
/** @spec Key /pgf/text/y */
Keys.define("/pgf/text/y", function (c, v) {
	/** @branch Key /pgf/text/y[run] */
	c.env.T = Geometry.compose(c.env.T, Geometry.shift({x: 0, y: Read.length(c, v)}));
});
/** @spec Key /pgf/text/rotate */
Keys.define("/pgf/text/rotate", function (c, v) {
	/** @branch Key /pgf/text/rotate[run] */
	c.env.T = Geometry.compose(c.env.T, Geometry.rotate(readAngle(c, v)));
});

/**
 * SamplesAt(): the samples of the domain and of their number: the domain cut into Λ.plotSamples − 1 equal parts, its
 * ends included. Each sample is weighed between the ends, a·(1 − t) + b·t, so that the first is a and the last is b
 * themselves and no step is summed (TikZ sums a step cut down to five decimals in a \foreach, so that its samples are
 * a little off and its last one may fall short of b: \tikz@plot@samples@recalc, tikz.code.tex 1297-1320; section 38,
 * issue-plot-samples).
 */
/** @spec SamplesAt */
function samplesAt(context: DrawingContext): number[] {
	/** @branch SamplesAt[run] */
	var env = context.env;
	var r = domainOf(context, env.plotDomain);
	var parts = env.plotSamples - 1;
	var out: number[] = [];
	for (var i = 0; i <= parts; i++) {
		var t = i / parts;
		out.push(r.a * (1 - t) + r.b * t);
	}
	return out;
}

/**
 * DomainOf(r): the start and the end of the value of domain (<domain-value>), read here: a written value is read
 * again (ReadAt, section 20).
 */
/** @spec DomainOf */
function domainOf(context: DrawingContext, r: KeyArg<AST.DomainValue>): {a: number; b: number} {
	/** @branch DomainOf[run] */
	return withReadValue(context, r, (d) => ({a: Read.number(context, d.a), b: Read.number(context, d.b)}));
}

// (the keys of the plots: tikz.code.tex 1225-1290)
var handlers = {
	"sharp plot": "lineto",
	"sharp cycle": "polygon",
	"smooth": "curveto",
	"smooth cycle": "closedcurve",
	"xcomb": "xcomb",
	"ycomb": "ycomb",
	"polar comb": "polarcomb",
	"ybar": "ybar",
	"xbar": "xbar",
	"ybar interval": "ybarinterval",
	"xbar interval": "xbarinterval",
	"const plot": "const",
	"const plot mark left": "const",
	"const plot mark right": "constright",
	"const plot mark mid": "constmid",
	"jump mark left": "jumpleft",
	"jump mark right": "jumpright",
	"jump mark mid": "jumpmid",
	"only marks": "discard"
} satisfies Record<string, PlotHandlerName>;
TikzUtil.keysOf(handlers).forEach(function (n) {
	Keys.define(`/tikz/${n}`, function (c) {
		c.env.plotHandler = handlers[n];
	});
});
Keys.define("/tikz/tension", function (c, v) {
	c.env.plotTension = 0.2775 * Read.number(c, v);
});
// (the domain kept as written and read where the samples are made, DomainOf: section 38, issue-kept-value-timing; both
// keys overrule samples at, so that the samples are made from the domain and their number again, SamplesAt:
// \tikz@plot@samples@recalc, tikz.code.tex 1225, 1260)
Keys.define("/tikz/domain", function (c, v) {
	c.env.plotDomain = v;
	c.env.plotSamplesAt = undefined;
});
Keys.define("/tikz/samples", function (c, v) {
	c.env.plotSamples = Math.max(2, Read.number(c, v));
	c.env.plotSamplesAt = undefined;
});
// (\def\tikz@plot@samplesat{#1}, \def\tikz@plot@var{#1}, tikz.code.tex 1261, 1264: read where the plot is made)
Keys.define("/tikz/samples at", function (c, v) {
	c.env.plotSamplesAt = v;
});
Keys.define("/tikz/variable", function (c, v) {
	c.env.plotVariable = withReadValue(c, v, (x) => x.text);
});
// (range, xrange, yrange and parametric are given to gnuplot only: tikz.code.tex 1226-1230, 1262, 3370-3390; the
// boolean of parametric is read as that of every key of a boolean: section 38, issue-boolean-value)
(["range", "yrange", "xrange"] as const).forEach(function (n) {
	Keys.define(`/tikz/${n}`, function () {
		/* gnuplot only */
	});
});
Keys.define("/tikz/parametric", function (c, v) {
	Read.bool(c, v);
});
// (\def\tikz@plot@mark{#1}, tikz.code.tex 1268-1274: read where the marks are drawn, markName)
Keys.define("/tikz/mark", function (c, v) {
	c.env.plotMark = v;
});
Keys.define("/tikz/mark size", function (c, v) {
	c.env.markSize = Read.length(c, v);
});
Keys.define("/tikz/mark repeat", function (c, v) {
	c.env.markRepeat = Read.number(c, v);
});
Keys.define("/tikz/mark phase", function (c, v) {
	c.env.markPhase = Read.number(c, v);
});
// (an empty list is no list, KeepMarks: every repeat-th point has a mark, \ifx\tikz@mark@list\pgfutil@empty,
// tikz.code.tex 3420)
Keys.define("/tikz/mark indices", function (c, v) {
	c.env.markIndices = v;
});
Keys.define("/pgf/bar width", function (c, v) {
	c.env.barWidth = v;
});
Keys.define("/pgf/bar shift", function (c, v) {
	c.env.barShift = v;
});
Keys.define("/pgf/bar interval width", function (c, v) {
	c.env.barIntervalWidth = v;
});
Keys.define("/pgf/bar interval shift", function (c, v) {
	c.env.barIntervalShift = v;
});
// (the keys of the library plotmarks, pgflibraryplotmarks.code.tex 249-286)
// (\def\pgf@mark@color{#1}, .initial: the values as written, read where a mark is drawn)
Keys.define("/pgf/mark color", function (c, v) {
	c.env.markColor = v;
});
Keys.define("/pgf/text mark", function (c, v) {
	c.env.textMark = v;
});
Keys.define("/pgf/text mark style", function (c, v) {
	c.env.textMarkStyle = v;
});
Keys.define("/pgf/text mark as node", function (c, v) {
	c.env.textMarkAsNode = Read.bool(c, v);
});
