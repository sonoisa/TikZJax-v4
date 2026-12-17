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

import {illegalState} from "../../core/tikz/TikzError.js";
import type {ValueRead} from "../../core/tikz/TikzError.js";
import {NameTable} from "../../core/tikz/NameTable.js";
import type {Animation} from "./Graphics.js";
import {Shape} from "./Shapes.js";
import type {DrawingSequence, FadingPicture} from "./Shapes.js";
import type {FadingSource} from "./Fadings.js";
import {Code, PathEnv} from "./Env.js";
import {Parsers} from "../../fp/Parsers.js";
import type {Env, Meaning, MeaningLookup, Output, PgfValue, SizeBox} from "./Env.js";
import type {AsideBox, NodeRecord, NodeRef} from "./NodeShapes.js";
import type {List} from "../../fp/List.js";
import type {AST} from "../../input/tikz/TikzNodes.js";
import type {Typesetter} from "./Typeset.js";
import type {EvaluationState} from "./EvaluationState.js";
import {Geometry} from "../../util/tikz/Geometry.js";
import type {Point, Rect, PathData, Transform} from "../../util/tikz/Geometry.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import type {NameText} from "../../util/tikz/TikzUtil.js";
import {ObjectIds} from "./Objects.js";

/** A named path, with the number of its naming (Γ.namings when it was named). */
export interface NamedPath {
	readonly path: PathData;
	readonly n: number;
}

interface DrawingFrame {
	readonly kind: "frame";
	readonly transform: Transform;
	readonly layer?: string;
}

/** The clips valid until this graphics scope closes. */
class DrawingScope {
	readonly kind = "scope";
	readonly clips: Shape.Clip[] = [];
}

type DrawingStep = DrawingFrame | DrawingScope;

/** The insertion point in each open graphics scope of one output sequence. */
class DrawingOutput {
	readonly group = new Shape.Group();
	private readonly root = {group: this.group};
	private readonly open: {step: DrawingStep; group: Shape.Group}[] = [];

	place(active: readonly DrawingStep[], inherited?: ReadonlySet<DrawingStep>): {group: Shape.Group} {
		const steps = active.filter((step) => !inherited?.has(step));
		let depth = 0;
		while (depth < steps.length && this.open[depth]?.step === steps[depth]) {
			depth++;
		}
		this.open.length = depth;
		let place = this.open.at(-1) ?? this.root;
		for (const step of steps.slice(depth)) {
			const next = step.kind === "frame" ? new Shape.Group([], step.transform) : new Shape.Group(step.clips.slice());
			place.group.add(next);
			const entry = {step, group: next};
			this.open.push(entry);
			place = entry;
		}
		return place;
	}
}

interface DrawingDestination {
	readonly output: DrawingOutput;
	readonly inherited: ReadonlySet<DrawingStep>;
}

interface DrawingPosition {
	readonly layers: DrawingLayers;
	readonly children: ReadonlyMap<string, DrawingDestination>;
	readonly steps: readonly DrawingStep[];
	readonly frame: readonly DrawingFrame[];
	readonly layer: string;
}

/** The root output sequences of a picture. */
class DrawingLayers {
	private readonly layers = new Map<string, DrawingOutput>([["main", new DrawingOutput()]]);

	/** LayerGroup(name): the destination of the named layer in the current drawing. */
	/** @spec LayerGroup */
	layerGroup(name: string): DrawingOutput {
		/** @branch LayerGroup[run] */
		var layers = this.layers;
		var layer = layers.get(name);
		if (layer === undefined) {
			/** @branch LayerGroup[if name ∉ layers] */
			layer = new DrawingOutput();
			layers.set(name, layer);
		}
		return layer;
	}
}

function drawingPosition(layer = "main"): DrawingPosition {
	return {layers: new DrawingLayers(), children: new Map(), steps: [], frame: [], layer};
}

/** The range and nodes that share the origin of a measured box. */
class DrawingBox {
	readonly size: SizeBox = {rect: undefined};
	readonly nodes = new Set<NodeRecord>();

