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
 * The classes of MathJax that TikZJax needs when it runs: the output jax and the base of the wrappers of each output,
 * the parser of the text mode of textmacros, and the utilities of newcommand. TikZJax takes them from the setup of
 * MathJax and does not import them as values, so the component has no copy of them (a copy would be another class, of which no value of MathJax is an
 * instance, and the parser of textmacros is not there yet when the component runs with input/tex-base). The component
 * reads them from the library of MathJax when they are needed (an output that the menu loads later, and textmacros that
 * the component loads, have them then); a setup by imports gives the classes that it imports (ImportedClasses.ts).
 * TikzHandler gives them (section 39, policy-textmacros).
 */

import TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import type {TextParser} from "@mathjax/src/js/input/tex/textmacros/TextParser.js";
import type {NewcommandUtil} from "@mathjax/src/js/input/tex/newcommand/NewcommandUtil.js";
import type {CHTML} from "@mathjax/src/js/output/chtml.js";
import type {SVG} from "@mathjax/src/js/output/svg.js";
import type {ChtmlWrapper} from "@mathjax/src/js/output/chtml/Wrapper.js";
import type {SvgWrapper} from "@mathjax/src/js/output/svg/Wrapper.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {EnvList} from "@mathjax/src/js/input/tex/StackItem.js";
import type {MathItem} from "@mathjax/src/js/core/MathItem.js";

/**
 * The class of the math items of a document (its option MathItem, which MathJax's options type as any): a math item
 * made from a math, an input jax (or none) and whether it is displayed, and its start, as MathJax's own code makes one
 * (a11y/semantic-enrich.ts 195).
 */
export type MathItemClass = new (
	math: string,
	jax: unknown,
	display: boolean,
	start?: unknown
) => MathItem<unknown, unknown, unknown>;

/** The classes of MathJax that TikZJax needs, each undefined while its part of MathJax is not loaded. */
export interface MathJaxClasses {
	chtml(): {jax: typeof CHTML; wrapper: typeof ChtmlWrapper} | undefined;
	svg(): {jax: typeof SVG; wrapper: typeof SvgWrapper} | undefined;
	textParser(): typeof TextParser | undefined;
	// the utilities of the package newcommand, there once the package is loaded (MathJaxEdef: an indexed variable of
	// \tikzmath of the page, a macro of the user that addMacro adds)
	newcommandUtil(): typeof NewcommandUtil | undefined;
}

// the classes of the setup of MathJax, which TikzHandler gives (none before it: a MathJax without TikzHandler draws no
// picture, section 37)
let given: MathJaxClasses = {
	chtml: () => undefined,
	svg: () => undefined,
	textParser: () => undefined,
	newcommandUtil: () => undefined
};

/** The classes of the setup of MathJax are these (TikzHandler). */
export function useClasses(classes: MathJaxClasses): void {
	given = classes;
}

/** The classes of the setup of MathJax. */
export function mathjaxClasses(): MathJaxClasses {
	return given;
}

/**
 * What a reader of a text reading (the text of a node or the group of a print), of the text mode or of a math, does
 * (Typeset.ts, Typeset, ReadGroup, BodyArgument and TextMath): at the start of its input (a reader of a math gives what it does at the end of its math too: MathReading),
 * at its end (while it still reads: true where it has given the reader more input, which the reader reads on in the same
 * state), and, in the text mode, for a text argument that a command reads by the public readers of MathJax (ParseArg,
 * ParseTextArg): the node of the text of the node, or undefined to read the argument as MathJax does.
 */
export interface TextReaderHooks {
	start(reader: TexParser, math?: MathReading): void;
	end(reader: TexParser): boolean;
	textArgument(reader: TextParser, env: EnvList): MmlNode | undefined;
}

// the hooks of the readers of the text readings (Typeset.ts gives them), and their classes for each class of the
// parser of the text mode
let readerHooks: TextReaderHooks | undefined = undefined;
const readerClasses = new WeakMap<typeof TextParser, typeof TextParser>();

/** The readers of the text readings (texts of nodes, groups of prints) read with these hooks (Typeset.ts). */
export function useTextReaderHooks(hooks: TextReaderHooks): void {
	readerHooks = hooks;
}

/**
 * The class of the readers of the text mode of the text readings (texts of nodes, groups of prints), undefined while
 * textmacros is not loaded:
 * TikZJax's own subclass of the parser of the text mode of textmacros of the setup (NodeTextReader), which reads as
 * that parser, with the steps of TextReaderHooks at the start and the end of its input (where the end gives more input,
 * the reader reads it on with the loop of the parser of the TeX input, in its state, as TextMathReader does: the parser
 * of the text mode starts that loop with a text of its own, which would empty what the reader has made), and for a text
 * argument.
 */
export function textReaderClass(): typeof TextParser | undefined {
	const base = given.textParser();
	if (base === undefined) {
		return undefined;
	}
	const known = readerClasses.get(base);
	if (known !== undefined) {
		return known;
	}
	class NodeTextReader extends base {
		override Parse(): void {
			readerHooks?.start(this);
			super.Parse();
			while (readerHooks?.end(this) === true) {
				TexParser.prototype.Parse.call(this);
			}
		}

		override ParseArg(name: string): MmlNode {
			return readerHooks?.textArgument(this, {}) ?? super.ParseArg(name);
		}

		override ParseTextArg(name: string, env: EnvList): MmlNode {
			return readerHooks?.textArgument(this, env) ?? super.ParseTextArg(name, env);
		}
	}
	readerClasses.set(base, NodeTextReader);
	return NodeTextReader;
}

/**
 * The reader of a math of a text reading (the text of a node or the group of a print: Typeset.ts, TextMath, ReadGroup
 * and BodyArgument): TikZJax's own subclass of the
 * parser of the TeX input (the one of the library of MathJax, which textmacros extends too), which reads as that parser,
 * with the steps of TextReaderHooks at the start and the end of its input, as NodeTextReader (textReaderClass).
 */
export class TextMathReader extends TexParser implements MathReading {
	override Parse(): void {
		readerHooks?.start(this, this);
		super.Parse();
		while (readerHooks?.end(this) === true) {
			super.Parse();
		}
	}

	endBefore(at: number): void {
		this.string = this.string.slice(0, at);
	}
}

/**
 * What a reader of a math of a text reading does where it reads the end of its math (Typeset.ts, MathEnd of TextMath):
 * its input ends before the place at of the end, and the reader stays past the end, as it read it, so that its loop
 * ends there, and the data-latex of the math, which MathJax takes from its input, has no code of the end.
 */
export interface MathReading {
	endBefore(at: number): void;
}

/** Whether a parser of the TeX input is one of the text mode of textmacros. */
export function isTextParser(parser: TexParser): parser is TextParser {
	const textParser = given.textParser();
	return textParser !== undefined && parser instanceof textParser;
}
