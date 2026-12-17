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
 *    tex/generic/pgf/frontendlayer/tikz/tikz.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorearrows.code.tex
 *    tex/generic/pgf/basiclayer/pgfcorepathusage.code.tex
 *    tex/generic/pgf/modules/pgfmodulebending.code.tex
 *    tex/generic/pgf/libraries/pgflibraryarrows.meta.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors,
 *    used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the arrow specification and the unknown keys of /tikz/ that
 *    are one, the sides read by the names of the tips now, the declarations of the names, the words of the
 *    dimensions of the tips, the options of the tips in their order (\pgfarrows@getid) with the shorthands, the
 *    shortening of the line for the tips with their separations and the dot, and the tips placed along the last
 *    curve of a side (the shortening along it, the rigid tips turned to points on it, and the bent tips), written
 *    over the AST of TikzParser.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The arrows of the evaluation (Part II of docs/tikz_language_specification.html, section 27): the keys that set the
// tips (the arrow specification, the names of the tips, the arrow keys), and the tips of a path: the shortening of its
// sides and the elements of its tips.

import {lexTeX} from "../../../input/tikz/TexInput.js";
import type TexError from "@mathjax/src/js/input/tex/TexError.js";
import {error, nameTaken, notRight, unknownKind} from "../../../core/tikz/TikzError.js";
import {isMissing} from "../../../input/tikz/TikzNodes.js";
import type {AST, NoValue} from "../../../input/tikz/TikzNodes.js";
import {TikzParser} from "../../../input/tikz/TikzParser.js";
import type {KeyName, KeyRows} from "../../../input/tikz/TikzParser.js";
import {TikzUtil, UserText} from "../../../util/tikz/TikzUtil.js";
import {TikzConstants} from "../../../util/tikz/TikzConstants.js";
import {Geometry} from "../../../util/tikz/Geometry.js";
import type {Cubic, Point, Segment, PathData} from "../../../util/tikz/Geometry.js";
import {Colors} from "../../../util/tikz/Colors.js";
import {Curvilinear, nonlinearPath} from "../../../util/tikz/Curvilinear.js";
import {Code} from "../Env.js";
import type {DrawingContext} from "../DrawingContext.js";
import {Keys} from "../Keys.js";
import type {KeyArg, KeyArgOf, KeyUse} from "../Keys.js";
import {keyText} from "../Repositories.js";
import type {KeyText} from "../Repositories.js";
import {currentNameText, expandTokens, readRequired} from "../Macros.js";
import {Read, readAngle, withReadValue} from "../Read.js";
import {ColorNames} from "../ColorNames.js";
import {Shape} from "../Shapes.js";
import type {DrawAttrs, Fill} from "../Shapes.js";
import {Shapes} from "../shapes/ShapeTable.js";
import {ArrowTips, TipOps} from "../ArrowTips.js";
import type {TipDimension, TipGeometry, TipItem, TipKey, TipState} from "../ArrowTips.js";

// ======== the keys of the tips

/**
 * TikzUnknown(n): the use of the unknown key n of /tikz/ (/tikz/.unknown of tikz.code.tex 1654-1687): a key of
 * /pgf/ with its default, a color expression, a color, an arrow specification, a shape; else undefined. (As in TikZ,
 * the name decides, and a value given to a color, an arrow specification or a shape is not used.)
 */
/** @spec TikzUnknown */
function tikzUnknown(context: DrawingContext, n: string): KeyUse | undefined {
	/** @branch TikzUnknown[run] */
	var env = context.env;
	// (the name of the key, \pgfkeyscurrentname, read as a color or as arrows below)
	var written = currentNameText(env);
	// (a key of /pgf/, tried as /pgf/n/.try: tikz.code.tex 1657)
	var pgf = Keys.tryUnder(context, "/pgf/", n);
	if (pgf !== undefined) {
		/** @branch TikzUnknown[if u ≠ ⊥] */
		return pgf;
	}
	if (ColorNames.isColorName(context, n)) {
		/** @branch TikzUnknown[if IsColorName(n)] */
		return function () {
			// (a color of the unknown keys is an option of the path too: \tikz@compat@color@set)
			env.pathOptions = true;
			// (the name of the key is expanded already: \edef\tikz@textcolor{\tikz@key}, tikz.code.tex 1664)
			Keys.setColor(context, readRequired(context, TikzParser.colorExpr, lexTeX(written).span()));
		};
	}
	// (an unknown key with - outside braces is an arrow specification: \pgfutil@in@, pgfutil-common.tex 211-214)
	if (TikzUtil.lastOutsideBraces(n, "-") >= 0) {
		/** @branch TikzUnknown[if n が {…} の外に '-' を含む] */
		return function () {
			setArrows(context, written);
		};
	}
	if (Shapes.find(n) !== undefined) {
		/** @branch TikzUnknown[if n がシェイプの名前] */
		return function () {
			env.shape = n;
		};
	}
	return undefined;
}
Keys.defineUnknown("/tikz", tikzUnknown);

/**
 * SetArrows(text): the tips of the two sides of the arrow specification, read by the names of the tips now; or,
 * for [options] alone, the options of the tips of the scope added to (\pgfsetarrows, pgfcorearrows.code.tex
 * 1016-1038). An empty specification is nothing (\tikz@processarrows, tikz.code.tex 1201-1209); one without - is
 * a value that is not right.
 */
