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

// The variables and the macros (section 20 of docs/tikz_language_specification.html): the meanings of the names, those
// that the user's definitions give (Λ.V) and the built-in ones, which one procedure looks up (ResolveMeaning), and the
// arguments that a meaning reads (MacroArguments).

import {lexTeX} from "../../input/tikz/TexInput.js";
import {ParseUtil} from "@mathjax/src/js/input/tex/ParseUtil.js";
import {illegalState, recursionError, reportMacroProblem, syntaxError, unknownKind} from "../../core/tikz/TikzError.js";
import {Option} from "../../fp/Option.js";
import {Work} from "../../fp/Work.js";
import {List} from "../../fp/List.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import type {ReadingScope} from "../../input/tikz/TikzNodes.js";
import {LET_VARIABLES, TikzParser, keyValueCapture, readsUnexpanded, ruleOf} from "../../input/tikz/TikzParser.js";
import {Degrees, MadeText, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import {printNumber} from "../../util/tikz/NumberFormat.js";
import type {CodeText, ExpansionText, PointValue} from "../../util/tikz/TikzUtil.js";
import {Code, fieldOf} from "./Env.js";
import {CONCEPT} from "./ColorNames.js";
import {objectIri} from "./Shapes.js";
import {makeMeaningText, openMeaningText} from "./MeaningText.js";
import type {MeaningText} from "./MeaningText.js";
import type {ComputedTextExtent, KeyText, MadeKeyValue} from "./Repositories.js";
import {codeArgument, keyPart, keyText} from "./Repositories.js";
import type {
	DefinitionResult,
	Env,
	EnvField,
	NumberValue,
	KeyArg,
	Meaning,
	MeaningArgs,
	PgfValue,
	ToEnd
} from "./Env.js";
import type {Anchor} from "./NodeShapes.js";
import type {DrawingContext} from "./DrawingContext.js";
import type {Parser} from "../../fp/Parsers.js";

/**
 * A meaning (Meaning of Env.ts) made here, the one module that makes them: the definitions of the user and the rows of
 * the tables of section 20. Its texts (the emit, and the definition of a definition of the user) are MeaningTexts, made
 * here, which only the procedures of rule 5 read.
 */
function meaning(m: Omit<Meaning, symbol>): Meaning {
	return {...m} as Meaning;
}

/** The arguments of a meaning that the parameter text p reads (#1#2, "" for none: MeaningArgs). */
function parameters(p: string): MeaningArgs {
	return {kind: "parameters", text: p};
}

/** The arguments of a built-in meaning that the rule R reads (MeaningArgs). */
function argumentRule(R: () => Parser<string>): MeaningArgs {
	return {kind: "rule", rule: R};
}

/** Whether the meaning m takes no arguments (m.args = "" of the specification: the empty parameter text). */
function withoutArguments(m: Meaning): boolean {
	return m.args.kind === "parameters" && m.args.text === "";
}

/** A replacement that preserves the tokens of the definition preserves their source range. */
function substitutedBody(code: AST.Text<UserText>, args: UserText[]) {
	const text = TikzUtil.macroBody(code.text, args);
	return text === code.text ? code : {text};
}

/**
 * UserMeaning(p, b, d): the meaning of a definition of the user with the parameter text p (#1…#k for a definition with
 * a default d), the body b and the default d of its first argument. With a default, its uses read the parameter text
 * of the inner macro of LaTeX's \newcommand, [#1]#2…#k (latex.ltx 1243-1279): the first argument is delimited by [ ];
 * a use without it reads #2…#k, and the meaning puts its default in its place (DefaultFirst). The meaning keeps the
 * body as TeX keeps it (## for a parameter character) and the default, as texts of a meaning, which MathJaxEdef writes
 * in the definition that it gives MathJax.
 */
/** @spec UserMeaning */
export function userMeaning(p: string, code: AST.Text<UserText>, d: AST.Text<UserText> | undefined): Meaning {
	/** @branch UserMeaning[run] */
	const body = makeMeaningText(code);
	if (d === undefined) {
		/** @branch UserMeaning[if d = ⊥] */
		return meaning({
			args: parameters(p),
			omitted: undefined,
			type: undefined,
			body,
			emit: function (context, a) {
				return makeMeaningText(substitutedBody(code, a));
			}
		});
	}
	var q = p.substring("#1".length);
	return meaning({
		args: parameters("[#1]" + q),
		omitted: {kind: "parameters", text: q},
		type: undefined,
		body,
		default: makeMeaningText(d),
		emit: function (context, a, o) {
			return makeMeaningText(substitutedBody(code, defaultFirst(o, d.text, a)));
		}
	});
}

/** DefaultFirst(o, d, a): the arguments a with the default d as the first argument when the use left it out (o). */
/** @spec DefaultFirst */
function defaultFirst(o: boolean, d: UserText, a: UserText[]): UserText[] {
	/** @branch DefaultFirst[run] */
	if (o) {
		/** @branch DefaultFirst[if o] */
		return [d, ...a];
	}
	return a;
}

/** @spec Fixed */
function fixed(t: MeaningText): Meaning {
	/** @branch Fixed[run] */
	// (t is put as it is: a # in it is no parameter)
	return meaning({
		args: parameters(""),
		omitted: undefined,
		type: undefined,
		emit: function () {
			return t;
		}
	});
}

/** @spec ValueText */
export function valueText(v: number, type: "number" | "length"): MadeText {
	/** @branch ValueText[run] */
	return MadeText.of(type === "number" ? TikzUtil.num(v) : TikzUtil.texNum(v) + "pt");
}

/**
 * PointText(p) of the notation (section 17): the text of the point p, x and y written by the writing (\the\pgf@x,\the\pgf@y
 * by default). Only a text: the point itself stays the value that TikZJax uses.
 */
function pointText(p: PointValue, writing: AST.Writing = "texnum"): MadeText {
	return MadeText.of(AST.written(p.x, writing) + "pt," + AST.written(p.y, writing) + "pt");
}

/**
 * PgfmathText(r) of the notation (section 17): the text of \pgfmathresult of the value r of pgfmath (the text that
 * pgfmath keeps, or TeXNum of the number; a text itself; the items of an array, each in braces, pgfmathparser.code.tex
 * 964-987), with the unit u after it.
 */
export function pgfmathText(r: PgfValue, u: AST.MadeUnit): MadeText {
	switch (r.kind) {
		case "number":
			return MadeText.of((r.t ?? TikzUtil.texNum(r.v)) + u);
		case "text":
			return MadeText.of(r.t + u);
		case "array":
			return MadeText.of(
				r.items
					.map(function (w) {
						return "{" + pgfmathText(w, "") + "}";
					})
					.join("") + u
			);
	}
}

/**
 * PgfmathValue(r): the number that the text of \pgfmathresult of the value r reads back as (PgfmathText): the number
 * that TikZ gives on where it writes \pgfmathresult into a value (radius/.code, the value of let's \n).
 */
/** @spec PgfmathValue */
export function pgfmathValue(r: NumberValue): number {
	/** @branch PgfmathValue[run] */
	return Number(pgfmathText(r, ""));
}

/**
 * A value that a place of section 20 gives a macro (the table of the places that set a meaning): a number or a length
 * (ValueText), the value of an expression (PgfmathText), a text of the input (a variable of \foreach and of plot, a
 * macro of remember), or the IRI of an object of the picture (ObjectIri of section 21, # and its id). Its meaning is
 * Fixed of the text that TikZ writes (valueMeaning).
 */
export type MacroValue =
	| {kind: "number" | "length"; v: number}
	| {kind: "pgfmath"; r: PgfValue}
	| {kind: "text"; t: UserText}
	| {kind: "objectIri"; id: string};

/** The text of ObjectIri(i) of section 21 (Shapes.ts objectIri), the IRI of the object of the local id i. */
function objectIriText(id: string): MadeText {
	return MadeText.of(objectIri(id));
}

/**
 * The meaning of the value x of a place, Fixed of its text. It is no procedure of other modules: they
 * give a name a value through the procedures of their places below, whose parameters are the place (its AST, or the
 * name of a macro of the input) and the typed value, so that no procedure gives a name of its own the text of a value
 * that it computed (test/tikz-design.mjs checks that no other procedure of this module that gives a meaning is
 * exported, MEANING_EXPORTS).
 */
function valueMeaning(x: MacroValue): Meaning {
	switch (x.kind) {
		case "number":
		case "length":
			return fixed(makeMeaningText({text: valueText(x.v, x.kind)}));
		case "pgfmath":
			return fixed(makeMeaningText({text: pgfmathText(x.r, "")}));
		case "text":
			return fixed(makeMeaningText({text: x.t}));
		case "objectIri":
			return fixed(makeMeaningText({text: objectIriText(x.id)}));
		default:
			throw unknownKind(x);
	}
}

/**
 * The commands of pgfmath that give a value (section 23): \pgfmathparse and the commands that set a macro, the command
 * forms of the functions, the commands of the bases and of the random numbers. \pgfmathresult or the macro of m gets x.
 */
export function setMathResult(
	context: DrawingContext,
	m: AST.MathSet | AST.MathCommand | AST.BaseCommand | AST.GenerateRandom | AST.RandomInteger,
	x: Exclude<MacroValue, {kind: "text" | "objectIri"}>
): void {
	context.env.setMeaning(m.macro.getOrElse("\\pgfmathresult"), valueMeaning(x));
}

/** \pgfmathrandomitem (section 23): the macro of m gets the text t of an item of a random list, as written. */
export function setRandomItem(context: DrawingContext, m: AST.RandomItem, t: UserText): void {
	context.env.setMeaning(m.macro.getOrElse("\\pgfmathresult"), valueMeaning({kind: "text", t: t}));
}

/** A variable of \foreach (Assign) and a macro of remember (section 36): the text of an item of the input. */
export function setLoopVariable(context: DrawingContext, name: string, t: UserText): void {
	context.env.setMeaning(name, valueMeaning({kind: "text", t: t}));
}

/** The macro of count (section 36): its counter, a number. */
export function setLoopCount(context: DrawingContext, b: AST.LoopCount, n: number): void {
	context.env.setMeaning(b.m, valueMeaning({kind: "number", v: n}));
}

/** The macro of evaluate (section 36), the variable without as: the value of its expression. */
export function setLoopEvaluate(context: DrawingContext, b: AST.LoopEvaluate, r: PgfValue): void {
	context.env.setMeaning(b.macro.getOrElse(b.v), valueMeaning({kind: "pgfmath", r: r}));
}

/** The variable of plot (the value of variable, a name of the input; section 26): a sample, a number or an item of samples at. */
export function setPlotSample(
	context: DrawingContext,
	variable: string,
	x: {kind: "number"; v: number} | {kind: "text"; t: UserText}
): void {
	context.env.setMeaning(variable, valueMeaning(x));
}

/**
 * An argument of a function that declare function made, in the group of its call (CallDeclared of section 23): the
 * name of the argument written in the declaration gets the text of the value, as TikZ puts \pgfmathresult of the
 * argument for #n in the body (pgfmathfunctions.code.tex 62-104).
 */
export function setFunctionArgument(context: DrawingContext, name: string, r: PgfValue): void {
	context.env.setMeaning(name, valueMeaning({kind: "pgfmath", r: r}));
}

/**
 * The macro of get scope curie and get new resource curie of the RDF engine (a name of the input; section 36, RDF,
 * CurieText): the IRI of the object of the id (ObjectIri), its CURIE (\edef#1{\tikzrdfhashmark…},
 * tikzlibraryrdf.code.tex 49-59). Gives the text, which the engine remembers as issued (Γ.curies).
 */
export function setRdfCurie(context: DrawingContext, name: string, id: string): MadeText {
	context.env.setMeaning(name, valueMeaning({kind: "objectIri", id: id}));
	return objectIriText(id);
}

/**
 * A macro of the numbers of text effects along path (character count, letter total, …: a name of the input; section
 * 32, CharacterNode): the number of the character, as TikZ lets the macro be its number
 * (tikzlibrarydecorations.text.code.tex 391-424).
 */
export function setCharacterNumber(context: DrawingContext, name: string, n: number): void {
	context.env.setMeaning(name, valueMeaning({kind: "number", v: n}));
}

/** The macro of total of name intersections (the value of total, a name of the input; section 35): the number of the intersections. */
export function setIntersectionTotal(context: DrawingContext, total: string, n: number): void {
	context.env.setMeaning(total, valueMeaning({kind: "number", v: n}));
}

/**
 * LetDefinition(l) (section 21, the case of \let of Define): the name gets the meaning of the other name now, looked
 * up once by Γ.meaning (ResolveMeaning in the picture and on the page, TextMeaning in a node text) and copied by
 * FixMeaning; a name without a meaning of the picture is copied by nothing, in the picture as on the page: after
 * \let\ma\alpha, which copies a command of MathJax, \ma keeps in the picture the value it had before, and is a name
 * without a meaning when it had none (section 38, issue-macros-in-picture).
 */
/** @spec LetDefinition */
export function letDefinition(context: DrawingContext, l: AST.Let): DefinitionResult {
	/** @branch LetDefinition[run] */
	var m = fixMeaning(context, context.meaning(l.to));
	if (m === undefined) {
		/** @branch LetDefinition[if m = ⊥] */
		return {kind: "none"};
	}
	return {kind: "defined", name: l.cs, meaning: m, copy: l.to};
}

/**
 * The value that the page gives MathJax for a definition of a macro (PageValue): a declaration with its own body, its
 * parameter text and the default of its first argument; or a meaning without arguments whose text is fixed now, which
 * MathJaxEdef writes (its emit).
 */
export type PageValue =
	| {
			readonly kind: "body";
			readonly params: string;
			readonly body: MeaningText;
			readonly first: MeaningText | undefined;
	  }
	| {readonly kind: "fixed"; readonly meaning: Meaning};

/**
 * PageValue(r) (section 21): how the page gives MathJax the definition r of a macro that TikZJax made, decided once:
 * a declaration with its own body (\def, \newcommand, \edef expanded: body), or a meaning without arguments whose text
 * is fixed (a computed value, a text that \let fixed: fixed). A meaning that takes its arguments by a rule or is a
 * register (the built-in meanings \pgfkeysvalueof, \pgflinewidth, \year …) has no value outside of a picture: its \let
 * on the page is not usable there (section 38, issue-let-builtin-page).
 */
/** @spec PageValue */
export function pageValue(r: Extract<DefinitionResult, {kind: "defined"}>): PageValue {
	/** @branch PageValue[run] */
	var m = r.meaning;
	if (m.body !== undefined && m.args.kind === "parameters") {
		/** @branch PageValue[if r.meaning.body ≠ ⊥] */
		return {kind: "body", params: m.args.text, body: m.body, first: m.default};
	}
	if (withoutArguments(m) && m.type === undefined) {
		/** @branch PageValue[if r.meaning.args = "" and r.meaning.type = ⊥] */
		return {kind: "fixed", meaning: m};
	}
	throw reportMacroProblem(r.copy ?? r.name, "not usable at this place");
}

/**
 * FixMeaning(m) (section 21): the meaning that \let copies. It is a procedure of this module, which makes the meanings:
 * a text without arguments is its text now, as the \let of TeX copies the body of a macro now (\let\saved\tikzlastnode);
 * a number, a length and a meaning with an argument are the meaning itself, the same register (section 38,
 * issue-let-builtin-text).
 */
/** @spec FixMeaning */
function fixMeaning(context: DrawingContext, m: Meaning | undefined): Meaning | undefined {
	/** @branch FixMeaning[run] */
	if (m !== undefined && withoutArguments(m) && m.type === undefined) {
		/** @branch FixMeaning[if m ≠ ⊥ and m.args = "" and m.type = ⊥] */
		Work.expansions++;
		return fixed(m.emit(context, [], false));
	}
	return m;
}

/**
 * SetLetMeanings(L): the row of let (section 24) in the table of the places that set a meaning: the macros \p, \x, \y,
 * \n, whose argument is a register (<let-reg>), each putting the value of the register in L (LetValues). It is the
 * procedure of the place of the let operation, whose names are those of let (LET_VARIABLES), not names of its caller.
 */
/** @spec SetLetMeanings */
export function setLetMeanings(context: DrawingContext, L: LetValues): void {
	/** @branch SetLetMeanings[run] */
	LET_VARIABLES.forEach(function (c) {
		// (the argument is a register, <let-reg>; a register that is no variable of let is undefined: section 38,
		// issue-let-x)
		context.env.setMeaning(
			c,
			meaning({
				args: argumentRule(TikzParser.letReg),
				omitted: undefined,
				type: undefined,
				emit: function (_, a) {
					var t = L.get(c + a[0]);
					if (t !== undefined) {
						/** @branch SetLetMeanings[if (c, a) ∈ L] */
						return makeMeaningText({text: t});
					} else {
						/** @branch SetLetMeanings[else of if (c, a) ∈ L] */
						throw reportMacroProblem(c + a[0], "undefined");
					}
				}
			})
		);
	});
}

/**
 * CurrentNameText: the text of \pgfkeyscurrentname, the name of the key in use in the state (the part of its full name
 * after the last / outside braces, \pgfkeys@split@path), which a procedure of the unknown keys reads as code where the
 * name decides what the key is (a color expression, an arrow specification: /tikz/.unknown, tikz.code.tex 1654-1687;
 * /pgf/arrow keys/.unknown, pgfcorearrows.code.tex 522-537; the options of the edges of a graph). The key in use is the
 * one that WithDefault uses (Keys.current).
 */
/** @spec CurrentNameText */
export function currentNameText(env: Env): UserText {
	/** @branch CurrentNameText[run] */
	var key = env.currentKey;
	if (key === undefined) {
		throw illegalState("the name of the key in use is read outside of a key");
	}
	return UserText.of(key.substring(TikzUtil.lastOutsideBraces(key, "/") + 1));
}

/** The values of the variables of let: the texts of the macros of let (\p, \x, \y, \n) with their registers (\p1). */
export type LetValues = ReadonlyMap<string, MadeText>;

/** A value of a variable of let: a point (\p), a length (\x, \y), or the value of an expression with its unit (\n). */
export type LetValue =
	| {kind: "point"; p: PointValue}
	| {kind: "length"; v: number}
	| {kind: "pgfmath"; r: PgfValue; unit: AST.MadeUnit};

/**
 * L with the variables (the macro, the register, the value) set to the texts that TikZ gives them: PointText, ValueText
 * of a length, PgfmathText with the unit (tikzlibrarycalc.code.tex 59-74).
 */
export function withLetValues(L: LetValues, vars: [string, string, LetValue][]): LetValues {
	var out = new Map(L);
	vars.forEach(function (v) {
		var x = v[2];
		out.set(
			v[0] + v[1],
			x.kind === "point" ? pointText(x.p) : x.kind === "length" ? valueText(x.v, "length") : pgfmathText(x.r, x.unit)
		);
	});
	return out;
}

/** The text of an anchor after the name of a node: its name, or its angle by Num (\tikz@@to@or@edge@coordinate). */
function anchorText(a: Anchor): string {
	switch (a.kind) {
		case "named":
			return a.name;
		case "angle":
			return TikzUtil.num(a.angle);
		default:
			throw unknownKind(a);
	}
}

/**
 * EndText(e): the text of an end of a to (\tikztostart, \tikztotarget): the target as written, the name of a node and
 * its anchor after a ".", an angle by Num, as TikZ writes them (\tikz@@to@or@edge@coordinate), or the point by
 * PointText.
 */
/** @spec EndText */
function endText(e: ToEnd): ExpansionText {
	/** @branch EndText[run] */
	switch (e.kind) {
		case "text":
			/** @branch EndText[case e: text] */
			return e.text;
		case "node":
			/** @branch EndText[case e: node] */
			return MadeText.of(e.ref.name + (e.anchor === undefined ? "" : "." + anchorText(e.anchor)));
		case "point":
			/** @branch EndText[case e: point] */
			return pointText(e.p);
		default:
			throw unknownKind(e);
	}
}

/**
 * A value that TikZJax computed, given to a key (⟨e⟩ of ⟪c⟫ in a key value, section 17): the AST that the rule of the
 * key gives for it or a text extent setting, and its text as TikZ writes the value (its numbers by
 * Num, by TeXNum where TikZ writes them with \the, or by SciNum where TikZ gives a float of the fpu), which only the expansion puts into a text (MadeText: \pgfkeysvalueof,
 * and a code of the user that replaced the code of the key, which takes the text: CodeValue of Keys). Both are made here
 * from the value itself, as the meanings write the values that TikZ gives as texts: no AST is written back as a text.
 */
export type Made<V extends MadeKeyValue["value"] = MadeKeyValue["value"]> = MadeKeyValue<V>;

/** The values that TikZJax computes, given to keys (Made). */
export const Made = {
	// (⟪⟨x⟩u⟫: a number or a length)
	number: function (x: number, u: AST.MadeUnit = "", write: AST.Writing = "num"): Made<AST.Expr> {
		return {kind: "made", value: AST.numberExpr(x, u), text: MadeText.of(AST.written(x, write) + u)};
	},
	// (x°: the angle of TikZJax itself of x degrees, Degrees, which a key of an angle reads as x degrees in any trig
	// format: ReadAngle; its text, which a code of the user that replaced the code of the key takes, is the number)
	angle: function (x: number): Made<Degrees> {
		return {kind: "made", value: Degrees.of(x), text: Made.number(x).text};
	},
	// (a length that reads an extent of the text box when the node assigns its dimensions)
	textExtent: function (offset: number, scale: number, extent: "h" | "d"): Made<ComputedTextExtent> {
		const register = extent === "h" ? "\\the\\ht" : "\\dp";
		const coefficient = scale === 1 ? "" : String(scale).replace(/^0\./, ".");
		return {
			kind: "made",
			value: {reading: "text-extent", evaluate: (_read, box) => offset - scale * box[extent]},
			text: MadeText.of(AST.written(offset, "texnum") + "pt-" + coefficient + register + "\\pgfnodeparttextbox")
		};
	},
	// (⟪(⟨p.x⟩pt,⟨p.y⟩pt)⟫: a point of the canvas, not rounded; its text written by the writing)
	point: function (p: PointValue, write: AST.Writing = "num"): Made<AST.CoordExpr> {
		return {
			kind: "made",
			value: AST.pointCoord(p),
			text: MadeText.of("(" + pointText(p, write) + ")")
		};
	},
	// (a name made of its parts, each a constant or a text of the input)
	name: function <S extends string>(...parts: CodeText<S>[]): Made<AST.Name> {
		return {kind: "made", value: new AST.Name(List.fromArray<string>(parts)), text: MadeText.of(parts.join(""))};
	},
	// (⟪⟨CONCEPT⟩⟫: the concept color of mindmap, a color of the state whose name the input cannot write; TikZ writes
	// the macro of the color, \tikz@concept@color, tikzlibrarymindmap.code.tex 245)
	concept: function (): Made<AST.ColorExpr> {
		return {
			kind: "made",
			value: new AST.ColorExpr(List.empty, CONCEPT, List.empty, Option.empty),
			text: MadeText.of("tikz@concept@color")
		};
	}
};

/**
 * MadeText(v): the text that \pgfkeysvalueof puts for the value v of a key (KeyValueText, the emit of its meaning): a
 * text itself, and the text of a value that TikZJax computed (Made), which the expansion puts into the text it expands;
 * both kinds hold their texts in the field text.
 */
/** @spec MadeText */
export function madeText(v: KeyText | Made): ExpansionText {
	/** @branch MadeText[run] */
	return v.text;
}

/** @spec RegisterText */
export function registerText(env: Env, g: Meaning): MadeText {
	/** @branch RegisterText[run] */
	if (g.type === undefined || g.value === undefined) {
		throw reportMacroProblem("\\the", "not usable at this place");
	}
	return valueText(g.value(env), g.type);
}

/**
 * The meaning of a register of TikZ, PGF or TeX (a number or a length) whose value value(Λ) is read where it is used,
 * as the register is (\let\w\pgflinewidth is the same register).
 */
function register(type: "number" | "length", value: (env: Env) => number): Meaning {
	return meaning({
		args: parameters(""),
		omitted: undefined,
		type: type,
		value: value,
		emit: function (context) {
			return makeMeaningText({text: valueText(value(context.env), type)});
		}
	});
}

/** A row of a register: its meaning where the state has its value, none elsewhere. */
function registerRow(
	type: "number" | "length",
	value: (env: Env) => number | undefined
): (env: Env) => Meaning | undefined {
	var m = register(type, function (env) {
		return value(env) as number;
	});
	return function (env) {
		return value(env) === undefined ? undefined : m;
	};
}

/** A row of a text: the text of the state now (Fixed), none where the state has none. */
function textRow(text: (env: Env) => ExpansionText | undefined): (env: Env) => Meaning | undefined {
	return function (env) {
		var t = text(env);
		// (the text of the state is the value of the built-in meaning, read where the name is expanded)
		return t === undefined ? undefined : fixed(makeMeaningText({text: t}));
	};
}

/**
 * A row of a name: the text of the name that the field f of the state holds now (Fixed), none where the state has none:
 * the node made last, the parent and the child of a tree, the suggested name of a day of a calendar. A name is the key
 * of a table (the nodes), which TikZ keeps as the text of a macro.
 */
function nameRow(
	name: EnvField<"lastNodeName" | "treeParent" | "treeChild" | "dayName">
): (env: Env) => Meaning | undefined {
	var f = fieldOf(name);
	return function (env) {
		var n = env[f];
		return n === undefined ? undefined : fixed(makeMeaningText({text: MadeText.of(n)}));
	};
}

/** A row of a point: the meaning of the point of the state now (PointText), none where the state has none. */
function pointRow(point: (env: Env) => PointValue | undefined): (env: Env) => Meaning | undefined {
	return function (env) {
		var p = point(env);
		return p === undefined ? undefined : fixed(makeMeaningText({text: pointText(p)}));
	};
}

/** KeyValueText(a), which Keys gives (defineKeyValueText: Keys reads the keys, and imports this module). */
var keyValueTextOf: ((context: DrawingContext, a: UserText) => ExpansionText) | undefined = undefined;

/** The meaning of \pgfkeysvalueof: its argument is a <tex-argument>, and it puts the value of that key. */
const keyValueMeaning: Meaning = meaning({
	args: argumentRule(TikzParser.texArgument),
	omitted: undefined,
	type: undefined,
	emit: function (context: DrawingContext, a: UserText[]) {
		if (keyValueTextOf === undefined) {
			throw illegalState("KeyValueText is not given");
		}
		return makeMeaningText({text: keyValueTextOf(context, a[0])});
	}
});

/**
 * MathArgument(a), which Keys gives (defineMathArgument: reading a value, WithReadValue, imports this module): the
 * number of the argument a of a command of pgfmath, read as the expression of \pgfmathparse (<math-arg>).
 */
var mathArgumentOf: ((context: DrawingContext, a: UserText) => number) | undefined = undefined;

/**
 * \pgfmathprintnumber{x}: the number x, read as the expression of \pgfmathparse (MathArgument: its macros with their
 * values), in the default format (PrintedText).
 */
const printNumberMeaning: Meaning = meaning({
	args: argumentRule(TikzParser.texArgument),
	omitted: undefined,
	type: undefined,
	emit: function (context: DrawingContext, a: UserText[]) {
		if (mathArgumentOf === undefined) {
			throw illegalState("MathArgument is not given");
		}
		return makeMeaningText({text: printedText(mathArgumentOf(context, a[0]))});
	}
});

/**
 * PrintedText(x): the text that \pgfmathprintnumber puts for the number x in its default format (PrintNumber), TeX
 * code of math in \ensuremath, as TikZ puts it (\pgfutilensuremath, pgfmathfloat.code.tex 1646-1653): math in both
 * modes, wherever the text is put (TikZJax gives MathJax \ensuremath: TextCommands.ensureMath).
 */
/** @spec PrintedText */
function printedText(x: number): MadeText {
	/** @branch PrintedText[run] */
	return MadeText.of("\\ensuremath{" + printNumber(x) + "}");
}

/** The date on which the picture is drawn (\year, \month, \day). */
function today(): Date {
	return new Date();
}

/**
 * KeptText(v, text): the text of the value v that the state keeps, as TikZ stores it in the macro of its name: a value
 * not read yet (a written value, a whole macro) is its text as written, which is expanded where the name is expanded;
 * a value of the AST is text of it. Each kind answers by its method keptText.
 */
/** @spec KeptText */
function keptText<T extends AST.Parsed>(v: KeyArg<T>, text: (x: T) => UserText): UserText {
	/** @branch KeptText[run] */
	return v.keptText(text);
}

/**
 * KeyListText(l): the text of the key list l as pgfkeys reads it back (\tikzpictextoptions): its items, each its name
 * and its value as written in braces (a quote its text in braces and its rest), joined by commas.
 */
/** @spec KeyListText */
function keyListText(l: AST.KeyList): UserText {
	/** @branch KeyListText[run] */
	return UserText.of(
		l.items
			.toArray()
			.map(function (o) {
				return o.isSome() ? o.get.itemText() : "";
			})
			.join(",")
	);
}

/**
 * The built-in meanings (section 20, the table of the built-in meanings): for each name, its meaning in the state Λ,
 * or undefined where the state gives it none (\tikztostart out of a to).
 */
const BUILTIN_MEANINGS: Record<string, (env: Env) => Meaning | undefined> = {
	"\\tikzlastnode": nameRow("lastNodeName"),
	"\\tikztostart": textRow(function (env) {
		return env.toStart === undefined ? undefined : endText(env.toStart);
	}),
	"\\tikztotarget": textRow(function (env) {
		return env.toTarget === undefined ? undefined : endText(env.toTarget);
	}),
	"\\tikzinputsegmentfirst": pointRow(function (env) {
		return env.inputSegment?.first;
	}),
	"\\tikzinputsegmentlast": pointRow(function (env) {
		return env.inputSegment?.last;
	}),
	"\\tikzinputsegmentsupporta": pointRow(function (env) {
		return env.inputSegment?.supporta;
	}),
	"\\tikzinputsegmentsupportb": pointRow(function (env) {
		return env.inputSegment?.supportb;
	}),
	"\\tikzparentnode": nameRow("treeParent"),
	"\\tikzchildnode": nameRow("treeChild"),
	"\\tikznumberofchildren": registerRow("number", function (env) {
		return env.childCount;
	}),
	"\\tikznumberofcurrentchild": registerRow("number", function (env) {
		return env.childIndex;
	}),
	"\\tikztreelevel": registerRow("number", function (env) {
		return env.treeLevel;
	}),
	// (no pic text is the empty text: TikZJax does not compare \tikzpictext with \relax, it reads Λ.picText)
	"\\tikzpictext": textRow(function (env) {
		return env.picText === undefined ? UserText.constant("") : keptText(env.picText, (t) => t.writtenText());
	}),
	"\\tikzpictextoptions": textRow(function (env) {
		return keptText(env.picTextOptions, keyListText);
	}),
	"\\pgfmatrixcurrentrow": registerRow("number", function (env) {
		return env.matrixRow;
	}),
	"\\pgfmatrixcurrentcolumn": registerRow("number", function (env) {
		return env.matrixColumn;
	}),
	"\\pgfcalendarsuggestedname": nameRow("dayName"),
	// (the text of the month as written: \% makes the date of the day now when the node text is read)
	"\\tikzmonthtext": textRow(function (env) {
		return keptText(env.monthText, (t) => t.writtenText());
	}),
	"\\pgflinewidth": registerRow("length", function (env) {
		return env.lw;
	}),
	// (the old name of the register of the amplitude of the decorations, \pgfdecorationsegmentamplitude:
	// pgfmoduledecorations.code.tex 2176)
	"\\pgfsnakesegmentamplitude": registerRow("length", function (env) {
		return env.decoAmplitude;
	}),
	"\\year": registerRow("number", function () {
		return today().getFullYear();
	}),
	"\\month": registerRow("number", function () {
		return today().getMonth() + 1;
	}),
	"\\day": registerRow("number", function () {
		return today().getDate();
	}),
	"\\pgfkeysvalueof": function () {
		return keyValueMeaning;
	},
	"\\pgfmathprintnumber": function () {
		return printNumberMeaning;
	}
};

/** Keys gives KeyValueText (the meaning of \pgfkeysvalueof reads the keys). */
export function defineKeyValueText(f: (context: DrawingContext, a: UserText) => ExpansionText): void {
	keyValueTextOf = f;
}

/** Keys gives MathArgument (the meaning of \pgfmathprintnumber reads a value with WithReadValue). */
export function defineMathArgument(f: (context: DrawingContext, a: UserText) => number): void {
	mathArgumentOf = f;
}

/** @spec ResolveMeaning */
export function resolveMeaning(env: Env, n: string): Meaning | undefined {
	// (the definition of the scope first: a built-in name that the user defines again is that definition to the end of
	// the group; macro-design.md, rule 4)
	/** @branch ResolveMeaning[run] */
	var m = TikzUtil.lookup(env.V, n);
	if (m !== undefined) {
		/** @branch ResolveMeaning[if n ∈ Λ.V] */
		return m;
	}
	// (a name of the page: the meaning attached to the definition of it that MathJax has now)
	var shared = env.names?.meaning(n);
	if (shared !== undefined) {
		/** @branch ResolveMeaning[if SharedMeaning(n) ≠ ⊥] */
		return shared;
	}
	var row = TikzUtil.lookup(BUILTIN_MEANINGS, n);
	if (row !== undefined) {
		/** @branch ResolveMeaning[if n が上の「組み込みの意味」の表の名前で、表がその時点の値を決める] */
		// (the row gives the meaning, or none where it has no value now)
		return row(env);
	}
	return undefined;
}

/**
 * The number that a text ends with, which multiplies a length meaning after it (the rule of the coefficients: a
 * decimal, then spaces; before it no letter, digit or \; a sign before it stays as an operator).
 */
const COEFFICIENT = /(^|[^A-Za-z0-9\\])(\d+(?:\.\d+)?|\.\d+)\s*$/;

/**
 * ExpandedText(t): expand the retained tokens of a foreach bound, with their spaces as TeX reads them.
 */
/** @spec ExpandedText */
export function expandedText(context: DrawingContext, t: UserText): UserText {
	/** @branch ExpandedText[run] */
	return TikzUtil.spaced(expandTokens(context, t));
}

/**
 * ExpandTokens(s, asked): the TeX code s with its macros expanded, as \edef does: the text of each meaning (a number or
 * a length is its value; the names looked up by Γ.meaning), read again with the text after it; a name without a meaning
 * stays as written.
 * \noexpand keeps the next token where the user asked for expansion (asked: the body of \edef, the value of
 * .expanded), and is not usable elsewhere; \the is usable before a number or a length only. The groups are read with
 * a stack of their own, not with that of JavaScript (section 39, policy-macro-recursion). The value of a meaning may
 * be the text of a computed value (MadeText), which becomes a part of the text here, as TeX puts the text of a
 * register: only where the user wrote the name of such a meaning (the meanings are made in Macros.ts only).
 */
/** @spec ExpandTokens */
export function expandTokens(context: DrawingContext, s: UserText, asked: boolean = false): UserText {
	/** @branch ExpandTokens[run] */
	// (the names looked up as the place looks them up: ResolveMeaning, or TextMeaning in a text of a node: Γ.meaning)
	const meaning = context.meaning;
	// (the expansions of macros in the text, counted up to the option maxMacros of MathJax, as a parser of MathJax counts
	// those of its text: section 39, policy-macro-recursion)
	var count = 0;
	// (the groups being read, the outermost first: the text before each, the text after it, and whether it is closed)
	var groups: {out: string; rest: UserText; closed: boolean}[] = [];
	var out = "";
	for (;;) {
		if (s === "") {
			var g = groups.pop();
			if (g === undefined) {
				return UserText.of(out);
			}
			out = g.out + "{" + out + (g.closed ? "}" : "");
			s = g.rest;
			continue;
		}
		var tk = TikzUtil.texToken(s, 0);
		var rest = UserText.of(s.substring(tk.end));
		var cs = tk.kind === "cs" ? tk.text : undefined;
		var next = TikzUtil.texToken(rest, 0);
		var reg = cs === "\\the" && next.kind === "cs" ? meaning(next.text) : undefined;
		var m = cs !== undefined && cs !== "\\noexpand" && cs !== "\\the" ? meaning(cs) : undefined;
		// (the case of the token x: the cases of the specification, in their order)
		var x =
			cs === "\\noexpand"
				? "noexpand"
				: cs === "\\the"
					? reg !== undefined && reg.type !== undefined
						? "the"
						: "the alone"
					: m !== undefined
						? "meaning"
						: tk.kind === "group"
							? "group"
							: "other";
		switch (x) {
			case "noexpand":
				/** @branch ExpandTokens[case x: \noexpand と次のトークン y] */
				if (!asked) {
					/** @branch ExpandTokens[if not asked] */
					throw reportMacroProblem("\\noexpand", "not usable at this place");
				}
				// (the next token as it is: \noexpand\x in the body of \edef)
				out = TikzUtil.joinTeX(out, next.kind === "group" ? rest.substring(0, next.end) : next.text);
				s = UserText.of(rest.substring(next.end));
				break;
			case "the":
				/** @branch ExpandTokens[case x: \the と、meaning の型が数か長さの次の名前 g] */
				out = TikzUtil.joinTeX(out, registerText(context.env, reg as Meaning));
				s = UserText.of(rest.substring(next.end));
				break;
			case "the alone":
				/** @branch ExpandTokens[case x: \the と、ほかのトークンか終わり] */
				throw reportMacroProblem("\\the", "not usable at this place");
			case "meaning":
				/** @branch ExpandTokens[case x: 制御綴り c で meaning(c) = m ≠ ⊥] */
				var u = m as Meaning;
				var a = macroArguments(tk.text, u, UserText.of(s.substring(tk.text.length)));
				Work.expansions++;
				var body = u.emit(context, a.args, a.omitted);
				var k = u.type === "length" && u.value !== undefined ? COEFFICIENT.exec(out) : null;
				var scaled: MadeText | undefined = undefined;
				if (k !== null) {
					/** @branch ExpandTokens[if m.type が長さで、out が係数の数 n で終わる] */
					// (a number before a length is one length, that number times it: .5\pgflinewidth)
					out = out.substring(0, k.index + k[1].length);
					scaled = valueText(Number(k[2]) * u.value!(context.env), "length");
				}
				count++;
				if (count > context.typesetter.maxMacros()) {
					/** @branch ExpandTokens[if c > MathJax の maxMacros] */
					throw recursionError();
				}
				// (the value read on with the text after it, joined by the TeX input of MathJax, with its limit maxBuffer)
				s = UserText.of(ParseUtil.addArgs(context.typesetter.joiningParser, scaled ?? openMeaningText(body), a.rest));
				break;
			case "group":
				/** @branch ExpandTokens[case x: '{' u '}'] */
				groups.push({out: out, rest: rest, closed: tk.end <= s.length});
				out = "";
				s = UserText.of(tk.text);
				break;
			default:
				/** @branch ExpandTokens[case x: ほか] */
				// (a name without a meaning stays as written: the rule that reads it gives SyntaxError)
				out = tk.kind === "space" ? out + " " : TikzUtil.joinTeX(out, tk.text);
				s = rest;
		}
	}
}

/**
 * ReadAt(v): a written value v, its whole text expanded (as \edef) and read again by the rule of its place
 * (ReadRequired), the errors naming its key (WithReadValue calls it for the written values alone).
 */
/** @spec ReadAt */
export function readAt<T>(context: DrawingContext, v: AST.WrittenValue<T>): T {
	/** @branch ReadAt[run] */
	return readRequired(context, v.rule, v.t.span.withText(expandTokens(context, v.t.writtenText())), keyOf(v.key));
}

/**
 * ReadWholeMacro(u, f): the value of the macro u, written alone at its place, expanded once and read by the rule of the
 * place, then f of it, while the name is in use (a whole macro in itself is the recursion error of MathJax). The whole
 * value of a key is read again by the procedure that reads a value written there (ReadKeyValue: the same rule, empty
 * value and errors), so that a whole macro means what its value means written, for every key; there a number or a
 * length is its value, and at the places of the pieces of the picture it is not usable. The value at another place is
 * read as a value too: what its rule does not read is NotRight (of the key that holds it, if any).
 */
/** @spec ReadWholeMacro */
export function readWholeMacro<T extends AST.KeyValueShape, S>(
	context: DrawingContext,
	u: AST.WholeMacro<T>,
	f: (a: AST.Captured<T> | AST.WholeMacro<T>) => S
): S {
	/** @branch ReadWholeMacro[run] */
	var P = keyOf(u.key);
	// (the whole value of a key, as its maker tells: TryReadKeyValue; <whole-macro> and <open-call> make the others)
	var whole = u.place === "whole value";
	// (a call with arguments is written at every place but the list of \foreach, the place "list" of <whole-macro>)
	const calls = u.place !== "list";
	const open = u.stoppedCall();
	// (the whole value of a key that begins with a name without a meaning: the name takes no arguments; ExpandTokens
	// reads \the\pgflinewidth, and an undefined name is the error of the value written, below)
	const bare = whole && open !== undefined && context.meaning(u.name) === undefined;
	const c = bare
		? /** @branch ReadWholeMacro[if bare] */ undefined
		: /** @branch ReadWholeMacro[else of if bare] */ readCall(context, u.name, u.argumentText() ?? emptyIf(calls));
	if (whole && (c === undefined || !blank(c.next))) {
		/** @branch ReadWholeMacro[if whole and Trim(next) ≠ ""] */
		// (a whole value whose call does not take all of it is the value as written, TryReadKeyValue)
		const w = writtenKeyValue(P!, u.rule, open!.readRange);
		if (w === undefined) {
			/** @branch ReadWholeMacro[if w = ⊥] */
			// (a value that its rule does not read is the error of the value, its names looked up now: mark=\nomk{.5})
			throw keyValueError(P!, u.rule, open!.readRange, function (n) {
				return context.meaning(n) !== undefined;
			});
		}
		return f(w);
	}
	if (c === undefined) {
		throw illegalState("a call read without its definition");
	}
	const m = c.meaning;
	const call = u.call();
	if (call !== undefined && (m.type !== undefined || !blank(c.next))) {
		/** @branch ReadWholeMacro[if u が AST.MacroCall and (m.type ≠ ⊥ or Trim(next) ≠ "")] */
		// (a call that is a part of a coordinate: the coordinate as written, read by the rule of its parts)
		return f(call.written());
	}
	if (m.type !== undefined && !whole) {
		/** @branch ReadWholeMacro[if m.type ≠ ⊥ and not whole] */
		// (a number or a length is the value of a key; no element nor point)
		throw reportMacroProblem(u.name, "not usable at this place");
	}
	// (the text of the meaning, put in place of the macro: an expansion, which puts the text of a computed value too)
	Work.expansions++;
	const v = openMeaningText(m.emit(context, c.args, c.omitted), "range");
	var a = whole
		? /** @branch ReadWholeMacro[if whole] */ readKeyValue(P!, u.rule, keyValuePart(v))
		: /** @branch ReadWholeMacro[else of if whole] */ Code.read(u.rule, v, {key: P, rule: u.rule, text: v});
	const around = context.inValue;
	// (the name in use: the macro, and the argument of a built-in meaning that a rule reads, which names what the value
	// is of: \pgfkeysvalueof{k} puts the macro of the key k, \csname pgfk@k\endcsname, pgfkeys.code.tex 194, so that a
	// key whose value is another key's is read, and a key that reaches itself stops)
	const named = usedName(u.name, m.args.kind === "rule" ? c.args : []);
	const r = inUse(context, "whole macro", named, function () {
		// (the open calls in the value are read in it, a level of its own: the levels of the value read the text after
		// them, and what is left at its end is an error of the value, EndReading)
		context.inValue = true;
		try {
			return context.level(function () {
				const y = f(a);
				context.endReading();
				return y;
			});
		} finally {
			context.inValue = around;
		}
	});
	const s = u.stoppedCall();
	if (s !== undefined) {
		/** @branch ReadWholeMacro[if u が AST.OpenCall] */
		// (an open call: the level around it reads the text after its arguments, OpenRest; none for a call that its
		// delimiters close, <coord-call>)
		context.callRest = callRestOf(context, s, c.next!);
	}
	return r;
}

/**
 * CallRestOf(u, next): the text next after the arguments of the open call u, which the level around reads, with the
 * value that the call is read in, its reading, which an error of that text names: the value of a key (whose reading
 * ends with that level, Level), or the value of a whole macro; a call in the picture is in no value, and its error
 * shows where.
 */
/** @spec CallRestOf */
function callRestOf(context: DrawingContext, u: AST.OpenCall, next: AST.SourceSpan): CallRest {
	/** @branch CallRestOf[run] */
	const P = keyOf(u.key);
	if (P !== undefined || context.inValue) {
		/** @branch CallRestOf[if P ≠ ⊥ or Γ.inValue] */
		return {span: next, value: {key: P, rule: u.rule, text: u.readRange}};
	}
	return {span: next, value: undefined};
}

/**
 * PassCall(u): the text after the arguments of the open call u is left to the level around (Γ.callRest), where the
 * call is not read as a value there (the item of a node foreach of no rounds, and the at of an object, which gives its
 * text to the key at: PlacementItem): its definition at this time reads the arguments (ReadCall), so that the reading
 * goes on after them, as where the value is used. It returns that text, whose start ends the call.
 */
/** @spec PassCall */
export function passCall<T>(context: DrawingContext, u: AST.OpenCall<T>): AST.SourceSpan {
	/** @branch PassCall[run] */
	const next = readCall(context, u.name, u.argumentText()).next!;
	context.callRest = callRestOf(context, u, next);
	return next;
}

/**
 * The text after a macro written alone, which its arguments are read from: the empty text where a call with arguments
 * is written (calls), and none in the list of \foreach (ReadCall).
 */
function emptyIf(calls: boolean): "" | undefined {
	return calls ? "" : undefined;
}

/** Whether a text after a call is empty but for white space (none: a macro written alone, ReadCall). */
function blank(s: AST.SourceSpan | undefined): boolean {
	return s === undefined || TikzUtil.trim(s.text) === "";
}

/**
 * ReadCall(n, t): the meaning of the macro n and the arguments that it reads from the text t after it (MacroArguments),
 * and the range of the text after the arguments, the place where the reading goes on. A macro written alone has t by
 * its place: t = "" where a call with arguments is written (the whole value of a key; the place "place" of
 * <whole-macro>: the whole content of the parentheses of a coordinate and the name of a coordinate system), from which
 * it reads its arguments (missing arguments are the error of MacroArguments, as in \m{1} and 2*\m); t = ⊥ in the list
 * of \foreach (the place "list" of <whole-macro>), where it reads no argument, but the first argument that may be
 * omitted, which it omits.
 */
/** @spec ReadCall */
function readCall(
	context: DrawingContext,
	n: string,
	t: AST.SourceSpan | "" | undefined
): {meaning: Meaning; args: UserText[]; omitted: boolean; next: AST.SourceSpan | undefined} {
	/** @branch ReadCall[run] */
	var m = context.meaning(n);
	if (m === undefined) {
		/** @branch ReadCall[if m = ⊥] */
		throw reportMacroProblem(n, "undefined");
	}
	if (t === undefined || t === "") {
		/** @branch ReadCall[if t = ⊥ or t = ""] */
		if (t === undefined) {
			/** @branch ReadCall[if t = ⊥] */
			const omits = m.args.kind === "parameters" && m.args.text !== "" && m.omitted?.text === "";
			if (!withoutArguments(m) && !omits) {
				/** @branch ReadCall[if m.args ≠ "" and not omits] */
				throw reportMacroProblem(n, "not usable at this place");
			}
		}
		const a = macroArguments(n, m, UserText.constant(""));
		return {meaning: m, args: a.args, omitted: a.omitted, next: undefined};
	}
	var a = macroArguments(n, m, AST.writtenTextOf({span: t}));
	return {meaning: m, args: a.args, omitted: a.omitted, next: restOf(t, a.rest)};
}

/**
 * OpenRest(K, use): where the reading of what a level has just used stopped at an open call, the text that the call
 * left (Γ.callRest) is read by the rule K of the level (ReadRest: what follows in the level), and use of it, which does
 * the rest of the level; then the text after it goes to the level around, unless a level in use left a text of its
 * own. False, and nothing done, where the reading did not stop.
 */
/** @spec OpenRest */
export function openRest<T>(context: DrawingContext, K: () => Parser<T>, use: (x: T) => void): boolean {
	/** @branch OpenRest[run] */
	const x = readRest(context, K);
	if (x === undefined) {
		/** @branch OpenRest[if x = ⊥] */
		return false;
	}
	use(x.value);
	giveRest(context, x.rest);
	return true;
}

/** A text that an open call left (Γ.callRest), with the value that the call was read in. */
export type CallRest = NonNullable<DrawingContext["callRest"]>;

/**
 * ReadRest(K): what the rule K reads from the start of the text that an open call left (Code.readOn), and the text after it, which the
 * level gives to the level around when it is done (GiveRest); ⊥ where no reading stopped (OpenRest).
 */
/** @spec ReadRest */
export function readRest<T>(context: DrawingContext, K: () => Parser<T>): {value: T; rest: CallRest} | undefined {
	/** @branch ReadRest[run] */
	const r = context.takeCallRest();
	if (r === undefined) {
		/** @branch ReadRest[if r = ⊥] */
		return undefined;
	}
	const x = Code.readOn(K, r.span, r.value);
	return {value: x.value, rest: {span: x.rest, value: r.value}};
}

/**
 * GiveRest(r): the text r after what a level read goes to the level around, unless a level in it left a text of its
 * own (the text after an open call where the reading of what the level read stopped again).
 */
/** @spec GiveRest */
export function giveRest(context: DrawingContext, r: CallRest): void {
	/** @branch GiveRest[run] */
	if (context.callRest === undefined) {
		/** @branch GiveRest[if Γ.callRest = ⊥] */
		context.callRest = r;
	}
}

/**
 * AfterCall(f): what the rule of f reads from the text after the arguments of the open call where the reading of a part
 * stopped (ReadRest), and the text after it; the text is there, as the call was read where its value was used.
 */
/** @spec AfterCall */
export function afterCall<U>(context: DrawingContext, f: AST.AfterCall<U>): {value: U; rest: CallRest} {
	/** @branch AfterCall[run] */
	const x = readRest(context, f.rule);
	if (x === undefined) throw illegalState("the text after an open call is not left where the reading stopped at it");
	return x;
}

/**
 * Follow(f, use): use of what follows a part of a level: what the part read itself, or what the rule of f reads after
 * the open call where its reading stopped (AfterCall), the same rule as written; then the text after it goes to the
 * level around (GiveRest).
 */
/** @spec Follow */
export function follow<T>(context: DrawingContext, f: AST.Following<T>, use: (x: T) => void): void {
	/** @branch Follow[run] */
	AST.byFollowing(f, use, function (a) {
		const x = afterCall(context, a);
		use(x.value);
		giveRest(context, x.rest);
	});
}

/**
 * FollowSpecs(f, use): what follows the parts of an object whose rule reads again the object's rest after an open call
 * (a node, a pic, a calendar, a let): the value read last, which ends the object (a text, a body, or None), and the text
 * after it, which the object gives to the level around when it is done (GiveRest; ⊥ where no reading stopped). Where
 * the reading stopped, the rule of f reads the rest of the object (AfterCall), whose parts are used (use, which gives
 * what follows them), and so on.
 */
/** @spec FollowSpecs */
export function followSpecs<V, S>(
	context: DrawingContext,
	f: AST.Following<V, S>,
	use: (s: S) => AST.Following<V, S>
): {value: V; rest: CallRest | undefined} {
	/** @branch FollowSpecs[run] */
	return AST.byFollowing<V, S, {value: V; rest: CallRest | undefined}>(
		f,
		function (v) {
			return {value: v, rest: undefined};
		},
		function (a) {
			const x = afterCall(context, a);
			const y = followSpecs(context, use(x.value), use);
			return {value: y.value, rest: y.rest ?? x.rest};
		}
	);
}

/** RestOf(a, rest): the range of the text rest at the end of the range a (what follows the arguments of a call). */
/** @spec RestOf */
export function restOf(span: AST.SourceSpan, rest: UserText): AST.SourceSpan {
	/** @branch RestOf[run] */
	return span.part(span.text.length - rest.length, span.text.length);
}

/**
 * ReadRequired(R, s, P): the text s, expanded already, read again by the rule R in the stage of reading again
 * (ParseContext.reread: the rules that ReadRequired names are read as it says), or SyntaxError where
 * it stops: a name left in s had no meaning when it was expanded. P is the key whose value s is (undefined where there is none).
 */
/** @spec ReadRequired */
export function readRequired<T>(context: DrawingContext, R: () => Parser<T>, span: AST.SourceSpan, P?: string): T {
	/** @branch ReadRequired[run] */
	var r = Code.reading(R, span, true);
	if (r.kind === "stop") {
		throw syntaxError(
			r,
			function (n) {
				return context.meaning(n) !== undefined;
			},
			{key: P, rule: R, text: span}
		);
	}
	return r.value;
}

/**
 * InUse(kind, n, e): e while the name n of the kind is in use (the name of a key that \pgfkeysvalueof expands, an arrow
 * tip whose meaning is expanded, a whole macro), with the names in use around it; a name used in itself is the
 * recursion error of MathJax (section 39, policy-macro-recursion).
 */
/** @spec InUse */
export function inUse<T>(context: DrawingContext, kind: string, n: string, e: () => T): T {
	/** @branch InUse[run] */
	var env = context.env;
	var key = kind + " " + n;
	if (env.namesInUse.toArray().indexOf(key) >= 0) {
		/** @branch InUse[if (kind, n) ∈ Λ.namesInUse] */
		throw recursionError();
	}
	return env.bind({namesInUse: env.namesInUse.prepend(key)}, e);
}

/**
 * The name in use of a whole macro (named of ReadWholeMacro): the name n, with the arguments a that name what its value
 * is of (those of a built-in meaning that a rule reads: the key of \pgfkeysvalueof), each in braces; compared only.
 */
function usedName(n: string, a: readonly UserText[]): string {
	return (
		n +
		a
			.map(function (x) {
				return "{" + x + "}";
			})
			.join("")
	);
}

/**
 * Here(): the scope of the names in use here (Λ.namesInUse), to which a later part of a use, or what was given here and
 * is placed later, comes back: run with these names in use, and no other (WithReadValue of section 20).
 */
/** @spec Here */
export function readingScope(context: DrawingContext): ReadingScope {
	/** @branch Here[run] */
	const names = context.env.namesInUse;
	return (run) => context.env.bind({namesInUse: names}, run);
}

/**
 * KeyValuePart(text): a written value read up to the stage where the code of a key reads it: the two stages of KeyPart,
 * and the argument of the code (CodeArgument: the spaces are kept). The value of a whole macro of a key (ReadWholeMacro)
 * is read so, as a written value (section 38, issue-macro-value-braces).
 */
/** @spec KeyValuePart */
export function keyValuePart(range: AST.SourceSpan): AST.SourceSpan {
	/** @branch KeyValuePart[run] */
	return codeArgument(keyText(keyPart(range))).span;
}

/**
 * ReadKeyValue(P, R, s): the value s of the built-in key P read by its value rule R (TryReadKeyValue), or SyntaxError
 * where the rule stops.
 */
/** @spec ReadKeyValue */
export function readKeyValue<T extends AST.KeyValueShape>(
	P: string,
	R: () => Parser<T>,
	span: AST.SourceSpan
): AST.Captured<T> | AST.WholeMacro<T> {
	/** @branch ReadKeyValue[run] */
	var r = tryReadKeyValue(P, R, span);
	if (r === undefined) {
		/** @branch ReadKeyValue[if r = ⊥] */
		throw keyValueError(P, R, span);
	}
	return r;
}

/**
 * The error of the value s of the key P that its rule R does not read, where the rule stops (SyntaxError); expanded,
 * where the names are looked up when the value is used, tells whether a name has a meaning.
 */
function keyValueError<T>(
	P: string,
	R: () => Parser<T>,
	span: AST.SourceSpan,
	expanded?: (n: string) => boolean
): ReturnType<typeof syntaxError> {
	return syntaxError(Code.failure(readsUnexpanded(P) ? R : keyValueCapture(R), span, false), expanded, {
		key: P,
		rule: R,
		text: span
	});
}

/** Keep the complete operand, including text that its rule will reject if the operand is used. */
/** @spec CaptureKeyOperand */
export function captureKeyOperand<T extends AST.KeyValueShape>(
	P: string,
	R: AST.Rule<T>,
	span: AST.SourceSpan
): AST.Captured<T> | AST.WholeMacro<T> {
	/** @branch CaptureKeyOperand[run] */
	return (
		tryReadKeyValue(P, R, span) ?? new AST.WrittenValue(Code.read(TikzParser.texText, span), R, new Option.Some(P))
	);
}

/**
 * TryReadKeyValue(P, R, s): the value s of the key P read by R without expanding it, or undefined: a value that is one
 * macro that R does not take itself as written (as a text, code, the name of a macro or tokens passed on) is a whole
 * macro; a value whose rule reaches a part that is not expanded (code, TeX code kept as written, the name of a macro)
 * outside a key list is read by R itself; another is read by
 * <capture>(R, <written-text>('')), a written value where it has a control sequence that R does not read. The written
 * values and the whole macros in the value hold the key P (WithKey).
 */
/** @spec TryReadKeyValue */
export function tryReadKeyValue<T extends AST.KeyValueShape>(
	P: string,
	R: () => Parser<T>,
	span: AST.SourceSpan
): AST.Captured<T> | AST.WholeMacro<T> | undefined {
	/** @branch TryReadKeyValue[run] */
	var c = Code.tryRead(TikzParser.loneCs, span);
	if (readsUnexpanded(P)) {
		// (a value whose rule reaches a part that is not expanded reads its macros as written there, before the whole
		// value: label=\m, font=\m; a value where the reading stops at an open call is not read so: insert path=\p{1}. A
		// value that is one macro only where R itself takes it as written: the reading that makes no written value, whole
		// macro nor call, as ReadRequired reads)
		const r = Code.tryRead(ruleOf(TikzParser.complete<T>, R), span, c !== undefined);
		if (r !== undefined) {
			/** @branch TryReadKeyValue[if R からキーの並びの外で展開しない部分に届き、<complete>(R) が s を読む（s が 1…522a7c] */
			// (read by R as written, its macros not expanded: count=\c, font=\m, label=\m)
			return withKey(r, P);
		}
	}
	if (c !== undefined) {
		/** @branch TryReadKeyValue[if s の前後の空白を除いたものが 1 つの制御綴り c だけ（<lone-cs>）] */
		return new AST.WholeMacro(c, R, new Option.Some(P), "whole value");
	}
	var w = Code.tryRead(ruleOf(TikzParser.wholeCall<T>, R), span);
	if (w !== undefined) {
		/** @branch TryReadKeyValue[if <whole-call>(R) が s を読む] */
		return withKey(w, P);
	}
	return writtenKeyValue(P, R, span);
}

/**
 * WrittenKeyValue(P, R, s): the value s of the key P read by R without expanding it, or undefined: a value whose rule
 * reaches a part that is not expanded (code, TeX code kept as written, the name of a macro) outside a key list is read
 * by R itself; another is read by <capture>(R, <written-text>('')), a written value where it has a control sequence
 * that R does not read (TryReadKeyValue, and a call of the whole value that does not take all of it: ReadWholeMacro).
 */
/** @spec WrittenKeyValue */
export function writtenKeyValue<T extends AST.KeyValueShape>(
	P: string,
	R: () => Parser<T>,
	span: AST.SourceSpan
): AST.Captured<T> | AST.WholeMacro<T> | undefined {
	/** @branch WrittenKeyValue[run] */
	if (readsUnexpanded(P)) {
		/** @branch WrittenKeyValue[if R からキーの並び（<keylist>）の外で、展開しない部分に届く（後で走らせるコードの <stm…6774c5] */
		var y = Code.tryRead(R, span);
		return y === undefined ? undefined : withKey(y, P);
	}
	var x = Code.tryRead(keyValueCapture(R), span);
	if (x === undefined) {
		/** @branch WrittenKeyValue[if 読めない] */
		return undefined;
	}
	return withKey(x, P);
}

/**
 * WithKey(x, P): the AST x of a value of the key P, whose written values and whole macros outside its key lists hold
 * the key P (the key lists are read key by key when their keys are used: their items are texts, which hold none). The
 * AST is not changed: the parts on the way to them are copies (the parses are kept and shared: Code.tryRead). Every
 * value answers by its method withKey (AST.keyed): a list each of its items.
 */
/** @spec WithKey */
export function withKey<T extends AST.KeyValueShape>(x: T, P: string): T {
	/** @branch WithKey[run] */
	return AST.keyed(x, P);
}

/** KeyOf(k): the key that a written value or a whole macro holds, undefined for none. */
/** @spec KeyOf */
export function keyOf(k: Option<string>): string | undefined {
	/** @branch KeyOf[run] */
	return k.isSome()
		? /** @branch KeyOf[if k = Some(P)] */ k.get
		: /** @branch KeyOf[else of if k = Some(P)] */ undefined;
}

/** @spec MacroArguments */
export function macroArguments(
	n: string,
	m: Meaning,
	t: UserText
): {args: UserText[]; rest: UserText; omitted: boolean} {
	/** @branch MacroArguments[run] */
	var r = TikzUtil.afterName(n, t);
	const params = m.args;
	if (params.kind === "rule") {
		/** @branch MacroArguments[if m.args が規則 R] */
		// (the argument of a built-in meaning: the key of \pgfkeysvalueof, the register of let; each rule reads one
		// argument of TeX, so only the text of the first one is read, not the text after it)
		var a = TikzUtil.texArgument(r, 0);
		var x = Code.readStart(params.rule, lexTeX(TikzUtil.part(r, 0, a === undefined ? 0 : a.end)).span());
		if (x === undefined) {
			/** @branch MacroArguments[if r の初めを R で読めない] */
			throw reportMacroProblem(n, "arguments do not match");
		}
		return {
			args: [UserText.of(TikzUtil.argumentValue(x.value))],
			rest: UserText.of(r.substring(x.end)),
			omitted: false
		};
	}
	var p = params.text,
		o = false;
	if (m.omitted !== undefined) {
		/** @branch MacroArguments[if m.omitted ≠ ⊥] */
		// (the first argument that may be omitted, [n][d] of \newcommand: LaTeX's \@testopt reads past the spaces, and
		// without [ there is no first argument, latex.ltx 1257-1258; the meaning puts its default, DefaultFirst)
		r = UserText.of(r.replace(/^\s+/, ""));
		if (r.charAt(0) !== "[") {
			/** @branch MacroArguments[if r の初めが '[' でない] */
			p = m.omitted.text;
			o = true;
		}
	}
	var match = TikzUtil.texMatch(p, r);
	if (match === undefined) {
		/** @branch MacroArguments[if x = ⊥] */
		// (TeX stops too: Use of \n doesn't match its definition, or the end of the text while it reads an argument)
		throw reportMacroProblem(n, "arguments do not match");
	}
	// (without the first argument, the arguments are those of #2…, from the second on)
	return {args: match.args.slice(o ? 1 : 0).map(UserText.of), rest: UserText.of(r.substring(match.end)), omitted: o};
}
