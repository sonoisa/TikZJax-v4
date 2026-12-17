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

// PlaceChain of the specification (section 21): the places that enclose a place of the input that MathJax reads, as
// the groups of TeX enclose it, found by reading MathJax's objects only. TikZJax keeps its group-local values in its
// own tables keyed by the envs of MathJax (the font of the text mode) or by the places (the page state: the env of a
// group, a cell of an alignment, the top level of the maths of the page); a value is that of the innermost place of the
// chain that has one. MathJax reads an argument (\frac, \sqrt, \mathbf …), a text and a math in a text in a
// new parser with a copy of the env of its place (TexParser.ts 88-100), so the walk goes over the parsers: each parser
// that starts another reads a control sequence (or $ in a text) just before, and is visited there (the visit maps of
// TikzConfiguration.ts).

import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {isTextParser} from "./MathJaxClasses.js";
import type {Env} from "./Env.js";
import type TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import type {EnvList, StackItem} from "@mathjax/src/js/input/tex/StackItem.js";
import {ArrayItem} from "@mathjax/src/js/input/tex/base/BaseItems.js";

/**
 * A cell of an alignment of MathJax (an ArrayItem: array, aligned, matrix …): its row and its column, the number of
 * the cells of the row before it. MathJax ends a cell by putting it in the row of the item (EndEntry), and a row by
 * starting a new one (EndRow), and keeps the env of the item across the cells (clearEnv): the cell, not the env, is
 * the place of a state set in it (TikZ's \halign makes each cell a group).
 */
export interface CellPlace {
	readonly row: readonly unknown[];
	readonly column: number;
}

/**
 * A place where a state is kept (PlaceChain.firstPlace, PlaceChain.innermost): a group of MathJax, by its env; a cell
 * of an alignment, by the env of the alignment (the same across its cells) and the cell where its parser is now; or the
 * top level of the maths of the page, which the later maths of the document read (Page: Π.Λ).
 */
export type Place =
	| {readonly kind: "group"; readonly env: EnvList}
	| {readonly kind: "cell"; readonly env: EnvList; readonly cell: CellPlace}
	| {readonly kind: "top"};

// the cell of each alignment being read now, the same object while the parser is in that cell (cellOf)
const cells = new WeakMap<ArrayItem, CellPlace>();

/** The cell of an alignment where its parser is now: the same while the row and its length are (ArrayItem's public row). */
function cellOf(item: ArrayItem): CellPlace {
	var known = cells.get(item);
	if (known !== undefined && known.row === item.row && known.column === item.row.length) {
		return known;
	}
	var cell: CellPlace = {row: item.row, column: item.row.length};
	cells.set(item, cell);
	return cell;
}

/**
 * A reading of a math: the math of the page (no start: its states are those of its places, Page), or a text reading,
 * the text of a node or the group of a print (its state at its start), with the parsers visited in it that are still reading, the last the newest (a few).
 */
interface Frame {
	readonly start: Env | undefined;
	readonly log: readonly TexParser[];
}

// the readings that are open, the last the innermost: the math of the page (startMath) and the texts of nodes and the
// groups of prints being read in it (within); a reading and its parsers are dropped at its end
const reading: {readonly frames: readonly Frame[]} = {frames: []};

function innermost(): Frame | undefined {
	return reading.frames[reading.frames.length - 1];
}

/** Whether a parser is still reading: its stack still has the item it started with (MathJax's StartItem). */
function alive(parser: TexParser): boolean {
	var stack = parser.stack;
	return stack.height > 0 && stack.Top(stack.height).kind === "start";
}

/**
 * The places of the groups of a parser that are open, the innermost first, each with its env. In the math, the envs
 * of the items of its stack (MathJax gives an item that opens a group a copy of the env, and puts the env below back
 * after it), each its own place, but for the env of an alignment, whose place is its cell now, and that of the start
 * of the math of the page (no text of a node is read, and the parser is that of the math, the one that MathJax gives no
 * isInner: tex.ts compile), whose place is the top level of the maths of the page. In the text mode of textmacros, its
 * env and those kept for its open braces (envStack), each its own place.
 */
