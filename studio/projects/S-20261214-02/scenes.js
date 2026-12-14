// S-20261214-02 — "In This World, You Can Give Your Mom 10 Years of Your Life"
const S = Studio, OFF = 0.3;
const T = v => v + OFF; // VO time -> video time
window.CAPTIONS = S.buildCaptions(DATA.words.map(w => ({ ...w, text: w.text.replace(/["“”]/g, ''), start: w.start + OFF, end: w.end + OFF })));
const blinkAt = (t, seed = 0) => ((t + seed) % 3.3) < 0.12;
const inR = (t, a, b) => t >= a && t < b;
const talkIf = (t, ranges) => ranges.some(([a, b]) => inR(t, T(a), T(b))) ? talkAt(t) : 0;

// characters
const SON = { skin: '#f2c6a0', hair: '#3a2618', hairStyle: 'short', shirt: '#2f6fb3', pants: '#2b2f3a' };
const MOM = { skin: '#efc3a0', hair: '#cfd1d8', hairStyle: 'bun', shirt: '#b5527a', pants: '#4a3a4a', age: 'old', glasses: true };
const YMOM = { skin: '#efc3a0', hair: '#5a3a22', hairStyle: 'bun', shirt: '#b5527a', pants: '#4a3a4a' };
const ch = (base, o) => S.character(Object.assign({}, base, o));

// backgrounds
const night = (t) => S.bgGrad('#0b1030', '#1a1240') + S.particles(t, 40, '#c9d4ff', 11, 8, 3);
const kitchen = (t) => S.bgGrad('#1b1a3a', '#2b2142') + `
  <rect x="640" y="230" width="320" height="380" rx="14" fill="#0d1230" stroke="#3b355e" stroke-width="14"/><path d="M800 230 V610 M640 420 H960" stroke="#3b355e" stroke-width="10"/>
  <circle cx="${730 + S.wobble(t, .03, 4)}" cy="320" r="38" fill="#f4f1d0" opacity=".9"/>
  <rect x="60" y="250" width="420" height="230" rx="12" fill="#3a2d4f"/><path d="M270 250 V480" stroke="#2a2040" stroke-width="8"/>
  <circle cx="250" cy="365" r="7" fill="#c9b27a"/><circle cx="290" cy="365" r="7" fill="#c9b27a"/>
  <path d="M540 0 V120" stroke="#222" stroke-width="4"/><path d="M480 120 H600 L570 170 H510Z" fill="#f2c46b"/><ellipse cx="540" cy="175" rx="160" ry="30" fill="#f2c46b" opacity=".12"/>
  <rect x="0" y="1380" width="1080" height="540" fill="#241b36"/><rect x="0" y="1370" width="1080" height="22" fill="#3a2d4f"/>`;
const hospital = (t) => S.bgGrad('#123a44', '#0d2a33') + `
  <rect x="0" y="1380" width="1080" height="540" fill="#0b2129"/>
  <rect x="300" y="820" width="480" height="70" rx="20" fill="#d9e6ea"/><rect x="290" y="760" width="40" height="420" rx="12" fill="#9fb6bd"/><rect x="750" y="760" width="40" height="420" rx="12" fill="#9fb6bd"/>`;
const nicu = (t) => S.bgGrad('#0a1f3d', '#06142a') + S.particles(t, 30, '#7fb2ff', 5, 6, 3) + `<rect x="0" y="1400" width="1080" height="520" fill="#061022"/>`;

// incubator with tiny baby
const incubator = (x, y, t) => `<g transform="translate(${x} ${y})">
  <rect x="-260" y="120" width="520" height="40" rx="10" fill="#9fb6c9"/><rect x="-30" y="160" width="60" height="260" fill="#7d93a8"/><rect x="-160" y="410" width="320" height="26" rx="12" fill="#7d93a8"/>
  <rect x="-240" y="80" width="480" height="50" rx="12" fill="#e9f1f7"/>
  <g transform="translate(0 ${60 + Math.sin(t * 2.2) * 2})"><ellipse cx="-20" cy="0" rx="70" ry="30" fill="#f5c9b0"/><circle cx="70" cy="-6" r="34" fill="#f5c9b0"/><path d="M58 -8 q6 4 12 0" stroke="#7a4a3a" stroke-width="3" fill="none"/>
  <rect x="-90" y="-22" width="110" height="48" rx="20" fill="#cfe3ff"/></g>
  <path d="M-250 90 Q-250 -150 0 -150 Q250 -150 250 90Z" fill="rgba(190,230,255,.18)" stroke="rgba(200,235,255,.7)" stroke-width="6"/>
  <circle cx="-140" cy="30" r="34" fill="none" stroke="rgba(200,235,255,.7)" stroke-width="6"/><circle cx="140" cy="30" r="34" fill="none" stroke="rgba(200,235,255,.7)" stroke-width="6"/></g>`;

// beam of life particles from (x1,y1) to (x2,y2)
const beam = (t, x1, y1, x2, y2, k) => k <= 0 ? '' : Array.from({ length: 26 }, (_, i) => {
  const u = ((i / 26) + t * .7) % 1; const x = S.lerp(x1, x2, u), y = S.lerp(y1, y2, u) - Math.sin(u * Math.PI) * 220;
  return `<circle cx="${x}" cy="${y}" r="${9 + 5 * Math.sin(i)}" fill="#ffd66b" opacity="${k * (0.5 + 0.5 * Math.sin(u * Math.PI))}" filter="url(#glow)"/>`; }).join('');

// close-up forearm with button (for sleeve / used reveal)
const forearm = (t, o = {}) => `<g transform="translate(540 ${o.y || 760})">
  <path d="M-620 -150 L-60 -120 Q40 -116 60 -60 L80 120 Q60 170 -40 160 L-620 160Z" fill="${o.skin || MOM.skin}"/>
  ${o.sleeve !== undefined ? `<path d="M-640 -170 L${-640 + 400 * (1 - o.sleeve)} -170 L${-610 + 400 * (1 - o.sleeve)} 180 L-640 180Z" fill="${o.shirtC || MOM.shirt}"/>` : ''}
  <path d="M60 -60 Q170 -90 250 -40 Q300 0 260 50 Q300 90 250 120 Q180 170 80 120Z" fill="${o.skin || MOM.skin}"/>
  <g transform="translate(-230 -40) scale(.55)">${S.bigButton(0, 0, 1, { gray: o.gray, glow: o.glow ?? 1, crack: o.gray })}</g></g>`;

window.SCENES = [
  // 1 HOOK — the button
  { start: 0, end: 3.6, fadeOut: .25, draw: (t) => {
    const z = S.lerp(1.0, 1.12, S.prog(t, 0, 3.6)); const glow = .6 + .4 * Math.sin(t * 6);
    const rings = [0, 1, 2].map(i => { const u = ((t * .6) + i / 3) % 1; return `<ellipse cx="540" cy="860" rx="${200 + u * 330}" ry="${70 + u * 110}" fill="none" stroke="#ff2840" stroke-width="5" opacity="${(1 - u) * .6}"/>`; }).join('');
    return S.cam(night(t) + rings + S.bigButton(540, 940, 1.7, { glow, label: '' }) +
      S.box(540, 460, '+10 YEARS', { k: S.prog(t, .15, .6), size: 104, color: '#ffd66b', stroke: '#ffd66b', glow: true }), z, 540, 900) + S.vignette(.7); } },
  // 2 transfer of 10 years
  { start: 3.6, end: 9.6, fadeIn: .25, fadeOut: .25, draw: (t) => {
    const k = S.prog(t, T(4.3), T(5.0)); const z = S.lerp(1.05, 1.0, S.prog(t, 3.6, 9.6));
    const son = { ...SON, x: 260, y: 1090, scale: .85, time: t, expr: 'tender', armR: S.lerp(-10, -70, k), blink: blinkAt(t) };
    const mom = { ...MOM, x: 820, y: 1090, scale: .85, time: t, expr: t > T(6.6) ? 'happy' : 'neutral', flip: true, blink: blinkAt(t, 1) };
    const [hx, hy] = S.handPos(son, 'R');
    const st = S.prog(t, T(7.92), T(8.15), 'linear');
    return S.cam(night(t) + ch(son, son) + ch(mom, mom) + S.wristDot(son, 'R') + beam(t, hx, hy - 30, 760, 900, k * (1 - S.prog(t, T(8.0), T(8.4)))) +
      S.box(290, 470, '−10 YEARS', { k: S.prog(t, T(4.5), T(4.9)), size: 58, color: '#ff4d5e' }) +
      S.box(790, 470, '+10 YEARS', { k: S.prog(t, T(6.0), T(6.4)), size: 58, color: '#6bff9e', stroke: '#6bff9e' }) +
      S.stamp(540, 300, 'NO REFUNDS', st, '#ff2840', -8, 96), z, 540, 900, ...S.shake(t, T(8.1), .3, 14)) + S.vignette(.6); } },
  // 3 mom is sick
  { start: 9.6, end: 15.6, fadeIn: .25, fadeOut: .25, draw: (t) => {
    const z = S.lerp(1.0, 1.1, S.prog(t, 9.6, 15.6));
    const mom = ch(MOM, { x: 540, y: 1060, scale: .95, time: t, expr: t > T(11.6) ? 'sad' : 'tender', look: -.4, blink: blinkAt(t) });
    const blanket = `<rect x="270" y="1180" width="540" height="360" rx="40" fill="#7fa3b0"/><rect x="270" y="1180" width="540" height="40" rx="20" fill="#a9c6cf"/>`;
    const hb = 1 + .08 * Math.max(0, Math.sin(t * 7)); const crack = S.prog(t, T(12.2), T(12.6));
    const k61 = S.prog(t, T(10.36), T(10.7)) * (1 - S.prog(t, T(13.3), T(13.6)));
    const kh = S.prog(t, T(11.7), T(12.0)) * (1 - S.prog(t, T(13.3), T(13.6)));
    const cal = S.prog(t, T(13.5), T(13.9));
    const calSvg = cal > 0 ? `<g transform="translate(540 420) scale(${S.lerp(.5, 1, S.ease.back(cal))})" opacity="${cal}"><rect x="-210" y="-170" width="420" height="340" rx="30" fill="#fff" filter="url(#shadow)"/><rect x="-210" y="-170" width="420" height="100" rx="30" fill="#ff3b5c"/><rect x="-210" y="-100" width="420" height="30" fill="#ff3b5c"/>
      <text x="0" y="-100" text-anchor="middle" font-size="54" font-weight="900" fill="#fff">DOCTORS SAY</text><text x="0" y="80" text-anchor="middle" font-size="96" font-weight="900" fill="#14161f">1 YEAR</text></g>` : '';
    return S.cam(hospital(t) + mom + blanket + S.monitor(190, 640, t, { w: 280, h: 170, color: t > T(12.2) ? '#ff5d6c' : '#3dff9a' }) +
      (k61 > 0 ? `<g opacity="${k61}">${S.bigText(300, 470, '61', 190 * S.lerp(.7, 1, S.ease.back(k61)), '#fff', 1)}<text x="300" y="530" text-anchor="middle" font-size="40" font-weight="800" fill="#bfe3ea" letter-spacing="4">YEARS OLD</text></g>` : '') +
      (kh > 0 ? `<g opacity="${kh}">${S.heart(800, 420, 1.5 * S.lerp(.6, 1, S.ease.back(kh)), '#ff3b5c', crack, hb)}</g>` : '') + calSvg, z, 540, 900) + S.vignette(.6); } },
  // 4 kitchen, thumb on the button
  { start: 15.6, end: 19.9, fadeIn: .25, fadeOut: .2, draw: (t) => {
    const z = S.lerp(1.0, 1.16, S.prog(t, 15.6, 19.9));
    const son = { ...SON, x: 540, y: 1100, scale: .95, time: t, expr: 'worried', armR: -35, armL: 30, look: 1, blink: blinkAt(t) };
    const kz = S.prog(t, T(17.6), T(18.1), 'back'); const tremble = Math.sin(t * 40) * 3;
    const thumbY = S.lerp(-160, 75, S.prog(t, T(17.9), T(18.5)));
    const insert = kz > 0 ? `<g transform="translate(540 450) scale(${kz})"><circle r="260" fill="#14101f" stroke="#fff" stroke-width="10"/>
      <clipPath id="ins4"><circle r="250"/></clipPath><g clip-path="url(#ins4)">${S.bigButton(0, 120, .9, { glow: .7 + .3 * Math.sin(t * 8) })}
      <g transform="translate(${20 + tremble} ${thumbY})"><rect x="-55" y="-300" width="110" height="260" rx="55" fill="${SON.skin}"/><ellipse cx="0" cy="-60" rx="42" ry="30" fill="#f7d9c2"/></g></g></g>` : '';
    return S.cam(kitchen(t) + ch(son, son) + S.wristDot(son, 'R') + insert, z, 540, 820) + S.vignette(.65); } },
  // 5 mom grabs the hand: "Don't you dare"
  { start: 19.9, end: 22.7, fadeIn: .15, fadeOut: .2, draw: (t) => {
    const k = S.prog(t, T(19.5), T(19.95), 'back');
    const mom = { ...MOM, x: S.lerp(120, 330, S.prog(t, 19.9, T(19.9), 'out')), y: 1100, scale: .95, time: t, expr: 'angry', armR: S.lerp(-10, -78, k), look: 1, talk: talkIf(t, [[20.96, 22.0]]), blink: blinkAt(t) };
    const son = { ...SON, x: 790, y: 1100, scale: .95, time: t, expr: 'surprised', armL: 40, flip: true, look: -1, blink: blinkAt(t, 2) };
    return S.cam(kitchen(t) + ch(son, son) + S.wristDot(son, 'L') + ch(mom, mom), 1.04, 540, 900, ...S.shake(t, T(19.95), .3, 12)) + S.vignette(.6); } },
  // 6 son pleads, thought bubble of kids
  { start: 22.7, end: 27.1, fadeIn: .2, fadeOut: .2, draw: (t) => {
    const z = S.lerp(1.0, 1.08, S.prog(t, 22.7, 27.1));
    const son = ch(SON, { x: 560, y: 1110, scale: 1, time: t, expr: 'worried', armL: 25, armR: -25, talk: talkIf(t, [[22.48, 26.32]]), blink: blinkAt(t) });
    const kb = S.prog(t, T(24.7), T(25.1), 'back');
    const bubble = kb > 0 ? `<g transform="translate(540 430) scale(${kb})"><ellipse rx="400" ry="240" fill="#fff" opacity=".96"/><circle cx="-120" cy="300" r="34" fill="#fff" opacity=".9"/><circle cx="-80" cy="370" r="20" fill="#fff" opacity=".85"/>
      <clipPath id="bub6"><ellipse rx="380" ry="225"/></clipPath><g clip-path="url(#bub6)">
      ${S.character({ ...MOM, x: 160, y: 40, scale: .5, time: t, expr: 'happy', blink: blinkAt(t, 1) })}
      ${S.character({ skin: '#f2c6a0', hair: '#6b4a2a', hairStyle: 'curly', shirt: '#ffb02e', x: -160, y: 110, scale: .3, time: t, expr: 'happy', armR: -150 + Math.sin(t * 8) * 20 })}
      ${S.character({ skin: '#f2c6a0', hair: '#3a2618', hairStyle: 'short', shirt: '#4cd3a0', x: -20, y: 120, scale: .27, time: t, expr: 'happy', armL: 150 })}</g></g>` : '';
    return S.cam(kitchen(t) + son + bubble, z, 540, 900) + S.vignette(.6); } },
  // 7 mom laughs, cries, rolls up her sleeve
  { start: 27.1, end: 31.8, fadeIn: .2, fadeOut: .2, draw: (t) => {
    const z = S.lerp(1.06, 1.2, S.prog(t, 27.1, 31.8));
    const expr = t < T(28.1) ? 'happy' : 'sad'; const tears = S.prog(t, T(28.5), T(29.2));
    const roll = S.prog(t, T(29.8), T(30.9));
    const mom = { ...MOM, x: 540, y: 1100, scale: 1, time: t, expr, tears, armR: S.lerp(-10, -95, roll), armL: S.lerp(10, 60, roll), blink: blinkAt(t) };
    return S.cam(kitchen(t) + ch(mom, mom) + (roll > .6 ? S.wristDot(mom, 'R', '#8d929c', 18, false) : ''), z, 540, 860) + S.vignette(.6); } },
  // 8 the gray button — USED
  { start: 31.8, end: 35.1, fadeIn: .1, fadeOut: .2, draw: (t) => {
    const z = S.lerp(1.0, 1.1, S.prog(t, 31.8, 35.1));
    const body = S.bgGrad('#1d1d24', '#101015') + forearm(t, { gray: true, sleeve: .15, y: 900 }) +
      S.stamp(540, 470, 'USED', S.prog(t, T(33.84), T(34.05), 'linear'), '#c9ccd3', -12, 150);
    return S.cam(body, z, 540, 820, ...S.shake(t, T(33.95), .35, 16)) + S.vignette(.8); } },
  // 9 flashback — NICU, 34 years ago
  { start: 35.1, end: 43.2, fadeIn: .3, fadeOut: .25, draw: (t) => {
    const z = S.lerp(1.0, 1.12, S.prog(t, 35.1, 43.2));
    const press = S.prog(t, T(41.9), T(42.05)) * (1 - S.prog(t, T(42.15), T(42.4)));
    const ym = { ...YMOM, x: 840, y: 1120, scale: .9, time: t, expr: t > T(40.8) ? 'worried' : 'sad', tears: S.prog(t, T(40.5), T(41.2)), armR: S.lerp(-10, -60, S.prog(t, T(41.3), T(41.8))), flip: true, look: -1, blink: blinkAt(t) };
    const used = t > T(42.15);
    const flat = S.prog(t, T(40.9), T(41.5)) * (1 - S.prog(t, T(42.3), T(42.8)));
    const title = S.box(540, 330, '34 YEARS AGO', { k: S.prog(t, 35.3, 35.7), size: 76, fill: 'rgba(5,10,25,.85)', stroke: '#9cc7ff', color: '#d6e8ff' });
    const lb1 = S.label(540, 480, '2 MONTHS EARLY', S.prog(t, T(38.08), T(38.4)), { size: 52, color: '#9cc7ff' });
    const lb2 = S.box(540, 610, '3 LBS', { k: S.prog(t, T(39.52), T(39.85)), size: 80, fill: '#fff', stroke: '#9cc7ff', color: '#0a1f3d' });
    const btn = `<g transform="translate(${S.handPos(ym, 'R')[0]} ${S.handPos(ym, 'R')[1] - 28})"><circle r="17" fill="${used ? '#8d929c' : '#ff2840'}" stroke="#14161f" stroke-width="4" ${used ? '' : 'filter="url(#glow)"'}/></g>`;
    const body = nicu(t) + incubator(380, 900, t) + S.monitor(150, 760, t, { w: 240, h: 150, color: flat > .5 ? '#ff5d6c' : '#3dff9a', flat }) + ch(ym, ym) + btn + title + lb1 + lb2;
    return S.cam(body, z, 540, 900) + S.flash(t, T(42.05), .6, '#ffd66b') + S.grain(t, .08) + S.vignette(.75); } },
  // 10 older than her friends / never told me
  { start: 43.2, end: 48.1, fadeIn: .25, fadeOut: .2, draw: (t) => {
    if (t < T(45.6)) {
      const z = S.lerp(1.0, 1.08, S.prog(t, 43.2, T(45.6)));
      const fr = (x, hair, shirt, i) => S.character({ skin: '#efc3a0', hair, hairStyle: i % 2 ? 'long' : 'short', shirt, x, y: 900, scale: .62, time: t, expr: 'happy', blink: blinkAt(t, i) });
      const photo = `<rect x="70" y="320" width="940" height="820" rx="20" fill="#f4ecdf" filter="url(#shadow)"/><rect x="110" y="360" width="860" height="660" fill="#e8d9c2"/>`;
      return S.cam(S.bgGrad('#2b2142', '#1b1a3a') + photo + fr(230, '#6b4a2a', '#5aa9e6', 1) + fr(420, '#3a2618', '#e6a15a', 2) + ch(MOM, { x: 600, y: 900, scale: .62, time: t, expr: 'tender', blink: blinkAt(t, 3) }) + fr(810, '#8a5a2a', '#6bd3a0', 4) +
        `<text x="540" y="440" text-anchor="middle" font-size="44" font-weight="800" fill="#6b5a44" letter-spacing="3">CLASS OF '78 REUNION</text>` +
        `<circle cx="600" cy="${900 - 150 * .62 - 10}" r="${120 * S.prog(t, T(44.4), T(44.9), 'back')}" fill="none" stroke="#ff2840" stroke-width="10"/>`, z, 540, 720) + S.vignette(.55);
    }
    const z = S.lerp(1.1, 1.25, S.prog(t, T(45.6), 48.1));
    return S.cam(kitchen(t) + ch(MOM, { x: 540, y: 1100, scale: 1, time: t, expr: 'tender', tears: .5, blink: blinkAt(t) }), z, 540, 860) + S.vignette(.65); } },
  // 11 I pressed mine anyway
  { start: 48.1, end: 50.0, fadeIn: .15, draw: (t) => {
    const press = S.prog(t, T(48.16), T(48.3)) * (1 - S.prog(t, T(48.5), T(48.8)));
    const z = S.lerp(1.0, 1.1, S.prog(t, 48.1, 50));
    return S.cam(night(t) + S.bigButton(540, 980, 1.7, { press, glow: 1 }) + S.box(540, 470, '−10 YEARS', { k: S.prog(t, T(48.5), T(48.9)), size: 104 }), z, 540, 900, ...S.shake(t, T(48.3), .4, 20)) + S.flash(t, T(48.3), .5, 'rgba(255,214,107,.7)') + S.vignette(.7); } },
  // 12 CTA — would you press yours?
  { start: 50.0, end: 52.6, draw: (t) => {
    const glow = .6 + .4 * Math.sin(t * 6); const k = S.prog(t, 50.3, 50.8, 'back');
    const pill = (x, txt, col) => `<g transform="translate(${x} 420) scale(${k})"><rect x="-170" y="-70" width="340" height="140" rx="70" fill="${col}"/><text x="0" y="28" text-anchor="middle" font-size="80" font-weight="900" fill="#fff">${txt}</text></g>`;
    return S.cam(night(t) + S.bigButton(540, 940, 1.7, { glow }) + pill(330, 'YES', '#1fb86a') + pill(750, 'NO', '#e0354a'), S.lerp(1.0, 1.08, S.prog(t, 50, 52.6)), 540, 900) + S.vignette(.7); } },
];
