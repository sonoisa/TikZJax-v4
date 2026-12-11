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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/datavisualization/tikzlibrarydatavisualization.code.tex
 *    tex/generic/pgf/modules/pgfmoduledatavisualization.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the data visualizations (the data read once into points, the
 *    axes scaled to the range of their attribute, the lines of the visualizers, then the ticks and the axes of
 *    scientific axes), written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library datavisualization of the evaluation (Part II of docs/tikz_language_specification.html, section 36):
// \datavisualization and its keys. A library of eval/lib/, the last layer of the evaluation.

import {NameTable} from "../../../../core/tikz/NameTable.js";
import {aboutStep, linearSteps, rangeOf, scaleTo} from "../../../../util/tikz/DataScaling.js";
import type {Range} from "../../../../util/tikz/DataScaling.js";
import {List} from "../../../../fp/List.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser, textRule} from "../../../../input/tikz/TikzParser.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point} from "../../../../util/tikz/Geometry.js";
import {Code, defineKeyFamily, none} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Read, withReadValue} from "../../Read.js";
import {Made, readKeyValue} from "../../Macros.js";
import {augment, inPicture} from "../Kinds.js";
import {scopeEnv} from "../Scopes.js";
import {anchorToward, opposite, optionsItem} from "../Nodes.js";
import type {CompassName} from "../../../../util/tikz/ShapeKeyDeclarations.js";
import {pathOf} from "./MadePath.js";

// ---- the state of the library (section 19)

/**
 * An axis of a data visualization (section 36, DataVisualization): its name, the attribute of the data points that it
 * shows, the length that its scaling maps the range to (min at 0 and max at the length), its unit vector, and how its
 * ticks are placed (linear steps: about n steps, a step, or none).
 */
type DvAxis = {
	readonly name: string;
	readonly attribute: string;
	readonly length: KeyArg<AST.Expr>;
	readonly unit: Point;
	readonly ticks: DvTicks;
};

/** The placement of the ticks of an axis: about n steps (the standard about strategy), a step, or none. */
type DvTicks = {kind: "about"; n: number} | {kind: "step"; step: number} | {kind: "none"};

// the values of the keys of \datavisualization (the keys under /tikz/data visualization/, which DataVisualization reads
// in its group; tikzlibrarydatavisualization.code.tex 140-158): the axes made so far, the axis whose options are used
// now, the visualizers in the order made, the set that the data points read now belong to, the attributes of the data
// point being read, and the axis system that draws the axes
const DV_KEYS = {
	dvAxes: none<readonly DvAxis[]>(),
	dvAxis: none<string>(),
	dvVisualizers: none<readonly string[]>(),
	dvSet: none<string>(),
	dvPoint: none<ReadonlyMap<string, AST.SourceSpan>>(),
	dvSystem: none<"scientific axes">()
};
type DvKeys = typeof DV_KEYS;

declare module "../../Env.js" {
	interface KeyFamilies {
		dv: DvKeys;
	}
	interface Env extends DvKeys {}
}

defineKeyFamily("dv", DV_KEYS);

declare module "../../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface DataVisualization {
			evaluate(context: DrawingContext): void;
		}
		// CollectData(b): a block of \datavisualization, read where it is written (section 36, DataVisualization)
		interface DvOptions {
			collect(context: DrawingContext, points: DvPoint[]): void;
		}
		interface DvData {
			collect(context: DrawingContext, points: DvPoint[]): void;
		}
		interface DvDataPoint {
			collect(context: DrawingContext, points: DvPoint[]): void;
		}
	}
}

/**
 * A data point: its attributes as written (the keys of /data point/, the fields of a table), the numbers of those read
 * so far (AttributeValue reads each once), and the set of the visualizer that it belongs to.
 */
export type DvPoint = {
	readonly attributes: ReadonlyMap<string, AST.SourceSpan>;
	readonly numbers: Map<string, number>;
	readonly set: string | undefined;
};

const DV = "/tikz/data visualization/";

augment(AST.DataVisualization, {
	/** @spec Stmt⟦w'\datavisualization' d⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\datavisualization' d⟧[run] */
		dataVisualization(context, this);
	}
});

