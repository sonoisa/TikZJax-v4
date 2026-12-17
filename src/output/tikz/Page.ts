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

// Π of the specification (section 19): the state of the whole page, one for each document of MathJax, as MathJax keeps
// its macros by document. The local state that the commands outside of the pictures leave is kept by place (a group, a
// cell of an alignment, the top level of the maths of the page: Π.Λ) and by group of \begingroup (sections 19 and 21):
// a picture of the math of the page starts from a copy of the state of its place, and StartPicture sets again what the
// start of a picture sets. The state of the
// whole page at the start of the compile of a math is kept here too (section 37).

import {Env} from "./Env.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {illegalState, isRetry} from "../../core/tikz/TikzError.js";
import {FadingRepository} from "./Fadings.js";
import {PatternRepository} from "./Patterns.js";
import type {PatternDeclaration} from "./Patterns.js";
import {LibraryRepository, RandomListRepository} from "./Repositories.js";
import type {AST} from "../../input/tikz/TikzNodes.js";
import {INITIAL_LIBRARIES} from "./InitialLibraries.js";
import {useTikzLibrary} from "./Libraries.js";
import {PlaceChain} from "./PlaceChain.js";
import {isTextParser} from "./MathJaxClasses.js";
import type {Place, CellPlace} from "./PlaceChain.js";
import {PageNames} from "./PageNames.js";
import type {TokenMap} from "@mathjax/src/js/input/tex/TokenMap.js";
import type {FadingSource} from "./Fadings.js";
import type {Font} from "./Env.js";
import type TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import type ParseOptions from "@mathjax/src/js/input/tex/ParseOptions.js";
import type {EnvList} from "@mathjax/src/js/input/tex/StackItem.js";
import type {MathItem} from "@mathjax/src/js/core/MathItem.js";
import type {MathDocument} from "@mathjax/src/js/core/MathDocument.js";

/** A math item of MathJax, whose compile TikZJax starts (startMath). */
export type PageItem = MathItem<unknown, unknown, unknown>;

/** A document of MathJax, which has a page state Π of its own (Page.of). */
export type PageDocument = MathDocument<unknown, unknown, unknown>;

/**
 * A group of \begingroup of MathJax (the begingroup package), as TikZJax saw it open (BeginGroup), with the group
 * around it (none for the outermost: no group, or a group of \begingroupSandbox). MathJax tells it by the table of the
 * user's macros that it has for it (PageNames.group: one at each \begingroup, the one before back at its \endgroup).
 * origin tells the groups that the same command of a math of the page opens at each compile of the math (the same
 * object in each of them; none for a group of a convert and for the outermost).
 */
export interface PageGroup {
	readonly around: PageGroup | undefined;
	readonly origin?: object;
}

/**
 * Π, the state of the whole page of a document (section 19, the table of Π: a field for each item Π.x, with the
 * reach of its row).
 */
export interface PageState {
	// Π.Λ: the local state that the commands outside of the pictures leave at the top level of the maths of the page, by
	// the group of \begingroup open there (groups), over its first value (first: the Λ of the first state, section 19;
	// a copy of it where no command has left a state)
	readonly Λ: {readonly first: Env; readonly groups: Map<PageGroup, Env>};
	// Π.libs: the libraries of TikZ loaded
	readonly libs: LibraryRepository;
	// Π.layers: the names of the layers declared (\pgfdeclarelayer makes their boxes globally: pgfcorelayers.code.tex
	// 23-29); background, of the library backgrounds, from the start (section 38, issue-libraries). A new set for each
	// change
	layers: ReadonlySet<string>;
	// Π.fadings: the fadings by their names
	readonly fadings: FadingRepository;
	// Π.patterns: the patterns by their names
	readonly patterns: PatternRepository;
	// Π.randomLists: the random lists of \pgfmathdeclarerandomlist by their names
	readonly randomLists: RandomListRepository;
	// Π.seed: the state of the random numbers that the last number drawn left (PGF draws with \xdef: global; undefined:
	// Math.random() is used), and Π.drawn, the count of the numbers drawn (a seed of a group, Λ.seedSet, holds until the
	// next number drawn: Page.seedOf)
	seed: number | undefined;
	drawn: number;
	// Π.anon: the counter of the internal names of the nodes without a name
	anon: number;
}

