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
 *  Changes: ported from TeX to TypeScript for MathJax; the mode of a path that the keys set (\tikz@addmode: the ways
 *    of using the path and the codes that work on it), written over the state of the evaluation.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The mode of the path that the keys set (section 22): the ways of using it (draw, fill, …: AddMode, RemoveMode,
// SetMode) and the codes that work on it (AddModeCode), which the next use of a path reads (Finish). Every key that
// sets the mode does it here.

import type {ModeCode} from "./Env.js";
import type {DrawingContext} from "./DrawingContext.js";
import {Read} from "./Read.js";

export const Modes = {
	/**
	 * AddModeCode(m): a code of the mode of the path that works on the path, run in order when the path is used
	 * (\tikz@addmode, tikz.code.tex 51-52; the ways of using the path, which are flags, are AddMode).
	 */
	addModeCode: function (context: DrawingContext, m: ModeCode): void {
		context.env.modeCodes = context.env.modeCodes.concat([m]);
	},

	/**
	 * AddMode(m): adds the way of using the path (draw, fill, …) to the modes of Λ (\tikz@addmode), which the next use
	 * of a path reads (Finish). Outside of the paths it has no effect: a path starts with no mode.
	 */
	/** @spec AddMode */
	addMode: function (context: DrawingContext, mode: string): void {
		/** @branch AddMode[run] */
		Modes.setMode(context, mode, true);
	},

	/** RemoveMode(m): the same, for removing it (the mode turns it off: Λ.modesOff). */
	/** @spec RemoveMode */
	removeMode: function (context: DrawingContext, mode: string): void {
		/** @branch RemoveMode[run] */
		Modes.setMode(context, mode, false);
	},

	/**
	 * ModeOfValue(m, v, keep): a key of a way of using the path with a value (draw, fill, double, the fadings, pattern):
	 * the kind of the value is told where the key is used, and keep keeps the value as it is for its use. It gives the
	 * kind.
	 */
	/** @spec ModeOfValue */
	modeOfValue: function (
		context: DrawingContext,
		mode: string,
		v: Parameters<typeof Read.valueKind>[1],
		keep: () => void
	): ReturnType<typeof Read.valueKind> {
		/** @branch ModeOfValue[run] */
		var kind = Read.valueKind(context, v);
		if (kind === "none") {
			/** @branch ModeOfValue[if k = none] */
			Modes.removeMode(context, mode);
		} else {
			/** @branch ModeOfValue[else of if k = none] */
			if (kind === "value") {
				/** @branch ModeOfValue[if k = value] */
				keep();
			}
			Modes.addMode(context, mode);
		}
		return kind;
	},

	/** SetMode(m, on): the flag m of the mode of Λ turned on (in Λ.modes) or off (in Λ.modesOff). */
	/** @spec SetMode */
	setMode: function (context: DrawingContext, mode: string, on: boolean): void {
		/** @branch SetMode[run] */
		var env = context.env,
			modes = new Set(env.modes),
			off = new Set(env.modesOff);
		if (on) {
			/** @branch SetMode[if on] */
			modes.add(mode);
			off.delete(mode);
		} else {
			/** @branch SetMode[else of if on] */
			modes.delete(mode);
			off.add(mode);
		}
		env.modes = modes;
		env.modesOff = off;
	}
};
