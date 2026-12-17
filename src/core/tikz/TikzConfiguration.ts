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

import {Configuration, ConfigurationHandler} from "@mathjax/src/js/input/tex/Configuration.js";
import type {ParserConfiguration} from "@mathjax/src/js/input/tex/Configuration.js";
import {CommandMap, EnvironmentMap, MacroMap} from "@mathjax/src/js/input/tex/TokenMap.js";
import ParseMethods from "@mathjax/src/js/input/tex/ParseMethods.js";
import TexParser from "@mathjax/src/js/input/tex/TexParser.js";
import type {MmlNode} from "@mathjax/src/js/core/MmlTree/MmlNode.js";
import type {ParseMethod, ParseResult} from "@mathjax/src/js/input/tex/Types.js";
import type {Handler} from "@mathjax/src/js/core/Handler.js";
import type {AbstractMathDocument, MathDocument, MathDocumentConstructor} from "@mathjax/src/js/core/MathDocument.js";
import {STATE} from "@mathjax/src/js/core/MathItem.js";
import type {AbstractMathItem} from "@mathjax/src/js/core/MathItem.js";
import type {OptionList} from "@mathjax/src/js/util/Options.js";
import {HandlerType} from "@mathjax/src/js/input/tex/HandlerTypes.js";

import {asTexError, illegalState, syntaxError} from "./TikzError.js";
import {CommandRecords} from "../../output/tikz/CommandRecords.js";
import {Page} from "../../output/tikz/Page.js";
import type {PageDocument} from "../../output/tikz/Page.js";
import {PlaceChain} from "../../output/tikz/PlaceChain.js";
import {openMeaningText} from "../../output/tikz/MeaningText.js";
import type {MeaningText} from "../../output/tikz/MeaningText.js";
import type {CommandOutput, CommandSite, Env, Font, PageDefinition} from "../../output/tikz/Env.js";
import {macroArguments, pageValue} from "../../output/tikz/Macros.js";
import {EvaluationState} from "../../output/tikz/EvaluationState.js";
import {TikzUtil} from "../../util/tikz/TikzUtil.js";
import {Colors} from "../../util/tikz/Colors.js";
import type {Parser} from "../../fp/Parsers.js";
import {Work} from "../../fp/Work.js";
import type {AST, TikzCommand, TextTikzCommand} from "../../input/tikz/TikzNodes.js";
import {TikzMmlNode, TikzMml, TikzSetupMml} from "../../output/tikz/TikzMmlNodes.js";
import {registerTikz} from "../../output/tikz/Registration.js";
import {useClasses, isTextParser, mathjaxClasses} from "../../output/tikz/MathJaxClasses.js";
import type {MathJaxClasses} from "../../output/tikz/MathJaxClasses.js";
import {readCommand, commandRules, environmentRules, tikzCommands} from "../../input/tikz/TikzParser.js";
import type {DefinitionName} from "../../input/tikz/TikzParser.js";
import {KeyTable} from "../../output/tikz/Repositories.js";
import {Keys} from "../../output/tikz/Keys.js";
import {ColorNames} from "../../output/tikz/ColorNames.js";
import {
	Typesetter,
	TextCommands,
	readingOf,
	colorCommands,
	fontDeclarations,
	textFontCommands,
	usedPackages,
	pictureMacros,
	pictureMacro,
	TIKZ_TEXT_PACKAGE,
	mathjaxReads,
	handedCommand,
	handedToMathjax,
	textLookup
} from "../../output/tikz/Typeset.js";
import {applicableMacroMap} from "../../output/tikz/MathJaxMacroMap.js";
import {tikzPostFilter, stepTo, commandStart, definitionAt, parserInput} from "../../output/tikz/Typeset.js";
import type {FilterData, TextState} from "../../output/tikz/Typeset.js";
import {noteJax} from "../../output/tikz/TextOptions.js";

// (for its side effect too: it adds the evaluation methods to the AST classes)
import {evaluateAtPage, pageContext, textEvaluation} from "../../output/tikz/Evaluation.js";
import {PageNames} from "../../output/tikz/PageNames.js";

/**
 * Reads a TikZ command from the current position of the TeX parser, and makes its MathML node. The command runs where
 * MathJax reads it: in the page state, or in the state of a text reading (the text of a node or the group of a print),
 * with the font of its place (section 19): a command of such a text is a TextTikzCommand (a declaration in it is read
 * by PictureMacros).
 */
function parseTikz(texParser: TexParser, tikzParser: Parser<TextTikzCommand>, input: AST.SourceSpan): MmlNode {
	const result = readCommand(tikzParser, input);
	if (result.kind === "stop") {
		throw syntaxError(result);
	}
	const command = result.value;
	// (the parser goes past the command by the public methods of MathJax, as the input is read as written: its range,
	// which the grammar has settled, may have a \verb with a brace of its own, StepTo)
	stepTo(texParser, parserInput(texParser).end(result.span));
	return commandNode(texParser, command, function (site, state, outer) {
		if (readingOf(texParser) !== undefined) {
			textCommand(texParser, command, site, state);
		} else {
			pageCommand(texParser, outer ?? texParser, command, site, state);
		}
	});
}

/**
 * CommandNode (section 19): the MathML of a TikZ command read where the TeX parser is; run runs the command where
 * MathJax reads it, with its site (its node, and the output of the command: CommandOutput), the state of the text mode
 * there and the parser of the math around a text mode. The node of a picture draws it (TikzMml); that of any other
 * command draws nothing (TikzSetupMml). Each element that the output makes while the command runs (a text is read as a
 * group where the TeX parser is: ReadGroup, a level of the evaluation in a group of the state, Nested; a picture is the
 * node of a command of its own: CommandNode again) is put after the node of the command, in the order they are made,
 * outside the size that the node keeps.
 */
