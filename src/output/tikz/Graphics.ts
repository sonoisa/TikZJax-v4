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
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point, Transform, Rect, PathData} from "../../util/tikz/Geometry.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import type {Color} from "../../util/tikz/Colors.js";
import {Colors} from "../../util/tikz/Colors.js";
import {tikzGlobalContext} from "./tikzGlobalContext.js";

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
	draw(g: SvgNode, ctx: Canvas): void;
}

/**
 * The picture of a fading (FadingPicture⟨items, box⟩): its elements and its box, centered on the origin. The lightness
 * of the picture is the opacity of the fading; what is not drawn, and what is out of the box, is transparent
 * (\pgfdeclarefading, a soft mask of the luminosity of the box: pgfcoretransparency.code.tex 15-18, pgfsys-pdftex.def
 * 272-322).
 */
export interface FadingPicture {
	readonly items: readonly Drawable[];
	readonly box: Rect;
}

/** A fading (Fading⟨picture, T⟩): its picture mapped by T. */
export interface Fading {
	readonly picture: FadingPicture;
	readonly T: Transform;
}

/**
 * The drawing state at the start of a picture (\pgfpicture): the colors of the text around and 0.4pt, which it writes
 * (pgfcorescopes.code.tex 234-235), and the initial state of PDF for the rest (butt, miter, 10, solid, nonzero, opaque,
 * the blend mode normal, no soft mask). It is the state of the canvas of a picture of the page, and the initial
 * drawing state of Λ.
 */
