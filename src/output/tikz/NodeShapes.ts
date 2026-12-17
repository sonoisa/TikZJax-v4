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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.multipart.code.tex
 *      (Copyright (c) Till Tantau and Mark Wibrow)
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the parts of a shape declaration, made one plan of every shape
 *    (the frame of its anchors, its geometry: the border, the compass, its own anchors and the background path; the
 *    parts and the paths that it uses), the table of its anchors made in one procedure, and the lookup of an anchor by
 *    its name or its angle, as \pgfdeclareshape and \pgf@sh@reanchor define them; the other names of the parts and the
 *    items of the lists of the parts of rectangle split (NthOrLast).
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The mechanism of the shapes of the nodes (section 28 of the specification): what a declaration of a shape is made
// of, and the lookup of its anchors. The declarations are in src/output/tikz/shapes/, one file for each file of PGF,
// and their table is src/output/tikz/shapes/ShapeTable.ts. The points are in the coordinates of the shape, as PGF
// computes them: each declaration says where its parts are (the anchors of their names).

import {NameTable} from "../../core/tikz/NameTable.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point, Rect, Transform} from "../../util/tikz/Geometry.js";
import {Piece} from "../../util/tikz/PathConstruction.js";
import {Degrees, NameText, TikzUtil} from "../../util/tikz/TikzUtil.js";
import type {NameCode} from "../../util/tikz/TikzUtil.js";
import {illegalState, unknownKind} from "../../core/tikz/TikzError.js";
import type {TextLine} from "./Graphics.js";
import type {Color} from "../../util/tikz/Colors.js";
import {Outlines} from "./shapes/Outline.js";
import type {Outline} from "./shapes/Outline.js";
import {COMPASS_NAMES, NUMBER_PART_NAMES} from "../../util/tikz/ShapeKeyDeclarations.js";
import type {
	ArcEnd,
	CompassName,
	CornerName,
	PartAlign,
	ShapeItem,
	ShapeItemKeyOf,
	ShapeKeyTypeOf,
	Side,
	StarPointBy,
	TapeBend
} from "../../util/tikz/ShapeKeyDeclarations.js";

/**
 * An anchor of a shape (what AnchorOf gives, section 28): the name of an anchor, or an angle in degrees, whose point is
 * that of the border in its direction. A name may have the angle that it is as an expression, orAngle: the value of
 * the function without arguments of that name, read only where the shape has no anchor of that name (ShapeAnchor and
 * LabelAngle, as \pgf@sh@reanchor reads such a name by pgfmath, pgfmoduleshapes.code.tex 487-498).
 */
export type Anchor =
	| {readonly kind: "named"; readonly name: NameText; readonly orAngle?: () => number}
	| {readonly kind: "angle"; readonly angle: number};

/** The makers of the anchors (Anchor). */
export const Anchor = {
	/** The anchor of the name n (with the angle orAngle of the name as an expression, if it is one). */
	named: function <S extends string>(n: NameCode<S>, orAngle?: () => number): Anchor {
		var name = NameText.constant(n);
		return orAngle === undefined ? {kind: "named", name: name} : {kind: "named", name: name, orAngle: orAngle};
	},
	/** The anchor of the angle x (in degrees). */
	angle: function (x: number): Anchor {
		return {kind: "angle", angle: x};
	}
};

/** The record of a node (section 28 of the specification): its shape, the dimensions of the shape, and M. */
export interface NodeRecord {
	shape: string;
	sh: NodeShape;
	M: Transform;
}

/**
 * A resolved node (section 24): the record of a node, and the name it was found by (with the prefix of the names when
 * it was found with it). What has found a node keeps this, so that it refers to that node after its name names
 * another one (the border of the last coordinate, the waiting move, the start of the next edge, the last node, the
 * ends of a to, the nodes of a graph).
 */
export interface NodeRef {
	readonly name: NameText;
	readonly node: NodeRecord;
}

/** The size of the box of a part (pt): its width, height and depth. */
export interface BoxSize {
	readonly w: number;
	readonly h: number;
	readonly d: number;
}

/** The extents above and below the baseline. */
export type TextExtents = Pick<BoxSize, "h" | "d">;

/**
 * The box of a part of a node (the box of its text, TextBox of the specification): its size, and its lines placed with
 * the left ends of their baselines. The text part of a matrix contributes its measured size; MatrixBox owns the drawing of its cells.
 */
