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
 *    tex/generic/pgf/libraries/shapes/pgflibraryshapes.multipart.code.tex
 *  Original work: Copyright (c) Till Tantau, Mark Wibrow and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the plans of the shapes circle split, circle solidus, ellipse
 *    split, diamond split and rectangle split (their parts, centers, anchors of the parts, the geometries of circle,
 *    ellipse, diamond and rectangle, and the lines between the parts and the fills of the parts, made by the
 *    constructions of the path, src/util/tikz/PathConstruction.ts); the parts of rectangle split placed along one axis
 *    and aligned across the other, for both of its directions.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes of the library shapes.multipart (pgflibraryshapes.multipart.code.tex; section 28 of the specification).

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import type {PartAlign} from "../../../util/tikz/ShapeKeyDeclarations.js";
import {
	boxOf,
	minimumHalfSizes,
	minimumRadius,
	nthOrLast,
	numberedParts,
	outerSep,
	outerSeps,
	planAroundText,
	planOnFrame,
	textFrameAt,
	withLines
} from "../NodeShapes.js";
import type {BoxSize, PartName, ShapeInput, ShapePlan, ShapeUse} from "../NodeShapes.js";
import {circleGeometry, rectangleGeometry, rectanglePath} from "./Core.js";
import {diamondCorner, diamondGeometry, ellipseGeometry} from "./Geometric.js";
import type {AnchorEntries} from "./OutlineShape.js";
import type {Color} from "../../../util/tikz/Colors.js";

/**
 * The declaration of circle split (24-174): a circle whose upper half has the text, its lower half the part lower
 * (\nodeparts{text,lower}, 29). Its center \centerpoint and the anchor lower \loweranchor below the text and the lower
 * part with the inner ysep and the line width, and the radius \radius around the larger of the two boxes (33-133); the
 * geometry of circle (\inheritanchor and \inheritanchorborder[from=circle], 135-150) with the anchor lower (151); the
 * line between the halves after the background path (\beforebackgroundpath, 157-173): across the circle of the
 * background path through the center, to half the line width inside it, stroked without tips.
 */
export function circleSplit(input: ShapeInput): ShapePlan {
	var t = boxOf(input.boxes, "text"),
		l = boxOf(input.boxes, "lower"),
		k = input.keys,
		lw = input.lw;
	var iy = k.get("innerYsep");
	var c = {x: t.w / 2, y: -iy - t.d - lw / 2};
	var lower = {x: t.w / 2 - l.w / 2, y: -2 * iy - l.h - t.d - lw};
	// (the height radius from the taller box, twice its half; the radius is the length of the vector, in the numbers of
	// JavaScript: section 39, policy-numbers); the half heights and the half widths of the boxes compared as \ifdim
	// compares them (66-82)
	var ya = 2 * TikzUtil.maxDimension((l.h + l.d) / 2, (t.h + t.d) / 2) + lw / 2 + 2 * iy;
	var xa = TikzUtil.maxDimension(t.w / 2, l.w / 2) + k.get("innerXsep");
	var r = minimumRadius(Math.hypot(xa, ya), k);
	var inside = r - lw / 2;
	return planAroundText(input.ex, circleGeometry(c, r, outerSep(k), [["lower", lower]]), "at east and west", {
		parts: ["text", "lower"],
		beforeBackground: [
			{
				pieces: [Piece.move({x: c.x - inside, y: c.y}), Piece.line({x: c.x + inside, y: c.y})],
				fill: false,
				stroke: true
			}
		]
	});
}

/**
 * The declaration of circle solidus (182-300): a circle whose text is above a slanted line and its part lower below it
 * (\nodeparts{text,lower}). Its center \centerpoint and the anchor lower \loweranchor put the outer corners of the two
 * boxes on the line through the center across the line (191-222), and its radius \radius is √½ times the larger sum of
 * the height, the depth and the width of a box, with half the line width and the inner seps (223-259); the geometry of
 * circle (262-278) with the anchor lower; the line, after the background path (281-299), at 45 degrees through the
 * center, .437 times the radius of the background path along each axis, stroked without tips (as the line of circle
 * split).
 */