/**
 * DataVisualization(d): the blocks of d read in their order into the data points (CollectData), in a group with the
 * keys of /tikz/data visualization/ started (KeysOf) and the local bounding box data visualization bounding box
 * (tikzlibrarydatavisualization.code.tex 140-158); then the axes scaled to the range of their attribute (Survey,
 * AxisScale), the lines of the visualizers (Visualize), and the ticks and the axes of the axis system after them
 * (DrawAxes), as TikZ runs survey and visualize at the ';' (201-202). The data is read once: section 38,
 * issue-dv-read-once.
 */
/** @spec DataVisualization */
function dataVisualization(context: DrawingContext, d: AST.DataVisualization): void {
	/** @branch DataVisualization[run] */
	inPicture(context, "\\datavisualization");
	context.group(function () {
		Keys.keysOf(context, "dv", Code.keys("local bounding box=data visualization bounding box"), "/tikz/");
		var points: DvPoint[] = [];
		d.blocks.foreach(function (b) {
			b.collect(context, points);
		});
		var env = context.env;
		var axes = (env.dvAxes ?? []).map(function (a) {
			return axisScale(context, a, points);
		});
		visualize(context, env.dvVisualizers ?? [], axes, points);
		if (env.dvSystem !== undefined) {
			/** @branch DataVisualization[if Λ.dvSystem ≠ ⊥] */
			drawAxes(context, axes);
		}
	});
}

augment(AST.DvOptions, {
	/** @spec CollectData⟦o:<options>⟧ */
	collect: function (context) {
		/** @branch CollectData⟦o:<options>⟧[run] */
		// (the options are used where they are written: \tikzdatavisualizationset{#1}, 209-212)
		Keys.keys(context, this.keys, DV);
	}
});

augment(AST.DvDataPoint, {
	/** @spec CollectData⟦w'data' w'point' o⟧ */
	collect: function (context, points) {
		/** @branch CollectData⟦w'data' w'point' o⟧[run] */
		// (the keys of /data point/ in a group of the point: \pgfdatapoint, pgfmoduledatavisualization.code.tex 271)
		var opts = this.opts;
		context.group(function () {
			context.env.dvPoint = new Map();
			if (opts.isSome()) {
				/** @branch CollectData⟦w'data' w'point' o⟧[if o ≠ ⊥] */
				Keys.keys(context, opts.get.keys, "/data point/");
			}
			points.push(dataPoint(context, context.env.dvPoint ?? new Map()));
		});
	}
});

augment(AST.DvData, {
	/** @spec CollectData⟦w'data' o '{' body '}'⟧ */
	collect: function (context, points) {
		/** @branch CollectData⟦w'data' o '{' body '}'⟧[run] */
		var opts = this.opts,
			body = this.body;
		context.group(function () {
			if (opts.isSome()) {
				/** @branch CollectData⟦w'data' o '{' body '}'⟧[if o ≠ ⊥] */
				Keys.keys(context, opts.get.keys, "/pgf/data/");
			}
			tableRows(body.span).forEach(function (row) {
				points.push(dataPoint(context, row));
			});
		});
	}
});

/**
 * TableRows(body): the attributes of the rows of a body in the format table (the default format,
 * pgfmoduledatavisualization.code.tex 904-940), its lines read by the rule <dv-table> (ReadValue): the first line is the
 * headline, the names of the attributes, and the fields of each other line are the values of the attributes of those
 * names, as written.
 */
/** @spec TableRows */
function tableRows(body: AST.SourceSpan): Map<string, AST.SourceSpan>[] {
	/** @branch TableRows[run] */
	var lines = Code.read(TikzParser.dvTable, body).toArray();
	if (lines.length === 0) {
		/** @branch TableRows[if 行がない] */
		return [];
	}
	var names = lines[0].toArray().map(function (f) {
		return f.text;
	});
	return lines.slice(1).map(function (line) {
		var row = new Map<string, AST.SourceSpan>();
		line.toArray().forEach(function (f, k) {
			if (k < names.length) {
				row.set(names[k], f.span);
			}
		});
		return row;
	});
}

