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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytopaths.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypetri.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *    tex/generic/pgf/graphdrawing/tex/tikzlibrarygraphdrawing.code.tex
 *    tex/generic/pgf/graphdrawing/tex/pgflibrarygraphdrawing.code.tex
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/interface/InterfaceCore.lua
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, Copyright (c) Jannis Pohlmann
 *    (tikzlibrarygraphs.code.tex), and Copyright (c) Renée Ahrens, Olof Frahm, Jens Kluttig, Matthias Schulz and
 *    Stephan Schuster (tikzlibrarygraphdrawing.code.tex, pgflibrarygraphdrawing.code.tex), used under the LaTeX
 *    Project Public License 1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the scopes of to, the curved to paths (their ends, the bounds of
 *    the distances of their controls and their written controls), the trees,
 *    the tokens of the petri library, the names of the quoted nodes of graphs, and the nodes and the edges of graphs,
 *    the edge operations, the edges from parents and the sublayouts handed to the layouts of graph drawing
 *    (eval/lib/GraphDrawing.ts), written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The connections of the evaluation (Part II of docs/tikz_language_specification.html, sections 30, 31 and 34): to
// and edge with their paths, the trees (with the tokens of petri, a growth of the trees), and the graphs.

import {error, illegalState, unknownKind} from "../../../core/tikz/TikzError.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {AST, isMissing, NOVALUE} from "../../../input/tikz/TikzNodes.js";
import {constantSpan, lexTeX} from "../../../input/tikz/TexInput.js";
import {TikzParser, coordinateNode} from "../../../input/tikz/TikzParser.js";
import {Degrees, TikzUtil} from "../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Env, Code} from "../Env.js";
import type {AngleValue, GivenLabels, LayoutHost, ToEnd} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import type {KeyArg, KeyEffect, KeyEffectOf, KeyUse, OrdinaryKeyValue} from "../Keys.js";
import {Made, readRequired, readingScope} from "../Macros.js";
import {Anchor, compassName, compassSigns} from "../NodeShapes.js";
import type {NodeRecord, NodeRef} from "../NodeShapes.js";
import type {CompassName} from "../../../util/tikz/ShapeKeyDeclarations.js";
import type {LayoutEdgeKind} from "../../../util/tikz/LayoutEdge.js";
import {augment, placeLabels} from "./Kinds.js";
import {collectOptions, loop, loopStart, optionsOf, runTransforms} from "./Values.js";
import {
	anchorOf,
	directionName,
	findNode,
	findNodeAsWritten,
	localName,
	makeLastPosition,
	nodeAnchor,
	nodeNamed,
	pointRead,
	ppName,
	refPoint,
	useCoordinate,
	scanPoint
} from "./Coordinates.js";
import {Read, part, readAngle, readOperand, withReadValue} from "../Read.js";
import {canvasScope, pathScope, scopeEnv, useOptions, withHooks} from "./Scopes.js";
import {border, groupElements, moveAt, pathElements, withOperationTarget} from "./Paths.js";
import {keepObject, pathStatement, subPath} from "./PathUses.js";
import {
	afterPath,
	anonymousName,
	madeContent,
	nameItem,
	node,
	nodeEnd,
	textPart,
	nodeText,
	optionsItem
} from "./Nodes.js";

declare module "../Env.js" {
	// (the operations of a collection of graph drawing that the edges and the graphs call: section 34; the library graph
	// drawing implements them, eval/lib/GraphDrawing.ts)
	interface LayoutHost {
		// DepositArc(Λ.layout, u, v, k, opts, draw): the arc of an edge between the vertices of the names u and v, which
		// draw draws between their nodes along the path p that the layout gives it
		depositArc(
			context: DrawingContext,
			u: string | undefined,
			v: string | undefined,
			k: LayoutEdgeKind,
			opts: List<AST.Options>,
			draw: (u: NodeRef, v: NodeRef, p: ToPath) => void
		): void;
		// JoinLayout(Λ.layout, n): the vertex of the name n, written again in a graph, joins the collections here
		joinLayout(context: DrawingContext, n: string): void;
		// SubgraphNode(Λ.layout, n, st): the subgraph node n of a sublayout, and its subgraph
		subgraphNode(context: DrawingContext, n: AST.Graph.Node, st: GraphState): {name: string; subgraph: LayoutHost};
	}
}

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		namespace Path {
			interface To {
				evaluate(context: DrawingContext): void;
			}
			interface ToNodes {
				evaluate(context: DrawingContext): void;
			}
			interface Edge {
				evaluate(context: DrawingContext): void;
			}
			interface EdgeFromParent {
				evaluate(context: DrawingContext): void;
			}
			interface Child {
				evaluate(context: DrawingContext): void;
			}
			interface Graph {
				evaluate(context: DrawingContext): void;
			}
		}
	}
}

/**
 * The path of a to or an edge (section 30): how it is drawn from the start to the target (\tikz@to@path), the
 * elements of to path or the curve of the to path library.
 */
export type ToPath = (context: DrawingContext, start: ToEnd, target: ToEnd) => void;

/** The fields of to and edge (section 30). */
interface ToEnvFields {
	toPath: ToPath;
}

/** The fields of the keys and the trees, and the tokens of petri (section 31). */
interface TreeEnvFields {
	// whether the path of a child still needs its edge from parent (\tikz@edge@to@parent@needed, tikz.code.tex 4667)
	efpNeeded: boolean;
	// Λ.childMissing: whether a child makes nothing (missing, \iftikz@child@missing of tikz.code.tex 1364-1365)
	childMissing: boolean;
	treeLevel: number;
	// the growth function of the trees (default, cyclic, tokens: a string because it is a name that the keys set, not a
	// value of the user; the three names, which Growth switches over)
	growth: "default" | "cyclic" | "tokens";
	// Λ.growAngle: the angle of grow and grow' of the trees, read when the key is used (⊥ while no grow key is in force,
	// which the trees read as the angle of TikZJax -90°; the layouts read the parameters of graph drawing instead, Λ.gd)
	growAngle: Degrees | undefined;
	growSwap: boolean;
	specialLevel: number;
	levelDistance: KeyArg<AST.Expr>;
	siblingDistance: KeyArg<AST.Expr>;
	// (an angle: written, read in Λ.trigFormat where it is used, or TikZJax's in degrees: ReadAngle)
	siblingAngle: AngleValue;
	growthParentAnchor: KeyArg<AST.Expr | AST.Name>;
	// the value of edge from parent path as the key keeps it, read where the edge is made
	efpPath: KeyArg<AST.PathValue>;
	tokenDistance: KeyArg<AST.Expr>;
}

/** The fields of the graphs (section 34). */
interface GraphEnvFields {
	gChainShift: Point;
	gGroupShift: Point;
	gLogicalWidth: number;
	gLogicalDepth: number;
	gSep: number | undefined;
	gNodes: KeyArg<AST.KeyList>[];
	gEdges: KeyArg<AST.KeyList>[];
	// the nodes of the edges (@edges node): the labels after edge[…], with the names in use where the key gave them
	gEdgeNodes: GivenLabels[];
	gUseExisting: boolean;
	gSimple: boolean;
	// the sides of the anchor of the nodes (@auto anchor horizontal and vertical)
	gAnchor: {h: GraphSide["h"]; v: GraphSide["v"]};
	// what the unknown keys of /tikz/graphs/ are (GraphUnknown): keys of /tikz/ in the options of a node, options of the
	// edges in those of an edge, else none
	gUnknown: "tikz" | "edge" | undefined;
}

declare module "../Env.js" {
	interface Env extends ToEnvFields, TreeEnvFields, GraphEnvFields {}
}

Env.initializers.push(function (env) {
	var to: ToEnvFields = {
		toPath: toPathOf(Code.pathValue("-- (\\tikztotarget) \\tikztonodes"))
	};
	var tree: TreeEnvFields = {
		efpNeeded: false,
		childMissing: false,
		treeLevel: 0,
		growth: "default",
		growAngle: undefined,
		growSwap: false,
		specialLevel: -1,
		levelDistance: Code.xFull("15mm"),
		siblingDistance: Code.xFull("15mm"),
		siblingAngle: Degrees.of(20),
		growthParentAnchor: Code.read(TikzParser.anchorPlaceValue, constantSpan("center")),
		efpPath: Code.pathValue("(\\tikzparentnode) -- (\\tikzchildnode)"),
		tokenDistance: Code.xFull("1.5ex")
	};
	var graph: GraphEnvFields = {
		gChainShift: env.X,
		gGroupShift: Geometry.mul(-1, env.Y),
		gLogicalWidth: 1,
		gLogicalDepth: 1,
		gSep: undefined,
		gNodes: [],
		gEdges: [],
		gEdgeNodes: [],
		gUseExisting: false,
		gSimple: false,
		gAnchor: {h: "center", v: "center"},
		gUnknown: undefined
	};
	Object.assign(env, to, tree, graph);
});

// ======== 30. to and edge

/** ToStart(): the start of a to, the node of the path before it, else the last position. */
function toStart(context: DrawingContext): ToEnd {
	var path = context.pathEnv;
	if (path.pending !== undefined) {
		return {kind: "node", ref: path.pending.ref, anchor: undefined};
	}
	return {kind: "point", p: path.L};
}

/**
 * ToTarget(r): the target of a to (\tikztotarget). A target written as (…) without $ and options is its text, which
 * the path of the to reads (with the options of the to: to[x=2cm] (1,0)), empty for (); a node and its anchor is that
 * node, found now; another target is the point it gives (\tikz@@to@or@edge@coordinate and \tikz@@to@or@edge@math of
 * tikz.code.tex).
 */
