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
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/trees/ReingoldTilford1981.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/trees/SpanningTreeComputation.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/layered.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/model/Arc.lua
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from Lua to TypeScript for MathJax; the behavior of the tree layout (the spanning tree by the
 *    priorities of the edges, the Reingold-Tilford positions, the layers by their baselines, the distances of each
 *    node), written as one function from the nodes (their sizes and distances) and the edges to the places of the
 *    nodes in the frame in which the tree grows up.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The tree layout of graph drawing (section 34 of docs/tikz_language_specification.html, TreeLayout): where the nodes
// of a connected graph go, given their sizes around their origins and the edges between them. The layout knows nothing
// of TikZ: the evaluation gives it the numbers and puts the nodes where it says.

import {error} from "../../core/tikz/TikzError.js";
import type {Point, Rect} from "./Geometry.js";
import type {LayoutEdge, LayoutEdgeKind} from "./LayoutEdge.js";

/**
 * A node of the tree layout (pt): its range around its origin in the frame in which the tree grows up (x across the
 * growth, from the first sibling to the last; y along it), and its own level distance and sibling distance (the options
 * of a vertex, lib.lookup_option of layered.lua 38-58, 86-150).
 */
export interface TreeNode {
	box: Rect;
	levelDistance: number;
	siblingDistance: number;
}

/** The parameters of the tree layout (pt): the seps of the levels and of the siblings. */
export interface TreeParameters {
	levelPreSep: number;
	levelPostSep: number;
	siblingPreSep: number;
	siblingPostSep: number;
}

/**
 * The priorities of going along an edge from one node to another in the spanning tree, by the kind of the edge: the
 * smaller, the sooner (span priority and span priority reversed, SpanningTreeComputation.lua 272-397; Arc.lua 409-445).
 */
const ALONG: Record<LayoutEdgeKind, number> = {"->": 3, "<-": 8, "--": 5, "<->": 5};
const AGAINST: Record<LayoutEdgeKind, number> = {"->": 9, "<-": 7, "--": 5, "<->": 5};

/**
 * TreeLayout(nodes, edges, p): the places of the nodes (their origins), relative to the first node, which is the root,
 * in the frame in which the tree grows up (the y axis), in which the ranges of the nodes are given. The graph must be
 * connected (one tree).
 */
export function treeLayout(nodes: TreeNode[], edges: LayoutEdge[], p: TreeParameters): Point[] {
	var n = nodes.length;
	if (n === 0) {
		// (a layout without nodes places nothing)
		return [];
	}
	var children = spanningTree(n, edges);
	var x: number[] = new Array<number>(n).fill(0);
	var depth: number[] = new Array<number>(n).fill(0);
	var below: number[][] = [];
	measure(0, 1);
	place(0);
	var y = layerHeights(depth, nodes, p);
	// (the layout grows up from the root; the evaluation turns it afterwards, as every layout: Orient)
	return x.map(function (xi, i) {
		return {x: xi - x[0], y: y[i] - y[0]};
	});

	// (the depth of each node, the root at 1, and the nodes of each subtree, its root first)
	function measure(v: number, d: number): void {
		depth[v] = d;
		below[v] = [v];
		children[v].forEach(function (c) {
			measure(c, d + 1);
			below[v] = below[v].concat(below[c]);
		});
	}

	// (the subtrees of the children of v, each moved right of those before it by the least shift that keeps the ideal
	// distance of the siblings on every level that they share, the rightmost node n1 of those before on that level and
	// the leftmost node n2 of the next; v in the middle of its first and last children: ReingoldTilford1981.lua 121-208)
	function place(v: number): void {
		x[v] = 0;
		var cs = children[v];
		if (cs.length === 0) {
			return;
		}
		cs.forEach(place);
		var right = new Map<number, number>();
		for (var i = 0; i < cs.length - 1; i++) {
			below[cs[i]].forEach(function (d) {
				var r = right.get(depth[d]);
				if (r === undefined || x[r] < x[d]) right.set(depth[d], d);
			});
			var left = new Map<number, number>();
			below[cs[i + 1]].forEach(function (d) {
				var l = left.get(depth[d]);
				if (l === undefined || x[l] > x[d]) left.set(depth[d], d);
			});
			var shift = -Infinity;
			left.forEach(function (n2, level) {
				var n1 = right.get(level);
				if (n1 !== undefined) {
					shift = Math.max(shift, siblingDistance(nodes[n1], nodes[n2], p) + x[n1] - x[n2]);
				}
			});
			below[cs[i + 1]].forEach(function (d) {
				x[d] += shift;
			});
		}
		x[v] = (x[cs[0]] + x[cs[cs.length - 1]]) / 2;
	}
}

