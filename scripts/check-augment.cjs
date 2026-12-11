/*
 *  Checks that every method that the layers of src/output/tikz/eval/ declare for the AST
 *  classes (by declaration merging) is provided at runtime, by augment() or by the class itself, for
 *  every class that can be made (not abstract). The type of augment() checks the methods that are
 *  given, but not that none is missing.
 *
 *  Usage:  node scripts/check-augment.cjs     (part of pnpm typecheck and pnpm build)
 */
const ts = require('typescript');
const path = require('path');

const root = path.resolve(__dirname, '..');
const config = ts.getParsedCommandLineOfConfigFile(
  path.join(root, 'tsconfig.json'),
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    }
  }
);
const program = ts.createProgram(config.fileNames, config.options);
const checker = program.getTypeChecker();

const resolve = (sym) => (sym && sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym);
const nameOf = (sym) => checker.getFullyQualifiedName(sym).replace(/^".*"\./, '');
const symbolOf = (expr) => resolve(checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expr) ? expr.name : expr));
const lineOf = (node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;

let errors = 0;
const error = (message) => {
  console.log('check-augment: ' + message);
  errors++;
};

// The array literal in an expression such as ([...] satisfies T[]).
function arrayLiteralOf(node) {
  while (ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) || ts.isAsExpression(node)) {
    node = node.expression;
  }
  return ts.isArrayLiteralExpression(node) ? node : undefined;
}

/**
 * Checks the AST classes of the nodes file (e.g. src/input/tikz/TikzNodes.ts) against the declarations
 * and the augment calls of the augment files (e.g. the layers of src/output/tikz/eval/ and of its lib/),
 * together.
 */
