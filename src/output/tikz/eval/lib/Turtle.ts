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

// The library turtle of the evaluation (Part II of docs/tikz_language_specification.html, section 25, the turtle): the
// keys that move a turtle on the path, each inserting its move into the path where it is used (InsertPath). A library
// of eval/lib/, the last layer of the evaluation.

import {illegalState, unknownKind} from "../../../../core/tikz/TikzError.js";
import {List} from "../../../../fp/List.js";
import {Option} from "../../../../fp/Option.js";
import {AST, isMissing} from "../../../../input/tikz/TikzNodes.js";
import type {Readable} from "../../../../input/tikz/TikzNodes.js";
import {Code} from "../../Env.js";
import type {KeyArg} from "../../Env.js";
import {DrawingContext} from "../../DrawingContext.js";
import {Keys} from "../../Keys.js";
import {Read, readAngle, withReadValue} from "../../Read.js";
import {insertPath} from "../Paths.js";

/** The fields of Γ of the turtle. */
interface TurtlePictureFields {
	// Γ.turtleDir: the direction of the turtle (degrees), which no group restores (\global\let, tikzlibraryturtle.code.tex
	// 53, 67), 90 at the start of each picture (section 38, issue-chains-picture)
	turtleDir: number;
}

declare module "../../DrawingContext.js" {
	interface DrawingContext extends TurtlePictureFields {}
}

DrawingContext.initializers.push(function (context) {
	var turtle: TurtlePictureFields = {turtleDir: 90};
	Object.assign(context, turtle);
});

// (turtle uses its keys under their path, /tikz/turtle/ (tikzlibraryturtle.code.tex 13); a key of /tikz/ after them is
// the same key: section 38, issue-turtle-keys)
Keys.define("/tikz/turtle", function (c, v) {
	withReadValue(c, v, (keys) => Keys.keys(c, keys, "/tikz/turtle/"));
});
Keys.define("/tikz/turtle/home", function (c) {
	turtleHome(c);
});
Keys.define("/tikz/turtle/forward", function (c, v) {
	turtleForward(c, "turtle/forward", v, 1);
});
// (back is forward with the negative distance, where TikZ uses the key turtle forward, which it does not have:
// tikzlibraryturtle.code.tex 40; section 38, issue-turtle-keys)
Keys.define("/tikz/turtle/back", function (c, v) {
	turtleForward(c, "turtle/back", v, -1);
});
Keys.define("/tikz/turtle/left", function (c, v) {
	turtleTurn(c, v, 1);
});
Keys.define("/tikz/turtle/right", function (c, v) {
	turtleTurn(c, v, -1);
});
Keys.define("/tikz/turtle/distance", function () {
	// (the value is kept by the key (.initial, tikzlibraryturtle.code.tex 19), which forward reads where it is used)
});

// (fd, bk, lt and rt: the keys forward, back, left and right with their full paths, given the value as it is, or no
// value, so that the default is the one of the key itself (fd/.style={forward={#1}} and the others,
// tikzlibraryturtle.code.tex 73-81); with their full paths, they work outside of turtle={…} too: section 38,
// issue-turtle-keys)
for (const [short, P] of [
	["fd", "/tikz/turtle/forward"],
	["bk", "/tikz/turtle/back"],
	["lt", "/tikz/turtle/left"],
	["rt", "/tikz/turtle/right"]
] as const) {
	Keys.embeddedCodes["/tikz/turtle/" + short] = Keys.native("turtle/" + short, (c) => turtleShort(c, P));
}

/** TurtleHome(): the move to (0,0) inserted into the path, and the direction 90 (tikzlibraryturtle.code.tex 25). */
/** @spec TurtleHome */
function turtleHome(c: DrawingContext): void {
	/** @branch TurtleHome[run] */
	insertPath(c, "turtle/home", pathValue([new AST.Path.Move(AST.pointCoord({x: 0, y: 0}))]));
	c.turtleDir = 90;
}

/**
 * TurtleForward(name, v, sign): the to of the style how by the distance v (its negative for sign -1) in the direction of
 * the turtle, inserted into the path (tikzlibraryturtle.code.tex 29-32, 38-41). TikZ writes the step as the polar coordinate
 * ++(θ:r); it is written as the point of xy that it is (r·cos θ, r·sin θ), in pt for a distance with a unit and in the
 * units of x and y for one without, so that the direction is the angle of TikZJax in any trig format (section 38,
 * issue-trig-format-rad). The distance is read where the key is used.
 */
/** @spec TurtleForward */
function turtleForward(c: DrawingContext, name: string, v: Readable<AST.Expr>, sign: 1 | -1): void {
	/** @branch TurtleForward[run] */
	var r = Read.eval(c, v);
	var a = (c.turtleDir * Math.PI) / 180;
	var u: AST.MadeUnit = r.u ? "pt" : "";
	var step = new AST.CoordExpr(
		"++",
		new AST.Coord(
			Option.empty,
			new AST.XY(AST.numberExpr(sign * r.v * Math.cos(a), u), AST.numberExpr(sign * r.v * Math.sin(a), u), Option.empty)
		)
	);
	var to = new AST.Path.To(
		new AST.ToSpec(
			List.fromArray([new AST.Options(Code.keys("/tikz/turtle/how"))]),
			List.empty,
			new AST.Target(new AST.ToTargetSpec(new Option.Some<AST.CoordExprType>(step), Option.empty))
		)
	);
	insertPath(c, name, pathValue([to]));
}

/**
 * TurtleTurn(v, sign): the direction of the turtle turned by the angle v (90 of TikZJax without a value) to the left,
 * or to the right for sign -1 (tikzlibraryturtle.code.tex 46-55, 59-69). TikZ takes 360 once from a direction over
 * 360 and adds it once to a negative one, which is the same direction: the sum is kept as it is.
 */
/** @spec TurtleTurn */
function turtleTurn(c: DrawingContext, v: KeyArg<AST.Expr> | AST.Missing, sign: 1 | -1): void {
	/** @branch TurtleTurn[run] */
	var a = withReadValue(c, v, function (x: AST.Expr | AST.Missing): number {
		if (isMissing(x)) {
			/** @branch TurtleTurn[if v = Missing] */
			return 90;
		} else {
			/** @branch TurtleTurn[else of if v = Missing] */
			return readAngle(c, x);
		}
	});
	c.turtleDir += sign * a;
}

/**
 * TurtleShort(P): the code of a short key: its value passed on to the key P (PassOn, as TikZ's fd/.style={forward=
 * {#1}}), or the key P without a value, which takes the default of P (ApplyKey). TikZJax gives no computed value to
 * such a code (Keys.currentText).
 */
/** @spec TurtleShort */
function turtleShort(c: DrawingContext, P: string): void {
	/** @branch TurtleShort[run] */
	var V = Keys.currentValue(c);
	switch (V.kind) {
		case "missing":
			/** @branch TurtleShort[case V: Missing] */
			Keys.applyKey(c, P, V);
			return;
		case "text":
			/** @branch TurtleShort[case V: 文字] */
			Keys.passOn(c, V, [P]);
			return;
		case "made":
			throw illegalState("a computed value given to a short key of the turtle");
		default:
			throw unknownKind(V);
	}
}

/** The value of insert path of the elements es, made directly. */
function pathValue(es: AST.PathElemType[]): AST.PathValue {
	return new AST.PathValue(List.fromArray(es));
}
