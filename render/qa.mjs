// Automated QA for a rendered story. Usage: node qa.mjs ../production/<dir>   (after build.mjs --render)
// Writes <dir>/qa_report.md and <dir>/qa_cars.jpg (close-up of every car for a visual check). Exit code 1 on FAIL.
// Checks: model orientation registry, cars driving backwards, caption overflow, cold-open card, fiction label,
// file format, duration, loudness. The car sheet must still be looked at by eye (automation/qa_checklist.md).
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');

const root = path.dirname(new URL(import.meta.url).pathname);
const dir = path.resolve(process.argv[2]);
const story = JSON.parse(fs.readFileSync(path.join(dir, 'story.json'), 'utf8'));
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
const reg = JSON.parse(fs.readFileSync(path.join(root, 'models', 'registry.json'), 'utf8'));
const id = story.id || path.basename(dir), mp4 = path.join(dir, `${id}.mp4`);
const rel = path.relative(path.resolve(root, '..', 'production'), dir);
const fails = [], warns = [], info = [];
const D = tl.pre ? tl.pre.dur : 0, total = +(tl.duration + D).toFixed(2);

// 1. model orientation registry
for (const [k, v] of Object.entries(story.cars)) {
  const r = reg[v.file];
  if (!r) fails.push(`car "${k}": model ${v.file} is not in models/registry.json — verify its orientation and add it`);
  else if (!!v.flip !== !!r.flip) fails.push(`car "${k}": flip=${!!v.flip}, but ${v.file} needs flip=${r.flip} (would drive backwards)`);
}
// 2. timeline rules
if (tl.pre && tl.pre.html) fails.push('cold open shows a title card inside the video (owner: covers are separate images only)');
if (tl.pre && !tl.pre.hook) warns.push('cold open has no spoken hook');
if (!tl.pre) warns.push('no cold open / hook');
const fiction = /fiction/i.test(tl.note || '');
info.push(`on-screen note: "${tl.note || ''}"`);
if (!fiction) warns.push('no "FICTIONAL STORY" note — OK only for a real story with Sources');