function check(nodesPath, augmentPaths) {
  const nodesFile = program.getSourceFile(path.join(root, nodesPath));
  const nodesName = path.basename(nodesPath);
  const moduleSuffix = '/' + nodesName.replace(/\.ts$/, '.js');

  // the classes of the nodes file: their base, own members, declared and provided methods
  const classes = new Map();
  (function visit(node) {
    if (ts.isClassDeclaration(node) && node.name) {
      const own = new Set();
      for (const member of node.members) {
        if (member.name) own.add(member.name.getText());
        if (ts.isConstructorDeclaration(member) && member.body) {
          member.body.forEachChild(function assigned(n) {
            if (
              ts.isBinaryExpression(n) &&
              n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              ts.isPropertyAccessExpression(n.left) &&
              n.left.expression.kind === ts.SyntaxKind.ThisKeyword
            ) {
              own.add(n.left.name.text);
            }
            n.forEachChild(assigned);
          });
        }
      }
      let base;
      for (const clause of node.heritageClauses || []) {
        if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
          let expr = clause.types[0].expression;
          while (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr)) expr = expr.expression;
          const sym = symbolOf(expr);
          base = sym ? nameOf(sym) : expr.getText();
        }
      }
      const isAbstract = (node.modifiers || []).some((m) => m.kind === ts.SyntaxKind.AbstractKeyword);
      classes.set(nameOf(checker.getSymbolAtLocation(node.name)), {
        base,
        own,
        isAbstract,
        line: lineOf(node),
        declared: new Set(),
        provided: new Set()
      });
    }
    node.forEachChild(visit);
  })(nodesFile);

  // the declared methods (in declare module ".../<nodes>.js") and the provided ones (augment calls), in each file
  augmentPaths.forEach(visitFile);

  function visitFile(augmentPath) {
    const augmentName = path.basename(augmentPath);
    visitNode(program.getSourceFile(path.join(root, augmentPath)), augmentName);
  }

  function visitNode(node, augmentName) {
    const visit = (n) => visitNode(n, augmentName);
    if (ts.isInterfaceDeclaration(node)) {
      let inNodes = false;
      for (let p = node.parent; p; p = p.parent) {
        if (ts.isModuleDeclaration(p) && ts.isStringLiteral(p.name) && p.name.text.endsWith(moduleSuffix))
          inNodes = true;
      }
      if (inNodes) {
        const name = nameOf(checker.getSymbolAtLocation(node.name));
        const cls = classes.get(name);
        if (!cls) {
          error(`the declarations of ${name} (${augmentName}:${lineOf(node)}) are not of a class`);
        } else {
          for (const member of node.members) cls.declared.add(member.name.getText());
          for (const clause of node.heritageClauses || []) {
            for (const t of clause.types) {
              for (const p of checker.getTypeAtLocation(t).getProperties()) cls.declared.add(p.name);
            }
          }
        }
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.getText() === 'augment' &&
      ts.isObjectLiteralExpression(node.arguments[1])
    ) {
      const keys = node.arguments[1].properties.map((p) => p.name.getText());
      const sym = symbolOf(node.arguments[0]);
      const cls = sym && classes.get(nameOf(sym));
      if (cls) {
        for (const key of keys) cls.provided.add(key);
      } else if (!dynamicAugment(node, keys, augmentName) && !eachClassAugment(node, keys, augmentName)) {
        error(`augment of an unknown class at ${augmentName}:${lineOf(node)}`);
      }
    }
    node.forEachChild(visit);
  }

  // augment(Namespace[def[0]], ...) inside ([[name, ...], ...]).forEach(function (def) {...}):
  // the classes are the members of the namespace named in the table.
  function dynamicAugment(call, keys, augmentName) {
    const arg = call.arguments[0];
    if (!ts.isElementAccessExpression(arg)) return false;
    let forEach = call.parent;
    while (
      forEach &&
      !(
        ts.isCallExpression(forEach) &&
        ts.isPropertyAccessExpression(forEach.expression) &&
        forEach.expression.name.text === 'forEach' &&
        arrayLiteralOf(forEach.expression.expression)
      )
    ) {
      forEach = forEach.parent;
    }
    if (!forEach) return false;
    // the namespace that is indexed (AST.ObjectBox.Curve.Modifier)
    const namespace = arg.expression.getText();
    for (const row of arrayLiteralOf(forEach.expression.expression).elements) {
      const name = namespace + '.' + row.elements[0].text;
      const cls = classes.get(name);
      if (!cls) error(`the table at ${augmentName}:${lineOf(row)} names an unknown class ${name}`);
      else for (const key of keys) cls.provided.add(key);
    }
    return true;
  }

  // augment(klass, ...) inside [AST.A, AST.B].forEach(function (klass) {...}): the classes are the elements of the
  // array, each of which is given the methods.
  function eachClassAugment(call, keys, augmentName) {
    const arg = call.arguments[0];
    if (!ts.isIdentifier(arg)) return false;
    let fn = call.parent;
    while (fn && !(ts.isFunctionExpression(fn) || ts.isArrowFunction(fn))) fn = fn.parent;
    if (!fn || !fn.parameters[0] || fn.parameters[0].name.getText() !== arg.text) return false;
    const forEach = fn.parent;
    if (
      !(
        ts.isCallExpression(forEach) &&
        ts.isPropertyAccessExpression(forEach.expression) &&
        forEach.expression.name.text === 'forEach' &&
        arrayLiteralOf(forEach.expression.expression)
      )
    ) {
      return false;
    }
    for (const element of arrayLiteralOf(forEach.expression.expression).elements) {
      const sym = symbolOf(element);
      const cls = sym && classes.get(nameOf(sym));
      if (!cls) error(`the classes at ${augmentName}:${lineOf(element)} name an unknown class ${element.getText()}`);
      else for (const key of keys) cls.provided.add(key);
    }
    return true;
  }

  // every class that can be made must provide every declared method of it and its bases
  for (const [name, cls] of classes) {
    if (cls.isAbstract) continue;
    const declared = new Set(),
      provided = new Set();
    for (let n = name; n && classes.has(n); n = classes.get(n).base) {
      const c = classes.get(n);
      c.declared.forEach((m) => declared.add(m));
      c.provided.forEach((m) => provided.add(m));
      c.own.forEach((m) => provided.add(m));
    }
    const missing = [...declared].filter((m) => !provided.has(m));
    if (missing.length) error(`${name} (${nodesName}:${cls.line}) does not provide ${missing.join(', ')}`);
  }
}

// (the layers of the evaluation of TikZ, each of which adds its methods, and the libraries of its last layer, lib/)
const tikzEval = 'src/output/tikz/eval';
const tsFiles = (dir) =>
  require('fs')
    .readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => dir + '/' + f);
check('src/input/tikz/TikzNodes.ts', [...tsFiles(tikzEval), ...tsFiles(tikzEval + '/lib')]);

if (errors) {
  process.exitCode = 1;
} else {
  console.log('check-augment: every declared method is provided');
}
