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
 *    tex/generic/pgf/basiclayer/pgfcorepathconstruct.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorepathprocessing.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarysvg.path.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the options of grid, circle and arc, the lines of grids, the
 *    points of turn of the operations (with the second last point of the path), and the svg operation, written over
 *    the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The construction of the paths of the evaluation (Part II of docs/tikz_language_specification.html, section 25): the
// pieces of a path and their points, and the operations of the path.

import {error, unknownKind} from "../../../core/tikz/TikzError.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {AST} from "../../../input/tikz/TikzNodes.js";
import type {Readable} from "../../../input/tikz/TikzNodes.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point, Segment, PathData} from "../../../util/tikz/Geometry.js";
import {SvgPath} from "../../../util/tikz/SvgPath.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";
import type {NumberValue, PathPiece, RelativePoint} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import {Read, readAngle, withReadValue} from "../Read.js";
import {follow, openRest} from "../Macros.js";
import {TikzParser} from "../../../input/tikz/TikzParser.js";
import {Anchor} from "../NodeShapes.js";
import type {NodeRecord} from "../NodeShapes.js";
import {Piece, cornersRounded} from "../../../util/tikz/PathConstruction.js";
import {augment, onPath, placeLabels} from "./Kinds.js";
import type {PlaceNext} from "./Kinds.js";
import {collectOptions, runTransforms} from "./Values.js";
import {
	atBase,
	atPoint,
	finitePoint,
	makeLastPosition,
	point,
	scanAt,
	scanPoint,
	scanRelative,
	startAt
} from "./Coordinates.js";
import {pathScope} from "./Scopes.js";

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		namespace Path {
			// (evaluate gives the placement of the next objects: PathElements. An element without one ends it)
			interface Elems {
				evaluate(context: DrawingContext, place: PlaceNext): PlaceNext;
			}
			interface Move {
				evaluate(context: DrawingContext): void;
			}
			interface Line {
				evaluate(context: DrawingContext): void;
			}
			interface Close {
				evaluate(context: DrawingContext): void;
			}
			interface Corner {
				evaluate(context: DrawingContext): void;
			}
			interface Curve {
				evaluate(context: DrawingContext): void;
			}
			interface Rectangle {
				evaluate(context: DrawingContext): void;
			}
			interface Options {
				evaluate(context: DrawingContext): void;
			}
			interface Circle {
				evaluate(context: DrawingContext): void;
			}
			interface Cos {
				evaluate(context: DrawingContext): void;
			}
			interface Sin {
				evaluate(context: DrawingContext): void;
			}
			interface Svg {
				evaluate(context: DrawingContext): void;
			}
			interface Extra {
				evaluate(context: DrawingContext): void;
			}
			interface Scope {
				evaluate(context: DrawingContext, place: PlaceNext): PlaceNext;
			}
			interface Arc {
				evaluate(context: DrawingContext): void;
			}
			interface Grid {
				evaluate(context: DrawingContext): void;
			}
			interface Parabola {
				evaluate(context: DrawingContext): void;
			}
		}
	}
}

// ======== 25. the construction of the paths

/** Emit(piece): the points of the piece are before the transformation. */
export function emit(context: DrawingContext, piece: Piece): void {
	var T = context.env.T;
	emitCanvas(
		context,
		Piece.map(
			function (p) {
				return Geometry.apply(T, p);
			},
			[piece]
		)[0]
	);
}

/**
 * EmitCanvas(⟨s, mark⟩): the points of s are in the canvas. The piece put in the path (PutCanvas), and a move the start
 * of the subpath (\pgfsyssoftpath@lastmoveto, pgfsyssoftpath.code.tex 143-149).
 */
export function emitCanvas(context: DrawingContext, piece: Piece): void {
	var s = piece.s;
	putCanvas(context, piece);
	if (s.op === "M") {
		context.pathEnv.start = s.p;
		context.moved(s.p);
	}
}

/**
 * PutCanvas(⟨s, mark⟩): the points of s are in the canvas. Every piece of a path is put in it here: its points are
 * finite (FinitePoint), a mark of a rounded corner before it when its construction puts one and the corners are rounded
 * now (\pgf@roundcornerifneeded, pgfcorepathconstruct.code.tex 75-77), and its points, with the control points, in the
 * range of the path and in the size of the picture as it is made (\pgf@protocolsizes, 127-141). A move put here alone
 * is not the start of the subpath (a move of the snake of a line: \pgfsyssoftpathmovetorelevantfalse, tikz.code.tex
 * 2853).
 */
export function putCanvas(context: DrawingContext, piece: Piece): void {
	var path = context.pathEnv;
	var s = piece.s;
	var ps = Geometry.segmentPoints(s);
	for (var j = 0; j < ps.length; j++) {
		finitePoint(ps[j], "a point of the path");
	}
	if (piece.mark && cornersRounded(context.env.rc)) {
		path.segs.push({op: "R", r: context.env.rc});
	}
	path.segs.push(s);
	for (var i = 0; i < ps.length; i++) {
		path.bbox = Geometry.extend(path.bbox, ps[i]);
		context.addbb(ps[i]);
	}
}

/**
 * LineTo(q): the line of a straight element (--, -|, |-, the sides of a rectangle) from the current point to the point
 * q on the canvas (\tikz@path@lineto, tikz.code.tex 2850-2859): a line, or a snake when the lines of the path are snakes
 * (Λ.snaked, which only this and CloseSubpath read), whose moves are not the start of the subpath (PutCanvas:
 * \pgfsyssoftpathmovetorelevantfalse, 2853).
 */
/** @spec LineTo */
export function lineTo(context: DrawingContext, q: Point): void {
	var snake = context.env.snaked;
	if (snake === undefined) {
		emitCanvas(context, Piece.line(q));
	} else {
		snake(context, q, function (x) {
			putCanvas(context, x);
		});
	}
}

/**
 * CloseSubpath(q, output): the subpath closed, its closing side to the point q on the canvas a snake first when the
 * lines are snakes, whose pieces go to output (the caller tells whether its moves are the start of the subpath: those
 * of the cycle are, \tikz@path@close, tikz.code.tex 2862-2869; those of the fourth side of a rectangle, a line to its
 * corner, are not, 3281-3282).
 */
