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
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the <pattern> of a pattern fill (\pgfsys@declarepattern and
 *    \pgfsys@setpatternuncolored), with its contents clipped to the bounding box of the pattern and repeated into the
 *    tiles around, as the tiling patterns of PDF.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import {Geometry} from "../../util/tikz/Geometry.js";
import type {shadingKinds} from "../../util/tikz/GraphicValues.js";
import type {Point, Transform, Rect, PathData} from "../../util/tikz/Geometry.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Color, CmykConversion} from "../../util/tikz/Colors.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {Graphics, START_STATE, animationValueText} from "./Graphics.js";
import type {
	Animation,
	Canvas,
	SvgNode,
	SvgAttributes,
	DrawingDefinition,
	TextLine,
	DrawnText,
	PatternFill,
	DrawAttrs,
	Fading
} from "./Graphics.js";
import {Piece} from "../../util/tikz/PathConstruction.js";

export type {Fill, PatternFill, DrawAttrs, FadingPicture, Fading} from "./Graphics.js";

/** A stop of a shading: a position from 0 to 1 along it, and its color. */
export interface ShadingStop {
	at: number;
	color: Color;
}

/**
 * A shading (Shading⟨kind, stops, focus, T⟩): the colors of the stops along the axis of the shading, in the square of
 * 100bp around the origin: horizontal (x from −50bp to 50bp), vertical (y from −50bp to 50bp), or radial (the distance
 * from the origin, 0 to 50bp, the inner circle at focus), mapped by T. Beyond its ends, a shading keeps their colors.
 */
export interface Shading {
	kind: (typeof shadingKinds)[number];
	stops: ShadingStop[];
	focus: Point;
	T: Transform;
}

/**
 * The result of a picture: the root groups of its layers from the back, its bounding box (pt), the y of its
 * baseline, which is on the base line of the math (pt; the bottom of the box when there is none), and the x of the
 * left and the right of its box in the line (pt: trim left and trim right; the bounding box when they are not given).
 */
export interface TikzResult {
	layers: Shape.Group[];
	bbox: Rect;
	baseline: number | undefined;
	trim: {left: number; right: number};
	// the name of the picture (name=, \tikz@fig@name: the name of the fading of tikzfadingfrompicture)
	name: string | undefined;
}

/** Draws the layers of a picture on the canvas, from the back (section 16 of the AST document). */
export function drawLayers(result: TikzResult, canvas: Canvas): void {
	result.layers.forEach(function (layer) {
		layer.draw(canvas.root, canvas);
	});
}

/** bp in pt (read where it is used: the table of the units is the one of the evaluation). */
function bp(): number {
	return TikzConstants.units.bp;
}

/** The path data of the d attribute (pt, y up). */
function pathData(path: PathData): string {
	return pathDataOf(path, TikzConstants.digits.length);
}

/** The path data of the d attribute, with the numbers to the digits after the point. */
export function pathDataOf(path: PathData, digits: number): string {
	var f = function (x: number): string {
		return TikzUtil.fixed(x, digits);
	};
	var out: string[] = [];
	for (var i = 0; i < path.length; i++) {
		var s = path[i];
		switch (s.op) {
			case "M":
				out.push("M " + f(s.p.x) + " " + f(s.p.y));
				break;
			case "L":
				out.push("L " + f(s.p.x) + " " + f(s.p.y));
				break;
			case "C":
				out.push(
					"C " + f(s.c1.x) + " " + f(s.c1.y) + " " + f(s.c2.x) + " " + f(s.c2.y) + " " + f(s.p.x) + " " + f(s.p.y)
				);
				break;
			case "Z":
				out.push("Z");
				break;
		}
	}
	return out.join(" ");
}

/** matrix(a b c d e f) of the transformation. */
export function matrix(t: Transform): string {
	return (
		"matrix(" +
		[t.a, t.b, t.c, t.d, t.e, t.f]
			.map(function (x) {
				return TikzUtil.fixed(x, TikzConstants.digits.transform);
			})
			.join(" ") +
		")"
	);
}

/** Sets a color: as an attribute, or as a CSS property in the style for a color-mix(). */
function setColor(ctx: Canvas, node: SvgNode, name: string, color: Color, cmyk: CmykConversion): void {
	var c = Colors.css(color, cmyk);
	if (c.mix) {
		ctx.setStyle(node, name, c.value);
	} else {
		ctx.setAttribute(node, name, c.value);
	}
}

/** The path transformed by t. */
export function mapPath(t: Transform, path: PathData): PathData {
	var f = function (p: Point): Point {
		return Geometry.apply(t, p);
	};
	return path.map(function (s) {
		return Geometry.mapSegment(f, s);
	});
}

/**
 * Area(path, rule, paint): the inside of the path (by the rule) painted by the paint server of the id (a gradient
 * or a pattern in the <defs>). A shape that shows something only inside a path is drawn this way: what the browser
 * counts in getBBox, which MathJax uses for the highlight of a math, is then the path, as it is for the other
 * elements (section 15 of the AST document).
 */
function area(ctx: Canvas, g: SvgNode, path: PathData, rule: string, paint: DrawingDefinition): SvgNode {
	const outline = ctx.element(g, "path", {d: pathData(path), "fill-rule": rule, stroke: "none"});
	ctx.reference(paint, outline, "fill");
	return outline;
}