/**
 * The ideal distance of two siblings next to each other, the node n1 on the left and the node n2 on the right: the
 * sibling distance of n1, or more, so that their borders are the seps apart (layered.lua 38-58).
 */
function siblingDistance(n1: TreeNode, n2: TreeNode, p: TreeParameters): number {
	return Math.max(n1.siblingDistance, p.siblingPostSep + p.siblingPreSep + n1.box.x1 - n2.box.x0);
}

/**
 * The heights of the levels: the first at 0, each next one the baseline distance above the one before it, the largest
 * level distance of the nodes of the level before, or more, so that the borders of the nodes of the two levels are the
 * seps apart (layered.lua 86-150).
 */
function layerHeights(depth: number[], nodes: TreeNode[], p: TreeParameters): number[] {
	var levels = Math.max(...depth);
	var post: number[] = [],
		pre: number[] = [],
		distance: number[] = [];
	depth.forEach(function (d, v) {
		post[d] = Math.max(post[d] ?? -Infinity, nodes[v].box.y1);
		pre[d] = Math.min(pre[d] ?? Infinity, nodes[v].box.y0);
		distance[d] = Math.max(distance[d] ?? -Infinity, nodes[v].levelDistance);
	});
	var height: number[] = [0, 0];
	for (var d = 2; d <= levels; d++) {
		height[d] = height[d - 1] + Math.max(distance[d - 1], p.levelPostSep + p.levelPreSep + post[d - 1] - pre[d]);
	}
	return depth.map(function (d) {
		return height[d];
	});
}

/**
 * The spanning tree from the first node: the nodes are taken first by the priority of the edge that reaches them, then
 * in the order they are reached; the first edge that reaches a node makes it a child (SpanningTreeComputation.lua
 * 475-547). The children of each node are in the order of their edges (559). A graph that the edges do not join is an
 * error: TikZJax does not yet place its parts next to each other (TODO.md).
 */
function spanningTree(n: number, edges: LayoutEdge[]): number[][] {
	// (the neighbors of each node in the order of the edges, with the priority of going to each, and the first edge)
	var neighbors: {v: number; priority: number; order: number}[][] = [];
	for (var i = 0; i < n; i++) neighbors[i] = [];
	edges.forEach(function (e, k) {
		if (e.tail === e.head) return;
		var go = function (u: number, v: number, priority: number): void {
			var a = neighbors[u].find(function (x) {
				return x.v === v;
			});
			if (a === undefined) {
				neighbors[u].push({v: v, priority: priority, order: k});
			} else {
				a.priority = Math.min(a.priority, priority);
			}
		};
		go(e.tail, e.head, ALONG[e.kind]);
		go(e.head, e.tail, AGAINST[e.kind]);
	});
	var parent: (number | undefined)[] = new Array<number | undefined>(n).fill(undefined);
	var order: number[] = new Array<number>(n).fill(0);
	var marked: boolean[] = new Array<boolean>(n).fill(false);
	// (a queue of each priority, 1 the first; the root is in the first)
	var queues: {v: number; from: number | undefined; order: number}[][] = [];
	for (var q = 0; q <= 10; q++) queues[q] = [];
	queues[1].push({v: 0, from: undefined, order: 0});
	for (;;) {
		var queue = queues.find(function (x) {
			return x.length > 0;
		});
		var t = queue === undefined ? undefined : queue.shift();
		if (t === undefined) break;
		if (marked[t.v]) continue;
		marked[t.v] = true;
		parent[t.v] = t.from;
		order[t.v] = t.order;
		// (the neighbors are queued from the last, as the spanning tree of breadth first does: 529-544)
		for (var j = neighbors[t.v].length - 1; j >= 0; j--) {
			var a = neighbors[t.v][j];
			if (!marked[a.v]) {
				queues[a.priority].push({v: a.v, from: t.v, order: a.order});
			}
		}
	}
	if (
		marked.some(function (m) {
			return !m;
		})
	) {
		throw error(
			"the graph of a tree layout is not connected (TikZJax does not yet place the parts of a graph next to each other)"
		);
	}
	var children: number[][] = [];
	for (var v = 0; v < n; v++) children[v] = [];
	for (var w = 1; w < n; w++) children[parent[w] as number].push(w);
	children.forEach(function (cs) {
		cs.sort(function (a, b) {
			return order[a] - order[b];
		});
	});
	return children;
}
