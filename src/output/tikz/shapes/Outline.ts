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

// The outlines of the shapes (section 28 of the specification, the outlines of the shapes): the border on which the
// anchors of a shape lie, as segments and arcs of ellipses, the point of the border in a direction from a point inside
// it, and the corners of a polygon moved out by its outer separation.

import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Point} from "../../../util/tikz/Geometry.js";
import {TikzUtil} from "../../../util/tikz/TikzUtil.js";

/**
 * A part of an outline: a segment from a to b, or the arc of the ellipse of the center and the half axes va and vb,
 * from the angle from to the angle to (degrees, to ≥ from; the point of an angle θ is center + cos θ·va + sin θ·vb).
 */
export type OutlinePart =
	| {readonly kind: "line"; readonly a: Point; readonly b: Point}
	| {
			readonly kind: "arc";
			readonly center: Point;
			readonly va: Point;
			readonly vb: Point;
			readonly from: number;
			readonly to: number;
	  };

/** An outline: the parts of the border of a shape. */
export type Outline = readonly OutlinePart[];

/** The cross product of p and q. */
function cross(p: Point, q: Point): number {
	return p.x * q.y - p.y * q.x;
}

/** (The tolerance of the tests of a point on a part, for the points at the ends of the parts.) */
const EPS = 1e-9;

/** The distances t > 0 along the ray p + t·u at which it meets the part x. */
function meets(x: OutlinePart, p: Point, u: Point): number[] {
	if (x.kind === "line") {
		var d = Geometry.sub(x.b, x.a),
			det = cross(u, d);
		if (Math.abs(det) < EPS) {
			return [];
		}
		var ap = Geometry.sub(x.a, p);
		var t = cross(ap, d) / det,
			s = cross(ap, u) / det;
		return t > EPS && s >= -EPS && s <= 1 + EPS ? [t] : [];
	}
	// (the ray in the frame of the axes of the ellipse, where the ellipse is the unit circle; an ellipse without area, of
	// a radius 0, has no point that a ray from its center leaves at)
	var det2 = cross(x.va, x.vb);
	if (det2 === 0) {
		return [];
	}
	var inFrame = function (v: Point): Point {
		return {x: cross(v, x.vb) / det2, y: cross(x.va, v) / det2};
	};
	var q = inFrame(Geometry.sub(p, x.center)),
		w = inFrame(u);
	var a = Geometry.dot(w, w),
		b = 2 * Geometry.dot(q, w),
		c = Geometry.dot(q, q) - 1;
	var disc = b * b - 4 * a * c;
	if (disc < 0) {
		return [];
	}
	var span = x.to - x.from;
	return [(-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)].filter(function (t) {
		var z = Geometry.add(q, Geometry.mul(t, w));
		// (the angle of a point of the unit circle of the frame of the ellipse: a number without a unit)
		var theta = TikzUtil.numberAtan2(z.y, z.x);
		var along = Outlines.mod360(theta - x.from);
		return t > EPS && (span >= 360 || along <= span + 1e-7 || along >= 360 - 1e-7);
	});
}

/** The makers and the readers of the outlines. */
export const Outlines = {
	/** The segment from a to b. */
	line: function (a: Point, b: Point): OutlinePart {
		return {kind: "line", a: a, b: b};
	},

	/** The arc of the ellipse of the center and the half axes va and vb, from the angle from to the angle to. */
	arc: function (center: Point, va: Point, vb: Point, from: number, to: number): OutlinePart {
		return {kind: "arc", center: center, va: va, vb: vb, from: from, to: to};
	},

	/** The sides of the closed polygon of the points, in their order. */
	polygon: function (points: readonly Point[]): OutlinePart[] {
		return points.map(function (a, i) {
			return Outlines.line(a, points[(i + 1) % points.length]!);
		});
	},

	/**
	 * The corners of the polygon whose sides are those of the closed polygon of the points moved out by o: each corner
	 * is where the two sides at a point meet once moved (the point of a miter join; a point between sides in one line
	 * moves straight out). The polygon may turn either way and have corners inside it (a star, a dart). A point that
	 * repeats the point next to it is the same corner (a side of no length, as a chamfer as long as its side gives).
	 */
	offset: function (points: readonly Point[], o: number): Point[] {
		var n = points.length;
		// (the point at the step k from the point i that differs from it)
		var other = function (i: number, k: number): Point {
			var v = points[i]!;
			for (var j = 1; j < n; j++) {
				var q = points[(i + k * j + n * n) % n]!;
				if (!Geometry.equals(q, v)) return q;
			}
			return v;
		};
		var area = 0;
		points.forEach(function (a, i) {
			area += cross(a, points[(i + 1) % n]!);
		});
		// (the outer normal of a side: to the right of it for an anticlockwise polygon)
		var turn = area > 0 ? 1 : -1;
		var normal = function (a: Point, b: Point): Point {
			var d = Geometry.unit(Geometry.sub(b, a));
			return {x: turn * d.y, y: -turn * d.x};
		};
		return points.map(function (v, i) {
			var prev = other(i, -1),
				next = other(i, 1);
			var n1 = normal(prev, v),
				n2 = normal(v, next);
			var d1 = Geometry.sub(v, prev),
				d2 = Geometry.sub(next, v);
			var det = cross(d1, d2);
			if (Math.abs(det) < EPS * Geometry.len(d1) * Geometry.len(d2)) {
				return Geometry.add(v, Geometry.mul(o, n1));
			}
			// (the moved sides: v + o·n1 + s·d1 and v + o·n2 + r·d2)
			var a = Geometry.add(v, Geometry.mul(o, n1)),
				b = Geometry.add(v, Geometry.mul(o, n2));
			var s = cross(Geometry.sub(b, a), d2) / det;
			return Geometry.add(a, Geometry.mul(s, d1));
		});
	},

	/**
	 * The point of the outline on the ray from p in the direction u (u ≠ 0): where the ray leaves the outline last (one
	 * point for a point p inside it from which the whole outline is seen, as the borders of the shapes are), or p if
	 * the ray does not meet it.
	 */
	ray: function (outline: Outline, p: Point, u: Point): Point {
		var far = 0;
		outline.forEach(function (x) {
			meets(x, p, u).forEach(function (t) {
				far = Math.max(far, t);
			});
		});
		return Geometry.add(p, Geometry.mul(far, u));
	},

	/** The angle θ taken to [0, 360) (\pgfmathmod and 360 added to a negative remainder). */
	mod360: function (theta: number): number {
		return ((theta % 360) + 360) % 360;
	},

	/** The point p turned about the point c by θ degrees anticlockwise (exact at the quarter turns: Geometry.dir). */
	rotateAround: function (p: Point, c: Point, theta: number): Point {
		var d = Geometry.dir(theta),
			v = Geometry.sub(p, c);
		return {x: c.x + d.x * v.x - d.y * v.y, y: c.y + d.y * v.x + d.x * v.y};
	},

	/** The point halfway from a to b. */
	middle: function (a: Point, b: Point): Point {
		return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
	}
};
