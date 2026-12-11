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
 *    tex/generic/pgf/modules/pgfmoduleshapes.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *    tex/generic/pgf/basiclayer/pgfcoretransformations.code.tex
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.multipart.code.tex
 *      (Copyright (c) Till Tantau and Mark Wibrow)
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.callouts.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryshapes.callouts.code.tex
 *      (Copyright (c) Mark Wibrow)
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the values of the keys that the shapes read, kept as they are
 *    written in one table of the local state, the effects of their keys, outer sep=auto, and their conversion where a
 *    shape reads them; the keys of the multipart shapes, with rectangle split part fill turning on the custom fill;
 *    the sizes and the pointer of the callouts, an absolute pointer as the point of the picture where its key is used.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The keys that the shapes read (section 28 of docs/tikz_language_specification.html, ShapeKeys): Λ.shapeKeys, a table
// of values by names (ValueTable, section 22) made from their declarations (SHAPE_KEY_DECLARATIONS) with the rows of
// the types of their values; the effects of the keys (and of outer sep); and the reader that a shape gets, which
// converts a value by the row of its item when the shape reads it.

import type {KeyRows} from "../../../input/tikz/TikzParser.js";
import {constantSpan} from "../../../input/tikz/TexInput.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {illegalState, notRight} from "../../../core/tikz/TikzError.js";
import {AST, isMissing} from "../../../input/tikz/TikzNodes.js";
import {
	CORNER_NAMES,
	DIRECTION_WORDS,
	NUMBER_PART_NAMES,
	SHAPE_ITEM_KEYS,
	SHAPE_KEY_NAMES,
	isShapeSettingKey,
	shapeKeyDeclaration,
	shapeKeysTurnedOn,
	shapeKeyRole,
	shapeKeyTarget,
	shapePassOnDeclaration,
	shapePassOnType
} from "../../../util/tikz/ShapeKeyDeclarations.js";
import type {
	CornerName,
	CornerWord,
	DirectionWord,
	ShapeItem,
	ShapeItemKey,
	ShapeItemKeyOf,
	ShapeKeyDeclarationOf,
	ShapeKeyInitial,
	ShapeKeyType,
	ShapeKeyTypeOf,
	ShapePassOnDeclarationOf,
	ShapePassOnKey,
	ShapePassOnType,
	Side,
	StarPointBy
} from "../../../util/tikz/ShapeKeyDeclarations.js";
import {Made} from "../Macros.js";
import {nextInteger, rnd, setSeed} from "./Values.js";
import {augment} from "./Kinds.js";
import {Degrees, TikzUtil} from "../../../util/tikz/TikzUtil.js";
import type {AngleValue, Env} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import type {KeyArgOf, KeyEffect, KeyEffectOf} from "../Keys.js";
import {measureMap, shapeOf} from "../NodeShapes.js";
import type {
	NodeBoxes,
	NodeShape,
	PointerSize as PointerSizeValue,
	ShapeInput,
	ShapeMeasure,
	ShapeKeys,
	ShapeKeyValue,
	ShapeKeyValues
} from "../NodeShapes.js";
import {Shapes} from "../shapes/ShapeTable.js";
import {scanPoint} from "./Coordinates.js";
import {Read, readAngle, withReadValue} from "../Read.js";
import {keyText} from "../Repositories.js";
import type {KeyText} from "../Repositories.js";
import {ValueTable} from "../ValueTables.js";
import type {TableRow, TableValues} from "../ValueTables.js";

/** The written value of the key of the name N, as its row reads it. */
type ShapeKeyWritten<N extends ShapeItemKey> = KeyArgOf<KeyRows[`/pgf/${N}`]>;

/**
 * The value of an outer separation: the written value of its key, and whether outer sep=auto is in force on it (which
 * leaves the written value: TikZ keeps auto apart from the value, as the code \pgf@outer@adjust@hook that a node runs,
 * pgfmoduleshapes.code.tex 901-913).
 */
interface OuterSepValue {
	readonly value: ShapeKeyWritten<"outer xsep">;
	readonly auto: boolean;
}