	own(node: NodeRecord): void {
		this.nodes.add(node);
	}
}

/**
 * The fields that the scope procedures of DrawingContext save and restore, each by its own procedure (DrawingContext.
 * scope): Λ (group), Ρ (newpath, ReadIntoHost), Γ.out and Γ.layer (into), Γ.lastMove (newpath), Γ.localPaths
 * (NamedPathScope). They are readonly in DrawingContext: the other procedures read them,
 * and change them only by the procedures of DrawingContext: moved (Γ.lastMove ← p of the specification: EmitCanvas
 * after a move-to, and PathStatement at the end of the path of a statement) and namePath (NamePath).
 */
type ScopedFields = {
	-readonly [K in
		| "env"
		| "pathEnv"
		| "drawing"
		| "target"
		| "lastMove"
		| "localPaths"
		| "lookup"
		| "graphNodes"
		| "returnTo"
		| "place"
		| "output"]: DrawingContext[K];
};

/**
 * Where the evaluation runs (section 19, Γ.place): in a picture, or in a text (a text of a node, whose outside is a
 * picture, or the page), where the commands of the pictures are not defined (InPicture).
 */
export type ExecutionPlace = {readonly kind: "picture"} | {readonly kind: "text"; readonly origin: "page" | "picture"};

/** The output of a picture, which reads no text of a print and draws nothing of it (Picture). */
export const discardText: Output = {kind: "discardText"};

/**
 * The place that a return of \tikzmath goes to (section 23, MathBody; escape k and k(v) of section 17): given the value
 * of the function that runs, it ends the function (it does not come back: it throws itself, which the call that made
 * it alone catches).
 */
export type ReturnTarget = (v: PgfValue | undefined) => void;

/** The parts of the state of a path that a group of a path may let go out (PathGroup). */
export type PathGroupOut = "S" | "pending" | "border" | "timer" | "tangent";

// (the context in which a meaning gives its text is the DrawingContext: Meaning.emit of Env.ts)
declare module "./Env.js" {
	interface MeaningContext extends DrawingContext {}
}

/**
 * The state of a picture Γ of the specification (the elements made so far, the nodes, the named paths, the
 * bounding box), with the current local state Λ (env) and path state Ρ (pathEnv).
 */
