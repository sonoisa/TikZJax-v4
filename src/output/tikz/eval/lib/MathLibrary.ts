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

// The library math of the evaluation (Part II of docs/tikz_language_specification.html, section 23, the library
// math): \tikzmath and its statements (the assignments, let, the declarations of the types, for, if, function and the
// code), and the key evaluate, whose code is \tikzmath{#1} (Keys.ts). A library of eval/lib/, the last layer of the
// evaluation.

import {error, notRight, reportMacroProblem, unknownKind} from "../../../../core/tikz/TikzError.js";
import type {Parser} from "../../../../fp/Parsers.js";
import {lexTeX} from "../../../../input/tikz/TexInput.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import {TikzUtil} from "../../../../util/tikz/TikzUtil.js";
import type {UserText} from "../../../../util/tikz/TikzUtil.js";
import {Code} from "../../Env.js";
import type {PgfValue} from "../../Env.js";
import type {DrawingContext, ReturnTarget} from "../../DrawingContext.js";
import {runUserStatements} from "../../Keys.js";
import {declareMathVariable, readRequired, setMathCoordinate, setMathLet, setMathVariable} from "../../Macros.js";
import {Read, withReadValue} from "../../Read.js";
import {scanPoint} from "../Coordinates.js";
import {augment} from "../Kinds.js";
import {
	declareFunction,
	digits,
	evalArgs,
	evalCall,
	expandedItems,
	mathSetValue,
	numberRange,
	numberText,
	resolveFunction,
	toNumber,
	walkItems
} from "../Values.js";
import type {CallResult, DeclaredBody} from "../Values.js";

declare module "../../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface TikzMath {
			evaluate(context: DrawingContext): void;
		}
		interface MathAssign {
			evaluate(context: DrawingContext): void;
		}
		interface MathLet {
			evaluate(context: DrawingContext): void;
		}
		interface MathDeclare {
			evaluate(context: DrawingContext): void;
		}
		interface MathFor {
			evaluate(context: DrawingContext): void;
		}
		interface MathIf {
			evaluate(context: DrawingContext): void;
		}
		interface MathCode {
			evaluate(context: DrawingContext): void;
		}
		interface MathFunctionDeclaration extends DeclaredBody {
			evaluate(context: DrawingContext): void;
		}
		interface MathReturn {
			evaluate(context: DrawingContext): void;
		}
		interface MathCall {
			evaluate(context: DrawingContext): void;
		}
		interface MathPrint {
			evaluate(context: DrawingContext): void;
		}
	}
}

/**
 * RunMath(s): the statements of \tikzmath in the text s as written, read by <math-stmts> where they run (ReadValue) and
 * run there, one after another, without a group: the variables that they make stay after them (\tikz@math,
 * tikzlibrarymath.code.tex 130-146). RunMath opens no level of the evaluation: the entry of \tikzmath (MathEntry) and
 * the call of a function (CallDeclared) do, and the bodies of for and if are none.
 */
/** @spec RunMath */
function runMath(context: DrawingContext, s: AST.SourceSpan): void {
	/** @branch RunMath[run] */
	const body = Code.stmts(s, TikzParser.mathStmts);
	context.statements(body);
}

/**
 * MathEntry(s): the statements of a new \tikzmath or of the key evaluate (RunMath), a level of the evaluation (Nested),
 * where a return goes nowhere: the function around, if any, is not theirs.
 */
/** @spec MathEntry */
function mathEntry(context: DrawingContext, s: AST.SourceSpan): void {
	/** @branch MathEntry[run] */
	context.withReturn(undefined, () => context.evaluation.nested(() => runMath(context, s)));
}

/**
 * MathBody(s): the result of the statements s of a function of \tikzmath where it is called (RunMath): the value of the
 * first return that runs, which ends the function (escape k: a place of its own that the return goes to, Γ.returnTo),
 * or none (⊥) when the statements end without one. Another stop goes on as it is.
 */
/** @spec MathBody */
function mathBody(context: DrawingContext, s: AST.SourceSpan): CallResult {
	/** @branch MathBody[run] */
	let value: CallResult = undefined;
	const k: ReturnTarget = function (v) {
		value = v;
		throw k;
	};
	try {
		context.withReturn(k, () => runMath(context, s));
	} catch (e) {
		if (e !== k) {
			throw e;
		}
	}
	return value;
}

/**
 * MathIndex(i) (section 20): the name of the item of the index i of a variable of \tikzmath, where the variable gets a
 * value (SetVariable) and where it is used (MathMeaning): its text, its macros expanded there (a written value:
 * ReadAt), as TikZ expands it by \edef and in \csname (tikzlibrarymath.code.tex 329-334, 400-405).
 */
/** @spec MathIndex */
export function mathIndex(context: DrawingContext, i: AST.Captured<AST.Text>): string {
	/** @branch MathIndex[run] */
	return Read.word(context, i);
}

/**
 * The right side of an assignment, as MathAssign receives it: the range written (an assignment), a text expanded
 * already (an item of the list of for), or a number (a value that ... of for makes).
 */
