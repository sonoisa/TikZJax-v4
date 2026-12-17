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
 */

/**
 * The placement of a picture in the line, and of the lines of a text of a node, in each output (sections 16 and 17 of
 * the AST document): the values that the output writes for them, apart from the elements that it makes. The wrappers
 * of each output write them, and the check of a picture (PictureCheck.ts) computes them, so that both have one
 * procedure.
 */

import {Geometry} from "../../util/tikz/Geometry.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import type {Point} from "../../util/tikz/Geometry.js";
import {matrix, pathDataOf} from "./Shapes.js";
import type {TikzResult} from "./Shapes.js";
import type {ActiveClip, Canvas, DrawnText, TextLine} from "./Graphics.js";

// ---- the lengths of the outputs

/** em of a length in pt, for CSS (the CHTML output). */
export function em(pt: number): string {
	return TikzUtil.fixed(TikzConstants.inEm(pt)) + "em";
}

/**
 * A length in pt in the units of the SVG output of MathJax (outputUnitsPerEm in 1em, its unit), written by
 * TikzUtil.fixed (whose rounding is its own).
 */
export function units(pt: number): string {
	return TikzUtil.fixed(inUnits(pt), TikzConstants.digits.svgUnit);
}

/** A length in pt in the units of the SVG output of MathJax (outputUnitsPerEm in 1em). */
function inUnits(pt: number): number {
	return TikzConstants.inEm(pt) * TikzConstants.outputUnitsPerEm;
}

/**
 * The scale of a text that puts back the size of the picture, a factor of a transformation (MathJax draws a text at
 * its size relative to the picture, whose size is that of the math around it).
 */
function textScale(s: number): string {
	return TikzUtil.fixed(s, TikzConstants.digits.transform);
}

// ---- the picture in the line

/**
 * The margins of the drawing of a picture in its box in the line (pt), as the kerns that TikZ puts around the box of
 * the drawing (trim left and trim right): from the left of the box to the left of the drawing, and from the right of
 * the drawing to the right of the box; negative when the box is narrower than the drawing.
 */
export function pictureMargins(result: TikzResult): {left: number; right: number} {
	return {left: result.bbox.x0 - result.trim.left, right: result.trim.right - result.bbox.x1};
}

/** The depth of a picture below the base line (pt): from the bottom of its box to its baseline. */
export function pictureDepth(result: TikzResult): number {
	return result.baseline !== undefined ? result.baseline - result.bbox.y0 : 0;
}

/**
 * The box of a picture in the line, which MathJax lays out (em, its unit of the boxes): its width from trim left to
 * trim right, its height above the base line and its depth below it (the baseline of the picture is on the base line).
 */
export function pictureBox(result: TikzResult): {w: number; h: number; d: number} {
	const d = pictureDepth(result);
	return {
		w: TikzConstants.inEm(result.trim.right - result.trim.left),
		h: TikzConstants.inEm(result.bbox.y1 - result.bbox.y0 - d),
		d: TikzConstants.inEm(d)
	};
}

/**
 * SvgPicturePlacement(result): the x, y, width and height of the <svg> of a picture in the SVG output: the drawing is
 * all drawn, from the left of the box in the line (trim left), with the depth below the base line (the baseline of
 * the picture is on it).
 */
export function svgPicturePlacement(result: TikzResult): {x: string; y: string; width: string; height: string} {
	const b = result.bbox;
	return {
		x: units(pictureMargins(result).left),
		y: units(-pictureDepth(result)),
		width: units(b.x1 - b.x0),
		height: units(b.y1 - b.y0)
	};
}

/**
 * ChtmlPicturePlacement(result): the CSS of the <mjx-tikz> of a picture in the CHTML output, which holds all of the
 * drawing and its texts (the size of its drawing, which its <svg> has too); the box in the line is from trim left to
 * trim right, as kerns around the box of the drawing: its margins, which may be negative, as the kerns of TikZ; and
 * the depth below the base line (the baseline of the picture is on it). A margin or a depth of 0 is not written.
 */
export function chtmlPicturePlacement(result: TikzResult): {
	width: string;
	height: string;
	marginLeft?: string;
	marginRight?: string;
	verticalAlign?: string;
} {
	const b = result.bbox;
	const margins = pictureMargins(result),
		depth = pictureDepth(result);
	return {
		width: em(b.x1 - b.x0),
		height: em(b.y1 - b.y0),
		...(margins.left !== 0 ? {marginLeft: em(margins.left)} : {}),
		...(margins.right !== 0 ? {marginRight: em(margins.right)} : {}),
		...(depth !== 0 ? {verticalAlign: em(-depth)} : {})
	};
}