export interface TextBox extends BoxSize {
	lines: TextLine[];
	// the data-latex of the whole text, whose lines are parts of it (section 39, policy-data-latex)
	latex?: string;
	// the text opacity set in the box (TextOpacity in the state of the part; undefined: the fill opacity is used)
	opacity?: number;
	// the color of the key text set around the box (KeyColor in the state of the part), whose part of the reference
	// color is that of the reference color of the text; undefined: the text has its reference color
	color?: Color;
}

/** What is made aside (Aside, section 28): its drawing, local range and the nodes created inside it. */
export interface AsideBox {
	run<T>(draw: () => T): T;
	resolve(transform: Transform): void;
	readonly box: Rect;
	nodes: Set<NodeRecord>;
}

/** The boxes of the parts of a node, by the names of the parts (made by Shape, recorded with the shape). */
export type NodeBoxes = {readonly [part: string]: TextBox};

/** The empty box: that of a part that a node does not have (tikz.code.tex 3869-3871), and of a node without text. */
export function emptyBox(): TextBox {
	return {w: 0, h: 0, d: 0, lines: []};
}

/** The box of the part n in the boxes (a part that the node does not have is the empty box). */
export function boxOf(boxes: NodeBoxes, n: string): TextBox {
	return boxes[n] ?? emptyBox();
}

/**
 * The outer points of a star as a shape reads them: the ratio of the radii of its points, or the height of its outer
 * points (pt).
 */
export interface StarPoint {
	readonly by: StarPointBy;
	readonly value: number;
}

/**
 * The values that a shape reads of each type of the keys (ShapeKeyType), converted by the row of the type
 * (SHAPE_KEY_TYPES of eval/ShapeKeys.ts): pt for a length and an outer separation, a number, degrees for an angle, one
 * of the words of an arc end, a boolean, a color, the outer points of a star, the corners that are chamfered, the seed
 * of the random numbers (a whole number; 0: none), the directions of a signal (none, or the one or two that the value
 * names), the bend of a side of a tape, and the length of an arrow of an arrow box. A type without its value here is an
 * error of the types where an item of the type is read.
 */
export interface ShapeKeyValues {
	"length": number;
	"number": number;
	"angle": number;
	"arc end": ArcEnd;
	"outer sep": number;
	"boolean": boolean;
	"color": Color;
	"star point": StarPoint;
	"corners": ReadonlySet<CornerName>;
	"seed": number;
	"directions": readonly Side[];
	"tape bend": TapeBend;
	"arrow length": ArrowLength;
	"pointer size": PointerSize;
	"callout pointer": CalloutPointer;
	"part count": number;
	"part aligns": readonly PartAlign[];
	"part fills": readonly (Color | undefined)[];
}

/**
 * The size of the pointer of a cloud callout as a shape reads it: a factor of the size of the callout, or the sizes x
 * and y (pt; one length gives both).
 */
export type PointerSize =
	| {readonly by: "callout"; readonly factor: number}
	| {readonly by: "size"; readonly size: Point};

/**
 * The pointer of a callout as a shape reads it: a vector in the coordinates of the shape (relative, from the border of
 * the callout), or a point of the picture (absolute, before the transformation of the canvas), which the shape finds
 * back in its own coordinates once the node is placed (ShapeMeasure).
 */
export type CalloutPointer =
	| {readonly by: "relative"; readonly vector: Point}
	| {readonly by: "absolute"; readonly point: Point};

/**
 * NthOrLast(xs, i): the item i of the list xs, or its last item past its end (the alignments and the fills of the parts
 * of a rectangle split: \pgf@lib@sh@rs@process@list, pgflibraryshapes.multipart.code.tex 508-542).
 */
export function nthOrLast<T>(xs: readonly T[], i: number): T {
	return xs[Math.min(i, xs.length - 1)]!;
}

/** The name of a part that a shape has (\nodeparts): text, lower, or a cardinal number of a rectangle split. */
export type PartName = "text" | "lower" | (typeof NUMBER_PART_NAMES)[number];

/**
 * PART_NAME_ALIASES: the other names of the parts, each with the name of its box (the box that the node typesets for
 * it, and the anchors of its part): one is the part text, and second, third and fourth are the parts two, three and four
 * (\let of their boxes and \pgfutil@namelet of their anchors, pgflibraryshapes.multipart.code.tex 433-440, 1341-1366).
 */
const PART_NAME_ALIASES: ReadonlyMap<string, PartName> = new Map([
	["one", "text"],
	["second", "two"],
	["third", "three"],
	["fourth", "four"]
]);

