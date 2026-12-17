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

// The fonts by the names of LaTeX (section 19): the font requested and the font selected, the fonts that MathJax has for
// the names of the encodings, the families, the series and the shapes, and the declarations without an argument.

import {NameTable} from "../../core/tikz/NameTable.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {Font} from "./Env.js";

/**
 * The state of the font of a text: the font that the declarations have requested, which the math and the pictures of the
 * text have, and the font selected, which the letters have.
 */
export interface Selection {
	readonly requested: Font;
	readonly selected: Font;
}

/** SelectFont(f): the state where the font f is requested and selected (\selectfont). */
/** @spec SelectFont */
export function select(font: Font): Selection {
	/** @branch SelectFont[run] */
	return {requested: font, selected: font};
}

/** PictureSize(n): the size (pt) that the size command \n gives a picture, or undefined for another command. */
/** @spec PictureSize */
function pictureSize(name: string): number | undefined {
	return TikzUtil.lookup(TikzConstants.fontSizes, name)?.size;
}

// the encodings whose names are taken (section 19, the table of the encodings); MathJax draws the characters of Unicode,
// so that an encoding changes nothing
const encodings = new NameTable(
	"font encoding",
	new Map(
		[
			"OT1",
			"T1",
			"OML",
			"OMS",
			"OMX",
			"U",
			"TS1",
			"TU",
			"OT2",
			"OT4",
			"T2A",
			"T2B",
			"T2C",
			"X2",
			"LY1",
			"LGR",
			"T3",
			"T5",
			"OT6",
			"T4",
			"TS3"
		].map((name) => [name, name])
	)
);

/**
 * FontAxis(n, v): the axis of the font that the value v of the declaration \n sets, as MathJax has it: Helvetica is the
 * sans-serif font and Courier the typewriter one; a name that has none is the standard font (LaTeX takes another font
 * for a name that it does not know, with a warning), and an encoding, whose name is checked, sets nothing.
 */
/** @spec FontAxis */
export function fontAxis(name: string, value: string): Partial<Font> {
	switch (name) {
		case "\\fontencoding":
			encodings.get(value);
			return {};
		case "\\fontfamily":
			if (["cmss", "lmss", "lmssq", "phv", "pag"].includes(value)) return {family: "sf"};
			return {family: ["cmtt", "lmtt", "pcr"].includes(value) ? "tt" : "rm"};
		case "\\fontseries":
			return {series: ["b", "bx", "sb", "eb", "ub"].includes(value) ? "bf" : "md"};
		default:
			return {shape: ["it", "sl", "sc"].includes(value) ? value : "up"};
	}
}

/** The reading of a name of the standard fonts (\rmdefault) where the declaration acts: its meaning there. */
type ReadDefault = (name: UserText) => string;

const family = (value: string) => fontAxis("\\fontfamily", value);
const series = (value: string) => fontAxis("\\fontseries", value);
const shape = (value: string) => fontAxis("\\fontshape", value);

/** NormalFont(get): the axes of the standard font (\normalfont), by the names that get reads. */
/** @spec NormalFont */
function normal(get: ReadDefault): Partial<Font> {
	return {
		...fontAxis("\\fontencoding", get(UserText.constant("\\encodingdefault"))),
		...family(get(UserText.constant("\\familydefault"))),
		...series(get(UserText.constant("\\seriesdefault"))),
		...shape(get(UserText.constant("\\shapedefault")))
	};
}

// the declarations of the fonts without an argument (section 19, the table of the declarations): those of LaTeX set one
// axis, and the commands \bf, \it, \rm, \sf, \tt (of LaTeX 2.09, which MathJax has) go back to the standard font first
const simple: Record<string, (get: ReadDefault) => Partial<Font>> = {
	bfseries: (get) => series(get(UserText.constant("\\bfdefault"))),
	mdseries: (get) => series(get(UserText.constant("\\mddefault"))),
	itshape: (get) => shape(get(UserText.constant("\\itdefault"))),
	slshape: (get) => shape(get(UserText.constant("\\sldefault"))),
	scshape: (get) => shape(get(UserText.constant("\\scdefault"))),
	upshape: (get) => shape(get(UserText.constant("\\updefault"))),
	rmfamily: (get) => family(get(UserText.constant("\\rmdefault"))),
	sffamily: (get) => family(get(UserText.constant("\\sfdefault"))),
	ttfamily: (get) => family(get(UserText.constant("\\ttdefault"))),
	normalfont: normal,
	rm: (get) => ({...normal(get), ...simple.rmfamily(get)}),
	bf: (get) => ({...normal(get), ...simple.bfseries(get)}),
	it: (get) => ({...normal(get), ...simple.itshape(get)}),
	sf: (get) => ({...normal(get), ...simple.sffamily(get)}),
	tt: (get) => ({...normal(get), ...simple.ttfamily(get)})
};

/** The names of the declarations of the fonts without an argument, but for the sizes and \selectfont. */
export const simpleNames = Object.keys(simple);

/**
 * SimpleSelection(s, n, get): the state s after the declaration \n without an argument: a size, or the axes that the
 * table gives, or nothing (\selectfont) is requested, and the font requested is selected.
 */
/** @spec SimpleSelection */
export function simpleSelection(state: Selection, name: string, get: ReadDefault): Selection {
	const size = pictureSize(name);
	const axes = size === undefined ? TikzUtil.lookup(simple, name)?.(get) : {size: size};
	return select({...state.requested, ...axes});
}
