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
 *    tex/generic/pgf/graphdrawing/tex/tikzlibrarygraphdrawing.code.tex
 *    tex/generic/pgf/graphdrawing/tex/pgflibrarygraphdrawing.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *    tex/generic/pgf/modules/pgfmoduleshapes.code.tex
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/Distances.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/interface/InterfaceCore.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/interface/InterfaceToDisplay.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/LayoutPipeline.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/Anchoring.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/Sublayouts.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/bindings/BindingToPGF.lua
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, Copyright (c) Jannis Pohlmann
 *    (tikzlibrarygraphs.code.tex), and Copyright (c) Renée Ahrens, Olof Frahm, Jens Kluttig, Matthias Schulz and
 *    Stephan Schuster (tikzlibrarygraphdrawing.code.tex, pgflibrarygraphdrawing.code.tex), used under the LaTeX
 *    Project Public License 1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX and Lua to TypeScript for MathJax; the parameters of graph drawing, their types, their
 *    initial values and the conversion of the values of their keys, the scopes of the layouts of graph drawing (their
 *    vertices kept aside with the code after them, their arcs from the edges of graphs, the edge operations and the
 *    edges from parents, the anchoring by desired at and anchor at, all placed at their end), the sublayouts and the
 *    subgraph nodes (each sublayout arranged first and placed as one box by the layout around it), the routes of the
 *    arcs (turned and moved with the vertices, and drawn as the to path of each arc), written over the AST of
 *    TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library graph drawing of the evaluation (Part II of docs/tikz_language_specification.html, section 34, the
// layouts): the parameters of graph drawing (Λ.gd), the collections of a layout (Λ.layout: a layout and a subgraph,
// with their vertices and arcs), the algorithms, and the keys. A library of eval/lib/, the last layer of the
// evaluation: the core layers hand it their nodes and edges through the operations of Λ.layout (LayoutHost, which
// Nodes.ts and Connections.ts declare and the collections of this module implement).

import {error, illegalState} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point, Rect, Transform} from "../../../../util/tikz/Geometry.js";
import {TikzUtil} from "../../../../util/tikz/TikzUtil.js";
import type {NameText, TableItem} from "../../../../util/tikz/TikzUtil.js";
import type {CompassName} from "../../../../util/tikz/ShapeKeyDeclarations.js";
import {
	GD_NAMES,
	gdAlgorithm,
	gdInitial,
	gdKind,
	isGdParameter
} from "../../../../util/tikz/GraphDrawingDeclarations.js";
import type {
	GD_DECLARATIONS,
	GdAlgorithm,
	GdInitial,
	GdLayoutName,
	GdParameterName,
	GdType,
	GdTypeOf,
	Orientation
} from "../../../../util/tikz/GraphDrawingDeclarations.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import {constantSpan} from "../../../../input/tikz/TexInput.js";
import {treeLayout} from "../../../../util/tikz/TreeLayout.js";
import type {TreeNode} from "../../../../util/tikz/TreeLayout.js";
import type {LayoutEdge, LayoutEdgeKind} from "../../../../util/tikz/LayoutEdge.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg, LayoutHost, ToEnd} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import type {KeyEffect, KeyEffectOf} from "../../Keys.js";
import {Anchor, boxOf} from "../../NodeShapes.js";
import type {AsideBox, NodeBoxes, NodeRef} from "../../NodeShapes.js";
import type {DrawingSequence, Shape} from "../../Shapes.js";
import {Read, withReadValue} from "../../Read.js";
import {ValueTable} from "../../ValueTables.js";
import type {TableRow, TableValues} from "../../ValueTables.js";
import {collectOptions} from "../Values.js";
import {nodeAnchor, nodeNamed, ppName, scanPoint} from "../Coordinates.js";
import type {AtTaker} from "../Coordinates.js";
import {pathStatement} from "../PathUses.js";
import {pathElements} from "../Paths.js";
import {addScopeHooks} from "../Scopes.js";
import {afterPlacement, madeContent, nameItem, nodeAt, nodeText, optionsItem, putAside, textPart} from "../Nodes.js";
import type {NodePlace} from "../Nodes.js";
import {graphName, graphNodeName, graphNodeOptions, growAngle, lineAnchor, newGraphNode} from "../Connections.js";
import type {GraphNodeNames, GraphState, ToPath} from "../Connections.js";

// ======== the parameters of graph drawing (Λ.gd)

/** The written value of a parameter of graph drawing of a coordinate type (<coord-value>, and the value of at). */
export type GdCoordinate = Parameters<KeyEffectOf<"/graph drawing/desired at">>[1] | Parameters<AtTaker>[1];

/** What a parameter of each type is: the written value of its key (as the value of the item), and its converted value. */
type GdTypeItems = {
	"length": {written: Parameters<KeyEffectOf<"/graph drawing/level distance">>[1]; converted: number};
	"direction": {written: Parameters<KeyEffectOf<"/graph drawing/grow">>[1]; converted: number};
	"coordinate": {written: GdCoordinate; converted: Point};
	"canvas coordinate": {written: GdCoordinate; converted: Point};
	"anchor": {written: Parameters<KeyEffectOf<"/graph drawing/tail anchor">>[1]; converted: Anchor | undefined};
};

/** The parameters of graph drawing by their items of Λ.gd (TableItem): the name of the key of each. */
type GdParameters = {[N in GdParameterName as TableItem<N>]: N};

/** The item of Λ.gd of a parameter of graph drawing. */
type GdParameter = keyof GdParameters;

/** None, when the parameter of the item F has no initial value: it has no value until a key sets it. */
type GdNone<F extends GdParameter> = (typeof GD_DECLARATIONS)[GdParameters[F]] extends {initial: string}
	? never
	: undefined;

/** What the item F of Λ.gd is (TableItemSpec): that of the type of its parameter, none until a key sets it. */
type GdItems = {
	[F in GdParameter]: {
		initial: GdInitial;
		written: GdTypeItems[GdTypeOf<GdParameters[F]>]["written"];
		value: GdTypeItems[GdTypeOf<GdParameters[F]>]["written"] | GdNone<F>;
		converted: GdTypeItems[GdTypeOf<GdParameters[F]>]["converted"];
	};
};

/** The row of a parameter of the type T, without its key and its initial text (TableRow; a use needs no context). */
type GdTypeRow<T extends GdType> = Omit<
	TableRow<
		{
			initial: GdInitial;
			written: GdTypeItems[T]["written"];
			value: GdTypeItems[T]["written"];
			converted: GdTypeItems[T]["converted"];
		},
		undefined
	>,
	"key" | "initial"
>;

/**
 * GD_TYPES: the row of a parameter of each type (GD_DECLARATIONS): the item keeps the written value of its key, and its
 * conversion is done where the object that takes the value is made (GraphDrawingOptions; section 38,
 * issue-kept-value-timing): a length, the angle of a direction, a point of the layout (coordinate and canvas
 * coordinate both scan one point, tikzlibrarygraphdrawing.code.tex 152-165), and an anchor of the end of an arc (none
 * for border: LineAnchor). A type without its row is an error of the types.
 */
const GD_TYPES: {[T in GdType]: GdTypeRow<T>} = {
	"length": {value: (w) => w, convert: (c, v) => Read.length(c, v)},
	"direction": {value: (w) => w, convert: (c, v) => withReadValue(c, v, (g) => growAngle(c, g))},
	"coordinate": {value: (w) => w, convert: scanGdPoint},
	"canvas coordinate": {value: (w) => w, convert: scanGdPoint},
	"anchor": {value: (w) => w, convert: lineAnchor}
};

/** The point of the written value of a coordinate (ScanPoint, on the last point of the path). */
function scanGdPoint(c: DrawingContext, v: GdCoordinate): Point {
	return scanPoint(c, v, c.pathEnv.S);
}