/** @spec CloseSubpath */
export function closeSubpath(context: DrawingContext, q: Point, output: (x: Piece) => void): void {
	var snake = context.env.snaked;
	if (snake !== undefined) {
		snake(context, q, output);
	}
	emitCanvas(context, Piece.close());
}

/** The start of the subpath that ends at the index (the point of its move). */
function subpathStart(segs: PathPiece[], index: number): Point | undefined {
	for (var i = index; i >= 0; i--) {
		var s = segs[i];
		if (s.op === "M") {
			return s.p;
		}
	}
	return undefined;
}

/** Cur(): the current point of the subpath (canvas). */
export function cur(context: DrawingContext): Point {
	var segs = context.pathEnv.segs;
	for (var i = segs.length - 1; i >= 0; i--) {
		var s = segs[i];
		if (s.op === "R") {
			continue;
		}
		if (s.op === "Z") {
			return subpathStart(segs, i) || Geometry.apply(context.env.T, context.pathEnv.L);
		}
		return s.p;
	}
	return Geometry.apply(context.env.T, context.pathEnv.L);
}

/** Flush(toward): emits the pending move (to the border of its node in the direction of toward). */
/** @spec Flush */
export function flush(context: DrawingContext, toward: Point | undefined): void {
	var path = context.pathEnv;
	if (path.pending === undefined) {
		return;
	}
	var pending = path.pending;
	path.pending = undefined;
	if (toward === undefined) {
		emit(context, Piece.move(pending.p));
	} else {
		emit(context, Piece.move(border(context, pending.ref.node, toward)));
	}
}

/** Border(N, q): the point of the border of the node N in the direction of q (before the transformation). */
/** @spec Border */
export function border(context: DrawingContext, N: NodeRecord, q: Point): Point {
	var T = context.env.T;
	var invM = Geometry.inverse(N.M);
	var ql = Geometry.apply(invM, Geometry.apply(T, q));
	var c = N.sh.shapeAnchor(Anchor.named("center"));
	// (the center for a point within 0.02pt of it: PGF compares 100 times the square of the distance with 0.04pt as a
	// dimension, \pgfpointshapeborder, pgfmoduleshapes.code.tex 620-640)
	var v = Geometry.sub(ql, c);
	var r = TikzUtil.compareDimensions(100 * Geometry.dot(v, v), 0.04) < 0 ? c : N.sh.border(v);
	return Geometry.apply(Geometry.inverse(T), Geometry.apply(N.M, r));
}

/**
 * Evaluates the elements of a path, in their order. Where the next edge starts (Ρ.lastNode) is set by the elements
 * themselves: a point that is read, of the path or of a key, clears it (Scanned) and a node sets it (Node); the
 * other elements keep it (the edges after a node all start at the node: \node … [red] edge … edge …), and every group
 * and every interrupted path gives it back (it is in the local part of Ρ), as TikZ (section 25). Where the reading of
 * the last element stopped at an open call, the elements after the call are read and evaluated where it is used
 * (OpenRest(<path-elems>)); the text after them is left to the level around (the end of the path or of a group).
 *
 * How the next objects are placed (PlaceNext) goes from each element to the next: an element that does not give one
 * is an operation that ends the placement before it (OnPath). So it goes into the value of a macro and into the
 * elements after an open call as into the elements written here, whose objects the parser cannot know. It is given
 * back, for the elements after the value of the macro.
 */
/** @spec PathElements */
export function pathElements(
	context: DrawingContext,
	elems: List<AST.PathElemType>,
	place: PlaceNext = onPath
): PlaceNext {
	/** @branch PathElements[run] */
	let next = place;
	context.level(function () {
		elems.foreach(function (e) {
			next = e.evaluate(context, next) ?? onPath;
		});
		openRest(context, TikzParser.pathElems, function (es) {
			next = pathElements(context, es, next);
		});
	});
	return next;
}

/**
 * GroupElements(elems, place): the elements of a group of a path ({…}, the body of decorate, of a \foreach of the path),
 * to its end: what an open call in them left is read to the end of the group (EndReading). Its objects start with the
 * placement place; the one at its end ends with it, as the timer does (PathScope, ForeachIteration).
 */
/** @spec GroupElements */
export function groupElements(context: DrawingContext, elems: List<AST.PathElemType>, place: PlaceNext = onPath): void {
	/** @branch GroupElements[run] */
	pathElements(context, elems, place);
	context.endReading();
}

/**
 * InsertPath(name, v): the elements of v inserted where the key name is used, \tikz@scan@next@command#1\pgf@stop
 * (tikz.code.tex 543): in the options of a node, into the path that the node is on; on the page, into the path that
 * the start of a picture empties, \pgfsyssoftpath@setcurrentpath\pgfutil@empty (pgfcorescopes.code.tex 237), so it
 * does nothing; outside a path in a picture, it is an error that names the key (section 38,
 * issue-insert-path-outside). The keys insert path and those of the turtle insert their elements by it.
 */
/** @spec InsertPath */
export function insertPath(c: DrawingContext, name: string, v: Readable<AST.PathValue>): void {
	/** @branch InsertPath[run] */
	if (c.page) {
		/** @branch InsertPath[if Γ.page] */
		return;
	}
	if (!c.inPath()) {
		/** @branch InsertPath[if not InPath()] */
		throw error(name + " is used outside a path (write it in the options of a path)");
	}
	withReadValue(c, v, function (x) {
		c.readIntoHost(function () {
			pathElements(c, x.elems);
		});
	});
}

Keys.define("/tikz/insert path", function (c, v) {
	insertPath(c, "insert path", v);
});

augment(AST.Path.Elems, {
	// (a macro written alone at the start of an element: the elements of its value, evaluated in the level that reads
	// it, as TeX puts its value in the path: a value that is one coordinate is one move; ReadWholeMacro)
	/** @spec Path⟦AST.Path.Elems(u)⟧ */
	evaluate: function (context, place) {
		/** @branch Path⟦AST.Path.Elems(u)⟧[run] */
		return withReadValue(context, this.u, (es) => pathElements(context, es.elems, place));
	}
});

augment(AST.Path.Move, {
	/** @spec Path⟦c:<coord-expr>⟧ */
	evaluate: function (context) {
		/** @branch Path⟦c:<coord-expr>⟧[run] */
		moveAt(context, point(context, this.c));
	}
});

