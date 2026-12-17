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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryfolding.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Nico Van Cleemput
 *    (tikzlibraryfolding.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the places of the sides of the polygons and the nets of the 16
 *    pics of the library, written as data.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The nets of paper of the library folding (section 35 of docs/tikz_language_specification.html, the nets of paper):
// the places of the polygons, each a translation in units of the length of a side, a rotation and a slant, and the tree
// of the polygons of the net of each pic, which FoldNet makes into statements.

/** The polygons of the nets. */
export type FoldShape =
	| "triangle"
	| "square"
	| "rhombus right"
	| "rhombus left"
	| "golden rhombus right"
	| "golden rhombus left"
	| "pentagon"
	| "hexagon"
	| "octagon";

/**
 * A place of a polygon: the scope of the face (the first) or of a side, a translation (x, y) in units of the length of a
 * side, then a rotation (degrees) and a slant of x, where TikZ writes them.
 */
export interface FoldPlace {
	readonly shift: readonly [number, number] | undefined;
	readonly rotate: number | undefined;
	readonly xslant: number | undefined;
}

/** A side of a polygon: a fold, a cut, an ear, an ear with an angle on the left or on the right, or a polygon. */
export type FoldSide =
	| {readonly kind: "fold"}
	| {readonly kind: "cut"}
	| {readonly kind: "ear"}
	| {readonly kind: "ear left" | "ear right"; readonly angle: number}
	| FoldPolygon;

/** The face of a polygon: the number of the face whose code it runs, in a scope rotated by turn (none: 0). */
export interface FoldFace {
	readonly face: number;
	readonly turn: number;
}

/** A polygon of a net: its shape, its face and its sides, in the order of the places after the face. */
export interface FoldPolygon {
	readonly kind: "polygon";
	readonly shape: FoldShape;
	readonly face: FoldFace;
	readonly sides: readonly FoldSide[];
}

// (the steps of a translation in units of the length: along x, along y, and the polar step (a:f))
type Step = readonly [number, number];
const xs = (f: number): Step => [f, 0];
const ys = (f: number): Step => [0, f];
const polar = (a: number, f: number = 1): Step => [f * Math.cos((a * Math.PI) / 180), f * Math.sin((a * Math.PI) / 180)];

/** The place of the translation by the steps, then the rotation and the slant. */
function at(steps: Step[], rotate?: number, xslant?: number): FoldPlace {
	return {
		shift: steps.length === 0 ? undefined : [steps.reduce((s, p) => s + p[0], 0), steps.reduce((s, p) => s + p[1], 0)],
		rotate: rotate,
		xslant: xslant
	};
}

/**
 * FOLD_PLACES: the places of each polygon, the face first, then the sides (tikzlibraryfolding.code.tex 26-219: the
 * scopes of \tikz@lib@fold@triangle, square, squarerhombusr, squarerhombusl, goldenrhombusr, goldenrhombusl, pentagon,
 * hexagon and octagon).
 */
export const FOLD_PLACES: {readonly [S in FoldShape]: readonly FoldPlace[]} = {
	"triangle": [at([xs(0.5), ys(0.28868)]), at([polar(60)], -60), at([xs(1)], 180), at([], 60)],
	"square": [at([xs(0.5), ys(0.5)]), at([ys(1)]), at([xs(1), ys(1)], -90), at([xs(1)], 180), at([], 90)],
	"rhombus right": [
		at([xs(0.63), ys(0.4755)], undefined, 0.34),
		at([polar(70.529)]),
		at([polar(35.264, 1.63299)], -109.471),
		at([xs(1)], 180),
		at([], 70.529)
	],
	"rhombus left": [
		at([xs(0.33), ys(0.4755)], undefined, -0.34),
		at([polar(109.471)]),
		at([polar(54.736, 1.1547)], -70.529),
		at([xs(1)], 180),
		at([], 109.471)
	],
	"golden rhombus right": [
		at([xs(0.724), ys(0.447)], undefined, 0.447),
		at([polar(63.435)]),
		at([polar(31.717, 1.701)], -116.565),
		at([xs(1)], 180),
		at([], 63.435)
	],
	"golden rhombus left": [
		at([xs(0.276), ys(0.447)], undefined, -0.447),
		at([polar(116.565)]),
		at([polar(58.283, 1.051)], -63.435),
		at([xs(1)], 180),
		at([], 116.565)
	],
	"pentagon": [
		at([xs(0.5), ys(0.68819)]),
		at([polar(108), polar(36)], -36),
		at([xs(1), polar(72)], -108),
		at([xs(1)], 180),
		at([], 108),
		at([polar(108)], 36)
	],
	"hexagon": [
		at([polar(60)]),
		at([polar(120), polar(60)]),
		at([polar(120), polar(60), xs(1)], -60),
		at([xs(1), polar(60)], -120),
		at([xs(1)], 180),
		at([], 120),
		at([polar(120)], 60)
	],
	"octagon": [
		at([xs(0.5), ys(1.20711)]),
		at([ys(2.41421)]),
		at([xs(1), ys(2.41421)], -45),
		at([xs(1.70711), ys(1.70711)], -90),
		at([xs(1.70711), ys(0.70711)], -135),
		at([xs(1)], 180),
		at([], 135),
		at([xs(-0.70711), ys(0.70711)], 90),
		at([xs(-0.70711), ys(1.70711)], 45)
	]
};

// (the sides of the nets: the paths of a fold, a cut, an ear and an ear with an angle on the left or on the right,
// \tikz@lib@fold@path, \tikz@lib@fold@cut@path, \tikz@lib@fold@ear@path, \tikz@lib@fold@ear@custom@left@path and
// \tikz@lib@fold@ear@custom@right@path, 295-308)
const F: FoldSide = {kind: "fold"},
	C: FoldSide = {kind: "cut"},
	E: FoldSide = {kind: "ear"};
const earL = (a: number): FoldSide => ({kind: "ear left", angle: a});
const earR = (a: number): FoldSide => ({kind: "ear right", angle: a});

/** The polygon of the shape with the face of the number n, not turned, and its sides. */
function polygonOf(shape: FoldShape, n: number, sides: FoldSide[]): FoldPolygon {
	return {kind: "polygon", shape: shape, face: {face: n, turn: 0}, sides: sides};
}

/** The polygon p with its face in a scope rotated by r (\scope[rotate=r]…\endscope around the face). */
const turned = (r: number, p: FoldPolygon): FoldPolygon => ({...p, face: {face: p.face.face, turn: r}});
// (the makers of the polygons of each shape, in the order of the names below)
const [tri, square, rhombusR, rhombusL, goldenR, goldenL, pentagon, hexagon, octagon] = (
	[
		"triangle",
		"square",
		"rhombus right",
		"rhombus left",
		"golden rhombus right",
		"golden rhombus left",
		"pentagon",
		"hexagon",
		"octagon"
	] as const
).map((shape) => (n: number, ...sides: FoldSide[]) => polygonOf(shape, n, sides));

/**
 * FOLDING_NETS: the net of each pic of the library by the name of the pic without " folding" (598-615, the macros
 * \tikzfolding… 623-2286: each face the number of the key that it reads; the net of the rhombic dodecahedron reads the
 * faces 6 and 8 twice and not the faces 1 and 9, as TikZ, 2155-2219).
 */
export const FOLDING_NETS: Readonly<Record<string, FoldPolygon>> = {
	"dodecahedron": pentagon(
		1,
		pentagon(2, pentagon(3, E, E, F, E, E), E, F, E, E),
		pentagon(4, pentagon(5, E, E, F, C, E), E, F, C, C),
		pentagon(6, pentagon(7, E, E, F, C, E), E, F, C, C),
		pentagon(8, pentagon(9, E, E, F, C, E), E, F, C, C),
		pentagon(10, pentagon(11, C, C, F, C, pentagon(12, C, C, F, C, C)), C, F, C, C)
	),
	"tetrahedron": tri(1, tri(2, E, F, C), tri(3, E, F, C), tri(4, E, F, C)),
	"tetrahedron truncated": hexagon(
		1,
		hexagon(2, E, E, E, F, E, C),
		tri(3, C, F, C),
		hexagon(4, E, E, E, F, E, C),
		tri(5, C, F, C),
		hexagon(6, tri(7, C, F, C), E, E, F, E, C),
		tri(8, C, F, C)
	),
	"cube": square(
		1,
		square(2, C, E, F, E),
		square(3, C, C, F, C),
		square(4, square(5, E, C, F, E), E, F, E),
		square(6, E, C, F, C)
	),
	"cube truncated": octagon(
		1,
		octagon(2, E, tri(3, E, F, E), C, tri(4, E, F, E), F, tri(5, E, F, E), C, tri(6, E, F, E)),
		C,
		octagon(7, C, C, E, tri(8, E, F, E), F, C, E, C),
		C,
		octagon(9, octagon(10, C, C, E, tri(11, E, F, E), F, tri(12, E, F, E), E, C), C, C, C, F, C, C, C),
		C,
		octagon(13, C, C, E, C, F, tri(14, E, F, E), E, C),
		C
	),
	"octahedron": tri(
		1,
		tri(2, tri(3, C, F, tri(4, C, F, C)), F, tri(5, E, F, E)),
		tri(6, E, F, E),
		tri(7, C, F, tri(8, E, F, C))
	),
	"octahedron truncated": hexagon(
		1,
		hexagon(
			2,
			square(3, E, C, F, C),
			hexagon(4, E, E, E, F, E, E),
			square(5, E, E, F, C),
			F,
			square(6, E, C, F, E),
			hexagon(7, E, E, E, F, E, E)
		),
		C,
		E,
		square(
			8,
			hexagon(
				9,
				hexagon(10, C, C, E, F, E, C),
				square(11, C, E, F, C),
				hexagon(12, C, C, C, F, C, C),
				F,
				hexagon(13, C, C, C, F, C, C),
				square(14, C, C, F, E)
			),
			E,
			F,
			E
		),
		E,
		C
	),
	"dodecahedron'": pentagon(
		1,
		pentagon(
			2,
			C,
			E,
			F,
			C,
			pentagon(
				3,
				pentagon(4, E, E, F, C, E),
				pentagon(5, E, E, F, C, E),
				F,
				pentagon(6, E, E, F, E, C),
				pentagon(7, E, E, F, C, E)
			)
		),
		E,
		pentagon(
			8,
			pentagon(9, C, E, F, C, C),
			pentagon(10, C, C, F, C, C),
			F,
			pentagon(11, C, E, F, C, C),
			pentagon(12, C, E, F, C, C)
		),
		E,
		E
	),
	"dodecahedron rhombic": rhombusR(
		2,
		turned(90, rhombusL(3, C, E, F, E)),
		rhombusR(5, turned(90, rhombusL(6, C, C, F, E)), C, F, turned(180, rhombusR(4, C, C, F, C))),
		turned(
			-90,
			rhombusL(
				8,
				turned(
					180,
					rhombusR(
						7,
						turned(
							-90,
							rhombusL(
								12,
								turned(180, rhombusR(11, E, C, F, E)),
								turned(90, rhombusL(10, E, C, F, E)),
								F,
								E
							)
						),
						C,
						F,
						E
					)
				),
				rhombusL(8, E, E, F, E),
				F,
				E
			)
		),
		rhombusR(6, C, C, F, C)
	),
	"dodecahedron golden": goldenR(
		1,
		turned(180, goldenL(2, C, E, F, F)),
		turned(180, goldenR(5, goldenL(8, C, C, F, E), C, F, goldenL(7, C, C, F, C))),
		turned(
			180,
			goldenL(
				4,
				goldenR(
					9,
					goldenL(12, turned(180, goldenR(11, E, C, F, E)), turned(180, goldenL(10, E, C, F, F)), F, E),
					C,
					F,
					E
				),
				goldenR(6, E, E, F, E),
				F,
				F
			)
		),
		turned(180, goldenR(3, C, C, F, C))
	),
	"cuboctahedron": square(
		1,
		tri(2, square(3, tri(4, C, F, square(5, E, E, F, E)), E, F, E), F, C),
		tri(6, square(7, E, E, F, E), F, C),
		tri(8, square(9, E, E, F, tri(10, C, F, C)), F, C),
		tri(11, square(12, tri(13, C, F, C), E, F, tri(14, C, F, C)), F, C)
	),
	"cuboctahedron truncated": square(
		1,
		octagon(
			2,
			square(
				3,
				octagon(
					4,
					square(5, C, hexagon(6, E, E, earR(15), F, E, E), F, hexagon(7, E, E, E, F, earL(15), E)),
					C,
					square(8, E, C, F, C),
					C,
					F,
					C,
					square(9, E, C, F, C),
					C
				),
				hexagon(10, E, E, earR(15), F, earL(15), E),
				F,
				hexagon(11, E, E, earR(15), F, earL(15), E)
			),
			C,
			square(12, E, C, F, C),
			C,
			F,
			C,
			square(13, E, C, F, C),
			C
		),
		hexagon(14, E, E, earR(15), F, earL(15), E),
		octagon(
			15,
			square(
				16,
				octagon(17, E, C, square(18, E, C, F, C), C, F, C, square(19, E, C, F, C), C),
				hexagon(20, E, E, earR(15), F, earL(15), E),
				F,
				hexagon(21, E, E, earR(15), F, earL(15), E)
			),
			C,
			square(22, octagon(23, C, C, C, C, F, C, C, C), C, F, C),
			C,
			F,
			C,
			square(24, octagon(25, C, C, C, C, F, C, C, C), C, F, C),
			C
		),
		hexagon(26, E, E, earR(15), F, earL(15), E)
	),
	"icosahedron": tri(
		1,
		tri(2, tri(3, tri(4, C, F, tri(5, C, F, tri(6, E, F, tri(7, E, F, C)))), F, E), F, E),
		tri(8, tri(9, tri(10, C, F, tri(11, C, F, tri(12, tri(13, C, F, C), F, tri(14, E, F, C)))), F, E), F, E),
		tri(15, tri(16, tri(17, C, F, tri(18, C, F, tri(19, E, F, tri(20, E, F, C)))), F, E), F, E)
	),
	"rhombicuboctahedron": square(
		1,
		square(
			2,
			square(
				3,
				square(
					4,
					square(5, C, square(6, E, E, F, C), F, square(7, E, C, F, E)),
					tri(8, E, F, C),
					F,
					tri(9, C, F, E)
				),
				square(10, E, E, F, C),
				F,
				square(11, E, C, F, E)
			),
			tri(12, E, F, C),
			F,
			tri(13, C, F, E)
		),
		square(14, square(15, C, C, F, C), E, F, C),
		square(
			16,
			square(17, square(18, E, tri(19, C, F, E), F, tri(20, E, F, C)), square(21, E, C, F, E), F, square(22, E, E, F, C)),
			tri(23, C, F, E),
			F,
			tri(24, E, F, C)
		),
		square(25, square(26, C, C, F, C), C, F, E)
	),
	"snub cube": square(
		1,
		tri(
			2,
			tri(3, tri(4, E, F, square(5, tri(6, tri(7, E, F, E), F, tri(8, E, F, C)), tri(9, E, F, E), F, tri(10, C, F, C))), F, C),
			F,
			C
		),
		tri(
			11,
			tri(
				12,
				tri(13, E, F, square(14, tri(15, tri(16, E, F, E), F, tri(17, E, F, C)), tri(18, E, F, E), F, tri(19, C, F, C))),
				F,
				C
			),
			F,
			C
		),
		tri(
			20,
			tri(
				21,
				tri(22, E, F, square(23, tri(24, tri(25, E, F, E), F, tri(26, E, F, C)), tri(27, E, F, E), F, tri(28, C, F, C))),
				F,
				C
			),
			F,
			C
		),
		tri(
			29,
			tri(
				30,
				tri(
					31,
					E,
					F,
					square(
						32,
						tri(33, tri(34, E, F, E), F, tri(35, square(36, C, C, F, C), F, C)),
						tri(37, E, F, E),
						F,
						tri(38, C, F, C)
					)
				),
				F,
				C
			),
			F,
			C
		)
	),
	"icosidodecahedron": pentagon(
		1,
		tri(2, pentagon(3, tri(4, E, F, E), earR(24), F, C, tri(5, E, F, C)), F, C),
		tri(6, pentagon(7, E, earR(24), F, C, tri(8, E, F, pentagon(9, E, tri(10, E, F, E), F, C, C))), F, C),
		tri(11, earR(24), F, C),
		tri(
			12,
			pentagon(13, tri(14, E, F, pentagon(15, tri(16, E, F, E), E, F, C, C)), earR(24), F, C, tri(17, earR(24), F, C)),
			F,
			pentagon(
				18,
				tri(
					19,
					pentagon(20, E, earR(24), F, tri(21, pentagon(22, C, earR(24), F, C, E), F, C), tri(23, E, F, C)),
					F,
					C
				),
				tri(24, earR(24), F, C),
				F,
				C,
				tri(25, pentagon(26, E, earR(24), F, C, C), F, C)
			)
		),
		tri(27, pentagon(28, tri(29, E, F, pentagon(30, tri(31, C, F, C), E, F, C, C)), earR(24), F, C, tri(32, earR(24), F, C)), F, C)
	)
};
