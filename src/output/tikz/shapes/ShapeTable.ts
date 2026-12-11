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

// The table of the shapes by their names (section 28 of the specification), made from the declarations of the files
// of this directory.

import {NameTable} from "../../../core/tikz/NameTable.js";
import {placedAnywhere} from "../NodeShapes.js";
import type {ShapeDeclaration, ShapeInput, ShapePlanner} from "../NodeShapes.js";
import {cloudCallout, ellipseCallout, rectangleCallout} from "./Callouts.js";
import {circle, coordinate, rectangle} from "./Core.js";
import {
	circularSector,
	cylinder,
	dart,
	diamond,
	ellipse,
	isoscelesTriangle,
	kite,
	regularPolygon,
	semicircle,
	star,
	trapezium
} from "./Geometric.js";
import {chamferedRectangle, crossOut, roundedRectangle, strikeOut} from "./Misc.js";
import {arrowBox, doubleArrow, singleArrow} from "./Arrows.js";
import {circleSolidus, circleSplit, diamondSplit, ellipseSplit, rectangleSplit} from "./Multipart.js";
import {
	cloud,
	correctForbiddenSign,
	forbiddenSign,
	magneticTape,
	magnifyingGlass,
	signal,
	starburst,
	tape
} from "./Symbols.js";

/**
 * The shapes whose plans do not depend on where their nodes are placed, by their names: each is the declaration
 * PlacedAnywhere of its planner.
 */
const PLANNED_SHAPES: Record<string, ShapePlanner> = {
	"rectangle": rectangle,
	"circle": circle,
	"coordinate": coordinate,
	"ellipse": ellipse,
	"diamond": diamond,
	"star": star,
	"regular polygon": regularPolygon,
	"trapezium": trapezium,
	"semicircle": semicircle,
	"isosceles triangle": isoscelesTriangle,
	"kite": kite,
	"dart": dart,
	"circular sector": circularSector,
	"cylinder": cylinder,
	"rounded rectangle": roundedRectangle,
	"cross out": crossOut,
	"strike out": strikeOut,
	"chamfered rectangle": chamferedRectangle,
	"forbidden sign": forbiddenSign,
	"correct forbidden sign": correctForbiddenSign,
	"magnifying glass": magnifyingGlass,
	"starburst": starburst,
	"cloud": cloud,
	"signal": signal,
	"tape": tape,
	"magnetic tape": magneticTape,
	"single arrow": singleArrow,
	"double arrow": doubleArrow,
	"arrow box": arrowBox,
	"circle split": circleSplit,
	"circle solidus": circleSolidus,
	"ellipse split": ellipseSplit,
	"diamond split": diamondSplit,
	"rectangle split": rectangleSplit
};

/**
 * The shapes by their names (\pgfdeclareshape: pgf@sh@s@<name>): the shape of a node, the names that the unknown keys
 * of /tikz/ take as shapes (tikz.code.tex 1678-1684), and the check of \tikz@@fig@main (3850-3852): each declaration
 * makes the shape from the boxes of the parts and the keys, in its two stages (ShapeMeasure): the planned shapes, and
 * the callouts, whose pointer may be a point of the picture.
 */
export const Shapes = new NameTable(
	"shape",
	new Map(
		Object.entries<ShapeDeclaration>({
			...Object.fromEntries(
				Object.entries(PLANNED_SHAPES).map(([n, planner]) => [
					n,
					(input: ShapeInput) => placedAnywhere(planner(input))
				])
			),
			"rectangle callout": rectangleCallout,
			"ellipse callout": ellipseCallout,
			"cloud callout": cloudCallout
		})
	)
);