/** @spec SetArrows */
export function setArrows(context: DrawingContext, text: UserText): void {
	/** @branch SetArrows[run] */
	var env = context.env;
	// (the written text is split at its -, and each side is expanded before it is read, as TikZ does
	// (pgfcorearrows.code.tex 277, 441, 1017-1019); a value that is one macro (arrows=\m) has no written -: not
	// right, as in TikZ (section 38, issue-variable-value))
	if (TikzUtil.trim(text) === "") {
		/** @branch SetArrows[if Trim(t) = ""] */
		return;
	}
	// (the specification read by <arrow-spec>)
	var spec = Code.tryRead(TikzParser.arrowSpec, lexTeX(text).span());
	if (spec === undefined) {
		/** @branch SetArrows[if 読めない] */
		throw notRight("/tikz/arrows", text);
	}
	switch (spec.kind) {
		case "options":
			/** @branch SetArrows[case s: { kind: "options", options: o }] */
			env.tipScope = env.tipScope.concat(tipKeys(context, spec.options.keys));
			break;
		case "sides":
			/** @branch SetArrows[case: { kind: "sides", start: a, end: b }] */
			env.tipsStart = readSide(context, spec.start, "start", "/tikz/arrows");
			env.tipsEnd = readSide(context, spec.end, "end", "/tikz/arrows");
			break;
		default:
			throw unknownKind(spec);
	}
}

/**
 * ReadSide(t, side, P) (section 27): the tips of the side whose written text is t: the text expanded (TikZ \edefs
 * the side, pgfcorearrows.code.tex 277, 441); a text that is a name as a whole ([, ], spaced [, spaced ]) is that name
 * before it is read (DirectTip: PGF looks it up first, 275, 439), and another is read again by <arrow-side> (ReadRequired: a text that cannot be
 * read is an error of the key P whose value it is, none for \arrow), then the tips of it by the names now (TipsOf).
 * The options in it are a key list of the expanded text, read when the tips use them (TipKeys), as the value of
 * .expanded. Every place that reads a side uses it (SetArrows, DeclareTip, Arrow of section 32).
 */
/** @spec ReadSide */
export function readSide(
	context: DrawingContext,
	t: UserText,
	side: "start" | "end",
	P: string | undefined
): TipItem[] {
	/** @branch ReadSide[run] */
	var e = expandTokens(context, t);
	var d = ArrowTips.directTip(e, side);
	if (d !== undefined) {
		/** @branch ReadSide[if d ≠ ⊥] */
		return [d];
	}
	var a = readRequired(context, TikzParser.arrowSide, lexTeX(e).span(), P);
	return ArrowTips.tipsOf(a, side, context.env.tipNames, function (o) {
		return tipKeys(context, o.keys);
	});
}

/** TipKeys(l): the options that the arrow keys of the key list l add, in their order (\pgf@arrows@options). */
/** @spec TipKeys */
function tipKeys(context: DrawingContext, l: AST.KeyList): TipKey[] {
	/** @branch TipKeys[run] */
	var ops: TipKey[] = [];
	context.group(function () {
		context.env.tipOps = [];
		Keys.keys(context, l, "/pgf/arrow keys/");
		ops = context.env.tipOps;
	});
	return ops;
}

/**
 * DeclareTip(name, text, key): the name defined to mean the tips of the text, read as an end side (name/.tip, >=,
 * \pgfdeclarearrow{name=…, means=…}, pgfcorearrows.code.tex 87-147), by ReadSide: an error of reading it is one
 * of the key that gave the value. The name is checked before the side is read, as \pgfdeclarearrow checks it before it
 * reads the meaning (99-131): a name start-end has a start name and an end name, another name is both; a name of a
 * tip declared with its code now cannot be defined again.
 */
/** @spec DeclareTip */
function declareTip(context: DrawingContext, name: string, written: UserText, key: string): void {
	/** @branch DeclareTip[run] */
	// (the name is the last part of the name of a key, which KeyName has read, or <->: no group to take off)
	var n = ArrowTips.nameSides(name);
	if (n.end === "") {
		/** @branch DeclareTip[if e = ""] */
		throw error("Declaring unnamed arrow");
	}
	if (context.env.tipNames.codes.has(n.end)) {
		/** @branch DeclareTip[if e ∈ Λ.tipNames.codes] */
		throw nameTaken("arrow tip kind", n.end);
	}
	context.env.tipNames = ArrowTips.declareMeans(
		context.env.tipNames,
		n.start,
		n.end,
		readSide(context, written, "end", key)
	);
}

/**
 * The handler .tip: the last part of the path is the name of a tip that means the value (/handlers/.tip,
 * pgfcorearrows.code.tex 194-198); an omitted value is \pgfkeysnovalue, which expands to nothing.
 */
function tipHandler(context: DrawingContext, P: string, V: KeyText | NoValue): void {
	declareTip(context, P.substring(TikzUtil.lastOutsideBraces(P, "/") + 1), Keys.handlerText(V), P + "/.tip");
}
Keys.defineHandler("tip", tipHandler);

