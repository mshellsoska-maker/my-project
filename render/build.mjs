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
const shots = [], tags = [], odo = [], price = [], stamps = [], bigs = [], ctas = [], confetti = [], panels = [], info = [], huds = [];
let ptr = 0;
const starts = story.scenes.map((sc, i) => {
  if (i === 0) return 0;
  const k = find(sc.at, ptr); ptr = k + 1; return +(Math.max(0, words[k].s - 0.06)).toFixed(3);
});
story.scenes.forEach((sc, i) => {
  const t0 = starts[i], t1 = i + 1 < starts.length ? starts[i + 1] : duration + 1;
  const sceneWord = i === 0 ? 0 : find(sc.at);
  const { at: _a, tag, odo: o, price: pr, stamp, big, cta, confetti: cf, panel, info: inf, hud, ...shot } = sc;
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
  // spec-story overlays: "hud": { chip, year } from scene start; "info": [ { type, at?, until?, ... } ] (see story.html drawInfo)
  if (hud) huds.push({ t: +(t0 + .02).toFixed(3), chip: hud.chip || '', year: hud.year || '' });
  for (const it of [].concat(inf || [])) { const sp = span({ html: '', ...it }); const { at: _x, until: _u, html: _h, ...rest } = it;
    if (rest.rows) rest.rows = rest.rows.map(r => r.at ? { ...r, d: +(at(r.at, sceneWord) - sp.t0).toFixed(3), at: undefined } : r); // row "at": phrase -> delay
    info.push({ ...rest, t0: sp.t0, t1: sp.t1 }); }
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

// ---- cold open = spoken hook over a flash-forward shot (no text card; covers are separate profile images)
// "pre": { "at": phrase | "t": sec, "off": 0, "hook": true, "pad": .35, "shot": {...} }
//   hook: true -> audio/hook.mp3 + audio/hook_words.json; duration = last hook word end + pad; captions from the hook words
//   legacy: "text"/"badge" draw a title card (not used any more)
let pre = null;
if (story.pre) {
  const P = story.pre, from = P.t ?? at(P.at) + (P.off ?? 0);
  pre = { from: +from.toFixed(3), dur: P.dur ?? 1.7, shot: P.shot };
  if (P.hook) {
    const hw = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'hook_words.json'), 'utf8'));
    pre.dur = +(P.dur ?? hw[hw.length - 1].e + (P.pad ?? .35)).toFixed(2);
    const caps = [];
    const split = P.split ? [...P.split] : null; // optional caption chunk sizes, e.g. [3,2,2,3]
    for (let i = 0; i < hw.length;) { let j = i, len = 0;
      if (split && split.length) j = Math.min(hw.length, i + split.shift()); else
      while (j < hw.length && j - i < 3) { len += shownWord(hw[j]).length + 1; if (j > i && len > 17) break; j++; if (/[.,!?:;…]$/.test(hw[j - 1].w)) break; }
      caps.push({ t: hw[i].s, end: hw[j - 1].e, text: hw.slice(i, j).map(w => (P.accent || []).map(norm).includes(norm(w.w)) ? `{${shownWord(w)}}` : autoWord(w)).join(' ').replace(/\} \{/g, ' ') }); i = j; }
    for (let k = 0; k < caps.length - 1; k++) caps[k].end = Math.min(caps[k].end, caps[k + 1].t - .46);
    pre.caps = caps; pre.hook = true;
  } else if (P.text) {
    const txt = P.text.replace(/\{([^}]*)\}/g, '<b>$1</b>');
    pre.html = (P.badge ? `<div class="bd">${P.badge}</div><br>` : '') + `<div class="tx">${txt}</div>`;
  }
}
const D = pre ? pre.dur : 0, total = +(duration + D).toFixed(2);

