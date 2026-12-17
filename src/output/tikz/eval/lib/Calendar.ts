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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarycalendar.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; \calendar, its conditions and its keys, written over the AST of
 *    TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library calendar of the evaluation (Part II of docs/tikz_language_specification.html, section 36): \calendar,
// its conditions and its keys. A library of eval/lib/, the last layer of the evaluation.

import {error} from "../../../../core/tikz/TikzError.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {dateOf} from "../../../../util/tikz/CalendarDates.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import {NameText} from "../../../../util/tikz/TikzUtil.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Read, withReadValue} from "../../Read.js";
import {giveRest} from "../../Macros.js";
import type {CallRest} from "../../Macros.js";
import {augment, inPicture} from "../Kinds.js";
import {texNumber} from "../Values.js";
import {atPoint, localName, scanAt, startAt} from "../Coordinates.js";
import {scopeEnv} from "../Scopes.js";
import {pathStatement} from "../PathUses.js";
import {madeContent, nameItem, node, writtenContent, optionsItem, placementItems} from "../Nodes.js";

declare module "../../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface Calendar {
			evaluate(context: DrawingContext): void;
		}
		// PlacementItem(it) of a calendar: its condition (the other items are those of the nodes)
		interface CalendarIf {
			placementItem(context: DrawingContext): void;
		}
		// Holds(j): whether the test of a date holds for the day of JDN j
		interface Weekend {
			holds(j: number): boolean;
		}
		interface DayOfMonth {
			holds(j: number): boolean;
		}
	}
}

/** A procedure before or after the scope of a day: j is the JDN of the day, d0 that of the first date. */
type DayCode = (context: DrawingContext, j: number, d0: number) => void;

/** The fields of the calendars (section 36). */
interface CalendarEnvFields {
	calName: NameText;
	dates: KeyArg<AST.DateRange> | undefined;
	// the conditions of the calendar (if …), in their order
	calIfs: AST.CalendarIf[];
	// the procedures before and after the scope of each day (execute before and after day scope; the arrangement of
	// the days, day list downward, is made of them; without one, the days are at the same place)
	beforeDay: DayCode[];
	afterDay: DayCode[];
	dayXshift: KeyArg<AST.Expr>;
	dayYshift: KeyArg<AST.Expr>;
	monthXshift: KeyArg<AST.Expr>;
	monthYshift: KeyArg<AST.Expr>;
	// the Tokens of day text and month text, given as written to MathJax (TextBox, \tikzmonthtext)
	dayText: KeyArg<AST.Tokens>;
	monthText: KeyArg<AST.Tokens>;
}

declare module "../../Env.js" {
	interface Env extends CalendarEnvFields {}
}

Env.initializers.push(function (env) {
	var calendar: CalendarEnvFields = {
		calName: NameText.constant(""),
		calIfs: [],
		dates: undefined,
		beforeDay: [],
		afterDay: [],
		dayXshift: Code.xFull("3.5ex"),
		dayYshift: Code.xFull("3ex"),
		monthXshift: Code.xFull("9ex"),
		monthYshift: Code.xFull("9ex"),
		dayText: Code.tokens("\\%d-"),
		monthText: Code.tokens("\\%mt")
	};
	Object.assign(env, calendar);
});

augment(AST.CalendarIf, {
	// (a condition of a calendar is kept for the days, \tikz@lib@cal@ifs of tikzlibrarycalendar.code.tex 415-418)
	/** @spec PlacementItem⟦w'if' …⟧ */
	placementItem: function (context) {
		/** @branch PlacementItem⟦w'if' …⟧[run] */
		context.env.calIfs = context.env.calIfs.concat([this]);
	}
});

/** JDN(date). */
function jdn(y: number, m: number, d: number): number {
	var a = m < 3 ? 1 : 0;
	var yy = y + 4800 - a,
		mm = m + 12 * a - 3;
	return (
		d +
		Math.floor((153 * mm + 2) / 5) +
		365 * yy +
		Math.floor(yy / 4) -
		Math.floor(yy / 100) +
		Math.floor(yy / 400) -
		32045
	);
}

