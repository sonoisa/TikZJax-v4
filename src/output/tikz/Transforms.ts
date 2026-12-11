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
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the transformations that the keys add, now or when the
 *    collected transformations run (\tikz@addtransform), written over the state of the evaluation.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The transformations that the keys add (section 22): AddTransform and Transform. Every key that changes Λ.T does it
// here.

import {error} from "../../core/tikz/TikzError.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Transform} from "../../util/tikz/Geometry.js";
import type {DrawingContext} from "./DrawingContext.js";

export const Transforms = {
	/**
	 * AddTransform(code): code changes Λ.T, now, or when the collected transformations run (\tikz@addtransform,
	 * tikz.code.tex 56-62: in the options of a node, a circle, a child, …).
	 */
	/** @spec AddTransform */
	addTransform: function (context: DrawingContext, code: () => void): void {
		/** @branch AddTransform[run] */
		var env = context.env;
		if (context.page) {
			/** @branch AddTransform[if Γ.page] */
			// (TikZ stops: Undefined control sequence \tikz@transform, which a picture defines: tikz.code.tex 1727)
			throw error("a transformation outside of a picture: TikZ defines \\tikz@transform in a picture only");
		}
		if (env.transforms === undefined) {
			/** @branch AddTransform[if Λ.transforms = ⊥] */
			code();
		} else {
			/** @branch AddTransform[else of if Λ.transforms = ⊥] */
			env.transforms = env.transforms.concat([code]);
		}
	},

	/** Transform(U): Λ.T ← Λ.T ∘ U(), where U is evaluated when the transformation runs (AddTransform). */
	/** @spec Transform */
	transform: function (context: DrawingContext, U: () => Transform): void {
		/** @branch Transform[run] */
		Transforms.addTransform(context, function () {
			context.env.T = Geometry.compose(context.env.T, U());
		});
	}
};