export function circleSolidus(input: ShapeInput): ShapePlan {
	var t = boxOf(input.boxes, "text"),
		l = boxOf(input.boxes, "lower"),
		k = input.keys,
		lw = input.lw;
	var ix = k.get("innerXsep"),
		iy = k.get("innerYsep");
	// (PGF writes √½ and its half as .7071 and .3536: section 39, policy-numbers)
	var a = (t.w + t.h + t.d) / 2;
	var c = {x: a + (Math.SQRT1_2 / 2) * lw + ix, y: t.h - a - (Math.SQRT1_2 / 2) * lw - iy};
	var lower = {
		x: a + (l.h + l.d - l.w) / 2 + Math.SQRT1_2 * lw + 2 * ix,
		y: t.h - a - (l.h - l.d + l.w) / 2 - Math.SQRT1_2 * lw - 2 * iy
	};
	var larger = TikzUtil.maxDimension(t.h + t.d + t.w, l.h + l.d + l.w);
	var r = minimumRadius(Math.SQRT1_2 * larger + lw / 2 + Math.hypot(2 * ix, 2 * iy), k);
	var s = 0.437 * (r - lw / 2);
	return planAroundText(input.ex, circleGeometry(c, r, outerSep(k), [["lower", lower]]), "at east and west", {
		parts: ["text", "lower"],
		beforeBackground: [
			{
				pieces: [Piece.move({x: c.x - s, y: c.y - s}), Piece.line({x: c.x + s, y: c.y + s})],
				fill: false,
				stroke: true
			}
		]
	});
}

/**
 * The declaration of ellipse split (1373-1469): an ellipse whose upper half has the text, its lower half the part
 * lower (\nodeparts{text,lower}). Its radii \radii are √2 times the larger half width and the larger height of the
 * two boxes with the inner seps (twice the inner ysep and half the line width along y), at least the half of the
 * minimum size, with the outer seps added (1375-1409); its center \centerpoint below the text and the anchor lower
 * \lower below the center, as those of circle split (1410-1425); the geometry of an ellipse (EllipseGeometry) with the
 * anchor lower, and the levels at the x of east and west (1426-1441); its background path has the line across the
 * ellipse through the center after it (1450-1458).
 */
export function ellipseSplit(input: ShapeInput): ShapePlan {
	var t = boxOf(input.boxes, "text"),
		l = boxOf(input.boxes, "lower"),
		k = input.keys,
		lw = input.lw;
	var ix = k.get("innerXsep"),
		iy = k.get("innerYsep");
	var Y = 2 * iy + lw / 2;
	var o = outerSeps(k);
	// (PGF writes √2 as 1.414213: section 39, policy-numbers)
	var half = {
		x: Math.SQRT2 * TikzUtil.maxDimension(t.w / 2 + ix, l.w / 2 + ix),
		y: Math.SQRT2 * TikzUtil.maxDimension(t.h + t.d + Y, l.h + l.d + Y)
	};
	var R = Geometry.add(minimumHalfSizes(half, k), o);
	var c = {x: t.w / 2, y: -iy - t.d - lw / 2};
	var lower = {x: t.w / 2 - l.w / 2, y: -2 * iy - lw - t.d - l.h};
	var line = [Piece.move({x: c.x - (R.x - o.x), y: c.y}), Piece.line({x: c.x + (R.x - o.x), y: c.y})];
	return planAroundText(
		input.ex,
		withLines(ellipseGeometry(c, R, o, [["lower", lower]]), [], line),
		"at east and west",
		{
			parts: ["text", "lower"]
		}
	);
}

/**
 * The declaration of diamond split (311-415): a diamond whose upper half has the text, its lower half the part lower
 * (\nodeparts{text,lower}). Its outer corner \outernortheast is DiamondCorner of the larger width and the larger
 * height of the two boxes, with the inner seps of the part lower only (the whole width and height, not their halves:
 * 320-377); PGF puts its center at the origin, its text anchor \text a quarter of the height of the text above it and
 * its anchor lower \loweranchor 1.25 times the height of the lower part below it, each beyond the outer ysep (378-392:
 * the same anchors relative to one another, around the text at the origin, as diamond); the geometry of diamond
 * (DiamondGeometry) with the anchor lower, without the levels (393-405); its background path has the line across the
 * diamond through the center, to the outer xsep inside its outer corners, before it (408-414).
 */
