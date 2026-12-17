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
import {illegalState, notRight, reportMacroProblem, syntaxError, unknownKind} from "../../core/tikz/TikzError.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import {Option} from "../../fp/Option.js";
import {Work} from "../../fp/Work.js";
import {List} from "../../fp/List.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import {
	LET_VARIABLES,
	TikzParser,
	fontArity,
	keyValueCapture,
	readsUnexpanded,
	ruleOf
} from "../../input/tikz/TikzParser.js";
import {dateForms} from "../../util/tikz/CalendarDates.js";
import type {DateForm} from "../../util/tikz/CalendarDates.js";
import type {Decimal, PrintedNumber} from "../../util/tikz/NumberFormat.js";
import {Degrees, NameText, TeXBuilder, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {ExpansionText, MadeText, NameCode, PointValue} from "../../util/tikz/TikzUtil.js";
import {Code, nodeCoordAST} from "./Env.js";
import {CONCEPT} from "./ColorNames.js";
import {writeMade} from "./MadeText.js";
import {makeMeaningText, meaningLength, openMeaningText} from "./MeaningText.js";
import type {MeaningSource, MeaningText} from "./MeaningText.js";
import type {ComputedTextExtent, KeyText, MadeArgument, MadeKeyValue} from "./Repositories.js";
import {codeArgument, keyPart, keyText} from "./Repositories.js";
import type {
	DefinedScope,
	DefinitionResult,
	Env,
	FontKeyValue,
	GivenArgument,
	NumberValue,
	KeyArg,
	MathVariable,
	Meaning,
	MeaningArgs,
	MeaningContext,
	PgfValue,
	ToEnd,
	WrittenArguments
} from "./Env.js";
import type {Anchor} from "./NodeShapes.js";
import type {ObjectId} from "./Objects.js";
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

/** The TeX code of a definition of the user, as the text of a meaning, with its source range. */
function writtenCode(code: AST.Text<UserText>): MeaningSource {
	return {kind: "written", text: code.text, span: code.span};
}

/** A replacement that preserves the tokens of the definition preserves their source range. */
function substitutedBody(code: AST.Text<UserText>, args: UserText[]): MeaningSource {
	const text = TikzUtil.macroBody(code.text, args);
	return text === code.text ? writtenCode(code) : {kind: "written", text: text};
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
	const body = makeMeaningText(writtenCode(code));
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
		default: makeMeaningText(writtenCode(d)),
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
	return type === "number"
		? writeMade({kind: "number", x: v, unit: "", writing: "num"})
		: writeMade({kind: "number", x: v, unit: "pt", writing: "texnum"});
}

/**
 * PointText(p) of the notation (section 17): the text of the point p, x and y written by the writing (\the\pgf@x,\the\pgf@y
 * by default). Only a text: the point itself stays the value that TikZJax uses.
 */
export function pointText(p: PointValue, writing: AST.Writing = "texnum"): MadeText {
	return writeMade({kind: "point", p: p, writing: writing});
}

/**
 * PgfmathText(r) of the notation (section 17): the text of \pgfmathresult of the value r of pgfmath (the text that
 * pgfmath keeps, or TeXNum of the number; a text itself; the items of an array, each in braces, pgfmathparser.code.tex
 * 964-987), with the unit u after it.
 */
export function pgfmathText(r: PgfValue, u: AST.MadeUnit): MadeText {
	return writeMade({kind: "pgfmath", r: r, unit: u});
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
 * (ValueText), the value of an expression (PgfmathText), a number in the number format (PrintedText), a text of the input (a variable of \foreach and of plot, a
 * macro of remember), or the IRI of an object of the picture (ObjectIri of section 21, # and its id). Its meaning is
 * Fixed of the text that TikZ writes (valueMeaning).
 */
export type MacroValue =
	| {kind: "number" | "length"; v: number}
	| {kind: "pgfmath"; r: PgfValue}
	| {kind: "printed"; n: PrintedNumber}
	| {kind: "text"; t: UserText}
	| {kind: "objectIri"; id: ObjectId};
/** The text of ObjectIri(i) of section 21 (Shapes.ts objectIri), the IRI of the object of the local id i. */
function objectIriText(id: ObjectId): MadeText {
	return writeMade({kind: "objectIri", id: id});
}

/**
 * The meaning of the value x of a place, Fixed of its text. It is no procedure of other modules: they
 * give a name a value through the procedures of their places below, whose parameters are the place (its AST, or the
 * name of a macro of the input) and the typed value, so that no procedure gives a name of its own the text of a value
 * that it computed (test/tikz-design.mjs checks that no other procedure of this module that gives a meaning is
 * exported, MEANING_EXPORTS).
 */
function valueMeaning(x: MacroValue): Meaning {
	return fixed(makeMeaningText(macroValueText(x)));
}

/**
 * The text of the value x of a place, with its source (valueMeaning, and the value of a variable of \tikzmath:
 * SetMathVariable).
 */
function macroValueText(x: MacroValue): MeaningSource {
	switch (x.kind) {
		case "number":
		case "length":
			return {kind: "value", text: valueText(x.v, x.kind)};
		case "pgfmath":
			return {kind: "value", text: pgfmathText(x.r, "")};
		case "printed":
			return {kind: "value", text: printedText(x.n)};
		case "text":
			return {kind: "written", text: x.t};
		case "objectIri":
			return {kind: "value", text: objectIriText(x.id)};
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
	x: Exclude<MacroValue, {kind: "printed" | "text" | "objectIri"}>
): void {
	context.env.setMeaning(m.macro.getOrElse("\\pgfmathresult"), valueMeaning(x));
}

/** \pgfmathrandomitem (section 23): the macro of m gets the text t of an item of a random list, as written. */
export function setRandomItem(context: DrawingContext, m: AST.RandomItem, t: UserText): void {
	context.env.setMeaning(m.macro.getOrElse("\\pgfmathresult"), valueMeaning({kind: "text", t: t}));
}

/** \pgfmathprintnumberto (section 23): the macro of m gets the text of the number n, as \pgfmathprintnumber puts it. */
export function setPrintedNumber(context: DrawingContext, m: AST.PrintNumberTo, n: PrintedNumber): void {
	context.env.setMeaning(m.macro, valueMeaning({kind: "printed", n: n}));
}

/**
 * A variable of \foreach (Assign), a macro of remember and a macro of assign once and of assign without its value
 * (section 36, LoopAssignment): a text of the input, or a text expanded.
 */
export function setLoopVariable(context: DrawingContext, name: string, t: UserText): void {
	context.env.setMeaning(name, valueMeaning({kind: "text", t: t}));
}

/** The macro of count (section 36): its counter, a number. */
export function setLoopCount(context: DrawingContext, b: AST.LoopCount, n: number): void {
	context.env.setMeaning(b.m, valueMeaning({kind: "number", v: n}));
}

/** The macro of an assignment of evaluate (section 36, LoopAssignment): the value of its expression. */
export function setLoopEvaluate(context: DrawingContext, name: string, r: PgfValue): void {
	context.env.setMeaning(name, valueMeaning({kind: "pgfmath", r: r}));
}

/**
 * MathMeaning(n, v) (section 20): the meaning of the name n of a variable v of \tikzmath, which keeps v. A variable
 * without a value is undefined where it is used, as in TikZ (ReportMacroProblem); an indexed variable reads one
 * argument, its index, read where it is used (MathIndex), whose item is looked up in the version of its table (Lookup
 * of the kind index: an index that the table does not have is the error UnknownName, tikzlibrarymath.code.tex
 * 400-405). One meaning for every form of the value, whose emit tells the form, as the meaning of SetLetMeanings gives
 * its text or the error of an undefined name.
 */
/** @spec MathMeaning */
function mathMeaning(n: string, v: MathVariable): Meaning {
	/** @branch MathMeaning[run] */
	const value = v.value;
	// (the one place outside of the emit that tells the form of the value: an indexed variable reads its index)
	const p =
		value.kind === "indexed"
			? /** @branch MathMeaning[if v.value = indexed(_)] */ "#1"
			: /** @branch MathMeaning[else of if v.value = indexed(_)] */ "";
	return meaning({
		args: parameters(p),
		omitted: undefined,
		type: undefined,
		variable: v,
		emit: function (context: DrawingContext, a: UserText[]) {
			switch (value.kind) {
				case "none":
					/** @branch MathMeaning[case v.value: none] */
					throw reportMacroProblem(n, "undefined");
				case "one":
					/** @branch MathMeaning[case v.value: one(t)] */
					return value.text;
				case "indexed": /** @branch MathMeaning[case v.value: indexed(T)] */ {
					const k = meaningReads().mathIndex(context, Code.read(TikzParser.mathIndex, lexTeX(a[0]).span()));
					return new NameTable("index", value.items).get(k, n + "{" + k + "}");
				}
				default:
					throw unknownKind(value);
			}
		}
	});
}

/**
 * SetVariable(x, d, t) (section 20): the variable x (AST.MathVar: the name, and the index) gets the text t, with the
 * type d: without an index, the value t; with one, a new version of the table of the variable now (an empty table when
 * its meaning has none) with the item of the index, read now (MathIndex; tikzlibrarymath.code.tex 329-334), set to t.
 * The version before stays as it is, for a \let that copied it.
 */
/** @spec SetVariable */
function setVariable(context: DrawingContext, x: AST.MathVar, d: AST.MathDeclared | undefined, t: MeaningText): void {
	/** @branch SetVariable[run] */
	if (x.index.isSome()) {
		/** @branch SetVariable[if x.index ≠ None] */
		const now = context.meaning(x.name)?.variable?.value;
		const items = new Map(now !== undefined && now.kind === "indexed" ? now.items : []);
		items.set(meaningReads().mathIndex(context, x.index.get), t);
		context.env.setMeaning(x.name, mathMeaning(x.name, {declared: d, value: {kind: "indexed", items: items}}));
	} else {
		/** @branch SetVariable[else of if x.index ≠ None] */
		context.env.setMeaning(x.name, mathMeaning(x.name, {declared: d, value: {kind: "one", text: t}}));
	}
}

/**
 * SetMathVariable(x, v) (section 20): an assignment of \tikzmath to a variable that is no coordinate (MathAssign of
 * section 23): the variable gets the text of the value v, as \pgfmathsetmacro and \pgfmathtruncatemacro give it
 * (MathSetValue), and keeps the type of its declaration.
 */
/** @spec SetMathVariable */
export function setMathVariable(
	context: DrawingContext,
	x: AST.MathVar,
	v: Exclude<MacroValue, {kind: "printed" | "text" | "objectIri"}>
): void {
	/** @branch SetMathVariable[run] */
	setVariable(context, x, context.meaning(x.name)?.variable?.declared, makeMeaningText(macroValueText(v)));
}

/**
 * SetMathCoordinate(x, p) (section 20): an assignment of \tikzmath to a coordinate (MathAssign of section 23): the
 * variable gets the text of the point p (PointText), and the variables of its name with x and y after it (\cx, \cy,
 * with the same index) the lengths of its x and y, which have no type (tikzlibrarymath.code.tex 409-420).
 */
/** @spec SetMathCoordinate */
export function setMathCoordinate(context: DrawingContext, x: AST.MathVar, p: PointValue): void {
	/** @branch SetMathCoordinate[run] */
	setVariable(context, x, "coordinate", makeMeaningText({kind: "value", text: pointText(p)}));
	setVariable(
		context,
		new AST.MathVar(x.name + "x", x.index),
		undefined,
		makeMeaningText({kind: "value", text: valueText(p.x, "length")})
	);
	setVariable(
		context,
		new AST.MathVar(x.name + "y", x.index),
		undefined,
		makeMeaningText({kind: "value", text: valueText(p.y, "length")})
	);
}

/**
 * SetMathLet(x, t) (section 20): let of \tikzmath (section 23): the text t up to the ; expanded (ExpandTokens, as \edef:
 * tikzlibrarymath.code.tex 299-302), a text of the user. Without an index, the name gets the definition of the expanded
 * text (UserMeaning, without the type of a declaration); with one, the item of the index gets the expanded text
 * (364-372).
 */
/** @spec SetMathLet */
export function setMathLet(context: DrawingContext, x: AST.MathVar, s: AST.SourceSpan): void {
	/** @branch SetMathLet[run] */
	// (the expanded text keeps the range written, as the body of \edef: Define of section 21)
	const expanded = new AST.Text<UserText>(s.withText(expandTokens(context, AST.writtenTextOf({span: s}))));
	if (x.index.isSome()) {
		/** @branch SetMathLet[if x.index ≠ None] */
		setVariable(context, x, context.meaning(x.name)?.variable?.declared, makeMeaningText(writtenCode(expanded)));
	} else {
		/** @branch SetMathLet[else of if x.index ≠ None] */
		context.env.setMeaning(x.name, userMeaning("", expanded, undefined));
	}
}

/**
 * DeclareMathVariable(n, d) (section 20): a declaration of the type d of \tikzmath (section 23): the name n gets the
 * type, and keeps the value of its variable now (a declaration changes no value: tikzlibrarymath.code.tex 73-123); a
 * name that has no variable now gets one without a value.
 */
/** @spec DeclareMathVariable */
export function declareMathVariable(context: DrawingContext, n: string, d: AST.MathDeclared): void {
	/** @branch DeclareMathVariable[run] */
	const v = context.meaning(n)?.variable;
	context.env.setMeaning(
		n,
		mathMeaning(n, {
			declared: d,
			value:
				v !== undefined
					? /** @branch DeclareMathVariable[if v ≠ ⊥] */ v.value
					: /** @branch DeclareMathVariable[else of if v ≠ ⊥] */ {kind: "none"}
		})
	);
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
export function setRdfCurie(context: DrawingContext, name: string, id: ObjectId): MadeText {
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
 * up once by Γ.meaning (ResolveMeaning in the picture and on the page, TextMeaning in a text reading: a node text or a
 * group of print) and copied by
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
 * parameter text and the default of its first argument; a meaning without arguments whose text is fixed now, which
 * MathJaxEdef writes (its emit); or a variable of \tikzmath, without an index (the text of its value, empty for a
 * declaration alone) or indexed.
 */
export type PageValue =
	| {
			readonly kind: "body";
			readonly params: string;
			readonly body: MeaningText;
			readonly first: MeaningText | undefined;
	  }
	| {readonly kind: "fixed"; readonly meaning: Meaning}
	| {readonly kind: "mathValue"; readonly text: MeaningText}
	| {readonly kind: "indexed"; readonly meaning: Meaning};

/**
 * PageValue(r) (section 21): how the page gives MathJax the definition r of a macro that TikZJax made, decided once:
 * a variable of \tikzmath, whose meaning keeps the type of its declaration for the pictures after it: without an index,
 * the \def of the text of its value, or of no text for a declaration alone (mathValue), and an indexed one, a macro of
 * the user that reads its index (indexed); a declaration with its own body (\def, \newcommand, \edef expanded: body),
 * or a meaning without arguments whose text is fixed (a computed value, a text that \let fixed: fixed). A meaning that
 * takes its arguments by a rule or is a register (the built-in meanings \pgfkeysvalueof, \pgflinewidth, \year …) has no
 * value outside of a picture: its \let on the page is not usable there (section 38, issue-let-builtin-page).
 */
/** @spec PageValue */
export function pageValue(r: Extract<DefinitionResult, {kind: "defined"}>): PageValue {
	/** @branch PageValue[run] */
	var m = r.meaning;
	if (m.variable !== undefined) {
		/** @branch PageValue[if r.meaning.variable ≠ ⊥] */
		const value = m.variable.value;
		switch (value.kind) {
			case "none":
				/** @branch PageValue[case r.meaning.variable.value: none] */
				return {kind: "mathValue", text: makeMeaningText({kind: "written", text: UserText.constant("")})};
			case "one":
				/** @branch PageValue[case r.meaning.variable.value: one(t)] */
				return {kind: "mathValue", text: value.text};
			case "indexed":
				/** @branch PageValue[case r.meaning.variable.value: indexed(_)] */
				return {kind: "indexed", meaning: m};
			default:
				throw unknownKind(value);
		}
	}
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
 * issue-let-builtin-text); a variable of \tikzmath is the meaning itself too, with the type of its declaration.
 */
/** @spec FixMeaning */
function fixMeaning(context: DrawingContext, m: Meaning | undefined): Meaning | undefined {
	/** @branch FixMeaning[run] */
	if (m !== undefined && withoutArguments(m) && m.type === undefined && m.variable === undefined) {
		/** @branch FixMeaning[if m ≠ ⊥ and m.args = "" and m.type = ⊥ and m.variable = ⊥] */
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
						return makeMeaningText({kind: "value", text: t});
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

/**
 * EndText(e): the text of an end of a to (\tikztostart, \tikztotarget): the target as written, the name of a node and
 * the text of its anchor (AnchorText), as TikZ writes them (\tikz@@to@or@edge@coordinate), or the point by PointText.
 * The target is a text of the user, and the others are the texts of values (MeaningSource).
 */
/** @spec EndText */
export function endText(env: Env, e: ToEnd): MeaningSource {
	/** @branch EndText[run] */
	switch (e.kind) {
		case "text":
			/** @branch EndText[case e: text] */
			return {kind: "written", text: e.text};
		case "node":
			/** @branch EndText[case e: node] */
			return {kind: "value", text: writeMade({kind: "node", name: e.ref.name, anchor: e.anchor, unit: env.trigFormat})};
		case "point":
			/** @branch EndText[case e: point] */
			return {kind: "value", text: pointText(e.p)};
		default:
			throw unknownKind(e);
	}
}

/**
 * A value that TikZJax computed, given to a key (⟨e⟩ of ⟪c⟫ in a key value, section 17): the AST that the rule of the
 * key gives for it or a text extent setting, and its text as TikZ writes the value (its numbers by
 * Num, by TeXNum where TikZ writes them with \the, or by SciNum where TikZ gives a float of the fpu), which only the expansion puts into a text (MadeText: \pgfkeysvalueof,
 * and a code of the state, which takes the text as its argument: CodeValue of Keys). Both are made here
 * from the value itself, as the meanings write the values that TikZ gives as texts: no AST is written back as a text.
 */
export type Made<V extends MadeKeyValue["value"] = MadeKeyValue["value"]> = MadeKeyValue<V>;

/** The values that TikZJax computes, given to keys (Made). */
export const Made = {
	// (⟪⟨x⟩u⟫: a number or a length)
	number: function (x: number, u: AST.MadeUnit = "", write: AST.Writing = "num"): Made<AST.Expr> {
		return {
			kind: "made",
			value: AST.numberExpr(x, u),
			text: writeMade({kind: "number", x: x, unit: u, writing: write})
		};
	},
	// (the decimal number d ≥ 0 with the zeros up to the places digits after the period, as TikZ gives the mantissa of a
	// number to the keys of sci generic: digits and a period only; no built-in key receives it, so it has no value of
	// the AST)
	decimal: function (d: Decimal, places: number): MadeArgument {
		const empty = UserText.constant("");
		return {
			kind: "made",
			text: writeMade({
				kind: "printed",
				number: {
					n: {kind: "fixed", value: d, places: places},
					writing: {
						decimalSeparator: UserText.constant("."),
						thousandsSeparator: empty,
						minThousandsExponent: 0,
						sepInFractionals: false,
						skipZeroPeriod: false,
						showPositive: false,
						retainUnitMantissa: true,
						decimalMark: empty,
						exponentMark: empty,
						fractionCommand: empty
					},
					assumeMath: true
				}
			})
		};
	},
	// (x°: the angle of TikZJax itself of x degrees, Degrees, which a key of an angle reads as x degrees in any trig
	// format: ReadAngle; its text, which a code of the user that replaced the code of the key takes, is the number)
	angle: function (x: number): Made<Degrees> {
		return {kind: "made", value: Degrees.of(x), text: Made.number(x).text};
	},
	// (a length that reads an extent of the text box when the node assigns its dimensions)
	textExtent: function (offset: number, scale: number, extent: "h" | "d"): Made<ComputedTextExtent> {
		return {
			kind: "made",
			value: {reading: "text-extent", evaluate: (_read, box) => offset - scale * box[extent]},
			text: writeMade({kind: "textExtent", offset: offset, scale: scale, extent: extent})
		};
	},
	// (⟪(⟨p.x⟩pt,⟨p.y⟩pt)⟫: a point of the canvas, not rounded; its text written by the writing)
	point: function (p: PointValue, write: AST.Writing = "num"): Made<AST.CoordExpr> {
		return {
			kind: "made",
			value: AST.pointCoord(p),
			text: writeMade({kind: "coordinate", p: p, writing: write})
		};
	},
	// (a name made of its parts, each a constant or a name)
	name: function <S extends string>(...parts: NameCode<S>[]): Made<AST.Name> {
		var names = parts.map((part) => NameText.constant(part));
		return {
			kind: "made",
			value: new AST.Name(List.fromArray(names)),
			text: writeMade({kind: "name", name: NameText.join(...names)})
		};
	},
	// (⟪of ⟨n⟩⟫: the position of the keys of positioning at the node of the name n, shifted by the node distance; a
	// chain places its node so, \tikzset{<direction>=of \tikzchainprevious}, tikzlibrarychains.code.tex 163)
	position: function (n: NameText): Made<AST.Position> {
		var target = new AST.Coord(Option.empty, nodeCoordAST(n));
		return {
			kind: "made",
			value: new AST.Position(Option.empty, new Option.Some<AST.Captured<AST.CoordType>>(target)),
			text: writeMade({kind: "position", name: n})
		};
	},
	// (⟪⟨CONCEPT⟩⟫: the concept color of mindmap, a color of the state whose name the input cannot write; TikZ writes
	// the macro of the color, \tikz@concept@color, tikzlibrarymindmap.code.tex 245)
	concept: function (): Made<AST.ColorExpr> {
		return {
			kind: "made",
			value: new AST.ColorExpr(List.empty, CONCEPT, List.empty, Option.empty),
			text: writeMade({kind: "concept"})
		};
	}
};

/**
 * MadeText(v): the text that \pgfkeysvalueof puts for the value v of a key (KeyValueText, the emit of its meaning): a
 * text itself, and the text of a value that TikZJax computed (Made), which the expansion puts into the text it expands;
 * both kinds hold their texts in the field text.
 */
/** @spec MadeText */
export function madeText(v: KeyText | MadeArgument): ExpansionText {
	/** @branch MadeText[run] */
	return v.text;
}

/** @spec RegisterText */
export function registerText(context: MeaningContext, g: Meaning): MadeText {
	/** @branch RegisterText[run] */
	if (g.type === undefined || g.value === undefined) {
		throw reportMacroProblem("\\the", "not usable at this place");
	}
	return valueText(g.value(context), g.type);
}

/**
 * The meaning of a register of TikZ, PGF or TeX (a number or a length) whose value value(context) is read where it is
 * used, in the context in which the meaning gives its text, as the register is (\let\w\pgflinewidth is the same
 * register).
 */
function register(type: "number" | "length", value: (context: MeaningContext) => number): Meaning {
	return meaning({
		args: parameters(""),
		omitted: undefined,
		type: type,
		value: value,
		emit: function (context) {
			return makeMeaningText({kind: "value", text: valueText(value(context), type)});
		}
	});
}

/** A row of a register of a field of the state: its meaning where the state has its value, none elsewhere. */
function registerRow(
	type: "number" | "length",
	value: (env: Env) => number | undefined
): (env: Env) => Meaning | undefined {
	var m = register(type, function (context) {
		return value(context.env) as number;
	});
	return function (env) {
		return value(env) === undefined ? undefined : m;
	};
}

/** The meaning of \baselineskip: a length in every state. */
const baselineSkip = register("length", function (context) {
	var lines = TikzUtil.lineMetrics(context.env.fontMetrics().em, context.typesetter.outputOptions().lineLeading);
	return lines.baselineSkip;
});

/**
 * GetKeyValue(\m, s): the macro \m made the text s of the value of a key as it is now (.get, \pgfkeysgetvalue that
 * \lets the macro to the value: pgfkeys.code.tex 173-176, 878), Fixed: a value given to the key later does not change
 * it, and the macros in it are expanded where \m is.
 */
/** @spec GetKeyValue */
export function getKeyValue(env: Env, m: string, s: MeaningSource): void {
	/** @branch GetKeyValue[run] */
	env.setMeaning(m, fixed(makeMeaningText(s)));
}

/** A row of a text: the text of the state now, with its source (Fixed), none where the state has none. */
function textRow(text: (env: Env) => MeaningSource | undefined): (env: Env) => Meaning | undefined {
	return function (env) {
		var t = text(env);
		// (the text of the state is the value of the built-in meaning, read where the name is expanded)
		return t === undefined ? undefined : fixed(makeMeaningText(t));
	};
}

/** A row of a name of the standard fonts (\rmdefault): its text in LaTeX, in every state. */
function defaultRow(text: UserText): BuiltinRow {
	return textRow(() => ({kind: "written", text: text}));
}

/**
 * A row of a name: the text of the name n of the state now (Fixed), none where the state has none: the node made last,
 * the parent and the child of a tree, the suggested name of a day of a calendar, the names of the node of a graph
 * being made. A name is the key of a table (the nodes), which TikZ keeps as the text of a macro.
 */
function nameRow(name: (env: Env) => NameText | undefined): (env: Env) => Meaning | undefined {
	return function (env) {
		var n = name(env);
		return n === undefined
			? undefined
			: fixed(makeMeaningText({kind: "value", text: writeMade({kind: "name", name: n})}));
	};
}

/**
 * A row of a form of a date: the text of the date of the day of a calendar of the state now in the form, none outside a
 * day. Its name is \% with the two letters of the form (TikZ \lets \% to \pgfcalendarshorthand in a day,
 * tikzlibrarycalendar.code.tex 363, which puts the macro of its two letters).
 */
function dateRow(form: DateForm): (env: Env) => Meaning | undefined {
	return textRow(function (env) {
		return env.calDay === undefined
			? undefined
			: {kind: "value", text: writeMade({kind: "date", day: env.calDay, form: form})};
	});
}

/** A row of a point: the meaning of the point of the state now (PointText), none where the state has none. */
function pointRow(point: (env: Env) => PointValue | undefined): (env: Env) => Meaning | undefined {
	return function (env) {
		var p = point(env);
		return p === undefined ? undefined : fixed(makeMeaningText({kind: "value", text: pointText(p)}));
	};
}

/** The keys of the anchors of the ends of the edges of a graph (GraphAnchorOf). */
export type GraphAnchorKey = "/tikz/graphs/left anchor" | "/tikz/graphs/right anchor";

/** The keys of the lists of the nodes of a graph (GraphList). */
export type GraphListKey = "/tikz/graphs/V" | "/tikz/graphs/W";

/** The list of the nodes of a graph (GraphList): its text as it is written, and its values as \foreach reads them. */
export interface GraphNodeList {
	readonly text: UserText;
	readonly values: readonly UserText[];
}

/**
 * The readings that the meanings use when they are made or give their texts: procedures of the layers above, which read
 * the keys and the values (Keys, WithReadValue) and import this module. Evaluation.ts, which loads those layers, gives
 * them (defineMeaningReads).
 */
export interface MeaningReads {
	// KeyValueText(a): the text of the value of the key of the name a, with its source (\pgfkeysvalueof)
	keyValueText(context: DrawingContext, a: UserText): MeaningSource;
	// PrintNumber(ks, e): the number of the expression e in the number format with the keys ks (\pgfmathprintnumber)
	printNumber(context: DrawingContext, ks: AST.KeyList, e: AST.Captured<AST.Expr>): PrintedNumber;
	// LineAnchor(v): the anchor of the value v of Λ.parentAnchor or Λ.childAnchor, none for no value and for border
	// (\tikzparentanchor, \tikzchildanchor)
	lineAnchor(context: DrawingContext, v: KeyArg<AST.Expr | AST.Name> | undefined): Anchor | undefined;
	// GraphAnchorOf(P): the anchor of the value of left anchor or right anchor of a graph, none for an empty value
	// (\tikzgraphleftanchor, \tikzgraphrightanchor)
	graphAnchorOf(context: DrawingContext, P: GraphAnchorKey): Anchor | undefined;
	// GraphList(P): the list of the nodes of a graph, its text as written and its values (\tikzgraphV, \tikzgraphVnum)
	graphList(context: DrawingContext, P: GraphListKey): GraphNodeList;
	// MathIndex(i): the name of the item of the index i of a variable of \tikzmath (MathMeaning, SetVariable)
	mathIndex(context: DrawingContext, i: AST.Captured<AST.Text>): string;
}

var meaningReadsGiven: MeaningReads | undefined = undefined;

/** The readings that Evaluation.ts gave (MeaningReads). */
function meaningReads(): MeaningReads {
	if (meaningReadsGiven === undefined) {
		throw illegalState("MeaningReads is not given");
	}
	return meaningReadsGiven;
}

/** The meaning of \pgfkeysvalueof: its argument is a <tex-argument>, and it puts the value of that key. */
const keyValueMeaning: Meaning = meaning({
	args: argumentRule(TikzParser.texArgument),
	omitted: undefined,
	type: undefined,
	emit: function (context: DrawingContext, a: UserText[]) {
		return makeMeaningText(meaningReads().keyValueText(context, a[0]));
	}
});

/**
 * \pgfmathprintnumber[o]{x}: the number x, read as the expression of \pgfmathparse (<math-arg>: its macros with their
 * values), in the number format of the state with the options o (PrintNumber, PrintedText; pgfmathfloat.code.tex
 * 1632-1665). Its arguments are those of a macro of \newcommand whose first argument may be omitted (UserMeaning).
 */
const printNumberMeaning: Meaning = meaning({
	args: parameters("[#1]#2"),
	omitted: {kind: "parameters", text: "#2"},
	type: undefined,
	emit: function (context: DrawingContext, a: UserText[], o: boolean) {
		const [options, number] = defaultFirst(o, UserText.constant(""), a);
		const keys = Code.read(Code.keylistRule, lexTeX(options).span());
		const x = Code.read(TikzParser.mathArg, lexTeX(number).span());
		return makeMeaningText({kind: "value", text: printedText(meaningReads().printNumber(context, keys, x))});
	}
});

/**
 * PrintedText(n): the text that \pgfmathprintnumber puts for the number n (PrintNumber), TeX code of math, in
 * \ensuremath, as TikZ puts it (\pgfutilensuremath, pgfmathfloat.code.tex 1646-1665): math in both modes, wherever the
 * text is put (TikZJax gives MathJax \ensuremath: TextCommands.ensureMath); with assume math mode, without it.
 */
/** @spec PrintedText */
function printedText(n: PrintedNumber): MadeText {
	/** @branch PrintedText[run] */
	return writeMade({kind: "printed", number: n});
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
 * A row of the built-in meanings: the meaning of a name in the state Λ and the picture Γ, or undefined where the state
 * gives it none.
 */
export type BuiltinRow = (env: Env, picture: DrawingContext) => Meaning | undefined;

/**
 * A row of a text of the picture: the text that the picture holds now, with its source (Fixed), none where it holds none
 * (the count of the chains, which TikZ defines globally with \xdef).
 */
export function pictureTextRow(text: (picture: DrawingContext) => MeaningSource | undefined): BuiltinRow {
	return function (_env, picture) {
		var t = text(picture);
		return t === undefined ? undefined : fixed(makeMeaningText(t));
	};
}

/**
 * A row of a name of the picture: the name of a node that the picture holds now (Fixed), none where it holds none, as
 * nameRow for a name of Λ: a name that a library keeps for the whole picture, as TikZ keeps it by \xdef (the nodes
 * before and now of the chains).
 */
export function pictureNameRow(name: (picture: DrawingContext) => NameText | undefined): BuiltinRow {
	return function (_env, picture) {
		var n = name(picture);
		return n === undefined
			? undefined
			: fixed(makeMeaningText({kind: "value", text: writeMade({kind: "name", name: n})}));
	};
}

/**
 * AnchorText(a): the text of the anchor a after the name of a node (\tikzparentanchor, \tikzchildanchor and the end of a
 * to): empty for none, else "." and the name of the anchor or its angle by Num (\def\tikzparentanchor{.#1},
 * tikz.code.tex 1373-1374). The angle is in the unit of Λ.trigFormat, in which the coordinate of the text reads it.
 */
/** @spec AnchorText */
function anchorText(env: Env, a: Anchor | undefined): MadeText {
	/** @branch AnchorText[run] */
	return writeMade({kind: "anchor", anchor: a, unit: env.trigFormat});
}

/**
 * A row of a value that a key holds: a meaning without arguments in every state, whose emit reads the value that the
 * state holds then (a reading of MeaningReads, with WithReadValue) and gives its text. Looking the name up reads
 * nothing: only emit reads the value, as register reads its value.
 */
function keptValueRow(text: (context: DrawingContext) => MeaningSource): BuiltinRow {
	var m = meaning({
		args: parameters(""),
		omitted: undefined,
		type: undefined,
		emit: function (context: DrawingContext) {
			return makeMeaningText(text(context));
		}
	});
	return function () {
		return m;
	};
}

/** A row of the anchor of the parent or the child of a tree (\tikzparentanchor, \tikzchildanchor): AnchorText of LineAnchor. */
function treeAnchorRow(value: (env: Env) => KeyArg<AST.Expr | AST.Name> | undefined): BuiltinRow {
	return keptValueRow((context) => ({
		kind: "value",
		text: anchorText(context.env, meaningReads().lineAnchor(context, value(context.env)))
	}));
}

/**
 * A row of the anchor of an end of the edges of a graph (\tikzgraphleftanchor, \tikzgraphrightanchor,
 * tikzlibrarygraphs.code.tex 46-55): AnchorText of GraphAnchorOf.
 */
function graphAnchorRow(P: GraphAnchorKey): BuiltinRow {
	return keptValueRow((context) => ({
		kind: "value",
		text: anchorText(context.env, meaningReads().graphAnchorOf(context, P))
	}));
}

/** A row of the list of the nodes of a graph of the key P (\tikzgraphV, \tikzgraphW): its text as written (GraphList). */
function graphListRow(P: GraphListKey): BuiltinRow {
	return keptValueRow((context) => ({kind: "written", text: meaningReads().graphList(context, P).text}));
}

/** A row of the number of the values of the list of the key P (\tikzgraphVnum, \tikzgraphWnum: GraphList). */
function graphCountRow(P: GraphListKey): BuiltinRow {
	return keptValueRow((context) => ({
		kind: "value",
		text: writeMade({
			kind: "number",
			x: meaningReads().graphList(context, P).values.length,
			unit: "",
			writing: "num"
		})
	}));
}

/** Adds the rows of the built-in meanings of a library (section 20, the table of the built-in meanings). */
export function defineBuiltinMeanings(rows: Record<string, BuiltinRow>): void {
	Object.assign(BUILTIN_MEANINGS, rows);
}

/**
 * The built-in meanings (section 20, the table of the built-in meanings): for each name, its meaning in the state Λ
 * (and the picture Γ), or undefined where the state gives it none (\tikztostart out of a to).
 */
const BUILTIN_MEANINGS: Record<string, BuiltinRow> = {
	// (the names of the standard fonts of LaTeX, which the declarations of the fonts read where they act: Fonts.ts;
	// fonttext.ltx 86-113)
	"\\encodingdefault": defaultRow(UserText.constant("OT1")),
	"\\familydefault": defaultRow(UserText.constant("\\rmdefault")),
	"\\seriesdefault": defaultRow(UserText.constant("\\mddefault")),
	"\\shapedefault": defaultRow(UserText.constant("n")),
	"\\rmdefault": defaultRow(UserText.constant("cmr")),
	"\\sfdefault": defaultRow(UserText.constant("cmss")),
	"\\ttdefault": defaultRow(UserText.constant("cmtt")),
	"\\bfdefault": defaultRow(UserText.constant("b")),
	"\\mddefault": defaultRow(UserText.constant("m")),
	"\\itdefault": defaultRow(UserText.constant("it")),
	"\\sldefault": defaultRow(UserText.constant("sl")),
	"\\scdefault": defaultRow(UserText.constant("sc")),
	"\\updefault": defaultRow(UserText.constant("up")),
	"\\tikzlastnode": nameRow((env) => env.lastNodeName),
	// (the name of the unknown key in the code of the key .unknown of its path, Λ.unknownKeyName; none elsewhere, where
	// the name is usable in some places only: Limited)
	"\\pgfkeyscurrentname": textRow(function (env) {
		return env.unknownKeyName === undefined ? undefined : {kind: "written", text: env.unknownKeyName};
	}),
	"\\tikztostart": textRow(function (env) {
		return env.toStart === undefined ? undefined : endText(env, env.toStart);
	}),
	"\\tikztotarget": textRow(function (env) {
		return env.toTarget === undefined ? undefined : endText(env, env.toTarget);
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
	"\\tikzparentnode": nameRow((env) => env.treeParent),
	"\\tikzchildnode": nameRow((env) => env.treeChild),
	"\\tikzparentanchor": treeAnchorRow((env) => env.parentAnchor),
	"\\tikzchildanchor": treeAnchorRow((env) => env.childAnchor),
	"\\tikznumberofchildren": registerRow("number", function (env) {
		return env.childCount;
	}),
	"\\tikznumberofcurrentchild": registerRow("number", function (env) {
		return env.childIndex;
	}),
	"\\tikztreelevel": registerRow("number", function (env) {
		return env.treeLevel;
	}),
	// (the registers of level distance and sibling distance, which the keys set when they are used: tikz.code.tex
	// 1376-1377)
	"\\tikzleveldistance": registerRow("length", function (env) {
		return env.levelDistance;
	}),
	"\\tikzsiblingdistance": registerRow("length", function (env) {
		return env.siblingDistance;
	}),
	// (no pic text is the empty text: TikZJax does not compare \tikzpictext with \relax, it reads Λ.picText)
	"\\tikzpictext": textRow(function (env) {
		const text = env.picText === undefined ? UserText.constant("") : keptText(env.picText, (t) => t.writtenText());
		return {kind: "written", text: text};
	}),
	"\\tikzpictextoptions": textRow(function (env) {
		return {kind: "written", text: keptText(env.picTextOptions, keyListText)};
	}),
	// (the names of the node of a graph being made, in its statement only: \let in \tikz@lib@graph@node@opt@normal,
	// tikzlibrarygraphs.code.tex 1063-1066; the text as written, the names as the graph makes them)
	"\\tikzgraphnodetext": textRow(function (env) {
		return env.gNode === undefined
			? undefined
			: {kind: "written", text: keptText(env.gNode.text, (t) => t.writtenText())};
	}),
	"\\tikzgraphnodename": nameRow((env) => env.gNode?.name),
	"\\tikzgraphnodepath": nameRow((env) => env.gNode?.path),
	"\\tikzgraphnodefullname": nameRow((env) => env.gNode?.full),
	"\\tikzgraphleftanchor": graphAnchorRow("/tikz/graphs/left anchor"),
	"\\tikzgraphrightanchor": graphAnchorRow("/tikz/graphs/right anchor"),
	// (the lists of V and W as the user wrote them, and the numbers of their values: V/.code and W/.code,
	// tikzlibrarygraphs.code.tex 2388-2399)
	"\\tikzgraphV": graphListRow("/tikz/graphs/V"),
	"\\tikzgraphVnum": graphCountRow("/tikz/graphs/V"),
	"\\tikzgraphW": graphListRow("/tikz/graphs/W"),
	"\\tikzgraphWnum": graphCountRow("/tikz/graphs/W"),
	"\\pgfmatrixcurrentrow": registerRow("number", function (env) {
		return env.matrixRow;
	}),
	"\\pgfmatrixcurrentcolumn": registerRow("number", function (env) {
		return env.matrixColumn;
	}),
	"\\pgfcalendarsuggestedname": nameRow((env) => env.dayName),
	// (the rows \%d-, \%d0 …: PictureMacros looks \% up with the two letters after it)
	...Object.fromEntries(dateForms.map((f): [string, BuiltinRow] => ["\\%" + f, dateRow(f)])),
	// (the text of the month as written: \% makes the date of the day now when the node text is read)
	"\\tikzmonthtext": textRow(function (env) {
		return {kind: "written", text: keptText(env.monthText, (t) => t.writtenText())};
	}),
	"\\pgflinewidth": registerRow("length", function (env) {
		return env.lw;
	}),
	// (the old name of the register of the amplitude of the decorations, \pgfdecorationsegmentamplitude:
	// pgfmoduledecorations.code.tex 2176)
	"\\pgfsnakesegmentamplitude": registerRow("length", function (env) {
		return env.decoAmplitude;
	}),
	// (the distance of the baselines of two lines of MathJax in the font of Λ: LineMetrics, with the line leading of the
	// output options; section 39, policy-baselineskip)
	"\\baselineskip": function () {
		return baselineSkip;
	},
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

/** Evaluation.ts gives the readings of the meanings, when it has loaded the layers (MeaningReads). */
export function defineMeaningReads(r: MeaningReads): void {
	meaningReadsGiven = r;
}

/** @spec ResolveMeaning */
export function resolveMeaning(env: Env, n: string, picture: DrawingContext): Meaning | undefined {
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
		return row(env, picture);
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
 * ExpandTokens(s, asked) expands the macros in s, as \edef does: the text of each meaning (a number or a length is its
 * value; the names looked up by Γ.meaning), read again with the text after it; a name without a meaning stays as
 * written.
 * When asked is true, \noexpand preserves the next token
 * through this expansion. Otherwise it reports a name
 * that is not usable at this place.
 * See section 20, sem-asked.
 * \the is usable before a number or a length only. The groups are read with
 * a stack of their own, not with that of JavaScript (section 39, policy-macro-recursion). The value of a meaning may
 * be the text of a computed value (MadeText), which becomes a part of the text here, as TeX puts the text of a
 * register: only where the user wrote the name of such a meaning (the meanings are made in Macros.ts only).
 * The value of node font (fontKey, FontDecls) keeps the arguments of its declarations as TeX cuts them before it
 * expands them (\fontfamily\sfdefault, \fontsize\s{14}): each is put in a group here.
 */
/** @spec ExpandTokens */
export function expandTokens(
	context: DrawingContext,
	s: UserText,
	asked: boolean = false,
	fontKey?: FontKeyValue
): UserText {
	/** @branch ExpandTokens[run] */
	// (the names looked up as the place looks them up: ResolveMeaning, or TextMeaning in a text reading, a node text or
	// a group of print: Γ.meaning)
	const meaning = context.meaning;
	// (whether no meaning has been expanded yet: the first expansion of a whole value of node font gives the text that
	// its error names; the texts of the expansions are counted by putExpansion, not here: section 39,
	// policy-macro-recursion)
	let first = true;
	// (the groups being read, the outermost first: the text before each, the text after it, and whether it is closed)
	var groups: {out: TeXBuilder; rest: UserText; closed: boolean}[] = [];
	var out = new TeXBuilder();
	for (;;) {
		if (s === "") {
			var g = groups.pop();
			if (g === undefined) {
				return UserText.of(out.finish());
			}
			g.out.append("{");
			g.out.append(out.finish());
			if (g.closed) g.out.append("}");
			out = g.out;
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
						: cs !== undefined && fontKey !== undefined && groups.length === 0 && fontArity(cs) > 0
							? "declaration"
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
				out.join(next.kind === "group" ? rest.substring(0, next.end) : next.text);
				s = UserText.of(rest.substring(next.end));
				break;
			case "the":
				/** @branch ExpandTokens[case x: \the と、meaning の型が数か長さの次の名前 g] */
				out.join(registerText(context, reg as Meaning));
				s = UserText.of(rest.substring(next.end));
				break;
			case "the alone":
				/** @branch ExpandTokens[case x: \the と、ほかのトークンか終わり] */
				throw reportMacroProblem("\\the", "not usable at this place");
			case "meaning":
				/** @branch ExpandTokens[case x: 制御綴り c で meaning(c) = m ≠ ⊥] */
				var u = m as Meaning;
				var a = macroArguments(tk.text, u, {kind: "written", text: UserText.of(s.substring(tk.text.length))});
				Work.expansions++;
				var body = u.emit(context, a.args, a.omitted);
				var k =
					u.type === "length" && u.value !== undefined ? out.cutEnd(COEFFICIENT, (c) => c.index + c[1].length) : null;
				var scaled: MadeText | undefined = undefined;
				if (k !== null) {
					/** @branch ExpandTokens[if m.type が長さで、out が係数の数 n で終わる] */
					// (a number before a length is one length, that number times it: .5\pgflinewidth)
					scaled = valueText(Number(k[2]) * u.value!(context), "length");
				}
				// (the value read on with the text after it, its text counted: Charge)
				s = UserText.of(putExpansion(context, scaled ?? openMeaningText(body), a.rest));
				if (fontKey !== undefined && first && groups.length === 0 && out.length === 0 && TikzUtil.trim(a.rest) === "") {
					/** @branch ExpandTokens[if first and I ≠ ⊥ and 組の外 and out = "" and Trim(r) = ""] */
					fontKey.span = fontKey.span.withText(s);
				}
				first = false;
				break;
			case "declaration":
				/** @branch ExpandTokens[case x: 制御綴り c で I ≠ ⊥、out が組の外、FontArity(c) > 0] */
				const n = fontArity(tk.text);
				let given = "",
					end = 0;
				for (let i = 0; i < n; i++) {
					const argument = TikzUtil.texArgument(rest, end);
					if (argument === undefined || argument.end > rest.length) {
						/** @branch ExpandTokens[if 引数が n 個ない] */
						throw notRight(fontKey!.key, fontKey!.span.text);
					}
					given += "{" + argument.text + "}";
					end = argument.end;
				}
				out.join(tk.text);
				s = UserText.of(given + rest.substring(end));
				break;
			case "group":
				/** @branch ExpandTokens[case x: '{' u '}'] */
				groups.push({out: out, rest: rest, closed: tk.end <= s.length});
				out = new TeXBuilder();
				s = UserText.of(tk.text);
				break;
			default:
				/** @branch ExpandTokens[case x: ほか] */
				// (a name without a meaning stays as written: the rule that reads it gives SyntaxError)
				if (tk.kind === "space") {
					out.append(" ");
				} else {
					out.join(tk.text);
				}
				s = rest;
		}
	}
}

/**
 * The text of an expansion body joined with the input rest after it, as JoinTeX joins them (a space between them when
 * body ends with a control word and rest starts with a letter): the text that ExpandTokens and ExpandStatement read
 * on. The body and the space are counted (Charge of section 20); rest is no expansion and is not.
 */
/** @spec PutExpansion */
export function putExpansion(context: DrawingContext, body: ExpansionText, rest: UserText): string {
	/** @branch PutExpansion[run] */
	const joined: string = TikzUtil.joinTeX<string>(body, rest);
	context.evaluation.charge(joined.length - rest.length);
	return joined;
}

/**
 * ReadAt(v): a written value v, its whole text expanded (as \edef) and read again by the rule of its place
 * (ReadRequired), the errors naming its key (WithReadValue calls it for the written values alone). The argument of a
 * \fontsize in a value of font or node font names that key and its whole value (Env.fontArgument).
 */
/** @spec ReadAt */
export function readAt<T>(context: DrawingContext, v: AST.WrittenValue<T>): T {
	/** @branch ReadAt[run] */
	const argument = context.env.fontArgument;
	const input = argument?.operand === v ? argument.input : undefined;
	return readRequired(
		context,
		v.rule,
		v.t.span.withText(expandTokens(context, v.t.writtenText())),
		input?.key ?? keyOf(v.key),
		input?.span
	);
}

/**
 * ReadWholeMacro(u, f): the value of the macro u, written alone at its place, expanded once and read by the rule of the
 * place, then f of it, as a level of the evaluation (Nested: a whole macro in itself stops by the depth). The whole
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
	// (the whole value of a key that begins with a name without a meaning (mark=\nomk{.5}): the name takes no arguments,
	// and is the error of the value written, below)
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
	const emitted = m.emit(context, c.args, c.omitted);
	// (its text counted, once, before it is read again: Charge)
	context.evaluation.charge(meaningLength(emitted));
	const v = openMeaningText(emitted, "range");
	var a = whole
		? /** @branch ReadWholeMacro[if whole] */ readKeyValue(P!, u.rule, keyValuePart(v))
		: /** @branch ReadWholeMacro[else of if whole] */ Code.read(u.rule, v, {key: P, rule: u.rule, text: v});
	const around = context.inValue;
	// (the use of the value is a level of the evaluation: a value that uses its macro again stops by the depth, Nested)
	const r = context.evaluation.nested(function () {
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
		const a = macroArguments(n, m, {kind: "written", text: UserText.constant("")});
		return {meaning: m, args: a.args, omitted: a.omitted, next: undefined};
	}
	var a = macroArguments(n, m, {kind: "written", text: AST.writtenTextOf({span: t})});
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
 * ReadRequired(R, s, P, w): the text s, expanded already, read again by the rule R in the stage of reading again
 * (ParseContext.reread: the rules that ReadRequired names are read as it says), or SyntaxError where
 * it stops. ReadRequired may receive names preserved by \noexpand.
 * SyntaxError checks the meaning of the name where reading stopped. P is the key whose value s is (undefined where there is
 * none), and reported the text that the error says, s unless s is a part of the value of the key.
 */
/** @spec ReadRequired */
export function readRequired<T>(
	context: DrawingContext,
	R: () => Parser<T>,
	span: AST.SourceSpan,
	P?: string,
	reported: AST.SourceSpan = span
): T {
	/** @branch ReadRequired[run] */
	var r = Code.reading(R, span, true);
	if (r.kind === "stop") {
		throw syntaxError(
			r,
			function (n) {
				return context.meaning(n) !== undefined;
			},
			{key: P, rule: R, text: reported}
		);
	}
	return r.value;
}

/**
 * DefinedHere(): the definitions here (Λ.V, the variables of the loops among them), for an object of a path that is
 * placed when the groups of its place have ended (the labels of the line of a child in a layout, which a \foreach may
 * give).
 */
/** @spec DefinedHere */
export function definitionScope(context: DrawingContext): DefinedScope {
	/** @branch DefinedHere[run] */
	const {V} = context.env;
	return (run) => context.env.bind({V}, run);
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

/**
 * MacroArguments(n, m, source): the arguments of the macro n of the meaning m, from where its call gives them: the text
 * after the macro, whose rest is left (written), or the one argument that TikZJax gives it (given), a name that stays a
 * name here: ExpandStatement puts it into the text of the macro.
 */
export function macroArguments(
	n: string,
	m: Meaning,
	a: WrittenArguments
): {args: UserText[]; rest: UserText; omitted: boolean};
export function macroArguments(n: string, m: Meaning, a: GivenArgument): {args: NameText[]; omitted: boolean};
/** @spec MacroArguments */
export function macroArguments(
	n: string,
	m: Meaning,
	source: WrittenArguments | GivenArgument
): {args: UserText[]; rest: UserText; omitted: boolean} | {args: NameText[]; omitted: boolean} {
	/** @branch MacroArguments[run] */
	const params = m.args;
	if (source.kind === "given") {
		/** @branch MacroArguments[if a が ⟨given x⟩] */
		// (the one mandatory argument of the definition: #1, or #2 after a first argument with a default)
		const mandatory = params.kind === "rule" ? undefined : (m.omitted ?? params).text.trim();
		if (mandatory !== (m.omitted === undefined ? "#1" : "#2")) {
			/** @branch MacroArguments[if m の必須の引数が 1 つでない] */
			throw reportMacroProblem(n, "arguments do not match");
		}
		return {args: [source.name], omitted: m.omitted !== undefined};
	}
	var r = TikzUtil.afterName(n, source.text);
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
