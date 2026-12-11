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

import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {Parsers, SourceText, StringReader} from "../../fp/Parsers.js";
import type {FailurePlace, ParseContext, Parser, SourceSpan} from "../../fp/Parsers.js";
import type {Constant} from "../../util/tikz/TikzUtil.js";

/** A token of a TeX input (Scan): its kind, its range, the name of a control sequence, and the groups and maths around it. */
export interface TexToken {
	readonly kind: "cs" | "comment" | "verb" | "char";
	readonly start: number;
	readonly end: number;
	readonly nameEnd: number;
	readonly name: string;
	readonly groups: number;
	readonly maths: number;
}

/**
 * Scan(s, i, visit) (section 19): the tokens of the TeX input s from i, as TeX reads them: a control word with the
 * spaces after it (as MathJax's GetCS takes them), a control symbol, a comment to the end of its line, a \verb or
 * \verb* with its delimited text, a character. Each is given to visit with the depth of the groups ({…}) and of the
 * maths ($…$, $$…$$, \(…\), \[…\]) around its start; visit stops the scan by returning true. The place where it
 * stopped, else the end of s. Used by the TeX input reader and by the node text reader to find the ends of math,
 * color scopes and declarations, and the start of a command.
 */
/** @spec Scan */
export function scan(s: string, i: number, visit: (t: TexToken) => boolean): number {
	var groups = 0,
		maths = 0,
		k = i;
	while (k < s.length) {
		var ch = s.charAt(k),
			end = k + 1,
			kind: TexToken["kind"] = "char",
			name = ch;
		if (ch === "\\") {
			var verb = TikzConstants.verbRegex.exec(s.slice(k));
			var cs = /^\\([A-Za-z]+ ?|[\s\S]?)/.exec(s.slice(k)) as RegExpExecArray;
			kind = verb !== null ? "verb" : "cs";
			end = k + (verb !== null ? verb[0] : cs[0]).length;
			name = verb !== null ? "verb" : cs[1].trim();
		} else if (ch === "%") {
			var line = s.indexOf("\n", k);
			kind = "comment";
			end = line < 0 ? s.length : line + 1;
		}
		var nameEnd = kind === "cs" && /^[A-Za-z]+$/.test(name) ? k + 1 + name.length : end;
		var token = {kind: kind, start: k, end: end, nameEnd, name: name, groups: groups, maths: maths};
		if (visit(token)) {
			return k;
		}
		if (kind === "char" && ch === "{") {
			groups++;
		} else if (kind === "char" && ch === "}") {
			groups--;
		} else if (kind === "char" && ch === "$") {
			// ($$ is one token of a display, which opens or closes as $ does)
			end = s.charAt(k + 1) === "$" ? k + 2 : end;
			maths += maths > 0 ? -1 : 1;
		} else if (kind === "cs" && (name === "(" || name === "[")) {
			maths++;
		} else if (kind === "cs" && (name === ")" || name === "]")) {
			maths = Math.max(0, maths - 1);
		}
		k = end;
	}
	return s.length;
}

/**
 * TokensEnd(s, i, n) (section 19): the end, in the written input, of the tokens of the range of grammar input that a
 * rule read (a declaration; the range is s from i for n characters), as TeX and MathJax read them: the end of its last
 * token (Scan: a control word at its end takes the spaces after it).
 */
/** @spec TokensEnd */
export function tokensEnd(range: SourceSpan): number {
	/** @branch TokensEnd[run] */
	return range.input.tokenEnd(range.end);
}

interface CommentGap {
	start: number;
	end: number;
	afterWord: boolean;
}

interface LexicalGap {
	readonly start: number;
	readonly end: number;
	readonly offset: number;
	readonly separator: number;
}

/**
 * The lexical input to the grammar (section 16). Scan keeps control symbols and verbatim text intact. A space
 * encodes the end of a control word if a comment would otherwise join it to a letter or make it swallow the
 * first written space of the next line. That separator consumes no original input.
 */
