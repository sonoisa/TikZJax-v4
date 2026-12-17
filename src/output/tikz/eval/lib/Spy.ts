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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryspy.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the spy scope, \spy and its two nodes, written over the AST
 *    of TikzParser: a spy is drawn in the state where it was written, and the magnified copy is the output of the
 *    scope drawn again in the node, not a box copied.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library spy of the evaluation (Part II of docs/tikz_language_specification.html, section 21): the spy scope,
// which keeps its output and draws the spies written in it at its end, and \spy, its two nodes and the line between
// them. A library of eval/lib/, the last layer of the evaluation.

import {reportMacroProblem} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {AST, isMissing} from "../../../../input/tikz/TikzNodes.js";
import {SourceText} from "../../../../fp/Parsers.js";
import {NameText} from "../../../../util/tikz/TikzUtil.js";
import type {UserText} from "../../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point, Transform} from "../../../../util/tikz/Geometry.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys, runUserStatements} from "../../Keys.js";
import {Modes} from "../../Modes.js";
import {Shape} from "../../Shapes.js";
import {Transforms} from "../../Transforms.js";
import type {Anchor} from "../../NodeShapes.js";
import {withReadValue} from "../../Read.js";
import {follow, passCall, readKeyValue} from "../../Macros.js";
import {keyText} from "../../Repositories.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import type {Option} from "../../../../fp/Option.js";
import {anchorOf, findNode, nodeAnchor, scanPoint} from "../Coordinates.js";
import {augment} from "../Kinds.js";
import {nativeKeys, node, nodeEnd, optionsItem} from "../Nodes.js";
import {pathStatement} from "../PathUses.js";
import {addScopeHooks, canvasTransform, scopeEnv} from "../Scopes.js";

/** A spy written in a spy scope, drawn at the end of the scope with the output of the scope (DrawSpy). */
type SpyDrawing = (copy: Shape.Group) => void;

/** The spy scope around: the keys of its options, which each spy uses, and the spies written in it. */
interface SpyScopeState {
	readonly style: KeyArg<AST.KeyList | AST.Missing>;
	readonly spies: SpyDrawing[];
}

/** The fields of Λ of the library (section 21). */
interface SpyEnvFields {
	// Λ.spyScope: the spy scope around (⊥ outside one), which its start sets (SpyScope)
	spyScope: SpyScopeState | undefined;
	// Λ.spyLens: the keys of the lens (lens), evaluated from the identity where a spy is drawn (⊥: none)
	spyLens: KeyArg<AST.KeyList> | undefined;
	// Λ.spyPath: the code of spy connection path, run after the two nodes of a spy (⊥: none)
	spyPath: KeyArg<AST.Text<UserText>> | undefined;
}

declare module "../../Env.js" {
	interface Env extends SpyEnvFields {}
}

declare module "../../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface Spy {
			evaluate(context: DrawingContext): void;
		}
	}
}

// (lens= and spy connection path=: empty, tikzlibraryspy.code.tex 59-63)
Env.initializers.push(function (env) {
	var fields: SpyEnvFields = {spyScope: undefined, spyLens: undefined, spyPath: undefined};
	Object.assign(env, fields);
});

// (the keys of a spy scope: the sizes of its nodes, a code of the scope that keeps its output and one that ends it, the
// keys of its options for its spies, and the drawing state reset: tikzlibraryspy.code.tex 40-58, 66-68)
Keys.define("/tikz/spy scope", function (c, v) {
	Keys.defineByTable(c, "/tikz/spy scope");
	addScopeHooks(c, function (hc, rest) {
		spyScope(hc, v, rest);
	});
	Keys.keys(c, Code.keys("black, thin, solid, opaque, line cap=butt, line join=miter"));
});
Keys.define("/tikz/lens", function (c, v) {
	c.env.spyLens = v;
});
Keys.define("/tikz/spy connection path", function (c, v) {
	c.env.spyPath = v;
});

