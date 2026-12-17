/*************************************************************
 *
 *  Copyright (c) 2011-2021 Isao Sonobe <sonoisa@gmail.com>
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

import {List} from "./List.js";
import {Option} from "./Option.js";
import {Pair} from "./Pair.js";
import {Matcher, MatchError} from "./Match.js";
import {Work} from "./Work.js";

/** A parser given lazily: a function that returns the parser. */
export type Lazy<T> = () => Parser<T>;

/** What Parsers.lazyParser accepts: a string, a RegExp, a parser or a function that returns a parser. */
export type LazyLike = string | RegExp | Parser<any> | (() => Parser<any>);

/** The result type of the parser that Parsers.lazyParser makes from L. */
export type ResultOf<L> = L extends string
	? string
	: L extends RegExp
		? string
		: L extends Parser<infer R>
			? R
			: L extends () => Parser<infer R>
				? R
				: never;

/** The result type of Parsers.seq: the results paired from the left, ((a ~ b) ~ c). */
export type SeqResult<Acc, Rest extends unknown[]> = Rest extends [infer H, ...infer T]
	? SeqResult<Pair<Acc, ResultOf<H>>, T>
	: Acc;

/** The state shared by all readers of one parse. */
/**
 * The state shared by a parse: the failure that read the farthest, and the white space skipped before
 * a literal or a regex. A grammar adds its own fields by declaration merging.
 */
export interface ParseContext {
	lastNoSuccess?: NoSuccess;
	whiteSpaceRegex: RegExp;
}

/************ OffsetPosition **************/
class OffsetPosition {
	source: string;
	offset: number;
	_index: number[] | null;
	_line: number | null;

	constructor(source: string, offset?: number) {
		// assert(source.length >= offset)
		this.source = source;
		if (offset === undefined) {
			this.offset = 0;
		} else {
			this.offset = offset;
		}
		this._index = null;
		this._line = null;
	}

	index(): number[] {
		if (this._index !== null) {
			return this._index;
		}
		this._index = [];
		this._index.push(0);
		var i = 0;
		while (i < this.source.length) {
			if (this.source.charAt(i) === "\n") {
				this._index.push(i + 1);
			}
			i += 1;
		}
		this._index.push(this.source.length);
		return this._index;
	}

	line(): number {
		var lo, hi, mid;
		if (this._line !== null) {
			return this._line;
		}
		lo = 0;
		hi = this.index().length - 1;
		while (lo + 1 < hi) {
			mid = (hi + lo) >> 1;
			if (this.offset < this.index()[mid]) {
				hi = mid;
			} else {
				lo = mid;
			}
		}
		this._line = lo + 1;
		return this._line;
	}

	column(): number {
		return this.offset - this.index()[this.line() - 1] + 1;
	}

	lineContents(): string {
		var i, l;
		i = this.index();
		l = this.line();
		return this.source.substring(i[l - 1], i[l]);
	}

	toString(): string {
		return this.line().toString() + "." + this.column();
	}

	longString(): string {
		var desc, i;
		desc = this.lineContents() + "\n";
		i = 0;
		while (i < this.column()) {
			if (this.lineContents().charAt(i) === "\t") {
				desc += "\t";
			} else {
				desc += " ";
			}
			i += 1;
		}
		desc += "^";
		return desc;
	}

	isLessThan(that: OffsetPosition): boolean {
		return this.offset < that.offset;
	}
}

/************ StringReader **************/
/**
 * The origin of a text that a rule reads (section 20): a text that the user wrote (with its macros replaced by their
 * bodies and their arguments), or the text of a value that TikZJax computed, whose elements have no data-latex (section
 * 39, policy-data-latex).
 */
export type SourceOrigin = "written" | "value";

/**
 * The text a rule reads and its correspondence to the text from which it came, and its origin: by default that of the
 * text where it is (location), which a text made from it keeps.
 */
export class SourceText<T extends string = string> {
	constructor(
		readonly text: T,
		readonly source = text,
		readonly location?: SourceSpan,
		readonly origin: SourceOrigin = location?.input.origin ?? "written"
	) {}

	start(offset: number): number {
		return offset;
	}

	end(offset: number): number {
		return offset;
	}

	tokenEnd(offset: number): number {
		return this.end(offset);
	}

	offset(original: number): number {
		return original;
	}

	span(start = 0, end = this.text.length): SourceSpan {
		return new SourceSpan(this, start, end);
	}
}

