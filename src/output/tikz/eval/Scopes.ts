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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarybackgrounds.code.tex
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Mark Wibrow
 *    (tikzlibrarydecorations.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the scopes of paths (and of foreach), the codes of a scope
 *    around its body (with the background layer of on background layer), the use of the options, the canvas
 *    transformation, the transformation code of the keys run later, the transparency group and the layers, written
 *    over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The scopes of the evaluation (Part II of docs/tikz_language_specification.html, section 21 and the scopes of
// sections 25 and 26): the groups of a path (its scopes and the iterations of foreach in it), the scope environment
// with the codes around its body, the use of the options, the canvas transformation, the transparency group and the
// layers.

import {error} from "../../../core/tikz/TikzError.js";
import type {AST} from "../../../input/tikz/TikzNodes.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Transform, PathData} from "../../../util/tikz/Geometry.js";
import {SoftMask, fieldOf} from "../Env.js";
import type {EnvField, Hook} from "../Env.js";
import type {DrawingContext, PathGroupOut} from "../DrawingContext.js";
import {Keys, runUserStatements} from "../Keys.js";
import type {KeyArg} from "../Keys.js";
import type {UserText} from "../../../util/tikz/TikzUtil.js";
import {withReadValue} from "../Read.js";
import {Shape} from "../Shapes.js";
import type {ObjectTarget, TargetPart} from "../Shapes.js";
import {optionsOf} from "./Values.js";
import {TargetSpecs} from "../Objects.js";
import type {ObjectKind} from "../Objects.js";

/**
 * An id hook (\tikz@id@hook, tikz.code.tex 1639): what a library does when an object starts, after its options and
 * before its id is used: it can name the object (Λ.idName) and give the targets of the object their animations and
 * attributes (specs); what it gives back runs inside the target of the object, first (as TikZ puts the statements of
 * the RDF engine in the object, \tikz@do@rdf@post@options).
 */
export type IdHook = (context: DrawingContext, specs: TargetSpecs, kind: ObjectKind) => (() => void) | undefined;

const preOptionHooks: IdHook[] = [];
const idHooks: IdHook[] = [];

/** Registers the id hook of a library (TikZ appends it to \tikz@id@hook when the library is loaded). */
export function addIdHook(h: IdHook): void {
	idHooks.push(h);
}

/**
 * Registers the pre options of a library, a hook that runs before the id hooks (as TikZ runs the pre options of the
 * RDF engine, \tikz@do@rdf@pre@options, before \tikz@call@id@hook: tikz.code.tex 1847-1850, 2288-2293, 3989-3991, 4110-4112).
 */
export function addPreOptionHook(h: IdHook): void {
	preOptionHooks.push(h);
}

/** A part of an object (OpenTarget): the id of the object, the part, and what the targets of the object get. */
export interface PartOf {
	readonly id: string | undefined;
	readonly part: TargetPart;
	readonly specs: TargetSpecs;
}

/**
 * The id that an object has claimed (ClaimId): what the targets of its parts get (specs), its id (⊥ without an id
 * name), the part of the object around that it draws when it has no id (the background path of a node), and what the
 * hooks run inside its target.
 */
export interface IdClaim {
	readonly specs: TargetSpecs;
	readonly id: string | undefined;
	readonly part: PartOf | undefined;
	readonly inside: readonly (() => void)[];
}

/**
 * ClaimId(kind, around): the first step of the id scope of an object (a scope or a picture, a path, a node), when its
 * options have been used (tikz.code.tex 1846-1850, 2288-2292, 3987-3991, 4108-4111), before what it holds (the body of
 * a scope, the cells of a matrix): the id hooks of the libraries run, and the object uses the id of its id name (none
 * for an empty name: \pgfuseid), which is then empty (an object after it is not the object). around is the part of the
 * object around that the object draws (the background path of a node: its frame gives it, DrawFrame). The claim does
 * not depend on when the object is drawn (IdScope).
 */
/** @spec ClaimId */
export function claimId(context: DrawingContext, kind: ObjectKind, around?: PartOf): IdClaim {
	/** @branch ClaimId[run] */
	const specs = new TargetSpecs();
	const inside = [...preOptionHooks, ...idHooks].flatMap((h) => {
		const post = h(context, specs, kind);
		return post === undefined ? [] : [post];
	});
	const name = context.env.idName;
	const id =
		name === ""
			? /** @branch ClaimId[if Λ.idName = ""] */ undefined
			: /** @branch ClaimId[else of if Λ.idName = ""] */ context.ids.use(name);
	context.env.idName = "";
	return {specs, id, part: around, inside};
}

/**
 * IdScope(claim, f): the second step of the id scope of an object, when it is drawn: f draws it in its target with the
 * id that it claimed (ClaimId), after what the hooks run inside it. f gets what the targets of the parts of the object
 * get (OpenTarget). A path that clips has no id scope (scoped false: its clip holds after it, tikz.code.tex
 * 2294-2298), and f draws in place. A path without a name that draws a part of the object around (claim.part: the
 * background path of a node) opens the target of that part (\pgfidscope with the id of the node and the type
 * .background: pgfmoduleshapes.code.tex 83-89).
 */
/** @spec IdScope */
export function idScope(
	context: DrawingContext,
	claim: IdClaim,
	f: (specs: TargetSpecs, id: string | undefined) => void,
	scoped: boolean = true
): void {
	/** @branch IdScope[run] */
	const {specs, id, part, inside} = claim;
	const draw = function () {
		for (const post of inside) post();
		f(specs, id);
	};
	if (!scoped) {
		/** @branch IdScope[if not scoped] */
		draw();
	} else if (id === undefined && part !== undefined) {
		/** @branch IdScope[if id = ⊥ and part ≠ ⊥] */
		// (a path without a name that draws a part of the object around opens that part: the background of a node)
		openTarget(context, part, draw);
	} else {
		/** @branch IdScope[else of if id = ⊥ and part ≠ ⊥] */
		openTarget(context, {id, part: "object", specs}, draw);
	}
}

/**
 * TargetOf(p): what the target of the part p of an object writes (ObjectTarget): the animations and the attributes
 * that the libraries gave the part; ⊥ when it writes nothing: a part, or an object without an id, without animations
 * and attributes. An object with an id has its target, which the events of the animations can name before or after it
 * (TikZ opens the scope of every fresh id: \pgfsys@begin@idscope, pgfsys-common-svg.def 240-250).
 */
/** @spec TargetOf */
export function targetOf(p: PartOf): ObjectTarget | undefined {
	/** @branch TargetOf[run] */
	const animations = p.specs.animations.get(p.part) ?? [];
	const attributes = p.specs.attributes.get(p.part) ?? [];
	if (animations.length === 0 && attributes.length === 0 && p.id === undefined) {
		/** @branch TargetOf[if a = [] and attributes = [] and id = ⊥] */
		return undefined;
	}
	return {id: p.id, part: p.part, attributes, animations};
}

/**
 * OpenTarget(p, f): the target of the part p of an object (\pgfidscope with the type of the part: object the object,
 * background the background of a node), in which f draws: a Target of what the part writes (TargetOf), with the
 * drawing state written in the box so far; the paintings in it have the part written since it opened (StartBox). A
 * part that writes nothing is not in the output (f draws in place). A text part of a node is written on the element
 * of its text instead (TextPart).
 */
/** @spec OpenTarget */
export function openTarget(context: DrawingContext, p: PartOf, f: () => void): void {
	/** @branch OpenTarget[run] */
	const t = targetOf(p);
	if (t === undefined) {
		/** @branch OpenTarget[if TargetOf(p) = ⊥] */
		f();
		return;
	}
	context.group(function () {
		const env = context.env;
		const state = env.outState;
		// CanvasScope consumes the transform when it encloses the target. A pending
		// canvas is inside the target and must also map its motion to the parent.
		const canvas = env.canvas;
		const {group} = context.childSequence(function () {
			env.startBox();
			f();
		});
		const animations = t.animations.map((a) => {
			if (a.attribute === "viewBox") return {...a, view: p.specs.view};
			return canvas && a.canvas ? {...a, canvas: Geometry.compose(canvas, a.canvas)} : a;
		});
		context.emit(
			new Shape.Target(t.id, t.part, new Shape.Group([group], Geometry.identity, state), t.attributes, animations)
		);
	});
}

/**
 * PathScope(f): a scope of a path, {…}, the body of decorate and the path of to (\tikz@beginscope and \tikz@@endscope,
 * tikz.code.tex 2523-2556; the body of decorate begins as \tikz@beginscope, tikzlibrarydecorations.code.tex 91-96).
 * The point of turn goes out (\tikz@tangent@temp, 2530, 2555); the saved position, the waiting move and the border of
 * the node go out unless the current point is local. With keepTimer, the timer of the scope goes out too (for to: the
 * nodes after a to are placed on its path; TikZ places them as if the to were not there).
 */
export function pathScope(context: DrawingContext, f: () => void, keepTimer: boolean = false): void {
	context.pathGroup(f, function (env) {
		var outs: PathGroupOut[] = env.cpLocal ? ["tangent"] : ["tangent", "S", "pending", "border"];
		return keepTimer ? outs.concat(["timer"]) : outs;
	});
}

/**
 * ForeachIteration(f): an iteration of foreach in a path (\tikz@foreach, tikz.code.tex 2584-2618): only the saved
 * position goes out (with the last position).
 */
export function foreachIteration(context: DrawingContext, f: () => void): void {
	context.pathGroup(f, function () {
		return ["S"];
	});
}

/**
 * UseOptions(data): the options of Λ that TikZ runs when it uses them (\tikz@options: the codes of \tikz@addoption)
 * are used now, for the path data: the drawing code that they have collected runs (the dash, the line width, the
 * colors, the patterns, transform canvas, …). A scope (ScopeEnv, a child) uses its options at
 * its start (\tikz@options, tikz.code.tex 1846, 4653), with the empty path; a pic uses those of the pic at the start of
 * each code box (4808, 4830, 4852); the objects on a path are boxes made as it is read (StartBox), put out after the
 * path uses its options (Step 13, PutOut). The drawing code that the options have collected (Λ.pending: P of
 * the three layers, TODO.md todo-state-layers) runs first, in its order, and is emptied: each object uses its options
 * once (TikZ runs those of a node again in its frame, tikz.code.tex 4109 and 2286, which applies a relative line width
 * and transform canvas twice: section 38, issue-node-options-twice).
 */
/** @spec UseOptions */
export function useOptions(context: DrawingContext, data: PathData): void {
	/** @branch UseOptions[run] */
	var env = context.env;
	var pending = env.pending;
	env.pending = [];
	pending.forEach(function (f) {
		f(data);
	});
}

/**
 * CanvasScope(f, reach): apply the canvas from the last use of the options (Λ.canvas) once. A scope canvas follows
 * drawing into other layers, and a path canvas belongs to its layer (section 38, issue-background-canvas).
 * The option already keeps what follows out of the picture size. The soft mask made before it stays
 * where it was made (it is in the graphics state before the canvas of the options: tikz.code.tex 2263-2286), so in the
 * group it is mapped back by K⁻¹: Λ.softMask, and the mask written in the box (Λ.outState), which the paintings in the
 * group hold in its coordinates; a mask of the place where the box is put out is mapped when the paintings are drawn.
 */
/** @spec CanvasScope */
export function canvasScope<T>(context: DrawingContext, f: () => T, reach: "scope" | "layer" = "scope"): T {
	/** @branch CanvasScope[run] */
	var env = context.env;
	if (env.canvas === undefined) {
		/** @branch CanvasScope[if Λ.canvas = ⊥] */
		return f();
	}
	var K = env.canvas;
	return context.group(function () {
		var env = context.env,
			mask = SoftMask.fadingOf(env.softMask);
		if (mask !== undefined) {
			/** @branch CanvasScope[if Λ.softMask ≠ ⊥] */
			env.softMask = SoftMask.of({picture: mask.picture, T: Geometry.compose(Geometry.inverse(K), mask.T)});
		}
		if (env.outState.mask !== undefined) {
			/** @branch CanvasScope[if Λ.outState.mask ≠ ⊥] */
			env.outState = {...env.outState, mask: SoftMask.fadingOf(env.softMask)};
		}
		env.canvas = undefined;
		return context.inCanvas(K, f, reach === "layer" ? context.layer : undefined);
	});
}

/** Open CanvasScope for drawing whose canvas belongs to its own layer. */
export function layerCanvasScope<T>(context: DrawingContext, draw: () => T): T {
	return canvasScope(context, draw, "layer");
}

/**
 * CanvasT(keys): the code of the keys of a transformation that TikZ runs at once (\let\tikz@transform=\relax): given
 * the transformation of that time, the keys change it, evaluated then (transform canvas from the identity,
 * tikz.code.tex 362-365; fading transform after the transformation that fits the fading, 588).
 */
/** @spec CanvasT */
export function canvasTransform(context: DrawingContext, keys: AST.KeyList): (T: Transform) => Transform {
	/** @branch CanvasT[run] */
	return (T) => transformGroup(context, T, undefined, () => transformKeys(context, keys)).T;
}

/**
 * TransformCode(keys): the transformation code of the keys, which TikZ collects in \tikz@transform and runs later on
 * the transformation of that time (the transform of a decoration: tikzlibrarydecorations.code.tex 36-45); the keys
 * are evaluated now, and their collected codes change the given transformation, in their order.
 */
/** @spec TransformCode */
export function transformCode(context: DrawingContext, keys: AST.KeyList): (T: Transform) => Transform {
	/** @branch TransformCode[run] */
	var codes = transformGroup(context, Geometry.identity, [], () => transformKeys(context, keys)).transforms ?? [];
	return (T) =>
		transformGroup(context, T, undefined, function () {
			codes.forEach((code) => code());
		}).T;
}

/** The keys of a transformation, used as options (OptionsOf). */
function transformKeys(context: DrawingContext, keys: AST.KeyList): void {
	optionsOf(context, undefined, function () {
		Keys.keys(context, keys);
	});
}

/**
 * TransformGroup(T, transforms, f): f run in a group from the transformation T, the transformation codes collected in
 * transforms (⊥: run at once); the transformation and the collected codes at the end of f.
 */
/** @spec TransformGroup */
function transformGroup(
	context: DrawingContext,
	T: Transform,
	transforms: (() => void)[] | undefined,
	f: () => void
): {T: Transform; transforms: (() => void)[] | undefined} {
	var result = {T: T, transforms: transforms};
	context.group(function () {
		var env = context.env;
		env.T = T;
		env.transforms = transforms;
		f();
		result = {T: env.T, transforms: env.transforms};
	});
	return result;
}

// (the code of the options that, when they are used, evaluates its keys from the identity and composes their
// transformation onto the canvas: \pgftransformreset, \tikzset{#1}, \pgflowlevelsynccm; and keeps what follows out of
// the size of the picture: \pgf@relevantforpicturesizefalse, tikz.code.tex 358-370)
Keys.define("/tikz/transform canvas", function (c, v) {
	c.env.addOption(function () {
		var K = withReadValue(c, v, (k) => canvasTransform(c, k)(Geometry.identity));
		c.env.canvas = c.env.canvas !== undefined ? Geometry.compose(c.env.canvas, K) : K;
		c.bbFrozen = true;
	});
});

/** OnLayer(name, f). */
/** @spec OnLayer */
export function onLayer(context: DrawingContext, name: string, f: () => void): void {
	/** @branch OnLayer[run] */
	context.layerTable().get(name);
	if (name === context.layer) {
		/** @branch OnLayer[if name = Γ.layer] */
		f();
		return;
	}
	// (only a layer of the order now: \pgfonlayer@assert@is@active, pgfcorelayers.code.tex 124-154)
	if (!context.env.layerList.includes(name)) {
		/** @branch OnLayer[if name ∉ Λ.layerList] */
		throw error("The layer '" + name + "' is not in the list of \\pgfsetlayers");
	}
	// (in a cell of a matrix, what is drawn on the layer is kept with the cell, which places it on the layer with the
	// cell: section 38, issue-matrix-cell-layers)
	// (the transform canvas of the scopes around applies to what is drawn on the layer too: section 38,
	// issue-background-canvas; in TikZ the box of the layer is out of it)
	context.intoLayer(name, function () {
		context.env.resetDrawAttrs();
		f();
	});
}

/**
 * ScopeEnv(keys, body): a scope environment, \scope[…] … \endscope — of the statement, the picture, the codes of a
 * pic, a day of a calendar and a graph: every scope and the keys outside of the paths, then the body between the codes
 * of the scope, which start empty (tikz.code.tex 1834-1835, 1855, 1860); every scope restores the list of the named
 * paths at its end (Γ.localPaths, tikzlibraryintersections.code.tex 73-76).
 */
/** @spec ScopeEnv */
export function scopeEnv(context: DrawingContext, keys: () => void, body: () => void): void {
	/** @branch ScopeEnv[run] */
	context.tikzScope(() =>
		context.env.withOptionList(function () {
			context.env.atBeginScope = [];
			context.env.atEndScope = [];
			context.env.transparencyGroup = undefined;
			// (a scope starts with no drawing code of options, no mode and no id name: \let\tikz@options=\pgfutil@empty,
			// \let\tikz@mode=\pgfutil@empty, \let\tikz@id@name=\pgfutil@empty, tikz.code.tex 1836-1839)
			context.env.startModes();
			context.env.idName = "";
			// (every scope is a list of its own: tikz.code.tex 1841)
			Keys.styledOptions(context, [Keys.styleTry("every scope")]);
			keys();
			useOptions(context, []);
			canvasScope(context, function () {
				transparencyGroup(context, function () {
					idScope(context, claimId(context, "scope"), function (specs) {
						context.env.bind({viewTracks: specs}, () =>
							withHooks(context, context.env.atBeginScope, body, function () {
								return context.env.atEndScope;
							})
						);
					});
				});
			});
		})
	);
}

/**
 * TransparencyGroup(f): f, in the transparency group that the options of the scope ask for (\pgftransparencygroup
 * after the options, tikz.code.tex 1848, 1863). The group is painted at once with the fill opacity, the blend mode and
 * the soft mask of the scope; inside it they start again (PDF resets them at the start of a group; the driver of SVG
 * puts the fill opacity on the group, pgfsys-common-svg.def 136-142), and the drawings of blend group blend by its mode.
 */
/** @spec TransparencyGroup */
function transparencyGroup(context: DrawingContext, f: () => void): void {
	/** @branch TransparencyGroup[run] */
	const env = context.env;
	const tg = env.transparencyGroup;
	if (tg === undefined) {
		/** @branch TransparencyGroup[if Λ.transparencyGroup = ⊥] */
		f();
		return;
	}
	const inner = tg.blend;
	const state = env.outState;
	const {group} = context.childSequence(function () {
		env.setGraphic({dop: 1, fop: 1, blend: inner, softMask: SoftMask.none});
		f();
	});
	const content = new Shape.Group([group], Geometry.identity, {dop: 1, fop: 1, blend: inner, mask: undefined});
	context.emit(new Shape.TransparencyGroup(tg.isolated, content, state));
}

/**
 * The key of a list of codes (execute at begin scope, execute at begin cell and the others): each adds its code after
 * those before (tikz.code.tex 1486-1491, 1496-1498).
 */
export function hookKey(
	name: EnvField<
		| "atBeginScope"
		| "atEndScope"
		| "atBeginPicture"
		| "atEndPicture"
		| "atBeginTo"
		| "atEndTo"
		| "beginCell"
		| "endCell"
		| "emptyCell"
	>
) {
	var field = fieldOf(name);
	return function (c: DrawingContext, v: KeyArg<AST.Text<UserText>>): void {
		c.env[field] = c.env[field].concat([codeHook(v)]);
	};
}

/**
 * CodeHook(v): the item of a list of codes that runs the code v of the user (a value of <stmts-text>, read where it
 * runs), each run a level of the evaluation (Nested).
 */
/** @spec CodeHook */
function codeHook(v: KeyArg<AST.Text<UserText>>): Hook {
	/** @branch CodeHook[run] */
	return {
		kind: "run",
		run: function (hc) {
			var context = hc as DrawingContext;
			context.evaluation.nested(() => withReadValue(context, v, (code) => runUserStatements(context, code.span)));
		}
	};
}

/**
 * AddScopeHooks(w): the start Enter⟨w⟩ added to the codes of the start of a scope and the end Leave⟨k⟩ to those of its
 * end, by the key in use (spy scope, on background layer, the layout keys, meet and slice: their codes of the start and
 * the end of the scope), k the name of the key as written, which the error of an end that did not begin names; at the
 * end of the scope the code of the key is over, so that its name is taken when it adds them (Keys.current).
 */
/** @spec AddScopeHooks */
export function addScopeHooks(
	context: DrawingContext,
	around: (context: DrawingContext, rest: () => void) => void
): void {
	/** @branch AddScopeHooks[run] */
	var env = context.env;
	env.atBeginScope = env.atBeginScope.concat([
		{
			kind: "enter",
			around: function (hc, rest) {
				around(hc as DrawingContext, rest);
			}
		}
	]);
	env.atEndScope = env.atEndScope.concat([{kind: "leave", key: Keys.current(context).written}]);
}

/**
 * The codes that RunHooks runs: the codes in order, and the place of the body, after which the codes of the end are
 * read (the body may add to them).
 */
type HookQueue = {items: (Hook | {kind: "body"})[]; body: () => void; end: () => Hook[]};

/**
 * WithHooks(begin, body, end): the codes begin, the body, then the codes end (read after the body, which may add to
 * them), in order (RunHooks).
 */
/** @spec WithHooks */
export function withHooks<T>(context: DrawingContext, begin: Hook[], body: () => T, end: () => Hook[]): T | undefined {
	/** @branch WithHooks[run] */
	var value: T | undefined;
	var q: HookQueue = {
		items: [...begin, {kind: "body"}],
		body: () => {
			value = body();
		},
		end
	};
	runHooks(context, q, false);
	return value;
}

/**
 * RunHooks(q, inside): the codes of q taken from its start and run (Stmts). A start (Enter, which a key adds with its
 * end) runs the codes after it, up to its end, inside the procedure of the key; an end that has no start is an error
 * (TikZ stops too, as the code of the end of the key ends what it did not begin).
 */
/** @spec RunHooks */
function runHooks(context: DrawingContext, q: HookQueue, inside: boolean): void {
	/** @branch RunHooks[run] */
	while (q.items.length > 0) {
		var h = q.items.shift() as Hook | {kind: "body"};
		switch (h.kind) {
			case "body":
				/** @branch RunHooks[case: 本体] */
				q.body();
				q.items = q.items.concat(q.end());
				break;
			case "run":
				/** @branch RunHooks[case: Run⟨f⟩] */
				h.run(context);
				break;
			case "enter":
				/** @branch RunHooks[case: Enter⟨w⟩] */
				h.around(context, function () {
					runHooks(context, q, true);
				});
				break;
			case "leave":
				/** @branch RunHooks[case: Leave⟨k⟩] */
				if (inside) {
					/** @branch RunHooks[if inside] */
					return;
				}
				throw error(h.key + " is written in the options of a scope (here it would end what it did not begin)");
		}
	}
}
