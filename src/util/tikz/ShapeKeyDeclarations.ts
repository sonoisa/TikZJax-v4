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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.geometric.code.tex
 *      (Copyright (c) Till Tantau and Mark Wibrow)
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.misc.code.tex
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.symbols.code.tex
 *      (Copyright (c) Till Tantau and Mark Wibrow)
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.arrows.code.tex
 *      (Copyright (c) Till Tantau and Mark Wibrow)
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.multipart.code.tex
 *      (Copyright (c) Till Tantau and Mark Wibrow)
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.callouts.code.tex
 *      (Copyright (c) Mark Wibrow)
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the declarations of the keys that the shapes read (their names,
 *    the types and the initial values of their values, and the keys that give their values to others), written as one
 *    table that the grammar and the evaluation both read.
 *  This is a modified version and is not the original PGF/TikZ.
 */

import type {TableItem} from "./TikzUtil.js";

// The declarations of the keys of /pgf/ that the shapes read (section 28 of docs/tikz_language_specification.html,
// ShapeKeys): one row for each key. A row with the type of a value is a key that sets its item of Λ.shapeKeys to its written value
// (a key that PGF declares with .initial, whose value the shapes read with \pgfkeysvalueof while they are made); a row
// that sets the item of another key sets that item, and keeps no text of its own (a .code of PGF that sets the value
// that the shapes read: aspect); a row that passes on is a key that gives its value to other keys (a .style of PGF that
// gives #1 to them, which changes their texts too). The grammar makes
// the rows of the keys from it (TikzParser: the value rule of each type), and the evaluation the items of
// Λ.shapeKeys, the effects of the keys and the values that the shapes read (eval/ShapeKeys.ts: the conversion of each
// type), and the texts that \pgfkeysvalueof reads (KeyTable.builtinValueKeys).

/**
 * The types of the values of the keys of the shapes: a length, a number (a ratio and a count too), an angle (in the
 * unit of trig format when it is written, in degrees as the initial of TikZJax: ReadAngle), the end of a rounded
 * rectangle (one of ARC_END_WORDS), an outer separation (a length, or auto, that outer sep=auto sets: the conversion
 * needs the axis of its row), a boolean (a conditional of PGF, .is if, which keeps no text of its value), a color, and
 * the outer points of a star (a ratio, or a height that the key of its height gives: the key of the star
 * that PGF reads is the one set last, \ifpgf@lib@shapes@starouterradiususesratio, pgflibraryshapes.geometric.code.tex
 * 349-371), the chamfered corners of a chamfered rectangle (CORNERS_WORDS or names of CORNER_NAMES), the seed of the
 * random numbers of a starburst (a whole number; without a value, one drawn when the key is used), the directions of a
 * signal (one or two of DIRECTION_WORDS, split by and), the bend of a side of a tape (one of TAPE_BEND_WORDS), the
 * length of an arrow of an arrow box (a length, from the border unless it is followed by from center), the size of the
 * pointer of a cloud callout (a factor of the size of the callout, the sizes x and y, or one length), the pointer of a
 * callout (a coordinate relative to its border, or a point of the picture that callout absolute pointer sets), the
 * number of the parts of a rectangle split (a whole number from 1 to the number of NUMBER_PART_NAMES), and the lists of
 * the alignments (words of PART_ALIGN_WORDS) and of the fills (colors, or none) of its parts.
 */
const ITEM_TYPES = [
	"length",
	"number",
	"angle",
	"arc end",
	"outer sep",
	"boolean",
	"color",
	"star point",
	"corners",
	"seed",
	"directions",
	"tape bend",
	"arrow length",
	"pointer size",
	"callout pointer",
	"part count",
	"part aligns",
	"part fills"
] as const;

/** A type of ITEM_TYPES. */
export type ShapeKeyType = (typeof ITEM_TYPES)[number];

