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
 * @fileoverview The text of a number that \pgfmathprintnumber prints with its default format (std, precision 2), as
 * TeX code of math: the number in fixed point when its exponent is between -1 and 4, else in scientific notation.
 * The behavior follows the manual (section 97.1) and the output of TikZ; the options of \pgfmathprintnumber are not
 * here.
 */

/** The digits after the period that the default format keeps (precision 2). */
const PRECISION = 2;

/** The exponents that the default format prints in fixed point: -precision/2 to 4. */
const FIXED_EXPONENTS = {low: -PRECISION / 2, high: 4};

/**
 * PrintNumber(x): the TeX code of math of the number x in the default format: rounded to two digits after the period,
 * without the zeros at the end (and without the period when nothing is left after it), the thousands separated by
 * {,}; a number whose exponent is out of the fixed range is m\cdot 10^{e}, its mantissa m printed in the same way.
 */
export function printNumber(x: number): string {
	if (x === 0 || !Number.isFinite(x)) {
		return x === 0 ? "0" : String(x);
	}
	var e = Math.floor(Math.log10(Math.abs(x)));
	if (e >= FIXED_EXPONENTS.low && e <= FIXED_EXPONENTS.high) {
		return fixed(x);
	}
	var m = x / Math.pow(10, e);
	// (a mantissa that rounds to 10 moves to the next exponent)
	if (Math.abs(Number(m.toFixed(PRECISION))) >= 10) {
		m /= 10;
		e += 1;
	}
	return fixed(m) + "\\cdot 10^{" + e + "}";
}

/** The fixed point text of x: rounded, the zeros at the end removed, the thousands separated. */
function fixed(x: number): string {
	var text = Math.abs(x)
		.toFixed(PRECISION)
		.replace(/\.?0+$/, "");
	if (text === "") {
		text = "0";
	}
	var [whole, part] = text.split(".");
	var grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, "{,}");
	var sign = x < 0 && text !== "0" ? "-" : "";
	return sign + grouped + (part === undefined ? "" : "." + part);
}
