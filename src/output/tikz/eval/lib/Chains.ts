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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarychains.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the chains of the library chains (their keys, the begin hook
 *    of a node on a chain, the join of a chain and the branches), written over the AST of TikzParser, with the
 *    chains of a picture held by the picture.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library chains of the evaluation (Part II of docs/tikz_language_specification.html, section 31, chains): the
// chains of a picture, the keys that start, continue and use them, the begin hook of a node on a chain (ChainHook), the
// join of a chain (JoinEdge) and the branches. A library of eval/lib/, the last layer of the evaluation. The state of
// the chains is declared here (its fields of Λ and of Γ), and so are the built-in meanings of the macros of a chain.

import {nameTaken, unknownKind} from "../../../../core/tikz/TikzError.js";
import {NameTable} from "../../../../core/tikz/NameTable.js";
import {List} from "../../../../fp/List.js";
import {AST, isMissing} from "../../../../input/tikz/TikzNodes.js";
import type {NoValue} from "../../../../input/tikz/TikzNodes.js";
import {NameText} from "../../../../util/tikz/TikzUtil.js";
import {Code, Env, nameAST, nodeCoordAST} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Made, defineBuiltinMeanings, pictureNameRow, pictureTextRow, valueText} from "../../Macros.js";
import {Read, withReadValue} from "../../Read.js";
import {addNodeBeginHook, afterNative, alias, edgeBetween, lateOptions} from "../Nodes.js";

// ---- the state of the chains (section 19)

/** A value of a key of the chains as it was given (<chain-spec>). */
type ChainValue = KeyArg<AST.ChainSpec>;

/** The value of a key of the chains whose value may be left out (start chain, continue chain, on chain). */
type ChainArg = KeyArg<AST.ChainSpec | NoValue> | NoValue;

/**
 * The direction of a chain (<chain-direction>), or none for a value without one, which places nothing; its parts with
 * macros are written values, read where the node is placed.
 */
type Direction = AST.ChainDirection | undefined;

/**
 * A chain of the picture (Γ.chains): the number of its nodes so far and its direction (tikz@lib@chain@count@… and
 * tikz@lib@chain@dir@…, tikzlibrarychains.code.tex 27-28, 50, 146).
 */
interface Chain {
	count: number;
	direction: Direction;
}

/** What the begin hook of a node on a chain does (Λ.chainHook): the chain, and the direction that on chain gave. */
interface ChainHookCall {
	chain: NameText;
	direction: Direction;
}

/** The fields of Λ of the chains. */
interface ChainEnvFields {
	// Λ.chain: the current chain (\tikz@lib@current@chain, 29, 44, 108)
	chain: NameText;
	// Λ.chainsActive: the chains started or continued in this group (tikz@lib@chain@active@…, 24, 45); each picture
	// starts with none (Env.pictureStarts), as its table of chains starts empty
	chainsActive: ReadonlySet<string>;
	// Λ.chainDefault: the direction of a chain started without one (\tikz@lib@chain@default@direction, 100-106)
	chainDefault: Direction;
	// Λ.chainHook: what the begin hook of the node does, which on chain sets; each object starts with none
	// (Env.optionListStarts: the node reset hook, 110; tikz.code.tex 3816, 4447)
	chainHook: ChainHookCall | undefined;
}

/** The fields of Γ of the chains. */
interface ChainPictureFields {
	// Γ.chains: the chains of the picture by their names
	readonly chains: Map<string, Chain>;
	// Γ.chainCount, Γ.chainPrevious, Γ.chainCurrent: the values of \tikzchaincount, \tikzchainprevious and
	// \tikzchaincurrent (\xdef, 127-132, 145), none before the first node on a chain
	chainCount: number | undefined;
	chainPrevious: NameText | undefined;
	chainCurrent: NameText | undefined;
}

declare module "../../Env.js" {
	interface Env extends ChainEnvFields {}
}

declare module "../../DrawingContext.js" {
	interface DrawingContext extends ChainPictureFields {}
}

/** The name of a chain that has none written (\tikz@lib@current@chain at the start, 108, and start chain, 18). */
const DEFAULT_CHAIN = NameText.constant("chain");

/** The direction of a chain that the library gives first (chain default direction=going right, 106). */
const GOING_RIGHT = new AST.ChainDirection("going", new AST.ChainKey(AST.Text.constant("right")));