/**
 * The range of the text t without the white space at its ends (Trim of the specification), as TeX takes off the spaces
 * around an argument: a control space (\ , a backslash that is not escaped, then a white space) is a command, not a
 * space, and stays with its one white space (TeX skips the spaces after it).
 */
export function trimmedRange(t: string): [number, number] {
	const start = t.length - t.trimStart().length;
	let end = start + t.trim().length;
	if (end < t.length && end > start) {
		const slashes = /\\*$/.exec(t.slice(start, end))![0].length;
		end += slashes % 2;
	}
	return [start, end];
}

/** The text t without the white space at its ends (Trim of the specification), as a string: trimmedRange. */
export function trimmed(t: string): string {
	const [start, end] = trimmedRange(t);
	return t.slice(start, end);
}

/** A range of grammar input. Its two edges in the written input are independent across removed text. */
export class SourceSpan {
	constructor(
		readonly input: SourceText,
		readonly start: number,
		readonly end: number
	) {}

	get text(): string {
		return this.input.text.slice(this.start, this.end);
	}

	get original() {
		const start = this.input.start(this.start);
		return {source: this.input.source, start, end: this.start === this.end ? start : this.input.end(this.end)};
	}

	/**
	 * Keep the range when a transformation left the text alone, or keep its location with the generated text; its origin
	 * is that of the location, unless given (the text of a computed value: MeaningText.asCode).
	 */
	withText<T extends string>(
		text: T,
		location: SourceSpan = this,
		origin: SourceOrigin = location.input.origin
	): SourceSpan {
		return text === this.text && origin === this.input.origin
			? this
			: new SourceText(text, text, location, origin).span();
	}

	/** A subrange of the text, measured from its start in grammar input. */
	part(start: number, end: number): SourceSpan {
		return this.input.span(this.start + start, this.start + end);
	}

	trim(): SourceSpan {
		const [start, end] = trimmedRange(this.text);
		return this.part(start, end);
	}

	/** Whether keeping this range and its enclosing sources fits the reading memo's length limit. */
	fitsMemo(maxLength: number): boolean {
		let length = 0;
		for (let range: SourceSpan | undefined = this; range !== undefined; range = range.input.location) {
			const {text, source} = range.input;
			length += text.length + (source === text ? 0 : source.length);
			if (length > maxLength) return false;
		}
		return true;
	}

	/**
	 * Compare provenance without serializing the page for each cached reading: the same ranges of the same texts, of the
	 * same origins (SourceOrigin).
	 */
	sameOrigin(other: SourceSpan): boolean {
		let a: SourceSpan | undefined = this;
		let b: SourceSpan | undefined = other;
		while (a && b) {
			if (a.start !== b.start || a.end !== b.end) return false;
			if (a.input === b.input) return true;
			if (a.input.source !== b.input.source || a.input.text !== b.input.text || a.input.origin !== b.input.origin)
				return false;
			a = a.input.location;
			b = b.input.location;
		}
		return a === b;
	}
}

/**
 * The kind of a syntax error that the grammar of TikZ marks where the parse stopped: a path that ended there without its
 * ';' (<unended-path>), a statement of \tikzmath whose text after its keyword w does not fit w, and a print of
 * \tikzmath whose text is not in braces (the statements of a keyword, section 23).
 */
export type SyntaxIssue =
	| {readonly kind: "unendedPath"}
	| {readonly kind: "mathKeyword"; readonly word: string}
	| {readonly kind: "printBraces"};

/**
 * Where a rule stopped and the source range in which to show that position; issue, the kind of the syntax error that
 * the parse marked there (SyntaxIssue), if any.
 */
export interface FailurePlace {
	readonly span: SourceSpan;
	readonly range: SourceSpan;
	readonly issue?: SyntaxIssue;
}

export class StringReader {
	declare static EofCh: string;

	source: string;
	offset: number;
	context: ParseContext;
	// the end of the text that is read: the source up to it (a part of the source, as a delimited argument of TeX, is
	// read in the source, whose lines the failures tell)
	end: number;
	readonly input: SourceText;

	constructor(source: string | SourceText, offset: number, context: ParseContext, end?: number) {
		this.input = typeof source === "string" ? new SourceText(source) : source;
		this.source = this.input.text;
		this.offset = offset;
		this.context = context;
		this.end = end === undefined ? this.source.length : end;
	}

	first(): string {
		if (this.offset < this.end) {
			return this.source.charAt(this.offset);
		} else {
			return StringReader.EofCh;
		}
	}