/** @spec CommandNode */
function commandNode(
	texParser: TexParser,
	command: TikzCommand,
	run: (site: CommandSite, state: TextState | undefined, outer: TexParser | undefined) => void
): MmlNode {
	/** @branch CommandNode[run] */
	{
		const mmlKind = command.asPicture() !== undefined ? TikzMml.prototype.kind : TikzSetupMml.prototype.kind;
		// (the record of the command, in the records of the compile of the math being read: a command of the text of a
		// node is read in the compile of the math around it)
		const commandId = CommandRecords.add(mathReading(texParser).arg.math.inputData, command);
		// (the node factory of any parser makes the nodes of TikZJax, also that of the text mode of textmacros: its
		// MathML nodes are those of the mmlFactory of the document, where TikzHandler registers them)
		const outer = isTextParser(texParser) ? texParser.texParser : undefined;
		const factory = texParser.configuration.nodeFactory;
		// (in the text mode, the state of the text mode where the command is: its font, and its color and size, which
		// textmacros gives to the tokens of the text (TextParser.addAttributes): the current color of a picture)
		const state = outer !== undefined ? TextCommands.textState(texParser) : undefined;
		const color = state !== undefined && state.color !== undefined ? {mathcolor: state.color} : {};
		const node = factory.create("node", mmlKind, [], {"data-cmd-id": commandId, ...color});
		// (the node of a kind of TikZJax is of the class that TikzHandler registers for it)
		if (!(node instanceof TikzMmlNode)) {
			throw illegalState("the node of " + mmlKind + " is not a node of TikZJax");
		}
		node.hold(command);
		// (the elements that the output of the command makes (CommandOutput), in the order they are made; a picture is
		// the element of a command of its own, drawn in the state where its statement runs)
		const parts: MmlNode[] = [];
		const output: CommandOutput = {
			kind: "command",
			text(c, body) {
				parts.push(
					c.evaluation.nested(() => c.group(() => c.typesetter.readGroup(texParser, c, body, textEvaluation(c))))
				);
			},
			picture(c, p) {
				parts.push(commandNode(texParser, p, (site) => p.drawInto(site.node, c)));
			}
		};
		run({node, output}, state, outer);
		// (the size at the place is that of the font of the place, which 1em of the picture has: the picture is not scaled
		// by it, nor by the scriptlevel of a sub- or superscript, as TikZ puts a picture in a box of its own sizes; the
		// scale of MathJax is that of the nearest mathsize and scriptlevel: Wrapper.getScale)
		// (MathJax keeps the attributes (keep-attrs of FilterUtil.cleanAttributes), as the size of the text of a node is
		// put around the text after the math is read: Typesetter.typeset)
		const unscaled = factory.create("node", "mstyle", [node], {mathsize: "100%", scriptlevel: 0});
		unscaled.setProperty("keep-attrs", "mathsize scriptlevel");
		if (parts.length !== 0) {
			/** @branch CommandNode[if ps が空でない] */
			return factory.create("node", "mrow", [unscaled, ...parts]);
		}
		return unscaled;
	}
}

/**
 * A command or a picture of a text reading (the text of a node: TextBox of the specification, or the group of a print)
 * where MathJax reads it, as TeX runs it there: in the state of the text at its place (Page.at: local to the groups of the text), with the font of its place
 * (the font of the text, with the size and the family that the text mode declares before it: state), and it leaves
 * the state there.
 */
function textCommand(
	parser: TexParser,
	command: TextTikzCommand,
	site: CommandSite,
	state: TextState | undefined
): void {
	const reading = readingOf(parser);
	if (reading === undefined) {
		throw illegalState("a command of a text reading is read out of a text");
	}
	Page.setAt(
		parser,
		reading.evaluation.command(
			command,
			site,
			Page.at(parser),
			placeFont(parser, state, reading.font),
			textLookup(reading)
		)
	);
}

/**
 * PlaceFont(p, f): the font of the place of a TikZ command, in the text of a node and on the page, in the text mode and
 * in the math mode alike (section 19, TextCommand): the size that TeX gives the text at the place of the parser
 * (placeSize, from the size of f), and the axes that the declarations of the text of a node request, else those that the
 * text mode declares before it (its state), over the font f of the text or of the page state.
 */
/** @spec PlaceFont */
function placeFont(parser: TexParser, state: TextState | undefined, f: Font): Font {
	const axes = TextCommands.requested(parser) ?? state?.font ?? f;
	return {size: TextCommands.placeSize(parser, f.size), family: axes.family, series: axes.series, shape: axes.shape};
}

/**
 * The page state where the parser of the page is (Page.at), with the names of the page of the math (PageNames of the
 * TeX input jax of math, the parser of the math around it), which the pictures and the commands there read.
 */
function pageStateAt(parser: TexParser, math: TexParser): Env {
	const env = Page.at(parser);
	env.names = new PageNames(math.configuration);
	env.noteDefinitions();
	return env;
}

/**
 * A command or a picture of the page where MathJax reads it (section 37), as TeX runs it where it reads it: it runs on
 * the page state of its place (with the names of the page: pageStateAt), with the font of its place (placeFont: the
 * size there, and the state of the text mode there; Page.command), and leaves the state there, with the font of the
 * state (a picture leaves it as it is). The parser is that of the place (of a text too), and math that of the math
 * around it. An error of the evaluation is an error of the TeX input.
 */
function pageCommand(
	parser: TexParser,
	math: TexParser,
	command: TikzCommand,
	site: CommandSite,
	state: TextState | undefined
): void {
	const env = pageStateAt(parser, math);
	// (the state of the evaluation of this command, with the definitions that it gives to MathJax: section 19)
	const evaluation = new EvaluationState();
	let after: Env;
	try {
		after = Page.command(env, placeFont(parser, state, env.font), (e) =>
			evaluateAtPage(command, site, e, parseTypesetter(parser), evaluation)
		);
	} catch (err) {
		throw asTexError(err);
	}
	// (in the math mode of the page, the definitions of macros and colors that the command made, in order (Λ.made: \edef,
	// \pgfmathsetmacro …, a \def or \let in the code of a key), are given to MathJax, which keeps them as its own definitions,
	// and TikZJax attaches their meanings to them (MathJaxEdef): they are names of the page, not of the page state; in
	// the text mode of the page, MathJax can define nothing, and the command is TikZJax's alone, local to the group of
	// the text)
	const made = after.definitionsMade();
	if (!isTextParser(parser)) {
		try {
			made.forEach((d) => mathjaxEdef(parser, after, d, evaluation));
		} catch (err) {
			throw asTexError(err);
		}
		after.keepNamesOf(env);
	}
	Page.setAt(parser, after);
}

