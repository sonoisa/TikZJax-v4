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

import {error} from "../../core/tikz/TikzError.js";
import {trimmed} from "../../fp/Parsers.js";
import type {SourceSpan} from "../../fp/Parsers.js";
import {TikzConstants} from "./TikzConstants.js";

/** The spaces of the lines of MathJax (LineMetrics), in pt. */
export type LineMetrics = {
	readonly minHeight: number;
	readonly minDepth: number;
	readonly leading: number;
	readonly baselineSkip: number;
	readonly strutHeight: number;
	readonly strutDepth: number;
};

/** A token of TeX of a text, with its place in it. */
type TexTok = {kind: string; text: string; start: number; end: number};

declare const userTextBrand: unique symbol;

/**
 * TeX code that comes from the input: what the parser keeps as written, a part of it, what the expansion of it gives
 * (the values of the macros, MacroBody, ExpandTokens; a built-in meaning expands to the text of its value), the values
 * that a ... of \foreach stands for (DotsText), the value of a key. The readers of TikZ code (Code of Env) take this or
 * a constant (⟪c⟫ of the specification, a constant text), so that a string that TikZJax builds at run time and reads
 * again is a type error.
 */
export type UserText = string & {readonly [userTextBrand]: true};

/** A point whose coordinates a text or an AST is made of (the Point of Geometry, read only). */
export type PointValue = {readonly x: number; readonly y: number};

declare const nameTextBrand: unique symbol;

/**
 * A name (Name of the specification: the name of a node, a path or an anchor, and its parts): what the rule of a name
 * read from the input, a constant, or a name made of these and of numbers (the makers NameText). It is a key of the
 * tables of the names, no TikZ code, and the one string that the conversion of a computed value (writeMade) takes for
 * a name, so that a string built at run time reaches neither.
 */
export type NameText = string & {readonly [nameTextBrand]: true};

/** A name, or a constant (a string literal) where a name is taken. */
export type NameCode<S extends string> = NameText | Constant<S>;

/**
 * A text of the type T kept by a procedure that takes a part of it or changes its spaces: text from the input stays so,
 * and so does a name.
 */
export type SameText<T extends string> = T extends UserText ? UserText : T extends NameText ? NameText : string;

/**
 * The makers of UserText. Text from the input is made only by the parser (the text as written) and by the procedures
 * of the expansion that the specification names (ExpandTokens, ReadWholeMacro, MacroArguments and the emit of a
 * meaning: Macros.ts; ExpandStatement), by DotsText (a value that a ... of \foreach stands for: Values.ts) and by
 * CodeValue (the text of a computed value given to a code that the state holds, as a code of the user or the key list of
 * sci generic: Keys.ts); test/tikz-design.mjs checks that UserText.of is named nowhere else. A value that TikZJax
 * computes (a number, a point, a name made of parts) is no text of the input: it is passed as the AST of its value
 * (⟪c⟫), and its text (MadeText) only by an expansion.
 */
export const UserText = {
	/** The text s, which comes from the input (the parser, the expansion). */
	of: function (s: string): UserText {
		return s as UserText;
	},

	/**
	 * A code text (a text of the input, or a constant: a string literal, never a string built at run time) where a
	 * UserText is kept (the empty text, a value of a key given to ApplyKey).
	 */
	constant: function <S extends string>(s: CodeText<S>): UserText {
		return s as string as UserText;
	}
};

/** The makers of NameText, each of what the names are made of. */
export const NameText = {
	/** The text t of the input, as a name (what the rule of a name read). */
	input: function (t: UserText): NameText {
		return t as string as NameText;
	},

	/** A name that TikZJax decides: a constant (a string literal), or a name as it is. */
	constant: function <S extends string>(s: NameCode<S>): NameText {
		return s as string as NameText;
	},

	/** The name made of the parts, one after the other. */
	join: function (...parts: readonly NameText[]): NameText {
		return parts.join("") as NameText;
	},

	/** The number n in a name (Num). */
	number: function (n: number): NameText {
		return TikzUtil.num(n) as NameText;
	},

	/** The name n without the prefix p at its start, if it has it, and then without the suffix s at its end, if it has it. */
	unaffixed: function (n: NameText, p: NameText, s: NameText): NameText {
		var m = n.startsWith(p) ? n.slice(p.length) : n;
		return (m.endsWith(s) ? m.slice(0, m.length - s.length) : m) as NameText;
	}
};

/**
 * The mark of MadeText, whose values one conversion makes (writeMade).
 * @madeIn src/output/tikz/MadeText.ts writeMade
 */
declare const madeTextBrand: unique symbol;

/**
 * The text of a value that TikZJax computed (a number, a length, a point, a name made of parts), as TikZ writes it
 * (MadeText of the specification). It exists for one use: an expansion that the user wrote (a built-in meaning, \the
 * of a register, \pgfkeysvalueof, a macro of a value that TikZ sets) puts it into the text of the user, as TeX puts the
 * text of \the of a register. So it becomes a part of a UserText only in the procedures of the expansion (ExpandTokens
 * and ReadWholeMacro: Macros.ts; ExpandStatement: Statements.ts; not exported or saying why: test/tikz-design.mjs,
 * EXPANSION_STEPS) and in CodeValue (Keys.ts, not exported), which makes the text of a computed value the argument of a
 * code that the state holds (a code of the user, as TikZ's .expanded gives the expanded text, or the key list of sci
 * generic, which takes the parts of a number); no reader of TikZ code takes it, and MacroBody takes no argument of it. One conversion makes it, from the values of its kinds (writeMade of src/output/tikz/MadeText.ts).
 */