// (an arrow specification is the Tokens of the value; SetArrows and DeclareTip split its text as written and expand
// its sides)
Keys.define("/tikz/arrows", function (c, v) {
	withReadValue(c, v, function (t) {
		setArrows(c, t.writtenText());
	});
});
// (> defines the tip named <-> (start <, end >): tikz.code.tex 1195)
Keys.define("/tikz/>", function (c, v) {
	withReadValue(c, v, function (t) {
		declareTip(c, "<->", t.writtenText(), "/tikz/>");
	});
});

// ======== the arrow keys

/** A tip of a side to draw: its name, its own options, and those of the shorthands around it. */
interface SideTip {
	name: string;
	local: TipKey[];
	nested: TipKey[];
}

/**
 * ExpandTips(items, nested): the tips of a side, each shorthand replaced by its meaning now (Λ.tipNames), with its
 * options before those of the shorthands around it, which nest (\pgf@arrow@handle@shorthand, pgfcorearrows.code.tex
 * 407-428); a name without a meaning now is no tip. The dots stay. Each meaning is expanded as a level of the
 * evaluation (Nested): a name in its own meaning stops by the depth, as a style that uses itself (TikZ stops: TeX
 * capacity exceeded).
 */
/** @spec ExpandTips */
function expandTips(context: DrawingContext, items: TipItem[], nested: TipKey[]): (SideTip | "dot")[] {
	/** @branch ExpandTips[run] */
	var out: (SideTip | "dot")[] = [];
	items.forEach(function (x) {
		switch (x.kind) {
			case "dot":
				/** @branch ExpandTips[case x: ⟨dot⟩] */
				out.push("dot");
				break;
			case "tip":
				/** @branch ExpandTips[case x: ⟨tip, n, o⟩] */
				out.push({name: x.name, local: x.opts, nested: nested});
				break;
			case "shorthand":
				/** @branch ExpandTips[case x: ⟨shorthand, n, o⟩] */
				var m = context.env.tipNames.means.get(x.name);
				if (m !== undefined) {
					/** @branch ExpandTips[if Λ.tipNames に n の意味 m がある] */
					var meaning = m;
					out = out.concat(
						context.evaluation.nested(function () {
							return expandTips(context, meaning, x.opts.concat(nested));
						})
					);
				}
				break;
			default:
				throw unknownKind(x);
		}
	});
	return out;
}

/**
 * TipState(t): the state of the arrow keys of the tip t (\pgfarrows@getid, pgfcorearrows.code.tex 632-653): from the
 * line width of the path, the options run in the order of the defaults of the tip, the options of the scope
 * (Λ.tipScope), its own, those of the shorthands around it, and the late options that they added.
 */
function tipState(context: DrawingContext, t: SideTip): TipState {
	var env = context.env;
	var s: TipState = {
		lw: env.lw,
		inner: env.innerLw,
		length: 0,
		width: 0,
		inset: 0,
		lineWidth: 0,
		roundCap: false,
		roundJoin: false,
		reversed: false,
		harpoon: false,
		swap: false,
		open: false,
		sep: 0,
		lengthScale: 1,
		widthScale: 1,
		slant: 0,
		arc: 180,
		n: 4,
		flexMode: "quick",
		rigidity: 0,
		color: undefined,
		fill: undefined,
		late: []
	};
	[ArrowTips.defaults(t.name), env.tipScope, t.local, t.nested].forEach(function (ops) {
		ops.forEach(function (op) {
			op(s);
		});
	});
	s.late.forEach(function (op) {
		op(s);
	});
	// (the scales, last: \pgfarrows@scale@list, pgfcorearrows.code.tex 480-482, 650)
	s.length *= s.lengthScale;
	s.inset *= s.lengthScale;
	s.width *= s.widthScale;
	return s;
}

/** A key of the tips: the option that its code makes from its value is added to the options (Λ.tipOps). */
function tipKey<N extends KeyName>(full: N, code: (context: DrawingContext, v: KeyArgOf<KeyRows[N]>) => TipKey): void {
	Keys.define(full, function (c, v) {
		c.env.tipOps = c.env.tipOps.concat([code(c, v)]);
	});
}

/** The value of a dimension of a tip. */
function tipDim(context: DrawingContext, v: KeyArg<AST.TipDim>): TipDimension {
	return withReadValue(context, v, (x) => tipDimOf(context, x));
}

/** The dimension of a tip of the words of the value (TipWords). */
function tipDimOf(context: DrawingContext, x: AST.TipDim): TipDimension {
	var w = tipWords(x);
	// (each word is the text of an expression, which length and number read: <x-full>)
	var word = function (i: number): UserText {
		return i < w.length ? w[i] : UserText.constant("0");
	};
	return {
		d: Read.length(context, Read.textExpr(context, word(0))),
		f: Read.number(context, Read.textExpr(context, word(1))),
		g: Read.number(context, Read.textExpr(context, word(2)))
	};
}

/**
 * The value of angle, a:d f g, read by <tip-angle>: the angle, an expression, and the dimension after the ":" (the
 * delimited arguments of \pgfarrowsfourparameters, pgfcorearrows.code.tex 557-566; a ":" in parentheses is the
 * angle's: section 38, issue-colon-in-parentheses); a value of another form is not right, as TikZ stops.
 */
function tipAngle(context: DrawingContext, v: KeyArg<AST.TipAngle>): {angle: number; dim: TipDimension} {
	return withReadValue(context, v, (x) => ({angle: readAngle(context, x.a), dim: tipDimOf(context, x.d)}));
}