export class DrawingContext {
	// Γ.evaluation: the depth of the evaluation and the size of its expansions left (section 19): that of the outermost
	// command, which its nested pictures, the texts of its nodes and the uses of its declarations share
	readonly evaluation: EvaluationState;
	// Γ.place: where the evaluation runs, a picture or a text (whose outside is the page or a picture); a text is set where
	// the reading of a text starts (WithPlace) or for the page (pageContext), a picture where a picture starts (Picture)
	readonly place: ExecutionPlace;
	// Γ.output: what the text of a print and the picture of \tikz do here, the output of the command that runs
	// (CommandNode), the discard of the texts of a picture (Picture), or none (⊥), where a print is an error and \tikz is
	// not defined (MathStmt⟦AST.MathPrint(t)⟧, Stmt⟦AST.PictureStmt(p)⟧)
	readonly output: Output = undefined;
	// Λ: the local state
	readonly env: Env;
	// Γ.lookup: how the names of the place are looked up (section 20): ResolveMeaning in the picture and on the page
	// (given to the constructor: this module cannot name ResolveMeaning, Macros.ts imports it); TextMeaning in a text,
	// where PictureMacros runs a meaning (WithMeaning)
	readonly lookup: MeaningLookup;
	// Γ.meaning: the meaning of a name in the state Λ when it is asked and the picture, by Γ.lookup then: also when it is
	// taken out and called later. Every expansion and reading of a name asks it (ExpandTokens, ReadCall, ReadWholeMacro,
	// ReadRequired, Define, ExpandStatement)
	readonly meaning: (n: string) => Meaning | undefined;
	// Γ.graphNodes: the nodes that the operator of a graph whose code is running runs over, by a color class (⊥ out of
	// such a code): UserOperator of section 34 sets it, and \tikzgraphforeachcolorednode reads it
	readonly graphNodes: ((colorClass: string) => NameText[]) | undefined = undefined;
	// Γ.returnTo: where a return of \tikzmath goes, the function that runs (⊥ out of a function, and in a new \tikzmath
	// or evaluate: MathEntry, MathBody of section 23)
	readonly returnTo: ReturnTarget | undefined = undefined;
	// Ρ: the state of the current path
	readonly pathEnv: PathEnv;
	// Γ.out and Γ.layer: the current output (the open group), and the current layer
	readonly drawing: DrawingPosition;
	// Γ.lastMove: the point of the last move-to (canvas), as \pgfsyssoftpath@lastmoveto (current subpath start)
	readonly lastMove: Point;
	// Γ.localPaths: the named paths of name path, to the end of the scope (namedPathScope)
	readonly localPaths: ReadonlyMap<string, NamedPath>;
	nodes: Map<string, NodeRecord>;
	// Γ.sets: the sets of nodes (new set) by their names, each the names of its nodes in the order in which they were put
	// in it (set: AddAliases)
	sets: ReadonlyMap<string, readonly NameText[]>;
	readonly target = new DrawingBox();
	// Γ.localBoxes: the rectangles of local bounding box by their names (undefined: nothing drawn yet), extended with
	// the bounding box while the names are in Λ.localBoxes (\pgf@lbb@do of the size hook, pgfmoduleshapes.code.tex
	// 1147-1175); FindNode looks for them after the nodes
	localBoxes: Map<string, Rect | undefined>;
	// Γ.paths and Γ.localPaths: the named paths, of name path global and of name path (section 35), each with the
	// number of its naming (the later naming of a name is the one used)
	paths: ReadonlyMap<string, NamedPath>;
	namings: number;
	// Γ.saved: the paths of save path, by the names of their macros (in the canvas)
	saved: ReadonlyMap<string, PathData>;
	// Γ.fadings: the pictures of the fadings that the picture uses, made by its typesetter, by their declarations (the
	// sources that Π.fadings had when the paths were used)
	fadings: Map<FadingSource, FadingPicture>;
	// Γ.last: the last node made (the parent of children), resolved
	last: NodeRef | undefined;
	typesetter: Typesetter;
	// Γ.callRest: the text after an open call that its use left (ReadWholeMacro), which the level around it reads
	// (OpenRest), with the value that the call was read in, which an error of that text names (none in the picture)
	callRest: {span: AST.SourceSpan; value: ValueRead | undefined} | undefined = undefined;
	// Γ.inValue: whether the value of a whole macro is being used, whose open calls are read in it: an error of the text
	// after them names the reading where they stopped (ReadWholeMacro)
	inValue: boolean = false;
	// Γ.ids: the ids of the objects by their id names (section 21, the ids of the objects)
	readonly ids = new ObjectIds();

	/**
	 * The functions that give the first values to the fields of Γ that the libraries add to DrawingContext (declare
	 * module, as Env.initializers for Λ); the constructor calls them.
	 */
	static initializers: ((context: DrawingContext) => void)[] = [];

	constructor(
		env: Env,
		typesetter: Typesetter,
		lookup: MeaningLookup,
		evaluation: EvaluationState,
		place: ExecutionPlace = {kind: "picture"}
	) {
		this.evaluation = evaluation;
		this.place = place;
		this.env = env;
		this.lookup = lookup;
		this.meaning = (n) => this.lookup(this.env, n, this);
		this.pathEnv = new PathEnv();
		this.drawing = drawingPosition();
		this.lastMove = {x: 0, y: 0};
		this.localPaths = new Map();
		this.nodes = new Map();
		this.sets = new Map();
		this.localBoxes = new Map();
		this.paths = new Map();
		this.namings = 0;
		this.saved = new Map();
		this.fadings = new Map();
		this.last = undefined;
		this.typesetter = typesetter;
		for (const init of DrawingContext.initializers) init(this);
	}

