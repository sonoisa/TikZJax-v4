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
 * The registration of the MathML nodes of TikZJax and of their wrappers on a document of MathJax, through the public
 * factories of the document (its mmlFactory, and the wrapper factory of its output jax). The default tables of
 * MathJax (MML, ChtmlWrappers, SvgWrappers) are not written: each document gets the classes, and an output jax that
 * replaces the one of a document (as the menu of MathJax does before it rerenders) gets them before it renders.
 */

import type {MathDocument} from "@mathjax/src/js/core/MathDocument.js";
import type {OutputJax} from "@mathjax/src/js/core/OutputJax.js";
import type {ChtmlWrapper} from "@mathjax/src/js/output/chtml/Wrapper.js";
import type {SvgWrapper} from "@mathjax/src/js/output/svg/Wrapper.js";

import {TikzMml, TikzSetupMml} from "./TikzMmlNodes.js";
import {CreateCHTMLWrapper} from "./CHTMLWrappers.js";
import {CreateSVGWrapper} from "./SVGWrappers.js";
import {mathjaxClasses} from "./MathJaxClasses.js";

/**
 * The part of a factory of MathJax (Factory.ts: the mmlFactory, a wrapper factory) that registers a class under a
 * kind. (The wrapper classes of TikZJax take the wrapper factory of their output, as those of MathJax do; the class
 * type of a wrapper factory of MathJax declares a wider one, which its own table of wrappers meets with any.)
 */
interface ClassFactory {
	getNodeClass(kind: string): unknown;
	setNodeClass(kind: string, nodeClass: unknown): void;
}

// the MathML nodes of TikZJax by their kinds
const nodeClasses = new Map<string, object>([
	[TikzMml.prototype.kind, TikzMml],
	[TikzSetupMml.prototype.kind, TikzSetupMml]
]);

// the wrapper classes of TikZJax by their kinds, built once for each base class of the wrappers of an output
const chtmlWrappers = new Map<typeof ChtmlWrapper, ReadonlyMap<string, object>>();
const svgWrappers = new Map<typeof SvgWrapper, ReadonlyMap<string, object>>();

/** The classes that a factory has under their kinds (a class that it has already is not set again). */
function setClasses(factory: ClassFactory, classes: ReadonlyMap<string, object>): void {
	classes.forEach((nodeClass, kind) => {
		if (factory.getNodeClass(kind) !== nodeClass) {
			factory.setNodeClass(kind, nodeClass);
		}
	});
}

/**
 * Registers the MathML nodes of TikZJax in the mmlFactory of the document, and their wrappers in the wrapper factory
 * of its output jax (an output jax that draws no wrappers, as one that gives MathML only, gets none), told by the
 * classes of the outputs of the setup of MathJax (MathJaxClasses).
 */
export function registerTikz<N, T, D>(document: MathDocument<N, T, D>): void {
	setClasses(document.mmlFactory, nodeClasses);
	const jax: OutputJax<N, T, D> = document.outputJax;
	const classes = mathjaxClasses();
	const chtml = classes.chtml();
	if (chtml !== undefined && jax instanceof chtml.jax) {
		const made = chtmlWrappers.get(chtml.wrapper) ?? CreateCHTMLWrapper(chtml.wrapper);
		chtmlWrappers.set(chtml.wrapper, made);
		setClasses(jax.factory, made);
	}
	const svg = classes.svg();
	if (svg !== undefined && jax instanceof svg.jax) {
		const made = svgWrappers.get(svg.wrapper) ?? CreateSVGWrapper(svg.wrapper);
		svgWrappers.set(svg.wrapper, made);
		setClasses(jax.factory, made);
	}
}