/**
 * A math of the page, or of a convert (maths): the state of the whole page Π at the start of its first compile, and
 * the origins of the groups of \begingroup that a compile of it opens, in their order (PageGroup).
 */
interface PageMath {
	readonly start: PageSnapshot;
	readonly slots: object[];
}

/** The converts of a document (Page.conversion): whether one is running. */
class Conversion {
	private converting = false;

	get inConvert(): boolean {
		return this.converting;
	}

	/** f, while a math is being converted, also when f stops with an error. */
	during<T>(f: () => T): T {
		var self = this;
		return TikzUtil.withFields<{converting: boolean}, T>(
			{converting: this.converting},
			function (c) {
				Object.assign(self, c);
			},
			{converting: true},
			f
		);
	}
}

/** A compile again of a math of the page of a document, whose first compile has ended (Page.compile). */
class Replay {
	constructor(private readonly document: PageDocument) {}

	private get snapshot(): PageSnapshot {
		return Page.snapshot(this.document);
	}

	private set snapshot(s: PageSnapshot) {
		rebind(this.document, s);
	}

	/** f from Π as the snapshot start has it; Π of before is put back after it, also when f stops with an error. */
	run<T>(start: PageSnapshot, f: () => T): T {
		var self = this;
		return TikzUtil.withFields<{snapshot: PageSnapshot}, T>(
			{snapshot: this.snapshot},
			function (c) {
				Object.assign(self, c);
			},
			{snapshot: start},
			f
		);
	}
}

/** A copy of the state of the whole page Π (snapshot, restore): its parts that the commands change. */
interface PageSnapshot {
	readonly Λ: readonly {readonly group: PageGroup; readonly state: Env}[];
	readonly libs: ReadonlySet<string>;
	readonly layers: ReadonlySet<string>;
	readonly fadings: ReadonlyMap<string, FadingSource>;
	readonly patterns: ReadonlyMap<string, PatternDeclaration>;
	readonly randomLists: ReadonlyMap<string, readonly AST.Tokens[]>;
	readonly seed: number | undefined;
	readonly drawn: number;
	readonly anon: number;
}

// Π of each document, by its object processed, which the menu of MathJax gives to the document that it makes again for
// the same page (Menu.ts loadA11y); another document has another
const pages = new WeakMap<PageDocument["processed"], PageState>();
// the document of the parse options of the parsers of its maths (readWith)
const documents = new WeakMap<ParseOptions, PageDocument>();
// the page state (and the state of a text reading: the text of a node or the group of a print) set at a place (PlaceChain: the env of a group, a cell of an
// alignment; the top level of the maths of the page is Π.Λ), by the group of \begingroup where it was set: local to the
// groups of TeX, the cells and the groups of \begingroup
// (a group of MathJax by its env, a cell of an alignment by the env of the alignment, with the cell whose states they are)
const states = new WeakMap<EnvList, {readonly cell: CellPlace | undefined; readonly groups: Map<PageGroup, Env>}>();
// the group of \begingroup of each table of the user's macros of MathJax (PageNames.group) that TikZJax has seen
const groups = new WeakMap<TokenMap, PageGroup>();
// the one group of the parse options of a TeX input jax that has no table of the user's macros (no newcommand package)
const ungrouped = new WeakMap<ParseOptions, PageGroup>();
// the parse options of the maths of each document (startMath; by its key in pages), whose handlers have its groups of
// \begingroup
const mathOptions = new WeakMap<PageDocument["processed"], ParseOptions>();
// the math (PageMath) of each math item of the page, by its start, which the menu of MathJax gives to the item that it
// makes for the same math (Menu.ts transferMathList); and that of each convert, by an object of its own (conversion)
const maths = new WeakMap<PageItem["start"], PageMath>();
// the math of the page in each document whose compile started last, with the number of the groups that this compile has
// opened; none in a convert (startMath)
const current = new WeakMap<PageDocument, {readonly slots: object[]; next: number}>();
// the converts of each document
const converted = new WeakMap<PageDocument, Conversion>();