/** The error of a word of a dimension of a tip that is not a number (section 38, issue-tip-dim-sign). */
function notATipNumber(word: string): TexError {
	return error('the word "' + word + '" of a dimension of a tip is not a number');
}

/**
 * TipWords(x): the words of a dimension of a tip, as \pgfarrowsthreeparameters reads them (pgfcorearrows.code.tex
 * 545-554, the first three, the missing ones +0): the words of <tip-dim>. Only the first three words are kept (TeX
 * puts the rest into an argument that it never reads). No value is an error, as TikZ stops; an empty word or a word of
 * signs only among the three is an error too (section 38, issue-tip-dim-sign).
 */
function tipWords(x: AST.TipDim): UserText[] {
	var words = x.words.toArray();
	if (words.length === 0) {
		throw error("a dimension of a tip needs a value");
	}
	return words.slice(0, 3).map(function (w) {
		if (w.kind === "signs") {
			throw notATipNumber(w.text);
		}
		return w.text;
	});
}

/**
 * ArrowKeysUnknown(n): the use of the unknown key n of a tip (/pgf/arrow keys/.unknown of pgfcorearrows.code.tex
 * 522-537): a color is the key color with it; else undefined.
 */
/** @spec ArrowKeysUnknown */
function arrowKeysUnknown(context: DrawingContext, n: string): KeyUse | undefined {
	/** @branch ArrowKeysUnknown[run] */
	if (ColorNames.isColorName(context, n)) {
		/** @branch ArrowKeysUnknown[if IsColorName(n)] */
		var written = currentNameText(context.env);
		return function () {
			Keys.applyKey(context, "/pgf/arrow keys/color", keyText(lexTeX(written).span()));
		};
	}
	return undefined;
}
Keys.defineUnknown("/pgf/arrow keys", arrowKeysUnknown);

// (the keys of the shapes of arrows.meta: length runs at once, the others late, after the length;
// pgflibraryarrows.meta.code.tex 33-78)
tipKey("/pgf/arrow keys/line cap", function (c, v) {
	return TipOps.lineCap(Read.name(c, v) === "round");
});
tipKey("/pgf/arrow keys/line join", function (c, v) {
	return TipOps.lineJoin(Read.name(c, v) === "round");
});
tipKey("/pgf/arrow keys/length", function (c, v) {
	return TipOps.length(tipDim(c, v));
});
tipKey("/pgf/arrow keys/width", function (c, v) {
	return TipOps.width(tipDim(c, v));
});
tipKey("/pgf/arrow keys/width'", function (c, v) {
	return TipOps.widthPrimed(tipDim(c, v));
});
tipKey("/pgf/arrow keys/inset", function (c, v) {
	return TipOps.inset(tipDim(c, v));
});
tipKey("/pgf/arrow keys/inset'", function (c, v) {
	return TipOps.insetPrimed(tipDim(c, v));
});
tipKey("/pgf/arrow keys/line width", function (c, v) {
	return TipOps.lineWidth(tipDim(c, v));
});
tipKey("/pgf/arrow keys/line width'", function (c, v) {
	return TipOps.lineWidthPrimed(tipDim(c, v));
});
tipKey("/pgf/arrow keys/angle", function (c, v) {
	var a = tipAngle(c, v);
	return TipOps.angle(a.angle, a.dim);
});
tipKey("/pgf/arrow keys/angle'", function (c, v) {
	return TipOps.anglePrimed(readAngle(c, v));
});
// (the keys of every tip: pgfcorearrows.code.tex 484-537; sep has the default 0.88pt .3 1)
tipKey("/pgf/arrow keys/sep", function (c, v) {
	return TipOps.sep(tipDim(c, v));
});
tipKey("/pgf/arrow keys/reversed", function () {
	return TipOps.reversed;
});
tipKey("/pgf/arrow keys/swap", function () {
	return TipOps.swap;
});
tipKey("/pgf/arrow keys/harpoon", function (c, v) {
	return TipOps.harpoon(Read.bool(c, v));
});
// (a scale without a value is the factor 1: \pgfmathparse of \pgfkeysnovalue is empty, and the empty factor keeps the
// length, pgfcorearrows.code.tex 486-492)
var scaleOf = function (c: DrawingContext, v: KeyArgOf<KeyRows["/pgf/arrow keys/scale"]>): number {
	return withReadValue(c, v, (x) => (isMissing(x) ? 1 : Read.number(c, x)));
};
tipKey("/pgf/arrow keys/scale", function (c, v) {
	return TipOps.scale(scaleOf(c, v));
});
tipKey("/pgf/arrow keys/scale length", function (c, v) {
	return TipOps.scaleLength(scaleOf(c, v));
});
tipKey("/pgf/arrow keys/scale width", function (c, v) {
	return TipOps.scaleWidth(scaleOf(c, v));
});
tipKey("/pgf/arrow keys/slant", function (c, v) {
	return TipOps.slant(Read.number(c, v));
});
tipKey("/pgf/arrow keys/arc", function (c, v) {
	return TipOps.arc(readAngle(c, v));
});
tipKey("/pgf/arrow keys/n", function (c, v) {
	return TipOps.n(Read.number(c, v));
});
tipKey("/pgf/arrow keys/cap angle", function (c, v) {
	return TipOps.capAngle(readAngle(c, v));
});
// (the rigidity of flex and flex' is an expression, their default 1: DefaultOf; 38-85)
tipKey("/pgf/arrow keys/quick", function () {
	return TipOps.quick;
});
tipKey("/pgf/arrow keys/flex", function (c, v) {
	return TipOps.flex(Read.number(c, v));
});
tipKey("/pgf/arrow keys/flex'", function (c, v) {
	return TipOps.flexPrimed(Read.number(c, v));
});
tipKey("/pgf/arrow keys/bend", function () {
	return TipOps.bend;
});
// (the color of the tip; an empty value is the color of the line: pgfcorearrows.code.tex 509; the color as written,
// evaluated when the tip is drawn, \pgf@arrows@color@setup, 925-936)
tipKey("/pgf/arrow keys/color", function (c, v) {
	return Read.valueKind(c, v) === "missing" ? TipOps.color(undefined) : TipOps.color(() => Read.paint(c, v));
});
// (fill=none is open and an empty fill is not, both without changing the color of the fill; fill=c fills the tip
// with c, evaluated when the tip is drawn: 510-520; the kind of the value is read when the key is used, as draw and
// fill read it)
tipKey("/pgf/arrow keys/fill", function (c, v) {
	var kind = Read.valueKind(c, v);
	switch (kind) {
		case "none":
			return TipOps.open(true);
		case "missing":
			return TipOps.open(false);
		case "value":
			return TipOps.fill(() => Read.paint(c, v));
		default:
			throw unknownKind(kind);
	}
});