export type MadeText = string & {readonly [madeTextBrand]: true};

/**
 * An angle of TikZJax itself, x degrees (x° of the specification, section 23): an initial value, a default and an
 * angle that TikZJax computes. ReadAngle takes x as it is in either trig format, while it reads an angle that the user
 * wrote in the unit of Λ.trigFormat. It is a value that TikZJax computes, as a computed text extent is, told from a
 * value of the AST by its reading (the AST is "parsed").
 */
export type Degrees = {readonly reading: "degrees"; readonly x: number};

/** The maker of Degrees. */
export const Degrees = {
	/** The angle of x degrees. */
	of: function (x: number): Degrees {
		return {reading: "degrees", x: x};
	}
};

/** The text that an expansion puts (the emit of a meaning): a text of the input, or the text of a computed value. */
export type ExpansionText = UserText | MadeText;

/**
 * A string constant (a literal type): TikZ code that TikZJax writes, whose reading is the same each time (⟪c⟫ of the
 * specification, a constant text). A string built at run time has the type string, and a template literal with a substitution has a pattern
 * type (`x=${number}pt`), whose record has an index signature, so that neither is one: only a literal whose record has
 * its keys ("a", "a" | "b") is.
 */
export type Constant<S extends string> = {} extends Record<S, 1> ? never : S;

/** The text that a reader of TikZ code takes: text from the input, or a constant. */
export type CodeText<S extends string> = UserText | Constant<S>;

/** An item of a parameter text (ParameterTextTokens): a parameter #k, a group, or a token. */
export type ParameterTextItem = {kind: "param"; param: number} | {kind: "group"} | {kind: "token"; token: TexTok};

/** The name S written in camel case, each letter after a space in upper case. */
type CamelCase<S extends string> = S extends `${infer A} ${infer B}` ? `${A}${Capitalize<CamelCase<B>>}` : S;

/**
 * TableItem(N): the item of a table of values by names (Λ.gd, Λ.shapeKeys, Λ.foldingFaces; section 22 of the
 * specification) of the key of the name N: the name in camel case, a final ' as prime (level distance is levelDistance,
 * grow' is growPrime, face 1 is face1).
 */
export type TableItem<N extends string> = CamelCase<N extends `${infer A}'` ? `${A} prime` : N>;

/**
 * How a piece of TeX code ends, for JoinTeX: with a control word (a \ and letters, the \ not the second character of a
 * control symbol), with a run of \ (odd: the next \ or letters continue it), or otherwise.
 */
type TeXTail = {readonly kind: "plain"} | {readonly kind: "slash"; readonly odd: boolean} | {readonly kind: "word"};

const PLAIN: TeXTail = {kind: "plain"};
const isLetter = (ch: string): boolean => /^[a-zA-Z]$/.test(ch);

/** The tail of the code before followed by s: only the letters and \ at the end of s are looked at. */
function tailAfter(before: TeXTail, s: string): TeXTail {
	var i = s.length;
	while (i > 0 && isLetter(s.charAt(i - 1))) i--;
	var j = i;
	while (j > 0 && s.charAt(j - 1) === "\\") j--;
	var letters = s.length - i,
		slashes = i - j;
	if (j === 0 && slashes === 0) {
		// (s is letters only, or empty: the letters continue a control word, or follow an odd run of \)
		return letters === 0
			? before
			: before.kind === "word" || (before.kind === "slash" && before.odd)
				? {kind: "word"}
				: PLAIN;
	}
	// (the run of \ before the letters, with that of the code before when it reaches the start of s)
	var odd = (slashes + (j === 0 && before.kind === "slash" && before.odd ? 1 : 0)) % 2 === 1;
	return letters > 0 ? (odd ? {kind: "word"} : PLAIN) : slashes > 0 ? {kind: "slash", odd: odd} : PLAIN;
}

/** Whether a piece of code with the tail t and the piece b need a space between them (JoinTeX). */
function needsTeXSpace(t: TeXTail, b: string): boolean {
	return t.kind === "word" && isLetter(b.charAt(0));
}

/**
 * A text of TeX code built by pieces (the output of ExpandTokens, of MacroBody): it keeps the pieces and how the code
 * ends, so that each piece added is looked at alone, and the text is made once at the end. append adds a piece as it
 * is; join adds it as JoinTeX does (a space before it when the code ends with a control word and it starts with a letter).
 */
export class TeXBuilder {
	private pieces: string[] = [];
	private tail: TeXTail = PLAIN;
	private size = 0;

	/** The length of the text built so far. */
	get length(): number {
		return this.size;
	}

	/** s added as it is. */
	append(s: string): void {
		if (s === "") return;
		this.pieces.push(s);
		this.size += s.length;
		this.tail = tailAfter(this.tail, s);
	}

	/** s added as JoinTeX adds it. */
	join(s: string): void {
		if (needsTeXSpace(this.tail, s)) this.append(" ");
		this.append(s);
	}

