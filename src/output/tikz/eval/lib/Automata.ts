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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryautomata.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the arrows of the states of the library automata (initial by
 *    arrow and accepting by arrow, an edge whose to path is made as an AST of TikzParser) and the keys of their
 *    texts, sides and distances, whose values reach the paths after the node as the settings of those paths.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library automata of the evaluation (Part II of docs/tikz_language_specification.html, section 31, automata): the
// arrows of a state (StateArrow), and the keys of their settings, which are the parts of Λ.afterParameters that this
// library declares. A library of eval/lib/, the last layer of the evaluation. The styles of the library are in the
// table of the built-in styles (Keys.ts).

import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import {constantSpan} from "../../../../input/tikz/TexInput.js";
import {Code, Env, nameAST} from "../../Env.js";
import type {KeyArg, ToEnd} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Made, pointText} from "../../Macros.js";
import {endNode} from "../Connections.js";
import {nodeTable} from "../Coordinates.js";
import {Anchor} from "../../NodeShapes.js";
import {Read, withReadValue} from "../../Read.js";
import {localPath, pathElements} from "../Paths.js";
import {afterNative, angleAnchor, labelAngle, nativeKeys, optionsItem} from "../Nodes.js";

/** The two arrows of a state: initial and accepting. */
type ArrowKind = "initial" | "accepting";

/** The side of an arrow (<arrow-side>). */
type ArrowSide = AST.Text<"above" | "below" | "left" | "right">;

/**
 * The settings of an arrow of one kind: its text as written (a node text, which MathJax reads), its side, a word read
 * when the key is used, and its distance from the node, read when the arrow is drawn.
 */
interface ArrowParameters {
	readonly text: KeyArg<AST.Tokens>;
	readonly side: ArrowSide;
	readonly distance: KeyArg<AST.Expr>;
}

declare module "../../Env.js" {
	interface AfterParameters {
		readonly initial: ArrowParameters;
		readonly accepting: ArrowParameters;
	}
}

// (the initial values: tikzlibraryautomata.code.tex 63-67, 74-75, 82-83)
Env.initializers.push(function (env) {
	env.afterParameters = {
		...env.afterParameters,
		initial: {
			text: Code.read(TikzParser.texText, constantSpan("start")),
			side: AST.Text.constant("left"),
			distance: Code.xFull("3ex")
		},
		accepting: {
			text: Code.read(TikzParser.texText, constantSpan("")),
			side: AST.Text.constant("right"),
			distance: Code.xFull("3ex")
		}
	};
});

/** Λ.afterParameters with the settings of the arrow of the kind changed by change. */
function setArrow(context: DrawingContext, kind: ArrowKind, change: Partial<ArrowParameters>): void {
	var P = context.env.afterParameters;
	context.env.afterParameters = {...P, [kind]: {...P[kind], ...change}};
}

for (const kind of ["initial", "accepting"] as const) {
	Keys.define(`/tikz/${kind} text`, function (c, v) {
		setArrow(c, kind, {text: v});
	});
	// (the side is read now: a word that is no side is not right where the key is used)
	Keys.define(`/tikz/${kind} where`, function (c, v) {
		setArrow(c, kind, {side: withReadValue(c, v, (x) => x)});
	});
	Keys.define(`/tikz/${kind} distance`, function (c, v) {
		setArrow(c, kind, {distance: v});
	});
	// (after node path, at the place of the key among the paths after the node: tikzlibraryautomata.code.tex 21-48,
	// tikz.code.tex 992)
	Keys.embeddedCodes[`/tikz/${kind} by arrow`] = Keys.native(`${kind} by arrow`, function (c) {
		afterNative(c, `${kind} arrow`, (c2) => stateArrow(c2, kind));
	});
}

/**
 * StateArrow(kind): the arrow of a state, after the node: ⟪{[to path=…] edge ()}⟫, an edge whose to path (StatePath)
 * draws the arrow from the settings of its kind that the paths after the node receive (Λ.afterParameters).
 */
/** @spec StateArrow */
function stateArrow(context: DrawingContext, kind: ArrowKind): void {
	/** @branch StateArrow[run] */
	var A = context.env.afterParameters[kind];
	var toPath = nativeKeys(`${kind} arrow to path`, function (c) {
		c.env.toPath = (c2, start) => statePath(c2, kind, A, start);
	});
	// (a local path of TikZJax, no level of the evaluation: the edge is one)
	localPath(
		context,
		List.fromArray<AST.PathElemType>([
			new AST.Path.Options(optionsItem(toPath)),
			...Code.pathValue("edge ()").elems.toArray()
		])
	);
}

/**
 * StatePath(kind, A, s): the to path of the arrow of a state, whose start s is the node: the point P at the angle of
 * the side of A on the border of the node, shifted by the distance of A in that direction, the text of A in a node at P
 * on the side away from the node, and the line between P and the node (from P for initial, to P for accepting).
 */
/** @spec StatePath */
function statePath(context: DrawingContext, kind: ArrowKind, A: ArrowParameters, s: ToEnd): void {
	/** @branch StatePath[run] */
	var theta = labelAngle(context, Anchor.named(A.side.text));
	var d = Read.length(context, A.distance);
	var rad = (theta * Math.PI) / 180;
	// (⟪([shift=(θ:d)]\tikztostart.θ)⟫)
	var shift = Keys.madeItem("shift", Made.point({x: d * Math.cos(rad), y: d * Math.sin(rad)}));
	// (the start at the angle θ, \tikztostart.θ: the point at that angle on the border of the node)
	var N = endNode(context, s);
	if (N === undefined) {
		/** @branch StatePath[if N = ⊥] */
		// (a start that is no node, the point after an edge or a pic, is the text of the point, which is the name of no
		// node: the error of the lookup, as TikZ stops there)
		nodeTable(context).get(pointText(s.kind === "point" ? s.p : context.pathEnv.L));
		return;
	}
	var at = new AST.NodeCoord(nameAST(N.name), new Option.Some(AST.numberExpr(theta)));
	var P = new AST.CoordExpr("", new AST.Coord(new Option.Some(optionsItem(AST.keyList(shift))), at));
	var keys = Code.keys(
		kind === "initial" ? "->, double=none, every initial by arrow" : "->, double=none, every accepting by arrow"
	);
	withReadValue(context, A.text, function (t) {
		var text = new AST.Path.Node(
			new AST.NodeSpec(
				List.fromArray<AST.NodeItemType>([
					optionsItem(
						AST.keyList(AST.keyItem("shape", "rectangle"), Keys.madeItem("anchor", Made.name(angleAnchor(theta))))
					)
				]),
				new AST.ParsedPart(t)
			)
		);
		var elems: AST.PathElemType[];
		if (kind === "initial") {
			/** @branch StatePath[if kind = initial] */
			elems = [new AST.Path.Move(P), text, ...Code.pathValue("-- (\\tikztostart)").elems.toArray()];
		} else {
			/** @branch StatePath[else of if kind = initial] */
			elems = [new AST.Path.Line(new AST.Path.ToPoint(List.empty, P)), text];
		}
		pathElements(context, List.fromArray<AST.PathElemType>([new AST.Path.Options(optionsItem(keys)), ...elems]));
	});
}