/** PartBoxName(n): the name of the box of the part written n (its name unless it is another name of a part). */
export function partBoxName<N extends string>(n: N): N | PartName {
	return PART_NAME_ALIASES.get(n) ?? n;
}

/** The names of the parts of the boxes of the first n cardinal numbers (text for one). */
export function numberedParts(n: number): PartName[] {
	return NUMBER_PART_NAMES.slice(0, n).map((name) => partBoxName(name));
}

/**
 * AliasAnchors(anchors): the anchors of the other names of the parts (PART_NAME_ALIASES): each anchor whose name is the
 * name of the box of a part, or that name and a space and more, under the other name too (one, one split; second
 * east).
 */
function aliasAnchors(anchors: ReadonlyMap<string, Point>): [string, Point][] {
	return [...PART_NAME_ALIASES].flatMap(([alias, box]) =>
		[...anchors]
			.filter(([n]) => n === box || n.startsWith(box + " "))
			.map(([n, p]): [string, Point] => [alias + n.slice(box.length), p])
	);
}

/** The length of an arrow of an arrow box (pt), and whether it is measured from the center (else from the border). */
export interface ArrowLength {
	readonly length: number;
	readonly fromCenter: boolean;
}

/**
 * The value that a shape reads of the item F of Λ.shapeKeys: that of the type of its key (ShapeKeyValues), for each
 * item of F (a type deferred while F is a parameter, as the reader of the table gives it).
 */
export type ShapeKeyValue<F extends ShapeItem> = F extends ShapeItem
	? ShapeKeyValues[ShapeKeyTypeOf<ShapeItemKeyOf<F>>]
	: never;

/**
 * ShapeKeys of the specification: the reader of the values of the keys that a shape reads while it is made, by their
 * items of Λ.shapeKeys, each converted when the shape reads it (as a shape of PGF reads \pgfkeysvalueof{/pgf/…} in the
 * code of its saved anchors).
 */
export interface ShapeKeys {
	get<F extends ShapeItem>(f: F): ShapeKeyValue<F>;
}

/**
 * What a declaration makes its shape from: the boxes of the parts, the keys, the line width (\pgflinewidth, after the
 * options of the node are used: \pgfmultipartnode makes the shape after them, pgfmoduleshapes.code.tex 39-53), 1ex and
 * 1em of the font of the node (pt), the radius of the rounded corners (0 for sharp corners: \pgf@corner@arc, which the
 * rectangle callout reads, pgflibraryshapes.callouts.code.tex 650-654), and the random numbers that it draws:
 * random(seed, n), n numbers of rnd after \pgfmathsetseed{seed}, in a group (the seed is local to the shape, the
 * numbers drawn go on for the page: starburst, pgflibraryshapes.symbols.code.tex 256-303).
 */
export interface ShapeInput {
	readonly boxes: NodeBoxes;
	readonly keys: ShapeKeys;
	readonly lw: number;
	readonly ex: number;
	readonly em: number;
	readonly rc: number;
	readonly random: (seed: number, n: number) => number[];
}

/**
 * A path that a shape uses itself on a layer (\beforebackgroundpath and the others, pgfmoduleshapes.code.tex 802-807):
 * its pieces, made by the constructions of the path, filled and stroked in the drawing state of the node, without
 * tips and shortening (\pgfusepath of the code of the layer; circle split, pgflibraryshapes.multipart.code.tex
 * 157-173), with the fill color that the code of the layer sets, if it sets one (\pgfsetfillcolor; the custom fill
 * of a cylinder, pgflibraryshapes.geometric.code.tex 4304-4331).
 */
export interface ShapeUse {
	readonly pieces: Piece[];
	readonly fill: boolean;
	readonly stroke: boolean;
	readonly fillColor?: Color;
}

/**
 * The three points besides its center from which every shape places its standard anchors (AnchorFrame of section 28):
 * the origin of its text (the anchor text), and base and mid, on the baseline of the text and 0.5ex above it, at the x
 * of the center of its geometry (TextFrame), or, for rectangle split, at the x of the middle of its text part
 * (TextFrameAt).
 */
export interface AnchorFrame {
	readonly text: Point;
	readonly base: Point;
	readonly mid: Point;
}

