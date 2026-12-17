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
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *    tex/generic/pgf/math/pgfmathfunctions.random.code.tex
 *    tex/generic/pgf/utilities/pgffor.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Mark Wibrow
 *    (pgfmathfunctions.random.code.tex, pgffor.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the values of the variables, the expressions and their random
 *    numbers, the colors, the collected transformations of the options, and the values and the options of \foreach (the
 *    record of a loop: its variables, var, count, evaluate, remember, expand list), written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The values of the evaluation (Part II of docs/tikz_language_specification.html, sections 20, 23 and the colors
// of 26): the variables and the arguments, the text of tokens, the expressions, the colors, the state of the keys
// of the options (Λ.optContext, Λ.transforms), and the values of \foreach. The layer above the kinds: it uses no
// other layer of the evaluation.

import {lexTeX} from "../../../input/tikz/TexInput.js";
import {error, illegalState, missingReturn, nameTaken, notRight, unknownKind} from "../../../core/tikz/TikzError.js";
import {NameTable} from "../../../core/tikz/NameTable.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import type {Parser} from "../../../fp/Parsers.js";
import {AST, isMissing} from "../../../input/tikz/TikzNodes.js";
import {TikzParser, mathFunctionArity, ruleOf} from "../../../input/tikz/TikzParser.js";
import type {MathArity} from "../../../input/tikz/TikzParser.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import {TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";
import type {Constant, ExpansionText, MadeText} from "../../../util/tikz/TikzUtil.js";
import {writeMade} from "../MadeText.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Colors} from "../../../util/tikz/Colors.js";
import type {Color, ForegroundColor} from "../../../util/tikz/Colors.js";
import {Code, Env} from "../Env.js";
import {ColorNames} from "../ColorNames.js";
import {angle, Read, withReadValue} from "../Read.js";
import type {
	KeptAssignment,
	LoopAssignmentCode,
	LoopOptions,
	LoopRecord,
	NumberValue,
	PgfValue,
	TextValue
} from "../Env.js";
import {Page} from "../Page.js";
import type {PageState} from "../Page.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import type {KeyArg} from "../Keys.js";
import {itemValue, keyPart, keyText} from "../Repositories.js";
import {
	expandTokens,
	expandedText,
	pgfmathText,
	readKeyValue,
	readRequired,
	setFunctionArgument,
	setLoopCount,
	setLoopEvaluate,
	setLoopVariable,
	valueText
} from "../Macros.js";
import type {MacroValue} from "../Macros.js";
import type {BoxSize} from "../NodeShapes.js";
import {augment} from "./Kinds.js";

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		// the body of a function of declare function, which its call runs (CallDeclared)
		interface FunctionDef extends DeclaredBody {}
		// the two cases of the rows x, y, z and step of the table of the keys: a coordinate, or an expression (the value
		// of a key of an expression)
		interface Expr {
			unitVector(context: DrawingContext, axis: "X" | "Y" | "Z"): Point;
			// the step of a grid on the axis that a value of step, xstep or ystep gives
			gridStep(context: DrawingContext, axis: "x" | "y"): NumberValue;
		}
		// the item without its value, its name with the arguments args (their texts) put in, of an item of a style whose
		// whole value (KeyPart) is a parameter #k of the style that is omitted (omitted[k - 1]): StyleKeys uses it in
		// place of the item; undefined for another item
		interface KeyItem {
			withoutValue(omitted: boolean[], args: UserText[]): AST.KeyItem | undefined;
		}
		interface Quote {
			withoutValue(omitted: boolean[], args: UserText[]): undefined;
		}
		interface EdgeEndItem {
			withoutValue(omitted: boolean[], args: UserText[]): AST.EdgeEndItem | undefined;
		}
		interface Native {
			withoutValue(omitted: boolean[], args: UserText[]): undefined;
		}
		interface AnimSpec {
			withoutValue(omitted: boolean[], args: UserText[]): undefined;
		}
		// the item of a key list as pgfkeys reads it back (KeyListText)
		interface KeyItem {
			itemText(): UserText;
		}
		interface Quote {
			itemText(): UserText;
		}
		interface EdgeEndItem {
			itemText(): UserText;
		}
		interface Native {
			itemText(): UserText;
		}
		interface AnimSpec {
			itemText(): UserText;
		}
		interface Expr {
			// Eval: the value of pgfmath, a number, a text or an array
			pgfValue(context: DrawingContext): PgfValue;
			// ToNumber of Eval: the number of the value
			value(context: DrawingContext): NumberValue;
		}
		// Color⟦x⟧ of each kind of x
		interface ColorExpr {
			color(context: DrawingContext): Color;
		}
		interface DefaultColor {
			color(context: DrawingContext): undefined;
		}
	}
}

// ======== 20. variables and arguments

augment(AST.KeyItem, {
	withoutValue: function (omitted, args) {
		// (the whole value one parameter #k, read by <param>; pgfkeys sees a value omitted in the value of the item, two
		// levels of braces off: \ifx\pgfkeyscurrentvalue\pgfkeysnovalue@text, pgfkeys.code.tex 409)
		var p = this.span === undefined ? undefined : Code.tryRead(TikzParser.param, keyPart(this.span));
		return p !== undefined && p.n !== "#" && omitted[Number(p.n) - 1] === true
			? new AST.KeyItem(this.nameRange.withText(TikzUtil.macroBody(this.name, args)), Option.empty)
			: undefined;
	},
	// (the name, and the value as written in braces)
	itemText: function () {
		return UserText.of(
			this.name +
				this.value
					.map(function (v) {
						return "={" + v + "}";
					})
					.getOrElse("")
		);
	}
});

augment(AST.Quote, {
	withoutValue: function () {
		return undefined;
	},
	// (the text as written in braces, which <quote-text> takes off, and the rest as written)
	itemText: function () {
		return UserText.of('"{' + this.text.writtenText() + '}"' + this.swap.getOrElse("") + " " + this.rest.getOrElse(""));
	}
});

// (what a node of a graph gives to its edges stays it without the value of the key after the > or the <: >draw=#1 is
// >draw)
augment(AST.EdgeEndItem, {
	withoutValue: function (omitted, args) {
		const plain = this.plain.withoutValue(omitted, args);
		if (plain === undefined) return undefined;
		const name = plain.nameRange.trim();
		return new AST.EdgeEndItem(this.side, new AST.Text<UserText>(name.part(this.sign.length, name.text.length)), plain);
	},
	itemText: function () {
		return this.plain.itemText();
	}
});

// (a procedure of TikZJax in a key list: the items that a label or a pin adds to the options of its node)
augment(AST.Native, {
	withoutValue: function () {
		return undefined;
	},
	// (no text: a procedure of TikZJax is in no key list that the input writes)
	itemText: function () {
		return UserText.constant("");
	}
});

// (a specification :a={v} of an animation: among the options of a picture, a scope, a path or a node only, whose keys
// are not a key list that <keylist> reads, so in no style and in no key list that pgfkeys reads back)
augment(AST.AnimSpec, {
	withoutValue: function () {
		return undefined;
	},
	itemText: function () {
		return UserText.constant("");
	}
});

// ======== 23. expressions

/**
 * The table of the operators (the table of the precedences of 23 章): the function of the table of the functions that
 * each is (PGF manual 94.2 "Syntax for Mathematical Expressions: Operators": \pgfmathadd for +, and the like; its count of arguments is that of the function), its
 * precedence, and whether it groups from the right. The precedences are those of pgfmath (pgfmathparser.code.tex
 * 897-919), except where its grouping is unnatural (the owner's decision, section 38 issue-operator-grouping): the
 * postfix ! binds more strongly than ^ and the prefix -, and more weakly than the prefix ! (2^2! is 2^(2!), -3! is
 * -(3!), !3! is (!3)!); the prefix - is stronger than * (2^-1*3 is (2^-1)*3) and weaker than ^ (-2^2 is -4); ^ groups
 * from the right (2^3^2 is 2^9). The postfix r has the precedence of pgfmath, weaker than * and / (pi/3 r is (pi/3)r).
 */
// (an operator written before or after its operand has its symbol, prefix or postfix; the others are written between
// their operands as their names)
// The units of a time (<time-value>, section 36) are postfix operators of the precedence of r that scale their operand
// to seconds (\pgfparsetime, pgfmoduleanimations.code.tex 186-200: s, ms, min and h), not functions of Λ.functions.
const operators: Record<
	string,
	{f: string; p: number; right?: boolean; prefix?: string; postfix?: string; seconds?: number}
> = {
	"s": {f: "s", p: 600, postfix: "s", seconds: 1},
	"ms": {f: "ms", p: 600, postfix: "ms", seconds: 0.001},
	"min": {f: "min", p: 600, postfix: "min", seconds: 60},
	"h": {f: "h", p: 600, postfix: "h", seconds: 3600},
	"not": {f: "not", p: 975, prefix: "!"},
	"fact": {f: "factorial", p: 950, postfix: "!"},
	"^": {f: "pow", p: 900, right: true},
	"neg": {f: "neg", p: 800, prefix: "-"},
	"*": {f: "multiply", p: 700},
	"/": {f: "divide", p: 700},
	"r": {f: "deg", p: 600, postfix: "r"},
	"+": {f: "add", p: 500},
	"-": {f: "subtract", p: 500},
	"<": {f: "less", p: 250},
	">": {f: "greater", p: 250},
	"==": {f: "equal", p: 250},
	">=": {f: "notless", p: 250},
	"<=": {f: "notgreater", p: 250},
	"!=": {f: "notequal", p: 250},
	"&&": {f: "and", p: 200},
	"||": {f: "or", p: 200}
};

/** n! of the integer part of x (towards 0: TikZ reads x into a count register, pgfmathfunctions.basic.code.tex 785-797). */
function factorial(x: number): number {
	var n = Math.trunc(x);
	// (from 171 on, the factorial is not a finite number of JavaScript: it is Infinity without the loop, which would
	// not end for a large n)
	if (n > 170) {
		return Infinity;
	}
	var r = 1;
	for (var i = 2; i <= n; i++) {
		r *= i;
	}
	return r;
}

/**
 * The operator applied to the values on the top of vals (as many as the function that it is takes): the value of the
 * function (its row of Λ.functions, as Primary looks it up) replaces them on vals; returns the values it took (its
 * operands).
 */
function applyOperator(op: string, vals: PgfValue[], context: DrawingContext): PgfValue[] {
	var o = operators[op];
	if (o === undefined) {
		throw illegalState("there is no operator " + op);
	}
	if (o.seconds !== undefined) {
		var t = vals.splice(vals.length - 1, 1);
		vals.push({kind: "number", v: toNumber(context, t[0]).v * o.seconds, u: false});
		return t;
	}
	var row = resolveFunction(context, o.f, "function").row;
	var rs = vals.splice(vals.length - row.arity[0], row.arity[0]);
	vals.push(requireValue(row.apply(rs, context), o.f));
	return rs;
}

/** The operator of the table written with the symbol s before (prefix) or after (postfix) its operand. */
function operatorWritten(side: "prefix" | "postfix", s: string): string {
	var op = Object.keys(operators).find(function (k) {
		return operators[k][side] === s;
	});
	if (op === undefined) {
		throw illegalState("there is no operator " + s);
	}
	return op;
}