/**
 * The types of the keys of PGF that keep no text of their values for \pgfkeysvalueof: the conditionals of .is if, the
 * corners of a chamfered rectangle, which PGF stores in a macro of its own (.store in, pgflibraryshapes.misc.code.tex
 * 486), the fills of the parts of a rectangle split, which its code defines (.code,
 * pgflibraryshapes.multipart.code.tex 503), and the pointer of a callout, which its code keeps
 * (.code, pgflibraryshapes.callouts.code.tex 36-37).
 */
const TEXTLESS_TYPES = [
	"boolean",
	"corners",
	"part fills",
	"callout pointer"
] as const satisfies readonly ShapeKeyType[];

/** A type of TEXTLESS_TYPES. */
type TextlessType = (typeof TEXTLESS_TYPES)[number];

/** The words of the type arc end: how an end of a rounded rectangle is drawn (pgflibraryshapes.misc.code.tex 78-82). */
export const ARC_END_WORDS = ["convex", "concave", "none"] as const;

/** A word of the type arc end. */
export type ArcEnd = (typeof ARC_END_WORDS)[number];

/** The words of the type tape bend: how a side of a tape bends (pgflibraryshapes.symbols.code.tex 2104-2108). */
export const TAPE_BEND_WORDS = ["in and out", "out and in", "none"] as const;

/** A word of the type tape bend. */
export type TapeBend = (typeof TAPE_BEND_WORDS)[number];

/**
 * The words of the type part aligns: where the box of a part of a rectangle split is in its part, across the parts
 * (pgflibraryshapes.multipart.code.tex 455-460; left and right for the parts split vertically, top, bottom and base for
 * those split horizontally, and center, 686-706, 829-841).
 */
export const PART_ALIGN_WORDS = ["left", "right", "center", "top", "bottom", "base"] as const;

/** A word of the type part aligns. */
export type PartAlign = (typeof PART_ALIGN_WORDS)[number];

/**
 * The names of the parts by the cardinal numbers, one to twenty (\pgf@lib@sh@toalpha,
 * pgflibraryshapes.multipart.code.tex 420-428): the parts of a rectangle split, as many as its number of parts.
 */
export const NUMBER_PART_NAMES = [
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
	"eleven",
	"twelve",
	"thirteen",
	"fourteen",
	"fifteen",
	"sixteen",
	"seventeen",
	"eighteen",
	"nineteen",
	"twenty"
] as const;

/** The words of the type corners for all and none of the corners (pgflibraryshapes.misc.code.tex 478-544). */
export const CORNERS_WORDS = ["chamfer all", "chamfer none"] as const;

/**
 * The names of the points of the compass of a shape, clockwise from north, each 45 degrees on from the one before it:
 * the only list of these names, from which the names of the sides and of the corners are taken (and the points of the
 * compass with their signs, COMPASS of NodeShapes.ts).
 */
export const COMPASS_NAMES = [
	"north",
	"north east",
	"east",
	"south east",
	"south",
	"south west",
	"west",
	"north west"
] as const;

/** The name of a point of the compass of a shape: a side or a corner. */
export type CompassName = (typeof COMPASS_NAMES)[number];

/** A name of a corner: a point of the compass between two sides, named by both of them. */
export type CornerName = Extract<CompassName, `${string} ${string}`>;

/** A side of a shape, a direction of a signal: a point of the compass that is not a corner. */
export type Side = Exclude<CompassName, CornerName>;

/** Whether the name of a point of the compass is that of a corner (CornerName). */
function isCornerName(n: CompassName): n is CornerName {
	return n.includes(" ");
}

/** The names of the corners, clockwise from north east (the corners of the type corners). */
export const CORNER_NAMES: readonly CornerName[] = COMPASS_NAMES.filter(isCornerName);

/** The names of the sides, clockwise from north (the sides whose names the type pass on named parts gives). */
export const SIDE_NAMES: readonly Side[] = COMPASS_NAMES.filter((n): n is Side => !isCornerName(n));

/** A word of a value of the type corners: a word of CORNERS_WORDS, or the name of a corner. */
export type CornerWord = (typeof CORNERS_WORDS)[number] | CornerName;

