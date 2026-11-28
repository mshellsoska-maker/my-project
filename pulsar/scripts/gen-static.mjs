// Встраивает файлы Mini App (public/) в код Worker: src/static.js.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
const root = new URL('../public/', import.meta.url).pathname;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const files = {};
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : (files['/' + relative(root, p)] = { type: types[extname(p)] || 'application/octet-stream', body: readFileSync(p, 'utf8') }); });
walk(root);
writeFileSync(new URL('../src/static.js', import.meta.url), '// Автоматически сгенерировано scripts/gen-static.mjs из public/ — не редактировать вручную.\nexport const STATIC = ' + JSON.stringify(files) + ';\n');
console.log('static.js:', Object.keys(files).join(', '));
