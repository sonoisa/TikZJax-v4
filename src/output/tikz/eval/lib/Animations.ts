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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryanimations.code.tex
 *    tex/generic/pgf/modules/pgfmoduleanimations.code.tex
 *    tex/generic/pgf/systemlayer/pgfsys-common-svg.def
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the key animate with its entries, timelines and options, the
 *    table of the attributes, the timelines attached to the objects when they start, and the keyframes of an
 *    animation with its splines (as the driver of SVG makes them), written over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library animations of the evaluation (Part II of docs/tikz_language_specification.html, section 36): the key
// animate (and the specifications :attribute={…} that are its keys), the entries of the timelines of the objects to
// come, and the animations that an object gets when it starts (its id hook). A library of eval/lib/, the last layer of
// the evaluation.

import {NameTable} from "../../../../core/tikz/NameTable.js";
import {error, notRight} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {lexTeX} from "../../../../input/tikz/TexInput.js";
import {AST, isMissing} from "../../../../input/tikz/TikzNodes.js";
import type {NoValue} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import {TikzUtil, UserText} from "../../../../util/tikz/TikzUtil.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {PathData, Point, Rect, Transform} from "../../../../util/tikz/Geometry.js";
import {Code, defineKeyFamily, Env, none} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {DrawingContext} from "../../DrawingContext.js";
import {combineValues, cubic, sameCommands, snapshotTracks} from "../../Graphics.js";
import type {Animation, AnimationAttribute, AnimationEvent, AnimationValue} from "../../Graphics.js";
import {Keys} from "../../Keys.js";
import type {KeyUse} from "../../Keys.js";
import type {TargetPart} from "../../Shapes.js";
import {currentNameText, readKeyValue, readRequired} from "../../Macros.js";
import type {ObjectKind, TargetSpecs} from "../../Objects.js";
import {Read, readAngle, withReadValue} from "../../Read.js";
import {dashLengths, pendingDash, phase} from "../PathUses.js";
import {setArrows} from "../Arrows.js";
import {scanPoint, sideAnchors} from "../Coordinates.js";
import {pathElements, round} from "../Paths.js";
import {addIdHook} from "../Scopes.js";
import {optionsOf} from "../Values.js";

// ---- the timelines and the state of the library (section 19)

/**
 * An option of a timeline of animations that an entry carries (the options of section 36, AnimationOption; the keys
 * under /tikz/animate/options/, tikzlibraryanimations.code.tex 474-503): how often it repeats (a count, or for ever
 * when it has none, or for a duration, accumulating its values), whether its last value stays, when it can restart, an offset of its
 * begin or its end, an event of an object that begins or ends it (id undefined: the object animated), the control
 * points of the spline into and out of the entry, a value that stays until the next entry or jumps to it, the path of
 * a motion (read where the object starts, with the transformation of the key), and the origin of a transformation.
 */
type AnimationOption =
	| {
			readonly kind: "repeats";
			// (undefined: for ever)
			readonly count: number | undefined;
			readonly dur: number | undefined;
			readonly accumulate: boolean;
	  }
	| {readonly kind: "contour"; readonly apply: (c: DrawingContext) => void}
	| {readonly kind: "snapshot"; readonly start: number}
	| {readonly kind: "freeze"}
	| {readonly kind: "restart"; readonly mode: "always" | "never" | "whenNotActive"}
	| {readonly kind: "begin" | "end"; readonly t: number}
	| {
			readonly kind: "begin on" | "end on";
			readonly event: AnimationEvent["event"];
			readonly repeat: number | undefined;
			readonly id: string | undefined;
			readonly delay: number;
	  }
	| {readonly kind: "name"; readonly name: string}
	| {readonly kind: "transform"; readonly keys: AST.KeyList}
	| {readonly kind: "entry control" | "exit control"; readonly t: number; readonly v: number}
	| {readonly kind: "stay" | "jump"}
	| {readonly kind: "along"; readonly path: AST.SourceSpan; readonly sloped: boolean; readonly T: Transform}
	| {readonly kind: "origin"; readonly p: Point};

/**
 * The value of an entry: as written (read by the rule of the attribute where the object starts), or the fraction of
 * the path of a motion that along … in gives its entries (value=0 and value=1: tikzlibraryanimations.code.tex 555-557).
 */
type EntryValue =
	| {readonly kind: "written"; readonly span: AST.SourceSpan}
	| {readonly kind: "fraction"; readonly x: number};

/**
 * An entry of a timeline (\tikz@timeline@entry): its time in s (base: the base value; undefined: an entry of options
 * only), its value, and the options in effect at the entry, in their order.
 */
interface TimelineEntry {
	readonly time: number | "base" | undefined;
	readonly value: EntryValue | undefined;
	readonly options: readonly AnimationOption[];
}

/**
 * A timeline (one for each object, attribute and id: \tikz@a@tlc@…, tikzlibraryanimations.code.tex 838-886): the
 * attribute of TikZ that it animates (the attribute table of section 36), its id, the transformation where its first
 * entry was made (that of the points of a position: \tikz@anim@position@parse scans them there), and its entries in
 * their order.
 */
interface Timeline {
	readonly attribute: string;
	readonly id: string;
	readonly T: Transform;
	readonly entries: TimelineEntry[];
}

// the values of the keys of animate (the keys under /tikz/animate/, which Key /tikz/animate reads in its group;
// tikzlibraryanimations.code.tex 45-60, 378-384): the names of the objects and of the attributes and the id of the
// entries to make, the time of the entry (\tikz@animation@time), the time so far and the times that later and fork
// count from (\tikz@anim@t, \tikz@anim@t@current, \tikz@anim@t@base), the options and the value that the entries carry
// (the exec options), and the event that begin on and end on read (/pgf/animation/events/: its name, the count of a
// repeat, its object, its delay)
const ANIMATE_KEYS = {
	animObjects: none<readonly string[]>(),
	animAttributes: none<readonly string[]>(),
	animId: none<string>(),
	animTime: none<number | "base">(),
	animT: none<number>(),
	animCurrent: none<number>(),
	animBase: none<number>(),
	animOptions: none<readonly AnimationOption[]>(),
	animValue: none<EntryValue>(),
	animEvent: none<AnimationEvent["event"]>(),
	animEventRepeat: none<number>(),
	animEventId: none<string>(),
	animEventDelay: none<number>()
};
type AnimateKeys = typeof ANIMATE_KEYS;

/** The fields of Γ of the library. */
interface AnimationPictureFields {
	// Γ.timelines: the timelines of the animations not yet attached, by the names of the objects that they animate
	// (myself: the next object; \tikzanimationattachto, tikzlibraryanimations.code.tex 771-787)
	readonly timelines: Map<string, Timeline[]>;
}

declare module "../../Env.js" {
	interface KeyFamilies {
		animate: AnimateKeys;
	}
	interface Env extends AnimateKeys {
		layoutTimelines: Map<string, Timeline[]> | undefined;
		viewTracks: TargetSpecs | undefined;
		snapshot: {time: number; after: boolean} | undefined;
	}
}