/**
 * What an item of each type is (TableItemSpec): the written value of its key, the value of the item (the written value,
 * with auto for an outer separation), and the value that a shape reads (ShapeKeyValues).
 */
type ShapeTypeItems = {
	"length": TypeItem<"length", "inner xsep", ShapeKeyWritten<"inner xsep">>;
	"number": TypeItem<"number", "shape aspect", ShapeKeyWritten<"shape aspect">>;
	"angle": TypeItem<"angle", "shape border rotate", AngleValue>;
	"arc end": TypeItem<"arc end", "rounded rectangle west arc", ShapeKeyWritten<"rounded rectangle west arc">>;
	"outer sep": TypeItem<"outer sep", "outer xsep", OuterSepValue>;
	"boolean": TypeItem<"boolean", "trapezium stretches", ShapeKeyWritten<"trapezium stretches">>;
	"color": TypeItem<"color", "cylinder end fill", ShapeKeyWritten<"cylinder end fill">>;
	"star point": TypeItem<"star point", "star point ratio", StarPointValue> & {role: StarPointBy};
	"corners": TypeItem<"corners", "chamfered rectangle corners", ShapeKeyWritten<"chamfered rectangle corners">>;
	"seed": TypeItem<"seed", "random starburst", ShapeKeyWritten<"random starburst">>;
	"directions": TypeItem<"directions", "signal to", ShapeKeyWritten<"signal to">>;
	"tape bend": TypeItem<"tape bend", "tape bend top", ShapeKeyWritten<"tape bend top">>;
	"arrow length": TypeItem<"arrow length", "arrow box north arrow", ShapeKeyWritten<"arrow box north arrow">>;
	"pointer size": TypeItem<"pointer size", "callout pointer start size", ShapeKeyWritten<"callout pointer start size">>;
	"callout pointer": TypeItem<"callout pointer", "callout relative pointer", CalloutPointerValue>;
	"part count": TypeItem<"part count", "rectangle split parts", ShapeKeyWritten<"rectangle split parts">>;
	"part aligns": TypeItem<"part aligns", "rectangle split part align", ShapeKeyWritten<"rectangle split part align">>;
	"part fills": TypeItem<"part fills", "rectangle split part fill", ShapeKeyWritten<"rectangle split part fill">>;
};

/** The value of the outer points of a star: the written value of the key that set it last, a ratio or a height. */
interface StarPointValue {
	readonly by: StarPointBy;
	readonly value: ShapeKeyWritten<"star point ratio">;
}

/**
 * The value of the pointer of a callout: the written coordinate of callout relative pointer, read where the shape reads
 * it, or the point of the picture that callout absolute pointer found where it was used.
 */
type CalloutPointerValue =
	| {readonly by: "relative"; readonly value: ShapeKeyWritten<"callout relative pointer">}
	| {readonly by: "absolute"; readonly point: Point};

/**
 * What an item of the type T is, as the key N of that type says, with the value V and the value that a shape reads of
 * the type (ShapeKeyValues).
 */
type TypeItem<T extends ShapeKeyType, N extends ShapeItemKey, V> = {
	initial: ShapeKeyInitial<ShapeItemKey>;
	written: ShapeKeyWritten<N>;
	value: V;
	converted: ShapeKeyValues[T];
};

/**
 * What the item F of Λ.shapeKeys is: that of the type of its key, with the initial text, the written value and the
 * words of its key.
 */
type ShapeItems = {
	[F in ShapeItem]: {
		initial: ShapeKeyInitial<ShapeItemKeyOf<F>>;
		written: ShapeKeyWritten<ShapeItemKeyOf<F>>;
		value: ShapeTypeItems[ShapeKeyTypeOf<ShapeItemKeyOf<F>>]["value"];
		converted: ShapeKeyValue<F>;
	} & RoleField<ShapeKeyTypeOf<ShapeItemKeyOf<F>>>;
};

/** The roles of a written value in an item of the type T (that of a key that sets the item of another key), if any. */
type RoleField<T extends ShapeKeyType> = ShapeTypeItems[T] extends {role: infer R} ? {role: R} : {};

