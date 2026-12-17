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

import type {ChtmlWrapper} from "@mathjax/src/js/output/chtml/Wrapper.js";
import type {BBox} from "@mathjax/src/js/util/BBox.js";
import type {ChtmlWrapperFactory} from "@mathjax/src/js/output/chtml/WrapperFactory.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";

import {illegalState} from "../../core/tikz/TikzError.js";
import {TikzMml, TikzSetupMml} from "./TikzMmlNodes.js";
import {Colors} from "../../util/tikz/Colors.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import type {Canvas, SvgNode, SvgAttributes, TikzWrapper, DrawnText} from "./Graphics.js";
import {prepareText} from "./Graphics.js";
import {chtmlPicturePlacement, chtmlTextPlacement} from "./Placement.js";
import type {ChtmlTextPlacement} from "./Placement.js";
import {pictureResult, pictureBBox, drawPicture} from "./TikzWrappers.js";
// (the evaluation methods of the AST)
import "./Evaluation.js";

const SVGNS = "http://www.w3.org/2000/svg";

/**
 * Defines the CHTML wrappers of the tikz nodes on the base class of the wrappers of the CHTML output, and gives them
 * (Registration.ts registers them; the part that does not depend on the output is in TikzWrappers.ts). N, T and D are
 * the node, text and document types of the DOM adaptor, as in the wrappers of MathJax; the callers do not give them.
 */
