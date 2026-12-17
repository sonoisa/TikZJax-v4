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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryrdf.code.tex
 *    tex/generic/pgf/systemlayer/pgfsys-common-svg.def
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the RDF engine with its pre options, its statements and their
 *    terms, its containers, and the attributes and statements that an object gets when it starts, written over the
 *    AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The library rdf of the evaluation (Part II of docs/tikz_language_specification.html, section 36, RDF): the key rdf
// engine that rdf engine on defines, the statements that its keys make, and the RDFa attributes and statements that
// an object gets when it starts (its pre options). A library of eval/lib/, the last layer of the evaluation. The
// state of the engine is declared here (its fields of Λ, its families of keys, its fields of Γ), and so are the names
// of the RDFa attributes and the order in which they are written: the targets have attributes of any name that a
// library registered (section 21, TargetOf).

import {error} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {Code, Env, defineKeyFamily, none} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {setRdfCurie} from "../../Macros.js";
import {TargetSpecs} from "../../Objects.js";
import type {ObjectId} from "../../Objects.js";
import {allowTargetAttributes, objectIri} from "../../Shapes.js";
import type {AttributeValue, TargetAttribute} from "../../Shapes.js";
import {Read, withReadValue} from "../../Read.js";
import {addPreOptionHook, openTarget} from "../Scopes.js";

// ---- the state of the engine (section 19)

/**
 * The RDFa attributes that the engine gives the targets, in the order in which the driver of SVG writes them
 * (\pgfsys@svg@rdf@initial, pgfsys-common-svg.def 1544-1557, of which the engine uses these): the only names of the attributes of the targets
 * that the engine registers (allowTargetAttributes).
 */
const RDFA_ORDER = ["about", "datatype", "prefix", "property", "resource", "content"] as const;
type RdfAttribute = (typeof RDFA_ORDER)[number];

/** RDFa attributes by their names, as a statement makes them (Triple; RdfaOrder orders them). */
type RdfAttributes = Partial<Record<RdfAttribute, AttributeValue>>;

// the values of the keys of the RDF engine (the keys under /tikz/rdf engine/, which RdfHook uses on the pre options of
// an object; tikzlibraryrdf.code.tex 12-59): the prefixes (\pgfrdfprefix), the attributes that the statement of the
// scope content gives the object (\tikz@rdf@invoke@code, the last one) and the statements to put in the object, in
// their order (\tikz@rdf@post@options)
const RDF_KEYS = {
	rdfPrefixes: none<readonly string[]>(),
	rdfContent: none<RdfAttributes>(),
	rdfTriples: none<readonly RdfAttributes[]>()
};
type RdfKeys = typeof RDF_KEYS;

// the values of the keys of a statement (the keys under /tikz/rdf engine/statements/, which Key /tikz/rdf
// engine/statement reads in its group; tikzlibraryrdf.code.tex 40-47, 64-117): the subject, the predicate, the object
// (a resource, or a literal), whether the object is the scope content, and whether the statement makes a container or
// a member of one
const STATEMENT_KEYS = {
	rdfSubject: none<AttributeValue>(),
	rdfPredicate: none<AttributeValue>(),
	rdfObject: none<AttributeValue>(),
	rdfLiteral: none<string>(),
	rdfScopeContent: none<boolean>(),
	rdfContainer: none<boolean>(),
	rdfMember: none<boolean>()
};
type StatementKeys = typeof STATEMENT_KEYS;

/** The fields of Λ of the engine besides its families of keys. */
interface RdfEnvFields {
	// Λ.rdfPre: the key lists that the key rdf engine collects in the options of the object to come (the pre options of
	// the RDF engine, \tikz@rdf@pre@options: tikzlibraryrdf.code.tex 12-15, 27), which RdfHook uses under /tikz/rdf
	// engine/ and empties; each object starts with none (Env.optionListStarts: \tikz@clear@rdf@options, tikz.code.tex
	// 1837, 2100, 3051, 3799, 4441, 4587)
	rdfPre: readonly AST.SourceSpan[];
}

/** The fields of Γ of the engine. */
interface RdfPictureFields {
	// Γ.containers: the number of the members of each RDF container so far, by its key (ContainerKey;
	// \tikz@rdf@container@…, tikzlibraryrdf.code.tex 247-271)
	readonly containers: Map<string, number>;
	// Γ.curies: the CURIEs that the picture issued (CurieText), with the ids of their objects
	readonly curies: Map<string, ObjectId>;
}

declare module "../../Env.js" {
	interface KeyFamilies {
		rdf: RdfKeys;
		statement: StatementKeys;
	}
	interface Env extends RdfEnvFields, RdfKeys, StatementKeys {}
}