/**
 * The math of a document being read (the preFilter keeps it), and the typesetter of its commands of the page, which
 * typesets the texts of their pictures and the groups of their prints where MathJax reads them (Typeset and ReadGroup,
 * with TikZJax's own parse options: TextOptions).
 */
const readings = new WeakMap<PageDocument, {arg: FilterData; typesetter: Typesetter | undefined}>();

/** The reading of the math that a parser reads (that of the math around it for a text reading). */
function mathReading(parser: TexParser): {arg: FilterData; typesetter: Typesetter | undefined} {
	const reading = readings.get(Page.documentOf(parser));
	if (reading === undefined) {
		throw illegalState("no math is being read");
	}
	return reading;
}

function parseTypesetter(parser: TexParser): Typesetter {
	const reading = mathReading(parser);
	return (reading.typesetter ??= new Typesetter(reading.arg));
}

const TikzMethods: Record<string, ParseMethod> = {};

/** A method of a command of TikZJax, given the name of its control sequence or character as MathJax reads it. */
type TikzCommandMethod = (parser: TexParser, name: string) => ParseResult;

/**
 * The methods of the commands of TikZJax as the parse methods of a table of MathJax: MathJax gives a method the name of
 * the control sequence or of the character that it reads, a string (CommandMap and MacroMap of TokenMap.ts), which
 * the type ParseMethod does not tell.
 */
function parseMethods(methods: Record<string, TikzCommandMethod>): Record<string, ParseMethod> {
	return Object.fromEntries(
		Object.entries(methods).map(([name, method]) => [
			name,
			(parser: TexParser, c: unknown) => method(parser, String(c))
		])
	);
}

// (\def, \edef, \let, \newcommand, \renewcommand of the math of the page: a name of the page, which MathJax keeps; the
// definition, read with the rule of the statement, gives the meaning that TikZJax attaches to MathJax's definition:
// CommitDefinition for the commands of MathJax, one declaration at a time; MathJax has no \edef, which is given to
// MathJax here as the \def of the body that the command of the page expanded (mathjaxEdef). In the math of a text
// reading (a node text or the group of a print), PictureMacros alone reads the definitions (false leaves a command to
// the next table, MathJax's))
type PageDeclaration = NonNullable<ReturnType<typeof definitionAt>>;

function pageDefinition(
	parser: TexParser,
	name: string,
	handle: (parser: TexParser, name: string, declaration: PageDeclaration) => ParseResult
): ParseResult {
	// (the \def that MathJaxEdef gives MathJax, and the definition that CommitDefinition lets MathJax run, are MathJax's;
	// in the text mode of the page, the commands are MathJax's, which that mode does not have: MathJax's error, as for
	// \definecolor)
	if (committing.has(parser) || isTextParser(parser)) {
		return false;
	}
	const handed = handedCommand(parser, commandStart(parser, name));
	if (handed) return handed(parser, name);
	if (readingOf(parser) !== undefined) {
		// (in the math of a text reading, PictureMacros has read the declaration with TextMeaning (section 19, Typeset);
		// one that it leaves, a \let of a name without a meaning of the picture, is MathJax's alone)
		return false;
	}
	const d = definitionAt(parserInput(parser).range(parser.i), name.slice(1));
	if (d === undefined) {
		// (a definition that the rule of the statement does not read is MathJax's alone)
		return false;
	}
	return handle(parser, name, d);
}

/** The page evaluates \edef and publishes the expanded definition through MathJaxEdef. */
function pageEdef(parser: TexParser, _name: string, d: PageDeclaration): ParseResult {
	parser.Push(
		commandNode(parser, d.stmt, function (site, state) {
			pageCommand(parser, parser, d.stmt, site, state);
		})
	);
	stepTo(parser, parserInput(parser).end(d.span));
	return true;
}

// (the parsers whose definition CommitDefinition lets MathJax run now: TikZJax's methods leave it to MathJax)
const committing = new WeakSet<TexParser>();

/**
 * CommitDefinition(d) (section 21): a definition of the page that MathJax has (\def, \let, \newcommand,
 * \renewcommand), d read by the rule of the statement after its name, one declaration at a time. TikZJax evaluates it
 * on a copy of the page state there for what it defines (Define: a \let reads the meanings before it), writing no
 * state; a \let of a built-in meaning of the picture is not usable on the page (PageValue), before MathJax runs it.
 * MathJax runs it once, in a reader of the lexical input of that one declaration that shares the page's definition
 * tables (readNativeDeclaration). When
 * MathJax returns from it standing at the token after the declaration that the rule read (by the tokens: Scan), having
 * made a new definition of the name, which for a \let carries the definition of the other name that MathJax had (its
 * public func and args: MathJax's \let of a name that it has no definition of makes one that hides the name), TikZJax
 * attaches the meaning to that definition (PageNames). When MathJax stops with an error, nothing is attached, and the
 * definitions before it stay.
 */
/** @spec CommitDefinition */
function commitDefinition(parser: TexParser, name: string, d: PageDeclaration): ParseResult {
	/** @branch CommitDefinition[run] */
	const env = pageStateAt(parser, parser);
	const names = new PageNames(parser.configuration);
	const cs = d.stmt.cs;
	let r: PageDefinition | undefined;
	try {
		// (a definition of its own: a new state of the evaluation, section 19)
		r = Page.command(env, env.font, (e) =>
			evaluateAtPage(d.stmt, undefined, e, parseTypesetter(parser), new EvaluationState())
		).definitionsMade()[0];
		if (r?.kind === "defined") {
			/** @branch CommitDefinition[if r ≠ none] */
			pageValue(r);
		}
	} catch (err) {
		throw asTexError(err);
	}
	// (the definition of MathJax before it, that of the name that a \let copies, and the end of the declaration)
	const before = names.definition(cs);
	const copied = r?.kind === "defined" && r.copy !== undefined ? names.definition(r.copy) : undefined;
	const consumed = readNativeDeclaration(parser, name, d);
	const made = names.definition(cs);
	if (
		r?.kind === "defined" &&
		made !== undefined &&
		made !== before &&
		consumed &&
		(r.copy === undefined || (copied !== undefined && made.func === copied.func && made.args === copied.args))
	) {
		/** @branch CommitDefinition[if MathJax が d を読み、名前の新しい定義を作った] */
		names.attach(cs, r.meaning);
	}
	return true;
}

