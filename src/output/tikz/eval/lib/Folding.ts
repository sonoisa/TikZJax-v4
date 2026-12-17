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
 *  Changes: ported from TeX to TypeScript for MathJax; the pics of the nets of paper and their keys, the statements of a
 *    net made from its data over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library folding of the evaluation (Part II of docs/tikz_language_specification.html, section 35, the nets of
// paper): the pics of the nets and their keys, the length of a side and the codes of the faces. A library of eval/lib/,
// the last layer of the evaluation.

import {unknownKind} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {constantSpan} from "../../../../input/tikz/TexInput.js";
import {
	FOLDING_FACE_DECLARATIONS,
	FOLDING_FACE_NAMES,
	foldingFaceName
} from "../../../../util/tikz/FoldingDeclarations.js";
import type {FoldingFaceName} from "../../../../util/tikz/FoldingDeclarations.js";
import {FOLD_PLACES, FOLDING_NETS} from "./FoldingNets.js";
import type {FoldFace, FoldPlace, FoldPolygon, FoldSide} from "./FoldingNets.js";
import type {Point} from "../../../../util/tikz/Geometry.js";
import {TikzConstants} from "../../../../util/tikz/TikzConstants.js";
import {TikzUtil} from "../../../../util/tikz/TikzUtil.js";
import type {TableItem, UserText} from "../../../../util/tikz/TikzUtil.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys, runUserStatements} from "../../Keys.js";
import type {KeyEffect} from "../../Keys.js";
import {Read, withReadValue} from "../../Read.js";
import {Made} from "../../Macros.js";
import {ValueTable} from "../../ValueTables.js";
import type {TableRow, TableValues} from "../../ValueTables.js";
import {keyText} from "../../Repositories.js";
import {pathOf} from "./MadePath.js";
import {scopeEnv} from "../Scopes.js";

/** The items of Λ.foldingFaces: face1 to face92, of the keys face 1 to face 92 (FOLDING_FACE_DECLARATIONS). */
type FoldingFaceItem = TableItem<FoldingFaceName>;

/** The code of a face, as written (<stmts-text>). */
type FaceCode = KeyArg<AST.Text<UserText>>;

/** What an item of Λ.foldingFaces is (TableItemSpec): the code as written, without an initial value. */
type FoldingFaceItems = {
	[F in FoldingFaceItem]: {initial: string; written: FaceCode; value: FaceCode | undefined; converted: FaceCode};
};

/** The fields of the nets of paper (section 35). */
interface FoldingEnvFields {
	// Λ.foldingLength: the length of a side (pt), set where the key is used (\pgfmathsetlength, tikzlibraryfolding.code.tex
	// 18-20)
	foldingLength: number;
	// Λ.foldingFaces: the codes of the faces as written, a table of values by names (FOLDING_FACES) that only
	// SetTableValue replaces
	foldingFaces: TableValues<FoldingFaceItems>;
}

declare module "../../Env.js" {
	interface Env extends FoldingEnvFields {}
}

Env.initializers.push(function (env) {
	// (2cm: tikzlibraryfolding.code.tex 20; Λ.foldingFaces is set by its table)
	env.foldingLength = 2 * TikzConstants.units.cm;
});

/**
 * FOLDING_FACES: Λ.foldingFaces, the table of values by names of the codes of the faces, each kept as written by its key
 * (\def, 314-405) and used as it is. No face has an initial code (the empty codes of TikZ draw nothing: 408-499). The
 * table is not changed in place, as TikZ keeps each code in its macro, which the groups restore.
 */
const FOLDING_FACES = new ValueTable<FoldingFaceItems, undefined>(
	{
		get: (env) => env.foldingFaces,
		set: function (env, t) {
			env.foldingFaces = t;
		}
	},
	// (each item has the row of its key: the loop makes the row of every item)
	Object.fromEntries(
		FOLDING_FACE_NAMES.map(function (n) {
			var row: TableRow<FoldingFaceItems[FoldingFaceItem], undefined> = {
				key: `/tikz/${n}`,
				initial: undefined,
				value: (w) => w,
				convert: (_c, v) => v
			};
			return [TikzUtil.tableItem(n), row];
		})
	) as {[F in FoldingFaceItem]: TableRow<FoldingFaceItems[F], undefined>}
);

Keys.define("/tikz/folding line length", function (c, v) {
	c.env.foldingLength = Read.length(c, v);
});
// (each key of a face sets its item of Λ.foldingFaces: SetTableValue, the code as written)
FOLDING_FACE_NAMES.forEach(function (n) {
	Keys.define(`/tikz/${n}`, FOLDING_FACES.key(TikzUtil.tableItem(n)) as KeyEffect<unknown>);
});
// (numbered faces/.style={face 1={\node{1};}, …, face 92={\node{92};}}, 502-594: the same keys in the same order, as a
// code of TikZJax, with the codes of the declarations of the faces, which are the one list of the faces)
Keys.embeddedCodes["/tikz/numbered faces"] = Keys.native("numbered faces", function (c) {
	FOLDING_FACE_NAMES.forEach(function (n) {
		Keys.applyKey(c, `/tikz/${n}`, keyText(constantSpan(FOLDING_FACE_DECLARATIONS[n].numbered)));
	});
});

// pics/<name> folding: the code of the pic is the net of its name (pics/<name> folding/.style={code=\tikzfolding…[];},
// 598-615)
for (const [name, net] of Object.entries(FOLDING_NETS)) {
	const k = `pics/${name} folding`;
	Keys.embeddedCodes["/tikz/" + k] = Keys.native(k, (c) => foldingPic(c, k, net));
}

/** FoldingPic(k, net): the code of the pic of the key k is the net (FoldNet), drawn after the transformations of the pic. */
/** @spec FoldingPic */
function foldingPic(c: DrawingContext, k: string, net: FoldPolygon): void {
	/** @branch FoldingPic[run] */
	c.env.picCode = List.fromArray<AST.StmtType>([Keys.native(k, (x) => foldNet(x, net))]);
}

/**
 * FoldNet(net): the statements of the net with the length of a side where the pic draws it (Λ.foldingLength): for each
 * polygon, a scope of the state for each of its places (FoldPlace: the face first, then the sides), whose options are the translation by the
 * length, the rotation and the slant of the place; in it the face (FoldFace), the paths of a side, or the next polygon
 * (\tikz@lib@fold@triangle and the others, 26-219; the paths of the sides, 295-308).
 */
/** @spec FoldNet */
function foldNet(c: DrawingContext, net: FoldPolygon): void {
	/** @branch FoldNet[run] */
	c.statements(polygonStatements(net, c.env.foldingLength));
}

/** The scopes of the places of the polygon p, for the length L. */
function polygonStatements(p: FoldPolygon, L: number): List<AST.StmtType> {
	return List.fromArray(
		FOLD_PLACES[p.shape].map(function (place, i) {
			return foldPlace(placeKeys(place, L), i === 0 ? faceStatements(p.face) : sideStatements(p.sides[i - 1]!, L));
		})
	);
}

/** The options of the scope of a place: shift by the translation times L, rotate and xslant, where the place has them. */
function placeKeys(place: FoldPlace, L: number): AST.KeyList {
	return AST.keyList(
		place.shift === undefined
			? Option.empty
			: Keys.madeItem("shift", Made.point({x: place.shift[0] * L, y: place.shift[1] * L})),
		place.rotate === undefined ? Option.empty : Keys.madeItem("rotate", Made.angle(place.rotate)),
		place.xslant === undefined ? Option.empty : Keys.madeItem("xslant", Made.number(place.xslant))
	);
}

/**
 * FoldPlace(keys, body): the body at a place of the net, in a scope of the state with the options keys (ScopeEnv:
 * every scope, the options, the codes of the scope and the state given back), a statement of TikZJax: no scope that the
 * user wrote, so no level of the evaluation (Nested of section 17).
 */
/** @spec FoldPlace */
function foldPlace(keys: AST.KeyList, body: List<AST.StmtType>): AST.StmtType {
	/** @branch FoldPlace[run] */
	return Keys.native("folding place", (c) =>
		scopeEnv(
			c,
			() => Keys.styledOptions(c, [], new Option.Some(new AST.Options(keys))),
			() => c.statements(body)
		)
	);
}

/** The face f: FoldFace of its number, in a scope rotated by its turn where it has one. */
function faceStatements(f: FoldFace): List<AST.StmtType> {
	var face = List.fromArray<AST.StmtType>([Keys.native(foldingFaceName(f.face), (x) => foldFace(x, f.face))]);
	return f.turn === 0
		? face
		: List.fromArray<AST.StmtType>([foldPlace(AST.keyList(Keys.madeItem("rotate", Made.angle(f.turn))), face)]);
}

/**
 * The statements of the side s for the length L: a fold ⟪\draw[every fold] (0,0) -- (⟨L⟩,0pt);⟫, a cut (the same with
 * every cut), an ear (its triangle with every ear, the fold, and the cut along the ear: 297-300), an ear with the angle
 * a on the left (its point at (a:.66L): 301-304) or on the right (its point at (L,0pt) ++(-a:-.66L): 305-308), or the
 * next polygon.
 */
function sideStatements(s: FoldSide, L: number): List<AST.StmtType> {
	switch (s.kind) {
		case "fold":
			return fold(L);
		case "cut":
			return edgePath(Code.keys("draw, every cut"), [
				{x: 0, y: 0},
				{x: L, y: 0}
			]);
		case "ear":
			return ear({x: 0.5 * L, y: 0.2 * L}, L);
		case "ear left": {
			const a = (s.angle * Math.PI) / 180;
			return ear({x: 0.66 * L * Math.cos(a), y: 0.66 * L * Math.sin(a)}, L);
		}
		case "ear right": {
			const a = (s.angle * Math.PI) / 180;
			return ear({x: L - 0.66 * L * Math.cos(a), y: 0.66 * L * Math.sin(a)}, L, true);
		}
		case "polygon":
			return polygonStatements(s, L);
		default:
			throw unknownKind(s);
	}
}

/** The fold of the length L. */
function fold(L: number): List<AST.StmtType> {
	return edgePath(Code.keys("draw, every fold"), [
		{x: 0, y: 0},
		{x: L, y: 0}
	]);
}

/**
 * The ear with its point P for the length L: the triangle (0,0) -- P -- (L,0pt) with every ear, the fold, and the cut
 * from (0,0) through P to (L,0pt) (the triangle (0,0) -- (L,0pt) -- P and the cut from (L,0pt) through P to (0,0) for
 * the ear on the right: 306, 308).
 */
function ear(P: Point, L: number, right: boolean = false): List<AST.StmtType> {
	var O = {x: 0, y: 0},
		E = {x: L, y: 0};
	var triangle = right ? [O, E, P, O] : [O, P, E, O];
	return pathOf(Code.keys("every ear"), lines(triangle).concat([new AST.Path.Close(List.empty)]))
		.concat(fold(L))
		.concat(edgePath(Code.keys("draw, every cut"), right ? [E, P, O] : [O, P, E]));
}

/** ⟪\path[⟨keys⟩] ⟨p0⟩ -- ⟨p1⟩ -- …;⟫, made directly. */
function edgePath(keys: AST.KeyList, ps: Point[]): List<AST.StmtType> {
	return pathOf(keys, lines(ps));
}

/** The elements ⟨p0⟩ -- ⟨p1⟩ -- … of a path. */
function lines(ps: Point[]): AST.PathElemType[] {
	return ps.map(function (p, i): AST.PathElemType {
		return i === 0
			? new AST.Path.Move(AST.pointCoord(p))
			: new AST.Path.Line(new AST.Path.ToPoint(List.empty, AST.pointCoord(p)));
	});
}

/**
 * FoldFace(i): the code of the face i (Λ.foldingFaces), run as statements in the scope of its place, where the net
 * draws it; none without a code (\tikz@lib@fold@face@A and the others, 314-499).
 */
/** @spec FoldFace */
function foldFace(c: DrawingContext, i: number): void {
	/** @branch FoldFace[run] */
	var v = FOLDING_FACES.read(c, c.env, TikzUtil.tableItem(foldingFaceName(i)), undefined);
	if (v !== undefined) {
		/** @branch FoldFace[if v ≠ ⊥] */
		// (the code of the face is a level of the evaluation: Nested)
		const code = v;
		c.evaluation.nested(() => withReadValue(c, code, (t) => runUserStatements(c, t.span)));
	}
}
