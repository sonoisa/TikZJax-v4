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
 *    tex/generic/pgf/systemlayer/pgfsys-common-svg.def
 *    tex/generic/pgf/modules/pgfmoduleanimations.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the attributes of the SMIL elements of an animation (its
 *    timing, key times, splines, repeats and events, as the driver of SVG writes them), written as SVG elements of
 *    MathJax.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import type {DOMAdaptor} from "@mathjax/src/js/core/DOMAdaptor.js";
import {error} from "../../core/tikz/TikzError.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point, Transform, Rect, PathData} from "../../util/tikz/Geometry.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import type {Color} from "../../util/tikz/Colors.js";
import {Colors} from "../../util/tikz/Colors.js";
import {tikzGlobalContext} from "./tikzGlobalContext.js";
import {PICTURE_WRITES} from "./GraphicWrites.js";

/** SameCommands(a, b): whether corresponding contour points can be interpolated. */
/** @spec SameCommands */
export function sameCommands(a: PathData, b: PathData): boolean {
	return a.length === b.length && a.every((s, i) => s.op === b[i].op);
}

/** CombineValues(a, b, operation): interpolate at a fraction or add whole cycles of the end value. */
/** @spec CombineValues */
export function combineValues(
	a: AnimationValue,
	b: AnimationValue,
	operation: {kind: "interpolate"; fraction: number} | {kind: "accumulate"; cycles: number}
): AnimationValue {
	const t = operation.kind === "interpolate" ? operation.fraction : operation.cycles;
	const weight = operation.kind === "interpolate" ? 1 - t : 1;
	const mix = (x: number, y: number) => weight * x + t * y;
	const point = (p: Point, q: Point) => Geometry.add(Geometry.mul(weight, p), Geometry.mul(t, q));
	if (a.kind === "number" && b.kind === "number") return {kind: "number", x: mix(a.x, b.x)};
	if (a.kind === "point" && b.kind === "point") return {kind: "point", p: point(a.p, b.p)};
	if (a.kind === "visibility" && b.kind === "visibility") return operation.kind === "interpolate" && t >= 1 ? b : a;
	if (a.kind === "color" && b.kind === "color") {
		if (operation.kind === "interpolate") return {kind: "color", color: Colors.mix(a.color, 100 * weight, b.color)};
		const x = Colors.convert(a.color, "rgb"),
			y = Colors.convert(b.color, "rgb");
		if (x.q || y.q) return {kind: "color", color: Colors.mix(x, 100 / (1 + t), y), gain: 1 + t};
		return {kind: "color", color: {...x, c: x.c.map((v, i) => Math.min(1, mix(v, y.c[i])))}};
	}
	if (a.kind === "list" && b.kind === "list" && a.data.length === b.data.length)
		return {kind: "list", data: a.data.map((x, i) => mix(x, b.data[i]))};
	if (a.kind === "path" && b.kind === "path") {
		if (!sameCommands(a.path, b.path)) {
			if (operation.kind === "accumulate") return a;
			throw error("Cannot interpolate the contour because the path commands do not match");
		}
		return {
			kind: "path",
			path: a.path.map((s, i) => {
				const q = b.path[i];
				if (s.op === "Z" || q.op === "Z") return s;
				const p = point(s.p, q.p);
				return s.op === "C" && q.op === "C" ? {op: "C", p, c1: point(s.c1, q.c1), c2: point(s.c2, q.c2)} : {...s, p};
			})
		};
	}
	return t < 0.5 ? a : b;
}

/** Cubic(t, a, b): one coordinate of a timing curve with endpoints 0 and 1. */
/** @spec Cubic */
export function cubic(t: number, a: number, b: number): number {
	return Geometry.cubicPoint([Geometry.origin, {x: a, y: 0}, {x: b, y: 0}, {x: 1, y: 0}], t).x;
}

/** TimeDifference(a, b): compare seconds before dividing by a period or an interval. */
/** @spec TimeDifference */
function timeDifference(a: number, b: number): number {
	const delta = a - b;
	// Compare elapsed seconds after repetition. Allow 1 ns for rounding at the 5 ms boundary.
	return Math.abs(delta) <= 0.005 + 1e-9 ? 0 : delta;
}

/** TimeRatio(t): use the same significant digits for interpolation and SVG fractions and counts. */
/** @spec TimeRatio */
function timeRatio(t: number): number {
	return Number(t.toPrecision(15));
}

/** One positive-length cycle, with offsets in seconds relative to the first entry. */
interface AnimationCycle {
	readonly times: readonly number[];
	readonly duration: number;
}

interface CyclePosition {
	readonly cycles: number;
	readonly offset: number;
}

/** Without a cycle the last value holds for the entire interval. An absent total means indefinite. */
interface AnimationClock {
	readonly begin: number;
	readonly cycle: AnimationCycle | undefined;
	readonly total: number | undefined;
	readonly end: CyclePosition | undefined;
	readonly span: number | undefined;
	readonly repeat: Animation["repeat"];
	readonly fractions: readonly number[];
	readonly values: Animation["values"];
	readonly splines: Animation["splines"];
}