// ======== the tips of a path

/** Arrows(path, markers): shorten the path and place the tips in the picture or in their marker frames. */
/** @spec Arrows */
export function arrows(
	context: DrawingContext,
	data: PathData,
	markers = false
): {path: PathData; tips: Shape.Paint[]; markers?: Partial<Record<"start" | "end", Shape.Paint[]>>} {
	/** @branch Arrows[run] */
	var env = context.env;
	// (each side is worked on when it has tips or is shortened: \pgf@prepare@end@of@path of pgfcorepathusage.code.tex)
	if (
		env.tipsStart.length === 0 &&
		env.tipsEnd.length === 0 &&
		TikzUtil.sameDimension(env.shortenStart, 0) &&
		TikzUtil.sameDimension(env.shortenEnd, 0)
	) {
		/** @branch Arrows[if Λ.tipsStart と Λ.tipsEnd が空で、Sp(Λ.shortenStart) = S…687674] */
		return {path: data, tips: []};
	}
	if (
		data.some(function (s) {
			return s.op === "Z";
		})
	) {
		/** @branch Arrows[if path のどこかに close を含む部分パスがある] */
		return {path: data, tips: []};
	}
	var lastMove = -1;
	for (var i = data.length - 1; i >= 0; i--) {
		if (data[i].op === "M") {
			lastMove = i;
			break;
		}
	}
	if (lastMove < 0) {
		return {path: data, tips: []};
	}
	var q = data.slice(lastMove).map(function (s) {
		return Geometry.mapSegment(function (p) {
			return p;
		}, s);
	});
	var drawn = {start: [] as Shape.Paint[], end: [] as Shape.Paint[]};
	// (the end is prepared first, then the start of the subpath as the end left it; the tips of the start are drawn
	// first: \pgfusepath, pgfcorepathusage.code.tex 153-165)
	var sides: ["start" | "end", TipItem[]][] = [
		["end", env.tipsEnd],
		["start", env.tipsStart]
	];
	for (var si = 0; si < sides.length; si++) {
		var side = sides[si][0];
		var tips = sideTips(context, sides[si][1]);
		var s =
			side === "start"
				? /** @branch Arrows[if side = start] */ env.shortenStart
				: /** @branch Arrows[else of if side = start] */ env.shortenEnd;
		if (tips.T.length === 0 && TikzUtil.sameDimension(s, 0)) {
			/** @branch Arrows[if |T| = 0 and Sp(s) = 0] */
			continue;
		}
		// pgfmoduleanimations.code.tex 1092–1142 shortens animated contours on the tangent.
		// A flexible tip still follows the original curve, before shortening.
		const count = q.length;
		const {P: end, R: reference} = endPoints(q, side);
		const length = Geometry.len(Geometry.sub(end, reference));
		const place =
			markers && TikzUtil.sameDimension(length, 0)
				? (tip: SideTipPlaced, distance: number) => {
						const u = {x: side === "start" ? -1 : 1, y: 0};
						return rigid(tip.s, Geometry.sub(end, Geometry.mul(distance, u)), u);
					}
				: placeSide(q, side, tips.T, markers ? 0 : tips.toLine + s);
		// Two output units keep at least one coordinate distinct after rounding both endpoints.
		if (markers && length) {
			const reserve = 2 * 10 ** -TikzConstants.digits.length;
			placeSide(q, side, [], Math.min(tips.toLine + s, Math.max(0, length - reserve)));
		}
		// Keep the command slots of coincident vertices for path interpolation.
		if (markers && q.length < count) {
			const p = endPoints(q, side).P;
			while (q.length < count) q.splice(side === "start" ? 1 : q.length, 0, {op: "L", p});
		}
		drawn[side] = drawTips(context, tips.T, s + tips.length, place);
		if (markers && drawn[side].length) {
			// SVG places the marker at the shortened end. Express the actual tip there,
			// keeping its bending and its distance from all the other tips of this side.
			const {P, R} = endPoints(q, side);
			const local = Geometry.inverse(
				Geometry.compose(
					Geometry.shift(P),
					Geometry.rotate(Geometry.equals(P, R) ? (side === "start" ? 180 : 0) : Geometry.angle(Geometry.sub(P, R)))
				)
			);
			for (const tip of drawn[side])
				tip.path = tip.path.map((seg) => Geometry.mapSegment((p) => Geometry.apply(local, p), seg));
		}
	}
	const path = data.slice(0, lastMove).concat(q);
	return markers ? {path, tips: [], markers: drawn} : {path, tips: drawn.start.concat(drawn.end)};
}

