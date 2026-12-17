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
 *  Changes: ported from TeX to TypeScript for MathJax; the steps of the form relative* (the rounding, the keys used
 *    after it, the check of the form that every relative sets, with its error, and the form without another rounding),
 *    written over the decimal numbers of NumberFormat.ts.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The number format of \pgfmathprintnumber in the evaluation (Part II of docs/tikz_language_specification.html, section
// 23): the state of the keys of /pgf/number format/ (Λ.numberFormat) and their effects, and the form that the state
// gives a number (PrintNumber). The digits and the text are computed in src/util/tikz/NumberFormat.ts, without the
// state, and the part of the exponent is decided in Keys.ts (ExponentForm), which uses the key list of sci generic.
// RelativeNumber is ported from pgfmathfloat.code.tex. The rest is written from the behavior: the manual (section 97),
// the output of TikZ and the analysis of pgfmathfloat.code.tex.

import {error, notRight, unknownKind} from "../../../core/tikz/TikzError.js";
import {isMissing} from "../../../input/tikz/TikzNodes.js";
import type {AST, Readable} from "../../../input/tikz/TikzNodes.js";
import type {UserText} from "../../../util/tikz/TikzUtil.js";
import {decimalOf, fractionOf, isWhole, roundDecimal, wholeOf} from "../../../util/tikz/NumberFormat.js";
import type {
	Decimal,
	ExponentForm,
	FormedNumber,
	NumberWriting,
	PrintedNumber,
	StyledNumber
} from "../../../util/tikz/NumberFormat.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Code, Env} from "../Env.js";
import type {KeyArg} from "../Env.js";
import {Keys} from "../Keys.js";
import {Read, withReadValue} from "../Read.js";

/** The form of the numbers: std has the bounds of the exponents in fixed point, and relative* its power of ten. */
type NumberForm =
	| {readonly kind: "fixed" | "sci" | "int detect" | "int trunc" | "fixed relative" | "frac"}
	| {readonly kind: "std"; readonly low: number | undefined; readonly high: number | undefined}
	| {readonly kind: "relative"; readonly exponent: number};

/** The writing of the exponents: the one of a key, or the key list of sci generic, as written, with #1, #2 and #3. */
type ExponentStyle =
	| Exclude<ExponentForm, {kind: "generic"}>
	| {readonly kind: "generic"; readonly keys: AST.Text<UserText>};

/**
 * The record of Λ.numberFormat. The precision is read where a number is printed (.store in, pgfmathfloat.code.tex 1015);
 * the numbers of the other items are read where their keys are used. The keys with a value only are in Λ.K.
 */
interface NumberFormat {
	readonly form: NumberForm;
	readonly precision: KeyArg<AST.Expr>;
	// (none: the digits of the precision)
	readonly sciPrecision: number | undefined;
	readonly exponentStyle: ExponentStyle;
	readonly fixedZerofill: boolean;
	readonly sciZerofill: boolean;
	readonly sepInFractionals: boolean;
	readonly skipZeroPeriod: boolean;
	readonly showPositive: boolean;
	readonly retainUnitMantissa: boolean;
	readonly fracWhole: boolean;
	readonly assumeMath: boolean;
}

declare module "../Env.js" {
	interface Env {
		// Λ.numberFormat: the form and the writing of the numbers of \pgfmathprintnumber (/pgf/number format/)
		numberFormat: NumberFormat;
	}
}

Env.initializers.push(function (env) {
	// (pgfmathfloat.code.tex 56, 1006, 1046, 1052, 1084, 1710)
	env.numberFormat = {
		form: {kind: "std", low: undefined, high: undefined},
		precision: Code.xFull("2"),
		sciPrecision: undefined,
		exponentStyle: {kind: "power"},
		fixedZerofill: false,
		sciZerofill: false,
		sepInFractionals: false,
		skipZeroPeriod: false,
		showPositive: false,
		retainUnitMantissa: true,
		fracWhole: true,
		assumeMath: false
	};
});

function setNumberFormat(c: DrawingContext, f: Partial<NumberFormat>): void {
	c.env.numberFormat = {...c.env.numberFormat, ...f};
}

// -- the forms

for (const kind of ["fixed", "sci", "int detect", "int trunc", "fixed relative", "frac"] as const) {
	Keys.define(`/pgf/number format/${kind}`, function (c) {
		setNumberFormat(c, {form: {kind}});
	});
}
// (the bounds are read where the key is used, as \edef reads them: pgfmathfloat.code.tex 1100-1129)
Keys.define("/pgf/number format/std", function (c, v) {
	const key = "/pgf/number format/std";
	const [low, high] = withReadValue(c, v, (x): [number | undefined, number | undefined] =>
		isMissing(x)
			? [undefined, undefined]
			: [Read.integerValue(c, key, x.a), x.b.map((b) => Read.integerValue(c, key, b)).getOrElse(undefined)]
	);
	setNumberFormat(c, {form: {kind: "std", low, high}});
});
// (the value is rounded to an integer, half away from 0: pgfmathfloat.code.tex 985-992)
Keys.define("/pgf/number format/relative*", function (c, v) {
	const x = Read.number(c, v);
	setNumberFormat(c, {form: {kind: "relative", exponent: Math.sign(x) * Math.round(Math.abs(x))}});
});

// -- the digits

Keys.define("/pgf/number format/precision", function (c, v) {
	setNumberFormat(c, {precision: v});
});
// (read where the key is used, as \edef reads it: pgfmathfloat.code.tex 1016-1025)
Keys.define("/pgf/number format/sci precision", function (c, v) {
	setNumberFormat(c, {
		sciPrecision: withReadValue(c, v, (x) =>
			isMissing(x) ? undefined : Read.integerValue(c, "/pgf/number format/sci precision", x)
		)
	});
});

// -- the switches (.is if)

Keys.define("/pgf/number format/fixed zerofill", function (c, v) {
	setNumberFormat(c, {fixedZerofill: Read.bool(c, v)});
});
Keys.define("/pgf/number format/sci zerofill", function (c, v) {
	setNumberFormat(c, {sciZerofill: Read.bool(c, v)});
});
Keys.define("/pgf/number format/1000 sep in fractionals", function (c, v) {
	setNumberFormat(c, {sepInFractionals: Read.bool(c, v)});
});
Keys.define("/pgf/number format/skip 0.", function (c, v) {
	setNumberFormat(c, {skipZeroPeriod: Read.bool(c, v)});
});
Keys.define("/pgf/number format/showpos", function (c, v) {
	setNumberFormat(c, {showPositive: Read.bool(c, v)});
});
Keys.define("/pgf/number format/retain unit mantissa", function (c, v) {
	setNumberFormat(c, {retainUnitMantissa: Read.bool(c, v)});
});
Keys.define("/pgf/number format/frac whole", function (c, v) {
	setNumberFormat(c, {fracWhole: Read.bool(c, v)});
});
Keys.define("/pgf/number format/assume math mode", function (c, v) {
	setNumberFormat(c, {assumeMath: Read.bool(c, v)});
});

// -- the writing of the exponents

const EXPONENT_STYLES = {
	"/pgf/number format/sci 10e": "power",
	"/pgf/number format/sci 10^e": "power",
	"/pgf/number format/sci e": "e",
	"/pgf/number format/sci E": "E",
	"/pgf/number format/sci subscript": "subscript",
	"/pgf/number format/sci superscript": "superscript"
} as const;
for (const key of Object.keys(EXPONENT_STYLES) as (keyof typeof EXPONENT_STYLES)[]) {
	Keys.define(key, function (c) {
		setNumberFormat(c, {exponentStyle: {kind: EXPONENT_STYLES[key]}});
	});
}
// (the keys of the value, with three parameters, are used where a number is printed with an exponent: ExponentForm)
Keys.define("/pgf/number format/sci generic", function (c, v) {
	const keys = withReadValue(c, v, (t) => t.asCode());
	TikzUtil.checkDefinition("/pgf/number format/sci generic", "#1#2#3", keys.text);
	setNumberFormat(c, {exponentStyle: {kind: "generic", keys}});
});

// -- the keys with a value only, read where a number is printed (WritingOf, FractionDenominator, ExponentForm)

for (const key of [
	"/pgf/number format/set decimal separator",
	"/pgf/number format/set thousands separator",
	"/pgf/number format/min exponent for 1000 sep",
	"/pgf/number format/@dec sep mark",
	"/pgf/number format/@sci exponent mark",
	"/pgf/number format/sci generic/mantissa sep",
	"/pgf/number format/sci generic/exponent",
	"/pgf/number format/frac TeX",
	"/pgf/number format/frac denom",
	"/pgf/number format/frac shift"
] as const) {
	Keys.define(key, function () {});
}

/** The digits kept after the period for the value n of a precision: a negative one rounds nothing. */
function digitsOf(n: number): number {
	return n < 0 ? Infinity : n;
}

/** The digits after the period that are written even if they are 0: p with zerofill, and else none (nor without p). */
function filled(zerofill: boolean, p: number): number {
	return zerofill && Number.isFinite(p) ? p : 0;
}

/** The precision of the state, read now. */
function precisionOf(context: DrawingContext): number {
	return Read.integerValue(context, "/pgf/number format/precision", context.env.numberFormat.precision);
}

/**
 * PrintNumber(ks, e): the number of the expression e in its form and its writing, with the keys ks used in its group
 * before the number is read, as \pgfqkeys{/pgf/number format}{ks} (pgfmathfloat.code.tex 1654-1665).
 */
/** @spec PrintNumber */
export function printNumber(context: DrawingContext, ks: AST.KeyList, e: Readable<AST.Expr>): PrintedNumber {
	/** @branch PrintNumber[run] */
	return context.group(function () {
		Keys.keys(context, ks, "/pgf/number format/");
		const styled = formNumber(context, decimalOf(Read.number(context, e)));
		return {...styled, assumeMath: context.env.numberFormat.assumeMath};
	});
}

/** FormNumber(d): the form and the writing that the state gives the number d. */
/** @spec FormNumber */
function formNumber(context: DrawingContext, d: Decimal): StyledNumber {
	/** @branch FormNumber[run] */
	const form = context.env.numberFormat.form,
		q = precisionOf(context);
	if (form.kind === "relative") {
		/** @branch FormNumber[if Λ.numberFormat.form が relative⟨r⟩] */
		return relativeNumber(context, d, form.exponent, digitsOf(q));
	}
	return shapeNumber(context, d, form, q, digitsOf(q));
}

/**
 * RelativeNumber(d, r, p): d rounded to p digits after the period of d/10^r, in the form that the style every relative
 * sets, which rounds no more. The order of the steps is that of pgfmathfloat.code.tex 1163-1224, and the key list, the
 * check of the form and the error are those of 1213-1218 there (ported).
 */
/** @spec RelativeNumber */
function relativeNumber(context: DrawingContext, d: Decimal, r: number, p: number): StyledNumber {
	/** @branch RelativeNumber[run] */
	const rounded = roundDecimal(d, p - r);
	return context.group(function () {
		Keys.keys(context, Code.keys("every relative, fixed zerofill=false, sci zerofill=false"), "/pgf/number format/");
		const form = context.env.numberFormat.form;
		if (form.kind === "relative") {
			/** @branch RelativeNumber[if Λ.numberFormat.form が relative] */
			throw error("The '/pgf/number format/every relative' style should set a valid display style");
		}
		return shapeNumber(context, rounded, form, precisionOf(context), Infinity);
	});
}

/**
 * ShapeNumber(d, f, q, p): d in the form f, with the writing of the state. q is the value of the precision, which the
 * least exponent of std comes from, and p the digits kept after the period (Infinity rounds nothing).
 */
/** @spec ShapeNumber */
function shapeNumber(
	context: DrawingContext,
	d: Decimal,
	form: Exclude<NumberForm, {kind: "relative"}>,
	q: number,
	p: number
): StyledNumber {
	/** @branch ShapeNumber[run] */
	const F = context.env.numberFormat;
	const styled = (n: FormedNumber): StyledNumber => ({n, writing: writingOf(context)});
	const fixed = (value: Decimal, places = 0) => styled({kind: "fixed", value, places});
	const rounded = () => fixed(roundDecimal(d, p), filled(F.fixedZerofill, p));
	const sci = () => styled(sciNumber(context, d, F.sciPrecision === undefined ? p : digitsOf(F.sciPrecision)));
	switch (form.kind) {
		case "fixed":
			/** @branch ShapeNumber[case f: fixed] */
			return rounded();
		case "sci":
			/** @branch ShapeNumber[case f: sci] */
			return sci();
		case "std":
			/** @branch ShapeNumber[case f: std] */
			return (form.low ?? -Math.trunc(q / 2)) <= d.exponent && d.exponent <= (form.high ?? 4) ? rounded() : sci();
		case "int detect":
			/** @branch ShapeNumber[case f: int detect] */
			return isWhole(roundDecimal(d, 6)) ? fixed(roundDecimal(d, 6)) : sci();
		case "int trunc":
			/** @branch ShapeNumber[case f: int trunc] */
			return fixed(wholeOf(d));
		case "fixed relative":
			/** @branch ShapeNumber[case f: fixed relative] */
			return fixed(roundDecimal(d, digitsOf(p - 1) - d.exponent));
		case "frac":
			/** @branch ShapeNumber[case f: frac] */
			return styled(
				fractionOf(d, {
					whole: F.fracWhole,
					shift: Read.integerValue(
						context,
						"/pgf/number format/frac shift",
						Keys.readStoredKey(context, "/pgf/number format/frac shift")
					),
					denominator: fractionDenominator(context)
				})
			);
		default:
			throw unknownKind(form);
	}
}

/** SciNumber(d, p): d with an exponent, its mantissa rounded to p digits after the period. */
/** @spec SciNumber */
function sciNumber(context: DrawingContext, d: Decimal, p: number): FormedNumber {
	/** @branch SciNumber[run] */
	const m = roundDecimal({...d, exponent: 0}, p);
	// (a mantissa rounded up to 10 is 1, with the next exponent)
	const mantissa = {...m, exponent: 0},
		exponent = d.exponent + m.exponent,
		places = filled(context.env.numberFormat.sciZerofill, p);
	return {kind: "sci", mantissa, places, exponent, form: Keys.exponentForm(context, mantissa, places, exponent)};
}

/** FractionDenominator(): the denominator that the user gave, an integer from 1, or undefined for none. */
/** @spec FractionDenominator */
function fractionDenominator(context: DrawingContext): number | undefined {
	/** @branch FractionDenominator[run] */
	const key = "/pgf/number format/frac denom";
	const n = Read.unlessEmpty(context, Keys.readStoredKey(context, key), (e) => Read.integerValue(context, key, e));
	if (n === undefined) {
		/** @branch FractionDenominator[if v = AST.Text("")] */
		return undefined;
	}
	if (n < 1) {
		/** @branch FractionDenominator[if n < 1] */
		throw notRight(key, TikzUtil.num(n));
	}
	return n;
}

/** WritingOf(): how the state writes a number, whatever the number is. */
/** @spec WritingOf */
function writingOf(context: DrawingContext): NumberWriting {
	/** @branch WritingOf[run] */
	const F = context.env.numberFormat;
	const text = (
		name: "set decimal separator" | "set thousands separator" | "@dec sep mark" | "@sci exponent mark" | "frac TeX"
	): UserText =>
		withReadValue(context, Keys.readStoredKey(context, `/pgf/number format/${name}`), (t) => t.writtenText());
	return {
		decimalSeparator: text("set decimal separator"),
		thousandsSeparator: text("set thousands separator"),
		minThousandsExponent: Read.integerValue(
			context,
			"/pgf/number format/min exponent for 1000 sep",
			Keys.readStoredKey(context, "/pgf/number format/min exponent for 1000 sep")
		),
		sepInFractionals: F.sepInFractionals,
		skipZeroPeriod: F.skipZeroPeriod,
		showPositive: F.showPositive,
		retainUnitMantissa: F.retainUnitMantissa,
		decimalMark: text("@dec sep mark"),
		exponentMark: text("@sci exponent mark"),
		fractionCommand: text("frac TeX")
	};
}