/** AnimationClock(a): resolve the interval, final cycle position and keyframes shared by snapshots and SVG. */
/** @spec AnimationClock */
export function animationClock(a: Animation): AnimationClock {
	const first = a.times[0] ?? 0;
	// The last entry sets the period before coincident offsets are grouped. Otherwise
	// the small difference from the preceding entry grows with every repeat.
	const times = a.times.map((t) => timeDifference(t, first));
	const duration = times.at(-1) ?? 0;
	const repeat = a.repeat;
	if (duration === 0) {
		const last = a.values.slice(-1);
		return {
			begin: first,
			cycle: undefined,
			total: repeat?.dur,
			end: undefined,
			span: repeat?.dur,
			repeat: undefined,
			fractions: [0, 1],
			values: last.concat(last),
			splines: [[0, 0, 1, 1]]
		};
	}
	for (let i = times.length - 2; i >= 0; i--) {
		if (timeDifference(times[i], times[i + 1]) === 0) times[i] = times[i + 1];
	}
	// A specified duration ends at that time, independently of the nearest cycle.
	let total = repeat?.dur;
	if (!repeat) total = duration;
	else if (repeat.count !== undefined) total = duration * repeat.count;
	const cycle = {times, duration};
	const end = total === undefined ? undefined : cyclePosition(cycle, total, false);
	const fractions = times.map((t) => Math.min(1, Math.max(0, t / duration)));
	return {begin: first, cycle, total, end, span: duration, repeat, fractions, values: a.values, splines: a.splines};
}

/** CyclePosition(cycle, time, after): completed cycles and offset at a nonnegative elapsed time in seconds. */
/** @spec CyclePosition */
function cyclePosition(cycle: AnimationCycle, time: number, after: boolean): CyclePosition {
	const {duration, times} = cycle;
	const nearest = Math.round(time / duration);
	if (nearest > 0 && timeDifference(time, nearest * duration) === 0)
		return after ? {cycles: nearest, offset: 0} : {cycles: nearest - 1, offset: duration};
	const cycles = Math.floor(time / duration);
	const local = time - cycles * duration;
	return {cycles, offset: times.find((t) => timeDifference(t, local) === 0) ?? local};
}

/** SnapshotTracks: the last start wins per output attribute. Canvas transforms compose (manual 525–545). */
/** @spec SnapshotTracks */
export function snapshotTracks(
	tracks: readonly Animation[],
	time: number,
	after: boolean,
	offsets?: ReadonlyMap<Animation, number>
) {
	const selected = new Map<AnimationAttribute, number>();
	const candidates = tracks.map((source) => {
		const start = offsets?.get(source) ?? 0;
		const {value, cycles} = sample({...source, base: undefined}, time, after, start);
		const begin = value === undefined ? -Infinity : start + source.times[0];
		return {source, start, begin, cycles, base: value ?? source.base};
	});
	candidates.forEach(({source, begin, base}, i) => {
		if (source.canvas || !base) return;
		const prior = selected.get(source.attribute);
		if (prior === undefined || begin === candidates[prior].begin || timeDifference(begin, candidates[prior].begin) >= 0)
			selected.set(source.attribute, i);
	});
	return candidates.filter(({source}, i) => source.canvas || selected.get(source.attribute) === i);
}

/** Sample(a, time, after, start): freeze takes the left limit within a cycle and the last value of a full cycle. */
/** @spec Sample */
export function sample(
	a: Animation,
	time: number,
	after: boolean,
	start = 0
): {value: AnimationValue | undefined; cycles: number} {
	const {begin, cycle, total, end} = animationClock(a);
	const elapsed = timeDifference(time - start, begin);
	if (!a.times.length || elapsed < 0) return {value: a.base, cycles: 0};
	const remaining = total === undefined ? Infinity : timeDifference(total, elapsed);
	const ended = remaining < 0 || (after && remaining === 0);
	if (ended && !a.freeze) return {value: a.base, cycles: 0};
	if (!cycle) return {value: a.values.at(-1), cycles: 0};
	const {cycles, offset} = end && remaining <= 0 ? end : cyclePosition(cycle, elapsed, after);
	const value = sampleInterval(a, cycle.times, offset, ended ? offset === cycle.duration : after);
	if (!cycles || !a.repeat?.accumulate) return {value, cycles: 0};
	// Motion adds displacements after mapping the fraction to the path.
	return {value: a.along ? value : combineValues(value, a.values.at(-1)!, {kind: "accumulate", cycles}), cycles};
}

/** SplineValue(fraction, x, y, u, v): ordinate at a given abscissa of a monotone unit spline. */
/** @spec SplineValue */
export function splineValue(fraction: number, x: number, y: number, u: number, v: number): number {
	let lo = 0,
		hi = 1;
	for (let i = 0; i < 40; i++) {
		const m = (lo + hi) / 2;
		if (cubic(m, x, u) < fraction) lo = m;
		else hi = m;
	}
	return cubic(hi, y, v);
}

/** SampleInterval(a, times, time, after): take the first or last coincident value before interpolation. */
/** @spec SampleInterval */
function sampleInterval(a: Animation, times: readonly number[], time: number, after: boolean): AnimationValue {
	const i = times.findIndex((t) => (after ? t > time : t >= time));
	if (i < 0) return a.values.at(-1)!;
	if (i === 0 || time === times[i]) return a.values[i];
	if (time === times[i - 1]) return a.values[i - 1];
	const [x, y, u, v] = a.splines[i - 1];
	const fraction = timeRatio((time - times[i - 1]) / (times[i] - times[i - 1]));
	const left = a.values[i - 1],
		right = a.values[i],
		progress = splineValue(fraction, x, y, u, v);
	// SVG switches incompatible paths at half the eased progress.
	if (left.kind === "path" && right.kind === "path" && !sameCommands(left.path, right.path))
		return progress < 0.5 ? left : right;
	return combineValues(left, right, {kind: "interpolate", fraction: progress});
}