/**
 * The values of the parameters of graph drawing that a vertex, an arc or a layout takes where it is made (section 34,
 * GraphDrawingOptions), as each of them in graph drawing keeps the options in force where it is created
 * (get_current_options_table, InterfaceToDisplay.lua 264-282, 913-975), each converted by its type (pt, degrees, a
 * point; none for a parameter without a value: grow and grow' have no initial value, Orientation.lua 307-309, 386-388).
 */
type GraphDrawingOptions = {[F in GdParameter]: GdItems[F]["converted"] | GdNone<F>};

/** The parameters of graph drawing, in the order of their declarations: each with its name and its item. */
const GD_PARAMETERS = GD_NAMES.filter(isGdParameter).map(function (n) {
	return {name: n, item: TikzUtil.tableItem(n)};
});

/**
 * The values of the keys subgraph text top, bottom, none and sep (Λ.subgraphText, section 34): the side of the text of
 * a subgraph node, the keys of its paragraph, and the space between it and the subgraph (tikzlibrarygraphdrawing.code.tex
 * 185-246).
 */
interface SubgraphText {
	side: "top" | "bottom" | "none";
	keys: KeyArg<AST.KeyList> | undefined;
	sep: KeyArg<AST.Expr>;
}

declare module "../../Env.js" {
	interface Env {
		// Λ.gd: the written values of the parameters of graph drawing (GD_DECLARATIONS), a table of values by names
		// (GD_TABLE) that only SetTableValue replaces
		gd: TableValues<GdItems>;
		// Λ.subgraphText: the side, the keys of the paragraph and the sep of the text of a subgraph node (subgraph text top,
		// bottom, none and sep: SubgraphContent)
		subgraphText: SubgraphText;
	}
	// (what the procedures of this module read of a collection of Λ.layout, which only this module makes)
	interface LayoutHost {
		readonly parent: LayoutHost | undefined;
		readonly graph: LayoutGraph;
		readonly vertices: LayoutVertex[];
		readonly arcs: LayoutArc[];
		// NearestLayout(C): C, or the nearest layout around its subgraph (Collection.lua 149-161)
		nearestLayout(): LayoutInput;
	}
}

/**
 * GD_TABLE: Λ.gd, the table of values by names of the parameters of graph drawing (GD_DECLARATIONS), each with the row
 * of its type (the rows follow the declarations: each item has the row of the type of its parameter). Its initial value
 * is the initial value of each parameter read by the rule of its key (none for a parameter without one). The table is
 * not changed in place, as TikZ pushes every parameter on one stack that the groups restore
 * (pgflibrarygraphdrawing.code.tex 137-152).
 */
const GD_TABLE = new ValueTable<GdItems, undefined>(
	{
		get: (env) => env.gd,
		set: function (env, t) {
			env.gd = t;
		}
	},
	Object.fromEntries(
		GD_PARAMETERS.map(function (p) {
			return [p.item, {key: `/graph drawing/${p.name}`, initial: gdInitial(p.name), ...GD_TYPES[gdKind(p.name)]}];
		})
	) as {[F in GdParameter]: TableRow<GdItems[F], undefined>}
);

Env.initializers.push(function (env) {
	// (subgraph text top with its default text ragged, and the sep .1em: tikzlibrarygraphdrawing.code.tex 185-190, 248)
	env.subgraphText = {side: "top", keys: Code.keys("text ragged"), sep: Code.xFull(".1em")};
});

// ======== the collections of a layout

/** A direction in which a layout grows (degrees), with the order of the children (swap: counterclockwise, as grow). */
interface GrowDirection {
	angle: number;
	swap: boolean;
}

/**
 * A vertex of a layout (section 34, NewVertex): its name (the full name of its node), the values of the keys of graph
 * drawing at it, its node, and, for a subgraph node, its subgraph. The node is ⊥ until it is made (VertexPlace: a
 * subgraph node is made where its subgraph is placed, MakeSubgraphNode).
 */
interface LayoutVertex {
	name: string;
	index: number;
	options: GraphDrawingOptions;
	node: LayoutVertexNode | undefined;
	subgraph: LayoutSubgraph | undefined;
}

/**
 * The node of a vertex of a layout (VertexPlace): the node made aside, its box, and what comes after it
 * (AfterPlacement), which runs when the layout has placed it (\tikz@call@late, tikz.code.tex 4197-4207).
 */
interface LayoutVertexNode {
	ref: NodeRef;
	aside: AsideBox;
	group: Shape.Group;
	after: () => void;
}

/**
 * An arc of a layout (section 34, DepositArc): its tail and its head, which are vertices of the layout, its kind, the
 * values of the keys of graph drawing at it (with its own options), and how it is drawn when its vertices are placed
 * (with its own options and nodes), along the path of its route (RouteToPath).
 */
interface LayoutArc {
	tail: LayoutVertex;
	head: LayoutVertex;
	kind: LayoutEdgeKind;
	options: GraphDrawingOptions;
	draw: (p: ToPath) => void;
}

/**
 * The last step of a route (section 34, LayoutResult): to the head of the arc, a line, or a curve with the two controls.
 */
interface RouteEnd {
	controls?: [Point, Point];
}

/** A step of a route to a point that it goes through, a line or a curve as the last step. */
interface RouteStep extends RouteEnd {
	to: Point;
}

/**
 * The route of an arc that an algorithm gives (section 34, LayoutResult): the steps through points, in the coordinates
 * of the places of the vertices, from the tail, and the last step to the head (TikZ's path of an edge,
 * Edge.lua 56-57, drawn as the to path of the edge: tikzlibrarygraphdrawing.code.tex 125-127).
 */
export interface Route {
	through: RouteStep[];
	last: RouteEnd;
}

/** The route of an arc for which an algorithm gives none: the line to the head (section 34, RouteToPath). */
const STRAIGHT: Route = {through: [], last: {}};

/**
 * What an algorithm gives (section 34, ALGORITHMS): the place of each vertex of what it reads, and the route of each arc
 * (⊥, or no entry, for an arc of which it gives none).
 */
export interface LayoutResult {
	at: Point[];
	routes: (Route | undefined)[];
}

/** MoveRoute(r, f): the route r with each of its points moved by f, as the places of the vertices are moved. */
export function moveRoute(r: Route, f: (p: Point) => Point): Route {
	var step = function <S extends RouteEnd>(s: S): S {
		return s.controls === undefined ? s : {...s, controls: [f(s.controls[0]), f(s.controls[1])]};
	};
	return {
		through: r.through.map(function (s) {
			return step({...s, to: f(s.to)});
		}),
		last: step(r.last)
	};
}

/**
 * What the collections of one outermost layout share (section 34, LayoutScope): the sequence of the output of a vertex,
 * the vertices in the order written (the order of the drawing: DrawOrder), and the count of the vertices and the
 * layouts started, which orders the vertices of a layout (ArrangeLayout).
 */
interface LayoutGraph {
	vertexSequence: () => DrawingSequence;
	written: LayoutVertex[];
	events: number;
}

/** The size of the range of the nodes of a subgraph, which its subgraph node surrounds (MakeSubgraphNode). */
interface SubgraphSize {
	w: number;
	h: number;
}

/**
 * A collection of graph drawing (Λ.layout): a layout or a subgraph, with the collection around it, and the vertices and
 * the arcs made in it; the operations that the core layers call on Λ.layout (LayoutHost) are the procedures of this
 * module on it.
 */
abstract class LayoutCollection implements LayoutHost {
	readonly vertices: LayoutVertex[] = [];
	readonly arcs: LayoutArc[] = [];

	constructor(
		readonly parent: LayoutHost | undefined,
		readonly graph: LayoutGraph
	) {}

	abstract nearestLayout(): LayoutInput;

	nodePlace(context: DrawingContext): NodePlace {
		return vertexPlace(context, this.graph, (n, o) => newVertex(this, n, o));
	}

