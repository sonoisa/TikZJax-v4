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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarytrees.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarypetri.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.standard.code.tex
 *    tex/generic/pgf/graphdrawing/tex/tikzlibrarygraphdrawing.code.tex
 *    tex/generic/pgf/graphdrawing/tex/pgflibrarygraphdrawing.code.tex
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/interface/InterfaceCore.lua
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, Copyright (c) Jannis Pohlmann
 *    (tikzlibrarygraphs.code.tex, tikzlibrarygraphs.standard.code.tex), and Copyright (c) Renée Ahrens, Olof Frahm, Jens Kluttig, Matthias Schulz and
 *    Stephan Schuster (tikzlibrarygraphdrawing.code.tex, pgflibrarygraphdrawing.code.tex), used under the LaTeX
 *    Project Public License 1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the scopes of to, the curved to paths (their ends, the bounds of
 *    the distances of their controls and their written controls), the trees,
 *    the tokens of the petri library, the names of the quoted nodes of graphs (the names of the special characters in
 *    them are in util/tikz/QuotedCharacters.ts), the naming (paths, numbering, fresh names) and the typesetting of the nodes of graphs, the operators of graphs (simple), and the nodes and the edges
 *    of graphs, the edge operations, the edge kinds and anchors, edge end annotations, placement strategies, color
 *    classes and connectors of graphs, the graphs that declare names and the standard graphs, the edges from parents and the sublayouts handed to the layouts of graph drawing
 *    (eval/lib/GraphDrawing.ts), written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The connections of the evaluation (Part II of docs/tikz_language_specification.html, sections 30, 31 and 34): to
// and edge with their paths, the trees (with the tokens of petri, a growth of the trees), and the graphs.

import {NameTable} from "../../../core/tikz/NameTable.js";
import {error, illegalState, unknownKind} from "../../../core/tikz/TikzError.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {AST, isMissing, NOVALUE} from "../../../input/tikz/TikzNodes.js";
import {constantSpan, lexTeX} from "../../../input/tikz/TexInput.js";
import {TikzParser, coordinateNode, textRule} from "../../../input/tikz/TikzParser.js";
import {QUOTED_CHARACTER_NAMES} from "../../../util/tikz/QuotedCharacters.js";
import type {QuotedCharacter} from "../../../util/tikz/QuotedCharacters.js";
import {Degrees, NameText, TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";
import type {Constant} from "../../../util/tikz/TikzUtil.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {Env, Code, fieldOf, nameAST} from "../Env.js";
import type {AngleValue, EnvField, GivenLabels, LayoutHost, ToEnd} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys, runUserStatements} from "../Keys.js";
import type {KeyArg, KeyEffect, KeyEffectOf, KeyUse, OrdinaryKeyValue} from "../Keys.js";
import {Made, definitionScope, expandTokens, readKeyValue, readRequired} from "../Macros.js";
import type {GraphAnchorKey, GraphListKey, GraphNodeList} from "../Macros.js";
import {keyText} from "../Repositories.js";
import type {KeyText} from "../Repositories.js";
import {Anchor, compassName, compassSigns} from "../NodeShapes.js";
import type {NodeRecord, NodeRef} from "../NodeShapes.js";
import type {CompassName} from "../../../util/tikz/ShapeKeyDeclarations.js";
import type {LayoutEdgeKind} from "../../../util/tikz/LayoutEdge.js";
import {augment, onSegment, placeLabels} from "./Kinds.js";
import type {PlaceNext} from "./Kinds.js";
import {collectOptions, finite, foreachValues, loop, loopStart, optionsOf, runTransforms} from "./Values.js";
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
import {Read, angle, part, readAngle, readOperand, withReadValue} from "../Read.js";
import {canvasScope, pathScope, scopeEnv, useOptions, withHooks} from "./Scopes.js";
import {border, groupElements, localPath, moveAt, pathElements, withOperationTarget} from "./Paths.js";
import {keepObject, pathStatement, subPath} from "./PathUses.js";
import {
	afterNative,
	afterPath,
	anonymousName,
	collectAfter,
	lateOptions,
	madeContent,
	nameItem,
	nativeKeys,
	node,
	nodeEnd,
	nodeSets,
	optionsItem,
	writtenText
} from "./Nodes.js";
import type {After, NodeSource} from "./Nodes.js";

declare module "../Env.js" {
	// (the operations of a collection of graph drawing that the edges and the graphs call: section 34; the library graph
	// drawing implements them, eval/lib/GraphDrawing.ts)
	interface LayoutHost {
		// DepositArc(Λ.layout, u, v, k, opts, draw): the arc of an edge between the vertices of the names u and v, which
		// draw draws between its ends (their nodes, with the anchors of the arc) along the path p that the layout gives it
		depositArc(
			context: DrawingContext,
			u: string | undefined,
			v: string | undefined,
			k: LayoutEdgeKind,
			opts: List<AST.Options>,
			draw: (u: ToEnd, v: ToEnd, p: ToPath) => void
		): void;
		// JoinLayout(Λ.layout, n): the vertex of the name n, written again in a graph, joins the collections here
		joinLayout(context: DrawingContext, n: string): void;
		// SubgraphNode(Λ.layout, n, st): the subgraph node n of a sublayout, and its subgraph
		subgraphNode(context: DrawingContext, n: AST.Graph.Node, st: GraphState): {name: NameText; subgraph: LayoutHost};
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
				evaluate(context: DrawingContext): PlaceNext;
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

/**
 * The growth of a tree (Λ.growth), over which Growth switches: the default one of grow and grow', with its angle, read
 * when the key is used (⊥ while no key of the growth is in force, which Growth reads as the angle of TikZJax -90°),
 * whether grow' swaps the sides of the children, and the level of the key, whose children stay at their level distance
 * (\tikz@special@level, tikz.code.tex 1384-1389, 1437); the circle of grow cyclic; the tokens of petri; and, of the
 * library trees, the circle from the angle start (clockwise from: sign -1; counterclockwise from: 1) and the three
 * points of grow via three points, kept as written and read where a child is placed (\def, tikzlibrarytrees.code.tex
 * 20-24, 77, 83).
 */
type TreeGrowth =
	| {kind: "default"; angle: Degrees | undefined; swap: boolean; special: number}
	| {kind: "cyclic"}
	| {kind: "tokens"}
	| {kind: "circle"; start: KeyArg<AST.Expr>; sign: 1 | -1}
	| {kind: "three points"; points: KeyArg<AST.ThreePoints>};

/** The fields of the keys and the trees, and the tokens of petri (section 31). */
interface TreeEnvFields {
	// whether the path of a child still needs its edge from parent (\tikz@edge@to@parent@needed, tikz.code.tex 4667)
	efpNeeded: boolean;
	// Λ.childMissing: whether a child makes nothing (missing, \iftikz@child@missing of tikz.code.tex 1364-1365)
	childMissing: boolean;
	treeLevel: number;
	// how the children of a node are placed (the growth function, \tikz@grow of tikz.code.tex 1379, 1399), which each
	// key of the growth sets as a whole: the layouts read the parameters of graph drawing instead (Λ.gd)
	growth: TreeGrowth;
	// the distances of the trees in pt, read when the key is used (\pgfmathsetlength into a register, tikz.code.tex
	// 1376-1377): \tikzleveldistance and \tikzsiblingdistance
	levelDistance: number;
	siblingDistance: number;
	// (an angle: written, read in Λ.trigFormat where it is used, or TikZJax's in degrees: ReadAngle)
	siblingAngle: AngleValue;
	growthParentAnchor: KeyArg<AST.Expr | AST.Name>;
	// the anchors of the parent and the child of an edge from parent (⊥: none, the empty text of \tikzparentanchor and
	// \tikzchildanchor, tikz.code.tex 1413-1414), read where their texts are put: LineAnchor
	parentAnchor: KeyArg<AST.Expr | AST.Name> | undefined;
	childAnchor: KeyArg<AST.Expr | AST.Name> | undefined;
	// the value of edge from parent path as the key keeps it, read where the edge is made
	efpPath: KeyArg<AST.PathValue>;
	tokenDistance: KeyArg<AST.Expr>;
}

/** The fields of the graphs (section 34). */
interface GraphEnvFields {
	// the width and the depth that a node adds to the numbers of the placement (placement/logical node width and
	// placement/logical node depth), how the positions are made of these numbers (placement/compute position), and
	// whether a key of the group being read has placed it (PlaceGroup, which GroupEval reads at the end of the group)
	gLogicalWidth: NodeMeasure;
	gLogicalDepth: NodeMeasure;
	gPlacement: PlacementName;
	gPlaced: boolean;
	gNodes: KeyArg<AST.KeyList>[];
	gEdges: KeyArg<AST.KeyList>[];
	// the nodes of the edges (@edges node): the labels after edge[…], in the order that the keys gave them
	gEdgeNodes: GivenLabels[];
	gUseExisting: boolean;
	gSimple: boolean;
	// the operators of the graph, of the group, of the node or of the edge whose options are being read, which runs them
	// after the options (@operators, emptied before them: tikzlibrarygraphs.code.tex 207, 344, 753, 1053; run 226, 757-765,
	// 791, 1092, 1213: RunOperators)
	gOperators: GraphOperator[];
	// what the node whose options are being read gives to the edges that begin and end at it (GraphNodeOptions), ⊥ out of
	// the options of a node
	gEnds: GraphEnds | undefined;
	// the sides of the anchor of the nodes (@auto anchor horizontal and vertical)
	gAnchor: {h: GraphSide["h"]; v: GraphSide["v"]};
	// the path of the names of the nodes (name, trie), the separator that name puts after a name, fresh nodes, the
	// numbers of number nodes (⊥ for none) and their separator, trie (GraphNodeName); the separators are kept as
	// written and read where they are put, as TikZ keeps them and \edefs them there (.store in and \def,
	// tikzlibrarygraphs.code.tex 1290, 1390; \edef, 877, 1393), ⊥ for the initial one, a space (\space, 1291, 1391),
	// which no name can write (Name trims its spaces: GraphSeparator)
	gPath: NameText;
	gNameSep: KeyArg<AST.Name | AST.Text> | undefined;
	gFresh: boolean;
	gNumbering: GraphNumbering | undefined;
	gNumberSep: KeyArg<AST.Name | AST.Text> | undefined;
	gTrie: boolean;
	// how the text of a node is typeset: the code of typeset (empty nodes: an empty one), where \tikzgraphnodetext is the
	// text; math for math nodes; ⊥ for the text itself (GraphNodeText)
	gTypeset: KeyArg<AST.Tokens> | "math" | undefined;
	// the code that as gives the node being made, in place of the typeset text (\tikzgraphnodeas, which each node sets
	// back to the typeset text before its options: tikzlibrarygraphs.code.tex 960, 1403; GraphNodeText)
	gAs: KeyArg<AST.Tokens> | undefined;
	// the graphs that declare gives names, with those of graphs.standard (DeclaredGraph)
	gDeclared: ReadonlyMap<string, AST.Graph.Group>;
	// the text, the name, the path and the full name of the node of a graph being made, in its statement
	// (\tikzgraphnodetext, \tikzgraphnodename, \tikzgraphnodepath, \tikzgraphnodefullname: section 20)
	gNode: GraphNodeNames | undefined;
}

/**
 * The numbers of number nodes: the next one, which each node named under the key takes (one object for the key, so
 * that the groups inside it go on with the same numbers, and a new key starts its own).
 */
export interface GraphNumbering {
	next: number;
}

/**
 * An operator of a graph, of a group, of a node or of an edge (simple, a color class, a connector): what it does over
 * the nodes of its group, of the node or of the chain (RunOperators).
 */
export type GraphOperator = (context: DrawingContext, nodes: NameText[], st: GraphState) => void;

/**
 * What a node adds to the width or to the depth of the placement (NodeSize): 1, or the size of the node along an axis
 * (h: from its west to its east, v: from its south to its north) and sep (\tikz@lib@graph@width@sep and
 * \tikz@lib@graph@depth@sep, tikzlibrarygraphs.code.tex 2270-2279).
 */
type NodeMeasure =
	| {readonly kind: "one"}
	| {readonly kind: "size"; readonly axis: "h" | "v"; readonly sep: KeyArg<AST.Expr>};

/** How the nodes are placed (PlacePosition): Cartesian, circular, grid and no placement. */
type PlacementName = "cartesian" | "circular" | "grid" | "none";

/** What a node of a graph gives to its edges at one end: their options and their nodes, as edges and edge node. */
interface EdgeEnd {
	readonly keys: KeyArg<AST.KeyList>[];
	readonly labels: GivenLabels[];
}

/** What a node of a graph gives to the edges that begin (source) and end (target) at it, ⊥ for nothing. */
export interface GraphEnds {
	readonly source: EdgeEnd | undefined;
	readonly target: EdgeEnd | undefined;
}

/** A node that gives nothing to its edges. */
const NO_ENDS: GraphEnds = {source: undefined, target: undefined};

/** The names of a node of a graph (GraphNodeName): its text, its name, the path before it and its full name. */
export interface GraphNodeNames {
	text: AST.Tokens;
	name: NameText;
	path: NameText;
	full: NameText;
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
		growth: {kind: "default", angle: undefined, swap: false, special: -1},
		levelDistance: 15 * TikzConstants.units.mm,
		siblingDistance: 15 * TikzConstants.units.mm,
		siblingAngle: Degrees.of(20),
		growthParentAnchor: Code.read(TikzParser.anchorPlaceValue, constantSpan("center")),
		parentAnchor: undefined,
		childAnchor: undefined,
		efpPath: Code.pathValue("(\\tikzparentnode\\tikzparentanchor) -- (\\tikzchildnode\\tikzchildanchor)"),
		tokenDistance: Code.xFull("1.5ex")
	};
	var graph: GraphEnvFields = {
		gLogicalWidth: {kind: "one"},
		gLogicalDepth: {kind: "one"},
		gPlacement: "cartesian",
		gPlaced: false,
		gNodes: [],
		gEdges: [],
		gEdgeNodes: [],
		gUseExisting: false,
		gSimple: false,
		gOperators: [],
		gEnds: undefined,
		gAnchor: {h: "center", v: "center"},
		gPath: NameText.constant(""),
		gNameSep: undefined,
		gFresh: false,
		gNumbering: undefined,
		gNumberSep: undefined,
		gTrie: false,
		gTypeset: undefined,
		gAs: undefined,
		gNode: undefined,
		gDeclared: STANDARD_GRAPHS
	};
	Object.assign(env, to, tree, graph);
});

