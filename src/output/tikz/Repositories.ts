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
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the successive removal of the spaces and the braces of an
 *    argument when the parts of a key item are read and when a value is passed to the code of a key.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import {TikzUtil, type UserText} from "../../util/tikz/TikzUtil.js";
import type {Degrees, MadeText} from "../../util/tikz/TikzUtil.js";
import {SHAPE_KEY_INITIAL_TEXTS} from "../../util/tikz/ShapeKeyDeclarations.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Color} from "../../util/tikz/Colors.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import type {NameKind} from "../../core/tikz/NameTable.js";
import type {TextExtents} from "./NodeShapes.js";

/** A written length or an empty value of a text size key. */
export type TextSizeValue = AST.Captured<AST.Expr | AST.Text<"">> | AST.WholeMacro<AST.Expr | AST.Text<"">>;
export type TextSizeReader = (value: TextSizeValue) => number | undefined;

/** A text extent resolved with the node's length reader and the box measured so far. */
export type TextExtentSetting = (read: TextSizeReader, box: TextExtents) => number | undefined;

/** The computed input of the text height and text depth keys (TextExtent of section 28). */
export type ComputedTextExtent = {readonly reading: "text-extent"; readonly evaluate: TextExtentSetting};

/** An argument of a code that TikZJax computed: its text only, as TikZ writes the value (CodeValue). */
export type MadeArgument = {readonly kind: "made"; readonly text: MadeText};

/**
 * An internally computed value of a key and its text, the argument where the code of the key is TeX code
 * (MadeArgument): a value of the AST of the rule of the key, an angle of TikZJax itself (Degrees, for the keys of
 * angles: KeyValueRow), or a computed text extent.
 */
export type MadeKeyValue<
	V extends AST.MadeValue | Degrees | ComputedTextExtent = AST.MadeValue | Degrees | ComputedTextExtent
> = MadeArgument & {readonly value: V};

/**
 * The arguments of the code of a key (\pgfkeysdef, \pgfkeysdefnargs, \pgfkeysdefargs): one argument #1, the value
 * (1 of KeyArguments, also .code n args with 1), a count of arguments #1…#n other than 1 (each an argument of TeX), or a
 * pattern of TeX that the value is matched against.
 */
export type KeyArgs = {kind: "one"} | {kind: "count"; count: number} | {kind: "pattern"; pattern: UserText};

/**
 * A part of the code of a style: its key list, used with #1, #2, … replaced by the arguments of the value (Style of
 * section 22; the code of a style is \pgfkeysalso{…} in pgfkeys, pgfkeys.code.tex 858).
 */
export interface WrittenCodePart<K extends "style" | "code"> {
	kind: K;
	written: AST.Text<UserText>;
}

/**
 * A part of the code of a key: TeX code, run as statements with #1, #2, … replaced by the arguments of the value, a
 * style, or a procedure of TikZJax (the effect of a built-in key, the codes that the handlers make), which reads the
 * value of the key in use.
 */
export type CodePart = WrittenCodePart<"code"> | WrittenCodePart<"style"> | AST.Native;

/**
 * The code of a key (P/.@cmd of pgfkeys): its parts, in order; .append code and .append style put parts after them
 * (pgfkeys.code.tex 815-869), and TeX code next to TeX code is one TeX code. Its arguments say how the value is split
 * into #1, #2, ….
 */
export interface KeyCode {
	parts: CodePart[];
	args: KeyArgs;
}

/**
 * A value given to a key as TeX code (V of ApplyKey, section 22: a text of the input, or a constant of TikZJax), which
 * a built-in key reads by its rule and a code of the user takes as it is. With a value that TikZJax computed (Made)
 * and Missing (AST.Missing), it is one of the kinds of the values given to a key, told by their field kind.
 */
export type KeyText = {readonly kind: "text"; readonly text: UserText; readonly span: AST.SourceSpan};