	depositArc(
		context: DrawingContext,
		u: string | undefined,
		v: string | undefined,
		k: LayoutEdgeKind,
		opts: List<AST.Options>,
		draw: (u: ToEnd, v: ToEnd, p: ToPath) => void
	): void {
		depositArc(context, this, u, v, k, opts, draw);
	}

	joinLayout(context: DrawingContext, n: string): void {
		joinLayout(context, this, n);
	}

	subgraphNode(context: DrawingContext, n: AST.Graph.Node, st: GraphState): {name: NameText; subgraph: LayoutHost} {
		return subgraphNode(context, this, n, st);
	}
}

/**
 * A layout (section 34, LayoutScope): its layout key, which declares its algorithm, the values of the parameters of
 * graph drawing where it starts (its
 * options, which its algorithm reads, and whose anchor at is where it puts its anchor, read where it starts: the option
 * of the graph, LayoutPipeline.lua 343), its place in the order of the vertices, and the sublayouts and the subgraphs
 * whose nearest layout it is, in their order.
 */
class LayoutInput extends LayoutCollection {
	readonly sublayouts: LayoutInput[] = [];
	readonly subgraphs: LayoutSubgraph[] = [];

	constructor(
		parent: LayoutHost | undefined,
		graph: LayoutGraph,
		readonly key: GdLayoutName,
		readonly options: GraphDrawingOptions,
		readonly index: number
	) {
		super(parent, graph);
	}

	nearestLayout(): LayoutInput {
		return this;
	}
}

/**
 * The subgraph of a subgraph node (section 34, SublayoutEval): its vertex, and how its node is made around a range of
 * the given size, in the state where it was written (MakeSubgraphNode).
 */
class LayoutSubgraph extends LayoutCollection {
	constructor(
		override readonly parent: LayoutHost,
		graph: LayoutGraph,
		readonly vertex: LayoutVertex,
		readonly make: (size: SubgraphSize) => void
	) {
		super(parent, graph);
	}

	nearestLayout(): LayoutInput {
		return this.parent.nearestLayout();
	}
}

/**
 * VertexPlace(G, vertex): a node made aside in the layouts G, the node of the vertex vertex(n, o) (n the full name of
 * the node, o the values of the keys of graph drawing at it), which the outermost layout places at its end and then
 * runs what comes after it (PlaceLayout); the key at of the node is the desired place of the vertex (PlaceAt). TikZ
 * keeps a node positioned later and its code after it until the layout has
 * placed it (\pgfpositionnodelater and \pgfnodepostsetupcode, pgfmoduleshapes.code.tex 63-65, 107-111, 302-305,
 * 350-356; \tikz@call@late, tikz.code.tex 4197-4207; the vertices of \pgfgdbeginscope, pgflibrarygraphdrawing.code.tex
 * 991-1008).
 */
/** @spec VertexPlace */
function vertexPlace(
	context: DrawingContext,
	G: LayoutGraph,
	vertex: (n: string, o: GraphDrawingOptions) => LayoutVertex
): NodePlace {
	/** @branch VertexPlace[run] */
	const box = context.aside();
	const sequence = G.vertexSequence();
	const contentBox = <T>(read: () => T): T => sequence.run(() => box.run(read));
	return {
		contentBox,
		accept: (draw, after) => {
			var ref = contentBox(draw);
			var o = graphDrawingOptions(context);
			return {
				ref,
				finish: () => {
					vertex(ref.name, o).node = {
						ref,
						aside: box,
						group: sequence.group,
						// (a path whose last node is the vertex, \path[late options={name=…, append after command=…}]: an
						// edge after it starts at the vertex, tikz.code.tex 4207, 4433-4458)
						after: context.atFrame(() =>
							pathStatement(context, () => {
								context.pathEnv.lastNode = ref;
								afterPlacement(context, ref.name, after);
							})
						)
					};
				}
			};
		},
		// (the key at is the desired place of the vertex, a point when the key is used: TikZ makes the key at desired at
		// in a layout, tikzlibrarygraphdrawing.code.tex 76, 153-164)
		takeAt: (c, ce) => GD_TABLE.set(c, "desiredAt", ce)
	};
}

/**
 * NewVertex(C, n, o): a new vertex of the name n and the values o, of the collection C and of those around it, in the
 * order written (the vertex is created in every collection of the options in force, vertex_created,
 * InterfaceToDisplay.lua 301-317); its node is ⊥ until it is made (VertexPlace).
 */
/** @spec NewVertex */
function newVertex(C: LayoutHost, n: string, o: GraphDrawingOptions): LayoutVertex {
	var v: LayoutVertex = {name: n, index: C.graph.events++, options: o, node: undefined, subgraph: undefined};
	collectionsOut(C).forEach(function (c) {
		c.vertices.push(v);
	});
	C.graph.written.push(v);
	return v;
}

/** The collections from C out to the outermost layout, each of which a vertex or an arc made in C joins. */
function collectionsOut(C: LayoutHost): LayoutHost[] {
	return C.parent === undefined ? [C] : [C].concat(collectionsOut(C.parent));
}

/**
 * GraphDrawingOptions(): the values of the parameters of graph drawing in force (Λ.gd), each converted by its type
 * here, where a vertex, an arc or a layout that keeps them is made, as each of them in graph drawing keeps the options
 * in force where it is created (get_current_options_table, InterfaceToDisplay.lua 264-282, 913-975): for a vertex, a
 * key written on the node, in a style of its level, or around it counts, with the macros of its value defined here
 * (section 38, issue-kept-value-timing). A parameter without a value stays ⊥.
 */
/** @spec GraphDrawingOptions */
function graphDrawingOptions(context: DrawingContext): GraphDrawingOptions {
	/** @branch GraphDrawingOptions[run] */
	var env = context.env;
	return Object.fromEntries(
		GD_PARAMETERS.map(function (p) {
			return [p.item, context.level(() => GD_TABLE.read(context, env, p.item, undefined))];
		})
	) as GraphDrawingOptions;
}

// ======== the layouts

/**
 * LayoutScope(key, f): the codes and the body of a scope f in a layout of the layout key key, whose declaration names
 * its algorithm (GD_DECLARATIONS; \pgfgdbeginscope … \pgfgdendscope, \pgfgdbeginlayout … \pgfgdendlayout, pgflibrarygraphdrawing.code.tex 926-1050): in a group of its
 * own, the nodes are made aside (\pgfpositionnodelater) as the nodes of the vertices of the layout, with the arcs of the
 * edges between them (Node, DepositArc), and the transformation starts again (\pgftransformreset, 1007). A layout in a layout or
 * in a subgraph of one is a sublayout of the nearest layout around it, which places it as a whole (ArrangeLayout); the
 * outermost layout places all the nodes and draws all the edges at its end (PlaceLayout).
 */
/** @spec LayoutScope */
function layoutScope(context: DrawingContext, key: GdLayoutName, f: () => void): void {
	/** @branch LayoutScope[run] */
	var env = context.env;
	var around = env.layout;
	var graph: LayoutGraph =
		around !== undefined
			? /** @branch LayoutScope[if C ≠ ⊥] */ around.graph
			: /** @branch LayoutScope[else of if C ≠ ⊥] */ {
					vertexSequence: context.atFrame(() => context.outputSequence()),
					written: [],
					events: 0
				};
	// (the options of the layout are those where it starts, which its algorithm reads; anchor at is that of the graph,
	// read where it starts: LayoutPipeline.lua 343)
	var L = new LayoutInput(around, graph, key, graphDrawingOptions(context), graph.events++);
	if (around !== undefined) {
		/** @branch LayoutScope[if C ≠ ⊥ #2] */
		around.nearestLayout().sublayouts.push(L);
	}
	context.group(function () {
		var e = context.env;
		e.layout = L;
		e.T = Geometry.identity;
		// (the key at is not redefined: the place of a vertex node makes its key at the desired place, VertexPlace; TikZ
		// makes the key at desired at in the whole layout, tikzlibrarygraphdrawing.code.tex 76, section 38
		// issue-graph-layout)
		f();
	});
	if (around === undefined) {
		/** @branch LayoutScope[if C = ⊥] */
		placeLayout(context, L);
	}
}

