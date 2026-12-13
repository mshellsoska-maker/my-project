// node tools/orient.mjs <file.glb> [models|models_raw] <out.png>  -> orientation check image for models/registry.json
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [file, dirn = 'models', out = `/tmp/orient_${file}.png`] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage({ viewport: { width: 1200, height: 520 } });
await pg.goto(`http://127.0.0.1:${srv.address().port}/tools/orient.html?m=${file}&dir=${dirn}`); await pg.waitForFunction(() => window.sceneReady === true, null, { timeout: 60000 });
await pg.screenshot({ path: out }); await b.close(); srv.close(); console.log(out);
