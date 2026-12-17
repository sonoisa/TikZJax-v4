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

import {unknownName} from "./TikzError.js";
/** The rows of a table of names: a Map, or the rows that a procedure finds by the name (the anchors of a shape). */
export type NameRows<T> = {get(n: string): T | undefined};

/**
 * The kinds of the tables of names: the kinds of UnknownName that the specification lists (section 20, UnknownName),
 * in its order. A table is a set of names that the user writes, whose missing name is UnknownName of its kind; a set
 * of words that the code looks up and whose missing word is no error of a name is a constant Map, not a table.
 */
export const NAME_KINDS = [
	"key",
	"function",
	"function or keyword",
	"shape",
	"anchor",
	"arrow tip kind",
	"decoration",
	"pattern",
	"fading",
	"shading",
	"blend mode",
	"color",
	"font encoding",
	"plot mark",
	"foot",
	"node",
	"coordinate system",
	"saved path",
	"named path",
	"layer",
	"animation attribute",
	"object/node name",
	"random list",
	"chain",
	"color class",
	"node set",
	"index",
	"choice"
] as const;

/** A kind of a table of names (NAME_KINDS). */
export type NameKind = (typeof NAME_KINDS)[number];

/**
 * A table of names of a kind (key, shape, decoration, color, node, …: the kinds of UnknownName, section 20): every
 * table that a name the user writes is looked up in is one, and its lookup (get, Lookup of the specification) is the
 * only place that makes the error of a name that the table does not have. find is the lookup where a name that is not
 * in the table is no error (the name is tried as another thing, or TikZJax has put the name in the table).
 */
export class NameTable<T> {
	readonly kind: NameKind;
	private readonly rows: NameRows<T>;

	constructor(kind: NameKind, rows: NameRows<T>) {
		this.kind = kind;
		this.rows = rows;
	}

	/** The row of the name n, or undefined. */
	find(n: string): T | undefined {
		return this.rows.get(n);
	}

	/**
	 * Lookup(T, n, w): the row of the name n; a name that the table does not have is UnknownName of its kind, which
	 * says the name as it is written, w (n itself, or more when the name is read out of a longer text: TipsOf).
	 */
	/** @spec Lookup */
	get(n: string, written: string = n): T {
		/** @branch Lookup[run] */
		var row = this.rows.get(n);
		if (row === undefined) {
			/** @branch Lookup[if n ∉ T] */
			throw unknownName(this.kind, written);
		}
		return row;
	}
}