/** The integer shifts whose copy of [lo, hi] intersects the interior of the tile [0, step]. */
function tileShifts(lo: number, hi: number, step: number): {first: number; end: number} | undefined {
	const first = Math.floor(-hi / step) + 1,
		end = Math.ceil(1 - lo / step);
	return step > 0 && Number.isSafeInteger(first) && Number.isSafeInteger(end) && end > first ? {first, end} : undefined;
}

/** A row of count equally spaced copies of one definition, in drawing order. Each doubling reuses the previous row. */
function tileRow(ctx: Canvas, tile: DrawingDefinition, count: number, dx: number, dy: number): DrawingDefinition {
	if (count === 1) return tile;
	const half = Math.floor(count / 2);
	const block = tileRow(ctx, tile, half, dx, dy);
	const row = ctx.define("row", "g");
	ctx.reference(block, ctx.element(row.element, "use"), "href");
	ctx.reference(
		block,
		ctx.element(row.element, "use", {x: TikzUtil.fixed(half * dx), y: TikzUtil.fixed(half * dy)}),
		"href"
	);
	if (count % 2)
		ctx.reference(
			tile,
			ctx.element(row.element, "use", {x: TikzUtil.fixed(2 * half * dx), y: TikzUtil.fixed(2 * half * dy)}),
			"href"
		);
	return row;
}

/**
 * DrawPattern(fill): the <pattern> of the pattern fill, and its id. Its tile is fixed to the canvas of the picture
 * (patternUnits userSpaceOnUse, with the transformation of transform canvas undone), mapped by the tile transformation
 * of the pattern. Its contents are clipped to the bounding box of the pattern, which may be larger than the tile: as
 * in the tiling patterns of PDF, the parts of the contents of the tiles around fall in the tile, so each copy of the
 * contents whose box meets the tile is drawn, shifted by the tile.
 */
function drawPattern(fill: PatternFill, ctx: Canvas): DrawingDefinition | undefined {
	var f = TikzUtil.fixed;
	var pat = fill.pattern,
		w = pat.tile.x,
		h = pat.tile.y;
	if (!(w > 0 && h > 0)) return undefined;
	var attrs: SvgAttributes = {patternUnits: "userSpaceOnUse", width: f(w), height: f(h)};
	var T = Geometry.compose(Geometry.inverse(ctx.canvas), pat.T);
	if (!Geometry.isIdentity(T)) {
		attrs.patternTransform = matrix(T);
	}
	const pattern = ctx.define("pattern", "pattern", attrs);

	var color = pat.colored ? Colors.gray(0) : fill.color;
	const tile = ctx.define("tile", "g");
	const g = tile.element;
	setColor(ctx, g, "color", color, "product");
	let ink: Rect | undefined;
	function includeInk(box = {x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity}): void {
		ink = Geometry.extend(Geometry.extend(ink, {x: box.x0, y: box.y0}), {x: box.x1, y: box.y1});
	}
	ctx.within(
		{
			canvas: Geometry.identity,
			clips: [],
			run: undefined,
			state: START_STATE,
			patternInk: includeInk,
			inherited: undefined
		},
		function () {
			pat.items.forEach(function (item) {
				item.draw(g, ctx);
			});
		}
	);
	if (!ink) return pattern;
	if (ink.x0 < pat.ll.x || ink.y0 < pat.ll.y || ink.x1 > pat.ur.x || ink.y1 > pat.ur.y) {
		const clip = ctx.define("clip", "clipPath");
		ctx.element(clip.element, "path", {d: pathData(Piece.segments(Piece.rectangle(pat.ll, pat.ur, false)))});
		ctx.reference(clip, g, "clip-path");
	}
	const x = tileShifts(Math.max(ink.x0, pat.ll.x), Math.min(ink.x1, pat.ur.x), w),
		y = tileShifts(Math.max(ink.y0, pat.ll.y), Math.min(ink.y1, pat.ur.y), h);
	if (!x || !y) return pattern;
	const column = tileRow(ctx, tile, y.end - y.first, 0, h);
	const grid = tileRow(ctx, column, x.end - x.first, w, 0);
	ctx.reference(grid, ctx.element(pattern.element, "use", {x: f(x.first * w), y: f(y.first * h)}), "href");
	return pattern;
}

/** Conservative extent of emitted path coordinates, expanded for the stroke caps and joins. */
function pathInk(path: PathData, radius = 0): Rect | undefined {
	const b = Geometry.pathRange(path);
	const f = TikzUtil.fixed;
	return (
		b && {
			x0: Number(f(b.x0)) - radius,
			y0: Number(f(b.y0)) - radius,
			x1: Number(f(b.x1)) + radius,
			y1: Number(f(b.y1)) + radius
		}
	);
}

/** Adds a stop of a gradient. */
function stop(ctx: Canvas, gradient: SvgNode, offset: number, color: Color): void {
	var s = ctx.element(gradient, "stop", {offset: TikzUtil.fixed(offset)});
	setColor(ctx, s, "stop-color", color, "table");
}

