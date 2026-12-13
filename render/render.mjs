// Usage: node render.mjs <scene.html[?query]> <out.mp4> <seconds> [fps] [audio.mp3]
// Env options: SIZE=720x1280 (render size, default 1080x1920), OUT=1080x1920 (upscale), BLOOM=1, WORKERS=3, START=<sec>
// Renders a deterministic scene frame by frame in headless Chromium (WebGL via SwiftShader) and encodes with ffmpeg.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const [sceneFile = 'scene.html', out = 'out.mp4', secs = '5', fpsArg = '30', audio] = process.argv.slice(2);
const fps = Number(fpsArg), total = Math.round(Number(secs) * fps), start = Number(process.env.START || 0);
const [vw, vh] = (process.env.SIZE || '1080x1920').split('x').map(Number);
const workers = Number(process.env.WORKERS || 1);
const root = path.dirname(new URL(import.meta.url).pathname);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(0);
const port = server.address().port;
const framesDir = fs.mkdtempSync(path.join(process.env.SCRATCH || '/tmp', 'frames-'));

const t0 = Date.now();
let done = 0;
async function worker(w) {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.error('PAGE ERROR', e.message));
  await page.goto(`http://127.0.0.1:${port}/${sceneFile}`);
  await page.waitForFunction(() => window.sceneReady === true, null, { timeout: 120000 });
  for (let i = w; i < total; i += workers) {
    await page.evaluate(t => window.renderAt(t), start + i / fps);
    await page.screenshot({ path: path.join(framesDir, `f${String(i).padStart(5, '0')}.png`) });
    if (++done % 60 === 0) console.log(`frame ${done}/${total} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  await browser.close();
}
await Promise.all(Array.from({ length: workers }, (_, w) => worker(w)));
server.close();

const vf = [];
if (process.env.BLOOM) vf.push('format=gbrp,split[a][b];[b]colorlevels=rimin=0.62:gimin=0.62:bimin=0.62,gblur=sigma=16[g];[a][g]blend=all_mode=screen:all_opacity=0.7');
if (process.env.OUT) { const [ow, oh] = process.env.OUT.split('x'); vf.push(`scale=${ow}:${oh}:flags=lanczos`); }
vf.push('format=yuv420p');
const args = ['-y', '-v', 'error', '-framerate', String(fps), '-i', path.join(framesDir, 'f%05d.png')];
if (audio) args.push('-ss', String(start), '-i', audio);
args.push('-filter_complex', `[0:v]${vf.join(',')}[v]`, '-map', '[v]');
if (audio) args.push('-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-shortest');
args.push('-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', out);
execFileSync('ffmpeg', args, { stdio: 'inherit' });
fs.rmSync(framesDir, { recursive: true, force: true });
console.log(`done: ${out} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