/**
 * DataPoint(attrs): the data point of the attributes attrs, in the set that the keys set now (Λ.dvSet, which a
 * visualizer gives the data after it: /data point/set=#1 added to the data, tikzlibrarydatavisualization.code.tex
 * 1465-1470), or in the one that its attribute set names.
 */
/** @spec DataPoint */
function dataPoint(context: DrawingContext, attrs: ReadonlyMap<string, AST.SourceSpan>): DvPoint {
	/** @branch DataPoint[run] */
	var written = attrs.get("set");
	var set =
		written !== undefined
			? /** @branch DataPoint[if attrs に set がある] */ Read.name(
					context,
					readKeyValue("/data point/set", textRule(TikzParser.tableName), written)
				)
			: /** @branch DataPoint[else of if attrs に set がある] */ context.env.dvSet;
	return {attributes: attrs, numbers: new Map(), set: set};
}

/**
 * AttributeValue(p, a): the number of the attribute a of the data point p, read once (the value of a key of /data
 * point/ or a field of a table, as written: an expression, as \pgfdvmathenter reads a number or (expr),
 * pgfmoduledatavisualization.code.tex 1094-1124); undefined if p has no attribute a.
 */
/** @spec AttributeValue */
function attributeValue(context: DrawingContext, p: DvPoint, a: string): number | undefined {
	/** @branch AttributeValue[run] */
	var known = p.numbers.get(a);
	if (known !== undefined) {
		/** @branch AttributeValue[if p で a を読んだ] */
		return known;
	}
	var written = p.attributes.get(a);
	if (written === undefined) {
		/** @branch AttributeValue[if p に a がない] */
		return undefined;
	}
	var x = Read.number(context, readKeyValue("/data point/" + a, TikzParser.xFull, written));
	p.numbers.set(a, x);
	return x;
}

/** An axis with the range of its attribute over the data points and its scaling to its length. */
type ScaledAxis = {axis: DvAxis; range: Range | undefined; scale: (v: number) => number};

/**
 * AxisScale(A, points): the range of the attribute of the axis A over the data points (Survey: the range surveyor,
 * pgfmoduledatavisualization.code.tex 1969-2073) and the scaling of A, min at 0 and max at its length (the key length,
 * tikzlibrarydatavisualization.code.tex 1438; the scaling mapper, pgfmoduledatavisualization.code.tex 1733-1965).
 */
/** @spec AxisScale */
function axisScale(context: DrawingContext, A: DvAxis, points: DvPoint[]): ScaledAxis {
	/** @branch AxisScale[run] */
	var values: number[] = [];
	points.forEach(function (p) {
		var v = attributeValue(context, p, A.attribute);
		if (v !== undefined) {
			values.push(v);
		}
	});
	var range = rangeOf(values);
	var length = Read.length(context, A.length);
	return {axis: A, range: range, scale: scaleTo(range, length)};
}

/**
 * CanvasPoint(p, axes): the point of the canvas of the data point p, the sum of the unit vectors of the axes, each
 * times the scaled value of its attribute; an axis whose attribute p lacks adds nothing (the linear transformer shifts
 * by no value that is empty, pgfmoduledatavisualization.code.tex 1468-1482).
 */
/** @spec CanvasPoint */
function canvasPoint(context: DrawingContext, p: DvPoint, axes: ScaledAxis[]): Point {
	/** @branch CanvasPoint[run] */
	var q: Point = {x: 0, y: 0};
	axes.forEach(function (s) {
		var v = attributeValue(context, p, s.axis.attribute);
		q = v === undefined ? q : Geometry.add(q, Geometry.mul(s.scale(v), s.axis.unit));
	});
	return q;
}

/**
 * Visualize(names, axes, points): for each visualizer, the last made first, the line through the canvas points of the data
 * points of its set, drawn with its style (visualize as line: semithick, the color of the visualizer, black by default,
 * every path drawn; tikzlibrarydatavisualization.code.tex 2132-2151, 2259-2260; the plot handler visualizer,
 * pgfmoduledatavisualization.code.tex 2165-2272).
 */