/** Compare the native handler's cursor on its own input, before MathJax reads the next token. */
function nativeDeclarationAt(parser: TexParser, name: string, end: number): boolean {
	const source = parser.string;
	committing.add(parser);
	try {
		parser.parse(HandlerType.MACRO, [parser, name.slice(1)]);
		return parser.string === source && parser.i === end;
	} finally {
		committing.delete(parser);
	}
}

/**
 * MathJax reads one declaration, its lexical input (the comments taken out by Scan), once, in a reader that shares the
 * page's definition tables, whether the declaration has comments or not. The command has read the whole declaration
 * when it returns at the end of that input; the page parser then steps over the written declaration.
 */
function readNativeDeclaration(parser: TexParser, name: string, d: PageDeclaration): boolean {
	const input = parserInput(parser);
	const end = input.end(d.span, true);
	const text = input.range(parser.i, end).text;
	let consumed = false;
	mathjaxReads(
		parser,
		() => new TexParser(name + " " + text, {}, parser.configuration).mml(),
		(reader, command) => {
			consumed = nativeDeclarationAt(reader, command, reader.i + text.length);
			return true;
		}
	);
	stepTo(parser, end);
	return consumed;
}

/**
 * MathJaxEdef(d) (section 21): a definition d that a command of the math of the page made in the page state env
 * (pageCommand, in the order of Λ.made: \edef, \pgfmathsetmacro …, \colorlet, \definecolor, a \def or \let in the code
 * of a key), given to MathJax by the definition of MathJax that makes the same:
 * - a macro, as PageValue gives it (a \let of a built-in meaning of the picture is not usable on the page): the whole
 *   definition that the meaning of a definition of the user gives (its body: \def, or \newcommand with the default of
 *   its first argument; ## stays a parameter character, as in the body that TeX keeps), or the \def of the fixed text
 *   of another meaning (a computed value, the value of a variable of \tikzmath without an index: an empty body when it
 *   has none), which MathJax reads as for its own definition; an indexed variable of \tikzmath is a macro of the user
 *   that the newcommand package adds (its public addMacro), whose function is PageVariable;
 * - a color: the \definecolor of MathJax's color package, in its model named with the value that TikZJax gives the
 *   color (the color of the strokes and fills of the pictures), as MathJax has the models rgb, RGB, gray and named only,
 *   where TikZJax reads HTML and cmyk too (section 39, policy-page-colors).
 * MathJax reads the definition on that text alone (MathjaxReads, a new parser of MathJax on it): its command defines
 * it in the tables of the parse options, which the maths of the document share, while TikZJax's command of that
 * definition leaves it to MathJax (handedToMathjax). The input of the math is not changed, so every data-latex is the
 * text that the user wrote.
 */
/** @spec MathJaxEdef */
function mathjaxEdef(parser: TexParser, env: Env, d: PageDefinition, evaluation: EvaluationState): void {
	/** @branch MathJaxEdef[run] */
	switch (d.kind) {
		case "defined": /** @branch MathJaxEdef[case d: macro(r)] */ {
			// (the value of the page, decided once by PageValue; the commands \def and \newcommand of MathJax, as the tables
			// of the parser have them (newcommand, or autoload, which loads it and reads the math again))
			const v = pageValue(d);
			switch (v.kind) {
				case "body": /** @branch MathJaxEdef[case v: body(p, b, f)] */ {
					// (the body that the definition keeps, as TeX keeps it: ## stays a parameter character; MathJax's \def
					// has no default of a first argument, so a definition with one is its \newcommand)
					const first = v.first,
						body = v.body;
					if (first !== undefined) {
						/** @branch MathJaxEdef[if f ≠ ⊥] */
						const head = "\\newcommand{" + d.name + "}[" + TikzUtil.parameterTextNumbers(v.params).length + "][";
						mathjaxReads(parser, () =>
							new TexParser(
								head + openMeaningText(first) + "]{" + openMeaningText(body) + "}",
								{},
								parser.configuration
							).mml()
						);
					} else {
						/** @branch MathJaxEdef[else of if f ≠ ⊥] */
						const head = "\\def" + d.name + v.params;
						mathjaxReads(parser, () =>
							new TexParser(head + "{" + openMeaningText(body) + "}", {}, parser.configuration).mml()
						);
					}
					break;
				}
				case "fixed": /** @branch MathJaxEdef[case v: fixed(m)] */ {
					// (the text of the meaning now, fixed: a computed value, a text that \let fixed)
					Work.expansions++;
					const text: MeaningText = v.meaning.emit(pageContext(env, parseTypesetter(parser), evaluation), [], false);
					mathjaxReads(parser, () =>
						new TexParser("\\def" + d.name + "{" + openMeaningText(text) + "}", {}, parser.configuration).mml()
					);
					break;
				}
				case "mathValue":
					/** @branch MathJaxEdef[case v: mathValue(b)] */
					// (the text of the value of a variable of \tikzmath, empty for a declaration alone)
					mathjaxReads(parser, () =>
						new TexParser("\\def" + d.name + "{" + openMeaningText(v.text) + "}", {}, parser.configuration).mml()
					);
					break;
				case "indexed": /** @branch MathJaxEdef[case v: indexed(m)] */ {
					// (an indexed variable of \tikzmath, whose item the body of a \def of MathJax cannot look up: MathJax
					// reads the \def of the name with an empty body, as for a body (newcommand, or autoload, which loads it
					// and reads the math again), and then the name is a macro of the user whose function looks the item up
					// where MathJax reads it, PageVariable; its argument is that of its meaning, which PictureMacros reads, so
					// addMacro is given none)
					mathjaxReads(parser, () => new TexParser("\\def" + d.name + "{}", {}, parser.configuration).mml());
					const util = mathjaxClasses().newcommandUtil();
					if (util === undefined) {
						throw illegalState("the package newcommand gives no NewcommandUtil after a \\def");
					}
					util.addMacro(parser, d.name.slice(1), pageVariable, []);
					break;
				}
			}
			// (MathJax has made the definition: its meaning is attached to it, PageNames)
			new PageNames(parser.configuration).attach(d.name, d.meaning);
			break;
		}
		case "color": /** @branch MathJaxEdef[case d: color(n)] */ {
			const color = ColorNames.defined(env, d.name);
			const text = "\\definecolor{" + d.name + "}{named}{" + Colors.css(color, "product").value + "}";
			mathjaxReads(parser, () => new TexParser(text, {}, parser.configuration).mml());
			// (the colour of TikZ is that of the page while MathJax has the value that it has now, PageNames)
			new PageNames(parser.configuration).attachColor(d.name, color!, parseTypesetter(parser).mathjaxColor(d.name));
			break;
		}
	}
}