	/**
	 * f, with the scoped fields given, which are restored at its end, also when f stops with an error: the save and
	 * restore of the scope procedures below.
	 */
	private scope<T>(fields: Partial<ScopedFields>, f: () => T): T {
		var self = this;
		return TikzUtil.withFields<ScopedFields, T>(
			this,
			function (c) {
				Object.assign(self, c);
			},
			fields,
			f
		);
	}

	/** read, with the names of the place looked up by lookup (Γ.lookup): those of a text, TextMeaning. */
	/** @spec WithMeaning */
	withMeaning<T>(lookup: MeaningLookup, read: () => T): T {
		/** @branch WithMeaning[run] */
		return this.scope({lookup}, read);
	}

	/** f, with the nodes of the operator of a graph whose code f runs (Γ.graphNodes), restored at its end. */
	withGraphNodes(graphNodes: (colorClass: string) => NameText[], f: () => void): void {
		this.scope({graphNodes}, f);
	}

	/** f, with the place that a return goes to (Γ.returnTo ← k of MathBody and MathEntry), restored at its end. */
	withReturn<T>(returnTo: ReturnTarget | undefined, f: () => T): T {
		return this.scope({returnTo}, f);
	}

	/**
	 * Γ.page: whether the evaluation runs in a text of the page, outside of the pictures (the definitions and the
	 * transformations of the page: Define, AddTransform, InsertPath).
	 */
	get page(): boolean {
		return this.place.kind === "text" && this.place.origin === "page";
	}

	/**
	 * f, with the place of the evaluation (Γ.place), restored at its end: the reading of a text of a node, and the style
	 * and the options of a part of it (PartState), which are used in the picture.
	 */
	/** @spec WithPlace */
	withPlace<T>(place: ExecutionPlace, f: () => T): T {
		return this.scope({place}, f);
	}

	/**
	 * f, with the output of the statements that run in it (Γ.output: Output of Env.ts), restored at its end, also when
	 * f stops with an error.
	 */
	/** @spec WithOutput */
	withOutput<T>(output: Output, f: () => T): T {
		return this.scope({output}, f);
	}

	/** A text part interrupts the drawing on every layer, within the same picture for names and saved paths. */
	/** @spec WithTextState */
	withTextState<T>(env: Env, read: () => T): T {
		/** @branch WithTextState[run] */
		return this.scope(
			{
				env,
				pathEnv: new PathEnv(),
				lastMove: Geometry.origin,
				localPaths: this.localPaths,
				drawing: drawingPosition(this.layer)
			},
			() => env.bind({layout: undefined}, () => this.aside().run(read))
		);
	}

	/** Γ.lastMove ← p of the specification (a move-to: EmitCanvas, and the end of the path of a statement: PathStatement). */
	moved(p: Point): void {
		Object.assign(this, {lastMove: p});
	}

	/**
	 * group … end: a TeX group. Λ and the local part of the current Ρ (PathEnv.local: the update flags, the timer,
	 * the ways to use the path, the actions, where the next edge starts) are restored at its end, as TeX restores
	 * what TikZ assigns locally (\iftikz@updatecurrent is an \if of TeX, tikz.code.tex 5171: the groups of a node,
	 * an edge, a child and the options of a coordinate give it back, 3790, 2973, 4648, 5212).
	 */
	group<T>(f: () => T): T {
		return this.inState(this.env, f);
	}

	/**
	 * InState(Λs, f): f in a TeX group whose Λ starts as a copy of the state Λs: the group of the state here (group), or
	 * of a state kept where something was written, to be done later as it would be there (a subgraph node, which a layout
	 * makes at its end: SubgraphNode of section 34).
	 */
	/** @spec InState */
	inState<T>(env: Env, f: () => T): T {
		/** @branch InState[run] */
		// (a save and restore of the state, no level of the evaluation: Nested counts the bodies run, section 17)
		var path = this.pathEnv;
		return this.scope({env: env.duplicate()}, function () {
			return path.local(f);
		});
	}

	/** A TeX group that starts its own list of drawing and placement options. */
	groupWithOptionList<T>(f: () => T): T {
		return this.group(() => this.env.withOptionList(f));
	}