/** @spec Visualize */
function visualize(context: DrawingContext, names: readonly string[], axes: ScaledAxis[], points: DvPoint[]): void {
	/** @branch Visualize[run] */
	// (the last made first: each visualizer is made after the survey by code put before the code of those made before
	// it, \pgfooprefix, pgfmoduledatavisualization.code.tex 198-199, and connects to the signal visualize in that order)
	[...names].reverse().forEach(function (n) {
		var line = points
			.filter(function (p) {
				return p.set === n;
			})
			.map(function (p) {
				return canvasPoint(context, p, axes);
			});
		if (line.length > 0) {
			/** @branch Visualize[if 点がある] */
			// (the line of the handler of the visualizer, in the color of the visualizer, black: the method render,
			// pgfmoduledatavisualization.code.tex 2211-2228; tikzlibrarydatavisualization.code.tex 2259-2260. Then the
			// round of the second handler, the marks: its \path; of execute at end, 1484-1487, an empty path drawn by
			// every path, solid as the mark maker sets solid in that round and mark=none draws no mark, 2181-2190; kept
			// because test/tikz-compare.mjs compares each path of the output, the empty one of TikZ too)
			context.statements(
				pathOf(Code.keys("draw, semithick, color=black"), [
					new AST.Path.Move(AST.pointCoord(line[0])),
					...line.slice(1).map(function (q) {
						return new AST.Path.Line(new AST.Path.ToPoint(List.empty, AST.pointCoord(q)));
					})
				])
			);
			context.statements(pathOf(Code.keys("draw, semithick, color=black, solid"), []));
		}
	});
}

/** The tick length of the major ticks (every major ticks: tick length=2pt, tikzlibrarydatavisualization.code.tex 581). */
const TICK_LENGTH = 2;

/**
 * DrawAxes(axes): the ticks and the axes of scientific axes with outer ticks (tikzlibrarydatavisualization.code.tex
 * 2570-2608), after the visualizers (160-173): for each axis, its ticks (TickPositions) at the minimum of the other
 * axis, outward, with their texts (TickText), and at its maximum, outward; then the line of each axis at both ends of
 * the other. The ticks and the axes are on the background layer (760-761), the texts on the main layer; both are drawn
 * with draw=black!50, the ticks with round caps (2573-2574, 581).
 */
/** @spec DrawAxes */
function drawAxes(context: DrawingContext, axes: ScaledAxis[]): void {
	/** @branch DrawAxes[run] */
	var ends = function (s: ScaledAxis): [Point, Point] {
		var r = s.range ?? {min: 0, max: 0};
		return [Geometry.mul(s.scale(r.min), s.axis.unit), Geometry.mul(s.scale(r.max), s.axis.unit)];
	};
	var texts: List<AST.StmtType>[] = [];
	scopeEnv(
		context,
		function () {
			Keys.keys(context, Code.keys("on background layer"), "/tikz/");
		},
		function () {
			axes.forEach(function (s) {
				axes.forEach(function (o) {
					if (o === s) {
						return;
					}
					var d = Geometry.unit(o.axis.unit);
					var [low, high] = ends(o);
					tickPositions(s).forEach(function (v) {
						var at = Geometry.mul(s.scale(v), s.axis.unit);
						var base = Geometry.add(at, low);
						var outer = Geometry.add(base, Geometry.mul(-TICK_LENGTH, d));
						context.statements(tickPath(outer, base));
						texts.push(tickText(context, v, outer, d));
					});
					tickPositions(s).forEach(function (v) {
						var base = Geometry.add(Geometry.mul(s.scale(v), s.axis.unit), high);
						context.statements(tickPath(base, Geometry.add(base, Geometry.mul(TICK_LENGTH, d))));
					});
				});
			});
			axes.forEach(function (s) {
				var [from, to] = ends(s);
				axes.forEach(function (o) {
					if (o !== s) {
						ends(o).forEach(function (e) {
							context.statements(
								pathOf(Code.keys("draw=black!50"), [
									new AST.Path.Move(AST.pointCoord(Geometry.add(from, e))),
									new AST.Path.Line(new AST.Path.ToPoint(List.empty, AST.pointCoord(Geometry.add(to, e))))
								])
							);
						});
					}
				});
			});
		}
	);
	texts.forEach(function (t) {
		context.statements(t);
	});
}

