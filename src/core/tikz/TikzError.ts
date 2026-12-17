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

import TexError from "@mathjax/src/js/input/tex/TexError.js";
import {trimmed} from "../../fp/Parsers.js";
import type {FailurePlace, SourceSpan} from "../../fp/Parsers.js";

/**
 * The kinds of the errors: a syntax error of the input, an error of the input found while evaluating, a state that
 * the code does not expect (a bug), and the two stops of an evaluation without end, by its depth and by the total size of
 * its expansions (section 39, policy-macro-recursion).
 */
export type TikzErrorId =
	| "SyntaxError"
	| "ExecutionError"
	| "IllegalStateError"
	| "TikzEvaluationDepthExceeded"
	| "TikzExpansionSizeExceeded"
	| "UndefinedControlSequence";

/**
 * The names of the table "TikZJax で使えない名前" of section 20 of the specification: control sequences, handlers (with
 * the forms of .estyle that pgfkeys does not have) and paths of keys (a path is unusable with the paths under it:
 * Unusable).
 */
const UNUSABLE_NAMES: ReadonlySet<string> = new Set([
	// the TeX programming
	"\\expandafter",
	"\\csname",
	"\\endcsname",
	"\\loop",
	"\\repeat",
	"\\newcount",
	"\\newdimen",
	"\\advance",
	"\\multiply",
	"\\divide",
	"\\newif",
	"\\iftrue",
	"\\iffalse",
	"\\gdef",
	"\\xdef",
	"\\global",
	"\\bgroup",
	"\\egroup",
	"\\endpgfextra",
	// the commands of pgfkeys
	"\\pgfqkeys",
	"\\pgfqkeysalso",
	"\\pgfkeyssetvalue",
	"\\pgfkeyssetevalue",
	"\\pgfkeyslet",
	"\\pgfkeysgetvalue",
	"\\pgfkeysdef",
	"\\pgfkeysedef",
	"\\pgfkeysdefargs",
	"\\pgfkeysedefargs",
	"\\pgfkeysdefnargs",
	"\\pgfkeysedefnargs",
	"\\pgfkeysifdefined",
	"\\ifpgfkeyssuccess",
	"\\pgfkeyssuccesstrue",
	"\\pgfkeyssuccessfalse",
	"\\pgfkeyscurrentkey",
	"\\pgfkeyscurrentpath",
	"\\pgfkeyscurrentvalue",
	"\\pgfkeyscurrentkeyRAW",
	"\\pgfkeysnovalue",
	"\\pgfkeysvaluerequired",
	"\\usepgfkeyslibrary",
	"\\pgfkeysfiltered",
	"\\pgfqkeysfiltered",
	"\\pgfkeysalsofiltered",
	"\\pgfkeysalsofilteredfrom",
	"\\pgfkeysalsofrom",
	"\\pgfkeysactivatefamily",
	"\\pgfkeysactivatefamilies",
	"\\pgfkeysactivatefamiliesandfilteroptions",
	"\\pgfqkeysactivatefamiliesandfilteroptions",
	"\\pgfkeysactivatesinglefamilyandfilteroptions",
	"\\pgfqkeysactivatesinglefamilyandfilteroptions",
	"\\pgfkeysdeactivatefamily",
	"\\pgfkeysevalkeyfilterwith",
	"\\pgfkeysgetfamily",
	"\\pgfkeyssetfamily",
	"\\pgfkeysiffamilydefined",
	"\\pgfkeysisfamilyactive",
	"\\pgfkeysinstallkeyfilter",
	"\\pgfkeysinstallkeyfilterhandler",
	"\\pgfkeyssavekeyfilterstateto",
	"\\pgfkeysinterruptkeyfilter",
	"\\endpgfkeysinterruptkeyfilter",
	// the handlers of pgfkeys
	".expand once",
	".expand twice",
	".estyle 2 args",
	".estyle n args",
	".link",
	".is if",
	".is family",
	".retry",
	".lastretry",
	".belongs to family",
	".activate family",
	".deactivate family",
	".install key filter",
	".install key filter handler",
	// the paths of the keys of pgfkeys
	"/errors",
	"/pgf/key filters",
	"/pgf/key filter handlers",
	"/pgfparser",
	"/handler config",
	// the keys of the libraries of TikZ (remember of animate puts a time into a macro of TeX: section 38, issue-animations)
	"/tikz/animate/remember",
	// the keys of the trees whose values are TeX code (growth function: a macro of transformations of the basic layer;
	// edge from parent macro: a macro whose expansion is read as the rest of the path: section 38,
	// issue-tree-macro-keys)
	"/tikz/growth function",
	"/tikz/edge from parent macro",
	// the commands of TikZ
	"\\tikzaliascoordinatesystem",
	"\\tikzdeclarecoordinatesystem",
	"\\tikzgraphpreparecolor",
	// the commands of the basic layer of PGF
	"\\pgfmathsetlength",
	"\\pgfmathaddtolength",
	"\\pgfmathsetcount",
	"\\pgfmathaddtocount",
	"\\pgfmathsetcounter",
	"\\pgfmathaddtocounter",
	"\\pgfmathdeclarefunction",
	"\\pgfmathredeclarefunction",
	"\\pgfmathreturn",
	"\\pgfmathsmuggle",
	"\\pgfmathifisint",
	"\\pgfmathfloatifflags",
	"\\pgfmathfloatifapproxequalrel",
	"\\pgfdeclareplotmark",
	"\\pgfextractx",
	"\\pgfextracty",
	"\\pgfcalendardatetojulian",
	"\\pgfcalendarjuliantoweekday",
	"\\pgfcalendareastersunday",
	"\\pgfmathfloattoregisters",
	"\\pgfmathfloattoregisterstok",
	"\\pgfmathfloatgetflags",
	"\\pgfmathfloatgetmantissa",
	"\\pgfmathfloatgetmantissatok",
	"\\pgfmathfloatgetexponent",
	"\\pgftransformnonlinear",
	"\\pgfdeclareshape",
	"\\nodeparts",
	"\\savedanchor",
	"\\saveddimen",
	"\\savedmacro",
	"\\anchor",
	"\\deferredanchor",
	"\\anchorborder",
	"\\inherit",
	"\\pgfdeclarearrow",
	"\\pgfarrowssave",
	"\\pgfarrowssavethe",
	"\\pgfarrowssettipend",
	"\\pgfdvnamedvisualizerfilter",
	"\\pgfeov",
	// the commands of the PGF layer of the chapters of libraries that pass TeX code or a register (TODO.md, the row
	// todo-pgf-library-commands of the chapters out of scope)
	"\\pgfplothandlermark",
	"\\pgfplothandlermarklisted",
	"\\pgfplotmarksize",
	"\\pgfcalendar",
	"\\ifdate",
	"\\pgfcalendarifdate",
	// the points, the transformations, the codes of decorations and the callbacks of the basic layer of PGF
	"\\pgfpoint",
	"\\pgfpointorigin",
	"\\pgfpointpolar",
	"\\pgfpointxy",
	"\\pgfpointpolarxy",
	"\\pgfpointxyz",
	"\\pgfpointcylindrical",
	"\\pgfpointspherical",
	"\\pgfpointadd",
	"\\pgfpointscale",
	"\\pgfpointdiff",
	"\\pgfpointnormalised",
	"\\pgfpointlineattime",
	"\\pgfpointlineatdistance",
	"\\pgfpointarcaxesattime",
	"\\pgfpointcurveattime",
	"\\pgfpointborderrectangle",
	"\\pgfpointborderellipse",
	"\\pgfpointintersectionoflines",
	"\\pgfpointintersectionofcircles",
	"\\pgfpointintersectionsolution",
	"\\pgfpointanchor",
	"\\pgfpointshapeborder",
	"\\pgfpointtransformed",
	"\\pgfpointtransformednonlinear",
	"\\pgfpointcurvilinearbezierorthogonal",
	"\\pgfpointcurvilinearbezierpolar",
	"\\pgfpointdvdatapoint",
	"\\pgfqpoint",
	"\\pgfqpointxy",
	"\\pgfqpointxyz",
	"\\pgfqpointscale",
	"\\pgftransformshift",
	"\\pgftransformxshift",
	"\\pgftransformyshift",
	"\\pgftransformscale",
	"\\pgftransformxscale",
	"\\pgftransformyscale",
	"\\pgftransformxslant",
	"\\pgftransformyslant",
	"\\pgftransformrotate",
	"\\pgftransformtriangle",
	"\\pgftransformcm",
	"\\pgftransformarrow",
	"\\pgftransformlineattime",
	"\\pgftransformcurveattime",
	"\\pgftransformarcaxesattime",
	"\\pgftransformreset",
	"\\pgftransformresetnontranslations",
	"\\pgftransforminvert",
	"\\pgfgettransform",
	"\\pgfsettransform",
	"\\pgfgettransformentries",
	"\\pgfsettransformentries",
	"\\pgftransformationadjustments",
	"\\pgfhorizontaltransformationadjustment",
	"\\pgfverticaltransformationadjustment",
	"\\pgflowlevelsynccm",
	"\\pgflowlevel",
	"\\pgflowlevelobj",
	"\\pgfsettransformnonlinearflatness",
	"\\pgfapproximatenonlineartransformation",
	"\\pgfapproximatenonlineartranslation",
	"\\pgfsetcurvilinearbeziercurve",
	"\\pgfcurvilineardistancetotime",
	"\\pgfdeclaredecoration",
	"\\pgfdeclaremetadecoration",
	"\\state",
	"\\decoration",
	"\\beforedecoration",
	"\\afterdecoration",
	"\\pgfdecoratedpathlength",
	"\\pgfdecoratedinputsegmentlength",
	"\\pgfdecoratedangle",
	"\\pgfdecoratedremainingdistance",
	"\\pgfdecoratedcompleteddistance",
	"\\pgfdecoratedinputsegmentremainingdistance",
	"\\pgfdecoratedinputsegmentcompleteddistance",
	"\\pgfpointdecoratedinputsegmentlast",
	"\\pgfpointdecoratedpathfirst",
	"\\pgfpointdecoratedpathlast",
	"\\pgfpointdecorationpathlast",
	"\\pgfpointdecoratedinputsegmentfirst",
	"\\pgfpointdecoratedinputsegmentsupporta",
	"\\pgfpointdecoratedinputsegmentsupportb",
	"\\pgfpointmetadecoratedpathfirst",
	"\\pgfpointmetadecoratedpathlast",
	"\\pgfmetadecoratedpathlength",
	"\\pgfmetadecoratedcompleteddistance",
	"\\pgfmetadecoratedremainingdistance",
	"\\pgfmetadecoratedinputsegmentcompleteddistance",
	"\\pgfmetadecoratedinputsegmentremainingdistance",
	"\\pgfdecorateexistingpath",
	"\\pgfdecoratedpath",
	"\\pgfdecorationpath",
	"\\pgfdecoratepath",
	"\\pgfdecoratecurrentpath",
	"\\pgfdecoratebeforecode",
	"\\pgfdecorateaftercode",
	"\\pgfsetdecorationsegmenttransformation",
	"\\pgfdeclarepattern",
	"\\pgfmathanglebetweenpoints",
	"\\pgfmathanglebetweenlines",
	"\\pgfdatapoint",
	"\\pgfdeclaredataformat",
	"\\pgfgdsetedgecallback",
	"\\pgfgdsetrequestcallback",
	"\\pgfgdaddspecificationhook",
	"\\pgfqbox",
	"\\pgfqboxsynced",
	// the internal state of PGF
	// (no name has @, which is not a letter of a name: \pgf@x is \pgf and @x, section 16)
	"\\muskip",
	"\\pgfarrowlength",
	"\\pgfshapeminwidth",
	"\\pgfpatharctomaxstepsize",
	"\\pgfmathpostparse",
	"\\ifpgfdecoratepathhascorners",
	"\\pgfdvfilterpassedtrue",
	"\\ifpgfarrowreversed",
	"\\ifpgfcalendarmatches",
	"\\ifpgfmathunitsdeclared",
	"\\ifpgfmathmathunitsdeclared",
	"\\ifpgfmathcomparison",
	"\\ifpgfslopedattime",
	"\\ifpgfallowupsidedownattime",
	"\\ifpgfresetnontranslationattime",
	"\\ifpgfgdgraphdrawingscopeactive",
	// the lengths of LaTeX
	"\\textwidth",
	"\\textheight",
	"\\linewidth",
	// the tools of PGF for programs
	"\\pgfparserparse",
	"\\pgfparserdef",
	"\\pgfparserlet",
	"\\pgfparserdefunknown",
	"\\pgfparserdeffinal",
	"\\pgfparserswitch",
	"\\pgfparserifmark",
	"\\pgfparserreinsert",
	"\\pgfparserstate",
	"\\pgfparsertoken",
	"\\pgfparserletter",
	"\\pgfparserset",
	"\\pgfooclass",
	"\\pgfoonew",
	"\\pgfooobj",
	"\\pgfoothis",
	"\\pgfoosuper",
	"\\pgfooset",
	"\\pgfooeset",
	"\\pgfooget",
	"\\pgfoolet",
	"\\pgfoovalueof",
	"\\pgfooappend",
	"\\pgfooprefix",
	"\\pgfoogc",
	"\\method",
	"\\attribute"
]);