/**
 * The graphs of the library graphs.standard (tikzlibrarygraphs.standard.code.tex 20-84), each as its declaration
 * writes it: I_n makes the nodes, one for each value of V, and the others are I_n with a connector, or two of it, with
 * the nodes V and W. The variable of I_n is \tikzgraphnodetext, which is the text of the node in its options too, and so
 * hides no variable of the user.
 */
const STANDARD_GRAPHS: ReadonlyMap<string, AST.Graph.Group> = new Map(
	(
		[
			["subgraph I_n", "\\foreach \\tikzgraphnodetext in \\tikzgraphV { \\tikzgraphnodetext }"],
			["subgraph I_nm", "subgraph I_n [name shore V] -- [no edges] subgraph I_n [name shore W, V=\\tikzgraphW]"],
			["subgraph K_n", "[clique] subgraph I_n"],
			[
				"subgraph K_nm",
				"[color class=shore V, color class=shore W, complete bipartite={shore V}{shore W}] subgraph I_n [name shore V, shore V] -- [no edges] subgraph I_n [name shore W, V=\\tikzgraphW, shore W]"
			],
			["subgraph C_n", "[cycle] subgraph I_n"],
			["subgraph P_n", "[path] subgraph I_n"],
			["subgraph Grid_n", "[grid] subgraph I_n"]
		] as const
	).map(([name, body]) => [name, Code.read(TikzParser.graphGroup, constantSpan(body))])
);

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
function unanchoredTargetName(
	context: DrawingContext,
	coordinate: AST.CoordExprType | undefined
): NameText | undefined {
	/** @branch UnanchoredTargetName[run] */
	return coordinate === undefined
		? undefined
		: withReadValue<AST.CoordExpr, NameText | undefined>(context, coordinate, (c) =>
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
	nameOf: (name: NameText) => NameText = (name) => name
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
		// (the to, from its target to what comes after it, is a level of the evaluation: Nested)
		context.evaluation.nested(function () {
			// (the target cycle is the to to (current subpath start), whose text is \tikztotarget, then -- cycle:
			// WithOperationTarget)
			withOperationTarget(context, r.target, AST.subpathStartTo(), (target) => {
				var path = context.pathEnv;
				var start = toStart(context);
				var tgt = toTarget(context, target);
				var after: After | undefined;
				// (the path of the to is a scope of the path: \tikz@do@to of tikz.code.tex)
				pathScope(
					context,
					function () {
						var env = context.env;
						env.toStart = start;
						env.toTarget = tgt;
						env.toLabels = [];
						env.after = [];
						// (the codes before the path of the to run before its options, and the codes after it are those set
						// by them, run in them: \pgfextra{\tikz@atbegin@to} before [every to][options],
						// \pgfextra{\tikz@atend@to} after the path, tikz.code.tex 3093-3096; they run while the path is
						// read, Stmts, and a path that they draw is a path of its own, section 38, issue-to-codes-paths)
						withHooks(
							context,
							env.atBeginTo,
							function () {
								// (the options are options of the path of the to, whose transformations apply at once:
								// \tikz@do@to, tikz.code.tex 3087-3095; every to and the options are two lists, 3095)
								optionsOf(context, "to", function () {
									Keys.styledOptions(context, [Keys.styleTry("every to")]);
									Keys.styledOptions(context, [], r.opts);
								});
								env.toLabels = env.toLabels.concat([{labels: new AST.Items(r.labels)}]);
								env.toPath(context, start, tgt);
							},
							function () {
								return env.atEndTo;
							}
						);
						after = collectAfter(context);
					},
					true
				);
				// (a label there is a label of the last node, \tikzlastnode)
				afterPath(context, after!);
				path.updateNext = true;
				path.updateCurrent = true;
			});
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
 * PlaceToLabels(): the labels of the to or the edge (Λ.toLabels), each list placed in order; a list given with the
 * definitions where it was given (the labels of an edge of a layout, drawn after the layout) is placed with those
 * definitions again (DefinedHere).
 */
/** @spec PlaceToLabels */
function placeToLabels(context: DrawingContext): void {
	/** @branch PlaceToLabels[run] */
	context.env.toLabels.forEach(function (g) {
		const place = () => withReadValue(context, g.labels, (x) => placeLabels(context, x.items));
		if (g.defined !== undefined) {
			/** @branch PlaceToLabels[if g が定義を持つ] */
			g.defined(place);
		} else {
			/** @branch PlaceToLabels[else of if g が定義を持つ] */
			place();
		}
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
			// (the labels written after the edge, given here)
			var labels: GivenLabels[] = [{labels: new AST.Items(r.labels)}];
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
				const nameOf = (name: NameText) => ppName(context, name);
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
			// (the edge and what comes after it are a level of the evaluation, Nested; an arc deposited in a layout is
			// counted where it is drawn, EdgeStatement)
			context.evaluation.nested(function () {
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
): After {
	/** @branch EdgeTo[run] */
	var after: After | undefined;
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
							after = collectAfter(context);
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
	return after!;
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
		// (each written control is read on its own, and the curve uses the trees read: ReadOperand, section 20)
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
	parent: NameText,
	parentName: NameText,
	P: NodeRecord,
	n: number,
	level: number
): void {
	/** @branch ChildBody[run] */
	// (the body of the child is a level of the evaluation: Nested)
	context.evaluation.nested(function () {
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
				NameText.join(parentName, NameText.constant("-"), NameText.number(index)),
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
						edgeFromParent(context, Option.empty);
					}
				});
			});
		});
	});
}

/** ChildNode(name, head): the node of a child, a path of its own; a child without a node has a coordinate. */
/** @spec ChildNode */
function childNode(context: DrawingContext, name: NameText, head: AST.Path.Node | undefined): void {
	/** @branch ChildNode[run] */
	subPath(context, function () {
		var items: AST.NodeItemType[] = [nameItem(name), optionsItem(Code.keys("every child node"))];
		// (a child without a node has a coordinate: \tikz@childnode)
		var n = head !== undefined ? head.n : coordinateNode([]);
		node(context, items.concat(n.items.toArray()), nodeEnd(context, n.end), undefined);
	});
}

augment(AST.Path.EdgeFromParent, {
	/** @spec Path⟦w'edge' w'from' w'parent' opts⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'edge' w'from' w'parent' opts⟧[run] */
		// (an edge from parent that is written takes the place of the default one: \let, tikz.code.tex 3140)
		context.env.efpNeeded = false;
		return edgeFromParent(context, this.opts);
	}
});

/**
 * EdgeFromParent(opts): the line of a child to its parent with its options, and the placement of the next objects of
 * the path, the labels of the line (PathElements): those of its last segment, or, in a layout, where the line is drawn
 * after the path, those of its arc, which keep the definitions of their place (DefinedHere).
 */
/** @spec EdgeFromParent */
function edgeFromParent(context: DrawingContext, opts: Option<AST.Options>): PlaceNext {
	/** @branch EdgeFromParent[run] */
	var layout = context.env.layout;
	if (layout !== undefined) {
		/** @branch EdgeFromParent[if Λ.layout ≠ ⊥] */
		// (in a layout, the line is an arc from the parent to the child, drawn with its options and its nodes where they
		// are placed: edge from parent macro=\tikz@gd@edge@from@parent@macro, tikzlibrarygraphdrawing.code.tex 80,
		// 136-138, instead of [style=edge from parent, opts] and edge from parent path, tikz.code.tex 1368-1369)
		var written = List.fromArray(opts.isSome() ? [opts.get] : []);
		var given: GivenLabels[] = [];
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
		return function (c, x) {
			given.push({labels: new AST.Items(List.fromArray([x])), defined: definitionScope(c)});
		};
	}
	// (the line run here is a level of the evaluation, Nested; an arc deposited in a layout is counted where it is
	// drawn, EdgeStatement)
	context.evaluation.nested(function () {
		// (one list: [style=edge from parent, opts], tikz.code.tex 1369)
		Keys.styledOptions(context, [Keys.styleTry("edge from parent")], opts);
		withReadValue(context, context.env.efpPath, (x) => pathElements(context, x.elems));
	});
	return onSegment;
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
	var growth = env.growth;
	switch (growth.kind) {
		case "default":
			/** @branch Growth[case Λ.growth: default(d, swap, special)] */
			// (⊥ is the initial grow=down of the trees, tikz.code.tex 1448, set before the library graphdrawing forwards
			// grow to graph drawing)
			var g = readAngle(
				context,
				growth.angle === undefined
					? /** @branch Growth[if d = ⊥] */ directionName("down")
					: /** @branch Growth[else of if d = ⊥] */ growth.angle
			);
			var ab = growth.swap
				? /** @branch Growth[if swap] */ [g + 90, g - 90]
				: /** @branch Growth[else of if swap] */ [g - 90, g + 90];
			env.T = G.compose(env.T, G.shift(G.polar(g, env.levelDistance)));
			if (growth.special !== level) {
				/** @branch Growth[if special ≠ ℓ] */
				var sd = env.siblingDistance;
				env.T = G.composeAll(env.T, G.shift(G.polar(ab[0], ((n + 1) / 2) * sd)), G.shift(G.polar(ab[1], i * sd)));
			}
			break;
		case "cyclic":
			/** @branch Growth[case Λ.growth: cyclic] */
			env.T = G.composeAll(
				env.T,
				G.rotate(readAngle(context, env.siblingAngle) * (i - (n + 1) / 2)),
				G.shift({x: env.levelDistance, y: 0})
			);
			break;
		case "tokens":
			/** @branch Growth[case Λ.growth: tokens] */
			var tp = n < tokenPositions.length ? tokenPositions[n][i - 1] : [0, 0];
			env.T = G.compose(env.T, G.shift(G.mul(Read.length(context, env.tokenDistance), {x: tp[0], y: tp[1]})));
			break;
		case "circle":
			/** @branch Growth[case Λ.growth: circle(start, sign)] */
			var theta = readAngle(context, growth.start) + growth.sign * readAngle(context, env.siblingAngle) * (i - 1);
			env.T = G.compose(env.T, G.shift(G.polar(theta, env.levelDistance)));
			break;
		case "three points":
			/** @branch Growth[case Λ.growth: threePoints(v)] */
			// (the place of one child, that of the first and that of the second of two children:
			// tikzlibrarytrees.code.tex 26-54)
			var [p1, p2, p3] = withReadValue(context, growth.points, (t) =>
				[t.a, t.b, t.c].map((p) => withReadValue(context, p, (ce) => scanPoint(context, ce, context.pathEnv.S)))
			);
			env.T = G.composeAll(
				env.T,
				G.shift(p1),
				G.shift(G.mul(n - 1, G.sub(p2, p1))),
				G.shift(G.mul(i - 1, G.sub(p3, p2)))
			);
			break;
		default:
			throw unknownKind(growth);
	}
}

