const S = Studio;
window.CAPTIONS = S.buildCaptions(DATA.words.map(w => ({...w, start: w.start + 0.4, end: w.end + 0.4})));
const room = (t) => `<rect width="1080" height="1920" fill="#0c1430"/>
  <rect x="80" y="180" width="420" height="560" rx="16" fill="#18264f"/><rect x="96" y="196" width="190" height="260" fill="#0a1026"/><rect x="300" y="196" width="184" height="260" fill="#0a1026"/>
  <circle cx="${180 + S.wobble(t,.05,6)}" cy="290" r="36" fill="#e8ecff" opacity=".85"/>
  ${S.particles(t, 26, '#9fb4ff', 3, 6, 3)}
  <rect x="0" y="1380" width="1080" height="540" fill="#0a1128"/><rect x="0" y="1380" width="1080" height="10" fill="#1b2a5a"/>`;
const counter = (t) => { const v = Math.max(0, 10 - Math.floor(S.clamp((t - 2.2) * 3.3, 0, 10))); return v; };
window.SCENES = [{ start: 0, end: 6, draw: (t) => {
  const cam = S.lerp(1.0, 1.18, S.prog(t, 0, 6, 'inOut'));
  const press = S.prog(t, 1.15, 1.3, 'out') * (1 - S.prog(t, 1.35, 1.6, 'out'));
  const glow = 0.6 + 0.4 * Math.sin(t * 7);
  const k = S.prog(t, 2.0, 2.4, 'back');
  const btn = `<g transform="translate(540 1070)">
     <ellipse cx="0" cy="40" rx="190" ry="54" fill="#2a2f3e"/><rect x="-190" y="-10" width="380" height="50" fill="#2a2f3e"/>
     <ellipse cx="0" cy="-10" rx="190" ry="54" fill="#3a4152"/>
     <g transform="translate(0 ${press * 22})"><ellipse cx="0" cy="-40" rx="140" ry="40" fill="#8a0f1c"/><rect x="-140" y="-80" width="280" height="40" fill="#8a0f1c"/>
     <ellipse cx="0" cy="-80" rx="140" ry="40" fill="#ff2840" filter="url(#glow)" opacity="${0.8 + 0.2 * glow}"/><ellipse cx="-40" cy="-92" rx="50" ry="12" fill="#fff" opacity=".35"/></g></g>`;
  const counterSvg = `<g opacity="${k}" transform="translate(540 760) scale(${S.lerp(.6,1,k)})"><rect x="-330" y="-110" width="660" height="190" rx="30" fill="#05070f" stroke="#ff2840" stroke-width="6" filter="url(#glow)"/>
     <text x="0" y="40" text-anchor="middle" font-size="140" font-weight="900" fill="#ff4d5e" font-family="DejaVu Sans Mono, monospace">−${counter(t)} ЛЕТ</text></g>`;
  const hero = S.character({ x: 840, y: 1300, scale: .95, time: t, expr: t < 2 ? 'worried' : 'sad', look: -1, shirt: '#2d3f73', hair: '#2b1d14', armL: S.lerp(10, 40, S.prog(t, .8, 1.2)), talk: 0, blink: (t % 3.1) < .12 });
  return `<g transform="translate(540 1100) scale(${cam}) translate(-540 -1100)">${room(t)}${hero}${btn}${counterSvg}</g>${S.vignette(.75)}`;
}}];
