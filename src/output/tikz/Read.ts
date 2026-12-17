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

// The one entry where a value of the AST is used (section 20, WithReadValue): the value that an effect of a key or a
// procedure of the evaluation gets (KeyArg, Readable) is read where it is used (a written value by ReadAt, a whole
// macro by ReadWholeMacro, used in the one level of the evaluation that reads it: Nested of section 17); a value that
// the state keeps is the value as it was given. The readers below make it the kind that the effect uses (a length, a
// number, a name, a text, a color, …).

import {lexTeX} from "../../input/tikz/TexInput.js";
import {notRight, unknownKind} from "../../core/tikz/TikzError.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import type {NoValue, Readable, UseValue} from "../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../input/tikz/TikzParser.js";
import {NameText, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {CodeText, Degrees} from "../../util/tikz/TikzUtil.js";
import type {Color} from "../../util/tikz/Colors.js";
import type {KeyArg, NumberValue, PgfValue, ValuePart} from "./Env.js";
import {readKeyValue, readRequired} from "./Macros.js";
import type {DrawingContext} from "./DrawingContext.js";
import type {TextSizeValue} from "./Repositories.js";

/**
 * WithReadValue(v, use) of section 20: the value v read where it is used (a written value by ReadAt, a whole macro by
 * ReadWholeMacro, each answering by its method using: Kinds), and use of the tree read. The one entry where a value
 * that may hold a macro is used.
 */
export function withReadValue<T extends AST.Parsed, R>(
	context: DrawingContext,
	value: Readable<T>,
	use: UseValue<T, R>
): R;
/** @spec WithReadValue */
export function withReadValue<R>(context: DrawingContext, value: UsedByKind, use: UseValue<never, R>): R {
	/** @branch WithReadValue[run] */
	return value.using(context, use);
}

/**
 * ReadOperand(v) of section 20: the value v read (WithReadValue) before a later step that uses it (AST.ReadValue: a
 * value read first and used later, that step uses the tree read by WithReadValue). The one maker of AST.ReadValue (the
 * steps of a coordinate, ReadCsValue; the controls of a curved to; the color of the text of a decoration; the style of
 * a text mark).
 */
/** @spec ReadOperand */
export function readOperand<T extends AST.Parsed>(context: DrawingContext, v: Readable<T>): AST.ReadValue<T> {
	/** @branch ReadOperand[run] */
	return withReadValue(context, v, (a: T) => new AST.ReadValue(a));
}

/**
 * Part(⟨v, p⟩, use) of section 20: use of the part p of the value v of a state that two keys set (ValuePart): the whole
 * value v as it is (use reads it), or the field p of the value v of the key that sets more (the pattern or the phase of
 * dash, a corner of bounding box, a control of controls), given to use; the result is that of use.
 */
/** @spec Part */
export function part<W, P extends AST.Parsed, K extends keyof P, R>(
	context: DrawingContext,
	d: ValuePart<W, P, K>,
	use: (x: KeyArg<W> | P[K]) => R
): R {
	/** @branch Part[run] */
	return d.kind === "whole"
		? /** @branch Part[if p = 全体] */ use(d.v)
		: /** @branch Part[else of if p = 全体] */ withReadValue<P, R>(context, d.v, (x) => use(x[d.p]));
}

/**
 * Angle(Λ, x): the angle x that the user wrote, in degrees: x itself in degrees, x·180/π in radians (trig format,
 * section 23).
 */
/** @spec Angle */
export function angle(context: DrawingContext, x: number): number {
	return context.env.trigFormat === "rad" ? (x * 180) / Math.PI : x;
}

/**
 * ReadAngle(a): the angle a in degrees: an angle of TikZJax itself (Degrees) is its degrees in either trig format, and
 * an angle that the user wrote is read in the unit of Λ.trigFormat.
 */
/** @spec ReadAngle */
export function readAngle(context: DrawingContext, a: Readable<AST.Expr> | Degrees): number {
	/** @branch ReadAngle[run] */
	if (a.reading === "degrees") {
		/** @branch ReadAngle[if a が TikZJax の角度 x°] */
		return a.x;
	}
	return angle(context, Read.number(context, a));
}

/** A value of any kind, which answers by its method using (the kinds seen as one: WithReadValue). */
interface UsedByKind {
	using<S>(context: DrawingContext, use: UseValue<never, S>): S;
}

/** The word that decides the kind of a value (ValueKind): empty without a value, none for a color. */
function wordOf(context: DrawingContext, x: AST.Text | AST.ColorExpr | AST.PatternValue | NoValue): string | undefined {
	switch (x.kind) {
		case "missing":
			return "";
		case "text":
			return x.text;
		case "pattern value":
			return Read.name(context, x.name);
		case "color":
			return undefined;
		default:
			throw unknownKind(x);
	}
}

export const Read = {
	/** ToNumber of Eval of the value of a key (an expression): its number (section 23). */
	eval: function (context: DrawingContext, v: Readable<AST.Expr>): NumberValue {
		return withReadValue(context, v, (x) => x.value(context));
	},

	/**
	 * Eval of an expression whose value is kept as pgfmath gives it, a number, a text or an array (PgfValue): the value
	 * that a macro gets (section 23: MathSet, evaluate, let's \n, an argument of a declared function, .evaluated).
	 */
	pgfEval: function (context: DrawingContext, v: Readable<AST.Expr>): PgfValue {
		return withReadValue(context, v, (x) => x.pgfValue(context));
	},

	/**
	 * Length(e): a length in pt. A written value and a whole macro are read where they are used (ReadAt,
	 * ReadWholeMacro); a text that TikZJax holds (the value of a macro, a word of a value that it splits) is read by
	 * ReadRequired first (section 20: Read.textExpr).
	 */
	/** @spec Length */
	length: function (context: DrawingContext, e: Readable<AST.Expr>): number {
		/** @branch Length[run] */
		return withReadValue(context, e, (x) => x.value(context).v);
	},

	/** Size(v) of TextBox: an empty value, including an empty macro, removes the length setting. */
	textSize: function (context: DrawingContext, v: TextSizeValue | undefined): number | undefined {
		return v === undefined ? undefined : Read.unlessEmpty(context, v, (e) => Read.length(context, e));
	},

	/** What f reads of the expression of a value of <x-full-or-empty>, an empty macro too: undefined for the empty value. */
	unlessEmpty: function (
		context: DrawingContext,
		v: Readable<AST.Expr | AST.Text<"">>,
		f: (e: AST.Expr) => number
	): number | undefined {
		return withReadValue(context, v, (value) => {
			switch (value.kind) {
				case "text":
					return undefined;
				case "expr":
					return f(value);
				default:
					throw unknownKind(value);
			}
		});
	},

	/** Number(e), as Length. */
	/** @spec Number */
	number: function (context: DrawingContext, e: Readable<AST.Expr>): number {
		/** @branch Number[run] */
		return withReadValue(context, e, (x) => x.value(context).v);
	},

	/**
	 * IntegerValue(P, e): the integer that the expression e, a value of the key P, is: TikZ reads the value as an integer
	 * of TeX, and puts the rest of its text in the picture; here the value is computed as any number, and one that is no
	 * integer is not right (section 38, issue-tex-number-syntax and issue-number-format-integer).
	 */
	/** @spec IntegerValue */
	integerValue: function (context: DrawingContext, key: string, e: Readable<AST.Expr>): number {
		/** @branch IntegerValue[run] */
		const n = Read.number(context, e);
		if (!Number.isInteger(n)) {
			/** @branch IntegerValue[if n が整数でない] */
			throw notRight(key, TikzUtil.num(n));
		}
		return n;
	},

	/**
	 * The expression of a text that TikZJax holds (the value of a macro, a word of a value that it splits, a text of a
	 * value of TikzJax), read by ReadRequired (section 20), for Length and Number.
	 */
	textExpr: function <S extends string>(context: DrawingContext, s: CodeText<S>): AST.Expr {
		return readRequired(context, TikzParser.xFull, lexTeX(UserText.constant(s)).span());
	},

	/**
	 * Count(key, t): the count that the text t of a value of the key is, read by the rule of numbers (<x-full>), an integer
	 * (IntegerValue; the counts of .code n args and of the decorations of shapes; TikZ reads them, and the dimensions of
	 * Dimension, as TeX registers: section 38, issue-tex-number-syntax).
	 */
	/** @spec Count */
	count: function (context: DrawingContext, key: string, t: UserText): number {
		/** @branch Count[run] */
		return Read.integerValue(context, key, readKeyValue(key, TikzParser.xFull, lexTeX(t).span()));
	},

	/** Dimension(key, t): the length that the text t of a value of the key is, read by the rule of lengths (<x-full>). */
	dimension: function (context: DrawingContext, key: string, t: UserText): number {
		return Read.length(context, readKeyValue(key, TikzParser.xFull, lexTeX(t).span()));
	},

	/**
	 * Name(v) (the notation of section 17): the name that v is, a name of the AST (<node-name>, <path-name>, …) or the
	 * text of a name (AST.Text: <table-name>, a word of a value), its parts joined and its spaces as TeX reads them
	 * (Spaced: each run one space, none at the ends). A written value or a whole macro is read where the name is used
	 * (F⟦v⟧ of section 20). The one reading of the names: every place that uses a name reads it here.
	 */
	name: function (context: DrawingContext, v: Readable<AST.Name | AST.Text>): NameText {
		// (a name, a key of a table of names: no text that is read again; a meaning that gives it, \tikzlastnode, writes
		// it from the state, nameRow of Macros.ts)
		return withReadValue(context, v, (x) => {
			switch (x.kind) {
				case "text":
					return TikzUtil.spaced(NameText.input(AST.writtenTextOf(x)));
				case "name":
					return TikzUtil.spaced(NameText.join(...x.parts.toArray()));
				default:
					throw unknownKind(x);
			}
		});
	},

	/**
	 * The value of a key whose rule gives a text that is not a name (AST.Text): <stmts-text> (the code as written, which
	 * Stmts reads where it runs), <raw-text> (a text that a style or a template takes as it is) and <macro-name> (the
	 * name of a macro itself): the text of the input that the parser kept (Read of the value).
	 */
	text: function (context: DrawingContext, v: Readable<AST.Text<UserText>>): UserText {
		return withReadValue(context, v, (x) => x.text);
	},

	/**
	 * ValueKind(v) of section 20: the word none, no value, or another value. A key whose effect depends on this kind
	 * tells it where the key is used, and keeps the value itself for its use.
	 */
	/** @spec ValueKind */
	valueKind: function (
		context: DrawingContext,
		v: Readable<AST.Text | AST.ColorExpr | AST.PatternValue | NoValue>
	): "none" | "missing" | "value" {
		/** @branch ValueKind[run] */
		return withReadValue(context, v, (x) => {
			switch (wordOf(context, x)) {
				case "":
					return "missing";
				case "none":
					return "none";
				default:
					return "value";
			}
		});
	},

	/**
	 * The color of the value v of a key whose kind the key told where it was used (ValueKind), read where the color is
	 * used (draw, fill, the inner line of double, the color and the fill of a tip), or undefined where the value read
	 * then is no color (none, or no value: no color given; the inner line of double without a value too).
	 */
	paint: function (
		context: DrawingContext,
		v: Readable<AST.Text<"none"> | AST.ColorExpr | NoValue>
	): Color | undefined {
		return withReadValue(context, v, (x) => {
			switch (x.kind) {
				case "text":
				case "missing":
					return undefined;
				case "color":
					return x.color(context);
				default:
					throw unknownKind(x);
			}
		});
	},

	/** The word of a key whose value is one of the words of its rule (AST.Text: Read of the value). */
	word: function <W extends string>(context: DrawingContext, v: Readable<AST.Text<W>>): W {
		return withReadValue(context, v, (x) => x.text);
	},

	/** The boolean value of a key whose value is true or false (without a value, its default true: DefaultOf). */
	bool: function (context: DrawingContext, v: Readable<AST.Text<"true" | "false">>): boolean {
		return Read.word(context, v) === "true";
	},

	/** The color of the value of a color key. */
	color: function (context: DrawingContext, v: Readable<AST.ColorExpr>): Color {
		return withReadValue(context, v, (x) => x.color(context));
	},

	/**
	 * Color(v) of a value of <color-or-default> (or of <color-expr>): its color, or none for the default color of the
	 * key (AST.DefaultColor), which the place that uses it decides (section 26).
	 */
	colorOrDefault: function (context: DrawingContext, v: Readable<AST.ColorExpr | AST.DefaultColor>): Color | undefined {
		return withReadValue(context, v, (x) => x.color(context));
	}
};
