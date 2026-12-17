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

/**
 * The loading of the libraries (section 21): UseTikzLibrary, RunTikzLibrary and UsePgfLibrary, which \usetikzlibrary
 * and \usepgflibrary run (UseLibrary of the statements), and with which the page makes the first state of a document
 * (section 19, the first state: Page.of).
 */

import {constantSpan} from "../../input/tikz/TexInput.js";
import {TikzParser} from "../../input/tikz/TikzParser.js";
import {TikzConstants} from "../../util/tikz/TikzConstants.js";
import {Code} from "./Env.js";
import type {Env} from "./Env.js";
import {ArrowTips, TipOps} from "./ArrowTips.js";
import {pgfLibraryNeeds, tikzPgfLoads} from "./Repositories.js";
import type {LibraryRepository} from "./Repositories.js";

/**
 * RunTikzLibrary(name): the code of a library of TikZ newly loaded, on the local state env, in effect to the end of
 * the group: positioning sets node distance=1cm and 1cm (tikzlibrarypositioning.code.tex 13-33), mindmap sets the
 * angle of the decorations to 20 (tikzlibrarymindmap.code.tex 95), bending makes the tips of the scope flex
 * (arrows=[flex], tikzlibrarybending.code.tex 13), graphdrawing sets the level and sibling distances of the trees to
 * 1cm (tikzlibrarygraphdrawing.code.tex 12, 19), and the libraries of PGF that the name loads are loaded
 * (tikzPgfLoads: the \usepgflibrary at the head of the file of the library, or the library of PGF of a name without a
 * library of TikZ, \use@@tikzlibrary, tikz.code.tex 5580-5583).
 */
/** @spec RunTikzLibrary */
function runTikzLibrary(env: Env, name: string): void {
	/** @branch RunTikzLibrary[run] */
	if (name === "positioning") {
		/** @branch RunTikzLibrary[if m = "positioning"] */
		env.nodeDistance = Code.read(TikzParser.distancePair, constantSpan("1cm and 1cm"));
	}
	if (name === "mindmap") {
		/** @branch RunTikzLibrary[if m = "mindmap"] */
		env.decoAngle = 20;
	}
	if (name === "bending") {
		/** @branch RunTikzLibrary[if m = "bending"] */
		env.tipScope = env.tipScope.concat([TipOps.flex(1)]);
	}
	if (name === "graphdrawing") {
		/** @branch RunTikzLibrary[if m = "graphdrawing"] */
		// (the distances of the trees, the same as those of the layouts: tikzlibrarygraphdrawing.code.tex 12, 19)
		env.levelDistance = TikzConstants.units.cm;
		env.siblingDistance = TikzConstants.units.cm;
	}
	(tikzPgfLoads[name] || []).forEach(function (n) {
		usePgfLibrary(env, n);
	});
}

/**
 * UsePgfLibrary(name): the library of PGF loaded on the local state env unless it is in Λ.pgfLibs: first the
 * libraries of PGF at the head of its file (pgfLibraryNeeds), then the tips that it declares and the names that it
 * defines by means (LoadTips).
 */
/** @spec UsePgfLibrary */
export function usePgfLibrary(env: Env, name: string): void {
	/** @branch UsePgfLibrary[run] */
	if (env.pgfLibs.has(name)) {
		/** @branch UsePgfLibrary[if n ∈ Λ.pgfLibs] */
		return;
	}
	env.pgfLibs = new Set([...env.pgfLibs, name]);
	(pgfLibraryNeeds[name] || []).forEach(function (n) {
		usePgfLibrary(env, n);
	});
	env.tipNames = ArrowTips.loadTips(env.tipNames, name);
}

/**
 * UseTikzLibrary(libs, env, n): the library of TikZ n with the libraries that it loads, each marked in Π.libs (Load)
 * and its code run on Λ (RunTikzLibrary), in the order of Load: \usetikzlibrary (UseLibrary), and the first state of a
 * document, which loads the libraries of the first state so on the first values of the tables (section 19, Page.of).
 */
/** @spec UseTikzLibrary */
export function useTikzLibrary(libs: LibraryRepository, env: Env, name: string): void {
	/** @branch UseTikzLibrary[run] */
	libs.load(name).forEach(function (m) {
		runTikzLibrary(env, m);
	});
}
