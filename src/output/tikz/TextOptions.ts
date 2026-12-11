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
 * The parse options with which TikZJax reads a text of a node (TextOptions; section 19, Typeset): TikZJax's own, so
 * that the reading of a text, which happens while MathJax reads the math around it, and the postFilters of the TeX
 * input on it, leave the parse options of the math as they are. They have the tables of the TeX input jax (its
 * ParserConfiguration: the macros of the page are there), and share the options and the tags of the math (a \ref in a
 * text finds the labels of the page) and the data of its packages, which textmacros uses for its text mode (section 39,
 * policy-textmacros). One TextOptions for each depth of the texts in the texts (a picture in a text).
 */

import ParseOptions from "@mathjax/src/js/input/tex/ParseOptions.js";
import TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import {NoTags, TagsFactory} from "@mathjax/src/js/input/tex/Tags.js";
import type {ParserConfiguration} from "@mathjax/src/js/input/tex/Configuration.js";
import type {TeX} from "@mathjax/src/js/input/tex.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {MathDocument} from "@mathjax/src/js/core/MathDocument.js";
import {illegalState} from "../../core/tikz/TikzError.js";
import type {MathItemClass} from "./MathJaxClasses.js";

type TexJax = TeX<unknown, unknown, unknown>;
type Document = MathDocument<unknown, unknown, unknown>;

/** The parse options of TikZJax for the texts of a TeX input jax: its jax and configuration, and one for each depth. */
interface JaxTexts {
	readonly jax: TexJax;
	readonly configuration: ParserConfiguration;
	readonly pool: TextOptions[];
	depth: number;
}

// the TeX input jax of the parse options of a math (the config method of tikz notes it: the jax has its parse options
// when the config methods run, tex.ts; its ParserConfiguration is protected): one for each jax, as a page has several
// documents
const jaxTexts = new WeakMap<ParseOptions, JaxTexts>();

/** The config method of tikz: the TeX input jax and its configuration, for the texts of its maths. */
export function noteJax(configuration: ParserConfiguration, jax: TexJax): void {
	if (!jaxTexts.has(jax.parseOptions)) {
		jaxTexts.set(jax.parseOptions, {jax: jax, configuration: configuration, pool: [], depth: 0});
	}
}

/**
 * f with the TextOptions of the next depth for a text of a node read in the math whose parse options are page, in the
 * document: it starts a new reading (no parser, no root, no lists of nodes), and the depth is given back after f, also
 * when f stops with an error.
 */
export function withTextOptions<T>(page: ParseOptions, document: Document, f: (options: TextOptions) => T): T {
	const texts = jaxTexts.get(page);
	if (texts === undefined) {
		throw illegalState("a text of a node is read in a math of a TeX input jax without tikz");
	}
	const options = (texts.pool[texts.depth] ??= new TextOptions(texts.jax, texts.configuration));
	options.start(page, document);
	texts.depth++;
	try {
		return f(options);
	} finally {
		texts.depth--;
	}
}

/** The parse options of TikZJax for a text of a node (see above). */
export class TextOptions extends ParseOptions {
	private document: Document | undefined = undefined;

	// the tags that clear resets (start)
	private readonly clearedTags = TagsFactory.getDefault();

	// the parse options of the text mode of this TextOptions (withTextOptionsFor), made once
	private textModeOptions: ParseOptions | undefined = undefined;

	constructor(
		private readonly jax: TexJax,
		configuration: ParserConfiguration
	) {
		super(configuration, []);
	}

	/**
	 * A new reading of a text in the math of the parse options page: the options, the tags and the data of the packages
	 * of the math, and the math item of the text, an inline math of the document (the
	 * postFilters give its display to the text: setInherited of FilterUtil; TikZ sets a text of a node in an \hbox).
	 * The fields of a reading are cleared by clear of ParseOptions.
	 */
	start(page: ParseOptions, document: Document): void {
		this.document = document;
		this.options = page.options;
		// (clear resets the tags too, which are those of the math being read after it: its own tags while it clears)
		this.tags = this.clearedTags;
		this.clear();
		this.tags = page.tags;
		this.nodeFactory.setMmlFactory(this.jax.mmlFactory);
		this.mathItem = new (document.options.MathItem as MathItemClass)("", this.jax, false);
		// (the data of the packages of the math, in a map of the reading's own: the record of textmacros in it is that of
		// the reading, withTextOptionsFor; the data of each package is that of the math)
		this.packageData = new Map(page.packageData);
	}

	/**
	 * WithTextOptionsFor (section 19, Typeset; docs/tikz_architecture.html, the one exception to the public API of
	 * MathJax): f with the parse options of the text mode of textmacros for this reading of a text, read by the readers
	 * that TikZJax and MathJax make in it at any depth (ParseArg, ParseTextArg, the \ref of the text mode).
	 *
	 * The text mode of MathJax 4.1.3 has no public entry for a reading of its own: textmacros keeps the parse options of
	 * its text mode, and the parser of the math that reads its math, in its record of the data of the packages
	 * (packageData.get("textmacros"): textConf, jax, parseOptions, texParser), which MathJax's internalMath reads and
	 * writes for each text. So this procedure, and no other, reads that record: it puts in the reading's own map of the
	 * data of the packages (start) a record of the reading's own, with the parse options of the text mode of this
	 * TextOptions (made once from the ParserConfiguration textConf of the record, as textmacros makes its own), and as
	 * the parser of the math a new parser of these parse options (TikZJax makes it here, with MathJax's public
	 * constructor; MathJax's internalMath notes the parser of the math that reads a \text there). The math of the text then has the options of the math and the labels of the page (the tags), and
	 * the lists of the nodes of this reading; the record of the math around it is not written. It is replaced when
	 * MathJax offers a public entry for it.
	 */
	withTextOptionsFor<T>(f: (text: ParseOptions) => T): T {
		var record = this.packageData.get("textmacros") as {textConf: ParserConfiguration; jax: TexJax};
		var text = (this.textModeOptions ??= new ParseOptions(record.textConf, []));
		// (the text mode has tags of its own, which its clear resets: the parsers of the text read the tags of the math
		// through its parser, TextParser.tags, which keep the numbers and the labels of the page)
		if (text.tags === undefined) {
			const tags = new NoTags();
			tags.configuration = text;
			text.tags = tags;
		}
		text.options = this.options;
		text.packageData = this.packageData;
		text.nodeFactory.setMmlFactory(this.jax.mmlFactory);
		text.clear();
		// (the parser of the math of the text mode, made here: a new parser of these parse options, in the record of the
		// reading, where MathJax's internalMath notes the parser of the math of its own \text)
		this.packageData.set("textmacros", {...record, parseOptions: text, texParser: new TexParser("", {}, this)});
		return f(text);
	}

	/**
	 * The postFilters of the TeX input jax on the MathML m of the text, its root (as the TeX input sets the root before
	 * them: tex.ts compile), with the math item of the text (Typeset 3.).
	 */
	filter(m: MmlNode): void {
		if (this.document === undefined) {
			throw illegalState("a text of a node is filtered before it is read");
		}
		this.root = m;
		this.jax.postFilters.execute({math: this.mathItem, document: this.document, data: this});
	}
}