/** The range of the points P (at least one). */
function rangeOf(P: Point[]): Rect {
	return P.reduce<Rect | undefined>(Geometry.extend, undefined) as Rect;
}

/**
 * SubgraphNode(C, n, st): the subgraph node n of a sublayout, a vertex of the collection C and those around it that the
 * layout makes later around its subgraph (\pgfgdsubgraphnode, pgflibrarygraphdrawing.code.tex 870-905;
 * pushSubgraphVertex, InterfaceToDisplay.lua 370-412): its name is a node of the graph, which an edge reaches
 * (st.nodes), and its node is made with its options in the state where it is written (MakeSubgraphNode; section 38,
 * issue-graph-layout).
 */
/** @spec SubgraphNode */
function subgraphNode(
	context: DrawingContext,
	C: LayoutHost,
	n: AST.Graph.Node,
	st: GraphState
): {name: NameText; subgraph: LayoutSubgraph} {
	/** @branch SubgraphNode[run] */
	// (its name has the path of the names, as that of any node of the graph: \tikz@lib@layout@node@parsed,
	// tikzlibrarygraphs.code.tex 1145; GraphNodeName)
	var nn = graphNodeName(context, graphName(context, n), st);
	var full = ppName(context, nn.full);
	if (
		C.graph.written.some(function (v) {
			return v.name === full;
		})
	) {
		/** @branch SubgraphNode[if C.graph.written に名前 full の頂点がある] */
		throw error("node already created");
	}
	var v = newVertex(C, full, graphDrawingOptions(context));
	// (the node is made in a copy of the state here, in the frame of the drawing here, as the node of v)
	var state = context.env.duplicate();
	var size: SubgraphSize = {w: 0, h: 0};
	var G = C.graph;
	var make = context.atFrame(function () {
		context.inState(state, function () {
			subgraphNodeStatement(context, G, v, nn, n.opts, size);
		});
	});
	var S = new LayoutSubgraph(C, C.graph, v, function (s) {
		size = s;
		make();
	});
	v.subgraph = S;
	C.nearestLayout().subgraphs.push(S);
	st.nodes.set(nn.full, newGraphNode(full));
	return {name: nn.full, subgraph: S};
}

/**
 * The statement \node[graphs/redirect unknown to tikz, /tikz/graphs/.cd, anchor=base, every subgraph node/.try, opts,
 * name=n] {contents}; of a subgraph node, whose contents are the box of its subgraph of the size given, with its text
 * (\tikz@lib@layout@startup@node@options, tikzlibrarygraphs.code.tex 1201-1207: the options of the nodes of the graph do
 * not count; SubgraphContent); the node is the node of its vertex v of the layouts G (VertexPlace).
 */
/** @spec SubgraphNodeStatement */
function subgraphNodeStatement(
	context: DrawingContext,
	G: LayoutGraph,
	v: LayoutVertex,
	gn: GraphNodeNames,
	opts: Option<AST.Options>,
	size: SubgraphSize
): void {
	/** @branch SubgraphNodeStatement[run] */
	// (the name after the options: the node has the name of its vertex, which no option changes, as TikZ makes it with
	// \pgfnode and the name of the vertex, \pgfgdcallbackcreatevertex, pgflibrarygraphdrawing.code.tex 792-799)
	var items: AST.NodeItemType[] = [
		optionsItem(graphNodeOptions([Code.keys("anchor=base, /tikz/every subgraph node/.try")], opts).item),
		nameItem(gn.full)
	];
	pathStatement(context, function () {
		nodeAt(
			context,
			items,
			madeContent({text: () => textPart(context, subgraphContent(context, gn.text.span, size))}),
			undefined,
			false,
			vertexPlace(context, G, () => v)
		);
	});
}

/**
 * SubgraphContent(t, size): the box of the contents of a subgraph node (\pgfgdsubgraphnodecontents,
 * tikzlibrarygraphdrawing.code.tex 185-246): an empty box of the size of the range of its subgraph, its baseline in the
 * middle, with the text t above it (top), below it (bottom) or none (none): a paragraph as wide as the box, with the
 * keys of the side (Λ.subgraphText), its first line at least as high and its last as deep as the \strut that TikZ
 * writes, and the sep and the space between the lines of MathJax between it and the box. Below the box, the depth of the last
 * line does not count. An empty text is none, the sep still there.
 */
/** @spec SubgraphContent */
function subgraphContent(context: DrawingContext, t: AST.SourceSpan, size: SubgraphSize): NodeBoxes {
	/** @branch SubgraphContent[run] */
	var env = context.env;
	var S = env.subgraphText;
	var half = size.h / 2;
	if (S.side === "none") {
		/** @branch SubgraphContent[if S.side = none] */
		return {text: {w: size.w, h: half, d: half, lines: []}};
	}
	var sep = Read.length(context, S.sep);
	if (t.trim().text === "") {
		/** @branch SubgraphContent[if Trim(t) = ""] */
		return {
			text:
				S.side === "top"
					? /** @branch SubgraphContent[if S.side = top] */ {w: size.w, h: half + sep, d: half, lines: []}
					: /** @branch SubgraphContent[else of if S.side = top] */ {w: size.w, h: half, d: half + sep, lines: []}
		};
	}
	var T = context.group(function () {
		context.env.textWidth = AST.numberExpr(size.w, "pt");
		const keys = S.keys;
		if (keys !== undefined) {
			/** @branch SubgraphContent[if S.keys ≠ ⊥] */
			// (\tikzset{#1} in the paragraph)
			Keys.underPath(context, "/tikz/", function () {
				withReadValue(context, keys, (l) => Keys.applyKeyList(context, l));
			});
		}
		return boxOf(nodeText(context, t, "as written"), "text");
	});
	// (the strut of the paragraph and the space between the lines of MathJax, in the em of the font of the node)
	var e = env.fontMetrics().em;
	var m = TikzUtil.lineMetrics(e, context.typesetter.outputOptions().lineLeading);
	var last = T.lines.length > 0 ? T.lines[T.lines.length - 1].y : 0;
	// (the dimensions of the boxes compare as TeX compares them, in sp)
	var height = TikzUtil.maxDimension(T.h, m.strutHeight),
		depth = TikzUtil.maxDimension(T.d, -last + m.strutDepth),
		lastDepth = depth + last;
	// (the glue between two boxes stacked: the distance of the baselines of the lines of MathJax, at least their leading
	// between them)
	var glue = function (above: number, below: number): number {
		var g = m.baselineSkip - above - below;
		return TikzUtil.compareDimensions(g, m.leading) >= 0
			? /** @branch SubgraphContent[if Sp(m.baselineSkip − a − b) ≥ Sp(m.leading)] */ g
			: /** @branch SubgraphContent[else of if Sp(m.baselineSkip − a − b) ≥ Sp(m.leading)] */ m.leading;
	};
	var y: number, box: {h: number; d: number};
	if (S.side === "top") {
		/** @branch SubgraphContent[if S.side = top #2] */
		y = half + sep + glue(lastDepth, half) + depth;
		box = {h: y + height, d: half};
	} else {
		/** @branch SubgraphContent[else of if S.side = top #2] */
		y = -(half + sep + glue(0, height - last) + height);
		box = {h: half, d: -(y + last)};
	}
	return {
		text: {
			...T,
			w: size.w,
			h: box.h,
			d: box.d,
			lines: T.lines.map(function (l) {
				return {...l, y: l.y + y};
			})
		}
	};
}