declare module "../../DrawingContext.js" {
	interface DrawingContext extends AnimationPictureFields {}
}

defineKeyFamily("animate", ANIMATE_KEYS);
// Only the snapshot setting is inherited by an inner picture. The two
// temporary bindings belong to the layout pass and the scope being drawn.
Env.initializers.push(function (env) {
	env.snapshot = undefined;
	env.layoutTimelines = undefined;
	env.viewTracks = undefined;
});
Env.pictureStarts.push({layoutTimelines: undefined, viewTracks: undefined});

DrawingContext.initializers.push(function (context) {
	var animation: AnimationPictureFields = {timelines: new Map()};
	Object.assign(context, animation);
});

// ---- the table of the attributes (tikzlibraryanimations.code.tex 656-707)

/** How the value of an attribute is read where the object starts (the parsers of 196-300). */
type ValueKind =
	| "path"
	| "dash"
	| "dash pattern"
	| "dash phase"
	| "view"
	| "color"
	| "length"
	| "number"
	| "angle"
	| "slant"
	| "boolean"
	| "point"
	| "xshift"
	| "yshift"
	| "scale"
	| "xscale"
	| "yscale"
	| "position";

/**
 * What an attribute of TikZ animates (the attribute table of section 36, tikzlibraryanimations.code.tex 666-689): the
 * attributes of the output (more than one for the pgf attribute color: fill and stroke, pgfsys-common-svg.def 1144;
 * the first carries the name of the animation, as the driver of SVG gives the id to the first element only), the part
 * of a node and of another object that it animates (the node type and the scope type of TikZ; undefined: none), how
 * its values are read, whether it transforms the canvas of its target (the transforming animations of the driver of
 * SVG, 1173-1183), whether it is a motion when along is given (the pgf attribute \iftikz@anim@along motion: shift and
 * position), and whether its setup resets the transformation of its canvas (\tikz@anim@position@setup, 701-711).
 */
type AttributeOutput = {
	readonly attributes: readonly AnimationAttribute[];
	readonly node: TargetPart | undefined;
	readonly scope: TargetPart | undefined;
	readonly read: ValueKind;
	readonly transforms: boolean;
	readonly along: boolean;
	readonly position: boolean;
};

const output = (
	node: TargetPart | undefined,
	scope: TargetPart | undefined,
	attributes: readonly AnimationAttribute[],
	read: ValueKind,
	moves: Partial<Pick<AttributeOutput, "transforms" | "along" | "position">> = {}
): AttributeOutput => ({
	attributes,
	node,
	scope,
	read,
	transforms: moves.transforms ?? false,
	along: moves.along ?? false,
	position: moves.position ?? false
});
const own = (attribute: AnimationAttribute, read: ValueKind) => output("object", "object", [attribute], read);
const background = (attributes: readonly AnimationAttribute[], read: ValueKind) =>
	output("background", "object", attributes, read);
const text = (attribute: AnimationAttribute, read: ValueKind) => output("text", undefined, [attribute], read);
const canvas = (attribute: AnimationAttribute, read: ValueKind, along = false, position = false) =>
	output("object", "object", [attribute], read, {transforms: true, along, position});

/**
 * The attributes and their output channels (section 36).
 */
const ATTRIBUTES: Readonly<Record<string, AttributeOutput>> = {
	"@color": background(["fill", "stroke"], "color"),
	"fill": background(["fill"], "color"),
	"draw": background(["stroke"], "color"),
	"line width": background(["stroke-width"], "length"),
	"opacity": own("opacity", "number"),
	"fill opacity": own("fill-opacity", "number"),
	"draw opacity": own("stroke-opacity", "number"),
	"text opacity": text("fill-opacity", "number"),
	"text": text("color", "color"),
	"visible": own("visibility", "boolean"),
	"stage": own("visibility", "boolean"),
	"rotate": canvas("rotate", "angle"),
	"scale": canvas("scale", "scale"),
	"xscale": canvas("scale", "xscale"),
	"yscale": canvas("scale", "yscale"),
	"xskew": canvas("skewX", "angle"),
	"yskew": canvas("skewY", "angle"),
	"xslant": canvas("skewX", "slant"),
	"yslant": canvas("skewY", "slant"),
	"shift": canvas("translate", "point", true),
	"xshift": canvas("translate", "xshift"),
	"yshift": canvas("translate", "yshift"),
	"position": canvas("translate", "position", true, true),
	"path": background(["d"], "path"),
	"dash pattern": background(["stroke-dasharray", "stroke-dashoffset"], "dash pattern"),
	"dash phase": background(["stroke-dasharray", "stroke-dashoffset"], "dash phase"),
	"dash": background(["stroke-dasharray", "stroke-dashoffset"], "dash"),
	"view": output(undefined, "object", ["viewBox"], "view")
};
// (an attribute that the table does not have: \tikzerror{Unknown animation attribute '…'},
// tikzlibraryanimations.code.tex 419-424)
const ATTRIBUTE_TABLE = new NameTable("animation attribute", new Map(Object.entries(ATTRIBUTES)));

/**
 * The lists of attributes (\tikzanimationdefineattributelist, 655-660): an attribute that names others, each of which
 * makes a timeline of its own (color: @color and text, 664).
 */
const ATTRIBUTE_LISTS: Readonly<Record<string, readonly string[]>> = {color: ["@color", "text"]};

/** The attributes of TikZ that an attribute written names: itself, or those of its list. */
function attributesOf(attribute: string): readonly string[] {
	return ATTRIBUTE_LISTS[attribute] ?? [attribute];
}

// ---- the key animate and its entries

/** The time of the cursor of the entries (\tikz@anim@t), the time that later counts from and the base of fork. */
function cursor(context: DrawingContext): {t: number; current: number; base: number} {
	var env = context.env;
	return {t: env.animT ?? 0, current: env.animCurrent ?? 0, base: env.animBase ?? 0};
}

/** SetTime(t): the entries to make are at the time t after the base (\tikz@anim@set@time, 92-97). */
function setTime(context: DrawingContext, t: number): void {
	var env = context.env;
	env.animCurrent = t;
	env.animT = t;
	env.animTime = t + cursor(context).base;
}

/**
 * The time t of a timing key or a value of time (<anim-time>: \tikz@anim@parse@time, 585-595): t later is t after the
 * last time set.
 */
/** @spec TimeOf */
function timeOf(context: DrawingContext, t: AST.AnimTime): number {
	/** @branch TimeOf[run] */
	return (
		Read.number(context, t.t) +
		(t.later.isSome()
			? /** @branch TimeOf[if t.later ≠ None] */ cursor(context).current
			: /** @branch TimeOf[else of if t.later ≠ None] */ 0)
	);
}

/**
 * SyncScope(keys, before, after): the keys in a group, before and after which run before and after them; the time
 * after the group is the time that the keys reached (\tikz@anim@sync@scope, 81-90).
 */