	rest(): StringReader {
		if (this.offset < this.end) {
			return new StringReader(this.input, this.offset + 1, this.context, this.end);
		} else {
			return this;
		}
	}

	pos(): OffsetPosition {
		return new OffsetPosition(this.source, this.offset);
	}

	span(end = this.end): SourceSpan {
		return this.input.span(this.offset, end);
	}

	atEnd(): boolean {
		return this.offset >= this.end;
	}

	/** The text from the position to the end. */
	text(): string {
		return this.source.substring(this.offset, this.end);
	}

	drop(n: number): StringReader {
		var r, count;
		r = this as StringReader;
		count = n;
		while (count > 0) {
			r = r.rest();
			count -= 1;
		}
		return r;
	}
}

StringReader.EofCh = "\x03";

/************ Parsers **************/
export class Parsers {
	declare static ParseResult: typeof ParseResult;
	declare static Success: typeof Success;
	declare static NoSuccess: typeof NoSuccess;
	declare static Failure: typeof Failure;
	declare static ParseError: typeof ParseError;
	declare static Parser: typeof Parser;
	declare static OnceParser: typeof OnceParser;

	static parse<T>(p: Parser<T>, input: StringReader): ParseResult<T> {
		return p.apply(input);
	}

	static parseAll<T>(p: Parser<T>, input: StringReader): ParseResult<T> {
		return p
			.andl(function () {
				return Parsers.eos();
			})
			.apply(input);
	}

	static _handleWhiteSpace(input: StringReader): number {
		var whiteSpaceRegex = input.context.whiteSpaceRegex;
		var offset = input.offset;
		var m = whiteSpaceRegex.exec(input.text());
		if (m !== null) {
			return offset + m[0].length;
		} else {
			return offset;
		}
	}

	/**
	 * The string str (after the white space); with notBefore, a character that matches it must not follow (a word that
	 * does not go on: \tikzset, not \tikzsetfoo), and a string that it follows fails where the string starts, as one
	 * that is not there.
	 */
	static literal(str: string, notBefore?: RegExp): Parser<string> {
		return new Parser(function (input) {
			var source, offset, start, i, j, found;
			source = input.source;
			offset = input.offset;
			start = Parsers._handleWhiteSpace(input);
			i = 0;
			j = start;
			while (i < str.length && j < input.end && str.charAt(i) === source.charAt(j)) {
				i += 1;
				j += 1;
			}
			if (i === str.length && (notBefore === undefined || j >= input.end || !notBefore.test(source.charAt(j)))) {
				return new Success(str, input.drop(j - offset));
			} else {
				// (what is found is told in the source, also where the text that is read ends)
				if (start === source.length) {
					found = "end of source";
				} else {
					found = "`" + source.charAt(start) + "'";
				}
				return new Failure("`" + str + "' expected but " + found + " found", input.drop(start - offset));
			}
		});
	}

	static regex(rx: RegExp /* must start with ^ */): Parser<string> {
		if (rx.toString().substring(0, 2) !== "/^") {
			throw "regex must start with `^' but " + rx;
		}
		return new Parser(function (input) {
			var source, offset, m, found;
			source = input.source;
			offset = input.offset;
			m = rx.exec(input.text());
			if (m !== null) {
				return new Success(m[0], input.drop(m[0].length));
			} else {
				if (offset === source.length) {
					found = "end of source";
				} else {
					found = "`" + source.charAt(offset) + "'";
				}
				return new Failure("string matching regex " + rx + " expected but " + found + " found", input);
			}
		});
	}

	static regexLiteral(rx: RegExp /* must start with ^ */): Parser<string> {
		if (rx.toString().substring(0, 2) !== "/^") {
			throw "regex must start with `^' but " + rx;
		}
		// (a literal that the regex reads from its start)
		return Parsers.scanLiteral(function (text) {
			var m = rx.exec(text);
			return m === null ? undefined : m[0].length;
		}, "string matching regex " + rx);
	}

	/**
	 * What the function read reads in the text from the position, without skipping the white space (the index after
	 * it, 0 when it reads nothing): a rule that always succeeds, tried once however much it reads.
	 */
	static scan(read: (text: string) => number): Parser<string> {
		return new Parser(function (input) {
			var text = input.text();
			var end = read(text);
			return new Success(text.substring(0, end), input.drop(end));
		});
	}