/**
 * PageVariable(p) (section 21, MathJaxEdef): the function of an indexed variable of \tikzmath of the page, which MathJax
 * runs where it reads the name: PictureMacros with the meaning attached to the name (SharedMeaning), in the page state
 * of the place, as MathJaxEdef gives the text of a meaning of the page. One function for every variable, which keeps
 * nothing: the name is the one that MathJax reads now (p.currentCS), as the \let of MathJax copies the token of the name
 * that it copies with the function. The parser p reads the name and its argument: that of the math of the page, or that
 * of a \text{…} in it (TextPageVariable relays the name to the definition); the meaning and the page state are those of
 * the math (the math around the text: TextParser.texParser), as pageCommand reads them.
 */
/** @spec PageVariable */
function pageVariable(p: TexParser): ParseResult {
	/** @branch PageVariable[run] */
	const math = isTextParser(p)
		? /** @branch PageVariable[if p が文字モードの構文解析器] */ p.texParser
		: /** @branch PageVariable[else of if p が文字モードの構文解析器] */ p;
	const m = new PageNames(math.configuration).meaning(p.currentCS);
	if (m === undefined) {
		// (the definitions that carry this function are made by the registration and by \let of the math mode of the
		// page, CommitDefinition, which both attach the meaning)
		throw illegalState("a variable of \\tikzmath of the page without its meaning: " + p.currentCS);
	}
	const env = pageStateAt(p, math);
	const typesetter = parseTypesetter(p);
	// (a variable of the math of the page is used alone: a new state of the evaluation, section 19; in a text of a
	// node, PictureMacros looks the name up by TextMeaning, in the evaluation of the picture)
	const evaluation = new EvaluationState();
	return pictureMacro(p, p.currentCS.slice(1), {
		meaning: m,
		macroArguments: macroArguments,
		inContext: (run) => run(pageContext(env, typesetter, evaluation))
	});
}

/**
 * TextPageVariable(p, cs) (section 21): an indexed variable of \tikzmath of the page in \text{…} of the page. The text
 * mode of textmacros reads a name that its tables do not know in the tables of the math around it, and stops at a
 * definition whose function is not a macro of its own (the fallback of TextMacrosConfiguration.ts, 61-71), as the
 * function of a variable, PageVariable, is. So when the definition that the math has now for the name has the function
 * PageVariable, the table of MathJax that has it reads it with the parser of the text (the public parse of the table, as
 * SubHandler.parse calls it: MapHandler.ts 116-128), whose function reads the argument and puts the value there; for
 * another name, false: the next table reads it.
 */
/** @spec TextPageVariable */
function textPageVariable(p: TexParser, cs: string): ParseResult {
	/** @branch TextPageVariable[run] */
	if (!isTextParser(p)) {
		// (the table is in the tables of the text mode only, tikz-text)
		throw illegalState("a variable of \\tikzmath of the page relayed out of the text mode: \\" + cs);
	}
	const math = p.texParser;
	if (new PageNames(math.configuration).definition("\\" + cs)?.func !== pageVariable) {
		/** @branch TextPageVariable[if MathJax の定義の関数が PageVariable でない] */
		return false;
	}
	return applicableMacroMap(math.configuration, cs)!.parse([p, cs]);
}

/**
 * The table of the text mode that relays an indexed variable of \tikzmath of the page to its definition
 * (TextPageVariable). It knows no name (contains: the tables of MathJax read the names that they know, MapHandler.ts
 * 139-142, 175-182).
 */
class TextPageVariableMap extends CommandMap {
	constructor() {
		super("tikz-text-page-variable", {});
	}

	override contains(_cs: string): boolean {
		return false;
	}

	override parse([parser, cs]: [TexParser, string]): ParseResult {
		return textPageVariable(parser, cs);
	}
}
const textPageVariables = new TextPageVariableMap();

/**
 * \begingroup and \begingroupSandbox of the begingroup package, in the math: MathJax's own commands, run once in the
 * parser by its public parse (with TikZJax's methods left out for it, as CommitDefinition does), around which TikZJax
 * notes the group that MathJax opens (Page.beginGroup). Where MathJax has no such command (no begingroup package),
 * MathJax's own result for it; the text mode never reads it (the table knows no name).
 */
function beginGroup(parser: TexParser, name: string): ParseResult {
	if (committing.has(parser)) {
		return false;
	}
	committing.add(parser);
	try {
		Page.beginGroup(parser, name === "\\begingroupSandbox", function () {
			parser.parse(HandlerType.MACRO, [parser, name.slice(1)]);
		});
	} finally {
		committing.delete(parser);
	}
	return true;
}

/**
 * The commands of the math that TikZJax reads before MathJax (MathJax has them too, but \edef): the definitions of the
 * page, the colors in the math of the texts of the nodes (TextCommands.color: on the page, those of MathJax), and the
 * groups of \begingroup (beginGroup). A method gives false to leave the command to MathJax.
 */
const pageDeclarations = {
	def: commitDefinition,
	edef: pageEdef,
	let: commitDefinition,
	newcommand: commitDefinition,
	renewcommand: commitDefinition
} satisfies Record<DefinitionName, typeof commitDefinition>;

const readBeforeMathjax: Record<string, TikzCommandMethod> = {
	...Object.fromEntries(
		Object.entries(pageDeclarations).map(([name, handle]): [string, TikzCommandMethod] => [
			name,
			(parser, command) => pageDefinition(parser, command, handle)
		])
	),
	"begingroup": beginGroup,
	"begingroupSandbox": beginGroup,
	...Object.fromEntries(colorCommands.map((name): [string, TikzCommandMethod] => [name, TextCommands.colorMath]))
};