/**
 * JoinLayout(C, n): the vertex of the node of the full name n, written again in a graph in the collection C, joins the
 * collections around it that it is not in, with its values (\pgfgdsetrequestcallback … addToVertexOptions does not
 * change them: section 38, issue-graph-layout).
 */
/** @spec JoinLayout */
function joinLayout(context: DrawingContext, C: LayoutHost, n: string): void {
	var v = vertexNamed(context, C.graph, n);
	if (v !== undefined) {
		var x = v;
		collectionsOut(C).forEach(function (c) {
			if (c.vertices.indexOf(x) < 0) {
				c.vertices.push(x);
			}
		});
	}
}

/**
 * VertexNamed(G, n): the vertex of the layouts G of the name n, or the vertex whose node is the node of the name n (an
 * alias); ⊥ for none.
 */
function vertexNamed(context: DrawingContext, G: LayoutGraph, n: string): LayoutVertex | undefined {
	var r = nodeNamed(context, n);
	return (
		G.written.find(function (v) {
			return v.name === n;
		}) ??
		G.written.find(function (v) {
			return r !== undefined && v.node !== undefined && v.node.ref.node === r;
		})
	);
}

/**
 * DepositArc(C, u, v, k, opts, draw): the arc of the kind k from the vertex of the name u to that of the name v, in the
 * collection C and those around it, with the values of the keys of graph drawing in force with its options opts (TikZ
 * sets the options of the edge in a group of its own and keeps those in force: \pgfkeys{#4} in \pgfgdedge,
 * pgflibrarygraphdrawing.code.tex 614-636, with the quotes of an edge, \pgfgdaddprepareedgehook,
 * tikzlibrarygraphdrawing.code.tex 100-105), which draw draws between its ends, along the path of its route, where the
 * outermost layout has placed them (PlaceLayout): an edge of a graph (DrawEdge), an edge operation and an edge from
 * parent. Its ends are their nodes with the anchors of the options of the arc (tail anchor and head anchor:
 * \pgfgdtikzedgecallback, 113-130, takes the anchors with the names of the nodes). An end that is not a vertex is an error, as in TikZ (InterfaceToDisplay.lua 482-484).
 */
/** @spec DepositArc */
function depositArc(
	context: DrawingContext,
	C: LayoutHost,
	u: string | undefined,
	v: string | undefined,
	k: LayoutEdgeKind,
	opts: List<AST.Options>,
	draw: (u: ToEnd, v: ToEnd, p: ToPath) => void
): void {
	/** @branch DepositArc[run] */
	var vertex = function (n: string | undefined): LayoutVertex {
		var x =
			n === undefined
				? /** @branch DepositArc[if n = ⊥] */ undefined
				: /** @branch DepositArc[else of if n = ⊥] */ vertexNamed(context, C.graph, n);
		if (x === undefined) {
			/** @branch DepositArc[if x = ⊥] */
			throw error("attempting to create edge between nodes that are not in the graph");
		}
		return x;
	};
	var tail = vertex(u),
		head = vertex(v);
	var options = context.group(function () {
		collectOptions(context, "edge", function () {
			// Layout reads the options before the arc draws them in its own scope.
			context.env.bind({layoutTimelines: new Map()}, () => Keys.styledOptions(context, [], opts));
		});
		return graphDrawingOptions(context);
	});
	var arc: LayoutArc = {
		tail: tail,
		head: head,
		kind: k,
		options: options,
		draw: context.atFrame((p: ToPath) =>
			draw(
				{kind: "node", ref: placedNode(tail).ref, anchor: options.tailAnchor},
				{kind: "node", ref: placedNode(head).ref, anchor: options.headAnchor},
				p
			)
		)
	};
	collectionsOut(C).forEach(function (c) {
		c.arcs.push(arc);
	});
}

/** The node of a vertex placed: every vertex has its node when its layout is placed (MakeSubgraphNode). */
function placedNode(v: LayoutVertex): LayoutVertexNode {
	if (v.node === undefined) {
		throw illegalState("a vertex placed by a layout has its node");
	}
	return v.node;
}

/**
 * PlaceLayout(R): the vertices of the outermost layout R placed where it arranges them (ArrangeLayout), moved so that
 * its anchor vertex is at its place (Anchoring), the place transformed by the transformation of the scope and the node
 * only moved there (\pgfpositionnodenow, pgfmoduleshapes.code.tex 282-300, which counts the corners of the range of
 * each node in the size of the picture; it runs after the inner group of the layout, in the transformation of the
 * scope: pgflibrarygraphdrawing.code.tex 1031-1050), each followed by what comes after it (\pgfnodepostsetupcode,
 * pgfmoduleshapes.code.tex 350-356, run outside the layout: 1035-1040, 1060), in the order of the drawing (DrawOrder);
 * and its arcs drawn along their routes, moved and transformed as the places (the paths are shifted with the vertices:
 * LayoutPipeline.lua 349-354; RouteToPath; the line to the head for an arc without one). The nodes are drawn after the arcs (the box of the edges first: 737-772).
 */
/** @spec PlaceLayout */
function placeLayout(context: DrawingContext, R: LayoutInput): void {
	var arranged = arrangeLayout(context, R);
	var at = arranged.at;
	var shift = anchoring(R, at);
	var T = context.env.T;
	var canvas = function (p: Point): Point {
		return Geometry.apply(T, Geometry.add(shift, p));
	};
	const vertices = context.childSequence(function () {
		drawOrder(R.graph.written).forEach(function (v) {
			// (only the place is transformed, not the node: \pgftransformreset, then the shift by the transformed place)
			placeVertexNode(context, placedNode(v), Geometry.shift(canvas(at.get(v) ?? Geometry.origin)));
		});
	});
	const arcs = context.childSequence(function () {
		R.arcs.forEach(function (a) {
			a.draw(alongRoute(moveRoute(arranged.routes.get(a) ?? STRAIGHT, canvas)));
		});
	});
	context.emit(arcs.group);
	context.emit(vertices.group);
}

/**
 * The node of a vertex put where its layout places it (PlaceLayout): moved by K, the corners of its range counted in
 * the size of the picture, and followed by what comes after it.
 */
function placeVertexNode(context: DrawingContext, x: LayoutVertexNode, K: Transform): void {
	putAside(context, x.aside, K);
	context.emit(x.group);
	context.addbb(Geometry.apply(K, {x: x.aside.box.x0, y: x.aside.box.y0}));
	context.addbb(Geometry.apply(K, {x: x.aside.box.x1, y: x.aside.box.y1}));
	x.after();
}

/**
 * The to path of an arc along its route r, whose points are on the canvas (PlaceLayout): the elements of the path of
 * the route (RouteToPath), its points brought from the canvas by the inverse of the transformation where it is drawn.
 */
function alongRoute(r: Route): ToPath {
	return function (context) {
		pathElements(context, List.fromArray(routeToPath(r, Geometry.inverse(context.env.T))));
	};
}

/**
 * RouteToPath(r, M): the elements of the to path of an arc along its route r, its points brought by M: a line, or a
 * curve with the controls of the step, to each point that it goes through, then the last step to the target
 * (\tikztotarget), and the nodes of the edge (\tikztonodes), as TikZ draws the arc with to path={<route> \tikztonodes}
 * (tikzlibrarygraphdrawing.code.tex 125-127; BindingToPGF.lua 186-244 writes the route as -- and .. controls ..). The
 * ends are cut at the borders of the nodes as on any path to a node (TikZ cuts the route at the nodes before: cutEdges,
 * LayoutPipeline.lua 1111-1173).
 */