/** @spec ToTarget */
function toTarget(context: DrawingContext, r: AST.ToTargetSpec): ToEnd {
	/** @branch ToTarget[run] */
	if (r.text.isSome()) {
		/** @branch ToTarget[if r.text ≠ ⊥] */
		return {kind: "text", text: TikzUtil.trim(r.text.get), coordinate: r.target.getOrElse(undefined)};
	}
	// (a target without its text has its coordinate: <to-rest>)
	if (!r.target.isSome()) {
		throw illegalState("a target without its text has its coordinate");
	}
	// (a macro at the place of the target is the coordinate of its value, read where it is used: WithReadValue)
	var t = r.target.get;
	const end = withReadValue<AST.CoordExpr, ToEnd | undefined>(context, t, (x) =>
		x.nodeTarget<ToEnd | undefined>(context, (node) =>
			node !== undefined
				? /** @branch ToTarget[if t が '(' body ')'（オプションも calc もなく、中身 body が <nod…65fdfa] */ {
						kind: "node",
						ref: findNode(context, Read.name(context, node.name)),
						anchor: node.anchor.map((anchor) => anchorOf(context, anchor)).getOrElse(undefined)
					}
				: undefined
		)
	);
	if (end !== undefined) {
		return end;
	}
	var p = scanPoint(context, t, context.pathEnv.S);
	// (when the saved position does not move after the target, a target after +, it does not move in the whole path
	// of the to or the edge: \tikz@@to@or@edge@math, tikz.code.tex 3026-3030)
	if (!context.pathEnv.updateCurrent) {
		/** @branch ToTarget[if not Ρ.updateCurrent] */
		context.pathEnv.updateNext = false;
	}
	return {kind: "point", p: p};
}

/** The name of a plain target without an explicit anchor, read without computing a point. */
/** @spec UnanchoredTargetName */
function unanchoredTargetName(context: DrawingContext, coordinate: AST.CoordExprType | undefined): string | undefined {
	/** @branch UnanchoredTargetName[run] */
	return coordinate === undefined
		? undefined
		: withReadValue<AST.CoordExpr, string | undefined>(context, coordinate, (c) =>
				c.nodeTarget(context, (node) => (node?.anchor.isEmpty === true ? Read.name(context, node.name) : undefined))
			);
}

/**
 * EndNode(e): the node that an end of a to names, resolved, or undefined: the node named by the target syntax
 * (TikZ looks the name up by \csname: \pgfutil@ifundefined{pgf@sh@ns@…}, without the prefix of the names), the node
 * of an end without an anchor; a node with an anchor and a point name no node.
 */
/** @spec EndNode */
export function endNode(
	context: DrawingContext,
	e: ToEnd,
	nameOf: (name: string) => string = (name) => name
): NodeRef | undefined {
	/** @branch EndNode[run] */
	switch (e.kind) {
		case "text":
			/** @branch EndNode[case e: text] */
			var n = unanchoredTargetName(context, e.coordinate);
			const N = namedNode(context, n === undefined ? undefined : nameOf(n));
			return N !== undefined
				? /** @branch EndNode[if NodeNamed(n) ≠ ⊥] */ N
				: /** @branch EndNode[else of if NodeNamed(n) ≠ ⊥] */ undefined;
		case "node":
			/** @branch EndNode[case e: node] */
			return e.anchor === undefined ? e.ref : undefined;
		case "point":
			/** @branch EndNode[case e: point] */
			return undefined;
		default:
			throw unknownKind(e);
	}
}

/**
 * EndPoint(e): the point of an end of a to, before Λ.T, as the path of the to reads it in parentheses (⟪(⟨e⟩)⟫, which
 * ScanPoint reads): the retained coordinate, the empty target diagnostic, the anchor of the node
 * (RefPoint supplies the point and its boundary to UseCoordinate), a point read as the others (PointRead); or the point written
 * by TeXNum (\tikztostart is \the\pgf@x,\the\pgf@y), made directly.
 */
/** @spec EndPoint */
function endPoint(context: DrawingContext, e: ToEnd): Point {
	/** @branch EndPoint[run] */
	switch (e.kind) {
		case "text":
			/** @branch EndPoint[case e: text] */
			return scanPoint(
				context,
				e.coordinate ?? readRequired(context, TikzParser.coordinateValue, lexTeX(e.text).span()),
				context.pathEnv.S
			);
		case "node":
			/** @branch EndPoint[case e: node] */
			pointRead(context);
			return useCoordinate(context, refPoint(context, e.ref, e.anchor));
		case "point":
			/** @branch EndPoint[case e: point] */
			return scanPoint(context, AST.pointPlace(e.p), context.pathEnv.S);
		default:
			throw unknownKind(e);
	}
}

/** MoveToEnd(e): the move to an end of a to, as the move ⟪(⟨e⟩)⟫ of a path. */
/** @spec MoveToEnd */
function moveToEnd(context: DrawingContext, e: ToEnd): void {
	/** @branch MoveToEnd[run] */
	var p = endPoint(context, e);
	makeLastPosition(context, p);
	moveAt(context, p);
}

augment(AST.Path.To, {
	/** @spec Path⟦w'to' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'to' r⟧[run] */
		var r = this.r;
		// (the target cycle is the to to (current subpath start), whose text is \tikztotarget, then -- cycle:
		// WithOperationTarget)
		withOperationTarget(context, r.target, AST.subpathStartTo(), (target) => {
			var path = context.pathEnv;
			var start = toStart(context);
			var tgt = toTarget(context, target);
			var after: KeyArg<AST.PathValue>[] = [];
			// (the path of the to is a scope of the path: \tikz@do@to of tikz.code.tex)
			pathScope(
				context,
				function () {
					var env = context.env;
					env.toStart = start;
					env.toTarget = tgt;
					env.toLabels = [];
					env.after = [];
					// (the codes before the path of the to run before its options, and the codes after it are those set by
					// them, run in them: \pgfextra{\tikz@atbegin@to} before [every to][options], \pgfextra{\tikz@atend@to}
					// after the path, tikz.code.tex 3093-3096; they run while the path is read, Stmts, and a path that
					// they draw is a path of its own, section 38, issue-to-codes-paths)
					withHooks(
						context,
						env.atBeginTo,
						function () {
							// (the options are options of the path of the to, whose transformations apply at once: \tikz@do@to,
							// tikz.code.tex 3087-3095; every to and the options are two lists, 3095)
							optionsOf(context, "to", function () {
								Keys.styledOptions(context, [Keys.styleTry("every to")]);
								Keys.styledOptions(context, [], r.opts);
							});
							env.toLabels = env.toLabels.concat([{labels: new AST.Items(r.labels), scope: readingScope(context)}]);
							env.toPath(context, start, tgt);
						},
						function () {
							return env.atEndTo;
						}
					);
					after = context.env.after;
				},
				true
			);
			// (a label there is a label of the last node, \tikzlastnode)
			afterPath(context, after);
			path.updateNext = true;
			path.updateCurrent = true;
		});
	}
});

augment(AST.Path.ToNodes, {
	/** @spec Path⟦w'\tikztonodes'⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'\tikztonodes'⟧[run] */
		placeToLabels(context);
	}
});

/**
 * PlaceToLabels(): the labels of the to or the edge (Λ.toLabels), each list placed with the names in use where it was
 * given, in the scope of the macros of its value.
 */
/** @spec PlaceToLabels */
function placeToLabels(context: DrawingContext): void {
	/** @branch PlaceToLabels[run] */
	context.env.toLabels.forEach(function (g) {
		g.scope(() => withReadValue(context, g.labels, (x) => placeLabels(context, x.items)));
	});
}

augment(AST.Path.Edge, {
	/** @spec Path⟦w'edge' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'edge' r⟧[run] */
		var r = this.r;
		// (the target cycle is the edge to (current subpath start), whose text is \tikztotarget, then -- cycle of the
		// main path after the edge and what comes after it: WithOperationTarget)
		withOperationTarget(context, r.target, AST.subpathStartTo(), (spec) => {
			// (the path of the edge is a path of its own, so it does not change where the next edges start)
			var last = context.pathEnv.lastNode;
			// (the labels written after the edge, given here: placed with the names in use here, section 20)
			var labels: GivenLabels[] = [{labels: new AST.Items(r.labels), scope: readingScope(context)}];
			var start: ToEnd =
				last !== undefined
					? /** @branch Path⟦w'edge' r⟧[if Ρ.lastNode ≠ ⊥] */ {kind: "node", ref: last, anchor: undefined}
					: /** @branch Path⟦w'edge' r⟧[else of if Ρ.lastNode ≠ ⊥] */ toStart(context);
			var layout = context.env.layout;
			if (layout !== undefined) {
				/** @branch Path⟦w'edge' r⟧[if Λ.layout ≠ ⊥] */
				// (in a layout, the edge is an arc from its start to its target, drawn with its options and its nodes where
				// they are placed: edge macro=\tikz@gd@plain@edge@macro, tikzlibrarygraphdrawing.code.tex 75, 140-142;
				// tikz.code.tex 3077-3080. Its target is read in a group, as the group of the edge: EdgeTo)
				var target = context.group(function () {
					return toTarget(context, spec);
				});
				const nameOf = (name: string) => ppName(context, name);
				layout.depositArc(
					context,
					endNode(context, start, nameOf)?.name,
					endNode(context, target, nameOf)?.name,
					"--",
					r.opts,
					function (u, v, p) {
						edgeStatement(context, Code.keys("draw"), u, v, p, r.opts, labels);
					}
				);
				return;
			}
			var after = edgeTo(
				context,
				start,
				function () {
					return toTarget(context, spec);
				},
				r.opts,
				labels
			);
			// (the append after command of the edge continues the main path: \tikz@after@path@smuggle, tikz.code.tex
			// 3066, 3083)
			afterPath(context, after);
		});
	}
});

/**
 * EdgeTo(start, target, opts, labels): the edge, and what comes after it (AfterPath). The edge is a group of the path,
 * from the reading of its target on (\begingroup of \tikz@edge@plain, tikz.code.tex 2973): a target after + does not
 * change the flags of the path after the edge.
 */