/**
 * The presentation attributes of the drawing state, which the elements in an element inherit (as the groups of the
 * driver of SVG give them to what they hold: pgfsys-common-svg.def 437-500), in the order in which a painting writes
 * them: for each, the field of the drawing state, the attribute of SVG, whether it is one of the fill or of the
 * stroke, its value in a state (undefined: it is not written on a group, as a pattern fill, whose <pattern> is made
 * for the painting that uses it), and whether a painting outside an animated target leaves it out (its value is that
 * of SVG, or of the paintings of TikZJax without it). An animation of such an attribute animates the element of its
 * target, and the elements in it that take the attribute from the place animate with it (Target).
 */
const PRESENTATION: readonly {
	readonly field: keyof DrawAttrs;
	readonly attribute: string;
	readonly of: "fill" | "stroke";
	readonly value: (s: DrawAttrs) => Color | PresentationText | undefined;
	readonly implied: (s: DrawAttrs) => boolean;
}[] = [
	{
		field: "fill",
		attribute: "fill",
		of: "fill",
		value: (s) => (s.fill === "stroke" ? s.stroke : s.fill.kind === "color" ? s.fill : undefined),
		implied: () => false
	},
	{
		field: "rule",
		attribute: "fill-rule",
		of: "fill",
		value: (s) => presentationText(s.rule),
		implied: (s) => s.rule === "nonzero"
	},
	{
		field: "fop",
		attribute: "fill-opacity",
		of: "fill",
		value: (s) => presentationText(TikzUtil.fixed(s.fop)),
		implied: (s) => s.fop === 1
	},
	{field: "stroke", attribute: "stroke", of: "stroke", value: (s) => s.stroke, implied: () => false},
	{
		field: "lw",
		attribute: "stroke-width",
		of: "stroke",
		value: (s) => presentationText(TikzUtil.fixed(s.lw)),
		implied: () => false
	},
	{
		field: "cap",
		attribute: "stroke-linecap",
		of: "stroke",
		value: (s) => presentationText(lineCap(s.cap)),
		implied: () => false
	},
	{
		field: "join",
		attribute: "stroke-linejoin",
		of: "stroke",
		value: (s) => presentationText(s.join),
		implied: () => false
	},
	{
		field: "miter",
		attribute: "stroke-miterlimit",
		of: "stroke",
		value: (s) => presentationText(TikzUtil.fixed(s.miter)),
		implied: () => false
	},
	{
		field: "dash",
		attribute: "stroke-dasharray",
		of: "stroke",
		value: (s) => presentationText(dashArray(s.dash)),
		implied: (s) => s.dash.length === 0
	},
	{
		field: "dashPhase",
		attribute: "stroke-dashoffset",
		of: "stroke",
		value: (s) => presentationText(TikzUtil.fixed(s.dashPhase)),
		implied: (s) => s.dash.length === 0 || s.dashPhase === 0
	},
	{
		field: "dop",
		attribute: "stroke-opacity",
		of: "stroke",
		value: (s) => presentationText(TikzUtil.fixed(s.dop)),
		implied: (s) => s.dop === 1
	}
];

/** The value of a presentation attribute that is not a color: the text that the attribute gets (PRESENTATION). */
type PresentationText = {readonly kind: "text"; readonly text: string};

function presentationText(text: string): PresentationText {
	return {kind: "text", text: text};
}

/** The value of stroke-dasharray of a dash pattern (none: solid). */
function dashArray(dash: readonly number[]): string {
	return dash.length === 0 ? "none" : dash.map((x) => TikzUtil.fixed(x)).join(" ");
}

/** The value of stroke-linecap of a line cap of TikZ. */
function lineCap(cap: string): string {
	return cap === "rect" ? "square" : cap;
}

/**
 * The value of an attribute of a target: its text, or the local id of an object of the picture (its IRI, ObjectIri of
 * section 21: written as #id with the id that it is bound to, Canvas.referObjects).
 */
export type AttributeValue =
	| {readonly kind: "text"; readonly text: string}
	| {readonly kind: "object"; readonly id: string};

/**
 * ObjectIri(i) of section 21: the IRI of the object of the id i of the picture, # and the id (\tikzrdfhashmark and the
 * id: tikzlibraryrdf.code.tex 54, 58, 133). The only maker of that text: the meaning of a macro of the RDF engine, the
 * term of a name without an id (of the empty id) and the key of a container take it of the local id, the output of
 * the id that the local id is bound to.
 */
/** @spec ObjectIri */
export function objectIri(id: string): string {
	/** @branch ObjectIri[run] */
	return "#" + id;
}

/**
 * An attribute that a library gives a target (TargetOf of section 21): its name, one that a library registered
 * (allowTargetAttributes), and its value.
 */
export interface TargetAttribute {
	readonly name: string;
	readonly value: AttributeValue;
}

// the names of the attributes of the targets that the libraries registered (allowTargetAttributes)
const targetAttributeNames = new Set<string>();

/**
 * Registers the names of the attributes that a library gives the targets, which the data of a picture read back from
 * MathML may have (PictureData; section 39, policy-animation-output: no href, no event attribute). A library calls it
 * when it is loaded, before any picture is read.
 */
export function allowTargetAttributes(names: readonly string[]): void {
	for (const n of names) targetAttributeNames.add(n);
}

/** Whether a name is that of an attribute of the targets that a library registered (allowTargetAttributes). */
export function isTargetAttribute(name: string): boolean {
	return targetAttributeNames.has(name);
}