/** The fill of a path: a color, or a pattern with the color of its use (the color of a form only pattern). */
export type Fill = Color | PatternFill;

/**
 * A pattern for a use (Pattern⟨colored, ll, ur, tile, T, items⟩ of the specification): form only (colored false: its
 * contents are drawn in the color of its use) or inherently colored; its bounding box (ll, ur) and the size of its
 * tile, in the coordinates of the tile; the tile transformation T, from the coordinates of the tile to those of the
 * canvas of the picture; and its contents, drawn in the coordinates of the tile.
 */
export interface Pattern {
	readonly colored: boolean;
	readonly ll: Point;
	readonly ur: Point;
	readonly tile: Point;
	readonly T: Transform;
	readonly items: readonly Drawable[];
}

/** A pattern fill: the pattern and its color (\pgfsetfillpattern). */
export interface PatternFill {
	readonly kind: "pattern";
	readonly pattern: Pattern;
	readonly color: Color;
}

/**
 * The drawing attributes of a Paint (DrawAttrs() of the specification). A Paint and a Group hold a part of them (the
 * graphic state that was written since the box they are in started, Λ.out); the rest is that of the place where the
 * box is put out (Canvas.state, as the graphics state of PDF that q and Q save and restore). The fill "stroke" is the
 * color of the stroke (a tip without a fill of its own).
 */
export interface DrawAttrs {
	readonly stroke: Color;
	readonly fill: Fill | "stroke";
	readonly lw: number;
	readonly cap: string;
	readonly join: string;
	readonly miter: number;
	readonly dash: readonly number[];
	readonly dashPhase: number;
	readonly rule: string;
	readonly dop: number;
	readonly fop: number;
	// the blend mode and the soft mask (a fading, in the coordinates of the picture) with which each painting is
	// painted, as PDF paints each with those of its graphics state
	readonly blend: string;
	readonly mask: Fading | undefined;
}

/** What a canvas draws: an element of a picture (Shape). */
export interface Drawable {
	collectEvents?(names: Set<string>): void;
	draw(g: SvgNode, ctx: Canvas): void;
}

/**
 * The picture of a fading (FadingPicture⟨items, box⟩): its elements and its box, centered on the origin. The lightness
 * of the picture is the opacity of the fading; what is not drawn, and what is out of the box, is transparent
 * (\pgfdeclarefading, a soft mask of the luminosity of the box: pgfcoretransparency.code.tex 108-111, pgfsys-pdftex.def
 * 272-322).
 */
export interface FadingPicture {
	readonly items: readonly Drawable[];
	readonly box: Rect;
}

/** Fading⟨picture, T, fit⟩: the picture mapped by T, fitted to the contours when they move. */
export interface Fading {
	readonly fit?: {
		readonly bounds: Rect;
		readonly extra: number;
		readonly widths: readonly Animation[];
		readonly geometry: readonly Animation[];
	};
	readonly picture: FadingPicture;
	readonly T: Transform;
}

/**
 * The drawing state at the start of a picture (\pgfpicture): the stroke, the fill and the line width that it writes
 * (PICTURE_WRITES: the reference color and 0.4pt, pgfcorescopes.code.tex 234-235), and the initial state of PDF for the
 * rest (butt, miter, 10, solid, nonzero, opaque, the blend mode normal, no soft mask). It is the state of the canvas of a
 * picture of the page, and the initial drawing state of Λ.
 */
export const START_STATE: DrawAttrs = {
	stroke: PICTURE_WRITES.stroke,
	fill: PICTURE_WRITES.fillc,
	lw: PICTURE_WRITES.lwState,
	cap: "butt",
	join: "miter",
	miter: 10,
	dash: [],
	dashPhase: 0,
	rule: "nonzero",
	dop: 1,
	fop: 1,
	blend: "normal",
	mask: undefined
};

/**
 * A value of an animation at one of its times (Animation): a path (a contour), a list of numbers (the lengths of a dash
 * pattern in pt, or the rectangle of a view), a color, a number (an opacity, a line width or a dash phase in pt, an
 * angle in degrees, a fraction of the path of a motion), a point (a translation in pt, or the factors of a scaling),
 * or whether the target is visible.
 */
export type AnimationValue =
	| {readonly kind: "path"; readonly path: PathData}
	| {readonly kind: "list"; readonly data: readonly number[]}
	| {readonly kind: "color"; readonly color: Color; readonly gain?: number}
	| {readonly kind: "number"; readonly x: number}
	| {readonly kind: "point"; readonly p: Point}
	| {readonly kind: "visibility"; readonly visible: boolean};

/**
 * The attributes that an animation changes (section 39, policy-animation-output): attributes of its target element,
 * which the elements in it inherit (fill, stroke, the line width, the opacities, the visibility, and the color of a
 * text), and the transformations of its canvas (translate, rotate, scale, skew, and the motion along a path). These
 * are the only names that the output writes as the attribute of an animation.
 */