/** JDN of the AST of <date>. */
function dateJdn(date: AST.Date): number {
	var y = texNumber(date.y),
		m = texNumber(date.m);
	var j = date.d === "last" ? jdn(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - 1 : jdn(y, m, texNumber(date.d));
	if (date.n.isSome()) {
		j += texNumber(date.n.get);
	}
	return j;
}

augment(AST.Calendar, {
	/** @spec Stmt⟦<calendar-stmt>⟧ */
	evaluate: function (context) {
		/** @branch Stmt⟦<calendar-stmt>⟧[run] */
		calendar(context, this);
	}
});

/** @spec Calendar⟦w'\calendar' items ';'⟧ */
function calendar(context: DrawingContext, c: AST.Calendar): void {
	/** @branch Calendar⟦w'\calendar' items ';'⟧[run] */
	inPicture(context, "\\calendar");
	var items = c.items.toArray();
	var left: CallRest | undefined = undefined;
	context.group(function () {
		var env = context.env;
		env.name = undefined;
		// (the key at shifts the origin of the days)
		startAt(env, scanAt);
		env.calIfs = [];
		Keys.styledOptions(context, [Keys.styleTry("every calendar")]);
		// (the options of a calendar are those of a scope around it: their transformations are added to Λ.T, for
		// the point of at and the days alike, as in TikZ; the conditions are kept for each day: Λ.calIfs; the items
		// after an open call at at are read where it is used, and the text after them goes to the body around after the
		// calendar)
		left = placementItems(
			context,
			items,
			c.end,
			function (it) {
				it.placementItem(context);
			},
			(s) => s.end
		).rest;
		env.calName = env.name ?? NameText.constant("");
		var at = atPoint(context, {x: 0, y: 0});
		if (env.dates === undefined) {
			/** @branch Calendar⟦w'\calendar' items ';'⟧[if Λ.dates = ⊥] */
			// (TikZ stops too: \tikz@lib@cal@start, which dates defines, is undefined; tikzlibrarycalendar.code.tex 24, 422)
			throw error("the calendar needs dates");
		}
		var range = withReadValue(context, env.dates, (x) => ({d0: dateJdn(x.start), d1: dateJdn(x.end)}));
		var d0 = range.d0,
			d1 = range.d1;
		env.T = Geometry.compose(env.T, Geometry.shift(at));
		for (var j = d0; j <= d1; j++) {
			// (\tikz@before@day and \tikz@after@day around the scope of the day, tikzlibrarycalendar.code.tex 424-431)
			var dj = j;
			env.beforeDay.forEach(function (code) {
				code(context, dj, d0);
			});
			var day = j;
			// (each day is a scope environment, \scope \tikz@lib@cal@ifs \tikzdaycode \endscope,
			// tikzlibrarycalendar.code.tex 425-430)
			scopeEnv(
				context,
				function () {},
				function () {
					var e = context.env;
					var dt = dateOf(day);
					var dash = NameText.constant("-"),
						twoDigits = (x: number) => NameText.join(NameText.constant(x < 10 ? "0" : ""), NameText.number(x));
					e.dayName =
						e.calName === ""
							? /** @branch Calendar⟦w'\calendar' items ';'⟧[if calName = ""] */ NameText.constant("")
							: /** @branch Calendar⟦w'\calendar' items ';'⟧[else of if calName = ""] */ NameText.join(
									e.calName,
									dash,
									NameText.number(dt.y),
									dash,
									twoDigits(dt.m),
									dash,
									twoDigits(dt.d)
								);
					// (the day now, which \% of a node text reads: the texts of the day and of the month are node texts as
					// written, \tikzdaytext and \tikzmonthtext, tikzlibrarycalendar.code.tex 74, 79, 86-87)
					e.calDay = day;
					e.calIfs.forEach(function (ci) {
						var cond = ci.cond.toArray().some(function (t) {
							return t.holds(day);
						});
						var a = cond
							? /** @branch Calendar⟦w'\calendar' items ';'⟧[if Cond(it.cond, j)] */ new Option.Some(ci.then)
							: /** @branch Calendar⟦w'\calendar' items ';'⟧[else of if Cond(it.cond, j)] */ ci.otherwise;
						if (a.isSome()) {
							/** @branch Calendar⟦w'\calendar' items ';'⟧[if a ≠ ⊥] */
							// (the branch chosen for the day runs as a body of control, without a level of the evaluation)
							context.statements(a.get);
						}
					});
					pathStatement(context, function () {
						// (the name of a day is made from the full name of the calendar: without the prefix of the names,
						// SetName gives it the prefix once, as to the default names of the children)
						var n = context.env.dayName!;
						var nodeItems: AST.NodeItemType[] =
							n !== ""
								? /** @branch Calendar⟦w'\calendar' items ';'⟧[if n ≠ ""] */ [nameItem(localName(context, n))]
								: /** @branch Calendar⟦w'\calendar' items ';'⟧[else of if n ≠ ""] */ [];
						nodeItems.push(optionsItem(Code.keys("every day")));
						node(context, nodeItems, madeContent(writtenContent(context, context.env.dayText)), undefined);
					});
				}
			);
			env.afterDay.forEach(function (code) {
				code(context, dj, d0);
			});
		}
	});
	if (left !== undefined) {
		/** @branch Calendar⟦w'\calendar' items ';'⟧[if left ≠ ⊥] */
		giveRest(context, left);
	}
}

// (the weekday of a JDN is JDN mod 7: 0 is Monday, 5 and 6 are Saturday and Sunday)
augment(AST.Weekend, {
	holds: function (j) {
		var w = ((j % 7) + 7) % 7;
		return w === 5 || w === 6;
	}
});
augment(AST.DayOfMonth, {
	holds: function (j) {
		return dateOf(j).d === parseInt(this.n, 10);
	}
});

// (the value kept as written, read where the calendar is made: section 36)
Keys.define("/tikz/dates", function (c, v) {
	c.env.dates = v;
});
/**
 * day list downward (tikzlibrarycalendar.code.tex 106-118): before a day, on the first of a month except the first
 * date, it moves down by month yshift; after a day, down by day yshift.
 */
Keys.define("/tikz/day list downward", function (c) {
	var down = function (context: DrawingContext, e: KeyArg<AST.Expr>): void {
		context.env.T = Geometry.compose(context.env.T, Geometry.shift({x: 0, y: -Read.length(context, e)}));
	};
	c.env.beforeDay = c.env.beforeDay.concat([
		function (context, j, d0) {
			if (dateOf(j).d === 1 && j !== d0) {
				down(context, context.env.monthYshift);
			}
		}
	]);
	c.env.afterDay = c.env.afterDay.concat([
		function (context) {
			down(context, context.env.dayYshift);
		}
	]);
});
Keys.define("/tikz/day xshift", function (c, v) {
	c.env.dayXshift = v;
});
Keys.define("/tikz/day yshift", function (c, v) {
	c.env.dayYshift = v;
});
Keys.define("/tikz/month xshift", function (c, v) {
	c.env.monthXshift = v;
});
Keys.define("/tikz/month yshift", function (c, v) {
	c.env.monthYshift = v;
});
// (the texts as written: \def\tikzdaytext{#1} and \def\tikzmonthtext{#1}, tikzlibrarycalendar.code.tex 74, 79)
Keys.define("/tikz/day text", function (c, v) {
	c.env.dayText = v;
});
Keys.define("/tikz/month text", function (c, v) {
	c.env.monthText = v;
});