declare module "../../DrawingContext.js" {
	interface DrawingContext extends RdfPictureFields {}
}

defineKeyFamily("rdf", RDF_KEYS);
defineKeyFamily("statement", STATEMENT_KEYS);
Env.initializers.push(function (env) {
	var rdf: RdfEnvFields = {rdfPre: []};
	Object.assign(env, rdf);
});
Env.optionListStarts.push({rdfPre: []});
DrawingContext.initializers.push(function (context) {
	var rdf: RdfPictureFields = {containers: new Map(), curies: new Map()};
	Object.assign(context, rdf);
});
allowTargetAttributes(RDFA_ORDER);

// ---- the terms of a statement (tikzlibraryrdf.code.tex 119-151)

/**
 * CurieText(m, i): the macro m gets the CURIE of the id i of an object of the picture, its IRI (ObjectIri: get scope
 * curie and get new resource curie, \edef#1{\tikzrdfhashmark…}, tikzlibraryrdf.code.tex 49-59), which the picture
 * remembers as issued (Γ.curies).
 */
/** @spec CurieText */
function curieText(context: DrawingContext, m: string, i: ObjectId): void {
	/** @branch CurieText[run] */
	context.curies.set(setRdfCurie(context, m, i), i);
}

/**
 * Curie(t): the value of a CURIE t: a reference to the object of the picture for a CURIE that the picture issued (get
 * scope curie and get new resource curie: CurieText, looked up in Γ.curies), which the output binds as the ids of the
 * objects; the text t for another.
 */
/** @spec Curie */
function curie(context: DrawingContext, t: string): AttributeValue {
	var id = context.curies.get(t);
	return id === undefined ? {kind: "text", text: t} : {kind: "object", id: id};
}

/** The value of a term of a statement: a resource, or a literal with whether the scope content goes with it. */
type TermValue = AttributeValue | {readonly kind: "literal"; readonly text: string; readonly scope: boolean};

/**
 * TermValue(t): the value of a term (\tikz@rdf@parse@name, \tikz@rdf@parse@curie and the quoted text, 132-150): the
 * last id of the name of an object in parentheses (\pgfidrefprevuse: the IRI of the empty id, ObjectIri, for a name without one: 133), a CURIE, or a
 * literal.
 */
/** @spec TermValue */
function termValue(context: DrawingContext, t: AST.RdfTerm): TermValue {
	/** @branch TermValue[run] */
	switch (t.kind) {
		case "name":
			/** @branch TermValue[case t: AST.RdfName(n)] */
			var id = context.ids.refPrev(Read.name(context, t.name));
			return id === undefined ? {kind: "text", text: objectIri("")} : {kind: "object", id: id};
		case "curie":
			/** @branch TermValue[case t: AST.RdfCurie(c)] */
			return curie(context, Read.name(context, t.text));
		case "literal":
			/** @branch TermValue[case t: AST.RdfLiteral(l, s)] */
			return {kind: "literal", text: Read.name(context, t.text), scope: t.scope.isSome()};
	}
}

/** Term(v): the subject or the predicate of a statement: no literal (Only RDF objects can be literals, 135-142). */
function term(context: DrawingContext, v: KeyArg<AST.RdfTerm>): AttributeValue {
	return withReadValue(context, v, function (t) {
		var x = termValue(context, t);
		if (x.kind === "literal") throw error("Only RDF objects can be literals");
		return x;
	});
}

// ---- the keys of a statement (tikzlibraryrdf.code.tex 64-104)

Keys.define("/tikz/rdf engine/statements/subject", function (c, v: KeyArg<AST.RdfTerm>) {
	c.env.rdfSubject = term(c, v);
});
Keys.define("/tikz/rdf engine/statements/predicate", function (c, v: KeyArg<AST.RdfTerm>) {
	c.env.rdfPredicate = term(c, v);
});

/**
 * Key /tikz/rdf engine/statements/object(v): the object of the statement (78-89, 106): the scope content (the content of the
 * object itself) for the text scope content, a literal (with the scope content when and scope content follows it), or
 * a resource.
 */
