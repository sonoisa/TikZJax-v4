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

// The grammar of Part I of docs/tikz_language_specification.html. The comment above each rule is the rule of
// the specification; the order of the alternatives is that of the specification (they are ordered choices).

import {List} from "../../fp/List.js";
import {Option} from "../../fp/Option.js";
import type {Pair} from "../../fp/Pair.js";
import {Parsers, SourceText, StringReader} from "../../fp/Parsers.js";
import type {Parser, Lazy, LazyLike, ResultOf, SyntaxIssue} from "../../fp/Parsers.js";
import {AST, NOVALUE} from "./TikzNodes.js";
import type {EffectsCharacter, NoValue, TextTikzCommand} from "./TikzNodes.js";
import {KEYS_READ_UNEXPANDED} from "./KeyReadings.js";
import {readSource} from "./TexInput.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {GD_NAMES, gdKind} from "../../util/tikz/GraphDrawingDeclarations.js";
import {FOLDING_FACE_NAMES} from "../../util/tikz/FoldingDeclarations.js";
import type {GdKind, GdName, GdType} from "../../util/tikz/GraphDrawingDeclarations.js";
import {
	ARC_END_WORDS,
	CORNERS_WORDS,
	CORNER_NAMES,
	DIRECTION_WORDS,
	PART_ALIGN_WORDS,
	SHAPE_KEY_NAMES,
	SIDE_NAMES,
	TAPE_BEND_WORDS,
	shapeKeyKind
} from "../../util/tikz/ShapeKeyDeclarations.js";
import type {
	CornerWord,
	DirectionWord,
	PartAlign,
	ShapeKeyKind,
	ShapeKeyName,
	ShapeKeyType,
	ShapePassOnType,
	Side
} from "../../util/tikz/ShapeKeyDeclarations.js";
import {lineCaps, lineJoins} from "../../util/tikz/GraphicValues.js";
import {QUOTED_CHARACTER_NAMES} from "../../util/tikz/QuotedCharacters.js";
import {NameText, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {Constant, Degrees} from "../../util/tikz/TikzUtil.js";
import {defineBooleanRule, defineGrammarWords} from "../../core/tikz/TikzError.js";

var fun = Parsers.fun;
var lit = Parsers.literal;
var flit = function (x: string): Lazy<string> {
	return fun(Parsers.literal(x));
};
var regex = Parsers.regex;
var regexLit = Parsers.regexLiteral;
var or = Parsers.or;
var rep = function <L extends LazyLike>(x: L): Parser<List<ResultOf<L>>> {
	return Parsers.lazyParser(x)().rep();
};
var rep1 = function <L extends LazyLike>(x: L): Parser<List<ResultOf<L>>> {
	return Parsers.lazyParser(x)().rep1();
};
var opt = function <L extends LazyLike>(x: L): Parser<Option<ResultOf<L>>> {
	return Parsers.lazyParser(x)().opt();
};
var not = function (x: LazyLike): Parser<Option<never>> {
	return Parsers.not(Parsers.lazyParser(x));
};
var guard = function <L extends LazyLike>(x: L): Parser<ResultOf<L>> {
	return Parsers.guard(Parsers.lazyParser(x));
};
var success = Parsers.success;

/** ~'abc': the string, without skipping the white space before it. */
var tlit = function (x: string): Parser<string> {
	return regex(new RegExp("^" + x.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")));
};
var ftlit = function (x: string): Lazy<string> {
	return fun(tlit(x));
};

/** Some(x), with the type of the Option given. */
var some = function <T>(x: T): Option<T> {
	return new Option.Some<T>(x);
};
var none: Option<never> = Option.empty;

/** [first, ...rest] */
var cons = function <T>(first: T, rest: List<T>): List<T> {
	return rest.prepend(first);
};

/**
 * <list>(S, I) ::= first:I? rest:( S i:I? ⇒ i )* ⇒ [first, ...rest]: the items read by I, separated by the separator S,
 * any of which may be empty (None). Every list of the grammar whose items may be empty is this rule.
 */
var sepList = function <L extends LazyLike, S>(S: Lazy<S>, I: L): Parser<List<Option<ResultOf<L>>>> {
	return Parsers.rep1sep(function () {
		return opt(I);
	}, S);
};

/**
 * <list1>(S, I) ::= first:I rest:( S i:I ⇒ i )* ⇒ [first, ...rest]: the items read by I, separated by the separator S,
 * none of which is empty. Every list of the grammar whose items are required is this rule.
 */
var sepList1 = function <L extends LazyLike, S>(S: Lazy<S>, I: L): Parser<List<ResultOf<L>>> {
	return Parsers.rep1sep(Parsers.lazyParser(I), S);
};

/** <comma-list>(I) ::= <list>(',', I): the items separated by commas, any of which may be empty. */
var commaList = function <L extends LazyLike>(I: L): Parser<List<Option<ResultOf<L>>>> {
	return sepList(flit(","), I);
};

/** <comma-list1>(I) ::= <list1>(',', I): the items separated by commas, none of which is empty. */
var commaList1 = function <L extends LazyLike>(I: L): Parser<List<ResultOf<L>>> {
	return sepList1(flit(","), I);
};
/** [...xs] of an Option: Some(x) is [x], None is []. */
var listOf = function <T>(o: Option<T>): List<T> {
	return o.isSome() ? List.empty.prepend(o.get) : List.empty;
};

/** a:( w'a1' | … ) b:( w'b1' | … ) ⇒ a + " " + b: a name of two words (north east, above left). */
function wordPair(firsts: string[], seconds: string[]): Parser<string> {
	var one = function (ws: string[]): Parser<string> {
		return ws.slice(1).reduce(function (q: Parser<string>, w) {
			return or(q, p.word(w));
		}, p.word(ws[0]));
	};
	return one(firsts)
		.and(fun(one(seconds)))
		.to(function (ab) {
			return ab.head + " " + ab.tail;
		});
}

/**
 * coordinate items: node[shape=coordinate] items {}, as TikZ defines it (tikz.code.tex 2718-2724, 3750-3769); the
 * empty text is at an empty range, so that it is read as any text of a node (NodeContent). end is what follows the
 * items (<coordinate-follows>): the empty text, or nothing read after an open call at at.
 */
export function coordinateNode(
	items: AST.NodeItemType[],
	end: AST.Following<AST.Tokens, AST.NodeSpec> = new AST.ParsedPart(emptyText())
): AST.NodeSpec {
	var first: AST.NodeItemType[] = [new AST.Options(AST.keyList(AST.keyItem("shape", "coordinate")))];
	return new AST.NodeSpec(List.fromArray(first.concat(items)), end);
}

/** The empty text of a node that has no text written (coordinate, node contents), at an empty range. */
function emptyText(): AST.Tokens {
	return new AST.Tokens(List.empty, new SourceText("").span());
}

/**
 * What follows a part that a rule R reads, whose reading may stop at an open call in it: R read as written, or the rule
 * R where the reading stopped (AST.AfterCall), which reads the same parts after the call.
 */
function following<T>(R: () => Parser<T>): Parser<AST.Following<T>> {
	return or(
		Parsers.lazyParser(R)().to(function (x): AST.Following<T> {
			return new AST.ParsedPart(x);
		}),
		stopped().to(function (): AST.Following<T> {
			return new AST.AfterCall(R);
		})
	);
}

/**
 * <operation-target>(X): the target of an operation that can have the target cycle, the word cycle (AST.Cycle) or
 * the target X written (AST.Target). WithOperationTarget of the evaluation tells them (section 25).
 */
function operationTarget<T extends {withKey(P: string): T}>(X: () => Parser<T>): Parser<AST.OperationTarget<T>> {
	return or(
		p.word("cycle").to(function (): AST.OperationTarget<T> {
			return new AST.Cycle();
		}),
		Parsers.lazyParser(X)().to(function (x): AST.OperationTarget<T> {
			return new AST.Target(x);
		})
	);
}

/**
 * The parser of a text of the items that item reads (Tokens), which keeps where the text is in the input: the
 * evaluation reads the text as it is written there (WrittenText), never written back.
 */
function textOf(item: Parser<AST.TokenType> | (() => Parser<AST.TokenType>)): Parser<AST.Tokens> {
	return rep(function (): Parser<AST.TokenType> {
		return Parsers.lazyParser(item)();
	})
		.spanned()
		.to(function (s) {
			return new AST.Tokens(s.result, s.span);
		});
}

/** The range read by a rule that gives the text as it is written (<raw-text> and the like): the text is that range. */
function textRange(rule: Parser<string>): Parser<AST.SourceSpan> {
	return rule.spanned().to(({span}) => span);
}

/**
 * t:R ⇒ AST.Name([t]): the name of the text that R reads, as written: the text of its value, at the end of the range
 * read, after the white space that a terminal symbol skips.
 */
function nameOf(R: Parser<string>): Parser<AST.Name> {
	return R.spanned().to(function ({result, span}) {
		const length = span.text.length;
		const written = span.part(length - result.length, length);
		return new AST.Name(List.fromArray([NameText.input(AST.writtenTextOf({span: written}))]));
	});
}

/** t:~/…/ ⇒ AST.Graph.QuotedText(t): the characters that the regular expression reads in quotes. */
function quotedText(characters: RegExp): Parser<AST.Graph.QuotedText> {
	return textRange(regex(characters)).to((range) => new AST.Graph.QuotedText(range));
}

/**
 * w'at' c:<coord-expr> ⇒ AST.NodeItem.At(c): the at of a node, a pic, a \coordinate and a calendar, which keeps the range
 * of the input that c is read from: the item uses the key at with c as written (PlacementItem).
 */
function atItem(): Parser<AST.NodeItem.At> {
	return p
		.word("at")
		.andr(() => p.coordExpr().spanned())
		.to((c) => new AST.NodeItem.At(c.result, c.span));
}

/**
 * X within Arg(B), and X within Arg(Trim(B)) with trim (section 1): the range that B reads, without the white space at
 * its ends with trim, as TeX reads it as one delimited argument (Arg: a range that is one group is its contents), read
 * by X to its end; the reading goes on after B. The braces are taken off once, where B cuts the range. The form with
 * trim is that of <argument> alone, which the places whose spaces are not read use.
 */
function withinArgument<T>(X: Lazy<T>, B: Lazy<unknown>, trim = false): Parser<T> {
	return withinRange(X, B, (span) => TikzUtil.argumentRange(trim ? span.trim() : span));
}

/**
 * X within B (section 1): the range that B reads (cut by range), read by X to its end (white space may follow it); the
 * reading goes on after B.
 */
function withinRange<T>(X: Lazy<T>, B: Lazy<unknown>, range = (span: AST.SourceSpan) => span): Parser<T> {
	return Parsers.success(undefined)
		.andr(B)
		.spanned()
		.into(({span}) => Parsers.inRange(range(span), "the end of the argument", X));
}

/**
 * The arguments of a command of pgfmath that sets a macro: <braced-macro-name> e:<arg>(<math-arg>) (the rules of the
 * commands).
 */
function mathSet(command: "pgfmathsetmacro" | "pgfmathsetlengthmacro" | "pgfmathtruncatemacro"): Parser<AST.MathSet> {
	return p
		.bracedMacroName()
		.and(fun(p.arg(p.mathArg)))
		.to(function (me) {
			return new AST.MathSet(command, new Option.Some(me.head), me.tail);
		});
}

/**
 * The arguments of a command of the bases of pgfmath (the rules of the commands): <braced-macro-name>, then the given
 * counts of <arg>(<base-digits>) and of <arg>(<math-arg>).
 */
function baseCommand(command: AST.BaseCommandName, digits: number, numbers: number): Parser<AST.BaseCommand> {
	var ds: Parser<List<AST.Captured<AST.Digits>>> = success(List.empty);
	for (var i = 0; i < digits; i++) {
		ds = ds.and(fun(p.arg(p.baseDigits))).to(function (xd) {
			return xd.head.append(xd.tail);
		});
	}
	var ns: Parser<List<AST.Captured<AST.Expr>>> = success(List.empty);
	for (var j = 0; j < numbers; j++) {
		ns = ns.and(fun(p.arg(p.mathArg))).to(function (xn) {
			return xn.head.append(xn.tail);
		});
	}
	return p
		.bracedMacroName()
		.and(fun(ds))
		.and(fun(ns))
		.to(function (mdn) {
			return new AST.BaseCommand(command, some(mdn.head.head), mdn.head.tail, mdn.tail);
		});
}

/**
 * The arguments of the command form of a function in n undelimited arguments (<pgfmath-command>), each an
 * <arg>(<math-list-arg>).
 */
function mathCommandArgs(n: number): Parser<List<AST.Captured<AST.Items<AST.Expr>>>> {
	var args: Parser<List<AST.Captured<AST.Items<AST.Expr>>>> = success(List.empty);
	for (var i = 0; i < n; i++) {
		args = args.and(fun(p.arg(p.mathListArg))).to(function (xa) {
			return xa.head.append(xa.tail);
		});
	}
	return args;
}

/** <math-command-after<n>>(N): the command form N with its n arguments in braces (mathCommandArgs). */
function mathCommandAfter(N: string, n: number): Parser<AST.MathCommand> {
	return mathCommandArgs(n).to(function (args) {
		return new AST.MathCommand(N, args);
	});
}

/** The rule <math-command-after<n>>(N) of the command form N, by the count n of its arguments in braces. */
function mathCommandAfterRule(N: string): Parser<AST.MathCommand> {
	switch (mathCommands[N.slice(1)].groups) {
		case 0:
			return p.mathCommandAfter0(N);
		case 1:
			return p.mathCommandAfter1(N);
		case 2:
			return p.mathCommandAfter2(N);
		default:
			return p.mathCommandAfter3(N);
	}
}

/**
 * The rules of the commands of pgfmath of chapter 95 of the manual and of the command forms of the functions, by the
 * names of their control sequences (without the backslash): the rule that reads each after its name, as
 * commandRules (the page and the texts of the nodes) and the statements (<stmt>) read them.
 */
function mathCommandRules(): Record<string, () => Parser<AST.PgfmathCommandType>> {
	var rules: Record<string, () => Parser<AST.PgfmathCommandType>> = {
		pgfmathqparse: () => p.pgfmathparse(),
		pgfmathbasetodec: () => p.pgfmathbasetodec(),
		pgfmathdectobase: () => p.pgfmathdectobase(),
		pgfmathdectoBase: () => p.pgfmathdectoBase(),
		pgfmathbasetobase: () => p.pgfmathbasetobase(),
		pgfmathbasetoBase: () => p.pgfmathbasetoBase(),
		pgfmathtodigitlist: () => p.pgfmathtodigitlist(),
		pgfmathsetbasenumberlength: () => p.pgfmathsetbasenumberlength(),
		pgfmathgeneratepseudorandomnumber: () => success(new AST.GenerateRandom()),
		pgfmathrandominteger: () => p.pgfmathrandominteger(),
		pgfmathdeclarerandomlist: () => p.pgfmathdeclarerandomlist(),
		pgfmathrandomitem: () => p.pgfmathrandomitem()
	};
	Object.keys(mathCommands).forEach(function (c) {
		rules[c] = () => mathCommandAfterRule("\\" + c);
	});
	return rules;
}

/**
 * The alternatives of <stmt> of the commands of pgfmath of chapter 95 and of the command forms of the functions: each
 * word with its rule, and <pgfmath-command>.
 */
function mathStatements(): Parser<AST.StmtType>[] {
	var rules = mathCommandRules();
	return [
		...Object.keys(rules)
			.filter((c) => mathCommands[c] === undefined)
			.map((c) =>
				p
					.word("\\" + c)
					.andr(fun(rules[c]()))
					.to((s): AST.StmtType => s)
			),
		p.pgfmathCommand().to((s): AST.StmtType => s)
	];
}

/** A rule that builds its parser once, when it is first used. */
var memo = function <T>(parser: () => Parser<T>): () => Parser<T> {
	var m: Parser<T> | undefined = undefined;
	return function () {
		if (m === undefined) {
			m = parser();
		}
		return m;
	};
};

/**
 * The value kept in the maps of root for the list of arguments, made by make the first time: one map for each argument,
 * the value in the last, each argument compared as a Map compares its keys (a string by its characters, a function or a
 * parser by its identity). The one way of the memos of the rules with arguments (memoArg, ruleOf), whose arguments are
 * those that the grammar writes, so that they are finite; a rule whose arguments come from the input is kept by no memo
 * (feBound, alongText).
 */
function byArguments(root: Map<unknown, unknown>, args: readonly unknown[], make: () => unknown): unknown {
	var node = root;
	for (var i = 0; i < args.length - 1; i++) {
		var next = node.get(args[i]) as Map<unknown, unknown> | undefined;
		if (next === undefined) {
			next = new Map();
			node.set(args[i], next);
		}
		node = next;
	}
	var last = args[args.length - 1];
	if (!node.has(last)) {
		node.set(last, make());
	}
	return node.get(last);
}

/**
 * A rule with arguments (<r>(a, …) of the specification): it builds its parser once for each list of arguments (a
 * string, or a rule: the function of a rule is the same each time, as memo makes it).
 */
var memoArg = function <A extends unknown[], T>(parser: (...a: A) => Parser<T>): (...a: A) => Parser<T> {
	var m = new Map<unknown, unknown>();
	return function (...a: A) {
		return byArguments(m, a, function () {
			return parser(...a);
		}) as Parser<T>;
	};
};

declare module "../../fp/Parsers.js" {
	interface ParseContext {
		/**
		 * The stage of the parse: reading again a text expanded already, with the rules that ReadRequired of section 20
		 * names read as it says (staged). A mark of the parse, not of the state (rule 10 of the
		 * macros): the cache of the parses has it in its key.
		 */
		reread?: boolean;
		/**
		 * The indexes where the reading stopped at an open call (<open-call>: the end of the text after it, which it
		 * holds): there <stopped> reads nothing and a rule ends without the parts after the call. A mark of the parse,
		 * made by the text read alone.
		 */
		stops?: Set<number>;
		/**
		 * The indexes where the parse marked a syntax error, with its kind (markSyntaxIssue): where a path ended without
		 * its ';' (unended: <unended-path>), and where a statement of a keyword of \tikzmath could not be read
		 * (<math-keyword-stmt>), which SyntaxError tells by the kind. Of the whole reading: a mark in a part read up to
		 * its ';' (X until ';') counts too. A mark of the parse, made by the text read alone.
		 */
		syntaxIssues?: Map<number, SyntaxIssue>;
		/** The text that the reading reads (readSource), which an open call in it holds: its value, for its errors. */
		reading?: AST.SourceSpan;
	}
}

/** The parser first at the first reading of a text, and reread in the stage of reading it again (ParseContext.reread). */
function staged<T, U>(first: Parser<T>, reread: Parser<U>): Parser<T | U> {
	return new Parsers.Parser<T | U>(function (input) {
		return (input.context.reread === true ? reread : first).apply(input);
	});
}

/**
 * stop and stopped of the notation (chapter 1): stop reads nothing and marks the position, where the reading stopped at
 * an open call (<open-call>); stopped reads nothing and matches where the reading stopped so, so that a rule ends there
 * without its parts after the call, which the level around reads where the value is used (ReadOn).
 */
function stop(): Parser<undefined> {
	return new Parsers.Parser<undefined>(function (input) {
		const context = input.context;
		(context.stops ??= new Set()).add(Parsers._handleWhiteSpace(input));
		return Parsers.success(undefined).apply(input);
	});
}
/** The ends of <call-rest> in each source, by the end of the text read and the position (callRest). */
const callRestEnds = new WeakMap<SourceText, Map<string, number>>();

/** The open call of <open-call> and <whole-call> (the place as each tells), which holds the text of its reading. */
function called<T>(R: () => Parser<T>, place: "place" | "whole value"): Parser<AST.OpenCall<T>> {
	return new Parsers.Parser<AST.OpenCall<T>>(function (input) {
		const reading = input.context.reading ?? input.input.span(input.offset, input.end);
		return p
			.loneCs()
			.spanned()
			.and(p.callRest)
			.andl(stop)
			.to(function (x) {
				return new AST.OpenCall(x.head.result, x.head.span.trim().start, x.tail, R, place, reading);
			})
			.apply(input);
	});
}
/**
 * A reading of its own in a part of the text (a body up to its ';'): the positions where its reading stopped at an open
 * call are its own, and the reading around, which goes on after it, does not stop there.
 */
function readingOf<T>(x: Parser<T>): Parser<T> {
	return new Parsers.Parser<T>(function (input) {
		const context = input.context;
		const around = context.stops;
		context.stops = undefined;
		try {
			return x.apply(input);
		} finally {
			context.stops = around;
		}
	});
}
/**
 * The mark of a syntax error of the kind issue at the index at of the reading (ParseContext.syntaxIssues), which
 * SyntaxError tells where the parse stops there.
 */
function markSyntaxIssue(input: StringReader, at: number, issue: SyntaxIssue): void {
	(input.context.syntaxIssues ??= new Map()).set(at, issue);
}
/**
 * unended of the notation (chapter 1): it reads nothing, marks the position as the place where a path ended without its
 * ';', and fails there, so that the failure of the parse at that place is told as such (SyntaxError).
 */
function unended(): Parser<never> {
	return new Parsers.Parser<never>(function (input) {
		const at = Parsers._handleWhiteSpace(input);
		markSyntaxIssue(input, at, {kind: "unendedPath"});
		return Parsers.failure("a path without its `;'").apply(input.drop(at - input.offset));
	});
}
function stopped(): Parser<undefined> {
	return new Parsers.Parser<undefined>(function (input) {
		return input.context.stops?.has(Parsers._handleWhiteSpace(input)) === true
			? Parsers.success(undefined).apply(input)
			: Parsers.failure("a reading that did not stop").apply(input);
	});
}

/** The rules of the statements that a word of \tikzmath starts (the column rule of the table of the words, section 23). */
export type MathWordRule =
	| "math-let"
	| "math-for"
	| "math-if"
	| "math-function"
	| "math-return"
	| "math-print"
	| "math-declare";

/** A row of the table of the words of \tikzmath: the word, the rule of its statement, and the type of a declaration. */
export type MathWord =
	| {readonly word: string; readonly rule: Exclude<MathWordRule, "math-declare">; readonly type?: undefined}
	| {readonly word: string; readonly rule: "math-declare"; readonly type: AST.MathDeclared};

/**
 * The words that start a statement of \tikzmath, in the order of the table of the words of section 23, which a test
 * compares with this one (test/tikz-unit/macro-rules.test.mjs): <math-head> and <math-keyword-stmt> are made of it. int
 * is integer, and point is coordinate (tikzlibrarymath.code.tex 424-445).
 */
export const mathWords: readonly MathWord[] = [
	{word: "let", rule: "math-let"},
	{word: "for", rule: "math-for"},
	{word: "if", rule: "math-if"},
	{word: "function", rule: "math-function"},
	{word: "return", rule: "math-return"},
	{word: "print", rule: "math-print"},
	{word: "integer", rule: "math-declare", type: "integer"},
	{word: "int", rule: "math-declare", type: "integer"},
	{word: "real", rule: "math-declare", type: "real"},
	{word: "coordinate", rule: "math-declare", type: "coordinate"},
	{word: "point", rule: "math-declare", type: "coordinate"}
];

/** The alternatives of the rows of the table of the words of \tikzmath, in its order: f makes that of a row. */
function mathWordChoice<T>(f: (row: MathWord) => Parser<T>): Parser<T> {
	return mathWords.map(f).reduce((a, b) => a.or(() => b));
}

/** A body of a statement of \tikzmath (for, if, function), kept as written: <arg>(<raw-text>('')). */
function mathBody(): Parser<AST.SourceSpan> {
	return p.arg(fun(textRange(p.rawText(""))));
}

/**
 * <math-keyword-stmt> until ';' of <math-plain-stmt> (section 23): after a word of the table of the words, the
 * statement of the word, read up to the first ';' out of braces in a reading of its own. Where it cannot be read, the
 * place where that reading failed farthest is marked as the syntax error of the word (markSyntaxIssue): after print,
 * where no '{' follows the spaces after it, its text not in braces, else the statement that does not fit the word. The
 * failure kept is the farther of that one and those before the statement (that one at the same place), as the
 * reading around goes on with it.
 */
function keywordStatement(): Parser<AST.StmtType> {
	const statement = readingOf(Parsers.within(semicolonEnd, "`;'", p.mathKeywordStmt));
	return new Parsers.Parser<AST.StmtType>(function (input): ReturnType<Parser<AST.StmtType>["apply"]> {
		const head = p.mathHead().apply(input);
		if (head.isNoSuccess()) {
			return head;
		}
		const context = input.context;
		const around = context.lastNoSuccess;
		context.lastNoSuccess = undefined;
		const result = statement.apply(input);
		if (result.isNoSuccess()) {
			const failure = context.lastNoSuccess ?? result;
			const word = head.get();
			const braced = input.source.charAt(Parsers._handleWhiteSpace(head.next)) === "{";
			markSyntaxIssue(
				input,
				failure.next.offset,
				word === "print" && !braced ? {kind: "printBraces"} : {kind: "mathKeyword", word}
			);
			context.lastNoSuccess =
				around !== undefined && failure.next.pos().isLessThan(around.next.pos()) ? around : failure;
			return result;
		}
		context.lastNoSuccess = around;
		return result;
	});
}

/**
 * X as body (chapter 1): X reads its range; the text of the range, as a macro body (CheckDefinition(\foreach, "", s):
 * ## is #, another # is an illegal parameter; MacroBody(s, [])), is read by X again to its end, and that is the value
 * (TeX makes the body of \foreach the body of \pgffor@body, pgffor.code.tex 97-133). A range without # is the same
 * text, read once. The next position is the end of the range in the input.
 */
function asBody<T>(x: () => Parser<T>): Parser<T> {
	return new Parsers.Parser<T>(function (input) {
		return readAsBody(x, input);
	});
}

/** The reading of X as body at the input (asBody). */
function readAsBody<T>(x: () => Parser<T>, input: StringReader): ReturnType<Parser<T>["apply"]> {
	var res = x().apply(input);
	if (!res.isSuccess()) {
		return res;
	}
	// (the body as written in the input)
	var span = input.span(res.next.offset);
	var s = UserText.of(span.text);
	if (s.indexOf("#") < 0) {
		return res;
	}
	TikzUtil.checkDefinition("\\foreach", "", s);
	var text = TikzUtil.macroBody(s, []);
	var body = span.withText(text);
	var again = x().apply(
		new StringReader(
			body.input,
			body.start,
			{whiteSpaceRegex: input.context.whiteSpaceRegex, reread: input.context.reread, reading: body},
			body.end
		)
	);
	if (!again.isSuccess()) {
		return again;
	}
	if (Parsers._handleWhiteSpace(again.next) < body.end) {
		return Parsers.failure("a body of \\foreach that cannot be read as a macro body").apply(input);
	}
	return Parsers.success(again.result).apply(res.next);
}

/**
 * The rule <r>(a, …) of a rule with arguments, as one function for each list of arguments (a Rule of a written value
 * and the key of the cache of the parses: the same function each time).
 */
export const ruleOf = (function () {
	var m = new Map<unknown, unknown>();
	return function <T>(r: (...a: never[]) => Parser<T>, ...a: unknown[]): () => Parser<T> {
		return byArguments(m, [r, ...a], function () {
			return function () {
				return (r as (...b: unknown[]) => Parser<T>)(...a);
			};
		}) as () => Parser<T>;
	};
})();

/** The characters of the string, escaped for a character class of a regular expression. */
var escapeClass = function (s: string): string {
	return s.replace(/[\]\\^\-]/g, "\\$&");
};

/**
 * The row of a built-in key (the table of section 13), by its form: = missing (none: the key takes no value), = R
 * (required), =! R (value required: a key of \tikzoption{k}{…}, whose default is \pgfkeysvaluerequired, which no value
 * is: pgfkeys.code.tex 399, 414-416, section 38, issue-valuerequired-marker), =?[d] R or =? R (optional), and =*[] R
 * or =* R (empty: an empty value is an omitted one). The forms with a value that can be omitted (optional, empty) may
 * have the default of TikZ (P/.@def: \tikzoption{k}[d]{…}, k/.default=d); a key without a value has none.
 */
export type KeyValueSpec = KeyNoValueRow | KeyValueRow<AST.KeyValueShape, boolean, unknown>;

/** The row of a built-in key without a value (= missing in the table of section 13), which has no default. */
export type KeyNoValueRow = {form: "none"; rule: undefined};

/** The forms of the rows of the keys with a value (KeyValueSpec), each with the fields that it has. */
export type KeyValueForm =
	| {form: "required"}
	| {form: "value required"}
	| {form: "optional"; default?: UserText}
	| {form: "empty"; default?: UserText};

/**
 * The row of a built-in key with a value, whose rule gives T: rule reads the value (a row =* reads the empty value as
 * Missing: ε ⇒ Missing | R), tableRule is R of the table of section 13; missing tells whether the effect of the key can
 * get Missing (a row =? without a default, and =*), which the type of the value that the effect gets says (Keys.define).
 * C is the type of the value that TikZJax computes and gives the key besides those of its rule (Degrees for a key of
 * an angle: angles), a type only: made holds no value.
 */
export type KeyValueRow<T, M extends boolean, C = never> = {
	rule: () => Parser<T>;
	tableRule: () => Parser<unknown>;
	missing: M;
	made?: C;
} & KeyValueForm;

/**
 * An item of <along-text>: a space, a character (a group, a control sequence or a character of the text), the switch
 * of the math mode, a format (its text, which replaces the format, or is added to it), or a format without its closing
 * delimiter.
 */
export type AlongItem =
	| {kind: "space"}
	| {kind: "char"; text: UserText}
	| {kind: "math"}
	| {kind: "format"; text: UserText}
	| {kind: "add"; text: UserText}
	| {kind: "unclosed"};

/**
 * What <fe-dots-bound> reads in the value before the ... of \foreach: its first letter (the letters are counted by their
 * codes), or an expression.
 */
export type DotsBound = {kind: "letter"; letter: string} | {kind: "number"; expr: AST.Expr};

/** What <arrow-spec> reads: the options of the scope alone, or the texts of the two sides. */
export type ArrowSpec = {kind: "options"; options: AST.Options} | {kind: "sides"; start: UserText; end: UserText};

/**
 * The macros of the variables of let, which take a register as their argument (<let-reg>); let makes them its
 * macros for the rest of the path (\let\x=\tikz@cc@dox, tikzlibrarycalc.code.tex 36-41).
 */
export const LET_VARIABLES = ["\\p", "\\x", "\\y", "\\n"];

// the parser object with the rules of the grammar (made below; the rules use it only when they are called)
var p: Parsers & TikzGrammar;

var grammar = {
	// ======== 2. the entries

	// <tikzpicture> ::= <picture-env>('tikzpicture')
	tikzpicture: memo(function (): Parser<AST.Picture> {
		return p.pictureEnv("tikzpicture");
	}),

	// <picture-env>(N) ::= opts:<animated-options> body:<stmts> w'\end' <arg>(<word>(N))    ⇒ AST.Picture(opts, body)
	pictureEnv: memoArg(function (N: string): Parser<AST.Picture> {
		return p
			.animatedOptions()
			.and(p.stmts)
			.andl(fun(p.word("\\end")))
			.andl(fun(p.arg(fun(p.word(N)))))
			.to(function (ob) {
				return new AST.Picture(ob.head, ob.tail);
			});
	}),

	// <tikzfadingfrompicture> ::= pic:<picture-env>('tikzfadingfrompicture')    ⇒ AST.FadingPicture(pic)
	tikzfadingfrompicture: memo(function (): Parser<AST.FadingPicture> {
		return p.pictureEnv("tikzfadingfrompicture").to(function (pic) {
			return new AST.FadingPicture(pic);
		});
	}),

	// <tikzfading> ::= o:<options>    ⇒ AST.TikzFading(o.keys)
	// (\tikzfading[#1], tikzlibraryfadings.code.tex 35: the delimited argument of <options>)
	tikzfading: memo(function (): Parser<AST.TikzFading> {
		return p.options().to(function (o) {
			return new AST.TikzFading(o.keys);
		});
	}),

	// <pgfdeclarefading> ::= n:<table-name-arg> b:<arg>(<fading-body>)    ⇒ AST.DeclareFading(n, b.keys, b.shading)
	// (\pgfdeclarefading#1#2, pgfcoretransparency.code.tex 108-111; #2 has this one form: section 38,
	// issue-fading-declaration)
	pgfdeclarefading: memo(function (): Parser<AST.DeclareFading> {
		return p
			.tableNameArg()
			.and(fun(p.arg(p.fadingBody)))
			.to(function (nb) {
				return new AST.DeclareFading(nb.head, nb.tail.keys, nb.tail.shading);
			});
	}),
	// <fading-body> ::= w'\tikzset' k:<arg>(<keylist>('')) w'\pgfuseshading' s:<table-name-arg> ⇒ {keys: k, shading: s}
	fadingBody: memo(function (): Parser<{keys: AST.KeyList; shading: AST.Captured<AST.Text>}> {
		return p
			.word("\\tikzset")
			.andr(fun(p.arg(() => p.keylist(""))))
			.andl(fun(p.word("\\pgfuseshading")))
			.and(p.tableNameArg)
			.to(function (ks) {
				return {keys: ks.head, shading: ks.tail};
			});
	}),

	// <tikzdeclarepattern> ::= keys:<arg>(<keylist>(''))    ⇒ AST.DeclarePattern(keys)
	// (\tikzdeclarepattern#1: the keys under /tikz/patterns/, tikzlibrarypatterns.meta.code.tex 63-81)
	tikzdeclarepattern: memo(function (): Parser<AST.DeclarePattern> {
		return p
			.arg(() => p.keylist(""))
			.to(function (keys) {
				return new AST.DeclarePattern(keys);
			});
	}),

	// <dv-stmt> ::= blocks:<dv-block>* ';'    ⇒ AST.DataVisualization(blocks)
	// (\datavisualization: the blocks to the ';', tikzlibrarydatavisualization.code.tex 186-204)
	dvStmt: memo(function (): Parser<AST.DataVisualization> {
		return rep(p.dvBlock)
			.andl(flit(";"))
			.to(function (blocks) {
				return new AST.DataVisualization(blocks);
			});
	}),

	// <dv-block> ::= o:<options>                                       ⇒ AST.DvOptions(o.keys)
	//              | w'data' w'point' o:<options>?                     ⇒ AST.DvDataPoint(o)
	//              | w'data' o:<options>? body:<arg>(<raw-text>(''))    ⇒ AST.DvData(o, body)
	// (the options are used where they are written, \tikz@lib@dv@handle@options, 209-212; data point,
	// \tikz@lib@dv@handle@data@point, 270-274; data with its body inline, \pgfdata, pgfmoduledatavisualization.code.tex
	// 620-655)
	dvBlock: memo(function (): Parser<AST.DvBlockType> {
		return or(
			p.options().to(function (o): AST.DvBlockType {
				return new AST.DvOptions(o.keys);
			}),
			p
				.words("data point")
				.andr(fun(opt(p.options)))
				.to(function (o): AST.DvBlockType {
					return new AST.DvDataPoint(o);
				}),
			p
				.word("data")
				.andr(fun(opt(p.options)))
				.and(fun(p.arg(fun(textRange(p.rawText(""))))))
				.to(function (x): AST.DvBlockType {
					return new AST.DvData(x.head, new AST.Text<UserText>(x.tail));
				})
		);
	}),

	// <dv-table> ::= ls:( ~/\s*(?=\S)/ l:<list1>(~/[ \t]*\n\s*(?=\S)/, <dv-line>) ⇒ l )? ~/\s*/ ⇒ ls ?? []
	// <dv-line>  ::= <list1>(~',', <dv-field>)
	// <dv-field> ::= t:( <raw-group> | <tex-token> | ~/[^,{}\\\n]+/ )* ⇒ AST.Text(Trim(Join(t)))
	// (the format table, read from the body of data kept as written when the data is read: a line is a row, an empty
	// line is none, and the fields of a line are separated by the commas outside braces, each kept as written;
	// pgfmoduledatavisualization.code.tex 728-745, 904-940)
	dvTable: memo(function (): Parser<List<List<AST.Text<UserText>>>> {
		return opt(regex(/^\s*(?=\S)/).andr(fun(sepList1(fun(regex(/^[ \t]*\n\s*(?=\S)/)), p.dvLine))))
			.andl(fun(regex(/^\s*/)))
			.to(function (ls): List<List<AST.Text<UserText>>> {
				return ls.isSome() ? ls.get : List.empty;
			});
	}),

	dvLine: memo(function (): Parser<List<AST.Text<UserText>>> {
		return sepList1(ftlit(","), p.dvField);
	}),

	dvField: memo(function (): Parser<AST.Text<UserText>> {
		var parts = rep(or(p.rawGroup, p.texToken, regex(/^[^,{}\\\n]+/))).to(function (ts) {
			return ts.mkString("");
		});
		return textRange(parts).to(function (s) {
			return new AST.Text<UserText>(s.trim());
		});
	}),

	// <tikz> ::= opts:<animated-options> body:<tikz-body>    ⇒ AST.Picture(opts, body)
	tikz: memo(function (): Parser<AST.Picture> {
		return p
			.animatedOptions()
			.and(p.tikzBody)
			.to(function (ob) {
				return new AST.Picture(ob.head, ob.tail);
			});
	}),

	// The specifications of the animations of a picture, a scope, an element of a path or an item of a node,
	// :<attributes>={<keys>}: an item of a key list, the entry of the object myself (section 36, AnimSpec), which TikZ
	// puts before the options of the picture or the scope (\tikz@collect@scope@anims@go, tikzlibraryanimations.code.tex
	// 34-37, as animate={myself:={:{a}={v}}}), among the options of the path (tikz.code.tex 2636-2638) and among those
	// of the node (3834-3836). The keys are the undelimited argument of \tikz@collect@scope@anims@go:#1=#2, written as a
	// group:
	// <anim-spec> ::= ':' as:<raw-text>('=') '=' ks:<arg>(<keylist>(''))
	//                   ⇒ Some(AST.AnimSpec(as, ks))
	animSpec: memo(function (): Parser<Option<AST.KeyItemType>> {
		return lit(":")
			.andr(fun(textRange(p.rawText("="))))
			.andl(flit("="))
			.and(fun(p.arg(() => p.keylist(""))))
			.to(function (ak): Option<AST.KeyItemType> {
				return new Option.Some(new AST.AnimSpec(ak.head, ak.tail));
			});
	}),

	// The specifications of animations as the options of their keys, among the elements of a path or the items of a
	// node:
	// <anim-options> ::= ks:<anim-spec>+    ⇒ AST.Options(AST.KeyList(ks))
	animOptions: memo(function (): Parser<AST.Options> {
		return rep1(p.animSpec).to(function (ks) {
			return new AST.Options(new AST.KeyList(ks));
		});
	}),

	// The options of a picture or a scope after the specifications of its animations, which come first.
	// <animated-options> ::= ks:<anim-spec>+ o:<options>    ⇒ Some(AST.Options(AST.KeyList([...ks, ...o.keys.items])))
	//                      | ks:<anim-spec>+                ⇒ Some(AST.Options(AST.KeyList(ks)))
	//                      | <options>?
	animatedOptions: memo(function (): Parser<Option<AST.Options>> {
		return or(
			rep1(p.animSpec)
				.and(p.options)
				.to(function ({head, tail}): Option<AST.Options> {
					return new Option.Some(new AST.Options(new AST.KeyList(head.concat(tail.keys.items))));
				}),
			rep1(p.animSpec).to(function (ks): Option<AST.Options> {
				return new Option.Some(new AST.Options(new AST.KeyList(ks)));
			}),
			opt(p.options)
		);
	}),

	// The body of \tikz and of \scoped, as TikZ reads both (\tikz@@, tikz.code.tex 1774-1809; \tikz@scoped@opt,
	// 1871-1887):
	// <tikz-body> ::= s:<options-scope>(<stmts-open>)   ⇒ [s]
	//               | '{' body:<stmts-open> '}'        ⇒ body
	//               | &<path-head> s:<path-stmt>(<path-end>)    ⇒ [s]
	//               | <stmts-until-semicolon>
	tikzBody: memo(function (): Parser<List<AST.StmtType>> {
		return or(
			p.optionsScope(p.stmtsOpen).to(function (s) {
				return List.empty.prepend<AST.StmtType>(s);
			}),
			flit("{")().andr(p.stmtsOpen).andl(flit("}")),
			guard(p.pathHead)
				.andr(fun(p.pathStmt(p.pathEnd)))
				.to(function (s) {
					return List.empty.prepend<AST.StmtType>(s);
				}),
			p.stmtsUntilSemicolon()
		);
	}),

	// The statements in braces of the body of \tikz and \scoped, and the body of a macro statement: the last path can
	// end without ';' (\tikz@auto@end@pathtrue, tikz.code.tex 1773):
	// <stmts-open> ::= body:<open-stmt>* last:<open-path-stmt>?    ⇒ [...body, ...last]
	stmtsOpen: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.openStmt)
			.and(fun(opt(p.openPathStmt)))
			.to(function (bl) {
				return bl.head.concat(listOf<AST.StmtType>(bl.tail));
			});
	}),

	// <open-stmt> ::= <stmt-in>(<stmts-open>, <stmts-end>, <open-path-end>, <if-stmts>, <macro-head>(<stmts-open>, <stmts-end>))
	//     (the input after a macro statement there is read as statements whose last path can end without ';' too; a
	//     path whose reading stopped at an open call ends with ';' or at the end of the body, as the last path written)
	openStmt: memo(function (): Parser<AST.StmtType> {
		return p.stmtIn(p.stmtsOpen, p.stmtsEnd, p.openPathEnd, p.ifStmts, () => p.macroHead(p.stmtsOpen, p.stmtsEnd));
	}),

	// The code of a key, which TeX runs where the key is used (pgfkeys.code.tex 422-430, 804): statements and the text
	// that it typesets there (<key-other-stmt>):
	// <key-body> ::= <stmt-in>(<key-body>, <stmts-end>, <path-end>, <key-if-stmts>, <key-other-stmt>(<key-body>, <stmts-end>))*
	keyBody: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.stmtIn(p.keyBody, p.stmtsEnd, p.pathEnd, p.keyIfStmts, () => p.keyOtherStmt(p.keyBody, p.stmtsEnd)));
	}),

	// <key-if-stmts> ::= <stmt-in>(<key-if-stmts>, <if-end>, <path-end>, <key-if-stmts>, <key-other-stmt>(<key-if-stmts>, <if-end>))*
	//     (the statements of a branch of a conditional in the code of a key)
	keyIfStmts: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.stmtIn(p.keyIfStmts, p.ifEnd, p.pathEnd, p.keyIfStmts, () => p.keyOtherStmt(p.keyIfStmts, p.ifEnd)));
	}),

	// <key-body-open> ::= body:<key-open-stmt>* last:<open-path-stmt>?    ⇒ [...body, ...last]
	//     (the body of a macro statement in the code of a key: the statements of a macro statement (<stmts-open>), and
	//     the text of the code of a key)
	keyBodyOpen: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.keyOpenStmt)
			.and(fun(opt(p.openPathStmt)))
			.to(function (bl) {
				return bl.head.concat(listOf<AST.StmtType>(bl.tail));
			});
	}),

	// <key-open-stmt> ::= <stmt-in>(<key-body-open>, <stmts-end>, <open-path-end>, <key-if-stmts>, <key-other-stmt>(<key-body-open>, <stmts-end>))
	keyOpenStmt: memo(function (): Parser<AST.StmtType> {
		return p.stmtIn(p.keyBodyOpen, p.stmtsEnd, p.openPathEnd, p.keyIfStmts, () =>
			p.keyOtherStmt(p.keyBodyOpen, p.stmtsEnd)
		);
	}),

	// <key-other-stmt>(B, E) ::= !<font-head> <key-head>(B, E) | <key-prose>(E)
	//     (in the code of a key, a statement that is no command of the language: a control sequence, whose meaning
	//     tells where it is used whether it stands for statements or begins a text (Stmt⟦AST.KeyHead⟧), or a text)
	keyOtherStmt: memoArg(function (B: () => Parser<List<AST.StmtType>>, E: () => Parser<string>): Parser<AST.StmtType> {
		return or(not(p.fontHead).andr(fun(p.keyHead(B, E))), p.keyProse(E));
	}),

	// <key-head>(B, E) ::= c:<head-call>(E)    ⇒ AST.OpenStmt(AST.KeyHead(c.name, c.rest), B)
	keyHead: memoArg(function (B: () => Parser<List<AST.StmtType>>, E: () => Parser<string>): Parser<AST.OpenStmt> {
		return p.headCall(E).to(function (c) {
			return new AST.OpenStmt(new AST.KeyHead(c.name, c.rest, c.span), B);
		});
	}),

	// <key-prose>(E) ::= t:<prose-text>(E)    ⇒ AST.KeyProse(t)
	keyProse: memoArg(function (E: () => Parser<string>): Parser<AST.KeyProse> {
		return textRange(p.proseText(E)).to(function (t) {
			return new AST.KeyProse(t);
		});
	}),

	// <prose-text>(E) ::= &/\S/ parts:( <raw-group> | !<stmt-word> !E <tex-token> | ~/\s*[^{}\\&\s][^{}\\&]*/ )+    ⇒ Join(parts)
	//     (a text of the code of a key, as written: up to a word that begins a statement, a word E that ends the
	//     statements, or a '}' that closes the group around; its groups, its control sequences and its math are kept
	//     whole, a command of the text with its arguments; a run of characters has one that is not a space, so that
	//     the spaces before E are no text)
	proseText: memoArg(function (E: () => Parser<string>): Parser<string> {
		return guard(regexLit(/^\S/))
			.andr(
				fun(
					rep1(
						or(
							p.rawGroup,
							not(p.stmtWord)
								.andr(fun(not(E())))
								.andr(p.texToken),
							regex(/^\s*[^{}\\&\s][^{}\\&]*/)
						)
					)
				)
			)
			.to(function (parts) {
				return parts.mkString("");
			});
	}),

	// The scopes library: braces of statements that start with options are \scope[options] … \endscope, wherever they
	// are written (tikzlibraryscopes.code.tex 14-41; TikZ reads them only where \tikz@lib@scope@check looks: section
	// 38, issue-scopes-anywhere):
	// <options-scope>(B) ::= '{' opts:<options> body:B '}'    ⇒ AST.Scope(Some(opts), body)
	optionsScope: memoArg(function (B: Lazy<List<AST.StmtType>>): Parser<AST.Scope> {
		return lit("{")
			.andr(p.options)
			.and(B)
			.andl(flit("}"))
			.to(function (ob) {
				return new AST.Scope(some(ob.head), ob.tail);
			});
	}),

	// The statements of a body that TeX collects up to the first ';' out of braces, with it (\tikz@collectnormalsemicolon,
	// tikz.code.tex 1809; \tikz@scoped@collectnormalsemicolon, 1887; \pgffor@collectnormalsemicolon, pgffor.code.tex 132);
	// a ';' after a statement that has its own is an empty statement (<stmt>); where no ';' follows, the body is the
	// text to the end of the reading, whose statements are read to its end as the others (TeX reads on to the end of the
	// file: section 38, issue-foreach-unended):
	// <stmts-until-semicolon> ::= <stmts> until ';'
	stmtsUntilSemicolon: memo(function (): Parser<List<AST.StmtType>> {
		return readingOf(Parsers.within(semicolonEnd, "`;'", p.stmts));
	}),

	// <usetikzlibrary> ::= names:<arg>(<lib-list>) | '[' names:<lib-list> ']'
	usetikzlibrary: memo(function (): Parser<AST.UseLibrary> {
		return p.libUse("tikz");
	}),

	// <usepgflibrary> ::= names:<arg>(<lib-list>) | '[' names:<lib-list> ']'
	usepgflibrary: memo(function (): Parser<AST.UseLibrary> {
		return p.libUse("pgf");
	}),

	// <usegdlibrary> ::= names:<arg>(<lib-list>) | '[' names:<lib-list> ']'
	usegdlibrary: memo(function (): Parser<AST.UseLibrary> {
		return p.libUse("gd");
	}),

	/**
	 * The libraries of the layer in braces or brackets (\usetikzlibrary, tikz.code.tex 5564-5565; \usepgflibrary,
	 * pgfutil-common.tex 361-362; \usegdlibrary, pgflibrarygraphdrawing.code.tex 1095-1096).
	 */
	libUse: function (layer: AST.LibraryLayer): Parser<AST.UseLibrary> {
		return or(p.arg(p.libList), lit("[").andr(p.libList).andl(flit("]"))).to(function (names) {
			return new AST.UseLibrary(layer, names);
		});
	},

	// <lib-list> ::= <comma-list>(<lib-name>)
	// (an item may be empty, as in the list of \pgfutil@for)
	libList: memo(function (): Parser<List<Option<string>>> {
		return commaList(p.libName);
	}),

	// <pgfdeclarelayer> ::= name:<arg>(<layer-name>) ⇒ AST.DeclareLayer(name)
	pgfdeclarelayer: memo(function (): Parser<AST.DeclareLayer> {
		return p.arg(p.layerName).to(function (name) {
			return new AST.DeclareLayer(name);
		});
	}),

	// <pgfsetlayers> ::= names:<arg>(<layer-list>) ⇒ AST.SetLayers(names)
	pgfsetlayers: memo(function (): Parser<AST.SetLayers> {
		return p.arg(p.layerList).to(function (names) {
			return new AST.SetLayers(names);
		});
	}),

	// <layer-list> ::= <comma-list>(<layer-name>)
	// (an empty item is skipped, as in <lib-list>)
	layerList: memo(function (): Parser<List<Option<string>>> {
		return commaList(p.layerName);
	}),

	// <lib-name> ::= /[A-Za-z0-9][A-Za-z0-9.]*/
	libName: memo(function (): Parser<string> {
		return regexLit(/^[A-Za-z0-9][A-Za-z0-9.]*/);
	}),

	// ======== 3. statements

	// <stmts> ::= <stmt>*
	stmts: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.stmt);
	}),

	// <stmt> ::= <path-stmt> | <scope-env> | <layer-env> | <foreach-stmt> | <calendar-stmt>
	//          | s:<options-scope>(<stmts>) ⇒ s
	//          | '{' body:<stmts> '}' ⇒ AST.Group(body)
	//          | w'\tikzset' t:<tikzset> ⇒ t | w'\tikzstyle' t:<tikzstyle> ⇒ t | w'\def' d:<def> ⇒ d
	//          | w'\newcommand' d:<newcommand> ⇒ d | w'\renewcommand' d:<newcommand> ⇒ d
	//          | w'\pgfkeysalso' k:<keys-also> ⇒ k
	//          | w'\pgfkeys' k:<pgfkeys> ⇒ k | w'\pgfset' k:<pgfset> ⇒ k | w'\tikzgraphsset' k:<tikzgraphsset> ⇒ k
	//          | <if-stmt>
	//          | w'\breakforeach' ⇒ AST.BreakForeach()
	//          | w'\pgfmathparse' m:<pgfmathparse> ⇒ m | w'\pgfmathsetmacro' m:<pgfmathsetmacro> ⇒ m
	//          | w'\pgfmathsetlengthmacro' m:<pgfmathsetlengthmacro> ⇒ m | w'\pgfmathtruncatemacro' m:<pgfmathtruncatemacro> ⇒ m
	//          | w'\pgfmathprintnumberto' n:<pgfmathprintnumberto> ⇒ n
	//          | w'\colorlet' c:<colorlet> ⇒ c | w'\definecolor' c:<definecolor> ⇒ c
	//          | w'\pgfmathsetseed' s:<pgfmathsetseed> ⇒ s
	//          | w'\tikzmath' m:<tikzmath> ⇒ m
	//          | w'\tikz' p:<tikz> ⇒ AST.PictureStmt(p)
	//          | w'\begin' <arg>(w'tikzpicture') p:<tikzpicture> ⇒ AST.PictureStmt(p)
	//          | w'\tikzgraphforeachcolorednode' f:<tikzgraphforeachcolorednode> ⇒ f
	//          | w'\begin' <arg>(w'tikzfadingfrompicture') f:<tikzfadingfrompicture> ⇒ f
	//          | w'\tikzfading' f:<tikzfading> ⇒ f
	//          | w'\pgfdeclarefading' f:<pgfdeclarefading> ⇒ f
	//          | w'\tikzdeclarepattern' d:<tikzdeclarepattern> ⇒ d
	//          | w'\pgfresetboundingbox' ⇒ AST.ResetBoundingBox()
	//          | <arrow-stmt>
	//          | <font-decl>
	//          | cmd:( w'\makeatletter' | w'\makeatother' | w'\relax' | ';' ) ⇒ AST.Nop(cmd)
	// (a ; that ends no statement is a character of the picture, which TikZ leaves out: Missing character)
	// <stmt> ::= <stmt-in>(<stmts>, <stmts-end>, <path-end>, <if-stmts>, <macro-head>(<stmts>, <stmts-end>))
	stmt: memo(function (): Parser<AST.StmtType> {
		return p.stmtIn(p.stmts, p.stmtsEnd, p.pathEnd, p.ifStmts, () => p.macroHead(p.stmts, p.stmtsEnd));
	}),

	// <stmt-in>(B, E, T, I, H) ::= s:<plain-stmt>(T, I) !stopped ⇒ s | s:<plain-stmt>(T, I) stopped ⇒ AST.OpenStmt(s, B)
	//                            | H
	//     (a statement of a body read by B, whose words E end it, and which ends a path by T: a statement whose reading
	//     stopped at an open call holds B, which reads the statements after the text that the call and the statement
	//     read, AST.OpenStmt; the first two choices are read here as one, the statement once with the mark after it, as
	//     the statement of each level of nested scopes is read once in both. I reads the branches of a conditional, and
	//     H the statements that are no command of the language: a macro statement in a picture (<macro-head>), a macro
	//     statement or a text in the code of a key (<key-other-stmt>); E is that of H)
	stmtIn: memoArg(function (
		B: () => Parser<List<AST.StmtType>>,
		E: () => Parser<string>,
		T: () => Parser<unknown>,
		I: () => Parser<List<AST.StmtType>>,
		H: () => Parser<AST.StmtType>
	): Parser<AST.StmtType> {
		return or(
			p
				.plainStmt(T, I)
				.and(fun(opt(stopped)))
				.to(function (so): AST.StmtType {
					return so.tail.isSome() ? new AST.OpenStmt(so.head, B) : so.head;
				}),
			fun(H())
		);
	}),

	// <macro-head>(B, E) ::= !<font-head> <macro-stmt>(B, E, <stmts-open>)
	//     (a declaration of the font without its arguments is no macro)
	macroHead: memoArg(function (B: () => Parser<List<AST.StmtType>>, E: () => Parser<string>): Parser<AST.StmtType> {
		return not(p.fontHead).andr(fun(p.macroStmt(B, E, p.stmtsOpen)));
	}),

	// <head-call>(E) ::= !( <stmt-word> | '\\' ) name:<cs-name> rest:<stmts-rest>(E) stop    ⇒ { name, rest }
	//     (a control sequence in the place of a statement, and the statements after it as they are written: not a word
	//     that begins another statement (a path too), nor one that ends the statements; the rest ends before the words E
	//     that end the body around: \else and \fi end it only in a branch of a conditional (<if-stmts>), so \iftrue … \fi
	//     elsewhere is the error of \iftrue. The range of the call is that of the name to the end of the rest)
	headCall: memoArg(function (
		E: () => Parser<string>
	): Parser<{readonly name: string; readonly rest: AST.SourceSpan; readonly span: AST.SourceSpan}> {
		return not(or(p.stmtWord(), lit("\\\\")))
			.andr(fun(p.csName().spanned()))
			.and(fun(p.stmtsRest(E).spanned()))
			.andl(stop)
			.to(function ({head, tail}) {
				return {
					name: head.result,
					rest: tail.span,
					span: tail.span.input.span(head.span.trim().start, tail.span.end)
				};
			});
	}),

	// <macro-stmt>(B, E, M) ::= c:<head-call>(E)    ⇒ AST.OpenStmt(AST.MacroStmt(c.name, c.rest, M), B)
	//     (a macro in the place of a statement: the macro reads its arguments from the statements after it
	//     (ExpandStatement), and the rest is read by the rule B of the body around it, <stmts>, <stmts-open>, <if-stmts>
	//     or <math-stmts> (AST.OpenStmt). The tokens that the macro puts are read by the rule M of the statements that
	//     it stands for: <stmts-open> in a picture, <math-stmts> in \tikzmath)
	macroStmt: memoArg(function (
		B: () => Parser<List<AST.StmtType>>,
		E: () => Parser<string>,
		M: () => Parser<List<AST.StmtType>>
	): Parser<AST.OpenStmt> {
		return p.headCall(E).to(function (c) {
			return new AST.OpenStmt(new AST.MacroStmt(c.name, c.rest, c.span, M), B);
		});
	}),

	// <plain-stmt>(T, I): the alternatives of <stmt> but the statements that are no command of the language, where a
	// path ends by T (<path-stmt>(T)) and I reads the branches of a conditional (<if-stmt>(I))
	plainStmt: memoArg(function (T: () => Parser<unknown>, I: () => Parser<List<AST.StmtType>>): Parser<AST.StmtType> {
		return or(
			p.pathStmt(T),
			p.scopeEnv,
			p.scoped,
			p.layerEnv,
			p.foreachStmt,
			p.calendarStmt,
			p.optionsScope(p.stmts).to(function (s): AST.StmtType {
				return s;
			}),
			lit("{")
				.andr(p.stmts)
				.andl(flit("}"))
				.to(function (body) {
					return new AST.Group(body);
				}),
			p.word("\\tikzset").andr(p.tikzset),
			p.word("\\tikzstyle").andr(p.tikzstyle),
			p.word("\\pgfkeysalso").andr(p.keysAlso),
			p.word("\\pgfkeys").andr(p.pgfkeys),
			p.word("\\pgfset").andr(p.pgfset),
			p.word("\\tikzgraphsset").andr(p.tikzgraphsset),
			p.word("\\pgfmathparse").andr(p.pgfmathparse),
			p.word("\\pgfmathsetmacro").andr(p.pgfmathsetmacro),
			p.word("\\pgfmathsetlengthmacro").andr(p.pgfmathsetlengthmacro),
			p.word("\\pgfmathtruncatemacro").andr(p.pgfmathtruncatemacro),
			p.word("\\pgfmathprintnumberto").andr(p.pgfmathprintnumberto),
			...mathStatements(),
			p.ifStmt(I),
			p.word("\\breakforeach").to(function (): AST.StmtType {
				return new AST.BreakForeach();
			}),
			...Object.entries<() => Parser<AST.Def | AST.Let>>(definitionRules).map(([name, rule]) =>
				p.word("\\" + name).andr(rule)
			),
			p.word("\\colorlet").andr(p.colorlet),
			p.word("\\definecolor").andr(p.definecolor),
			p.word("\\pgfmathsetseed").andr(p.pgfmathsetseed),
			p.word("\\tikzmath").andr(p.tikzmath),
			p
				.word("\\tikz")
				.andr(p.tikz)
				.to((pic): AST.StmtType => new AST.PictureStmt(pic)),
			p
				.beginEnd("\\begin", "tikzpicture")
				.andr(p.tikzpicture)
				.to((pic): AST.StmtType => new AST.PictureStmt(pic)),
			p.word("\\tikzgraphforeachcolorednode").andr(p.tikzgraphforeachcolorednode),
			p.word("\\usetikzlibrary").andr(p.usetikzlibrary),
			p.word("\\usepgflibrary").andr(p.usepgflibrary),
			p.word("\\usegdlibrary").andr(p.usegdlibrary),
			p.beginEnd("\\begin", "tikzfadingfrompicture").andr(p.tikzfadingfrompicture),
			p.word("\\tikzfading").andr(p.tikzfading),
			p.word("\\pgfdeclarefading").andr(p.pgfdeclarefading),
			p.word("\\tikzdeclarepattern").andr(p.tikzdeclarepattern),
			p.word("\\datavisualization").andr(p.dvStmt),
			p.word("\\pgfresetboundingbox").to(function (): AST.StmtType {
				return new AST.ResetBoundingBox();
			}),
			p.word("\\pgfdeclarelayer").andr(p.pgfdeclarelayer),
			p.word("\\pgfsetlayers").andr(p.pgfsetlayers),
			p.arrowStmt,
			p.spyStmt,
			p.fontDecl,
			or(p.word("\\makeatletter"), p.word("\\makeatother"), p.word("\\relax"), lit(";")).to(function (cmd) {
				return new AST.Nop(cmd);
			})
		);
	}),

	// <stmts-rest>(E) ::= parts:( <raw-group> | <rest-block> | !E <tex-token> | ~/[^{}\\&]+/ )* ⇒ Join(parts)
	//     (the rest of the statements, as they are written: up to a '}' that closes the group around them, or a word
	//     E that ends them; the blocks inside it are read whole)
	stmtsRest: memoArg(function (E: Lazy<string>): Parser<string> {
		return rep(p.restPart(E)).to(function (parts) {
			return parts.mkString("");
		});
	}),

	// <rest-part>(E) ::= <raw-group> | <rest-block> | !E <tex-token> | ~/[^{}\\&]+/    (a part of <stmts-rest>(E))
	restPart: memoArg(function (E: Lazy<string>): Parser<string> {
		return or(p.rawGroup, p.restBlock, not(E()).andr(p.texToken), regex(/^[^{}\\&]+/));
	}),

	// <stmts-end> ::= /\\end(?![A-Za-z])/ | '\\' | '&'
	//     (the words that end statements: the end of an environment, the end of a row and the separator of the cells
	//     of a matrix)
	stmtsEnd: memo(function (): Parser<string> {
		return or(regex(/^\\end(?![A-Za-z])/), tlit("\\\\"), tlit("&"));
	}),

	// <if-end> ::= /\\(else|fi)(?![A-Za-z])/ | <stmts-end>    (the words that end the statements of a branch of a conditional)
	ifEnd: memo(function (): Parser<string> {
		return or(regex(/^\\(else|fi)(?![A-Za-z])/), p.stmtsEnd());
	}),

	// <rest-block> ::= b:~/\\begin\s*\{[^{}]*\}/ s:<stmts-rest>(<stmts-end>) e:~/\\end\s*\{[^{}]*\}/ ⇒ b + s + e
	//                | i:~/\\(ifnum|ifdim|ifodd)(?![A-Za-z])/ s:<stmts-rest>(<if-end>)
	//                  o:( x:~/\\else(?![A-Za-z])/ t:<stmts-rest>(<if-end>) ⇒ x + t )? f:~/\\fi(?![A-Za-z])/ ⇒ i + s + (o ?? "") + f
	//     (an environment and a conditional in the rest: their words that end statements are theirs; the rest is the
	//     text as written, with the spaces before the words)
	restBlock: memo(function (): Parser<string> {
		return or(
			regex(/^\\begin\s*\{[^{}]*\}/)
				.and(fun(p.stmtsRest(p.stmtsEnd)))
				.and(fun(regex(/^\\end\s*\{[^{}]*\}/)))
				.to(function (x) {
					return x.head.head + x.head.tail + x.tail;
				}),
			regex(/^\\(ifnum|ifdim|ifodd)(?![A-Za-z])/)
				.and(fun(p.stmtsRest(p.ifEnd)))
				.and(
					fun(
						opt(
							regex(/^\\else(?![A-Za-z])/)
								.and(fun(p.stmtsRest(p.ifEnd)))
								.to(function (x) {
									return x.head + x.tail;
								})
						)
					)
				)
				.and(fun(regex(/^\\fi(?![A-Za-z])/)))
				.to(function (x) {
					return x.head.head.head + x.head.head.tail + x.head.tail.getOrElse("") + x.tail;
				})
		);
	}),

	// <spy-stmt> ::= w'\spy' o:<options>? w'on' c:<coord-expr>
	//                 e:( x:<spy-rest> ⇒ AST.ParsedPart(x) | stopped ⇒ AST.AfterCall(<spy-rest>) ) ⇒ AST.Spy(o, c, e)
	//     (\spy of a spy scope: \tikz@lib@spy@parse@opta[#1]on#2in node#3;, tikzlibraryspy.code.tex 70-78; c keeps the
	//     range of the input that it is read from, as the at of a node)
	spyStmt: memo(function (): Parser<AST.StmtType> {
		return p
			.word("\\spy")
			.andr(fun(opt(p.options)))
			.andl(fun(p.word("on")))
			.and(() => p.coordExpr().spanned())
			.and(fun(following(p.spyRest)))
			.to(function (x): AST.StmtType {
				return new AST.Spy(x.head.head, new AST.NodeItem.At(x.head.tail.result, x.head.tail.span), x.tail);
			});
	}),
	// <spy-rest> ::= w'in' w'node' items:<node-items> ';' ⇒ items
	spyRest: memo(function (): Parser<List<AST.NodeItemType>> {
		return p
			.word("in")
			.andr(fun(p.word("node")))
			.andr(p.nodeItems)
			.andl(flit(";"));
	}),

	// <arrow-stmt> ::= cmd:( w'\arrowreversed' | w'\arrow' ) o:<options>? t:<arg>(<raw-text>('')) ⇒ AST.Arrow(cmd, o, t)
	//     (\arrow and \arrowreversed of the code of a mark: \tikz@lib@dec@doarrowhead[#1]#2,
	//     tikzlibrarydecorations.markings.code.tex 13-29)
	arrowStmt: memo(function (): Parser<AST.StmtType> {
		return or(p.word("\\arrowreversed"), p.word("\\arrow"))
			.and(fun(opt(p.options)))
			.and(fun(p.arg(() => p.rawText(""))))
			.to(function (x): AST.StmtType {
				return new AST.Arrow(x.head.head, x.head.tail, x.tail);
			});
	}),

	// <font-head> ::= /\\(Tiny|tiny|…|rm|fontencoding|…|usefont)(?![A-Za-z])/
	//     (the word of a declaration of the font: the sizes of the size commands of MathJax, the declarations of an axis
	//     of the font, and those that select the font, fontArguments)
	fontHead: memo(function (): Parser<string> {
		const names = [
			...TikzConstants.sizeNames,
			...selectionCommands,
			"bfseries",
			"mdseries",
			"itshape",
			"slshape",
			"upshape",
			"scshape",
			"ttfamily",
			"sffamily",
			"rmfamily",
			"normalfont",
			"bf",
			"it",
			"tt",
			"sf",
			"rm"
		];
		return regexLit(new RegExp("^\\\\(" + names.join("|") + ")(?![A-Za-z])"));
	}),

	// <font-name> ::= <written-first>(<text-value>(<table-name>), '') within Arg(<tex-argument>)
	//     (the name of an encoding, a family, a series or a shape in an argument of a declaration of the font)
	fontName: memo(function (): Parser<AST.Captured<AST.Text>> {
		return withinArgument(fun(p.writtenFirst(textRule(p.tableName), "")), p.texArgument);
	}),

	// <font-length> ::= <math-arg> within Arg(<tex-argument>)
	//     (a length in an argument of \fontsize)
	fontLength: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return withinArgument(p.mathArg, p.texArgument);
	}),

	// <font-decl> ::= cmd:<font-head>, and the arguments that FontArity(cmd) counts:
	//                 for 0: ⇒ AST.FontDecl(cmd, simple(cmd))
	//                 for 1: value:<font-name> ⇒ AST.FontDecl(cmd, axis(cmd, value))
	//                 for 2: size:<font-length> skip:<font-length> ⇒ AST.FontDecl(cmd, size(size, skip))
	//                 for 4: encoding:<font-name> family:<font-name> series:<font-name> shape:<font-name>
	//                        ⇒ AST.FontDecl(cmd, use(encoding, family, series, shape))
	fontDecl: memo(function (): Parser<AST.FontDecl> {
		return p.fontHead().into(function (cmd): Parser<AST.FontDecl> {
			switch (fontArity(cmd)) {
				case 0:
					return success(new AST.FontDecl(cmd, {kind: "simple", name: cmd}));
				case 1:
					return p.fontName().to((value) => new AST.FontDecl(cmd, {kind: "axis", name: cmd, value: value}));
				case 2:
					return p
						.fontLength()
						.and(p.fontLength)
						.to((ss) => new AST.FontDecl(cmd, {kind: "size", size: ss.head, skip: ss.tail}));
				case 4:
					return p
						.fontName()
						.and(p.fontName)
						.and(p.fontName)
						.and(p.fontName)
						.to(
							(efss) =>
								new AST.FontDecl(cmd, {
									kind: "use",
									encoding: efss.head.head.head,
									family: efss.head.head.tail,
									series: efss.head.tail,
									shape: efss.tail
								})
						);
			}
		});
	}),

	// <font-value> ::= items:( d:<font-decl> ⇒ Some(d) | !<font-head> <tex-text-item> ⇒ None )* ⇒ items
	//     (the value of node font as TikZJax reads it for the sizes of the node: the declarations of the font, and none
	//     for the rest of the TeX code, which MathJax reads; FontDecls reads the expanded value again by it)
	fontValue: memo(function (): Parser<List<Option<AST.FontDecl>>> {
		return rep(
			or(
				p.fontDecl().to(function (d): Option<AST.FontDecl> {
					return new Option.Some(d);
				}),
				not(p.fontHead)
					.andr(p.texTextItem)
					.to(function (): Option<AST.FontDecl> {
						return Option.empty;
					})
			)
		);
	}),

	// <path-end> ::= ';' | <unended-path>
	//     (the end of a path in a body: <stmts>, <if-stmts>, and the one path of \tikz)
	pathEnd: memo(function (): Parser<unknown> {
		return or(lit(";"), p.unendedPath());
	}),

	// <open-path-end> ::= ';' | !/[\s\S]/ | <unended-path>
	//     (the end of a path in a body whose last path may end without ';', <stmts-open>: ';', or the end of the body,
	//     the end of the text after an open call there, <call-rest>)
	openPathEnd: memo(function (): Parser<unknown> {
		return or(lit(";"), not(regexLit(/^[\s\S]/)), p.unendedPath());
	}),

	// <unended-path> ::= &( <stmt-word> | <stmts-end> | '}' | !/[\s\S]/ ) unended
	//     (a path that a statement, the end of the statements or the end of the body follows without its ';': TikZ
	//     expands a token that is no operation of a path, \tikz@handle, tikz.code.tex 2135-2165, and gives up on the
	//     path when its count of expansions, 100 (\tikz@resetexpandcount, 2129), runs out, \tikz@expand, 2488-2511, with Giving up on this path. Did you forget a semicolon?,
	//     2496; SyntaxError tells it so. It reads nothing and fails)
	unendedPath: memo(function (): Parser<never> {
		return guard(or(p.stmtWord(), p.stmtsEnd(), lit("}"), not(regexLit(/^[\s\S]/)))).andr(unended);
	}),

	// <path-stmt>(T) ::= c:( &<cs-name> ) head:<path-head> elems:<path-elems>
	//                      e:( ';' ⇒ AST.ParsedPart(None) | stopped ⇒ AST.AfterCall(T) | <unended-path> )
	//                    ⇒ AST.PathStmt(c, [...head, ...elems], e)
	//     (c is the command written, \draw, \node, …, which PathStmt names in its error; a path whose reading stopped at
	//     an open call reads its end T, the end of a path in the body around, after the elements read where the call is
	//     used: PathStmt)
	pathStmt: memoArg(function (T: () => Parser<unknown>): Parser<AST.PathStmt> {
		return guard(p.csName)
			.and(p.pathHead)
			.and(p.pathElems)
			.and(
				fun(
					or(
						lit(";").to(function (): AST.PathStmt["end"] {
							return new AST.ParsedPart(none);
						}),
						stopped().to(function (): AST.PathStmt["end"] {
							return new AST.AfterCall(T);
						}),
						p.unendedPath()
					)
				)
			)
			.to(function (chee) {
				const che = chee.head;
				return new AST.PathStmt(che.head.head, che.head.tail.concat(che.tail), chee.tail);
			});
	}),

	// <open-path-stmt> ::= c:( &<cs-name> ) head:<path-head> elems:<path-elems> &( '}' | !/[\s\S]/ )
	//                        ⇒ AST.PathStmt(c, [...head, ...elems], AST.ParsedPart(None))
	//     (the last path without ';' before the '}' of \tikz{…}, or before the end of the text that is read: the body of
	//     a macro statement and the input after it)
	openPathStmt: memo(function (): Parser<AST.PathStmt> {
		return guard(p.csName)
			.and(p.pathHead)
			.and(p.pathElems)
			.andl(fun(guard(or(lit("}"), not(regexLit(/^[\s\S]/))))))
			.to(function (che) {
				return new AST.PathStmt(che.head.head, che.head.tail.concat(che.tail), new AST.ParsedPart(none));
			});
	}),

	// <path-head> ::= w'\path' ⇒ []
	//               | w'\draw' ⇒ [AST.Path.Options(AST.Options(AST.KeyList([Some(AST.KeyItem("draw", None))])))] | …
	//               | w'\node' n:<node-rest> ⇒ [AST.Path.Node(n)] | …
	//               | w'\matrix' n:<node-rest> ⇒ [AST.Path.Node(AST.NodeSpec([⟨[matrix]⟩, ...n.items], n.end))]
	// The commands of the statements are expanded, as TikZ defines them (tikz.code.tex 1951-1977), into the elements
	// of a \path: \draw is \path[draw], \node is \path node, \matrix is \path node[matrix], … (section 3).
	pathHead: memo(function (): Parser<List<AST.PathElemType>> {
		// (the options that an expansion writes, \draw is \path[draw]: the keys made directly, ⟪[draw]⟫)
		var implicit = function (cmd: string, keys: AST.KeyList): Parser<List<AST.PathElemType>> {
			return p.word(cmd).to(function () {
				return List.empty.prepend<AST.PathElemType>(new AST.Path.Options(new AST.Options(keys)));
			});
		};
		var one = function <T>(
			cmd: string,
			rest: () => Parser<T>,
			make: (r: T) => AST.PathElemType
		): Parser<List<AST.PathElemType>> {
			return p
				.word(cmd)
				.andr(rest)
				.to(function (r) {
					return List.empty.prepend<AST.PathElemType>(make(r));
				});
		};
		return or(
			p.word("\\path").to(function (): List<AST.PathElemType> {
				return List.empty;
			}),
			implicit("\\draw", AST.keyList(AST.keyItem("draw"))),
			implicit("\\fill", AST.keyList(AST.keyItem("fill"))),
			implicit("\\filldraw", AST.keyList(AST.keyItem("fill"), AST.keyItem("draw"))),
			implicit("\\shade", AST.keyList(AST.keyItem("shade"))),
			implicit("\\shadedraw", AST.keyList(AST.keyItem("shade"), AST.keyItem("draw"))),
			implicit("\\pattern", AST.keyList(AST.keyItem("pattern"))),
			implicit("\\clip", AST.keyList(AST.keyItem("clip"))),
			implicit("\\useasboundingbox", AST.keyList(AST.keyItem("use as bounding box"))),
			one("\\node", p.nodeElem, function (n: AST.PathElemType) {
				return n;
			}),
			one("\\coordinate", p.coordinateRest, function (n: AST.NodeSpec) {
				return new AST.Path.Node(n);
			}),
			one("\\matrix", p.nodeRest, function (n: AST.NodeSpec) {
				return new AST.Path.Node(
					new AST.NodeSpec(
						n.items.prepend<AST.NodeItemType>(new AST.Options(AST.keyList(AST.keyItem("matrix")))),
						n.end
					)
				);
			}),
			one("\\pic", p.picLabel, function (pic: AST.PathElemType) {
				return pic;
			}),
			// (\chainin (n) [o] is \path[late options={name=n, on chain, every chain in/.try, o}]:
			// tikzlibrarychains.code.tex 197-198)
			one("\\chainin", p.chainIn, function (e: AST.PathElemType) {
				return e;
			}),
			one("\\graph", p.graphRest, function (g: AST.Graph) {
				return new AST.Path.Graph(g);
			})
		);
	}),

	// <scope-env> ::= w'\begin' <arg>(w'scope') opts:<animated-options> body:<stmts> w'\end' <arg>(w'scope')
	scopeEnv: memo(function (): Parser<AST.Scope> {
		return p
			.beginEnd("\\begin", "scope")
			.andr(p.animatedOptions)
			.and(p.stmts)
			.andl(fun(p.beginEnd("\\end", "scope")))
			.to(function (ob) {
				return new AST.Scope(ob.head, ob.tail);
			});
	}),

	// <scoped> ::= w'\scoped' opts:<animated-options> body:<tikz-body>    ⇒ AST.Scope(opts, body)
	// (\scoped[o] is the scope environment, as TikZ defines it: tikz.code.tex 1870-1892; its body is read as that of
	// \tikz: in braces, the last path can end without ; (\tikz@auto@end@pathtrue, 1872))
	scoped: memo(function (): Parser<AST.Scope> {
		return p
			.word("\\scoped")
			.andr(p.animatedOptions)
			.and(p.tikzBody)
			.to(function (ob) {
				return new AST.Scope(ob.head, ob.tail);
			});
	}),

	// <layer-env> ::= w'\begin' <arg>(w'pgfonlayer') layer:<arg>(<layer-name>) body:<stmts>
	//                 w'\end' <arg>(w'pgfonlayer')
	//     (the name of the layer is an undelimited argument: \pgfonlayer#1, pgfcorelayers.code.tex 83)
	layerEnv: memo(function (): Parser<AST.Layer> {
		return p
			.beginEnd("\\begin", "pgfonlayer")
			.andr(fun(p.arg(p.layerName)))
			.and(p.stmts)
			.andl(fun(p.beginEnd("\\end", "pgfonlayer")))
			.to(function (lb) {
				return new AST.Layer(lb.head, lb.tail);
			});
	}),

	/** w'\begin' <arg>(w'name') (and w'\end' …) */
	beginEnd: function (cmd: string, name: string): Parser<string> {
		return p.environmentDelimiter(cmd + " " + name);
	},

	/**
	 * w'\begin' <arg>(w'name') for "\\begin name" (and \end): the name of the environment is the undelimited argument of
	 * \begin and \end of LaTeX
	 */
	environmentDelimiter: memoArg(function (cmdAndName: string): Parser<string> {
		var cn = cmdAndName.split(" ");
		return p.word(cn[0]).andl(fun(p.arg(fun(p.word(cn[1])))));
	}),

	// <layer-name> ::= /[A-Za-z0-9]+( [A-Za-z0-9]+)*/
	// (words joined by one space, as background layer: PGF finds the box of the name as it is written,
	// pgfcorelayers.code.tex 24, 84; no macro)
	layerName: memo(function (): Parser<string> {
		return regexLit(/^[A-Za-z0-9]+( [A-Za-z0-9]+)*/);
	}),

	// <tikzset> ::= keys:<arg>(<keylist>('')) ⇒ AST.TikzSet(keys)
	tikzset: memo(function (): Parser<AST.TikzSet> {
		return p
			.arg(() => p.keylist(""))
			.to(function (keys) {
				return new AST.TikzSet(keys);
			});
	}),

	// <keys-also> ::= keys:<arg>(<keylist>('')) ⇒ AST.KeysAlso(keys)    (\pgfkeysalso: the keys under the path now)
	keysAlso: memo(function (): Parser<AST.KeysAlso> {
		return p
			.arg(() => p.keylist(""))
			.to(function (keys) {
				return new AST.KeysAlso(keys);
			});
	}),

	// <pgfkeys> ::= keys:<arg>(<keylist>('')) ⇒ AST.PgfKeys(None, keys)    (\pgfkeys: under the root, pgfkeys.code.tex 352-356)
	pgfkeys: memo(function (): Parser<AST.PgfKeys> {
		return p
			.arg(() => p.keylist(""))
			.to(function (keys) {
				return new AST.PgfKeys(none, keys);
			});
	}),

	// <pgfset> ::= keys:<arg>(<keylist>('')) ⇒ AST.PgfKeys(Some("/pgf"), keys)    (pgfsys.code.tex 20)
	pgfset: memo(function (): Parser<AST.PgfKeys> {
		return p
			.arg(() => p.keylist(""))
			.to(function (keys) {
				return new AST.PgfKeys(some("/pgf"), keys);
			});
	}),

	// <tikzgraphsset> ::= keys:<arg>(<keylist>('')) ⇒ AST.PgfKeys(Some("/tikz/graphs"), keys)
	//     (\pgfqkeys{/tikz/graphs}: tikzlibrarygraphs.code.tex 18)
	tikzgraphsset: memo(function (): Parser<AST.PgfKeys> {
		return p
			.arg(() => p.keylist(""))
			.to(function (keys) {
				return new AST.PgfKeys(some("/tikz/graphs"), keys);
			});
	}),

	// <pgfmathparse> ::= e:<arg>(<math-arg>) ⇒ AST.MathSet("pgfmathparse", None, e)
	pgfmathparse: memo(function (): Parser<AST.MathSet> {
		return p.arg(p.mathArg).to(function (e) {
			return new AST.MathSet("pgfmathparse", none, e);
		});
	}),

	// <pgfmathsetmacro> ::= m:<braced-macro-name> e:<arg>(<math-arg>) ⇒ AST.MathSet("pgfmathsetmacro", Some(m), e)
	pgfmathsetmacro: memo(function (): Parser<AST.MathSet> {
		return mathSet("pgfmathsetmacro");
	}),

	// <pgfmathsetlengthmacro> ::= m:<braced-macro-name> e:<arg>(<math-arg>) ⇒ AST.MathSet("pgfmathsetlengthmacro", Some(m), e)
	pgfmathsetlengthmacro: memo(function (): Parser<AST.MathSet> {
		return mathSet("pgfmathsetlengthmacro");
	}),

	// <pgfmathtruncatemacro> ::= m:<braced-macro-name> e:<arg>(<math-arg>) ⇒ AST.MathSet("pgfmathtruncatemacro", Some(m), e)
	pgfmathtruncatemacro: memo(function (): Parser<AST.MathSet> {
		return mathSet("pgfmathtruncatemacro");
	}),

	// <pgfmathprintnumberto> ::= o:<options>? e:<arg>(<math-arg>) m:<braced-macro-name> ⇒ AST.PrintNumberTo(o, e, m)
	//     (\pgfmathprintnumberto, pgfmathfloat.code.tex 1668-1698)
	pgfmathprintnumberto: memo(function (): Parser<AST.PrintNumberTo> {
		return opt(p.options)
			.and(fun(p.arg(p.mathArg)))
			.and(p.bracedMacroName)
			.to(function (oem) {
				return new AST.PrintNumberTo(oem.head.head, oem.head.tail, oem.tail);
			});
	}),

	// <math-arg> ::= <capture>(<x-full>, <written-text>(''))
	//     (the expression of a command of pgfmath, read when the picture is read; with a macro, a written value)
	mathArg: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return p.capture(p.xFull, p.writtenText(""));
	}),

	// <braced-macro-name> ::= <arg>(<macro-name>) | <macro-name>
	//     (the name of a macro that may be in braces: the macro that \newcommand or a command of pgfmath defines)
	bracedMacroName: memo(function (): Parser<string> {
		return or(p.arg(p.macroName), p.macroName());
	}),

	// <if-stmt>(I) ::= cond:<if-cond> yes:I ( w'\else' no:I )? w'\fi' ⇒ AST.If(cond, yes, no ?? [])
	//     (I reads the statements of a branch: <if-stmts>, and <key-if-stmts> in the code of a key)
	ifStmt: memoArg(function (I: () => Parser<List<AST.StmtType>>): Parser<AST.If> {
		return p
			.ifCond()
			.and(I)
			.and(fun(opt(p.word("\\else").andr(I))))
			.andl(fun(p.word("\\fi")))
			.to(function (x) {
				return new AST.If(x.head.head, x.head.tail, x.tail.getOrElse(List.empty));
			});
	}),

	// <if-cond> ::= w'\ifnum' a:<tex-number> rel:/[<=>]/ b:<tex-number> ⇒ AST.Compare("ifnum", a, rel, b)
	//             | w'\ifdim' a:<tex-length> rel:/[<=>]/ b:<tex-length> ⇒ AST.Compare("ifdim", a, rel, b)
	//             | w'\ifodd' a:<tex-number> ⇒ AST.Odd(a)
	//     (the conditions of TeX: \ifnum compares numbers, \ifdim lengths, and \ifodd tells whether a number is odd)
	ifCond: memo(function (): Parser<AST.IfCondType> {
		var compare = function (
			w: Parser<string>,
			command: string,
			V: () => Parser<AST.Captured<AST.Expr>>
		): Parser<AST.IfCondType> {
			return w
				.andr(V)
				.and(fun(regexLit(/^[<=>]/)))
				.and(V)
				.to(function (x): AST.IfCondType {
					return new AST.Compare(command, x.head.head, x.head.tail, x.tail);
				});
		};
		return or(
			fun(compare(p.word("\\ifnum"), "ifnum", p.texNumber)),
			fun(compare(p.word("\\ifdim"), "ifdim", p.texLength)),
			p
				.word("\\ifodd")
				.andr(p.texNumber)
				.to(function (a): AST.IfCondType {
					return new AST.Odd(a);
				})
		);
	}),

	// <if-stmts> ::= <stmt-in>(<if-stmts>, <if-end>, <path-end>, <if-stmts>, <macro-head>(<if-stmts>, <if-end>))*
	//     (the statements of a branch of a conditional: those of <stmts>, where the rest of a macro statement ends
	//     before \else and \fi too)
	ifStmts: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.stmtIn(p.ifStmts, p.ifEnd, p.pathEnd, p.ifStmts, () => p.macroHead(p.ifStmts, p.ifEnd)));
	}),

	// <tex-number> ::= &<tex-number-text> <capture>(<if-value>, <tex-number-text>) | <if-value>
	// <tex-length> ::= &<tex-length-text> <capture>(<if-value>, <tex-length-text>) | <if-value>
	//     (the values of a comparison: an expression without the operators of the comparisons (a ends before the
	//     comparison, b before the statements after it), or a macro written as TeX writes numbers and lengths, a written
	//     value read where the condition is evaluated)
	texNumber: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return or(guard(p.texNumberText).andr(fun(p.capture(p.ifValue, p.texNumberText()))), p.ifValue);
	}),
	texLength: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return or(guard(p.texLengthText).andr(fun(p.capture(p.ifValue, p.texLengthText()))), p.ifValue);
	}),

	// <if-value> ::= <whole>(<if-terms>)
	ifValue: memo(function (): Parser<AST.Expr> {
		return p.whole(p.ifTerms);
	}),

	// <if-terms> ::= <x-chain>(<x-term>, <x-arith>)
	//     (an expression of terms joined by the arithmetic operators only: no comparison, no logic, no ?:)
	ifTerms: memo(function (): Parser<AST.Terms> {
		return p.xChain(p.xTerm, p.xArith);
	}),

	// <tikzstyle> ::= name:<arg>(<raw-text>('')) defval:<bracket-text>? add:'+'? '=' keys:<bracket-text>
	//                   ⇒ AST.TikzStyle(name, defval, add, keys)
	//               | name:<raw-text>('=') '=' keys:<bracket-text> ⇒ AST.TikzStyle(name, None, None, keys)
	tikzstyle: memo(function (): Parser<AST.TikzStyle> {
		return or(
			p
				.arg(fun(textRange(p.rawText(""))))
				.and(fun(opt(p.bracketText)))
				.and(fun(opt("+")))
				.andl(flit("="))
				.and(p.bracketText)
				.to(function (ndak) {
					return new AST.TikzStyle(ndak.head.head.head, ndak.head.head.tail, ndak.head.tail, ndak.tail);
				}),
			textRange(p.rawText("="))
				.andl(flit("="))
				.and(p.bracketText)
				.to(function (nk) {
					return new AST.TikzStyle(nk.head, none, none, nk.tail);
				})
		);
	}),

	// <bracket-text> ::= '[' t:<argument>(<raw-text>('')) within <raw-text>(']') ~']'    ⇒ t
	// (the text of a delimited argument […#1] that is kept as written: \tikz@style@parseA#1#2=#3[#4], tikz.code.tex
	// 1527; its range is cut as that of <options>. TikzStyle gives it as the value of an item, whose spaces ItemValue
	// takes off)
	bracketText: memo(function (): Parser<AST.SourceSpan> {
		return lit("[")
			.andr(fun(withinRange(ruleOf<AST.SourceSpan>(p.argument, fun(textRange(p.rawText("")))), () => p.rawText("]"))))
			.andl(ftlit("]"));
	}),

	// <def> ::= cs:<cs-name> params:/(?:\\[\s\S]|[^{}%\\])*/ '{' body:<tex-text> ~'}' ⇒ AST.Def(cs, params, body, "def", None)
	//     (the parameter text: #1 to #9 and the tokens that delimit them, up to the first { (a control symbol \{, \}
	//     is no brace: ParameterTextTokens); the spaces after the name are not tokens)
	def: memo(function (): Parser<AST.Def> {
		return p.macroDef("def");
	}),
	// <edef> ::= … ⇒ AST.Def(cs, params, body, "edef", None) (\edef expands the body when it defines the macro)
	edef: memo(function (): Parser<AST.Def> {
		return p.macroDef("edef");
	}),
	// <let> ::= cs:<cs-name> '='? to:<cs-name> ⇒ AST.Let(cs, to)
	letMacro: memo(function (): Parser<AST.Let> {
		return p
			.csName()
			.andl(fun(opt(lit("="))))
			.and(p.csName)
			.to(function (ct) {
				return new AST.Let(ct.head, ct.tail);
			});
	}),
	// <newcommand> ::= cs:<braced-macro-name> '[' !'0' p:<arg-count> ']' '[' d:<raw-text>(']') ']' body:<arg>(<tex-text>)
	//                    ⇒ AST.Def(cs, p, body, "def", Some(d))
	//                | cs:<braced-macro-name> params:( '[' p:<arg-count> ']' ⇒ p )? body:<arg>(<tex-text>)
	//                    ⇒ AST.Def(cs, params ?? "", body, "def", None)
	//     (\newcommand and \renewcommand, on the page and in a picture: the \def with the arguments #1 to #k; d is the
	//     default of the first argument, which is written in [ ] where the macro is used, as LaTeX has it; with a
	//     default, k is 1 to 9: LaTeX stops on [0][d], latex.ltx 1264-1278)
	newcommand: memo(function (): Parser<AST.Def> {
		var count = lit("[").andr(p.argCount).andl(flit("]"));
		var countOfDefault = lit("[")
			.andl(fun(not(lit("0"))))
			.andr(p.argCount)
			.andl(flit("]"));
		var body = p.arg(p.texText);
		return or(
			p
				.bracedMacroName()
				.and(fun(countOfDefault))
				.andl(flit("["))
				.and(fun(textRange(p.rawText("]"))))
				.andl(flit("]"))
				.and(fun(body))
				.to(function (cpdb) {
					return new AST.Def(cpdb.head.head.head, cpdb.head.head.tail, cpdb.tail, "def", some(cpdb.head.tail));
				}),
			p
				.bracedMacroName()
				.and(fun(opt(count)))
				.and(fun(body))
				.to(function (cpb) {
					return new AST.Def(cpb.head.head, cpb.head.tail.getOrElse(""), cpb.tail, "def", none);
				})
		);
	}),

	// <arg-count> ::= '0' ⇒ "" | '1' ⇒ "#1" | '2' ⇒ "#1#2" | … | '9' ⇒ "#1#2#3#4#5#6#7#8#9"
	//     (the count k of the arguments, as the parameter text #1…#k of \def)
	argCount: memo(function (): Parser<string> {
		return regexLit(/^[0-9]/).to(function (k) {
			var params = "";
			for (var i = 1; i <= Number(k); i++) {
				params += "#" + i;
			}
			return params;
		});
	}),

	macroDef: function (command: "def" | "edef"): Parser<AST.Def> {
		return p
			.csName()
			.and(fun(regexLit(/^(?:\\[\s\S]|[^{}%\\])*/)))
			.andl(flit("{"))
			.and(p.texText)
			.andl(ftlit("}"))
			.to(function (cpb) {
				return new AST.Def(cpb.head.head, cpb.head.tail, cpb.tail, command, none);
			});
	},

	// <colorlet> ::= name:<arg>(<color-name>) color:<arg>(<capture>(<color-expr>, <written-text>(''))) ⇒ AST.ColorLet(name, color)
	//     (a color expression with a macro is a written value)
	colorlet: memo(function (): Parser<AST.ColorLet> {
		return p
			.arg(p.colorName)
			.and(fun(p.arg(fun(p.capture(p.colorExpr, p.writtenText(""))))))
			.to(function (nc) {
				return new AST.ColorLet(nc.head, nc.tail);
			});
	}),

	// <definecolor> ::= name:<arg>(<color-name>) c:<model-color>('{', '}')    ⇒ AST.DefineColor(name, c)
	definecolor: memo(function (): Parser<AST.DefineColor> {
		return p
			.arg(p.colorName)
			.and(fun(p.modelColor("{", "}")))
			.to(function (nc) {
				return new AST.DefineColor(nc.head, nc.tail);
			});
	}),

	// <model-color>(O, C) ::= O model:w'HTML' C hex:<arg>(/[0-9A-Fa-f]{6}/)    ⇒ AST.HtmlColor(hex)
	//                       | O model:( w'rgb' | w'RGB' ) C
	//                         cs:<arg>(( r:<color-arg>(',') ',' g:<color-arg>(',') ',' b:<color-arg>('') ⇒ [r, g, b] ))
	//                           ⇒ AST.ModelColor(model, cs)
	//                       | O model:w'cmyk' C
	//                         cs:<arg>(( c:<color-arg>(',') ',' m:<color-arg>(',') ',' y:<color-arg>(',') ',' k:<color-arg>('') ⇒ [c, m, y, k] ))
	//                           ⇒ AST.ModelColor(model, cs)
	//                       | O model:w'gray' C g:<arg>(<color-arg>(''))    ⇒ AST.ModelColor(model, [g])
	//                       | O model:w'named' C n:<arg>(<color-name>)    ⇒ AST.NamedColor(n)
	//     (a color in a model, the model between O and C: {model} of \definecolor, [model] of a color command of a node
	//     text (ColorCommand); n is a name of the table of the colors of the color package of MathJax (chapter 39))
	modelColor: memoArg(function (O: string, C: string): Parser<AST.DefinedColorType> {
		var head = function <M extends string>(model: () => Parser<M>): Parser<M> {
			return lit(O).andr(model).andl(flit(C));
		};
		// (the word of a model, as its literal type)
		var model = function <M extends string>(m: M): () => Parser<M> {
			return fun(
				p.word(m).to(function (): M {
					return m;
				})
			);
		};
		// (the n values of a color model, separated by commas)
		var values = function (n: number): Parser<List<AST.Captured<AST.Expr>>> {
			var q: Parser<List<AST.Captured<AST.Expr>>> = p.colorArg(n > 1 ? "," : "").to(function (e) {
				return List.empty.prepend(e);
			});
			for (var i = 1; i < n; i++) {
				q = q
					.andl(flit(","))
					.and(fun(p.colorArg(i < n - 1 ? "," : "")))
					.to(function (le) {
						return le.head.append(le.tail);
					});
			}
			return q;
		};
		return or(
			head(model("HTML"))
				.and(fun(p.arg(fun(regexLit(/^[0-9A-Fa-f]{6}/)))))
				.to(function (nh): AST.DefinedColorType {
					return new AST.HtmlColor(nh.tail);
				}),
			head(fun(or(model("rgb"), model("RGB"))))
				.and(fun(p.arg(fun(values(3)))))
				.to(function (nv): AST.DefinedColorType {
					return new AST.ModelColor(nv.head, nv.tail);
				}),
			head(model("cmyk"))
				.and(fun(p.arg(fun(values(4)))))
				.to(function (nv): AST.DefinedColorType {
					return new AST.ModelColor(nv.head, nv.tail);
				}),
			head(model("gray"))
				.and(fun(p.arg(fun(values(1)))))
				.to(function (nv): AST.DefinedColorType {
					return new AST.ModelColor(nv.head, nv.tail);
				}),
			head(model("named"))
				.and(fun(p.arg(p.colorName)))
				.to(function (nn): AST.DefinedColorType {
					return new AST.NamedColor(nn.tail);
				})
		);
	}),

	// <color-arg>(S) ::= <capture>(<x-full>, <written-text>(S))
	//     (a component of a color, before a character of S or '}': with a macro, a written value)
	colorArg: memoArg(function (S: string): Parser<AST.Captured<AST.Expr>> {
		return p.capture(p.xFull, p.writtenText(S));
	}),

	// <pgfmathsetseed> ::= e:<arg>(<math-arg>) ⇒ AST.SetSeed(e)
	pgfmathsetseed: memo(function (): Parser<AST.SetSeed> {
		return p.arg(p.mathArg).to(function (e) {
			return new AST.SetSeed(e);
		});
	}),

	// <pgfmath-command> ::= w:<math-command-word0> ⇒ AST.MathCommand(w, [])
	//                     | w:<math-command-word1> a:<arg>(<math-list-arg>) ⇒ AST.MathCommand(w, [a])
	//                     | w:<math-command-word2> a:<arg>(<math-list-arg>) b:<arg>(<math-list-arg>) ⇒ AST.MathCommand(w, [a, b])
	//                     | w:<math-command-word3> a:<arg>(<math-list-arg>) b:<arg>(<math-list-arg>) c:<arg>(<math-list-arg>)
	//                         ⇒ AST.MathCommand(w, [a, b, c])
	//     (the command form of a function of the table: its words by the counts of their arguments in braces, the
	//     column of the table of section 23, which the rules of the words read without the state)
	pgfmathCommand: memo(function (): Parser<AST.MathCommand> {
		var command = function (n: number): Parser<AST.MathCommand> {
			return mathCommandWords(n)
				.and(fun(mathCommandArgs(n)))
				.to(function (wa) {
					return new AST.MathCommand(wa.head, wa.tail);
				});
		};
		return or(command(0), command(1), command(2), command(3));
	}),

	// <math-command-after0>(N) ::= ε ⇒ AST.MathCommand(N, [])
	// <math-command-after1>(N) ::= a:<arg>(<math-list-arg>) ⇒ AST.MathCommand(N, [a])
	// <math-command-after2>(N) ::= a:<arg>(<math-list-arg>) b:<arg>(<math-list-arg>) ⇒ AST.MathCommand(N, [a, b])
	// <math-command-after3>(N) ::= a:<arg>(<math-list-arg>) b:<arg>(<math-list-arg>) c:<arg>(<math-list-arg>)
	//                                ⇒ AST.MathCommand(N, [a, b, c])
	//     (the arguments of the command form N (its control sequence), read after its name where the page and the
	//     texts of the nodes read it: commandRules, the same as <pgfmath-command>; the rule of the count of its
	//     arguments in braces, mathCommandAfter)
	mathCommandAfter0: memoArg((N: string) => mathCommandAfter(N, 0)),
	mathCommandAfter1: memoArg((N: string) => mathCommandAfter(N, 1)),
	mathCommandAfter2: memoArg((N: string) => mathCommandAfter(N, 2)),
	mathCommandAfter3: memoArg((N: string) => mathCommandAfter(N, 3)),

	// <math-list-arg> ::= <capture>(<math-list>, <written-text>(''))
	//     (an argument of the command form of a function: a comma list of expressions, which pgfmath parses as one
	//     expression, pgfmathfunctions.code.tex 70-73; with a macro, a written value)
	mathListArg: memo(function (): Parser<AST.Captured<AST.Items<AST.Expr>>> {
		return p.capture(p.mathList, p.writtenText(""));
	}),

	// <math-list> ::= es:<x-args> ⇒ AST.Items(es) | ε ⇒ AST.Items([])
	mathList: memo(function (): Parser<AST.Items<AST.Expr>> {
		var none: List<AST.Expr> = List.empty;
		return or(p.xArgs, fun(success(none))).to(function (es) {
			return new AST.Items(es);
		});
	}),

	// <pgfmathbasetodec> ::= m:<braced-macro-name> d:<arg>(<base-digits>) b:<arg>(<math-arg>)
	//                          ⇒ AST.BaseCommand("basetodec", Some(m), [d], [b])
	pgfmathbasetodec: memo(function (): Parser<AST.BaseCommand> {
		return baseCommand("basetodec", 1, 1);
	}),

	// <pgfmathdectobase> ::= m:<braced-macro-name> n:<arg>(<math-arg>) b:<arg>(<math-arg>)
	//                          ⇒ AST.BaseCommand("dectobase", Some(m), [], [n, b])
	pgfmathdectobase: memo(function (): Parser<AST.BaseCommand> {
		return baseCommand("dectobase", 0, 2);
	}),

	// <pgfmathdectoBase> ::= m:<braced-macro-name> n:<arg>(<math-arg>) b:<arg>(<math-arg>)
	//                          ⇒ AST.BaseCommand("dectoBase", Some(m), [], [n, b])
	pgfmathdectoBase: memo(function (): Parser<AST.BaseCommand> {
		return baseCommand("dectoBase", 0, 2);
	}),

	// <pgfmathbasetobase> ::= m:<braced-macro-name> d:<arg>(<base-digits>) b:<arg>(<math-arg>) c:<arg>(<math-arg>)
	//                           ⇒ AST.BaseCommand("basetobase", Some(m), [d], [b, c])
	pgfmathbasetobase: memo(function (): Parser<AST.BaseCommand> {
		return baseCommand("basetobase", 1, 2);
	}),

	// <pgfmathbasetoBase> ::= m:<braced-macro-name> d:<arg>(<base-digits>) b:<arg>(<math-arg>) c:<arg>(<math-arg>)
	//                           ⇒ AST.BaseCommand("basetoBase", Some(m), [d], [b, c])
	pgfmathbasetoBase: memo(function (): Parser<AST.BaseCommand> {
		return baseCommand("basetoBase", 1, 2);
	}),

	// <pgfmathtodigitlist> ::= m:<braced-macro-name> d:<arg>(<base-digits>) ⇒ AST.BaseCommand("todigitlist", Some(m), [d], [])
	pgfmathtodigitlist: memo(function (): Parser<AST.BaseCommand> {
		return baseCommand("todigitlist", 1, 0);
	}),

	// <base-digits> ::= <written-first>(<base-digits-text>, '')
	//     (the digits of a number in a base, as written: the characters that pgfmath looks at one by one,
	//     pgfmathfunctions.base.code.tex 68-118, 311-326; with a macro, a written value, expanded where it is used)
	baseDigits: memo(function (): Parser<AST.Captured<AST.Digits>> {
		return p.writtenFirst(p.baseDigitsText, "");
	}),

	// <base-digits-text> ::= ~/\s*/ ds:<base-digit>+ ⇒ AST.Digits(ds)
	baseDigitsText: memo(function (): Parser<AST.Digits> {
		return regex(/^\s*/)
			.andr(fun(rep1(p.baseDigit)))
			.to((ds) => new AST.Digits(ds));
	}),

	// <base-digit> ::= t:~/[0-9A-Za-z.]/ ⇒ AST.Digit(t)
	baseDigit: memo(function (): Parser<AST.Digit> {
		return regex(/^[0-9A-Za-z.]/).to((t) => new AST.Digit(UserText.of(t)));
	}),

	// <pgfmathsetbasenumberlength> ::= n:<arg>(<math-arg>) ⇒ AST.SetBaseNumberLength(n)
	pgfmathsetbasenumberlength: memo(function (): Parser<AST.SetBaseNumberLength> {
		return p.arg(p.mathArg).to(function (n) {
			return new AST.SetBaseNumberLength(n);
		});
	}),

	// <pgfmathrandominteger> ::= m:<braced-macro-name> a:<arg>(<math-arg>) b:<arg>(<math-arg>) ⇒ AST.RandomInteger(Some(m), a, b)
	pgfmathrandominteger: memo(function (): Parser<AST.RandomInteger> {
		return p
			.bracedMacroName()
			.and(fun(p.arg(p.mathArg)))
			.and(fun(p.arg(p.mathArg)))
			.to(function (mab) {
				return new AST.RandomInteger(some(mab.head.head), mab.head.tail, mab.tail);
			});
	}),

	// <pgfmathdeclarerandomlist> ::= n:<arg>(<list-name>) items:<arg>(<arg>(<tex-text>)+)
	//                                  ⇒ AST.DeclareRandomList(n, items)
	//     (the items as written, each an undelimited argument, which the macro of \pgfmathrandomitem gets:
	//     \pgfmath@scanrandomlist#1, pgfmathfunctions.random.code.tex 215-234, \gdef without expansion)
	pgfmathdeclarerandomlist: memo(function (): Parser<AST.DeclareRandomList> {
		return p
			.arg(p.listName)
			.and(fun(p.arg(fun(rep1(fun(p.arg(p.texText)))))))
			.to(function (ni) {
				return new AST.DeclareRandomList(ni.head, ni.tail);
			});
	}),

	// <pgfmathrandomitem> ::= m:<braced-macro-name> n:<arg>(<list-name>) ⇒ AST.RandomItem(Some(m), n)
	pgfmathrandomitem: memo(function (): Parser<AST.RandomItem> {
		return p
			.bracedMacroName()
			.and(fun(p.arg(p.listName)))
			.to(function (mn) {
				return new AST.RandomItem(some(mn.head), mn.tail);
			});
	}),

	// <list-name> ::= <written-first>(<list-name-text>, '')
	//     (the name of a random list: with a macro, a written value, expanded where it is used, as TikZ looks the list up
	//     by \csname, pgfmathfunctions.random.code.tex 227, 243)
	listName: memo(function (): Parser<AST.Captured<AST.Text<UserText>>> {
		return p.writtenFirst(p.listNameText, "");
	}),

	// <list-name-text> ::= <text-value>(~/[^{}\\]+/)
	listNameText: memo(function (): Parser<AST.Text<UserText>> {
		return p.textValue(() => regex(/^[^{}\\]+/).to(UserText.of));
	}),

	// ======== 4. paths

	// <path-elems> ::= es:( o:<anim-options> ⇒ AST.Path.Options(o) | <path-elem> )*    ⇒ es
	// (an animation spec between the elements is [animate=…] in TikZ, \tikz@colon@char, tikz.code.tex 2636-2638)
	pathElems: memo(function (): Parser<List<AST.PathElemType>> {
		return rep(
			or(
				p.animOptions().to((o): AST.PathElemType => new AST.Path.Options(o)),
				p.pathElem
			)
		);
	}),

	// <open-call>(R) ::= n:<lone-cs> rest:<call-rest> stop ⇒ AST.OpenCall(n, rest, R, "place")
	//     (a macro at an open place, where its definition decides how much of the text after it is an argument: the
	//     reading stops there, and holds the name and the text after it to the end of the reading, which the levels
	//     around read where the value is used (ReadCall, OpenRest); in the stage of reading again, ReadRequired, it reads
	//     nothing: the text there is expanded already)
	openCall: memoArg(function <T>(R: () => Parser<T>): Parser<AST.OpenCall<T>> {
		return staged(called(R, "place"), Parsers.failure("an open call read again"));
	}),

	// <complete>(R) ::= r:R !stopped ⇒ r
	//     (a value that R reads without stopping at an open call: TryReadKeyValue)
	complete: memoArg(function <T>(R: () => Parser<T>): Parser<T> {
		return Parsers.lazyParser(R)().andl(fun(not(stopped)));
	}),

	// <whole-call>(R) ::= n:<lone-cs> rest:<call-rest> stop ⇒ AST.OpenCall(n, rest, R, "whole value")
	//     (the whole value of a key that begins with a macro, whatever its rule R reads first: TryReadKeyValue; where
	//     the value is used, the definition decides whether the call takes all of it, ReadWholeMacro)
	wholeCall: memoArg(function <T>(R: () => Parser<T>): Parser<AST.OpenCall<T>> {
		return called(R, "whole value");
	}),

	// <call-rest> ::= <stmts-rest>(<if-end>)
	//     (the text after an open call to the end of the reading: to a '}' that closes the group around it, to a word that
	//     ends the statements, or to the end of the text read)
	callRest: memo(function (): Parser<AST.SourceSpan> {
		// (the parts of the text after a call end where the text after any of them ends, which is kept for each of them:
		// the texts after the calls of one reading are scanned once, not once for each call)
		return new Parsers.Parser<AST.SourceSpan>(function (input) {
			const ends = callRestEnds.get(input.input) ?? new Map<string, number>();
			callRestEnds.set(input.input, ends);
			const key = (at: number): string => input.end + ":" + at;
			let e = ends.get(key(input.offset));
			if (e === undefined) {
				const starts: number[] = [];
				let at = input;
				for (;;) {
					starts.push(at.offset);
					const r = p.restPart(p.ifEnd).apply(at);
					if (!r.successful || r.next.offset === at.offset) {
						break;
					}
					at = r.next;
				}
				e = at.offset;
				for (const s of starts) {
					ends.set(key(s), e);
				}
			}
			return success(input.span(e)).apply(new StringReader(input.input, e, input.context, input.end));
		});
	}),

	// <path-elem> (the alternatives in the order of the specification)
	pathElem: memo(function (): Parser<AST.PathElemType> {
		return or(
			// u:<open-call>(<path-value>) ⇒ AST.Path.Elems(u) (a macro at the start of an element, whose value is
			// elements: TikZ expands the control sequence at the start of an element once and reads on, \tikz@expand,
			// tikz.code.tex 2487-2510)
			p.openCall(p.pathValue).to(function (u): AST.PathElemType {
				return new AST.Path.Elems(u);
			}),
			// c:<coord-expr> ⇒ AST.Path.Move(c)
			p.coordExpr().to(function (c): AST.PathElemType {
				return new AST.Path.Move(c);
			}),
			// '-' '|' r:<to-point-rest> ⇒ AST.Path.Corner("-|", r)
			lit("-")
				.andl(flit("|"))
				.andr(p.toPointRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Corner("-|", r);
				}),
			// '-' '-' w'plot' r:<plot-rest> ⇒ AST.Path.Plot("--", r.opts, r.data) (\tikz@lineto@plot@or@pic, tikz.code.tex 2820)
			lit("-")
				.andl(flit("-"))
				.andr(fun(p.word("plot")))
				.andr(p.plotRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Plot("--", r.head, r.tail);
				}),
			// '-' '-' e:<line-rest> ⇒ e
			lit("-").andl(flit("-")).andr(p.lineRest),
			// '|' '-' r:<to-point-rest> ⇒ AST.Path.Corner("|-", r)
			lit("|")
				.andl(flit("-"))
				.andr(p.toPointRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Corner("|-", r);
				}),
			// '.' '.' r:<curve-rest> ⇒ AST.Path.Curve(r) (its end closes after the target cycle: CurveEnd)
			lit(".")
				.andl(flit("."))
				.andr(p.curveRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Curve(r);
				}),
			// w'rectangle' r:<to-point-rest>
			p
				.word("rectangle")
				.andr(p.toPointRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Rectangle(r);
				}),
			// w'node' n:<node-elem>
			p
				.word("node")
				.andr(p.nodeElem)
				.to(function (n): AST.PathElemType {
					return n;
				}),
			// opts:<options>
			p.options().to(function (o) {
				return new AST.Path.Options(o);
			}),
			// op:w'circle' r:<circle-rest>
			p
				.word("circle")
				.and(p.circleRest)
				.to(function (or) {
					return new AST.Path.Circle(or.head, or.tail);
				}),
			// w'child' ch:<children>
			p
				.word("child")
				.andr(p.children)
				.to(function (ch) {
					return new AST.Path.Child(ch);
				}),
			// w'coordinate' c:<coordinate-rest>
			p
				.word("coordinate")
				.andr(p.coordinateRest)
				.to(function (n) {
					return new AST.Path.Node(n);
				}),
			// w'cos' r:<to-point-rest>
			p
				.word("cos")
				.andr(p.toPointRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Cos(r);
				}),
			// '{' elems:<path-elems> '}'
			lit("{")
				.andr(p.pathElems)
				.andl(flit("}"))
				.to(function (es) {
					return new AST.Path.Scope(es);
				}),
			// w'arc' r:<arc-rest>
			p
				.word("arc")
				.andr(p.arcRest)
				.to(function (r) {
					return new AST.Path.Arc(r);
				}),
			// op:w'ellipse' r:<circle-rest>
			p
				.word("ellipse")
				.and(p.circleRest)
				.to(function (or) {
					return new AST.Path.Circle(or.head, or.tail);
				}),
			// w'edge' e:( w'from' w'parent' opts:<options>? ⇒ AST.Path.EdgeFromParent(opts) | r:<to-rest> ⇒ AST.Path.Edge(r) )
			//     ⇒ e
			p.word("edge").andr(
				fun(
					or(
						p
							.word("from")
							.andr(fun(p.word("parent")))
							.andr(fun(opt(p.options)))
							.to(function (opts): AST.PathElemType {
								return new AST.Path.EdgeFromParent(opts);
							}),
						p.toRest().to(function (r): AST.PathElemType {
							return new AST.Path.Edge(r);
						})
					)
				)
			),
			// w'grid' opts:<options>? r:<to-point-rest>
			p
				.word("grid")
				.andr(fun(opt(p.options)))
				.and(p.toPointRest)
				.to(function (or): AST.PathElemType {
					return new AST.Path.Grid(or.head, or.tail);
				}),
			// w'sin' r:<to-point-rest>
			p
				.word("sin")
				.andr(p.toPointRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Sin(r);
				}),
			// w'svg' opts:<options>? data:<svg-data> ⇒ AST.Path.Svg(opts, data)
			p
				.word("svg")
				.andr(fun(opt(p.options)))
				.and(p.svgData)
				.to(function (od): AST.PathElemType {
					return new AST.Path.Svg(od.head, od.tail);
				}),
			// w'pic' p:<pic-label>
			p
				.word("pic")
				.andr(p.picLabel)
				.to(function (pic): AST.PathElemType {
					return pic;
				}),
			// w'graph' g:<graph-rest>
			p
				.word("graph")
				.andr(p.graphRest)
				.to(function (g) {
					return new AST.Path.Graph(g);
				}),
			// w'plot' r:<plot-rest> ⇒ AST.Path.Plot("", r.opts, r.data)
			p
				.word("plot")
				.andr(p.plotRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.Plot("", r.head, r.tail);
				}),
			// w'parabola' opts:<options>? ( w'bend' bend:<coord-expr> )?
			//   e:( x:<to-point-rest> ⇒ AST.ParsedPart(x) | stopped ⇒ AST.AfterCall(<to-point-rest>) )
			//   ⇒ AST.Path.Parabola(opts, bend, e)
			// (a parabola whose reading stopped at an open call in its bend reads its target where the call is used:
			// Path⟦w'parabola' opts (w'bend' bend)? e⟧)
			p
				.word("parabola")
				.andr(fun(opt(p.options)))
				.and(fun(opt(p.word("bend").andr(p.coordExpr))))
				.and(fun(following(p.toPointRest)))
				.to(function (obe): AST.PathElemType {
					return new AST.Path.Parabola(obe.head.head, obe.head.tail, obe.tail);
				}),
			// w'to' r:<to-rest>
			p
				.word("to")
				.andr(p.toRest)
				.to(function (r): AST.PathElemType {
					return new AST.Path.To(r);
				}),
			// ( w'\foreach' | w'foreach' ) f:<path-foreach>
			or(p.word("\\foreach"), p.word("foreach"))
				.andr(p.pathForeach)
				.to(function (f) {
					return new AST.Path.Foreach(f);
				}),
			// w'decorate' opts:<options>? '{' elems:<path-elems> '}'
			p
				.word("decorate")
				.andr(fun(opt(p.options)))
				.andl(flit("{"))
				.and(p.pathElems)
				.andl(flit("}"))
				.to(function (oe) {
					return new AST.Path.Decorate(oe.head, oe.tail);
				}),
			// w'let' l:<let-rest>
			p
				.word("let")
				.andr(p.letRest)
				.to(function (l) {
					return new AST.Path.Let(l);
				}),
			// w'\tikztonodes'
			p.word("\\tikztonodes").to(function () {
				return new AST.Path.ToNodes();
			}),
			// w'\pgfextra' body:<arg>(<stmts>) ⇒ AST.Path.Extra(body)
			// (\tikz@@extra, tikz.code.tex 2563-2564; the form without braces, \pgfextra … \endpgfextra, is not had: the
			// syntax error where the parse stops, section 20)
			p
				.word("\\pgfextra")
				.andr(fun(p.arg(p.stmts)))
				.to(function (body): AST.PathElemType {
					return new AST.Path.Extra(body);
				})
		);
	}),

	// <plot-points> ::= ps:<plot-point>* ⇒ AST.PlotData.Coordinates(ps)
	//     (the points of plot coordinates; also those after one whose reading stopped at an open call, read where it is
	//     used, CoordinatePoints, and the value of a macro there)
	plotPoints: memo(function (): Parser<AST.PlotData.Coordinates> {
		return rep(p.plotPoint).to(function (ps) {
			return new AST.PlotData.Coordinates(ps);
		});
	}),

	// <plot-point> ::= u:<open-call>(<plot-points>) ⇒ AST.PlotPoints(u) | c:<coord-expr> ⇒ AST.PlotPoint(c)
	//     (a macro in the points of plot coordinates is the points of its value: TikZ expands the macros of the argument
	//     of coordinates as it reads the points one by one, \tikz@plot@scan@points and \tikz@scan@one@point,
	//     tikz.code.tex 3354-3365, 5182-5198)
	plotPoint: memo(function (): Parser<AST.PlotPointType> {
		return or(
			p.openCall(p.plotPoints).to(function (u): AST.PlotPointType {
				return new AST.PlotPoints(u);
			}),
			p.coordExpr().to(function (c): AST.PlotPointType {
				return new AST.PlotPoint(c);
			})
		);
	}),

	// <plot-rest> ::= opts:<options>? data:<plot-data> ⇒ { opts, data }
	plotRest: memo(function (): Parser<Pair<Option<AST.Options>, AST.PlotDataType>> {
		return opt(p.options).and(p.plotData);
	}),

	// <plot-macro> ::= u:<whole-macro>(<plot-points>, "list") ⇒ AST.PlotData.Coordinates([AST.PlotPoints(u)])
	//     (coordinates \data without braces: the macro is the one argument of TeX, so it takes no arguments, as after
	//     in of \foreach)
	plotMacro: memo(function (): Parser<AST.PlotData.Coordinates> {
		return p
			.wholeMacro(p.plotPoints, "list")
			.to((u) => new AST.PlotData.Coordinates(List.empty.prepend<AST.PlotPointType>(new AST.PlotPoints(u))));
	}),

	// <plot-data> ::= w'coordinates' ps:( <arg>(<plot-points>) | <plot-macro> ) ⇒ ps
	//               | c:<coord>                                   ⇒ AST.PlotData.Expression(AST.CoordExpr("", c))
	//               | k:( w'function' | w'file' ) t:<arg>(<raw-text>(''))    ⇒ AST.PlotData.External(k, t)
	// (the data of a plot: \tikz@@plot, tikz.code.tex 3339-3351; the argument of coordinates is a group or one
	// macro, \tikz@plot@scan@points coordinates#1, 3354: one macro is a place of a macro of section 20)
	plotData: memo(function (): Parser<AST.PlotDataType> {
		return or(
			p
				.word("coordinates")
				.andr(fun(or(p.arg(p.plotPoints), p.plotMacro)))
				.to((ps): AST.PlotDataType => ps),
			p.coord().to(function (c): AST.PlotDataType {
				return new AST.PlotData.Expression(new AST.CoordExpr("", c));
			}),
			or(p.word("function"), p.word("file"))
				.and(fun(p.arg(fun(p.rawText("")))))
				.to(function (kt): AST.PlotDataType {
					return new AST.PlotData.External(kt.head, kt.tail);
				})
		);
	}),

	// <svg-data> ::= '"' d:<raw-text>('"') ~'"' ⇒ d | d:<arg>(<raw-text>('')) ⇒ d
	// (the path data in quotes or in braces: \tikz@svg@@path, tikzlibrarysvg.path.code.tex 15-17; in braces, an
	// undelimited argument, \tikz@svg@@path@new#1#2, 17)
	svgData: memo(function (): Parser<string> {
		return or(
			lit('"')
				.andr(fun(p.rawText('"')))
				.andl(ftlit('"')),
			p.arg(fun(p.rawText("")))
		);
	}),

	// <line-rest> ::= labels:<label>* w'cycle'                ⇒ AST.Path.Close(labels)
	//               | labels:<label>* target:<coord-expr>     ⇒ AST.Path.Line(AST.Path.ToPoint(labels, target))
	//     (-- cycle is the close itself, \tikz@@close of tikz.code.tex 2947-2951)
	lineRest: memo(function (): Parser<AST.PathElemType> {
		return or(
			rep(p.label)
				.andl(fun(p.word("cycle")))
				.to(function (l): AST.PathElemType {
					return new AST.Path.Close(l);
				}),
			rep(p.label)
				.and(p.coordExpr)
				.to(function (lt): AST.PathElemType {
					return new AST.Path.Line(new AST.Path.ToPoint(lt.head, lt.tail));
				})
		);
	}),

	// <to-point-rest> ::= labels:<label>* target:<operation-target>(<coord-expr>) ⇒ AST.Path.ToPoint(labels, target)
	toPointRest: memo(function (): Parser<AST.Path.ToPoint> {
		return rep(p.label)
			.and(fun(operationTarget(p.coordExpr)))
			.to(function (lt) {
				return new AST.Path.ToPoint(lt.head, lt.tail);
			});
	}),

	// <curve-rest> ::= w'controls' c1:<coord-expr> k:( c:<curve-controls> ⇒ AST.ParsedPart(c) | stopped ⇒ AST.AfterCall(<curve-controls>) )
	//                  ⇒ AST.Path.CurveRest(c1, k)
	//     (a curve whose reading stopped at an open call in a control reads what follows it where the call is used,
	//     Path⟦'.' '.' r⟧)
	curveRest: memo(function (): Parser<AST.Path.CurveRest> {
		return p
			.word("controls")
			.andr(p.coordExpr)
			.and(fun(following(p.curveControls)))
			.to(function (ck) {
				return new AST.Path.CurveRest(ck.head, ck.tail);
			});
	}),

	// <curve-controls> ::= w'and' c2:<coord-expr> e:( x:<curve-end> ⇒ AST.ParsedPart(x) | stopped ⇒ AST.AfterCall(<curve-end>) )
	//                        ⇒ AST.Path.CurveControls(Some(c2), e)
	//                    | e:<curve-end> ⇒ AST.Path.CurveControls(None, AST.ParsedPart(e))
	//     (what follows the first control of a curve)
	curveControls: memo(function (): Parser<AST.Path.CurveControls> {
		return or(
			p
				.word("and")
				.andr(p.coordExpr)
				.and(fun(following(p.curveEnd)))
				.to(function (ce) {
					return new AST.Path.CurveControls(some(ce.head), ce.tail);
				}),
			p.curveEnd().to(function (e) {
				return new AST.Path.CurveControls(none, new AST.ParsedPart(e));
			})
		);
	}),

	// <curve-end> ::= '.' '.' e:<to-point-rest> ⇒ e
	//     (what follows the controls of a curve)
	curveEnd: memo(function (): Parser<AST.Path.ToPoint> {
		return lit(".").andl(flit(".")).andr(p.toPointRest);
	}),

	// <label> ::= w'node' n:<node-rest> | w'coordinate' c:<coordinate-rest> | w'pic' p:<pic-rest>
	label: memo(function (): Parser<AST.PathLabelType> {
		return or(
			p.word("node").andr(p.nodeLabel),
			p
				.word("coordinate")
				.andr(p.coordinateRest)
				.to(function (n): AST.PathLabelType {
					return new AST.Path.Node(n);
				}),
			p.word("pic").andr(p.picLabel)
		);
	}),

	// <circle-rest> ::= <size-or-keys>('(' radius:<capture>(<radius-spec>, <written-text>('')) ')' ⇒ AST.Path.CircleSize(radius))
	//     (the inside of the parentheses with a macro is a written value: TikZ reads it by pgfmath, \tikz@do@circle,
	//     tikz.code.tex 3575-3589)
	circleRest: memo(function (): Parser<AST.Path.CircleSize | AST.Path.ByKeys> {
		return p.sizeOrKeys(
			fun(
				lit("(")
					.andr(fun(p.capture(p.radiusSpec, p.writtenText(""))))
					.andl(flit(")"))
					.to(function (r) {
						return new AST.Path.CircleSize(r);
					})
			)
		);
	}),

	// <arc-rest> ::= <size-or-keys>('(' spec:<capture>(<arc-spec>, <written-text>('')) ')' ⇒ AST.Path.ArcSize(spec))
	arcRest: memo(function (): Parser<AST.Path.ArcSize | AST.Path.ByKeys> {
		return p.sizeOrKeys(
			fun(
				lit("(")
					.andr(fun(p.capture(p.arcSpec, p.writtenText(""))))
					.andl(flit(")"))
					.to(function (s) {
						return new AST.Path.ArcSize(s);
					})
			)
		);
	}),

	// <size-or-keys>(X) ::= X | opts:<options>? ⇒ AST.Path.ByKeys(opts)
	sizeOrKeys: memoArg(function <X>(X: Lazy<X>): Parser<X | AST.Path.ByKeys> {
		return or(
			X,
			opt(p.options).to(function (o) {
				return new AST.Path.ByKeys(o);
			})
		);
	}),

	// <radius-spec> ::= a:<x-full> ( w'and' b:<x-full> )? ⇒ AST.AndPair(a, b)
	radiusSpec: memo(function (): Parser<AST.AndPair> {
		return p
			.xFull()
			.and(fun(opt(p.word("and").andr(p.xFull))))
			.to(function (ab) {
				return new AST.AndPair(ab.head, ab.tail);
			});
	}),

	// <arc-spec> ::= start:<whole-expr> ':' end:<whole-expr> ':' r:<radius-spec> ⇒ AST.ArcSpec(start, end, r)
	arcSpec: memo(function (): Parser<AST.ArcSpec> {
		return p
			.wholeExpr()
			.andl(flit(":"))
			.and(p.wholeExpr)
			.andl(flit(":"))
			.and(p.radiusSpec)
			.to(function (ser) {
				return new AST.ArcSpec(ser.head.head, ser.head.tail, ser.tail);
			});
	}),

	// ======== 5. nodes, coordinates and pics

	// <node-rest> ::= items:<node-items-to>('node contents')    ⇒ AST.NodeSpec(items, AST.ParsedPart(AST.Tokens([])))
	//               | items:<node-items> text:<braced-tex-text> ⇒ AST.NodeSpec(items, AST.ParsedPart(text))
	//               | items:<node-items> stopped              ⇒ AST.NodeSpec(items, AST.AfterCall(<node-rest>))
	// (an options item with node contents written in it ends the node, whose text is its value: \tikz@fig@scan@options
	// and \tikz@expand@node@contents, tikz.code.tex 3835-3840; set in a style, it does not end the node: section 38,
	// issue-node-contents; a node whose reading stopped at an open call after at reads the rest of the node, its items
	// and its text, after it where the call is used: PlacementItems)
	nodeRest: memo(function (): Parser<AST.NodeSpec> {
		return or(
			fun(
				p.nodeItemsTo("node contents").to(function (items) {
					return new AST.NodeSpec(items, new AST.ParsedPart(emptyText()));
				})
			),
			fun(
				p
					.nodeItems()
					.and(p.bracedTexText)
					.to(function (it) {
						return new AST.NodeSpec(it.head, new AST.ParsedPart(it.tail));
					})
			),
			fun(
				p
					.nodeItems()
					.andl(stopped)
					.to(function (items) {
						return new AST.NodeSpec(items, new AST.AfterCall(p.nodeRest));
					})
			)
		);
	}),

	// <node-items-to>(K) ::= items:( <anim-options> | !<contents-options>(K) i:<node-item> ⇒ i )* c:<contents-options>(K)
	//                          ⇒ [...items, c]
	nodeItemsTo: memoArg(function (K: string): Parser<List<AST.NodeItemType>> {
		return rep(
			or(
				p.animOptions().to((o): AST.NodeItemType => o),
				not(fun(p.contentsOptions(K))).andr(p.nodeItem)
			)
		)
			.and(fun(p.contentsOptions(K)))
			.to(function ({head: items, tail: c}) {
				return items.append<AST.NodeItemType>(c);
			});
	}),

	// <contents-options>(K) ::= &( '[' <comma-list>(!<contents-key>(K) i:<key-item>(']') ⇒ i) <contents-key>(K) )
	//                           o:<options>    ⇒ o
	// <contents-key>(K)     ::= /(\/\s*tikz\s*\/\s*)?<K>\s*=/
	// (the options of a node or a pic with the key K, node contents or pic type, at their top level, with its name or
	// its full name: the key list of the other items ends where an item is the key K, its empty item; the spaces around
	// a / of the path as KeyName: section 38, issue-spaces-accepted)
	contentsOptions: memoArg(function (K: string): Parser<AST.Options> {
		var key = function () {
			return regexLit(new RegExp("^(/\\s*tikz\\s*/\\s*)?" + K.replace(/ /g, "\\s+") + "\\s*="));
		};
		var others = commaList(function () {
			return not(fun(key())).andr(fun(p.keyItem("]")));
		});
		return guard(fun(lit("[").andr(fun(others)).andr(fun(key())))).andr(p.options);
	}),

	// The items of a node and of a pic, among which the specifications of the animations can be written, as options
	// (\tikz@fig@scan@animation, tikz.code.tex 3823, 3834-3836):
	// <node-items> ::= items:( <anim-options> | <node-item> )*    ⇒ items
	nodeItems: memo(function (): Parser<List<AST.NodeItemType>> {
		return rep(
			or(
				p.animOptions().to((o): AST.NodeItemType => o),
				p.nodeItem
			)
		);
	}),

	// <node-item> ::= w'at' at:<coord-expr> ⇒ AST.NodeItem.At(at) | name:<name-in-parens> ⇒ AST.NodeItem.Name(name)
	//               | <options>
	nodeItem: memo(function (): Parser<AST.NodeItemType> {
		return or(
			atItem().to((at): AST.NodeItemType => at),
			p.nameInParens().to(function (n): AST.NodeItemType {
				return new AST.NodeItem.Name(n);
			}),
			p.options
		);
	}),

	// <name-in-parens> ::= '(' n:<capture>(<node-name>, <written-text>('')) ')' ⇒ n
	//     (a name in parentheses: a name with a macro is a written value; TikZ \edefs the name, \tikz@fig@scan@name and
	//     name/.code, tikz.code.tex 3831, 951)
	nameInParens: memo(function (): Parser<AST.Captured<AST.Name>> {
		return lit("(")
			.andr(fun(p.capture(p.nodeName, p.writtenText(""))))
			.andl(flit(")"));
	}),

	// <braced-tex-text> ::= '{' t:<tex-text> ~'}' ⇒ t
	//     (a text between braces, kept as written: the text of a node and that of print of \tikzmath)
	bracedTexText: memo(function (): Parser<AST.Tokens> {
		// (the texts keep their range in the input: the content of a matrix is read there when it is evaluated)
		return lit("{").andr(p.texText).andl(ftlit("}"));
	}),

	// <coordinate-rest> ::= opts:<options>? n:<coordinate-name>? e:<coordinate-follows>
	//                       ⇒ AST.NodeSpec([⟨[shape=coordinate]⟩, ...opts, ...n ?? []], e)
	// coordinate is node[shape=coordinate] with an empty text, as TikZ defines it (tikz.code.tex 2718-2724, 3750-3769).
	coordinateRest: memo(function (): Parser<AST.NodeSpec> {
		return opt(p.options)
			.and(fun(opt(p.coordinateName)))
			.and(p.coordinateFollows)
			.to(function (one) {
				var items: AST.NodeItemType[] = [];
				one.head.head.foreach(function (o) {
					items.push(o);
				});
				return coordinateNode(items.concat(one.head.tail.getOrElse([])), one.tail);
			});
	}),

	// <coordinate-follows> ::= stopped ⇒ AST.AfterCall(<coordinate-end>) | ε ⇒ AST.ParsedPart(AST.Tokens([]))
	//     (what follows the items of a coordinate: its empty text; where the reading of its at, the last item, stopped at
	//     an open call, nothing is read after it, and the text after the call is the path's)
	coordinateFollows: memo(function (): Parser<AST.Following<AST.Tokens, AST.NodeSpec>> {
		return or(
			stopped().to(function (): AST.Following<AST.Tokens, AST.NodeSpec> {
				return new AST.AfterCall(p.coordinateEnd);
			}),
			success(undefined).to(function (): AST.Following<AST.Tokens, AST.NodeSpec> {
				return new AST.ParsedPart(emptyText());
			})
		);
	}),

	// <coordinate-end> ::= ε ⇒ AST.NodeSpec([], AST.ParsedPart(AST.Tokens([])))
	//     (the rest of a coordinate after an open call at its at: nothing, and the empty text, as TikZ ends a coordinate
	//     at its at: PlacementItems)
	coordinateEnd: memo(function (): Parser<AST.NodeSpec> {
		return success(undefined).to(function () {
			return new AST.NodeSpec(List.empty, new AST.ParsedPart(emptyText()));
		});
	}),

	// <coordinate-name> ::= name:<name-in-parens> at:( w'at' c:<coord-expr> ⇒ AST.NodeItem.At(c) )?
	//                         ⇒ [AST.NodeItem.Name(name), ...at]
	//     (the at of a node: a relative point, a macro written alone; section 38, issue-coordinate-at)
	coordinateName: memo(function (): Parser<AST.NodeItemType[]> {
		return p
			.nameInParens()
			.and(fun(opt(atItem())))
			.to(function (na) {
				var items: AST.NodeItemType[] = [new AST.NodeItem.Name(na.head)];
				na.tail.foreach(function (c) {
					items.push(c);
				});
				return items;
			});
	}),

	// <pic-rest> ::= items:<node-items-to>('pic type') ⇒ AST.PicSpec(items, AST.ParsedPart(AST.KeyList([])))
	//              | items:<node-items> body:<arg>(<argument>(<keylist>(''))) ⇒ AST.PicSpec(items, AST.ParsedPart(body))
	//              | items:<node-items> stopped                  ⇒ AST.PicSpec(items, AST.AfterCall(<pic-rest>))
	//     (a pic whose reading stopped at an open call after at reads the rest of the pic, its items and its body, after
	//     it: PlacementItems. The body is an undelimited argument that TikZ reads again by \pgfkeys@spdef, its spaces and
	//     one group off: \tikz@subpicture@handle#1, tikz.code.tex 4786-4791)
	picRest: memo(function (): Parser<AST.PicSpec> {
		return or(
			fun(
				p.nodeItemsTo("pic type").to(function (items) {
					return new AST.PicSpec(items, new AST.ParsedPart(new AST.KeyList(List.empty)));
				})
			),
			fun(
				p
					.nodeItems()
					.and(fun(p.arg(() => p.argument(() => p.keylist("")))))
					.to(function (ib) {
						return new AST.PicSpec(ib.head, new AST.ParsedPart(ib.tail));
					})
			),
			fun(
				p
					.nodeItems()
					.andl(stopped)
					.to(function (items) {
						return new AST.PicSpec(items, new AST.AfterCall(p.picRest));
					})
			)
		);
	}),

	// ======== 6. to, edge, child, let, foreach in paths

	// <to-rest> ::= opts:( <anim-options> | <options> )* labels:<label>* target:<operation-target>(<to-target>) ⇒ AST.ToSpec(opts, labels, target)
	toRest: memo(function (): Parser<AST.ToSpec> {
		return rep(or(p.animOptions, p.options))
			.and(fun(rep(p.label)))
			.and(fun(operationTarget(p.toTarget)))
			.to(function (olt) {
				return new AST.ToSpec(olt.head.head, olt.head.tail, olt.tail);
			});
	}),

	// <to-target> ::= '(' ')'                                       ⇒ AST.ToTargetSpec(None, Some(""))
	//               | text:( &<plain-target> )? target:<coord-expr> ⇒ AST.ToTargetSpec(Some(target), text)
	toTarget: memo(function (): Parser<AST.ToTargetSpec> {
		return or(
			// (the empty target, whose text \tikztotarget is empty: \tikz@@to@or@edge@@coordinate(#1), tikz.code.tex
			// 3035-3038; a loop does not read it; spaces may stand between the parentheses, as in the other forms in
			// parentheses)
			lit("(")
				.andl(flit(")"))
				.to(function () {
					return new AST.ToTargetSpec(Option.empty, some(UserText.constant("")));
				}),
			opt(guard(p.plainTarget))
				.and(p.coordExpr)
				.to(function (tc) {
					return new AST.ToTargetSpec(some(tc.tail), tc.head.map(UserText.of));
				})
		);
	}),

	// <plain-target> ::= '(' !/[$\[]/ t:<paren-text> ~')' ⇒ t
	//   (a target in parentheses without $ and options, which TikZ keeps as text: \tikz@@to@or@edge@@coordinate)
	plainTarget: memo(function (): Parser<string> {
		return lit("(")
			.andr(fun(not(regexLit(/^[$\[]/))))
			.andr(p.parenText)
			.andl(ftlit(")"));
	}),

	// <paren-text> ::= parts:( <paren-group> | <raw-group> | <tex-token> | ~/[^(){}\\]+/ )* ⇒ Join(parts)
	//     (the text in parentheses, up to the ) that closes them)
	parenText: memo(function (): Parser<string> {
		return rep(or(p.parenGroup, p.rawGroup, p.texToken, regex(/^[^(){}\\]+/))).to(function (parts) {
			return parts.mkString("");
		});
	}),

	// <paren-group> ::= ~'(' g:<paren-text> ~')' ⇒ "(" + g + ")"
	parenGroup: memo(function (): Parser<string> {
		return tlit("(")
			.andr(p.parenText)
			.andl(ftlit(")"))
			.to(function (g) {
				return "(" + g + ")";
			});
	}),

	// <children> ::= first:<child> rest:( w'child' c:<child> ⇒ c )* ⇒ [first, ...rest]
	children: memo(function (): Parser<List<AST.Child>> {
		return p
			.child()
			.and(fun(rep(p.word("child").andr(p.child))))
			.to(function (fr) {
				return cons(fr.head, fr.tail);
			});
	}),

	// <child> ::= opts:<options>? w'foreach' head:<fe-head> w'in' list:<fe-list> body:(<child-body> as body)?
	//               ⇒ AST.Child(opts, Some(head), Some(list), body)
	//           | opts:<options>? body:<child-body>? ⇒ AST.Child(opts, None, None, body)
	child: memo(function (): Parser<AST.Child> {
		return or(
			opt(p.options)
				.andl(fun(p.word("foreach")))
				.and(p.feHead)
				.andl(fun(p.word("in")))
				.and(p.feList)
				.and(fun(opt(asBody(p.childBody))))
				.to(function (ovlb) {
					return new AST.Child(ovlb.head.head.head, some(ovlb.head.head.tail), some(ovlb.head.tail), ovlb.tail);
				}),
			opt(p.options)
				.and(fun(opt(p.childBody)))
				.to(function (ob) {
					return new AST.Child(ob.head, none, none, ob.tail);
				})
		);
	}),

	// <child-body> ::= <arg>(( head:<child-head>? rest:<path-elems> ⇒ AST.ChildBody(head, rest) ))
	//     (the body of a child is an undelimited argument: \tikz@collect@child@code#1, tikz.code.tex 4564-4567)
	childBody: memo(function (): Parser<AST.ChildBody> {
		return p.arg(
			fun(
				opt(p.childHead)
					.and(p.pathElems)
					.to(function (hr) {
						return new AST.ChildBody(hr.head, hr.tail);
					})
			)
		);
	}),

	// <child-head> ::= w'node' n:<node-rest> ⇒ AST.Path.Node(n)
	//                | w'coordinate' n:<coordinate-name>? e:<coordinate-follows>
	//                    ⇒ AST.Path.Node(AST.NodeSpec([⟨[shape=coordinate]⟩, ...n ?? []], e))
	// (the coordinate of a child has only a name and at; options after it are in the rest:
	// \tikz@parse@child@node@coordinate, tikz.code.tex 4695-4714)
	childHead: memo(function (): Parser<AST.Path.Node> {
		return or(
			p
				.word("node")
				.andr(p.nodeRest)
				.to(function (n) {
					return new AST.Path.Node(n);
				}),
			p
				.word("coordinate")
				.andr(fun(opt(p.coordinateName)))
				.and(p.coordinateFollows)
				.to(function (ne) {
					return new AST.Path.Node(coordinateNode(ne.head.getOrElse([]), ne.tail));
				})
		);
	}),

	// <let-rest> ::= defs:<comma-list1>(<let-def>)? w'in' ⇒ AST.LetSpec(defs ?? [], AST.ParsedPart(None))
	//              | defs:<comma-list1>(<let-def>) stopped ⇒ AST.LetSpec(defs, AST.AfterCall(<let-more>))
	letRest: memo(function (): Parser<AST.LetSpec> {
		return or(
			opt(fun(commaList1(p.letDef)))
				.andl(fun(p.word("in")))
				.to(function (defs) {
					return new AST.LetSpec(defs.getOrElse(List.empty), new AST.ParsedPart(none));
				}),
			commaList1(p.letDef)
				.andl(stopped)
				.to(function (defs) {
					return new AST.LetSpec(defs, new AST.AfterCall(p.letMore));
				})
		);
	}),

	// <let-more> ::= ',' defs:<comma-list1>(<let-def>) w'in'    ⇒ AST.LetSpec(defs, AST.ParsedPart(None))
	//              | ',' defs:<comma-list1>(<let-def>) stopped  ⇒ AST.LetSpec(defs, AST.AfterCall(<let-more>))
	//              | w'in'                                      ⇒ AST.LetSpec([], AST.ParsedPart(None))
	//     (the definitions of a let after one whose reading stopped at an open call, read where the call is used, where
	//     the reading may stop again: Path⟦w'let' l⟧)
	letMore: memo(function (): Parser<AST.LetSpec> {
		return or(
			lit(",")
				.andr(fun(commaList1(p.letDef)))
				.and(
					fun(
						or(
							p.word("in").to(function (): AST.LetSpec["end"] {
								return new AST.ParsedPart(none);
							}),
							stopped().to(function (): AST.LetSpec["end"] {
								return new AST.AfterCall(p.letMore);
							})
						)
					)
				)
				.to(function (de) {
					return new AST.LetSpec(de.head, de.tail);
				}),
			p.word("in").to(function () {
				return new AST.LetSpec(List.empty, new AST.ParsedPart(none));
			})
		);
	}),

	// <let-def> ::= w'\p' reg:<let-reg> '=' c:<coord-expr> ⇒ AST.LetPoint(reg, c)
	//             | w'\n' reg:<let-reg> '=' v:<let-number> ⇒ AST.LetNumber(reg, v)
	letDef: memo(function (): Parser<AST.LetPoint | AST.LetNumber> {
		return or(
			p
				.word("\\p")
				.andr(p.letReg)
				.andl(flit("="))
				.and(p.coordExpr)
				.to(function (rc): AST.LetPoint | AST.LetNumber {
					return new AST.LetPoint(rc.head, rc.tail);
				}),
			p
				.word("\\n")
				.andr(p.letReg)
				.andl(flit("="))
				.and(p.letNumber)
				.to(function (rv): AST.LetPoint | AST.LetNumber {
					return new AST.LetNumber(rv.head, rv.tail);
				})
		);
	}),

	// <let-number> ::= <arg>(<capture>(<x-full>, <written-text>('')))
	//                | <whole>(<let-atom>)
	//                | &<tex-number-text> <capture>(<x-full>, <tex-number-text>)
	//     (a group is an undelimited argument, \tikz@cc@handle@num\n#1#2=#3, tikzlibrarycalc.code.tex 59; an unbraced
	//     value is a sign and a number without a unit, or a sign and one macro, read where it is used as the number of a
	//     condition: the in that ends let is no unit)
	letNumber: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return or(
			p.arg(fun(p.capture(p.xFull, p.writtenText("")))),
			p.whole(p.letAtom).to(function (e): AST.Captured<AST.Expr> {
				return e;
			}),
			guard(p.texNumberText).andr(fun(p.capture(p.xFull, p.texNumberText())))
		);
	}),

	// <let-atom> ::= s:<tex-sign> n:<x-digits> ⇒ AST.Terms(AST.Term(s, AST.Number(n, None, None), []), [])
	letAtom: memo(function (): Parser<AST.Terms> {
		return p
			.texSign()
			.and(p.xDigits)
			.to(function (sn) {
				return new AST.Terms(new AST.Term(sn.head, new AST.Number(sn.tail, none, none, none), List.empty), List.empty);
			});
	}),

	// <tex-sign> ::= ( '+' | '-' )*
	//     (the signs of a number or a length as TeX writes them, before a macro and before an unbraced number of let)
	texSign: memo(function (): Parser<List<string>> {
		return rep(or(lit("+"), lit("-")));
	}),

	// <meaning-use> ::= t:w'\the'? c:<cs-name> ⇒ [...t, c]
	//     (one use of the meaning of a name: the name, or \the and the name of a number or a length, as ExpandTokens reads
	//     them where the value is used)
	meaningUse: memo(function (): Parser<List<AST.TokenType>> {
		return opt(p.word("\\the"))
			.and(p.csName)
			.to((tc) => List.fromArray<AST.TokenType>(tc.head.isSome() ? [tc.head.get, tc.tail] : [tc.tail]));
	}),

	// <tex-number-text> ::= s:<tex-sign> c:<meaning-use> ⇒ AST.Tokens([...s, ...c])
	//     (a sign and one macro or built-in meaning, whose value is read where it is used)
	texNumberText: memo(function (): Parser<AST.Tokens> {
		return textOf(or(lit("+"), lit("-"))).into(function (s) {
			return p
				.meaningUse()
				.spanned()
				.to(function (c) {
					return new AST.Tokens(
						s.items.concat(c.result),
						c.span.input.span(s.items.isEmpty ? c.span.start : s.span.start, c.span.end)
					);
				});
		});
	}),

	// <tex-length-text> ::= s:<tex-sign> v:( n:<x-digits> c:<meaning-use> ⇒ [n, ...c]
	//                                       | c:<meaning-use> u:<x-unit>? ⇒ [...c, u ?? ""] )
	//                         ⇒ AST.Tokens([...s, ...v])
	//     (a sign and a factor before a length meaning (2\pgflinewidth), or a macro and a unit (\r pt), or one macro or
	//     length meaning; a macro as the factor (\r\pgflinewidth) is not read)
	texLengthText: memo(function (): Parser<AST.Tokens> {
		return textOf(or(lit("+"), lit("-"))).into(function (s) {
			return or(
				fun(
					p
						.xDigits()
						.and(p.meaningUse)
						.to((nc) => nc.tail.prepend(nc.head))
				),
				fun(
					p
						.meaningUse()
						.and(fun(opt(p.xUnit())))
						.to((cu) => cu.head.append(cu.tail.getOrElse("")))
				)
			)
				.spanned()
				.to(function (v) {
					return new AST.Tokens(
						s.items.concat(v.result),
						v.span.input.span(s.items.isEmpty ? v.span.start : s.span.start, v.span.end)
					);
				});
		});
	}),

	// <path-foreach> ::= vars:<fe-vars> w'in' list:<fe-list> w'\foreach' inner:<path-foreach>
	//                      ⇒ AST.PathForeach(vars, list, Some(inner), [])
	//                  | vars:<fe-vars> w'in' list:<fe-list> '{' body:<path-elems> '}'
	//                      ⇒ AST.PathForeach(vars, list, None, body)
	// <node-foreach> ::= w'foreach' vars:<fe-vars> w'in' list:<fe-list> inner:<node-foreach>
	//                      ⇒ AST.PathForeach(vars, list, Some(inner), [])
	//                  | w'foreach' vars:<fe-vars> w'in' list:<fe-list>    ⇒ AST.PathForeach(vars, list, None, [])
	// (the loops of node foreach, before the items of the node: \tikz@nodes, tikz.code.tex 4362-4375)
	nodeForeach: memo(function (): Parser<AST.PathForeach> {
		var head = function () {
			return p
				.word("foreach")
				.andr(p.feHead)
				.andl(fun(p.word("in")))
				.and(p.feList);
		};
		return or(
			fun(
				head()
					.and(p.nodeForeach)
					.to(function (vli) {
						return new AST.PathForeach(vli.head.head, vli.head.tail, some(vli.tail), List.empty);
					})
			),
			fun(
				head().to(function (vl) {
					return new AST.PathForeach(vl.head, vl.tail, none, List.empty);
				})
			)
		);
	}),

	// <node-elem> ::= w'also' opts:<options>* name:<name-in-parens>    ⇒ AST.Path.NodeAlso(opts, name)
	//               | f:<node-foreach> n:<node-rest>    ⇒ AST.Path.NodeForeach(f, AST.Path.Node(n))
	//               | n:<node-rest>                     ⇒ AST.Path.Node(n)
	// (what follows node: \tikz@fig ode, tikz.code.tex 3784-3787)
	nodeElem: memo(function (): Parser<AST.Path.NodeAlso | AST.PathLabelType> {
		return or(
			p
				.word("also")
				.andr(fun(rep(p.options)))
				.and(p.nameInParens)
				.to(function (on): AST.Path.NodeAlso | AST.PathLabelType {
					return new AST.Path.NodeAlso(on.head, on.tail);
				}),
			p.nodeLabel
		);
	}),

	// <chain-in> ::= name:<name-in-parens> o:<options>?
	//     ⇒ AST.Path.NodeAlso([AST.Options(AST.KeyList([Some(AST.KeyItem("on chain", None)),
	//          Some(AST.KeyItem("every chain in/.try", None))])), ...o], name)
	// (\chainin (n) [o]: the node n put on the chain, by its late options, tikzlibrarychains.code.tex 197-198)
	chainIn: memo(function (): Parser<AST.Path.NodeAlso> {
		return p
			.nameInParens()
			.and(fun(opt(p.options)))
			.to(function (no): AST.Path.NodeAlso {
				var chain = new AST.Options(AST.keyList(AST.keyItem("on chain"), AST.keyItem("every chain in/.try")));
				var rest = no.tail.isSome() ? [no.tail.get] : [];
				return new AST.Path.NodeAlso(List.fromArray([chain, ...rest]), no.head);
			});
	}),

	// <node-label> ::= f:<node-foreach> n:<node-rest>    ⇒ AST.Path.NodeForeach(f, AST.Path.Node(n))
	//                | n:<node-rest>                     ⇒ AST.Path.Node(n)
	nodeLabel: memo(function (): Parser<AST.PathLabelType> {
		return or(
			p
				.nodeForeach()
				.and(p.nodeRest)
				.to(function (fn): AST.PathLabelType {
					return new AST.Path.NodeForeach(fn.head, new AST.Path.Node(fn.tail));
				}),
			p.nodeRest().to(function (n): AST.PathLabelType {
				return new AST.Path.Node(n);
			})
		);
	}),

	// <pic-label> ::= f:<node-foreach> r:<pic-rest>    ⇒ AST.Path.NodeForeach(f, AST.Path.Pic(r))
	//               | r:<pic-rest>                     ⇒ AST.Path.Pic(r)
	// (a pic is scanned as a node: \tikz@subpicture, tikz.code.tex 4785)
	picLabel: memo(function (): Parser<AST.PathLabelType> {
		return or(
			p
				.nodeForeach()
				.and(p.picRest)
				.to(function (fr): AST.PathLabelType {
					return new AST.Path.NodeForeach(fr.head, new AST.Path.Pic(fr.tail));
				}),
			p.picRest().to(function (r): AST.PathLabelType {
				return new AST.Path.Pic(r);
			})
		);
	}),

	// <path-foreach> ::= head:<fe-head> w'in' list:<fe-list> w'\foreach' inner:(<path-foreach> as body)
	//                      ⇒ AST.PathForeach(head, list, Some(inner), [])
	//                  | head:<fe-head> w'in' list:<fe-list> body:<arg>(<path-elems> as body)
	//                      ⇒ AST.PathForeach(head, list, None, body)
	pathForeach: memo(function (): Parser<AST.PathForeach> {
		return or(
			p
				.feHead()
				.andl(fun(p.word("in")))
				.and(p.feList)
				.andl(fun(p.word("\\foreach")))
				.and(fun(asBody(p.pathForeach)))
				.to(function (vli) {
					return new AST.PathForeach(vli.head.head, vli.head.tail, some(vli.tail), List.empty);
				}),
			p
				.feHead()
				.andl(fun(p.word("in")))
				.and(p.feList)
				.and(fun(p.arg(fun(asBody(p.pathElems)))))
				.to(function (vlb) {
					return new AST.PathForeach(vlb.head.head, vlb.head.tail, none, vlb.tail);
				})
		);
	}),

	// ======== 7. matrices

	// <matrix-content> ::= <matrix-row>+   (the content of a node that is a matrix, read when it is evaluated)
	matrixContent: memo(function (): Parser<List<AST.MatrixRow>> {
		return rep1(p.matrixRow);
	}),

	// <matrix-row> ::= first:<matrix-cell> rest:( s:<cell-sep> c:<matrix-cell> ⇒ AST.MatrixCell(s, c) )*
	//                  '\\' ( '[' rowsep:<spacing-list>(']') ']' )?
	//                    ⇒ AST.MatrixRow([AST.MatrixCell(None, first), ...rest], rowsep)
	matrixRow: memo(function (): Parser<AST.MatrixRow> {
		return p
			.matrixCell()
			.and(
				fun(
					rep(
						p
							.cellSep()
							.and(p.matrixCell)
							.to(function (sc) {
								return new AST.MatrixCell(sc.head, sc.tail);
							})
					)
				)
			)
			.andl(flit("\\\\"))
			.and(
				fun(
					opt(
						lit("[")
							.andr(function () {
								return p.spacingList("]");
							})
							.andl(flit("]"))
					)
				)
			)
			.to(function (frs) {
				return new AST.MatrixRow(cons(new AST.MatrixCell(none, frs.head.head), frs.head.tail), frs.tail);
			});
	}),

	// <cell-sep> ::= ( '&' | '\&' ) ( '[' colsep:<spacing-list>(']') ']' )? ⇒ colsep
	cellSep: memo(function (): Parser<Option<AST.Captured<AST.Spacing>>> {
		return or("&", "\\&").andr(
			fun(
				opt(
					lit("[")
						.andr(function () {
							return p.spacingList("]");
						})
						.andl(flit("]"))
				)
			)
		);
	}),

	// <matrix-cell> ::= parts:( <raw-group> | !( '\\' | '\&' ) <tex-token> | ~/[^{}\\&]+/ )*    ⇒ AST.Tokens(parts)
	// (the code of a cell, to the & or the \\ outside braces, with its place in the input: it is read as statements with
	// the codes of the cells, \pgfmatrixbegincode and the others of tikz.code.tex 4020-4048, when the cell is made:
	// MatrixBox)
	matrixCell: memo(function (): Parser<AST.Tokens> {
		return textOf(or(p.rawGroup, not(fun(or("\\\\", "\\&"))).andr(p.texToken), regex(/^[^{}\\&]+/)));
	}),

	// <cell-of-nodes> ::= &<path-head> s:<stmts>                          ⇒ s
	//                   | '|' i:<node-items> '|' t:<tex-text>           ⇒ AST.CellNode(i, t)
	//                   | !'|' t:<tex-text>                             ⇒ AST.CellNode([], t)
	// (the code of a cell of a matrix of nodes, read where it is when the cell is made (MakeCell): a cell that starts
	// with a command of a path is a cell of statements, as TikZ finds \tikz@signal@path after the expansion of the
	// commands that expand into \path, tikz.code.tex 1948-1963, 1974-1976, 2072-2076, tikzlibrarymatrix.code.tex 35-42;
	// any other cell is a node, the items of its head |…| after its name, \node[name=…]#1\bgroup, 31-32; a cell that
	// starts with | has a head, which TikZ reads as an argument delimited by |)
	cellOfNodes: memo(function (): Parser<AST.CellType> {
		return or(
			guard(p.pathHead)
				.andr(p.stmts)
				.to(function (s): AST.CellType {
					return new AST.CellStmts(s);
				}),
			lit("|")
				.andr(p.nodeItems)
				.andl(flit("|"))
				.and(p.texText)
				.to(function (it): AST.CellType {
					return new AST.CellNode(it.head, it.tail);
				}),
			not(lit("|"))
				.andr(p.texText)
				.to(function (t): AST.CellType {
					return new AST.CellNode(List.empty, t);
				})
		);
	}),

	// <spacing-list>(E) ::= <capture>(<spacing>, <written-text>(E))
	//     (the whole spacing, before a character of E: with a macro, one written value, expanded and split by <spacing>
	//     where it is used; TikZ \edefs the whole spacing before it splits it at ',', \pgf@matrix@addtolength,
	//     pgfmodulematrix.code.tex 289)
	spacingList: memoArg(function (E: string): Parser<AST.Captured<AST.Spacing>> {
		return p.capture(p.spacing, p.writtenText(E));
	}),

	// <spacing> ::= items:<comma-list>(<spacing-item>) ⇒ AST.Spacing(items)
	spacing: memo(function (): Parser<AST.Spacing> {
		return commaList(p.spacingItem).to(function (items) {
			return new AST.Spacing(items);
		});
	}),

	// <spacing-item> ::= w'between' w'origins' ⇒ "between origins" | w'between' w'borders' ⇒ "between borders" | <x-full>
	//     (the lengths of a spacing and the words that choose how it is measured: \pgf@matrix@addtolength,
	//     pgfmodulematrix.code.tex 286-310)
	spacingItem: memo(function (): Parser<AST.SpacingItemType> {
		return or(
			fun(
				p
					.word("between")
					.andr(fun(p.word("origins")))
					.to(function (): AST.SpacingItemType {
						return "between origins";
					})
			),
			fun(
				p
					.word("between")
					.andr(fun(p.word("borders")))
					.to(function (): AST.SpacingItemType {
						return "between borders";
					})
			),
			fun(
				p.xFull().to(function (e): AST.SpacingItemType {
					return e;
				})
			)
		);
	}),

	// ======== 8. \foreach and \calendar

	// <foreach-stmt> ::= w'\foreach' head:<fe-head> w'in' list:<fe-list> body:<fe-body> ⇒ AST.Foreach(head, list, body)
	//     (the foreach of a path, of a node and a pic, and of a child read the same head <fe-head>: LoopStart)
	foreachStmt: memo(function (): Parser<AST.Foreach> {
		return p
			.word("\\foreach")
			.andr(p.feHead)
			.andl(fun(p.word("in")))
			.and(p.feList)
			.and(p.feBody)
			.to(function (vlb) {
				return new AST.Foreach(vlb.head.head, vlb.head.tail, vlb.tail);
			});
	}),

	// <fe-head> ::= items:<fe-head-item>+ ⇒ items
	//     (the variables and the options in their order: the options (keys of /pgf/foreach/) before, between and after
	//     the variables, any number of times, a / before a variable passed over, \pgffor@vars, pgffor.code.tex 64-73;
	//     the variables may be added by var instead, and LoopStart tells that there is none)
	feHead: memo(function (): Parser<List<AST.ForeachHeadItemType>> {
		return rep1(p.feHeadItem);
	}),

	// <var-value> ::= v:<macro-name> ⇒ AST.Text(v)
	//     (var=\x: the variable to add, AddLoopVariable; \pgffor@var@add, pgffor.code.tex 75-82, 609)
	varValue: memo(function (): Parser<AST.Text> {
		return textRule(p.csName)();
	}),

	// <remember-value> ::= v:<text-value>(<macro-name>) w'as' m:<text-value>(<macro-name>)
	//                        init:( '(' w'initially' t:<raw-text>(')') ')' ⇒ Trim(t) )?
	//                        ⇒ AST.Remember(AST.LoopAssignments([Some(AST.LoopAssignment(m, None, v))]), Some(init ?? "0"))
	//                    | a:<loop-assignment>(<text-value>(<raw-text>(''))) ⇒ AST.Remember(a, None)
	//     (remember=\x as \lastx (initially A): \pgffor@remember@@@parse@old, pgffor.code.tex 737-753, whose first
	//     value is 0 without initially (738); the spaces around the first value are not in it. TikZ removes only the
	//     one space of its delimiter (initially with its space (743) and keeps the others: section 38,
	//     issue-remember-initially-spaces). remember={\p=v;}: \pgffor@remember@@parse, 693-736, without a first value.
	//     TikZ tells the forms by the letter a in the value (694); the grammar tells them by their words and signs, so
	//     that one macro alone, remember=\r, is no form as written but a whole macro: section 38, issue-variable-value)
	rememberValue: memo(function (): Parser<AST.Remember> {
		return or(
			textRule(p.macroName)()
				.andl(fun(p.word("as")))
				.and(textRule(p.macroName))
				.and(
					fun(
						opt(
							lit("(")
								.andr(fun(p.word("initially")))
								.andr(fun(p.rawText(")")))
								.andl(flit(")"))
						)
					)
				)
				.to(function (vmi) {
					return new AST.Remember(
						new AST.LoopAssignments(
							List.fromArray([some(new AST.LoopAssignment<AST.Text<UserText>>(vmi.head.tail, none, vmi.head.head))])
						),
						some(
							vmi.tail
								.map(function (t) {
									return TikzUtil.trim(t);
								})
								.getOrElse(UserText.constant("0"))
						)
					);
				}),
			p.loopAssignment(KeyRules.raw).to(function (a) {
				return new AST.Remember(a, none);
			})
		);
	}),

	// <assignment-value>(R) ::= !<assignment-sign> v:<text-value>(<macro-name>) m:( w'as' m:<text-value>(<macro-name>) ⇒ m )?
	//                              e:( w'using' e:R ⇒ e )? ⇒ AST.LoopAssignments([Some(AST.LoopAssignment(m ?? v, e, v))])
	//                         | <loop-assignment>(R)
	//     (the value of evaluate, assign, evaluate once and assign once: a value with a ; or an = outside its groups is
	//     the form \c=e;, another the form v as m using e, as \y=\x without using: \pgffor@assign@parse,
	//     pgffor.code.tex 632-643, 682-690)
	assignmentValue: memoArg(function <T extends AST.Value>(R: () => Parser<T>): Parser<AST.LoopAssignments<T>> {
		return or(
			not(p.assignmentSign)
				.andr(textRule(p.macroName))
				.and(fun(opt(p.word("as").andr(textRule(p.macroName)))))
				.and(fun(opt(p.word("using").andr(R))))
				.to(function (vme) {
					return new AST.LoopAssignments(
						List.fromArray([
							some(new AST.LoopAssignment(vme.head.tail.getOrElse(vme.head.head), vme.tail, vme.head.head))
						])
					);
				}),
			p.loopAssignment(R)
		);
	}),

	// <evaluate-value> ::= <assignment-value>(<math-arg>)
	// <evaluate-value> reads the right-hand side as an expression.
	// LoopAssignment evaluates it in the iteration.
	evaluateValue: memo(function (): Parser<AST.LoopAssignments<AST.Captured<AST.Expr>>> {
		return p.assignmentValue(p.mathArg);
	}),

	// <assign-value> ::= <assignment-value>(<text-value>(<raw-text>('')))
	// <assign-value> keeps the right-hand side as written.
	// LoopAssignment determines when to expand it.
	assignValue: memo(function (): Parser<AST.LoopAssignments<AST.Text<UserText>>> {
		return p.assignmentValue(KeyRules.raw);
	}),

	// <assignment-sign> ::= <raw-text>('=;') /[=;]/
	//     (whether the value has a ; or an = outside its groups: \pgfutil@in@, pgffor.code.tex 633-636)
	assignmentSign: memo(function (): Parser<string> {
		return p.rawText("=;").andr(fun(regexLit(/^[=;]/)));
	}),

	// <loop-assignment>(R) ::= &<assignment-sign> xs:<list>(';', <loop-assignment-item>(R) within <raw-text>(';'))
	//                            ⇒ AST.LoopAssignments(xs)
	//     (the assignments of the form \c=e;, a value with a ; or an = outside its groups (\pgffor@assign@parse and
	//     \pgffor@remember@parse, pgffor.code.tex 632-643, 693-700), each up to its ; outside its groups, the last one
	//     with or without it; an empty one is None, which LoopItems passes over: \pgffor@assign@@parse, 645-662)
	loopAssignment: memoArg(function <T extends AST.Value>(R: () => Parser<T>): Parser<AST.LoopAssignments<T>> {
		return guard(p.assignmentSign)
			.andr(
				fun(
					sepList(flit(";"), function () {
						return withinRange(
							() => p.loopAssignmentItem(R),
							() => p.rawText(";")
						);
					})
				)
			)
			.to(function (xs) {
				return new AST.LoopAssignments(xs);
			});
	}),

	// <loop-assignment-item>(R) ::= m:<text-value>(<macro-name>) e:( '=' e:R ⇒ e )? ⇒ AST.LoopAssignment(m, e, m)
	//     (\c=e, its first = ending the macro; \c alone is \c=\c, pgffor.code.tex 655-658)
	loopAssignmentItem: memoArg(function <T extends AST.Value>(R: () => Parser<T>): Parser<AST.LoopAssignment<T>> {
		return textRule(p.macroName)()
			.and(fun(opt(lit("=").andr(R))))
			.to(function (me) {
				return new AST.LoopAssignment(me.head, me.tail, me.head);
			});
	}),

	// <count-value> ::= m:<macro-name> start:( w'from' n:<capture>(<x-full>, <written-text>('')) ⇒ n )? ⇒ AST.LoopCount(m, start)
	//     (count=\i from n: \pgffor@count@parse, pgffor.code.tex 749-757)
	countValue: memo(function (): Parser<AST.LoopCount> {
		return p
			.csName()
			.and(fun(opt(p.word("from").andr(fun(p.capture(p.xFull, p.writtenText("")))))))
			.to(function (ms) {
				return new AST.LoopCount(ms.head, ms.tail);
			});
	}),

	// <declare-function-value> ::= fs:<function-def>* ⇒ AST.Items(fs)
	//     (the value of declare function: its definitions, each ended by ;, \pgfmath@local@@functions#1=#2;,
	//     pgfmathfunctions.code.tex 144-153; the spaces at the ends of a key value are removed before, KeyPart)
	declareFunctionValue: memo(function (): Parser<AST.Items<AST.FunctionDef>> {
		return rep(p.functionDef).to(function (fs) {
			return new AST.Items(fs);
		});
	}),

	// <function-params> ::= '(' ps:<comma-list1>(<macro-name>) ')' ⇒ ps | ( '(' ')' )? ⇒ []
	//     (the names of the arguments after the name of a function, of declare function and of function of \tikzmath; a
	//     function without arguments has empty parentheses or none: pgfmathfunctions.code.tex 161-188,
	//     tikzlibrarymath.code.tex 653-693)
	functionParams: memo(function (): Parser<List<string>> {
		return or(
			lit("(")
				.andr(fun(commaList1(p.macroName)))
				.andl(flit(")")),
			opt(lit("(").andl(flit(")"))).to((): List<string> => List.empty)
		);
	}),

	// <function-def> ::= name:<x-name> params:<function-params> '=' body:<capture>(<x-full>, <written-text>(';')) ';'
	//                      ⇒ AST.FunctionDef(name, params, body)
	//     (the name, the names of the arguments, pgfmathfunctions.code.tex 161-177, and the body, kept as written when it
	//     has a macro and read when the function is called, 179-203)
	functionDef: memo(function (): Parser<AST.FunctionDef> {
		return p
			.xName()
			.and(p.functionParams)
			.andl(flit("="))
			.and(fun(p.capture(p.xFull, p.writtenText(";"))))
			.andl(flit(";"))
			.to(function (npb) {
				return new AST.FunctionDef(npb.head.head, npb.head.tail, npb.tail);
			});
	}),

	// <tikzgraphforeachcolorednode> ::= c:<table-name-arg> m:<braced-macro-name>    ⇒ AST.ForEachColoredNode(c, m)
	//     (the color class and the macro that the code of operator calls with each node of it: ForEachColoredNode,
	//     \tikzgraphforeachcolorednode#1#2, tikzlibrarygraphs.code.tex 1566-1583; it keeps where they were read)
	tikzgraphforeachcolorednode: memo(function (): Parser<AST.ForEachColoredNode> {
		return p
			.tableNameArg()
			.and(p.bracedMacroName)
			.spanned()
			.to(({result, span}) => new AST.ForEachColoredNode(result.head, result.tail, span));
	}),

	// ======== the library math (section 23)

	// <tikzmath> ::= b:<arg>(<raw-text>('')) ⇒ AST.TikzMath(b) | b:<cs-name> ⇒ AST.TikzMath(b)
	//     (the body of \tikzmath, kept as written: its statements are read where the command runs, RunMath; a macro in
	//     place of the group is the body, which the statements read as a macro statement)
	tikzmath: memo(function (): Parser<AST.TikzMath> {
		return or(p.arg(fun(textRange(p.rawText("")))), textRange(p.csName())).to(function (b) {
			return new AST.TikzMath(b);
		});
	}),

	// <math-stmts> ::= <math-stmt>*
	mathStmts: memo(function (): Parser<List<AST.StmtType>> {
		return rep(p.mathStmt);
	}),

	// <math-stmt> ::= <math-plain-stmt> | !( <math-var>('=') '=' ) <macro-stmt>(<math-stmts>, <math-end>, <math-stmts>)
	//     (a statement of \tikzmath; a macro that no = follows (after its index) is a macro statement, which stands for
	//     statements of \tikzmath: ExpandStatement)
	mathStmt: memo(function (): Parser<AST.StmtType> {
		return or(
			p.mathPlainStmt(),
			not(() => p.mathVar(ruleOf(lit, "=")).andl(flit("="))).andr(
				fun(p.macroStmt(p.mathStmts, p.mathEnd, p.mathStmts).to((s): AST.StmtType => s))
			)
		);
	}),

	// <math-end> ::= !/[\s\S]/ ⇒ ""
	//     (the end of the text of the statements of \tikzmath, and of a range of a statement)
	mathEnd: memo(function (): Parser<string> {
		return not(regexLit(/^[\s\S]/)).to(function () {
			return "";
		});
	}),

	// <math-keyword>(W) ::= W &~/[\s({]/
	//     (a word at the start of a statement of \tikzmath, which a space, ( or { ends, as TikZ collects the word up to
	//     one of them: tikzlibrarymath.code.tex 192-211)
	mathKeyword: memoArg(function (W: () => Parser<string>): Parser<string> {
		return W().andl(fun(guard(regex(/^[\s({]/))));
	}),

	// <math-head> ::= <math-keyword>(w'let') | … | <math-keyword>(w'point')
	//     (a word of the table of the words of section 23, mathWords, at the start of a statement)
	mathHead: memo(function (): Parser<string> {
		return mathWordChoice((row) => p.mathKeyword(ruleOf(p.word, row.word)));
	}),

	// <math-keyword-stmt> ::= <math-keyword>(w'let') s:<math-let> ⇒ s | …
	//                       | <math-keyword>(w'point') s:<math-declare>('coordinate') ⇒ s
	//     (the statement of a word of the table of the words of section 23, mathWords: the rule of its row, which a
	//     declaration gives the type of its row)
	mathKeywordStmt: memo(function (): Parser<AST.StmtType> {
		const statements: Record<Exclude<MathWordRule, "math-declare">, () => Parser<AST.StmtType>> = {
			"math-let": p.mathLet,
			"math-for": p.mathFor,
			"math-if": p.mathIf,
			"math-function": p.mathFunction,
			"math-return": p.mathReturn,
			"math-print": p.mathPrint
		};
		return mathWordChoice((row) =>
			p
				.mathKeyword(ruleOf(p.word, row.word))
				.andr(row.rule === "math-declare" ? ruleOf(p.mathDeclare, row.type) : statements[row.rule])
		);
	}),

	// <math-let> ::= v:<math-var>('=') '=' ~/\s*/ r:<raw-text>('') within Arg(<raw-text>(';')) ';' ⇒ AST.MathLet(v, r)
	//     (the right side is the range up to ;, after the spaces after = (TikZ skips them: tikzlibrarymath.code.tex 15,
	//     335): one delimited argument, its contents when it is one group (62-63, 67-68), which the statement expands
	//     when it runs, MathLet)
	mathLet: memo(function (): Parser<AST.StmtType> {
		return p
			.mathVar(ruleOf(lit, "="))
			.andl(flit("="))
			.andl(fun(regex(/^\s*/)))
			.and(() =>
				withinArgument(
					() => textRange(p.rawText("")),
					() => p.rawText(";")
				)
			)
			.andl(flit(";"))
			.to((vr): AST.StmtType => new AST.MathLet(vr.head, vr.tail));
	}),

	// <math-for> ::= v:<math-var>(w'in') w'in' l:<fe-list> b:<arg>(<raw-text>('')) ';' ⇒ AST.MathFor(v, l, b)
	//     (the body is kept as written, run when the statement runs: RunMath)
	mathFor: memo(function (): Parser<AST.StmtType> {
		return p
			.mathVar(ruleOf(p.word, "in"))
			.andl(fun(p.word("in")))
			.and(p.feList)
			.and(mathBody)
			.andl(flit(";"))
			.to((vlb): AST.StmtType => new AST.MathFor(vlb.head.head, vlb.head.tail, vlb.tail));
	}),

	// <math-if> ::= c:<capture>(<x-full>, <written-before>(w'then')) w'then' t:<arg>(<raw-text>(''))
	//               e:( w'else' b:<arg>(<raw-text>('')) ⇒ b )? ';' ⇒ AST.MathIf(c, t, e)
	//     (the condition is a written value when it has a macro; the branches are kept as written, run when the
	//     statement runs: RunMath)
	mathIf: memo(function (): Parser<AST.StmtType> {
		return p
			.capture(p.xFull, p.writtenBefore(p.word("then")))
			.andl(fun(p.word("then")))
			.and(mathBody)
			.and(fun(opt(p.word("else").andr(mathBody))))
			.andl(flit(";"))
			.to((cte): AST.StmtType => new AST.MathIf(cte.head.head, cte.head.tail, cte.tail));
	}),

	// <math-function> ::= n:<x-name> ps:<function-params> b:<arg>(<raw-text>('')) ';'
	//                       ⇒ AST.MathFunctionDeclaration(n, ps, b)
	//     (the body is kept as written, run when the function is called: RunUserStatements)
	mathFunction: memo(function (): Parser<AST.StmtType> {
		return p
			.xName()
			.and(p.functionParams)
			.and(mathBody)
			.andl(flit(";"))
			.to((npb): AST.StmtType => new AST.MathFunctionDeclaration(npb.head.head, npb.head.tail, npb.tail));
	}),

	// <math-return> ::= e:<capture>(<x-full>, <written-text>(';')) ';' ⇒ AST.MathReturn(e)
	//     (the expression is a written value when it has a macro, read where the statement runs)
	mathReturn: memo(function (): Parser<AST.StmtType> {
		return p
			.capture(p.xFull, p.writtenText(";"))
			.andl(flit(";"))
			.to((e): AST.StmtType => new AST.MathReturn(e));
	}),

	// <math-print> ::= t:<braced-tex-text> ';' ⇒ AST.MathPrint(t)
	//     (the text is kept as written, read where the statement runs)
	mathPrint: memo(function (): Parser<AST.StmtType> {
		return p
			.bracedTexText()
			.andl(flit(";"))
			.to((t): AST.StmtType => new AST.MathPrint(t));
	}),

	// <math-declare>(T) ::= ns:<comma-list1>(<macro-name>) ';' ⇒ AST.MathDeclare(T, ns)
	//     (a declaration of the type T, which the row of the word in the table of the words gives: int is integer and
	//     point is coordinate, tikzlibrarymath.code.tex 424-445)
	mathDeclare: memoArg(function (T: AST.MathDeclared): Parser<AST.StmtType> {
		return commaList1(p.macroName)
			.andl(flit(";"))
			.to((ns): AST.StmtType => new AST.MathDeclare(T, ns));
	}),

	// <math-plain-stmt> ::= <math-keyword-stmt> until ';'
	//                     | '{' c:<raw-text>('') '}' ';' ⇒ AST.MathCode(c)
	//                     | v:<math-var>('=') '=' ~/\s*/ r:<raw-text>(';') ';' ⇒ AST.MathAssign(v, r)
	//                     | !<math-head> <math-call>
	//                     | ';' ⇒ AST.Nop(";")
	//     (a statement that starts with a word of the table of the words is the statement of the word, read up to the
	//     first ; out of braces, as TikZ collects a statement (tikzlibrarymath.code.tex 62-70, 158-169); where it
	//     cannot be read, SyntaxError tells the word: keywordStatement. The right side of an assignment is the range
	//     up to ;, after the spaces after = (TikZ skips them: 15, 335), read when the statement runs, by the type of the
	//     variable (MathAssign), where a group is one of the expression. The code is kept as written, run when the
	//     statement runs: RunUserStatements. A name that is no word starts a call statement. A ; alone is an empty
	//     statement, as the ; after a macro statement: .claude/rules/macro-design.md, rule 7)
	mathPlainStmt: memo(function (): Parser<AST.StmtType> {
		return or(
			keywordStatement(),
			lit("{")
				.andr(fun(textRange(p.rawText(""))))
				.andl(flit("}"))
				.andl(flit(";"))
				.to((c): AST.StmtType => new AST.MathCode(c)),
			p
				.mathVar(ruleOf(lit, "="))
				.andl(flit("="))
				.andl(fun(regex(/^\s*/)))
				.and(fun(textRange(p.rawText(";"))))
				.andl(flit(";"))
				.to((vr): AST.StmtType => new AST.MathAssign(vr.head, vr.tail)),
			not(p.mathHead).andr(p.mathCall),
			lit(";").to((): AST.StmtType => new AST.Nop(";"))
		);
	}),

	// <math-var>(E) ::= n:<macro-name> i:( !E i:<argument>(<math-index>) within <tex-argument> ⇒ i )? ⇒ AST.MathVar(n, i)
	//     (a variable of \tikzmath and the index after its name, one argument of TeX, whose braces are taken off once,
	//     before the word E that follows the variable: tikzlibrarymath.code.tex 305-342)
	mathVar: memoArg(function (E: () => Parser<unknown>): Parser<AST.MathVar> {
		return p
			.macroName()
			.and(
				fun(opt(not(E).andr(fun(withinRange(ruleOf<AST.Captured<AST.Text>>(p.argument, p.mathIndex), p.texArgument)))))
			)
			.to(function (ni) {
				return new AST.MathVar(ni.head, ni.tail);
			});
	}),

	// <math-index> ::= <capture>(<math-index-text>, <written-text>(''))
	//     (the index of a variable of \tikzmath, without the braces of the argument, which is expanded in full where it is
	//     used: \edef in an assignment, \csname in a use, tikzlibrarymath.code.tex 329-334, 400-405)
	mathIndex: memo(function (): Parser<AST.Captured<AST.Text>> {
		return p.capture(p.mathIndexText, p.writtenText(""));
	}),

	// <math-index-text> ::= <text-value>(t:/[^\\]*/ ⇒ Trim(t))
	//     (the characters of an index: any but a control sequence)
	mathIndexText: memo(function (): Parser<AST.Text> {
		return textRule(() => regexLit(/^[^\\]*/).to(TikzUtil.trim))();
	}),

	// <math-coordinate> ::= c:<calc>(<math-end>) within Arg(<raw-text>('')) ⇒ AST.Coord(None, AST.CalcCoord(c))
	//     (the right side of an assignment to a coordinate: a calc to the end of the range, as TikZ puts the right side,
	//     a delimited argument, in ($ $), tikzlibrarymath.code.tex 347-362)
	mathCoordinate: memo(function (): Parser<AST.Coord> {
		return withinArgument(
			() => p.calc(p.mathEnd),
			() => p.rawText("")
		).to(function (c) {
			return new AST.Coord(none, new AST.CalcCoord(c));
		});
	}),

	// <fe-head-item> ::= o:<options> ⇒ o | '/'? v:<macro-name> ⇒ AST.Text(v)
	feHeadItem: memo(function (): Parser<AST.ForeachHeadItemType> {
		return or(
			p.options().to(function (o): AST.ForeachHeadItemType {
				return o;
			}),
			opt(lit("/")).andr(textRule(p.csName))
		);
	}),

	// <fe-list> ::= <arg>(<fe-list-items>) | <whole-macro>(<fe-list-items>, "list")
	//     (a group is an undelimited argument, pgffor.code.tex 86-89; \foreach \x in \L: the macro expanded once and its
	//     value read as the list, as pgffor does, \pgffor@macro@list, pgffor.code.tex 86-87, a place of a macro of
	//     section 20)
	feList: memo(function (): Parser<AST.ForeachListType> {
		return or(
			p.arg(p.feListItems),
			p.wholeMacro(p.feListItems, "list").to(function (u): AST.ForeachListType {
				return u;
			})
		);
	}),

	// <fe-list-items> ::= items:<fe-items> ⇒ AST.ForeachItems(items)
	//     (the items of the list as one value, like the value of the macro of \foreach \x in \L; it keeps where it was
	//     read, whose text expand list expands: WrittenText, ExpandedList)
	feListItems: memo(function (): Parser<AST.ForeachItems> {
		return p
			.feItems()
			.spanned()
			.to(function (s) {
				return new AST.ForeachItems(s.result, s.span);
			});
	}),

	// <fe-items> ::= <fe-items-of>(<fe-value>)
	//     ({} has no items; { } has one, of a space; {a,,b} has three, as in TikZ)
	feItems: memo(function (): Parser<List<AST.ForeachItemType>> {
		return p.feItemsOf(p.feValue);
	}),

	// <fe-items-of>(I) ::= ( &~'}' | !~/[\s\S]/ ) ⇒ [] | <comma-list1>(I)
	//     (the items of a list of \foreach, each read by I: the list of \foreach, and the lists of numbers, which TikZ
	//     runs through by \foreach)
	feItemsOf: memoArg(function (I: Lazy<AST.ForeachItemType>): Parser<List<AST.ForeachItemType>> {
		return or(
			// (also an empty value read alone)
			or(guard(tlit("}")), not(regex(/^[\s\S]/))).to(function (): List<AST.ForeachItemType> {
				return List.empty;
			}),
			commaList1(I)
		);
	}),

	// <fe-value> ::= ~/\s*/ x:<fe-dots>(<fe-context>(''), <raw-text>('')) within Arg(<fe-item>(',#')) ⇒ x
	//     (the value of an item: the spaces before it left out, \pgfutil@ifnextchar of \pgffor@scan, pgffor.code.tex 159;
	//     a group alone its contents, the delimited argument of \pgffor@scanone#1, (161); a group with spaces after it is
	//     kept. The value is as written: \foreach keeps it unexpanded, \pgffor@value)
	feValue: memo(function (): Parser<AST.ForeachItemType> {
		return regex(/^\s*/).andr(
			fun(
				withinArgument(
					() =>
						p.feDots(
							() => p.feContext(""),
							() => p.rawText("")
						),
					() => p.feItem(",#")
				)
			)
		);
	}),

	// <fe-dots>(C, I) ::= pre:C ~'...' post:I ⇒ AST.ForeachDots(pre + "..." + post, pre, post) | t:I ⇒ AST.ForeachValue(t)
	//     (the value split at its first ... outside groups, \pgffor@dots@in@#1...#2 and \pgffor@@handledots#1...#2,
	//     pgffor.code.tex 166, 278; a value without ... is its text)
	feDots: memoArg(function (C: Lazy<UserText>, I: Lazy<UserText>): Parser<AST.ForeachItemType> {
		return or(
			Parsers.lazyParser(C)()
				.andl(ftlit("..."))
				.and(I)
				.to(function (pp): AST.ForeachItemType {
					return new AST.ForeachDots(UserText.of(pp.head + "..." + pp.tail), pp.head, pp.tail);
				}),
			Parsers.lazyParser(I)().to(function (t): AST.ForeachItemType {
				return new AST.ForeachValue(t);
			})
		);
	}),

	// <fe-context>(S) ::= parts:( <fe-part>('.' + S) | !~'...' ~'.' )* ⇒ Join(parts)
	//     (the text before the ... of an item: read as <fe-item>(S), up to the first ...)
	feContext: memoArg(function (S: string): Parser<UserText> {
		return rep(or(p.fePart("." + S), not(tlit("...")).andr(ftlit(".")))).to(function (parts) {
			return UserText.of(parts.mkString(""));
		});
	}),

	// <fe-item>(S) ::= parts:<fe-part>(S)* ⇒ Join(parts)
	// (an item is its text as written: \foreach keeps a value unexpanded, \pgffor@value; the parentheses and the braces
	// only make where it ends)
	feItem: memoArg(function (S: string): Parser<UserText> {
		return rep(p.fePart(S)).to(function (parts) {
			return UserText.of(parts.mkString(""));
		});
	}),

	// <fe-part>(S) ::= ~'(' x:<fe-item>('') ~')' ⇒ "(" + x + ")" | <raw-group> | <tex-token> | ~/[^(){}\\%<S>]+/
	//     (a part of an item of \foreach, before the characters S)
	fePart: memoArg(function (S: string): Parser<string> {
		return or(
			tlit("(")
				.andr(function () {
					return p.feItem("");
				})
				.andl(ftlit(")"))
				.to(function (x) {
					return "(" + x + ")";
				}),
			p.rawGroup,
			p.texToken,
			regex(new RegExp("^[^(){}\\\\%" + escapeClass(S) + "]+"))
		);
	}),

	// <fe-body> ::= w'\foreach' head:<fe-head> w'in' list:<fe-list> inner:(<fe-body> as body) ⇒ [AST.Foreach(head, list, inner)]
	//             | s:(<options-scope>(<stmts>) as body) ⇒ [s]
	//             | <arg>(<stmts> as body)
	//             | <stmts-until-semicolon> as body
	// (pgffor collects a body that is not in braces up to the first ';': \pgffor@collectbody, pgffor.code.tex 97-133; the
	// body is a macro body, \pgffor@body: as body, the owner decided, 2026-11-16. Where no ';' follows, the body is the
	// text to the end of the reading, <stmts-until-semicolon>: TikZ reads on to the end of the file, File ended while
	// scanning use of \pgffor@next, section 38, issue-foreach-unended)
	feBody: memo(function (): Parser<List<AST.StmtType>> {
		return or(
			p
				.word("\\foreach")
				.andr(p.feHead)
				.andl(fun(p.word("in")))
				.and(p.feList)
				.and(fun(asBody(p.feBody)))
				.to(function (vli) {
					return List.empty.prepend<AST.StmtType>(new AST.Foreach(vli.head.head, vli.head.tail, vli.tail));
				}),
			asBody(function () {
				return p.optionsScope(p.stmts);
			}).to(function (s) {
				return List.empty.prepend<AST.StmtType>(s);
			}),
			p.arg(fun(asBody(p.stmts))),
			asBody(p.stmtsUntilSemicolon)
		);
	}),

	// <calendar-stmt> ::= w'\calendar' c:<calendar-rest> ⇒ c
	calendarStmt: memo(function (): Parser<AST.Calendar> {
		return p.word("\\calendar").andr(p.calendarRest);
	}),

	// <calendar-rest> ::= items:<cal-item>* e:( ';' ⇒ AST.ParsedPart(None) | stopped ⇒ AST.AfterCall(<calendar-rest>) )
	//                     ⇒ AST.Calendar(items, e)
	//     (a calendar whose reading stopped at an open call after at reads the rest of the calendar, its items and its
	//     ';', after it where the call is used: Calendar)
	calendarRest: memo(function (): Parser<AST.Calendar> {
		return rep(p.calItem)
			.and(
				fun(
					or(
						lit(";").to(function (): AST.Calendar["end"] {
							return new AST.ParsedPart(none);
						}),
						stopped().to(function (): AST.Calendar["end"] {
							return new AST.AfterCall(p.calendarRest);
						})
					)
				)
			)
			.to(function (ie) {
				return new AST.Calendar(ie.head, ie.tail);
			});
	}),

	// <cal-item> ::= <options> | name:<name-in-parens> ⇒ AST.NodeItem.Name(name) | w'at' at:<coord-expr> ⇒ AST.NodeItem.At(at)
	//              | w'if' '(' cond:<cal-cond> ')' then:<cal-action> ( w'else' otherwise:<cal-action> )?
	//                  ⇒ AST.CalendarIf(cond, then, otherwise)
	calItem: memo(function (): Parser<AST.CalendarItemType> {
		return or(
			p.options,
			p.nameInParens().to(function (n): AST.CalendarItemType {
				return new AST.NodeItem.Name(n);
			}),
			atItem().to((c): AST.CalendarItemType => c),
			p
				.word("if")
				.andr(flit("("))
				.andr(p.calCond)
				.andl(flit(")"))
				.and(p.calAction)
				.and(fun(opt(p.word("else").andr(p.calAction))))
				.to(function (cto): AST.CalendarItemType {
					return new AST.CalendarIf(cto.head.head, cto.head.tail, cto.tail);
				})
		);
	}),

	// <cal-action> ::= s:<options-scope>(<stmts>) ⇒ [s]
	//                | <arg>(<stmts>)
	//                | opts:<options> ⇒ [AST.TikzSet(opts.keys)]
	// (a group is the undelimited argument of the code, \tikz@lib@cal@if@code#1#2, tikzlibrarycalendar.code.tex 409,
	// a code that starts with options the scope of the scopes library, read by <options-scope> as the body of
	// <fe-body>; options are \tikzset{options}: \tikz@lib@cal@if@else@opt, 415)
	calAction: memo(function (): Parser<List<AST.StmtType>> {
		return or(
			p.optionsScope(p.stmts).to(function (s) {
				return List.empty.prepend<AST.StmtType>(s);
			}),
			p.arg(p.stmts),
			p.options().to(function (o) {
				return List.empty.prepend<AST.StmtType>(new AST.TikzSet(o.keys));
			})
		);
	}),

	// <cal-cond> ::= <comma-list1>(<cal-test>)
	calCond: memo(function (): Parser<List<AST.CalTestType>> {
		return commaList1(p.calTest);
	}),

	// <cal-test> ::= w'weekend' ⇒ AST.Weekend() | w'day' w'of' w'month' '=' n:/[0-9]+/ ⇒ AST.DayOfMonth(n)
	calTest: memo(function (): Parser<AST.CalTestType> {
		return or(
			p.word("weekend").to(function (): AST.CalTestType {
				return new AST.Weekend();
			}),
			p
				.words("day of month")
				.andr(flit("="))
				.andr(fun(regexLit(/^[0-9]+/)))
				.to(function (n) {
					return new AST.DayOfMonth(n);
				})
		);
	}),

	// ======== 9. \graph

	// <graph-rest> ::= opts:<options>? body:<arg>(<graph-group>) ⇒ AST.Graph(opts, body)
	//     (the body is an undelimited argument: \tikz@lib@graphs@normal@main#1, tikzlibrarygraphs.code.tex 213)
	graphRest: memo(function (): Parser<AST.Graph> {
		return opt(p.options)
			.and(fun(p.arg(p.graphGroup)))
			.to(function (ob) {
				return new AST.Graph(ob.head, ob.tail);
			});
	}),

	// <graph-group> ::= opts:<options>? chains:<list>(( ',' | ';' ), ( <graph-foreach> | <graph-chain> ))
	//                       ⇒ AST.Graph.Group(opts, chains)
	//     (, and ; are the same separator of the chains: TikZ makes each ; a , before it reads the group,
	//     \tikz@lib@graph@semi@#1;, tikzlibrarygraphs.code.tex 478-491)
	graphGroup: memo(function (): Parser<AST.Graph.Group> {
		return opt(p.options)
			.and(
				fun(
					sepList(
						function () {
							return or(",", ";");
						},
						() => or(p.graphForeach, p.graphChain)
					)
				)
			)
			.to(function (oc) {
				return new AST.Graph.Group(oc.head, oc.tail);
			});
	}),

	// <graph-foreach> ::= w'\foreach' head:<fe-head> w'in' list:<fe-list>
	//                         body:( <arg>(<graph-group>) | f:<graph-foreach> ⇒ AST.Graph.Group(None, [Some(f)]) )
	//                         ⇒ AST.Graph.Foreach(head, list, body)
	//     (where a chain may start: \tikz@lib@graph@grab@name and \tikz@lib@graph@do@foreach,
	//     tikzlibrarygraphs.code.tex 799-844)
	graphForeach: memo(function (): Parser<AST.Graph.Foreach> {
		return p
			.word("\\foreach")
			.andr(p.feHead)
			.andl(fun(p.word("in")))
			.and(p.feList)
			.and(
				fun(
					or(p.arg(p.graphGroup), () =>
						p.graphForeach().to((f) => new AST.Graph.Group(none, List.fromArray([some(f)])))
					)
				)
			)
			.to((hlb) => new AST.Graph.Foreach(hlb.head.head, hlb.head.tail, hlb.tail));
	}),

	// <graph-chain> ::= first:<graph-element> rest:( op:<graph-edge-op> e:<graph-element> )* ⇒ AST.Graph.Chain(first, rest)
	graphChain: memo(function (): Parser<AST.Graph.Chain> {
		return p
			.graphElement()
			.and(
				fun(
					rep(
						p
							.graphEdgeOp()
							.and(p.graphElement)
							.to(function (oe) {
								return {op: oe.head, e: oe.tail};
							})
					)
				)
			)
			.to(function (fr) {
				return new AST.Graph.Chain(fr.head, fr.tail);
			});
	}),

	// <graph-edge-kind> ::= '<->' | '<-' | '-!-' | '->' | '--'
	//     (the kinds of the edges of a graph: between the elements of a chain, and the value of default edge kind)
	graphEdgeKind: memo(function (): Parser<AST.GraphEdgeKind> {
		return or(
			lit("<->").to((): AST.GraphEdgeKind => "<->"),
			lit("<-").to((): AST.GraphEdgeKind => "<-"),
			lit("-!-").to((): AST.GraphEdgeKind => "-!-"),
			lit("->").to((): AST.GraphEdgeKind => "->"),
			lit("--").to((): AST.GraphEdgeKind => "--")
		);
	}),

	// <graph-edge-op> ::= kind:<graph-edge-kind> opts:<options>? ⇒ AST.Graph.EdgeOp(kind, opts)
	graphEdgeOp: memo(function (): Parser<AST.Graph.EdgeOp> {
		return p
			.graphEdgeKind()
			.and(fun(opt(p.options)))
			.to(function (ko) {
				return new AST.Graph.EdgeOp(ko.head, ko.tail);
			});
	}),

	// <graph-element> ::= <arg>(<graph-group>) | !( '{' | w'\foreach' ) <graph-item>
	//     (a group is an undelimited argument: \pgfutil@ifnextchar\bgroup, tikzlibrarygraphs.code.tex 363, 448; { and
	//     \foreach start a group and a loop only, whose mistakes are not read as a name with a group or a macro)
	graphElement: memo(function (): Parser<AST.GraphElementType> {
		return or(p.arg(p.graphGroup), not(fun(or("{", p.word("\\foreach")))).andr(p.graphItem));
	}),

	// <graph-item> ::= '//' l:<sublayout> ⇒ AST.Graph.Sublayout(None, l.opts, l.body)
	//                | ref:<name-in-parens> opts:<options>? ⇒ AST.Graph.Node(Some(ref), None, None, None, opts)
	//                | n:<graph-new-node> r:( '//' l:<sublayout> ⇒ AST.Graph.Sublayout(Some(n), l.opts, l.body) | ε ⇒ n ) ⇒ r
	//     (an element with // is a sublayout, the node before it its subgraph node: TikZ looks for // in the text of the
	//     element first, \tikz@lib@graph@parse@node@text, tikzlibrarygraphs.code.tex 855-868, 985-990; a new node is read
	//     once, and is the subgraph node when // follows it)
	graphItem: memo(function (): Parser<AST.GraphElementType> {
		return or(
			lit("//")
				.andr(p.sublayout)
				.to(function (l) {
					return new AST.Graph.Sublayout(none, l.head, l.tail);
				}),
			p
				.nameInParens()
				.and(fun(opt(p.options)))
				.to(function (ro) {
					return new AST.Graph.Node(some(ro.head), none, none, none, ro.tail);
				}),
			p.graphNewNode().into(function (n): Parser<AST.GraphElementType> {
				return or(
					lit("//")
						.andr(p.sublayout)
						.to(function (l) {
							return new AST.Graph.Sublayout(some(n), l.head, l.tail);
						}),
					success(n)
				);
			})
		);
	}),

	// <sublayout> ::= opts:<options>? body:<arg>(<graph-group>) ⇒ {opts, body}
	//     (the brace after the options is required: \tikz@lib@layout@node@opt, tikzlibrarygraphs.code.tex 1018-1021; the
	//     body is an undelimited argument, \tikz@lib@layout@start#1#2\pgf@stop, 1125)
	sublayout: memo(function (): Parser<Pair<Option<AST.Options>, AST.Graph.Group>> {
		return opt(p.options).and(fun(p.arg(p.graphGroup)));
	}),

	// <graph-new-node> ::= q:<graph-quoted> ( '/' text:<graph-text> )? opts:<options>? ⇒ AST.Graph.Node(None, Some(q), None, text, opts)
	//                    | name:( <capture>(<graph-name>, <written-text>('')) within <graph-name-text>(~'__' | <stop-char>('-<[/,;"%')) )?
	//                        '__' text:( <raw-text>('') within Arg(<raw-text>('-<[,;"%/')) ) !~'/' opts:<options>?
	//                        ⇒ AST.Graph.Node(None, None, name, Some(text), opts)
	//                    | name:( <capture>(<graph-name>, <written-text>('')) within <graph-name-text>(<stop-char>('-<[/,;"%')) )
	//                        ( '/' text:<graph-text> )? opts:<options>?
	//                        ⇒ AST.Graph.Node(None, None, Some(name), text, opts)
	//                    | '/' text:<graph-text> opts:<options>? ⇒ AST.Graph.Node(None, None, None, Some(text), opts)
	//     (the '/' of a text is not the first of a //; a node without '/' that has __ is split at its first __ as at a
	//     '/', and one with a '/' is split at the '/': \tikz@lib@parse@normal@node, tikzlibrarygraphs.code.tex 886-905,
	//     940)
	graphNewNode: memo(function (): Parser<AST.Graph.Node> {
		var text = function () {
			return opt(
				lit("/")
					.andl(fun(not(tlit("/"))))
					.andr(p.graphText)
			);
		};
		const delimiter = p.stopChar('-<[/,;"%');
		const name = (E: Parser<unknown>) =>
			withinRange(
				() => p.capture(p.graphName, p.writtenText("")),
				() => p.graphNameText(E)
			);
		return or(
			p
				.graphQuoted()
				.and(text)
				.and(fun(opt(p.options)))
				.to(function (qto) {
					return new AST.Graph.Node(none, some(qto.head.head), none, qto.head.tail, qto.tail);
				}),
			opt(name(or(tlit("__"), delimiter)))
				.andl(fun(lit("__")))
				.and(
					fun(
						withinArgument(
							() => textRange(p.rawText("")),
							() => p.rawText('-<[,;"%/')
						)
					)
				)
				.andl(fun(not(tlit("/"))))
				.and(fun(opt(p.options)))
				.to(function (nto) {
					return new AST.Graph.Node(none, none, nto.head.head, some(nto.head.tail), nto.tail);
				}),
			name(delimiter)
				.and(text)
				.and(fun(opt(p.options)))
				.to(function (nto) {
					return new AST.Graph.Node(none, none, some(nto.head.head), nto.head.tail, nto.tail);
				}),
			lit("/")
				.andl(fun(not(tlit("/"))))
				.andr(p.graphText)
				.and(fun(opt(p.options)))
				.to(function (to) {
					return new AST.Graph.Node(none, none, none, some(to.head), to.tail);
				})
		);
	}),

	// <graph-quoted> ::= '"' first:<graph-quoted-part> rest:( ~'""' x:<graph-quoted-part> ⇒ x )* ~'"' ⇒ [first, ...rest]
	// (TikZ reads the text up to the next " outside braces, and a "" goes on with a " between the parts:
	// \tikz@lib@graph@quote@parser"#1", tikzlibrarygraphs.code.tex 543-546)
	graphQuoted: memo(function (): Parser<List<AST.Graph.QuotedPart>> {
		return lit('"')
			.andr(p.graphQuotedPart)
			.and(fun(rep(tlit('""').andr(p.graphQuotedPart))))
			.andl(ftlit('"'))
			.to(function (fr) {
				return fr.tail.prepend(fr.head);
			});
	}),

	// <graph-quoted-part> ::= ~/\s*/ us:<quoted-unit>* within Arg(<raw-text>('"')) ⇒ AST.Graph.QuotedPart(us)
	// (the white space at the start of a part is dropped: \pgfutil@ifnextchar after each " skips it, 386 and 396; the
	// part is then a delimited argument, its content when it is one group. The part keeps its range, the text of the
	// node as written)
	graphQuotedPart: memo(function (): Parser<AST.Graph.QuotedPart> {
		return regex(/^\s*/).andr(
			fun(
				withinArgument(
					() =>
						rep(p.quotedUnit)
							.spanned()
							.to((us) => new AST.Graph.QuotedPart(us.result, us.span)),
					() => p.rawText('"')
				)
			)
		);
	}),

	// <quoted-unit> ::= t:~/[A-Za-z0-9]+/ ⇒ AST.Graph.QuotedText(t)
	//                 | ~/\s+/ ⇒ AST.Graph.QuotedSpace()
	//                 | ~'\' t:~/[A-Za-z]+/ ~/\s*/ ⇒ AST.Graph.QuotedWord(AST.Graph.QuotedText(t))
	//                 | ~'\' c:<quoted-char> ⇒ AST.Graph.QuotedSymbol(c)
	//                 | ~'\' t:~/[^A-Za-z]/ ⇒ AST.Graph.QuotedSymbol(AST.Graph.QuotedText(t))
	//                 | <quoted-char>
	//                 | t:~/[^\s!-~]+/ ⇒ AST.Graph.QuotedText(t)
	//     (a unit of a text in quotes, as TeX writes its tokens out (\scantokens): a run of white space is one space, a
	//     control word is followed by one space, and each special character stands for its name)
	quotedUnit: memo(function (): Parser<AST.Graph.QuotedUnit> {
		return or(
			quotedText(/^[A-Za-z0-9]+/),
			regex(/^\s+/).to(() => new AST.Graph.QuotedSpace()),
			tlit("\\")
				.andr(fun(quotedText(/^[A-Za-z]+/)))
				.andl(fun(regex(/^\s*/)))
				.to((t) => new AST.Graph.QuotedWord(t)),
			tlit("\\")
				.andr(p.quotedChar)
				.to((c) => new AST.Graph.QuotedSymbol(c)),
			tlit("\\")
				.andr(fun(quotedText(/^[^A-Za-z]/)))
				.to((t) => new AST.Graph.QuotedSymbol(t)),
			p.quotedChar,
			quotedText(/^[^\s!-~]+/)
		);
	}),

	// <quoted-char> ::= c:~/[!-\/:-@\[-`{-~]/ ⇒ AST.Graph.QuotedChar(c)
	quotedChar: memo(function (): Parser<AST.Graph.QuotedChar> {
		const characters = TikzUtil.keysOf(QUOTED_CHARACTER_NAMES);
		return regex(new RegExp("^[" + characters.map((c) => "\\" + c).join("") + "]")).into(function (t) {
			const c = characters.find((k) => k === t);
			return c === undefined ? Parsers.failure("a special character expected") : success(new AST.Graph.QuotedChar(c));
		});
	}),

	// <graph-name> ::= <argument>(~/\s*/ parts:( <tip-name-group> | ~/[^{}%\\]+/ )+ ⇒ AST.Name([Join(parts)]))
	//     (a name of a node, the whole of the text it is given, which the delimiters of a graph have cut as written,
	//     <graph-name-text>: one in the value of a macro is a character of the name. A control sequence is not read, so a
	//     name with a macro is a written value, expanded and read by this rule where it is used; TikZ \edefs the name,
	//     tikzlibrarygraphs.code.tex 898-901)
	graphName: memo(function (): Parser<AST.Name> {
		return p.argument(() =>
			nameOf(regex(/^\s*/).andr(fun(rep1(or(p.tipNameGroup, regex(/^[^{}%\\]+/))).to((parts) => parts.mkString("")))))
		);
	}),

	// <graph-name-text>(E) ::= ( !E ( <raw-group> | <tex-token> | ~/[^{}\\]/ ) )*
	//     (the range of the name of a node as written, up to E outside the groups: TikZ looks for the characters after a
	//     name as they are written, \pgfutil@ifnextchar, tikzlibrarygraphs.code.tex 855-951)
	graphNameText: memoArg(function (E: Parser<unknown>): Parser<List<string>> {
		return rep(not(fun(E)).andr(fun(or(p.rawGroup, p.texToken, regex(/^[^{}\\]/)))));
	}),

	// <graph-text> ::= '"' t:( ~/[^"]*/ within Arg(~/[^"]*/) ) ~'"' ~/([^-<\[,;{}"%\/]|\/(?!\/))*/ ⇒ t
	//     (after the quotes, the rest of the node is dropped: \tikz@lg@slash@quote"#1"#2\pgf@stop, 916-922)
	//                | <raw-text>('') within Arg(<list1>(~'/' !~'/', <raw-text>('-<[,;"%/')))
	//     (the text after the first '/', with the other '/': the inside of the quotes, or the text with its groups and
	//     its control sequences, which hide ',' and '-': a delimited argument, \tikz@lib@parse@node@with@slash,
	//     tikzlibrarygraphs.code.tex 907-938; it stops before a // outside braces, which starts a sublayout:
	//     <graph-item>)
	graphText: memo(function (): Parser<AST.SourceSpan> {
		const quoted = /^[^"]*/;
		return or(
			lit('"')
				.andr(fun(withinArgument(() => textRange(regex(quoted)), fun(regex(quoted)))))
				.andl(ftlit('"'))
				.andl(fun(regex(/^(?:[^-<\[,;{}"%\/]|\/(?!\/))*/))),
			withinArgument(
				() => textRange(p.rawText("")),
				() => sepList1(fun(tlit("/").andl(fun(not(tlit("/"))))), () => p.rawText('-<[,;"%/'))
			)
		);
	}),

	// ======== 10. coordinates

	// <coord-expr> ::= '+' '+' c:<coord-place> ⇒ AST.CoordExpr("++", c) | '+' c:<coord-place> ⇒ AST.CoordExpr("+", c)
	//                | c:<coord> ⇒ AST.CoordExpr("", c) | <open-call>(<coord-expr>)
	//     (a macro at the place of a coordinate, whose value is one coordinate: TikZ expands the control sequence at the
	//     place of a point once and reads the point again, \tikz@scan@one@point, tikz.code.tex 5182-5198)
	coordExpr: memo(function (): Parser<AST.CoordExprType> {
		return or(
			lit("+")
				.andl(flit("+"))
				.andr(p.coordPlace)
				.to(function (c): AST.CoordExprType {
					return new AST.CoordExpr("++", c);
				}),
			lit("+")
				.andr(p.coordPlace)
				.to(function (c): AST.CoordExprType {
					return new AST.CoordExpr("+", c);
				}),
			p.coord().to(function (c): AST.CoordExprType {
				return new AST.CoordExpr("", c);
			}),
			p.openCall(p.coordExpr)
		);
	}),

	// <coord-place> ::= <coord> | <open-call>(<coord-place>)
	//     (the point after + and ++, also a macro: its value is a point without +, and a macro in it is expanded too, as
	//     at the place of a coordinate)
	coordPlace: memo(function (): Parser<AST.CoordPlaceType> {
		return or(
			p.coord().to(function (c): AST.CoordPlaceType {
				return c;
			}),
			p.openCall(p.coordPlace)
		);
	}),

	// <coord> ::= '(' c:<coordinate-value> within <paren-text> ')' ⇒ c
	//     (the inside of the parentheses, up to the matching ')': \tikz@scan@no@calculator#1(#2), tikz.code.tex 5230)
	coord: memo(function (): Parser<AST.CoordType> {
		return lit("(")
			.andr(fun(withinRange(p.coordinateValue, p.parenText)))
			.andl(flit(")"));
	}),

	// <coordinate-value> ::= opts:<options>? body:<argument>(<coord-content-value>) ⇒ AST.Coord(opts, body)
	//     (the inside after the options is a delimited argument, one group of which is its contents: TikZ reads it as
	//     #2 of \tikz@scan@no@calculator#1(#2), expands it and reads it again as #2 of \tikz@@scan@@no@calculator#1(#2),
	//     tikz.code.tex 5230-5234; the spaces around it are not read, section 38, issue-spaces-accepted)
	coordinateValue: memo(function (): Parser<AST.CoordType> {
		return opt(p.options)
			.and(fun(p.argument(p.coordContentValue)))
			.to(({head, tail}) => new AST.Coord(head, tail));
	}),

	// <coord-content-value> ::= <hv-coord> | <vh-coord> | <coord-atom>
	//     (a complete coordinate body has one grammar, also when it is supplied by a macro: the written syntax first)
	//     (a bare left side and a body without an operator use the same reading once)
	coordContentValue: memo(function (): Parser<AST.CoordBodyType> {
		const compose = (first: AST.CoordType): Parser<AST.CoordBodyType> =>
			p
				.perpOperator()
				.and(p.perpSide)
				.to(({head, tail}) => (head === "-" ? new AST.HV(first, tail) : new AST.VH(first, tail)));
		return or(
			p.perpGroup().into((first) => compose(new AST.Coord(none, first))),
			p.coordAtom().into((first) => or(compose(new AST.Coord(none, first)), success(first)))
		);
	}),

	// A bare operand has the same alternatives as a complete body, up to the written operator.
	coordAtom: memo(function (): Parser<AST.CoordBodyType> {
		const written = p.writtenUpto(p.perpSeparator());
		return or(
			lit("$")
				.andr(() => p.calc(ruleOf(lit, "$")))
				.andl(flit("$"))
				.to((calc): AST.CoordBodyType => new AST.CalcCoord(calc)),
			p.csCoord,
			p.wholeMacro(ruleOf<AST.CoordBodyType>(p.argument, p.coordContentValue), "place").andl(() => guard(p.coordEnd)),
			p.coordCall,
			p.capture(p.coordPart, written)
		);
	}),

	coordEnd: memo(function (): Parser<unknown> {
		return or(")", "}", p.perpOperator, not(regexLit(/^[\s\S]/)));
	}),

	// A definition may take the whole tail as its arguments. Otherwise only ordinary coordinate parts may be expanded.
	coordCall: memo(function (): Parser<AST.MacroCall<AST.CoordBodyType>> {
		const until = p.perpSeparator();
		const argumentEnd = or(p.perpSeparator, p.stopChar(",:."));
		const call = guard(p.loneCs)
			.andr(() => guard(p.writtenUpto(until)))
			.and(p.loneCs)
			.and(() => p.partUpto(argumentEnd))
			.andl(() => guard(p.coordEnd))
			.to(
				({head, tail}) =>
					new AST.MacroCall(
						head.tail,
						ruleOf<AST.CoordBodyType>(p.argument, p.coordContentValue),
						tail,
						head.head,
						p.coordPart
					)
			);
		return staged(call, Parsers.failure("a macro call read again"));
	}),

	// ======== 11. the inside of coordinates

	// <hv-coord> ::= p:<perp-side> '-' '|' q:<perp-side> ⇒ AST.HV(p, q)
	// <vh-coord> ::= p:<perp-side> '|' '-' q:<perp-side> ⇒ AST.VH(p, q)
	perpOperator: memo(function (): Parser<string> {
		return or(lit("-").andl(flit("|")), lit("|").andl(flit("-")));
	}),

	// <perp-side> ::= body:( <perp-group> &<coord-end> | <coord-atom> ) ⇒ AST.Coord(None, body)
	//     (a side is a delimited argument, ({#2}|-{#3}), tikz.code.tex 5436-5463, which ends before a -| or a |-
	//     outside the groups or an unmatched ')'. Arg takes the braces off a side that is one group only: such a side is
	//     the group, followed by the end of the side; another side keeps its text, a <coord-atom>, whose macro is read
	//     again as the argument of the coordinate: (\t |- b) with \def\t{{a}}. No option list is scanned here:
	//     \tikz@parse@vhdone calls \tikz@@@scan@@absolute, 5463-5470. The spaces around it are not read: section 38,
	//     issue-spaces-accepted. The two forms read one delimited argument, without a left recursion: section 1, the row
	//     of <argument>(X) within B)
	perpSide: memo(function (): Parser<AST.CoordType> {
		return or(
			p.perpGroup().andl(() => guard(p.coordEnd)),
			p.coordAtom
		).to((body) => new AST.Coord(none, body));
	}),

	// <perp-group> ::= ~/\s*/ x:<argument>(<coord-content-value>) within <raw-group> ⇒ x
	//     (a side that is one group, the delimited argument of its contents, which may be a perpendicular coordinate
	//     itself: ({a -| b} |- c); also the bare left side of <coord-content-value>, read once)
	perpGroup: memo(function (): Parser<AST.CoordBodyType> {
		return regex(/^\s*/).andr(fun(withinRange(ruleOf<AST.CoordBodyType>(p.argument, p.coordContentValue), p.rawGroup)));
	}),

	perpSeparator: memo(function (): Parser<string> {
		return regex(/^(?:-\s*\||\|\s*-)/);
	}),

	// <coord-part> ::= <polar-coord> | <xy-coord> | <node-coord>
	coordPart: memo(function (): Parser<AST.Polar | AST.XY | AST.NodeCoord> {
		return or(p.polarCoord, p.xyCoord, p.nodeCoord);
	}),

	// <cs-coord> ::= name:<cs-header> list:<part-upto>(<perp-separator>) ⇒ AST.CsCoord(name, list)
	// (the name of the system and its list as written: the system named reads the list where it is used, by its own
	// list rule, \tikz@parse@coordinatesystem#1(#2 cs:#3), tikz.code.tex 5274)
	csCoord: memo(function (): Parser<AST.CsCoord> {
		return p
			.csHeader()
			.and(() => p.partUpto(p.perpSeparator()))
			.to(function (nl) {
				return new AST.CsCoord(nl.head, nl.tail);
			});
	}),

	csHeader: memo(function (): Parser<AST.Text | AST.WholeMacro<AST.Text>> {
		return or(p.csKind, p.wholeMacro(p.csNameValue, "place"))
			.andl(fun(p.word("cs")))
			.andl(flit(":"));
	}),

	// <cs-kind> ::= /[^\\(){}\[\]:;,$|]+?(?=\s+cs\s*:)/
	// (the name is the text before " cs:", \tikz@parse@coordinatesystem, tikz.code.tex 5274)
	csKind: memo(function (): Parser<AST.Text> {
		return p.csNameValue().andl(fun(guard(p.word("cs"))));
	}),

	csNameValue: memo(function (): Parser<AST.Text> {
		return p.textValue(fun(regexLit(/^[^\\(){}\[\]:;,$|=]+?(?=\s+cs\s*:|\s*$)/)));
	}),

	// <cs-key-list> ::= <keylist>('')
	//     (the list of a system of keys: \tikzset{cs/.cd,…,#1}, tikz.code.tex 4999-5016)
	csKeyList: memo(function (): Parser<AST.KeyList> {
		return p.keylist("");
	}),

	// <bary-list> ::= items:<comma-list>(<bary-item>) ⇒ AST.BaryList(items)
	//     (the list of barycentric cs, \tikz@bary@dolist#1=#2,, tikz.code.tex 5110-5133)
	baryList: memo(function (): Parser<AST.BaryList> {
		return commaList(p.baryItem).to((items) => new AST.BaryList(items));
	}),

	// <bary-item> ::= name:<capture>(<node-name>, <written-text>('=')) '=' w:<capture>(<x-full>, <written-text>(','))
	//     ⇒ AST.BaryItem(name, w)
	baryItem: memo(function (): Parser<AST.BaryItem> {
		return p
			.capture(p.nodeName, p.writtenText("="))
			.andl(flit("="))
			.and(() => p.capture(p.xFull, p.writtenText(",")))
			.to(({head, tail}) => new AST.BaryItem(head, tail));
	}),

	// <polar-coord> ::= angle:<polar-angle> ':' r:<radius-spec> ⇒ AST.Polar(angle, r)
	polarCoord: memo(function (): Parser<AST.Polar> {
		return p
			.polarAngle()
			.andl(flit(":"))
			.and(p.radiusSpec)
			.to(function (ar) {
				return new AST.Polar(ar.head, ar.tail);
			});
	}),

	// <polar-angle> ::= d:<direction-name> &':' ⇒ AST.DirectionAngle(d) | e:<whole-expr> ⇒ AST.ExpressionAngle(e)
	polarAngle: memo(function (): Parser<AST.PolarAngle> {
		return or(
			p
				.directionName()
				.andl(fun(guard(":")))
				.to(function (d) {
					return new AST.DirectionAngle(d);
				}),
			p.wholeExpr().to(function (e) {
				return new AST.ExpressionAngle(e);
			})
		);
	}),

	// <xy-coord> ::= x:<whole-expr> ',' y:<whole-expr> ( ',' z:<whole-expr> )? ⇒ AST.XY(x, y, z)
	xyCoord: memo(function (): Parser<AST.XY> {
		return p
			.wholeExpr()
			.andl(flit(","))
			.and(p.wholeExpr)
			.and(fun(opt(lit(",").andr(p.wholeExpr))))
			.to(function (xyz) {
				return new AST.XY(xyz.head.head, xyz.head.tail, xyz.tail);
			});
	}),

	// <node-coord> ::= name:<node-ref-name> ( '.' anchor:<coord-anchor> )? ⇒ AST.NodeCoord(name, anchor)
	nodeCoord: memo(function (): Parser<AST.NodeCoord> {
		return p
			.nodeRefName()
			.and(fun(opt(lit(".").andr(p.coordAnchor))))
			.to(function (na) {
				return new AST.NodeCoord(na.head, na.tail);
			});
	}),

	// <coord-anchor> ::= <anchor-place>(<whole-expr>, '-|)')
	//     (the anchor in a coordinate (n.a), whose meaning the shape decides where it is used; : is the separator of a
	//     polar coordinate: TikZ stops at (a.0?10:180) too; a name ends before ')', '-|' and '|-')
	coordAnchor: memo(function (): Parser<AST.Expr | AST.Name> {
		return p.anchorPlace(p.wholeExpr, "-|)");
	}),

	// <anchor-place-value> ::= <anchor-place>(<x-full>, '')
	//     (the value of a key of an anchor name or an angle: anchor, growth parent anchor, parent anchor, child anchor,
	//     cs/anchor, label position, pin position, the anchor of the decorations)
	anchorPlaceValue: memo(function (): Parser<AST.Expr | AST.Name> {
		return p.anchorPlace(p.xFull, "");
	}),

	// <matrix-anchor> ::= n:<node-ref-name> '.' b:<coord-anchor> ⇒ AST.NodeCoord(n, Some(b))
	//                   | <anchor-place>(<x-full>, '')
	//     (the value of matrix anchor: an anchor of the matrix, or a node of a cell and its anchor, split at the first
	//     '.': \tikz@matrix@split#1.#2, tikz.code.tex 4000-4006, 4077-4080)
	matrixAnchor: memo(function (): Parser<AST.NodeCoord | AST.Expr | AST.Name> {
		return or(
			p
				.nodeRefName()
				.andl(flit("."))
				.and(p.coordAnchor)
				.to(function (nb): AST.NodeCoord | AST.Expr | AST.Name {
					return new AST.NodeCoord(nb.head, some<AST.Expr | AST.Name>(nb.tail));
				}),
			p.anchorPlace(p.xFull, "")
		);
	}),

	// <anchor-place>(E, S) ::= t:<anchor-place-name> &<anchor-place-end>(S) ⇒ AST.Name([t])
	//                        | e:E &<anchor-place-end>(S) ⇒ e
	//     (an anchor name or an angle: a name when the whole is one, else an expression E; its meaning is decided where
	//     it is used by the shape: AnchorOf, LabelPlace; \pgf@sh@reanchor, pgfmoduleshapes.code.tex 487-498. The braces
	//     are taken off where TeX reads an argument, by the procedure around: KeyValuePart, <label-pos>)
	anchorPlace: memoArg(function (E: Lazy<AST.Expr>, S: string): Parser<AST.Expr | AST.Name> {
		var end = function () {
			return guard(p.anchorPlaceEnd(S));
		};
		// (a whole name first: a word is a term of an expression too, a call of a function without arguments, which
		// AnchorOf reads as an angle)
		return or(nameOf(p.anchorPlaceName()).andl(end), Parsers.lazyParser(E)().andl(end));
	}),

	// <anchor-place-name> ::= /[A-Za-z][A-Za-z0-9 ]*/
	//     (the names of anchors and of directions: north east, corner 1, apex, above left; Name drops the spaces after it)
	anchorPlaceName: memo(function (): Parser<string> {
		return regexLit(/^[A-Za-z][A-Za-z0-9 ]*/);
	}),

	// <anchor-place-end>(S) ::= &/[<S>}]/ | !/[\s\S]/
	//     (the end of a place: a character of S, the end of a group, the end of the value)
	anchorPlaceEnd: memoArg(function (S: string): Parser<unknown> {
		return or(guard(regexLit(new RegExp("^[" + escapeClass(S) + "}]"))), not(regexLit(/^[\s\S]/)));
	}),

	// ======== 12. calc

	// <calc>(E) ::= first:<calc-item>(E) rest:<calc-rest>(E) ⇒ AST.Calc(first, rest)
	//     (a calc that E ends: '$' in ($ … $), the end of the range of the right side of an assignment of \tikzmath to a
	//     coordinate, <math-coordinate>)
	calc: memoArg(function (E: () => Parser<unknown>): Parser<AST.Calc> {
		return p
			.calcItem(E)
			.and(() => p.calcRest(E))
			.to(function (fr) {
				return new AST.Calc(fr.head, fr.tail);
			});
	}),

	// <calc-rest>(E) ::= ( op:( '+' | '-' ) t:<calc-item>(E) )*
	calcRest: memoArg(function (E: () => Parser<unknown>): Parser<List<{op: string; t: AST.CalcItem}>> {
		return rep(
			or("+", "-")
				.and(() => p.calcItem(E))
				.to(function (ot) {
					return {op: ot.head, t: ot.tail};
				})
		);
	}),

	// <calc-item>(E) ::= <calc-lead>(E) | <calc-term>
	calcItem: memoArg(function (E: () => Parser<unknown>): Parser<AST.CalcItem> {
		return or(
			p.calcLead(E).to((l): AST.CalcItem => l),
			p.calcTerm().to((t): AST.CalcItem => t)
		);
	}),

	// <calc-lead>(E) ::= &<lone-cs> f:( &<calc-factored>(E) ) c:<calc-call>(<calc-macro-value>, <calc-end>)
	//                    mods:<calc-mod>* rest:<calc-rest>(E) &E ⇒ AST.CalcLead(c, mods, rest, f)
	//     (a term that begins with a macro and reads both as a point followed by the rest of the calc and as a factor:
	//     the value of the macro decides where it is used, CalcTerms; it is read as between the two !, a number or a
	//     point (<calc-macro-value>). TikZ reads it as a factor, up to *(, tikzlibrarycalc.code.tex 151-164, and stops
	//     where the macro is a point: section 38, issue-variable-value)
	calcLead: memoArg(function (E: () => Parser<unknown>): Parser<AST.CalcLead> {
		return guard(p.loneCs)
			.andr(() => guard(() => p.calcFactored(E)))
			.and(fun(p.calcCall(p.calcMacroValue, p.calcEnd)))
			.and(fun(rep(p.calcMod)))
			.and(() => p.calcRest(E))
			.andl(() => guard(E))
			.to(({head, tail}) => new AST.CalcLead(head.head.tail, head.tail, tail, head.head.head));
	}),

	// <calc-factored>(E) ::= t:<calc-factor-term> rest:<calc-rest>(E) &E ⇒ AST.Calc(t, rest)
	//     (the calc from a term with a factor to its end)
	calcFactored: memoArg(function (E: () => Parser<unknown>): Parser<AST.Calc> {
		return p
			.calcFactorTerm()
			.and(() => p.calcRest(E))
			.andl(() => guard(E))
			.to(({head, tail}) => new AST.Calc(head, tail));
	}),

	// <calc-term> ::= c:<coord> mods:<calc-mod>* ⇒ AST.CalcTerm(None, c, mods)
	//               | <calc-factor-term>
	//               | c:<calc-call>(<calc-macro-value>, <calc-end>) mods:<calc-mod>* ⇒ AST.CalcTerm(None, c, mods)
	//     (TikZ reads a point after a written (, and else a factor up to *(, tikzlibrarycalc.code.tex 151-158: a term
	//     that begins with a macro and reads only as one of a factor and a point, where <calc-lead> does not, is that)
	calcTerm: memo(function (): Parser<AST.CalcTerm> {
		const term = function (c: AST.CalcPointType, mods: List<AST.CalcMod>): AST.CalcTerm {
			return new AST.CalcTerm(none, c, mods);
		};
		return or(
			p
				.coord()
				.and(fun(rep(p.calcMod)))
				.to((cm) => term(cm.head, cm.tail)),
			p.calcFactorTerm(),
			p
				.calcCall(p.calcMacroValue, p.calcEnd)
				.and(fun(rep(p.calcMod)))
				.to((cm) => term(cm.head, cm.tail))
		);
	}),

	// <calc-factor-term> ::= factor:<calc-factor> '*' c:<calc-point> mods:<calc-mod>* ⇒ AST.CalcTerm(Some(factor), c, mods)
	calcFactorTerm: memo(function (): Parser<AST.CalcTerm> {
		return p
			.calcFactor()
			.andl(flit("*"))
			.and(p.calcPoint)
			.and(fun(rep(p.calcMod)))
			.to(function (fcm) {
				return new AST.CalcTerm(some(fcm.head.head), fcm.head.tail, fcm.tail);
			});
	}),

	// <calc-point> ::= <coord> | <calc-call>(<calc-macro-value>, <calc-end>)
	//     (a point of calc after the * of a factor and of a target: a coordinate given at the place of a coordinate, also
	//     a macro, with or without its arguments, whose value is read where it is used by the one rule of the macros of
	//     calc, and must be a point there: ReadCall, ReadWholeMacro, CalcPoint. The call ends at the end of the point,
	//     which the rule of calc reads, where the open call of a path leaves the text after it to the levels around)
	calcPoint: memo(function (): Parser<AST.CalcPointType> {
		return or(
			p.coord().to(function (c): AST.CalcPointType {
				return c;
			}),
			p.calcCall(p.calcMacroValue, p.calcEnd)
		);
	}),

	// <calc-call>(R, E) ::= &<lone-cs> t:( &<written-text>('+-!$*:') ) n:<lone-cs> tail:<part-upto>(<stop-char>('+-!$*:'))
	//                       &E ⇒ AST.MacroCall(n, R, tail, t, R)
	//     (a macro at a place of calc that ends at E, the end of that place: the text after it up to the next operator
	//     or separator of calc is where its definition may take its arguments, ReadCall; a call that does not take it
	//     all is the text written, read by R: ReadWholeMacro. A macro followed by another operator is no call of the
	//     place: it is a part of the number there, read as written)
	calcCall: memoArg(function <T>(R: () => Parser<T>, E: () => Parser<unknown>): Parser<AST.WholeMacro<T>> {
		const call = guard(p.loneCs)
			.andr(() => guard(p.writtenText("+-!$*:")))
			.and(p.loneCs)
			.and(() => p.partUpto(p.stopChar("+-!$*:")))
			.andl(() => guard(E()))
			.to(({head, tail}): AST.WholeMacro<T> => new AST.MacroCall(head.tail, R, tail, head.head, R));
		// (in the stage of reading again, ReadRequired, the call matches nothing: the text is expanded)
		return staged(call, Parsers.failure("a macro call read again"));
	}),

	// <calc-end> ::= <stop-char>('+-!$') | !/[\s\S]/
	//     (what may follow a point of calc: a sign, a modifier, the end of the calc, or the end of the value of a macro)
	calcEnd: memo(function (): Parser<unknown> {
		return or(p.stopChar("+-!$"), not(regexLit(/^[\s\S]/)));
	}),

	// <calc-factor> ::= <capture>(<x-full-of>(<calc-chain>), <written-upto>(<calc-times>))
	//     (the written factor ends at the same * before a point as the factor expression; a group in it is parentheses
	//     of the expression, section 38, issue-expr-braces)
	calcFactor: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return p.capture(ruleOf(p.xFullOf, p.calcChain), p.writtenUpto(p.calcTimes()));
	}),

	// <calc-times> ::= '*' &<calc-point>
	//     (the * before the point of a term, where TikZ cuts the factor at *(, and before a macro of a point)
	calcTimes: memo(function (): Parser<unknown> {
		return lit("*").andl(fun(guard(p.calcPoint())));
	}),

	// <calc-chain> ::= <x-chain>(<x-term>, <calc-op>)
	//     (the chain of a factor of calc, which ends before the * of the point)
	calcChain: memo(function (): Parser<AST.Terms> {
		return p.xChain(p.xTerm, p.calcOp);
	}),

	// <calc-op> ::= !<calc-times> o:<x-infix> ⇒ o
	calcOp: memo(function (): Parser<string> {
		return not(p.calcTimes()).andr(p.xInfix);
	}),

	// <calc-mod> ::= '!' by:<calc-by> '!' target:<calc-target> ⇒ AST.CalcMod(by, target)
	calcMod: memo(function (): Parser<AST.CalcMod> {
		return lit("!")
			.andr(p.calcBy)
			.andl(flit("!"))
			.and(p.calcTarget)
			.to(function (bt) {
				return new AST.CalcMod(bt.head, bt.tail);
			});
	}),

	// <calc-by> ::= c:<coord> &<calc-by-end> ⇒ c | <calc-call>(<calc-macro-value>, <calc-by-end>) | <calc-amount>
	//     (between the two !: a point to project, or an amount; a macro alone there is either, as its value is:
	//     <calc-macro-value>, Modify; a macro followed by an operator is a part of the amount)
	calcBy: memo(function (): Parser<AST.CalcByType> {
		return or(
			p
				.coord()
				.andl(fun(guard(p.calcByEnd())))
				.to((c): AST.CalcByType => c),
			p.calcCall(p.calcMacroValue, p.calcByEnd),
			p.calcAmount().to((a): AST.CalcByType => a)
		);
	}),

	// <calc-by-end> ::= '!'
	//     (the end of the value between the two !)
	calcByEnd: memo(function (): Parser<unknown> {
		return lit("!");
	}),

	// <calc-macro-value> ::= <written-first>(<calc-value>, '')
	//     (the value of a macro of calc, at each of its places: a point or a number, which decides the kind of the start
	//     of a term (<calc-lead>) and of the value between the two ! (<calc-by>), and which must be a point at a place
	//     of a point (CalcPoint). A value with a control sequence is read after its whole expansion, ReadAt, so that
	//     its macros, (\a+\b) and (\n), show what it is)
	calcMacroValue: memo(function (): Parser<AST.CalcValueType> {
		return p.writtenFirst(p.calcValue, "");
	}),

	// <calc-value> ::= '(' !( <x-function-none> ')' ) n:<n-full> ')' !/[\s\S]/ ⇒ n | c:<coord> !/[\s\S]/ ⇒ c
	//                | <calc-amount>
	//     (a number first, an expression in parentheses whose words are functions without arguments of the table and
	//     which is not one name alone, (1+2), (2*pi); else a point, (a), (pi), (m-1-1), (1,1), (30:1); else the amount
	//     of a number without parentheses. TikZ reads the text of the macro as a number at these places,
	//     tikzlibrarycalc.code.tex 163-164, 239, and stops where it is a point: section 38, issue-variable-value)
	calcValue: memo(function (): Parser<AST.CalcValueType> {
		const end = () => not(regexLit(/^[\s\S]/));
		return or(
			lit("(")
				.andl(fun(not(p.xFunctionNone().andl(flit(")")))))
				.andr(p.nFull)
				.andl(flit(")"))
				.andl(fun(end()))
				.to((n): AST.CalcValueType => n),
			p
				.coord()
				.andl(fun(end()))
				.to((c): AST.CalcValueType => c),
			p.calcAmount().to((a): AST.CalcValueType => a)
		);
	}),

	// <calc-amount> ::= <capture>(<x-full-of>(<b-terms>), <written-text>('!'))
	//     (a group in the amount is parentheses of the expression, section 38, issue-expr-braces)
	calcAmount: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return p.capture(ruleOf(p.xFullOf, p.bTerms), p.writtenText("!"));
	}),

	// <calc-target> ::= c:<coord> ⇒ AST.CalcTarget(None, c)
	//                 | angle:<capture>(<whole-expr>, <written-text>(':')) ':' c:<calc-point> ⇒ AST.CalcTarget(Some(angle), c)
	//                 | c:<calc-call>(<calc-macro-value>, <calc-end>) ⇒ AST.CalcTarget(None, c)
	//     (TikZ reads a point after a written (, and else an angle up to :, tikzlibrarycalc.code.tex 340-352: a target
	//     that begins with a macro is an angle where a written : follows, and else a point)
	calcTarget: memo(function (): Parser<AST.CalcTarget> {
		const target = function (c: AST.CalcPointType): AST.CalcTarget {
			return new AST.CalcTarget(none, c);
		};
		return or(
			p.coord().to(target),
			p
				.capture(p.wholeExpr, p.writtenText(":"))
				.andl(flit(":"))
				.and(p.calcPoint)
				.to(function (ac) {
					return new AST.CalcTarget(some(ac.head), ac.tail);
				}),
			p.calcCall(p.calcMacroValue, p.calcEnd).to(target)
		);
	}),

	// ======== 13. options and key lists

	// <options> ::= '[' keys:<argument>(<keylist>('')) within <raw-text>(']') ~']' ⇒ AST.Options(keys)
	// (\tikz@parse@options#1], tikz.code.tex 2963; the options of an arrow tip, \pgf@arrows@meta@parsed#1[#2] and
	// \pgfarrows@initial@parser@[#1], pgfcorearrows.code.tex 290, 358: a delimited argument [#1], so that one group in
	// the [ ] is its contents, [{draw,red}] is draw and red; the spaces around it are not read: section 38,
	// issue-braced-options-commas)
	options: memo(function (): Parser<AST.Options> {
		return lit("[")
			.andr(fun(withinRange(ruleOf<AST.KeyList>(p.argument, ruleOf(p.keylist, "")), ruleOf(p.rawText, "]"))))
			.andl(ftlit("]"))
			.to(function (keys) {
				return new AST.Options(keys);
			});
	}),

	// <keylist>(E) ::= items:<comma-list>(<key-item>(E)) ⇒ AST.KeyList(items)
	keylist: memoArg(function (E: string): Parser<AST.KeyList> {
		return commaList(function () {
			return p.keyItem(E);
		}).to(function (items) {
			return new AST.KeyList(items);
		});
	}),

	// <key-item>(E) ::= <quote-item>(E)
	//                 | <edge-end-item>(E)
	//                 | <argument>(<key-assign>) within &/[^,}<E>]/ <raw-text>(',' + E)
	// (an item is a delimited argument, \pgfkeys@@normal#1,: an item that is one group is its contents, one key and
	// its value, \pgfkeys@unpack#1=#2= (pgfkeys.code.tex 389-402): {line width=2pt}; its commas are in the key; the
	// spaces around it are not read, after a group too: section 38, issue-braced-item-space)
	keyItem: memoArg(function (E: string): Parser<AST.KeyItemType> {
		return or(
			p.quoteItem(E).to(function (q): AST.KeyItemType {
				return q;
			}),
			p.edgeEndItem(E),
			withinRange(ruleOf<AST.KeyItem>(p.argument, p.keyAssign), () =>
				guard(regexLit(new RegExp("^[^,}" + escapeClass(E) + "]"))).andr(fun(p.rawText("," + E)))
			).to(function (k): AST.KeyItemType {
				return k;
			})
		);
	}),

	// <edge-end-item>(E) ::= &/[<>]/ plain:( &( <argument>(<key-assign>) within <raw-text>(',' + E) ) )
	//                        side:( '>' ⇒ "target" | '<' ⇒ "source" )
	//                        rest:( <quote-item>(E) | <text-value>(<raw-text>(',' + E)) )
	//                        ⇒ AST.EdgeEndItem(side, rest, plain)
	//     (an item that begins with > or <, read in both ways that it can mean, as the meaning depends on the options that
	//     it is in, which the evaluation knows (ApplyKeyList): what a node of a graph gives to the edges at it, the
	//     item without the > or the < as it is written, \pgfkeys@first@char of the first char syntax,
	//     tikzlibrarygraphs.code.tex 1223-1236; or a key, >=latex or <->)
	edgeEndItem: memoArg(function (E: string): Parser<AST.KeyItemType> {
		const raw = ruleOf(p.rawText, "," + E);
		return guard(regexLit(/^[<>]/))
			.andr(fun(guard(fun(withinRange(ruleOf<AST.KeyItem>(p.argument, p.keyAssign), raw)))))
			.and(
				fun(
					or(
						lit(">").to((): "target" | "source" => "target"),
						lit("<").to((): "target" | "source" => "source")
					)
				)
			)
			.and(
				fun(
					or(
						p.quoteItem(E).to((q): AST.Quote | AST.Text<UserText> => q),
						textRule(raw)().to((t): AST.Quote | AST.Text<UserText> => t)
					)
				)
			)
			.to(({head, tail}): AST.KeyItemType => new AST.EdgeEndItem(head.tail, tail, head.head));
	}),

	// <key-assign> ::= name:<raw-text>('=') value:( ~'=' v:<raw-text>('') ⇒ v )?    ⇒ AST.KeyItem(name, value)
	// (the key and the value of an item: before and after the first =, \pgfkeys@unpack#1=#2=)
	keyAssign: memo(function (): Parser<AST.KeyItem> {
		return textRange(p.rawText("="))
			.and(fun(opt(tlit("=").andr(fun(p.rawText("").spanned())))))
			.to(function (nv): AST.KeyItem {
				return new AST.KeyItem(
					nv.head,
					nv.tail.map((v) => v.span)
				);
			});
	}),

	// <key-call>(R) ::= <whole-macro>(R, "place") !/[\s\S]/
	//                 | &<lone-cs> t:( &<written-text>('') ) n:<lone-cs> tail:<part-upto>(<stop-char>('')) !/[\s\S]/
	//                   ⇒ AST.MacroCall(n, R, tail, t, R)
	//     (an item of a key list without a value that begins with a macro: the value that the macro gives, read by R, the
	//     key list of ApplyKeyList; its definition decides at use which of the text after it are its arguments,
	//     ReadCall, and an item that the call does not take whole is the item written, read by R: ReadWholeMacro)
	keyCall: memoArg(function <T>(R: () => Parser<T>): Parser<AST.WholeMacro<T>> {
		const end = not(regexLit(/^[\s\S]/));
		// (in the stage of reading again, ReadRequired, the call matches nothing: the text is expanded)
		const call = guard(p.loneCs)
			.andr(() => guard(p.writtenText("")))
			.and(p.loneCs)
			.and(() => p.partUpto(p.stopChar("")))
			.andl(fun(end))
			.to(({head, tail}): AST.WholeMacro<T> => new AST.MacroCall(head.tail, R, tail, head.head, R));
		return or(
			p
				.wholeMacro(R, "place")
				.andl(fun(end))
				.to((u): AST.WholeMacro<T> => u),
			staged(call, Parsers.failure("a macro call read again"))
		);
	}),

	// <raw-text>(S) ::= parts:( ~'{' g:<raw-text>('') ~'}' ⇒ "{" + g + "}" | <tex-token> | ~/[^{}\\<S>]+/ )* ⇒ Join(parts)
	//     (read in one scan of the text, as the rule is the end of many ranges: TikzUtil.rawTextLength)
	rawText: memoArg(function (S: string): Parser<UserText> {
		return Parsers.scan((text) => TikzUtil.rawTextLength(text, S))
			.spanned()
			.to(({span}) => UserText.of(span.text));
	}),

	// <key-path> ::= <list1>(~'/', <key-part>)
	//     (the parts of the name of a key or of a path of keys, the text of the name expanded (KeyName): separated by each
	//     / outside braces, where pgfkeys splits a path (\pgfkeys@splitter#1/#2/, pgfkeys.code.tex 579-598); no control
	//     sequence is left in a name expanded, so that one left is the error of ReadRequired)
	keyPath: memo(function (): Parser<List<List<UserText>>> {
		return p.keyPathWith("");
	}),

	keyItemPath: memo(function (): Parser<List<List<UserText>>> {
		return p.keyPathWith("=");
	}),

	keyPathWith: memoArg(function (S: string): Parser<List<List<UserText>>> {
		return sepList1(ftlit("/"), () => p.keyPart(S));
	}),

	// <key-part>(S) ::= <argument>(<list1>(~'/', <key-text>('/'))) within <key-text>('/' + S)
	//     (a part that is one group is the parts of its contents, as TeX takes the braces off a delimited argument, its /
	//     separating parts too: section 38, issue-braced-key-part; the spaces around it are not read)
	keyPart: memoArg(function (S: string): Parser<List<UserText>> {
		return withinRange(
			ruleOf<List<UserText>>(p.argument, () => sepList1(ftlit("/"), ruleOf(p.keyText, "/"))),
			ruleOf(p.keyText, "/" + S)
		);
	}),

	// <search-paths> ::= xs:<comma-list1>(<text-value>(<raw-text>(','))) ⇒ AST.Items(xs)
	//     (the paths of .search also, separated by each comma outside braces, each kept as written: a path is read by
	//     KeyPart and KeyName where an unknown key is searched (SearchAlso), as pgfkeys keeps the tokens of each path in
	//     the code of .unknown, pgfkeys.code.tex 1000-1018; an empty item is no path there)
	searchPaths: memo(function (): Parser<AST.Items<AST.Text<UserText>>> {
		return commaList1(textRule(ruleOf(p.rawText, ","))).to(function (xs) {
			return new AST.Items(xs);
		});
	}),

	// <key-text>(S) ::= parts:( <tip-name-group> | <key-square-group> | ~'[' | ~/[^\[{}\\<S>]+/ )* ⇒ Join(parts)
	//     (the text of a part of a name expanded: balanced groups and no control sequence)
	keyText: memoArg(function (S: string): Parser<UserText> {
		return rep(
			or(p.tipNameGroup, p.keySquareGroup, tlit("["), regex(new RegExp("^[^\\[{}\\\\" + escapeClass(S) + "]+")))
		).to(function (parts) {
			return UserText.of(parts.mkString(""));
		});
	}),

	// <key-square-group> ::= ~'[' t:<key-text>(']') ~']' ⇒ "[" + t + "]"
	//     (an equal sign in the options of an implicit arrow key is part of the arrow specification)
	keySquareGroup: memo(function (): Parser<string> {
		return tlit("[")
			.andr(() => p.keyText("]"))
			.andl(ftlit("]"))
			.spanned()
			.to(({span}) => span.text);
	}),

	// <assign-parts> ::= <list1>(~'/', <assign-part>)
	//     (the parts of a value of \foreach for its variables \x/\y: separated by each / outside braces,
	//     \pgffor@multiassignfinal#1/#2/\relax, pgffor.code.tex 252, and outside parentheses, unlike TikZ: section 38,
	//     issue-foreach-paren-slash)
	assignParts: memo(function (): Parser<List<UserText>> {
		return sepList1(ftlit("/"), p.assignPart);
	}),

	// <assign-part> ::= <raw-text>('') within Arg(( <raw-group> | <paren-group> | <tex-token> | ~/[^{}\\\/]/ )*)
	//     (each part a delimited argument, a part that is one group its contents, its spaces kept; a / in parentheses
	//     separates no parts; a parenthesis that is not closed is a character)
	assignPart: memo(function (): Parser<UserText> {
		return withinArgument(
			() => p.rawText(""),
			() => rep(or(p.rawGroup, p.parenGroup, p.texToken, regex(/^[^{}\\\/]/)))
		);
	}),

	// <fe-bound>(P, Q) ::= P v:<fe-bound-text>(Q) Q ⇒ v
	//     (a value before or after the ... of \foreach, as written, without the text P before the ... and the text Q after
	//     it: \pgffor@dots@stripcontext#1##1#2\pgffor@@stop, pgffor.code.tex 281; the whole value without P and Q. P and Q
	//     come from the input: the rule is built where they are known and kept by no memo, byArguments)
	feBound: function (P: UserText, Q: UserText): Parser<UserText> {
		return lit(P)
			.andr(fun(p.feBoundText(Q)))
			.andl(flit(Q));
	},

	// <fe-bound-text>(Q) ::= parts:( !( Q !~/[\s\S]/ ) ( <raw-group> | <tex-token> | ~/[\s\S]/ ) )* ⇒ Join(parts)
	//     (the text up to the Q at its end; Q comes from the input, as that of <fe-bound>)
	feBoundText: function (Q: UserText): Parser<UserText> {
		return rep(not(lit(Q).andl(fun(not(regex(/^[\s\S]/))))).andr(fun(or(p.rawGroup, p.texToken, regex(/^[\s\S]/))))).to(
			function (parts) {
				return UserText.of(parts.mkString(""));
			}
		);
	},

	// <fe-dots-bound> ::= c:<fe-letter> ⇒ { kind: "letter", letter: c } | x:<x-full> ⇒ { kind: "number", expr: x }
	//     (the value before the ... of \foreach, expanded: the letters when it begins with a letter, else an expression,
	//     \pgffor@dots@charcheck, pgffor.code.tex 443-466)
	feDotsBound: memo(function (): Parser<DotsBound> {
		return or(
			p.feLetter().to(function (c): DotsBound {
				return {kind: "letter", letter: c};
			}),
			p.xFull().to(function (x): DotsBound {
				return {kind: "number", expr: x};
			})
		);
	}),

	// <fe-letter> ::= c:~/[A-Za-z]/ ~/[\s\S]*/ ⇒ c
	//     (the first letter of a text that begins with one; TikZ does not read the rest, \pgffor@gobbletil@pgffor@@stop)
	feLetter: memo(function (): Parser<string> {
		return regex(/^[A-Za-z]/).andl(fun(regex(/^[\s\S]*/)));
	}),

	// <along-text>(O, C) ::= <along-item>(O, C)*
	// <along-item>(O, C) ::= ~/\s+/ ⇒ { kind: "space" } | ~'{' g:<raw-text>('') ~'}' ⇒ { kind: "char", text: g }
	//                      | t:<tex-token> ⇒ { kind: "char", text: t }
	//                      | ~/[<O>]/ f:<along-format>(C) ⇒ f | ~'$' ⇒ { kind: "math" } | c:~/[\s\S]/ ⇒ { kind: "char", text: c }
	//     (the text of text along path, its macros expanded, read by the tokens of TeX: a space stretches with fit to path
	//     stretching spaces; a group or a control sequence is one character (\space and \  are spaces that do not
	//     stretch: TextAlongPath); O starts a format, up to C (a delimiter is one character; no format without O); $
	//     switches the math mode:
	//     pgflibrarydecorations.text.code.tex 179-304)
	//     O and C come from the input (text format delimiters): the rule is built where they are known and kept by no memo
	//     (byArguments), and its format once
	alongText: function (O: string, C: string): Parser<List<AlongItem>> {
		var format: Parser<AlongItem> =
			O === "" ? Parsers.failure("no format delimiter") : tlit(O).andr(fun(p.alongFormat(C)));
		return rep(
			or(
				regex(/^\s+/).to(function (): AlongItem {
					return {kind: "space"};
				}),
				tlit("{")
					.andr(fun(p.rawText("")))
					.andl(ftlit("}"))
					.to(function (g): AlongItem {
						return {kind: "char", text: g};
					}),
				p.texToken().to(function (t): AlongItem {
					return {kind: "char", text: UserText.of(t)};
				}),
				format,
				tlit("$").to(function (): AlongItem {
					return {kind: "math"};
				}),
				regex(/^[\s\S]/u).to(function (c): AlongItem {
					return {kind: "char", text: UserText.of(c)};
				})
			)
		);
	},

	// <along-format>(C) ::= f:<along-format-body> within Arg(( <raw-group> | <tex-token> | !~/[<C>]/ ~/[\s\S]/ )*) ~/[<C>]/ ⇒ f
	//                     | ( <raw-group> | <tex-token> | ~/[\s\S]/ )* ⇒ { kind: "unclosed" }
	//     (a format: the delimited argument of TeX up to the closing delimiter, ##1|; a format without its closing
	//     delimiter is an error, as TeX stops, File ended while scanning use of \pgf@next:
	//     pgflibrarydecorations.text.code.tex 162-166, 256-267; C comes from the input, as that of <along-text>)
	alongFormat: function (C: string): Parser<AlongItem> {
		return or(
			withinArgument(p.alongFormatBody, () =>
				rep(or(p.rawGroup, p.texToken, not(fun(tlit(C))).andr(fun(regex(/^[\s\S]/u)))))
			).andl(fun(tlit(C))),
			rep(or(p.rawGroup, p.texToken, regex(/^[\s\S]/u))).to(function (): AlongItem {
				return {kind: "unclosed"};
			})
		);
	},

	// <along-format-body> ::= ~/\s*/ ~'+' t:<raw-text>('') within Arg(<raw-text>('')) ⇒ { kind: "add", text: t }
	//                       | ~/\s*/ t:<raw-text>('') within Arg(<raw-text>('')) ⇒ { kind: "format", text: t }
	//     (the contents of a format, without the spaces before it, \pgfutil@ifnextchar+: + adds the rest to the format;
	//     both are read again as a delimited argument, +#1\pgf@stop and #1\pgf@stop, 256-267)
	alongFormatBody: memo(function (): Parser<AlongItem> {
		const text = () =>
			withinArgument(
				() => p.rawText(""),
				() => p.rawText("")
			);
		return or(
			regex(/^\s*/)
				.andr(ftlit("+"))
				.andr(text)
				.to(function (t): AlongItem {
					return {kind: "add", text: t};
				}),
			regex(/^\s*/)
				.andr(text)
				.to(function (t): AlongItem {
					return {kind: "format", text: t};
				})
		);
	}),

	// <raw-group> ::= ~'{' g:<raw-text>('') ~'}' ⇒ "{" + g + "}"
	rawGroup: memo(function (): Parser<string> {
		return tlit("{")
			.andr(function () {
				return p.rawText("");
			})
			.andl(ftlit("}"))
			.to(function (g) {
				return "{" + g + "}";
			});
	}),

	// <effects-text> ::= ~/\s*/ items:<effects-item>* ~/(?:%[^\n]*\n?\s*)*/ ⇒ items
	//     (the characters of the text of text effects along path as written; the spaces at its ends are no characters,
	//     as in TikZ)
	effectsText: memo(function (): Parser<List<EffectsCharacter>> {
		return regex(/^\s*/)
			.andr(fun(rep(p.effectsItem)))
			.andl(fun(regex(/^(?:%[^\n]*\n?\s*)*/)));
	}),

	// <effects-item> ::= ~/(?:%[^\n]*\n?\s*)*/ x:( ~/\s+/ ⇒ { space: true, blank: true }
	//                                            | ~/\\[\s]\s*/ ⇒ { space: false, blank: true }
	//                                            | ~/\\[A-Za-z]+\s*/ ⇒ { space: false, blank: false }
	//                                            | ( <raw-group> | <tex-token> | ~/[\s\S]/ )
	//                                              ⇒ { space: false, blank: false } ) ⇒ x
	//     (a character of text effects along path as written, read by the tokens of TeX without expanding them: a run of
	//     spaces is one space, a control word and a control space take the spaces after them, a group is one character
	//     with its braces, a comment is no character and takes the line break and the spaces after it:
	//     tikzlibrarydecorations.text.code.tex 260-305; a character is kept as the range of the input that it is written
	//     in, a control sequence with the spaces after it, so that the characters joined stay apart. The characters of
	//     the text and those before with of style characters and replace characters are read by this one rule, as TikZ
	//     splits all of them by \tikz@lib@dec@te@scancharacters: 172, 688, 699)
	effectsItem: memo(function (): Parser<EffectsCharacter> {
		var spaces = regex(/^\s*/);
		var character = function (space: boolean, blank: boolean, rule: Parser<string>): Parser<EffectsCharacter> {
			return rule.spanned().to(function ({span}): EffectsCharacter {
				return {space: space, blank: blank, span: span};
			});
		};
		return regex(/^(?:%[^\n]*\n?\s*)*/).andr(
			fun(
				or(
					character(true, true, regex(/^\s+/)),
					character(false, true, regex(/^\\[\s]/).andl(fun(spaces))),
					character(false, false, regex(/^\\[A-Za-z]+/).andl(fun(spaces))),
					character(false, false, or(p.rawGroup, p.texToken, regex(/^[\s\S]/u)))
				)
			)
		);
	}),

	// <tex-token> ::= ~/\\(?:[A-Za-z]+|[\s\S])/
	texToken: memo(function (): Parser<string> {
		return regex(/^\\(?:[A-Za-z]+|[\s\S])/);
	}),

	// <item-end> ::= &( ',' | ']' | '}' ) | !~/[\s\S]/
	itemEnd: memo(function (): Parser<string | Option<never>> {
		return or(guard(or(",", "]", "}")), not(regex(/^[\s\S]/)));
	}),

	// <quote-item>(E) ::= '"' text:<quote-text> ~'"' swap:~"'"? anim:( &<anim-quote-rest>(E) )? rest:<quote-rest>(E)
	//                     ⇒ AST.Quote(text, swap, Some(rest), anim)
	//     (the rest is read in both ways that it can mean, as the meaning of the quote depends on the options that it is
	//     in, which the evaluation knows: the options of the quotes, and those of a value of animate)
	quoteItem: memoArg(function (E: string): Parser<AST.Quote> {
		return lit('"')
			.andr(p.quoteText)
			.andl(ftlit('"'))
			.and(fun(opt(tlit("'"))))
			.and(() => opt(guard(() => p.animQuoteRest(E))))
			.and(fun(p.quoteRest(E)))
			.to(function (tsar) {
				const tsa = tsar.head;
				return new AST.Quote(tsa.head.head, tsa.head.tail, some(tsar.tail), tsa.tail);
			});
	}),

	// <quote-rest>(E) ::= <argument>(<raw-text>('')) within <raw-text>(',' + E)
	//     (the options after the text: a delimited argument up to the end of the item, so that options that are one
	//     group are its content; a group followed by more text is one value with it (TikZ drops the text after the
	//     group, tikzlibraryquotes.code.tex 14-28: section 38, issue-quote-after-group); the spaces around it are not
	//     read, as the key list that reads it next does not, 26)
	quoteRest: memoArg(function (E: string): Parser<UserText> {
		return withinRange(ruleOf<UserText>(p.argument, ruleOf(p.rawText, "")), ruleOf(p.rawText, "," + E));
	}),

	// <quote-text> ::= <tex-text> within Arg(( <raw-group> | <tex-token> | ~/[^"{}\\%]+/ )*)
	// (the delimited argument between the quotes, \tikz@quote@@parser"#1" of tikzlibraryquotes.code.tex 13: a text that
	// is one group is its content; the spaces stay in the text)
	quoteText: memo(function (): Parser<AST.Tokens> {
		// (the range of the text in the input is kept, as for the content of a node: the text of a quote is the
		// content of the node of an edge, which can be a matrix)
		return withinArgument(p.texText, () => rep(or(p.rawGroup, p.texToken, regex(/^[^"{}\\%]+/))));
	}),

	// <x-full-or-empty> ::= e:<x-full> ⇒ e | ε ⇒ AST.Text("")
	//     (an empty value removes the setting of a size (text width and the like))
	xFullOrEmpty: memo(function (): Parser<AST.Expr | AST.Text<"">> {
		return or(p.xFull, fun(success<AST.Expr | AST.Text<"">>(AST.Text.constant(""))));
	}),

	// <node-name-or-empty> ::= n:<node-name> ⇒ n | ε ⇒ AST.Text("")
	nodeNameOrEmpty: memo(function (): Parser<AST.Name | AST.Text<"">> {
		return or(p.nodeName, fun(success<AST.Name | AST.Text<"">>(AST.Text.constant(""))));
	}),

	// <bool-value> ::= w'true' ⇒ AST.Text("true") | w'false' ⇒ AST.Text("false")
	boolValue: memo(function (): Parser<AST.Text<"true" | "false">> {
		return or(
			p.word("true").to(function (): AST.Text<"true" | "false"> {
				return AST.Text.constant("true");
			}),
			p.word("false").to(function (): AST.Text<"true" | "false"> {
				return AST.Text.constant("false");
			})
		);
	}),

	// ======== 13. the built-in keys

	/**
	 * The values of the built-in keys, by their full names (the table of section 13): the rule of the value of each
	 * key (section 14), or none for a key without a value. A key is resolved when it is used (section 22), and its
	 * value (the TeX code with one pair of braces around the whole removed) is read by this rule then.
	 */
	keyValues: function (): Record<string, KeyValueSpec> {
		return keyTable().rows;
	},

	/**
	 * The keys of graph drawing whose key of /tikz/ is another key (the keys of the trees), which forwards to the key of
	 * graph drawing after its own effect (GraphDrawingKeys of section 34), as the rows of the keys decide them.
	 */
	gdForwarded: function (): readonly GdName[] {
		return keyTable().gdForwarded;
	},

	// ======== 14. the values of the keys

	// <coord-or-x-full> ::= <coord> | <x-full>
	coordOrXFull: memo(function (): Parser<AST.CoordType | AST.Expr> {
		return or(p.coord, p.xFull);
	}),

	// <coord-value> ::= <coord-expr>
	coordValue: memo(function (): Parser<AST.CoordExprType> {
		return p.coordExpr();
	}),

	// <box-value> ::= w'default' ⇒ AST.Text("default") | <coord-or-x-full>
	// (the default (a side of the bounding box), a point or a length: \tikzoption{baseline}, trim left and trim right,
	// tikz.code.tex 88-98)
	boxValue: memo(function (): Parser<AST.Text<"default"> | AST.CoordType | AST.Expr> {
		return or(
			p.word("default").to(function (): AST.Text<"default"> | AST.CoordType | AST.Expr {
				return AST.Text.constant("default");
			}),
			p.coordOrXFull
		);
	}),

	// <path-value> ::= elems:<path-elems> ⇒ AST.PathValue(elems)
	pathValue: memo(function (): Parser<AST.PathValue> {
		return p.pathElems().to(function (es) {
			return new AST.PathValue(es);
		});
	}),

	// <dash-pattern> ::= <dash-parts>(<dash-word>)
	//     (no parts is a solid line: dash pattern=, the contents of solid, tikz.code.tex 1584)
	dashPattern: memo(function (): Parser<AST.DashPattern> {
		return p.dashParts(p.dashWord());
	}),

	// <dash-parts>(W) ::= parts:( kind:( w'on' | w'off' ) len:<capture>(<x-full>, <written-before>(W)) )* ⇒ AST.DashPattern(parts)
	//     (a length is read part by part, up to the word W: a part with a macro is a written value; \tikz@scandashon
	//     n#1o, \tikz@scandashoff ff#1o, tikz.code.tex 144-149)
	dashParts: memoArg(function (W: Parser<string>): Parser<AST.DashPattern> {
		return rep(
			or(p.word("on"), p.word("off"))
				.and(fun(p.capture(p.xFull, p.writtenBefore(W))))
				.to(function (kl) {
					return {kind: kl.head, len: kl.tail};
				})
		).to(function (parts) {
			return new AST.DashPattern(parts);
		});
	}),

	// <dash-word> ::= w'on' | w'off'
	dashWord: memo(function (): Parser<string> {
		return or(p.word("on"), p.word("off"));
	}),

	// <dash-phase-word> ::= w'on' | w'off' | w'phase'
	dashPhaseWord: memo(function (): Parser<string> {
		return or(p.word("on"), p.word("off"), p.word("phase"));
	}),

	// <dash> ::= pattern:<dash-parts>(<dash-phase-word>) w'phase' phase:<capture>(<x-full>, <written-text>(''))
	//            ⇒ AST.Dash(pattern, phase)
	//     (the value of dash: \tikz@parse@full@dash#1phase#2, tikz.code.tex 127-128)
	dash: memo(function (): Parser<AST.Dash> {
		return p
			.dashParts(p.dashPhaseWord())
			.andl(fun(p.word("phase")))
			.and(fun(p.capture(p.xFull, p.writtenText(""))))
			.to(function (pe) {
				return new AST.Dash(pe.head, pe.tail);
			});
	}),

	// <grow-value> ::= d:<direction-name> &<item-end> ⇒ AST.Grow(AST.DirectionAngle(d))
	//                | e:<x-full> ⇒ AST.Grow(AST.ExpressionAngle(e))
	growValue: memo(function (): Parser<AST.Grow> {
		return or(
			p
				.directionName()
				.andl(p.itemEnd)
				.to(function (d) {
					return new AST.Grow(new AST.DirectionAngle(d));
				}),
			p.xFull().to(function (e) {
				return new AST.Grow(new AST.ExpressionAngle(e));
			})
		);
	}),

	// <mark-value> ::= w'at' w'position' p:<mark-part>(<mark-with>) w'with' c:<text-value>(<stmts-text>)
	//                   ⇒ AST.Mark("at position", [p], c)
	//                 | w'between' w'positions' a:<mark-part>(<mark-and>) w'and' b:<mark-part>(<mark-step>)
	//                     w'step' d:<mark-part>(<mark-with>) w'with' c:<text-value>(<stmts-text>)
	//                   ⇒ AST.Mark("between positions", [a, b, d], c)
	//     (\pgf@lib@dec@parseat and \pgf@lib@dec@parsebetween, pgflibrarydecorations.markings.code.tex 23-33: split at
	//     the written words, a position or a step read part by part)
	markValue: memo(function (): Parser<AST.Mark> {
		return or(
			p
				.words("at position")
				.andr(fun(p.markPart(p.markWith())))
				.andl(fun(p.word("with")))
				.and(textRule(p.stmtsText))
				.to(function (ec) {
					return new AST.Mark("at position", List.fromArray([ec.head]), ec.tail);
				}),
			p
				.words("between positions")
				.andr(fun(p.markPart(p.markAnd())))
				.andl(fun(p.word("and")))
				.and(fun(p.markPart(p.markStep())))
				.andl(fun(p.word("step")))
				.and(fun(p.markPart(p.markWith())))
				.andl(fun(p.word("with")))
				.and(textRule(p.stmtsText))
				.to(function (x) {
					return new AST.Mark(
						"between positions",
						List.fromArray([x.head.head.head, x.head.head.tail, x.head.tail]),
						x.tail
					);
				})
		);
	}),

	// <mark-part>(W) ::= <capture>(<x-full>, <written-before>(W))
	markPart: memoArg(function (W: Parser<string>): Parser<AST.Captured<AST.Expr>> {
		return p.capture(p.xFull, p.writtenBefore(W));
	}),

	// <mark-with> ::= w'with'
	markWith: memo(function (): Parser<string> {
		return p.word("with");
	}),

	// <mark-and> ::= w'and'
	markAnd: memo(function (): Parser<string> {
		return p.word("and");
	}),

	// <mark-step> ::= w'step'
	markStep: memo(function (): Parser<string> {
		return p.word("step");
	}),

	// <style-characters-value> ::= <te-characters-with>(<raw-text>(''))
	//     (the value of style characters of text effects: the styles after with are a key list as written, which the
	//     styles of the characters run where they are used)
	styleCharactersValue: memo(function (): Parser<AST.CharactersWith> {
		return p.teCharactersWith(ruleOf(p.rawText, ""));
	}),

	// <replace-characters-value> ::= <te-characters-with>(<stmts-text>)
	//     (the value of replace characters of text effects: the code after with runs where a character is drawn)
	replaceCharactersValue: memo(function (): Parser<AST.CharactersWith> {
		return p.teCharactersWith(p.stmtsText);
	}),

	// <te-characters-with>(E) ::= cs:<te-characters> w'with' ~/\s*/ e:<text-value>(E) within Arg(<raw-text>(''))
	//                               ⇒ AST.CharactersWith(cs, e)
	//     (style characters and replace characters, .code args={#1 with #2}: tikzlibrarydecorations.text.code.tex 110,
	//     143; split at the written word with, as the values of the delimited form are. Each part is a delimited
	//     argument, which is its contents when it is one group, as TeX takes off its braces, pgfkeys.code.tex 707-712:
	//     with {text=red, draw} is two styles; the spaces after with belong to the delimiter)
	teCharactersWith: memoArg(function (E: () => Parser<UserText>): Parser<AST.CharactersWith> {
		return p
			.teCharacters()
			.andl(fun(p.word("with")))
			.andl(fun(regex(/^\s*/)))
			.and(fun(withinArgument(textRule(E), () => p.rawText(""))))
			.to(function (ce) {
				return new AST.CharactersWith(ce.head, ce.tail);
			});
	}),

	// <te-characters> ::= <effects-items> within Arg(( !w'with' <effects-item> )*)
	//     (the characters before with, up to the spaces before it, as written, not expanded, read by the rule of the
	//     characters of the text; one group is its contents, as TeX takes the braces off a delimited argument that is
	//     one group, whose spaces are characters: { } names the space, as in TikZ)
	teCharacters: memo(function (): Parser<List<EffectsCharacter>> {
		return withinArgument(p.effectsItems, () => rep(not(fun(p.word("with"))).andr(p.effectsItem)));
	}),

	// <effects-items> ::= xs:( !( ~/(?:%[^\n]*\n?\s*)*/ !~/[\s\S]/ ) x:<effects-item> ⇒ x )* ~/(?:%[^\n]*\n?\s*)*/ ⇒ xs
	//     (the characters up to the end of the range; a comment before the end is no character)
	effectsItems: memo(function (): Parser<List<EffectsCharacter>> {
		const comments = () => regex(/^(?:%[^\n]*\n?\s*)*/);
		return rep(not(fun(comments().andr(fun(not(regex(/^[\s\S]/)))))).andr(p.effectsItem)).andl(fun(comments()));
	}),

	// <stmts-text> ::= t:<raw-text>('') ⇒ t
	//     (the code of a key value that runs later, as written; Stmts reads it by <stmts> where it runs: a part that is
	//     not expanded, so a value with it is not a written value as a whole)
	stmtsText: memo(function (): Parser<UserText> {
		return p.rawText("");
	}),

	// <text-delimiters> ::= a:<arg>(<raw-text>('')) b:<arg>(<raw-text>('')) ⇒ AST.TextDelimiters(a, b)
	//     (\pgfsetdecoratetextformatdelimiters#1#2, pgflibrarydecorations.text.code.tex 158-168)
	textDelimiters: memo(function (): Parser<AST.TextDelimiters> {
		return p
			.arg(() => p.rawText(""))
			.and(fun(p.arg(() => p.rawText(""))))
			.to(function (ab) {
				return new AST.TextDelimiters(ab.head, ab.tail);
			});
	}),

	// <path-name> ::= t:/<path-text>/ ⇒ AST.Name([t])
	// <path-text> ::= ~/[^,=\[\]{}\\%#]+/
	//     (a value with a macro is a written value of the key; the word and that separates two names of <of-pair> is
	//     the delimiter of its place, not of this rule)
	pathName: memo(function (): Parser<AST.Name> {
		return nameOf(regexLit(/^[^,=\[\]{}\\%#]+/));
	}),

	// <tip-dim> ::= ws:<tip-word>* ~/\s*/ ⇒ AST.TipDim(ws)
	//     (the words of the value, as \pgfarrowsthreeparameters reads its arguments delimited by spaces,
	//     pgfcorearrows.code.tex 545-554: the braces around the whole value are taken off as those of the value of a
	//     key, three times, KeyValuePart; a value with a control sequence is a written value, expanded before it is
	//     read: TryReadKeyValue)
	tipDim: memo(function (): Parser<AST.TipDim> {
		return rep(p.tipWord)
			.andl(fun(regex(/^\s*/)))
			.to(function (ws) {
				return new AST.TipDim(ws);
			});
	}),

	// <tip-word> ::= ~/\s*/ w:<tip-kind> within Arg(( <tip-name-group> | ~/[^\s{}\\]+/ )+) ⇒ w
	//     (a word delimited by spaces outside groups, a delimited argument, \pgfarrowsthreeparameters@#1 #2 #3 #4\pgf@stop,
	//     pgfcorearrows.code.tex 548: a word that is one group is its contents)
	tipWord: memo(function (): Parser<AST.TipWord> {
		return regex(/^\s*/).andr(fun(withinArgument(p.tipKind, () => rep1(or(p.tipNameGroup, regex(/^[^\s{}\\]+/))))));
	}),

	// <tip-kind> ::= &( ~/\s*[+-]*\s*/ !~/[\s\S]/ ) t:<tip-word-text> ⇒ { kind: "signs", text: t }
	//              | t:<tip-word-text> ⇒ { kind: "number", text: t }
	//     (an empty word or one of signs only is no number: section 38, issue-tip-dim-sign)
	tipKind: memo(function (): Parser<AST.TipWord> {
		return or(
			guard(regex(/^\s*[+-]*\s*/).andl(fun(not(regex(/^[\s\S]/)))))
				.andr(p.tipWordText)
				.to(function (t): AST.TipWord {
					return {kind: "signs", text: t};
				}),
			p.tipWordText().to(function (t): AST.TipWord {
				return {kind: "number", text: t};
			})
		);
	}),

	// <tip-word-text> ::= parts:( <tip-name-group> | ~/[^{}\\]+/ )* ⇒ Join(parts)
	//     (the text of a word, with the spaces of the contents of a group: no control sequence)
	tipWordText: memo(function (): Parser<UserText> {
		return rep(or(p.tipNameGroup, regex(/^[^{}\\]+/))).to(function (parts) {
			return UserText.of(parts.mkString(""));
		});
	}),

	// <tip-angle> ::= a:<whole-expr> ':' d:<tip-dim> ⇒ AST.TipAngle(a, d)
	//     (the angle before the first ':' and the dimension after it: the arguments delimited of \pgfarrowsfourparameters,
	//     pgfcorearrows.code.tex 557-566; a ':' in parentheses is the angle's: section 38, issue-colon-in-parentheses)
	tipAngle: memo(function (): Parser<AST.TipAngle> {
		return p
			.wholeExpr()
			.andl(flit(":"))
			.and(p.tipDim)
			.to(function (ad) {
				return new AST.TipAngle(ad.head, ad.tail);
			});
	}),

	// <arrow-spec> ::= !'[-' o:<options> !~/\s*[\s\S]/ ⇒ { kind: "options", options: o }
	//                | start:<argument>(<raw-text>('')) within <raw-text>('-') ~'-'
	//                  end:<argument>(<raw-text>('')) within <raw-text>('') ⇒ { kind: "sides", start, end }
	//     (an arrow specification: the options of the scope alone (\pgf@arrows@test@opt, pgfcorearrows.code.tex
	//     1022-1035), or its two sides, split at the first - outside braces, each one argument of TeX
	//     (\pgf@arrows@#1-#2\pgf@stop, 1018); the spaces around the - are between tokens: section 38,
	//     issue-spaces-accepted)
	arrowSpec: memo(function (): Parser<ArrowSpec> {
		return or(
			not(regexLit(/^\[-/))
				.andr(p.options)
				.andl(fun(not(regex(/^\s*[\s\S]/))))
				.to(function (o): ArrowSpec {
					return {kind: "options", options: o};
				}),
			withinRange(ruleOf<UserText>(p.argument, ruleOf(p.rawText, "")), ruleOf(p.rawText, "-"))
				.andl(ftlit("-"))
				.and(fun(withinRange(ruleOf<UserText>(p.argument, ruleOf(p.rawText, "")), ruleOf(p.rawText, ""))))
				.to(function (se): ArrowSpec {
					return {kind: "sides", start: se.head, end: se.tail};
				})
		);
	}),

	// <arrow-side> ::= init:<options>? chunks:<tip-chunk>* ⇒ AST.ArrowSide(init, chunks)
	//     (a side of an arrow specification, read from its expanded text (ReadSide): the options for all its tips, and
	//     the texts of the names with their options; whether a name is a tip or a shorthand is decided by TipsOf)
	arrowSide: memo(function (): Parser<AST.ArrowSide> {
		return opt(p.options)
			.and(fun(rep(p.tipChunk)))
			.to(function (ic) {
				return new AST.ArrowSide(ic.head, ic.tail);
			});
	}),

	// <tip-chunk> ::= n:<tip-chunk-name> o:<options>? ⇒ { name: n, options: o }
	//               | o:<options> ⇒ { name: "", options: Some(o) }
	//     (the text of a name and the [ ] after it: \pgfarrows@parser#1[, pgfcorearrows.code.tex 298)
	tipChunk: memo(function (): Parser<{name: string; options: Option<AST.Options>}> {
		return or(
			p
				.tipChunkName()
				.and(fun(opt(p.options)))
				.to(function (no) {
					return {name: no.head, options: no.tail};
				}),
			p.options().to(function (o) {
				return {name: "", options: some(o)};
			})
		);
	}),

	// <tip-chunk-name> ::= parts:( <tip-name-group> | ~/[^\[{}\\]+/ )+ ⇒ Join(parts)
	//     (the text up to the next [; a [ ] in a group is part of the name)
	tipChunkName: memo(function (): Parser<string> {
		return rep1(or(p.tipNameGroup, regex(/^[^\[{}\\]+/))).to(function (parts) {
			return parts.mkString("");
		});
	}),

	// <tip-name-group> ::= ~'{' parts:( <tip-name-group> | ~/[^{}\\]+/ )* ~'}' ⇒ "{" + Join(parts) + "}"
	//     (a name is the last text, which no reader reads later: no control sequence is read in a group nor out of one;
	//     one left in the expanded text had no meaning when it was expanded, the SyntaxError of ReadRequired)
	tipNameGroup: memo(function (): Parser<string> {
		return tlit("{")
			.andr(function () {
				return rep(or(p.tipNameGroup, regex(/^[^{}\\]+/)));
			})
			.andl(ftlit("}"))
			.to(function (parts) {
				return "{" + parts.mkString("") + "}";
			});
	}),

	// <color-expr> ::= neg:'-'* base:<color-atom> mix:( '!' p:<percent> '!' neg:'-'* n:<color-atom>? )*
	//                  tail:( '!' p:<percent> )?  ⇒ AST.ColorExpr(neg, base, mix, tail)
	//                  (a - at the head is the complement of the whole, a - before a color in a mix is the complement
	//                  of that color (xcolor))
	//                  (spaces between the tokens: section 38, issue-spaces-accepted)
	colorExpr: memo(function (): Parser<AST.ColorExpr> {
		return rep("-")
			.and(p.colorAtom)
			.and(
				fun(
					rep(
						lit("!")
							.andr(p.percent)
							.andl(flit("!"))
							.and(fun(rep("-")))
							.and(fun(opt(p.colorAtom)))
							.to(function (pnn) {
								return {p: pnn.head.head, neg: pnn.head.tail, n: pnn.tail};
							})
					)
				)
			)
			.and(
				fun(
					opt(
						lit("!")
							.andr(p.percent)
							.to(function (pc) {
								return {p: pc};
							})
					)
				)
			)
			.to(function (nbmt) {
				return new AST.ColorExpr(nbmt.head.head.head, nbmt.head.head.tail, nbmt.head.tail, nbmt.tail);
			});
	}),

	// <color-atom> ::= <color-name>
	//     (a color with a macro is a written value of its place)
	colorAtom: memo(function (): Parser<AST.ColorAtomType> {
		return p.colorName();
	}),

	// <color-name> ::= /[A-Za-z][A-Za-z0-9@]*/ | '.'
	colorName: memo(function (): Parser<string> {
		return or(regexLit(/^[A-Za-z][A-Za-z0-9@]*/), lit("."));
	}),

	// <percent> ::= /[0-9]*\.?[0-9]+/
	percent: memo(function (): Parser<AST.PercentType> {
		return regexLit(/^[0-9]*\.?[0-9]+/);
	}),

	// <draw-color> ::= w'none' ⇒ AST.Text("none") | <color-expr>
	drawColor: memo(function (): Parser<AST.Text<"none"> | AST.ColorExpr> {
		return or(
			p.word("none").to(function (): AST.Text<"none"> | AST.ColorExpr {
				return AST.Text.constant("none");
			}),
			p.colorExpr().to(function (c): AST.Text<"none"> | AST.ColorExpr {
				return c;
			})
		);
	}),

	// <color-or-default> ::= <color-expr> | ε ⇒ AST.DefaultColor()
	//     (the empty value is the default color of the key: the current color for text, white for mark color)
	colorOrDefault: memo(function (): Parser<AST.ColorExpr | AST.DefaultColor> {
		return or(
			p.colorExpr().to(function (c): AST.ColorExpr | AST.DefaultColor {
				return c;
			}),
			success(0).to(function (): AST.ColorExpr | AST.DefaultColor {
				return new AST.DefaultColor();
			})
		);
	}),

	// <mark-color> ::= w'none' ⇒ AST.Text("none") | <color-or-default>
	markColor: memo(function (): Parser<AST.Text<"none"> | AST.ColorExpr | AST.DefaultColor> {
		return or(
			p.word("none").to(function (): AST.Text<"none"> | AST.ColorExpr | AST.DefaultColor {
				return AST.Text.constant("none");
			}),
			p.colorOrDefault().to(function (c): AST.Text<"none"> | AST.ColorExpr | AST.DefaultColor {
				return c;
			})
		);
	}),

	// <label-value> ::= opts:<options>? pos:<label-pos-part> text:<label-text>
	//                     ⇒ AST.LabelValue(opts, pos, text)
	//     (the braces around the whole value are taken off as those of the value of a key, three times: KeyValuePart)
	labelValue: memo(function (): Parser<AST.LabelValue> {
		return opt(p.options)
			.and(p.labelPosPart)
			.and(p.labelText)
			.to(function (opt) {
				return new AST.LabelValue(opt.head.head, opt.head.tail, opt.tail);
			});
	}),

	// <label-pos-part> ::= p:<label-pos> ':' ⇒ Some(p)
	//                    | !( <part-upto>(<stop-char>(':')) ':' ) ⇒ None
	//     (':' separates the position and the text, \tikz@parse@pin@active[#1]#2:#3, tikz.code.tex 690-760: with a ':'
	//     outside the parentheses and the braces, the text before it is the position, which must be one; a ':' in
	//     parentheses is not, section 38, issue-colon-in-parentheses)
	labelPosPart: memo(function (): Parser<Option<AST.Captured<AST.Expr | AST.Name>>> {
		return or(
			p
				.labelPos()
				.andl(flit(":"))
				.to(function (q): Option<AST.Captured<AST.Expr | AST.Name>> {
					return some(q);
				}),
			not(fun(p.partUpto(p.stopChar(":")).andl(flit(":")))).to(function (): Option<AST.Captured<AST.Expr | AST.Name>> {
				return none;
			})
		);
	}),

	// <label-pos> ::= p:<capture>(<argument>(<anchor-place>(<x-full>, '')), <written-text>(''))
	//                   within <part-upto>(<stop-char>(':')) &':' ⇒ p
	//               | &':' ⇒ AST.Name([])
	//     (the position of a label: an anchor name or an angle; the delimited argument before the ':',
	//     \tikz@parse@label@nonactive[#1]#2:#3, tikz.code.tex 878, without the spaces around it, whose contents are a
	//     whole expression, as the range ends at a ':' outside groups and parentheses; with a macro, a written value,
	//     whose expanded text is read again as the argument as a whole: \def\l{{above}} is above, \def\l{1>0?60:30} is
	//     60; an empty position is the empty name, whose meaning LabelNode decides)
	labelPos: memo(function (): Parser<AST.Captured<AST.Expr | AST.Name>> {
		return or(
			withinRange(
				fun(p.capture(ruleOf<AST.Expr | AST.Name>(p.argument, ruleOf(p.anchorPlace, p.xFull, "")), p.writtenText(""))),
				fun(p.partUpto(p.stopChar(":")))
			).andl(fun(guard(":"))),
			guard(":").to(function () {
				return new AST.Name(List.empty);
			})
		);
	}),

	// <label-text> ::= <tex-text> within Arg(<raw-text>(''))
	//     (the text of a label: the delimited argument up to the end of the value, \tikz@@parse@label@nonactive[#1]#2:#3:,
	//     tikz.code.tex 893; one group is its content, and the spaces before it stay in the text, as in TikZ)
	labelText: memo(function (): Parser<AST.Tokens> {
		return withinArgument(p.texText, () => p.rawText(""));
	}),

	// <position-value> ::= shift:( !<position-of> d:<distance-parts>(<amount-or-empty>, <position-of>) ⇒ d )? w'of'
	//                        target:<position-target> ⇒ AST.Position(shift, Some(target))
	//                      | shift:<distance-pair> ⇒ AST.Position(Some(shift), None)
	//     (a value that begins with of has no amount: of is a word, a term of an expression too)
	positionValue: memo(function (): Parser<AST.Position> {
		return or(
			opt(fun(not(p.positionOf).andr(fun(p.distanceParts(p.amountOrEmpty, p.positionOf())))))
				.andl(fun(p.word("of")))
				.and(p.positionTarget)
				.to(function (st) {
					return new AST.Position(st.head, some(st.tail));
				}),
			p.distancePair().to(function (s) {
				return new AST.Position(some<AST.AndPair<AST.Expr | AST.NoAmount>>(s), none);
			})
		);
	}),

	// <amount-or-empty> ::= v:<x-full> ⇒ v | '{' '}' ⇒ AST.NoAmount() | !/[\s\S]/ ⇒ AST.NoAmount()
	//     (the amount before of; a group in it is parentheses of the expression, section 38, issue-expr-braces: {1cm}
	//     is 1cm. An empty amount, {} or a macro expanded to nothing, is none written. TikZ tells the empty text before
	//     of after it expands the value (tikzlibrarypositioning.code.tex 37, 93-99), so a macro is the same, but it does
	//     not take {} as empty: section 38, issue-positioning-empty-group)
	amountOrEmpty: memo(function (): Parser<AST.Expr | AST.NoAmount> {
		return or(
			p.xFull().to(function (v): AST.Expr | AST.NoAmount {
				return v;
			}),
			lit("{")
				.andl(flit("}"))
				.to(function (): AST.Expr | AST.NoAmount {
					return new AST.NoAmount();
				}),
			not(regexLit(/^[\s\S]/)).to(function (): AST.Expr | AST.NoAmount {
				return new AST.NoAmount();
			})
		);
	}),

	// <position-target> ::= <capture>(<argument>(<coordinate-value>), <written-text>('')) within <raw-text>('')
	//     (the inside of a coordinate, which positioning reads as (#2): \tikz@lib@place@of@,
	//     tikzlibrarypositioning.code.tex 102; the delimited argument after of, \tikz@lib@place@of#1of #2\tikz@stop, 93,
	//     without the spaces around it; a macro that is the whole target is the whole inside of the coordinate, read
	//     again as its argument: \def\t{{a}} is a)
	positionTarget: memo(function (): Parser<AST.Captured<AST.CoordType>> {
		return withinRange(
			fun(p.capture(ruleOf<AST.CoordType>(p.argument, p.coordinateValue), p.writtenText(""))),
			fun(p.rawText(""))
		);
	}),

	// <position-of> ::= w'of'
	positionOf: memo(function (): Parser<string> {
		return p.word("of");
	}),

	// <distance-pair> ::= <distance-parts>(<x-full>, <stop-char>(''))
	distancePair: memo(function (): Parser<AST.AndPair> {
		return p.distanceParts(p.xFull, p.stopChar(""));
	}),

	// <distance-parts>(A, W) ::= a:<capture>(A, <written-before>(<distance-and>(W)))
	//                            ( w'and' b:<capture>(<x-full>, <written-before>(W)) )? ⇒ AST.AndPair(a, b)
	//     (an amount is read part by part, up to the words and and W: a part with a macro is a written value; TikZ splits
	//     the value as it is written, \tikz@lib@place@of#1of #2 and \pgfutil@in@{and}, tikzlibrarypositioning.code.tex
	//     60, 92; the first amount is read by A)
	distanceParts: memoArg(function <A extends AST.Expr | AST.NoAmount>(
		A: () => Parser<A>,
		W: Parser<string>
	): Parser<AST.AndPair<A>> {
		return p
			.capture(A, p.writtenBefore(p.distanceAnd(W)))
			.and(fun(opt(p.word("and").andr(fun(p.capture(p.xFull, p.writtenBefore(W)))))))
			.to(function (ab) {
				return new AST.AndPair<A>(ab.head, ab.tail);
			});
	}),

	// <and-parts> ::= a:<part-upto>(w'and') bs:( w'and' b:<part-upto>(<stop-char>('')) ⇒ [b] )? ⇒ AST.Items([a, ...bs ?? []])
	//     (the parts of a value split by the word and as they are written, each a text that the key of its place reads
	//     as its own value; TikZ splits the value as it is written, \pgfutil@in@{and} and \pgf@marshal##1and##2\@@,
	//     pgflibraryshapes.geometric.code.tex 2345-2357)
	andParts: memo(function (): Parser<AST.Items<AST.Tokens>> {
		return p
			.partUpto(p.word("and"))
			.and(fun(opt(p.word("and").andr(fun(p.partUpto(p.stopChar("")))))))
			.to(function (ab) {
				return new AST.Items<AST.Tokens>(List.fromArray([ab.head, ...(ab.tail.isSome() ? [ab.tail.get] : [])]));
			});
	}),

	// <corners-value> ::= xs:<comma-list1>(<corner-word>) ⇒ AST.Items(xs)
	//     (the corners of a chamfered rectangle: chamfer all, chamfer none and the names of the corners,
	//     pgflibraryshapes.misc.code.tex 478-544)
	cornersValue: memo(function (): Parser<AST.Items<AST.Text<CornerWord>>> {
		return commaList1(oneOf<CornerWord>(...CORNERS_WORDS, ...CORNER_NAMES)).to((xs) => new AST.Items(xs));
	}),

	// <directions> ::= a:<direction-word> b:(w'and' d:<direction-word> ⇒ d)? ⇒ AST.Items([a] ++ b)
	//     (one or two directions of a signal split by and, pgflibraryshapes.symbols.code.tex 1426-1474)
	directions: memo(function (): Parser<AST.Items<AST.Text<DirectionWord>>> {
		var word = oneOf<DirectionWord>(...(Object.keys(DIRECTION_WORDS) as DirectionWord[]));
		return word()
			.and(fun(opt(p.word("and").andr(word))))
			.to(
				(ab) =>
					new AST.Items<AST.Text<DirectionWord>>(List.fromArray([ab.head, ...(ab.tail.isSome() ? [ab.tail.get] : [])]))
			);
	}),

	// <arrow-length> ::= x:<capture>(<x-full>, <written-before>(w'from')) f:(w'from' w:<from-word> ⇒ w)? ⇒ AST.ArrowLength(x, f)
	//     (the length of an arrow of an arrow box, from the border or from the center, pgflibraryshapes.arrows.code.tex
	//     1065-1087)
	arrowLength: memo(function (): Parser<AST.ArrowLength> {
		return p
			.capture(p.xFull, p.writtenBefore(p.word("from")))
			.and(fun(opt(p.word("from").andr(oneOf("center", "border")))))
			.to((xf) => new AST.ArrowLength(xf.head, xf.tail));
	}),

	// <pointer-size> ::= a:<capture>(<x-full>, <written-before>(w'of')) w'of callout'  ⇒ AST.PointerFactor(a)
	//                  | a:<capture>(<x-full>, <written-before>(w'and'))
	//                    b:(w'and' b:<capture>(<x-full>, <written-before>(<stop-char>(''))) ⇒ b)?
	//                                                                              ⇒ AST.PointerSize(a, b)
	//     (the size of the pointer of a cloud callout: a factor of the size of the callout, the sizes x and y, or one
	//     length, split at the written words, pgflibraryshapes.callouts.code.tex 781-805)
	pointerSize: memo(function (): Parser<AST.PointerFactor | AST.PointerSize> {
		return or(
			fun(
				p
					.capture(p.xFull, p.writtenBefore(p.word("of")))
					.andl(fun(p.words("of callout")))
					.to((a) => new AST.PointerFactor(a))
			),
			fun(
				p
					.capture(p.xFull, p.writtenBefore(p.word("and")))
					.and(fun(opt(p.word("and").andr(fun(p.capture(p.xFull, p.writtenBefore(p.stopChar(""))))))))
					.to((ab) => new AST.PointerSize(ab.head, ab.tail))
			)
		);
	}),

	// <chain-spec> ::= n:( <capture>(<chain-name>, <written-text>('')) within <part-upto>(<chain-word>) )
	//                    d:<chain-direction>?    ⇒ AST.ChainSpec(n, d)
	//     (the name of a chain and its direction, split at the written words going and placed:
	//     tikzlibrarychains.code.tex 58-96; a name with a macro is a written value)
	chainSpec: memo(function (): Parser<AST.ChainSpec> {
		return withinRange(
			() => p.capture(p.chainName, p.writtenText("")),
			() => p.partUpto(p.chainWord())
		)
			.and(fun(opt(p.chainDirection)))
			.to((nd) => new AST.ChainSpec(nd.head, nd.tail));
	}),

	// <chain-name> ::= <argument>(ps:( <plain-unit> | <tip-name-group> )+ ⇒ AST.Name([Join(ps)])) | ε ⇒ AST.Name([""])
	//     (the name, whose groups are characters of it; none written is the empty name)
	chainName: memo(function (): Parser<AST.Name> {
		return or(
			p.argument(() => nameOf(rep1(or(p.plainUnit, p.tipNameGroup)).to((ps) => ps.mkString("")))),
			Parsers.success(undefined).to(() => new AST.Name(List.fromArray([NameText.constant("")])))
		);
	}),

	// <chain-word> ::= w'going' ⇒ "going" | w'placed' ⇒ "placed"
	chainWord: memo(function (): Parser<string> {
		return or(p.word("going"), p.word("placed"));
	}),

	// <chain-direction> ::= k:<chain-word> x:<argument>(<chain-place>) ⇒ AST.ChainDirection(k, x)
	//     (the direction after its word, a delimited argument of TeX: one group is its contents, 73-96)
	chainDirection: memo(function (): Parser<AST.ChainDirection> {
		return p
			.chainWord()
			.and(fun(p.argument(p.chainPlace)))
			.to((kx) => new AST.ChainDirection(kx.head, kx.tail));
	}),

	// <chain-place> ::= &<chain-assign> l:<keylist>('') ⇒ l
	//                 | k:<capture>(<text-value>(<chain-key>), <written-text>('')) ⇒ AST.ChainKey(k)
	//     (keys with an assignment outside the groups are the keys that place the node; otherwise the name of the key
	//     that takes the value of <the node before>: \tikz@lib@chain@place, 157-164)
	chainPlace: memo(function (): Parser<AST.KeyList | AST.ChainKey> {
		return or(
			guard(p.chainAssign).andr(fun(p.keylist(""))),
			p.capture(textRule(p.chainKey), p.writtenText("")).to((k) => new AST.ChainKey(k))
		);
	}),

	// <chain-assign> ::= <part-upto>(~'=') ~'='
	chainAssign: memo(function (): Parser<string> {
		return p.partUpto(regex(/^=/)).andr(fun(regex(/^=/)));
	}),

	// <chain-key> ::= t:/[^,={}\\%#]*/ ⇒ Trim(t)
	chainKey: memo(function (): Parser<string> {
		return regex(/^[^,={}\\%#]*/).to(TikzUtil.trim);
	}),

	// <join-value> ::= <line-join-word> | <join-spec>
	//     (the key join: a word of the joins of lines, the key line join, tikz.code.tex 106, or a join of the library
	//     chains, tikzlibrarychains.code.tex 54-55, 170-193; the two kinds of value do not overlap)
	joinValue: memo(function (): Parser<AST.Text | AST.JoinSpec> {
		return or(KeyRules.lineJoin, p.joinSpec);
	}),

	// <join-spec> ::= w'with' n:( <capture>(<argument>(<node-coord>), <written-text>('')) within <part-upto>(w'by') )
	//                   b:( w'by' l:<argument>(<keylist>('')) ⇒ l )?    ⇒ AST.JoinSpec(Some(n), b)
	//               | w'by' l:<argument>(<keylist>(''))                ⇒ AST.JoinSpec(None, Some(l))
	//     (split at the written words with and by, 170-187: the options after by are a delimited argument of TeX; the
	//     node of with is the coordinate (#1) that the edge starts from, 188-190)
	joinSpec: memo(function (): Parser<AST.JoinSpec> {
		var by = p.word("by").andr(fun(p.argument(() => p.keylist(""))));
		return or(
			p
				.word("with")
				.andr(
					fun(
						withinRange(
							() => p.capture(ruleOf<AST.NodeCoord>(p.argument, p.nodeCoord), p.writtenText("")),
							() => p.partUpto(p.word("by"))
						)
					)
				)
				.and(fun(opt(by)))
				.to((nb) => new AST.JoinSpec(new Option.Some(nb.head), nb.tail)),
			by.to((l) => new AST.JoinSpec(Option.empty, new Option.Some(l)))
		);
	}),

	// <part-aligns> ::= xs:<comma-list1>(<part-align-word>) ⇒ AST.Items(xs)
	//     (the alignments of the parts of a rectangle split, pgflibraryshapes.multipart.code.tex 455-460, 508-542)
	partAligns: memo(function (): Parser<AST.Items<AST.Text<PartAlign>>> {
		return commaList1(oneOf<PartAlign>(...PART_ALIGN_WORDS)).to((xs) => new AST.Items(xs));
	}),

	// <part-fills> ::= xs:<comma-list1>(<part-fill>) ⇒ AST.Items(xs)
	//     (the fills of the parts of a rectangle split, each a color or none, pgflibraryshapes.multipart.code.tex
	//     1039-1196)
	partFills: memo(function (): Parser<AST.Items<AST.Captured<AST.Text<"none"> | AST.ColorExpr>>> {
		return commaList1(p.partFill).to((xs) => new AST.Items(xs));
	}),

	// <part-fill> ::= <capture>(<argument>(<draw-color>), <written-text>('')) within <raw-text>(',')
	//     (an item is the delimited argument up to a ',', \pgf@lib@sh@rs@@@process@list#1,, 510-524: one group is its
	//     contents, and the spaces around it are not read, section 38, issue-spaces-accepted; with a macro, a written
	//     value, whose expanded text is read again as the item as a whole)
	partFill: memo(function (): Parser<AST.Captured<AST.Text<"none"> | AST.ColorExpr>> {
		return withinRange(
			fun(p.capture(ruleOf<AST.Text<"none"> | AST.ColorExpr>(p.argument, p.drawColor), p.writtenText(""))),
			fun(p.rawText(","))
		);
	}),

	// <named-parts> ::= xs:<comma-list1>(n:<side-word> v:(':' t:<part-upto>(<stop-char>(',')) ⇒ t)? ⇒ AST.NamedPart(n, v)) ⇒ AST.Items(xs)
	//     (the sides of an arrow box with the lengths of their arrows, each a text that the key of the side reads as its
	//     own value: arrow box arrows, pgflibraryshapes.arrows.code.tex 1089-1127)
	namedParts: memo(function (): Parser<AST.Items<AST.NamedPart<Side>>> {
		return commaList1(function () {
			return oneOf<Side>(...SIDE_NAMES)()
				.and(fun(opt(lit(":").andr(fun(p.partUpto(p.stopChar(",")))))))
				.to((nv) => new AST.NamedPart(nv.head, nv.tail));
		}).to((xs) => new AST.Items(xs));
	}),

	// <distance-and>(W) ::= w'and' | W
	distanceAnd: memoArg(function (W: Parser<string>): Parser<string> {
		return or(p.word("and"), W);
	}),

	// <controls-value> ::= a:<capture>(<coord-expr>, <written-before>(w'and')) w'and'
	//                      b:<capture>(<coord-expr>, <written-before>(<stop-char>(''))) ⇒ AST.ControlsPair(a, b)
	//     (the two controls of controls, split at the word and as they are written: \tikz@to@parse@controls#1and#2\pgf@stop,
	//     tikzlibrarytopaths.code.tex 68, 105)
	controlsValue: memo(function (): Parser<AST.ControlsPair> {
		return p
			.capture(p.coordExpr, p.writtenBefore(p.word("and")))
			.andl(fun(p.word("and")))
			.and(fun(p.capture(p.coordExpr, p.writtenBefore(p.stopChar("")))))
			.to(function (ab) {
				return new AST.ControlsPair(ab.head, ab.tail);
			});
	}),

	// <three-points-value> ::= w'one child at' a:<capture>(<coord-expr>, <written-before>(w'and two children at'))
	//                          w'and two children at' b:<capture>(<coord-expr>, <written-before>(w'and')) w'and'
	//                          c:<capture>(<coord-expr>, <written-before>(<stop-char>(''))) ⇒ AST.ThreePoints(a, b, c)
	//     (the three points of grow via three points, split at the words and as they are written:
	//     \tikz@parse@three one child at#1(#2)#3and two children at#4(#5)#6and#7(#8), tikzlibrarytrees.code.tex 20)
	threePointsValue: memo(function (): Parser<AST.ThreePoints> {
		return p
			.words("one child at")
			.andr(fun(p.capture(p.coordExpr, p.writtenBefore(p.words("and two children at")))))
			.andl(fun(p.words("and two children at")))
			.and(fun(p.capture(p.coordExpr, p.writtenBefore(p.word("and")))))
			.andl(fun(p.word("and")))
			.and(fun(p.capture(p.coordExpr, p.writtenBefore(p.stopChar("")))))
			.to(function (abc) {
				return new AST.ThreePoints(abc.head.head, abc.head.tail, abc.tail);
			});
	}),

	// <view-box-value> ::= a:<coord> w'rectangle'? b:<coord> ws:( w'at' c:<coord> w'rectangle'? d:<coord> ⇒ [c, d] )?
	//                      ⇒ AST.Items([a, b, ...ws ?? []])
	//     (the two corners of the view, and those of the window, of meet and slice, \tikz@lib@view@parse,
	//     tikzlibraryviews.code.tex 19-42: rectangle between them may be left out, and without at the window is the view)
	viewBoxValue: memo(function (): Parser<AST.Items<AST.CoordType>> {
		var corners = function (): Parser<List<AST.CoordType>> {
			return p
				.coord()
				.andl(fun(opt(p.word("rectangle"))))
				.and(fun(p.coord()))
				.to(function (ab) {
					return List.fromArray([ab.head, ab.tail]);
				});
		};
		return corners()
			.and(fun(opt(p.word("at").andr(fun(corners())))))
			.to(function (x) {
				var window: List<AST.CoordType> = x.tail.getOrElse(List.empty);
				return new AST.Items(x.head.concat(window));
			});
	}),

	// <fit-value> ::= xs:<coord>* ⇒ AST.Items(xs)
	fitValue: memo(function (): Parser<AST.Items<AST.CoordType>> {
		return rep(p.coord).to(function (xs) {
			return new AST.Items(xs);
		});
	}),

	// <of-pair> ::= p:<argument>(<path-name>) within <part-upto>(w'and') w'and'
	//               q:<argument>(<path-name>) within <raw-text>('') ⇒ AST.OfPair(p, q)
	//     (the names of the two paths, delimited arguments split at the word and, \tikz@intersect@path@names@parse#1 and
	//     #2\tikz@stop, tikzlibraryintersections.code.tex 138: a name that is one group is its contents, and the spaces
	//     around it are not read, section 38, issue-spaces-accepted)
	ofPair: memo(function (): Parser<AST.OfPair> {
		return withinRange(ruleOf<AST.Name>(p.argument, p.pathName), () => p.partUpto(p.word("and")))
			.andl(fun(p.word("and")))
			.and(fun(withinRange(ruleOf<AST.Name>(p.argument, p.pathName), ruleOf(p.rawText, ""))))
			.to(function (pq) {
				return new AST.OfPair(pq.head, pq.tail);
			});
	}),

	// <line-value> ::= a:<coord-expr> '--' b:<coord-expr> ⇒ AST.LinePair(a, b)
	// (the two points of a line of intersection cs: \tikz@parse@line, tikz.code.tex 5094-5099)
	lineValue: memo(function (): Parser<AST.LinePair> {
		return p
			.coordExpr()
			.andl(flit("--"))
			.and(p.coordExpr)
			.to(function (ab) {
				return new AST.LinePair(ab.head, ab.tail);
			});
	}),

	// <by-value> ::= xs:<fe-items> ⇒ AST.Items(xs)
	//     (the items of a list of \foreach, as TikZ runs \foreach on the list: tikzlibraryintersections.code.tex 110-113)
	byValue: memo(function (): Parser<AST.Items<AST.ForeachItemType>> {
		return p.feItems().to(function (xs) {
			return new AST.Items(xs);
		});
	}),

	// <by-item> ::= opts:<options>? name:<capture>(<node-name>, <written-text>(''))? ⇒ AST.ByItem(opts, name)
	//     (a value of the list: \tikz@intersect@name@parse, tikzlibraryintersections.code.tex 143-146; a name with a
	//     macro is a written value, expanded where the coordinate is made)
	byItem: memo(function (): Parser<AST.ByItem> {
		return opt(p.options)
			.and(fun(opt(fun(p.capture(p.nodeName, p.writtenText(""))))))
			.to(function (on) {
				return new AST.ByItem(on.head, on.tail);
			});
	}),

	// <angle-value> ::= a:<node-name> '--' b:<node-name> '--' c:<node-name> ⇒ AST.AngleSpec(a, b, c)
	angleValue: memo(function (): Parser<AST.AngleSpec> {
		return p
			.nodeName()
			.andl(flit("--"))
			.and(p.nodeName)
			.andl(flit("--"))
			.and(p.nodeName)
			.to(function (abc) {
				return new AST.AngleSpec(abc.head.head, abc.head.tail, abc.tail);
			});
	}),

	// <around-value> ::= <around-body>
	aroundValue: memo(function (): Parser<AST.Around> {
		return p.aroundBody();
	}),

	// <around-body> ::= a:<whole-expr> ':' c:<coord-expr> ⇒ AST.Around(a, c)
	aroundBody: memo(function (): Parser<AST.Around> {
		return p
			.wholeExpr()
			.andl(flit(":"))
			.and(p.coordExpr)
			.to(function (ac) {
				return new AST.Around(ac.head, ac.tail);
			});
	}),

	// <cm-value> ::= a:<cm-part> ',' b:<cm-part> ',' c:<cm-part> ',' d:<cm-part> ','
	//                p:<capture>(<coord-expr>, <written-before>(<stop-char>(''))) ⇒ AST.CmValue(a, b, c, d, p)
	//     (the four numbers of cm and the point, split at the four commas as they are written: \tikz@parse@cm#1,#2,#3,#4,,
	//     tikz.code.tex 347, 351-356)
	cmValue: memo(function (): Parser<AST.CmValue> {
		return p
			.cmPart()
			.andl(flit(","))
			.and(p.cmPart)
			.andl(flit(","))
			.and(p.cmPart)
			.andl(flit(","))
			.and(p.cmPart)
			.andl(flit(","))
			.and(fun(p.capture(p.coordExpr, p.writtenBefore(p.stopChar("")))))
			.to(function (x) {
				var ab = x.head.head.head;
				return new AST.CmValue(ab.head, ab.tail, x.head.head.tail, x.head.tail, x.tail);
			});
	}),

	// <cm-part> ::= <capture>(<x-full>, <written-before>(<stop-char>(',')))
	cmPart: memo(function (): Parser<AST.Captured<AST.Expr>> {
		return p.capture(p.xFull, p.writtenBefore(p.stopChar(",")));
	}),

	// <switch-value> ::= w'from' '(' c1:<argument>(<color-expr>) within <raw-text>(')') ')'
	//                    w'to' '(' c2:<argument>(<color-expr>) within <raw-text>(')') ')' ⇒ AST.SwitchColor(c1, c2)
	//     (the two colors are delimited arguments, \tikz@parse@switch from (#1) to (#2)\pgf@unique,
	//     tikzlibrarymindmap.code.tex 156: a color that is one group is its contents, and the spaces around it are not
	//     read, section 38, issue-spaces-accepted)
	switchValue: memo(function (): Parser<AST.SwitchColor> {
		const color = () => withinRange(ruleOf<AST.ColorExpr>(p.argument, p.colorExpr), ruleOf(p.rawText, ")"));
		return p
			.word("from")
			.andr(flit("("))
			.andr(color)
			.andl(flit(")"))
			.andl(fun(p.word("to")))
			.andl(flit("("))
			.and(color)
			.andl(flit(")"))
			.to(function (cc) {
				return new AST.SwitchColor(cc.head, cc.tail);
			});
	}),

	// <tex-int> ::= /[0-9]+/ (a whole number of TeX: the year, the month and the day of a date)
	texInt: memo(function (): Parser<string> {
		return regexLit(/^[0-9]+/);
	}),

	// <date-range> ::= start:<date> w'to' end:<date> ⇒ AST.DateRange(start, end)
	dateRange: memo(function (): Parser<AST.DateRange> {
		return p
			.date()
			.andl(fun(p.word("to")))
			.and(p.date)
			.to(function (se) {
				return new AST.DateRange(se.head, se.tail);
			});
	}),

	// <date> ::= y:<tex-int> '-' m:<tex-int> '-' d:( w'last' | <tex-int> )
	//             ( '+' n:( s:'-'* k:/[0-9]+/ ⇒ Sign(s) + k ) )? ⇒ AST.Date(y, m, d, n)
	//     (Sign(s): "-" when the number of the - of s is odd, else "")
	//     (spaces between the tokens (section 38, issue-spaces-accepted: TikZ stops at a space around last, which
	//     pgfcalendar compares as a text); the offset is a number of TeX whose signs are -, no + (+ ends it:
	//     \pgfcalendar@datetojulian, \pgfcalendar@unpack#1+ and \count8=#1, pgfcalendar.code.tex 370-394, 460-461))
	date: memo(function (): Parser<AST.Date> {
		return p
			.texInt()
			.andl(flit("-"))
			.and(p.texInt)
			.andl(flit("-"))
			.and(fun(or(regexLit(/^last(?![A-Za-z])/), p.texInt())))
			.and(
				fun(
					opt(
						lit("+").andr(
							fun(
								rep(lit("-"))
									.and(fun(regexLit(/^[0-9]+/)))
									.to(function (sk) {
										return (sk.head.toArray().length % 2 === 1 ? "-" : "") + sk.tail;
									})
							)
						)
					)
				)
			)
			.to(function (ymdn) {
				return new AST.Date(ymdn.head.head.head, ymdn.head.head.tail, ymdn.head.tail, ymdn.tail);
			});
	}),

	// ======== 15. expressions

	// <x-terms> ::= <x-chain>(<x-term>, <x-infix>)
	xTerms: memo(function (): Parser<AST.Terms> {
		return p.xChain(p.xTerm, p.xInfix);
	}),

	// <x-chain>(T, O) ::= first:T rest:( op:O t:T )* ⇒ AST.Terms(first, rest)
	xChain: memoArg(function (T: Lazy<AST.Term>, O: Lazy<string>): Parser<AST.Terms> {
		return T()
			.and(
				fun(
					rep(
						O()
							.and(T)
							.to(function (ot) {
								return {op: ot.head, t: ot.tail};
							})
					)
				)
			)
			.to(function (fr) {
				return new AST.Terms(fr.head, fr.tail);
			});
	}),

	// <whole>(R) ::= c:R ⇒ AST.Expr(c, None)
	//     (the expression that the rule R reads, as a whole expression without a conditional: the AST of a whole
	//     expression is AST.Expr everywhere)
	whole: memoArg(function (R: Lazy<AST.Terms>): Parser<AST.Expr> {
		return R().to(function (c) {
			return new AST.Expr(c, none);
		});
	}),

	// <whole-expr> ::= <whole>(<x-terms>)
	//     (the expression of the part before the first : of a text that TikZ cuts there: a part of a coordinate, an
	//     anchor, the angles of an arc and of around (a coordinate with a : is a polar one: tikz.code.tex 5252-5258,
	//     5289), the angle of angle of a tip and the start of domain (<colon-cut>). ?: can be only in parentheses or
	//     braces (<x-full>). The whole rest after the : (the radii of a polar coordinate and of an arc, and the like)
	//     is <x-full>)
	wholeExpr: memo(function (): Parser<AST.Expr> {
		return p.whole(p.xTerms);
	}),

	// <colon-cut> ::= head:<whole-expr> ':' rest:~/[\s\S]*/ ⇒ { head, rest }
	//     (an expression and the text after a ':' (the angle and the dimension of angle of a tip, the start and the end of
	//     domain: the meaning of the ':' is its user's). The expression is read as in a coordinate, so a ':' in its
	//     parentheses is its own (section 38, issue-colon-in-parentheses))
	colonCut: memo(function (): Parser<{head: AST.Expr; rest: UserText}> {
		return p
			.wholeExpr()
			.andl(flit(":"))
			.and(fun(regex(/^[\s\S]*/)))
			.to(function (hr) {
				return {head: hr.head, rest: UserText.of(hr.tail)};
			});
	}),

	// <x-full-of>(C) ::= c:C ab:( '?' a:<x-full-of>(C) ':' b:<x-full-of>(C) ⇒ { a, b } )? ⇒ AST.Expr(c, ab)
	//     (a whole expression, as pgfmath reads the text that TikZ gives it, whose chains are read by C (the text ends
	//     where C ends: at *( in a factor of calc, at ! in an amount); the conditionals group from the right, as in
	//     TypeScript: c ? a : b ? d : e is c ? a : (b ? d : e); pgfmath groups them from the left, ? and : being
	//     operators of the precedences 100 and 101, pgfmathparser.code.tex 914-915: section 38, issue-operator-grouping)
	xFullOf: memoArg(function (C: Lazy<AST.Terms>): Parser<AST.Expr> {
		var branch = function () {
			return p.xFullOf(C);
		};
		return C()
			.and(
				fun(
					opt(
						lit("?")
							.andr(branch)
							.andl(flit(":"))
							.and(branch)
							.to(function (ab) {
								return {a: ab.head, b: ab.tail};
							})
					)
				)
			)
			.to(function (cab) {
				return new AST.Expr(cab.head, cab.tail);
			});
	}),

	// <x-full> ::= <x-full-of>(<x-terms>)
	//     (a whole expression, as pgfmath reads it: in parentheses and braces, the arguments of a call, the value of a key
	//     of an expression (rotate=0?10:20: TikZ gives the value whole to pgfmath), a macro, a pgfmath command)
	xFull: memo(function (): Parser<AST.Expr> {
		return p.xFullOf(p.xTerms);
	}),

	// <time-value> ::= <x-full-of>(<x-chain>(<t-term>, <x-infix>))
	// <t-term>     ::= <x-term-of>(<x-primary>, <t-postfix>)
	// <t-postfix>  ::= <x-postfix> | /(ms|min|s|h)(?!(?!later)[A-Za-z0-9_])/
	//     (later may follow a unit: <anim-time> finds later in the text of the name, as TikZ does)
	//     (a time of an animation, in seconds: pgfmath with the postfix units s, ms, min and h, \pgfparsetime,
	//     pgfmoduleanimations.code.tex 186-200; section 36)
	timeValue: memo(function (): Parser<AST.Expr> {
		return p.xFullOf(() =>
			p.xChain(
				() => p.xTermOf(p.xPrimary, () => or(p.xPostfix, regexLit(/^(ms|min|s|h)(?!(?!later)[A-Za-z0-9_])/))),
				p.xInfix
			)
		);
	}),

	// <time-value-or-empty> ::= t:<time-value> ⇒ t | ε ⇒ AST.Text("")
	timeValueOrEmpty: memo(function (): Parser<AST.Expr | AST.Text<"">> {
		return or(p.timeValue, fun(success<AST.Expr | AST.Text<"">>(AST.Text.constant(""))));
	}),

	// <anim-time> ::= t:<capture>(<time-value>, <written-before>(<anim-later>)) l:<anim-later>? ⇒ AST.AnimTime(t, l)
	//     (a time key and a time value, after the time set before when later follows: \tikz@anim@parse@time and
	//     #1later, tikzlibraryanimations.code.tex 585-595; section 36, TimeOf)
	animTime: memo(function (): Parser<AST.AnimTime> {
		return p
			.capture(p.timeValue, p.writtenBefore(p.animLater()))
			.and(fun(opt(p.animLater())))
			.to(function (tl) {
				return new AST.AnimTime(tl.head, tl.tail);
			});
	}),

	// <anim-later> ::= w'later'
	animLater: memo(function (): Parser<string> {
		return p.word("later");
	}),

	// <anim-repeats> ::= w'for' d:<capture>(<time-value>, <written-before>(<anim-accumulating>)) a:<anim-accumulating>?
	//                      ⇒ AST.AnimRepeats(None, Some(d), a)
	//                  | a:<anim-accumulating> ⇒ AST.AnimRepeats(None, None, Some(a))
	//                  | n:<capture>(<x-full>, <written-before>(<anim-accumulating>)) a:<anim-accumulating>?
	//                      ⇒ AST.AnimRepeats(Some(n), None, a)
	//     (the value of repeats, #1accumulating and for#1: pgfmoduleanimations.code.tex 375-410; for ever without a count
	//     or a duration)
	animRepeats: memo(function (): Parser<AST.AnimRepeats> {
		var part = (R: () => Parser<AST.Expr>) =>
			p.capture(R, p.writtenBefore(p.animAccumulating())).and(fun(opt(p.animAccumulating())));
		return or(
			p
				.word("for")
				.andr(fun(part(p.timeValue)))
				.to(function (da) {
					return new AST.AnimRepeats(Option.empty, new Option.Some(da.head), da.tail);
				}),
			p.animAccumulating().to(function (a) {
				return new AST.AnimRepeats(Option.empty, Option.empty, new Option.Some(a));
			}),
			part(p.xFull).to(function (na) {
				return new AST.AnimRepeats(new Option.Some(na.head), Option.empty, na.tail);
			})
		);
	}),

	// <anim-accumulating> ::= w'accumulating'
	animAccumulating: memo(function (): Parser<string> {
		return p.word("accumulating");
	}),

	// <anim-along> ::= p:<arg>(<text-value>(<raw-text>(''))) s:( w'sloped' | w'upright' ) t:( w'in' t:<anim-time> ⇒ t )?
	//                    ⇒ AST.AnimAlong(p, s, t)
	//     (the value of along, \tikz@anim@handle@along#1 with sloped, upright and in#1: tikzlibraryanimations.code.tex
	//     516-556; the path is kept as written and read by <path-elems> where the object starts, a part of code)
	animAlong: memo(function (): Parser<AST.AnimAlong> {
		return p
			.arg(textRule(() => p.rawText("")))
			.and(
				fun(
					or(
						p.word("sloped").to((): "sloped" | "upright" => "sloped"),
						p.word("upright").to((): "sloped" | "upright" => "upright")
					)
				)
			)
			.and(fun(opt(p.word("in").andr(p.animTime))))
			.to(function (x) {
				return new AST.AnimAlong(x.head.head, x.head.tail, x.tail);
			});
	}),

	// <anim-control> ::= t:<arg>(<x-full>) v:<arg>(<x-full>) ⇒ AST.AnimControl(t, v)
	//     (the value of entry control and exit control, .code 2 args: pgfmoduleanimations.code.tex 794-803)
	animControl: memo(function (): Parser<AST.AnimControl> {
		return p
			.arg(p.xFull)
			.and(fun(p.arg(p.xFull)))
			.to(function (tv) {
				return new AST.AnimControl(tv.head, tv.tail);
			});
	}),

	// <anim-event-object> ::= n:<node-ref-name> p:( '.' p:( w'background' | w'text' ) ⇒ p )? ⇒ AST.AnimEventObject(n, p)
	//     (the value of of and of next: the name of an object and its part, \pgf@anim@decomp#1.#2,
	//     pgfmoduleanimations.code.tex 291-303)
	animEventObject: memo(function (): Parser<AST.AnimEventObject> {
		return p
			.nodeRefName()
			.and(fun(opt(lit(".").andr(fun(or(p.word("background"), p.word("text")))))))
			.to(function (np) {
				return new AST.AnimEventObject(np.head, np.tail);
			});
	}),

	// <anim-entry> ::= os:( o:<anim-names>(':') ':' ⇒ o )? as:<anim-names>('_') i:( '_' i:<name-item>('') ⇒ i )?
	//                    ⇒ AST.AnimEntry(os ?? AST.Items([]), as, i)
	//     (the name o:a_i of a key of animate, \tikz@anim@parse@colon#1:#2 and \tikz@anim@parse@under#1_#2:
	//     tikzlibraryanimations.code.tex 133-150, whose id after _ is a delimited argument, 146-149; its expanded name is
	//     read by ReadRequired, section 36, AnimateUnknown)
	animEntry: memo(function (): Parser<AST.AnimEntry> {
		return opt(p.animNames(":").andl(flit(":")))
			.and(fun(p.animNames("_")))
			.and(fun(opt(lit("_").andr(fun(p.nameItem(""))))))
			.to(function (x) {
				return new AST.AnimEntry(x.head.head.getOrElse(new AST.Items(List.empty)), x.head.tail, x.tail);
			});
	}),

	// <anim-names>(S) ::= <argument>(<name-list>) within <raw-text>(S)
	//     (the names of objects or attributes, which \foreach runs through: tikzlibraryanimations.code.tex 405-417;
	//     they end before S, and an empty name is skipped where they are used)
	animNames: memoArg(function (S: string): Parser<AST.Items<AST.Text>> {
		return withinRange(ruleOf<AST.Items<AST.Text>>(p.argument, p.nameList), ruleOf(p.rawText, S));
	}),

	// <anim-view> ::= <view-box-value> | n:<node-name> ⇒ AST.Items([AST.Coord(None, AST.NodeCoord(n, None))])
	animView: memo(function (): Parser<AST.Items<AST.CoordType>> {
		return or(p.viewBoxValue, () =>
			p.nodeName().to((n) => new AST.Items(List.empty.prepend(new AST.Coord(none, new AST.NodeCoord(n, none)))))
		);
	}),

	// <anim-quote-rest>(E) ::= b:w'base'? ks:( '=' a:<arg>(<keylist>('')) ⇒ a | '=' k:<key-item>(E) ⇒ AST.KeyList([Some(k)]) )? &/\s*([,}<E>]|$)/
	//                          ⇒ AST.AnimQuoteRest(b, ks)
	//     (what follows a value "v" of animate up to the end of its item: \tikz@animation@value@rest@base base and
	//     \tikz@animation@value@rest=#1, tikzlibraryanimations.code.tex 180-197; section 36, AnimationValue)
	animQuoteRest: memoArg(function (E: string): Parser<AST.AnimQuoteRest> {
		return opt(p.word("base"))
			.and(
				fun(
					opt(
						lit("=").andr(() =>
							or(
								() => p.arg(() => p.keylist("")),
								() => p.keyItem(E).to((k) => new AST.KeyList(List.empty.prepend<Option<AST.KeyItemType>>(some(k))))
							)
						)
					)
				)
			)
			.andl(fun(guard(regex(new RegExp("^\\s*(?:[,}" + escapeClass(E) + "]|$)")))))
			.to(function (bk) {
				return new AST.AnimQuoteRest(bk.head, bk.tail);
			});
	}),

	// <rdf-term> ::= n:<name-in-parens> ⇒ AST.RdfName(n)
	//              | '"' t:<rdf-text>('"') '"' s:( w'and' w'scope' w'content' ⇒ "scope content" )? ⇒ AST.RdfLiteral(t, s)
	//              | t:<rdf-text>('') ⇒ AST.RdfCurie(t)
	//     (a subject, a predicate or an object of an RDF statement, \tikz@rdf@parse@: tikzlibraryrdf.code.tex 119-151)
	rdfTerm: memo(function (): Parser<AST.RdfTerm> {
		return or(
			p.nameInParens().to((n): AST.RdfTerm => new AST.RdfName(n)),
			lit('"')
				.andr(fun(p.rdfText('"')))
				.andl(flit('"'))
				.and(
					fun(
						opt(
							p
								.word("and")
								.andr(fun(p.word("scope")))
								.andr(fun(p.word("content")))
								.to(() => "scope content")
						)
					)
				)
				.to((ts) => new AST.RdfLiteral(ts.head, ts.tail)),
			p.rdfText("").to((t) => new AST.RdfCurie(t))
		);
	}),

	// <rdf-text>(S) ::= <capture>(<rdf-chars>(S), <written-text>('"<S>'))
	//     (a text of an RDF statement, which is expanded in full when the statement is made: \edef, 158-180)
	rdfText: memoArg(function (S: string): Parser<AST.Captured<AST.Text>> {
		return p.capture(ruleOf(p.rdfChars, S), p.writtenText('"' + S));
	}),

	// <rdf-chars>(S) ::= <text-value>(t:/[^{}\\%"<S>]*/ ⇒ Trim(t))
	//     (the characters of a text of the RDF engine: a CURIE, a literal, a prefix)
	rdfChars: memoArg(function (S: string): Parser<AST.Text> {
		var t = regex(new RegExp('^[^{}\\\\%"' + escapeClass(S) + "]*")).to(TikzUtil.trim);
		return textRule(() => t)();
	}),

	// <b-terms> ::= <x-chain>(<b-term>, <x-infix>)
	bTerms: memo(function (): Parser<AST.Terms> {
		return p.xChain(p.bTerm, p.xInfix);
	}),

	// <n-full> ::= <x-full-of>(<x-chain>(<n-term>, <x-infix>))
	//     (an expression whose words without parentheses are the functions without arguments of the table: the number
	//     of the value of a macro of calc, <calc-value>; another word cannot be told from the name of a node, (a),
	//     (m-1-1), so it is no number there)
	nFull: memo(function (): Parser<AST.Expr> {
		return p.xFullOf(() => p.xChain(p.nTerm, p.xInfix));
	}),

	// <x-term-of>(P, S) ::= pre:<x-prefix>* p:<x-indexed>(P) post:S* ⇒ AST.Term(pre, p, post)
	xTermOf: memoArg(function (P: Lazy<AST.PrimaryType>, S: Lazy<string>): Parser<AST.Term> {
		return rep(p.xPrefix)
			.and(() => p.xIndexed(P))
			.and(fun(rep(S)))
			.to(function (ppp) {
				return new AST.Term(ppp.head.head, ppp.head.tail, ppp.tail);
			});
	}),

	// <x-indexed>(P) ::= p:P is:( '[' i:<x-full> ']' ⇒ i )+ ⇒ AST.Index(p, is)
	//                  | P
	//     (the items of an array by their indices, from 0, after a primary: {1,2,3}[1], \a[1][0]; an index binds more
	//     strongly than any operator, pgfmathparser.code.tex 922-923, 943)
	//     (P is read once, then the indices: the same values as the two alternatives, without reading P again where
	//     it has no index, which would read each nested primary twice at each depth)
	xIndexed: memoArg(function (P: Lazy<AST.PrimaryType>): Parser<AST.PrimaryType> {
		return Parsers.lazyParser(P)()
			.and(fun(rep(lit("[").andr(p.xFull).andl(flit("]")))))
			.to(function (pis): AST.PrimaryType {
				return pis.tail.isEmpty ? pis.head : new AST.Index(pis.head, pis.tail);
			});
	}),

	// <x-term> ::= <x-term-of>(<x-primary>, <x-postfix>)
	xTerm: memo(function (): Parser<AST.Term> {
		return p.xTermOf(p.xPrimary, p.xPostfix);
	}),

	// <b-term> ::= <x-term-of>(<x-primary>, <b-postfix>)
	bTerm: memo(function (): Parser<AST.Term> {
		return p.xTermOf(p.xPrimary, p.bPostfix);
	}),

	// <n-term> ::= <x-term-of>(<x-primary-of>(<x-function-none>), <x-postfix>)
	nTerm: memo(function (): Parser<AST.Term> {
		return p.xTermOf(ruleOf(p.xPrimaryOf, p.xFunctionNone), p.xPostfix);
	}),

	// <x-prefix> ::= '+' | '-' | '!' !~'='
	xPrefix: memo(function (): Parser<string> {
		return or(lit("+"), lit("-"), lit("!").andl(fun(not(tlit("=")))));
	}),

	// <x-primary> ::= <x-primary-of>(<x-name>)
	//     (a word without parentheses is a call of a function without arguments, of the table or declared: the parser
	//     reads no state, so every word is a call, whose name the evaluation looks up in Λ.functions)
	xPrimary: memo(function (): Parser<AST.PrimaryType> {
		return p.xPrimaryOf(p.xName);
	}),

	// <x-primary-of>(N) ::= <n-primary> | f:N ⇒ AST.Call(f, [])
	//     (the terms, with the words without parentheses that N reads as calls of functions without arguments)
	xPrimaryOf: memoArg(function (N: Lazy<string>): Parser<AST.PrimaryType> {
		return or(
			p.nPrimary(),
			Parsers.lazyParser(N)().to(function (c): AST.PrimaryType {
				return new AST.Call(c, List.empty);
			})
		);
	}),

	// <n-primary> ::= '(' e:<x-full> ')' ⇒ AST.Paren(e)
	//               | '{' e:<x-full> ',' es:<comma-list1>(<x-full>) '}' ⇒ AST.MathArray([e, ...es])
	//               | '{' e:<x-full> '}' ⇒ AST.Paren(e)
	//               | '"' t:<written-first>(<x-quote-text>, '"') '"' ⇒ AST.MathQuote(t)
	//               | <x-call>
	//               | <x-number>
	//     (the terms but a word without parentheses. A control sequence is no term: an expression with one (a macro, a
	//     number or length meaning) is a written value of the place that holds it, expanded to the text of its value
	//     where it is used: section 20. Braces with two items or more are an array, pgfmathparser.code.tex 953, 964-987;
	//     with one item, parentheses: section 38, issue-expr-braces. The text in quotes is not evaluated, 931: a control
	//     sequence in it makes that text a written value, expanded once where it is used)
	nPrimary: memo(function (): Parser<AST.PrimaryType> {
		return or(
			lit("(")
				.andr(p.xFull)
				.andl(flit(")"))
				.to(function (e): AST.PrimaryType {
					return new AST.Paren(e);
				}),
			// (the two alternatives of the braces, which read the same first item: it is read once, then the rest of
			// an array or the closing brace, which gives the same values without reading the item twice)
			lit("{")
				.andr(p.xFull)
				.and(
					fun(
						or(
							lit(",")
								.andr(fun(commaList1(p.xFull)))
								.andl(flit("}"))
								.to((es: List<AST.Expr>): Option<List<AST.Expr>> => some(es)),
							lit("}").to((): Option<List<AST.Expr>> => none)
						)
					)
				)
				.to(function (ees): AST.PrimaryType {
					var e = ees.head;
					return ees.tail.map((es): AST.PrimaryType => new AST.MathArray(es.prepend(e))).getOrElse(new AST.Paren(e));
				}),
			lit('"')
				.andr(fun(p.writtenFirst(p.xQuoteText, '"')))
				.andl(flit('"'))
				.to(function (t): AST.PrimaryType {
					return new AST.MathQuote(t);
				}),
			p.xCall().to((c): AST.PrimaryType => c),
			p.xNumber
		);
	}),

	// <x-parens> ::= '(' es:<x-args> ')' ⇒ AST.Items(es)
	//     (the arguments of a call in parentheses)
	xParens: memo(function (): Parser<AST.Items<AST.Expr>> {
		return lit("(")
			.andr(p.xArgs)
			.andl(flit(")"))
			.to((es) => new AST.Items(es));
	}),

	// <x-mixed> ::= '(' ')' ⇒ AST.Items([]) | <x-parens>
	//     (the arguments of a function that may take none or some: empty parentheses, or arguments in parentheses)
	xMixed: memo(function (): Parser<AST.Items<AST.Expr>> {
		return or(
			lit("(")
				.andl(flit(")"))
				.to((): AST.Items<AST.Expr> => new AST.Items(List.empty)),
			p.xParens()
		);
	}),

	// <x-with-operand> ::= <x-parens> | e:<whole>(<x-operand>) ⇒ AST.Items([e])
	//     (the arguments of a function that takes one or more: in parentheses, or one operand without them)
	xWithOperand: memo(function (): Parser<AST.Items<AST.Expr>> {
		return or(
			p.xParens(),
			p.whole(p.xOperand).to((e): AST.Items<AST.Expr> => new AST.Items(List.empty.prepend(e)))
		);
	}),

	// <call-parts>(E, A, P) ::= f:<x-function-empty> a:E ⇒ {f, args: a}
	//                         | f:<x-function-args> a:A ⇒ {f, args: a}
	//                         | f:<x-name> a:P ⇒ {f, args: a}
	//     (the name of a function and its arguments, read by the rule of the kind of the name in the table of the
	//     functions (a static table, as the parser reads no state): E after a function that may take none or some, A
	//     after one that takes one or more, P after any other name, a function that declare function or \tikzmath
	//     adds, looked up where it is called; a term and a call statement read their arguments by their own rules)
	callParts: memoArg(function <T>(
		E: () => Parser<T>,
		A: () => Parser<T>,
		P: () => Parser<T>
	): Parser<{f: string; args: T}> {
		return or(p.xFunctionEmpty().and(E), p.xFunctionArgs().and(A), p.xName().and(P)).to((fa) => ({
			f: fa.head,
			args: fa.tail
		}));
	}),

	// <x-call> ::= c:<call-parts>(<x-mixed>, <x-with-operand>, <x-parens>) ⇒ AST.Call(c.f, c.args.items)
	//     (a call of a function with its arguments, or with empty parentheses: a term)
	xCall: memo(function (): Parser<AST.Call> {
		return p.callParts(p.xMixed, p.xWithOperand, p.xParens).to((c) => new AST.Call(c.f, c.args.items));
	}),

	// <call-or-empty>(R) ::= R | ε ⇒ AST.Items([])
	//     (the arguments that R reads, or none)
	callOrEmpty: memoArg(function (R: () => Parser<AST.Items<AST.Expr>>): Parser<AST.Items<AST.Expr>> {
		return or(
			R(),
			Parsers.success(undefined).to((): AST.Items<AST.Expr> => new AST.Items(List.empty))
		);
	}),

	// <math-tail>(R) ::= <capture>(<call-or-empty>(R), <written-text>(';'))
	//     (the arguments of a call statement up to its ;, a written value when they have a macro, read where the
	//     statement runs, after its name is looked up)
	mathTail: memoArg(function (R: () => Parser<AST.Items<AST.Expr>>): Parser<AST.Captured<AST.Items<AST.Expr>>> {
		return p.capture(ruleOf(p.callOrEmpty, R), p.writtenText(";"));
	}),

	// <math-call> ::= c:<call-parts>(<math-tail>(<x-mixed>), <math-tail>(<x-with-operand>), <math-tail>(<x-parens>)) ';'
	//                   ⇒ AST.MathCall(c.f, c.args)
	//     (the call statement of \tikzmath, whose value is not used: the name, which has no macro, and the arguments
	//     as a term reads them, or none; a name that is no function of the table takes no operand without parentheses)
	mathCall: memo(function (): Parser<AST.StmtType> {
		return p
			.callParts(ruleOf(p.mathTail, p.xMixed), ruleOf(p.mathTail, p.xWithOperand), ruleOf(p.mathTail, p.xParens))
			.andl(flit(";"))
			.to((c): AST.StmtType => new AST.MathCall(c.f, c.args));
	}),

	// <x-operand> ::= t:<x-term> ⇒ AST.Terms(t, [])
	//     (the operand of a function written without parentheses: one term)
	xOperand: memo(function (): Parser<AST.Terms> {
		return p.xTerm().to(function (t) {
			return new AST.Terms(t, List.empty);
		});
	}),

	// <x-args> ::= <comma-list1>(<x-full>)
	xArgs: memo(function (): Parser<List<AST.Expr>> {
		return commaList1(p.xFull);
	}),

	// <x-quote-text> ::= <text-value>(~/[^"{}]*/)
	//     (the text in quotes, to the first ": pgfmathparser.code.tex 392; no braces. A text with a control sequence is
	//     a written value at the first reading (<written-first>), whose text expanded once this rule reads again: a name
	//     without meaning left in it (\alpha of MathJax) is read as text, for ToNumber or MathJax read it later)
	xQuoteText: memo(function (): Parser<AST.Text<UserText>> {
		return p.textValue(() => regex(/^[^"{}]*/).to(UserText.of));
	}),

	// <x-number> ::= /0[xX]/ digits:<x-hex-digits> ( u:<x-unit> | ~/[eE]/ exp:~/[+-]?[0-9]+/ )?
	//                  ⇒ AST.Number(digits, u, exp, Some("hex"))
	//              | /0[bB]/ digits:<x-bin-digits> ( u:<x-unit> | ~/[eE]/ exp:~/[+-]?[0-9]+/ )?
	//                  ⇒ AST.Number(digits, u, exp, Some("bin"))
	//              | digits:<x-digits> ( u:<x-unit> | ~/[eE]/ exp:~/[+-]?[0-9]+/ )? ⇒ AST.Number(digits, u, exp, None)
	//     (a hexadecimal or binary integer after 0x or 0b, pgfmathparser.code.tex 259-266, 612-652, whose value Primary
	//     reads; a digit is required after the prefix, so that 0bp is 0 with the unit bp)
	xNumber: memo(function (): Parser<AST.Number> {
		type UE = {u: Option<string>; exp: Option<string>};
		var number = function (
			prefix: RegExp | undefined,
			digits: () => Parser<UserText>,
			radix: Option<"hex" | "bin">
		): Parser<AST.Number> {
			var d = prefix === undefined ? digits() : regexLit(prefix).andr(fun(digits()));
			return d
				.and(
					fun(
						opt(
							or(
								p.xUnit().to(function (u): UE {
									return {u: some(u), exp: none};
								}),
								regex(/^[eE]/)
									.andr(fun(regex(/^[+-]?[0-9]+/)))
									.to(function (e): UE {
										return {u: none, exp: some(e)};
									})
							)
						)
					)
				)
				.to(function (du) {
					var ue = du.tail.getOrElse<UE>({u: none, exp: none});
					return new AST.Number(du.head, ue.u, ue.exp, radix);
				});
		};
		return or(
			number(/^0[xX]/, p.xHexDigits, some("hex")),
			number(/^0[bB]/, p.xBinDigits, some("bin")),
			number(undefined, p.xDigits, none)
		);
	}),

	// <x-text-number> ::= <whole>(<x-signed-number>)
	//     (a text of pgfmath read as a number, ToNumber of section 23: a number with a sign and a unit, as pgfmath reads
	//     the text in quotes, pgfmathparser.code.tex 426-527; no expression)
	xTextNumber: memo(function (): Parser<AST.Expr> {
		return p.whole(p.xSignedNumber);
	}),

	// <x-signed-number> ::= s:<x-sign>? n:<x-number> ⇒ AST.Terms(AST.Term([...s], n, []), [])
	xSignedNumber: memo(function (): Parser<AST.Terms> {
		var noSign: List<string> = List.empty;
		return opt(p.xSign)
			.and(p.xNumber)
			.to(function (sn) {
				var t = new AST.Term(sn.head.map((s) => noSign.prepend(s)).getOrElse(noSign), sn.tail, List.empty);
				return new AST.Terms(t, List.empty);
			});
	}),

	// <x-sign> ::= '+' | '-'
	xSign: memo(function (): Parser<string> {
		return or(lit("+"), lit("-"));
	}),

	// <x-hex-digits> ::= ~/[0-9A-Fa-f]+/
	xHexDigits: memo(function (): Parser<UserText> {
		return regex(/^[0-9A-Fa-f]+/).to(UserText.of);
	}),

	// <x-bin-digits> ::= ~/[01]+/
	xBinDigits: memo(function (): Parser<UserText> {
		return regex(/^[01]+/).to(UserText.of);
	}),

	// <x-digits> ::= /[0-9]+(\.[0-9]*)?|\.[0-9]+/
	xDigits: memo(function (): Parser<UserText> {
		return regexLit(/^(?:[0-9]+(\.[0-9]*)?|\.[0-9]+)/).to(UserText.of);
	}),

	// <x-unit> ::= /(bp|cc|cm|dd|em|ex|in|mm|mu|pc|pt|px|sp)(?![A-Za-z])/    (the units of the table of section 18:
	//     those of the table of units of MathJax, with mu, and bp, cc, dd and sp of TeX)
	xUnit: memo(function (): Parser<string> {
		return regexLit(/^(bp|cc|cm|dd|em|ex|in|mm|mu|pc|pt|px|sp)(?![A-Za-z])/);
	}),

	// <x-name> ::= /[A-Za-z][A-Za-z0-9_]*(?![A-Za-z0-9_])/    (the name of a function, with its arguments in parentheses:
	//     the evaluation looks it up in the table of the functions of its place, Λ.functions; a name that is not there
	//     is the error UnknownName of the lookup: Primary of section 23)
	xName: memo(function (): Parser<string> {
		return regexLit(/^[A-Za-z][A-Za-z0-9_]*(?![A-Za-z0-9_])/);
	}),

	// <x-function-args> ::= /(atan|sin|…|min|max)(?![A-Za-z0-9_])/    (the
	//     functions of the table of the functions that take one argument or more: one operand after one without
	//     parentheses is its one
	//     argument, \pgfmath@parse@@@@function, pgfmathparser.code.tex 683-697, 826-840; another count is the error
	//     of the call)
	xFunctionArgs: memo(function (): Parser<string> {
		return functionNamesRule("args");
	}),

	// <x-function-none> ::= /(rand|rnd|pi|e|true|false|random)(?![A-Za-z0-9_])/    (the functions of the table of the
	//     functions that take no arguments, or may take none: a static table, as the parser reads no state; the
	//     functions that declare function adds are not in it)
	xFunctionNone: memo(function (): Parser<string> {
		return functionNamesRule("none");
	}),

	// <x-function-empty> ::= /(random)(?![A-Za-z0-9_])/    (the functions of the table that may take no arguments and
	//     may take some, whose call with no arguments may be written with empty parentheses: random(),
	//     pgfmathfunctions.random.code.tex 147-170; the parentheses after a function that takes no arguments are the
	//     next operand, section 38, issue-function-without-arguments)
	xFunctionEmpty: memo(function (): Parser<string> {
		return functionNamesRule("empty");
	}),

	// <x-infix> ::= '==' | '>=' | '<=' | '!=' | '&&' | '||' | <x-arith> | '<' | '>'
	xInfix: memo(function (): Parser<string> {
		return or("==", ">=", "<=", "!=", "&&", "||", p.xArith(), "<", ">");
	}),

	// <x-arith> ::= '+' | '-' | '*' | '/' | '^'
	xArith: memo(function (): Parser<string> {
		return or("+", "-", "*", "/", "^");
	}),

	// <x-postfix> ::= '!' !~'=' | /r(?![A-Za-z0-9_])/
	xPostfix: memo(function (): Parser<string> {
		return or(lit("!").andl(fun(not(tlit("=")))), regexLit(/^r(?![A-Za-z0-9_])/));
	}),

	// <b-postfix> ::= /r(?![A-Za-z0-9_])/
	bPostfix: memo(function (): Parser<string> {
		return regexLit(/^r(?![A-Za-z0-9_])/);
	}),

	// ======== 16. tokens

	// <word>(s) ::= s !~/[A-Za-z]/  (w's')
	word: memoArg(function (s: string): Parser<string> {
		return Parsers.literal(s, /[A-Za-z]/);
	}),

	// <arg>(X) ::= '{' x:X '}' ⇒ x
	//     (an undelimited argument of a command of the language or of a part of a value, written as a group whose
	//     contents X reads; the arguments of a macro, which MacroArguments reads, are <tex-argument>)
	arg: memoArg(function <X>(X: Lazy<X>): Parser<X> {
		return lit("{").andr(X).andl(flit("}"));
	}),

	/** w'a' w'b' …: the words of the string separated by spaces, with white space between them. */
	words: memoArg(function (s: string): Parser<string> {
		var ws = s.split(" ");
		var q = p.word(ws[0]);
		for (var i = 1; i < ws.length; i++) {
			q = q.andl(fun(p.word(ws[i])));
		}
		return q.to(function () {
			return s;
		});
	}),

	// <cs-name> ::= /\\([a-zA-Z]+|[^a-zA-Z])/
	csName: memo(function (): Parser<string> {
		return regexLit(/^\\([a-zA-Z]+|[^a-zA-Z])/);
	}),

	// <macro-name> ::= <cs-name>
	//     (the name of a macro itself: variable, save path, use path, ampersand replacement; not expanded)
	macroName: memo(function (): Parser<string> {
		return p.csName();
	}),

	// <table-name> ::= t:/[^,{}\\%#]*/ ⇒ Trim(t)
	//     (a name looked up where it is used: a mark, a fading, a pattern; any name, empty too, = and brackets too, so
	//     that a name of no table is UnknownName where it is looked up; a value with a control sequence is a written
	//     value of the key, read where it is used; also the name that \pgfdeclarefading declares, which is looked up later)
	tableName: memo(function (): Parser<string> {
		return regex(/^[^,{}\\%#]*/).to(TikzUtil.trim);
	}),

	// <table-name-arg> ::= <arg>(<capture>(<text-value>(<table-name>), <written-text>('')))
	//     (the name of a table in an argument of a command, with macros too)
	tableNameArg: memo(function (): Parser<AST.Captured<AST.Text>> {
		return p.arg(fun(p.capture(textRule(p.tableName), p.writtenText(""))));
	}),

	// <pattern-value> ::= n:<text-value>(<pattern-name>) o:<options>? ⇒ AST.PatternValue(n, o)
	//     (the name of a pattern and the options of its parameters: \pgf@pat@checkname, pgflibrarypatterns.meta.code.tex
	//     184-190)
	patternValue: memo(function (): Parser<AST.PatternValue> {
		return textRule(p.patternName)()
			.and(fun(opt(p.options)))
			.to(function (no) {
				return new AST.PatternValue(no.head, no.tail);
			});
	}),

	// <pattern-name> ::= t:/[^,{}\\%#\[]*/ ⇒ Trim(t)
	//     (the name of a pattern, up to its first [, as <table-name>; a value with a control sequence in its name is a
	//     written value of the key, read where it is used)
	patternName: memo(function (): Parser<string> {
		return regex(/^[^,{}\\%#[]*/).to(TikzUtil.trim);
	}),

	// <pattern-box> ::= a:<coord-expr> w'and' b:<coord-expr> ⇒ AST.PatternBox(a, b)
	//     (bounding box of \tikzdeclarepattern: its two corners, tikzlibrarypatterns.meta.code.tex 39-43)
	patternBox: memo(function (): Parser<AST.PatternBox> {
		return p
			.coordExpr()
			.andl(fun(p.word("and")))
			.and(p.coordExpr)
			.to(function (ab) {
				return new AST.PatternBox(ab.head, ab.tail);
			});
	}),

	// <name-list> ::= xs:<comma-list1>(<name-item>(',')) ⇒ AST.Items(xs)
	//     (the names of matrix/inner style order; an empty name is skipped where they are used)
	nameList: memo(function (): Parser<AST.Items<AST.Text>> {
		return commaList1(() => p.nameItem(",")).to(function (xs) {
			return new AST.Items(xs);
		});
	}),

	// <name-item>(S) ::= <argument>(<text-value>(<table-name>)) within <raw-text>(S)
	//     (an item of a list of names, or a name delimited by S: a delimited argument, its contents when it is one group,
	//     as TikZ runs through the items separated by commas: \pgfutil@for, tikz.code.tex 4029, and \foreach for the
	//     names of an animation, tikzlibraryanimations.code.tex 405-417; the id of an animated attribute,
	//     \tikz@anim@parse@under#1_#2\pgf@stop, 146-149)
	nameItem: memoArg(function (S: string): Parser<AST.Text> {
		return withinRange(ruleOf<AST.Text>(p.argument, textRule(p.tableName)), ruleOf(p.rawText, S));
	}),

	// <text-value>(R) ::= t:R ⇒ AST.Text(t)
	//     (a text that the rule R of a whole key value, or of a part of it read later, gives: a word, a name, the name of
	//     a macro, code kept as written)
	textValue: memoArg(function <T extends string>(R: () => Parser<T>): Parser<AST.Text<T>> {
		return Parsers.lazyParser(R)()
			.spanned()
			.to(function ({result, span}) {
				// (the range read, or its Trim where R gave the text without the white space at its ends; another text
				// made by R is at the place of the range read)
				const trimmed = span.trim();
				return new AST.Text<T>(result === span.text ? span : result === trimmed.text ? trimmed : span.withText(result));
			});
	}),

	// <items-value>(R) ::= xs:R ⇒ AST.Items(xs)
	//     (a list that the rule R of a whole key value gives)
	itemsValue: memoArg(function <T extends AST.Value>(R: () => Parser<List<T>>): Parser<AST.Items<T>> {
		return Parsers.lazyParser(R)().to(function (xs) {
			return new AST.Items(xs);
		});
	}),

	// <amount-and-keyword> ::= a:<capture>(<x-full>, <written-text>(','))
	//                          w:( ',' k:<capture>(<argument>(<text-value>(<table-name>)), <written-text>(''))
	//                                    within <raw-text>(',') ⇒ k )?
	//                          ⇒ AST.AmountAndKeyword(a, w)
	//     (the value of shape sep and shape evenly spread: the amount, and the keyword after the comma, each a part of a
	//     delimited value, a written value if it holds a macro; the keyword is the delimited argument #1, whose braces are
	//     taken off, also those of the expanded text of a written value, read as a whole: AmountAndKeyword of section 32,
	//     pgflibrarydecorations.shapes.code.tex 231-241, 454-464)
	amountAndKeyword: memo(function (): Parser<AST.AmountAndKeyword> {
		const keyword = () =>
			withinRange(
				fun(p.capture(ruleOf<AST.Text>(p.argument, textRule(p.tableName)), p.writtenText(""))),
				fun(p.rawText(","))
			);
		return p
			.capture(p.xFull, p.writtenText(","))
			.and(fun(opt(lit(",").andr(keyword))))
			.to(function (aw) {
				return new AST.AmountAndKeyword(aw.head, aw.tail);
			});
	}),

	// <amount-and-keyword-or-empty> ::= v:<amount-and-keyword> ⇒ v | ε ⇒ AST.Text("")
	//     (an empty value spreads no shapes evenly: shape evenly spread, \ifx, 227)
	amountAndKeywordOrEmpty: memo(function (): Parser<AST.AmountAndKeyword | AST.Text<"">> {
		return or(p.amountAndKeyword, fun(success<AST.AmountAndKeyword | AST.Text<"">>(AST.Text.constant(""))));
	}),

	// <new-edge> ::= u:<arg>(<capture>(<node-name>, <written-text>(''))) v:<arg>(<capture>(<node-name>, <written-text>('')))
	//                opts:<arg>(<keylist>('')) labels:<arg>(<items-value>(<label>*)) ⇒ AST.Graph.NewEdge(u, v, opts, labels)
	//     (the value of new -> and the like, .code n args={4}: the two nodes, the options and the nodes of an edge, as
	//     those of edge node; tikzlibrarygraphs.code.tex 21-43)
	newEdge: memo(function (): Parser<AST.Graph.NewEdge> {
		const name = fun(p.arg(fun(p.capture(p.nodeName, p.writtenText("")))));
		return name()
			.and(name)
			.and(fun(p.arg(ruleOf(p.keylist, ""))))
			.and(fun(p.arg(labelList)))
			.to(({head: uvo, tail: labels}) => new AST.Graph.NewEdge(uvo.head.head, uvo.head.tail, uvo.tail, labels));
	}),

	// <class-pair> ::= from:<arg>(<text-value>(<table-name>)) to:<arg>(<text-value>(<table-name>))
	//                  ⇒ AST.Graph.ClassPair(from, to)
	//     (the color classes that a connector of a graph joins, .style 2 args: tikzlibrarygraphs.code.tex 1629-1655, 1816-1873)
	classPair: memo(function (): Parser<AST.Graph.ClassPair> {
		const name = fun(p.arg(textRule(p.tableName)));
		return name()
			.and(name)
			.to(({head, tail}) => new AST.Graph.ClassPair(head, tail));
	}),

	// <graph-declaration> ::= name:<arg>(<capture>(<graph-name>, <written-text>(''))) body:<arg>(<graph-group>)
	//                         ⇒ AST.Graph.Declaration(name, body)
	//     (declare, .code 2 args: tikzlibrarygraphs.code.tex 1365)
	graphDeclaration: memo(function (): Parser<AST.Graph.Declaration> {
		return p
			.arg(fun(p.capture(p.graphName, p.writtenText(""))))
			.and(fun(p.arg(p.graphGroup)))
			.to(({head, tail}) => new AST.Graph.Declaration(head, tail));
	}),

	// <polar-shift> ::= '(' a:<whole-expr> ':' d:<x-full> ')' ⇒ AST.Graph.PolarShift(a, d)
	//     (the angle and the distance of a step, two expressions and no point: \tikz@lib@graph@decompose@polar(#1:#2),
	//     tikzlibrarygraphs.code.tex 2335-2338)
	polarShift: memo(function (): Parser<AST.Graph.PolarShift> {
		return flit("(")()
			.andr(p.wholeExpr)
			.andl(flit(":"))
			.and(p.xFull)
			.andl(flit(")"))
			.to(({head, tail}) => new AST.Graph.PolarShift(head, tail));
	}),

	// <anchor-place-or-empty> ::= a:<anchor-place-value> ⇒ a | ε ⇒ AST.Text("")
	//     (an empty value is no anchor: left anchor and right anchor, tikzlibrarygraphs.code.tex 46-55)
	anchorPlaceOrEmpty: memo(function (): Parser<AST.Expr | AST.Name | AST.Text<"">> {
		return or(p.anchorPlaceValue, fun(success<AST.Expr | AST.Name | AST.Text<"">>(AST.Text.constant(""))));
	}),

	// <view-value> ::= az:<arg>(<x-full>) el:<arg>(<x-full>) ⇒ AST.View(az, el)
	//     (the two arguments of 3d view, .code 2 args: tikzlibraryperspective.code.tex 91)
	viewValue: memo(function (): Parser<AST.View> {
		return p
			.arg(p.xFull)
			.and(fun(p.arg(p.xFull)))
			.to(function (ae) {
				return new AST.View(ae.head, ae.tail);
			});
	}),

	// <vanishing-value> ::= <vanishing-point>
	vanishingValue: memo(function (): Parser<AST.VanishingPoint> {
		return p.vanishingPoint();
	}),

	// <vanishing-point> ::= '(' x:<x-full> ',' y:<x-full> ',' z:<x-full> ')' ⇒ AST.VanishingPoint(x, y, z)
	//     (a vanishing point of perspective/p, q and r, .code args={(#1,#2,#3)}: tikzlibraryperspective.code.tex 56-79)
	vanishingPoint: memo(function (): Parser<AST.VanishingPoint> {
		return flit("(")()
			.andr(p.xFull)
			.andl(flit(","))
			.and(p.xFull)
			.andl(flit(","))
			.and(p.xFull)
			.andl(flit(")"))
			.to(function (xyz) {
				return new AST.VanishingPoint(xyz.head.head, xyz.head.tail, xyz.tail);
			});
	}),

	// <domain-value> ::= a:<whole-expr> ':' b:<x-full> ⇒ AST.DomainValue(a, b)
	//     (the start and the end of domain, \tikz@plot@samples@recalc#1:#2\relax, tikz.code.tex 1297)
	domainValue: memo(function (): Parser<AST.DomainValue> {
		return p
			.wholeExpr()
			.andl(flit(":"))
			.and(p.xFull)
			.to(function (ab) {
				return new AST.DomainValue(ab.head, ab.tail);
			});
	}),

	// <std-bounds> ::= a:<whole-expr> ':' b:<x-full> ⇒ AST.StdBounds(a, Some(b)) | a:<x-full> ⇒ AST.StdBounds(a, None)
	//     (the bounds of the exponents of std, split at the first : written: pgfmathfloat.code.tex 1109-1128)
	stdBounds: memo(function (): Parser<AST.StdBounds> {
		return or(
			p
				.wholeExpr()
				.andl(flit(":"))
				.and(p.xFull)
				.to(function (ab) {
					return new AST.StdBounds(ab.head, some(ab.tail));
				}),
			p.xFull().to(function (a) {
				return new AST.StdBounds(a, none);
			})
		);
	}),

	// <number-list> ::= xs:<number-items> ⇒ AST.Items(xs)
	numberList: memo(function (): Parser<AST.Items<AST.ForeachItemType>> {
		return p.numberItems().to(function (xs) {
			return new AST.Items(xs);
		});
	}),

	// <number-items> ::= <fe-items-of>(<number-item>)
	//     (the items of a list of \foreach: TikZ runs through the list by \foreach)
	numberItems: memo(function (): Parser<List<AST.ForeachItemType>> {
		return p.feItemsOf(p.numberItem);
	}),

	// <number-item> ::= &( ( '...' | <x-full> )? ( &( ',' | '}' ) | !/[\s\S]/ ) ) t:<fe-value> ⇒ t
	//     (an item of \foreach that is ... or a whole expression, kept as written, or an empty item, which NumberValues
	//     leaves out)
	numberItem: memo(function (): Parser<AST.ForeachItemType> {
		return guard(
			fun(opt(or(lit("..."), p.xFull)).andl(fun(or(guard(or(lit(","), lit("}"))), not(regexLit(/^[\s\S]/))))))
		).andr(p.feValue);
	}),

	// <stmt-word> ::= /\\(scoped|foreach|…|graph)(?![A-Za-z])/
	//     (the words that begin the alternatives of <stmt> and <path-head>, and those that end statements)
	stmtWord: memo(function (): Parser<string> {
		return regexLit(STATEMENT_WORDS);
	}),

	// <whole-macro>(R, P) ::= c:<lone-cs> ⇒ AST.WholeMacro(c, R, None, P)
	//     (P is the place: "list" after in of \foreach, where no call with arguments is written, "place" elsewhere;
	//     in the stage of reading again, ReadRequired, it reads nothing: the text there is expanded already)
	wholeMacro: memoArg(function <T>(R: () => Parser<T>, P: "place" | "list"): Parser<AST.WholeMacro<T>> {
		return staged(
			p.loneCs().to(function (c) {
				return new AST.WholeMacro(c, R, none, P);
			}),
			Parsers.failure("a whole macro read again")
		);
	}),

	// <lone-cs> ::= !<stmt-word> !<font-head>
	//               !( w'\tikztonodes' | w'\pgfextra' | w'\pgfuseshading' | w'\verb' | w'\the' | '\\' | '\&' ) <cs-name>
	//     (one control sequence that is no command of the language: rule 4 of the macros)
	loneCs: memo(function (): Parser<string> {
		return not(p.stmtWord)
			.andr(fun(not(p.fontHead)))
			.andr(
				fun(
					not(
						or(
							p.word("\\tikztonodes"),
							p.word("\\pgfextra"),
							p.word("\\pgfuseshading"),
							p.word("\\verb"),
							p.word("\\the"),
							lit("\\\\"),
							lit("\\&")
						)
					)
				)
			)
			.andr(p.csName);
	}),

	// <capture>(R, X) ::= r:<complete>(R) !X ⇒ r | t:X ⇒ AST.WrittenValue(t, R, None)
	//     (a value whose reading by R stops at an open call is written: its macros are expanded where it is used, ReadAt,
	//     and a value of a key holds no open call but a whole value, TryReadKeyValue; in the stage of reading again,
	//     ReadRequired, the first alternative only, where no reading stops)
	capture: memoArg(function <T>(R: () => Parser<T>, X: Parser<AST.Tokens>): Parser<T | AST.WrittenValue<T>> {
		const read = Parsers.lazyParser(R)().andl(fun(not(fun(X))));
		return staged(
			or(
				p.complete(R).andl(fun(not(fun(X)))),
				X.to((t) => new AST.WrittenValue(t, R, none))
			),
			read
		);
	}),

	// <written-first>(R, S) ::= t:<written-text>(S) ⇒ AST.WrittenValue(t, R, None) | R
	//     (a value that holds a control sequence is written, whatever R reads of it: its macros are expanded where it is
	//     used and it is read by R then, ReadAt, so that R tells it by the text of its macros; in the stage of reading
	//     again, ReadRequired, R only. The written text stops at a character of S outside the groups: " of a text in
	//     quotes)
	writtenFirst: memoArg(function <T>(R: () => Parser<T>, S: string): Parser<T | AST.WrittenValue<T>> {
		const read = Parsers.lazyParser(R)();
		return staged(
			or(
				p.writtenText(S).to((t) => new AST.WrittenValue(t, R, none)),
				read
			),
			read
		);
	}),

	// <argument>(X) ::= X within Arg(Trim(<raw-text>('')))
	//     (one delimited argument, the whole of the text it is given, read by X without its spaces and, when it is one
	//     group, without its braces. A place whose spaces are not read (section 38, issue-spaces-accepted) reads its
	//     argument as <argument>(X) within B, whether it reads a macro again or not; a place where TeX keeps the spaces
	//     (the items of \foreach, the text of a quote, the text of a label: the sources in section 1) reads it as
	//     X within Arg(B). It is also the rule that reads again the text of a macro of a delimited argument, which the
	//     delimiter of the place has cut as written before; the delimiter is not read again in the expanded text,
	//     section 14, the values of the delimited form)
	argument: memoArg(function <T>(X: () => Parser<T>): Parser<T> {
		return withinArgument(X, ruleOf(p.rawText, ""), true);
	}),

	// <written-upto>(E) ::= &<with-cs>(E) p:<part-upto>(E) ⇒ p
	writtenUpto: memoArg(function (E: Parser<unknown>): Parser<AST.Tokens> {
		return guard(p.withCs(E)).andr(fun(p.partUpto(E)));
	}),

	// <part-upto>(E) ::= parts:( <plain-run>(E) | !E u:<written-unit> ⇒ u )* ⇒ AST.Tokens(parts)
	//     (the text of a written value up to the stop E outside the groups, or an unmatched '(', ')', '}')
	partUpto: memoArg(function (E: Parser<unknown>): Parser<AST.Tokens> {
		return textOf(or(p.plainRun(E), not(fun(E)).andr(p.writtenUnit)));
	}),

	// <written-text>(S) ::= <written-upto>(<stop-char>(S))
	writtenText: memoArg(function (S: string): Parser<AST.Tokens> {
		return p.writtenUpto(p.stopChar(S));
	}),

	// <stop-char>(S) ::= ~/[<S>]/
	stopChar: memoArg(function (S: string): Parser<string> {
		return regex(new RegExp("^[" + escapeClass(S) + "]"));
	}),

	// <written-before>(W) ::= <written-upto>(W)
	//     (a part of a value of the delimited form, before the word W)
	writtenBefore: memoArg(function (W: Parser<unknown>): Parser<AST.Tokens> {
		return p.writtenUpto(W);
	}),

	// <written-unit> ::= <paren-group> | <raw-group> | <tex-token>
	writtenUnit: memo(function (): Parser<string> {
		return or(p.parenGroup, p.rawGroup, p.texToken);
	}),

	// <plain-run>(E) ::= ps:( !E p:<plain-unit> ⇒ p )+ ⇒ Join(ps)
	plainRun: memoArg(function (E: Parser<unknown>): Parser<string> {
		return rep1(not(fun(E)).andr(p.plainUnit)).to(function (ps) {
			return ps.mkString("");
		});
	}),

	// <plain-chunk> ::= <plain-unit> | <plain-group>
	plainChunk: memo(function (): Parser<string> {
		return or(p.plainUnit, p.plainGroup);
	}),

	// <plain-unit> ::= ~/[A-Za-z]+/ | ~/[^(){}A-Za-z\\]/
	plainUnit: memo(function (): Parser<string> {
		return or(regex(/^[A-Za-z]+/), regex(/^[^(){}A-Za-z\\]/));
	}),

	// <with-cs>(E) ::= ( !E <plain-chunk> )* ( <tex-token> | ~'(' <with-cs>(<stop-char>('')) | ~'{' <with-cs>(<stop-char>('')) )
	//     (whether a control sequence comes before the stop E: a lookahead)
	withCs: memoArg(function (E: Parser<unknown>): Parser<unknown> {
		var inner = function () {
			return p.withCs(p.stopChar(""));
		};
		return rep(not(fun(E)).andr(p.plainChunk)).andr(fun(or(p.texToken, tlit("(").andr(inner), tlit("{").andr(inner))));
	}),

	// <plain-group> ::= ~'(' <plain-chunk>* ~')' | ~'{' <plain-chunk>* ~'}'
	plainGroup: memo(function (): Parser<string> {
		var group = function (open: string, close: string): Parser<string> {
			return tlit(open)
				.andr(fun(rep(p.plainChunk)))
				.andl(ftlit(close))
				.to(function (cs) {
					return open + cs.mkString("") + close;
				});
		};
		return or(fun(group("(", ")")), fun(group("{", "}")));
	}),

	// <tex-argument> ::= <raw-group> | <tex-token> | /[^{}\\%]/
	//     (an argument of a macro, a built-in meaning whose arguments MacroArguments reads as those of the macros of
	//     the user, TexMatch: an undelimited argument of TeX as it is written, after the spaces, a group with its braces,
	//     or one token, a control sequence or a character; a } is none. Its value is TexArgument of it, which reads the
	//     same: the contents of a group. The arguments of the declarations of the font are read by it too; those of the
	//     other commands of the language are <arg>, groups only)
	texArgument: memo(function (): Parser<string> {
		return Parsers.scanLiteral(function (text) {
			var a = TikzUtil.texArgument(text, 0);
			return a === undefined ? undefined : a.end;
		}, "an argument");
	}),

	// <let-reg> ::= '{' name:~/[^{}]*/ ~'}' ⇒ "{" + name + "}" | /[0-9]/
	//     (after the control word \p, \x, \y, \n, whose following spaces TeX skips; as it is written: its name is
	//     TexArgument of it)
	letReg: memo(function (): Parser<string> {
		return or(
			lit("{")
				.andr(fun(regex(/^[^{}]*/)))
				.andl(ftlit("}"))
				.to(function (n) {
					return "{" + n + "}";
				}),
			regexLit(/^[0-9]/)
		);
	}),

	// <param> ::= ~'#' n:~/[1-9#]/ ⇒ AST.Param(n)
	// (## is the # of a macro defined in the macro: TeX keeps one #, and MathJax as well; the spaces before # are
	// tokens of the text, as between #1 #2)
	param: memo(function (): Parser<AST.Param> {
		return tlit("#")
			.andr(fun(regex(/^[1-9#]/)))
			.to(function (n) {
				return new AST.Param(n);
			});
	}),

	// <tex-text> ::= items:( x:<verb> ⇒ AST.Token.Verb(x) | <escape>
	//                      | ~'{' x:<tex-text> ~'}' ⇒ AST.Token.Group(x) | <param> | ~/[^{}\\%#]+/ )* ⇒ AST.Tokens(items)
	texText: memo(function (): Parser<AST.Tokens> {
		return textOf(p.texTextItem);
	}),

	// <tex-text-item> ::= x:<verb> ⇒ AST.Token.Verb(x) | <escape> | ~'{' x:<tex-text> ~'}' ⇒ AST.Token.Group(x) | <param>
	//                   | ~/[^{}\\%#]+/
	texTextItem: memo(function (): Parser<AST.TokenType> {
		return or(
			p.verb().to(function (x): AST.TokenType {
				return new AST.Token.Verb(x);
			}),
			p.escape,
			tlit("{")
				.andr(p.texText)
				.andl(ftlit("}"))
				.to(function (x): AST.TokenType {
					return new AST.Token.Group(x);
				}),
			p.param,
			regex(/^[^{}\\%#]+/)
		);
	}),

	// <node-name> ::= <argument>(~/\s*/ t:<node-name-text> ⇒ AST.Name([t])) within <node-name-text>
	//     (the whole name of a node: where a node is named (a name in parentheses, name, alias, local bounding box) and
	//     where a reference takes the whole name (node cs, barycentric cs, above of); it may contain dots, as TikZ uses
	//     the name unsplit: name/.code, tikz.code.tex 951; \pgfpointanchor, 5035-5040, 5127, 1042. A name with a macro
	//     is read when the written value that holds it (a name in parentheses, a coordinate) is expanded: section 20)
	nodeName: memo(function (): Parser<AST.Name> {
		const name = p.argument(() => nameOf(regex(/^\s*/).andr(p.nodeNameText)));
		return withinRange(() => name, p.nodeNameText);
	}),

	// <node-name-text> ::= parts:( <name-text> | ~/\s*\./ )+ ⇒ Join(parts)
	nodeNameText: memo(function (): Parser<string> {
		return rep1(or(p.nameText, regex(/^\s*\./))).to((parts) => parts.mkString(""));
	}),

	// <node-ref-name> ::= <argument>(~/\s*/ t:<name-text> ⇒ AST.Name([t])) within <name-text>
	//     (the name of the node before the anchor of a coordinate and of matrix anchor: before the first '.' outside the
	//     groups; \tikz@calc@anchor#1.#2\tikz@stop, tikz.code.tex 5408; \tikz@matrix@split#1.#2, 4077)
	nodeRefName: memo(function (): Parser<AST.Name> {
		const name = p.argument(() => nameOf(regex(/^\s*/).andr(p.nameText)));
		return withinRange(() => name, p.nameText);
	}),

	// <name-text> ::= parts:( <tip-name-group>
	//                       | ~/(?:[^\s.,:;()\[\]{}\\|$#=!"%-]|-(?![-|]|\s+\|)|\s+(?=[^\s.,:;()\[\]}|$#=!"%-]|-(?![-|]|\s+\|)))+/ )+
	//                       ⇒ Join(parts)
	//     (a name ends before the '-' '|' of a coordinate, spaces between them too, and before '--'; another '-' is a
	//     character of the name, spaces around it too; a group in a name is characters of the name)
	nameText: memo(function (): Parser<string> {
		return rep1(
			or(
				p.tipNameGroup,
				regex(/^(?:[^\s.,:;()\[\]{}\\|$#=!"%-]|-(?![-|]|\s+\|)|\s+(?=[^\s.,:;()\[\]}|$#=!"%-]|-(?![-|]|\s+\|)))+/)
			)
		).to((parts) => parts.mkString(""));
	}),

	// <direction-name> ::= a:( w'north' | w'south' ) b:( w'east' | w'west' ) ⇒ a + " " + b
	//                    | w'right' | w'east' | w'up' | w'north' | w'left' | w'west' | w'down' | w'south'
	directionName: memo(function (): Parser<string> {
		return or(
			wordPair(["north", "south"], ["east", "west"]),
			p.word("right"),
			p.word("east"),
			p.word("up"),
			p.word("north"),
			p.word("left"),
			p.word("west"),
			p.word("down"),
			p.word("south")
		);
	}),

	// <escape> ::= ~/\\([a-zA-Z]+|[^a-zA-Z])/
	escape: memo(function (): Parser<string> {
		return regex(/^\\([a-zA-Z]+|[^a-zA-Z])/);
	}),

	// <verb> ::= ~/\\verb\*?([^a-zA-Z\s*])[^\n]*?\1/
	verb: memo(function (): Parser<string> {
		return regex(TikzConstants.verbRegex);
	})
};

/**
 * The end of X until ';' (chapter 1): the index after the first ';' out of braces from the offset (\; is not one), or,
 * where there is none, the end of the reading, the '}' that closes the group around or limit.
 */
function semicolonEnd(source: string, offset: number, limit: number): number {
	var depth = 0;
	for (var i = offset; i < limit; i++) {
		var ch = source.charAt(i);
		if (ch === "\\") {
			i++;
		} else if (ch === "{") {
			depth++;
		} else if (ch === "}") {
			if (depth === 0) {
				return i;
			}
			depth--;
		} else if (ch === ";" && depth === 0) {
			return i + 1;
		}
	}
	return limit;
}

/** The rules of the TikZ grammar, as the properties of the parser object. */
type TikzGrammar = typeof grammar;

p = Object.assign(new Parsers(), grammar);

export const TikzParser = p;

// The declaration rules for statements, the page and node text. The page delegates the declarations MathJax has.
export const definitionRules = {
	def: () => p.def(),
	edef: () => p.edef(),
	let: () => p.letMacro(),
	newcommand: () => p.newcommand(),
	renewcommand: () => p.newcommand()
} satisfies Record<string, () => Parser<AST.Def | AST.Let>>;
export type DefinitionName = keyof typeof definitionRules;

const definitionNames = Object.keys(definitionRules);

/**
 * The counts of the arguments of a function: the least and the most (Infinity: no most).
 */
export type MathArity = readonly [number, number];

/**
 * The table of the functions of the mathematical engine (pgfmath, section 94 of the manual): each name with the counts
 * of its arguments (MathArity), the one list of the names of the table. The parser reads one operand without
 * parentheses after the names that take one argument or more (<x-function-args>), the names that may take none
 * without parentheses (<x-function-none>) and with empty ones where they may take some too (<x-function-empty>), and
 * the command form of each name (<pgfmath-command>: mathCommands); the evaluation makes the first value of
 * Λ.functions from it with the procedure of each name (Values.ts: inconsistentFunctions checks that the two agree).
 */
export const mathFunctionArity: Readonly<Record<string, MathArity>> = {
	rand: [0, 0],
	rnd: [0, 0],
	pi: [0, 0],
	e: [0, 0],
	true: [0, 0],
	false: [0, 0],
	random: [0, 2],
	atan: [1, 1],
	sin: [1, 1],
	cos: [1, 1],
	tan: [1, 1],
	sqrt: [1, 1],
	abs: [1, 1],
	deg: [1, 1],
	rad: [1, 1],
	neg: [1, 1],
	factorial: [1, 1],
	exp: [1, 1],
	ln: [1, 1],
	log10: [1, 1],
	log2: [1, 1],
	round: [1, 1],
	floor: [1, 1],
	ceil: [1, 1],
	int: [1, 1],
	frac: [1, 1],
	real: [1, 1],
	isodd: [1, 1],
	iseven: [1, 1],
	isprime: [1, 1],
	not: [1, 1],
	reciprocal: [1, 1],
	sign: [1, 1],
	sec: [1, 1],
	cosec: [1, 1],
	cot: [1, 1],
	asin: [1, 1],
	acos: [1, 1],
	cosh: [1, 1],
	sinh: [1, 1],
	tanh: [1, 1],
	scalar: [1, 1],
	hex: [1, 1],
	Hex: [1, 1],
	oct: [1, 1],
	bin: [1, 1],
	dim: [1, 1],
	width: [1, 1],
	height: [1, 1],
	depth: [1, 1],
	atan2: [2, 2],
	veclen: [2, 2],
	add: [2, 2],
	subtract: [2, 2],
	multiply: [2, 2],
	divide: [2, 2],
	div: [2, 2],
	pow: [2, 2],
	mod: [2, 2],
	Mod: [2, 2],
	gcd: [2, 2],
	equal: [2, 2],
	greater: [2, 2],
	less: [2, 2],
	notequal: [2, 2],
	notless: [2, 2],
	notgreater: [2, 2],
	and: [2, 2],
	or: [2, 2],
	approxequalto: [2, 2],
	array: [2, 2],
	ifthenelse: [3, 3],
	min: [1, Infinity],
	max: [1, Infinity]
};

/**
 * The names of the functions of the table that a rule of the names reads: those that take one argument or more
 * (<x-function-args>), those that may take none (<x-function-none>), and those that may take none or some
 * (<x-function-empty>).
 */
function functionNamesRule(which: "args" | "none" | "empty"): Parser<string> {
	var names = Object.keys(mathFunctionArity).filter(function (f) {
		var [least, most] = mathFunctionArity[f];
		return which === "args" ? least > 0 : which === "none" ? least === 0 : least === 0 && most > 0;
	});
	return regexLit(new RegExp("^(" + names.join("|") + ")(?![A-Za-z0-9_])"));
}

/**
 * The command forms of the functions of the table (\pgfmath<f>, pgfmathfunctions.code.tex 64-103), by the names of
 * their control sequences (without the backslash): the function, and the count of its arguments in braces, each a
 * comma list of expressions whose values are the arguments of the function in order. A function with fixed counts
 * takes as many, and one that may take a varying count takes one (42-43); the names with digits are written in words
 * (pgfmathfunctions.basic.code.tex 523-526, pgfmathfunctions.trigonometric.code.tex 414-415), and max and min take
 * two (pgfmathfunctions.misc.code.tex 376-379, 403-406).
 */
export const mathCommands: Readonly<Record<string, {f: string; groups: number}>> = (function () {
	var names: Record<string, string> = {log10: "logten", log2: "logtwo", atan2: "atantwo"};
	var twoLists = ["max", "min"];
	var commands: Record<string, {f: string; groups: number}> = {};
	Object.keys(mathFunctionArity).forEach(function (f) {
		var [least, most] = mathFunctionArity[f];
		var groups = twoLists.includes(f) ? 2 : least === most ? least : 1;
		commands["pgfmath" + (names[f] ?? f)] = {f: f, groups: groups};
	});
	return commands;
})();

/**
 * <math-command-word>(n): the command forms of the functions (mathCommands) that take n arguments in braces, as one
 * rule of words for each n.
 */
function mathCommandWords(n: number): Parser<string> {
	var names = Object.keys(mathCommands).filter(function (c) {
		return mathCommands[c].groups === n;
	});
	return regexLit(new RegExp("^\\\\(" + names.join("|") + ")(?![A-Za-z])"));
}

// the declarations that select the font, or an axis of it, and the numbers of their arguments: the one list of their
// names (<font-head>, GRAMMAR_WORDS, the commands of the text mode)
const fontArguments = new Map<string, 0 | 1 | 2 | 4>([
	["fontencoding", 1],
	["fontfamily", 1],
	["fontseries", 1],
	["fontshape", 1],
	["fontsize", 2],
	["selectfont", 0],
	["usefont", 4]
]);

/** The names of the declarations that select the font, or an axis of it. */
export const selectionCommands = Array.from(fontArguments.keys());

/** FontArity(cmd): the number of the arguments of the declaration of the font cmd (\fontsize); the others have none. */
/** @spec FontArity */
export function fontArity(cmd: string): 0 | 1 | 2 | 4 {
	/** @branch FontArity[run] */
	return fontArguments.get(cmd.slice(1)) ?? 0;
}

// the TikZ commands of the math and of the text mode (section 2), with their rules
/**
 * <stmt-word>: the words that begin a statement of <stmt> (the commands of the alternatives and of <path-head>, and
 * the names of the conditionals), and the words that end statements (\end, \else, \fi): a macro
 * statement is none of them (a test checks that each word of the alternatives of <stmt> and <path-head> is here).
 */
/**
 * The words of the grammar of the specification: the control words that its rules write, the commands of the
 * language (rule 4 of the macros). A name of them that has no meaning where it is written is not usable at this
 * place, not an undefined name (ReportMacroProblem, section 20). A unit test checks that it is the set of the words of
 * the grammar of the specification.
 */
export const GRAMMAR_WORDS: ReadonlySet<string> = new Set(
	[
		...selectionCommands,
		"HUGE",
		"Huge",
		"LARGE",
		"Large",
		"SMALL",
		"Small",
		"Tiny",
		"arrow",
		"arrowreversed",
		"begin",
		"bf",
		"bfseries",
		"breakforeach",
		"calendar",
		"chainin",
		"clip",
		"colorlet",
		"coordinate",
		"datavisualization",
		"definecolor",
		"draw",
		"else",
		"end",
		"fi",
		"fill",
		"filldraw",
		"footnotesize",
		"foreach",
		"graph",
		"huge",
		"ifdim",
		"ifnum",
		"ifodd",
		"it",
		"itshape",
		"large",
		"makeatletter",
		"makeatother",
		"matrix",
		"mdseries",
		"n",
		"node",
		"normalfont",
		"normalsize",
		"p",
		"path",
		"pattern",
		"pgfdeclarefading",
		"pgfdeclarelayer",
		"pgfextra",
		"pgfkeys",
		"pgfkeysalso",
		"pgfmathparse",
		"pgfmathprintnumberto",
		"pgfmathsetlengthmacro",
		"pgfmathsetmacro",
		"pgfmathsetseed",
		"pgfmathtruncatemacro",
		"pgfresetboundingbox",
		"pgfset",
		"pgfsetlayers",
		"pgfuseshading",
		"pic",
		"relax",
		"rm",
		"rmfamily",
		"scoped",
		"scriptsize",
		"scshape",
		"sf",
		"sffamily",
		"shade",
		"shadedraw",
		"slshape",
		"small",
		"spy",
		"the",
		"tikz",
		"tikzdeclarepattern",
		"tikzfading",
		"tikzgraphforeachcolorednode",
		"tikzgraphsset",
		"tikzmath",
		"tikzset",
		"tikzstyle",
		"tikztonodes",
		"tiny",
		"tt",
		"ttfamily",
		"upshape",
		"useasboundingbox",
		"usegdlibrary",
		"usepgflibrary",
		"usetikzlibrary",
		"verb",
		...definitionNames,
		...Object.keys(mathCommandRules())
	].map(function (w) {
		return "\\" + w;
	})
);

defineGrammarWords(GRAMMAR_WORDS);
defineBooleanRule(p.boolValue);

// <stmt-word>: the words that begin the alternatives of <stmt> and <path-head>, and those that end statements
export const STATEMENT_WORDS = new RegExp(
	"^\\\\(" +
		definitionNames.join("|") +
		"|scoped|foreach|breakforeach|calendar|begin|end|else|fi|tikzset|tikzstyle|pgfkeysalso|pgfkeys|pgfset|tikzgraphsset|ifnum|ifdim|ifodd|pgfmathparse|pgfmathsetmacro|pgfmathsetlengthmacro|pgfmathtruncatemacro|pgfmathprintnumberto|" +
		Object.keys(mathCommandRules()).join("|") +
		"|colorlet|definecolor|pgfmathsetseed|tikzmath|tikz|tikzgraphforeachcolorednode|usetikzlibrary|usepgflibrary|usegdlibrary|tikzfading|pgfdeclarefading|tikzdeclarepattern|datavisualization|pgfresetboundingbox|pgfdeclarelayer|pgfsetlayers|arrow|arrowreversed|spy|makeatletter|makeatother|relax|path|draw|fill|filldraw|shade|shadedraw|pattern|clip|useasboundingbox|node|coordinate|matrix|pic|chainin|graph)(?![A-Za-z])"
);

/**
 * The TikZ commands of the page and of the texts of the nodes (section 2), by the names of their control sequences:
 * the rule that reads each after its name. The configuration makes the command of MathJax of each row (adding a
 * command is adding a row).
 */
export const commandRules: Readonly<Record<string, () => Parser<TextTikzCommand>>> = {
	tikz: () => p.tikz(),
	tikzset: () => p.tikzset(),
	tikzstyle: () => p.tikzstyle(),
	usetikzlibrary: () => p.usetikzlibrary(),
	pgfkeys: () => p.pgfkeys(),
	pgfset: () => p.pgfset(),
	tikzgraphsset: () => p.tikzgraphsset(),
	usepgflibrary: () => p.usepgflibrary(),
	usegdlibrary: () => p.usegdlibrary(),
	pgfdeclarelayer: () => p.pgfdeclarelayer(),
	pgfsetlayers: () => p.pgfsetlayers(),
	colorlet: () => p.colorlet(),
	definecolor: () => p.definecolor(),
	pgfmathsetseed: () => p.pgfmathsetseed(),
	tikzmath: () => p.tikzmath(),
	tikzfading: () => p.tikzfading(),
	pgfdeclarefading: () => p.pgfdeclarefading(),
	tikzdeclarepattern: () => p.tikzdeclarepattern(),
	pgfmathparse: () => p.pgfmathparse(),
	pgfmathsetmacro: () => p.pgfmathsetmacro(),
	pgfmathsetlengthmacro: () => p.pgfmathsetlengthmacro(),
	pgfmathtruncatemacro: () => p.pgfmathtruncatemacro(),
	pgfmathprintnumberto: () => p.pgfmathprintnumberto(),
	...mathCommandRules()
};
export const tikzCommands = Object.keys(commandRules);

/**
 * The TikZ environments of the page and of the texts of the nodes (section 2), by their names: the rule that reads
 * each after its \begin{…} (to its \end{…}), as commandRules.
 */
export const environmentRules: Readonly<Record<string, () => Parser<TextTikzCommand>>> = {
	tikzpicture: () => p.tikzpicture(),
	tikzfadingfrompicture: () => p.tikzfadingfrompicture()
};

/**
 * Reads a TikZ rule on TeX input after a command name (section 16), keeping the written range even when it stops.
 */
export function readCommand<T>(rule: Parser<T>, input: AST.SourceSpan) {
	return readSource(rule, input, {diagnosticInput: input});
}

/** The value of edge node: <items-value>(<label>*) (the key table of section 13). */
function labelList(): Parser<AST.Items<AST.PathLabelType>> {
	return p.itemsValue(labels);
}

/** <label>*, the rule of the items of edge node (labelList). */
function labels(): Parser<List<AST.PathLabelType>> {
	return rep(p.label);
}

/**
 * The rule <text-value>(R) of a whole key value whose rule R gives a text (a name, the name of a macro, code kept as
 * written): one rule for each R.
 */
export function textRule<T extends string>(R: () => Parser<T>): () => Parser<AST.Text<T>> {
	return ruleOf(p.textValue<T>, R);
}

/**
 * Whether the value rule of the built-in key P reaches, outside a key list, a part that is not expanded (TryReadKeyValue
 * of section 22): code (<stmts-text>, <stmts>), TeX code kept as written (<tex-text>: a node text, a label), or the name
 * of a macro (<macro-name>). A value of such a key is read by the rule itself, so that the code and the text are not
 * expanded before their readers read them and the name stays a name; a value that is one macro only where the rule
 * takes that macro itself as written (TryReadKeyValue, by the reading, not by the key). The keys are derived from the
 * grammar of the specification (KeyReadings.ts, which test/tikz-grammar/key-readings.mjs writes).
 */
export function readsUnexpanded(P: string): boolean {
	return keysReadUnexpanded.has(P);
}

/** The keys of readsUnexpanded, derived from the grammar of the specification (KeyReadings.ts). */
const keysReadUnexpanded = new Set(KEYS_READ_UNEXPANDED);

/**
 * The rule <capture>(R, <written-text>('')) of a key value (TryReadKeyValue), one rule for each R (Code.tryRead reads
 * the whole value by it).
 */
export function keyValueCapture<T>(R: () => Parser<T>): () => Parser<AST.Captured<T>> {
	return ruleOf(valueCapture<T>, R);
}

/** The parser of keyValueCapture(R). */
var valueCapture = memoArg(function <T>(R: () => Parser<T>): Parser<AST.Captured<T>> {
	return p.capture(R, p.writtenText(""));
});

// ---- the table of the values of the built-in keys (section 13)

// the table, made when it is first used (the rules of the grammar are complete then)
var keyValueTable: KeyTable | undefined = undefined;

/** The table of the values of the built-in keys (makeKeyValueTable), made when it is first used. */
function keyTable(): KeyTable {
	if (keyValueTable === undefined) {
		keyValueTable = makeKeyValueTable();
	}
	return keyValueTable;
}

/** The rule of a value that is one of the words: w'n' ⇒ AST.Text("n") for each word n. */
function oneOf<const N extends string>(...names: Constant<N>[]): () => Parser<AST.Text<N>> {
	return function () {
		return or(
			...(names.map(function (n) {
				return fun(
					p.words(n).to(function () {
						return n;
					})
				);
			}) as [Lazy<Constant<N>>, ...Lazy<Constant<N>>[]])
		).to(function (n) {
			return AST.Text.constant<N>(n);
		});
	};
}

/**
 * The rules of the values of the built-in keys that are no member of TikzParser (a choice of words, a rule with its
 * argument): the table of the values (makeKeyValueTable) and the effects of the keys (Keys.define) name the same rule,
 * whose type is the type of the value of the key.
 */
export const KeyRules = {
	// the rules of the values that are the rest of the value (the value is the TeX code of the key already)
	keys: function () {
		return p.keylist("");
	},
	labels: labelList,
	// (the text as it is written: a key that uses its value for other keys, or a text that a style or a template takes)
	raw: textRule(ruleOf(p.rawText, "")),
	spacing: function () {
		return p.spacingList("");
	},
	// (an empty value is the anchor of the node: tikz.code.tex 4000)
	matrixAnchor: function () {
		return or(p.matrixAnchor, fun(success<AST.NodeCoord | AST.Expr | AST.Name | AST.Text<"">>(AST.Text.constant(""))));
	},
	shade: oneOf("true", "false", "none"),
	trigFormat: oneOf("deg", "rad"),
	lineCap: oneOf(...lineCaps),
	lineJoin: oneOf(...lineJoins),
	tips: oneOf("true", "false", "proper", "on proper draw", "on draw", "never"),
	align: oneOf("flush left", "flush right", "flush center", "left", "right", "center", "justify", "none"),
	auto: oneOf("left", "right", "false"),
	textAlign: oneOf("left", "right", "center"),
	// (the side of the arrow of a state of automata: tikzlibraryautomata.code.tex 69-83)
	arrowSide: oneOf("above", "below", "left", "right"),
	// <text-value>(<macro-name>) | ε ⇒ AST.Text("") (the name of a macro itself, not expanded, or empty, which names
	// no macro: ampersand replacement, which accepts \& and empty only, section 38, issue-ampersand-replacement; the
	// numbers of the characters of text effects, tikzlibrarydecorations.text.code.tex 97-108)
	macroNameOrEmpty: function () {
		return or(textRule(p.macroName), fun(success(AST.Text.constant(""))));
	},
	tipLineCap: oneOf("round", "butt"),
	tipLineJoin: oneOf("round", "miter"),
	// (the type of a pattern: pgflibrarypatterns.meta.code.tex 18-21)
	patternType: oneOf("uncolored", "colored", "form only", "inherently colored")
};

/**
 * The rows of the keys of the names, each the full name of a name after the prefix (the type keeps the names, so that the
 * type of the table names every key: KeyRows).
 */
function put<const P extends string, const N extends readonly string[], S extends KeyValueSpec>(
	prefix: P,
	names: N,
	spec: S
): {[K in N[number] as `${P}${K}`]: S} {
	var t: Record<string, S> = {};
	for (var i = 0; i < names.length; i++) {
		t[prefix + names[i]] = spec;
	}
	return t as {[K in N[number] as `${P}${K}`]: S};
}

/** The rows of keys of /tikz/ (put). */
function tikz<const N extends readonly string[], S extends KeyValueSpec>(
	names: N,
	spec: S
): {[K in N[number] as `/tikz/${K}`]: S} {
	return put("/tikz/", names, spec);
}

/**
 * GD_RULES: the row of a key of graph drawing by its kind (GdKind): a layout key has no value, and a parameter the
 * value rule of its type (GraphDrawingKeys of section 34). A type without its rule is an error of the types.
 */
function gdRules() {
	return {
		"algorithm": nonev(),
		"length": req(p.xFull),
		"direction": req(p.growValue),
		"coordinate": req(p.coordValue),
		"canvas coordinate": req(p.coordValue),
		"anchor": req(p.anchorPlaceValue)
	} satisfies {[K in GdType | "algorithm"]: KeyValueSpec};
}

/** The row of the key of graph drawing of the name N. */
type GdRow<N extends GdName> = ReturnType<typeof gdRules>[GdKind<N>];

/**
 * The rows of the keys of graph drawing (GD_DECLARATIONS), each a key of /graph drawing/ and of /tikz/graphs/
 * (pgflibrarygraphdrawing.code.tex 45-59), with the row of its kind (GD_RULES).
 */
function gdRows(rules: ReturnType<typeof gdRules>): {
	[K in GdName as `/graph drawing/${K}` | `/tikz/graphs/${K}`]: GdRow<K>;
} {
	return tableRows<GdName, "/graph drawing/" | "/tikz/graphs/", {[K in GdName]: GdRow<K>}>(
		GD_NAMES,
		["/graph drawing/", "/tikz/graphs/"],
		(n) => rules[gdKind(n)]
	);
}

/**
 * The rows of the keys of a table of values by names (section 22): for each name of its declarations, in their order,
 * the row of its kind in the rules of the table (rowOf: Rows, the row of each name, is the rule of its kind), as the
 * key of that name under each of the paths P of its keys.
 */
function tableRows<N extends string, P extends string, Rows extends {[K in N]: KeyValueSpec}>(
	names: readonly N[],
	paths: readonly P[],
	rowOf: (n: N) => Rows[N]
): {[K in N as `${P}${K}`]: Rows[K]} {
	var t: Record<string, KeyValueSpec> = {};
	names.forEach(function (n) {
		var row = rowOf(n);
		paths.forEach(function (p) {
			t[p + n] = row;
		});
	});
	// (each name has its row under each path, as put builds its rows)
	return t as {[K in N as `${P}${K}`]: Rows[K]};
}

/**
 * The keys of graph drawing on /tikz/, as .forward to puts each of them there (tikzlibrarygraphdrawing.code.tex 71,
 * pgfkeys.code.tex 951-953): it makes a key that is not there, and adds itself to the code of a key that is, which is
 * forwarded to after its own effect (GdForwarded). One test of the rows Rows decides each key: whether Rows has its key
 * of /tikz/ already (forwarded) or not (a row of the rule of its kind, GD_RULES).
 */
function gdTikz<Rows extends Record<string, KeyValueSpec>>(
	rows: Rows,
	rules: ReturnType<typeof gdRules>
): {rows: GdTikzRows<Rows>; forwarded: GdName[]} {
	var t: Record<string, KeyValueSpec> = {};
	var forwarded: GdName[] = [];
	GD_NAMES.forEach(function (n) {
		if (TikzUtil.lookup(rows, "/tikz/" + n) !== undefined) {
			forwarded.push(n);
		} else {
			t["/tikz/" + n] = rules[gdKind(n)];
		}
	});
	return {rows: t as GdTikzRows<Rows>, forwarded: forwarded};
}

/** The rows of /tikz/ of the keys of graph drawing that the rows Rows do not have. */
type GdTikzRows<Rows> = {[K in GdName as `/tikz/${K}` extends keyof Rows ? never : `/tikz/${K}`]: GdRow<K>};

/**
 * SHAPE_KEY_RULES: the row of a key of the shapes by its kind (ShapeKeyKind): a key that sets an item the value rule of
 * the type of the item (an arc end one of ARC_END_WORDS; a boolean true without a value, as .is if of PGF), a key that
 * gives its value to others its text as it is written, which its effect gives to each of them, and a key that gives the
 * parts of its value the parts split by and (ApplyKey; section 28, ShapeKeys). A kind without its rule is an error of
 * the types.
 */
function shapeKeyRules() {
	return {
		"length": req(p.xFull),
		"number": req(p.xFull),
		"angle": req(p.xFull),
		"arc end": req(oneOf(...ARC_END_WORDS)),
		"outer sep": req(p.xFull),
		"boolean": optv(p.boolValue, "true"),
		"color": req(p.colorExpr),
		"star point": req(p.xFull),
		"corners": req(p.cornersValue),
		"seed": optv(p.xFull),
		"directions": req(p.directions),
		"tape bend": req(oneOf(...TAPE_BEND_WORDS)),
		"arrow length": req(p.arrowLength),
		"pointer size": req(p.pointerSize),
		"callout pointer": req(p.coordValue),
		"part count": req(p.xFull),
		"part aligns": req(p.partAligns),
		"part fills": req(p.partFills),
		"pass on": req(KeyRules.raw),
		"pass on parts": req(p.andParts),
		"pass on named parts": req(p.namedParts)
	} satisfies {[K in ShapeKeyType | ShapePassOnType]: KeyValueSpec};
}

/** The row of the key of the shapes of the name N. */
type ShapeKeyRow<N extends ShapeKeyName> = ReturnType<typeof shapeKeyRules>[ShapeKeyKind<N>];

/**
 * The rows of the keys of the shapes (SHAPE_KEY_DECLARATIONS), each a key of /pgf/, which /tikz/ reaches through its
 * unknown keys, with the row of its kind (SHAPE_KEY_RULES).
 */
function shapeKeyRows(rules: ReturnType<typeof shapeKeyRules>): {
	[K in ShapeKeyName as `/pgf/${K}`]: ShapeKeyRow<K>;
} {
	return tableRows<ShapeKeyName, "/pgf/", {[K in ShapeKeyName]: ShapeKeyRow<K>}>(
		SHAPE_KEY_NAMES,
		["/pgf/"],
		(n) => rules[shapeKeyKind(n)]
	);
}

/**
 * A row without a value (= missing). A key that takes no value has no default either (a value of TikZ's \tikzoption{k}[]
 * that the key never reads is not one).
 */
function nonev(): KeyNoValueRow {
	return {form: "none", rule: undefined};
}

/** A row = R: a value required, without a default (a .code or a .style of pgfkeys, whose value is \pgfkeysnovalue). */
function req<T extends AST.KeyValueShape>(rule: () => Parser<T>): KeyValueRow<T, false> {
	return {form: "required", rule: rule, tableRule: rule, missing: false};
}

/**
 * The row r of a key of an angle to which TikZJax also gives its own angles (Degrees, which ReadAngle reads as degrees
 * in either trig format): the keys that TikZJax uses with the angles that it computes (Made.angle).
 */
function angles<T, M extends boolean>(r: KeyValueRow<T, M>): KeyValueRow<T, M, Degrees> {
	return r;
}

/**
 * A row =! R: the keys that TikZ declares with \tikzoption{k}{…} and pgffor with its options: a value required, whose
 * default is \pgfkeysvaluerequired (tikz.code.tex 83-85, pgffor.code.tex 625-627).
 */
function valueRequired<T extends AST.KeyValueShape>(rule: () => Parser<T>): KeyValueRow<T, false> {
	return {form: "value required", rule: rule, tableRule: rule, missing: false};
}

/**
 * A row =?[d] R or =? R: a value that can be omitted, with the default of TikZ if it has one (.is if makes the default
 * true: pgfkeys.code.tex 901-904); without a default, the effect gets Missing for no value.
 */
function optv<T extends AST.KeyValueShape, S extends string>(
	rule: () => Parser<T>,
	d: Constant<S>
): KeyValueRow<T, false>;
function optv<T extends AST.KeyValueShape>(rule: () => Parser<T>): KeyValueRow<T, true>;
function optv<T extends AST.KeyValueShape, S extends string>(
	rule: () => Parser<T>,
	d?: Constant<S>
): KeyValueRow<T, boolean> {
	return {
		form: "optional",
		rule: rule,
		tableRule: rule,
		default: d === undefined ? undefined : UserText.constant(d),
		missing: d === undefined
	};
}

/**
 * A row =*[] R or =* R: a value that can be omitted, and an empty value is Missing (the keys whose default is empty in
 * TikZ, \tikzoption{right}[]{…}, and the keys without a default whose empty value TikZ reads as none). The value is read
 * by ε ⇒ Missing | R: the empty value is Missing by the rule, as written and as the value of a whole macro (section 13).
 */
function emptyv<T extends AST.KeyValueShape>(rule: () => Parser<T>, d?: ""): KeyValueRow<T | NoValue, true> {
	var read = memo(function (): Parser<T | NoValue> {
		return or(
			regex(/^$/).to(function (): T | NoValue {
				return NOVALUE;
			}),
			rule().to(function (x): T | NoValue {
				return x;
			})
		);
	});
	return {
		form: "empty",
		rule: read,
		tableRule: rule,
		default: d === undefined ? undefined : UserText.constant(d),
		missing: true
	};
}

/** The rows of the keys that TikZ declares with \tikzoption{k}{…} (valueRequired). */
function tikzoption<const N extends readonly string[], T extends AST.KeyValueShape>(
	names: N,
	rule: () => Parser<T>
): {[K in N[number] as `/tikz/${K}`]: KeyValueRow<T, false>} {
	return tikz(names, valueRequired(rule));
}

function makeKeyValueTable() {
	// (a row without a value, and no default)
	var none = nonev();
	var keys = KeyRules.keys;
	var pathElems = p.pathValue;
	var labels = KeyRules.labels;
	// (a key that uses its value for other keys: its text as it is written, which its effect gives to each of them
	// (ApplyKey), as TikZ's style or code gives #1 to them; a .style or .code without a default, so the value is required)
	var passedOn = req(KeyRules.raw);
	// (the rules of the texts of whole values: <text-value>(R) of the table)
	var tableName = textRule(p.tableName),
		stmtsText = textRule(p.stmtsText),
		macroName = textRule(p.macroName);
	// (the rows of the keys of graph drawing by their kinds)
	var gd = gdRules();
	var rows = {
		// -- transformations and coordinates
		...tikzoption(["x", "y", "z"], p.coordOrXFull),
		...tikz(["x radius", "y radius"], req(p.xFull)),
		...tikzoption(["xshift", "yshift", "xscale", "yscale", "xslant", "yslant", "scale"], p.xFull),
		...tikz(["rotate"], angles(valueRequired(p.xFull))),
		...tikzoption(["shift"], p.coordValue),
		...tikzoption(["scale around", "rotate around"], p.aroundValue),
		// (rotate around x/.code and the others: tikz.code.tex 441-467)
		...tikz(["rotate around x", "rotate around y", "rotate around z"], req(p.xFull)),
		...tikzoption(["cm"], p.cmValue), // (tikz.code.tex 347)
		...tikz(["reset cm", "shift only"], none), // (tikz.code.tex 348-349)
		...tikz(["turn"], none),
		// (the defaults: tikz.code.tex 1055, 483 .is if)
		...tikz(["transform shape", "current point is local"], optv(p.boolValue, "true")),
		...tikz(["transform canvas"], req(keys)),
		// -- the planes and three point perspective (the libraries 3d and perspective; the defaults:
		// tikzlibrary3d.code.tex 42-80, tikzlibraryperspective.code.tex 84-87, 107)
		...tikzoption(["plane origin", "plane x", "plane y"], p.coordValue),
		...tikz(["canvas is plane"], none),
		...tikz(
			[
				"canvas is xy plane at z",
				"canvas is yx plane at z",
				"canvas is xz plane at y",
				"canvas is zx plane at y",
				"canvas is yz plane at x",
				"canvas is zy plane at x"
			],
			optv(p.xFull, "")
		),
		// (the default of TikZ, {-30}{15} (tikzlibraryperspective.code.tex 107), is the angles of TikZJax itself, in
		// degrees in either trig format: the effect gets Missing for no value)
		...tikz(["3d view"], optv(p.viewValue)),
		...tikz(["perspective"], optv(keys, "p={(10,0,0)},q={(0,10,0)},r={(0,0,20)}")),
		// -- the ways to use the path, and the drawing attributes
		// (the defaults are empty: tikz.code.tex 520, 507, 192)
		...tikz(["draw", "fill"], emptyv(p.drawColor, "")),
		...tikz(["double"], emptyv(p.drawColor, "")),
		...tikzoption(["double distance"], p.xFull),
		...tikz(["double distance between line centers"], req(p.xFull)),
		...tikzoption(
			["draw opacity", "fill opacity", "text opacity", "opacity", "miter limit", "line width", "shading angle"],
			p.xFull
		),
		...tikz(["shade"], optv(KeyRules.shade, "true")), // (tikz.code.tex 501)
		...tikz(["clip", "use as bounding box"], none), // (tikz.code.tex 533, 534)
		...tikzoption(
			[
				"color",
				"concept color",
				"top color",
				"bottom color",
				"middle color",
				"ball color",
				"left color",
				"right color",
				"inner color",
				"outer color",
				"lower left",
				"lower right",
				"upper left",
				"upper right"
			],
			p.colorExpr
		),
		...tikzoption(["text"], p.colorOrDefault), // (read as a color in the box of the text; empty is none: tikz.code.tex 4113-4115)
		// (an empty value takes off the size: \ifx\tikz@text@width\pgfutil@empty, tikz.code.tex 3883, 4083-4096)
		...tikzoption(["text width", "text height", "text depth"], p.xFullOrEmpty),
		// (tikz.code.tex 1135-1147)
		...tikz(
			[
				"text centered",
				"text badly centered",
				"text badly ragged",
				"text badly ragged left",
				"text ragged",
				"text ragged left"
			],
			none
		),
		// (the keys that the shapes read are keys of /pgf/, which /tikz/ reaches through its unknown keys: their
		// declarations, ShapeKeys)
		...shapeKeyRows(shapeKeyRules()),
		// (outer sep gives its value to both of its keys, unless it is auto: pgfmoduleshapes.code.tex 893, 901-913)
		...put("/pgf/", ["outer sep"], passedOn),
		// (a number that the key reads, without an effect: pgflibraryshapes.multipart.code.tex 442-453, 506)
		...put("/pgf/", ["rectangle split allocate boxes"], req(p.xFull)),
		// (the point that the pointer of a callout points at, a point of the picture where the key is used, which sets the
		// item of callout relative pointer: tikzlibraryshapes.callouts.code.tex 12-28)
		...put("/pgf/", ["callout absolute pointer"], req(p.coordValue)),
		...tikzoption(["line cap", "cap"], KeyRules.lineCap),
		...tikzoption(["line join"], KeyRules.lineJoin),
		// (join: a word of line join, or a join of the library chains, whose default is empty:
		// tikzlibrarychains.code.tex 54-55)
		...tikz(["join"], emptyv(p.joinValue, "")),
		...tikzoption(["dash pattern"], p.dashPattern),
		...tikzoption(["dash phase"], p.xFull),
		...tikzoption(["dash"], p.dash),
		...tikz(["dash expand off"], none),
		...tikz(["even odd rule", "nonzero rule"], none), // (tikz.code.tex 240-241)
		...tikzoption(["shading"], tableName),
		...tikz(["preaction", "postaction"], req(keys)),
		...tikz(["path picture"], req(stmtsText)),
		...tikzoption(
			[
				"execute at begin scope",
				"execute at end scope",
				"execute at begin picture",
				"execute at end picture",
				"execute at begin to",
				"execute at end to"
			],
			stmtsText
		),
		...tikz(["baseline", "trim left"], optv(p.boxValue, "0pt")), // (tikz.code.tex 88, 95)
		...tikzoption(["trim right"], p.boxValue),
		...tikz(["path fading", "scope fading"], emptyv(tableName, "")), // (tikz.code.tex 565, 578)
		...tikz(["fit fading"], optv(p.boolValue, "true")), // (579 .is if)
		...tikz(["fading transform"], req(keys)),
		// (the names of the blend modes, which the evaluation checks: a value may be a variable of a \foreach)
		...tikz(["blend mode", "blend group"], req(tableName)),
		...tikz(["transparency group"], optv(keys)),
		...put("/pgf/transparency group options/", ["isolated", "knockout"], optv(p.boolValue, "true")), // (.is if)
		...tikz(["pattern"], emptyv(p.patternValue, "")), // (tikzlibrarypatterns.meta: \tikzoption{pattern}[])
		...tikzoption(["pattern color"], p.colorExpr), // (read as a color when a pattern uses it: tikzlibrarypatterns.code.tex 14)
		...tikz(["overlay"], optv(p.boolValue, "true")), // (tikz.code.tex 1090)
		...tikz(["rounded corners"], optv(p.xFull, "4pt")), // (282)
		...tikz(["sharp corners"], none), // (tikz.code.tex 283)
		// (the plots: tikz.code.tex 1225-1290; the sizes of the bars, pgflibraryplothandlers.code.tex)
		...tikzoption(["range", "yrange", "xrange"], KeyRules.raw),
		...tikzoption(["domain"], p.domainValue),
		...tikzoption(["samples at", "mark indices"], p.numberList),
		...tikzoption(["mark"], tableName),
		...tikzoption(["samples", "tension", "mark size", "mark phase", "mark repeat"], p.xFull),
		...tikzoption(["variable"], macroName),
		...tikz(["parametric"], optv(p.boolValue, "true")), // (tikz.code.tex 1262)
		...tikz(
			[
				"smooth",
				"smooth cycle",
				"sharp plot",
				"sharp cycle",
				"xcomb",
				"ycomb",
				"polar comb",
				"ybar",
				"ybar interval",
				"xbar interval",
				"xbar",
				"const plot",
				"const plot mark left",
				"const plot mark right",
				"const plot mark mid",
				"jump mark right",
				"jump mark mid",
				"jump mark left",
				"only marks"
			],
			none
		), // (tikz.code.tex 1233-1266)
		...put("/pgf/", ["bar width", "bar shift", "bar interval width", "bar interval shift"], req(p.xFull)),
		// (the library plotmarks: pgflibraryplotmarks.code.tex 249-286)
		...put("/pgf/", ["mark color"], req(p.markColor)),
		...put("/pgf/", ["text mark"], req(p.texText)),
		...put("/pgf/", ["text mark style"], req(keys)),
		...put("/pgf/", ["text mark as node"], optv(p.boolValue, "true")), // (.is if)
		// (the keys of \pgftext, pgfcorescopes.code.tex 139-148)
		...put("/pgf/text/", ["left", "center", "right", "top", "bottom", "base"], none),
		...put("/pgf/text/", ["x", "y", "rotate"], req(p.xFull)),
		// -- the settings of the path operations
		...tikz(["radius", "delta angle"], req(p.xFull)),
		...tikz(["start angle", "end angle"], angles(req(p.xFull))),
		...tikzoption(["xstep", "ystep", "bend pos", "bend angle", "parabola height"], p.xFull),
		...tikzoption(["at", "bend"], p.coordValue),
		...tikzoption(["step"], p.coordOrXFull),
		...tikz(["bend left", "bend right"], emptyv(p.xFull, "")), // (tikzlibrarytopaths.code.tex 30)
		...tikz(["name", "local bounding box", "alias"], req(p.nodeName)),
		...tikz(["new set", "set"], req(p.nodeName)), // (tikzlibrarygraphs.code.tex 81-91)
		...tikzoption(
			[
				"above of",
				"below of",
				"left of",
				"right of",
				"above left of",
				"below left of",
				"above right of",
				"below right of"
			],
			p.nodeName
		),
		...tikz(["name prefix", "name suffix"], req(p.nodeNameOrEmpty)), // (.initial=, no default: tikz.code.tex 952-953)
		...tikz(["centered"], none),
		...tikz(["late options"], req(keys)),
		...put("/pgf/", ["local bounding box"], req(p.nodeName)),
		...put("/pgf/", ["tips"], optv(KeyRules.tips, "true")), // (51)
		...tikz(["name path", "name path global"], req(p.pathName)),
		...tikz(["name path local"], passedOn), // (name path local/.code={\pgfkeys{/tikz/name path={#1}}}: tikzlibraryintersections.code.tex 23-25)
		...tikzoption(["save path", "use path"], macroName),
		...tikz(["name intersections"], req(keys)),
		...tikz(["append after command", "prefix after command", "insert path"], req(pathElems)),
		...tikzoption(["to path", "edge from parent path"], pathElems),
		// -- arrows, to and edge
		// (an arrow specification is read when the key is used, by the names of the tips then: section 27)
		...tikzoption(["arrows", ">"], p.texText),
		...tikzoption(["shorten <", "shorten >", "looseness", "out looseness", "in looseness"], p.xFull),
		...tikz(["out", "in"], angles(valueRequired(p.xFull))),
		// (the distances and the controls of a curved to: tikzlibrarytopaths.code.tex 66-78)
		...tikzoption(
			[
				"min distance",
				"max distance",
				"distance",
				"out min distance",
				"out max distance",
				"out distance",
				"in min distance",
				"in max distance",
				"in distance"
			],
			p.xFull
		),
		...tikzoption(["out control", "in control"], p.coordValue),
		...tikzoption(["controls"], p.controlsValue),
		// (curve to/.style and loop/.style: tikzlibrarytopaths.code.tex 26, 364-368)
		...tikz(["curve to", "loop"], none),
		...tikz(["relative"], optv(p.boolValue, "true")), // (tikzlibrarytopaths.code.tex 55)
		...tikz(["edge node"], req(labels)),
		...tikzoption(["circle connection bar switch color"], p.switchValue),
		...tikz(["circle connection bar"], none),
		...tikz(["circle through"], req(p.coordValue)),
		// -- nodes
		...tikzoption(["shape"], tableName),
		...tikzoption(["anchor"], p.anchorPlaceValue),
		...tikzoption(["growth parent anchor"], p.anchorPlaceValue),
		// (the anchors of the parent and the child of a tree: \tikzoption, tikz.code.tex 1373-1374)
		...tikzoption(["parent anchor", "child anchor"], p.anchorPlaceValue),
		...tikz(["align"], req(KeyRules.align)),
		// (the template of \halign of TikZ, which TikZJax does not read: its text is kept as it is written)
		...tikz(["node halign header"], req(KeyRules.raw)),
		...tikz(["transform shape nonlinear"], optv(p.boolValue, "true")), // (tikz.code.tex 1048)
		// (the keys of the library babel: .is if, tikz.code.tex 1478-1479)
		...tikz(["handle active characters in code", "handle active characters in nodes"], optv(p.boolValue, "true")),
		...tikzoption(["font", "node font", "execute at begin node", "execute at end node"], p.texText),
		...tikzoption(["node distance"], p.distancePair),
		...tikz(
			[
				"above",
				"below",
				"left",
				"right",
				"above left",
				"above right",
				"below left",
				"below right",
				"base left",
				"base right",
				"mid left",
				"mid right"
			],
			emptyv(p.positionValue, "")
		), // (tikz.code.tex 1008-1019)
		...tikz(["on grid", "sloped", "allow upside down"], optv(p.boolValue, "true")), // (.is if; tikz.code.tex 1096-1097)
		...tikz(["behind path", "in front of path"], none),
		...tikz(["on background layer"], optv(keys)),
		// (spy: tikzlibraryspy.code.tex 40-63)
		...tikz(["spy scope"], optv(keys)),
		...tikz(["lens"], req(keys)),
		...tikz(["spy connection path"], req(stmtsText)),
		// (views: tikzlibraryviews.code.tex 13-42; Views.ts)
		...tikz(["meet", "slice"], req(p.viewBoxValue)),
		// -- the keys of graph drawing (GraphDrawingKeys), each a key of /graph drawing/ and of /tikz/graphs/; those of
		// /tikz/ are made after all the other rows (gdTikz)
		...gdRows(gd),
		// (the text of the subgraph nodes: tikzlibrarygraphdrawing.code.tex 185-190)
		...tikz(["subgraph text top", "subgraph text bottom"], optv(keys, "text ragged")),
		...tikz(["subgraph text none"], none),
		...tikz(["subgraph text sep"], req(p.xFull)),
		...tikzoption(["pos"], p.xFull),
		...tikz(["auto"], emptyv(KeyRules.auto, "")), // (tikz.code.tex 1101)
		...tikz(["swap"], none), // (tikz.code.tex 1102)
		...tikz(["label", "pin"], req(p.labelValue)),
		...tikz(["label distance", "pin distance"], req(p.xFull)),
		...tikz(["label position", "pin position"], req(p.anchorPlaceValue)),
		...tikz(["pin edge"], req(keys)),
		...tikz(["absolute"], optv(p.boolValue, "true")), // (.is if)
		...tikz(["node contents", "pic type", "node quotes mean", "edge quotes mean", "pic quotes mean"], req(p.texText)),
		...tikz(["quotes mean pin", "quotes mean label"], none),
		...tikz(["direction shorthands"], none),
		...tikz(["fit"], req(p.fitValue)),
		...tikz(["rotate fit"], req(p.xFull)), // (rotate fit/.code: tikzlibraryfit.code.tex 14-17)
		// -- trees and petri
		...tikzoption(["level distance", "token distance", "sibling distance", "tokens"], p.xFull),
		...tikz(["sibling angle"], angles(req(p.xFull))),
		...tikzoption(["grow", "grow'"], p.growValue),
		...tikzoption(["clockwise from", "counterclockwise from"], p.xFull),
		...tikzoption(["grow via three points"], p.threePointsValue),
		...tikz(["grow cyclic", "children are tokens"], none),
		...tikz(["missing"], optv(p.boolValue, "true")), // (.is if: tikz.code.tex 1364-1365)
		// (the items of colored tokens are keys of the tokens, and those of structured tokens their texts, the items of a
		// list of \foreach: tikzlibrarypetri.code.tex 55-63)
		...tikzoption(["colored tokens"], keys),
		...tikzoption(["structured tokens"], p.byValue),
		// -- automata (tikzlibraryautomata.code.tex 54-61)
		...tikzoption(["initial text", "accepting text"], p.texText),
		...tikzoption(["initial where", "accepting where"], KeyRules.arrowSide),
		...tikzoption(["initial distance", "accepting distance"], p.xFull),
		// -- chains (the defaults of start chain, continue chain and on chain are empty: tikzlibrarychains.code.tex 14, 35,
		// 114)
		...tikz(["start chain", "continue chain", "on chain"], emptyv(p.chainSpec, "")),
		...tikz(["chain default direction", "start branch", "continue branch"], req(p.chainSpec)),
		// -- decorations and shadows
		...tikz(["decorate"], optv(p.boolValue, "true")), // (.is if: tikzlibrarydecorations.code.tex 15)
		// (the snakes, the old form of the decorations: \tikzoption{snake}[], whose empty value turns the snake on, and the
		// other options, tikzlibrarysnakes.code.tex 21-58)
		...tikz(["snake"], emptyv(tableName, "")),
		...tikzoption(["raise snake"], p.xFull),
		...tikz(["mirror snake"], optv(p.boolValue, "true")),
		...tikzoption(
			[
				"gap before snake",
				"line before snake",
				"gap after snake",
				"line after snake",
				"gap around snake",
				"line around snake"
			],
			p.xFull
		),
		// (\pgfkeys{/pgf/decoration/.cd, …}, pgfmoduledecorations.code.tex 49; the keys of \pgfusepath, which do nothing
		// in the options, pgfcorepathusage.code.tex 35-41)
		// (the functions of the expressions: .code of pgfmath, a value required, pgfmathfunctions.code.tex 112-114)
		...put("/pgf/", ["declare function"], req(p.declareFunctionValue)),
		// (.is choice of deg and rad: pgfmathfunctions.trigonometric.code.tex 21-27)
		...put("/pgf/", ["trig format"], req(KeyRules.trigFormat)),
		// (.is if, pgfmathfunctions.code.tex 119-137: the expressions of TikZJax read no spaces, so it does nothing)
		...put("/pgf/declare function/", ["ignore spaces"], optv(p.boolValue, "true")),
		// (the number format of \pgfmathprintnumber: pgfmathfloat.code.tex 973-1088; the defaults of std and of sci
		// precision are empty, an empty frac denom is none, and relative (relative*) and sci generic need a value)
		...put("/pgf/number format/", ["fixed", "sci", "fixed relative", "int detect", "int trunc", "frac"], none),
		...put("/pgf/number format/", ["std"], emptyv(p.stdBounds, "")),
		...put("/pgf/number format/", ["relative*"], valueRequired(p.xFull)),
		...put("/pgf/number format/", ["precision"], req(p.xFull)),
		...put("/pgf/number format/", ["sci precision"], emptyv(p.xFull, "")),
		...put(
			"/pgf/number format/",
			[
				"fixed zerofill",
				"sci zerofill",
				"1000 sep in fractionals",
				"skip 0.",
				"showpos",
				"assume math mode",
				"retain unit mantissa",
				"frac whole"
			],
			optv(p.boolValue, "true")
		), // (.is if)
		...put(
			"/pgf/number format/",
			["set decimal separator", "set thousands separator", "@dec sep mark", "@sci exponent mark", "frac TeX"],
			req(p.texText)
		),
		...put("/pgf/number format/", ["min exponent for 1000 sep", "frac shift"], req(p.xFull)),
		...put("/pgf/number format/", ["frac denom"], req(p.xFullOrEmpty)),
		...put("/pgf/number format/", ["sci 10e", "sci 10^e", "sci e", "sci E", "sci subscript", "sci superscript"], none),
		...put("/pgf/number format/", ["sci generic"], valueRequired(p.texText)),
		...put("/pgf/number format/sci generic/", ["mantissa sep", "exponent"], req(p.texText)),
		...put("/pgf/", ["decoration"], req(keys)),
		...put("/pgf/", ["stroke", "draw", "fill", "clip", "discard", "use as bounding box"], none),
		...tikz(["shadow scale", "shadow xshift", "shadow yshift"], req(p.xFull)),
		// (the codes of the shadows: tikzlibraryshadows.code.tex 22-30, 104-145; Shadows.ts)
		...tikz(["general shadow", "copy shadow", "double copy shadow"], optv(keys)),
		// -- matrices
		...tikz(["matrix"], optv(p.boolValue, "true")), // (tikz.code.tex 1460)
		...tikzoption(["row sep", "column sep"], KeyRules.spacing),
		// (an empty value is the anchor of the node: tikz.code.tex 4000)
		...tikzoption(["matrix anchor"], KeyRules.matrixAnchor),
		...tikzoption(["execute at begin cell", "execute at end cell", "execute at empty cell"], stmtsText),
		...tikz(["matrix/inner style order"], req(p.nameList)),
		...tikz(
			[
				"matrix/inner style/every cell",
				"matrix/inner style/column",
				"matrix/inner style/even odd column",
				"matrix/inner style/row",
				"matrix/inner style/even odd row",
				"matrix/inner style/cell"
			],
			none
		),
		...tikzoption(["ampersand replacement"], KeyRules.macroNameOrEmpty),
		// (the text of a style that they append to: every node/.append style={#1}, tikz.code.tex 975, 1467)
		...tikzoption(["nodes", "cells"], KeyRules.raw),
		// (the library matrix: the style matrix of nodes, \tikzoption{nodes in empty cells}[true], and the delimiters,
		// styles whose value is TeX code that \left and \right read: tikzlibrarymatrix.code.tex 15, 70, 86-124)
		...tikz(["matrix of nodes"], none),
		...tikz(["nodes in empty cells"], optv(p.boolValue, "true")),
		...tikz(["left delimiter", "right delimiter", "above delimiter", "below delimiter"], req(p.texText)),
		// -- the turtle (tikzlibraryturtle.code.tex 13-81: the keys under /tikz/turtle/; the default 90 of left and right
		// is the angle of TikZJax, which the effect gives for no value; fd, bk, lt, rt and how are built in)
		...tikz(["turtle"], req(keys)),
		...tikz(["turtle/home"], none),
		...tikz(["turtle/forward", "turtle/back"], optv(p.xFull, "\\pgfkeysvalueof{/tikz/turtle/distance}")),
		...tikz(["turtle/left", "turtle/right"], optv(p.xFull)),
		...tikz(["turtle/distance"], req(p.xFull)),
		// -- pics
		...tikz(["pic text"], req(p.texText)),
		...tikz(["pic text options"], req(keys)),
		...tikz(["pic actions"], none),
		...tikz(["angle radius", "angle eccentricity"], req(p.xFull)),
		// -- the nets of paper (tikzlibraryfolding.code.tex 18, 314-405: the codes of the faces kept as written)
		...tikzoption(["folding line length"], p.xFull),
		...tikzoption(FOLDING_FACE_NAMES, stmtsText),
		// -- the background of a picture (tikzlibrarybackgrounds.code.tex 40-50, 65-70)
		...tikz(
			[
				"inner frame sep",
				"inner frame xsep",
				"inner frame ysep",
				"outer frame sep",
				"outer frame xsep",
				"outer frame ysep"
			],
			req(p.xFull)
		),
		...tikz(
			[
				"show background rectangle",
				"show background top",
				"show background bottom",
				"show background left",
				"show background right",
				"show background grid"
			],
			none
		),
		// (the setup code of the style pics/angle, as \tikz@lib@angle@parse: tikzlibraryangles.code.tex 13-19)
		...put("/tikz/pics/", ["setup code", "background code", "foreground code", "code"], req(stmtsText)),
		// -- calendars
		...tikzoption(["dates"], p.dateRange),
		...tikz(["day list downward"], none),
		...tikzoption(["day xshift", "day yshift", "month xshift", "month yshift"], p.xFull),
		...tikzoption(["day text", "month text"], p.texText),
		// -- tagging (tikz.code.tex 5538, pgfcore.code.tex 46)
		...tikz(["actualtext", "alt", "artifact"], optv(p.texText)),
		...put("/pgf/", ["actualtext", "alt", "artifact"], optv(p.texText)),
		// -- the keys of the decorations
		...put("/pgf/decoration/", ["name", "pre", "post"], req(tableName)),
		...put(
			"/pgf/decoration/",
			[
				"pre length",
				"post length",
				"amplitude",
				"segment length",
				"start radius",
				"end radius",
				"raise",
				"aspect",
				"meta-amplitude",
				"meta-segment length"
			],
			req(p.xFull)
		),
		...put("/pgf/decoration/", ["angle"], angles(req(p.xFull))),
		...put("/pgf/decoration/", ["mirror", "path has corners", "reverse path"], optv(p.boolValue, "true")), // (.default, .is if)
		...put("/pgf/decoration/", ["moveto code", "lineto code", "curveto code", "closepath code"], req(stmtsText)),
		...put("/pgf/decoration/", ["mark"], req(p.markValue)),
		// -- the keys of \tikzdeclarepattern: those of TikZ, whose points are of TikZ (tikzlibrarypatterns.meta.code.tex
		// 37-60), and those of PGF, which the unknown keys of /tikz/patterns/ reach (32-35; pgflibrarypatterns.meta.code.tex
		// 14-48: .store in, the values required)
		...put("/tikz/patterns/", ["bottom left", "top right", "tile size"], req(p.coordValue)),
		...put("/tikz/patterns/", ["bounding box"], req(p.patternBox)),
		...put("/tikz/patterns/", ["tile transformation"], req(keys)),
		...put("/tikz/patterns/", ["infer tile bounding box"], optv(p.xFull, "0pt")),
		...put("/pgf/patterns/", ["name"], req(tableName)),
		...put("/pgf/patterns/", ["type"], req(KeyRules.patternType)),
		...put("/pgf/patterns/", ["defaults"], req(keys)),
		...put("/pgf/patterns/", ["parameters"], passedOn),
		...put("/pgf/patterns/", ["code", "set up code"], req(stmtsText)),
		...put("/pgf/patterns/", ["x", "y"], req(p.xFull)),
		// -- the keys of \datavisualization (tikzlibrarydatavisualization.code.tex): the axis system (2570-2591), the
		// options of the axes that it makes (x axis and y axis, 2436-2442; all axes, 535-538), the options of an axis
		// (length, 1438; ticks, whose default is some, 701-702), the steps of the ticks (1160, 1255-1266) and the line
		// visualizer, whose default name is line (2132-2151)
		...put("/tikz/data visualization/", ["scientific axes", "few", "some", "many", "none"], none),
		...put("/tikz/data visualization/", ["x axis", "y axis", "all axes"], req(keys)),
		...put("/tikz/data visualization/", ["about", "step"], req(p.xFull)),
		...put("/tikz/data visualization/", ["visualize as line"], optv(tableName, "line")),
		...put("/tikz/data visualization/axis options/", ["length"], req(p.xFull)),
		...put("/tikz/data visualization/axis options/", ["ticks"], optv(keys, "some")),
		// -- the keys of the animations (tikzlibraryanimations.code.tex): animate and its core keys (45-60; base, 59),
		// the options of the timelines (474-503; repeats and repeat have an empty default, restart the default true,
		// 341-346 of pgfmoduleanimations.code.tex; ease, ease in and ease out the default 0.5) and the events of begin
		// on and end on (pgfmoduleanimations.code.tex 506-531)
		...tikz(["animate"], req(keys)),
		...tikz(["make snapshot of", "make snapshot after"], req(p.timeValueOrEmpty)),
		...tikz(["make snapshot if necessary"], optv(p.timeValue, "0s")),
		...put("/tikz/animate/", ["scope", "sync"], req(keys)),
		...put("/tikz/animate/", ["base"], emptyv(keys)),
		...put("/tikz/animate/", ["entry"], none),
		// (the objects and the attributes are lists, which \foreach runs through: 405-417; a time can end with later,
		// \tikz@anim@parse@time, 585-595)
		...put("/tikz/animate/", ["object", "attribute"], req(p.nameList)),
		...put("/tikz/animate/", ["id"], req(tableName)),
		...put("/tikz/animate/", ["value"], passedOn),
		...put("/tikz/animate/", ["time", "resume"], req(p.animTime)),
		...put("/tikz/animate/", ["fork"], optv(p.animTime, "0later")),
		...put("/tikz/animate/options/", ["name"], req(tableName)),
		...put("/tikz/animate/options/", ["begin snapshot"], req(p.timeValue)),
		...put("/tikz/animate/options/", ["arrows"], req(p.texText)),
		...put("/tikz/animate/options/", ["shorten >", "shorten <"], req(p.xFull)),
		...put("/tikz/animate/options/", ["along"], req(p.animAlong)),
		...put("/tikz/animate/options/", ["entry control", "exit control"], req(p.animControl)),
		...put("/tikz/animate/options/", ["forever", "freeze", "stay", "jump"], none),
		...put("/tikz/animate/options/", ["restart"], optv(oneOf("true", "false", "never", "when not active"), "true")),
		...put("/tikz/animate/options/", ["repeats", "repeat"], emptyv(p.animRepeats)),
		...put("/tikz/animate/options/", ["begin", "end"], req(p.timeValue)),
		...put("/tikz/animate/options/", ["begin on", "end on", "transform"], req(keys)),
		...put("/tikz/animate/options/", ["origin"], req(p.coordValue)),
		...put("/tikz/animate/options/", ["ease", "ease in", "ease out"], optv(p.xFull, "0.5")),
		...put(
			"/pgf/animation/events/",
			["click", "mouse down", "mouse up", "mouse over", "mouse out", "mouse move", "begin", "end"],
			none
		),
		...put("/pgf/animation/events/", ["of", "of next"], req(p.animEventObject)),
		...put("/pgf/animation/events/", ["repeat"], req(p.xFull)),
		...put("/pgf/animation/events/", ["delay"], req(p.timeValue)),
		// -- the RDF engine (tikzlibraryrdf.code.tex 24-104): rdf engine is defined by rdf engine on (a code of TikZJax:
		// section 36, RDF)
		...tikz(["rdf engine on"], none),
		...put(
			"/tikz/rdf engine/",
			["prefix"],
			req(() => p.rdfChars(""))
		),
		...put("/tikz/rdf engine/", ["statement"], req(keys)),
		...put("/tikz/rdf engine/", ["get scope curie", "get new resource curie"], req(macroName)),
		...put("/tikz/rdf engine/statements/", ["subject", "predicate", "object"], req(p.rdfTerm)),
		...put("/tikz/rdf engine/statements/", ["is a container", "has as member"], none),
		// -- the options of \foreach (section 36; pgffor.code.tex 609-629, 670-757: var, count, evaluate, assign, evaluate
		// once, assign once and remember require a value, parse has the default false, expand list the default true)
		...put("/pgf/foreach/", ["var"], valueRequired(p.varValue)),
		...put("/pgf/foreach/", ["count"], valueRequired(p.countValue)),
		...put("/pgf/foreach/", ["evaluate", "evaluate once"], valueRequired(p.evaluateValue)),
		...put("/pgf/foreach/", ["assign", "assign once"], valueRequired(p.assignValue)),
		...put("/pgf/foreach/", ["remember"], valueRequired(p.rememberValue)),
		...put("/pgf/foreach/", ["parse"], optv(p.boolValue, "false")),
		...put("/pgf/foreach/", ["expand list"], optv(p.boolValue, "true")),
		...put("/pgf/decoration/", ["foot length", "stride length", "foot sep", "foot angle"], req(p.xFull)),
		...put("/pgf/decoration/", ["foot of"], req(tableName)),
		...put(
			"/pgf/decoration/",
			["shape start width", "shape start height", "shape end width", "shape end height"],
			req(p.xFull)
		),
		// (pgflibrarydecorations.shapes.code.tex 27-46)
		...put(
			"/pgf/decoration/",
			["shape start size", "shape end size", "shape size", "shape width", "shape height"],
			passedOn
		),
		...put("/pgf/decoration/", ["radius"], passedOn), // (pgfmoduledecorations.code.tex 59)
		...put("/pgf/decoration/", ["shape"], req(tableName)),
		...put("/pgf/decoration/", ["shape sep"], req(p.amountAndKeyword)),
		...put("/pgf/decoration/", ["shape evenly spread"], req(p.amountAndKeywordOrEmpty)),
		...put("/pgf/decoration/", ["anchor"], req(p.anchorPlaceValue)),
		...put("/pgf/decoration/", ["shape sloped", "shape scaled"], optv(p.boolValue, "true")), // (.is if)
		...put("/pgf/decoration/", ["text"], req(p.texText)),
		...put("/pgf/decoration/", ["text format delimiters"], req(p.textDelimiters)),
		...put("/pgf/decoration/", ["text color"], req(p.colorExpr)),
		...put("/pgf/decoration/", ["text align"], req(keys)),
		...put("/pgf/decoration/text align/", ["align"], req(KeyRules.textAlign)),
		...put("/pgf/decoration/text align/", ["left", "right", "center"], none),
		...put("/pgf/decoration/text align/", ["left indent", "right indent"], req(p.xFull)),
		...put("/pgf/decoration/text align/", ["fit to path", "fit to path stretching spaces"], optv(p.boolValue, "true")), // (.is if, .default)
		// (the keys of text effects along path: tikzlibrarydecorations.text.code.tex 86-155)
		...tikz(["text effects"], req(keys)),
		...put(
			"/pgf/decoration/text effects/",
			["path from text", "fit text to path", "scale text to path"],
			optv(p.boolValue, "true")
		), // (.is if)
		...put("/pgf/decoration/text effects/", ["path from text angle"], req(p.xFull)),
		...put(
			"/pgf/decoration/text effects/",
			["character count", "character total", "letter count", "letter total", "word count", "word total"],
			req(KeyRules.macroNameOrEmpty)
		),
		...put("/pgf/decoration/text effects/", ["word separator"], req(p.texText)),
		...put("/pgf/decoration/text effects/", ["reverse text", "group letters"], none),
		...put("/pgf/decoration/text effects/", ["repeat text"], optv(p.xFull, "-1")), // (.default=-1)
		// (tikzlibrarydecorations.text.code.tex 110, 126-134, 143)
		...put("/pgf/decoration/text effects/", ["style characters"], req(p.styleCharactersValue)),
		...put("/pgf/decoration/text effects/", ["character command"], req(p.texText)),
		...put("/pgf/decoration/text effects/", ["replace characters"], req(p.replaceCharactersValue)),
		...put("/pgf/decoration/", ["reset marks"], none),
		...put("/pgf/decoration/", ["mark connection node"], req(p.nodeNameOrEmpty)),
		...put("/pgf/decoration/", ["transform"], req(keys)),
		// -- the keys of the graphs
		// (the directions and the strategies of the placement, tikzlibrarygraphs.code.tex 2060-2400)
		...put(
			"/tikz/graphs/",
			["grow right", "grow left", "grow up", "grow down", "branch right", "branch left", "branch up", "branch down"],
			optv(p.xFull, "1")
		),
		...put(
			"/tikz/graphs/",
			[
				"grow right sep",
				"grow left sep",
				"grow up sep",
				"grow down sep",
				"branch right sep",
				"branch left sep",
				"branch up sep",
				"branch down sep"
			],
			optv(p.xFull, "1em")
		),
		...put("/tikz/graphs/", ["Cartesian placement", "circular placement", "grid placement", "no placement"], none),
		...put("/tikz/graphs/", ["clockwise", "counterclockwise"], optv(p.xFull, "\\tikzgraphVnum")),
		...put("/tikz/graphs/", ["chain shift", "group shift"], req(p.coordValue)),
		...put("/tikz/graphs/", ["chain polar shift", "group polar shift"], req(p.polarShift)),
		...put("/tikz/graphs/", ["radius", "phase", "wrap after", "x", "y"], req(p.xFull)),
		...put("/tikz/graphs/", ["V", "W"], req(p.feListItems)),
		...put("/tikz/graphs/", ["declare"], req(p.graphDeclaration)),
		...put("/tikz/graphs/", ["quick"], optv(p.boolValue, "true")), // (.is if: 2480)
		...put(
			"/tikz/graphs/placement/",
			["width", "depth", "local width", "local depth", "element count", "chain count", "level"],
			req(p.xFull)
		),
		...put("/tikz/graphs/", ["use existing nodes"], optv(p.boolValue, "true")), // (.is if: tikzlibrarygraphs.code.tex 77)
		...put("/tikz/graphs/", ["simple", "multi"], none),
		// (the edges: tikzlibrarygraphs.code.tex 21-70, 1223-1281, 1515-1526)
		...put("/tikz/graphs/", ["new ->", "new --", "new <-", "new <->", "new -!-"], req(p.newEdge)),
		...put("/tikz/graphs/", ["default edge kind"], req(textRule(p.graphEdgeKind))),
		...put("/tikz/graphs/", ["default edge operator"], req(keys)),
		...put("/tikz/graphs/", ["left anchor", "right anchor"], req(p.anchorPlaceOrEmpty)),
		...put("/tikz/graphs/", ["source edge style", "target edge style"], req(keys)),
		...put("/tikz/graphs/", ["source edge node", "target edge node"], req(labels)),
		...put("/tikz/graphs/", ["source edge clear", "target edge clear"], none),
		...put(
			"/tikz/graphs/",
			["put node text on incoming edges", "put node text on outgoing edges"],
			optv(KeyRules.raw, "")
		),
		// (the color classes and the operators: tikzlibrarygraphs.code.tex 176, 1402-1431, 1629-1998)
		...put("/tikz/graphs/", ["color class"], req(tableName)),
		...put(
			"/tikz/graphs/",
			[
				"source",
				"source'",
				"source''",
				"target",
				"target'",
				"all",
				"not source",
				"not source'",
				"not source''",
				"not target",
				"not target'",
				"not all",
				"!source",
				"!source'",
				"!source''",
				"!target",
				"!target'",
				"!all",
				"no edges"
			],
			none
		),
		...put(
			"/tikz/graphs/",
			[
				"recolor source by",
				"recolor source' by",
				"recolor source'' by",
				"recolor target by",
				"recolor target' by",
				"recolor all by"
			],
			req(tableName)
		),
		...put(
			"/tikz/graphs/",
			["matching and star", "matching", "complete bipartite", "induced complete bipartite"],
			optv(p.classPair, "{target'}{source'}")
		),
		...put(
			"/tikz/graphs/",
			["clique", "induced independent set", "path", "induced path", "cycle", "induced cycle", "grid"],
			optv(tableName, "all")
		),
		...put("/tikz/graphs/", ["butterfly"], optv(keys, "")),
		...put("/tikz/graphs/butterfly/", ["level"], req(p.xFull)),
		...put("/tikz/graphs/butterfly/", ["from", "to"], req(tableName)),
		...put("/tikz/graphs/", ["operator"], req(stmtsText)),
		...put("/tikz/graphs/", ["nodes", "edges"], req(keys)),
		...put("/tikz/graphs/", ["edge node"], req(labels)),
		// (the names and the texts of the nodes: tikzlibrarygraphs.code.tex 1265-1267, 1283-1292, 1310-1315, 1387-1404)
		...put("/tikz/graphs/", ["name", "name separator", "number nodes sep"], req(p.nodeNameOrEmpty)),
		...put("/tikz/graphs/", ["fresh nodes", "trie"], optv(p.boolValue, "true")), // (.is if: 1267, 1284)
		...put("/tikz/graphs/", ["number nodes"], optv(p.xFull, "1")),
		...put("/tikz/graphs/", ["typeset", "as"], req(p.texText)),
		...put("/tikz/graphs/", ["empty nodes", "math nodes"], none),
		// -- the keys of name intersections
		...put("/tikz/intersection/", ["of"], req(p.ofPair)),
		...put("/tikz/intersection/", ["by"], req(p.byValue)),
		...put("/tikz/intersection/", ["name"], req(p.nodeName)),
		...put("/tikz/intersection/", ["sort by"], emptyv(p.nodeName)),
		...put("/tikz/intersection/", ["total"], req(macroName)),
		// -- the keys of the coordinate systems
		...put("/tikz/cs/", ["x", "y", "z", "x radius", "y radius", "angle", "latitude", "longitude"], req(p.xFull)),
		...put("/tikz/cs/", ["radius"], passedOn), // (tikz.code.tex 5142)
		...put("/tikz/cs/", ["name", "node", "first node", "second node"], req(p.nodeName)),
		...put("/tikz/cs/", ["first line", "second line"], req(p.lineValue)),
		...put("/tikz/cs/", ["point"], req(p.coordValue)),
		...put("/tikz/cs/", ["solution"], req(p.xFull)),
		...put("/tikz/cs/", ["anchor"], req(p.anchorPlaceValue)),
		...put("/tikz/cs/", ["horizontal line through", "vertical line through"], req(p.coordValue)),
		// -- the vanishing points of three point perspective (.code args: tikzlibraryperspective.code.tex 54-80)
		...put("/perspective/", ["p", "q", "r"], req(p.vanishingValue)),
		// -- the keys of the arrow tips
		...put(
			"/pgf/arrow keys/",
			["length", "width", "width'", "inset", "inset'", "line width", "line width'"],
			req(p.tipDim)
		),
		...put("/pgf/arrow keys/", ["angle"], req(p.tipAngle)),
		...put("/pgf/arrow keys/", ["angle'"], req(p.xFull)),
		...put("/pgf/arrow keys/", ["line cap"], req(KeyRules.tipLineCap)),
		...put("/pgf/arrow keys/", ["line join"], req(KeyRules.tipLineJoin)),
		...put("/pgf/arrow keys/", ["color"], emptyv(p.colorExpr)),
		...put("/pgf/arrow keys/", ["sep"], optv(p.tipDim, "0.88pt .3 1")), // (pgfcorearrows.code.tex 498)
		...put("/pgf/arrow keys/", ["reversed", "swap", "quick", "bend"], none),
		...put("/pgf/arrow keys/", ["flex", "flex'"], optv(p.xFull, "1")), // (pgfmodulebending.code.tex 25, 27)
		...put("/pgf/arrow keys/", ["harpoon"], optv(p.boolValue, "true")), // (503)
		...put("/pgf/arrow keys/", ["scale", "scale length", "scale width"], emptyv(p.xFull)),
		...put("/pgf/arrow keys/", ["slant", "arc", "n", "cap angle"], req(p.xFull)),
		...put("/pgf/arrow keys/", ["fill"], emptyv(p.drawColor, "")) // (520)
	};
	var onTikz = gdTikz(rows, gd);
	return {rows: {...rows, ...onTikz.rows}, gdForwarded: onTikz.forwarded};
}

/** The table of the values of the built-in keys: their rows, and the keys of graph drawing forwarded from /tikz/. */
type KeyTable = ReturnType<typeof makeKeyValueTable>;

/** The rows of the built-in keys, by their full names (the type names each key, with the type of its row). */
export type KeyRows = KeyTable["rows"];

/** The full name of a built-in key. */
export type KeyName = keyof KeyRows;