/**
 * Whether the name n that the user wrote (a control sequence, a handler, or a path of keys) is in the table of the
 * names that TikZJax cannot use: a path is in it when the table names it or a path above it.
 */
/** @spec Unusable */
export function unusable(n: string): boolean {
	/** @branch Unusable[run] */
	if (n.charAt(0) !== "/") {
		return UNUSABLE_NAMES.has(n);
	}
	var parts = n.split("/");
	return parts.some(function (_, i) {
		return i > 0 && UNUSABLE_NAMES.has(parts.slice(0, i + 1).join("/"));
	});
}

/**
 * Whether n is in the table of the names usable in some places only (section 20); out of those places,
 * ReportMacroProblem says the name is not usable at this place.
 */
/** @spec Limited */
export function limited(n: string): boolean {
	/** @branch Limited[run] */
	return n === "\\noexpand" || n === "\\the" || n === "\\pgfkeyscurrentname";
}

/** The reasons of the errors of the names that the user wrote (section 20, ReportMacroProblem). */
export type MacroProblem =
	| "undefined"
	| "not usable in TikZJax"
	| "not usable at this place"
	| "command not defined"
	| "arguments do not match";

/** The words of the grammar (the commands of the language), which the parser gives: defineGrammarWords. */
var grammarWords: ReadonlySet<string> = new Set();