/** @spec EdgeTo */
function edgeTo(
	context: DrawingContext,
	start: ToEnd,
	target: () => ToEnd,
	opts: List<AST.Options>,
	labels: GivenLabels[]
): KeyArg<AST.PathValue>[] {
	/** @branch EdgeTo[run] */
	var after: KeyArg<AST.PathValue>[] = [];
	const {group} = context.group(function () {
		// (the box of an edge, put out with the path: StartBox, tikz.code.tex 3043-3070)
		context.env.startBox();
		var tgt = target();
		var env = context.env;
		env.toStart = start;
		env.toTarget = tgt;
		env.toLabels = [];
		env.after = [];
		// (the codes around the path of the edge are those before its options, which are the options of that path:
		// \tikz@atbegin@to and \tikz@atend@to around \path[every edge][options] …;, tikz.code.tex 3062-3067)
		var begin = env.atBeginTo,
			end = env.atEndTo;
		return env.withOptionList(() =>
			context.childSequence(function () {
				withHooks(
					context,
					begin,
					function () {
						subPath(context, function () {
							// (the options are options of the path of the edge, whose transformations apply at once:
							// \path[style=every edge, …] after \let\tikz@transform=\relax, tikz.code.tex 3059-3065)
							// (every edge and the options are two lists: tikz.code.tex 3065)
							optionsOf(context, "edge", function () {
								Keys.styledOptions(context, [Keys.styleTry("every edge")]);
								Keys.styledOptions(context, [], opts);
							});
							env.toLabels = env.toLabels.concat(labels);
							// (⟪(⟨start⟩)⟫: the move to the start)
							moveToEnd(context, start);
							env.toPath(context, start, tgt);
							after = env.after;
						});
					},
					function () {
						return end;
					}
				);
			})
		);
	});
	// (the box of an edge is chosen before its options, which are those of the path in it: tikz.code.tex 3043, 3065)
	keepObject(context, group, context.env.behindPath);
	return after;
}

/**
 * The path of a to or an edge as the elements of a path value (to path=, \tikz@to@path, tikz.code.tex 1333-1335): the
 * value as the key keeps it, read where the path is made.
 */
/** @spec ToPathOf */
export function toPathOf(v: KeyArg<AST.PathValue>): ToPath {
	/** @branch ToPathOf[run] */
	return function (context) {
		withReadValue(context, v, (x) => pathElements(context, x.elems));
	};
}

Keys.define("/tikz/to path", function (c, v) {
	c.env.toPath = toPathOf(v);
});

// (the keys of the curve set to path to the curve, \tikz@to@switch@on, so that the last of them and to path wins:
// tikzlibrarytopaths.code.tex 26-132)
Keys.define("/tikz/out", function (c, v) {
	c.env.out = Degrees.of(readAngle(c, v));
	c.env.toPath = curveTo;
});
Keys.define("/tikz/in", function (c, v) {
	c.env.in = Degrees.of(readAngle(c, v));
	c.env.toPath = curveTo;
});
// (a value of bend left or bend right is the bend angle from then on: \tikz@to@bend; side is 1 for left, -1 for
// right)
function bend(side: number): KeyEffectOf<"/tikz/bend left" | "/tikz/bend right"> {
	return function (c, v) {
		withReadValue(c, v, function (x) {
			if (!isMissing(x)) {
				c.env.bendAngle = Degrees.of(readAngle(c, x));
			}
		});
		var a = readAngle(c, c.env.bendAngle);
		c.env.out = Degrees.of(side * a);
		c.env.in = Degrees.of(180 - side * a);
		c.env.relative = true;
		c.env.toPath = curveTo;
	};
}
Keys.define("/tikz/bend left", bend(1));
Keys.define("/tikz/bend right", bend(-1));
// (a looseness and a distance make the control of their side computed again from the looseness and the distances,
// \let\tikz@to@start@compute=\tikz@to@start@compute@looseness and the same of the end: tikzlibrarytopaths.code.tex
// 80-103)
Keys.define("/tikz/looseness", function (c, v) {
	var l = Read.number(c, v);
	c.env.outLooseness = l;
	c.env.inLooseness = l;
	c.env.outControl = undefined;
	c.env.inControl = undefined;
	c.env.toPath = curveTo;
});
Keys.define("/tikz/out looseness", function (c, v) {
	c.env.outLooseness = Read.number(c, v);
	c.env.outControl = undefined;
	c.env.toPath = curveTo;
});
Keys.define("/tikz/in looseness", function (c, v) {
	c.env.inLooseness = Read.number(c, v);
	c.env.inControl = undefined;
	c.env.toPath = curveTo;
});
// (the bounds of the distances of the controls, read where the curve is made; a key sets the bounds that its name
// says, and makes the controls of their sides computed: \tikz@to@set@distances, tikzlibrarytopaths.code.tex 70-92)
type DistanceKey =
	| "/tikz/out min distance"
	| "/tikz/out max distance"
	| "/tikz/out distance"
	| "/tikz/in min distance"
	| "/tikz/in max distance"
	| "/tikz/in distance"
	| "/tikz/min distance"
	| "/tikz/max distance"
	| "/tikz/distance";
function distanceKey(bounds: {outMin?: true; outMax?: true; inMin?: true; inMax?: true}): KeyEffectOf<DistanceKey> {
	return function (c, v) {
		var env = c.env;
		if (bounds.outMin) env.outMinDistance = v;
		if (bounds.outMax) env.outMaxDistance = v;
		if (bounds.inMin) env.inMinDistance = v;
		if (bounds.inMax) env.inMaxDistance = v;
		if (bounds.outMin || bounds.outMax) env.outControl = undefined;
		if (bounds.inMin || bounds.inMax) env.inControl = undefined;
		env.toPath = curveTo;
	};
}
Keys.define("/tikz/out min distance", distanceKey({outMin: true}));
Keys.define("/tikz/out max distance", distanceKey({outMax: true}));
Keys.define("/tikz/out distance", distanceKey({outMin: true, outMax: true}));
Keys.define("/tikz/in min distance", distanceKey({inMin: true}));
Keys.define("/tikz/in max distance", distanceKey({inMax: true}));
Keys.define("/tikz/in distance", distanceKey({inMin: true, inMax: true}));
Keys.define("/tikz/min distance", distanceKey({outMin: true, inMin: true}));
Keys.define("/tikz/max distance", distanceKey({outMax: true, inMax: true}));
Keys.define("/tikz/distance", distanceKey({outMin: true, outMax: true, inMin: true, inMax: true}));
// (the controls written as coordinates, read where the curve is made as the controls of .. of the path:
// tikzlibrarytopaths.code.tex 66-68, 105-116)
Keys.define("/tikz/out control", function (c, v) {
	c.env.outControl = {kind: "whole", v: v};
	c.env.toPath = curveTo;
});
Keys.define("/tikz/in control", function (c, v) {
	c.env.inControl = {kind: "whole", v: v};
	c.env.toPath = curveTo;
});
Keys.define("/tikz/controls", function (c, v) {
	c.env.outControl = {kind: "part", v: v, p: "a"};
	c.env.inControl = {kind: "part", v: v, p: "b"};
	c.env.toPath = curveTo;
});
// (curve to/.style={to path=\tikz@to@curve@path}: tikzlibrarytopaths.code.tex 26)
Keys.define("/tikz/curve to", function (c) {
	c.env.toPath = curveTo;
});
// (loop/.style={to path={\pgfextra{\let\tikztotarget=\tikztostart} [looseness=8,min distance=5mm,every loop]
// \tikz@to@curve@path}}: tikzlibrarytopaths.code.tex 364-368)
Keys.define("/tikz/loop", function (c) {
	c.env.toPath = loopPath;
});
// (loop right/.style={right,out=15,in=-15,loop} and the like, tikzlibrarytopaths.code.tex 372-375: the same keys in
// the same order, as a code of TikZJax, whose angles are TikZJax's, read as degrees in any trig format: Made.angle)
for (const [side, out, inAngle] of [
	["right", 15, -15],
	["above", 105, 75],
	["left", 195, 165],
	["below", 285, 255]
] as const) {
	Keys.embeddedCodes["/tikz/loop " + side] = Keys.native("loop " + side, function (c) {
		Keys.applyKey(c, side, NOVALUE);
		Keys.applyKey(c, "out", Made.angle(out));
		Keys.applyKey(c, "in", Made.angle(inAngle));
		Keys.applyKey(c, "loop", NOVALUE);
	});
}

/**
 * LoopPath(start, tgt): the path of a loop, a curve from the start back to it: its target is the start
 * (\let\tikztotarget=\tikztostart), with the options of the loop in the path of the to.
 */
/** @spec LoopPath */
function loopPath(context: DrawingContext, start: ToEnd): void {
	/** @branch LoopPath[run] */
	context.env.toTarget = start;
	pathElements(
		context,
		List.fromArray<AST.PathElemType>([
			new AST.Path.Options(optionsItem(Code.keys("looseness=8, min distance=5mm, every loop")))
		])
	);
	curveTo(context, start, start);
}

/** The coordinate of the target of a to, (\tikztotarget), as the default to path reads it. */
function targetCoordinate(): AST.CoordExprType {
	return Code.read(TikzParser.coordExpr, constantSpan("(\\tikztotarget)"));
}

/**
 * CurveTo(start, tgt): the path of the curve of a to (\tikz@to@curve@path): every curve to, then the controls computed,
 * and the curve evaluated as the element .. of the path, which finds the borders of the nodes at the ends, the moves,
 * the segment, the tangent and the last position (tikzlibrarytopaths.code.tex 134-163, 246-358).
 */