/** The value s given to a key as TeX code (KeyText). */
export function keyText(span: AST.SourceSpan): KeyText {
	return new AST.Text<UserText>(span);
}

/**
 * KeyPart(text): a part read as a delimited argument twice, the second time by \pgfkeys@spdef, with the white space at
 * its ends removed each time: the key and the value of an item of a key list (\pgfkeys@unpack#1=#2=, then
 * \pgfkeys@spdef: pgfkeys.code.tex 401-408, 539-548), the list of a coordinate system ((#2 cs:#3), then (#1) of the
 * macro of the system: tikz.code.tex 5274-5279, 4995-5016) and the name of an arrow tip (\pgfarrows@parser#1[, then
 * \pgfkeys@spdef: pgfcorearrows.code.tex 298-299). A key with a value only keeps this text (ValueKey).
 */
/** @spec KeyPart */
export function keyPart(range: AST.SourceSpan): AST.SourceSpan {
	/** @branch KeyPart[run] */
	// (Trim, Arg, Trim, Arg, each on the range that the one before gave: where the braces and the spaces are cut)
	return TikzUtil.argumentRange(TikzUtil.argumentRange(range.trim()).trim());
}

/**
 * CodeArgument(V): the value V of a key where the code of the key reads it, as the argument #1 of the code delimited by
 * \pgfeov (\pgfkeys@code#1\pgfeov and \pgfkeysdef, pgfkeys.code.tex 427, 680-682): a text loses one more level of
 * braces (Arg, the spaces kept); omitted, or a value that TikZJax computed (MadeKeyValue), it is kept. A key with a
 * value only has no code and keeps the text of the item (\pgfkeyslet, 438-445): ValueKey does not read it so.
 */
export function codeArgument(V: KeyText): KeyText;
export function codeArgument(V: KeyText | AST.Missing): KeyText | AST.Missing;
export function codeArgument<M extends MadeKeyValue>(V: KeyText | M | AST.Missing): KeyText | M | AST.Missing;
/** @spec CodeArgument */
export function codeArgument(V: KeyText | MadeKeyValue | AST.Missing): KeyText | MadeKeyValue | AST.Missing {
	/** @branch CodeArgument[run] */
	switch (V.kind) {
		case "text":
			/** @branch CodeArgument[case V: 文字] */
			return keyText(TikzUtil.argumentRange(V.span));
		default:
			/** @branch CodeArgument[case V: Missing か ⟨e⟩] */
			return V;
	}
}

/**
 * ItemValue(x): the text x given again as the value of an item P={x} of a key list, as TikZ passes a value on to
 * another key (.expanded, .evaluated, .list, TryUnder, PassOn, \tikzstyle, nodes and cells, .pic):
 * KeyPart of {x}, whose first level is the braces put around x, so the contents of x without its spaces when it is one
 * group (CodeArgument of Trim of x: the range of x is cut there, not made again); omitted, or a value that TikZJax
 * computed, it is kept.
 */
export function itemValue(x: KeyText): KeyText;
export function itemValue(x: KeyText | AST.Missing): KeyText | AST.Missing;
export function itemValue<M extends MadeKeyValue>(x: KeyText | M | AST.Missing): KeyText | M | AST.Missing;
/** @spec ItemValue */
export function itemValue(x: KeyText | MadeKeyValue | AST.Missing): KeyText | MadeKeyValue | AST.Missing {
	/** @branch ItemValue[run] */
	return x.kind === "text"
		? /** @branch ItemValue[if x が文字] */ codeArgument(keyText(x.span.trim()))
		: /** @branch ItemValue[else of if x が文字] */ x;
}

