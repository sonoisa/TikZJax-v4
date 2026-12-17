# TikZJax v4
 -- TikZ extension for **MathJax version 4** --

----
TikZJax is a TikZ extension for **MathJax version 4**.
It draws TikZ pictures written in a web page, in the math of the page.

- MathJax: https://www.mathjax.org/
- TikZ and PGF: https://github.com/pgf-tikz/pgf

This software is under development.

## Rendering samples

[View TikZJax rendering samples from the PGF manual](https://sonoisa.github.io/tikzjax-v4/samples/samples-from-pgfmanual/)

## Installation instructions

TikZJax needs MathJax's `textmacros` package, which reads the texts of the nodes.

### Using TikZJax-v4 from a CDN

1. In your html, configure MathJax to load textmacros and tikz.js.
```
<script>
  MathJax = {
    loader: {
      load: ['[tex]/textmacros', '[custom]/tikz.js'],
      paths: {custom: 'https://cdn.jsdelivr.net/gh/sonoisa/TikZJax-v4/build/'}
    },
    tex: {
      packages: {'[+]': ['textmacros', 'tikz']}
    }
  };
</script>
<script id="MathJax-script" async src="https://cdn.jsdelivr.net/npm/mathjax@4/tex-svg.js"></script>
<!-- <script id="MathJax-script" async src="https://cdn.jsdelivr.net/npm/mathjax@4/tex-chtml.js"></script> -->
```


### Hosting your own copy of TikZJax-v4

(ref. samples/sample-tikzjax-v4-svg.html for the SVG output, samples/sample-tikzjax-v4-chtml.html for the CHTML output)

1. Download build/tikz.js. The rest of the files are not necessary for use.

2. In your html, configure MathJax to load the tikz.js you downloaded.
```
<script>
  MathJax = {
    loader: {
      load: ['[tex]/textmacros', '[custom]/tikz.js'],
      paths: {custom: '.'}  // specify the path where tikz.js is located.
                            // This example assumes that tikz.js is in the same place as html.
    },
    tex: {
      packages: {'[+]': ['textmacros', 'tikz']}
    }
  };
</script>
<script id="MathJax-script" async src="https://cdn.jsdelivr.net/npm/mathjax@4/tex-svg.js"></script>
```

TikZJax must be loaded before MathJax typesets the page, as in the examples above.


## Writing pictures

Write a picture in the math of the page, with `tikzpicture` or `\tikz`:
```
\[
\begin{tikzpicture}
  \draw[thin,dotted] (-3,-3) grid (3,3);
  \draw[->] (-3,0) -- (3,0);
  \draw[->] (0,-3) -- (0,3);
  \draw[very thick, blue] (-2,-2) -- (-2,2) -- (2,2) -- (2,-2) -- cycle;
\end{tikzpicture}
\]
```

TikZJax supports the examples of the PGF/TikZ manual and common usage. The language it reads, and where it
differs from TikZ, is specified in docs/tikz_language_specification.html.


## Supported MathJax Functions

- Supported MathJax version: 4.1.3+
- Supported Renderers:
    - SVG
    - CHTML
- Accessibility (speech and braille) is not supported yet.


## For Developers

### How to build tikz.js
```
$ git clone https://github.com/sonoisa/TikZJax-v4 TikZJax-v4
$ cd TikZJax-v4
$ pnpm install
$ pnpm clean
$ pnpm build
```

The sources are written in TypeScript. `pnpm build` compiles them with `tsc` into build/js/ and packs them into build/tikz.js with the MathJax 4 component build system (`@mathjax/src/components/bin/pack`; the configuration is in components/tikz/config.json). `pnpm typecheck` only checks the types.

The design is described in docs/tikz_architecture.html, and the shapes and the AST in docs/tikz_ast_and_shapes.html.


### How to test
```
$ pnpm test
```

`pnpm test` builds tikz.js and runs the checks of the design and of the specification, the unit tests, the browser test, and the comparisons with TikZ. The comparisons draw each case with real TikZ (`latex` and `dvisvgm` from TeX Live with the pgf package) and compare the pictures. Some of the commands:

- `pnpm test:tikz:unit`: the unit tests (test/tikz-unit/).
- `pnpm test:tikz:browser`: renders the test pages in a browser.
- `node test/tikz-results.mjs run <name>`: runs the whole suite and keeps its results under the name;
  `node test/tikz-results.mjs diff <a> <b>` shows the cases whose results differ.

To check the rendering visually, open test/test-tikzjax-v4.html in a browser (serve the repository directory with a local web server).


## License

TikZJax is licensed under the Apache License, Version 2.0. Some files are derived from PGF/TikZ, used under the LaTeX Project Public License 1.3c; see NOTICE.
