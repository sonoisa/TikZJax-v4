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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibrarydecorations.text.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Mark Wibrow
 *    (tikzlibrarydecorations.text.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the keys of text effects along path, the characters of its
 *    text with their numbers, and the node of a character, measured and drawn, written over the AST of TikzParser;
 *    the character command, the styles of characters and the replacements of characters.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The decoration text effects along path of the evaluation (Part II of docs/tikz_language_specification.html, section
// 32): its keys, the characters of its text and the node of each character. A library of eval/lib/, the last layer of
// the evaluation; the decoration itself, which places the characters along the path, is in Decorations.ts.

import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST} from "../../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../../input/tikz/TikzParser.js";
import type {EffectsCharacter} from "../../../../input/tikz/TikzNodes.js";
import {Geometry} from "../../../../util/tikz/Geometry.js";
import type {Transform} from "../../../../util/tikz/Geometry.js";
import {TikzUtil, UserText} from "../../../../util/tikz/TikzUtil.js";
import {Env, Code, fieldOf} from "../../Env.js";
import {decorationCode} from "../Decorating.js";
import type {EnvField, KeyArg} from "../../Env.js";
import type {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import type {KeyEffectOf} from "../../Keys.js";
import {Made, setCharacterNumber} from "../../Macros.js";
import {Read, readAngle, withReadValue} from "../../Read.js";
import type {TextEffects} from "../../Decorations.js";
import type {NodePlace} from "../Nodes.js";
import {augment} from "../Kinds.js";
import {scanAt} from "../Coordinates.js";
import {pathStatement} from "../PathUses.js";
import {decorationTextLatex, madeContent, node, nodeAt, nodeText, optionsItem, textPart} from "../Nodes.js";
import type {DecorationLatex} from "../Nodes.js";

declare module "../../../../input/tikz/TikzNodes.js" {
	namespace AST {
		// TextEffectsText(t): the text t of text effects along path, its characters measured, for the decoration
		interface Tokens {
			textEffects(context: DrawingContext): TextEffects;
		}
	}
}

/** The keys that name the macros of the numbers of a character (tikzlibrarydecorations.text.code.tex 97-108). */
const CHARACTER_NUMBERS = [
	"character count",
	"character total",
	"letter count",
	"letter total",
	"word count",
	"word total"
] as const;
type CharacterNumber = (typeof CHARACTER_NUMBERS)[number];

/** The fields of text effects along path (section 32). */
interface TextEffectsEnvFields {
	// path from text (.is if) and its angle (.store in, read where the path is made)
	tePathFromText: boolean;
	tePathFromTextAngle: KeyArg<AST.Expr>;
	// scale text to path and fit text to path (.is if)
	teScale: boolean;
	teFit: boolean;
	// repeat text (.store in, read where the decoration starts) and the word separator (as written; space: a space)
	teRepeat: KeyArg<AST.Expr>;
	teWordSep: KeyArg<AST.Tokens>;
	// reverse text and group letters, in the order written (\tikz@lib@dec@te@transformtext)
	teTransforms: ("reverse" | "group")[];
	// the macros of the numbers of the characters, by the keys that name them (none: no macro)
	teNumbers: Partial<Record<CharacterNumber, KeyArg<AST.Text>>>;
	// the character command (as written; empty: none), whose argument is the text of the node of each character
	teCharCommand: KeyArg<AST.Tokens>;
	// the styles of the characters, by CharacterKey (as written, used where the character is styled: the style
	// character {<character>} of TikZ)
	teStyles: ReadonlyMap<UserText, AST.Text<UserText>>;
	// the codes that replace the characters, by CharacterKey (as written, run where the character is drawn)
	teReplace: ReadonlyMap<UserText, AST.Text<UserText>>;
}

declare module "../../Env.js" {
	interface Env extends TextEffectsEnvFields {}
}

Env.initializers.push(function (env) {
	// (tikzlibrarydecorations.text.code.tex 89-92, 97-108, 118-125, 126-134, 137-148; no style and no replacement of a
	// character at first: 686-702)
	var effects: TextEffectsEnvFields = {
		tePathFromText: false,
		tePathFromTextAngle: Code.xFull("0"),
		teScale: false,
		teFit: false,
		teRepeat: Code.xFull("0"),
		teWordSep: Code.tokens("space"),
		teTransforms: [],
		teNumbers: {},
		teCharCommand: Code.tokens(""),
		teStyles: new Map(),
		teReplace: new Map()
	};
	Object.assign(env, effects);
});

// (text effects uses its keys under their path, which a .cd in them does not change after it: TikZ's \pgfkeysalso
// with /.cd lets the path go on, an unnatural behavior that TikZJax does not copy (tikzlibrarydecorations.text.code.tex
// 154); a key of /tikz/ after it is the same key, through the unknown keys below)
Keys.define("/tikz/text effects", function (c, v) {
	withReadValue(c, v, (keys) => Keys.keys(c, keys, "/pgf/decoration/text effects/"));
});
// (an unknown key of /pgf/decoration/text effects/ is the key of /tikz/, with the unknown keys of /tikz/, its argument
// given as the value of an item, \pgfkeysalso{/tikz/n={#1}}: 87-88)
Keys.defineUnknown("/pgf/decoration/text effects", function (c, n) {
	return function (V) {
		Keys.passOn(c, V, ["/tikz/" + n]);
	};
});
Keys.define("/pgf/decoration/text effects/path from text", function (c, v) {
	c.env.tePathFromText = Read.bool(c, v);
});
Keys.define("/pgf/decoration/text effects/path from text angle", function (c, v) {
	c.env.tePathFromTextAngle = v;
});
Keys.define("/pgf/decoration/text effects/scale text to path", function (c, v) {
	c.env.teScale = Read.bool(c, v);
});
Keys.define("/pgf/decoration/text effects/fit text to path", function (c, v) {
	c.env.teFit = Read.bool(c, v);
});
Keys.define("/pgf/decoration/text effects/repeat text", function (c, v) {
	c.env.teRepeat = v;
});
Keys.define("/pgf/decoration/text effects/word separator", function (c, v) {
	c.env.teWordSep = v;
});
Keys.define("/pgf/decoration/text effects/reverse text", function (c) {
	c.env.teTransforms = [...c.env.teTransforms, "reverse"];
});
Keys.define("/pgf/decoration/text effects/group letters", function (c) {
	c.env.teTransforms = [...c.env.teTransforms, "group"];
});
CHARACTER_NUMBERS.forEach(function (k) {
	Keys.define(`/pgf/decoration/text effects/${k}`, function (c, v) {
		c.env.teNumbers = {...c.env.teNumbers, [k]: v};
	});
});
Keys.define("/pgf/decoration/text effects/character command", function (c, v) {
	c.env.teCharCommand = v;
});
// (the tables of the characters: each character before with gets the part after with, as written, and a later value
// for the same character replaces it; the styles, read where the character is styled, as TikZ defines the style
// character {<character>} (tikzlibrarydecorations.text.code.tex 110, 686-691), and the code that replaces the
// character (143, 697-702))
var characterTableKey = function (
	name: EnvField<"teStyles" | "teReplace">
): KeyEffectOf<"/pgf/decoration/text effects/style characters" | "/pgf/decoration/text effects/replace characters"> {
	var field = fieldOf(name);
	return function (c, v) {
		withReadValue(c, v, function (x) {
			var table = new Map(c.env[field]);
			x.characters.foreach(function (ch) {
				table.set(characterKey([ch]), x.effect);
			});
			c.env[field] = table;
		});
	};
};
Keys.define("/pgf/decoration/text effects/style characters", characterTableKey("teStyles"));
Keys.define("/pgf/decoration/text effects/replace characters", characterTableKey("teReplace"));

/**
 * CharacterKey(parts): what tells a character from the others, as TikZ compares the tokens of the characters (\ifx with
 * the word separator: tikzlibrarydecorations.text.code.tex 198, 433; \meaning for style characters and replace
 * characters: 686-702): a space for a space, else its text as written, without white space at its ends (the texts of
 * the characters that group letters joins, joined).
 */
/** @spec CharacterKey */
function characterKey(parts: EffectsCharacter[]): UserText {
	if (parts.length === 1 && parts[0].space) {
		return UserText.constant(" ");
	}
	return TikzUtil.trim(parts.map(AST.writtenTextOf).reduce((a, b) => TikzUtil.joinTeX(a, b)));
}

/**
 * A character of the text of text effects along path, with its numbers (tikzlibrarydecorations.text.code.tex
 * 179-232): the characters of <effects-text> that it is made of (several when group letters joins them); whether it is
 * the word separator; its number and the number of the characters; its
 * number in its word and the number of the letters of its word (0 for a separator); the number of its word (that of
 * the word before it for a separator) and the number of the words; whether it is the last letter of its word.
 */
interface Character {
	parts: EffectsCharacter[];
	separator: boolean;
	character: number;
	characters: number;
	letter: number;
	letters: number;
	word: number;
	words: number;
	last: boolean;
}

augment(AST.Tokens, {
	/**
	 * TextEffectsText(t) (tikzlibrarydecorations.text.code.tex 169-244, 619-647): the characters of the text as
	 * written (<effects-text>), changed by reverse text and group letters in the order written, numbered
	 * (NumberCharacters), each with the width of its node (CharacterNode measured) and the drawing of its node; path
	 * from text makes the line from a point in the direction of its angle, as long as the text.
	 */
	/** @spec TextEffectsText */
	textEffects: function (context) {
		/** @branch TextEffectsText[run] */
		var env = context.env;
		var separator = withReadValue(context, env.teWordSep, (t) => TikzUtil.trim(t.writtenText()));
		// (the characters that separate the words: the spaces for space, else the characters written as the separator,
		// told by CharacterKey)
		var key = separator === "space" ? UserText.constant(" ") : separator;
		var sep: Separates = function (x) {
			return characterKey([x]) === key;
		};
		// (the characters of the text as written: <effects-text>)
		var texts = Code.read(TikzParser.effectsText, this.span)
			.toArray()
			.map((x) => [x]);
		env.teTransforms.forEach(function (x) {
			texts = x === "reverse" ? texts.slice().reverse() : groupLetters(texts, sep);
		});
		var latex = decorationTextLatex(this.span);
		var characters = numberCharacters(texts, sep).map(function (ch) {
			// (a character that replace characters names is the code that replaces it, as wide as what it draws, measured
			// with the styles of its width: 480-499; the factor of scale text to path is not given to it)
			const code = env.teReplace.get(characterKey(ch.parts));
			if (code !== undefined) {
				/** @branch TextEffectsText[if c ≠ ⊥] */
				var replaced = context.measured(function () {
					replacementCode(context, ch, "every character width", code, Geometry.identity);
				});
				return {
					width: replaced.x1 - replaced.x0,
					draw: function (T: Transform) {
						replacementCode(context, ch, "every character", code, T);
					}
				};
			} else {
				/** @branch TextEffectsText[else of if c ≠ ⊥] */
				var range = context.measured(function () {
					characterNode(context, ch, "every character width", 1, Geometry.identity, undefined);
				});
				return {
					width: range.x1 - range.x0,
					draw: function (T: Transform, scale: number) {
						characterNode(context, ch, "every character", scale, T, latex);
					}
				};
			}
		});
		var width = characters.reduce((w, c) => w + c.width, 0);
		const angle = env.tePathFromText
			? /** @branch TextEffectsText[if Λ.tePathFromText] */ readAngle(context, env.tePathFromTextAngle)
			: /** @branch TextEffectsText[else of if Λ.tePathFromText] */ undefined;
		return {
			characters: characters,
			repeat: Math.trunc(Read.number(context, env.teRepeat)),
			scale: env.teScale,
			fit: env.teFit,
			lineFrom:
				angle === undefined
					? undefined
					: function (p) {
							return Geometry.add(p, Geometry.polar(angle, width));
						}
		};
	}
});

/**
 * GroupLetters(texts, sep) (tikzlibrarydecorations.text.code.tex 320-346): each run of the characters that are not the
 * word separator sep, one character made of their characters; the separators stay.
 */
function groupLetters(texts: EffectsCharacter[][], sep: Separates): EffectsCharacter[][] {
	var out: EffectsCharacter[][] = [];
	var run: EffectsCharacter[] = [];
	texts.forEach(function (x) {
		if (separates(x, sep)) {
			if (run.length > 0) {
				out.push(run);
			}
			out.push(x);
			run = [];
		} else {
			run = [...run, ...x];
		}
	});
	if (run.length > 0) {
		out.push(run);
	}
	return out;
}

/** Whether a character of <effects-text> separates the words. */
type Separates = (x: EffectsCharacter) => boolean;

/** Whether the character made of the characters parts is a word separator (sep): a single character that separates. */
function separates(parts: EffectsCharacter[], sep: Separates): boolean {
	return parts.length === 1 && sep(parts[0]);
}

/**
 * NumberCharacters(texts, sep) (tikzlibrarydecorations.text.code.tex 182-232): the characters of the texts with their
 * numbers. A run of characters that are not the separator sep is a word; the number of a word grows at its first
 * letter. The number of the letters of a word is that of the manual (pgfmanual-en-library-decorations.tex 1838-1841),
 * which TikZ does not give (section 38, issue-text-effects-names).
 */
/** @spec NumberCharacters */
function numberCharacters(texts: EffectsCharacter[][], sep: Separates): Character[] {
	var word = 0,
		letter = 0;
	var out = texts.map(function (x, i): Character {
		var separator = separates(x, sep);
		if (separator) {
			letter = 0;
		} else {
			word += letter === 0 ? 1 : 0;
			letter++;
		}
		return {
			parts: x,
			separator: separator,
			character: i + 1,
			characters: texts.length,
			letter: letter,
			letters: 0,
			word: word,
			words: 0,
			last: false
		};
	});
	var letters = new Map<number, number>();
	out.forEach(function (c) {
		if (!c.separator) {
			letters.set(c.word, c.letter);
		}
	});
	return out.map(function (c) {
		var n = c.separator ? 0 : letters.get(c.word)!;
		return {...c, letters: n, words: word, last: !c.separator && c.letter === n};
	});
}

/**
 * CharacterStyles(ch) (tikzlibrarydecorations.text.code.tex 432-452): the styles of the character ch by its kind,
 * tried in this order: for the word separator every word separator; for a letter every word, word <m>, every letter,
 * letter <n>, every first letter for the first letter of a word, every last letter for its last letter, and word <m>
 * letter <n> (the names of the manual: TikZ tries every <n> letter and every final letter, which are their other
 * names, section 22).
 */
/** @spec CharacterStyles */
function characterStyles(ch: Character): string[] {
	if (ch.separator) {
		return ["every word separator"];
	}
	var styles = ["every word", "word " + ch.word, "every letter", "letter " + ch.letter];
	if (ch.letter === 1) {
		styles.push("every first letter");
	}
	if (ch.last) {
		styles.push("every last letter");
	}
	return [...styles, "word " + ch.word + " letter " + ch.letter];
}

/**
 * CharacterStyled(ch, base) (tikzlibrarydecorations.text.code.tex 387-452): the styles of the character ch used under
 * /pgf/decoration/text effects/, in the order that TikZ tries them: base (every character, or every character width
 * for its width) and character <n>; the styles that style characters gives the character (Λ.teStyles, as written,
 * read here: the style character {<character>} of TikZ, 431, 686-691); the styles of its kind (CharacterStyles).
 */
/** @spec CharacterStyled */
function characterStyled(context: DrawingContext, ch: Character, base: string): void {
	/** @branch CharacterStyled[run] */
	var path = "/pgf/decoration/text effects/";
	var tries = (names: string[]) => names.map((n) => Keys.styleTry(n));
	Keys.styledOptions(context, tries([base, "character " + ch.character]), List.empty, path);
	var own = context.env.teStyles.get(characterKey(ch.parts));
	if (own !== undefined) {
		/** @branch CharacterStyled[if s ≠ ⊥] */
		Keys.keys(context, Code.read(Code.keylistRule, own.span), path);
	}
	Keys.styledOptions(context, tries(characterStyles(ch)), List.empty, path);
}

/** The place of a node that is only measured: it is made, and not kept (Measured drops it), nor what comes after it. */
const MEASURED: NodePlace = {
	contentBox: (read) => read(),
	accept: (draw) => ({ref: draw(), finish: () => {}}),
	takeAt: scanAt
};

/**
 * CharacterText(ch): the text of the node of the character ch: the texts that its characters are written in
 * (WrittenText), joined as TeX appends their tokens (JoinTeX: group letters, tikzlibrarydecorations.text.code.tex 344;
 * the range of the input for one character); \phantom{\ } for a space of the font (a run of spaces or a control
 * space), which TikZ puts in a box, \hbox{ch}: a box as wide as the space of the font, with no glyph (as TextAlongPath
 * takes \  for a space). With a character command (Λ.teCharCommand, read where the text is read, after the options of
 * the node), the command with that text as its argument, command{text} (\hbox{\charactercommand{\character}}: 469-476).
 */
/** @spec CharacterText */
function characterText(context: DrawingContext, ch: Character): AST.SourceSpan {
	/** @branch CharacterText[run] */
	var first = ch.parts[0].span;
	var text = ch.parts.every((x) => x.blank)
		? UserText.constant("\\phantom{\\ }")
		: ch.parts.map(AST.writtenTextOf).reduce((a, b) => TikzUtil.joinTeX(a, b));
	var command = withReadValue(context, context.env.teCharCommand, (t) => t.writtenText());
	if (TikzUtil.trim(command) === "") {
		/** @branch CharacterText[if m が空] */
		return first.withText(text);
	}
	var braced = TikzUtil.joinTeX(TikzUtil.joinTeX(UserText.constant("{"), text), UserText.constant("}"));
	return first.withText(TikzUtil.joinTeX(command, braced));
}

/**
 * CharacterNumbers(ch): the macros that the keys of the numbers name (Λ.teNumbers), each the number of ch that its key
 * names (tikzlibrarydecorations.text.code.tex 97-108).
 */
/** @spec CharacterNumbers */
function characterNumbers(context: DrawingContext, ch: Character): void {
	const numbers: Record<CharacterNumber, number> = {
		"character count": ch.character,
		"character total": ch.characters,
		"letter count": ch.letter,
		"letter total": ch.letters,
		"word count": ch.word,
		"word total": ch.words
	};
	CHARACTER_NUMBERS.forEach(function (k) {
		var v = context.env.teNumbers[k];
		var name = v === undefined ? "" : withReadValue(context, v, (t) => TikzUtil.trim(t.text));
		if (name !== "") {
			setCharacterNumber(context, name, numbers[k]);
		}
	});
}

/**
 * ReplacementCode(ch, base, code, T) (tikzlibrarydecorations.text.code.tex 480-499): the code that replaces the
 * character ch, run as DecorationCode with the transformation T, the macros of the numbers of ch (CharacterNumbers) and
 * the styles of ch (CharacterStyled(ch, base)), \pgfscope\tikzset{styles} code\endpgfscope. Measured or drawn, the code
 * runs with the register \pgflinewidth (Λ.lw) at the line width of the graphic state that draws it (Λ.lwState), as in
 * the picture where TikZ measures it (\pgfpicture sets both: pgfcorescopes.code.tex 235); the line width of the
 * graphic state is the one of the moment (section 38, issue-text-effects-replacement-width), so that its width is that
 * of what it draws, whether a line width of the decorated path, used after the decoration, has set the register yet.
 */
/** @spec ReplacementCode */
function replacementCode(
	context: DrawingContext,
	ch: Character,
	base: string,
	code: AST.Text<UserText>,
	T: Transform
): void {
	/** @branch ReplacementCode[run] */
	decorationCode(context, code, T, function () {
		context.env.lw = context.env.lwState;
		characterNumbers(context, ch);
		characterStyled(context, ch, base);
	});
}

/**
 * CharacterNode(ch, base, scale, T, latex) (tikzlibrarydecorations.text.code.tex 352-365, 387-476): the node of the
 * character ch, in a group with the transformation T and the macros of the numbers of ch: the statement
 * \node[/pgf/decoration/text effects/.cd, styles, scale=scale]{text}, with the styles of CharacterStyled(ch, base) and
 * the text of ch (characterText). Measured (latex undefined), the node is only made (MEASURED), and its text has no
 * data-latex; else it is drawn, and its text is typeset by latex (DecorationTextLatex), which gives the text as written
 * to the first text with lines.
 */
/** @spec CharacterNode */
function characterNode(
	context: DrawingContext,
	ch: Character,
	base: string,
	scale: number,
	T: Transform,
	latex: DecorationLatex | undefined
): void {
	/** @branch CharacterNode[run] */
	context.group(function () {
		context.env.T = T;
		characterNumbers(context, ch);
		var options = Keys.native("text effects", function (c) {
			characterStyled(c, ch, base);
			Keys.applyKey(c, "/tikz/scale", Made.number(scale));
		});
		var items = [optionsItem(new AST.KeyList(List.fromArray<Option<AST.KeyItemType>>([new Option.Some(options)])))];
		var content = madeContent({
			text: function () {
				var text = characterText(context, ch);
				return textPart(
					context,
					latex === undefined
						? nodeText(context, text, "none")
						: latex(
								(l) => nodeText(context, text, l),
								(b) => b.text !== undefined && b.text.lines.length > 0
							)
				);
			}
		});
		pathStatement(context, function () {
			if (latex === undefined) {
				nodeAt(context, items, content, undefined, false, MEASURED);
			} else {
				node(context, items, content, undefined);
			}
		});
	});
}
