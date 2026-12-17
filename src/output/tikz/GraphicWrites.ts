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
 * The fields of the graphic state that are written together (section 21 of the language specification): the color
 * that sets the current color, the stroke and the fill at once (ColorFields), and the fields that a picture writes at
 * its start (PICTURE_WRITES). The first state of Λ, StartPicture, ResetDrawAttrs and the drawing state at the start of
 * a picture (START_STATE of Graphics.ts) take their values from PICTURE_WRITES, the one place where they are listed.
 */

import {Colors} from "../../util/tikz/Colors.js";
import type {Color} from "../../util/tikz/Colors.js";

/** ColorFields(x): the current color, the stroke and the fill, all x (\pgfsetcolor). */
/** @spec ColorFields */
export function colorFields(x: Color): {readonly cur: Color; readonly stroke: Color; readonly fillc: Color} {
	/** @branch ColorFields[run] */
	return {cur: x, stroke: x, fillc: x};
}

/**
 * PICTURE_WRITES: the fields of the graphic state that a picture writes at its start, the reference color (section
 * 26, sem-color) and 0.4pt (\pgfsetcolor{.} and \pgfsetlinewidth{0.4pt}, pgfcorescopes.code.tex 234-235).
 * StartPicture writes them, and the content of a layer has them written (ResetDrawAttrs).
 */
export const PICTURE_WRITES: {
	readonly cur: Color;
	readonly stroke: Color;
	readonly fillc: Color;
	readonly lwState: number;
} = {...colorFields(Colors.base), lwState: 0.4};