/** The record of a key (section 22 of the specification). */
export interface KeyRecord {
	// the code of the key (P/.@cmd); undefined if it has none (a key with a value only, or a built-in key)
	code: KeyCode | undefined;
	// the value stored by .initial (TeX code), or a value that TikZJax computed (Made, ⟪c⟫), whose text
	// \pgfkeysvalueof gives (MadeText)
	value: KeyText | MadeKeyValue | undefined;
	// the value used when the value is omitted (P/.@def), one of: the value of .default (TeX code), Missing (.default
	// without a value: the default \pgfkeysnovalue, pgfkeys.code.tex 884, which is none), a value required (.value
	// required: the default \pgfkeysvaluerequired, 885); undefined if none was given (the row of the key table decides)
	default: KeyText | AST.Missing | ValueRequired | undefined;
}

/** The default of a key that requires a value (.value required: \pgfkeysvaluerequired, pgfkeys.code.tex 885). */
export type ValueRequired = {readonly kind: "required"};

/**
 * The separators of the style use period of the number format, which are the initial ones too (pgfmathfloat.code.tex
 * 1036, 1047): the one source of the initial texts of their keys (KeyTable.builtinValueKeys) and of the style
 * (Keys.embeddedStyles).
 */
export const PERIOD_SEPARATORS = {decimal: ".", thousands: "{,}"} as const;

/**
 * A table of the keys, by their full names (Λ.K). The tables are not changed: a change makes a new
 * table, so that a copy of the local state shares the table until it is changed.
 */
export class KeyTable {
	// the keys built in TikZJax (its styles such as every edge and place; filled by TikzConfiguration)
	static embeddedKeyMap: Record<string, KeyRecord> = TikzUtil.emptyMap();