	/**
	 * What the function read reads in the text after the white space, from its start (the index after it; undefined:
	 * nothing), as a literal: the text read; what names it in the failure.
	 */
	static scanLiteral(read: (text: string) => number | undefined, what: string): Parser<string> {
		return new Parser(function (input) {
			var start = Parsers._handleWhiteSpace(input);
			var text = input.source.substring(start, input.end);
			var end = read(text);
			if (end !== undefined) {
				return new Success(text.substring(0, end), input.drop(start + end - input.offset));
			}
			return new Failure(
				what +
					" expected but " +
					(start === input.source.length ? "end of source" : "`" + input.source.charAt(start) + "'") +
					" found",
				input.drop(start - input.offset)
			);
		});
	}

	/**
	 * p on the text from the position to end(source, offset, limit) (the index after it, at most limit, the end of the
	 * text that is read; negative: no such end), which p reads to its end, as a delimited argument of TeX is read and
	 * then its text; what names the end in the failures. When p stops before the end, the failure is the last one, where
	 * p could not read on.
	 */
	static within<T>(
		end: (source: string, offset: number, limit: number) => number,
		what: string,
		p: Lazy<T>
	): Parser<T> {
		return new Parser(function (input) {
			var stop = end(input.source, input.offset, input.end);
			if (stop < 0) {
				return new Failure(what + " expected but end of source found", input);
			}
			var res = Parsers.readTo(input, input.input, input.offset, stop, what, p);
			return res.isSuccess()
				? new Success(res.result, new StringReader(input.input, stop, input.context, input.end))
				: res;
		});
	}

	/**
	 * p on the range of the input that a rule before it read (a delimited argument of TeX, cut where its braces are
	 * taken off: X within Arg(B) of the grammar), which p reads to its end as in within; the reading goes on where it
	 * is, after that rule.
	 */
	static inRange<T>(range: SourceSpan, what: string, p: Lazy<T>): Parser<T> {
		return new Parser(function (input) {
			var res = Parsers.readTo(input, range.input, range.start, range.end, what, p);
			return res.isSuccess() ? new Success(res.result, input) : res;
		});
	}

	/** p on the text from start to stop, which p reads to its end; the failure where p could not read on. */
	private static readTo<T>(
		input: StringReader,
		text: SourceText,
		start: number,
		stop: number,
		what: string,
		p: Lazy<T>
	): ParseResult<T> {
		var res = p().apply(new StringReader(text, start, input.context, stop));
		if (!res.isSuccess()) {
			return res;
		}
		var rest = Parsers._handleWhiteSpace(res.next);
		if (rest < stop) {
			var last = input.context.lastNoSuccess;
			return last !== undefined && !last.next.pos().isLessThan(res.next.pos())
				? last
				: new Failure(what + " expected but `" + text.text.charAt(rest) + "' found", res.next);
		}
		return res;
	}

	static eos(): Parser<string> {
		return new Parser(function (input) {
			var source, start;
			source = input.source;
			start = Parsers._handleWhiteSpace(input);
			if (input.end === start) {
				return new Success("", input);
			} else {
				return new Failure("end of source expected but `" + source.charAt(start) + "' found", input);
			}
		});
	}

	static commit<T>(/*lazy*/ p: Lazy<T>): Parser<T> {
		return new Parser(function (input) {
			var res = p().apply(input);
			return new Matcher<ParseResult<T>>()
				.Case(Success, function (x) {
					return res;
				})
				.Case(ParseError, function (x) {
					return res;
				})
				.Case(Failure, function (x) {
					return new ParseError(x[0], x[1]);
				})
				.match(res);
		});
	}

	//elem: function (kind, p)
	static elem(e: string): Parser<string> {
		return Parsers.accept(e).named('"' + e + '"');
	}

	static accept(e: string): Parser<string> {
		return Parsers.acceptIf(
			function (x) {
				return x === e;
			},
			function (x) {
				return "`" + e + "' expected but `" + x + "' found";
			}
		);
	}

	static acceptIf(p: (c: string) => boolean, err: (c: string) => string): Parser<string> {
		return new Parser(function (input) {
			if (p(input.first())) {
				return new Success(input.first(), input.rest());
			} else {
				return new Failure(err(input.first()), input);
			}
		});
	}

	//acceptMatch(expected, f)
	//acceptSeq(es)
	static failure(msg: string): Parser<never> {
		return new Parser(function (input) {
			return new Failure(msg, input);
		});
	}

	static err(msg: string): Parser<never> {
		return new Parser(function (input) {
			return new ParseError(msg, input);
		});
	}