/**
 * A table of MathJax that knows no token (contains is false), read before the other tables of its mode: each token
 * that it is given (each control sequence, or $ of the text mode, which starts a math) is a visit of the parser that
 * reads it (PlaceChain: a parser that starts another reads such a token just before). As it knows no token, the
 * tokens stay those of the next tables.
 */
class VisitMap extends CommandMap {
	constructor(
		name: string,
		private readonly visits: (token: string) => boolean
	) {
		super(name, {});
	}

	override contains(_token: string): boolean {
		return false;
	}

	override parse([parser, token]: [TexParser, string]): ParseResult {
		if (this.visits(token)) {
			PlaceChain.visit(parser);
		}
		return undefined;
	}
}

/**
 * The visit table of the math (VisitMap), which reads the commands of readBeforeMathjax, and notes the names of the
 * definitions of the page before at each other control sequence. As it knows no command, the commands of MathJax stay
 * those of MathJax's tables: \let of a name to one of them copies the command of MathJax (MathJax's \let copies the
 * method of the first table that contains the name), and what is made through that name is MathJax's alone.
 */
class BeforeMathjaxMap extends VisitMap {
	constructor() {
		super("tikz-before-mathjax", () => true);
	}

	override parse([parser, cs]: [TexParser, string]): ParseResult {
		super.parse([parser, cs]);
		var read = TikzUtil.lookup(readBeforeMathjax, cs);
		return read !== undefined ? read(parser, "\\" + cs) || undefined : undefined;
	}
}
new BeforeMathjaxMap();
// (the visit tables of the text mode: each control sequence, and $ of a math in the text)
const TEXT_VISIT = "tikz-text-visit",
	TEXT_VISIT_CHARACTER = "tikz-text-visit-character";
new VisitMap(TEXT_VISIT, () => true);
new VisitMap(TEXT_VISIT_CHARACTER, (c) => c === "$");

/**
 * The TikZ commands that MathJax reads in some places (where the predicate holds, the command is left to the next
 * table, MathJax's, as a method that gives false).
 */
const leftToMathjax: Readonly<Record<string, (parser: TexParser) => boolean>> = {
	// (\definecolor: in the math of the page, TikZJax defines the color for the pictures, and gives it to MathJax, whose
	// color package defines it for the math of the page (section 39, policy-page-colors: MathJaxEdef; the \definecolor
	// that it puts is MathJax's); in the text of a node, the color of the text, local to it, as the other definitions of
	// the text; in the text mode of the page, MathJax's \definecolor, which that mode does not have: MathJax's error)
	definecolor: (parser) =>
		handedToMathjax(parser, commandStart(parser, "\\definecolor")) ||
		(readingOf(parser) === undefined && isTextParser(parser))
};

/**
 * The method of the TikZ command or environment of a name, read by its rule (commandRules, environmentRules): it pushes
 * the node of the command read where the parser is (MathJax's environment pushes nothing that the method gives,
 * ParseMethods.environment; the rule of an environment reads its \end{…}, so that the item of its \begin is not pushed).
 */
function commandMethod(name: string, rule: () => Parser<TextTikzCommand>): ParseMethod {
	return function (parser: TexParser) {
		if (TikzUtil.lookup(leftToMathjax, name)?.(parser) === true) {
			return false;
		}
		parser.Push(parseTikz(parser, rule(), parserInput(parser).range(parser.i)));
		return undefined;
	};
}
for (const [name, rule] of Object.entries(commandRules)) {
	TikzMethods[name] = commandMethod(name, rule);
}
for (const [name, rule] of Object.entries(environmentRules)) {
	TikzMethods[name + "Environment"] = commandMethod(name, rule);
}

// (\- in the texts of the nodes, in the text mode and in the math: section 18; in the page, it is left to MathJax)
TikzMethods.discretionary = parseMethods({discretionary: TextCommands.discretionaryMath}).discretionary;

// (\relax does nothing, as in TeX; the TeX input of MathJax does not have it: section 18. It is the value of
// \pgfkeysvalueof of a key without a value)
TikzMethods.relax = function () {};

// (\ensuremath of LaTeX, which the TeX input of MathJax does not have: the text of \pgfmathprintnumber puts it, and
// the page has it too, section 18)
TikzMethods.ensuremath = parseMethods({ensuremath: TextCommands.ensureMath}).ensuremath;

// (the maps and the configuration register themselves in MathJax when they are made)
// (the TikZ commands, in the math and in the text mode: section 2; TikzParser.ts has their list; \-, \relax and
// \ensuremath)
const commandMethods: Record<string, string> = {
	...Object.fromEntries(tikzCommands.map((name) => [name, name])),
	"-": "discretionary",
	"relax": "relax",
	"ensuremath": "ensuremath"
};
export const TikzCommandMap = new CommandMap("tikz-command", commandMethods, TikzMethods);

/**
 * The commands of TikZJax in the text mode of textmacros (the configuration tikz-text): the TikZ commands, \- and \relax
 * (section 18), the declarations of the fonts of LaTeX, which the text mode does not have, the text commands of the
 * fonts, the colors, the lines of a text (\\ and \[: sections 18 and 19), the parts of a text (\nodepart: section 19),
 * a math of a text (\(…\), as $…$: TextMath of section 19), and \verb (in the text mode only: in a math
 * of a node text, and on the page, the \verb of MathJax, which its autoload gives). A command that is not that of
 * TikZJax where it is read (outside the text of a node and the group of a print; a color command where the outside of
 * the reading is the page: ColorCommand) gives false, and the next table, that of textmacros, reads it.
 */
const textMethods: Record<string, ParseMethod> = {
	...Object.fromEntries(tikzCommands.map((name) => [name, TikzMethods[name]])),
	"relax": TikzMethods.relax,
	"ensuremath": TikzMethods.ensuremath,
	...parseMethods({
		"verb": TextCommands.verb,
		"-": TextCommands.discretionaryText,
		...Object.fromEntries(
			fontDeclarations.map((name): [string, TikzCommandMethod] => [name, TextCommands.fontDeclaration])
		),
		...Object.fromEntries(
			textFontCommands.map((name): [string, TikzCommandMethod] => [name, TextCommands.fontCommand])
		),
		...Object.fromEntries(colorCommands.map((name): [string, TikzCommandMethod] => [name, TextCommands.colorText])),
		"\\": TextCommands.lineBreak,
		"[": TextCommands.display,
		"(": TextCommands.inlineMath,
		"nodepart": TextCommands.nodePart
	})
};
export const TikzTextCommandMap = new CommandMap(
	"tikz-text-command",
	Object.fromEntries(Object.keys(textMethods).map((name) => [name, name])),
	textMethods
);