/** @spec RouteToPath */
export function routeToPath(r: Route, M: Transform): AST.PathElemType[] {
	var coord = function (p: Point): AST.CoordExpr {
		return AST.pointCoord(Geometry.apply(M, p));
	};
	var step = function (s: RouteEnd, to: AST.CoordExprType): AST.PathElemType {
		if (s.controls === undefined) {
			return new AST.Path.Line(new AST.Path.ToPoint(List.empty, to));
		}
		var end = new AST.Path.ToPoint(List.empty, new AST.Target(to));
		var controls = new AST.Path.CurveControls(new Option.Some(coord(s.controls[1])), new AST.ParsedPart(end));
		return new AST.Path.Curve(new AST.Path.CurveRest(coord(s.controls[0]), new AST.ParsedPart(controls)));
	};
	// (the target and the nodes of the edge, as the to path of TikZJax writes them: -- (\tikztotarget) \tikztonodes)
	var target = Code.read(TikzParser.coordExpr, constantSpan("(\\tikztotarget)"));
	var nodes = Code.pathValue("\\tikztonodes").elems.toArray();
	return r.through
		.map(function (s) {
			return step(s, coord(s.to));
		})
		.concat([step(r.last, target)], nodes);
}

/**
 * DrawOrder(W): the vertices W in the order written, each subgraph node before the first vertex of its subgraph, so that
 * it is behind its subgraph (section 38, issue-graph-layout). A vertex is taken once, when it is first reached: a
 * subgraph node written again in its subgraph is in it (addToVertexOptions, InterfaceToDisplay.lua 428-443).
 */
/** @spec DrawOrder */
function drawOrder(W: LayoutVertex[]): LayoutVertex[] {
	var order: LayoutVertex[] = [];
	var reached = new Set<LayoutVertex>();
	var put = function (v: LayoutVertex): void {
		if (reached.has(v)) {
			return;
		}
		reached.add(v);
		W.forEach(function (s) {
			if (s.subgraph !== undefined && s.subgraph.vertices.indexOf(v) >= 0) {
				put(s);
			}
		});
		order.push(v);
	};
	W.forEach(put);
	return order;
}

/**
 * The places of the vertices arranged by a layout and the routes of its arcs, in its coordinates, and its place in the
 * order of the vertices.
 */
interface Arrangement {
	at: Map<LayoutVertex, Point>;
	routes: Map<LayoutArc, Route>;
	index: number;
}

/** MoveArrangement(A, o): the arrangement A moved by o, its places and its routes together. */
function moveArrangement(A: Arrangement, o: Point): Arrangement {
	var by = function (p: Point): Point {
		return Geometry.add(p, o);
	};
	return {
		at: new Map(
			[...A.at].map(function ([v, p]) {
				return [v, by(p)];
			})
		),
		routes: new Map(
			[...A.routes].map(function ([a, r]) {
				return [a, moveRoute(r, by)];
			})
		),
		index: A.index
	};
}

/**
 * ArrangeLayout(L): the places of the vertices of the layout L (Sublayouts.lua 189-497): its sublayouts arranged first
 * and those that share a vertex put together (MergeArrangements); the subgraph nodes of L whose subgraph is in one of
 * those made around it (MakeSubgraphNode; the last written first, so that a subgraph node in another is made first);
 * each of those that has a vertex of L made one box, a vertex of the layout of the range of its vertices; the algorithm
 * run on the vertices of L that are not in the boxes, and the boxes, in the order where they were written (a box where
 * its first sublayout starts), without the subgraph nodes not made yet and their arcs; the boxes opened again (their
 * vertices moved with them, not turned); and the other subgraph nodes of L made around their subgraphs.
 */
/** @spec ArrangeLayout */
function arrangeLayout(context: DrawingContext, L: LayoutInput): Arrangement {
	var groups = mergeArrangements(
		L.sublayouts.map(function (c) {
			return arrangeLayout(context, c);
		})
	);
	var waiting = L.subgraphs.slice();
	for (var i = waiting.length - 1; i >= 0; i--) {
		const S = waiting[i];
		const g = groups.find(function (x) {
			return S.vertices.every(function (v) {
				return x.at.has(v) || v.subgraph !== undefined;
			});
		});
		if (g !== undefined) {
			makeSubgraphNode(context, S, g.at);
			waiting.splice(i, 1);
		}
	}
	// (the vertices of the algorithm: a vertex, or a box of a group, with its range and its options)
	var items: {
		vertex?: LayoutVertex;
		group?: Arrangement;
		box: Rect;
		options: GraphDrawingOptions | undefined;
		index: number;
	}[] = [];
	var itemOf = new Map<LayoutVertex, number>();
	groups.forEach(function (g) {
		if (
			!L.vertices.some(function (v) {
				return g.at.has(v);
			})
		) {
			return;
		}
		var r = rangeOf(
			[...g.at].flatMap(function ([v, p]) {
				var b = nodeBox(context, v);
				return [Geometry.add(p, {x: b.x0, y: b.y0}), Geometry.add(p, {x: b.x1, y: b.y1})];
			})
		);
		var c = {x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2};
		g.at.forEach(function (_, v) {
			itemOf.set(v, items.length);
		});
		// (a box has no options of its own: Sublayouts.lua 396-410)
		items.push({
			group: moveArrangement(g, Geometry.sub(Geometry.origin, c)),
			box: {x0: r.x0 - c.x, x1: r.x1 - c.x, y0: r.y0 - c.y, y1: r.y1 - c.y},
			options: undefined,
			index: g.index
		});
	});
	L.vertices.forEach(function (v) {
		if (!itemOf.has(v) && v.node !== undefined) {
			itemOf.set(v, items.length);
			items.push({vertex: v, box: nodeBox(context, v), options: v.options, index: v.index});
		}
	});
	var order = items
		.map(function (_, k) {
			return k;
		})
		.sort(function (a, b) {
			return items[a].index - items[b].index;
		});
	var rank = new Map<number, number>();
	order.forEach(function (k, j) {
		rank.set(k, j);
	});
	var input = order.map(function (k) {
		return items[k];
	});
	// (the arcs of the algorithm, each with the arc of L that it is)
	var arcs: LayoutProblem["arcs"] = [];
	var arcOf: LayoutArc[] = [];
	L.arcs.forEach(function (a) {
		var t = itemOf.get(a.tail),
			h = itemOf.get(a.head);
		if (t !== undefined && h !== undefined && t !== h) {
			arcs.push({tail: rank.get(t) as number, head: rank.get(h) as number, kind: a.kind, options: a.options});
			arcOf.push(a);
		}
	});
	var result = runAlgorithm(L, {
		vertices: input.map(function (x) {
			return {box: x.box, options: x.options};
		}),
		arcs: arcs,
		options: L.options
	});
	var at = new Map<LayoutVertex, Point>();
	var routes = new Map<LayoutArc, Route>();
	input.forEach(function (x, j) {
		if (x.vertex !== undefined) {
			at.set(x.vertex, result.at[j]);
		} else {
			// (a box opened again: its vertices and the routes of its arcs moved with it, not turned)
			var opened = moveArrangement(x.group as Arrangement, result.at[j]);
			opened.at.forEach(function (p, v) {
				at.set(v, p);
			});
			opened.routes.forEach(function (r, a) {
				routes.set(a, r);
			});
		}
	});
	arcOf.forEach(function (a, i) {
		var r = result.routes[i];
		if (r !== undefined) {
			routes.set(a, r);
		}
	});
	for (var k = waiting.length - 1; k >= 0; k--) {
		makeSubgraphNode(context, waiting[k], at);
	}
	return {at: at, routes: routes, index: L.index};
}

/**
 * What the algorithm of a layout reads (ALGORITHMS): the vertices, each the range of its node around its origin and its
 * options (⊥ for a box of a sublayout, which has none of its own: Sublayouts.lua 396-410), the arcs between them (the
 * indices of their ends, their kinds and their options), and the options of the layout. An algorithm reads the options
 * at a vertex with OptionsAt.
 */
interface LayoutProblem {
	vertices: {box: Rect; options: GraphDrawingOptions | undefined}[];
	arcs: (LayoutEdge & {options: GraphDrawingOptions})[];
	options: GraphDrawingOptions;
}