export function diamondSplit(input: ShapeInput): ShapePlan {
	var t = boxOf(input.boxes, "text"),
		l = boxOf(input.boxes, "lower"),
		k = input.keys;
	var o = outerSeps(k);
	// (\pgfmathmax@ compares the numbers: section 39, policy-numbers)
	var X = diamondCorner(
		{x: Math.max(t.w, l.w + k.get("innerXsep")), y: Math.max(t.h + t.d, l.h + l.d + k.get("innerYsep"))},
		input
	);
	var c = {x: t.w / 2, y: -(t.h + t.d) / 4 - o.y};
	var lower = {x: c.x - l.w / 2, y: c.y - 1.25 * (l.h + l.d) - o.y};
	var line = [Piece.move({x: c.x - X.x + o.x, y: c.y}), Piece.line({x: c.x + X.x - o.x, y: c.y})];
	return planAroundText(input.ex, withLines(diamondGeometry(c, X, o, [["lower", lower]]), line, []), "none", {
		parts: ["text", "lower"]
	});
}

/**
 * The axes of the parts of a rectangle split in one of its directions: the parts follow one another along one axis and
 * are aligned across the other. point(a, c) is the point of a along the parts and c across them; a box takes before(b)
 * and after(b) along the parts about its origin, and spans low(b) to high(b) across them; the names of the anchors of
 * a part at the low and the high side across; whether half the line width is at the ends along the parts; and the side
 * at which a word of the alignment puts a box (or at the base of the boxes, or in the middle). Vertically, the parts
 * follow one another down, and their boxes are aligned along x (812-948); horizontally, they follow one another to the
 * right, and are aligned along y (669-807).
 */
interface SplitAxes {
	readonly along: "x" | "y";
	readonly across: "x" | "y";
	readonly point: (a: number, c: number) => Point;
	readonly before: (b: BoxSize) => number;
	readonly after: (b: BoxSize) => number;
	readonly low: (b: BoxSize) => number;
	readonly high: (b: BoxSize) => number;
	readonly lowName: string;
	readonly highName: string;
	readonly lineAtEnds: boolean;
	readonly align: (w: PartAlign) => "low" | "high" | "base" | "middle";
}

const SPLIT_AXES: {readonly [horizontal in "true" | "false"]: SplitAxes} = {
	false: {
		along: "y",
		across: "x",
		point: (a, c) => ({x: c, y: -a}),
		before: (b) => b.h,
		after: (b) => b.d,
		low: () => 0,
		high: (b) => b.w,
		lowName: "west",
		highName: "east",
		lineAtEnds: true,
		align: (w) => (w === "left" ? "low" : w === "right" ? "high" : "middle")
	},
	true: {
		along: "x",
		across: "y",
		point: (a, c) => ({x: a, y: c}),
		before: () => 0,
		after: (b) => b.w,
		low: (b) => -b.d,
		high: (b) => b.h,
		lowName: "south",
		highName: "north",
		lineAtEnds: false,
		align: (w) => (w === "bottom" ? "low" : w === "top" ? "high" : w === "base" ? "base" : "middle")
	}
};

/** A part of a rectangle split that it places: its name, its number (from 0), its box, and its place along and across. */
interface SplitPart {
	readonly name: PartName;
	readonly i: number;
	readonly box: BoxSize;
	readonly a: number;
	readonly c: number;
}

/** Whether a box is empty: its width, height and depth are all 0 (as \ifdim compares them, 583-608). */
function emptyBox(b: BoxSize): boolean {
	return [b.w, b.h, b.d].every((x) => TikzUtil.sameDimension(x, 0));
}

