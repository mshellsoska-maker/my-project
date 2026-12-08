// Resumable parallel renderer. The timeline is cut into short chunks; a pool of workers renders
// chunks (fresh Chromium per chunk, JPEG frames piped into x264). Finished chunks are marked
// .done, so a rerun after a crash/restart skips them. Parts are concatenated losslessly at the end.
//   node render.js --out /path/video_noaudio.mp4 [--workers 4] [--chunk 30] [--from 0] [--to total] [--crf 19]
const { chromium } = require('playwright'); const { spawn, execFileSync } = require('child_process');
const path = require('path'); const fs = require('fs');
const a = process.argv.slice(2); const arg = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'shots.json'), 'utf8'));
const FPS = data.fps, OUT = arg('out', 'video_noaudio.mp4'), NW = parseInt(arg('workers', '4')), CRF = arg('crf', '19');
const CH = Math.round(parseFloat(arg('chunk', '30')) * FPS);
const F0 = Math.round(parseFloat(arg('from', '0')) * FPS), F1 = Math.round(parseFloat(arg('to', String(data.total))) * FPS);
const tmp = OUT + '.parts'; fs.mkdirSync(tmp, { recursive: true });
const chunks = []; for (let f = F0, k = 0; f < F1; f += CH, k++) chunks.push({ k, f0: f, f1: Math.min(F1, f + CH), part: path.join(tmp, `part${String(k).padStart(3, '0')}.mp4`) });

async function renderChunk(c, wid) {
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-pix_fmt', 'yuv420p', '-threads', '2', '-r', String(FPS), c.part], { stdio: ['pipe', 'inherit', 'inherit'] });
  const b = await chromium.launch();
  try {
    const pg = await b.newPage({ viewport: { width: 1920, height: 1080 } });
    pg.on('pageerror', e => console.error(`[w${wid}] PAGEERROR`, e.message));
    pg.on('console', m => { if (m.type() === 'error') console.error(`[w${wid}]`, m.text().slice(0, 300)); });
    await pg.goto('file://' + path.join(__dirname, 'web/index.html')); await pg.evaluate(() => window.READY);
    for (let f = c.f0; f < c.f1; f++) {
      const b64 = await pg.evaluate(([T, f]) => { render(T, f, 24); return document.getElementById('c').toDataURL('image/jpeg', 0.93).slice(23); }, [f / FPS, f]);
      if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    }
  } finally { await b.close().catch(() => { }); ff.stdin.end(); }
  const code = await new Promise(r => ff.on('close', r));
  if (code !== 0) throw new Error('ffmpeg exit ' + code);
  fs.writeFileSync(c.part + '.done', '');
}
(async () => {
  const st = Date.now(); const queue = chunks.filter(c => !fs.existsSync(c.part + '.done'));
  console.log(`${chunks.length} chunks, ${chunks.length - queue.length} already done, ${queue.length} to render`);
  let done = chunks.length - queue.length;
  async function worker(wid) {
    while (queue.length) {
      const c = queue.shift(); const t = Date.now();
      for (let attempt = 1; ; attempt++) {
        try { await renderChunk(c, wid); break; }
        catch (e) { console.error(`chunk ${c.k} attempt ${attempt} failed: ${e.message}`); if (attempt >= 3) throw e; }
      }
      done++; console.log(`chunk ${c.k} done (${((Date.now() - t) / 1000).toFixed(0)} s) — ${done}/${chunks.length}`);
    }
  }
  await Promise.all(Array.from({ length: NW }, (_, i) => worker(i)));
  fs.writeFileSync(path.join(tmp, 'list.txt'), chunks.map(c => `file '${c.part}'`).join('\n'));
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-c', 'copy', OUT]);
  console.log(`DONE ${OUT} in ${((Date.now() - st) / 60000).toFixed(1)} min`);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