/** The context of a use of Λ.shapeKeys: whether the code of outer sep=auto runs first (adjust: OuterSep). */
interface ShapeReading {
	readonly adjust: boolean;
}

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		// PointerSize(s) of each kind of the size of the pointer of a cloud callout
		interface PointerFactor {
			pointerSize(context: DrawingContext): PointerSizeValue;
		}
		interface PointerSize {
			pointerSize(context: DrawingContext): PointerSizeValue;
		}
	}
}

declare module "../Env.js" {
	interface Env {
		// Λ.shapeKeys: the values of the keys that the shapes read (SHAPE_KEY_DECLARATIONS), a table of values by names
		// (SHAPE_KEYS) that only SetTableValue replaces
		shapeKeys: TableValues<ShapeItems>;
	}
}

/**
 * OuterSep(s, auto, u, adjust): an outer separation of the value s, auto for outer sep=auto; with adjust (the shape of
 * a node, whose code runs the code of auto first: \pgfmultipartnode, pgfmoduleshapes.code.tex 47), auto is half the
 * line width of a drawn node in the canvas, divided by the length of the unit vector u in the transformation of the
 * node, and 0 for a node not drawn (\pgf@outer@adjust@hook and \pgftransformationadjustments: pgfmoduleshapes.code.tex
 * 901-915, pgfcoretransformations.code.tex 654-675, tikz.code.tex 2447-2456); otherwise it is the value.
 */
/** @spec OuterSep */
function outerSep(
	context: DrawingContext,
	s: OuterSepValue["value"],
	auto: boolean,
	u: Point,
	adjust: boolean
): number {
	/** @branch OuterSep[run] */
	if (!auto || !adjust) {
		/** @branch OuterSep[if not auto or not adjust] */
		return Read.length(context, s);
	}
	if (!context.env.modes.has("draw")) {
		/** @branch OuterSep[if draw ∉ Λ.modes] */
		return 0;
	}
	return (0.5 * context.env.lw) / Geometry.len(Geometry.applyLinear(context.env.T, u));
}

/** The unit vectors of the axes of the outer separations. */
const AXES = {x: {x: 1, y: 0}, y: {x: 0, y: 1}} as const;

/** The row of an item of the type T, without its key and its initial text (TableRow). */
type ShapeTypeRow<T extends ShapeKeyType> = Omit<TableRow<ShapeTypeItems[T], ShapeReading>, "key" | "initial">;

/**
 * SHAPE_KEY_TYPES: for each type of the keys (SHAPE_KEY_DECLARATIONS), the row of an item of a declaration of that type:
 * the value of the item that a written value of its key gives, and its conversion, done where a shape reads it
 * (ShapeKeys; section 38, issue-kept-value-timing): a length, a number, the word of an arc end, an outer separation
 * (the written value without auto, converted by OuterSep on the axis of its declaration, with the adjust of the use),
 * a boolean, a color, and the outer points of a star (a ratio by its own key, or a height by the key of the height:
 * the role of the value, as the key of PGF that set it last decides, pgflibraryshapes.geometric.code.tex 359-371),
 * the number of the parts of a rectangle split (PartCount, with the full name P of its key), the alignments and the
 * fills of its parts (a color, or none for no fill), the size of the pointer of a cloud callout (PointerSize), and the
 * pointer of a callout (a vector of a relative pointer, or the point of the picture of an absolute pointer). A type
 * without its row is an error of the types.
 */