/**
 * The declaration of rectangle split (546-1366): a rectangle split into its parts one to n (rectangle split parts:
 * \nodeparts of the names of the boxes, text for one, 1264-1275), along its axes (SplitAxes, by rectangle split
 * horizontal).
 * - An empty part takes the box of the size of the keys of an empty part, unless empty parts are ignored: then it is not
 *   placed, except the text part (583-608; section 38, issue-rectangle-split-empty-part).
 * - Across, the boxes span the size from the lowest to the highest of them, at least the minimum size across without
 *   the inner seps (641-657), and each is put by its alignment (the item of its number in rectangle split part align,
 *   NthOrLast); along, the first part has its origin at the origin, and each next part follows the one placed before
 *   it beyond the inner seps and the line width (669-732, 812-867).
 * - The corners are beyond the inner and the outer seps of the parts at the ends, and half the line width along the
 *   parts when they are split vertically (736-755, 871-892); the geometry of rectangle about them, with the levels at
 *   the x of east and west, and base and mid at the middle of the text part (950-1038).
 * - Each placed part has the anchor of its name at its origin, and those of its sides across at the middle of its box
 *   along; each but the last one has its split beyond its box, the inner sep and half the line width, with the anchors
 *   of the split at the center and at its sides across (764-807, 901-948).
 * - The background path is the rectangle without the outer seps, with the line of each split across it when the splits
 *   are drawn (1197-1240); the fills of the parts (rectangle split use custom fill) are the rectangles between their
 *   splits, each filled with the item of its number in rectangle split part fill (none: not filled), before the
 *   background path, with only the outer corners rounded (1039-1196; between the splits: section 38,
 *   issue-rectangle-split-part-fill).
 */
