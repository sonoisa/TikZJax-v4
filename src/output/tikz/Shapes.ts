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
import type {Color} from "../../util/tikz/Colors.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {
	Graphics,
	START_STATE,
	animationClock,
	animationValueText,
	combineValues,
	sameCommands,
	splineValue
} from "./Graphics.js";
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
 * A shading, in the square of 100bp around the origin, mapped by T: Shading⟨kind, stops, focus, T⟩, the colors of the
 * stops along the axis of the shading, horizontal (x from −50bp to 50bp), vertical (y from −50bp to 50bp), or radial
 * (the distance from the origin, 0 to 50bp, the inner circle at focus); or Shading⟨bilinear, corners, T⟩, the colors
 * of the corners of the square of 50bp around the origin mixed bilinearly between them (the shading bilinear
 * interpolation, pgflibraryshadings.code.tex 276-305). Beyond its ends, a shading keeps their colors.
 */
export type Shading =
	| {kind: (typeof shadingKinds)[number]; stops: ShadingStop[]; focus: Point; T: Transform}
	| {kind: "bilinear"; corners: ShadingCorners; T: Transform};

/** A shading of stops. */
type Ramp = Exclude<Shading, {kind: "bilinear"}>;

/** IsGradient(sh): a ramp with fixed colors can use one SVG gradient. */
/** @spec IsGradient */
export function isGradient(sh: Shading): sh is Ramp {
	return sh.kind !== "bilinear" && sh.stops.every((s) => s.color.q === 0);
}

/** ContourRange(path, tracks): include the final displacement of a finite accumulation. */
function contourRange(path: PathData, tracks?: readonly Animation[]): Rect | undefined {
	let box = Geometry.pathRange(path);
	for (const a of tracks ?? []) {
		const last = a.values.at(-1);
		const {repeat, end} = animationClock(a);
		const cycles = repeat?.accumulate && end ? end.cycles : 0;
		for (const v of a.values) {
			if (v.kind !== "path") continue;
			for (const [i, segment] of v.path.entries()) {
				const end = last?.kind === "path" && last.path[i];
				const offsets = end ? Geometry.segmentPoints(end) : [];
				for (const [k, p] of Geometry.segmentPoints(segment).entries()) {
					box = Geometry.extend(box, p);
					if (cycles && offsets[k]) box = Geometry.extend(box, Geometry.add(p, Geometry.mul(cycles, offsets[k])));
				}
			}
		}
	}
	return box;
}