	/**
	 * PathGroup(f, out): a TeX group in a path, whose end assigns again what TikZ lets go out of it. As every group, it
	 * restores Λ and the local part of Ρ (PathEnv.local), but for the parts that out (evaluated at the end of f, in the
	 * group) lets go out; the last position and the rest of Ρ (the segments, the nodes) go out. Each group of a path of
	 * TikZ that lets something out is an instance of it.
	 */
	/** @spec PathGroup */
	pathGroup(f: () => void, out: (env: Env) => PathGroupOut[]): void {
		var self = this,
			path = this.pathEnv;
		var outs: Partial<Pick<PathEnv, PathGroupOut>> = {};
		this.group(function () {
			f();
			out(self.env).forEach(function (k) {
				Object.assign(outs, {[k]: path[k]});
			});
		});
		Object.assign(path, outs);
	}

	/**
	 * Stmts(body): the statements, in their order, where they are. The statements that run while the options of an
	 * object are read (\pgfextra, the codes of a to, the TeX code of a key) are the same: the drawing state there is
	 * that outside the object, as TikZ uses the drawing code of the options (Λ.pending) at the end of the object, and
	 * \tikzset in them adds to it. A code kept as written is read where it runs by RunUserStatements first.
	 */
	/** @spec Stmts */
	statements(body: List<AST.StmtType>): void {
		/** @branch Stmts[run] */
		var self = this;
		this.level(function () {
			body.foreach(function (s) {
				s.evaluate(self);
			});
		});
	}

	/**
	 * Level(f): f reads the items of a level (statements, elements of a path), which read only what an open call of
	 * their own left (Γ.callRest): what an open call of the level around left, while its item still runs (the target
	 * of a to, before the path of the to runs), waits until f is done. The text of a value of a key has no level around
	 * the level that reads it: what an open call in it left ends there (EndReading, whose error names the key). When f
	 * stops, by an error or by a return of \tikzmath that leaves it, the text of the level around is back.
	 */
	/** @spec Level */
	level<T>(f: () => T): T {
		/** @branch Level[run] */
		const outer = this.takeCallRest();
		let y: T;
		try {
			y = f();
		} catch (e) {
			this.callRest = outer;
			throw e;
		}
		const left = this.takeCallRest();
		this.callRest = left;
		if (left?.value?.key !== undefined) {
			/** @branch Level[if Γ.callRest の値がキーの値] */
			this.endReading();
		}
		if (outer !== undefined) {
			/** @branch Level[if outer ≠ ⊥] */
			if (this.takeCallRest() !== undefined) {
				throw illegalState("a level in an item whose call left a text left a text of its own");
			}
			this.callRest = outer;
		}
		return y;
	}

	/**
	 * EndReading(): the end of a text read (a group of a path, the value of a macro): the text that an open call in it
	 * left is empty, or the error where it is not (SyntaxError, of the value that it is read in).
	 */
	/** @spec EndReading */
	endReading(): void {
		/** @branch EndReading[run] */
		const r = this.takeCallRest();
		if (r !== undefined && TikzUtil.trim(r.span.text) !== "") {
			/** @branch EndReading[if r ≠ ⊥ and Trim(r.r) ≠ ""] */
			// (the rule that reads nothing, ε: the text is read only for its error)
			Code.read(() => Parsers.success(undefined), r.span, r.value);
		}
	}

	/** The text that an open call left (Γ.callRest), taken: none where no reading stopped. */
	takeCallRest(): DrawingContext["callRest"] {
		const r = this.callRest;
		this.callRest = undefined;
		return r;
	}

	/**
	 * InPath(): whether the elements of a path are being read (Ρ, or the path that the node of Ρ is on, is that of a
	 * path statement: SubPath); not in the picture, the code of a pic, a cell of a matrix or a path picture, which run
	 * statements outside of the paths.
	 */
	/** @spec InPath */
	inPath(): boolean {
		/** @branch InPath[run] */
		return (this.pathEnv.host ?? this.pathEnv).read;
	}

