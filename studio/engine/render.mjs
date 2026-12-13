#!/usr/bin/env node
// Animation Agent renderer: project/scenes.js + lib.js -> Chromium (SVG) -> JPEG frames -> ffmpeg H.264.
// Usage: node engine/render.mjs <projectDir> [--from s] [--to s] [--workers N] [--out file] [--preview]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const args = process.argv.slice(2);
const dir = path.resolve(args[0]);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const project = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8'));
const fps = project.fps || 30;
const from = parseFloat(opt('--from', 0));
const to = parseFloat(opt('--to', project.duration));
const workers = parseInt(opt('--workers', Math.max(1, Math.min(4, os.cpus().length))));
const out = path.resolve(opt('--out', path.join(dir, 'build', 'video_noaudio.mp4')));
const scale = args.includes('--preview') ? 0.5 : 1;
fs.mkdirSync(path.dirname(out), { recursive: true });

const here = path.dirname(new URL(import.meta.url).pathname);
const lib = fs.readFileSync(path.join(here, 'lib.js'), 'utf8');
const scenes = fs.readFileSync(path.join(dir, 'scenes.js'), 'utf8');
const data = {};
for (const f of ['words.json', 'envelope.json']) {
  const p = path.join(dir, 'build', f);
  if (fs.existsSync(p)) data[f.replace('.json', '')] = JSON.parse(fs.readFileSync(p, 'utf8'));
}
const runtime = `
window.DATA = ${JSON.stringify(data)}; window.PROJECT = ${JSON.stringify(project)};
window.talkAt = (t) => { const e = DATA.envelope; if (!e) return 0; const i = Math.floor(t * e.fps); return e.v[i] || 0; };
window.renderFrame = (t) => {
  const S = window.Studio; let body = '';
  for (const sc of window.SCENES) {
    if (t >= sc.start - (sc.inT || 0) && t < sc.end + (sc.outT || 0)) {
      let a = 1;
      if (sc.fadeIn) a = Math.min(a, S.prog(t, sc.start, sc.start + sc.fadeIn));
      if (sc.fadeOut) a = Math.min(a, 1 - S.prog(t, sc.end - sc.fadeOut, sc.end));
      body += '<g opacity="' + a + '">' + sc.draw(t, t - sc.start, sc) + '</g>';
    }
  }
  const caps = window.CAPTIONS || [];
  const overlay = window.OVERLAY ? window.OVERLAY(t) : '';
  document.getElementById('root').innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920" font-family="Montserrat, Inter, DejaVu Sans, sans-serif">' + S.DEFS + body + overlay + S.captions(t, caps, PROJECT.keywords || [], PROJECT.captionStyle || {}) + '</svg>';
};`;
const fontDir = path.join(here, 'node_modules/@fontsource/montserrat/files');
let fontFaces = '';
for (const sub of ['cyrillic', 'latin']) for (const w of [700, 800, 900]) {
  const f = path.join(fontDir, `montserrat-${sub}-${w}-normal.woff2`);
  if (fs.existsSync(f)) fontFaces += `@font-face{font-family:Montserrat;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format('woff2');unicode-range:${sub === 'cyrillic' ? 'U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116' : 'U+0000-00FF,U+2000-206F,U+20BD,U+2212'};}\n`;
}
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces}${project.fontCss || ''}
html,body{margin:0;padding:0;background:#000;overflow:hidden}#root{width:1080px;height:1920px}</style></head>
<body><div id="root"></div><script>${lib}</script><script>${runtime}</script><script>${scenes}</script></body></html>`;

const total = Math.round((to - from) * fps);
const per = Math.ceil(total / workers);
const t0 = Date.now();

async function renderChunk(idx, f0, f1, browser) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: scale });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const seg = out.replace(/\.mp4$/, `.part${idx}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', 'scale=1080:1920:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-r', String(fps), seg], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = f0; f < f1; f++) {
    const t = from + f / fps;
    await page.evaluate((t) => window.renderFrame(t), t);
    const buf = await page.screenshot({ type: 'jpeg', quality: 93 });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (idx === 0 && f % (fps * 2) === 0) process.stderr.write(`  frame ${f}/${f1} (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => (c === 0 ? res() : rej(new Error('ffmpeg ' + c)))));
  await page.close();
  return seg;
}

const browser = await chromium.launch();
const segs = await Promise.all(Array.from({ length: workers }, (_, i) => renderChunk(i, i * per, Math.min(total, (i + 1) * per), browser)).filter(Boolean));
await browser.close();
const list = out.replace(/\.mp4$/, '.txt');
fs.writeFileSync(list, segs.map(s => `file '${s}'`).join('\n'));
await new Promise((res, rej) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out], { stdio: 'inherit' }).on('close', c => (c === 0 ? res() : rej(new Error('concat')))));
segs.forEach(s => fs.unlinkSync(s)); fs.unlinkSync(list);
console.log(`rendered ${total} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s -> ${out}`);
