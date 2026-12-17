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
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/interface/InterfaceToAlgorithms.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/interface/InterfaceCore.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/LayoutPipeline.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/trees/ReingoldTilford1981.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/Distances.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/Orientation.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/Anchoring.lua
 *    tex/generic/pgf/graphdrawing/lua/pgf/gd/control/NodeAnchors.lua
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from Lua to TypeScript for MathJax; the declarations of the keys of graph drawing that TikZJax has
 *    (their names, the types and the initial values of the parameters, the algorithms with their orientations),
 *    written as one table that the grammar and the evaluation both read.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The declarations of the keys of graph drawing (section 34 of docs/tikz_language_specification.html,
// GraphDrawingKeys): one row for each key, as graph drawing declares each key once (declare, InterfaceToAlgorithms.lua
// 723-760), whose type tells its kind: a row of the type algorithm is a layout key, with its algorithm, and a row of
// another type a parameter of that type. The grammar makes the rows of the keys from it (TikzParser: the value rule of
// each type), and the evaluation the values of the parameters and the layouts (eval/lib/GraphDrawing.ts: the
// conversion of each type, the algorithms).

/**
 * The orientation of the places of an algorithm, its postconditions (LayoutPipeline.lua 49-65, 399-428): upward, it
 * grows the layout up (upward_oriented); upward swapped, up and mirrored (upward_oriented_swapped); fixed, its places
 * are not turned (fixed); free, it grows the layout in no given direction (no postcondition: the spring layouts).
 */
export type Orientation = "upward" | "upward swapped" | "fixed" | "free";

/**
 * The types of the parameters of graph drawing (the types of declare, InterfaceCore.lua 159-186): a length, a
 * direction (a direction name or an angle), a coordinate, and a coordinate of the canvas; and an anchor, which graph
 * drawing declares as a string whose text is the name of an anchor or an angle (NodeAnchors.lua 45-93).
 */
export type GdType = "length" | "direction" | "coordinate" | "canvas coordinate" | "anchor";

/**
 * A declaration: a layout key, with its algorithm and the orientation of its places, or a parameter, with its type and
 * its initial value as written (none: the parameter has no value until a key sets it).
 */
type GdDeclaration =
	| {type: "algorithm"; algorithm: string; orientation: Orientation}
	| {type: GdType; initial: string | undefined};

/** GD_DECLARATIONS: the keys of graph drawing that TikZJax has, by their names. */
export const GD_DECLARATIONS = {
	"tree layout": {type: "algorithm", algorithm: "tree", orientation: "upward"}, // (ReingoldTilford1981.lua 27-38)
	"level distance": {type: "length", initial: "1cm"}, // (Distances.lua 166-169)
	"sibling distance": {type: "length", initial: "1cm"}, // (Distances.lua 310-313)
	"grow": {type: "direction", initial: undefined}, // (Orientation.lua 307-309)
	"grow'": {type: "direction", initial: undefined}, // (Orientation.lua 386-388)
	"desired at": {type: "coordinate", initial: undefined}, // (Anchoring.lua 68-70)
	"anchor at": {type: "canvas coordinate", initial: "(0pt,0pt)"}, // (Anchoring.lua 83-86)
	// (the initial value of both is the empty string, no anchor: NodeAnchors.lua 45-48, 87-90)
	"tail anchor": {type: "anchor", initial: undefined},
	"head anchor": {type: "anchor", initial: undefined}
} as const satisfies Record<string, GdDeclaration>;

type Declarations = typeof GD_DECLARATIONS;

/** The name of a key of graph drawing. */
export type GdName = keyof Declarations;

/** The kind of the key of the name N: algorithm for a layout key, else the type of its parameter. */
export type GdKind<N extends GdName> = Declarations[N]["type"];

/** The name of a layout key. */
export type GdLayoutName = {[N in GdName]: GdKind<N> extends "algorithm" ? N : never}[GdName];

/** The name of a parameter. */
export type GdParameterName = Exclude<GdName, GdLayoutName>;

/** The name of an algorithm. */
export type GdAlgorithm = Declarations[GdLayoutName]["algorithm"];

/** The type of the parameter of the name N. */
export type GdTypeOf<N extends GdParameterName> = Declarations[N]["type"];

/** The names of the keys of graph drawing, in the order of their declarations. */
export const GD_NAMES = Object.keys(GD_DECLARATIONS) as GdName[];

/** Whether the key of the name n is a parameter (not a layout key). */
export function isGdParameter(n: GdName): n is GdParameterName {
	return gdKind(n) !== "algorithm";
}

/** An initial value as written in the declarations: a constant of TikZJax, typed as the literal that it is. */
export type GdInitial = {
	[N in GdName]: Declarations[N] extends {initial: infer I extends string} ? I : never;
}[GdName];

/** The initial value of the parameter of the name n as written (none for one without it, and for a layout key). */
export function gdInitial(n: GdName): GdInitial | undefined {
	var d: Declarations[GdName] = GD_DECLARATIONS[n];
	return d.type === "algorithm" ? undefined : d.initial;
}

/** The algorithm of the layout key of the name n, and the orientation of its places. */
export function gdAlgorithm(n: GdLayoutName): {algorithm: GdAlgorithm; orientation: Orientation} {
	return GD_DECLARATIONS[n];
}

/** GdKind(n): the kind of the key of the name n. */
export function gdKind<N extends GdName>(n: N): GdKind<N> {
	return GD_DECLARATIONS[n].type;
}
