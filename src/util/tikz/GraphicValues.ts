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

import {NameTable} from "../../core/tikz/NameTable.js";
import {error} from "../../core/tikz/TikzError.js";
import {TikzUtil} from "./TikzUtil.js";

export const lineCaps = ["round", "rect", "butt"] as const;
export const lineJoins = ["round", "bevel", "miter"] as const;
export const fillRules = {evenOdd: "evenodd", nonzero: "nonzero"} as const;
export const shadingKinds = ["horizontal", "vertical", "radial"] as const;

/** The blend modes of PDF, by their names in TikZ (pgfsys-common-pdf.def 97-112). */
const BLEND_MODES = new NameTable(
	"blend mode",
	new Map(
		[
			"normal",
			"multiply",
			"screen",
			"overlay",
			"darken",
			"lighten",
			"color dodge",
			"color burn",
			"hard light",
			"soft light",
			"difference",
			"exclusion",
			"saturation",
			"color",
			"hue",
			"luminosity"
		].map(function (n): [string, string] {
			return [n, n];
		})
	)
);

/**
 * BlendMode(name): the name, if it is a blend mode; another is UnknownName (\pgfsys@blend@mode stops with an error for
 * another name).
 */
export function blendMode(name: string): string {
	return BLEND_MODES.get(name);
}

/** The miter limit, which may not be below 1 as a dimension (\ifdim#1pt<1pt, pgfcoregraphicstate.code.tex 80). */
export function miterLimit(value: number): number {
	if (TikzUtil.compareDimensions(value, 1) < 0) throw error("miter limit cannot be less than 1");
	return value;
}
