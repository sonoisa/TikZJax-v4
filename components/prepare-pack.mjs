// Copies components/<name>/config.json into the tree that tsc wrote
// (build/js/components/<name>/), so that the MathJax packer bundles the
// compiled files. The paths in config.json are relative to the component
// directory; "dist" is moved so that the bundle still goes to build/.
//
// Usage: node components/prepare-pack.mjs <name>
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const name = process.argv[2];
if (!name) throw new Error('usage: node components/prepare-pack.mjs <name>');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'components', name);
const out = path.join(root, 'build', 'js', 'components', name);

const config = JSON.parse(fs.readFileSync(path.join(src, 'config.json'), 'utf8'));
const dist = path.resolve(src, config.webpack.dist);
config.webpack.dist = path.relative(out, dist);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'config.json'), JSON.stringify(config, null, 2) + '\n');