const SHAPE_KEY_TYPES: {[T in ShapeKeyType]: (d: ShapeKeyDeclarationOf<T>, P: string) => ShapeTypeRow<T>} = {
	"length": () => ({value: (w) => w, convert: (c, v) => Read.length(c, v)}),
	"number": () => ({value: (w) => w, convert: (c, v) => Read.number(c, v)}),
	// (the initial of an angle is TikZJax's own, x° of the number x of degrees of its text, x degrees in any trig format;
	// a written value is read in the unit of trig format: ReadAngle)
	"angle": () => ({
		value: (w) => w,
		initialValue: (t) => Degrees.of(Number(t)),
		convert: (c, v) => readAngle(c, v)
	}),
	"arc end": () => ({value: (w) => w, convert: (c, v) => Read.word(c, v)}),
	"outer sep": (d) => ({
		value: (w) => ({value: w, auto: false}),
		convert: (c, v, how) => outerSep(c, v.value, v.auto, AXES[d.axis], how.adjust)
	}),
	"boolean": () => ({value: (w) => w, convert: (c, v) => Read.bool(c, v)}),
	"color": () => ({value: (w) => w, convert: (c, v) => Read.color(c, v)}),
	"star point": () => ({
		value: (w, role = "ratio") => ({by: role, value: w}),
		convert: (c, v) =>
			v.by === "ratio" ? {by: v.by, value: Read.number(c, v.value)} : {by: v.by, value: Read.length(c, v.value)}
	}),
	"corners": () => ({value: (w) => w, convert: (c, v) => withReadValue(c, v, chamferedCorners)}),
	"seed": () => ({
		value: (w) => w,
		convert: (c, v) =>
			withReadValue(c, v, function (x) {
				if (isMissing(x)) {
					// (a key of a seed used without a value takes the text drawn where it is used: DRAWN_VALUES)
					throw illegalState("a seed without a value is drawn where its key is used");
				}
				return Math.trunc(Read.number(c, x));
			})
	}),
	"directions": () => ({value: (w) => w, convert: (c, v) => withReadValue(c, v, signalDirections)}),
	"tape bend": () => ({value: (w) => w, convert: (c, v) => Read.word(c, v)}),
	"arrow length": () => ({
		value: (w) => w,
		convert: (c, v) =>
			withReadValue(c, v, (a) => ({
				length: Read.length(c, a.length),
				fromCenter: a.from.isSome() && a.from.get.text === "center"
			}))
	}),
	"pointer size": () => ({value: (w) => w, convert: (c, v) => withReadValue(c, v, (s) => s.pointerSize(c))}),
	// (a relative pointer is read as the points of the path, + from the saved position, without the transformation: a
	// vector in the coordinates of the shape, pgflibraryshapes.callouts.code.tex 50-54, tikzlibraryshapes.callouts.code.tex
	// 30-32; an absolute pointer is the point that its key found)
	"callout pointer": () => ({
		value: (w) => ({by: "relative", value: w}),
		convert: (c, v) =>
			v.by === "relative"
				? {by: v.by, vector: withReadValue(c, v.value, (ce) => scanPoint(c, ce, c.pathEnv.S))}
				: {by: v.by, point: v.point}
	}),
	"part count": (d, P) => ({value: (w) => w, convert: (c, v) => partCount(c, P, v)}),
	"part aligns": () => ({
		value: (w) => w,
		convert: (c, v) => withReadValue(c, v, (x) => x.items.toArray().map((a) => a.text))
	}),
	"part fills": () => ({
		value: (w) => w,
		convert: (c, v) => withReadValue(c, v, (x) => x.items.toArray().map((f) => Read.paint(c, f)))
	})
};

// PointerSize(s): the size of the pointer of a cloud callout that the value s gives (\pgf@lib@callout@setpointersize,
// pgflibraryshapes.callouts.code.tex 781-805): the factor before of callout, or the sizes x and y split by and (those
// of the manual: section 38, issue-cloud-callout-pointer), or one length for both
augment(AST.PointerFactor, {
	pointerSize: function (c) {
		return {by: "callout", factor: Read.number(c, this.factor)};
	}
});

augment(AST.PointerSize, {
	pointerSize: function (c) {
		var x = Read.length(c, this.x);
		return {by: "size", size: {x: x, y: this.y.isSome() ? Read.length(c, this.y.get) : x}};
	}
});

/**
 * PartCount(P, v): the number of the parts of a rectangle split that the value v of the key P gives, a whole number
 * (\pgfmathsetcount truncates it, pgflibraryshapes.multipart.code.tex 548) from 1 to 20, the range of the manual
 * (another number is not right: section 38, issue-rectangle-split-parts).
 */