	/**
	 * ReadIntoHost(f): f reads elements into the path whose elements are being read (Ρ.host, or Ρ), and the positions
	 * of TikZ (L and S) are those of that path after it, as newpath shares them. The ways of using the path that f
	 * sets are of Λ, that of the node: TikZ reads the elements in the group of the options of the node (\tikz@mode of
	 * the node).
	 */
	readIntoHost(f: () => void): void {
		var path = this.pathEnv,
			host = path.host ?? path;
		this.scope({pathEnv: host}, f);
		path.L = host.L;
		path.S = host.S;
	}

	/**
	 * newpath … end: a new path state, restored at its end. The options of the path
	 * (Λ.pathOptions) start empty, as \tikz@options at the start of a path: transform canvas of an outer scope or
	 * path is not used again by the new path (it applies where it is written); the ways of using the path (the modes,
	 * path fading among them, and the actions) start empty too (tikz.code.tex 2101-2107). Γ.lastMove is
	 * restored at its end, as \pgfinterruptpath restores \pgfsyssoftpath@lastmoveto (pgfcorescopes.code.tex); the
	 * path of a statement keeps the value of its end (Stmt). host is Ρ.host of the new path (the path of a node).
	 */
	newpath<T>(f: () => T, host?: PathEnv): T {
		var self = this,
			saved = this.pathEnv,
			path = new PathEnv();
		path.host = host;
		// (the positions of TikZ stay: \pgfinterruptpath does not change \tikz@lastx and \tikz@lastxsaved, so the
		// options of a node read their points from the path the node is on; a \path starts them at the origin, SubPath)
		path.L = saved.L;
		path.S = saved.S;
		// (a path starts with no drawing code of options: \let\tikz@options=\pgfutil@empty, tikz.code.tex 2099)
		return this.scope({pathEnv: path, lastMove: this.lastMove}, function () {
			var env = self.env;
			return env.bind({pathOptions: false, canvas: undefined, ...env.uses()}, function () {
				env.startUses();
				return env.withOptionList(f);
			});
		});
	}

	/**
	 * NamePath(n, path, global): names the path at the end of the path, as \tikz@intersect@finish
	 * (tikzlibraryintersections.code.tex 34-66): the list of the named paths of TikZ is global, so the name is known
	 * after the path, out of the groups ({…}, foreach), to the end of the scope (scope environment, pic: every scope
	 * restores the list, 73-76); a name of name path global stays after the scope too (\gdef).
	 */
	namePath(name: string, path: PathData, global: boolean): void {
		var entry = {path: path, n: ++this.namings};
		if (global) {
			this.paths = new Map(this.paths).set(name, entry);
		} else {
			Object.assign(this, {localPaths: new Map(this.localPaths).set(name, entry)});
		}
	}

	/** SavePath(name, path): Γ.saved[name] ← path (save path, \global\let: tikz.code.tex 536). */
	savePath(name: string, path: PathData): void {
		this.saved = new Map(this.saved).set(name, path);
	}

	/** The named paths (the later naming of name path and name path global of a name), as a table of names. */
	namedPaths(): NameTable<PathData> {
		var local = this.localPaths,
			global = this.paths;
		return new NameTable("named path", {
			get: function (name: string) {
				var l = local.get(name),
					g = global.get(name);
				return (l !== undefined && (g === undefined || l.n > g.n) ? l : g)?.path;
			}
		});
	}

	/** Γ.saved, the paths of save path, as a table of names. */
	savedPaths(): NameTable<PathData> {
		var saved = this.saved;
		return new NameTable("saved path", {
			get: function (name: string) {
				return saved.get(name);
			}
		});
	}

	/** The layers declared, main and those of \pgfdeclarelayer (Π.layers), as a table of names (the kind layer). */
	layerTable(): NameTable<string> {
		var declared = this.typesetter.page.layers;
		return new NameTable("layer", {
			get: function (name: string) {
				return name === "main" || declared.has(name) ? name : undefined;
			}
		});
	}