/**
 * The parts of an object that a target can be (OpenTarget; the types of the id scopes of PGF, pgfmoduleshapes.code.tex
 * 79-108, that the attribute table of the animations names, tikzlibraryanimations.code.tex 666-689): the object itself,
 * the background of a node, the path of a path and of the background of a node, the view, and a text part of a node,
 * by the name of its part in the shape (text, lower, …: a word, TextPart).
 */
export const objectParts = ["object", "background", "path", "background.path", "view"] as const;
export type TargetPart = string;

/** Whether a name is that of a part that a target can be (an object part, or the name of a text part). */
export function isTargetPart(name: string): boolean {
	return (objectParts as readonly string[]).includes(name) || /^[a-z]+$/.test(name);
}

/**
 * What the target of a part of an object writes on the element that draws the part (WriteTarget): the local id of its
 * object (none when the object has no id name), the part, the attributes that the libraries gave it in their order,
 * and its animations.
 */
export interface ObjectTarget {
	readonly id: string | undefined;
	readonly part: TargetPart;
	readonly attributes: readonly TargetAttribute[];
	readonly animations: readonly Animation[];
}

/** The field of the drawing state that the base value of an animation of a presentation attribute sets (Target). */
function baseState(a: Animation): Partial<DrawAttrs> {
	const field = PRESENTATION.find((p) => p.attribute === a.attribute)?.field;
	const v = a.base;
	if (field === undefined || v === undefined) return {};
	switch (v.kind) {
		case "color":
			return field === "fill" || field === "stroke" ? {[field]: v.color} : {};
		case "number":
			return field === "lw" || field === "fop" || field === "dop" ? {[field]: v.x} : {};
		default:
			return {};
	}
}

/**
 * WritePresentation(node, p, s): the presentation attribute p of the state s on the node (a color as setColor writes
 * it); false when it is not written (PRESENTATION).
 */
function writePresentation(ctx: Canvas, node: SvgNode, p: (typeof PRESENTATION)[number], s: DrawAttrs): boolean {
	const v = p.value(s);
	if (v === undefined) return false;
	if (v.kind === "text") ctx.setAttribute(node, p.attribute, v.text);
	else setColor(ctx, node, p.attribute, v, "product");
	return true;
}

/**
 * WriteTarget(element, t): the target t on the element that draws its part: its name (an object by its id, a part by
 * its id and its part, as the events refer to them), its attributes in their order (a later one of a name over an
 * earlier one, as setAttribute), and its animations, each SMIL element a
 * direct child of the element that it animates, which the elements in it inherit (as the driver of SVG animates the
 * id scope: pgfsys-common-svg.def 240-246, 838-875). The base value of an attribute is the attribute of the element; a
 * transformation of the canvas animates a <g> of its own around the rest, in the transformation of the animation (a
 * <g> around, and its inverse inside: \pgfsysanimkeycanvastransform). Gives the element that the drawing of the part
 * goes in (section 18 of the document of the AST and the shapes).
 */
function writeTarget(ctx: Canvas, element: SvgNode, t: ObjectTarget): SvgNode {
	if (t.id !== undefined) ctx.nameObject(t.part === "object" ? t.id : t.id + "." + t.part, element);
	for (const {name, value: v} of t.attributes) {
		switch (v.kind) {
			case "text":
				ctx.setAttribute(element, name, v.text);
				break;
			case "object":
				ctx.referObjects(element, name, [v.id], (idOf) => objectIri(idOf(v.id)));
				break;
		}
	}
	var inner = element;
	for (const a of t.animations) {
		const T = a.canvas;
		if (T === undefined) {
			const base = a.base;
			if (base?.kind === "color") setColor(ctx, element, a.attribute, base.color, "product");
			else if (base !== undefined) ctx.setAttribute(element, a.attribute, animationValueText(base));
			ctx.animate(element, a, pathData);
		} else {
			const pre = ctx.element(inner, "g", Geometry.isIdentity(T) ? {} : {transform: matrix(T)});
			const canvas = ctx.element(pre, "g");
			ctx.animate(canvas, a, pathData);
			inner = ctx.element(canvas, "g", Geometry.isIdentity(T) ? {} : {transform: matrix(Geometry.inverse(T))});
		}
	}
	return inner;
}

export abstract class Shape {
	/**
	 * Draws the shape: appends its SVG elements to the group g, and returns the group to draw the elements after it
	 * into (g, or the clipped group of a Clip).
	 * @param g the SVG group to draw into
	 * @param ctx the context of the drawing
	 */
	abstract draw(g: SvgNode, ctx: Canvas): void;
}

/**
 * The effects with which a painting is painted: a soft mask (a fading, in the coordinates of the picture), an opacity
 * of the whole (a transparency group), a blend mode, and whether it is isolated (a transparency group whose elements
 * blend among themselves, not with what is under it).
 */
interface Effects {
	mask: Fading | undefined;
	opacity: number;
	blend: string;
	isolated: boolean;
}

/**
 * EffectsElement(g, e): a <g> in g with the effects (out of the clips: the paintings in it are clipped one by one, so
 * that the effects apply over what is under it). The mask is mapped from the picture into the coordinates of g.
 */
