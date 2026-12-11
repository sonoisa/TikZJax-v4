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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarybackgrounds.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, used under the LaTeX Project Public License
 *    1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; on background layer, the frame of a picture (its seps, the
 *    range found once in a picture) and the parts of the background drawn from it, written over the AST of
 *    TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library backgrounds of the evaluation (Part II of docs/tikz_language_specification.html, sections 21 and 26):
// the scopes on the background layer, and the background of a picture (show background rectangle and the others).
// A library of eval/lib/, the last layer of the evaluation.

import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST, isMissing} from "../../../../input/tikz/TikzNodes.js";
import type {Rect} from "../../../../util/tikz/Geometry.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Anchor} from "../../NodeShapes.js";
import {findNodeAsWritten, nodeAnchor} from "../Coordinates.js";
import {Read, withReadValue} from "../../Read.js";
import {layerCanvasScope, onLayer, useOptions} from "../Scopes.js";
import {pathOf} from "./MadePath.js";

/** The fields of Λ of the library: the seps of the frame of a picture (section 26). */
interface BackgroundEnvFields {
	frameXSep: KeyArg<AST.Expr>;
	frameYSep: KeyArg<AST.Expr>;
	outerFrameXSep: KeyArg<AST.Expr>;
	outerFrameYSep: KeyArg<AST.Expr>;
}

/** The frame of a picture: the inner and the outer rectangle, in the coordinates of the canvas. */
interface Frame {
	readonly inner: Rect;
	readonly outer: Rect;
}

/** The fields of Γ of the library. */
interface BackgroundPictureFields {
	// Γ.backgroundFrame: the frame of the picture, found by the first part of its background (⊥ before)
	backgroundFrame: Frame | undefined;
}

declare module "../../Env.js" {
	interface Env extends BackgroundEnvFields {}
}

declare module "../../DrawingContext.js" {
	interface DrawingContext extends BackgroundPictureFields {}
}

// (the seps as written, 1ex inside and 0ex outside: tikzlibrarybackgrounds.code.tex 43-44, 49-50)
Env.initializers.push(function (env) {
	var seps: BackgroundEnvFields = {
		frameXSep: Code.xFull("1ex"),
		frameYSep: Code.xFull("1ex"),
		outerFrameXSep: Code.xFull("0ex"),
		outerFrameYSep: Code.xFull("0ex")
	};
	Object.assign(env, seps);
});
DrawingContext.initializers.push(function (context) {
	var frame: BackgroundPictureFields = {backgroundFrame: undefined};
	Object.assign(context, frame);
});

// (the keys keep the values as written, which BackgroundFrame reads: tikzlibrarybackgrounds.code.tex 40-50)
Keys.define("/tikz/inner frame sep", function (c, v) {
	c.env.frameXSep = v;
	c.env.frameYSep = v;
});
Keys.define("/tikz/inner frame xsep", function (c, v) {
	c.env.frameXSep = v;
});
Keys.define("/tikz/inner frame ysep", function (c, v) {
	c.env.frameYSep = v;
});
Keys.define("/tikz/outer frame sep", function (c, v) {
	c.env.outerFrameXSep = v;
	c.env.outerFrameYSep = v;
});
Keys.define("/tikz/outer frame xsep", function (c, v) {
	c.env.outerFrameXSep = v;
});
Keys.define("/tikz/outer frame ysep", function (c, v) {
	c.env.outerFrameYSep = v;
});

// ---- on background layer

// (a code of the scope that enters the background layer with the keys of the layer, and one that leaves it at the end
// of the scope: tikzlibrarybackgrounds.code.tex 20-27)
Keys.define("/tikz/on background layer", function (c, v) {
	c.env.atBeginScope = c.env.atBeginScope.concat([
		{
			kind: "enter",
			around: function (hc, rest) {
				backgroundLayer(hc as DrawingContext, v, rest);
			}
		}
	]);
	c.env.atEndScope = c.env.atEndScope.concat([{kind: "leave"}]);
});

/** BackgroundLayer(o, f): f on the background layer that on background layer starts, with the keys o of the layer. */
/** @spec BackgroundLayer */
function backgroundLayer(context: DrawingContext, keys: KeyArg<AST.KeyList | AST.Missing>, f: () => void): void {
	/** @branch BackgroundLayer[run] */
	onLayer(context, "background", () =>
		context.env.withOptionList(function () {
			// (the layer starts with no drawing code of options and uses those of its keys:
			// \let\tikz@options=\pgfutil@empty … \tikz@options, tikzlibrarybackgrounds.code.tex 23-25)
			withReadValue(context, keys, function (x) {
				var options = new AST.Options(isMissing(x) ? new AST.KeyList(List.empty) : x);
				Keys.styledOptions(context, [Keys.styleTry("every on background layer")], List.empty.prepend(options));
			});
			useOptions(context, []);
			layerCanvasScope(context, f);
		})
	);
}

// ---- the background of a picture

/** A part of the background of a picture, which show background <part> draws with the style background <part>. */
type Part = "rectangle" | "top" | "bottom" | "left" | "right" | "grid";