function partCount(c: DrawingContext, P: string, v: ShapeKeyWritten<"rectangle split parts">): number {
	var n = Math.trunc(Read.number(c, v));
	if (n < 1 || n > NUMBER_PART_NAMES.length) {
		throw notRight(P, TikzUtil.num(n));
	}
	return n;
}

/**
 * The corners that a value of the type corners chamfers: all four with chamfer all, else those that it names (chamfer
 * none names none: pgflibraryshapes.misc.code.tex 486-544).
 */
function chamferedCorners(v: AST.Items<AST.Text<CornerWord>>): ReadonlySet<CornerName> {
	var words = v.items.toArray().map((x) => x.text);
	return new Set(CORNER_NAMES.filter((n) => words.includes("chamfer all") || words.includes(n)));
}

/**
 * The directions of a signal that a value of the type directions names: its first and its second direction (the first
 * again without and), none when the first is nowhere, and without a second that is nowhere
 * (pgflibraryshapes.symbols.code.tex 1426-1474).
 */
function signalDirections(v: AST.Items<AST.Text<DirectionWord>>): readonly Side[] {
	var [a, b = a] = v.items.toArray().map((x) => DIRECTION_WORDS[x.text]);
	return a === "nowhere" ? [] : [a!, b!].filter((d): d is Side => d !== "nowhere");
}

/**
 * DRAWN_VALUES: for a type whose key may be used without a value, the text that the key takes then, made where it is
 * used; the key is used again with that text, which sets its item and its text as a written value would (a seed: the
 * next integer of the random numbers, NextInteger of section 23; \pgfmathgeneratepseudorandomnumber and \pgfkeyslet of
 * random starburst, pgflibraryshapes.symbols.code.tex 101-111).
 */
const DRAWN_VALUES: {readonly [T in ShapeKeyType]?: (c: DrawingContext) => Made<AST.Expr>} = {
	"seed": (c) => Made.number(nextInteger(c))
};

/** The row of the type t for the declaration d of that type (SHAPE_KEY_TYPES). */
function typeRow<T extends ShapeKeyType>(t: T, d: ShapeKeyDeclarationOf<T>, P: string): ShapeTypeRow<T> {
	return SHAPE_KEY_TYPES[t](d, P);
}

/**
 * SHAPE_KEYS: Λ.shapeKeys, the table of values by names of the keys of the items (SHAPE_KEY_DECLARATIONS), each with
 * the row of the type of its key (the rows follow the declarations: each item has the row of the type of its key).
 */
const SHAPE_KEYS = new ValueTable<ShapeItems, ShapeReading>(
	{
		get: (env) => env.shapeKeys,
		set: function (env, t) {
			env.shapeKeys = t;
		}
	},
	Object.fromEntries(
		SHAPE_ITEM_KEYS.map(function (n) {
			var d = shapeKeyDeclaration(n);
			return [TikzUtil.tableItem(n), {key: `/pgf/${n}`, initial: d.initial, ...typeRow(d.type, d, `/pgf/${n}`)}];
		})
	) as {[F in ShapeItem]: TableRow<ShapeItems[F], ShapeReading>}
);

/**
 * ShapeKeys(adjust) of the specification (the table of the keys of the shapes, section 28): the values of the keys
 * that a shape reads, by their items of Λ.shapeKeys, each converted by its row in the state env (the current Λ for a
 * node) when the shape reads it (TableValue), as a shape of PGF reads \pgfkeysvalueof{/pgf/…} while it is made.
 */
export function shapeKeys(context: DrawingContext, env: Env, adjust: boolean): ShapeKeys {
	var how: ShapeReading = {adjust: adjust};
	return {
		get: function <F extends ShapeItem>(f: F): ShapeKeyValue<F> {
			return SHAPE_KEYS.read(context, env, f, how);
		}
	};
}