Env.initializers.push(function (env) {
	var chains: ChainEnvFields = {
		chain: DEFAULT_CHAIN,
		chainsActive: new Set(),
		chainDefault: GOING_RIGHT,
		chainHook: undefined
	};
	Object.assign(env, chains);
});
Env.optionListStarts.push({chainHook: undefined});
// (the chains active are chains of the picture, whose table Γ.chains each picture starts empty: section 38,
// issue-chains-picture)
Env.pictureStarts.push({chainsActive: new Set()});
DrawingContext.initializers.push(function (context) {
	var chains: ChainPictureFields = {
		chains: new Map(),
		chainCount: undefined,
		chainPrevious: undefined,
		chainCurrent: undefined
	};
	Object.assign(context, chains);
});

defineBuiltinMeanings({
	"\\tikzchaincount": pictureTextRow((picture) =>
		picture.chainCount === undefined ? undefined : {kind: "value", text: valueText(picture.chainCount, "number")}
	),
	"\\tikzchainprevious": pictureNameRow((picture) => picture.chainPrevious),
	"\\tikzchaincurrent": pictureNameRow((picture) => picture.chainCurrent)
});

// ---- the values of the keys (58-96)

/** A value of <chain-spec> read: the name of its chain ("" for none written), and its direction. */
interface ChainSpecRead {
	name: NameText;
	direction: Direction;
}

/**
 * ChainSpecOf(v): the name and the direction of the value v of a key of the chains (Missing: no name, no direction).
 */
/** @spec ChainSpecOf */
function chainSpecOf(context: DrawingContext, v: ChainArg): ChainSpecRead {
	/** @branch ChainSpecOf[run] */
	return withReadValue(context, v, function (s): ChainSpecRead {
		if (isMissing(s)) {
			/** @branch ChainSpecOf[if v = Missing] */
			return {name: NameText.constant(""), direction: undefined};
		}
		return {name: Read.name(context, s.name), direction: s.direction.isSome() ? s.direction.get : undefined};
	});
}

/** The name of the node of the chain at the place: its number, begin or end (<chain>-<place>, 129, 145-151). */
function chainNodeName(chain: NameText, place: NameText): NameText {
	return NameText.join(chain, NameText.constant("-"), place);
}

/** The name of the branch n of the chain (<chain>/<n>, 205-212). */
function branchName(chain: NameText, n: NameText): NameText {
	return NameText.join(chain, NameText.constant("/"), n);
}

/** The chains of the picture as a table of names (Lookup: a name that it does not have is Unknown chain). */
function chainTable(context: DrawingContext): NameTable<Chain> {
	return new NameTable("chain", context.chains);
}

// ---- the keys (14-55, 100-106, 113-140, 200-212)

/**
 * StartChain(s): the chain of the name of s (chain without one) starts, with the direction of s (the default direction
 * without one), as the current chain of the group; a chain active in the group cannot start (14-34).
 */
/** @spec StartChain */
function startChain(context: DrawingContext, s: ChainSpecRead): void {
	/** @branch StartChain[run] */
	var env = context.env;
	var name = s.name === "" ? /** @branch StartChain[if s.name = ""] */ DEFAULT_CHAIN : s.name;
	if (env.chainsActive.has(name)) {
		/** @branch StartChain[if name ∈ Λ.chainsActive] */
		throw nameTaken("chain", name);
	}
	env.chainsActive = new Set([...env.chainsActive, name]);
	var direction = s.direction ?? env.chainDefault;
	context.chains.set(name, {count: 0, direction: direction});
	env.chain = name;
	chainHookDirection(context, direction);
}

/**
 * ChainHookDirection(d): the direction that the begin hook of the node does becomes d, if the node is on a chain: the
 * direction of the last value of the chains read in the options of the node (\tikz@lib@chain@direction, which the
 * hook does, 152, as start chain, continue chain and chain default direction set it, 16-21, 37, 102).
 */
/** @spec ChainHookDirection */
function chainHookDirection(context: DrawingContext, d: Direction): void {
	var h = context.env.chainHook;
	if (h !== undefined) {
		context.env.chainHook = {chain: h.chain, direction: d};
	}
}

/**
 * ContinueChain(s): the chain of the name of s (the current chain without one) becomes the current chain of the group
 * again, with the direction of s if it has one (35-53).
 */
