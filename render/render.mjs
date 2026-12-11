// Usage: node render.mjs <scene.html> <out.mp4> <seconds> [fps] [audio.mp3]
// Renders a deterministic scene frame by frame in headless Chromium (WebGL via SwiftShader) and encodes with ffmpeg.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const [sceneFile = 'scene.html', out = 'out.mp4', secs = '5', fpsArg = '30', audio] = process.argv.slice(2);
const fps = Number(fpsArg), total = Math.round(Number(secs) * fps);
const root = path.dirname(new URL(import.meta.url).pathname);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;
const framesDir = fs.mkdtempSync('/tmp/claude-0/s/978328390310/scratchpad/frames-');

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on('pageerror', e => console.error('PAGE ERROR', e.message));
await page.goto(`http://127.0.0.1:${port}/${sceneFile}`);
await page.waitForFunction(() => window.sceneReady === true, null, { timeout: 60000 });
const t0 = Date.now();
for (let i = 0; i < total; i++) {
  await page.evaluate(t => window.renderAt(t), i / fps);
  await page.screenshot({ path: path.join(framesDir, `f${String(i).padStart(5, '0')}.png`) });
  if (i % 30 === 0) console.log(`frame ${i}/${total} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}
await browser.close(); server.close();
const args = ['-y', '-v', 'error', '-framerate', String(fps), '-i', path.join(framesDir, 'f%05d.png')];
if (audio) args.push('-i', audio, '-c:a', 'aac', '-b:a', '192k', '-shortest');
args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', out);
execFileSync('ffmpeg', args, { stdio: 'inherit' });
fs.rmSync(framesDir, { recursive: true, force: true });
console.log(`done: ${out} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
