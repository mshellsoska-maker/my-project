// Profile cover (3:4, 1080x1440) from a story frame + title. NOT inserted into the video.
// node tools/cover.mjs <production dir name> <t (cold-open clock if pre)> <badge> "<TITLE with {accent}>" <out.png> [real]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [prod, t, badge, title, out, kind] = process.argv.slice(2); // kind 'real' → no FICTIONAL chip
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage({ viewport: { width: 720, height: 1280 }, deviceScaleFactor: 1.5 });
pg.on('pageerror', e => console.error('PAGE ERROR', e.message));
await pg.goto(`http://127.0.0.1:${srv.address().port}/story.html?tl=prod/${prod}/timeline.json`);
await pg.waitForFunction(() => window.sceneReady === true, null, { timeout: 60000 });
await pg.evaluate(x => window.renderAt(x), Number(t));
await pg.evaluate(([badge, title, kind]) => {
  for (const el of document.body.children) if (el.tagName !== 'CANVAS' && el.tagName !== 'SCRIPT') el.style.visibility = 'hidden'; else if (el.tagName === 'CANVAS') el.style.filter = 'brightness(1.45) saturate(1.15)';
  const st = document.createElement('style'); st.textContent = `
  #cv { position: absolute; left: 0; top: 160px; width: 720px; height: 960px; pointer-events: none; }
  #cv .sh { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(5,6,12,.8) 0%, rgba(5,6,12,.35) 38%, rgba(5,6,12,0) 55%, rgba(5,6,12,0) 85%, rgba(5,6,12,.5) 100%); }
  #cv .bd { position: absolute; left: 36px; top: 36px; padding: 10px 22px; background: #ff3b4a; color: #fff; border: 5px solid #05060c; border-radius: 14px; font: 900 30px Unb; letter-spacing: 1px; }
  #cv .fx { position: absolute; right: 36px; top: 48px; padding: 6px 12px; background: rgba(5,6,12,.7); color: #fff; border-radius: 8px; font: 800 15px Unb; letter-spacing: 2px; }
  #cv .tx { position: absolute; left: 30px; right: 30px; top: 120px; text-align: center; font: 900 92px/1.0 Unb; color: #fff; text-transform: uppercase;
            -webkit-text-stroke: 16px #05060c; paint-order: stroke fill; }
  #cv .tx b { color: #ffd23f; }`;
  document.head.appendChild(st);
  const d = document.createElement('div'); d.id = 'cv';
  d.innerHTML = `<div class="sh"></div><div class="bd">${badge}</div>${kind === 'real' ? '' : '<div class="fx">FICTIONAL STORY</div>'}<div class="tx">${title.replace(/\{([^}]*)\}/g, '<b>$1</b>')}</div>`;
  document.body.appendChild(d);
}, [badge, title, kind]);
await pg.screenshot({ path: out, clip: { x: 0, y: 160, width: 720, height: 960 } });
await b.close(); srv.close();
console.log('cover:', out);
