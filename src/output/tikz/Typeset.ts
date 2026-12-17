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
// (TextOptions) and filtered by the postFilters of the TeX input jax, and measured by its output jax; the groups of
// the prints of \tikzmath are read the same way where their commands are (ReadGroup).

import TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import type ParseOptions from "@mathjax/src/js/input/tex/ParseOptions.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import {TextNode, AbstractMmlTokenNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {MathItem} from "@mathjax/src/js/core/MathItem.js";
import type {MathDocument} from "@mathjax/src/js/core/MathDocument.js";
import {error, illegalState, limited, notRight, reportMacroProblem, unusable} from "../../core/tikz/TikzError.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import type {FontShape} from "../../util/tikz/TikzConstants.js";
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
import {select, simpleNames} from "./Fonts.js";
import type {Selection} from "./Fonts.js";
import {definitionRules, fontArity, selectionCommands} from "../../input/tikz/TikzParser.js";
import type {Parser, SourceOrigin} from "../../fp/Parsers.js";
import {Work} from "../../fp/Work.js";
import {lexTeX, readSource, scan, tokensEnd} from "../../input/tikz/TexInput.js";
import type {AST, TextTikzCommand} from "../../input/tikz/TikzNodes.js";
import {isTextParser, TextMathReader, textReaderClass, useTextReaderHooks} from "./MathJaxClasses.js";
import type {MathReading} from "./MathJaxClasses.js";
import {createLineMeasurer} from "./MeasureText.js";
import {PageNames} from "./PageNames.js";
import {applicableMacroMap} from "./MathJaxMacroMap.js";
import {textMacrosRecord, withTextOptions} from "./TextOptions.js";
import type {TextOptions} from "./TextOptions.js";
import {Page} from "./Page.js";
import type {PageState} from "./Page.js";
import {PlaceChain} from "./PlaceChain.js";
import type {TextExtents} from "./NodeShapes.js";
import type {EnvList} from "@mathjax/src/js/input/tex/StackItem.js";
import {normalFont} from "./Env.js";
import {meaningLatex, meaningLength, openMeaningText} from "./MeaningText.js";
import type {
	CommandSite,
	Env,
	Font,
	FontKeyValue,
	Meaning,
	MeaningContext,
	MeaningLookup,
	WrittenArguments
} from "./Env.js";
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
const declaredFonts = new WeakMap<EnvList, Selection>();

/** The state of the text mode at the end of a text: the axes of its font and its color. */
export interface TextState {
	font: FontShape;
	color: string | undefined;
}

/**
 * TextReading of the specification (section 19): a text being read by TikZJax, the text of a node or the group of a
 * print (ReadGroup). How its places are evaluated (TextEvaluation); the names that MathJax defines in it (MathjaxNames);
 * its readers (each a reader of the text mode or of a math on a code, a line, the scope of a color or a text), each with
 * its start, from which it gets its state; and whether a meaning put a text made of a value in it. Every parser of the
 * text finds it by its parse options (readingOf). A group of a print has no parts, no lines and no codes around its text:
 * those of a text of a node are NodeTextReading's.
 */
export class TextReading {
	/** The starts of the readers of the text, by the number that the env of each reader has (READER). */
	readonly readers: ReaderStart[] = [];
	/**
	 * The reader at the end of the input of the code before the text of the part, which reads the rest of the part at
	 * the end of its input (its text, if no command took it, and the code after it): that of the code before the text,
	 * or that of the scope of a \color that reaches its end (ColorCommand); none in a group of a print.
	 */
	rest: ReaderStart | undefined = undefined;
	activeInput?: NativeInput;
	/**
	 * Whether a built-in meaning put the text of a value in the text (PictureMacros): then the elements of the text have
	 * no data-latex (section 39, policy-data-latex; FinishText).
	 */
	made = false;

	/**
	 * @param start the font where the text starts, for a place without a font of its own
	 * @param mathjax the names of the picture, noted where the text starts and where it defines them (MathjaxNames)
	 * @param origin the outside of the text (Γ.place.origin): the page, or a picture, whose policy of the colors the
	 *   color commands of the text follow (ColorCommand)
	 */
	constructor(
		private readonly start: Font,
		readonly evaluation: TextEvaluation,
		readonly mathjax: MathjaxNames,
		readonly origin: "page" | "picture"
	) {}

	/** The font of the text where it starts, for a place without a font of its own. */
	get font(): Font {
		return this.start;
	}

	/** The form of the lines of the text, undefined for a text without lines (a group of a print). */
	get form(): LineForm | undefined {
		return undefined;
	}

	/** The value of font or node font being read, which the errors name; undefined for none. */
	get diagnostic(): FontKeyValue | undefined {
		return undefined;
	}

	/** The top level of the line of the text being read; undefined for a text without lines. */
	get line(): TextLine | undefined {
		return undefined;
	}

	/** The text of a node that this reading is, with its parts; undefined for a group of a print. */
	get node(): NodeTextReading | undefined {
		return undefined;
	}
}

/**
 * NodeTextReading of the specification (section 19): a text of a node being read, a TextReading with its parts. The
 * part being read (the code before its text, its text and the code after it: TextBox gives them apart, and none has
 * anything of TikZJax), with the state where the reading of its text starts, the part that a \nodepart in it starts
 * after it, and the line of the text being read.
 */
export class NodeTextReading extends TextReading {
	/** The part being read. */
	part: ReadingPart;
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
		override readonly evaluation: NodeTextEvaluation,
		mathjax: MathjaxNames
	) {
		super(first.start, evaluation, mathjax, "picture");
		this.part = {input: first, body: body};
	}

	/** The form of the lines of the part being read. */
	override get form(): LineForm {
		return this.part.input.form;
	}

	/** The font of the node of the part being read (with its node font), for a place without a font of its own. */
	override get font(): Font {
		return this.part.input.start;
	}

	/** This text of a node. */
	override get node(): NodeTextReading {
		return this;
	}

	override get diagnostic(): FontKeyValue | undefined {
		return this.part.diagnostic;
	}

	/**
	 * The top level of the line of the text being read (BodyArgument: of the paragraph, with text width); undefined
	 * before and after the text of the part.
	 */
	override get line(): TextLine | undefined {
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
		this.part = {input: this.evaluation.part(next.name, next.options), body: next.body};
		return true;
	}
}

/** A part of a text of a node being read (NodeTextReading): what TextBox gives of it, and how far it is read. */
interface ReadingPart {
	readonly input: NodeTextPart;
	/** Its text, undefined once a reader reads it (BodyArgument). */
	body: AST.SourceSpan | undefined;
	/** The code before its text that is being read, undefined after the last one (AdvanceBefore). */
	step?: BeforeText;
	/** The value of font or node font that is being read, which the errors name. */
	diagnostic?: FontKeyValue;
	/** The font selected at the end of the code of font, which the distances of the lines have (TextBox). */
	spacing?: Font;
}