// (read when the key is used, after its whole value: .5\tikzleveldistance is half the distance before;
// \pgfmathsetlength, tikz.code.tex 1376-1377)
Keys.define("/tikz/level distance", function (c, v) {
	c.env.levelDistance = Read.length(c, v);
});
Keys.define("/tikz/sibling distance", function (c, v) {
	c.env.siblingDistance = Read.length(c, v);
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
		c.env.growth = {kind: "default", angle: Degrees.of(angle), swap: swap, special: c.env.treeLevel};
	};
};
Keys.define("/tikz/grow", growKey(false));
Keys.define("/tikz/grow'", growKey(true));
Keys.define("/tikz/grow cyclic", function (c) {
	c.env.growth = {kind: "cyclic"};
	Keys.defineByTable(c, "/tikz/grow cyclic");
});
Keys.define("/tikz/clockwise from", function (c, v) {
	c.env.growth = {kind: "circle", start: v, sign: -1};
});
Keys.define("/tikz/counterclockwise from", function (c, v) {
	c.env.growth = {kind: "circle", start: v, sign: 1};
});
Keys.define("/tikz/grow via three points", function (c, v) {
	c.env.growth = {kind: "three points", points: v};
});
Keys.define("/tikz/growth parent anchor", function (c, v) {
	// (the AST of the value of <anchor-place-value>, read where the child is placed: NodeAnchor)
	c.env.growthParentAnchor = v;
});
Keys.define("/tikz/parent anchor", function (c, v) {
	// (the AST of the value of <anchor-place-value>, read where \tikzparentanchor is put: LineAnchor)
	c.env.parentAnchor = v;
});
Keys.define("/tikz/child anchor", function (c, v) {
	c.env.childAnchor = v;
});
Keys.define("/tikz/edge from parent path", function (c, v) {
	c.env.efpPath = v;
});

/**
 * LineAnchor(v): the anchor of an end of the line of a tree from the value v of a key: Λ.parentAnchor and Λ.childAnchor,
 * read when the text of \tikzparentanchor or \tikzchildanchor is put (emit), not when the name is looked up
 * (Evaluation.ts gives LineAnchor to Macros.ts: MeaningReads), and tail anchor and head anchor of the arcs of a layout,
 * to which those keys forward, read where the arc is made (GraphDrawingOptions). None for no value (the initial value,
 * the empty text: tikz.code.tex 1413-1414) and for the anchor border (the empty text too: the keys compare the text
 * with \tikz@border@text, 1373-1374, 1412): the line ends at the border of the node.
 */
/** @spec LineAnchor */
export function lineAnchor(context: DrawingContext, v: KeyArg<AST.Expr | AST.Name> | undefined): Anchor | undefined {
	/** @branch LineAnchor[run] */
	if (v === undefined) {
		/** @branch LineAnchor[if v = ⊥] */
		return undefined;
	}
	var x = withReadValue(context, v, (a) => anchorOf(context, a));
	if (x.kind === "named" && x.name === "border") {
		/** @branch LineAnchor[if x が名前 border のアンカー] */
		return undefined;
	}
	return x;
}
Keys.define("/tikz/missing", function (c, v) {
	c.env.childMissing = Read.bool(c, v);
});
Keys.define("/tikz/children are tokens", function (c) {
	c.env.growth = {kind: "tokens"};
	c.env.efpPath = Code.pathValue("");
});
/** A token of TokenChildren: the keys of its node after token, and its text (none: empty). */
interface TokenItem {
	keys: AST.KeyList;
	text: AST.Tokens | undefined;
}

/**
 * TokenChildren(items): the tokens of a place, after the node (append after command of the library petri,
 * AfterNative): the elements ⟪[children are tokens] child {node[token, ⟨keys⟩]{⟨text⟩}} …⟫ with a child for each item,
 * made directly, run as a local path (LocalPath) at the end of Λ.after. TikZ writes child foreach over the items (tikzlibrarypetri.code.tex 49-63): the same children.
 */
/** @spec TokenChildren */
function tokenChildren(context: DrawingContext, items: TokenItem[]): void {
	var children = items.map(function (item) {
		var text = item.text ?? Code.read(TikzParser.texText, constantSpan(""));
		var token = new AST.Path.Node(
			new AST.NodeSpec(
				List.fromArray<AST.NodeItemType>([optionsItem(Code.keys("token"), item.keys)]),
				new AST.ParsedPart(text)
			)
		);
		return new AST.Child(
			Option.empty,
			Option.empty,
			Option.empty,
			new Option.Some(new AST.ChildBody(new Option.Some(token), List.empty))
		);
	});
	// (a local path of TikZJax, no level of the evaluation: each child body and token node is one)
	afterNative(context, "tokens", (c) =>
		localPath(
			c,
			List.fromArray<AST.PathElemType>([
				new AST.Path.Options(new AST.Options(Code.keys("children are tokens"))),
				new AST.Path.Child(List.fromArray(children))
			])
		)
	);
}

Keys.define("/tikz/tokens", function (c, v) {
	var n = Math.trunc(Read.number(c, v));
	if (n > 0) {
		// (n tokens without keys and texts: TikZ's child foreach \tikz@dummy in {1,...,#1}, whose body does not use the
		// variable, tikzlibrarypetri.code.tex 49-53)
		var items: TokenItem[] = [];
		for (var k = 0; k < n; k++) {
			items.push({keys: AST.keyList(), text: undefined});
		}
		tokenChildren(c, items);
	}
});
// (a token for each item of the list of keys, with that key: node[token,\tikz@child@color], tikzlibrarypetri.code.tex
// 55-58)
Keys.define("/tikz/colored tokens", function (c, v) {
	var items = withReadValue(c, v, (l) => l.items.toArray());
	tokenChildren(
		c,
		items.filter((x) => x.isSome()).map((x) => ({keys: new AST.KeyList(List.fromArray([x])), text: undefined}))
	);
});
// (a token for each value of the list of \foreach, with that value as its text: node[token]{\tikzpetrichildname},
// tikzlibrarypetri.code.tex 60-63)
Keys.define("/tikz/structured tokens", function (c, v) {
	var values = withReadValue(c, v, (l) => foreachValues(c, l.items));
	tokenChildren(
		c,
		values.map((t) => ({keys: AST.keyList(), text: Code.readInPlace(TikzParser.texText, lexTeX(t).span())}))
	);
});

// ======== 34. graphs

/**
 * The state of a graph: the edges that simple keeps until the end of its group, and the nodes of the graph, those that
 * it made and those that it refers to, by their names in the graph (GraphNode). A name written again is that node, made
 * or referred to (TikZ colors both as nodes of the graph: \tikz@lg@if@local@node, tikzlibrarygraphs.code.tex 1055 and
 * 1296-1308).
 */
export interface GraphState {
	// (an edge of simple, with the edge options and nodes in force where it is written)
	edges: GraphEdge[];
	nodes: Map<string, GraphNode>;
}

/**
 * A node of a graph, made or referred to: the full name of its node (resolved where the graph reads it, so that an
 * edge refers to it whatever names it has: the prefix of a pic or of a scope, another node of that name; a subgraph
 * node, which a layout makes later, by the full name that it will have: SubgraphNode), the color classes that it has,
 * and what it gives to its edges. What the graph keeps for each of its nodes after the statement of the node is here
 * (TikZ keeps it in global macros by the name of the node, tikzlibrarygraphs.code.tex 1433-1440, 1505-1526).
 */
export interface GraphNode {
	readonly node: NameText;
	colors: Set<string>;
	ends: GraphEnds;
}

/** The color classes of every graph (color class, tikzlibrarygraphs.code.tex 1424-1431). */
const GRAPH_CLASSES = ["source", "source'", "source''", "target", "target'", "all"] as const;

/** The color classes of a node where the graph reads it: an entry and an exit of its group. */
function firstColors(): Set<string> {
	return new Set(["all", "source", "target"]);
}

/**
 * NewGraphNode(n): the node n as a node of a graph: an entry (source) and an exit (target) of its group, with nothing
 * given to its edges (\tikz@lg@init@color, tikzlibrarygraphs.code.tex 1058, 1142, 1306).
 */
/** @spec NewGraphNode */
export function newGraphNode(node: NameText): GraphNode {
	return {node: node, colors: firstColors(), ends: NO_ENDS};
}

/** The node of a graph of the name n, which the graph read. */
function graphNode(st: GraphState, n: NameText): GraphNode {
	const g = st.nodes.get(n);
	if (g === undefined) {
		throw illegalState("a node of an operator of a graph is a node that the graph read");
	}
	return g;
}

/** An edge of a graph: its nodes, its kind, its options and its nodes (Edge). */
interface GraphEdge {
	u: NameText;
	v: NameText;
	kind: AST.GraphEdgeKind;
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
						// (the operators of the graph are those of its options: @operators=, tikzlibrarygraphs.code.tex 207)
						context.env.gOperators = [];
						Keys.styledOptions(context, [Keys.styleTry("every graph")], g.opts, "/tikz/graphs/");
					},
					function () {
						var st: GraphState = {edges: [], nodes: new Map()};
						const outer = context.env.gOperators;
						putPlacement(context, {depth: 0, width: 0, level: 0});
						// (the operators of the options of the graph run after its group, over all its nodes, 217-226)
						var ns = groupEval(context, g.body, st).nodes;
						runOperators(context, outer, ns, st);
					}
				);
			});
		});
	});
	// (the box is chosen before the options of the graph: \setbox\tikz@whichbox, tikzlibrarygraphs.code.tex 202)
	keepObject(context, group, context.env.behindPath);
}

/**
 * RunOperators(ops, ns, st): the operators ops that the options of a graph, of a group, of a node or of an edge added
 * (Λ.gOperators after them), in their order, over the nodes ns of that graph, group or node, or of the chain of the edge
 * so far (\pgfkeysvalueof{/tikz/graphs/@operators}, tikzlibrarygraphs.code.tex 226, 757-765, 791, 1092 and 1213).
 */
/** @spec RunOperators */
function runOperators(context: DrawingContext, ops: GraphOperator[], ns: NameText[], st: GraphState): void {
	ops.forEach(function (op) {
		op(context, ns, st);
	});
}

/**
 * SimpleEdges(ns, st): the operator of simple: the edges that simple kept between two nodes of ns, drawn in the order of
 * ns and taken out of the kept ones (\tikz@lib@graph@simple@done, tikzlibrarygraphs.code.tex 137-158).
 */
/** @spec SimpleEdges */
function simpleEdges(context: DrawingContext, ns: NameText[], st: GraphState): void {
	/** @branch SimpleEdges[run] */
	ns.forEach(function (u) {
		ns.forEach(function (v) {
			var e = st.edges.find(function (x) {
				return x.u === u && x.v === v;
			});
			if (e !== undefined) {
				/** @branch SimpleEdges[if st.edges に (u, v) の辺 e がある] */
				st.edges = st.edges.filter(function (x) {
					return x !== e;
				});
				drawEdge(context, e, st);
			}
		});
	});
}

/**
 * What a group or a chain of a graph gives: its width and depth, and its nodes, made or referred to, each once, in the
 * order in which it first read them (\tikz@lib@graph@node@list, packed: tikzlibrarygraphs.code.tex 500-505, 777-781,
 * 1533-1549), over which the operators of a group run. The nodes where a chain enters and leaves it are those of the
 * color classes source and target.
 */
interface GraphResult {
	readonly width: number;
	readonly depth: number;
	readonly nodes: NameText[];
}

/** The numbers of the placement (the keys /tikz/graphs/placement/…, tikzlibrarygraphs.code.tex 2073-2077, 246-247). */
type PlacementNumber = "width" | "depth" | "level" | "local width" | "local depth" | "element count" | "chain count";

/** PlacementNumber(n): the value of the number n of the placement. */
/** @spec PlacementNumber */
function placementNumber(context: DrawingContext, n: PlacementNumber): number {
	/** @branch PlacementNumber[run] */
	return Read.number(context, Keys.readStoredKey(context, `/tikz/graphs/placement/${n}`));
}

/** The numbers of the placement become those given. */
function putPlacement(context: DrawingContext, numbers: Partial<Record<PlacementNumber, number>>): void {
	for (const n of TikzUtil.keysOf(numbers)) {
		const x = numbers[n];
		if (x !== undefined) Keys.storeTableValue(context, `/tikz/graphs/placement/${n}`, Made.number(x));
	}
}

/**
 * AddElement(w, d): an element of a chain of the width w and the depth d, a node that the graph made or a group, in the
 * numbers of the placement (\tikz@lib@graph@placement@update and \tikz@lib@graph@hint@aftergroup,
 * tikzlibrarygraphs.code.tex 259-298).
 */
/** @spec AddElement */
function addElement(context: DrawingContext, size: {readonly width: number; readonly depth: number}): void {
	/** @branch AddElement[run] */
	putPlacement(context, {
		width: placementNumber(context, "width") + size.width,
		"local width": placementNumber(context, "local width") + size.width,
		"local depth": Math.max(placementNumber(context, "local depth"), size.depth),
		"element count": placementNumber(context, "element count") + 1
	});
}

/** The names of ns, then those of ms that ns does not have (the packed list of the nodes of a group, 1533-1549). */
function joinNodes(ns: NameText[], ms: NameText[]): NameText[] {
	return ns.concat(
		ms.filter(function (m, i) {
			return ns.indexOf(m) < 0 && ms.indexOf(m) === i;
		})
	);
}