/** The procedure of a function of the table: its value for the numbers xs (with their texts ts), in the context. */
type NumericFunction = (xs: number[], context: DrawingContext, ts: (ExpansionText | undefined)[]) => FunctionValue;

/**
 * The result of a call of a function (section 23, Call): its value, or none (⊥) for a function of \tikzmath whose
 * statements end without return, which a place that uses the value does not take (RequireValue).
 */
export type CallResult = PgfValue | undefined;

/**
 * A row of the table of the functions Λ.functions (section 19): the counts of its arguments, and its procedure, which
 * gives the result of the function for the values of its arguments (with their units and texts). The functions of the
 * table always give a value (R is PgfValue); a declared function may give none.
 */
export type FunctionRow<R extends CallResult = PgfValue> = {
	arity: MathArity;
	apply: (rs: PgfValue[], context: DrawingContext) => R;
};

/**
 * The body of a declared function (section 23, DeclareFunction): runBody gives its result where it is called, in the
 * group of the call (CallDeclared): the expression of declare function, or the statements of a function of \tikzmath.
 */
export interface DeclaredBody {
	runBody(context: DrawingContext): CallResult;
}

/**
 * RequireValue(o, f): the value of the result o of a call of the function f, where the value is used: a function of
 * \tikzmath that returned none is the error MissingReturn.
 */
/** @spec RequireValue */
export function requireValue(o: CallResult, f: string): PgfValue {
	/** @branch RequireValue[run] */
	if (o === undefined) {
		/** @branch RequireValue[if o = ⊥] */
		throw missingReturn(f);
	}
	return o;
}

/**
 * The row of a function of the table of section 23 that reads its arguments as numbers (ToNumber): its value is that of
 * its procedure, with a unit when an argument has one, and the text that the table gives it.
 */
function tableRow(f: NumericFunction, arity: MathArity): FunctionRow {
	return {
		arity: arity,
		apply: (ws, context) => applyNumbers(f, ws, context)
	};
}

/** The value of the procedure f of a function of the table on the values ws, read as numbers (tableRow). */
function applyNumbers(f: NumericFunction, ws: PgfValue[], context: DrawingContext): NumberValue {
	var rs = ws.map((w) => toNumber(context, w));
	var w = f(
		rs.map((r) => r.v),
		context,
		rs.map((r) => r.t)
	);
	return {kind: "number", v: w.v, u: rs.some((r) => r.u), t: w.t};
}

/** The fields of Λ of the expressions (section 19). */
interface ExpressionEnvFields {
	// Λ.functions: the table of the functions, by their names (a declared function of \tikzmath may return no value)
	functions: ReadonlyMap<string, FunctionRow<CallResult>>;
	// Λ.trigFormat: the unit of the angles that the user writes, deg or rad (/pgf/trig format,
	// pgfmathfunctions.trigonometric.code.tex 21-27)
	trigFormat: "deg" | "rad";
	// Λ.baseNumberLength: the least count of the digits of hex, Hex, oct, bin and the commands of the bases, filled
	// with 0 (\pgfmathsetbasenumberlength, pgfmathfunctions.base.code.tex 302-303)
	baseNumberLength: number;
}

declare module "../Env.js" {
	interface Env extends ExpressionEnvFields {}
}

Env.initializers.push(function (env) {
	env.functions = initialFunctionTable;
	env.trigFormat = "deg";
	env.baseNumberLength = 1;
});

/**
 * The table of the functions of the place, Λ.functions, as a table of names of the kind that its missing name is: a
 * function in an expression, a function or keyword where a statement of \tikzmath starts with the name.
 */
function functionTable(
	context: DrawingContext,
	kind: "function" | "function or keyword"
): NameTable<FunctionRow<CallResult>> {
	return new NameTable(kind, context.env.functions);
}

/** A function that a call names, looked up once: its name and its row of Λ.functions (ResolveFunction). */
export type ResolvedFunction = {readonly name: string; readonly row: FunctionRow<CallResult>};

/**
 * ResolveFunction(f, kind): the function of the name f in Λ.functions, its name and its row; a name that the table
 * does not have is UnknownName of the kind (function in an expression, function or keyword in a call statement of
 * \tikzmath). Every call looks the function up here, once, and gives the row to Call.
 */
/** @spec ResolveFunction */
export function resolveFunction(
	context: DrawingContext,
	f: string,
	kind: "function" | "function or keyword"
): ResolvedFunction {
	/** @branch ResolveFunction[run] */
	return {name: f, row: functionTable(context, kind).get(f)};
}

/**
 * The call of the function without arguments of the name n in Λ.functions, its number as an angle in degrees (Angle,
 * as the user wrote it) when it is called, or undefined when Λ.functions has no function without arguments of that
 * name: a name of an anchor place that the shape does not have is the angle of such a function (ShapeAnchor and
 * LabelAngle of sections 28 and 29), called only then.
 */
export function functionWithoutArguments(context: DrawingContext, n: string): (() => number) | undefined {
	var row = functionTable(context, "function").find(n);
	if (row === undefined || row.arity[0] !== 0) {
		return undefined;
	}
	return function () {
		const F = resolveFunction(context, n, "function");
		return angle(context, toNumber(context, requireValue(callFunction(context, F, [], n), n)).v);
	};
}

/**
 * DeclareFunction(d): Λ.functions with the function of the declaration d (section 23), its name, the names of its
 * arguments and its body (that of declare function, or the statements of a function of \tikzmath), local to the group
 * as TikZ defines it with \def (pgfmathfunctions.code.tex 35-56).
 */
/** @spec DeclareFunction */
export function declareFunction(
	context: DrawingContext,
	d: {readonly name: string; readonly params: List<string>} & DeclaredBody
): void {
	/** @branch DeclareFunction[run] */
	if (functionTable(context, "function").find(d.name) !== undefined) {
		/** @branch DeclareFunction[if d.name ∈ Λ.functions] */
		// (a function of the table, or one declared in an outer group, cannot be declared again:
		// \pgfmathdeclarefunction@check, pgfmathfunctions.code.tex 17-23)
		throw nameTaken("function", d.name);
	}
	var ps = d.params.toArray();
	var functions = new Map(context.env.functions);
	functions.set(d.name, {
		arity: [ps.length, ps.length],
		apply: function (rs, c) {
			return callDeclared(c, ps, d, rs);
		}
	});
	context.env.functions = functions;
}

/**
 * CallDeclared(ps, d, rs): the result of the declared function d, for the values rs of its arguments (section 23): in a
 * group, each name of ps gets the text of its value, as TikZ puts \pgfmathresult of the argument for #n in the body
 * (pgfmathfunctions.code.tex 62-104), and the body runs (runBody), read where it is called: its macros have their values
 * at the call, and its functions are those of Λ.functions there. The call, with the values of its arguments, is a level
 * of the evaluation (Nested), the only one of the call. A function of declare function that calls itself in its body
 * stops by the depth, as ?: evaluates both of its branches, so that it never ends in TikZ either (TeX capacity
 * exceeded); a function of \tikzmath runs the branch that if chooses only.
 */
/** @spec CallDeclared */
function callDeclared(context: DrawingContext, ps: string[], d: DeclaredBody, rs: PgfValue[]): CallResult {
	/** @branch CallDeclared[run] */
	return context.evaluation.nested(function () {
		return context.group(function () {
			ps.forEach(function (p, i) {
				setFunctionArgument(context, p, rs[i]);
			});
			return d.runBody(context);
		});
	});
}

augment(AST.FunctionDef, {
	// (the body of declare function: its expression, read where the function is called when it has macros, ReadAt)
	/** @spec RunBody⟦AST.FunctionDef(n, ps, b)⟧ */
	runBody: function (context) {
		/** @branch RunBody⟦AST.FunctionDef(n, ps, b)⟧[run] */
		return withReadValue(context, this.body, (e) => e.pgfValue(context));
	}
});

// the definitions of declare function, in their order (Key /pgf/declare function of section 23)
Keys.define("/pgf/declare function", function (c, v) {
	withReadValue(c, v, (x) =>
		x.items.foreach(function (d) {
			declareFunction(c, d);
		})
	);
});

// (the unit of the angles that the user writes, local to the group: \pgfmath@trig@format@choice is set by \def,
// pgfmathfunctions.trigonometric.code.tex 21-27)
Keys.define("/pgf/trig format", function (c, v) {
	c.env.trigFormat = Read.word(c, v);
});
// (whether pgfmath reads the body of a declared function without its spaces: the expressions of TikZJax skip the
// spaces anyway, so the key is read and does nothing; pgfmathfunctions.code.tex 119-137)
Keys.define("/pgf/declare function/ignore spaces", function (c, v) {
	Read.bool(c, v);
});

/** The text of an operator of the table with the texts of its values: 1/0, -1, 57!, 2r. */
function operationText(op: string, args: string[]): string {
	var o = operators[op];
	return o.prefix !== undefined ? o.prefix + args[0] : o.postfix !== undefined ? args[0] + o.postfix : args.join(op);
}

/**
 * Finite(v): every value in an expression (of a primary, or of an operator) is a finite number, as TikZ stops with an
 * error (1/0 divides by zero, 10^400 is too large for TeX, 1/0 > 0 too). The error names the operation by its values,
 * what: 1/0, 57!; or the primary, exp(…), 1e400.
 */
export function finite(v: number, what: () => string): void {
	if (!isFinite(v)) {
		throw error("the value of " + what() + " is not a finite number");
	}
}

/** EvalTerms(e): the value of the part of an expression (AST.Terms). */
/** @spec EvalTerms */
function evalTerms(context: DrawingContext, e: AST.Terms): PgfValue {
	/** @branch EvalTerms[run] */
	var ops: string[] = [];
	var vals: PgfValue[] = [];
	// Reduce(o): the operators on the stack that bind at least as strongly as o are applied (more strongly, for an
	// operator that groups from the right)
	/** @spec Reduce */
	var reduce = function (o: string | undefined): void {
		/** @branch Reduce[run] */
		var p = o === undefined ? 0 : operators[o].p;
		var right = o !== undefined && operators[o].right === true;
		while (ops.length > 0 && (right ? p < operators[ops[ops.length - 1]].p : p <= operators[ops[ops.length - 1]].p)) {
			var op = ops.pop() as string;
			var args = applyOperator(op, vals, context);
			// (an operator is a function of numbers, whose value is a number)
			finite(toNumber(context, vals[vals.length - 1]).v, function () {
				return operationText(
					op,
					args.map(function (a) {
						return TikzUtil.num(toNumber(context, a).v);
					})
				);
			});
		}
		if (o !== undefined) {
			/** @branch Reduce[if o が終わりでなければ ops に o を積む end] */
			ops.push(o);
		}
	};
	// (the prefix operators, the primary and the postfix operators of a term, from the left)
	var term = function (t: AST.Term): void {
		t.pre.foreach(function (o) {
			// (<x-prefix> reads + - ! only)
			if (o !== "+") {
				/** @branch EvalTerms[if o ≠ '+'] */
				ops.push(operatorWritten("prefix", o));
			}
		});
		vals.push(primary(context, t.p));
		t.post.foreach(function (o) {
			reduce(operatorWritten("postfix", o));
		});
	};
	term(e.first);
	e.rest.foreach(function (ot) {
		reduce(ot.op);
		term(ot.t);
	});
	reduce(undefined);
	// (the function of an operator gives the unit of any of its arguments: the last value has a unit when a term has
	// one, as the unit of TikZ is a global flag)
	return vals[vals.length - 1];
}