export const START_STATE: DrawAttrs = {
	stroke: Colors.current,
	fill: Colors.current,
	lw: 0.4,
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
 * A value of an animation at one of its times (Animation): a color, a number (an opacity, a line width in pt, an angle
 * in degrees, a fraction of the path of a motion), or a point (a translation in pt, or the factors of a scaling).
 */
export type AnimationValue =
	| {readonly kind: "color"; readonly color: Color}
	| {readonly kind: "number"; readonly x: number}
	| {readonly kind: "point"; readonly p: Point}
	| {readonly kind: "visibility"; readonly visible: boolean};

/**
 * The attributes that an animation changes (section 39, policy-animation-output): attributes of its target element,
 * which the elements in it inherit (fill, stroke, the line width, the opacities, the visibility, and the color of a
 * text), and the transformations of its canvas (translate, rotate, scale, skew, and the motion along a path). These
 * are the only names that the output writes as the attribute of an animation.
 */
export const animationAttributes = [
	"fill",
	"stroke",
	"stroke-width",
	"fill-opacity",
	"stroke-opacity",
	"opacity",
	"visibility",
	"color",
	"translate",
	"rotate",
	"scale",
	"skewX",
	"skewY",
	"motion"
] as const;
export type AnimationAttribute = (typeof animationAttributes)[number];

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
export function animationValueText(v: AnimationValue): string {
	var f = TikzUtil.fixed;
	switch (v.kind) {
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

/**
 * The attributes of the SMIL element of an animation over its times (as the driver of SVG puts them:
 * pgfsys-common-svg.def 1331-1392): it begins at its first time and lasts to its last; the key times are the fractions
 * of that interval, each value with the spline from the value before it. One entry (or no interval) sets its value for
 * an indefinite time.
 */
function timingAttributes(a: Animation, event: (e: AnimationEvent, start: number) => string): SvgAttributes {
	var f = TikzUtil.fixed;
	var begin = a.times[0] ?? 0,
		end = a.times[a.times.length - 1] ?? begin;
	var dur = end - begin;
	var values = a.values.map(animationValueText);
	// (the driver keeps the times as dimensions and compares them so: pgfsys-common-svg.def 823, 856, 1342)
	var attrs: SvgAttributes = {
		// (no begin: at the first time; pgfsys-common-svg.def 853-857)
		begin:
			a.begin.length === 0
				? (TikzUtil.compareDimensions(begin, 0) > 0 ? "+" : "") + f(begin) + "s"
				: a.begin.map((e) => event(e, begin)).join(";")
	};
	if (a.end.length > 0) attrs.end = a.end.map((e) => event(e, 0)).join(";");
	if (TikzUtil.compareDimensions(dur, 0) > 0) {
		attrs.dur = f(dur) + "s";
		attrs.calcMode = "spline";
		// (each fraction kept in [0, 1] as a dimension: 1374-1375)
		attrs.keyTimes = a.times
			.map((t) => f(TikzUtil.minDimension(TikzUtil.maxDimension((t - begin) / dur, 0), 1)))
			.join(";");
		attrs.keySplines = a.splines.map((s) => s.map((x) => f(x)).join(" ")).join(";");
		attrs[a.attribute === "motion" ? "keyPoints" : "values"] = values.join(";");
	} else {
		attrs.dur = "indefinite";
		if (a.attribute === "motion") attrs.keyPoints = values[values.length - 1] ?? "0";
		else attrs.to = values[values.length - 1] ?? "";
	}
	// (repeats writes one attribute: repeatDur for a duration, repeatCount for a count, and repeatCount indefinite
	// without either: pgfmoduleanimations.code.tex 391-406)
	const repeat = a.repeat;
	if (repeat !== undefined) {
		if (repeat.dur !== undefined) attrs.repeatDur = f(repeat.dur) + "s";
		else attrs.repeatCount = repeat.count === undefined ? "indefinite" : f(repeat.count);
		if (repeat.accumulate) attrs.accumulate = "sum";
	}
	if (a.restart !== undefined) attrs.restart = a.restart;
	if (a.freeze) attrs.fill = "freeze";
	return attrs;
}

/**
 * The time of an event of an animation: the event of the object (its id from idOf) with its offset from the start,
 * id.event +1s, as the driver of SVG writes it (pgfsys-common-svg.def 804-830).
 */
function eventTime(idOf: (n: string) => string): (e: AnimationEvent, start: number) => string {
	var f = TikzUtil.fixed;
	return function (e, start) {
		var t = e.offset + start;
		var offset = " " + (TikzUtil.compareDimensions(t, 0) < 0 ? "-" : "+") + f(Math.abs(t)) + "s";
		return e.event === undefined
			? offset
			: (e.object === undefined ? "" : idOf(e.object) + ".") + animationEventText(e) + offset;
	};
}

/**
 * SmilElement(a, idOf, path): the SMIL element of the animation a (an attribute: <animate>; a transformation of the
 * canvas: <animateTransform>, or <animateMotion> along a path, turning with it if asked), its name and its attributes:
 * the ids of the objects that its begin and end name from idOf, and the path data of a motion from path, as the shapes
 * write it. The output writes it (Animate).
 */
function smilElement(
	a: Animation,
	idOf: (n: string) => string,
	path: (p: PathData) => string
): {readonly kind: string; readonly attributes: SvgAttributes} {
	var attrs = timingAttributes(a, eventTime(idOf));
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
 * (the CHTML output writes it), and the fill opacity that the element of its lines writes in the SVG output (undefined:
 * it takes it from the place, the target around it).
 */
export interface DrawnText {
	lines: TextLine[];
	M: Transform;
	color: Color;
	opacity: number;
	svgOpacity: number | undefined;
	// the data-latex of the whole text, on the element of its lines (section 39, policy-data-latex)
	latex: string | undefined;
	// the element of the lines of the text is the target of its text part, when it has one (WriteTarget): writes its id,
	// its attributes and its animations on the element, and gives the element that the lines go in. The CHTML
	// output, whose texts are out of the SVG, has no such element (section 38, issue-chtml-animated-text)
	target: (element: SvgNode) => SvgNode;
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
	drawText(text: DrawnText, target: () => SvgNode, canvas: Canvas): void;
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
		return new Canvas(wrapper, output, bbox, Graphics.textState ?? START_STATE);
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

/** The drawing context ctx of the AST document (section 16), with the root of the drawing of a picture. */
export class Canvas {
	wrapper: TikzWrapper;
	output: "chtml" | "svg";
	bbox: Rect;
	svg: SvgNode;
	defs: SvgNode;
	root: SvgNode;
	// (canvas, clips, state, run and inMask are readonly: only the members of Canvas set them, Canvas.within for the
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
	// the definitions of the <mask>s of the fadings drawn in the picture, by fading and by the canvas of the paintings that use
	// them (the paintings of a fading in the same coordinates use one mask), and whether the picture of a mask is being
	// drawn
	masks: Map<object, Map<string, DrawingDefinition>>;
	// the <clipPath>s of the clips for the texts of the CHTML output, by clip (made when a text first needs one)
	textClips: Map<ActiveClip, DrawingDefinition>;
	readonly inMask: boolean;
	// While drawing a pattern motif, collect the possible painted extent before repeating it.
	readonly patternInk?: (extent?: Rect) => void;
	// the size of the picture: the scale of its wrapper, from the math around it (ctx.scale)
	scale: number;
	// the fields of the drawing state that the place takes from the element of the animated target around it, which
	// writes them (ctx.inherited: Target, section 18 of the AST document); ⊥ outside such a target. A painting writes
	// the other fields itself (Painting.writes)
	readonly inherited: ReadonlySet<keyof DrawAttrs> | undefined;
	private readonly definitions: DrawingDefinition[] = [];
	// the local ids of the objects of the picture (pgfN, Γ.ids) that the drawing names or refers to, each with its element
	// (a target) if drawn, and the attributes that refer to them (an attribute of a target, the event of an animation),
	// written with the ids unique in the document that the local ids are bound to with the definitions (bindDefinitions);
	// only the objects referred to get ids
	private readonly objects = new Map<string, SvgNode | undefined>();
	private readonly referred = new Set<string>();
	private readonly objectWrites: ((idOf: (n: string) => string) => void)[] = [];

	constructor(wrapper: TikzWrapper, output: "chtml" | "svg", bbox: Rect, state: DrawAttrs) {
		this.wrapper = wrapper;
		this.output = output;
		this.bbox = bbox;
		this.canvas = Geometry.identity;
		this.clips = [];
		this.state = state;
		this.run = undefined;
		this.masks = new Map();
		this.textClips = new Map();
		this.inMask = false;
		this.scale = 1;
		this.inherited = undefined;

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
		this.defs = wrapper.svgElement("defs");
		wrapper.adaptor.append(this.svg, this.defs);
		this.root = wrapper.svgElement("g", output === "chtml" ? {transform: "scale(1,-1)"} : {});
		wrapper.adaptor.append(this.svg, this.root);
	}

	/**
	 * f, drawing with the fields of the place given (the canvas, the clips, the drawing state, the run, whether in a mask),
	 * which are restored at its end, as Q of PDF restores what q saved.
	 */
	within(
		fields: Partial<Pick<Canvas, "canvas" | "clips" | "state" | "run" | "inMask" | "patternInk" | "inherited">>,
		f: () => void
	): void {
		var self = this;
		TikzUtil.withFields<
			Pick<Canvas, "canvas" | "clips" | "state" | "run" | "inMask" | "patternInk" | "inherited">,
			void
		>(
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

	/** The run of paintings that the painting just made goes on, or starts (PaintTarget). */
	paintedIn(run: PaintingRun): void {
		Object.assign(this, {run: run});
	}

	/**
	 * Makes an owned definition whose name is assigned when the drawing is placed: in the <defs> of the picture, or in
	 * the parent given (its contents then inherit the attributes of the elements around the parent, as a clip pattern
	 * in an animated target: PaintTarget).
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

	/** The element of the object of the local id n (its target), which gets the id that n is bound to. */
	nameObject(n: string, element: SvgNode): void {
		this.objects.set(n, element);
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
		for (const n of objects) {
			if (!this.objects.has(n)) this.objects.set(n, undefined);
			this.referred.add(n);
		}
		this.objectWrites.push((idOf) => this.setAttribute(node, name, value(idOf)));
	}

	/**
	 * Animate(parent, a): the SMIL element of the animation a in parent, which it animates (an attribute: <animate>; a
	 * transformation of the canvas: <animateTransform>, or <animateMotion> along a path, turning with it if asked; path is
	 * the path data of the motion, as the shapes write it). Its begin and end that name objects are written when their
	 * ids are bound.
	 */
	animate(parent: SvgNode, a: Animation, path: (p: PathData) => string): SvgNode {
		var events = [...a.begin, ...a.end].flatMap((e) => (e.object === undefined ? [] : [e.object]));
		var smil = smilElement(a, (n) => n, path);
		var element = this.element(parent, smil.kind, smil.attributes);
		if (a.id !== undefined) this.nameObject(a.id, element);
		if (events.length > 0) {
			this.referObjects(element, "begin", events, (idOf) => String(timingAttributes(a, eventTime(idOf)).begin));
			if (a.end.length > 0)
				this.referObjects(element, "end", events, (idOf) => String(timingAttributes(a, eventTime(idOf)).end));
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

	/** Makes an element and appends it to the parent. */
	element(parent: SvgNode, kind: string, attributes?: SvgAttributes): SvgNode {
		var e = this.wrapper.svgElement(kind, attributes);
		this.wrapper.adaptor.append(parent, e);
		return e;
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
