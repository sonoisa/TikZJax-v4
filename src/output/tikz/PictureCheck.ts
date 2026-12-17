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
 * The check that the output can write a picture (CheckPicture, section 37 of the specification), made when the picture
 * is evaluated, so that a value beyond what the output writes is an error of the TeX input, as TikZ stops (Dimension
 * too large), not an error of the output.
 */

import {Graphics} from "./Graphics.js";
import type {TikzWrapper} from "./Graphics.js";
import {drawLayers} from "./Shapes.js";
import type {TikzResult} from "./Shapes.js";
import {chtmlPicturePlacement, chtmlTextPlacement, svgPicturePlacement, svgTextPlacement} from "./Placement.js";

/**
 * A wrapper whose canvas makes no element: the drawing writes its values (TikzUtil.fixed, which stops a value that is
 * not finite) and leaves nothing. A text is placed as each output places it (the SVG output in the target that the
 * drawing makes for it, the CHTML output over the picture).
 */
const checkingWrapper: TikzWrapper = {
	adaptor: {
		append: () => undefined,
		getElement: () => undefined,
		lastChild: () => undefined,
		setAttribute: () => undefined,
		setStyle: () => undefined
	},
	svgElement: () => ({}),
	drawText: (text, target, canvas) => {
		target(false);
		svgTextPlacement(text, canvas);
		chtmlTextPlacement(text, canvas);
	}
};

/**
 * CheckPicture(result): the output can write the picture: it is placed in the line as each output places it, and its
 * layers are drawn, by the drawing of the outputs, on a canvas that makes no element, so that every value that they
 * write is finite (TikzUtil.fixed). (The box of the picture is laid out by MathJax with the rest of the math, as the
 * box of any other part of it.)
 */
export function checkPicture(result: TikzResult): void {
	svgPicturePlacement(result);
	chtmlPicturePlacement(result);
	drawLayers(result, Graphics.createCanvas(checkingWrapper, "svg", result.bbox));
}