augment(AST.Expr, {
	// (a number or a length is along the axis; z= of a number is along the diagonal)
	unitVector: function (context, axis) {
		var d = this.value(context).v;
		return axis === "X" ? {x: d, y: 0} : axis === "Y" ? {x: 0, y: d} : {x: d, y: d};
	},
	// (an expression is the step of either axis, \tikz@step@single)
	gridStep: function (context) {
		return this.value(context);
	},
	/** @spec Eval */
	pgfValue: function (context) {
		/** @branch Eval[run] */
		var c = evalTerms(context, this.c);
		if (!this.ab.isSome()) {
			/** @branch Eval[if e.ab = ⊥] */
			return c;
		}
		// (x ? y : z is the function ifthenelse (PGF manual 94.2 "Syntax for Mathematical Expressions: Operators"): the
		// two branches are both evaluated, and the value is the one chosen, as it is)
		var y = this.ab.get.a.pgfValue(context);
		var z = this.ab.get.b.pgfValue(context);
		return requireValue(resolveFunction(context, "ifthenelse", "function").row.apply([c, y, z], context), "ifthenelse");
	},
	value: function (context) {
		return toNumber(context, this.pgfValue(context));
	}
});

/**
 * ToNumber(r): the number of the value r of pgfmath (section 23), the one way to take a number from it: a number is
 * itself; a text is read by the numbers of the input with a sign (<x-text-number>: "3" is 3, "2pt" is 2pt, which
 * pgfmath reads as it reads a number, pgfmathparser.code.tex 426-527), else it is not right; an array is no number.
 */
/** @spec ToNumber */
export function toNumber(context: DrawingContext, r: PgfValue): NumberValue {
	/** @branch ToNumber[run] */
	switch (r.kind) {
		case "number":
			/** @branch ToNumber[case r: 数] */
			return r;
		case "text":
			/** @branch ToNumber[case r: 文字] */
			var n = Code.tryRead(TikzParser.xTextNumber, lexTeX(r.t).span());
			if (n === undefined) {
				/** @branch ToNumber[if r.t が数の書き方でない] */
				throw notRight(undefined, r.t);
			}
			// (the number with its sign, a term of numbers only, whose value is a number)
			return toNumber(context, n.pgfValue(context));
		case "array":
			/** @branch ToNumber[case r: 配列] */
			throw notRight(undefined, pgfmathText(r, ""));
	}
}

/**
 * MathSetValue(r, c): the value r of pgfmath as the command c that sets a macro gives it (pgfmathcalc.code.tex 197-235):
 * a length with pt (\pgfmathsetlengthmacro), the integer towards 0 (\pgfmathtruncatemacro), or the number without its
 * unit (\pgfmathparse, \pgfmathsetmacro). The one place of these values, which MathSet and an assignment of \tikzmath
 * (MathAssign) set.
 */
/** @spec MathSetValue */
export function mathSetValue(
	context: DrawingContext,
	r: PgfValue,
	c: AST.MathSet["command"]
): Exclude<MacroValue, {kind: "printed" | "text" | "objectIri"}> {
	/** @branch MathSetValue[run] */
	switch (c) {
		case "pgfmathsetlengthmacro":
			/** @branch MathSetValue[case c: "pgfmathsetlengthmacro"] */
			return {kind: "length", v: toNumber(context, r).v};
		case "pgfmathtruncatemacro":
			/** @branch MathSetValue[case c: "pgfmathtruncatemacro"] */
			return {kind: "number", v: Math.trunc(toNumber(context, r).v)};
		default:
			/** @branch MathSetValue[case c: ほか] */
			return {kind: "pgfmath", r: r};
	}
}

/**
 * TeXCount(r): the integer that TikZ reads the value r as where it puts it into a count register of TeX (the arguments
 * of hex, the indices, the bounds of random, the numbers of the commands of the bases): ToNumber of it, towards 0; a
 * value beyond the counts of TeX is an error, as TikZ stops (Number too big).
 */
/** @spec TeXCount */
export function texCount(context: DrawingContext, r: PgfValue): number {
	/** @branch TeXCount[run] */
	var n = Math.trunc(toNumber(context, r).v) + 0;
	if (Math.abs(n) > 2147483647) {
		/** @branch TeXCount[if |n| > 2^31 − 1] */
		throw error("the value " + TikzUtil.num(n) + " is not a count of TeX");
	}
	return n;
}

/** ItemsOf(w): the items of an array, or the one value w that is no array (section 23: an index, array and dim). */
/** @spec ItemsOf */
function itemsOf(w: PgfValue): readonly PgfValue[] {
	return w.kind === "array" ? w.items : [w];
}

export const degree = Math.PI / 180;

/** The value of a function: a number, with the text that pgfmath gives it in \pgfmathresult (NumberValue), if any. */
type FunctionValue = {v: number; t?: ExpansionText};
const num = function (v: number): FunctionValue {
	return {v: v};
};
// (a value that pgfmath defines as a text: \def\pgfmathresult{…} of the declaration of the function)
const text = function <S extends string>(t: Constant<S>): FunctionValue {
	return {v: Number(t), t: UserText.constant(t)};
};
// (an integer value, whose text has no decimal point: \pgfmathresult of div, int, gcd and the tests is 3, not 3.0:
// ValueText of a number, Num)
const integer = function (n: number): FunctionValue {
	return isFinite(n) ? {v: n, t: valueText(n, "number")} : num(n);
};

/** The sine of x degrees, 0 at the multiples of 180 degrees. */
function sinDegrees(x: number): number {
	return x % 180 === 0 ? 0 : Math.sin(x * degree);
}

/** The cosine of x degrees, 0 at the odd multiples of 90 degrees. */
function cosDegrees(x: number): number {
	return (x - 90) % 180 === 0 ? 0 : Math.cos(x * degree);
}

/** Whether the integer n is a prime. */
function isPrime(n: number): boolean {
	if (n < 2) {
		return false;
	}
	for (var d = 2; d * d <= n; d++) {
		if (n % d === 0) {
			return false;
		}
	}
	return true;
}

/**
 * The procedures of the functions of the table of the functions (TikzParser.mathFunctionArity: its names and the
 * counts of their arguments; inconsistentFunctions checks that the two agree).
 */
const functionRows: Record<string, NumericFunction> = {
	// (the functions without arguments: rand and rnd use the random numbers of the state of their place, that of
	// \pgfmathsetseed: Page.seedOf)
	rand: function (xs, context) {
		return num(rand(context));
	},
	rnd: function (xs, context) {
		return num(rnd(context));
	},
	pi: function () {
		return text("3.141592654");
	}, // pgfmathfunctions.trigonometric.code.tex 19
	e: function () {
		return text("2.718281828");
	}, // pgfmathfunctions.basic.code.tex 329
	true: function () {
		return text("1");
	}, // pgfmathfunctions.comparison.code.tex 175-180
	false: function () {
		return text("0");
	},
	// (the basic functions, PGF manual 94.3.1 "Basic arithmetic functions", 94.3.2 "Rounding functions" and 94.3.3
	// "Integer arithmetic functions"; the values and the texts of TikZ 3.1.12: test/tikz-math.mjs)
	add: function (xs) {
		return num(xs[0] + xs[1]);
	},
	subtract: function (xs) {
		return num(xs[0] - xs[1]);
	},
	neg: function (xs) {
		return num(-xs[0]);
	},
	multiply: function (xs) {
		return num(xs[0] * xs[1]);
	},
	divide: function (xs) {
		return num(xs[0] / xs[1]);
	},
	// (the integer part of the quotient, towards 0, an integer text: div(-7,2) is -3)
	div: function (xs) {
		return integer(Math.trunc(xs[0] / xs[1]));
	},
	factorial: function (xs) {
		return num(factorial(xs[0]));
	},
	reciprocal: function (xs) {
		return num(1 / xs[0]);
	},
	// (1, 0 or -1, an integer text: pgfmathfunctions.basic.code.tex 312-326)
	sign: function (xs) {
		return integer(Math.sign(xs[0]) + 0);
	},
	pow: function (xs) {
		return num(Math.pow(xs[0], xs[1]));
	},
	exp: function (xs) {
		return num(Math.exp(xs[0]));
	},
	ln: function (xs) {
		return num(Math.log(xs[0]));
	},
	log10: function (xs) {
		return num(Math.log10(xs[0]));
	},
	log2: function (xs) {
		return num(Math.log2(xs[0]));
	},
	// (the remainder with the sign of x: mod(-7,3) is -1)
	mod: function (xs) {
		return num(xs[0] % xs[1]);
	},
	// (the remainder that is never negative (PGF manual 94.3.1 "Basic arithmetic functions"), modulo |y|: Mod(-7,3) is 2, Mod(7,-3) is 1; TikZ adds y
	// to a negative remainder, which gives -4 for Mod(-7,-3): section 38, issue-mod-negative)
	Mod: function (xs) {
		var m = Math.abs(xs[1]);
		return num(((xs[0] % m) + m) % m);
	},
	// (to the nearest integer, a half away from 0: round(-2.5) is -3)
	round: function (xs) {
		return num(Math.sign(xs[0]) * Math.round(Math.abs(xs[0])));
	},
	floor: function (xs) {
		return num(Math.floor(xs[0]));
	},
	ceil: function (xs) {
		return num(Math.ceil(xs[0]));
	},
	// (the integer part, towards 0, an integer text)
	int: function (xs) {
		return integer(Math.trunc(xs[0]));
	},
	// (the fractional part of |x|: frac(-1.75) is 0.75)
	frac: function (xs) {
		return num(Math.abs(xs[0]) - Math.trunc(Math.abs(xs[0])));
	},
	real: function (xs) {
		return num(xs[0]);
	},
	// (the common divisor of |x| and |y| as lengths in sp, then its integer part: gcd(3.5,7) is 3, gcd(2.5,1) is 0,
	// pgfmathfunctions.integerarithmetics.code.tex 9-45; no unit: section 38, issue-inner-parse-unit)
	gcd: function (xs) {
		var common = TikzUtil.gcd(Math.abs(Math.round(xs[0] * 65536)), Math.abs(Math.round(xs[1] * 65536)));
		return integer(Math.trunc(common / 65536));
	},
	// (the tests of the integer part of |x|: pgfmathfunctions.integerarithmetics.code.tex 47-120)
	isodd: function (xs) {
		return integer(Math.abs(Math.trunc(xs[0])) % 2 === 1 ? 1 : 0);
	},
	iseven: function (xs) {
		return integer(Math.abs(Math.trunc(xs[0])) % 2 === 0 ? 1 : 0);
	},
	isprime: function (xs) {
		return integer(isPrime(Math.abs(Math.trunc(xs[0]))) ? 1 : 0);
	},
	// (the comparisons and the logic, PGF manual 94.3.5 "Comparison and logical functions": 1 or 0, their integer texts, pgfmathfunctions.comparison.code.tex)
	equal: function (xs) {
		return integer(xs[0] === xs[1] ? 1 : 0);
	},
	greater: function (xs) {
		return integer(xs[0] > xs[1] ? 1 : 0);
	},
	less: function (xs) {
		return integer(xs[0] < xs[1] ? 1 : 0);
	},
	notequal: function (xs) {
		return integer(xs[0] !== xs[1] ? 1 : 0);
	},
	notless: function (xs) {
		return integer(xs[0] >= xs[1] ? 1 : 0);
	},
	notgreater: function (xs) {
		return integer(xs[0] <= xs[1] ? 1 : 0);
	},
	and: function (xs) {
		return integer(xs[0] !== 0 && xs[1] !== 0 ? 1 : 0);
	},
	or: function (xs) {
		return integer(xs[0] !== 0 || xs[1] !== 0 ? 1 : 0);
	},
	not: function (xs) {
		return integer(xs[0] === 0 ? 1 : 0);
	},
	// (|x - y| < 0.0001, whose texts are 1.0 and 0.0: pgfmathfunctions.comparison.code.tex 54-73)
	approxequalto: function (xs) {
		return text(Math.abs(xs[0] - xs[1]) < 0.0001 ? "1.0" : "0.0");
	},
	sin: function (xs) {
		return num(sinDegrees(xs[0]));
	},
	cos: function (xs) {
		return num(cosDegrees(xs[0]));
	},
	// (tan, sec, cosec and cot divide by the sine or the cosine, which is 0 at the multiples of 90 degrees: TikZ stops
	// there, pgfmathfunctions.trigonometric.code.tex 192-247, and so does Finite)
	tan: function (xs) {
		return num(sinDegrees(xs[0]) / cosDegrees(xs[0]));
	},
	sec: function (xs) {
		return num(1 / cosDegrees(xs[0]));
	},
	cosec: function (xs) {
		return num(1 / sinDegrees(xs[0]));
	},
	cot: function (xs) {
		return num(cosDegrees(xs[0]) / sinDegrees(xs[0]));
	},
	asin: function (xs) {
		return num(Math.asin(xs[0]) / degree);
	},
	acos: function (xs) {
		return num(Math.acos(xs[0]) / degree);
	},
	atan: function (xs) {
		return num(Math.atan(xs[0]) / degree);
	},
	// (the hyperbolic functions, PGF manual 94.3.8 "Miscellaneous functions")
	cosh: function (xs) {
		return num(Math.cosh(xs[0]));
	},
	sinh: function (xs) {
		return num(Math.sinh(xs[0]));
	},
	tanh: function (xs) {
		return num(Math.tanh(xs[0]));
	},
	// (the atan2 of numbers without a unit, section 38 issue-number-precision, with 90 for (0, 0) as pgfmath)
	atan2: function (xs) {
		return num(xs[0] === 0 && xs[1] === 0 ? 90 : TikzUtil.numberAtan2(xs[0], xs[1]));
	},
	veclen: function (xs) {
		return num(Math.sqrt(xs[0] * xs[0] + xs[1] * xs[1]));
	},
	sqrt: function (xs) {
		return num(Math.sqrt(xs[0]));
	},
	abs: function (xs) {
		return num(Math.abs(xs[0]));
	},
	min: function (xs) {
		return num(Math.min.apply(null, xs));
	},
	max: function (xs) {
		return num(Math.max.apply(null, xs));
	},
	deg: function (xs) {
		return num((xs[0] * 180) / Math.PI);
	},
	rad: function (xs) {
		return num((xs[0] * Math.PI) / 180);
	}
};

