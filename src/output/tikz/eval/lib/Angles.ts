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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryangles.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Kroum Tzanev
 *    (tikzlibraryangles.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the pics angle and right angle and their keys, written over the
 *    AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library angles of the evaluation (Part II of docs/tikz_language_specification.html, section 35): the pics angle
// and right angle and their keys. A library of eval/lib/, the last layer of the evaluation.

import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point} from "../../../../util/tikz/Geometry.js";
import {NameText, TikzUtil} from "../../../../util/tikz/TikzUtil.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {Anchor} from "../../NodeShapes.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Read, withReadValue} from "../../Read.js";
import {Made, readKeyValue} from "../../Macros.js";
import {nodeAnchor, findNode} from "../Coordinates.js";
import {nameItem, optionsItem} from "../Nodes.js";
import {pathOf} from "./MadePath.js";

/** The fields of the angles (section 35). */
interface AngleEnvFields {
	angleRadius: KeyArg<AST.Expr>;
	angleEccentricity: KeyArg<AST.Expr>;
}

declare module "../../Env.js" {
	interface Env extends AngleEnvFields {}
}

Env.initializers.push(function (env) {
	var angle: AngleEnvFields = {
		angleRadius: Code.xFull("5mm"),
		angleEccentricity: Code.xFull(".6")
	};
	Object.assign(env, angle);
});

Keys.define("/tikz/angle radius", function (c, v) {
	c.env.angleRadius = v;
});
Keys.define("/tikz/angle eccentricity", function (c, v) {
	c.env.angleEccentricity = v;
});

/** The angle of a pic of the library: its vertex B, the angles s and e of BA and BC, and the radius r (pt). */
interface AngleOfPic {
	B: Point;
	s: number;
	e: number;
	r: number;
}

/** The procedure that makes the marks of a pic of the library from its angle: AngleMarks or RightAngleMarks. */
type AngleMarksOf = (c: DrawingContext, x: AngleOfPic) => void;

// pics/angle and pics/right angle set the setup code of the pic to AngleSetup with their values and their marks, as
// TikZ's setup code \tikz@lib@angle@parse (tikzlibraryangles.code.tex 13-26); the default A--B--C of pics/angle is
// Keys.embeddedDefaults, and pics/right angle has none
Keys.embeddedCodes["/tikz/pics/angle"] = Keys.native("pics/angle", (c) => picsAngle(c, "/tikz/pics/angle", angleMarks));
Keys.embeddedCodes["/tikz/pics/right angle"] = Keys.native("pics/right angle", (c) =>
	picsAngle(c, "/tikz/pics/right angle", rightAngleMarks)
);

/**
 * PicsAngle(c, k, marks): the code of the key k (pics/angle, pics/right angle): the setup code of the pic is AngleSetup
 * of the value, read there (the text of the user, Missing as the empty text; TikZJax gives these keys no computed
 * value), and the marks of the pic.
 */
/** @spec PicsAngle */
function picsAngle(c: DrawingContext, k: string, marks: AngleMarksOf): void {
	/** @branch PicsAngle[run] */
	const range = Keys.currentText(c);
	c.env.picSetup = List.fromArray<AST.StmtType>([
		Keys.native(k, function (s) {
			withReadValue(s, readKeyValue(k, TikzParser.angleValue, range), (x) => marks(s, angleSetup(s, x)));
		})
	]);
}

/**
 * AngleSetup(x): the vertex, the start and end angles and the radius of the angle, in the setup code of the pic, which
 * runs after the transformations of the pic (\tikz@lib@angle@parse, tikzlibraryangles.code.tex 73-96).
 */
/** @spec AngleSetup */
function angleSetup(c: DrawingContext, x: AST.AngleSpec): AngleOfPic {
	/** @branch AngleSetup[run] */
	var env = c.env;
	var r = Read.length(c, env.angleRadius);
	if (TikzUtil.compareDimensions(r, 0) <= 0) {
		/** @branch AngleSetup[if Sp(r) ≤ 0] */
		r = 12;
	}
	var invT = Geometry.inverse(env.T);
	var Q = function (n: AST.Name): Point {
		var N = findNode(c, Read.name(c, n)).node;
		return Geometry.apply(invT, nodeAnchor(c, N, Anchor.named("center")));
	};
	var PA = Q(x.a),
		PB = Q(x.b),
		PC = Q(x.c);
	// (atan2 of pgfmath, and the angles compared as dimensions: tikzlibraryangles.code.tex 91-95)
	var s = Geometry.angle(Geometry.sub(PA, PB));
	var e = Geometry.angle(Geometry.sub(PC, PB));
	if (TikzUtil.compareDimensions(e, s) < 0) {
		/** @branch AngleSetup[if Sp(e) < Sp(s)] */
		s -= 360;
	}
	return {B: PB, s: s, e: e, r: r};
}

/**
 * AngleMarks(B, s, e, r): the background code and the foreground code of the pic angle, the sector and the arc
 * (\tikz@lib@angle@background, \tikz@lib@angle@foreground, tikzlibraryangles.code.tex 30-50).
 */