type MathRight =
	| {readonly kind: "written"; readonly span: AST.SourceSpan}
	| {readonly kind: "expanded"; readonly text: UserText}
	| {readonly kind: "number"; readonly v: number};

/**
 * MathAssign(v, x): the variable v gets the value of the right side x, read by the type of its declaration (the type
 * that its meaning has now): a point for a coordinate (a calc, by ScanPoint: its text, and the lengths of its x and y),
 * else the value of the expression (int truncates it, as \pgfmathtruncatemacro; another type keeps it as
 * \pgfmathsetmacro: tikzlibrarymath.code.tex 347-392). Returns the value that the variable got (undefined for a
 * point), which for takes as the value before ... .
 */
/** @spec MathAssign */
function mathAssign(context: DrawingContext, v: AST.MathVar, x: MathRight): PgfValue | undefined {
	/** @branch MathAssign[run] */
	const declared = context.meaning(v.name)?.variable?.declared;
	if (declared === "coordinate") {
		/** @branch MathAssign[if declared = coordinate] */
		if (x.kind === "number") {
			/** @branch MathAssign[if x が数] */
			// (a number of ... is not a point: TikZ puts its text in ($ $), which calc does not read:
			// tikzlibrarymath.code.tex 347-362, 616)
			throw notRight(undefined, TikzUtil.num(x.v));
		}
		const c = mathRight(context, TikzParser.mathCoordinate, x);
		setMathCoordinate(context, v, scanPoint(context, c, context.pathEnv.S));
		return undefined;
	}
	const r: PgfValue =
		x.kind === "number"
			? /** @branch MathAssign[if x が数 #2] */ {kind: "number", v: x.v, u: false}
			: /** @branch MathAssign[else of if x が数] */ withReadValue(
					context,
					mathRight(context, TikzParser.mathArg, x),
					(e) => e.pgfValue(context)
				);
	const value = mathSetValue(
		context,
		r,
		declared === "integer"
			? /** @branch MathAssign[if declared = integer] */ "pgfmathtruncatemacro"
			: /** @branch MathAssign[else of if declared = integer] */ "pgfmathsetmacro"
	);
	setMathVariable(context, v, value);
	return value.kind === "pgfmath" ? value.r : {kind: "number", v: value.v, u: false};
}

/**
 * MathRight(R, x): the right side x read by the rule R: the range written read by ReadValue (its macros are written
 * values, read where they are used: WithReadValue), the text expanded read again by ReadRequired.
 */
/** @spec MathRight */
function mathRight<T>(context: DrawingContext, R: () => Parser<T>, x: Exclude<MathRight, {kind: "number"}>): T {
	/** @branch MathRight[run] */
	switch (x.kind) {
		case "written":
			/** @branch MathRight[case x: written(s)] */
			return Code.read(R, x.span);
		case "expanded":
			/** @branch MathRight[case x: expanded(t)] */
			return readRequired(context, R, lexTeX(x.text).span());
		default:
			throw unknownKind(x);
	}
}

augment(AST.TikzMath, {
	/** @spec Stmt⟦w'\tikzmath' m⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦w'\tikzmath' m⟧[run] */
		mathEntry(context, this.bodyRange);
	}
});

augment(AST.MathAssign, {
	/** @spec MathStmt⟦AST.MathAssign(v, r)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathAssign(v, r)⟧[run] */
		mathAssign(context, this.v, {kind: "written", span: this.rightRange});
	}
});

augment(AST.MathLet, {
	// (the text up to ;, expanded as \edef does: tikzlibrarymath.code.tex 299-302, 364-372)
	/** @spec MathStmt⟦AST.MathLet(v, r)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathLet(v, r)⟧[run] */
		setMathLet(context, this.v, this.rightRange);
	}
});

augment(AST.MathDeclare, {
	// (each name gets the type, kept by its meaning; its value stays: tikzlibrarymath.code.tex 448-473)
	/** @spec MathStmt⟦AST.MathDeclare(t, ns)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathDeclare(t, ns)⟧[run] */
		const type = this.type;
		this.names.foreach(function (n) {
			declareMathVariable(context, n, type);
		});
	}
});

augment(AST.MathFor, {
	/** @spec MathStmt⟦AST.MathFor(v, l, b)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathFor(v, l, b)⟧[run] */
		mathFor(context, this);
	}
});

/**
 * MathFor(f): the loop for of \tikzmath, without a group: the list expanded as a whole when the statement starts to
 * run and split into its items (ExpandedItems, without \noexpand: tikzlibrarymath.code.tex 532-535), walked as those
 * of \foreach are (WalkItems of section 36), each item assigned to the variable (MathAssign) before the body runs
 * (RunMath); a ... makes the values from the value before it (the value that the variable got), the one before that,
 * and the value of the item after it, as numbers (NumberRange, rounded to the digits written: section 38,
 * issue-dots-step), each assigned as a number (580-633). A text before or after the ... is not right.
 */
