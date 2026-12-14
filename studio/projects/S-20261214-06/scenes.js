// S-20261214-06 — "In This World, Everyone Has a Price Tag Above Their Head"
const S = Studio, OFF = 0.3;
const T = v => v + OFF;
window.CAPTIONS = S.buildCaptions(DATA.words.map(w => ({ ...w, start: w.start + OFF, end: w.end + OFF })));
const blinkAt = (t, seed = 0) => ((t + seed) % 3.4) < 0.12;
const ch = (base, o) => S.character(Object.assign({}, base, o));
const headTop = (o) => o.y - 270 * (o.scale || 1);

const ME = { skin: '#e9b48f', hair: '#2b1d14', hairStyle: 'short', shirt: '#4a6fa5', pants: '#2b2f3a' };
const GROOM = { ...ME, shirt: '#1f2937', pants: '#1f2937' };
const GF = { skin: '#f2c6a0', hair: '#7a4a2a', hairStyle: 'long', shirt: '#e05a7a', pants: '#3a2f4a' };
const BRIDE = { ...GF, shirt: '#f5f5f5', pants: '#f5f5f5' };
const COWORKER = { skin: '#8d5a3b', hair: '#1d1d1d', hairStyle: 'curly', shirt: '#3aa17e', pants: '#2b2f3a' };
const BOSS = { skin: '#f0c4a0', hair: '#9aa0a6', hairStyle: 'bald', shirt: '#2b2f3a', pants: '#20232b', glasses: true };
const FRIEND = { skin: '#f6d0b0', hair: '#d9a441', hairStyle: 'short', shirt: '#ff8a3d', pants: '#2b2f3a' };

const city = (t) => S.bgGrad('#1d1640', '#3b2357') +
  [[0, 520, 180], [170, 380, 150], [310, 600, 200], [500, 450, 170], [660, 560, 160], [810, 400, 140], [940, 500, 160]].map(([x, h, w], i) =>
    `<rect x="${x}" y="${1380 - h - 300}" width="${w}" height="${h + 300}" fill="${i % 2 ? '#1a1433' : '#221a40'}"/>` +
    Array.from({ length: 6 }, (_, j) => `<rect x="${x + 20 + (j % 3) * (w / 3.4)}" y="${1380 - h - 260 + Math.floor(j / 3) * 120}" width="22" height="34" fill="#ffd66b" opacity="${S.noise(i * 9 + j) > .45 ? .55 : .08}"/>`).join('')).join('') +
  `<rect x="0" y="1380" width="1080" height="540" fill="#151027"/>`;
const office = (t) => S.bgGrad('#24344f', '#1a2538') + `<rect x="0" y="1380" width="1080" height="540" fill="#121a29"/>
  <rect x="60" y="260" width="300" height="220" rx="10" fill="#2f4466"/><rect x="80" y="280" width="260" height="180" fill="#9fd3ff" opacity=".25"/>
  <rect x="180" y="1150" width="720" height="40" rx="10" fill="#8a6a4a"/><rect x="220" y="1190" width="30" height="300" fill="#6b5236"/><rect x="830" y="1190" width="30" height="300" fill="#6b5236"/>
  <rect x="640" y="1010" width="220" height="140" rx="10" fill="#14161f"/><rect x="655" y="1024" width="190" height="105" fill="#3d6bff" opacity=".6"/>`;
const warm = (t) => S.bgGrad('#3b2346', '#1f1530') + Array.from({ length: 14 }, (_, i) => {
  const x = 40 + i * 75, y = 150 + Math.sin(i * .9) * 40; const tw = .6 + .4 * Math.sin(t * 3 + i);
  return `<circle cx="${x}" cy="${y}" r="12" fill="#ffd98a" opacity="${tw}" filter="url(#glow)"/>`; }).join('') +
  `<path d="M0 150 Q270 230 540 150 T1080 150" stroke="#5a4a3a" stroke-width="3" fill="none"/><rect x="0" y="1380" width="1080" height="540" fill="#1a1226"/>`;