/**
 * MoveAt(p): the move to the point p that was read last: when it is the center of a node whose border the path waits
 * for (Ρ.border), the move waits for the next operation; otherwise it is made.
 */
/** @spec MoveAt */
export function moveAt(context: DrawingContext, p: Point): void {
	var path = context.pathEnv;
	if (path.border !== undefined) {
		path.pending = {ref: path.border, p: p};
	} else {
		path.pending = undefined;
		emit(context, Piece.move(p));
	}
}

// (an operation to a target whose node waits for its border: the end is the border of the node seen from the start,
// the waiting move is flushed toward the first point of the operation, and the move to the border of the node waits
// again after it: \tikz@@lineto and the others, tikz.code.tex 2824-2846)
augment(AST.Path.Line, {
	/** @spec Path⟦'-' '-' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦'-' '-' r⟧[run] */
		var path = context.pathEnv;
		var a = path.L;
		var p = point(context, this.r.target);
		var x = path.border;
		var e =
			x !== undefined
				? /** @branch Path⟦'-' '-' r⟧[if x ≠ ⊥] */ border(context, x.node, a)
				: /** @branch Path⟦'-' '-' r⟧[else of if x ≠ ⊥] */ p;
		flush(context, e);
		var s = cur(context);
		lineTo(context, Geometry.apply(context.env.T, e));
		path.timer = {kind: "line", a: s, b: Geometry.apply(context.env.T, e)};
		// (\let\tikz@tangent\tikz@timer@start, tikz.code.tex 2845)
		path.tangent = fixedTangent(a);
		if (x !== undefined) {
			/** @branch Path⟦'-' '-' r⟧[if x ≠ ⊥ #2] */
			path.pending = {ref: x, p: p};
		}
		placeLabels(context, this.r.labels);
	}
});

augment(AST.Path.Close, {
	// -- cycle: closes to the last move-to, \pgfsyssoftpath@lastmoveto, as \tikz@@close of tikz.code.tex 2947-2951
	/** @spec Path⟦AST.Path.Close(labels)⟧ */
	evaluate: function (context) {
		/** @branch Path⟦AST.Path.Close(labels)⟧[run] */
		var path = context.pathEnv;
		var a = path.L;
		flush(context, undefined);
		var s = cur(context);
		// (the last move before the close is the last position, 2950; the moves of the closing snake are the start of
		// the subpath, as \tikz@path@close does not turn them off)
		var start = context.lastMove;
		closeSubpath(context, start, function (x) {
			emitCanvas(context, x);
		});
		makeLastPosition(context, Geometry.apply(Geometry.inverse(context.env.T), start));
		path.timer = {kind: "line", a: s, b: start};
		// (\let\tikz@tangent\tikz@timer@start, tikz.code.tex 2956)
		path.tangent = fixedTangent(a);
		placeLabels(context, this.labels);
	}
});

/**
 * WithOperationTarget(t, s, D): the operation D drawn to its target t, the one procedure that tells the target cycle.
 * A written target is the target of D; cycle is D to the start s of the subpath, then -- cycle, as TikZ expands it
 * (\tikz@cycle@expander@add, tikz.code.tex 2800-2802): the labels of D are those before the target, and a node after
 * cycle is on the closing segment. D is the whole operation (an edge draws its own path and ends it before the close).
 */
/** @spec WithOperationTarget */
export function withOperationTarget<T extends {withKey(P: string): T}>(
	context: DrawingContext,
	t: AST.OperationTarget<T>,
	s: T,
	draw: (target: T) => void
): void {
	/** @branch WithOperationTarget[run] */
	switch (t.kind) {
		case "target":
			/** @branch WithOperationTarget[case t: AST.Target(x)] */
			draw(t.value);
			return;
		case "cycle":
			/** @branch WithOperationTarget[case t: AST.Cycle()] */
			draw(s);
			new AST.Path.Close(List.empty).evaluate(context);
			return;
	}
}

augment(AST.Path.Corner, {
	/** @spec Path⟦'-' '|' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦'-' '|' r⟧[run] */
		const r = this.r;
		const op = this.op;
		// (the target cycle is the corner to (current subpath start), then -- cycle: WithOperationTarget)
		withOperationTarget(context, r.target, AST.subpathStart(), (target) => {
			var path = context.pathEnv;
			var a = path.L;
			var p = point(context, target);
			var x = path.border;
			var k =
				op === "-|"
					? /** @branch Path⟦'-' '|' r⟧[if '-|'] */ {x: p.x, y: a.y}
					: /** @branch Path⟦'-' '|' r⟧[else of if '-|'] */ {x: a.x, y: p.y};
			flush(context, k);
			var s = cur(context);
			var T = context.env.T;
			lineTo(context, Geometry.apply(T, k));
			var e =
				x !== undefined
					? /** @branch Path⟦'-' '|' r⟧[if x ≠ ⊥] */ border(context, x.node, k)
					: /** @branch Path⟦'-' '|' r⟧[else of if x ≠ ⊥] */ p;
			lineTo(context, Geometry.apply(T, e));
			path.timer = {kind: "corner", a: s, k: Geometry.apply(T, k), b: Geometry.apply(T, e)};
			// (the corner: tikz.code.tex 2885, 2920)
			path.tangent = fixedTangent(k);
			if (x !== undefined) {
				/** @branch Path⟦'-' '|' r⟧[if x ≠ ⊥ #2] */
				path.pending = {ref: x, p: p};
			}
			placeLabels(context, r.labels);
		});
	}
});

augment(AST.Path.Curve, {
	/** @spec Path⟦'.' '.' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦'.' '.' r⟧[run] */
		var path = context.pathEnv;
		var r = this.r;
		var a = path.L;
		var b1 = scanPoint(context, r.c1, a);
		// (the parts after a control whose reading stopped at an open call are read where the call is used: Follow)
		follow(context, r.more, (k) => {
			// (the second control is read before the target, and put on the target after it: \tikz@curveBand reads it,
			// expanding the whole coordinate by \edef in \tikz@scan@no@calculator, and \tikz@curveC puts it on the
			// target, tikz.code.tex 3191-3223, 5230-5231)
			var q2 = k.c2.isSome()
				? /** @branch Path⟦'.' '.' r⟧[if k.c2 ≠ ⊥] */ scanRelative(context, k.c2.get)
				: /** @branch Path⟦'.' '.' r⟧[else of if k.c2 ≠ ⊥] */ undefined;
			// (the target cycle is the curve to (current subpath start), then -- cycle: WithOperationTarget)
			follow(context, k.end, (e) =>
				withOperationTarget(context, e.target, AST.subpathStart(), (t) => curveEnd(context, b1, q2, e.labels, t))
			);
		});
	}
});