// ---- the text of a node

/**
 * The placement of a text in an output: the values that it writes for the text: each line with its transform, and the
 * opacity of the text (undefined: not written; the fill opacity of the element of the text in the SVG output, which it
 * otherwise takes from the target or the text around it, and the opacity of each line in the CHTML output, not
 * written for 1).
 */
interface TextPlacement {
	lines: {line: TextLine; transform: string}[];
	opacity: string | undefined;
}

/**
 * The placement of a text in the SVG output: also the transform of its <g> (the transformation of the text), and its
 * stroke opacity, which the pictures in the text take (undefined: not written, as opacity).
 */
export interface SvgTextPlacement extends TextPlacement {
	transform: string;
	strokeOpacity: string | undefined;
}

/** SvgTextPlacement(text, canvas): the text in the tree of the elements of the picture. */
export function svgTextPlacement(text: DrawnText, canvas: Canvas): SvgTextPlacement {
	// (in the units of MathJax: a text is in pt, inside the picture)
	const s = textScale(canvas.scale / inUnits(1));
	return {
		transform: matrix(text.M),
		lines: text.lines.map((line) => ({
			line: line,
			transform: "translate(" + TikzUtil.fixed(line.x) + " " + TikzUtil.fixed(line.y) + ") scale(" + s + ")"
		})),
		opacity: text.svgOpacity === undefined ? undefined : TikzUtil.fixed(text.svgOpacity),
		strokeOpacity: text.svgStrokeOpacity === undefined ? undefined : TikzUtil.fixed(text.svgStrokeOpacity)
	};
}

/**
 * The placement of a text in the CHTML output: also each clip in effect, from the outside, with its box (the range of
 * its path, in the box around it: the picture, or the box of the clip around it) and the path data of its <clipPath>
 * in its box ((0, 0) at the top left, (1, 1) at the bottom right; empty for a clip without area, which clips all).
 * The lines are placed in the innermost box.
 */
export interface ChtmlTextPlacement extends TextPlacement {
	clips: {clip: ActiveClip; path: string; box: {left: string; top: string; width: string; height: string}}[];
}

/** The opacity of a text that the outputs write (undefined for 1). */
function textOpacity(text: DrawnText): string | undefined {
	return text.opacity !== 1 ? TikzUtil.fixed(text.opacity) : undefined;
}

/**
 * ChtmlTextPlacement(text, canvas): the text over the picture, out of the SVG; undefined when the output does not draw
 * it: a text of the picture of a mask (section 38, issue-chtml-text), or a clip with no area.
 */
export function chtmlTextPlacement(text: DrawnText, canvas: Canvas): ChtmlTextPlacement | undefined {
	if (canvas.inMask) {
		return undefined;
	}
	// (the top left of the box that the next box or the lines are placed in: the picture first)
	let origin: Point = {x: canvas.bbox.x0, y: canvas.bbox.y1};
	const clips: ChtmlTextPlacement["clips"] = [];
	for (const clip of canvas.clips) {
		const r = Geometry.pathRange(clip.path) ?? {x0: origin.x, y0: origin.y, x1: origin.x, y1: origin.y};
		const w = r.x1 - r.x0,
			h = r.y1 - r.y0;
		// (the points of the path, in its range, are from 0 to 1 in its box)
		const inBox = (p: Point): Point => ({x: (p.x - r.x0) / w, y: (r.y1 - p.y) / h});
		if (w <= 0 || h <= 0) return undefined;
		const path = pathDataOf(
			clip.path.map((s) => Geometry.mapSegment(inBox, s)),
			TikzConstants.digits.transform
		);
		const box = {left: em(r.x0 - origin.x), top: em(origin.y - r.y1), width: em(w), height: em(h)};
		origin = {x: r.x0, y: r.y1};
		clips.push({clip, path, box});
	}
	const M = Geometry.compose(canvas.canvas, text.M);
	const entry = (x: number) => TikzUtil.fixed(x, TikzConstants.digits.transform);
	return {
		clips: clips,
		lines: text.lines.map((line) => {
			const P = Geometry.apply(M, {x: line.x, y: line.y});
			return {
				line: line,
				transform:
					"translate(" +
					em(P.x - origin.x) +
					", " +
					em(origin.y - P.y) +
					") matrix(" +
					[entry(M.a), entry(-M.b), entry(-M.c), entry(M.d), 0, 0].join(", ") +
					") translate(0, -" +
					em(line.h) +
					")" +
					(canvas.scale !== 1 ? " scale(" + textScale(canvas.scale) + ")" : "")
			};
		}),
		opacity: textOpacity(text)
	};
}