/** @spec CurveTo */
function curveTo(context: DrawingContext, start: ToEnd, tgt: ToEnd): void {
	/** @branch CurveTo[run] */
	pathElements(
		context,
		List.fromArray<AST.PathElemType>([new AST.Path.Options(optionsItem(Code.keys("every curve to")))])
	);
	var env = context.env;
	var G = Geometry;
	// (the angles of the ends, in degrees: read when their keys were used)
	var out = readAngle(context, env.out),
		inAngle = readAngle(context, env.in);
	// (the nodes of the ends, \tikztostart and \tikztotarget: EndNode, TikZ looks up the names by \csname)
	var sE = endNode(context, start),
		tE = endNode(context, tgt);
	var sN = sE?.node,
		tN = tE?.node;
	var invT = G.inverse(env.T);
	var P = function (N: NodeRecord, a: Anchor): Point {
		return G.apply(invT, nodeAnchor(context, N, a));
	};
	// (the ends are read as the points of the path of the to: \tikz@to@curve@path)
	var S0 =
		sN !== undefined
			? /** @branch CurveTo[if sN ≠ ⊥] */ P(sN, Anchor.named("center"))
			: /** @branch CurveTo[else of if sN ≠ ⊥] */ endPoint(context, start);
	var T0 =
		tN !== undefined
			? /** @branch CurveTo[if tN ≠ ⊥] */ P(tN, Anchor.named("center"))
			: /** @branch CurveTo[else of if tN ≠ ⊥] */ endPoint(context, tgt);
	// (the distances of the controls from the ends: the loosenesses of 0.3915 of the distance of the ends, in the
	// numbers of JavaScript (section 39, policy-numbers), within the bounds of each side, compared as dimensions:
	// \tikz@to@compute@distance@main, tikzlibrarytopaths.code.tex 176-223, which both kinds of the curve use)
	var bounded = function (x: number, min: KeyArg<AST.Expr>, max: KeyArg<AST.Expr>): number {
		return TikzUtil.minDimension(TikzUtil.maxDimension(x, Read.length(context, min)), Read.length(context, max));
	};
	var distances = function (F: Point, Gp: Point): [number, number] {
		var d = 0.3915 * Math.hypot(Gp.x - F.x, Gp.y - F.y);
		return [
			bounded(env.outLooseness * d, env.outMinDistance, env.outMaxDistance),
			bounded(env.inLooseness * d, env.inMinDistance, env.inMaxDistance)
		];
	};
	if (!env.relative) {
		/** @branch CurveTo[if not Λ.relative] */
		// (.. controls c1 and c2 .. (\tikztotarget), whose controls are written, or ([shift=(out:d1)]start.out) and
		// ([shift=(in:d2)]target.in); at a node, the curve starts and ends on its border toward the control, as any
		// curve of the path: tikzlibrarytopaths.code.tex 148-163, 225-236)
		var F =
			sN !== undefined
				? /** @branch CurveTo[if sN ≠ ⊥ #2] */ P(sN, Anchor.angle(out))
				: /** @branch CurveTo[else of if sN ≠ ⊥ #2] */ S0;
		var Gp =
			tN !== undefined
				? /** @branch CurveTo[if tN ≠ ⊥ #2] */ P(tN, Anchor.angle(inAngle))
				: /** @branch CurveTo[else of if tN ≠ ⊥ #2] */ T0;
		// (both distances, also for a side whose control is written: section 38, issue-curve-to-control-distance)
		var d = distances(F, Gp);
		// (each written control is read on its own, so that the name of a macro of the first is not in use while the
		// second is read; the curve uses each in the scope of its own macros: ReadOperand, section 20)
		var c1: AST.ControlType =
			env.outControl !== undefined
				? /** @branch CurveTo[if Λ.outControl ≠ ⊥] */ part(context, env.outControl, (x) => readOperand(context, x))
				: /** @branch CurveTo[else of if Λ.outControl ≠ ⊥] */ AST.pointCoord(G.add(F, G.polar(out, d[0])));
		var c2: AST.ControlType =
			env.inControl !== undefined
				? /** @branch CurveTo[if Λ.inControl ≠ ⊥] */ part(context, env.inControl, (x) => readOperand(context, x))
				: /** @branch CurveTo[else of if Λ.inControl ≠ ⊥] */ AST.pointCoord(G.add(Gp, G.polar(inAngle, d[1])));
		pathElements(context, List.fromArray<AST.PathElemType>([curveElement(c1, c2, targetCoordinate())]));
	} else {
		/** @branch CurveTo[else of if not Λ.relative] */
		// ((F) .. controls (C1) and (C2) .. (G), the start written only at a node; the controls of the keys are not
		// used: \tikz@to@compute@relative, tikzlibrarytopaths.code.tex 246-358)
		var Fr =
			sN !== undefined
				? /** @branch CurveTo[if sN ≠ ⊥ #3] */ border(
						context,
						sN,
						G.add(S0, G.applyLinear(G.rotate(out), G.sub(T0, S0)))
					)
				: /** @branch CurveTo[else of if sN ≠ ⊥ #3] */ S0;
		var Gr =
			tN !== undefined
				? /** @branch CurveTo[if tN ≠ ⊥ #3] */ border(
						context,
						tN,
						G.add(T0, G.applyLinear(G.rotate(180 + inAngle), G.sub(S0, T0)))
					)
				: /** @branch CurveTo[else of if tN ≠ ⊥ #3] */ T0;
		var d2 = distances(Fr, Gr);
		var phi = G.angle(G.sub(Gr, Fr));
		var C1 = G.add(Fr, G.polar(phi + out, d2[0]));
		var C2 = G.add(Gr, G.polar(phi + inAngle, d2[1]));
		var elems: AST.PathElemType[] = [];
		if (sN !== undefined) {
			/** @branch CurveTo[if sN ≠ ⊥ #4] */
			elems.push(new AST.Path.Move(AST.pointCoord(Fr)));
		}
		elems.push(curveElement(AST.pointCoord(C1), AST.pointCoord(C2), AST.pointCoord(Gr)));
		pathElements(context, List.fromArray(elems));
	}
	placeToLabels(context);
}

/** The element .. controls c1 and c2 .. t of a path (<curve-rest>), made directly. */
function curveElement(c1: AST.ControlType, c2: AST.ControlType, t: AST.CoordExprType): AST.Path.Curve {
	return new AST.Path.Curve(
		new AST.Path.CurveRest(
			c1,
			new AST.ParsedPart(
				new AST.Path.CurveControls(
					new Option.Some(c2),
					new AST.ParsedPart(new AST.Path.ToPoint(List.empty, new AST.Target(t)))
				)
			)
		)
	);
}

// ======== 31. trees, and the tokens of petri

augment(AST.Path.Child, {
	/** @spec Path⟦w'child' ch⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'child' ch⟧[run] */
		var parent = context.last;
		if (parent === undefined) {
			/** @branch Path⟦w'child' ch⟧[if parent = ⊥] */
			throw error("a child needs a node before it");
		}
		var P = parent.node;
		// (the default names of the children are made from the name of the parent without the prefix of the names, so
		// that SetName gives them the prefix once: section 38, issue-derived-name-prefix)
		var parentName = localName(context, parent.name);
		// (one record of the loop for each child foreach, to count the children: LoopStart, section 36, in a group that
		// keeps the state of its head)
		var ch = this.ch.toArray();
		var loopOf = function (head: List<AST.ForeachHeadItemType>, list: AST.ForeachListType) {
			return {
				head: head,
				list: list,
				L: context.group(function () {
					return loopStart(context, head, list);
				})
			};
		};
		var Ls = ch.map(function (x) {
			return x.head.isSome() && x.list.isSome()
				? /** @branch Path⟦w'child' ch⟧[if x が foreach の子] */ loopOf(x.head.get, x.list.get)
				: /** @branch Path⟦w'child' ch⟧[else of if x が foreach の子] */ undefined;
		});
		// (the number of the children, which \breakforeach does not change: TikZ counts the children first by another
		// \foreach, tikz.code.tex 4575-4579, 4614)
		var n = Ls.reduce(function (s, c) {
			return s + (c === undefined ? 1 : c.L.values.length);
		}, 0);
		context.groupWithOptionList(function () {
			var env = context.env;
			env.treeLevel = env.treeLevel + 1;
			var level = env.treeLevel;
			// (the boxes of the children, put out with the path (StartBox, tikz.code.tex 4645-4655), start with no drawing
			// code of options: \let\tikz@options=\pgfutil@empty, 4586)
			env.startBox();
			// (the transformations of the styles of the level run after them: \tikz@children@collected, tikz.code.tex
			// 4588-4591)
			// (one list: \tikzset{level/.try=…, level …/.try}, tikz.code.tex 4589)
			collectOptions(context, undefined, function () {
				// (level/.try=\the\tikztreelevel: the style takes the register, which the expansion puts where its
				// argument is read, as every cell takes \the\pgfmatrixcurrentrow)
				Keys.styledOptions(context, [
					Keys.styleTry("level", "\\the\\tikztreelevel"),
					Keys.styleTry("level " + TikzUtil.num(level))
				]);
			});
			runTransforms(context);
			// (the children before, b: a child foreach is the children of the iterations of its loop, Loop, which reads
			// its head again and makes the children in the state of the head, as TikZ reads the head by a \foreach that
			// counts the children and by another that makes them, tikz.code.tex 4575-4579, 4614; its \breakforeach makes
			// no more children of that child foreach)
			var b = 0;
			ch.forEach(function (x, j) {
				var c = Ls[j],
					base = b;
				var scope = function (k: number, run: () => void): void {
					childScope(context, base + k, n, run);
				};
				var body = function (): void {
					childBody(context, x, (parent as NodeRef).name, parentName, P, n, level);
				};
				if (c === undefined) {
					/** @branch Path⟦w'child' ch⟧[if L = ⊥] */
					scope(1, body);
					b = b + 1;
				} else {
					/** @branch Path⟦w'child' ch⟧[else of if L = ⊥] */
					loop(
						context,
						c.head,
						c.list,
						function (r) {
							context.group(r);
						},
						scope,
						body
					);
					b = b + c.L.values.length;
				}
			});
		});
	}
});