/**
 * GroupEval(x, st): the chains of the group x, each from the width of the group and below the depth of the chains
 * before it (ChainOfGroup); its width is the greatest of those of its chains, its depth their sum, its nodes those of
 * its chains. The options before, those of the node that names a declared graph (DeclaredGraph), are options of the
 * group before its own. The operators of these options run over its nodes at its end (RunOperators). A group whose
 * options place it (PlaceGroup) has no size in the group around it (\aftergroup\tikz@lib@graph@reset@locals,
 * tikzlibrarygraphs.code.tex 2065, 2082-2085). Each iteration of a \foreach is the chain of one element, its body.
 */
/** @spec GroupEval */
function groupEval(
	context: DrawingContext,
	x: AST.Graph.Group,
	st: GraphState,
	before: Option<AST.Options> = Option.empty
): GraphResult {
	/** @branch GroupEval[run] */
	return context.group(function (): GraphResult {
		// (\tikz@lib@graph@start@hint@group, tikzlibrarygraphs.code.tex 246-251)
		putPlacement(context, {"local depth": 0, "local width": 0, "chain count": 0, "element count": 0});
		// (the operators of the group are those of its options: @operators=, tikzlibrarygraphs.code.tex 344)
		context.env.gOperators = [];
		context.env.gPlaced = false;
		Keys.styledOptions(
			context,
			[],
			List.fromArray([before, x.opts].flatMap((o) => (o.isSome() ? [o.get] : []))),
			"/tikz/graphs/"
		);
		const r: GroupChains = {from: placementNumber(context, "depth"), width: 0, depth: 0, count: 0, nodes: []};
		x.chains.foreach(function (ch) {
			if (!ch.isSome()) {
				return;
			}
			const c = ch.get;
			switch (c.kind) {
				case "graph chain":
					/** @branch GroupEval[case c: AST.Graph.Chain(first, rest)] */
					chainOfGroup(context, r, () => chainEval(context, c, st));
					break;
				case "graph foreach":
					/** @branch GroupEval[case c: AST.Graph.Foreach(head, list, body)] */
					loop(
						context,
						c.head,
						c.list,
						(run) => context.group(run),
						(_k, run) => context.group(run),
						() => chainOfGroup(context, r, () => chainEval(context, new AST.Graph.Chain(c.body, List.empty), st))
					);
					break;
				default:
					throw unknownKind(c);
			}
		});
		runOperators(context, context.env.gOperators, r.nodes, st);
		if (context.env.gPlaced) {
			/** @branch GroupEval[if Λ.gPlaced] */
			return {width: 0, depth: 0, nodes: r.nodes};
		}
		return {width: r.width, depth: r.depth, nodes: r.nodes};
	});
}

/** The chains of a group read so far: the depth where the group starts, the greatest width, the depth and the number of the chains, and their nodes. */
interface GroupChains {
	readonly from: number;
	width: number;
	depth: number;
	count: number;
	nodes: NameText[];
}

/**
 * ChainOfGroup(r, chain): a chain of a group, below the chains r before it: the numbers of the placement before it,
 * from r, and what it adds to r (\tikz@lib@graph@placement@after@chain@update, tikzlibrarygraphs.code.tex 300-316).
 */
/** @spec ChainOfGroup */
function chainOfGroup(context: DrawingContext, r: GroupChains, chain: () => GraphResult): void {
	/** @branch ChainOfGroup[run] */
	putPlacement(context, {
		depth: r.from + r.depth,
		"local depth": r.depth,
		"local width": r.width,
		"chain count": r.count
	});
	const c = chain();
	r.width = Math.max(r.width, c.width);
	r.depth += c.depth;
	r.count += 1;
	r.nodes = joinNodes(r.nodes, c.nodes);
}

/**
 * ChainEval(ch, st): the elements of the chain ch from left to right, each joined to the nodes of the chain before it
 * (Connect), whose entries and exits are put aside while it is read (source'' and target', tikzlibrarygraphs.code.tex
 * 736-737). Its width is the sum of those of its elements, and its depth the greatest of them. A chain is a group, so
 * that the path of the names that trie lengthens along it is given back at its end (\begingroup of
 * \tikz@lib@graph@main@parser and \endgroup of \tikz@lib@graph@done, 499-501 and 778).
 */
/** @spec ChainEval */
function chainEval(context: DrawingContext, ch: AST.Graph.Chain, st: GraphState): GraphResult {
	/** @branch ChainEval[run] */
	return context.group(function (): GraphResult {
		putPlacement(context, {"local depth": 0, "local width": 0});
		var ns = elemEval(context, ch.first, st);
		ch.rest.foreach(function (oe) {
			runOperators(context, [changeColor("source", "source''"), changeColor("target", "target'")], ns, st);
			ns = joinNodes(ns, elemEval(context, oe.e, st));
			connect(context, oe.op, ns, st);
		});
		return {
			width: placementNumber(context, "local width"),
			depth: placementNumber(context, "local depth"),
			nodes: ns
		};
	});
}

/** ElemEval(e, st): the nodes of an element of a chain, a group (GroupEval, SublayoutEval) or a node (NodeEval). */
/** @spec ElemEval */
function elemEval(context: DrawingContext, e: AST.GraphElementType, st: GraphState): NameText[] {
	/** @branch ElemEval[run] */
	if (e.kind === "graph node") {
		/** @branch ElemEval[if e が <graph-node>] */
		return nodeEval(context, e, st);
	}
	const r =
		e.kind === "graph group"
			? /** @branch ElemEval[if e が <graph-group>] */ groupEval(context, e, st)
			: /** @branch ElemEval[else of if e が <graph-group>] */ sublayoutEval(context, e, st);
	addElement(context, r);
	return r.nodes;
}

/** What the options of a node of a graph leave to the graph: the operators that they add, and what the node gives to its edges. */
interface GraphNodeResult {
	operators: GraphOperator[];
	ends: GraphEnds;
}

/**
 * GraphNodeOptions(styling, opts, ends): the options of a node of a graph, the keys styling and then the options
 * opts, keys of /tikz/graphs/ in the context of the options of a node of a graph (Λ.optContext): one item among the
 * options of the statement of the node. They start with no operator (Λ.gOperators) and with what the node gives to its
 * edges so far, ends (Λ.gEnds), and result has both as they leave them (graphs/redirect unknown to tikz,
 * /tikz/graphs/.cd, @operators, tikzlibrarygraphs.code.tex 1053-1054, 1074-1092, 1207-1221).
 */
/** @spec GraphNodeOptions */
export function graphNodeOptions(
	styling: AST.KeyList[],
	opts: Option<AST.Options>,
	ends: GraphEnds = NO_ENDS
): {item: AST.KeyList; result: GraphNodeResult} {
	/** @branch GraphNodeOptions[run] */
	const result: GraphNodeResult = {operators: [], ends: ends};
	const item = nativeKeys("the options of a node of a graph", function (c) {
		c.env.gOperators = [];
		c.env.gEnds = ends;
		optionsOf(c, "graph node", function () {
			Keys.underPath(c, "/tikz/graphs/", function () {
				styling.forEach((k) => Keys.applyKeyList(c, k));
				opts.foreach((o) => Keys.applyKeyList(c, o.keys));
			});
		});
		result.operators = c.env.gOperators;
		result.ends = c.env.gEnds as GraphEnds;
	});
	return {item, result};
}

/**
 * DeclaredGraph(name, opts, st): the graph that declare gave the name, read where a node of the name is written, as a
 * group there with the options opts of the node before its own (\tikz@lib@graph@handle@graph, tikzlibrarygraphs.code.tex
 * 1040, 1368-1381), or ⊥ for a name that has none. Its body is a level of the evaluation, so that a graph used in
 * itself stops by the depth (Nested: TikZ stops too, section 39, policy-macro-recursion).
 */
/** @spec DeclaredGraph */
function declaredGraph(
	context: DrawingContext,
	name: NameText,
	opts: Option<AST.Options>,
	st: GraphState
): GraphResult | undefined {
	/** @branch DeclaredGraph[run] */
	const body = context.env.gDeclared.get(name);
	if (body === undefined) {
		/** @branch DeclaredGraph[if name ∉ Λ.gDeclared] */
		return undefined;
	}
	// (its body is a level of the evaluation: a graph that uses itself stops by the depth, Nested)
	return context.evaluation.nested(() => groupEval(context, body, st, opts));
}

/**
 * NodeEval(n, st): a node of a graph, which gives its name: a reference (n) to a node, or to the nodes of the set n,
 * which are not made; a declared graph, which gives the names of its nodes (DeclaredGraph); a node of the
 * graph already made (or any, with use existing nodes), which is not made again, and in a layout joins the collections
 * where it is written again (JoinLayout); or a new node \node[…] {…}; at the place of the numbers of the placement
 * (PlacePosition), which adds its size to them (AddElement).
 */
/** @spec NodeEval */
function nodeEval(context: DrawingContext, n: AST.Graph.Node, st: GraphState): NameText[] {
	/** @branch NodeEval[run] */
	// (a node that the graph does not make is found when the graph reads it, and one that it made is the node it made:
	// section 38, issue-graph-references)
	var existing = function (x: NameText, find = findNode): GraphNode {
		var g = st.nodes.get(x);
		if (g === undefined) {
			/** @branch NodeEval[if x ∉ st.nodes] */
			g = newGraphNode(find(context, x).name);
			st.nodes.set(x, g);
		}
		var C = context.env.layout;
		if (C !== undefined) {
			/** @branch NodeEval[if C ≠ ⊥] */
			// (in a layout, its vertex joins the collections where it is written again: JoinLayout)
			C.joinLayout(context, g.node);
		}
		return g;
	};
	if (n.ref.isSome()) {
		/** @branch NodeEval[if n.ref ≠ ⊥] */
		const x = Read.name(context, n.ref.get);
		// (a set gives each of its nodes, by the names they have in the picture: tikzlibrarygraphs.code.tex 1026-1038,
		// 1296-1304)
		const set = nodeSets(context).find(x);
		const nodes =
			set !== undefined
				? /** @branch NodeEval[if x ∈ Γ.sets] */ set.map((u) => existing(u, findNodeAsWritten))
				: /** @branch NodeEval[else of if x ∈ Γ.sets] */ [existing(x)];
		// (the colors start again wherever it is referred to: \tikz@lg@init@color, tikzlibrarygraphs.code.tex 1306-1308)
		nodes.forEach(function (g) {
			g.colors = firstColors();
		});
		return set === undefined ? [x] : set.slice();
	}
	const written = graphName(context, n);
	const declared = declaredGraph(context, written.name, n.opts, st);
	if (declared !== undefined) {
		/** @branch NodeEval[if g ≠ ⊥] */
		addElement(context, declared);
		return declared.nodes;
	}
	var nn = graphNodeName(context, written, st);
	var name = nn.full;
	var env = context.env;
	// (trie: the path of the names after the node is the path to it, in the group of the chain:
	// \tikzgraphsset{name=…}, tikzlibrarygraphs.code.tex 1102)
	if (env.gTrie) {
		/** @branch NodeEval[if Λ.gTrie] */
		env.gPath = NameText.join(env.gPath, nn.name, graphSeparator(context, env.gNameSep));
	}
	// (each node starts with no code of as, which the styles of its level may give: \let\tikzgraphnodeas
	// \tikzgraphnodeas@default, tikzlibrarygraphs.code.tex 960)
	env.gAs = undefined;
	// (the level of the node in its chain and its styles, which hold to the end of the chain, 1041-1049)
	const level = placementNumber(context, "level") + 1;
	putPlacement(context, {level});
	Keys.styledOptions(
		context,
		[Keys.styleTry("level", "\\pgfkeysvalueof{/tikz/graphs/placement/level}"), Keys.styleTry("level " + level)],
		List.empty,
		"/tikz/graphs/"
	);
	const again = st.nodes.get(name);
	if (again !== undefined) {
		/** @branch NodeEval[if name ∈ st.nodes] */
		// (a node of the graph written again: its options are late options of its node, \node also[graphs/redirect
		// unknown to tikz, /tikz/graphs/.cd, opts](name);, and it is an entry and an exit again before its operators run
		// over it: \tikz@lg@local@node@handle, tikzlibrarygraphs.code.tex 1207-1214)
		const {item, result} = graphNodeOptions([], n.opts, again.ends);
		if (n.opts.isSome()) {
			/** @branch NodeEval[if n.opts ≠ ⊥] */
			pathStatement(context, function () {
				lateOptions(context, nameAST(name), List.empty.prepend(optionsItem(item)));
			});
		}
		existing(name).ends = result.ends;
		runOperators(context, [colorize("source"), colorize("target"), ...result.operators], [name], st);
		return [name];
	}
	if (env.gUseExisting) {
		/** @branch NodeEval[if Λ.gUseExisting] */
		existing(name);
		return [name];
	}
	// (one list: [name=…, graphs/redirect unknown to tikz, /tikz/graphs/.cd, @nodes styling, opts], the styling being
	// the nodes options and the place of the node, tikzlibrarygraphs.code.tex 1062, 1078-1087)
	const {item, result} = graphNodeOptions(
		[...env.gNodes.map((k) => Keys.kept("graph nodes", k)), ...placeShift(context)],
		n.opts
	);
	var items: AST.NodeItemType[] = [nameItem(name), optionsItem(item)];
	// (a node of a graph is a statement \node[…] {…}; of its own, tikzlibrarygraphs.code.tex 1078, where the names of
	// the node are those of \tikzgraphnodetext and the others, 1063-1066)
	var made = undefined as NodeRef | undefined;
	pathStatement(context, function () {
		context.env.gNode = nn;
		made = node(context, items, madeContent(graphNodeContent(context, nn)), undefined);
	});
	var r = made as NodeRef;
	const g = newGraphNode(r.name);
	g.ends = result.ends;
	st.nodes.set(name, g);
	runOperators(context, result.operators, [name], st);
	addElement(context, {
		width: nodeSize(context, env.gLogicalWidth, r.node),
		depth: nodeSize(context, env.gLogicalDepth, r.node)
	});
	return [name];
}