export const animationAttributes = {
	fill: "color",
	stroke: "color",
	"stroke-width": "number",
	"fill-opacity": "number",
	"stroke-opacity": "number",
	opacity: "number",
	visibility: "visibility",
	color: "color",
	translate: "point",
	rotate: "number",
	scale: "point",
	skewX: "number",
	skewY: "number",
	motion: "number",
	d: "path",
	"stroke-dasharray": "list",
	"stroke-dashoffset": "number",
	viewBox: "list"
} as const satisfies Record<string, AnimationValue["kind"]>;
export type AnimationAttribute = keyof typeof animationAttributes;

/**
 * An animation of a target (Animation⟨attribute, times, values, splines, repeat, freeze, along⟩ of section 18 of the
 * AST document): the values of the attribute at the times (s, from the start of the page), the control points of the
 * splines between them (x1 y1 x2 y2), its base value (the value of the picture before it begins), its begin and end (a
 * time, or an event of an object, with an offset), how often it repeats (a count, or for a duration, or
 * for ever without either; accumulating its values) and when it can restart, whether its last value stays at its end; for a
 * transformation of the canvas (and only for it: the attribute table of section 36 decides which attributes transform
 * the canvas), the transformation that it happens in (the <g> around it, and the inverse inside:
 * \pgfsysanimkeycanvastransform; the identity for none), and for a motion its path (pt; the values are the fractions of
 * the path at the times) and whether the object turns along it.
 */
export interface Animation {
	readonly view?: {
		readonly box: readonly number[];
		readonly window: readonly number[];
		readonly fit: "meet" | "slice";
		readonly transform: Transform;
	};
	// the local id of the animation that its option name gives it (the begin or the end of another animation refers to it)
	readonly id: string | undefined;
	readonly attribute: AnimationAttribute;
	readonly times: readonly number[];
	readonly values: readonly AnimationValue[];
	readonly splines: readonly (readonly [number, number, number, number])[];
	readonly base: AnimationValue | undefined;
	readonly begin: readonly AnimationEvent[];
	readonly end: readonly AnimationEvent[];
	// (⊥ without repeats; with neither a count nor a duration, it repeats for ever)
	readonly repeat:
		| {
				readonly count: number | undefined;
				readonly dur: number | undefined;
				readonly accumulate: boolean;
		  }
		| undefined;
	readonly restart: "always" | "never" | "whenNotActive" | undefined;
	readonly freeze: boolean;
	readonly canvas: Transform | undefined;
	readonly along: {readonly path: PathData; readonly rotate: boolean} | undefined;
}

/**
 * A begin or an end of an animation: an offset in s, after an event of an object (the local id of the object, or of
 * a part of a node: pgfN.background, pgfN.text; and the name of the event of SMIL: click, mousedown, …, the begin or
 * the end of an animation, or its repeat of the count) or after the start of the page.
 */
export interface AnimationEvent {
	readonly object: string | undefined;
	readonly event: (typeof animationEvents)[number] | undefined;
	readonly repeat: number | undefined;
	readonly offset: number;
}

/**
 * The names of the events of SMIL that an animation can begin or end on (begin on, end on: section 36; the events of
 * \pgfanim@make@event, pgfmoduleanimations.code.tex 479-547); the only event names that the output writes (repeat
 * with its count: repeat(n)).
 */
export const animationEvents = [
	"click",
	"mousedown",
	"mouseup",
	"mouseover",
	"mouseout",
	"mousemove",
	"begin",
	"end",
	"repeat"
] as const;

/** The text of the event of SMIL of e (the driver of SVG, pgfsys-common-svg.def 1206-1214). */
export function animationEventText(e: AnimationEvent): string {
	return e.event === "repeat" ? "repeat(" + String(e.repeat ?? 0) + ")" : (e.event ?? "");
}

/** The text of a value of an animation in the output (pt and degrees in the coordinates of its target). */
export function animationValueText(v: AnimationValue, path: (p: PathData) => string): string {
	var f = TikzUtil.fixed;
	switch (v.kind) {
		case "path":
			return path(v.path);
		case "list":
			return v.data.map((x) => f(x)).join(" ");
		case "color":
			return Colors.css(v.color, "product").value;
		case "number":
			return f(v.x);
		case "point":
			return f(v.p.x) + "," + f(v.p.y);
		case "visibility":
			return v.visible ? "visible" : "hidden";
	}
}

/** Seconds(t): drop arithmetic noise well below the resolution of TimeDifference before writing an SVG clock. */
function seconds(t: number): string {
	return TikzUtil.num(Number(t.toFixed(12))) + "s";
}

/**
 * TimingAttributes(a, clock, event): the interval, events and repetition shared by all SMIL elements.
 */
function timingAttributes(
	a: Animation,
	clock: AnimationClock,
	event: (e: AnimationEvent, start: number) => string
): SvgAttributes {
	const begin = timeDifference(clock.begin, 0);
	const {span, end, repeat} = clock;
	var attrs: SvgAttributes = {
		// (no begin: at the first time; pgfsys-common-svg.def 853-857)
		begin:
			a.begin.length === 0
				? (begin > 0 ? "+" : "") + seconds(begin)
				: a.begin.map((e) => event(e, clock.begin)).join(";")
	};
	if (a.end.length > 0) attrs.end = a.end.map((e) => event(e, 0)).join(";");
	attrs.dur = span === undefined ? "indefinite" : seconds(span);
	// Use one clock for the period and the end, even when the input specified a time.
	if (repeat) attrs.repeatCount = end ? TikzUtil.num(timeRatio(end.cycles + end.offset / span!)) : "indefinite";
	if (a.restart !== undefined) attrs.restart = a.restart;
	if (a.freeze) attrs.fill = "freeze";
	return attrs;
}