/** ChildScope(i, n, run): what wraps the i-th child (in a child foreach, an iteration of its loop: RunLoop). */
/** @spec ChildScope */
function childScope(context: DrawingContext, i: number, n: number, run: () => void): void {
	const {group} = context.childSequence(function () {
		context.group(function () {
			context.env.childCount = n;
			context.env.childIndex = i;
			run();
		});
	});
	// (the box of a child is chosen before its options, which are used in it: tikz.code.tex 4642-4652)
	keepObject(context, group, context.env.behindPath);
}

/**
 * ChildBody(x, parent, P, n, ℓ): what the child x makes, in its ChildScope (i is Λ.childIndex). parentName is the name
 * of the parent without the prefix of the names (LocalName(parent)).
 */
/** @spec ChildBody */
function childBody(
	context: DrawingContext,
	x: AST.Child,
	parent: string,
	parentName: string,
	P: NodeRecord,
	n: number,
	level: number
): void {
	/** @branch ChildBody[run] */
	var env = context.env;
	var index = env.childIndex as number;
	var anchor = withReadValue(context, env.growthParentAnchor, (a) => nodeAnchor(context, P, a));
	env.T = Geometry.compose(env.T, Geometry.shift(Geometry.apply(Geometry.inverse(env.T), anchor)));
	// (the transformations of the options run after them, before the growth: tikz.code.tex 4651-4656)
	collectOptions(context, "child", function () {
		Keys.styledOptions(context, [Keys.styleTry("every child")], x.opts);
	});
	// (a missing child makes nothing, and counts in the numbers of the children: \iftikz@child@missing after
	// \tikzset{every child/.try,#1}, tikz.code.tex 4641-4646)
	if (env.childMissing) {
		/** @branch ChildBody[if Λ.childMissing] */
		return;
	}
	// (the options of a child are those of a scope, used at its start: \pgfscope … \tikz@options, 4649-4653)
	useOptions(context, []);
	// (the child is in the canvas of its options: CanvasScope)
	canvasScope(context, function () {
		runTransforms(context);
		growth(context, index, n, level);
		var body = x.body.getOrElse(undefined);
		childNode(
			context,
			parentName + "-" + TikzUtil.num(index),
			body !== undefined ? body.head.getOrElse(undefined) : undefined
		);
		var child = (context.last as NodeRef).name;
		context.group(function () {
			context.env.treeParent = parent;
			context.env.treeChild = child;
			// (\path rest \tikz@edge@to@parent@needed; of tikz.code.tex 4667-4671: the default edge from parent comes
			// after the rest, unless the rest has one, out of its groups)
			subPath(context, function () {
				context.env.efpNeeded = true;
				groupElements(context, body !== undefined ? body.rest : List.empty);
				if (context.env.efpNeeded) {
					/** @branch ChildBody[if Λ.efpNeeded] */
					edgeFromParent(context, Option.empty, List.empty);
				}
			});
		});
	});
}

/** ChildNode(name, head): the node of a child, a path of its own; a child without a node has a coordinate. */
/** @spec ChildNode */
function childNode(context: DrawingContext, name: string, head: AST.Path.Node | undefined): void {
	/** @branch ChildNode[run] */
	subPath(context, function () {
		var items: AST.NodeItemType[] = [nameItem(name), optionsItem(Code.keys("every child node"))];
		// (a child without a node has a coordinate: \tikz@childnode)
		var n = head !== undefined ? head.n : coordinateNode([]);
		node(context, items.concat(n.items.toArray()), nodeEnd(context, n.end), undefined);
	});
}

augment(AST.Path.EdgeFromParent, {
	/** @spec Path⟦w'edge' w'from' w'parent' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'edge' w'from' w'parent' r⟧[run] */
		// (an edge from parent that is written takes the place of the default one: \let, tikz.code.tex 3140)
		context.env.efpNeeded = false;
		edgeFromParent(context, this.r.opts, this.r.labels);
	}
});

/** EdgeFromParent(opts, labels): the line of a child to its parent, with its options and its labels. */
/** @spec EdgeFromParent */
function edgeFromParent(context: DrawingContext, opts: Option<AST.Options>, labels: List<AST.Path.Node>): void {
	/** @branch EdgeFromParent[run] */
	var layout = context.env.layout;
	if (layout !== undefined) {
		/** @branch EdgeFromParent[if Λ.layout ≠ ⊥] */
		// (in a layout, the line is an arc from the parent to the child, drawn with its options and its nodes where they
		// are placed: edge from parent macro=\tikz@gd@edge@from@parent@macro, tikzlibrarygraphdrawing.code.tex 80,
		// 136-138, instead of [style=edge from parent, opts] and edge from parent path, tikz.code.tex 1368-1369)
		var written = List.fromArray(opts.isSome() ? [opts.get] : []);
		var given: GivenLabels[] = [{labels: new AST.Items(labels), scope: readingScope(context)}];
		layout.depositArc(
			context,
			namedNode(context, context.env.treeParent)?.name,
			namedNode(context, context.env.treeChild)?.name,
			"--",
			written,
			function (u, v, p) {
				edgeStatement(context, Code.keys("draw"), u, v, p, written, given);
			}
		);
		return;
	}
	// (one list: [style=edge from parent, opts], tikz.code.tex 1369)
	Keys.styledOptions(context, [Keys.styleTry("edge from parent")], opts);
	withReadValue(context, context.env.efpPath, (x) => pathElements(context, x.elems));
	placeLabels(context, labels);
}

// TokenPos(n, i)
const tokenPositions: [number, number][][] = [
	[],
	[[0, 0]],
	[
		[-0.5, 0],
		[0.5, 0]
	],
	[
		[0, 0.57],
		[-0.5, -0.306025],
		[0.5, -0.306025]
	],
	[
		[-0.5, 0.5],
		[0.5, 0.5],
		[-0.5, -0.5],
		[0.5, -0.5]
	],
	[
		[0, 0.85],
		[-0.808398, 0.26266],
		[0.808398, 0.26266],
		[-0.499617, -0.687664],
		[0.499617, -0.687664]
	],
	[
		[-1, 0.5],
		[0, 0.5],
		[1, 0.5],
		[-1, -0.5],
		[0, -0.5],
		[1, -0.5]
	],
	[
		[0, 1],
		[-1, 0.5],
		[0, 0],
		[1, 0.5],
		[-1, -0.5],
		[0, -1],
		[1, -0.5]
	],
	[
		[-0.5, 1],
		[0.5, 1],
		[-1, 0],
		[0, 0],
		[1, 0],
		[-1, -1],
		[0, -1],
		[1, -1]
	],
	[
		[-1, 1],
		[0, 1],
		[1, 1],
		[-1, 0],
		[0, 0],
		[1, 0],
		[-1, -1],
		[0, -1],
		[1, -1]
	]
];

/** Growth(i, n, ℓ): the origin of Λ.T moved to the place of the i-th of the n children of the level ℓ. */
/** @spec Growth */
function growth(context: DrawingContext, i: number, n: number, level: number): void {
	/** @branch Growth[run] */
	var env = context.env;
	if (env.layout !== undefined) {
		/** @branch Growth[if Λ.layout ≠ ⊥] */
		// (in a layout, the children do not move: the layout places them, /tikz/growth function=\relax,
		// tikzlibrarygraphdrawing.code.tex 79)
		return;
	}
	var G = Geometry;
	switch (env.growth) {
		case "default":
			/** @branch Growth[case Λ.growth: default] */
			// (⊥ is the initial grow=down of the trees, tikz.code.tex 1448, set before the library graphdrawing forwards
			// grow to graph drawing)
			var g = readAngle(
				context,
				env.growAngle === undefined
					? /** @branch Growth[if Λ.growAngle = ⊥] */ directionName("down")
					: /** @branch Growth[else of if Λ.growAngle = ⊥] */ env.growAngle
			);
			var ab = env.growSwap
				? /** @branch Growth[if Λ.growSwap] */ [g + 90, g - 90]
				: /** @branch Growth[else of if Λ.growSwap] */ [g - 90, g + 90];
			env.T = G.compose(env.T, G.shift(G.polar(g, Read.length(context, env.levelDistance))));
			if (env.specialLevel !== level) {
				/** @branch Growth[if Λ.specialLevel ≠ ℓ] */
				var sd = Read.length(context, env.siblingDistance);
				env.T = G.composeAll(env.T, G.shift(G.polar(ab[0], ((n + 1) / 2) * sd)), G.shift(G.polar(ab[1], i * sd)));
			}
			break;
		case "cyclic":
			/** @branch Growth[case Λ.growth: cyclic] */
			env.T = G.composeAll(
				env.T,
				G.rotate(readAngle(context, env.siblingAngle) * (i - (n + 1) / 2)),
				G.shift({x: Read.length(context, env.levelDistance), y: 0})
			);
			break;
		case "tokens":
			/** @branch Growth[case Λ.growth: tokens] */
			var tp = n < tokenPositions.length ? tokenPositions[n][i - 1] : [0, 0];
			env.T = G.compose(env.T, G.shift(G.mul(Read.length(context, env.tokenDistance), {x: tp[0], y: tp[1]})));
			break;
		default:
			throw unknownKind(env.growth);
	}
}