	static success<T>(v: T): Parser<T> {
		return new Parser(function (input) {
			return new Success(v, input);
		});
	}

	static log<T>(/*lazy*/ p: Lazy<T>, name: string): Parser<T> {
		return new Parser(function (input) {
			console.log("trying " + name + " at " + input);
			var r = p().apply(input);
			console.log(name + " --> " + r);
			return r;
		});
	}

	static rep<T>(/*lazy*/ p: Lazy<T>): Parser<List<T>> {
		var s = Parsers.success(List.empty);
		return Parsers.rep1(p).or(function () {
			return s;
		});
	}

	static rep1<T>(/*lazy*/ p: Lazy<T>): Parser<List<T>> {
		return new Parser<List<T>>(function (input) {
			var elems: T[], i: StringReader, p0: Parser<T>, res: ParseResult<T>;
			elems = [];
			i = input;
			p0 = p();
			res = p0.apply(input);
			if (res.isNoSuccess()) {
				return res;
			}
			while (res.isSuccess()) {
				elems.push(res.result);
				i = res.next;
				res = p0.apply(i);
			}
			return new Success(List.fromArray(elems), i);
		});
	}

	//rep1: function (/*lazy*/ first, /*lazy*/ p)
	static repN<T>(num: number, /*lazy*/ p: Lazy<T>): Parser<List<T>> {
		if (num === 0) {
			return Parsers.success(List.empty);
		}
		return new Parser<List<T>>(function (input) {
			var elems: T[], i: StringReader, p0: Parser<T>, res: ParseResult<T>;
			elems = [];
			i = input;
			p0 = p();
			res = p0.apply(i);
			while (res.isSuccess()) {
				elems.push(res.result);
				i = res.next;
				if (num === elems.length) {
					return new Success(List.fromArray(elems), i);
				}
				res = p0.apply(i);
			}
			// (a result that is not a success is a NoSuccess)
			return res.isNoSuccess() ? res : new Failure("unexpected parse result", i);
		});
	}

	static repsep<T, S>(/*lazy*/ p: Lazy<T>, /*lazy*/ q: Lazy<S>): Parser<List<T>> {
		var s = Parsers.success(List.empty);
		return Parsers.rep1sep(p, q).or(function () {
			return s;
		});
	}

	static rep1sep<T, S>(/*lazy*/ p: Lazy<T>, /*lazy*/ q: Lazy<S>): Parser<List<T>> {
		return p()
			.and(function () {
				return Parsers.rep(function () {
					return q().andr(p);
				});
			})
			.to(function (res) {
				return new List.Cons(res.head, res.tail);
			});
	}

	//	chainl1: function (/*lazy*/ p, /*lazy*/ q) {
	//		return this.chainl1(p, p, q)
	//	},
	static chainl1<T>(/*lazy*/ first: Lazy<T>, /*lazy*/ p: Lazy<T>, /*lazy*/ q: Lazy<(a: T, b: T) => T>): Parser<T> {
		return first()
			.and(function () {
				return Parsers.rep(function () {
					return q().and(p);
				});
			})
			.to(function (res) {
				return res.tail.foldLeft(res.head, function (a, fb) {
					return fb.head(a, fb.tail);
				});
			});
	}

	static chainr1<T, R>(
		/*lazy*/ p: Lazy<T>,
		/*lazy*/ q: Lazy<(a: T, b: R) => R>,
		combine: (a: T, b: R) => R,
		first: R
	): Parser<R> {
		var self = this;
		return p()
			.and(function () {
				return self.rep(function () {
					return q().and(p);
				});
			})
			.to(function (res) {
				return new List.Cons(new Pair(combine, res.head), res.tail).foldRight(first, function (fa, b) {
					return fa.head(fa.tail, b);
				});
			});
	}

	static opt<T>(/*lazy*/ p: Lazy<T>): Parser<Option<T>> {
		return p()
			.to(function (x): Option<T> {
				return new Option.Some(x);
			})
			.or(function () {
				return Parsers.success(Option.empty);
			});
	}

	static not<T>(/*lazy*/ p: Lazy<T>): Parser<Option<never>> {
		return new Parser(function (input) {
			var r = p().apply(input);
			if (r.successful) {
				return new Failure("Expected failure", input);
			} else {
				return new Success(Option.empty, input);
			}
		});
	}