/** CurveEnd(b1, q, labels, t): the end of a curve to the target t, after its controls (Path⟦'.' '.' r⟧). */
/** @spec CurveEnd */
function curveEnd(
	context: DrawingContext,
	b1: Point,
	q2: RelativePoint | undefined,
	labels: List<AST.PathLabelType>,
	t: AST.CoordExprType
): void {
	/** @branch CurveEnd[run] */
	var path = context.pathEnv;
	// (at "..", the flag that + of a control cleared comes back unless updateNext is false: \tikz@curveCdot,
	// tikz.code.tex 3199-3206)
	if (path.updateNext) {
		/** @branch CurveEnd[if Ρ.updateNext] */
		path.updateCurrent = true;
	}
	var p = point(context, t);
	var x = path.border;
	var b2 =
		q2 !== undefined ? /** @branch CurveEnd[if q ≠ ⊥] */ atBase(q2, p) : /** @branch CurveEnd[else of if q ≠ ⊥] */ b1;
	flush(context, b1);
	var s = cur(context);
	var d =
		x !== undefined
			? /** @branch CurveEnd[if x ≠ ⊥] */ border(context, x.node, b2)
			: /** @branch CurveEnd[else of if x ≠ ⊥] */ p;
	emit(context, Piece.curve(b1, b2, d));
	var T = context.env.T;
	path.timer = {kind: "curve", a: s, b: Geometry.apply(T, b1), c: Geometry.apply(T, b2), d: Geometry.apply(T, d)};
	// (the second control: \let\tikz@tangent=\tikz@curve@second, tikz.code.tex 3254)
	path.tangent = fixedTangent(b2);
	if (x !== undefined) {
		/** @branch CurveEnd[if x ≠ ⊥ #2] */
		path.pending = {ref: x, p: p};
	}
	placeLabels(context, labels);
}

augment(AST.Path.Rectangle, {
	/** @spec Path⟦w'rectangle' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'rectangle' r⟧[run] */
		var r = this.r;
		// (the target cycle is the rectangle to (current subpath start), then -- cycle: WithOperationTarget)
		withOperationTarget(context, r.target, AST.subpathStart(), (target) => {
			var path = context.pathEnv;
			flush(context, undefined);
			var a = path.L;
			var b = point(context, target);
			path.border = undefined;
			// (along y first, and the move to the opposite corner after it: \tikz@rectB, tikz.code.tex 3273-3289)
			var T = context.env.T;
			emit(context, Piece.move(a));
			[{x: a.x, y: b.y}, b, {x: b.x, y: a.y}].forEach(function (q) {
				lineTo(context, Geometry.apply(T, q));
			});
			// (the fourth side, when it is a snake, goes to the corner a by \tikz@path@lineto: 3281-3282)
			closeSubpath(context, Geometry.apply(T, a), function (x) {
				putCanvas(context, x);
			});
			emit(context, Piece.move(b));
			path.timer = {kind: "line", a: Geometry.apply(T, a), b: Geometry.apply(T, b)};
			// (\let\tikz@tangent\relax, tikz.code.tex 3287)
			path.tangent = undefined;
			placeLabels(context, r.labels);
		});
	}
});

augment(AST.Path.Grid, {
	/** @spec Path⟦w'grid' opts r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'grid' opts r⟧[run] */
		var r = this.r;
		var opts = this.opts;
		// (the target cycle is the grid to (current subpath start), then -- cycle: WithOperationTarget)
		withOperationTarget(context, r.target, AST.subpathStart(), (target) => {
			var path = context.pathEnv;
			flush(context, undefined);
			var a = path.L;
			var b = point(context, target);
			path.border = undefined;
			// (the options of the grid are used in a group, and the transformations in them apply to the grid at once:
			// \tikz@gridB of tikz.code.tex; the lines are those of \pgfpathgrid of pgfcorepathconstruct.code.tex)
			optionGroup(context, function () {
				Keys.styledOptions(context, [], opts);
				var env = context.env;
				// (each step is evaluated for its unit, then for its value: \tikz@checkunit and \pgfpoint, x then y)
				var ux = withReadValue(context, env.xstep, (x) => x.gridStep(context, "x").u);
				var dx = withReadValue(context, env.xstep, (x) => x.gridStep(context, "x").v);
				var vx = ux
					? /** @branch Path⟦w'grid' opts r⟧[if ux] */ {x: dx, y: 0}
					: /** @branch Path⟦w'grid' opts r⟧[else of if ux] */ Geometry.mul(dx, env.X);
				var uy = withReadValue(context, env.ystep, (y) => y.gridStep(context, "y").u);
				var dy = withReadValue(context, env.ystep, (y) => y.gridStep(context, "y").v);
				var vy = uy
					? /** @branch Path⟦w'grid' opts r⟧[if uy] */ {x: 0, y: dy}
					: /** @branch Path⟦w'grid' opts r⟧[else of if uy] */ Geometry.mul(dy, env.Y);
				var sx = vx.x + vy.x,
					sy = vx.y + vy.y;
				// (the ends, the steps and the multiples compare as dimensions: \pgf@pathgrid, pgfcorepathconstruct.code.tex
				// 1139-1200)
				var x0 = TikzUtil.minDimension(a.x, b.x),
					x1 = TikzUtil.maxDimension(a.x, b.x);
				var y0 = TikzUtil.minDimension(a.y, b.y),
					y1 = TikzUtil.maxDimension(a.y, b.y);
				// the multiples of the step from the lower end (inclusive) to 0.01pt above the upper end (exclusive)
				var multiples = function (lo: number, hi: number, step: number): number[] {
					var out: number[] = [];
					var k = Math.ceil(lo / step);
					if (TikzUtil.compareDimensions((k - 1) * step, lo) >= 0) {
						k--;
					}
					for (; TikzUtil.compareDimensions(k * step, hi + 0.01) < 0; k++) {
						out.push(k * step);
					}
					return out;
				};
				if (TikzUtil.compareDimensions(sy, 0.01) > 0) {
					/** @branch Path⟦w'grid' opts r⟧[if Sp(sy) > Sp(0.01pt)] */
					multiples(y0, y1, sy).forEach(function (y) {
						emit(context, Piece.move({x: x0, y: y}));
						emit(context, Piece.plain({op: "L", p: {x: x1, y: y}}));
					});
				}
				if (TikzUtil.compareDimensions(sx, 0.01) > 0) {
					/** @branch Path⟦w'grid' opts r⟧[if Sp(sx) > Sp(0.01pt)] */
					multiples(x0, x1, sx).forEach(function (x) {
						emit(context, Piece.move({x: x, y: y0}));
						emit(context, Piece.plain({op: "L", p: {x: x, y: y1}}));
					});
				}
				emit(context, Piece.move(b));
			});
			// (a grid does not change the timer: \tikz@gridB, tikz.code.tex 3303-3331; \let\tikz@tangent\relax, 3305)
			path.tangent = undefined;
			placeLabels(context, r.labels);
		});
	}
});