/**
 * SpyScope(o, f): the rest f of a spy scope (its body and the codes of its end), whose output is kept and put out, then
 * each spy written in it, in the order written, drawn with that output (\setbox\tikz@lib@spybox … \copy, and the
 * collection: tikzlibraryspy.code.tex 44-55).
 */
/** @spec SpyScope */
function spyScope(context: DrawingContext, style: KeyArg<AST.KeyList | AST.Missing>, f: () => void): void {
	/** @branch SpyScope[run] */
	var spies: SpyDrawing[] = [];
	context.env.spyScope = {style: style, spies: spies};
	var copy = context.childSequence(f).group;
	context.emit(copy);
	spies.forEach(function (s) {
		s(copy);
	});
}

augment(AST.Spy, {
	// (\spy in a spy scope adds the spy to the scope, which draws it at its end: \tikz@lib@spy@parse,
	// tikzlibraryspy.code.tex 70-78; outside one, \spy is not defined)
	/** @spec Spy */
	evaluate: function (context) {
		/** @branch Spy[run] */
		var scope = context.env.spyScope;
		if (scope === undefined) {
			/** @branch Spy[if Λ.spyScope = ⊥] */
			throw reportMacroProblem("\\spy", "undefined");
		}
		var s = this,
			style = scope.style,
			spies = scope.spies;
		// (the point as written; where its reading stopped at an open call, the definition reads the arguments now,
		// which end the point, and the items of the node follow them: PassCall, as the at of a node)
		var written = s.on.span;
		var u = s.on.at.stoppedCall();
		if (u !== undefined) {
			/** @branch Spy[if u ≠ ⊥] */
			written = written.input.span(written.start, passCall(context, u).start);
		}
		// (the spy is drawn in a copy of the state here, in the frame of the drawing here: section 38, issue-spy-state)
		var state = context.env.duplicate();
		follow(context, s.rest, function (items) {
			spies.push(
				context.atFrame(function (copy: Shape.Group) {
					context.inState(state, function () {
						drawSpy(context, s.opts, written, items, style, copy);
					});
				})
			);
		});
	}
});

/**
 * DrawSpy(o, c, items, o_s, copy): the spy with the options o, the point c as written and the items of its node, in a
 * scope of the keys o_s of its spy scope and o, where SpyNodes draws its nodes and its connection (\tikz@lib@spy@do,
 * tikzlibraryspy.code.tex 80-123). The point is read as the key at of the node in which the copy is (at={c}, 110).
 */
/** @spec DrawSpy */
function drawSpy(
	context: DrawingContext,
	opts: Option<AST.Options>,
	written: AST.SourceSpan,
	items: List<AST.NodeItemType>,
	style: KeyArg<AST.KeyList | AST.Missing>,
	copy: Shape.Group
): void {
	/** @branch DrawSpy[run] */
	scopeEnv(
		context,
		function () {
			withReadValue(context, style, function (x) {
				var options = new AST.Options(
					isMissing(x)
						? /** @branch DrawSpy[if x が省いた値] */ new AST.KeyList(List.empty)
						: /** @branch DrawSpy[else of if x が省いた値] */ x
				);
				Keys.styledOptions(context, [], List.fromArray(opts.map((o) => [options, o]).getOrElse([options])));
			});
		},
		function () {
			spyNodes(context, written, items, copy);
		}
	);
}

/**
 * SpyNodes(c, items, copy): in the scope of a spy, the node on the point c that it magnifies, the node with the items
 * in which the copy is drawn, and the code of spy connection path (tikzlibraryspy.code.tex 82-123).
 */