/**
 * The procedures of the functions of the table that take the values of their arguments as they are (a text, an array:
 * PgfValue) or give a value that is no number.
 */
const formRows: Record<string, (ws: PgfValue[], context: DrawingContext) => PgfValue> = {
	// (x ? y : z as a function: both branches are evaluated, as the arguments; the value is the argument chosen as it
	// is, with its text, and a number has a unit when any of the three has one: pgfmathfunctions.comparison.code.tex
	// 77-87)
	ifthenelse: function (ws, context) {
		var w = ws[toNumber(context, ws[0]).v !== 0 ? 1 : 2];
		switch (w.kind) {
			case "number":
				return {
					kind: "number",
					v: w.v,
					u: ws.some((x) => x.kind === "number" && x.u),
					t: w.t
				};
			case "text":
			case "array":
				return w;
		}
	},
	// (the number of the value and its text, without the unit: pgfmathfunctions.misc.code.tex 412-415)
	scalar: function (ws, context) {
		var r = toNumber(context, ws[0]);
		return {kind: "number", v: r.v, u: false, t: r.t};
	},
	// (the integer as a text in the base, filled with 0 to Λ.baseNumberLength: pgfmathfunctions.base.code.tex 16-48,
	// 279-290)
	hex: function (ws, context) {
		return {kind: "text", t: baseDigits(context, texCount(context, ws[0]), 16, false)};
	},
	Hex: function (ws, context) {
		return {kind: "text", t: baseDigits(context, texCount(context, ws[0]), 16, true)};
	},
	oct: function (ws, context) {
		return {kind: "text", t: baseDigits(context, texCount(context, ws[0]), 8, false)};
	},
	bin: function (ws, context) {
		return {kind: "text", t: baseDigits(context, texCount(context, ws[0]), 2, false)};
	},
	// (the item of the index, as an index of the array: pgfmathfunctions.misc.code.tex 302-329)
	array: function (ws, context) {
		return itemAt(context, ws[0], ws[1]);
	},
	// (the count of the items: pgfmathfunctions.misc.code.tex 334-351)
	dim: function (ws) {
		return integerValue(itemsOf(ws[0]).length);
	},
	// (the extents of the box of the text of the value in the font of the place, in pt without a unit:
	// pgfmathfunctions.misc.code.tex 267-299; the box is that of MathJax, as the text of a node, section 39,
	// policy-node-text)
	width: function (ws, context) {
		return {kind: "number", v: textExtent(context, pgfmathText(ws[0], "")).w, u: false};
	},
	height: function (ws, context) {
		return {kind: "number", v: textExtent(context, pgfmathText(ws[0], "")).h, u: false};
	},
	depth: function (ws, context) {
		return {kind: "number", v: textExtent(context, pgfmathText(ws[0], "")).d, u: false};
	},
	// (rnd without arguments, a random integer from 1 to m, or from a to b, the bounds in either order:
	// pgfmathfunctions.random.code.tex 147-206)
	/** @spec random */
	random: function (ws, context) {
		/** @branch random[run] */
		if (ws.length === 0) {
			return {kind: "number", v: (nextInteger(context) % 100001) / 100000, u: false};
		}
		var a = ws.length === 1 ? 1 : texCount(context, ws[0]),
			b = texCount(context, ws[ws.length - 1]);
		return integerValue(randomInteger(context, a, b));
	}
};

/** The box of a text typeset in the state of the place (Nodes gives it: defineTextExtent). */
var textExtentOf: ((context: DrawingContext, t: ExpansionText) => BoxSize) | undefined = undefined;

/** Nodes gives the box of a text typeset in the state of the place, as a text along a path is (Typeset of section 19). */
export function defineTextExtent(f: (context: DrawingContext, t: ExpansionText) => BoxSize): void {
	textExtentOf = f;
}

function textExtent(context: DrawingContext, t: ExpansionText): BoxSize {
	if (textExtentOf === undefined) {
		throw illegalState("the box of a text is measured before Nodes gives its procedure");
	}
	return textExtentOf(context, t);
}

/** The value of the integer n, whose text has no decimal point (as integer). */
function integerValue(n: number): NumberValue {
	return {kind: "number", v: n, u: false, t: valueText(n, "number")};
}

/**
 * ItemAt(w, i): the item of the index i of the array of w (ItemsOf), counted from 0; an index out of its bounds is an
 * error, as TikZ stops (Array index out of bounds: pgfmathfunctions.misc.code.tex 313).
 */
/** @spec ItemAt */
function itemAt(context: DrawingContext, w: PgfValue, i: PgfValue): PgfValue {
	/** @branch ItemAt[run] */
	var items = itemsOf(w);
	var k = texCount(context, i);
	if (k < 0 || k >= items.length) {
		/** @branch ItemAt[if k < 0 または k ≥ |ItemsOf(w)|] */
		throw error("the index " + k + " is out of the bounds of the array of " + items.length + " items");
	}
	return items[k];
}

/**
 * The digits of the integer n in the base b (lower case, or upper case), filled with 0 to the length Λ.baseNumberLength
 * (pgfmathfunctions.base.code.tex 279-290).
 */
export function baseDigits(context: DrawingContext, n: number, b: number, upper: boolean): MadeText {
	return writeMade({kind: "digits", n: n, base: b, upper: upper, length: context.env.baseNumberLength});
}

/**
 * RandomInteger(a, b): a random integer from the lesser of a and b to the greater (pgfmathfunctions.random.code.tex
 * 181-206).
 */
/** @spec RandomInteger */
export function randomInteger(context: DrawingContext, a: number, b: number): number {
	var lo = Math.min(a, b),
		hi = Math.max(a, b);
	return lo + (nextInteger(context) % (hi - lo + 1));
}

/**
 * The functions of the table that read an angle as their argument (in Λ.trigFormat: Angle) or give one (in the unit of
 * Λ.trigFormat), the columns of the table of section 23 (pgfmathfunctions.trigonometric.code.tex 88-412).
 */
const angleUse: Readonly<Record<string, "argument" | "value">> = {
	sin: "argument",
	cos: "argument",
	tan: "argument",
	sec: "argument",
	cosec: "argument",
	cot: "argument",
	asin: "value",
	acos: "value",
	atan: "value",
	atan2: "value"
};

/** The row of a function of the table, with its angle in the unit of Λ.trigFormat (angleUse). */
function angleRow(f: string, row: FunctionRow): FunctionRow {
	var use = angleUse[f];
	if (use === undefined) {
		return row;
	}
	return {
		arity: row.arity,
		apply: function (ws, context) {
			if (use === "argument") {
				var r = toNumber(context, ws[0]);
				return row.apply([{kind: "number", v: angle(context, r.v), u: r.u}], context);
			}
			var w = toNumber(context, row.apply(ws, context));
			return context.env.trigFormat === "rad" ? {kind: "number", v: w.v * degree, u: w.u} : w;
		}
	};
}

/**
 * The table of the functions of section 23, the first value of Λ.functions: each name of TikzParser.mathFunctionArity
 * (the names that the parser reads, with their counts of arguments) with its procedure (a name without one is left
 * out, which inconsistentFunctions tells).
 */
const initialFunctionTable: ReadonlyMap<string, FunctionRow> = new Map(
	Object.keys(mathFunctionArity)
		.filter(function (f) {
			return functionRows[f] !== undefined || formRows[f] !== undefined;
		})
		.map(function (f): [string, FunctionRow] {
			var arity = mathFunctionArity[f];
			var row: FunctionRow =
				formRows[f] !== undefined ? {arity: arity, apply: formRows[f]} : tableRow(functionRows[f], arity);
			return [f, angleRow(f, row)];
		})
);