	static guard<T>(/*lazy*/ p: Lazy<T>): Parser<T> {
		return new Parser(function (input) {
			var r = p().apply(input);
			if (r.isSuccess()) {
				return new Success(r.result, input);
			} else {
				return r;
			}
		});
	}

	//positioned: function (/*lazy*/ p)
	//phrase: function (p)
	static mkList<T>(pair: Pair<T, List<T>>): List<T> {
		return new List.Cons(pair.head, pair.tail);
	}

	static fun<T>(x: T): () => T {
		return function () {
			return x;
		};
	}

	static lazyParser<L extends LazyLike>(x: L): Lazy<ResultOf<L>>;
	static lazyParser(x: LazyLike): Lazy<any> {
		var lit: Parser<string>, r: Parser<string>;
		if (x instanceof String || typeof x === "string") {
			lit = Parsers.literal(x as string);
			return function () {
				return lit;
			};
		} else if (x instanceof Function) {
			// x is deemed to be a function which has the return value as Parser.
			return x as Lazy<any>;
		} else if (x instanceof Object) {
			if (x instanceof Parser) {
				return function () {
					return x;
				};
			} else if (x instanceof RegExp) {
				r = Parsers.regexLiteral(x);
				return function () {
					return r;
				};
			} else {
				return Parsers.fun(Parsers.err("unhandlable type"));
			}
		} else {
			return Parsers.fun(Parsers.err("unhandlable type"));
		}
	}

	static seq<T extends [LazyLike, ...LazyLike[]]>(...ps: T): Parser<SeqResult<ResultOf<T[0]>, Tail<T>>>;
	static seq(): Parser<any> {
		var count, parser: Parser<any>, i;
		count = arguments.length;
		if (count === 0) {
			return Parsers.err("at least one element must be specified");
		}
		parser = Parsers.lazyParser(arguments[0])();
		i = 1;
		while (i < count) {
			parser = parser.and(Parsers.lazyParser(arguments[i]));
			i += 1;
		}
		// (the overloads give the type of the result; the variadic body has none)
		return parser as Parser<never>;
	}

	static or<T extends [LazyLike, ...LazyLike[]]>(...ps: T): Parser<ResultOf<T[number]>>;
	static or(): Parser<any> {
		var count, parser: Parser<any>, i;
		count = arguments.length;
		if (count === 0) {
			return Parsers.err("at least one element must be specified");
		}
		parser = Parsers.lazyParser(arguments[0])();
		i = 1;
		while (i < count) {
			parser = parser.or(Parsers.lazyParser(arguments[i]));
			i += 1;
		}
		// (the overloads give the type of the result; the variadic body has none)
		return parser as Parser<never>;
	}
}

/** The elements of a tuple after the first. */
type Tail<T extends unknown[]> = T extends [unknown, ...infer R] ? R : [];

/************ ParseResult **************/
abstract class ParseResult<T> {
	declare next: StringReader;

	constructor() {}

	abstract get successful(): boolean;
	abstract map<U>(f: (x: T) => U): ParseResult<U>;
	abstract mapPartial<U>(f: (x: T) => U, err: (x: T) => string): ParseResult<U>;
	abstract flatMapWithNext<U>(f: (x: T) => Parser<U>): ParseResult<U>;
	abstract append<U>(/*lazy*/ a: () => ParseResult<U>): ParseResult<T | U>;
	abstract get(): T;

	isEmpty(): boolean {
		return !this.successful;
	}

	/** Whether the parse succeeded (then its type is Success, which has the result). */
	isSuccess(): this is Success<T> {
		return this.successful;
	}

	/** Whether the parse failed (then its type is NoSuccess). */
	isNoSuccess(): this is NoSuccess {
		return !this.successful;
	}

	getOrElse<U>(/*lazy*/ defaultValue: () => U): T | U {
		if (this.isEmpty()) {
			return defaultValue();
		} else {
			return this.get();
		}
	}
}

Parsers.ParseResult = ParseResult;

/************ Success **************/
class Success<T> extends ParseResult<T> {
	result: T;

	constructor(result: T, next: StringReader) {
		super();
		this.result = result;
		this.next = next;
	}

	get successful(): boolean {
		return true;
	}

	map<U>(f: (x: T) => U): ParseResult<U> {
		return new Success(f(this.result), this.next);
	}

	mapPartial<U>(f: (x: T) => U, err: (x: T) => string): ParseResult<U> {
		try {
			return new Success(f(this.result), this.next);
		} catch (e) {
			if (e instanceof MatchError) {
				return new Failure(err(this.result), this.next);
			} else {
				throw e;
			}
		}
	}