/** The parser gives the words of its grammar (GRAMMAR_WORDS: this layer imports no other layer of TikZ). */
export function defineGrammarWords(words: ReadonlySet<string>): void {
	grammarWords = words;
}

/**
 * The error of a name n that the user wrote, for the reason: a name of the table of the names that TikZJax cannot use
 * is not usable in TikZJax; a name usable in some places only (Limited) and a word of the grammar (a command of the
 * language: \draw, \relax), which TikZJax knows, are not usable at this place, not undefined; "arguments do not match"
 * for the use of a macro, whose definition it gives as n. A command of the pictures out of a picture (InPicture, the
 * reason "command not defined") is undefined there, as TikZ defines those commands in its pictures only, whether or
 * not it is a word of the grammar.
 */
/** @spec ReportMacroProblem */
export function reportMacroProblem(n: string, reason: MacroProblem): TexError {
	/** @branch ReportMacroProblem[run] */
	if (reason !== "arguments do not match" && unusable(n)) {
		/** @branch ReportMacroProblem[if reason ≠ "arguments do not match" and Unusable(n)] */
		reason = "not usable in TikZJax";
	}
	if (reason === "undefined" && (limited(n) || grammarWords.has(n))) {
		/** @branch ReportMacroProblem[if reason = "undefined" and (Limited(n) or n が文法の決まった語)] */
		reason = "not usable at this place";
	}
	switch (reason) {
		case "undefined":
		case "command not defined":
			/** @branch ReportMacroProblem[case reason: "undefined" | "command not defined"] */
			// (the id and the text of the TeX input of MathJax for an undefined command)
			return createTikzError("UndefinedControlSequence", "Undefined control sequence " + n);
		case "not usable in TikZJax":
			/** @branch ReportMacroProblem[case reason: "not usable in TikZJax"] */
			return createTikzError("ExecutionError", n + " is not usable in TikZJax");
		case "not usable at this place":
			/** @branch ReportMacroProblem[case reason: "not usable at this place"] */
			return createTikzError("ExecutionError", n + " is not usable at this place");
		case "arguments do not match":
			/** @branch ReportMacroProblem[case reason: "arguments do not match"] */
			return createTikzError("ExecutionError", "the use of " + n + " does not match its definition");
	}
}