/** @spec AngleMarks */
function angleMarks(c: DrawingContext, x: AngleOfPic): void {
	/** @branch AngleMarks[run] */
	var env = c.env;
	var P1 = Geometry.add(x.B, Geometry.polar(x.s, x.r));
	// (⟪arc[start angle=⟨s°⟩, end angle=⟨e°⟩, radius=⟨r⟩pt]⟫, the angles TikZJax's, in degrees in any trig format, and
	// the paths ⟪\path[…] ⟨B⟩ -- ⟨P1⟩ ⟨A⟩ -- cycle;⟫ and ⟪\path[…] ⟨P1⟩ ⟨A⟩;⟫, made directly)
	var A = new AST.Path.Arc(
		new AST.Path.ByKeys(
			new Option.Some(
				new AST.Options(
					AST.keyList(
						Keys.madeItem("start angle", Made.angle(x.s)),
						Keys.madeItem("end angle", Made.angle(x.e)),
						Keys.madeItem("radius", Made.number(x.r, "pt"))
					)
				)
			)
		)
	);
	env.picBg = pathOf(Code.keys("pic actions, draw=none"), [
		new AST.Path.Move(AST.pointCoord(x.B)),
		lineTo(P1),
		A,
		new AST.Path.Close(List.empty)
	]);
	var M = Geometry.add(x.B, Geometry.polar((x.s + x.e) / 2, Read.number(c, env.angleEccentricity) * x.r));
	env.picFg = pathOf(Code.keys("pic actions, fill=none, shade=none"), [
		new AST.Path.Move(AST.pointCoord(P1)),
		A
	]).concat(angleText(c, M));
}

/**
 * RightAngleMarks(B, s, e, r): the background code and the foreground code of the pic right angle, the square of side r
 * on BA and BC and its two outer sides (\tikz@lib@rightangle@background, \tikz@lib@rightangle@foreground,
 * tikzlibraryangles.code.tex 52-71).
 */
/** @spec RightAngleMarks */
function rightAngleMarks(c: DrawingContext, x: AngleOfPic): void {
	/** @branch RightAngleMarks[run] */
	var env = c.env;
	var P1 = Geometry.add(x.B, Geometry.polar(x.s, x.r));
	var P2 = Geometry.add(P1, Geometry.polar(x.e, x.r));
	var P3 = Geometry.sub(P2, Geometry.polar(x.s, x.r));
	env.picBg = pathOf(Code.keys("pic actions, draw=none"), [
		new AST.Path.Move(AST.pointCoord(x.B)),
		lineTo(P1),
		lineTo(P2),
		lineTo(P3),
		new AST.Path.Close(List.empty)
	]);
	// (the factor 1.4142136 that TikZ writes: tikzlibraryangles.code.tex 68)
	var M = Geometry.add(x.B, Geometry.polar((x.s + x.e) / 2, Read.number(c, env.angleEccentricity) * 1.4142136 * x.r));
	env.picFg = pathOf(Code.keys("pic actions, fill=none, shade=none"), [
		new AST.Path.Move(AST.pointCoord(P1)),
		lineTo(P2),
		lineTo(P3)
	]).concat(angleText(c, M));
}

/** The element -- ⟨p⟩ of a path, made directly. */
function lineTo(p: Point): AST.Path.Line {
	return new AST.Path.Line(new AST.Path.ToPoint(List.empty, AST.pointCoord(p)));
}

/**
 * AngleText(M): the node of the text of the pic at M, none without pic text (\ifx\tikzpictext\relax\else \node()[name
 * prefix .., at={…}][\tikzpictextoptions]{\tikzpictext}\fi, tikzlibraryangles.code.tex 44-48, 65-69: the empty name
 * under the prefix of the pic is the name of the pic, so (alpha) of pic (alpha) {angle} is this node; every pic quotes
 * is in the pic text options that a quote gives).
 */
/** @spec AngleText */
function angleText(c: DrawingContext, M: Point): List<AST.StmtType> {
	/** @branch AngleText[run] */
	var env = c.env;
	if (env.picText === undefined) {
		/** @branch AngleText[if Λ.picText = ⊥] */
		return List.empty;
	}
	var textNode = new AST.Path.Node(
		new AST.NodeSpec(
			List.fromArray<AST.NodeItemType>([
				nameItem(NameText.constant("")),
				optionsItem(AST.keyList(Keys.madeItem("at", Made.point(M)))),
				// (the options of the pic text, read from their value where they are used)
				optionsItem(AST.keyList(new Option.Some(picTextOptions(env.picTextOptions))))
			]),
			new AST.ParsedPart(Code.tokens("\\tikzpictext"))
		)
	);
	return List.fromArray<AST.StmtType>([
		new AST.PathStmt("\\node", List.fromArray<AST.PathElemType>([textNode]), new AST.ParsedPart(Option.empty))
	]);
}

/** The item of a key list that uses the keys of pic text options o where the list is used (in the scope of o). */
function picTextOptions(o: KeyArg<AST.KeyList>): AST.Native {
	return Keys.native("pic text options", function (s) {
		withReadValue(s, o, (keys) => Keys.applyKeyList(s, keys));
	});
}