	// the built-in keys of TikZJax that PGF declares with .initial, with their initial texts (the keys that the shapes
	// read, from their declarations: SHAPE_KEY_INITIAL_TEXTS; pgfmoduledecorations.code.tex 57-58, tikz.code.tex
	// 286-302, 952-953, 1174, 4874-4877, 5060, tikzlibrarydecorations.code.tex 46-49,
	// pgflibrarydecorations.footprints.code.tex 13-19, pgflibrarydecorations.shapes.code.tex 17-22,
	// pgflibrarydecorations.text.code.tex 22, 26-27, tikzlibraryangles.code.tex 28-29, tikzlibraryshadows.code.tex 17-19,
	// tikzlibraryturtle.code.tex 19,
	// tikzlibrarytrees.code.tex 69, pgflibraryplothandlers.code.tex 509-512, pgflibraryplotmarks.code.tex 253-254,
	// tikzlibrarygraphs.code.tex 57, 63, 246-247, 1900-1902, 2073-2077, 2100-2101, 2310-2313, 2386), and those of the
	// graphs whose code puts the value as written in a macro (left anchor and right anchor,
	// 46-55, x and y, 1246-1252, V, 2388): such a key keeps the text of its value, as PGF keeps it in pgfk@key, besides
	// its effect (Builtin and StoreKeyValue of Keys.ts)
	static builtinValueKeys = {
		...SHAPE_KEY_INITIAL_TEXTS,
		"/pgf/decoration/start radius": "2.5pt",
		"/pgf/decoration/end radius": "2.5pt",
		"/pgf/decoration/pre": "lineto",
		"/pgf/decoration/post": "lineto",
		"/pgf/decoration/pre length": "0pt",
		"/pgf/decoration/post length": "0pt",
		"/pgf/decoration/foot length": "10pt",
		"/pgf/decoration/stride length": "30pt",
		"/pgf/decoration/foot sep": "4pt",
		"/pgf/decoration/foot angle": "10",
		"/pgf/decoration/foot of": "human",
		"/pgf/decoration/shape start width": "2.5pt",
		"/pgf/decoration/shape start height": "2.5pt",
		"/pgf/decoration/shape end width": "2.5pt",
		"/pgf/decoration/shape end height": "2.5pt",
		"/pgf/decoration/shape": "circle",
		"/pgf/decoration/anchor": "center",
		"/pgf/decoration/text align/align": "left",
		"/pgf/decoration/text align/left indent": "0pt",
		"/pgf/decoration/text align/right indent": "0pt",
		"/tikz/x radius": "0pt",
		"/tikz/y radius": "0pt",
		"/tikz/start angle": "",
		"/tikz/end angle": "",
		"/tikz/delta angle": "",
		"/tikz/name prefix": "",
		"/tikz/name suffix": "",
		"/tikz/node halign header": "",
		"/tikz/pics/setup code": "",
		"/tikz/pics/code": "",
		"/tikz/pics/background code": "",
		"/tikz/pics/foreground code": "",
		"/tikz/cs/solution": "1",
		"/tikz/angle eccentricity": ".6",
		"/tikz/angle radius": "5mm",
		"/tikz/shadow scale": "1",
		"/tikz/shadow xshift": "0pt",
		"/tikz/shadow yshift": "0pt",
		"/tikz/sibling angle": "20",
		"/tikz/turtle/distance": "1cm",
		"/pgf/bar width": "10pt",
		"/pgf/bar shift": "0pt",
		"/pgf/bar interval width": "1",
		"/pgf/bar interval shift": "0.5",
		"/pgf/text mark": "p",
		"/pgf/text mark style": "",
		// (the keys of the number format that are read where a number is printed: pgfmathfloat.code.tex 999-1004,
		// 1027-1035, 1047, 1060, 1064)
		"/pgf/number format/set decimal separator": PERIOD_SEPARATORS.decimal,
		"/pgf/number format/set thousands separator": PERIOD_SEPARATORS.thousands,
		"/pgf/number format/min exponent for 1000 sep": "0",
		"/pgf/number format/@dec sep mark": "",
		"/pgf/number format/@sci exponent mark": "",
		"/pgf/number format/sci generic/mantissa sep": "",
		"/pgf/number format/sci generic/exponent": "",
		"/pgf/number format/frac TeX": "\\frac",
		"/pgf/number format/frac denom": "",
		"/pgf/number format/frac shift": "4",
		"/tikz/graphs/default edge kind": "--",
		"/tikz/graphs/default edge operator": "matching and star",
		"/tikz/graphs/left anchor": "",
		"/tikz/graphs/right anchor": "",
		"/tikz/graphs/chain shift": "(1,0)",
		"/tikz/graphs/group shift": "(0,-1)",
		"/tikz/graphs/chain polar shift": "(0:1cm)",
		"/tikz/graphs/group polar shift": "(60:0)",
		"/tikz/graphs/radius": "1cm",
		"/tikz/graphs/phase": "90",
		"/tikz/graphs/wrap after": "0",
		"/tikz/graphs/x": "0",
		"/tikz/graphs/y": "0",
		"/tikz/graphs/V": "1",
		"/tikz/graphs/W": "1",
		"/tikz/graphs/butterfly/level": "1",
		"/tikz/graphs/butterfly/from": "target'",
		"/tikz/graphs/butterfly/to": "source'",
		"/tikz/graphs/placement/width": "0",
		"/tikz/graphs/placement/depth": "0",
		"/tikz/graphs/placement/local width": "0",
		"/tikz/graphs/placement/local depth": "0",
		"/tikz/graphs/placement/element count": "0",
		"/tikz/graphs/placement/chain count": "0",
		"/tikz/graphs/placement/level": "0"
	} as const satisfies Record<string, string>;

	/** Whether the key is a built-in key that keeps the text of its value (builtinValueKeys). */
	static isBuiltinValue(name: string): boolean {
		return TikzUtil.lookup(KeyTable.builtinValueKeys, name) !== undefined;
	}

	map: Record<string, KeyRecord>;

	constructor(map?: Record<string, KeyRecord>) {
		this.map = map || TikzUtil.emptyMap();
	}

	get(name: string): KeyRecord | undefined {
		var record = TikzUtil.lookup(this.map, name);
		if (record !== undefined) {
			return record;
		}
		return TikzUtil.lookup(KeyTable.embeddedKeyMap, name);
	}

