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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarycalc.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorepoints.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrary3d.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryperspective.code.tex
 *    tex/generic/pgf/basiclayer/pgfcoretransformations.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *    tikzlibraryperspective.code.tex: Copyright (c) 2019 Max Snippe,
 *    used under the LaTeX Project Public License 1.3c.
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the reading of the coordinates in two steps, the last and
 *    the saved positions of a path and their flags, the key turn, the key cm, and the coordinate systems (with the
 *    tangents and the intersections of lines and circles, the 3D coordinate systems, the planes of the canvas, the
 *    view and three point perspective), written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The coordinates of the evaluation (Part II of docs/tikz_language_specification.html, section 24, and the points
// of the paths of section 25): the points of the coordinates, the coordinate systems, calc, let, and the positions
// of a path that a point changes (Ρ.L, Ρ.S and their flags).

import {error, illegalState, notRight, unknownKind} from "../../../core/tikz/TikzError.js";
import {NameTable} from "../../../core/tikz/NameTable.js";
import type {Parser} from "../../../fp/Parsers.js";
import {List} from "../../../fp/List.js";
import {Option} from "../../../fp/Option.js";
import {AST, copied, isMissing} from "../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../input/tikz/TikzParser.js";
import {Degrees, TikzUtil} from "../../../util/tikz/TikzUtil.js";
import type {Constant} from "../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point, Transform, Rect} from "../../../util/tikz/Geometry.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import type {CsEntry, CsField, CsValues} from "../Env.js";
import {Code, Env, NO_VANISHING, CS_SOLUTION_KEY} from "../Env.js";
import type {AnchorValue, AngleValue, NumberValue, Homogeneous, RelativePoint, Vanishing} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import type {KeyArg} from "../Keys.js";
import {Read, readAngle, readOperand, withReadValue} from "../Read.js";
import {Transforms} from "../Transforms.js";
import {Anchor, COMPASS, ORIGIN, planAroundText, shapeOf} from "../NodeShapes.js";
import type {NodeRecord, NodeRef} from "../NodeShapes.js";
import {coordinateAt, rectangleGeometry, rectanglePath} from "../shapes/Core.js";
import {augment} from "./Kinds.js";
import type {Readable, ReadingScope} from "../../../input/tikz/TikzNodes.js";
import {followSpecs, giveRest, readKeyValue, setLetMeanings, withLetValues} from "../Macros.js";
import {keyPart} from "../Repositories.js";
import type {LetValues} from "../Macros.js";
import {collectOptions, degree, functionWithoutArguments, runTransforms} from "./Values.js";

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		interface Parsed {
			readCoordinateValues(context: DrawingContext): this;
		}
		namespace Path {
			interface Let {
				evaluate(context: DrawingContext): void;
			}
		}

		// Deferred(c): the point of a coordinate as a function: what is evaluated when it is read is evaluated now, the
		// rest when the function is called
		interface Coord {
			deferred(context: DrawingContext): () => Point;
		}
		// (a written value of a label position: its written form, which TikZ compares without expanding it, holds a control
		// sequence, so that it is no empty position; the value is not read)
		interface WrittenValue<T> {
			emptyPlace(): boolean;
		}
		// Relative(ce) of a coordinate expression and of a coordinate written alone
		interface CoordExpr {
			relative(context: DrawingContext): RelativePoint;
		}
		interface Coord {
			relative(context: DrawingContext): RelativePoint;
		}
		// whether a place (<anchor-place>: an expression or a name) is the empty position of a label
		interface Expr {
			emptyPlace(): boolean;
		}
		interface Name {
			emptyPlace(): boolean;
		}
		interface CoordExpr {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		// the form rel c of a coordinate expression in Relative (a coordinate written alone is one without + and ++)
		interface CoordExpr {
			relForm(): {rel: string; c: CoordPlaceType};
		}
		interface Coord {
			relForm(): {rel: string; c: CoordPlaceType};
		}
		// the k of Deferred⟦'(' opts body ')'⟧: whether the inside is <xy-coord> or <polar-coord>, which are made with Λ.X
		// and Λ.Y, so that x= and y= of the options act on them
		interface CsCoord {
			usesUnitVectors(): boolean;
		}
		interface CalcCoord {
			usesUnitVectors(): boolean;
			later(context: DrawingContext): () => Point;
		}
		// Terms⟦t⟧(op): the terms of calc that the item t of calc with the sign op is, as the value of a macro that
		// begins it decides (CalcTerms)
		interface CalcTerm {
			terms(context: DrawingContext, op: string): CalcTermWithSign[];
		}
		interface CalcLead {
			terms(context: DrawingContext, op: string): CalcTermWithSign[];
		}
		interface HV {
			usesUnitVectors(): boolean;
		}
		interface VH {
			usesUnitVectors(): boolean;
		}
		interface Polar {
			usesUnitVectors(): boolean;
		}
		// WordAngle(a): the angle of a <polar-angle>, which ReadAngle reads
		interface DirectionAngle {
			wordAngle(): Degrees;
		}
		interface ExpressionAngle {
			wordAngle(): AST.Expr;
		}
		interface XY {
			usesUnitVectors(): boolean;
		}
		interface NodeCoord {
			usesUnitVectors(): boolean;
		}
		// Later(b): the point of the inside of a coordinate as a function (Body(b) = Later(b)())
		interface CsCoord {
			later(context: DrawingContext): () => Point;
		}
		interface HV {
			later(context: DrawingContext): () => Point;
		}
		interface VH {
			later(context: DrawingContext): () => Point;
		}
		interface Polar {
			later(context: DrawingContext): () => Point;
		}
		interface XY {
			later(context: DrawingContext): () => Point;
		}
		interface NodeCoord {
			later(context: DrawingContext): () => Point;
		}
		// the first case of ToTarget(r) (and UnanchoredTargetName): use of the node coordinate of a coordinate with no
		// options, (a) or (a.north), or use of undefined for the other coordinates; a written value, a whole macro and
		// a value read call use in the scope of the macros of their value (NodeTargetUse)
		interface Coord {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface CalcCoord {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface CsCoord {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface HV {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface VH {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface Polar {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface XY {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		interface NodeCoord {
			nodeTarget<R>(context: DrawingContext, use: NodeTargetUse<R>): R;
		}
		// the coordinate case of the rows x, y, z and step of the table of the keys (the expression case is a value)
		interface Coord {
			unitVector(context: DrawingContext, axis: "X" | "Y" | "Z"): Point;
			gridStep(context: DrawingContext, axis: "x" | "y"): NumberValue;
		}
	}
}

// ======== 24. coordinates

/**
 * OptionsT(keys): the transformation of the options of a coordinate: from the identity, collected and run after the
 * options (\tikz@scan@handle@options, tikz.code.tex 5214-5218). It sets Λ.T, in a group of the caller (WithOpts).
 */
/** @spec OptionsT */
function optionsTransform(context: DrawingContext, keys: AST.KeyList): Transform {
	/** @branch OptionsT[run] */
	context.env.T = Geometry.identity;
	collectOptions(context, undefined, function () {
		Keys.keys(context, keys);
	});
	runTransforms(context);
	return context.env.T;
}

/**
 * WithOpts(opts, k, f): the point of f under the options: for k = xy (the inside is made with Λ.X and Λ.Y, <xy-coord>
 * and <polar-coord>, so that x= and y= of the options act on it) f is computed in the group of the options, for the
 * others before it.
 */
/** @spec WithOpts */
function withOpts(context: DrawingContext, opts: AST.Options, k: "xy" | "other", f: () => Point): Point {
	/** @branch WithOpts[run] */
	var N: Transform = Geometry.identity;
	var p: Point = {x: 0, y: 0};
	// (the options are in a group, which gives Ρ.border back: a point in them, shift={(1,0)}, does not change
	// whether the point is a border, \tikz@scan@handle@options, tikz.code.tex 5211-5223)
	if (k === "xy") {
		/** @branch WithOpts[if k = xy] */
		context.group(function () {
			N = optionsTransform(context, opts.keys);
			p = f();
		});
	} else {
		/** @branch WithOpts[else of if k = xy] */
		p = f();
		context.group(function () {
			N = optionsTransform(context, opts.keys);
		});
	}
	return Geometry.apply(N, p);
}

/**
 * ReadCsValue(v): a value of a coordinate computed in steps, read once (and its parts that hold points,
 * readCoordinateValues); the steps after it use it in the scope of its macros, so that a point in it that names one of
 * them is the recursion. A sibling value that uses the same macro has its own scope. The options and the key lists in
 * it are evaluated where the point is used.
 */
/** @spec ReadCsValue */
function readCsValue<T extends AST.Parsed>(context: DrawingContext, operand: Readable<T>): AST.ReadValue<T> {
	/** @branch ReadCsValue[run] */
	// (the copy is made in the scope of the macros of the value, which ReadOperand keeps with it: Here of the use)
	return withReadValue(context, operand, (read: T) => readOperand(context, read.readCoordinateValues(context)));
}

// (the copy of the value read whose parts that hold points are read by ReadCsValue, of each kind: the two ends of a line,
// the point of a coordinate expression, the body of a point, the two sides of |- and -|, the points of a calc; a value
// without such parts is itself, ReadCsValue)
augment(AST.Parsed, {
	readCoordinateValues: function () {
		return this;
	}
});

augment(AST.LinePair, {
	readCoordinateValues: function (context) {
		return copied(this, (line) => {
			line.a = readCsValue<AST.CoordExpr>(context, line.a);
			line.b = readCsValue<AST.CoordExpr>(context, line.b);
		});
	}
});

augment(AST.CalcCoord, {
	readCoordinateValues: function (context) {
		const term = (value: AST.CalcTerm): AST.CalcTerm =>
			new AST.CalcTerm(
				value.factor,
				readCalcPoint(context, value.c),
				value.mods.map(
					(mod) =>
						new AST.CalcMod(
							readCsValue<AST.Coord | AST.Expr>(context, mod.by),
							new AST.CalcTarget(mod.target.angle, readCalcPoint(context, mod.target.c))
						)
				)
			);
		return copied(this, (coord) => {
			// (the terms as the macros that begin them decide, CalcTerms, each read)
			const [first, ...rest] = calcTerms(context, coord.calc).map(({op, t}) => ({op, t: term(t)}));
			coord.calc = new AST.Calc(first.t, List.fromArray(rest));
		});
	},
	usesUnitVectors: function () {
		return false;
	},
	/** @spec Later⟦'$' calc '$'⟧ */
	later: function (context) {
		/** @branch Later⟦'$' calc '$'⟧[run] */
		var p = calc(context, this.calc);
		return known(useCoordinate(context, {point: p}));
	},
	nodeTarget: function (_context, use) {
		return use(undefined);
	}
});

// A written value of a place holds a control sequence, so it is no empty position.
augment(AST.WrittenValue, {
	emptyPlace: function () {
		return false;
	}
});

augment(AST.Coord, {
	readCoordinateValues: function (context) {
		return copied(this, (coord) => {
			coord.body = readCsValue<AST.CoordLiteral>(context, coord.body);
		});
	},
	relForm: function () {
		return {rel: "", c: this};
	},
	relative: function (context) {
		return relative(context, this.relForm());
	},
	// tikz@scan@options keeps the options until tikz@scan@handle@options applies them (tikz.code.tex 5206–5223).
	/** @spec Deferred⟦'(' opts body ')'⟧ */
	deferred: function (context) {
		/** @branch Deferred⟦'(' opts body ')'⟧[run] */
		// (the inside is read and computed in the scope of its macros; the options are written outside it)
		const {f, k} = withReadValue<AST.CoordLiteral, {f: () => Point; k: "xy" | "other"}>(
			context,
			this.body,
			(b, resume) => {
				const later = b.later(context);
				return {
					f: () => resume(later),
					k: b.usesUnitVectors()
						? /** @branch Deferred⟦'(' opts body ')'⟧[if b が <xy-coord> か <polar-coord>] */ "xy"
						: /** @branch Deferred⟦'(' opts body ')'⟧[else of if b が <xy-coord> か <polar-coord>] */ "other"
				};
			}
		);
		if (this.opts.isSome()) {
			/** @branch Deferred⟦'(' opts body ')'⟧[if opts ≠ ⊥] */
			return known(withOpts(context, this.opts.get, k, f));
		}
		return f;
	},
	// (the node of a coordinate without options: that of its body, read where it is used, WithReadValue)
	nodeTarget: function (context, use) {
		return this.opts.isSome() ? use(undefined) : withReadValue(context, this.body, (b) => b.nodeTarget(context, use));
	},
	// (x= and step= read the point by \tikz@scan@one@point: \tikz@handle@coordinate, tikz.code.tex 311, 473)
	unitVector: function (context) {
		return scanPoint(context, this, context.pathEnv.S);
	},
	// (the step of a point, step=(x,y): its x or its y where the grid reads it, as a length in pt, \tikz@step@point;
	// TikZ makes the point where the key is used, section 38, issue-step-point-at-grid)
	gridStep: function (context, axis) {
		var p = scanPoint(context, this, context.pathEnv.S);
		return AST.numberExpr(axis === "x" ? p.x : p.y, "pt").value(context);
	}
});

/** The interpretations of polar radii (pgfcorepoints.code.tex 646–665 and 692–713). */
interface PolarBasis {
	readRadius(c: DrawingContext, v: Readable<AST.Expr> | undefined): number;
	radii(x: () => number, y: () => number): Point;
	project(c: DrawingContext, p: Point): Point;
}

const canvasPolarBasis: PolarBasis = {
	readRadius: (c, v) => Read.length(c, csValue(v, "0pt")),
	radii: (x, y) => {
		var b = y();
		return {x: x(), y: b};
	},
	project: (_c, p) => p
};
const xyPolarBasis: PolarBasis = {
	readRadius: (c, v) => Read.number(c, csValue(v, "0")),
	radii: (x, y) => ({x: x(), y: y()}),
	project: (c, p) => xyzPoint(c, p.x, p.y, 0)
};

/** PolarComponents: evaluate the radii and then the direction in the chosen basis. */
function polarComponents(basis: PolarBasis, rx: () => number, ry: () => number, theta: () => number): Point {
	var radii = basis.radii(rx, ry);
	var direction = Geometry.dir(theta());
	return {x: radii.x * direction.x, y: radii.y * direction.y};
}

function polarPoint(
	context: DrawingContext,
	basis: PolarBasis,
	rx: () => number,
	ry: () => number,
	theta: () => number
): Point {
	return basis.project(context, polarComponents(basis, rx, ry, theta));
}

/** Body: evaluate the complete coordinate now, including its options. */
/** @spec Body */
function body(context: DrawingContext, coord: AST.CoordPartType): Point {
	/** @branch Body[run] */
	return withReadValue(context, coord, (c) => c.deferred(context)());
}

/** A point that is known when it is read. */
function known(p: Point): () => Point {
	return function () {
		return p;
	};
}

/**
 * The point of (v |- h): the x of v and the y of h, computed in this order; each side is a coordinate, read when the
 * coordinate around is read (\tikz@parse@vhdone, tikz.code.tex 5461-5468).
 */
/** Compose a point from two axis components, in the order in which the inputs are used. */
/** @spec PerpendicularPoint */
function perpendicular(first: () => Point, second: () => Point, axis: "x" | "y"): Point {
	const a = first();
	const b = second();
	return axis === "x" ? {x: a.x, y: b.y} : {x: b.x, y: a.y};
}

/** @spec Later⟦<vh-coord> p q⟧ */
function vertical(context: DrawingContext, v: AST.CoordPartType, h: AST.CoordPartType): () => Point {
	/** @branch Later⟦<vh-coord> p q⟧[run] */
	var p = context.group(() =>
		perpendicular(
			() => body(context, v),
			() => body(context, h),
			"x"
		)
	);
	return known(useCoordinate(context, {point: p}));
}

// Both sides use the same coordinate syntax and evaluation.
function readPerpendicularOperands<T extends AST.HV | AST.VH>(context: DrawingContext, value: T): T {
	return copied(value, (coord) => {
		coord.p = readCsValue<AST.Coord>(context, coord.p);
		coord.q = readCsValue<AST.Coord>(context, coord.q);
	});
}

augment(AST.HV, {
	readCoordinateValues: function (context) {
		return readPerpendicularOperands(context, this);
	},
	usesUnitVectors: function () {
		return false;
	},
	nodeTarget: function (_context, use) {
		return use(undefined);
	},
	// ((p -| q) is read as (q |- p): \tikz@parse@hvboth, tikz.code.tex 5437-5440)
	/** @spec Later⟦<hv-coord> p q⟧ */
	later: function (context) {
		/** @branch Later⟦<hv-coord> p q⟧[run] */
		return vertical(context, this.q, this.p);
	}
});

augment(AST.VH, {
	readCoordinateValues: function (context) {
		return readPerpendicularOperands(context, this);
	},
	usesUnitVectors: function () {
		return false;
	},
	nodeTarget: function (_context, use) {
		return use(undefined);
	},
	later: function (context) {
		return vertical(context, this.p, this.q);
	}
});

augment(AST.XY, {
	usesUnitVectors: function () {
		return true;
	},
	nodeTarget: function (_context, use) {
		return use(undefined);
	},
	later: function (context) {
		return this.z.isSome() ? xyzLater(context, this.x, this.y, this.z.get) : xyLater(context, this.x, this.y);
	}
});

/**
 * Later⟦<xy-coord> x y⟧: when it is read, TikZ finds the units of x and y by \pgfmathparse, and gives \pgfpoint{x}{y},
 * whose values are evaluated where it is used (\tikz@@@parse@regular, tikz.code.tex 5352-5371).
 */
/** @spec Later⟦<xy-coord> x y⟧ */
function xyLater(context: DrawingContext, x: AST.Expr, y: AST.Expr): () => Point {
	/** @branch Later⟦<xy-coord> x y⟧[run] */
	var ux = x.value(context).u;
	var uy = y.value(context).u;
	return useCoordinate(context, {
		point: function () {
			var a: number, b: number;
			if (!ux && uy) {
				// (y first when only y has a unit: \pgfpointadd{\pgfpoint{0pt}{y}}{\pgfpointxy{x}{0}}, 5366-5368)
				/** @branch Later⟦<xy-coord> x y⟧[if not ux and uy] */
				b = y.value(context).v;
				a = x.value(context).v;
			} else {
				/** @branch Later⟦<xy-coord> x y⟧[else of if not ux and uy] */
				a = x.value(context).v;
				b = y.value(context).v;
			}
			var env = context.env;
			return Geometry.add(
				ux
					? /** @branch Later⟦<xy-coord> x y⟧[if ux] */ {x: a, y: 0}
					: /** @branch Later⟦<xy-coord> x y⟧[else of if ux] */ Geometry.mul(a, env.X),
				uy
					? /** @branch Later⟦<xy-coord> x y⟧[if uy] */ {x: 0, y: b}
					: /** @branch Later⟦<xy-coord> x y⟧[else of if uy] */ Geometry.mul(b, env.Y)
			);
		}
	});
}

/**
 * Later⟦<xy-coord> x y z⟧: the three components are evaluated where the point is used (\tikz@parse@splitxyz, 5375-5377);
 * a unit is an error (section 38, issue-3d-units).
 */
/** @spec Later⟦<xy-coord> x y z⟧ */
function xyzLater(context: DrawingContext, xc: AST.Expr, yc: AST.Expr, zc: AST.Expr): () => Point {
	/** @branch Later⟦<xy-coord> x y z⟧[run] */
	return useCoordinate(context, {
		point: function () {
			var x = xc.value(context),
				y = yc.value(context),
				z = zc.value(context);
			if (x.u || y.u || z.u) {
				/** @branch Later⟦<xy-coord> x y z⟧[if x、y、z のどれかに単位がある] */
				throw error("the components of a 3D coordinate cannot have units");
			}
			return xyzPoint(context, x.v, y.v, z.v);
		}
	});
}

/**
 * XyzPoint(a, b, c): a point of three dimensions as a point of the picture (\pgfpointxyz). Every place that reads three
 * numbers makes its point here: the xyz coordinate, the coordinate systems xyz, xyz cylindrical, xyz spherical and three
 * point perspective, and the predefined planes. (A plane is a transformation of Λ.T, a view sets the unit vectors, and
 * perspective maps the numbers before this.)
 */
/** @spec XyzPoint */
export function xyzPoint(context: DrawingContext, a: number, b: number, c: number): Point {
	var env = context.env;
	return Geometry.add(Geometry.add(Geometry.mul(a, env.X), Geometry.mul(b, env.Y)), Geometry.mul(c, env.Z));
}

/** The words of <direction-name> that name a side of the compass by another word. */
const DIRECTION_SYNONYMS = {right: "east", up: "north", left: "west", down: "south"} as const;

// the angles of the direction names (a constant map of the words of <direction-name>): the angle of each point of the
// compass, an angle of TikZJax itself (x°, degrees in either trig format), by its name and by its other word
const directionAngles = new Map<string, Degrees>([
	...COMPASS.map((p) => [p.name, p.angle] as const),
	...TikzUtil.keysOf(DIRECTION_SYNONYMS).map(
		(w) => [w, COMPASS.find((p) => p.name === DIRECTION_SYNONYMS[w])!.angle] as const
	)
]);

/** DirectionName(d): the angle x° of the direction name d in the table. */
export function directionName(d: string): Degrees {
	var a = directionAngles.get(d);
	if (a === undefined) {
		// (<direction-name> reads the names of the table only)
		throw illegalState("there is no direction " + d);
	}
	return a;
}

// WordAngle(a): the angle of a <polar-angle> (of a polar coordinate, and of grow), which ReadAngle reads: that of a
// direction name, an angle of TikZJax itself, or the expression that the user wrote
augment(AST.DirectionAngle, {
	/** @spec WordAngle⟦AST.DirectionAngle(d)⟧ */
	wordAngle: function () {
		return directionName(this.name);
	}
});
augment(AST.ExpressionAngle, {
	/** @spec WordAngle⟦AST.ExpressionAngle(e)⟧ */
	wordAngle: function () {
		return this.expr;
	}
});

augment(AST.Polar, {
	usesUnitVectors: function () {
		return true;
	},
	nodeTarget: function (_context, use) {
		return use(undefined);
	},
	// (when it is read, TikZ finds the units of the radii by \pgfmathparse, and gives \pgfpointpolar{angle}{radii},
	// whose radii and then angle are evaluated where it is used (\tikz@@@parse@polar, tikz.code.tex 5303-5323;
	// \pgfpointpolar, pgfcorepoints.code.tex 646-659))
	/** @spec Later⟦<polar-coord> angle r⟧ */
	later: function (context) {
		/** @branch Later⟦<polar-coord> angle r⟧[run] */
		var angle = this.angle;
		var rx = this.r.a;
		var ry = this.r.b.getOrElse(this.r.a);
		var ux = Read.eval(context, rx).u;
		var uy = Read.eval(context, ry).u;
		if (ux !== uy) {
			// (TikZ stops too: "You cannot mix dimension and dimensionless values for polar coordinates", 5306-5318)
			/** @branch Later⟦<polar-coord> angle r⟧[if ux ≠ uy] */
			throw error("the radii of a polar coordinate must both have units or both not");
		}
		return useCoordinate(context, {
			point: function () {
				var theta = function (): number {
					return readAngle(context, angle.wordAngle());
				};
				return polarPoint(
					context,
					ux
						? /** @branch Later⟦<polar-coord> angle r⟧[if ux] */ canvasPolarBasis
						: /** @branch Later⟦<polar-coord> angle r⟧[else of if ux] */ xyPolarBasis,
					function () {
						return Read.eval(context, rx).v;
					},
					function () {
						return Read.eval(context, ry).v;
					},
					theta
				);
			}
		});
	}
});

/**
 * PpName(n): the name n with the prefix and the suffix of the names, whose ASTs are kept (.initial, tikz.code.tex
 * 952-953) and read here (\tikz@pp@name in an \edef, 956): Name(Λ.namePrefix) ++ n ++ Name(Λ.nameSuffix).
 */
/** @spec PpName */
export function ppName(context: DrawingContext, n: string): string {
	/** @branch PpName[run] */
	// (a name, the key of the table of the nodes: no text that is read again)
	return Read.name(context, context.env.namePrefix) + n + Read.name(context, context.env.nameSuffix);
}

/**
 * SetName(n): the effect of the key name, Λ.name ← PpName(n). Every operation that names a node (the key name, (n)
 * of a node, a pic and a calendar, the default names of the children, the intersections) names it here, so a name
 * in a pic has the prefix of the pic once.
 */
/** @spec SetName */
export function setName(context: DrawingContext, n: string): void {
	/** @branch SetName[run] */
	context.env.name = ppName(context, n);
	// (the id name of the object is its name: tikz.code.tex 951)
	context.env.idName = context.env.name;
}

/** The name n without the prefix and the suffix of the names, for a name made from the full name of a node. */
export function localName(context: DrawingContext, n: string): string {
	var prefix = Read.name(context, context.env.namePrefix),
		suffix = Read.name(context, context.env.nameSuffix);
	var m = prefix !== "" && n.startsWith(prefix) ? n.slice(prefix.length) : n;
	return suffix !== "" && m.endsWith(suffix) ? m.slice(0, m.length - suffix.length) : m;
}

Keys.define("/tikz/name", function (c, v) {
	setName(c, Read.name(c, v));
});

/** FindNode(name): the node of the name (with Λ.namePrefix first), resolved with the name it was found by. */
/** @spec FindNode */
export function findNode(context: DrawingContext, name: string): NodeRef {
	/** @branch FindNode[run] */
	var prefixed = ppName(context, name);
	var n = nodeNamed(context, prefixed);
	if (n !== undefined) {
		/** @branch FindNode[if NodeNamed(PpName(name)) ≠ ⊥] */
		return {name: prefixed, node: n};
	}
	return findNodeAsWritten(context, name);
}

/**
 * NodeNamed(name): the node of the name, as the macros \pgf@sh@ns@<name> of PGF, or undefined: in Γ.nodes, the
 * rectangle of a local bounding box with something counted in it (a node made after the key of that name is in
 * Γ.nodes and wins; the key removes a node made before it), or a defined node that is there now (section 28). Every
 * lookup of a node by its name uses it: FindNode, Border, the target of positioning, the ends of a to.
 */
export function nodeNamed(context: DrawingContext, name: string): NodeRecord | undefined {
	var n = context.nodes.get(name);
	if (n !== undefined) {
		return n;
	}
	var box = context.localBoxes.get(name);
	if (box !== undefined) {
		return rectangleNode(context, box);
	}
	var defined = definedNodes.get(name);
	return defined !== undefined ? defined(context) : undefined;
}

/** The nodes by their names (NodeNamed), as a table of names. */
export function nodeTable(context: DrawingContext): NameTable<NodeRecord> {
	return new NameTable("node", {
		get: function (name: string) {
			return nodeNamed(context, name);
		}
	});
}

/**
 * FindNodeAsWritten(name): the name in Γ.nodes as it is written, without Λ.namePrefix: the nodes of barycentric,
 * tangent and intersection cs, which TikZ looks up without \tikz@pp@name (\pgfpointanchor{#1} of \tikz@bary@dolist
 * and \pgf@sh@ns@#3 of \tikz@cs@unpack, tikz.code.tex 5051-5058, 5123-5133).
 */
/** @spec FindNodeAsWritten */
export function findNodeAsWritten(context: DrawingContext, name: string): NodeRef {
	/** @branch FindNodeAsWritten[run] */
	return {name: name, node: nodeTable(context).get(name)};
}

/**
 * The defined nodes (section 28), made when they are looked for, as the saved points of PGF that are macros
 * (\pgf@sh@np@<name>, pgfmoduleshapes.code.tex 1106-1133); undefined when there is none now. A constant map of
 * names, which NodeNamed tries after the nodes of the picture (the rows of the table of the nodes, nodeTable).
 */
const definedNodes = new Map(
	Object.entries<(context: DrawingContext) => NodeRecord | undefined>({
		// (at the last move-to, \pgfsyssoftpath@lastmoveto)
		"current subpath start": function (context) {
			return pointNode(context.lastMove);
		},
		// (the bounding box of the picture so far, \pgf@picminx …; in a cell of a matrix, that of the cell)
		"current bounding box": function (context) {
			var bb = context.currentBox().rect;
			return bb !== undefined ? rectangleNode(context, bb) : undefined;
		},
		// (the range of the path so far, \pgf@pathminx …)
		"current path bounding box": function (context) {
			var bbox = context.pathEnv.bbox;
			return bbox !== undefined ? rectangleNode(context, bbox) : undefined;
		},
		// (the range of the path in its path picture, local to it: tikz.code.tex 2346-2371)
		"path picture bounding box": function (context) {
			var bb = context.env.pathPictureBox;
			return bb !== undefined ? rectangleNode(context, bb) : undefined;
		}
	})
);

/**
 * A rectangle node whose plan is PlanAroundText of the box of the corners of the rectangle in the canvas
 * (RectangleGeometry with RectanglePath and no outer sep), with the identity as its transformation and no boxes
 * (current bounding box, current path bounding box, path picture bounding box, a local bounding box:
 * pgfmoduleshapes.code.tex 1113-1131, 1147-1154, tikz.code.tex 2359-2365). 1ex is that of the current font, as PGF finds
 * it when the anchor is looked up (1026-1027).
 */
function rectangleNode(context: DrawingContext, bb: Rect): NodeRecord {
	var sw = {x: bb.x0, y: bb.y0},
		ne = {x: bb.x1, y: bb.y1};
	var plan = planAroundText(
		context.env.fontMetrics().ex,
		rectangleGeometry(sw, ne, rectanglePath(sw, ne, ORIGIN)),
		"at east and west"
	);
	return {shape: "rectangle", sh: shapeOf({}, plan), M: Geometry.identity};
}

/**
 * A coordinate node whose plan is CoordinateAt(p) of the point p of the canvas, with the identity as its
 * transformation (current subpath start: pgfmoduleshapes.code.tex 1105-1111).
 */
function pointNode(p: Point): NodeRecord {
	return {shape: "coordinate", sh: shapeOf({}, coordinateAt(p)), M: Geometry.identity};
}

/** The use of the node that a target names alone (NodeTarget), or of none, in the scope of the macros of the target. */
export type NodeTargetUse<R> = (node: AST.NodeCoord | undefined) => R;

/**
 * AnchorOf(a): the anchor that a means: an angle (a number, an expression), else a name, which ShapeAnchor looks up
 * in the anchors of the shape (NodeShape.anchor; a name that the shape does not have is an unknown anchor:
 * \pgf@sh@reanchor gives it to pgfmath as an angle, pgfmoduleshapes.code.tex 487-498, which stops).
 */
/** @spec AnchorOf */
export function anchorOf(context: DrawingContext, a: AnchorValue): Anchor {
	/** @branch AnchorOf[run] */
	switch (a.kind) {
		case "angle":
			/** @branch AnchorOf[case a: 数] */
			return a;
		case "expr":
			/** @branch AnchorOf[case a: 数式] */
			// (an expression is an angle: a name with a macro is in the written value that holds it, read as a name there)
			return Anchor.angle(readAngle(context, a));
		case "named":
			/** @branch AnchorOf[case a: TikZJax が決めた名前] */
			return a;
		case "name":
			/** @branch AnchorOf[case a: <anchor-place> の名前] */
			// (Name drops the spaces after it; an anchor that no label decided is the name @auto, AUTO_ANCHOR, which no
			// shape has, so that it is an unknown anchor, as TikZ looks up the anchor of the word @auto, \tikz@auto@text)
			// (the name, with the angle that it is as an expression when it is a function without arguments of the place:
			// read only where the shape has no anchor of the name, ShapeAnchor and LabelAngle, as \pgf@sh@reanchor,
			// pgfmoduleshapes.code.tex 487-498)
			var n = Read.name(context, a);
			return Anchor.named(n, functionWithoutArguments(context, n));
		default:
			throw unknownKind(a);
	}
}

augment(AST.Expr, {
	emptyPlace: function () {
		return false;
	}
});

augment(AST.Name, {
	// (the empty position of a label, <label-pos>)
	emptyPlace: function () {
		return this.parts.isEmpty;
	}
});

/** NodeAnchor(N, a) in the canvas: N.M(ShapeAnchor(N.sh, a)). */
/** @spec NodeAnchor */
export function nodeAnchor(context: DrawingContext, N: NodeRecord, a: AnchorValue): Point {
	return Geometry.apply(N.M, N.sh.shapeAnchor(anchorOf(context, a)));
}

augment(AST.NodeCoord, {
	usesUnitVectors: function () {
		return false;
	},
	nodeTarget: function (_context, use) {
		return use(this);
	},
	// (the node is found when the coordinate is read: \tikz@parse@node, tikz.code.tex 5383-5400)
	/** @spec Later⟦<node-coord> name anchor⟧ */
	later: function (context) {
		/** @branch Later⟦<node-coord> name anchor⟧[run] */
		return known(useCoordinate(context, namedCoordinate(context, this.name, this.anchor.getOrElse(undefined))));
	}
});

/** The point and, when the coordinate denotes a boundary, the node it belongs to. */
interface CoordinateResult<P = Point> {
	point: P;
	border?: NodeRef;
}

export function useCoordinate<P>(context: DrawingContext, result: CoordinateResult<P>): P {
	context.pathEnv.border = result.border;
	return result.point;
}

/** @spec NamedCoordinate */
function namedCoordinate(
	context: DrawingContext,
	name: Readable<AST.Name>,
	anchor: AnchorValue | undefined
): CoordinateResult {
	/** @branch NamedCoordinate[run] */
	return refPoint(context, findNode(context, Read.name(context, name)), anchor);
}

/** RefPoint: an unanchored shape supplies its center and boundary (tikz.code.tex 5383–5400). */
/** @spec RefPoint */
export function refPoint(context: DrawingContext, ref: NodeRef, anchor: AnchorValue | undefined): CoordinateResult {
	var node = ref.node;
	var point = Geometry.apply(
		Geometry.inverse(context.env.T),
		nodeAnchor(context, node, anchor ?? Anchor.named("center"))
	);
	return {point, border: anchor === undefined && node.shape !== "coordinate" ? ref : undefined};
}

augment(AST.CsCoord, {
	usesUnitVectors: function () {
		return false;
	},
	nodeTarget: function (_context, use) {
		return use(undefined);
	},
	/** @spec Later⟦<cs-coord> name list⟧ */
	later: function (context) {
		/** @branch Later⟦<cs-coord> name list⟧[run] */
		var name = csName(Read.word(context, this.name));
		var system = coordinateSystems.get(name);
		return known(coordSystem(context, name, () => system(context, name, this.list.span)));
	}
});

/** Evaluate the grammar's coordinate operation inside its own group. Only its result supplies the boundary. */
/** @spec CoordSystem */
function coordSystem(context: DrawingContext, name: string, evaluate: () => CoordinateResult): Point {
	/** @branch CoordSystem[run] */
	var result = context.group(evaluate);
	return finitePoint(useCoordinate(context, result), "the point of the coordinate system '" + name + "'");
}

/**
 * FinitePoint(p): p, which is an error when one of its coordinates is not a finite number: a point that cannot be
 * computed, or one beyond the numbers of JavaScript in pt ((2^1023,0) in cm), where TikZ stops (Dimension too large).
 * Every point that is read passes here (AtBase), and every point of a path when it is put in the path (EmitCanvas).
 */
export function finitePoint(p: Point, what: string): Point {
	if (!isFinite(p.x) || !isFinite(p.y)) {
		throw error(what + " is not a finite point");
	}
	return p;
}

/** The name of a coordinate system, as TeX reads it: its spaces are one space, and none at its ends. */
export function csName(text: string): string {
	return TikzUtil.trim(text).replace(/\s+/g, " ");
}

/** Apply the keys over inherited bindings, after restoring this system's own defaults. */
/** @spec CsKeys */
function csKeysOf(context: DrawingContext, reset: readonly CsField[], keys: AST.KeyList): void {
	/** @branch CsKeys[run] */
	context.env.csOperands = context.env.csOperands.without(reset);
	Keys.keys(context, keys, "/tikz/cs/");
}

type CsDiagnostic = {kind: "error"; error: unknown};
// (an operand read: the value that its macro gives, read, is no whole macro)
type CsRead<T> = AST.ReadValue<Exclude<T, AST.WholeMacro>>;
type CsReading<T> = {kind: "value"; value: CsRead<T>} | CsDiagnostic;
type CsArguments = {[K in CsField]?: CsReading<CsValues[K]>};
// (the operands that a coordinate system of keys gets: those given, each read, and those that it requires)
type CsOperandValues<K extends CsField> = {[F in CsField]?: CsRead<CsValues[F]>} & {
	[F in K]: CsRead<CsValues[F]>;
};

function readCsOperand<K extends CsField>(
	context: DrawingContext,
	result: CsArguments,
	field: K,
	value: KeyArg<CsValues[K]>
): void {
	result[field] = {kind: "value", value: readCsValue<AST.Parsed>(context, value)} as CsArguments[K];
}

/** Open the selected operands in assignment order, before resolving nodes or evaluating geometry. */
/** @spec ReadCsOperands */
function readCsOperands(context: DrawingContext, fields: readonly CsField[], choice: boolean): CsArguments {
	/** @branch ReadCsOperands[run] */
	const result: CsArguments = {};
	for (const [field, binding] of context.env.csOperands.entries()) {
		const selected = field === "solution" ? choice : fields.includes(field);
		if (selected) {
			/** @branch ReadCsOperands[if field ∈ fields or (field = solution and choice)] */
			try {
				const value = field === "solution" ? Keys.readStoredKey(context, binding) : binding;
				readCsOperand(context, result, field, value);
			} catch (error) {
				if (field !== "solution" && result.solution?.kind !== "error") {
					/** @branch ReadCsOperands[if その診断が solution 以外で、先に保留した診断がない] */
					throw error;
				}
				result[field] = {kind: "error", error};
			}
		}
	}
	return result;
}

/** The value of a key of a coordinate system, or the expression of its initial value. */
function csValue<S extends string>(x: Readable<AST.Expr> | undefined, initial: Constant<S>): Readable<AST.Expr> {
	return x !== undefined ? x : Code.xFull(initial);
}

/** Center(N): the center of a resolved node in the coordinates of the picture (\pgfpointanchor{n}{center}). */
/** @spec Center */
function center(context: DrawingContext, N: NodeRecord): Point {
	return Geometry.apply(Geometry.inverse(context.env.T), nodeAnchor(context, N, Anchor.named("center")));
}

/**
 * The polar point of the keys of canvas polar, whose radii are lengths (\pgfpointpolar), and of xy polar, whose radii
 * are numbers along Λ.X and Λ.Y (\pgfpointpolarxy): tikz.code.tex 5005-5021.
 */
/** @spec PolarOfKeys */
function polarOfKeys(context: DrawingContext, basis: PolarBasis, operands: CsOperandValues<never>): Point {
	/** @branch PolarOfKeys[run] */
	return polarPoint(
		context,
		basis,
		() => basis.readRadius(context, operands.xRadius),
		() => basis.readRadius(context, operands.yRadius),
		() => readAngle(context, operands.angle ?? Degrees.of(0))
	);
}

/** @spec ReadXYZ */
function readXYZ(context: DrawingContext, operands: CsOperandValues<never>): [number, number, number] {
	/** @branch ReadXYZ[run] */
	return [
		Read.number(context, csValue(operands.x, "0")),
		Read.number(context, csValue(operands.y, "0")),
		Read.number(context, csValue(operands.z, "0"))
	];
}

type CsRequired<K extends CsField> = {fields: readonly K[]; diagnostic: string};

/** Check for absent bindings without opening any of their values. */
/** @spec RequiredCs */
function requiredCs(context: DrawingContext, required: CsRequired<CsField>): void {
	if (required.fields.some((field) => !context.env.csOperands.has(field))) {
		throw error(required.diagnostic);
	}
}

/**
 * A coordinate system: the point of its list, written after cs: (s), which it reads by its one list rule as the value
 * of the key "n cs" (ReadKeyValue: a list that is one macro, with or without arguments, is expanded once and read by
 * the same rule, ReadWholeMacro).
 */
type CsDefinition = (context: DrawingContext, n: string, s: AST.SourceSpan) => CoordinateResult;

/** The system whose list rule is R, and the point of the list read. */
function listSystem<T extends AST.Parsed>(
	R: () => Parser<T>,
	point: (context: DrawingContext, list: T) => CoordinateResult
): CsDefinition {
	return (context, n, s) =>
		withReadValue(context, readKeyValue(n + " cs", R, keyPart(s)), (list: T) => point(context, list));
}
type CsInputs<K extends CsField> = {
	required?: CsRequired<K>;
	optional?: (context: DrawingContext) => readonly CsField[];
};

function csDefinition<K extends CsField>(
	reset: readonly CsField[],
	inputs: CsInputs<K>,
	choice: boolean,
	finish: (context: DrawingContext, args: CsArguments) => CoordinateResult
): CsDefinition {
	return listSystem(TikzParser.csKeyList, (context, keys) => {
		csKeysOf(context, reset, keys);
		const required = inputs.required;
		if (required !== undefined) requiredCs(context, required);
		const fields = [...(required?.fields ?? []), ...(inputs.optional?.(context) ?? reset)];
		return finish(context, readCsOperands(context, fields, choice));
	});
}

function keyedSystem<K extends CsField = never>(
	reset: readonly CsField[],
	point: (context: DrawingContext, operands: CsOperandValues<K>, read: CsArgument<K>) => CoordinateResult,
	inputs: CsInputs<K> = {}
): CsDefinition {
	return csDefinition(reset, inputs, false, (c, args) => {
		// The read has already reported any diagnostic. Every required field is present.
		const values = Object.fromEntries(
			Object.entries(args).map(([field, reading]) => [field, csArgument<CsValues[CsField]>(reading, field)])
		);
		return point(c, values as CsOperandValues<K>, (field) => csArgument(args[field], field));
	});
}

type CsPlan = {kind: "single"; point: () => Point} | {kind: "choice"; point: (solution: AST.Expr) => Point};
type CsArgument<K extends CsField> = <F extends K>(field: F) => CsRead<CsValues[F]>;

function csArgument<T>(reading: CsReading<T> | undefined, field: string): CsRead<T> {
	if (reading === undefined) throw illegalState("a coordinate calculation has no operand " + field);
	if (reading.kind === "error") throw reading.error;
	return reading.value;
}

function firstCsDiagnostic(args: CsArguments, includeSolution: boolean): CsDiagnostic | undefined {
	for (const [field, reading] of Object.entries(args)) {
		if (reading.kind === "error" && (field !== "solution" || includeSolution)) return reading;
	}
	return undefined;
}

/** Select the calculation once, passing the same resolved nodes on to its geometry. */
/** @spec ResolveCs */
function resolveCs<K extends CsField>(
	context: DrawingContext,
	args: CsArguments,
	resolve: (context: DrawingContext, read: CsArgument<K>, fields: readonly CsField[]) => CsPlan
): CoordinateResult {
	const read: CsArgument<CsField> = (field) => csArgument(args[field], field);
	let plan: CsPlan;
	try {
		plan = resolve(context, read, Object.keys(args) as CsField[]);
	} catch (error) {
		// An unresolved object cannot establish that the solution is unused.
		const diagnostic = firstCsDiagnostic(args, true);
		throw diagnostic === undefined ? error : diagnostic.error;
	}
	const diagnostic = firstCsDiagnostic(args, plan.kind === "choice");
	if (diagnostic !== undefined) throw diagnostic.error;
	return {point: plan.kind === "single" ? plan.point() : withReadValue(context, read("solution"), plan.point)};
}

function resolvedSystem<K extends CsField>(
	required: CsRequired<K>,
	resolve: (context: DrawingContext, read: CsArgument<K>, fields: readonly CsField[]) => CsPlan
): CsDefinition {
	return csDefinition([], {required}, true, (c, args) => resolveCs(c, args, resolve));
}

const xyzFields: readonly CsField[] = ["x", "y", "z"];
const polarFields: readonly CsField[] = ["angle", "xRadius", "yRadius"];
const perspective = keyedSystem(xyzFields, threePointPerspective);
const polar = keyedSystem(polarFields, xyPolar);

/** Coordinate systems whose operands are supplied by a key list. */
const coordinateSystems = new NameTable(
	"coordinate system",
	new Map(
		Object.entries<CsDefinition>({
			"barycentric": listSystem(TikzParser.baryList, barycentric),
			"canvas": keyedSystem(
				["x", "y"],
				/** @spec CS[canvas] */
				function (c, o) {
					/** @branch CS[canvas][run] */
					return {point: {x: Read.length(c, csValue(o.x, "0pt")), y: Read.length(c, csValue(o.y, "0pt"))}};
				}
			),
			"xyz": keyedSystem(
				xyzFields,
				/** @spec CS[xyz] */
				function (c, o) {
					/** @branch CS[xyz][run] */
					return {point: xyzPoint(c, ...readXYZ(c, o))};
				}
			),
			"xyz cylindrical": keyedSystem(
				[...polarFields, "z"],
				/** @spec CS[xyz cylindrical] */
				function (c, o) {
					/** @branch CS[xyz cylindrical][run] */
					const radius = () => xyPolarBasis.readRadius(c, o.xRadius);
					const p = polarComponents(xyPolarBasis, radius, radius, () => readAngle(c, o.angle ?? Degrees.of(0)));
					return {point: xyzPoint(c, p.x, p.y, Read.number(c, csValue(o.z, "0")))};
				},
				{optional: () => ["angle", "xRadius", "z"]}
			),
			"xyz spherical": keyedSystem(
				[...polarFields, "latitude"],
				/** @spec CS[xyz spherical] */
				function (c, o) {
					/** @branch CS[xyz spherical][run] */
					const lon = Geometry.dir(readAngle(c, o.angle ?? Degrees.of(0)));
					const lat = Geometry.dir(readAngle(c, o.latitude ?? Degrees.of(0)));
					const r = Read.number(c, csValue(o.xRadius, "0"));
					return {point: xyzPoint(c, r * lat.x * lon.y, r * lat.x * lon.x, r * lat.y)};
				},
				{optional: () => ["angle", "latitude", "xRadius"]}
			),
			"three point perspective": perspective,
			"tpp": perspective,
			"canvas polar": keyedSystem(
				polarFields,
				/** @spec CS[canvas polar] */
				function (c, o) {
					/** @branch CS[canvas polar][run] */
					return {point: polarOfKeys(c, canvasPolarBasis, o)};
				}
			),
			"xyz polar": polar,
			"xy polar": polar,
			"node": keyedSystem(
				["name", "anchor", "angle"],
				/** @spec CS[node] */
				function (c, o) {
					/** @branch CS[node][run] */
					// (the anchor or the angle, read by an earlier step, is used in the scope of its macros: section 20,
					// WithReadValue)
					var place = o.anchor ?? o.angle;
					return place === undefined
						? namedCoordinate(c, o.name, undefined)
						: withReadValue(c, place, (p) => namedCoordinate(c, o.name, p));
				},
				{
					required: {fields: ["name"], diagnostic: "the node coordinate system needs a name"},
					optional: (c) => [c.env.csOperands.has("anchor") ? "anchor" : "angle"]
				}
			),
			"tangent": resolvedSystem(
				{fields: ["node", "point"], diagnostic: "the tangent coordinate system needs a node and a point"},
				/** @spec CS[tangent] */
				function (c, read) {
					/** @branch CS[tangent][run] */
					const node = findNodeAsWritten(c, Read.name(c, read("node"))).node;
					const tangent = tangents.get(node.shape);
					if (tangent === undefined) {
						/** @branch CS[tangent][if N.shape ∉ Tangent] */
						throw error("I do not know how to compute the tangent to a " + node.shape);
					}
					return tangent(c, node, () => scanPoint(c, read("point"), c.pathEnv.S));
				}
			),
			"intersection": resolvedSystem(
				{fields: ["first", "second"], diagnostic: "the intersection coordinate system needs two lines or nodes"},
				/** @spec CS[intersection] */
				function (c, read, order) {
					/** @branch CS[intersection][run] */
					// Resolve the operands in assignment order. Line endpoints are still deferred.
					const fields = order.filter((field) => field === "first" || field === "second");
					const objects = Object.fromEntries(fields.map((field) => [field, csObject(c, read(field))]));
					const a = objects.first;
					const b = objects.second;
					if (a.kind === "line" && b.kind === "line") {
						/** @branch CS[intersection][if a と b がともに直線] */
						return {kind: "single", point: () => intersectLines(a.points(), b.points())};
					}
					if (isCircle(a) && isCircle(b)) {
						/** @branch CS[intersection][if a と b がともに円ノード] */
						return {kind: "choice", point: (s) => intersectCircles(c, a.node, b.node, s)};
					}
					if (a.kind === "line" && isCircle(b)) {
						/** @branch CS[intersection][if a が直線で b が円ノード] */
						return {kind: "choice", point: (s) => lineCircle(c, a.points(), b.node, s)};
					}
					if (isCircle(a) && b.kind === "line") {
						/** @branch CS[intersection][if a が円ノードで b が直線] */
						return {kind: "choice", point: (s) => lineCircle(c, b.points(), a.node, s)};
					}
					throw error(
						"I do not know how to compute the intersection of a " + objectType(a) + " and a " + objectType(b)
					);
				}
			),
			"perpendicular": keyedSystem(
				[],
				/** @spec CS[perpendicular] */
				function (c, _o, read) {
					/** @branch CS[perpendicular][run] */
					return {
						point: perpendicular(
							() => scanPoint(c, read("hLine"), c.pathEnv.S),
							() => scanPoint(c, read("vLine"), c.pathEnv.S),
							"y"
						)
					};
				},
				{required: {fields: ["hLine", "vLine"], diagnostic: "the perpendicular coordinate system needs two lines"}}
			)
		})
	)
);

// (the weighted centers of the nodes, divided by the sum of the weights, tikz.code.tex 5110-5133; the empty items are
// left out; a sum of weights of 0 is a point that cannot be computed, as TikZ stops with an error of pgfmath)
/** @spec CS[barycentric] */
function barycentric(context: DrawingContext, list: AST.BaryList): CoordinateResult {
	/** @branch CS[barycentric][run] */
	var sum: Point = {x: 0, y: 0},
		w = 0;
	list.items.foreach(function (o) {
		o.foreach(function (it) {
			var c = center(context, findNodeAsWritten(context, Read.name(context, it.name)).node);
			var k = Read.number(context, it.w);
			sum = Geometry.add(sum, Geometry.mul(k, c));
			w += k;
		});
	});
	return {point: Geometry.mul(1 / w, sum)};
}

/**
 * An object of intersection cs: a line, whose points are scanned when the intersection is computed, or a node, whose
 * type is the name of its shape (\tikz@cs@unpack, tikz.code.tex 5051-5058).
 */
type CsObject = {kind: "line"; points: () => [Point, Point]} | {kind: "node"; node: NodeRecord};

function isCircle(object: CsObject): object is {kind: "node"; node: NodeRecord & {shape: "circle"}} {
	return object.kind === "node" && object.node.shape === "circle";
}

function objectType(object: CsObject): string {
	return object.kind === "line" ? "line" : object.node.shape;
}

/**
 * CsObject(v): the object of the value of first line, first node, second line or second node. The two points of a line
 * are scanned when the intersection is computed (\tikz@parse@line), in the group of the coordinate system, so that a
 * node does not make the point a border (\pgf@process of \tikzdeclarecoordinatesystem, tikz.code.tex 4980-4987).
 */
/** @spec CsObject */
function csObject(context: DrawingContext, operand: AST.ReadValue<AST.LinePair | AST.Name>): CsObject {
	/** @branch CsObject[run] */
	return withReadValue(context, operand, (x: AST.LinePair | AST.Name, resume) => objectOf(context, x, resume));
}

/** The object of a line or a node read (CsObject): the points of a line are scanned in the scope of its macros. */
function objectOf(context: DrawingContext, x: AST.LinePair | AST.Name, resume: ReadingScope): CsObject {
	switch (x.kind) {
		case "line":
			return {
				kind: "line",
				points: () =>
					resume(() => [scanPoint(context, x.a, context.pathEnv.S), scanPoint(context, x.b, context.pathEnv.S)])
			};
		case "name":
			var N = findNodeAsWritten(context, Read.name(context, x)).node;
			return {kind: "node", node: N};
		default:
			throw unknownKind(x);
	}
}

/**
 * The side of a solution of tangent cs and intersection cs: 1 for the first, -1 for the second (a solution above 1:
 * \ifnum\pgfkeysvalueof{/tikz/cs/solution}>1, tikzlibrarycalc.code.tex 450, 595; the circles of PGF take any
 * solution other than 1 as the second, \ifnum#5=1, pgfcorepoints.code.tex 397).
 */
function solutionSign(solution: number): number {
	return solution > 1 ? -1 : 1;
}

/** Read the solution only in a construction that selects between two points. */
/** @spec Solution */
function solution(context: DrawingContext, value: AST.Expr): number {
	/** @branch Solution[run] */
	return Read.number(context, value);
}

/** The center of a circle node in the canvas and its radius (the x of its east anchor from the center). */
function canvasCircle(context: DrawingContext, N: NodeRecord): {c: Point; r: number} {
	var c = nodeAnchor(context, N, Anchor.named("center"));
	return {c: c, r: nodeAnchor(context, N, Anchor.named("east")).x - c.x};
}

/**
 * The intersection of a line (in the coordinates of the picture) and a circle node, in the canvas: the foot of the
 * perpendicular from the center to the line, then along the line by the half chord, backward for a solution above 1
 * (\tikz@intersect@line@and@circle, tikzlibrarycalc.code.tex 513-609).
 */
/** @spec LineCircle */
function lineCircle(context: DrawingContext, line: [Point, Point], N: NodeRecord, choice: AST.Expr): Point {
	/** @branch LineCircle[run] */
	var T = context.env.T;
	var k = canvasCircle(context, N);
	var a = Geometry.sub(Geometry.apply(T, line[0]), k.c),
		b = Geometry.sub(Geometry.apply(T, line[1]), k.c);
	var d = Geometry.unit(Geometry.sub(b, a));
	var f = Geometry.add(a, Geometry.mul(-(a.x * d.x + a.y * d.y), d));
	// (0 when negative, as a dimension: \ifdim\pgf@xb<0pt, tikzlibrarycalc.code.tex 588-590)
	var h = Math.sqrt(TikzUtil.maxDimension(0, k.r * k.r - (f.x * f.x + f.y * f.y)));
	// (TikZ gives the foot itself for a solution above 1: section 38, issue-intersection-second-solution)
	var q = Geometry.add(k.c, Geometry.add(f, Geometry.mul(solutionSign(solution(context, choice)) * h, d)));
	return Geometry.apply(Geometry.inverse(T), q);
}

/** The intersection of two lines (pgfcorepoints.code.tex 197–262). */
/** @spec Intersect[line, line] */
function intersectLines(p: [Point, Point], q: [Point, Point]): Point {
	var r = Geometry.sub(p[1], p[0]),
		s = Geometry.sub(q[1], q[0]);
	var den = r.x * s.y - r.y * s.x;
	if (den === 0) {
		throw error("the lines of the intersection coordinate system are parallel");
	}
	var w = Geometry.sub(q[0], p[0]);
	return Geometry.add(p[0], Geometry.mul((w.x * s.y - w.y * s.x) / den, r));
}

/** Intersections in the canvas (pgfcorepoints.code.tex 280–422). */
/** @spec Intersect[circle, circle] */
function intersectCircles(context: DrawingContext, a: NodeRecord, b: NodeRecord, choice: AST.Expr): Point {
	/** @branch Intersect[circle, circle][run] */
	var m = canvasCircle(context, a),
		n = canvasCircle(context, b);
	var e = n.c.x - m.c.x,
		f = n.c.y - m.c.y;
	var p = Math.hypot(e, f);
	var k = (p * p + m.r * m.r - n.r * n.r) / (2 * p);
	var h = Math.sqrt(m.r * m.r - k * k);
	var sign =
		solution(context, choice) === 1
			? /** @branch Intersect[circle, circle][if Solution(s) = 1] */ 1
			: /** @branch Intersect[circle, circle][else of if Solution(s) = 1] */ -1;
	var q = {x: m.c.x + (e * k) / p + (sign * f * h) / p, y: m.c.y + (f * k) / p - (sign * e * h) / p};
	return Geometry.apply(Geometry.inverse(context.env.T), q);
}

/** three point perspective and tpp (one coordinate system, \tikzaliascoordinatesystem): tikzlibraryperspective.code.tex 47-52. */
/** @spec CS[three point perspective] */
function threePointPerspective(context: DrawingContext, operands: CsOperandValues<never>): CoordinateResult {
	/** @branch CS[three point perspective][run] */
	return {point: perspectivePoint(context, ...readXYZ(context, operands))};
}

/**
 * PerspectivePoint(x, y, z): the point of three point perspective (\pgfpointperspectivexyz, tikzlibraryperspective.code.tex
 * 30-45): the homogeneous point x p + y q + z r + (0, 0, 0, 1) of the columns of Λ.vanishing, divided by its w. A
 * projective map takes lines to lines, so that the segment between two mapped points is the image of the segment in
 * three dimensions; w = 0 gives a point that is not finite (CoordSystem stops on it, as TikZ stops on the division).
 */
/** @spec PerspectivePoint */
function perspectivePoint(context: DrawingContext, x: number, y: number, z: number): Point {
	var v = context.env.vanishing;
	var h = [0, 1, 2, 3].map(function (i) {
		return x * v.p[i] + y * v.q[i] + z * v.r[i];
	});
	var w = h[3] + 1;
	return xyzPoint(context, h[0] / w, h[1] / w, h[2] / w);
}

/** xyz polar and xy polar (one coordinate system, \tikzaliascoordinatesystem): the point on the ellipse of the x and y vectors. */
/** @spec CS[xyz polar] */
function xyPolar(context: DrawingContext, operands: CsOperandValues<never>): CoordinateResult {
	/** @branch CS[xyz polar][run] */
	return {point: polarOfKeys(context, xyPolarBasis, operands)};
}

/**
 * Tangent: the tangents of the shapes (\tikz@tangent@<shape>, tikzlibrarycalc.code.tex 403-471): the point of the
 * tangent from the point p (in the coordinates of the picture) to the node N (with the name it was found by), for the
 * solution. A constant map of the shapes, whose missing shape is the stop of TikZ, not an error of a name.
 */
const tangents = new Map(
	Object.entries<(context: DrawingContext, node: NodeRecord, point: () => Point) => CsPlan>({
		"coordinate": (c, N) => ({kind: "single", point: () => tangentToCoordinate(c, N)}),
		"circle": (c, N, p) => ({kind: "choice", point: (s) => tangentToCircle(c, N, p, s)})
	})
);

/** @spec Tangent[coordinate] */
function tangentToCoordinate(context: DrawingContext, node: NodeRecord): Point {
	return center(context, node);
}

/**
 * In canvas coordinates, rotate the radius by the angle to the tangent and the direction to the given point.
 */
/** @spec Tangent[circle] */
function tangentToCircle(context: DrawingContext, N: NodeRecord, point: () => Point, choice: AST.Expr): Point {
	/** @branch Tangent[circle][run] */
	var T = context.env.T;
	var k = canvasCircle(context, N);
	var v = Geometry.sub(Geometry.apply(T, point()), k.c);
	var a = Math.acos(k.r / Math.hypot(v.x, v.y)) / degree;
	var u = Geometry.unit(v);
	var q = Geometry.applyLinear(
		{a: u.x, b: u.y, c: -u.y, d: u.x, e: 0, f: 0},
		Geometry.polar(solutionSign(solution(context, choice)) * a, k.r)
	);
	return Geometry.apply(Geometry.inverse(T), Geometry.add(k.c, q));
}

// the keys of the coordinate systems store their values in their items of Λ (.store in, tikz.code.tex 5136-5144);
// radius gives its value to x radius and y radius (5142)
Keys.define("/tikz/cs/radius", function (c, v, V) {
	Keys.passOn(c, V, ["/tikz/cs/x radius", "/tikz/cs/y radius"]);
});
/** @spec StoreCs */
function storeCs(c: DrawingContext, ...entry: CsEntry): void {
	/** @branch StoreCs[run] */
	c.env.csOperands = c.env.csOperands.with(entry);
}
Keys.defineOperand("/tikz/cs/x", (c, v) => storeCs(c, "x", v));
Keys.defineOperand("/tikz/cs/y", (c, v) => storeCs(c, "y", v));
Keys.defineOperand("/tikz/cs/z", (c, v) => storeCs(c, "z", v));
Keys.defineOperand("/tikz/cs/angle", (c, v) => storeCs(c, "angle", v));
Keys.defineOperand("/tikz/cs/longitude", (c, v) => storeCs(c, "angle", v));
Keys.defineOperand("/tikz/cs/latitude", (c, v) => storeCs(c, "latitude", v));
Keys.defineOperand("/tikz/cs/x radius", (c, v) => storeCs(c, "xRadius", v));
Keys.defineOperand("/tikz/cs/y radius", (c, v) => storeCs(c, "yRadius", v));
Keys.defineOperand("/tikz/cs/name", (c, v) => storeCs(c, "name", v));
Keys.defineOperand("/tikz/cs/anchor", (c, v) => storeCs(c, "anchor", v));
Keys.defineOperand("/tikz/cs/horizontal line through", (c, v) => storeCs(c, "hLine", v));
Keys.defineOperand("/tikz/cs/vertical line through", (c, v) => storeCs(c, "vLine", v));
Keys.defineOperand("/tikz/cs/node", (c, v) => storeCs(c, "node", v));
Keys.defineOperand("/tikz/cs/point", (c, v) => storeCs(c, "point", v));
// The value stays in the key table. Its operand slot records the order.
Keys.defineOperand("/tikz/cs/solution", (c) => storeCs(c, "solution", CS_SOLUTION_KEY));
Keys.defineOperand("/tikz/cs/first line", (c, v) => storeCs(c, "first", v));
Keys.defineOperand("/tikz/cs/first node", (c, v) => storeCs(c, "first", v));
Keys.defineOperand("/tikz/cs/second line", (c, v) => storeCs(c, "second", v));
Keys.defineOperand("/tikz/cs/second node", (c, v) => storeCs(c, "second", v));

/** Calc(e). */
/** @spec Calc */
function calc(context: DrawingContext, e: AST.Calc): Point {
	/** @branch Calc[run] */
	var acc: Point = {x: 0, y: 0};
	var terms = calcTerms(context, e);
	for (var i = 0; i < terms.length; i++) {
		var s = terms[i].op === "-" ? -1 : 1,
			t = terms[i].t,
			f = t.factor;
		var k = !f.isSome()
			? /** @branch Calc[if t.factor = ⊥] */ s
			: /** @branch Calc[else of if t.factor = ⊥] */ s * Read.number(context, f.get);
		var v = scanCalcPoint(context, t.c);
		t.mods.foreach(function (m) {
			v = modify(context, v, m);
		});
		acc = Geometry.add(acc, Geometry.mul(k, v));
	}
	return acc;
}

/** A term of calc with its sign. */
type CalcTermWithSign = {op: string; t: AST.CalcTerm};

/**
 * CalcTerms(e): the terms of the calc e with their signs, the first with +, each item read as Terms decides; a value
 * read by ReadCsValue is read once, as a sibling that the macro does not decide is not read.
 */
/** @spec CalcTerms */
function calcTerms(context: DrawingContext, e: AST.Calc): CalcTermWithSign[] {
	/** @branch CalcTerms[run] */
	return e.first.terms(context, "+").concat(termsOf(context, e.rest));
}

/** The terms of the items after the first of a calc, with their signs (CalcTerms). */
function termsOf(context: DrawingContext, rest: List<{op: string; t: AST.CalcItem}>): CalcTermWithSign[] {
	return rest.toArray().flatMap(({op, t}) => t.terms(context, op));
}

augment(AST.CalcTerm, {
	/** @spec Terms⟦<calc-term>⟧ */
	terms: function (_context, op) {
		/** @branch Terms⟦<calc-term>⟧[run] */
		return [{op, t: this}];
	}
});

augment(AST.CalcLead, {
	/**
	 * Terms of a term that begins with a macro: the value of the macro, read as between the two ! (<calc-by>), decides
	 * whether it is a point, followed by the rest of the calc, or the start of a factor.
	 */
	/** @spec Terms⟦<calc-lead> c mods rest f⟧ */
	terms: function (context, op) {
		/** @branch Terms⟦<calc-lead> c mods rest f⟧[run] */
		const x = readCsValue<AST.Coord | AST.Expr>(context, this.call);
		if (isPointValue(x)) {
			/** @branch Terms⟦<calc-lead> c mods rest f⟧[if x が点] */
			return [{op, t: new AST.CalcTerm(Option.empty, x, this.mods)}].concat(termsOf(context, this.rest));
		} else {
			/** @branch Terms⟦<calc-lead> c mods rest f⟧[else of if x が点] */
			// (the value is not used: the factor is read as written, by Calc)
			return this.factored.first.terms(context, op).concat(termsOf(context, this.factored.rest));
		}
	}
});

/** Whether a value read as between the two ! (<calc-by>) is a point (a coordinate), not a number. */
function isPoint(x: AST.Coord | AST.Expr): x is AST.Coord {
	return x.kind === "coord";
}

/** Whether a value that ReadCsValue read as between the two ! is a point (isPoint). */
function isPointValue(x: AST.ReadValue<AST.Coord | AST.Expr>): x is AST.ReadValue<AST.Coord> {
	return isPoint(x.x);
}

/**
 * CalcPoint(c, x): the value x read of a place c of calc that takes a point only (a term, the point after a factor, a
 * target): a point (isPoint); a number, which only the value of a macro read by the one rule of the macros of calc
 * (<calc-macro-value>) is there, is the error of the value, named by the macro (NotRight).
 */
/** @spec CalcPoint */
function calcPoint(c: AST.CalcPointType, x: AST.Coord | AST.Expr): AST.Coord {
	/** @branch CalcPoint[run] */
	if (isPoint(x)) {
		/** @branch CalcPoint[if x が点] */
		return x;
	} else {
		/** @branch CalcPoint[else of if x が点] */
		// (a coordinate written and a value read already are points: ReadCsValue reads these places by CalcPoint)
		if (c.reading !== "whole") {
			throw illegalState("a number written at a point of calc");
		}
		throw notRight(undefined, c.name);
	}
}

/** The point of a place c of calc that takes a point only, read where it is used (CalcPoint) and scanned (ScanPoint). */
function scanCalcPoint(context: DrawingContext, c: AST.CalcPointType): Point {
	// (the point is computed now, while the names of the macros of the value are in use)
	return withReadValue(context, c, (x: AST.Coord | AST.Expr) => scanPoint(context, calcPoint(c, x), context.pathEnv.S));
}

/** The value of a place c of calc that takes a point only, read by ReadCsValue, which is a point (CalcPoint). */
function readCalcPoint(context: DrawingContext, c: AST.CalcPointType): AST.ReadValue<AST.Coord | AST.Expr> {
	const r = readCsValue<AST.Coord | AST.Expr>(context, c);
	calcPoint(c, r.x);
	return r;
}

/**
 * Modify(v, m): in the order of TikZ, the amount or the point to project, the target, then the angle of the target
 * (\tikz@cc@mid@num, \tikz@cc@project, \tikz@cc@handle@rot, tikzlibrarycalc.code.tex 246-372).
 */
/** @spec Modify */
function modify(context: DrawingContext, v: Point, m: AST.CalcMod): Point {
	/** @branch Modify[run] */
	// (the value between the !s, read where it is used, is a point to project or an amount: <calc-by>)
	var by = withReadValue(context, m.by, function (x: AST.Coord | AST.Expr): {c?: Point; r: NumberValue} {
		if (isPoint(x)) {
			/** @branch Modify[if x が点] */
			return {c: scanPoint(context, x, context.pathEnv.S), r: {kind: "number", v: 0, u: false}};
		} else {
			/** @branch Modify[else of if x が点] */
			return {r: x.value(context)};
		}
	});
	var c = by.c;
	var r = by.r;
	var b = scanCalcPoint(context, m.target.c);
	if (m.target.angle.isSome()) {
		/** @branch Modify[if m.target.angle ≠ ⊥] */
		b = Geometry.add(
			v,
			Geometry.applyLinear(Geometry.rotate(readAngle(context, m.target.angle.get)), Geometry.sub(b, v))
		);
	}
	if (c !== undefined) {
		/** @branch Modify[if c ≠ ⊥] */
		var u = Geometry.unit(Geometry.sub(b, v));
		return Geometry.add(v, Geometry.mul(Geometry.dot(Geometry.sub(c, v), u), u));
	}
	if (r.u) {
		/** @branch Modify[if r.u] */
		return Geometry.add(v, Geometry.mul(r.v, Geometry.unit(Geometry.sub(b, v))));
	} else {
		/** @branch Modify[else of if r.u] */
		return Geometry.add(Geometry.mul(1 - r.v, v), Geometry.mul(r.v, b));
	}
}

augment(AST.Path.Let, {
	/** @spec Path⟦w'let' l⟧ */
	evaluate: function (context) {
		/** @branch Path⟦w'let' l⟧[run] */
		// (\p, \x, \y and \n are the macros of let for the rest of the path, \let\x=\tikz@cc@dox
		// (tikzlibrarycalc.code.tex 36-41): a macro of the picture of the same name, as a \foreach variable, is not
		// seen; section 38, issue-let-x)
		var L: LetValues = new Map();
		setLetMeanings(context, L);
		// (the definitions after one whose reading stopped at an open call are read where the call is used: FollowSpecs)
		var defs = function (l: AST.LetSpec): AST.LetSpec["end"] {
			l.defs.foreach(letDef);
			return l.end;
		};
		var letDef = function (d: AST.LetPoint | AST.LetNumber): void {
			switch (d.kind) {
				case "point":
					// (\p, \x and \y of the point, \the\pgf@x and \the\pgf@y: tikzlibrarycalc.code.tex 68-74; + and ++ start at
					// Ρ.S, and the current point does not change)
					/** @branch Path⟦w'let' l⟧[case d: w'\p' reg c] */
					var lp = d;
					var p = scanPoint(context, lp.c, context.pathEnv.S);
					var reg = TikzUtil.argumentValue(lp.reg);
					L = withLetValues(L, [
						["\\p", reg, {kind: "point", p: p}],
						["\\x", reg, {kind: "length", v: p.x}],
						["\\y", reg, {kind: "length", v: p.y}]
					]);
					break;
				case "number":
					// (\pgfmathresult, with pt when the expression has a unit: tikzlibrarycalc.code.tex 59-63)
					/** @branch Path⟦w'let' l⟧[case d: w'\n' reg v] */
					var ln = d;
					// (the value as \pgfmathparse gives it, as \pgfmathsetmacro: a text or an array too)
					var r = Read.pgfEval(context, ln.v);
					L = withLetValues(L, [
						[
							"\\n",
							TikzUtil.argumentValue(ln.reg),
							{
								kind: "pgfmath",
								r: r,
								unit:
									r.kind === "number" && r.u
										? /** @branch Path⟦w'let' l⟧[if r.u] */ "pt"
										: /** @branch Path⟦w'let' l⟧[else of if r.u] */ ""
							}
						]
					]);
					break;
				default:
					throw unknownKind(d);
			}
			setLetMeanings(context, L);
		};
		const r = followSpecs(context, defs(this.l), defs);
		if (r.rest !== undefined) {
			/** @branch Path⟦w'let' l⟧[if r.rest ≠ ⊥] */
			giveRest(context, r.rest);
		}
	}
});

// ======== 25. the points of the paths: the last and the saved positions

/**
 * MakeLastPosition(p): p is the last position (\tikz@make@last@position of tikz.code.tex). The saved position, the
 * base of + and ++, follows it unless updateCurrent is false (after +, for one point).
 */
export function makeLastPosition(context: DrawingContext, p: Point): void {
	var path = context.pathEnv;
	path.L = p;
	if (path.updateCurrent) {
		path.S = p;
	}
	if (path.updateNext) {
		path.updateCurrent = true;
	}
}

/** Point(ce): a coordinate in a path, which becomes the last position. */
/** @spec Point */
export function point(context: DrawingContext, ce0: AST.CoordExprType): Point {
	/** @branch Point[run] */
	var p = atBase(scanRelative(context, ce0), context.pathEnv.S);
	makeLastPosition(context, p);
	return p;
}

/** AtBase(q, base): the point, put on its base when it is relative (FinitePoint: every point read passes here). */
export function atBase(q: RelativePoint, base: Point): Point {
	var p = q.at();
	return finitePoint(q.rel ? Geometry.add(base, p) : p, "the point");
}

/**
 * ScanRelative(ce): a point that TikZ reads by \tikz@scan@one@point, before its base is known: a point is read
 * (PointRead), and a point after + clears updateCurrent (Relative).
 */
/** @spec ScanRelative */
export function scanRelative(context: DrawingContext, ce0: Readable<AST.CoordExpr | AST.CoordType>): RelativePoint {
	/** @branch ScanRelative[run] */
	pointRead(context);
	// (the point, computed later, is computed in the scope of the macros of the value too: resume)
	return withReadValue(context, ce0, (ce, resume) => {
		const q = ce.relative(context);
		return {at: () => resume(q.at), rel: q.rel, moves: q.moves};
	});
}

/**
 * PointRead(): a point is read, so that the next edge starts at the point and not at the last node
 * (\tikz@scan@one@point sets \tikz@to@use@whom, tikz.code.tex 5182-5183; a node sets it back, Node).
 */
/** @spec PointRead */
export function pointRead(context: DrawingContext): void {
	context.pathEnv.lastNode = undefined;
}

/**
 * Relative(ce): the point of a coordinate expression (Deferred), whether it is put on a base, and whether it moves the
 * saved position, for its form rel c. A coordinate written alone (a key value of <coord>, a point of calc) is one
 * without + and ++. (A written value and a whole macro are read where they are used, WithReadValue in ScanRelative and
 * PlacePoint, and the point is computed in the scope of their macros: resume; section 20.)
 */
/** @spec Relative */
function relative(context: DrawingContext, form: {rel: string; c: AST.CoordPlaceType}): RelativePoint {
	/** @branch Relative[run] */
	var k = relKind(form.rel);
	if (!k.moves) {
		// (a point after + does not move the saved position, wherever it is read: \tikz@scan@oneplus, tikz.code.tex
		// 5517-5521; every group gives the flag back)
		/** @branch Relative[if not moves] */
		context.pathEnv.updateCurrent = false;
	}
	return placePoint(context, form.c, k.rel, k.moves);
}

/**
 * RelKind(ce): + and ++ are put on a base; + does not move the saved position (\tikz@scan@oneplus,
 * \tikz@scan@plusplus, tikz.code.tex 5507-5527), for the relation rel of ce.
 */
function relKind(rel: string): {rel: boolean; moves: boolean} {
	return {rel: rel !== "", moves: rel !== "+"};
}

/**
 * PlacePoint(c, rel, moves): the point of c (<coord-place>), as a function, with RelKind (Deferred of each kind: a
 * written value is read first, and a macro after + and ++ is the point of its value, ReadWholeMacro: section 20).
 */
/** @spec PlacePoint */
function placePoint(context: DrawingContext, c: AST.CoordPlaceType, rel: boolean, moves: boolean): RelativePoint {
	/** @branch PlacePoint[run] */
	// (the point, computed later, is computed in the scope of the macros of the value too: resume)
	return withReadValue(context, c, (x, resume) => {
		const f = x.deferred(context);
		return {at: () => resume(f), rel: rel, moves: moves};
	});
}

/**
 * ScanPoint(ce, base): a point that TikZ reads by \tikz@scan@one@point without moving to it: of an element of the
 * path (a control, a bend, let), and of a key (at, shift, rotate around, x, step, fit, circle through, the lines of
 * perpendicular cs), and the points of calc (tikz.code.tex 311-353, 970, 5079-5106; tikzlibraryfit.code.tex 82,
 * tikzlibrarythrough.code.tex 18, tikzlibrarycalc.code.tex 66-224).
 */
/** @spec ScanPoint */
export function scanPoint(context: DrawingContext, ce0: Readable<AST.CoordExpr | AST.CoordType>, base: Point): Point {
	/** @branch ScanPoint[run] */
	return atBase(scanRelative(context, ce0), base);
}

/** The procedure that takes the value of the key at as the place of the object being made (Λ.takeAt). */
export type AtTaker = (context: DrawingContext, ce: KeyArg<AST.CoordExprType | AST.CoordType>) => void;

declare module "../Env.js" {
	interface Env {
		// Λ.takeAt: how the object being made takes the value of the key at (PlaceAt), which each object that uses the
		// key sets when it starts (StartAt): ScanAt, or the desired place of a vertex of a layout (VertexPlace)
		takeAt: AtTaker;
	}
}

Env.initializers.push(function (env) {
	env.takeAt = scanAt;
});

/**
 * PlaceAt(ce): the key at (node at uses the key: PlacementItem) gives the object being made its place, whose meaning
 * the object decides when it starts (StartAt): the desired place of a vertex of a layout (VertexPlace), else ScanAt.
 */
/** @spec PlaceAt */
export function placeAt(context: DrawingContext, ce: KeyArg<AST.CoordExprType | AST.CoordType>): void {
	/** @branch PlaceAt[run] */
	context.env.takeAt(context, ce);
}

/**
 * StartAt(take): the start of an object that uses the key at (an object placed, a calendar, the options of a circle):
 * no place yet, and take takes the value of the key (PlaceAt): for a vertex of a layout, its desired place
 * (VertexPlace; TikZ makes the key at desired at in a layout too: tikzlibrarygraphdrawing.code.tex 76), else ScanAt.
 */
/** @spec StartAt */
export function startAt(env: Env, take: AtTaker): void {
	env.at = undefined;
	env.atCanvas = undefined;
	env.takeAt = take;
}

/**
 * ScanAt(ce): Λ.at is the point ce, scanned now, as TikZ scans the position where it reads it: the key at of a node,
 * a coordinate, a pic, a calendar and a circle (PlaceAt), and the target of positioning (\tikz@set@at,
 * \tikz@lib@place@of@: tikz.code.tex 970-971; tikzlibrarypositioning.code.tex 102, 114). The scan keeps the code of the point, which is evaluated
 * when the object is placed: \pgfpointxy with the x and y of then, and + from the saved position of then
 * (\tikz@@@parse@regular, \tikz@add and \tikz@last@position@saved, tikz.code.tex 5155, 5352-5374, 5510-5515); the
 * anchor of a node is computed when it is scanned (\tikz@parse@node, 5383-5406), as Deferred does.
 */
/** @spec ScanAt */
export function scanAt(context: DrawingContext, ce: KeyArg<AST.CoordExprType | AST.CoordType>): void {
	/** @branch ScanAt[run] */
	var q = scanRelative(context, ce);
	context.env.at = function () {
		return atBase(q, context.pathEnv.S);
	};
}

/** AtPoint(otherwise): the point of Λ.at (before Λ.T), or otherwise when there is none. */
export function atPoint(context: DrawingContext, otherwise: Point): Point {
	var at = context.env.at;
	return at !== undefined ? at() : otherwise;
}

Keys.define("/tikz/at", function (c, v) {
	placeAt(c, v);
});

// (the bend of a parabola, read when the key is used and put on the base of the parabola: tikz.code.tex 1213, 3514-3519)
Keys.define("/tikz/bend", function (c, v) {
	c.env.parabolaBend = scanRelative(c, v);
});

// (turn: the x axis toward the last point from the point of the last operation (the origin for \relax), the y axis
// to its left, at the last point; the direction is Unit, \pgfpointnormalised: tikz.code.tex 373-386,
// pgfcorepoints.code.tex 944-952). It transforms at once: its code is \pgftransformcm, not \tikz@addtransform, so it is
// not one of the collected transformations of a node (Transforms.transform)
Keys.define("/tikz/turn", function (c) {
	var path = c.pathEnv,
		L = path.L,
		t = path.tangent !== undefined ? path.tangent() : {x: 0, y: 0};
	var u = Geometry.unit(Geometry.sub(t, L));
	var ux = -u.x,
		uy = -u.y;
	c.env.T = Geometry.compose(c.env.T, {a: ux, b: uy, c: -uy, d: ux, e: L.x, f: L.y});
});

// (the point of shift is read as the points of the path: + and ++ are from the saved position, \tikz@scan@one@point
// in shift, tikz.code.tex 344, 5507-5521)
// (the value is read and its point scanned when the transformation is applied: \tikz@addtransform keeps the value)
Keys.define("/tikz/shift", function (c, v) {
	Transforms.transform(c, function () {
		return withReadValue(c, v, (ce) => Geometry.shift(scanPoint(c, ce, c.pathEnv.S)));
	});
});

// (cm: the point, read as shift reads it, then the four numbers, read as lengths by \pgfmathsetlength, so that a number
// without a unit is that of pt; (a, b) is the image of the unit vector of x and (c, d) that of y, composed after the
// transformation: \tikz@parse@cm, tikz.code.tex 347, 351-356, \pgftransformcm, pgfcoretransformations.code.tex 232-284)
Keys.define("/tikz/cm", function (c, v) {
	Transforms.transform(c, function () {
		return withReadValue(c, v, (m) => {
			var p = withReadValue(c, m.p, (ce) => scanPoint(c, ce, c.pathEnv.S));
			var a = Read.length(c, m.a),
				b = Read.length(c, m.b),
				cc = Read.length(c, m.c),
				d = Read.length(c, m.d);
			return {a: a, b: b, c: cc, d: d, e: p.x, f: p.y};
		});
	});
});

// (the point, read as shift reads it, then the angle or the factor, read by read: \tikz@doaround, \tikz@doparseA and
// \tikz@doparseB, tikz.code.tex 326-342)
var around = function (read: (c: DrawingContext, a: Readable<AST.Expr>) => number, f: (a: number) => Transform) {
	return function (c: DrawingContext, v: KeyArg<AST.Around>): void {
		Transforms.transform(c, function () {
			return withReadValue(c, v, (x) => {
				var p = scanPoint(c, x.c, c.pathEnv.S);
				var a = read(c, x.a);
				return Geometry.composeAll(Geometry.shift(p), f(a), Geometry.shift(Geometry.mul(-1, p)));
			});
		});
	};
};
Keys.define(
	"/tikz/rotate around",
	around(readAngle, function (a) {
		return Geometry.rotate(a);
	})
);
Keys.define(
	"/tikz/scale around",
	around(Read.number, function (a) {
		return Geometry.scale(a, a);
	})
);

// ---- the planes of the library 3d (tikzlibrary3d.code.tex 34-106)

/** The corners are evaluated in the picture that uses the plane. */
type Plane = Readonly<Record<"origin" | "x" | "y", (context: DrawingContext) => Point>>;

declare module "../Env.js" {
	interface Env {
		plane: Plane;
	}
}

const defaultPlane: Plane = {
	origin: function () {
		return {x: 0, y: 0};
	},
	x: function (c) {
		return c.env.X;
	},
	y: function (c) {
		return c.env.Y;
	}
};
Env.initializers.push(function (env) {
	env.plane = defaultPlane;
});

// (the points of the plane are read as shift reads its point, when canvas is plane is used: \tikz@scan@one@point in the
// macros of plane origin, plane x and plane y, 34-36)
var planePoint = function (part: keyof Plane) {
	return function (c: DrawingContext, v: KeyArg<AST.CoordExprType>): void {
		c.env.plane = {
			...c.env.plane,
			[part]: function (here: DrawingContext) {
				return scanPoint(here, v, here.pathEnv.S);
			}
		};
	};
};
Keys.define("/tikz/plane origin", planePoint("origin"));
Keys.define("/tikz/plane x", planePoint("x"));
Keys.define("/tikz/plane y", planePoint("y"));

/**
 * CanvasIsPlane(): the coordinates of the plane (\tikz@canvas@is@plane, tikzlibrary3d.code.tex 86-106). Its points are
 * computed when the key is used, x, y, then the origin; the transformation makes the point 1 of each axis of the plane
 * the point of plane x and of plane y (\pgftransformtriangle, then the scale 1/1cm), and the unit vectors are 1cm, 1cm and
 * 0, in the code that the transformations run (AddTransform).
 */
/** @spec CanvasIsPlane */
function canvasIsPlane(context: DrawingContext): void {
	/** @branch CanvasIsPlane[run] */
	var plane = context.env.plane;
	var read = function (part: keyof Plane) {
		return context.group(function () {
			return plane[part](context);
		});
	};
	var a = read("x");
	var b = read("y");
	var o = read("origin");
	var u = TikzConstants.units.cm;
	Transforms.addTransform(context, function () {
		var e = context.env;
		e.T = Geometry.compose(e.T, {
			a: (a.x - o.x) / u,
			b: (a.y - o.y) / u,
			c: (b.x - o.x) / u,
			d: (b.y - o.y) / u,
			e: o.x,
			f: o.y
		});
		e.X = {x: u, y: 0};
		e.Y = {x: 0, y: u};
		e.Z = {x: 0, y: 0};
	});
}
Keys.define("/tikz/canvas is plane", function (c) {
	canvasIsPlane(c);
});

// (the predefined planes: the two axes of the name, a and b, and the third, c, at the value, tikzlibrary3d.code.tex 45-80;
// the value is evaluated where the points are computed)
var predefinedPlane = function (a: 0 | 1 | 2, b: 0 | 1 | 2, c: 0 | 1 | 2) {
	return function (context: DrawingContext, v: KeyArg<AST.Expr>): void {
		var at = function (x: number, y: number) {
			return function (here: DrawingContext): Point {
				var n = [0, 0, 0];
				n[a] = x;
				n[b] = y;
				n[c] = Read.number(here, v);
				return xyzPoint(here, n[0], n[1], n[2]);
			};
		};
		context.env.plane = {origin: at(0, 0), x: at(1, 0), y: at(0, 1)};
		canvasIsPlane(context);
	};
};
Keys.define("/tikz/canvas is xy plane at z", predefinedPlane(0, 1, 2));
Keys.define("/tikz/canvas is yx plane at z", predefinedPlane(1, 0, 2));
Keys.define("/tikz/canvas is xz plane at y", predefinedPlane(0, 2, 1));
Keys.define("/tikz/canvas is zx plane at y", predefinedPlane(2, 0, 1));
Keys.define("/tikz/canvas is yz plane at x", predefinedPlane(1, 2, 0));
Keys.define("/tikz/canvas is zy plane at x", predefinedPlane(2, 1, 0));

// ---- the view and three point perspective (tikzlibraryperspective.code.tex 54-108)

// (the unit vectors of the azimuth and the elevation, set at once, not as a collected transformation: \pgfsetxvec,
// \pgfsetyvec and \pgfsetzvec in the code of 3d view, 91-106)
// (no value is the default of TikZ, {-30}{15}, 107: the angles of TikZJax itself, in degrees in any trig format)
Keys.define("/tikz/3d view", function (c, v) {
	withReadValue(c, v, function (view) {
		if (isMissing(view)) {
			view3d(c, Degrees.of(-30), Degrees.of(15));
		} else {
			view3d(c, view.az, view.el);
		}
	});
});
// (isometric view/.style={3d view={-45}{atan(1/sqrt(2))}}, 108: the view of the angles of TikZJax itself, in degrees
// in any trig format, as a code of TikZJax)
Keys.embeddedCodes["/tikz/isometric view"] = Keys.native("isometric view", function (c) {
	view3d(c, Degrees.of(-45), Degrees.of(Math.atan(1 / Math.sqrt(2)) / degree));
});

/** The unit vectors of the view of the azimuth az and the elevation el (ReadAngle). */
function view3d(c: DrawingContext, az: AngleValue, el: AngleValue): void {
	var a = readAngle(c, az) * degree,
		e = readAngle(c, el) * degree;
	var u = TikzConstants.units.cm,
		env = c.env;
	env.X = {x: u * Math.cos(a), y: -u * Math.sin(a) * Math.sin(e)};
	env.Y = {x: u * Math.sin(a), y: u * Math.cos(a) * Math.sin(e)};
	env.Z = {x: 0, y: u * Math.cos(e)};
}

Keys.define("/tikz/perspective", function (c, v) {
	withReadValue(c, v, (keys) => Keys.keys(c, keys, "/perspective/"));
});

// (the column of the axis k of the vanishing point s: (s, 1)/s_k, or the point at infinity of the axis when s_k is 0,
// which removes the perspective of the axis: section 38, issue-perspective-zero)
var vanishingKey = function (k: 0 | 1 | 2, part: keyof Vanishing) {
	return function (c: DrawingContext, v: KeyArg<AST.VanishingPoint>): void {
		var n = withReadValue(c, v, (s) => [Read.number(c, s.x), Read.number(c, s.y), Read.number(c, s.z)]);
		// (0 as a dimension: ifthenelse of pgfmath, \ifdim#1pt=0.0pt, tikzlibraryperspective.code.tex 56-74)
		var column: Homogeneous = TikzUtil.sameDimension(n[k], 0)
			? NO_VANISHING[part]
			: [n[0] / n[k], n[1] / n[k], n[2] / n[k], 1 / n[k]];
		c.env.vanishing = {...c.env.vanishing, [part]: column};
	};
};
Keys.define("/perspective/p", vanishingKey(0, "p"));
Keys.define("/perspective/q", vanishingKey(1, "q"));
Keys.define("/perspective/r", vanishingKey(2, "r"));

augment(AST.CoordExpr, {
	readCoordinateValues: function (context) {
		return copied(this, (expr) => {
			expr.c = readCsValue<AST.Coord>(context, expr.c);
		});
	},
	// (a coordinate written as it is: the node of the target of a to, ToTarget)
	nodeTarget: function (context, use) {
		return relKind(this.rel).rel ? use(undefined) : withReadValue(context, this.c, (c) => c.nodeTarget(context, use));
	},
	relForm: function () {
		return {rel: this.rel, c: this.c};
	},
	relative: function (context) {
		return relative(context, this.relForm());
	}
});