/** @spec MathFor */
function mathFor(context: DrawingContext, f: AST.MathFor): void {
	/** @branch MathFor[run] */
	const items = withReadValue(context, f.list, (x) => expandedItems(context, x, false)).items;
	let last: PgfValue | undefined = undefined,
		prev: PgfValue | undefined = undefined;
	walkItems(
		items,
		(t) => {
			prev = last;
			last = mathAssign(context, f.v, {kind: "expanded", text: t});
			runMath(context, f.bodyRange);
		},
		(x, end) => {
			if (TikzUtil.trim(x.pre) !== "" || TikzUtil.trim(x.post) !== "") {
				/** @branch MathFor[if pre ≠ "" または post ≠ ""] */
				throw notRight(undefined, x.text);
			}
			if (last === undefined) {
				/** @branch MathFor[if last = ⊥] */
				throw error("... needs a value before it");
			}
			// (the values before and after ... are numbers, which a text or an array that the variable got is not)
			const a = toNumber(context, last).v,
				b =
					prev === undefined
						? /** @branch MathFor[if prev = ⊥] */ undefined
						: /** @branch MathFor[else of if prev = ⊥] */ toNumber(context, prev).v,
				z = numberText(context, end);
			// (the values before the next ones are those of the range, not truncated: 616, 627-629)
			for (const k of numberRange(a, b, z, digits([a, b, z]))) {
				mathAssign(context, f.v, {kind: "number", v: k});
				prev = last;
				last = {kind: "number", v: k, u: false};
				runMath(context, f.bodyRange);
			}
		}
	);
}

augment(AST.MathIf, {
	// (the condition by \pgfmathparse, true when not 0; the branch chosen runs, without a group:
	// tikzlibrarymath.code.tex 262-298)
	/** @spec MathStmt⟦AST.MathIf(c, t, e)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathIf(c, t, e)⟧[run] */
		const r = withReadValue(context, this.condition, (e) => e.pgfValue(context));
		if (toNumber(context, r).v !== 0) {
			/** @branch MathStmt⟦AST.MathIf(c, t, e)⟧[if r ≠ 0] */
			runMath(context, this.thenRange);
		} else if (this.otherwiseRange.isSome()) {
			/** @branch MathStmt⟦AST.MathIf(c, t, e)⟧[if e ≠ None] */
			runMath(context, this.otherwiseRange.get);
		}
	}
});

augment(AST.MathCode, {
	// (the code runs in a group, \begingroup … \endgroup: tikzlibrarymath.code.tex 148-158)
	/** @spec MathStmt⟦AST.MathCode(c)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathCode(c)⟧[run] */
		const code = this.codeRange;
		// (a level of the evaluation, Nested, around the group)
		context.evaluation.nested(() =>
			context.group(function () {
				runUserStatements(context, code);
			})
		);
	}
});

augment(AST.MathFunctionDeclaration, {
	// (the function gets its name, the names of its arguments and its body, the statements that run when it is called:
	// tikzlibrarymath.code.tex 653-700; in the table of the functions of declare function)
	/** @spec MathStmt⟦AST.MathFunctionDeclaration(n, ps, b)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathFunctionDeclaration(n, ps, b)⟧[run] */
		declareFunction(context, this);
	},
	/** @spec RunBody⟦AST.MathFunctionDeclaration(n, ps, b)⟧ */
	runBody: function (context) {
		/** @branch RunBody⟦AST.MathFunctionDeclaration(n, ps, b)⟧[run] */
		return mathBody(context, this.bodyRange);
	}
});

augment(AST.MathReturn, {
	/** @spec MathStmt⟦AST.MathReturn(e)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathReturn(e)⟧[run] */
		const v = withReadValue(context, this.value, (e) => e.pgfValue(context));
		const k = context.returnTo;
		if (k === undefined) {
			/** @branch MathStmt⟦AST.MathReturn(e)⟧[if Γ.returnTo = ⊥] */
			throw reportMacroProblem("return", "not usable at this place");
		}
		k(v);
	}
});

augment(AST.MathPrint, {
	// (the text goes where the evaluation puts it, Γ.output: after the element of the command that runs, nowhere in a
	// picture, which reads no text of a print; where there is no output, the print is an error)
	/** @spec MathStmt⟦AST.MathPrint(t)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathPrint(t)⟧[run] */
		const output = context.output;
		if (output === undefined) {
			/** @branch MathStmt⟦AST.MathPrint(t)⟧[if Γ.output = ⊥] */
			throw error("print cannot be used here");
		}
		if (output.kind === "command") {
			/** @branch MathStmt⟦AST.MathPrint(t)⟧[if Γ.output.kind = command] */
			output.text(context, this.text.span);
		}
	}
});

augment(AST.MathCall, {
	// (the name is looked up before the arguments are read, so a name that is no function is the error of the name;
	// the call runs, its value is not used, and \pgfmathresult stays: section 38, issue-pgfmathresult-overwritten)
	/** @spec MathStmt⟦AST.MathCall(f, args)⟧ */
	evaluate: function (context) {
		/** @branch MathStmt⟦AST.MathCall(f, args)⟧[run] */
		const F = resolveFunction(context, this.f, "function or keyword");
		withReadValue(context, this.args, (a) => evalCall(context, F, evalArgs(context, a.items)));
	}
});