/**
 * The time of an event of an animation: the event of the object (its id from idOf) with its offset from the start,
 * id.event +1s, as the driver of SVG writes it (pgfsys-common-svg.def 804-830).
 */
function eventTime(idOf: (n: string) => string): (e: AnimationEvent, start: number) => string {
	return function (e, start) {
		var t = timeDifference(e.offset, -start);
		var offset = " " + (t < 0 ? "-" : "+") + seconds(Math.abs(t));
		return e.event === undefined
			? offset
			: (e.object === undefined ? "" : idOf(e.object) + ".") + animationEventText(e) + offset;
	};
}

/** Values on the target, lengths added to a viewport, or the reference to a marker. */
type AnimationOutput =
	| {
			kind: "values";
			path: (p: PathData) => string;
			length?: {attribute: "width" | "height"; additive: "replace" | "sum"};
	  }
	| {kind: "marker"; attribute: "marker-start" | "marker-end"};

/**
 * SmilElement(a, clock, idOf, output): the SMIL element of the animation a (an attribute: <animate>; a transformation of the
 * canvas: <animateTransform>, or <animateMotion> along a path, turning with it if asked), its name and its attributes:
 * the ids of the objects that its begin and end name from idOf, and the path data of a motion from path, as the shapes
 * write it. A marker uses the same timing with references for both endpoints.
 */
function smilElement(
	a: Animation,
	clock: AnimationClock,
	idOf: (n: string) => string,
	output: AnimationOutput
): {readonly kind: string; readonly attributes: SvgAttributes} {
	var attrs = timingAttributes(a, clock, eventTime(idOf));
	if (output.kind === "marker") return {kind: "animate", attributes: {attributeName: output.attribute, ...attrs}};
	const path = output.path;
	const f = TikzUtil.fixed;
	var values = clock.values.map((v) =>
		a.attribute === "stroke-dasharray" && v.kind === "list"
			? v.data.map((x) => TikzUtil.fixed(x)).join(",")
			: v.kind === "point" && a.attribute === "scale"
				? f(v.p.x, 6) + "," + f(v.p.y, 6)
				: animationValueText(v, path)
	);
	if (clock.repeat?.accumulate) attrs.accumulate = "sum";
	attrs.calcMode = "spline";
	attrs.keyTimes = clock.fractions.map((t) => TikzUtil.num(timeRatio(t))).join(";");
	attrs.keySplines = clock.splines.map((s) => s.join(" ")).join(";");
	attrs[a.attribute === "motion" ? "keyPoints" : "values"] = values.join(";");
	if (output.length)
		return {
			kind: "animate",
			attributes: {attributeName: output.length.attribute, additive: output.length.additive, ...attrs}
		};
	switch (a.attribute) {
		case "translate":
		case "rotate":
		case "scale":
		case "skewX":
		case "skewY":
			return {kind: "animateTransform", attributes: {attributeName: "transform", type: a.attribute, ...attrs}};
		case "motion": {
			var along = a.along;
			return {
				kind: "animateMotion",
				attributes: {
					...attrs,
					path: along === undefined ? "" : path(along.path),
					...(along?.rotate ? {rotate: "auto"} : {})
				}
			};
		}
		default:
			return {kind: "animate", attributes: {attributeName: a.attribute, ...attrs}};
	}
}

const SVGNS = "http://www.w3.org/2000/svg";

/**
 * An SVG element of the output (a node of the DOM adaptor of MathJax). Graphics is shared by the CHTML and
 * SVG wrappers, whose node types are type parameters of theirs, so the node is opaque here and the wrappers
 * convert it to their node type.
 */
export type SvgNode = unknown;

/** Attribute values of an SVG element, by attribute name. */
export type SvgAttributes = Record<string, {toString(): string}>;

/** A line of the text of a node: the id of its MathML node, the left end of its baseline, and its size (pt). */
export interface TextLine {
	id: number;
	x: number;
	y: number;
	w: number;
	h: number;
	d: number;
}

/**
 * The text that the wrapper draws (the text shape, section 17 of the AST document): its lines, M, color and opacity
 * (the CHTML output writes it), and the fill and stroke opacities that the element of its lines writes in the SVG
 * output, from which the glyphs and the pictures in it take them (undefined: the element takes it from the place, the
 * target or the text around it, or it is 1 at a place that gives none).
 */
export interface DrawnText {
	lines: TextLine[];
	M: Transform;
	color: Color;
	opacity: number;
	svgOpacity: number | undefined;
	svgStrokeOpacity: number | undefined;
	// the data-latex of the text (LinesLatex)
	latex: LinesLatex;
	// the element of the lines of the text is the target of its text part, when it has one (WriteTarget): writes its id,
	// its attributes and its animations on the element, and gives the element that the lines go in. The CHTML
	// output, whose texts are out of the SVG, has no such element (section 38, issue-chtml-animated-text)
	target: (element: SvgNode) => SvgNode;
}