export function lexTeX<S extends string>(s: S): TeXInput {
	const comments: CommentGap[] = [];
	const controls = new Map<number, TexToken>();
	let wordEnd = -1;
	scan(s, 0, (token) => {
		if (token.kind === "comment") {
			const last = comments.at(-1);
			if (last?.end === token.start) {
				last.end = token.end;
			} else {
				comments.push({start: token.start, end: token.end, afterWord: wordEnd === token.start});
			}
		} else {
			if (token.kind === "cs") {
				controls.set(token.nameEnd - 1, token);
			}
			wordEnd = token.kind === "cs" && token.nameEnd === token.end && /^[A-Za-z]+$/.test(token.name) ? token.end : -1;
		}
		return false;
	});
	const gaps: LexicalGap[] = [];
	const parts: string[] = [];
	let from = 0;
	let offset = 0;
	for (const {start, end, afterWord} of comments) {
		parts.push(s.slice(from, start));
		offset += start - from;
		const separator = afterWord && /^[A-Za-z ]/.test(s.charAt(end)) ? " " : "";
		gaps.push({start, end, offset, separator: separator.length});
		parts.push(separator);
		offset += separator.length;
		from = end;
	}
	parts.push(s.slice(from));
	return new TeXInput(s, parts.join(""), gaps, controls);
}

/**
 * The input of a constant text (⟪c⟫ of the specification: TikZ code that TikZJax writes, a string literal): the one
 * place where a constant becomes input to a reader. A text of the input comes as its SourceSpan instead.
 */
export function constantSpan<S extends string>(s: Constant<S>): SourceSpan {
	return lexTeX(s).span();
}

/** The grammar input and the two edges of each cursor in the original text, across an omitted comment. */
export class TeXInput extends SourceText {
	readonly #gaps: readonly LexicalGap[];
	readonly #controls: Map<number, TexToken>;

	constructor(source: string, text: string, gaps: readonly LexicalGap[], controls: Map<number, TexToken>) {
		super(text, source);
		this.#gaps = gaps;
		this.#controls = controls;
	}

	/** The original position of the next character. */
	override start(offset: number): number {
		return this.position(offset, "start");
	}

	/** The original position after the last consumed character. */
	override end(offset: number): number {
		return this.position(offset, "end");
	}

	/** The control sequence whose name ends at the given original character, if any. */
	controlAt(offset: number): TexToken | undefined {
		return this.#controls.get(offset);
	}

	controlSequences(): IterableIterator<TexToken> {
		return this.#controls.values();
	}

	/** A consumed original boundary, measured in the grammar input. */
	override tokenEnd(offset: number): number {
		const end = this.end(offset);
		return this.controlAt(end - 1)?.end ?? end;
	}

	override offset(end: number): number {
		let removed = 0;
		for (const gap of this.#gaps) {
			if (end <= gap.start) break;
			if (end < gap.end) return gap.offset;
			removed += gap.end - gap.start - gap.separator;
		}
		return end - removed;
	}

	read<T>(rule: Parser<T>, offset = 0, whole = false): TeXReading<T> {
		return readSource(rule, this.span(offset), {whole});
	}

	private position(offset: number, edge: "start" | "end"): number {
		let removed = 0;
		for (const gap of this.#gaps) {
			if (offset < gap.offset) {
				break;
			}
			if (offset <= gap.offset + gap.separator) {
				return edge === "start" ? gap.end : gap.start;
			}
			removed += gap.end - gap.start - gap.separator;
		}
		return offset + removed;
	}
}

export type TeXFailure = FailurePlace & {kind: "stop"; message: string};

export type TeXReading<T> = {kind: "read"; value: T; span: SourceSpan} | TeXFailure;

/** A subrule reads in place in the source. An external reader can supply the bounds of its own input. */
export function readSource<T>(
	rule: Parser<T>,
	span: SourceSpan,
	{
		whole = false,
		reread = false,
		diagnosticInput
	}: {whole?: boolean; reread?: boolean; diagnosticInput?: SourceSpan} = {}
): TeXReading<T> {
	const context: ParseContext = {whiteSpaceRegex: TikzConstants.whiteSpaceRegex, reread, reading: span};
	const reader = new StringReader(span.input, span.start, context, span.end);
	const result = whole ? Parsers.parseAll(rule, reader) : Parsers.parse(rule, reader);
	if (result.isSuccess()) {
		return {
			kind: "read",
			value: result.result,
			span: span.input.span(span.start, result.next.offset)
		};
	}
	const failure = result.next.context.lastNoSuccess ?? result;
	return {
		kind: "stop",
		message: failure.isNoSuccess() ? failure.msg : "",
		span: failure.next.span(),
		// (the line shown: of a written input, its whole line around the place; of a text that TikZJax made from one
		// (SourceSpan.withText), only the part that was read, as the rest of it is no text that the user wrote:
		// section 20, SyntaxError)
		range: diagnosticInput ?? (span.input.location === undefined ? span.input.span() : span),
		unended: context.unended?.has(failure.next.offset) === true
	};
}