function effectsElement(g: SvgNode, ctx: Canvas, e: Effects): SvgNode {
	var attrs: SvgAttributes = {};
	const mask = e.mask === undefined ? undefined : drawFading(e.mask, ctx);
	if (e.opacity !== 1) {
		attrs.opacity = TikzUtil.fixed(e.opacity);
	}
	var group = ctx.element(g, "g", attrs);
	if (mask !== undefined) ctx.reference(mask, group, "mask");
	// (the blend mode and the isolation are properties of CSS: mix-blend-mode, isolation)
	if (e.blend !== "normal") {
		ctx.setStyle(group, "mix-blend-mode", e.blend.replace(/ /g, "-"));
	}
	if (e.isolated) {
		ctx.setStyle(group, "isolation", "isolate");
	}
	return group;
}

/**
 * DrawIn(group, items, canvas, state, inherited): the items drawn in the <g> group, with the canvas and the part state
 * of the drawing state over that of the place (ctx.state, as q and Q of PDF); the clips of the items end with them. The
 * items take from the target around the fields that the part does not set (ctx.inherited), unless inherited is given
 * (the target itself: Target).
 */
function drawIn(
	group: SvgNode,
	ctx: Canvas,
	items: Shape[],
	canvas: Transform,
	state: Partial<DrawAttrs>,
	inherited: ReadonlySet<keyof DrawAttrs> | undefined = without(ctx.inherited, state)
): void {
	// (the part state over that of the place, in the canvas of the group: StateWith)
	const parentInk = ctx.patternInk;
	// Project the control box through the same rounded SVG matrix that this group emits.
	let patternInk = parentInk;
	if (parentInk && !Geometry.isIdentity(canvas)) {
		const entry = (v: number) => Number(TikzUtil.fixed(v, TikzConstants.digits.transform));
		const T = {
			a: entry(canvas.a),
			b: entry(canvas.b),
			c: entry(canvas.c),
			d: entry(canvas.d),
			e: entry(canvas.e),
			f: entry(canvas.f)
		};
		patternInk = (b?: Rect) => {
			if (!b) {
				parentInk();
				return;
			}
			let box: Rect | undefined;
			for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) box = Geometry.extend(box, Geometry.apply(T, {x, y}));
			parentInk(box);
		};
	}
	ctx.within({canvas: Geometry.compose(ctx.canvas, canvas), patternInk}, function () {
		ctx.within({state: stateWith(ctx, state), clips: ctx.clips, inherited}, function () {
			items.forEach(function (item) {
				item.draw(group, ctx);
			});
		});
	});
}

/** The fields that the place inherits, without those that a part of the drawing state sets (DrawIn). */
function without(
	inherited: ReadonlySet<keyof DrawAttrs> | undefined,
	part: Partial<DrawAttrs>
): ReadonlySet<keyof DrawAttrs> | undefined {
	return inherited && new Set([...inherited].filter((f) => part[f] === undefined));
}

/**
 * StateWith(part): the drawing state where the elements are drawn (ctx.state) with the part of a group or of a painting
 * over it. A soft mask in a part is in the coordinates where the part applies (those of the group where it was
 * written, ctx.canvas): it is mapped into those of the picture, as the mask of ctx.state is.
 */
function stateWith(ctx: Canvas, part: Partial<DrawAttrs>): DrawAttrs {
	var mask = part.mask;
	return {
		...ctx.state,
		...part,
		...(mask !== undefined ? {mask: {picture: mask.picture, T: Geometry.compose(ctx.canvas, mask.T)}} : {})
	};
}

/**
 * A painting (Paint, Shade, Text, TransparencyGroup): it holds the part gs of the drawing state written in its box, and
 * is painted in its drawing state (gs over that where it is drawn: StateWith) with the blend mode and the soft mask of
 * that state, as PDF paints each painting with those of its graphics state: into a <g> with them (EffectsElement), in
 * which the state has none (a picture in a text there starts without them).
 */
export abstract class Painting extends Shape {
	// the part of the drawing state written in the box where the painting was made (Λ.outState)
	gs: Partial<DrawAttrs>;

	constructor(gs: Partial<DrawAttrs>) {
		super();
		this.gs = gs;
	}

	/** Paints itself into g in its drawing state s (in the <g> of the effects, when it has them). */
	protected abstract paint(g: SvgNode, ctx: Canvas, s: DrawAttrs): void;

	/**
	 * Writes(field, implied): whether the painting writes the field of its drawing state: in an animated target, unless
	 * it takes the field from the element of the target (ctx.inherited: neither it nor a group between sets it), as the
	 * elements of TikZ inherit what their groups set; elsewhere, unless the value is implied (PRESENTATION).
	 */
	protected writes(ctx: Canvas, field: keyof DrawAttrs, implied: boolean): boolean {
		return ctx.inherited === undefined ? !implied : this.gs[field] !== undefined || !ctx.inherited.has(field);
	}

	draw(g: SvgNode, ctx: Canvas): void {
		var s = stateWith(ctx, this.gs);
		if (s.blend === "normal" && s.mask === undefined) {
			this.paint(g, ctx, s);
			return;
		}
		var group = effectsElement(g, ctx, {mask: s.mask, opacity: 1, blend: s.blend, isolated: false});
		var self = this;
		ctx.within({state: {...ctx.state, blend: "normal", mask: undefined}}, function () {
			self.paint(group, ctx, {...s, blend: "normal", mask: undefined});
		});
	}
}

/** A child sequence accepts drawings only for the layer where it was opened. */
export interface DrawingSequence {
	readonly group: Shape.Group;
	run<T>(draw: () => T): T;
}