/**
 * TextFrame(c, ex): the frame of a shape of the center c whose text has its origin at the origin: base and mid at the x
 * of c, on the baseline of the text and 0.5ex above it (1ex of the font of the node: \anchor{mid}, \anchor{base},
 * pgfmoduleshapes.code.tex 1015-1027).
 */
export function textFrame(c: Point, ex: number): AnchorFrame {
	return textFrameAt(c.x, 0.5 * ex);
}

/**
 * TextFrameAt(x, m): the frame of a shape whose text has its origin at the origin, with base and mid at the x x, on the
 * baseline of the text and m above it (the shapes that place them at another x than that of their center: rectangle
 * split, at the middle of its text part, pgflibraryshapes.multipart.code.tex 950-958).
 */
export function textFrameAt(x: number, m: number): AnchorFrame {
	return {text: ORIGIN, base: {x: x, y: 0}, mid: {x: x, y: m}};
}

/** The origin of the coordinates of a shape: where the text of every shape starts (\pgfpointorigin). */
export const ORIGIN: Point = {x: 0, y: 0};

/** The center of the text box of the input (\centerpoint of most shapes). */
export function textCenter(input: ShapeInput): Point {
	return boxCenter(boxOf(input.boxes, "text"));
}

/** The paths of a plan besides its background path, and the names of its parts (each none or text unless it says). */
export type ShapePaths = Pick<ShapePlan, "parts" | "behindBackground" | "beforeBackground" | "foreground">;

/**
 * PlanAroundText(G, levels, paths): the plan of a shape around its text (every shape that has a text but
 * rectangle split, which plans on its own frame with PlanOnFrame): its frame
 * around the center of its geometry G with the text at the origin (1ex of the font of the node ex), its geometry,
 * where it puts its levels, and its other paths and its parts.
 */
export function planAroundText(ex: number, geometry: ShapeGeometry, levels: Levels, paths: ShapePaths = {}): ShapePlan {
	return planOnFrame(textFrame(geometry.center, ex), geometry, levels, paths);
}

/** PlanOnFrame(F, G, levels, paths): the plan of a shape of the frame F, the geometry G, its levels and its paths. */
export function planOnFrame(
	frame: AnchorFrame,
	geometry: ShapeGeometry,
	levels: Levels,
	paths: ShapePaths = {}
): ShapePlan {
	return {
		frame: frame,
		geometry: geometry,
		levels: levels,
		parts: paths.parts,
		behindBackground: paths.behindBackground,
		beforeBackground: paths.beforeBackground,
		foreground: paths.foreground
	};
}

/** The background path of a shape that has none (coordinate, cross out, strike out). */
export const NO_BACKGROUND = (): undefined => undefined;

/**
 * WithLines(G, before, after): the geometry G whose background path has the lines between the parts of the shape before
 * and after its own pieces, in the same path, used as it is (diamond split, ellipse split and rectangle split,
 * pgflibraryshapes.multipart.code.tex 408-414, 1450-1458, 1215-1239; the shapes that stroke their lines themselves use
 * them after the background path: ShapeUse).
 */
export function withLines(g: ShapeGeometry, before: readonly Piece[], after: readonly Piece[]): ShapeGeometry {
	return {...g, background: (special) => [...before, ...(g.background(special) ?? []), ...after]};
}

/**
 * The geometry of a shape (ShapeGeometry of section 28), which the procedure of its form gives: its center (the anchor
 * center, from which the frame and the border are found), its outline (with the outer seps, which the form applies as
 * PGF does), its eight points of the compass as they are, its own anchors, and its background path (undefined for a
 * shape without one; special is SpecialRect of the node, for its rectangles).
 */
export interface ShapeGeometry {
	readonly center: Point;
	readonly outline: Outline;
	readonly compass: Compass;
	readonly anchors: Iterable<readonly [string, Point]>;
	readonly background: (special: boolean) => Piece[] | undefined;
}

/**
 * The plan of a shape (ShapePlan of section 28), what every declaration gives: its frame, its geometry, where it puts
 * mid east, mid west, base east and base west (Levels), the names of its parts (\nodeparts; text unless it says), the
 * paths that it uses itself before and after its background path (\behindbackgroundpath, \beforebackgroundpath), and
 * its foreground path (\foregroundpath; none unless it says).
 */
export interface ShapePlan {
	readonly frame: AnchorFrame;
	readonly geometry: ShapeGeometry;
	readonly levels: Levels;
	readonly parts?: readonly PartName[];
	readonly behindBackground?: readonly ShapeUse[];
	readonly beforeBackground?: readonly ShapeUse[];
	readonly foreground?: readonly Piece[];
}