// (the characters of TikZJax in the text mode: $ of a display, $$…$$, section 19; as textmacros has $ in a table of its
// characters)
const textCharacters: Record<string, string> = {"$": "display"};
export const TikzTextCharacterMap = new MacroMap(
	"tikz-text-character",
	textCharacters,
	parseMethods({display: TextCommands.display})
);

// (the ends of a math of a text reading (the text of a node or the group of a print), in the math: \), \] and $, which the reader of the math reads where it
// reads them, after the macros: MathEnd of TextMath, section 19; elsewhere MathJax's)
const mathEndMethods = parseMethods({mathEnd: TextCommands.mathEnd});
const mathEnds: Record<string, string> = {")": "mathEnd", "]": "mathEnd"};
export const TikzMathEndMap = new CommandMap("tikz-math-end", mathEnds, mathEndMethods);
const mathEndCharacters: Record<string, string> = {"$": "mathEnd"};
export const TikzMathEndCharacterMap = new MacroMap("tikz-math-end-character", mathEndCharacters, mathEndMethods);

// (MathJax's environment, given the name of the environment, a string: EnvironmentMap; the type ParseMethod does not
// tell it, as for parseMethods)
const environment: ParseMethod = (parser, c, func: ParseMethod, args: unknown[]) =>
	ParseMethods.environment(parser, String(c), func, args);
const environments: Record<string, [string, null, boolean]> = Object.fromEntries(
	Object.keys(environmentRules).map((name): [string, [string, null, boolean]] => [
		name,
		[name + "Environment", null, false]
	])
);
export const TikzEnvironmentMap = new EnvironmentMap("tikz-environment", environment, environments, TikzMethods);

/**
 * The names that each table of TikZJax reads, from the list that the table is made of; or, for a table that knows no
 * name (its contains is false: the next tables keep the names), why it has none. The tests read the tables of the
 * configurations with it (test/tikz-unit/node-text-parts.test.mjs): it is exported because the names of a table of
 * MathJax have no public reader (a TokenMap keeps them in a private map), so the lists the tables are made of are the
 * one source.
 */
export const tableNames: Record<
	string,
	{readonly kind: "names"; readonly names: readonly string[]} | {readonly kind: "none"; readonly why: string}
> = {
	"tikz-before-mathjax": {kind: "names", names: Object.keys(readBeforeMathjax)},
	"tikz-command": {kind: "names", names: Object.keys(commandMethods)},
	"tikz-environment": {kind: "names", names: Object.keys(environments)},
	"tikz-text-command": {kind: "names", names: Object.keys(textMethods)},
	"tikz-text-character": {kind: "names", names: Object.keys(textCharacters)},
	[TikzMathEndMap.name]: {kind: "names", names: Object.keys(mathEnds)},
	[TikzMathEndCharacterMap.name]: {kind: "names", names: Object.keys(mathEndCharacters)},
	[pictureMacros.name]: {
		kind: "none",
		why: "the macros of the picture: it knows no name, and reads the meanings of the picture (PictureMacros)"
	},
	[textPageVariables.name]: {
		kind: "none",
		why: "the indexed variables of \\tikzmath of the page in the text mode: it knows no name, and relays a name whose definition in the math is such a variable (TextPageVariable)"
	},
	[TEXT_VISIT]: {kind: "none", why: "a visit table: it knows no name (VisitMap)"},
	[TEXT_VISIT_CHARACTER]: {kind: "none", why: "a visit table: it knows no name (VisitMap)"}
};

/**
 * The handler extension of TikZJax (as the extensions of the a11y parts of MathJax: AssistiveMmlHandler): its documents
 * tell TikZJax each compile of a math item (Page.compile) and each convert, from its compile to its output
 * (Page.conversion), which MathJax may run again, so that the commands of the page act once; each document has its own
 * page state. Its documents also have the MathML nodes of TikZJax and their wrappers (registerTikz): when they are made,
 * and before each convert and render, as the menu of MathJax replaces the output jax of a document and then renders it
 * again. A document made without it (before the component is loaded) draws no picture. The component registers it with the startup of MathJax (components/tikz/tikz.ts), with the classes of
 * MathJax that TikZJax needs (MathJaxClasses), which it gives to TikZJax here.
 */
export function TikzHandler<N, T, D>(handler: Handler<N, T, D>, classes: MathJaxClasses): Handler<N, T, D> {
	useClasses(classes);
	handler.documentClass = TikzMathDocumentMixin<N, T, D, MathDocumentConstructor<AbstractMathDocument<N, T, D>>>(
		handler.documentClass
	);
	return handler;
}

/**
 * The class of the documents of TikzHandler: they have the nodes of TikZJax and their wrappers (registerTikz), their math
 * items are those of TikzMathItemMixin, and each convert is one attempt (Page.conversion).
 */
function TikzMathDocumentMixin<N, T, D, B extends MathDocumentConstructor<AbstractMathDocument<N, T, D>>>(
	BaseDocument: B
): B {
	return class extends BaseDocument {
		constructor(...args: any[]) {
			// (a mixin class of TypeScript takes its arguments as any[] and gives them to its base, as MathJax's own
			// handler mixins do: a11y/assistive-mml.ts 255)
			// oxlint-disable-next-line typescript/no-unsafe-argument
			super(...args);
			this.options.MathItem = TikzMathItemMixin<N, T, D, Constructor<AbstractMathItem<N, T, D>>>(
				this.options.MathItem as Constructor<AbstractMathItem<N, T, D>>
			);
			registerTikz(this);
		}

		override convert(math: string, options: OptionList = {}): MmlNode | N {
			registerTikz(this);
			// (the convert of the base, by the type that MathJax's interface MathDocument declares for it)
			const base: MathDocument<N, T, D>["convert"] = super.convert.bind(this);
			return Page.conversion(this, () => base(math, options));
		}

		override render(): this {
			registerTikz(this);
			return super.render();
		}
	};
}

