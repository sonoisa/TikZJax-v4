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

// The path statement that a library makes directly (the angles and the data visualizations): a helper of the libraries
// of the evaluation (eval/lib/), shared by them.

import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";

/** ⟪\path[⟨keys⟩] ⟨elems⟩;⟫, an AST made directly. */
export function pathOf(keys: AST.KeyList, elems: AST.PathElemType[]): List<AST.StmtType> {
	var opts: AST.PathElemType = new AST.Path.Options(new AST.Options(keys));
	return List.fromArray<AST.StmtType>([
		new AST.PathStmt("\\path", List.fromArray([opts].concat(elems)), new AST.ParsedPart(Option.empty))
	]);
}
