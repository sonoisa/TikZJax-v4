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

import './preload.js';
import {usedPackages, TikzHandler} from '../../src/core/tikz/TikzConfiguration.js';

import type {MathJaxClasses} from '../../src/output/tikz/MathJaxClasses.js';
// the global MathJax object
import {MathJax} from '@mathjax/src/js/components/global.js';
import type {Loader as MathJaxLoader} from '@mathjax/src/js/components/loader.js';
import type {MathJaxObject as MathJaxStartupObject} from '@mathjax/src/js/components/startup.js';
import type {Package as MathJaxPackage} from '@mathjax/src/js/components/package.js';
import type {CHTML} from '@mathjax/src/js/output/chtml.js';
import type {SVG} from '@mathjax/src/js/output/svg.js';
import type {ChtmlWrapper} from '@mathjax/src/js/output/chtml/Wrapper.js';
import type {SvgWrapper} from '@mathjax/src/js/output/svg/Wrapper.js';
import type {TextParser} from '@mathjax/src/js/input/tex/textmacros/TextParser.js';
import type {NewcommandUtil} from '@mathjax/src/js/input/tex/newcommand/NewcommandUtil.js';

/**
 * The part of the MathJax library (MathJax._) that is read here. The loader is there when MathJax is
 * loaded by its components; the output jax and the base of its wrappers are there after the output jax is loaded
 * (preload.js makes the objects that hold them); the parser of the text mode is there after textmacros is loaded
 * (input/tex has it; with input/tex-base, this component loads it below); the utilities of newcommand are there after
 * newcommand is loaded (input/tex has it; else autoload, where the page has it, loads it at a \def that MathJax reads).
 */
interface MathJaxLibrary {
  components: {
    loader: {Loader?: typeof MathJaxLoader};
    package: {Package: typeof MathJaxPackage};
  };
  input?: {
    tex?: {
      textmacros?: {TextParser?: {TextParser?: typeof TextParser}};
      newcommand?: {NewcommandUtil?: {NewcommandUtil?: typeof NewcommandUtil}};
    };
  };
  output: {
    chtml: {Wrapper: {ChtmlWrapper?: typeof ChtmlWrapper}};
    chtml_ts: {CHTML?: typeof CHTML};
    svg: {Wrapper: {SvgWrapper?: typeof SvgWrapper}};
    svg_ts: {SVG?: typeof SVG};
  };
}
const library = MathJax._ as MathJaxLibrary;

//
//  The classes of MathJax that TikZJax needs (MathJaxClasses), read from the library of MathJax when they are needed:
//    an output that the menu loads later, and textmacros loaded below, have them then.
//
const mathjaxClasses: MathJaxClasses = {
  textParser: () => library.input?.tex?.textmacros?.TextParser?.TextParser,
  newcommandUtil: () => library.input?.tex?.newcommand?.NewcommandUtil?.NewcommandUtil,
  chtml: () => {
    const jax = library.output.chtml_ts.CHTML,
      wrapper = library.output.chtml.Wrapper.ChtmlWrapper;
    return jax === undefined || wrapper === undefined ? undefined : {jax, wrapper};
  },
  svg: () => {
    const jax = library.output.svg_ts.SVG,
      wrapper = library.output.svg.Wrapper.SvgWrapper;
    return jax === undefined || wrapper === undefined ? undefined : {jax, wrapper};
  }
};

//
//  The documents that the startup of MathJax makes have the nodes of TikZJax and their wrappers, and tell TikZJax each
//    compile of a math item and each convert (TikzHandler), as the a11y components extend them (a11y/assistive-mml.js),
//    so that the commands of the page act once when MathJax compiles a math again.
//
const {startup} = MathJax as Partial<Pick<MathJaxStartupObject, 'startup'>>;
if (startup) {
  startup.extendHandler((handler) => TikzHandler(handler, mathjaxClasses));
}

const {Loader} = library.components.loader;
if (Loader) {
  //
  //  Record the version information for this component (the name depends on how it was loaded,
  //    e.g. '[custom]/tikz.js'), so that the loader does not warn about it.
  //
  const {Package} = library.components.package;
  for (const name of Package.packages.keys()) {
    if (/(^|\/)tikz(\.js)?$/.test(name)) {
      Loader.saveVersion(name);
    }
  }

  //
  //  TikZJax uses textmacros and color of the MathJax of the page (section 39, policy-textmacros): they are loaded
  //    here, a load nested in that of this component, which the loader waits for before the startup; the package
  //    tikz enables them (TikzConfiguration.ts). A component that the loader has (input/tex provides textmacros,
  //    even before it is loaded) is not loaded again, which the loader would warn about.
  //
  const components = usedPackages.map((name) => '[tex]/' + name).filter((name) => !Package.packages.has(name));
  Loader.load(...components).catch((err: unknown) => console.log('Caught', err));
}