/** FixedTangent(p): the point of turn that is p (\let\tikz@tangent to a point). */
export function fixedTangent(p: Point): () => Point {
	return function () {
		return p;
	};
}

/**
 * TangentLookup(): the point of turn after an arc, a parabola, a sine and a cosine: the second last point of the path
 * when turn uses it (\tikz@tangent@lookup, tikz.code.tex 388-392), before the Λ.T of the operation, in which Ρ.L is
 * (section 38, issue-turn-lookup-coordinates; in the options of a coordinate, Λ.T is I). The points are those of the
 * last subpath, a close having the start of its subpath; with one point, it is the second last too, and the origin
 * without one (\pgfprocesspathextractpoints, pgfcorepathprocessing.code.tex 140-200).
 */
export function tangentLookup(context: DrawingContext): () => Point {
	var invT = Geometry.inverse(context.env.T);
	return function () {
		var points: Point[] = [];
		context.pathEnv.segs.forEach(function (s) {
			if (s.op === "M") {
				points = [s.p];
			} else if (s.op === "Z") {
				points.push(points[0]);
			} else if (s.op !== "R") {
				points.push(...Geometry.segmentPoints(s));
			}
		});
		var q = (points.length >= 2 ? points[points.length - 2] : points[0]) ?? {x: 0, y: 0};
		return Geometry.apply(invT, q);
	};
}

/** The ellipse of the center c and the half axes va, vb (\pgfpathellipse: Piece.ellipse). */
function emitEllipse(context: DrawingContext, c: Point, va: Point, vb: Point): void {
	Piece.ellipse(c, va, vb).forEach(function (x) {
		emit(context, x);
	});
}

augment(AST.Path.Circle, {
	// (the options of the circle are used in a group in which Λ.T is moved to the center, so that circle[rotate=30]
	// turns the ellipse around its center)
	/** @spec Path⟦w'circle' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'circle' r⟧[run] */
		var r = this.r;
		flush(context, undefined);
		optionGroup(context, function () {
			var env = context.env;
			var c = context.pathEnv.L;
			var rx: NumberValue, ry: NumberValue;
			switch (r.kind) {
				case "parentheses":
					// (the old form has no options, \tikz@@@circle; one radius is evaluated once for both, \tikz@do@circle,
					// and two in their order, \tikz@do@ellipse, tikz.code.tex 3573-3611)
					/** @branch Path⟦w'circle' r⟧[case r: '(' radius ')'] */
					env.T = Geometry.compose(env.T, Geometry.shift(c));
					[rx, ry] = withReadValue(context, r.radius, (radius): [NumberValue, NumberValue] => {
						var b = radius.b;
						var a = Read.eval(context, radius.a);
						return [
							a,
							b.isSome()
								? /** @branch Path⟦w'circle' r⟧[if radius.b ≠ ⊥] */ Read.eval(context, b.get)
								: /** @branch Path⟦w'circle' r⟧[else of if radius.b ≠ ⊥] */ a
						];
					});
					break;
				case "keys":
					// (the center, the shift to it, the collected transformations, then the radii, which the keys keep as
					// expressions: \tikz@circle@opt, tikz.code.tex 3561-3568)
					/** @branch Path⟦w'circle' r⟧[case r: opts] */
					var opts = r.opts;
					// (the key at is the center)
					startAt(env, scanAt);
					collectOptions(context, undefined, function () {
						Keys.styledOptions(context, [Keys.styleTry("every circle")], opts);
					});
					c = atPoint(context, c);
					env.T = Geometry.compose(env.T, Geometry.shift(c));
					runTransforms(context);
					rx = withReadValue(context, env.rx, (x) => x.value(context));
					ry = withReadValue(context, env.ry, (y) => y.value(context));
					break;
				default:
					throw unknownKind(r);
			}
			if (rx.u !== ry.u) {
				/** @branch Path⟦w'circle' r⟧[if rx.u ≠ ry.u] */
				throw error("the radii must both have units or both not");
			}
			var va = rx.u
				? /** @branch Path⟦w'circle' r⟧[if rx.u] */ {x: rx.v, y: 0}
				: /** @branch Path⟦w'circle' r⟧[else of if rx.u] */ Geometry.mul(rx.v, env.X);
			var vb = ry.u
				? /** @branch Path⟦w'circle' r⟧[if ry.u] */ {x: 0, y: ry.v}
				: /** @branch Path⟦w'circle' r⟧[else of if ry.u] */ Geometry.mul(ry.v, env.Y);
			emitEllipse(context, {x: 0, y: 0}, va, vb);
		});
		// (\let\tikz@tangent\relax, tikz.code.tex 3546)
		context.pathEnv.tangent = undefined;
	}
});

/**
 * ArcPieces(s, e, va, vb): the pieces of an arc of the ellipse of the axes va and vb (EllipsePoint) from the angle s to
 * e, from Cur(): those of \pgfpatharc (Piece.arc) about the center that puts the angle s at Cur(), in the
 * transformation of the path.
 */
function arcPieces(context: DrawingContext, s: number, e: number, va: Point, vb: Point): void {
	var T = context.env.T;
	var ta = Geometry.applyLinear(T, va),
		tb = Geometry.applyLinear(T, vb);
	Piece.arc(Geometry.sub(cur(context), Geometry.ellipsePoint(ta, tb, s)), ta, tb, s, e).forEach(function (x) {
		emitCanvas(context, x);
	});
}