	/** Select the destination and open the canvas frames that apply to it in their original order. */
	/** @spec IntoLayer */
	intoLayer<T>(name: string | undefined, draw: () => T, frames: readonly DrawingFrame[] = []): T {
		/** @branch IntoLayer[run] */
		const current = this.drawing;
		const layer = name ?? current.layer;
		const frame = current.frame.concat(frames);
		const active =
			name === undefined ? frames : frame.filter((item) => item.layer === undefined || item.layer === layer);
		const steps = (name === undefined ? current.steps : []).concat(active);
		return this.into({...current, steps, frame, layer}, () => {
			if (active.length === 0) {
				/** @branch IntoLayer[if active = []] */
				return draw();
			}
			return this.drawingScope(draw);
		});
	}

	/** Open a canvas in the recorded coordinate system. A box origin retains its transform by reference. */
	inCanvas<T>(transform: Transform, draw: () => T, layer?: string): T {
		return this.intoLayer(undefined, draw, [{kind: "frame", transform, layer}]);
	}

	/** Evaluate deferred code in its declared coordinate system, within the graphics scopes open at execution. */
	/** @spec AtFrame */
	atFrame<A extends unknown[], T>(draw: (...args: A) => T): (...args: A) => T {
		/** @branch AtFrame[run] */
		const {layer, frame} = this.drawing;
		return (...args: A) => {
			const current = this.drawing;
			const active = frame.filter((step) => step.layer === undefined || step.layer === layer);
			const steps =
				current.layer === layer ? current.steps.filter((step) => step.kind === "scope" || active.includes(step)) : [];
			const extra = active.filter((step) => !steps.includes(step));
			return this.into({...current, layer, frame, steps: steps.concat(extra)}, () => draw(...args));
		};
	}

	get layer(): string {
		return this.drawing.layer;
	}

	/** Draw in a local graphics scope, retaining its clipping paths when it resumes. */
	drawingScope<T>(draw: () => T): T {
		const drawing = this.drawing;
		const steps = drawing.steps.concat(new DrawingScope());
		return this.into({...drawing, steps}, draw);
	}

	/** Open a child output on its starting layer. Other layers retain their open destinations. */
	/** @spec OutputSequence */
	outputSequence(): DrawingSequence {
		const {layer, frame} = this.drawing;
		const output = new DrawingOutput();
		return {
			group: output.group,
			run: <T>(draw: () => T): T => {
				const current = this.drawing;
				// The parent will supply the clipping in effect when this child is placed.
				const inherited = new Set<DrawingStep>([...frame, ...current.steps.filter((step) => step.kind === "scope")]);
				const children = new Map(current.children).set(layer, {output, inherited});
				return this.into({...current, children}, () => this.drawingScope(draw));
			}
		};
	}

	/** @spec ChildSequence */
	childSequence<T>(draw: () => T): {group: Shape.Group; value: T} {
		/** @branch ChildSequence[run] */
		const sequence = this.outputSequence();
		return {group: sequence.group, value: sequence.run(draw)};
	}

	/** Measure a drawing around an origin shared by every layer it draws on. */
	/** @spec Aside */
	aside(): AsideBox {
		/** @branch Aside[run] */
		const target = new DrawingBox();
		const origin = {...Geometry.identity};
		return {
			nodes: target.nodes,
			get box() {
				return target.size.rect ?? {x0: 0, y0: 0, x1: 0, y1: 0};
			},
			resolve: (K) => Object.assign(origin, K),
			run: <T>(draw: () => T): T =>
				this.scope({target}, () => this.env.bind({localBoxes: []}, () => this.inCanvas(origin, draw)))
		};
	}

	/**
	 * Measured(draw): the range of what draw draws around the origin, which is not kept: its output, its part of the size
	 * of the picture and the names of the nodes that it makes, also in the sets of nodes, are dropped (a node positioned
	 * later and then not placed, \pgfpositionnodelater: pgfmoduleshapes.code.tex 119-149, which renames the node; the range
	 * is empty when nothing is drawn).
	 */
	/** @spec Measured */
	measured(draw: () => void): Rect {
		/** @branch Measured[run] */
		const box = this.aside();
		const {nodes, sets} = this;
		this.nodes = new Map(nodes);
		try {
			// (the group of the output is not kept)
			this.childSequence(() => box.run(draw));
		} finally {
			this.nodes = nodes;
			this.sets = sets;
		}
		return box.box;
	}