	/**
	 * The match of pattern at the end of the text built (a number that multiplies a length after it: the coefficient of
	 * ExpandTokens), with the text cut where keep says; null, with the text as it is, when it does not match.
	 */
	cutEnd(pattern: RegExp, keep: (m: RegExpExecArray) => number): RegExpExecArray | null {
		var text = this.finish();
		var m = pattern.exec(text);
		if (m !== null) {
			this.pieces = [];
			this.size = 0;
			this.tail = PLAIN;
			this.append(text.substring(0, keep(m)));
		}
		return m;
	}

	/** The text built. */
	finish(): string {
		var text = this.pieces.join("");
		this.pieces = text === "" ? [] : [text];
		return text;
	}
}

export const TikzUtil = {
	/**
	 * Returns the value of the key in the map, or undefined.
	 * Only the own keys are looked up, so that a name such as "constructor" is not found in Object.prototype.
	 */
	lookup: function <T>(map: Record<string, T>, key: string): T | undefined {
		return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
	},

	/**
	 * An empty map of names. It has no prototype, so that any name (even "__proto__") is stored as an own key.
	 */
	emptyMap: function <T>(): Record<string, T> {
		return Object.create(null) as Record<string, T>;
	},

	/** TableItem(n): the item of a table of values by names of the key of the name n. */
	tableItem: function <N extends string>(n: N): TableItem<N> {
		return n.replace(/'$/, " prime").replace(/ (\w)/g, (_, c: string) => c.toUpperCase()) as TableItem<N>;
	},

	/** The own keys of an object, with the type of its keys (Object.keys gives strings). */
	keysOf: function <T extends object>(o: T): (keyof T & string)[] {
		return Object.keys(o) as (keyof T & string)[];
	},

	/**
	 * f, with the fields of the record r set to those of fields (by write), each restored to its value before f at the
	 * end of f, also when f stops with an error; the fields that f changes otherwise stay. The one save and restore of
	 * the scope procedures of the states (Env.bind, the scopes of DrawingContext, of a canvas, of the texts of a
	 * typesetter, of the text commands, of the page).
	 */
	withFields: function <R extends object, T>(
		r: R,
		write: (changes: Partial<R>) => void,
		fields: Partial<R>,
		f: () => T
	): T {
		var saved: Partial<R> = {};
		TikzUtil.keysOf(fields).forEach(function (k) {
			saved[k] = r[k];
		});
		write(fields);
		try {
			return f();
		} finally {
			write(saved);
		}
	},

	/** A copy of the map (with no prototype). */
	copyMap: function <T>(map: Record<string, T>): Record<string, T> {
		return Object.assign(Object.create(null) as Record<string, T>, map);
	},

	/**
	 * The decimal notation of the number that reads back to the same number (Num of the specification): the shortest
	 * notation of JavaScript, with an exponent written out as digits (the numbers of TikZ have no exponent).
	 */
	num: function (x: number): string {
		// (a value beyond the numbers of JavaScript, computed from values of the input: an error of the input, as TikZ stops
		// (Dimension too large))
		if (!isFinite(x)) {
			throw error("a value of the picture is not a finite number");
		}
		if (Object.is(x, -0)) {
			return "0";
		}
		var s = String(x);
		var m = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
		if (m === null) {
			return s;
		}
		var sign = m[1],
			digits = m[2] + (m[3] || ""),
			point = m[2].length + parseInt(m[4], 10);
		var out: string;
		if (point <= 0) {
			out = "0." + "0".repeat(-point) + digits;
		} else if (point >= digits.length) {
			out = digits + "0".repeat(point - digits.length);
		} else {
			out = digits.substring(0, point) + "." + digits.substring(point);
		}
		return sign + out;
	},

	/**
	 * SciNum(x) of the specification: x in the scientific form in which the data visualization gives a number to the
	 * code of the user (the floats of the fpu: 0.0e0, 2.0e-1, 1.25e1, -3.0e0): the mantissa to 15 significant digits,
	 * without the zeros at its end but one digit after its point, and the exponent as an integer.
	 */
	sciNum: function (x: number): string {
		// (Num stops at a value that is not a finite number, as TikZ does)
		TikzUtil.num(x);
		var [mantissa, exponent] = Number(x.toPrecision(15)).toExponential().split("e");
		return (mantissa.includes(".") ? mantissa : mantissa + ".0") + "e" + Number(exponent);
	},

	/**
	 * The greatest common divisor of the integers a, b ≥ 0 (a when b is 0); not a number when one is not finite (one of
	 * the function gcd of pgfmath too large to be counted in sp, where TikZ stops too: Dimension too large), and Finite
	 * and Num stop.
	 */
	gcd: function (a: number, b: number): number {
		if (!isFinite(a) || !isFinite(b)) {
			return NaN;
		}
		return b === 0 ? a : TikzUtil.gcd(b, a % b);
	},

	/** Sp(x) of the specification: the length x (pt) as the nearest whole number of sp (1/65536 pt), as TeX holds it. */
	sp: function (x: number): number {
		return Math.round(x * 65536);
	},

	/**
	 * Whether a and b are the same as TeX compares dimensions (\ifdim): Sp(a) = Sp(b). The rule of the specification
	 * (the notation, Sp): what PGF compares as a dimension (a length, a coordinate of a point, a number that PGF holds
	 * as a dimension: a result of pgfmath that it divides by, as a sine or a cosine, or the time on a curve) is
	 * compared in Sp, a count as it is, and a tolerance is only for TikZJax's own numerics.
	 */
	sameDimension: function (a: number, b: number): boolean {
		return TikzUtil.sp(a) === TikzUtil.sp(b);
	},

	/**
	 * −1, 0 or 1 as a is below, the same as or above b when TeX compares them as dimensions (\ifdim): by Sp(a) and
	 * Sp(b) (the rule of the specification, sameDimension). The sign of a dimension x is compareDimensions(x, 0).
	 */
	compareDimensions: function (a: number, b: number): -1 | 0 | 1 {
		var d = TikzUtil.sp(a) - TikzUtil.sp(b);
		return d < 0 ? -1 : d > 0 ? 1 : 0;
	},

	/** The largest of dimensions as \ifdim chooses it (compareDimensions): a later one only when it is above. */
	maxDimension: function (first: number, ...rest: number[]): number {
		return rest.reduce((m, x) => (TikzUtil.compareDimensions(x, m) > 0 ? x : m), first);
	},

	/**
	 * LineMetrics(em, L): the spaces of the lines of MathJax in a font of the em given and the line leading L (the
	 * option linebreaks.lineleading of the output: section 39, policy-line-leading): the least height and depth of a
	 * line, the leading between two lines, the distance of the baselines of two lines whose height and depth are not
	 * above the least ones, and the height and the depth of a strut of that distance.
	 */
	/** @spec LineMetrics */
	lineMetrics: function (em: number, leading: number): LineMetrics {
		/** @branch LineMetrics[run] */
		var minHeight = TikzConstants.lineMinHeight * em,
			minDepth = TikzConstants.lineMinDepth * em,
			skip = minHeight + leading * em + minDepth;
		return {
			minHeight: minHeight,
			minDepth: minDepth,
			leading: leading * em,
			baselineSkip: skip,
			strutHeight: TikzConstants.strutHeight * skip,
			strutDepth: TikzConstants.strutDepth * skip
		};
	},

	/** The smallest of dimensions as \ifdim chooses it (compareDimensions): a later one only when it is below. */
	minDimension: function (first: number, ...rest: number[]): number {
		return rest.reduce((m, x) => (TikzUtil.compareDimensions(x, m) < 0 ? x : m), first);
	},

	/**
	 * atan2(y, x) of the specification for numbers without a unit (the math of the user, the points of the unit
	 * circle, the directions of the graph drawing): in degrees, in (−180, 180], in the numbers of JavaScript (section
	 * 38, issue-number-precision). The angle of a point of pt dimensions, which compares as pgfmath does, is
	 * Geometry.angle.
	 */
	numberAtan2: function (y: number, x: number): number {
		var a = (Math.atan2(y, x) * 180) / Math.PI;
		return a === -180 ? 180 : a;
	},

	/**
	 * TeXNum(x) of the specification: x rounded to sp (1/65536), written as TeX writes \the of a dimension, without
	 * the unit: the integer part, a point, and the fewest digits (at least one) that read back to the same sp
	 * (print_scaled of TeX: 40.0, 28.45274, 0.00002).
	 */
	texNum: function (x: number): string {
		var unity = 65536;
		var s = TikzUtil.sp(x);
		if (!isFinite(s)) {
			// (a number too large to be counted in sp is an integer, without a fraction: 2^1010 is written with .0)
			return TikzUtil.num(x) + ".0";
		}
		var out = s < 0 ? "-" : "";
		s = Math.abs(s);
		// (the integer part as Num writes it, without an exponent)
		out += TikzUtil.num(Math.floor(s / unity)) + ".";
		s = 10 * (s % unity) + 5;
		var delta = 10;
		do {
			if (delta > unity) {
				// (the last digit rounded)
				s += 0x8000 - 50000;
			}
			out += Math.floor(s / unity);
			s = 10 * (s % unity);
			delta *= 10;
		} while (s > delta);
		return out;
	},

	/**
	 * The number rounded to the digits after the point, without trailing zeros: the one writer of the numbers of the
	 * output (the path data, the transformations, the attributes).
	 */
	fixed: function (x: number, digits: number = TikzConstants.digits.length): string {
		var k = Math.pow(10, digits);
		var r = Math.round(x * k) / k;
		// (a number from fixedNotationBound, which toFixed writes with an exponent, or too large to be counted in the
		// digits, has no fraction: itself, as Num writes it, which stops a value that is not finite)
		if (!(Math.abs(r) < TikzConstants.fixedNotationBound)) {
			return TikzUtil.num(x);
		}
		var s = r.toFixed(digits);
		if (s.indexOf(".") >= 0) {
			s = s.replace(/0+$/, "").replace(/\.$/, "");
		}
		return s === "-0" ? "0" : s;
	},

	/** The string without the white space at its ends (Trim of the specification; a control space stays: trimmed). */
	trim: function <T extends string>(s: T): SameText<T> {
		return trimmed(s) as SameText<T>;
	},

	/**
	 * A control sequence of TeX at the start of a text, with the spaces that TeX skips after it: a control word (its
	 * letters, then the spaces), a control space (\ , then the spaces), or another control symbol (no space skipped).
	 * The name is the group 1 of a control word, and the symbol the group 2 otherwise.
	 */
	controlSequence: /^\\(?:([A-Za-z]+)\s*|(\s)\s*|([\s\S]))/,

	/**
	 * TexToken(t, i): the token of TeX at i of the TeX code t, as TeX reads it, and the index after it: white space
	 * (one space), a group (its contents, without the braces), a control sequence (a control word or the control space
	 * without the spaces after it: controlSequence), a character (one code point), or the end of t (no token: the
	 * empty text, as \the or \noexpand at the end of a text find no token after them).
	 */
	texToken: function (
		t: string,
		i: number
	): {kind: "space" | "group" | "cs" | "char" | "end"; text: string; end: number} {
		if (i >= t.length) {
			return {kind: "end", text: "", end: t.length};
		}
		var rest = t.substring(i);
		var space = /^\s+/.exec(rest);
		if (space !== null) {
			return {kind: "space", text: " ", end: i + space[0].length};
		}
		if (t.charAt(i) === "{") {
			var close = TikzUtil.closingBrace(t, i);
			var end = close < 0 ? t.length : close;
			return {kind: "group", text: t.substring(i + 1, end), end: end + 1};
		}
		var cs = TikzUtil.controlSequence.exec(rest);
		if (cs !== null) {
			return {
				kind: "cs",
				text: cs[1] !== undefined ? "\\" + cs[1] : cs[2] !== undefined ? "\\ " : "\\" + cs[3],
				end: i + cs[0].length
			};
		}
		var ch = String.fromCodePoint(t.codePointAt(i)!);
		return {kind: "char", text: ch, end: i + ch.length};
	},

	/**
	 * TexArgument(t, i): the undelimited argument of TeX at i of the TeX code t, as a macro reads it: after the spaces,
	 * a group (its contents), a control sequence or a character; undefined at the end of t and before a } (no argument).
	 * It gives the contents (text), where they are in t (from, to: inside the braces of a group, without the spaces
	 * after a control word), and the index where the next argument is read (end).
	 */
	texArgument: function <T extends string>(
		t: T,
		i: number
	): {text: SameText<T>; from: number; to: number; end: number} | undefined {
		// (a } ends the group around: it is no argument, TeX stops with "Argument of … has an extra }")
		var j = i + /^\s*/.exec(t.substring(i))![0].length;
		var tk = TikzUtil.texToken(t, j);
		if (tk.kind === "end" || tk.text === "}") {
			return undefined;
		}
		var from = tk.kind === "group" ? j + 1 : j;
		return {text: tk.text as SameText<T>, from: from, to: from + tk.text.length, end: tk.end};
	},

	/** The part of the text t from i to j (to its end without j): a part of a text from the input is one too. */
	part: function <T extends string>(t: T, i: number, j?: number): SameText<T> {
		return t.substring(i, j) as SameText<T>;
	},

	/**
	 * Arg(t): the text t as one delimited argument of TeX: a text that is one group is its contents (TeX takes off the
	 * braces of such an argument), another text is itself.
	 */
	delimitedArgument: function <T extends string>(t: T): SameText<T> {
		var b = TikzUtil.argumentBounds(t);
		return t.slice(b.from, b.to) as SameText<T>;
	},

	/**
	 * Where the contents of Arg(t) are in t: inside the braces of a text that is one group, or the whole text. The text
	 * (delimitedArgument) and the range (argumentRange) of the contents are cut there.
	 */
	/** @spec Arg */
	argumentBounds: function (t: string): {from: number; to: number} {
		/** @branch Arg[run] */
		return TikzUtil.isGroup(t)
			? /** @branch Arg[if t が {…} だけ] */ {from: 1, to: t.length - 1}
			: /** @branch Arg[else of if t が {…} だけ] */ {from: 0, to: t.length};
	},

	/** Arg of a range of the input: the range of its contents (argumentBounds), where the braces are cut. */
	argumentRange: function (range: SourceSpan): SourceSpan {
		var b = TikzUtil.argumentBounds(range.text);
		return range.part(b.from, b.to);
	},

	/**
	 * Where the value of the undelimited argument w as it is written is in w (TexArgument of it: the contents of a
	 * group; empty at the start without an argument). The text (argumentValue) and the range (argumentValueRange) of the
	 * value are cut there.
	 */
	argumentValueBounds: function (w: string): {from: number; to: number} {
		var a = TikzUtil.texArgument(w, 0);
		return a === undefined ? {from: 0, to: 0} : {from: a.from, to: a.to};
	},

	/** ArgumentValue(w): the value of an argument w as it is written (argumentValueBounds). */
	argumentValue: function <T extends string>(w: T): SameText<T> {
		var b = TikzUtil.argumentValueBounds(w);
		return w.slice(b.from, b.to) as SameText<T>;
	},

	/**
	 * ArgumentValue of a range of the input: the range of its value (argumentValueBounds), as of the argument of a command
	 * of the text that GetArgument of MathJax read (the spaces before it are not its contents).
	 */
	argumentValueRange: function (range: SourceSpan): SourceSpan {
		var b = TikzUtil.argumentValueBounds(range.text);
		return range.part(b.from, b.to);
	},

	/** AfterName(n, t): the TeX code t after the control sequence n: without its spaces when n is a control word. */
	/** @spec AfterName */
	afterName: function <T extends string>(n: string, t: T): SameText<T> {
		/** @branch AfterName[run] */
		return (/[a-zA-Z]$/.test(n) ? t.replace(/^\s+/, "") : t) as SameText<T>;
	},

	/**
	 * ParameterToken(t, i): the token of the # at i of the TeX code t, as TeX reads it in a definition: the parameter
	 * #k (k from 1 to 9), ## (the character # of a definition in the body, as TeX keeps it), or an illegal parameter, a
	 * # before another token (TeX stops: Illegal parameter number), whose k is NaN.
	 */
	/** @spec ParameterToken */
	parameterToken: function (
		t: string,
		i: number
	): {kind: "param"; k: number; end: number} | {kind: "hash"; end: number} {
		/** @branch ParameterToken[run] */
		var next = t.charAt(i + 1);
		if (next === "#") {
			return {kind: "hash", end: i + 2};
		}
		return /[1-9]/.test(next) ? {kind: "param", k: Number(next), end: i + 2} : {kind: "param", k: NaN, end: i + 1};
	},

	/**
	 * ParameterTextToken(p, i): the parameter of the # at i of the parameter text p of a definition (another meaning
	 * than in a body): #k before a digit 1-9, otherwise an illegal one, whose k is NaN (##, # before another token or at
	 * the end: TeX stops at the first two, Parameters must be numbered consecutively; TeX's #{ at the end, an argument
	 * delimited by the brace of the body, is not copied: section 20).
	 */
	/** @spec ParameterTextToken */
	parameterTextToken: function (p: string, i: number): {k: number; end: number} {
		/** @branch ParameterTextToken[run] */
		var next = p.charAt(i + 1);
		return /[1-9]/.test(next) ? {k: Number(next), end: i + 2} : {k: NaN, end: i + 1};
	},

	/**
	 * ParameterTextTokens(p): the tokens of the parameter text p, as TeX reads them: each # by ParameterTextToken, a
	 * group (a {, where TeX ends a parameter text: what follows is no more of it), and the other tokens of TeX (a
	 * control symbol \{ is no brace).
	 */
	/** @spec ParameterTextTokens */
	parameterTextTokens: function (p: string): ParameterTextItem[] {
		/** @branch ParameterTextTokens[run] */
		var out: ParameterTextItem[] = [];
		for (var i = 0; i < p.length; ) {
			if (p.charAt(i) === "#") {
				var pt = TikzUtil.parameterTextToken(p, i);
				out.push({kind: "param", param: pt.k});
				i = pt.end;
				continue;
			}
			var tk = TikzUtil.texToken(p, i);
			out.push(
				tk.kind === "group"
					? {kind: "group"}
					: {kind: "token", token: {kind: tk.kind, text: tk.text, start: i, end: tk.end}}
			);
			i = tk.end;
		}
		return out;
	},

	/** The numbers k of the parameters #k of the parameter text p, in order (ParameterTextTokens; NaN for an illegal one). */
	parameterTextNumbers: function (p: string): number[] {
		return TikzUtil.parameterTextTokens(p).flatMap(function (t) {
			return t.kind === "param" ? [t.param] : [];
		});
	},

	/**
	 * The TeX code b with each parameter token #k (ParameterToken) replaced by f(k), and ## by #: the reading of a body
	 * of MacroBody, and of CheckDefinition (with f that notes k); a control symbol (\#: the character #) is no
	 * parameter, as TeX reads the tokens of b. The text f(k) is a list of tokens: a control word before or after it
	 * does not take its letters (JoinTeX).
	 */
	parameters: function (b: string, f: (k: number) => string): string {
		var out = new TeXBuilder(),
			put = false;
		for (var i = 0; i < b.length; ) {
			var ch = b.charAt(i);
			var text: string, end: number;
			if (ch === "\\" && i + 1 < b.length) {
				text = b.substring(i, i + 2);
				end = i + 2;
			} else if (ch === "#") {
				var p = TikzUtil.parameterToken(b, i);
				end = p.end;
				if (p.kind === "param") {
					out.join(f(p.k));
					put = true;
					i = end;
					continue;
				}
				text = "#";
			} else {
				text = ch;
				end = i + 1;
			}
			if (put) {
				out.join(text);
			} else {
				out.append(text);
			}
			put = false;
			i = end;
		}
		return out.finish();
	},

	/** The numbers k of the parameter tokens #k of the TeX code b, in order (Parameters; NaN for an illegal one). */
	parameterNumbers: function (b: string): number[] {
		var ks: number[] = [];
		TikzUtil.parameters(b, function (k) {
			ks.push(k);
			return "";
		});
		return ks;
	},

	/**
	 * CheckDefinition(name, params, body): the errors of TeX for a definition of name with the parameter text params:
	 * the parameters numbered not 1, 2, … (Parameters must be numbered consecutively), and a parameter token #n of the
	 * body beyond them, or a # before another token (Illegal parameter number). The parameters of params are read by
	 * ParameterTextToken (# before a digit only; ## is illegal there), those of the body by ParameterToken (## is #; not
	 * \#). Here, under the layers that use it: the definitions of the statements, the codes of the keys, and the bodies
	 * of \foreach that the grammar reads as macro bodies (X as body, chapter 1).
	 */
	/** @spec CheckDefinition */
	checkDefinition: function (name: string, params: string, body: UserText): void {
		/** @branch CheckDefinition[run] */
		if (
			TikzUtil.parameterTextTokens(params).some(function (t) {
				return t.kind === "group";
			})
		) {
			/** @branch CheckDefinition[if ParameterTextTokens(params) に組がある] */
			// (TeX ends the parameter text at its first {, and reads the rest as the body: the code of a key with
			// .code args={#1{x}} is \def\pgfkeys@temp#1{x}\pgfeov{…}, and TikZ stops at the \pgfeov after it)
			throw error("the parameter text of " + name + " ends at a brace");
		}
		var numbers = TikzUtil.parameterTextNumbers(params);
		if (
			numbers.some(function (k, i) {
				return k !== i + 1;
			})
		) {
			/** @branch CheckDefinition[if ParameterTextTokens(params)（20 章）のパラメーターが、不正なものを含む…8743e2] */
			throw error("the parameters of " + name + " must be numbered consecutively");
		}
		if (
			TikzUtil.parameterNumbers(body).some(function (k) {
				return !(k <= numbers.length);
			})
		) {
			/** @branch CheckDefinition[if body の ParameterToken（20 章）に、params の引数の数より大きい k の…e1ab03] */
			throw error("illegal parameter number in the definition of " + name);
		}
	},

	/** MacroBody(b, args): the body b of a macro with its arguments: #n is the argument n (Parameters). */
	/** @spec MacroBody */
	macroBody: function <S extends string>(b: CodeText<S>, args: UserText[]): UserText {
		/** @branch MacroBody[run] */
		return UserText.of(
			TikzUtil.parameters(b, function (k) {
				return args[k - 1] ?? "";
			})
		);
	},

	/**
	 * TexMatch(p, t, e): the arguments #1, #2, … that a macro with the parameter text p reads at the start of the
	 * TeX code t, and the index after them, as TeX reads them: a parameter followed by a parameter, or the last one, is
	 * undelimited (TexArgument); one followed by other tokens is delimited by them: its argument is the shortest text
	 * before them (groups are not looked into), without its braces when it is one group. With toEnd (e), the end of t
	 * is a token after p that t must have, so the last parameter is delimited by the end of t (the value of a key,
	 * KeyArguments; PGF's pgfkeys puts the mark \pgfeov after the pattern and the value for it, pgfkeys.code.tex 708,
	 * which TexMatch does not). The tokens of t are read
	 * from its start only as far as p needs them: the text after the arguments of a macro is not read. Undefined when
	 * t does not match p (TeX: an argument is missing, or the use does not match the definition). argumentAt is told
	 * each argument with where its contents are in t, as the reading of it cut them (TexArgument, Arg).
	 */
	/** @spec TexMatch */
	texMatch: function <T extends string>(
		p: string,
		t: T,
		{
			toEnd = false,
			argumentAt
		}: {toEnd?: boolean; argumentAt?: (index: number, value: SameText<T>, start: number, end: number) => void} = {}
	): {args: SameText<T>[]; end: number} | undefined {
		/** @branch TexMatch[run] */
		// (the items of p: a parameter #n, or a token that t must have: ParameterTextTokens; a parameter text has no
		// group, as CheckDefinition stops at it; with toEnd, the end of t, the token that TexToken reads there)
		var items = TikzUtil.parameterTextTokens(p);
		if (toEnd) {
			items = items.concat([{kind: "token", token: {kind: "end", text: "", start: p.length, end: p.length}}]);
		}
		var same = function (a: {kind: string; text: string}, b: TexTok): boolean {
			return a.kind === b.kind && a.text === b.text;
		};
		// (the index after the tokens D at i of t, or undefined where t does not have them there)
		var after = function (D: TexTok[], i: number): number | undefined {
			for (var d of D) {
				var tk = TikzUtil.texToken(t, i);
				if (!same(tk, d)) {
					return undefined;
				}
				i = tk.end;
			}
			return i;
		};
		var args: SameText<T>[] = [];
		var i = 0;
		for (var k = 0; k < items.length; k++) {
			var item = items[k];
			if (item.kind === "group") {
				return undefined;
			}
			var next = items[k + 1];
			// (the form of the item: a token that t must have, or a parameter followed by a parameter or last, or followed
			// by other tokens)
			var form: {kind: "token"; token: TexTok} | {kind: "undelimited" | "delimited"; param: number} =
				item.kind === "token"
					? {kind: "token", token: item.token}
					: {param: item.param, kind: next === undefined || next.kind === "param" ? "undelimited" : "delimited"};
			switch (form.kind) {
				case "token":
					/** @branch TexMatch[case: p のほかのトークン] */
					var end = after([form.token], i);
					if (end === undefined) {
						return undefined;
					}
					i = end;
					break;
				case "undelimited":
					/** @branch TexMatch[case: #n の次が引数か、#n が最後] */
					var a = TikzUtil.texArgument(t, i);
					if (a === undefined) {
						return undefined;
					}
					args[form.param - 1] = a.text;
					argumentAt?.(form.param - 1, a.text, a.from, a.to);
					i = a.end;
					break;
				default:
					/** @branch TexMatch[case: #n の次がほかのトークンの並び D] */
					// (the delimiter: the tokens up to the next parameter, which the items after it read)
					var D: TexTok[] = [];
					for (var m = k + 1; m < items.length; m++) {
						var d = items[m];
						if (d.kind !== "token") {
							break;
						}
						D.push(d.token);
					}
					var j = i;
					while (after(D, j) === undefined) {
						var tk = TikzUtil.texToken(t, j);
						if (tk.kind === "end") {
							return undefined;
						}
						j = tk.end;
					}
					// (its contents and where they are in t, Arg)
					var b = TikzUtil.argumentBounds(t.substring(i, j));
					var g = t.substring(i + b.from, i + b.to) as SameText<T>;
					args[form.param - 1] = g;
					argumentAt?.(form.param - 1, g, i + b.from, i + b.to);
					i = j;
			}
		}
		return {args: args, end: i};
	},

	/**
	 * The index of the brace that closes the brace at i of the TeX code t, or -1 (the escaped braces \{ \} are not
	 * counted).
	 */
	closingBrace: function (t: string, i: number): number {
		var depth = 0;
		for (var j = i; j < t.length; j++) {
			var ch = t.charAt(j);
			if (ch === "\\") {
				j++;
			} else if (ch === "{") {
				depth++;
			} else if (ch === "}") {
				depth--;
				if (depth === 0) {
					return j;
				}
			}
		}
		return -1;
	},

	/**
	 * The length of the TeX code at the start of t that <raw-text>(S) reads: groups that are closed, control sequences
	 * (\ and the letters after it, or \ and one character) and the other characters, up to a }, an opening brace that
	 * is not closed, a \ at the end, or a character of S.
	 */
	rawTextLength: function (t: string, S: string): number {
		var i = 0;
		while (i < t.length) {
			var ch = t.charAt(i);
			if (ch === "{") {
				var close = TikzUtil.closingBrace(t, i);
				if (close < 0) {
					break;
				}
				i = close + 1;
			} else if (ch === "\\") {
				if (i + 1 >= t.length) {
					break;
				}
				var letters = /[A-Za-z]+/y;
				letters.lastIndex = i + 1;
				i = letters.test(t) ? letters.lastIndex : i + 2;
			} else if (ch === "}" || S.indexOf(ch) >= 0) {
				break;
			} else {
				i++;
			}
		}
		return i;
	},

	/**
	 * The places of the character c of the TeX code t outside braces, in order. TeX finds a delimiter of a macro only
	 * outside groups of braces (the escaped braces \{ \} are not counted, as by closingBrace).
	 */
	outsideBraces: function (t: string, c: string): number[] {
		return TikzUtil.placesOutsideBraces(t, function (j) {
			return t.charAt(j) === c;
		});
	},

	/** The place of the last character c of the TeX code t outside braces, or -1. */
	lastOutsideBraces: function (t: string, c: string): number {
		var places = TikzUtil.outsideBraces(t, c);
		return places.length > 0 ? places[places.length - 1] : -1;
	},

	/**
	 * The places j of the tokens of the TeX code t outside braces where at(j) holds, in order (a control sequence is
	 * one token at its backslash; the escaped braces \{ \} are not counted, as by closingBrace).
	 */
	placesOutsideBraces: function (t: string, at: (j: number) => boolean): number[] {
		var depth = 0,
			out: number[] = [];
		for (var j = 0; j < t.length; j++) {
			var ch = t.charAt(j);
			if (depth === 0 && ch !== "{" && ch !== "}" && at(j)) {
				out.push(j);
			}
			if (ch === "\\") {
				j++;
			} else if (ch === "{") {
				depth++;
			} else if (ch === "}") {
				depth--;
			}
		}
		return out;
	},

	/** Whether the TeX code t is one group: a pair of braces around the whole of it (by closingBrace). */
	isGroup: function (t: string): boolean {
		return t.length >= 2 && t.charAt(0) === "{" && TikzUtil.closingBrace(t, 0) === t.length - 1;
	},

	/**
	 * The index of the innermost brace of the TeX code t that is open at i (a group that i is in), or -1 (the escaped
	 * braces \{ \} are not counted, as by closingBrace).
	 */
	enclosingBrace: function (t: string, i: number): number {
		var open: number[] = [];
		for (var j = 0; j < i; j++) {
			var ch = t.charAt(j);
			if (ch === "\\") {
				j++;
			} else if (ch === "{") {
				open.push(j);
			} else if (ch === "}") {
				open.pop();
			}
		}
		return open.length > 0 ? open[open.length - 1] : -1;
	},

	/**
	 * Two pieces of TeX code joined: with a space between them when the first ends with a control word and the
	 * second starts with a letter (otherwise the letters would continue the name of the control word). Two texts of the
	 * input joined are a text of the input.
	 */
	/** @spec JoinTeX */
	joinTeX: function <T extends string>(a: T, b: T): SameText<T> {
		/** @branch JoinTeX[run] */
		// (a control word is a \ and letters, where the \ is not the second character of a control symbol: \\b is the
		// control symbol \\ and the letter b, so an odd count of \ before the letters)
		return (needsTeXSpace(tailAfter(PLAIN, a), b) ? a + " " + b : a + b) as SameText<T>;
	},

	/** Spaced(s): a name with its spaces as TeX and TikZ read them: without white space at its ends, and each run one space. */
	/** @spec Spaced */
	spaced: function <T extends string>(name: T): SameText<T> {
		/** @branch Spaced[run] */
		return TikzUtil.trim(name).replace(/\s+/g, " ") as SameText<T>;
	},

	degToRad: function (d: number): number {
		return (d * Math.PI) / 180;
	},

	radToDeg: function (r: number): number {
		return (r * 180) / Math.PI;
	}
};
