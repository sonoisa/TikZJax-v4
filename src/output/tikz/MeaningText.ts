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

import {unknownKind} from "../../core/tikz/TikzError.js";
import {lexTeX} from "../../input/tikz/TexInput.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import type {ExpansionText, MadeText, UserText} from "../../util/tikz/TikzUtil.js";

/**
 * The text of a meaning with its source: a text of the user (the body of a definition, a written value or target, a
 * value that a key holds, and the result of an expansion), with its range in the input where it has one, or the text of
 * a value that TikZJax computed (writeMade).
 */
export type MeaningSource =
	| {readonly kind: "written"; readonly text: UserText; readonly span?: AST.SourceSpan}
	| {readonly kind: "value"; readonly text: MadeText; readonly span?: never};

// (the opener of the class below, which alone reads its private field: openMeaningText, meaningLatex and meaningLength
// call it)
let open: (m: MeaningText) => MeaningSource;

/**
 * The text of a meaning (its emit and its body: Meaning of Env.ts), as the meaning gives it: a frozen value whose text
 * is a private field (TypeScript refuses it where a string is taken, and a program that has it sees nothing: its JSON
 * is {}). makeMeaningText makes it (the maker of the meanings, Macros.ts, only), and openMeaningText gives its text to
 * the procedures of rule 5 of .claude/rules/macro-design.md that open it, which put it where the table of rule 5 says.
 * meaningLatex tells its source, and meaningLength the length of its text, not its text. The module exports the type of the class only. Only the files of those
 * procedures import this module for its value (.dependency-cruiser.cjs, meaning-text-read-by-rule-5); any file may name
 * its type. test/tikz-procedures.mjs checks where they are called and where the opened text goes.
 */
class MeaningText {
	readonly #source: MeaningSource;

	constructor(source: MeaningSource) {
		this.#source = {...source};
		Object.freeze(this);
	}

	/**
	 * Locate the tokens already opened by ExpandStatement. Generated tokens have the location of the call, and the origin
	 * that MeaningLatex tells: those of the text of a value are of a computed value (SourceOrigin), which keeps the data-
	 * latex off their elements where they are typeset (FinishText); a text whose arguments alone were replaced is the
	 * user's.
	 */
	asCode(text: UserText, call: AST.SourceSpan): AST.Text<UserText> {
		const span = this.#source.span;
		return new AST.Text<UserText>(
			span !== undefined && text === span.text
				? span
				: call.withText(text, call, meaningLatex(this) === "none" ? "value" : call.input.origin)
		);
	}

	static {
		// (a value that makeMeaningText did not make has no private field: reading it is a TypeError of JavaScript)
		open = function (m: MeaningText): MeaningSource {
			return m.#source;
		};
	}
}

export type {MeaningText};

/** The text that a meaning gives, with its source s, as its MeaningText: the maker of the meanings (Macros.ts) only. */
export function makeMeaningText(s: MeaningSource): MeaningText {
	return new MeaningText(s);
}

/**
 * MeaningLatex(m) (section 20): whether the elements that MathJax makes of the text m of a meaning have a data-latex of
 * their own (a text of the user) or none (the text of a value, which is no code of the user: section 39,
 * policy-data-latex).
 */
/** @spec MeaningLatex */
export function meaningLatex(m: MeaningText): "own" | "none" {
	/** @branch MeaningLatex[run] */
	const s = open(m);
	switch (s.kind) {
		case "written":
			/** @branch MeaningLatex[case m の出どころ: 利用者の文字] */
			return "own";
		case "value":
			/** @branch MeaningLatex[case m の出どころ: 求めた値の文字] */
			return "none";
		default:
			throw unknownKind(s);
	}
}

/**
 * The length of the text of the meaning m (UTF-16 code units), without giving its text: what Charge counts for the
 * expansion of m in the procedures of rule 5 that count one by its meaning (ReadWholeMacro, PictureMacros).
 */
export function meaningLength(m: MeaningText): number {
	return open(m).text.length;
}

/** The text of the meaning m, for the procedures of rule 5 that open it only; a value that makeMeaningText did not make has none (a TypeError). */
export function openMeaningText(m: MeaningText): ExpansionText;
export function openMeaningText(m: MeaningText, form: "range"): AST.SourceSpan;
export function openMeaningText(m: MeaningText, form?: "range"): ExpansionText | AST.SourceSpan {
	const value = open(m);
	return form === "range" ? (value.span ?? lexTeX(value.text).span()) : value.text;
}
