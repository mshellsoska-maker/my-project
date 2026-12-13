// Studio animation library (runs inside Chromium). Deterministic: everything is a pure function of time t.
// A project's scenes.js defines window.SCENES = [{start, end, draw(t, local, ctx) -> svg string}] using these helpers.
(function () {
  const W = 1080, H = 1920;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = {
    linear: k => k,
    inOut: k => (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
    out: k => 1 - Math.pow(1 - k, 3),
    in: k => k * k * k,
    back: k => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); },
    elastic: k => k === 0 || k === 1 ? k : Math.pow(2, -10 * k) * Math.sin((k * 10 - .75) * (2 * Math.PI / 3)) + 1,
  };
  // progress of t within [a,b] with easing
  const prog = (t, a, b, e = 'inOut') => ease[e](clamp((t - a) / Math.max(b - a, 1e-6)));
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const noise = (x) => { const s = Math.sin(x * 12.9898) * 43758.5453; return s - Math.floor(s); };
  const wobble = (t, f = 1, a = 1, seed = 0) => Math.sin(t * f * 6.283 + seed) * a;

  // ---------- Character ----------
  // opts: {x,y,scale,skin,hair,hairStyle,shirt,pants,expr,look,talk(0..1),blink,armL,armR,tilt,age,glasses,flip}
  const EXPR = {
    neutral: { brow: 0, browY: 0, mouth: 'flat', eye: 1 },
    happy: { brow: -6, browY: -6, mouth: 'smile', eye: .85 },
    sad: { brow: 14, browY: 2, mouth: 'frown', eye: .8 },
    worried: { brow: 18, browY: -8, mouth: 'wavy', eye: 1.05 },
    surprised: { brow: -4, browY: -22, mouth: 'o', eye: 1.35 },
    angry: { brow: -20, browY: 4, mouth: 'frown', eye: .8 },
    tender: { brow: 10, browY: -4, mouth: 'smile', eye: .6 },
    shock: { brow: 6, browY: -26, mouth: 'O', eye: 1.5 },
  };
  function mouthPath(kind, talk) {
    const o = talk * 26;
    if (talk > 0.05 && kind !== 'O' && kind !== 'o') return `<ellipse cx="0" cy="58" rx="${20 + talk * 6}" ry="${4 + o * .55}" fill="#5a1f24"/>`;
    switch (kind) {
      case 'smile': return `<path d="M-26 50 Q0 76 26 50" stroke="#3b1f1f" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      case 'frown': return `<path d="M-22 66 Q0 48 22 66" stroke="#3b1f1f" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      case 'wavy': return `<path d="M-22 60 q8 -8 15 0 t15 0 t15 0" stroke="#3b1f1f" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      case 'o': return `<ellipse cx="0" cy="60" rx="11" ry="14" fill="#5a1f24"/>`;
      case 'O': return `<ellipse cx="0" cy="62" rx="18" ry="24" fill="#5a1f24"/>`;
      default: return `<path d="M-18 58 L18 58" stroke="#3b1f1f" stroke-width="7" stroke-linecap="round"/>`;
    }
  }
  function hairSvg(style, color, age) {
    const c = color;
    switch (style) {
      case 'short': return `<path d="M-92 -30 Q-96 -120 0 -124 Q96 -120 92 -30 Q70 -78 0 -84 Q-60 -80 -92 -30Z" fill="${c}"/>`;
      case 'bun': return `<circle cx="0" cy="-128" r="38" fill="${c}"/><path d="M-94 -10 Q-100 -122 0 -122 Q100 -122 94 -10 Q80 -80 0 -88 Q-80 -80 -94 -10Z" fill="${c}"/>`;
      case 'long': return `<path d="M-98 120 Q-120 -124 0 -126 Q120 -124 98 120 L70 120 Q84 -60 0 -84 Q-84 -60 -70 120Z" fill="${c}"/>`;
      case 'bald': return `<path d="M-96 -10 Q-100 -50 -84 -60 L-84 -20Z M96 -10 Q100 -50 84 -60 L84 -20Z" fill="${c}"/>`;
      case 'curly': return Array.from({ length: 9 }, (_, i) => `<circle cx="${-80 + i * 20}" cy="${-96 - Math.sin(i / 8 * Math.PI) * 30}" r="30" fill="${c}"/>`).join('');
      default: return `<path d="M-92 -30 Q-96 -120 0 -124 Q96 -120 92 -30 Q70 -78 0 -84 Q-60 -80 -92 -30Z" fill="${c}"/>`;
    }
  }
  function character(o) {
    const e = Object.assign({}, EXPR[o.expr || 'neutral']);
    const talk = clamp(o.talk || 0);
    const blink = o.blink ? 0.08 : 1;
    const lookX = (o.look || 0) * 10;
    const s = o.scale || 1, flip = o.flip ? -1 : 1;
    const skin = o.skin || '#f2c6a0', shirt = o.shirt || '#3d6bff', pants = o.pants || '#2b2f3a';
    const armL = o.armL ?? 10, armR = o.armR ?? -10; // degrees from vertical
    const breathe = Math.sin((o.time || 0) * 2.2) * 3;
    const ey = e.eye * blink;
    const wrinkles = o.age === 'old' ? `<path d="M-60 -20 q10 -6 20 0 M40 -20 q10 -6 20 0" stroke="#b58a6c" stroke-width="4" fill="none"/>` : '';
    const glasses = o.glasses ? `<g stroke="#2a2a2a" stroke-width="6" fill="rgba(255,255,255,.15)"><circle cx="-38" cy="4" r="26"/><circle cx="38" cy="4" r="26"/><path d="M-12 4 L12 4"/></g>` : '';
    const arm = (x, deg, side) => `<g transform="translate(${x} -10) rotate(${deg})"><rect x="-17" y="0" width="34" height="170" rx="17" fill="${shirt}"/><circle cx="0" cy="178" r="22" fill="${skin}"/></g>`;
    return `<g transform="translate(${o.x} ${o.y}) scale(${s * flip} ${s}) rotate(${o.tilt || 0})">
      <ellipse cx="0" cy="470" rx="130" ry="18" fill="rgba(0,0,0,.18)"/>
      <rect x="-62" y="250" width="54" height="220" rx="24" fill="${pants}"/><rect x="8" y="250" width="54" height="220" rx="24" fill="${pants}"/>
      ${arm(-95, armL, -1)}${arm(95, armR, 1)}
      <rect x="-100" y="${-20 + breathe}" width="200" height="290" rx="70" fill="${shirt}"/>
      <g transform="translate(0 ${-150 + breathe})">
        <rect x="-26" y="90" width="52" height="50" fill="${skin}"/>
        ${o.hairStyle === 'long' ? hairSvg('long', o.hair || '#3a2618') : ''}
        <ellipse cx="0" cy="0" rx="104" ry="118" fill="${skin}"/>
        <ellipse cx="-104" cy="10" rx="14" ry="22" fill="${skin}"/><ellipse cx="104" cy="10" rx="14" ry="22" fill="${skin}"/>
        ${o.hairStyle === 'long' ? `<path d="M-98 -20 Q-96 -122 0 -124 Q96 -122 98 -20 Q70 -84 0 -88 Q-70 -84 -98 -20Z" fill="${o.hair || '#3a2618'}"/>` : hairSvg(o.hairStyle || 'short', o.hair || '#3a2618', o.age)}
        <g transform="translate(-38 ${4 + e.browY * .2})"><ellipse rx="15" ry="${19 * ey}" fill="#fff"/><circle cx="${lookX}" cy="2" r="${9 * Math.min(1, ey * 1.2)}" fill="#1d1d28"/></g>
        <g transform="translate(38 ${4 + e.browY * .2})"><ellipse rx="15" ry="${19 * ey}" fill="#fff"/><circle cx="${lookX}" cy="2" r="${9 * Math.min(1, ey * 1.2)}" fill="#1d1d28"/></g>
        <rect x="-60" y="${-38 + e.browY}" width="44" height="9" rx="4" fill="#3a2618" transform="rotate(${e.brow} -38 ${-34 + e.browY})"/>
        <rect x="16" y="${-38 + e.browY}" width="44" height="9" rx="4" fill="#3a2618" transform="rotate(${-e.brow} 38 ${-34 + e.browY})"/>
        <ellipse cx="-62" cy="40" rx="16" ry="9" fill="#ff8a8a" opacity=".35"/><ellipse cx="62" cy="40" rx="16" ry="9" fill="#ff8a8a" opacity=".35"/>
        ${wrinkles}${glasses}
        ${mouthPath(e.mouth, talk)}
        ${o.tears ? `<path d="M-40 26 q-6 30 0 44 q6 -14 0 -44" fill="#7cc7ff" opacity="${o.tears}"/>` : ''}
      </g>
    </g>`;
  }

  // ---------- Common props ----------
  const phone = (x, y, s, screenSvg = '', rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">
    <rect x="-150" y="-300" width="300" height="600" rx="44" fill="#14151c"/><rect x="-134" y="-276" width="268" height="552" rx="30" fill="#f6f7fb"/>
    <rect x="-40" y="-290" width="80" height="14" rx="7" fill="#2a2b33"/><g>${screenSvg}</g></g>`;
  const notification = (x, y, w, title, body, color = '#ff3b5c', k = 1) => `<g transform="translate(${x} ${y}) scale(${lerp(.6, 1, k)})" opacity="${k}">
    <rect x="${-w / 2}" y="-70" width="${w}" height="140" rx="32" fill="rgba(255,255,255,.96)" filter="url(#shadow)"/>
    <rect x="${-w / 2 + 26}" y="-38" width="76" height="76" rx="18" fill="${color}"/>
    <text x="${-w / 2 + 64}" y="14" font-size="44" text-anchor="middle" fill="#fff" font-weight="900">₽</text>
    <text x="${-w / 2 + 124}" y="-10" font-size="34" font-weight="800" fill="#111">${esc(title)}</text>
    <text x="${-w / 2 + 124}" y="36" font-size="32" fill="#444">${esc(body)}</text></g>`;
  const bigText = (x, y, txt, size = 96, fill = '#fff', k = 1, stroke = '#000') => `<text x="${x}" y="${y}" font-size="${size}" font-weight="900" text-anchor="middle" fill="${fill}" stroke="${stroke}" stroke-width="${size * .12}" paint-order="stroke" opacity="${k}" transform="translate(${x} ${y}) scale(${lerp(.7, 1, ease.back(k))}) translate(${-x} ${-y})">${esc(txt)}</text>`;
  const vignette = (a = .55) => `<rect width="${W}" height="${H}" fill="url(#vig)" opacity="${a}"/>`;
  const grain = (t, a = .06) => `<rect width="${W}" height="${H}" filter="url(#grain${Math.floor(t * 12) % 3})" opacity="${a}"/>`;
  const rain = (t, n = 80, color = 'rgba(200,220,255,.35)') => Array.from({ length: n }, (_, i) => {
    const x = noise(i) * W, sp = 1400 + noise(i + 7) * 800, y = ((noise(i + 3) * H + t * sp) % (H + 200)) - 100;
    return `<line x1="${x}" y1="${y}" x2="${x - 14}" y2="${y + 60}" stroke="${color}" stroke-width="3"/>`;
  }).join('');
  const particles = (t, n, color, seed = 0, speed = 40, r = 6) => Array.from({ length: n }, (_, i) => {
    const x = (noise(i + seed) * W + wobble(t, .1, 30, i)) % W, y = (H - ((noise(i + seed + 1) * H + t * speed * (0.5 + noise(i + 9))) % H));
    return `<circle cx="${x}" cy="${y}" r="${r * (0.4 + noise(i + 4))}" fill="${color}" opacity="${0.3 + 0.5 * noise(i + 2)}"/>`;
  }).join('');

  const DEFS = `<defs>
    <radialGradient id="vig" cx="50%" cy="45%" r="75%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="1"/></radialGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-opacity=".28"/></filter>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="blur8"><feGaussianBlur stdDeviation="8"/></filter>
    ${[0, 1, 2].map(i => `<filter id="grain${i}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="${i * 17 + 3}"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .9 0"/></filter>`).join('')}
  </defs>`;

  // ---------- Subtitles ----------
  // words: [{text,start,end}] (from ElevenLabs alignment). Groups of up to N words / max chars, broken at punctuation.
  function buildCaptions(words, maxWords = 3, maxChars = 18) {
    const groups = []; let cur = [];
    const clean = words.filter(w => !/^\[.*\]$/.test(w.text) && w.text.trim() && !/^[—–-]$/.test(w.text));
    for (const w of clean) {
      cur.push(w);
      const chars = cur.map(x => x.text).join(' ').length;
      if (cur.length >= maxWords || chars >= maxChars || /[.!?…,:;»]$/.test(w.text)) { groups.push(cur); cur = []; }
    }
    if (cur.length) groups.push(cur);
    return groups.map((g, i) => ({ words: g, start: g[0].start, end: Math.max(g[g.length - 1].end, (groups[i + 1]?.[0]?.start ?? g[g.length - 1].end + .4) - 0.02) }));
  }
  function captions(t, caps, keywords = [], opt = {}) {
    const y = opt.y ?? 1270; // safe zone: above bottom UI (~bottom 22%), centered horizontally away from right-side icons
    const g = caps.find(c => t >= c.start && t < c.end + 0.15);
    if (!g) return '';
    const k = prog(t, g.start, g.start + .12, 'out');
    // split into max 2 balanced lines, then fit font size to the 900px safe width
    const ws = g.words; const total = ws.map(w => w.text).join(' ').length;
    let lines = [ws];
    if (total > 13 && ws.length > 1) {
      let best = 1, bestDiff = 1e9;
      for (let i = 1; i < ws.length; i++) {
        const a = ws.slice(0, i).map(w => w.text).join(' ').length, b = ws.slice(i).map(w => w.text).join(' ').length;
        if (Math.abs(a - b) < bestDiff) { bestDiff = Math.abs(a - b); best = i; }
      }
      lines = [ws.slice(0, best), ws.slice(best)];
    }
    const longest = Math.max(...lines.map(l => l.map(w => w.text).join(' ').length));
    const fs = Math.min(opt.size || 88, 900 / (longest * 0.70));
    const tspans = lines.map((l, li) => l.map((w, wi) => {
      const bare = w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const key = keywords.some(kw => bare.startsWith(kw));
      const active = t >= w.start - 0.03;
      const fill = key ? (opt.keyColor || '#FFD400') : '#fff';
      const pos = wi === 0 ? ` x="0" dy="${li === 0 ? 0 : fs * 1.08}"` : '';
      return `<tspan${pos} fill="${fill}" opacity="${active ? 1 : .5}">${esc(w.text.toUpperCase())}${wi < l.length - 1 ? ' ' : ''}</tspan>`;
    }).join('')).join('');
    const y0 = lines.length > 1 ? -fs * 0.54 : 0;
    return `<g transform="translate(540 ${y + y0}) scale(${lerp(.82, 1, ease.back(k))})">
      <text x="0" y="0" text-anchor="middle" font-size="${fs.toFixed(1)}" font-weight="900" font-family="Montserrat, Inter, sans-serif" stroke="#000" stroke-width="${fs * .16}" stroke-linejoin="round" paint-order="stroke">${tspans}</text></g>`;
  }

  window.Studio = { W, H, clamp, lerp, ease, prog, esc, noise, wobble, character, phone, notification, bigText, vignette, grain, rain, particles, DEFS, buildCaptions, captions };
})();
