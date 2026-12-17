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
 *    tex/generic/pgf/math/pgfmathfloat.code.tex
 *  Original work: Copyright (c) Christian Feuersaenger and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the steps that find the numerator and the denominator of a
 *    fraction (frac) and their rounding to integers, computed with the numbers of JavaScript over decimal digits.
 *  This is a modified version and is not the original PGF/TikZ.
 */

/**
 * @fileoverview The numbers that \pgfmathprintnumber writes (the number format of section 23 of
 * docs/tikz_language_specification.html): a number in decimal digits and its rounding (Decimal), the form that the
 * state gave it (FormedNumber), and the text of that form, TeX code of math (StyledText). Nothing here reads the state:
 * src/output/tikz/eval/NumberPrinting.ts does.
 * FractionOf is ported from pgfmathfloat.code.tex. The rest is written from the behavior: the manual (section 97) and
 * the output of TikZ.
 */

import {TikzUtil} from "./TikzUtil.js";
import type {UserText} from "./TikzUtil.js";

/**
 * A number in decimal digits: ±d0.d1d2… × 10^exponent, without zeros at the start and at the end of its digits; 0 has
 * no digit, no sign and the exponent 0. Rounding and the powers of ten are exact on it, as they are on the digits that
 * TikZ reads (a product of a Number by a power of ten is not).
 */
export interface Decimal {
	readonly negative: boolean;
	readonly digits: readonly number[];
	readonly exponent: number;
}

/**
 * How the part of the exponent is written: \cdot 10^{e}, e{±}e, E{±}e, _{e} or ^{e}; or the texts of the keys of sci
 * generic, which the exponent and the mantissa of this number gave.
 */
export type ExponentForm =
	| {readonly kind: "power" | "e" | "E" | "subscript" | "superscript"}
	| {readonly kind: "generic"; readonly separator: UserText; readonly text: UserText};

/** A number in its form. places: the digits after the period that are written even if they are 0 (0 for none). */
export type FormedNumber =
	| {readonly kind: "fixed"; readonly value: Decimal; readonly places: number}
	| {
			readonly kind: "sci";
			// (its exponent is 0)
			readonly mantissa: Decimal;
			readonly places: number;
			readonly exponent: number;
			readonly form: ExponentForm;
	  }
	| {
			readonly kind: "fraction";
			readonly negative: boolean;
			readonly whole: number;
			// (0 for a number without a fraction)
			readonly numerator: number;
			readonly denominator: number;
	  };

/** How a number is written, whatever the number is (WritingOf). The texts are put as written. */
export interface NumberWriting {
	readonly decimalSeparator: UserText;
	readonly thousandsSeparator: UserText;
	// the least exponent of a number whose whole part is separated in thousands
	readonly minThousandsExponent: number;
	// whether the digits after the period are separated in thousands too
	readonly sepInFractionals: boolean;
	// whether the whole part 0 of a number with digits after the period is left out
	readonly skipZeroPeriod: boolean;
	// whether a number that is not negative has the sign +
	readonly showPositive: boolean;
	// whether the mantissa 1 is written
	readonly retainUnitMantissa: boolean;
	// the text after the whole part (@dec sep mark) and the one before the exponent (@sci exponent mark)
	readonly decimalMark: UserText;
	readonly exponentMark: UserText;
	// the command of a fraction (frac TeX)
	readonly fractionCommand: UserText;
}

/** A number in its form and its writing: the text of the number is decided (FormNumber). */
export interface StyledNumber {
	readonly n: FormedNumber;
	readonly writing: NumberWriting;
}

/**
 * A number to be put in a text. assumeMath: whether the place where its text is put is already in math, so that the
 * text is not in \ensuremath. Two procedures make it: PrintNumber, with the value of the key assume math mode, and
 * Made.decimal, for the mantissa given to the keys of sci generic, always in math (the text is a part of the number,
 * which is put in \ensuremath once, as a whole).
 */
export interface PrintedNumber extends StyledNumber {
	readonly assumeMath: boolean;
}