/** ⟪\path[draw=black!50, line cap=round] ⟨p⟩ -- ⟨q⟩;⟫: a tick. */
function tickPath(p: Point, q: Point): List<AST.StmtType> {
	return pathOf(Code.keys("draw=black!50, line cap=round"), [
		new AST.Path.Move(AST.pointCoord(p)),
		new AST.Path.Line(new AST.Path.ToPoint(List.empty, AST.pointCoord(q)))
	]);
}

/**
 * TickPositions(s): the values of the ticks of the axis s, linear steps over its range (LinearSteps) with the step of
 * its ticks: about n of them (AboutStep), a step, or none (tikzlibrarydatavisualization.code.tex 1160-1307).
 */
/** @spec TickPositions */
function tickPositions(s: ScaledAxis): number[] {
	var t = s.axis.ticks;
	if (s.range === undefined || t.kind === "none") {
		return [];
	}
	return linearSteps(s.range, t.kind === "about" ? aboutStep(s.range, t.n) : t.step);
}

/**
 * TickText(v, at, d): the node of the text of the tick of the value v at the point at, on the side away from the
 * direction d: its text is the code of tick typesetter with v written as SciNum (CodeText; \pgfmathprintnumber{#1} by
 * default; TikZ gives the float of the fpu, \pgfdvmathexitbyscientificformat: tikzlibrarydatavisualization.code.tex
 * 978-982, pgfmoduledatavisualization.code.tex 1157-1159), given to
 * MathJax as written, with the style every ticks (footnotesize, inner sep 1pt, outer sep .1666em, rounded corners
 * 1.5pt: tikzlibrarydatavisualization.code.tex 634-641) and the anchor toward d (\tikzpointandanchordirection, 1032-1045;
 * the node of a tick, 989-1003).
 */
/** @spec TickText */
function tickText(context: DrawingContext, v: number, at: Point, d: Point): List<AST.StmtType> {
	/** @branch TickText[run] */
	var text = Keys.codeText(context, DV + "tick typesetter", Made.number(v, "", "sci"));
	// (⟪\path[draw=black!50, line cap=round] ⟨at⟩ node[anchor=…, …] {⟨text⟩};⟫, made directly: the path of the tick with
	// the style of the ticks, a move to its point, and the node, \path [/tikz/data visualization/styling] (…)
	// \tikz@dv@handle@tick{…}, 940-949)
	var node = new AST.Path.Node(
		new AST.NodeSpec(
			List.fromArray<AST.NodeItemType>([
				optionsItem(
					AST.keyList(Keys.madeItem("anchor", Made.name(sideToward(d)))),
					Code.keys("font=\\footnotesize, inner sep=1pt, outer sep=.1666em, rounded corners=1.5pt")
				)
			]),
			new AST.ParsedPart(Code.read(TikzParser.texText, text.span))
		)
	);
	return pathOf(Code.keys("draw=black!50, line cap=round"), [new AST.Path.Move(AST.pointCoord(at)), node]);
}

/**
 * SideToward(d): the anchor of the side of a node toward the direction d, the min anchor of
 * \tikzpointandanchordirection (tikzlibrarydatavisualization.code.tex 1032-1045): \tikz@auto@anchor@prime of d turned.
 */
function sideToward(d: Point): CompassName {
	return opposite(anchorToward({x: d.y, y: -d.x}));
}