/**
 * NodeSize(m, N): what the node N adds to the numbers of the placement by the measure m: 1, or the size of N along the
 * axis of m and its sep (placement/logical node width and placement/logical node depth, tikzlibrarygraphs.code.tex
 * 2078-2079, \tikz@lib@graph@width@sep and \tikz@lib@graph@depth@sep, 2270-2279).
 */
/** @spec NodeSize */
function nodeSize(context: DrawingContext, m: NodeMeasure, N: NodeRecord): number {
	/** @branch NodeSize[run] */
	if (m.kind === "one") {
		/** @branch NodeSize[if m = ⟨1⟩] */
		return 1;
	}
	const at = (a: CompassName): Point => nodeAnchor(context, N, Anchor.named(a));
	const size =
		m.axis === "h"
			? /** @branch NodeSize[if m が横] */ at("east").x - at("west").x
			: /** @branch NodeSize[else of if m が横] */ at("north").y - at("south").y;
	return size + Read.length(context, m.sep);
}

/**
 * The name of a unit of a text in quotes (QuotedUnitName): TikZ writes the tokens of the text out again (\scantokens)
 * with the special characters active, each of them standing for its name between @
 * (\tikz@lib@graph@quote@parser@done, tikzlibrarygraphs.code.tex 548-556).
 */
function quotedUnitName(u: AST.Graph.QuotedUnit): NameText {
	switch (u.kind) {
		case "text":
			return NameText.input(u.text);
		case "space":
			return NameText.constant(" ");
		case "char":
			return quotedCharacterName(u.char);
		case "word":
			return NameText.join(quotedCharacterName("\\"), quotedUnitName(u.name), NameText.constant(" "));
		case "symbol":
			return NameText.join(quotedCharacterName("\\"), quotedUnitName(u.symbol));
		default:
			throw unknownKind(u);
	}
}

/** A special character in the name of a quoted node: its name between @ (CharName). */
function quotedCharacterName(c: QuotedCharacter): NameText {
	const at = NameText.constant("@");
	return NameText.join(at, NameText.constant(QUOTED_CHARACTER_NAMES[c]), at);
}

/** Q(q): the name of a quoted node: the names of the units of its parts, with that of a " between the parts. */
function quotedName(q: List<AST.Graph.QuotedPart>): NameText {
	return TikzUtil.spaced(
		NameText.join(
			...q
				.toArray()
				.flatMap((part, i) => [
					...(i === 0 ? [] : [quotedCharacterName('"')]),
					...part.units.toArray().map(quotedUnitName)
				])
		)
	);
}

/**
 * The name of a node of a graph and its text, which GraphName gives: the text is TeX code as written (<tex-text>), as
 * every text of a node is (WrittenText reads it).
 */
export type GraphName = {name: NameText; text: AST.Tokens};

/** GraphName(n). */
export function graphName(context: DrawingContext, n: AST.Graph.Node): GraphName {
	var name: NameText | undefined;
	let t: AST.SourceSpan | undefined;
	if (n.q.isSome()) {
		const parts = n.q.get.map((part) => part.span);
		// (several parts, of a "" in the quotes: their text joined by ", made from the written quoted text)
		const first = parts.at(0);
		t =
			parts.length() === 1
				? first
				: first.input
						.span(first.start, parts.at(parts.length() - 1).end)
						.withText(parts.map((part) => part.text).mkString('"'));
		name = quotedName(n.q.get);
	} else if (n.name.isSome()) {
		// (a name with a macro is expanded and read by the rule of the names: a written value)
		name = Read.name(context, n.name.get);
	}
	if (n.textRange.isSome()) {
		t = n.textRange.get;
	}
	t ??= lexTeX(name ?? "").span();
	if (name === undefined || name === "") {
		name = anonymousName(context);
	}
	return {name: name, text: Code.read(TikzParser.texText, t)};
}

/**
 * GraphNodeName(gn, st): the names of the node of the name and the text gn that the graph reads (\tikz@lib@graph@
 * handle@node@cont, tikzlibrarygraphs.code.tex 953-968): the name with the next number of number nodes after its
 * separator (871-880), its full name after the path of the names (898-901, 1039), and, with fresh nodes, as many ' after
 * the name as make a full name that is no node of the graph yet (942-946).
 */
/**
 * GraphSeparator(s): the separator s of name separator or number nodes sep, where it is put: the name that its value is,
 * or a space where none is set (\space, tikzlibrarygraphs.code.tex 1291, 1391).
 */
/** @spec GraphSeparator */
function graphSeparator(context: DrawingContext, s: KeyArg<AST.Name | AST.Text> | undefined): NameText {
	if (s === undefined) {
		return NameText.constant(" ");
	}
	return Read.name(context, s);
}

/** @spec GraphNodeName */
export function graphNodeName(context: DrawingContext, gn: GraphName, st: GraphState): GraphNodeNames {
	var env = context.env;
	var name = gn.name;
	var numbering = env.gNumbering;
	if (numbering !== undefined) {
		name = NameText.join(name, graphSeparator(context, env.gNumberSep), NameText.number(numbering.next));
		numbering.next += 1;
	}
	var path = env.gPath;
	var full = NameText.join(path, name);
	while (env.gFresh && st.nodes.has(full)) {
		name = NameText.join(name, NameText.constant("'"));
		full = NameText.join(path, name);
	}
	return {text: gn.text, name: name, path: path, full: full};
}

/**
 * The own text of a node of a graph (GraphNodeText): a code as written, and the codes put before it and after it, as
 * execute at begin node and execute at end node put theirs.
 */
export interface GraphNodeCode {
	code: KeyArg<AST.Tokens>;
	around: KeyArg<AST.Tokens>[];
}

/**
 * GraphNodeText(t): the own text of a node of a graph whose written text is t, after the options of the node: one code,
 * \tikzgraphnodeas (tikzlibrarygraphs.code.tex 960, 970-972, 1089): the value of as (1403), else the code of typeset,
 * where \tikzgraphnodetext is t (1310-1315), else t.
 */
/** @spec GraphNodeText */
function graphNodeText(context: DrawingContext, t: AST.Tokens): GraphNodeCode {
	var env = context.env;
	if (env.gAs !== undefined) {
		return {code: env.gAs, around: []};
	}
	const typeset = env.gTypeset;
	if (typeset === "math") {
		// (math nodes, typeset=$\tikzgraphnodetext$, tikzlibrarygraphs.code.tex 1312: t in a math that codes before and
		// after it open and close, as execute at begin node=$ and execute at end node=$ do, not a code with $: the $ of
		// TikZ is code that TikZJax makes, which no data-latex holds; that of a text after such codes is its own: section
		// 39, policy-data-latex)
		return {code: t, around: [Code.tokens("$")]};
	}
	if (typeset !== undefined) {
		return {code: typeset, around: []};
	}
	return {code: t, around: []};
}

/**
 * GraphNodeContent(nn): the content of the node of a graph whose names are nn: its own text (GraphNodeText), read after
 * the options of the node, typeset as written (WrittenText) after the codes before it and before those after it.
 */
/** @spec GraphNodeContent */
function graphNodeContent(context: DrawingContext, nn: GraphNodeNames): NodeSource {
	/** @branch GraphNodeContent[run] */
	return {
		text: function () {
			const g = graphNodeText(context, nn.text);
			return context.group(function () {
				const e = context.env;
				e.beginNode = [...e.beginNode, ...g.around];
				e.endNode = [...g.around, ...e.endNode];
				return writtenText(context, g.code);
			});
		}
	};
}

/**
 * Connect(op, ns, st): the edges op between the nodes ns of a chain so far, the element after op with them
 * (\tikz@lib@graph@joiner, tikzlibrarygraphs.code.tex 747-765): the entries of that element are source', the exits of
 * the elements before it target', and the entries of the chain source again. The operators that the options of op add,
 * or the default edge operator where they add none, run over ns with the kind of op. The options are keys of
 * /tikz/graphs/, and an unknown key is added to the options of the edges (GraphUnknown).
 */
/** @spec Connect */
function connect(context: DrawingContext, op: AST.Graph.EdgeOp, ns: NameText[], st: GraphState): void {
	/** @branch Connect[run] */
	runOperators(context, [changeColor("source", "source'"), changeColor("source''", "source")], ns, st);
	context.group(function () {
		Keys.storeTableValue(context, "/tikz/graphs/default edge kind", keyText(constantSpan(op.kind)));
		context.env.gOperators = [];
		optionsOf(context, "graph edge", function () {
			Keys.styledOptions(context, [], op.opts, "/tikz/graphs/");
			if (context.env.gOperators.length === 0) {
				/** @branch Connect[if Λ.gOperators = []] */
				const operator = Keys.readStoredKey(context, "/tikz/graphs/default edge operator");
				Keys.keys(context, Keys.kept("default edge operator", operator), "/tikz/graphs/");
			}
		});
		runOperators(context, context.env.gOperators, ns, st);
	});
	runOperators(context, [changeColor("source'", undefined), changeColor("target'", undefined)], ns, st);
}

// ---- the color classes of the nodes of a graph

/**
 * ColorClass(c): c, which is a color class: one of every graph, or one that color class declares here (it has the key
 * recolor c by: ColorClassKeys). An operator over another name is an error (UnknownName).
 */
/** @spec ColorClass */
function colorClass(context: DrawingContext, c: string): string {
	/** @branch ColorClass[run] */
	return new NameTable("color class", {
		get: (n: string) =>
			GRAPH_CLASSES.some((x) => x === n) || context.env.K.get("/tikz/graphs/recolor " + n + " by")?.code !== undefined
				? n
				: undefined
	}).get(c);
}

/** Colorize(c): the operator of the key c: each node has the color class c (tikzlibrarygraphs.code.tex 1406-1410). */
/** @spec Colorize */
function colorize(c: string): GraphOperator {
	return function (_context, ns, st) {
		ns.forEach((n) => graphNode(st, n).colors.add(c));
	};
}

/**
 * ChangeColor(c, d): the operator of recolor c by=d: the nodes of the color class c have d in its place, or nothing
 * for d = ⊥ (not c; \tikz@lg@change@color, tikzlibrarygraphs.code.tex 1411-1422).
 */
/** @spec ChangeColor */
function changeColor(c: string, d: string | undefined): GraphOperator {
	return function (context, ns, st) {
		/** @branch ChangeColor[run] */
		const to = d === undefined ? undefined : colorClass(context, d);
		ns.forEach(function (n) {
			const {colors} = graphNode(st, n);
			if (colors.delete(c) && to !== undefined) {
				/** @branch ChangeColor[if c ∈ colors and d ≠ ⊥] */
				colors.add(to);
			}
		});
	};
}

/**
 * ClassNodes(ns, c, st): the nodes of ns that have the color class c, in their order (\tikzgraphforeachcolorednode and
 * \tikzgraphpreparecolor, tikzlibrarygraphs.code.tex 1566-1620).
 */
/** @spec ClassNodes */
function classNodes(context: DrawingContext, ns: NameText[], c: string, st: GraphState): NameText[] {
	/** @branch ClassNodes[run] */
	const x = colorClass(context, c);
	return ns.filter((n) => graphNode(st, n).colors.has(x));
}

/** The operator op after the operators of the options being read (Λ.gOperators). */
function addOperator(context: DrawingContext, op: GraphOperator): void {
	context.env.gOperators = context.env.gOperators.concat([op]);
}

/**
 * ColorClassKeys(c): the keys of /tikz/graphs/ of the color class c, each the operator that it adds: c, not c (also
 * !c) and recolor c by, whose value is the class in its place (color class, tikzlibrarygraphs.code.tex 1404-1424).
 */