/** The decimal number of the digits with the exponent of the first one, without its zeros at the start and the end. */
function decimal(negative: boolean, digits: readonly number[], exponent: number): Decimal {
	const first = digits.findIndex((d) => d !== 0);
	if (first < 0) return {negative: false, digits: [], exponent: 0};
	let end = digits.length;
	while (digits[end - 1] === 0) end--;
	return {negative, digits: digits.slice(first, end), exponent: exponent - first};
}

/** DecimalOf(x): the digits of the decimal notation of the number x (Num). */
export function decimalOf(x: number): Decimal {
	const [whole, fraction = ""] = TikzUtil.num(Math.abs(x)).split(".");
	return decimal(x < 0, Array.from(whole + fraction, Number), whole.length - 1);
}

/** The number of the decimal number d. */
function valueOf(d: Decimal): number {
	return (d.negative ? -1 : 1) * Number((d.digits.join("") || "0") + "e" + (d.exponent - d.digits.length + 1));
}

/** The number of the digits of d before the period (none, or less, for a number less than 1). */
function wholeDigits(d: Decimal): number {
	return d.exponent + 1;
}

/**
 * RoundDecimal(d, p): d rounded to p digits after the period, half away from 0. p is an integer (a negative one rounds
 * the digits before the period), or Infinity, which rounds nothing.
 */
export function roundDecimal(d: Decimal, p: number): Decimal {
	const kept = wholeDigits(d) + p;
	if (kept >= d.digits.length) return d;
	if (kept < 0) return decimal(false, [], 0);
	// (a 0 before the digits takes the carry)
	const digits = [0, ...d.digits.slice(0, kept)];
	if (d.digits[kept] >= 5) {
		let i = digits.length - 1;
		while (digits[i] === 9) digits[i--] = 0;
		digits[i]++;
	}
	return decimal(d.negative, digits, d.exponent + 1);
}

/** WholeOf(d): d without its digits after the period. */
export function wholeOf(d: Decimal): Decimal {
	return decimal(d.negative, d.digits.slice(0, Math.max(wholeDigits(d), 0)), d.exponent);
}

/** Whether d has no digit after the period. */
export function isWhole(d: Decimal): boolean {
	return d.digits.length <= wholeDigits(d);
}

/** The digits of d after the period, as a number that is not negative. */
function fractionalPart(d: Decimal): Decimal {
	const skipped = Math.max(wholeDigits(d), 0);
	return decimal(false, d.digits.slice(skipped), d.exponent - skipped);
}

/**
 * The integer nearest to x ≥ 0, the one below for a half, as the fractions of TikZ round (\pgfmathfloat@loc@@to@int,
 * pgfmathfloat.code.tex 1362-1367, ported).
 */
function nearestInteger(x: number): number {
	const below = Math.floor(x);
	return x - below > 0.5 ? below + 1 : below;
}

/**
 * FractionOf(d, o): the number d as a fraction (frac). The denominator is the one that the user gave, and else it is
 * found from the digits: with r = M·10^E the fractional part of |d| (1 ≤ M < 10) and m the fractional part of M, the
 * factor f = 10^shift/m (1 when m is 0) gives the fraction f·M / (f·10^(−E)), made of integers and reduced. With whole,
 * the whole part of d is beside the fraction, and else in its numerator. The steps are those of \pgfmathfloatgetfrac@,
 * pgfmathfloat.code.tex 1321-1459 (ported).
 */
export function fractionOf(
	d: Decimal,
	o: {readonly whole: boolean; readonly shift: number; readonly denominator: number | undefined}
): FormedNumber {
	const whole = Math.abs(valueOf(wholeOf(d))),
		rest = fractionalPart(d);
	let numerator: number, denominator: number;
	if (o.denominator !== undefined) {
		denominator = o.denominator;
		numerator = nearestInteger(valueOf(rest) * denominator);
	} else {
		const mantissa: Decimal = {...rest, exponent: 0},
			m = valueOf(fractionalPart(mantissa)),
			f = m === 0 ? 1 : Math.pow(10, o.shift) / m;
		const n = nearestInteger(f * valueOf(mantissa)),
			q = Math.round(nearestInteger(f) * Math.pow(10, -rest.exponent)),
			common = TikzUtil.gcd(n, q);
		numerator = n / common;
		denominator = q / common;
	}
	if (!o.whole) numerator += whole * denominator;
	const besides = o.whole ? whole : 0;
	return {
		kind: "fraction",
		negative: d.negative && (besides !== 0 || numerator !== 0),
		whole: besides,
		numerator,
		denominator
	};
}

