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

import type {SvgWrapper} from "@mathjax/src/js/output/svg/Wrapper.js";
import type {BBox} from "@mathjax/src/js/util/BBox.js";

import {TikzMml, TikzSetupMml} from "./TikzMmlNodes.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Canvas, SvgNode, SvgAttributes, TikzWrapper, DrawnText} from "./Graphics.js";
import {prepareText} from "./Graphics.js";
import {svgPicturePlacement, svgTextPlacement} from "./Placement.js";
import {pictureResult, pictureBBox, drawPicture} from "./TikzWrappers.js";
// (the evaluation methods of the AST)
import "./Evaluation.js";

/**
 * Defines the SVG wrappers of the tikz nodes on the base class of the wrappers of the SVG output, and gives them
 * (Registration.ts registers them; the part that does not depend on the output is in TikzWrappers.ts). N, T and D are
 * the node, text and document types of the DOM adaptor, as in the wrappers of MathJax; the callers do not give them.
 */
export function CreateSVGWrapper<N, T, D>(wrapper: typeof SvgWrapper): ReadonlyMap<string, object> {
	abstract class AbstractSVGtikz extends wrapper<N, T, D> implements TikzWrapper {
		// Forced line breaks inside a text must be handled within that text,
		// not by the math expression containing this tikz node.
		override breakTop(mrow: SvgWrapper<N, T, D>, child: SvgWrapper<N, T, D>): SvgWrapper<N, T, D> {
			return mrow;
		}

		svgElement(kind: string, attributes: SvgAttributes = {}): SvgNode {
			return this.svg(kind, attributes);
		}

		/** Draws the lines of the text in the tree of the elements (section 17 of the AST document, SVG). */
		drawText(text: DrawnText, target: (linked: boolean) => SvgNode, canvas: Canvas): void {
			const color = Colors.css(text.color, "table");
			const placed = svgTextPlacement(text, canvas);
			const attrs: SvgAttributes = {
				transform: placed.transform,
				fill: "currentColor",
				stroke: "currentColor",
				"stroke-width": "0"
			};
			if (placed.opacity !== undefined) {
				attrs["fill-opacity"] = placed.opacity;
			}
			if (placed.strokeOpacity !== undefined) {
				attrs["stroke-opacity"] = placed.strokeOpacity;
			}
			if (text.latex.kind === "whole") {
				attrs["data-latex"] = text.latex.code;
			}
			const element = this.svgElement("g", attrs);
			if (color.mix) {
				canvas.setStyle(element, "color", color.value);
			} else if (color.value !== "currentColor") {
				canvas.setAttribute(element, "color", color.value);
			}
			// (the element of the text is that of its text part: its target is written on it)
			const g = text.target(element);
			for (const {line, transform} of placed.lines) {
				const lg = canvas.element(g, "g", {transform: transform});
				this.childNodes[line.id].toSVG([lg as N]);
			}
			const linked = prepareText(this.adaptor, element as N, text.latex);
			canvas.element(target(linked), {node: element});
		}
	}

	class SVGtikz extends AbstractSVGtikz {
		static override kind = TikzMml.prototype.kind;

		override get kind(): string {
			return TikzMml.prototype.kind;
		}

		/**
		 * A selected element that contains a picture has no outline (specification 39, policy-highlight): the
		 * explorer of MathJax gives the selected element an outline (.mjx-selected, a11y/explorer.ts), which Chrome
		 * draws around a rough box of the strokes in it (with the miters and the controls of the curves), out of the
		 * highlight. The explorer selects the picture or an element around it (the whole math, when the picture is
		 * all of it), so the rule is on the picture and on every element that contains one; the highlight shows the
		 * selection.
		 */
		static override get styles() {
			return {
				'mjx-container .mjx-selected:is(g[data-mml-node="tikz"], :has(g[data-mml-node="tikz"]))': {
					"outline": "none"
				}
			};
		}

		override computeBBox(bbox: BBox, recompute: boolean = false): void {
			pictureBBox(bbox, pictureResult(this.node));
		}

		override toSVG(parents: N[]): void {
			const svgNode = this.standardSvgNodes(parents)[0];
			const result = pictureResult(this.node);
			if (result === undefined) {
				return;
			}
			const placed = svgPicturePlacement(result);
			// (the reference color of the picture: the color of the text where it is put, the mathcolor of MathJax,
			// written or inherited from an mstyle; MathJax's SVG writes it as fill and stroke, and a picture draws with
			// currentColor, the CSS color. None for no color of the page, and in a text of a node: section 26, sem-color)
			const mathcolor = this.node.attributes.get("mathcolor");
			const color = mathcolor === undefined ? "" : String(mathcolor);
			drawPicture(this, "svg", result, this.bbox.scale, this.jax.math.start.node, (canvas) => {
				if (color !== "" && color !== "currentColor") {
					canvas.setAttribute(canvas.svg, "color", color);
				}
				canvas.setAttribute(canvas.svg, "x", placed.x);
				canvas.setAttribute(canvas.svg, "y", placed.y);
				canvas.setAttribute(canvas.svg, "width", placed.width);
				canvas.setAttribute(canvas.svg, "height", placed.height);
				this.adaptor.append(svgNode, canvas.svg as N);
			});
		}
	}

	class SVGtikzSetup extends AbstractSVGtikz {
		static override kind = TikzSetupMml.prototype.kind;

		override get kind(): string {
			return TikzSetupMml.prototype.kind;
		}

		override computeBBox(bbox: BBox, recompute: boolean = false): void {
			bbox.empty();
		}

		override toSVG(parents: N[]): void {
			this.standardSvgNodes(parents);
		}
	}

	return new Map<string, object>([
		[SVGtikz.kind, SVGtikz],
		[SVGtikzSetup.kind, SVGtikzSetup]
	]);
}