/**
 * The plan of a shape from what it reads (its code of \savedanchor, \saveddimen and \savedmacro, and of its anchors and
 * paths), for a shape whose plan does not depend on where its node is placed.
 */
export type ShapePlanner = (input: ShapeInput) => ShapePlan;

/**
 * ShapeMeasure ⟨body, place⟩ of section 28: a shape in its two stages, its plans (what a declaration makes) or its
 * dimensions (what Shape makes of them by ShapeOf). body is the stage from which the node finds where it is placed (its
 * anchors), and place(M), once the node is placed by the transformation M, is the stage of the shape as it is recorded
 * and drawn, which nothing changes after. A shape that does not depend on where it is placed has its body as its place
 * (PlacedAnywhere, the one way to make it); a callout with an absolute pointer has its pointer only in place(M), where
 * the point of the picture is found back in its coordinates (pgflibraryshapes.callouts.code.tex 241-258, 560-588,
 * 859-866: PGF finds the anchor of that point when it makes the background path, after the node is placed).
 */
export interface ShapeMeasure<T> {
	readonly body: T;
	place(M: Transform): T;
}

/** A declaration of a shape (\pgfdeclareshape): the measure of its plans from what it reads (ShapeMeasure). */
export type ShapeDeclaration = (input: ShapeInput) => ShapeMeasure<ShapePlan>;

/** PlacedAnywhere(x): the measure whose stages are both x, of a shape that does not depend on where it is placed. */
export function placedAnywhere<T>(x: T): ShapeMeasure<T> {
	return {body: x, place: () => x};
}

/** MeasureMap(m, f): the measure whose stages are f of those of m. */
export function measureMap<T, U>(m: ShapeMeasure<T>, f: (x: T) => U): ShapeMeasure<U> {
	return {body: f(m.body), place: (M) => f(m.place(M))};
}

/**
 * MakeAnchors(F, G, levels): the table of the named anchors of a shape, made in this one place for every shape: center
 * at the center of the geometry G, text, base and mid at the points of the frame F, the eight points of the compass,
 * mid east, mid west, base east and base west by the levels (at the x of east and west, where the rays from mid and
 * base to the east and the west leave the outline, or none), the own anchors of the shape, and the anchors of the other
 * names of its parts (AliasAnchors: one for text, second for two, …). A name given twice is
 * an error of the declaration: a rule of the declarations of TikZJax, in which each name of an anchor has one point. (PGF's \anchor defines the anchor again with
 * \gdef, so that a later \anchor of the same name replaces the earlier one: pgfmoduleshapes.code.tex 784 and 797,
 * pgflibraryshapes.geometric.code.tex 286.)
 */
export function makeAnchors(f: AnchorFrame, g: ShapeGeometry, levels: Levels): ReadonlyMap<string, Point> {
	var table = new Map<string, Point>();
	var put = function (name: string, p: Point): void {
		if (table.has(name)) {
			throw illegalState(`the anchor ${name} is declared twice`);
		}
		table.set(name, p);
	};
	var compass = g.compass;
	put("text", f.text);
	put("center", g.center);
	put("base", f.base);
	put("mid", f.mid);
	compass.forEach((p, n) => put(n, p));
	if (levels !== "none") {
		(["mid", "base"] as const).forEach(function (n) {
			COMPASS.filter(isSide)
				.filter((p) => p.d.y === 0)
				.forEach(function (side) {
					var from = f[n];
					put(
						`${n} ${side.name}`,
						levels === "on the outline"
							? Outlines.ray(g.outline, from, side.d)
							: {x: compass.get(side.name)!.x, y: from.y}
					);
				});
		});
	}
	for (const [name, p] of g.anchors) {
		put(name, p);
	}
	aliasAnchors(table).forEach(([name, p]) => put(name, p));
	return table;
}

/** What a shape is made of once planned: its table of anchors, its outline, its parts and its paths. */
interface MadeShape {
	readonly anchors: ReadonlyMap<string, Point>;
	readonly outline: Outline;
	readonly parts: readonly PartName[];
	readonly background: (special: boolean) => Piece[] | undefined;
	readonly behindBackground: readonly ShapeUse[];
	readonly beforeBackground: readonly ShapeUse[];
	readonly foreground: readonly Piece[] | undefined;
}

