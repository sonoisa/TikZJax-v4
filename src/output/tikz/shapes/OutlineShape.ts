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
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the geometry of the shapes on an outline (their compass on the
 *    border, the polygon of the named corners with their points drawn and on the border), and one frame of the shapes
 *    that turn (the incircle, the rounding of the angle and the half sizes swapped with the inner seps).
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The procedures that the shapes whose border is an outline share (section 28 of the specification, the shapes on an
// outline), which the libraries shapes.geometric, shapes.misc, shapes.symbols and shapes.arrows declare: their geometry
// on an outline, their polygons of named corners, and the frame of the shapes that turn.

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import {compassOnBorder} from "../NodeShapes.js";
import type {Compass, ShapeGeometry, ShapeKeys} from "../NodeShapes.js";
import {Outlines} from "./Outline.js";
import type {Outline} from "./Outline.js";

/** The own anchors of a shape: the names and the points, in no order. */
export type AnchorEntries = Iterable<readonly [string, Point]>;

/**
 * OutlineGeometry(c, L, path, anchors, s): the geometry of a shape on the outline L around its center c: its compass on
 * its border (CompassOnBorder(L, c, s); s is (1, 1) unless the shape says), its own anchors and its background path.
 */
export function outlineGeometry(
	c: Point,
	outline: Outline,
	path: readonly Piece[],
	anchors: AnchorEntries,
	scale: Point = {x: 1, y: 1}
): ShapeGeometry {
	return withCompass(c, outline, compassOnBorder(outline, c, scale), path, anchors);
}

/**
 * WithCompass(c, L, compass, path, anchors): the geometry of a shape of the center c on the outline L whose compass the
 * shape finds itself, with its own anchors and its path.
 */
export function withCompass(
	c: Point,
	outline: Outline,
	compass: Compass,
	path: readonly Piece[],
	anchors: AnchorEntries
): ShapeGeometry {
	return {center: c, outline: outline, compass: compass, anchors: anchors, background: () => [...path]};
}

/**
 * A point of a polygon, drawn (on the background path), and on the border (the drawn point moved out by the outer
 * seps, as the shape applies them).
 */
export interface CornerPoints {
	readonly drawn: Point;
	readonly border: Point;
}

/** A corner of a polygon: the name of the anchor at it, if it has one, and its points drawn and on the border. */
export interface Corner extends CornerPoints {
	readonly name: string | undefined;
}

/** A corner of a polygon as the shape makes it: the name of the anchor at it, if it has one, and its point drawn. */
export type NamedCorner = readonly [string | undefined, Point];

/**
 * OffsetCorners(corners, o): the corners with their points on the border of the polygon of the drawn points moved out
 * by the distance o (Offset), which the shape gives (the larger outer sep for the shapes that PGF moves out by it on
 * every side).
 */
export function offsetCorners(corners: readonly NamedCorner[], o: number): Corner[] {
	var border = Outlines.offset(
		corners.map(([, p]) => p),
		o
	);
	return corners.map(([name, p], i) => ({name: name, drawn: p, border: border[i]!}));
}

/**
 * PolygonGeometry(c, corners, more, compass): the geometry of the polygon of the corners around the center c: its
 * outline the closed polygon of their points on the border, and its background path the closed polygon of the drawn
 * points; its own anchors each named corner at its point on the border (every one of them, so that MakeAnchors finds a
 * name given twice), and those that more finds from them (by the table of their names); its compass on its border
 * (CompassOnBorder), or the compass that the shape finds itself (diamond, chamfered rectangle, signal, arrow box).
 */
export function polygonGeometry(
	c: Point,
	corners: readonly Corner[],
	more: (named: ReadonlyMap<string, Point>) => AnchorEntries = () => [],
	compass?: Compass
): ShapeGeometry {
	var declared = corners.flatMap((k) => (k.name === undefined ? [] : [[k.name, k.border] as const]));
	var outline = Outlines.polygon(corners.map((k) => k.border)),
		path = closedPath(corners.map((k) => k.drawn)),
		anchors = [...declared, ...more(new Map(declared))];
	return compass === undefined
		? outlineGeometry(c, outline, path, anchors)
		: withCompass(c, outline, compass, path, anchors);
}

/** The anchors in the middles of the named points: each the name of its anchor and the names of its two ends. */
export function middles(named: ReadonlyMap<string, Point>, sides: readonly (readonly [string, string, string])[]): AnchorEntries {
	return sides.map(([name, a, b]) => [name, Outlines.middle(named.get(a)!, named.get(b)!)] as const);
}

/** The radius of the incircle of the half sizes h: √2 times the larger (trapezium 966-970, star 396-404, and the others). */
export function incircleRadius(h: Point): number {
	return Math.SQRT2 * TikzUtil.maxDimension(h.x, h.y);
}

/**
 * The half axes of the ellipse through the corners of the box of the half sizes h, of the same aspect: √2 times each
 * (ellipse, pgflibraryshapes.geometric.code.tex 14-44; cloud and starburst, pgflibraryshapes.symbols.code.tex 613-650,
 * 151-244; one constant for the three that PGF writes, section 39, policy-numbers).
 */
export function cornerEllipse(h: Point): Point {
	return Geometry.mul(Math.SQRT2, h);
}

/**
 * The frame of a shape whose border turns (shape border rotate, pgfmoduleshapes.code.tex 923-930): the half sizes X
 * and Y that the shape is made around, the inner ysep along its Y, and the angle of the turn. With shape border uses
 * incircle, X and Y are both the radius of the incircle and the angle is as written; otherwise X and Y are the half
 * sizes, and the angle is rounded to a multiple of 90 (the angle taken to [0, 360), its whole degrees, the nearest
 * multiple, halves up; section 38, issue-shape-border-rotate-negative), and at 90 and 270 X and Y are swapped with the
 * inner seps, so that the turned shape fits the text (trapezium 956-999, cylinder 4044-4073, and the same in the other
 * shapes).
 */
export interface BorderFrame {
	readonly X: number;
	readonly Y: number;
	readonly innerYsep: number;
	readonly rotate: number;
	readonly incircle: boolean;
}

/** The frame of a shape of the half sizes h with the keys k (BorderFrame). */
export function borderFrame(h: Point, k: ShapeKeys): BorderFrame {
	var theta = k.get("shapeBorderRotate");
	if (k.get("shapeBorderUsesIncircle")) {
		var t = incircleRadius(h);
		return {X: t, Y: t, innerYsep: k.get("innerYsep"), rotate: theta, incircle: true};
	}
	var rotate = Math.floor((Math.trunc(Outlines.mod360(theta)) + 45) / 90) * 90;
	return rotate === 90 || rotate === 270
		? {X: h.y, Y: h.x, innerYsep: k.get("innerXsep"), rotate: rotate, incircle: false}
		: {X: h.x, Y: h.y, innerYsep: k.get("innerYsep"), rotate: rotate, incircle: false};
}

/** One degree in radians, for the angles of the shapes, which PGF writes in degrees. */
export const RAD = Math.PI / 180;

/** The cotangent of θ degrees. */
export function cot(theta: number): number {
	var d = Geometry.dir(theta);
	return d.x / d.y;
}

/** The closed path through the points. */
export function closedPath(points: readonly Point[]): Piece[] {
	return [Piece.move(points[0]!), ...points.slice(1).map(Piece.line), Piece.close()];
}

/**
 * Turn(p) of the shape of the center c turned by θ (the angle of BorderFrame): the point p of the shape, given from c
 * before the shape is turned, moved to its place in the shape turned about c by θ degrees anticlockwise.
 */
export function turn(c: Point, theta: number, p: Point): Point {
	return Outlines.rotateAround(Geometry.add(c, p), c, theta);
}

/**
 * TurnVector(v) of the shape turned by θ: the vector v (a half axis of an arc) turned by θ degrees anticlockwise; it
 * has no place, so it is not moved by the center.
 */
export function turnVector(theta: number, v: Point): Point {
	return Outlines.rotateAround(v, {x: 0, y: 0}, theta);
}