/**
 * SideTips(items): the tips of a side, the last at the end of the path, each with its name, the state of its keys and
 * its geometry; toLine, the distance from the tip end to the end of the line (a tip after a dot is wholly after the end
 * of the line), and the length of the tips with their separations (\pgf@arrow@compute@shortening and
 * \pgf@arrow@cont@short, pgfcorearrows.code.tex 790-824).
 */
/** @spec SideTips */
export function sideTips(
	context: DrawingContext,
	items: TipItem[]
): {T: SideTipPlaced[]; toLine: number; length: number} {
	/** @branch SideTips[run] */
	var T: SideTipPlaced[] = [];
	var afterDot = false,
		toLine = 0,
		length = 0;
	expandTips(context, items, []).forEach(function (t) {
		if (t === "dot") {
			/** @branch SideTips[if x = ⟨dot⟩] */
			afterDot = true;
		} else {
			/** @branch SideTips[else of if x = ⟨dot⟩] */
			var st = tipState(context, t);
			var gt = ArrowTips.geometry(t.name, st);
			toLine = afterDot
				? /** @branch SideTips[if afterDot] */ toLine + gt.tip + st.sep - gt.back
				: /** @branch SideTips[else of if afterDot] */ gt.tip + st.sep - gt.line;
			length += gt.tip - gt.back + st.sep;
			T.push({name: t.name, s: st, g: gt});
		}
	});
	return {T: T, toLine: toLine, length: length};
}

/**
 * DrawTips(T, S, place): the elements of the tips of T, each with its origin at the distance xa from the end, the
 * first at S plus its back end (\pgf@arrow@draw@arrow and \pgf@arrow@drawer@shift, pgfcorearrows.code.tex 876-912;
 * \pgf@arrow@drawer@rigid@shift, pgfmodulebending.code.tex 125-131), over the drawing state of the path.
 */
export function drawTips(
	context: DrawingContext,
	T: SideTipPlaced[],
	S: number,
	place: (t: SideTipPlaced, xa: number) => TipPlacement
): Shape.Paint[] {
	var env = context.env;
	var items: Shape.Paint[] = [];
	var xb = S;
	for (var k = 0; k < T.length; k++) {
		var g = T[k].g,
			st = T[k].s;
		var at = place(T[k], xb + g.back);
		xb += g.back - g.tip - st.sep;
		// (the color of the tip, or that of the line; its fill, evaluated with that color as the stroke color
		// (pgfstrokecolor), or the color of its line: \pgf@arrows@color@setup, pgfcorearrows.code.tex 925-936; TikZ fills
		// with the color of the line only where the colors of the line and the fill differ when the tip is read: section
		// 38, issue-tip-fill. A tip without a color and a fill of its own whose line has the color of the fill takes the
		// fill of the place, which is that color, as TikZ does not set it: an animation of the fill of the object around
		// then reaches the tip, 931-936)
		var color = st.color !== undefined ? st.color() : undefined;
		var tipFill = st.fill;
		var fill: Fill | "stroke" | undefined =
			tipFill !== undefined
				? context.group(function () {
						if (color !== undefined) context.env.setGraphic({stroke: color});
						return tipFill!() ?? "stroke";
					})
				: color === undefined && env.fillc.kind !== "pattern" && Colors.same(env.stroke, env.fillc)
					? undefined
					: "stroke";
		// (each part of the tip, in its order; a tip without drawing code, _, has none: 1053-1062)
		g.parts.forEach(function (part) {
			// (a part sets its dash, solid, its fill, and its line width, cap and join if it sets them; the rest, the
			// stroke without a color of the tip, the miter limit and the opacities, is that of the path: \pgf@arrows@color@setup
			// sets only the colors, 925-936)
			var attrs: {-readonly [K in keyof DrawAttrs]?: DrawAttrs[K]} = {
				...env.outState,
				...(fill === undefined ? {} : {fill}),
				dash: [],
				dashPhase: 0,
				rule: "nonzero"
			};
			if (color !== undefined) attrs.stroke = color;
			if (part.lineWidth !== undefined) attrs.lw = part.lineWidth;
			if (part.cap !== undefined) attrs.cap = part.cap;
			if (part.join !== undefined) attrs.join = part.join;
			items.push(new Shape.Paint(at.outline(part.outline), part.fill, part.stroke, attrs));
		});
		for (var b = 0; b < g.bboxPoints.length; b++) {
			context.addbbOnly(at.point(g.bboxPoints[b]));
		}
	}
	return items;
}