	flatMapWithNext<U>(f: (x: T) => Parser<U>): ParseResult<U> {
		return f(this.result).apply(this.next);
	}

	append<U>(/*lazy*/ a: () => ParseResult<U>): ParseResult<T | U> {
		return this;
	}

	get(): T {
		return this.result;
	}

	override toString(): string {
		return "[" + this.next.pos() + "] parsed: " + this.result;
	}

	static unapply<T>(x: Success<T>): Option<[T, StringReader]> {
		return new Option.Some<[T, StringReader]>([x.result, x.next]);
	}
}

Parsers.Success = Success;

/************ NoSuccess **************/
abstract class NoSuccess extends ParseResult<never> {
	declare msg: string;

	constructor() {
		super();
	}

	get successful(): boolean {
		return false;
	}

	_setLastNoSuccess(): void {
		var context = this.next.context;
		if (context.lastNoSuccess === undefined || !this.next.pos().isLessThan(context.lastNoSuccess.next.pos())) {
			context.lastNoSuccess = this;
		}
	}

	map<U>(f: (x: never) => U): ParseResult<U> {
		return this;
	}

	mapPartial<U>(f: (x: never) => U, error: (x: never) => string): ParseResult<U> {
		return this;
	}

	flatMapWithNext<U>(f: (x: never) => Parser<U>): ParseResult<U> {
		return this;
	}

	get(): never {
		throw new Error("No result when parsing failed");
	}
}

Parsers.NoSuccess = NoSuccess;

/************ Failure **************/
class Failure extends NoSuccess {
	constructor(msg: string, next: StringReader) {
		super();
		this.msg = msg;
		this.next = next;
		this._setLastNoSuccess();
	}

	append<U>(/*lazy*/ a: () => ParseResult<U>): ParseResult<U> {
		var alt = a();
		if (alt.isSuccess()) {
			return alt;
		} else if (alt instanceof NoSuccess) {
			if (alt.next.pos().isLessThan(this.next.pos())) {
				return this;
			} else {
				return alt;
			}
		} else {
			throw new MatchError(alt);
		}
	}

	override toString(): string {
		return "[" + this.next.pos() + "] failure: " + this.msg + "\n\n" + this.next.pos().longString();
	}

	static unapply(x: Failure): Option<[string, StringReader]> {
		return new Option.Some<[string, StringReader]>([x.msg, x.next]);
	}
}

Parsers.Failure = Failure;

/************ Error **************/
class ParseError extends NoSuccess {
	constructor(msg: string, next: StringReader) {
		super();
		this.msg = msg;
		this.next = next;
		this._setLastNoSuccess();
	}

	append<U>(/*lazy*/ a: () => ParseResult<U>): ParseResult<U> {
		return this;
	}

	override toString(): string {
		return "[" + this.next.pos() + "] error: " + this.msg + "\n\n" + this.next.pos().longString();
	}

	static unapply(x: ParseError): Option<[string, StringReader]> {
		return new Option.Some<[string, StringReader]>([x.msg, x.next]);
	}
}

Parsers.ParseError = ParseError;

/************ Parser **************/
class Parser<T> {
	private readonly tryAt: (input: StringReader) => ParseResult<T>;
	name: string;

	constructor(f: (input: StringReader) => ParseResult<T>) {
		this.tryAt = f;
		this.name = "";
	}

	/** Tries the rule at the input (one attempt of the work: Work.attempts). */
	apply(input: StringReader): ParseResult<T> {
		Work.attempts++;
		return this.tryAt(input);
	}

	named(name: string): this {
		this.name = name;
		return this;
	}

	toString(): string {
		return "Parser (" + this.name + ")";
	}

	flatMap<U>(f: (x: T) => Parser<U>): Parser<U> {
		var self = this;
		return new Parser(function (input) {
			return self.apply(input).flatMapWithNext(f);
		});
	}

	map<U>(f: (x: T) => U): Parser<U> {
		var self = this;
		return new Parser(function (input) {
			return self.apply(input).map(f);
		});
	}

	/** The same parser, which also gives the result with the source and the range of the input it read. */
	spanned(): Parser<{result: T; span: SourceSpan}> {
		var self = this;
		return new Parser(function (input): ParseResult<{result: T; span: SourceSpan}> {
			var r = self.apply(input);
			if (r instanceof Success) {
				return new Success({result: (r as Success<T>).result, span: input.span(r.next.offset)}, r.next);
			}
			return r as unknown as ParseResult<{result: T; span: SourceSpan}>;
		});
	}

