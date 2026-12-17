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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryquotes.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the state of a path (the last and the saved positions, the
 *    flags of their update, and the part that a scope of a path keeps local) and the collection of the
 *    transformations, written as classes of the state of the evaluation, and the default meanings of the quotes of
 *    labels, pins, edges and pics, written as key lists.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import {syntaxError, unknownKind} from "../../core/tikz/TikzError.js";
import type {ValueRead} from "../../core/tikz/TikzError.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import {List} from "../../fp/List.js";
import {Option} from "../../fp/Option.js";
import {Parsers} from "../../fp/Parsers.js";
import type {Parser, SourceSpan} from "../../fp/Parsers.js";
import {constantSpan, readSource} from "../../input/tikz/TexInput.js";
import type {TeXFailure, TeXReading} from "../../input/tikz/TexInput.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import type {NoValue} from "../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../input/tikz/TikzParser.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {Degrees, NameText, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {Constant, ExpansionText, NameCode} from "../../util/tikz/TikzUtil.js";
import type {MeaningText} from "./MeaningText.js";
import type {TikzMmlNode} from "./TikzMmlNodes.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import {ArrowTips} from "./ArrowTips.js";
import type {TipItem, TipKey, TipNames, TipsMode} from "./ArrowTips.js";
import type {Point, Transform, Rect, Segment, PathData} from "../../util/tikz/Geometry.js";
import type {Piece} from "../../util/tikz/PathConstruction.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Color} from "../../util/tikz/Colors.js";
import {KeyTable, ColorTable} from "./Repositories.js";
import type {KeyText, MadeKeyValue, TextExtentSetting} from "./Repositories.js";
import type {DrawAttrs, PatternFill, Fading, Shading, Shape} from "./Shapes.js";
import {Anchor} from "./NodeShapes.js";
import type {NodeRef} from "./NodeShapes.js";
import type {FontShape} from "../../util/tikz/TikzConstants.js";
import type {InputSegmentPoints} from "./Decorations.js";
import {START_STATE} from "./Graphics.js";
import {colorFields, PICTURE_WRITES} from "./GraphicWrites.js";

/**
 * The value of the key font or node font whose declarations are read: the key, and the text of the whole value that its
 * errors say (the text of its first expansion where the whole value is one call of a macro).
 */
export interface FontKeyValue {
	readonly key: "/tikz/font" | "/tikz/node font";
	span: SourceSpan;
}

/** The font (Λ.font): its size (pt), and the axes of the font. */
export interface Font extends FontShape {
	readonly size: number;
}

// the font of a text before any declaration (\normalfont)
export const normalFont: FontShape = {family: "rm", series: "md", shape: "up"};

/**
 * The meaning of a name (Meaning of section 20), of a macro of the user and of a built-in name alike:
 * - args: the parameter text of a macro of the user (#1#2, "" without parameters), or the rule that reads the argument
 *   of a built-in meaning (<let-reg> of the macros of let, <tex-argument> of \pgfkeysvalueof), told by kind
 *   (MeaningArgs);
 * - omitted: the parameter text of a use that leaves out the optional first argument (\newcommand's [n][d]: #2…), or
 *   undefined for a meaning without one; its default is inside the meaning, which emit puts;
 * - emit: the text that the name puts with the arguments a, in the evaluation of its place, whose env is Λ (it is
 *   given the DrawingContext: MeaningContext, which DrawingContext.ts makes it), and whether the use left out
 *   the optional first argument (o): a text of the input, or the text of a value that TikZJax computed (MadeText),
 *   which the expansion puts into the text it expands, given as a MeaningText;
 * - type: undefined for a text, number or length for a register of TeX, whose value is value(context), read in the
 *   context in which the meaning gives its text (its Λ, and the output options of MathJax), and whose emit is its text
 *   (ValueText).
 * A meaning is made only in Macros.ts (the mark meaningMade, which no other module can write: test/tikz-design.mjs
 * checks that no other module asserts the type), by the definitions of the user and by the rows of the tables of
 * section 20 (the places that set a meaning, and the built-in meanings), so that the text of a computed value is put
 * into a text only where the user wrote the name of such a meaning, as TeX puts the text of a register.
 */
/**
 * The context in which a meaning gives its text (Meaning.emit): the DrawingContext, which this module cannot name
 * (DrawingContext.ts imports it), so DrawingContext.ts makes this interface extend it (declare module).
 */
export interface MeaningContext {
	readonly env: Env;
}

/**
 * How the names are looked up (section 20, Γ.lookup): in the state env and the picture where the name is read;
 * ResolveMeaning in a picture and on the page, TextMeaning in a text (WithMeaning). The picture is the DrawingContext
 * (MeaningContext), which the readings of the texts (Typeset.ts) name here, as DrawingContext.ts imports them.
 */
export type MeaningLookup = (env: Env, n: string, picture: MeaningContext) => Meaning | undefined;

/**
 * The output of a command of the page or of a text (section 19, Γ.output; CommandNode), in the DrawingContext
 * (MeaningContext) where a statement runs: text reads the text of a print of \tikzmath, and picture draws the picture of
 * the statement \tikz, each put after the element of the command, in the order they run.
 */
export type CommandOutput = {
	readonly kind: "command";
	text(c: MeaningContext, body: AST.SourceSpan): void;
	picture(c: MeaningContext, p: AST.Picture): void;
};

/**
 * What the texts of print and the pictures of \tikz do where they run (section 19, Γ.output): the output of a command
 * puts them after its element; a picture discards the texts and has no \tikz (discardText of DrawingContext.ts); where
 * there is no output (undefined), a print is an error and \tikz is not defined.
 */
export type Output = CommandOutput | {readonly kind: "discardText"} | undefined;

/** The element of a command of the page or of a text, and the output of the statements that run in it (CommandNode). */
export type CommandSite = {readonly node: TikzMmlNode; readonly output: CommandOutput};

/**
 * The settings that the paths after an object receive (Λ.afterParameters): an immutable value, whose parts the libraries
 * declare by declaration merging (the arrows of a state of automata: Automata.ts).
 */
export interface AfterParameters {}

export interface Meaning {
	args: MeaningArgs;
	omitted: {readonly kind: "parameters"; readonly text: string} | undefined;
	emit(context: MeaningContext, a: UserText[], o: boolean): MeaningText;
	type: undefined | "number" | "length";
	value?(context: MeaningContext): number;
	// the body that a definition of the user keeps (UserMeaning: its replacement text as TeX keeps it, with ## for a
	// parameter character) and the default of its optional first argument, which a definition given to MathJax writes
	// (MathJaxEdef); none for the other meanings
	body?: MeaningText;
	default?: MeaningText;
	// the variable of \tikzmath that the meaning is (MathMeaning of section 20: the type of its declaration and its
	// value); none for the other meanings
	variable?: MathVariable;
	readonly [meaningMade]: true;
}

/** The text after a macro of the user, from whose start its call reads the arguments (MacroArguments). */
export interface WrittenArguments {
	readonly kind: "written";
	readonly text: UserText;
}

/**
 * The argument that TikZJax gives a macro of the user in place of a text after it: the name of a node
 * (ForEachColoredNode of section 21). It is one argument already, which is not cut as a text of TeX.
 */
export interface GivenArgument {
	readonly kind: "given";
	readonly name: NameText;
}

/**
 * A variable of \tikzmath (section 20, MathMeaning; section 23, the library math): the type that its declaration gave
 * (undefined without one) and its value: none (declared only), one text, or the version of the table of its indexes,
 * which no assignment changes (a new index makes a new version, which a new meaning holds: \let keeps the version that
 * it copied). The type is no Meaning.type: a variable of \tikzmath is no register.
 */
export type MathVariable = {
	readonly declared: AST.MathDeclared | undefined;
	readonly value:
		| {readonly kind: "none"}
		| {readonly kind: "one"; readonly text: MeaningText}
		| {readonly kind: "indexed"; readonly items: ReadonlyMap<string, MeaningText>};
};

/**
 * The mark of a Meaning: the definitions of the user and the rows of the tables of section 20 make it.
 * @madeIn src/output/tikz/Macros.ts
 */
declare const meaningMade: unique symbol;

/**
 * The arguments of a meaning (Meaning.args): a parameter text of TeX (#1#2, "" without parameters), or the rule that
 * reads the argument of a built-in meaning.
 */
/**
 * Λ.names: the names of the page, as the state of a place reads them (section 20, SharedMeaning; section 26,
 * ColorOfName): the meaning of the picture attached to the definition of a name that MathJax has now, and the colour of
 * the page of a name while MathJax has the value given to it (mathjax: the value that MathJax has now). PageNames is
 * the one implementation.
 */
export interface SharedNames {
	meaning(n: string): Meaning | undefined;
	color(n: string, mathjax: string): Color | undefined;
}

export type MeaningArgs =
	| {readonly kind: "parameters"; readonly text: string}
	| {readonly kind: "rule"; readonly rule: () => Parser<string>};

/** A table of the meanings that the user's definitions give names (Λ.V). */
export type MacroTable = Record<string, Meaning>;

/**
 * DefinitionResult (section 21, Define): what a declaration (\def, \edef, \let, \newcommand, \renewcommand) defines:
 * the name with its meaning, and for a \let the name whose meaning it copies (copy); none for a \let of a name without
 * a meaning of the picture (a command of MathJax, a character), which defines nothing in the picture.
 */
export type DefinitionResult =
	| {readonly kind: "defined"; readonly name: string; readonly meaning: Meaning; readonly copy: string | undefined}
	| {readonly kind: "none"};

/**
 * A definition that a command of the math of the page made (Λ.made, MathJaxEdef): a macro (a DefinitionResult, also of a
 * computed value: \pgfmathsetmacro …), or a colour (\colorlet, \definecolor).
 */
export type PageDefinition =
	| Extract<DefinitionResult, {kind: "defined"}>
	| {readonly kind: "color"; readonly name: string};

/**
 * An anchor that AnchorOf takes: one that TikZJax computes (Anchor), or the value of an <anchor-place> read (an angle,
 * AST.Expr, or a name, AST.Name). A value of an <anchor-place> that a key holds, Λ.anchor among them, is read by
 * WithReadValue where it is used, and the value read goes to AnchorOf: the one way of a value of a key to AnchorOf.
 */
export type AnchorValue = Anchor | AST.Expr | AST.Name;

/**
 * The AST of a name: a name that TikZJax decides, held as the names that a user writes are (the anchor of a node that
 * Λ.anchor holds as it holds the value of the key anchor, the name of a node that a library makes), so that it is read
 * the same way.
 */
export function nameAST<S extends string>(name: NameCode<S>): AST.Name {
	return new AST.Name(List.fromArray([NameText.constant(name)]));
}

/** The AST of the coordinate (name) of the node of a name that TikZJax decides, without an anchor. */
export function nodeCoordAST(name: NameText): AST.NodeCoord {
	return new AST.NodeCoord(nameAST(name), Option.empty);
}

/** A run in the definitions of a place, kept to be done later (DefinedHere of section 20). */
export type DefinedScope = <R>(run: () => R) => R;

/**
 * A list of labels of a to or an edge, as written (the to, the edge, the key edge node, the key edge node of a graph, an
 * edge in a layout), which \tikztonodes places; the labels after an edge from parent in a layout keep the definitions of
 * their place too, in which they are placed (DefinedHere of section 20).
 */
export type GivenLabels = {
	readonly labels: KeyArg<AST.Items<AST.PathLabelType>>;
	readonly defined?: DefinedScope;
};

/**
 * The anchor not decided yet, which a label gives its node (\tikz@auto@text, tikz.code.tex 917) and LabelPlace decides
 * from the position of the label: the name @auto, which a user cannot write (@ is outside the names, so that anchor=@auto
 * is not right) and no shape has, told by being this value.
 */
export const AUTO_ANCHOR: AST.Name = nameAST("@auto");

/**
 * An end of a to or an edge (Λ.toStart, Λ.toTarget; section 30): the target as written in its parentheses (a text of
 * the input), a resolved node with its anchor (the name of the anchor or its angle), or a point of the canvas. The
 * meanings \tikztostart and \tikztotarget write it as TikZ does (EndText), and the point of an end is EndPoint.
 */
export type ToEnd =
	| {readonly kind: "text"; readonly text: UserText; readonly coordinate: AST.CoordExprType | undefined}
	| {readonly kind: "node"; readonly ref: NodeRef; readonly anchor: Anchor | undefined}
	| {readonly kind: "point"; readonly p: Point};

/**
 * The value of a built-in key whose rule gives T, as TryReadKeyValue reads it (section 22): the AST of the value (a
 * written value and a whole macro too), kept as it is where a key keeps its value (AST のまま of the table of the keys)
 * and read where the value is used, by the one way of reading a key value (withReadValue of Read.ts, which reads a written
 * value by ReadAt and a whole macro by ReadWholeMacro; Length and Number of section 23). The row of the key fixes T,
 * and whether its effect can get Missing instead (Keys.define, KeyArgOf).
 */
export type KeyArg<T> = AST.Captured<T> | AST.WholeMacro<T>;

/**
 * The value of node font (Λ.nodeFont): its code, and, in the group of the node that has applied it to Λ.font (MakeNode),
 * the font before it and the range of the code that MakeNode read, from which the text of the node reads it again.
 */
export interface NodeFont {
	readonly code: KeyArg<AST.Tokens>;
	readonly applied?: {readonly incoming: Font; readonly span: SourceSpan};
}

/**
 * The code of path picture (Λ.picture): the value of the key as it got it, read as statements where the path picture
 * is drawn, or a procedure of TikZJax that draws there (the magnified copy in the node of a spy: SpyCopy).
 */
export type PathPictureCode = {kind: "code"; code: KeyArg<AST.Text<UserText>>} | AST.Native;

/**
 * The value of an angle (section 23), kept as given and read where it is used (ReadAngle): an angle that the user wrote
 * (an expression, a written value, a whole macro), read in the unit of Λ.trigFormat, or an angle of TikZJax itself
 * (Degrees: an initial value, a default, an angle computed), which is its degrees in either unit.
 */
export type AngleValue = KeyArg<AST.Expr> | Degrees;

/** The value of draw= and fill= (none, a color, or no value), as the key got it (SetPaint). */
export type PaintValue = KeyArg<AST.Text<"none"> | AST.ColorExpr | NoValue>;

/**
 * A value of pgfmath (Eval of section 23), as pgfmath keeps it as a text: a number (NumberValue), a text that is no
 * number until it is read as one (the text in quotes, the value of hex, Hex, oct and bin), or an array of two items or
 * more (its items, values too). Only ToNumber takes a number from it (Eval of the uses of a value).
 */
export type PgfValue = NumberValue | TextValue | ArrayValue;

/**
 * A number of pgfmath (PgfValue), the value of an expression where a number is used: the number, whether a number with
 * a unit appeared (then it is in pt), and the text that pgfmath gives it in \pgfmathresult when it is not TeXNum of the
 * number (a number written without a unit keeps its text; a comparison, a logical operation, true and false are 1 or
 * 0; parentheses and ?: keep the text of their value: PgfmathText).
 */
export interface NumberValue {
	readonly kind: "number";
	v: number;
	u: boolean;
	t?: ExpansionText;
}

/** A text of pgfmath (PgfValue). */
export interface TextValue {
	readonly kind: "text";
	readonly t: ExpansionText;
}

/** An array of pgfmath (PgfValue): its items. */
export interface ArrayValue {
	readonly kind: "array";
	readonly items: readonly PgfValue[];
}

/**
 * A point of a coordinate (Deferred), whether it is relative (+ and ++: to be put on a base), and whether it moves
 * the saved position (all but +): the value of ScanRelative.
 */
/**
 * The record of a loop of \foreach (section 36, LoopStart): its variables, its values, its remember, its codes of
 * evaluate once and assign once and the assignments that they made in the first iteration (undefined before it), its
 * count, evaluate and assign (in their order), the values of the assignments of each remember of the iteration before
 * (undefined where the macro keeps the value it has outside the loop), the counters of the count, and whether
 * \breakforeach stopped it. A reference: the end of the group of an iteration restores the fields of Λ only, and the
 * record keeps its contents to the next iteration.
 */
export interface LoopRecord {
	vars: string[];
	values: UserText[];
	remember: KeyArg<AST.Remember>[];
	once: LoopAssignmentCode[];
	kept: KeptAssignment[] | undefined;
	before: LoopCode[];
	prev: (UserText | undefined)[][];
	counter: number[];
	stop: boolean;
}

/**
 * The value that an assignment of \foreach gives its macro (section 36, LoopAssignment): the value of an expression of
 * evaluate, or the text of assign.
 */
export type LoopValue =
	| {readonly kind: "pgfmath"; readonly r: PgfValue}
	| {readonly kind: "text"; readonly t: UserText};

/** An assignment of \foreach that LoopAssignment made: the name of its macro and its value. */
export interface KeptAssignment {
	readonly name: string;
	readonly value: LoopValue;
}

/** The assignments of a key of \foreach (section 36): evaluate and evaluate once, or assign and assign once. */
export type LoopAssignmentCode =
	| {readonly kind: "evaluate"; readonly code: KeyArg<AST.LoopAssignments<AST.Captured<AST.Expr>>>}
	| {readonly kind: "assign"; readonly code: KeyArg<AST.LoopAssignments<AST.Text<UserText>>>};

/**
 * A code that runs before the body of each iteration (section 36, the keys count, evaluate and assign), kept by its key
 * with the value that it got, which each iteration reads; a count names its counter (its index in the counters).
 */
export type LoopCode =
	| {readonly kind: "count"; readonly code: KeyArg<AST.LoopCount>; readonly counter: number}
	| LoopAssignmentCode;

/**
 * The head of a \foreach while it is read (section 36, Λ.loopOpts): the names of the variables in their order (written
 * or added by var: AddLoopVariable), the values of remember, the codes of evaluate once and assign once in their order,
 * the codes of count, evaluate and assign in their order, and the first values of the counters of count (CountStart) in
 * their order.
 */
export interface LoopOptions {
	vars: string[];
	remember: KeyArg<AST.Remember>[];
	once: LoopAssignmentCode[];
	before: LoopCode[];
	counter: number[];
}

export interface RelativePoint {
	at: () => Point;
	rel: boolean;
	moves: boolean;
}

/**
 * A code of a scope or of a picture (execute at begin scope and the others): something to run (the statements of the
 * user, whose code the key that adds them reads: CodeHook; a part of the background of the library backgrounds), or
 * the start and the end of what holds the codes after it and the body, which a key of a library adds together (as
 * TikZ adds the code that starts it to the codes of the start of the scope, and the one that ends it to those of the
 * end, AddScopeHooks; each key names its source). run and around are given the DrawingContext, which this module cannot
 * name (as emit of Meaning); around runs the rest inside it. The end keeps the name of the key that added it, as written,
 * which the error of an end that did not begin names (RunHooks).
 */
export type Hook =
	| {kind: "run"; run: (context: {readonly env: Env}) => void}
	| {kind: "enter"; around: (context: {readonly env: Env}, rest: () => void) => void}
	| {kind: "leave"; key: string};

/**
 * Λ.layout, a collection of graph drawing (section 34: a layout or the subgraph of a subgraph node). The library graph
 * drawing (eval/lib/GraphDrawing.ts) makes the collections and declares what it reads of them; the layers that hand it
 * their nodes and their edges (Nodes.ts, Connections.ts) add here the operations that they call, which the collections
 * implement, so that the core does not depend on the library (a library declares its own state, as with KeyFamilies).
 */
export interface LayoutHost {}

/**
 * The segment on which a node is placed (Ρ.timer). The points are in the canvas coordinates. An arc is its center,
 * the vectors of its axes (the points at 0 and 90 degrees from the center), and its start and end angles.
 */
export type Timer =
	| {kind: "line"; a: Point; b: Point}
	| {kind: "corner"; a: Point; k: Point; b: Point}
	| {kind: "curve"; a: Point; b: Point; c: Point; d: Point}
	| {kind: "arc"; c: Point; ax: Point; ay: Point; s: number; e: number};

/** The mark of a rounded corner in a path (round(r) of the specification), removed by Round. */
export interface RoundMark {
	op: "R";
	r: number;
}

/** An element of a path that is made (Ρ.segs). */
export type PathPiece = Segment | RoundMark;

/** A procedure that sets options using the point where a node is placed (Λ.afterPlace). */
export type AfterPlace = (pt: Point) => void;

/** A homogeneous column (x, y, z, w) of three point perspective. */
export type Homogeneous = readonly [number, number, number, number];

/** Λ.vanishing: the homogeneous columns of the axes x (p), y (q) and z (r) of three point perspective. */
export interface Vanishing {
	readonly p: Homogeneous;
	readonly q: Homogeneous;
	readonly r: Homogeneous;
}

/** No vanishing point: the points at infinity of the axes, the initial Λ.vanishing (tikzlibraryperspective.code.tex 12-28). */
export const NO_VANISHING: Vanishing = {p: [1, 0, 0, 0], q: [0, 1, 0, 0], r: [0, 0, 1, 0]};

/**
 * The range measured by a picture, a matrix cell or a layout vertex (CurrentBox).
 */
export interface SizeBox {
	rect: Rect | undefined;
}

/**
 * The drawing attributes of Λ, which ResetDrawAttrs restores (Λ.init): those of a Paint (DrawAttrs, their values
 * that DrawAttrs() evaluates), with the fill as Λ.fillc, the line width and the dash of the graphic state, Λ.lwState
 * and Λ.dashState. The pattern and the phase as written (Λ.dash, Λ.dashPhase), the color of the patterns
 * (Λ.patternColor) and the register \pgflinewidth (Λ.lw) are of the keys (K), not of the state of the drawing: they are
 * not among them.
 */
export type DrawAttrState = Omit<DrawAttrs, "fill" | "lw" | "dash" | "dashPhase" | "mask"> & {
	fillc: UsedFill;
	lwState: number;
	dashState: DashLengths;
	// the soft mask (\pgfsetfading: a parameter of the graphics state, which each painting uses as it is painted), in
	// the coordinates of the picture
	softMask: SoftMask;
};

/**
 * The soft mask of the graphic state (Λ.softMask): none, or a fading in the coordinates of the picture. None is a kind
 * of its own, so that a change of the state that removes the mask (\pgfsetfading of no fading, the start of a
 * transparency group) is a change like any other (SetGraphic).
 */
export type SoftMask = {readonly kind: "none"} | {readonly kind: "fading"; readonly fading: Fading};

/** The makers of the soft masks: none, and that of a fading (none for no fading). */
export const SoftMask = {
	none: {kind: "none"} as SoftMask,
	of: function (f: Fading | undefined): SoftMask {
		return f === undefined ? SoftMask.none : {kind: "fading", fading: f};
	},
	/** The fading of the mask m, undefined for none (the mask of a painting, DrawAttrs). */
	fadingOf: function (m: SoftMask): Fading | undefined {
		switch (m.kind) {
			case "none":
				return undefined;
			case "fading":
				return m.fading;
			default:
				throw unknownKind(m);
		}
	}
};

/**
 * The fill of the graphic state (G): a color (\pgfsetfillcolor), or a pattern with its color and the fill color of
 * the state under it, which a pattern does not change (\pgfsetfillpattern does not set pgffillcolor,
 * pgfcorepatterns.code.tex 217).
 */
export type UsedFill = Color | (PatternFill & {fillColor: Color});

/** FillColor(f): the fill color of the state (pgffillcolor): the color of the fill, or the one under its pattern. */
/** @spec FillColor */
export function fillColorOf(f: UsedFill): Color {
	/** @branch FillColor[run] */
	switch (f.kind) {
		case "pattern":
			/** @branch FillColor[case: pattern(p, color, c)] */
			return f.fillColor;
		case "color":
			/** @branch FillColor[case: c] */
			return f;
		default:
			throw unknownKind(f);
	}
}

/**
 * ⟨v, p⟩ of a state that two keys set (Part): the value v of the key (as the key got it) and its part p, the whole
 * value of the key of the state alone (W), or the field p of the value of the key that sets more (P): Λ.dash (dash
 * pattern, the pattern of dash), Λ.dashPhase (dash phase, the phase of dash), Λ.patLl and Λ.patUr (bottom left and
 * top right, the corners of bounding box).
 */
export type ValuePart<W, P, K extends keyof P> = {kind: "whole"; v: KeyArg<W>} | {kind: "part"; v: KeyArg<P>; p: K};

/** A dash evaluated: the lengths of its on and off parts and its phase, in pt ([] is solid, SOLID). */
export interface DashLengths {
	dash: number[];
	phase: number;
}

/** The solid dash (\pgfsetdash{}{0pt}). */
export const SOLID: DashLengths = {dash: [], phase: 0};

/** The fields of the graphic state that a painting holds (Env.outOf). */
export type OutField =
	| "stroke"
	| "fillc"
	| "lwState"
	| "dashState"
	| "cap"
	| "join"
	| "miter"
	| "dop"
	| "fop"
	| "blend"
	| "softMask";

/** The ways of using a path (Env.uses). */
export type PathUses = Pick<
	Env,
	"modes" | "modesOff" | "modeCodes" | "picture" | "preactions" | "postactions" | "decorate" | "snaked"
>;

/**
 * The mode of a path, of Λ (Env.pathModes): \tikz@mode, its flags (on and off), the codes of the mode and the path
 * picture.
 */
export type PathModes = Pick<Env, "modes" | "modesOff" | "modeCodes" | "picture">;

/**
 * The state that the use of the options changes (UseOptions: the drawing code of Λ.pending; Env.graphicState): the fields
 * of Λ of these names. The soft mask (of the fadings, which are modes) and the colors kept for later (Λ.textc,
 * Λ.patternColor, Λ.innerColor, Λ.paintValues: macros of the keys) are not among them.
 */
export type GraphicState = Pick<
	Env,
	| "lw"
	| "lwState"
	| "dashState"
	| "cap"
	| "join"
	| "miter"
	| "rule"
	| "dop"
	| "fop"
	| "blend"
	| "cur"
	| "stroke"
	| "fillc"
	| "canvas"
	| "frozenRange"
	| "outState"
>;

/**
 * The meanings of the quotes of the quotes library that TikZ gives (section 22, Quote): the keys with #1 for the text
 * and #2 for the options of a quote (tikzlibraryquotes.code.tex 53-63): a label or a pin of a node, a node of an edge,
 * the text of a pic.
 */
export const QuoteMeanings = {
	label: UserText.constant("label={[direction shorthands, every label quotes/.try, #2]#1}"),
	pin: UserText.constant("pin={[direction shorthands, every pin quotes/.try, #2]#1}"),
	edge: UserText.constant("edge node={node [every edge quotes, #2]{#1}}"),
	pic: UserText.constant("pic text={#1}, pic text options={every pic quotes/.try, #2}")
};

type SavedReading = {range: SourceSpan; result: TeXReading<unknown>};

export const Code = {
	/**
	 * The memo of the readings of tryRead (section 20: the same rule and the same text read the same, and the
	 * implementation may keep the results): the result of the parse (a failure too) by the rule, then by the stage and
	 * the range (its text and its origin: Code.reading). A page typeset again at each edit (a preview) reads new texts without end, so the memo keeps at most
	 * maxEntries readings over all the rules, and forgets all of them when it is full and a new reading comes; a text
	 * longer than maxTextLength (UTF-16 code units) is read and not kept. count is the number of the readings kept.
	 */
	readings: {
		maxEntries: 256,
		maxTextLength: 4096,
		first: new Map<() => Parser<unknown>, SavedReading[]>(),
		expanded: new Map<() => Parser<unknown>, SavedReading[]>(),
		count: 0,
		/** Forgets all the readings kept. */
		clear: function (): void {
			Code.readings.first.clear();
			Code.readings.expanded.clear();
			Code.readings.count = 0;
		}
	},

	/**
	 * ReadValue(R, s, value) of the specification: the whole string read by the rule, or SyntaxError where it stops (the
	 * code of a key, the body of a macro statement, the value of a whole macro); value is the value being read, which the
	 * error names (the value of a whole macro: ReadWholeMacro), undefined for statements. The text is one of the input
	 * (UserText) or a constant: TikZ code that TikZJax writes is a constant (a string literal, whose reading is the same
	 * each time), or an AST made directly (⟪c⟫ of the specification), never a string built at run time.
	 */
	/** @spec ReadValue */
	read: function <T>(rule: () => Parser<T>, span: SourceSpan, value?: ValueRead): T {
		/** @branch ReadValue[run] */
		var result = Code.reading(rule, span, false);
		if (result.kind === "stop") {
			throw syntaxError(result, undefined, value);
		}
		return result.value;
	},

	/**
	 * What the rule reads at the start of the text in span (the text after an open call, or after what a level read of
	 * it: ReadRest of the specification), and the range of the text after it, which the level around reads; SyntaxError
	 * where the rule stops, at its place in the input (value: the value that the text is a part of, which the error names).
	 */
	readOn: function <T>(rule: () => Parser<T>, span: SourceSpan, value?: ValueRead): {value: T; rest: SourceSpan} {
		var result = readSource(rule(), span);
		if (result.kind === "stop") {
			throw syntaxError(result, undefined, value);
		}
		return {value: result.value, rest: span.input.span(result.span.end, span.end)};
	},

	/**
	 * The whole string read by the rule, or undefined when the rule does not read it. reread reads it by the grammar of
	 * the stage of reading again (ParseContext.reread), which makes no written value, no whole macro and no call;
	 * TryReadKeyValue reads so a key value that is one control sequence. The readings are kept in the memo of the
	 * readings (Code.readings) by the rule, the stage and the range (Code.reading).
	 */
	tryRead: function <T>(rule: () => Parser<T>, span: SourceSpan, reread: boolean = false): T | undefined {
		var result = Code.reading(rule, span, reread);
		return result.kind === "read" ? result.value : undefined;
	},

	/**
	 * A reading is of a range of the input: it is used again for the same text at the same origin only (the same
	 * written range, and the same sources it was made from: SourceSpan.sameOrigin), as its AST and its failure hold
	 * that range.
	 */
	reading: function <T>(rule: () => Parser<T>, span: SourceSpan, reread: boolean): TeXReading<T> {
		var memo = Code.readings;
		const range = span.trim();
		if (!range.fitsMemo(memo.maxTextLength)) return readSource(rule(), range, {whole: true, reread});
		const stage = reread ? memo.expanded : memo.first;
		let saved = stage.get(rule);
		if (saved && memo.count <= memo.maxEntries) {
			for (const entry of saved) {
				if (range.sameOrigin(entry.range)) return entry.result as TeXReading<T>;
			}
		}
		const result = readSource(rule(), range, {whole: true, reread});
		if (memo.count >= memo.maxEntries) {
			memo.clear();
			saved = undefined;
		}
		if (!saved) {
			saved = [];
			stage.set(rule, saved);
		}
		saved.push({range, result});
		memo.count++;
		return result;
	},

	/** The context of the parse of the whole text by the rule, in the stage reread, which stops: where (SyntaxError). */
	failure: function (rule: () => Parser<unknown>, span: SourceSpan, reread: boolean): TeXFailure | undefined {
		var result = Code.reading(rule, span, reread);
		return result.kind === "stop" ? result : undefined;
	},

	/**
	 * What the rule reads at the start of the text (the white space before it skipped), and the index after it;
	 * undefined when it does not read there (the argument of a built-in meaning: MacroArguments).
	 */
	readStart: function <T>(rule: () => Parser<T>, span: SourceSpan): {value: T; end: number} | undefined {
		var result = readSource(rule(), span);
		return result.kind === "read" ? {value: result.value, end: result.span.end - span.start} : undefined;
	},

	/**
	 * The code of a whole expression (<x-full>: the value of a key of an expression, of a macro, of a pgfmath command)
	 * that TikZJax writes. This and the other readers of a constant below (keys, color, pathValue, tokens) take a string
	 * literal (constantSpan); a text of the input is read by its rule with read.
	 */
	xFull: function <S extends string>(text: Constant<S>): AST.Expr {
		return Code.read(TikzParser.xFull, constantSpan(text));
	},

	/**
	 * An expression and the text after a ":" (<colon-cut>; what the ":" separates is the caller's); undefined when the
	 * text is not an expression, a ":" and a text.
	 */
	tryColonCut: function (span: SourceSpan): {head: AST.Expr; rest: UserText} | undefined {
		return Code.tryRead(TikzParser.colonCut, span);
	},

	/** The code of a key list (<keylist>('')) that TikZJax writes. */
	keys: function <S extends string>(text: Constant<S>): AST.KeyList {
		return Code.read(Code.keylistRule, constantSpan(text));
	},

	/** The rule of a key list (one function, so that the cache of read is shared). */
	keylistRule: function () {
		return TikzParser.keylist("");
	},

	/** The code of a color expression (<color-expr>) that TikZJax writes. */
	color: function <S extends string>(text: Constant<S>): AST.ColorExpr {
		return Code.read(TikzParser.colorExpr, constantSpan(text));
	},

	/** The code of the elements of a path (<path-value>) that TikZJax writes. */
	pathValue: function <S extends string>(text: Constant<S>): AST.PathValue {
		return Code.read(TikzParser.pathValue, constantSpan(text));
	},

	/**
	 * ReadInPlace(rule, t): the text t read by the rule where it is in the input, to its end, so that a syntax error is
	 * that of the input, with its place, as when the input is read (the content of a matrix, and the code of its cells).
	 */
	readInPlace: function <T>(rule: () => Parser<T>, span: SourceSpan): T {
		var end = span.end;
		var result = readSource(
			Parsers.within(
				function () {
					return end;
				},
				"`}'",
				rule
			),
			span.input.span(span.start)
		);
		if (result.kind === "stop") {
			throw syntaxError(result);
		}
		return result.value;
	},

	/** The statements of a text, read by <stmts> where it is in the input (the code of a cell of a matrix). */
	stmtsAt: function (code: SourceSpan): List<AST.StmtType> {
		return Code.readInPlace(TikzParser.stmts, code);
	},

	/** The code of a cell of a matrix of nodes, read by <cell-of-nodes> where it is in the input (MakeCell). */
	cellOfNodesAt: function (code: SourceSpan): AST.CellType {
		return Code.readInPlace(TikzParser.cellOfNodes, code);
	},

	/** The rows of a matrix: the content of a node that is a matrix, read by <matrix-content> where it is (NodeContent). */
	matrixRows: function (content: SourceSpan): List<AST.MatrixRow> {
		return Code.readInPlace(TikzParser.matrixContent, content);
	},

	/** The code of statements (<stmts>). */
	stmts: function (code: SourceSpan, rule: () => Parser<List<AST.StmtType>> = TikzParser.stmts): List<AST.StmtType> {
		return Code.read(rule, code);
	},

	/** The TeX code that TikZJax writes as a TeX text (<tex-text>), read where it is used: a text made by a key. */
	tokens: function <S extends string>(text: Constant<S>): AST.Tokens {
		return Code.read(TikzParser.texText, constantSpan(text));
	}
};

/**
 * The fields of Λ (the data of Env, writable), which Env.bind sets for the time of a procedure. The fields that only a
 * procedure binds (the default path of the keys, the key in use, the context of the options) are readonly in Env: only Env.bind and the handler .cd (Env.cd) set them.
 */
export type EnvFields = {-readonly [K in keyof Env as Env[K] extends Function ? never : K]: Env[K]};

declare const envFieldMark: unique symbol;

/**
 * The names of some fields of Λ given as strings (K): the one way to name a field of Env by a string, as a helper of
 * keys that sets the field that its argument names. test/env-fields.mjs counts a string of this type as naming the
 * field, and no other string (its mark keeps the name of the type on every string of it).
 */
export type EnvField<K extends keyof EnvFields> = K & {readonly [envFieldMark]?: K};

/** The field of Env that a name of EnvField names, to read or set it. */
export function fieldOf<K extends keyof EnvFields>(f: EnvField<K>): K {
	return f;
}

/** No value of an item of a family of keys, of the type T | undefined (defineKeyFamily). */
export function none<T>(): T | undefined {
	return undefined;
}

/** Written operands of the coordinate systems, before evaluation in their local group. */
export interface CsValues {
	x: AST.Expr;
	y: AST.Expr;
	z: AST.Expr;
	angle: AST.Expr;
	xRadius: AST.Expr;
	yRadius: AST.Expr;
	name: AST.Name;
	anchor: AST.Expr | AST.Name;
	hLine: AST.CoordExprType;
	vLine: AST.CoordExprType;
	node: AST.Name;
	point: AST.CoordExprType;
	first: AST.LinePair | AST.Name;
	second: AST.LinePair | AST.Name;
	latitude: AST.Expr;
	solution: AST.Expr;
}
export const CS_SOLUTION_KEY = "/tikz/cs/solution";
export type CsField = keyof CsValues;
type CsLocal = Exclude<CsField, "solution">;
export type CsEntry =
	| {[K in CsLocal]: readonly [K, KeyArg<CsValues[K]>]}[CsLocal]
	| readonly ["solution", typeof CS_SOLUTION_KEY];

/** The active bindings, in order of last assignment. Groups can share a table until the next binding. */
class CsOperands {
	static readonly initial = new CsOperands([["solution", CS_SOLUTION_KEY]]);

	private constructor(private readonly bindings: readonly CsEntry[]) {}

	entries(): readonly CsEntry[] {
		return this.bindings;
	}

	has(key: CsField): boolean {
		return this.bindings.some(([field]) => field === key);
	}

	without(fields: readonly CsField[]): CsOperands {
		return new CsOperands(this.bindings.filter(([field]) => !fields.includes(field)));
	}

	with(entry: CsEntry): CsOperands {
		return new CsOperands([...this.bindings.filter(([key]) => key !== entry[0]), entry]);
	}
}

/**
 * The families of keys that a command initializes with KeysOf (section 22) and reads in its own group: each family by
 * its name, with the type of its items (fields of Env, each at no value at the start). The module that reads a family
 * declares it, as a library declares the other fields that it adds to Env: it merges the family into this interface
 * and its items into Env (declare module of Env.js), and gives the items at no value (defineKeyFamily). The names of
 * the families, their items, their start (Env.startKeys) and the relations that test/tikz-relations.mjs gives the
 * items (keyFamilies of test/env-fields.mjs) are made from these declarations.
 */
export interface KeyFamilies {}

// the items of each family of keys at no value (defineKeyFamily), which Env.startKeys gives the state
const keyFamilyItems = new Map<keyof KeyFamilies, object>();

/** Declares the family of keys f: its items at no value (none), which Env.startKeys(f) gives the state. */
export function defineKeyFamily<F extends keyof KeyFamilies>(f: F, items: KeyFamilies[F]): void {
	keyFamilyItems.set(f, items);
}

declare const keyFamilyMark: unique symbol;

/**
 * The name of a family of keys (KeyFamilies): test/env-fields.mjs counts a string of this type as naming all the items
 * of the family (its mark keeps the name of the type on every string of it, as EnvField).
 */
export type KeyFamily = keyof KeyFamilies & {readonly [keyFamilyMark]?: true};

/**
 * The local state Λ of the specification: the values set by the keys, and the variables. A TeX group
 * (group … end) copies it and restores it at its end. The layers of the evaluation (eval/) add the fields of
 * their chapters: the coordinates, the arrows, the decorations, the matrices, the pics, to, the trees, the graphs,
 * the angles and the calendars.
 */
export class Env {
	csOperands: CsOperands;
	// -- basic
	K!: KeyTable;
	// (the fields that a procedure binds for its time, readonly: only Env.bind and the handler .cd, Env.cd, set them)
	// Λ.path: the default path of the keys (UnderPath, .cd)
	readonly path!: string;
	// the full name of the key in use, undefined outside of the keys (the procedures of TikZJax that a key runs read
	// it: Keys.current; the user cannot, the macros \pgfkeyscurrent… are names not usable in TikZJax, but
	// \pgfkeyscurrentname in the code of a key .unknown, Λ.unknownKeyName)
	readonly currentKey!: string | undefined;
	// the value of the key in use (its TeX code, a value that TikZJax computed, or NOVALUE for none), undefined outside
	// of the keys
	readonly currentValue!: KeyText | MadeKeyValue | NoValue | undefined;
	// the key in use as it is written, with its path or without it, undefined outside of the keys (Keys.current)
	readonly currentKeyWritten!: string | undefined;
	// Λ.unknownKeyName: the name of the unknown key whose code of its path .unknown runs (HandleUnknownKey), the text of
	// \pgfkeyscurrentname; undefined outside of such a code
	readonly unknownKeyName!: UserText | undefined;
	// the argument of \fontsize being read for a value of font or node font (ReadFontDecl), undefined elsewhere: the
	// argument (ReadAt tells it from the other values: nothing reads what it holds), the value that its errors say
	// (ReadAt), and whether its length may not be relative to the font (UnitValue)
	readonly fontArgument!:
		| {readonly operand: object; readonly input: Readonly<FontKeyValue>; readonly absolute: boolean}
		| undefined;
	// Λ.optContext: the context of the options being read (OptionsOf), which decides what a quote means (Quote), and in
	// the options of a node and of an edge of a graph, "graph node" and "graph edge", what an item with > or < and an
	// unknown key mean (EdgeEnd, GraphUnknown)
	readonly optContext!: string | undefined;
	// the transformations of the keys that are collected (\tikz@transform): each changes T when it runs, after the
	// options of a node, a circle, a child, … (RunTransforms); undefined applies them at once (\relax)
	transforms!: (() => void)[] | undefined;
	// whether a key of the options of the path (\tikz@options) has been used since the path began (\clip with them
	// is an error)
	pathOptions!: boolean;
	// Λ.seedSet: the seed that \pgfmathsetseed set in this group, with the count of the numbers drawn then (Π.drawn):
	// it is the state of the random numbers here until a number is drawn (Page.seedOf)
	seedSet: {value: number; drawn: number} | undefined = undefined;
	// Λ.names: the names of the page of the TeX input jax of the math where the state is (PageNames: the meanings of the
	// definitions that MathJax has now, and the colours of the page), which ResolveMeaning and ColorOfName read after
	// the names of the picture; undefined outside of a math (the first values)
	names: SharedNames | undefined = undefined;
	// Λ.pending: the drawing code that the options collect (P of the three layers: \tikz@addoption, tikz.code.tex 47),
	// in their order, run on the state when the options are used (UseOptions: \tikz@options) and then emptied; each
	// object (a scope, a path, a node) starts with none (TODO.md, todo-state-layers). A new array for each change
	pending: ((data: PathData) => void)[] = [];
	afterPlace: AfterPlace[] = [];
	// Λ.outState: the drawing state written since the box of the object being made started (SetGraphic, StartBox): the
	// attributes that its paintings hold; the rest is that of the place where the box is put out (Finish)
	outState: Partial<DrawAttrs> = {};
	// the ways of using a path, macros of TikZ that its options set (K) and its use reads (Finish): the modes and the
	// codes of the mode (\tikz@mode of \tikz@addmode, tikz.code.tex 51-52: draw, fill, clip, … and name path, …), the
	// path picture (of the mode), and the preactions and the postactions (\tikz@preactions, \tikz@postactions). A scope
	// starts with no mode (1838); a path and a node with none of them (2101-2107, 3803-3806). New arrays for each change
	modes: Set<string> = new Set();
	// the flags that the mode turns off (\tikz@mode@drawfalse, …: a mode added after another turns them off there)
	modesOff: Set<string> = new Set();
	modeCodes: ModeCode[] = [];
	// the code of path picture: the value of <stmts-text> as the key got it, the code as written (section 14, the parts
	// of code), read as statements where the path picture is drawn; or a procedure of TikZJax that draws there (the
	// magnified copy in the node of a spy: SpyCopy)
	picture: PathPictureCode | undefined = undefined;
	preactions: KeyArg<AST.KeyList>[] = [];
	postactions: KeyArg<AST.KeyList>[] = [];
	// whether the path is decorated (decorate: \iftikz@decoratepath, tikzlibrarydecorations.code.tex 15, a flag of its
	// own, not of the mode, which a path and a node turn off at their start, tikz.code.tex 2109, 3804)
	decorate: boolean = false;
	// whether the lines of the path are snakes (snake: \iftikz@snaked, tikz.code.tex 41, which a path turns off at its
	// start, 2108): undefined, or the procedure that draws a line to the point q on the canvas as a snake, each piece to
	// output (SnakeLine of section 32, given the DrawingContext, which this module cannot name, as run of Hook), read at
	// each line by LineTo and at the closing side by CloseSubpath
	snaked: ((context: {readonly env: Env}, q: Point, output: (x: Piece) => void) => void) | undefined = undefined;
	V!: MacroTable;
	// the definitions that a command of the math of the page has made (Λ.made: the macros and the colours that it gives
	// MathJax, MathJaxEdef), in order; undefined outside of such a command
	made!: PageDefinition[] | undefined;
	// the state that the built-in meanings read (section 20, the table of the built-in meanings; section 19, the first
	// values): the name of the last node or pic (\tikzlastnode), the start and the target of a to (\tikztostart,
	// \tikztotarget), the input segment of show path construction (\tikzinputsegmentfirst …), the parent and the child
	// of a tree and the number of the children and of the child (\tikzparentnode, \tikzchildnode,
	// \tikznumberofchildren, \tikznumberofcurrentchild), the Tokens of pic text and the key list of the options of that
	// text (\tikzpictext, \tikzpictextoptions), the row and the column of a cell (\pgfmatrixcurrentrow,
	// \pgfmatrixcurrentcolumn), and the name and the month text of the day of a calendar (\pgfcalendarsuggestedname,
	// \tikzmonthtext: the month text with the codes of the date of the day replaced, as the calendar reads it now);
	// undefined where they have no value (no meaning then)
	lastNodeName!: NameText | undefined;
	toStart!: ToEnd | undefined;
	toTarget!: ToEnd | undefined;
	inputSegment!: InputSegmentPoints | undefined;
	treeParent!: NameText | undefined;
	treeChild!: NameText | undefined;
	childCount!: number | undefined;
	childIndex!: number | undefined;
	picText!: KeyArg<AST.Tokens> | undefined;
	picTextOptions!: KeyArg<AST.KeyList>;
	matrixRow!: number | undefined;
	matrixColumn!: number | undefined;
	dayName!: NameText | undefined;
	// the JDN of the day of a calendar now (Λ.calDay), which \% of a node text reads
	calDay!: number | undefined;
	// the options of a \foreach while its head is read (Λ.loopOpts), and the record of the innermost loop (Λ.loop), which
	// \breakforeach stops (section 36)
	loopOpts!: LoopOptions | undefined;
	loop!: LoopRecord | undefined;
	// whether a \foreach expands its list as a whole (Λ.expandList: the key expand list, local to the group where it is
	// used, as the conditional of TikZ; LoopStart reads it after the options of the head)
	expandList!: boolean;
	colors!: ColorTable;
	T!: Transform;
	X!: Point;
	Y!: Point;
	Z!: Point;
	// the homogeneous columns of the axes x, y and z of three point perspective (Λ.vanishing): replaced as a whole
	vanishing!: Vanishing;
	font!: Font;
	// The range whose measurement was paused in this graphic state.
	frozenRange: SizeBox | undefined;
	// the range of the path of the path picture that is drawn (the defined node path picture bounding box)
	pathPictureBox!: Rect | undefined;
	// the prefix and the suffix of the names (name prefix, name suffix: the ASTs of the values, or a name that TikZJax
	// decides), read where a name is made (PpName)
	namePrefix!: KeyArg<AST.Name | AST.Text<"">>;
	nameSuffix!: KeyArg<AST.Name | AST.Text<"">>;
	init!: DrawAttrState;
	// the codes of a scope and of a picture (execute at begin scope and the others), run in order around its body
	atBeginScope!: Hook[];
	atEndScope!: Hook[];
	atBeginPicture!: Hook[];
	atEndPicture!: Hook[];
	// the codes of a to and of an edge (execute at begin to and execute at end to), run around its path
	atBeginTo!: Hook[];
	atEndTo!: Hook[];
	// Λ.layerList: the order of the layers from the back, set by \pgfsetlayers for the group (pgfcorelayers.code.tex
	// 47-63); a picture draws its layers in the order of its level at its end, and OnLayer enters only a layer of it.
	// A new array for each change
	layerList!: readonly string[];
	// the values of the keys baseline, trim left and trim right (a point or a length; without a value, the default 0pt of
	// baseline and trim left: DefaultOf), read at the end of the picture; undefined for the side of the bounding box (its
	// bottom, its left, its right)
	baseline!: KeyArg<AST.Text<"default"> | AST.CoordType | AST.Expr> | undefined;
	trimLeft!: KeyArg<AST.Text<"default"> | AST.CoordType | AST.Expr> | undefined;
	trimRight!: KeyArg<AST.Text<"default"> | AST.CoordType | AST.Expr> | undefined;
	// the names of the local bounding boxes that what is drawn here extends (the size hook of local bounding box,
	// \pgf@path@size@hook: local to the scope where the key is used; a new array for each change)
	localBoxes!: string[];
	// the ranges of the shifts of the animations of the objects around (pt, in the coordinates of the picture): a point
	// added to the size here also adds the point moved by the corners of each (the size hook of the animations,
	// \pgf@anim@bb, pgfmoduleanimations.code.tex 1254-1307: local to the id scope of the animated object)
	shiftBoxes!: readonly Rect[];

	// -- drawing attributes (the colors are values: a color expression is evaluated when its key is used)
	// the colors of the graphic state (G): the current color (.), the stroke and the fill, which the color keys add to
	// the options (\pgfsetcolor, \pgfsetstrokecolor, \pgfsetfillcolor, \pgfsetfillpattern: tikz.code.tex 258-278,
	// 503-527, 1663) and which are evaluated when the options are used
	cur!: Color;
	stroke!: Color;
	fillc!: UsedFill;
	// the AST of the color of the patterns (the value of pattern color), made a color when a pattern is used (undefined:
	// the reference color, Colors.base: section 26, sem-color)
	patternColor!: KeyArg<AST.ColorExpr> | undefined;
	// the AST of the color of the text of a node (the value of <color-or-default>: \tikz@textcolor, a macro of the keys,
	// made a color where the box of the text is made, tikz.code.tex 4115; the default color: the current color)
	textc!: KeyArg<AST.ColorExpr | AST.DefaultColor>;
	// the colors that fill= and draw= give, as the values of the keys (\tikz@fillcolor and \tikz@strokecolor, macros of
	// the keys that the keys define when they are read, tikz.code.tex 515, 528; undefined: no color given, 539-540), and
	// that color= and the color keys give to both (section 38, issue-copy-shadow-color); copy shadow gives them to its
	// shadow (CopyPaint), where they are made colors when its options are used
	paintValues!: {readonly fill: PaintValue | undefined; readonly draw: PaintValue | undefined};
	// the line width: the register \pgflinewidth (K: line width sets it at once, \pgfmathsetlength\pgflinewidth of
	// \tikz@semiaddlinewidth, tikz.code.tex 103, and \pgfsetlinewidth when the options are used), which the size of
	// the picture, the tips and \pgflinewidth read; and the line width of the graphic state (G: \pgfsetlinewidth, which
	// line width adds to the options, Λ.pending), with which the paths are stroked
	lw!: number;
	lwState!: number;
	cap!: string;
	join!: string;
	miter!: number;
	// the dash pattern (\tikz@dashpattern) and its phase (\tikz@dashphase: undefined is 0pt), macros of TikZ (K): each the
	// value of its key and its part (the whole, or the pattern or the phase of the value of dash), read when the options
	// are used (Part); and the dash of the graphic state (G: \pgfsetdash, which the keys of the dash add to the options,
	// Λ.pending, and which runs when they are used; SOLID: solid)
	dash!: ValuePart<AST.DashPattern, AST.Dash, "pattern"> | undefined;
	dashPhase!: ValuePart<AST.Expr, AST.Dash, "phase"> | undefined;
	dashState!: DashLengths;
	// the double line, macros of TikZ: the value of double that gave the color of its inner line (\pgfinnerstrokecolor,
	// the AST of the value, read and made a color when the inner line is stroked, pgfcorepathusage.code.tex 256;
	// undefined, or a macro whose value is no color then: white), its setup
	// (\tikz@double@setup: the distance between the two lines, or between their centers; undefined: 0.6pt between
	// them), and the width of the inner line while the path is stroked (\pgfinnerlinewidth: 0, no inner line)
	innerColor!: KeyArg<AST.Text<"none"> | AST.ColorExpr | NoValue> | undefined;
	doubleSetup!: {centers: boolean; d: number} | undefined;
	innerLw!: number;
	// the rule of the fill (nonzero, evenodd: a string because it is a word that the keys set, not a value of the user)
	rule!: string;
	dop!: number;
	fop!: number;
	// the text opacity as written (\tikz@textopacity, a macro of the keys), parsed where the text is made (TextOpacity)
	top!: KeyArg<AST.Expr> | undefined;
	blend!: string;
	softMask!: SoftMask;
	// the transparency group that the options of the scope ask for (\iftikz@transparency@group, reset at the start of
	// each scope: tikz.code.tex 1840): whether it is isolated, and the blend mode of its drawings (blend group)
	transparencyGroup!: {isolated: boolean; blend: string} | undefined;
	rc!: number;
	// the shading (section 26): the name of the shading (the AST of the value of the key shading, or the name that a
	// color key puts: read where it is used, Name; \tikz@shading, tikz.code.tex 600), its angle (the AST of the value of
	// shading angle, or the angle that a color key puts: read where it is used, Number; \tikz@shade@angle, 601), and the
	// colors that the color keys set (tikz@axis@top, tikz@axis@bottom, tikz@axis@middle, tikz@radial@inner,
	// tikz@radial@outer and tikz@ball, each set by \colorlet: tikz.code.tex 602-622)
	shading!: KeyArg<AST.Text>;
	// (an angle: written, read in Λ.trigFormat where it is used, or TikZJax's in degrees: ReadAngle)
	shadingAngle!: AngleValue;
	shadeTop!: Color;
	shadeBottom!: Color;
	shadeMiddle!: Color;
	shadeInner!: Color;
	shadeOuter!: Color;
	shadeBall!: Color;
	// the colors of the corners of the shading bilinear interpolation of the library shadings (the colors lower left,
	// lower right, upper left and upper right, each set by \colorlet: tikzlibraryshadings.code.tex 15-18; white at
	// first, pgflibraryshadings.code.tex 271-274)
	shadeLowerLeft!: Color;
	shadeLowerRight!: Color;
	shadeUpperLeft!: Color;
	shadeUpperRight!: Color;
	// the concept color of mindmap (\tikz@concept@color, tikzlibrarymindmap.code.tex 245, 260), which the color name
	// CONCEPT gives where a color is read (StateColor)
	conceptColor!: Color;
	// the transformation of the canvas that the last use of the options set (G: \pgflowlevelsynccm of transform canvas,
	// which composes onto the one before, tikz.code.tex 358-370), which CanvasScope applies to what follows the use
	canvas!: Transform | undefined;
	// the fading of path fading and of scope fading (\tikz@path@fading, \tikz@scope@fading: the value of the key, read
	// by Fade), whether a fading is fitted to the path (fit fading, \iftikz@fade@adjust), and the keys of fading
	// transform (\tikz@fade@transform): tikz.code.tex 553-588
	fading!: KeyArg<AST.Text | NoValue> | undefined;
	scopeFading!: KeyArg<AST.Text | NoValue> | undefined;
	fadeFit!: boolean;
	fadeTransform!: KeyArg<AST.KeyList> | undefined;
	// the tips of the sides of the path (the last tip of each is at the end of the path), the names defined by means,
	// the options of the tips of the scope (arrows=[…]), and the options that the arrow keys add (section 27)
	tipsStart!: TipItem[];
	tipsEnd!: TipItem[];
	tipNames!: TipNames;
	tipScope!: TipKey[];
	tipOps!: TipKey[];
	// the libraries of PGF declared (\usepgflibrary keeps them in the group: \let, pgfutil-common.tex 370)
	pgfLibs!: ReadonlySet<string>;
	shortenStart!: number;
	shortenEnd!: number;
	// when the tips are added (the key tips: \pgf@tips@mode, pgfcorepathusage.code.tex 48-64; a string because the key
	// evaluates its word when it is used, Name)
	tipsMode!: TipsMode;

	// -- the settings of the path operations
	// (the radii of circle and arc are kept as expressions and evaluated by them, as TikZ keeps x radius as text)
	rx!: KeyArg<AST.Expr>;
	ry!: KeyArg<AST.Expr>;
	sa!: AngleValue | undefined;
	ea!: AngleValue | undefined;
	da!: AngleValue | undefined;
	// (the steps of a grid are kept as written and evaluated by the grid, as TikZ keeps \tikz@grid@x as text; a value
	// of step may be a point, whose x and y the grid reads, gridStep)
	xstep!: KeyArg<AST.Expr | AST.CoordType>;
	ystep!: KeyArg<AST.Expr | AST.CoordType>;
	bendPos!: number;
	parabolaBend!: RelativePoint | undefined;
	cpLocal!: boolean;
	// (the angles of a curved to, read when their keys are used: degrees in either trig format)
	out!: Degrees;
	in!: Degrees;
	relative!: boolean;
	bendAngle!: Degrees;
	outLooseness!: number;
	inLooseness!: number;
	// the lower and the upper bounds of the distances of the controls of a curved to from its start (out) and from its
	// target (in), which the distance keys set, lengths read where the curve is made (\tikz@to@out@min and the others;
	// tikzlibrarytopaths.code.tex 70-92, 127-130)
	outMinDistance!: KeyArg<AST.Expr>;
	outMaxDistance!: KeyArg<AST.Expr>;
	inMinDistance!: KeyArg<AST.Expr>;
	inMaxDistance!: KeyArg<AST.Expr>;
	// the controls of a curved to written by the user, of its start (out) and of its target (in), read where the curve
	// is made; undefined for a control computed from the looseness and the distances (\tikz@to@out@control,
	// \tikz@to@in@control; tikzlibrarytopaths.code.tex 107-116): the value of out control or in control, or a part of
	// the value of controls
	outControl!: ValuePart<AST.CoordExprType, AST.ControlsPair, "a"> | undefined;
	inControl!: ValuePart<AST.CoordExprType, AST.ControlsPair, "b"> | undefined;
	// the labels of a to or an edge: the values of edge node, and the labels written after it, as one of them, which
	// \tikztonodes places (section 30)
	toLabels!: GivenLabels[];

	// -- the settings that the lookup of the keys (Keys.unknown) and the context (addbb) use: the name of the
	// decoration (the unknown keys of /pgf/decoration/: DecorationUnknown)
	decoName!: KeyArg<AST.Text>;
	// Λ.layout: the innermost layout or subgraph that the scope is in (⊥: none), which takes its nodes, made aside to be
	// placed at the end of the outermost layout (\pgfpositionnodelater, pgfmoduleshapes.code.tex 119-149), and its edges
	// (LayoutScope and SublayoutEval of section 34)
	layout!: LayoutHost | undefined;

	// -- the settings of the nodes
	// (the name of the shape: a string because the key evaluates its name when it is used, Λ.shape ← Name(v), as the
	// key name)
	shape!: string;
	// (the anchor that places the node: the value of the key anchor as the key got it, or the AST of a name that TikZJax
	// decides, nameAST; read where the node is placed, WithReadValue then AnchorOf)
	anchor!: KeyArg<AST.Expr | AST.Name>;
	// auto: whether the anchor is chosen by the side of the segment, and the side (two states of TikZ: \tikz@do@auto@anchor
	// and \tikz@auto@anchor@direction; swap changes the side even when auto is off); the side is a string because the
	// key evaluates its word when it is used (Name)
	autoOn!: boolean;
	// (the side: a string because the key evaluates its word when it is used, Name)
	autoDir!: string;
	textWidth!: KeyArg<AST.Expr | AST.Text<"">> | undefined;
	textHeight!: TextExtentSetting | undefined;
	textDepth!: TextExtentSetting | undefined;
	// the alignment of the paragraph of a node with text width (text ragged and the others; align sets it too); a string
	// because the keys evaluate their words when they are used (Name)
	align!: string | undefined;
	// the side of the lines of a node without text width (left, center, right; undefined: no alignment, the lines at the
	// left), which align sets (TikZ sets the template of \halign node halign header: tikz.code.tex 1172-1187; section 38,
	// issue-node-halign-header); a string because the key evaluates its word when it is used (Name)
	lineAlign!: string | undefined;
	// the Tokens of the values of font and node font, and of the codes of execute at begin node and at end node, given
	// as written to MathJax where the text is typeset (TextBox)
	textFont!: KeyArg<AST.Tokens> | undefined;
	nodeFont!: NodeFont | undefined;
	beginNode!: KeyArg<AST.Tokens>[];
	endNode!: KeyArg<AST.Tokens>[];
	name!: NameText | undefined;
	// Λ.idName: the id name of the object to come (\tikz@id@name): the name that the key name gives it (SetName), or a
	// name that a library gives it (ClaimId); empty at the start of each object and after the object claims its id
	idName!: string;
	// the names that stand for the node once it is made (\tikz@alias): the other names of the node (alias), with the prefix
	// and the suffix of the names, and the sets that it is put in (set), each a string because the key evaluates the name
	// when it is used, as the key name
	aliases!: {kind: "alias" | "set"; name: NameText}[];
	// the position of the object, as TikZ keeps it (\tikz@node@at): the point (before Λ.T) when it is placed
	at!: (() => Point) | undefined;
	atCanvas!: Point | undefined;
	posShift!: Transform;
	// what comes after the node, in the order of the keys (\tikz@after@path: append after command, and the labels): the
	// values as the keys keep them, read where they are used (a label's is the path made of its value)
	after!: KeyArg<AST.PathValue>[];
	// the settings that the paths after the object receive with Λ.after (After: \tikzaddafternodepathoption,
	// tikz.code.tex 991), as one value that the keys replace; a library declares its parts (AfterParameters) and their
	// initial values. Unlike Λ.after, an object does not start with none: it inherits them
	afterParameters!: AfterParameters;
	pos!: KeyArg<AST.Expr> | undefined;
	tangent!: Point | undefined;
	sloped!: boolean;
	upsideDown!: boolean;
	transformShape!: boolean;
	labelDistance!: KeyArg<AST.Expr>;
	// the positions: the AST of a place (<anchor-place-value>, <label-pos>), which LabelPlace reads
	labelPosition!: KeyArg<AST.Expr | AST.Name>;
	// the position of a label node, set by its label (LabelNode; undefined, none: the label position, as
	// \tikz@label@default@pos)
	labelAngle!: AST.Captured<AST.Expr | AST.Name> | undefined;
	// the distance and the position of the pins, and the options of the edge of a pin (tikz.code.tex 659-664)
	pinDistance!: KeyArg<AST.Expr>;
	pinPosition!: KeyArg<AST.Expr | AST.Name>;
	// (the key list of the options of the edge of a pin: pin edge/.store in=\tikz@pin@edge@style, tikz.code.tex 663)
	pinEdge!: KeyArg<AST.KeyList>;
	// whether the angle of a label or a pin is that of the canvas (absolute: \iftikz@absolute)
	absolute!: boolean;
	// what a quote means in the options of a node, of a to or an edge, and of a pic: the keys with #1 for its text and
	// #2 for its options (\tikz@node@quotes@as and the others: tikzlibraryquotes.code.tex 53-63); a string because a
	// meaning is the body of a definition, which is its text as written, as the body of \def (MacroBody)
	nodeQuotes!: UserText;
	// (a text because a meaning is the body of a definition: as nodeQuotes)
	edgeQuotes!: UserText;
	// (a text because a meaning is the body of a definition: as nodeQuotes)
	picQuotes!: UserText;
	// the Tokens of the text of the node, or of the type of the pic, given by node contents or pic type (\tikz@node@content)
	nodeContents!: KeyArg<AST.Tokens> | undefined;
	// the value of node distance as the key keeps it, read where a node is placed by it
	nodeDistance!: KeyArg<AST.AndPair>;
	onGrid!: boolean;
	// the objects of a path (a node, a pic, an edge, a child) are drawn before the path (behind path, \tikz@whichbox)
	behindPath!: boolean;

	/**
	 * The functions that give the first values to the fields that other modules add to Env
	 * (each layer of the evaluation adds the fields of its chapters); the constructor calls them.
	 */
	static initializers: ((env: Env) => void)[] = [];

	/**
	 * The fields of Λ that other modules add to Env and that each object starts with empty, as Λ.pending and
	 * Λ.afterPlace (WithOptionList); each module adds its own.
	 */
	static optionListStarts: Partial<EnvFields>[] = [];

	/**
	 * The fields of Λ that other modules add to Env and that each picture starts with empty, as Λ.localBoxes
	 * (StartPicture): those that name things of the picture Γ, which each picture starts without; each module adds its
	 * own.
	 */
	static pictureStarts: Partial<EnvFields>[] = [];

	/**
	 * The local state of the first values of the tables of section 19, before any library is loaded, with the font
	 * outside of the picture; the first state of a document loads its libraries on it (Page.of).
	 */
	constructor(font?: Font) {
		var cm = TikzConstants.units.cm;
		this.K = new KeyTable();
		// (the default path outside of the key lists: the root, \let\pgfkeysdefaultpath\pgfkeys@root, pgfkeys.code.tex
		// 349-350; \tikzset and \pgfkeys set it while their keys are used)
		this.path = "/";
		this.currentKey = this.currentValue = this.currentKeyWritten = this.unknownKeyName = undefined;
		this.fontArgument = undefined;
		this.optContext = undefined;
		this.transforms = undefined;
		this.V = {};
		this.made = undefined;
		this.lastNodeName = undefined;
		this.toStart = this.toTarget = undefined;
		this.inputSegment = undefined;
		this.treeParent = this.treeChild = undefined;
		this.childCount = this.childIndex = undefined;
		// (no pic text: \let\tikzpictext\relax and \let\tikzpictextoptions\pgfutil@empty, tikz.code.tex 996-999)
		this.picText = undefined;
		this.picTextOptions = Code.keys("");
		this.matrixRow = this.matrixColumn = undefined;
		this.dayName = undefined;
		this.calDay = undefined;
		this.loopOpts = undefined;
		this.loop = undefined;
		this.expandList = false;
		this.colors = ColorTable.initial();
		this.T = Geometry.identity;
		this.X = {x: cm, y: 0};
		this.Y = {x: 0, y: cm};
		this.Z = {x: -0.385 * cm, y: -0.385 * cm};
		this.vanishing = NO_VANISHING;
		this.font = font || {size: TikzConstants.ptPerEm, ...normalFont};
		this.frozenRange = undefined;
		this.pathPictureBox = undefined;
		this.pathOptions = false;
		this.namePrefix = AST.Text.constant("");
		this.nameSuffix = AST.Text.constant("");
		this.atBeginScope = [];
		this.atEndScope = [];
		this.atBeginPicture = [];
		this.atEndPicture = [];
		this.atBeginTo = [];
		this.atEndTo = [];
		// (\pgfsetlayers{background,main} of the library backgrounds, whose features are there without it: section 38,
		// issue-libraries; tikzlibrarybackgrounds.code.tex 16)
		this.layerList = ["background", "main"];
		this.baseline = undefined;
		this.trimLeft = undefined;
		this.trimRight = undefined;
		this.localBoxes = [];
		this.shiftBoxes = [];

		// (the drawing state of the start of a picture: what it writes, and the rest of START_STATE)
		Object.assign(this, PICTURE_WRITES);
		// (TikZ's black, \tikz@pattern@color: the reference color, as the other colors that are not given; section 38,
		// issue-default-colors)
		this.patternColor = undefined;
		this.textc = new AST.DefaultColor();
		this.paintValues = {fill: undefined, draw: undefined};
		this.lw = PICTURE_WRITES.lwState;
		this.cap = START_STATE.cap;
		this.join = START_STATE.join;
		this.miter = START_STATE.miter;
		this.dash = undefined;
		this.dashPhase = undefined;
		this.dashState = SOLID;
		this.innerColor = undefined;
		this.doubleSetup = undefined;
		this.innerLw = 0;
		this.rule = START_STATE.rule;
		this.dop = START_STATE.dop;
		this.fop = START_STATE.fop;
		this.top = undefined;
		this.blend = "normal";
		this.softMask = SoftMask.none;
		this.transparencyGroup = undefined;
		this.rc = 0;
		var white = Colors.gray(1);
		var gray = Colors.gray(0.5);
		this.shading = AST.Text.constant("axis");
		this.shadingAngle = Degrees.of(0);
		this.shadeTop = gray;
		this.shadeBottom = white;
		this.shadeMiddle = Colors.mix(gray, 50, white);
		this.shadeInner = gray;
		this.shadeOuter = white;
		this.shadeBall = Colors.rgb(0, 0, 1);
		this.shadeLowerLeft = white;
		this.shadeLowerRight = white;
		this.shadeUpperLeft = white;
		this.shadeUpperRight = white;
		this.conceptColor = Colors.gray(0);
		this.canvas = undefined;
		this.fading = undefined;
		this.scopeFading = undefined;
		this.fadeFit = true;
		this.fadeTransform = undefined;
		this.tipsStart = [];
		this.tipsEnd = [];
		this.tipNames = ArrowTips.initialNames();
		this.pgfLibs = new Set();
		this.tipScope = [];
		this.tipOps = [];
		this.csOperands = CsOperands.initial;
		for (const f of keyFamilyItems.keys()) this.startKeys(f);
		this.shortenStart = 0;
		this.shortenEnd = 0;
		this.tipsMode = "on draw";
		this.init = this.drawAttrState();

		this.rx = Code.xFull("0pt");
		this.ry = Code.xFull("0pt");
		this.sa = undefined;
		this.ea = undefined;
		this.da = undefined;
		this.xstep = Code.xFull("1cm");
		this.ystep = Code.xFull("1cm");
		this.bendPos = 0;
		this.parabolaBend = undefined;
		this.cpLocal = false;
		this.out = Degrees.of(45);
		this.in = Degrees.of(135);
		this.relative = false;
		this.bendAngle = Degrees.of(30);
		this.outLooseness = 1;
		this.inLooseness = 1;
		this.outMinDistance = Code.xFull("0pt");
		this.outMaxDistance = Code.xFull("10000pt");
		this.inMinDistance = Code.xFull("0pt");
		this.inMaxDistance = Code.xFull("10000pt");
		this.outControl = undefined;
		this.inControl = undefined;
		this.toLabels = [];

		this.decoName = AST.Text.constant("none");
		this.layout = undefined;

		this.shape = "rectangle";
		this.anchor = nameAST("center");
		this.autoOn = false;
		this.autoDir = "left";
		this.textWidth = undefined;
		this.textHeight = undefined;
		this.textDepth = undefined;
		this.align = undefined;
		this.lineAlign = undefined;
		this.textFont = undefined;
		this.nodeFont = undefined;
		this.beginNode = [];
		this.endNode = [];
		this.name = undefined;
		this.idName = "";
		this.aliases = [];
		this.at = undefined;
		this.atCanvas = undefined;
		this.posShift = Geometry.identity;
		this.after = [];
		this.pos = Code.xFull("0.5");
		this.tangent = undefined;
		this.sloped = false;
		this.upsideDown = false;
		this.transformShape = false;
		this.labelDistance = Code.xFull("0pt");
		this.labelPosition = Code.read(TikzParser.anchorPlaceValue, constantSpan("above"));
		this.labelAngle = undefined;
		this.pinDistance = Code.xFull("3ex");
		this.pinPosition = Code.read(TikzParser.anchorPlaceValue, constantSpan("above"));
		this.pinEdge = Code.keys("");
		this.absolute = false;
		this.nodeQuotes = QuoteMeanings.label;
		this.edgeQuotes = QuoteMeanings.edge;
		this.picQuotes = QuoteMeanings.pic;
		this.nodeContents = undefined;
		this.nodeDistance = Code.read(TikzParser.distancePair, constantSpan("1cm"));
		this.onGrid = false;
		this.behindPath = false;

		for (var i = 0; i < Env.initializers.length; i++) {
			Env.initializers[i](this);
		}
	}

	/**
	 * StartPicture: the state of a new picture, from the state of its place. \pgfpicture starts the size of the
	 * picture, with its layers (pgfcorescopes.code.tex 206-248: \pgf@relevantforpicturesizetrue, the boxes of the
	 * layers), sets the color to the current color and the line width to 0.4pt, and resets the transformation
	 * (234-236), and \tikz@picture the codes of the picture and the collected transformations (tikz.code.tex
	 * 1727-1729): the bounding box is that of the picture (not overlay, not the cell of a matrix around it, not the box
	 * of a path picture), the layer is main and no transform canvas is around it, the colors are the reference color
	 * (Colors.base, PICTURE_WRITES; section 26, sem-color: the color of the text where the picture is put), and the rest
	 * (the keys, the styles, the font, the dash) is that of the place.
	 */
	/** @spec StartPicture */
	startPicture(): void {
		/** @branch StartPicture[run] */
		this.frozenRange = undefined;
		this.layout = undefined;
		this.pathPictureBox = undefined;
		this.atBeginPicture = [];
		this.atEndPicture = [];
		// (the local bounding boxes are those of the picture, whose names are of each picture: section 38,
		// issue-nested-picture)
		this.localBoxes = [];
		for (const s of Env.pictureStarts) Object.assign(this, s);
		// (the rest of the drawing state of a picture is that of the place where its box is put out: in a text, the
		// drawing state of the text, which TikZ puts out after the node uses its options, tikz.code.tex 4109)
		this.lw = PICTURE_WRITES.lwState;
		this.setGraphic(PICTURE_WRITES);
		this.T = Geometry.identity;
		this.transforms = undefined;
		this.canvas = undefined;
	}

	/**
	 * FadingStart: the colors of the place where a fading is declared, set back to the reference color (the current
	 * color, the stroke and the fill, as SetColor sets them), and the color of the text and the colors of fill= and
	 * draw= to their initial values: the picture of a fading starts from black, the reference color of the picture of a
	 * fading, wherever it is declared (section 38, issue-default-colors). The names of the colors and the macros stay.
	 */
	/** @spec FadingStart */
	fadingStart(): void {
		/** @branch FadingStart[run] */
		this.setGraphic(colorFields(Colors.base));
		this.textc = new AST.DefaultColor();
		this.paintValues = {fill: undefined, draw: undefined};
	}

	/**
	 * SetGraphic(changes): fields of the graphic state written (by the drawing code of the options, P), and the same in
	 * Λ.out, the drawing state written since the box of the object being made started (StartBox): a painting holds those,
	 * and takes the rest from where its box is put out (Finish). Written, not compared: node[draw=black] on a black path
	 * writes black.
	 */
	/** @spec SetGraphic */
	setGraphic(changes: Partial<Pick<Env, OutField | "cur">>): void {
		/** @branch SetGraphic[run] */
		Object.assign(this, changes);
		this.outState = {...this.outState, ...Env.outOf(changes)};
	}

	/**
	 * TextReset of the specification: the keys of the text of a node, which its text starts without
	 * (\tikz@text@reset in the group of the text, tikz.code.tex 1159-1168, and 3915 and 4343 for each part): the text width, height and
	 * depth, the color, the font, the opacity, node font and the alignment. A node in the text has them only as written
	 * for it, not those of the node around.
	 */
	textReset(): void {
		this.textWidth = undefined;
		this.textHeight = undefined;
		this.textDepth = undefined;
		this.textc = new AST.DefaultColor();
		this.textFont = undefined;
		this.top = undefined;
		this.nodeFont = undefined;
		this.align = undefined;
		this.lineAlign = undefined;
	}

	/** StartBox(): the box of an object starts with no drawing state written (\pgfscope … of the box). */
	/** @spec StartBox */
	startBox(): void {
		this.outState = {};
	}

	/** The attributes of a painting for the fields of the graphic state. */
	static outOf(f: Partial<Pick<Env, OutField>>): Partial<DrawAttrs> {
		// (a new set of attributes, filled field by field before it is given out)
		var o: {-readonly [K in keyof DrawAttrs]?: DrawAttrs[K]} = {};
		if (f.stroke !== undefined) o.stroke = f.stroke;
		if (f.fillc !== undefined) o.fill = f.fillc;
		if (f.lwState !== undefined) o.lw = f.lwState;
		if (f.dashState !== undefined) {
			o.dash = f.dashState.dash;
			o.dashPhase = f.dashState.phase;
		}
		if (f.cap !== undefined) o.cap = f.cap;
		if (f.join !== undefined) o.join = f.join;
		if (f.miter !== undefined) o.miter = f.miter;
		if (f.dop !== undefined) o.dop = f.dop;
		if (f.fop !== undefined) o.fop = f.fop;
		if (f.blend !== undefined) o.blend = f.blend;
		// (no soft mask is written too: \pgfsetfading of no fading, the start of a transparency group)
		if (f.softMask !== undefined) o.mask = SoftMask.fadingOf(f.softMask);
		return o;
	}

	/** Λ.colors, the colors by their names, as a table of names. */
	colorTable(): NameTable<Color> {
		return new NameTable("color", this.colors);
	}

	/** A copy of the local state (the tables and the lists in it are not changed, so they are shared). */
	duplicate(): Env {
		return Object.assign(Object.create(Env.prototype) as Env, this);
	}

	/**
	 * The local state that a picture nested in this state starts from (in the text of a node, a fading picture, the code
	 * of a declared pattern): a copy, without the baseline and the trims, which are of each picture, as their points
	 * name nodes of the picture around it (section 38, issue-nested-baseline).
	 */
	nestedPictureStart(): Env {
		var env = this.duplicate();
		env.baseline = env.trimLeft = env.trimRight = undefined;
		return env;
	}

	/**
	 * The scope of fields of Λ: f with the fields given, each restored to its value before f at the end of f, also when
	 * f stops with an error (the procedures that set a field of Λ for their time: UnderPath, WithDefault, OptionsOf,
	 * newpath). The other fields that f sets stay, as in the procedures of the specification; a group
	 * (DrawingContext.group) restores all of Λ.
	 */
	bind<T>(fields: Partial<EnvFields>, f: () => T): T {
		var self = this;
		return TikzUtil.withFields<EnvFields, T>(
			this,
			function (c) {
				Object.assign(self, c);
			},
			fields,
			f
		);
	}

	/** The handler .cd: Λ.path ← p, to the end of the key list (the UnderPath around it restores it). */
	cd(p: string): void {
		Object.assign(this, {path: p});
	}

	/** Both parts of a fresh \tikz@options list are local to its body. */
	/** @spec WithOptionList */
	withOptionList<T>(body: () => T): T {
		/** @branch WithOptionList[run] */
		var starts: Partial<EnvFields> = {pending: [], afterPlace: []};
		for (const s of Env.optionListStarts) starts = {...starts, ...s};
		return this.bind(starts, body);
	}

	/** The drawing attributes that ResetDrawAttrs restores. */
	drawAttrState(): DrawAttrState {
		return {
			stroke: this.stroke,
			fillc: this.fillc,
			lwState: this.lwState,
			cap: this.cap,
			join: this.join,
			miter: this.miter,
			dashState: this.dashState,
			rule: this.rule,
			dop: this.dop,
			fop: this.fop,
			blend: this.blend,
			softMask: this.softMask
		};
	}

	/** The ways of using a path (PathUses). */
	uses(): PathUses {
		return {
			modes: this.modes,
			modesOff: this.modesOff,
			modeCodes: this.modeCodes,
			picture: this.picture,
			preactions: this.preactions,
			postactions: this.postactions,
			decorate: this.decorate,
			snaked: this.snaked
		};
	}

	/** The mode of Λ (PathModes): \tikz@mode. */
	pathModes(): PathModes {
		return {modes: this.modes, modesOff: this.modesOff, modeCodes: this.modeCodes, picture: this.picture};
	}

	/**
	 * Adds the mode m after that of Λ (\tikz@addmode{m}): the flags that it turns on and off, its codes after those of Λ,
	 * its path picture.
	 */
	/** @spec AddPathModes */
	addPathModes(m: PathModes): void {
		/** @branch AddPathModes[run] */
		this.modes = new Set(
			[...this.modes, ...m.modes].filter(function (f) {
				return !m.modesOff.has(f);
			})
		);
		this.modesOff = new Set(
			[...this.modesOff, ...m.modesOff].filter(function (f) {
				return !m.modes.has(f);
			})
		);
		this.modeCodes = this.modeCodes.concat(m.modeCodes);
		if (m.picture !== undefined) {
			/** @branch AddPathModes[if d.picture ≠ ⊥] */
			this.picture = m.picture;
		}
	}

	/** No mode, no code of the mode and no path picture (\let\tikz@mode=\pgfutil@empty: a scope, tikz.code.tex 1838). */
	/** @spec StartModes */
	startModes(): void {
		/** @branch StartModes[run] */
		this.modes = new Set();
		this.modesOff = new Set();
		this.modeCodes = [];
		this.picture = undefined;
	}

	/**
	 * StartUses: no mode, action, decoration or snake (a path and a node, tikz.code.tex 2099-2109,
	 * 3798-3806).
	 */
	/** @spec StartUses */
	startUses(): void {
		/** @branch StartUses[run] */
		this.startModes();
		this.preactions = [];
		this.postactions = [];
		this.decorate = false;
		this.snaked = undefined;
	}

	/** No value of the items of the family of keys f (KeyFamilies: the start of KeysOf, and of the page). */
	startKeys(f: KeyFamily): void {
		Object.assign(this, keyFamilyItems.get(f));
	}

	/** The state that the use of the options changes (GraphicState). */
	graphicState(): GraphicState {
		return {
			lw: this.lw,
			lwState: this.lwState,
			dashState: this.dashState,
			cap: this.cap,
			join: this.join,
			miter: this.miter,
			rule: this.rule,
			dop: this.dop,
			fop: this.fop,
			blend: this.blend,
			cur: this.cur,
			stroke: this.stroke,
			fillc: this.fillc,
			canvas: this.canvas,
			frozenRange: this.frozenRange,
			outState: this.outState
		};
	}

	/** Sets the state that the use of the options changes. */
	setGraphicState(s: GraphicState): void {
		Object.assign(this, s);
	}

	/** Sets the drawing attributes (the fields of DrawAttrState are those of Λ). */
	setDrawAttrState(a: DrawAttrState): void {
		Object.assign(this, a);
	}

	/**
	 * ResetDrawAttrs of the specification: the drawing attributes of Λ.init (Λ.cur and Λ.textc are kept), with the
	 * register \pgflinewidth, which \pgfsetlinewidth{0.4pt} of a layer sets too (pgfcorelayers.code.tex 108).
	 */
	resetDrawAttrs(): void {
		this.setDrawAttrState(this.init);
		this.lw = this.lwState;
		// (a layer box writes nothing: \pgfonlayer sets the line width before the box, pgfcorelayers.code.tex 108; the
		// boxes are put out where the picture has written only its start, \pgf@insertlayers, pgfcorescopes.code.tex 306)
		this.outState = Env.outOf(PICTURE_WRITES);
	}

	/** Λ.pending with the drawing code f of an option after the others (\tikz@addoption). */
	addOption(f: (data: PathData) => void): void {
		this.pending = [...this.pending, f];
	}

	/**
	 * Λ.V and Λ.colors ← those of the state e: the macros and the colors that a command of the math of the page defined
	 * are names of the page (PageNames), which MathJax keeps, not of the page state.
	 */
	keepNamesOf(e: Env): void {
		this.V = e.V;
		this.colors = e.colors;
	}

	/** Λ.made ← []: the state of a command of the page notes the definitions that the command makes, in order. */
	noteDefinitions(): void {
		this.made = [];
	}

	/**
	 * The definitions that the command of the page made (Λ.made), which the state notes no more. A definition in a group
	 * of the command that has ended is not one of them: the state of the group noted it, as Λ.V.
	 */
	definitionsMade(): PageDefinition[] {
		var made = this.made ?? [];
		this.made = undefined;
		return made;
	}

	/**
	 * Λ.V with the meaning of the name set (the places of the table of section 20: \def, \let, a variable, …); copy: the
	 * name whose meaning a \let copies. A command of the page notes the definition (Λ.made).
	 */
	setMeaning(name: string, meaning: Meaning, copy?: string): void {
		this.V = Object.assign(TikzUtil.copyMap(this.V), {[name]: meaning});
		if (this.made !== undefined) {
			this.made = [...this.made, {kind: "defined", name: name, meaning: meaning, copy: copy}];
		}
	}

	/** Λ.colors with the colour of the name set (\colorlet, \definecolor). A command of the page notes the definition (Λ.made). */
	defineColor(name: string, color: Color): void {
		this.colors = this.colors.set(name, color);
		if (this.made !== undefined) {
			this.made = [...this.made, {kind: "color", name: name}];
		}
	}

	/** The em and the ex of the font (pt), as MathJax defines them: em is the size, ex is 0.43em, for every family. */
	fontMetrics(): {em: number; ex: number} {
		const em = this.font.size;
		return {em: em, ex: TikzConstants.exPerEm * em};
	}
}

/**
 * A code of the mode of a path, run in the order of the keys when the path is used, after its preactions (the codes
 * of \tikz@addmode in \tikz@mode, tikz.code.tex 51-52, 2208-2247): name path (tikzlibraryintersections.code.tex
 * 26-45), save path and use path (tikz.code.tex 536-537).
 */
export type ModeCode =
	| {kind: "name"; name: string; global: boolean}
	| {kind: "save"; name: string}
	| {kind: "use"; name: string};

/** The part of the state of a path that a path scope keeps local (PathEnv.local and PathEnv.restore). */
export interface PathLocalState {
	updateCurrent: boolean;
	updateNext: boolean;
	timer: Timer | undefined;
	tangent: (() => Point) | undefined;
	lastNode: NodeRef | undefined;
	S: Point;
	pending: {ref: NodeRef; p: Point} | undefined;
	border: NodeRef | undefined;
}

/**
 * The state of a path Ρ of the specification. A new path (newpath … end) makes a new one; the points of the
 * path are in the canvas coordinates, and L and S are before the transformation Λ.T.
 *
 * L and S are the last position and the saved position of TikZ (\tikz@lastx, \tikz@lastxsaved). S is the base of
 * + and ++; MakeLastPosition (the only procedure that moves them for a point of the path) updates S when
 * updateCurrent is true, and updateNext makes updateCurrent true again after the point (+ makes updateCurrent
 * false for its point only).
 */
export class PathEnv {
	segs: PathPiece[];
	L: Point;
	S: Point;
	updateCurrent: boolean;
	updateNext: boolean;
	// the move that waits for the border of its node (the node, resolved, and its center), and the node whose border
	// the last coordinate is (a node without an anchor, not a coordinate)
	pending: {ref: NodeRef; p: Point} | undefined;
	border: NodeRef | undefined;
	start: Point | undefined;
	timer: Timer | undefined;
	// the point that turn looks from toward L, of the last operation, before Λ.T: found when turn uses it, as the
	// macro \tikz@tangent is expanded then (undefined for \relax, the origin)
	tangent: (() => Point) | undefined;
	// the modes with which the path was used (Finish), which a path statement reads at its end
	usedModes: Set<string>;
	// the boxes of the objects of the path (nodes, pics, edges, children, graphs, the marks of plots), made when they
	// are read, put out after it and before it when the path is used (KeepObject, PutOut)
	front: Shape.Group[];
	behind: Shape.Group[];
	bbox: Rect | undefined;
	// the node that the next edge starts at, or undefined for the last point (\tikz@to@use@whom and
	// \tikz@to@last@fig@name of TikZ, set with \let: the groups give it back), resolved
	lastNode: NodeRef | undefined;
	// the shading of the bar of mindmap along the path (circle connection bar switch color)
	bar: Shading | undefined;
	// the soft mask that the scope fading of the path leaves in its scope (Ρ.scopeMask)
	scopeMask: Fading | undefined;
	// The coordinate system for points that size this node, saved when its placement begins.
	shapePoint?: Transform;
	// the path whose elements are read while this one is made: for the path of a node, the path that the node is on
	// (TikZ reads the options of a node while it reads that path); undefined: this path
	host: PathEnv | undefined;
	// whether this is the path of a path statement, whose elements are read (SubPath; InPath)
	read: boolean;

	/** A new path (the state of a path, Ρ, at its start: section 19). */
	constructor() {
		this.segs = [];
		this.L = {x: 0, y: 0};
		this.S = {x: 0, y: 0};
		this.updateCurrent = true;
		this.updateNext = true;
		this.pending = undefined;
		this.border = undefined;
		this.start = undefined;
		this.timer = undefined;
		this.tangent = undefined;
		this.usedModes = new Set();
		this.front = [];
		this.behind = [];
		this.bbox = undefined;
		this.lastNode = undefined;
		this.bar = undefined;
		this.scopeMask = undefined;
		this.host = undefined;
		this.read = false;
	}

	/**
	 * f, with the local part of the state restored at its end: the state that every group (DrawingContext.group) restores, as
	 * TeX restores what TikZ assigns locally: the update flags, the timer, the point of turn, whether the last element
	 * was a node, the saved position, the waiting
	 * move, the border of the node (\tikz@lastxsaved, \tikz@moveto@waiting, \iftikz@shapeborder). A group of a path
	 * lets some of them out, as TikZ assigns them again after the group (PathGroup). The rest (the segments, the objects,
	 * the bounding box, L) goes out.
	 */
	local<T>(f: () => T): T {
		var self = this;
		return TikzUtil.withFields<PathLocalState, T>(
			this,
			function (c) {
				Object.assign(self, c);
			},
			this.localState(),
			f
		);
	}

	/** Local(): a copy of the local part of the state, which local restores at the end of its function. */
	/** @spec Local */
	private localState(): PathLocalState {
		/** @branch Local[run] */
		return {
			updateCurrent: this.updateCurrent,
			updateNext: this.updateNext,
			timer: this.timer,
			tangent: this.tangent,
			lastNode: this.lastNode,
			S: this.S,
			pending: this.pending,
			border: this.border
		};
	}
}