/** A tip of a side, ready to be placed: its name, the state of its keys, and its geometry. */
interface SideTipPlaced {
	name: string;
	s: TipState;
	g: TipGeometry;
}

/** Where a placed tip puts the points and the outlines in its coordinates. */
export interface TipPlacement {
	point: (p: Point) => Point;
	outline: (o: Segment[]) => Segment[];
}

/**
 * PlaceSide(q, side, T, by): shortens the side of the subpath q by the distance by, and returns the placement of each
 * tip from the distance xa of its origin from the end of the line. The side is placed along its last curve when a tip
 * is not quick and the side ends with a curve (precise shortening: \pgf@arrow@compute@shortening@, pgfcorearrows.code.tex
 * 801, \pgf@parse@end and \pgf@parse@start, pgfcorepathusage.code.tex 370-390, 548-560); else straight, in the
 * direction from the last other point to the end. A subpath that is only a move is not shortened, and its tips are
 * drawn at the point, in the direction of the angle 90° of a zero vector (pgfcorepathusage.code.tex 370-375, 554).
 */
function placeSide(
	q: Segment[],
	side: "start" | "end",
	T: SideTipPlaced[],
	by: number
): (t: SideTipPlaced, xa: number) => TipPlacement {
	var c = sideCurve(q, side, T);
	if (c !== undefined) {
		var curve = new Curvilinear(c);
		if (!TikzUtil.sameDimension(by, 0)) {
			shortenAlong(q, side, curve, by);
		}
		return function (t, xa) {
			return curved(curve, t, xa);
		};
	}
	var ends = endPoints(q, side);
	var P = ends.P;
	var u = Geometry.unit(Geometry.sub(P, ends.R));
	if (q.length > 1) {
		dropZeroLines(q, side);
		setEndPoint(q, side, Geometry.sub(P, Geometry.mul(by, u)));
	}
	return function (t, xa) {
		return rigid(t.s, Geometry.sub(P, Geometry.mul(xa, u)), u);
	};
}

/**
 * The last curve of the side from its end, when the side is placed along it: a tip of the side is not quick and the
 * side ends with a curve.
 */
function sideCurve(q: Segment[], side: "start" | "end", T: SideTipPlaced[]): Cubic | undefined {
	if (
		!T.some(function (t) {
			return t.s.flexMode !== "quick";
		}) ||
		q.length < 2
	) {
		return undefined;
	}
	if (side === "end") {
		var last = q[q.length - 1],
			before = Geometry.segmentPoints(q[q.length - 2]);
		return last.op === "C" ? [last.p, last.c2, last.c1, before[before.length - 1]] : undefined;
	}
	var first = q[1];
	return first.op === "C" ? [Geometry.segmentPoints(q[0])[0], first.c1, first.c2, first.p] : undefined;
}

/**
 * ShortenAlong(q, side, curve, by): the last curve of the side cut at the time of the distance by along it
 * (\pgf@do@shorten@curvedend and \pgf@do@shorten@curvedstart, pgfmodulebending.code.tex 55-77, 320-345).
 */
function shortenAlong(q: Segment[], side: "start" | "end", curve: Curvilinear, by: number): void {
	var rest = Geometry.cubicSplit(curve.curve, curve.distanceToTime(by))[1];
	if (side === "end") {
		q[q.length - 1] = {op: "C", c1: rest[2], c2: rest[1], p: rest[0]};
		return;
	}
	q[0] = {op: "M", p: rest[0]};
	q[1] = {op: "C", c1: rest[1], c2: rest[2], p: rest[3]};
}

/**
 * The placement of a rigid tip whose origin is at o and whose x axis is u: the tip in its coordinates is slanted and
 * swapped, then turned and shifted (\pgf@arrow@drawer, pgfcorearrows.code.tex 887-912).
 */
export function rigid(s: TipState, o: Point, u: Point): TipPlacement {
	var M = function (p: Point): Point {
		var l = slanted(s, p);
		return {x: o.x + l.x * u.x - l.y * u.y, y: o.y + l.x * u.y + l.y * u.x};
	};
	return {
		point: M,
		outline: function (outline) {
			return outline.map(function (seg) {
				return Geometry.mapSegment(M, seg);
			});
		}
	};
}

/** The point of a tip slanted and swapped in its coordinates. */
function slanted(s: TipState, p: Point): Point {
	var y = s.swap ? -p.y : p.y;
	return {x: p.x + s.slant * y, y: y};
}

/**
 * The placement of a tip along the curve whose origin is at the distance xa from the end of the line
 * (\pgf@draw@curved, pgfmodulebending.code.tex 95-122): bend bends the tip along the curve; flex' turns it from its
 * tip end to its back end, and quick and flex from its visual tip end to its visual back end
 * (\pgf@arrow@drawer@rigid, 158-189): the tip end a and the point b = a + rigidity·(back − a) are put on the curve,
 * or, if they are the same length as TeX holds them (\ifdim: Sp), the tip end on the curve in the direction of the
 * tangent there.
 */
