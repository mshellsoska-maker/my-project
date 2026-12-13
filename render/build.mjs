// Build a render timeline from a short story spec + ElevenLabs word timings, then (optionally) render.
//
// Usage: node render/build.mjs <production/dir> [--render] [--sheet]
//   reads  <dir>/story.json and <dir>/audio/words.json (+ <dir>/audio/vo.mp3 for --render)
//   writes <dir>/timeline.json; with --render also <dir>/<id>.mp4; with --sheet <dir>/qa_sheet.jpg
//
// story.json (all anchors are phrases from the SPOKEN text, i.e. voiceover_elevenlabs.txt wording):
// {
//   "id": "C002", "note": "FICTIONAL STORY" (optional small label at the bottom),
//   "hero": "car1", "cars": { "car1": { "file": "datsun240z.glb", "len": 4.4, "tint": "#c8202a", "flip": true },
//                              "police": { "file": "police_9166b1.glb", "len": 4.9, "siren": true } },
//   "traffic": ["malibu82.glb", "car_c7db.glb"],
//   "accent": ["million", "police"],                 // words auto-highlighted in captions
//   "captions": [ { "say": "June thirtieth", "show": "{JUNE 30}" } ],   // overrides; other words auto-chunked
//   "scenes": [ { "at": "Three million miles", "shot": "aerial", "kind": "suburb", "env": "dusk", "mph": 70,
//                 "police": true, "tag": { "place": "LONG ISLAND, NY", "year": "1966" },
//                 "odo": { "from": 0, "to": 1500, "label": "MILES", "digits": 4, "at": "fifteen hundred" },
//                 "price": "<small>PRICE</small>$4,150", "stamp": "WORLD RECORD", "big": "125<small>MILES</small>",
//                 "cta": "FOLLOW ➜", "confetti": "three million" } ]
// }
// Overlay values may be a string (html) or { "html", "at", "until", "rot" }. "at"/"until" are phrase anchors.
// Shots: chase chaseLow side sideLow front aerial top orbit(a0,a1) craneUp away.
// Kinds: suburb city alaska. Envs: dusk day night snow snownight sunset.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = path.resolve(process.argv[2] || '.');
const flags = new Set(process.argv.slice(3));
const story = JSON.parse(fs.readFileSync(path.join(dir, 'story.json'), 'utf8'));
const words = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'words.json'), 'utf8'));
const norm = s => s.toLowerCase().replace(/[^a-z0-9']/g, '');
const W = words.map(w => norm(w.w));
const toks = p => p.split(/\s+/).map(norm).filter(Boolean);

function find(phrase, from = 0) {
  const t = toks(phrase);
  for (let i = from; i <= W.length - t.length; i++) if (t.every((x, k) => W[i + k] === x)) return i;
  throw new Error(`anchor not found after word ${from}: "${phrase}"`);
}
const at = (phrase, from = 0) => words[find(phrase, from)].s;

const duration = +(words[words.length - 1].e + 0.45).toFixed(2);

// ---- scenes -> shots + overlays
const shots = [], tags = [], odo = [], price = [], stamps = [], bigs = [], ctas = [], confetti = [], panels = [];
let ptr = 0;
const starts = story.scenes.map((sc, i) => {
  if (i === 0) return 0;
  const k = find(sc.at, ptr); ptr = k + 1; return +(Math.max(0, words[k].s - 0.06)).toFixed(3);
});
story.scenes.forEach((sc, i) => {
  const t0 = starts[i], t1 = i + 1 < starts.length ? starts[i + 1] : duration + 1;
  const sceneWord = i === 0 ? 0 : find(sc.at);
  const { at: _a, tag, odo: o, price: pr, stamp, big, cta, confetti: cf, panel, ...shot } = sc;
  shots.push({ t0, t1, shot: 'chase', kind: 'suburb', env: 'night', mph: 60, ...shot });
  const span = v => {
    const x = typeof v === 'string' ? { html: v } : v;
    const a = x.at ? at(x.at, sceneWord) : t0 + 0.15;
    const b = x.until ? words[find(x.until, sceneWord) + toks(x.until).length - 1].e + 0.3 : t1 - 0.05;
    return { t0: +a.toFixed(3), t1: +b.toFixed(3), html: x.html, rot: x.rot ?? 0 };
  };
  if (tag) tags.push({ t: t0 + 0.05, place: tag.place || '', year: tag.year || '' });
  if (o) { const s = span({ html: '', ...o }); odo.push({ t0: s.t0, t1: s.t1, from: o.from, to: o.to, label: o.label || 'MILES', digits: o.digits || 7, roll: o.roll ?? Math.max(0.6, s.t1 - s.t0 - 0.8) }); }
  if (pr) price.push(span(pr));
  if (stamp) stamps.push({ ...span(stamp), rot: typeof stamp === "object" && stamp.rot != null ? stamp.rot : -7 });
  if (big) bigs.push(span(big));
  if (cta) ctas.push(span(cta));
  if (panel) panels.push({ ...span(panel), cls: panel.cls || '' });
  if (cf) confetti.push(at(cf, sceneWord));
});

// ---- captions: explicit overrides, everything else auto-chunked (max 3 words / 16 chars, break on punctuation)
const accent = new Set((story.accent || []).map(norm));
const shownWord = w => w.w.replace(/[.,!:;…"]+$/g, '').replace(/\.\.\.$/, '').toUpperCase();
const autoWord = w => { const s = shownWord(w); return accent.has(norm(w.w)) || /\d/.test(s) ? `{${s}}` : s; };
const fixed = [];
let cp = 0;
for (const c of story.captions || []) { const i = find(c.say, cp); const n = toks(c.say).length; fixed.push([i, i + n - 1, c.show]); cp = i + n; }
const captions = [];
let i = 0, fx = 0;
while (i < words.length) {
  if (fx < fixed.length && fixed[fx][0] === i) { captions.push(fixed[fx]); i = fixed[fx][1] + 1; fx++; continue; }
  const stop = fx < fixed.length ? fixed[fx][0] : words.length;
  let j = i, len = 0;
  while (j < stop && j - i < 3) { len += shownWord(words[j]).length + 1; if (j > i && len > 17) break; j++; if (/[.,!?:;…]$/.test(words[j - 1].w)) break; }
  captions.push([i, j - 1, words.slice(i, j).map(autoWord).join(' ').replace(/\} \{/g, ' ')]);
  i = j;
}

const tl = {
  duration, note: story.note || '', hero: story.hero, cars: story.cars, traffic: story.traffic || [],
  words, captions, shots, tags, odo, confetti, price, stamps, bigs, ctas, panels, props: story.props || [],
};
fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl));
console.log(`timeline: ${shots.length} shots, ${captions.length} captions, ${duration}s`);

// ---- render
const root = path.dirname(new URL(import.meta.url).pathname);
if (!fs.existsSync(path.join(root, 'prod'))) fs.symlinkSync('../production', path.join(root, 'prod'));
const rel = path.relative(path.resolve(root, '..', 'production'), dir);
if (rel.startsWith('..')) throw new Error('production dir must be inside production/ (render/prod symlink)');
const id = story.id || path.basename(dir);
const out = path.join(dir, `${id}.mp4`);
if (flags.has('--render')) {
  execFileSync('node', [path.join(root, 'render.mjs'), `story.html?tl=prod/${rel}/timeline.json`, out, String(duration), '30', `prod/${rel}/audio/vo.mp3`],
    { stdio: 'inherit', cwd: root, env: { ...process.env, SIZE: '720x1280', OUT: '1080x1920', BLOOM: '1', WORKERS: process.env.WORKERS || '3', SCRATCH: process.env.SCRATCH || '/tmp' } });
}
if (flags.has('--sheet') && fs.existsSync(out)) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', out, '-vf', 'fps=1/2,scale=160:-1,tile=12x3', '-frames:v', '1', path.join(dir, 'qa_sheet.jpg')], { stdio: 'inherit' });
  console.log('qa sheet:', path.join(dir, 'qa_sheet.jpg'));
}
