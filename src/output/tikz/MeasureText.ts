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

import type {MathDocument} from "@mathjax/src/js/core/MathDocument.js";
import type {MathItem} from "@mathjax/src/js/core/MathItem.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {OutputJax} from "@mathjax/src/js/core/OutputJax.js";
import type {SVG} from "@mathjax/src/js/output/svg.js";
import type {OptionList} from "@mathjax/src/js/util/Options.js";
import type {MathItemClass} from "./MathJaxClasses.js";

/** The output jax, as used to measure (CommonOutputJax: getBBox, and getMetricsFor, which getMetrics applies). */
type MeasuringOutputJax = Pick<SVG<unknown, unknown, unknown>, "getBBox" | "getMetricsFor">;

/** A measuring output must supply both callable methods before an item is typeset. */
function canMeasure(
	output: OutputJax<unknown, unknown, unknown> & Partial<MeasuringOutputJax>
): output is OutputJax<unknown, unknown, unknown> & MeasuringOutputJax {
	return typeof output.getBBox === "function" && typeof output.getMetricsFor === "function";
}

/**
 * The metrics of a math, as MathJax gives them to its item (setMetrics), and the font families of the surroundings
 * that the output jax gives its mtext and merror, when its options mtextInheritFont and merrorInheritFont are set.
 */
interface MathMetrics {
	em: number;
	ex: number;
	containerWidth: number;
	scale: number;
	mtextFamily: string | undefined;
	merrorFamily: string | undefined;
}

/** The metrics that a convert gave its math item (MathDocument.ts convert). */
function givenMetrics(math: MathItem<unknown, unknown, unknown>): MathMetrics {
	// (the families of the output data of MathJax, any values of an OptionList: strings, "" when MathJax gives none)
	var mtext: unknown = math.outputData.mtextFamily,
		merror: unknown = math.outputData.merrorFamily;
	return {
		em: math.metrics.em,
		ex: math.metrics.ex,
		containerWidth: math.metrics.containerWidth,
		scale: math.metrics.scale,
		mtextFamily: typeof mtext === "string" ? mtext : "",
		merrorFamily: typeof merror === "string" ? merror : ""
	};
}

/**
 * The metrics measured for the container of a math (getMetricsFor), as getMetrics of the output jax gives them to the
 * item, with the family for mtext and merror by its options (common.ts getMetrics).
 */
function containerMetrics(m: ReturnType<MeasuringOutputJax["getMetricsFor"]>, options: OptionList): MathMetrics {
	return {
		em: m.em,
		ex: m.ex,
		containerWidth: m.containerWidth,
		scale: m.scale,
		mtextFamily: options.mtextInheritFont ? m.family : undefined,
		merrorFamily: options.merrorInheritFont ? m.family : undefined
	};
}

/** Measure the text lines of one math item in em (section 19, Typeset), using its page or convert metrics. */
export function createLineMeasurer(
	document: MathDocument<unknown, unknown, unknown>,
	page: MathItem<unknown, unknown, unknown>,
	inConvert: boolean
) {
	let pageMetrics: MathMetrics | undefined;
	return function measureLine(m: MmlNode) {
		// (the output jax of the document, which measures when it is one of MathJax's outputs: CommonOutputJax)
		var outputJax = document.outputJax;
		if (!canMeasure(outputJax)) {
			return undefined;
		}
		var textMath: MathItem<unknown, unknown, unknown> = new (document.options.MathItem as MathItemClass)(
			"",
			null,
			false,
			{i: 0, n: 0, delim: "", node: page.start.node}
		);
		// (the metrics of the math of the page, those that MathJax gives its item, measured once: in a convert, those that
		// the convert gave it before the compile, MathDocument.ts convert; in a math of the page, those that getMetrics of
		// the output jax gives it after the compile, measured for the container of the math and its display, common.ts
		// getMetrics and getMetricsFor)
		var metrics = (pageMetrics ??= inConvert
			? givenMetrics(page)
			: containerMetrics(
					outputJax.getMetricsFor(document.adaptor.parent(page.start.node), page.display),
					outputJax.options
				));
		textMath.setMetrics(metrics.em, metrics.ex, metrics.containerWidth, metrics.scale);
		// (the families of the surroundings for mtext and merror, which the output jax reads from the data of the item)
		textMath.outputData = {
			...(metrics.mtextFamily === undefined ? {} : {mtextFamily: metrics.mtextFamily}),
			...(metrics.merrorFamily === undefined ? {} : {merrorFamily: metrics.merrorFamily})
		};
		// (first typeset as a math of the document, a copy of the line in a math node, as the output jax typesets a math,
		// in an element of its own that is not in the page: the output jax measures the characters that its font does
		// not have while it typesets, CHTML in the element of the math, common.ts toDOM, chtml.ts measureTextNode, and
		// keeps their widths, common.ts measureTextNodeWithCache; then the line itself, the root, is measured)
		textMath.root = document.mmlFactory.create("math", {}, [m.copy()]);
		textMath.typeset(document);
		textMath.root = m;
		return outputJax.getBBox(textMath, document);
	};
}