const tl = {
  pre, duration, note: story.note || '', hero: story.hero, cars: story.cars, traffic: story.traffic || [],
  words, captions, shots, tags, odo, confetti, price, stamps, bigs, ctas, panels, props: (story.props || []).map(p => { const q = { ...p }; for (const k of Object.keys(p)) if (k.endsWith('At') && typeof p[k] === 'string') { q[k.slice(0, -2)] = +at(p[k]).toFixed(3); delete q[k]; } return q; }), // "t0At": phrase -> t0
  info, huds, hudAlways: !!story.hudAlways, look: story.look || undefined,
};
fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(tl));
console.log(`timeline: ${shots.length} shots, ${captions.length} captions, ${duration}s` + (D ? ` + ${D}s cold open = ${total}s` : ''));

// ---- render
const root = path.dirname(new URL(import.meta.url).pathname);
if (!fs.existsSync(path.join(root, 'prod'))) fs.symlinkSync('../production', path.join(root, 'prod'));
const rel = path.relative(path.resolve(root, '..', 'production'), dir);
if (rel.startsWith('..')) throw new Error('production dir must be inside production/ (render/prod symlink)');
const id = story.id || path.basename(dir);
const out = path.join(dir, `${id}.mp4`);
// ---- sound design: voice + music bed (ducked) + ambience loops per shot + whooshes on cuts + cues -> audio/mix.m4a
// story.sound = { "bed": "bed_tense", "bedVol": .22, "amb": true, "whoosh": true, "cues": [ { "sfx": "hit", "at": phrase | "t": sec, "off": 0, "vol": .8 } ] }
// scene fields: "sfx": "hit" | ["hit", {"sfx":"phone_ring","at":"phone","vol":.5}], "amb": "road_loop" | "idle_loop" | false
function mix() {
  const S = story.sound || {}, sfx = n => path.join(root, 'sfx', n + '.mp3');
  const inputs = [], loops = [], hits = [];
  const add = (file, loop) => { inputs.push(...(loop ? ['-stream_loop', '-1'] : []), '-i', file); return inputs.filter(x => x === '-i').length - 1; };
  const vo = add(path.join(dir, 'audio', 'vo.mp3'));
  const hk = pre && pre.hook ? add(path.join(dir, 'audio', 'hook.mp3')) : -1;
  const bed = S.bed === false ? -1 : add(S.bedFile ? path.join(dir, S.bedFile) : sfx(S.bed || 'bed_tense'), true); // bedFile: music track inside the production dir
  const cue = (name, t, vol, list = hits, dur) => list.push({ k: add(sfx(name), !!dur), t: Math.max(0, t), vol, dur });
  // ambience: merge consecutive shots with the same loop
  if (S.amb !== false) {
    const seg = [];
    shots.forEach((sh, i) => { const sc = story.scenes[i] || {};
      const a = sc.amb ?? (sh.mph >= 12 ? 'road_loop' : 'idle_loop');
      const last = seg[seg.length - 1];
      if (a && last && last.a === a) last.t1 = sh.t1; else if (a) seg.push({ a, t0: sh.t0, t1: sh.t1 });
      if (sh.police) cue('siren_loop', sh.t0 + D, .22, loops, Math.min(sh.t1, duration) - sh.t0); });
    for (const g of seg) cue(g.a, g.t0 + D, g.a === 'road_loop' ? .30 : .26, loops, Math.min(g.t1, duration) - g.t0);
    if (pre) cue(shots.find(x => pre.from >= x.t0 && pre.from < x.t1)?.mph >= 12 ? 'road_loop' : 'idle_loop', 0, .28, loops, D);
  }
  if (S.whoosh !== false) { let lastCut = -9; shots.forEach((sh, i) => { if (i && sh.t0 - lastCut > .6) { cue('whoosh', sh.t0 + D - .12, .28); lastCut = sh.t0; } }); }
  if (pre) { cue('riser', pre.hook ? Math.max(0, D - 2.2) : 0, pre.hook ? .4 : .55, hits); cue('hit', D - .05, .9); cue('whoosh', D - .15, .45); }
  story.scenes.forEach((sc, i) => { if (!sc.sfx) return; for (const c of [].concat(sc.sfx)) { const o = typeof c === 'string' ? { sfx: c } : c;
    cue(o.sfx, (o.at ? at(o.at, i ? find(sc.at) : 0) : shots[i].t0) + (o.off ?? 0) + D, o.vol ?? .7); } });
  for (const c of (story.pre && story.pre.sfx) || []) cue(c.sfx, c.t, c.vol ?? .7); // cold-open cues, on the cold-open clock
  for (const c of S.cues || []) cue(c.sfx, (c.t ?? at(c.at)) + (c.off ?? 0) + D, c.vol ?? .7);
  // filter graph
  const fmt = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo';
  const f = hk < 0 ? [`[${vo}:a]${fmt},adelay=${Math.round(D * 1000)}:all=1,apad=whole_dur=${total}[vo]`]
    : [`[${vo}:a]${fmt},adelay=${Math.round(D * 1000)}:all=1[vm]`, `[${hk}:a]${fmt}[vh]`, `[vh][vm]amix=inputs=2:normalize=0:duration=longest,apad=whole_dur=${total}[vo]`];
  f.push('[vo]asplit=2[voA][voK]');
  const lab = [];
  const G = { l: S.loopGain ?? .55, h: S.hitGain ?? .3 };
  const chain = (c, j, pre_) => { const L = `${pre_}${j}`; c = { ...c, vol: +(c.vol * G[pre_]).toFixed(3) }; const tr = c.dur ? `atrim=0:${c.dur.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.25,afade=t=out:st=${Math.max(0, c.dur - .3).toFixed(3)}:d=0.3,` : '';
    f.push(`[${c.k}:a]${fmt},${tr}volume=${c.vol},adelay=${Math.round(c.t * 1000)}:all=1[${L}]`); return `[${L}]`; };
  const bg = loops.map((c, j) => chain(c, j, 'l'));
  if (bed >= 0) { f.push(`[${bed}:a]${fmt},atrim=0:${total},asetpts=PTS-STARTPTS,afade=t=in:d=0.4,afade=t=out:st=${(total - 1.2).toFixed(2)}:d=1.2,volume=${((S.bedVol ?? .22) * G.l).toFixed(3)}[bed]`); bg.push('[bed]'); }
  const fg = hits.map((c, j) => chain(c, j, 'h'));
  if (bg.length) { f.push(`${bg.join('')}amix=inputs=${bg.length}:normalize=0:duration=longest[bgm]`, `[bgm][voK]sidechaincompress=threshold=0.02:ratio=5:attack=15:release=350[duck]`); fg.push('[duck]'); }
  const dbg = process.env.MIXDBG; // 'bg' = background only, 'vo' = voice only (both without loudnorm) for balance checks
  if (dbg === 'vo') f.push(`[voA]atrim=0:${total}[out]`, ...fg.map(x => `${x}anullsink`));
  else f.push(`[voA]${dbg === 'bg' ? 'volume=0,' : ''}${fg.join('')}amix=inputs=${fg.length + 1}:normalize=0:duration=first,atrim=0:${total}${dbg ? '' : ',loudnorm=I=-14:TP=-1.5:LRA=11'}[out]`);
  const outA = path.join(dir, 'audio', process.env.MIXDBG ? `dbg_${process.env.MIXDBG}.m4a` : 'mix.m4a');
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', f.join(';'), '-map', '[out]', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', outA], { stdio: 'inherit' });
  console.log(`mix: ${hits.length} hits, ${loops.length} loops -> ${outA}`);
}
if (flags.has('--render') || flags.has('--mix')) mix();
if (flags.has('--render')) {
  execFileSync('node', [path.join(root, 'render.mjs'), `story.html?tl=prod/${rel}/timeline.json`, out, String(total), '30', `prod/${rel}/audio/mix.m4a`],
    { stdio: 'inherit', cwd: root, env: { ...process.env, SIZE: '720x1280', OUT: '1080x1920', BLOOM: '1', WORKERS: process.env.WORKERS || '3', SCRATCH: process.env.SCRATCH || '/tmp' } });
}
if (flags.has('--sheet') && fs.existsSync(out)) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', out, '-vf', 'fps=1/2,scale=160:-1,tile=12x3', '-frames:v', '1', path.join(dir, 'qa_sheet.jpg')], { stdio: 'inherit' });
  console.log('qa sheet:', path.join(dir, 'qa_sheet.jpg'));
}
