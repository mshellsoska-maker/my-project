// Split-screen compositor for The AI Desk.
// Usage: node render/compose.mjs <timeline.json (repo-relative)> <out.mp4> [fps=30]
//        node render/compose.mjs <timeline.json> --still <t1,t2,...> <outdir>   (preview frames)
// Serves the repo root, drives render/compose.html via window.renderAt(t), screenshots each frame, encodes with ffmpeg.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [tlFile, a2, a3, a4] = process.argv.slice(2);
const TL = JSON.parse(fs.readFileSync(path.join(root, tlFile), 'utf8'));
const types = { '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on('pageerror', e => console.error('PAGE ERROR', e.message));
page.on('console', m => { if (m.type() === 'error') console.error('CONSOLE', m.text()); });
await page.goto(`http://127.0.0.1:${port}/render/compose.html?tl=${encodeURIComponent(tlFile)}`);
await page.waitForFunction(() => window.sceneReady === true, null, { timeout: 60000 });

if (a2 === '--still') {
  fs.mkdirSync(a4, { recursive: true });
  for (const t of a3.split(',').map(Number)) {
    await page.evaluate(x => window.renderAt(x), t);
    await page.screenshot({ path: path.join(a4, `still_${t}.png`) });
  }
} else {
  const out = a2, fps = Number(a3 || 30), total = Math.ceil(TL.duration * fps);
  const framesDir = fs.mkdtempSync('/tmp/claude-0/s/978328390310/scratchpad/cframes-');
  const t0 = Date.now();
  for (let i = 0; i < total; i++) {
    await page.evaluate(t => window.renderAt(t), i / fps);
    await page.screenshot({ path: path.join(framesDir, `f${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
    if (i % 150 === 0) console.log(`frame ${i}/${total} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  const args = ['-y', '-v', 'error', '-framerate', String(fps), '-i', path.join(framesDir, 'f%05d.jpg'),
    '-i', path.join(root, TL.audio), '-af', 'apad', '-t', String(TL.duration),
    '-c:a', 'aac', '-b:a', '192k', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium',
    '-r', String(fps), '-movflags', '+faststart', out];
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  fs.rmSync(framesDir, { recursive: true, force: true });
  console.log(`done: ${out} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
await browser.close(); server.close();