/**
 * Shape(s, boxes, adjust): the shape of the name s for the boxes of the parts: the declaration of the name makes it
 * from the boxes (the shape records them for PlacedParts), the keys that it reads (ShapeKeys, in the current Λ), the
 * line width, 1ex and 1em of the current font and the radius of the rounded corners, in its two stages (ShapeMeasure of
 * section 28, each plan of the declaration made into the dimensions by ShapeOf):
 * the shape of a node (adjust: the code of outer sep=auto runs first, as \pgfmultipartnode runs it,
 * pgfmoduleshapes.code.tex 39-53), of a node of an intersection, and of shape backgrounds (the empty box of the text,
 * and without adjust: the library runs the code of the shape alone, pgflibrarydecorations.shapes.code.tex 185).
 */
/** @spec Shape */
export function nodeShape(
	context: DrawingContext,
	shape: string,
	boxes: NodeBoxes,
	adjust: boolean
): ShapeMeasure<NodeShape> {
	/** @branch Shape[run] */
	var env = context.env;
	var font = env.fontMetrics();
	var input: ShapeInput = {
		boxes: boxes,
		keys: shapeKeys(context, env, adjust),
		lw: env.lw,
		ex: font.ex,
		em: font.em,
		rc: env.rc,
		// (in a group: the seed is local to it, and the numbers drawn set the state of the page: SetSeed, rnd)
		random: (seed, n) =>
			context.group(function () {
				setSeed(context, seed);
				return Array.from({length: n}, () => rnd(context));
			})
	};
	return measureMap(Shapes.get(shape)(input), (plan) => shapeOf(boxes, plan));
}

// The effects of the keys that the shapes read (SHAPE_KEY_DECLARATIONS), keys of /pgf/ that /tikz/ reaches through its
// unknown keys: a key that sets an item sets it to the value that its written value gives (SetTableValue; a key of an
// item keeps the text of its value too, as a built-in key with a value: KeyTable.builtinValueKeys), and a key that
// gives its value to others uses each of them with the value as the value of an item n={v} (Keys.passOn, by ItemValue:
// the texts of their values change too, as a style of TikZ gives {#1} to them: pgfmoduleshapes.code.tex 890, 896), or with the part of its place
// (ApplyKey with the text of the part, as PGF gives ##1 and ##2 to them: pgflibraryshapes.geometric.code.tex
// 2345-2357; without and, the one part to each of them).
/**
 * PASS_ON_EFFECTS: the effect of a key that gives its value to the keys of the names ms, for each type of such keys
 * (the rows of the grammar of the types are SHAPE_KEY_RULES of the parser, in the same form). A type without its effect
 * is an error of the types.
 */
const PASS_ON_EFFECTS: {
	[T in ShapePassOnType]: (d: ShapePassOnDeclarationOf<T>) => KeyEffectOf<`/pgf/${ShapePassOnKey}`>;
} = {
	"pass on": (d) =>
		function (c, v, V) {
			Keys.passOn(
				c,
				V,
				d.keys.map((m) => `/pgf/${m}`)
			);
		},
	// (the row of the type pass on parts reads the parts)
	"pass on parts": function (d) {
		var passParts: KeyEffect<KeyArgOf<KeyRows["/pgf/kite vertex angles"]>> = function (c, v) {
			withReadValue(c, v, function (parts) {
				var ps = parts.items.toArray();
				d.keys.forEach(function (m, k) {
					Keys.applyKey(c, `/pgf/${m}`, keyText((ps[k] ?? ps[0]!).span));
				});
			});
		};
		return passParts as KeyEffect<unknown>;
	},
	// (the row of the type pass on named parts reads the names and the texts of their values: each key first gets the
	// text 0pt, read by its own row as a written value, then a name without a value takes the value before it, 0pt for
	// the first: \pgf@lib@arrowbox@extend, pgflibraryshapes.arrows.code.tex 1089-1127)
	"pass on named parts": function (d) {
		var passNamed: KeyEffect<KeyArgOf<KeyRows["/pgf/arrow box arrows"]>> = function (c, v) {
			withReadValue(c, v, function (parts) {
				var zero = keyText(constantSpan("0pt"));
				d.keys.forEach((m) => Keys.applyKey(c, `/pgf/${m}`, zero));
				var last: KeyText = zero;
				parts.items.foreach(function (part) {
					last = part.value.isSome() ? keyText(part.value.get.span) : last;
					Keys.applyKey(c, `/pgf/${d.keys[d.names.indexOf(part.name.text)]}`, last);
				});
			});
		};
		return passNamed as KeyEffect<unknown>;
	}
};