/**
 * ShapeOf: the shape of the plan p with the boxes of its parts: its table of anchors (MakeAnchors), its outline, its
 * parts (text unless the plan says) and its paths.
 */
export function shapeOf(boxes: NodeBoxes, p: ShapePlan): NodeShape {
	var g = p.geometry;
	return new NodeShape(boxes, {
		anchors: makeAnchors(p.frame, g, p.levels),
		outline: g.outline,
		parts: p.parts ?? ["text"],
		background: g.background,
		behindBackground: p.behindBackground ?? [],
		beforeBackground: p.beforeBackground ?? [],
		foreground: p.foreground
	});
}

/**
 * The dimensions of a shape (sh of the specification), recorded with its node: the boxes of its parts, and what its
 * plan made of it (ShapeOf): the table of its anchors, its outline, its parts and its paths. Its center is its anchor
 * center.
 */
export class NodeShape {
	readonly boxes: NodeBoxes;
	readonly made: MadeShape;

	constructor(boxes: NodeBoxes, made: MadeShape) {
		this.boxes = boxes;
		this.made = made;
	}

	/** The names of the parts of the shape (\nodeparts): the node puts the box of each at the anchor of its name. */
	parts(): readonly PartName[] {
		return this.made.parts;
	}

	/** The center of the shape: its anchor center. */
	center(): Point {
		return this.made.anchors.get("center")!;
	}

	/**
	 * The outline of the border, with the outer seps: the segments and the arcs of ellipses on which the border lies
	 * (none for a shape whose border is its center).
	 */
	outline(): Outline {
		return this.made.outline;
	}

	/**
	 * The point of the border in the direction u from the center (u ≠ 0): where the ray leaves the outline (Ray of
	 * section 28), or the center if it meets none of it.
	 */
	border(u: Point): Point {
		return Outlines.ray(this.outline(), this.center(), u);
	}

	/**
	 * The background path (without the outer sep), or undefined for a shape that has none (the node then does not use
	 * a path: \pgf@sh@bg@<shape> is undefined, pgfmoduleshapes.code.tex 80-82), as the pieces that the constructions of
	 * the path make (each with its corner mark). special is SpecialRect of the node, for its rectangles
	 * (\pgfpathrectangle).
	 */
	backgroundPath(special: boolean): Piece[] | undefined {
		return this.made.background(special);
	}

	/**
	 * The foreground path (\foregroundpath, pgfmoduleshapes.code.tex 103-106), drawn after the text as the background
	 * path, or undefined for a shape that has none (most shapes): the pieces that the constructions of the path make.
	 */
	foregroundPath(): Piece[] | undefined {
		return this.made.foreground === undefined ? undefined : [...this.made.foreground];
	}

	/** The paths that the shape uses itself before the background path (\behindbackgroundpath, 78-79). */
	behindBackgroundPath(): ShapeUse[] {
		return [...this.made.behindBackground];
	}

	/** The paths that the shape uses itself after the background path (\beforebackgroundpath, 91-92). */
	beforeBackgroundPath(): ShapeUse[] {
		return [...this.made.beforeBackground];
	}

	/**
	 * ShapeAnchor of the specification: the point of the anchor (a name, or an angle in degrees: the point of the
	 * border in that direction; the value of an anchor-place is read as one of them by AnchorOf).
	 */
	shapeAnchor(a: Anchor): Point {
		switch (a.kind) {
			case "named":
				// (as \pgf@sh@reanchor, pgfmoduleshapes.code.tex 487-498: the anchors of the shape first; a name that is none
				// of them is an angle when it is a function without arguments (pgfmath), else an error)
				var p = this.anchors().find(a.name);
				if (p !== undefined) {
					return p;
				}
				if (a.orAngle !== undefined) {
					return this.shapeAnchor(Anchor.angle(a.orAngle()));
				}
				return this.anchors().get(a.name);
			case "angle":
				return this.border(Geometry.dir(Math.trunc(a.angle)));
			default:
				throw unknownKind(a);
		}
	}

	/** The named anchors of the shape, as a table of names (its table, which MakeAnchors made). */
	anchors(): NameTable<Point> {
		var table = this.made.anchors;
		return new NameTable("anchor", {get: (a: string) => table.get(a)});
	}
}

/** A point of the compass: its name and its signs along x and y ((1, 1) for north east). */
export interface CompassPoint {
	readonly name: CompassName;
	readonly d: Point;
	/**
	 * Its angle, an angle of TikZJax itself (x°, degrees in either trig format: ReadAngle), x in (−180, 180] (east 0,
	 * north 90, west 180, south −90).
	 */
	readonly angle: Degrees;
}