/** The table of the functions of section 23 (the first value of Λ.functions), by their names. */
export function initialFunctions(): ReadonlyMap<string, FunctionRow> {
	return initialFunctionTable;
}

/**
 * Primary(p): the value of a primary of a term (<x-primary>): a parenthesized expression, a function, a number, a text
 * in quotes, an array, an item of an array, or TikZJax's angle; a number is finite, whose error names the primary
 * (Finite: (…), a function and (…), a number as written).
 */
/** @spec Primary */
function primary(context: DrawingContext, p: AST.PrimaryType): PgfValue {
	/** @branch Primary[run] */
	var checked = function (r: PgfValue, name: () => string): PgfValue {
		if (r.kind === "number") {
			finite(r.v, name);
		}
		return r;
	};
	switch (p.kind) {
		case "paren":
			/** @branch Primary[case p: AST.Paren(e)] */
			return checked(p.e.pgfValue(context), function () {
				return "(…)";
			});
		case "call":
			/** @branch Primary[case p: f '(' args ')'] */
			// (the arguments are evaluated before the name is looked up, so an error of an argument comes first)
			var rs = evalArgs(context, p.args);
			var F = resolveFunction(context, p.f, "function");
			return requireValue(evalCall(context, F, rs), F.name);
		case "number":
			/** @branch Primary[case p: n] */
			var x = p;
			// (a hexadecimal or binary integer is its value, whose text is decimal, the text of \pgfmathresult:
			// pgfmathparser.code.tex 259-266, 612-652)
			var d: {v: number; t: ExpansionText} = x.radix.isSome()
				? /** @branch Primary[if n.radix ≠ None] */ radixInteger(x.digits, x.radix.get)
				: /** @branch Primary[else of if n.radix ≠ None] */ {v: parseFloat(x.digits), t: x.digits};
			var v = d.v;
			if (x.exp.isSome()) {
				v = v * Math.pow(10, parseInt(x.exp.get, 10));
			}
			// (a number without a unit and an exponent keeps its text in \pgfmathresult: pgfmathparser.code.tex 70-120)
			return checked(
				{
					kind: "number",
					v: x.u.isSome() ? v * unitValue(context, x.u.get) : v,
					u: x.u.isSome(),
					t:
						x.u.isEmpty && x.exp.isEmpty
							? /** @branch Primary[if 単位も指数もない] */ d.t
							: /** @branch Primary[else of if 単位も指数もない] */ undefined
				},
				function () {
					return (
						x.digits +
						x.exp
							.map(function (e) {
								return "e" + e;
							})
							.getOrElse("")
					);
				}
			);
		case "quote":
			/** @branch Primary[case p: AST.MathQuote(t)] */
			// (the text as written, or a written value expanded once where it is used: ReadAt)
			return withReadValue(context, p.t, (t): TextValue => ({kind: "text", t: t.text}));
		case "array":
			/** @branch Primary[case p: AST.MathArray(es)] */
			return {kind: "array", items: p.items.toArray().map((e) => e.pgfValue(context))};
		case "index":
			/** @branch Primary[case p: AST.Index(q, is)] */
			// (the indices from the left: \a[1][0] is the item 0 of the item 1)
			return p.is.foldLeft(primary(context, p.p), (w, i) => itemAt(context, w, i.pgfValue(context)));
		default:
			throw unknownKind(p);
	}
}

/** EvalArgs(es): the values of the arguments es of a call, evaluated from the left, each once, where the call is. */
/** @spec EvalArgs */
export function evalArgs(context: DrawingContext, es: List<AST.Expr>): PgfValue[] {
	/** @branch EvalArgs[run] */
	var rs: PgfValue[] = [];
	es.foreach(function (x) {
		rs.push(x.pgfValue(context));
	});
	return rs;
}

/**
 * EvalCall(F, rs): the result of the call of the function F on the values rs of its arguments (Call), named F or F(…)
 * in an error of a number that is not finite: the one procedure of a call of a primary (Primary) and of a call
 * statement of \tikzmath (MathStmt⟦AST.MathCall(f, args)⟧).
 */
/** @spec EvalCall */
export function evalCall(context: DrawingContext, F: ResolvedFunction, rs: PgfValue[]): CallResult {
	/** @branch EvalCall[run] */
	return callFunction(context, F, rs, rs.length === 0 ? F.name : F.name + "(…)");
}

/**
 * Call(F, rs, w): the result of the function F, looked up in Λ.functions (ResolveFunction), on the values rs, a
 * function of a call (EvalCall) and the command form of a function (Stmt⟦m:AST.MathCommand⟧); a number is finite,
 * whose error names w. TikZ stops at another count of a function with arguments; it reads the parentheses after a
 * function without arguments as the next operand (section 38, issue-function-without-arguments).
 */
/** @spec Call */
export function callFunction(context: DrawingContext, F: ResolvedFunction, rs: PgfValue[], w: string): CallResult {
	/** @branch Call[run] */
	var f = F.row;
	var [least, most] = f.arity;
	if (rs.length < least || rs.length > most) {
		/** @branch Call[if |rs| が F の引数の数の範囲にない] */
		throw error("the function " + F.name + " takes " + countsText(f.arity) + " arguments, not " + rs.length);
	}
	var r = f.apply(rs, context);
	if (r?.kind === "number") {
		finite(r.v, () => w);
	}
	return r;
}

/**
 * BaseText(c, ds, ns): the text of the command c of the bases of pgfmath, of the digits ds written and of the integers
 * ns (pgfmathfunctions.base.code.tex): the digits of the number in the base, filled with 0 to Λ.baseNumberLength
 * (279-290), or the digits of ds with commas between them (todigitlist, 311-326).
 */
/** @spec BaseText */
export function baseText(
	context: DrawingContext,
	c: AST.BaseCommandName,
	ds: readonly AST.Digit[],
	ns: readonly number[]
): MadeText {
	switch (c) {
		case "basetodec":
			return baseDigits(context, digitsValue(ds, ns[0]), 10, false);
		case "dectobase":
		case "dectoBase":
			return baseDigits(context, nonNegative(ns[0]), base(ns[1]), c === "dectoBase");
		case "basetobase":
		case "basetoBase":
			return baseDigits(context, digitsValue(ds, ns[0]), base(ns[1]), c === "basetoBase");
		case "todigitlist":
			return writeMade({kind: "digitList", digits: ds.map((d) => d.text)});
		default:
			throw unknownKind(c);
	}
}

/** A base of the commands of the bases, from 2 to 36, else not right (\pgfmath@checkbase, pgfmathfunctions.base.code.tex 246-253). */
function base(b: number): number {
	if (b < 2 || b > 36) {
		throw notRight(undefined, String(b));
	}
	return b;
}

/** A number of the commands of the bases, not negative, else not right (\pgfmath@checknumber, 255-259). */
function nonNegative(n: number): number {
	if (n < 0) {
		throw notRight(undefined, String(n));
	}
	return n;
}

/**
 * The integer of the digits ds in the base b: each digit has a value less than b, else the number is not right
 * (pgfmathfunctions.base.code.tex 68-118: Digit invalid for base).
 */
function digitsValue(ds: readonly AST.Digit[], b: number): number {
	const bb = base(b);
	return ds.reduce(function (n, d) {
		if (d.value === undefined || d.value >= bb) {
			throw notRight(undefined, ds.map((x) => x.text).join(""));
		}
		return n * bb + d.value;
	}, 0);
}

/** The counts of the arguments of a function, in the text of an error: 2, 0 to 2, one or more. */
function countsText(arity: MathArity): string {
	var [least, most] = arity;
	return least === most
		? String(least)
		: most === Infinity
			? (least === 1 ? "one" : String(least)) + " or more"
			: least + " to " + most;
}

/** The integer of the digits written after 0x (hex) or 0b (bin), and its decimal text (the text of \pgfmathresult). */
function radixInteger(digits: UserText, radix: "hex" | "bin"): {v: number; t: ExpansionText} {
	var n = parseInt(digits, radix === "hex" ? 16 : 2);
	return {v: n, t: valueText(n, "number")};
}

/**
 * UnitValue(u): the value of 1 of the unit, in pt (em and ex of the current font; the size in node font of a matrix
 * itself takes none, as it acts again for the cells: Env.fontArgument). The other units are those of the module-level
 * table TikzConstants.units, read where they are used (no copy of it: the tests that compare with LaTeX set the units of
 * TeX in it, and mu as pt as pgfmath reads it, useTeXUnits of test/tikz-harness.mjs).
 */
/** @spec UnitValue */
function unitValue(context: DrawingContext, u: string): number {
	/** @branch UnitValue[run] */
	if (u === "em" || u === "ex") {
		/** @branch UnitValue[if u が em か ex] */
		const argument = context.env.fontArgument;
		if (argument?.absolute) {
			/** @branch UnitValue[if 読んでいる \fontsize の引数が相対の単位を受け付けない] */
			throw notRight(argument.input.key, argument.input.span.text);
		}
		var m = context.env.fontMetrics();
		return u === "em" ? m.em : m.ex;
	}
	var v: number | undefined = TikzConstants.units[u];
	if (v === undefined) {
		// (<x-unit> reads the units of the table only)
		throw illegalState("the unit " + u + " of <x-unit> is not in the table of the units");
	}
	return v;
}

/**
 * Next(s): the next number of the random numbers after the state s of the place. It is the state of the whole page
 * (Π.seed: PGF sets it with \xdef, pgfmathfunctions.random.code.tex 87), and it ends the seeds of the groups (Π.drawn).
 */
function nextRandom(page: PageState, s: number): number {
	// (69621 s is less than 2^53, so the product is exact)
	var seed = (69621 * s) % 2147483647;
	page.seed = seed;
	page.drawn++;
	return seed;
}

/**
 * SetSeed(x): \pgfmathsetseed{x}, the seed of the random numbers here the whole part of x (1 for 0), for the group
 * (\pgfmath@setseed sets it with \def, local to the group: pgfmathfunctions.random.code.tex 50; it holds until the
 * group ends or a number is drawn, Page.seedOf).
 */
/** @spec SetSeed */
export function setSeed(context: DrawingContext, x: number): void {
	/** @branch SetSeed[run] */
	var v = Math.trunc(x);
	if (v === 0) {
		/** @branch SetSeed[if v = 0] */
		v = 1;
	}
	context.env.seedSet = {value: v, drawn: context.typesetter.page.drawn};
}

/**
 * Draw(seeded, unseeded): a random number here, seeded(n) of the next integer n of the random numbers of the seed of the
 * place (SeedOf), or unseeded(), of Math.random, without a seed (rand, rnd and NextInteger).
 */
/** @spec Draw */
function drawRandom(context: DrawingContext, seeded: (n: number) => number, unseeded: () => number): number {
	var page = context.typesetter.page,
		s = Page.seedOf(page, context.env);
	if (s === undefined) {
		return unseeded();
	}
	return seeded(nextRandom(page, s));
}

/** rand() of the specification: the next random number of [−1, 1] here. */
function rand(context: DrawingContext): number {
	return drawRandom(
		context,
		(n) => ((n % 200001) - 100000) / 100000,
		() => 2 * Math.random() - 1
	);
}