/**
 * The data-latex of a drawn text (section 39, policy-data-latex): the element of its lines has that of the whole text
 * (whole) or none (none), and the elements in it have what MathJax gives them from the nodes of the text, which the
 * reading of the text decided (TextNodes); or no element has one (copy: the text drawn again in a copy, whose nodes are
 * those of the text drawn first, so that the reading cannot tell the two apart: PrepareText).
 */
export type LinesLatex =
	| {readonly kind: "whole"; readonly code: string}
	| {readonly kind: "none"}
	| {readonly kind: "copy"};

/**
 * PrepareText(node, latex): drop data-latex throughout a copy (section 39, policy-data-latex).
 * Report links in the same walk, including in the original text. A link needs
 * the live clip path so that the browser can hit-test its contents.
 */
export function prepareText<N, T>(
	adaptor: Pick<DOMAdaptor<N, T, unknown>, "childNodes" | "kind" | "removeAttribute">,
	node: N,
	latex: LinesLatex
): boolean {
	if (latex.kind === "copy") adaptor.removeAttribute(node, "data-latex");
	let linked = adaptor.kind(node) === "a";
	for (const child of adaptor.childNodes(node)) {
		if (adaptor.kind(child) === "#text") continue;
		if (prepareText(adaptor, child as N, latex)) linked = true;
	}
	return linked;
}

/** The output wrapper (CHTML or SVG) of a tikz node, as used for drawing. */
export interface TikzWrapper {
	adaptor: Pick<
		DOMAdaptor<SvgNode, SvgNode, unknown>,
		"append" | "getElement" | "lastChild" | "setAttribute" | "setStyle"
	>;
	// makes an element of SVG (each output has its own way)
	svgElement(kind: string, attributes?: SvgAttributes): SvgNode;
	// draws the lines of the text of a node (section 17 of the AST document); target makes the element of SVG that
	// the text goes into (its clips), when the output draws the text in the SVG
	drawText(text: DrawnText, target: (linked: boolean) => SvgNode, canvas: Canvas): void;
}

/** A drawing-owned definition and the places where its ID is used. */
export interface DrawingDefinition {
	readonly kind: string;
	readonly element: SvgNode;
	readonly references: ((id: string) => void)[];
}

export class Graphics {
	// the drawing state of the text being drawn (InText), undefined outside of a text: a picture in a text is drawn in
	// it, as the box of the text is put out in it (after the node uses its options, tikz.code.tex 4109)
	static readonly textState: DrawAttrs | undefined = undefined;

	/**
	 * Makes the root of the drawing of a picture: the <svg>, its <defs>, and the root <g>; its drawing state is that
	 * of the text it is in, or that of the start of a picture.
	 */
	static createCanvas(wrapper: TikzWrapper, output: "chtml" | "svg", bbox: Rect): Canvas {
		return new Canvas(wrapper, output, bbox, Graphics.textState);
	}

	/** InText(state, f): f, drawing a text in the drawing state state. */
	static inText(state: DrawAttrs, f: () => void): void {
		TikzUtil.withFields<Pick<typeof Graphics, "textState">, void>(
			Graphics,
			function (c) {
				Object.assign(Graphics, c);
			},
			{textState: state},
			f
		);
	}
}

/** A clip that is in effect (ctx.clips): its path in the coordinates of the picture, and its rule. */
export interface ActiveClip {
	readonly animations?: readonly Animation[];
	readonly canvas?: Transform;
	readonly path: PathData;
	readonly rule: string;
}

/**
 * The last run of paintings with the same clips (ctx.run): the group they are in, the area of the outer clip in it,
 * the clips, and the inside of the patterns that the paintings go into.
 */
export interface PaintingRun {
	readonly parent: SvgNode;
	readonly last: unknown;
	readonly clips: readonly ActiveClip[];
	readonly node: SvgNode;
}

/** Fields restored when leaving a drawing place. */
type CanvasPlace = Pick<
	Canvas,
	| "defs"
	| "canvas"
	| "clips"
	| "state"
	| "run"
	| "inMask"
	| "copied"
	| "patternInk"
	| "presentation"
	| "inherited"
	| "interactive"
	| "objectPrefix"
	| "eventSources"
>;

