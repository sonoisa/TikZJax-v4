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

// The identity of the objects of a picture (section 21 of docs/tikz_language_specification.html, the ids of the
// objects): the table of the ids by their id names (Γ.ids), and what the targets of an object get from the libraries
// (TargetSpecs: animations and attributes), with which the libraries refer to the objects and to the parts of the nodes.

import type {Animation} from "./Graphics.js";
import type {TargetAttribute, TargetPart} from "./Shapes.js";

/** The kind of an object that opens an id scope: a scope (and a picture), a path, or a node. */
export type ObjectKind = "scope" | "path" | "node";

/**
 * What a target of an object gets: its animations and its attributes, by the parts of the object (object for the
 * object itself, background and the text parts for the parts of a node: section 21, OpenTarget, TargetOf).
 */
export class TargetSpecs {
	readonly animations = new Map<TargetPart, Animation[]>();
	readonly attributes = new Map<TargetPart, readonly TargetAttribute[]>();

	animate(part: TargetPart, a: Animation): void {
		this.animations.set(part, [...(this.animations.get(part) ?? []), a]);
	}

	/** The attributes l after those that the part has, in their order (the library that makes them orders them). */
	attribute(part: TargetPart, l: readonly TargetAttribute[]): void {
		this.attributes.set(part, [...(this.attributes.get(part) ?? []), ...l]);
	}
}

/**
 * Γ.ids: the ids of the objects of a picture by their id names (\pgfuseid, \pgfidrefnextuse, \pgfidrefprevuse:
 * pgfcorescopes.code.tex 520-660): for each name, the id of the last object that used it and the id that the next one
 * will use. An id is pgfN, from the counter of the picture; the output binds it to an id unique in the document
 * (Canvas.bindDefinitions).
 */
export class ObjectIds {
	private readonly table = new Map<string, {prev: string | undefined; next: string}>();
	private count = 0;

	/** NewId: a fresh id (\pgfsys@new@id). */
	fresh(): string {
		return "pgf" + this.count++;
	}

	/** UseId(name): the id that the object of the name gets now (its next id), which becomes its previous one. */
	/** @spec UseId */
	use(name: string): string {
		/** @branch UseId[run] */
		var id = this.refNext(name);
		this.table.set(name, {prev: id, next: this.fresh()});
		return id;
	}

	/**
	 * RefNext(name): the id of the next object of the name (\pgfidrefnextuse), made when the name has none
	 * (\pgf@lookup@id).
	 */
	/** @spec RefNext */
	refNext(name: string): string {
		/** @branch RefNext[run] */
		var e = this.table.get(name);
		if (e === undefined) {
			/** @branch RefNext[if Γ.ids に n の次の id がない] */
			e = {prev: undefined, next: this.fresh()};
			this.table.set(name, e);
		}
		return e.next;
	}

	/** RefPrev(name): the id of the last object of the name (\pgfidrefprevuse), undefined if none was made. */
	/** @spec RefPrev */
	refPrev(name: string): string | undefined {
		/** @branch RefPrev[run] */
		return this.table.get(name)?.prev;
	}
}