/** @spec ColorClassKeys */
function colorClassKeys<C extends string>(c: C) {
	/** @branch ColorClassKeys[run] */
	const uncolor = (context: DrawingContext): void => addOperator(context, changeColor(c, undefined));
	const recolor = `/tikz/graphs/recolor ${c} by` as const;
	return [
		{key: `/tikz/graphs/${c}`, use: (context: DrawingContext): void => addOperator(context, colorize(c))},
		{key: `/tikz/graphs/not ${c}`, use: uncolor},
		{key: `/tikz/graphs/!${c}`, use: uncolor},
		{
			key: recolor,
			use: function (context: DrawingContext): void {
				const d = readKeyValue(recolor, textRule(TikzParser.tableName), Keys.currentText(context));
				addOperator(context, changeColor(c, Read.name(context, d)));
			}
		}
	] as const;
}
GRAPH_CLASSES.forEach(function (c) {
	colorClassKeys(c).forEach(function (k) {
		Keys.define(k.key, (context) => k.use(context));
	});
});
Keys.define("/tikz/graphs/color class", function (context, v) {
	colorClassKeys(Read.name(context, v)).forEach((k) => Keys.setNativeCode(context, k.key, k.use));
});

// ---- the connectors: the operators that make edges

/** The edges of a connector over the nodes ns of a color class, in their order. */
type ClassEdges = (ns: NameText[]) => [NameText, NameText][];

/** The edges of a connector from the nodes A of a color class to the nodes B of another, in their order. */
type PairEdges = (A: NameText[], B: NameText[]) => [NameText, NameText][];

/** The edges es, each made where the operator runs (Edge). */
function makeEdges(context: DrawingContext, es: [NameText, NameText][], st: GraphState): void {
	es.forEach(([u, v]) => edge(context, u, v, st));
}

/**
 * The pairs of the nodes ns, each once: the later node from the last to the second, with those before it from the
 * nearest to the first (\tikz@lg@clique@loop and \tikz@lg@indep@loop, tikzlibrarygraphs.code.tex 1704-1720,
 * 1738-1754).
 */
function nodePairs(ns: NameText[]): {earlier: NameText; later: NameText}[] {
	return ns.flatMap((later, i) => ns.slice(0, i).map((earlier) => ({earlier, later}))).reverse();
}

/** The connectors over one color class (tikzlibrarygraphs.code.tex 1696-1720, 1761-1807): clique, path and cycle. */
const CLASS_CONNECTORS = {
	clique: (ns) => nodePairs(ns).map(({earlier, later}) => [earlier, later]),
	path: (ns) => ns.slice(1).map((v, i) => [ns[i], v]),
	// (also from the last node to the first, which is an edge from a node to itself for one node, as in TikZ)
	cycle: (ns) => ns.map((u, i) => [u, ns[(i + 1) % ns.length]])
} satisfies Record<string, ClassEdges>;

/** The connectors from one color class to another (tikzlibrarygraphs.code.tex 1629-1655, 1816-1873). */
const PAIR_CONNECTORS = {
	// (the nodes one to one, and the rest of the longer class to or from the last node of the other)
	"matching and star": (A, B) =>
		A.length === 0 || B.length === 0
			? []
			: [
					...B.map((v, j): [NameText, NameText] => [A[Math.min(j, A.length - 1)], v]),
					...A.slice(B.length).map((u): [NameText, NameText] => [u, B[B.length - 1]])
				],
	matching: (A, B) => B.slice(0, A.length).map((v, j) => [A[j], v]),
	"complete bipartite": (A, B) => A.flatMap((u) => B.filter((v) => v !== u).map((v): [NameText, NameText] => [u, v]))
} satisfies Record<string, PairEdges>;

/** The operator of a connector over the color class c. */
function classConnector(c: string, edges: ClassEdges): GraphOperator {
	return (context, ns, st) => makeEdges(context, edges(classNodes(context, ns, c, st)), st);
}

/** The operator of a connector from the color class of the name from to that of the name to. */
function pairConnector(from: string, to: string, edges: PairEdges): GraphOperator {
	return (context, ns, st) =>
		makeEdges(context, edges(classNodes(context, ns, from, st), classNodes(context, ns, to, st)), st);
}

/**
 * IndependentSet(c): the operator of induced independent set: an edge of the kind -!- between any two nodes of the
 * color class c, which takes the place of the edge of them that simple keeps (tikzlibrarygraphs.code.tex 1727-1754).
 */
/** @spec IndependentSet */
function independentSet(c: string): GraphOperator {
	return function (context, ns, st) {
		/** @branch IndependentSet[run] */
		context.group(function () {
			Keys.storeTableValue(context, "/tikz/graphs/default edge kind", keyText(constantSpan("-!-")));
			const es = nodePairs(classNodes(context, ns, c, st)).map(({earlier, later}): [NameText, NameText] => [
				later,
				earlier
			]);
			makeEdges(context, es, st);
		});
	};
}

TikzUtil.keysOf(CLASS_CONNECTORS).forEach(function (n) {
	Keys.define(`/tikz/graphs/${n}`, function (context, v) {
		addOperator(context, classConnector(Read.name(context, v), CLASS_CONNECTORS[n]));
	});
});
Keys.define("/tikz/graphs/induced independent set", function (context, v) {
	addOperator(context, independentSet(Read.name(context, v)));
});
(["path", "cycle"] as const).forEach(function (n) {
	Keys.define(`/tikz/graphs/induced ${n}`, function (context, v) {
		const c = Read.name(context, v);
		addOperator(context, independentSet(c));
		addOperator(context, classConnector(c, CLASS_CONNECTORS[n]));
	});
});

/** The names of the two color classes of a value of a connector, from and to. */
function classPair(context: DrawingContext, v: KeyArg<AST.Graph.ClassPair>): {from: string; to: string} {
	return withReadValue(context, v, (p) => ({from: Read.name(context, p.from), to: Read.name(context, p.to)}));
}
TikzUtil.keysOf(PAIR_CONNECTORS).forEach(function (n) {
	Keys.define(`/tikz/graphs/${n}`, function (context, v) {
		const {from, to} = classPair(context, v);
		addOperator(context, pairConnector(from, to, PAIR_CONNECTORS[n]));
	});
});
Keys.define("/tikz/graphs/induced complete bipartite", function (context, v) {
	const {from, to} = classPair(context, v);
	addOperator(context, independentSet(from));
	addOperator(context, independentSet(to));
	addOperator(context, pairConnector(from, to, PAIR_CONNECTORS["complete bipartite"]));
});
// (an operator that makes nothing, so that the default edge operator does not run: tikzlibrarygraphs.code.tex 1948)
Keys.define("/tikz/graphs/no edges", function (context) {
	addOperator(context, function () {});
});

/**
 * The edges across the blocks of a butterfly of the level L: each node of B is joined to the node of A that is L nodes
 * after it in the first half of a block of 2L nodes and L nodes before it in the second, or to the last one
 * (tikzlibrarygraphs.code.tex 1883-1940).
 */
function edgesAcrossBlocks(L: number, A: readonly NameText[], B: readonly NameText[]): [NameText, NameText][] {
	if (A.length === 0) return [];
	return B.map((v, i) => [A[Math.min(i % (2 * L) < L ? i + L : i - L, A.length - 1)], v]);
}

/** The level and the names of the two color classes that the keys of /tikz/graphs/butterfly/ hold now. */
function butterflyOptions(context: DrawingContext): {level: number; from: string; to: string} {
	return {
		level: Math.trunc(Read.number(context, Keys.readStoredKey(context, "/tikz/graphs/butterfly/level"))),
		from: Read.name(context, Keys.readStoredKey(context, "/tikz/graphs/butterfly/from")),
		to: Read.name(context, Keys.readStoredKey(context, "/tikz/graphs/butterfly/to"))
	};
}

/**
 * Butterfly(o): the operator of butterfly with the options o, the keys of /tikz/graphs/butterfly/ (the level L, the
 * color classes from and to): the edges across the blocks and those of matching and star; the level 0 is matching and
 * star alone.
 */
/** @spec Butterfly */
function butterfly(o: KeyArg<AST.KeyList>): GraphOperator {
	const edges =
		(L: number): PairEdges =>
		(A, B) => {
			const made: [NameText, NameText][] = [];
			if (L !== 0) {
				/** @branch Butterfly[if L ≠ 0] */
				made.push(...edgesAcrossBlocks(L, A, B));
			}
			made.push(...PAIR_CONNECTORS["matching and star"](A, B));
			return made;
		};
	return function (context, ns, st) {
		/** @branch Butterfly[run] */
		context.group(function () {
			Keys.keys(context, Keys.kept("butterfly", o), "/tikz/graphs/butterfly/");
			const {level, from, to} = butterflyOptions(context);
			pairConnector(from, to, edges(level))(context, ns, st);
		});
	};
}
Keys.define("/tikz/graphs/butterfly", function (context, v) {
	addOperator(context, butterfly(v));
});

/**
 * GridColumns(): the number of the columns of grid and of grid placement: wrap after, or for 0 the square root of the
 * number of the nodes of V without its fraction (\tikzgraphpreparewrapafter, tikzlibrarygraphs.code.tex 1967-1976). The
 * row and the column of a node divide by it.
 */
/** @spec GridColumns */
function gridColumns(context: DrawingContext): number {
	/** @branch GridColumns[run] */
	const w = Read.number(context, Keys.readStoredKey(context, "/tikz/graphs/wrap after"));
	if (w !== 0) {
		/** @branch GridColumns[if w ≠ 0] */
		return w;
	}
	const n = Read.textExpr(context, expandTokens(context, UserText.constant("\\tikzgraphVnum")));
	const columns = Math.floor(Math.sqrt(Read.number(context, n)));
	finite(1 / columns, () => "1/" + columns);
	return columns;
}

/** The operator of grid: each node of the color class joined to the one on its left and to the one above it (1956-1998). */
Keys.define("/tikz/graphs/grid", function (context, v) {
	const c = Read.name(context, v);
	addOperator(context, function (c2, ns, st) {
		const w = gridColumns(c2);
		const edges: ClassEdges = (xs) =>
			xs.flatMap(function (x, i) {
				const left: [NameText, NameText][] = i % w > 0 ? [[x, xs[i - 1]]] : [];
				const above: [NameText, NameText][] = i >= w ? [[xs[i - w], x]] : [];
				return [...left, ...above];
			});
		classConnector(c, edges)(c2, ns, st);
	});
});

/**
 * UserOperator(code): the operator of operator: the code of the user, run as statements in a group where
 * \tikzgraphforeachcolorednode reads the nodes of the operator by their color classes (Γ.graphNodes;
 * tikzlibrarygraphs.code.tex 176, 1566-1583).
 */
/** @spec UserOperator */
function userOperator(code: KeyArg<AST.Text<UserText>>): GraphOperator {
	return function (context, ns, st) {
		/** @branch UserOperator[run] */
		// (the code is a level of the evaluation, Nested, around a group of the state)
		context.evaluation.nested(() =>
			context.group(function () {
				context.withGraphNodes(
					(c) => classNodes(context, ns, c, st),
					function () {
						withReadValue(context, code, (s) => runUserStatements(context, s.span));
					}
				);
			})
		);
	};
}
Keys.define("/tikz/graphs/operator", function (context, v) {
	addOperator(context, userOperator(v));
});

/**
 * GraphUnknown(n): the use of an unknown key n of /tikz/graphs/, by the options that it is in (Λ.optContext): in the
 * options of a node, the key n of /tikz/ (redirect unknown to tikz, tikzlibrarygraphs.code.tex 1216-1221); in the
 * options of an edge, an item added to the options of the edges that passes the value on to the key n (PassOn;
 * \tikz@lib@graph@unknown@edge@option, 766-770); elsewhere (the options of \graph and of a group), undefined.
 */
/** @spec GraphUnknown */
function graphUnknown(context: DrawingContext, n: string): KeyUse<OrdinaryKeyValue> | undefined {
	/** @branch GraphUnknown[run] */
	var env = context.env;
	switch (env.optContext) {
		case "graph node":
			/** @branch GraphUnknown[case Λ.optContext: graph node] */
			return function (V) {
				Keys.underPath(context, "/tikz/", function () {
					Keys.passOn(context, V, [n]);
				});
			};
		case "graph edge":
			/** @branch GraphUnknown[case Λ.optContext: graph edge] */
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
		default:
			/** @branch GraphUnknown[case Λ.optContext: それ以外] */
			return undefined;
	}
}
Keys.defineUnknown("/tikz/graphs", graphUnknown);

/**
 * Edge(u, v, st): the edge from u to v of the default edge kind, with the options and the nodes of the edges where it is
 * made, and after them what u gives to the edges that begin at it and v to those that end at it (1657-1689); simple
 * keeps the last edge of two nodes, either way, also one of the kind -!-, and draws it at the end
 * (\tikz@lib@graph@set@simple@edge, tikzlibrarygraphs.code.tex 118-129).
 */
