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

// Version 1 of the evaluated picture carried by MathML. Line ids are positions among this picture's MathML children.
import {Shape, isTargetAttribute, isTargetPart} from "./Shapes.js";
import type {AttributeValue, Shading, TargetAttribute, TikzResult} from "./Shapes.js";
import {animationAttributes, animationEvents} from "./Graphics.js";
import type {Animation, AnimationEvent, AnimationValue, DrawAttrs, Fill, Fading, TextLine} from "./Graphics.js";
import {Colors, type Color} from "../../util/tikz/Colors.js";
import {blendMode, miterLimit, lineCaps, lineJoins, fillRules, shadingKinds} from "../../util/tikz/GraphicValues.js";
import type {Segment} from "../../util/tikz/Geometry.js";

/** An absent graphics attribute inherits; an explicit undefined mask turns off the enclosing mask. */
export function encodePicture(result: TikzResult): string {
	return JSON.stringify({version: 1, ...result}, (key, value: unknown) =>
		key === "mask" && value === undefined ? null : value
	);
}

// These readers are the boundary with JSON supplied by the MathML input jax. Only decoded fields reach the renderer.
type Fields = Record<string, unknown>;
const invalid = Symbol("invalid picture data");
function fields(value: unknown): Fields {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw invalid;
	return value as Fields;
}
function number(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw invalid;
	return value;
}
function string(value: unknown): string {
	if (typeof value !== "string") throw invalid;
	return value;
}
function boolean(value: unknown): boolean {
	if (typeof value !== "boolean") throw invalid;
	return value;
}
// (the mark of a group that is a copy: Shape.Group)
function copyMark(value: unknown): true {
	if (value !== true) throw invalid;
	return value;
}
function list<T>(value: unknown, read: (v: unknown) => T): T[] {
	if (!Array.isArray(value)) throw invalid;
	return value.map(read);
}
function numbers<K extends string>(value: unknown, ...keys: K[]): Record<K, number> {
	const obj = fields(value),
		out = {} as Record<K, number>;
	for (const key of keys) out[key] = number(obj[key]);
	return out;
}
const point = (v: unknown) => numbers(v, "x", "y");
const transform = (v: unknown) => numbers(v, "a", "b", "c", "d", "e", "f");
const rect = (v: unknown) => numbers(v, "x0", "y0", "x1", "y1");
function member<T extends string>(choices: readonly T[], value: unknown): T {
	const choice = choices.find((c) => c === value);
	if (choice === undefined) throw invalid;
	return choice;
}
const fillRule = (value: unknown) => member(Object.values(fillRules), value);
function color(value: unknown): Color {
	const {kind, model, c, q} = fields(value);
	if (kind !== "color") throw invalid;
	const components = list(c, number);
	const [a, b, d, k] = components;
	let base: Color;
	switch (model) {
		case "gray":
			base = Colors.gray(a);
			break;
		case "rgb":
			base = Colors.rgb(a, b, d);
			break;
		case "cmyk":
			base = Colors.cmyk(a, b, d, k);
			break;
		default:
			throw invalid;
	}
	if (components.length !== base.c.length) throw invalid;
	return {...base, q: number(q)};
}
function segment(value: unknown): Segment {
	const s = fields(value);
	switch (s.op) {
		case "M":
		case "L":
			return {op: s.op, p: point(s.p)};
		case "C":
			return {op: s.op, c1: point(s.c1), c2: point(s.c2), p: point(s.p)};
		case "Z":
			return {op: s.op};
		default:
			throw invalid;
	}
}
function shading(value: unknown): Shading {
	const {kind, stops, focus, corners, T} = fields(value);
	if (kind === "bilinear") {
		const c = fields(corners);
		return {
			kind: "bilinear",
			corners: {ll: color(c.ll), lr: color(c.lr), ul: color(c.ul), ur: color(c.ur)},
			T: transform(T)
		};
	}
	return {
		kind: member(shadingKinds, kind),
		stops: list(stops, (v) => {
			const s = fields(v);
			return {at: number(s.at), color: color(s.color)};
		}),
		focus: point(focus),
		T: transform(T)
	};
}

