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

// The tables of values by names (section 22 of docs/tikz_language_specification.html, the tables of values by names):
// an item of Λ that maps the items of the keys of a declaration table to their values (Λ.gd, the parameters of graph
// drawing; Λ.shapeKeys, the keys that the shapes read; Λ.foldingFaces, the codes of the faces of a folding). Each table is made by one procedure from its rows: its initial
// value, its keys (SetTableValue), and the conversion of its values where they are used (TableValue).

import {illegalState} from "../../core/tikz/TikzError.js";
import {TikzParser} from "../../input/tikz/TikzParser.js";
import {constantSpan} from "../../input/tikz/TexInput.js";
import {Env} from "./Env.js";
import type {DrawingContext} from "./DrawingContext.js";
import type {KeyEffect} from "./Keys.js";
import {readKeyValue} from "./Macros.js";
import type {Constant} from "../../util/tikz/TikzUtil.js";

/**
 * What an item of a table is: the initial text of its key as written in its declaration, the written value of its key
 * (as the row of the key reads it), the value of the item (undefined in it: the item has no value until a key sets it),
 * and the value that its conversion gives.
 */
export interface TableItemSpec {
	initial: string;
	written: unknown;
	value: {} | undefined;
	converted: unknown;
}

/** The roles of a written value in an item of the spec S (role: a key that sets the item of another key), or none. */
type RoleOf<S extends TableItemSpec> = S extends {role: infer R} ? R : never;

/**
 * A row of a table (one for each item, made from the declaration of its key): the full name of the key, whose rule reads
 * the initial text, the initial text (undefined: none), the value of the item that a written value of the key gives
 * (with the role of the value for a key that sets the item of another key), the value of the initial text when it is
 * a value of TikZJax rather than a written value (an angle in degrees, which is not read in the unit of trig format:
 * ReadAngle; without it, the rule of the key reads the initial text as a written value), and the conversion of a value
 * of the item where it is used, which gets the context How of the uses of the table (the same for every type: what a
 * conversion needs of it is that of its type).
 */
export interface TableRow<S extends TableItemSpec, How> {
	readonly key: string;
	readonly initial: Constant<S["initial"]> | undefined;
	value(w: S["written"], role?: RoleOf<S>): S["value"];
	initialValue?(t: Constant<S["initial"]>): S["value"];
	convert(c: DrawingContext, v: NonNullable<S["value"]>, how: How): S["converted"];
}

/** The values of the items of a table of the items Items. */
export type TableValues<Items extends Record<string, TableItemSpec>> = {readonly [I in keyof Items]: Items[I]["value"]};

/** The item of Env that holds a table: how it is read, and how a new table replaces it. */
export interface TableState<V> {
	get(env: Env): V;
	set(env: Env, t: V): void;
}

/**
 * A table of values by names, of the items Items, whose conversions get the context How: the rows of its items, and the
 * item of Env that holds it, whose initial value it sets.
 */
export class ValueTable<Items extends Record<string, TableItemSpec>, How> {
	/** The initial value of the table: each initial text read by the rule of its key, as a written value of the key. */
	readonly initial: TableValues<Items>;

	constructor(
		private readonly state: TableState<TableValues<Items>>,
		private readonly rows: {readonly [I in keyof Items]: TableRow<Items[I], How>}
	) {
		var initial: Partial<Record<keyof Items, unknown>> = {};
		for (const item of Object.keys(rows) as (keyof Items)[]) {
			var row = rows[item];
			// (the rule of the key of the row reads the written value of the key)
			initial[item] =
				row.initial === undefined
					? undefined
					: row.initialValue !== undefined
						? row.initialValue(row.initial)
						: row.value(
								readInitial<Items[keyof Items]["initial"]>(row.key, row.initial) as Items[keyof Items]["written"]
							);
		}
		// (each value is the value of its row: the loop sets every item)
		this.initial = initial as TableValues<Items>;
		var table = this;
		Env.initializers.push(function (env) {
			state.set(env, table.initial);
		});
	}

	/**
	 * SetTableValue(T, n, v): the item n of the table set to the value v. The table is not changed in place: a new table
	 * replaces it, so that a group restores all of it, as TikZ keeps each value in its key (or on one stack), which the
	 * groups restore.
	 */
	/** @spec SetTableValue */
	set<I extends keyof Items>(c: DrawingContext, n: I, v: Items[I]["value"]): void {
		/** @branch SetTableValue[run] */
		this.state.set(c.env, {...this.state.get(c.env), [n]: v});
	}

	/**
	 * The effect of a key that sets the item n: SetTableValue with the value of the item that the written value gives
	 * (in the role of a key that sets the item of another key).
	 */
	key<I extends keyof Items>(n: I, role?: RoleOf<Items[I]>): KeyEffect<Items[I]["written"]> {
		return this.setter(n, role);
	}

	/** The setting of the item n by the written value w that the key effect of the item makes (key). */
	setter<I extends keyof Items>(n: I, role?: RoleOf<Items[I]>): (c: DrawingContext, w: Items[I]["written"]) => void {
		var table = this;
		return function (c, w) {
			table.set(c, n, table.rows[n].value(w, role));
		};
	}

	/** The value of the item n in the state env, as it is (undefined: none). */
	value<I extends keyof Items>(env: Env, n: I): Items[I]["value"] {
		return this.state.get(env)[n];
	}

	/**
	 * TableValue(T, n, how): the value of the item n in the state env, converted by its row with the context how of the
	 * use (undefined for an item without a value).
	 */
	/** @spec TableValue */
	read<I extends keyof Items>(
		c: DrawingContext,
		env: Env,
		n: I,
		how: How
	): Items[I]["converted"] | Extract<Items[I]["value"], undefined> {
		/** @branch TableValue[run] */
		var v = this.value(env, n);
		if (v === undefined) {
			/** @branch TableValue[if v = ⊥] */
			return v;
		}
		return this.rows[n].convert(c, v, how);
	}
}

/** The initial text t of the key of the full name P, read by the rule of the key. */
function readInitial<S extends string>(P: string, t: Constant<S>) {
	var rule = TikzParser.keyValues()[P]?.rule;
	if (rule === undefined) throw illegalState("a key of a table of values by names has a value rule");
	return readKeyValue(P, rule, constantSpan(t));
}