/** @spec ContinueChain */
function continueChain(context: DrawingContext, s: ChainSpecRead): void {
	/** @branch ContinueChain[run] */
	var env = context.env;
	var name = s.name === "" ? /** @branch ContinueChain[if s.name = ""] */ env.chain : s.name;
	var chain = chainTable(context).get(name);
	env.chain = name;
	env.chainsActive = new Set([...env.chainsActive, name]);
	if (s.direction !== undefined) {
		/** @branch ContinueChain[if s.direction ≠ ⊥] */
		chain.direction = s.direction;
	}
	chainHookDirection(context, s.direction);
}

/**
 * OnChain(v): the node goes on the chain of the name of v (the current chain without one): the macros of the node
 * before and of the count, the direction of the chain now, or that of v when the node begins (113-140).
 */
/** @spec OnChain */
function onChain(context: DrawingContext, v: ChainArg): void {
	/** @branch OnChain[run] */
	var env = context.env;
	var s = chainSpecOf(context, v);
	var name = s.name === "" ? /** @branch OnChain[if s.name = ""] */ env.chain : s.name;
	var chain = chainTable(context).get(name);
	context.chainPrevious =
		chain.count === 0
			? /** @branch OnChain[if chain.count = 0] */ NameText.constant("")
			: /** @branch OnChain[else of if chain.count = 0] */ chainNodeName(name, NameText.number(chain.count));
	context.chainCount = chain.count + 1;
	if (s.direction === undefined) {
		/** @branch OnChain[if s.direction = ⊥] */
		chainPlace(context, chain.direction);
	}
	env.chainHook = {chain: name, direction: s.direction};
}

/**
 * ChainHook(): the begin hook of a node on a chain (\tikz@lib@chain@last@found, 141-154): the node is the next of its
 * chain, named by the aliases of its number, of the end of the chain and, the first, of its beginning; the direction
 * that on chain gave places it, once, and every on chain is used.
 */
/** @spec ChainHook */
function chainHook(context: DrawingContext): void {
	/** @branch ChainHook[run] */
	var env = context.env;
	var h = env.chainHook;
	if (h === undefined) {
		/** @branch ChainHook[if Λ.chainHook = ⊥] */
		return;
	}
	var chain = chainTable(context).get(h.chain);
	chain.count = chain.count + 1;
	context.chainCurrent = chainNodeName(h.chain, NameText.number(chain.count));
	if (chain.count === 1) {
		/** @branch ChainHook[if chain.count = 1] */
		alias(context, chainNodeName(h.chain, NameText.constant("begin")));
	}
	alias(context, chainNodeName(h.chain, NameText.constant("end")));
	alias(context, context.chainCurrent);
	if (h.direction !== undefined) {
		/** @branch ChainHook[if h.direction ≠ ⊥] */
		chainPlace(context, h.direction);
	}
	Keys.styledOptions(context, [Keys.styleTry("every on chain")]);
}
addNodeBeginHook(chainHook);

/**
 * ChainPlace(d): the node placed by the direction d (\tikz@lib@chain@place, 157-164, in the direction of 73-96): a
 * direction going places it after the node before only; the keys of an assignment are used, and a key alone is used
 * with the value of <the node before>.
 */
/** @spec ChainPlace */
function chainPlace(context: DrawingContext, d: Direction): void {
	/** @branch ChainPlace[run] */
	if (d === undefined) {
		/** @branch ChainPlace[if d = ⊥] */
		// (chain default direction without a direction: the direction \relax, which places nothing, 101-104)
		return;
	}
	if (d.word === "going" && (context.chainPrevious ?? "") === "") {
		/** @branch ChainPlace[if d.word = going and Γ.chainPrevious = ""] */
		return;
	}
	var place = d.place;
	switch (place.kind) {
		case "keylist":
			/** @branch ChainPlace[case d.place: keylist] */
			Keys.keys(context, place);
			return;
		case "chain key":
			/** @branch ChainPlace[case d.place: chain key] */
			// (\tikzset{#1=of \tikzchainprevious}: the key under /tikz/, also in the begin hook of the node)
			placeOf(context, Read.name(context, place.key));
			return;
		default:
			throw unknownKind(place);
	}
}

/** The key k under /tikz/ with the value of <the node before> (\tikzset{#1=of \tikzchainprevious}, 163). */
function placeOf(context: DrawingContext, k: string): void {
	Keys.underPath(context, "/tikz/", function () {
		Keys.applyKey(context, k, Made.position(context.chainPrevious ?? NameText.constant("")));
	});
}

/** The options of the edge of a join without by. */
const NO_KEYS = new AST.KeyList(List.empty);

/**
 * JoinAfter(j): the join of the value j (a join of a chain, or Missing) after the node (after node path, 170-193): its
 * edge, made when the path after the node is read (JoinEdge).
 */