/** The colors of the corners of a bilinear shading: lower left, lower right, upper left and upper right. */
export interface ShadingCorners {
	ll: Color;
	lr: Color;
	ul: Color;
	ur: Color;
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
	canvas.within(canvas.pictureScope(result.layers), () => {
		for (const layer of result.layers) layer.draw(canvas.root, canvas);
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

/**
 * SetColor(node, name, color, gain): the color written by ColorCSS, with its reference color as currentColor; the
 * reference color is resolved before the RGB sum is scaled (it is the color of the page, black in a fading, or the color
 * of a tile: DefinitionScope).
 */
function setColor(ctx: Canvas, node: SvgNode, name: string, color: Color, gain = 1): void {
	var c = Colors.css(color, "product");
	if (gain !== 1) {
		const components = ["r", "g", "b"].map((k) => "calc(" + k + " * " + gain + ")").join(" ");
		ctx.setStyle(node, name, "rgb(from " + c.value + " " + components + ")");
	} else if (c.mix) {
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
 * ClipArea(path, rule, paint): the inside of the path of a clip (by the rule) painted by the tile of the clip. What is
 * drawn under a clip is drawn this way: what the browser counts in getBBox, which MathJax uses for the highlight of a
 * math, is then the path, as it is for the other elements (section 15 of the AST document).
 */
function clipArea(ctx: Canvas, g: SvgNode, path: PathData, rule: string, paint: DrawingDefinition): SvgNode {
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
	ctx.reference(block, ctx.element(row.element, "use", {}), "href");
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
 * DefinitionScope(base, draw): draw, making its definitions in a nested <defs> of the place where the definitions are
 * made now, whose color is base: the reference color of what the definitions draw (a fading, the tile of a pattern),
 * which every definition made in draw takes, wherever it is used. The value of draw.
 */
function definitionScope<T>(ctx: Canvas, base: Color, draw: () => T): T {
	const defs = ctx.element(ctx.defs, "defs", {});
	setColor(ctx, defs, "color", base);
	return ctx.within({defs}, draw);
}

/**
 * DrawPattern(fill): the <pattern> of the pattern fill, and its id. Its tile is fixed to the canvas of the picture
 * (patternUnits userSpaceOnUse, with the transformation of transform canvas undone), mapped by the tile transformation
 * of the pattern. Its contents are clipped to the bounding box of the pattern, which may be larger than the tile: as
 * in the tiling patterns of PDF, the parts of the contents of the tiles around fall in the tile, so each copy of the
 * contents whose box meets the tile is drawn, shifted by the tile. The pattern and every definition made for it are in
 * the DefinitionScope of the color of the tile: that of the use of a form only pattern, black for a colored one.
 */
function drawPattern(fill: PatternFill, ctx: Canvas): DrawingDefinition | undefined {
	var pat = fill.pattern,
		w = pat.tile.x,
		h = pat.tile.y;
	if (!(w > 0 && h > 0)) return undefined;
	var f = TikzUtil.fixed;
	return definitionScope(ctx, pat.colored ? Colors.gray(0) : fill.color, () => {
		var attrs: SvgAttributes = {patternUnits: "userSpaceOnUse", width: f(w), height: f(h)};
		var T = Geometry.compose(Geometry.inverse(ctx.canvas), pat.T);
		if (!Geometry.isIdentity(T)) {
			attrs.patternTransform = matrix(T);
		}
		const pattern = ctx.define("pattern", "pattern", attrs);

		const tile = ctx.define("tile", "g");
		const g = tile.element;
		let ink: Rect | undefined;
		function includeInk(box = {x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity}): void {
			ink = Geometry.extend(Geometry.extend(ink, {x: box.x0, y: box.y0}), {x: box.x1, y: box.y1});
		}
		ctx.within(
			{
				...ctx.pictureScope(pat.items),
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
	});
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

/**
 * The gradient of a shading of stops, in the coordinates of the shading (gradientTransform = T): its axis, x or y from
 * −50bp to 50bp, or the circle of 50bp with the inner circle at focus. Its colors are fixed (Layered for the others).
 */
function gradient(ctx: Canvas, sh: Ramp): DrawingDefinition {
	var f = TikzUtil.fixed;
	var r = 50 * bp();
	var attrs: SvgAttributes = {gradientUnits: "userSpaceOnUse", spreadMethod: "pad", gradientTransform: matrix(sh.T)};
	var g =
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
		stop(ctx, g.element, s.at, s.color);
	});
	return g;
}

/**
 * PatternAt(kind, b, parent): a <pattern> whose tile is the box b, where the definitions are made now (ctx.defs) or in
 * parent, and the <g> in it whose
 * contents are in the coordinates of b: the origin of the inside of a pattern is the corner of its tile. box: the
 * attributes of the box.
 */
function patternAt(ctx: Canvas, kind: "clipTile" | "bilinear" | "stopShade", b: Rect, parent?: SvgNode) {
	const f = TikzUtil.fixed;
	const box = {x: f(b.x0), y: f(b.y0), width: f(b.x1 - b.x0), height: f(b.y1 - b.y0)};
	const pattern = ctx.define(
		kind,
		"pattern",
		{patternUnits: "userSpaceOnUse", patternContentUnits: "userSpaceOnUse", ...box},
		parent
	);
	const group = ctx.element(pattern.element, "g", {
		transform: "translate(" + f(-b.x0) + " " + f(-b.y0) + ")"
	});
	return {pattern, group, box};
}

/**
 * ShadingTile(b): the tile of the pattern of a shading (Layered) that paints a path of the range b: the range that the
 * colors are drawn in, which does not move them (their places are those of the shading, mapped by its T). The path is in
 * the middle half of the tile in each direction, as the 50bp of an axis shading are in its square of 100bp: with the
 * edges of the tile on the sides of the path, the renderers of SVG draw pixels there in other colors (the case
 * c26-bilinear-shift, and the ends of a bar of mindmap in Chrome). The clips in effect cut the tile to what they show:
 * in the tile of a clip, resvg loses masks of a larger tile. When they show nothing of it, the tile is the range b, so
 * that the path still has its fill.
 */
function shadingTile(ctx: Canvas, b: Rect): Rect {
	const dx = (b.x1 - b.x0) / 2;
	const dy = (b.y1 - b.y0) / 2;
	let tile = {x0: b.x0 - dx, y0: b.y0 - dy, x1: b.x1 + dx, y1: b.y1 + dy};
	if (ctx.clips.length === 0) return tile;
	const local = Geometry.inverse(ctx.canvas);
	for (const clip of ctx.clips) {
		if (clip.animations?.length) continue;
		const r = Geometry.pathRange(mapPath(local, clip.path));
		if (r === undefined) continue;
		tile = {
			x0: Math.max(tile.x0, r.x0),
			y0: Math.max(tile.y0, r.y0),
			x1: Math.min(tile.x1, r.x1),
			y1: Math.min(tile.y1, r.y1)
		};
		if (tile.x0 >= tile.x1 || tile.y0 >= tile.y1) return b;
	}
	return tile;
}

/**
 * Layered(sh, b): the pattern of a shading that paints a path of the range b, as colors one over another, each in the
 * mask of its weight (the luminosity of a gradient from black to white, which keeps its ends beyond them). A color is
 * its fixed part, and over it the reference color with its part q: a color-mix() is one color, and Chrome does not
 * mix the stops of a gradient that it gives by the components of sRGB.
 *
 * The stops: the first color, and over it each next one, whose weight goes from 0 at the stop before to 1 at its own,
 * so that between two stops only the two are mixed. A color that is that of the stop before needs no layer; the next
 * weight starts at its stop.
 *
 * The corners: the row of the lower corners, and over it that of the upper corners with the vertical weight; a row is
 * its left corner, and over it the right corner with the horizontal weight, which gives
 * (1 − v)((1 − u)·ll + u·lr) + v((1 − u)·ul + u·ur). The weights go from 0 at −25bp to 1 at 25bp
 * (pgflibraryshadings.code.tex 276-305: (x − 25)/50 over the square from 0 to 100bp; section 38,
 * issue-bilinear-extrapolation).
 */
function layered(ctx: Canvas, sh: Shading, b: Rect): DrawingDefinition {
	const {pattern, group, box} = patternAt(ctx, sh.kind === "bilinear" ? "bilinear" : "stopShade", shadingTile(ctx, b));
	function weight({kind, focus, T}: Omit<Ramp, "stops">, from: number, to: number): DrawingDefinition {
		const ramp = gradient(ctx, {
			kind,
			focus,
			T,
			stops: [
				{at: from, color: Colors.gray(0)},
				{at: to, color: Colors.gray(1)}
			]
		});
		const mask = ctx.define("mask", "mask", {maskUnits: "userSpaceOnUse", maskContentUnits: "userSpaceOnUse", ...box});
		ctx.reference(ramp, ctx.element(mask.element, "rect", box), "fill");
		return mask;
	}
	function masked(parent: SvgNode, mask: DrawingDefinition): SvgNode {
		const g = ctx.element(parent, "g", {});
		ctx.reference(mask, g, "mask");
		return g;
	}
	function solid(parent: SvgNode, c: Color): void {
		ctx.element(parent, "rect", {...box, fill: fixedRGB(c)});
		ctx.element(parent, "rect", {...box, fill: "currentColor", "fill-opacity": TikzUtil.fixed(c.q)});
	}
	if (sh.kind !== "bilinear") {
		sh.stops.forEach(function (s, i) {
			if (i === 0) return solid(group, s.color);
			const before = sh.stops[i - 1];
			if (!Colors.same(before.color, s.color)) solid(masked(group, weight(sh, before.at, s.at)), s.color);
		});
		return pattern;
	}
	const axes = {focus: Geometry.origin, T: sh.T};
	const u = weight({...axes, kind: "horizontal"}, 0.25, 0.75),
		v = weight({...axes, kind: "vertical"}, 0.25, 0.75);
	function row(parent: SvgNode, left: Color, right: Color): void {
		solid(parent, left);
		solid(masked(parent, u), right);
	}
	row(group, sh.corners.ll, sh.corners.lr);
	row(masked(group, v), sh.corners.ul, sh.corners.ur);
	return pattern;
}

/** The fixed part of a color of a shading, as #rrggbb (the color itself when q is 0). */
function fixedRGB(color: Color): string {
	return Colors.hex(Colors.toRGB(color, "table"));
}

/** Adds a stop of a gradient, whose color is fixed (q is 0). */
function stop(ctx: Canvas, gradient: SvgNode, offset: number, color: Color): void {
	ctx.element(gradient, "stop", {offset: TikzUtil.fixed(offset), "stop-color": fixedRGB(color)});
}

/**
 * The presentation attributes of the drawing state, which the elements in an element inherit (as the groups of the
 * driver of SVG give them to what they hold: pgfsys-common-svg.def 437-500), in the order in which a painting writes
 * them: for each, the field of the drawing state, the attribute of SVG, whether it is one of the fill or of the
 * stroke, its value in a state (undefined: it is not written on a group, as a pattern fill, whose <pattern> is made
 * for the painting that uses it), and whether a painting that takes no attribute from an element around leaves it out
 * (its value is that of SVG, or of the paintings of TikZJax without it). An animation of such an attribute animates the
 * element of its target, and the elements in it that take the attribute from the place animate with it (Target).
 */
const PRESENTATION: readonly {
	readonly field: keyof DrawAttrs;
	readonly attribute: string;
	readonly of: "fill" | "stroke";
	readonly value: (s: DrawAttrs, ctx: Canvas) => Color | PresentationText | undefined;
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
		value: (s, ctx) => presentationText(TikzUtil.fixed(localOpacity(ctx, s.fop))),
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
		value: (s, ctx) => presentationText(TikzUtil.fixed(localOpacity(ctx, s.dop))),
		implied: (s) => s.dop === 1
	}
];

/** Opacity already applied to this picture by its enclosing CHTML lines. Definitions have their own state. */
function lineLimit(ctx: Canvas): number {
	return ctx.output === "chtml" && !ctx.inMask && !ctx.patternInk ? (Graphics.textState?.fop ?? 1) : 1;
}

/** The opacity to write inside a line of opacity a: a times the result is min(value, a). */
function localOpacity(ctx: Canvas, value: number): number {
	const a = lineLimit(ctx);
	return a === 1 ? value : value < a ? value / a : 1;
}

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
	const v = p.value(s, ctx);
	if (v === undefined) return false;
	if (v.kind === "text") ctx.setAttribute(node, p.attribute, v.text);
	else setColor(ctx, node, p.attribute, v);
	return true;
}

/** Value output uses the same path writer as the resting shape. */
const animationOutput = {kind: "values", path: pathData} as const;

/**
 * MixedPaint(element, tracks, paint): CSS resolves each distinct mixture in the original
 * color context. SMIL interpolates each layer between that color and black, and
 * their sum gives the interval's color. The group covers the resting paint only
 * while any timeline is active.
 */
function mixedPaint(ctx: Canvas, element: SvgNode, tracks: readonly Animation[], paint: Color): void {
	const tile = ctx.define("paint", "pattern", {patternUnits: "userSpaceOnUse", width: 16, height: 16});
	const box = {width: 16, height: 16, stroke: "none"};
	setColor(ctx, ctx.element(tile.element, "rect", box), "fill", paint);
	const active = ctx.element(tile.element, "g", {opacity: 0});
	ctx.setStyle(active, "isolation", "isolate");
	for (const a of tracks) {
		ctx.animate(
			active,
			{
				...a,
				attribute: "opacity",
				values: a.values.map(() => ({kind: "number", x: 1}))
			},
			animationOutput
		);
	}
	const colors = new Set<string>();
	for (const v of tracks.flatMap((a) => a.values)) {
		if (v.kind !== "color" || v.color.q === 0) continue;
		colors.add(Colors.css(v.color, "product").value);
	}
	const black = Colors.gray(0);
	let first = true;
	for (const css of colors) {
		const layer = ctx.element(active, "rect", box);
		ctx.setAttribute(layer, "color", css);
		ctx.setStyle(layer, "color", "rgb(from " + css + " round(r, 1) round(g, 1) round(b, 1))");
		ctx.setStyle(layer, "mix-blend-mode", "plus-lighter");
		for (const a of tracks) {
			const values = a.values.map((v) => {
				if (v.kind !== "color") return v;
				if (v.color.q === 0 && first) return v;
				const same = Colors.css(v.color, "product").value === css;
				return {...v, color: same ? Colors.base : black};
			});
			ctx.animate(layer, {...a, id: undefined, attribute: "fill", values}, animationOutput);
		}
		first = false;
	}
	ctx.reference(tile, element, tracks[0].attribute, "style");
}

/**
 * RestingTransform(animations): the transformation of text outside the SVG.
 * Apply each base in its own canvas, in the nesting order of WriteTarget.
 */
function restingTransform(animations: readonly Animation[]): Transform {
	let result = Geometry.identity;
	for (const {base, canvas, attribute} of animations) {
		if (!canvas || !base) continue;
		let local = Geometry.identity;
		if (base.kind === "point")
			local = attribute === "scale" ? Geometry.scale(base.p.x, base.p.y) : Geometry.shift(base.p);
		if (base.kind === "number") {
			const skew = Math.tan((base.x * Math.PI) / 180);
			if (attribute === "rotate") local = Geometry.rotate(base.x);
			if (attribute === "skewX") local = {...local, c: skew};
			if (attribute === "skewY") local = {...local, b: skew};
		}
		const mapped = Geometry.compose(canvas, Geometry.compose(local, Geometry.inverse(canvas)));
		result = Geometry.compose(result, mapped);
	}
	return result;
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
function writeTarget(ctx: Canvas, element: SvgNode, t: ObjectTarget, stateAtTarget: Partial<DrawAttrs> = {}): SvgNode {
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
	const channels = new Map<string, Animation[]>();
	for (const a of t.animations) {
		if (!a.canvas) channels.set(a.attribute, [...(channels.get(a.attribute) ?? []), a]);
	}
	for (const a of t.animations) {
		if (a.attribute === "d") continue;
		const tracks = channels.get(a.attribute);
		if (tracks && tracks[0] !== a) continue;
		const base = tracks?.filter((track) => track.base).at(-1)?.base;
		const timed = tracks?.filter((track) => track.times.length) ?? [];
		if (a.attribute === "viewBox" && a.view) {
			const [x, y, width, height] = a.view.window;
			const svg = ctx.element(inner, "svg", {
				x,
				y,
				width,
				height,
				overflow: "visible",
				preserveAspectRatio: "xMidYMid " + a.view.fit,
				viewBox: (base?.kind === "list" ? base.data : a.view.box).map((v) => TikzUtil.fixed(v)).join(" ")
			});
			for (const track of timed) ctx.animate(svg, track, animationOutput);
			inner = ctx.element(svg, "g", {transform: matrix(Geometry.inverse(a.view.transform))});
			continue;
		}
		const T = a.canvas;
		if (T === undefined) {
			if (base?.kind === "color") setColor(ctx, element, a.attribute, base.color, base.gain);
			else if (base !== undefined) ctx.setAttribute(element, a.attribute, animationValueText(base, pathData));
			if (timed.length) {
				const mixed = timed.some((track) =>
					track.values.some((v) => v.kind === "color" && v.color.q > 0 && v.color.q < 1)
				);
				if (mixed && (a.attribute === "color" || a.attribute === "fill" || a.attribute === "stroke")) {
					const state = stateWith(ctx, stateAtTarget);
					const paint = a.attribute === "stroke" ? state.stroke : state.fill;
					const resting = base?.kind === "color" ? base.color : paint === "stroke" ? state.stroke : paint;
					const attribute = a.attribute === "color" ? "fill" : a.attribute;
					mixedPaint(
						ctx,
						element,
						timed.map((track) => ({...track, attribute})),
						resting.kind === "color" ? resting : resting.color
					);
				} else for (const track of timed) ctx.animate(element, track, animationOutput);
			}
		} else {
			const pre = ctx.element(inner, "g", Geometry.isIdentity(T) ? {} : {transform: matrix(T)});
			const canvas = ctx.element(pre, "g", {});
			if (a.base && a.attribute !== "motion")
				ctx.setAttribute(canvas, "transform", a.attribute + "(" + animationValueText(a.base, pathData) + ")");
			if (a.times.length) ctx.animate(canvas, a, animationOutput);
			inner = ctx.element(canvas, "g", Geometry.isIdentity(T) ? {} : {transform: matrix(Geometry.inverse(T))});
		}
	}
	return inner;
}

export abstract class Shape {
	/** CollectEvents(names): visit animation sources in this drawing before choosing the clip representation. */
	collectEvents(_names: Set<string>): void {}

	/**
	 * Draws the shape or updates the graphics state for the shapes that follow it.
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
 * items take from the target or the text around the fields that the part does not set (ctx.inherited), unless inherited
 * is given (the target itself: Target).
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
			for (const item of items) item.draw(group, ctx);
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
		...(mask !== undefined ? {mask: {...mask, T: Geometry.compose(ctx.canvas, mask.T)}} : {})
	};
}

/**
 * What WritePath fills a path with: nothing, the color of the fill of the drawing state, or a definition (the pattern of
 * a pattern fill, the gradient or the pattern of a shading).
 */
type PathFill = {kind: "none"} | {kind: "state"} | {kind: "server"; definition: DrawingDefinition};

/** MarkerSet: the tips used by a path timeline, the resting path, or both. */
export interface MarkerSet {
	readonly index?: number;
	readonly resting: boolean;
	readonly start: Shape.Paint[];
	readonly end: Shape.Paint[];
}

/** WriteMarkers(g, p, s, markers, geometry): define the tips beside the path so both
 * inherit the presentation of g. Each part writes its own overrides as in a still drawing.
 */
function writeMarkers(
	ctx: Canvas,
	g: SvgNode,
	p: SvgNode,
	s: DrawAttrs,
	markers?: readonly MarkerSet[],
	geometry?: readonly Animation[]
): void {
	for (const side of ["start", "end"] as const) {
		if (!markers?.some((pair) => pair[side].length)) continue;
		const attribute = `marker-${side}` as const;
		for (const pair of markers) {
			const track = pair.index === undefined ? undefined : geometry?.[pair.index];
			const element = track?.times.length
				? ctx.animate(p, {...track, id: undefined}, {kind: "marker", attribute})
				: undefined;
			if (!element && !pair.resting) continue;
			const tips = pair[side];
			if (!tips.length) {
				if (element) {
					ctx.setAttribute(element, "from", "none");
					ctx.setAttribute(element, "to", "none");
				}
				continue;
			}
			const marker = ctx.define(
				"tip",
				"marker",
				{
					orient: "auto-start-reverse",
					markerUnits: "userSpaceOnUse",
					overflow: "visible"
				},
				g
			);
			ctx.within({clips: [], state: s}, () => {
				for (const tip of tips) tip.draw(marker.element, ctx);
			});
			if (pair.resting) ctx.reference(marker, p, attribute);
			if (element) {
				ctx.reference(marker, element, "from");
				ctx.reference(marker, element, "to");
			}
		}
	}
}

/**
 * A painting (Paint, Shade, Text, TransparencyGroup): it holds the part gs of the drawing state written in its box, and
 * is painted in its drawing state (gs over that where it is drawn: StateWith) with the blend mode and the soft mask of
 * that state, as PDF paints each painting with those of its graphics state: into a <g> with them (EffectsElement), in
 * which the state has none (a picture in a text there starts without them).
 */
export abstract class Painting extends Shape {
	geometry?: readonly Animation[];
	// the part of the drawing state written in the box where the painting was made (Λ.outState)
	gs: Partial<DrawAttrs>;

	constructor(gs: Partial<DrawAttrs>) {
		super();
		this.gs = gs;
	}

	/** Paints itself into g in its drawing state s (in the <g> of the effects, when it has them). */
	protected abstract paint(g: SvgNode, ctx: Canvas, s: DrawAttrs): void;

	/**
	 * Writes(field, implied): whether the painting writes the field of its drawing state: in an animated target, and in
	 * a picture in a text, unless it takes the field from the element of the target or of the text (ctx.inherited:
	 * neither it nor a group between sets it), as the elements of TikZ inherit what their groups set; elsewhere, unless
	 * the value is implied (PRESENTATION).
	 */
	protected writes(ctx: Canvas, field: keyof DrawAttrs, implied: boolean): boolean {
		return ctx.inherited === undefined ? !implied : this.gs[field] !== undefined || !ctx.inherited.has(field);
	}

	/**
	 * WritePath(g, ctx, s, path, fill, stroke): puts the <path> of the painting in g (PaintTarget), in its drawing state
	 * s: the attributes of the fill when it fills, else fill none, and those of the stroke when it strokes, else stroke
	 * none; each that it writes (Writes). A definition takes the place of the value of fill alone.
	 */
	protected writePath(
		g: SvgNode,
		ctx: Canvas,
		s: DrawAttrs,
		path: PathData,
		fill: PathFill,
		stroke: boolean,
		markers?: readonly MarkerSet[]
	): void {
		const p = ctx.element(paintTarget(g, ctx), "path", {d: pathData(path)});
		writeGeometry(ctx, p, this.geometry);
		writeMarkers(ctx, g, p, s, markers, this.geometry);
		for (const a of PRESENTATION) {
			if (!(a.of === "fill" ? fill.kind !== "none" : stroke)) {
				if (a.field === a.of) ctx.setAttribute(p, a.of, "none");
			} else if (a.field === "fill" && fill.kind === "server") {
				ctx.reference(fill.definition, p, "fill");
			} else if (this.writes(ctx, a.field, a.implied(s))) {
				writePresentation(ctx, p, a, s);
			}
		}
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

		constructor(
			path: PathData,
			fill: boolean,
			stroke: boolean,
			gs: Partial<DrawAttrs>,
			geometry?: readonly Animation[],
			readonly markers?: readonly MarkerSet[]
		) {
			super(gs);
			this.geometry = geometry;
			this.path = path;
			this.fill = fill;
			this.stroke = stroke;
		}

		/** Draws the <path> with the attributes gs (its part over those of the place where its box is put out). */
		protected paint(g: SvgNode, ctx: Canvas, gs: DrawAttrs): void {
			if (this.path.length === 0 && !this.geometry?.length) {
				return;
			}
			ctx.patternInk?.(
				pathInk(
					this.path,
					this.stroke ? (Number(TikzUtil.fixed(gs.lw)) * Math.max(2, Number(TikzUtil.fixed(gs.miter)))) / 2 : 0
				)
			);
			const color = gs.fill === "stroke" ? gs.stroke : gs.fill;
			let fill: PathFill = {kind: "none"};
			if (this.fill) {
				if (color.kind === "pattern") {
					// (a pattern whose tile has no size paints nothing)
					const definition = drawPattern(color, ctx);
					if (definition !== undefined) fill = {kind: "server", definition};
				} else fill = {kind: "state"};
			}
			this.writePath(g, ctx, gs, this.path, fill, this.stroke, this.markers);
		}
	}

	/**
	 * Shade⟨path, sh, gs⟩: paints the inside of the path with the shading, in its drawing state (a painting of the
	 * graphics state, as a fill: its fill rule, its fill opacity, its blend mode and its soft mask apply).
	 */
	export class Shade extends Painting {
		readonly kind = "Shade";
		path: PathData;
		sh: Shading;

		constructor(path: PathData, sh: Shading, gs: Partial<DrawAttrs> = {}, geometry?: readonly Animation[]) {
			super(gs);
			this.geometry = geometry;
			this.path = path;
			this.sh = sh;
		}

		/**
		 * The path filled by the shading: a gradient (in the coordinates of the shading, mapped by T) when its stops have
		 * fixed colors, or the pattern of Layered for the stops with a part of the reference color and for the corners
		 * (in the coordinates of the path: its tile is made from the range of the path, so that a path without width or
		 * height, which has no tile, shows nothing). The range of the shading, fitted to the box of the path
		 * (\pgfshadepath), holds the path, so this is the range clipped by the path, as PGF draws it (section 15 of the
		 * AST document).
		 */
		protected paint(g: SvgNode, ctx: Canvas, s: DrawAttrs): void {
			if (this.path.length === 0 && !this.geometry?.length) {
				return;
			}
			ctx.patternInk?.(pathInk(this.path));
			const sh = this.sh;
			let definition: DrawingDefinition;
			if (!isGradient(sh)) {
				const b = contourRange(this.path, this.geometry);
				if (b === undefined || b.x0 === b.x1 || b.y0 === b.y1) return;
				definition = layered(ctx, sh, b);
			} else definition = gradient(ctx, sh);
			this.writePath(g, ctx, s, this.path, {kind: "server", definition}, false);
		}
	}

	/**
	 * Clip⟨path, rule⟩: clips the elements after it in its group. The clip is a part of the graphics state, which each
	 * painting after it uses (paintTarget), as the clip of PDF.
	 */
	export class Clip extends Shape {
		readonly kind = "Clip";
		override collectEvents(names: Set<string>): void {
			if (this.geometry) eventSources(names, this.geometry);
		}
		path: PathData;
		rule: string;

		constructor(
			path: PathData,
			rule: string,
			readonly geometry?: readonly Animation[]
		) {
			super();
			this.path = path;
			this.rule = rule;
		}

		/** Adds the clip to the clips in effect (in the coordinates of the picture), up to the end of its group. */
		draw(g: SvgNode, ctx: Canvas): void {
			ctx.clip({path: mapPath(ctx.canvas, this.path), rule: this.rule, animations: this.geometry, canvas: ctx.canvas});
		}
	}

	/**
	 * Group⟨items, canvas, state, copy⟩: the elements, transformed by canvas, with the part state of the drawing state
	 * under them (the place where a box is put out: Finish). A copy (copy = true) draws again elements drawn elsewhere
	 * in the picture (the copy in the node of a spy: SpyCopy): its texts have no data-latex, which the texts drawn
	 * first have (section 39, policy-data-latex).
	 */
	export class Group extends Shape {
		readonly kind = "Group";
		override collectEvents(names: Set<string>): void {
			for (const item of this.items) item.collectEvents(names);
		}
		items: Shape[];
		canvas: Transform;
		state: Partial<DrawAttrs>;
		// (only a copy has it, so that the data of the other groups in the MathML is as before: PictureData)
		copy: true | undefined;

		constructor(
			items: Shape[] = [],
			canvas: Transform = Geometry.identity,
			state: Partial<DrawAttrs> = {},
			copy: true | undefined = undefined
		) {
			super();
			this.items = items;
			this.canvas = canvas;
			this.state = state;
			this.copy = copy;
		}

		/** Adds an element to the end (emit of the specification; only while the picture is evaluated). */
		add(item: Shape): void {
			this.items.push(item);
		}

		/** Draws a <g> with the canvas in g, and the items in it. */
		draw(g: SvgNode, ctx: Canvas): void {
			var group = ctx.element(g, "g", Geometry.isIdentity(this.canvas) ? {} : {transform: matrix(this.canvas)});
			var self = this;
			if (this.copy) {
				ctx.within({copied: true}, function () {
					drawIn(group, ctx, self.items, self.canvas, self.state);
				});
				return;
			}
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
		override collectEvents(names: Set<string>): void {
			eventSources(names, this.animations);
			this.content.collectEvents(names);
		}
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
			const interactive =
				ctx.interactive ||
				(ctx.output === "svg" &&
					this.id !== undefined &&
					[...ctx.eventSources].some((name) => name === this.id || name.startsWith(this.id + ".")));
			// An incoming clip belongs outside the moving coordinates.
			const native = ctx.output === "svg" && ctx.clips.length > 0 && this.animations.some((a) => a.canvas || a.view);
			var group = ctx.element(native ? clipped(g, ctx) : g, "g", {});
			var inherited = without(ctx.inherited, this.content.state);
			if (this.animations.length > 0) {
				const s = stateWith(ctx, this.content.state);
				inherited = new Set(
					PRESENTATION.filter(
						(p) =>
							(inherited?.has(p.field) && !this.animations.some((a) => a.attribute === p.attribute)) ||
							writePresentation(ctx, group, p, s)
					).map((p) => p.field)
				);
			}
			var inner = writeTarget(ctx, group, this, this.content.state);
			const presentation = [...ctx.presentation, ...this.animations];
			ctx.within({interactive, clips: native ? [] : ctx.clips, presentation}, () =>
				drawIn(
					inner,
					ctx,
					this.content.items,
					ctx.output === "chtml" ? restingTransform(this.animations) : Geometry.identity,
					this.content.state,
					inherited
				)
			);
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
		override collectEvents(names: Set<string>): void {
			this.content.collectEvents(names);
		}
		content: Group;
		isolated: boolean;

		constructor(isolated: boolean, content: Group, gs: Partial<DrawAttrs>) {
			super(gs);
			this.content = content;
			this.isolated = isolated;
		}

		protected paint(g: SvgNode, ctx: Canvas, s: DrawAttrs): void {
			var group = effectsElement(g, ctx, {
				mask: undefined,
				opacity: localOpacity(ctx, s.fop),
				blend: "normal",
				isolated: this.isolated
			});
			this.content.draw(group, ctx);
		}
	}

	/**
	 * Text⟨box, M, color, opacity, gs, target⟩: a text part of a node, drawn by the wrapper (section 17 of the AST
	 * document), with the part gs of the drawing state written in its box (as a Paint): its opacity is the text opacity,
	 * or the fill opacity of its state, which it takes from the animated target or the text around unless it has its own
	 * (Writes; the fill and stroke opacities of its element in the SVG output); it is painted with the blend mode and
	 * the soft mask of its state. The element of its lines is the element that draws the text part, on which its target,
	 * if it has one, is written (WriteTarget: the color and the fill opacity of the text are attributes of that element,
	 * which the glyphs take). A picture in it starts from the drawing state of the text (gs over that of its place, with
	 * the text opacity as its fill and stroke opacities), without the effects, which its <g> has.
	 */
	export class Text extends Painting {
		readonly kind = "Text";
		override collectEvents(names: Set<string>): void {
			if (this.target) eventSources(names, this.target.animations);
		}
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
			// (the text opacity is the fill and the stroke opacity of the box of the text: tikz.code.tex 3879-3883,
			// 4308-4312)
			const inside = this.opacity === undefined ? s : {...s, fop: this.opacity, dop: this.opacity};
			const svgOpacity = (field: "fop" | "dop"): number | undefined =>
				(this.opacity === undefined ? this.writes(ctx, field, s[field] === 1) : ctx.inherited || this.opacity !== 1)
					? inside[field]
					: undefined;
			var text: DrawnText = {
				lines: this.lines,
				M: this.M,
				color: this.color,
				opacity: localOpacity(ctx, inside.fop),
				svgOpacity: svgOpacity("fop"),
				svgStrokeOpacity: svgOpacity("dop"),
				// (a text of a copy has no data-latex, on any of its elements: Group)
				latex: ctx.copied
					? {kind: "copy"}
					: this.latex === undefined
						? {kind: "none"}
						: {kind: "whole", code: this.latex},
				target: (element) => (target === undefined ? element : writeTarget(ctx, element, target, {fill: this.color}))
			};
			// (a picture in the text is drawn in the drawing state of the text, as TikZ puts out the box of the text
			// in the scope of the node after its options are used: tikz.code.tex 4109)
			// The next CHTML line can reach at most the opacity of the lines around it (section 38, issue-chtml-text).
			const limit = lineLimit(ctx);
			Graphics.inText(limit < 1 && inside.fop > limit ? {...inside, fop: limit} : inside, function () {
				ctx.wrapper.drawText(
					text,
					function (linked) {
						return linked ? clipped(g, ctx) : paintTarget(g, ctx);
					},
					ctx
				);
			});
		}
	}
}

/** EventSources(names, tracks): collect the objects referenced by start and end events. */
function eventSources(names: Set<string>, tracks: readonly Animation[]): void {
	for (const a of tracks) for (const e of [...a.begin, ...a.end]) if (e.object) names.add(e.object);
}

/** WriteGeometry(node, animations): put the base and its live contour on the path. */
function writeGeometry(ctx: Canvas, node: SvgNode, animations?: readonly Animation[]): void {
	for (const a of animations ?? []) {
		if (a.base?.kind === "path") ctx.setAttribute(node, "d", pathData(a.base.path));
		if (a.times.length) ctx.animate(node, a, animationOutput);
	}
}

/** Clipped(g): share each clip definition in the same coordinates, keeping its use inside the paint's effects. */
function clipped(g: SvgNode, ctx: Canvas): SvgNode {
	for (const c of ctx.clips) {
		const definitions = ctx.definitionsFor(c);
		const key = matrix(ctx.canvas);
		let clip = definitions.get(key);
		if (!clip) {
			clip = ctx.define("clip", "clipPath");
			const local = Geometry.inverse(ctx.canvas);
			const animated = c.animations?.length && c.canvas;
			const p = ctx.element(clip.element, "path", {
				d: pathData(mapPath(animated ? Geometry.inverse(animated) : local, c.path)),
				...(animated ? {transform: matrix(Geometry.compose(local, animated))} : {}),
				"clip-rule": c.rule
			});
			writeGeometry(ctx, p, c.animations);
			definitions.set(key, clip);
		}
		g = ctx.element(g, "g", {});
		ctx.reference(clip, g, "clip-path");
	}
	return g;
}

/** PaintTarget(g): share a run of static clip tiles. A moving clip needs a live path. */
function paintTarget(g: SvgNode, ctx: Canvas): SvgNode {
	var clips = ctx.clips;
	if (ctx.interactive || clips.some((c) => c.animations?.length) || ctx.presentation.some((a) => a.attribute === "d"))
		return clipped(g, ctx);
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
	var local = Geometry.inverse(ctx.canvas);
	var target = g,
		last: SvgNode | undefined = undefined;
	for (var i = 0; i < clips.length; i++) {
		var path = mapPath(local, clips[i].path);
		var r = Geometry.pathRange(path);
		if (r === undefined || r.x1 - r.x0 <= 0 || r.y1 - r.y0 <= 0) {
			return ctx.wrapper.svgElement("g");
		}
		// (where the paintings take attributes from an element around, an animated target or a text, the <pattern> is in
		// the place of its area, so that the paintings in it inherit them as those outside the clip do; its area then
		// paints it with the fill opacity 1, as they have taken that of the element)
		const inherits = ctx.inherited !== undefined;
		const {pattern, group} = patternAt(ctx, "clipTile", r, inherits ? target : undefined);
		var a = clipArea(ctx, target, path, clips[i].rule, pattern);
		if (inherits) ctx.setAttribute(a, "fill-opacity", "1");
		if (last === undefined) {
			last = a;
		}
		target = group;
	}
	ctx.paintedIn({parent: g, last: last as SvgNode, clips: clips, node: target});
	return target;
}

/** FadingFit(bb, extra): map the central 50bp square onto the painted bounds. */
/** @spec FadingFit */
export function fadingFit(bb: Rect, extra: number): Transform {
	const width = TikzUtil.maxDimension(bb.x1 - bb.x0 + extra, 0.1);
	const height = TikzUtil.maxDimension(bb.y1 - bb.y0 + extra, 0.1);
	return Geometry.compose(
		Geometry.shift({x: (bb.x0 + bb.x1) / 2, y: (bb.y0 + bb.y1) / 2}),
		Geometry.scale(0.02 * width, 0.02 * height)
	);
}

/** FadingContour(a): use the path's discrete switch for incompatible commands. */
function fadingContour(a: Animation): Animation {
	const values: Animation["values"][number][] = [];
	const times: number[] = [];
	const splines: Animation["splines"][number][] = [];
	for (const [i, v] of a.values.entries()) {
		const prior = a.values[i - 1];
		if (prior?.kind === "path" && v.kind === "path" && !sameCommands(prior.path, v.path)) {
			const [x, y, u, w] = a.splines[i - 1];
			const t = a.times[i - 1] + (a.times[i] - a.times[i - 1]) * splineValue(0.5, y, x, w, u);
			times.push(t, t);
			values.push(prior, v);
			splines.push([0, 0, 1, 1], [0, 0, 1, 1]);
		}
		if (i) splines.push(a.splines[i - 1]);
		times.push(a.times[i]);
		values.push(v);
	}
	if (times.length === a.times.length) return a;
	return {...a, times, values, splines};
}

/**
 * DrawFading(fade): define one mask covering the resting and timed painted bounds, once for each canvas; the mask is
 * made with its picture in the DefinitionScope of black.
 */
function drawFading(fade: Fading, ctx: Canvas): DrawingDefinition {
	// (the fading is in the coordinates of the picture; the mask is in those of the element that uses it, T)
	var T = Geometry.compose(Geometry.inverse(ctx.canvas), fade.T);
	var byCanvas = ctx.definitionsFor(fade);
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
	const fit = fade.fit;
	const resting = fit?.widths.filter((a) => a.base).at(-1)?.base;
	const extra = resting?.kind === "number" ? resting.x : (fit?.extra ?? 0);
	const initial = fit ? fadingFit(fit.bounds, extra) : Geometry.identity;
	const contours = fit?.geometry.filter((a) => a.times.length).map(fadingContour) ?? [];
	const widths = fit?.widths.filter((a) => a.times.length) ?? [];
	const bounds = (v: Animation["values"][number]) => v.kind === "path" && Geometry.pathRange(v.path);
	const boxes = fit ? [fit.bounds] : [];
	const tracks = [...contours, ...widths];
	let widest = extra;
	for (const a of tracks) {
		const {repeat, end} = animationClock(a);
		const cycles = repeat?.accumulate ? end?.cycles : 0;
		for (const value of a.values) {
			const limits = [value];
			if (cycles) limits.push(combineValues(value, a.values.at(-1)!, {kind: "accumulate", cycles}));
			for (const v of limits) {
				const box = bounds(v);
				if (box) boxes.push(box);
				if (v.kind === "number") widest = Math.max(widest, v.x);
			}
		}
	}
	for (const frame of fit ? boxes.map((b) => fadingFit(b, widest)) : [initial]) {
		const mapped = Geometry.compose(frame, T);
		for (const p of corners) range = Geometry.extend(range, Geometry.apply(mapped, p));
	}
	var b = range as Rect;
	// (the mask and every definition made for it, as the clips and the shadings of its picture, are in the
	// DefinitionScope of black, the reference color of the picture of a fading: section 26, sem-color)
	return definitionScope(ctx, Colors.gray(0), () => {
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
		let parent = mask.element;
		if (fit) {
			parent = ctx.element(parent, "g", {transform: "translate(" + initial.e + "," + initial.f + ")"});
			for (const a of contours) {
				const values = a.values.map((v) => {
					const frame = fadingFit(bounds(v) || fit.bounds, 0);
					return {kind: "point" as const, p: {x: frame.e, y: frame.f}};
				});
				ctx.animate(parent, {...a, attribute: "translate", id: undefined, values}, animationOutput);
			}
			// Choose one source per size before adding the two independent lengths.
			const choices = (series: Animation[], other: Animation[]) =>
				other.length && series.length > 1 ? [[], ...series.map((a) => [a])] : [series];
			const paths = choices(contours, widths);
			const strokes = choices(widths, contours);
			const art = paths.length * strokes.length > 1 ? ctx.define("fading", "g") : undefined;
			const select = (node: SvgNode, series: Animation[], active: Animation[]) => {
				if (active === series) return node;
				const group = ctx.element(node, "g", {opacity: active.length ? 0 : 1});
				for (const a of series)
					ctx.animate(
						group,
						{
							...a,
							id: undefined,
							attribute: "opacity",
							repeat: a.repeat && {...a.repeat, accumulate: false},
							values: a.values.map(() => ({kind: "number", x: a === active[0] ? 1 : 0}))
						},
						animationOutput
					);
				return group;
			};
			for (const path of paths) {
				const layer = select(parent, contours, path);
				for (const stroke of strokes) {
					// The viewport scales its contents about the origin. Its two dimensions
					// are sums of lengths, so each source keeps its own SMIL clock.
					const viewport = ctx.element(select(layer, widths, stroke), "svg", {
						viewBox: "0 0 50 50",
						preserveAspectRatio: "none",
						overflow: "visible",
						width: initial.a * 50,
						height: initial.d * 50
					});
					for (const attribute of ["width", "height"] as const) {
						const extent = (b: Rect) => (attribute === "width" ? b.x1 - b.x0 : b.y1 - b.y0);
						const additive = path.length && stroke.length ? "sum" : "replace";
						for (const a of [...path, ...stroke]) {
							const base = a.attribute === "d" ? extent(fit.bounds) : extra;
							const offset = additive === "sum" ? -base : a.attribute === "d" ? extra : extent(fit.bounds);
							const lengths = a.values.map((v) => (v.kind === "number" ? v.x : extent(bounds(v) || fit.bounds)));
							const write = (values: number[], repeat: Animation["repeat"], mode: "replace" | "sum") =>
								ctx.animate(
									viewport,
									{...a, id: undefined, repeat, values: values.map((x) => ({kind: "number", x}))},
									{...animationOutput, length: {attribute, additive: mode}}
								);
							// The fixed part of the size contributes once, independently of the repeat count.
							if (a.repeat?.accumulate && offset) {
								write(lengths, a.repeat, additive);
								write(
									lengths.map(() => offset),
									{...a.repeat, accumulate: false},
									"sum"
								);
							} else
								write(
									lengths.map((x) => x + offset),
									a.repeat,
									additive
								);
						}
					}
					if (art) ctx.reference(art, ctx.element(viewport, "use", {}), "href");
					else parent = viewport;
				}
			}
			if (art) parent = art.element;
		}
		// (the picture, mapped by T and clipped by its box, apart from the clips of the drawing that uses the mask)
		// (the picture of the fading is a picture of its own: it starts from the state of the start of a picture)
		ctx.within(
			{
				...ctx.pictureScope(fade.picture.items),
				canvas: fade.T,
				clips: [
					{path: mapPath(fade.T, Piece.segments(Piece.rectangle(corners[0], corners[2], false))), rule: "nonzero"}
				],
				run: undefined,
				inMask: true,
				patternInk: undefined,
				state: START_STATE,
				inherited: undefined
			},
			function () {
				var g = ctx.element(parent, "g", {transform: matrix(T)});
				fade.picture.items.forEach(function (item) {
					item.draw(g, ctx);
				});
			}
		);
		return mask;
	});
}