const mirror = (x, y, s, inner = '') => `<g transform="translate(${x} ${y}) scale(${s})">
  <ellipse rx="330" ry="450" fill="#c9a44c"/><ellipse rx="300" ry="420" fill="#7a5a1e"/>
  <clipPath id="mir"><ellipse rx="285" ry="405"/></clipPath>
  <g clip-path="url(#mir)"><rect x="-300" y="-420" width="600" height="840" fill="#8fa3c4"/><rect x="-300" y="-420" width="600" height="840" fill="#2b2140" opacity=".55"/>${inner}
  <path d="M-200 -380 L-80 -380 L-260 300 L-300 300Z" fill="#fff" opacity=".08"/></g>
  ${[0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i / 8 * 6.283; return `<circle cx="${Math.cos(a) * 318}" cy="${Math.sin(a) * 438}" r="16" fill="#f3d98a"/>`; }).join('')}</g>`;
const ringBox = (t, k) => `<g transform="translate(540 800) scale(1.6)">
  <rect x="-130" y="0" width="260" height="130" rx="20" fill="#7a1530"/><rect x="-110" y="20" width="220" height="90" rx="14" fill="#2a0c16"/>
  <g transform="translate(0 0) rotate(${-100 * k}) "><rect x="-130" y="-${110}" width="260" height="110" rx="20" fill="#9a1f40" transform="translate(0 0)"/></g>
  <g opacity="${k}"><circle cx="0" cy="40" r="42" fill="none" stroke="#f3d98a" stroke-width="12"/><path d="M-22 -2 L0 -30 L22 -2 L0 10Z" fill="#dff4ff" filter="url(#glow)"/></g></g>`;
const fmtMoney = v => '$' + Math.round(v).toLocaleString('en-US');
const pill = (x, y, txt, col, k) => `<g transform="translate(${x} ${y}) scale(${S.ease.back(S.clamp(k))})"><rect x="-170" y="-70" width="340" height="140" rx="70" fill="${col}"/><text x="0" y="28" text-anchor="middle" font-size="80" font-weight="900" fill="#fff">${txt}</text></g>`;