/**
 * The error of a call of the function f of \tikzmath whose value is used where it returned none (section 23,
 * RequireValue): a function whose statements end without return.
 */
/** @spec MissingReturn */
export function missingReturn(f: string): TexError {
	/** @branch MissingReturn[run] */
	return createTikzError("ExecutionError", "The function '" + f + "' did not return a value");
}

/** The error of a name n that a table of names of the kind (key, shape, …) does not have (section 20). */
/** @spec UnknownName */
export function unknownName(kind: string, n: string): TexError {
	/** @branch UnknownName[run] */
	return createTikzError("ExecutionError", "Unknown " + kind + " '" + n + "'");
}

/**
 * The error of a name n declared again where it cannot be (section 20): a function of the mathematical engine that
 * exists (\pgfmathdeclarefunction@check, pgfmathfunctions.code.tex 17-23) or an arrow tip declared with its code
 * (\pgfdeclarearrow, pgfcorearrows.code.tex 122-126), or a pattern declared again (\pgfdeclarepattern,
 * pgflibrarypatterns.meta.code.tex 121-123), or a chain started again where it is active (start chain,
 * tikzlibrarychains.code.tex 31-33), each with the text of TikZ.
 */
/** @spec NameTaken */
export function nameTaken(kind: "function" | "arrow tip kind" | "pattern" | "chain", n: string): TexError {
	/** @branch NameTaken[run] */
	switch (kind) {
		case "function":
			/** @branch NameTaken[case kind: function] */
			return createTikzError("ExecutionError", "The function '" + n + "' already exists");
		case "arrow tip kind":
			/** @branch NameTaken[case kind: arrow tip kind] */
			return createTikzError(
				"ExecutionError",
				"Arrow tip '" + n + "' was already defined with key 'drawing code' previously and you cannot change this"
			);
		case "pattern":
			/** @branch NameTaken[case kind: pattern] */
			return createTikzError("ExecutionError", "Pattern '" + n + "' already defined");
		case "chain":
			/** @branch NameTaken[case kind: chain] */
			return createTikzError("ExecutionError", "Chain '" + n + "' is already active");
		default:
			throw unknownKind(kind);
	}
}