	/** The table with the record of the key set. */
	set(name: string, record: KeyRecord): KeyTable {
		var map = TikzUtil.copyMap(this.map);
		map[name] = record;
		return new KeyTable(map);
	}
}

/**
 * A table of the colors, by their names (Λ.colors): the colors of xcolor, and the colorsthat TikZ
 * defines (\colorlet, \definecolor), which are the names set in it. Changed as KeyTable.
 */
export class ColorTable {
	map: Record<string, Color>;
	// the names that TikZ defines
	defined: Set<string>;

	constructor(map: Record<string, Color>, defined: Set<string> = new Set()) {
		this.map = map;
		this.defined = defined;
	}

	/**
	 * The colors at the start of the page: the base colors of xcolor, and the colors of the fadings, pgftransparent
	 * (black, pgfcoretransparency.code.tex 113) and transparent (\colorlet{transparent}{pgftransparent}, tikz.code.tex
	 * 587): the lightness of a fading is its opacity.
	 */
	static initial(): ColorTable {
		return new ColorTable(
			Object.assign(Colors.basicColors(), {"pgftransparent": Colors.gray(0), "transparent": Colors.gray(0)})
		);
	}

	get(name: string): Color | undefined {
		return TikzUtil.lookup(this.map, name);
	}

	/** Whether TikZ defines the name (\colorlet, \definecolor), not only xcolor. */
	isDefined(name: string): boolean {
		return this.defined.has(name);
	}

	/** The table with the color set (a color that TikZ defines). */
	set(name: string, color: Color): ColorTable {
		var map = TikzUtil.copyMap(this.map);
		map[name] = color;
		var defined = new Set(this.defined);
		defined.add(name);
		return new ColorTable(map, defined);
	}
}

/**
 * A table of the page whose entries are declared by name globally (Π.fadings, Π.patterns, Π.randomLists): the Lookup
 * of its table of names of a kind (table) and Define(name, entry); a copy of it is put back at the start of a math
 * (snapshot, restore), and a picture evaluated again as it was at its place sees the entries of then (within).
 */
export class PageRepository<S> {
	// a map that is never changed: define, restore and within, the members of the repository, set a new one
	readonly entries: ReadonlyMap<string, S>;
	// (the rows are the entries at the time of the lookup)
	readonly table: NameTable<S>;

	constructor(kind: NameKind, entries: Iterable<[string, S]>) {
		this.entries = new Map(entries);
		this.table = new NameTable<S>(kind, {get: (name) => this.entries.get(name)});
	}

	/** The entry of the name, or undefined. */
	entry(name: string): S | undefined {
		return this.entries.get(name);
	}

	define(name: string, entry: S): void {
		Object.assign(this, {entries: new Map(this.entries).set(name, entry)});
	}

	/** The entries of now, to evaluate a picture again in the state of now (within), or to put them back (restore). */
	snapshot(): ReadonlyMap<string, S> {
		return this.entries;
	}

	/** The entries ← a snapshot (Page.restore). */
	restore(entries: ReadonlyMap<string, S>): void {
		Object.assign(this, {entries: entries});
	}

	/** f, with the entries of a snapshot; the entries of now are put back after it. */
	within<T>(entries: ReadonlyMap<string, S>, f: () => T): T {
		var self = this;
		return TikzUtil.withFields<{entries: ReadonlyMap<string, S>}, T>(
			this,
			function (c) {
				Object.assign(self, c);
			},
			{entries: entries},
			f
		);
	}
}

/**
 * Π.randomLists: the random lists of \pgfmathdeclarerandomlist by their names, each the texts of its items as written
 * (declared globally: \gdef and \xdef, pgfmathfunctions.random.code.tex 215-234). Lookup(name): a name that no list has
 * is UnknownName, as \pgfmathrandomitem stops (Unknown random list, 242-246).
 */
