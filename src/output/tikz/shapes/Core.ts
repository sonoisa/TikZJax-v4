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
 *    tex/generic/pgf/basiclayer/pgfcorepathconstruct.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the shapes rectangle, circle and coordinate as plans (their
 *    frames, and the geometries of the box and of the circle: compasses, outlines of their borders and background
 *    paths), the background paths made by the constructions of the path (src/util/tikz/PathConstruction.ts) as PGF
 *    makes them (\pgfpathrectanglecorners, \pgfpathcircle).
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The shapes that PGF declares in its module of the shapes (pgfmoduleshapes.code.tex): rectangle, circle and
// coordinate (section 28 of the specification), and the geometries of the box and of the circle, which the other
// shapes of those forms and the defined nodes use.

import type {Point} from "../../../util/tikz/Geometry.js";
import {Piece} from "../../../util/tikz/PathConstruction.js";
import {
	NO_BACKGROUND,
	ORIGIN,
	boxCompass,
	boxOf,
	circleCompass,
	compassOf,
	halfSizes,
	minimumHalfSizes,
	minimumRadius,
	outerSep,
	outerSeps,
	planAroundText,
	textCenter
} from "../NodeShapes.js";
import type {ShapeGeometry, ShapeInput, ShapePlan} from "../NodeShapes.js";
import {Outlines} from "./Outline.js";
import type {AnchorEntries} from "./OutlineShape.js";

/**
 * RectangleGeometry(sw, ne, path): the geometry of the box of the corners sw and ne (with the outer seps): its center
 * the middle of the box, its compass on the corners and the middles of its sides (1027-1071), its outline the box
 * (\pgfpointborderrectangle, 1072-1094), and its background path path (RectanglePath for rectangle, none for the shapes
 * that inherit the anchors and the border of rectangle without its background path: cross out and strike out), with the
 * own anchors of the shape (none unless it says: the parts of rectangle split).
 */
export function rectangleGeometry(
	sw: Point,
	ne: Point,
	path: ShapeGeometry["background"],
	anchors: AnchorEntries = []
): ShapeGeometry {
	return {
		center: Outlines.middle(sw, ne),
		outline: Outlines.polygon([sw, {x: ne.x, y: sw.y}, ne, {x: sw.x, y: ne.y}]),
		compass: boxCompass(sw, ne),
		anchors: anchors,
		background: path
	};
}

/**
 * RectanglePath(sw, ne, o): the background path of rectangle, \pgfpathrectanglecorners of the corners sw and ne without
 * the outer seps o (1095-1102).
 */
export function rectanglePath(sw: Point, ne: Point, o: Point): ShapeGeometry["background"] {
	return (special) => Piece.rectangle({x: sw.x + o.x, y: sw.y + o.y}, {x: ne.x - o.x, y: ne.y - o.y}, special);
}

/**
 * The corners of the box of a rectangle with the outer seps o (\southwest and \northeast, 938-993): the half sizes of
 * the text box with the inner seps, widened to the minimum sizes, around the center c.
 */
export function rectangleCorners(input: ShapeInput): {sw: Point; ne: Point; o: Point} {
	var s = boxOf(input.boxes, "text"),
		k = input.keys;
	var c = textCenter(input),
		o = outerSeps(k);
	var m = minimumHalfSizes(halfSizes(s, k), k);
	var X = m.x + o.x,
		Y = m.y + o.y;
	return {sw: {x: c.x - X, y: c.y - Y}, ne: {x: c.x + X, y: c.y + Y}, o: o};
}

/** The declaration of rectangle (936-1103): the box of its corners, the levels at the x of east and west. */
export function rectangle(input: ShapeInput): ShapePlan {
	var {sw, ne, o} = rectangleCorners(input);
	return planAroundText(input.ex, rectangleGeometry(sw, ne, rectanglePath(sw, ne, o)), "at east and west");
}

/**
 * CircleGeometry(c, r, o, anchors): the geometry of the circle of the center c and the radius r (without the outer sep
 * o, the larger of the two that outerSep gives, 1249-1257): its radius R = r + o, its compass on the circle of R (CircleCompass,
 * 1263-1297), its outline that circle (\pgfpointborderellipse, 1298-1313), its own anchors (none unless the shape
 * says: lower of circle split), and its background path \pgfpathcircle of r (1317-1328).
 */
export function circleGeometry(c: Point, r: number, o: number, anchors: AnchorEntries = []): ShapeGeometry {
	var R = r + o;
	return {
		center: c,
		outline: [Outlines.arc(c, {x: R, y: 0}, {x: 0, y: R}, 0, 360)],
		compass: circleCompass(c, R),
		anchors: anchors,
		background: () => Piece.ellipse(c, {x: r, y: 0}, {x: 0, y: r})
	};
}

/**
 * The circle of circle (\centerpoint and \radius, 1189-1236): the center of the text box, and the length of the vector
 * to the corner of the inner box, widened to the minimum sizes (in the numbers of JavaScript: section 39,
 * policy-numbers).
 */
export function circleOfText(input: ShapeInput): {c: Point; r: number} {
	var s = boxOf(input.boxes, "text"),
		k = input.keys;
	var h = halfSizes(s, k);
	return {c: textCenter(input), r: minimumRadius(Math.hypot(h.x, h.y), k)};
}

/** The declaration of circle (1187-1329): the circle of its text, the levels at the x of east and west. */
export function circle(input: ShapeInput): ShapePlan {
	var {c, r} = circleOfText(input);
	return planAroundText(input.ex, circleGeometry(c, r, outerSep(input.keys)), "at east and west");
}

/**
 * The plan of a coordinate at the point c (847-877): every anchor that it declares (the center, the frame but text,
 * the compass, the levels) and the border are c; it has no part (\nodeparts{}), no outline and no background path.
 */
export function coordinateAt(c: Point): ShapePlan {
	var geometry: ShapeGeometry = {center: c, outline: [], compass: compassOf(() => c), anchors: [], background: NO_BACKGROUND};
	return {
		frame: {text: ORIGIN, base: geometry.center, mid: geometry.center},
		geometry: geometry,
		levels: "at east and west",
		parts: []
	};
}

/** The declaration of coordinate: its saved anchor \centerpoint, the center of the text box (849-855). */
export function coordinate(input: ShapeInput): ShapePlan {
	return coordinateAt(textCenter(input));
}
