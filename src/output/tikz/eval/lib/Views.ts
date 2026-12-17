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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryviews.code.tex
 *    tex/generic/pgf/basiclayer/pgfcoretransformations.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, used under the LaTeX Project Public License
 *    1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; meet and slice as a start and an end of the codes of a scope
 *    that map the scope into its window by a transformation of the canvas, written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library views of the evaluation (Part II of docs/tikz_language_specification.html, section 21, views): meet and
// slice, which map the body of the scope where they are written into a window. view is a style that uses meet
// (Keys.embeddedStyles). A library of eval/lib/, the last layer of the evaluation.

import type {AST} from "../../../../input/tikz/TikzNodes.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point} from "../../../../util/tikz/Geometry.js";
import type {KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {withReadValue} from "../../Read.js";
import {scanPoint} from "../Coordinates.js";
import {addScopeHooks} from "../Scopes.js";

/** The center and the size of the rectangle of two corners. */
function box(a: Point, b: Point): {c: Point; w: number; h: number} {
	return {c: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y)};
}

/**
 * ViewBox(v, k, f): f in the canvas that maps the view of v (its first two corners, read now: their points with the
 * transformation of the start of the scope) into its window (the other two corners, else the view), their centers on
 * each other, scaled by the largest factor with which the view fits in the window (k = meet) or the least with which it
 * covers the window (k = slice), as the SVG of the driver does with preserveAspectRatio xMidYMid (\pgfviewboxscope,
 * pgfcoretransformations.code.tex 740-808, and pgfsys-common-svg.def 173-209: nothing is clipped); the body is not
 * counted in the size of the picture (\pgf@relevantforpicturesizefalse).
 */
/** @spec ViewBox */
function viewBox(
	context: DrawingContext,
	v: KeyArg<AST.Items<AST.CoordType>>,
	k: "meet" | "slice",
	f: () => void
): void {
	/** @branch ViewBox[run] */
	var ps = withReadValue(context, v, (corners) =>
		corners.items.toArray().map((c) => Geometry.apply(context.env.T, scanPoint(context, c, context.pathEnv.S)))
	);
	var view = box(ps[0], ps[1]);
	var window = ps.length === 4 ? box(ps[2], ps[3]) : view;
	var sx = window.w / view.w,
		sy = window.h / view.h;
	var s = k === "meet" ? Math.min(sx, sy) : Math.max(sx, sy);
	var K = Geometry.composeAll(
		Geometry.shift(window.c),
		Geometry.scale(s, s),
		Geometry.shift({x: -view.c.x, y: -view.c.y})
	);
	const tracks = context.env.viewTracks;
	const rectangle = (r: typeof view) => [r.c.x - r.w / 2, r.c.y - r.h / 2, r.w, r.h];
	if (tracks) tracks.view = {box: rectangle(view), window: rectangle(window), fit: k, transform: K};
	context.bbFrozen = true;
	context.inCanvas(K, f);
}

// (the code of the start of the scope that maps it into the window, and the one of its end: tikzlibraryviews.code.tex
// 14, 16)
Keys.define("/tikz/meet", function (c, v) {
	addScopeHooks(c, function (hc, rest) {
		viewBox(hc, v, "meet", rest);
	});
});
Keys.define("/tikz/slice", function (c, v) {
	addScopeHooks(c, function (hc, rest) {
		viewBox(hc, v, "slice", rest);
	});
});