/**
 * An error of the TeX input, which MathJax shows as an error of the math; nothing is written to the console, as with
 * the errors of the TeX input of MathJax (section 39, policy-errors). Only the procedures of this file make one: every
 * error is thrown as the error that one of them returns.
 */
function createTikzError(id: TikzErrorId, message: string): TexError {
	return new TexError(id, message);
}

/**
 * The error `error "…"` of the specification (section 17, the notation): the evaluation stops with the text, a stop of
 * TikZ, PGF or TeX that is not an error of a name (ReportMacroProblem, UnknownName) or of a value (NotRight).
 */
export function error(text: string): TexError {
	return createTikzError("ExecutionError", text);
}

/** The error of a state that the code of TikZJax does not expect: a bug of TikZJax, not an error of the input. */
export function illegalState(text: string): TexError {
	return createTikzError("IllegalStateError", text);
}

/**
 * The error of the default of a switch over the field kind of a discriminated union (a case of the specification):
 * x is never, so TypeScript checks that the switch has an arm for every kind; a value of another kind is a bug.
 */
export function unknownKind(x: never): TexError {
	return illegalState("a value of an unknown kind: " + String((x as {kind?: unknown}).kind));
}

/**
 * The error of an evaluation nested deeper than its limit (EvaluationDepthExceeded of section 17; section 39,
 * policy-macro-recursion): a level was to start at the depth limit (Nested of section 17). Only EvaluationState.nested
 * makes it.
 */
/** @spec EvaluationDepthExceeded */
export function evaluationDepthExceeded(limit: number): TexError {
	/** @branch EvaluationDepthExceeded[run] */
	return createTikzError("TikzEvaluationDepthExceeded", "Maximum evaluation depth exceeded (" + limit + ")");
}

/**
 * The error of expansions whose texts are longer in all than their limit (ExpansionSizeExceeded of section 20; section 39,
 * policy-macro-recursion): Charge of section 20 went past the limit. Only EvaluationState.charge makes it.
 */