// (the keys of \datavisualization: each sets its field of Λ (dv…), which DataVisualization reads in its group)
// (scientific axes: xy Cartesian, the x axis of the attribute x and the unit vector (1pt,0) and the y axis of the
// attribute y and (0,1pt), 2436-2442, each of the length of the width 5cm and the height 0.618 times it, with some
// ticks; outer ticks: 2570-2608)
Keys.define("/tikz/data visualization/scientific axes", function (c) {
	c.env.dvSystem = "scientific axes";
	c.env.dvAxes = [
		{name: "x axis", attribute: "x", length: Code.xFull("5cm"), unit: {x: 1, y: 0}, ticks: {kind: "about", n: 5}},
		{name: "y axis", attribute: "y", length: Code.xFull("0.618*5cm"), unit: {x: 0, y: 1}, ticks: {kind: "about", n: 5}}
	];
});
// (the options of an axis: the keys of /tikz/data visualization/axis options/ with the axis as Λ.dvAxis, 534; an axis
// that is not made is not a key, \pgfkeys{/tikz/x axis/.try}, 17-25)
Keys.define("/tikz/data visualization/x axis", function (c, v) {
	axisOptions(c, "x axis", v);
});
Keys.define("/tikz/data visualization/y axis", function (c, v) {
	axisOptions(c, "y axis", v);
});
// (all axes: the value for each axis made so far, 535-538)
Keys.define("/tikz/data visualization/all axes", function (c, v) {
	(c.env.dvAxes ?? []).forEach(function (a) {
		axisOptions(c, a.name, v);
	});
});

/**
 * The options l of the axis named n: the keys of the axis options with n as Λ.dvAxis. The axes made so far are a table
 * of keys: an axis system makes the key of each of its axes (new Cartesian axis, 1422-1433), so the key of an axis that
 * is not made is unknown.
 */
function axisOptions(context: DrawingContext, n: string, l: KeyArg<AST.KeyList>): void {
	var axes = context.env.dvAxes ?? [];
	new NameTable("key", {
		get: function (m: string) {
			return axes.find((a) => a.name === m);
		}
	}).get(n, DV + n);
	context.env.bind({dvAxis: n}, function () {
		withReadValue(context, l, (x) => Keys.keys(context, x, DV + "axis options/"));
	});
}

/** The axis Λ.dvAxis changed by f (nothing out of the options of an axis). */
function changeAxis(context: DrawingContext, f: (a: DvAxis) => DvAxis): void {
	var env = context.env;
	env.dvAxes = (env.dvAxes ?? []).map((a) => (a.name === env.dvAxis ? f(a) : a));
}

Keys.define("/tikz/data visualization/axis options/length", function (c, v) {
	changeAxis(c, (a) => ({...a, length: v}));
});
// (ticks: the keys of its value for the axis, its default some; few, some and many are about 3, 5 and 10, none no
// ticks, about and step their value: 701-702, 1160, 1255-1266)
Keys.define("/tikz/data visualization/axis options/ticks", function (c, v) {
	withReadValue(c, v, (x) => Keys.keys(c, x, DV));
});
/** The ticks of the axis Λ.dvAxis. */
function setTicks(context: DrawingContext, t: DvTicks): void {
	changeAxis(context, (a) => ({...a, ticks: t}));
}
Keys.define("/tikz/data visualization/few", function (c) {
	setTicks(c, {kind: "about", n: 3});
});
Keys.define("/tikz/data visualization/some", function (c) {
	setTicks(c, {kind: "about", n: 5});
});
Keys.define("/tikz/data visualization/many", function (c) {
	setTicks(c, {kind: "about", n: 10});
});
Keys.define("/tikz/data visualization/none", function (c) {
	setTicks(c, {kind: "none"});
});
Keys.define("/tikz/data visualization/about", function (c, v) {
	setTicks(c, {kind: "about", n: Read.number(c, v)});
});
Keys.define("/tikz/data visualization/step", function (c, v) {
	setTicks(c, {kind: "step", step: Read.number(c, v)});
});
// (visualize as line: a visualizer of the name, the data after it in its set, 1465-1470, 2132-2151)
Keys.define("/tikz/data visualization/visualize as line", function (c, v) {
	var n = Read.name(c, v);
	c.env.dvVisualizers = [...(c.env.dvVisualizers ?? []), n];
	c.env.dvSet = n;
});
// (an unknown key of /tikz/data visualization/ is the key of /tikz/, tried: 17-25)
Keys.defineUnknown("/tikz/data visualization", function (c, n) {
	return Keys.tryUnder(c, "/tikz/", n);
});
// (an unknown key of /data point/ stores its value as written: pgfmoduledatavisualization.code.tex 291-294)
Keys.defineUnknown("/data point", function (c, n) {
	return function (V) {
		var env = c.env;
		env.dvPoint = new Map(env.dvPoint ?? []).set(n, Keys.currentText(c));
		void V;
	};
});
