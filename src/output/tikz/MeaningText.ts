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

import {lexTeX} from "../../input/tikz/TexInput.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import type {ExpansionText, UserText} from "../../util/tikz/TikzUtil.js";

type MeaningValue = AST.Text<UserText> | {readonly text: ExpansionText; readonly span?: never};

// (the opener of the class below, which alone reads its private field: openMeaningText calls it)
let open: (m: MeaningText) => MeaningValue;

/**
 * The text of a meaning (its emit and its body: Meaning of Env.ts), as the meaning gives it: a frozen value whose text
 * is a private field (TypeScript refuses it where a string is taken, and a program that has it sees nothing: its JSON
 * is {}). makeMeaningText makes it (the maker of the meanings, Macros.ts, only), and openMeaningText gives its text to
 * the procedures of rule 5 of .claude/rules/macro-design.md that open it, which put it where the table of rule 5 says.
 * The module exports its type only. Only the files of those procedures import this module for its value
 * (.dependency-cruiser.cjs, meaning-text-read-by-rule-5); any file may name its type. test/tikz-procedures.mjs checks
 * where they are called and where the opened text goes.
 */
class MeaningText {
	readonly #value: MeaningValue;

	constructor(value: MeaningValue) {
		this.#value = value.span === undefined ? {text: value.text} : new AST.Text<UserText>(value.span);
		Object.freeze(this);
	}

	/** Locate the tokens already opened by ExpandStatement. Generated tokens have the location of the call. */
	asCode(text: UserText, call: AST.SourceSpan): AST.Text<UserText> {
		const span = this.#value.span;
		return new AST.Text<UserText>(span !== undefined && text === span.text ? span : call.withText(text));
	}

	static {
		// (a value that makeMeaningText did not make has no private field: reading it is a TypeError of JavaScript)
		open = function (m: MeaningText): MeaningValue {
			return m.#value;
		};
	}
}

export type {MeaningText};

/** The text t that a meaning gives, as its MeaningText: the maker of the meanings (Macros.ts) only. */
export function makeMeaningText(t: MeaningValue): MeaningText {
	return new MeaningText(t);
}

/** The text of the meaning m, for the procedures of rule 5 that open it only; a value that makeMeaningText did not make has none (a TypeError). */
export function openMeaningText(m: MeaningText): ExpansionText;
export function openMeaningText(m: MeaningText, form: "range"): AST.SourceSpan;
export function openMeaningText(m: MeaningText, form?: "range"): ExpansionText | AST.SourceSpan {
	const value = open(m);
	return form === "range" ? (value.span ?? lexTeX(value.text).span()) : value.text;
}