augment(AST.Path.Arc, {
	// (the options give the angles and the radii in a group that ends before the arc is drawn, so that their
	// transformations have no effect, and a radius without a unit is in the x and y of the path: \tikz@arc@opt)
	/** @spec Path⟦w'arc' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'arc' r⟧[run] */
		var r = this.r;
		flush(context, undefined);
		var s = 0,
			e = 0;
		var rx: NumberValue = {kind: "number", v: 0, u: false},
			ry: NumberValue = {kind: "number", v: 0, u: false};
		optionGroup(context, function () {
			switch (r.kind) {
				case "parentheses":
					// (the start, the end, then the radii, as \tikz@do@arc of tikz.code.tex evaluates them; one radius is
					// evaluated for each axis, {#3} and {#3}: \tikz@@@arcto@check@slashand, tikz.code.tex 3677-3682)
					/** @branch Path⟦w'arc' r⟧[case r: '(' spec ')'] */
					withReadValue(context, r.spec, (spec) => {
						s = readAngle(context, spec.start);
						e = readAngle(context, spec.end);
						rx = Read.eval(context, spec.r.a);
						ry = Read.eval(context, spec.r.b.getOrElse(spec.r.a));
					});
					break;
				case "keys":
					// (\tikz@arc@opt, tikz.code.tex 3650-3669: a missing angle is computed from the others, end - delta or
					// start + delta, then \tikz@do@arc evaluates the start, the end and the radii; so an angle that is given
					// with delta is evaluated twice)
					/** @branch Path⟦w'arc' r⟧[case: opts] */
					Keys.styledOptions(context, [Keys.styleTry("every arc")], r.opts);
					var env = context.env;
					var sa = env.sa,
						ea = env.ea,
						da = env.da;
					var count = (sa === undefined ? 1 : 0) + (ea === undefined ? 1 : 0) + (da === undefined ? 1 : 0);
					if (count >= 2) {
						/** @branch Path⟦w'arc' r⟧[if Λ.sa、Λ.ea、Λ.da のうち 2 つ以上が ⊥] */
						throw error("the angles of the arc are not enough");
					}
					if (sa === undefined) {
						/** @branch Path⟦w'arc' r⟧[if Λ.sa = ⊥] */
						// (count < 2: the end and the delta are given)
						s = readAngle(context, ea!) - readAngle(context, da!);
						e = readAngle(context, ea!);
					} else if (ea === undefined) {
						/** @branch Path⟦w'arc' r⟧[if Λ.ea = ⊥] */
						e = readAngle(context, sa) + readAngle(context, da!);
						s = readAngle(context, sa);
					} else {
						/** @branch Path⟦w'arc' r⟧[else of if Λ.ea = ⊥] */
						s = readAngle(context, sa);
						e = readAngle(context, ea);
					}
					rx = withReadValue(context, env.rx, (x) => x.value(context));
					ry = withReadValue(context, env.ry, (y) => y.value(context));
					break;
				default:
					throw unknownKind(r);
			}
		});
		if (rx.u !== ry.u) {
			/** @branch Path⟦w'arc' r⟧[if rx.u ≠ ry.u] */
			throw error("the radii must both have units or both not");
		}
		var env = context.env;
		// (the x and y of the path)
		var va = rx.u
			? /** @branch Path⟦w'arc' r⟧[if rx.u] */ {x: rx.v, y: 0}
			: /** @branch Path⟦w'arc' r⟧[else of if rx.u] */ Geometry.mul(rx.v, env.X);
		var vb = ry.u
			? /** @branch Path⟦w'arc' r⟧[if ry.u] */ {x: 0, y: ry.v}
			: /** @branch Path⟦w'arc' r⟧[else of if ry.u] */ Geometry.mul(ry.v, env.Y);
		arcPieces(context, s, e, va, vb);
		var path = context.pathEnv;
		var T = context.env.T;
		// (the timer of the arc: its center, its axes and its angles, \tikz@timer@arc; the end is saved)
		var center = Geometry.sub(path.L, Geometry.ellipsePoint(va, vb, s));
		path.timer = {
			kind: "arc",
			c: Geometry.apply(T, center),
			ax: Geometry.applyLinear(T, va),
			ay: Geometry.applyLinear(T, vb),
			s: s,
			e: e
		};
		path.L = Geometry.add(center, Geometry.ellipsePoint(va, vb, e));
		path.S = path.L;
		// (\let\tikz@tangent\tikz@tangent@lookup, tikz.code.tex 3691)
		path.tangent = tangentLookup(context);
	}
});

augment(AST.Path.Parabola, {
	/** @spec Path⟦w'parabola' opts (w'bend' bend)? r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'parabola' opts (w'bend' bend)? r⟧[run] */
		var path = context.pathEnv;
		var opts = this.opts,
			bendCoord = this.bend;
		flush(context, undefined);
		var s = path.L;
		// (the bend is read before the target, and its point is computed after the options, on its base:
		// \tikz@parabola@scan@bend and \tikz@parabola@semifinal, tikz.code.tex 3495-3520)
		var qb = bendCoord.isSome()
			? /** @branch Path⟦w'parabola' opts (w'bend' bend)? r⟧[if bend ≠ ⊥] */ scanRelative(context, bendCoord.get)
			: /** @branch Path⟦w'parabola' opts (w'bend' bend)? r⟧[else of if bend ≠ ⊥] */ undefined;
		// (the target after a bend whose reading stopped at an open call is read where the call is used: Follow)
		// (the target cycle is the parabola to (current subpath start), then -- cycle: WithOperationTarget)
		follow(context, this.end, (x) =>
			withOperationTarget(context, x.target, AST.subpathStart(), (target) =>
				parabolaEnd(context, opts, s, qb, x.labels, target)
			)
		);
	}
});

/**
 * ParabolaEnd(opts, s, q, labels, target): the end of a parabola to the target, after its bend (Path⟦w'parabola' opts
 * (w'bend' bend)? r⟧).
 */