/**
 * f, the first compile of a math (id, its key in maths), or its whole convert: when f stops for a file to load, Π is
 * that of its start again, and the math has no record, so that MathJax runs it again as the first time.
 */
function attempt<T>(document: PageDocument, id: PageItem["start"], f: () => T): T {
	try {
		return f();
	} catch (err) {
		var math = maths.get(id);
		if (isRetry(err) && math !== undefined) {
			Page.restore(Page.of(document), math.start);
			maths.delete(id);
		}
		throw err;
	}
}

/**
 * Π of a document ← the snapshot s, for the groups of \begingroup open now: the state of a group is that of the group
 * open now with the same origin, the innermost when there are two (MathJax keeps the group that a compile before of the
 * same math opened). The state of a group that is not open now stays with it: no place reads it, and the group may be
 * opened again by the maths compiled after this one.
 */
function rebind(document: PageDocument, s: PageSnapshot): void {
	var links = new Map<object, PageGroup>();
	openGroups(document).forEach(function (g) {
		var id = g.origin ?? g;
		if (!links.has(id)) links.set(id, g);
	});
	var Λ = s.Λ.map((g) => ({group: links.get(g.group.origin ?? g.group) ?? g.group, state: g.state}));
	Page.restore(Page.of(document), {...s, Λ: Λ});
}

/** The document of the math that a parser reads (Page.ofParser). */
function documentOf(parser: TexParser): PageDocument | undefined {
	return documents.get(parser.configuration) ?? (isTextParser(parser) ? documentOf(parser.texParser) : undefined);
}

/**
 * The states set at a place, by group (make: when there are none yet, a new table): Π.Λ at the top level of the maths
 * of the page; those of a cell of an alignment while its parser is in that cell (the states of the cell before are none
 * of this one).
 */
function statesAt(page: PageState, place: Place, make: boolean): Map<PageGroup, Env> | undefined {
	switch (place.kind) {
		case "top":
			return page.Λ.groups;
		case "group":
			return statesOf(place.env, undefined, make);
		case "cell":
			return statesOf(place.env, place.cell, make);
	}
}

/** The states kept by the env of a place, those of the cell for an alignment (statesAt). */
function statesOf(key: EnvList, cell: CellPlace | undefined, make: boolean): Map<PageGroup, Env> | undefined {
	var kept = states.get(key);
	if (kept !== undefined && kept.cell === cell) {
		return kept.groups;
	}
	if (!make) {
		return undefined;
	}
	var made = {cell: cell, groups: new Map<PageGroup, Env>()};
	states.set(key, made);
	return made.groups;
}

/** The table of the user's macros that MathJax has now in the maths of a document, which tells its group of \begingroup. */
function groupTable(document: PageDocument): TokenMap | null {
	return new PageNames(optionsOf(document)).group();
}

/** The parse options of the maths of a document (startMath). */
function optionsOf(document: PageDocument): ParseOptions {
	var options = mathOptions.get(document.processed);
	if (options === undefined) {
		throw illegalState("a group of the page is looked up before a math of its document is read");
	}
	return options;
}

/**
 * The groups of \begingroup open now in the maths of a document, the innermost first (as TikZJax saw them open:
 * BeginGroup); none before its first math.
 */
function openGroups(document: PageDocument): PageGroup[] {
	var open: PageGroup[] = [];
	for (var g = mathOptions.has(document.processed) ? Page.group(document) : undefined; g !== undefined; g = g.around) {
		open.push(g);
	}
	return open;
}

