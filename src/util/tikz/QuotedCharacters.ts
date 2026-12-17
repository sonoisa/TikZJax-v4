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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/graphs/tikzlibrarygraphs.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Jannis Pohlmann
 *    (tikzlibrarygraphs.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the names of the special characters in the names of the quoted
 *    nodes of graphs, as a table by the characters.
 *  This is a modified version and is not the original PGF/TikZ.
 */

/**
 * The names of the special characters (the characters 33 to 126 that are not digits or letters) in the name of a
 * quoted node of \graph (CharName of the specification), with the spellings of PGF (\tikz@lib@prepare@active,
 * tikzlibrarygraphs.code.tex 584-644).
 */
export const QUOTED_CHARACTER_NAMES = {
	"!": "EXCLAMATION MARK",
	'"': "QUOTATION MARK",
	"#": "NUMBER SIGN",
	"$": "DOLLAR SIGN",
	"%": "PERCENT SIGN",
	"&": "AMPERSAND",
	"'": "APOSTROPHE",
	"(": "LEFT PARENTHESIS",
	")": "RIGHT PARENTHESIS",
	"*": "ASTERISK",
	"+": "PLUS SIGN",
	",": "COMMA",
	"-": "HYPHEN MINUS",
	".": "FULL STOP",
	"/": "SOLIDUS",
	":": "COLON",
	";": "SEMINCOLON",
	"<": "LESS THAN SIGN",
	"=": "EQUALS SIGN",
	">": "GREATER THAN SIGN",
	"?": "QUESTION MARK",
	"@": "COMMERCIAL AT",
	"[": "LEFT SQUARE BRACKET",
	"\\": "REVERSE SOLIDUS",
	"]": "RIGHT SQUARE BRACKET",
	"^": "CIRCUMFLEX ACCENT",
	"_": "LOW LINE",
	"`": "GRAVE ACCENT",
	"{": "LEFT CURLY BRACE",
	"|": "VERTICAL LINE",
	"}": "RIGHT CURLY BRACE",
	"~": "TILDE"
} as const;

/** A special character in the name of a quoted node. */
export type QuotedCharacter = keyof typeof QUOTED_CHARACTER_NAMES;