Keys.define("/tikz/level distance", function (c, v) {
	c.env.levelDistance = v;
});
Keys.define("/tikz/sibling distance", function (c, v) {
	c.env.siblingDistance = v;
});
Keys.define("/tikz/sibling angle", function (c, v) {
	c.env.siblingAngle = v;
});
Keys.define("/tikz/token distance", function (c, v) {
	c.env.tokenDistance = v;
});
/** GrowAngle(g): the angle of the value of grow and grow' in degrees (a direction or an angle: WordAngle). */
export function growAngle(c: DrawingContext, g: AST.Grow): number {
	return readAngle(c, g.angle.wordAngle());
}
var growKey = function (swap: boolean): KeyEffect<KeyArg<AST.Grow>> {
	return function (c, v) {
		var angle = withReadValue(c, v, (g) => growAngle(c, g));
		var env = c.env;
		env.growth = "default";
		env.growAngle = Degrees.of(angle);
		env.growSwap = swap;
		env.specialLevel = env.treeLevel;
	};
};
Keys.define("/tikz/grow", growKey(false));
Keys.define("/tikz/grow'", growKey(true));
Keys.define("/tikz/grow cyclic", function (c) {
	c.env.growth = "cyclic";
	Keys.defineByTable(c, "/tikz/grow cyclic");
});
Keys.define("/tikz/growth parent anchor", function (c, v) {
	// (the AST of the value of <anchor-place-value>, read where the child is placed: NodeAnchor)
	c.env.growthParentAnchor = v;
});
Keys.define("/tikz/edge from parent path", function (c, v) {
	c.env.efpPath = v;
});
Keys.define("/tikz/missing", function (c, v) {
	c.env.childMissing = Read.bool(c, v);
});
Keys.define("/tikz/children are tokens", function (c) {
	c.env.growth = "tokens";
	c.env.efpPath = Code.pathValue("");
});
Keys.define("/tikz/tokens", function (c, v) {
	var n = Math.trunc(Read.number(c, v));
	if (n > 0) {
		// (the value of append after command of the petri library; the path elements, not the value in braces:
		// ⟪{[children are tokens] child {node[token]{}} … child {node[token]{}}}⟫ with n children, made directly; TikZ
		// writes child foreach \tikz@dummy in {1,...,#1} {node[token]{}}, whose body does not use the variable: the same n
		// children, tikzlibrarypetri.code.tex 49-53)
		var body = Code.read(TikzParser.childBody, constantSpan("{node[token]{}}"));
		var children: AST.Child[] = [];
		for (var k = 0; k < n; k++) {
			children.push(new AST.Child(Option.empty, Option.empty, Option.empty, new Option.Some(body)));
		}
		c.env.after = c.env.after.concat([
			new AST.PathValue(
				List.fromArray<AST.PathElemType>([
					new AST.Path.Scope(
						List.fromArray<AST.PathElemType>([
							new AST.Path.Options(new AST.Options(Code.keys("children are tokens"))),
							new AST.Path.Child(List.fromArray(children))
						])
					)
				])
			)
		]);
	}
});

// ======== 34. graphs

/**
 * The state of a graph: its width and depth, the names of the nodes it made in their order, the edges of simple, and
 * the full names of the nodes that it read, by their names in the graph (resolved where the graph reads them, so that
 * an edge refers to them whatever names they have: the prefix of a pic or of a scope, another node of that name; a
 * subgraph node, which a layout makes later, by the full name that it will have: SubgraphNode).
 */
export interface GraphState {
	width: number;
	depth: number;
	made: string[];
	// (an edge of simple, with the edge options and nodes in force where it is written)
	edges: GraphEdge[];
	nodes: Map<string, string>;
}

/**
 * An edge of a graph: its nodes, its kind, the keys of its kind (its arrows and every new …), and the options and the
 * nodes of the edges where it is written.
 */
interface GraphEdge {
	u: string;
	v: string;
	kind: LayoutEdgeKind;
	arrows: AST.KeyList;
	keys: KeyArg<AST.KeyList>[];
	nodes: GivenLabels[];
}

augment(AST.Path.Graph, {
	/** @spec Path⟦w'graph' g⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'graph' g⟧[run] */
		graph(context, this.g);
	}
});

/**
 * Graph(g): \pgfinterruptpath\scope[graphs/.cd, every graph/.try, opts] … in the box of the nodes of the path
 * (tikzlibrarygraphs.code.tex 200-207): each node and each edge of the graph is a statement of its own (\node,
 * \path … edge …, 21-41 and 1078).
 */
/** @spec Graph */
function graph(context: DrawingContext, g: AST.Graph): void {
	/** @branch Graph[run] */
	// (the box of a graph, put out with the path: StartBox, tikzlibrarygraphs.code.tex 200-207)
	const {group} = context.childSequence(function () {
		context.group(function () {
			context.env.startBox();
			context.newpath(function () {
				scopeEnv(
					context,
					function () {
						// (a layout of the graph puts its anchor at the last position: graphs/@graph drawing setup sets anchor at,
						// tikzlibrarygraphdrawing.code.tex 257, before every graph, tikzlibrarygraphs.code.tex 207)
						Keys.applyKey(context, "/graph drawing/anchor at", Made.point(context.pathEnv.L));
						Keys.styledOptions(context, [Keys.styleTry("every graph")], g.opts, "/tikz/graphs/");
					},
					function () {
						var st: GraphState = {width: 0, depth: 0, made: [], edges: [], nodes: new Map()};
						groupEval(context, g.body, st);
						if (context.env.gSimple) {
							/** @branch Graph[if Λ.gSimple] */
							simpleEdges(context, st);
						}
					}
				);
			});
		});
	});
	// (the box is chosen before the options of the graph: \setbox\tikz@whichbox, tikzlibrarygraphs.code.tex 202)
	keepObject(context, group, context.env.behindPath);
}

/**
 * SimpleEdges(st): the edges that simple kept, drawn at the end of the graph in the order of the nodes that the graph
 * made (\tikz@lib@graph@simple@done, tikzlibrarygraphs.code.tex 137-143).
 */
/** @spec SimpleEdges */
function simpleEdges(context: DrawingContext, st: GraphState): void {
	/** @branch SimpleEdges[run] */
	st.made.forEach(function (u) {
		st.made.forEach(function (v) {
			var e = st.edges.find(function (x) {
				return x.u === u && x.v === v;
			});
			if (e !== undefined) {
				/** @branch SimpleEdges[if st.edges に (u, v) の辺 e がある] */
				drawEdge(context, e, st);
			}
		});
	});
}

interface GraphResult {
	sources: string[];
	targets: string[];
	width: number;
	depth: number;
}

/**
 * GroupEval(x, st): the chains of the group x, each from the width of the group and below the depth of the chains
 * before it; its sources and targets are those of its chains, its width the greatest, its depth their sum.
 */
/** @spec GroupEval */
function groupEval(context: DrawingContext, x: AST.Graph.Group, st: GraphState): GraphResult {
	/** @branch GroupEval[run] */
	var w0 = st.width,
		d0 = st.depth;
	var maxw = 0,
		sumd = 0;
	var srcs: string[] = [],
		tgts: string[] = [];
	context.group(function () {
		Keys.styledOptions(context, [], x.opts, "/tikz/graphs/");
		x.chains.foreach(function (ch) {
			if (!ch.isSome()) {
				return;
			}
			st.width = w0;
			st.depth = d0 + sumd;
			var r = chainEval(context, ch.get, st);
			maxw = Math.max(maxw, r.width);
			sumd += r.depth;
			r.sources.forEach(function (s) {
				if (srcs.indexOf(s) < 0) srcs.push(s);
			});
			r.targets.forEach(function (t) {
				if (tgts.indexOf(t) < 0) tgts.push(t);
			});
		});
	});
	st.width = w0 + maxw;
	st.depth = d0;
	return {sources: srcs, targets: tgts, width: maxw, depth: sumd};
}

/**
 * ChainEval(ch, st): the elements of the chain ch from left to right, each joined to the one before it (Connect); its
 * sources are those of the first element, its targets those of the last, its width how far it moved st.width, its
 * depth the greatest of its elements.
 */
/** @spec ChainEval */
function chainEval(context: DrawingContext, ch: AST.Graph.Chain, st: GraphState): GraphResult {
	/** @branch ChainEval[run] */
	var w0 = st.width;
	var first = elemEval(context, ch.first, st);
	var src = first.sources,
		t = first.targets,
		Dm = first.depth;
	ch.rest.foreach(function (oe) {
		var r = elemEval(context, oe.e, st);
		Dm = Math.max(Dm, r.depth);
		connect(context, t, r.sources, oe.op, st);
		t = r.targets;
	});
	return {sources: src, targets: t, width: st.width - w0, depth: Dm};
}

/** ElemEval(e, st): an element of a chain, a group (GroupEval) or a node (NodeEval). */
/** @spec ElemEval */
function elemEval(context: DrawingContext, e: AST.GraphElementType, st: GraphState): GraphResult {
	/** @branch ElemEval[run] */
	if (e.kind === "graph group") {
		/** @branch ElemEval[if e が <graph-group>] */
		return groupEval(context, e, st);
	}
	if (e.kind === "graph sublayout") {
		/** @branch ElemEval[if e が // の要素] */
		return sublayoutEval(context, e, st);
	}
	return nodeEval(context, e, st);
}

/** The key graphs/redirect unknown to tikz, which the options of a node of a graph start with (GraphUnknown). */
export function redirectUnknownToTikz(): AST.KeyList {
	return new AST.KeyList(
		List.fromArray<Option<AST.KeyItemType>>([
			new Option.Some(
				Keys.native("redirect unknown to tikz", function (c) {
					c.env.gUnknown = "tikz";
				})
			)
		])
	);
}

/**
 * NodeEval(n, st): a node of a graph: a reference (n) to a node, which is not made; a node of the graph already made
 * (or any, with use existing nodes), which is not made again, and in a layout joins the collections where it is
 * written again (JoinLayout); or a new node \node[…] {…}; at the place of the width and the depth, which moves st.width
 * by its width.
 */