class PictureReader {
	private depth = 0;
	constructor(private readonly children: number) {}
	private line(value: unknown): TextLine {
		const line = numbers(value, "id", "x", "y", "w", "h", "d");
		if (!Number.isSafeInteger(line.id) || line.id < 0 || line.id >= this.children) throw invalid;
		return line;
	}
	private items(value: unknown): Shape[] {
		if (++this.depth > 128) throw invalid;
		const items = list(value, (v) => this.shape(fields(v)));
		this.depth--;
		return items;
	}
	private fill(value: unknown): Fill | "stroke" {
		if (value === "stroke") return value;
		const f = fields(value);
		if (f.kind !== "pattern") return color(f);
		const p = fields(f.pattern),
			tile = point(p.tile);

		return {
			kind: "pattern",
			color: color(f.color),
			pattern: {
				colored: boolean(p.colored),
				tile,
				ll: point(p.ll),
				ur: point(p.ur),
				T: transform(p.T),
				items: this.items(p.items)
			}
		};
	}
	private mask(value: unknown): Fading | undefined {
		if (value === null) return undefined;
		const m = fields(value),
			p = fields(m.picture);
		return {
			fit: optional(m.fit, (v) => {
				const f = fields(v);
				const geometry = list(f.geometry, animation);
				if (geometry.some((a) => a.attribute !== "d")) throw invalid;
				const widths = list(f.widths, animation);
				if (widths.some((a) => a.attribute !== "stroke-width")) throw invalid;
				return {bounds: rect(f.bounds), extra: number(f.extra), geometry, widths};
			}),
			T: transform(m.T),
			picture: {box: rect(p.box), items: this.items(p.items)}
		};
	}
	private state(value: unknown): Partial<DrawAttrs> {
		const input = fields(value);
		const readers = {
			stroke: color,
			fill: (v: unknown) => this.fill(v),
			lw: number,
			cap: (v: unknown) => member(lineCaps, v),
			join: (v: unknown) => member(lineJoins, v),
			miter: (v: unknown) => miterLimit(number(v)),
			dash: (v: unknown) => list(v, number),
			dashPhase: number,
			rule: fillRule,
			dop: number,
			fop: number,
			blend: (v: unknown) => blendMode(string(v)),
			mask: (v: unknown) => this.mask(v)
		} satisfies {[K in keyof DrawAttrs]: (v: unknown) => DrawAttrs[K]};
		return Object.fromEntries(
			Object.entries(readers)
				.filter(([key]) => input[key] !== undefined)
				.map(([key, read]) => [key, read(input[key])])
		);
	}
	group(value: unknown): Shape.Group {
		const g = fields(value);
		if (g.kind !== "Group") throw invalid;
		return new Shape.Group(
			this.items(g.items),
			transform(g.canvas),
			this.state(g.state),
			g.copy === undefined ? undefined : copyMark(g.copy)
		);
	}
	private tips(value: unknown): Shape.Paint[] {
		return list(value, (v) => {
			const tip = fields(v);
			if (tip.kind !== "Paint" || tip.markers !== undefined) throw invalid;
			return this.shape(tip) as Shape.Paint;
		});
	}
	private shape(s: Fields): Shape {
		const geometry = optional(s.geometry, (v) => list(v, animation));
		if (geometry?.some((a) => a.attribute !== "d")) throw invalid;
		switch (s.kind) {
			case "Paint":
				return new Shape.Paint(
					list(s.path, segment),
					boolean(s.fill),
					boolean(s.stroke),
					this.state(s.gs),
					geometry,
					optional(s.markers, (v) => {
						return list(v, (m) => {
							const sides = fields(m);
							const index = optional(sides.index, number);
							if (index !== undefined && (!Number.isInteger(index) || index < 0 || !geometry?.[index])) throw invalid;
							return {index, resting: boolean(sides.resting), start: this.tips(sides.start), end: this.tips(sides.end)};
						});
					})
				);
			case "Shade":
				return new Shape.Shade(list(s.path, segment), shading(s.sh), this.state(s.gs), geometry);
			case "Clip":
				return new Shape.Clip(list(s.path, segment), fillRule(s.rule), geometry);
			case "Text":
				return new Shape.Text(
					list(s.lines, (v) => this.line(v)),
					transform(s.M),
					color(s.color),
					s.opacity === undefined ? undefined : number(s.opacity),
					this.state(s.gs),
					s.latex === undefined ? undefined : string(s.latex),
					optional(s.target, (v) => {
						const t = fields(v);
						return {
							id: optional(t.id, objectId),
							part: targetPart(t.part),
							attributes: list(t.attributes, targetAttribute),
							animations: list(t.animations, animation)
						};
					})
				);
			case "Group":
				return this.group(s);
			case "TransparencyGroup":
				return new Shape.TransparencyGroup(boolean(s.isolated), this.group(s.content), this.state(s.gs));
			case "Target":
				return new Shape.Target(
					optional(s.id, objectId),
					targetPart(s.part),
					this.group(s.content),
					list(s.attributes, targetAttribute),
					list(s.animations, animation)
				);
			default:
				throw invalid;
		}
	}
}