export class RandomListRepository extends PageRepository<readonly AST.Tokens[]> {
	constructor() {
		super("random list", []);
	}
}

/**
 * Π.libs: the names of the libraries of TikZ loaded by \usetikzlibrary (TikZ marks them loaded globally: \global\let,
 * tikz.code.tex 5573).
 */
export class LibraryRepository {
	libraries: Set<string>;

	constructor() {
		this.libraries = new Set();
	}

	/** The libraries loaded now, and the libraries ← a copy of such a snapshot (Page.snapshot, Page.restore). */
	snapshot(): Set<string> {
		return new Set(this.libraries);
	}
	restore(libraries: Set<string>): void {
		this.libraries = new Set(libraries);
	}

	/**
	 * Load(name): adds the library of TikZ and the libraries of TikZ at the head of its file, and returns the names
	 * newly added, each before the libraries that it loads (UseLibrary of the specification).
	 */
	/** @spec Load */
	load(name: string): string[] {
		/** @branch Load[run] */
		if (this.libraries.has(name)) {
			/** @branch Load[if n ∈ Π.libs] */
			return [];
		}
		this.libraries.add(name);
		var loaded = [name];
		(libraryNeeds[name] || []).forEach(function (this: LibraryRepository, n: string) {
			loaded = loaded.concat(this.load(n));
		}, this);
		return loaded;
	}
}

/**
 * The libraries of PGF that \usetikzlibrary{<name>} loads: for a library of TikZ, those of the \usepgflibrary at the
 * head of its file tikzlibrary<name>.code.tex (in frontendlayer/tikz/libraries, its folders, and graphdrawing/tex);
 * for a name without a library of TikZ (a file pgflibrary<name>.code.tex only), the library of PGF of the name
 * (\use@@tikzlibrary, tikz.code.tex 5580-5583).
 */
export const tikzPgfLoads: {readonly [name: string]: readonly string[]} = {
	// (the libraries of TikZ)
	"arrows": ["arrows"],
	"circuits.ee": ["shapes.gates.ee"],
	"circuits.ee.IEC": ["shapes.gates.ee.IEC"],
	"circuits.logic.IEC": ["shapes.gates.logic.IEC"],
	"circuits.logic.US": ["shapes.gates.logic.US"],
	"datavisualization.barcharts": ["datavisualization.barcharts"],
	"datavisualization.formats.functions": ["datavisualization.formats.functions"],
	"datavisualization.polar": ["datavisualization.polar"],
	"decorations.footprints": ["decorations.footprints"],
	"decorations.fractals": ["decorations.fractals"],
	"decorations.markings": ["decorations.markings"],
	"decorations.pathmorphing": ["decorations.pathmorphing"],
	"decorations.pathreplacing": ["decorations.pathreplacing"],
	"decorations.shapes": ["decorations.shapes"],
	"decorations.text": ["decorations.text"],
	"fadings": ["fadings"],
	"fixedpointarithmetic": ["fixedpointarithmetic"],
	"fpu": ["fpu"],
	"graphdrawing": ["graphdrawing"],
	"graphdrawing.evolving": ["graphdrawing"],
	"intersections": ["intersections"],
	"lindenmayersystems": ["lindenmayersystems"],
	"patterns": ["patterns"],
	"patterns.meta": ["patterns.meta"],
	"plothandlers": ["plothandlers"],
	"plotmarks": ["plotmarks"],
	"shadings": ["shadings"],
	"shapes.arrows": ["shapes.arrows"],
	"shapes.callouts": ["shapes.callouts"],
	"shapes.gates.logic.IEC": ["shapes.gates.logic.IEC"],
	"shapes.gates.logic.US": ["shapes.gates.logic.US"],
	"shapes.geometric": ["shapes.geometric"],
	"shapes.misc": ["shapes.misc"],
	"shapes.multipart": ["shapes.multipart"],
	"shapes.symbols": ["shapes.symbols"],
	"svg.path": ["svg.path"],
	// (the names without a library of TikZ)
	"arrows.meta": ["arrows.meta"],
	"arrows.spaced": ["arrows.spaced"],
	"curvilinear": ["curvilinear"],
	"graphdrawing.circular": ["graphdrawing.circular"],
	"graphdrawing.examples": ["graphdrawing.examples"],
	"graphdrawing.force": ["graphdrawing.force"],
	"graphdrawing.layered": ["graphdrawing.layered"],
	"graphdrawing.trees": ["graphdrawing.trees"],
	"luamath": ["luamath"],
	"profiler": ["profiler"],
	"shapes.gates.ee": ["shapes.gates.ee"],
	"shapes.gates.ee.IEC": ["shapes.gates.ee.IEC"],
	"shapes.gates.logic": ["shapes.gates.logic"],
	"timelines": ["timelines"]
};

