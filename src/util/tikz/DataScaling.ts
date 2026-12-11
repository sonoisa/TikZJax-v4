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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/datavisualization/tikzlibrarydatavisualization.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the positions of the ticks of linear steps (the first one, the
 *    tolerance of a thousandth of the range) and the step of about n steps by the thresholds of the standard about
 *    strategy, written as functions of JavaScript numbers.
 *  This is a modified version and is not the original PGF/TikZ.
 */

/**
 * @fileoverview The numbers of the axes of a data visualization: the range of the values of an attribute, its linear
 * scaling to a length, the step of about n ticks, and the positions of the ticks of linear steps.
 */

/** The range of the values of an attribute (undefined: no value). */
export type Range = {readonly min: number; readonly max: number};

/** The range of the values, undefined for none. */
export function rangeOf(values: readonly number[]): Range | undefined {
	if (values.length === 0) {
		return undefined;
	}
	return {min: Math.min(...values), max: Math.max(...values)};
}

/**
 * The linear map of the range to [0, length] (the scaling min at 0 and max at length, which the key length gives:
 * tikzlibrarydatavisualization.code.tex 1438); no range, or one of no width, maps every value to 0.
 */
export function scaleTo(r: Range | undefined, length: number): (v: number) => number {
	var d = r === undefined ? 0 : r.max - r.min;
	return function (v) {
		return r === undefined || d === 0 ? 0 : ((v - r.min) / d) * length;
	};
}

/**
 * The standard about strategy: the mantissa of range/n is replaced by the value of the first threshold that it is
 * below (tikzlibrarydatavisualization.code.tex 1258).
 */
const STANDARD_ABOUT: readonly (readonly [number, number])[] = [
	[1.5, 1],
	[2.3, 2],
	[4, 2.5],
	[7, 5],
	[11, 10]
];

/** The step of about n ticks in the range (tikzlibrarydatavisualization.code.tex 1270-1307). */
export function aboutStep(r: Range, n: number): number {
	var around = (r.max - r.min) / n;
	if (!(around > 0)) {
		return 0;
	}
	var e = Math.floor(Math.log10(around));
	var mantissa = around / Math.pow(10, e);
	var row = STANDARD_ABOUT.find(function (t) {
		return mantissa < t[0];
	});
	return (row === undefined ? mantissa : row[1]) * Math.pow(10, e);
}

/**
 * The positions of the ticks of linear steps (tikzlibrarydatavisualization.code.tex 1170-1243): the multiples of the
 * step shifted by the phase that are in the range, with a tolerance of a thousandth of the range at both ends; a step
 * that is not positive gives the minimum only.
 */
export function linearSteps(r: Range, step: number, phase: number = 0): number[] {
	if (!(step > 0)) {
		return [r.min];
	}
	var epsilon = (r.max - r.min) / 1000;
	var k = Math.floor((r.min - phase) / step);
	var ticks: number[] = [];
	for (var v = k * step + phase; v < r.max + epsilon; v = ++k * step + phase) {
		if (v >= r.min - epsilon) {
			ticks.push(v);
		}
	}
	return ticks;
}