/**
 * The words of the type directions and the directions that they name (pgflibraryshapes.symbols.code.tex 1426-1474):
 * nowhere is none.
 */
export const DIRECTION_WORDS = {
	east: "east",
	right: "east",
	west: "west",
	left: "west",
	north: "north",
	up: "north",
	above: "north",
	south: "south",
	down: "south",
	below: "south",
	nowhere: "nowhere"
} as const;

/** A word of the type directions. */
export type DirectionWord = keyof typeof DIRECTION_WORDS;

/**
 * A declaration, whose type tells its form: a key with the type of its value and its initial text (.initial of PGF; an
 * outer separation with its axis; a boolean with false, the value of a new conditional), a key that sets the item of
 * the key of the name (sets; with as, the role of its value in that item: the height of a star point), a key that gives
 * its value to the keys of the names, in their order (pass on), or a key whose value has parts split by the word and,
 * each given to the key of its place, or the whole value to each of them without and (pass on parts: kite vertex
 * angles, pgflibraryshapes.geometric.code.tex 2345-2357), or a key whose value lists names with values, each value
 * given to the key of the place of its name among names, after the value 0pt is given to each of them (pass on named
 * parts: arrow box arrows, pgflibraryshapes.arrows.code.tex 1089-1127). A key with the type of its value sets its item
 * and then turns on the boolean keys of the names turnsOn, if it has them, as the code of a key of PGF sets both a value
 * and a conditional (rectangle split part fill sets its list and \ifpgfrectanglesplitusecustomfill:
 * pgflibraryshapes.multipart.code.tex 503).
 */
type ShapeKeyDeclaration =
	| ShapeItemDeclaration
	| {type: "sets"; key: string; as?: StarPointBy}
	| {type: Exclude<ShapePassOnType, "pass on named parts">; keys: readonly string[]}
	| {type: "pass on named parts"; keys: readonly string[]; names: readonly string[]};

/** A declaration of a key with the type of its value (the key of an item), and the boolean keys that it turns on. */
type ShapeItemDeclaration =
	| {type: Exclude<ShapeKeyType, "outer sep">; initial: string; turnsOn?: readonly string[]}
	| {type: "outer sep"; axis: "x" | "y"; initial: string; turnsOn?: readonly string[]};

/** The types of the keys that give their values to other keys: the whole value, its parts, or its named parts. */
const PASS_ON_TYPES = ["pass on", "pass on parts", "pass on named parts"] as const;

/** A type of PASS_ON_TYPES. */
export type ShapePassOnType = (typeof PASS_ON_TYPES)[number];

/** What the value of a star point is: the ratio of the radii of the points, or the height of the outer points. */
export type StarPointBy = "ratio" | "height";