/**
 * The libraries of PGF that a library of PGF loads with \usepgflibrary (the head of each pgflibrary<name>.code.tex of
 * libraries, its folders, and graphdrawing/tex).
 */
export const pgfLibraryNeeds: {readonly [name: string]: readonly string[]} = {
	"arrows.spaced": ["arrows"],
	"graphdrawing.examples": ["graphdrawing"],
	"graphdrawing.force": ["graphdrawing"],
	"graphdrawing.layered": ["graphdrawing"],
	"graphdrawing.trees": ["graphdrawing", "graphdrawing.layered"],
	"intersections": ["fpu"],
	"shapes": ["shapes.geometric", "shapes.misc", "shapes.symbols"],
	"shapes.callouts": ["shapes.symbols"],
	"shapes.gates.logic.IEC": ["shapes.gates.logic"],
	"shapes.gates.logic.US": ["shapes.gates.logic"],
	"snakes": ["decorations.pathmorphing", "decorations.pathreplacing", "decorations.shapes"]
};

/**
 * The TikZ libraries that a TikZ library loads with \usetikzlibrary (the head of each tikzlibrary<name>.code.tex of
 * frontendlayer/tikz/libraries and its folders).
 */
const libraryNeeds: {[name: string]: string[]} = {
	"automata": ["shapes.multipart"],
	"chains": ["positioning"],
	"circuits": ["calc", "decorations.markings"],
	"circuits.ee": ["circuits"],
	"circuits.ee.IEC": ["arrows", "circuits.ee"],
	"circuits.logic": ["circuits"],
	"circuits.logic.CDH": ["circuits.logic.US"],
	"circuits.logic.IEC": ["circuits.logic"],
	"circuits.logic.US": ["circuits.logic"],
	"datavisualization": ["backgrounds"],
	"datavisualization.3d": ["datavisualization"],
	"datavisualization.barcharts": ["datavisualization"],
	"datavisualization.formats.functions": ["datavisualization"],
	"datavisualization.polar": ["datavisualization"],
	"datavisualization.sparklines": ["datavisualization"],
	"decorations.footprints": ["decorations"],
	"decorations.fractals": ["decorations"],
	"decorations.markings": ["decorations"],
	"decorations.pathmorphing": ["decorations"],
	"decorations.pathreplacing": ["decorations"],
	"decorations.shapes": ["decorations"],
	"decorations.text": ["decorations"],
	"er": ["shapes.geometric"],
	"graphs.standard": ["graphs"],
	"math": ["fpu"],
	"mindmap": ["trees", "decorations"],
	"shadows": ["fadings"],
	"shapes": [
		"shapes.geometric",
		"shapes.misc",
		"shapes.symbols",
		"shapes.arrows",
		"shapes.callouts",
		"shapes.multipart"
	],
	"snakes": ["decorations.pathmorphing", "decorations.pathreplacing", "decorations.shapes"]
};
