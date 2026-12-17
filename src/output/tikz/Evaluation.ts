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

// The evaluation of the AST (Part II of docs/tikz_language_specification.html): the layers of eval/ add the methods
// of the evaluation to the classes of the AST when they are loaded. This module loads them all, so that the output
// of MathJax (CHTMLWrappers, SVGWrappers) and the configuration have the whole evaluation; the layers and their order
// are in eval/Kinds.ts.

import "./eval/Kinds.js";
import "./eval/Values.js";
import "./eval/NumberPrinting.js";
import "./eval/Coordinates.js";
import "./eval/Scopes.js";
import "./eval/Paths.js";
import "./eval/Arrows.js";
import "./eval/Decorating.js";
import "./eval/PathUses.js";
import "./eval/Plots.js";
import "./eval/Nodes.js";
import "./eval/Connections.js";
import "./eval/Statements.js";
import "./eval/lib/Mindmap.js";
import "./eval/lib/Chains.js";
import "./eval/lib/Automata.js";
import "./eval/lib/Angles.js";
import "./eval/lib/Turtle.js";
import "./eval/lib/Folding.js";
import "./eval/lib/Backgrounds.js";
import "./eval/lib/Spy.js";
import "./eval/lib/Shadows.js";
import "./eval/lib/Views.js";
import "./eval/lib/Intersections.js";
import "./eval/lib/Calendar.js";
import "./eval/lib/DataVisualization.js";
import "./eval/lib/Animations.js";
import "./eval/lib/Rdf.js";
import "./eval/lib/GraphDrawing.js";
import "./eval/lib/TextEffects.js";
import {defineMeaningReads} from "./Macros.js";
import {Keys} from "./Keys.js";
import {printNumber} from "./eval/NumberPrinting.js";
import {graphAnchorOf, graphList, lineAnchor} from "./eval/Connections.js";
import {mathIndex} from "./eval/lib/MathLibrary.js";

// (the readings of the meanings, procedures of the layers that read the keys and the values, which import Macros.ts:
// given here, where those layers are loaded, so that Macros.ts imports none of them)
defineMeaningReads({
	keyValueText: Keys.keyValueText,
	printNumber: printNumber,
	lineAnchor: lineAnchor,
	graphAnchorOf: graphAnchorOf,
	graphList: graphList,
	mathIndex: mathIndex
});

export {evaluateAtPage, pageContext} from "./eval/Statements.js";
export {textEvaluation} from "./eval/Nodes.js";
