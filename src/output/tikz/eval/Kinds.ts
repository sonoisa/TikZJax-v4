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

// The kinds of the AST in the evaluation (Part II of docs/tikz_language_specification.html): augment adds the
// methods of a layer to the classes of the AST, and the procedures here only call those methods, so that every
// layer can use them. The layers of the evaluation, each a module of this directory, are in the order
//   Kinds -> Values -> Coordinates -> Scopes -> Paths -> Arrows -> Decorating -> PathUses -> Plots -> Nodes
//   -> Connections -> Statements -> the libraries (lib/: a file for each library)
// a layer imports only the layers before it (.dependency-cruiser.cjs), and reaches a later one only through a
// method of the AST. Each layer declares the methods it adds (declare module of TikzNodes.js) and the fields of the
// state it adds (declare module of Env.js, with their first values in Env.initializers).

import {reportMacroProblem} from "../../../core/tikz/TikzError.js";
import {List} from "../../../fp/List.js";
import {AST} from "../../../input/tikz/TikzNodes.js";
import type {TikzCommand, UseValue} from "../../../input/tikz/TikzNodes.js";
import type {DrawingContext} from "../DrawingContext.js";
import type {TikzMmlNode} from "../TikzMmlNodes.js";
import {readAt, readingScope, readWholeMacro} from "../Macros.js";

declare module "../../../input/tikz/TikzNodes.js" {
	namespace AST {
		// WithReadValue(v, use) of section 20 for each kind of value (Read.ts calls it, the one entry where a value is
		// used): a value read when it was parsed is itself, a written value is read by ReadAt, and a whole macro is
		// expanded once and read again (ReadWholeMacro), use running while its name is in use; a value read by an earlier
		// step of a coordinate is used in the scope of the macros that it was read from
		interface Parsed {
			using<R>(context: DrawingContext, use: UseValue<this, R>): R;
		}
		interface WrittenValue<T> {
			using<R>(context: DrawingContext, use: UseValue<T, R>): R;
		}
		interface WholeMacro<T> {
			using<R>(context: DrawingContext, use: UseValue<T, R>): R;
		}
		interface ReadValue<T> {
			using<R>(context: DrawingContext, use: UseValue<T, R>): R;
		}
	}
}

/** The names of the methods that the layers have added to each class (augment). */
const addedMethods = new Map<{prototype: unknown}, Set<string>>();

// (a value read, used with the way to come back later to the names in use here: inside the whole macros that gave
// it, those names, WithReadValue of section 20)
augment(AST.Parsed, {
	using: function (context, use) {
		return use(this, readingScope(context));
	}
});

// (the rules F⟦v:AST.WrittenValue⟧ = F⟦ReadAt(v)⟧ and F⟦u:AST.WholeMacro⟧ = ReadWholeMacro(u, F) of section 20, for
// every procedure that takes an AST, are no procedures: using is the method of WithReadValue that does them)
// (the text read again gives no written value nor whole macro, ReadRequired: a value read when it was parsed)
augment<AST.WrittenValue<AST.Parsed>>(AST.WrittenValue, {
	using: function (context, use) {
		return readAt(context, this).using(context, use);
	}
});

/** A value that gives a value read to its use (each of the values that a whole macro gives: using). */
interface GivesParsed {
	using<R>(context: DrawingContext, use: UseValue<AST.Parsed, R>): R;
}

// (the value that the macro gives is of the kinds of its rule, as the value of this whole macro; its use gets it read:
// AST.Parsed, as that of a written value)
augment<AST.WholeMacro<AST.Parsed>>(AST.WholeMacro, {
	using: function (context, use) {
		return readWholeMacro(context, this, (a: GivesParsed) => a.using(context, use));
	}
});

augment(AST.ReadValue, {
	using: function (_context, use) {
		return this.resume(() => use(this.x, this.resume));
	}
});

/**
 * Adds the methods (and the constant fields) to the prototype of the class.
 * Their types are declared by the layer that adds them, so they are checked against the declarations.
 */
export function augment<T>(klass: {prototype: T; name: string}, methods: Partial<T> & ThisType<T>): void {
	var members = methods as Record<string, unknown>;
	for (var name in methods) {
		addMethod(klass, name, members[name]);
	}
}

/**
 * Adds the method f of the name to the prototype of the class (augment); a name that a layer has added to
 * the class already is kept (two layers that add one method is a mistake of the layers, which is told).
 */
function addMethod(klass: {prototype: unknown; name: string}, name: string, f: unknown): void {
	var names = addedMethods.get(klass) ?? new Set<string>();
	if (names.has(name)) {
		console.log("WARN", "method " + name + " is already exists in class " + klass.name);
		return;
	}
	addedMethods.set(klass, names.add(name));
	(klass.prototype as Record<string, unknown>)[name] = f;
}

/**
 * InPicture(c): the statements of the paths, the scopes and the calendars are defined in a picture only (TikZ defines
 * \path, \draw, \node, \scope, … in \tikz@installcommands, tikz.code.tex 1919-1959): on the page (the code of a key
 * used there), the command c is not usable at this place (section 20, ReportMacroProblem).
 */
/** @spec InPicture */
export function inPicture(context: DrawingContext, what: string): void {
	/** @branch InPicture[run] */
	if (context.page) {
		/** @branch InPicture[if Γ がページ] */
		throw reportMacroProblem(what, "not usable at this place");
	}
}

/**
 * A TikZ command of the page or of the text of a node, where MathJax reads it, in the context of its place (section 19,
 * TextCommand; section 37): a picture (asPicture) draws into its node from a new state and leaves the state of the place
 * as it is (Picture); any other command is a statement of the place, as in a picture. A declaration of the page that
 * MathJax runs too has no node (CommitDefinition).
 */
export function evaluateCommand(command: TikzCommand, node: TikzMmlNode | undefined, context: DrawingContext): void {
	var picture = command.asPicture();
	if (picture !== undefined) {
		picture.drawInto(node, context);
	} else {
		command.evaluate(context);
	}
}

/** PlaceLabels(labels): the labels after an operation, placed on its segment (Ρ.timer), inheriting Λ.pos (Place). */
/** @spec PlaceLabels */
export function placeLabels(context: DrawingContext, labels: List<AST.PathLabelType>): void {
	/** @branch PlaceLabels[run] */
	labels.foreach(function (x) {
		x.place(context, context.pathEnv.timer, true);
	});
}
