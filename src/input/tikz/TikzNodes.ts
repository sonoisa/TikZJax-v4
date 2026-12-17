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

import {List} from "../../fp/List.js";
import {Option} from "../../fp/Option.js";
import {constantSpan} from "./TexInput.js";
import type {Parser, SourceSpan as InputSpan} from "../../fp/Parsers.js";
import type {LayoutEdgeKind} from "../../util/tikz/LayoutEdge.js";
import type {QuotedCharacter} from "../../util/tikz/QuotedCharacters.js";
import {NameText, TikzUtil, UserText} from "../../util/tikz/TikzUtil.js";
import type {Constant, PointValue} from "../../util/tikz/TikzUtil.js";
/**
 * A character of <effects-text>: whether it is a run of spaces (space), whether it is a space of the font, a run of
 * spaces or a control space (blank), and the range of the input that it is written in (a group with its braces, a
 * control sequence with the spaces after it, a character, a run of spaces).
 */
export interface EffectsCharacter {
	space: boolean;
	blank: boolean;
	span: AST.SourceSpan;
}

/** The AST of a command that a tikz node holds: a picture, or a command outside of the pictures. */
export type TikzCommand = AST.Picture | AST.SetupType;

/** The AST of a command that a node text evaluates where MathJax reads it (TextCommand): a picture, or a TextSetupType. */
export type TextTikzCommand = AST.Picture | AST.TextSetupType;

/** The string of an Option: its value, or "" for None. */
function opt<T>(o: Option<T>, f: (x: T) => string = String): string {
	return o.isSome() ? f(o.get) : "";
}

/** The string of the terms of calc after its first term, each with its sign. */
function calcRestText(rest: List<{op: string; t: AST.CalcItem}>): string {
	return rest.map((ot) => " " + ot.op + " " + ot.t).mkString("");
}

/**
 * A copy of the value x of the AST (the same class, the same fields), whose fields change sets (WithKey: the value is
 * not changed, the parts on the way to its written values are copies).
 */
export function copied<T extends object>(x: T, change: (c: T) => void): T {
	var c: T = Object.assign(Object.create(Object.getPrototypeOf(x) as object | null) as object, x);
	change(c);
	return c;
}

/** The use of a value that was read (WithReadValue). */
export type UseValue<T, R> = (value: T) => R;
/**
 * What WithReadValue reads: a value of the AST, a written value or a whole macro that gives one, or a value that
 * ReadOperand read before, to be used later.
 */
export type Readable<T> = T | AST.WrittenValue<Readable<T>> | AST.WholeMacro<Readable<T>> | AST.ReadValue<T>;

export class AST {}

export namespace AST {
	/**
	 * A value of the AST read when it was parsed: every class of the AST but the written values and the whole macros,
	 * which are read again where they are used (section 20). WithReadValue uses such a value as it is, and ReadAt, which
	 * reads only written values, is not called on it (the layers of the evaluation add the methods of all the values:
	 * Kinds).
	 */
	export abstract class Parsed {
		/**
		 * The kind of the value among the values (AST.Value): read when it was parsed. The procedures that the
		 * specification writes with a case over these kinds (WithReadValue, Relative, …) tell it by the method of each
		 * kind (using); only the text of a coordinate (perpSide) tells a value
		 * read (AST.ReadValue) by this field. It is not named kind,
		 * which the classes of a union of the AST have (a case of the specification over them): every one of them is a
		 * Parsed.
		 */
		readonly reading = "parsed";
		/**
		 * WithKey(x, P) of this value (section 22): its written values and whole macros outside its key lists hold the key
		 * P; the value is not changed, the parts on the way to them are copies. A value whose fields hold none is itself;
		 * a class whose fields can hold one passes the key to them by its own method (test/tikz-unit/with-key.test.mjs
		 * names a class that does not).
		 */
		withKey(P: string): this {
			void P;
			return this;
		}
		/**
		 * KeptText(v, text) of section 20: the text of a value that the state keeps, as TikZ stores it in the macro of
		 * its name; a value read when it was parsed is the text that text makes of it.
		 */
		keptText(text: (x: this) => UserText): UserText {
			return text(this);
		}
		/**
		 * The open call where the reading of this value stopped (at its start, or after the + or ++ of a coordinate
		 * expression), read where the value is not used (PassItem); none for a value read to its end.
		 */
		stoppedCall(): AST.OpenCall | undefined {
			return undefined;
		}
		asKeyItem(): AST.KeyItem | undefined {
			return undefined;
		}
	}

	/**
	 * AST.Text(text): a text that a rule of a key value gives as the whole value (section 14): a word, a name, the name
	 * of a macro, or code kept as written. Its field is read where the value is used; WithReadValue uses it as it is.
	 * It is made of one value: a range (of the input, or a text made from one: SourceSpan.withText), whose text it is,
	 * or a constant of TikZJax (a string literal), whose range is that of constantSpan.
	 */
	export class Text<out T extends string = string> extends AST.Parsed {
		readonly kind = "text";
		get text(): T {
			return this.span.text as T;
		}
		readonly span: SourceSpan;

		// (the text given by its range, the one value of the text)
		constructor(text: SourceSpan) {
			super();
			this.span = text;
		}
		/** The text of a constant of TikZJax (a string literal), its range that of constantSpan. */
		static constant<S extends string>(c: Constant<S>): Text<S> {
			return new Text<S>(constantSpan(c));
		}
		override toString(): string {
			return this.text;
		}
	}

	/**
	 * AST.Items(items): a list that a rule of a key value gives as the whole value (section 14), each item a value of the
	 * AST; WithKey reaches each item.
	 */
	export class Items<out T extends AST.Value = AST.Value> extends AST.Parsed {
		readonly kind = "items";
		items: List<T>;

