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
 *    tex/generic/pgf/frontendlayer/tikz/libraries/tikzlibraryfolding.code.tex
 *  Original work: Copyright (c) Till Tantau and the PGF/TikZ authors, and Copyright (c) Nico Van Cleemput
 *    (tikzlibraryfolding.code.tex), used under the LaTeX Project Public License 1.3c
 *    (https://www.latex-project.org/lppl/lppl-1-3c/).
 *  Original source: https://github.com/pgf-tikz/pgf (tag 3.1.12)
 *  Changes: ported from TeX to TypeScript for MathJax; the keys of the faces and the codes that numbered faces gives
 *    them, as a table of declarations.
 *  This is a modified version and is not the original PGF/TikZ.
 */

// The declarations of the keys of the faces of the library folding (section 35 of docs/tikz_language_specification.html,
// the nets of paper): the one list of the faces, which the rows of their keys (TikzParser), the table of their codes
// (Λ.foldingFaces, a table of values by names of section 22) and the code numbered faces read.

import {illegalState} from "../../core/tikz/TikzError.js";

/**
 * FOLDING_FACE_DECLARATIONS: the keys of /tikz/ of the codes of the faces, face 1 to face 92, by their names, each with
 * the code that numbered faces gives it (the node of its number), and the lines of its key and of its code of numbered
 * faces in tikzlibraryfolding.code.tex (\tikzoption{face N}{\def…{#1}}, 314-405; numbered faces, 502-594). A face has
 * no initial code (the empty code of TikZ draws nothing: 408-499).
 */
export const FOLDING_FACE_DECLARATIONS = {
	"face 1": {numbered: "\\node{1};"}, // (314, 503)
	"face 2": {numbered: "\\node{2};"}, // (315, 504)
	"face 3": {numbered: "\\node{3};"}, // (316, 505)
	"face 4": {numbered: "\\node{4};"}, // (317, 506)
	"face 5": {numbered: "\\node{5};"}, // (318, 507)
	"face 6": {numbered: "\\node{6};"}, // (319, 508)
	"face 7": {numbered: "\\node{7};"}, // (320, 509)
	"face 8": {numbered: "\\node{8};"}, // (321, 510)
	"face 9": {numbered: "\\node{9};"}, // (322, 511)
	"face 10": {numbered: "\\node{10};"}, // (323, 512)
	"face 11": {numbered: "\\node{11};"}, // (324, 513)
	"face 12": {numbered: "\\node{12};"}, // (325, 514)
	"face 13": {numbered: "\\node{13};"}, // (326, 515)
	"face 14": {numbered: "\\node{14};"}, // (327, 516)
	"face 15": {numbered: "\\node{15};"}, // (328, 517)
	"face 16": {numbered: "\\node{16};"}, // (329, 518)
	"face 17": {numbered: "\\node{17};"}, // (330, 519)
	"face 18": {numbered: "\\node{18};"}, // (331, 520)
	"face 19": {numbered: "\\node{19};"}, // (332, 521)
	"face 20": {numbered: "\\node{20};"}, // (333, 522)
	"face 21": {numbered: "\\node{21};"}, // (334, 523)
	"face 22": {numbered: "\\node{22};"}, // (335, 524)
	"face 23": {numbered: "\\node{23};"}, // (336, 525)
	"face 24": {numbered: "\\node{24};"}, // (337, 526)
	"face 25": {numbered: "\\node{25};"}, // (338, 527)
	"face 26": {numbered: "\\node{26};"}, // (339, 528)
	"face 27": {numbered: "\\node{27};"}, // (340, 529)
	"face 28": {numbered: "\\node{28};"}, // (341, 530)
	"face 29": {numbered: "\\node{29};"}, // (342, 531)
	"face 30": {numbered: "\\node{30};"}, // (343, 532)
	"face 31": {numbered: "\\node{31};"}, // (344, 533)
	"face 32": {numbered: "\\node{32};"}, // (345, 534)
	"face 33": {numbered: "\\node{33};"}, // (346, 535)
	"face 34": {numbered: "\\node{34};"}, // (347, 536)
	"face 35": {numbered: "\\node{35};"}, // (348, 537)
	"face 36": {numbered: "\\node{36};"}, // (349, 538)
	"face 37": {numbered: "\\node{37};"}, // (350, 539)
	"face 38": {numbered: "\\node{38};"}, // (351, 540)
	"face 39": {numbered: "\\node{39};"}, // (352, 541)
	"face 40": {numbered: "\\node{40};"}, // (353, 542)
	"face 41": {numbered: "\\node{41};"}, // (354, 543)
	"face 42": {numbered: "\\node{42};"}, // (355, 544)
	"face 43": {numbered: "\\node{43};"}, // (356, 545)
	"face 44": {numbered: "\\node{44};"}, // (357, 546)
	"face 45": {numbered: "\\node{45};"}, // (358, 547)
	"face 46": {numbered: "\\node{46};"}, // (359, 548)
	"face 47": {numbered: "\\node{47};"}, // (360, 549)
	"face 48": {numbered: "\\node{48};"}, // (361, 550)
	"face 49": {numbered: "\\node{49};"}, // (362, 551)
	"face 50": {numbered: "\\node{50};"}, // (363, 552)
	"face 51": {numbered: "\\node{51};"}, // (364, 553)
	"face 52": {numbered: "\\node{52};"}, // (365, 554)
	"face 53": {numbered: "\\node{53};"}, // (366, 555)
	"face 54": {numbered: "\\node{54};"}, // (367, 556)
	"face 55": {numbered: "\\node{55};"}, // (368, 557)
	"face 56": {numbered: "\\node{56};"}, // (369, 558)
	"face 57": {numbered: "\\node{57};"}, // (370, 559)
	"face 58": {numbered: "\\node{58};"}, // (371, 560)
	"face 59": {numbered: "\\node{59};"}, // (372, 561)
	"face 60": {numbered: "\\node{60};"}, // (373, 562)
	"face 61": {numbered: "\\node{61};"}, // (374, 563)
	"face 62": {numbered: "\\node{62};"}, // (375, 564)
	"face 63": {numbered: "\\node{63};"}, // (376, 565)
	"face 64": {numbered: "\\node{64};"}, // (377, 566)
	"face 65": {numbered: "\\node{65};"}, // (378, 567)
	"face 66": {numbered: "\\node{66};"}, // (379, 568)
	"face 67": {numbered: "\\node{67};"}, // (380, 569)
	"face 68": {numbered: "\\node{68};"}, // (381, 570)
	"face 69": {numbered: "\\node{69};"}, // (382, 571)
	"face 70": {numbered: "\\node{70};"}, // (383, 572)
	"face 71": {numbered: "\\node{71};"}, // (384, 573)
	"face 72": {numbered: "\\node{72};"}, // (385, 574)
	"face 73": {numbered: "\\node{73};"}, // (386, 575)
	"face 74": {numbered: "\\node{74};"}, // (387, 576)
	"face 75": {numbered: "\\node{75};"}, // (388, 577)
	"face 76": {numbered: "\\node{76};"}, // (389, 578)
	"face 77": {numbered: "\\node{77};"}, // (390, 579)
	"face 78": {numbered: "\\node{78};"}, // (391, 580)
	"face 79": {numbered: "\\node{79};"}, // (392, 581)
	"face 80": {numbered: "\\node{80};"}, // (393, 582)
	"face 81": {numbered: "\\node{81};"}, // (394, 583)
	"face 82": {numbered: "\\node{82};"}, // (395, 584)
	"face 83": {numbered: "\\node{83};"}, // (396, 585)
	"face 84": {numbered: "\\node{84};"}, // (397, 586)
	"face 85": {numbered: "\\node{85};"}, // (398, 587)
	"face 86": {numbered: "\\node{86};"}, // (399, 588)
	"face 87": {numbered: "\\node{87};"}, // (400, 589)
	"face 88": {numbered: "\\node{88};"}, // (401, 590)
	"face 89": {numbered: "\\node{89};"}, // (402, 591)
	"face 90": {numbered: "\\node{90};"}, // (403, 592)
	"face 91": {numbered: "\\node{91};"}, // (404, 593)
	"face 92": {numbered: "\\node{92};"} // (405, 594)
} as const satisfies Record<string, {numbered: string}>;

/** The name of a key of a face (FOLDING_FACE_DECLARATIONS). */
export type FoldingFaceName = keyof typeof FOLDING_FACE_DECLARATIONS;

/** The names of the keys of the faces, in the order of their declarations (face 1 first). */
export const FOLDING_FACE_NAMES = Object.keys(FOLDING_FACE_DECLARATIONS) as FoldingFaceName[];

/** The key of the face of the number i (1 to 92), as a net names its faces by their numbers. */
export function foldingFaceName(i: number): FoldingFaceName {
	// (the declarations are in the order of the numbers: face 1 first)
	var n = FOLDING_FACE_NAMES[i - 1];
	if (n === undefined || n !== `face ${i}`) {
		throw illegalState(`a net reads the face ${i}, which has no key`);
	}
	return n;
}
