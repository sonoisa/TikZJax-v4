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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypatterns.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytopaths.code.tex
 *    tex/generic/pgf/basiclayer/pgfcoretransformations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarysnakes.code.tex
 *    tex/generic/pgf/modules/pgfmoduledecorations.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.text.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the order of the resolution of a key (pgfkeys), the
 *    argument of a key without a value (\pgfkeysnovalue), the handlers, the unknown keys of /tikz/ and
 *    /pgf/decoration/, the keys pattern and pattern color, the rotations of the unit vectors (rotate around x, y
 *    and z), shift only, the styles of the to paths, the styles of the segments and the triangles of the snakes, and
 *    the styles of the characters of text effects along path, written over the key lists read by TikzParser.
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
	recursionError,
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
import type {CodeText, Constant, ExpansionText} from "../../util/tikz/TikzUtil.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point} from "../../util/tikz/Geometry.js";
import {Colors} from "../../util/tikz/Colors.js";
import {Code, QuoteMeanings, fieldOf} from "./Env.js";
import type {EnvField, KeyArg, KeyFamily} from "./Env.js";
import {
	Made,
	defineKeyValueText,
	defineMathArgument,
	expandTokens,
	inUse,
	madeText,
	pgfmathText,
	pgfmathValue,
	readKeyValue,
	readingScope,
	captureKeyOperand,
	readRequired,
	userMeaning
} from "./Macros.js";
import {Read, readAngle, withReadValue} from "./Read.js";
import {Transforms} from "./Transforms.js";
import {Modes} from "./Modes.js";
import {KeyTable, codeArgument, itemValue, keyPart, keyText} from "./Repositories.js";
import {shapeKeyDrawsWithoutValue} from "../../util/tikz/ShapeKeyDeclarations.js";
import type {
	CodePart,
	ComputedTextExtent,
	KeyArgs,
	KeyCode,
	KeyRecord,
	KeyText,
	TextExtentSetting,
	TextSizeValue,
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
	"join",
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

// the depth of the codes of keys nested in one another, beyond which they are a recursion without end (Nested: below
// the depth where the stack of JavaScript overflows in the browsers; section 39, policy-macro-recursion)
const MAX_CODE_DEPTH = 100;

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

/** The code of one part with one argument. */
function codeOf(part: CodePart): KeyCode {
	return {parts: [part], args: countArgs(1)};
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

/**
 * SetCode(P, code): the code of P is code, which replaces the code before it; each part of TeX code (a style, a code
 * of the user) is a definition of TeX with the parameters of its arguments, checked as one (\pgfkeysdef,
 * \pgfkeysdefargs: pgfkeys.code.tex 680-710).
 */
/** @spec SetCode */
function setCode(context: DrawingContext, P: string, code: KeyCode): void {
	/** @branch SetCode[run] */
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
 * AddCode(P, part): the part put after the code of P, with the arguments of the code (.append code and .append style
 * reuse P/.@args, pgfkeys.code.tex 815-853, 869); each part runs as its own statements (RunKey).
 */
/** @spec AddCode */
function addCode(context: DrawingContext, P: string, part: CodePart): void {
	/** @branch AddCode[run] */
	var code = recordOf(context, P).code;
	setCode(context, P, {
		parts: Keys.currentCode(context, P).concat([part]),
		args: code !== undefined ? code.args : countArgs(1)
	});
}

/** The value record shared by key consumers and the expansion of \\pgfkeysvalueof. */
/** @spec StoredKeyValue */
function storedKeyValue(context: DrawingContext, P: string): KeyText | Made {
	/** @branch StoredKeyValue[run] */
	return new NameTable("key", {get: (name) => context.env.K.get(name)?.value}).get(P);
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
 * user cannot change (the unknown keys and the errors), and a handler that TikZJax does not have, are names not
 * usable in TikZJax (Unusable, section 20).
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
 * 441-448): its value is stored; used without a value, it does nothing (TikZ runs the value as TeX code; section 38,
 * issue-valued-key-without-value).
 */
/** @spec ValueKey */
function valueKey(context: DrawingContext, P: string, V: UserKeyValue): void {
	/** @branch ValueKey[run] */
	if (isMissing(V)) {
		/** @branch ValueKey[if c.value = Missing] */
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

/**
 * The styles that a built-in key defines (style) or extends (append style) when it is used, by the key: the directions
 * of the options of a quote (direction shorthands, which sets the codes of the directions to \pgfkeysalso of the
 * positions of the label and of the pin: tikzlibraryquotes.code.tex 65-87), the edges from the parent of grow cyclic
 * (edge from parent/.append style={reset cm}: tikzlibrarytrees.code.tex 63-66), and the children and the levels of
 * mindmap (tikzlibrarymindmap.code.tex 274-285). Keys.defineByTable makes them.
 */
const KEY_DEFINITIONS = {
	"/tikz/direction shorthands": [
		// (TikZ writes the angles of the directions, which TikZJax writes as the words of the same angles, so that they
		// are the same in any trig format: the words of the label positions, tikz.code.tex 907-914)
		["style", "/tikz/centered", "label position=center, pin position=center"],
		["style", "/tikz/above", "label position=above, pin position=above"],
		["style", "/tikz/below", "label position=below, pin position=below"],
		["style", "/tikz/left", "label position=left, pin position=left"],
		["style", "/tikz/right", "label position=right, pin position=right"],
		["style", "/tikz/above left", "label position=above left, pin position=above left"],
		["style", "/tikz/above right", "label position=above right, pin position=above right"],
		["style", "/tikz/below left", "label position=below left, pin position=below left"],
		["style", "/tikz/below right", "label position=below right, pin position=below right"]
	],
	"/tikz/grow cyclic": [["append style", "/tikz/edge from parent", "reset cm"]],
	// (the styles that mindmap extends: tikzlibrarymindmap.code.tex 274-285; its keys are a code: Mindmap.ts)
	"/tikz/mindmap": [
		["append style", "/tikz/every child", "bar setting"],
		["append style", "/tikz/level 1", "level 1 concept"],
		["append style", "/tikz/level 2", "level 2 concept"],
		["append style", "/tikz/level 3", "level 3 concept"],
		["append style", "/tikz/level 4", "level 4 concept"]
	]
} as const satisfies Record<string, readonly (readonly ["style" | "append style", string, string])[]>;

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
 * CodeValue(V): the value V of a key where a code that the user gave reads it as TeX code (a style or a code of the
 * user, a handler, the code of .store in): omitted, the argument of the code (CodeArgument), or the text of a value that
 * TikZJax computed (Made). A built-in key receives the computed value; a code of the user that
 * replaced the code of such a key takes the text of the value (MadeText), as TikZ applies these keys with .expanded,
 * the \edef of a macro of TikZ whose value is the computed value (/pgf/minimum size/.expanded=\tikz@lib@circle@size,
 * tikzlibrarythrough.code.tex 34; start radius/.expanded=\the\pgf@xa, tikzlibrarymindmap.code.tex 118; pgfkeys.code.tex
 * 1039), which gives that text. CodeValue expands no macro: it makes the text of the computed value (MadeText), as a
 * maker of a text. It is not exported: the application of a key (TryKey, RunKey, the codes of the handlers) is the one
 * place where the text of a computed value becomes a text that a code of the user reads.
 */
/** @spec CodeValue */
function codeValue(V: UserKeyValue): KeyText | NoValue {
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
export function runUserStatements(context: DrawingContext, code: AST.SourceSpan): void {
	/** @branch RunUserStatements[run] */
	context.statements(Code.stmts(code));
}

/**
 * AssignMacro(\m, V): the value V of a key of .store in made the definition of the macro \m without arguments
 * (\def\m{#1}: pgfkeys.code.tex 895); a value omitted is the empty macro.
 */
/** @spec AssignMacro */
function assignMacro(context: DrawingContext, m: string, V: KeyText | NoValue): void {
	/** @branch AssignMacro[run] */
	var b = isMissing(V)
		? /** @branch AssignMacro[if V = Missing] */ UserText.constant("")
		: /** @branch AssignMacro[else of if V = Missing] */ V.text;
	TikzUtil.checkDefinition(m, "", b);
	context.env.setMeaning(m, userMeaning("", handlerCode(V), undefined));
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

// the handlers, by their names (the last part of a key name after "/."; section 22 of the specification, Handler)
/** CodeDefiners: the handlers that define the code of P (pgfkeys.code.tex 804-811, 857-861). */
function codeDefiners(): Record<string, HandlerCode> {
	var defs: Record<string, HandlerCode> = {};
	defs["code"] = function (context, P, V) {
		setCode(context, P, codeOf(writtenPart("code", handlerCode(V))));
	};
	defs["code 2 args"] = function (context, P, V) {
		setCode(context, P, {parts: [writtenPart("code", handlerCode(V))], args: TWO_ARGS});
	};
	defs["code n args"] = function (context, P, V) {
		withArguments(P + "/.code n args", TWO_COUNT, V, function (a) {
			setCode(context, P, {
				parts: [writtenPart("code", a[1])],
				args: countArgs(argumentCount(context, P + "/.code n args", a[0].text))
			});
		});
	};
	defs["code args"] = function (context, P, V) {
		withArguments(P + "/.code args", TWO_COUNT, V, function (a) {
			setCode(context, P, {parts: [writtenPart("code", a[1])], args: patternArgs(a[0].text)});
		});
	};
	defs["style"] = function (context, P, V) {
		setCode(context, P, codeOf(writtenPart("style", handlerCode(V))));
	};
	defs["style args"] = function (context, P, V) {
		withArguments(P + "/.style args", TWO_ARGS, V, function (a) {
			setCode(context, P, {
				parts: [writtenPart("style", a[1])],
				args: patternArgs(a[0].text)
			});
		});
	};
	return defs;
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
	"append style": function (context, P, V) {
		addCode(context, P, writtenPart("style", handlerCode(V)));
	},
	"append code": function (context, P, V) {
		addCode(context, P, writtenPart("code", handlerCode(V)));
	},
	"style 2 args": function (context, P, V) {
		setCode(context, P, {parts: [writtenPart("style", handlerCode(V))], args: TWO_ARGS});
	},
	"style n args": function (context, P, V) {
		withArguments(P + "/.style n args", TWO_ARGS, V, function (a) {
			setCode(context, P, {
				parts: [writtenPart("style", a[1])],
				args: countArgs(argumentCount(context, P + "/.style n args", a[0].text))
			});
		});
	},
	"default": function (context, P, V) {
		// (P/.default without a value makes the default \pgfkeysnovalue, which is none: pgfkeys.code.tex 884)
		putRecord(context, P, {default: V});
	},
	"initial": function (context, P, V) {
		storeKeyValue(context, P, handlerCode(V));
	},
	"store in": function (context, P, V) {
		// (the code \def\m{#1}, pgfkeys.code.tex 895: the macro is one control sequence, <macro-name>)
		var m = Code.tryRead(TikzParser.csName, handlerCode(V).span);
		if (m === undefined) {
			throw notRight(P + "/.store in", handlerText(V));
		}
		var macro = m;
		setCode(
			context,
			P,
			codeOf(
				Keys.native("store in", function (c) {
					assignMacro(c, macro, codeValue(Keys.currentValue(c)));
				})
			)
		);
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
		// \pgfmathparse{#1} then \pgfkeysalso{P={\pgfmathresult}}: pgfkeys.code.tex 1041, 1051)
		var span = handlerCode(V).span;
		var r = Read.pgfEval(context, readKeyValue(P + "/.evaluated", TikzParser.xFull, span));
		Keys.applyKey(context, P, itemValue(keyText(span.withText(pgfmathText(r, "")))));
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
	if (isMissing(v) && Keys.required(P)) {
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
 * HandleUnknownKey(P): the use of an unknown key P (\pgfkeys@unknown, pgfkeys.code.tex 526-535): that of the
 * procedure of TikZJax for the unknown keys of its path (the table of the paths of section 22, which DefineUnknown
 * fills; the path is the part of P before its last "/" outside braces), else undefined (the key is not in the table
 * of the keys, KeyUses). The user cannot change them (the keys .unknown are not usable in TikZJax: TryKey). Each
 * procedure is a code (TikZ's .unknown/.code), and gets the value as the argument of its code (CodeArgument), as a
 * built-in key does (Builtin).
 */
/** @spec HandleUnknownKey */
function handleUnknownKey(context: DrawingContext, P: string): KeyUse<UserKeyValue> | undefined {
	/** @branch HandleUnknownKey[run] */
	var i = TikzUtil.lastOutsideBraces(P, "/");
	var path = P.substring(0, i),
		n = P.substring(i + 1);
	var f = TikzUtil.lookup(unknownKeys, path);
	if (f !== undefined) {
		/** @branch HandleUnknownKey[if f ≠ ⊥] */
		const use = f(context, n);
		return use && ((value) => receiveKeyValue(codeArgument(value), use));
	}
	return undefined;
}

/**
 * RunKey(P, V, code): the parts of the code of the key P, in order, used with the value V (TeX code or NOVALUE), as
 * a code nested in the codes that run (Nested): a procedure of TikZJax, a style (its keys, StyleKeys, under the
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
	Keys.nested(context, function () {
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
					runUserStatements(context, substituteCode(part.written, args()).span);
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

export const Keys = {
	// the effects of the built-in keys, by their full names
	table: publicEffects,

	define: defineKey,
	defineOperand: defineOperandKey,
	readStoredKey,

	/**
	 * The built-in key from forwarded to the built-in key to after its own effect, with the same value, as pgfkeys'
	 * .forward to adds the use of the other key to the code of a key (pgfkeys.code.tex 951-953). Both are defined first.
	 */
	forwardTo: function (from: KeyName, to: KeyName): void {
		const own = effects[from],
			other = effects[to];
		if (own === undefined || other === undefined)
			throw illegalState("a key forwards to another before both are defined");
		effects[from] = {
			use: function (context, P, V) {
				own.use(context, P, V);
				other.use(context, P, V);
			}
		};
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

	/** UnderPath(base, f): f with the default path base, which is restored after it (\pgfqkeys{base}{…}). */
	/** @spec UnderPath */
	underPath: function (context: DrawingContext, base: string, f: () => void): void {
		/** @branch UnderPath[run] */
		context.env.bind({path: base}, f);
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
			var item = o.get;
			switch (item.kind) {
				case "quote":
					/** @branch ApplyKeyList[case item: q: <quote-item>] */
					Keys.quote(context, item);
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
	keyValueText: function (context: DrawingContext, a: UserText): ExpansionText {
		// (a key whose name names itself is a recursion without end: the error of MathJax, as TeX stops, TeX capacity
		// exceeded)
		/** @branch KeyValueText[run] */
		var k = inUse(context, "key name", a, function () {
			return Keys.keyName(context, lexTeX(a).span());
		});
		return madeText(storedKeyValue(context, k));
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
	 * .default without a value), else that of the built-in key in TikZ, in the key table (\tikzoption{k}[d],
	 * k/.default=d: tikz.code.tex 80-85); Missing (NOVALUE) for none.
	 */
	/** @spec DefaultOf */
	defaultOf: function (context: DrawingContext, P: string): UserKeyValue {
		/** @branch DefaultOf[run] */
		var d = recordOf(context, P).default;
		if (d !== undefined) {
			/** @branch DefaultOf[if Λ.K(P).default ≠ ⊥] */
			return d;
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

	/** Required(P): whether P is a key of a row =! R of the key table of section 13, which requires a value. */
	/** @spec Required */
	required: function (P: string): boolean {
		/** @branch Required[run] */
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

	/** The value of the key in use, NOVALUE for none. */
	currentValue: function (context: DrawingContext): UserKeyValue {
		return Keys.current(context).value;
	},

	/**
	 * The value of the key in use where a code of TikZJax reads it as TeX code (pics/angle), as the argument of the code
	 * (CodeArgument), empty for none: a range of the input. TikZJax gives a computed value only to the built-in keys and
	 * to the codes that the user gave in their place (CodeValue), never to such a code.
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
				return o.isSome() ? o.get.omittedParameter(missing) : undefined;
			});
		return new AST.KeyList(
			List.fromArray(
				l.items.toArray().map(function (o, i) {
					var name = omitted[i];
					return name !== undefined
						? new Option.Some<AST.KeyItemType>(
								new AST.KeyItem(name.withText(TikzUtil.macroBody(AST.writtenTextOf({span: name}), texts)), Option.empty)
							)
						: o;
				})
			)
		);
	},

	/**
	 * Nested(e): e, as a code nested in the codes that run (the code of a key, a macro statement); the codes nested
	 * are counted, not their names: a key may use itself with other values, as a choice does, and a macro statement
	 * may come again after its value (section 39, policy-macro-recursion).
	 */
	/** @spec Nested */
	nested: function (context: DrawingContext, e: () => void): void {
		/** @branch Nested[run] */
		var depth = context.env.codeDepth;
		if (depth >= MAX_CODE_DEPTH) {
			/** @branch Nested[if Λ.codeDepth ≥ 100] */
			throw recursionError();
		}
		context.env.bind({codeDepth: depth + 1}, e);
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

	/** P/.code of the procedure f of TikZJax (Native), which replaces the code of P. */
	setNativeCode: function (context: DrawingContext, P: string, f: (context: DrawingContext) => void): void {
		setCode(context, P, codeOf(Keys.native(P, f)));
	},

	/**
	 * Native(name, f): the procedure f of TikZJax as a part of a code or an item of a key list (AST.Native); it has no
	 * name that the input can use.
	 */
	native: function (name: string, f: (context: DrawingContext) => void): AST.Native {
		return new AST.Native(name, f as (context: object) => void);
	},

	/**
	 * The key list of one item that applies the value keys, read where the item is used (ApplyKeyList): a value kept as
	 * it was given, or one that ReadOperand read, used in the scope of its own macros.
	 */
	kept: function (name: string, keys: Readable<AST.KeyList>): AST.KeyList {
		var item = Keys.native(name, function (c) {
			withReadValue(c, keys, (l) => Keys.applyKeyList(c, l));
		});
		return new AST.KeyList(List.fromArray<Option<AST.KeyItemType>>([new Option.Some(item)]));
	},

	/**
	 * The parts of the code of the key P that .append code adds to: its code; for a built-in key with a code (a key of
	 * the key table that does not keep the text of its value: its code is a procedure of TikZJax), its effect with the
	 * value of the key in use; for a key without a code (one with a value only, and a built-in key that keeps the text
	 * of its value, which PGF declares with .initial), the store of the argument of the code (\pgfkeyssetvalue{P}{##1}
	 * of the code \pgfkeys@temp##1\pgfeov, pgfkeys.code.tex 840-848, a procedure of TikZJax: \pgfkeyssetvalue is not
	 * usable in TikZJax), which a key used without a value does not change (ValueKey, section 22).
	 */
	/** @spec CurrentCode */
	currentCode: function (context: DrawingContext, P: string): CodePart[] {
		/** @branch CurrentCode[run] */
		var r = context.env.K.get(P);
		if (r !== undefined && r.code !== undefined) {
			/** @branch CurrentCode[if Λ.K(P) にコード c がある] */
			return r.code.parts;
		}
		var spec = TikzUtil.lookup(TikzParser.keyValues(), P);
		if (spec !== undefined && !KeyTable.isBuiltinValue(P)) {
			/** @branch CurrentCode[if P がコードを持つ組み込みのキー] */
			return [
				Keys.native(P, function (c) {
					builtin(c, P, spec!, Keys.currentValue(c));
				})
			];
		}
		// (the code \pgfkeyssetvalue{P}{##1} stores the argument of the code: pgfkeys.code.tex 842)
		return [
			Keys.native(P, function (c) {
				valueKey(c, P, codeArgument(Keys.currentValue(c)));
			})
		];
	},

	/**
	 * Quote(q): the item of the quotes library ("text" options): the keys of the meaning of the quotes of the place (a
	 * node, a to or an edge, a pic), with #1 its text and #2 its options, the swap and the keys after the text, used as
	 * keys (\tikz@quotes@as{text}{',options} and \pgfkeysalso, tikzlibraryquotes.code.tex 14-36): the meaning that
	 * TikZ gives and the one that the user writes take that one path, so the key of the meaning (label, pin, edge
	 * node, pic text) runs with what the user added to it; the keys are relative to Λ.path, as \pgfkeysalso.
	 */
	/** @spec Quote */
	quote: function (context: DrawingContext, q: AST.Quote): void {
		/** @branch Quote[run] */
		var env = context.env;
		// (the options after the text as <quote-rest> reads them: options that start with a group are its content, and
		// what follows the group is dropped, \tikz@quote@@parser@group#1#2#3\pgf@stop, tikzlibraryquotes.code.tex 14-24)
		var R = q.rest.getOrElse(UserText.constant(""));
		// (the options as written w: the swap ' and the keys after the text, \tikz@quote@@parser@apo@normal, 31-34)
		var w = q.swap.isSome()
			? /** @branch Quote[if q.swap ≠ ⊥] */ TikzUtil.macroBody("',#1", [R])
			: /** @branch Quote[else of if q.swap ≠ ⊥] */ R;
		// (the meaning of the quotes now: section 38, issue-quotes-mean-in-options)
		var m: UserText;
		switch (env.optContext) {
			case "node":
				/** @branch Quote[case Λ.optContext: node] */
				m = env.nodeQuotes;
				break;
			case "to":
			case "edge":
				/** @branch Quote[case Λ.optContext: to | edge] */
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
		// (as the codes of the other keys, stopped by the depth of the nesting: Nested)
		Keys.nested(context, function () {
			Keys.applyKeyList(
				context,
				// (the keys made from the quote, its text kept as their source: SourceSpan.withText)
				Code.read(Code.keylistRule, q.text.span.withText(TikzUtil.macroBody(m, [q.text.writtenText(), w])))
			);
		});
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
		env.addOption(function () {
			var c = Read.color(context, v);
			context.env.setGraphic({cur: c, stroke: c, fillc: c});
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
		// the RDF engine (tikzlibraryrdf.code.tex 32, 94-102)
		"/tikz/rdf engine/every statement": "",
		"/tikz/rdf engine/statements/has type": "predicate=rdf:type,object={#1}",
		"/tikz/rdf engine/statements/is a bag": "has type=rdf:Bag, is a container",
		"/tikz/rdf engine/statements/is a sequence": "has type=rdf:Seq, is a container",
		"/tikz/rdf engine/statements/is an alternative": "has type=rdf:Alt, is a container",
		// the style of the subgraph nodes (tikzlibrarygraphdrawing.code.tex 251-252)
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
		// mindmap (mindmap and level 1 concept to level 4 concept, whose angles are TikZJax's, are codes: Mindmap.ts)
		"root concept": "concept, minimum size=4cm, text width=3.5cm, font=\\large",
		"annotation":
			"shape=rectangle, minimum size=0pt, text width=3.5cm, outer sep=1.5mm, inner sep=1mm, text badly ragged, rounded corners, font=\\tiny, every annotation",
		"bar setting": "edge from parent path={(\\tikzparentnode) to[circle connection bar] (\\tikzchildnode)}",
		"every concept": "",
		"every mindmap": "",
		"every annotation": "",
		"every circle connection bar": "",
		// calendar
		"every day": "anchor=base east",
		// the shorthand of swap (tikz.code.tex 1110), round and sharp of the tips (pgflibraryarrows.meta.code.tex 77-78),
		// and circular drop shadow (tikzlibraryshadows.code.tex 61-71)
		"'": "swap",
		"/pgf/arrow keys/round": "line cap=round, line join=round",
		"/pgf/arrow keys/sharp": "line cap=butt, line join=miter",
		// (left, right and open of the tips: pgfcorearrows.code.tex 507-508, 521)
		"/pgf/arrow keys/left": "harpoon",
		"/pgf/arrow keys/right": "harpoon, swap",
		"/pgf/arrow keys/open": "fill=none",
		// (the shadows: tikzlibraryshadows.code.tex 22-30, 61-71)
		"general shadow":
			"preaction={#1, transform canvas={scale around={\\pgfkeysvalueof{/tikz/shadow scale}}:(current path bounding box.center), shift={({\\pgfkeysvalueof{/tikz/shadow xshift}},{\\pgfkeysvalueof{/tikz/shadow yshift}})}}}",
		"circular drop shadow":
			"general shadow={shadow scale=1.1, shadow xshift=.3ex, shadow yshift=-.3ex, fill=black!50, path fading={circle with fuzzy edge 15 percent}, every shadow, #1}",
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
		"/tikz/graphs/edge label'": "/tikz/graphs/edge node={node[auto, swap]{#1}}"
	} as const satisfies Record<string, string>,

	// the defaults of the built-in styles and codes that have one in TikZ (k/.default: tikzlibraryangles.code.tex 27)
	embeddedDefaults: {"/tikz/pics/angle": "A--B--C"} as const satisfies Record<string, string>,

	/**
	 * The definitions of the built-in key K (KEY_DEFINITIONS), made when K is used (or when its scope starts, for an
	 * entry named by a scope): the styles and the codes are defined
	 * by the definitions of the user and by the tables of the built-in keys only, so that no procedure defines a style
	 * of its own that takes the text of a value that it computed as #1 (test/tikz-design.mjs checks that SetCode and
	 * AddCode are not exported).
	 */
	defineByTable: function (context: DrawingContext, K: keyof typeof KEY_DEFINITIONS): void {
		KEY_DEFINITIONS[K].forEach(function (d) {
			if (d[0] === "style") {
				setCode(context, d[1], codeOf(writtenPart("style", new AST.Text<UserText>(constantSpan(d[2])))));
			} else {
				addCode(context, d[1], writtenPart("style", new AST.Text<UserText>(constantSpan(d[2]))));
			}
		});
	},

	// the codes of the built-in keys that are codes in pgfkeys, not effects of the key table: TeX code
	// (/utils/exec/.code={#1}: pgfkeys.code.tex 1103), or a procedure of TikZJax that a library adds (pics/angle)
	// (/tikz/data visualization/tick typesetter/.code=\pgfmathprintnumber{#1}: tikzlibrarydatavisualization.code.tex
	// 1164, whose code TickText reads as the text of a tick: CodeText)
	embeddedCodes: {
		"/utils/exec": writtenPart("code", new AST.Text<UserText>(constantSpan("#1"))),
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
				code: codeOf(writtenPart("style", new AST.Text<UserText>(constantSpan(style)))),
				value: undefined,
				default: defaultOf(full)
			};
		}
		for (const [P, code] of Object.entries(Keys.embeddedCodes)) {
			map[P] = {code: codeOf(code), value: undefined, default: defaultOf(P)};
		}
		// (the initial texts of the built-in keys that keep the texts of their values)
		for (const [key, value] of Object.entries(KeyTable.builtinValueKeys)) {
			map[key] = {code: undefined, value: keyText(constantSpan(value)), default: undefined};
		}
		return map;
	}
};

// (the meaning of \pgfkeysvalueof reads the keys: section 20, the table of the built-in meanings)
defineKeyValueText(Keys.keyValueText);
// (the meaning of \pgfmathprintnumber reads its argument as \pgfmathparse does: <math-arg>, with its macros a written
// value read where it is used, section 20, the table of the built-in meanings)
defineMathArgument(function (context, a) {
	return withReadValue(context, Code.read(TikzParser.mathArg, lexTeX(a).span()), (e) => e.value(context)).v;
});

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
	// (a color makes the key one of the options of the path, \pgfsetstrokecolor and \pgfsetfillcolor: it is read and made
	// a color when they are used)
	var useKey = function (mode: string, name: EnvField<"stroke" | "fillc">): KeyEffectOf<"/tikz/draw" | "/tikz/fill"> {
		var colorField = fieldOf(name);
		return function (c, v) {
			Modes.modeOfValue(c, mode, v, function () {
				c.env.pathOptions = true;
				c.env.addOption(function () {
					var color = Read.paint(c, v);
					if (color !== undefined) c.env.setGraphic({[colorField]: color});
				});
			});
		};
	};
	Keys.define("/tikz/draw", useKey("draw", "stroke"));
	Keys.define("/tikz/fill", useKey("fill", "fillc"));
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
	// (cap and join are keys of the same codes as line cap and line join, tikz.code.tex 105-108)
	(["line cap", "cap"] as const).forEach(function (n) {
		Keys.define(`/tikz/${n}`, function (c, v) {
			c.env.addOption(function () {
				c.env.setGraphic({cap: Read.name(c, v)});
			});
		});
	});
	(["line join", "join"] as const).forEach(function (n) {
		Keys.define(`/tikz/${n}`, function (c, v) {
			c.env.addOption(function () {
				c.env.setGraphic({join: Read.name(c, v)});
			});
		});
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
		c.env.picture = v;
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
		c.env.toLabels = c.env.toLabels.concat([{labels: v, scope: readingScope(c)}]);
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
		c.env.nodeFont = v;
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