/**
 * RunAlgorithm(L, P): the places and the routes that the algorithm of the layout L, declared with its layout key, gives
 * the vertices and the arcs of P (ALGORITHMS), which reads the ranges of the vertices in its frame (InFrame), turned out
 * of that frame to grow as the grow keys say (Orient), both by the orientation of the algorithm. A layout without
 * vertices places none (LayoutPipeline.lua 181-183).
 */
function runAlgorithm(L: LayoutInput, P: LayoutProblem): LayoutResult {
	if (P.vertices.length === 0) {
		return {at: [], routes: []};
	}
	var A = gdAlgorithm(L.key);
	var d = growDirection(P);
	return orient(P, d, A.orientation, ALGORITHMS[A.algorithm](inFrame(P, d, A.orientation)));
}

/**
 * ALGORITHMS: the algorithms of the layouts, by their names in their declarations (GD_DECLARATIONS, which give the
 * orientation of their places): each places the vertices of what it reads (LayoutProblem), and may give routes to its
 * arcs (LayoutResult). An algorithm declared without its procedure is an error of the types.
 */
const ALGORITHMS: {[A in GdAlgorithm]: (P: LayoutProblem) => LayoutResult} = {
	// (the tree gives no routes: ReingoldTilford1981.lua sets no path of an edge)
	tree: function (P) {
		// (the seps of the levels and of the siblings are .333em of the algorithms, whose em is 10pt: Distances.lua
		// 91-138, 209-248, 366-393, InterfaceCore.lua 105-118; TikZJax has no key that sets them)
		var sep = 3.33;
		var nodes: TreeNode[] = P.vertices.map(function (v, i) {
			var o = optionsAt(P, i);
			return {box: v.box, levelDistance: o.levelDistance, siblingDistance: o.siblingDistance};
		});
		var at = treeLayout(nodes, P.arcs, {
			levelPreSep: sep,
			levelPostSep: sep,
			siblingPreSep: sep,
			siblingPostSep: sep
		});
		return {at: at, routes: []};
	}
};

/**
 * Frame(d, k): the frame of an algorithm of the orientation k for the growth d: the direction in which the algorithm
 * grows the layout, 90 degrees for upward and upward swapped, ⊥ for the others (whose direction is known only from
 * their places), and whether the layout is mirrored: the swap of d, turned over for upward swapped (prepareRotateAround,
 * LayoutPipeline.lua 399-403).
 */
/** @spec Frame */
function frame(d: LayoutGrowth, k: Orientation): {up: number | undefined; swap: boolean} {
	var upward = k === "upward" || k === "upward swapped";
	return {up: upward ? 90 : undefined, swap: d.swap !== (k === "upward swapped")};
}

/**
 * OptionsAt(P, i): the options that an algorithm reads at the vertex i of P: those of the vertex, or those of the layout
 * at a box, which has none (lib.lookup_option, lib.lua 265-277).
 */
/** @spec OptionsAt */
function optionsAt(P: LayoutProblem, i: number): GraphDrawingOptions {
	return P.vertices[i].options ?? P.options;
}

/**
 * InFrame(P, d, k): P with the range of each vertex in the frame of the algorithm of the orientation k (Frame): the range
 * turned by d.angle less the direction in which the algorithm grows the layout, and mirrored across when the layout is
 * (prepareBoundingBoxes, LayoutPipeline.lua 462-500: the corners of the range, as the corners of the path of a
 * rectangle). For an algorithm without that direction, it is that from the first vertex to another before the
 * algorithm runs, when all the vertices are at the origin, 0 (atan2 of 0, 0: prepareRotateAround, 405-428; Vertex.lua
 * 181).
 */
/** @spec InFrame */
export function inFrame(P: LayoutProblem, d: LayoutGrowth, k: Orientation): LayoutProblem {
	var f = frame(d, k);
	var angle = ((d.angle - (f.up ?? 0)) * Math.PI) / 180;
	var c = Math.cos(angle),
		s = Math.sin(angle);
	return {
		vertices: P.vertices.map(function (v) {
			var b = v.box;
			var corners = [
				{x: b.x0, y: b.y0},
				{x: b.x1, y: b.y0},
				{x: b.x0, y: b.y1},
				{x: b.x1, y: b.y1}
			];
			var xs = corners.map(function (q) {
				return q.x * c + q.y * s;
			});
			var ys = corners.map(function (q) {
				return -q.x * s + q.y * c;
			});
			var pre = Math.min(...xs),
				post = Math.max(...xs);
			return {
				box: {x0: f.swap ? -post : pre, x1: f.swap ? -pre : post, y0: Math.min(...ys), y1: Math.max(...ys)},
				options: v.options
			};
		}),
		arcs: P.arcs,
		options: P.options
	};
}

/** The range of the node of a vertex around its place: the anchors west, east, south and north. */
function nodeBox(context: DrawingContext, v: LayoutVertex): Rect {
	var N = placedNode(v).ref.node;
	var at = function (a: CompassName): Point {
		return nodeAnchor(context, N, Anchor.named(a));
	};
	return {x0: at("west").x, x1: at("east").x, y0: at("south").y, y1: at("north").y};
}

/**
 * MergeArrangements(P): the arrangements P of the sublayouts of a layout put together, in their order: the first of
 * those left starts a group, and each other that shares a vertex with the group joins it, moved so that the first
 * vertex that it shares is where the group has it; a vertex keeps its first place (Sublayouts.lua 205-299). A group
 * has the place of its first sublayout in the order of the vertices.
 */
/** @spec MergeArrangements */
export function mergeArrangements(P: Arrangement[]): Arrangement[] {
	var groups: Arrangement[] = [];
	var left = P.slice();
	while (left.length > 0) {
		var first = left.shift() as Arrangement;
		var group: Arrangement = {at: new Map(first.at), routes: new Map(first.routes), index: first.index};
		var joined = true;
		while (joined) {
			joined = false;
			for (var i = 0; i < left.length; i++) {
				const Q = left[i];
				const shared = [...Q.at.keys()].find(function (v) {
					return group.at.has(v);
				});
				if (shared !== undefined) {
					const moved = moveArrangement(Q, Geometry.sub(group.at.get(shared) as Point, Q.at.get(shared) as Point));
					// (a vertex and the route of an arc keep their first places)
					moved.at.forEach(function (p, v) {
						if (!group.at.has(v)) {
							group.at.set(v, p);
						}
					});
					moved.routes.forEach(function (r, a) {
						if (!group.routes.has(a)) {
							group.routes.set(a, r);
						}
					});
					left.splice(i, 1);
					joined = true;
					break;
				}
			}
		}
		groups.push(group);
	}
	return groups;
}

/**
 * MakeSubgraphNode(S, at): the node of the subgraph S made around the range of the nodes of its vertices at their
 * places at (create_subgraph_node, Sublayouts.lua 100-147), its base at the middle of the range; an empty subgraph is an
 * error.
 */
/** @spec MakeSubgraphNode */
function makeSubgraphNode(context: DrawingContext, S: LayoutSubgraph, at: Map<LayoutVertex, Point>): void {
	var corners = S.vertices.flatMap(function (v) {
		var p = at.get(v);
		if (p === undefined) {
			return [];
		}
		var b = nodeBox(context, v);
		return [Geometry.add(p, {x: b.x0, y: b.y0}), Geometry.add(p, {x: b.x1, y: b.y1})];
	});
	if (corners.length === 0) {
		throw error("a subgraph node needs a node inside");
	}
	var r = rangeOf(corners);
	S.make({w: r.x1 - r.x0, h: r.y1 - r.y0});
	at.set(S.vertex, {x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2});
}