export function CreateCHTMLWrapper<N, T, D>(wrapper: typeof ChtmlWrapper): ReadonlyMap<string, object> {
	abstract class AbstractCHTMLtikz extends wrapper<N, T, D> implements TikzWrapper {
		// the element of this tikz node while it is drawn (the texts are put on it): readonly, set by the drawing (toCHTML)
		// for its time
		readonly container: N | undefined;

		// (the type of the parent is that of MathJax, which gives null as the parent of the root)
		constructor(factory: ChtmlWrapperFactory<N, T, D>, node: MmlNode, parent: ChtmlWrapper<N, T, D>) {
			super(factory, node, parent);
			this.container = undefined;
		}

		// Forced line breaks inside a text must be handled within that text,
		// not by the math expression containing this tikz node.
		override breakTop(mrow: ChtmlWrapper<N, T, D>, child: ChtmlWrapper<N, T, D>): ChtmlWrapper<N, T, D> {
			return mrow;
		}

		svgElement(kind: string, attributes: SvgAttributes = {}): SvgNode {
			return this.adaptor.node(kind, attributes, [], SVGNS);
		}

		/** Puts the lines of the text over the picture (section 17 of the AST document, CHTML). */
		// (the texts are drawn over the picture, not in the SVG: the target in it is not made, and a text of the picture
		// of a mask, which only the SVG can hold, is not drawn: section 38, issue-chtml-text)
		drawText(text: DrawnText, inSvg: (linked: boolean) => SvgNode, canvas: Canvas): void {
			const placed = chtmlTextPlacement(text, canvas);
			if (placed === undefined) {
				return;
			}
			const container = this.container;
			if (container === undefined) {
				throw illegalState("the tikz node is not drawn yet");
			}
			const color = Colors.css(text.color, "table");
			// (the texts are over the picture, out of the clips of the <svg>: they are clipped by boxes at the ranges of the
			// clips, with the clips in CSS)
			const box = this.clipBoxes(container, canvas, placed);
			// (the lines of the text are in one element, which has its data-latex, as the <g> of the text in SVG; it has no
			// style of its own: each line is placed in the box)
			const target = this.html("mjx-tikz-lines", text.latex.kind === "whole" ? {"data-latex": text.latex.code} : {});
			this.adaptor.append(box, target);
			for (const {line, transform} of placed.lines) {
				const element = this.html("mjx-tikz-text");
				this.adaptor.setStyle(element, "transform", transform);
				if (color.value !== "currentColor") {
					this.adaptor.setStyle(element, "color", color.value);
				}
				if (placed.opacity !== undefined) {
					this.adaptor.setStyle(element, "opacity", placed.opacity);
				}
				this.childNodes[line.id].toCHTML([element]);
				if (text.latex.kind === "copy") {
					prepareText(this.adaptor, element, text.latex);
				}
				this.adaptor.append(target, element);
			}
		}

		/**
		 * The box to put a text into: the container, or the innermost of the nested <mjx-tikz-clip> of the clips in
		 * effect, each placed at the range of its clip and clipped (CSS clip-path) by the <clipPath> of the clip in that
		 * box (section 17 of the AST document), made once for a clip.
		 */
		clipBoxes(container: N, canvas: Canvas, placed: ChtmlTextPlacement): N {
			let target = container;
			for (const {clip, path, box: place} of placed.clips) {
				let definition = canvas.textClips.get(clip);
				if (definition === undefined) {
					definition = canvas.define("clip", "clipPath", {clipPathUnits: "objectBoundingBox"});
					canvas.textClips.set(clip, definition);
					canvas.element(definition.element, "path", {d: path, "clip-rule": clip.rule});
				}
				const box = this.html("mjx-tikz-clip");
				this.adaptor.setStyle(box, "left", place.left);
				this.adaptor.setStyle(box, "top", place.top);
				this.adaptor.setStyle(box, "width", place.width);
				this.adaptor.setStyle(box, "height", place.height);
				canvas.reference(definition, box, "clip-path", "style");
				this.adaptor.append(target, box);
				target = box;
			}
			return target;
		}
	}

	class CHTMLtikz extends AbstractCHTMLtikz {
		static override kind = TikzMml.prototype.kind;

		override get kind(): string {
			return TikzMml.prototype.kind;
		}

		static override get styles() {
			return {
				"mjx-tikz": {
					"display": "inline-block",
					"position": "relative"
				},
				"mjx-tikz > svg": {
					"position": "absolute",
					"left": "0",
					"top": "0"
				},
				"mjx-tikz-clip": {
					"position": "absolute"
				},
				"mjx-tikz-text": {
					"position": "absolute",
					"left": "0",
					"top": "0",
					"transform-origin": "0 0",
					"white-space": "nowrap"
				}
			};
		}

		override computeBBox(bbox: BBox, recompute: boolean = false): void {
			pictureBBox(bbox, pictureResult(this.node));
		}

		override toCHTML(parents: N[]): void {
			const chtml = this.standardChtmlNodes(parents)[0];
			const result = pictureResult(this.node);
			if (result === undefined) {
				return;
			}
			const placed = chtmlPicturePlacement(result);
			this.adaptor.setStyle(chtml, "width", placed.width);
			this.adaptor.setStyle(chtml, "height", placed.height);
			if (placed.marginLeft !== undefined) {
				this.adaptor.setStyle(chtml, "margin-left", placed.marginLeft);
			}
			if (placed.marginRight !== undefined) {
				this.adaptor.setStyle(chtml, "margin-right", placed.marginRight);
			}
			if (placed.verticalAlign !== undefined) {
				this.adaptor.setStyle(chtml, "vertical-align", placed.verticalAlign);
			}
			// (the box of the texts of the picture while it is drawn)
			TikzUtil.withFields<{container: N | undefined}, void>(
				this,
				(c) => {
					Object.assign(this, c);
				},
				{container: chtml},
				() => {
					drawPicture(this, "chtml", result, this.bbox.scale, this.jax.math.start.node, (canvas) => {
						canvas.setAttribute(canvas.svg, "width", placed.width);
						canvas.setAttribute(canvas.svg, "height", placed.height);
						this.adaptor.append(chtml, canvas.svg as N);
					});
				}
			);
		}
	}

	class CHTMLtikzSetup extends AbstractCHTMLtikz {
		static override kind = TikzSetupMml.prototype.kind;

		override get kind(): string {
			return TikzSetupMml.prototype.kind;
		}

		override computeBBox(bbox: BBox, recompute: boolean = false): void {
			bbox.empty();
		}

		override toCHTML(parents: N[]): void {
			this.standardChtmlNodes(parents);
		}
	}

	return new Map<string, object>([
		[CHTMLtikz.kind, CHTMLtikz],
		[CHTMLtikzSetup.kind, CHTMLtikzSetup]
	]);
}