export namespace Shape {
	/** Paint⟨path, fill, stroke, gs⟩: fills and strokes the path. */
	export class Paint extends Painting {
		readonly kind = "Paint";
		path: PathData;
		fill: boolean;
		stroke: boolean;

		constructor(path: PathData, fill: boolean, stroke: boolean, gs: Partial<DrawAttrs>) {
			super(gs);
			this.path = path;
			this.fill = fill;
			this.stroke = stroke;
		}

		/** Draws the <path> with the attributes gs (its part over those of the place where its box is put out). */
		protected paint(g: SvgNode, ctx: Canvas, gs: DrawAttrs): void {
			if (this.path.length === 0) {
				return;
			}
			ctx.patternInk?.(
				pathInk(
					this.path,
					this.stroke ? (Number(TikzUtil.fixed(gs.lw)) * Math.max(2, Number(TikzUtil.fixed(gs.miter)))) / 2 : 0
				)
			);
			var fill = gs.fill === "stroke" ? gs.stroke : gs.fill;
			var p = ctx.element(paintTarget(g, ctx), "path", {d: pathData(this.path)});
			// (the attributes of the fill when it fills, else fill none, and those of the stroke when it strokes, else
			// stroke none; each that it writes: Writes. A pattern fill is its <pattern>, made for the painting)
			for (const a of PRESENTATION) {
				if (!(a.of === "fill" ? this.fill : this.stroke)) {
					if (a.field === a.of) ctx.setAttribute(p, a.of, "none");
				} else if (a.field === "fill" && fill.kind === "pattern") {
					const pattern = drawPattern(fill, ctx);
					if (pattern === undefined) ctx.setAttribute(p, "fill", "none");
					else ctx.reference(pattern, p, "fill");
				} else if (this.writes(ctx, a.field, a.implied(gs))) {
					writePresentation(ctx, p, a, gs);
				}
			}
		}
	}

	/**
	 * Shade⟨path, sh, rule, gs⟩: paints the inside of the path (by the rule: nonzero or evenodd) with the shading, in
	 * its drawing state (a painting of the graphics state, as a fill: its blend mode and its soft mask apply).
	 */
	export class Shade extends Painting {
		readonly kind = "Shade";
		path: PathData;
		sh: Shading;
		rule: string;

		constructor(path: PathData, sh: Shading, rule: string = "nonzero", gs: Partial<DrawAttrs> = {}) {
			super(gs);
			this.path = path;
			this.sh = sh;
			this.rule = rule;
		}

		/**
		 * The area of the path, painted by the gradient of the shading (in the coordinates of the shading:
		 * gradientTransform = T). The range of the shading, fitted to the box of the path (\pgfshadepath), holds the
		 * path, so this is the range clipped by the path, as PGF draws it (section 15 of the AST document).
		 */
		protected paint(g: SvgNode, ctx: Canvas): void {
			if (this.path.length === 0) {
				return;
			}
			ctx.patternInk?.(pathInk(this.path));
			var sh = this.sh;
			var f = TikzUtil.fixed;
			var r = 50 * bp();
			var attrs: SvgAttributes = {
				gradientUnits: "userSpaceOnUse",
				spreadMethod: "pad",
				gradientTransform: matrix(sh.T)
			};
			// (the axis of the shading: x or y from −50bp to 50bp, or the circle of 50bp with the inner circle at focus)
			var gradient =
				sh.kind === "radial"
					? ctx.define("grad", "radialGradient", {
							...attrs,
							cx: "0",
							cy: "0",
							r: f(r),
							fx: f(sh.focus.x),
							fy: f(sh.focus.y)
						})
					: ctx.define("grad", "linearGradient", {
							...attrs,
							...(sh.kind === "horizontal"
								? {x1: f(-r), y1: "0", x2: f(r), y2: "0"}
								: {x1: "0", y1: f(-r), x2: "0", y2: f(r)})
						});
			sh.stops.forEach(function (s) {
				stop(ctx, gradient.element, s.at, s.color);
			});
			area(ctx, paintTarget(g, ctx), this.path, this.rule, gradient);
		}
	}

	/**
	 * Clip⟨path, rule⟩: clips the elements after it in its group. The clip is a part of the graphics state, which each
	 * painting after it uses (paintTarget), as the clip of PDF.
	 */
	export class Clip extends Shape {
		readonly kind = "Clip";
		path: PathData;
		rule: string;

		constructor(path: PathData, rule: string) {
			super();
			this.path = path;
			this.rule = rule;
		}

		/** Adds the clip to the clips in effect (in the coordinates of the picture), up to the end of its group. */
		draw(g: SvgNode, ctx: Canvas): void {
			ctx.clip({path: mapPath(ctx.canvas, this.path), rule: this.rule});
		}
	}

	/**
	 * Group⟨items, canvas, state⟩: the elements, transformed by canvas, with the part state of the drawing state under
	 * them (the place where a box is put out: Finish).
	 */
	export class Group extends Shape {
		readonly kind = "Group";
		items: Shape[];
		canvas: Transform;
		state: Partial<DrawAttrs>;

		constructor(items: Shape[] = [], canvas: Transform = Geometry.identity, state: Partial<DrawAttrs> = {}) {
			super();
			this.items = items;
			this.canvas = canvas;
			this.state = state;
		}

