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
 *    tex/generic/pgf/utilities/pgfcalendar.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the dates of the calendars and the forms of
 *    \pgfcalendarshorthand, as functions of the day.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The dates of the calendars (section 36 of docs/tikz_language_specification.html).

const monthNames = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December"
];
const monthShortNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The forms of a date, the two letters after \% in a day of a calendar (\pgfcalendarshorthand, pgfcalendar.code.tex
 * 685-691): the day (d-, d0 with two digits, d= with the space of a digit before a day below 10), the month (m-, m0),
 * the year (y0), the name of the month (mt) and its short name (m.).
 */
export const dateForms = ["d-", "d0", "d=", "m-", "m0", "y0", "mt", "m."] as const;

export type DateForm = (typeof dateForms)[number];

/** The date of the JDN j. */
export function dateOf(j: number): {y: number; m: number; d: number} {
	var a = j + 32044;
	var b = Math.floor((4 * a + 3) / 146097);
	var c = a - Math.floor((146097 * b) / 4);
	var d = Math.floor((4 * c + 3) / 1461);
	var e = c - Math.floor((1461 * d) / 4);
	var m = Math.floor((5 * e + 2) / 153);
	return {
		d: e - Math.floor((153 * m + 2) / 5) + 1,
		m: m + 3 - 12 * Math.floor(m / 10),
		y: 100 * b + d - 4800 + Math.floor(m / 10)
	};
}

/** The TeX code of the date of the JDN j in the form. */
export function dateText(j: number, form: DateForm): string {
	var dt = dateOf(j);
	var two = function (n: number): string {
		return (n < 10 ? "0" : "") + n;
	};
	switch (form) {
		case "d-":
			return String(dt.d);
		case "d0":
			return two(dt.d);
		case "d=":
			return (dt.d < 10 ? "\\phantom{0}" : "") + dt.d;
		case "m-":
			return String(dt.m);
		case "m0":
			return two(dt.m);
		case "y0":
			return String(dt.y);
		case "mt":
			return monthNames[dt.m - 1];
		case "m.":
			return monthShortNames[dt.m - 1];
	}
}