/** A class that a mixin extends (as Constructor of MathJax's handler mixins: ui/lazy/LazyHandler.ts). */
type Constructor<T> = new (...args: any[]) => T;

/** The class of the math items of the documents of TikzHandler: the compile of an item runs in Page.compile. */
function TikzMathItemMixin<N, T, D, B extends Constructor<AbstractMathItem<N, T, D>>>(BaseMathItem: B): B {
	return class extends BaseMathItem {
		override compile(document: MathDocument<N, T, D>): void {
			if (this.state() >= STATE.COMPILED) {
				// (a compiled item, which MathJax asks again at each pass over the page, has nothing to do)
				return super.compile(document);
			}
			Page.compile(this, document, () => super.compile(document));
		}
	};
}

/**
 * The preFilter: the page state of its document at the start of the compile of the math (Page.startMath), and a new
 * table of the records of the commands of the math item (CommandRecords.startCompile).
 */
function startMath(arg: FilterData): void {
	CommandRecords.startCompile(arg.math.inputData);
	Page.startMath(arg.math, arg.document, arg.data);
	readings.set(arg.document, {arg: arg, typesetter: undefined});
}

/**
 * The packages that tikz uses (section 39, policy-textmacros): textmacros, whose text mode reads the texts of the
 * nodes, and color, whose \color and \textcolor the colors of TikZ fall back to. The component loads them from the
 * MathJax of the page (components/tikz/tikz.ts); when the packages of the page do not have one, it is added here,
 * before they are configured, as the packages of the page are (the constructor of ParserConfiguration: addPackage
 * and append). A package that is appended has its options: the option of its name tells that it is there.
 */
// (the component loads them)
export {usedPackages};

/** The packages that tikz uses and that are not there (their configurations are not registered). */
function missingPackages(): string[] {
	return usedPackages.filter((name) => ConfigurationHandler.get(name) === undefined);
}

// the priority of the tables of TikZJax that are read before all the tables of MathJax: the macros of the picture
// (PictureMacroMap; also before the tables of \def of the page and of \begingroup, whose priorities are below that of
// newcommand), and the commands of the text mode (before those of textmacros)
const BEFORE_MATHJAX = -1000000;

// the priority of TikZJax's postFilter: before those of the TeX input jax (FilterUtil, -7 to -1: tex.ts)
const TIKZ_POSTFILTER_PRIORITY = -10;

// the configurations whose init has added the configurations of TikZJax to them: MathJax runs every init again when it
// adds a package (\require: ParserConfiguration.add), and the configurations are added once
const initialized = new WeakSet<ParserConfiguration>();

/**
 * The init of tikz: the packages that tikz uses and that the page does not have, and, once for each configuration, the
 * macros of the picture (tikz-macros) and the option that adds the commands of TikZJax to the text mode of textmacros
 * (tikz-text-option, after textmacros, so that it adds to the packages of its text mode: section 39,
 * policy-textmacros).
 */
function initTikz(config: ParserConfiguration): void {
	for (const name of usedPackages) {
		// (a package that is not there is left out, as addPackage leaves it out)
		if (config.options[name] === undefined && !missingPackages().includes(name)) {
			config.addPackage(name);
			config.append(ConfigurationHandler.get(name));
		}
	}
	if (!initialized.has(config)) {
		initialized.add(config);
		config.append(TikzMacrosConfiguration, BEFORE_MATHJAX);
		if (config.options["textmacros"] !== undefined) {
			config.append(TikzTextOptionConfiguration);
		}
	}
}

// (the configurations of TikZJax, all made in this one list, whose tables the tests read with tableNames; exported so
// that the tests read the configurations that TikZJax makes, not a list copied by hand, as a user reads them through
// MathJax's ConfigurationHandler by their names)
export const configurations = [
	Configuration.create("tikz", {
		handler: {
			macro: ["tikz-before-mathjax", "tikz-command", TikzMathEndMap.name],
			environment: ["tikz-environment"],
			character: [TikzMathEndCharacterMap.name]
		},
		// (before the color package, whose \definecolor would otherwise be used)
		priority: 3,
		init: initTikz,
		// (the TeX input jax, for the parse options of the texts of the nodes: TextOptions)
		config: noteJax,
		// (after that of begingroup, of the default priority 5, which drops the groups of a compile that stopped)
		preprocessors: [[startMath, 6]],
		// (before the postFilters of MathJax (-7 to -1, tex.ts), which then normalize the lines of a text of a node)
		postprocessors: [[tikzPostFilter, TIKZ_POSTFILTER_PRIORITY]]
	}),
	// (the macros of the picture in the math, before all the tables of MathJax: initTikz appends it)
	Configuration.create("tikz-macros", {
		handler: {macro: [pictureMacros.name]}
	}),
	// (the commands of TikZJax in the text mode of textmacros (section 19): the macros of the picture, and the commands
	// and the characters of TikZJax, before the tables of textmacros. The text mode of textmacros has the packages of the
	// option textmacros.packages, to which tikz-text-option adds it)
	Configuration.create(TIKZ_TEXT_PACKAGE, {
		parser: "text",
		// (the visits first, then the macros of the picture, then the commands of TikZJax, then the indexed variables of
		// \tikzmath of the page, TextPageVariable: MathJax reads the tables of a configuration of the same priority from
		// the last one, as SubHandler.add of MapHandler.ts adds them in the reverse order)
		handler: {
			macro: [textPageVariables.name, TikzTextCommandMap.name, pictureMacros.name, TEXT_VISIT],
			character: [TikzTextCharacterMap.name, TEXT_VISIT_CHARACTER]
		},
		priority: BEFORE_MATHJAX
	}),
	// (the option that adds tikz-text to the packages of the text mode of textmacros: a page that gives the packages as
	// a list without [+] leaves it out, section 39, policy-textmacros)
	Configuration.create("tikz-text-option", {
		options: {textmacros: {packages: {"[+]": [TIKZ_TEXT_PACKAGE]}}}
	})
] as const;
export const TikzConfiguration = configurations[0];
const TikzMacrosConfiguration = configurations[1];
const TikzTextOptionConfiguration = configurations[3];

// the styles built in TikZJax
Object.assign(KeyTable.embeddedKeyMap, Keys.embeddedKeyRecords());