/** @spec ParabolaEnd */
function parabolaEnd(
	context: DrawingContext,
	opts: Option<AST.Options>,
	s: Point,
	qb: RelativePoint | undefined,
	labels: List<AST.PathLabelType>,
	target: AST.CoordExprType
): void {
	/** @branch ParabolaEnd[run] */
	var path = context.pathEnv;
	var t = point(context, target);
	path.border = undefined;
	var b: Point = s;
	optionGroup(context, function () {
		var env = context.env;
		// (the bend of the syntax is of this parabola only: section 38, issue-parabola-bend-syntax)
		if (qb !== undefined) {
			/** @branch ParabolaEnd[if q ≠ ⊥] */
			env.parabolaBend = qb;
		}
		Keys.styledOptions(context, [], opts);
		// (the base: \tikz@parabola@semifinal, tikz.code.tex 3514-3519)
		var base = Geometry.add(s, Geometry.mul(context.env.bendPos, Geometry.sub(t, s)));
		var bend = context.env.parabolaBend;
		b =
			bend !== undefined
				? /** @branch ParabolaEnd[if Λ.parabolaBend ≠ ⊥] */ atBase(bend, base)
				: /** @branch ParabolaEnd[else of if Λ.parabolaBend ≠ ⊥] */ base;
	});
	var c = Geometry.sub(b, s),
		e = Geometry.sub(t, b);
	var origin = {x: 0, y: 0};
	if (!Geometry.equals(c, origin)) {
		/** @branch ParabolaEnd[if Sp(c) ≠ (0, 0)] */
		// (the first of two curves is made with the corners off, \pgf@arccornersfalse: pgfcorepathconstruct.code.tex
		// 1270-1282)
		var first = Piece.curve(
			Geometry.add(s, {x: 0.1125 * c.x, y: 0.225 * c.y}),
			Geometry.add(s, {x: 0.5 * c.x, y: c.y}),
			b
		);
		emit(
			context,
			Geometry.equals(e, origin)
				? /** @branch ParabolaEnd[if Sp(e) = (0, 0)] */ first
				: /** @branch ParabolaEnd[else of if Sp(e) = (0, 0)] */ Piece.plain(first.s)
		);
	}
	if (!Geometry.equals(e, origin)) {
		/** @branch ParabolaEnd[if Sp(e) ≠ (0, 0)] */
		emit(
			context,
			Piece.curve(Geometry.add(b, {x: 0.5 * e.x, y: 0}), Geometry.add(b, {x: 0.8875 * e.x, y: 0.775 * e.y}), t)
		);
	}
	var T = context.env.T;
	path.timer = {kind: "line", a: Geometry.apply(T, s), b: Geometry.apply(T, t)};
	// (\let\tikz@tangent\tikz@tangent@lookup, tikz.code.tex 3492)
	path.tangent = tangentLookup(context);
	placeLabels(context, labels);
}

/** sin and cos: a quarter of a period of the sine curve. */
function sineCurve(context: DrawingContext, r: AST.Path.ToPoint, sine: boolean): void {
	// (the target cycle is the curve to (current subpath start), then -- cycle: WithOperationTarget)
	withOperationTarget(context, r.target, AST.subpathStart(), (target) => {
		var path = context.pathEnv;
		flush(context, undefined);
		var a = path.L;
		var t = point(context, target);
		path.border = undefined;
		var v = Geometry.sub(t, a);
		// (sin and cos save their end, even after +: \tikz@@sine of tikz.code.tex)
		path.S = t;
		path.updateCurrent = true;
		if (sine) {
			emit(
				context,
				Piece.curve(Geometry.add(a, {x: 0.326 * v.x, y: 0.512 * v.y}), Geometry.add(a, {x: 0.638 * v.x, y: v.y}), t)
			);
		} else {
			emit(
				context,
				Piece.curve(Geometry.add(a, {x: 0.362 * v.x, y: 0}), Geometry.add(a, {x: 0.674 * v.x, y: 0.488 * v.y}), t)
			);
		}
		var T = context.env.T;
		path.timer = {kind: "line", a: Geometry.apply(T, a), b: Geometry.apply(T, t)};
		// (\let\tikz@tangent\tikz@tangent@lookup, tikz.code.tex 3453, 3473)
		path.tangent = tangentLookup(context);
		placeLabels(context, r.labels);
	});
}

augment(AST.Path.Sin, {
	/** @spec Path⟦w'sin' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'sin' r⟧[run] */
		sineCurve(context, this.r, true);
	}
});

augment(AST.Path.Cos, {
	/** @spec Path⟦w'cos' r⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'cos' r⟧[run] */
		sineCurve(context, this.r, false);
	}
});

// (the statements in the middle of the path, not in a group: \tikz@@extra#1{#1\tikz@scan@next@command}, tikz.code.tex
// 2564; a path that they draw is a path of its own: section 38, issue-pgfextra-paths)
augment(AST.Path.Extra, {
	/** @spec Path⟦AST.Path.Extra(body)⟧ */
	evaluate: function (context) {
		/** @branch Path⟦AST.Path.Extra(body)⟧[run] */
		// (a level of the evaluation: Nested)
		const body = this.body;
		context.evaluation.nested(() => context.statements(body));
	}
});

augment(AST.Path.Svg, {
	// (the options of the operation in a group, then the path data in pt with Λ.T then, from the last point of the
	// path; the last and the saved positions are its end in the coordinates outside the group: \tikz@svg@@path@old,
	// tikzlibrarysvg.path.code.tex 17-31, \pgfpathsvg; it does not flush the waiting move nor forget the border of a
	// node, which the next operation uses)
	/** @spec Path⟦w'svg' opts data⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'svg' opts data⟧[run] */
		var path = context.pathEnv;
		var opts = this.opts,
			data = this.data;
		optionGroup(context, function () {
			Keys.styledOptions(context, [], opts);
			var back = Geometry.inverse(context.env.T);
			SvgPath.read(data, Geometry.apply(back, cur(context)), Geometry.apply(back, context.lastMove)).forEach(
				function (s) {
					if (s.op === "A") {
						/** @branch Path⟦w'svg' opts data⟧[if s が arc(c, va, vb, α, β)] */
						arcPieces(context, s.s, s.e, s.va, s.vb);
					} else {
						/** @branch Path⟦w'svg' opts data⟧[else of if s が arc(c, va, vb, α, β)] */
						emit(context, Piece.made(s));
					}
				}
			);
		});
		path.L = Geometry.apply(Geometry.inverse(context.env.T), cur(context));
		path.S = path.L;
		path.updateCurrent = true;
	}
});