function curved(curve: Curvilinear, t: SideTipPlaced, xa: number): TipPlacement {
	var s = t.s;
	if (s.flexMode === "bend") {
		return bent(curve, t, xa);
	}
	var ends = s.flexMode === "flex'" ? {tip: t.g.tip, back: t.g.back} : ArrowTips.visualEnds(t.g);
	var a = ends.tip,
		b = s.rigidity * (ends.back - ends.tip) + ends.tip;
	var Q: Point, u: Point;
	if (TikzUtil.sameDimension(a, b)) {
		var tangent = tangentAt(curve, curve.distanceToTime(xa - a));
		Q = tangent.p;
		u = tangent.u;
	} else {
		// (\pgf@bending@do@flex, 239-254: \pgftransformarrow from the point of b to that of a)
		Q = curve.point(curve.distanceToTime(xa - a));
		u = Geometry.unit(Geometry.sub(Q, curve.point(curve.distanceToTime(xa - b))));
	}
	return rigid(s, Geometry.sub(Q, Geometry.mul(a, u)), u);
}

/**
 * The point of the curve at the time t and the direction toward the end of the line there; at the time 0 of a curve
 * whose first control point is its start, the direction from the second control point (or from the end, if that is
 * the start too) (\pgf@bending@do@tangent, \pgf@bending@possible@degenerate, pgfmodulebending.code.tex 191-237). The
 * time and the points are compared as TeX holds them (Sp, Geometry.equals): TeX holds the time as a dimension, and the
 * distance xa − a of a tip end at the end of the line is 0 there, not a remainder of the sums of the tip lengths.
 */
function tangentAt(curve: Curvilinear, t: number): {p: Point; u: Point} {
	var c = curve.curve;
	if (TikzUtil.sameDimension(t, 0) && Geometry.equals(c[0], c[1])) {
		var ref = Geometry.equals(c[0], c[2]) ? c[3] : c[2];
		return {p: c[0], u: Geometry.mul(-1, Geometry.unit(Geometry.sub(ref, c[0])))};
	}
	var r = curve.pointAndBack(t);
	return {p: r.p, u: Geometry.unit(r.back)};
}

/**
 * The placement of a bent tip: the point (x, y) of the tip, slanted and swapped, is the point of the bending mode of
 * the tip at the distance xa − x along the curve and −y across it, and its outline is transformed so
 * (\pgf@arrow@drawer@bend, \pgf@arrows@bending@hull, pgfmodulebending.code.tex 136-156, 263-298). The arcs of the tip
 * start at the point that the tip moves to (38-87).
 */
function bent(curve: Curvilinear, t: SideTipPlaced, xa: number): TipPlacement {
	var polar = ArrowTips.bendingMode(t.name) === "polar";
	var linear = function (p: Point): Point {
		var l = slanted(t.s, p);
		return {x: xa - l.x, y: -l.y};
	};
	var f = function (p: Point): Point {
		return polar ? curve.polar(p.x, p.y) : curve.orthogonal(p.x, p.y);
	};
	return {
		point: function (p) {
			return f(linear(p));
		},
		outline: function (outline) {
			return nonlinearPath(
				outline.map(function (seg) {
					return Geometry.mapSegment(linear, seg);
				}),
				f
			);
		}
	};
}

/** The end point of the side of the subpath, and its reference point. */
function endPoints(q: Segment[], side: "start" | "end"): {P: Point; R: Point} {
	var points: Point[] = [];
	for (var i = 0; i < q.length; i++) {
		points = points.concat(Geometry.segmentPoints(q[i]));
	}
	if (side === "end") {
		var P = points[points.length - 1];
		for (var j = points.length - 2; j >= 0; j--) {
			if (!Geometry.equals(points[j], P)) {
				return {P: P, R: points[j]};
			}
		}
		return {P: P, R: P};
	}
	var P0 = points[0];
	for (var k = 1; k < points.length; k++) {
		if (!Geometry.equals(points[k], P0)) {
			return {P: P0, R: points[k]};
		}
	}
	return {P: P0, R: P0};
}

/**
 * Removes the lines of length 0 at the side of the subpath, while another segment is left, so that the shortened
 * segment is the one from the reference point R (endPoints, which passes over them) to the end; else the line would
 * run on under the tip and back.
 */
function dropZeroLines(q: Segment[], side: "start" | "end"): void {
	// (a close has no point of its own: a line after it is not counted as of length 0)
	var zero = function (s: Segment, from: Point | undefined): boolean {
		return s.op === "L" && from !== undefined && Geometry.equals(s.p, from);
	};
	var endOf = function (i: number): Point | undefined {
		var ps = Geometry.segmentPoints(q[i]);
		return ps[ps.length - 1];
	};
	if (side === "end") {
		while (q.length > 2 && zero(q[q.length - 1], endOf(q.length - 2))) {
			q.pop();
		}
		return;
	}
	while (q.length > 2 && zero(q[1], endOf(0))) {
		q.splice(1, 1);
	}
}

/** Replaces the end point of the side of the subpath (the control points do not move). */
function setEndPoint(q: Segment[], side: "start" | "end", p: Point): void {
	if (side === "start") {
		q[0] = {op: "M", p: p};
		return;
	}
	var last = q[q.length - 1];
	switch (last.op) {
		case "M":
			q[q.length - 1] = {op: "M", p: p};
			break;
		case "L":
			q[q.length - 1] = {op: "L", p: p};
			break;
		case "C":
			q[q.length - 1] = {op: "C", c1: last.c1, c2: last.c2, p: p};
			break;
		case "Z":
			break;
	}
}
