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

// ASTs are available to readers of the current TeX compile (including a tikz-setup which has no output wrapper).
// Menu.transferMathList shares inputData with the new item; starting a compile always replaces its table.
import type {PageItem} from "./Page.js";
import type {TikzCommand} from "../../input/tikz/TikzNodes.js";
import {illegalState} from "../../core/tikz/TikzError.js";

type InputData = PageItem["inputData"];
const commands = new WeakMap<InputData, Map<string, TikzCommand>>();

export const CommandRecords = {
	startCompile(inputData: InputData): void {
		commands.set(inputData, new Map());
	},
	add(inputData: InputData, command: TikzCommand): string {
		const table = commands.get(inputData);
		if (!table) throw illegalState("a command is read out of the compile of a math");
		const id = String(table.size);
		table.set(id, command);
		return id;
	},
	of(inputData: InputData): ReadonlyMap<string, TikzCommand> | undefined {
		return commands.get(inputData);
	}
};