/**
 * Parts(p, I, O): the elements of the path of the part p (tikzlibrarybackgrounds.code.tex 105-145), from the inner
 * rectangle I and the outer rectangle O of the frame: the inner rectangle, a line of a side of I between the sides of
 * O, or the grid of I. The one table of the parts.
 */
/** @spec Parts */
function parts(p: Part, I: Rect, O: Rect): AST.PathElemType[] {
	switch (p) {
		case "rectangle":
			return [move(I.x0, I.y0), new AST.Path.Rectangle(target(I.x1, I.y1))];
		case "top":
			return [move(O.x0, I.y1), line(O.x1, I.y1)];
		case "bottom":
			return [move(O.x0, I.y0), line(O.x1, I.y0)];
		case "left":
			return [move(I.x0, O.y0), line(I.x0, O.y1)];
		case "right":
			return [move(I.x1, O.y0), line(I.x1, O.y1)];
		case "grid":
			return [move(I.x0, I.y0), new AST.Path.Grid(Option.empty, target(I.x1, I.y1))];
	}
}

/** ⟪(x,y)⟫ as the start of a path: a point of the canvas (pt). */
function move(x: number, y: number): AST.PathElemType {
	return new AST.Path.Move(AST.pointCoord({x: x, y: y}));
}

/** ⟪-- (x,y)⟫. */
function line(x: number, y: number): AST.PathElemType {
	return new AST.Path.Line(new AST.Path.ToPoint(List.empty, AST.pointCoord({x: x, y: y})));
}

/** The target (x,y) of rectangle and grid. */
function target(x: number, y: number): AST.Path.ToPoint {
	return new AST.Path.ToPoint(List.empty, new AST.Target(AST.pointCoord({x: x, y: y})));
}

/**
 * The key show background p: it adds the drawing of the part p after the codes of the end of the picture before it
 * (tikzlibrarybackgrounds.code.tex 65-70).
 */
function showBackground(p: Part) {
	return function (c: DrawingContext): void {
		c.env.atEndPicture = c.env.atEndPicture.concat([
			{
				kind: "run",
				run: function (hc) {
					backgroundPart(hc as DrawingContext, p);
				}
			}
		]);
	};
}
Keys.define("/tikz/show background rectangle", showBackground("rectangle"));
Keys.define("/tikz/show background top", showBackground("top"));
Keys.define("/tikz/show background bottom", showBackground("bottom"));
Keys.define("/tikz/show background left", showBackground("left"));
Keys.define("/tikz/show background right", showBackground("right"));
Keys.define("/tikz/show background grid", showBackground("grid"));

/**
 * BackgroundPart(p): the part p of the background of the picture, on the background layer (OnLayer: every on
 * background layer is not used; \tikz@background@framed and the others, tikzlibrarybackgrounds.code.tex 105-145). The
 * transformation is reset in the group of the part, before its path (76), so that every path and the options of the
 * path apply after it, and the later codes of the end of the picture keep the transformation of the picture.
 */
/** @spec BackgroundPart */
function backgroundPart(context: DrawingContext, p: Part): void {
	/** @branch BackgroundPart[run] */
	var frame = backgroundFrame(context);
	var elements = parts(p, frame.inner, frame.outer);
	context.group(function () {
		Keys.keys(context, Code.keys("reset cm"));
		onLayer(context, "background", function () {
			context.statements(pathOf(Code.keys(`style=background ${p}`), elements));
		});
	});
}

/**
 * BackgroundFrame(): the frame of the picture, found once, by its first part (tikzlibrarybackgrounds.code.tex 75-103):
 * the range of the picture so far, the node current bounding box (whose corners are the range in the canvas), grown by
 * the inner seps, and that grown by the outer seps, which are read then. A picture that has counted nothing has no
 * such node, which is an error as in any reference to it (section 38, issue-empty-box).
 */
/** @spec BackgroundFrame */
function backgroundFrame(context: DrawingContext): Frame {
	/** @branch BackgroundFrame[run] */
	if (context.backgroundFrame === undefined) {
		/** @branch BackgroundFrame[if Γ.backgroundFrame = ⊥] */
		var range = findNodeAsWritten(context, "current bounding box").node;
		var sw = nodeAnchor(context, range, Anchor.named("south west")),
			ne = nodeAnchor(context, range, Anchor.named("north east"));
		var box = {x0: sw.x, y0: sw.y, x1: ne.x, y1: ne.y};
		var env = context.env;
		var inner = grown(box, Read.length(context, env.frameXSep), Read.length(context, env.frameYSep));
		var outer = grown(inner, Read.length(context, env.outerFrameXSep), Read.length(context, env.outerFrameYSep));
		context.backgroundFrame = {inner: inner, outer: outer};
	}
	return context.backgroundFrame;
}

/** The rectangle r grown by x on its left and right, and by y below and above. */
function grown(r: Rect, x: number, y: number): Rect {
	return {x0: r.x0 - x, y0: r.y0 - y, x1: r.x1 + x, y1: r.y1 + y};
}