/** @spec Key /tikz/rdf engine/statements/object */
Keys.define("/tikz/rdf engine/statements/object", function (c, v: KeyArg<AST.RdfTerm>) {
	/** @branch Key /tikz/rdf engine/statements/object[run] */
	withReadValue(c, v, function (t) {
		var env = c.env;
		env.rdfObject = env.rdfLiteral = undefined;
		env.rdfScopeContent = false;
		var x = termValue(c, t);
		if (x.kind === "literal") {
			/** @branch Key /tikz/rdf engine/statements/object[if x が引用符の文字 ⟨l, s⟩] */
			env.rdfLiteral = x.text;
			env.rdfScopeContent = x.scope;
		} else {
			/** @branch Key /tikz/rdf engine/statements/object[else of if x が引用符の文字 ⟨l, s⟩] */
			if (x.kind === "text" && x.text === "scope content") {
				/** @branch Key /tikz/rdf engine/statements/object[if x = 文字 "scope content"] */
				env.rdfScopeContent = true;
			} else {
				/** @branch Key /tikz/rdf engine/statements/object[else of if x = 文字 "scope content"] */
				env.rdfObject = x;
			}
		}
	});
});
Keys.define("/tikz/rdf engine/statements/is a container", (c) => (c.env.rdfContainer = true));
Keys.define("/tikz/rdf engine/statements/has as member", (c) => (c.env.rdfMember = true));

/**
 * The key of a container in Γ.containers: its subject as TikZ writes it (\csname tikz@rdf@c@…, 247-271), an object by
 * its IRI (ObjectIri, \tikzrdfhashmark and the id: 133).
 */
function containerKey(v: AttributeValue): string {
	return v.kind === "object" ? objectIri(v.id) : v.text;
}

/** The subject of the statement, which it requires (RDF statement misses subject, 161, 249, 258). */
function subjectOf(context: DrawingContext): AttributeValue {
	var s = context.env.rdfSubject;
	if (s === undefined) throw error("RDF statement misses subject");
	return s;
}

/**
 * Member(): the statement makes the subject have the object as its next member (\tikz@rdf@make@member, 256-271): the
 * predicate is rdf:_n, n the count of the members of the container so far, which it counts up.
 */
/** @spec Member */
function member(context: DrawingContext): void {
	var key = containerKey(subjectOf(context));
	var n = context.containers.get(key);
	if (n === undefined) throw error("RDF subject is not a container");
	context.containers.set(key, n + 1);
	context.env.rdfPredicate = {kind: "text", text: "rdf:_" + (n + 1)};
}

/** The statement that a statement key makes: on the object itself (the scope content), or in it. */
type Triple = {readonly on: "object" | "inside"; readonly attributes: RdfAttributes};

/**
 * Triple(): the statement of the values of the keys of the statement (\tikz@rdf@make@triple, 158-240): the subject,
 * the predicate (none when it was not given) and the object, which is a resource, a literal (its content), or the
 * scope content: then the object itself gets about the subject, the datatype rdf:XMLLiteral, the predicate and the
 * literal as its content if any (\tikz@rdf@make@content@triple, 186-202).
 */
/** @spec Triple */
function triple(context: DrawingContext): Triple {
	var env = context.env;
	var about = subjectOf(context);
	var property: RdfAttributes = env.rdfPredicate === undefined ? {} : {property: env.rdfPredicate};
	var content: RdfAttributes = env.rdfLiteral === undefined ? {} : {content: {kind: "text", text: env.rdfLiteral}};
	if (env.rdfScopeContent === true) {
		var datatype: AttributeValue = {kind: "text", text: "rdf:XMLLiteral"};
		return {on: "object", attributes: {about: about, datatype: datatype, ...property, ...content}};
	}
	if (env.rdfObject !== undefined)
		return {on: "inside", attributes: {about: about, ...property, resource: env.rdfObject}};
	if (env.rdfLiteral === undefined) throw error("RDF statement misses object");
	return {on: "inside", attributes: {about: about, ...property, ...content}};
}

/**
 * Key /tikz/rdf engine/statement(keys): a statement (40-47): the keys of the statement in a group of their own, after
 * every statement; it starts a container (\tikz@rdf@init@container, 247-253) and makes a member as they say, and its
 * statement goes out of the group: the object gets the scope content, or the statement goes in the object.
 */
/** @spec Key /tikz/rdf engine/statement */
Keys.define("/tikz/rdf engine/statement", function (c, v: KeyArg<AST.KeyList>) {
	/** @branch Key /tikz/rdf engine/statement[run] */
	var t = withReadValue(c, v, function (keys) {
		return c.group(function () {
			var env = c.env;
			env.startKeys("statement");
			Keys.styledOptions(c, [Keys.styleTry("every statement")], List.empty, "/tikz/rdf engine/");
			Keys.keys(c, keys, "/tikz/rdf engine/statements/");
			if (env.rdfContainer === true) {
				/** @branch Key /tikz/rdf engine/statement[if Λ.rdfContainer] */
				c.containers.set(containerKey(subjectOf(c)), 0);
			}
			if (env.rdfMember === true) {
				/** @branch Key /tikz/rdf engine/statement[if Λ.rdfMember] */
				member(c);
			}
			return triple(c);
		});
	});
	var env = c.env;
	if (t.on === "object") {
		/** @branch Key /tikz/rdf engine/statement[if t.on = object] */
		env.rdfContent = t.attributes;
	} else {
		/** @branch Key /tikz/rdf engine/statement[else of if t.on = object] */
		env.rdfTriples = [...(env.rdfTriples ?? []), t.attributes];
	}
});