// 3. file
if (!fs.existsSync(mp4)) fails.push(`missing ${mp4}`);
else {
  const pr = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', mp4]));
  const v = pr.streams.find(s => s.codec_type === 'video'), a = pr.streams.find(s => s.codec_type === 'audio');
  if (!v || v.width !== 1080 || v.height !== 1920) fails.push(`video is ${v ? v.width + 'x' + v.height : 'missing'}, need 1080x1920`);
  if (v && v.r_frame_rate !== '30/1') warns.push(`frame rate ${v.r_frame_rate}`);
  if (!a) fails.push('no audio track');
  const dur = +pr.format.duration; if (Math.abs(dur - total) > .5) fails.push(`duration ${dur.toFixed(2)}s vs timeline ${total}s`);
  info.push(`file: ${dur.toFixed(2)}s, ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
  const log = (() => { try { return execFileSync('sh', ['-c', `ffmpeg -nostats -i "${mp4}" -af loudnorm=print_format=summary -f null - 2>&1`]).toString(); } catch (e) { return String(e.stdout || ''); } })();
  const lu = +(log.match(/Input Integrated:\s+(-?[\d.]+)/) || [])[1];
  info.push(`loudness: ${lu} LUFS`); if (!(lu >= -15.5 && lu <= -12.5)) fails.push(`loudness ${lu} LUFS, need -14 ±1.5`);
}

// 4. scene checks in the browser
const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); }).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage({ viewport: { width: 720, height: 1280 } });
const perr = []; pg.on('pageerror', e => perr.push(e.message));
await pg.goto(`http://127.0.0.1:${srv.address().port}/story.html?tl=prod/${rel}/timeline.json`);
await pg.waitForFunction(() => window.sceneReady === true, null, { timeout: 90000 });
const step = 1 / 6, samples = [];
for (let tt = 0; tt < total; tt += step) samples.push(+tt.toFixed(3));
const res = await pg.evaluate((samples) => {
  const { THREE, CARS, cam } = window.__qa; const out = { back: {}, best: {}, capOver: [], capTimes: 0 };
  const prev = {}, run = {}; const v = new THREE.Vector3(), box = new THREE.Box3();
  for (const tt of samples) {
    window.renderAt(tt);
    const cap = document.getElementById('cap');
    if (+getComputedStyle(cap).opacity > .5) { out.capTimes++; const r = cap.getBoundingClientRect(); const sw = cap.scrollWidth > cap.clientWidth + 2;
      if (r.left < 4 || r.right > 716 || sw) out.capOver.push([tt, cap.textContent]); }
    for (const [k, c] of Object.entries(CARS)) {
      if (!c.visible) { delete prev[k]; run[k] = 0; c.userData.lastSp = 0; continue; }
      c.updateMatrixWorld(true); const p = c.getWorldPosition(new THREE.Vector3());
      if (prev[k]) { const vel = p.clone().sub(prev[k].p).divideScalar(tt - prev[k].t); vel.y = 0; const sp = vel.length(); c.userData.lastSp = sp;
        // forward of the holder is -z rotated by its world yaw
        const q = c.getWorldQuaternion(new THREE.Quaternion()); const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q); fwd.y = 0; fwd.normalize();
        if (sp > 3 && sp < 120 && vel.normalize().dot(fwd) < -.5) { run[k] = (run[k] || 0) + 1; if (run[k] >= 3) (out.back[k] = out.back[k] || []).push(tt); } else run[k] = 0; }
      prev[k] = { p, t: tt };
      // screen size of the car (for the close-up sheet)
      if (+getComputedStyle(document.getElementById('flash')).opacity > .15) continue;
      box.setFromObject(c.children[0]); let x0 = 1, x1 = -1, y0 = 1, y1 = -1, inFront = true;
      for (let i = 0; i < 8; i++) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
        if (v.z > 1) inFront = false; x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      if (!inFront || x0 < -1 || x1 > 1 || y0 < -1 || y1 > 1) continue;
      const moving = !!(prev[k] && run[k] === 0 && c.userData.lastSp > 3); const area = (x1 - x0) * (y1 - y0) * (moving ? 3 : 1);
      if (!out.best[k] || area > out.best[k].area) out.best[k] = { tt, area, x0, x1, y0, y1 };
    }
  }
  return out;
}, samples);
for (const [k, ts] of Object.entries(res.back)) fails.push(`car "${k}" drives backwards (against its nose, ≥0.5 s in a row) at ${ts.length} sampled moments, e.g. t=${ts.slice(0, 4).join(', ')}s`);
for (const [tt, txt] of res.capOver.slice(0, 8)) fails.push(`caption overflows the frame at t=${tt}s: "${txt}"`);
info.push(`captions sampled: ${res.capTimes}`);
if (perr.length) fails.push('page errors: ' + perr.slice(0, 3).join(' | '));
// close-up sheet: one crop per car at its largest on-screen moment
const crops = [];
for (const [k, bb] of Object.entries(res.best)) {
  await pg.evaluate(x => window.renderAt(x), bb.tt);
  const cx = (bb.x0 + bb.x1) / 2 * 360 + 360, cy = (1 - (bb.y0 + bb.y1) / 2) * 640, half = Math.min(360, Math.max(120, Math.max((bb.x1 - bb.x0) * 360, (bb.y1 - bb.y0) * 640) * .75));
  const clip = { x: Math.max(0, cx - half), y: Math.max(0, cy - half), width: 0, height: 0 }; clip.width = Math.min(720 - clip.x, half * 2); clip.height = Math.min(1280 - clip.y, half * 2);
  const f = path.join('/tmp', `qa_${id}_${k}.png`); await pg.screenshot({ path: f, clip }); crops.push([k, bb.tt, f]);
}
for (const k of Object.keys(story.cars)) if (!res.best[k]) warns.push(`car "${k}" is never fully on screen`);
await b.close(); srv.close();
if (crops.length) {
  const inputs = crops.flatMap(c => ['-i', c[2]]), n = crops.length;
  const fc = crops.map((c, i) => `[${i}:v]scale=360:360:force_original_aspect_ratio=decrease,pad=360:360:(ow-iw)/2:(oh-ih)/2,drawtext=text='${c[0]} t=${c[1]}':x=8:y=8:fontsize=22:fontcolor=yellow:box=1:boxcolor=black@0.6[v${i}]`).join(';')
    + ';' + crops.map((c, i) => `[v${i}]`).join('') + `hstack=inputs=${n}`;
  try { execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', n > 1 ? fc : fc.replace(/;\[v0\]hstack=inputs=1/, ''), ...(n > 1 ? [] : ['-map', '[v0]']), '-frames:v', '1', path.join(dir, 'qa_cars.jpg')]); }
  catch (e) { warns.push('car sheet failed: ' + e.message.split('\n')[0]); }
}
const verdict = fails.length ? 'FAIL' : 'PASS';
const md = `# QA ${id}: ${verdict}\n\n${fails.map(x => '- ❌ ' + x).join('\n')}\n${warns.map(x => '- ⚠️ ' + x).join('\n')}\n${info.map(x => '- ' + x).join('\n')}\n\n`
  + `Car close-ups: qa_cars.jpg — LOOK at it: nose/headlights lead the motion, tail lights at the back.\n`;
fs.writeFileSync(path.join(dir, 'qa_report.md'), md);
console.log(md);
process.exit(fails.length ? 1 : 0);