/** @spec NodeEval */
function nodeEval(context: DrawingContext, n: AST.Graph.Node, st: GraphState): GraphResult {
	/** @branch NodeEval[run] */
	// (a node that the graph does not make is found when the graph reads it, and one that it made is the node it made:
	// section 38, issue-graph-references)
	var existing = function (x: string): GraphResult {
		if (!st.nodes.has(x)) {
			/** @branch NodeEval[if x ∉ st.nodes] */
			st.nodes.set(x, findNode(context, x).name);
		}
		var C = context.env.layout;
		if (C !== undefined) {
			/** @branch NodeEval[if C ≠ ⊥] */
			// (in a layout, its vertex joins the collections where it is written again: JoinLayout)
			C.joinLayout(context, st.nodes.get(x) as string);
		}
		return {sources: [x], targets: [x], width: 0, depth: 0};
	};
	if (n.ref.isSome()) {
		/** @branch NodeEval[if n.ref ≠ ⊥] */
		return existing(Read.name(context, n.ref.get));
	}
	var gn = graphName(context, n);
	var name = gn.name,
		text = gn.text;
	var env = context.env;
	if (env.gUseExisting || st.made.indexOf(name) >= 0) {
		/** @branch NodeEval[if Λ.gUseExisting or name ∈ st.made] */
		return existing(name);
	}
	var v = Geometry.add(Geometry.mul(st.width, env.gChainShift), Geometry.mul(st.depth, env.gGroupShift));
	// (one list: [name=…, graphs/redirect unknown to tikz, /tikz/graphs/.cd, @nodes styling, opts], the styling being
	// the nodes options and the place of the node, nodes={shift={(x,y)}}, its numbers by TeXNum, as TikZ writes them
	// with \the: (\the\pgf@xa,\the\pgf@ya) of tikzlibrarygraphs.code.tex 2264-2265; 1078-1087,
	// \tikz@lib@graph@linear@pos 2254-2266; the unknown keys of /tikz/graphs/ are keys of /tikz/ there: GraphUnknown)
	// (in a layout, the graph does not place its nodes: placement/compute position/.code=,
	// tikzlibrarygraphdrawing.code.tex 91)
	var place =
		env.layout !== undefined
			? /** @branch NodeEval[if Λ.layout ≠ ⊥] */ []
			: /** @branch NodeEval[else of if Λ.layout ≠ ⊥] */ [AST.keyList(Keys.madeItem("shift", Made.point(v, "texnum")))];
	var items: AST.NodeItemType[] = [
		nameItem(name),
		optionsItem(
			redirectUnknownToTikz(),
			Code.keys("/tikz/graphs/.cd"),
			...env.gNodes.map((k) => Keys.kept("graph nodes", k)),
			...place,
			...n.opts
				.map(function (o) {
					return [o.keys];
				})
				.getOrElse([])
		)
	];
	// (a node of a graph is a statement \node[…] {…}; of its own, tikzlibrarygraphs.code.tex 1078)
	var made = undefined as NodeRef | undefined;
	pathStatement(context, function () {
		made = node(
			context,
			items,
			madeContent({text: () => textPart(context, nodeText(context, text, "as written"))}),
			undefined
		);
	});
	var r = made as NodeRef;
	st.made.push(name);
	st.nodes.set(name, r.name);
	var N = r.node;
	var w =
		env.gSep !== undefined
			? /** @branch NodeEval[if Λ.gSep ≠ ⊥] */ nodeAnchor(context, N, Anchor.named("east")).x -
				nodeAnchor(context, N, Anchor.named("west")).x +
				env.gSep
			: /** @branch NodeEval[else of if Λ.gSep ≠ ⊥] */ env.gLogicalWidth;
	st.width = st.width + w;
	return {sources: [name], targets: [name], width: w, depth: env.gLogicalDepth};
}

/**
 * The names of the special characters (the characters 33 to 126 that are not digits or letters) in the name of a
 * quoted node, with the spellings of PGF (\tikz@lib@prepare@active, tikzlibrarygraphs.code.tex 584-644).
 */
const quotedCharNames: Record<string, string> = {
	"!": "EXCLAMATION MARK",
	'"': "QUOTATION MARK",
	"#": "NUMBER SIGN",
	"$": "DOLLAR SIGN",
	"%": "PERCENT SIGN",
	"&": "AMPERSAND",
	"'": "APOSTROPHE",
	"(": "LEFT PARENTHESIS",
	")": "RIGHT PARENTHESIS",
	"*": "ASTERISK",
	"+": "PLUS SIGN",
	",": "COMMA",
	"-": "HYPHEN MINUS",
	".": "FULL STOP",
	"/": "SOLIDUS",
	":": "COLON",
	";": "SEMINCOLON",
	"<": "LESS THAN SIGN",
	"=": "EQUALS SIGN",
	">": "GREATER THAN SIGN",
	"?": "QUESTION MARK",
	"@": "COMMERCIAL AT",
	"[": "LEFT SQUARE BRACKET",
	"\\": "REVERSE SOLIDUS",
	"]": "RIGHT SQUARE BRACKET",
	"^": "CIRCUMFLEX ACCENT",
	"_": "LOW LINE",
	"`": "GRAVE ACCENT",
	"{": "LEFT CURLY BRACE",
	"|": "VERTICAL LINE",
	"}": "RIGHT CURLY BRACE",
	"~": "TILDE"
};

/**
 * Q(t): the name of a quoted node. TikZ writes the tokens of the text out again (\scantokens) with the special
 * characters active, each of them standing for its name between @ (\tikz@lib@graph@quote@parser@done,
 * tikzlibrarygraphs.code.tex 548-556).
 */
