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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarymindmap.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the concept color and the circle connection bars of the
 *    mindmap library, written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library mindmap of the evaluation (Part II of docs/tikz_language_specification.html, section 31): the concept
// color and the circle connection bars. A library of eval/lib/, the last layer of the evaluation.

import {constantSpan} from "../../../../input/tikz/TexInput.js";
import {error} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST, NOVALUE} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import {TikzUtil, UserText} from "../../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point} from "../../../../util/tikz/Geometry.js";
import type {Color} from "../../../../util/tikz/Colors.js";
import {Code} from "../../Env.js";
import type {ToEnd} from "../../Env.js";
import {keyText} from "../../Repositories.js";
import {Anchor} from "../../NodeShapes.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Read, withReadValue} from "../../Read.js";
import {Made} from "../../Macros.js";
import {nodeAnchor} from "../Coordinates.js";
import {shadingAlong} from "../PathUses.js";
import {endNode, toPathOf} from "../Connections.js";
import type {ToPath} from "../Connections.js";

Keys.define("/tikz/concept color", function (c, v) {
	var env = c.env;
	// (\let\tikz@old@concept@color=\tikz@concept@color, \def\tikz@concept@color{#1}: tikzlibrarymindmap.code.tex 240, 245)
	var o = env.conceptColor;
	var n = Read.color(c, v);
	env.conceptColor = n;
	// (⟪(\tikzparentnode) to[circle connection bar switch color=from (⟨o⟩) to (⟨n⟩)] (\tikzchildnode)⟫: the colors are
	// values, so the option of the to is the procedure of the key with them, SwitchColor)
	var sw = Keys.native("circle connection bar switch color", function (k) {
		switchColor(k, o, n);
	});
	env.efpPath = new AST.PathValue(
		List.fromArray<AST.PathElemType>([
			new AST.Path.Move(Code.read(TikzParser.coordExpr, constantSpan("(\\tikzparentnode)"))),
			new AST.Path.To(
				new AST.ToSpec(
					List.fromArray([new AST.Options(AST.keyList(new Option.Some<AST.KeyItemType>(sw)))]),
					List.empty,
					new AST.Target(
						new AST.ToTargetSpec(
							new Option.Some(Code.read(TikzParser.coordExpr, constantSpan("(\\tikzchildnode)"))),
							new Option.Some(UserText.constant("\\tikzchildnode"))
						)
					)
				)
			)
		])
	);
});

/**
 * CCB(): the radii of the nodes of the to, set as start radius and end radius, and the amplitude of the bar
 * (\tikz@compute@circle@radii and \tikz@compute@segmentamplitude, tikzlibrarymindmap.code.tex 113-131); the ends of
 * the bar on the circles.
 */
/** @spec CCB */
function ccb(context: DrawingContext, start: ToEnd, tgt: ToEnd): {S: Point; E: Point} {
	/** @branch CCB[run] */
	var a = endNode(context, start);
	var b = endNode(context, tgt);
	if (a === undefined || b === undefined) {
		/** @branch CCB[if A = ⊥ or B = ⊥] */
		// (TikZ checks the start, \tikz@lib@mindmap@check, tikzlibrarymindmap.code.tex 138-141; the target alike)
		throw error("You are attempting to connect two things by a circle connection bar where one is not a node");
	}
	var A = a.node,
		B = b.node;
	var cA = nodeAnchor(context, A, Anchor.named("center")),
		cB = nodeAnchor(context, B, Anchor.named("center"));
	var rs = cA.x - nodeAnchor(context, A, Anchor.named("west")).x;
	var re = cB.x - nodeAnchor(context, B, Anchor.named("west")).x;
	var v = Geometry.unit(Geometry.sub(cB, cA));
	var env = context.env;
	// (start radius/.expanded=\the\pgf@xa and end radius, ⟪⟨rs⟩pt⟫ written by TeXNum: tikzlibrarymindmap.code.tex 118,
	// 123)
	Keys.applyKey(context, "/pgf/decoration/start radius", Made.number(rs, "pt", "texnum"));
	Keys.applyKey(context, "/pgf/decoration/end radius", Made.number(re, "pt", "texnum"));
	// The amplitude and the ends of the shading use the radii held by the decoration after both keys ran
	// (tikzlibrarymindmap.code.tex 125–131, 163–167, 181–198).
	const startRadius = Read.length(context, env.decoStartRadius);
	const endRadius = Read.length(context, env.decoEndRadius);
	env.decoAmplitude = 0.175 * TikzUtil.minDimension(startRadius, endRadius);
	return {S: Geometry.add(cA, Geometry.mul(startRadius, v)), E: Geometry.sub(cB, Geometry.mul(endRadius, v))};
}

/**
 * BarPath(then): the to path of circle connection bar. The radii are computed by the to path, after the options of
 * the to, which may set the keys of the decoration before (\pgfextra of the to path of the styles,
 * tikzlibrarymindmap.code.tex 99-110, 155-170); then(ends) uses the ends of the bar.
 */