		/** Adds an element to the end (emit of the specification; only while the picture is evaluated). */
		add(item: Shape): void {
			this.items.push(item);
		}

		/** Draws a <g> with the canvas in g, and the items in it. */
		draw(g: SvgNode, ctx: Canvas): void {
			var group = ctx.element(g, "g", Geometry.isIdentity(this.canvas) ? {} : {transform: matrix(this.canvas)});
			drawIn(group, ctx, this.items, this.canvas, this.state);
		}
	}

	/**
	 * Target⟨id, part, content, attributes, animations⟩: the id scope of an object or of a part (\pgfidscope), which an
	 * animation or an attribute of a library refers to (section 21, OpenTarget); content is what it draws, a group whose state is
	 * the drawing state written in its box before it opened (the paintings in it have the part written since), as the
	 * content of a transparency group: a <g>, on which the target is written (WriteTarget). An animated target writes
	 * the presentation attributes of its state on its <g>, with the base values of its animations, and the elements in
	 * it take from the <g> what neither they nor a group between set (ctx.inherited, Writes), so that an animated
	 * attribute reaches them, as the elements of TikZ inherit from the group of the id scope (pgfsys-common-svg.def
	 * 240-246, 437-500); a target without animations writes no state, and the elements in it take from the place around.
	 */
	export class Target extends Shape implements ObjectTarget {
		readonly kind = "Target";
		id: string | undefined;
		part: TargetPart;
		content: Group;
		attributes: readonly TargetAttribute[];
		animations: Animation[];

		constructor(
			id: string | undefined,
			part: TargetPart,
			content: Group,
			attributes: readonly TargetAttribute[],
			animations: Animation[]
		) {
			super();
			this.id = id;
			this.part = part;
			// (the base value of an animation of a presentation attribute is the state of the content: it is the attribute
			// of the <g>, which the elements in it inherit)
			var base: Partial<DrawAttrs> = {};
			for (const a of animations) base = {...base, ...baseState(a)};
			this.content = new Group(content.items, content.canvas, {...content.state, ...base});
			this.attributes = attributes;
			this.animations = animations;
		}

		draw(g: SvgNode, ctx: Canvas): void {
			var group = ctx.element(g, "g");
			var inherited = without(ctx.inherited, this.content.state);
			if (this.animations.length > 0) {
				const s = stateWith(ctx, this.content.state);
				inherited = new Set(PRESENTATION.filter((p) => writePresentation(ctx, group, p, s)).map((p) => p.field));
			}
			var inner = writeTarget(ctx, group, this);
			drawIn(inner, ctx, this.content.items, Geometry.identity, this.content.state, inherited);
		}
	}

	/**
	 * TransparencyGroup⟨content, isolated, gs⟩: the elements of content painted as one painting (\pgftransparencygroup),
	 * with the fill opacity of its drawing state (the driver of SVG puts it on the group, pgfsys-common-svg.def
	 * 136-142) and, as every painting, its blend mode and soft mask. Inside it they start again (PDF resets them at the
	 * start of a group): content is a group whose state has opacity 1, the blend mode inner (blend group), no mask.
	 */
	export class TransparencyGroup extends Painting {
		readonly kind = "TransparencyGroup";
		content: Group;
		isolated: boolean;

		constructor(isolated: boolean, content: Group, gs: Partial<DrawAttrs>) {
			super(gs);
			this.content = content;
			this.isolated = isolated;
		}

		protected paint(g: SvgNode, ctx: Canvas, s: DrawAttrs): void {
			var group = effectsElement(g, ctx, {mask: undefined, opacity: s.fop, blend: "normal", isolated: this.isolated});
			this.content.draw(group, ctx);
		}
	}

	/**
	 * Text⟨box, M, color, opacity, gs, target⟩: a text part of a node, drawn by the wrapper (section 17 of the AST
	 * document), with the part gs of the drawing state written in its box (as a Paint): its opacity is the text opacity,
	 * or the fill opacity of its state, which it takes from the animated target around unless it has its own (Writes;
	 * the fill opacity of its element in the SVG output); it is painted with the blend mode and the soft mask of its
	 * state. The element of its lines is the element that draws the text part, on which its target, if it has one, is
	 * written (WriteTarget: the color and the fill opacity of the text are attributes of that element, which the glyphs
	 * take). A picture in it starts from the drawing state of the text (gs over that of its place), without the effects,
	 * which its <g> has.
	 */
	export class Text extends Painting {
		readonly kind = "Text";
		lines: TextLine[];
		M: Transform;
		color: Color;
		opacity: number | undefined;
		latex: string | undefined;
		target: ObjectTarget | undefined;

		constructor(
			lines: TextLine[],
			M: Transform,
			color: Color,
			opacity: number | undefined,
			gs: Partial<DrawAttrs>,
			latex: string | undefined,
			target: ObjectTarget | undefined
		) {
			super(gs);
			this.lines = lines;
			this.M = M;
			this.color = color;
			this.opacity = opacity;
			this.latex = latex;
			this.target = target;
		}

