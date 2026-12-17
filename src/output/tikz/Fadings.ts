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
 *    tex/generic/pgf/libraries/pgflibraryfadings.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the fadings of the library, written as data: the stops of their
 *    shadings.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The fadings of the page (Π.fadings of the specification, section 19): the fadings of the library fadings, which are
// always there (section 38, issue-libraries), and those that \tikzfadingfrompicture, \tikzfading and \pgfdeclarefading
// declare (globally, as \pgfsys@fadingfrombox defines them with \xdef).

import {Geometry} from "../../util/tikz/Geometry.js";
import type {Rect} from "../../util/tikz/Geometry.js";
import {Colors} from "../../util/tikz/Colors.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {Piece} from "../../util/tikz/PathConstruction.js";
import {PageRepository} from "./Repositories.js";
import {Shape, mapPath} from "./Shapes.js";
import type {FadingPicture, Shading} from "./Shapes.js";
import type {EvaluationState} from "./EvaluationState.js";

/**
 * ShadingPicture(sh): the picture of a fading made of a shading (\pgfdeclarefading{…}{\pgfuseshading{…}}, and the
 * node of \tikzfading turned by shading angle): the shading over its own square of 100bp mapped by its T, in the box of
 * the square of 100bp around the origin. In the PDF of TikZ, a shading of a fading paints its whole square, beyond
 * the circle of a radial one (as mutool, Ghostscript and pdftocairo draw it).
 */
/** @spec ShadingPicture */
export function shadingPicture(sh: Shading): FadingPicture {
	/** @branch ShadingPicture[run] */
	var r = 50 * TikzConstants.units.bp;
	var box: Rect = {x0: -r, y0: -r, x1: r, y1: r};
	return {
		items: [new Shape.Shade(mapPath(sh.T, Piece.segments(Piece.rectangle({x: -r, y: -r}, {x: r, y: r}, false))), sh)],
		box: box
	};
}

/**
 * The fadings of the library (pgflibraryfadings.code.tex): the stops of their shadings, the positions over the 100bp of
 * the box (radial: over the radius of 50bp), opaque (pgftransparent!0, white) or transparent (pgftransparent!100,
 * black).
 */
var LIBRARY: Record<string, {kind: "horizontal" | "vertical" | "radial"; stops: [number, number][]}> = {
	"east": {
		kind: "horizontal",
		stops: [
			[0, 1],
			[0.25, 1],
			[0.75, 0],
			[1, 0]
		]
	},
	"west": {
		kind: "horizontal",
		stops: [
			[0, 0],
			[0.25, 0],
			[0.75, 1],
			[1, 1]
		]
	},
	"north": {
		kind: "vertical",
		stops: [
			[0, 1],
			[0.25, 1],
			[0.75, 0],
			[1, 0]
		]
	},
	"south": {
		kind: "vertical",
		stops: [
			[0, 0],
			[0.25, 0],
			[0.75, 1],
			[1, 1]
		]
	},
	"circle with fuzzy edge 10 percent": {
		kind: "radial",
		stops: [
			[0, 1],
			[0.45, 1],
			[0.5, 0],
			[1, 0]
		]
	},
	"circle with fuzzy edge 15 percent": {
		kind: "radial",
		stops: [
			[0, 1],
			[0.425, 1],
			[0.5, 0],
			[1, 0]
		]
	},
	"circle with fuzzy edge 20 percent": {
		kind: "radial",
		stops: [
			[0, 1],
			[0.4, 1],
			[0.5, 0],
			[1, 0]
		]
	},
	"fuzzy ring 15 percent": {
		kind: "radial",
		stops: [
			[0, 0],
			[0.425, 0],
			[0.4625, 1],
			[0.5, 0],
			[1, 0]
		]
	}
};

/**
 * A declaration of a fading: it takes the typesetter of a picture that uses the fading and gives the picture of the
 * fading (the texts of the picture of tikzfadingfrompicture are typeset as texts of the picture that uses the fading,
 * so that they are drawn in its mask), with the state of the evaluation of that picture, in which the picture of the
 * fading is evaluated (not that of the declaration: a later picture does not go on with the expansions of an earlier
 * one). Each declaration is a new function, by which a picture keeps the picture made of it (Γ.fadings).
 */
export type FadingSource = (typesetter: object, evaluation: EvaluationState) => FadingPicture;

/** The declarations of the fadings of the library, by their names. */
function libraryFadings(): [string, FadingSource][] {
	return Object.keys(LIBRARY).map(function (name) {
		var f = LIBRARY[name];
		return [
			name,
			constant(
				shadingPicture({
					kind: f.kind,
					focus: Geometry.origin,
					T: Geometry.identity,
					stops: f.stops.map(function (s) {
						return {at: s[0], color: Colors.gray(s[1])};
					})
				})
			)
		];
	});
}

/**
 * The fadings of the page (Π.fadings): Lookup(name) and Define(name, source). A name that no fading has is
 * UnknownName, as \pgfsys@usefading stops (Undefined fading).
 */
export class FadingRepository extends PageRepository<FadingSource> {
	constructor() {
		super("fading", libraryFadings());
	}
}

/** Constant(picture): a new declaration, which gives the picture to every typesetter. */
/** @spec Constant */
export function constant(picture: FadingPicture): FadingSource {
	/** @branch Constant[run] */
	return function () {
		return picture;
	};
}
