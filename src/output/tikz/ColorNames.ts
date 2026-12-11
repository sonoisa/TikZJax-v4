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
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the names of the colors of the state and whether the name of
 *    an unknown key is a color (\pgfutil@doifcolorelse of the unknown keys of /tikz/), written over the state of
 *    the evaluation.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The colors by their names (section 26: Named, ColorOfName; section 22: IsColorName). Every place that looks up the
// color of a name does it here: the colors of the state (StateColor), the colors that the user writes (ColorOfName:
// the picture, the page, xcolor and the color package of MathJax), and the color table of MathJax with its names of
// CSS.

import {NameTable} from "../../core/tikz/NameTable.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Color} from "../../util/tikz/Colors.js";
import {fillColorOf} from "./Env.js";
import type {Env} from "./Env.js";
import type {DrawingContext} from "./DrawingContext.js";

/**
 * The name of the concept color of mindmap (CONCEPT of section 31), a color of the state (Λ.conceptColor): no name of
 * <color-name> writes it.
 */
export const CONCEPT = "@concept";

/** The values of the named colors of CSS (CSS Color 4) that are names of the base colors of xcolor (sameAsCss). */
const CSS_COLOR_NAMES: Readonly<Record<string, string>> = {
	red: "#ff0000",
	green: "#008000",
	blue: "#0000ff",
	brown: "#a52a2a",
	lime: "#00ff00",
	orange: "#ffa500",
	pink: "#ffc0cb",
	purple: "#800080",
	teal: "#008080",
	violet: "#ee82ee",
	cyan: "#00ffff",
	magenta: "#ff00ff",
	yellow: "#ffff00",
	olive: "#808000",
	black: "#000000",
	darkgray: "#a9a9a9",
	gray: "#808080",
	lightgray: "#d3d3d3",
	white: "#ffffff"
};

/**
 * The base color of xcolor of the name, when its value is that of the CSS color of the same name (CSS Color 4, the
 * named colors), as MathJax gives a name that its table does not have to CSS: the color is the same in TikZ and in
 * MathJax. Undefined for another name, or a name whose two values differ (green is #00ff00 in xcolor, #008000 in CSS).
 */
function sameAsCss(name: string): Color | undefined {
	var color = Colors.basicColors()[name];
	var css = CSS_COLOR_NAMES[name];
	return color !== undefined && css !== undefined && Colors.hex(Colors.toRGB(color, "table")) === css
		? color
		: undefined;
}

/** The rows of the table of the colors of MathJax (ColorNames.mathjaxColors): the color of a name, as its color package gives it. */
class MathjaxColorRows {
	private readonly context: DrawingContext;

	constructor(context: DrawingContext) {
		this.context = context;
	}

	get(name: string): Color | undefined {
		// (MathJax gives a name of its table as its value, and another name to CSS as it is: a base color of xcolor whose
		// value is that of the CSS color of its name is that color, the same in TikZ and in MathJax; section 39,
		// policy-color-models)
		var value = this.context.typesetter.mathjaxColor(name);
		var hex = /^#([0-9A-Fa-f]{6})$/.exec(value);
		return hex !== null ? ColorNames.htmlColor(hex[1]) : sameAsCss(value);
	}
}

export const ColorNames = {
	/**
	 * StateColor(n): a color of the state by its name: . is the current color (xcolor), pgfstrokecolor and pgffillcolor
	 * the stroke and the fill colors (\pgfsetstrokecolor, \pgfsetfillcolor: pgfcoregraphicstate.code.tex 127, 162; always
	 * defined: section 38, issue-state-color-names), and CONCEPT the concept color of mindmap (\tikz@concept@color,
	 * which the styles of mindmap name where they are used: tikzlibrarymindmap.code.tex 245-260); undefined for another
	 * name. The one list of these names, for the colors of TikZ, of the unknown keys and of the text.
	 */
	stateColor: function (env: Env, n: string): Color | undefined {
		return n === "."
			? env.cur
			: n === "pgfstrokecolor"
				? env.stroke
				: n === "pgffillcolor"
					? fillColorOf(env.fillc)
					: n === CONCEPT
						? env.conceptColor
						: undefined;
	},

	/** Named(n): a color by its name (a color of the state, or the colors of section 26). */
	/** @spec Named */
	named: function (context: DrawingContext, n: string): Color {
		/** @branch Named[run] */
		var env = context.env;
		var s = ColorNames.stateColor(env, n);
		if (s !== undefined) {
			/** @branch-shared the four names of the colors of the state are one list, StateColor, which the colors of TikZ, the unknown keys and the text read (section 38, issue-state-color-names): one arm for the four ifs of the specification */
			/** @branch Named[if n = "."] */
			/** @branch Named[if n = "pgfstrokecolor"] */
			/** @branch Named[if n = "pgffillcolor"] */
			/** @branch Named[if n = CONCEPT] */
			return s;
		}
		// (the one lookup of a color name, ColorOfName; another name is the error of the table of the colors, Lookup)
		return ColorNames.colorOfName(context, n) ?? env.colorTable().get(n);
	},

	/** IsColorName(n): whether the name of an unknown key is a color (it has "!" outside braces, or names a color). */
	/** @spec IsColorName */
	isColorName: function (context: DrawingContext, n: string): boolean {
		/** @branch IsColorName[run] */
		// (a name with ! outside braces is a mix of colors: \pgfutil@in@, pgfutil-common.tex 211-214)
		return (
			TikzUtil.lastOutsideBraces(n, "!") >= 0 ||
			ColorNames.stateColor(context.env, n) !== undefined ||
			ColorNames.colorOfName(context, n) !== undefined
		);
	},

	/**
	 * ColorOfName(n): the color of a name that the user writes, the one lookup of a color name (section 26): a color that
	 * the picture or the text defined (\colorlet, \definecolor in Λ.colors), then a color of the page that TikZJax defined
	 * while MathJax has the value that it was given (PageNames: section 39, policy-page-colors), then the colors of TikZ
	 * (xcolor's), then the table of the colors of the color package of MathJax (section 39, policy-color-models);
	 * undefined for another name.
	 */
	/** @spec ColorOfName */
	colorOfName: function (context: DrawingContext, n: string): Color | undefined {
		/** @branch ColorOfName[run] */
		var env = context.env;
		if (env.colors.defined.has(n)) {
			/** @branch ColorOfName[if n が図かノードの文字で定義した色（\colorlet、\definecolor）] */
			return env.colorTable().find(n);
		}
		return (
			env.names?.color(n, context.typesetter.mathjaxColor(n)) ??
			env.colorTable().find(n) ??
			ColorNames.mathjaxColors(context).find(n)
		);
	},

	/**
	 * The color that a definition of the page made (\definecolor, \colorlet: Λ.colors), which TikzJax hands to MathJax
	 * (MathJaxEdef); the name is defined, as the definition made it.
	 */
	defined: function (env: Env, n: string): Color {
		return env.colorTable().get(n);
	},

	/** The table of the colors of the color package of MathJax (policy-color-models): its names of six hexadecimal digits. */
	mathjaxColors: function (context: DrawingContext): NameTable<Color> {
		return new NameTable("color", new MathjaxColorRows(context));
	},

	/** The color of the six hexadecimal digits of HTML (two for each of red, green and blue). */
	htmlColor: function (hex: string): Color {
		return Colors.rgb(
			parseInt(hex.substring(0, 2), 16) / 255,
			parseInt(hex.substring(2, 4), 16) / 255,
			parseInt(hex.substring(4, 6), 16) / 255
		);
	}
};