SHAPE_KEY_NAMES.forEach(function (n) {
	if (isShapeSettingKey(n)) {
		// (the row of the key reads the written value of the item that it sets, in the role of the key:
		// SHAPE_KEY_DECLARATIONS; a key of a type of DRAWN_VALUES used without a value is used again with the value drawn)
		// (the key sets its item, then turns on the boolean keys of its declaration, if any: rectangle split part fill
		// sets its list and \ifpgfrectanglesplitusecustomfill, pgflibraryshapes.multipart.code.tex 503)
		const d = shapeKeyDeclaration(shapeKeyTarget(n));
		var setItem = SHAPE_KEYS.setter(TikzUtil.tableItem(shapeKeyTarget(n)), shapeKeyRole(n)) as (
			c: DrawingContext,
			v: unknown
		) => void;
		const turnsOn = shapeKeysTurnedOn(shapeKeyTarget(n));
		const set: KeyEffect<unknown> = function (c, v) {
			setItem(c, v);
			turnsOn.forEach((k) => Keys.applyKey(c, `/pgf/${k}`, keyText(constantSpan("true"))));
		};
		const drawn = DRAWN_VALUES[d.type];
		Keys.define(
			`/pgf/${n}`,
			drawn === undefined
				? set
				: function (c, v, V) {
						if (isMissing(V)) {
							Keys.applyKey(c, `/pgf/${n}`, drawn(c));
						} else {
							set(c, v, V);
						}
					}
		);
	} else {
		Keys.define(`/pgf/${n}`, PASS_ON_EFFECTS[shapePassOnType(n)](shapePassOnDeclaration(n) as never));
	}
});

// (rectangle split allocate boxes reads its number and does nothing more: TikZJax has a box for each part that a text
// has, and PGF allocates the boxes of 20 parts when the library is loaded, pgflibraryshapes.multipart.code.tex 442-453,
// 506, 544)
Keys.define("/pgf/rectangle split allocate boxes", function (c, v) {
	Read.number(c, v);
});

// (callout absolute pointer sets the item of the pointer to the point of the picture where the key is used: the point is
// read as the points of the path, + from the saved position, and put through the transformation of then, as TikZ makes
// a coordinate node there, which a shape finds back where it is placed: \tikz@scan@one@point and
// \pgf@lib@callout@makeabsolutepointer, tikzlibraryshapes.callouts.code.tex 12-28, pgflibraryshapes.callouts.code.tex
// 43-49. The node of TikZ is global, the item is local: section 38, issue-callout-absolute-pointer-scope)
Keys.define("/pgf/callout absolute pointer", function (c, v) {
	var q = withReadValue(c, v, (ce) => scanPoint(c, ce, c.pathEnv.S));
	SHAPE_KEYS.set(c, "calloutRelativePointer", {by: "absolute", point: Geometry.apply(c.env.T, q)});
});

// (outer sep=auto puts auto on both outer separations, which leaves their values, and another value is given to both
// sides, which comes after an auto before it: section 38, issue-outer-sep-auto; the word auto as it is written, as TikZ
// compares #1 by \ifx: \pgf@handle@outer@sep, pgfmoduleshapes.code.tex 893, 901-913)
Keys.define("/pgf/outer sep", function (c, v, V) {
	if (Read.text(c, v) === "auto") {
		SHAPE_KEYS.set(c, "outerXsep", {...SHAPE_KEYS.value(c.env, "outerXsep"), auto: true});
		SHAPE_KEYS.set(c, "outerYsep", {...SHAPE_KEYS.value(c.env, "outerYsep"), auto: true});
	} else {
		Keys.passOn(c, V, ["/pgf/outer xsep", "/pgf/outer ysep"]);
	}
});
