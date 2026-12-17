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
 * The classes of MathJax that TikZJax needs (MathJaxClasses), as this module imports them, for a setup of MathJax by
 * imports without its loader: TikzHandler(RegisterHTMLHandler(adaptor), importedClasses), as MathJax's own handler
 * extensions are applied (section 39, policy-textmacros). The component does not import this module (it reads the
 * classes from the library of MathJax), so it has no copy of them.
 */

import {CHTML} from "@mathjax/src/js/output/chtml.js";
import {SVG} from "@mathjax/src/js/output/svg.js";
import {ChtmlWrapper} from "@mathjax/src/js/output/chtml/Wrapper.js";
import {SvgWrapper} from "@mathjax/src/js/output/svg/Wrapper.js";
import {TextParser} from "@mathjax/src/js/input/tex/textmacros/TextParser.js";
import {NewcommandUtil} from "@mathjax/src/js/input/tex/newcommand/NewcommandUtil.js";

import type {MathJaxClasses} from "./MathJaxClasses.js";

export const importedClasses: MathJaxClasses = {
	chtml: () => ({jax: CHTML, wrapper: ChtmlWrapper}),
	svg: () => ({jax: SVG, wrapper: SvgWrapper}),
	textParser: () => TextParser,
	newcommandUtil: () => NewcommandUtil
};