function syncScope(context: DrawingContext, keys: () => void, before: () => void, after: () => void): void {
	var end = context.group(function () {
		before();
		keys();
		after();
		var c = cursor(context);
		return c.t + c.base;
	});
	setTime(context, end - cursor(context).base);
}

/** ValueKeys(V): the value of the key in use read as its keys (\tikzanimateset{#1}): none without a value. */
function valueKeys(context: DrawingContext): AST.KeyList {
	return isMissing(Keys.currentValue(context))
		? new AST.KeyList(List.empty)
		: Code.read(Code.keylistRule, Keys.currentText(context));
}

/** Names(xs): the names of a list of names of the objects or the attributes, without the empty ones. */
function names(context: DrawingContext, xs: AST.Items<AST.Text>): string[] {
	return xs.items
		.toArray()
		.map((x) => Read.name(context, x))
		.filter((n) => n !== "");
}

/**
 * Entry(os, as, i, keys): the entry of the objects os, the attributes as and the id i (each kept when empty), with
 * its keys (\tikz@anim@parse@colon and \tikz@anim@set@object, \tikz@anim@set@attr, \tikz@anim@set@id: 133-174).
 */
/** @spec Entry */
function entry(
	context: DrawingContext,
	os: readonly string[],
	as: readonly string[],
	i: Option<AST.Text>,
	keys: AST.KeyList
): void {
	/** @branch Entry[run] */
	syncScope(
		context,
		() => Keys.applyKeyList(context, keys),
		function () {
			var env = context.env;
			if (os.length > 0) {
				/** @branch Entry[if os ≠ []] */
				env.animObjects = os;
			}
			if (as.length > 0) {
				/** @branch Entry[if as ≠ []] */
				env.animAttributes = as;
			}
			var id = i.map((x) => Read.name(context, x)).getOrElse("");
			if (id !== "") {
				/** @branch Entry[if i ≠ ⊥ and Name(i) ≠ ""] */
				env.animId = id;
			}
		},
		() => makeEntry(context)
	);
}

/**
 * MakeEntry: an entry of the timeline of each object and attribute of the keys (\tikz@anim@make@entry, 404-417), with
 * the time, the value and the options of the keys now; none when there is no object, no attribute, or neither an
 * option nor a value. An attribute list names its attributes (color: @color and text, 412, 655-664), each with its own
 * timeline. An attribute that the table does not have is an error (419-433).
 */
/** @spec MakeEntry */
function makeEntry(context: DrawingContext): void {
	/** @branch MakeEntry[run] */
	var env = context.env;
	var options = env.animOptions ?? [],
		value = env.animValue;
	var objects = env.animObjects ?? [],
		attributes = env.animAttributes ?? [];
	if (options.length === 0 && value === undefined) return;
	for (const object of objects) {
		for (const attribute of attributes.flatMap(attributesOf)) {
			ATTRIBUTE_TABLE.get(attribute);
			var id = env.animId ?? "default";
			const table = env.layoutTimelines ?? context.timelines;
			var timelines = table.get(object) ?? [];
			var tl = timelines.find((x) => x.attribute === attribute && x.id === id);
			if (tl === undefined) {
				tl = {attribute, id, T: env.T, entries: []};
				table.set(object, [...timelines, tl]);
			}
			tl.entries.push({time: env.animTime, value, options});
		}
	}
}

/** AddOption(o): the entries made from now on carry the option o (\tikz@anim@add, 389). */
/** @spec AddOption */
function addOption(context: DrawingContext, o: AnimationOption): void {
	if ((o.kind === "entry control" || o.kind === "exit control") && !(o.t >= 0 && o.t <= 1))
		throw error(o.kind + " time must be between 0 and 1");
	context.env.animOptions = [...(context.env.animOptions ?? []), o];
}

/**
 * AnimationValue(q): a quote in the keys of animate, "v" (the first char syntax of animate, 180-194): an entry with
 * the value v, after the options that follow it with = ("v" = o); "v" base makes the base value v too.
 */
/** @spec AnimationValue */
function animationValue(context: DrawingContext, q: AST.Quote): void {
	/** @branch AnimationValue[run] */
	var value: EntryValue = {kind: "written", span: q.text.span};
	// (what follows the value, read by <anim-quote-rest> when the quote was parsed; a rest that it does not read is not
	// one of a value: TikZ stops there, as \tikz@animation@value@rest takes =)
	if (!q.anim.isSome()) {
		/** @branch AnimationValue[if q.anim = None] */
		throw notRight("/tikz/animate", q.rest.getOrElse(UserText.constant("")));
	}
	var r = q.anim.get;
	if (r.base.isSome()) {
		/** @branch AnimationValue[if r.base ≠ None] */
		syncScope(
			context,
			function () {},
			function () {
				context.env.animTime = "base";
				context.env.animValue = value;
			},
			() => makeEntry(context)
		);
	}
	syncScope(
		context,
		() => Keys.applyKeyList(context, r.keys.getOrElse(new AST.KeyList(List.empty))),
		() => (context.env.animValue = value),
		() => makeEntry(context)
	);
}

/** Animate(keys): the keys of animate under /tikz/animate/, in a group of their own (46-55). */
function animate(context: DrawingContext, keys: AST.KeyList): void {
	context.group(function () {
		optionsOf(context, "animate", function () {
			Keys.keysOf(context, "animate", keys, "/tikz/animate/");
		});
	});
}

// (animate: a quote among its keys being a value)
/** @spec Key /tikz/animate */
Keys.define("/tikz/animate", function (c, v) {
	/** @branch Key /tikz/animate[run] */
	withReadValue(c, v, (keys) => animate(c, keys));
});

/**
 * AnimSpec(s): a specification :a={v} (an item of a key list, <anim-spec>), the entry of the object myself, the
 * attributes a and the keys v: animate={myself:={:{a}={v}}} (34-37).
 */
/** @spec AnimSpec */
function animSpec(context: DrawingContext, s: AST.AnimSpec): void {
	/** @branch AnimSpec[run] */
	// (the attributes are written as the name of a key item: read where they are used, as a value of animate)
	const value = readKeyValue("/tikz/animate", TikzParser.animEntry, s.attributesRange);
	withReadValue(context, value, function (e) {
		const attributes = names(context, e.attributes);
		var item = Keys.native("anim spec", (c) => entry(c, ["myself"], attributes, e.id, s.keys));
		animate(context, new AST.KeyList(List.empty.prepend<Option<AST.KeyItemType>>(new Option.Some(item))));
	});
}

Keys.defineAnimationItems({value: animationValue, spec: animSpec});

/**
 * AnimateUnknown(n): an unknown key of animate: object:attribute_id, an option, or a time (124-170, 456-472,
 * 576-583).
 */
