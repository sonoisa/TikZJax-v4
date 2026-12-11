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

import {UnitUtil} from "@mathjax/src/js/input/tex/UnitUtil.js";
import {MapHandler} from "@mathjax/src/js/input/tex/MapHandler.js";
import {CommandMap} from "@mathjax/src/js/input/tex/TokenMap.js";
import BaseMethods from "@mathjax/src/js/input/tex/base/BaseMethods.js";

var sizeTable: Record<string, FontMetrics> | undefined;

/**
 * The sizes of the size commands of the TeX input of MathJax (the names of the sizes of LaTeX, sizeNames, whose
 * command in its table of macros has the method SetSize): the factor of the command (in em) in pt, by the name
 * of the command. The table is read when it is first needed, after the TeX input has made its maps.
 */
function mathjaxSizes(): Record<string, FontMetrics> {
	if (sizeTable === undefined) {
		var table: Record<string, FontMetrics> = {};
		// (the table of macros of the TeX input is a CommandMap, which looks up a command: TokenMap, the type that
		// MapHandler gives, does not)
		const macros = MapHandler.getMap("macros");
		if (macros instanceof CommandMap) {
			TikzConstants.sizeNames.forEach(function (name) {
				var macro = macros.lookup(name);
				// (the argument of SetSize is the factor of the size)
				const factor =
					macro !== undefined && macro !== null && macro.func === BaseMethods.SetSize ? macro.args[0] : undefined;
				if (typeof factor === "number") {
					table[name] = {size: TikzConstants.inPt(factor)};
				}
			});
		}
		sizeTable = table;
	}
	return sizeTable;
}

/** pt per unit of the table of units of the TeX input of MathJax (its values are em per unit). */
function mathjaxUnit(unit: string): number {
	return UnitUtil.UNIT_CASES.get(unit) / UnitUtil.UNIT_CASES.get("pt");
}

/** A size of the font of MathJax: its size (em), in pt. */
export interface FontMetrics {
	size: number;
}

/** The axes of a font of LaTeX: the family (rm, sf, tt), the series (md, bf) and the shape (up, it, sl, sc). */
export interface FontShape {
	readonly family: string;
	readonly series: string;
	readonly shape: string;
}

/** The font of a state of the text mode: the axes, and the size of the text mode (env.mathsize), if it has one. */
export interface FontState {
	font: FontShape;
	size: number | undefined;
}

export const TikzConstants = {
	// the white space that the literals and the regex literals skip (the comments are removed before parsing)
	whiteSpaceRegex: /^\s+/,
	// <verb>: \verb or \verb*, its delimiter, and the text to the same delimiter (the grammar and the lines of a
	// text use it alike)
	verbRegex: /^\\verb\*?([^a-zA-Z\s*])[^\n]*?\1/,

	// pt per unit: those of the table of units of the TeX input of MathJax (1pt = 0.1em, 1in = 72pt, 1px = 1pt,
	// 1mu = 1/18em), and the units of TeX that MathJax does not have by their definitions in TeX (bp is 1/72in; dd, cc
	// and sp are defined by pt); em and ex depend on the font (specification, policy-units)
	units: {
		pt: 1,
		in: mathjaxUnit("in"),
		cm: mathjaxUnit("cm"),
		mm: mathjaxUnit("mm"),
		pc: mathjaxUnit("pc"),
		px: mathjaxUnit("px"),
		mu: mathjaxUnit("mu"),
		bp: mathjaxUnit("in") / 72,
		dd: 1238 / 1157,
		cc: 14856 / 1157,
		sp: 1 / 65536
	} as Record<string, number>,

	// 1em of MathJax is 10pt (the normalsize of LaTeX)
	ptPerEm: 10,

	/** A length in pt in em, the unit of the lengths of MathJax (the one conversion, with inPt). */
	inEm(pt: number): number {
		return pt / TikzConstants.ptPerEm;
	},

	/** A length in em in pt. */
	inPt(em: number): number {
		return em * TikzConstants.ptPerEm;
	},

	// the units of the SVG output of MathJax in 1em: it writes lengths in thousandths of an em (SvgWrapper.fixed; a unit
	// test checks it against MathJax)
	outputUnitsPerEm: 1000,

	// the numbers from which toFixed writes an exponent (Number.prototype.toFixed: from 1e21)
	fixedNotationBound: 1e21,

	// the digits after the point of the numbers that the outputs write (TikzUtil.fixed), by the kind of the value: a
	// length or another value of the picture, an entry of a transformation (and a coordinate in a box of size 1), a
	// length in the units of the SVG output of MathJax (as its fixed writes them)
	digits: {length: 3, transform: 6, svgUnit: 1},

	// the names of the size commands of LaTeX that the TeX input of MathJax has (mathjaxSizes reads their factors)
	sizeNames: [
		"Tiny",
		"tiny",
		"SMALL",
		"scriptsize",
		"Small",
		"footnotesize",
		"small",
		"normalsize",
		"large",
		"Large",
		"LARGE",
		"huge",
		"Huge",
		"HUGE"
	] as readonly string[],

	// the sizes of MathJax (the factors of its size commands, in em, in pt), by the name of the size command
	// (specification, policy-font-sizes)
	get fontSizes(): Record<string, FontMetrics> {
		return mathjaxSizes();
	},

	// ex of MathJax (its TeX input), in em
	exPerEm: 0.43,

	// the spaces of MathJax around the lines of a text, in em: the least depth and height of a broken line, and the
	// padding and the margin of a display (the line leading is the option linebreaks.lineleading of the output:
	// Typesetter.outputOptions)
	lineMinDepth: 0.25,
	lineMinHeight: 0.75,
	displayPadding: 0.3,
	displayMargin: 0.7,

	// the lines of a paragraph that a box of TikZ starts with \strut (the text of a subgraph node: SubgraphContent), in
	// em: the lines of MathJax (1.2em apart, and .2em more than their depth and height when they are higher or deeper:
	// section 38, issue-font-and-lines), and the height and the depth of the \strut of LaTeX (.7 and .3 of the 1.2em:
	// latex.ltx 9600-9603)
	texLines: {baselineSkip: 1.2, strutHeight: 0.84, strutDepth: 0.36, lineSkip: 0.2},

	// the coefficient of the Bezier curves of a quarter circle
	circleKappa: 0.55228475,

	// the prefix of the ids in the <defs> of a picture (MJX-TIKZ-<picture>-<kind><n>)
	idPrefix: "MJX-TIKZ"
};