/** What a \nodepart[o]{n} leaves (TextCommands.nodePart): the name n and the options o of the next part, and its text (the rest of the text). */
interface PartBreak {
	readonly name: string;
	readonly options: AST.SourceSpan | undefined;
	readonly body: AST.SourceSpan;
}

/**
 * ReaderState (section 19): the state where a reader of a text starts (of a node, or of the group of a print, where it
 * is that of the reader of the command of the print, with the state of the evaluation then): the env, the state of the
 * font (else that of the env), the state of TikZ.
 */
interface ReaderState {
	readonly env: EnvList;
	readonly font: Selection | undefined;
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
	readonly start: ReaderState;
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

// the field of the env of a reader of a text that holds the number of its start (TextReading.readers)
const READER = "tikzjaxReader";

// the text being read, by the parse options that read it (its TextOptions, their text mode and the inner text mode
// of internalMath): every parser of the text, at any depth, has one of them as its configuration (Typeset and
// ReadGroup set it for the time of the text: WithReading)
const readings = new WeakMap<ParseOptions, TextReading>();

/** A parser, or what reads as one, by its parse options (a TexParser, a TextParser, or the options alone). */
type ConfiguredParser = {readonly configuration: ParseOptions};

/** The text that the parser reads, undefined outside one (the math of the page). */
export function readingOf(parser: ConfiguredParser): TextReading | undefined {
	return readings.get(parser.configuration);
}

/** The text of a node that the parser reads, undefined outside one (the math of the page, the group of a print). */
function nodeReadingOf(parser: ConfiguredParser): NodeTextReading | undefined {
	return readingOf(parser)?.node;
}

/**
 * f, with the reading registered for the parse options of the text: the options of its maths, those of its text mode,
 * and those of the inner text mode of internalMath (TextOptions), taken away after f, also when f stops with an error.
 */
function withReading<T>(reading: TextReading, options: readonly ParseOptions[], f: () => T): T {
	options.forEach((o) => readings.set(o, reading));
	try {
		return f();
	} finally {
		options.forEach((o) => readings.delete(o));
	}
}

/** The start of the reader p of a text (readText), undefined for another parser (one that MathJax made in it). */
function readerStartOf(parser: TexParser, reading: TextReading): ReaderStart | undefined {
	var n = envNumber(parser.stack.env, READER);
	var start = n === undefined ? undefined : reading.readers[n];
	return start?.reader === parser ? start : undefined;
}

/** A declaration of the font in a text: one that the user wrote, with its arguments, or one without an argument, made here. */
export type DeclarationSource = {readonly kind: "written"; readonly span: AST.SourceSpan} | AST.SimpleFontDeclaration;

/**
 * TextEvaluation of the specification (section 19): the evaluation of the places of a text (of a node, or the group of
 * a print), which MathJax reads on the state of the text, in the context where the text is read: the state at its
 * start, and the procedures of the picture or of the page on the state of a place, which the parser of MathJax keeps
 * in its env, local to the groups of the text (Page.at, Page.setAt): a TikZ command of the text (a picture, \tikzset …)
 * with the font of its place, the value of a color argument of a color command (TextColor), the meaning of a name in
 * the state of a place (ResolveMeaning, for TextMeaning), the steps of PictureMacros (MacroArguments, and the text that
 * a meaning gives, run in the drawing context on the state of a place, as the color and the definitions of a text are,
 * with the names looked up by TextMeaning: Γ.lookup), and a definition (\def, \edef, \let, \newcommand, \renewcommand:
 * the statement, evaluated as in the picture, local to the text, the names looked up by TextMeaning; undefined for a
 * \let of a name without a meaning of the picture, which is MathJax's: MathJax reads it), and the state of the font
 * after a declaration of the text (ReadFontDecl, the names looked up by TextMeaning too).
 */
export interface TextEvaluation {
	readonly start: Env;
	fontDeclaration(
		state: Env,
		lookup: MeaningLookup,
		font: Selection,
		source: DeclarationSource,
		input: FontKeyValue | undefined
	): Selection;
	command(command: TextTikzCommand, site: CommandSite, state: Env, font: Font, lookup: MeaningLookup): Env;
	color(P: string, m: UserText | undefined, c: UserText, state: Env): ForegroundColor;
	meaning(state: Env, n: string): Meaning | undefined;
	macroArguments(n: string, m: Meaning, a: WrittenArguments): {args: UserText[]; rest: UserText; omitted: boolean};
	inContext<T>(state: Env, lookup: MeaningLookup, run: (context: MeaningContext) => T): T;
	define(state: Env, stmt: AST.Def | AST.Let, lookup: MeaningLookup): Env | undefined;
}

/**
 * The evaluation of the places of a text of a node (TextBox of the specification): that of a text, with the part that
 * a \nodepart[o]{n} starts (its state and codes: PartState and PartCodes of section 28) and the color of the key text
 * in a state of the text (KeyColor).
 */
export interface NodeTextEvaluation extends TextEvaluation {
	part(name: string, options: AST.SourceSpan | undefined): NodeTextPart;
	keyColor(state: Env): ForegroundColor | undefined;
}

/**
 * A meaning that PictureMacros puts, with how it reads its arguments (MacroArguments) and the context where its text is
 * made: given for an indexed variable of \tikzmath of the page (PageVariable: its meaning attached to the name, in the
 * page state of the place), and made from the reading of a text of a node for a name of the text (TextMeaning, in the
 * state of the text).
 */
export interface MeaningCall {
	readonly meaning: Meaning;
	macroArguments(n: string, m: Meaning, a: WrittenArguments): {args: UserText[]; rest: UserText; omitted: boolean};
	inContext<T>(run: (context: MeaningContext) => T): T;
}

/**
 * The end of a line of a text (a property of the line break that TextCommands.lineBreak puts): the d of its \\[d], and
 * the font where d is read: that selected at the \\ of a paragraph, undefined for that of the distances of the lines.
 */
interface LineEnd {
	extra: UserText | undefined;
	lengthFont: Font | undefined;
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
 * A typeset line of a text: whether it is a display, and the \\[d] that ends it, if any; or the code before or after
 * the text of its part, out of its lines (code: Lines).
 */
export interface TypesetLine extends TypesetText {
	display: boolean;
	end: LineEnd | undefined;
	code: PartCode | undefined;
}

/**
 * A typeset text of a node (Typeset): its parts, each with its lines and the font of their distances, and the data-latex
 * of the whole text.
 */
export interface TypesetLines {
	parts: {part: NodeTextPart; spacing: Font; lines: TypesetLine[]}[];
	latex: string | undefined;
}

/** The declarations of the fonts and the sizes, which TikzConfiguration registers in the text mode of the nodes. */
export const fontDeclarations = [...simpleNames, ...selectionCommands, ...TikzConstants.sizeNames];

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

/**
 * RequirePackages(o) (section 19): a text that TikZJax reads (the text of a node, or the text of a print) is read with
 * the packages that TikZJax uses, and the text mode of textmacros with tikz-text, which a page that gives the packages
 * of the text mode as a list without [+] leaves out: a MathJax set up without one of them cannot read it. Typeset and
 * ReadGroup check it with the parse options o of the text, before the text mode is read; the error names no node, as
 * the text of a print is none.
 */
/** @spec RequirePackages */
function requirePackages(options: ParseOptions): void {
	const missing =
		usedPackages.find((name) => !options.packageData.has(name)) ??
		(textModePackages(options).includes(TIKZ_TEXT_PACKAGE) ? undefined : TIKZ_TEXT_PACKAGE);
	if (missing !== undefined) {
		throw error(
			"the text needs the package " +
				missing +
				" of MathJax" +
				(missing === TIKZ_TEXT_PACKAGE ? "; use {'[+]': [...]}" : "")
		);
	}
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

/**
 * TextSizePt(n): the size (pt) that the letters of a text have after the size command \n, as the text mode of MathJax has
 * it (\huge is 1.73em there, and 1.728em in a picture: PictureSize), or undefined for another command.
 */
/** @spec TextSizePt */
function textSize(name: string): number | undefined {
	if (!TikzConstants.sizeNames.includes(name)) {
		return undefined;
	}
	const factor = Number(mapCommand("text-macros", name)?.args[0]);
	return Number.isFinite(factor) && factor > 0 ? TikzConstants.inPt(factor) : undefined;
}

/** CurrentSelection(p): the state of the font at the place of the parser p of a text (PlaceChain). */
/** @spec CurrentSelection */
function currentSelection(parser: TexParser): Selection {
	return PlaceChain.first(parser, (e) => declaredFonts.get(e)) ?? select(readingOf(parser)!.font);
}

/** FontEnv(f, g): the env of MathJax that gives the letters the font f in a place of the font g. */
/** @spec FontEnv */
function fontEnv(font: Font, before: Font): EnvList {
	return font.size === before.size
		? {mathvariant: variantOf(font)}
		: {mathvariant: variantOf(font), mathsize: TikzConstants.inEm(font.size)};
}

/** TextDeclaration(p, d): the state of the font after the declaration d at the place of the parser p of a text. */
/** @spec TextDeclaration */
function textDeclaration(parser: TexParser, source: DeclarationSource): Selection {
	/** @branch TextDeclaration[run] */
	const reading = readingOf(parser)!;
	return reading.evaluation.fontDeclaration(
		Page.at(parser),
		textLookup(reading),
		currentSelection(parser),
		source,
		reading.diagnostic
	);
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
// the CSS value of the reference color of the text (ColorCSS of Colors.base, currentColor): the color of the text
// where it is drawn, which the texts of the nodes are read with (env color, which \rule takes too), and which MathJax
// gives the color commands (Foreground)
const CURRENT = Colors.css(Colors.base, "table").value;

/**
 * A part of a text of a node as TextBox gives it Typeset (PartState and PartCodes of section 28): its name, the code
 * before its text (that of the node font of the node, then of font and execute at begin node: BeforeText), the code
 * after it (execute at end node), the font before node font, from which the code before the text is read
 * (font={P\bfseries} leaves P in it), the font of the node (with node font: that of its lengths), the
 * form of its lines, and the state where it starts (the state of the text with every <name> node part and the options
 * of the part). Each code is what the user wrote: TikZJax puts nothing of its own in them. The color of the key text is
 * read in the state of the part (TextEvaluation.keyColor), where the part and where its text start.
 */
export interface NodeTextPart {
	readonly name: string;
	readonly before: BeforeText;
	readonly after: AST.SourceSpan;
	readonly incoming: Font;
	readonly start: Font;
	readonly form: LineForm;
	readonly state: Env;
}

/**
 * A code before the text of a part (PartCodes), each read by the same reader after the one before it: its key, undefined
 * for the codes of execute at begin node, and the code after it.
 */
export interface BeforeText {
	readonly key: FontKeyValue["key"] | undefined;
	readonly span: AST.SourceSpan;
	readonly next?: BeforeText;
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
		var reading = nodeReadingOf(reader);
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
 * AdvanceBefore(p) (section 19): the reader p, at the end of a code before the text of the part, goes on into the next
 * code, in its state there (one list of tokens for TikZ); whether there was one. The code of node font acts for the node
 * before its text (\tikz@node@font … \selectfont of the box: tikz.code.tex 3857, pgfcorescopes.code.tex 741-757), so
 * that what it requested is selected at its end (in the text mode: a math has no letters of the text), and the code of
 * font gives the font of the distances of the lines (TextBox).
 */
/** @spec AdvanceBefore */
function advanceBefore(reader: TexParser, part: ReadingPart): boolean {
	/** @branch AdvanceBefore[run] */
	const step = part.step;
	if (step === undefined) {
		/** @branch AdvanceBefore[if 読んでいるコード = ⊥] */
		return false;
	}
	part.diagnostic = undefined;
	if (step.key === "/tikz/node font" && isTextParser(reader)) {
		/** @branch AdvanceBefore[if node font のコードの終わりで、p が文字モード] */
		const font = currentSelection(reader);
		if (font.selected !== font.requested) {
			/** @branch AdvanceBefore[if 指定が選択と違う] */
			TextCommands.fontDeclaration(reader, "\\selectfont");
		}
	}
	if (step.key === "/tikz/font") {
		/** @branch AdvanceBefore[if font のコードの終わり] */
		part.spacing = currentSelection(reader).selected;
	}
	if (step.next === undefined) {
		/** @branch AdvanceBefore[if 次のコード = ⊥] */
		part.step = undefined;
		return false;
	}
	startBefore(part, step.next);
	readOn(reader, step.next.span);
	return true;
}

/** StartBefore(c): the code c before the text of the part is being read; the errors name its key and its value. */
/** @spec StartBefore */
function startBefore(part: ReadingPart, step: BeforeText): void {
	part.step = step;
	part.diagnostic = step.key && {key: step.key, span: step.span};
}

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
	/** @branch ReadPartRest[run] */
	// (the readers of the rest are in the places of this one: PlaceChain)
	PlaceChain.visit(reader);
	if (advanceBefore(reader, reading.part)) {
		/** @branch ReadPartRest[if AdvanceBefore(p)] */
		return true;
	}
	var text = bodyArgument(reader, {}, undefined, Page.at(reader));
	if (text !== undefined) {
		/** @branch ReadPartRest[if n ≠ ⊥] */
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
	parser: ConfiguredParser,
	start: ReaderState,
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
	var reading = nodeReadingOf(parser)!;
	const first = part.incoming;
	startBefore(reading.part, part.before);
	const plain =
		first.family === normalFont.family && first.series === normalFont.series && first.shape === normalFont.shape;
	var c = reading.evaluation.keyColor(part.state);
	var state = part.state.duplicate();
	state.cur = c?.value ?? state.cur;
	var start: ReaderState = {
		env: {...(plain ? {} : {mathvariant: variantOf(first)}), color: CURRENT},
		font: select(first),
		state: state
	};
	return readText(parser, start, part.before.span, undefined, true);
}

/**
 * BodyArgument(p, env, f, place) (section 19): the text of a node, typeset once, where it is read, in the state there
 * (place: that of p, or that of the scope of the color command that takes the text): at the end of the input of
 * the reader p of the code before it, or where a command there reads a text argument (the public readers of MathJax
 * ParseArg and ParseTextArg, a text command of the fonts, the text argument of a color command), as TikZ puts the
 * \bgroup of the text there (tikz.code.tex 3892-3902). Its start state: the env of the place with env, the axes of the
 * font f (else those of the place), and the color of the key text (text=), the foreground of the text (Foreground: in
 * its scope the text has the current color). The state of TikZ of the text: that of the place without the keys of the
 * text of the node (TextReset), whose current color is the reference color of the text, the color around it (the
 * color . of a color expression in it).
 * Undefined where p has no text to give or is not at the end of its input: the command reads the end of the input
 * (MathJax's error, which names it), as a command that wants a value does.
 */
/** @spec BodyArgument */
function bodyArgument(parser: TexParser, env: EnvList, font: Selection | undefined, place: Env): MmlNode | undefined {
	/** @branch BodyArgument[run] */
	var reading = nodeReadingOf(parser);
	var body = textLeft(parser);
	if (reading === undefined || body === undefined) {
		/** @branch BodyArgument[if p に残りの文字がないか、p が入力の終わりにない] */
		return undefined;
	}
	// (the color of the key text where the text starts, after the code before it, which may define what it names:
	// \tikz@textcolor in the \bgroup of the text, tikz.code.tex 3892-3902), whose color . is the reference color of the
	// text, mixed once (section 38, issue-text-color-mixed-once). A color with a part of that color, the color of the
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
	var start: ReaderState = {
		env: {...parser.stack.env, ...env, ...(c === undefined ? {} : {color: CURRENT, mathcolor: CURRENT})},
		font: font ?? currentSelection(parser),
		state: state
	};
	reading.part.body = undefined;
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
 * whose reference color is that of the text, the color around the scope (F.around), and in it the texts and the maths
 * are drawn in the current color (an mstyle of mathcolor currentColor, as their readers have env color and mathcolor
 * currentColor), as are the rules, the backgrounds, the pictures (whose reference color is the color of the text of
 * the scope) and the boxes (their contents are read in
 * the scope). TikZ sets the color from its declaration to the end of its group, and all that is drawn there has it.
 */
/** @spec Foreground */
function foreground(options: ParseOptions, color: ForegroundColor, node: MmlNode): MmlNode {
	var ink = options.nodeFactory.create("node", "mstyle", [node], {mathcolor: CURRENT});
	return options.nodeFactory.create("node", "mrow", [ink], {style: "color: " + color.css});
}

/**
 * The text of a node that the reader p of the code before it has left where p is at the end of its input, which a
 * command there takes as its text argument (BodyArgument); undefined for none. A command at the end of a code before
 * the text that another code follows reads on in that one (AdvanceBefore).
 */
/** @spec TextLeft */
function textLeft(parser: TexParser): AST.SourceSpan | undefined {
	/** @branch TextLeft[run] */
	var reading = nodeReadingOf(parser);
	if (
		reading === undefined ||
		reading.rest === undefined ||
		reading.rest !== readerStartOf(parser, reading) ||
		reading.part.body === undefined ||
		parser.GetNext() !== ""
	) {
		/** @branch TextLeft[if p が残りを読む読み手でないか、本文が読まれたか、p が入力の終わりにない] */
		return undefined;
	}
	return advanceBefore(parser, reading.part)
		? /** @branch TextLeft[if AdvanceBefore(p)] */ undefined
		: reading.part.body;
}

/**
 * The commands of TikZJax in the TeX input of MathJax (Typeset of the specification, 1.): \color and \textcolor
 * with the colors of TikZ in the texts of the nodes, the fonts, the lines and the \verb of the texts of the nodes. They
 * are in the tables of the configurations of TikZJax (the math, and the text mode: tikz-text), before those of MathJax,
 * so that they work in the macros too; where a command is not that of TikZJax (outside a text reading: the text of a
 * node or the group of a print; the lines and the parts belong to a text of a node only), it gives false, and the next
 * table, that of MathJax, reads it (in the math of the page and in a print of the page, \color and \textcolor are those
 * of MathJax: ColorCommand, section 39, policy-page-colors).
 */
export const TextCommands = {
	/**
	 * A declaration of LaTeX (\itshape …): in the text of a node, it sets its axis of the font of the text, to the
	 * end of the group, as TeX declares it (section 19), by the command of the text mode that sets a variant
	 * (SetFont of textmacros, the method of \rm); in the math of the page, the TeX input of MathJax reads it (it has
	 * none: false leaves it to the next table).
	 */
	/** @spec FontDeclaration */
	fontDeclaration: function (parser: TexParser, name: string): ParseResult {
		/** @branch FontDeclaration[run] */
		var setFont = mapCommand("text-macros", "rm");
		if (readingOf(parser) === undefined || setFont === undefined) {
			return false;
		}
		const env = parser.stack.env;
		const n = fontArity(name);
		let source: DeclarationSource = {kind: "simple", name: name};
		if (n > 0) {
			/** @branch FontDeclaration[if n > 0] */
			const from = commandStart(parser, name);
			const input = readingOf(parser)!.diagnostic;
			for (let i = 0; i < n; i++) {
				if (input !== undefined && parser.GetNext() === "") {
					/** @branch FontDeclaration[if I ≠ ⊥ で、引数が n 個ない] */
					throw notRight(input.key, input.span.text);
				}
				parser.GetArgument(name);
			}
			source = {kind: "written", span: parserInput(parser).range(from, parser.i)};
		}
		if (name === "\\usefont" || name === "\\selectfont") {
			/** @branch FontDeclaration[if c が \usefont か \selectfont] */
			// (\ignorespaces at the end of \usefont, and the space after a control word)
			parser.GetNext();
		}
		const before = currentSelection(parser);
		const f = textDeclaration(parser, source);
		declaredFonts.set(env, f);
		if (f.selected === before.selected) {
			/** @branch FontDeclaration[if 選択が変わらない] */
			return undefined;
		}
		const result = setFont.func(parser, name, variantOf(f.selected));
		const rendered = textSize(name.slice(1));
		if (rendered !== undefined || f.selected.size !== before.selected.size) {
			/** @branch FontDeclaration[if c が大きさの命令か、選択の大きさが変わる] */
			const setSize = mapCommand("text-macros", "normalsize");
			if (setSize === undefined) {
				throw illegalState("no size command in the text mode of MathJax");
			}
			setSize.func(parser, name, TikzConstants.inEm(rendered ?? f.selected.size));
		}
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
	/** @spec FontCommand */
	fontCommand: function (parser: TexParser, name: string): ParseResult {
		/** @branch FontCommand[run] */
		if (readingOf(parser) === undefined) {
			return false;
		}
		var cs = name.slice(1);
		var declaration = textFontCommandTable[cs];
		if (declaration === "") {
			var shape = TextCommands.textFont(parser).shape;
			declaration = shape === "it" || shape === "sl" ? "upshape" : "itshape";
		}
		if (textLeft(parser) !== undefined) {
			/** @branch FontCommand[if TextLeft(p) ≠ ⊥] */
			const f = textDeclaration(parser, {kind: "simple", name: "\\" + declaration});
			const env = fontEnv(f.selected, currentSelection(parser).selected);
			parser.Push(bodyArgument(parser, env, f, Page.at(parser))!);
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
		var f = PlaceChain.first(parser, (e) => declaredFonts.get(e))?.selected;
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
	/** @spec LineBreak */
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
		var paragraph = reading.form?.paragraph === true;
		var line = paragraph ? undefined : reading.line;
		// (before the text of a node without text width, the code of execute at begin node runs before the
		// alignment starts, \tikz@atbegin@node and \tikz@halign@check, tikz.code.tex 3883-3893: there a \\ is in a box
		// of TeX, and breaks no line; the code after the text too, which runs after the alignment; a text without lines,
		// the group of a print, is neither a paragraph nor a line, and its \\ breaks no line either)
		if (!paragraph && line === undefined) {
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
		lineEnds.set(node, {
			extra: d === undefined ? undefined : UserText.of(d),
			lengthFont: line === undefined ? currentSelection(parser).selected : undefined
		});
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
		const text = reading.node;
		if (
			text === undefined ||
			line === undefined ||
			readerStartOf(parser, reading)?.line !== line ||
			parser.envStack.length !== 0
		) {
			throw error("\\nodepart in braces or outside the text, in the text of a node");
		}
		// (the spaces before it are taken out of the text before it by TikZJax's postFilter, as before a \\: TextNodes)
		TextCommands.saveText(parser);
		var node = parser.create("node", "mrow", []);
		partEnds.add(node);
		parser.Push(node);
		text.next = {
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
		var paragraph = reading.form?.paragraph === true;
		if (dollars && !(paragraph && twice)) {
			return textMath(parser, "$");
		}
		if (!paragraph) {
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

	/** The state of the text mode of a group (the env of textmacros): the axes of its font and its color. */
	textState: function (parser: TexParser): TextState {
		var env = parser.stack.env;
		return {font: TextCommands.textFont(parser), color: envText(env, "mathcolor")};
	},

	/**
	 * PlaceSize(p, b): the size (pt) that TeX gives a picture at the place of the parser (section 19, TextCommand): the
	 * innermost size of the places that enclose it (PlaceChain), math and text alike: \large of the math mode (env.size,
	 * BaseMethods.SetSize), the size requested by the declarations of the text of a node, or the size of a text of
	 * MathJax (env.mathsize); the base size b for none (that of the text or of the page state). A script or a part of a
	 * fraction does not change it: a picture is not scaled there, and 1em is the size around.
	 */
	/** @spec PlaceSize */
	placeSize: function (parser: TexParser, base: number): number {
		const size = PlaceChain.first(parser, (e) => {
			const math = envNumber(e, "size");
			if (math !== undefined) {
				return TikzConstants.inPt(math);
			}
			const font = declaredFonts.get(e);
			if (font !== undefined) {
				return font.requested.size;
			}
			const text = envNumber(e, "mathsize");
			return text === undefined ? undefined : TikzConstants.inPt(text);
		});
		return size ?? base;
	},

	/** RequestedFont(p): the font requested at the place of the parser p of the text of a node (PlaceChain), or undefined. */
	/** @spec RequestedFont */
	requested: function (parser: TexParser): Font | undefined {
		return PlaceChain.first(parser, (e) => declaredFonts.get(e))?.requested;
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
	const font = currentSelection(parser);
	if (font.requested.size !== font.selected.size) {
		// (a math has the font requested where it starts: \everymath, \check@mathfonts of LaTeX)
		mml = parser.create("node", "mstyle", [mml], {mathsize: TikzConstants.inEm(font.requested.size)});
	}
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
 * The table of MathJax that reads the macros of the picture in a text reading (the text of a node or the group of a
 * print: TODO.md ②), before the commands of
 * MathJax (a macro that \def makes is before a command of the same name, as in TeX). It is in the commands of the math
 * and of the text mode; it knows no command by name (contains: the tables of MathJax are as they are), and reads, where a
 * control sequence is:
 * - a definition (\def, \edef, \let), with the rule and the evaluation of the statement of the picture, into the table
 *   of the environment of the parser, local to its group as in TeX;
 * - a macro of the table (PictureMacros), whose value, its length counted in the total of the expansions (Charge),
 *   MathJax puts before the text after it and counts (ParseUtil.addArgs and checkMaxMacros, as for its own macros).
 * Outside a text reading, and for another control sequence, the next table reads it.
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
 * ColorCommand(p, c) (section 19): the color command c in a text reading whose outside is a picture (the text of a
 * node, or the group of a print in it or in the picture), in the mode of the table that reads it
 * (TextCommands.colorText): each color argument (after its optional [model]) is a color of TikZ, whose value TikZJax
 * decides in the state of the text at its place (TextColor); MathJax reads the command as written with each color
 * argument replaced by its value (a foreground color, of \color and \textcolor, by currentColor: the command is in the
 * scope of that color, Foreground; a color of a box, its CSS value) and [model] left out (and, for \color, the text of
 * its scope, to ColorScopeEnd), where its own command reads it (MathjaxReads). The node of the command is MathJax's,
 * made again with its text argument read in the scope (in the text mode) and without the data-latex of what TikZJax gave
 * MathJax; it has the data-latex of the code as written (writtenColors, which TextNodes gives it). Where the command
 * reaches the end of the input of the reader of the code before the text (a text argument there, or the scope of
 * \color), it takes the rest of the text (BodyArgument; the reader of the scope reads the rest). Outside the pictures,
 * on the page and in a text whose outside is the page (the group of a print there: TextReading.origin), the commands
 * of MathJax (policy-page-colors).
 */
/** @spec ColorCommand */
function colorCommand(parser: TexParser, name: string, mode: "text" | "math"): ParseResult {
	/** @branch ColorCommand[run] */
	var reading = readingOf(parser);
	var start = commandStart(parser, name);
	// (the command that TikZJax gives MathJax (MathjaxReads) is MathJax's)
	if (reading === undefined || reading.origin === "page" || handedToMathjax(parser, start)) {
		/** @branch ColorCommand[if R = ⊥ か、R の外がページか、c が MathjaxReads の渡した命令] */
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
					{env: env, font: text ? currentSelection(parser) : undefined, state: inner},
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
					{env: env, font: currentSelection(parser), state: undefined},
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
							{env: inner, font: currentSelection(parser), state: undefined},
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
export function mathjaxReads<T>(parser: ConfiguredParser, read: () => T, command: HandedCommand = () => false): T {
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
export function handedToMathjax(parser: ConfiguredParser, at: number): boolean {
	return at === 0 && handed.get(parser.configuration)?.depth === parser.configuration.parsers.length;
}

/** The first command of this reader normally falls through to MathJax. A page declaration observes its native end. */
export function handedCommand(parser: ConfiguredParser, at: number): HandedCommand | undefined {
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
 * PictureMacros(parser, c, page) (section 19, for PictureMacroMap, and for an indexed variable of \tikzmath of the
 * page, PageVariable, which gives page: its meaning and the page state of the place, where its text is made): the
 * control sequence c in the code that the user wrote in a text reading (the text of a node or the group of a print),
 * with the macros of the picture at the place
 * of the parser. A definition of the picture is read here (pictureCommand). Else the meaning (TextMeaning, or that of
 * page) is that of
 * - the name after \the, where it is a number or a length (it puts its value, also without \the);
 * - \% with the two letters after it, where this name has one: a date in a day of a calendar (\%d-: section 20);
 * - c,
 * and the text that the meaning puts (its emit), with the arguments that it reads from the text after it
 * (MacroArguments), goes before the rest of the input: every text that TikZJax puts here is that of a meaning, which
 * has its source. MathJax reads the text put again with the text after it (ParseUtil.addArgs) and counts it
 * (checkMaxMacros), as for its own macros, so the names in it are looked up where MathJax reads them. Another name is
 * for the next table of MathJax. A text of a value put so (MeaningLatex) is noted in the reading of the text: its
 * elements have no data-latex.
 */
/** @spec PictureMacros */
export function pictureMacro(parser: TexParser, cs: string, page?: MeaningCall): ParseResult {
	/** @branch PictureMacros[run] */
	const reading = readingOf(parser),
		c = "\\" + cs;
	// (the name n whose meaning is put, with how it is called, and the input t after it: the text of the code of the
	// user that the parser reads, with the text of the node after it where the macro is at the end of the code before
	// the text: the text taken is put with the value of the macro)
	let n = c,
		call: MeaningCall,
		t = parser.string.slice(parser.i);
	if (page !== undefined) {
		/** @branch PictureMacros[if page ≠ ⊥] */
		call = page;
	} else {
		if (reading === undefined) {
			return undefined;
		}
		const e = reading.evaluation,
			s = Page.at(parser);
		const d = pictureCommand(parser, reading, cs);
		if (d !== undefined) {
			// (a definition of the picture is read here, in the state of its place; that of MathJax, which reads nothing
			// here, is read by MathJax)
			Page.setAt(parser, d.state);
			stepTo(parser, d.end);
			return true;
		}
		let m: Meaning;
		const after = TikzUtil.afterName(c, t),
			g = TikzUtil.texToken(after, 0);
		const register = c === "\\the" && g.kind === "cs" ? textMeaning(reading, s, g.text) : undefined;
		const date = c === "\\%" ? textMeaning(reading, s, c + t.substring(0, 2)) : undefined;
		if (register !== undefined && register.type !== undefined) {
			/** @branch PictureMacros[if c = \the で、後の名前 g の TextMeaning(R, s, g) の型が数か長さ] */
			// (\the\pgfmatrixcurrentrow: section 20)
			n = g.text;
			m = register;
			t = after.substring(g.end);
		} else if (date !== undefined) {
			/** @branch PictureMacros[if c = \% で、後の 2 文字を付けた名前 g に TextMeaning(R, s, g) がある] */
			// (the date of the day of a calendar; the name is not a control word: a space after it stays)
			m = date;
			t = t.substring(2);
		} else {
			/** @branch PictureMacros[else of if c = \% で、後の 2 文字を付けた名前 g に TextMeaning(…f15732] */
			const own = textMeaning(reading, s, c);
			if (own === undefined) {
				/** @branch PictureMacros[if m = ⊥] */
				// (a name of the table of the names that TikZJax cannot use, or of those usable at fixed places only
				// (\the, \noexpand), which MathJax does not know either, is that error in the text of a node too:
				// ReportMacroProblem makes it, section 20; another name is for MathJax)
				if ((unusable(c) || limited(c)) && applicableMacroMap(parser.configuration, cs) === null) {
					throw reportMacroProblem(c, "undefined");
				}
				return undefined;
			}
			m = own;
		}
		call = {
			meaning: m,
			macroArguments: (x, u, input) => e.macroArguments(x, u, input),
			inContext: (run) => e.inContext(s, textLookup(reading), run)
		};
	}
	// (a macro at the end of the code before the text that wants an argument there does not take the text: section 38,
	// issue-macro-takes-node-text)
	const meaning = call.meaning;
	const a = call.macroArguments(n, meaning, {kind: "written", text: UserText.of(t)});
	Work.expansions++;
	// (the text put is counted in the total size of the expansions of the evaluation: Charge of section 20)
	const value = call.inContext((context) => {
		const v = meaning.emit(context, a.args, a.omitted);
		context.evaluation.charge(meaningLength(v));
		return v;
	});
	if (reading !== undefined && meaningLatex(value) === "none") {
		/** @branch PictureMacros[if R ≠ ⊥ and MeaningLatex(v) = なし] */
		reading.made = true;
	}
	// (past the arguments that TikZJax read, the text put before the rest, and counted, by MathJax's own Macro)
	const before = parser.string.slice(0, parser.i - c.length);
	stepTo(parser, parser.string.length - a.rest.length);
	const part = nodeReadingOf(parser)?.part;
	const input = part?.diagnostic;
	// (the whole value of font or node font is this call: the errors show the value that it means, as those of another key)
	const whole =
		input !== undefined &&
		input.span === part?.step?.span &&
		parser.string === input.span.text &&
		TikzUtil.trim(before) === "" &&
		TikzUtil.trim(a.rest) === "";
	BaseMethods.Macro(parser, c, openMeaningText(value), 0);
	if (whole) {
		/** @branch PictureMacros[if I ≠ ⊥ and この呼び出しが I の値の全体] */
		input.span = parserInput(parser).range(parser.i);
	}
	return true;
}

/**
 * TextMeaning(R, env, c) (section 19): the meaning of the name c in the text R that TikZJax looks up in the state env,
 * undefined for none: a name that a command of MathJax has defined in the text since it started (mathjaxOnly:
 * \DeclareMathOperator, \Newextarrow …, which MathJax puts in its table of the user's macros) is MathJax's, the last
 * definition; another is looked up by ResolveMeaning in env. Every place that looks up a name in a text uses it
 * (PictureMacros, the \edef of a text, with the state at the place of the parser: Page.at; and an evaluation in the
 * text, with its state when the name is asked: textLookup).
 */
/** @spec TextMeaning */
function textMeaning(reading: TextReading, env: Env, c: string): Meaning | undefined {
	/** @branch TextMeaning[run] */
	if (reading.mathjax.mathjaxOnly(c)) {
		/** @branch TextMeaning[if c が、文字を読み始めてから MathJax が利用者のマクロの表（new-Command：図の意味…9f2682] */
		return undefined;
	}
	return reading.evaluation.meaning(env, c);
}

/** How an evaluation in the text R looks up the names (Γ.lookup of WithMeaning): TextMeaning in its state then. */
export function textLookup(reading: TextReading): MeaningLookup {
	return (env, n) => textMeaning(reading, env, n);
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
function withNativeInput<T>(reading: TextReading, span: AST.SourceSpan, read: (text: string) => T): T {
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
 * The command of the picture, a definition, that the control sequence c starts at the place of the parser, which
 * PictureMacros reads before the macros: \def, \edef, \let, \newcommand, \renewcommand that the rule of the statement
 * reads: the state after it, and its end (with the spaces after a control word at its end, which are no tokens), the
 * body of \edef expanded with TextMeaning, local to the text; the definition of the name in MathJax then is noted (a
 * \let of a name without a meaning of the picture is MathJax's: undefined; section 19, the table of the definitions in
 * the text of a node). Undefined for another control sequence.
 */
function pictureCommand(parser: TexParser, reading: TextReading, c: string): {state: Env; end: number} | undefined {
	var mathjax = reading.mathjax;
	var d = mathjax.mathjaxOnly("\\" + c) ? undefined : definitionAt(parserInput(parser).range(parser.i), c);
	if (d !== undefined) {
		var state = reading.evaluation.define(Page.at(parser), d.stmt, textLookup(reading));
		if (state === undefined) {
			return undefined;
		}
		mathjax.keep(d.stmt.cs);
		return {state: state, end: parserInput(parser).end(d.span, true)};
	}
	return undefined;
}

/**
 * MathjaxNames(o): the names of a text reading (the text of a node, or the group of a print, which takes those of the
 * reading around it if it has one) that a command of MathJax defined in the text (\DeclareMathOperator,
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

/** The names of the picture of a text read with the parse options o, noted where it starts in the state s (MathjaxNames). */
function namesOf(options: ParseOptions, start: Env): MathjaxNames {
	const names = new MathjaxNames(options);
	Object.keys(start.V).forEach((n) => names.keep(n));
	return names;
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
	readonly written: string | undefined;
	// (the lines and their rows of each part; root: the root that tikzPostFilter makes, the parent of the rows, which
	// TikZJax owns)
	result: {parts: {lines: MathLine[]; rows: MmlNode[]}[]; root: MmlNode; latex: string | undefined} | undefined;
}

// the texts being filtered, by the parse options that read them (TextOptions; the parse options of a math have none)
const filteredTexts = new WeakMap<ParseOptions, FilteredText>();

// the origins of the texts that TikZJax has read, by the root of the MathML of each (FinishText): the text of a node,
// and the group of a print
const textSources = new WeakMap<MmlNode, TextLatex>();

/**
 * FinishText(R, m, l, o) (section 19): at the end of the reading R of a text whose input is of the origin o
 * (SourceOrigin), its root m (the row of the parts of a text of a node, the element of the group of a print, of the
 * text of the code of a key and of the value of a key) gets the origin of its text, which TextNodes gives its elements:
 * none where the input is the text of a computed value, or where a meaning put the text of a value in it (R.made), else
 * l (the text as written, for a print).
 */
/** @spec FinishText */
function finishText(reading: TextReading, m: MmlNode, latex: TextLatex, input: SourceOrigin): void {
	textSources.set(m, input === "value" || reading.made ? "none" : latex);
}

// the lists of the nodes of the groups of the prints (ReadGroup), by the element of each, the lists themselves of the
// parse options that read it, which the math or the text around takes in its postFilter (ReceiveGroupNodes)
const groupNodes = new WeakMap<MmlNode, Record<string, MmlNode[]>>();

/**
 * TikZJax's postFilter of the TeX input jax (before those of MathJax, which normalize the lines then): on any parse
 * options, the lists of the nodes of the groups of the prints in the math (ReceiveGroupNodes) and the data-latex of the
 * texts that TikZJax has read there (TextNodes); on the parse options of a text of a node (TextOptions), the lines of the
 * text (Lines), each in the size of the font, the children of a new root, and the data-latex of the whole text, that of
 * its root (section 39, policy-data-latex). It is the one function of TikZJax that changes the MathML that MathJax made.
 * On the parse options of a math of the page, it then ends the reading of the math (PlaceChain).
 */
export const tikzPostFilter: TikzPostFilter = function (arg: FilterData): void {
	const text = filteredTexts.get(arg.data);
	const data = arg.data,
		m = data.root;
	/**
	 * ReceiveGroupNodes: the elements of the groups of the prints in the MathML m give their lists of the nodes to the
	 * parse options of m, once, for the postFilters of MathJax after this one, which read the lists of one reading, as the
	 * parser of the text mode gives its lists to the parser of the math (copyLists of TextParser).
	 */
	/** @spec ReceiveGroupNodes */
	function receiveGroupNodes(root: MmlNode): void {
		root.walkTree(function (node: MmlNode) {
			const lists = groupNodes.get(node);
			if (lists !== undefined) {
				groupNodes.delete(node);
				for (const [name, list] of Object.entries(lists)) {
					list.forEach((n) => data.addNode(name, n));
				}
			}
		});
	}
	/**
	 * TextNodes: the nodes of the MathML of the texts that TikZJax has read (FinishText), whose TikZ commands (\tikz,
	 * \tikzset …) and colors have been evaluated where MathJax read them: the data-latex of each is what the user wrote
	 * (the readers read the parts of the text as written; a color command has its code as written, writtenColors), but an
	 * element that holds the text of a part (BodyArgument) with the codes around it, of the user or of the reading (the
	 * parts, their codes, the scope of a \color, a math that the code before the text opens), has none: it is no code of
	 * the user (section 39, policy-data-latex); nor has an element in a text whose origin, or that of a text around it,
	 * is none. Another node is left as it is. The spaces before each \\ of the user are taken out of the text before it,
	 * as the \\ of LaTeX removes them (\unskip). A picture is already in the mstyle that keeps its size (TextCommand,
	 * section 19).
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
			// (the origin of the text of the node: none where it or a text around it has none, else the innermost)
			let source: TextLatex | undefined = undefined;
			for (let a: MmlNode | null = node; a !== null && source !== "none"; a = a.parent) {
				const s = textSources.get(a);
				source = s === "none" ? s : (source ?? s);
			}
			// (the node of a color command has the code as written: ColorCommand; a holder of a text has none)
			const written = holders.has(node) ? "" : (writtenColors.get(node) ?? node.attributes.getExplicit("data-latex"));
			if (source !== undefined && typeof written === "string") {
				// (in the text of a piece of a decoration, the elements have none: the root has the text of the decoration)
				if (written !== "" && source === "as written") {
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
	if (text?.written !== undefined) {
		m.attributes.set("data-latex", text.written);
	}
	receiveGroupNodes(m);
	textNodes(m);
	if (text === undefined) {
		PlaceChain.endMath();
		return;
	}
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
	var scale = TikzConstants.inEm(font.size);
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
	 */
	constructor(data: FilterData) {
		this.data = data;
		this.texts = [];
	}

	/**
	 * HasTextCommand(n) (section 19): whether the text mode that reads the texts of the nodes of the math (the
	 * configuration of the text mode of textmacros, TextMacrosRecord) has the control sequence n in a table of its
	 * macros (ApplicableMacroMap): false when the math has no textmacros. It reads no text, makes no parser and expands
	 * nothing; the meaning of a name of the picture is ResolveMeaning's alone. Only the error of a name without a
	 * meaning at the start of the code of a key in a picture asks it (Stmt⟦AST.KeyHead⟧; section 39, policy-text-macros).
	 */
	/** @spec HasTextCommand */
	hasTextCommand(n: string): boolean {
		/** @branch HasTextCommand[run] */
		const record = textMacrosRecord(this.data.data);
		if (record === undefined) {
			/** @branch HasTextCommand[if 記録がない] */
			return false;
		}
		return applicableMacroMap(record.textConf, n.slice(1)) !== null;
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
	typeset(text: NodeTextPart, body: AST.SourceSpan, evaluation: NodeTextEvaluation, latex: TextLatex): TypesetLines {
		/** @branch Typeset[run] */
		// 1. and 2. read with TikZJax's own parse options of the text (TextOptions: the tables of the TeX input jax, and
		// lists of nodes and a root of the text's own, as a text is read while the math around it is read); the colors
		// (TextCommands) get their values of the picture
		var page = this.data.data;
		var self = this;
		return withTextOptions(page, this.data.document, function (options) {
			requirePackages(options);
			var names = namesOf(options, evaluation.start);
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
					return options.withTextOptionsFor(function (textOptions, inner) {
						return withReading(reading, [textOptions, inner], function () {
							var nodes: MmlNode[] = [];
							do {
								parts.push(reading.part);
								nodes.push(readPart(textOptions, reading.part.input));
							} while (reading.nextPart());
							return textOptions.nodeFactory.create("node", "mrow", nodes);
						});
					});
				});
				// (the elements have none where a meaning put the text of a value: TextReading.made)
				finishText(reading, m, latex, body.input.origin);
				// 3. the postFilters of the TeX input jax on the text, once (they read the lists of the nodes of one reading):
				// TikZJax's makes its lines (tikzPostFilter), and MathJax's normalize them
				var filtered: FilteredText = {
					options: options,
					parts: parts.map(function (p) {
						return p.input;
					}),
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
							spacing: parts[i].spacing ?? parts[i].input.start,
							lines: p.lines.map(function (line, k) {
								return {
									...self.measure(p.rows[k]),
									display: line.display,
									end: line.end === undefined ? undefined : lineEnds.get(line.end),
									code: line.code
								};
							})
						};
					}),
					latex: result.latex
				};
			};
			return withReading(reading, [options], read);
		});
	}

	/**
	 * ReadGroup(p, c, t) of the specification (section 19): the text t of a print, written as it is, read as a group
	 * where the parser p of the command reads it, with the state of the evaluation c then: in the text mode, but in a
	 * math of a text that TikZJax reads (there in that math, with the parse options of the group: its $ opens no math
	 * again), from the state of the reader of p (ReaderState: the env of p, the font at its place, and the state Λ of
	 * c), in a reading of its own (TextReading) with the evaluation e of the places of the text in c, and the names that
	 * MathJax defines in the text around, if any. The group has no parts, no lines and no codes around it, and is not
	 * measured. It is read with TikZJax's own parse options of the next depth (TextOptions), and its lists of the nodes
	 * are given to the math or the text around it in its postFilter (ReceiveGroupNodes). A print in it has no output of
	 * its own: a command in it makes its own. The element of the group.
	 */
	/** @spec ReadGroup */
	readGroup(parser: TexParser, context: MeaningContext, body: AST.SourceSpan, evaluation: TextEvaluation): MmlNode {
		const outer = readingOf(parser);
		return context.withOutput(undefined, () =>
			withTextOptions(this.data.data, this.data.document, function (options) {
				requirePackages(options);
				const font = outer === undefined ? select(context.env.font) : currentSelection(parser);
				const names = outer?.mathjax ?? namesOf(options, context.env);
				const origin = context.place.kind === "text" ? context.place.origin : "picture";
				const reading = new TextReading(font.selected, evaluation, names, origin);
				const start: ReaderState = {env: {...parser.stack.env}, font: font, state: context.env.duplicate()};
				const math = outer !== undefined && !isTextParser(parser);
				const m = PlaceChain.within(context.env, () =>
					options.withTextOptionsFor((text, inner) =>
						withReading(reading, [options, text, inner], () =>
							math
								? readText({configuration: options}, start, body, undefined, false, {end: undefined})
								: readText({configuration: text}, start, body, undefined, false)
						)
					)
				);
				const group = options.nodeFactory.create("node", "mrow", [m]);
				finishText(reading, group, "as written", body.input.origin);
				groupNodes.set(group, options.nodeLists);
				return group;
			})
		);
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
}