/** SHAPE_KEY_DECLARATIONS: the keys of /pgf/ that the shapes read, by their names after /pgf/. */
export const SHAPE_KEY_DECLARATIONS = {
	"inner sep": {type: "pass on", keys: ["inner xsep", "inner ysep"]}, // (pgfmoduleshapes.code.tex 890)
	"inner xsep": {type: "length", initial: ".3333em"}, // (888)
	"inner ysep": {type: "length", initial: ".3333em"}, // (889)
	"outer xsep": {type: "outer sep", axis: "x", initial: ".5\\pgflinewidth"}, // (891)
	"outer ysep": {type: "outer sep", axis: "y", initial: ".5\\pgflinewidth"}, // (892)
	"minimum size": {type: "pass on", keys: ["minimum width", "minimum height"]}, // (896)
	"minimum width": {type: "length", initial: "1pt"}, // (894)
	"minimum height": {type: "length", initial: "1pt"}, // (895)
	// (aspect sets the aspect that the shapes read, and shape aspect sets it too and keeps its value as its text:
	// pgflibraryshapes.geometric.code.tex 211-217; one item, which aspect sets without the text)
	"aspect": {type: "sets", key: "shape aspect"},
	"shape aspect": {type: "number", initial: "1"}, // (213)
	// (pgflibraryshapes.misc.code.tex 78-82)
	"rounded rectangle west arc": {type: "arc end", initial: "convex"},
	"rounded rectangle east arc": {type: "arc end", initial: "convex"},
	"rounded rectangle arc length": {type: "angle", initial: "180"},
	// (pgfmoduleshapes.code.tex 929-930)
	"shape border uses incircle": {type: "boolean", initial: "false"},
	"shape border rotate": {type: "angle", initial: "0"},
	// (the keys of the shapes of pgflibraryshapes.geometric.code.tex: star 358-372, regular polygon 677-680, trapezium
	// 930-942, isosceles triangle 1986-1990, kite 2342-2358, dart 2999-3002, circular sector 3546, cylinder 4027-4032;
	// star rotate and regular polygon rotate give their values to shape border rotate)
	"star points": {type: "number", initial: "5"},
	"star point height": {type: "sets", key: "star point ratio", as: "height"},
	"star point ratio": {type: "star point", initial: "1.5"},
	"star rotate": {type: "pass on", keys: ["shape border rotate"]},
	"regular polygon sides": {type: "number", initial: "5"},
	"regular polygon rotate": {type: "pass on", keys: ["shape border rotate"]},
	"trapezium left angle": {type: "angle", initial: "60"},
	"trapezium right angle": {type: "angle", initial: "60"},
	"trapezium angle": {type: "pass on", keys: ["trapezium left angle", "trapezium right angle"]},
	"trapezium stretches": {type: "boolean", initial: "false"},
	"trapezium stretches body": {type: "boolean", initial: "false"},
	"isosceles triangle apex angle": {type: "angle", initial: "45"},
	"isosceles triangle stretches": {type: "boolean", initial: "false"},
	"kite upper vertex angle": {type: "angle", initial: "120"},
	"kite lower vertex angle": {type: "angle", initial: "60"},
	"kite vertex angles": {type: "pass on parts", keys: ["kite upper vertex angle", "kite lower vertex angle"]},
	"dart tip angle": {type: "angle", initial: "45"},
	"dart tail angle": {type: "angle", initial: "135"},
	"circular sector angle": {type: "angle", initial: "60"},
	"cylinder uses custom fill": {type: "boolean", initial: "false"},
	"cylinder end fill": {type: "color", initial: "white"},
	"cylinder body fill": {type: "color", initial: "white"},
	// (the keys of the shapes of pgflibraryshapes.misc.code.tex: rounded rectangle left arc and right arc give their
	// values to the arcs of their sides, 80-81; chamfered rectangle 478-553)
	"rounded rectangle left arc": {type: "pass on", keys: ["rounded rectangle west arc"]},
	"rounded rectangle right arc": {type: "pass on", keys: ["rounded rectangle east arc"]},
	"chamfered rectangle angle": {type: "angle", initial: "45"},
	"chamfered rectangle xsep": {type: "length", initial: ".666ex"},
	"chamfered rectangle ysep": {type: "length", initial: ".666ex"},
	"chamfered rectangle sep": {type: "pass on", keys: ["chamfered rectangle xsep", "chamfered rectangle ysep"]},
	"chamfered rectangle corners": {type: "corners", initial: "chamfer all"},
	// (the keys of the shapes of pgflibraryshapes.symbols.code.tex: starburst 95-128, cloud 574-606, signal 1478-1482,
	// tape 2104-2108, magnifying glass 2569-2572, magnetic tape 2616-2618)
	"starburst points": {type: "number", initial: "17"},
	// (the initial text of starburst point height is the length that its code stores for .5cm, \pgfmathparse{.5cm} pt)
	"starburst point height": {type: "length", initial: "14.22636pt"},
	"random starburst": {type: "seed", initial: "100"},
	"cloud puffs": {type: "number", initial: "10"},
	"cloud puff arc": {type: "angle", initial: "150"},
	"cloud ignores aspect": {type: "boolean", initial: "false"},
	"signal pointer angle": {type: "angle", initial: "90"},
	"signal to": {type: "directions", initial: "east"},
	"signal from": {type: "directions", initial: "nowhere"},
	"tape bend top": {type: "tape bend", initial: "in and out"},
	"tape bend bottom": {type: "tape bend", initial: "in and out"},
	"tape bend height": {type: "length", initial: "5pt"},
	"magnifying glass handle angle": {type: "angle", initial: "-45"},
	"magnifying glass handle aspect": {type: "number", initial: "1.5"},
	"magnetic tape tail": {type: "number", initial: "0.15"},
	"magnetic tape tail extend": {type: "length", initial: "0cm"},
	// (the keys of the shapes of pgflibraryshapes.arrows.code.tex: single arrow 19-23, double arrow 558-562, arrow box
	// 1065-1148; arrow box arrows gives a length to the arrow of each side that it names, after it sets all four to 0,
	// 1089-1127, a key of /pgf/ as the manual says: section 38, issue-arrow-box-arrows-path)
	"single arrow tip angle": {type: "angle", initial: "90"},
	"single arrow head extend": {type: "length", initial: ".25cm"},
	"single arrow head indent": {type: "length", initial: "0cm"},
	"double arrow tip angle": {type: "angle", initial: "90"},
	"double arrow head extend": {type: "length", initial: ".25cm"},
	"double arrow head indent": {type: "length", initial: "0cm"},
	"arrow box tip angle": {type: "angle", initial: "90"},
	"arrow box head extend": {type: "length", initial: ".125cm"},
	"arrow box head indent": {type: "length", initial: "0cm"},
	"arrow box shaft width": {type: "length", initial: ".125cm"},
	"arrow box north arrow": {type: "arrow length", initial: ".5cm"},
	"arrow box south arrow": {type: "arrow length", initial: ".5cm"},
	"arrow box east arrow": {type: "arrow length", initial: ".5cm"},
	"arrow box west arrow": {type: "arrow length", initial: ".5cm"},
	"arrow box arrows": {
		type: "pass on named parts",
		keys: ["arrow box north arrow", "arrow box east arrow", "arrow box south arrow", "arrow box west arrow"],
		names: SIDE_NAMES
	},
	// (the keys of rectangle split of pgflibraryshapes.multipart.code.tex 464-505; the keys of the size of an empty part
	// set it, as the manual says, section 38, issue-rectangle-split-empty-part; the initial fill of the parts is none,
	// 471; rectangle split use custom fill is the name of the manual, which PGF declares as uses, 504: section 38,
	// issue-shape-keys-outside-manual)
	"rectangle split parts": {type: "part count", initial: "4"},
	"rectangle split part align": {type: "part aligns", initial: "center"},
	"rectangle split horizontal": {type: "boolean", initial: "false"},
	"rectangle split ignore empty parts": {type: "boolean", initial: "false"},
	"rectangle split empty part width": {type: "length", initial: "1ex"},
	"rectangle split empty part height": {type: "length", initial: "1ex"},
	"rectangle split empty part depth": {type: "length", initial: "0ex"},
	"rectangle split draw splits": {type: "boolean", initial: "true"},
	"rectangle split use custom fill": {type: "boolean", initial: "false"},
	"rectangle split part fill": {type: "part fills", initial: "none", turnsOn: ["rectangle split use custom fill"]},
	// (the keys of the callouts of pgflibraryshapes.callouts.code.tex 30-55: callout relative pointer is the key of the
	// item of the pointer, whose initial is \pgfpointpolar{300}{.5cm}, 55; callout absolute pointer, outside this table,
	// sets the item to a point of the picture where the key is used, as TikZ makes a coordinate node there, 43-49;
	// callout pointer anchor aspect is not a key: section 38, issue-shape-keys-outside-manual)
	"callout pointer arc": {type: "angle", initial: "15"},
	"callout pointer width": {type: "length", initial: ".25cm"},
	"callout pointer start size": {type: "pointer size", initial: ".2 of callout"},
	"callout pointer end size": {type: "pointer size", initial: ".1 of callout"},
	"callout pointer segments": {type: "number", initial: "2"},
	"callout pointer shorten": {type: "length", initial: "0cm"},
	"callout relative pointer": {type: "callout pointer", initial: "(300:.5cm)"}
} as const satisfies Record<string, ShapeKeyDeclaration>;