export function rectangleSplit(input: ShapeInput): ShapePlan {
	var k = input.keys,
		lw = input.lw;
	var axes = SPLIT_AXES[k.get("rectangleSplitHorizontal") ? "true" : "false"];
	var A = axes.along,
		C = axes.across;
	var inner = {x: k.get("innerXsep"), y: k.get("innerYsep")},
		o = outerSeps(k),
		minimum = {x: k.get("minimumWidth"), y: k.get("minimumHeight")};
	var ignore = k.get("rectangleSplitIgnoreEmptyParts");
	var empty: BoxSize = {
		w: k.get("rectangleSplitEmptyPartWidth"),
		h: k.get("rectangleSplitEmptyPartHeight"),
		d: k.get("rectangleSplitEmptyPartDepth")
	};
	var boxes = numberedParts(k.get("rectangleSplitParts")).flatMap(function (name, i) {
		var b = boxOf(input.boxes, name);
		return !emptyBox(b) ? [{name, i, box: b as BoxSize}] : ignore && i > 0 ? [] : [{name, i, box: empty}];
	});
	var n = k.get("rectangleSplitParts");
	var high = TikzUtil.maxDimension(0, ...boxes.map((p) => axes.high(p.box))),
		low = TikzUtil.maxDimension(0, ...boxes.map((p) => -axes.low(p.box)));
	var size = TikzUtil.maxDimension(high + low, minimum[C] - 2 * inner[C]);
	var aligns = k.get("rectangleSplitPartAlign");
	var across = function (b: BoxSize, i: number): number {
		switch (axes.align(nthOrLast(aligns, i))) {
			case "low":
				return -axes.low(b);
			case "high":
				return size - axes.high(b);
			case "base":
				return (size - high + low) / 2;
			default:
				return (size - axes.high(b) - axes.low(b)) / 2;
		}
	};
	var off = across(boxes[0]!.box, 0);
	var parts: SplitPart[] = [];
	boxes.forEach(function (p, j) {
		var last = parts[j - 1];
		var a = last === undefined ? 0 : last.a + axes.after(last.box) + 2 * inner[A] + lw + axes.before(p.box);
		parts.push({...p, a: a, c: across(p.box, p.i) - off});
	});
	var first = parts[0]!,
		final = parts[parts.length - 1]!;
	var ends = axes.lineAtEnds ? lw / 2 : 0;
	var start = -axes.before(first.box) - inner[A] - o[A] - ends,
		end = final.a + axes.after(final.box) + inner[A] + o[A] + ends;
	var cLow = -off - inner[C] - o[C],
		cHigh = size - off + inner[C] + o[C];
	var p1 = axes.point(start, cLow),
		p2 = axes.point(end, cHigh);
	var sw = {x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y)},
		ne = {x: Math.max(p1.x, p2.x), y: Math.max(p1.y, p2.y)};
	var middle = (cLow + cHigh) / 2;
	// (the place of the split after a part along, for each but the last part)
	var split = (p: SplitPart): number | undefined =>
		p.i < n - 1 ? p.a + axes.after(p.box) + inner[A] + lw / 2 : undefined;
	var anchors: AnchorEntries = parts.flatMap(function (p) {
		var m = p.a + (axes.after(p.box) - axes.before(p.box)) / 2;
		var s = split(p);
		return [
			// (the anchor text is that of the frame, the origin of the text part)
			...(p.name === "text" ? [] : [[p.name, axes.point(p.a, p.c)] as const]),
			[`${p.name} ${axes.lowName}`, axes.point(m, cLow)] as const,
			[`${p.name} ${axes.highName}`, axes.point(m, cHigh)] as const,
			...(s === undefined
				? []
				: ([
						[`${p.name} split`, axes.point(s, middle)],
						[`${p.name} split ${axes.lowName}`, axes.point(s, cLow)],
						[`${p.name} split ${axes.highName}`, axes.point(s, cHigh)]
					] as const))
		];
	});
	var drawnLow = cLow + o[C],
		drawnHigh = cHigh - o[C];
	var lines = !k.get("rectangleSplitDrawSplits")
		? []
		: parts.flatMap(function (p) {
				var s = split(p);
				return s === undefined ? [] : [Piece.move(axes.point(s, drawnHigh)), Piece.line(axes.point(s, drawnLow))];
			});
	var t = boxOf(input.boxes, "text");
	return planOnFrame(
		textFrameAt(t.w / 2, 0.5 * input.ex),
		withLines(rectangleGeometry(sw, ne, rectanglePath(sw, ne, o), anchors), [], lines),
		"at east and west",
		{
			parts: parts.map((p) => p.name),
			behindBackground: k.get("rectangleSplitUseCustomFill")
				? partFills(parts, k.get("rectangleSplitPartFill"), axes, {
						start: start + o[A],
						end: end - o[A],
						low: drawnLow,
						high: drawnHigh,
						split: split
					})
				: []
		}
	);
}

/**
 * The fills of the parts of a rectangle split (1039-1196): for each placed part whose item in the fills (NthOrLast of
 * its number) is a color, the rectangle across the drawn sides, along from the split before it (the drawn end for the
 * first part) to its own split (the drawn end for the last part), filled with that color; its corners at the ends of
 * the shape are rounded with the rounded corners of the node, the others are not.
 */
function partFills(
	parts: readonly SplitPart[],
	fills: readonly (Color | undefined)[],
	axes: SplitAxes,
	drawn: {start: number; end: number; low: number; high: number; split: (p: SplitPart) => number | undefined}
): ShapeUse[] {
	var corner = (rounded: boolean, p: Point): Piece => (rounded ? Piece.line(p) : Piece.plain({op: "L", p: p}));
	return parts.flatMap(function (p, j) {
		var color = nthOrLast(fills, p.i);
		if (color === undefined) {
			return [];
		}
		var first = j === 0,
			last = j === parts.length - 1;
		var a = first ? drawn.start : drawn.split(parts[j - 1]!)!,
			b = last ? drawn.end : drawn.split(p)!;
		return [
			{
				pieces: [
					Piece.move(axes.point(b, drawn.low)),
					corner(first, axes.point(a, drawn.low)),
					corner(first, axes.point(a, drawn.high)),
					corner(last, axes.point(b, drawn.high)),
					last ? Piece.close() : Piece.plain({op: "Z"})
				],
				fill: true,
				stroke: false,
				fillColor: color
			}
		];
	});
}