/** rnd() of the specification: the next random number of [0, 1] here. */
export function rnd(context: DrawingContext): number {
	return drawRandom(context, (n) => (n % 100001) / 100000, Math.random);
}

/**
 * NextInteger(): the next integer of the random numbers here (\pgfmathgeneratepseudorandomnumber,
 * pgfmathfunctions.random.code.tex 68-90), an integer from 1 to 2³¹ − 2 of Math.random without a seed.
 */
/** @spec NextInteger */
export function nextInteger(context: DrawingContext): number {
	/** @branch NextInteger[run] */
	return drawRandom(
		context,
		(n) => n,
		() => 1 + Math.floor(Math.random() * 2147483646)
	);
}

/**
 * The names of the table of the functions that have no procedure, and those of the procedures that are not in the
 * table (both are bugs).
 */
export function inconsistentFunctions(): string[] {
	var table = Object.keys(mathFunctionArity),
		procedures = Object.keys(functionRows).concat(Object.keys(formRows));
	return table
		.filter(function (f) {
			return procedures.indexOf(f) < 0;
		})
		.map(function (f) {
			return f + " (no procedure)";
		})
		.concat(
			procedures
				.filter(function (f) {
					return table.indexOf(f) < 0;
				})
				.map(function (f) {
					return f + " (not in the table)";
				})
		);
}

/** TexNumber(x): the whole number of the digits x of TeX (<tex-int>: the year, the month and the day of a date). */
/** @spec TexNumber */
export function texNumber(x: string): number {
	/** @branch TexNumber[run] */
	return parseInt(x, 10);
}

// ======== the colors (section 26)

/** Atom(a): the color of the name a (a color with a macro is a written value of its place). */
/** @spec Atom */
function colorAtom(context: DrawingContext, a: AST.ColorAtomType): Color {
	/** @branch Atom[run] */
	return ColorNames.named(context, a);
}

/** Percent(p): the number of the percent as written. */
function percent(context: DrawingContext, p: AST.PercentType): number {
	return parseFloat(p);
}

// (Color⟦x⟧ is a method of each kind of x, so that the layers outside the evaluation use it)
augment(AST.DefaultColor, {
	/**
	 * Color⟦x:AST.DefaultColor⟧: none, the default color of a key, which the place that uses it makes the default
	 * (section 26).
	 */
	/** @spec Color⟦x:AST.DefaultColor⟧ */
	color: function () {
		/** @branch Color⟦x:AST.DefaultColor⟧[run] */
		return undefined;
	}
});

augment(AST.ColorExpr, {
	/**
	 * Color⟦x:AST.ColorExpr⟧: the color of x (<color-expr>), as xcolor: a mix without a name, and white written without
	 * a minus, are the constant white (\@xcolor@@ looks up XC@clr@<model>@white first, xcolor.sty 510-516, 909-913: a
	 * white defined again does not change it); the minus signs before a color of the mix make its complement.
	 */
	/** @spec Color⟦x:AST.ColorExpr⟧ */
	color: function (context) {
		/** @branch Color⟦x:AST.ColorExpr⟧[run] */
		var c = colorAtom(context, this.base);
		this.mix.foreach(function (m) {
			var n =
				!m.n.isSome() || (m.n.get === "white" && m.neg.length() === 0)
					? /** @branch Color⟦x:AST.ColorExpr⟧[if n = ⊥ or (n = "white" and neg = [])] */ Colors.gray(1)
					: /** @branch Color⟦x:AST.ColorExpr⟧[else of if n = ⊥ or (n = "white" and neg = [])] */ colorAtom(
							context,
							m.n.get
						);
			if (m.neg.length() % 2 === 1) {
				n = Colors.complement(n);
			}
			c = Colors.mix(c, percent(context, m.p), n);
		});
		if (this.tail.isSome()) {
			/** @branch Color⟦x:AST.ColorExpr⟧[if x.tail ≠ ⊥] */
			c = Colors.mix(c, percent(context, this.tail.get.p), Colors.gray(1));
		}
		if (this.neg.length() % 2 === 1) {
			/** @branch Color⟦x:AST.ColorExpr⟧[if x.neg の個数が奇数] */
			c = Colors.complement(c);
		}
		return c;
	}
});

/** DefineColor(c): the color c of \definecolor, by its model (<definecolor>). */
export function defineColor(context: DrawingContext, c: AST.DefinedColorType): Color {
	switch (c.kind) {
		case "model":
			var xs = c.values.toArray();
			var n = function (i: number): number {
				return Read.number(context, xs[i]);
			};
			switch (c.model) {
				case "rgb":
					return Colors.rgb(n(0), n(1), n(2));
				case "RGB":
					return Colors.rgb(n(0) / 255, n(1) / 255, n(2) / 255);
				case "gray":
					return Colors.gray(n(0));
				case "cmyk":
					return Colors.cmyk(n(0), n(1), n(2), n(3));
			}
			// (the models of <definecolor> are the four above)
			throw illegalState("the color model " + c.model + " of <definecolor>");
		case "HTML":
			return ColorNames.htmlColor(c.hex);
		case "named":
			// (a name of the table of the colors of the color package of MathJax: section 39, policy-color-models)
			return ColorNames.mathjaxColors(context).get(c.name);
		default:
			throw unknownKind(c);
	}
}

/**
 * TextColor(P, m, c): the value of a color argument c of the color command P in the text of a node (as written with
 * its braces after a model, its contents without one), with its model [m] as written, or none (section 19,
 * ColorCommand; section 39, policy-picture-colors): its color of xcolor, whose part of the reference color (q) is that
 * of the reference color of the text, the color of the text around (the text starts with the current color,
 * TextEvaluation; section 26, sem-color). The value is a color of TikZ,
 * read as a key value is read (macro-design.md rules 1 and 4: a
 * macro alone is read once, a value with macros is a written value expanded and read again, the names looked up at
 * the place of the text): with a model, by <model-color>('[', ']'), as \definecolor reads a model; else its argument
 * by <color-expr>, whose names are looked up as every color name (Named, ColorOfName). Its errors are those of the
 * same value of a key (rule 6), naming the command.
 */
/** @spec TextColor */
export function textColor(context: DrawingContext, P: string, m: UserText | undefined, c: UserText): ForegroundColor {
	/** @branch TextColor[run] */
	if (m !== undefined) {
		/** @branch TextColor[if m ≠ ⊥] */
		return withReadValue(
			context,
			readKeyValue(P, ruleOf(TikzParser.modelColor, "[", "]"), lexTeX(TikzUtil.joinTeX(m, c)).span()),
			(mc) =>
				foregroundOf(context, function () {
					return defineColor(context, mc);
				})
		);
	}
	return withReadValue(context, readKeyValue(P, TikzParser.colorExpr, lexTeX(c).span()), (x) =>
		foregroundOf(context, function () {
			return x.color(context);
		})
	);
}

/**
 * The color of a text that the evaluation color gives in the context (TextColor, the key text of TextBox): its value,
 * whose color . is the current color of the state (the color of the text there: kept in the state, and saved by
 * \colorlet), the color evaluated with the reference color of the text for its color . (around), and the CSS value of
 * that color (ColorCSS: the reference color is currentColor, the color of the text around), as Foreground writes it
 * in the scope around it. The color is read once and evaluated in both.
 */
/** @spec ForegroundOf */
export function foregroundOf(context: DrawingContext, color: () => Color): ForegroundColor {
	var value = color();
	var around = context.env.bind({cur: Colors.base}, color);
	return {value: value, around: around, css: Colors.css(around, "table").value};
}

// ======== the options (sections 22 and 28): their context, and their collected transformations

/**
 * OptionsOf(kind, f): the options read by f, in the context kind (Λ.optContext: what a quote of the quotes library
 * means: a node, a pic, a to, an edge, a child); the context around them is restored after them (TikZ enables the
 * meaning of the quotes in the group of the options: \tikz@enable@node@quotes, tikzlibraryquotes.code.tex 39-50).
 */
/** @spec OptionsOf */
export function optionsOf<T>(context: DrawingContext, kind: string | undefined, f: () => T): T {
	return context.env.bind({optContext: kind}, f);
}

/**
 * CollectOptions(kind, f): OptionsOf(kind, f), whose transformations are collected in Λ.transforms, and run by the
 * caller at the time TikZ runs them (RunTransforms). TikZ empties \tikz@transform before the options of a node, a
 * circle, a child, a level and a coordinate: \let\tikz@transform=\pgfutil@empty, tikz.code.tex 3802, 3564, 4651,
 * 4588, 5216.
 */
export function collectOptions<T>(context: DrawingContext, kind: string | undefined, f: () => T): T {
	context.env.transforms = [];
	return optionsOf(context, kind, f);
}

/** RunTransforms(): the collected transformations change Λ.T, in their order (\tikz@transform, then \relax). */
export function runTransforms(context: DrawingContext): void {
	var ts = context.env.transforms;
	context.env.transforms = undefined;
	(ts || []).forEach(function (code) {
		code();
	});
}

// ======== 36. the values of \foreach

/**
 * Values(items): the value of each item, its text as written (not expanded), and the values that each ... makes
 * (\pgffor@scanned, \pgffor@handlevalue and \pgffor@handledots, pgffor.code.tex 176-205, 272-292). The items are the
 * values that <fe-value> read (the items of the list of \foreach, ListValues or ExpandedList, the items of a list of
 * numbers, NumberValues, and those of .list and of by): Assign splits them for the variables before they are expanded.
 * Each value is a text of the input, the text of an item as written or the text that DotsText made.
 */
/** @spec Values */
export function foreachValues(context: DrawingContext, list: List<AST.ForeachItemType>): UserText[] {
	/** @branch Values[run] */
	var out: UserText[] = [];
	var last: UserText | undefined = undefined,
		prev: UserText | undefined = undefined;
	walkItems(
		list,
		function (t) {
			out.push(t);
			prev = last;
			last = t;
		},
		function (x, end) {
			if (last === undefined) {
				/** @branch Values[if last = ⊥] */
				throw error("... needs a value before it");
			}
			// (the rule of this ..., built once for its three values; its texts come from the input, so no memo keeps it)
			var bounds = TikzParser.feBound(TikzUtil.trim(x.pre), TikzUtil.trim(x.post));
			var R = function () {
				return bounds;
			};
			var b =
				prev === undefined
					? /** @branch Values[if prev = ⊥] */ undefined
					: /** @branch Values[else of if prev = ⊥] */ bound(context, R, prev);
			dotsRange(context, bound(context, R, last), b, bound(context, R, end)).forEach(function (v) {
				out.push(dotsText(x, v));
			});
		}
	);
	return out;
}

/**
 * WalkItems(items, value, range): the walk of the items of a list of \foreach (Values) and of for of \tikzmath (MathFor
 * of section 23): value gets the text of each item that is a value; range gets each ... with the text of the item after
 * it, its end (an empty text when there is none), and the walk goes on after that item (\pgffor@scanned, pgffor.code.tex
 * 176-205; tikzlibrarymath.code.tex 547-559). The walk tells the kinds of the items only: each callback checks its own
 * errors, in its own order.
 */
