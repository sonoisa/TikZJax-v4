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

// The names of the page (section 20, SharedMeaning; section 21, CommitDefinition; section 39, policy-page-macros and
// policy-page-colors): MathJax decides which definition of a name of the page is in effect, as it keeps them in the
// tables of the user's macros of its TeX input jax (a group {…} keeps them, \begingroup takes them back, documents that
// share an input jax share them). TikZJax attaches the meaning of the picture to each definition of MathJax that it
// accepted, by the object of the definition (never by the name), and reads a name of the page by the definition that
// MathJax has now. A colour of the page that TikZJax defined is kept with the value that it gave MathJax, and is in
// effect while MathJax has that value.

import type ParseOptions from "@mathjax/src/js/input/tex/ParseOptions.js";
import {HandlerType} from "@mathjax/src/js/input/tex/HandlerTypes.js";
import type {Macro} from "@mathjax/src/js/input/tex/Token.js";
import type {TokenMap} from "@mathjax/src/js/input/tex/TokenMap.js";
import type {Meaning, SharedNames} from "./Env.js";
import {applicableMacroMap} from "./MathJaxMacroMap.js";
import type {Color} from "../../util/tikz/Colors.js";

// (the name of the tables of the user's macros of MathJax: NewcommandTables.NEW_COMMAND of the newcommand package,
// NewcommandUtil.ts, which is a part of MathJax that the component does not import, so as not to copy it)
const USER_MACROS = "new-Command";
// (the meanings of the picture of the definitions of MathJax that TikZJax accepted: each definition object belongs to
// the tables of one TeX input jax, so this one table is one for each input jax)
const meanings = new WeakMap<Macro, Meaning>();
// (the colours of the page that TikZJax defined, by the parse options of the input jax: the colour of TikZ and the value
// given to MathJax)
const colors = new WeakMap<ParseOptions, Map<string, {readonly color: Color; readonly given: string}>>();

/**
 * The names of the page of a TeX input jax (its parse options o), as a picture reads them: the meaning attached to the
 * definition of a name that MathJax has now, and the colour of the page of a name.
 */
export class PageNames implements SharedNames {
	constructor(private readonly options: ParseOptions) {}

	/**
	 * The definition of the name n (a control sequence) that the user has made in MathJax and that MathJax has now: that
	 * of the first table of its macros that has it (the public applicable and lookup of the handler of the macros), when
	 * it is a table of the user's macros (new-Command, where \def, \let, \newcommand and the like put them; begingroup
	 * puts one more of the same name in each \begingroup), or undefined.
	 */
	definition(n: string): Macro | undefined {
		var token = n.slice(1);
		return applicableMacroMap(this.options, token)?.name === USER_MACROS
			? (this.options.handlers.get(HandlerType.MACRO).lookup<Macro>(token) ?? undefined)
			: undefined;
	}

	/**
	 * The group of \begingroup that MathJax has now (Page: the local state of the page is set in it): the table of the
	 * user's macros that the handler of the macros has now (its public retrieve), which the begingroup package makes for
	 * each \begingroup and takes back at \endgroup; without that package, the one table of the TeX input jax; null
	 * without the package newcommand, which makes the table (retrieve gives null for a name that no table has).
	 */
	group(): TokenMap | null {
		return this.options.handlers.get(HandlerType.MACRO).retrieve(USER_MACROS);
	}

	/** SharedMeaning(n): the meaning attached to the definition of the name n that MathJax has now, or undefined. */
	/** @spec SharedMeaning */
	meaning(n: string): Meaning | undefined {
		/** @branch SharedMeaning[run] */
		var d = this.definition(n);
		return d === undefined ? undefined : meanings.get(d);
	}

	/** Whether a meaning of the picture is attached to the definition d (a definition of the page that TikZJax accepted). */
	attached(d: Macro | undefined): boolean {
		return d !== undefined && meanings.has(d);
	}

	/** The meaning m is that of the definition of the name n that MathJax has now (a definition that it has just accepted). */
	attach(n: string, m: Meaning): void {
		var d = this.definition(n);
		if (d !== undefined) {
			meanings.set(d, m);
		}
	}

	/**
	 * The colour of the page of the name n: the colour that TikZJax defined for it, while MathJax has the value that it
	 * was given (mathjax: the value of the name that MathJax has now); undefined otherwise.
	 */
	color(n: string, mathjax: string): Color | undefined {
		var c = colors.get(this.options)?.get(n);
		return c !== undefined && c.given === mathjax ? c.color : undefined;
	}

	/** The colour c of the name n is a colour of the page, given to MathJax with the value given. */
	attachColor(n: string, c: Color, given: string): void {
		var table = colors.get(this.options);
		if (table === undefined) {
			table = new Map();
			colors.set(this.options, table);
		}
		table.set(n, {color: c, given: given});
	}
}