		constructor(items: List<T>) {
			super();
			this.items = items;
		}
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map(function (x) {
					return AST.keyed(x, P);
				});
			});
		}
		override toString(): string {
			return this.items.mkString(",");
		}
	}

	/**
	 * AST.Missing(): the value of a key used without one, and the empty value of a key whose row is =* (section 13),
	 * which the rule of the row reads as Missing; not the empty text AST.Text(""). NOVALUE is the one value of it.
	 */
	export class Missing extends AST.Parsed {
		readonly kind = "missing";

		override toString(): string {
			return "";
		}
	}

	/** A value of the AST: one read when it was parsed, a written value, or a whole macro. */
	export type Value = AST.Parsed | AST.WrittenValue | AST.WholeMacro;

	/** The value of a place of <capture>(R, X), whose rule R gives a T: a T, or a written value read by R where it is used. */
	export type Captured<T> = T | AST.WrittenValue<T>;

	/**
	 * What a rule of a key value gives (section 14): a value of the AST (a text, a list and Missing are AST.Text,
	 * AST.Items and AST.Missing).
	 */
	export type KeyValueShape = AST.Value;

	/**
	 * ⟨k=v⟩ of ⟪[…]⟫ (section 20): an item of a key list made directly, the key k (a constant) with the value v (a
	 * constant, or a text from the input), or without a value. A key with a value that TikZJax computed is the item of
	 * Keys.madeItem.
	 */
	export function keyItem<N extends string, V extends string>(
		k: Constant<N>,
		v?: Constant<V>
	): Option<AST.KeyItemType> {
		return new Option.Some<AST.KeyItemType>(
			new AST.KeyItem(constantSpan(k), v === undefined ? Option.empty : new Option.Some(constantSpan(v)))
		);
	}

	/**
	 * ⟨e⟩ of ⟪c⟫ in a key value (section 20): a value that TikZJax computed, the AST that the rule of the key gives for
	 * it (an expression of a number or a length, a coordinate, a name), made directly, so that it holds no written value;
	 * the key reads it as it is. Where an expansion puts it into a text (\pgfkeysvalueof, a macro of .store in), it
	 * puts its text (MadeText).
	 */
	export type MadeValue = AST.Expr | AST.CoordExpr | AST.Name | AST.ColorExpr | AST.Position;

	/**
	 * How the text of a value that TikZJax computed writes a number x (section 17): Num(x), not rounded, or TeXNum(x),
	 * where TikZ writes the value with \the, or SciNum(x), where TikZ gives a float of the fpu (a value of the data
	 * visualization). Only the text given to the code of the user is written so; the AST of the value always holds the
	 * number itself (numberExpr).
	 */
	export type Writing = "num" | "texnum" | "sci";

	/** The units with which TikZJax writes a number that it computed: none, or pt (\the of a length). */
	export type MadeUnit = "" | "pt";

	/** The spelling of x, including its sign: Num(x), TeXNum(x), or SciNum(x). */
	export function written(x: number, w: AST.Writing): string {
		return w === "num" ? TikzUtil.num(x) : w === "texnum" ? TikzUtil.texNum(x) : TikzUtil.sciNum(x);
	}

	/** ⟪[…]⟫: a key list made directly, of the items (keyItem, or the items of a key list that the code holds). */
	export function keyList(...items: Option<AST.KeyItemType>[]): AST.KeyList {
		return new AST.KeyList(List.fromArray(items));
	}

	/**
	 * ⟪⟨x⟩u⟫ (section 20): the expression of the number x with the unit u (none for ""), made directly: its digits are
	 * Num(x), not rounded (section 39, policy-numbers), and a negative x has the sign -.
	 */
	export function numberExpr(x: number, u: AST.MadeUnit = ""): AST.Expr {
		// (the digits of the number: the text that a <number> of the input is)
		var n = new AST.Number(
			UserText.of(AST.written(Math.abs(x), "num")),
			u === "" ? Option.empty : new Option.Some<string>(u),
			Option.empty,
			Option.empty
		);
		var t = new AST.Term(List.fromArray(x < 0 ? ["-"] : []), n, List.empty);
		return new AST.Expr(new AST.Terms(t, List.empty), Option.empty);
	}

	/**
	 * ⟨p⟩ of ⟪c⟫ (section 20): the coordinate of the point p of the canvas, (⟨p.x⟩pt,⟨p.y⟩pt), its numbers not rounded
	 * (numberExpr).
	 */
	export function pointCoord(p: PointValue): AST.CoordExpr {
		return new AST.CoordExpr("", AST.pointPlace(p));
	}

	/** The inside of the parentheses of pointCoord(p) (<coordinate-value>): ⟨p.x⟩pt,⟨p.y⟩pt. */
	export function pointPlace(p: PointValue): AST.Coord {
		return new AST.Coord(Option.empty, new AST.XY(AST.numberExpr(p.x, "pt"), AST.numberExpr(p.y, "pt"), Option.empty));
	}

	/**
	 * WithKey(x, P) of a value of the AST (section 22), by its method withKey, of the type of x (the method gives this,
	 * which a type parameter does not keep).
	 */
	export function keyed<T extends AST.Value>(x: T, P: string): T;
	export function keyed(x: AST.Value, P: string): AST.Value {
		return x.withKey(P);
	}

	// ---- the names of the types (section 11 of the AST document)

	/** A statement. */
	export type StmtType =
		| AST.PathStmt
		| AST.Scope
		| AST.Layer
		| AST.Foreach
		| AST.Calendar
		| AST.Group
		| AST.TikzSet
		| AST.PgfKeys
		| AST.KeysAlso
		| AST.Native
		| AST.TikzStyle
		| AST.Def
		| AST.Let
		| AST.ColorLet
		| AST.DefineColor
		| AST.SetSeed
		| AST.FadingPicture
		| AST.TikzFading
		| AST.DeclareFading
		| AST.DeclarePattern
		| AST.DataVisualization
		| AST.FontDecl
		| AST.Nop
		| AST.ResetBoundingBox
		| AST.Arrow
		| AST.Spy
		| AST.MacroStmt
		| AST.KeyHead
		| AST.KeyProse
		| AST.OpenStmt
		| AST.If
		| AST.PgfmathCommandType
		| AST.BreakForeach
		| AST.TikzMath
		| AST.PictureStmt
		| AST.MathAssign
		| AST.MathLet
		| AST.MathDeclare
		| AST.MathFor
		| AST.MathIf
		| AST.MathCode
		| AST.MathFunctionDeclaration
		| AST.MathReturn
		| AST.MathCall
		| AST.MathPrint
		| AST.ForEachColoredNode;

	/**
	 * A command outside of the pictures that a node text evaluates too (section 19, TextCommand): every one but the
	 * declarations, which PictureMacros reads in a node text (Typeset).
	 */
	export type TextSetupType =
		| AST.UseLibrary
		| AST.DeclareLayer
		| AST.SetLayers
		| AST.TikzSet
		| AST.PgfKeys
		| AST.TikzStyle
		| AST.ColorLet
		| AST.DefineColor
		| AST.SetSeed
		| AST.FadingPicture
		| AST.TikzFading
		| AST.DeclareFading
		| AST.DeclarePattern
		| AST.PgfmathCommandType
		| AST.TikzMath;

	/** A command outside of the pictures: one that a node text evaluates too, or a declaration (of the page). */
	export type SetupType = AST.TextSetupType | AST.Def | AST.Let;

	/** An element of a path. */
	export type PathElemType =
		| AST.Path.Elems
		| AST.Path.Move
		| AST.Path.Line
		| AST.Path.Close
		| AST.Path.Corner
		| AST.Path.Curve
		| AST.Path.Rectangle
		| AST.Path.Node
		| AST.Path.NodeForeach
		| AST.Path.NodeAlso
		| AST.Path.Options
		| AST.Path.Circle
		| AST.Path.Child
		| AST.Path.Cos
		| AST.Path.Sin
		| AST.Path.Svg
		| AST.Path.Extra
		| AST.Path.Scope
		| AST.Path.Arc
		| AST.Path.Edge
		| AST.Path.EdgeFromParent
		| AST.Path.Grid
		| AST.Path.Pic
		| AST.Path.Graph
		| AST.Path.Parabola
		| AST.Path.To
		| AST.Path.Foreach
		| AST.Path.Decorate
		| AST.Path.Let
		| AST.Path.ToNodes
		| AST.Path.Plot;

	/** The data of a plot: its points, an expression of its samples, or a function or a file of gnuplot. */
	export type PlotDataType = AST.PlotData.Coordinates | AST.PlotData.Expression | AST.PlotData.External;

	/** A point of plot coordinates (<plot-point>): a coordinate expression, or a macro whose value is points. */
	export type PlotPointType = AST.PlotPoint | AST.PlotPoints;

	// <plot-point> ::= <coord-expr>: one point of plot coordinates
	export class PlotPoint extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.c = c.c.withKey(P);
			});
		}
		c: AST.CoordExprType;

		constructor(c: AST.CoordExprType) {
			super();
			this.c = c;
		}
		override toString(): string {
			return this.c.toString();
		}
	}

	// <plot-point> ::= <open-call>(<plot-points>), and the macro of coordinates without braces: a macro whose value is
	// points of plot coordinates (\newcommand{\data}{(0,0) (1,2)}, coordinates {\data})
	export class PlotPoints extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.u = c.u.withKey(P);
			});
		}
		u: AST.WholeMacro<AST.PlotData.Coordinates>;

		constructor(u: AST.WholeMacro<AST.PlotData.Coordinates>) {
			super();
			this.u = u;
		}
		override toString(): string {
			return this.u.toString();
		}
	}

	export namespace PlotData {
		// <plot-points>: the points of plot coordinates, also the value of a macro there
		export class Coordinates extends AST.Parsed {
			readonly kind = "coordinates";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.points = c.points.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			points: List<AST.PlotPointType>;

			constructor(points: List<AST.PlotPointType>) {
				super();
				this.points = points;
			}
			override toString(): string {
				return "coordinates {" + this.points.mkString(" ") + "}";
			}
		}

		// <coord>: read for each sample, with the variable of the plot
		export class Expression extends AST.Parsed {
			readonly kind = "expression";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.point = c.point.withKey(P);
				});
			}
			point: AST.CoordExprType;

			constructor(point: AST.CoordExprType) {
				super();
				this.point = point;
			}
			override toString(): string {
				return String(this.point);
			}
		}

		// w'function' '{' … '}' and w'file' '{' … '}': gnuplot and the files, which TikZJax does not have
		export class External extends AST.Parsed {
			readonly kind = "external";
			// the word: function (gnuplot) or file
			source: string;
			text: string;

			constructor(source: string, text: string) {
				super();
				this.source = source;
				this.text = text;
			}
			override toString(): string {
				return this.source + "{" + this.text + "}";
			}
		}
	}

	/** A node (or coordinate, or pic) on a segment. */
	export type PathLabelType = AST.Path.Node | AST.Path.Pic | AST.Path.NodeForeach;

	/** An item of a node. */
	export type NodeItemType = AST.NodeItem.At | AST.NodeItem.Name | AST.Options;

	/** A coordinate expression: (…), +(…), ++(…), or a macro written alone whose value is one. */
	export type CoordExprType = AST.CoordExpr | AST.WholeMacro<AST.CoordExprType>;

	/**
	 * A control of a curve (<curve-rest>): a coordinate expression as written, or, in the curve that a curved to makes,
	 * the control of its key that ReadOperand read before, used where the curve is made.
	 */
	export type ControlType = AST.CoordExprType | AST.ReadValue<AST.CoordExpr>;

	/**
	 * A coordinate given at the place of a coordinate after the relation of a coordinate expression (<coord-place>): a
	 * coordinate, a macro whose value is one, or a coordinate that ReadCsValue read.
	 */
	export type CoordPlaceType = AST.CoordType | AST.WholeMacro<AST.CoordPlaceType> | AST.ReadValue<AST.CoordType>;

	/**
	 * A point of calc (a term, the point after a factor, a target: <calc-term>, <calc-point>, <calc-target>): a
	 * coordinate written, a macro whose value is read by the one rule of the macros of calc (<calc-macro-value>), which
	 * must be a point there (CalcPoint), or the value that ReadCsValue read.
	 */
	export type CalcPointType =
		| AST.CoordType
		| AST.WholeMacro<AST.CalcValueType>
		| AST.ReadValue<AST.CoordType | AST.Expr>;

	/**
	 * The value between the two ! of a modifier of calc (<calc-by>): a point to project or an amount, as written, a macro
	 * whose value is one of them, or the value that ReadCsValue read.
	 */
	export type CalcByType = AST.CalcPointType | AST.Captured<AST.Expr>;

	/**
	 * The value of a macro of calc that is a point or a number (<calc-macro-value>): a number in parentheses, a point,
	 * an amount, or the value with control sequences, written, which is read so after its whole expansion.
	 */
	export type CalcValueType = AST.CoordType | AST.Expr | AST.WrittenValue<AST.CalcValueType>;

	/** A coordinate in parentheses. */
	export type CoordType = AST.Coord;

	/** A coordinate inside a coordinate (the sides of -| and |-), as written or as ReadCsValue read it. */
	export type CoordPartType = AST.CoordType | AST.ReadValue<AST.CoordType>;

	/** The inside of the parentheses of a coordinate. */
	export type CoordBodyType =
		| AST.CoordLiteral
		| AST.WrittenValue<AST.CoordBodyType>
		| AST.WholeMacro<AST.CoordBodyType>
		| AST.ReadValue<AST.CoordLiteral>;

	/** The geometry read from coordinate contents, without the enclosing options. */
	export type CoordLiteral = AST.HV | AST.VH | AST.CalcCoord | AST.CsCoord | AST.Polar | AST.XY | AST.NodeCoord;

	/** An element of a key list. */
	export type KeyItemType = AST.KeyItem | AST.Quote | AST.EdgeEndItem | AST.Native | AST.AnimSpec;

	/** The value of a built-in key, read by the rule of the key (the rules of the values in section 14). */
	export type ValueType =
		| AST.Text
		| AST.Items
		| AST.Missing
		| AST.Expr
		| AST.CoordExpr
		| AST.Coord
		| AST.PathValue
		| AST.DashPattern
		| AST.Dash
		| AST.Grow
		| AST.Mark
		| AST.TipDim
		| AST.ColorExpr
		| AST.DefaultColor
		| AST.Remember
		| AST.LoopCount
		| AST.LoopAssignments
		| AST.LabelValue
		| AST.Position
		| AST.AndPair
		| AST.OfPair
		| AST.AngleSpec
		| AST.Around
		| AST.CmValue
		| AST.ControlsPair
		| AST.ThreePoints
		| AST.SwitchColor
		| AST.DateRange
		| AST.Tokens
		| AST.KeyList
		| AST.Name
		| AST.Spacing
		| AST.NodeCoord
		| AST.TextDelimiters
		| AST.LinePair
		| AST.DomainValue
		| AST.AmountAndKeyword
		| AST.PatternValue
		| AST.PatternBox
		| AST.ForeachItems
		| AST.Graph.NewEdge
		| AST.Graph.ClassPair
		| AST.Graph.Declaration
		| AST.Graph.PolarShift
		| AST.WrittenValue<AST.ValueType>
		| AST.WholeMacro<AST.ValueType>;

	/** An item of a spacing of a matrix (<spacing-item>): a length, or a word that chooses how it is measured. */
	export type SpacingItemType = AST.Expr | "between origins" | "between borders";

	/** A primary of an expression. */
	export type PrimaryType = AST.Paren | AST.Call | AST.Number | AST.MathQuote | AST.MathArray | AST.Index;

	/** A token of TeX code: a group, \verb, a parameter of \def, or a string. */
	export type TokenType = AST.Token.Group | AST.Token.Verb | AST.Param | string;

	/**
	 * An item of the list of \foreach: its value as written (<fe-value>: the spaces before it left out, a group alone its
	 * contents), a value with ... also with the texts before and after its first ... (<fe-dots>); the value is split at
	 * '/' for the variables, when they are assigned, and expanded where it is used.
	 */
	export type ForeachItemType = AST.ForeachValue | AST.ForeachDots;

	/** An item of the head of a \foreach (<fe-head>): the name of a variable (AST.Text), or options of the loop. */
	export type ForeachHeadItemType = AST.Text | AST.Options;

	/** The list of \foreach: its items, or a macro written alone whose value is the list. */
	export type ForeachListType = AST.ForeachItems | AST.WholeMacro<AST.ForeachItems>;

	/** An element of a chain of \graph. */
	export type GraphElementType = AST.Graph.Group | AST.Graph.Node | AST.Graph.Sublayout;

	/** The kind of an edge of a graph (<graph-edge-kind>): that of an edge of a layout, or -!-, which draws no edge. */
	export type GraphEdgeKind = LayoutEdgeKind | "-!-";

	/** An item of \calendar. */
	export type CalendarItemType = AST.Options | AST.NodeItem.Name | AST.NodeItem.At | AST.CalendarIf;

	/** A test of a date of \calendar (<cal-test>). */
	export type CalTestType = AST.Weekend | AST.DayOfMonth;

	/** The base color of a color expression: the name of the color. */
	export type ColorAtomType = string;

	/** A percentage of a color expression: the number as it is written. */
	export type PercentType = string;

	// ---- pictures and statements

	// <tikzpicture>, <tikz>
	export class Picture extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		opts: Option<AST.Options>;
		body: List<AST.StmtType>;

		constructor(opts: Option<AST.Options>, body: List<AST.StmtType>) {
			super();
			this.opts = opts;
			this.body = body;
		}
		override toString(): string {
			return "\\begin{tikzpicture}" + opt(this.opts) + " " + this.body.mkString(" ") + " \\end{tikzpicture}";
		}
	}

	// <plain-stmt>, w'\tikz' p:<tikz> and w'\begin' <arg>(w'tikzpicture') p:<tikzpicture>: the statement that places the
	// picture p where the command that runs it is (a command of the page or of a node text); not defined elsewhere
	export class PictureStmt extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.picture = c.picture.withKey(P);
			});
		}
		picture: AST.Picture;

		constructor(picture: AST.Picture) {
			super();
			this.picture = picture;
		}
		override toString(): string {
			return "\\tikz{" + this.picture.body.mkString(" ") + "}";
		}
	}

	/**
	 * The layer of a library: a library of TikZ (\usetikzlibrary), of PGF (\usepgflibrary) or of the algorithms of graph
	 * drawing (\usegdlibrary).
	 */
	export type LibraryLayer = "tikz" | "pgf" | "gd";

	// <usetikzlibrary>, <usepgflibrary>, <usegdlibrary>
	export class UseLibrary extends AST.Parsed {
		layer: LibraryLayer;
		// the names of the libraries, None for an empty item
		names: List<Option<string>>;

		constructor(layer: LibraryLayer, names: List<Option<string>>) {
			super();
			this.layer = layer;
			this.names = names;
		}
		override toString(): string {
			return (
				"\\use" +
				this.layer +
				"library{" +
				this.names
					.map(function (n) {
						return opt(n);
					})
					.mkString(",") +
				"}"
			);
		}
	}

	// <pgfdeclarelayer>
	export class DeclareLayer extends AST.Parsed {
		name: string;

		constructor(name: string) {
			super();
			this.name = name;
		}
		override toString(): string {
			return "\\pgfdeclarelayer{" + this.name + "}";
		}
	}

	// <pgfsetlayers>
	export class SetLayers extends AST.Parsed {
		// the names of the layers from the back, None for an empty item
		names: List<Option<string>>;

		constructor(names: List<Option<string>>) {
			super();
			this.names = names;
		}
		override toString(): string {
			return (
				"\\pgfsetlayers{" +
				this.names
					.map(function (n) {
						return opt(n);
					})
					.mkString(",") +
				"}"
			);
		}
	}

	// <tikzset>
	export class TikzSet extends AST.Parsed {
		keys: AST.KeyList;

		constructor(keys: AST.KeyList) {
			super();
			this.keys = keys;
		}
		override toString(): string {
			return "\\tikzset{" + this.keys + "}";
		}
	}

	// <keys-also>: \pgfkeysalso{keys}
	export class KeysAlso extends AST.Parsed {
		keys: AST.KeyList;

		constructor(keys: AST.KeyList) {
			super();
			this.keys = keys;
		}
		override toString(): string {
			return "\\pgfkeysalso{" + this.keys + "}";
		}
	}

	// <pgfkeys>, <pgfset>, <tikzgraphsset>: \pgfkeys{keys} (the root: None), \pgfset{keys} (/pgf), \tikzgraphsset{keys}
	// (/tikz/graphs)
	export class PgfKeys extends AST.Parsed {
		path: Option<string>;
		keys: AST.KeyList;

		constructor(path: Option<string>, keys: AST.KeyList) {
			super();
			this.path = path;
			this.keys = keys;
		}
		override toString(): string {
			const command = this.path.isSome()
				? this.path.get === "/tikz/graphs"
					? "\\tikzgraphsset"
					: "\\pgfset"
				: "\\pgfkeys";
			return command + "{" + this.keys + "}";
		}
	}

	// \pgfmathparse{e}, \pgfmathsetmacro{m}{e}, \pgfmathsetlengthmacro{m}{e}, \pgfmathtruncatemacro{m}{e}: the value of
	// the expression e set to \pgfmathresult or to the macro m
	export class MathSet extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.e = c.e.withKey(P);
			});
		}
		command: "pgfmathparse" | "pgfmathsetmacro" | "pgfmathsetlengthmacro" | "pgfmathtruncatemacro";
		macro: Option<string>;
		// (the expression, read when the picture is read; with a macro, a written value, read when it is evaluated:
		// pgfmath expands it before it reads it)
		e: AST.Captured<AST.Expr>;

		constructor(
			command: "pgfmathparse" | "pgfmathsetmacro" | "pgfmathsetlengthmacro" | "pgfmathtruncatemacro",
			macro: Option<string>,
			e: AST.Captured<AST.Expr>
		) {
			super();
			this.command = command;
			this.macro = macro;
			this.e = e;
		}
		override toString(): string {
			return (
				"\\" +
				this.command +
				this.macro
					.map(function (m) {
						return "{" + m + "}";
					})
					.getOrElse("") +
				"{" +
				this.e +
				"}"
			);
		}
	}

	// A condition of TeX cond yes \else no \fi: the statements of yes if the condition holds, else those of no
	export class If extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.cond = c.cond.withKey(P);
				c.yes = c.yes.map(function (x) {
					return x.withKey(P);
				});
				c.no = c.no.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		cond: AST.IfCondType;
		yes: List<AST.StmtType>;
		no: List<AST.StmtType>;

		constructor(cond: AST.IfCondType, yes: List<AST.StmtType>, no: List<AST.StmtType>) {
			super();
			this.cond = cond;
			this.yes = yes;
			this.no = no;
		}
		override toString(): string {
			return this.cond + " " + this.yes.mkString(" ") + " \\else " + this.no.mkString(" ") + " \\fi";
		}
	}

	/** The condition of a conditional of TeX (<if-cond>): a comparison, or whether a number is odd. */
	export type IfCondType = AST.Compare | AST.Odd;

	// \ifnum a rel b and \ifdim a rel b: the comparison of the values a and b (numbers or lengths, by the command)
	export class Compare extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
			});
		}
		// ("ifnum" or "ifdim")
		command: string;
		// (a value without a macro is read when the picture is read; with a macro, a written value, read when the
		// condition is evaluated)
		a: AST.Captured<AST.Expr>;
		rel: string;
		b: AST.Captured<AST.Expr>;

		constructor(command: string, a: AST.Captured<AST.Expr>, rel: string, b: AST.Captured<AST.Expr>) {
			super();
			this.command = command;
			this.a = a;
			this.rel = rel;
			this.b = b;
		}
		override toString(): string {
			return "\\" + this.command + " " + this.a + this.rel + this.b;
		}
	}

	// \ifodd a: whether the number a is odd (a value as that of \ifnum)
	export class Odd extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
			});
		}
		a: AST.Captured<AST.Expr>;

		constructor(a: AST.Captured<AST.Expr>) {
			super();
			this.a = a;
		}
		override toString(): string {
			return "\\ifodd " + this.a;
		}
	}

	/**
	 * A procedure of TikZJax where the input has TeX code: a part of the code of a key (the effect of a built-in key, the
	 * codes that the handlers make), a statement, an item of a key list. The parser does not make it: it has no name
	 * that the input can use. Its procedure takes the drawing context (an object of the output, which this layer does
	 * not know: Keys.native gives it).
	 */
	export class Native extends AST.Parsed {
		readonly kind = "native";
		name: string;
		run: (context: object) => void;

		constructor(name: string, run: (context: object) => void) {
			super();
			this.name = name;
			this.run = run;
		}
		override toString(): string {
			return "<" + this.name + ">";
		}
	}

	// <tikzfadingfrompicture>
	export class FadingPicture extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.picture = c.picture.withKey(P);
			});
		}
		picture: AST.Picture;

		constructor(picture: AST.Picture) {
			super();
			this.picture = picture;
		}
		override toString(): string {
			return (
				"\\begin{tikzfadingfrompicture}" +
				opt(this.picture.opts) +
				" " +
				this.picture.body.mkString(" ") +
				" \\end{tikzfadingfrompicture}"
			);
		}
	}

	// <tikzfading>
	export class TikzFading extends AST.Parsed {
		keys: AST.KeyList;

		constructor(keys: AST.KeyList) {
			super();
			this.keys = keys;
		}
		override toString(): string {
			return "\\tikzfading[" + this.keys + "]";
		}
	}

	// <pgfdeclarefading>: the names of the fading and of its shading, and the keys of the \tikzset before the shading
	export class DeclareFading extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = c.name.withKey(P);
				c.shading = c.shading.withKey(P);
			});
		}
		name: AST.Captured<AST.Text>;
		keys: AST.KeyList;
		shading: AST.Captured<AST.Text>;

		constructor(name: AST.Captured<AST.Text>, keys: AST.KeyList, shading: AST.Captured<AST.Text>) {
			super();
			this.name = name;
			this.keys = keys;
			this.shading = shading;
		}
		override toString(): string {
			return "\\pgfdeclarefading{" + this.name + "}{\\tikzset{" + this.keys + "}\\pgfuseshading{" + this.shading + "}}";
		}
	}

	// <tikzdeclarepattern>
	export class DeclarePattern extends AST.Parsed {
		keys: AST.KeyList;

		constructor(keys: AST.KeyList) {
			super();
			this.keys = keys;
		}
		override toString(): string {
			return "\\tikzdeclarepattern{" + this.keys + "}";
		}
	}

	// <dv-stmt>: \datavisualization, its blocks in the order written
	export class DataVisualization extends AST.Parsed {
		blocks: List<AST.DvBlockType>;

		constructor(blocks: List<AST.DvBlockType>) {
			super();
			this.blocks = blocks;
		}
		override toString(): string {
			return "\\datavisualization " + this.blocks.mkString(" ") + ";";
		}
	}

	/** A block of <dv-stmt>. */
	export type DvBlockType = AST.DvOptions | AST.DvData | AST.DvDataPoint;

	// <dv-block>: [keys], options of the data visualization used where they are written
	export class DvOptions extends AST.Parsed {
		keys: AST.KeyList;

		constructor(keys: AST.KeyList) {
			super();
			this.keys = keys;
		}
		override toString(): string {
			return "[" + this.keys + "]";
		}
	}

	// <dv-block>: data [opts] {body}, the body kept as written (its lines are the lines of its format)
	export class DvData extends AST.Parsed {
		opts: Option<AST.Options>;
		body: AST.Text<UserText>;

		constructor(opts: Option<AST.Options>, body: AST.Text<UserText>) {
			super();
			this.opts = opts;
			this.body = body;
		}
		override toString(): string {
			return "data" + (this.opts.isSome() ? this.opts.get : "") + "{" + this.body.text + "}";
		}
	}

	// <dv-block>: data point [opts], one data point whose attributes are the keys of opts under /data point/
	export class DvDataPoint extends AST.Parsed {
		opts: Option<AST.Options>;

		constructor(opts: Option<AST.Options>) {
			super();
			this.opts = opts;
		}
		override toString(): string {
			return "data point" + (this.opts.isSome() ? this.opts.get : "");
		}
	}

	// <arrow-stmt>: \arrow and \arrowreversed of the code of a mark
	export class Arrow extends AST.Parsed {
		cmd: string;
		opts: Option<AST.Options>;
		tip: UserText;

		constructor(cmd: string, opts: Option<AST.Options>, tip: UserText) {
			super();
			this.cmd = cmd;
			this.opts = opts;
			this.tip = tip;
		}
		override toString(): string {
			return this.cmd + opt(this.opts) + "{" + this.tip + "}";
		}
	}

	// <spy-stmt>: \spy[options] on <coord> in node <node items>;
	export class Spy extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.on = c.on.withKey(P);
			});
		}
		opts: Option<AST.Options>;
		// (the point, with the range of the input it is read from, as the at of a node)
		on: AST.NodeItem.At;
		// (the items of the node in which the copy is, read after the point or after the open call where it stopped)
		rest: AST.Following<List<AST.NodeItemType>>;

		constructor(opts: Option<AST.Options>, on: AST.NodeItem.At, rest: AST.Following<List<AST.NodeItemType>>) {
			super();
			this.opts = opts;
			this.on = on;
			this.rest = rest;
		}
		override toString(): string {
			return "\\spy" + opt(this.opts) + " on " + this.on.at + " " + this.rest;
		}
	}

	// <tikzstyle>
	export class TikzStyle extends AST.Parsed {
		readonly nameRange: SourceSpan;
		get name(): UserText {
			return writtenTextOf({span: this.nameRange});
		}
		defaultRange: Option<SourceSpan>;
		add: Option<string>;
		keyRange: SourceSpan;

		constructor(name: SourceSpan, defval: Option<SourceSpan>, add: Option<string>, keys: SourceSpan) {
			super();
			this.nameRange = name;
			this.defaultRange = defval;
			this.add = add;
			this.keyRange = keys;
		}
		get defval(): Option<UserText> {
			return this.defaultRange.map((span) => writtenTextOf({span}));
		}
		get keys(): UserText {
			return writtenTextOf({span: this.keyRange});
		}
		override toString(): string {
			return (
				"\\tikzstyle{" +
				this.name +
				"}" +
				opt(this.defval, function (d) {
					return "[" + d + "]";
				}) +
				opt(this.add) +
				"=[" +
				this.keys +
				"]"
			);
		}
	}

	// <def>
	export class Def extends AST.Parsed {
		cs: string;
		params: string;
		body: AST.Tokens;
		// the command: def, or edef, which expands the body when it defines the macro
		command: "def" | "edef";
		// the default of the first argument, which may be omitted ([n][d] of \newcommand), or None
		defaultRange: Option<SourceSpan>;
		get default(): Option<UserText> {
			return this.defaultRange.map((span) => writtenTextOf({span}));
		}

		constructor(cs: string, params: string, body: AST.Tokens, command: "def" | "edef", default_: Option<SourceSpan>) {
			super();
			this.cs = cs;
			this.params = params;
			this.body = body;
			this.command = command;
			this.defaultRange = default_;
		}
		/** Whether the definition expands its body when it is made (\edef). */
		expandsBody(): boolean {
			return this.command === "edef";
		}
		override toString(): string {
			return "\\" + this.command + this.cs + this.params + "{" + this.body + "}";
		}
	}

	// \let\a\b: the name a means what b means now
	export class Let extends AST.Parsed {
		cs: string;
		to: string;

		constructor(cs: string, to: string) {
			super();
			this.cs = cs;
			this.to = to;
		}
		override toString(): string {
			return "\\let" + this.cs + this.to;
		}
	}

	// <colorlet>
	export class ColorLet extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.color = c.color.withKey(P);
			});
		}
		name: string;
		color: AST.Captured<AST.ColorExpr>;

		constructor(name: string, color: AST.Captured<AST.ColorExpr>) {
			super();
			this.name = name;
			this.color = color;
		}
		override toString(): string {
			return "\\colorlet{" + this.name + "}{" + this.color + "}";
		}
	}

	// <definecolor>
	export class DefineColor extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.color = AST.keyed(c.color, P);
			});
		}
		name: string;
		color: AST.DefinedColorType;

		constructor(name: string, color: AST.DefinedColorType) {
			super();
			this.name = name;
			this.color = color;
		}
		override toString(): string {
			return "\\definecolor{" + this.name + "}" + this.color;
		}
	}

	/** The color of \definecolor (<definecolor>), by its model: numbers, the hexadecimal digits of HTML, or a name. */
	export type DefinedColorType = AST.ModelColor | AST.HtmlColor | AST.NamedColor;

	// the numbers of a color of the model rgb, RGB, cmyk or gray in <definecolor>
	export class ModelColor extends AST.Parsed {
		readonly kind = "model";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.values = c.values.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		model: "rgb" | "RGB" | "cmyk" | "gray";
		values: List<AST.Captured<AST.Expr>>;

		constructor(model: "rgb" | "RGB" | "cmyk" | "gray", values: List<AST.Captured<AST.Expr>>) {
			super();
			this.model = model;
			this.values = values;
		}
		override toString(): string {
			return "{" + this.model + "}{" + this.values.mkString(",") + "}";
		}
	}

	// the six hexadecimal digits of a color of the model HTML in <definecolor>
	export class HtmlColor extends AST.Parsed {
		readonly kind = "HTML";
		hex: string;

		constructor(hex: string) {
			super();
			this.hex = hex;
		}
		override toString(): string {
			return "{HTML}{" + this.hex + "}";
		}
	}

	// a name of the colors of MathJax, of the model named in <definecolor>
	export class NamedColor extends AST.Parsed {
		readonly kind = "named";
		name: string;

		constructor(name: string) {
			super();
			this.name = name;
		}
		override toString(): string {
			return "{named}{" + this.name + "}";
		}
	}

	// <pgfmathsetseed>
	export class SetSeed extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.e = c.e.withKey(P);
			});
		}
		e: AST.Captured<AST.Expr>;

		constructor(e: AST.Captured<AST.Expr>) {
			super();
			this.e = e;
		}
		override toString(): string {
			return "\\pgfmathsetseed{" + this.e + "}";
		}
	}

	// <pgfmathprintnumberto>: \pgfmathprintnumberto[o]{e}{m}: the number of the expression e, written in the number
	// format with the options o (section 23), set to the macro m
	export class PrintNumberTo extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.e = c.e.withKey(P);
			});
		}
		o: Option<AST.Options>;
		e: AST.Captured<AST.Expr>;
		macro: string;

		constructor(o: Option<AST.Options>, e: AST.Captured<AST.Expr>, macro: string) {
			super();
			this.o = o;
			this.e = e;
			this.macro = macro;
		}
		override toString(): string {
			return "\\pgfmathprintnumberto" + this.o.map(String).getOrElse("") + "{" + this.e + "}{" + this.macro + "}";
		}
	}

	/**
	 * A command of pgfmath of the chapters 95 and 97 of the manual, or the command form of a function (section 23).
	 */
	export type PgfmathCommandType =
		| AST.MathSet
		| AST.PrintNumberTo
		| AST.MathCommand
		| AST.BaseCommand
		| AST.SetBaseNumberLength
		| AST.GenerateRandom
		| AST.RandomInteger
		| AST.DeclareRandomList
		| AST.RandomItem;

	// <pgfmath-command>: the command form \pgfmath<name> of a function of the table (its control sequence, which the
	// table of the command forms gives the function of), with its arguments in braces, each a comma list of expressions
	export class MathCommand extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.args = c.args.map(function (a) {
					return a.withKey(P);
				});
			});
		}
		command: string;
		args: List<AST.Captured<AST.Items<AST.Expr>>>;
		// (the macro that the command sets: none, \pgfmathresult)
		readonly macro: Option<string> = Option.empty;

		constructor(command: string, args: List<AST.Captured<AST.Items<AST.Expr>>>) {
			super();
			this.command = command;
			this.args = args;
		}
		override toString(): string {
			return (
				this.command +
				this.args
					.map(function (a) {
						return "{" + a + "}";
					})
					.mkString("")
			);
		}
	}

	/**
	 * <base-digit>: a digit of a number in a base, as written, and its value (DigitValue of section 23): 0 to 9, 10 to 35
	 * of a letter, or undefined of a ".", which is no digit.
	 */
	export class Digit {
		readonly value: number | undefined;
		constructor(readonly text: UserText) {
			const k = parseInt(text, 36);
			this.value = isNaN(k) ? undefined : k;
		}
	}

	/** <base-digits-text>: the digits of a number in a base, as written. */
	export class Digits extends AST.Parsed {
		constructor(readonly digits: List<AST.Digit>) {
			super();
		}
		override toString(): string {
			return this.digits.map((d) => d.text).mkString("");
		}
	}

	/** The commands of the bases of pgfmath (pgfmathfunctions.base.code.tex), without \pgfmath. */
	export type BaseCommandName = "basetodec" | "dectobase" | "dectoBase" | "basetobase" | "basetoBase" | "todigitlist";

	// <pgfmathbasetodec>, <pgfmathdectobase>, <pgfmathdectoBase>, <pgfmathbasetobase>, <pgfmathbasetoBase>,
	// <pgfmathtodigitlist>: the macro gets the digits of a number in a base; digits are the digits written (none, or
	// the digits of one number), numbers the expressions of the numbers and the bases
	export class BaseCommand extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.digits = c.digits.map(function (d) {
					return d.withKey(P);
				});
				c.numbers = c.numbers.map(function (n) {
					return n.withKey(P);
				});
			});
		}
		command: AST.BaseCommandName;
		macro: Option<string>;
		digits: List<AST.Captured<AST.Digits>>;
		numbers: List<AST.Captured<AST.Expr>>;

		constructor(
			command: AST.BaseCommandName,
			macro: Option<string>,
			digits: List<AST.Captured<AST.Digits>>,
			numbers: List<AST.Captured<AST.Expr>>
		) {
			super();
			this.command = command;
			this.macro = macro;
			this.digits = digits;
			this.numbers = numbers;
		}
		override toString(): string {
			var group = function (x: unknown): string {
				return "{" + String(x) + "}";
			};
			return (
				"\\pgfmath" +
				this.command +
				group(this.macro.getOrElse("")) +
				this.digits.map(group).mkString("") +
				this.numbers.map(group).mkString("")
			);
		}
	}

	// <pgfmathsetbasenumberlength>
	export class SetBaseNumberLength extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.n = c.n.withKey(P);
			});
		}
		n: AST.Captured<AST.Expr>;

		constructor(n: AST.Captured<AST.Expr>) {
			super();
			this.n = n;
		}
		override toString(): string {
			return "\\pgfmathsetbasenumberlength{" + this.n + "}";
		}
	}

	// \pgfmathgeneratepseudorandomnumber: \pgfmathresult gets the next integer of the random numbers
	export class GenerateRandom extends AST.Parsed {
		// (the macro that the command sets: none, \pgfmathresult)
		readonly macro: Option<string> = Option.empty;

		override toString(): string {
			return "\\pgfmathgeneratepseudorandomnumber";
		}
	}

	// <pgfmathrandominteger>: the macro gets a random integer from a to b
	export class RandomInteger extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
			});
		}
		macro: Option<string>;
		a: AST.Captured<AST.Expr>;
		b: AST.Captured<AST.Expr>;

		constructor(macro: Option<string>, a: AST.Captured<AST.Expr>, b: AST.Captured<AST.Expr>) {
			super();
			this.macro = macro;
			this.a = a;
			this.b = b;
		}
		override toString(): string {
			return "\\pgfmathrandominteger{" + this.macro.getOrElse("") + "}{" + this.a + "}{" + this.b + "}";
		}
	}

	// <pgfmathdeclarerandomlist>: the random list of the name, its items as written
	export class DeclareRandomList extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = c.name.withKey(P);
			});
		}
		name: AST.Captured<AST.Text<UserText>>;
		items: List<AST.Tokens>;

		constructor(name: AST.Captured<AST.Text<UserText>>, items: List<AST.Tokens>) {
			super();
			this.name = name;
			this.items = items;
		}
		override toString(): string {
			return (
				"\\pgfmathdeclarerandomlist{" +
				this.name +
				"}{" +
				this.items
					.map(function (t) {
						return "{" + t + "}";
					})
					.mkString("") +
				"}"
			);
		}
	}

	// <pgfmathrandomitem>: the macro gets an item of the random list of the name, chosen at random
	export class RandomItem extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = c.name.withKey(P);
			});
		}
		macro: Option<string>;
		name: AST.Captured<AST.Text<UserText>>;

		constructor(macro: Option<string>, name: AST.Captured<AST.Text<UserText>>) {
			super();
			this.macro = macro;
			this.name = name;
		}
		override toString(): string {
			return "\\pgfmathrandomitem{" + this.macro.getOrElse("") + "}{" + this.name + "}";
		}
	}

	// <path-stmt>(T), <open-path-stmt>
	// (the commands of the statements, \draw, \node, \matrix, …, are expanded into the elements of a \path; cmd is the
	// command written, which the error of a statement out of a picture names; end is the end of the path after its
	// elements: read, or, where their reading stopped at an open call, the end T that the body around gives a path)
	export class PathStmt extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.elems = c.elems.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		cmd: string;
		elems: List<AST.PathElemType>;
		end: AST.Following<Option<never>, unknown>;

		constructor(cmd: string, elems: List<AST.PathElemType>, end: AST.Following<Option<never>, unknown>) {
			super();
			this.cmd = cmd;
			this.elems = elems;
			this.end = end;
		}
		override toString(): string {
			return "\\path " + this.elems.mkString(" ") + ";";
		}
	}

	// <scope-env>
	export class Scope extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		opts: Option<AST.Options>;
		body: List<AST.StmtType>;

		constructor(opts: Option<AST.Options>, body: List<AST.StmtType>) {
			super();
			this.opts = opts;
			this.body = body;
		}
		override toString(): string {
			return "\\begin{scope}" + opt(this.opts) + " " + this.body.mkString(" ") + " \\end{scope}";
		}
	}

	// <layer-env>
	export class Layer extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		layer: string;
		body: List<AST.StmtType>;

		constructor(layer: string, body: List<AST.StmtType>) {
			super();
			this.layer = layer;
			this.body = body;
		}
		override toString(): string {
			return "\\begin{pgfonlayer}{" + this.layer + "} " + this.body.mkString(" ") + " \\end{pgfonlayer}";
		}
	}

	// <stmt> ::= '{' <stmts> '}'
	export class Group extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		body: List<AST.StmtType>;

		constructor(body: List<AST.StmtType>) {
			super();
			this.body = body;
		}
		override toString(): string {
			return "{" + this.body.mkString(" ") + "}";
		}
	}

	/**
	 * What a declaration of the font sets (ReadFontDecl), with its command as written (\small): a declaration without an
	 * argument (simple), one axis of the font (axis: \fontfamily{f}), the size and the distance of the lines (size:
	 * \fontsize{s}{b}), or the whole font but its size (use: \usefont{e}{f}{m}{n}).
	 */
	export interface SimpleFontDeclaration {
		readonly kind: "simple";
		readonly name: string;
	}
	export type FontDeclaration =
		| SimpleFontDeclaration
		| {readonly kind: "axis"; readonly name: string; readonly value: Captured<Text>}
		| {readonly kind: "size"; readonly size: Captured<Expr>; readonly skip: Captured<Expr>}
		| {
				readonly kind: "use";
				readonly encoding: Captured<Text>;
				readonly family: Captured<Text>;
				readonly series: Captured<Text>;
				readonly shape: Captured<Text>;
		  };

	// a declaration of the font as a statement, or in a value of font or node font (\tiny, \bfseries, \fontsize{8}{10})
	export class FontDecl extends AST.Parsed {
		constructor(
			readonly cmd: string,
			readonly declaration: FontDeclaration
		) {
			super();
		}
		override toString(): string {
			return this.cmd;
		}
	}

	// a macro in the place of a statement and the statements after it as they are written: the macro reads its arguments
	// from the rest, and its value is read alone as statements (ExpandStatement); the body around reads the rest after
	// the arguments (AST.OpenStmt)
	export class MacroStmt extends AST.Parsed {
		name: string;
		readonly restRange: SourceSpan;
		get rest(): UserText {
			return writtenTextOf({span: this.restRange});
		}

		// (the rule of the statements that the macro stands for, which reads the tokens that it puts: <stmts-open> in a
		// picture, <math-stmts> in \tikzmath; ExpandStatement)
		readonly body: AST.Rule<List<AST.StmtType>>;

		constructor(
			name: string,
			rest: SourceSpan,
			readonly span: SourceSpan,
			body: AST.Rule<List<AST.StmtType>>
		) {
			super();
			this.name = name;
			this.restRange = rest;
			this.body = body;
		}
		override toString(): string {
			return this.name + " " + this.rest;
		}
	}

	// a control sequence that is no command of the language at the start of a statement of the code of a key, and the
	// input after it as written (<key-head>): where it is used, a macro statement if it has a meaning, else the start of
	// a text of the code (Stmt⟦AST.KeyHead⟧). span is the range from the name to the end of the rest.
	export class KeyHead extends AST.Parsed {
		name: string;
		readonly restRange: SourceSpan;
		get rest(): UserText {
			return writtenTextOf({span: this.restRange});
		}

		constructor(
			name: string,
			rest: SourceSpan,
			readonly span: SourceSpan
		) {
			super();
			this.name = name;
			this.restRange = rest;
		}
		override toString(): string {
			return this.name + " " + this.rest;
		}
	}

	// a text of the code of a key, as written (<key-prose>), which the key typesets where it is used (KeyCodeText)
	export class KeyProse extends AST.Parsed {
		readonly textRange: SourceSpan;
		get text(): UserText {
			return writtenTextOf({span: this.textRange});
		}

		constructor(text: SourceSpan) {
			super();
			this.textRange = text;
		}
		override toString(): string {
			return this.text;
		}
	}

	// a statement whose reading stopped at an open call (a macro statement, a path, a calendar), and the rule of the body
	// around it (<stmts>, <stmts-open>, <if-stmts> or <math-stmts>), which reads the statements after the text that the call and the
	// statement read (the levels around an open call: ReadOn)
	export class OpenStmt extends AST.Parsed {
		stmt: AST.StmtType;
		rule: AST.Rule<List<AST.StmtType>>;

		constructor(stmt: AST.StmtType, rule: AST.Rule<List<AST.StmtType>>) {
			super();
			this.stmt = stmt;
			this.rule = rule;
		}
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.stmt = c.stmt.withKey(P);
			});
		}
		override toString(): string {
			return this.stmt.toString();
		}
	}

	/**
	 * What follows a part of a rule whose reading may stop at an open call (Following of the AST document): the parts
	 * read as written (AST.ParsedPart), or, where the reading stopped, the rule that reads them where the value of the
	 * call is used (AST.AfterCall). The rule is the one that reads the same parts written without the call, with what the
	 * part knew around it: the evaluation reads by the kind of this value, not by whether a call left a text.
	 */
	export type Following<T, U = T> = AST.ParsedPart<T> | AST.AfterCall<U>;

	// the parts after a part of a rule, read as written: value (None where they have no value: a ';' or a word)
	export class ParsedPart<out T> extends AST.Parsed {
		readonly kind = "parsed";
		value: T;

		constructor(value: T) {
			super();
			this.value = value;
		}
		override toString(): string {
			return String(this.value);
		}
	}

	// the parts after an open call where the reading of a rule stopped: rule reads them from the text after the
	// arguments of the call, where its value is used (ReadRest of section 20)
	export class AfterCall<out U> extends AST.Parsed {
		readonly kind = "after call";
		rule: AST.Rule<U>;

		constructor(rule: AST.Rule<U>) {
			super();
			this.rule = rule;
		}
		override toString(): string {
			return "";
		}
	}

	/**
	 * ByFollowing(f, read, after): what follows a part, told by its kind, in this one procedure: read of the value read
	 * as written, or after of the rule that reads the parts after an open call.
	 */
	/** @spec ByFollowing */
	export function byFollowing<T, U, R>(
		f: AST.Following<T, U>,
		read: (x: T) => R,
		after: (f: AST.AfterCall<U>) => R
	): R {
		/** @branch ByFollowing[run] */
		switch (f.kind) {
			case "parsed":
				/** @branch ByFollowing[case f: AST.ParsedPart(x)] */
				return read(f.value);
			case "after call":
				/** @branch ByFollowing[case f: AST.AfterCall(K)] */
				return after(f);
		}
	}

	/** WithKey of what follows a part: the parts read hold the key; the rule of the parts after a call holds none. */
	export function followingWithKey<T extends AST.Parsed, U>(f: AST.Following<T, U>, P: string): AST.Following<T, U> {
		return byFollowing<T, U, AST.Following<T, U>>(
			f,
			(x) => new AST.ParsedPart(x.withKey(P)),
			(a) => a
		);
	}

	/**
	 * The target of an operation that can have the target cycle (OperationTarget of the AST document): the value
	 * written (AST.Target), or the word cycle (AST.Cycle). The evaluation tells them in one procedure,
	 * WithOperationTarget (section 25).
	 */
	export type OperationTarget<T extends {withKey(P: string): T}> = AST.Target<T> | AST.Cycle;

	// a target written as a value
	export class Target<out T extends {withKey(P: string): T}> extends AST.Parsed {
		readonly kind = "target";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.value = c.value.withKey(P);
			});
		}
		value: T;

		constructor(value: T) {
			super();
			this.value = value;
		}
		override toString(): string {
			return String(this.value);
		}
	}

	// the target cycle: the operation to (current subpath start), then -- cycle (\tikz@cycle@expander@add,
	// tikz.code.tex 2800-2802)
	export class Cycle extends AST.Parsed {
		readonly kind = "cycle";
		override toString(): string {
			return "cycle";
		}
	}

	// \makeatletter, \makeatother, \relax
	export class Nop extends AST.Parsed {
		cmd: string;

		constructor(cmd: string) {
			super();
			this.cmd = cmd;
		}
		override toString(): string {
			return this.cmd;
		}
	}

	// \pgfresetboundingbox
	export class ResetBoundingBox extends AST.Parsed {
		override toString(): string {
			return "\\pgfresetboundingbox";
		}
	}

	// ---- the elements of paths

	export namespace Path {
		// <path-elem> ::= <open-call>(<path-value>): a macro written at the start of an element, whose value is elements
		// (\fill \mypath;)
		export class Elems extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.u = c.u.withKey(P);
				});
			}
			u: AST.OpenCall<AST.PathValue>;

			constructor(u: AST.OpenCall<AST.PathValue>) {
				super();
				this.u = u;
			}
			override toString(): string {
				return this.u.toString();
			}
		}

		// <path-elem> ::= <coord-expr>
		export class Move extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.c = c.c.withKey(P);
				});
			}
			c: AST.CoordExprType;

			constructor(c: AST.CoordExprType) {
				super();
				this.c = c;
			}
			override toString(): string {
				return this.c.toString();
			}
		}

		// '-' '-' <line-rest>
		export class Line extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.Path.ToPoint<AST.CoordExprType>;

			constructor(r: AST.Path.ToPoint<AST.CoordExprType>) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "-- " + this.r;
			}
		}

		// '-' '-' <label>* w'cycle' (<line-rest>), and the close after an operation whose target is cycle
		// (WithOperationTarget, section 25)
		export class Close extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.labels = c.labels.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			labels: List<AST.PathLabelType>;

			constructor(labels: List<AST.PathLabelType>) {
				super();
				this.labels = labels;
			}
			override toString(): string {
				return "-- " + this.labels.mkString("", " ", " ") + "cycle";
			}
		}

		// '-' '|' <to-point-rest>, '|' '-' <to-point-rest>
		export class Corner extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			op: string;
			r: AST.Path.ToPoint;

			constructor(op: string, r: AST.Path.ToPoint) {
				super();
				this.op = op;
				this.r = r;
			}
			override toString(): string {
				return this.op + " " + this.r;
			}
		}

		// '.' '.' <curve-rest>
		export class Curve extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.Path.CurveRest;

			constructor(r: AST.Path.CurveRest) {
				super();
				this.r = r;
			}
			override toString(): string {
				return ".. " + this.r;
			}
		}

		// w'rectangle' <to-point-rest>
		export class Rectangle extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.Path.ToPoint;

			constructor(r: AST.Path.ToPoint) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "rectangle " + this.r;
			}
		}

		// w'node' <node-rest>
		export class Node extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.n = c.n.withKey(P);
				});
			}
			n: AST.NodeSpec;

			constructor(n: AST.NodeSpec) {
				super();
				this.n = n;
			}
			override toString(): string {
				return "node " + this.n;
			}
		}

		// <node-foreach> and a node or a pic (node foreach, pic foreach): the loops, whose innermost body is empty, and the
		// item placed in each iteration
		export class NodeForeach extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.f = c.f.withKey(P);
					c.item = c.item.withKey(P);
				});
			}
			f: AST.PathForeach;
			item: AST.Path.Node | AST.Path.Pic;

			constructor(f: AST.PathForeach, item: AST.Path.Node | AST.Path.Pic) {
				super();
				this.f = f;
				this.item = item;
			}
			override toString(): string {
				return "foreach " + this.f + " " + this.item;
			}
		}

		// w'node' w'also' <options>* '(' <node-name> ')'
		export class NodeAlso extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.name = c.name.withKey(P);
				});
			}
			opts: List<AST.Options>;
			name: AST.Captured<AST.Name>;

			constructor(opts: List<AST.Options>, name: AST.Captured<AST.Name>) {
				super();
				this.opts = opts;
				this.name = name;
			}
			override toString(): string {
				return "node also" + this.opts.mkString("") + " (" + this.name + ")";
			}
		}

		// <options>
		export class Options extends AST.Parsed {
			opts: AST.Options;

			constructor(opts: AST.Options) {
				super();
				this.opts = opts;
			}
			override toString(): string {
				return this.opts.toString();
			}
		}

		// w'circle' <circle-rest>, w'ellipse' <circle-rest>
		export class Circle extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			op: string;
			r: AST.Path.CircleSize | AST.Path.ByKeys;

			constructor(op: string, r: AST.Path.CircleSize | AST.Path.ByKeys) {
				super();
				this.op = op;
				this.r = r;
			}
			override toString(): string {
				return this.op + " " + this.r;
			}
		}

		// w'child' <children>
		export class Child extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.ch = c.ch.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			ch: List<AST.Child>;

			constructor(ch: List<AST.Child>) {
				super();
				this.ch = ch;
			}
			override toString(): string {
				return this.ch.mkString("child ", " child ", "");
			}
		}

		// w'cos' <to-point-rest>
		export class Cos extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.Path.ToPoint;

			constructor(r: AST.Path.ToPoint) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "cos " + this.r;
			}
		}

		// w'sin' <to-point-rest>
		export class Sin extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.Path.ToPoint;

			constructor(r: AST.Path.ToPoint) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "sin " + this.r;
			}
		}

		// w'svg' <options>? <svg-data>
		export class Svg extends AST.Parsed {
			opts: Option<AST.Options>;
			data: string;

			constructor(opts: Option<AST.Options>, data: string) {
				super();
				this.opts = opts;
				this.data = data;
			}
			override toString(): string {
				return "svg" + opt(this.opts) + " {" + this.data + "}";
			}
		}

		// w'\pgfextra' <extra-body>
		export class Extra extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.body = c.body.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			body: List<AST.StmtType>;

			constructor(body: List<AST.StmtType>) {
				super();
				this.body = body;
			}
			override toString(): string {
				return "\\pgfextra{" + this.body.mkString(" ") + "}";
			}
		}

		// '{' <path-elems> '}'
		export class Scope extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.elems = c.elems.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			elems: List<AST.PathElemType>;

			constructor(elems: List<AST.PathElemType>) {
				super();
				this.elems = elems;
			}
			override toString(): string {
				return "{" + this.elems.mkString(" ") + "}";
			}
		}

		// w'arc' <arc-rest>
		export class Arc extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.Path.ArcSize | AST.Path.ByKeys;

			constructor(r: AST.Path.ArcSize | AST.Path.ByKeys) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "arc " + this.r;
			}
		}

		// w'edge' <to-rest>
		export class Edge extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.ToSpec;

			constructor(r: AST.ToSpec) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "edge " + this.r;
			}
		}

		// w'edge' w'from' w'parent' <options>? (the objects after it are elements of the path: PathElements)
		export class EdgeFromParent extends AST.Parsed {
			opts: Option<AST.Options>;

			constructor(opts: Option<AST.Options>) {
				super();
				this.opts = opts;
			}
			override toString(): string {
				return "edge from parent" + opt(this.opts);
			}
		}

		// w'grid' <options>? <to-point-rest>
		export class Grid extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			opts: Option<AST.Options>;
			r: AST.Path.ToPoint;

			constructor(opts: Option<AST.Options>, r: AST.Path.ToPoint) {
				super();
				this.opts = opts;
				this.r = r;
			}
			override toString(): string {
				return "grid" + opt(this.opts) + " " + this.r;
			}
		}

		// w'pic' <pic-rest>
		export class Pic extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.p = c.p.withKey(P);
				});
			}
			p: AST.PicSpec;

			constructor(p: AST.PicSpec) {
				super();
				this.p = p;
			}
			override toString(): string {
				return "pic " + this.p;
			}
		}

		// w'graph' <graph-rest>
		export class Graph extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.g = c.g.withKey(P);
				});
			}
			g: AST.Graph;

			constructor(g: AST.Graph) {
				super();
				this.g = g;
			}
			override toString(): string {
				return "graph " + this.g;
			}
		}

		// w'plot' <plot-rest>, and '-' '-' w'plot' <plot-rest> (start: "", or "--" before plot)
		export class Plot extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.data = c.data.withKey(P);
				});
			}
			start: string;
			opts: Option<AST.Options>;
			data: AST.PlotDataType;

			constructor(start: string, opts: Option<AST.Options>, data: AST.PlotDataType) {
				super();
				this.start = start;
				this.opts = opts;
				this.data = data;
			}
			override toString(): string {
				return this.start + "plot" + opt(this.opts) + " " + this.data;
			}
		}

		// w'parabola' <options>? ( w'bend' <coord-expr> )? <to-point-rest> (the reading may stop at an open call in the bend)
		export class Parabola extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.bend = c.bend.map(function (x) {
						return x.withKey(P);
					});
					c.end = followingWithKey(c.end, P);
				});
			}
			opts: Option<AST.Options>;
			bend: Option<AST.CoordExprType>;
			end: AST.Following<AST.Path.ToPoint>;

			constructor(opts: Option<AST.Options>, bend: Option<AST.CoordExprType>, end: AST.Following<AST.Path.ToPoint>) {
				super();
				this.opts = opts;
				this.bend = bend;
				this.end = end;
			}
			override toString(): string {
				return (
					"parabola" +
					opt(this.opts) +
					opt(this.bend, function (b) {
						return " bend " + b;
					}) +
					" " +
					this.end
				);
			}
		}

		// w'to' <to-rest>
		export class To extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.r = c.r.withKey(P);
				});
			}
			r: AST.ToSpec;

			constructor(r: AST.ToSpec) {
				super();
				this.r = r;
			}
			override toString(): string {
				return "to " + this.r;
			}
		}

		// ( w'\foreach' | w'foreach' ) <path-foreach>
		export class Foreach extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.f = c.f.withKey(P);
				});
			}
			f: AST.PathForeach;

			constructor(f: AST.PathForeach) {
				super();
				this.f = f;
			}
			override toString(): string {
				return "foreach " + this.f;
			}
		}

		// w'decorate' <options>? '{' <path-elems> '}'
		export class Decorate extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.elems = c.elems.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			opts: Option<AST.Options>;
			elems: List<AST.PathElemType>;

			constructor(opts: Option<AST.Options>, elems: List<AST.PathElemType>) {
				super();
				this.opts = opts;
				this.elems = elems;
			}
			override toString(): string {
				return "decorate" + opt(this.opts) + " {" + this.elems.mkString(" ") + "}";
			}
		}

		// w'let' <let-rest>
		export class Let extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.l = c.l.withKey(P);
				});
			}
			l: AST.LetSpec;

			constructor(l: AST.LetSpec) {
				super();
				this.l = l;
			}
			override toString(): string {
				return "let " + this.l;
			}
		}

		// w'\tikztonodes'
		export class ToNodes extends AST.Parsed {
			override toString(): string {
				return "\\tikztonodes";
			}
		}

		// <line-rest> (target: a coordinate), <to-point-rest> (target: a coordinate or cycle, AST.OperationTarget)
		export class ToPoint<
			out T extends {withKey(P: string): T} = AST.OperationTarget<AST.CoordExprType>
		> extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.labels = c.labels.map(function (x) {
						return x.withKey(P);
					});
					c.target = c.target.withKey(P);
				});
			}
			labels: List<AST.PathLabelType>;
			target: T;

			constructor(labels: List<AST.PathLabelType>, target: T) {
				super();
				this.labels = labels;
				this.target = target;
			}
			override toString(): string {
				return this.labels.mkString("", " ", " ") + this.target;
			}
		}

		// <curve-rest>: the first control c1, and what follows it (the reading may stop at an open call in c1)
		export class CurveRest extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.c1 = c.c1.withKey(P);
					c.more = followingWithKey(c.more, P);
				});
			}
			c1: AST.ControlType;
			more: AST.Following<AST.Path.CurveControls>;

			constructor(c1: AST.ControlType, more: AST.Following<AST.Path.CurveControls>) {
				super();
				this.c1 = c1;
				this.more = more;
			}
			override toString(): string {
				return "controls " + this.c1 + " " + this.more;
			}
		}

		// <curve-controls>: the second control, and what follows it (the reading may stop at an open call in c2)
		export class CurveControls extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.c2 = c.c2.map(function (x) {
						return x.withKey(P);
					});
					c.end = followingWithKey(c.end, P);
				});
			}
			c2: Option<AST.ControlType>;
			end: AST.Following<AST.Path.ToPoint>;

			constructor(c2: Option<AST.ControlType>, end: AST.Following<AST.Path.ToPoint>) {
				super();
				this.c2 = c2;
				this.end = end;
			}
			override toString(): string {
				return (
					opt(this.c2, function (c) {
						return "and " + c + " ";
					}) + this.end
				);
			}
		}

		// <circle-rest> ::= '(' <radius-spec> ')'
		export class CircleSize extends AST.Parsed {
			readonly kind = "parentheses";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.radius = c.radius.withKey(P);
				});
			}
			radius: AST.Captured<AST.AndPair>;

			constructor(radius: AST.Captured<AST.AndPair>) {
				super();
				this.radius = radius;
			}
			override toString(): string {
				return "(" + this.radius + ")";
			}
		}

		// <arc-rest> ::= '(' <arc-spec> ')'
		export class ArcSize extends AST.Parsed {
			readonly kind = "parentheses";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.spec = c.spec.withKey(P);
				});
			}
			spec: AST.Captured<AST.ArcSpec>;

			constructor(spec: AST.Captured<AST.ArcSpec>) {
				super();
				this.spec = spec;
			}
			override toString(): string {
				return "(" + this.spec + ")";
			}
		}

		// <circle-rest>, <arc-rest> ::= <options>?
		export class ByKeys extends AST.Parsed {
			readonly kind = "keys";
			opts: Option<AST.Options>;

			constructor(opts: Option<AST.Options>) {
				super();
				this.opts = opts;
			}
			override toString(): string {
				return opt(this.opts);
			}
		}
	}

	// <arc-spec>
	export class ArcSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.start = c.start.withKey(P);
				c.end = c.end.withKey(P);
				c.r = c.r.withKey(P);
			});
		}
		start: AST.Expr;
		end: AST.Expr;
		r: AST.AndPair;

		constructor(start: AST.Expr, end: AST.Expr, r: AST.AndPair) {
			super();
			this.start = start;
			this.end = end;
			this.r = r;
		}
		override toString(): string {
			return this.start + ":" + this.end + ":" + this.r;
		}
	}

	// ---- nodes, to, trees, let and foreach

	// <node-rest>, <coordinate-rest>: the items, and the text after them (where the reading of the items stopped at an
	// open call at at, the rest of the node: the items and the text of a node, <node-rest>; nothing after a coordinate,
	// <coordinate-end>)
	export class NodeSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		items: List<AST.NodeItemType>;
		end: AST.Following<AST.Tokens, AST.NodeSpec>;

		constructor(items: List<AST.NodeItemType>, end: AST.Following<AST.Tokens, AST.NodeSpec>) {
			super();
			this.items = items;
			this.end = end;
		}
		override toString(): string {
			return this.items.mkString("", " ", " ") + "{" + this.end + "}";
		}
	}

	export namespace NodeItem {
		// <node-item> ::= w'at' <coord-expr>: the point and the range of the input that it is read from, the value of the
		// key at that the item uses (PlacementItem)
		export class At extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.at = c.at.withKey(P);
				});
			}
			at: AST.CoordExprType;
			readonly span: AST.SourceSpan;

			constructor(at: AST.CoordExprType, span: AST.SourceSpan) {
				super();
				this.at = at;
				this.span = span;
			}
			override toString(): string {
				return "at " + this.at;
			}
		}

		// <node-item> ::= '(' <node-name> ')'
		export class Name extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.name = c.name.withKey(P);
				});
			}
			name: AST.Captured<AST.Name>;

			constructor(name: AST.Captured<AST.Name>) {
				super();
				this.name = name;
			}
			override toString(): string {
				return "(" + this.name + ")";
			}
		}
	}

	// <pic-rest>: the items, and the body after them (where the reading of the items stopped at an open call at at, the
	// rest of the pic, <pic-rest>)
	export class PicSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		items: List<AST.NodeItemType>;
		end: AST.Following<AST.KeyList, AST.PicSpec>;

		constructor(items: List<AST.NodeItemType>, end: AST.Following<AST.KeyList, AST.PicSpec>) {
			super();
			this.items = items;
			this.end = end;
		}
		override toString(): string {
			return this.items.mkString("", " ", " ") + "{" + this.end + "}";
		}
	}

	// <to-rest>
	export class ToSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.labels = c.labels.map(function (x) {
					return x.withKey(P);
				});
				c.target = c.target.withKey(P);
			});
		}
		opts: List<AST.Options>;
		labels: List<AST.PathLabelType>;
		// the target written, or cycle
		target: AST.OperationTarget<AST.ToTargetSpec>;

		constructor(
			opts: List<AST.Options>,
			labels: List<AST.PathLabelType>,
			target: AST.OperationTarget<AST.ToTargetSpec>
		) {
			super();
			this.opts = opts;
			this.labels = labels;
			this.target = target;
		}
		override toString(): string {
			return this.opts.mkString("", "", " ") + this.labels.mkString("", " ", " ") + this.target;
		}
	}

	// <to-target>: the target of a to or an edge as written
	export class ToTargetSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.target = c.target.map(function (t) {
					return t.withKey(P);
				});
			});
		}
		// the coordinate of the target; none for the empty target (), whose text is empty
		target: Option<AST.CoordExprType>;
		// the TeX code inside the parentheses of a target written as (…) without $ or options (TikZ keeps it as
		// the text of \tikztotarget)
		text: Option<UserText>;

		constructor(target: Option<AST.CoordExprType>, text: Option<UserText>) {
			super();
			this.target = target;
			this.text = text;
		}
		override toString(): string {
			return this.target.map(String).getOrElse("()");
		}
	}

	/** The target (current subpath start) written as a coordinate, which the target cycle goes to (WithOperationTarget). */
	export function subpathStart(): AST.CoordExpr {
		return new AST.CoordExpr(
			"",
			new AST.Coord(
				Option.empty,
				new AST.NodeCoord(new AST.Name(List.fromArray([NameText.constant("current subpath start")])), Option.empty)
			)
		);
	}

	/** The target (current subpath start) of a to or an edge written, with its text (\tikztotarget). */
	export function subpathStartTo(): AST.ToTargetSpec {
		return new AST.ToTargetSpec(
			new Option.Some(subpathStart()),
			new Option.Some(UserText.constant("current subpath start"))
		);
	}

	// <child>
	export class Child extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.list = c.list.map(function (l) {
					return l.withKey(P);
				});
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		opts: Option<AST.Options>;
		head: Option<List<AST.ForeachHeadItemType>>;
		list: Option<AST.ForeachListType>;
		body: Option<AST.ChildBody>;

		constructor(
			opts: Option<AST.Options>,
			head: Option<List<AST.ForeachHeadItemType>>,
			list: Option<AST.ForeachListType>,
			body: Option<AST.ChildBody>
		) {
			super();
			this.opts = opts;
			this.head = head;
			this.list = list;
			this.body = body;
		}
		override toString(): string {
			return (
				opt(this.opts) +
				opt(this.head, function (h) {
					return " foreach " + h.mkString(" ");
				}) +
				opt(this.list, function (l) {
					return " in " + l;
				}) +
				opt(this.body, function (b) {
					return " " + b;
				})
			);
		}
	}

	// <child-body>
	export class ChildBody extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.head = c.head.map(function (x) {
					return x.withKey(P);
				});
				c.rest = c.rest.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		head: Option<AST.Path.Node>;
		rest: List<AST.PathElemType>;

		constructor(head: Option<AST.Path.Node>, rest: List<AST.PathElemType>) {
			super();
			this.head = head;
			this.rest = rest;
		}
		override toString(): string {
			return "{" + opt(this.head) + " " + this.rest.mkString(" ") + "}";
		}
	}

	// <let-rest>, <let-more>: the definitions, and the in after them (where the reading of a definition stopped at an
	// open call, the rest of the definitions, <let-more>)
	export class LetSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.defs = c.defs.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		defs: List<AST.LetPoint | AST.LetNumber>;
		end: AST.Following<Option<never>, AST.LetSpec>;

		constructor(defs: List<AST.LetPoint | AST.LetNumber>, end: AST.Following<Option<never>, AST.LetSpec>) {
			super();
			this.defs = defs;
			this.end = end;
		}
		override toString(): string {
			return this.defs.mkString(", ") + " in";
		}
	}

	// <let-def> ::= w'\p' <let-reg> '=' <coord-expr>
	export class LetPoint extends AST.Parsed {
		readonly kind = "point";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.c = c.c.withKey(P);
			});
		}
		reg: string;
		c: AST.CoordExprType;

		constructor(reg: string, c: AST.CoordExprType) {
			super();
			this.reg = reg;
			this.c = c;
		}
		override toString(): string {
			return "\\p" + this.reg + " = " + this.c;
		}
	}

	// <let-def> ::= w'\n' <let-reg> '=' <let-number>
	export class LetNumber extends AST.Parsed {
		readonly kind = "number";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.v = c.v.withKey(P);
			});
		}
		reg: string;
		v: AST.Captured<AST.Expr>;

		constructor(reg: string, v: AST.Captured<AST.Expr>) {
			super();
			this.reg = reg;
			this.v = v;
		}
		override toString(): string {
			return "\\n" + this.reg + " = {" + this.v + "}";
		}
	}

	// <fe-dots>(C, I) ::= … | t:I ⇒ AST.ForeachValue(t)
	export class ForeachValue extends AST.Parsed {
		readonly kind = "value";
		text: UserText;

		constructor(text: UserText) {
			super();
			this.text = text;
		}
		override toString(): string {
			return this.text;
		}
	}

	// <fe-dots>(C, I) ::= pre:C ~'...' post:I ⇒ AST.ForeachDots(pre + "..." + post, pre, post) | …
	export class ForeachDots extends AST.Parsed {
		readonly kind = "dots";
		text: UserText;
		pre: UserText;
		post: UserText;

		constructor(text: UserText, pre: UserText, post: UserText) {
			super();
			this.text = text;
			this.pre = pre;
			this.post = post;
		}
		override toString(): string {
			return this.text;
		}
	}

	// <fe-list-items> ::= items:<fe-items> ⇒ AST.ForeachItems(items)
	export class ForeachItems extends AST.Parsed {
		items: List<AST.ForeachItemType>;
		// where the list is in the input: expand list expands the list as it is written (WrittenText; ExpandedList)
		span: AST.SourceSpan;

		constructor(items: List<AST.ForeachItemType>, span: AST.SourceSpan) {
			super();
			this.items = items;
			this.span = span;
		}
		/** WrittenText(l): the text of the list as it is written in the input. */
		writtenText(): UserText {
			return writtenTextOf(this);
		}
		override toString(): string {
			return "{" + this.items.mkString(",") + "}";
		}
	}

	// <foreach-stmt>
	export class Foreach extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.list = c.list.withKey(P);
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		// the variables (their names, AST.Text) and the options (keys of /pgf/foreach/) in their order (<fe-head>)
		head: List<AST.ForeachHeadItemType>;
		list: AST.ForeachListType;
		body: List<AST.StmtType>;

		constructor(head: List<AST.ForeachHeadItemType>, list: AST.ForeachListType, body: List<AST.StmtType>) {
			super();
			this.head = head;
			this.list = list;
			this.body = body;
		}
		override toString(): string {
			return "\\foreach " + this.head.mkString(" ") + " in " + this.list + " {" + this.body.mkString(" ") + "}";
		}
	}

	// <loop-assignment-item>(R) and the forms v as m using e of <assignment-value>(R): the macro target set to the value
	// of rhs, or without it to the value of the variable source (\x; is \x=\x, \x as \y is \y=\x: pgffor.code.tex
	// 655-658, 682-690)
	export class LoopAssignment<out R extends AST.Value = AST.Value> extends AST.Parsed {
		readonly kind = "loop assignment";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.rhs = c.rhs.map(function (x) {
					return AST.keyed(x, P);
				});
			});
		}
		target: AST.Text<string>;
		rhs: Option<R>;
		source: AST.Text<string>;

		constructor(target: AST.Text<string>, rhs: Option<R>, source: AST.Text<string>) {
			super();
			this.target = target;
			this.rhs = rhs;
			this.source = source;
		}
		override toString(): string {
			return this.target.text + "=" + this.rhs.map(String).getOrElse(this.source.text);
		}
	}

	// <loop-assignment>(R) and <assignment-value>(R): the assignments of a key of \foreach in their order, an empty one
	// None (section 36, LoopItems passes it over: pgffor.code.tex 645-662)
	export class LoopAssignments<out R extends AST.Value = AST.Value> extends AST.Parsed {
		readonly kind = "loop assignments";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map(function (o) {
					return o.map(function (a) {
						return AST.keyed(a, P);
					});
				});
			});
		}
		items: List<Option<AST.LoopAssignment<R>>>;

		constructor(items: List<Option<AST.LoopAssignment<R>>>) {
			super();
			this.items = items;
		}
		override toString(): string {
			return this.items
				.map(function (o) {
					return opt(o);
				})
				.mkString(";");
		}
	}

	// <remember-value>: the assignments whose values at the end of an iteration go to the next one, and the value of
	// the macro in the first iteration (the forms v as m (initially i), whose i is 0 without it: pgffor.code.tex 737;
	// None for the form \m=v;, whose macro shows the value it has outside the loop: 693-736)
	export class Remember extends AST.Parsed {
		readonly kind = "remember";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.assignments = AST.keyed(c.assignments, P);
			});
		}
		assignments: AST.LoopAssignments<AST.Text<UserText>>;
		first: Option<UserText>;

		constructor(assignments: AST.LoopAssignments<AST.Text<UserText>>, first: Option<UserText>) {
			super();
			this.assignments = assignments;
			this.first = first;
		}
		override toString(): string {
			return (
				this.assignments.toString() +
				opt(this.first, function (t) {
					return " (initially " + t + ")";
				})
			);
		}
	}

	// <count-value>: the macro m of the number of the iteration, and the expression of the number of the first (from)
	export class LoopCount extends AST.Parsed {
		readonly kind = "count";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.start = c.start.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		m: string;
		start: Option<AST.Captured<AST.Expr>>;

		constructor(m: string, start: Option<AST.Captured<AST.Expr>>) {
			super();
			this.m = m;
			this.start = start;
		}
		override toString(): string {
			return (
				this.m +
				opt(this.start, function (s) {
					return " from " + s;
				})
			);
		}
	}

	// <function-def>, and function of <math-plain-stmt>: the definition of a function, its name, the names of its
	// arguments (<function-params>: none for a function without arguments) and its body
	export class FunctionDef extends AST.Parsed {
		readonly kind = "function";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.withKey(P);
			});
		}
		name: string;
		params: List<string>;
		body: AST.Captured<AST.Expr>;

		constructor(name: string, params: List<string>, body: AST.Captured<AST.Expr>) {
			super();
			this.name = name;
			this.params = params;
			this.body = body;
		}
		override toString(): string {
			return this.name + (this.params.isEmpty ? "" : "(" + this.params.mkString(",") + ")") + "=" + this.body + ";";
		}
	}

	// ---- the library math (\tikzmath)

	// <tikzmath>: \tikzmath with its body, kept as written: the statements of the library math, which run where the
	// command runs (RunMath); \tikzmath\m keeps the macro as its body
	export class TikzMath extends AST.Parsed {
		readonly bodyRange: SourceSpan;

		constructor(body: SourceSpan) {
			super();
			this.bodyRange = body;
		}
		get body(): UserText {
			return writtenTextOf({span: this.bodyRange});
		}
		override toString(): string {
			return "\\tikzmath{" + this.body + "}";
		}
	}

	// <math-var>: a variable of \tikzmath, its name and the index written after it (None without one), which MathIndex
	// reads where it is used
	export class MathVar extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.index = c.index.map((i) => i.withKey(P));
			});
		}
		readonly name: string;
		index: Option<AST.Captured<AST.Text>>;

		constructor(name: string, index: Option<AST.Captured<AST.Text>>) {
			super();
			this.name = name;
			this.index = index;
		}
		override toString(): string {
			return (
				this.name +
				opt(this.index, function (i) {
					return "{" + i + "}";
				})
			);
		}
	}

	// <math-plain-stmt>, an assignment: the range of the right side, which MathAssign reads by the type of the variable
	// when the statement runs
	export class MathAssign extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.v = c.v.withKey(P);
			});
		}
		v: AST.MathVar;
		readonly rightRange: SourceSpan;

		constructor(v: AST.MathVar, right: SourceSpan) {
			super();
			this.v = v;
			this.rightRange = right;
		}
		get right(): UserText {
			return writtenTextOf({span: this.rightRange});
		}
		override toString(): string {
			return this.v + " = " + this.right + ";";
		}
	}

	// <math-plain-stmt>, let: the range of the text, which is expanded when the statement runs
	export class MathLet extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.v = c.v.withKey(P);
			});
		}
		v: AST.MathVar;
		readonly rightRange: SourceSpan;

		constructor(v: AST.MathVar, right: SourceSpan) {
			super();
			this.v = v;
			this.rightRange = right;
		}
		get right(): UserText {
			return writtenTextOf({span: this.rightRange});
		}
		override toString(): string {
			return "let " + this.v + " = " + this.right + ";";
		}
	}

	/**
	 * The type that a declaration of \tikzmath gives its variables (the column type of the table of the words of
	 * section 23: int is integer, point is coordinate).
	 */
	export type MathDeclared = "integer" | "real" | "coordinate";

	// <math-plain-stmt>, a declaration of the type of variables: integer \a, \b;
	export class MathDeclare extends AST.Parsed {
		readonly type: AST.MathDeclared;
		readonly names: List<string>;

		constructor(type: AST.MathDeclared, names: List<string>) {
			super();
			this.type = type;
			this.names = names;
		}
		override toString(): string {
			return this.type + " " + this.names.mkString(", ") + ";";
		}
	}

	// <math-plain-stmt>, for: the variable, the list as <fe-list> reads it, and the body kept as written
	export class MathFor extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.v = c.v.withKey(P);
				c.list = c.list.withKey(P);
			});
		}
		v: AST.MathVar;
		list: AST.ForeachListType;
		readonly bodyRange: SourceSpan;

		constructor(v: AST.MathVar, list: AST.ForeachListType, body: SourceSpan) {
			super();
			this.v = v;
			this.list = list;
			this.bodyRange = body;
		}
		get body(): UserText {
			return writtenTextOf({span: this.bodyRange});
		}
		override toString(): string {
			return "for " + this.v + " in " + this.list + " {" + this.body + "};";
		}
	}

	// <math-plain-stmt>, if: the condition, and the branches kept as written
	export class MathIf extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.condition = c.condition.withKey(P);
			});
		}
		condition: AST.Captured<AST.Expr>;
		readonly thenRange: SourceSpan;
		readonly otherwiseRange: Option<SourceSpan>;

		constructor(condition: AST.Captured<AST.Expr>, then: SourceSpan, otherwise: Option<SourceSpan>) {
			super();
			this.condition = condition;
			this.thenRange = then;
			this.otherwiseRange = otherwise;
		}
		get then(): UserText {
			return writtenTextOf({span: this.thenRange});
		}
		get otherwise(): Option<UserText> {
			return this.otherwiseRange.map((span) => writtenTextOf({span}));
		}
		override toString(): string {
			return (
				"if " +
				this.condition +
				" then {" +
				this.then +
				"}" +
				opt(this.otherwise, function (s) {
					return " else {" + s + "}";
				}) +
				";"
			);
		}
	}

	// <math-plain-stmt>, a block of code between braces and a ;: the code kept as written, statements of the picture
	export class MathCode extends AST.Parsed {
		readonly codeRange: SourceSpan;

		constructor(code: SourceSpan) {
			super();
			this.codeRange = code;
		}
		get code(): UserText {
			return writtenTextOf({span: this.codeRange});
		}
		override toString(): string {
			return "{" + this.code + "};";
		}
	}

	// <math-plain-stmt>, function: the name of a function of \tikzmath, the names of its arguments (none for a function
	// without arguments) and its body kept as written, the statements of \tikzmath that run when it is called
	export class MathFunctionDeclaration extends AST.Parsed {
		readonly name: string;
		readonly params: List<string>;
		readonly bodyRange: SourceSpan;

		constructor(name: string, params: List<string>, body: SourceSpan) {
			super();
			this.name = name;
			this.params = params;
			this.bodyRange = body;
		}
		get body(): UserText {
			return writtenTextOf({span: this.bodyRange});
		}
		override toString(): string {
			return (
				"function " +
				this.name +
				(this.params.isEmpty ? "" : "(" + this.params.mkString(",") + ")") +
				" {" +
				this.body +
				"};"
			);
		}
	}

	// <math-plain-stmt>, return: the expression, whose value ends the function that runs it
	export class MathReturn extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.value = c.value.withKey(P);
			});
		}
		value: AST.Captured<AST.Expr>;

		constructor(value: AST.Captured<AST.Expr>) {
			super();
			this.value = value;
		}
		override toString(): string {
			return "return " + this.value + ";";
		}
	}

	// <math-call>, a call of a function whose value is not used: the name of the function, read without a macro, and its
	// arguments, a written value when they have a macro (read where the statement runs, after the name is looked up)
	export class MathCall extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.args = c.args.withKey(P);
			});
		}
		readonly f: string;
		args: AST.Captured<AST.Items<AST.Expr>>;

		constructor(f: string, args: AST.Captured<AST.Items<AST.Expr>>) {
			super();
			this.f = f;
			this.args = args;
		}
		override toString(): string {
			return this.f + "(" + this.args + ");";
		}
	}

	// <math-plain-stmt>, print: the text as written, read where the statement runs
	export class MathPrint extends AST.Parsed {
		readonly text: AST.Tokens;

		constructor(text: AST.Tokens) {
			super();
			this.text = text;
		}
		override toString(): string {
			return "print {" + this.text + "};";
		}
	}

	// <plain-stmt> \breakforeach: the innermost \foreach ends after the body of this iteration
	export class BreakForeach extends AST.Parsed {
		constructor() {
			super();
		}
		override toString(): string {
			return "\\breakforeach";
		}
	}

	// <path-foreach>
	export class PathForeach extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.list = c.list.withKey(P);
				c.inner = c.inner.map(function (x) {
					return x.withKey(P);
				});
				c.body = c.body.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		head: List<AST.ForeachHeadItemType>;
		list: AST.ForeachListType;
		inner: Option<AST.PathForeach>;
		body: List<AST.PathElemType>;

		constructor(
			head: List<AST.ForeachHeadItemType>,
			list: AST.ForeachListType,
			inner: Option<AST.PathForeach>,
			body: List<AST.PathElemType>
		) {
			super();
			this.head = head;
			this.list = list;
			this.inner = inner;
			this.body = body;
		}
		override toString(): string {
			return (
				this.head.mkString(" ") +
				" in " +
				this.list +
				opt(this.inner, function (i) {
					return " \\foreach " + i;
				}) +
				" {" +
				this.body.mkString(" ") +
				"}"
			);
		}
	}

	// ---- matrices, graphs and calendars

	// <spacing-list>: the lengths of a spacing and the words between origins and between borders, in order (an empty
	// item is None, as in a key list)
	export class Spacing extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map((o) =>
					o.map(function (x): AST.SpacingItemType {
						switch (x) {
							case "between origins":
							case "between borders":
								return x;
							default:
								return x.withKey(P);
						}
					})
				);
			});
		}
		items: List<Option<AST.SpacingItemType>>;

		constructor(items: List<Option<AST.SpacingItemType>>) {
			super();
			this.items = items;
		}
		override toString(): string {
			return this.items
				.map(function (o) {
					return o.isSome() ? String(o.get) : "";
				})
				.mkString(", ");
		}
	}

	// <matrix-row>
	export class MatrixRow extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.cells = c.cells.map(function (x) {
					return x.withKey(P);
				});
				c.rowsep = c.rowsep.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		cells: List<AST.MatrixCell>;
		rowsep: Option<AST.Captured<AST.Spacing>>;

		constructor(cells: List<AST.MatrixCell>, rowsep: Option<AST.Captured<AST.Spacing>>) {
			super();
			this.cells = cells;
			this.rowsep = rowsep;
		}
		override toString(): string {
			return (
				this.cells.mkString(" & ") +
				" \\\\" +
				opt(this.rowsep, function (r) {
					return "[" + r + "]";
				})
			);
		}
	}

	// <cell-of-nodes>: the node of a cell of a matrix of nodes, the items of its head |…| and its text, with its place in
	// the input (MakeCell)
	export class CellNode extends AST.Parsed {
		readonly kind = "node";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		items: List<AST.NodeItemType>;
		text: AST.Tokens;

		constructor(items: List<AST.NodeItemType>, text: AST.Tokens) {
			super();
			this.items = items;
			this.text = text;
		}
		override toString(): string {
			return (this.items.isEmpty ? "" : "|" + this.items.mkString(" ") + "| ") + this.text;
		}
	}

	// <cell-of-nodes>: the statements of a cell of a matrix of nodes that starts with a command of a path (MakeCell)
	export class CellStmts extends AST.Parsed {
		readonly kind = "stmts";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.stmts = c.stmts.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		stmts: List<AST.StmtType>;

		constructor(stmts: List<AST.StmtType>) {
			super();
			this.stmts = stmts;
		}
		override toString(): string {
			return this.stmts.mkString(" ");
		}
	}

	// the cells of <cell-of-nodes>, told by kind
	export type CellType = AST.CellNode | AST.CellStmts;

	// a cell of <matrix-row>: its code, with its place in the input, read as statements with the codes of the cells
	// (MatrixBox)
	export class MatrixCell extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.colsep = c.colsep.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		colsep: Option<AST.Captured<AST.Spacing>>;
		code: AST.Tokens;

		constructor(colsep: Option<AST.Captured<AST.Spacing>>, code: AST.Tokens) {
			super();
			this.colsep = colsep;
			this.code = code;
		}
		override toString(): string {
			return (
				opt(this.colsep, function (c) {
					return "[" + c + "] ";
				}) + this.code
			);
		}
	}

	// <graph-rest>
	export class Graph extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.withKey(P);
			});
		}
		opts: Option<AST.Options>;
		body: AST.Graph.Group;

		constructor(opts: Option<AST.Options>, body: AST.Graph.Group) {
			super();
			this.opts = opts;
			this.body = body;
		}
		override toString(): string {
			return (
				opt(this.opts, function (o) {
					return "[" + o + "]";
				}) +
				"{" +
				this.body +
				"}"
			);
		}
	}

	export namespace Graph {
		// <graph-group>
		export class Group extends AST.Parsed {
			readonly kind = "graph group";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.chains = c.chains.map(function (o) {
						return o.map(function (x) {
							return x.withKey(P);
						});
					});
				});
			}
			opts: Option<AST.Options>;
			chains: List<Option<AST.Graph.Chain | AST.Graph.Foreach>>;

			constructor(opts: Option<AST.Options>, chains: List<Option<AST.Graph.Chain | AST.Graph.Foreach>>) {
				super();
				this.opts = opts;
				this.chains = chains;
			}
			override toString(): string {
				return (
					opt(this.opts, function (o) {
						return "[" + o + "] ";
					}) +
					this.chains
						.map(function (c) {
							return opt(c);
						})
						.mkString(", ")
				);
			}
			/** The string as an element of a chain: in braces. */
			elementString(): string {
				return "{" + this + "}";
			}
		}

		// <graph-foreach>: a \foreach where a chain of a group may start, each iteration of which reads body as a group
		export class Foreach extends AST.Parsed {
			readonly kind = "graph foreach";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.list = c.list.withKey(P);
					c.body = c.body.withKey(P);
				});
			}
			head: List<AST.ForeachHeadItemType>;
			list: AST.ForeachListType;
			body: AST.Graph.Group;

			constructor(head: List<AST.ForeachHeadItemType>, list: AST.ForeachListType, body: AST.Graph.Group) {
				super();
				this.head = head;
				this.list = list;
				this.body = body;
			}
			override toString(): string {
				return "\\foreach " + this.head.mkString(" ") + " in " + this.list + " " + this.body.elementString();
			}
		}

		// <graph-chain>
		export class Chain extends AST.Parsed {
			readonly kind = "graph chain";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.first = c.first.withKey(P);
					c.rest = c.rest.map(function (r) {
						return {op: r.op, e: r.e.withKey(P)};
					});
				});
			}
			first: AST.GraphElementType;
			rest: List<{op: AST.Graph.EdgeOp; e: AST.GraphElementType}>;

			constructor(first: AST.GraphElementType, rest: List<{op: AST.Graph.EdgeOp; e: AST.GraphElementType}>) {
				super();
				this.first = first;
				this.rest = rest;
			}
			override toString(): string {
				var s = this.first.elementString();
				this.rest.foreach(function (oe) {
					s += " " + oe.op + " " + oe.e.elementString();
				});
				return s;
			}
		}

		// <graph-edge-op>
		export class EdgeOp extends AST.Parsed {
			kind: AST.GraphEdgeKind;
			opts: Option<AST.Options>;

			constructor(kind: AST.GraphEdgeKind, opts: Option<AST.Options>) {
				super();
				this.kind = kind;
				this.opts = opts;
			}
			override toString(): string {
				return this.kind + opt(this.opts);
			}
		}

		/** <quoted-char>: a special character in quotes, which stands for its name in the name of the node (CharName). */
		export class QuotedChar {
			readonly kind = "char";
			constructor(readonly char: QuotedCharacter) {}
		}

		/** <quoted-unit>: characters in quotes that are themselves in the name of the node. */
		export class QuotedText {
			readonly kind = "text";
			readonly text: UserText;
			constructor(text: SourceSpan) {
				this.text = writtenTextOf({span: text});
			}
		}

		/** <quoted-unit>: a run of white space in quotes, one space. */
		export class QuotedSpace {
			readonly kind = "space";
		}

		/** <quoted-unit>: a control word in quotes with the spaces after it: the \ and its name, and one space. */
		export class QuotedWord {
			readonly kind = "word";
			constructor(readonly name: AST.Graph.QuotedText) {}
		}

		/** <quoted-unit>: a control symbol in quotes: the \ and its character. */
		export class QuotedSymbol {
			readonly kind = "symbol";
			constructor(readonly symbol: AST.Graph.QuotedChar | AST.Graph.QuotedText) {}
		}

		/** A unit of a text in quotes, of which the name of the node is made (Q of section 34). */
		export type QuotedUnit = QuotedText | QuotedSpace | QuotedChar | QuotedWord | QuotedSymbol;

		/** <graph-quoted-part>: a part of the text of a quoted node, its units and the range of it as written. */
		export class QuotedPart {
			constructor(
				readonly units: List<QuotedUnit>,
				readonly span: SourceSpan
			) {}
		}

		// <graph-node>
		export class Node extends AST.Parsed {
			readonly kind = "graph node";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.ref = c.ref.map(function (x) {
						return x.withKey(P);
					});
					c.name = c.name.map(function (x) {
						return x.withKey(P);
					});
				});
			}
			ref: Option<AST.Captured<AST.Name>>;
			q: Option<List<AST.Graph.QuotedPart>>;
			name: Option<AST.Captured<AST.Name>>;
			textRange: Option<SourceSpan>;
			opts: Option<AST.Options>;

			constructor(
				ref: Option<AST.Captured<AST.Name>>,
				q: Option<List<AST.Graph.QuotedPart>>,
				name: Option<AST.Captured<AST.Name>>,
				text: Option<SourceSpan>,
				opts: Option<AST.Options>
			) {
				super();
				this.ref = ref;
				this.q = q;
				this.name = name;
				this.textRange = text;
				this.opts = opts;
			}
			get text(): Option<string> {
				return this.textRange.map((part) => part.text);
			}
			override toString(): string {
				return (
					opt(this.ref, function (r) {
						return "(" + r + ")";
					}) +
					opt(this.q, function (q) {
						return '"' + q.map((part) => part.span.text).mkString('""') + '"';
					}) +
					opt(this.name) +
					opt(this.text, function (t) {
						return "/" + t;
					}) +
					opt(this.opts)
				);
			}
			/** The string as an element of a chain. */
			elementString(): string {
				return this.toString();
			}
		}

		// <graph-item>: a sublayout, with the node written before its // (a subgraph node), and its own options
		export class Sublayout extends AST.Parsed {
			readonly kind = "graph sublayout";
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.node = c.node.map(function (x) {
						return x.withKey(P);
					});
					c.body = c.body.withKey(P);
				});
			}
			node: Option<AST.Graph.Node>;
			opts: Option<AST.Options>;
			body: AST.Graph.Group;

			constructor(node: Option<AST.Graph.Node>, opts: Option<AST.Options>, body: AST.Graph.Group) {
				super();
				this.node = node;
				this.opts = opts;
				this.body = body;
			}
			override toString(): string {
				return opt(this.node, (n) => n + " ") + "//" + opt(this.opts) + " {" + this.body + "}";
			}
			/** The string as an element of a chain. */
			elementString(): string {
				return this.toString();
			}
		}

		// <new-edge>: the value of new -> and the like: the names of the nodes of an edge, its options and its nodes
		export class NewEdge extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.u = AST.keyed(c.u, P);
					c.v = AST.keyed(c.v, P);
					c.labels = AST.keyed(c.labels, P);
				});
			}
			u: AST.Captured<AST.Name>;
			v: AST.Captured<AST.Name>;
			opts: AST.KeyList;
			labels: AST.Items<AST.PathLabelType>;

			constructor(
				u: AST.Captured<AST.Name>,
				v: AST.Captured<AST.Name>,
				opts: AST.KeyList,
				labels: AST.Items<AST.PathLabelType>
			) {
				super();
				this.u = u;
				this.v = v;
				this.opts = opts;
				this.labels = labels;
			}
			override toString(): string {
				return "{" + this.u + "}{" + this.v + "}{" + this.opts + "}{" + this.labels + "}";
			}
		}

		// <class-pair>: the color classes that a connector joins, from and to
		export class ClassPair extends AST.Parsed {
			from: AST.Text;
			to: AST.Text;

			constructor(from: AST.Text, to: AST.Text) {
				super();
				this.from = from;
				this.to = to;
			}
			override toString(): string {
				return "{" + this.from + "}{" + this.to + "}";
			}
		}

		// <graph-declaration>: the value of declare: the name of a graph, and the group that the name stands for
		export class Declaration extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.name = AST.keyed(c.name, P);
					c.body = c.body.withKey(P);
				});
			}
			name: AST.Captured<AST.Name>;
			body: AST.Graph.Group;

			constructor(name: AST.Captured<AST.Name>, body: AST.Graph.Group) {
				super();
				this.name = name;
				this.body = body;
			}
			override toString(): string {
				return "{" + this.name + "}{" + this.body + "}";
			}
		}

		// <polar-shift>: the angle and the distance that circular placement adds for a step of a chain or of a group
		export class PolarShift extends AST.Parsed {
			override withKey(P: string): this {
				return copied(this, function (c) {
					c.angle = c.angle.withKey(P);
					c.distance = c.distance.withKey(P);
				});
			}
			angle: AST.Expr;
			distance: AST.Expr;

			constructor(angle: AST.Expr, distance: AST.Expr) {
				super();
				this.angle = angle;
				this.distance = distance;
			}
			override toString(): string {
				return "(" + this.angle + ":" + this.distance + ")";
			}
		}
	}

	// <tikzgraphforeachcolorednode>: the macro called with the name of each node of the color class (ForEachColoredNode)
	export class ForEachColoredNode extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = c.name.withKey(P);
			});
		}
		name: AST.Captured<AST.Text>;
		macro: string;
		readonly span: SourceSpan;

		constructor(name: AST.Captured<AST.Text>, macro: string, span: SourceSpan) {
			super();
			this.name = name;
			this.macro = macro;
			this.span = span;
		}
		override toString(): string {
			return "\\tikzgraphforeachcolorednode{" + this.name + "}{" + this.macro + "}";
		}
	}

	// <calendar-rest>: the items, and the ';' after them (where the reading of the items stopped at an open call at at,
	// the rest of the calendar, <calendar-rest>)
	export class Calendar extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		items: List<AST.CalendarItemType>;
		end: AST.Following<Option<never>, AST.Calendar>;

		constructor(items: List<AST.CalendarItemType>, end: AST.Following<Option<never>, AST.Calendar>) {
			super();
			this.items = items;
			this.end = end;
		}
		override toString(): string {
			return "\\calendar " + this.items.mkString(" ") + ";";
		}
	}

	// <cal-item> ::= w'if' '(' <cal-cond> ')' <cal-action> ( w'else' <cal-action> )?
	export class CalendarIf extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.then = c.then.map(function (x) {
					return x.withKey(P);
				});
				c.otherwise = c.otherwise.map(function (l) {
					return l.map(function (x) {
						return x.withKey(P);
					});
				});
			});
		}
		cond: List<AST.CalTestType>;
		then: List<AST.StmtType>;
		otherwise: Option<List<AST.StmtType>>;

		constructor(cond: List<AST.CalTestType>, then: List<AST.StmtType>, otherwise: Option<List<AST.StmtType>>) {
			super();
			this.cond = cond;
			this.then = then;
			this.otherwise = otherwise;
		}
		override toString(): string {
			return (
				"if (" +
				this.cond.mkString(",") +
				") {" +
				this.then.mkString(" ") +
				"}" +
				opt(this.otherwise, function (o) {
					return " else {" + o.mkString(" ") + "}";
				})
			);
		}
	}

	// <cal-test> ::= w'weekend'
	export class Weekend extends AST.Parsed {
		override toString(): string {
			return "weekend";
		}
	}

	// <cal-test> ::= w'day' w'of' w'month' '=' /[0-9]+/
	export class DayOfMonth extends AST.Parsed {
		n: string;

		constructor(n: string) {
			super();
			this.n = n;
		}
		override toString(): string {
			return "day of month=" + this.n;
		}
	}

	// ---- coordinates

	// <coord-expr>
	export class CoordExpr extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.c = c.c.withKey(P);
			});
		}
		rel: string;
		c: AST.CoordPlaceType;

		constructor(rel: string, c: AST.CoordPlaceType) {
			super();
			this.rel = rel;
			this.c = c;
		}
		/** The reading of a coordinate expression stops at an open call after its + or ++. */
		override stoppedCall(): AST.OpenCall | undefined {
			return this.c.stoppedCall();
		}
		override toString(): string {
			return this.rel + this.c;
		}
	}

	// A complete coordinate has one place for its options and one for its value.
	export class Coord extends AST.Parsed {
		readonly kind = "coord";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.body = c.body.withKey(P);
			});
		}
		opts: Option<AST.Options>;
		body: AST.CoordBodyType;

		constructor(opts: Option<AST.Options>, body: AST.CoordBodyType) {
			super();
			this.opts = opts;
			this.body = body;
		}
		coordContents(): string {
			return opt(this.opts) + this.body;
		}
		override toString(): string {
			return "(" + this.coordContents() + ")";
		}
	}

	// '$' <calc> '$' as coordinate contents.
	export class CalcCoord extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.calc = c.calc.withKey(P);
			});
		}
		calc: AST.Calc;

		constructor(calc: AST.Calc) {
			super();
			this.calc = calc;
		}
		override toString(): string {
			return "$" + this.calc + "$";
		}
	}

	// <bary-list>: the list of barycentric cs, the names and weights of the points.
	export class BaryList extends AST.Parsed {
		items: List<Option<AST.BaryItem>>;

		constructor(items: List<Option<AST.BaryItem>>) {
			super();
			this.items = items;
		}
		override withKey(P: string): this {
			return copied(this, (c) => {
				c.items = c.items.map((item) => item.map((x) => x.withKey(P)));
			});
		}
		override toString(): string {
			return this.items.map((o) => opt(o)).mkString(",");
		}
	}

	// <bary-item>
	export class BaryItem extends AST.Parsed {
		name: AST.Captured<AST.Name> | AST.WholeMacro<AST.Name>;
		w: AST.Captured<AST.Expr> | AST.WholeMacro<AST.Expr>;

		constructor(
			name: AST.Captured<AST.Name> | AST.WholeMacro<AST.Name>,
			w: AST.Captured<AST.Expr> | AST.WholeMacro<AST.Expr>
		) {
			super();
			this.name = name;
			this.w = w;
		}
		override withKey(P: string): this {
			return copied(this, (c) => {
				c.name = c.name.withKey(P);
				c.w = c.w.withKey(P);
			});
		}
		override toString(): string {
			return this.name + "=" + this.w;
		}
	}

	// <cs-coord>: the name of the system and its list as written, which the system named reads where it is used
	export class CsCoord extends AST.Parsed {
		name: AST.Text | AST.WholeMacro<AST.Text>;
		list: AST.Tokens;

		constructor(name: AST.Text | AST.WholeMacro<AST.Text>, list: AST.Tokens) {
			super();
			this.name = name;
			this.list = list;
		}
		override withKey(P: string): this {
			return copied(this, (c) => {
				c.name = c.name.withKey(P);
			});
		}
		override toString(): string {
			return this.name + " cs:" + this.list.writtenText();
		}
	}

	// <hv-coord> (each side is read as a coordinate: <perp-side>)
	export class HV extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.p = c.p.withKey(P);
				c.q = c.q.withKey(P);
			});
		}
		p: AST.CoordPartType;
		q: AST.CoordPartType;

		constructor(p: AST.CoordPartType, q: AST.CoordPartType) {
			super();
			this.p = p;
			this.q = q;
		}
		override toString(): string {
			return perpSide(this.p) + " -| " + perpSide(this.q);
		}
	}

	// <vh-coord>
	export class VH extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.p = c.p.withKey(P);
				c.q = c.q.withKey(P);
			});
		}
		p: AST.CoordPartType;
		q: AST.CoordPartType;

		constructor(p: AST.CoordPartType, q: AST.CoordPartType) {
			super();
			this.p = p;
			this.q = q;
		}
		override toString(): string {
			return perpSide(this.p) + " |- " + perpSide(this.q);
		}
	}

	/** A side of |- or -| in the braces of <perp-side>: the coordinate without its parentheses. */
	function perpSide(c: AST.CoordPartType): string {
		return "{" + (c.reading === "read" ? c.x : c).coordContents() + "}";
	}

	// <polar-coord>
	export class Polar extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.angle = c.angle.withKey(P);
				c.r = c.r.withKey(P);
			});
		}
		angle: AST.PolarAngle;
		r: AST.AndPair;

		constructor(angle: AST.PolarAngle, r: AST.AndPair) {
			super();
			this.angle = angle;
			this.r = r;
		}
		override toString(): string {
			return this.angle + ":" + this.r;
		}
	}

	// <polar-angle>
	export type PolarAngle = DirectionAngle | ExpressionAngle;

	export class DirectionAngle extends AST.Parsed {
		readonly kind = "direction";
		constructor(readonly name: string) {
			super();
		}
		override toString(): string {
			return this.name;
		}
	}

	export class ExpressionAngle extends AST.Parsed {
		readonly kind = "expression";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.expr = c.expr.withKey(P);
			});
		}
		expr: AST.Expr;

		constructor(expr: AST.Expr) {
			super();
			this.expr = expr;
		}
		override toString(): string {
			return this.expr.toString();
		}
	}

	// <xy-coord>
	export class XY extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.x = c.x.withKey(P);
				c.y = c.y.withKey(P);
				c.z = c.z.map((x) => x.withKey(P));
			});
		}
		x: AST.Expr;
		y: AST.Expr;
		z: Option<AST.Expr>;

		constructor(x: AST.Expr, y: AST.Expr, z: Option<AST.Expr>) {
			super();
			this.x = x;
			this.y = y;
			this.z = z;
		}
		override toString(): string {
			return (
				this.x +
				"," +
				this.y +
				opt(this.z, function (z) {
					return "," + z;
				})
			);
		}
	}

	// <node-coord>
	export class NodeCoord extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.anchor = c.anchor.map((x) => x.withKey(P));
			});
		}
		readonly kind = "node";
		name: AST.Name;
		anchor: Option<AST.Name | AST.Expr>;

		constructor(name: AST.Name, anchor: Option<AST.Name | AST.Expr>) {
			super();
			this.name = name;
			this.anchor = anchor;
		}
		override toString(): string {
			return (
				this.name +
				opt(this.anchor, function (a) {
					return "." + a;
				})
			);
		}
	}

	// <calc>
	export class Calc extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.first = c.first.withKey(P);
				c.rest = c.rest.map(function (r) {
					return {op: r.op, t: r.t.withKey(P)};
				});
			});
		}
		first: AST.CalcItem;
		rest: List<{op: string; t: AST.CalcItem}>;

		constructor(first: AST.CalcItem, rest: List<{op: string; t: AST.CalcItem}>) {
			super();
			this.first = first;
			this.rest = rest;
		}
		override toString(): string {
			return this.first + calcRestText(this.rest);
		}
	}

	/** A term of calc as written: a term, or a term that begins with a macro, which its value decides (<calc-lead>). */
	export type CalcItem = AST.CalcTerm | AST.CalcLead;

	// <calc-lead>: a term of calc that begins with a macro and reads as a point followed by the rest of the calc, and as a
	// factor; where it is used, the value of the macro decides which (CalcTerms of section 24): a point is the term call
	// with mods, followed by rest; another value is the calc factored, which begins with the term of that factor
	export class CalcLead extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.call = c.call.withKey(P);
				c.mods = c.mods.map((m) => m.withKey(P));
				c.rest = c.rest.map((r) => ({op: r.op, t: r.t.withKey(P)}));
				c.factored = c.factored.withKey(P);
			});
		}
		call: AST.WholeMacro<AST.CalcValueType>;
		mods: List<AST.CalcMod>;
		rest: List<{op: string; t: AST.CalcItem}>;
		factored: AST.Calc;

		constructor(
			call: AST.WholeMacro<AST.CalcValueType>,
			mods: List<AST.CalcMod>,
			rest: List<{op: string; t: AST.CalcItem}>,
			factored: AST.Calc
		) {
			super();
			this.call = call;
			this.mods = mods;
			this.rest = rest;
			this.factored = factored;
		}
		override toString(): string {
			return "{" + this.call + this.mods.mkString("") + calcRestText(this.rest) + " | " + this.factored + "}";
		}
	}

	// <calc-term>
	export class CalcTerm extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.factor = c.factor.map((f) => f.withKey(P));
				c.c = c.c.withKey(P);
				c.mods = c.mods.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		factor: Option<AST.Captured<AST.Expr>>;
		c: AST.CalcPointType;
		mods: List<AST.CalcMod>;

		constructor(factor: Option<AST.Captured<AST.Expr>>, c: AST.CalcPointType, mods: List<AST.CalcMod>) {
			super();
			this.factor = factor;
			this.c = c;
			this.mods = mods;
		}
		override toString(): string {
			return (
				opt(this.factor, function (f) {
					return "{" + f + "}*";
				}) +
				this.c +
				this.mods.mkString("")
			);
		}
	}

	// <calc-mod>
	export class CalcMod extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.by = c.by.withKey(P);
				c.target = c.target.withKey(P);
			});
		}
		// (the point to project or the amount, which its value decides: Modify)
		by: AST.CalcByType;
		target: AST.CalcTarget;

		constructor(by: AST.CalcByType, target: AST.CalcTarget) {
			super();
			this.by = by;
			this.target = target;
		}
		override toString(): string {
			return "!{" + this.by + "}!" + this.target;
		}
	}

	// <calc-target>
	export class CalcTarget extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.angle = c.angle.map((a) => a.withKey(P));
				c.c = c.c.withKey(P);
			});
		}
		angle: Option<AST.Captured<AST.Expr>>;
		c: AST.CalcPointType;

		constructor(angle: Option<AST.Captured<AST.Expr>>, c: AST.CalcPointType) {
			super();
			this.angle = angle;
			this.c = c;
		}
		override toString(): string {
			return (
				opt(this.angle, function (a) {
					return a + ":";
				}) + this.c
			);
		}
	}

	// ---- key lists

	// <options>
	export class Options extends AST.Parsed {
		readonly kind = "options";
		keys: AST.KeyList;

		constructor(keys: AST.KeyList) {
			super();
			this.keys = keys;
		}
		override toString(): string {
			return "[" + this.keys + "]";
		}
	}

	// <keylist>(E)
	export class KeyList extends AST.Parsed {
		readonly kind = "keylist";
		items: List<Option<AST.KeyItemType>>;

		constructor(items: List<Option<AST.KeyItemType>>) {
			super();
			this.items = items;
		}
		override toString(): string {
			return this.items
				.map(function (i) {
					return opt(i);
				})
				.mkString(", ");
		}
	}

	// <key-item>(E): the name of the key and its value as TeX code (the meaning is decided when the key is used)
	export class KeyItem extends AST.Parsed {
		readonly kind = "key";
		readonly nameRange: SourceSpan;
		get name(): UserText {
			return writtenTextOf({span: this.nameRange});
		}
		readonly span?: SourceSpan;
		get value(): Option<UserText> {
			return this.span === undefined ? Option.empty : new Option.Some(writtenTextOf({span: this.span}));
		}

		constructor(name: SourceSpan, value: Option<SourceSpan>) {
			super();
			this.nameRange = name;
			this.span = value.getOrElse(undefined);
		}
		override asKeyItem(): AST.KeyItem {
			return this;
		}
		override toString(): string {
			return (
				this.name +
				opt(this.value, function (v) {
					return "={" + v + "}";
				})
			);
		}
	}

	// <quote-item>(E): the text, the swap, and the rest read as the options of the quotes (rest) and as those of a
	// value of animate (anim: none when the rest is not one)
	export class Quote extends AST.Parsed {
		readonly kind = "quote";
		text: AST.Tokens;
		swap: Option<string>;
		rest: Option<UserText>;
		anim: Option<AST.AnimQuoteRest>;

		constructor(text: AST.Tokens, swap: Option<string>, rest: Option<UserText>, anim: Option<AST.AnimQuoteRest>) {
			super();
			this.text = text;
			this.swap = swap;
			this.rest = rest;
			this.anim = anim;
		}
		override toString(): string {
			return (
				'"' +
				this.text +
				'"' +
				opt(this.swap) +
				opt(this.rest, function (r) {
					return " {" + r + "}";
				})
			);
		}
	}

	// <edge-end-item>(E): an item that begins with > or <, read in both ways that it can mean: in the options of a node of
	// a graph, what the node gives to the edges that end (>) or begin (<) at it, rest (a quote, or the text of options,
	// EdgeEnd); elsewhere the key of its text, plain
	export class EdgeEndItem extends AST.Parsed {
		readonly kind = "edge end";
		side: "target" | "source";
		rest: AST.Quote | AST.Text<UserText>;
		plain: AST.KeyItem;

		constructor(side: "target" | "source", rest: AST.Quote | AST.Text<UserText>, plain: AST.KeyItem) {
			super();
			this.side = side;
			this.rest = rest;
			this.plain = plain;
		}
		/** The character that the item begins with. */
		get sign(): ">" | "<" {
			return this.side === "target" ? ">" : "<";
		}
		override toString(): string {
			return this.sign + this.rest;
		}
	}

	// ---- the values of the keys

	// <path-value>
	export class PathValue extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.elems = c.elems.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		elems: List<AST.PathElemType>;

		constructor(elems: List<AST.PathElemType>) {
			super();
			this.elems = elems;
		}
		override toString(): string {
			return "{" + this.elems.mkString(" ") + "}";
		}
	}

	// <pattern-value>: the name of a pattern, and the options of its parameters
	export class PatternValue extends AST.Parsed {
		readonly kind = "pattern value";
		name: AST.Text;
		opts: Option<AST.Options>;

		constructor(name: AST.Text, opts: Option<AST.Options>) {
			super();
			this.name = name;
			this.opts = opts;
		}
		override toString(): string {
			return this.name + opt(this.opts);
		}
	}

	// <pattern-box>: the corners of the bounding box of a pattern
	export class PatternBox extends AST.Parsed {
		readonly kind = "pattern box";
		ll: AST.CoordExprType;
		ur: AST.CoordExprType;

		constructor(ll: AST.CoordExprType, ur: AST.CoordExprType) {
			super();
			this.ll = ll;
			this.ur = ur;
		}
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.ll = AST.keyed(c.ll, P);
				c.ur = AST.keyed(c.ur, P);
			});
		}
		override toString(): string {
			return this.ll + " and " + this.ur;
		}
	}

	// <dash-pattern>
	export class DashPattern extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.parts = c.parts.map(function (r) {
					return {kind: r.kind, len: r.len.withKey(P)};
				});
			});
		}
		parts: List<{kind: string; len: AST.Captured<AST.Expr>}>;

		constructor(parts: List<{kind: string; len: AST.Captured<AST.Expr>}>) {
			super();
			this.parts = parts;
		}
		override toString(): string {
			return this.parts
				.map(function (p) {
					return p.kind + " " + p.len;
				})
				.mkString(" ");
		}
	}

	// <dash>
	export class Dash extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.pattern = c.pattern.withKey(P);
				c.phase = c.phase.withKey(P);
			});
		}
		pattern: AST.DashPattern;
		phase: AST.Captured<AST.Expr>;

		constructor(pattern: AST.DashPattern, phase: AST.Captured<AST.Expr>) {
			super();
			this.pattern = pattern;
			this.phase = phase;
		}
		override toString(): string {
			return this.pattern + " phase " + this.phase;
		}
	}

	// <grow-value>
	export class Grow extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.angle = c.angle.withKey(P);
			});
		}
		// (a direction word or an expression, as the angle of a polar coordinate)
		angle: AST.PolarAngle;

		constructor(angle: AST.PolarAngle) {
			super();
			this.angle = angle;
		}
		override toString(): string {
			return this.angle.toString();
		}
	}

	// <mark-value>: a mark of the decoration markings (at position: one position; between positions: from, to, step)
	export class Mark extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.positions = c.positions.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		// "at position" or "between positions"
		kind: string;
		positions: List<AST.Captured<AST.Expr>>;
		// the code after with, as written (<stmts-text>), read as statements where a mark is placed
		code: AST.Text<UserText>;

		constructor(kind: string, positions: List<AST.Captured<AST.Expr>>, code: AST.Text<UserText>) {
			super();
			this.kind = kind;
			this.positions = positions;
			this.code = code;
		}
		override toString(): string {
			var words = ["", " and ", " step "];
			return (
				this.kind +
				this.positions
					.toArray()
					.map(function (e, i) {
						return words[i] + " " + e;
					})
					.join("") +
				" with " +
				this.code
			);
		}
	}

	// <te-characters-with>(E): a value of style characters or replace characters of text effects along path, split at
	// the written word with: the characters before it, as written (not expanded: <effects-item> splits them, as it splits
	// the text), and the effect after it, as written (the styles of the characters, or the code that replaces them)
	export class CharactersWith extends AST.Parsed {
		characters: List<EffectsCharacter>;
		effect: AST.Text<UserText>;

		constructor(characters: List<EffectsCharacter>, effect: AST.Text<UserText>) {
			super();
			this.characters = characters;
			this.effect = effect;
		}
		override toString(): string {
			return "{" + this.characters.map((c) => c.span.text).mkString("") + "} with " + this.effect;
		}
	}

	// <text-delimiters>: the delimiters of the formats of text along path (the closing one may be empty)
	export class TextDelimiters extends AST.Parsed {
		before: string;
		after: string;

		constructor(before: string, after: string) {
			super();
			this.before = before;
			this.after = after;
		}
		override toString(): string {
			return "{" + this.before + "}{" + this.after + "}";
		}
	}

	// <arrow-side>: a side of an arrow specification read from its expanded text: the options for all its tips, and the
	// texts of the names with their options (whether a name is a tip or a shorthand is decided by TipsOf)
	export class ArrowSide extends AST.Parsed {
		init: Option<AST.Options>;
		chunks: List<{name: string; options: Option<AST.Options>}>;

		constructor(init: Option<AST.Options>, chunks: List<{name: string; options: Option<AST.Options>}>) {
			super();
			this.init = init;
			this.chunks = chunks;
		}
		override toString(): string {
			return (
				this.init.map(String).getOrElse("") +
				this.chunks
					.map(function (c) {
						return c.name + c.options.map(String).getOrElse("");
					})
					.mkString("")
			);
		}
	}

	// <tip-dim>
	export class TipDim extends AST.Parsed {
		words: List<AST.TipWord>;

		constructor(words: List<AST.TipWord>) {
			super();
			this.words = words;
		}
		override toString(): string {
			return this.words
				.map(function (w) {
					return "{" + w.text + "}";
				})
				.mkString(" ");
		}
	}

	/** A word of <tip-dim>: its text, a number, or one that is empty or of signs only. */
	export type TipWord = {kind: "number" | "signs"; text: UserText};

	// <tip-angle>
	export class TipAngle extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
			});
		}
		a: AST.Expr;
		d: AST.TipDim;

		constructor(a: AST.Expr, d: AST.TipDim) {
			super();
			this.a = a;
			this.d = d;
		}
		override toString(): string {
			return this.a + ":" + this.d;
		}
	}

	// <color-expr>
	export class ColorExpr extends AST.Parsed {
		readonly kind = "color";
		neg: List<string>;
		base: AST.ColorAtomType;
		mix: List<{p: AST.PercentType; neg: List<string>; n: Option<AST.ColorAtomType>}>;
		tail: Option<{p: AST.PercentType}>;

		constructor(
			neg: List<string>,
			base: AST.ColorAtomType,
			mix: List<{p: AST.PercentType; neg: List<string>; n: Option<AST.ColorAtomType>}>,
			tail: Option<{p: AST.PercentType}>
		) {
			super();
			this.neg = neg;
			this.base = base;
			this.mix = mix;
			this.tail = tail;
		}
		override toString(): string {
			return (
				this.neg.mkString("") +
				this.base +
				this.mix
					.map(function (m) {
						return "!" + m.p + "!" + m.neg.mkString("") + opt(m.n);
					})
					.mkString("") +
				opt(this.tail, function (t) {
					return "!" + t.p;
				})
			);
		}
	}

	// <color-or-default>: the empty value, the default color of the key (Color gives none)
	export class DefaultColor extends AST.Parsed {
		readonly kind = "default color";

		constructor() {
			super();
		}
		override toString(): string {
			return "";
		}
	}

	// <label-value>
	export class LabelValue extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.pos = c.pos.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		opts: Option<AST.Options>;
		pos: Option<AST.Captured<AST.Expr | AST.Name>>;
		text: AST.Tokens;

		constructor(opts: Option<AST.Options>, pos: Option<AST.Captured<AST.Expr | AST.Name>>, text: AST.Tokens) {
			super();
			this.opts = opts;
			this.pos = pos;
			this.text = text;
		}
		override toString(): string {
			return (
				opt(this.opts, function (o) {
					return "[" + o + "]";
				}) +
				opt(this.pos, function (p) {
					return p + ":";
				}) +
				this.text
			);
		}
	}

	// <position-value>
	export class Position extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.shift = c.shift.map(function (x) {
					return x.withKey(P);
				});
				c.target = c.target.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		readonly kind = "position";
		shift: Option<AST.AndPair<AST.Expr | AST.NoAmount>>;
		target: Option<AST.Captured<AST.CoordType>>;

		constructor(shift: Option<AST.AndPair<AST.Expr | AST.NoAmount>>, target: Option<AST.Captured<AST.CoordType>>) {
			super();
			this.shift = shift;
			this.target = target;
		}
		override toString(): string {
			return (
				opt(this.shift) +
				opt(this.target, function (t) {
					return " of " + t;
				})
			);
		}
	}

	// <radius-spec>, <distance-parts> (the first amount of the rule A: an expression, or before of, <amount-or-empty>)
	export class AndPair<A extends AST.Expr | AST.NoAmount = AST.Expr> extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = AST.keyed(c.a, P);
				c.b = c.b.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		a: AST.Captured<A>;
		b: Option<AST.Captured<AST.Expr>>;

		constructor(a: AST.Captured<A>, b: Option<AST.Captured<AST.Expr>>) {
			super();
			this.a = a;
			this.b = b;
		}
		override toString(): string {
			return (
				this.a +
				opt(this.b, function (b) {
					return " and " + b;
				})
			);
		}
	}

	// <amount-or-empty>: the empty amount before of, none written
	export class NoAmount extends AST.Parsed {
		override withKey(_P: string): this {
			return this;
		}
		override toString(): string {
			return "";
		}
	}

	// <of-pair>
	export class OfPair extends AST.Parsed {
		p: AST.Name;
		q: AST.Name;

		constructor(p: AST.Name, q: AST.Name) {
			super();
			this.p = p;
			this.q = q;
		}
		override toString(): string {
			return this.p + " and " + this.q;
		}
	}

	// <arrow-length>: the length of an arrow of an arrow box, and the word after from
	export class ArrowLength extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.length = AST.keyed(c.length, P);
			});
		}
		length: AST.Captured<AST.Expr>;
		from: Option<AST.Text<"center" | "border">>;

		constructor(length: AST.Captured<AST.Expr>, from: Option<AST.Text<"center" | "border">>) {
			super();
			this.length = length;
			this.from = from;
		}
		override toString(): string {
			return (
				this.length +
				opt(this.from, function (f) {
					return " from " + f;
				})
			);
		}
	}

	// <pointer-size>: the size of the pointer of a cloud callout, the sizes x and y (and), or one length for both
	export class PointerSize extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.x = AST.keyed(c.x, P);
				c.y = c.y.map((y) => AST.keyed(y, P));
			});
		}
		x: AST.Captured<AST.Expr>;
		y: Option<AST.Captured<AST.Expr>>;

		constructor(x: AST.Captured<AST.Expr>, y: Option<AST.Captured<AST.Expr>>) {
			super();
			this.x = x;
			this.y = y;
		}
		override toString(): string {
			return (
				this.x +
				opt(this.y, function (y) {
					return " and " + y;
				})
			);
		}
	}

	// <pointer-size>: the size of the pointer of a cloud callout as a factor of the size of the callout (of callout)
	export class PointerFactor extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.factor = AST.keyed(c.factor, P);
			});
		}
		factor: AST.Captured<AST.Expr>;

		constructor(factor: AST.Captured<AST.Expr>) {
			super();
			this.factor = factor;
		}
		override toString(): string {
			return this.factor + " of callout";
		}
	}

	// <chain-spec>: the name of a chain (empty for none written) and its direction, split at the written words going
	// and placed (the value of start chain, continue chain, on chain, chain default direction, start branch and
	// continue branch)
	export class ChainSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = AST.keyed(c.name, P);
				c.direction = c.direction.map((d) => d.withKey(P));
			});
		}
		readonly kind = "chain spec";
		name: AST.Captured<AST.Name>;
		direction: Option<AST.ChainDirection>;

		constructor(name: AST.Captured<AST.Name>, direction: Option<AST.ChainDirection>) {
			super();
			this.name = name;
			this.direction = direction;
		}
		override toString(): string {
			return (
				this.name +
				opt(this.direction, function (d) {
					return " " + d;
				})
			);
		}
	}

	// <chain-direction>: the direction of a chain, going (from the node before) or placed (from nothing), and how a
	// node is placed: the keys that place it (a key list with an assignment) or one key that takes the value
	// "of <the node before>"
	export class ChainDirection extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.place = c.place.withKey(P);
			});
		}
		readonly kind = "chain direction";
		word: string;
		place: AST.KeyList | AST.ChainKey;

		constructor(word: string, place: AST.KeyList | AST.ChainKey) {
			super();
			this.word = word;
			this.place = place;
		}
		override toString(): string {
			return this.word + " " + this.place;
		}
	}

	// <chain-place>: the name of the key that takes the value "of <the node before>" (the direction of a chain without
	// an assignment)
	export class ChainKey extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.key = AST.keyed(c.key, P);
			});
		}
		readonly kind = "chain key";
		key: AST.Captured<AST.Text>;

		constructor(key: AST.Captured<AST.Text>) {
			super();
			this.key = key;
		}
		override toString(): string {
			return String(this.key);
		}
	}

	// <join-spec>: the node that a join starts from (with, none for the node before on the chain) and the options of
	// its edge (by)
	export class JoinSpec extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.from = c.from.map((n) => AST.keyed(n, P));
			});
		}
		readonly kind = "join spec";
		from: Option<AST.Captured<AST.NodeCoord>>;
		by: Option<AST.KeyList>;

		constructor(from: Option<AST.Captured<AST.NodeCoord>>, by: Option<AST.KeyList>) {
			super();
			this.from = from;
			this.by = by;
		}
		override toString(): string {
			return (
				opt(this.from, function (n) {
					return "with " + n + " ";
				}) +
				opt(this.by, function (b) {
					return "by {" + b + "}";
				})
			);
		}
	}

	// <named-part>: the name of a part, and the text of its value after the colon
	export class NamedPart<S extends string = string> extends AST.Parsed {
		name: AST.Text<S>;
		value: Option<AST.Tokens>;

		constructor(name: AST.Text<S>, value: Option<AST.Tokens>) {
			super();
			this.name = name;
			this.value = value;
		}
		override toString(): string {
			return (
				this.name +
				opt(this.value, function (v) {
					return ":" + v;
				})
			);
		}
	}

	// <line-value>
	export class LinePair extends AST.Parsed {
		readonly kind = "line";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
			});
		}
		a: AST.CoordExprType | AST.ReadValue<AST.CoordExpr>;
		b: AST.CoordExprType | AST.ReadValue<AST.CoordExpr>;

		constructor(a: AST.CoordExprType, b: AST.CoordExprType) {
			super();
			this.a = a;
			this.b = b;
		}
		override toString(): string {
			return this.a + "--" + this.b;
		}
	}

	// <by-item>
	export class ByItem extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = c.name.map(function (x) {
					return x.withKey(P);
				});
			});
		}
		opts: Option<AST.Options>;
		name: Option<AST.Captured<AST.Name>>;

		constructor(opts: Option<AST.Options>, name: Option<AST.Captured<AST.Name>>) {
			super();
			this.opts = opts;
			this.name = name;
		}
		override toString(): string {
			return (
				opt(this.opts, function (o) {
					return "[" + o + "]";
				}) +
				opt(this.name, function (n) {
					return String(n);
				})
			);
		}
	}

	// <angle-value>
	export class AngleSpec extends AST.Parsed {
		a: AST.Name;
		b: AST.Name;
		c: AST.Name;

		constructor(a: AST.Name, b: AST.Name, c: AST.Name) {
			super();
			this.a = a;
			this.b = b;
			this.c = c;
		}
		override toString(): string {
			return this.a + "--" + this.b + "--" + this.c;
		}
	}

	// <around-body>
	export class Around extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.c = c.c.withKey(P);
			});
		}
		a: AST.Expr;
		c: AST.CoordExprType;

		constructor(a: AST.Expr, c: AST.CoordExprType) {
			super();
			this.a = a;
			this.c = c;
		}
		override toString(): string {
			return this.a + ":" + this.c;
		}
	}

	// <cm-value>: the four numbers of cm, the images of the unit vectors, and the point where the origin goes
	export class CmValue extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
				c.c = c.c.withKey(P);
				c.d = c.d.withKey(P);
				c.p = c.p.withKey(P);
			});
		}
		a: AST.Captured<AST.Expr>;
		b: AST.Captured<AST.Expr>;
		c: AST.Captured<AST.Expr>;
		d: AST.Captured<AST.Expr>;
		p: AST.Captured<AST.CoordExprType>;

		constructor(
			a: AST.Captured<AST.Expr>,
			b: AST.Captured<AST.Expr>,
			c: AST.Captured<AST.Expr>,
			d: AST.Captured<AST.Expr>,
			p: AST.Captured<AST.CoordExprType>
		) {
			super();
			this.a = a;
			this.b = b;
			this.c = c;
			this.d = d;
			this.p = p;
		}
		override toString(): string {
			return [this.a, this.b, this.c, this.d, this.p].join(",");
		}
	}

	// <controls-value>: the controls of a curved to, of the side out and of the side in
	export class ControlsPair extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
			});
		}
		a: AST.Captured<AST.CoordExprType>;
		b: AST.Captured<AST.CoordExprType>;

		constructor(a: AST.Captured<AST.CoordExprType>, b: AST.Captured<AST.CoordExprType>) {
			super();
			this.a = a;
			this.b = b;
		}
		override toString(): string {
			return this.a + " and " + this.b;
		}
	}

	// <three-points-value>: the places of one child and of two children of grow via three points
	export class ThreePoints extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
				c.c = c.c.withKey(P);
			});
		}
		a: AST.Captured<AST.CoordExprType>;
		b: AST.Captured<AST.CoordExprType>;
		c: AST.Captured<AST.CoordExprType>;

		constructor(
			a: AST.Captured<AST.CoordExprType>,
			b: AST.Captured<AST.CoordExprType>,
			c: AST.Captured<AST.CoordExprType>
		) {
			super();
			this.a = a;
			this.b = b;
			this.c = c;
		}
		override toString(): string {
			return "one child at " + this.a + " and two children at " + this.b + " and " + this.c;
		}
	}

	// <view-value>: the azimuth and the elevation of 3d view
	export class View extends AST.Parsed {
		readonly kind = "view";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.az = c.az.withKey(P);
				c.el = c.el.withKey(P);
			});
		}
		az: AST.Expr;
		el: AST.Expr;

		constructor(az: AST.Expr, el: AST.Expr) {
			super();
			this.az = az;
			this.el = el;
		}
		override toString(): string {
			return "{" + this.az + "}{" + this.el + "}";
		}
	}

	// <anim-spec>: a specification :a={v} of an animation, an item of a key list: the attributes a, the written range
	// that the key list holds as a text and that is read where it is used (as the name of a key item), and the keys v
	export class AnimSpec extends AST.Parsed {
		readonly kind = "anim";
		readonly attributesRange: SourceSpan;
		get attributes(): UserText {
			return writtenTextOf({span: this.attributesRange});
		}
		keys: AST.KeyList;

		constructor(attributes: SourceSpan, keys: AST.KeyList) {
			super();
			this.attributesRange = attributes;
			this.keys = keys;
		}
		override toString(): string {
			return ":" + this.attributes + "={" + this.keys + "}";
		}
	}

	// <anim-time>: a time of an animation, after the time set before when later
	export class AnimTime extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.t = c.t.withKey(P);
			});
		}
		t: AST.Captured<AST.Expr>;
		later: Option<string>;

		constructor(t: AST.Captured<AST.Expr>, later: Option<string>) {
			super();
			this.t = t;
			this.later = later;
		}
		override toString(): string {
			return this.t + opt(this.later, (l) => " " + l);
		}
	}

	// <anim-repeats>: the repeats of an animation, a count or a duration (for ever without either), accumulating or not
	export class AnimRepeats extends AST.Parsed {
		readonly kind = "repeats";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.count = c.count.map((x) => x.withKey(P));
				c.dur = c.dur.map((x) => x.withKey(P));
			});
		}
		count: Option<AST.Captured<AST.Expr>>;
		dur: Option<AST.Captured<AST.Expr>>;
		accumulating: Option<string>;

		constructor(
			count: Option<AST.Captured<AST.Expr>>,
			dur: Option<AST.Captured<AST.Expr>>,
			accumulating: Option<string>
		) {
			super();
			this.count = count;
			this.dur = dur;
			this.accumulating = accumulating;
		}
		override toString(): string {
			return opt(this.count) + opt(this.dur, (d) => "for " + d) + opt(this.accumulating, (a) => " " + a);
		}
	}

	// <anim-along>: the path of a motion as written (read where the object starts), sloped or upright, and its time
	export class AnimAlong extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.time = c.time.map((x) => x.withKey(P));
			});
		}
		path: AST.Text;
		mode: "sloped" | "upright";
		time: Option<AST.AnimTime>;

		constructor(path: AST.Text, mode: "sloped" | "upright", time: Option<AST.AnimTime>) {
			super();
			this.path = path;
			this.mode = mode;
			this.time = time;
		}
		override toString(): string {
			return "{" + this.path + "} " + this.mode + opt(this.time, (t) => " in " + t);
		}
	}

	// <anim-control>: a control point of the spline into or out of an entry, its fractions of the time and of the value
	export class AnimControl extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.t = c.t.withKey(P);
				c.v = c.v.withKey(P);
			});
		}
		t: AST.Expr;
		v: AST.Expr;

		constructor(t: AST.Expr, v: AST.Expr) {
			super();
			this.t = t;
			this.v = v;
		}
		override toString(): string {
			return "{" + this.t + "}{" + this.v + "}";
		}
	}

	// <anim-event-object>: the object of an event, its name and its part (background or text of a node)
	export class AnimEventObject extends AST.Parsed {
		name: AST.Name;
		part: Option<string>;

		constructor(name: AST.Name, part: Option<string>) {
			super();
			this.name = name;
			this.part = part;
		}
		override toString(): string {
			return this.name + opt(this.part, (p) => "." + p);
		}
	}

	// <anim-entry>: the name o:a_i of a key of animate, its objects, its attributes and its id
	export class AnimEntry extends AST.Parsed {
		objects: AST.Items<AST.Text>;
		attributes: AST.Items<AST.Text>;
		id: Option<AST.Text>;

		constructor(objects: AST.Items<AST.Text>, attributes: AST.Items<AST.Text>, id: Option<AST.Text>) {
			super();
			this.objects = objects;
			this.attributes = attributes;
			this.id = id;
		}
		override toString(): string {
			return this.objects + ":" + this.attributes + opt(this.id, (i) => "_" + i);
		}
	}

	// <anim-quote-rest>: what follows a value "v" of animate, base and the keys after =
	export class AnimQuoteRest extends AST.Parsed {
		base: Option<string>;
		keys: Option<AST.KeyList>;

		constructor(base: Option<string>, keys: Option<AST.KeyList>) {
			super();
			this.base = base;
			this.keys = keys;
		}
		override toString(): string {
			return opt(this.base) + opt(this.keys, (k) => "=" + k);
		}
	}

	// <rdf-term>: a subject, a predicate or an object of an RDF statement: the name of an object in parentheses, a
	// literal in quotes (with and scope content after it), or a CURIE
	export type RdfTerm = RdfName | RdfLiteral | RdfCurie;

	export class RdfName extends AST.Parsed {
		readonly kind = "name";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.name = c.name.withKey(P);
			});
		}
		name: AST.Captured<AST.Name>;

		constructor(name: AST.Captured<AST.Name>) {
			super();
			this.name = name;
		}
		override toString(): string {
			return "(" + this.name + ")";
		}
	}

	export class RdfLiteral extends AST.Parsed {
		readonly kind = "literal";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.text = c.text.withKey(P);
			});
		}
		text: AST.Captured<AST.Text>;
		scope: Option<string>;

		constructor(text: AST.Captured<AST.Text>, scope: Option<string>) {
			super();
			this.text = text;
			this.scope = scope;
		}
		override toString(): string {
			return '"' + this.text + '"' + opt(this.scope, (s) => " and " + s);
		}
	}

	export class RdfCurie extends AST.Parsed {
		readonly kind = "curie";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.text = c.text.withKey(P);
			});
		}
		text: AST.Captured<AST.Text>;

		constructor(text: AST.Captured<AST.Text>) {
			super();
			this.text = text;
		}
		override toString(): string {
			return String(this.text);
		}
	}

	// <vanishing-point>: a vanishing point of perspective/p, q or r
	export class VanishingPoint extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.x = c.x.withKey(P);
				c.y = c.y.withKey(P);
				c.z = c.z.withKey(P);
			});
		}
		x: AST.Expr;
		y: AST.Expr;
		z: AST.Expr;

		constructor(x: AST.Expr, y: AST.Expr, z: AST.Expr) {
			super();
			this.x = x;
			this.y = y;
			this.z = z;
		}
		override toString(): string {
			return "(" + this.x + "," + this.y + "," + this.z + ")";
		}
	}

	// <domain-value>: the start and the end of domain
	export class DomainValue extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.withKey(P);
			});
		}
		a: AST.Expr;
		b: AST.Expr;

		constructor(a: AST.Expr, b: AST.Expr) {
			super();
			this.a = a;
			this.b = b;
		}
		override toString(): string {
			return this.a + ":" + this.b;
		}
	}

	// <std-bounds>: the low bound of the exponents of std, and its high bound if written
	export class StdBounds extends AST.Parsed {
		readonly kind = "std bounds";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.b = c.b.map(function (b) {
					return b.withKey(P);
				});
			});
		}
		a: AST.Expr;
		b: Option<AST.Expr>;

		constructor(a: AST.Expr, b: Option<AST.Expr>) {
			super();
			this.a = a;
			this.b = b;
		}
		override toString(): string {
			return this.a + this.b.map((b) => ":" + b).getOrElse("");
		}
	}

	// <amount-and-keyword>
	export class AmountAndKeyword extends AST.Parsed {
		readonly kind = "amount and keyword";
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.a = c.a.withKey(P);
				c.w = c.w.map(function (w) {
					return w.withKey(P);
				});
			});
		}
		a: AST.Captured<AST.Expr>;
		w: Option<AST.Captured<AST.Text>>;

		constructor(a: AST.Captured<AST.Expr>, w: Option<AST.Captured<AST.Text>>) {
			super();
			this.a = a;
			this.w = w;
		}
		override toString(): string {
			return (
				this.a +
				opt(this.w, function (w) {
					return "," + w;
				})
			);
		}
	}

	// <switch-value>
	export class SwitchColor extends AST.Parsed {
		c1: AST.ColorExpr;
		c2: AST.ColorExpr;

		constructor(c1: AST.ColorExpr, c2: AST.ColorExpr) {
			super();
			this.c1 = c1;
			this.c2 = c2;
		}
		override toString(): string {
			return "from (" + this.c1 + ") to (" + this.c2 + ")";
		}
	}

	// <date-range>
	export class DateRange extends AST.Parsed {
		start: AST.Date;
		end: AST.Date;

		constructor(start: AST.Date, end: AST.Date) {
			super();
			this.start = start;
			this.end = end;
		}
		override toString(): string {
			return this.start + " to " + this.end;
		}
	}

	// <date>
	export class Date extends AST.Parsed {
		y: string;
		m: string;
		d: string;
		n: Option<string>;

		constructor(y: string, m: string, d: string, n: Option<string>) {
			super();
			this.y = y;
			this.m = m;
			this.d = d;
			this.n = n;
		}
		override toString(): string {
			return (
				this.y +
				"-" +
				this.m +
				"-" +
				this.d +
				opt(this.n, function (n) {
					return "+" + n;
				})
			);
		}
	}

	// ---- expressions

	// a whole expression: <x-full-of>(C) (<x-full> is one), <whole>(R)
	export class Expr extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.c = c.c.withKey(P);
				c.ab = c.ab.map((x) => ({a: x.a.withKey(P), b: x.b.withKey(P)}));
			});
		}
		readonly kind = "expr";
		c: AST.Terms;
		// (the branches of c ? a : b, each a whole expression (a nested conditional is grouped from the right); none
		// without a conditional)
		ab: Option<{a: AST.Expr; b: AST.Expr}>;

		constructor(c: AST.Terms, ab: Option<{a: AST.Expr; b: AST.Expr}>) {
			super();
			this.c = c;
			this.ab = ab;
		}
		// (for debugging: a conditional in braces)
		override toString(): string {
			return this.ab.isSome() ? "{" + this.c + " ? " + this.ab.get.a + " : " + this.ab.get.b + "}" : String(this.c);
		}
	}

	// the part of a whole expression, terms joined by operators: <x-chain>(T, O) (<x-terms>, <b-terms>, <if-terms>,
	// <calc-chain>), <let-atom>, <x-operand>
	export class Terms extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.first = c.first.withKey(P);
				c.rest = c.rest.map((r) => ({op: r.op, t: r.t.withKey(P)}));
			});
		}
		first: AST.Term;
		rest: List<{op: string; t: AST.Term}>;

		constructor(first: AST.Term, rest: List<{op: string; t: AST.Term}>) {
			super();
			this.first = first;
			this.rest = rest;
		}
		override toString(): string {
			return (
				this.first +
				this.rest
					.map(function (ot) {
						return ot.op + ot.t;
					})
					.mkString("")
			);
		}
	}

	// <x-term>, <b-term>
	export class Term extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.p = c.p.withKey(P);
			});
		}
		pre: List<string>;
		p: AST.PrimaryType;
		post: List<string>;

		constructor(pre: List<string>, p: AST.PrimaryType, post: List<string>) {
			super();
			this.pre = pre;
			this.p = p;
			this.post = post;
		}
		override toString(): string {
			return this.pre.mkString("") + this.p + this.post.mkString("");
		}
	}

	// '(' <x-full> ')', '{' <x-full> '}' (of <x-primary>)
	export class Paren extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.e = c.e.withKey(P);
			});
		}
		readonly kind = "paren";
		e: AST.Expr;

		constructor(e: AST.Expr) {
			super();
			this.e = e;
		}
		override toString(): string {
			return "(" + this.e + ")";
		}
	}

	// <x-name> '(' <x-args> ')', <x-function-args> <whole>(<x-operand>), <x-name> (no arguments): a call of a function, looked up
	// by its name in the table of the functions of the place, Λ.functions
	export class Call extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.args = c.args.map((x) => x.withKey(P));
			});
		}
		readonly kind = "call";
		f: string;
		args: List<AST.Expr>;

		constructor(f: string, args: List<AST.Expr>) {
			super();
			this.f = f;
			this.args = args;
		}
		override toString(): string {
			// (a function without arguments is written without parentheses: pi)
			return this.f + (this.args.isEmpty ? "" : "(" + this.args.mkString(",") + ")");
		}
	}

	// <x-number>
	export class Number extends AST.Parsed {
		readonly kind = "number";
		// (the digits as written, which \pgfmathresult keeps: PgfmathText; after 0x or 0b, the digits of the integer in
		// its radix, hex or bin)
		digits: UserText;
		u: Option<string>;
		exp: Option<string>;
		radix: Option<"hex" | "bin">;

		constructor(digits: UserText, u: Option<string>, exp: Option<string>, radix: Option<"hex" | "bin">) {
			super();
			this.digits = digits;
			this.u = u;
			this.exp = exp;
			this.radix = radix;
		}
		override toString(): string {
			return (
				opt(this.radix, function (r) {
					return r === "hex" ? "0x" : "0b";
				}) +
				this.digits +
				opt(this.u) +
				opt(this.exp, function (e) {
					return "e" + e;
				})
			);
		}
	}

	// '"' <written-first>(<x-quote-text>, '"') '"': a text in quotes, which pgfmath does not evaluate (its value is the
	// text; with a control sequence, a written value expanded once where it is used)
	export class MathQuote extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.t = c.t.withKey(P);
			});
		}
		readonly kind = "quote";
		t: AST.Captured<AST.Text<UserText>>;

		constructor(t: AST.Captured<AST.Text<UserText>>) {
			super();
			this.t = t;
		}
		override toString(): string {
			return '"' + this.t + '"';
		}
	}

	// '{' <comma-list1>(<x-full>) '}' of two items or more: an array of pgfmath
	export class MathArray extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.items = c.items.map((x) => x.withKey(P));
			});
		}
		readonly kind = "array";
		items: List<AST.Expr>;

		constructor(items: List<AST.Expr>) {
			super();
			this.items = items;
		}
		override toString(): string {
			return "{" + this.items.mkString(",") + "}";
		}
	}

	// <x-indexed>(P): the item of the indices is, one after the other, of the array of the primary p
	export class Index extends AST.Parsed {
		override withKey(P: string): this {
			return copied(this, function (c) {
				c.p = c.p.withKey(P);
				c.is = c.is.map((x) => x.withKey(P));
			});
		}
		readonly kind = "index";
		p: AST.PrimaryType;
		is: List<AST.Expr>;

		constructor(p: AST.PrimaryType, is: List<AST.Expr>) {
			super();
			this.p = p;
			this.is = is;
		}
		override toString(): string {
			return (
				this.p +
				this.is
					.toArray()
					.map((i) => "[" + i + "]")
					.join("")
			);
		}
	}

	// ---- names, written values and tokens

	// <node-name>, <path-name>, <graph-name>, the name of <anchor-place>
	export class Name extends AST.Parsed {
		readonly kind = "name";
		parts: List<NameText>;

		constructor(parts: List<NameText>) {
			super();
			this.parts = parts;
		}
		override toString(): string {
			return this.parts.mkString("");
		}
	}

	/**
	 * A rule of the grammar (a rule with arguments is one rule for each list of arguments, as memoArg makes it), which
	 * reads a T.
	 */
	export type Rule<out T = unknown> = () => Parser<T>;

	// <capture>(R, X): a written value with control sequences that the rule R of its place did not read; it is
	// expanded and read by R where it is used (ReadAt), which gives a T. key is the key whose value holds it (None in the
	// grammar; Some(P) from TryReadKeyValue: WithKey)
	export class WrittenValue<out T = unknown> {
		// the kind of the value among the values (AST.Parsed)
		readonly reading = "written";
		t: AST.Tokens;
		rule: AST.Rule<T>;
		key: Option<string>;

		constructor(t: AST.Tokens, rule: AST.Rule<T>, key: Option<string>) {
			this.t = t;
			this.rule = rule;
			this.key = key;
		}
		/** WithKey(x, P) of a written value: it holds the key P, unless it holds a key already. */
		withKey(P: string): this {
			return this.key.isSome()
				? this
				: copied(this, function (c) {
						c.key = new Option.Some(P);
					});
		}
		/** KeptText(v, text) of a written value: its text as written, expanded where the name is expanded. */
		keptText(_text: (x: T) => UserText): UserText {
			return this.t.writtenText();
		}
		toString(): string {
			return this.t.writtenText();
		}
	}

	// <whole-macro>(R, P): a macro written alone at its place P (and the whole value of a key: TryReadKeyValue), expanded once
	// and read by R where it is used (ReadWholeMacro), which gives a T (or a written value or a whole macro of it, for the
	// whole value of a key); key as in WrittenValue
	export class WholeMacro<out T = unknown> {
		// the kind of the value among the values (AST.Parsed)
		readonly reading = "whole";
		name: string;
		rule: AST.Rule<T>;
		key: Option<string>;
		// (the whole value of a key, which TryReadKeyValue makes, or the place P of <whole-macro>: "list" after in of
		// \foreach, where no call with arguments is written, "place" elsewhere; its maker tells it)
		place: "place" | "whole value" | "list";

		constructor(name: string, rule: AST.Rule<T>, key: Option<string>, place: "place" | "whole value" | "list") {
			this.name = name;
			this.rule = rule;
			this.key = key;
			this.place = place;
		}
		/** WithKey(x, P) of a whole macro, as that of a written value. */
		withKey(P: string): this {
			return this.key.isSome()
				? this
				: copied(this, function (c) {
						c.key = new Option.Some(P);
					});
		}
		call(): AST.MacroCall<T> | undefined {
			return undefined;
		}
		/** The text after the name, which the arguments are read from (ReadCall): none for a macro written alone. */
		argumentText(): AST.SourceSpan | undefined {
			return undefined;
		}
		/** The open call where the reading stopped: itself for an open call (OpenCall), none for another. */
		stoppedCall(): AST.OpenCall | undefined {
			return undefined;
		}
		/** KeptText(v, text) of a whole macro: the macro as written, expanded where the name is expanded. */
		keptText(_text: (x: T) => UserText): UserText {
			return UserText.of(this.name);
		}
		toString(): string {
			return this.name;
		}
	}

	/**
	 * A value read before, for a later step that uses it (ReadOperand of section 20, which alone makes one: the steps of
	 * a coordinate, ReadCsValue; the controls of a curved to): the tree read, no result computed. No state keeps one.
	 */
	export class ReadValue<out T = unknown> {
		// the kind of the value among the values (AST.Parsed)
		readonly reading = "read";
		// the value read (a field not named value: value is the method Eval of the values read where they are used)
		readonly x: T;

		constructor(x: T) {
			this.x = x;
		}
		/** WithKey(x, P): the value is read already, so no part of it is read by a rule of a key. */
		withKey(): this {
			return this;
		}
		/** A value read already did not stop. */
		stoppedCall(): AST.OpenCall | undefined {
			return undefined;
		}
		toString(): string {
			return String(this.x);
		}
	}

	/**
	 * A delimited value beginning with a macro (<coord-call>). Its definition decides how much of the tail is an
	 * argument: a call that takes the whole tail is read as its value; another is the value as written (t), read by the
	 * rule of its parts (part), a written value made where it is chosen (written), which holds the key of the call (key
	 * is held once, by the call).
	 */
	export class MacroCall<out T = unknown> extends AST.WholeMacro<T> {
		tail: AST.Tokens;
		t: AST.Tokens;
		part: AST.Rule<T>;

		constructor(name: string, rule: AST.Rule<T>, tail: AST.Tokens, t: AST.Tokens, part: AST.Rule<T>) {
			super(name, rule, Option.empty, "place");
			this.tail = tail;
			this.t = t;
			this.part = part;
		}
		/** The value as written, read by the rule of its parts where the call does not take the whole tail. */
		written(): AST.WrittenValue<T> {
			return new AST.WrittenValue(this.t, this.part, this.key);
		}
		override call(): this {
			return this;
		}
		override argumentText(): AST.SourceSpan {
			return this.tail.span;
		}
		override toString(): string {
			return this.t.writtenText();
		}
	}

	/**
	 * A macro written at an open place (<open-call>: the start of an element of a path, a coordinate, a statement, the
	 * whole value of a key), where its definition decides how much of the text after it is an argument. The reading
	 * stopped there and holds the text after the name to the end of the reading, restRange: where the value is used,
	 * ReadCall reads the arguments from it, ReadWholeMacro reads the value by the rule of the place, and each level
	 * around reads the text after the arguments by its own rule (OpenRest). site is the index of the name in the input,
	 * and readRange the whole text that the reading where it stopped reads (in the value of a key, the value: its
	 * errors); the reader gives both, as the span of a text.
	 */
	export class OpenCall<out T = unknown> extends AST.WholeMacro<T> {
		readonly site: number;
		readonly restRange: AST.SourceSpan;
		readonly readRange: AST.SourceSpan;

		constructor(
			name: string,
			site: number,
			rest: AST.SourceSpan,
			rule: AST.Rule<T>,
			place: "place" | "whole value",
			readRange: AST.SourceSpan
		) {
			super(name, rule, Option.empty, place);
			this.site = site;
			this.restRange = rest;
			this.readRange = readRange;
		}
		/** The text after the name, from which the arguments are read. */
		get rest(): UserText {
			return writtenTextOf({span: this.restRange});
		}
		override argumentText(): AST.SourceSpan {
			return this.restRange;
		}
		override stoppedCall(): AST.OpenCall {
			return this;
		}
		/** The call as written with the text after it, to the end of the reading where it stopped. */
		get span(): AST.SourceSpan {
			return this.restRange.input.span(this.site, this.restRange.end);
		}
		override toString(): string {
			return this.span.text;
		}
	}

	// <param>
	export class Param extends AST.Parsed {
		n: string;

		constructor(n: string) {
			super();
			this.n = n;
		}
		override toString(): string {
			return "#" + this.n;
		}
	}

	// <tex-text>, <quote-text>, <fe-item>(S), <matrix-cell>
	/** Where a text was read: the input and the range of it in the input. */
	export type SourceSpan = InputSpan;

	/**
	 * WrittenText(t): the text of a value t that keeps where it was read (a text of tokens, AST.Tokens, and the list of
	 * \foreach, AST.ForeachItems), as it is written there, never its items written back.
	 */
	/** @spec WrittenText */
	export function writtenTextOf(t: {readonly span: AST.SourceSpan}): UserText {
		/** @branch WrittenText[run] */
		return UserText.of(t.span.text);
	}

	export class Tokens extends AST.Parsed {
		items: List<AST.TokenType>;
		// where the text is in the input: the evaluation reads the text as it is written (WrittenText), never the
		// items written back
		span: AST.SourceSpan;

		constructor(items: List<AST.TokenType>, span: AST.SourceSpan) {
			super();
			this.items = items;
			this.span = span;
		}
		/** WrittenText(t): the TeX code of the text as it is written in the input, never its items written back. */
		writtenText(): UserText {
			return writtenTextOf(this);
		}
		asCode(): AST.Text<UserText> {
			return new AST.Text<UserText>(this.span);
		}
		override toString(): string {
			return this.items.mkString("");
		}
	}

	export namespace Token {
		// '{' … '}'
		export class Group extends AST.Parsed {
			tokens: AST.Tokens;

			constructor(tokens: AST.Tokens) {
				super();
				this.tokens = tokens;
			}
			override toString(): string {
				return "{" + this.tokens + "}";
			}
		}

		// \verb|…|
		export class Verb extends AST.Parsed {
			text: string;

			constructor(text: string) {
				super();
				this.text = text;
			}
			override toString(): string {
				return this.text;
			}
		}
	}
}

/**
 * The value of a key that is omitted (Missing of the specification, section 22; not the empty text AST.Text("")): an
 * AST.Missing, which is told by its kind (isMissing).
 */
export const NOVALUE: AST.Missing = new AST.Missing();
export type NoValue = AST.Missing;

/**
 * Whether the value x is Missing (x = Missing of the specification): its kind. The one test of Missing alone; a switch
 * over all the kinds of a value has its case "missing".
 */
export function isMissing<T extends {readonly kind: string}>(x: T | NoValue): x is NoValue {
	return x.kind === "missing";
}