/** @spec WalkItems */
export function walkItems(
	list: List<AST.ForeachItemType>,
	value: (t: UserText) => void,
	range: (x: AST.ForeachDots, end: UserText) => void
): void {
	var items = list.toArray();
	var i = 0;
	while (i < items.length) {
		const x = items[i];
		switch (x.kind) {
			case "value":
				value(x.text);
				i++;
				break;
			case "dots":
				range(x, i + 1 < items.length ? items[i + 1].text : UserText.constant(""));
				i += 2;
				break;
			default:
				throw unknownKind(x);
		}
	}
}

/**
 * ListValues(l): the values of the items of the list l of \foreach (the value of <fe-list>: Values); the list of
 * \foreach \x in \L is the value of \L expanded once, whose values are made in the level that reads \L (WithReadValue:
 * F⟦u:AST.WholeMacro⟧ of section 20; pgffor.code.tex 86-87).
 */
/** @spec ListValues */
function listValues(context: DrawingContext, l: AST.ForeachListType): UserText[] {
	/** @branch ListValues[run] */
	return withReadValue(context, l, (x) => foreachValues(context, x.items));
}

/**
 * ExpandedItems expands the written list and reads its items again (a ... is not filled). The expanded text is read by
 * ReadRequired as items only: no written value and no whole macro is made, and a group stays one item.
 * It passes asked unchanged to ExpandTokens (section 20).
 */
/** @spec ExpandedItems */
export function expandedItems(context: DrawingContext, x: AST.ForeachItems, asked: boolean): AST.ForeachItems {
	/** @branch ExpandedItems[run] */
	// (the expanded text keeps the written list as its source, as ReadAt does: SourceSpan.withText)
	return readRequired(context, TikzParser.feListItems, x.span.withText(expandTokens(context, x.writtenText(), asked)));
}

/**
 * ExpandedList(l): the items of the list l of \foreach under expand list: the text of the list as written expanded as a
 * whole and split into items again. The expand list option requests expansion before the list is split (ExpandedItems;
 * \pgffor@expand@list is \edef, pgffor.code.tex 84-89; the list of \L is the value of \L expanded once, whose text is
 * expanded, as TikZ expands \L once before the \edef, 86-87).
 */
/** @spec ExpandedList */
function expandedList(context: DrawingContext, l: AST.ForeachListType): UserText[] {
	/** @branch ExpandedList[run] */
	return withReadValue(context, l, (written) => listValues(context, expandedItems(context, written, true)));
}

/**
 * Bound(R, t): the value t before or after a ... (its text as written) without the texts before and after the ... that
 * the rule R (<fe-bound> of them) takes off (taken off the code, not expanded), the rest expanded
 * (\pgffor@dots@stripcontext, and the \edef of \pgffor@dots@charcheck: pgffor.code.tex 281, 443-444).
 */
/** @spec Bound */
function bound(context: DrawingContext, R: () => Parser<UserText>, t: UserText): UserText {
	/** @branch Bound[run] */
	return expandedText(context, readRequired(context, R, lexTeX(t).span()));
}

/**
 * A value that a ... of \foreach makes (DotsRange): a letter, by its character code (\pgffor@makealphabetic), or a
 * number.
 */
type DotsValue = {readonly kind: "letter"; readonly code: number} | {readonly kind: "number"; readonly n: number};

/**
 * DotsText(x, v): the text of a value that the ... x of \foreach makes, the value v (a number by Num, or a letter)
 * between the texts of x before and after the ... (\pgffor@doloop, pgffor.code.tex 380-411). It is an item of the list
 * of \foreach as the values written are, which the loop reads alike (Assign splits it for several variables, as
 * \pgffor@multiassign does): the ... of the user is put as the items that it stands for, as a macro is put as its text.
 */
/** @spec DotsText */
function dotsText(x: AST.ForeachDots, v: DotsValue): UserText {
	return UserText.of(x.pre + (v.kind === "letter" ? String.fromCharCode(v.code) : TikzUtil.num(v.n)) + x.post);
}

/**
 * DotsRange(a, b, z): the values of a ...: a is the value before it, b the one before a (or undefined), z the value
 * after it, each the text of Bound; the letters when a begins with a letter, else the numbers (\pgffor@dotsscanend and
 * \pgffor@loop, pgffor.code.tex 309-350), each written by DotsText.
 */
/** @spec DotsRange */
function dotsRange(context: DrawingContext, a: UserText, b: UserText | undefined, z: UserText): DotsValue[] {
	/** @branch DotsRange[run] */
	var s = readRequired(context, TikzParser.feDotsBound, lexTeX(a).span());
	switch (s.kind) {
		case "letter":
			/** @branch DotsRange[case ReadRequired(<fe-dots-bound>, a): { kind: "le…40fd01] */
			// (the codes of the letters counted, and each made a letter again: \pgffor@makealphabetic)
			var letter = function (t: UserText): number {
				return readRequired(context, TikzParser.feLetter, lexTeX(t).span()).charCodeAt(0);
			};
			var B =
				b === undefined
					? /** @branch DotsRange[if b = ⊥] */ undefined
					: /** @branch DotsRange[else of if b = ⊥] */ letter(b);
			return numberRange(s.letter.charCodeAt(0), B, letter(z), 0).map(function (k): DotsValue {
				return {kind: "letter", code: k};
			});
		case "number":
			/** @branch DotsRange[case ReadRequired(<fe-dots-bound>, a): { kind: "nu…26db0e] */
			var A = Read.number(context, s.expr);
			var Bn =
				b === undefined
					? /** @branch DotsRange[if b = ⊥ #2] */ undefined
					: /** @branch DotsRange[else of if b = ⊥ #2] */ numberText(context, b);
			var Z = numberText(context, z);
			return numberRange(A, Bn, Z, digits([A, Bn, Z])).map(function (k): DotsValue {
				return {kind: "number", n: k};
			});
		default:
			throw unknownKind(s);
	}
}

/**
 * NumberValues(xs): the texts of the values of a list of numbers (<number-items>: samples at, mark indices): its empty
 * items are left out, as if not written (the owner decided, 2026-11-18; an empty item of \foreach is an empty value
 * of its body), and the rest are the values of the list of \foreach (Values).
 */
/** @spec NumberValues */
export function numberValues(context: DrawingContext, v: KeyArg<AST.Items<AST.ForeachItemType>>): UserText[] {
	/** @branch NumberValues[run] */
	return withReadValue(context, v, (l) =>
		foreachValues(
			context,
			List.fromArray(
				l.items.toArray().filter(function (x) {
					return TikzUtil.trim(x.text) !== "";
				})
			)
		)
	);
}

/** NumberText(s): the value of the text s of an item, expanded, as an expression (only to make the values of ...). */
/** @spec NumberText */
export function numberText(context: DrawingContext, s: UserText): number {
	/** @branch NumberText[run] */
	return Read.number(context, Read.textExpr(context, s));
}

/**
 * NumberRange(A, B, Z, p): the values of ...: after A, by the step A − B (or ±1 without B), not beyond Z (Z itself when
 * a value is Z), each rounded to p decimals after it is computed as A + j·step (not by repeated sums).
 */
export function numberRange(A: number, B: number | undefined, Z: number, p: number): number[] {
	// (the values compare as dimensions, as \pgffor@loop does: \ifdim, pgffor.code.tex 339-346)
	var delta = B === undefined ? (TikzUtil.compareDimensions(Z, A) > 0 ? 1 : -1) : A - B;
	var direction = TikzUtil.compareDimensions(delta, 0);
	if (direction === 0) {
		throw error("the step of ... is 0");
	}
	var out: number[] = [];
	for (var j = 1; ; j++) {
		var k = Number((A + j * delta).toFixed(p));
		if (TikzUtil.compareDimensions(k, Z) === direction) {
			return out;
		}
		out.push(k);
	}
}

/**
 * Digits(xs): the most decimals of the numbers xs written by Num (undefined left out), to which the values of ... are
 * rounded.
 */
export function digits(xs: (number | undefined)[]): number {
	return Math.max(
		0,
		...xs.map(function (x) {
			var m = x === undefined ? null : /\.([0-9]*)/.exec(TikzUtil.num(x));
			return m === null ? 0 : m[1].length;
		})
	);
}

/**
 * Assign(vars, value): one variable gets the value; several get its parts separated by '/', a part that is one group
 * without its braces, and the last part is repeated when the value is short (\pgffor@invokebody and
 * \pgffor@multiassignfinal, pgffor.code.tex 211-262).
 */
/** @spec Assign */
export function assign(context: DrawingContext, vars: List<string>, value: UserText): void {
	/** @branch Assign[run] */
	// (each variable gets its part as written, read where it is used: \def\x{…} of \pgffor@value, pgffor.code.tex 216,
	// 265)
	if (vars.length() === 1) {
		/** @branch Assign[if |vars| = 1] */
		setLoopVariable(context, vars.at(0), value);
		return;
	}
	// (the parts read by <assign-parts> (ReadRequired): \pgffor@multiassignfinal#1/#2/\relax splits the value at '/'
	// outside groups, pgffor.code.tex 252; the parentheses outside the groups hide '/' too, unlike TikZ: section 38,
	// issue-foreach-paren-slash)
	var parts = readRequired(context, TikzParser.assignParts, lexTeX(value).span()).toArray();
	var index = 0;
	vars.foreach(function (v) {
		setLoopVariable(context, v, parts[Math.min(index, parts.length - 1)]);
		index++;
	});
}

/**
 * CountStart(c): the first value of the counter of the count c, one before its from (1 without it), its expression
 * read when the key count is used in the head (int(#3-1) in the code of the key, \pgffor@count@@parse, pgffor.code.tex
 * 752-757).
 */
/** @spec CountStart */
export function countStart(context: DrawingContext, c: AST.LoopCount): number {
	/** @branch CountStart[run] */
	return (
		(c.start.isSome()
			? /** @branch CountStart[if c.start ≠ ⊥] */ Math.trunc(Read.number(context, c.start.get))
			: /** @branch CountStart[else of if c.start ≠ ⊥] */ 1) - 1
	);
}

/**
 * LoopStart(head, list): the record of a loop of the head of a \foreach (its variables, and its options read as the
 * keys of /pgf/foreach/, in their order, in a group: \pgffor@@vars@opt, pgffor.code.tex 71) and of the values of its
 * list, found after the head; the one procedure of the head of the forms (the statement, the foreach of a path, of a
 * node and a pic, and of a child: tikz.code.tex 2618, 4364, 4575, 4614; the \foreach of a group of a graph:
 * tikzlibrarygraphs.code.tex 822). The first values of remember are 0
 * without initially (pgffor.code.tex 738), and the counters are the first values that the keys count gave
 * (CountStart), in their order.
 */