augment(AST.Path.Options, {
	/** @spec Path⟦opts:<options>⟧ */
	evaluate: function (context) {
		/** @branch Path⟦opts:<options>⟧[run] */
		Keys.styledOptions(context, [], List.empty.prepend(this.opts));
	}
});

/**
 * OptionGroup(f): the group of the options of an operation (grid[…], circle[…], arc[…], parabola[…]): nothing goes
 * out, as TikZ assigns nothing again after these groups (\tikz@gridB, \tikz@circle@opt, \tikz@arc@opt and
 * \tikz@parabola@semifinal, tikz.code.tex 3303-3331, 3561-3570, 3650-3670, 3508-3530).
 */
function optionGroup(context: DrawingContext, f: () => void): void {
	context.pathGroup(f, function () {
		return [];
	});
}

augment(AST.Path.Scope, {
	/** @spec Path⟦'{' elems '}'⟧ */
	evaluate: function (context, place) {
		/** @branch Path⟦'{' elems '}'⟧[run] */
		var elems = this.elems;
		// (a group that the user wrote is a level of the evaluation: Nested)
		context.evaluation.nested(() => localPath(context, elems, place));
		return place;
	}
});

/**
 * LocalPath(elems, place): the elements elems as a scope of the path (PathScope and GroupElements): the inside of a
 * {…} of the path, and the local paths that TikZJax makes around the nodes that it places (labels and pins, the tokens
 * of a petri net, the arrow of an initial state). It is no level of the evaluation itself (Nested of section 17).
 */
/** @spec LocalPath */
export function localPath(context: DrawingContext, elems: List<AST.PathElemType>, place: PlaceNext = onPath): void {
	/** @branch LocalPath[run] */
	pathScope(context, function () {
		groupElements(context, elems, place);
	});
}

/** Round(segs): the marks of the rounded corners replaced by curves. */
export function round(segs: readonly PathPiece[]): PathData {
	var k = 0.5522847;
	// the segments without the marks, and the radius of the corner at the end of each
	var plain: Segment[] = [];
	var radius: (number | undefined)[] = [];
	var pending: number | undefined = undefined;
	for (var i = 0; i < segs.length; i++) {
		var s = segs[i];
		if (s.op === "R") {
			pending = s.r;
		} else {
			plain.push(s);
			radius.push(pending);
			pending = undefined;
		}
	}
	// the end point and the point before the end (original), and the first point, of each segment
	var ends: (Point | undefined)[] = [];
	var befores: (Point | undefined)[] = [];
	var starts: number[] = [];
	var startPoints: (Point | undefined)[] = [];
	var last: Point | undefined = undefined;
	var startIndex = -1;
	var startPoint: Point | undefined = undefined;
	for (var j = 0; j < plain.length; j++) {
		var x = plain[j];
		if (x.op === "M") {
			startIndex = j;
			startPoint = x.p;
		}
		starts.push(startIndex);
		startPoints.push(startPoint);
		befores.push(x.op === "C" ? x.c2 : last);
		var end: Point | undefined = x.op === "Z" ? (startPoint !== undefined ? startPoint : last) : x.p;
		ends.push(end);
		last = end;
	}
	var firstPointOf = function (y: Segment): Point | undefined {
		return y.op === "C" ? y.c1 : y.op === "L" ? y.p : undefined;
	};
	// the new segments: replacements of the ends, the curves after them, and the new starts
	var newEnd: (Point | undefined)[] = plain.map(function () {
		return undefined;
	});
	var curveAfter: (Segment | undefined)[] = plain.map(function () {
		return undefined;
	});
	var lineBefore: (Point | undefined)[] = plain.map(function () {
		return undefined;
	});
	var newStart: (Point | undefined)[] = plain.map(function () {
		return undefined;
	});
	for (var m = 0; m < plain.length; m++) {
		var r = radius[m];
		var xm = plain[m];
		if (r === undefined || xm.op === "M") {
			continue;
		}
		var B = ends[m],
			A = befores[m];
		if (B === undefined || A === undefined) {
			continue;
		}
		var yIndex = -1;
		if (xm.op === "Z") {
			for (var q = starts[m] + 1; q < plain.length; q++) {
				yIndex = q;
				break;
			}
		} else {
			yIndex = m + 1 < plain.length ? m + 1 : -1;
		}
		if (yIndex < 0 || plain[yIndex].op === "M") {
			continue;
		}
		var y = plain[yIndex];
		var F: Point | undefined;
		if (y.op === "Z") {
			if (xm.op === "Z") {
				continue;
			}
			F = startPoints[m];
		} else {
			F = firstPointOf(y);
		}
		if (F === undefined) {
			continue;
		}
		var S = Geometry.add(B, Geometry.mul(r, Geometry.unit(Geometry.sub(A, B))));
		var E = Geometry.add(B, Geometry.mul(r, Geometry.unit(Geometry.sub(F, B))));
		var curve: Segment = {
			op: "C",
			c1: Geometry.add(S, Geometry.mul(k, Geometry.sub(B, S))),
			c2: Geometry.add(E, Geometry.mul(k, Geometry.sub(B, E))),
			p: E
		};
		if (xm.op === "Z") {
			lineBefore[m] = S;
			curveAfter[m] = curve;
			newStart[starts[m]] = E;
		} else {
			newEnd[m] = S;
			curveAfter[m] = curve;
		}
	}
	var out: Segment[] = [];
	for (var n = 0; n < plain.length; n++) {
		var z = plain[n];
		var ne = newEnd[n],
			ns = newStart[n],
			lb = lineBefore[n],
			ca = curveAfter[n];
		if (z.op === "M") {
			out.push(ns !== undefined ? {op: "M", p: ns} : z);
		} else if (z.op === "Z") {
			if (lb !== undefined && ca !== undefined) {
				out.push({op: "L", p: lb});
				out.push(ca);
			}
			out.push(z);
		} else {
			if (ne !== undefined) {
				out.push(z.op === "L" ? {op: "L", p: ne} : {op: "C", c1: z.c1, c2: z.c2, p: ne});
			} else {
				out.push(z);
			}
			if (ca !== undefined) {
				out.push(ca);
			}
		}
	}
	return out;
}