/**
 * The eight points of the compass, clockwise from north (the anchors north, north east, …, east, … that every shape
 * declares): their names (COMPASS_NAMES) with their signs, the only list of the signs, which the other orders and
 * lookups take from.
 */
export const COMPASS: readonly CompassPoint[] = COMPASS_NAMES.map(function (name, i): CompassPoint {
	var angle = 90 - 45 * i <= -180 ? 450 - 45 * i : 90 - 45 * i,
		a = Geometry.dir(angle);
	return {name: name, d: {x: Math.sign(Math.round(a.x)), y: Math.sign(Math.round(a.y))}, angle: Degrees.of(angle)};
});

/** The side of the sign s along the axis a: north (1) or south (−1) along y, east (1) or west (−1) along x. */
export function sideOf(a: "x" | "y", s: number): Side {
	return COMPASS.filter(isSide).find((p) => p.d[a] === s)!.name;
}

/** The signs of the point of the compass of the name n. */
export function compassSigns(n: CompassName): Point {
	return COMPASS.find((p) => p.name === n)!.d;
}

/** The name of the point of the compass of the signs d (each −1, 0 or 1, not both 0). */
export function compassName(d: Point): CompassName {
	return COMPASS.find((p) => p.d.x === Math.sign(d.x) && p.d.y === Math.sign(d.y))!.name;
}

/** Whether the point of the compass is a side (one of its signs is 0), not a corner. */
export function isSide(p: CompassPoint): p is CompassPoint & {readonly name: Side} {
	return p.d.x === 0 || p.d.y === 0;
}

/** Whether the point of the compass is a corner (neither of its signs is 0), not a side. */
export function isCorner(p: CompassPoint): p is CompassPoint & {readonly name: CornerName} {
	return !isSide(p);
}

/** The points of the compass in their order around the shape from the point start, clockwise (1) or anticlockwise (−1). */
export function compassAround(start: CompassName, turn: 1 | -1): readonly CompassPoint[] {
	var i = COMPASS.findIndex((p) => p.name === start);
	return COMPASS.map((_, j) => COMPASS[(((i + turn * j) % 8) + 8) % 8]!);
}

/** The points of the compass of a shape, by their names. */
export type Compass = ReadonlyMap<CompassName, Point>;

/** The compass whose point of the signs d is at(d). */
export function compassOf(at: (d: Point) => Point): Compass {
	return new Map(COMPASS.map((p) => [p.name, at(p.d)]));
}

/**
 * CompassOnBorder: the points of the compass on the border of the outline, in the directions of their signs from the
 * center c, scaled by (sx, sy) ((1, 1) for the corners at 45 degrees; the half axes of an ellipse for its corners on
 * the line to the corner of its box: ellipse, pgflibraryshapes.geometric.code.tex 67-151; cloud,
 * pgflibraryshapes.symbols.code.tex 823-878).
 */
export function compassOnBorder(outline: Outline, c: Point, scale: Point): Compass {
	return compassOf((d) => Outlines.ray(outline, c, {x: d.x * scale.x, y: d.y * scale.y}));
}

/**
 * OnCircle: the point of the circle of the center c and the radius r in the direction of the signs d of a point of the
 * compass: r from c for a side, r·√½ along each axis for a corner (one constant for the rounded √½ of circle,
 * pgfmoduleshapes.code.tex 1277-1296, and \pgfqpointpolar{45} of magnetic tape, pgflibraryshapes.symbols.code.tex
 * 2700-2712: section 39, policy-numbers).
 */
export function onCircle(c: Point, r: number, d: Point): Point {
	var k = d.x !== 0 && d.y !== 0 ? Math.SQRT1_2 : 1;
	return {x: c.x + k * r * d.x, y: c.y + k * r * d.y};
}

/** CircleCompass: the points of the compass on the circle of the center c and the radius r (OnCircle). */
export function circleCompass(c: Point, r: number): Compass {
	return compassOf((d) => onCircle(c, r, d));
}

/**
 * Where a shape puts its anchors mid east, mid west, base east and base west (at the heights of mid and base): at the x
 * of its anchors east and west (rectangle, circle, ellipse, rounded rectangle, tape, magnetic tape:
 * pgfmoduleshapes.code.tex 1050-1071), where the rays from mid and base to the east and the west leave its outline
 * (trapezium, pgflibraryshapes.geometric.code.tex 1333-1352, and the other shapes that declare them), or not at all.
 */