/** @spec ExpansionSizeExceeded */
export function expansionSizeExceeded(limit: number): TexError {
	/** @branch ExpansionSizeExceeded[run] */
	return createTikzError("TikzExpansionSizeExceeded", "Maximum total expansion size exceeded (" + limit + ")");
}

/**
 * The syntax error of a failed parse: the input around the place of its last failure (Parse error at or near "…").
 * The parse of a picture and the parse of the content of a matrix, which is made
 * when the node is evaluated, report their failures this way (the values of the keys are told by their keys).
 */
/** The error of a code that PGF stops at, dividing by a number that is zero (what: what is zero). */
export function divisionByZero(what: string): TexError {
	return error(what + ": PGF cannot divide by zero");
}

/**
 * SyntaxError(p, expanded, value): the error of a rule that could not read on at the place p where the parse of the
 * context stopped, whatever is read (a picture, the body of a macro statement, the code of a key, a key value, a
 * written value). value is the value being read (its key, or undefined, and its text), undefined for statements.
 * For expanded input, expanded(n) tells whether n has a meaning
 * at the point where reading stopped. Only the token where the parse stopped is looked at.
 */
/** The number of the characters of the input before and after the place of a syntax error that its text shows (SyntaxError). */
const SYNTAX_ERROR_PLACE = 20;

function nearSource(span: SourceSpan, range = span.input.span()): string {
	const n = SYNTAX_ERROR_PLACE;
	const {source, start} = span.original;
	const bounds = range.original;
	const before =
		source
			.slice(Math.max(bounds.start, start - n - 1), start)
			.split("\n")
			.pop() ?? "";
	const after = source.slice(start, Math.min(bounds.end, start + n + 1)).split("\n")[0];
	return (
		(before.length > n ? "…" + before.substring(before.length - n) : before) +
		(after.length > n ? after.substring(0, n) + "…" : after)
	);
}

/** @spec SyntaxError */
export function syntaxError(
	failure: FailurePlace | undefined,
	expanded?: (n: string) => boolean,
	value?: ValueRead
): TexError {
	/** @branch SyntaxError[run] */
	if (failure === undefined) {
		return createTikzError("IllegalStateError", "a failed parse without its failure");
	}
	const {span, range} = failure;
	// (the kind of the syntax error that the parse marked at p, told whatever the token there is: each text with the
	// same excerpt as a syntax error)
	const near = ' (at or near "' + nearSource(span, range) + '")';
	switch (failure.issue?.kind) {
		case "unendedPath":
			/** @branch SyntaxError[case p.issue: unendedPath] */
			// (a path that a statement or the end of the body follows without its ';': the error of TikZ,
			// \tikz@expand, tikz.code.tex 2496)
			return createTikzError("SyntaxError", "Giving up on this path. Did you forget a semicolon?" + near);
		case "mathKeyword":
			/** @branch SyntaxError[case p.issue: mathKeyword(w)] */
			// (a statement of \tikzmath whose text after its keyword does not fit the keyword: the decision of the user)
			return createTikzError("SyntaxError", "Invalid syntax for '" + failure.issue.word + "'." + near);
		case "printBraces":
			/** @branch SyntaxError[case p.issue: printBraces] */
			// (a print of \tikzmath whose text is not in braces: the decision of the user)
			return createTikzError("SyntaxError", "The text of 'print' must be enclosed in braces." + near);
	}
	var m = /^\s*(\\(?:[A-Za-z]+|[\s\S]))/.exec(span.text);
	if (m === null) {
		/** @branch SyntaxError[if p のトークンが制御綴り n でない] */
		if (value === undefined) {
			/** @branch SyntaxError[if value = ⊥] */
			// (one excerpt, that of the specification: the line of the text read where the parse stopped at p, up to
			// 20 characters before p and up to 20 after it, with … where it is cut; for a generated text, the text
			// that was read, and the place it was made from stays inside its range only)
			return createTikzError("SyntaxError", 'Parse error at or near "' + nearSource(span, range) + '".');
		} else {
			/** @branch SyntaxError[else of if value = ⊥] */
			return notRight(value.key, value.text.text, value.rule);
		}
	}
	if (expanded !== undefined && !expanded(m[1])) {
		/** @branch SyntaxError[if expanded and Γ.meaning(n) = ⊥] */
		return reportMacroProblem(m[1], "undefined");
	}
	return reportMacroProblem(m[1], "not usable at this place");
}

