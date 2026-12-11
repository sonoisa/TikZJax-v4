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

// Typeset of the specification (section 19, "文字を組む手順"): the texts of the nodes are typeset by MathJax
// while the picture is evaluated (where MathJax reads the picture), each read with TikZJax's own parse options
// (TextOptions) and filtered by the postFilters of the TeX input jax, and measured by its output jax.

import TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import type ParseOptions from "@mathjax/src/js/input/tex/ParseOptions.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import {TextNode, AbstractMmlTokenNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {MathItem} from "@mathjax/src/js/core/MathItem.js";
import type {MathDocument} from "@mathjax/src/js/core/MathDocument.js";
import {error, illegalState, limited, reportMacroProblem, unusable} from "../../core/tikz/TikzError.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import type {FontShape, FontState} from "../../util/tikz/TikzConstants.js";
import {Colors} from "../../util/tikz/Colors.js";
import {TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import {length2em} from "@mathjax/src/js/util/lengths.js";
import {MapHandler} from "@mathjax/src/js/input/tex/MapHandler.js";
import BaseMethods from "@mathjax/src/js/input/tex/base/BaseMethods.js";
import {HandlerType} from "@mathjax/src/js/input/tex/HandlerTypes.js";
import type {Macro} from "@mathjax/src/js/input/tex/Token.js";
import {CommandMap} from "@mathjax/src/js/input/tex/TokenMap.js";
import type {TokenMap} from "@mathjax/src/js/input/tex/TokenMap.js";
import type {ParseResult} from "@mathjax/src/js/input/tex/Types.js";
import {TexConstant} from "@mathjax/src/js/input/tex/TexConstants.js";
import type {TextParser} from "@mathjax/src/js/input/tex/textmacros/TextParser.js";
import {definitionRules} from "../../input/tikz/TikzParser.js";
import type {Parser} from "../../fp/Parsers.js";
import {Work} from "../../fp/Work.js";
import {lexTeX, readSource, scan, tokensEnd} from "../../input/tikz/TexInput.js";
import type {AST, TextTikzCommand} from "../../input/tikz/TikzNodes.js";
import {TikzMmlNode} from "./TikzMmlNodes.js";
import {isTextParser, TextMathReader, textReaderClass, useTextReaderHooks} from "./MathJaxClasses.js";
import type {MathReading} from "./MathJaxClasses.js";
import {createLineMeasurer} from "./MeasureText.js";
import {PageNames} from "./PageNames.js";
import {withTextOptions} from "./TextOptions.js";
import type {TextOptions} from "./TextOptions.js";
import {Page} from "./Page.js";
import type {PageState} from "./Page.js";
import {PlaceChain} from "./PlaceChain.js";
import type {TextExtents} from "./NodeShapes.js";
import type {EnvList} from "@mathjax/src/js/input/tex/StackItem.js";
import {normalFont} from "./Env.js";
import {openMeaningText} from "./MeaningText.js";
import type {MeaningText} from "./MeaningText.js";
import type {Env, Font, Meaning, MeaningContext} from "./Env.js";
import type {ForegroundColor} from "../../util/tikz/Colors.js";
import NodeUtil from "@mathjax/src/js/input/tex/NodeUtil.js";

/** The argument of the filters of the TeX input jax. */
export interface FilterData {
	math: MathItem<unknown, unknown, unknown>;
	document: MathDocument<unknown, unknown, unknown>;
	data: ParseOptions;
}

/**
 * The type of TikZJax's postFilter of the TeX input jax (tikzPostFilter): the one function of TikZJax that changes
 * the MathML that MathJax made and the data of the parse options, as MathJax's own postFilters do.
 */
export type TikzPostFilter = (data: FilterData) => void;

/**
 * A field of an env of MathJax (EnvProp: any of the values of an env) that holds a number: the size that \large …
 * set in the math mode (size, BaseMethods.SetSize) and in the text mode of textmacros (mathsize), and the number of
 * the start of a reader of a text of a node (READER); undefined for none.
 */
function envNumber(env: EnvList, name: "size" | "mathsize" | typeof READER): number | undefined {
	var v = env[name];
	return typeof v === "number" ? v : undefined;
}

/**
 * A field of an env of MathJax that holds a text: the variant and the color that textmacros gives to the text
 * (mathvariant, mathcolor); undefined for none.
 */
function envText(env: EnvList, name: "mathvariant" | "mathcolor"): string | undefined {
	var v = env[name];
	return typeof v === "string" ? v : undefined;
}

// the axes of the font that the declarations set in the text mode, by the env of the group where they set them (the
// variant does not keep them, as tt has neither bold nor italic; TextCommands.textFont reads them over PlaceChain)
const declaredFonts = new WeakMap<EnvList, FontShape>();

/** The state of the text mode at the end of a text: its font, its size (of the text mode) and its color. */
export interface TextState extends FontState {
	color: string | undefined;
}

/**
 * NodeTextReading of the specification (section 19): a text of a node being read. The part being read (the code
 * before its text, its text and the code after it: TextBox gives them apart, and none has anything of TikZJax), with
 * the state where the reading of its text starts, and the part that a \nodepart in it starts after it; how its places
 * are evaluated; and its readers (each a reader of the text mode on a code, a line, the scope of a color or the text of
 * a box), each with its start, from which it gets its state. Every parser of the text finds it by its parse options
 * (readingOf).
 */
export class NodeTextReading {
	/** The starts of the readers of the text, by the number that the env of each reader has (READER). */
	readonly readers: ReaderStart[] = [];
	/**
	 * The reader at the end of the input of the code before the text of the part, which reads the rest of the part at
	 * the end of its input (its text, if no command took it, and the code after it): that of the code before the text,
	 * or that of the scope of a \color that reaches its end (ColorCommand).
	 */
	rest: ReaderStart | undefined = undefined;
	/** The part being read. */
	part: ReadingPart;
	activeInput?: NativeInput;
	/** The part that a \nodepart of the part being read starts after it (TextCommands.nodePart), undefined for none. */
	next: PartBreak | undefined = undefined;
	// the top level of the line of the text being read (of the text with text width: its paragraph) (withLine)
	private current: TextLine | undefined = undefined;

	/**
	 * @param first the first part (text) and its text as written
	 * @param mathjax the names of the picture, noted where the text starts and where it defines them (MathjaxNames)
	 */
	constructor(
		first: NodeTextPart,
		body: AST.SourceSpan,
		readonly evaluation: TextEvaluation,
		readonly mathjax: MathjaxNames
	) {
		this.part = {input: first, body: body, start: undefined};
	}

	/** The form of the lines of the part being read. */
	get form(): LineForm {
		return this.part.input.form;
	}

	/** The font of the text of the part being read. */
	get font(): Font {
		return this.part.input.font;
	}

	/**
	 * The top level of the line of the text being read (BodyArgument: of the paragraph, with text width); undefined
	 * before and after the text of the part.
	 */
	get line(): TextLine | undefined {
		return this.current;
	}

	/** f, while line is the line of the text being read (BodyArgument). */
	withLine<T>(line: TextLine | undefined, f: () => T): T {
		var self = this;
		return TikzUtil.withFields<{current: TextLine | undefined}, T>(
			{current: this.current},
			function (c) {
				Object.assign(self, c);
			},
			{current: line},
			f
		);
	}

	/**
	 * Whether a \nodepart of the part being read starts a part after it: then the part being read is that part, whose
	 * state and codes the evaluation gives (PartState and PartCodes of section 28).
	 */
	/** @spec NextPart */
	nextPart(): boolean {
		/** @branch NextPart[run] */
		var next = this.next;
		if (next === undefined) {
			/** @branch NextPart[if R の次の部分 = ⊥] */
			return false;
		}
		this.next = undefined;
		this.part = {input: this.evaluation.part(next.name, next.options), body: next.body, start: undefined};
		return true;
	}
}

/** A part of a text of a node being read (NodeTextReading): what TextBox gives of it, its text, and the state where its text starts. */
interface ReadingPart {
	readonly input: NodeTextPart;
	readonly body: AST.SourceSpan;
	start: PartStart | undefined;
}

/** What a \nodepart[o]{n} leaves (TextCommands.nodePart): the name n and the options o of the next part, and its text (the rest of the text). */
interface PartBreak {
	readonly name: string;
	readonly options: AST.SourceSpan | undefined;
	readonly body: AST.SourceSpan;
}

/** The state where a reader of a text of a node starts: the env, the axes of the font (else those of the env), the state of TikZ. */
interface PartStart {
	readonly env: EnvList;
	readonly font: FontShape | undefined;
	readonly state: Env | undefined;
}

/**
 * A reader of a text of a node (NodeTextReading): the state where it starts, the line of the text whose top level it
 * reads (the reader of the line, or that of the scope of a \color at the top level of one, to its end), whether it
 * reads the rest of the text at the end of its input (NodeTextReading.rest), the reader, once it reads, and, for a
 * reader of a math (TextMathReader), what it does where it reads the end of its math (MathReading, which it gives at
 * its start), and, for the reader of a math that the text opens (TextMath), or of the scope of a \color to its end, the
 * end of that math.
 */
interface ReaderStart {
	readonly start: PartStart;
	readonly line: TextLine | undefined;
	readonly rest: boolean;
	reader: TexParser | undefined;
	ending: MathReading | undefined;
	readonly math?: MathEnd;
}

/**
 * The end of a math that the text of a node opens (TextMath): its delimiter ($, \), \], $$), and the input that the
 * reader that reads it leaves after it, once it has read it (undefined before: the math is not ended).
 */
interface MathEnd {
	readonly close: string;
	left: AST.SourceSpan | undefined;
}

/** A line of a text without text width (BodyArgument): the input of the next line, which its reader leaves at its \\. */
interface TextLine {
	next: AST.SourceSpan | undefined;
}

// the field of the env of a reader of a text of a node that holds the number of its start (NodeTextReading.readers)
const READER = "tikzjaxReader";

// the text of a node being read, by the parse options that read it (its TextOptions and their text mode): every parser
// of the text, at any depth, has one of them as its configuration (Typeset sets it for the time of the text)
const readings = new WeakMap<ParseOptions, NodeTextReading>();

/** The text of a node that the parser reads, undefined outside one (the math of the page). */
export function readingOf(parser: {readonly configuration: ParseOptions}): NodeTextReading | undefined {
	return readings.get(parser.configuration);
}

/** The start of the reader p of a text of a node (readText), undefined for another parser (one that MathJax made in it). */
function readerStartOf(parser: TexParser, reading: NodeTextReading): ReaderStart | undefined {
	var n = envNumber(parser.stack.env, READER);
	var start = n === undefined ? undefined : reading.readers[n];
	return start?.reader === parser ? start : undefined;
}

/**
 * The evaluation of the places of a text of a node, which MathJax reads on the state of the text (TextBox of the
 * specification): the state at its start, the part that a \nodepart[o]{n} starts (its state and codes: PartState and
 * PartCodes of section 28), and the procedures of the picture on the state of a place, which the
 * parser of MathJax keeps in its env, local to the groups of the text (Page.at, Page.setAt): a TikZ command of the text
 * (a picture, \tikzset …) with the font of its place, the value of a color argument of a color command (TextColor),
 * the meaning of a name in the
 * state of a place (ResolveMeaning, for TextMeaning), the steps of PictureMacros (RegisterText, MacroArguments, and
 * the text that a meaning gives, run in the drawing context of the picture on the state of a place, as the color and
 * the definitions of a text are, with the names looked up by meaning, TextMeaning: Γ.meaning), the text of the date
 * of the day of a calendar of
 * a place for a form of \% (section 36), and a definition (\def, \edef, \let, \newcommand, \renewcommand: the
 * statement, evaluated as in the picture, local to the text, the names looked up by meaning (TextMeaning); undefined
 * for a \let of a name without a meaning of the picture, which is MathJax's: MathJax reads it).
 */
export interface TextEvaluation {
	readonly start: Env;
	part(name: string, options: AST.SourceSpan | undefined): NodeTextPart;
	command(command: TextTikzCommand, node: TikzMmlNode, state: Env, font: Font): Env;
	color(P: string, m: UserText | undefined, c: UserText, state: Env): ForegroundColor;
	keyColor(state: Env): ForegroundColor | undefined;
	meaning(state: Env, n: string): Meaning | undefined;
	registerText(state: Env, g: Meaning): string;
	macroArguments(n: string, m: Meaning, t: UserText): {args: UserText[]; rest: UserText; omitted: boolean};
	inContext<T>(state: Env, meaning: (n: string) => Meaning | undefined, run: (context: MeaningContext) => T): T;
	dateText(state: Env, form: string): string | undefined;
	define(state: Env, stmt: AST.Def | AST.Let, meaning: (n: string) => Meaning | undefined): Env | undefined;
}

/** The end of a line of a text (a property of the line break that TextCommands.lineBreak puts): the d of its \\[d]. */
interface LineEnd {
	extra: UserText | undefined;
}

// the nodes of the MathML of a text that TikZJax makes: the line breaks of the user (\\, with their ends), and the
// displays (TextCommands.lineBreak and display)
const lineEnds = new WeakMap<MmlNode, LineEnd>();
const displays = new WeakSet<MmlNode>();
// the ends of the parts of a text that a \nodepart ends (TextCommands.nodePart), before which the spaces are taken out
const partEnds = new WeakSet<MmlNode>();
// the texts of the parts (BodyArgument), apart from the codes before and after them (Lines)
const partTexts = new WeakSet<MmlNode>();

/** The natural extents of an hbox, given those of its contents relative to its baseline. */
/** @spec HBoxExtents */
export function hboxExtents(contents: readonly TextExtents[]): TextExtents {
	let h = 0;
	let d = 0;
	// (the greatest as dimensions, as TeX sets the box)
	for (const item of contents) {
		h = TikzUtil.maxDimension(h, item.h);
		d = TikzUtil.maxDimension(d, item.d);
	}
	return {h, d};
}

/** A typeset text: its MathML node, its id, and its natural box size (pt). */
export interface TypesetText extends TextExtents {
	mml: MmlNode;
	id: number;
	w: number;
}

/**
 * A typeset line of a text: whether it is a display, and the \\[d] that ends it: d, and the size of the text mode
 * there (the em of d); or the code before or after the text of its part, out of its lines (code: Lines).
 */
export interface TypesetLine extends TypesetText {
	display: boolean;
	extra: UserText | undefined;
	size: number | undefined;
	code: PartCode | undefined;
}

/**
 * A typeset text of a node (Typeset): its parts, each with its lines and its text as written from its start (to the end
 * of the whole text: the \nodepart that ends it and the parts after it are in it), and the data-latex of the whole text.
 */
export interface TypesetLines {
	parts: {part: NodeTextPart; body: string; lines: TypesetLine[]}[];
	latex: string | undefined;
}

// the declarations of the fonts and the axes of the font of LaTeX that they set (section 19): those of LaTeX set one
// axis, and the commands \bf, \it, \rm, \sf, \tt (of LaTeX 2.09, which MathJax has) set all of them
const fontDeclarationTable: Record<string, Partial<FontShape>> = {
	bfseries: {series: "bf"},
	mdseries: {series: "md"},
	itshape: {shape: "it"},
	slshape: {shape: "sl"},
	scshape: {shape: "sc"},
	upshape: {shape: "up"},
	rmfamily: {family: "rm"},
	sffamily: {family: "sf"},
	ttfamily: {family: "tt"},
	normalfont: normalFont,
	rm: normalFont,
	bf: {...normalFont, series: "bf"},
	it: {...normalFont, shape: "it"},
	sf: {...normalFont, family: "sf"},
	tt: {...normalFont, family: "tt"}
};

/** The declarations of the fonts (TikzConfiguration registers those that the text mode of MathJax does not have). */
export const fontDeclarations = Object.keys(fontDeclarationTable);

// the text commands of the fonts of LaTeX and their declarations (\textbf{…} is {\bfseries …}: latex.ltx,
// \DeclareTextFontCommand); \emph changes the shape (up and it)
const textFontCommandTable: Record<string, string> = {
	textbf: "bfseries",
	textmd: "mdseries",
	textit: "itshape",
	textsl: "slshape",
	textsc: "scshape",
	textup: "upshape",
	textrm: "rmfamily",
	textsf: "sffamily",
	texttt: "ttfamily",
	textnormal: "normalfont",
	emph: ""
};
export const textFontCommands = Object.keys(textFontCommandTable);

/**
 * The color commands of a node text that TikZJax reads (ColorCommand), with their arguments as the color package of
 * MathJax reads them (ColorMethods.ts Color, TextColor, ColorBox, FColorBox): the foreground color (f: the color of the
 * text, after its optional [model]), a color of a box (c, after its optional [model]; the second model of \fcolorbox is
 * the first by default) or a text (t). The colors of the cells of a table (\cellcolor, \rowcolor, \columncolor of
 * colortbl) are MathJax's: they need the parser that holds the table (section 39, policy-table-colors).
 */
const colorCommandArguments: Record<string, ("f" | "c" | "t")[]> = {
	color: ["f"],
	textcolor: ["f", "t"],
	colorbox: ["c", "t"],
	fcolorbox: ["c", "c", "t"]
};
export const colorCommands = Object.keys(colorCommandArguments);

/**
 * How a text of a node has lines (TextBox): a paragraph, with text width (one paragraph of TeX, one group), or each
 * line a group of its own otherwise (\tikz@start@align, tikz.code.tex 4231-4241; without align too, as with
 * align=left, as the owner decided: section 38, issue-node-line-break).
 */
export interface LineForm {
	readonly paragraph: boolean;
}

/**
 * The data-latex of a typeset text: that of the code that the user wrote (a text of a node); none; or the text of a
 * decoration that draws it piece by piece (text along path, text effects along path), as it is written where the
 * decoration has it, which the text of the piece that has it holds, and the elements in it do not (section 32,
 * DecorationTextLatex).
 */
export type TextLatex = "as written" | "none" | {decoration: AST.SourceSpan};

/**
 * The variant of MathJax of a font: that of the command of the text mode for a font that it has (\it, \bf, \sf,
 * \tt, \rm), and that of the combination of the series and the shape otherwise (the slanted shape is shown italic,
 * and the small capitals upright; the typewriter has neither bold nor italic in MathJax).
 */
function variantOf(f: FontShape): string {
	var italic = f.shape === "it" || f.shape === "sl",
		bold = f.series === "bf";
	if (f.family === "tt") {
		return textVariant("tt");
	}
	if (f.family === "sf") {
		return bold
			? italic
				? TexConstant.Variant.SANSSERIFBOLDITALIC
				: TexConstant.Variant.BOLDSANSSERIF
			: italic
				? TexConstant.Variant.SANSSERIFITALIC
				: textVariant("sf");
	}
	return bold
		? italic
			? TexConstant.Variant.BOLDITALIC
			: textVariant("bf")
		: italic
			? textVariant("it")
			: textVariant("rm");
}

/**
 * A command of a table of the TeX input of MathJax, by its name: MathJax gives a table as a TokenMap (MapHandler,
 * SubHandler.applicable), of which a CommandMap looks a command up; undefined for none.
 */
function commandIn(map: TokenMap | null, name: string): Macro | undefined {
	return map instanceof CommandMap ? map.lookup(name) : undefined;
}

/**
 * The packages of the text mode of textmacros, as the option textmacros.packages of the math gives them (an option of
 * MathJax, any value; textmacros reads it to make its text mode: TextMacrosConfiguration.ts 130); none without it.
 */
function textModePackages(options: ParseOptions): readonly unknown[] {
	var textmacros: unknown = options.options["textmacros"];
	var packages: unknown =
		typeof textmacros === "object" && textmacros !== null && "packages" in textmacros ? textmacros.packages : undefined;
	return Array.isArray(packages) ? packages : [];
}

/** A command of the table of the TeX input of MathJax of the name table, by its name (commandIn). */
function mapCommand(table: string, name: string): Macro | undefined {
	return commandIn(MapHandler.getMap(table), name);
}

/** The variant that a command of the text mode of MathJax (\it …) sets: its argument. */
function textVariant(name: string): string {
	return String(mapCommand("text-macros", name)?.args[0]);
}

/** The axes of the font of a variant of MathJax (the font of a text with this variant). */
function fontOfVariant(variant: string | undefined): FontShape {
	var fonts: FontShape[] = [];
	["rm", "sf", "tt"].forEach(function (family) {
		["md", "bf"].forEach(function (series) {
			["up", "it"].forEach(function (shape) {
				fonts.push({family: family, series: series, shape: shape});
			});
		});
	});
	return variant === undefined
		? normalFont
		: (fonts.find(function (f) {
				return variantOf(f) === variant;
			}) ?? normalFont);
}

/** The font with a declaration applied (\bfseries …), or undefined for a command that is not a declaration. */
function declare(f: FontShape, name: string): FontShape | undefined {
	var d = TikzUtil.lookup(fontDeclarationTable, name);
	return d === undefined ? undefined : {...f, ...d};
}

/**
 * The name of a size of the text mode (env.mathsize, table "text-macros") or of the math mode (env.size, table
 * "macros"): the command of the table of that mode that sets it (the sizes of the text mode are not all those of the
 * math mode: huge is 1.73 there and 1.728 in the math mode).
 */
function sizeName(table: "text-macros" | "macros", factor: number): string | undefined {
	return Object.keys(TikzConstants.fontSizes).find(function (name) {
		return mapCommand(table, name)?.args[0] === factor;
	});
}

/** The packages of MathJax with which the texts of the nodes are read (section 39, policy-textmacros). */
export const usedPackages = ["textmacros", "color"];
/**
 * The package of the text mode of textmacros that has the commands of TikZJax in the text mode (TikzConfiguration.ts):
 * the option textmacros.packages has it (section 39, policy-textmacros).
 */
export const TIKZ_TEXT_PACKAGE = "tikz-text";
// the data-latex of the whole text of a node: \text{…} of the text as written (section 39, policy-data-latex)
const textCommand = "\\text{";
// the CSS value of the current color (currentColor): the color of the text where it is drawn, which the texts of the
// nodes are read with (env color, which \rule takes too), and which MathJax gives the color commands (Foreground)
const CURRENT = Colors.css(Colors.current, "table").value;

/**
 * A part of a text of a node as TextBox gives it Typeset (PartState and PartCodes of section 28): its name, the code
 * before its text (that of the node font of the node, then of font and execute at begin node), the code after it
 * (execute at end node), the font of the node before the declarations of font, from which the code before the text is
 * read (font={P\bfseries} leaves P in it), the font of its text (with them: the font of the TikZ commands in it), the
 * form of its lines, and the state where it starts (the state of the text with every <name> node part and the options
 * of the part). Each code is what the user wrote: TikZJax puts nothing of its own in them. The color of the key text is
 * read in the state of the part (TextEvaluation.keyColor), where the part and where its text start.
 */
export interface NodeTextPart {
	readonly name: string;
	readonly before: AST.SourceSpan;
	readonly after: AST.SourceSpan;
	readonly start: Font;
	readonly font: Font;
	readonly form: LineForm;
	readonly state: Env;
}

/**
 * The start of a reader of a text of a node, of the text mode (NodeTextReader) or of a math (TextMathReader): the start
 * that its env names in the reading (ReaderStart) is its, with its font and its state of TikZ, and, for a reader of a
 * math, what it does at the end of its math (MathEnd); a reader of the rest is the reader of the rest of the reading.
 */
function startReader(reader: TexParser, math?: MathReading): void {
	var reading = readingOf(reader),
		n = envNumber(reader.stack.env, READER);
	var start = reading !== undefined && n !== undefined ? reading.readers[n] : undefined;
	if (reading === undefined || start === undefined) {
		throw illegalState("a reader of a text of a node starts without its start in the reading");
	}
	start.reader = reader;
	start.ending = math;
	if (start.start.font !== undefined) {
		declaredFonts.set(reader.stack.env, start.start.font);
	}
	if (start.start.state !== undefined) {
		Page.setAt(reader, start.start.state);
	}
	if (start.rest) {
		reading.rest = start;
	}
}

/**
 * How the readers of the texts of the nodes read (the classes of MathJaxClasses.ts, textReaderClass and
 * TextMathReader): a reader starts as its start in the reading says (startReader), gives the text of the node to a command at the end of the code before it
 * that reads a text argument by the public readers of MathJax (ParseArg, ParseTextArg: BodyArgument), and, as the reader
 * at the end of the code before the text, of the text mode or of a math that that code opened (TextMath), reads the rest
 * of the part at the end of its input (ReadPartRest).
 */
useTextReaderHooks({
	start: startReader,
	end: function (reader: TexParser): boolean {
		var reading = readingOf(reader);
		var start = reading === undefined ? undefined : readerStartOf(reader, reading);
		// (a reader of a math that has read the end of its math stops there: MathEnd)
		return reading !== undefined && start !== undefined && reading.rest === start && start.math?.left === undefined
			? readPartRest(reader, reading)
			: false;
	},
	textArgument: function (reader: TextParser, env: EnvList): MmlNode | undefined {
		return bodyArgument(reader, env, undefined, Page.at(reader));
	}
});

/**
 * ReadPartRest(p) (section 19): the reader p at the end of the input of the code before the text of the part being read (the
 * reader of the rest of the reading), of the text mode or of a math, reads the rest of the part: the text that no command
 * took (BodyArgument), as a group, then the code after the text, as the rest of its own input, in its state at the end of
 * the code before it (TikZ reads the code before the text, the text in \bgroup … \egroup and the code after it as one
 * list of tokens, tikz.code.tex 3884-3925): a math that the code before the text opens goes on through the text into the
 * code after it, to its end there (TextMath), and the code after the text is in the color of the key text, as the code
 * before it, or in the color that that code declared to its end (the reader is that of its scope: section 38,
 * issue-end-code-color). It is outside the lines of the text, as the code before the text (a \\ there breaks no line:
 * lineBreak). TikZJax puts no code of its own in the input. Whether p reads on (there is a code after the text).
 */
/** @spec ReadPartRest */
function readPartRest(reader: TexParser, reading: NodeTextReading): boolean {
	// (the readers of the rest are in the places of this one: PlaceChain)
	PlaceChain.visit(reader);
	var text = bodyArgument(reader, {}, undefined, Page.at(reader));
	if (text !== undefined) {
		reader.Push(text);
	}
	reading.rest = undefined;
	var after = reading.part.input.after;
	if (after.text === "") {
		return false;
	}
	readOn(reader, after);
	return true;
}

/**
 * The parser p reads on from the input r (a range of the written input) in the place of the rest of its own input (past
 * it: StepTo), as it reads on from the text of a macro (MathJax's own Macro, with no argument: the text of r as it is,
 * counted as a macro), with the range of r for its places.
 */
function readOn(parser: TexParser, r: AST.SourceSpan): void {
	stepTo(parser, parser.string.length);
	BaseMethods.Macro(parser, "", r.text, 0);
	parserInputs.set(parser, new NativeInput(parser.string, r, false));
}

/**
 * The node of the text of a part (BodyArgument), as a group in the parser where it is read, as MathJax makes a group:
 * an mrow in the text mode (the parser of the text mode gives its own state, its font, size and color, to a token
 * pushed into it, and the node has that of the reader that made it), a TeXAtom of the class ORD in a math ({…}).
 */
function group(parser: TexParser, node: MmlNode): MmlNode {
	return parser.create("node", isTextParser(parser) ? "mrow" : "TeXAtom", [node]);
}

/**
 * A reader of the text of a node that the parser p reads (MathJaxClasses.ts), on the text, from the start given, which it
 * has in the reading (ReaderStart, by the number in its env): the line of the text whose top level it reads, whether it
 * reads the rest of the text at the end of its input, and, for a reader of a math (math given: TextMathReader; else of
 * the text mode, NodeTextReader), the end of the math that the text opens (TextMath; none for the text of a node read in
 * a math: BodyArgument). The node that it makes.
 */
function readText(
	parser: {readonly configuration: ParseOptions},
	start: PartStart,
	text: AST.SourceSpan,
	line: TextLine | undefined,
	rest: boolean,
	math?: {end: MathEnd | undefined}
): MmlNode {
	const reading = readingOf(parser);
	if (reading === undefined) {
		throw illegalState("a text of a node is read outside its reading");
	}
	reading.readers.push({start: start, line: line, rest: rest, reader: undefined, ending: undefined, math: math?.end});
	const env = {...start.env, [READER]: reading.readers.length - 1};
	// (the text mode of textmacros is loaded: Typeset 0.)
	return withNativeInput(reading, text, (native) =>
		math === undefined
			? new (textReaderClass()!)(native, env, parser.configuration).mml()
			: new TextMathReader(native, env, parser.configuration).mml()
	);
}

/**
 * ReadPart(P) of Typeset (section 19): the part P of a text of a node, read with the parser p of the text: the code
 * before its text by a reader that reads the rest of the part at its end. The font at the start of that code is the
 * font before the declarations of font in it: its variant and its axes, as its declarations would set them; its size
 * is the mathsize of each line. The color of the key text, read in the state of the part, is the color of the whole
 * part, the codes before and after its text too: TikZ sets it around the box of the text (tikz.code.tex 4119-4122, the
 * dvisvgm driver: section 38, issue-end-code-color). The part is read in the current color, and TikZ's current color is
 * that color; the element of the text of the part has that color (its box, TextBox, and Text), so that an animation of
 * the color of the text animates it (section 36), and nothing in the MathML sets it again.
 */
/** @spec ReadPart */
function readPart(options: ParseOptions, part: NodeTextPart): MmlNode {
	/** @branch ReadPart[run] */
	var parser = {configuration: options};
	var reading = readingOf(parser)!;
	var shape: FontShape = {family: part.start.family, series: part.start.series, shape: part.start.shape};
	var plain =
		shape.family === normalFont.family && shape.series === normalFont.series && shape.shape === normalFont.shape;
	var c = reading.evaluation.keyColor(part.state);
	var state = part.state.duplicate();
	state.cur = c?.value ?? state.cur;
	var start: PartStart = {
		env: {...(plain ? {} : {mathvariant: variantOf(shape)}), color: CURRENT},
		font: plain ? undefined : shape,
		state: state
	};
	return readText(parser, start, part.before, undefined, true);
}

/**
 * BodyArgument(p, env, f, place) (section 19): the text of a node, typeset once, where it is read, in the state there
 * (place: that of p, or that of the scope of the color command that takes the text): at the end of the input of
 * the reader p of the code before it, or where a command there reads a text argument (the public readers of MathJax
 * ParseArg and ParseTextArg, a text command of the fonts, the text argument of a color command), as TikZ puts the
 * \bgroup of the text there (tikz.code.tex 3892-3902). Its start state: the env of the place with env, the axes of the
 * font f (else those of the place), and the color of the key text (text=), the foreground of the text (Foreground: in
 * its scope the text has the current color). The state of TikZ of the text: that of the place without the keys of the
 * text of the node (TextReset), whose current color is the color around (the color . of a color expression in it).
 * Undefined where p has no text to give or is not at the end of its input: the command reads the end of the input
 * (MathJax's error, which names it), as a command that wants a value does.
 */
/** @spec BodyArgument */
function bodyArgument(parser: TexParser, env: EnvList, font: FontShape | undefined, place: Env): MmlNode | undefined {
	/** @branch BodyArgument[run] */
	var reading = readingOf(parser);
	var body = textLeft(parser);
	if (reading === undefined || body === undefined) {
		/** @branch BodyArgument[if p に残りの文字がないか、p が入力の終わりにない] */
		return undefined;
	}
	// (the color of the key text where the text starts, after the code before it, which may define what it names:
	// \tikz@textcolor in the \bgroup of the text, tikz.code.tex 3892-3902), whose color . is the color around the box of
	// the text, mixed once (section 38, issue-text-color-mixed-once). A color with a part of that color, the color of the
	// box of the text (Typeset), is the color of the box, which colors the text already: its CSS value in the scope of the
	// text would mix it again. The keys of the text are then reset, and the current color of TikZ is that color)
	// The text has the color of its part already (ReadPart): the color of the key text is set again only where the code
	// before the text has changed the current color or what the color names: the state of the place, or of the scope of
	// the color command that takes the text)
	var state = place;
	var evaluation = reading.evaluation;
	var around = state.duplicate();
	around.cur = evaluation.start.cur;
	var key = evaluation.keyColor(around);
	// (TikZ sets the color again in the group of the text in any case, \pgfutil@color{\tikz@textcolor}, 3897-3901; in its
	// SVG output that color is inside the target of the text part, so that an animation of the text color does not
	// reach the glyphs (latex and dvisvgm of the manual example pgfmanual-en-tikz-animations-38: <g fill='#fff'> in
	// pgf0t). TikZJax does not set it again where the text has it already, which keeps the animation of that example)
	var c = key === undefined || key.value.q > 0 || Colors.same(key.value, state.cur) ? undefined : key;
	state.textReset();
	state.cur = key?.value ?? state.cur;
	// (the state where the text starts, in the reading: each line starts from it)
	var start: PartStart = {
		env: {...parser.stack.env, ...env, ...(c === undefined ? {} : {color: CURRENT, mathcolor: CURRENT})},
		font: font ?? TextCommands.textFont(parser),
		state: state
	};
	reading.part.start = start;
	// (in a math that the code before the text opened, the text is read in that math, by one reader of a math; in the text
	// mode, with text width, the text is one paragraph, one reader; without it, each line a reader of its own, from the
	// state of the start of the text, after the line before it, which leaves the rest of its input at its \\: lineBreak; a
	// \nodepart at the top level of either ends it: nodePart)
	var lines: MmlNode[] = [];
	if (!isTextParser(parser)) {
		lines.push(readText(parser, start, body, undefined, false, {end: undefined}));
	} else {
		var line: TextLine = {next: body};
		var text: NodeTextReading = reading;
		text.withLine(line, function () {
			while (line.next !== undefined) {
				var input = line.next;
				line.next = undefined;
				lines.push(
					readText(parser, {...start, state: lines.length === 0 ? state : state.duplicate()}, input, text.line, false)
				);
			}
		});
	}
	var node = lines.length === 1 ? lines[0] : parser.create("node", "mrow", lines);
	// (the text of the part, apart from the codes before and after it, is its group, the node that TikZJax makes here and
	// MathJax does not take apart where it puts it, as it does a row that a reader of a math gives for several nodes:
	// Lines puts the codes out of its lines, TextNodes finds the elements that hold it)
	var result = group(parser, c === undefined ? node : foreground(parser.configuration, c, node));
	partTexts.add(result);
	return result;
}

/**
 * Foreground(o, F, n) (section 19): the scope of the foreground color F (a color of the text: text=, \color,
 * \textcolor; ForegroundColor) whose node is n, made with the parse options o: its CSS color is the CSS value of F,
 * whose current color is the color around, and in it the texts and the maths are drawn in the current color (an mstyle
 * of mathcolor currentColor, as their readers have env color and mathcolor currentColor), as are the rules, the
 * backgrounds, the pictures (whose current color is the color around them) and the boxes (their contents are read in
 * the scope). TikZ sets the color from its declaration to the end of its group, and all that is drawn there has it.
 */
/** @spec Foreground */
function foreground(options: ParseOptions, color: ForegroundColor, node: MmlNode): MmlNode {
	var ink = options.nodeFactory.create("node", "mstyle", [node], {mathcolor: CURRENT});
	return options.nodeFactory.create("node", "mrow", [ink], {style: "color: " + color.css});
}

/**
 * The text of a node that the reader p of the code before it has left where p is at the end of its input, which a
 * command there takes as its text argument (BodyArgument); undefined for none.
 */
function textLeft(parser: TexParser): AST.SourceSpan | undefined {
	var reading = readingOf(parser);
	if (
		reading === undefined ||
		reading.rest === undefined ||
		reading.rest !== readerStartOf(parser, reading) ||
		reading.part.start !== undefined ||
		parser.GetNext() !== ""
	) {
		return undefined;
	}
	return reading.part.body;
}

/**
 * The commands of TikZJax in the TeX input of MathJax (Typeset of the specification, 1.): \color and \textcolor
 * with the colors of TikZ in the texts of the nodes, the fonts, the lines and the \verb of the texts of the nodes. They
 * are in the tables of the configurations of TikZJax (the math, and the text mode: tikz-text), before those of MathJax,
 * so that they work in the macros too; where a command is not that of TikZJax (outside a text of a node), it gives
 * false, and the next table, that of MathJax, reads it (in the math of the page, \color and \textcolor are those of
 * MathJax: section 39, policy-page-colors).
 */
export const TextCommands = {
	/**
	 * A declaration of LaTeX (\itshape …): in the text of a node, it sets its axis of the font of the text, to the
	 * end of the group, as TeX declares it (section 19), by the command of the text mode that sets a variant
	 * (SetFont of textmacros, the method of \rm); in the math of the page, the TeX input of MathJax reads it (it has
	 * none: false leaves it to the next table).
	 */
	fontDeclaration: function (parser: TexParser, name: string): ParseResult {
		var setFont = mapCommand("text-macros", "rm");
		if (readingOf(parser) === undefined || setFont === undefined) {
			return false;
		}
		var env = parser.stack.env;
		var f = declare(TextCommands.textFont(parser), name.slice(1)) ?? normalFont;
		var result = setFont.func(parser, name, variantOf(f));
		declaredFonts.set(env, f);
		return result;
	},

	/**
	 * \- (a place where TeX may break a word with a hyphen): in the text of a node, and in its math, nothing, as in TeX
	 * where the line does not break at it (TikZJax does not break the lines of a paragraph by itself: section 18); in
	 * the math of the page, the TeX input of MathJax reads it, as without TikZJax (it has none). In the math, false
	 * leaves it to the next table. In the text mode, the TeX input of MathJax is asked, as the fallback of textmacros
	 * asks it for a command that the math does not have (its error for a command of the math would name the \- of
	 * TikZJax in the math).
	 */
	discretionaryMath: function (parser: TexParser, name: string): ParseResult {
		return readingOf(parser) !== undefined ? undefined : false;
	},

	/**
	 * \ensuremath{x} of LaTeX, which MathJax does not have: x as math in both modes (the text of \pgfmathprintnumber,
	 * which TikZ puts in \pgfutilensuremath: PrintedText). In the math, x itself; in the text mode of textmacros, x in
	 * \(…\). Its argument is put before the rest by MathJax's Macro, which reads and counts it.
	 */
	ensureMath: function (parser: TexParser, name: string): ParseResult {
		BaseMethods.Macro(parser, name, isTextParser(parser) ? "\\(#1\\)" : "#1", 1);
		return undefined;
	},

	/** \- in the text mode (discretionaryMath). */
	discretionaryText: function (parser: TexParser, name: string): ParseResult {
		if (readingOf(parser) !== undefined) {
			return undefined;
		}
		if (!isTextParser(parser)) {
			return false;
		}
		parser.texParser.parse(HandlerType.MACRO, [parser, name.slice(1)]);
		return undefined;
	},

	/**
	 * A text command of the fonts (\textbf{…}, \emph{…}): in the text of a node, its argument with the declaration of
	 * LaTeX in a group, as LaTeX defines it (one axis of the font; \emph changes the shape); at the end of the code
	 * before the text, the text with that declaration (BodyArgument); in the math of the page, the command of MathJax
	 * (false: the next table reads it).
	 */
	fontCommand: function (parser: TexParser, name: string): ParseResult {
		if (readingOf(parser) === undefined) {
			return false;
		}
		var cs = name.slice(1);
		var declaration = textFontCommandTable[cs];
		if (declaration === "") {
			var shape = TextCommands.textFont(parser).shape;
			declaration = shape === "it" || shape === "sl" ? "upshape" : "itshape";
		}
		var f = declare(TextCommands.textFont(parser), declaration) ?? normalFont;
		var text = bodyArgument(parser, {mathvariant: variantOf(f)}, f, Page.at(parser));
		if (text !== undefined) {
			parser.Push(text);
			return;
		}
		// (the argument in a group with the declaration, put before the rest by MathJax's Macro, as textmacros defines
		// its own \textbf)
		BaseMethods.Macro(parser, name, "{\\" + declaration + " #1}", 1);
	},

	/**
	 * The axes of the font of the text mode at the place of the parser: those that the innermost declaration around it
	 * set (PlaceChain), while the variant is theirs (a command of MathJax, \bf …, sets the variant alone), and those of
	 * the variant otherwise.
	 */
	textFont: function (parser: TexParser): FontShape {
		var variant = envText(parser.stack.env, "mathvariant");
		var f = PlaceChain.first(parser, (e) => declaredFonts.get(e));
		return f !== undefined && variantOf(f) === (variant ?? textVariant("rm")) ? f : fontOfVariant(variant);
	},

	/**
	 * The color commands of the text of a node (section 19), in the text mode and in the math mode: ColorCommand. The
	 * scope of \color is to the end of its group (ColorScopeEnd); \textcolor{c}{t} is {\color{c}t}, as in LaTeX
	 * (section 39, policy-node-textcolor). In the math of the page, the commands of MathJax (policy-page-colors).
	 */
	colorText: function (parser: TexParser, name: string): ParseResult {
		return colorCommand(parser, name, "text");
	},

	/** \color and \textcolor in the math of the text of a node (colorText). */
	colorMath: function (parser: TexParser, name: string): ParseResult {
		return colorCommand(parser, name, "math");
	},

	/**
	 * \\[d] in the text of a node: the line break of MathJax (an mspace, as the \\ of MathJax in a math, CrLaTeX), at the
	 * place of the text where it is, with d (Lines reads the lines of the text from them). As the \\ of LaTeX, it
	 * removes the spaces before and after it, and reads * and [d] (a [ without its ] is an error of the input). A line of
	 * a text without text width is a group of its own (\tikz@start@align, tikz.code.tex 4231-4241): the next line starts
	 * in the state of the start of the text (a reader of its own on the rest of the line's input, from the env and font
	 * of the start of the line), and TikZ stops at a \\ in braces there. Elsewhere, the \\ of the text mode of MathJax
	 * (false: the next table reads it).
	 */
	lineBreak: function (parser: TexParser, name: string): ParseResult {
		var reading = readingOf(parser);
		if (reading === undefined || !isTextParser(parser)) {
			return false;
		}
		// (the spaces before it are taken out of the text before it by TikZJax's postFilter: trimLineEnds)
		TextCommands.saveText(parser);
		parser.GetStar();
		var d = parser.GetBrackets(name);
		parser.GetNext();
		var line = reading.form.paragraph ? undefined : reading.line;
		// (before the text of a node without text width, the code of execute at begin node runs before the
		// alignment starts, \tikz@atbegin@node and \tikz@halign@check, tikz.code.tex 3883-3893: there a \\ is in a box
		// of TeX, and breaks no line; the code after the text too, which runs after the alignment)
		if (!reading.form.paragraph && line === undefined) {
			return;
		}
		// (a line without text width is read at its top level, outside braces: by the reader of the line, or by the reader
		// of the scope of a \color at its top level, which reaches the end of the line, ColorCommand; TikZ stops at a \\
		// in braces there)
		if (line !== undefined && (readerStartOf(parser, reading)?.line !== line || parser.envStack.length !== 0)) {
			throw error("\\\\ in braces in the text of a node without text width");
		}
		var node = parser.create("node", "mspace", [], {linebreak: TexConstant.LineBreak.NEWLINE});
		// (the d of \\[d], from the text that MathJax reads)
		lineEnds.set(node, {extra: d === undefined ? undefined : UserText.of(d)});
		parser.Push(node);
		// (a line without text width is a group, which the \\ ends wherever MathJax reads it, also in the value of a
		// macro (\def\br{\\}): the reader of the line, or of the scope at its top level, ends here, and the rest of its
		// input is the next line, which BodyArgument reads after it, from the state of the start of the text: the lines
		// are siblings, and a color declared in the line ends with it)
		if (line !== undefined) {
			line.next = parserInput(parser).range(parser.i);
			stepTo(parser, parser.string.length);
		}
	},

	/**
	 * \nodepart[o]{n} in the text of a node (section 19): it ends the part being read, and the text after it is that of
	 * the part n, which starts in the state of the text with every n node part and o (TextEvaluation.part): TikZ ends the
	 * box of the part with its group and starts a new box (\tikz@@nodepart and \tikz@nodepart@continue, tikz.code.tex
	 * 4285-4345). It is read at the top level of a line of the text (of its paragraph, with text width), outside braces,
	 * as a \\ without text width is (lineBreak): the reader of the line, or of the scope of a \color at its top level,
	 * ends here, also in the value of a macro, and the rest of its input is the text of the next part, read after the
	 * code after the text of this part (NodeTextReading.nextPart). The spaces before it are taken out of the text before
	 * it (\unskip) and those after it are skipped. Elsewhere in a text of a node, an error; outside one, false: the next
	 * table reads it.
	 */
	nodePart: function (parser: TexParser, name: string): ParseResult {
		var reading = readingOf(parser);
		if (reading === undefined || !isTextParser(parser)) {
			return false;
		}
		const from = parser.i;
		var options = parser.GetBrackets(name);
		const optionRange = options === undefined ? undefined : bracketContents(parserInput(parser).range(from, parser.i));
		// (the name is the argument as written, spaces included, \gdef\tikz@nodepart@name{#2}, and the box
		// of that name, \csname pgfnodepart\tikz@nodepart@name box\endcsname: tikz.code.tex 4289, 4301)
		var part = parser.GetArgument(name);
		var line = reading.line;
		if (line === undefined || readerStartOf(parser, reading)?.line !== line || parser.envStack.length !== 0) {
			throw error("\\nodepart in braces or outside the text, in the text of a node");
		}
		// (the spaces before it are taken out of the text before it by TikZJax's postFilter, as before a \\: TextNodes)
		TextCommands.saveText(parser);
		var node = parser.create("node", "mrow", []);
		partEnds.add(node);
		parser.Push(node);
		reading.next = {
			name: part,
			options: optionRange,
			body: parserInput(parser).range(parser.i).trim()
		};
		stepTo(parser, parser.string.length);
	},

	/**
	 * $ and \[ in the text mode of the text of a node (TextMath): a display (\[x\], $$x$$) in the text of a node with
	 * text width (a paragraph of TeX), a line of its own (Lines); $x$ elsewhere. Else, MathJax reads it (an error for \[,
	 * as in TeX; $$ without text width is an empty formula, as in TikZ, where $$x$$ is x; false: the next table reads it).
	 */
	display: function (parser: TexParser, name: string): ParseResult {
		var reading = readingOf(parser);
		var dollars = name === "$";
		if (reading === undefined || !isTextParser(parser)) {
			return false;
		}
		var twice = dollars && parser.string.charAt(parser.i) === "$";
		if (dollars && !(reading.form.paragraph && twice)) {
			return textMath(parser, "$");
		}
		if (!reading.form.paragraph) {
			return false;
		}
		if (twice) {
			stepTo(parser, parser.i + 1);
		}
		return textMath(parser, dollars ? "$$" : "\\]");
	},

	/** \( in the text mode of the text of a node: the math to its \) (TextMath). Else, MathJax reads it (false). */
	inlineMath: function (parser: TexParser, name: string): ParseResult {
		return readingOf(parser) !== undefined && isTextParser(parser) ? textMath(parser, "\\)") : false;
	},

	/**
	 * $, \) and \] in a math of the text of a node (MathEnd of TextMath): where the reader of the math reads the end of
	 * its math (its delimiter, after the macros: \def\mc{$} … \mc ends it too), the input of that reader, the parser that
	 * reads it, ends before it, and what the reader has not read after it is left to the reader that opened the math.
	 * Elsewhere, MathJax reads it (false: the next table reads it).
	 */
	mathEnd: function (parser: TexParser, name: string): ParseResult {
		var reading = readingOf(parser);
		var start = reading === undefined ? undefined : readerStartOf(parser, reading);
		var end = start?.math;
		var twice = name === "$" && end?.close === "$$" && parser.string.charAt(parser.i) === "$";
		if (end === undefined || start?.ending === undefined || (twice ? "$$" : name) !== end.close) {
			return false;
		}
		end.left = parserInput(parser).range(parser.i + (twice ? 1 : 0));
		start.ending.endBefore(parser.i - name.length);
		return true;
	},

	/** The state of the text mode of a group (the env of textmacros): its font, its size and its color. */
	textState: function (parser: TexParser): TextState {
		var env = parser.stack.env;
		return {font: TextCommands.textFont(parser), size: envNumber(env, "mathsize"), color: envText(env, "mathcolor")};
	},

	/**
	 * The font of a state of the text mode (at the place of a TikZ command, or of a \\): its axes, and its size (of the
	 * text mode, whose values are those of the tables of MathJax) or that of the font of the text.
	 */
	stateFont: function (state: FontState, font: Font): Font {
		var size = (state.size === undefined ? undefined : sizeName("text-macros", state.size)) ?? font.size;
		return {size: size, family: state.font.family, series: state.font.series, shape: state.font.shape};
	},

	/**
	 * The name of the size that TeX gives the text at the place of the parser, as MathJax declares it (section 19,
	 * TextCommand): the innermost size declared in the places that enclose it (PlaceChain), math and text alike, each by
	 * the table of its mode: \large of the math mode (env.size, BaseMethods.SetSize), else of the text mode
	 * (env.mathsize); the base size for none (the font of the text or of the page state). A script or a part of a
	 * fraction does not change it: a picture is not scaled there, and 1em is the size around.
	 */
	placeSize: function (parser: TexParser, base: string): string {
		return (
			PlaceChain.first(parser, function (e) {
				var size = envNumber(e, "size"),
					mathsize = envNumber(e, "mathsize");
				return size !== undefined
					? sizeName("macros", size)
					: mathsize !== undefined
						? sizeName("text-macros", mathsize)
						: undefined;
			}) ?? base
		);
	},

	/**
	 * \verb, \verb* in the text mode of the text of a node: the text to the delimiter, read as it is written where the
	 * \verb is (its text can have unbalanced braces: the text of a node is not an argument, as in TikZ), as an mtext in
	 * the monospace font; \verb* shows the spaces as ␣. A command before it takes the \verb that the user wrote.
	 * Elsewhere, and without a delimiter, \verb is that of MathJax (false: the next table reads it; MathJax has it in the
	 * math mode only, also in a math of the text of a node, which ends after it: textMath).
	 */
	verb: function (parser: TexParser, name: string): ParseResult {
		var m = readingOf(parser) !== undefined ? TikzConstants.verbRegex.exec(name + parser.string.slice(parser.i)) : null;
		if (m === null) {
			return false;
		}
		stepTo(parser, parser.i + m[0].length - name.length);
		TextCommands.pushVerb(parser, m[0]);
	},

	/** Puts the verbatim text of \verb… or \verb*… (its whole code) as an mtext in the monospace font. */
	pushVerb: function (parser: TexParser, code: string): void {
		var star = code.startsWith("\\verb*");
		var body = code.slice((star ? "\\verb*" : "\\verb").length);
		var text = body.slice(1, -1);
		if (star) {
			text = text.replace(/ /g, "␣");
		}
		// (the text before it is put out first, as the commands of textmacros do)
		TextCommands.saveText(parser);
		var mtext = parser.create("token", "mtext", {mathvariant: "monospace"}, text);
		parser.Push(mtext);
	},

	/** Puts out the text read so far by the parser of the text mode (TextParser.saveText of textmacros). */
	saveText: function (parser: TexParser): void {
		if (isTextParser(parser)) {
			parser.saveText();
		}
	}
};

/**
 * TextMath(p, d) of the specification (section 19): a math of the text of a node that opens at the place of p in the
 * text mode and ends at its delimiter d ($x$, \(x\): TextCommands.display, inlineMath; a display, $$x$$ and \[x\] in a
 * text with text width, which is in the display style, a line of its own: Lines). A reader of the math reads the rest
 * of the input of p, on the env of the place, to the place where it reads d (MathEnd: after the macros, as MathJax reads
 * it, so that a \$ and the $ of a \verb are no end); it is put as textmacros puts a math of a text (PushMath), and p reads
 * on from what the reader left after d. Where p is the reader of the rest of the part (at the end of the code before
 * the text), so is the reader of the math, to the end of its input (ReadPartRest: the math goes on through the text into the
 * code after it, as TikZ reads the three as one list of tokens, tikz.code.tex 3884-3925); where the math ends before
 * that, p is again. Without its end: error "Math mode is not properly terminated" (MathJax's text of a math of the
 * text mode without its end).
 */
/** @spec TextMath */
function textMath(parser: TextParser, close: "$" | "$$" | "\\)" | "\\]"): ParseResult {
	var reading = readingOf(parser)!;
	var opener = readerStartOf(parser, reading);
	var end: MathEnd = {close: close, left: undefined};
	parser.saveText();
	// (with the parse options of the math, as textmacros reads a math of a text)
	var mml = readText(
		parser.texParser,
		{env: parser.stack.env, font: undefined, state: undefined},
		parserInput(parser).range(parser.i),
		undefined,
		opener !== undefined && reading.rest === opener,
		{end: end}
	);
	if (reading.rest?.math === end) {
		reading.rest = opener;
	}
	if (end.left === undefined) {
		throw error("Math mode is not properly terminated");
	}
	readOn(parser, end.left);
	var node = mml;
	if (close === "$$" || close === "\\]") {
		node = parser.create("node", "mstyle", [mml], {displaystyle: true, scriptlevel: 0});
		displays.add(node);
	}
	parser.PushMath(node);
	return true;
}

/**
 * A line of the MathML of a text (textLines): its nodes, the line break that ends it, whether it is a display, and
 * whether it is the code before or after the text of its part, put out of the lines of the text (code), else a line.
 */
interface MathLine {
	nodes: MmlNode[];
	end: MmlNode | undefined;
	display: boolean;
	code: PartCode | undefined;
}

/** The code before or after the text of a part, out of its lines (Lines). */
export type PartCode = "before" | "after";

/** The children of a node of MathML (those of its inferred row). */
function childrenOf(node: MmlNode): MmlNode[] {
	var children = node.childNodes as MmlNode[];
	return children.length === 1 && children[0] !== null && children[0].isInferred
		? (children[0].childNodes as MmlNode[])
		: children;
}

/** Whether a node of MathML only puts its children in a row: an mrow, an inferred row, an mstyle. */
function isRow(node: MmlNode): boolean {
	return node.isInferred || node.isKind("mrow") || node.isKind("mstyle");
}

/** Whether every ancestor of the node, to the node m (with m), only puts its children in a row (isRow). */
function inRows(node: MmlNode, m: MmlNode): boolean {
	for (var a: MmlNode | null = node === m ? null : node.parent; a !== null; a = a === m ? null : a.parent) {
		if (!isRow(a)) {
			return false;
		}
	}
	return true;
}

/** Whether a node of MathML has nothing to show: a text of spaces, or a row of such nodes. */
function isBlank(node: MmlNode): boolean {
	if (node.isKind("mtext") && node instanceof AbstractMmlTokenNode) {
		return node.getText().trim() === "";
	}
	return isRow(node) && childrenOf(node).every(isBlank);
}

/**
 * Lines(m) of the specification: the lines of the MathML of a text of a node, at the line breaks of its \\
 * (TextCommands.lineBreak) and around its displays (TextCommands.display). A line end in a box (the argument of
 * \underline, \phantom, \colorbox …: a node that is not a row) is an error, as in TikZ, where LaTeX sets it in an
 * \hbox; a line break of a math ($x\\y$, the line break of MathJax, CrLaTeX) too: TikZ stops at both with align or text
 * width. A group that a line end is in goes on in the next line (its node is copied, without its data-latex: copy); in
 * a paragraph, a line with nothing to show next to a display or at the end is no line of TeX (TikZ 3.1.12: {A \[x\]} is
 * as high as A \[x\], A\\ as A).
 */
function textLines(m: MmlNode, form: LineForm, copy: (node: MmlNode, children: MmlNode[]) => MmlNode): MathLine[] {
	// (the line ends of the user, a display by its TeXAtom, which holds it in the text as a math of the text: PushMath)
	var ends = new Set<MmlNode>();
	var mathBreaks: MmlNode[] = [];
	m.walkTree(function (node: MmlNode) {
		if (lineEnds.has(node)) {
			ends.add(node);
		} else if (displays.has(node)) {
			var atom: MmlNode | null = node;
			while (atom !== null && !atom.isKind("TeXAtom")) {
				atom = atom.parent;
			}
			ends.add(atom ?? node);
		} else if (node.isKind("mspace") && node.attributes.getExplicit("linebreak") === TexConstant.LineBreak.NEWLINE) {
			mathBreaks.push(node);
		}
	});
	if (mathBreaks.length > 0) {
		throw error("\\\\ in math in the text of a node");
	}
	ends.forEach(function (end) {
		// (its ancestors to the root of the text, which is a box too when the text is one: $\text{a\\b}$)
		if (!inRows(end, m)) {
			throw error("\\\\ in the argument of a command that is set in a box, in the text of a node");
		}
	});
	// (without text width, the codes before and after the text of the part are out of its lines: TikZ runs them in the
	// box of the part around the group of the text, whose lines \tikz@start@align sets in a box of their own,
	// tikz.code.tex 3892-3916, 4239-4264 and 3924-3925; with text width, they are in its paragraph, as the minipage starts
	// before them. A text of one line is set as one line with them: TikZ makes the \halign of the lines only at the end of
	// a second line, and the box of one line is the \hbox of that line, on the baseline of the codes
	// (\tikz@align@end@check, tikz.code.tex 4250-4258), the same as one line with the codes. The text is
	// found where its rows reach it; in a box (a command of the code before it took it as its argument), the codes stay
	// with it)
	var text: MmlNode | undefined = undefined;
	if (!form.paragraph && ends.size > 0) {
		m.walkTree(function (node: MmlNode) {
			if (text === undefined && partTexts.has(node) && inRows(node, m)) {
				text = node;
			}
		});
	}
	var holds = function (node: MmlNode, withText: boolean): boolean {
		var found = false;
		node.walkTree(function (n: MmlNode) {
			found = found || ends.has(n) || (withText && n === text);
		});
		return found;
	};
	// (the lines of the children of a row; a child that holds a line end or the text is a row (a box is an error above),
	// whose lines go on in the lines around it; the line before the text is the code before it, that after it the code
	// after it)
	var rowLines = function (children: MmlNode[]): MathLine[] {
		var lines: MathLine[] = [{nodes: [], end: undefined, display: false, code: undefined}];
		children.forEach(function (child) {
			var line = lines[lines.length - 1];
			if (ends.has(child) && lineEnds.has(child)) {
				line.end = child;
				lines.push({nodes: [], end: undefined, display: false, code: undefined});
			} else if (ends.has(child)) {
				lines.push(
					{nodes: [child], end: undefined, display: true, code: undefined},
					{nodes: [], end: undefined, display: false, code: undefined}
				);
			} else if (child === text) {
				// (the text, whose lines are those of a row (it is kept as it is when it holds no line end))
				line.code = "before";
				(holds(child, false)
					? rowLines(childrenOf(child)).map(function (part) {
							return {...part, nodes: [copy(child, part.nodes)]};
						})
					: [{nodes: [child], end: undefined, display: false, code: undefined}]
				).forEach(function (part) {
					lines.push(part);
				});
				lines.push({nodes: [], end: undefined, display: false, code: "after"});
			} else if (!holds(child, true)) {
				line.nodes.push(child);
			} else {
				rowLines(childrenOf(child)).forEach(function (part, i) {
					var piece = copy(child, part.nodes);
					if (i === 0) {
						line.nodes.push(piece);
						line.end = part.end;
						line.code = part.code ?? line.code;
					} else {
						lines.push({nodes: [piece], end: part.end, display: part.display, code: part.code});
					}
				});
			}
		});
		return lines;
	};
	// (the text is a row of the lines as its children are; a row that holds no line end is one line, kept as it is: an
	// mstyle keeps its attributes, as that around a picture, which keeps its size; a code with nothing to show is none)
	var lines = rowLines([m]).filter(function (line) {
		return line.code === undefined || !line.nodes.every(isBlank);
	});
	if (form.paragraph) {
		var blank = function (line: MathLine | undefined): boolean {
			return line !== undefined && !line.display && line.nodes.every(isBlank);
		};
		lines = lines.filter(function (line, i) {
			return !(blank(line) && (lines[i - 1]?.display || lines[i + 1]?.display || i === lines.length - 1));
		});
	}
	return lines;
}

/** The typesetting of the texts of the nodes of one math item (the texts are the children of its tikz node). */
/**
 * The table of MathJax that reads the macros of the picture in a text of a node (TODO.md ②), before the commands of
 * MathJax (a macro that \def makes is before a command of the same name, as in TeX). It is in the commands of the math
 * and of the text mode; it knows no command by name (contains: the tables of MathJax are as they are), and reads, where a
 * control sequence is:
 * - a definition (\def, \edef, \let), with the rule and the evaluation of the statement of the picture, into the table
 *   of the environment of the parser, local to its group as in TeX;
 * - a macro of the table (PictureMacros), whose value MathJax puts before the text after it and counts
 *   (ParseUtil.addArgs and checkMaxMacros, as for its own macros).
 * Outside a text of a node, and for another control sequence, the next table reads it.
 */
class PictureMacroMap extends CommandMap {
	constructor() {
		super("tikz-picture-macros", {});
	}

	override contains(_cs: string): boolean {
		return false;
	}

	override parse([parser, cs]: [TexParser, string]): ParseResult {
		return pictureMacro(parser, cs);
	}
}
// (in the configurations tikz-macros and tikz-text, before all the tables of MathJax: TikzConfiguration.ts)
export const pictureMacros = new PictureMacroMap();

/**
 * The start of the control sequence name of the input of the parser that ends where the parser is (the command that
 * MathJax has just read, with the spaces after it): Scan of its input, as written.
 */
export function commandStart(parser: TexParser, name: string): number {
	const input = parserInput(parser).text;
	const end = parser.i;
	// GetCS takes one following ASCII space after a control word (TexParser.ts, GetCS).
	const nameEnd = input.charAt(end - 1) === " " && /^[\\][a-z]+$/i.test(name) ? end - 1 : end;
	const start = nameEnd - name.length;
	if (start < 0 || !input.startsWith(name, start)) {
		throw illegalState("the command " + name + " is not where the parser of MathJax has read it");
	}
	return start;
}

/**
 * StepTo(parser, end) (section 19): the parser of MathJax goes past the input that TikZJax read as it is written, to
 * end (a TikZ command whose range the grammar settled, a \verb, the math of a text, the rest of a line that a reader of
 * its own reads), by the public GetCS of MathJax, which takes one character, or a run of letters with the space after
 * it. The input read as written ends where no letter is (the delimiter of a \verb, a $, the ; or } of a command, the
 * end of the input), or before spaces, which a run of letters may take with it (TeX skips them there too).
 */
/** @spec StepTo */
export function stepTo(parser: TexParser, end: number): void {
	/** @branch StepTo[run] */
	while (parser.i < end) {
		parser.GetCS();
	}
	if (parser.string.slice(end, parser.i).trim() !== "") {
		throw illegalState("the input read as written ends inside a run of letters");
	}
}

/**
 * ColorCommand(p, c) (section 19): the color command c in the text of a node, in the mode of the table that reads it
 * (TextCommands.colorText): each color argument (after its optional [model]) is a color of TikZ, whose value TikZJax
 * decides in the state of the text at its place (TextColor); MathJax reads the command as written with each color
 * argument replaced by its value (a foreground color, of \color and \textcolor, by currentColor: the command is in the
 * scope of that color, Foreground; a color of a box, its CSS value) and [model] left out (and, for \color, the text of
 * its scope, to ColorScopeEnd), where its own command reads it (MathjaxReads). The node of the command is MathJax's,
 * made again with its text argument read in the scope (in the text mode) and without the data-latex of what TikZJax gave
 * MathJax; it has the data-latex of the code as written (writtenColors, which TextNodes gives it). Where the command
 * reaches the end of the input of the reader of the code before the text (a text argument there, or the scope of
 * \color), it takes the rest of the text (BodyArgument; the reader of the scope reads the rest). In the math of the
 * page, the commands of MathJax (policy-page-colors).
 */
/** @spec ColorCommand */
function colorCommand(parser: TexParser, name: string, mode: "text" | "math"): ParseResult {
	/** @branch ColorCommand[run] */
	var reading = readingOf(parser);
	var start = commandStart(parser, name);
	// (the command that TikZJax gives MathJax (MathjaxReads) is MathJax's)
	if (reading === undefined || handedToMathjax(parser, start)) {
		/** @branch ColorCommand[if c が MathjaxReads の渡した命令] */
		return false;
	}
	var state = Page.at(parser);
	var text = isTextParser(parser) && mode === "text";
	// (the [model] written, the model of a color without one in \fcolorbox: MathJax's GetBrackets with that default)
	var replaced = name,
		model: UserText | undefined = undefined,
		ink = undefined as ForegroundColor | undefined;
	var content: AST.SourceSpan | undefined = undefined,
		textHere = false;
	colorCommandArguments[name.slice(1)].forEach(function (a) {
		switch (a) {
			case "f":
			case "c": {
				var at = parser.i;
				parser.GetBrackets(name, "");
				var bracket = UserText.of(parser.string.slice(at, parser.i));
				model = TikzUtil.trim(bracket) === "" ? model : bracket;
				// (the argument with its braces as written after a model, which <model-color> reads; its contents otherwise)
				at = parser.i;
				var argument = UserText.of(parser.GetArgument(name));
				var v = reading!.evaluation.color(
					name,
					model,
					model === undefined ? argument : UserText.of(parser.string.slice(at, parser.i)),
					state
				);
				ink = a === "f" ? v : ink;
				replaced += "{" + v.css + "}";
				break;
			}
			case "t":
				// (the text argument: read in the scope, below, in the text mode and for the foreground color; at the end of the
				// code before the text, the text is the argument, typeset where it is read, BodyArgument)
				textHere = text && textLeft(parser) !== undefined;
				if (!textHere) {
					const from = parser.i;
					parser.GetArgument(name);
					// (the undelimited argument that GetArgument read: its value, ArgumentValue; the spaces before it are
					// not its contents)
					content = TikzUtil.argumentValueRange(parserInput(parser).range(from, parser.i));
				}
				replaced += "{" + (text ? "" : content?.text) + "}";
				break;
		}
	});
	var end = name === "\\color" ? colorScopeEnd(parser.string, parser.i, mode === "math") : parser.i;
	var written = parser.string.slice(start, end);
	var scope = name === "\\color" ? parserInput(parser).range(parser.i, end) : undefined;
	stepTo(parser, end);
	// (a \color whose scope is to the end of the input of p, in the text mode and in a math alike: if p is the reader at
	// the end of the code before the text, the reader of its scope reads the rest of the text, in its scope; if p reads
	// the top level of a line, so does the reader of its scope, where a \\ ends the line and the scope, as TikZ's line is
	// a group; if p reads a math that the text opens, the reader of its scope reads to the end of that math (MathEnd of
	// TextMath); the other color commands are complete in their arguments)
	var from = readerStartOf(parser, reading);
	var toEnd = scope !== undefined && end === parser.string.length && from !== undefined;
	var scoped = toEnd && reading.rest === from;
	var line = toEnd && isTextParser(parser) && parser.envStack.length === 0 ? from!.line : undefined;
	var node: MmlNode;
	if (ink !== undefined) {
		/** @branch ColorCommand[if F がある] */
		// (a foreground color: its scope (the text of the scope of \color, the argument of \textcolor) read here, in the
		// current color (env color and mathcolor), in the state of TikZ whose current color is that color, in its
		// Foreground; MathJax's color commands do not read it, and look up no name)
		var inner = state.duplicate();
		inner.cur = ink.value;
		var env: EnvList = {...parser.stack.env, color: CURRENT, mathcolor: CURRENT};
		var scopeText = content ?? scope ?? parserInput(parser).range(end, end);
		var body = textHere
			? bodyArgument(parser, env, undefined, inner)!
			: readText(
					parser,
					{env: env, font: text ? TextCommands.textFont(parser) : undefined, state: inner},
					scopeText,
					line,
					scoped,
					text ? undefined : {end: toEnd ? from!.math : undefined}
				);
		// (a closer that ends the scope in a math, \right and \middle, is not in it: MathJax colors them by the color of the
		// group in the state of its parser, which TikZJax does not write; section 39, policy-color-scope)
		node = foreground(parser.configuration, ink, body);
	} else {
		/** @branch ColorCommand[else of if F がある] */
		node = mathjaxBox(parser, replaced, text, textHere, content);
	}
	// (the data-latex of the command is its code as written; where its node holds the text of the node too, as the
	// argument of the command or in its scope, it has none, as every element that holds it: TextNodes)
	writtenColors.set(node, written);
	parser.Push(node);
	return true;
}

/**
 * The box of a color command (\colorbox, \fcolorbox: ColorCommand) at the place of the parser p: MathJax reads the
 * command with the values of its colors (replaced), with a parser of its own (MathjaxReads), and the node is a node of
 * the kind and the attributes and properties of MathJax's (its background, its padding and its frame) without the
 * data-latex of the text that TikZJax gave MathJax, made by the factory of MathJax. In the text mode, its text is read
 * here, in the scope (the text of the node at the end of the code before it: BodyArgument), in the current color of TeX
 * there (env color), as xcolor's box sets the current color for its text.
 */
/** @spec MathjaxBox */
function mathjaxBox(
	parser: TexParser,
	replaced: string,
	text: boolean,
	textHere: boolean,
	content: AST.SourceSpan | undefined
): MmlNode {
	/** @branch MathjaxBox[run] */
	var env: EnvList = {...parser.stack.env};
	var node = mathjaxReads(parser, function (): MmlNode {
		return text
			? readText(
					parser,
					{env: env, font: TextCommands.textFont(parser), state: undefined},
					lexTeX(replaced).span(),
					undefined,
					false
				)
			: new TexParser(replaced, env, parser.configuration).mml();
	});
	var inner: EnvList = {...env, mathcolor: env["color"]};
	var children = !text
		? [...node.childNodes]
		: [
				textHere
					? bodyArgument(parser, inner, undefined, Page.at(parser))!
					: readText(
							parser,
							{env: inner, font: TextCommands.textFont(parser), state: undefined},
							content ?? parserInput(parser).range(parser.i, parser.i),
							undefined,
							false
						)
			];
	var attributes = {...node.attributes.getAllAttributes()};
	delete attributes["data-latex"];
	var made = parser.create("node", node.kind, children, attributes);
	NodeUtil.setProperties(made, node.getAllProperties());
	return made;
}

type HandedCommand = (parser: TexParser, name: string) => ParseResult;

/** The contents of the optional argument [o] that GetBrackets of MathJax read over the range r: inside the brackets. */
function bracketContents(r: AST.SourceSpan): AST.SourceSpan {
	const t = r.trim();
	return t.part(1, t.text.length - 1);
}

/**
 * MathjaxReads(p, read) (section 19): the record of the text that TikZJax gives MathJax at the place of the parser p,
 * for the time that read runs (the caller's own new parser of MathJax on the text): the
 * command at the start of the text of that parser is MathJax's (handedToMathjax) while MathJax reads it, and the record
 * goes after, also when MathJax stops with an error. The record identifies the next parser on the stack of the parse
 * options and how to delegate its first command. The result of read.
 */
/** @spec MathjaxReads */
export function mathjaxReads<T>(
	parser: {readonly configuration: ParseOptions},
	read: () => T,
	command: HandedCommand = () => false
): T {
	/** @branch MathjaxReads[run] */
	// (the record of a call around this one, put back after this one: a text given to MathJax inside another)
	var before = handed.get(parser.configuration);
	handed.set(parser.configuration, {depth: parser.configuration.parsers.length + 1, command});
	try {
		return read();
	} finally {
		if (before === undefined) {
			handed.delete(parser.configuration);
		} else {
			handed.set(parser.configuration, before);
		}
	}
}

/**
 * Whether the command at the place at of the text of the parser is one that TikZJax gives MathJax (MathjaxReads): the
 * parser is the one that MathjaxReads gave the text (the depth of the stack of the parsers) and at is its start.
 */
export function handedToMathjax(parser: {readonly configuration: ParseOptions}, at: number): boolean {
	return at === 0 && handed.get(parser.configuration)?.depth === parser.configuration.parsers.length;
}

/** The first command of this reader normally falls through to MathJax. A page declaration observes its native end. */
export function handedCommand(parser: {readonly configuration: ParseOptions}, at: number): HandedCommand | undefined {
	return handedToMathjax(parser, at) ? handed.get(parser.configuration)?.command : undefined;
}

const handed = new WeakMap<ParseOptions, {depth: number; command: HandedCommand}>();

/** The code as written of the node of a color command (ColorCommand), its data-latex (TextNodes). */
const writtenColors = new WeakMap<MmlNode, string>();

/**
 * ColorScopeEnd(s, i) (section 19): the end of the scope of a \color at i of the text s that a parser reads: the }
 * that closes the group around it; in the math also a closer that MathJax reads where it is written and that closes a
 * group opened before i: \right and \middle of a \left before it (BaseItems.ts LeftItem), \end of an environment
 * before it, \\, \cr and & of an array around it (its row and its cell), and the end of the math ($, \), \]: the reader
 * of a math of the text reads the rest of the input to it, MathEnd of TextMath); else the end of s. The groups, the
 * \left … \right and the environments opened after i, and in the text mode the maths, are passed over, with the \verb
 * and the comments (Scan). TikZJax reads the text only. The end of a line of a text without text width, which ends a
 * scope at the top level of the line, is found by reading: the \\ wherever MathJax reads it (TextCommands.lineBreak).
 */
/** @spec ColorScopeEnd */
function colorScopeEnd(s: string, i: number, math: boolean): number {
	var lefts = 0,
		environments = 0;
	return scan(s, i, function (t) {
		// (in the text mode, the tokens of a math in it are the math's)
		if (t.kind === "verb" || t.kind === "comment" || (!math && t.maths > 0)) {
			return false;
		}
		var outside = t.groups === 0 && lefts === 0 && environments === 0;
		var n = t.name;
		if (t.kind === "char") {
			return (t.groups === 0 && (n === "}" || (n === "$" && math))) || (n === "&" && math && outside);
		}
		if (
			((n === ")" || n === "]") && math && t.groups === 0) ||
			((n === "right" || n === "middle") && math && t.groups === 0 && lefts === 0) ||
			(n === "end" && math && t.groups === 0 && environments === 0) ||
			((n === "\\" || n === "cr") && math && outside)
		) {
			return true;
		}
		if (math && t.groups === 0) {
			lefts += n === "left" ? 1 : n === "right" ? -1 : 0;
			environments += n === "begin" ? 1 : n === "end" ? -1 : 0;
		}
		return false;
	});
}

/**
 * PictureMacros(parser, c) (section 19, for PictureMacroMap): the control sequence c in the code that the user wrote
 * in a text of a node, with the macros of the picture at the place of the parser:
 * - \% of a day of a calendar and a definition of the picture (pictureCommand), read here;
 * - \the before a name whose meaning (TextMeaning) is a number or a length: the text of its value (RegisterText);
 * - a name with a meaning (TextMeaning): the text that the meaning puts (its emit) with the arguments that it reads
 *   from the text after it (MacroArguments; a number and a length put their values, also without
 *   \the).
 * MathJax reads the text put again with the text after it (ParseUtil.addArgs) and counts it (checkMaxMacros), as for
 * its own macros, so the names in it are looked up where MathJax reads them. Another name is for the next table of
 * MathJax.
 */
/** @spec PictureMacros */
function pictureMacro(parser: TexParser, cs: string): ParseResult {
	/** @branch PictureMacros[run] */
	var reading = readingOf(parser);
	if (reading === undefined) {
		return undefined;
	}
	var e = reading.evaluation,
		s = Page.at(parser),
		c = "\\" + cs;
	// (a text that TikZJax decided, or the text of a meaning, which this procedure opens where it puts it)
	var r: ReturnType<typeof pictureCommand> | {kind: "meaning"; value: MeaningText; rest: string} = pictureCommand(
		parser,
		e,
		cs,
		reading.mathjax
	);
	if (r !== undefined && r.kind === "definition") {
		// (a definition of the picture is read here, in the state of its place; that of MathJax, which reads nothing
		// here, is read by MathJax)
		Page.setAt(parser, r.state);
		stepTo(parser, r.end);
		return true;
	}
	// (the input after the arguments that the macro reads, with the text of the node after it where the macro is at the
	// end of the code before the text: the text taken is put with the value of the macro)
	if (r === undefined) {
		const t = parser.string.slice(parser.i);
		var after = TikzUtil.afterName(c, t);
		var g = TikzUtil.texToken(after, 0);
		var register = c === "\\the" && g.kind === "cs" ? textMeaning(parser, g.text) : undefined;
		if (register !== undefined && register.type !== undefined) {
			/** @branch PictureMacros[if c = \the で、後の名前 g の TextMeaning(parser, g) の型が数か長さ] */
			// (\the\pgfmatrixcurrentrow: section 20)
			r = {kind: "text", value: e.registerText(s, register), rest: TikzUtil.afterName(g.text, after.substring(g.end))};
		} else {
			/** @branch PictureMacros[else of if c = \the で、後の名前 g の TextMeaning(parser,…718646] */
			var m = textMeaning(parser, c);
			if (m === undefined) {
				/** @branch PictureMacros[if m = ⊥] */
				// (a name of the table of the names that TikZJax cannot use, or of those usable at fixed places only
				// (\the, \noexpand), which MathJax does not know either, is that error in the text of a node too:
				// ReportMacroProblem makes it, section 20; another name is for MathJax)
				if (
					(unusable(c) || limited(c)) &&
					parser.configuration.handlers.get(HandlerType.MACRO).applicable(cs) === null
				) {
					throw reportMacroProblem(c, "undefined");
				}
				return undefined;
			}
			// (the text that MathJax reads, from the input; a macro at the end of the code before the text that wants an
			// argument there does not take the text: section 38, issue-macro-takes-node-text)
			var a = e.macroArguments(c, m, UserText.of(t));
			Work.expansions++;
			const meaning = m;
			r = {
				kind: "meaning",
				value: e.inContext(
					s,
					(n) => textMeaning(parser, n),
					(context) => meaning.emit(context, a.args, a.omitted)
				),
				rest: a.rest
			};
		}
	}
	// (past the arguments that TikZJax read, the text put before the rest, and counted, by MathJax's own Macro)
	stepTo(parser, parser.string.length - r.rest.length);
	BaseMethods.Macro(parser, c, r.kind === "meaning" ? openMeaningText(r.value) : r.value, 0);
	return true;
}

/**
 * TextMeaning(parser, c) (section 19): the meaning of the name c in a text of a node that TikZJax looks up, undefined
 * for none: a name that a command of MathJax has defined in the text since it started (mathjaxOnly:
 * \DeclareMathOperator, \Newextarrow …, which MathJax puts in its table of the user's macros) is MathJax's, the last
 * definition; another is looked up by ResolveMeaning in the state of the text at the place of the parser (Page.at).
 * Every place that looks up a name in a text uses it (PictureMacros, the \edef of a text).
 */
/** @spec TextMeaning */
function textMeaning(parser: TexParser, c: string): Meaning | undefined {
	/** @branch TextMeaning[run] */
	var reading = readingOf(parser)!;
	if (reading.mathjax.mathjaxOnly(c)) {
		/** @branch TextMeaning[if c が、文字を読み始めてから MathJax が利用者のマクロの表（new-Command：図の意味…9f2682] */
		return undefined;
	}
	return reading.evaluation.meaning(Page.at(parser), c);
}

/** Correspondence between a MathJax reader's local offsets and its range of the shared grammar input. */
class NativeInput {
	constructor(
		readonly text: string,
		readonly span: AST.SourceSpan,
		readonly original: boolean
	) {}

	range(start: number, end = this.text.length): AST.SourceSpan {
		const input = this.span.input;
		return this.original ? input.span(input.offset(start), input.offset(end)) : this.span.part(start, end);
	}

	end(span: AST.SourceSpan, tokens = false): number {
		const end = tokens ? tokensEnd(span) : span.original.end;
		return this.original ? end : (tokens ? span.input.offset(end) : span.end) - this.span.start;
	}
}

const parserInputs = new WeakMap<TexParser, NativeInput>();

export function parserInput(parser: TexParser): NativeInput {
	const text = parser.string;
	const known = parserInputs.get(parser);
	if (known?.text === text) return known;
	const parent = readingOf(parser)?.activeInput;
	const input = parent?.text === text ? parent : new NativeInput(text, lexTeX(text).span(), true);
	parserInputs.set(parser, input);
	return input;
}

/** MathJax accepts strings. Keep the range alongside its synchronous reading of that string. */
function withNativeInput<T>(reading: NodeTextReading, span: AST.SourceSpan, read: (text: string) => T): T {
	const previous = reading.activeInput;
	const input = new NativeInput(span.text, span, false);
	reading.activeInput = input;
	try {
		return read(input.text);
	} finally {
		reading.activeInput = previous;
	}
}

export function definitionAt(range: AST.SourceSpan, name: string) {
	const rule = TikzUtil.lookup<() => Parser<AST.Def | AST.Let>>(definitionRules, name);
	if (rule === undefined) return undefined;
	const result = readSource(rule(), range);
	return result.kind === "read" ? {stmt: result.value, span: result.span} : undefined;
}

/**
 * The command of the picture that the control sequence c before the TeX code t is at the place of the parser, which
 * PictureMacros reads before the macros:
 * - \% in a day of a calendar: the text of the date of the day in the form of the two letters after it (section 36);
 * - \def, \edef, \let, \newcommand, \renewcommand that the rule of the statement reads: the state after it, and the
 *   length read (with the spaces after a control word at its end, which are no tokens), the body of \edef expanded
 *   with TextMeaning, local to the text; the definition of the name in MathJax then is noted (a \let of a name without
 *   a meaning of the picture is MathJax's: undefined; section 19, the table of the definitions in the text of a node);
 * - else undefined.
 */
function pictureCommand(
	parser: TexParser,
	e: TextEvaluation,
	c: string,
	mathjax: MathjaxNames
): {kind: "definition"; state: Env; end: number} | {kind: "text"; value: string; rest: string} | undefined {
	var s = Page.at(parser);
	if (c === "%") {
		// (\% in a day of a calendar: the date of the day in the form of the two letters after it, as TikZ \lets \% to
		// \pgfcalendarshorthand there, tikzlibrarycalendar.code.tex 363; elsewhere, and before another form, the % of
		// MathJax)
		const t = parser.string.slice(parser.i);
		var date = s.calDay === undefined ? undefined : e.dateText(s, t.substring(0, 2));
		return date === undefined ? undefined : {kind: "text", value: date, rest: t.substring(2)};
	}
	var meaning = function (x: string): Meaning | undefined {
		return textMeaning(parser, x);
	};
	var d = mathjax.mathjaxOnly("\\" + c) ? undefined : definitionAt(parserInput(parser).range(parser.i), c);
	if (d !== undefined) {
		var state = e.define(s, d.stmt, meaning);
		if (state === undefined) {
			return undefined;
		}
		mathjax.keep(d.stmt.cs);
		return {kind: "definition", state: state, end: parserInput(parser).end(d.span, true)};
	}
	return undefined;
}

/**
 * MathjaxNames(o): the names of a text of a node that a command of MathJax defined in the text (\DeclareMathOperator,
 * \Newextarrow …, which MathJax puts in its tables of the user's macros), with the parse options o of the text. The text
 * notes the definition that MathJax has (PageNames.definition) of the names of the picture where it starts and where
 * it defines them (keep); a name is a macro of MathJax alone (mathjaxOnly) when MathJax has a definition of it now that
 * is not the one noted for it and that is no definition of the page with a meaning of the picture (PageNames).
 */
export class MathjaxNames {
	private noted = new Map<string, Macro | undefined>();
	private readonly page: PageNames;

	constructor(options: ParseOptions) {
		this.page = new PageNames(options);
	}

	keep(n: string): void {
		this.noted.set(n, this.page.definition(n));
	}

	mathjaxOnly(n: string): boolean {
		var d = this.page.definition(n);
		return d !== undefined && d !== this.noted.get(n) && !this.page.attached(d);
	}
}

/**
 * A text of a node that TikZJax's postFilter makes the lines of (Typeset 3.): how its lines are made (its line form, its
 * font, and the evaluation of its places), the data-latex of the whole text (\text{…} of the text as written; none for
 * a text without it), and, after the postFilter, its lines, the root of each line (in the size of the font), and the
 * data-latex of the whole text.
 */
interface FilteredText {
	readonly options: TextOptions;
	readonly parts: readonly NodeTextPart[];
	readonly latex: TextLatex;
	readonly written: string | undefined;
	// (the lines and their rows of each part; root: the root that tikzPostFilter makes, the parent of the rows, which
	// TikZJax owns)
	result: {parts: {lines: MathLine[]; rows: MmlNode[]}[]; root: MmlNode; latex: string | undefined} | undefined;
}

// the texts being filtered, by the parse options that read them (TextOptions; the parse options of a math have none)
const filteredTexts = new WeakMap<ParseOptions, FilteredText>();

/**
 * TikZJax's postFilter of the TeX input jax (before those of MathJax, which normalize the lines then): on the parse
 * options of a text of a node (TextOptions), the data-latex of its nodes as the user wrote it (TextNodes; that of the
 * whole text is that of its root: section 39, policy-data-latex), and the lines of the text (Lines), each in the size
 * of the font, the children of a new root. It is the one function of TikZJax that changes the MathML that MathJax made.
 * On the parse options of a math of the page, it only ends the reading of the math (PlaceChain).
 */
export const tikzPostFilter: TikzPostFilter = function (arg: FilterData): void {
	const text = filteredTexts.get(arg.data);
	if (text === undefined) {
		PlaceChain.endMath();
		return;
	}
	const data = arg.data,
		m = data.root,
		textLatex: TextLatex = text.latex;
	/**
	 * TextNodes: the nodes of the MathML of a text, whose TikZ commands (\tikz, \tikzset …) and colors have been
	 * evaluated where MathJax read them: the data-latex of each is what the user wrote (the readers read the parts of the
	 * text as written; a color command has its code as written, writtenColors), but an element that holds the text of a
	 * part (BodyArgument) with the codes around it, of the user or of the reading (the parts, their codes, the scope of a
	 * \color, a math that the code before the text opens), has none: it is no code of the user (section 39,
	 * policy-data-latex). The root of the text has the text as written. The spaces before each \\ of the user are taken
	 * out of the text before it, as the \\ of LaTeX removes them (\unskip). A picture is already in the mstyle that keeps
	 * its size (TextCommand, section 19).
	 */
	/** @spec TextNodes */
	function textNodes(root: MmlNode): void {
		var holders = new Set<MmlNode>();
		root.walkTree(function (node: MmlNode) {
			for (var a = partTexts.has(node) ? node.parent : null; a !== null && a !== root; a = a.parent) {
				holders.add(a);
			}
		});
		root.walkTree(function (node: MmlNode) {
			// (the node of a color command has the code as written: ColorCommand; a holder of a text has none)
			const written = holders.has(node) ? "" : (writtenColors.get(node) ?? node.attributes.getExplicit("data-latex"));
			if (typeof written === "string") {
				// (in the text of a piece of a decoration, the elements have none: the root has the text of the decoration)
				if (written !== "" && textLatex === "as written") {
					node.attributes.set("data-latex", written);
				} else {
					node.attributes.unset("data-latex");
				}
			}
			const parent: MmlNode | null = node.parent;
			const before: MmlNode | undefined =
				parent !== null && (lineEnds.has(node) || partEnds.has(node))
					? parent.childNodes[parent.childNodes.indexOf(node) - 1]
					: undefined;
			const line = before !== undefined && before.isKind("mtext") ? before.childNodes[0] : undefined;
			if (line instanceof TextNode) {
				line.setText(line.getText().replace(/[ \t\r\n]+$/, ""));
			}
		});
	}
	// (the root of the text has the data-latex of the whole text, as the root of a math has that of the math)
	if (text.written !== undefined) {
		m.attributes.set("data-latex", text.written);
	}
	textNodes(m);
	// (the text is the row of its parts, each read at the top level: Typeset; the lines of each by the form of its lines)
	const parts = childrenOf(m).map(function (node, i) {
		const part = text.parts[i];
		const lines = textLines(node, part.form, function (node, children) {
			var attributes = {...node.attributes.getAllAttributes()};
			delete attributes["data-latex"];
			return data.nodeFactory.create("node", node.kind, children, attributes);
		});
		// (each line in the size of the font of the node where the text of its part starts, before the declarations of
		// font, which MathJax applies in their order where they are written (font={P\Large}: P keeps the size before
		// \Large))
		return {
			lines: lines,
			rows: lines.map(function (line) {
				return sized(data, data.nodeFactory.create("node", "mrow", line.nodes), part.start);
			})
		};
	});
	// (the postFilters after this one see all the lines of the text at once, as the MathML of one reading, whose lists of
	// nodes they read)
	const root = data.nodeFactory.create(
		"node",
		"mrow",
		parts.flatMap(function (p) {
			return p.rows;
		})
	);
	text.options.root = root;
	text.result = {parts: parts, root: root, latex: text.written};
};

/** A line of a text in the size of its font (the mathsize of the line, in an mrow), made with the parse options data. */
function sized(data: ParseOptions, line: MmlNode, font: Font): MmlNode {
	var size = TikzUtil.lookup(TikzConstants.fontSizes, font.size) ?? TikzConstants.fontSizes["normalsize"];
	var scale = TikzConstants.inEm(size.size);
	var m = line;
	if (scale !== 1) {
		m = data.nodeFactory.create("node", "mstyle", [m], {mathsize: TikzUtil.fixed(scale * 100) + "%"});
	}
	return data.nodeFactory.create("node", "mrow", [m]);
}

export class Typesetter {
	data: FilterData;
	// the texts typeset for the current picture (Typesetter.collect saves and restores them)
	private texts: TypesetText[];
	// The page metrics are shared by all lines of this item.
	private measureLine?: ReturnType<typeof createLineMeasurer>;

	/** Π of the document of the math (Page.of): the pictures that the typesetter typesets read and change it. */
	get page(): PageState {
		return Page.of(this.data.document);
	}

	/**
	 * @param data the math being read
	 * @param joiningParser the parser of MathJax that read the command of the page that made the typesetter: ParseUtil.
	 *   addArgs takes it when a procedure of the expansion (ExpandTokens, ExpandStatement) joins the value of a macro with
	 *   the text after it, and reads only the options of its configuration, which are those of this math (also while
	 *   the math is read: a fading from a picture of the page). It joins nothing itself: the join is the call of the
	 *   primitive, in those procedures only (rule 5 of .claude/rules/macro-design.md, checked at each call).
	 */
	constructor(
		data: FilterData,
		readonly joiningParser: TexParser
	) {
		this.data = data;
		this.texts = [];
	}

	/**
	 * f, with the texts that it typesets collected apart (a picture of its own: the texts of the picture around it, being
	 * typeset, are kept, and are the texts again after it, also when f stops with an error); gives the result of f and
	 * its texts.
	 */
	collect<T>(f: () => T): {result: T; texts: TypesetText[]} {
		var self = this,
			texts: TypesetText[] = [];
		var result = TikzUtil.withFields<{texts: TypesetText[]}, T>(
			{texts: this.texts},
			function (c) {
				Object.assign(self, c);
			},
			{texts: texts},
			f
		);
		return {result: result, texts: texts};
	}

	/**
	 * The options of the output jax of MathJax for the lines of a text, when the text is typeset (section 39,
	 * policy-line-leading and policy-display-align): the line leading of its line breaks, and the alignment and the
	 * indent of a display, in em (the indent is a length of the output, as MathJax reads it).
	 */
	outputOptions(): {lineLeading: number; displayAlign: string; displayIndent: number} {
		var options = this.data.document.outputJax.options;
		// (options of the output jax, any values of an OptionList, read by their types; the documented defaults when the
		// page gives another: lineleading .2, displayAlign center, displayIndent 0, docs.mathjax.org options/output)
		var linebreaks: unknown = options.linebreaks,
			align: unknown = options.displayAlign,
			indent: unknown = options.displayIndent;
		var leading: unknown =
			typeof linebreaks === "object" && linebreaks !== null && "lineleading" in linebreaks
				? linebreaks.lineleading
				: undefined;
		return {
			lineLeading: typeof leading === "number" ? leading : 0.2,
			displayAlign: typeof align === "string" ? align : "center",
			displayIndent: length2em(typeof indent === "string" || typeof indent === "number" ? indent : 0, 0, 1, 16)
		};
	}

	/** The option maxMacros of the TeX input of MathJax: the most macro substitutions of one reading. */
	maxMacros(): number {
		var n: unknown = this.data.data.options["maxMacros"];
		return typeof n === "number" ? n : 1000;
	}

	/**
	 * The value of a color name for MathJax (section 39): the color that MathJax's own \textcolor gives the name in the
	 * current math (that of its table of the colors, or the name itself, a CSS color, as MathJax takes it), read by
	 * MathJax (MathjaxReads) on the parse options of a reading of TikZJax, which have the data of the packages of the
	 * math: the mathcolor of the node that it makes.
	 */
	mathjaxColor(name: string): string {
		return withTextOptions(this.data.data, this.data.document, function (options) {
			var m = mathjaxReads({configuration: options}, function (): MmlNode {
				return new TexParser("\\textcolor{" + name + "}{x}", {}, options).mml();
			});
			var found: string | undefined = undefined;
			m.walkTree(function (node: MmlNode) {
				var c = node.attributes.getExplicit("mathcolor");
				found = found ?? (c === undefined ? undefined : String(c));
			});
			return found ?? name;
		});
	}

	/**
	 * Typeset(P, t, l) of the specification: reads a text of a node, its first part P (text: the code before its text and
	 * after it, its fonts, the form of its lines and its state: NodeTextPart) with the text t, and the parts that a
	 * \nodepart in it starts, in the text mode once, by MathJax, and typesets and measures the lines of each part (Lines);
	 * its data-latex is that of the whole text (section 39, policy-data-latex). The code before the text of a part is the
	 * input of a reader of its own, so that a command at its end reads the end of that input or takes the text
	 * (BodyArgument), and the reader reads the rest of the part at its end.
	 * @param evaluation the state of the text at its start, which the parser of MathJax keeps (Page.at), the parts that
	 *   a \nodepart starts, and the procedures of the picture that evaluate its places where MathJax reads them: its TikZ
	 *   commands, its colors, its macros and definitions of the picture (PictureMacroMap)
	 */
	/** @spec Typeset */
	typeset(text: NodeTextPart, body: AST.SourceSpan, evaluation: TextEvaluation, latex: TextLatex): TypesetLines {
		/** @branch Typeset[run] */
		// 1. and 2. read with TikZJax's own parse options of the text (TextOptions: the tables of the TeX input jax, and
		// lists of nodes and a root of the text's own, as a text is read while the math around it is read); the colors
		// (TextCommands) get their values of the picture
		var page = this.data.data;
		var self = this;
		return withTextOptions(page, this.data.document, function (options) {
			// (its parsers read Π of the document of the math)
			Page.readWith(options, self.data.document);
			// (the text is read with the packages that TikZJax uses, and the text mode of textmacros with tikz-text, which a
			// page that gives the packages of the text mode as a list without [+] leaves out: a MathJax set up without one of
			// them cannot read it)
			const missing =
				usedPackages.find((name) => !options.packageData.has(name)) ??
				(textModePackages(options).includes(TIKZ_TEXT_PACKAGE) ? undefined : TIKZ_TEXT_PACKAGE);
			if (missing !== undefined) {
				/** @branch Typeset[if あるパッケージ p がない] */
				throw error(
					"the text of a node needs the package " +
						missing +
						" of MathJax" +
						(missing === TIKZ_TEXT_PACKAGE ? "; use {'[+]': [...]}" : "")
				);
			}
			// (the names of the picture, noted where the text starts: MathjaxNames)
			var names = new MathjaxNames(options);
			Object.keys(evaluation.start.V).forEach(function (n) {
				names.keep(n);
			});
			// (the reading of this text, by its parse options: a text in a picture in it has parse options of its own, the
			// next depth, TextOptions)
			var reading = new NodeTextReading(text, body, evaluation, names);
			var read = function (): TypesetLines {
				// (the state of the text is set by the envs of its parsers, local to its groups, as the page state, in a
				// reading of its own from its state at its start: PlaceChain, Page.at)
				// (the parts, in their order: each read at the top level of the text, from its own state, as TikZ makes each
				// a box of its own (tikz.code.tex 3872-3925 and 4293-4345); a \nodepart in one starts the next, NodeTextReading.nextPart)
				var parts: ReadingPart[] = [];
				var m: MmlNode = PlaceChain.within(text.state, function () {
					return options.withTextOptionsFor(function (textOptions) {
						readings.set(textOptions, reading);
						try {
							var nodes: MmlNode[] = [];
							do {
								parts.push(reading.part);
								nodes.push(readPart(textOptions, reading.part.input));
							} while (reading.nextPart());
							return textOptions.nodeFactory.create("node", "mrow", nodes);
						} finally {
							readings.delete(textOptions);
						}
					});
				});
				// 3. the postFilters of the TeX input jax on the text, once (they read the lists of the nodes of one reading):
				// TikZJax's makes its lines (tikzPostFilter), and MathJax's normalize them
				var filtered: FilteredText = {
					options: options,
					parts: parts.map(function (p) {
						return p.input;
					}),
					latex: latex,
					written:
						latex === "as written"
							? textCommand + body.text + "}"
							: latex === "none"
								? undefined
								: latex.decoration.text,
					result: undefined
				};
				filteredTexts.set(options, filtered);
				try {
					options.filter(m);
				} finally {
					filteredTexts.delete(options);
				}
				var result = filtered.result;
				if (result === undefined) {
					throw illegalState("the postFilter of TikZJax is not among the postFilters of the TeX input jax");
				}
				// 4. each line, the root of its own math (taken out of the root that tikzPostFilter made), measured
				var root = result.root;
				return {
					parts: result.parts.map(function (p, i) {
						p.rows.forEach(function (row) {
							root.removeChild(row);
						});
						return {
							part: parts[i].input,
							body: parts[i].body.text,
							lines: p.lines.map(function (line, k) {
								var size = line.end?.attributes.getExplicit("mathsize");
								return {
									...self.measure(p.rows[k]),
									display: line.display,
									extra: line.end === undefined ? undefined : lineEnds.get(line.end)?.extra,
									size: typeof size === "number" ? size : undefined,
									code: line.code
								};
							})
						};
					}),
					latex: result.latex
				};
			};
			readings.set(options, reading);
			try {
				return read();
			} finally {
				readings.delete(options);
			}
		});
	}

	/**
	 * 5. A line of a text measured with the output jax, as the root of a new inline math at the place of the math of the
	 * page and with its metrics: the size of a character that the font of MathJax does not have is
	 * computed from them (unknownText and measureTextNode of the output jax), and the place is where the CHTML output
	 * measures it, so that it is measured as it is drawn (a retry of MathJax for loading a font is not caught).
	 */
	measure(m: MmlNode): TypesetText {
		const {document, math} = this.data;
		this.measureLine ??= createLineMeasurer(document, math, Page.inConvert(document));
		const box = this.measureLine(m);
		if (!box) throw error("the texts of the nodes need an output jax to be measured");
		const {w: width, h: height, d: depth} = box;
		const {h, d} = hboxExtents([{h: height, d: depth}]);

		var typeset: TypesetText = {
			mml: m,
			id: this.texts.length,
			w: TikzConstants.inPt(width),
			h: TikzConstants.inPt(h),
			d: TikzConstants.inPt(d)
		};
		this.texts.push(typeset);
		return typeset;
	}

	/**
	 * ApplyFontDecls(f, ds) of the specification: the font f with each declaration of ds (a size command or a
	 * declaration of the font, \tiny or \bfseries) applied in order, by the tables of section 19 (the size into the
	 * mathsize of the text, the axes of the font set at its start: Typesetter.typeset). The one procedure that applies
	 * the declarations (the statements of the picture, the values of font and node font).
	 */
	/** @spec ApplyFontDecls */
	static applyFontDecls(font: Font, decls: string[]): Font {
		/** @branch ApplyFontDecls[run] */
		var size = font.size;
		var shape: FontShape = {family: font.family, series: font.series, shape: font.shape};
		decls.forEach(function (d) {
			var cs = d.slice(1);
			if (TikzUtil.lookup(TikzConstants.fontSizes, cs) !== undefined) {
				size = cs;
			} else {
				shape = declare(shape, cs) ?? shape;
			}
		});
		return {size: size, family: shape.family, series: shape.series, shape: shape.shape};
	}
}