// (the names that a target writes are those of the list of the animations of Graphics.ts and those of the attributes
// that a library registered (isTargetAttribute) only: no href, no event attribute; section 39, policy-animation-output)
function optional<T>(value: unknown, read: (v: unknown) => T): T | undefined {
	return value === undefined ? undefined : read(value);
}
function targetPart(value: unknown): string {
	const part = string(value);
	if (!isTargetPart(part)) throw invalid;
	return part;
}
// (an id of the picture, pgfN, or that of a part of an object, pgfN.part: the events name the parts)
function objectId(value: unknown): string {
	const id = string(value);
	const dot = id.indexOf(".");
	if (!/^pgf[0-9]+$/.test(dot < 0 ? id : id.slice(0, dot)) || (dot >= 0 && !isTargetPart(id.slice(dot + 1))))
		throw invalid;
	return id;
}
function targetAttribute(value: unknown): TargetAttribute {
	const a = fields(value);
	const name = string(a.name);
	if (!isTargetAttribute(name)) throw invalid;
	return {name, value: attributeValue(a.value)};
}
function attributeValue(value: unknown): AttributeValue {
	const v = fields(value);
	switch (v.kind) {
		case "text":
			return {kind: "text", text: string(v.text)};
		case "object":
			return {kind: "object", id: objectId(v.id)};
		default:
			throw invalid;
	}
}
function animationValue(value: unknown): AnimationValue {
	const v = fields(value);
	switch (v.kind) {
		case "list":
			return {kind: "list", data: list(v.data, number)};
		case "path":
			return {kind: "path", path: list(v.path, segment)};
		case "color":
			return {kind: "color", color: color(v.color), gain: optional(v.gain, number)};
		case "number":
			return {kind: "number", x: number(v.x)};
		case "point":
			return {kind: "point", p: point(v.p)};
		case "visibility":
			return {kind: "visibility", visible: boolean(v.visible)};
		default:
			throw invalid;
	}
}
function animationEvent(value: unknown): AnimationEvent {
	const e = fields(value);
	return {
		object: optional(e.object, objectId),
		event: optional(e.event, (v) => member(animationEvents, v)),
		repeat: optional(e.repeat, number),
		offset: number(e.offset)
	};
}
function animation(value: unknown): Animation {
	const a = fields(value);
	const along = a.along === undefined ? undefined : fields(a.along);
	const times = list(a.times, number),
		values = list(a.values, animationValue);
	const attribute = member(Object.keys(animationAttributes) as (keyof typeof animationAttributes)[], a.attribute);
	const base = optional(a.base, animationValue);
	const splines = list(a.splines, (v) => {
		const controls = list(v, number);
		if (controls.length !== 4 || controls.some((x) => x < 0 || x > 1)) throw invalid;
		const [x1, y1, x2, y2] = controls;
		return [x1, y1, x2, y2] as const;
	});
	if (times.length !== values.length || splines.length !== Math.max(0, times.length - 1)) throw invalid;
	const kind = animationAttributes[attribute];
	for (const v of base ? [...values, base] : values) {
		if (v.kind !== kind) throw invalid;
		if (v.kind === "list" && attribute === "viewBox" && v.data.length !== 4) throw invalid;
		if (v.kind === "path" && v.path.length && v.path[0].op !== "M") throw invalid;
	}
	if ((attribute === "motion" && !along) || (a.view !== undefined && attribute !== "viewBox")) throw invalid;
	return {
		id: optional(a.id, objectId),
		attribute,
		view: optional(a.view, (v) => {
			const r = fields(v);
			const box = list(r.box, number),
				window = list(r.window, number);
			if (box.length !== 4 || window.length !== 4) throw invalid;
			return {box, window, fit: member(["meet", "slice"] as const, r.fit), transform: transform(r.transform)};
		}),
		times,
		values,
		splines,
		base,
		begin: list(a.begin, animationEvent),
		end: list(a.end, animationEvent),
		repeat: optional(a.repeat, (v) => {
			const repeat = fields(v);
			return {
				count: optional(repeat.count, number),
				dur: optional(repeat.dur, number),
				accumulate: boolean(repeat.accumulate)
			};
		}),
		restart: optional(a.restart, (v) => member(["always", "never", "whenNotActive"] as const, v)),
		freeze: boolean(a.freeze),
		canvas: optional(a.canvas, transform),
		along: along === undefined ? undefined : {path: list(along.path, segment), rotate: boolean(along.rotate)}
	};
}
export function decodePicture(source: string, children: number): TikzResult | undefined {
	try {
		// All arrays, paths, strings and numbers consume space in this same serialized input.
		if (source.length > 16 * 1024 * 1024) return undefined;
		const data = fields(JSON.parse(source) as unknown);
		if (data.version !== 1) return undefined;
		const reader = new PictureReader(children);
		return {
			layers: list(data.layers, (v) => reader.group(v)),
			bbox: rect(data.bbox),
			baseline: data.baseline === undefined ? undefined : number(data.baseline),
			trim: numbers(data.trim, "left", "right"),
			name: data.name === undefined ? undefined : string(data.name)
		};
	} catch {
		return undefined;
	}
}