/**
 * A value being read, which an error of it names (⟨P, R, s⟩ of SyntaxError): the key P whose value it is (undefined at
 * a place that has no key), the rule R that reads it, and its text s.
 */
export type ValueRead = {key: string | undefined; rule: unknown; text: SourceSpan};

/** The rule of the boolean values (<bool-value>), which the parser gives: defineBooleanRule. */
var booleanRule: unknown = undefined;

/**
 * The parser gives the rule of the boolean values (this layer imports no other layer of TikZ): the error of a value
 * that it does not read is the error of pgfkeys for the boolean keys (NotRight).
 */
export function defineBooleanRule(rule: unknown): void {
	booleanRule = rule;
}

/**
 * ReportKeyError(kind, P, V): the error of a key P: one that requires a value used without one, one that forbids a
 * value used with one (.value forbidden), one whose code typesets a text in a picture, out of the texts of its nodes
 * (section 38, issue-key-code-text-picture), or one whose value V (its text as written, Trim(V), in the message) is
 * not true or false for a boolean key (pgfkeys.code.tex 1109-1153). A key that is not defined is not in the table of
 * the keys (UnknownName).
 */
/** @spec ReportKeyError */
export function reportKeyError(
	kind: "value required" | "value forbidden" | "text not allowed" | "boolean expected",
	P: string,
	V: string = ""
): TexError {
	/** @branch ReportKeyError[run] */
	var w = trimmed(V);
	switch (kind) {
		case "value required":
			/** @branch ReportKeyError[case kind: "value required"] */
			return error("The key '" + P + "' requires a value");
		case "value forbidden":
			/** @branch ReportKeyError[case kind: "value forbidden"] */
			return error("You may not specify a value for the key '" + P + "'");
		case "text not allowed":
			/** @branch ReportKeyError[case kind: "text not allowed"] */
			return error("The key '" + P + "' cannot typeset text here");
		case "boolean expected":
			/** @branch ReportKeyError[case kind: "boolean expected"] */
			return error("Boolean parameter of key '" + P + "' must be 'true' or 'false', not '" + w + "'");
	}
}

/**
 * NotRight(P, s, R): the error of a value s that the key P cannot take: a value that its rule R does not read, or a
 * word that is not in the words that the grammar or the value rule decides. A boolean value (R is <bool-value>) has
 * the error of pgfkeys for the boolean keys, for every key (section 38, issue-boolean-value). Without a key (P
 * undefined), a written value or a whole macro of a place that has no key (a coordinate, the start of the path
 * elements).
 */
/** @spec NotRight */
export function notRight(P: string | undefined, s: string, R?: unknown): TexError {
	/** @branch NotRight[run] */
	if (R !== undefined && R === booleanRule && P !== undefined) {
		/** @branch NotRight[if R が <bool-value>] */
		return reportKeyError("boolean expected", P, s);
	}
	var of =
		P !== undefined
			? /** @branch NotRight[if P ≠ ⊥] */ " of the key " + P
			: /** @branch NotRight[else of if P ≠ ⊥] */ "";
	return createTikzError("ExecutionError", 'the value "' + trimmed(s) + '"' + of + " is not right");
}

/**
 * Whether an exception is a retry of MathJax: a stop to load a file, after which MathJax runs the action again (the
 * field retry of the error, Retries.ts retryAfter and handleRetriesFor).
 */
export function isRetry(err: unknown): boolean {
	return err !== null && typeof err === "object" && "retry" in err;
}

/**
 * The error of the TeX input for an exception of the evaluation: a TexError is itself, and another exception (a bug
 * of TikZJax) is an IllegalStateError with its message (policy-errors). A retry of MathJax (to load a file, such as a
 * font) is not an error: it is thrown again for MathJax.
 */
export function asTexError(err: unknown): TexError {
	if (err instanceof TexError) {
		return err;
	}
	if (isRetry(err)) {
		throw err;
	}
	var message = err instanceof Error ? err.message : String(err);
	return createTikzError("IllegalStateError", "an internal error of TikZJax: " + message);
}