/**
 * GrowDirection(P): the direction in which a layout grows, from the parameters grow and grow' at the vertices of P and
 * at the layout, and the vertex from which it grows: the grow of the first vertex with grow and that vertex, else the
 * grow of the layout, else the same with grow', else down; with the children counterclockwise for grow and down, and
 * clockwise for grow' (prepareRotateAround, LayoutPipeline.lua 373-395: a vertex keeps the grow of the graph too, so
 * that the option of the graph is that of its first vertex; a box of a sublayout has no options, and the grow of the
 * graph counts). A vertex with both grow and grow' grows as grow says.
 */
/** @spec GrowDirection */
function growDirection(P: LayoutProblem): LayoutGrowth {
	var found = function (item: "grow" | "growPrime", swap: boolean): LayoutGrowth | undefined {
		var i = P.vertices.findIndex(function (v) {
			return v.options?.[item] !== undefined;
		});
		var angle = i >= 0 ? P.vertices[i].options?.[item] : P.options[item];
		return angle !== undefined ? {angle: angle, swap: swap, from: Math.max(i, 0)} : undefined;
	};
	return found("grow", true) ?? found("growPrime", false) ?? {angle: -90, swap: true, from: 0};
}

/** The growth of a layout (GrowDirection): its direction, and the index of the vertex from which it grows. */
interface LayoutGrowth extends GrowDirection {
	from: number;
}

/**
 * Orient(P, d, k, Q): the places of the vertices of P and the routes of its arcs that an algorithm gives, Q, turned
 * from the frame of the algorithm of the orientation k (Frame), the routes as the places (the point cloud of the arcs
 * in rotateGraphAround, LayoutPipeline.lua 519-546). A layout of one vertex is not turned. When two vertices have desired
 * places, the layout is turned so that the second of them is in the direction from the first to which their desired
 * places point (not mirrored); else the places of fixed are not turned; else the layout is turned from the direction in
 * which the algorithm grows it to the direction d, and mirrored when it is. Without that direction, it is that from the
 * vertex d.from to the head of its first arc that is no loop, else to the first vertex, or the second when d.from is
 * the first (LayoutPipeline.lua 399-428, 519-546, 586-680).
 */
/** @spec Orient */
export function orient(P: LayoutProblem, d: LayoutGrowth, k: Orientation, Q: LayoutResult): LayoutResult {
	var G = Geometry;
	var places = Q.at;
	if (places.length < 2) {
		return Q;
	}
	var desired = P.vertices.map(function (v) {
		return v.options?.desiredAt;
	});
	var desiring = desired
		.map(function (x, i) {
			return x !== undefined ? i : -1;
		})
		.filter(function (i) {
			return i >= 0;
		});
	var turn: Transform;
	if (desiring.length >= 2) {
		var a = places[desiring[0]],
			b = places[desiring[1]];
		var da = desired[desiring[0]] as Point,
			db = desired[desiring[1]] as Point;
		// (the angles of the directions are numbers of Lua: atan2 of numbers, 0 for the zero direction)
		turn = G.rotate(TikzUtil.numberAtan2(db.y - da.y, db.x - da.x) - TikzUtil.numberAtan2(b.y - a.y, b.x - a.x));
	} else if (k === "fixed") {
		return Q;
	} else {
		var f = frame(d, k);
		var arc = P.arcs.find(function (x) {
			return x.tail === d.from && x.head !== d.from;
		});
		var p = places[d.from],
			q = places[arc !== undefined ? arc.head : d.from === 0 ? 1 : 0];
		var up = f.up ?? TikzUtil.numberAtan2(q.y - p.y, q.x - p.x);
		turn = G.composeAll(G.rotate(d.angle), f.swap ? G.scale(1, -1) : G.identity, G.rotate(-up));
	}
	var turned = function (p: Point): Point {
		return G.apply(turn, p);
	};
	return {
		at: places.map(turned),
		routes: Q.routes.map(function (r) {
			return r === undefined ? undefined : moveRoute(r, turned);
		})
	};
}

/**
 * Anchoring(R, at): the shift of the places at of the vertices of the outermost layout R that puts its anchor vertex
 * where it goes: the first vertex written with a desired place, at that place; else the first vertex written that is
 * not a subgraph node, at the anchor at of R (LayoutPipeline.lua 323-349, Anchoring.lua; TikZ takes the first vertex
 * of the vertices of the sublayouts opened, and anchor node and anchor here are not supported yet: section 38,
 * issue-graph-layout).
 */
/** @spec Anchoring */
function anchoring(R: LayoutInput, at: Map<LayoutVertex, Point>): Point {
	var W = R.graph.written.filter(function (v) {
		return at.has(v);
	});
	var desired = W.find(function (v) {
		return v.options.desiredAt !== undefined;
	});
	if (desired !== undefined) {
		return Geometry.sub(desired.options.desiredAt as Point, at.get(desired) as Point);
	}
	var first = W.find(function (v) {
		return v.subgraph === undefined;
	});
	var a = R.options.anchorAt;
	return first === undefined ? a : Geometry.sub(a, at.get(first) as Point);
}

// ======== the keys of graph drawing

/**
 * The layout key key (tree layout): the start of a layout of its algorithm in the codes of the start of the scope
 * (LayoutScope), and its end in those of the end (the request callback of graph drawing, tikzlibrarygraphdrawing.code.tex 39-63).
 */
function layoutKey(key: GdLayoutName): KeyEffectOf<"/graph drawing/tree layout"> {
	return function (c) {
		addScopeHooks(c, function (hc, rest) {
			layoutScope(hc, key, rest);
		});
	};
}

// GraphDrawingKeys: the effect of each key of graph drawing (GD_DECLARATIONS), a key of /graph drawing/ and of
// /tikz/graphs/: a layout key starts a layout of its algorithm (layoutKey), a parameter sets its item of Λ.gd
// (the key of its item of GD_TABLE: SetTableValue). Each is forwarded from /tikz/ too (pgflibrarygraphdrawing.code.tex 45-59,
// tikzlibrarygraphdrawing.code.tex 69-71): .forward to makes a key that is not there, and adds the key of graph
// drawing after the code of a key that is (pgfkeys.code.tex 951-953), so that the keys of the trees of /tikz/ keep
// their own effects and set the parameter too (GdForwarded).
GD_NAMES.forEach(function (n) {
	// (the rows of the three paths of a key have the same rule: the table of the values of the keys)
	var effect = (isGdParameter(n) ? GD_TABLE.key(TikzUtil.tableItem(n)) : layoutKey(n)) as KeyEffect<unknown>;
	Keys.define(`/graph drawing/${n}`, effect);
	Keys.define(`/tikz/graphs/${n}`, effect);
	if (TikzParser.gdForwarded().includes(n)) {
		Keys.forwardTo(`/tikz/${n}`, `/graph drawing/${n}`);
	} else {
		Keys.define(`/tikz/${n}`, effect);
	}
});
// (the anchors of the lines of the trees set those of the arcs of a layout too, .forward to of
// tikzlibrarygraphdrawing.code.tex 108-111)
Keys.forwardTo("/tikz/parent anchor", "/graph drawing/tail anchor");
Keys.forwardTo("/tikz/child anchor", "/graph drawing/head anchor");

// (the side of the text of the subgraph nodes and the keys of its paragraph, and the space between it and the subgraph:
// subgraph text top, bottom and none define the contents of the subgraph nodes, and subgraph text sep is a value of its
// own, tikzlibrarygraphdrawing.code.tex 185-190, 248)
Keys.define("/tikz/subgraph text top", function (c, v) {
	c.env.subgraphText = {...c.env.subgraphText, side: "top", keys: v};
});
Keys.define("/tikz/subgraph text bottom", function (c, v) {
	c.env.subgraphText = {...c.env.subgraphText, side: "bottom", keys: v};
});
Keys.define("/tikz/subgraph text none", function (c) {
	c.env.subgraphText = {...c.env.subgraphText, side: "none", keys: undefined};
});
Keys.define("/tikz/subgraph text sep", function (c, v) {
	c.env.subgraphText = {...c.env.subgraphText, sep: v};
});
