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

// The table of the macros of MathJax that has a name (section 19, ApplicableMacroMap): the one place that asks the
// handler of the macros of a configuration for it. Each place that uses the table asks its own question of it.

import type ParseOptions from "@mathjax/src/js/input/tex/ParseOptions.js";
import type {ParserConfiguration} from "@mathjax/src/js/input/tex/Configuration.js";
import {HandlerType} from "@mathjax/src/js/input/tex/HandlerTypes.js";
import type {TokenMap} from "@mathjax/src/js/input/tex/TokenMap.js";

/**
 * ApplicableMacroMap(o, cs) (section 19): the first table of the macros of the configuration o (the parse options of a
 * math, or the configuration of a text mode) that has the name cs (without its backslash), by the public applicable
 * of the handler of the macros of MathJax, or null when no table has it. Each place asks its own question of the table
 * (PictureMacros: whether MathJax knows the name; TextPageVariable: whether the table is that of PageVariable;
 * PageNames.definition: whether it is a table of the user's macros; HasTextCommand: whether the text mode has the name).
 */
/** @spec ApplicableMacroMap */
export function applicableMacroMap(o: ParseOptions | ParserConfiguration, cs: string): TokenMap | null {
	return o.handlers.get(HandlerType.MACRO)?.applicable(cs) ?? null;
}