export type Levels = "at east and west" | "on the outline" | "none";

/**
 * BoxCompass(sw, ne): the points of the compass of the box of the corners sw and ne: its corners, and the middles of
 * its sides (rectangle, pgfmoduleshapes.code.tex 1027-1071).
 */
export function boxCompass(sw: Point, ne: Point): Compass {
	var c = Outlines.middle(sw, ne);
	var along = (s: number, low: number, mid: number, high: number) => (s > 0 ? high : s < 0 ? low : mid);
	return compassOf((d) => ({x: along(d.x, sw.x, c.x, ne.x), y: along(d.y, sw.y, c.y, ne.y)}));
}

/**
 * The half sizes of the text box s with the inner seps of the keys k (rectangle, pgfmoduleshapes.code.tex 938-993;
 * trapezium, pgflibraryshapes.geometric.code.tex 952-956; and the other shapes around one box).
 */
export function halfSizes(s: BoxSize, k: ShapeKeys): Point {
	return {x: s.w / 2 + k.get("innerXsep"), y: (s.h + s.d) / 2 + k.get("innerYsep")};
}

/** A key of a minimum size of a shape. */
export type MinimumKey = "minimumWidth" | "minimumHeight";

/**
 * MinimumHalf: one length widened to the minimum size of the key m of the keys k: the half size h, with the part e
 * beside it that the widening keeps (a pointer, a bend, a chamfer), so that h + e is at least half the minimum size,
 * as \ifdim compares them (rectangle, pgfmoduleshapes.code.tex 938-993, and every shape that widens one length).
 */
export function minimumHalf(k: ShapeKeys, m: MinimumKey, h: number, e: number = 0): number {
	return TikzUtil.maxDimension(h + e, k.get(m) / 2) - e;
}

/**
 * MinimumScale: the ratio by which a shape grows all its lengths so that the half size h that the minimum size of the
 * key m of the keys k measures is at least half that size; 1 when it is not smaller (trapezium and isosceles triangle
 * where they do not stretch, kite, dart, circular sector, single arrow and double arrow:
 * pgflibraryshapes.geometric.code.tex 1034-1041 and 1062-1071, 2064-2090, 2555-2572, 3130-3152, 3679-3698,
 * pgflibraryshapes.arrows.code.tex 122-130, 661-669).
 */
export function minimumScale(k: ShapeKeys, m: MinimumKey, h: number): number {
	return TikzUtil.compareDimensions(h, k.get(m) / 2) < 0 ? k.get(m) / 2 / h : 1;
}

/** The half sizes h widened, each to its minimum size, with the parts e beside them (MinimumHalf along x and y). */
export function minimumHalfSizes(h: Point, k: ShapeKeys, e: Point = {x: 0, y: 0}): Point {
	return {x: minimumHalf(k, "minimumWidth", h.x, e.x), y: minimumHalf(k, "minimumHeight", h.y, e.y)};
}

/**
 * The radius r widened to both minimum sizes (MinimumHalf of each: the shapes around a circle, circle,
 * pgfmoduleshapes.code.tex 1189-1236; circle split; regular polygon; star; magnetic tape).
 */
export function minimumRadius(r: number, k: ShapeKeys): number {
	return minimumHalf(k, "minimumHeight", minimumHalf(k, "minimumWidth", r));
}

/** The outer seps of the keys k, along x and along y. */
export function outerSeps(k: ShapeKeys): Point {
	return {x: k.get("outerXsep"), y: k.get("outerYsep")};
}

/**
 * The larger outer sep of the keys k, as \ifdim chooses it, which the shapes that add it on every side use (circle
 * 1249-1257, and others).
 */
export function outerSep(k: ShapeKeys): number {
	var o = outerSeps(k);
	return TikzUtil.maxDimension(o.x, o.y);
}

/** The center of a box: (w/2, (h − d)/2) from the left end of its baseline. */
export function boxCenter(b: BoxSize): Point {
	return {x: b.w / 2, y: (b.h - b.d) / 2};
}

/** \pgfpatharc of the circle of the center and the radius r, from the angle a to b in degrees (Piece.arc). */
export function circleArc(center: Point, r: number, a: number, b: number): Piece[] {
	return Piece.arc(center, {x: r, y: 0}, {x: 0, y: r}, a, b);
}
