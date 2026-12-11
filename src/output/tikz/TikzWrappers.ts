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
 * The part of the wrappers of the tikz nodes that does not depend on the output (CHTML or SVG): the result and the size of
 * a picture, and the drawing of its layers. The wrappers of each output
 * (CHTMLWrappers.ts, SVGWrappers.ts) are classes of their own, as MathJax needs, and use these.
 */

import {BBox} from "@mathjax/src/js/util/BBox.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";

import {TikzMmlNode} from "./TikzMmlNodes.js";
import {Graphics} from "./Graphics.js";
import type {Canvas, TikzWrapper} from "./Graphics.js";
import {drawLayers} from "./Shapes.js";
import {pictureBox} from "./Placement.js";
import type {TikzResult} from "./Shapes.js";
/** The evaluated drawing read from this node's MathML, also when the node is a copy or in another document. */
export function pictureResult(node: MmlNode): TikzResult | undefined {
	return node instanceof TikzMmlNode ? node.picture : undefined;
}

/**
 * The size of a picture in em, for the bounding box of MathJax (empty for no result): the y of its baseline is on the
 * base line, as TikZ raises the box of the picture, and its width is from trim left to trim right, as TikZ puts kerns
 * around the box (\pgfsys@typesetpicturebox, pgfsys.code.tex 1596-1610; section 39, policy-baseline and policy-trim).
 */
export function pictureBBox(bbox: BBox, result: TikzResult | undefined): void {
	bbox.empty();
	if (result !== undefined) {
		bbox.updateFrom(new BBox(pictureBox(result)));
	}
}

/**
 * Draws the layers of a picture on a new canvas (section 16 of the AST document): place(canvas) puts the <svg> of
 * the canvas in the output; scale is the size of the picture, from the math around it.
 */
export function drawPicture(
	wrapper: TikzWrapper,
	output: "chtml" | "svg",
	result: TikzResult,
	scale: number,
	destination: unknown,
	place: (canvas: Canvas) => void
): void {
	const canvas = Graphics.createCanvas(wrapper, output, result.bbox);
	canvas.scale = scale;
	place(canvas);
	drawLayers(result, canvas);
	canvas.bindDefinitions(destination);
}
