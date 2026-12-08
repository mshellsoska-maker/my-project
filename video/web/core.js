// ===== Core of the frame renderer. Shot modules register themselves in KINDS. =====
// Contract for a shot module (see README in video/):
//   KINDS[name] = { draw(ctx, lt, shot, env) }
//   ctx  : CanvasRenderingContext2D, 1920x1080, already cleared to black, identity transform
//   lt   : local time in seconds since shot.start (may be slightly negative / beyond dur during crossfades)
//   shot : { id, start, end, dur, kind, p (params from shots.json), seed, cache:{} }
//   env  : { T (global time s), frame (global frame index), fps, rnd (rng seeded per frame+shot) }
//   draw() must be deterministic for a given (shot, lt): use rng(seed) not Math.random().
//   Cache heavy textures in shot.cache or in CACHE (global, keyed by string).
const W = 1920, H = 1080;
const KINDS = {};
const CACHE = {};
const SERIF = '"Bitstream Charter", "Caladea", serif';
const SANS = '"Inter", "DejaVu Sans", sans-serif';
const AMBER = [232, 176, 92], RED = [214, 84, 64], CREAM = [238, 230, 214];

function rng(seed) { let a = (seed * 2654435761) >>> 0 || 1; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => { t = clamp(t); return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
const easeIn = t => Math.pow(clamp(t), 3);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const rgba = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function cached(key, fn) { if (!(key in CACHE)) CACHE[key] = fn(); return CACHE[key]; }

// fade-in/hold/fade-out envelope for an element that appears at local time a
function appear(lt, a, fade = 0.5, until = Infinity, fadeOut = 0.5) {
  return clamp((lt - a) / fade) * (lt > until ? clamp(1 - (lt - until) / fadeOut) : 1);
}

function drawText(ctx, text, x, y, o = {}) {
  const size = o.size || 48, font = o.font === 'serif' ? SERIF : SANS;
  ctx.save();
  ctx.font = `${o.italic ? 'italic ' : ''}${o.weight || (o.font === 'serif' ? 400 : 500)} ${size}px ${font}`;
  ctx.textAlign = o.align || 'left';
  ctx.textBaseline = o.baseline || 'alphabetic';
  if ('letterSpacing' in ctx) ctx.letterSpacing = (o.spacing || 0) + 'px';
  ctx.globalAlpha *= (o.alpha === undefined ? 1 : o.alpha);
  if (o.shadow !== false) { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = o.shadowBlur || 18; }
  ctx.fillStyle = o.color ? (typeof o.color === 'string' ? o.color : rgba(o.color)) : rgba(CREAM);
  ctx.fillText(text, x, y);
  const w = ctx.measureText(text).width;
  ctx.restore();
  return w;
}
function measure(ctx, text, o = {}) {
  ctx.save(); ctx.font = `${o.italic ? 'italic ' : ''}${o.weight || (o.font === 'serif' ? 400 : 500)} ${o.size || 48}px ${o.font === 'serif' ? SERIF : SANS}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = (o.spacing || 0) + 'px';
  const w = ctx.measureText(text).width; ctx.restore(); return w;
}
function wrapText(ctx, text, maxW, o) {
  const words = text.split(' '); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (measure(ctx, t, o) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}

// Blurred, darkened still of another kind, used as a backdrop for cards.
// name: 'storm' | 'jungle' | 'night' | 'river' | 'warm' | 'dark'
const BG_SPECS = {
  storm: { kind: 'sky', p: { storm: 1, rain: 0.5 }, dark: 0.55 },
  jungle: { kind: 'jungle', p: { mood: 'dim', mist: 1 }, dark: 0.55 },
  night: { kind: 'jungle', p: { mood: 'night' }, dark: 0.45 },
  river: { kind: 'river', p: { mood: 'dim' }, dark: 0.55 },
  warm: { kind: 'jungle', p: { mood: 'dusk', rays: true }, dark: 0.5 },
};
function backdrop(name, seed = 1) {
  return cached('bd:' + name + ':' + seed, () => {
    const c = mk(W, H), x = c.getContext('2d');
    const spec = BG_SPECS[name];
    if (spec && KINDS[spec.kind]) {
      const fake = { id: -1, start: 0, end: 10, dur: 10, kind: spec.kind, p: spec.p, seed, cache: {} };
      const src = mk(W, H), sx = src.getContext('2d');
      sx.fillStyle = '#000'; sx.fillRect(0, 0, W, H);
      try { KINDS[spec.kind].draw(sx, 4, fake, { T: 0, frame: 0, fps: 24, rnd: rng(seed) }); } catch (e) { console.error('backdrop ' + name, e); }
      x.filter = 'blur(10px)'; x.drawImage(src, -40, -40, W + 80, H + 80); x.filter = 'none';
      x.fillStyle = `rgba(4,6,6,${spec.dark})`; x.fillRect(0, 0, W, H);
    } else {
      const g = x.createRadialGradient(W * .5, H * .45, 50, W * .5, H * .5, W * .75);
      g.addColorStop(0, '#18211d'); g.addColorStop(1, '#050706'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    return c;
  });
}
// draw backdrop with a slow push-in
function drawBackdrop(ctx, name, lt, dur, seed = 1) {
  const img = backdrop(name, seed); const z = 1 + 0.05 * clamp(lt / Math.max(dur, 1));
  ctx.drawImage(img, W / 2 - W * z / 2, H / 2 - H * z / 2, W * z, H * z);
}

// ---------- overlays drawn by the core on top of every shot ----------
function drawChapter(ctx, lt, ch) {
  const a = appear(lt, 0.4, 0.6, 4.6, 0.8); if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  const y = 120, x = 110;
  ctx.fillStyle = rgba(AMBER, 0.9); ctx.fillRect(x, y - 30, 4, 82);
  drawText(ctx, 'CHAPTER ' + ch.n, x + 26, y - 4, { size: 24, weight: 600, spacing: 6, color: AMBER });
  drawText(ctx, ch.name, x + 26, y + 48, { size: 50, font: 'serif', color: CREAM });
  ctx.restore();
}
function drawCaption(ctx, lt, shot) {
  const c = shot.p.cap; const a0 = c.at > shot.start - 1 ? c.at - shot.start : c.at;
  const a = appear(lt, a0, 0.5, a0 + (c.dur || 5), 0.6); if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  const x = 110, y = H - 150, rise = (1 - easeOut(clamp((lt - a0) / 0.6))) * 14;
  ctx.fillStyle = rgba(AMBER, 0.95); ctx.fillRect(x, y - 44 + rise, 5, c.s ? 92 : 56);
  drawText(ctx, c.t, x + 26, y + rise, { size: 46, weight: 600, color: CREAM });
  if (c.s) drawText(ctx, c.s, x + 26, y + 42 + rise, { size: 28, weight: 400, color: [205, 198, 182] });
  ctx.restore();
}

// ---------- grain + vignette ----------
const GRAIN = [];
function initGrain() {
  for (let k = 0; k < 6; k++) {
    const c = mk(960, 540), x = c.getContext('2d'), id = x.createImageData(960, 540), r = rng(77 + k);
    for (let i = 0; i < id.data.length; i += 4) { const v = 128 + (r() - .5) * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    x.putImageData(id, 0, 0); GRAIN.push(c);
  }
}
let VIGNETTE;
function initVignette() {
  VIGNETTE = mk(W, H); const x = VIGNETTE.getContext('2d');
  const g = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 1.05);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.62)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
}

// ---------- compositor ----------
let DATA = null, SHOTS = [], LAYERS = {};
function setup(data) {
  DATA = data; SHOTS = data.shots.map(s => ({ ...s, dur: s.end - s.start, seed: 1000 + s.id * 37, cache: {} }));
  initGrain(); initVignette();
}
const XF = 0.7; // crossfade seconds
function layer(id) { if (!LAYERS[id]) { const c = mk(W, H); LAYERS[id] = { c, x: c.getContext('2d') }; } return LAYERS[id]; }
function drawShot(shot, T, frame, fps) {
  const L = layer(shot.id), x = L.x, lt = T - shot.start;
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  const k = KINDS[shot.kind];
  if (k) { x.save(); try { k.draw(x, lt, shot, { T, frame, fps, rnd: rng(frame * 131 + shot.id * 7 + 1) }); } catch (e) { console.error('kind ' + shot.kind + ' shot ' + shot.id, e && e.stack || e); } x.restore(); }
  else { drawText(x, 'missing kind: ' + shot.kind, 100, 200, { size: 40, color: [255, 80, 80] }); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
  if (shot.p.chapter) drawChapter(x, lt, shot.p.chapter);
  if (shot.p.cap) drawCaption(x, lt, shot);
  return L.c;
}
function render(T, frame, fps = 24) {
  const out = document.getElementById('c'), ctx = out.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const active = [];
  for (let i = 0; i < SHOTS.length; i++) {
    const s = SHOTS[i], xin = (s.kind === 'black' || (SHOTS[i - 1] && SHOTS[i - 1].kind === 'black')) ? 0.35 : XF;
    const nxt = SHOTS[i + 1]; const xout = nxt ? ((nxt.kind === 'black' || s.kind === 'black') ? 0.35 : XF) : 0;
    if (T >= s.start - xin / 2 && T < s.end + xout / 2) active.push([s, i === 0 ? 1 : clamp((T - (s.start - xin / 2)) / xin)]);
  }
  for (const [s, a] of active) { const c = drawShot(s, T, frame, fps); ctx.globalAlpha = a; ctx.drawImage(c, 0, 0); }
  ctx.globalAlpha = 1;
  // free layers of finished shots
  for (const id in LAYERS) { const s = SHOTS[id]; if (s && T > s.end + 2) { delete LAYERS[id]; } }
  // grain + vignette
  ctx.drawImage(VIGNETTE, 0, 0);
  ctx.save(); ctx.globalAlpha = 0.07; ctx.globalCompositeOperation = 'overlay'; ctx.imageSmoothingEnabled = false;
  ctx.drawImage(GRAIN[frame % GRAIN.length], 0, 0, W, H); ctx.restore();
  // global fade in/out
  const total = DATA.total; const f = Math.min(clamp(T / 1.0), clamp((total - T) / 1.5));
  if (f < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - f})`; ctx.fillRect(0, 0, W, H); }
}
// render a single shot in isolation (preview tool)
function renderSolo(id, lt, frame = 0) {
  const s = SHOTS.find(z => z.id === id); const out = document.getElementById('c'), ctx = out.getContext('2d');
  const c = drawShot(s, s.start + lt, frame, 24); ctx.globalAlpha = 1; ctx.drawImage(c, 0, 0); ctx.drawImage(VIGNETTE, 0, 0);
}