type Declarations = typeof SHAPE_KEY_DECLARATIONS;

/** The name of a key of the shapes (after /pgf/). */
export type ShapeKeyName = keyof Declarations;

/** The name of a key that sets an item of Λ.shapeKeys (a row with the type of a value). */
export type ShapeItemKey = {
	[N in ShapeKeyName]: Declarations[N] extends {type: ShapeKeyType} ? N : never;
}[ShapeKeyName];

/** The name of a key that gives its value to other keys. */
export type ShapePassOnKey = {
	[N in ShapeKeyName]: Declarations[N] extends {type: ShapePassOnType} ? N : never;
}[ShapeKeyName];

/** The name of a key that sets an item: the key of the item, or a key that sets the item of another key. */
export type ShapeSettingKey = Exclude<ShapeKeyName, ShapePassOnKey>;

/** The key of the item that the key of the name N sets. */
export type ShapeTargetOf<N extends ShapeSettingKey> = N extends ShapeItemKey
	? N
	: Declarations[N] extends {type: "sets"; key: infer T extends ShapeItemKey}
		? T
		: never;

/** The declarations of the keys of the items whose values have the type T. */
export type ShapeKeyDeclarationOf<T extends ShapeKeyType> = Extract<Declarations[ShapeItemKey], {type: T}>;