function quotedName(t: string): string {
	return TikzUtil.spaced(
		TikzUtil.texString(t).replace(/[!-\/:-@\[-`{-~]/g, function (c) {
			return "@" + quotedCharNames[c] + "@";
		})
	);
}

/** The name of a node of a graph and its text, which GraphName gives. */
export type GraphName = {name: string; text: AST.SourceSpan};

/** GraphName(n). */
export function graphName(context: DrawingContext, n: AST.Graph.Node): GraphName {
	var name: string | undefined;
	let t: AST.SourceSpan | undefined;
	if (n.quotedRanges.isSome()) {
		const parts = n.quotedRanges.get;
		// (several parts, of a "" in the quotes: their text joined by ", made from the written quoted text)
		const first = parts.at(0);
		t =
			parts.length() === 1
				? first
				: first.input
						.span(first.start, parts.at(parts.length() - 1).end)
						.withText(parts.map((part) => part.text).mkString('"'));
		name = quotedName(t.text);
	} else if (n.name.isSome()) {
		// (a name with a macro is expanded and read by the rule of the names: a written value)
		name = Read.name(context, n.name.get);
	}
	if (n.textRange.isSome()) {
		t = n.textRange.get;
	}
	t ??= lexTeX(name ?? "").span();
	if (name === undefined || name === "") {
		name = anonymousName(context, "tikz@f@");
	}
	return {name: name, text: t};
}

/**
 * Connect(A, B, op, st): \tikz@lib@graph@joiner, tikzlibrarygraphs.code.tex 747-765. The options of the edge are keys
 * of /tikz/graphs/, and an unknown key is added to the options of the edges (GraphUnknown).
 */
/** @spec Connect */
function connect(context: DrawingContext, A: string[], B: string[], op: AST.Graph.EdgeOp, st: GraphState): void {
	/** @branch Connect[run] */
	context.group(function () {
		optionsOf(context, "edge", function () {
			context.env.gUnknown = "edge";
			Keys.styledOptions(context, [], op.opts, "/tikz/graphs/");
		});
		// (the arrows of the edges and the style of their kind, [⟨arrows⟩, every new ⟨kind⟩/.try]: constants;
		// -!- makes no edge)
		var arrows: AST.KeyList;
		switch (op.kind) {
			case "-!-":
				/** @branch Connect[case op.kind: '-!-'] */
				return;
			case "->":
				/** @branch Connect[case op.kind: '->'] */
				arrows = Code.keys("->, every new ->/.try");
				break;
			case "--":
				/** @branch Connect[case op.kind: '--'] */
				arrows = Code.keys("-, every new --/.try");
				break;
			case "<-":
				/** @branch Connect[case op.kind: '<-'] */
				arrows = Code.keys("<-, every new <-/.try");
				break;
			case "<->":
				/** @branch Connect[case op.kind: '<->'] */
				arrows = Code.keys("<->, every new <->/.try");
				break;
			default:
				throw illegalState("an edge of the kind " + op.kind);
		}
		// (an empty group has nothing to join: no edge, as in TikZ)
		if (A.length === 0 || B.length === 0) {
			/** @branch Connect[if |A| = 0 or |B| = 0] */
			return;
		}
		var kind = op.kind as LayoutEdgeKind;
		for (var j = 0; j < B.length; j++) {
			edge(context, A[Math.min(j, A.length - 1)], B[j], kind, arrows, st);
		}
		for (var i = B.length; i < A.length; i++) {
			edge(context, A[i], B[B.length - 1], kind, arrows, st);
		}
	});
}

/**
 * GraphUnknown(n): the use of an unknown key n of /tikz/graphs/, by Λ.gUnknown: in the options of a node, the key n of
 * /tikz/ (redirect unknown to tikz, tikzlibrarygraphs.code.tex 1216-1221); in the options of an edge, an item added to
 * the options of the edges that passes the value on to the key n (PassOn; \tikz@lib@graph@unknown@edge@option, 766-770);
 * elsewhere (the options of \graph and of a
 * group), undefined.
 */
/** @spec GraphUnknown */
function graphUnknown(context: DrawingContext, n: string): KeyUse<OrdinaryKeyValue> | undefined {
	/** @branch GraphUnknown[run] */
	var env = context.env;
	switch (env.gUnknown) {
		case "tikz":
			/** @branch GraphUnknown[case Λ.gUnknown: tikz] */
			return function (V) {
				Keys.underPath(context, "/tikz/", function () {
					Keys.passOn(context, V, [n]);
				});
			};
		case "edge":
			/** @branch GraphUnknown[case Λ.gUnknown: edge] */
			return function (V) {
				// (the key used with the value as the value of an item where the options of the edge are used, as TikZ
				// adds \pgfkeyscurrentname={#1} to them)
				var x = Keys.native(n, function (c) {
					Keys.passOn(c, V, [n]);
				});
				env.gEdges = env.gEdges.concat([
					new AST.KeyList(List.fromArray<Option<AST.KeyItemType>>([new Option.Some(x)]))
				]);
			};
		case undefined:
			/** @branch GraphUnknown[case Λ.gUnknown: ⊥] */
			return undefined;
	}
}
Keys.defineUnknown("/tikz/graphs", graphUnknown);

/**
 * Edge(u, v, k, a, st): the edge of the kind k from u to v with the arrows and the style of its kind a, and the options
 * and the nodes of the edges where it is written (1657-1676); simple keeps the last edge of two nodes, either way, and
 * draws it at the end (\tikz@lib@graph@set@simple@edge, tikzlibrarygraphs.code.tex 118-129).
 */
/** @spec Edge */
function edge(context: DrawingContext, u: string, v: string, k: LayoutEdgeKind, a: AST.KeyList, st: GraphState): void {
	/** @branch Edge[run] */
	var e: GraphEdge = {u: u, v: v, kind: k, arrows: a, keys: context.env.gEdges, nodes: context.env.gEdgeNodes};
	if (context.env.gSimple) {
		/** @branch Edge[if Λ.gSimple] */
		st.edges = st.edges.filter(function (x) {
			return !((x.u === u && x.v === v) || (x.u === v && x.v === u));
		});
		st.edges.push(e);
	} else {
		/** @branch Edge[else of if Λ.gSimple] */
		drawEdge(context, e, st);
	}
}

/**
 * DrawEdge(e, st): the statement \path[->, every new ->/.try] (u) edge[opts] nodes (v); (new ->,
 * tikzlibrarygraphs.code.tex 21-41, \tikz@lib@graph@default@new@edge 1657-1676): each end is the node of its name in
 * st.nodes, which NodeEval resolved when the graph read it.
 */
/** @spec DrawEdge */
function drawEdge(context: DrawingContext, e: GraphEdge, st: GraphState): void {
	/** @branch DrawEdge[run] */
	var end = function (n: string): string {
		var r = st.nodes.get(n);
		if (r === undefined) {
			throw illegalState("an end of an edge of a graph is a node that the graph read");
		}
		return r;
	};
	var opts = List.fromArray(
		e.keys.map(function (x) {
			return optionsItem(Keys.kept("graph edges", x));
		})
	);
	var layout = context.env.layout;
	if (layout !== undefined) {
		/** @branch DrawEdge[if Λ.layout ≠ ⊥] */
		// (in a layout, the edge is an arc between the vertices of its ends, drawn where their nodes are placed: \pgfgdedge
		// through new ->, tikzlibrarygraphdrawing.code.tex 86-90; drawn the same as any edge of a graph: section 38,
		// issue-graph-layout)
		layout.depositArc(context, end(e.u), end(e.v), e.kind, opts, function (u, v, p) {
			edgeStatement(context, e.arrows, u, v, p, opts, e.nodes);
		});
		return;
	}
	edgeStatement(
		context,
		e.arrows,
		findNodeAsWritten(context, end(e.u)),
		findNodeAsWritten(context, end(e.v)),
		context.env.toPath,
		opts,
		e.nodes
	);
}

/**
 * EdgeStatement(o, u, v, p, opts, labels): the statement \path[o] (u) edge[opts] labels (v); between the nodes u and v,
 * with the to path p from its start, before its options (the to path in force, or the path that a layout gives an arc),
 * and what comes after the edge (AfterPath): an edge of a graph (DrawEdge), and an arc of a layout where its nodes are
 * placed, which TikZ draws as \draw (u) edge[to path={<route> \tikztonodes}, opts] labels (v)
 * (\pgfgdtikzedgecallback, tikzlibrarygraphdrawing.code.tex 113-130: there the to path comes after every edge; here it
 * comes before the options of the path, so that a to path of every edge counts too: section 38, issue-graph-layout).
 */
/** @spec EdgeStatement */
function edgeStatement(
	context: DrawingContext,
	o: AST.KeyList,
	u: NodeRef,
	v: NodeRef,
	p: ToPath,
	opts: List<AST.Options>,
	labels: GivenLabels[]
): void {
	/** @branch EdgeStatement[run] */
	pathStatement(context, function () {
		context.env.toPath = p;
		pathElements(context, List.fromArray<AST.PathElemType>([new AST.Path.Options(optionsItem(o))]));
		moveToEnd(context, {kind: "node", ref: u, anchor: undefined});
		var after = edgeTo(
			context,
			toStart(context),
			function (): ToEnd {
				return {kind: "node", ref: v, anchor: undefined};
			},
			opts,
			labels
		);
		afterPath(context, after);
	});
}

Keys.define("/tikz/graphs/grow right", function (c, v) {
	var d = Read.eval(c, v);
	var env = c.env;
	env.gChainShift = d.u ? {x: d.v, y: 0} : Geometry.mul(d.v, env.X);
	env.gLogicalWidth = 1;
	env.gSep = undefined;
	graphAnchor(c, {h: "center"});
});

/**
 * @auto anchor horizontal and vertical of the graphs (tikzlibrarygraphs.code.tex 2225-2232): the side of the anchor
 * of the nodes, and nodes={anchor=…} added in the order of the keys, so that a later nodes={anchor=…} is used.
 */
function graphAnchor(c: DrawingContext, side: Partial<GraphSide>): void {
	var env = c.env;
	env.gAnchor = Object.assign({}, env.gAnchor, side);
	env.gNodes = env.gNodes.concat([AST.keyList(AST.keyItem("anchor", anchorOfSides(env.gAnchor)))]);
}

/** The sides of the anchor of the nodes of a graph: horizontal and vertical. */
type GraphSide = {h: "center" | "west" | "east"; v: "center" | "north" | "south"};

/**
 * The anchor of the sides h and v (\tikz@lib@graph@auto@h@v, tikzlibrarygraphs.code.tex 2244-2252): center for both
 * centers, else the point of the compass of the signs of the two sides (center 0).
 */
function anchorOfSides(s: GraphSide): CompassName | "center" {
	var d = {x: s.h === "center" ? 0 : compassSigns(s.h).x, y: s.v === "center" ? 0 : compassSigns(s.v).y};
	return d.x === 0 && d.y === 0 ? "center" : compassName(d);
}
Keys.define("/tikz/graphs/grow right sep", function (c, v) {
	var env = c.env;
	env.gChainShift = {x: 1, y: 0};
	env.gSep = Read.length(c, v);
	graphAnchor(c, {h: "west"});
});
Keys.define("/tikz/graphs/branch down", function (c, v) {
	var d = Read.eval(c, v);
	var env = c.env;
	env.gGroupShift = d.u ? {x: 0, y: -d.v} : Geometry.mul(-d.v, env.Y);
	env.gLogicalDepth = 1;
	graphAnchor(c, {v: "center"});
});
Keys.define("/tikz/graphs/use existing nodes", function (c, v) {
	c.env.gUseExisting = Read.bool(c, v);
});
Keys.define("/tikz/graphs/simple", function (c) {
	c.env.gSimple = true;
});
Keys.define("/tikz/graphs/nodes", function (c, v) {
	c.env.gNodes = c.env.gNodes.concat([v]);
});
Keys.define("/tikz/graphs/edges", function (c, v) {
	c.env.gEdges = c.env.gEdges.concat([v]);
});
Keys.define("/tikz/graphs/edge node", function (c, v) {
	// (the labels given by the key, placed with the names in use here, as edge node: section 20)
	c.env.gEdgeNodes = c.env.gEdgeNodes.concat([{labels: v, scope: readingScope(c)}]);
});

// ======== 34. the sublayouts of graph drawing

/**
 * SublayoutEval(x, st): an element // of a graph (\tikz@lib@layout@start, tikzlibrarygraphs.code.tex 1130-1198): the
 * subgraph node written before the // (SubgraphNode of the collection Λ.layout; outside a layout, an error, as in TikZ:
 * InterfaceCore.lua 100), whose subgraph is the collection of the nodes and the edges of the group, and the group in a
 * scope with the options of the element, keys of /tikz/graphs/ (a layout key there makes it a sublayout: LayoutScope).
 * The nodes of the group are not sources or targets of the element (their colors are taken away, 1182-1187); the
 * subgraph node is both.
 */
/** @spec SublayoutEval */
function sublayoutEval(context: DrawingContext, x: AST.Graph.Sublayout, st: GraphState): GraphResult {
	/** @branch SublayoutEval[run] */
	var s: {name: string; subgraph: LayoutHost} | undefined;
	if (x.node.isSome()) {
		/** @branch SublayoutEval[if x.node ≠ ⊥] */
		var C = context.env.layout;
		if (C === undefined) {
			/** @branch SublayoutEval[if Λ.layout = ⊥] */
			throw error("no graph drawing scope open");
		}
		s = C.subgraphNode(context, x.node.get, st);
	} else {
		/** @branch SublayoutEval[else of if x.node ≠ ⊥] */
		s = undefined;
	}
	context.group(function () {
		if (s !== undefined) {
			/** @branch SublayoutEval[if s ≠ ⊥] */
			context.env.layout = s.subgraph;
		}
		scopeEnv(
			context,
			function () {
				Keys.styledOptions(context, [], x.opts, "/tikz/graphs/");
			},
			function () {
				groupEval(context, x.body, st);
			}
		);
	});
	var ends =
		s !== undefined
			? /** @branch SublayoutEval[if s ≠ ⊥ #2] */ [s.name]
			: /** @branch SublayoutEval[else of if s ≠ ⊥] */ [];
	return {sources: ends, targets: ends, width: 0, depth: 0};
}

/** NamedNode(n): the node of the name n, resolved; ⊥ for none. */
/** @spec NamedNode */
function namedNode(context: DrawingContext, n: string | undefined): NodeRef | undefined {
	var r = n === undefined ? undefined : nodeNamed(context, n);
	return r === undefined ? undefined : {name: n as string, node: r};
}
