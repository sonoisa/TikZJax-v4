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

// The text of a value that TikZJax computed, as TikZ writes it (MadeText): the kinds of these values (MadeValue), and the
// one conversion that writes them (writeMade), which alone makes a MadeText (the mark madeTextBrand of TikzUtil.ts).

import {unknownKind} from "../../core/tikz/TikzError.js";
import {AST} from "../../input/tikz/TikzNodes.js";
import {dateText} from "../../util/tikz/CalendarDates.js";
import type {DateForm} from "../../util/tikz/CalendarDates.js";
import {styledText} from "../../util/tikz/NumberFormat.js";
import type {PrintedNumber} from "../../util/tikz/NumberFormat.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import type {MadeText, NameText, PointValue, UserText} from "../../util/tikz/TikzUtil.js";
import type {PgfValue} from "./Env.js";
import type {Anchor} from "./NodeShapes.js";
import type {ObjectId} from "./Objects.js";
import {objectIri} from "./Shapes.js";

/**
 * A value whose text TikZ writes. Every kind holds its value by a type of its own, and none a string that its caller
 * builds: numbers, the literal types of the units, the writings and the forms of the dates, the names (NameText), the
 * texts of the input that are its parts (UserText), the ids of the objects (ObjectId). test/tikz-design.mjs checks the
 * types of the kinds.
 */
export type MadeValue =
	// a number in a writing, with its unit (⟪⟨x⟩u⟫)
	| {readonly kind: "number"; readonly x: number; readonly unit: AST.MadeUnit; readonly writing: AST.Writing}
	// the coordinates of a point in a writing (PointText)
	| {readonly kind: "point"; readonly p: PointValue; readonly writing: AST.Writing}
	// a point in its parentheses (⟪(⟨p.x⟩pt,⟨p.y⟩pt)⟫)
	| {readonly kind: "coordinate"; readonly p: PointValue; readonly writing: AST.Writing}
	// a value of pgfmath with a unit after it (PgfmathText)
	| {readonly kind: "pgfmath"; readonly r: PgfValue; readonly unit: AST.MadeUnit}
	// a number as \pgfmathprintnumber prints it (PrintedText), math in both modes unless it is put in math (assumeMath)
	| {readonly kind: "printed"; readonly number: PrintedNumber}
	// a length less the scaled height or depth of the text box (the text height and the text depth of fit)
	| {readonly kind: "textExtent"; readonly offset: number; readonly scale: number; readonly extent: "h" | "d"}
	// a name
	| {readonly kind: "name"; readonly name: NameText}
	// the position of positioning at the node of a name (⟪of ⟨n⟩⟫)
	| {readonly kind: "position"; readonly name: NameText}
	// a node and its anchor, or none (EndText), with the unit of its angle
	| {readonly kind: "node"; readonly name: NameText; readonly anchor: Anchor | undefined; readonly unit: "deg" | "rad"}
	// an anchor after the name of a node, or none (AnchorText), with the unit of its angle
	| {readonly kind: "anchor"; readonly anchor: Anchor | undefined; readonly unit: "deg" | "rad"}
	// the IRI of an object of the picture (ObjectIri)
	| {readonly kind: "objectIri"; readonly id: ObjectId}
	// the digits of an integer in a base, filled with 0 to a length (BaseDigits)
	| {
			readonly kind: "digits";
			readonly n: number;
			readonly base: number;
			readonly upper: boolean;
			readonly length: number;
	  }
	// the date of a day of a calendar, its JDN, in a form (\% in the texts of the day: section 36)
	| {readonly kind: "date"; readonly day: number; readonly form: DateForm}
	// digits of the input with commas between them (\pgfmathtodigitlist)
	| {readonly kind: "digitList"; readonly digits: readonly UserText[]}
	// the concept color of mindmap (⟪⟨CONCEPT⟩⟫)
	| {readonly kind: "concept"};

/** The text of the value v, as TikZ writes it: the one maker of MadeText. */
export function writeMade(v: MadeValue): MadeText {
	return write(v) as MadeText;
}

function write(v: MadeValue): string {
	switch (v.kind) {
		case "number":
			return AST.written(v.x, v.writing) + v.unit;
		case "point":
			return AST.written(v.p.x, v.writing) + "pt," + AST.written(v.p.y, v.writing) + "pt";
		case "coordinate":
			return "(" + write({kind: "point", p: v.p, writing: v.writing}) + ")";
		case "pgfmath":
			return pgfmathText(v.r) + v.unit;
		case "printed":
			return v.number.assumeMath ? styledText(v.number) : "\\ensuremath{" + styledText(v.number) + "}";
		case "textExtent":
			return (
				AST.written(v.offset, "texnum") +
				"pt-" +
				(v.scale === 1 ? "" : String(v.scale).replace(/^0\./, ".")) +
				(v.extent === "h" ? "\\the\\ht" : "\\dp") +
				"\\pgfnodeparttextbox"
			);
		case "name":
			return v.name;
		case "position":
			return "of " + v.name;
		case "node":
			return v.name + write({kind: "anchor", anchor: v.anchor, unit: v.unit});
		case "anchor":
			return v.anchor === undefined ? "" : "." + anchorText(v.anchor, v.unit);
		case "objectIri":
			return objectIri(v.id);
		case "digits": {
			const s = Math.abs(v.n).toString(v.base);
			return (v.n < 0 ? "-" : "") + (v.upper ? s.toUpperCase() : s).padStart(v.length, "0");
		}
		case "date":
			return dateText(v.day, v.form);
		case "digitList":
			return v.digits.join(",");
		case "concept":
			return "tikz@concept@color";
		default:
			throw unknownKind(v);
	}
}

/**
 * The text of \pgfmathresult of the value r of pgfmath: the text that pgfmath keeps, or TeXNum of the number; a text
 * itself; the items of an array, each in braces (pgfmathparser.code.tex 964-987).
 */
function pgfmathText(r: PgfValue): string {
	switch (r.kind) {
		case "number":
			return r.t ?? TikzUtil.texNum(r.v);
		case "text":
			return r.t;
		case "array":
			return r.items.map((w) => "{" + pgfmathText(w) + "}").join("");
		default:
			throw unknownKind(r);
	}
}

/**
 * The text of an anchor after the name of a node: its name, or its angle by Num (\tikz@@to@or@edge@coordinate), written
 * in the unit in which the coordinate that holds the text reads it (Angle), so that it is the same angle there.
 */
function anchorText(a: Anchor, unit: "deg" | "rad"): string {
	switch (a.kind) {
		case "named":
			return a.name;
		case "angle":
			return TikzUtil.num(unit === "rad" ? (a.angle * Math.PI) / 180 : a.angle);
		default:
			throw unknownKind(a);
	}
}