		protected paint(g: SvgNode, ctx: Canvas, s: DrawAttrs): void {
			ctx.patternInk?.();
			var target = this.target;
			var own = this.opacity !== undefined || this.writes(ctx, "fop", s.fop === 1);
			var text: DrawnText = {
				lines: this.lines,
				M: this.M,
				color: this.color,
				opacity: this.opacity ?? s.fop,
				svgOpacity: !own || (ctx.inherited === undefined && this.opacity === 1) ? undefined : (this.opacity ?? s.fop),
				latex: this.latex,
				target: (element) => (target === undefined ? element : writeTarget(ctx, element, target))
			};
			// (a picture in the text is drawn in the drawing state of the text, as TikZ puts out the box of the text
			// in the scope of the node after its options are used: tikz.code.tex 4109)
			Graphics.inText(s, function () {
				ctx.wrapper.drawText(
					text,
					function () {
						return paintTarget(g, ctx);
					},
					ctx
				);
			});
		}
	}
}

/**
 * PaintTarget(g): where a painting in the group g goes, clipped by the clips in effect: g without clips; else the inside
 * of the patterns of the clips, one in another, whose areas are painted in g (each clip is a <pattern> whose tile is the
 * range of the path, painted on the area of the path: section 15 of the AST document). The paintings that follow one
 * another in g with the same clips share their patterns (the run of the canvas); anything else drawn in g ends it, so
 * that the order of the paintings is kept. A clip without area shows nothing.
 */
function paintTarget(g: SvgNode, ctx: Canvas): SvgNode {
	var clips = ctx.clips;
	if (clips.length === 0) {
		return g;
	}
	var run = ctx.run;
	if (
		run !== undefined &&
		run.parent === g &&
		run.last === ctx.lastChild(g) &&
		run.clips.length === clips.length &&
		run.clips.every(function (c, i) {
			return c === clips[i];
		})
	) {
		return run.node;
	}
	var f = TikzUtil.fixed;
	var local = Geometry.inverse(ctx.canvas);
	var target = g,
		last: SvgNode | undefined = undefined;
	for (var i = 0; i < clips.length; i++) {
		var path = mapPath(local, clips[i].path);
		var r = Geometry.pathRange(path);
		if (r === undefined || r.x1 - r.x0 <= 0 || r.y1 - r.y0 <= 0) {
			return ctx.wrapper.svgElement("g");
		}
		// (in an animated target, the <pattern> is in the place of its area, so that the paintings in it inherit from the
		// element of the target as those outside the clip do; its area then paints it with the fill opacity 1, which
		// they take)
		const inTarget = ctx.inherited !== undefined;
		const pattern = ctx.define(
			"pattern",
			"pattern",
			{
				patternUnits: "userSpaceOnUse",
				x: f(r.x0),
				y: f(r.y0),
				width: f(r.x1 - r.x0),
				height: f(r.y1 - r.y0)
			},
			inTarget ? target : undefined
		);
		var a = area(ctx, target, path, clips[i].rule, pattern);
		if (inTarget) ctx.setAttribute(a, "fill-opacity", "1");
		if (last === undefined) {
			last = a;
		}
		// (the origin of the inside of a pattern is the corner of its tile)
		target = ctx.element(pattern.element, "g", {transform: "translate(" + f(-r.x0) + " " + f(-r.y0) + ")"});
	}
	ctx.paintedIn({parent: g, last: last as SvgNode, clips: clips, node: target});
	return target;
}

/** Puts the <mask> of the fading in the <defs>, and returns its id. */
function drawFading(fade: Fading, ctx: Canvas): DrawingDefinition {
	// (the fading is in the coordinates of the picture; the mask is in those of the element that uses it, T)
	var T = Geometry.compose(Geometry.inverse(ctx.canvas), fade.T);
	var byCanvas = ctx.masks.get(fade) ?? new Map<string, DrawingDefinition>();
	ctx.masks.set(fade, byCanvas);
	var known = byCanvas.get(matrix(ctx.canvas));
	if (known !== undefined) {
		return known;
	}
	var f = TikzUtil.fixed;
	var box = fade.picture.box;
	var corners: Point[] = [
		{x: box.x0, y: box.y0},
		{x: box.x1, y: box.y0},
		{x: box.x1, y: box.y1},
		{x: box.x0, y: box.y1}
	];
	var range: Rect | undefined = undefined;
	for (var i = 0; i < corners.length; i++) {
		range = Geometry.extend(range, Geometry.apply(T, corners[i]));
	}
	var b = range as Rect;
	// (a mask of the luminosity, in the coordinates of the element that uses it; the range is the box mapped by T)
	const mask = ctx.define("mask", "mask", {
		maskUnits: "userSpaceOnUse",
		maskContentUnits: "userSpaceOnUse",
		x: f(b.x0),
		y: f(b.y0),
		width: f(b.x1 - b.x0),
		height: f(b.y1 - b.y0)
	});
	byCanvas.set(matrix(ctx.canvas), mask);
	// (the picture, mapped by T and clipped by its box, apart from the clips of the drawing that uses the mask)
	// (the picture of the fading is a picture of its own: it starts from the state of the start of a picture)
	ctx.within(
		{
			canvas: fade.T,
			clips: [{path: mapPath(fade.T, Piece.segments(Piece.rectangle(corners[0], corners[2], false))), rule: "nonzero"}],
			run: undefined,
			inMask: true,
			patternInk: undefined,
			state: START_STATE,
			inherited: undefined
		},
		function () {
			var g = ctx.element(mask.element, "g", {transform: matrix(T)});
			fade.picture.items.forEach(function (item) {
				item.draw(g, ctx);
			});
		}
	);
	return mask;
}
