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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryintersections.code.tex
 *    tex/generic/pgf/libraries/pgflibraryintersections.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Mark Wibrow
 *    (tikzlibraryintersections.code.tex, pgflibraryintersections.code.tex), used under the LaTeX Project Public
 *    License 1.3c (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the key name intersections and the keys of /tikz/intersection/,
 *    written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library intersections of the evaluation (Part II of docs/tikz_language_specification.html, section 35): the key
// name intersections. A library of eval/lib/, the last layer of the evaluation.

import {lexTeX} from "../../../../input/tikz/TexInput.js";
import {error} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST, isMissing} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser, coordinateNode} from "../../../../input/tikz/TikzParser.js";
import {NameText, TikzUtil} from "../../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Point, PathData} from "../../../../util/tikz/Geometry.js";
import {Env, Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {emptyBox} from "../../NodeShapes.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Read, withReadValue} from "../../Read.js";
import {setIntersectionTotal} from "../../Macros.js";
import {foreachValues} from "../Values.js";
import {setName} from "../Coordinates.js";
import {nodeShape} from "../ShapeKeys.js";

/** The fields of the intersections (section 35). */
interface IntersectionEnvFields {
	ix: IntersectionKeys;
}

/**
 * The keys of name intersections: of, by, name, total, and which path of of sort by named when it was used (it is
 * compared with the names of of then: \tikz@intersect@check@sort@by, tikzlibraryintersections.code.tex 127-137).
 */
interface IntersectionKeys {
	of: KeyArg<AST.OfPair> | undefined;
	by: KeyArg<AST.Items<AST.ForeachItemType>> | undefined;
	name: KeyArg<AST.Name> | undefined;
	total: KeyArg<AST.Text> | undefined;
	sortBy: "first" | "second" | undefined;
}

declare module "../../Env.js" {
	interface Env extends IntersectionEnvFields {}
}

Env.initializers.push(function (env) {
	var intersection: IntersectionEnvFields = {
		ix: {of: undefined, by: undefined, name: undefined, total: undefined, sortBy: undefined}
	};
	Object.assign(env, intersection);
});

Keys.define("/tikz/name intersections", nameIntersections);

/**
 * The key name intersections with the keys o of /tikz/intersection/, computed at once: a coordinate node at each
 * intersection of the two named paths of, named name-1, name-2, … (in the order that the solutions are found, or by
 * their times on a path with sort by), the coordinates of by, and the macro of total. Without of, the names of the
 * paths are empty, which no path has (TikZ: I do not know the path named `').
 */
/** @spec Key name intersections */
function nameIntersections(c: DrawingContext, v: KeyArg<AST.KeyList>): void {
	/** @branch Key name intersections[run] */
	// (the keys are kept as those of the scope around them, but by, which every use of the key empties first (by=, #1:
	// tikzlibraryintersections.code.tex 80-82), and sort by, which is of this use: section 38, issue-sort-by-local)
	c.env.ix = {...c.env.ix, by: undefined, sortBy: undefined};
	withReadValue(c, v, (keys) => Keys.keys(c, keys, "/tikz/intersection/"));
	const x = c.env.ix;
	var names =
		x.of === undefined
			? /** @branch Key name intersections[if x.of = ⊥] */ {p: "", q: ""}
			: /** @branch Key name intersections[else of if x.of = ⊥] */ withReadValue(c, x.of, (o) => ({
					p: Read.name(c, o.p),
					q: Read.name(c, o.q)
				}));
	// (the empty name is the name intersection, and the empty total no total: 94-103)
	const given =
		x.name === undefined
			? /** @branch Key name intersections[if x.name = ⊥] */ NameText.constant("")
			: /** @branch Key name intersections[else of if x.name = ⊥] */ Read.name(c, x.name);
	const name =
		given === ""
			? /** @branch Key name intersections[if nm = ""] */ NameText.constant("intersection")
			: /** @branch Key name intersections[else of if nm = ""] */ given;
	const total =
		x.total === undefined
			? /** @branch Key name intersections[if x.total = ⊥] */ ""
			: /** @branch Key name intersections[else of if x.total = ⊥] */ withReadValue(c, x.total, (t) =>
					TikzUtil.trim(t.text)
				);
	var P = c.namedPaths().get(names.p);
	var Q = c.namedPaths().get(names.q);
	// (sort by the second path swaps the paths before the solutions are found, then the solutions are sorted by
	// their times on the path: pgflibraryintersections.code.tex 158-162, \pgfintersectionsolutionsortbytime)
	var solutions =
		x.sortBy === "second"
			? /** @branch Key name intersections[if x.sortBy = second] */ Geometry.intersections(pieces(Q), pieces(P))
			: /** @branch Key name intersections[else of if x.sortBy = second] */ Geometry.intersections(
					pieces(P),
					pieces(Q)
				);
	if (x.sortBy !== undefined) {
		/** @branch Key name intersections[if x.sortBy ≠ ⊥] */
		solutions.sort(function (a, b) {
			return a.t - b.t;
		});
	}
	var pts = solutions.map(function (s) {
		return s.p;
	});
	for (var k = 0; k < pts.length; k++) {
		// (the name of an intersection has the prefix of the names, as the key name gives it: SetName)
		var ixName = c.group(function () {
			setName(c, NameText.join(name, NameText.constant("-"), NameText.number(k + 1)));
			return c.env.name!;
		});
		// (a coordinate node shifted to the point in the canvas: \path[reset cm]\pgfextra{\pgftransformshift{…}}
		// coordinate (…), tikzlibraryintersections.code.tex 107-108)
		var M = Geometry.shift(pts[k]);
		c.defineNode(ixName, {
			shape: "coordinate",
			sh: nodeShape(c, "coordinate", {text: emptyBox()}, true).place(M),
			M: M
		});
	}
	if (x.by !== undefined) {
		/** @branch Key name intersections[if x.by ≠ ⊥] */
		// (the values of the list, as of \foreach: \foreach\tikz@intersect@name[count=…] in \tikz@intersect@by)
		withReadValue(c, x.by, (by) => foreachValues(c, by.items)).forEach(function (value, i) {
			var index = i + 1;
			if (index > pts.length) {
				/** @branch Key name intersections[if k > |pts|] */
				throw error("there are more names than the intersections");
			}
			// (\coordinate[opts] (b) at (name-k), the value read as written, its name read where the coordinate is
			// named: \tikz@intersect@name@parse reads the value without expanding it, tikzlibraryintersections.code.tex
			// 143-146; an empty name is a coordinate without a name)
			var b = Code.read(TikzParser.byItem, lexTeX(value).span());
			var named: AST.NodeItemType[] = b.name.isSome()
				? /** @branch Key name intersections[if b.name ≠ ⊥] */ [new AST.NodeItem.Name(b.name.get)]
				: /** @branch Key name intersections[else of if b.name ≠ ⊥] */ [];
			var items: AST.NodeItemType[] = [];
			b.opts.foreach(function (o) {
				items.push(o);
			});
			// (at the intersection, as TikZ writes it: at (\tikz@intersect@@name-\tikz@intersection@count), 145)
			var at = lexTeX("(" + name + "-" + TikzUtil.num(index) + ")").span();
			items.push(...named, new AST.NodeItem.At(Code.read(TikzParser.coordExpr, at), at));
			var stmt = new AST.PathStmt(
				"\\coordinate",
				List.empty.prepend<AST.PathElemType>(new AST.Path.Node(coordinateNode(items))),
				new AST.ParsedPart(Option.empty)
			);
			stmt.evaluate(c);
		});
	}
	if (total !== "") {
		/** @branch Key name intersections[if tot ≠ ""] */
		setIntersectionTotal(c, total, pts.length);
	}
}
Keys.define("/tikz/intersection/of", function (c, v) {
	c.env.ix = {...c.env.ix, of: v};
});
Keys.define("/tikz/intersection/by", function (c, v) {
	c.env.ix = {...c.env.ix, by: v};
});
Keys.define("/tikz/intersection/name", function (c, v) {
	c.env.ix = {...c.env.ix, name: v};
});
Keys.define("/tikz/intersection/total", function (c, v) {
	c.env.ix = {...c.env.ix, total: v};
});
// (the name is compared with the names of of, as they are written: \edef and \ifx; without a name, \pgfkeysnovalue
// is none of them, and the solutions are not sorted)
Keys.define("/tikz/intersection/sort by", function (c, v) {
	var ix = c.env.ix,
		n = withReadValue(c, v, (x) => (isMissing(x) ? undefined : Read.name(c, x)));
	var sortBy: IntersectionKeys["sortBy"] =
		ix.of === undefined || n === undefined
			? undefined
			: withReadValue(c, ix.of, (o) =>
					n === Read.name(c, o.p) ? "first" : n === Read.name(c, o.q) ? "second" : undefined
				);
	c.env.ix = {...ix, sortBy: sortBy};
});

/** Pieces(path): the lines and the curves of the path (a close is a line to the start, even of length 0). */
function pieces(path: PathData): Point[][] {
	var out: Point[][] = [];
	var curPoint: Point | undefined = undefined,
		start: Point | undefined = undefined;
	for (var i = 0; i < path.length; i++) {
		var s = path[i];
		switch (s.op) {
			case "M":
				curPoint = start = s.p;
				break;
			case "L":
				if (curPoint !== undefined) {
					out.push([curPoint, s.p]);
				}
				curPoint = s.p;
				break;
			case "C":
				if (curPoint !== undefined) {
					out.push([curPoint, s.c1, s.c2, s.p]);
				}
				curPoint = s.p;
				break;
			case "Z":
				if (curPoint !== undefined && start !== undefined) {
					out.push([curPoint, start]);
				}
				curPoint = start;
				break;
		}
	}
	return out;
}