/** The drawing context ctx of the AST document (section 16), with the root of the drawing of a picture. */
export class Canvas {
	wrapper: TikzWrapper;
	output: "chtml" | "svg";
	bbox: Rect;
	svg: SvgNode;
	// where the definitions are made now (ctx.defs): the <defs> of the picture, or in a DefinitionScope its nested
	// <defs> (Canvas.within restores it)
	readonly defs: SvgNode;
	root: SvgNode;
	// (defs, canvas, clips, state, run, inMask and copied are readonly: only the members of Canvas set them, Canvas.within for the
	// time of a place and restores them, clip and paintedIn as the drawing goes on)
	// the transformations of the groups being drawn, composed from the outside (ctx.canvas)
	readonly canvas: Transform;
	// the clips in effect, from the outside (ctx.clips): a list that is never changed, as a clip adds to a new one (clip)
	readonly clips: readonly ActiveClip[];
	// the graphic state where the elements are drawn, from the outside (ctx.state): the attributes that a painting does
	// not hold are these (the groups where the boxes of the objects of a path are put out set them: Finish)
	readonly state: DrawAttrs;
	// the last run of paintings with the same clips (ctx.run)
	readonly run: PaintingRun | undefined;
	// Definitions mapped into the coordinate system of each painting.
	private readonly mapped = new Map<ActiveClip | Fading, Map<string, DrawingDefinition>>();
	// the <clipPath>s of the clips for the texts of the CHTML output, by clip (made when a text first needs one)
	textClips: Map<ActiveClip, DrawingDefinition>;
	readonly inMask: boolean;
	// whether a copy is being drawn (Shape.Group with copy), whose texts have no data-latex (section 39,
	// policy-data-latex)
	readonly copied: boolean;
	// While drawing a pattern motif, collect the possible painted extent before repeating it.
	readonly patternInk?: (extent?: Rect) => void;
	// the size of the picture: the scale of its wrapper, from the math around it (ctx.scale)
	scale: number;
	// the fields of the drawing state that the place takes from an element of SVG around it, which writes them
	// (ctx.inherited, section 16 of the AST document): an animated target (Target), or the element of the text that the
	// picture is in (its fill and stroke opacities). ⊥ where no element gives any. A painting writes the other fields,
	// and those that it sets, itself, 1 too (Painting.writes)
	readonly presentation: readonly Animation[] = [];
	readonly inherited: ReadonlySet<keyof DrawAttrs> | undefined;
	private readonly definitions: DrawingDefinition[] = [];
	// the local ids of the objects of the picture (pgfN, Γ.ids) that the drawing names or refers to, each with its element
	// (a target) if drawn, and the attributes that refer to them (an attribute of a target, the event of an animation),
	// written with the ids unique in the document that the local ids are bound to with the definitions (bindDefinitions);
	// only the objects referred to get ids
	private readonly objects = new Map<string, SvgNode | undefined>();
	private readonly referred = new Set<string>();
	readonly eventSources: ReadonlySet<string> = new Set();
	private pictureNumber = 0;
	readonly objectPrefix: string = "";
	// Inside an event source, keep painted descendants available for SVG hit testing.
	readonly interactive: boolean = false;
	private readonly objectWrites: ((idOf: (n: string) => string) => void)[] = [];

	// textState: the drawing state of the text that the picture is in (undefined: in no text of a picture)
	constructor(wrapper: TikzWrapper, output: "chtml" | "svg", bbox: Rect, textState: DrawAttrs | undefined) {
		this.wrapper = wrapper;
		this.output = output;
		this.bbox = bbox;
		this.canvas = Geometry.identity;
		this.clips = [];
		this.state = textState ?? START_STATE;
		this.run = undefined;
		this.textClips = new Map();
		this.inMask = false;
		this.copied = false;
		this.scale = 1;
		// (in the SVG output, the <svg> of a picture in a text is in the element of the text, whose opacities reach it)
		const inText = output === "svg" && textState !== undefined;
		this.inherited = inText ? new Set<keyof DrawAttrs>(["fop", "dop"]) : undefined;

		var w = bbox.x1 - bbox.x0;
		var h = bbox.y1 - bbox.y0;
		var viewBox = (output === "chtml" ? [bbox.x0, -bbox.y1, w, h] : [bbox.x0, bbox.y0, w, h])
			.map(function (x) {
				return TikzUtil.fixed(x);
			})
			.join(" ");
		this.svg = wrapper.svgElement("svg", {
			xmlns: SVGNS,
			viewBox: viewBox,
			overflow: "visible",
			role: "img",
			focusable: "false"
		});
		// (what a definition draws is no painting of the picture: it starts with the opacities 1, not with those of the
		// text. A definition takes the color of the elements around the place where it is made, for currentColor: the
		// <svg> of the picture, or the nested <defs> of a DefinitionScope)
		this.defs = wrapper.svgElement("defs", inText ? {"fill-opacity": "1", "stroke-opacity": "1"} : {});
		wrapper.adaptor.append(this.svg, this.defs);
		this.root = wrapper.svgElement("g", output === "chtml" ? {transform: "scale(1,-1)"} : {});
		wrapper.adaptor.append(this.svg, this.root);
	}

	/**
	 * f, drawing with the fields of the place given (where the definitions are made, the canvas, the clips, the drawing
	 * state, the run, whether in a mask), which are restored at its end, as Q of PDF restores what q saved; the value of f.
	 */
	within<T>(fields: Partial<CanvasPlace>, f: () => T): T {
		var self = this;
		return TikzUtil.withFields<CanvasPlace, T>(
			this,
			function (c) {
				Object.assign(self, c);
			},
			fields,
			f
		);
	}

	/** Clip: adds a clip to the clips in effect, up to the end of the place around it (within). */
	clip(c: ActiveClip): void {
		Object.assign(this, {clips: [...this.clips, c]});
	}

	/** DefinitionsFor(source): the definitions of a clip or fading keyed by SVG canvas matrix. */
	definitionsFor(source: ActiveClip | Fading): Map<string, DrawingDefinition> {
		let definitions = this.mapped.get(source);
		if (!definitions) {
			definitions = new Map();
			this.mapped.set(source, definitions);
		}
		return definitions;
	}

	/** The run of paintings that the painting just made goes on, or starts (PaintTarget). */
	paintedIn(run: PaintingRun): void {
		Object.assign(this, {run: run});
	}

	/**
	 * Makes an owned definition whose name is assigned when the drawing is placed: where the definitions are made now
	 * (ctx.defs), or in the parent given (its contents then inherit the attributes of the elements around the parent, as
	 * a clip pattern in an animated target or in a picture in a text: PaintTarget).
	 */
	define(kind: string, tag: string, attributes?: SvgAttributes, parent: SvgNode = this.defs): DrawingDefinition {
		const definition: DrawingDefinition = {kind, element: this.element(parent, tag, attributes), references: []};
		this.definitions.push(definition);
		return definition;
	}

