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
 * The work that the typesetting did, for the tests that show a growth of it (measureCase of test/tikz-harness.mjs): the rules that the
 * parsers tried (Parser.apply, where backtracking repeats them), and the meanings that the expanding procedures
 * expanded (the emit of rule 5 of .claude/rules/macro-design.md). Two plain numbers, so that counting allocates nothing;
 * nothing reads them in the output.
 */
export const Work = {attempts: 0, expansions: 0};