/** The type of the value of the key of the name N. */
export type ShapeKeyTypeOf<N extends ShapeItemKey> = Declarations[N]["type"];

/**
 * The kind of the row of the key of the name N: the type of the item that it sets, or the type of a key that gives its
 * value to others (pass on, pass on parts).
 */
export type ShapeKeyKind<N extends ShapeKeyName> = N extends ShapeSettingKey
	? ShapeKeyTypeOf<ShapeTargetOf<N>>
	: Declarations[N]["type"];

/** The item of Λ.shapeKeys of the key of the name N (TableItem: inner xsep is innerXsep). */
export type ShapeItem<N extends ShapeItemKey = ShapeItemKey> = TableItem<N>;

/** The keys of the items of Λ.shapeKeys, by their items. */
type ItemKeys = {[N in ShapeItemKey as ShapeItem<N>]: N};

/** The key of the item F of Λ.shapeKeys. */
export type ShapeItemKeyOf<F extends ShapeItem> = ItemKeys[F];

/** The initial text of the key of the name N. */
export type ShapeKeyInitial<N extends ShapeItemKey> = Declarations[N]["initial"];

/** The names of the keys of the shapes, in the order of their declarations. */
export const SHAPE_KEY_NAMES = Object.keys(SHAPE_KEY_DECLARATIONS) as ShapeKeyName[];

/** Whether the key of the name n gives its value to other keys. */
export function isShapePassOnKey(n: ShapeKeyName): n is ShapePassOnKey {
	var type = SHAPE_KEY_DECLARATIONS[n].type;
	return PASS_ON_TYPES.some((t) => t === type);
}

/** Whether the key of the name n is the key of an item (ShapeItemKey: its type is one of ITEM_TYPES). */
export function isShapeItemKey(n: ShapeKeyName): n is ShapeItemKey {
	var type = SHAPE_KEY_DECLARATIONS[n].type;
	return ITEM_TYPES.some((t) => t === type);
}

/** Whether the key of the name n sets an item (not one that gives its value to other keys). */
export function isShapeSettingKey(n: ShapeKeyName): n is ShapeSettingKey {
	return !isShapePassOnKey(n);
}

/** The key of the item that the key of the name n sets (itself, for the key of an item). */
export function shapeKeyTarget<N extends ShapeSettingKey>(n: N): ShapeTargetOf<N> {
	var d: Declarations[ShapeSettingKey] = SHAPE_KEY_DECLARATIONS[n];
	return (d.type === "sets" ? d.key : n) as ShapeTargetOf<N>;
}

