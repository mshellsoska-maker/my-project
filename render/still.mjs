import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const [sceneFile, out, t] = process.argv.slice(2); const root = path.dirname(new URL(import.meta.url).pathname);
const server = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0]); if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'text/javascript' }); fs.createReadStream(p).pipe(r); }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage({ viewport: { width: 1080, height: 1920 } }); pg.on('pageerror', e => console.error('PAGE ERROR', e.message));
await pg.goto(`http://127.0.0.1:${server.address().port}/${sceneFile}`); await pg.waitForFunction(() => window.sceneReady === true, null, { timeout: 60000 });
const s = Date.now(); await pg.evaluate(x => window.renderAt(x), Number(t)); await pg.screenshot({ path: out }); console.log('ms', Date.now() - s);
await b.close(); server.close();
