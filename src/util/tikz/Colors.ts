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

import {TikzUtil} from "./TikzUtil.js";

export type ColorModel = "rgb" | "gray" | "cmyk";

/**
 * A color of the text of a node (Foreground, the color of a text part): its value, whose part of the reference color
 * is evaluated in the state where it is read, the color evaluated with the reference color of the text for the current
 * color (around: its reference color is that of the text, around what it colors), and the CSS value of that color
 * (ColorCSS).
 */
export interface ForegroundColor {
	readonly value: Color;
	readonly around: Color;
	readonly css: string;
}

/**
 * A color of xcolor: its model and components, and q, the part of the reference color in it (section 26, sem-color:
 * the color where the color is interpreted, currentColor in SVG and CSS). The value is q * (the reference color) +
 * (1 - q) * (model, c).
 */
export interface Color {
	// (a fill is a color or a pattern: Fill)
	readonly kind: "color";
	readonly model: ColorModel;
	readonly c: readonly number[];
	readonly q: number;
}

/** How a cmyk color is made RGB: as the strokes and fills, or as the stops of a shading and the text. */
export type CmykConversion = "product" | "table";

export const Colors = {
	rgb: function (r: number, g: number, b: number): Color {
		return {kind: "color", model: "rgb", c: [r, g, b], q: 0};
	},

	gray: function (g: number): Color {
		return {kind: "color", model: "gray", c: [g], q: 0};
	},

	cmyk: function (c: number, m: number, y: number, k: number): Color {
		return {kind: "color", model: "cmyk", c: [c, m, y, k], q: 0};
	},

	/**
	 * The reference color itself (q = 1): what it is depends on where the color is interpreted (section 26, sem-color:
	 * the color of the text where a picture is put, black in a fading, the color of the text around a text part).
	 */
	base: {kind: "color", model: "gray", c: [0], q: 1} as Color,

	/** The basic colors of xcolor. */
	basicColors: function (): Record<string, Color> {
		var map = TikzUtil.emptyMap<Color>();
		map["red"] = Colors.rgb(1, 0, 0);
		map["green"] = Colors.rgb(0, 1, 0);
		map["blue"] = Colors.rgb(0, 0, 1);
		map["brown"] = Colors.rgb(0.75, 0.5, 0.25);
		map["lime"] = Colors.rgb(0.75, 1, 0);
		map["orange"] = Colors.rgb(1, 0.5, 0);
		map["pink"] = Colors.rgb(1, 0.75, 0.75);
		map["purple"] = Colors.rgb(0.75, 0, 0.25);
		map["teal"] = Colors.rgb(0, 0.5, 0.5);
		map["violet"] = Colors.rgb(0.5, 0, 0.5);
		map["cyan"] = Colors.cmyk(1, 0, 0, 0);
		map["magenta"] = Colors.cmyk(0, 1, 0, 0);
		map["yellow"] = Colors.cmyk(0, 0, 1, 0);
		map["olive"] = Colors.cmyk(0, 0, 1, 0.5);
		map["black"] = Colors.gray(0);
		map["darkgray"] = Colors.gray(0.25);
		map["gray"] = Colors.gray(0.5);
		map["lightgray"] = Colors.gray(0.75);
		map["white"] = Colors.gray(1);
		return map;
	},

	/** The components of the color in the model (the q of the color is kept). */
	convert: function (color: Color, model: ColorModel): Color {
		if (color.model === model) {
			return color;
		}
		var c = color.c;
		var out: number[];
		switch (color.model) {
			case "gray":
				out = model === "rgb" ? [c[0], c[0], c[0]] : [0, 0, 0, 1 - c[0]];
				break;
			case "rgb":
				if (model === "gray") {
					out = [0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]];
				} else {
					var cc = 1 - c[0],
						mm = 1 - c[1],
						yy = 1 - c[2];
					var k = Math.min(cc, mm, yy);
					out = [cc - k, mm - k, yy - k, k];
				}
				break;
			case "cmyk":
				if (model === "gray") {
					out = [1 - Math.min(1, 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2] + c[3])];
				} else {
					out = [1 - Math.min(1, c[0] + c[3]), 1 - Math.min(1, c[1] + c[3]), 1 - Math.min(1, c[2] + c[3])];
				}
				break;
		}
		return {kind: "color", model: model, c: out, q: color.q};
	},

	/** Whether the two colors are the same: their models, components and parts of the reference color. */
	same: function (a: Color, b: Color): boolean {
		return a.model === b.model && a.q === b.q && a.c.length === b.c.length && a.c.every((x, i) => x === b.c[i]);
	},

	/**
	 * ApplyBase(C, D) of section 26: the color c whose reference color is the color d instead; the result has the part of
	 * the reference color of d, for its own reference color.
	 */
	applyBase: function (c: Color, d: Color): Color {
		return Colors.mix(d, 100 * c.q, {...c, q: 0});
	},

	/** p% of c and (100 - p)% of d (Mix of the specification). */
	mix: function (c: Color, p: number, d: Color): Color {
		if (p === 100) {
			return c;
		}
		if (p === 0) {
			return d;
		}
		if (c.model === "gray") {
			c = Colors.convert(c, d.model);
		} else {
			d = Colors.convert(d, c.model);
		}
		var a = (p / 100) * (1 - c.q);
		var b = (1 - p / 100) * (1 - d.q);
		var q = (p / 100) * c.q + (1 - p / 100) * d.q;
		var comps: number[];
		if (a + b === 0) {
			comps = c.c.slice();
		} else {
			comps = c.c.map(function (x, i) {
				return (a * x + b * d.c[i]) / (a + b);
			});
		}
		return {kind: "color", model: c.model, c: comps, q: q};
	},

	/** The complement of the color; the reference color is taken as black (the result has q = 0). */
	complement: function (color: Color): Color {
		var c = color;
		if (c.q > 0) {
			var black = Colors.convert(Colors.gray(0), c.model).c;
			c = {
				kind: "color",
				model: c.model,
				c: c.c.map(function (x, i) {
					return (1 - c.q) * x + c.q * black[i];
				}),
				q: 0
			};
		}
		switch (c.model) {
			case "rgb":
				return {
					kind: "color",
					model: "rgb",
					c: c.c.map(function (x) {
						return 1 - x;
					}),
					q: 0
				};
			case "gray":
				return {kind: "color", model: "gray", c: [1 - c.c[0]], q: 0};
			case "cmyk":
				var rgb = Colors.convert(c, "rgb").c;
				return Colors.convert(
					{
						kind: "color",
						model: "rgb",
						c: rgb.map(function (x) {
							return 1 - x;
						}),
						q: 0
					},
					"cmyk"
				);
		}
	},

	/** The RGB components (0 to 1) of the color, without its q. */
	toRGB: function (color: Color, cmyk: CmykConversion): [number, number, number] {
		var c = color.c;
		var rgb: readonly number[];
		switch (color.model) {
			case "gray":
				rgb = [c[0], c[0], c[0]];
				break;
			case "rgb":
				rgb = c;
				break;
			case "cmyk":
				if (cmyk === "product") {
					rgb = [(1 - c[0]) * (1 - c[3]), (1 - c[1]) * (1 - c[3]), (1 - c[2]) * (1 - c[3])];
				} else {
					rgb = Colors.convert(color, "rgb").c;
				}
				break;
		}
		var clamp = function (x: number): number {
			return Math.min(1, Math.max(0, x));
		};
		return [clamp(rgb[0]), clamp(rgb[1]), clamp(rgb[2])];
	},

	/** #rrggbb of the RGB components. */
	hex: function (rgb: [number, number, number]): string {
		return (
			"#" +
			rgb
				.map(function (x) {
					var s = Math.round(x * 255).toString(16);
					return s.length < 2 ? "0" + s : s;
				})
				.join("")
		);
	},

	/**
	 * ColorCSS(C, m) of section 16 of the AST document: the value of the color for SVG and CSS, with its reference color
	 * as currentColor: #rrggbb, currentColor, or color-mix() (mix is then true; such a value is written in the style,
	 * not as an attribute).
	 */
	css: function (color: Color, cmyk: CmykConversion): {value: string; mix: boolean} {
		if (color.q <= 0) {
			return {value: Colors.hex(Colors.toRGB(color, cmyk)), mix: false};
		}
		if (color.q >= 1) {
			return {value: "currentColor", mix: false};
		}
		var percent = TikzUtil.fixed(100 * color.q);
		return {
			value: "color-mix(in srgb, currentColor " + percent + "%, " + Colors.hex(Colors.toRGB(color, cmyk)) + ")",
			mix: true
		};
	}
};