	/** Records a write from a reference to its definition, whether an SVG attribute or a CSS property. */
	reference(
		definition: DrawingDefinition,
		node: SvgNode,
		name: string,
		via: "attribute" | "style" = "attribute"
	): void {
		definition.references.push((id) => {
			const value = name === "href" ? "#" + id : "url(#" + id + ")";
			if (via === "style") this.setStyle(node, name, value);
			else this.setAttribute(node, name, value);
		});
	}

	/** PictureScope(items): each picture, including a tile or mask, owns its local ids and event sources. */
	pictureScope(items: readonly Drawable[]) {
		const eventSources = new Set<string>();
		for (const item of items) item.collectEvents?.(eventSources);
		return {
			objectPrefix: ++this.pictureNumber + "/",
			eventSources,
			interactive: false,
			presentation: []
		};
	}

	/** The element of the object of the local id n (its target), which gets the id that n is bound to. */
	nameObject(n: string, element: SvgNode): void {
		this.objects.set(this.objectPrefix + n, element);
	}

	/**
	 * Writes the attribute name of node from the local ids that its value refers to (value gives it from the ids that
	 * they are bound to: #id for an object as the value of an attribute of a target, id.click+1s for an event of an
	 * animation).
	 */
	referObjects(
		node: SvgNode,
		name: string,
		objects: readonly string[],
		value: (idOf: (n: string) => string) => string
	): void {
		const prefix = this.objectPrefix;
		for (const local of objects) {
			const n = prefix + local;
			if (!this.objects.has(n)) this.objects.set(n, undefined);
			this.referred.add(n);
		}
		this.objectWrites.push((idOf) =>
			this.setAttribute(
				node,
				name,
				value((local) => idOf(prefix + local))
			)
		);
	}

	/**
	 * Animate(parent, a, output): the SMIL element of the animation a in parent, which it animates (an attribute: <animate>; a
	 * transformation of the canvas: <animateTransform>, or <animateMotion> along a path, turning with it if asked; output gives
	 * the path data or names the marker attribute). Its begin and end that name objects are written when their
	 * ids are bound.
	 */
	animate(parent: SvgNode, a: Animation, output: AnimationOutput): SvgNode {
		var events = [...a.begin, ...a.end].flatMap((e) => (e.object === undefined ? [] : [e.object]));
		const clock = animationClock(a);
		var smil = smilElement(a, clock, (n) => n, output);
		var element = this.element(parent, smil.kind, smil.attributes);
		if (a.id !== undefined) this.nameObject(a.id, element);
		if (events.length > 0) {
			this.referObjects(element, "begin", events, (idOf) => String(timingAttributes(a, clock, eventTime(idOf)).begin));
			if (a.end.length > 0)
				this.referObjects(element, "end", events, (idOf) => String(timingAttributes(a, clock, eventTime(idOf)).end));
		}
		return element;
	}

	/** Writes each definition's ID together with its references in the tree receiving the math. */
	bindDefinitions(destination: unknown): void {
		const number = tikzGlobalContext.pictureCounter++;
		const scope = typeof Node !== "undefined" && destination instanceof Node ? destination.getRootNode() : undefined;
		const used =
			scope && (scope instanceof Document || scope instanceof ShadowRoot)
				? (id: string) => scope.getElementById(id)
				: (id: string) => this.wrapper.adaptor.getElement("#" + id);
		const counters = new Map<string, number>();
		for (const {kind, element, references} of this.definitions) {
			const prefix = tikzGlobalContext.idPrefix + "-" + number + "-" + kind;
			let n = counters.get(kind) ?? 0;
			while (used(prefix + n)) n++;
			const id = prefix + n;
			counters.set(kind, n + 1);
			this.setAttribute(element, "id", id);
			for (const write of references) write(id);
		}
		// (the objects, in the order in which the drawing named them or referred to them, as the definitions)
		const objectPrefix = tikzGlobalContext.idPrefix + "-" + number + "-object";
		const ids = new Map<string, string>();
		let k = 0;
		for (const [local, element] of this.objects) {
			if (!this.referred.has(local)) continue;
			while (used(objectPrefix + k)) k++;
			const id = objectPrefix + k++;
			ids.set(local, id);
			if (element !== undefined) this.setAttribute(element, "id", id);
		}
		for (const write of this.objectWrites) write((local) => ids.get(local) ?? local);
	}

	/** Append a finished subtree or create and append an element from its name and attributes. */
	element(
		parent: SvgNode,
		...source: [existing: {node: SvgNode}] | [name: string, attributes: SvgAttributes | undefined]
	): SvgNode {
		const child = source.length === 1 ? source[0].node : this.wrapper.svgElement(...source);
		this.wrapper.adaptor.append(parent, child);
		return child;
	}

	/** The last child of the element. */
	lastChild(node: SvgNode): unknown {
		return this.wrapper.adaptor.lastChild(node);
	}

	setAttribute(node: SvgNode, name: string, value: string): void {
		this.wrapper.adaptor.setAttribute(node, name, value);
	}

	setStyle(node: SvgNode, name: string, value: string): void {
		this.wrapper.adaptor.setStyle(node, name, value);
	}
}