/**
 * The state where the parser is: over the places that enclose it, the innermost first (PlaceChain), the state set at
 * the place in the innermost group of \begingroup open now that has one; else that at the start of the text reading
 * (the text of a node or the group of a print) being read, or undefined at the start of the maths of the page (the first values).
 */
function stateAt(parser: TexParser): Env | undefined {
	var page = Page.ofParser(parser),
		groups = openGroups(Page.documentOf(parser));
	return (
		PlaceChain.firstPlace(parser, function (place) {
			var table = statesAt(page, place, false);
			return table === undefined ? undefined : groups.map((g) => table!.get(g)).find((s) => s !== undefined);
		}) ?? PlaceChain.start()
	);
}

export const Page = {
	/**
	 * Π of a document: the first state (section 19) before its first math, made once with the document: Π.libs and Λ
	 * from the first values of the tables (an empty LibraryRepository and new Env()), with the libraries of the first
	 * state loaded on them by the procedure of \usetikzlibrary (UseTikzLibrary). That Λ is the first value of Π.Λ. The
	 * document that the menu of MathJax makes again for the same page has the Π of the one before (pages).
	 */
	of: function (document: PageDocument): PageState {
		var page = pages.get(document.processed);
		if (page === undefined) {
			var libs = new LibraryRepository(),
				first = new Env();
			INITIAL_LIBRARIES.forEach(function (n) {
				useTikzLibrary(libs, first, n);
			});
			page = {
				Λ: {first: first, groups: new Map()},
				libs: libs,
				layers: new Set(["background"]),
				fadings: new FadingRepository(),
				patterns: new PatternRepository(),
				randomLists: new RandomListRepository(),
				seed: undefined,
				drawn: 0,
				anon: 0
			};
			pages.set(document.processed, page);
		}
		return page;
	},

	/**
	 * The parse options of a parser of a math of a document (those of its TeX input jax: startMath, or TikZJax's own for
	 * a text reading in it, the text of a node or the group of a print: TextOptions.start): its parsers read Π of the
	 * document (ofParser).
	 */
	readWith: function (options: ParseOptions, document: PageDocument): void {
		documents.set(options, document);
	},

	/**
	 * Π of the document of the math that a parser reads: by its parse options (readWith), or, for the text mode of
	 * textmacros (whose parse options are its own), by the parser that started it (texParser).
	 */
	ofParser: function (parser: TexParser): PageState {
		return Page.of(Page.documentOf(parser));
	},

	/** The document of the math that a parser reads (ofParser). */
	documentOf: function (parser: TexParser): PageDocument {
		var document = documentOf(parser);
		if (document === undefined) {
			throw illegalState("a parser of the page reads no math whose compile TikZJax started");
		}
		return document;
	},

	/**
	 * The state of the random numbers in a page state env of the page: its seed (Λ.seedSet: \pgfmathsetseed, local to
	 * the group) if no number has been drawn since, or Π.seed, which the numbers drawn set for the whole page (TeX keeps
	 * a global assignment at the end of a group: \xdef of the numbers drawn, over \def of \pgfmathsetseed).
	 */
	seedOf: function (page: PageState, env: Env): number | undefined {
		var set = env.seedSet;
		return set !== undefined && set.drawn === page.drawn ? set.value : page.seed;
	},

	/** A copy of the page state where the parser is (stateAt), or of the first value of Π.Λ before any command. */
	at: function (parser: TexParser): Env {
		return (stateAt(parser) ?? Page.ofParser(parser).Λ.first).duplicate();
	},

	/**
	 * A TikZ command run on a state (of the page, or of a text reading) with the font of its place (TextCommand): it
	 * runs on a copy of the state with that font, and the state that it leaves has the font of the state again, as the
	 * size and the font of a place are MathJax's (\tiny of the math ends with its group and its math), never a part of
	 * the state that the later places read.
	 */
	command: function (state: Env, font: Font, run: (env: Env) => Env): Env {
		var env = state.duplicate();
		env.font = font;
		var after = run(env);
		after.font = state.font;
		return after;
	},

	/**
	 * The state where the parser is ← env (a command of the page, or of a text reading): at the place of the parser
	 * (PlaceChain.innermost: its group, its cell, or the top level of the maths of the page, Π.Λ), in the group of
	 * \begingroup open now.
	 */
	setAt: function (parser: TexParser, env: Env): void {
		statesAt(Page.ofParser(parser), PlaceChain.innermost(parser), true)!.set(Page.group(Page.documentOf(parser)), env);
	},

	/**
	 * The group of \begingroup open now in the maths of a document: that of the table of the user's macros that MathJax
	 * has now (PageNames.group of their parse options); a table that TikZJax did not see open is the outermost group.
	 */
	group: function (document: PageDocument): PageGroup {
		var table = groupTable(document);
		if (table === null) {
			// (without a table of the user's macros, no group: the one group of the parse options of the document)
			var options = optionsOf(document);
			var only = ungrouped.get(options) ?? {around: undefined};
			ungrouped.set(options, only);
			return only;
		}
		var group = groups.get(table) ?? {around: undefined};
		groups.set(table, group);
		return group;
	},

	/**
	 * BeginGroup(c) (section 21): the command c of the begingroup package that opens a group (\begingroup, or
	 * \begingroupSandbox, which drops the groups open and opens one above none), which open runs as MathJax's own: when
	 * MathJax opened one (its table of the user's macros is another now), the group around it is the one before (for
	 * \begingroupSandbox, the outermost of those before), so the states of the groups around it are seen in it, and not
	 * after its \endgroup; in a math of the page, the group has its origin (PageGroup), by its number among the groups
	 * that the compile of the math has opened. A command that MathJax does not run (an error) opens nothing.
	 */
	/** @spec BeginGroup */
	beginGroup: function (parser: TexParser, sandbox: boolean, open: () => void): void {
		/** @branch BeginGroup[run] */
		var document = Page.documentOf(parser);
		var before = Page.group(document),
			table = groupTable(document);
		open();
		var after = groupTable(document);
		if (after !== table && after !== null) {
			/** @branch BeginGroup[if MathJax のグループが G でなくなった] */
			var around = before;
			while (sandbox && around.around !== undefined) {
				around = around.around;
			}
			var math = current.get(document);
			var origin = math === undefined ? undefined : (math.slots[math.next++] ??= {});
			groups.set(after, {around: around, origin: origin});
		}
	},

	/**
	 * At the start of the TeX input of a math item (item) of a document, whose TeX input jax reads with the parse options
	 * options (after MathJax has dropped the groups of \begingroup of a compile that stopped: BegingroupStack.remove):
	 * the states of Π.Λ of the groups that MathJax has closed go, and the item of a math of the page that has no record
	 * yet keeps Π as it is now, the start of its first compile (PageMath; compile).
	 */
	startMath: function (item: PageItem, document: PageDocument, options: ParseOptions): void {
		PlaceChain.startMath();
		Page.readWith(options, document);
		mathOptions.set(document.processed, options);
		var page = Page.of(document);
		// (Π.Λ keeps the states of the groups open, and does not grow with the maths of the document)
		var open = new Set(openGroups(document));
		page.Λ.groups.forEach((s, g) => {
			if (!open.has(g)) page.Λ.groups.delete(g);
		});
		if (Page.inConvert(document)) {
			// (a convert is not compiled again once it has ended: its groups need no origin)
			current.delete(document);
			return;
		}
		var math = maths.get(item.start);
		if (math === undefined) {
			math = {start: Page.snapshot(document), slots: []};
			maths.set(item.start, math);
		}
		current.set(document, {slots: math.slots, next: 0});
	},

	/**
	 * f, the compile of a math item of a document (the item's own: TikzHandler). Its first compile leaves Π as its
	 * commands set it, also after an error; one that stops to load a file leaves nothing (attempt). When MathJax compiles
	 * it again (for a reference to a later math, MathDocument.ts compile; a rerender of the item or of the page, also of
	 * the document that the menu makes again, Menu.ts loadA11y), it starts from Π of its first compile, and Π of the page
	 * is the last one again after it (Replay). The compile of an item of a convert is a part of the convert (conversion).
	 */
	compile: function (item: PageItem, document: PageDocument, f: () => void): void {
		if (Page.inConvert(document)) {
			return f();
		}
		var math = maths.get(item.start);
		return math !== undefined ? new Replay(document).run(math.start, f) : attempt(document, item.start, f);
	},

	/**
	 * A copy of the state of the whole page Π: of Π.Λ, the states of all the groups of \begingroup that have one.
	 */
	snapshot: function (document: PageDocument): PageSnapshot {
		var page = Page.of(document);
		return {
			Λ: Array.from(page.Λ.groups, ([group, state]) => ({group: group, state: state.duplicate()})),
			libs: page.libs.snapshot(),
			layers: page.layers,
			fadings: page.fadings.snapshot(),
			patterns: page.patterns.snapshot(),
			randomLists: page.randomLists.snapshot(),
			seed: page.seed,
			drawn: page.drawn,
			anon: page.anon
		};
	},

	/**
	 * Π ← a copy of a snapshot. The repositories are the same objects all along (a fading made from a picture keeps its
	 * repository): their contents are put back.
	 */
	restore: function (page: PageState, s: PageSnapshot): void {
		page.Λ.groups.clear();
		s.Λ.forEach(function (g) {
			page.Λ.groups.set(g.group, g.state.duplicate());
		});
		page.libs.restore(new Set(s.libs));
		page.layers = s.layers;
		page.fadings.restore(s.fadings);
		page.patterns.restore(s.patterns);
		page.randomLists.restore(s.randomLists);
		page.seed = s.seed;
		page.drawn = s.drawn;
		page.anon = s.anon;
	},

	/**
	 * f, from the random numbers, the count of the anonymous nodes, the fadings, the patterns and the random lists of
	 * the snapshot start of the page (a picture evaluated again as it was there: FadingPicture); those of now are put
	 * back after it, also when f stops with an error.
	 */
	from: function <T>(page: PageState, start: PageSnapshot, f: () => T): T {
		var counters = {seed: start.seed, drawn: start.drawn, anon: start.anon};
		return TikzUtil.withFields<typeof counters, T>(
			page,
			function (c) {
				Object.assign(page, c);
			},
			counters,
			function () {
				return page.fadings.within(start.fadings, function () {
					return page.patterns.within(start.patterns, function () {
						return page.randomLists.within(start.randomLists, f);
					});
				});
			}
		);
	},

	/**
	 * f, a convert of a math by a document (TikzHandler), from its compile to its output, as one attempt: MathJax runs
	 * the whole convert again, with a new item, after a stop to load a file at the compile or at the output stage after
	 * it (MathDocument.ts convertPromise, Retries.ts handleRetriesFor), so a convert that stops so leaves nothing.
	 */
	conversion: function <T>(document: PageDocument, f: () => T): T {
		var conversion = converted.get(document) ?? new Conversion();
		converted.set(document, conversion);
		var id = {};
		maths.set(id, {start: Page.snapshot(document), slots: []});
		return conversion.during(function () {
			return attempt(document, id, f);
		});
	},

	/**
	 * Whether the math of the document being compiled is that of a convert (conversion): MathJax gives the item of a
	 * convert its metrics before the compile (MathDocument.ts convert), and those of a math of the page after it, from
	 * the container of the math (getMetrics of the output jax, common.ts).
	 */
	inConvert: function (document: PageDocument): boolean {
		return converted.get(document)?.inConvert === true;
	},

	/** Forgets Π of a document and its converts (the tests start each input from the first values). */
	reset: function (document: PageDocument): void {
		pages.delete(document.processed);
		converted.delete(document);
	}
};