// ---- the other keys of the engine (tikzlibraryrdf.code.tex 24-59)

// (the prefixes are written expanded: \pgfsys@rdf@prefix keeps the text, which the driver writes expanded)
Keys.define("/tikz/rdf engine/prefix", function (c, v: KeyArg<AST.Text>) {
	c.env.rdfPrefixes = [...(c.env.rdfPrefixes ?? []), Read.name(c, v)];
});

/**
 * Key /tikz/rdf engine/get scope curie(m): m gets the CURIE of the object (49-55): the next id of its id name, which is
 * @rdf when the object has none.
 */
/** @spec Key /tikz/rdf engine/get scope curie */
Keys.define("/tikz/rdf engine/get scope curie", function (c, v: KeyArg<AST.Text>) {
	/** @branch Key /tikz/rdf engine/get scope curie[run] */
	if (c.env.idName === "") {
		/** @branch Key /tikz/rdf engine/get scope curie[if Λ.idName = ""] */
		c.env.idName = "@rdf";
	}
	var name = c.env.idName;
	withReadValue(c, v, (m) => curieText(c, m.text, c.ids.refNext(name)));
});
Keys.define("/tikz/rdf engine/get new resource curie", function (c, v: KeyArg<AST.Text>) {
	withReadValue(c, v, (m) => curieText(c, m.text, c.ids.fresh()));
});

/**
 * Key /tikz/rdf engine on: the key rdf engine, whose value, a key list, goes to the pre options of the object to come
 * (Λ.rdfPre; 24-30). It is a code of the key table, as TikZ defines it.
 */
/** @spec Key /tikz/rdf engine on */
Keys.define("/tikz/rdf engine on", function (c) {
	Keys.setNativeCode(c, "/tikz/rdf engine", function (s) {
		s.env.rdfPre = [...s.env.rdfPre, Keys.currentText(s)];
	});
});

// ---- the attributes of the objects (tikzlibraryrdf.code.tex 12-30, 204-240, 279-287)

/**
 * RdfaOrder(m): the RDFa attributes m in the order in which the driver of SVG writes them (RDFA_ORDER), whatever the
 * order in which they were made.
 */
/** @spec RdfaOrder */
function rdfaOrder(m: RdfAttributes): TargetAttribute[] {
	return RDFA_ORDER.flatMap((name) => {
		var value = m[name];
		return value === undefined ? [] : [{name, value}];
	});
}

/** What the target of a statement gets: its attributes, on the object part. */
function statementOf(attributes: RdfAttributes): TargetSpecs {
	var specs = new TargetSpecs();
	specs.attribute("object", rdfaOrder(attributes));
	return specs;
}

/**
 * RdfHook(specs): the pre options of the RDF engine (\tikz@do@rdf@pre@options and the id hook of the RDF engine,
 * 12-30, 279-287): the key lists of Λ.rdfPre, under /tikz/rdf engine/, in the object; the object gets the attributes
 * of the scope content of the last statement that gave them and the prefixes (\pgfrdfprefix: separated by spaces,
 * pgfsys-common-svg.def 1565-1570), and the other statements go in it, each an empty target with its attributes
 * (\tikz@rdf@make@normal@triple and \tikz@rdf@make@literal@triple, 204-240).
 */
/** @spec RdfHook */
function rdfHook(context: DrawingContext, specs: TargetSpecs): (() => void) | undefined {
	/** @branch RdfHook[run] */
	var env = context.env;
	var pre = env.rdfPre;
	if (pre.length === 0) {
		/** @branch RdfHook[if Λ.rdfPre = []] */
		return undefined;
	}
	env.rdfPre = [];
	env.startKeys("rdf");
	for (const span of pre) Keys.keys(context, Code.read(Code.keylistRule, span), "/tikz/rdf engine/");
	var m: RdfAttributes = env.rdfContent ?? {};
	var prefixes = env.rdfPrefixes ?? [];
	if (prefixes.length > 0) {
		/** @branch RdfHook[if Λ.rdfPrefixes ≠ []] */
		m = {...m, prefix: {kind: "text", text: prefixes.join(" ")}};
	}
	specs.attribute("object", rdfaOrder(m));
	var triples = env.rdfTriples ?? [];
	return function () {
		for (const t of triples) openTarget(context, {id: undefined, part: "object", specs: statementOf(t)}, () => {});
	};
}
addPreOptionHook(rdfHook);
