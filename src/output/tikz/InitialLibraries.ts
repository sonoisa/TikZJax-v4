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
 * The libraries that TikZJax has loaded from the start, as the manual has in its preamble
 * (pgfmanual-en-main-preamble.tex 33): section 38, issue-initial-libraries. A module without imports, so that the
 * tests read the same list (test/tikz/reference-template.mjs declares it in the documents of TikZ).
 */
export const INITIAL_LIBRARIES: readonly string[] = ["arrows.meta", "bending", "positioning", "mindmap"];