/** @spec BarPath */
function barPath(then: (ends: {S: Point; E: Point}) => void): ToPath {
	/** @branch BarPath[run] */
	var path = toPathOf(
		Code.pathValue(
			"[every circle connection bar] decorate[decoration=circle connection bar]{-- (\\tikztotarget) \\tikztonodes}"
		)
	);
	return function (context, start, target) {
		then(ccb(context, start, target));
		path(context, start, target);
	};
}

// (the values of to path and append after command of the mindmap library: path elements, not values in braces)
/** @spec Key circle connection bar */
Keys.define("/tikz/circle connection bar", function (c) {
	/** @branch Key circle connection bar[run] */
	c.env.toPath = barPath(function () {
		return;
	});
	// (⟪[Native(λ: (KeyEffect(/tikz/fill, ⟨CONCEPT⟩, ⊥); ApplyKey("/tikz/draw", "none")))]⟫: TikZ's fill=tikz@concept@color,
	// draw=none, with the concept color, which the input cannot name)
	var bar = Keys.native("circle connection bar", function (k) {
		Keys.keyEffect(k, "/tikz/fill", Made.concept());
		Keys.applyKey(k, "/tikz/draw", keyText(constantSpan("none")));
	});
	c.env.after = c.env.after.concat([
		new AST.PathValue(
			List.fromArray<AST.PathElemType>([
				new AST.Path.Options(new AST.Options(AST.keyList(new Option.Some<AST.KeyItemType>(bar))))
			])
		)
	]);
});

// (concept: the code of TikZ's style circle, fill=tikz@concept@color, draw=tikz@concept@color, every concept,
// tikzlibrarymindmap.code.tex 245-260, with the concept color, which the input cannot name: a code of TikZJax)
Keys.embeddedCodes["/tikz/concept"] = Keys.native("concept", function (c) {
	Keys.applyKey(c, "circle", NOVALUE);
	Keys.keyEffect(c, "/tikz/fill", Made.concept());
	Keys.keyEffect(c, "/tikz/draw", Made.concept());
	Keys.applyKey(c, "every concept", NOVALUE);
});
// (mindmap/.style={…, text centered, segment angle=20, style=every mindmap}, tikzlibrarymindmap.code.tex 274-285, and
// level 1 concept/.style={…, sibling angle=60, …} to level 4 concept, 290-309: the same keys, but the angles at the end
// of the keys of the levels, as codes of TikZJax, whose angles are TikZJax's, read as degrees in any trig format:
// Made.angle; the styles that mindmap extends are those of its row of the table of the definitions of the built-in
// keys, Keys.defineByTable)
Keys.embeddedCodes["/tikz/mindmap"] = Keys.native("mindmap", function (c) {
	Keys.applyKeyList(c, Code.keys("fill, draw, very thick, outer sep=0pt, inner sep=1pt"));
	Keys.defineByTable(c, "/tikz/mindmap");
	Keys.applyKeyList(c, Code.keys("root concept, text centered"));
	Keys.applyKey(c, "/pgf/decoration/angle", Made.angle(20));
	Keys.applyKey(c, "every mindmap", NOVALUE);
});
for (const [level, keys, siblingAngle] of [
	["1", "minimum size=2.25cm, text width=2cm, font=\\small, level distance=5cm", 60],
	["2", "minimum size=1.75cm, text width=1.5cm, font=\\footnotesize, level distance=2.9cm", 60],
	["3", "minimum size=1.15cm, text width=1cm, font=\\tiny, level distance=2.4cm", 30],
	["4", "minimum size=0.9cm, text width=0.7cm, font=\\tiny, level distance=1.85cm", 30]
] as const) {
	Keys.embeddedCodes["/tikz/level " + level + " concept"] = Keys.native("level " + level + " concept", function (c) {
		Keys.applyKeyList(c, Code.keys(keys));
		Keys.applyKey(c, "sibling angle", Made.angle(siblingAngle));
	});
}

/** @spec Key circle connection bar switch color */
Keys.define("/tikz/circle connection bar switch color", function (c, v) {
	/** @branch Key circle connection bar switch color[run] */
	withReadValue(c, v, (sw) => switchColor(c, sw.c1.color(c), sw.c2.color(c)));
});

/** SwitchColor(c1, c2): the to path of the bar shaded from the color c1 to c2, and its after command. */
/** @spec SwitchColor */
function switchColor(c: DrawingContext, c1: Color, c2: Color): void {
	/** @branch SwitchColor[run] */
	c.env.toPath = barPath(function (ends) {
		c.pathEnv.bar = shadingAlong(ends.S, ends.E, [
			{at: 0, color: c1},
			{at: 1, color: c2}
		]);
	});
	c.env.after = c.env.after.concat([Code.pathValue("[fill=none, draw=none]")]);
}