function placeChain(parser: TexParser): {env: EnvList; place: Place}[] {
	if (isTextParser(parser)) {
		// (a reader of a text of a node that has not started to read, as its start is set (Typeset), has its env alone:
		// TextParser.Parse makes its envStack when it starts)
		var open: readonly EnvList[] | undefined = parser.envStack;
		return [parser.stack.env, ...(open ?? []).slice().reverse()].map((env) => ({
			env: env,
			place: {kind: "group", env: env}
		}));
	}
	// (the item that holds each env: the lowest with it, as an item that opens no group shares the env below it)
	var stack = parser.stack,
		owners = new Map<EnvList, StackItem>();
	for (var i = stack.height; i >= 1; i--) {
		var item = stack.Top(i);
		if (item.env !== undefined && !owners.has(item.env)) {
			owners.set(item.env, item);
		}
	}
	var page = innermost()?.start === undefined && !stack.global.isInner;
	var places: {env: EnvList; place: Place}[] = [];
	for (var env of [stack.env, ...Array.from({length: stack.height}, (x, k) => stack.Top(k + 1).env)]) {
		if (env === undefined || places.some((p) => p.env === env)) {
			continue;
		}
		var owner = owners.get(env);
		places.push({
			env: env,
			place:
				owner instanceof ArrayItem
					? {kind: "cell", env: env, cell: cellOf(owner)}
					: page && owner === stack.Top(stack.height)
						? {kind: "top"}
						: {kind: "group", env: env}
		});
	}
	return places;
}

/**
 * The first value that value gives over the places that enclose the place of the parser, the innermost first: the
 * places of the groups of the parser, then those of the parsers of the reading that are still reading, from the newest
 * visited (the parser that started this one, the one that started that one …); undefined for none.
 */
function walk<T>(parser: TexParser, value: (p: {env: EnvList; place: Place}) => T | undefined): T | undefined {
	var log = innermost()?.log ?? [];
	var parsers = [
		parser,
		...log
			.slice()
			.reverse()
			.filter((q) => q !== parser && alive(q))
	];
	for (var q of parsers) {
		for (var p of placeChain(q)) {
			var v = value(p);
			if (v !== undefined) {
				return v;
			}
		}
	}
	return undefined;
}

export const PlaceChain = {
	/** At the start of the compile of a math of the page: one reading, that of the math (also after a math stopped). */
	startMath: function (): void {
		Object.assign(reading, {frames: [{start: undefined, log: []}]});
	},

	/** At the end of the compile of a math of the page (its postFilters): no reading is open, and its parsers are dropped. */
	endMath: function (): void {
		Object.assign(reading, {frames: []});
	},

	/**
	 * f, while a text reading (the text of a node or the group of a print) whose state at its start is start is read: a
	 * reading of its own, dropped after it.
	 */
	within: function <T>(start: Env, f: () => T): T {
		return TikzUtil.withFields<typeof reading, T>(
			reading,
			function (c) {
				Object.assign(reading, c);
			},
			{frames: [...reading.frames, {start: start, log: []}]},
			f
		);
	},

	/**
	 * A parser reads a control sequence (or $ in a text): it is the newest visited of the reading, whose parsers that
	 * have ended are dropped.
	 */
	visit: function (parser: TexParser): void {
		var frame = innermost();
		if (frame !== undefined) {
			var log = [...frame.log.filter((q) => q !== parser && alive(q)), parser];
			Object.assign(reading, {frames: [...reading.frames.slice(0, -1), {start: frame.start, log: log}]});
		}
	},

	/**
	 * The first value that value gives over the places that enclose the place of the parser, the innermost first: the
	 * envs of the groups of the parser, then those of the parsers of the reading that are still reading, from the newest
	 * visited (the parser that started this one, the one that started that one …); undefined for none.
	 */
	first: function <T>(parser: TexParser, value: (env: EnvList) => T | undefined): T | undefined {
		return walk(parser, (p) => value(p.env));
	},

	/**
	 * The first value that value gives over the places that enclose the place of the parser, the innermost first, as
	 * first does over their envs: the places where TikZJax keeps a state (the env of a group, a cell of an alignment, the
	 * top level of the maths of the page: placeChain).
	 */
	firstPlace: function <T>(parser: TexParser, value: (place: Place) => T | undefined): T | undefined {
		return walk(parser, (p) => value(p.place));
	},

	/** The place of the parser itself, where a state set there is kept: the innermost place (firstPlace). */
	innermost: function (parser: TexParser): Place {
		return placeChain(parser)[0].place;
	},

	/**
	 * The state at the start of the innermost reading: that of the text of a node or of the group of a print, or
	 * undefined in the math of the page.
	 */
	start: function (): Env | undefined {
		return innermost()?.start;
	}
};