/** @spec JoinAfter */
function joinAfter(context: DrawingContext, j: AST.JoinSpec | NoValue): void {
	/** @branch JoinAfter[run] */
	afterNative(context, "join", function (c) {
		joinEdge(c, j);
	});
}

/**
 * JoinEdge(j): the edge of a join after its node (the node just made, \tikzlastnode), from the node of with, a node and
 * its anchor as in a coordinate (tikzlibrarychains.code.tex 188-190), or from the node before on the chain if there is
 * one, with every join and the options of by (188-193; TikZ ends it at \tikzchaincurrent, the same node for a node on a
 * chain: section 38, issue-chains-join).
 */
/** @spec JoinEdge */
function joinEdge(context: DrawingContext, j: AST.JoinSpec | NoValue): void {
	/** @branch JoinEdge[run] */
	var parts = isMissing(j)
		? /** @branch JoinEdge[if j = Missing] */ {from: undefined, by: NO_KEYS}
		: /** @branch JoinEdge[else of if j = Missing] */ {
				from: j.from.isSome() ? j.from.get : undefined,
				by: j.by.isSome() ? j.by.get : NO_KEYS
			};
	var from = parts.from;
	var by = parts.by;
	var before = context.chainPrevious ?? NameText.constant("");
	if (from === undefined && before === "") {
		/** @branch JoinEdge[if from = ⊥ and before = ""] */
		return;
	}
	var start =
		from !== undefined
			? /** @branch JoinEdge[if from ≠ ⊥] */ withReadValue(context, from, (c) => c)
			: /** @branch JoinEdge[else of if from ≠ ⊥] */ nodeCoordAST(before);
	edgeBetween(context, start, context.env.lastNodeName ?? NameText.constant(""), [Code.keys("every join"), by]);
}

Keys.define("/tikz/start chain", function (c, v) {
	startChain(c, chainSpecOf(c, v));
});
Keys.define("/tikz/continue chain", function (c, v) {
	continueChain(c, chainSpecOf(c, v));
});
Keys.define("/tikz/on chain", function (c, v) {
	onChain(c, v);
});
// (the direction of the value is the default, and the direction of the begin hook of a node on a chain; its name is not
// used, 100-104)
Keys.define("/tikz/chain default direction", function (c, v) {
	var d = chainSpecOf(c, v).direction;
	c.env.chainDefault = d;
	chainHookDirection(c, d);
});

/**
 * Key join(v): a word of the joins of lines is the key line join (tikz.code.tex 106, a key of the options of the path);
 * another value, or none, is a join of the chain after the node (JoinAfter).
 */
/** @spec Key /tikz/join */
Keys.define("/tikz/join", function (c, v) {
	/** @branch Key /tikz/join[run] */
	withReadValue(c, v, function (x) {
		switch (x.kind) {
			case "text":
				/** @branch Key /tikz/join[case x: text] */
				c.env.pathOptions = true;
				Keys.lineJoin(c, x);
				return;
			case "join spec":
			case "missing":
				/** @branch Key /tikz/join[case x: join spec, Missing] */
				joinAfter(c, x);
				return;
			default:
				throw unknownKind(x);
		}
	});
});

/**
 * StartBranch(v): a branch of the current chain C, the chain C/<the name of v> started with the direction of v, whose
 * first node is the last node of C (C-end, put on the branch by its late options: TikZ's path of its own), 205-211.
 */
/** @spec StartBranch */
function startBranch(context: DrawingContext, v: ChainValue): void {
	/** @branch StartBranch[run] */
	var current = context.env.chain;
	var s = chainSpecOf(context, v);
	startChain(context, {name: branchName(current, s.name), direction: s.direction});
	lateOptions(
		context,
		nameAST(chainNodeName(current, NameText.constant("end"))),
		List.fromArray([new AST.Options(AST.keyList(AST.keyItem("on chain")))])
	);
}

/** ContinueBranch(v): continue chain with the branch C/<the name of v> of the current chain C (212). */
/** @spec ContinueBranch */
function continueBranch(context: DrawingContext, v: ChainValue): void {
	/** @branch ContinueBranch[run] */
	var s = chainSpecOf(context, v);
	continueChain(context, {name: branchName(context.env.chain, s.name), direction: s.direction});
}

Keys.define("/tikz/start branch", function (c, v) {
	startBranch(c, v);
});
Keys.define("/tikz/continue branch", function (c, v) {
	continueBranch(c, v);
});
