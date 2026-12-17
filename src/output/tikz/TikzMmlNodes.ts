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
 * The MathML nodes of TikZ: the nodes that the TeX input jax puts in the MathML tree for a picture (tikz) and for a
 * command outside of the pictures (tikz-setup). Pictures carry their evaluated drawing,
 * and the MathML nodes of the node texts as their children.
 */

import {AbstractMmlNode, TEXCLASS} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {MmlFactory} from "@mathjax/src/js/core/MmlTree/MmlFactory.js";
import type {PropertyList} from "@mathjax/src/js/core/Tree/Node.js";
import {encodePicture, decodePicture} from "./PictureData.js";
import type {TikzResult} from "./Shapes.js";
import type {TikzCommand} from "../../input/tikz/TikzNodes.js";

// MathJax copies its node properties when copying a tree. A symbol is local to this module and stays out of MathML.
const commandAst = Symbol("TikZ command");
type CompileProperties = PropertyList & {[commandAst]?: WeakRef<TikzCommand>};

/** The base of the tikz nodes: a TikZ command, and the MathML nodes of its node texts as the children. */
export abstract class TikzMmlNode extends AbstractMmlNode {
	static override defaults = AbstractMmlNode.defaults;

	private get compileProperties(): CompileProperties {
		return this.properties;
	}
	private decoded?: {source: string; children: number; result: TikzResult | undefined};
	constructor(mmlFactory: MmlFactory, properties: PropertyList = {}, textMmls: MmlNode[] = []) {
		super(mmlFactory, properties, textMmls);
		this.texClass = TEXCLASS.ORD;
	}

	/** The compile owns the AST; keeping a detached drawing or a JS copy does not extend that lifetime. */
	hold(command: TikzCommand): void {
		this.compileProperties[commandAst] = new WeakRef(command);
	}

	setPicture(result: TikzResult, texts: MmlNode[]): void {
		this.attributes.set("data-tikz-result", encodePicture(result));
		this.setChildren(texts);
	}

	get picture(): TikzResult | undefined {
		const source = this.attributes.getExplicit("data-tikz-result");
		if (typeof source !== "string") return undefined;
		const children = this.childNodes.length;
		if (this.decoded?.source !== source || this.decoded.children !== children) {
			this.decoded = {source, children, result: decodePicture(source, children)};
		}
		return this.decoded.result;
	}

	// Each node text is an independent formula, like a cell of mtable.
	// Without this, the TeX classes of the nodes in the texts are not computed,
	// and so the spacing around operators is lost.
	// (MathJax itself passes null as the previous node of the first one, which the types of these methods do not include:
	// MmlMtable.setTeXclass, MmlNodes/mtable.ts)
	override setTeXclass(prev: MmlNode): MmlNode {
		this.getPrevClass(prev);
		for (const child of this.childNodes) {
			child.setTeXclass(null as unknown as MmlNode);
		}
		return this;
	}

	// The texts are typeset as in a \hbox: the display style and the script level of the surrounding math
	// are not inherited (their sizes were measured so).
	protected override setChildInheritedAttributes(
		attributes: {[name: string]: [string, unknown]},
		display: boolean,
		level: number,
		prime: boolean
	): void {
		for (const child of this.childNodes) {
			child.setInheritedAttributes({}, false, 0, false);
		}
	}

	/** The AST while its compile is live. Reconstructed MathML has no JavaScript reference. */
	get command(): TikzCommand | undefined {
		return this.compileProperties[commandAst]?.deref();
	}

	override toString(): string {
		return this.kind + "(" + this.command + ")";
	}

	/** The id of the command (undefined if the attribute is missing). */
	get cmdId(): string | undefined {
		const id = this.attributes.get("data-cmd-id");
		return typeof id === "string" ? id : undefined;
	}
}

/** The node of a picture (\tikz or tikzpicture). */
export class TikzMml extends TikzMmlNode {
	static override defaults = {...TikzMmlNode.defaults, "data-tikz-result": ""};

	constructor(mmlFactory: MmlFactory, properties?: PropertyList, textMmls?: MmlNode[]) {
		super(mmlFactory, properties, textMmls);
	}

	override get kind(): string {
		return "tikz";
	}
}

/**
 * The node of a command outside of the pictures (\tikzset, \tikzstyle, \usetikzlibrary, ...). It draws nothing itself:
 * what the output of the command makes is put after it (CommandNode).
 */
export class TikzSetupMml extends TikzMmlNode {
	static override defaults = TikzMmlNode.defaults;

	constructor(mmlFactory: MmlFactory, properties?: PropertyList, textMmls?: MmlNode[]) {
		super(mmlFactory, properties, textMmls);
		// (the node of a command of the page (\tikzset, \def …) draws nothing and is no atom of the math: the spaces around the
		// atoms are as without it, as MathJax's \def leaves none: $(\def\q{1}-b)$ is $(-b)$, $a\def\q{1}+b$ is $a+b$)
		this.texClass = TEXCLASS.NONE;
	}

	// (the class of the atom before it goes on to the atom after it)
	override setTeXclass(prev: MmlNode): MmlNode {
		return prev;
	}

	override get kind(): string {
		return "tikz-setup";
	}
}
