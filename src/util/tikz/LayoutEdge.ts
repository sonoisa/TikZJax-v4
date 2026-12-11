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

/**
 * @fileoverview The edges that an algorithm of graph drawing reads (section 34 of docs/tikz_language_specification.html:
 * the arcs of the input P of RunAlgorithm, the edges of TreeLayout): the indices of their ends and their kinds.
 * ArrangeLayout (eval/lib/GraphDrawing.ts) makes them from the arcs deposited in a layout (LayoutArc), and each
 * algorithm (TreeLayout) reads them. The kind is that of the edge of the graph (Edge), which only a layout uses.
 */

/** The kinds of the edges that a layout takes (-!- makes no edge). */
export type LayoutEdgeKind = "->" | "<-" | "--" | "<->";

/** An edge of a layout: the indices of its nodes, as written (tail, head), and its kind. */
export interface LayoutEdge {
	tail: number;
	head: number;
	kind: LayoutEdgeKind;
}