/**
 * StyledText(p): the TeX code of math of the number p in its form and its writing.
 */
export function styledText(p: StyledNumber): string {
	const w = p.writing;
	switch (p.n.kind) {
		case "fixed":
			return signText(p.n.value.negative, w) + fixedText(p.n.value, p.n.places, w);
		case "sci":
			return signText(p.n.mantissa.negative, w) + sciText(p.n, w);
		case "fraction":
			return signText(p.n.negative, w) + fractionText(p.n, w);
	}
}

/** The sign of a number: - for a negative one, + for another one with showpos. */
function signText(negative: boolean, w: NumberWriting): string {
	return negative ? "-" : w.showPositive ? "+" : "";
}

/** The digits in groups of three, the first one of `first` digits (1 to 3; three for none given). */
function thousands(digits: string, first: number = 3): string[] {
	const out = [digits.slice(0, first)];
	for (let i = first; i < digits.length; i += 3) out.push(digits.slice(i, i + 3));
	return out;
}

/** The digits of |d| in fixed point, with zeros up to `places` digits after the period, and their separators. */
function fixedText(d: Decimal, places: number, w: NumberWriting): string {
	const count = wholeDigits(d),
		digits = d.digits.join("");
	const whole = count > 0 ? digits.slice(0, count).padEnd(count, "0") : "0",
		fraction = ("0".repeat(Math.max(-count, 0)) + digits.slice(Math.max(count, 0))).padEnd(places, "0");
	// (a number without digits has the exponent 0, so that its count is 1 and its whole part is 0)
	const separated = whole.length > 3 && whole.length - 1 >= w.minThousandsExponent;
	const wholeText = separated
		? thousands(whole, whole.length % 3 || 3).join(w.thousandsSeparator)
		: w.skipZeroPeriod && whole === "0" && fraction !== ""
			? ""
			: whole;
	if (fraction === "") return [wholeText, w.decimalMark].join("");
	const fractionText = w.sepInFractionals ? thousands(fraction).join(w.thousandsSeparator) : fraction;
	return [wholeText, w.decimalMark, w.decimalSeparator, fractionText].join("");
}

/** The mantissa of n without its sign and its exponent; the mantissa 1 is left out without retain unit mantissa. */
function sciText(n: FormedNumber & {kind: "sci"}, w: NumberWriting): string {
	const unit = n.mantissa.digits.length === 1 && n.mantissa.digits[0] === 1;
	const omitted = unit && !w.retainUnitMantissa;
	const mantissa = omitted ? "" : fixedText(n.mantissa, n.places, w);
	switch (n.form.kind) {
		case "power":
			return [mantissa, w.exponentMark, (omitted ? "" : "\\cdot ") + "10^{" + n.exponent + "}"].join("");
		case "generic":
			return [mantissa, w.exponentMark, omitted ? n.form.text : TikzUtil.joinTeX(n.form.separator, n.form.text)].join(
				""
			);
	}
	// (the forms without a factor keep the digit 1, which the exponent needs)
	const exponent =
		n.form.kind === "subscript"
			? "_{" + n.exponent + "}"
			: n.form.kind === "superscript"
				? "^{" + n.exponent + "}"
				: n.form.kind + "{" + (n.exponent < 0 ? "-" : "+") + "}" + Math.abs(n.exponent);
	return [omitted ? "1" : mantissa, w.exponentMark, exponent].join("");
}

/** The whole part of the fraction n and the fraction, without its sign; the one that is 0 is left out. */
function fractionText(n: FormedNumber & {kind: "fraction"}, w: NumberWriting): string {
	if (n.numerator === 0) return TikzUtil.num(n.whole);
	return [
		n.whole === 0 ? "" : TikzUtil.num(n.whole),
		w.fractionCommand,
		"{" + TikzUtil.num(n.numerator) + "}{" + TikzUtil.num(n.denominator) + "}"
	].join("");
}