	append<U>(/*lazy*/ p: Lazy<U>): Parser<T | U> {
		var self = this;
		return new Parser(function (input) {
			return self.apply(input).append(function () {
				return p().apply(input);
			});
		});
	}

	and<U>(/*lazy*/ p: Lazy<U>): Parser<Pair<T, U>> {
		return this.flatMap(function (a) {
			return p().map(function (b) {
				return new Pair(a, b);
			});
		}).named("~");
	}

	andr<U>(/*lazy*/ p: Lazy<U>): Parser<U> {
		return this.flatMap(function (a) {
			return p().map(function (b) {
				return b;
			});
		}).named("~>");
	}

	andl<U>(/*lazy*/ p: Lazy<U>): Parser<T> {
		return this.flatMap(function (a) {
			return p().map(function (b) {
				return a;
			});
		}).named("<~");
	}

	or<U>(/*lazy*/ q: Lazy<U>): Parser<T | U> {
		return this.append(q).named("|");
	}

	andOnce<U>(/*lazy*/ p: Lazy<U>): OnceParser<Pair<T, U>> {
		var self = this;
		return new OnceParser(function (input) {
			return self
				.flatMap(function (a) {
					return Parsers.commit(p).map(function (b) {
						return new Pair(a, b);
					});
				})
				.named("~!")
				.apply(input);
		});
	}

	longestOr<U>(/*lazy*/ q0: Lazy<U>): Parser<T | U> {
		var self = this;
		return new Parser<T | U>(function (input) {
			var res1, res2;
			res1 = self.apply(input);
			res2 = q0().apply(input);
			if (res1.successful) {
				if (res2.successful) {
					if (res2.next.pos().isLessThan(res1.next.pos())) {
						return res1;
					} else {
						return res2;
					}
				} else {
					return res1;
				}
			} else if (res2.successful) {
				return res2;
			} else if (res1 instanceof ParseError) {
				return res1;
			} else {
				if (res2.next.pos().isLessThan(res1.next.pos())) {
					return res1;
				} else {
					return res2;
				}
			}
		}).named("|||");
	}

	to<U>(f: (x: T) => U): Parser<U> {
		return this.map(f).named(this.toString() + "^^");
	}

	ret<U>(/*lazy*/ v: () => U): Parser<U> {
		var self = this;
		return new Parser(function (input) {
			return self.apply(input).map(function (x) {
				return v();
			});
		}).named(this.toString() + "^^^");
	}

	toIfPossible<U>(f: (x: T) => U, error?: (x: T) => string): Parser<U> {
		if (error === undefined) {
			error = function (r) {
				return "Constructor function not defined at " + r;
			};
		}
		var self = this;
		var err = error;
		return new Parser(function (input) {
			return self.apply(input).mapPartial(f, err);
		}).named(this.toString() + "^?");
	}

	into<U>(fq: (x: T) => Parser<U>): Parser<U> {
		return this.flatMap(fq);
	}

	rep(): Parser<List<T>> {
		var p = this;
		return Parsers.rep(function () {
			return p;
		});
	}

	chain(/*lazy*/ sep: Lazy<(a: T, b: T) => T>): Parser<T> {
		var p: Parser<T>, lp: Lazy<T>;
		p = this;
		lp = function () {
			return p;
		};
		return Parsers.chainl1(lp, lp, sep);
	}

	rep1(): Parser<List<T>> {
		var p = this;
		return Parsers.rep1(function () {
			return p;
		});
	}

	opt(): Parser<Option<T>> {
		var p = this;
		return Parsers.opt(function () {
			return p;
		});
	}
}

Parsers.Parser = Parser;

/************ OnceParser **************/
class OnceParser<T> extends Parser<T> {
	constructor(f: (input: StringReader) => ParseResult<T>) {
		super(f);
	}

	override and<U>(p: Lazy<U>): Parser<Pair<T, U>> {
		var self = this;
		return new OnceParser(function (input) {
			return self
				.flatMap(function (a) {
					return Parsers.commit(p).map(function (b) {
						return new Pair(a, b);
					});
				})
				.apply(input);
		}).named("~");
	}
}

Parsers.OnceParser = OnceParser;

export type {Parser, OnceParser, ParseResult, Success, NoSuccess, Failure, ParseError, OffsetPosition};