window.SCENES = [
  // 1 HOOK — everyone has a tag
  { start: 0, end: 4.4, fadeOut: .2, draw: (t) => {
    const ppl = [[175, COWORKER, '$35', .1], [410, GF, '$900', .35], [660, FRIEND, '$12', .6], [890, BOSS, '$5,000', .85]];
    let body = city(t);
    ppl.forEach(([x, base, tag, d], i) => {
      const o = { ...base, x, y: 1080 + Math.abs(Math.sin(t * 4 + i)) * -10, scale: .7, time: t, expr: 'neutral', look: i % 2 ? -1 : 1, armL: Math.sin(t * 4 + i) * 18, armR: -Math.sin(t * 4 + i) * 18, blink: blinkAt(t, i) };
      body += ch(o, o) + S.priceTag(x, headTop(o) - 6, tag, { k: S.prog(t, d, d + .35), s: .95, swing: Math.sin(t * 2.4 + i) * 6 });
    });
    return S.cam(body, S.lerp(1.0, 1.05, S.prog(t, 0, 4.4)), 540, 900) + S.vignette(.55); } },
  // 2 the price to betray you
  { start: 4.4, end: 7.2, fadeIn: .2, fadeOut: .2, draw: (t) => {
    const k = S.prog(t, 4.5, 4.9);
    const txt = t < T(5.5) ? '$ ? ? ?' : ['$ 7 1 3', '$ 2 0 8', '$ 9 4 1', '$ 5 5 0'][Math.floor(t * 12) % 4];
    return S.cam(city(t) + `<rect width="1080" height="1920" fill="#0b0820" opacity=".55"/>` +
      S.priceTag(540, 1000, txt, { k, s: 2.1, size: 70, swing: Math.sin(t * 2) * 4 }) +
      S.label(540, 380, 'THE PRICE TO', S.prog(t, T(5.4), T(5.7)), { size: 60, color: '#ffd400' }) +
      S.label(540, 470, 'BETRAY YOU', S.prog(t, T(5.52), T(5.85)), { size: 92, color: '#ff4d5e', weight: 900 }), S.lerp(1.0, 1.06, S.prog(t, 4.4, 7.2)), 540, 800) + S.vignette(.6); } },
  // 3 coworker $40
  { start: 7.2, end: 9.6, fadeIn: .2, fadeOut: .15, draw: (t) => {
    const o = { ...COWORKER, x: 420, y: 1060, scale: .95, time: t, expr: t > T(8.1) ? 'happy' : 'neutral', look: 1, blink: blinkAt(t) };
    return S.cam(office(t) + ch(o, o) + S.priceTag(420, headTop(o) - 10, '$40', { k: S.prog(t, T(8.04), T(8.4)), s: 1.15, swing: Math.sin(t * 2.4) * 5 }) +
      S.label(420, 420, 'COWORKER', S.prog(t, T(7.08), T(7.4)), { size: 64, color: '#9fd3ff' }), S.lerp(1.0, 1.07, S.prog(t, 7.2, 9.6)), 540, 900) + S.vignette(.5); } },
  // 4 boss $1,200
  { start: 9.6, end: 11.6, fadeIn: .15, fadeOut: .15, draw: (t) => {
    const o = { ...BOSS, x: 560, y: 1060, scale: .95, time: t, expr: 'angry', look: -1, armL: 25, armR: -25, blink: blinkAt(t) };
    return S.cam(office(t) + ch(o, o) + S.priceTag(560, headTop(o) - 10, '$1,200', { k: S.prog(t, T(10.08), T(10.45)), s: 1.15, swing: Math.sin(t * 2.4) * 5 }) +
      S.label(560, 420, 'BOSS', S.prog(t, T(9.48), T(9.8)), { size: 64, color: '#9fd3ff' }), S.lerp(1.07, 1.0, S.prog(t, 9.6, 11.6)), 540, 900) + S.vignette(.5); } },
  // 5 best friend $2,000,000
  { start: 11.6, end: 14.7, fadeIn: .15, fadeOut: .15, draw: (t) => {
    const o = { ...FRIEND, x: 600, y: 1080, scale: .95, time: t, expr: 'happy', armR: -150 + Math.sin(t * 6) * 15, blink: blinkAt(t) };
    const v = S.lerp(0, 2000000, S.prog(t, T(12.95), T(13.55), 'out'));
    const pk = S.prog(t, T(12.08), T(12.5), 'back');
    const polaroid = pk > 0 ? `<g transform="translate(230 520) rotate(-8) scale(${pk})"><rect x="-150" y="-170" width="300" height="340" rx="8" fill="#f8f4ea" filter="url(#shadow)"/><rect x="-130" y="-150" width="260" height="240" fill="#bfe3ff"/>
      ${S.character({ ...FRIEND, x: -55, y: -10, scale: .26, time: t, expr: 'happy' })}${S.character({ ...ME, x: 55, y: -10, scale: .26, time: t, expr: 'happy' })}
      <text x="0" y="140" text-anchor="middle" font-size="30" font-weight="800" fill="#555">BEST FRIENDS</text></g>` : '';
    return S.cam(city(t) + polaroid + ch(o, o) + S.priceTag(600, headTop(o) - 10, t > T(12.95) ? fmtMoney(v) : '$', { k: S.prog(t, T(12.8), T(13.05)), s: 1.0, swing: Math.sin(t * 2.4) * 4, fill: v > 1999000 ? '#ffd400' : '#ffe680' }) +
      S.label(640, 330, 'BEST FRIEND', S.prog(t, T(11.4), T(11.7)), { size: 64, color: '#ffd400' }), S.lerp(1.0, 1.08, S.prog(t, 11.6, 14.7)), 540, 900, ...S.shake(t, T(13.55), .25, 10)) + S.vignette(.5); } },
  // 6 girlfriend — no tag at all
  { start: 14.7, end: 20.6, fadeIn: .2, fadeOut: .2, draw: (t) => {
    const g = { ...GF, x: 480, y: 1080, scale: 1, time: t, expr: 'happy', look: 1, blink: blinkAt(t) };
    const me = { ...ME, x: 930, y: 1100, scale: .9, time: t, expr: t > T(17) ? 'tender' : 'surprised', flip: true, look: -1, blink: blinkAt(t, 2) };
    const ek = S.prog(t, T(15.52), T(15.9)); const fade = 1 - S.prog(t, T(16.9), T(17.5));
    const hearts = t > T(17.0) ? Array.from({ length: 10 }, (_, i) => { const u = ((t - T(17)) * .35 + i / 10) % 1; return S.heart(480 + Math.sin(i * 2.3 + t) * 220, 820 - u * 600, .35 + .2 * S.noise(i), '#ff5d8a', 0, 1).replace('<g ', `<g opacity="${(1 - u) * S.prog(t, T(17), T(17.4))}" `); }).join('') : '';
    return S.cam(warm(t) + ch(g, g) + ch(me, me) + S.priceTag(480, headTop(g) - 10, '?', { k: ek, s: 1.15, empty: true, alpha: fade, size: 80 }) + hearts +
      S.label(480, 420, 'GIRLFRIEND', S.prog(t, T(14.52), T(14.85)), { size: 64, color: '#ff9fb8' }), S.lerp(1.0, 1.08, S.prog(t, 14.7, 20.6)), 540, 900) + S.vignette(.5); } },
  // 7 proposal — ring box
  { start: 20.6, end: 22.5, fadeIn: .15, fadeOut: .2, draw: (t) => {
    const k = S.prog(t, T(20.35), T(20.8), 'back');
    return S.cam(S.bgGrad('#1a0f22', '#0c0812') + `<ellipse cx="540" cy="860" rx="420" ry="420" fill="#ffd98a" opacity=".12" filter="url(#blur8)"/>` + ringBox(t, k) + (k > .5 ? S.sparkles(t, 540, 780, 14, 220) : ''), S.lerp(1.0, 1.12, S.prog(t, 20.6, 22.5)), 540, 800) + S.vignette(.6); } },
  // 8 you can't see your own tag — except in a wedding mirror
  { start: 22.5, end: 29.4, fadeIn: .2, fadeOut: .2, draw: (t) => {
    const mk = S.prog(t, T(26.4), T(27.0), 'out');
    const meX = S.lerp(540, 300, mk);
    const me = { ...ME, x: meX, y: 1080, scale: .95, time: t, expr: t < T(24.0) ? 'worried' : 'neutral', look: mk > .5 ? 1 : 0, blink: blinkAt(t) };
    const xk = S.prog(t, T(24.0), T(24.25)) * (1 - S.prog(t, T(25.0), T(25.4)));
    const xs = xk > 0 ? `<g transform="translate(${meX} ${headTop(me) - 130}) scale(${S.lerp(1.6, 1, xk)})" opacity="${xk}"><path d="M-110 -80 L110 80 M110 -80 L-110 80" stroke="#ff2840" stroke-width="26" stroke-linecap="round"/></g>` : '';
    return S.cam(warm(t) + ch(me, me) + S.priceTag(meX, headTop(me) - 10, '$ ? ? ?', { k: S.prog(t, T(22.6), T(23.0)), s: 1.0, empty: true, blur: true, alpha: 1 - mk }) + xs +
      (mk > 0 ? mirror(S.lerp(1400, 790, mk), 820, .62) + (t > T(27.8) ? S.sparkles(t, 790, 820, 12, 260) : '') : '') +
      S.label(640, 400, 'WEDDING MIRROR', S.prog(t, T(26.6), T(27.0)), { size: 50, color: '#f3d98a' }), S.lerp(1.0, 1.08, S.prog(t, 22.5, 29.4)), 540, 900) + S.vignette(.55); } },
  // 9 wedding day — looking into the mirror
  { start: 29.4, end: 34.3, fadeIn: .2, draw: (t) => {
    const z = S.lerp(1.0, 1.25, S.prog(t, 29.4, 34.3)); const outlineK = S.prog(t, T(31.36), T(31.8));
    const fillA = S.prog(t, T(32.64), T(33.6));
    const scramble = fillA > 0 ? ['$ 4 7', '$ 9 1', '$ 3 8', '$ 6 2'][Math.floor(t * 14) % 4] : '';
    const refl = `${S.character({ ...GROOM, x: 0, y: 120, scale: .85, time: t, expr: 'neutral', look: 0, blink: blinkAt(t) })}
      ${outlineK > 0 ? S.priceTag(0, 120 - 270 * .85 - 6, scramble || '', { k: outlineK, s: 1, empty: fillA < .5, stroke: '#ff4d5e', fill: '#ff2840', textColor: '#fff', glow: fillA > .5, size: 64 }) : ''}`;
        return S.cam(warm(t) + mirror(640, 800, 1.0, refl), z, 640, 640) + S.vignette(.6); } },
  // 10 reveal — $200
  { start: 34.3, end: 36.3, fadeOut: .2, draw: (t) => {
    const refl = `${S.character({ ...GROOM, x: 0, y: 120, scale: .85, time: t, expr: 'shock', blink: false })}
      ${S.priceTag(0, 120 - 270 * .85 - 6, '$200', { k: 1, s: 1.25, fill: '#ff2840', stroke: '#ffd0d5', textColor: '#fff', glow: true, size: 72, swing: Math.sin(t * 3) * 3 })}`;
    return S.cam(warm(t) + mirror(640, 800, 1.0, refl), S.lerp(1.45, 1.35, S.prog(t, 34.3, 36.3)), 640, 560, ...S.shake(t, 34.3, .45, 22)) + S.flash(t, 34.3, .35, 'rgba(255,40,64,.55)') + S.vignette(.65); } },
  // 11 she never had a tag... I would.
  { start: 36.3, end: 41.8, fadeIn: .2, fadeOut: .2, draw: (t) => {
    const b = { ...BRIDE, x: 300, y: 1080, scale: .95, time: t, expr: 'happy', look: 1, blink: blinkAt(t) };
    const gx = { ...GROOM, x: 780, y: 1080, scale: .95, time: t, expr: t > T(40.5) ? 'sad' : (t > T(39.0) ? 'worried' : 'tender'), flip: true, look: -1, tears: S.prog(t, T(40.9), T(41.6)), blink: blinkAt(t, 1) };
    const flick = t > T(39.2) ? (Math.sin(t * 30) > -.3 ? 1 : .4) : 1;
    const veil = `<path d="M${300 - 110} ${1080 - 270 * .95 + 40} Q300 ${1080 - 290 * .95} ${300 + 110} ${1080 - 270 * .95 + 40} L${300 + 160} ${1080 + 120} L${300 - 160} ${1080 + 120}Z" fill="#fff" opacity=".35"/>`;
    return S.cam(warm(t) + ch(b, b) + veil + S.sparkles(t, 300, headTop(b) - 60, 10, 120) + ch(gx, gx) +
      S.priceTag(780, headTop(gx) - 10, '$200', { k: 1, s: 1.1, fill: '#ff2840', stroke: '#ffd0d5', textColor: '#fff', glow: true, alpha: flick, swing: Math.sin(t * 2.4) * 4 }), S.lerp(1.0, 1.1, S.prog(t, 36.3, 41.8)), 540, 900) + S.vignette(.55); } },
  // 12 CTA — would you want to see yours?
  { start: 41.8, end: 44.4, fadeIn: .2, draw: (t) => {
    const k = S.prog(t, 42.0, 42.5, 'back');
    return S.cam(S.bgGrad('#1d1640', '#0c0820') + S.particles(t, 30, '#ffd66b', 4, 10, 3) +
      S.priceTag(540, 1060, 'YOU: $ ? ? ?', { k: S.prog(t, 41.9, 42.3), s: 1.5, empty: true, stroke: '#ffd400', size: 66, swing: Math.sin(t * 2) * 4 }) +
      pill(330, 400, 'YES', '#1fb86a', k) + pill(750, 400, 'NO', '#e0354a', k), S.lerp(1.0, 1.06, S.prog(t, 41.8, 44.4)), 540, 900) + S.vignette(.6); } },
];