/**
 * The role of the value of the key of the name n in the item that it sets: as of a key that sets the item of another
 * key, else none (the key of the item itself).
 */
export function shapeKeyRole(n: ShapeSettingKey): StarPointBy | undefined {
	var d: ShapeKeyDeclaration = SHAPE_KEY_DECLARATIONS[n];
	return d.type === "sets" ? d.as : undefined;
}

/** The keys of the shapes that set the items, in the order of their declarations. */
export const SHAPE_ITEM_KEYS = SHAPE_KEY_NAMES.filter(isShapeItemKey);

/** The declaration of the key of the name n that sets an item. */
export function shapeKeyDeclaration<N extends ShapeItemKey>(n: N): Declarations[N] {
	return SHAPE_KEY_DECLARATIONS[n];
}

/** The boolean keys that the key of the item of the name n turns on after it sets its item (turnsOn: none for most). */
export function shapeKeysTurnedOn(n: ShapeItemKey): readonly string[] {
	var d: ShapeItemDeclaration = SHAPE_KEY_DECLARATIONS[n];
	return d.turnsOn ?? [];
}

/**
 * Whether the key of the full name P is a key of the shapes that keeps the text of its value and takes no value: the
 * key of the type seed, random starburst, whose code draws a seed when it is given no value (\pgfkeysnovalue,
 * pgflibraryshapes.symbols.code.tex 99-111).
 */
export function shapeKeyDrawsWithoutValue(P: string): boolean {
	var n = P.replace(/^\/pgf\//, "");
	return SHAPE_ITEM_KEYS.some((k) => k === n && shapeKeyDeclaration(k).type === "seed");
}

/** The kind of the row of the key of the name n (ShapeKeyKind). */
export function shapeKeyKind(n: ShapeKeyName): ShapeKeyKind<ShapeKeyName> {
	return isShapePassOnKey(n) ? SHAPE_KEY_DECLARATIONS[n].type : shapeKeyDeclaration(shapeKeyTarget(n)).type;
}

/** The type of the key of the name n that gives its value to other keys (one of PASS_ON_TYPES). */
export function shapePassOnType(n: ShapePassOnKey): ShapePassOnType {
	return SHAPE_KEY_DECLARATIONS[n].type;
}

/** The declaration of a key that gives its value to other keys, of the type T. */
export type ShapePassOnDeclarationOf<T extends ShapePassOnType> = Extract<Declarations[ShapePassOnKey], {type: T}>;

/**
 * The declaration of the key of the name n that gives its value to other keys: the names of the keys to which it gives
 * its value (or its parts, in their order; or the values of the names, by the place of the name).
 */
export function shapePassOnDeclaration(n: ShapePassOnKey): Declarations[ShapePassOnKey] {
	return SHAPE_KEY_DECLARATIONS[n];
}

/** The keys of the items that keep the texts of their values (not of the types TEXTLESS_TYPES). */
type ShapeTextKey = {
	[N in ShapeItemKey]: ShapeKeyTypeOf<N> extends TextlessType ? never : N;
}[ShapeItemKey];

/** Whether the key of the name n keeps the text of its value (ShapeTextKey: its type is not one of TEXTLESS_TYPES). */
function isShapeTextKey(n: ShapeItemKey): n is ShapeTextKey {
	var type = shapeKeyDeclaration(n).type;
	return !TEXTLESS_TYPES.some((t) => t === type);
}

/**
 * The initial texts of the keys that set the items and keep the texts of their values, by their full names (the texts
 * that \pgfkeysvalueof reads).
 */
export type ShapeKeyInitialTexts = {[N in ShapeTextKey as `/pgf/${N}`]: ShapeKeyInitial<N>};

/** The initial texts of the keys that keep the texts of their values (ShapeKeyInitialTexts). */
export const SHAPE_KEY_INITIAL_TEXTS = Object.fromEntries(
	SHAPE_ITEM_KEYS.filter(isShapeTextKey).map(function (n) {
		return ["/pgf/" + n, shapeKeyDeclaration(n).initial];
	})
) as ShapeKeyInitialTexts;
