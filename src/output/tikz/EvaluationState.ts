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
 * @fileoverview The state of an evaluation Γ.evaluation (section 19 of the specification): the two stops of an
 * evaluation without end, its depth (Nested of section 17) and the total size of its expansions (Charge of section 20).
 * The outermost command (a command of the page, an independent picture) makes one; the nested pictures, the texts of the
 * nodes and the uses of declarations in it use the same one (section 39, policy-macro-recursion).
 */

import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {evaluationDepthExceeded, expansionSizeExceeded} from "../../core/tikz/TikzError.js";

/** The limit of the depth of an evaluation: the level at this depth runs, the next one stops (Nested). */
export const MAX_EVALUATION_DEPTH = 64;

/** The limit of the total size of the expansions of an evaluation, in UTF-16 code units (Charge). */
export const MAX_EXPANSION_SIZE = 524288;

/** The fields that Nested restores at its end. */
type DepthFields = {depth: number};

/** Γ.evaluation: the depth of the levels started and not yet ended, and the size of the expansions left. */
export class EvaluationState {
	private depth = 0;
	private remaining = MAX_EXPANSION_SIZE;

	/**
	 * Nested(e): e as one level of the evaluation, a body that a procedure of the language runs and waits for. A level
	 * to start at the depth limit is the depth error; the depth is given back at the end of e, also when it stops with
	 * an error. A work registered to run later keeps no depth: it counts from the depth where it starts to run.
	 */
	/** @spec Nested */
	nested<T>(e: () => T): T {
		/** @branch Nested[run] */
		if (this.depth === MAX_EVALUATION_DEPTH) {
			/** @branch Nested[if 深さ = 上限] */
			throw evaluationDepthExceeded(MAX_EVALUATION_DEPTH);
		}
		var self = this;
		return TikzUtil.withFields<DepthFields, T>(
			{depth: this.depth},
			function (c) {
				Object.assign(self, c);
			},
			{depth: this.depth + 1},
			e
		);
	}

	/**
	 * Charge(n): n more code units of the texts of the expansions. Going past the limit is the size error; the total
	 * reaching the limit exactly is not. The size is not given back: it counts for the whole outermost command.
	 */
	/** @spec Charge */
	charge(n: number): void {
		/** @branch Charge[run] */
		if (n > this.remaining) {
			/** @branch Charge[if n > 残り] */
			throw expansionSizeExceeded(MAX_EXPANSION_SIZE);
		}
		this.remaining -= n;
	}
}