/** @spec LoopStart */
export function loopStart(
	context: DrawingContext,
	head: List<AST.ForeachHeadItemType>,
	list: AST.ForeachListType
): LoopRecord {
	/** @branch LoopStart[run] */
	// (called in the group around the whole loop, Loop: the state that the options of the head set reaches the body and
	// is not left to a later \foreach, pgffor.code.tex 522-534; the variables, count, evaluate and remember are those of
	// this loop, which each \foreach empties, 49-57)
	var env = context.env;
	var o: LoopOptions = {vars: [], remember: [], once: [], before: [], counter: []};
	env.loopOpts = o;
	// (the variables and the options in their order: \pgffor@vars, pgffor.code.tex 64-73)
	head.foreach(function (x) {
		switch (x.kind) {
			case "text":
				/** @branch LoopStart[case x: AST.Text(v)] */
				// (a variable written: \pgffor@@vars, 72)
				addLoopVariable(context, x.text);
				break;
			case "options":
				/** @branch LoopStart[case x: AST.Options(o)] */
				// (the options: \pgffor@@vars@opt, 71)
				Keys.keys(context, x.keys, "/pgf/foreach/");
				break;
			default:
				throw unknownKind(x);
		}
	});
	// (a key in the body does not change this record, as a key outside a head; expand list is the one set around the
	// loop or in its head, Λ.expandList)
	env.loopOpts = undefined;
	var expand = env.expandList;
	if (o.vars.length === 0) {
		/** @branch LoopStart[if o.vars = []] */
		// (TikZ stops too: no name after the \def of \pgffor@invokebody, pgffor.code.tex 216)
		throw error("\\foreach needs a variable");
	}
	var values = expand
		? /** @branch LoopStart[if expand] */ expandedList(context, list)
		: /** @branch LoopStart[else of if expand] */ listValues(context, list);
	return {
		vars: o.vars,
		values: values,
		remember: o.remember,
		once: o.once,
		kept: undefined,
		before: o.before,
		prev: o.remember.map(function (r) {
			return withReadValue(context, r, (x) =>
				loopItems(x.assignments).map(function () {
					return x.first.isSome() ? x.first.get : undefined;
				})
			);
		}),
		counter: o.counter,
		stop: false
	};
}

/**
 * AddLoopVariable(v): one more variable of the \foreach whose head is read, after the others: a variable written in the
 * head and the key var add it alike (\pgffor@var@add, pgffor.code.tex 72, 75-82, 609).
 */
/** @spec AddLoopVariable */
export function addLoopVariable(context: DrawingContext, v: string): void {
	var o = context.env.loopOpts as LoopOptions;
	o.vars = o.vars.concat([v]);
}

/**
 * Loop(head, list, around, scope, body): one whole \foreach, its head read (LoopStart) and its iterations run
 * (RunLoop), all in around (a group, or ForeachIteration in a path), as TikZ runs the whole \foreach in a group
 * (\pgffor@atbeginforeach and \pgffor@atendforeach, pgffor.code.tex 522-534): the state that the options of the head
 * set (Λ.expandList) reaches the body and a \foreach in it, and is not left after the loop.
 */
/** @spec Loop */
export function loop(
	context: DrawingContext,
	head: List<AST.ForeachHeadItemType>,
	list: AST.ForeachListType,
	around: (r: () => void) => void,
	scope: (k: number, run: () => void) => void,
	body: () => void
): void {
	/** @branch Loop[run] */
	around(function () {
		runLoop(context, loopStart(context, head, list), scope, body);
	});
}

/**
 * RunLoop(L, scope, body): the iterations of the loop L, the one runner of the forms of \foreach, which differ
 * only in scope(k, run), what wraps the k-th iteration run (a group, an iteration of a path, a child), and in the
 * body: each iteration is LoopStep, the body and LoopEnd, a body of control that opens no level of the evaluation;
 * \breakforeach ends the loop after the body of its iteration.
 */
/** @spec RunLoop */
export function runLoop(
	context: DrawingContext,
	L: LoopRecord,
	scope: (k: number, run: () => void) => void,
	body: () => void
): void {
	/** @branch RunLoop[run] */
	for (var k = 1; k <= L.values.length; k++) {
		if (L.stop) {
			/** @branch RunLoop[if L.stop] */
			break;
		}
		var value = L.values[k - 1];
		scope(k, function () {
			loopStep(context, L, value);
			body();
			loopEnd(context, L);
		});
	}
}

/**
 * LoopStep(L, value): the start of an iteration of the loop L, in the group of the iteration, before the body: the
 * variables get the value (Assign), the loop is the innermost one (Λ.loop), the macros of remember get the values of
 * the iteration before where they have one (\pgffor@remember@code, pgffor.code.tex 553-567, 693-753), the macros of
 * evaluate once and assign once get the values of their first iteration (\pgffor@assign@once@code, 218-222, 664-680),
 * then the codes of count, evaluate and assign run in their order (\pgffor@assign@before@code, 223-227).
 */
/** @spec LoopStep */
function loopStep(context: DrawingContext, L: LoopRecord, value: UserText): void {
	/** @branch LoopStep[run] */
	assign(context, List.fromArray(L.vars), value);
	context.env.loop = L;
	L.remember.forEach(function (r, i) {
		withReadValue(context, r, (x) =>
			loopItems(x.assignments).forEach(function (a, j) {
				var t = L.prev[i][j];
				if (t !== undefined) {
					/** @branch LoopStep[if t ≠ ⊥] */
					setLoopVariable(context, a.target.text, t);
				}
			})
		);
	});
	if (L.kept === undefined) {
		/** @branch LoopStep[if L.kept = ⊥] */
		// (the first iteration: the codes of once run, after the variables are set)
		L.kept = L.once.flatMap(function (a) {
			return loopAssignment(context, a, true);
		});
	} else {
		/** @branch LoopStep[else of if L.kept = ⊥] */
		// (a later iteration: the values of the first one, each a value, not computed again: section 38,
		// issue-evaluate-once and issue-assign-once)
		L.kept.forEach(function (k) {
			setLoopValue(context, k);
		});
	}
	L.before.forEach(function (b) {
		switch (b.kind) {
			case "count":
				/** @branch LoopStep[case b.kind: "count"] */
				// (its counter one more, its number in the macro: int(\i+1), pgffor.code.tex 754)
				L.counter[b.counter] = L.counter[b.counter] + 1;
				withReadValue(context, b.code, (x) => setLoopCount(context, x, L.counter[b.counter]));
				break;
			case "evaluate":
			case "assign":
				/** @branch LoopStep[case b.kind: "evaluate" | "assign"] */
				loopAssignment(context, b, false);
				break;
			default:
				throw unknownKind(b);
		}
	});
}

/**
 * LoopAssignment(a, once): the assignments of the value of a key of evaluate or assign (once: of evaluate once or assign
 * once), in their order, each macro set before the next assignment is read (pgffor.code.tex 646-680): the value of its
 * expression for evaluate (\pgfmathparse{e}\let\c=\pgfmathresult, 664-672), its tokens as written for assign
 * (AssignMacro; section 36, LoopAssignment), expanded for assign once, whose text later iterations get; without a value, the value of the
 * variable that it names (\x; is \x=\x, \x as \y is \y=\x: 655-658, 682-690), expanded (\pgfmathparse{\x} for
 * evaluate; for assign the text that the variable has, not the definition \def\x{\x}, which does not end). A written
 * value of an expression is read here, after the variables of the iteration are set. The assignments made, which
 * later iterations get for the codes of once.
 */
/** @spec LoopAssignment */
function loopAssignment(context: DrawingContext, a: LoopAssignmentCode, once: boolean): KeptAssignment[] {
	/** @branch LoopAssignment[run] */
	var made: KeptAssignment[] = [];
	var put = function (k: KeptAssignment): void {
		setLoopValue(context, k);
		made.push(k);
	};
	switch (a.kind) {
		case "evaluate":
			/** @branch LoopAssignment[case a.kind: "evaluate"] */
			withReadValue(context, a.code, (x) =>
				loopItems(x).forEach(function (i) {
					put({
						name: i.target.text,
						value: {
							kind: "pgfmath",
							r: Read.pgfEval(
								context,
								i.rhs.isSome()
									? /** @branch LoopAssignment[if i.rhs ≠ ⊥] */ i.rhs.get
									: /** @branch LoopAssignment[else of if i.rhs ≠ ⊥] */ Read.textExpr(
											context,
											expandTokens(context, AST.writtenTextOf(i.source))
										)
							)
						}
					});
				})
			);
			break;
		case "assign":
			/** @branch LoopAssignment[case a.kind: "assign"] */
			withReadValue(context, a.code, (x) =>
				loopItems(x).forEach(function (i) {
					if (i.rhs.isSome() && !once) {
						/** @branch LoopAssignment[if i.rhs ≠ ⊥ and not once] */
						Keys.assignMacro(context, i.target.text, keyText(i.rhs.get.span), "as written");
					} else {
						/** @branch LoopAssignment[else of if i.rhs ≠ ⊥ and not once] */
						put({
							name: i.target.text,
							value: {
								kind: "text",
								t: expandTokens(
									context,
									i.rhs.isSome()
										? /** @branch LoopAssignment[if i.rhs ≠ ⊥ #2] */ i.rhs.get.text
										: /** @branch LoopAssignment[else of if i.rhs ≠ ⊥ #2] */ AST.writtenTextOf(i.source)
								)
							}
						});
					}
				})
			);
			break;
		default:
			throw unknownKind(a);
	}
	return made;
}

/**
 * LoopItems(x): the assignments of x that are not empty, in their order (an empty one does nothing: pgffor.code.tex
 * 652, 708); the one list that LoopAssignment, LoopStart, LoopStep and LoopEnd read, so that the values of remember
 * keep their indexes. It neither expands nor evaluates.
 */
/** @spec LoopItems */
function loopItems<T extends AST.Value>(x: AST.LoopAssignments<T>): AST.LoopAssignment<T>[] {
	var out: AST.LoopAssignment<T>[] = [];
	x.items.foreach(function (o) {
		o.foreach(function (a) {
			out.push(a);
		});
	});
	return out;
}

/** An assignment of \foreach set again (LoopAssignment, and the codes of once in a later iteration: LoopStep). */
function setLoopValue(context: DrawingContext, k: KeptAssignment): void {
	switch (k.value.kind) {
		case "pgfmath":
			setLoopEvaluate(context, k.name, k.value.r);
			break;
		case "text":
			setLoopVariable(context, k.name, k.value.t);
			break;
		default:
			throw unknownKind(k.value);
	}
}

/**
 * LoopEnd(L): the end of an iteration, in its group, after the body: the values of the assignments of remember at its
 * end, each its value (or the variable that it names) expanded and not evaluated (TikZ keeps them by \edef and
 * \expandafter\def and \xdef, pgffor.code.tex 541-551, 716-747), for the next iteration.
 */
/** @spec LoopEnd */
function loopEnd(context: DrawingContext, L: LoopRecord): void {
	/** @branch LoopEnd[run] */
	L.prev = L.remember.map(function (r) {
		return withReadValue(context, r, (x) =>
			loopItems(x.assignments).map(function (a) {
				return expandTokens(context, a.rhs.isSome() ? a.rhs.get.text : AST.writtenTextOf(a.source));
			})
		);
	});
}

// (P/.list=v: each value of the list of \foreach, in order, as \pgfkeysalso{P={i}}: pgfkeys.code.tex 929-946; the list
// is read as <fe-items>, ... too, as Values reads it; the row .list of the table of the handlers, section 22)
Keys.defineHandler("list", function (context, P, V) {
	var items = isMissing(V) ? List.empty : Code.read(TikzParser.feItems, V.span);
	foreachValues(context, items).forEach(function (i) {
		Keys.applyKey(context, P, itemValue(keyText(lexTeX(i).span())));
	});
});
