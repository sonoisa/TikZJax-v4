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
 *
 *  ----------------------------------------------------------
 *  This file contains code derived from PGF/TikZ 3.1.12:
 *    tex/generic/pgf/utilities/pgfkeys.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarymindmap.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytrees.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypetri.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypatterns.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytopaths.code.tex
 *    tex/generic/pgf/basiclayer/pgfcoretransformations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarysnakes.code.tex
 *    tex/generic/pgf/modules/pgfmoduledecorations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.text.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryspy.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryautomata.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryer.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryshadows.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryviews.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryquotes.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *    tex/generic/pgf/graphdrawing/tex/tikzlibrarygraphdrawing.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryrdf.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarybackgrounds.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarymatrix.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryfolding.code.tex
 *    tex/generic/pgf/libraries/pgflibrarypatterns.meta.code.tex
 *    tex/generic/pgf/libraries/pgflibraryarrows.meta.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorearrows.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarymath.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/datavisualization/tikzlibrarydatavisualization.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarycalendar.code.tex
 *    tex/generic/pgf/math/pgfmathfloat.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow, Jannis Pohlmann and the PGF/TikZ authors,
 *    Copyright (c) Renée Ahrens, Olof Frahm, Jens Kluttig, Matthias Schulz and Stephan Schuster
 *    (tikzlibrarygraphdrawing.code.tex), Copyright (c) Nico Van Cleemput (tikzlibraryfolding.code.tex), and
 *    Copyright (c) Christian Feuersaenger (pgfmathfloat.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the order of the resolution of a key (pgfkeys), the
 *    argument of a key without a value (\pgfkeysnovalue), the handlers, the unknown keys of /tikz/ and
 *    /pgf/decoration/, the keys pattern and pattern color, the rotations of the unit vectors (rotate around x, y
 *    and z), shift only, the styles of the to paths, the styles of the segments and the triangles of the snakes, the
 *    styles of the forks of the edges from the parent, the styles of the concepts of the sizes of a mindmap, the styles
 *    of the places, the transitions and the tokens of petri nets, the styles of the characters of text effects
 *    along path, the styles of spy and the sizes of the nodes of a spy scope, the styles of the states of automata
 *    and of the nodes of entity-relationship diagrams, the styles of the shadows and of view, the meanings of
 *    the quotes, the styles of subgraph nodes, the styles of RDF statements, picture backgrounds, matrices, folding
 *    nets, arrow tips and the days of a calendar, the defaults of pattern parameters, the code of evaluate and tick
 *    typesetter, the styles of the edges and of the nodes V of a graph, the items with > or < of the nodes of a
 *    graph, the styles of the number format, and the use of the key list of sci generic for an exponent, written over
 *    the key lists read by TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The keys and the styles (section 22 of the specification; the part of pgfkeys).
//
// A key list is read as pgfkeys reads it: each item is a name and its value as TeX code (section 13). The name is
// resolved when the key is used: a key that the user (or TikZJax) defined, then a built-in key, whose value is
// read by its rule then (the table TikzParser.keyValues()), then the unknown keys of the path (a color, an arrow
// specification, a shape). #1 in a style is replaced by the argument in the TeX code of the style when the style
// is used, so that it can stand anywhere, as in pgfkeys.

import {constantSpan, lexTeX} from "../../input/tikz/TexInput.js";
import type TexError from "@mathjax/src/js/input/tex/TexError.js";
import {
	error,
	illegalState,
	notRight,
	reportKeyError,
	reportMacroProblem,
	unknownKind,
	unusable
} from "../../core/tikz/TikzError.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import {blendMode, miterLimit, fillRules} from "../../util/tikz/GraphicValues.js";
import {List} from "../../fp/List.js";
import {Option} from "../../fp/Option.js";
import {AST, NOVALUE, isMissing} from "../../input/tikz/TikzNodes.js";
import type {NoValue, Readable} from "../../input/tikz/TikzNodes.js";
import type {Parser} from "../../fp/Parsers.js";
import {TikzParser, ruleOf} from "../../input/tikz/TikzParser.js";
import type {KeyName, KeyRows, KeyValueRow, KeyValueSpec} from "../../input/tikz/TikzParser.js";
import {Degrees, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {CodeText, Constant} from "../../util/tikz/TikzUtil.js";
import type {MeaningSource} from "./MeaningText.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point} from "../../util/tikz/Geometry.js";
import type {Decimal, ExponentForm} from "../../util/tikz/NumberFormat.js";
import {Colors} from "../../util/tikz/Colors.js";
import {colorFields} from "./GraphicWrites.js";
import {Code, QuoteMeanings, fieldOf} from "./Env.js";
import type {EnvField, KeyArg, KeyFamily, PaintValue} from "./Env.js";
import {
	Made,
	expandTokens,
	madeText,
	pgfmathText,
	pgfmathValue,
	readKeyValue,
	captureKeyOperand,
	currentNameText,
	getKeyValue,
	readRequired,
	userMeaning
} from "./Macros.js";
import {Read, readAngle, withReadValue} from "./Read.js";
import {Transforms} from "./Transforms.js";
import {Modes} from "./Modes.js";
import {KeyTable, PERIOD_SEPARATORS, codeArgument, itemValue, keyPart, keyText} from "./Repositories.js";
import {shapeKeyDrawsWithoutValue} from "../../util/tikz/ShapeKeyDeclarations.js";
import type {
	CodePart,
	ComputedTextExtent,
	KeyArgs,
	KeyCode,
	KeyRecord,
	KeyText,
	MadeArgument,
	TextExtentSetting,
	TextSizeValue,
	ValueRequired,
	WrittenCodePart
} from "./Repositories.js";
import type {DrawingContext} from "./DrawingContext.js";

/**
 * The value that the effect of a built-in key whose rule gives T gets (Env): the value as TryReadKeyValue reads it (a
 * written value and a whole macro are read where the effect uses them: the readers of Keys, Read).
 */
export type {KeyArg};

/**
 * The value that the effect of the built-in key of the row S gets: KeyArg of the type of its rule, the value that
 * TikZJax computes for the row besides (Degrees for a key of an angle: KeyValueRow), or also Missing where the row lets
 * the effect get it (a row =? without a default, and =*: KeyValueRow.missing); Missing for a key without a value. A key
 * whose value is required never gets Missing (Builtin gives the error of a value required first).
 */
export type KeyArgOf<S> =
	S extends KeyValueRow<infer T, infer M, infer C>
		? M extends true
			? KeyArg<T> | Exclude<C, undefined> | NoValue
			: KeyArg<T> | Exclude<C, undefined>
		: NoValue;

/** The effect of a built-in key that gets the value A (KeyArgOf), and the text of the value (NOVALUE without one). */
export type KeyEffect<A> = (context: DrawingContext, v: A, text: OrdinaryKeyValue) => void;

/** The effect of the built-in key of the name N: the type of its written value comes from its table row. */
export type KeyEffectOf<N extends KeyName> = KeyEffect<KeyArgOf<KeyRows[N]>>;

/**
 * A row of the table of the effects of the built-in keys: the use of the key with the text of its value (the effect of
 * the key with the value read by the rule of its row of the table of the values, ReadKeyValue: Keys.define).
 */
interface EffectRow {
	use: (context: DrawingContext, P: string, V: UserKeyValue) => void;
}

/** A style of an object that StyledOptions tries (s/.try=v): its name, and its value (Missing for none). */
type StyleTry = {readonly name: string; readonly value: OrdinaryKeyValue};

/** The options of StyledOptions: a list of options, or an option that may be omitted (a List or an Option). */
type OptionsList = {foreach(f: (o: AST.Options) => void): void};

/**
 * The value given to a key: TeX code (KeyText), a value that TikZJax computed (Made: a built-in key gets the value,
 * and a code takes its text, MadeText), or NOVALUE; each kind told by its field kind.
 */
export type UserKeyValue = KeyText | Made | NoValue;
export type OrdinaryKeyValue = KeyText | Made<AST.MadeValue | Degrees> | NoValue;
type RuleValue = KeyArg<AST.KeyValueShape> | Degrees | NoValue;
type ApplyComputed = (context: DrawingContext, value: Made<ComputedTextExtent>) => void;

/** The default of TikZ in the row of a key (the forms optional and empty may have one), undefined for none. */
function rowDefault(spec: KeyValueSpec): UserText | undefined {
	switch (spec.form) {
		case "optional":
		case "empty":
			return spec.default;
		case "none":
		case "required":
		case "value required":
			return undefined;
		default:
			throw unknownKind(spec);
	}
}

// the keys whose effects TikZ keeps for the use of the path (\tikz@addoption of tikz.code.tex: the drawing
// attributes and transform canvas); draw and fill are such keys only with a color, and pattern only with a name
// (tikzlibrarypatterns.code.tex 22), which their effects tell by the value read. path fading is a mode, which
// counts as an option when the path is used (tikz.code.tex 553-563, 2245-2250)
// (the styles of these, as thick and dashed, are counted by their contents)
const deferredKeys = [
	"color",
	"line width",
	"line cap",
	"cap",
	"line join",
	"miter limit",
	"dash pattern",
	"dash phase",
	"dash",
	"dash expand off",
	"draw opacity",
	"fill opacity",
	"opacity",
	"even odd rule",
	"nonzero rule",
	"transform canvas"
].map(function (n) {
	return "/tikz/" + n;
});

/**
 * Defines the effect of the built-in key of the name: the row of the key in the table of the values (TikzParser.keyValues())
 * is the one source of its rule, which reads its value (ReadKeyValue) and gives the type of the value that the effect
 * gets (KeyEffectOf). The value is Missing only for a key without a value, or one used without a value whose row lets
 * it be omitted without a default (Builtin stops a key whose value is required first).
 * A key with another way to read its value has its own definer: an operand of a coordinate system (defineOperandKey),
 * a vertical text dimension (defineTextExtentKey).
 */
function defineKey<N extends KeyName>(name: N, effect: KeyEffectOf<N>): void {
	registerEffect(name, effect, readKeyValue);
}

/**
 * Defines the key of an operand of a coordinate system: it keeps its written value as an operand, read by
 * CaptureKeyOperand, which fixes its syntactic boundary (section 24).
 */
function defineOperandKey<N extends KeyName>(name: N, effect: KeyEffectOf<N>): void {
	registerEffect(name, effect, captureKeyOperand);
}

/** The receiver of a computed text extent in the definition of a text dimension key. */
type ComputedReceiver = (context: DrawingContext, value: ComputedTextExtent) => void;

/** The keys that receive a computed text extent (Made.textExtent): the vertical text dimensions. */
type TextExtentKey = "/tikz/text height" | "/tikz/text depth";

/**
 * Defines a vertical text dimension key: it installs the setting of the extent (TextExtent of a written size, or the
 * procedure of a computed one) by install, and returns the application of a computed extent to the same key.
 */
function defineTextExtentKey(
	name: TextExtentKey,
	install: (context: DrawingContext, setting: TextExtentSetting) => void
): ApplyComputed {
	const effect: KeyEffectOf<TextExtentKey> = (context, value) => install(context, textExtent(value));
	const computed: ComputedReceiver = (context, value) => install(context, value.evaluate);
	registerEffect(name, effect, readKeyValue, computed);
	return (context, value) => applyKey(context, name, value);
}

/**
 * The one place that tells the kind of a value given to a key: a computed text extent goes to the receiver of a text
 * dimension key, the only definition that has one (defineTextExtentKey); any other value to the ordinary effect.
 */
function receiveKeyValue(
	input: UserKeyValue,
	ordinary: (value: OrdinaryKeyValue) => void,
	computed?: (value: ComputedTextExtent) => void
): void {
	if (input.kind !== "made") return ordinary(input);
	const value = input.value;
	if (value.reading !== "text-extent") return ordinary({...input, value});
	if (computed === undefined) throw illegalState("a computed text extent reached a key without a reader for it");
	computed(value);
}

/**
 * The effect of the key of the name, with the way to read its value (and the receiver of a computed text extent): the
 * one registration of the definers above, each of which gives the effect of its row (KeyEffectOf).
 */
function registerEffect<N extends KeyName>(
	name: N,
	effect: KeyEffectOf<N>,
	read: typeof readKeyValue,
	computed?: ComputedReceiver
): void;
function registerEffect(
	name: string,
	effect: KeyEffect<RuleValue>,
	read: typeof readKeyValue,
	computed?: ComputedReceiver
): void {
	const row = TikzParser.keyValues()[name];
	effects[name] = {
		use: function (context, P, input) {
			receiveKeyValue(
				input,
				(V) => {
					if (row.form === "none") {
						effect(context, NOVALUE, V);
						return;
					}
					switch (V.kind) {
						case "missing":
							effect(context, NOVALUE, V);
							break;
						case "text":
							effect(context, read(P, row.rule, V.span), V);
							break;
						case "made":
							// (a value that TikZJax computed is the AST of the rule already: ⟪c⟫)
							effect(context, V.value, V);
							break;
						default:
							throw unknownKind(V);
					}
				},
				computed && ((value) => computed(context, value))
			);
		}
	};
}

/** TextExtent(v): the setting of a vertical text dimension from its written size v, read when the box is made. */
/** @spec TextExtent */
function textExtent(v: TextSizeValue): TextExtentSetting {
	/** @branch TextExtent[run] */
	return (read) => read(v);
}

/** A written part of .style (key list) or .code (statements). */
function writtenPart<K extends "style" | "code">(kind: K, written: AST.Text<UserText>): WrittenCodePart<K> {
	return {kind, written};
}

/** The arguments of a code: n arguments of TeX (one is the value: the case 1 of KeyArguments). */
function countArgs(n: number): KeyArgs {
	return n === 1 ? {kind: "one"} : {kind: "count", count: n};
}

/** The arguments of a code: a parameter text of TeX that the value is matched against. */
function patternArgs<S extends string>(p: CodeText<S>): KeyArgs {
	return {kind: "pattern", pattern: UserText.constant(p)};
}

/** The style of the keys that TikZJax writes, as a part of a code. */
function stylePart<S extends string>(keys: Constant<S>): WrittenCodePart<"style"> {
	return writtenPart("style", new AST.Text<UserText>(constantSpan(keys)));
}

/** The code of the parts with one argument. */
function codeOf(...parts: CodePart[]): KeyCode {
	return {parts, args: countArgs(1)};
}

/** The procedure f of TikZJax as a part of a code or an item of a key list (Keys.native). */
function native(name: string, f: (context: DrawingContext) => void): AST.Native {
	return new AST.Native(name, f as (context: object) => void);
}

/** The record of P, or the empty record. */
function recordOf(context: DrawingContext, P: string): KeyRecord {
	var r = context.env.K.get(P);
	return r !== undefined ? r : {code: undefined, value: undefined, default: undefined};
}

/**
 * The parameter text of the definition of a code with the arguments a, which CheckDefinition reads: the parameter
 * text a, or #1…#n for n arguments (\pgfkeysdef, \pgfkeysdefargs: pgfkeys.code.tex 680-712, which end it by \pgfeov:
 * so #1# of .code args is an illegal parameter, as a # at the end is). The value of the key is matched against it to
 * its end by TexMatch (KeyArguments).
 */
function parameterText(a: KeyArgs): string {
	switch (a.kind) {
		case "pattern":
			return a.pattern;
		case "one":
			return "#1";
		case "count":
			return Array.from({length: a.count}, function (_, i) {
				return "#" + (i + 1);
			}).join("");
		default:
			throw unknownKind(a);
	}
}

/** Changes fields of the record of P (its value P, its default P/.@def), keeping the others. */
function putRecord(context: DrawingContext, P: string, change: Partial<KeyRecord>): void {
	context.env.K = context.env.K.set(P, Object.assign({}, recordOf(context, P), change));
}

/** The name of the key n under the path P (P/n): a key of a path that a handler defines, such as P/.unknown. */
function childKey(P: string, n: string): string {
	return P + "/" + n;
}

// the key of the unknown keys of /tikz, whose built-in code reads the colors, the arrows, the shapes, … (Arrows.ts):
// its code cannot be replaced, only added to (SetCode; section 38, issue-tikz-unknown-replaced)
const TIKZ_UNKNOWN = childKey("/tikz", ".unknown");

/** The part of the code of the built-in key P of the row spec: its effect with the value of the key in use (Builtin). */
function builtinPart(P: string, spec: KeyValueSpec): AST.Native {
	return native(P, function (c) {
		builtin(c, P, spec, Keys.currentValue(c));
	});
}

/** A code of a key that a handler gives it: the key and its code (SetCode). */
interface CodeDefinition {
	readonly key: string;
	readonly code: KeyCode;
}

/**
 * DefineCode(P, code): the code of P is code; each part of TeX code (a style, a code of the user) is a definition of
 * TeX with the parameters of its arguments, checked as one (\pgfkeysdef, \pgfkeysdefargs: pgfkeys.code.tex 680-710).
 */
/** @spec DefineCode */
function defineCode(context: DrawingContext, P: string, code: KeyCode): void {
	/** @branch DefineCode[run] */
	code.parts.forEach(function (part) {
		switch (part.kind) {
			case "code":
				TikzUtil.checkDefinition(P, parameterText(code.args), part.written.text);
				break;
			case "style":
				TikzUtil.checkDefinition(P, parameterText(code.args), part.written.text);
				break;
			case "native":
				// (a procedure of TikZJax is no definition of TeX)
				break;
			default:
				throw unknownKind(part);
		}
	});
	putRecord(context, P, {code: code});
}

/**
 * SetCode(d…): the codes of the definitions d, each of which replaces the code of its key (DefineCode); a handler that
 * defines more keys than one (.is choice) gives them together. The code of /tikz/.unknown is not replaced: the
 * definitions are checked before any is made, a definition of that key is a name not usable in TikZJax (section 38,
 * issue-tikz-unknown-replaced: TikZ would lose its reading of the colors, the arrows and the shapes).
 */
/** @spec SetCode */
function setCode(context: DrawingContext, ...definitions: CodeDefinition[]): void {
	/** @branch SetCode[run] */
	for (const d of definitions) {
		if (d.key === TIKZ_UNKNOWN) {
			/** @branch SetCode[if d.key = /tikz/.unknown] */
			throw reportMacroProblem(d.key, "not usable in TikZJax");
		}
	}
	definitions.forEach(function (d) {
		defineCode(context, d.key, d.code);
	});
}

/**
 * AddCode(P, before, after): the parts before put before the code of P and the parts after after it, with the
 * arguments of the code (.add code and the handlers made of it reuse P/.@args, pgfkeys.code.tex 815-853, 867-869,
 * 886-893, 951-953); each part runs as its own statements (RunKey; section 38, issue-separate-code-parts).
 */
/** @spec AddCode */
function addCode(context: DrawingContext, P: string, before: CodePart[], after: CodePart[]): void {
	/** @branch AddCode[run] */
	var code = recordOf(context, P).code;
	defineCode(context, P, {
		parts: [...before, ...currentCode(context, P), ...after],
		args: code !== undefined ? code.args : countArgs(1)
	});
}

/**
 * The parts of the code of the key P that .append code adds to: its code; for a built-in key with a code (a key of
 * the key table that does not keep the text of its value: its code is a procedure of TikZJax), its effect with the
 * value of the key in use; for a key without a code (one with a value only, and a built-in key that keeps the text
 * of its value, which PGF declares with .initial), the store of the argument of the code (\pgfkeyssetvalue{P}{##1}
 * of the code \pgfkeys@temp##1\pgfeov, pgfkeys.code.tex 840-848, a procedure of TikZJax: \pgfkeyssetvalue is not
 * usable in TikZJax), which a key used without a value does not change (ValueKey, section 22).
 */
/** @spec CurrentCode */
function currentCode(context: DrawingContext, P: string): CodePart[] {
	/** @branch CurrentCode[run] */
	var r = context.env.K.get(P);
	if (r !== undefined && r.code !== undefined) {
		/** @branch CurrentCode[if Λ.K(P) にコード c がある] */
		return r.code.parts;
	}
	var spec = TikzUtil.lookup(TikzParser.keyValues(), P);
	if (spec !== undefined && !KeyTable.isBuiltinValue(P)) {
		/** @branch CurrentCode[if P がコードを持つ組み込みのキー] */
		return [builtinPart(P, spec)];
	}
	// (the code \pgfkeyssetvalue{P}{##1} stores the argument of the code: pgfkeys.code.tex 842; without a value it
	// stores nothing and puts nothing, as the value \pgfkeysnovalue is no value: ValueKey is not used)
	return [
		Keys.native(P, function (c) {
			const V = codeArgument(Keys.currentValue(c));
			if (!isMissing(V)) {
				/** @branch CurrentCode[if c.value ≠ Missing] */
				storeKeyValue(c, P, V);
			}
		})
	];
}

/** The value record shared by key consumers and the expansion of \\pgfkeysvalueof. */
/** @spec StoredKeyValue */
function storedKeyValue(context: DrawingContext, P: string): KeyText | Made {
	/** @branch StoredKeyValue[run] */
	return new NameTable("key", {get: (name) => context.env.K.get(name)?.value}).get(P);
}

/**
 * StoredValueText(P): the text of the value of the key P (StoredKeyValue), with its source: a text that the user wrote
 * with its range (its origin tells a value that .evaluated computed: SourceOrigin), or the text of a value that TikZJax
 * computed (MadeText). The one procedure that makes a text of the value of a key, which \pgfkeysvalueof puts
 * (KeyValueText), .get copies (GetKeyValue) and a key with a value only puts where it is used without a value
 * (ValueKey).
 */
/** @spec StoredValueText */
function storedValueText(context: DrawingContext, P: string): MeaningSource {
	/** @branch StoredValueText[run] */
	const v = storedKeyValue(context, P);
	switch (v.kind) {
		case "text":
			/** @branch StoredValueText[case v: 文字] */
			return {kind: "written", text: v.text, span: v.span};
		case "made":
			/** @branch StoredValueText[case v: ⟨e⟩] */
			return {kind: "value", text: v.text};
		default:
			throw unknownKind(v);
	}
}

/** The input of the text s of a value with its origin (SourceOrigin), which the output of a command reads (ValueKey). */
function sourceInput(s: MeaningSource): AST.SourceSpan {
	switch (s.kind) {
		case "written":
			return s.span ?? lexTeX(s.text).span();
		case "value": {
			const span = lexTeX(s.text).span();
			return span.withText(s.text, span, "value");
		}
		default:
			throw unknownKind(s);
	}
}

type StoredKey = keyof typeof KeyTable.builtinValueKeys;
function readStoredKey<N extends StoredKey>(context: DrawingContext, P: N): KeyArgOf<KeyRows[N]>;
/** Read the stored value by the same rule as a value supplied to the key. */
/** @spec ReadStoredKey */
function readStoredKey(context: DrawingContext, P: StoredKey): RuleValue {
	/** @branch ReadStoredKey[run] */
	const row = TikzParser.keyValues()[P];
	if (row.form === "none") return NOVALUE;
	// (the kind of the stored value is told by receiveKeyValue: no stored key receives a computed text extent)
	let read: RuleValue = NOVALUE;
	receiveKeyValue(storedKeyValue(context, P), (V) => {
		read = V.kind === "made" ? V.value : V.kind === "text" ? readKeyValue(P, row.rule, V.span) : NOVALUE;
	});
	return read;
}

/**
 * StoreKeyValue(P, s): the text of the value of the key P (.initial, a key with a value only), which \pgfkeysvalueof
 * reads (KeyValueText); the record keeps its code and its default. A built-in key that keeps the text of its value
 * (KeyTable.builtinValueKeys) is one whose value PGF reads where it uses it (pgfk@P), so its value given is its
 * effect (Builtin, which keeps the text).
 */
/** @spec StoreKeyValue */
function storeKeyValue(context: DrawingContext, P: string, s: KeyText | Made): void {
	/** @branch StoreKeyValue[run] */
	var spec = TikzUtil.lookup(TikzParser.keyValues(), P);
	if (KeyTable.isBuiltinValue(P) && spec !== undefined) {
		/** @branch StoreKeyValue[if P が値を持つ組み込みのキー] */
		builtin(context, P, spec, s);
		return;
	}
	putRecord(context, P, {value: s});
}

/**
 * TryKey(P): the use of the key P if it is defined, else undefined: as pgfkeys, its code (the user's and TikZJax's in
 * Λ.K), a built-in key (whose value does not change what it does), a key with a value only, then a handler of its
 * path (\pgfkeys@case@one to \pgfkeys@case@three, pgfkeys.code.tex 422-456). A handler of a path of keys that the
 * user cannot change (the errors), and a handler that TikZJax does not have, are names not usable in TikZJax
 * (Unusable, section 20).
 */
/** @spec TryKey */
function tryKey(context: DrawingContext, P: string): KeyUse<UserKeyValue> | undefined {
	/** @branch TryKey[run] */
	var r = context.env.K.get(P);
	if (r !== undefined && r.code !== undefined) {
		/** @branch TryKey[if r ≠ ⊥ and r.code ≠ ⊥] */
		var code = r.code;
		return function (V) {
			runKey(context, P, V, code);
		};
	}
	var spec = TikzUtil.lookup(TikzParser.keyValues(), P);
	if (spec !== undefined) {
		/** @branch TryKey[if P が 13 章のキーの表にある] */
		var row = spec;
		return function (V) {
			builtin(context, P, row, V);
		};
	}
	if (r !== undefined && r.value !== undefined) {
		/** @branch TryKey[if r ≠ ⊥ and r.value ≠ ⊥] */
		return function (V) {
			valueKey(context, P, V);
		};
	}
	// (the full name is split at its last "/" outside braces into the path and the name, as \pgfkeys@split@path
	// does (\pgfkeys@splitter, pgfkeys.code.tex 579-592); a name .h is the handler h of the path)
	var i = TikzUtil.lastOutsideBraces(P, "/");
	var m = P.substring(i + 1),
		path = P.substring(0, i);
	var handler = m.charAt(0) === "." ? handlerOf(m.substring(1)) : undefined;
	if (handler !== undefined) {
		/** @branch TryKey[if m が ".h" で h がハンドラの名前] */
		if (unusable(path)) {
			/** @branch TryKey[if Unusable(path)] */
			throw reportMacroProblem(path, "not usable in TikZJax");
		}
		var h = handler;
		return function (V) {
			h(context, path, V);
		};
	}
	if (unusable(P)) {
		/** @branch TryKey[if Unusable(P)] */
		throw reportMacroProblem(P, "not usable in TikZJax");
	}
	if (unusable(m)) {
		/** @branch TryKey[if Unusable(m)] */
		throw reportMacroProblem(m, "not usable in TikZJax");
	}
	return undefined;
}

/**
 * ValueKey(P, V): the key P without a code used with the value V (\pgfkeys@case@two@extern, pgfkeys.code.tex
 * 437-448): its value is stored; used without a value, TikZ puts its value as TeX code, which is a text on the page and
 * in the text of a node: there the output of the command reads the text of the value (StoredValueText) with its origin
 * (CommandOutput.text); in a picture, out of the texts of its nodes, it does nothing (section 38,
 * issue-valued-key-without-value).
 */
/** @spec ValueKey */
function valueKey(context: DrawingContext, P: string, V: UserKeyValue): void {
	/** @branch ValueKey[run] */
	if (isMissing(V)) {
		/** @branch ValueKey[if c.value = Missing] */
		const output = context.output;
		if (output?.kind === "command") {
			/** @branch ValueKey[if Γ.output.kind = command] */
			output.text(context, sourceInput(storedValueText(context, P)));
		}
		return;
	}
	storeKeyValue(context, P, V);
}

/**
 * Builtin(P, V): the built-in key P used with the value V, read by the rule of its row; a key whose row has no rule,
 * or used without a value, is used without one (KeyEffect), or is the error of a value required. The text that it reads
 * is the argument of its code (CodeArgument), but a built-in key that keeps the text of its value (one that PGF declares
 * with .initial) keeps V and reads that text where it uses it, as PGF reads pgfk@P.
 */
/** @spec Builtin */
function builtin(context: DrawingContext, full: string, spec: KeyValueSpec, V: UserKeyValue): void {
	/** @branch Builtin[run] */
	if (deferredKeys.indexOf(full) >= 0) {
		/** @branch Builtin[if P がパスのオプションのキー] */
		context.env.pathOptions = true;
	}
	var kept = KeyTable.isBuiltinValue(full);
	var t = kept
		? /** @branch Builtin[if P が値を持つ組み込みのキー] */ V
		: /** @branch Builtin[else of if P が値を持つ組み込みのキー] */ codeArgument(V);
	if (spec.form === "none" || isMissing(t)) {
		/** @branch Builtin[if R がない or V = Missing] */
		// (a key whose code needs a value, used without one: one whose row does not let its effect get Missing (= R,
		// =! R, and a row with a default that is not empty: its effect has no copy of the default, as its effect in a
		// code with \pgfkeysnovalue, CurrentCode), or one whose default the user removed (.default without a value:
		// the default \pgfkeysnovalue), an empty default too; TikZ gives its code \pgfkeysnovalue, which does what
		// the code happens to do with it; section 38, issue-key-code-without-value)
		var d = recordOf(context, full).default;
		var removed = d !== undefined && isMissing(d);
		if (spec.form !== "none" && (!spec.missing || removed)) {
			/** @branch Builtin[if R がある and (行が Missing を渡さない or Λ.K(P).default = Missing)] */
			throw reportKeyError("value required", full);
		}
		// (a key without a value ignores a value given to it, as the keys of TikZ do)
		keyEffect(context, full, NOVALUE);
		return;
	}
	// (the value is read by ReadKeyValue in the effect of the row, whose error for a value that it does not read is
	// NotRight: that of a boolean expected for a boolean value, for every key)
	keyEffect(context, full, t);
	// (a key that PGF declares with .initial keeps the text of its value, as pgfk@key: t is V for it)
	if (kept) {
		/** @branch Builtin[if P が値を持つ組み込みのキー #2] */
		putRecord(context, full, {value: t});
	}
}

/** The definition of a style by TikZJax: the parts that replace the code of the key name, or that are added to it. */
interface KeyDefinition {
	operation: "replace" | "append";
	name: string;
	parts: CodePart[];
}

/** name/.style of the parts. */
function replaceStyle(name: string, ...parts: CodePart[]): KeyDefinition {
	return {operation: "replace", name, parts};
}

/** name/.append style of the parts. */
function appendStyle(name: string, ...parts: CodePart[]): KeyDefinition {
	return {operation: "append", name, parts};
}

/**
 * The styles of the concepts of the four sizes of a mindmap, in the order root concept, level 1 concept to
 * level 4 concept (tikzlibrarymindmap.code.tex 289-309, 313-332, 339-364, 371-396): standard has their initial
 * definitions, and the other sizes replace them when small mindmap, large mindmap and huge mindmap are used
 * (KEY_DEFINITIONS). The sibling angles are angles of TikZJax, read as degrees in any trig format (section 38,
 * issue-trig-format-rad).
 */
const MINDMAP_SIZES = {
	"standard": [
		replaceStyle("/tikz/root concept", stylePart("minimum size=4cm, text width=3.5cm, font=\\large")),
		replaceStyle(
			"/tikz/level 1 concept",
			stylePart("minimum size=2.25cm, level distance=5cm, text width=2cm, font=\\small"),
			siblingAnglePart(60)
		),
		replaceStyle(
			"/tikz/level 2 concept",
			stylePart("minimum size=1.75cm, level distance=2.9cm, text width=1.5cm, font=\\footnotesize"),
			siblingAnglePart(60)
		),
		replaceStyle(
			"/tikz/level 3 concept",
			stylePart("minimum size=1.15cm, text width=1cm, level distance=2.4cm, font=\\tiny"),
			siblingAnglePart(30)
		),
		replaceStyle(
			"/tikz/level 4 concept",
			stylePart("minimum size=0.9cm, text width=0.7cm, level distance=1.85cm, font=\\tiny"),
			siblingAnglePart(30)
		)
	],
	"small": [
		replaceStyle("/tikz/root concept", stylePart("minimum size=2.3cm, text width=2.1cm, font=\\footnotesize")),
		replaceStyle(
			"/tikz/level 1 concept",
			stylePart("minimum size=1.5cm, level distance=2.8cm, text width=1.4cm, font=\\scriptsize"),
			siblingAnglePart(75)
		),
		replaceStyle(
			"/tikz/level 2 concept",
			stylePart("minimum size=1.1cm, level distance=2.2cm, text width=1.1cm, font=\\tiny"),
			siblingAnglePart(60)
		),
		replaceStyle("/tikz/level 3 concept", stylePart("level 2 concept"), siblingAnglePart(30), stylePart("font=\\tiny")),
		replaceStyle("/tikz/level 4 concept", stylePart("level 3 concept"))
	],
	"large": [
		replaceStyle("/tikz/root concept", stylePart("minimum size=5.6cm, text width=4.5cm, font=\\Large")),
		replaceStyle(
			"/tikz/level 1 concept",
			stylePart("minimum size=3.2cm, level distance=7cm, text width=2.8cm, font="),
			siblingAnglePart(60)
		),
		replaceStyle(
			"/tikz/level 2 concept",
			stylePart("minimum size=2.45cm, level distance=4cm, text width=2.2cm, font=\\small"),
			siblingAnglePart(60)
		),
		replaceStyle(
			"/tikz/level 3 concept",
			stylePart("minimum size=1.63cm, text width=1.4cm, level distance=3.38cm, font=\\scriptsize"),
			siblingAnglePart(30)
		),
		replaceStyle(
			"/tikz/level 4 concept",
			stylePart("minimum size=1.27cm, text width=1cm, level distance=2.60cm, font=\\tiny"),
			siblingAnglePart(30)
		)
	],
	"huge": [
		replaceStyle("/tikz/root concept", stylePart("minimum size=8cm, text width=7cm, font=\\huge")),
		replaceStyle(
			"/tikz/level 1 concept",
			stylePart("minimum size=4.5cm, level distance=10cm, text width=4cm, font=\\large"),
			siblingAnglePart(60)
		),
		replaceStyle(
			"/tikz/level 2 concept",
			stylePart("minimum size=3.5cm, level distance=5.8cm, text width=3cm, font="),
			siblingAnglePart(60)
		),
		replaceStyle(
			"/tikz/level 3 concept",
			stylePart("minimum size=2.3cm, text width=2cm, level distance=4.8cm, font=\\footnotesize"),
			siblingAnglePart(30)
		),
		replaceStyle(
			"/tikz/level 4 concept",
			stylePart("minimum size=1.7cm, text width=1.4cm, level distance=3.7cm, font=\\scriptsize"),
			siblingAnglePart(30)
		)
	]
} as const satisfies Record<string, readonly KeyDefinition[]>;

/** The key sibling angle with the angle of x degrees of TikZJax, as a part of a style. */
function siblingAnglePart(x: number): AST.Native {
	return native("sibling angle", (c) => applyKey(c, "/tikz/sibling angle", Made.angle(x)));
}

/**
 * The styles that a built-in key defines (replaceStyle) or extends (appendStyle) when it is used, by the key: the
 * directions of the options of a quote (direction shorthands, which sets the codes of the directions to \pgfkeysalso of
 * the positions of the label and of the pin: tikzlibraryquotes.code.tex 65-87), the edges from the parent of grow cyclic
 * (edge from parent/.append style={reset cm}: tikzlibrarytrees.code.tex 63-66), the children and the levels of
 * mindmap (tikzlibrarymindmap.code.tex 274-285), the concepts of the sizes of a mindmap (MINDMAP_SIZES), and the sizes
 * of the nodes of the spies of spy scope (tikzlibraryspy.code.tex 41-43). Keys.defineByTable makes them.
 */
const KEY_DEFINITIONS = {
	"/tikz/direction shorthands": [
		// (TikZ writes the angles of the directions, which TikZJax writes as the words of the same angles, so that they
		// are the same in any trig format: the words of the label positions, tikz.code.tex 907-914)
		replaceStyle("/tikz/centered", stylePart("label position=center, pin position=center")),
		replaceStyle("/tikz/above", stylePart("label position=above, pin position=above")),
		replaceStyle("/tikz/below", stylePart("label position=below, pin position=below")),
		replaceStyle("/tikz/left", stylePart("label position=left, pin position=left")),
		replaceStyle("/tikz/right", stylePart("label position=right, pin position=right")),
		replaceStyle("/tikz/above left", stylePart("label position=above left, pin position=above left")),
		replaceStyle("/tikz/above right", stylePart("label position=above right, pin position=above right")),
		replaceStyle("/tikz/below left", stylePart("label position=below left, pin position=below left")),
		replaceStyle("/tikz/below right", stylePart("label position=below right, pin position=below right"))
	],
	"/tikz/grow cyclic": [appendStyle("/tikz/edge from parent", stylePart("reset cm"))],
	// (the styles that mindmap extends: tikzlibrarymindmap.code.tex 274-285; its keys are a code: Mindmap.ts)
	"/tikz/mindmap": [
		appendStyle("/tikz/every child", stylePart("bar setting")),
		appendStyle("/tikz/level 1", stylePart("level 1 concept")),
		appendStyle("/tikz/level 2", stylePart("level 2 concept")),
		appendStyle("/tikz/level 3", stylePart("level 3 concept")),
		appendStyle("/tikz/level 4", stylePart("level 4 concept"))
	],
	// (the concepts of the sizes of a mindmap; the other keys of the sizes: Mindmap.ts)
	"/tikz/small mindmap": MINDMAP_SIZES.small,
	"/tikz/large mindmap": MINDMAP_SIZES.large,
	"/tikz/huge mindmap": MINDMAP_SIZES.huge,
	// (the sizes of the nodes of the spies of a spy scope: tikzlibraryspy.code.tex 41-43; its other keys: Spy.ts)
	"/tikz/spy scope": [
		replaceStyle("/tikz/size", stylePart("minimum size={#1}")),
		replaceStyle("/tikz/height", stylePart("minimum height={#1}")),
		replaceStyle("/tikz/width", stylePart("minimum width={#1}"))
	]
} as const satisfies Record<string, readonly KeyDefinition[]>;

/**
 * The keys whose values a procedure of TikZJax gives (Keys.storeTableValue): the built-in keys that keep the texts of
 * their values (KeyTable.builtinValueKeys), and the mark info of markings (section 22, the table of the keys).
 */
type TableValueKey =
	| keyof typeof KeyTable.builtinValueKeys
	| "/pgf/decoration/mark info/sequence number"
	| "/pgf/decoration/mark info/distance from start";

/**
 * The TeX code of the value of a handler: omitted, it is \pgfkeysnovalue in pgfkeys, which expands to nothing, so ""
 * where the value is put as code or text.
 */
function handlerText(V: KeyText | NoValue): UserText {
	return isMissing(V) ? UserText.constant("") : V.text;
}

function handlerCode(V: KeyText | NoValue): AST.Text<UserText> {
	return new AST.Text<UserText>(isMissing(V) ? constantSpan("") : V.span);
}

/**
 * MacroBody(code, args) (section 20) as the text that a code reads: the written range when nothing was replaced, else
 * the text made (SourceSpan.withText; the errors show its line: SyntaxError), as in a statement macro (ExpandStatement).
 */
function substituteCode(code: AST.Text<UserText>, args: (KeyText | NoValue)[]): AST.Text<UserText> {
	const body = TikzUtil.macroBody(code.text, args.map(handlerText));
	return new AST.Text<UserText>(code.span.withText(body));
}

/**
 * CodeValue(V): the value V of a key where a code of the state reads it as TeX code (a style or a code of the
 * user, a handler, the code of .store in, the code of tick typesetter): omitted, the argument of the code
 * (CodeArgument), or the text of a value that TikZJax computed (MadeArgument). A built-in key receives the computed
 * value; a code of the user that
 * replaced the code of such a key takes the text of the value (MadeText), as TikZ applies these keys with .expanded,
 * the \edef of a macro of TikZ whose value is the computed value (/pgf/minimum size/.expanded=\tikz@lib@circle@size,
 * tikzlibrarythrough.code.tex 34; start radius/.expanded=\the\pgf@xa, tikzlibrarymindmap.code.tex 118; pgfkeys.code.tex
 * 1039), which gives that text. The key list of sci generic takes the texts of the exponent, of the flag of the sign
 * and of the mantissa of a number (ExponentForm). CodeValue expands no macro: it makes the text of the computed value
 * (MadeText), as a maker of a text. It is not exported: the application of a key (TryKey, RunKey, the codes of the
 * handlers), CodeText and ExponentForm are the places where the text of a computed value becomes a text that such a
 * code reads.
 */
/** @spec CodeValue */
function codeValue(V: KeyText | MadeArgument | NoValue): KeyText | NoValue {
	/** @branch CodeValue[run] */
	switch (V.kind) {
		case "missing":
			/** @branch CodeValue[case V: Missing] */
			return V;
		case "text":
			/** @branch CodeValue[case V: 文字] */
			return codeArgument(V);
		case "made":
			/** @branch CodeValue[case V: ⟨e⟩] */
			return keyText(lexTeX(UserText.of(madeText(V))).span());
		default:
			throw unknownKind(V);
	}
}

/**
 * KeyArguments(P, a, V): the arguments of the value V of the key P, whose code has the arguments a (V omitted is
 * NOVALUE, Missing of the specification):
 * - one argument: the value (\pgfkeysdef, pgfkeys.code.tex 680-684);
 * - a parameter text: TexMatch of the parameter text and the value to its end (\pgfkeysdefargs, 707-712, ends both
 *   by \pgfeov; V omitted is empty);
 * - n arguments: n undelimited arguments (TexMatch of #1…#n), which are the whole value (\pgfkeysdefnargs, 761-800); V
 *   omitted is no argument for 0, and the argument omitted for 1.
 * A value that does not have them is an error: TeX stops at a parameter text that does not match; for fewer than n
 * arguments TikZ reads its own tokens after the value for them (section 38, issue-missing-arguments), and text after
 * them runs after the code (the code is \pgfkeysvalueof{.@@body} before the value: section 38, issue-arguments-rest).
 */
/** @spec KeyArguments */
function keyArguments(P: string, a: KeyArgs, V: KeyText | NoValue): (KeyText | NoValue)[] {
	/** @branch KeyArguments[run] */
	var text = handlerText(V);
	var fail = function (expected: string | number): TexError {
		return error('the value "' + text + '" of the key ' + P + " does not have the arguments " + expected);
	};
	switch (a.kind) {
		case "one":
			/** @branch KeyArguments[case a: 1] */
			return [V];
		case "pattern":
			/** @branch KeyArguments[case a: 引数の型 p] */
			// (the end of the value ends the last delimiter, as \pgfeov does after the pattern and the value,
			// \def\pgfkeys@temp#2\pgfeov of pgfkeys.code.tex 708: an earlier occurrence of it is in the argument)
			const range = handlerCode(V).span;
			const matched: KeyText[] = [];
			var m = TikzUtil.texMatch(parameterText(a), text, {
				toEnd: true,
				argumentAt: (index: number, _arg: UserText, start: number, end: number) => {
					matched[index] = keyText(range.part(start, end));
				}
			});
			if (m === undefined) {
				/** @branch KeyArguments[if m = ⊥] */
				throw fail(a.pattern);
			}
			return matched;
		case "count":
			/** @branch KeyArguments[case a: 数 n] */
			if (isMissing(V)) {
				/** @branch KeyArguments[if V = Missing] */
				if (a.count > 0) {
					throw fail(a.count);
				}
				return [];
			}
			// (n undelimited arguments, and nothing but spaces after them)
			const span = V.span;
			const args: KeyText[] = [];
			var x = TikzUtil.texMatch(parameterText(a), text, {
				argumentAt: (index: number, _arg: UserText, start: number, end: number) => {
					args[index] = keyText(span.part(start, end));
				}
			});
			if (x === undefined || TikzUtil.trim(text.substring(x.end)) !== "") {
				throw fail(a.count);
			}
			return args;
		default:
			throw unknownKind(a);
	}
}

/**
 * RunUserStatements(s): the code s that the user wrote and TikZJax kept as written (a part of .code with its arguments
 * replaced, /utils/exec, the code of a hook, of a decoration, of a path picture, of a pic), read as statements where it
 * runs and run there (Stmts of section 21; ReadValue, whose error where it stops is SyntaxError).
 */
/** @spec RunUserStatements */
export function runUserStatements(
	context: DrawingContext,
	code: AST.SourceSpan,
	rule: () => Parser<List<AST.StmtType>> = TikzParser.stmts
): void {
	/** @branch RunUserStatements[run] */
	context.statements(Code.stmts(code, rule));
}

/**
 * RunKeyBody(s): the code s of a key of the user with its arguments replaced (a part Code of RunKey: .code and its
 * forms, /utils/exec), read by the rule of the code of a key, <key-body>, which reads the text that it typesets too, and
 * run (RunUserStatements).
 */
/** @spec RunKeyBody */
function runKeyBody(context: DrawingContext, code: AST.SourceSpan): void {
	/** @branch RunKeyBody[run] */
	runUserStatements(context, code, TikzParser.keyBody);
}

/**
 * KeyCodeText(t): the text t that the code of the key in use typesets (AST.KeyProse): on the page and in the text of a
 * node, where the output of the command is (Γ.output.kind = command), the output reads it where the command is, with
 * the origin of its input (CommandOutput.text, ReadGroup of section 19); elsewhere (a picture, out of the texts of its
 * nodes) it is the error of the key (section 38, issue-key-code-text-picture: TikZ drops the text). The one procedure
 * that makes that error.
 */
/** @spec KeyCodeText */
function keyCodeText(context: DrawingContext, t: AST.SourceSpan): void {
	/** @branch KeyCodeText[run] */
	const output = context.output;
	if (output?.kind === "command") {
		/** @branch KeyCodeText[if Γ.output.kind = command] */
		output.text(context, t);
		return;
	}
	throw reportKeyError("text not allowed", Keys.current(context).key);
}

/**
 * AssignMacro makes V the body of the argumentless macro m.
 * A missing value gives an empty body. With e = "expanded",
 * the body is expanded before the definition is installed.
 */
/** @spec AssignMacro */
function assignMacro(context: DrawingContext, m: string, V: KeyText | NoValue, e: "as written" | "expanded"): void {
	/** @branch AssignMacro[run] */
	var code = isMissing(V)
		? /** @branch AssignMacro[if V = Missing] */ new AST.Text<UserText>(constantSpan(""))
		: /** @branch AssignMacro[else of if V = Missing] */ new AST.Text<UserText>(V.span);
	if (e === "expanded") {
		/** @branch AssignMacro[if e = expanded] */
		code = expandedCode(context, code);
	}
	TikzUtil.checkDefinition(m, "", code.text);
	context.env.setMeaning(m, userMeaning("", code, undefined));
}

/** Expand t at the caller's request and retain its source span. */
function expandedCode(context: DrawingContext, t: AST.Text<UserText>): AST.Text<UserText> {
	return new AST.Text<UserText>(t.span.withText(expandTokens(context, t.text, true)));
}

/**
 * WithArguments(P, a, V, f): f with the arguments of the value V of the key P (KeyArguments; the handlers are keys of
 * pgfkeys whose codes have arguments: .code 2 args, .code n args).
 */
/** @spec WithArguments */
function withArguments(P: string, a: KeyArgs, V: KeyText | NoValue, f: (args: AST.Text<UserText>[]) => void): void {
	/** @branch WithArguments[run] */
	f(keyArguments(P, a, V).map(handlerCode));
}

/**
 * The count of the arguments of .code n args: a count (Count) from 0 to 9; another is the error of pgfkeys
 * (\pgfkeysdefnargs@, pgfkeys.code.tex 762-784).
 */
function argumentCount(context: DrawingContext, P: string, n: UserText): number {
	var c = Read.count(context, P, n);
	if (c < 0 || c > 9) {
		throw error("the key " + P + " expects at most 9 arguments, not " + TikzUtil.trim(n));
	}
	return c;
}

// the arguments of the codes and the handlers that have two (.code 2 args, /handlers/.style args, /handlers/.code args is
// \pgfkeysdefnargs{…}{2}: pgfkeys.code.tex 805-866)
const TWO_ARGS: KeyArgs = patternArgs("#1#2");
const TWO_COUNT: KeyArgs = countArgs(2);

/** A handler of pgfkeys (/handlers/<name>/.@cmd): what P/.<name>=V does, with the value V given to it. */
type Handler = (context: DrawingContext, P: string, V: UserKeyValue) => void;

/**
 * The code of a handler that reads its value as the argument of the code (CodeValue): every handler but .try, as the
 * handlers of pgfkeys are codes (pgfkeys.code.tex 804-1051).
 */
type HandlerCode = (context: DrawingContext, P: string, v: KeyText | NoValue) => void;

/** The handler whose code is f: f gets the value as the argument of the code (CodeValue). */
function handlerOfCode(f: HandlerCode): Handler {
	return function (context, P, V) {
		f(context, P, codeValue(V));
	};
}

/** The use of a key with its value (TeX code, or NOVALUE for Missing): what TryKey and HandleUnknownKey find. */
export type KeyUse<V extends UserKeyValue = OrdinaryKeyValue> = (value: V) => void;

/**
 * The procedure of the unknown keys of a path (its /.unknown): the use of the unknown key named n under the path, or
 * undefined (the key is unknown).
 */
type UnknownKeys = (context: DrawingContext, n: string) => KeyUse<OrdinaryKeyValue> | undefined;

/**
 * The procedures of the unknown keys, by their paths (HandleUnknownKey): each layer registers that of its path
 * (DefineUnknown), as TikZ and its libraries define the key .unknown of their paths (pgfkeys.code.tex 526-535).
 */
const unknownKeys: Record<string, UnknownKeys> = {};

/** The built-in keys forwarded to other built-in keys (Keys.forwardTo), which their initial records forward. */
const forwards: {readonly from: KeyName; readonly to: KeyName}[] = [];

/**
 * The forms of the arguments of the handlers that define a code (CodeDefiners): one argument, two (2 args), a count
 * of arguments and the code (n args), a parameter text and the code (args).
 */
type DefinerForm = "one" | "2 args" | "n args" | "args";

// the handlers that define a code, as pgfkeys has them (pgfkeys.code.tex 804-811, 857-864): the kind of the part, whether
// the code is expanded where it is defined (.ecode, .estyle: \pgfkeysedef, \edef), and the form of the arguments
const CODE_DEFINERS: readonly {
	readonly name: string;
	readonly kind: "code" | "style";
	readonly expand: boolean;
	readonly form: DefinerForm;
}[] = [
	{name: "code", kind: "code", expand: false, form: "one"},
	{name: "code 2 args", kind: "code", expand: false, form: "2 args"},
	{name: "code n args", kind: "code", expand: false, form: "n args"},
	{name: "code args", kind: "code", expand: false, form: "args"},
	{name: "ecode", kind: "code", expand: true, form: "one"},
	{name: "ecode 2 args", kind: "code", expand: true, form: "2 args"},
	{name: "ecode n args", kind: "code", expand: true, form: "n args"},
	{name: "ecode args", kind: "code", expand: true, form: "args"},
	{name: "style", kind: "style", expand: false, form: "one"},
	{name: "style 2 args", kind: "style", expand: false, form: "2 args"},
	{name: "style n args", kind: "style", expand: false, form: "n args"},
	{name: "style args", kind: "style", expand: false, form: "args"},
	{name: "estyle", kind: "style", expand: true, form: "one"},
	{name: "estyle args", kind: "style", expand: true, form: "args"}
];

// the handlers, by their names (the last part of a key name after "/."; section 22 of the specification, Handler)
/**
 * CodeDefiners: the handlers that define the code of P (SetCode), each made of the kind of its part, whether it expands
 * the code where it is defined (ExpandTokens; a # stays a parameter), and the form of its arguments. A form with two
 * arguments of the handler reads them as the arguments of \pgfkeysdefnargs{2} for a code and as those of .code 2 args
 * for a style (pgfkeys.code.tex 808-811, 860-861, 863).
 */
/** @spec CodeDefiners */
function codeDefiners(): Record<string, HandlerCode> {
	/** @branch CodeDefiners[run] */
	var defs: Record<string, HandlerCode> = {};
	for (const d of CODE_DEFINERS) {
		const handler = (P: string) => handlerName(P, d.name);
		const pair = d.kind === "code" ? TWO_COUNT : TWO_ARGS;
		defs[d.name] = function (context, P, V) {
			const part = function (t: AST.Text<UserText>): CodePart {
				return writtenPart(d.kind, d.expand ? expandedCode(context, t) : t);
			};
			switch (d.form) {
				case "one":
					setCode(context, {key: P, code: codeOf(part(handlerCode(V)))});
					break;
				case "2 args":
					setCode(context, {key: P, code: {parts: [part(handlerCode(V))], args: TWO_ARGS}});
					break;
				case "n args":
					withArguments(handler(P), pair, V, function (a) {
						setCode(context, {
							key: P,
							code: {parts: [part(a[1])], args: countArgs(argumentCount(context, handler(P), a[0].text))}
						});
					});
					break;
				case "args":
					withArguments(handler(P), pair, V, function (a) {
						setCode(context, {key: P, code: {parts: [part(a[1])], args: patternArgs(a[0].text)}});
					});
					break;
				default:
					throw unknownKind(d.form);
			}
		};
	}
	return defs;
}

/** The name of the handler h of the key P (P/.h), which its errors say. */
function handlerName(P: string, h: string): string {
	return childKey(P, "." + h);
}

// the default of a key that .value required gives (KeyRecord.default)
const VALUE_REQUIRED: ValueRequired = {kind: "required"};

/** The macro that the value V of the handler h names (.store in, .get: one control sequence, <macro-name>). */
function macroOf(h: string, V: KeyText | NoValue): string {
	const m = Code.tryRead(TikzParser.csName, handlerCode(V).span);
	if (m === undefined) {
		throw notRight(h, handlerText(V));
	}
	return m;
}

/** The code of .store in and .estore in: the value of the key in use made the macro m (AssignMacro). */
function storeIn(m: string, e: "as written" | "expanded"): AST.Native {
	return native("store in", function (c) {
		assignMacro(c, m, codeValue(Keys.currentValue(c)), e);
	});
}

/**
 * ForbidValue: the check of .value forbidden before the code of the key in use: a value given to it (or its default)
 * is the error of the key (pgfkeys.code.tex 886-893, 1126-1134), which stops it (section 38, issue-value-forbidden).
 */
/** @spec ForbidValue */
function forbidValue(context: DrawingContext): void {
	/** @branch ForbidValue[run] */
	const {key, value} = Keys.current(context);
	if (!isMissing(value)) {
		/** @branch ForbidValue[if c.value ≠ Missing] */
		throw reportKeyError("value forbidden", key);
	}
}

/**
 * AddKeyValue(P, b, a, s): the value of the key P made the text b, its value before (empty for none) and the text a
 * joined, not expanded (\pgfkeysaddvalue, pgfkeys.code.tex 125-134: .add, .prefix, .append), at the range s of the
 * value of the handler; the text of a computed value in it keeps its origin (SourceOrigin).
 */
/** @spec AddKeyValue */
function addKeyValue(
	context: DrawingContext,
	P: string,
	b: AST.Text<UserText>,
	a: AST.Text<UserText>,
	s: AST.SourceSpan
): void {
	/** @branch AddKeyValue[run] */
	const old = recordOf(context, P).value;
	const before = old === undefined || old.kind === "made" ? handlerCode(codeValue(old ?? NOVALUE)) : old;
	const origin = old?.kind === "made" ? "value" : before.span.input.origin;
	const text = TikzUtil.joinTeX(TikzUtil.joinTeX(b.text, before.text), a.text);
	storeKeyValue(context, P, keyText(s.withText(text, s, origin)));
}

/**
 * Choices: the choices of a key .is choice, as a table of names: the keys under it (TryKey), whose missing name is
 * UnknownName of the kind choice (pgfkeys.code.tex 920-922, 1135-1143).
 */
function choices(context: DrawingContext): NameTable<KeyUse<UserKeyValue>> {
	return new NameTable("choice", {
		get: function (Q: string) {
			return tryKey(context, Q);
		}
	});
}

/**
 * Choose: the code of a key P/.is choice: its value read as a name (KeyName) is the choice, the key P/value, used
 * without a value (with its default: pgfkeys.code.tex 917); P without a value and without a default requires one (TikZ
 * uses the key P/: section 38, issue-choice-without-value).
 */
/** @spec Choose */
function choose(context: DrawingContext): void {
	/** @branch Choose[run] */
	const P = Keys.current(context).key;
	const v = codeValue(Keys.currentValue(context));
	if (isMissing(v)) {
		/** @branch Choose[if c.value = Missing] */
		throw reportKeyError("value required", P);
	}
	const Q = childKey(P, Keys.keyName(context, v.span));
	withDefault(context, Q, NOVALUE, choices(context).get(Q));
}

/** The code of P/.unknown of a key P/.is choice: an unknown key under P is a choice that P does not have (Choices). */
function unknownChoice(context: DrawingContext): void {
	choices(context).get(Keys.current(context).key)(Keys.currentValue(context));
}

/**
 * Forward(n): the part after the code of a key that uses the key of the name n (KeyName, read where the key is used)
 * with the same value as the argument of the code, under the root: the name and the relative names of its style are
 * under / (\pgfkeys{#1={##1}}, pgfkeys.code.tex 951-953; .forward to, and the built-in keys that TikZJax forwards:
 * Keys.forwardTo).
 */
/** @spec Forward */
function forward(n: AST.SourceSpan): AST.Native {
	/** @branch Forward[run] */
	return native("forward to", function (c) {
		const V = itemValue(codeValue(Keys.currentValue(c)));
		Keys.underPath(c, "/", function () {
			Keys.applyKey(c, Keys.keyName(c, n), V);
		});
	});
}

/**
 * SearchAlso(c, L): the use c of the code of P/.unknown of .search also, with the paths L as .search also read them
 * (<search-paths>): an unknown key n written with a relative name is tried under the paths in order (TryWithDefault),
 * and used under the last (ApplyKey), each under its path (UnderPath, \pgfqkeys), with the value as the value of an
 * item (ItemValue); a path is read (KeyPart, KeyName) only when it is tried, and an empty one is no path. One written
 * with its full path, or with no path, is that of /handlers/.unknown (pgfkeys.code.tex 969-1031).
 */
/** @spec SearchAlso */
function searchAlso(c: DrawingContext, paths: Readable<AST.Items<AST.Text<UserText>>>): void {
	/** @branch SearchAlso[run] */
	const {key: P, written, value} = Keys.current(c);
	const unknown = () => new NameTable("key", {get: (Q: string) => handlersUnknown(c, Q)}).get(P)(value);
	if (written.charAt(0) === "/") {
		/** @branch SearchAlso[if n が / で始まる] */
		unknown();
		return;
	}
	withReadValue(c, paths, function (xs) {
		const entries = xs.items
			.toArray()
			.map((t) => keyPart(t.span))
			.filter((s) => s.text !== "");
		if (entries.length === 0) {
			/** @branch SearchAlso[if k = 0] */
			unknown();
			return;
		}
		const V = itemValue(codeValue(value));
		for (const [i, entry] of entries.entries()) {
			const Q = Keys.keyName(c, entry);
			if (i + 1 === entries.length) {
				/** @branch SearchAlso[if i = k] */
				Keys.underPath(c, Q + "/", () => Keys.applyKey(c, written, V, written));
				return;
			}
			if (Keys.underPath(c, Q + "/", () => tryWithDefault(c, childKey(Q, written), V))) {
				/** @branch SearchAlso[if UnderPath(Q/, TryWithDefault(Q/n, V))] */
				return;
			}
		}
	});
}

// (the style that /handlers/.pic defines, the code its argument: \pgf@temp/.style={code={#1}}, tikz.code.tex 4884-4889)
const PIC_STYLE = new AST.Text<UserText>(constantSpan("code={#1}"));

/**
 * The procedures of the items of a key list that the animations give (section 36): a quote in the keys of animate
 * (AnimationValue) and a specification :a={v} (AnimSpec).
 */
type AnimationItems = {
	readonly value: (context: DrawingContext, q: AST.Quote) => void;
	readonly spec: (context: DrawingContext, s: AST.AnimSpec) => void;
};

// the procedures of the items of the animations, which the layer of the animations gives (DefineAnimationItems)
var animationItems: AnimationItems | undefined = undefined;

/** The procedures of the items of the animations, which the layer of the animations has given. */
function animations(): AnimationItems {
	if (animationItems === undefined) throw illegalState("the items of the animations are not defined");
	return animationItems;
}

const handlers: Record<string, HandlerCode> = {
	...codeDefiners(),
	// (the handlers that add parts before and after the code: .add code and the handlers made of it, pgfkeys.code.tex
	// 815-853, 867-869)
	"add code": function (context, P, V) {
		withArguments(handlerName(P, "add code"), TWO_ARGS, V, function (a) {
			addCode(context, P, [writtenPart("code", a[0])], [writtenPart("code", a[1])]);
		});
	},
	"prefix code": function (context, P, V) {
		addCode(context, P, [writtenPart("code", handlerCode(V))], []);
	},
	"append code": function (context, P, V) {
		addCode(context, P, [], [writtenPart("code", handlerCode(V))]);
	},
	"add style": function (context, P, V) {
		withArguments(handlerName(P, "add style"), TWO_ARGS, V, function (a) {
			addCode(context, P, [writtenPart("style", a[0])], [writtenPart("style", a[1])]);
		});
	},
	"prefix style": function (context, P, V) {
		addCode(context, P, [writtenPart("style", handlerCode(V))], []);
	},
	"append style": function (context, P, V) {
		addCode(context, P, [], [writtenPart("style", handlerCode(V))]);
	},
	"default": function (context, P, V) {
		// (P/.default without a value makes the default \pgfkeysnovalue, which is none: pgfkeys.code.tex 884)
		putRecord(context, P, {default: V});
	},
	"value required": function (context, P) {
		// (the default \pgfkeysvaluerequired, pgfkeys.code.tex 885: WithDefault and Required read it)
		putRecord(context, P, {default: VALUE_REQUIRED});
	},
	"value forbidden": function (context, P) {
		// (a check before the code, pgfkeys.code.tex 886-893; the error stops the key: section 38,
		// issue-value-forbidden)
		addCode(context, P, [native("value forbidden", forbidValue)], []);
	},
	"initial": function (context, P, V) {
		storeKeyValue(context, P, handlerCode(V));
	},
	// (the handlers of the value of a key: pgfkeys.code.tex 875-878)
	"add": function (context, P, V) {
		withArguments(handlerName(P, "add"), TWO_ARGS, V, function (a) {
			addKeyValue(context, P, a[0], a[1], handlerCode(V).span);
		});
	},
	"prefix": function (context, P, V) {
		addKeyValue(context, P, handlerCode(V), handlerCode(NOVALUE), handlerCode(V).span);
	},
	"append": function (context, P, V) {
		addKeyValue(context, P, handlerCode(NOVALUE), handlerCode(V), handlerCode(V).span);
	},
	"get": function (context, P, V) {
		getKeyValue(context.env, macroOf(handlerName(P, "get"), V), storedValueText(context, P));
	},
	"store in": function (context, P, V) {
		setCode(context, {key: P, code: codeOf(storeIn(macroOf(handlerName(P, "store in"), V), "as written"))});
	},
	"estore in": function (context, P, V) {
		setCode(context, {key: P, code: codeOf(storeIn(macroOf(handlerName(P, "estore in"), V), "expanded"))});
	},
	"is choice": function (context, P) {
		// (the code of P uses the key of the choice under P, and the code of P/.unknown is the error of a choice that is
		// not one: pgfkeys.code.tex 915-924)
		setCode(
			context,
			{key: P, code: codeOf(native("is choice", choose))},
			{key: childKey(P, ".unknown"), code: codeOf(native("is choice", unknownChoice))}
		);
	},
	"forward to": function (context, P, V) {
		// (the use of the other key after the code, pgfkeys.code.tex 951-953)
		addCode(context, P, [], [forward(handlerCode(V).span)]);
	},
	"search also": function (context, P, V) {
		// (the code of P/.unknown that tries the paths, read where it is used, pgfkeys.code.tex 969-1031)
		const paths = readKeyValue(handlerName(P, "search also"), TikzParser.searchPaths, handlerCode(V).span);
		setCode(context, {key: childKey(P, ".unknown"), code: codeOf(native("search also", (c) => searchAlso(c, paths)))});
	},
	"expanded": function (context, P, V) {
		// (P with the value expanded by \edef, given again in braces as the value of an item of a key list: the body
		// \pgfkeysalso{\pgfkeyscurrentpath={#1}} of \pgfkeys@exp@call with the expanded value as #1, pgfkeys.code.tex
		// 1039, 1041)
		const given = expandTokens(context, handlerText(V), true);
		Keys.applyKey(context, P, itemValue(keyText(handlerCode(V).span.withText(given))));
	},
	"evaluated": function (context, P, V) {
		// (P with the text of \pgfmathresult of the value read as an expression, as the value of an item of a key list,
		// \pgfmathparse{#1} then \pgfkeysalso{P={\pgfmathresult}}: pgfkeys.code.tex 1041, 1051); the text is that of a
		// computed value at the range of the expression (SourceOrigin), which ItemValue, CodeArgument and the value that
		// .initial stores keep: where it is typeset, its elements have no data-latex (section 39, policy-data-latex)
		var span = handlerCode(V).span;
		var r = Read.pgfEval(context, readKeyValue(P + "/.evaluated", TikzParser.xFull, span));
		Keys.applyKey(context, P, itemValue(keyText(span.withText(pgfmathText(r, ""), span, "value"))));
	},
	"cd": function (context, P) {
		context.env.cd(P + "/");
	},
	"pic": function (context, P, V) {
		// (/tikz/name/.pic=code is /tikz/pics/name/.style={code={code}}: /handlers/.pic, tikz.code.tex 4884-4889;
		// a path outside /tikz/ is an error there, as \tikz@smuggle@pics@in does not match it)
		if (!P.startsWith("/tikz/")) {
			throw error("the key " + P + "/.pic is not under /tikz/");
		}
		// (the key list that TikZ makes of the code is made from the written code: SourceSpan.withText)
		handlerOfCode(handlers["style"])(
			context,
			"/tikz/pics/" + P.substring("/tikz/".length),
			itemValue(substituteCode(PIC_STYLE, [V]))
		);
	}
};

// (the handler that takes the value given to it, not the argument of its code: .try)
const valueHandlers: Record<string, Handler> = {
	"try": function (context, P, V) {
		// (a key that is defined, by the user or built in, used as the key in use with its default; an undefined key is
		// nothing. \pgfkeys@try uses the value in use, \pgfkeyscurrentvalue, not the argument of its code, so the value
		// is passed on as it is: pgfkeys.code.tex 1057-1080)
		tryWithDefault(context, P, V);
	}
};

/** The handler of the name h (Handler of section 22), or undefined: a code gets the argument of its code. */
function handlerOf(h: string): Handler | undefined {
	var code = TikzUtil.lookup(handlers, h);
	return code !== undefined ? handlerOfCode(code) : TikzUtil.lookup(valueHandlers, h);
}

/**
 * ApplyKey(n, V, written): the key of the name n (KeyName) used with the value V (TeX code, a value that TikZJax
 * computed, or NOVALUE for Missing), its default put in (WithDefault), as the table of the keys has it (KeyUses: a
 * key that is not defined is an unknown key, HandleUnknownKey, and one that no procedure of the unknown keys takes is
 * UnknownName). written is the key as a key list writes it (Keys.current).
 */
/** @spec ApplyKey */
function applyKey(context: DrawingContext, n: string, V: UserKeyValue, written?: string): void {
	/** @branch ApplyKey[run] */
	var P = Keys.fullName(context, n);
	withDefault(
		context,
		P,
		V,
		function (v) {
			keyUses(context).get(P)(v);
		},
		written
	);
}

/**
 * KeyUses: the keys, as a table of names: the use of a key P is that of TryKey, else that of HandleUnknownKey (the
 * procedures of the unknown keys of its path); a key that neither has is not in the table.
 */
/** @spec KeyUses */
function keyUses(context: DrawingContext): NameTable<KeyUse<UserKeyValue>> {
	/** @branch KeyUses[run] */
	return new NameTable("key", {
		get: function (P: string) {
			return tryKey(context, P) ?? handleUnknownKey(context, P);
		}
	});
}

/**
 * TryWithDefault(P, V): the key P used as P/.try=V: with its default, if it is defined (TryKey); whether it is
 * (\pgfkeys@try, pgfkeys.code.tex 1057-1080; the procedure of the unknown keys is not used). A key that is not
 * defined is no row of the key table, so it requires no value.
 */
/** @spec TryWithDefault */
function tryWithDefault(context: DrawingContext, P: string, V: UserKeyValue): boolean {
	/** @branch TryWithDefault[run] */
	var use = tryKey(context, P);
	if (use === undefined) {
		/** @branch TryWithDefault[if u = ⊥] */
		return false;
	}
	withDefault(context, P, V, use);
	return true;
}

/**
 * WithDefault(P, V, f, written): f with the call of the key P with the value V, its default put in when V is Missing
 * (DefaultOf; \pgfkeys@unpack, pgfkeys.code.tex 401-420, and \pgfkeys@try, 1057-1063). The call is the key in use,
 * which the procedures of TikZJax in the codes read (Keys.current), with written, if given, the key as it is written
 * (pgfkeys.code.tex 566-575, 1058). A key that requires a value (Required), used without one, is the error of a value
 * required, and is not used (414-416; .try too: section 38, issue-valuerequired-marker).
 */
/** @spec WithDefault */
function withDefault(
	context: DrawingContext,
	P: string,
	V: UserKeyValue,
	f: (v: UserKeyValue) => void,
	written?: string
): void {
	/** @branch WithDefault[run] */
	var v = V;
	if (isMissing(v)) {
		/** @branch WithDefault[if V = Missing] */
		v = Keys.defaultOf(context, P);
	}
	if (isMissing(v) && Keys.required(context, P)) {
		/** @branch WithDefault[if V = Missing and Required(P)] */
		throw reportKeyError("value required", P);
	}
	var value = v;
	context.env.bind(
		{currentKey: P, currentValue: value, ...(written !== undefined ? {currentKeyWritten: written} : {})},
		function () {
			f(value);
		}
	);
}

/**
 * KeyEffect(P, ReadKeyValue(P, R, V), V): the effect of the row of the built-in key P with its value V read by the
 * rule R of the row (ReadKeyValue; NOVALUE for none), and its text V. The definition of an effect reads its rule
 * and prepares an internal value when it accepts one (Keys.define).
 */
/** @spec KeyEffect */
function keyEffect(context: DrawingContext, full: string, V: UserKeyValue): void {
	/** @branch KeyEffect[run] */
	var row = TikzUtil.lookup(effects, full);
	if (row === undefined) {
		throw illegalState("the key " + full + " has no effect");
	}
	row.use(context, full, V);
}

/**
 * HandleUnknownKey(P): the use of an unknown key P (\pgfkeys@unknown, pgfkeys.code.tex 526-535): the code of the key
 * .unknown of its path, the part of P before its last "/" outside braces (Q/.unknown, as it is now: the user's, or
 * the built-in one, a procedure of TikZJax that DefineUnknown registers: Keys.embeddedKeyRecords; the paths above are
 * not searched), else that of /handlers/.unknown; else undefined (the key is not in the table of the keys, KeyUses).
 */
/** @spec HandleUnknownKey */
function handleUnknownKey(context: DrawingContext, P: string): KeyUse<UserKeyValue> | undefined {
	/** @branch HandleUnknownKey[run] */
	var path = P.substring(0, TikzUtil.lastOutsideBraces(P, "/"));
	var code = context.env.K.get(childKey(path, ".unknown"))?.code;
	if (code !== undefined) {
		/** @branch HandleUnknownKey[if Λ.K(Q/.unknown) にコード c がある] */
		return unknownKeyUse(context, P, code);
	}
	return handlersUnknown(context, P);
}

/**
 * HandlersUnknown(P): the use of the unknown key P by the code of /handlers/.unknown, else undefined
 * (HandleUnknownKey, SearchAlso).
 */
/** @spec HandlersUnknown */
function handlersUnknown(context: DrawingContext, P: string): KeyUse<UserKeyValue> | undefined {
	/** @branch HandlersUnknown[run] */
	var code = context.env.K.get(childKey("/handlers", ".unknown"))?.code;
	if (code !== undefined) {
		/** @branch HandlersUnknown[if Λ.K(/handlers/.unknown) にコード c がある] */
		return unknownKeyUse(context, P, code);
	}
	return undefined;
}

/**
 * UnknownKeyUse(P, c): the use of the unknown key P by the code c of a key .unknown: the code run as that of P (RunKey)
 * while Λ.unknownKeyName is the name of P (\pgfkeyscurrentname: CurrentNameText of the key in use).
 */
/** @spec UnknownKeyUse */
function unknownKeyUse(context: DrawingContext, P: string, code: KeyCode): KeyUse<UserKeyValue> {
	/** @branch UnknownKeyUse[run] */
	return function (V) {
		context.env.bind({unknownKeyName: currentNameText(context.env)}, function () {
			runKey(context, P, V, code);
		});
	};
}

/**
 * UnknownPart(f): the part of the built-in code of the key .unknown of a path: the procedure f of TikZJax for its
 * unknown keys, used with the value of the key in use as the argument of a code (CodeArgument), as a built-in key does
 * (Builtin); a name that f does not take is an unknown key.
 */
/** @spec UnknownPart */
function unknownPart(f: UnknownKeys): AST.Native {
	/** @branch UnknownPart[run] */
	return native(".unknown", function (c) {
		const {key: P, value} = Keys.current(c);
		// (the name of the key under its path: the part of P after its last "/" outside braces, \pgfkeys@split@path)
		const n = P.substring(TikzUtil.lastOutsideBraces(P, "/") + 1);
		const use = new NameTable("key", {get: () => f(c, n)}).get(P);
		receiveKeyValue(codeArgument(value), use);
	});
}

/**
 * RunKey(P, V, code): the parts of the code of the key P, in order, used with the value V (TeX code or NOVALUE), as
 * a level of the evaluation (Nested of section 17): a procedure of TikZJax, a style (its keys, StyleKeys, under the
 * current Λ.path: \pgfkeysalso, pgfkeys.code.tex 858), a code of the user with its arguments (an argument omitted is
 * empty), each part its own statements (RunUserStatements; section 38, issue-separate-code-parts).
 */
/** @spec RunKey */
function runKey(context: DrawingContext, P: string, V: UserKeyValue, code: KeyCode): void {
	/** @branch RunKey[run] */
	// (the arguments of the parts that the user gave: a procedure of TikZJax reads the value in use itself)
	var args = function (): (KeyText | NoValue)[] {
		return keyArguments(P, code.args, codeValue(V));
	};
	context.evaluation.nested(function () {
		code.parts.forEach(function (part) {
			switch (part.kind) {
				case "native":
					/** @branch RunKey[case x: Native⟨f⟩] */
					part.run(context);
					break;
				case "style":
					/** @branch RunKey[case x: Style⟨s, a⟩] */
					Keys.applyKeyList(context, Keys.styleKeys(part.written, args()));
					break;
				case "code":
					/** @branch RunKey[case x: Code⟨s, a⟩] */
					// (a style that defines a style writes ##1 for the #1 of the inner style: MacroBody)
					runKeyBody(context, substituteCode(part.written, args()).span);
					break;
				default:
					throw unknownKind(part);
			}
		});
	});
}

/** Public callers supply ordinary values. A computed extent enters through the application returned by its definition. */
type KeyApplication<R = void> = (context: DrawingContext, name: string, value: OrdinaryKeyValue, written?: string) => R;
/** <key-call>(<keylist>('')): an item of a key list without a value that is a key list written as one macro. */
const keyCallRule: () => Parser<AST.WholeMacro<AST.KeyList>> = ruleOf(
	TikzParser.keyCall<AST.KeyList>,
	Code.keylistRule
);

/**
 * QuoteAs(m, q): the keys of the meaning m of a quote q, with #1 its text and #2 its options, the swap and the keys
 * after the text, used as keys (\tikz@quotes@as{text}{',options} and \pgfkeysalso, tikzlibraryquotes.code.tex 14-36).
 */
/** @spec QuoteAs */
function quoteAs(context: DrawingContext, m: UserText, q: AST.Quote): void {
	/** @branch QuoteAs[run] */
	// (the options after the text as <quote-rest> reads them: options that start with a group are its content, and
	// what follows the group is dropped, \tikz@quote@@parser@group#1#2#3\pgf@stop, tikzlibraryquotes.code.tex 14-24)
	const R = q.rest.getOrElse(UserText.constant(""));
	// (the options as written w: the swap ' and the keys after the text, \tikz@quote@@parser@apo@normal, 31-34)
	const w = q.swap.isSome()
		? /** @branch QuoteAs[if q.swap ≠ ⊥] */ TikzUtil.macroBody("',#1", [R])
		: /** @branch QuoteAs[else of if q.swap ≠ ⊥] */ R;
	// (as the codes of the other keys, a level of the evaluation: Nested)
	context.evaluation.nested(function () {
		Keys.applyKeyList(
			context,
			// (the keys made from the quote, its text kept as their source: SourceSpan.withText)
			Code.read(Code.keylistRule, q.text.span.withText(TikzUtil.macroBody(m, [q.text.writtenText(), w])))
		);
	});
}

/** The meaning of a quote after the > or the < of an item (EdgeEnd): a node of the edges at that end. */
function edgeEndQuote(side: AST.EdgeEndItem["side"]): UserText {
	switch (side) {
		case "source":
			return UserText.constant("/tikz/graphs/source edge node={node [every edge quotes,#2]{#1}}");
		case "target":
			return UserText.constant("/tikz/graphs/target edge node={node [every edge quotes,#2]{#1}}");
	}
}

/**
 * EdgeEnd(side, rest): what a node of a graph gives to the edges that end (the side target, >) or begin (the side
 * source, <) at it: a node of the edges for a quote, which is the meaning of this quote only, and else options of the
 * edges, the text after the character as it is written (\tikz@lg@parse@quote and \tikz@lg@parse@noquote,
 * tikzlibrarygraphs.code.tex 1229-1236).
 */
/** @spec EdgeEnd */
function edgeEnd(context: DrawingContext, {side, rest}: AST.EdgeEndItem): void {
	/** @branch EdgeEnd[run] */
	if (rest.kind === "quote") {
		/** @branch EdgeEnd[if rest が <quote-item>] */
		quoteAs(context, edgeEndQuote(side), rest);
	} else {
		/** @branch EdgeEnd[else of if rest が <quote-item>] */
		Keys.passOn(context, rest, ["/tikz/graphs/" + side + " edge style"]);
	}
}

const applications: {applyKey: KeyApplication; tryWithDefault: KeyApplication<boolean>; keyEffect: KeyApplication} = {
	applyKey,
	tryWithDefault,
	keyEffect
};
const effects = TikzUtil.emptyMap<EffectRow>();
const publicEffects: Readonly<Record<string, {use: KeyApplication}>> = effects;

/**
 * The keys of another name (section 22, the table of the other names of the keys): the full name of a key, or of a
 * path under it (a handler, .style), whose start matches name is that of the key as, the same key. The names of the
 * styles of text effects along path that TikZ tries (every <n> letter, every final letter:
 * tikzlibrarydecorations.text.code.tex 440, 447) are the names of the manual (letter <n>, every last letter), so that
 * both names work; the owner's decision, section 38, issue-text-effects-names.
 */
const KEY_ALIASES: readonly {name: RegExp; as: string}[] = [
	{name: /^\/pgf\/decoration\/text effects\/every (\d+) letter(?=\/|$)/, as: "/pgf/decoration/text effects/letter $1"},
	{
		name: /^\/pgf\/decoration\/text effects\/every final letter(?=\/|$)/,
		as: "/pgf/decoration/text effects/every last letter"
	}
];

/** The color of the graphic state that draw= and fill= set (SetPaint): the stroke and the fill. */
const PAINT_FIELDS: {readonly draw: EnvField<"stroke">; readonly fill: EnvField<"fillc">} = {
	draw: "stroke",
	fill: "fillc"
};

export const Keys = {
	// the effects of the built-in keys, by their full names
	table: publicEffects,

	define: defineKey,
	defineOperand: defineOperandKey,
	readStoredKey,
	assignMacro,
	keyCodeText,

	/**
	 * The built-in key from forwarded to the built-in key to after its own effect, with the same value, as pgfkeys'
	 * .forward to adds the use of the other key to the code of a key (pgfkeys.code.tex 951-953): its initial record
	 * (Keys.embeddedKeyRecords) has the part Forward after its effect.
	 */
	forwardTo: function (from: KeyName, to: KeyName): void {
		forwards.push({from, to});
	},

	// the TeX code of the value of a handler or of a key that reads its value as code ("" when omitted)
	handlerText: handlerText,

	/**
	 * The built-in keys that break a rule of the tables of the keys (bugs): a row of the table of the values without an
	 * effect, a key with a value (KeyTable.builtinValueKeys) whose row is not = R. (An effect is defined for a name of the
	 * table only, whose row gives the type of its value: Keys.define.)
	 */
	inconsistentKeys: function (): string[] {
		var specs = TikzParser.keyValues();
		var out: string[] = [];
		for (const name2 of Object.keys(specs)) {
			if (TikzUtil.lookup(effects, name2) === undefined) out.push(name2 + " (no effect)");
		}
		// (a key whose text PGF keeps has no default in TikZ: its row is = R, and an empty value is a value; but random
		// starburst, whose code draws a seed without a value: shapeKeyDrawsWithoutValue)
		for (const name3 of Object.keys(KeyTable.builtinValueKeys)) {
			var s = specs[name3];
			if (s?.form === "optional" && shapeKeyDrawsWithoutValue(name3)) continue;
			if (s === undefined || (s.form !== "required" && s.form !== "value required"))
				out.push(name3 + " (a key with a value whose row is not = R)");
		}
		return out;
	},

	/**
	 * Keys(l, base) of the specification: one list of keys of TikZ (\tikzset{…}, \pgfkeys{base/.cd, …}). l is a key
	 * list (TeX code of one that TikZJax writes is read by Code.keys first); the path starts at base, and a path that
	 * .cd sets in the list holds to its end, as in pgfkeys.
	 */
	/** @spec Keys */
	keys: function (context: DrawingContext, l: AST.KeyList, base: string = "/tikz/"): void {
		/** @branch Keys[run] */
		Keys.underPath(context, base, function () {
			Keys.applyKeyList(context, l);
		});
	},

	/**
	 * KeysOf(f, l, base) of the specification: the keys l of a family of keys f (KeyFamilies of Env.ts), in the group of
	 * the calling command. It reads the values and uses the local definitions before leaving that group.
	 */
	/** @spec KeysOf */
	keysOf: function (context: DrawingContext, f: KeyFamily, l: AST.KeyList, base: string): void {
		/** @branch KeysOf[run] */
		context.env.startKeys(f);
		Keys.keys(context, l, base);
	},

	/**
	 * UnderPath(base, f): f with the default path base, which is restored after it (\pgfqkeys{base}{…}); what f gives.
	 */
	/** @spec UnderPath */
	underPath: function <T>(context: DrawingContext, base: string, f: () => T): T {
		/** @branch UnderPath[run] */
		return context.env.bind({path: base}, f);
	},

	/**
	 * ApplyKeyList(l): the key list l under the current Λ.path, the one procedure of Keys, of the styles and of
	 * \pgfkeysalso (Λ.path is not restored, for .cd). An item is a quote, a procedure of TikZJax, or a key: the key of
	 * the name (KeyName of KeyPart) with its value (KeyPart, or Missing), by ApplyKey.
	 */
	/** @spec ApplyKeyList */
	applyKeyList: function (context: DrawingContext, l: AST.KeyList): void {
		/** @branch ApplyKeyList[run] */
		l.items.foreach(function (o) {
			if (!o.isSome()) {
				return;
			}
			// (an item that begins with > or < is what a node of a graph gives to its edges in the options of such a node
			// only, before any reading of its name: \pgfkeys@first@char, pgfkeys.code.tex 374-388,
			// tikzlibrarygraphs.code.tex 1054, 1223-1236)
			var written = o.get;
			var item =
				written.kind === "edge end" && context.env.optContext !== "graph node"
					? /** @branch ApplyKeyList[if o が AST.EdgeEndItem and Λ.optContext ≠ graph node] */ written.plain
					: /** @branch ApplyKeyList[else of if o が AST.EdgeEndItem and Λ.optContext ≠ graph node] */ written;
			switch (item.kind) {
				case "quote":
					/** @branch ApplyKeyList[case item: q: <quote-item>] */
					Keys.quote(context, item);
					break;
				case "edge end":
					/** @branch ApplyKeyList[case item: AST.EdgeEndItem(side, rest, plain)] */
					edgeEnd(context, item);
					break;
				case "native":
					/** @branch ApplyKeyList[case item: AST.Native(n, f)] */
					item.run(context);
					break;
				case "anim":
					/** @branch ApplyKeyList[case item: s: AST.AnimSpec] */
					animations().spec(context, item);
					break;
				case "key":
					/** @branch ApplyKeyList[case item: AST.KeyItem(name, value)] */
					var k = item;
					var s = keyPart(k.nameRange);
					// (an item that does not begin with a control sequence, the most of them, is not read by the rule,
					// whose readings would fill the memo of the readings, Code.readings)
					var call =
						k.span === undefined && s.text.trimStart().startsWith("\\") ? Code.tryRead(keyCallRule, s) : undefined;
					if (call !== undefined) {
						/** @branch ApplyKeyList[if value = None and <key-call>(<keylist>('')) が s を読む] */
						// (a key list written as one macro, with or without its arguments: the list that the macro
						// gives, its value read by the procedure of every value, which expands it once, section 20)
						withReadValue(context, call, function (l: AST.KeyList) {
							Keys.applyKeyList(context, l);
						});
						return;
					}
					var n = Keys.keyName(context, s, TikzParser.keyItemPath);
					if (n === "") {
						/** @branch ApplyKeyList[if n = ""] */
						// (an empty key is nothing, with a value too, as in pgfkeys (\pgfkeys@unpack, pgfkeys.code.tex
						// 401-404): [draw,,red], [={x}], the item #1 of a style used without a value)
						return;
					}
					var V: UserKeyValue =
						k.span === undefined
							? /** @branch ApplyKeyList[if value = None] */ NOVALUE
							: /** @branch ApplyKeyList[else of if value = None] */ keyText(keyPart(k.span));
					Keys.applyKey(context, n, V, TikzUtil.trim(n));
					break;
				default:
					throw unknownKind(item);
			}
		});
	},

	/**
	 * KeyName(s): the name of a key or of a path of keys as TeX reads it, for every place that names one: the variables
	 * in it are replaced by their values (TeX expands the name), the spaces after a control word are dropped, the white
	 * space is one space, and there is no space around each / that separates the parts of the path, a / outside
	 * braces, where pgfkeys splits a path (\pgfkeys@split@path, pgfkeys.code.tex 579-598; section 38,
	 * issue-spaces-accepted); a part that is one group is its contents.
	 */
	/** @spec KeyName */
	keyName: function (context: DrawingContext, name: AST.SourceSpan, rule = TikzParser.keyPath): string {
		/** @branch KeyName[run] */
		// (ExpandTokens expands the value of a macro again with the text after it, as TeX; it drops the spaces after a
		// control word, which are no tokens)
		var n = expandTokens(context, AST.writtenTextOf({span: name}));
		// (the parts of the path read by <key-path> (ReadRequired): a control sequence left in the name had no meaning
		// when it was expanded, the error of that name (section 20, ReportMacroProblem), or a command of the language,
		// which is not usable at this place; a part that is one group is its contents, as TeX takes the braces off a
		// delimited argument: \pgfkeys@splitter#1/#2/, pgfkeys.code.tex 579-598, section 38, issue-braced-key-part)
		// (each part with its spaces as TeX reads them, so that there is no space around a /: section 38,
		// issue-spaces-accepted)
		return readRequired(context, rule, name.withText(n))
			.flatMap(function (g) {
				return g;
			})
			.map(function (part) {
				return TikzUtil.spaced(part);
			})
			.mkString("/");
	},

	/**
	 * \pgfkeysvalueof{a}: the value of the key of the name a (KeyName: TeX expands a in \csname pgfk@a\endcsname,
	 * here apart from the expansion around it). A key without a value (also the empty key of \pgfkeysvalueof{}) is
	 * Unknown key, where TikZ puts \relax (pgfkeys.code.tex 194; section 38, issue-key-without-value).
	 */
	/** @spec KeyValueText */
	keyValueText: function (context: DrawingContext, a: UserText): MeaningSource {
		// (the name read as a level of the evaluation: a key whose name names itself stops by the depth, Nested, as TeX
		// stops, TeX capacity exceeded)
		/** @branch KeyValueText[run] */
		var k = context.evaluation.nested(function () {
			return Keys.keyName(context, lexTeX(a).span());
		});
		return storedValueText(context, k);
	},

	/**
	 * FullName(n): the full name of the key name n (KeyName): under Λ.path if it does not start with /, with the name of
	 * a key that has another name (KEY_ALIASES) as that name.
	 */
	/** @spec FullName */
	fullName: function (context: DrawingContext, n: string): string {
		/** @branch FullName[run] */
		var P =
			n.charAt(0) === "/"
				? /** @branch FullName[if n が "/" で始まる] */ n
				: /** @branch FullName[else of if n が "/" で始まる] */ context.env.path + n;
		return KEY_ALIASES.reduce((Q, a) => Q.replace(a.name, a.as), P);
	},

	...applications,

	/**
	 * DefaultOf(P): the default of the key P (P/.@def): the one that .default gave it (Missing for a
	 * .default without a value, and for a value required: .value required), else that of the built-in key in TikZ, in
	 * the key table (\tikzoption{k}[d], k/.default=d: tikz.code.tex 80-85); Missing (NOVALUE) for none.
	 */
	/** @spec DefaultOf */
	defaultOf: function (context: DrawingContext, P: string): UserKeyValue {
		/** @branch DefaultOf[run] */
		var d = recordOf(context, P).default;
		if (d !== undefined) {
			/** @branch DefaultOf[if Λ.K(P).default ≠ ⊥] */
			return d.kind === "required"
				? /** @branch DefaultOf[if Λ.K(P).default = ValueRequired] */ NOVALUE
				: /** @branch DefaultOf[else of if Λ.K(P).default = ValueRequired] */ d;
		}
		var spec = TikzUtil.lookup(TikzParser.keyValues(), P);
		var t = spec === undefined ? undefined : rowDefault(spec);
		if (t !== undefined) {
			/** @branch DefaultOf[if P が =?[d]、=*[d] の行] */
			// (the default of the table of the keys of the grammar, written as TikZ writes it)
			return keyText(lexTeX(t).span());
		}
		return NOVALUE;
	},

	/**
	 * Required(P): whether the key P requires a value: the default of its record decides (.value required, or another
	 * default given to it: \pgfkeysvaluerequired is a value of P/.@def, pgfkeys.code.tex 885, 1108), else whether it
	 * is a key of a row =! R of the key table of section 13.
	 */
	/** @spec Required */
	required: function (context: DrawingContext, P: string): boolean {
		/** @branch Required[run] */
		var d = recordOf(context, P).default;
		if (d !== undefined) {
			/** @branch Required[if Λ.K(P).default ≠ ⊥] */
			return d.kind === "required";
		}
		var spec = TikzUtil.lookup(TikzParser.keyValues(), P);
		return spec !== undefined && spec.form === "value required";
	},

	/**
	 * The value s of a key of the tables of section 22 whose value a procedure of TikZJax gives (StoreKeyValue): the
	 * codes of a pic at its start (StartPic) and the mark info of a mark (MarkCode). Its key is one of those tables (a
	 * literal type), so that no procedure gives a key of its own the text of a value that it computed, which
	 * \pgfkeysvalueof would put into a text (test/tikz-design.mjs checks that StoreKeyValue is not exported).
	 */
	storeTableValue: function (context: DrawingContext, P: TableValueKey, s: KeyText | Made<AST.MadeValue>): void {
		storeKeyValue(context, P, s);
	},

	/**
	 * DefineUnknown(path, f): f is the procedure of the unknown keys of the path, a row of the table of the paths of
	 * HandleUnknownKey, which the layer of the path registers.
	 */
	defineUnknown: function (path: string, f: UnknownKeys): void {
		unknownKeys[path] = f;
	},

	/**
	 * TryUnder(Q, n): the use of the key n tried under the path Q (Q/n/.try={#1}, the key n of an unknown key that TikZ
	 * passes to another path: the code of the unknown keys gives its argument, the value V that HandleUnknownKey gives,
	 * as the value of an item, ItemValue), with its default; else undefined.
	 */
	/** @spec TryUnder */
	tryUnder: function (context: DrawingContext, Q: string, n: string): KeyUse | undefined {
		/** @branch TryUnder[run] */
		var P = Q + n;
		var u = tryKey(context, P);
		if (u !== undefined) {
			/** @branch TryUnder[if u ≠ ⊥] */
			var use = u;
			return function (V) {
				withDefault(context, P, itemValue(V), use);
			};
		}
		return undefined;
	},

	/**
	 * DefineHandler(h, f): f is the handler h of the table of section 22 whose effect is of a layer of the evaluation
	 * (.list reads the values of \foreach: Values, section 36; .tip declares a tip by DeclareTip: Arrows, section 27).
	 */
	defineHandler: function (h: "list" | "tip", f: HandlerCode): void {
		handlers[h] = f;
	},

	/** DefineAnimationItems(f): f are the procedures of the items of the animations (their layer gives them). */
	defineAnimationItems: function (f: AnimationItems): void {
		animationItems = f;
	},

	/**
	 * CodeText(P, V): the TeX code of the code of the key P with the value V in place of its arguments (KeyArguments,
	 * MacroBody; a computed value is its text, CodeValue), a text that is put where it is read instead of being run
	 * (the text of a tick: TickText of section 36, todo-dv-tick-typesetter). The key has one part of TeX code, the
	 * built-in one or the one that the user gave; another key is not usable at this place.
	 */
	/** @spec CodeText */
	codeText: function (context: DrawingContext, P: string, V: UserKeyValue): AST.Text<UserText> {
		/** @branch CodeText[run] */
		var code = context.env.K.get(P)?.code;
		var part = code !== undefined && code.parts.length === 1 ? code.parts[0] : undefined;
		if (code === undefined || part === undefined || part.kind !== "code") {
			/** @branch CodeText[if P のコードが TeX のコード 1 つでない] */
			throw reportMacroProblem(P, "not usable at this place");
		}
		return substituteCode(part.written, keyArguments(P, code.args, codeValue(V)));
	},

	/**
	 * ExponentForm(m, places, e): how the part of the exponent e of a number is written, after its mantissa m, rounded,
	 * with the zeros up to the places digits after the period. The key list of sci generic (in the state, as written) is
	 * used here, with #1, #2 and #3 replaced by the texts of the exponent, of the flag of the sign (0 for 0, 1 for a
	 * positive number, 2 for a negative one) and of the mantissa without its sign (CodeValue), in a group: the texts of
	 * its two keys after it are the form. The order of the steps is that of \pgfmathfloatrounddisplaystyle@generic,
	 * pgfmathfloat.code.tex 930-942 (ported). It takes numbers only, and reads the key list
	 * from the state, so that no other module gives a code of its own the text of a computed value.
	 */
	/** @spec ExponentForm */
	exponentForm: function (context: DrawingContext, m: Decimal, places: number, e: number): ExponentForm {
		/** @branch ExponentForm[run] */
		const style = context.env.numberFormat.exponentStyle;
		switch (style.kind) {
			case "generic":
				/** @branch ExponentForm[case Λ.numberFormat.exponentStyle: generic⟨s⟩] */
				return context.group(function () {
					const flag = m.digits.length === 0 ? 0 : m.negative ? 2 : 1;
					const values = [Made.number(e), Made.number(flag), Made.decimal({...m, negative: false}, places)];
					Keys.keys(context, Keys.styleKeys(style.keys, values.map(codeValue)), "/pgf/number format/sci generic/");
					const text = (P: "/pgf/number format/sci generic/mantissa sep" | "/pgf/number format/sci generic/exponent") =>
						withReadValue(context, readStoredKey(context, P), (t) => t.writtenText());
					return {
						kind: "generic",
						separator: text("/pgf/number format/sci generic/mantissa sep"),
						text: text("/pgf/number format/sci generic/exponent")
					};
				});
			default:
				/** @branch ExponentForm[case Λ.numberFormat.exponentStyle: ほか] */
				return style;
		}
	},

	/** The value of the key in use, NOVALUE for none. */
	currentValue: function (context: DrawingContext): UserKeyValue {
		return Keys.current(context).value;
	},

	/**
	 * The value of the key in use where a code of TikZJax reads it as TeX code (pics/angle), as the argument of the code
	 * (CodeArgument), empty for none: a range of the input. TikZJax gives a computed value only to the built-in keys, to
	 * the codes that the user gave in their place, to the code of tick typesetter and to the key list of sci generic
	 * (CodeValue), never to such a code.
	 */
	currentText: function (context: DrawingContext): AST.SourceSpan {
		var V = Keys.current(context).value;
		switch (V.kind) {
			case "missing":
			case "text":
				return handlerCode(codeArgument(V)).span;
			case "made":
				throw illegalState("a computed value given to a code of TikZJax that reads TeX code");
			default:
				throw unknownKind(V);
		}
	},

	/**
	 * Current: the key in use, its value (TeX code, or NOVALUE for none) and the key as it is written, which the
	 * procedures of TikZJax that a key runs read; they run in the codes of keys only.
	 */
	current: function (context: DrawingContext): {key: string; value: UserKeyValue; written: string} {
		var env = context.env;
		if (env.currentKey === undefined || env.currentValue === undefined) {
			throw illegalState("the key in use is read outside of a key");
		}
		return {key: env.currentKey, value: env.currentValue, written: env.currentKeyWritten ?? env.currentKey};
	},

	/**
	 * StyleKeys(s, args): the key list of the style s with its arguments args replaced (ReadValue: SyntaxError where it
	 * stops): an argument omitted is empty, and an item whose whole value is such an argument is the key without a value
	 * (s/.style={draw=#1} used as [s] is [draw]; pgfkeys gives it \pgfkeysnovalue, pgfkeys.code.tex 396-397).
	 */
	/** @spec StyleKeys */
	styleKeys: function (code: AST.Text<UserText>, args: (KeyText | NoValue)[]): AST.KeyList {
		/** @branch StyleKeys[run] */
		var texts = args.map(handlerText);
		var read = function (value: AST.Text<UserText>): AST.KeyList {
			return Code.read(Code.keylistRule, value.span);
		};
		var l = read(substituteCode(code, args));
		if (
			!args.some(function (a) {
				return isMissing(a);
			})
		) {
			/** @branch StyleKeys[if args に Missing がない] */
			return l;
		}
		// (the keys of s whose whole value is an argument omitted, by their places: an argument omitted is empty, so the
		// items of s and of l are the same items)
		var missing = args.map(function (a) {
			return isMissing(a);
		});
		var omitted = read(code)
			.items.toArray()
			.map(function (o) {
				return o.isSome() ? o.get.withoutValue(missing, texts) : undefined;
			});
		return new AST.KeyList(
			List.fromArray(
				l.items.toArray().map(function (o, i) {
					var item = omitted[i];
					return item !== undefined ? new Option.Some<AST.KeyItemType>(item) : o;
				})
			)
		);
	},

	/**
	 * StyledOptions(styles, opts, base): one list of TikZ, \tikzset{s/.try, …, opts}: the styles of the object
	 * (every … and the like: a name, or a name and its value) are tried in order, then the keys of the options are
	 * used (a list of options, or an option that may be omitted; none by default). A path that .cd sets in the list
	 * holds to its end, as in pgfkeys.
	 */
	/** @spec StyledOptions */
	styledOptions: function (
		context: DrawingContext,
		styles: StyleTry[],
		opts: OptionsList = List.empty,
		base: string = "/tikz/"
	): void {
		/** @branch StyledOptions[run] */
		Keys.underPath(context, base, function () {
			styles.forEach(function (s) {
				tryWithDefault(context, Keys.fullName(context, s.name), s.value);
			});
			opts.foreach(function (o) {
				Keys.applyKeyList(context, o.keys);
			});
		});
	},

	/** A style of an object that StyledOptions tries: its name, with the value v (Missing by default). */
	styleTry: function <S extends string>(name: string, v?: Constant<S>): StyleTry {
		return {name: name, value: v === undefined ? NOVALUE : keyText(constantSpan(v))};
	},

	/**
	 * ⟨k=⟨v⟩⟩ of ⟪[…]⟫ (section 20): the item of a key list made directly that uses the key n with the value v that
	 * TikZJax computed (Made), by ApplyKey where the list is used: a procedure of TikZJax (Native), so that the key lists
	 * of the AST hold only texts.
	 */
	madeItem: function <N extends string>(n: Constant<N>, v: Made<AST.MadeValue | Degrees>): Option<AST.KeyItemType> {
		return new Option.Some<AST.KeyItemType>(
			Keys.native(n, function (c) {
				Keys.applyKey(c, n, v);
			})
		);
	},

	/**
	 * The effect of line join with the join v (a word of its row, read when the options are used): the code of the
	 * graphic state that the options collect (\tikz@addoption, tikz.code.tex 106). The key join with such a word has
	 * the same effect (Key join of the library chains).
	 */
	lineJoin: function (context: DrawingContext, v: Readable<AST.Text>): void {
		context.env.addOption(function () {
			context.env.setGraphic({join: Read.name(context, v)});
		});
	},

	/** P/.code of the procedure f of TikZJax (Native), which replaces the code of P. */
	setNativeCode: function (context: DrawingContext, P: string, f: (context: DrawingContext) => void): void {
		setCode(context, {key: P, code: codeOf(Keys.native(P, f))});
	},

	/**
	 * Native(name, f): the procedure f of TikZJax as a part of a code or an item of a key list (AST.Native); it has no
	 * name that the input can use.
	 */
	native,

	/**
	 * The key list of one item that applies the value keys, read where the item is used (ApplyKeyList): a value kept as
	 * it was given, or one that ReadOperand read first; no value applies no key.
	 */
	/** @spec Kept */
	kept: function (name: string, keys: Readable<AST.KeyList | AST.Missing>): AST.KeyList {
		/** @branch Kept[run] */
		var item = Keys.native(name, function (c) {
			withReadValue(c, keys, (l) => {
				if (!isMissing(l)) {
					/** @branch Kept[if x が省いた値でない] */
					Keys.applyKeyList(c, l);
				}
			});
		});
		return new AST.KeyList(List.fromArray<Option<AST.KeyItemType>>([new Option.Some(item)]));
	},

	/**
	 * Quote(q): the item of the quotes library ("text" options): the keys of the meaning of the quotes of the place (a
	 * node, a to or an edge, a pic), with #1 its text and #2 its options, the swap and the keys after the text, used as
	 * keys (QuoteAs; \tikz@quotes@as{text}{',options} and \pgfkeysalso, tikzlibraryquotes.code.tex 14-36): the meaning that
	 * TikZ gives and the one that the user writes take that one path, so the key of the meaning (label, pin, edge
	 * node, pic text) runs with what the user added to it; the keys are relative to Λ.path, as \pgfkeysalso.
	 */
	/** @spec Quote */
	quote: function (context: DrawingContext, q: AST.Quote): void {
		/** @branch Quote[run] */
		var env = context.env;
		// (the meaning of the quotes now: section 38, issue-quotes-mean-in-options)
		var m: UserText;
		switch (env.optContext) {
			case "node":
			case "graph node":
				/** @branch Quote[case Λ.optContext: node | graph node] */
				m = env.nodeQuotes;
				break;
			case "to":
			case "edge":
			case "graph edge":
				/** @branch Quote[case Λ.optContext: to | edge | graph edge] */
				m = env.edgeQuotes;
				break;
			case "pic":
				/** @branch Quote[case Λ.optContext: pic] */
				m = env.picQuotes;
				break;
			case "animate":
				/** @branch Quote[case Λ.optContext: animate] */
				// (the value of an entry of an animation, the first char syntax of animate: AnimationValue of section 36)
				animations().value(context, q);
				return;
			default:
				/** @branch Quote[case Λ.optContext: それ以外] */
				throw error("a quoted key can be written only in the options of a node, to, edge or pic");
		}
		quoteAs(context, m, q);
	},

	/**
	 * SetColor(c): color=c and the color keys (tikz.code.tex 258-278, 1663), c the AST of the color: the color of the
	 * text is c, made a color in the box of the text (\def\tikz@textcolor), and the options set the current color, the
	 * stroke and the fill to c when they are used (\pgfsetcolor: . in c is the current color then).
	 */
	/** @spec SetColor */
	setColor: function (context: DrawingContext, v: KeyArg<AST.ColorExpr>): void {
		/** @branch SetColor[run] */
		var env = context.env;
		env.textc = v;
		// (the colors that copy shadow gives to its shadow: section 38, issue-copy-shadow-color)
		env.paintValues = {fill: v, draw: v};
		env.addOption(function () {
			var c = Read.color(context, v);
			context.env.setGraphic(colorFields(c));
		});
	},

	/**
	 * SetPaint(m, v): draw=v (m draw) and fill=v (m fill), tikz.code.tex 503-530: a way of using the path (ModeOfValue).
	 * A color is the color of the mode in Λ.paintValues (\def\tikz@strokecolor, \def\tikz@fillcolor), which copy shadow
	 * reads, and makes the key one of the options of the path, whose use makes it the stroke (the fill) then
	 * (\pgfsetstrokecolor, \pgfsetfillcolor: . in v is the current color then).
	 */
	/** @spec SetPaint */
	setPaint: function (context: DrawingContext, mode: "draw" | "fill", v: PaintValue): void {
		/** @branch SetPaint[run] */
		var colorField = fieldOf(PAINT_FIELDS[mode]);
		Modes.modeOfValue(context, mode, v, function () {
			var env = context.env;
			env.paintValues = mode === "fill" ? {fill: v, draw: env.paintValues.draw} : {fill: env.paintValues.fill, draw: v};
			env.pathOptions = true;
			env.addOption(function () {
				var color = Read.paint(context, v);
				if (color !== undefined) context.env.setGraphic({[colorField]: color});
			});
		});
	},

	/**
	 * PassOn(v, names): the value v of the code of a key given on to the keys of the names, in their order, as the value
	 * of an item n={v} (ItemValue), as TikZ's styles and codes give {#1} to them (inner sep, minimum size, the sizes of
	 * the shapes of decorations.shapes, the radii, name path local: pgfmoduleshapes.code.tex 890, 896,
	 * pgflibrarydecorations.shapes.code.tex 27-46, pgfmoduledecorations.code.tex 59, tikz.code.tex 5142,
	 * tikzlibraryintersections.code.tex 23-25; the unknown keys of text effects and of the nodes of graphs:
	 * tikzlibrarydecorations.text.code.tex 87-88, tikzlibrarygraphs.code.tex 1216-1221). Each keeps the value as its own
	 * and reads it by its own rule.
	 */
	/** @spec PassOn */
	passOn: function (context: DrawingContext, V: OrdinaryKeyValue, names: string[]): void {
		/** @branch PassOn[run] */
		names.forEach(function (n) {
			Keys.applyKey(context, n, itemValue(V));
		});
	},

	/**
	 * The styles built in TikZJax (their initial values in the key tables), as TeX code of key lists.
	 * TikzConfiguration puts them in KeyTable.embeddedKeyMap.
	 */
	embeddedStyles: {
		// the line widths, the dashes, the positions on a segment and the bends of a parabola (tikz.code.tex 1559,
		// 1575-1590, 1615-1624)
		"ultra thin": "line width=0.1pt",
		"very thin": "line width=0.2pt",
		"thin": "line width=0.4pt",
		"semithick": "line width=0.6pt",
		"thick": "line width=0.8pt",
		"very thick": "line width=1.2pt",
		"ultra thick": "line width=1.6pt",
		"help lines": "color=gray, line width=0.2pt",
		// (the key style uses its value: tikz.code.tex 1652)
		"style": "#1",
		// (the styles of the opacity: tikz.code.tex 1605-1613)
		"transparent": "opacity=0",
		"ultra nearly transparent": "opacity=0.05",
		"very nearly transparent": "opacity=0.1",
		"nearly transparent": "opacity=0.25",
		"semitransparent": "opacity=0.5",
		"nearly opaque": "opacity=0.75",
		"very nearly opaque": "opacity=0.9",
		"ultra nearly opaque": "opacity=0.95",
		"opaque": "opacity=1",
		"fading angle": "fading transform={rotate={#1}}",
		// the styles of the number format (pgfmathfloat.code.tex 993-994, 1013, 1028, 1034-1037, 1040, 1065-1080)
		"/pgf/number format/zerofill": "/pgf/number format/fixed zerofill={#1}, /pgf/number format/sci zerofill={#1}",
		"/pgf/number format/print sign": "/pgf/number format/showpos={#1}",
		"/pgf/number format/dec sep": "/pgf/number format/set decimal separator={#1}",
		"/pgf/number format/1000 sep": "/pgf/number format/set thousands separator={#1}",
		// (a key with a value only takes two levels of braces off: KeyPart)
		"/pgf/number format/use period": `/pgf/number format/set decimal separator={{${PERIOD_SEPARATORS.decimal}}}, /pgf/number format/set thousands separator={{${PERIOD_SEPARATORS.thousands}}}`,
		"/pgf/number format/use comma":
			"/pgf/number format/set decimal separator={{{,}}}, /pgf/number format/set thousands separator={.}",
		"/pgf/number format/every relative": "/pgf/number format/std",
		"/pgf/number format/relative style": "/pgf/number format/every relative/.append style={#1}",
		"/pgf/number format/verbatim":
			"/pgf/number format/sci generic={mantissa sep=,exponent={e##1}}, /pgf/number format/1000 sep=, /pgf/number format/skip 0.=false, /pgf/number format/print sign=false, /pgf/number format/dec sep=., /pgf/number format/assume math mode, /pgf/number format/@dec sep mark=, /pgf/number format/@sci exponent mark=",
		// (the defaults of the parameters of the patterns of patterns.meta, used under /pgf/pattern keys/ where the
		// pattern is used: pgflibrarypatterns.meta.code.tex 306-312, 348-354, 392-398, 435-442)
		"/pgf/patterns/Lines/defaults":
			"distance/.initial=3pt, angle/.initial=0, xshift/.initial=0pt, yshift/.initial=0pt, line width/.initial=\\the\\pgflinewidth",
		"/pgf/patterns/Hatch/defaults":
			"distance/.initial=3pt, angle/.initial=0, xshift/.initial=0pt, yshift/.initial=0pt, line width/.initial=\\the\\pgflinewidth",
		"/pgf/patterns/Dots/defaults":
			"distance/.initial=3pt, angle/.initial=0, xshift/.initial=0pt, yshift/.initial=0pt, radius/.initial=.5pt",
		"/pgf/patterns/Stars/defaults":
			"distance/.initial=3mm, angle/.initial=0, xshift/.initial=0pt, yshift/.initial=0pt, radius/.initial=1mm, points/.initial=5",
		"solid": "dash pattern=",
		"dotted": "dash pattern=on \\pgflinewidth off 2pt",
		"densely dotted": "dash pattern=on \\pgflinewidth off 1pt",
		"loosely dotted": "dash pattern=on \\pgflinewidth off 4pt",
		"dashed": "dash pattern=on 3pt off 3pt",
		"densely dashed": "dash pattern=on 3pt off 2pt",
		"loosely dashed": "dash pattern=on 3pt off 6pt",
		// (the double line: tikz.code.tex 233)
		"double equal sign distance": "double distance between line centers=0.45ex",
		// (\the\pgflinewidth: the line width when the style is used, 1591-1602)
		"dashdotted": "dash pattern=on 3pt off 2pt on \\the\\pgflinewidth off 2pt",
		"densely dashdotted": "dash pattern=on 3pt off 1pt on \\the\\pgflinewidth off 1pt",
		"loosely dashdotted": "dash pattern=on 3pt off 4pt on \\the\\pgflinewidth off 4pt",
		"dashdotdotted": "dash pattern=on 3pt off 2pt on \\the\\pgflinewidth off 2pt on \\the\\pgflinewidth off 2pt",
		"densely dashdotdotted":
			"dash pattern=on 3pt off 1pt on \\the\\pgflinewidth off 1pt on \\the\\pgflinewidth off 1pt",
		"loosely dashdotdotted":
			"dash pattern=on 3pt off 4pt on \\the\\pgflinewidth off 4pt on \\the\\pgflinewidth off 4pt",
		"dash dot": "dash pattern=on 3pt off 2pt on \\the\\pgflinewidth off 2pt",
		"densely dash dot": "dash pattern=on 3pt off 1pt on \\the\\pgflinewidth off 1pt",
		"loosely dash dot": "dash pattern=on 3pt off 4pt on \\the\\pgflinewidth off 4pt",
		"dash dot dot": "dash pattern=on 3pt off 2pt on \\the\\pgflinewidth off 2pt on \\the\\pgflinewidth off 2pt",
		"densely dash dot dot": "dash pattern=on 3pt off 1pt on \\the\\pgflinewidth off 1pt on \\the\\pgflinewidth off 1pt",
		"loosely dash dot dot": "dash pattern=on 3pt off 4pt on \\the\\pgflinewidth off 4pt on \\the\\pgflinewidth off 4pt",
		"at start": "pos=0",
		"very near start": "pos=0.125",
		"near start": "pos=0.25",
		"midway": "pos=0.5",
		"near end": "pos=0.75",
		"very near end": "pos=0.875",
		"at end": "pos=1",
		"bend at start": "bend pos=0, bend={+(0,0)}",
		"bend at end": "bend pos=1, bend={+(0,0)}",
		// pictures, scopes, paths and nodes
		"every picture": "",
		"every scope": "",
		"every path": "",
		"every node": "",
		"every to": "",
		"every edge": "draw",
		"every label": "draw=none,fill=none",
		"every edge quotes": "auto",
		"every pin": "draw=none,fill=none",
		"every pin edge": "help lines",
		// the paths of to of the library topaths (tikzlibrarytopaths.code.tex 15, 20, 25)
		"move to": "to path={(\\tikztotarget) \\tikztonodes}",
		"line to": "to path={-- (\\tikztotarget) \\tikztonodes}",
		"every curve to": "",
		// loops (tikzlibrarytopaths.code.tex 370; loop right and the like, whose angles are TikZJax's, are codes:
		// Connections.ts)
		"every loop": "->, shorten >=1pt",
		// the RDF engine (tikzlibraryrdf.code.tex 32, 93, 97-99)
		"/tikz/rdf engine/every statement": "",
		"/tikz/rdf engine/statements/has type": "predicate=rdf:type,object={#1}",
		"/tikz/rdf engine/statements/is a bag": "has type=rdf:Bag, is a container",
		"/tikz/rdf engine/statements/is a sequence": "has type=rdf:Seq, is a container",
		"/tikz/rdf engine/statements/is an alternative": "has type=rdf:Alt, is a container",
		// the style of the subgraph nodes (tikzlibrarygraphdrawing.code.tex 255-256)
		"subgraph nodes": "/tikz/every subgraph node/.style={#1}",
		"/tikz/graphs/subgraph nodes": "/tikz/every subgraph node/.style={#1}",
		"every on background layer": "",
		// the background of a picture: the styles of its parts, the looseness of its frame, and the keys that show a
		// part (tikzlibrarybackgrounds.code.tex 33-38, 55-56, 62-63)
		"background rectangle": "draw",
		"background top": "draw",
		"background bottom": "draw",
		"background left": "draw",
		"background right": "draw",
		"background grid": "help lines, draw",
		"loose background": "inner frame sep=2ex",
		"tight background": "inner frame sep=0ex",
		"framed": "style=show background rectangle",
		"gridded": "style=show background grid",
		"every matrix": "",
		"every cell": "",
		// the library matrix: the math nodes of the cells, and the styles of the delimiters
		// (tikzlibrarymatrix.code.tex 74-80, 138-142)
		"matrix of math nodes": "matrix of nodes, nodes={execute at begin node=$, execute at end node=$}",
		"every delimiter": "",
		"every left delimiter": "",
		"every right delimiter": "",
		"every above delimiter": "",
		"every below delimiter": "",
		"every shadow": "",
		// plots (tikz.code.tex 1274-1281, 1564)
		"every plot": "",
		"every mark": "",
		"mark options": "every mark/.style={#1}",
		"no marks": "mark=none",
		"no markers": "mark=none",
		// trees
		"edge from parent": "draw",
		"every child": "",
		"every child node": "",
		// trees (tikzlibrarytrees.code.tex 95-105)
		"edge from parent fork down":
			"edge from parent path={(\\tikzparentnode\\tikzparentanchor) -- +(0pt,-.5\\tikzleveldistance) -| (\\tikzchildnode\\tikzchildanchor)}",
		"edge from parent fork up":
			"edge from parent path={(\\tikzparentnode\\tikzparentanchor) -- +(0pt,.5\\tikzleveldistance) -| (\\tikzchildnode\\tikzchildanchor)}",
		"edge from parent fork left":
			"edge from parent path={(\\tikzparentnode\\tikzparentanchor) -- +(-.5\\tikzleveldistance,0pt) |- (\\tikzchildnode\\tikzchildanchor)}",
		"edge from parent fork right":
			"edge from parent path={(\\tikzparentnode\\tikzparentanchor) -- +(.5\\tikzleveldistance,0pt) |- (\\tikzchildnode\\tikzchildanchor)}",
		// petri
		"place": "circle, draw, inner sep=0pt, minimum size=5ex, every place",
		"transition": "rectangle, draw, inner sep=0pt, minimum size=4mm, every transition",
		"token": "fill=black, draw=none, circle, inner sep=0.5pt, minimum size=1ex, text=white, font=\\tiny, every token",
		"pre": "<-, shorten <=1pt",
		"post": "->, shorten >=1pt",
		"pre and post": "<->, shorten >=1pt, shorten <=1pt",
		"every place": "",
		"every transition": "",
		"every token": "",
		// mindmap (concept, mindmap and the other sizes are codes: Mindmap.ts; root concept and level 1 concept to
		// level 4 concept: MINDMAP_SIZES)
		"extra concept": "concept color=black!50, level 2 concept, concept, every extra concept",
		"every extra concept": "",
		"concept connection": "line width=1mm, shorten <=2mm, shorten >=2mm, cap=round, draw=black!50",
		"annotation":
			"shape=rectangle, minimum size=0pt, text width=3.5cm, outer sep=1.5mm, inner sep=1mm, text badly ragged, rounded corners, font=\\tiny, every annotation",
		"bar setting": "edge from parent path={(\\tikzparentnode) to[circle connection bar] (\\tikzchildnode)}",
		// chains: every join is an empty style that the library defines and uses without /.try (tikzlibrarychains.code.tex
		// 189, 192, 194); every on chain and every chain in are not defined, but used with /.try (153, 198)
		"every join": "",
		// automata (tikzlibraryautomata.code.tex 16-19, 34-35, 49, 51, 86-101): initial by arrow and accepting by arrow
		// are codes (Automata.ts)
		"every state": "",
		"state without output": "circle, draw, minimum size=2.5em, every state",
		"state with output": "circle split, draw, minimum size=2.5em, every state",
		"state": "state without output",
		"every accepting by arrow": "",
		"accepting by double": "double, outer sep=.5\\pgflinewidth+.3pt",
		"every initial by arrow": "",
		"initial by diamond": "shape=diamond",
		"initial above": "initial by arrow, initial where=above",
		"initial below": "initial by arrow, initial where=below",
		"initial left": "initial by arrow, initial where=left",
		"initial right": "initial by arrow, initial where=right",
		"accepting above": "accepting by arrow, accepting where=above",
		"accepting below": "accepting by arrow, accepting where=below",
		"accepting left": "accepting by arrow, accepting where=left",
		"accepting right": "accepting by arrow, accepting where=right",
		"accepting": "accepting by double",
		"initial": "initial by arrow",
		// er (tikzlibraryer.code.tex 16-35)
		"every entity": "",
		"entity": "rectangle, draw, minimum height=2\\baselineskip, minimum width=4\\baselineskip, every entity",
		"every relationship": "",
		"relationship": "diamond, draw, minimum size=1.5\\baselineskip, inner sep=1pt, every relationship",
		"every attribute": "",
		"attribute": "minimum size=1.5\\baselineskip, ellipse, draw, every attribute",
		"key attribute": "font=\\itshape, attribute",
		"every concept": "",
		"every mindmap": "",
		"every annotation": "",
		"every circle connection bar": "",
		// calendar (tikzlibrarycalendar.code.tex 76)
		"every day": "anchor=base east",
		// the shorthand of swap (tikz.code.tex 1110), round and sharp of the tips (pgflibraryarrows.meta.code.tex 77-78),
		// and circular drop shadow (tikzlibraryshadows.code.tex 61-71)
		"'": "swap",
		"/pgf/arrow keys/round": "line cap=round, line join=round",
		"/pgf/arrow keys/sharp": "line cap=butt, line join=miter",
		// (left, right and open of the tips: pgfcorearrows.code.tex 506-507, 521)
		"/pgf/arrow keys/left": "harpoon",
		"/pgf/arrow keys/right": "harpoon, swap",
		"/pgf/arrow keys/open": "fill=none",
		// (the shadows: tikzlibraryshadows.code.tex 42-54, 61-71, 81-93; general shadow, copy shadow and double copy
		// shadow are codes: Shadows.ts)
		"drop shadow":
			"general shadow={shadow scale=1, shadow xshift=.5ex, shadow yshift=-.5ex, opacity=.5, fill=black!50, every shadow, #1}",
		"circular drop shadow":
			"general shadow={shadow scale=1.1, shadow xshift=.3ex, shadow yshift=-.3ex, fill=black!50, path fading={circle with fuzzy edge 15 percent}, every shadow, #1}",
		"circular glow":
			"general shadow={shadow scale=1.25, shadow xshift=0pt, shadow yshift=0pt, fill=black!50, path fading={circle with fuzzy edge 15 percent}, every shadow, #1}",
		// (views: tikzlibraryviews.code.tex 15; meet and slice are codes: Views.ts)
		"view": "meet={#1}",
		// (spy: tikzlibraryspy.code.tex 14-34, 61; spy scope, lens and spy connection path are codes: Spy.ts)
		"spy using outlines":
			"spy scope={every spy on node/.style={very thin,draw}, every spy in node/.style={thick,draw}, #1}",
		"spy using overlays":
			"spy scope={every spy on node/.style={fill,fill opacity=0.2,text opacity=1}, every spy in node/.style={fill,fill opacity=0.2,text opacity=1}, #1}",
		"connect spies": "spy connection path={\\draw[thin] (tikzspyonnode) -- (tikzspyinnode);}",
		"magnification": "lens={scale={#1}}",
		"every spy on node": "",
		"every spy in node": "",
		// (the keys of the snakes for the decorations, pgfmoduledecorations.code.tex 2182-2187, and the triangles of the
		// snakes, tikzlibrarysnakes.code.tex 71-73)
		"/pgf/segment amplitude": "/pgf/decoration={amplitude={#1},shape height={2*(#1)}}",
		"/pgf/segment length": "/pgf/decoration={segment length={#1}}",
		"/pgf/segment angle": "/pgf/decoration={angle={#1}}",
		"/pgf/segment aspect": "/pgf/decoration={aspect={#1}}",
		"/pgf/segment object length": "/pgf/decoration={shape width={#1},radius={#1}}",
		"snake triangles 45": "snake=triangles,segment object length=2.41421356\\pgfsnakesegmentamplitude",
		"snake triangles 60": "snake=triangles,segment object length=1.73205081\\pgfsnakesegmentamplitude",
		"snake triangles 90": "snake=triangles,segment object length=\\pgfsnakesegmentamplitude",
		// (the styles of text effects along path: tikzlibrarydecorations.text.code.tex 93-96, 111-115, 135-136)
		"/pgf/decoration/text effects/every character": "",
		"/pgf/decoration/text effects/every character width": "/pgf/decoration/text effects/every character/.try",
		"/pgf/decoration/text effects/text along path": "inner xsep=0pt, anchor=base, transform shape",
		"/pgf/decoration/text effects/characters": "/pgf/decoration/text effects/every character/.style={#1}",
		"/pgf/decoration/text effects/characters/.append":
			"/pgf/decoration/text effects/every character/.append style={#1}",
		"/pgf/decoration/text effects/character widths": "/pgf/decoration/text effects/every character width/.style={#1}",
		"/pgf/decoration/text effects/character widths/.append":
			"/pgf/decoration/text effects/every character width/.append style={#1}",
		// the labels of to and edge (tikz.code.tex 1344-1345), and of the edges of the graphs (tikzlibrarygraphs.code.tex 173-174)
		"edge label": "/tikz/edge node={node[auto]{#1}}",
		"edge label'": "/tikz/edge node={node[auto, swap]{#1}}",
		"/tikz/graphs/edge label": "/tikz/graphs/edge node={node[auto]{#1}}",
		"/tikz/graphs/edge label'": "/tikz/graphs/edge node={node[auto, swap]{#1}}",
		// (the graphs: tikzlibrarygraphs.code.tex 58-62, 165-178, 1239-1241, 1272-1274, 2394, 2401, 2403-2404)
		"/tikz/graphs/--": "/tikz/graphs/default edge kind=--",
		"/tikz/graphs/->": "/tikz/graphs/default edge kind=->",
		"/tikz/graphs/<-": "/tikz/graphs/default edge kind=<-",
		"/tikz/graphs/<->": "/tikz/graphs/default edge kind=<->",
		"/tikz/graphs/-!-": "/tikz/graphs/default edge kind=-!-",
		"/tikz/graphs/edge": "/tikz/graphs/edges={#1}",
		"/tikz/graphs/edge quotes": "/tikz/every edge quotes/.style={#1}",
		"/tikz/graphs/edge quotes center": "/tikz/graphs/edge quotes={anchor=center}",
		"/tikz/graphs/edge quotes mid": "/tikz/graphs/edge quotes={anchor=mid}",
		"/tikz/graphs/clear >": "/tikz/graphs/target edge clear",
		"/tikz/graphs/clear <": "/tikz/graphs/source edge clear",
		"/tikz/graphs/n": "/tikz/graphs/V={1,...,#1}, /tikz/graphs/name shore V/.style={/tikz/graphs/name=V}",
		"/tikz/graphs/m": "/tikz/graphs/W={1,...,#1}, /tikz/graphs/name shore W/.style={/tikz/graphs/name=W}",
		"/tikz/graphs/name shore V": "",
		"/tikz/graphs/name shore W": "",
		// the style of the moves of the turtle (tikzlibraryturtle.code.tex 22)
		"/tikz/turtle/how": "",
		// the styles of the nets of paper (tikzlibraryfolding.code.tex 310-312)
		"every fold": "help lines",
		"every cut": "",
		"every ear": ""
	} as const satisfies Record<string, string>,

	// the defaults of the built-in styles and codes that have one in TikZ (k/.default: tikzlibraryangles.code.tex 27,
	// pgfmathfloat.code.tex 1014, 1041)
	embeddedDefaults: {
		"/tikz/pics/angle": "A--B--C",
		"/pgf/number format/zerofill": "true",
		"/pgf/number format/print sign": "true"
	} as const satisfies Record<string, string>,

	/**
	 * The definitions of the built-in key K (KEY_DEFINITIONS), made when K is used (or when its scope starts, for an
	 * entry named by a scope): the styles and the codes are defined
	 * by the definitions of the user and by the tables of the built-in keys only, so that no procedure defines a style
	 * of its own that takes the text of a value that it computed as #1 (test/tikz-design.mjs checks that SetCode and
	 * AddCode are not exported).
	 */
	defineByTable: function (context: DrawingContext, K: keyof typeof KEY_DEFINITIONS): void {
		KEY_DEFINITIONS[K].forEach(function (d) {
			if (d.operation === "replace") {
				setCode(context, {key: d.name, code: codeOf(...d.parts)});
			} else {
				addCode(context, d.name, [], d.parts);
			}
		});
	},

	// the codes of the built-in keys that are codes in pgfkeys, not effects of the key table: TeX code
	// (/utils/exec/.code={#1}: pgfkeys.code.tex 1103), or a procedure of TikZJax that a library adds (pics/angle)
	// (/tikz/data visualization/tick typesetter/.code=\pgfmathprintnumber{#1}: tikzlibrarydatavisualization.code.tex
	// 1164, whose code TickText reads as the text of a tick: CodeText)
	// (/tikz/evaluate/.code=\tikzmath{#1}: tikzlibrarymath.code.tex 727, the statements of \tikzmath where the key is
	// used)
	embeddedCodes: {
		"/utils/exec": writtenPart("code", new AST.Text<UserText>(constantSpan("#1"))),
		"/tikz/evaluate": writtenPart("code", new AST.Text<UserText>(constantSpan("\\tikzmath{#1}"))),
		"/tikz/data visualization/tick typesetter": writtenPart(
			"code",
			new AST.Text<UserText>(constantSpan("\\pgfmathprintnumber{#1}"))
		)
	} as Record<string, CodePart>,

	/** The records of the built-in styles (for KeyTable.embeddedKeyMap), by their full names (a name without the leading / is under /tikz/). */
	embeddedKeyRecords: function (): Record<string, KeyRecord> {
		var map = TikzUtil.emptyMap<KeyRecord>();
		// (the default of a key in the table of the defaults, a constant)
		var defaultOf = function (P: string): KeyText | undefined {
			var d = TikzUtil.lookup<string>(Keys.embeddedDefaults, P) as
				| (typeof Keys.embeddedDefaults)[keyof typeof Keys.embeddedDefaults]
				| undefined;
			return d === undefined ? undefined : keyText(constantSpan(d));
		};
		for (const [name, style] of Object.entries(Keys.embeddedStyles)) {
			var full = name.charAt(0) === "/" ? name : "/tikz/" + name;
			map[full] = {
				code: codeOf(stylePart(style)),
				value: undefined,
				default: defaultOf(full)
			};
		}
		for (const d of MINDMAP_SIZES.standard) {
			map[d.name] = {code: codeOf(...d.parts), value: undefined, default: undefined};
		}
		for (const [P, code] of Object.entries(Keys.embeddedCodes)) {
			map[P] = {code: codeOf(code), value: undefined, default: defaultOf(P)};
		}
		// (the initial texts of the built-in keys that keep the texts of their values)
		for (const [key, value] of Object.entries(KeyTable.builtinValueKeys)) {
			map[key] = {code: undefined, value: keyText(constantSpan(value)), default: undefined};
		}
		// (the keys .unknown of the paths whose unknown keys a procedure of TikZJax reads: DefineUnknown)
		for (const [path, f] of Object.entries(unknownKeys)) {
			map[childKey(path, ".unknown")] = {code: codeOf(unknownPart(f)), value: undefined, default: undefined};
		}
		// (the built-in keys forwarded to others: their effects, then Forward)
		for (const {from, to} of forwards) {
			const spec = TikzUtil.lookup(TikzParser.keyValues(), from);
			if (spec === undefined) {
				throw illegalState("the key " + from + " is forwarded but is no built-in key");
			}
			map[from] = {
				code: codeOf(builtinPart(from, spec), forward(lexTeX(to).span())),
				value: undefined,
				default: undefined
			};
		}
		return map;
	}
};

// The width keeps its AST. Read.textSize reads it at TextBox Size (section 28).
Keys.define("/tikz/text width", function (context, value) {
	context.env.textWidth = value;
});
// The height and the depth keep a setting that TextBox uses with the box (section 28).
export const applyTextHeight = defineTextExtentKey("/tikz/text height", function (context, setting) {
	context.env.textHeight = setting;
});
export const applyTextDepth = defineTextExtentKey("/tikz/text depth", function (context, setting) {
	context.env.textDepth = setting;
});

// ---- the built-in keys whose effects are simple (the others are defined by the layers of the evaluation, eval/)

(function () {
	var len = Read.length,
		num = Read.number,
		ev = Read.eval;
	var I = Geometry;

	// -- transformations and coordinates
	var unitKey = function (name: EnvField<"X" | "Y" | "Z">): KeyEffectOf<"/tikz/x" | "/tikz/y" | "/tikz/z"> {
		var axis = fieldOf(name);
		return function (c, v) {
			// (a coordinate is the vector; a number or a length is along the axis: each kind has unitVector)
			c.env[axis] = withReadValue(c, v, (x) => x.unitVector(c, axis));
		};
	};
	Keys.define("/tikz/x", unitKey("X"));
	Keys.define("/tikz/y", unitKey("Y"));
	Keys.define("/tikz/z", unitKey("Z"));
	// (rotate around x, y and z turn two of the unit vectors at once around the third, from their old values, by the
	// cosine and the sine of the angle read when the key is used, in the unit of the trig format (\pgfmathsin@,
	// pgfmathfunctions.trigonometric.code.tex 88-97); Λ.T does not change: tikz.code.tex 397-467)
	var sum = function (k: number, P: Point, l: number, Q: Point): Point {
		return I.add(I.mul(k, P), I.mul(l, Q));
	};
	Keys.define("/tikz/rotate around x", function (c, v) {
		var u = I.dir(readAngle(c, v)),
			Y = c.env.Y,
			Z = c.env.Z;
		c.env.Y = sum(u.x, Y, u.y, Z);
		c.env.Z = sum(-u.y, Y, u.x, Z);
	});
	Keys.define("/tikz/rotate around y", function (c, v) {
		var u = I.dir(readAngle(c, v)),
			X = c.env.X,
			Z = c.env.Z;
		c.env.X = sum(u.x, X, -u.y, Z);
		c.env.Z = sum(u.y, X, u.x, Z);
	});
	Keys.define("/tikz/rotate around z", function (c, v) {
		var u = I.dir(readAngle(c, v)),
			X = c.env.X,
			Y = c.env.Y;
		c.env.X = sum(u.x, X, u.y, Y);
		c.env.Y = sum(-u.y, X, u.x, Y);
	});
	Keys.define("/tikz/x radius", function (c, v) {
		c.env.rx = v;
	});
	Keys.define("/tikz/y radius", function (c, v) {
		c.env.ry = v;
	});
	// (shift reads its point as a point of the path, so + and ++ are from the saved position: it is in the chapter of
	// the coordinates of the evaluation)
	// (the transformation keys add their code, whose values are evaluated when it runs: \tikz@addtransform{\pgftransform…
	// {#1}}, tikz.code.tex 319-348)
	Keys.define("/tikz/xshift", function (c, v) {
		Transforms.transform(c, function () {
			return I.shift({x: len(c, v), y: 0});
		});
	});
	Keys.define("/tikz/yshift", function (c, v) {
		Transforms.transform(c, function () {
			return I.shift({x: 0, y: len(c, v)});
		});
	});
	Keys.define("/tikz/scale", function (c, v) {
		Transforms.transform(c, function () {
			var s = num(c, v);
			return I.scale(s, s);
		});
	});
	Keys.define("/tikz/xscale", function (c, v) {
		Transforms.transform(c, function () {
			return I.scale(num(c, v), 1);
		});
	});
	Keys.define("/tikz/yscale", function (c, v) {
		Transforms.transform(c, function () {
			return I.scale(1, num(c, v));
		});
	});
	Keys.define("/tikz/xslant", function (c, v) {
		Transforms.transform(c, function () {
			return {a: 1, b: 0, c: num(c, v), d: 1, e: 0, f: 0};
		});
	});
	Keys.define("/tikz/yslant", function (c, v) {
		Transforms.transform(c, function () {
			return {a: 1, b: num(c, v), c: 0, d: 1, e: 0, f: 0};
		});
	});
	Keys.define("/tikz/rotate", function (c, v) {
		Transforms.transform(c, function () {
			return I.rotate(readAngle(c, v));
		});
	});
	// (rotate around and scale around read their points as the points of the path: they are in the chapter of the
	// coordinates of the evaluation, with shift)
	Keys.define("/tikz/reset cm", function (c) {
		Transforms.addTransform(c, function () {
			c.env.T = I.identity;
		});
	});
	// (the shift of the transformation kept, its other parts reset: \pgftransformresetnontranslations,
	// pgfcoretransformations.code.tex 348-354)
	Keys.define("/tikz/shift only", function (c) {
		Transforms.addTransform(c, function () {
			var T = c.env.T;
			c.env.T = {a: 1, b: 0, c: 0, d: 1, e: T.e, f: T.f};
		});
	});
	Keys.define("/tikz/transform shape", function (c, v) {
		c.env.transformShape = Read.bool(c, v);
	});
	Keys.define("/tikz/current point is local", function (c, v) {
		c.env.cpLocal = Read.bool(c, v);
	});

	// -- the ways to use the path, and the drawing attributes
	Keys.define("/tikz/draw", function (c, v) {
		Keys.setPaint(c, "draw", v);
	});
	Keys.define("/tikz/fill", function (c, v) {
		Keys.setPaint(c, "fill", v);
	});
	// (the double line: a mode, the color of its inner line now, and every double; tikz.code.tex 191-233)
	var double = function (c: DrawingContext): void {
		Modes.addMode(c, "double");
		Keys.styledOptions(c, [Keys.styleTry("every double")]);
	};
	// (\pgfsetinnerstrokecolor: the AST of the color, \def\pgfinnerstrokecolor{#1}, pgfcoregraphicstate.code.tex 67, read
	// and made a color when the inner line is stroked)
	Keys.define("/tikz/double", function (c, v) {
		var kind = Modes.modeOfValue(c, "double", v, function () {
			c.env.innerColor = v;
		});
		if (kind !== "none") {
			Keys.styledOptions(c, [Keys.styleTry("every double")]);
		}
	});
	Keys.define("/tikz/double distance", function (c, v) {
		c.env.doubleSetup = {centers: false, d: len(c, v)};
		double(c);
	});
	Keys.define("/tikz/double distance between line centers", function (c, v) {
		c.env.doubleSetup = {centers: true, d: len(c, v)};
		double(c);
	});
	Keys.define("/tikz/shade", function (c, v) {
		var x = Read.word(c, v);
		if (x === "false" || x === "none") {
			Modes.removeMode(c, "shade");
		} else {
			Modes.addMode(c, "shade");
		}
	});
	Keys.define("/tikz/clip", function (c) {
		Modes.addMode(c, "clip");
	});
	Keys.define("/tikz/use as bounding box", function (c) {
		Modes.addMode(c, "bb");
	});
	Keys.define("/tikz/color", function (c, v) {
		Keys.setColor(c, v);
	});
	// (\def\tikz@textcolor: the AST of the value, made a color where the box of the text is made, tikz.code.tex 4115; an
	// empty value is the default color, no color of the text, 4113)
	Keys.define("/tikz/text", function (c, v) {
		c.env.textc = v;
	});
	// (the register now, and \pgfsetlinewidth with the value as written, evaluated when the options are used:
	// \tikz@semiaddlinewidth, tikz.code.tex 103; \pgfsetlinewidth sets the register too)
	Keys.define("/tikz/line width", function (c, v) {
		c.env.lw = len(c, v);
		c.env.addOption(function () {
			var w = len(c, v);
			c.env.lw = w;
			c.env.setGraphic({lwState: w});
		});
	});
	// (the options of the graphic state: each adds its code to the options (\tikz@addoption, tikz.code.tex 105-109,
	// 189, 240-248, 253), which reads its value when the options are used)
	// (cap is a key of the same code as line cap, tikz.code.tex 105-108; join is the key of the library chains, which is
	// line join for a word of the joins of lines: eval/lib/Chains.ts)
	(["line cap", "cap"] as const).forEach(function (n) {
		Keys.define(`/tikz/${n}`, function (c, v) {
			c.env.addOption(function () {
				c.env.setGraphic({cap: Read.name(c, v)});
			});
		});
	});
	Keys.define("/tikz/line join", function (c, v) {
		Keys.lineJoin(c, v);
	});
	// (\pgfsetmiterlimit: a limit below 1 is an error, pgfcoregraphicstate.code.tex 79-82)
	Keys.define("/tikz/miter limit", function (c, v) {
		c.env.addOption(function () {
			c.env.setGraphic({miter: miterLimit(num(c, v))});
		});
	});
	Keys.define("/tikz/even odd rule", function (c) {
		c.env.addOption(function () {
			c.env.rule = fillRules.evenOdd;
		});
	});
	Keys.define("/tikz/nonzero rule", function (c) {
		c.env.addOption(function () {
			c.env.rule = fillRules.nonzero;
		});
	});
	// (\pgfsetstrokeopacity and \pgfsetfillopacity parse their values when they run, pgfcoretransparency.code.tex 22-30)
	Keys.define("/tikz/opacity", function (c, v) {
		c.env.addOption(function () {
			c.env.setGraphic({dop: num(c, v), fop: num(c, v)});
		});
	});
	Keys.define("/tikz/draw opacity", function (c, v) {
		c.env.addOption(function () {
			c.env.setGraphic({dop: num(c, v)});
		});
	});
	Keys.define("/tikz/fill opacity", function (c, v) {
		c.env.addOption(function () {
			c.env.setGraphic({fop: num(c, v)});
		});
	});
	// (a macro of the keys, the value as written: \def\tikz@textopacity, tikz.code.tex 1131; TextOpacity parses it)
	Keys.define("/tikz/text opacity", function (c, v) {
		c.env.top = v;
	});
	// (\pgfsetblendmode: a mode of PDF, or an error, pgfsys-common-pdf.def 84-112)
	Keys.define("/tikz/blend mode", function (c, v) {
		c.env.addOption(function () {
			c.env.setGraphic({blend: blendMode(Read.name(c, v))});
		});
	});
	// (a transparency group of the scope: isolated, with the options of the group, or with the drawings in it blended
	// by the mode, tikz.code.tex 594-595; the options start from isolated=false, knockout=false,
	// pgfcoretransparency.code.tex 102-108)
	Keys.define("/tikz/transparency group", function (c, v) {
		c.env.transparencyGroup = {isolated: true, blend: "normal"};
		withReadValue(c, v, function (x) {
			if (!isMissing(x)) {
				Keys.keys(c, x, "/pgf/transparency group options/");
			}
		});
	});
	Keys.define("/tikz/blend group", function (c, v) {
		c.env.transparencyGroup = {isolated: true, blend: blendMode(Read.name(c, v))};
	});
	// (a key of the value of transparency group, which sets the group before it)
	/** @spec Key /pgf/transparency group options/isolated */
	Keys.define("/pgf/transparency group options/isolated", function (c, v) {
		/** @branch Key /pgf/transparency group options/isolated[run] */
		// (the value is read in every place, as every key of a boolean reads it: section 38, issue-boolean-value)
		var isolated = Read.bool(c, v);
		var tg = c.env.transparencyGroup;
		if (tg !== undefined) {
			c.env.transparencyGroup = {isolated: isolated, blend: tg.blend};
		}
	});
	// (SVG has no knockout group: TODO.md, the features left out)
	/** @spec Key /pgf/transparency group options/knockout */
	Keys.define("/pgf/transparency group options/knockout", function (c, v) {
		/** @branch Key /pgf/transparency group options/knockout[run] */
		if (Read.bool(c, v)) {
			/** @branch Key /pgf/transparency group options/knockout[if v が真] */
			throw error("a knockout transparency group cannot be drawn in SVG");
		}
	});

	// -- shadings
	// (each key of a shading sets its items and adds the mode shade: tikz.code.tex 600-622)
	var shadingKey = function <T>(f: (c: DrawingContext, v: KeyArg<T>) => void): KeyEffect<KeyArg<T>> {
		return function (c, v) {
			f(c, v);
			Modes.addMode(c, "shade");
		};
	};
	// (top color and left color set the top, bottom color and right color the bottom; the middle is the mix of both)
	var axisKey = function (
		which: EnvField<"shadeTop" | "shadeBottom">,
		angle: number
	): KeyEffect<KeyArg<AST.ColorExpr>> {
		return shadingKey<AST.ColorExpr>(function (c, v) {
			var env = c.env;
			env[fieldOf(which)] = Read.color(c, v);
			env.shadeMiddle = Colors.mix(env.shadeTop, 50, env.shadeBottom);
			env.shading = AST.Text.constant("axis");
			env.shadingAngle = Degrees.of(angle);
		});
	};
	Keys.define("/tikz/top color", axisKey("shadeTop", 0));
	Keys.define("/tikz/bottom color", axisKey("shadeBottom", 0));
	Keys.define("/tikz/left color", axisKey("shadeTop", 90));
	Keys.define("/tikz/right color", axisKey("shadeBottom", 90));
	Keys.define(
		"/tikz/middle color",
		shadingKey<AST.ColorExpr>(function (c, v) {
			c.env.shadeMiddle = Read.color(c, v);
			c.env.shading = AST.Text.constant("axis");
		})
	);
	Keys.define(
		"/tikz/inner color",
		shadingKey<AST.ColorExpr>(function (c, v) {
			c.env.shadeInner = Read.color(c, v);
			c.env.shading = AST.Text.constant("radial");
		})
	);
	Keys.define(
		"/tikz/outer color",
		shadingKey<AST.ColorExpr>(function (c, v) {
			c.env.shadeOuter = Read.color(c, v);
			c.env.shading = AST.Text.constant("radial");
		})
	);
	Keys.define(
		"/tikz/ball color",
		shadingKey<AST.ColorExpr>(function (c, v) {
			c.env.shadeBall = Read.color(c, v);
			c.env.shading = AST.Text.constant("ball");
		})
	);
	// (the colors of the corners of the shading bilinear interpolation of the library shadings: the shading and the
	// color of the corner by \colorlet, tikzlibraryshadings.code.tex 15-18)
	var cornerKey = function (
		which: EnvField<"shadeLowerLeft" | "shadeLowerRight" | "shadeUpperLeft" | "shadeUpperRight">
	): KeyEffect<KeyArg<AST.ColorExpr>> {
		return shadingKey<AST.ColorExpr>(function (c, v) {
			c.env[fieldOf(which)] = Read.color(c, v);
			c.env.shading = AST.Text.constant("bilinear interpolation");
		});
	};
	Keys.define("/tikz/lower left", cornerKey("shadeLowerLeft"));
	Keys.define("/tikz/lower right", cornerKey("shadeLowerRight"));
	Keys.define("/tikz/upper left", cornerKey("shadeUpperLeft"));
	Keys.define("/tikz/upper right", cornerKey("shadeUpperRight"));
	// (\def\tikz@shading{#1}, tikz.code.tex 600: the AST of the name, read where the path is shaded, NamedShading)
	Keys.define(
		"/tikz/shading",
		shadingKey<AST.Text>(function (c, v) {
			c.env.shading = v;
		})
	);
	// (\def\tikz@shade@angle{#1}, tikz.code.tex 601: the AST of the angle, read where the path is shaded, Shading and
	// TikzFading)
	Keys.define(
		"/tikz/shading angle",
		shadingKey<AST.Expr>(function (c, v) {
			c.env.shadingAngle = v;
		})
	);

	Keys.define("/tikz/preaction", function (c, v) {
		c.env.preactions = c.env.preactions.concat([v]);
	});
	Keys.define("/tikz/postaction", function (c, v) {
		c.env.postactions = c.env.postactions.concat([v]);
	});
	Keys.define("/tikz/path picture", function (c, v) {
		Modes.addMode(c, "pathpicture");
		// (the code as written, read as statements where the path picture is drawn: section 14, the parts of code)
		c.env.picture = {kind: "code", code: v};
	});
	// (path fading and scope fading: a mode of the current path; none turns it off; a name sets the fading, which later
	// paths inherit, and turns it on; no value turns it on with the fading before: tikz.code.tex 553-578); the name is
	// the value of the key (<table-name>, \def\tikz@path@fading{#1}), kept as its AST and read where the fading is used
	// (Fade).
	var fadingKey = function (
		mode: string,
		set: (c: DrawingContext, v: KeyArg<AST.Text | NoValue>) => void
	): KeyEffectOf<"/tikz/path fading" | "/tikz/scope fading"> {
		return function (c, v) {
			Modes.modeOfValue(c, mode, v, () => set(c, v));
		};
	};
	Keys.define(
		"/tikz/path fading",
		fadingKey("fade", function (c, w) {
			c.env.fading = w;
		})
	);
	Keys.define(
		"/tikz/scope fading",
		fadingKey("scopefade", function (c, w) {
			c.env.scopeFading = w;
		})
	);
	// (tikz.code.tex 579-588; fading angle is a style: fading transform={rotate={#1}})
	Keys.define("/tikz/fit fading", function (c, v) {
		c.env.fadeFit = Read.bool(c, v);
	});
	Keys.define("/tikz/fading transform", function (c, v) {
		c.env.fadeTransform = v;
	});
	// (a choice: overlay=false counts the paths again, tikz.code.tex 1086-1090)
	Keys.define("/tikz/overlay", function (c, v) {
		c.bbFrozen = Read.bool(c, v);
	});
	Keys.define("/tikz/rounded corners", function (c, v) {
		c.env.rc = len(c, v);
	});
	Keys.define("/tikz/sharp corners", function (c) {
		c.env.rc = 0;
	});

	// -- the settings of the path operations
	// (radius is evaluated once, and both radii keep its value, \pgfmathresult with pt when it has a unit: radius/.code
	// of tikz.code.tex 289-296)
	Keys.define("/tikz/radius", function (c, v) {
		// (⟪⟨x⟩pt⟫ or ⟪⟨x⟩⟫: the number of the text of \pgfmathresult, PgfmathValue)
		var r = ev(c, v),
			t = Made.number(pgfmathValue(r), r.u ? "pt" : "");
		Keys.applyKey(c, "/tikz/x radius", t);
		Keys.applyKey(c, "/tikz/y radius", t);
	});
	Keys.define("/tikz/start angle", function (c, v) {
		c.env.sa = v;
	});
	Keys.define("/tikz/end angle", function (c, v) {
		c.env.ea = v;
	});
	Keys.define("/tikz/delta angle", function (c, v) {
		c.env.da = v;
	});
	Keys.define("/tikz/step", function (c, v) {
		// (the value as written, for both axes, read by the grid: a point too, whose x and y are then those of the
		// grid, section 38, issue-step-point-at-grid)
		c.env.xstep = v;
		c.env.ystep = v;
	});
	Keys.define("/tikz/xstep", function (c, v) {
		c.env.xstep = v;
	});
	Keys.define("/tikz/ystep", function (c, v) {
		c.env.ystep = v;
	});
	Keys.define("/tikz/bend pos", function (c, v) {
		c.env.bendPos = num(c, v);
	});
	// (the bend is v above the base, v evaluated when the bend is used: tikz.code.tex 1215-1217)
	Keys.define("/tikz/parabola height", function (c, v) {
		c.env.bendPos = 0.5;
		c.env.parabolaBend = {
			at: function () {
				return {x: 0, y: len(c, v)};
			},
			rel: true,
			moves: false
		};
	});
	Keys.define("/tikz/name path", function (c, v) {
		Modes.addModeCode(c, {kind: "name", name: Read.name(c, v), global: false});
	});
	Keys.define("/tikz/name path global", function (c, v) {
		Modes.addModeCode(c, {kind: "name", name: Read.name(c, v), global: true});
	});
	// (name path local/.code={\pgfkeys{/tikz/name path={#1}}}: tikzlibraryintersections.code.tex 23-25)
	Keys.define("/tikz/name path local", function (c, v, V) {
		Keys.passOn(c, V, ["/tikz/name path"]);
	});
	// (tikz.code.tex 536-537)
	Keys.define("/tikz/save path", function (c, v) {
		Modes.addModeCode(c, {kind: "save", name: withReadValue(c, v, (x) => x.text)});
	});
	Keys.define("/tikz/use path", function (c, v) {
		Modes.addModeCode(c, {kind: "use", name: withReadValue(c, v, (x) => x.text)});
	});
	// (the value is kept as the key reads it, and read where the path after the node is made: AfterPath, AfterPlacement)
	Keys.define("/tikz/append after command", function (c, v) {
		c.env.after = c.env.after.concat([v]);
	});
	// (before the others: tikz.code.tex 1352-1358)
	Keys.define("/tikz/prefix after command", function (c, v) {
		c.env.after = [v, ...c.env.after];
	});

	// -- arrows, to and edge
	// (the keys arrows and >, which read an arrow specification, are in the chapter of the arrows of the evaluation)
	// (the key tips, a choice; no value is true and false is never: pgfcorepathusage.code.tex 48-57)
	Keys.define("/pgf/tips", function (c, v) {
		var t = Read.word(c, v);
		c.env.tipsMode = t === "false" ? "never" : t;
	});
	Keys.define("/tikz/shorten <", function (c, v) {
		c.env.shortenStart = len(c, v);
	});
	Keys.define("/tikz/shorten >", function (c, v) {
		c.env.shortenEnd = len(c, v);
	});
	Keys.define("/tikz/relative", function (c, v) {
		c.env.relative = Read.bool(c, v);
	});
	Keys.define("/tikz/bend angle", function (c, v) {
		c.env.bendAngle = Degrees.of(readAngle(c, v));
	});
	// (to path and the keys of the curve, which set it, are in the chapter of to and edge of the evaluation)
	Keys.define("/tikz/edge node", function (c, v) {
		c.env.toLabels = c.env.toLabels.concat([{labels: v}]);
	});

	// -- nodes
	Keys.define("/tikz/shape", function (c, v) {
		c.env.shape = Read.name(c, v);
	});
	Keys.define("/tikz/anchor", function (c, v) {
		// (the value is a name of an anchor, or an angle: \def\tikz@anchor{#1}, tikz.code.tex 1004)
		c.env.anchor = v;
		c.env.autoOn = false;
	});
	// (the keys that the shapes read are defined with their state: eval/ShapeKeys.ts)
	// (align/<a>/.style = {text ragged and the others, node halign header=the header}: tikz.code.tex 1174-1187; the
	// side of the paragraph and that of the lines; justify is text justified with the lines at the left, and none text
	// justified without a header, whose lines are at the left too; TikZJax justifies no paragraph)
	Keys.define("/tikz/align", function (c, v) {
		var a = Read.name(c, v).replace(/^flush /, "");
		var side = a === "justify" || a === "none" ? "left" : a;
		c.env.align = side;
		c.env.lineAlign = a === "none" ? undefined : side;
	});
	// (the template of \halign of TikZ: its value is kept as its text, and it does nothing; align sets the side of the
	// lines: section 38, issue-node-halign-header)
	Keys.define("/tikz/node halign header", function () {
		return;
	});
	// (whether a node takes the nonlinear transformation: there is none in TikZJax, so the key reads its value and does
	// nothing, as in TikZ without one: \tikz@nlt, tikz.code.tex 1047-1051)
	Keys.define("/tikz/transform shape nonlinear", function (c, v) {
		Read.bool(c, v);
	});
	// (whether TikZ reads the texts of the nodes again with \scantokens, tikz.code.tex 873, 903, 2775, 4400, 4742, and
	// switches off the shorthands of babel in a picture, 1700-1704, 1731-1735: the texts of MathJax and the code that
	// TikZJax reads have no active characters, so the keys read their values and do nothing)
	(["handle active characters in code", "handle active characters in nodes"] as const).forEach(function (n) {
		Keys.define(`/tikz/${n}`, function (c, v) {
			Read.bool(c, v);
		});
	});
	Keys.define("/tikz/text centered", function (c) {
		c.env.align = "center";
	});
	Keys.define("/tikz/text badly centered", function (c) {
		c.env.align = "center";
	});
	Keys.define("/tikz/text badly ragged", function (c) {
		c.env.align = "left";
	});
	Keys.define("/tikz/text ragged", function (c) {
		c.env.align = "left";
	});
	Keys.define("/tikz/text badly ragged left", function (c) {
		c.env.align = "right";
	});
	Keys.define("/tikz/text ragged left", function (c) {
		c.env.align = "right";
	});
	// (\def\tikz@textfont{#1}, \def\tikz@node@textfont{#1}, tikz.code.tex 1129-1130: the Tokens of the value, read where
	// the text is typeset)
	Keys.define("/tikz/font", function (c, v) {
		c.env.textFont = v;
	});
	Keys.define("/tikz/node font", function (c, v) {
		c.env.nodeFont = {code: v};
	});
	// (the prefix and the suffix of the names, tikz.code.tex 952-956)
	// (.initial: the ASTs of the values, read where a name is made, PpName)
	Keys.define("/tikz/name prefix", function (c, v) {
		c.env.namePrefix = v;
	});
	Keys.define("/tikz/name suffix", function (c, v) {
		c.env.nameSuffix = v;
	});
	Keys.define("/tikz/execute at begin node", function (c, v) {
		c.env.beginNode = c.env.beginNode.concat([v]);
	});
	Keys.define("/tikz/execute at end node", function (c, v) {
		c.env.endNode = c.env.endNode.concat([v]);
	});
	Keys.define("/tikz/node distance", function (c, v) {
		c.env.nodeDistance = v;
	});
	Keys.define("/tikz/on grid", function (c, v) {
		c.env.onGrid = Read.bool(c, v);
	});
	Keys.define("/tikz/pos", function (c, v) {
		c.env.pos = v;
	});
	Keys.define("/tikz/sloped", function (c, v) {
		c.env.sloped = Read.bool(c, v);
	});
	Keys.define("/tikz/allow upside down", function (c, v) {
		c.env.upsideDown = Read.bool(c, v);
	});
	// (auto without a value turns it on with the side as it is; auto=false turns it off and keeps the side)
	Keys.define("/tikz/auto", function (c, v) {
		withReadValue(c, v, function (x) {
			if (isMissing(x)) {
				c.env.autoOn = true;
			} else if (x.text === "false") {
				c.env.autoOn = false;
			} else {
				c.env.autoOn = true;
				c.env.autoDir = x.text;
			}
		});
	});
	Keys.define("/tikz/swap", function (c) {
		c.env.autoDir = c.env.autoDir === "left" ? "right" : "left";
	});
	Keys.define("/tikz/label distance", function (c, v) {
		c.env.labelDistance = v;
	});
	// (label position/.store in, pin position/.store in, tikz.code.tex 761, 661: the place (an anchor name or an angle),
	// whose meaning LabelPlace decides where a label or a pin is placed, as a position given in it)
	// (the AST of the value of <anchor-place-value>, read there: a macro redefined after the key is read with its new value)
	Keys.define("/tikz/label position", function (c, v) {
		c.env.labelPosition = v;
	});
	// (the keys of the pins and absolute: tikz.code.tex 655-664, 763)
	Keys.define("/tikz/pin distance", function (c, v) {
		c.env.pinDistance = v;
	});
	Keys.define("/tikz/pin position", function (c, v) {
		c.env.pinPosition = v;
	});
	// (the key list of the options of the edge of the pin, read there: \tikz@pin@edge@style, tikz.code.tex 663)
	Keys.define("/tikz/pin edge", function (c, v) {
		c.env.pinEdge = v;
	});
	Keys.define("/tikz/absolute", function (c, v) {
		c.env.absolute = Read.bool(c, v);
	});
	// (node contents and pic type, its alias for a pic: the Tokens of the text of the node or of the type of the pic,
	// tikz.code.tex 960-961)
	Keys.define("/tikz/node contents", function (c, v) {
		c.env.nodeContents = v;
	});
	Keys.define("/tikz/pic type", function (c, v) {
		c.env.nodeContents = v;
	});
	// (the meanings of the quotes: tikzlibraryquotes.code.tex 53-61)
	// (a meaning is a definition with two parameters, the text and the options: \def\tikz@node@quotes@as##1##2{#1},
	// tikzlibraryquotes.code.tex 54-56; its body is the text of the value as written, as the body of \def)
	var meaning = function (c: DrawingContext, key: string, v: KeyArg<AST.Tokens>): UserText {
		var m = withReadValue(c, v, (t) => t.writtenText());
		TikzUtil.checkDefinition(key, "#1#2", m);
		return m;
	};
	Keys.define("/tikz/node quotes mean", function (c, v) {
		c.env.nodeQuotes = meaning(c, "/tikz/node quotes mean", v);
	});
	Keys.define("/tikz/edge quotes mean", function (c, v) {
		c.env.edgeQuotes = meaning(c, "/tikz/edge quotes mean", v);
	});
	Keys.define("/tikz/pic quotes mean", function (c, v) {
		c.env.picQuotes = meaning(c, "/tikz/pic quotes mean", v);
	});
	Keys.define("/tikz/quotes mean pin", function (c) {
		c.env.nodeQuotes = QuoteMeanings.pin;
	});
	Keys.define("/tikz/quotes mean label", function (c) {
		c.env.nodeQuotes = QuoteMeanings.label;
	});
	// (in the options of a quote, the directions and centered are the positions of the label and of the pin:
	// tikzlibraryquotes.code.tex 65-86)
	Keys.define("/tikz/direction shorthands", function (c) {
		Keys.defineByTable(c, "/tikz/direction shorthands");
	});

	// -- matrices
	// (& and \& always end a cell, by the grammar: the value, the name of a macro itself (never expanded nor looked up)
	// or empty, does nothing when it is \& or empty, and another name is not right; section 38,
	// issue-ampersand-replacement)
	Keys.define("/tikz/ampersand replacement", function (c, v) {
		var name = withReadValue(c, v, (x) => x.text);
		if (name !== "\\&" && name !== "") {
			throw notRight("/tikz/ampersand replacement", name);
		}
	});
	// (\tikzset{every node/.append style={#1}} and every cell: tikz.code.tex 975, 1467; the value of the user, given as
	// the value of an item to the handler .append style)
	Keys.define("/tikz/nodes", function (c, v) {
		withReadValue(c, v, function (x) {
			handlerOfCode(handlers["append style"])(c, "/tikz/every node", itemValue(keyText(x.span)));
		});
	});
	Keys.define("/tikz/cells", function (c, v) {
		withReadValue(c, v, function (x) {
			handlerOfCode(handlers["append style"])(c, "/tikz/every cell", itemValue(keyText(x.span)));
		});
	});

	// -- tagging (reserved by PGF for a support of the tagging of PDF, and doing nothing: tikz.code.tex 5538,
	// pgfcore.code.tex 46)
	(["/tikz/", "/pgf/"] as const).forEach(function (p) {
		(["actualtext", "alt", "artifact"] as const).forEach(function (n) {
			Keys.define(`${p}${n}`, function () {});
		});
	});
})();