/** @spec Edge */
function edge(context: DrawingContext, u: NameText, v: NameText, st: GraphState): void {
	/** @branch Edge[run] */
	const env = context.env;
	const kind = withReadValue(context, Keys.readStoredKey(context, "/tikz/graphs/default edge kind"), (k) => k.text);
	const ends = [graphNode(st, u).ends.source, graphNode(st, v).ends.target];
	const e: GraphEdge = {
		u: u,
		v: v,
		kind: kind,
		keys: env.gEdges.concat(...ends.map((x) => x?.keys ?? [])),
		nodes: env.gEdgeNodes.concat(...ends.map((x) => x?.labels ?? []))
	};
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
 * DrawEdge(e, st): the edge e drawn by NewEdge (\tikz@lib@graph@default@new@edge@, 1669-1676): each end is the node of
 * its name in st.nodes, which NodeEval resolved when the graph read it.
 */
/** @spec DrawEdge */
function drawEdge(context: DrawingContext, e: GraphEdge, st: GraphState): void {
	/** @branch DrawEdge[run] */
	const opts = List.fromArray(e.keys.map((x) => optionsItem(Keys.kept("graph edges", x))));
	newEdge(context, e.kind, graphNode(st, e.u).node, graphNode(st, e.v).node, opts, e.nodes);
}

/** The arrows of the edges of a kind and the style of the kind, [⟨arrows⟩, every new ⟨kind⟩/.try] (new -> and the like). */
const EDGE_KINDS: Record<LayoutEdgeKind, () => AST.KeyList> = {
	"->": () => Code.keys("->, every new ->/.try"),
	"--": () => Code.keys("-, every new --/.try"),
	"<-": () => Code.keys("<-, every new <-/.try"),
	"<->": () => Code.keys("<->, every new <->/.try")
};

/**
 * NewEdge(k, u, v, opts, labels): the effect of new k={u}{v}{opts}{labels}: the statement
 * \path[->, every new ->/.try] (u⟨left anchor⟩) edge[opts] labels (v⟨right anchor⟩); for the kind ->, and none for -!-
 * (tikzlibrarygraphs.code.tex 21-43), between the nodes of the full names u and v.
 */
/** @spec NewEdge */
function newEdge(
	context: DrawingContext,
	k: AST.GraphEdgeKind,
	u: NameText,
	v: NameText,
	opts: List<AST.Options>,
	labels: GivenLabels[]
): void {
	/** @branch NewEdge[run] */
	if (k === "-!-") {
		/** @branch NewEdge[if k = '-!-'] */
		return;
	}
	const arrows = EDGE_KINDS[k]();
	const layout = context.env.layout;
	if (layout !== undefined) {
		/** @branch NewEdge[if Λ.layout ≠ ⊥] */
		// (in a layout, the edge is an arc between the vertices of its ends, drawn where their nodes are placed: \pgfgdedge
		// through new ->, tikzlibrarygraphdrawing.code.tex 86-90; drawn the same as any edge of a graph: section 38,
		// issue-graph-layout)
		layout.depositArc(context, u, v, k, opts, function (a, b, p) {
			edgeStatement(context, arrows, a, b, p, opts, labels);
		});
		return;
	}
	edgeStatement(
		context,
		arrows,
		{
			kind: "node",
			ref: findNodeAsWritten(context, u),
			anchor: graphAnchorOf(context, "/tikz/graphs/left anchor")
		},
		{
			kind: "node",
			ref: findNodeAsWritten(context, v),
			anchor: graphAnchorOf(context, "/tikz/graphs/right anchor")
		},
		context.env.toPath,
		opts,
		labels
	);
}
(["->", "--", "<-", "<->", "-!-"] as const).forEach(function (k) {
	Keys.define(`/tikz/graphs/new ${k}`, function (context, v) {
		withReadValue(context, v, function (e) {
			const end = (n: AST.Captured<AST.Name>): NameText => findNode(context, Read.name(context, n)).name;
			newEdge(context, k, end(e.u), end(e.v), List.empty.prepend(optionsItem(e.opts)), [{labels: e.labels}]);
		});
	});
});

/**
 * GraphAnchorOf(P): the anchor of the ends of the edges of the key P (left anchor, right anchor), read where an edge is
 * drawn and where the text of \tikzgraphleftanchor or \tikzgraphrightanchor is put (Evaluation.ts gives it to
 * Macros.ts: MeaningReads); none for an empty value (\tikz@lib@graph@store@anchor, tikzlibrarygraphs.code.tex 46-55).
 */
/** @spec GraphAnchorOf */
export function graphAnchorOf(context: DrawingContext, P: GraphAnchorKey): Anchor | undefined {
	/** @branch GraphAnchorOf[run] */
	return withReadValue(context, Keys.readStoredKey(context, P), (a) => {
		if (a.kind === "text") {
			/** @branch GraphAnchorOf[if a = ε] */
			return undefined;
		}
		return anchorOf(context, a);
	});
}

/**
 * GraphList(P): the list of the nodes of the key P (V, W): its text as it is written, and its values, as \foreach reads
 * them (tikzlibrarygraphs.code.tex 2388-2399). The value is read where a text of it is put, as a level of the
 * evaluation, so that one that reads itself (V=\tikzgraphV) stops by the depth (Nested).
 */
/** @spec GraphList */
export function graphList(context: DrawingContext, P: GraphListKey): GraphNodeList {
	/** @branch GraphList[run] */
	return context.evaluation.nested(() =>
		withReadValue(context, Keys.readStoredKey(context, P), (x) => ({
			text: x.writtenText(),
			values: foreachValues(context, x.items)
		}))
	);
}

/**
 * EdgeStatement(o, u, v, p, opts, labels): the statement \path[o] (u) edge[opts] labels (v); between the ends u and v
 * (nodes, with the anchors of an arc of a layout), with the to path p from its start, before its options (the to path in force, or the path that a layout gives an arc),
 * and what comes after the edge (AfterPath): an edge of a graph (DrawEdge), and an arc of a layout where its nodes are
 * placed, which TikZ draws as \draw (u) edge[to path={<route> \tikztonodes}, opts] labels (v)
 * (\pgfgdtikzedgecallback, tikzlibrarygraphdrawing.code.tex 113-130: there the to path comes after every edge; here it
 * comes before the options of the path, so that a to path of every edge counts too: section 38, issue-graph-layout).
 */
/** @spec EdgeStatement */
function edgeStatement(
	context: DrawingContext,
	o: AST.KeyList,
	u: ToEnd,
	v: ToEnd,
	p: ToPath,
	opts: List<AST.Options>,
	labels: GivenLabels[]
): void {
	/** @branch EdgeStatement[run] */
	// (the edge, run here, is a level of the evaluation: Nested)
	context.evaluation.nested(() =>
		pathStatement(context, function () {
			context.env.toPath = p;
			pathElements(context, List.fromArray<AST.PathElemType>([new AST.Path.Options(optionsItem(o))]));
			moveToEnd(context, u);
			afterPath(
				context,
				edgeTo(context, u, () => v, opts, labels)
			);
		})
	);
}

// ---- the placement of the nodes of a graph

/** A step of the circular placement: its angle and its distance (pt) as they are written (\tikz@lib@graph@decompose@polar, 2335-2338). */
function polarStep(
	context: DrawingContext,
	P: "/tikz/graphs/chain polar shift" | "/tikz/graphs/group polar shift"
): {angle: number; distance: number} {
	return withReadValue(context, Keys.readStoredKey(context, P), (s) => ({
		angle: Read.number(context, s.angle),
		distance: Read.length(context, s.distance)
	}));
}

/** A step of the Cartesian placement and of the grid: the point of chain shift or group shift, read now. */
function shiftStep(context: DrawingContext, P: "/tikz/graphs/chain shift" | "/tikz/graphs/group shift"): Point {
	return scanPoint(context, Keys.readStoredKey(context, P), context.pathEnv.S);
}

/**
 * The places of the placements, of the numbers of the placement width and depth (placement/compute position): Cartesian
 * (\tikz@lib@graph@linear@pos, tikzlibrarygraphs.code.tex 2254-2266), circular (2316-2332), and grid (2351-2382); none
 * places no node (2235-2238).
 */
const PLACEMENTS: Record<
	PlacementName,
	((context: DrawingContext, width: number, depth: number) => Point) | undefined
> = {
	cartesian: (context, width, depth) =>
		Geometry.add(
			Geometry.mul(width, shiftStep(context, "/tikz/graphs/chain shift")),
			Geometry.mul(depth, shiftStep(context, "/tikz/graphs/group shift"))
		),
	circular: function (context, width, depth) {
		const chain = polarStep(context, "/tikz/graphs/chain polar shift"),
			group = polarStep(context, "/tikz/graphs/group polar shift");
		const phase = Read.number(context, Keys.readStoredKey(context, "/tikz/graphs/phase")),
			radius = Read.length(context, Keys.readStoredKey(context, "/tikz/graphs/radius"));
		return Geometry.polar(
			angle(context, width * chain.angle + depth * group.angle + phase),
			width * chain.distance + depth * group.distance + radius
		);
	},
	grid: function (context, width, depth) {
		const k = Math.max(depth, width),
			w = gridColumns(context);
		return Geometry.add(
			Geometry.mul(Math.trunc(k / w), shiftStep(context, "/tikz/graphs/group shift")),
			Geometry.mul(k % w, shiftStep(context, "/tikz/graphs/chain shift"))
		);
	},
	none: undefined
};

/**
 * PlacePosition(): the place of a node at the numbers of the placement, by the placement in force (Λ.gPlacement); ⊥ for
 * no placement, and in a layout, whose graphs do not place their nodes (placement/compute position/.code=,
 * tikzlibrarygraphdrawing.code.tex 91).
 */
/** @spec PlacePosition */
function placePosition(context: DrawingContext): Point | undefined {
	/** @branch PlacePosition[run] */
	if (context.env.layout !== undefined) {
		/** @branch PlacePosition[if Λ.layout ≠ ⊥] */
		return undefined;
	}
	return PLACEMENTS[context.env.gPlacement]?.(
		context,
		placementNumber(context, "width"),
		placementNumber(context, "depth")
	);
}

/**
 * The shift of the nodes to the place of PlacePosition, nodes={shift={(x,y)}}, its numbers by TeXNum, as TikZ writes
 * them with \the: (\the\pgf@xa,\the\pgf@ya) (tikzlibrarygraphs.code.tex 2264-2265); nothing without a place.
 */
function placeShift(context: DrawingContext): AST.KeyList[] {
	const p = placePosition(context);
	return p === undefined ? [] : [AST.keyList(Keys.madeItem("shift", Made.point(p, "texnum")))];
}

/**
 * PlaceGroup(): what every key of the placement does first: the nodes after it start at the place of the numbers so far, and
 * the numbers start again from 0, but for the level; the group around the key has no size (GroupEval; placement/place,
 * tikzlibrarygraphs.code.tex 2061-2072).
 */
/** @spec PlaceGroup */
function placeGroup(context: DrawingContext): void {
	/** @branch PlaceGroup[run] */
	const env = context.env;
	env.gNodes = env.gNodes.concat(placeShift(context));
	putPlacement(context, {
		"element count": 0,
		"chain count": 0,
		depth: 0,
		width: 0,
		"local depth": 0,
		"local width": 0
	});
	env.gPlaced = true;
}

/**
 * The text t of the specification of a key with the value v of the key in use, as it is written, in place of #1
 * (MacroBody). v is read first (WithReadValue), so that the error of a value that is not right names this key, not the
 * key that the text is given to, also where the value is written as one macro.
 */
function withCurrentText<S extends string>(context: DrawingContext, v: KeyArg<AST.Expr>, t: Constant<S>): KeyText {
	return withReadValue(context, v, function () {
		const span = Keys.currentText(context);
		return keyText(span.withText(TikzUtil.macroBody(t, [AST.writtenTextOf({span})])));
	});
}

/**
 * The directions of grow and branch (tikzlibrarygraphs.code.tex 2102-2223): the shift of a step of the distance #1,
 * whose sign is that of the whole value (section 38, issue-graph-shift-sum), and that of a step of 1pt for a distance
 * between the nodes (sep); the axis of the direction, whose anchor is center for a distance between centers (section 38,
 * issue-graph-grow-up), and the side of the nodes that they grow from, their anchor for a sep.
 */
const DIRECTIONS = {
	right: {shift: "(#1,0)", sepShift: "(1pt,0)", axis: "h", center: {h: "center"}, side: {h: "west"}},
	left: {shift: "({-(#1)},0)", sepShift: "(-1pt,0)", axis: "h", center: {h: "center"}, side: {h: "east"}},
	up: {shift: "(0,#1)", sepShift: "(0,1pt)", axis: "v", center: {v: "center"}, side: {v: "south"}},
	down: {shift: "(0,{-(#1)})", sepShift: "(0,-1pt)", axis: "v", center: {v: "center"}, side: {v: "north"}}
} as const;

/** What grow (along a chain) and branch (from a chain to the next one) set: the shift of a step and the size of a node in it. */
const FLOWS: {
	readonly [f in "grow" | "branch"]: {
		readonly shift: "/tikz/graphs/chain shift" | "/tikz/graphs/group shift";
		readonly size: EnvField<"gLogicalWidth" | "gLogicalDepth">;
	};
} = {
	grow: {shift: "/tikz/graphs/chain shift", size: "gLogicalWidth"},
	branch: {shift: "/tikz/graphs/group shift", size: "gLogicalDepth"}
};

TikzUtil.keysOf(FLOWS).forEach(function (f) {
	const flow = FLOWS[f];
	const size = fieldOf(flow.size);
	TikzUtil.keysOf(DIRECTIONS).forEach(function (d) {
		const direction = DIRECTIONS[d];
		Keys.define(`/tikz/graphs/${f} ${d}`, function (c, v) {
			placeGroup(c);
			Keys.storeTableValue(c, flow.shift, withCurrentText(c, v, direction.shift));
			c.env[size] = {kind: "one"};
			graphAnchor(c, direction.center);
		});
		Keys.define(`/tikz/graphs/${f} ${d} sep`, function (c, v) {
			placeGroup(c);
			c.env.gPlacement = "cartesian";
			Keys.storeTableValue(c, flow.shift, keyText(constantSpan(direction.sepShift)));
			c.env[size] = {kind: "size", axis: direction.axis, sep: v};
			graphAnchor(c, direction.side);
		});
	});
});
Keys.define("/tikz/graphs/Cartesian placement", function (c) {
	placeGroup(c);
	c.env.gPlacement = "cartesian";
});
Keys.define("/tikz/graphs/grid placement", function (c) {
	placeGroup(c);
	c.env.gPlacement = "grid";
});
Keys.define("/tikz/graphs/no placement", noPlacement);
Keys.define("/tikz/graphs/quick", function (c, v) {
	// (the reader of quick graphs of TikZ places no node, tikzlibrarygraphs.code.tex 2480-2672; here they are graphs as
	// the others, without a placement: section 38, issue-graph-quick-name)
	if (Read.bool(c, v)) {
		noPlacement(c);
	}
});

/** The effect of no placement, which quick has too. */
function noPlacement(c: DrawingContext): void {
	placeGroup(c);
	c.env.gPlacement = "none";
}

/** The effect of circular placement, which clockwise and counterclockwise start with (tikzlibrarygraphs.code.tex 2294-2309). */
function circularPlacement(c: DrawingContext): void {
	placeGroup(c);
	c.env.gPlacement = "circular";
	c.env.gLogicalWidth = {kind: "one"};
	c.env.gLogicalDepth = {kind: "one"};
}
Keys.define("/tikz/graphs/circular placement", circularPlacement);
(
	[
		["clockwise", "(-360/(#1):0)"],
		["counterclockwise", "(360/(#1):0)"]
	] as const
).forEach(function ([n, shift]) {
	// (the number of the nodes of the circle is the whole value: section 38, issue-graph-shift-sum)
	Keys.define(`/tikz/graphs/${n}`, function (c, v) {
		circularPlacement(c);
		Keys.storeTableValue(c, "/tikz/graphs/group polar shift", withCurrentText(c, v, shift));
	});
});
// (the place of a node by x and y: at is the point of both, with the value that the other one has then, 0 where it has
// none: tikzlibrarygraphs.code.tex 1247-1262)
Keys.define("/tikz/graphs/x", function (c, v) {
	Keys.applyKey(c, "/tikz/at", withCurrentText(c, v, "({#1},{\\pgfkeysvalueof{/tikz/graphs/y}})"));
});
Keys.define("/tikz/graphs/y", function (c, v) {
	Keys.applyKey(c, "/tikz/at", withCurrentText(c, v, "({\\pgfkeysvalueof{/tikz/graphs/x}},{#1})"));
});
// (the keys with a value only, which TikZ declares with .initial or whose code only keeps the value, read where they are
// used: KeyTable.builtinValueKeys)
(
	[
		"default edge kind",
		"default edge operator",
		"left anchor",
		"right anchor",
		"chain shift",
		"group shift",
		"chain polar shift",
		"group polar shift",
		"radius",
		"phase",
		"wrap after",
		"V",
		"W",
		"butterfly/level",
		"butterfly/from",
		"butterfly/to",
		"placement/width",
		"placement/depth",
		"placement/local width",
		"placement/local depth",
		"placement/element count",
		"placement/chain count",
		"placement/level"
	] as const
).forEach(function (n) {
	Keys.define(`/tikz/graphs/${n}`, function () {});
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
// (declare: the name of a graph and its group, in force to the end of the group of the key, tikzlibrarygraphs.code.tex
// 1365; DeclaredGraph)
Keys.define("/tikz/graphs/declare", function (c, v) {
	withReadValue(c, v, function (d) {
		c.env.gDeclared = new Map(c.env.gDeclared).set(Read.name(c, d.name), d.body);
	});
});
Keys.define("/tikz/graphs/use existing nodes", function (c, v) {
	c.env.gUseExisting = Read.bool(c, v);
});
// (simple adds its operator to the group where it is written, unless the group is simple already:
// tikzlibrarygraphs.code.tex 102-112)
Keys.define("/tikz/graphs/simple", function (c) {
	if (!c.env.gSimple) {
		c.env.gSimple = true;
		c.env.gOperators = c.env.gOperators.concat([simpleEdges]);
	}
});
// (multi only ends the keeping of the edges: the operator that simple added stays, tikzlibrarygraphs.code.tex 103-113)
Keys.define("/tikz/graphs/multi", function (c) {
	c.env.gSimple = false;
});
Keys.define("/tikz/graphs/nodes", function (c, v) {
	c.env.gNodes = c.env.gNodes.concat([v]);
});
Keys.define("/tikz/graphs/edges", function (c, v) {
	c.env.gEdges = c.env.gEdges.concat([v]);
});
Keys.define("/tikz/graphs/edge node", function (c, v) {
	// (the labels given by the key, placed as those of edge node)
	c.env.gEdgeNodes = c.env.gEdgeNodes.concat([{labels: v}]);
});

/** What the node whose options are being read gives to the edges at its end side becomes to; nothing out of such options. */
function setEnd(c: DrawingContext, side: keyof GraphEnds, to: (e: EdgeEnd) => EdgeEnd | undefined): void {
	const ends = c.env.gEnds;
	if (ends !== undefined) {
		c.env.gEnds = {...ends, [side]: to(ends[side] ?? {keys: [], labels: []})};
	}
}

/** The text of a node at its edges, in place of its own text: the options #1 of the node of the edge and the text #2. */
const NODE_TEXT_ON_EDGES: Record<keyof GraphEnds, UserText> = {
	source: UserText.constant("/tikz/graphs/source edge node={node[#1]{#2}}, /tikz/graphs/as="),
	target: UserText.constant("/tikz/graphs/target edge node={node[#1]{#2}}, /tikz/graphs/as=")
};

/**
 * PutNodeText(side, o): the options of a node of a graph that put its text, as it is written, in a node with the options
 * o of the edges at its end side, and make its own text empty (put node text on incoming edges and on outgoing edges,
 * tikzlibrarygraphs.code.tex 1268-1281).
 */
/** @spec PutNodeText */
function putNodeText(context: DrawingContext, side: keyof GraphEnds, o: UserText): void {
	/** @branch PutNodeText[run] */
	const n = context.env.gNode;
	if (n === undefined) {
		throw illegalState("the text of a node of a graph out of its statement");
	}
	const made = TikzUtil.macroBody(NODE_TEXT_ON_EDGES[side], [o, n.text.writtenText()]);
	Keys.applyKeyList(context, Code.read(Code.keylistRule, n.text.span.withText(made)));
}

// (what a node gives to its edges: \tikz@lib@annotate@, tikzlibrarygraphs.code.tex 1505-1526)
(
	[
		["source", "outgoing"],
		["target", "incoming"]
	] as const
).forEach(function ([side, edges]) {
	Keys.define(`/tikz/graphs/${side} edge style`, function (c, v) {
		setEnd(c, side, (e) => ({keys: [...e.keys, v], labels: e.labels}));
	});
	Keys.define(`/tikz/graphs/${side} edge node`, function (c, v) {
		setEnd(c, side, (e) => ({keys: e.keys, labels: [...e.labels, {labels: v}]}));
	});
	Keys.define(`/tikz/graphs/${side} edge clear`, function (c) {
		setEnd(c, side, () => undefined);
	});
	Keys.define(`/tikz/graphs/put node text on ${edges} edges`, function (c) {
		const o = AST.writtenTextOf({span: Keys.currentText(c)});
		c.env.gNodes = c.env.gNodes.concat([nativeKeys("put node text on edges", (n) => putNodeText(n, side, o))]);
	});
});
// (the names of the nodes: the path after the name and its separator, as the separator is when the key is used, as
// TikZ \edefs it: name/.code, tikzlibrarygraphs.code.tex 1387-1395)
Keys.define("/tikz/graphs/name", function (c, v) {
	c.env.gPath = NameText.join(c.env.gPath, Read.name(c, v), graphSeparator(c, c.env.gNameSep));
});
Keys.define("/tikz/graphs/name separator", function (c, v) {
	c.env.gNameSep = v;
});
Keys.define("/tikz/graphs/fresh nodes", function (c, v) {
	c.env.gFresh = Read.bool(c, v);
});
// (the numbers start at the value, a count: \pgfmathsetcount, tikzlibrarygraphs.code.tex 1286-1290)
Keys.define("/tikz/graphs/number nodes", function (c, v) {
	c.env.gNumbering = {next: Math.trunc(Read.eval(c, v).v)};
});
Keys.define("/tikz/graphs/number nodes sep", function (c, v) {
	c.env.gNumberSep = v;
});
Keys.define("/tikz/graphs/trie", function (c, v) {
	c.env.gTrie = Read.bool(c, v);
});
// (the text of the nodes: typeset/.store in, empty nodes and math nodes, tikzlibrarygraphs.code.tex 1310-1315; as, the
// text of one node in place of the typeset text, \def\tikzgraphnodeas, 1402-1404: GraphNodeText)
Keys.define("/tikz/graphs/typeset", function (c, v) {
	c.env.gTypeset = v;
});
Keys.define("/tikz/graphs/empty nodes", function (c) {
	c.env.gTypeset = Code.tokens("");
});
Keys.define("/tikz/graphs/math nodes", function (c) {
	c.env.gTypeset = "math";
});
Keys.define("/tikz/graphs/as", function (c, v) {
	c.env.gAs = v;
});

// ======== 34. the sublayouts of graph drawing

/**
 * SublayoutEval(x, st): an element // of a graph (\tikz@lib@layout@start, tikzlibrarygraphs.code.tex 1130-1198): the
 * subgraph node written before the // (SubgraphNode of the collection Λ.layout; outside a layout, an error, as in TikZ:
 * InterfaceCore.lua 100), whose subgraph is the collection of the nodes and the edges of the group, and the group in a
 * scope with the options of the element, keys of /tikz/graphs/ (a layout key there makes it a sublayout: LayoutScope).
 * The nodes of the group are not sources or targets of the element (their colors are taken away, 1173-1179); the
 * subgraph node is both. The element has the size of the group (\tikz@lib@graph@hint@aftergroup, 1184).
 */
/** @spec SublayoutEval */
function sublayoutEval(context: DrawingContext, x: AST.Graph.Sublayout, st: GraphState): GraphResult {
	/** @branch SublayoutEval[run] */
	var s: {name: NameText; subgraph: LayoutHost} | undefined;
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
	var inner: GraphResult = {width: 0, depth: 0, nodes: []};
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
				inner = groupEval(context, x.body, st);
				runOperators(context, [changeColor("source", undefined), changeColor("target", undefined)], inner.nodes, st);
			}
		);
	});
	var own =
		s !== undefined
			? /** @branch SublayoutEval[if s ≠ ⊥ #2] */ [s.name]
			: /** @branch SublayoutEval[else of if s ≠ ⊥] */ [];
	// (its nodes are the subgraph node and those of the group, \tikz@lib@layout@start, 1142 and 1182)
	return {width: inner.width, depth: inner.depth, nodes: joinNodes(own, inner.nodes)};
}

/** NamedNode(n): the node of the name n, resolved; ⊥ for none. */
/** @spec NamedNode */
function namedNode(context: DrawingContext, n: NameText | undefined): NodeRef | undefined {
	if (n === undefined) {
		return undefined;
	}
	var r = nodeNamed(context, n);
	return r === undefined ? undefined : {name: n, node: r};
}
