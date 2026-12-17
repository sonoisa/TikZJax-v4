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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryshadows.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, used under the LaTeX Project Public License
 *    1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; general shadow, copy shadow and double copy shadow as codes
 *    that add a preaction of their keys and of the transformation of the shadow, written over the AST of TikzParser:
 *    the colors of copy shadow are those that fill= and draw= keep in the state of the keys (Λ.paintValues), not
 *    macros let by /utils/exec, and double copy shadow uses every shadow in both shadows.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library shadows of the evaluation (Part II of docs/tikz_language_specification.html, section 32, the shadows):
// general shadow, copy shadow and double copy shadow, each a preaction of the path or of the frame of the node where it
// is used. drop shadow, circular drop shadow and circular glow are styles that use general shadow (Keys.embeddedStyles).
// A library of eval/lib/, the last layer of the evaluation.

import {NOVALUE} from "../../../../input/tikz/TikzNodes.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";

/**
 * Kept(v): the key list of the value v of a shadow key, read where the shadow is drawn (Keys.kept: v written as one
 * macro is the key list of the macro; a key without a value adds no key).
 */
function kept(v: KeyArg<AST.KeyList | AST.Missing>): AST.KeyList {
	return Keys.kept("shadow", v);
}

/**
 * GeneralShadow(o, m): a preaction of the keys o and the transformation of the shadow, scaled by shadow scale around
 * the center of the path and shifted by m times shadow xshift and shadow yshift (m is 1, or 2 for the far shadow of
 * double copy shadow), whose values are read where the preaction is drawn (\pgfkeysvalueof:
 * tikzlibraryshadows.code.tex 22-30, 133-134).
 */
/** @spec GeneralShadow */
function generalShadow(context: DrawingContext, o: AST.KeyList, m: 1 | 2): void {
	var t =
		m === 1
			? Code.keys(
					"transform canvas={scale around={\\pgfkeysvalueof{/tikz/shadow scale}}:(current path bounding box.center), shift={({\\pgfkeysvalueof{/tikz/shadow xshift}},{\\pgfkeysvalueof{/tikz/shadow yshift}})}}"
				)
			: Code.keys(
					"transform canvas={scale around={\\pgfkeysvalueof{/tikz/shadow scale}}:(current path bounding box.center), shift={({2*\\pgfkeysvalueof{/tikz/shadow xshift}},{2*\\pgfkeysvalueof{/tikz/shadow yshift}})}}"
				);
	var env = context.env;
	env.preactions = env.preactions.concat([new AST.KeyList(o.items.concat(t.items))]);
}

/**
 * CopyPaint: the item of the keys of copy shadow that fills and draws the shadow with the colors that fill= and draw=
 * gave (Λ.paintValues, as the path of the shadow has them after every path: \tikz@fillcolor and \tikz@strokecolor,
 * tikzlibraryshadows.code.tex 106, 113-114), or without a color where none was given (SetPaint).
 */
/** @spec CopyPaint */
function copyPaint(context: DrawingContext): void {
	/** @branch CopyPaint[run] */
	var paint = context.env.paintValues;
	Keys.setPaint(context, "fill", paint.fill ?? NOVALUE);
	Keys.setPaint(context, "draw", paint.draw ?? NOVALUE);
}

/**
 * CopyShadow(v, n): the n shadows of copy shadow (n = 1) and double copy shadow (n = 2), the far one first, each filled
 * and drawn with the colors of the path (CopyPaint), shifted by .5ex, with every shadow and the keys v
 * (tikzlibraryshadows.code.tex 104-145; every shadow in both shadows of double copy shadow: section 38,
 * issue-copy-shadow-color).
 */
/** @spec CopyShadow */
function copyShadow(context: DrawingContext, v: KeyArg<AST.KeyList | AST.Missing>, n: 1 | 2): void {
	/** @branch CopyShadow[run] */
	var paint = new AST.KeyList(
		List.fromArray([new Option.Some<AST.KeyItemType>(Keys.native("copy shadow", copyPaint))])
	);
	var keys = new AST.KeyList(
		paint.items
			.concat(Code.keys("shadow scale=1, shadow xshift=.5ex, shadow yshift=.5ex, every shadow").items)
			.concat(kept(v).items)
	);
	if (n === 2) {
		/** @branch CopyShadow[if n = 2] */
		generalShadow(context, keys, 2);
	}
	generalShadow(context, keys, 1);
}

// (general shadow={o}: a preaction of o and the transformation of the shadow; tikzlibraryshadows.code.tex 22-30)
Keys.define("/tikz/general shadow", function (c, v) {
	generalShadow(c, kept(v), 1);
});
Keys.define("/tikz/copy shadow", function (c, v) {
	copyShadow(c, v, 1);
});
Keys.define("/tikz/double copy shadow", function (c, v) {
	copyShadow(c, v, 2);
});