	/** @spec DefineNode */
	defineNode(name: string, node: NodeRecord): void {
		this.nodes.set(name, node);
		this.target.own(node);
	}

	/** A TikZ scope opens a graphics scope in a TeX group and restores its local named paths. */
	tikzScope<T>(f: () => T): T {
		return this.namedPathScope(() => this.group(() => this.drawingScope(f)));
	}

	/** The paths named locally inside f are forgotten at its end. */
	namedPathScope<T>(f: () => T): T {
		return this.scope({localPaths: this.localPaths}, f);
	}

	/** Run with a drawing position and restore the enclosing position on exit. */
	private into<T>(drawing: DrawingPosition, f: () => T): T {
		return this.scope({drawing}, f);
	}

	private get drawingGroup(): {group: Shape.Group} {
		const {layers, layer, children, steps} = this.drawing;
		const destination = children.get(layer);
		const output = destination?.output ?? layers.layerGroup(layer);
		return output.place(steps, destination?.inherited);
	}

	/** emit(e): append to the current graphics scope on this layer. */
	emit(shape: Shape): void {
		this.drawingGroup.group.add(shape);
	}

	/** ClipTarget(id): events of the clip belong to the paintings up to the end of this scope. */
	/** @spec ClipTarget */
	clipTarget(id: string): void {
		const place = this.drawingGroup;
		const target = new Shape.Target(id, "object", new Shape.Group(), [], []);
		place.group.add(target);
		place.group = target.content;
	}

	clip(path: PathData, rule: string, geometry?: readonly Animation[]): void {
		const clip = new Shape.Clip(path, rule, geometry);
		this.emit(clip);
		this.drawing.steps
			.filter((step) => step.kind === "scope")
			.at(-1)
			?.clips.push(clip);
	}

	/**
	 * addbb(p): extends the bounding box (or the range of the current cell of a matrix) to the point, and, as the size
	 * hook, to the point moved by the shifts of the animations around (Λ.shiftBoxes) and the rectangles of the local
	 * bounding boxes of Λ (\pgf@protocolsizes, pgfcorepathconstruct.code.tex
	 * 127-140). PGF adds the half line width of a stroke (\pgfusepath, pgfcorepathusage.code.tex 109-131) and the hull
	 * of a tip (\pgf@arrow@update@bb, pgfcorearrows.code.tex 981-997) to the size of the picture alone: addbbOnly.
	 */
	addbb(p: Point): void {
		var env = this.env;
		if (this.bbFrozen) {
			return;
		}
		this.addbbOnly(p);
		// (the point moved by the shifts of the animations around: Λ.shiftBoxes)
		for (const b of env.shiftBoxes) {
			this.addbbOnly({x: p.x + b.x0, y: p.y + b.y0});
			this.addbbOnly({x: p.x + b.x1, y: p.y + b.y1});
		}
		for (var i = 0; i < env.localBoxes.length; i++) {
			var name = env.localBoxes[i];
			this.localBoxes.set(name, Geometry.extend(this.localBoxes.get(name), p));
		}
	}

	/** Whether the graphic state pauses measurement of this particular box. */
	get bbFrozen(): boolean {
		return this.env.frozenRange === this.target.size;
	}
	set bbFrozen(value: boolean) {
		this.env.frozenRange = value ? this.target.size : undefined;
	}

	/** addbbOnly(p): extends the current box (CurrentBox) alone, without the hook. */
	addbbOnly(p: Point): void {
		if (this.bbFrozen) {
			return;
		}
		var box = this.currentBox();
		box.rect = Geometry.extend(box.rect, p);
	}

	/**
	 * CurrentBox(): the range that the size of the picture counts in now: that of a matrix cell or a layout vertex
	 * being measured (Aside), or that of the picture. Every use of the size
	 * of the picture (addbbOnly, current bounding box, \pgfresetboundingbox, the half line width of a stroke) takes it.
	 */
	currentBox(): SizeBox {
		return this.target.size;
	}
}