/** @spec SpyNodes */
function spyNodes(
	context: DrawingContext,
	written: AST.SourceSpan,
	items: List<AST.NodeItemType>,
	copy: Shape.Group
): void {
	/** @branch SpyNodes[run] */
	var env = context.env;
	// (the point as written, read as the value of the key at, in a level of its own, which ends what a call in it
	// leaves: Level)
	var p = context.level(() =>
		Geometry.apply(
			env.T,
			scanPoint(context, readKeyValue("/tikz/at", TikzParser.coordValue, written), context.pathEnv.S)
		)
	);
	var lens =
		env.spyLens === undefined
			? /** @branch SpyNodes[if Λ.spyLens = ⊥] */ Geometry.identity
			: /** @branch SpyNodes[else of if Λ.spyLens = ⊥] */ withReadValue(context, env.spyLens, (k) =>
					canvasTransform(context, k)(Geometry.identity)
				);
	// (the anchor of the options of the spy, which both nodes take: the point p is that anchor of the node in which it
	// is shown, section 38, issue-spy-anchor)
	var anchor = withReadValue(context, env.anchor, (a) => anchorOf(context, a));
	pathStatement(context, function () {
		node(
			context,
			[
				optionsItem(
					Code.keys("alias=tikzspyonnode, inner sep=0pt, outer sep=0pt, every spy on node/.try"),
					nativeKeys("spy on node", function (c) {
						spyOnNode(c, p, lens);
					})
				)
			],
			emptyText(context),
			undefined
		);
	});
	pathStatement(context, function () {
		node(
			context,
			[
				optionsItem(
					Code.keys("alias=tikzspyinnode, inner sep=0pt, outer sep=0pt"),
					nativeKeys("spy in node", function (c) {
						c.level(() => Keys.applyKey(c, "/tikz/at", keyText(written)));
					}),
					Code.keys("every spy in node/.try"),
					nativeKeys("spy copy", function (c) {
						spyCopy(c, copy, p, lens, anchor);
					})
				),
				...items.toArray()
			],
			emptyText(context),
			undefined
		);
	});
	if (env.spyPath !== undefined) {
		/** @branch SpyNodes[if Λ.spyPath ≠ ⊥] */
		// (the code of the connection is a level of the evaluation: Nested)
		const path = env.spyPath;
		context.evaluation.nested(() => withReadValue(context, path, (code) => runUserStatements(context, code.span)));
	}
}

/**
 * SpyOnNode(p, lens): the node on the point p takes p as its place, and the inverse of the linear part of the lens as
 * its transformation (\tikz@addtransform in the options of the node, tikzlibraryspy.code.tex 84-98).
 */
/** @spec SpyOnNode */
function spyOnNode(context: DrawingContext, p: Point, lens: Transform): void {
	/** @branch SpyOnNode[run] */
	context.env.atCanvas = p;
	Transforms.transform(context, () => Geometry.linear(Geometry.inverse(lens)));
}

/**
 * SpyCopy(copy, p, lens, a): the path picture of the node of a spy, which draws the copy of the output of the spy scope
 * so that the lens maps the point p onto the anchor a of the node (the inner node of the path picture,
 * tikzlibraryspy.code.tex 110-120). The transformation is made when the path picture is drawn, when the node is
 * placed: a node is in the table of the nodes under its name and its aliases before its frame is drawn (section 28,
 * Node), so that the alias tikzspyinnode is this node.
 */
/** @spec SpyCopy */
function spyCopy(context: DrawingContext, copy: Shape.Group, p: Point, lens: Transform, a: Anchor): void {
	/** @branch SpyCopy[run] */
	Modes.addMode(context, "pathpicture");
	context.env.picture = Keys.native("spy copy", function (c) {
		var q = nodeAnchor(c, findNode(c, NameText.constant("tikzspyinnode")).node, a);
		var L = Geometry.composeAll(Geometry.shift(q), lens, Geometry.shift(Geometry.mul(-1, p)));
		// (a copy: its texts have no data-latex, which those of the output of the spy scope have: section 39,
		// policy-data-latex)
		c.emit(new Shape.Group([copy], L, {}, true));
	});
}

/** The empty text of a node of a spy ({} after the options: tikzlibraryspy.code.tex 98, 121). */
function emptyText(context: DrawingContext) {
	return nodeEnd(context, new AST.ParsedPart(new AST.Tokens(List.empty, new SourceText("").span())));
}
