// Parallel frame renderer: N Chromium workers, each pipes JPEG frames into its own ffmpeg (x264),
// then the parts are concatenated losslessly.
//   node render.js --out /path/video_noaudio.mp4 [--workers 4] [--from 0] [--to 888.86] [--crf 19]
const { chromium } = require('playwright'); const { spawn, execFileSync } = require('child_process');
const path = require('path'); const fs = require('fs');
const a = process.argv.slice(2); const arg = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'shots.json'), 'utf8'));
const FPS = data.fps, OUT = arg('out', 'video_noaudio.mp4'), NW = parseInt(arg('workers', '4')), CRF = arg('crf', '19');
const t0 = parseFloat(arg('from', '0')), t1 = parseFloat(arg('to', String(data.total)));
const F0 = Math.round(t0 * FPS), F1 = Math.round(t1 * FPS), NF = F1 - F0;
const tmp = OUT + '.parts'; fs.mkdirSync(tmp, { recursive: true });

async function worker(k, f0, f1) {
  const part = path.join(tmp, `part${String(k).padStart(2, '0')}.mp4`);
  if (fs.existsSync(part + '.done')) { console.log(`worker ${k}: cached`); return part; }
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-pix_fmt', 'yuv420p', '-threads', '2', '-r', String(FPS), part], { stdio: ['pipe', 'inherit', 'inherit'] });
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  pg.on('pageerror', e => console.error(`[w${k}] PAGEERROR`, e.message));
  pg.on('console', m => { if (m.type() === 'error') console.error(`[w${k}]`, m.text().slice(0, 300)); });
  await pg.goto('file://' + path.join(__dirname, 'web/index.html')); await pg.evaluate(() => window.READY);
  const st = Date.now();
  for (let f = f0; f < f1; f++) {
    const b64 = await pg.evaluate(([T, f]) => { render(T, f, 24); return document.getElementById('c').toDataURL('image/jpeg', 0.93).slice(23); }, [f / FPS, f]);
    if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    if ((f - f0) % 480 === 0) { const done = f - f0, el = (Date.now() - st) / 1000; console.log(`w${k}: ${done}/${f1 - f0} frames, ${(el / Math.max(done, 1) * 1000).toFixed(0)} ms/frame`); }
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); await b.close();
  fs.writeFileSync(part + '.done', ''); console.log(`worker ${k} done in ${((Date.now() - st) / 60000).toFixed(1)} min`);
  return part;
}
(async () => {
  const st = Date.now(); const per = Math.ceil(NF / NW); const jobs = [];
  for (let k = 0; k < NW; k++) { const f0 = F0 + k * per, f1 = Math.min(F1, f0 + per); if (f0 < f1) jobs.push(worker(k, f0, f1)); }
  const parts = await Promise.all(jobs);
  fs.writeFileSync(path.join(tmp, 'list.txt'), parts.map(p => `file '${p}'`).join('\n'));
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-c', 'copy', OUT]);
  console.log(`DONE ${OUT} in ${((Date.now() - st) / 60000).toFixed(1)} min`);
})();