/** @spec AnimateUnknown */
function animateUnknown(c: DrawingContext, n: string): KeyUse | undefined {
	/** @branch AnimateUnknown[run] */
	// (the name of the key, \pgfkeyscurrentname, expanded: read by the rules of its forms below)
	var P = "/tikz/animate/" + n;
	var written = () => lexTeX(currentNameText(c.env)).span();
	if (TikzUtil.lastOutsideBraces(n, ":") >= 0) {
		/** @branch AnimateUnknown[if n が {…} の外に ':' を含む] */
		return function () {
			var e = readRequired(c, TikzParser.animEntry, written(), P);
			entry(c, names(c, e.objects), names(c, e.attributes), e.id, valueKeys(c));
		};
	}
	var u = Keys.tryUnder(c, "/tikz/animate/options/", n);
	if (u !== undefined) {
		/** @branch AnimateUnknown[if u ≠ ⊥] */
		return u;
	}
	if (!/^[0-9+\-.(]/.test(n)) {
		/** @branch AnimateUnknown[if n が数字、'-'、'+'、'.'、'(' で始まらない] */
		// (a key that is no time is no key of the table: Unknown key; TikZ says "I do not know the timing key …",
		// tikzlibraryanimations.code.tex 576-583)
		return undefined;
	}
	return function () {
		var t = readRequired(c, TikzParser.animTime, written(), P);
		syncScope(
			c,
			() => Keys.applyKeyList(c, valueKeys(c)),
			() => setTime(c, timeOf(c, t)),
			() => makeEntry(c)
		);
	};
}
Keys.defineUnknown("/tikz/animate", animateUnknown);

// (the core keys, 54-60)
Keys.define("/tikz/animate/scope", function (c, v) {
	withReadValue(c, v, (keys) => c.group(() => Keys.applyKeyList(c, keys)));
});
Keys.define("/tikz/animate/sync", function (c, v) {
	withReadValue(c, v, (keys) =>
		syncScope(
			c,
			() => Keys.applyKeyList(c, keys),
			function () {},
			function () {}
		)
	);
});
Keys.define("/tikz/animate/entry", function (c) {
	makeEntry(c);
});
// (the names of the objects and of the attributes, kept when there are none: \tikz@anim@set@object, 152-174)
Keys.define("/tikz/animate/object", function (c, v: KeyArg<AST.Items<AST.Text>>) {
	withReadValue(c, v, function (xs) {
		var os = names(c, xs);
		if (os.length > 0) c.env.animObjects = os;
	});
});
Keys.define("/tikz/animate/attribute", function (c, v: KeyArg<AST.Items<AST.Text>>) {
	withReadValue(c, v, function (xs) {
		var as = names(c, xs);
		if (as.length > 0) c.env.animAttributes = as;
	});
});
Keys.define("/tikz/animate/id", function (c, v: KeyArg<AST.Text>) {
	var id = Read.name(c, v);
	if (id !== "") c.env.animId = id;
});
Keys.define("/tikz/animate/time", function (c, v: KeyArg<AST.AnimTime>) {
	withReadValue(c, v, (t) => setTime(c, timeOf(c, t)));
});
// (resume: the time after the base, 65, 111-115)
Keys.define("/tikz/animate/resume", function (c, v: KeyArg<AST.AnimTime>) {
	withReadValue(c, v, (t) => setTime(c, timeOf(c, t) - cursor(c).base));
});
// (fork: the time becomes the base of the entries that follow, from 0, 66-67)
Keys.define("/tikz/animate/fork", function (c, v: KeyArg<AST.AnimTime>) {
	withReadValue(c, v, function (t) {
		var env = c.env;
		env.animBase = timeOf(c, t) + cursor(c).base;
		env.animT = 0;
	});
});
// (value: the value as written, read by the rule of the attribute where the object starts)
Keys.define("/tikz/animate/value", function (c) {
	c.env.animValue = {kind: "written", span: Keys.currentText(c)};
});
// (base: an entry of the base value, 59)
Keys.define("/tikz/animate/base", function (c) {
	var keys = valueKeys(c);
	c.group(function () {
		c.env.animTime = "base";
		Keys.applyKeyList(c, keys);
		makeEntry(c);
	});
});
// (remember stores the time in a macro of TeX, \global\let: a name not usable in TikZJax, section 20 and section 38,
// issue-animations)

// ---- the options (474-503)

for (const n of ["forever", "freeze"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, (c) => addOption(c, {kind: "freeze"}));
}
Keys.define(
	"/tikz/animate/options/restart",
	function (c, v: KeyArg<AST.Text<"true" | "false" | "never" | "when not active">>) {
		var w = Read.word(c, v);
		addOption(c, {
			kind: "restart",
			mode: w === "true" ? "always" : w === "when not active" ? "whenNotActive" : "never"
		});
	}
);
// (repeats: empty for ever, a count, for a duration, accumulating: pgfmoduleanimations.code.tex 375-400)
for (const n of ["repeats", "repeat"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, function (c, v: KeyArg<AST.AnimRepeats | NoValue>) {
		withReadValue(c, v, function (r) {
			var number = (x: Option<AST.Captured<AST.Expr>>) => x.map((e) => Read.number(c, e)).getOrElse(undefined);
			addOption(
				c,
				isMissing(r)
					? {kind: "repeats", count: undefined, dur: undefined, accumulate: false}
					: {kind: "repeats", count: number(r.count), dur: number(r.dur), accumulate: r.accumulating.isSome()}
			);
		});
	});
}
for (const n of ["begin", "end"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, (c, v: KeyArg<AST.Expr>) => addOption(c, {kind: n, t: Read.number(c, v)}));
}
// (begin on and end on: the event of /pgf/animation/events/, of the object animated unless of or of next names one,
// whose id is looked up now: \tikz@anim@event, 545-562; pgfmoduleanimations.code.tex 483-503)
for (const n of ["begin", "end"] as const) {
	Keys.define(`/tikz/animate/options/${n} on`, function (c, v: KeyArg<AST.KeyList>) {
		withReadValue(c, v, function (keys) {
			var event = c.group(function () {
				var env = c.env;
				env.animEvent = env.animEventId = env.animEventDelay = env.animEventRepeat = undefined;
				Keys.keys(c, keys, "/pgf/animation/events/");
				return {
					event: env.animEvent,
					repeat: env.animEventRepeat,
					id: env.animEventId,
					delay: env.animEventDelay ?? 0
				};
			});
			// (a repeat is the event repeat(n), pgfmoduleanimations.code.tex 491-499)
			var name: AnimationEvent["event"] = event.repeat !== undefined ? "repeat" : event.event;
			if (name === undefined) throw error("No event specified");
			addOption(c, {
				kind: n === "begin" ? "begin on" : "end on",
				event: name,
				repeat: event.repeat,
				id: event.id,
				delay: event.delay
			});
		});
	});
}
for (const [n, event] of [
	["click", "click"],
	["mouse down", "mousedown"],
	["mouse up", "mouseup"],
	["mouse over", "mouseover"],
	["mouse out", "mouseout"],
	["mouse move", "mousemove"],
	["begin", "begin"],
	["end", "end"]
] as const) {
	Keys.define(`/pgf/animation/events/${n}`, (c) => (c.env.animEvent = event));
}
Keys.define("/pgf/animation/events/repeat", function (c, v: KeyArg<AST.Expr>) {
	c.env.animEventRepeat = Read.number(c, v);
});
/**
 * The name and the part of an object of the events (\pgf@anim@decomp, pgfmoduleanimations.code.tex 291-303): name.part,
 * the part background or text of a node.
 */
function eventObject(
	c: DrawingContext,
	v: KeyArg<AST.AnimEventObject>,
	ref: (name: string) => string | undefined
): void {
	withReadValue(c, v, function (o) {
		// (the table is the ids of the picture; TikZ adds "Did you mean 'of next=…'?" to the text of a name without an
		// id, pgfmoduleanimations.code.tex 508-514)
		var id = new NameTable("object/node name", {get: ref}).get(Read.name(c, o.name));
		c.env.animEventId = id + o.part.map((p) => "." + p).getOrElse("");
	});
}
Keys.define("/pgf/animation/events/of", function (c, v: KeyArg<AST.AnimEventObject>) {
	eventObject(c, v, (name) => c.ids.refPrev(name));
});
Keys.define("/pgf/animation/events/of next", function (c, v: KeyArg<AST.AnimEventObject>) {
	eventObject(c, v, (name) => c.ids.refNext(name));
});
Keys.define("/pgf/animation/events/delay", function (c, v: KeyArg<AST.Expr>) {
	c.env.animEventDelay = Read.number(c, v);
});
// (origin: the point that the transformations are about, scanned now, 366-367)
Keys.define("/tikz/animate/options/origin", function (c, v) {
	withReadValue(c, v, (ce) => addOption(c, {kind: "origin", p: scanPoint(c, ce, c.pathEnv.S)}));
});
// (along: the path of a motion, sloped or upright, in a time: the entries of the fractions 0 and 1, 512-543)
Keys.define("/tikz/animate/options/along", function (c, v: KeyArg<AST.AnimAlong>) {
	withReadValue(c, v, function (a) {
		addOption(c, {kind: "along", path: a.path.span, sloped: a.mode === "sloped", T: c.env.T});
		a.time.foreach(function (t) {
			// (in: the entries of the fractions 0 and 1 of the path, at 0 and at the time t,
			// scope={time=0,value=0,entry,time=#1,value=1,entry}: 555-557)
			c.group(function () {
				setTime(c, 0);
				c.env.animValue = {kind: "fraction", x: 0};
				makeEntry(c);
				setTime(c, timeOf(c, t));
				c.env.animValue = {kind: "fraction", x: 1};
				makeEntry(c);
			});
		});
	});
});
// (entry control and exit control: the control points of the spline into and out of an entry, {t}{v}, 794-803)
for (const n of ["entry control", "exit control"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, function (c, v: KeyArg<AST.AnimControl>) {
		withReadValue(c, v, function (tv) {
			const t = Read.number(c, tv.t);
			addOption(c, {kind: n, t, v: Read.number(c, tv.v)});
		});
	});
}
for (const n of ["stay", "jump"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, (c) => addOption(c, {kind: n}));
}
// (ease, ease in, ease out: the controls of their styles, 487-501)
for (const n of ["ease", "ease in", "ease out"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, function (c, v: KeyArg<AST.Expr>) {
		var x = Read.number(c, v);
		if (n !== "ease out") addOption(c, {kind: "entry control", t: 1 - x, v: 1});
		if (n !== "ease in") addOption(c, {kind: "exit control", t: x, v: 0});
	});
}
// (transform: the keys of TikZ that transform the coordinates of the animation further, applied where the object
// starts, at once, 489; pgfmoduleanimations.code.tex 595-598)
Keys.define("/tikz/animate/options/transform", function (c, v: KeyArg<AST.KeyList>) {
	withReadValue(c, v, (keys) => addOption(c, {kind: "transform", keys}));
});
for (const n of ["of", "after"] as const) {
	Keys.define(`/tikz/make snapshot ${n}`, function (c, v: KeyArg<AST.Expr | AST.Text<"">>) {
		const time = Read.unlessEmpty(c, v, (e) => Read.number(c, e));
		c.env.snapshot = time === undefined ? undefined : {time, after: n === "after"};
	});
}
Keys.define("/tikz/make snapshot if necessary", function () {});
Keys.define("/tikz/animate/options/begin snapshot", function (c, v: KeyArg<AST.Expr>) {
	addOption(c, {kind: "snapshot", start: Read.number(c, v)});
});
Keys.define("/tikz/animate/options/arrows", function (c, v: KeyArg<AST.Tokens>) {
	addOption(c, {
		kind: "contour",
		apply: (context) => withReadValue(context, v, (t) => setArrows(context, t.writtenText()))
	});
});
for (const n of ["shorten >", "shorten <"] as const) {
	Keys.define(`/tikz/animate/options/${n}`, function (c, v: KeyArg<AST.Expr>) {
		addOption(c, {
			kind: "contour",
			apply: (context) => {
				const length = Read.length(context, v);
				if (n === "shorten >") context.env.shortenEnd = length;
				else context.env.shortenStart = length;
			}
		});
	});
}
// (name: the animation gets the id of the name, which the events of other animations refer to, 476;
// pgfmoduleanimations.code.tex 320)
Keys.define("/tikz/animate/options/name", function (c, v: KeyArg<AST.Text>) {
	addOption(c, {kind: "name", name: Read.name(c, v)});
});

// ---- the animations of an object when it starts (its id hook, 723-746, and \tikz@anim@create, 868-890)

/** ReadAnimationValue(P, kind, v, tl): read the value where the object starts (the parsers, 196-300). */
/** @spec ReadAnimationValue */
function readAnimationValue(
	context: DrawingContext,
	P: string,
	kind: ValueKind,
	v: AST.SourceSpan,
	tl: Timeline
): AnimationValue {
	/** @branch ReadAnimationValue[run] */
	var number = () => Read.number(context, readKeyValue(P, TikzParser.xFull, v));
	var length = () => Read.length(context, readKeyValue(P, TikzParser.xFull, v));
	var point = (p: Point): AnimationValue => ({kind: "point", p});
	switch (kind) {
		case "path": {
			const {path, bounds} = animationPath(context, P, v, context.env.T);
			if (bounds) {
				context.addbb({x: bounds.x0, y: bounds.y0});
				context.addbb({x: bounds.x1, y: bounds.y1});
			}
			return {kind: "path", path};
		}
		case "view":
			return withReadValue(context, readKeyValue(P, TikzParser.animView, v), function (view) {
				const corners = view.items.toArray();
				const points = corners
					.slice(0, 2)
					.map((c) => Geometry.apply(context.env.T, scanPoint(context, c, context.pathEnv.S)));
				const border = context.pathEnv.border;
				const bounds = corners.length === 1 && border ? sideAnchors(context, border.node) : points;
				let box = Geometry.extend(undefined, bounds[0]);
				for (const p of bounds.slice(1)) box = Geometry.extend(box, p);
				return {kind: "list", data: [box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0]};
			});
		case "dash":
		case "dash pattern":
		case "dash phase": {
			const state = context.env.dashState;
			const d = context.env.dash;
			const lengths = kind === "dash phase" && d ? pendingDash(context, d) : state.dash;
			const data =
				kind === "dash"
					? withReadValue(context, readKeyValue(P, TikzParser.dash, v), (x) => [
							...dashLengths(context, x.pattern),
							Read.length(context, x.phase)
						])
					: kind === "dash phase"
						? [...lengths, length()]
						: [
								...withReadValue(context, readKeyValue(P, TikzParser.dashPattern, v), (x) => dashLengths(context, x)),
								phase(context)
							];
			return {kind: "list", data};
		}
		case "color":
			return {kind: "color", color: Read.color(context, readKeyValue(P, TikzParser.colorExpr, v))};
		case "length":
			return {kind: "number", x: length()};
		case "number":
			return {kind: "number", x: number()};
		case "angle":
			// (an angle that the user wrote, in degrees: ReadAngle)
			return {kind: "number", x: readAngle(context, readKeyValue(P, TikzParser.xFull, v))};
		case "slant":
			return {kind: "number", x: (Math.atan(number()) * 180) / Math.PI};
		case "boolean":
			// (true and false: the map of visible and stage, pgfmoduleanimations.code.tex 134-135)
			return {kind: "visibility", visible: Read.bool(context, readKeyValue(P, TikzParser.boolValue, v))};
		case "xshift":
			return point({x: length(), y: 0});
		case "yshift":
			return point({x: 0, y: length()});
		case "scale":
			return point({x: number(), y: number()});
		case "xscale":
			return point({x: number(), y: 1});
		case "yscale":
			return point({x: 1, y: number()});
		case "point":
			return point(scanPoint(context, readKeyValue(P, TikzParser.coordValue, v), context.pathEnv.S));
		case "position": {
			// (a position is a point of the coordinates of the entries, from the origin of the object: 230-245)
			var q = Geometry.apply(tl.T, scanPoint(context, readKeyValue(P, TikzParser.coordValue, v), context.pathEnv.S));
			return point(Geometry.sub(q, Geometry.apply(context.env.T, Geometry.origin)));
		}
	}
}

/**
 * EntryValue(P, kind, value, tl): read a value as an attribute or as the fraction of a motion (along: its
 * values are fractions, the ones that along … in gives or numbers written).
 */
/** @spec EntryValue */
function entryValue(
	context: DrawingContext,
	P: string,
	kind: ValueKind | "fraction",
	value: EntryValue,
	tl: Timeline
): AnimationValue {
	/** @branch EntryValue[run] */
	switch (value.kind) {
		case "fraction":
			return {kind: "number", x: value.x};
		case "written":
			return kind === "fraction"
				? {kind: "number", x: Read.number(context, readKeyValue(P, TikzParser.xFull, value.span))}
				: readAnimationValue(context, P, kind, value.span, tl);
	}
}

/** AnimationPath(P, span, T): finish the group in its own drawing, measuring it before rounding. */
/** @spec AnimationPath */
function animationPath(
	context: DrawingContext,
	P: string,
	span: AST.SourceSpan,
	T: Transform
): {path: PathData; bounds: Rect | undefined} {
	/** @branch AnimationPath[run] */
	const snake = context.env.snaked;
	const value = readKeyValue(P, TikzParser.pathValue, span);
	const box = context.aside();
	return context.group(() =>
		box.run(() =>
			context.newpath(function () {
				context.env.snaked = snake;
				context.env.T = T;
				context.env.shiftBoxes = [];
				withReadValue(context, value, (v) => pathElements(context, v.elems));
				return {path: round(context.pathEnv.segs), bounds: context.currentBox().rect};
			})
		)
	);
}

/** AlongPath(span, T): express motion relative to the origin without enlarging the picture. */
/** @spec AlongPath */
function alongPath(context: DrawingContext, span: AST.SourceSpan, T: Transform | undefined): PathData {
	/** @branch AlongPath[run] */
	const origin = Geometry.apply(context.env.T, Geometry.origin);
	const {path} = animationPath(context, "/tikz/animate/options/along", span, T ?? Geometry.identity);
	return T === undefined ? path : path.map((s) => Geometry.mapSegment((p) => Geometry.sub(p, origin), s));
}

/** A spline of the driver of SVG between two entries (x1 y1 x2 y2). */
type Spline = readonly [number, number, number, number];
const linear: Spline = [0, 0, 1, 1];

/**
 * SplinePieces(x, y, u, v): split the cubic at its vertical extrema. On each monotone
 * piece the control points can be expressed in the unit square of the SVG spline.
 */
/** @spec SplinePieces */
function splinePieces(x: number, y: number, u: number, v: number): {time: number; value: number; s: Spline}[] {
	const a = 1 + 3 * (y - v),
		b = v - 2 * y;
	const d = Math.sqrt(b * b - a * y);
	// A monotone curve may still have a control outside its endpoint range.
	// Include the inflection to keep each control polygon monotone as well.
	const roots = a === 0 ? [-y / (2 * b)] : [(-b - d) / a, -b / a, (-b + d) / a];
	// Reversed time controls can also leave the unit square after a split.
	if (x > u) roots.push((2 * x - u) / (1 + 3 * (x - u)));
	const ends = [...new Set(roots.filter((t) => t > 1e-12 && t < 1 - 1e-12)), 1].sort((p, q) => p - q);
	return ends.map((r, i) => {
		const l = ends[i - 1] ?? 0;
		function controls(p: number, q: number): number[] {
			const delta = cubic(r, p, q) - cubic(l, p, q);
			const slope = (t: number) =>
				(((1 - t) ** 2 * p + 2 * t * (1 - t) * (q - p) + t ** 2 * (1 - q)) * (r - l)) / delta;
			const unit = (z: number) => Math.min(1, Math.max(0, z));
			return delta === 0 ? [0, 1] : [unit(slope(l)), unit(1 - slope(r))];
		}
		const [x1, x2] = controls(x, u),
			[y1, y2] = controls(y, v);
		return {time: cubic(r, x, u), value: cubic(r, y, v), s: [x1, y1, x2, y2]};
	});
}

/**
 * MotionAt(path, fraction): walk the segments by arc length to the point and direction
 * of the motion. Subdivide cubic arcs until the control polygon and chord agree.
 */
/** @spec MotionAt */
function motionAt(path: PathData, fraction: number): {p: Point; angle: number} {
	let p = Geometry.origin,
		start = p,
		length = 0;
	const lines: {start: Point; delta: Point; length: number}[] = [];
	function line(q: Point): void {
		const delta = Geometry.sub(q, p),
			size = Geometry.len(delta);
		if (size) lines.push({start: p, delta, length: size});
		length += size;
		p = q;
	}
	function curve(a: Point, b: Point, c: Point, d: Point, depth: number): void {
		function distance(x: Point, y: Point): number {
			return Geometry.len(Geometry.sub(x, y));
		}
		if (depth === 0 || distance(a, b) + distance(b, c) + distance(c, d) - distance(a, d) < 0.00001) {
			line(d);
			return;
		}
		for (const half of Geometry.cubicSplit([a, b, c, d], 0.5)) curve(...half, depth - 1);
	}
	for (const s of path) {
		if (s.op === "M") start = p = s.p;
		else if (s.op === "C") curve(p, s.c1, s.c2, s.p, 16);
		else line(s.op === "Z" ? start : s.p);
	}
	let left = length * fraction;
	for (const l of lines) {
		if (left <= l.length || l === lines.at(-1))
			return {p: Geometry.add(l.start, Geometry.mul(left / l.length, l.delta)), angle: Geometry.angle(l.delta)};
		left -= l.length;
	}
	return {p, angle: 0};
}

/** Project(attribute, v): split a compound dash into the two attributes of the driver. */
/** @spec Project */
function project(attribute: AnimationAttribute, v: AnimationValue): AnimationValue {
	if (v.kind === "list") {
		if (attribute === "stroke-dasharray") return {kind: "list", data: v.data.slice(0, -1)};
		if (attribute === "stroke-dashoffset") return {kind: "number", x: v.data.at(-1) ?? 0};
	}
	return v;
}

/**
 * MakeAnimation(id, tl, out, starts): the animations that a timeline makes for the object (\pgfanimateattributecode with
 * the entries of the timeline), one for each attribute of the output: the options of each entry, in order (begin, end,
 * begin on, end on and along once: \tikz@anim@exec@once; the others each time), and its value at its time; the
 * keyframes with their splines, a value that stays or jumps doubled as the driver of SVG doubles it
 * (pgfsys-common-svg.def 1258-1330).
 */
/** @spec MakeAnimation */
function makeAnimation(
	context: DrawingContext,
	objectId: string,
	tl: Timeline,
	out: AttributeOutput,
	starts: Map<Animation, number>
): Animation[] {
	/** @branch MakeAnimation[run] */
	var P = "/tikz/animate/" + tl.attribute;
	var env = context.env;
	const placement = env.T;
	let start = 0;
	var done = new Set<AnimationOption>();
	var repeat: Animation["repeat"] = undefined;
	var restart: Animation["restart"] = undefined;
	var freeze = false;
	var begin: AnimationEvent[] = [],
		end: AnimationEvent[] = [];
	var along: {path: PathData; rotate: boolean} | undefined = undefined;
	var origin: Point | undefined = undefined;
	var id: string | undefined = undefined;
	var transform: AST.KeyList | undefined = undefined;
	var base: AnimationValue | undefined = undefined;
	var frames: {t: number; v: AnimationValue; into: Spline | "jump"; out: Spline | "stay"}[] = [];
	// (a shift or a position whose timeline has along is a motion, whose values are fractions of its path: along sets
	// the configuration of the timeline, \tikz@anim@alongtrue, which its creation runs before it reads the attribute and
	// its values, 426, 535, 679-688, 875-876)
	const motion = out.along && tl.entries.some((e) => e.options.some((o) => o.kind === "along"));
	for (const entry of tl.entries) {
		var into: [number, number] | "jump" = [1, 1],
			outOf: [number, number] | "stay" = [0, 0];
		for (const o of entry.options) {
			switch (o.kind) {
				case "repeats":
					repeat = {count: o.count, dur: o.dur, accumulate: o.accumulate};
					break;
				case "contour":
					break;
				case "snapshot":
					start = o.start;
					break;
				case "freeze":
					freeze = true;
					break;
				case "restart":
					restart = o.mode;
					break;
				case "entry control":
					into = [o.t, o.v];
					break;
				case "exit control":
					outOf = [o.t, o.v];
					break;
				case "stay":
					outOf = "stay";
					break;
				case "jump":
					into = "jump";
					break;
				// (the name, the origin and the transformation are options of each entry that has them, \tikz@anim@add,
				// 476, 489, 568: the last one is the one of the animation; the name uses an id each time, \pgfuseid)
				case "name":
					id = context.ids.use(o.name);
					break;
				case "origin":
					origin = o.p;
					break;
				case "transform":
					transform = o.keys;
					break;
				default:
					if (done.has(o)) break;
					done.add(o);
					switch (o.kind) {
						case "begin":
						case "end":
							(o.kind === "begin" ? begin : end).push({
								object: undefined,
								event: undefined,
								repeat: undefined,
								offset: o.t
							});
							break;
						case "begin on":
						case "end on":
							(o.kind === "begin on" ? begin : end).push({
								object: o.id ?? objectId,
								event: o.event,
								repeat: o.repeat,
								offset: o.delay
							});
							break;
						case "along":
							along = {
								path: alongPath(context, o.path, out.position ? o.T : undefined),
								rotate: o.sloped
							};
							break;
					}
			}
		}
		if (entry.value === undefined || entry.time === undefined) continue;
		// (the values of a motion are fractions of its path: the parser simple, 681, 685)
		var v = entryValue(context, P, motion ? "fraction" : out.read, entry.value, tl);
		if (entry.time === "base") {
			base = v;
		} else {
			frames.push({
				t: entry.time,
				v,
				into: into === "jump" ? "jump" : [into[0], into[1], 0, 0],
				out: outOf === "stay" ? "stay" : [outOf[0], outOf[1], 0, 0]
			});
		}
	}
	// Snake lines have one segment per tooth. A missing tooth grows out of the endpoint.
	if (env.snaked && out.read === "path") {
		const size = Math.max(...frames.map(({v}) => (v.kind === "path" ? v.path.length : 0)));
		for (const f of frames) {
			if (f.v.kind !== "path") continue;
			const path = f.v.path.slice();
			const last = path.at(-1);
			if (last?.op !== "L") continue;
			while (path.length < size) path.push(last);
			f.v = {kind: "path", path};
		}
	}
	// (the key frames of the output: each with the spline into it, the first without one)
	var keyFrames = frames.flatMap(function (f, i): {t: number; v: AnimationValue; s?: Spline}[] {
		var prev = frames[i - 1];
		if (prev === undefined) return [{t: f.t, v: f.v}];
		if (prev.out === "stay" && f.into === "jump") {
			var mid = (f.t + prev.t) / 2;
			return [
				{t: mid, v: prev.v, s: linear},
				{t: mid, v: f.v, s: linear},
				{t: f.t, v: f.v, s: linear}
			];
		}
		if (prev.out === "stay") {
			return [
				{t: f.t, v: prev.v, s: linear},
				{t: f.t, v: f.v, s: linear}
			];
		}
		if (f.into === "jump") {
			return [
				{t: prev.t, v: f.v, s: linear},
				{t: f.t, v: f.v, s: linear}
			];
		}
		const [x, y] = prev.out,
			[u, v] = f.into;
		if (y < 0 || y > 1 || v < 0 || v > 1) {
			// SVG limits all four coordinates of keySplines to the unit interval.
			return splinePieces(x, y, u, v).map(({time, value, s}) => ({
				t: prev.t + (f.t - prev.t) * time,
				v: combineValues(prev.v, f.v, {kind: "interpolate", fraction: value}),
				s
			}));
		}
		return [{t: f.t, v: f.v, s: [x, y, u, v]}];
	});
	var times = keyFrames.map((k) => k.t);
	var values = keyFrames.map((k) => k.v);
	var splines = keyFrames.flatMap((k) => (k.s === undefined ? [] : [k.s]));
	// (the keys of transform run now on the transformation of the object, \let\tikz@transform\relax\tikzset, 489)
	const keys = transform;
	var T =
		keys === undefined
			? placement
			: context.group(() =>
					context.env.bind({transforms: undefined}, function () {
						Keys.keys(context, keys, "/tikz/");
						return context.env.T;
					})
				);
	var canvas: Transform | undefined;
	if (!out.transforms) {
		canvas = undefined;
	} else if (motion) {
		// (a motion turns about the origin of the object when it is sloped; else it has no transformation, 520-541)
		canvas = along?.rotate ? Geometry.shift(Geometry.apply(T, Geometry.origin)) : Geometry.identity;
	} else if (out.position) {
		// (the setup of a position resets the transformation of its canvas, \pgfsysanimkeycanvastransform{}{}, 701-711)
		canvas = Geometry.identity;
	} else {
		// (the transformations are in the coordinates of the object, about its origin or the point of origin)
		canvas = origin === undefined ? T : {...T, e: T.e + origin.x, f: T.f + origin.y};
	}
	// (one animation for each attribute of the output, the first with the name: the driver of SVG gives the id to the
	// first element that it writes, \pgfsys@invalidate@currentid, pgfsys-common-svg.def 870-874)
	// A discrete switch of path commands has no common coordinates to add across cycles.
	const first = values[0];
	if (
		repeat?.accumulate &&
		first?.kind === "path" &&
		values.some((v) => v.kind === "path" && !sameCommands(first.path, v.path))
	)
		repeat = {...repeat, accumulate: false};
	return out.attributes
		.map(
			(attribute, i): Animation => ({
				id: i === 0 ? id : undefined,
				attribute: motion ? "motion" : attribute,
				times,
				values: values.map((v) => project(attribute, v)),
				splines,
				base:
					tl.attribute === "stage"
						? {kind: "visibility", visible: false}
						: !motion && base
							? project(attribute, base)
							: undefined,
				begin,
				end,
				repeat,
				restart,
				freeze,
				canvas,
				along
			})
		)
		.map((a) => {
			if (start) starts.set(a, start);
			return a;
		});
}

/**
 * AnimationHook(specs, kind): the id hook of the animations (725-748): the timelines attached to the id name of the
 * object, and those of myself, which name the object @auto when it has no name, give its targets their animations.
 */
/** @spec AnimationHook */
function animationHook(context: DrawingContext, specs: TargetSpecs, kind: ObjectKind): (() => void) | undefined {
	/** @branch AnimationHook[run] */
	var env = context.env;
	var named = env.idName === "" ? undefined : context.timelines.get(env.idName);
	var mine = context.timelines.get("myself");
	if (named === undefined && mine === undefined) {
		/** @branch AnimationHook[if ts = []] */
		return undefined;
	}
	if (env.idName === "") {
		/** @branch AnimationHook[if Λ.idName = ""] */
		env.idName = "@auto";
	}
	var id = context.ids.refNext(env.idName);
	context.timelines.delete(env.idName);
	context.timelines.delete("myself");
	var boxes: Rect[] = [];
	const starts = new Map<Animation, number>();
	for (const tl of [...(named ?? []), ...(mine ?? [])]) {
		const out = ATTRIBUTE_TABLE.find(tl.attribute);
		var part = out === undefined ? undefined : kind === "node" ? out.node : out.scope;
		if (out === undefined || part === undefined) continue;
		// (the animations of a timeline in a group of their own, MakeAnimation: what its options set, such as the
		// transformation of the path of along, does not reach the object, which the hook runs before it is placed)
		const animations = context.group(function () {
			const settings = new Set(tl.entries.flatMap((e) => e.options).filter((o) => o.kind === "contour"));
			const result = makeAnimation(context, id, tl, out, starts);
			if (out.read === "path" && settings.size) {
				for (const o of settings) o.apply(context);
				const {tipsStart, tipsEnd, shortenStart, shortenEnd} = context.env;
				for (const a of result) specs.contours.set(a, {tips: {tipsStart, tipsEnd, shortenStart, shortenEnd}});
			}
			return result;
		});
		for (const a of animations) specs.animate(part, a);
	}
	const snap = env.snapshot;
	for (const [part, tracks] of specs.animations) {
		const output = snap
			? snapshotTracks(tracks, snap.time, snap.after, starts).flatMap(
					({source, start, begin, cycles, base}): Animation[] => {
						const still = {...source, base, times: [], values: [], splines: [], along: undefined};
						if (source.along && base?.kind === "number") {
							const {p: current, angle} = motionAt(source.along.path, base.x);
							const p = cycles
								? Geometry.add(current, Geometry.mul(cycles, motionAt(source.along.path, 1).p))
								: current;
							const position: Animation = {...still, attribute: "translate", base: {kind: "point", p}};
							return source.along.rotate
								? [position, {...still, id: undefined, attribute: "rotate", base: {kind: "number", x: angle}}]
								: [position];
						}
						if (!base) return [];
						if (base.kind === "path") {
							const frame = Number.isFinite(begin) ? {source, ...snap, start} : undefined;
							specs.contours.set(still, {...specs.contours.get(source), frame});
						}
						return [still];
					}
				)
			: tracks;
		specs.animations.set(part, output);
		for (const a of output) {
			var box = shiftBox(a);
			if (box !== undefined) boxes.push(box);
		}
	}
	// (the object counts its points moved by the shifts in the size of the picture: Λ.shiftBoxes)
	return boxes.length === 0 ? undefined : () => (context.env.shiftBoxes = [...context.env.shiftBoxes, ...boxes]);
}
addIdHook(animationHook);

/**
 * ShiftBox(a): the range of a shift or a motion in the coordinates of the picture (its values, or
 * the points of its path, in the linear part of the transformation of its canvas: \pgf@animation@check@translate,
 * pgfmoduleanimations.code.tex 1254-1291); undefined for the other attributes.
 */
/** @spec ShiftBox */
function shiftBox(a: Animation): Rect | undefined {
	var points =
		a.attribute === "motion"
			? (a.along?.path ?? []).flatMap((s) => Geometry.segmentPoints(s))
			: a.attribute === "translate"
				? [...a.values, a.base].flatMap((v) => (v?.kind === "point" ? [v.p] : []))
				: [];
	var L = Geometry.linear(a.canvas ?? Geometry.identity);
	return points.reduce<Rect | undefined>((r, p) => Geometry.extend(r, Geometry.apply(L, p)), undefined);
}
