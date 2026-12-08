// ===== mod_sky.js — exterior sky (calm -> thunderstorm -> breakup -> falling debris), cabin window, black =====
(function () {
  const TAU = Math.PI * 2;
  const HW = W / 2, HH = H / 2;            // half-res scratch size
  const fract = x => x - Math.floor(x);
  const wrap = (x, span) => ((x % span) + span) % span;
  function hash1(n) { return fract(Math.sin(n * 127.1 + 311.7) * 43758.5453); }
  function vnoise(x, s) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash1(i + s * 57.3), hash1(i + 1 + s * 57.3), u) * 2 - 1; }
  function fbm(x, s) { return vnoise(x, s) * 0.55 + vnoise(x * 2.1, s + 3) * 0.3 + vnoise(x * 4.3, s + 7) * 0.15; }
  function rrect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r); c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y); c.closePath();
  }
  function scratch(key) { return cached('sky:scr:' + key, () => { const c = mk(HW, HH); return { c, x: c.getContext('2d') }; }); }

  // ------------------------------------------------------------------ cloud sprites
  const TONES = {
    calm: { lit: [255, 247, 234], shade: [176, 182, 200], mid: [222, 214, 210] },
    storm: { lit: [84, 92, 106], shade: [17, 20, 26], mid: [40, 45, 54] },
  };
  // type: 0..3 cumulus clumps, 4..5 flat wisps
  function cloudSprite(type, tone) {
    if (type === 6) return stratusSprite(tone);
    return cached('sky:cl:' + type + ':' + tone, () => {
      const wisp = type >= 4, w = 520, h = wisp ? 200 : 300;
      const tmp = mk(w, h), x = tmp.getContext('2d'), r = rng(900 + type * 31), T = TONES[tone];
      const puffs = [], n = wisp ? 16 : 20, base = h * (wisp ? 0.62 : 0.8), cx = w / 2;
      for (let i = 0; i < n; i++) {
        const px = cx + (r() - 0.5) * w * (wisp ? 0.78 : 0.62);
        const hf = 1 - Math.abs(px - cx) / (w * 0.45);
        const rad = h * (wisp ? 0.11 + 0.08 * r() : 0.15 + 0.13 * r()) * (0.65 + 0.5 * hf);
        const py = base - rad * 0.5 - r() * h * (wisp ? 0.18 : 0.42) * Math.max(0.15, hf);
        puffs.push([px, py, rad]);
      }
      puffs.sort((a, b) => b[1] - a[1]);
      for (const [px, py, rad] of puffs) {               // body
        const g = x.createRadialGradient(px, py + rad * 0.2, 0, px, py + rad * 0.2, rad * 1.15);
        g.addColorStop(0, rgba(T.mid, 0.95)); g.addColorStop(0.55, rgba(mix(T.mid, T.shade, 0.6), 0.75)); g.addColorStop(1, rgba(T.shade, 0));
        x.fillStyle = g; x.beginPath(); x.arc(px, py + rad * 0.2, rad * 1.15, 0, TAU); x.fill();
      }
      for (const [px, py, rad] of puffs) {               // sunlit caps
        if (py > base - rad * 0.2) continue;
        const qx = px + rad * 0.18, qy = py - rad * 0.25;
        const g = x.createRadialGradient(qx, qy, 0, qx, qy, rad * 1.0);
        g.addColorStop(0, rgba(T.lit, 0.5)); g.addColorStop(0.5, rgba(T.lit, 0.25)); g.addColorStop(1, rgba(T.lit, 0));
        x.fillStyle = g; x.beginPath(); x.arc(qx, qy, rad, 0, TAU); x.fill();
      }
      // darker flat underside
      x.globalCompositeOperation = 'source-atop';
      let g = x.createLinearGradient(0, base - h * 0.25, 0, base + h * 0.1);
      g.addColorStop(0, rgba(T.shade, 0)); g.addColorStop(1, rgba(T.shade, 0.75)); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'destination-out';
      g = x.createLinearGradient(0, base - h * 0.04, 0, base + h * 0.16);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
      const c = mk(w, h), cx2 = c.getContext('2d'); cx2.filter = 'blur(2px)'; cx2.drawImage(tmp, 0, 0); return c;
    });
  }
  // soft flattened bank for distant cloud rows (no puff structure)
  function stratusSprite(tone) {
    return cached('sky:st:' + tone, () => {
      const w = 520, h = 200, c = mk(w, h), x = c.getContext('2d'), T = TONES[tone], r = rng(31);
      x.filter = 'blur(8px)';
      for (let i = 0; i < 9; i++) {
        const cx = w * (0.2 + 0.6 * r()), cy = h * (0.5 + (r() - 0.5) * 0.2), rx = w * (0.15 + 0.15 * r()), ry = h * (0.14 + 0.1 * r());
        const g = x.createLinearGradient(0, cy - ry, 0, cy + ry); g.addColorStop(0, rgba(T.lit, 0)); g.addColorStop(0.3, rgba(T.lit, 0.7)); g.addColorStop(0.65, rgba(T.mid, 0.6)); g.addColorStop(1, rgba(T.shade, 0));
        x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, TAU); x.fill();
      }
      return c;
    });
  }
  function glowSprite() {
    return cached('sky:glow', () => {
      const c = mk(256, 256), x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, 'rgba(200,215,255,1)'); g.addColorStop(0.25, 'rgba(150,170,230,0.45)'); g.addColorStop(1, 'rgba(90,110,180,0)');
      x.fillStyle = g; x.fillRect(0, 0, 256, 256); return c;
    });
  }
  function fireSprite() {
    return cached('sky:fire', () => {
      const c = mk(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.3, 'rgba(255,150,60,0.7)'); g.addColorStop(1, 'rgba(160,40,10,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128); return c;
    });
  }
  // towering cumulonimbus wall (dark), 1000x1000 sprite
  function wallSprite() {
    return cached('sky:wall', () => {
      const S = 1000, tmp = mk(S, S), x = tmp.getContext('2d'), r = rng(4711);
      const puff = (px, py, rad, cIn, aIn, lit) => {
        const g = x.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, rgba(cIn, aIn)); g.addColorStop(0.6, rgba(cIn, aIn * 0.75)); g.addColorStop(1, rgba(cIn, 0));
        x.fillStyle = g; x.beginPath(); x.arc(px, py, rad, 0, TAU); x.fill();
        if (lit) { const g2 = x.createRadialGradient(px - rad * .2, py - rad * .35, 0, px - rad * .2, py - rad * .35, rad * .7); g2.addColorStop(0, 'rgba(150,158,174,0.45)'); g2.addColorStop(1, 'rgba(150,158,174,0)'); x.fillStyle = g2; x.beginPath(); x.arc(px - rad * .2, py - rad * .35, rad * .7, 0, TAU); x.fill(); }
      };
      // rain shafts under the base
      for (let i = 0; i < 9; i++) { const sx = 120 + r() * 760, sw = 40 + r() * 90; const g = x.createLinearGradient(0, 780, 0, 1000); g.addColorStop(0, 'rgba(26,30,38,0.7)'); g.addColorStop(1, 'rgba(26,30,38,0)'); x.fillStyle = g; x.beginPath(); x.moveTo(sx, 780); x.lineTo(sx + sw, 780); x.lineTo(sx + sw - 60, 1000); x.lineTo(sx - 60, 1000); x.fill(); }
      // tower body
      for (let i = 0; i < 140; i++) {
        const t = r(), py = 820 - t * 600, spread = 200 + 260 * (1 - t) * (1 - t) + 80;
        const px = 520 + (r() - 0.5) * spread * 2 * (0.5 + 0.5 * r()), rad = 50 + 90 * r() * (1 - t * 0.4);
        puff(px, py, rad, mix([14, 16, 21], [58, 64, 76], t), 0.85, t > 0.3 && r() < 0.6);
      }
      // anvil
      for (let i = 0; i < 70; i++) { const px = 120 + r() * 820, py = 200 + (r() - 0.5) * 70 - Math.abs(px - 520) * 0.06, rad = 40 + 70 * r(); puff(px, py, rad, [52, 58, 70], 0.7, r() < 0.6); }
      // dark base
      x.globalCompositeOperation = 'source-atop';
      const g = x.createLinearGradient(0, 300, 0, 900); g.addColorStop(0, 'rgba(8,9,12,0)'); g.addColorStop(1, 'rgba(8,9,12,0.85)'); x.fillStyle = g; x.fillRect(0, 0, S, S);
      const c = mk(S, S), x2 = c.getContext('2d'); x2.filter = 'blur(4px)'; x2.drawImage(tmp, 0, 0); return c;
    });
  }
  // Andes ridge layers (half-res canvases, 2*W wide in full-res units, periodic)
  const RIDGES = [
    { y: 0.585, amp: 120, top: [168, 170, 184], bot: [132, 138, 156], snow: 0.62, f: 5 },
    { y: 0.64, amp: 150, top: [120, 126, 146], bot: [86, 92, 112], snow: 0.75, f: 7 },
    { y: 0.73, amp: 170, top: [80, 86, 104], bot: [44, 50, 64], snow: 0.86, f: 9 },
  ];
  function ridgeSprite(i) {
    return cached('sky:ridge:' + i, () => {
      const L = RIDGES[i], cw = 2 * W, ch = 720, c = mk(cw, ch), x = c.getContext('2d'), r = rng(300 + i * 13);
      const ph = [r() * TAU, r() * TAU, r() * TAU, r() * TAU, r() * TAU];
      const hgt = new Float32Array(cw);
      for (let px = 0; px < cw; px++) {
        const u = px / cw * TAU; let v = 0;
        v += Math.sin(u * L.f + ph[0]) * 0.45 + Math.sin(u * L.f * 2 + ph[1]) * 0.25 + Math.sin(u * L.f * 5 + ph[2]) * 0.1 + Math.sin(u * L.f * 11 + ph[3]) * 0.035 + Math.sin(u * L.f * 19 + ph[4]) * 0.012;
        hgt[px] = Math.pow(clamp((v + 0.9) / 1.8), 1.3);
      }
      const topY = 60, sc = L.amp * 0.7, Y = px => topY + (1 - hgt[px]) * sc * 1.6;
      // silhouette with base gradient
      x.beginPath(); x.moveTo(0, ch); for (let px = 0; px < cw; px++) x.lineTo(px, Y(px)); x.lineTo(cw, ch); x.closePath();
      let bg = x.createLinearGradient(0, topY, 0, ch); bg.addColorStop(0, rgba(L.top)); bg.addColorStop(1, rgba(L.bot)); x.fillStyle = bg; x.fill();
      x.save(); x.clip();
      // sunlit faces: smoothed slope, short fading strokes under the crest (drawn on a temp, softened)
      const lc = mk(cw, ch), lx = lc.getContext('2d'), outX = x;
      let sm = 0;
      for (let px = 0; px < cw; px++) {
        const x = lx; const slope = hgt[(px + 2) % cw] - hgt[(px + cw - 2) % cw]; sm = sm * 0.8 + slope * 0.2;
        const lit = clamp(0.5 - sm * 50, 0, 1), y0 = Y(px), len = 30 + hgt[px] * 60;
        const g = x.createLinearGradient(0, y0, 0, y0 + len);
        const c1 = lit > 0.5 ? mix(L.top, [255, 238, 214], (lit - 0.5) * 0.7) : mix(L.top, L.bot, (0.5 - lit) * 1.2);
        g.addColorStop(0, rgba(c1, 0.65)); g.addColorStop(1, rgba(c1, 0));
        x.fillStyle = g; x.fillRect(px, y0, 1, len);
        if (hgt[px] > L.snow) { const d = (hgt[px] - L.snow) * sc * 1.2 + 2; const g2 = x.createLinearGradient(0, y0, 0, y0 + d); const sc2 = mix([236, 236, 240], [150, 158, 178], 1 - lit); g2.addColorStop(0, rgba(sc2, 0.6)); g2.addColorStop(1, rgba(sc2, 0)); x.fillStyle = g2; x.fillRect(px, y0, 1, d); }
      }
      outX.filter = 'blur(3px)'; outX.drawImage(lc, 0, 0); outX.filter = 'none';
      x.restore();
      x.globalCompositeOperation = 'source-atop';
      const g = x.createLinearGradient(0, 80, 0, ch); g.addColorStop(0, rgba(L.bot, 0)); g.addColorStop(0.6, rgba(L.bot, 0.7)); g.addColorStop(1, rgba(L.bot, 1));
      x.fillStyle = g; x.fillRect(0, 0, cw, ch); return c;
    });
  }
  // rain tile; dir = [dx,dy] fall direction
  function rainTile(mode, v2) {
    return cached('sky:rain:' + mode + (v2 ? 2 : 1), () => {
      const S = 512, c = mk(S, S), x = c.getContext('2d'), r = rng((mode === 'up' ? 61 : mode === 'win' ? 62 : 63) + (v2 ? 100 : 0));
      const d = mode === 'up' ? [-0.18, -1] : mode === 'win' ? [1, 0.22] : [-0.38, 1];
      const n = Math.hypot(d[0], d[1]); d[0] /= n; d[1] /= n;
      x.lineCap = 'round';
      for (let i = 0; i < 170; i++) {
        const big = i < 45, px = r() * S, py = r() * S, len = big ? 90 + r() * 120 : 40 + r() * 80, a = (0.12 + r() * 0.35) * (big ? 0.8 : 1);
        x.strokeStyle = `rgba(200,210,225,${a})`; x.lineWidth = big ? 1.6 + r() * 1.4 : 0.9 + r() * 1.2;
        for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { x.beginPath(); x.moveTo(px + ox, py + oy); x.lineTo(px + ox + d[0] * len, py + oy + d[1] * len); x.stroke(); }
      }
      return c;
    });
  }
  function drawRain(ctx, amt, lt, mode, speed, v2, alpha) {
    if (amt <= 0.01) return;
    const tile = rainTile(mode, v2), S = 512;
    const v = mode === 'up' ? [-180, -1300] : mode === 'win' ? [2600, 560] : [-900, 2300];
    const ox = Math.round(wrap(lt * v[0] * speed, S)), oy = Math.round(wrap(lt * v[1] * speed, S));
    const pat = cached('sky:rainpat:' + mode + (v2 ? 2 : 1), () => ctx.createPattern(tile, 'repeat'));
    pat.setTransform(new DOMMatrix([1, 0, 0, 1, ox, oy]));
    ctx.save(); ctx.globalAlpha = clamp(amt) * alpha; ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // ------------------------------------------------------------------ plane (side view, nose right)
  const PL = { sw: 1100, sh: 420, ox: 40, oy: 250, k: 10 };
  const P = (u, v) => [PL.ox + u * PL.k, PL.oy + v * PL.k];
  function pathFuselage(c) {
    c.beginPath(); c.moveTo(...P(0, -2.4));
    c.bezierCurveTo(...P(6, -3.9), ...P(16, -5.4), ...P(30, -5.5)); c.lineTo(...P(84, -5.5));
    c.bezierCurveTo(...P(91, -5.4), ...P(94, -4.5), ...P(96, -3.2));
    c.bezierCurveTo(...P(98.6, -2.0), ...P(100.3, -0.6), ...P(100.3, 0.8));
    c.bezierCurveTo(...P(100, 2.8), ...P(97, 4.9), ...P(90, 5.45)); c.lineTo(...P(32, 5.5));
    c.bezierCurveTo(...P(20, 5.4), ...P(8, 3.0), ...P(0, -0.9)); c.closePath();
  }
  function pathFin(c) {
    c.beginPath(); c.moveTo(...P(3, -2.8)); c.lineTo(...P(27, -5.45));
    c.bezierCurveTo(...P(20, -6.2), ...P(16, -7.6), ...P(13.8, -9.6)); c.lineTo(...P(8.6, -19.3));
    c.quadraticCurveTo(...P(6, -19.9), ...P(3.4, -19.7)); c.bezierCurveTo(...P(2.7, -15), ...P(1.6, -8), ...P(0.6, -2.4)); c.closePath();
  }
  function pathStab(c) { c.beginPath(); c.moveTo(...P(-0.8, -2.5)); c.quadraticCurveTo(...P(7, -3.5), ...P(15, -2.0)); c.quadraticCurveTo(...P(7, -1.3), ...P(-0.8, -1.9)); c.closePath(); }
  function pathWing(c) { c.beginPath(); c.moveTo(...P(34, 4.5)); c.quadraticCurveTo(...P(47, 2.5), ...P(58, 2.9)); c.quadraticCurveTo(...P(61, 3.6), ...P(59, 4.4)); c.quadraticCurveTo(...P(48, 5.0), ...P(34, 4.5)); c.closePath(); }
  function pathNacelle(c, du, dv, s) {
    const Q = (u, v) => P(du + 52 + (u - 52) * s, dv + 1.6 + (v - 1.6) * s);
    c.beginPath(); c.moveTo(...Q(46, 0.9)); c.lineTo(...Q(64, -0.3)); c.quadraticCurveTo(...Q(67.6, -0.2), ...Q(68.4, 1.0));
    c.lineTo(...Q(68.6, 2.2)); c.quadraticCurveTo(...Q(68, 3.9), ...Q(65, 4.0)); c.lineTo(...Q(52, 3.9)); c.quadraticCurveTo(...Q(47, 3.6), ...Q(46, 0.9)); c.closePath();
    c.moveTo(...Q(68.4, 0.7)); c.quadraticCurveTo(...Q(70.6, 1.3), ...Q(68.5, 2.4)); c.closePath();
  }
  const PCOL = {
    calm: { blade: 'rgba(40,44,52,0.35)', body: [[232, 234, 238], [198, 202, 210], [130, 136, 148], [72, 76, 88]], win: 'rgba(34,40,52,0.95)', line: 'rgba(60,78,112,0.35)', disc: 'rgba(70,74,84,0.28)', back: [96, 102, 116] },
    storm: { blade: 'rgba(0,0,0,0.3)', cock: 'rgba(30,34,40,0.9)', body: [[70, 76, 88], [40, 44, 52], [18, 20, 25], [8, 9, 12]], win: 'rgba(225,180,110,0.75)', line: 'rgba(0,0,0,0.25)', disc: 'rgba(110,116,128,0.22)', back: [14, 16, 20] },
    lit: { blade: 'rgba(60,64,72,0.4)', body: [[246, 249, 255], [200, 208, 226], [120, 128, 146], [62, 66, 78]], win: 'rgba(40,44,56,0.9)', line: 'rgba(80,90,120,0.3)', disc: 'rgba(220,226,240,0.3)', back: [140, 148, 168] },
  };
  function planeSprite(tone) {
    return cached('sky:plane:' + tone, () => {
      const c = mk(PL.sw, PL.sh), x = c.getContext('2d'), C = PCOL[tone];
      const bodyGrad = (v0, v1) => { const g = x.createLinearGradient(0, P(0, v0)[1], 0, P(0, v1)[1]); C.body.forEach((col, i) => g.addColorStop(i / 3, rgba(col))); return g; };
      // far-side nacelle + prop (behind)
      x.fillStyle = bodyGrad(-19, -2); pathFin(x); x.fill();
      x.fillStyle = bodyGrad(-5.5, 5.5); pathFuselage(x); x.fill();
      // top highlight
      x.save(); pathFuselage(x); x.clip();
      x.fillStyle = C.line; x.fillRect(...P(2, -2.9), 96 * PL.k, 1.9 * PL.k);
      x.fillStyle = C.win;
      for (let u = 24; u < 87; u += 3.3) { rrect(x, ...P(u, -2.65), 1.0 * PL.k, 1.25 * PL.k, 3); x.fill(); }
      if (C.cock) x.fillStyle = C.cock; x.beginPath(); x.moveTo(...P(92.6, -4.75)); x.lineTo(...P(95.7, -3.55)); x.lineTo(...P(96.8, -2.5)); x.lineTo(...P(93.4, -2.85)); x.closePath(); x.fill();
      x.restore();
      x.fillStyle = bodyGrad(-4, 6); pathStab(x); x.fill();
      x.fillStyle = rgba(mix(C.body[2], C.body[3], 0.4)); pathWing(x); x.fill();
      // two near-side nacelles (inboard higher/behind, outboard nearer/lower) with prop discs
      for (const [du, dv, sc, dk] of [[0, 0.6, 1, 0.25], [1.2, 2.4, 1.08, 0]]) {
        const ng = x.createLinearGradient(0, P(0, dv - 1)[1], 0, P(0, dv + 4.5)[1]);
        ng.addColorStop(0, rgba(mix(C.body[0], C.body[3], dk))); ng.addColorStop(0.45, rgba(mix(C.body[1], C.body[3], dk))); ng.addColorStop(1, rgba(C.body[3]));
        x.fillStyle = ng; pathNacelle(x, du, dv, sc); x.fill();
        x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 2; x.beginPath(); x.moveTo(...P(du + 60, dv - 0.5)); x.lineTo(...P(du + 60, dv + 3.7)); x.stroke();
        const [px, py] = P(du + 52 + (70.2 - 52) * sc, dv + 1.6);
        const g = x.createLinearGradient(0, py - 70, 0, py + 70); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.2, C.disc); g.addColorStop(0.8, C.disc); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.beginPath(); x.ellipse(px, py, 0.55 * PL.k, 6.8 * PL.k, 0, 0, TAU); x.fill();
        x.fillStyle = C.blade; x.fillRect(px - 2.5, py - 6.4 * PL.k, 5, 12.8 * PL.k * 0.42); x.fillRect(px - 2.5, py + 1.2 * PL.k, 5, 5.2 * PL.k);
      }
      return c;
    });
  }
  // breakup pieces: jagged polygons in (u,v) clip the storm sprite
  function jag(a, b, n, amp, r) {
    const out = [];
    for (let i = 0; i <= n; i++) { const t = i / n, e = (i === 0 || i === n) ? 0 : (r() - 0.5) * 2 * amp; const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); out.push([a[0] + dx * t - dy / L * e, a[1] + dy * t + dx / L * e]); }
    return out;
  }
  function planePieces(tone) {
    return cached('sky:pieces:' + tone, () => {
      const r = rng(55), src = planeSprite(tone);
      const cutA = jag([31, -25], [27, 14], 14, 1.2, r), cutB = jag([26, 0.5], [106, -1.2], 30, 0.9, r), cutC = jag([65, -25], [63, -0.3], 10, 1.2, r);
      const interpB = u => { for (let i = 1; i < cutB.length; i++) if (cutB[i][0] >= u) return cutB[i][1]; return -1.2; };
      const polys = {
        tail: [[-6, -25], ...cutA, [-6, 14]],
        mid: [...cutA.filter(p => p[1] < interpB(p[0])), ...cutB.filter(p => p[0] > 29 && p[0] <= 64), ...cutC.slice().reverse()],
        wing: [...cutA.filter(p => p[1] >= interpB(p[0])), [78, 14], [78, interpB(78)], ...cutB.filter(p => p[0] > 28 && p[0] <= 78).reverse()],
        nose: [[65, -25], [106, -25], [106, 14], [78, 14], [78, interpB(78)], ...cutB.filter(p => p[0] > 64 && p[0] < 78).reverse(), ...cutC.slice().reverse()],
      };
      const out = {};
      for (const k in polys) {
        const c = mk(PL.sw, PL.sh), x = c.getContext('2d'), poly = polys[k];
        x.beginPath(); poly.forEach((p, i) => { const q = P(p[0], p[1]); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); x.clip(); x.drawImage(src, 0, 0);
        let cu = 0, cv = 0; poly.forEach(p => { cu += clamp(p[0], 0, 100); cv += clamp(p[1], -6, 6); }); cu /= poly.length; cv /= poly.length;
        out[k] = { c, piv: P(cu, cv) };
      }
      return out;
    });
  }
  const PIECE_V = { tail: [-300, 60, -1.7], mid: [-60, 190, 0.7], wing: [110, 330, 3.0], nose: [300, -10, 1.2] };

  // ------------------------------------------------------------------ lightning
  function boltPath(seed, x0, y0, x1, y1) {
    const r = rng(seed);
    const sub = (a, b, depth, rough) => {
      let pts = [a, b];
      for (let d = 0; d < depth; d++) {
        const np = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i - 1], q = pts[i], L = Math.hypot(q[0] - p[0], q[1] - p[1]), off = (r() - 0.5) * L * rough;
          const mx = (p[0] + q[0]) / 2 - (q[1] - p[1]) / L * off, my = (p[1] + q[1]) / 2 + (q[0] - p[0]) / L * off;
          np.push([mx, my], q);
        }
        pts = np;
      }
      return pts;
    };
    const main = sub([x0, y0], [x1, y1], 6, 0.55), branches = [];
    const nb = 4 + Math.floor(r() * 4);
    for (let i = 0; i < nb; i++) {
      const k = 6 + Math.floor(r() * (main.length * 0.7)), a = main[k], ang = Math.atan2(y1 - y0, x1 - x0) + (r() < 0.5 ? -1 : 1) * (0.4 + r() * 0.7), len = 80 + r() * 260;
      const br = sub(a, [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len], 4, 0.6); branches.push({ pts: br, w: 0.35 + r() * 0.3 });
      if (r() < 0.5) { const b2 = br[Math.floor(br.length * 0.5)], ang2 = ang + (r() - 0.5) * 1.2, l2 = len * 0.5; branches.push({ pts: sub(b2, [b2[0] + Math.cos(ang2) * l2, b2[1] + Math.sin(ang2) * l2], 3, 0.6), w: 0.25 }); }
    }
    return { main, branches };
  }
  function strokePts(ctx, pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); }
  function drawBolt(ctx, bolt, a, scale = 1) {
    if (a <= 0.01) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const passes = [[34, 0.05], [16, 0.1], [7, 0.25], [3, 0.9]];
    for (const [lw, al] of passes) {
      ctx.strokeStyle = `rgba(${lw < 4 ? '245,248,255' : '150,175,255'},${al * a})`;
      ctx.lineWidth = lw * scale; strokePts(ctx, bolt.main);
      for (const b of bolt.branches) { ctx.lineWidth = lw * scale * b.w; ctx.strokeStyle = `rgba(${lw < 4 ? '235,240,255' : '150,175,255'},${al * a * 0.8})`; strokePts(ctx, b.pts); }
    }
    ctx.restore();
  }
  // flicker envelopes (dt seconds since strike)
  const flashI = dt => dt < 0 ? 0 : dt < 0.05 ? 1 : dt < 0.09 ? 0.3 : dt < 0.15 ? 0.9 : 0.9 * Math.exp(-(dt - 0.15) / 0.14);
  const boltA = dt => dt < 0 ? 0 : dt < 0.05 ? 1 : dt < 0.09 ? 0.35 : dt < 0.2 ? 1 : Math.max(0, 1 - (dt - 0.2) / 0.14);
  // deterministic ambient flashes inside clouds
  function ambientFlashes(lt, seed, out) {
    const SL = 1.25;
    for (let k = Math.floor((lt - 1) / SL); k <= Math.floor(lt / SL); k++) {
      const r = rng(seed * 3 + k * 977 + 13); if (r() > 0.55) continue;
      const t0 = k * SL + r() * SL, dt = lt - t0; if (dt < 0 || dt > 0.9) continue;
      out.push({ x: r() * W, y: H * (0.05 + r() * 0.55), s: 1.2 + r() * 2.2, a: (0.25 + r() * 0.4) * flashI(dt) });
    }
    return out;
  }

  // ------------------------------------------------------------------ scene pieces
  function shakeAt(lt, amt, seed) {
    if (amt <= 0) return [0, 0, 0];
    const o = seed * 0.37;
    const dx = (Math.sin(lt * 13.1 + o) * 5 + Math.sin(lt * 21.7 + o * 2) * 3.5 + vnoise(lt * 9, seed) * 6) * amt;
    const dy = (Math.sin(lt * 15.3 + o * 3) * 5 + Math.sin(lt * 27.1 + o) * 3 + vnoise(lt * 11, seed + 5) * 8) * amt;
    return [dx, dy, (Math.sin(lt * 7.3 + o) * 0.004 + vnoise(lt * 5, seed + 9) * 0.004) * amt];
  }
  function skyColors(s) {
    return {
      top: mix([48, 88, 142], [4, 5, 8], Math.pow(s, 0.7)),
      hor: mix([236, 204, 168], [34, 40, 50], Math.pow(s, 0.8)),
      low: mix([206, 196, 192], [14, 17, 22], Math.pow(s, 0.8)),
    };
  }
  function cloudField(shot) {
    if (shot.cache.field) return shot.cache.field;
    const r = rng(shot.seed + 5), f = { towers: [], floor: [], mid: [], fg: [] };
    for (let i = 0; i < 7; i++) f.towers.push({ x: r() * (W + 900) - 300, sc: 0.9 + r() * 1.1, t: Math.floor(r() * 4), v: 3 + r() * 3, a: 0.75 + r() * 0.25 });
    const rows = 11;
    for (let j = 0; j < rows; j++) {
      const t = j / (rows - 1), sc = 0.4 + 1.6 * Math.pow(t, 1.6), y = H * 0.565 + (H * 1.08 - H * 0.565) * Math.pow(t, 1.35);
      const n = Math.ceil((W + 1200) / (520 * sc * 0.55));
      for (let i = 0; i < n; i++) f.floor.push({ x: i / n * (W + 1200) + r() * 120, y: y + (r() - 0.5) * 30 * sc, sc: sc * (0.8 + r() * 0.4), t: j < 5 ? 6 : Math.floor(r() * 6), v: 6 + 70 * sc, row: j, keep: r() });
    }
    for (let i = 0; i < 16; i++) f.mid.push({ x: r() * (W + 1400), y: H * (-0.1 + r() * 0.9), sc: 1.4 + r() * 1.8, t: Math.floor(r() * 6), v: 60 + r() * 140, keep: r() });
    for (let i = 0; i < 5; i++) f.fg.push({ x: r() * (W + 3000), y: H * (0.1 + r() * 0.9), sc: 3 + r() * 2.5, t: 4 + Math.floor(r() * 2), v: 420 + r() * 300 });
    return (shot.cache.field = f);
  }
  // pre-composed, periodic full-res cloud strips -> integer-offset 1:1 blits (scaled draws are ~5x slower here)
  const FLOOR_V = [14, 34, 80], SW = 2 * W, M = 48;
  function globalField() { return cached('sky:gfield', () => cloudField({ seed: 1234, cache: {} })); }
  // items: [cl, x, y, s, alpha, sq]; strip spans y0..y1 (full-res units), period SW in x
  function stripCanvas(key, items) {
    return cached('sky:strip:' + key, () => {
      let y0 = Infinity, y1 = -Infinity;
      for (const [cl, , y, , , sq = 1] of items) { const h = (cl.t >= 4 ? 200 : 300) * cl.sc; y0 = Math.min(y0, y + (1 - sq) * h); y1 = Math.max(y1, y + h); }
      y0 = Math.max(-200, Math.floor(y0)); y1 = Math.min(H + 200, Math.ceil(y1));
      const c = mk(SW, Math.max(1, y1 - y0)), x = c.getContext('2d'); x.translate(0, -y0);
      for (const [cl, cx, cy, st, a, sq] of items) for (const o of [-SW, 0, SW]) drawCloud(x, cl, cx + o, cy, st, a, sq, SW);
      return { c, y0 };
    });
  }
  function floorStrip(gi, tone, variant) {
    const items = [], st = tone === 'storm' ? 1 : 0;
    for (const cl of globalField().floor) {
      const g = cl.row < 4 ? 0 : cl.row < 8 ? 1 : 2; if (g !== gi) continue;
      if (variant === 'm' && ((cl.keep > 0.12 && cl.row < 8) || (cl.row >= 8 && cl.keep > 0.3))) continue;
      const hz = 1 - cl.row / 10;
      items.push([cl, cl.x * SW / (W + 1200), cl.y - 300 * cl.sc * 0.55, st, 1 - hz * 0.3, 0.5 + 0.5 * (1 - hz)]);
    }
    return stripCanvas('f' + gi + tone + variant, items);
  }
  function midStrip() { return stripCanvas('mid', globalField().mid.map(cl => [cl, cl.x * SW / (W + 1400), cl.y, 1, 1, 1])); }
  function towerStrip(tone) { return stripCanvas('tw' + tone, globalField().towers.map(cl => [cl, (cl.x + 300) * SW / (W + 900), H * 0.575 - 300 * cl.sc * 0.8, tone === 'storm' ? 1 : 0, cl.a, 1])); }
  function fgStrip() { return stripCanvas('fg', globalField().fg.map(cl => [cl, cl.x * SW / (W + 3000), cl.y - 300, 1, 1, 1])); }
  // blit a horizontally periodic strip at integer offset, covering x in [-M, W+M]
  function drawStrip(b, strip, off, alpha, dy = 0) {
    const c = strip.c || strip, y0 = (strip.y0 || 0) + Math.round(dy);
    let o = Math.round(wrap(off - M, c.width)), x = -M, need = W + 2 * M;
    b.globalAlpha = alpha;
    while (need > 0) { const w = Math.min(need, c.width - o); b.drawImage(c, o, 0, w, c.height, x, y0, w, c.height); x += w; need -= w; o = 0; }
    b.globalAlpha = 1;
  }
  // vertical+horizontal periodic storm-cloud field for the falling shot (W x 2H)
  function vStrip() {
    return cached('sky:vstrip', () => {
      const PW = W, PH = 2 * H, c = mk(PW, PH), x = c.getContext('2d'), r = rng(4242);
      for (let i = 0; i < 26; i++) {
        const cl = { t: Math.floor(r() * 6), sc: 1.2 + r() * 1.8 }, cx = r() * PW, cy = r() * PH, a = 0.5 + r() * 0.5;
        for (const ox of [-PW, 0, PW]) for (const oy of [-PH, 0, PH]) drawCloud(x, cl, cx + ox, cy + oy, 1, a, 1, PW + 2000);
      }
      return c;
    });
  }
  function drawVStrip(b, ox, oy, alpha) {
    const c = vStrip(); let x0 = Math.round(wrap(ox, c.width)), y0 = Math.round(wrap(oy, c.height));
    b.globalAlpha = alpha;
    for (let yy = -y0 - c.height; yy < H + M; yy += c.height) for (let xx = -x0 - c.width; xx < W + M; xx += c.width) {
      if (xx + c.width < -M || yy + c.height < -M) continue; b.drawImage(c, xx, yy);
    }
    b.globalAlpha = 1;
  }
  function glowAt(b, x, y, r, a, col = '200,215,255') {
    if (a <= 0.005) return;
    const g = b.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.3, `rgba(${col},${a * 0.4})`); g.addColorStop(1, `rgba(${col},0)`);
    b.save(); b.globalCompositeOperation = 'lighter'; b.fillStyle = g; b.fillRect(x - r, y - r, 2 * r, 2 * r); b.restore();
  }
  function drawCloud(b, cl, x, y, s, alpha, sq = 1, cullW = W) {
    const w = 520 * cl.sc, h = (cl.t >= 4 ? 200 : 300) * cl.sc * sq; y += (1 - sq) * h;
    if (x > cullW + 20 || x + w < -20) return;
    if (s < 0.985) { b.globalAlpha = alpha; b.drawImage(cloudSprite(cl.t, 'calm'), x, y, w, h); }
    if (s > 0.015) { b.globalAlpha = alpha * (s < 0.985 ? s : 1); b.drawImage(cloudSprite(cl.t, 'storm'), x, y, w, h); }
  }

  // plane placement as function of local time
  function planeState(lt, shot, s, buffet) {
    const p = shot.p, dur = Math.max(shot.dur, 1), pr = lt / dur;
    const big = p.breakup != null || (p.storm || 0) >= 1;
    const x0 = big ? 0.36 : 0.22, x1 = big ? 0.52 : 0.6;
    const o = shot.seed * 0.11;
    let y = H * (big ? 0.42 : 0.4) + Math.sin(lt * 0.9 + o) * 9 + Math.sin(lt * 0.37 + o) * 6;
    let rot = Math.sin(lt * 0.7 + o) * 0.008 - 0.012;
    const b = s * buffet;
    y += b * (Math.sin(lt * 2.3 + o) * 12 + Math.sin(lt * 5.1 + o * 2) * 7 + vnoise(lt * 6, shot.seed) * 12);
    rot += b * (Math.sin(lt * 1.7 + o) * 0.03 + vnoise(lt * 4, shot.seed + 3) * 0.03);
    return { x: W * lerp(x0, x1, pr), y, rot, sc: big ? 0.6 : 0.5 };
  }
  // convert plane-sprite pixel coords to screen
  function planePt(ps, sx, sy) {
    const dx = (sx - PL.sw / 2) * ps.sc, dy = (sy - PL.oy) * ps.sc, c = Math.cos(ps.rot), sn = Math.sin(ps.rot);
    return [ps.x + dx * c - dy * sn, ps.y + dx * sn + dy * c];
  }
  function drawPlane(ctx, ps, s, lit) {
    ctx.save(); ctx.translate(ps.x, ps.y); ctx.rotate(ps.rot); ctx.scale(ps.sc, ps.sc); ctx.translate(-PL.sw / 2, -PL.oy);
    if (s < 0.985) ctx.drawImage(planeSprite('calm'), 0, 0);
    if (s > 0.015) { ctx.globalAlpha = s < 0.985 ? s : 1; ctx.drawImage(planeSprite('storm'), 0, 0); }
    if (lit > 0.01) { ctx.globalAlpha = clamp(lit); ctx.drawImage(planeSprite('lit'), 0, 0); }
    ctx.restore();
  }

  // debris objects for falling scene
  function debrisSet(shot) {
    if (shot.cache.debris) return shot.cache.debris;
    const r = rng(shot.seed + 77), out = [];
    for (let i = 0; i < 42; i++) {
      const n = 4 + Math.floor(r() * 4), pts = [], panel = r() < 0.3;
      for (let k = 0; k < n; k++) { const a = k / n * TAU + (r() - 0.5) * 0.8, rr = 0.45 + r() * 0.55; pts.push([Math.cos(a) * rr * (panel ? 1.8 : 1), Math.sin(a) * rr * (panel ? 0.45 : 1)]); }
      out.push({ seat: false, pts, z: 0.15 + r() * 0.85, x: r() * W, y: r() * (H + 300), vx: (r() - 0.5) * 120, vy: -40 - r() * 200, rot: r() * TAU, w: (r() - 0.5) * 5, size: 10 + r() * 34, metal: r(), leave: r() });
    }
    for (let i = 0; i < 5; i++) out.push({ seat: true, n: 2 + (i % 2), z: 0.45 + r() * 0.5, x: r() * W, y: r() * (H + 300), vx: (r() - 0.5) * 70, vy: -30 - r() * 120, rot: r() * TAU, w: (r() - 0.5) * 1.6, size: 70 + r() * 30, metal: 0.2, leave: r() });
    out.push({ seat: true, hero: true, n: 3, z: 0.7, x: W * 0.56, y: H * 0.42, vx: -10, vy: 6, rot: 0.4, w: 0.35, size: 90, metal: 0.2, leave: 2 });
    out.sort((a, b) => a.z - b.z);
    return (shot.cache.debris = out);
  }
  function seatPath(c, n) {
    // front view of a row of n seats, local units ~(-1..1)
    const sw = 2 / n; c.beginPath();
    for (let i = 0; i < n; i++) { const x0 = -1 + i * sw; rrect(c, x0 + 0.05, -1.0, sw - 0.1, 0.98, 0.14); rrect(c, x0 + sw * 0.25, -1.18, sw * 0.5, 0.22, 0.06); }
    rrect(c, -1.02, -0.06, 2.04, 0.3, 0.08);
    for (let i = 0; i <= n; i++) c.rect(-1 + i * sw - 0.035, -0.42, 0.07, 0.4);
    c.moveTo(-0.75, 0.24); c.lineTo(-0.62, 0.24); c.lineTo(-0.7, 0.75); c.lineTo(-0.84, 0.75); c.closePath();
    c.moveTo(0.62, 0.24); c.lineTo(0.75, 0.24); c.lineTo(0.84, 0.75); c.lineTo(0.7, 0.75); c.closePath();
  }
  // ------------------------------------------------------------------ KINDS.sky
  KINDS.sky = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, dur = Math.max(shot.dur, 0.1), pr = clamp(lt / dur), T = shot.start + lt;
      const s = p.stormTo != null ? lerp(p.storm || 0, p.stormTo, ease(pr)) : (p.storm || 0);
      const qT = p.quiet != null ? p.quiet - shot.start : Infinity, q = p.quiet != null ? smooth(qT, qT + 3, lt) : 0;
      const rainAmt = (p.rain || 0) * (1 - q), shakeAmt = (p.shake || 0) * (1 - q);
      const falling = !!p.debris, field = cloudField(shot);
      const bT = p.breakup != null ? p.breakup - shot.start : Infinity, bdt = lt - bT;

      // lightning state
      const flashes = (p.flash || []).map((t, i) => ({ i, dt: T - t })).filter(f => f.dt >= -0.01 && f.dt < 1.2);
      let I = 0; for (const f of flashes) I = Math.max(I, flashI(f.dt));
      const bI = bdt >= 0 ? (bdt < 0.12 ? 1 : Math.exp(-(bdt - 0.12) / 0.3)) : 0;
      const amb = s > 0.45 ? ambientFlashes(lt, shot.seed, []) : [];
      const ambK = smooth(0.45, 1, s) * (1 - q * 0.75);
      let kick = 0; for (const f of flashes) if (f.dt < 0.35) kick = Math.max(kick, 1 - f.dt / 0.35);
      if (bdt >= 0 && bdt < 0.6) kick = Math.max(kick, 1.6 * (1 - bdt / 0.6));
      let [sx, sy] = shakeAt(lt, shakeAmt + kick * 0.8, shot.seed); sx = Math.round(clamp(sx, -M + 4, M - 4)); sy = Math.round(clamp(sy, -M + 4, M - 4));

      // ---------- background, drawn straight into the layer at full res (integer translation only)
      ctx.save(); ctx.translate(sx, sy);
      const b = ctx;
      const col = skyColors(p.wall ? s * 0.55 : s);
      if (!falling) {
        let g = b.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, rgba(col.top)); g.addColorStop(0.3, rgba(mix(mix([110, 150, 196], col.top, Math.pow(s, 0.6)), col.hor, 0.25))); g.addColorStop(0.56, rgba(col.hor)); g.addColorStop(1, rgba(col.low));
        b.fillStyle = g; b.fillRect(-M, -M, W + 2 * M, H + 2 * M);
        if (s < 0.9) {           // sun haze
          const a = 1 - smooth(0, 0.9, s);
          g = b.createRadialGradient(W * 0.8, H * 0.2, 0, W * 0.8, H * 0.2, W * 0.75);
          g.addColorStop(0, `rgba(255,244,222,${0.95 * a})`); g.addColorStop(0.06, `rgba(255,228,180,${0.6 * a})`); g.addColorStop(0.3, `rgba(255,206,150,${0.22 * a})`); g.addColorStop(1, 'rgba(255,200,150,0)');
          b.globalCompositeOperation = 'screen'; b.fillStyle = g; b.fillRect(-M, -M, W + 2 * M, H * 0.8); b.globalCompositeOperation = 'source-over';
        }
        // distant towers on the horizon
        const deep = s > 0.9 && !p.wall && !p.mountains;   // inside the storm: far layers are hidden anyway
        const twA = 1 - 0.35 * (1 - s), twOff = lt * 4 + shot.seed * 3;
        const twS = p.mountains && s < 0.6 ? 0 : s;
        if (deep) {} else if (twS < 0.985) drawStrip(b, towerStrip('calm'), twOff, twA);
        if (!deep && twS > 0.015) drawStrip(b, towerStrip('storm'), twOff, twA * (twS < 0.985 ? twS : 1));
        // storm wall ahead
        if (p.wall) {
          const ws = wallSprite(), k = lerp(0.85, 1.7, ease(pr)), sz = 1000 * k;
          const wx = W * lerp(0.98, 0.78, pr) - sz * 0.5, wy = H * 0.66 - sz * 0.85;
          b.globalAlpha = lerp(0.75, 1, pr); b.drawImage(ws, wx, wy, sz, sz); b.globalAlpha = 1;
        }
        if (p.mountains) {
          const mfade = 1 - smooth(0.55, 0.9, s);
          for (let i = 0; i < RIDGES.length; i++) {
            const L = RIDGES[i], spr = ridgeSprite(i), sp = [4, 9, 18][i];
            const y = H * L.y - 60;
            drawStrip(b, spr, lt * sp + shot.seed * (i + 1), mfade, y);
            g = b.createLinearGradient(0, y + 120, 0, y + 480); g.addColorStop(0, rgba(col.hor, 0)); g.addColorStop(0.6, rgba(col.hor, 0.5 - i * 0.12)); g.addColorStop(1, rgba(col.hor, 0));
            b.fillStyle = g; b.fillRect(-M, y + 120, W + 2 * M, 360);
          }
          if (s > 0.02) { g = b.createLinearGradient(0, H * 0.5, 0, H * 0.7); g.addColorStop(0, rgba(col.low, 0)); g.addColorStop(1, rgba(col.low, 0.75 * s)); b.fillStyle = g; b.fillRect(-M, H * 0.5, W + 2 * M, H * 0.5 + M); }
        }
        // cloud floor
        const drawHaze = () => {
          g = b.createLinearGradient(0, H * 0.5, 0, H * 0.68);
          g.addColorStop(0, rgba(col.hor, 0)); g.addColorStop(0.45, rgba(col.hor, 0.75)); g.addColorStop(1, rgba(col.hor, 0));
          b.fillStyle = g; b.fillRect(-M, H * 0.48, W + 2 * M, H * 0.22);
        };
        const variant = p.mountains ? 'm' : 'n', sTone = p.mountains && s < 0.6 ? 0 : s;   // mountain shots: calm sprites + storm overlay (saves a blit per layer)
        for (let gi = deep ? 2 : 0; gi < 3; gi++) {
          if (gi === 1) drawHaze();
          const off = lt * FLOOR_V[gi] + shot.seed * 0.7 * (gi + 1);
          if (sTone < 0.985) drawStrip(b, floorStrip(gi, 'calm', variant), off, 1);
          if (sTone > 0.015) drawStrip(b, floorStrip(gi, 'storm', variant), off, sTone < 0.985 ? sTone : 1);
        }
        // storm: mid-level cloud masses at flight altitude
        const midK = smooth(0.35, 1, s) * (p.wall ? 0.35 : 1);
        if (midK > 0) drawStrip(b, midStrip(), lt * 110 + shot.seed, midK * 0.85);
      } else {
        // falling through the storm: clouds stream upward
        const dk = 1 - q * 0.3;
        let g = b.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, rgba(mix([8, 10, 14], [4, 5, 8], q))); g.addColorStop(0.5, rgba(mix([24, 28, 36], [14, 17, 22], q))); g.addColorStop(1, rgba([5, 6, 8]));
        b.fillStyle = g; b.fillRect(-M, -M, W + 2 * M, H + 2 * M);
        const fall = fallDist(lt, qT), wind = windDist(lt, qT);
        drawVStrip(b, wind * 60 + 300, fall * 260, 0.6 * dk);
        drawVStrip(b, wind * 200 + 1100, fall * 700 + 900, 0.85 * dk);
      }
      // ambient + strike glow inside clouds
      for (const a of amb) glowAt(b, a.x, a.y, 128 * a.s, clamp(a.a * ambK));

      // bolts: compute geometry
      const ps0 = (!falling && p.plane) ? planeState(lt, shot, s, 1 + (p.shake || 0) * (1 - q)) : null;
      const bolts = [];
      for (const f of flashes) {
        if (f.dt > 0.4) continue;
        const key = 'bolt' + f.i;
        if (!shot.cache[key]) {
          const r = rng(shot.seed * 13 + f.i * 101 + 7);
          let x1, y1, strike = false;
          if (p.breakup != null && p.plane) {
            const ps = planeState(p.flash[f.i] - shot.start, shot, s, 1 + (p.shake || 0));
            [x1, y1] = planePt(ps, P(52, 3)[0], P(52, 3)[1]); strike = true;
          } else { x1 = W * (0.15 + r() * 0.7); y1 = H * (0.7 + r() * 0.35); }
          const x0 = x1 + (r() - 0.5) * 500;
          shot.cache[key] = { bolt: boltPath(shot.seed + f.i * 31, x0, -40, x1, y1), strike, x1, y1 };
        }
        bolts.push({ ...shot.cache[key], a: boltA(f.dt), dt: f.dt });
      }
      for (const bo of bolts) if (!bo.strike) drawBolt(ctx, bo.bolt, bo.a * 0.85, 0.8);

      // plane / breakup
      if (ps0) {
        if (bdt < 0) drawPlane(ctx, ps0, s, I * 0.9);
        else drawBreakup(ctx, shot, bdt, planeState(bT, shot, s, 1 + (p.shake || 0)), bI);
      }
      if (falling) drawDebris(ctx, shot, lt, qT, q, I);

      // foreground scud
      const fgK = falling ? 0.8 * (1 - q * 0.5) : smooth(0.6, 1, s);
      if (fgK > 0.01) {
        if (falling) { const fall = fallDist(lt, qT), wind = windDist(lt, qT); drawVStrip(ctx, wind * 420 + 500, fall * 1300 + 300, fgK * 0.45); }
        else drawStrip(ctx, fgStrip(), lt * 560 + shot.seed * 5, fgK * 0.75);
      }
      if (rainAmt > 0) {
        const mode = falling ? 'up' : 'down';
        ctx.save(); ctx.translate(-sx, -sy);
        drawRain(ctx, rainAmt, lt, mode, 1, false, 0.5);
        ctx.restore();
      }
      for (const bo of bolts) if (bo.strike) drawBolt(ctx, bo.bolt, bo.a, 1.2);
      ctx.restore();

      // flash lighting
      const tot = Math.max(I * (falling ? 0.55 : 0.7), bI);
      if (tot > 0.005) {
        for (const bo of bolts) glowAt(ctx, bo.x1, bo.y1 * 0.6, 700, clamp(flashI(bo.dt)) * 0.55);
        ctx.fillStyle = bI > I ? `rgba(255,252,246,${clamp(bI)})` : `rgba(215,225,255,${tot * 0.42})`; ctx.fillRect(0, 0, W, H);
      }
      if (q > 0) { ctx.fillStyle = `rgba(0,0,0,${0.15 * q})`; ctx.fillRect(0, 0, W, H); }
    }
  };
  // integral of fall speed (slows after quiet) and wind drift (rises after quiet)
  function fallDist(lt, qT) { if (lt <= qT) return lt; const d = lt - qT, ramp = Math.min(d, 3); return qT + ramp - 0.65 * ramp * ramp / 6 + Math.max(0, d - 3) * 0.35; }
  function windDist(lt, qT) { if (lt <= qT) return lt * 0.15; const d = lt - qT, ramp = Math.min(d, 3); return qT * 0.15 + 0.15 * d + 0.85 * ramp * ramp / 6 + Math.max(0, d - 3) * 0.85; }

  function drawBreakup(ctx, shot, dt, ps, bI) {
    const pieces = planePieces('storm'), lit = planePieces('lit');
    const g = 220;
    // fire burst at the wing
    const [wx, wy] = planePt(ps, P(55, 2.5)[0], P(55, 2.5)[1]);
    for (const k of ['tail', 'mid', 'nose', 'wing']) {
      const pc = pieces[k], v = PIECE_V[k];
      const [cx, cy] = planePt(ps, pc.piv[0], pc.piv[1]);
      const x = cx + v[0] * dt, y = cy + v[1] * dt + 0.5 * g * dt * dt, rot = ps.rot + v[2] * dt;
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(ps.sc, ps.sc); ctx.translate(-pc.piv[0], -pc.piv[1]);
      ctx.drawImage(pc.c, 0, 0);
      const la = clamp(bI * 1.2); if (la > 0.01) { ctx.globalAlpha = la; ctx.drawImage(lit[k].c, 0, 0); }
      ctx.restore();
    }
    // shards + sparks
    const r = rng(shot.seed + 999);
    ctx.save();
    for (let i = 0; i < 90; i++) {
      const ang = r() * TAU, sp = 150 + r() * 900, kd = 2.2, d = sp * (1 - Math.exp(-kd * dt)) / kd, spark = r() < 0.3, sz = 3 + r() * 12, w = (r() - 0.5) * 16, life = 0.3 + r() * 0.6;
      const x = wx + Math.cos(ang) * d, y = wy + Math.sin(ang) * d * 0.8 + 0.5 * g * dt * dt;
      if (spark) { if (dt > life) continue; ctx.fillStyle = `rgba(255,${150 + (r() * 80 | 0)},70,${1 - dt / life})`; ctx.fillRect(x, y, 3, 3); continue; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(w * dt + ang); ctx.fillStyle = rgba(mix([14, 16, 20], [220, 228, 245], clamp(bI)));
      ctx.beginPath(); ctx.moveTo(-sz, -sz * 0.3); ctx.lineTo(sz * 0.6, -sz * 0.5); ctx.lineTo(sz, sz * 0.4); ctx.lineTo(-sz * 0.4, sz * 0.3); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    if (dt < 0.7) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; const fs = fireSprite(), S = 260 + 600 * dt;
      ctx.globalAlpha = clamp(1 - dt / 0.7); ctx.drawImage(fs, wx - S / 2, wy - S / 2, S, S); ctx.restore();
    }
  }

  function drawDebris(ctx, shot, lt, qT, q, I) {
    const set = debrisSet(shot), span = H + 400;
    const bgc = [20, 24, 30];
    for (const d of set) {
      let a = 1, x, y;
      if (d.hero) {
        x = d.x + d.vx * lt + Math.sin(lt * 0.4) * 30; y = d.y + d.vy * lt + Math.sin(lt * 0.53) * 18;
        a = 0.85 * smooth(0, 1.5, lt) * (1 - 0.4 * q);
      } else {
        x = wrap(d.x + d.vx * lt, W + 300) - 150; y = wrap(d.y + d.vy * lt * (0.5 + d.z), span) - 200;
        const lv = qT + d.leave * 2; a = 1 - smooth(lv, lv + 1.2, lt);
        if (lt > qT) y -= (lt - qT) * (lt - qT) * 30 * (0.5 + d.z);
      }
      if (a <= 0.01) continue;
      const sz = d.size * (0.45 + d.z), rot = d.rot + d.w * lt * (d.hero ? 1 : 1 - 0.6 * q);
      const base = mix(mix([12, 14, 18], [70, 76, 88], d.metal * 0.6), bgc, (1 - d.z) * 0.55);
      const fill = mix(base, [170, 182, 206], clamp(I) * (0.2 + 0.35 * d.z));
      ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); ctx.rotate(rot); ctx.scale(sz, sz);
      if (d.seat) { seatPath(ctx, d.n); ctx.save(); ctx.translate(0, -0.035); ctx.fillStyle = rgba(mix([62, 68, 80], [200, 210, 232], clamp(I) * 0.5), 0.8); ctx.fill(); ctx.restore(); seatPath(ctx, d.n); ctx.fillStyle = rgba(fill); ctx.fill(); }
      else {
        ctx.beginPath(); d.pts.forEach((pt, i) => i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])); ctx.closePath();
        ctx.fillStyle = rgba(fill); ctx.fill();
        if (d.metal > 0.6) { ctx.lineWidth = 0.08; ctx.strokeStyle = rgba(mix([110, 118, 132], [255, 255, 255], clamp(I)), 0.5); ctx.beginPath(); ctx.moveTo(d.pts[0][0], d.pts[0][1]); ctx.lineTo(d.pts[1][0], d.pts[1][1]); ctx.stroke(); }
      }
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------ KINDS.window
  const WIN = { x: W * 0.5 - 265, y: H * 0.48 - 335, w: 530, h: 670, r: 140 };
  function cabinCanvas(dark, lit) {
    return cached('sky:cabin:' + (dark ? 1 : 0) + (lit ? 1 : 0), () => {
      const c = mk(W, H), x = c.getContext('2d'), k = dark ? 0.55 : 1;
      const wc = lit ? [150, 158, 178] : [60 * k, 56 * k, 52 * k];
      let g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, rgba(mix(wc, [0, 0, 0], 0.2))); g.addColorStop(0.5, rgba(wc)); g.addColorStop(1, rgba(mix(wc, [0, 0, 0], 0.45)));
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      // panel seams + curvature shading
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(WIN.x - 300, 0, 3, H); x.fillRect(WIN.x + WIN.w + 300, 0, 3, H);
      x.fillStyle = 'rgba(255,255,255,0.05)'; x.fillRect(WIN.x - 297, 0, 2, H); x.fillRect(WIN.x + WIN.w + 303, 0, 2, H);
      g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0.45)'); g.addColorStop(0.35, 'rgba(0,0,0,0)'); g.addColorStop(0.8, 'rgba(0,0,0,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      // window light spill on the wall
      const cx = WIN.x + WIN.w / 2, cy = WIN.y + WIN.h / 2;
      g = x.createRadialGradient(cx, cy, WIN.h * 0.4, cx, cy, WIN.h * 1.1); g.addColorStop(0, lit ? 'rgba(235,242,255,0.6)' : 'rgba(120,135,160,0.18)'); g.addColorStop(1, 'rgba(120,135,160,0)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      // surround trim
      const m = 64;
      x.save(); x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 40; x.shadowOffsetY = 10;
      rrect(x, WIN.x - m, WIN.y - m, WIN.w + 2 * m, WIN.h + 2 * m, WIN.r + m);
      g = x.createLinearGradient(WIN.x - m, WIN.y - m, WIN.x + WIN.w + m, WIN.y + WIN.h + m);
      const tc = mix(wc, [255, 255, 255], 0.12);
      g.addColorStop(0, rgba(mix(tc, [255, 255, 255], 0.15))); g.addColorStop(0.5, rgba(tc)); g.addColorStop(1, rgba(mix(tc, [0, 0, 0], 0.4)));
      x.fillStyle = g; x.fill(); x.restore();
      x.lineWidth = 2; x.strokeStyle = 'rgba(255,255,255,0.08)'; rrect(x, WIN.x - m + 2, WIN.y - m + 2, WIN.w + 2 * m - 4, WIN.h + 2 * m - 4, WIN.r + m - 2); x.stroke();
      // reveal (window well)
      const rv = 30;
      rrect(x, WIN.x - rv, WIN.y - rv, WIN.w + 2 * rv, WIN.h + 2 * rv, WIN.r + rv);
      g = x.createLinearGradient(0, WIN.y - rv, 0, WIN.y + WIN.h + rv);
      g.addColorStop(0, rgba(mix(wc, [0, 0, 0], 0.55))); g.addColorStop(0.6, rgba(mix(wc, [0, 0, 0], 0.35))); g.addColorStop(1, rgba(mix(wc, lit ? [255, 255, 255] : [150, 160, 180], 0.25)));
      x.fillStyle = g; x.fill();
      // pulled-up shade edge
      x.save(); rrect(x, WIN.x, WIN.y, WIN.w, WIN.h, WIN.r); x.clip();
      x.fillStyle = rgba(mix(wc, [255, 255, 255], 0.2)); x.fillRect(WIN.x, WIN.y, WIN.w, 26);
      x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(WIN.x, WIN.y + 26, WIN.w, 4); x.restore();
      // cut the glass opening
      x.globalCompositeOperation = 'destination-out'; rrect(x, WIN.x, WIN.y + 28, WIN.w, WIN.h - 28, WIN.r * 0.92); x.fill();
      x.globalCompositeOperation = 'source-over';
      if (dark && !lit) {
        g = x.createRadialGradient(W / 2, H * 0.47, WIN.h * 0.55, W / 2, H * 0.47, W * 0.6); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.75)');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }
      return c;
    });
  }
  function glassCanvas() {
    return cached('sky:glass', () => {
      const c = mk(W, H), x = c.getContext('2d'), r = rng(808);
      rrect(x, WIN.x, WIN.y, WIN.w, WIN.h, WIN.r); x.clip();
      let g = x.createLinearGradient(WIN.x, WIN.y, WIN.x + WIN.w, WIN.y + WIN.h);
      g.addColorStop(0, 'rgba(255,255,255,0.0)'); g.addColorStop(0.3, 'rgba(255,255,255,0.07)'); g.addColorStop(0.38, 'rgba(255,255,255,0.0)'); g.addColorStop(0.55, 'rgba(255,255,255,0.03)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(WIN.x, WIN.y, WIN.w, WIN.h);
      // inner pane edge darkening
      x.lineWidth = 30; x.strokeStyle = 'rgba(0,0,0,0.35)'; x.filter = 'blur(12px)'; rrect(x, WIN.x, WIN.y, WIN.w, WIN.h, WIN.r); x.stroke(); x.filter = 'none';
      // static beads
      for (let i = 0; i < 140; i++) {
        const px = WIN.x + r() * WIN.w, py = WIN.y + r() * WIN.h, rr = 1.5 + r() * 4;
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.beginPath(); x.arc(px + rr * 0.3, py + rr * 0.3, rr, 0, TAU); x.fill();
        x.fillStyle = 'rgba(200,215,235,0.22)'; x.beginPath(); x.arc(px, py, rr, 0, TAU); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.4)'; x.beginPath(); x.arc(px - rr * 0.35, py - rr * 0.35, rr * 0.3, 0, TAU); x.fill();
      }
      return c;
    });
  }
  function drawWing(b, lt, flex, lit, dark) {
    // wing top surface receding from lower-left (root) toward the horizon; forward = left
    b.save(); b.translate(0, flex);
    const base = mix(dark ? [22, 25, 30] : [36, 40, 48], [190, 200, 222], lit);
    let g = b.createLinearGradient(640, 960, 1180, 615); g.addColorStop(0, rgba(mix(base, [0, 0, 0], 0.3))); g.addColorStop(1, rgba(mix(base, [255, 255, 255], 0.08)));
    b.fillStyle = g; b.beginPath(); b.moveTo(600, 960); b.lineTo(1150, 612); b.lineTo(1222, 622); b.lineTo(1480, 960); b.closePath(); b.fill();
    b.strokeStyle = rgba(mix(base, [255, 255, 255], 0.25), 0.6); b.lineWidth = 3; b.beginPath(); b.moveTo(600, 960); b.lineTo(1150, 612); b.stroke();
    // flap line
    b.strokeStyle = 'rgba(0,0,0,0.35)'; b.lineWidth = 2; b.beginPath(); b.moveTo(1380, 960); b.lineTo(1195, 619); b.stroke();
    // nacelles (inboard large, outboard small), props as translucent discs
    const nac = (cx, cy, s) => {
      const ng = b.createLinearGradient(0, cy - 40 * s, 0, cy + 40 * s); ng.addColorStop(0, rgba(mix(base, [255, 255, 255], 0.15))); ng.addColorStop(1, rgba(mix(base, [0, 0, 0], 0.5)));
      b.fillStyle = ng; b.beginPath(); b.moveTo(cx - 150 * s, cy - 30 * s); b.lineTo(cx + 170 * s, cy - 22 * s); b.lineTo(cx + 190 * s, cy + 35 * s); b.lineTo(cx - 140 * s, cy + 45 * s); b.quadraticCurveTo(cx - 175 * s, cy + 10 * s, cx - 150 * s, cy - 30 * s); b.fill();
      b.fillStyle = rgba(mix(base, [0, 0, 0], 0.2)); b.beginPath(); b.ellipse(cx - 172 * s, cy + 8 * s, 14 * s, 22 * s, 0, 0, TAU); b.fill();
      const pg = b.createRadialGradient(cx - 180 * s, cy + 8 * s, 0, cx - 180 * s, cy + 8 * s, 150 * s); pg.addColorStop(0, `rgba(140,150,165,${0.22 + lit * 0.3})`); pg.addColorStop(1, 'rgba(140,150,165,0)');
      b.fillStyle = pg; b.beginPath(); b.ellipse(cx - 180 * s, cy + 8 * s, 34 * s, 150 * s, 0.08, 0, TAU); b.fill();
      // blade blur streak
      const a = lt * 47; b.strokeStyle = `rgba(20,22,26,${0.35})`; b.lineWidth = 6 * s; b.beginPath(); b.moveTo(cx - 180 * s + Math.sin(a) * 20 * s, cy + 8 * s - Math.cos(a) * 140 * s); b.lineTo(cx - 180 * s - Math.sin(a) * 20 * s, cy + 8 * s + Math.cos(a) * 140 * s); b.stroke();
    };
    nac(1075, 668, 0.36); nac(880, 790, 0.66);
    b.restore();
  }
  KINDS.window = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, T = shot.start + lt, s = p.storm == null ? 1 : p.storm, dark = !!p.dark;
      const flashes = (p.flash || []).map((t, i) => ({ i, dt: T - t })).filter(f => f.dt >= -0.01 && f.dt < 1.2);
      let I = 0, kick = 0; for (const f of flashes) { I = Math.max(I, flashI(f.dt)); if (f.dt < 0.35) kick = Math.max(kick, 1 - f.dt / 0.35); }
      const shakeAmt = (p.shake || 0) + kick * 0.5;
      const [sx, sy, sr] = shakeAt(lt, shakeAmt, shot.seed);
      const [ox, oy] = shakeAt(lt + 3.1, shakeAmt, shot.seed + 11);
      const field = cloudField(shot);
      // outside (half-res)
      const { c: oc, x: b } = scratch('win');
      b.setTransform(0.5, 0, 0, 0.5, 0, 0); b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
      const col = skyColors(s);
      let g = b.createLinearGradient(0, WIN.y, 0, WIN.y + WIN.h); g.addColorStop(0, rgba(col.top)); g.addColorStop(0.45, rgba(mix(col.hor, [60, 68, 80], 0.3))); g.addColorStop(1, rgba(col.low));
      b.fillStyle = g; b.fillRect(0, 0, W, H);
      drawStrip(b, midStrip(), -lt * 520 + shot.seed, 0.9); drawStrip(b, midStrip(), -lt * 900 + 1700 + shot.seed, 0.5);
      const amb = ambientFlashes(lt, shot.seed, []); const gs = glowSprite();
      b.globalCompositeOperation = 'lighter';
      for (const a of amb) { b.globalAlpha = clamp(a.a * 0.8); const S = 256 * a.s; b.drawImage(gs, a.x - S / 2, a.y - S / 2, S, S); }
      b.globalCompositeOperation = 'source-over'; b.globalAlpha = 1;
      for (const f of flashes) {
        if (f.dt > 0.4) continue;
        const key = 'wb' + f.i; if (!shot.cache[key]) { const r = rng(shot.seed + f.i * 17); const x1 = WIN.x + 80 + r() * (WIN.w - 160); shot.cache[key] = boltPath(shot.seed + f.i * 7, x1 + (r() - 0.5) * 300, WIN.y - 40, x1, WIN.y + WIN.h * (0.55 + r() * 0.2)); }
        drawBolt(b, shot.cache[key], boltA(f.dt), 0.9);
      }
      for (const cl of field.fg) { const x = wrap(cl.x + cl.v * 2.2 * lt, W + 3200) - 2000; b.globalAlpha = 0.55 * s; b.drawImage(cloudSprite(cl.t, 'storm'), x, cl.y - 200, 520 * cl.sc * 0.7, 200 * cl.sc * 0.7); }
      b.globalAlpha = 1;
      drawWing(b, lt, (oy - sy) * 1.5 + Math.sin(lt * 1.3) * 4 * (p.shake || 0), clamp(I * 0.8), dark);
      if (I > 0) { b.fillStyle = `rgba(215,225,255,${I * 0.4})`; b.fillRect(0, 0, W, H); }
      drawRain(b, 0.8 * s, lt, 'win', 1, 1.4, 0.35);

      ctx.save();
      const zz = dark ? 1.1 : 1.03;
      ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(zz, zz); ctx.translate(-W / 2, -H / 2);
      ctx.save(); rrect(ctx, WIN.x, WIN.y, WIN.w, WIN.h, WIN.r); ctx.clip();
      ctx.drawImage(oc, ox * 0.6 - 20, oy * 0.6 - 20, W + 40, H + 40);
      // moving rivulets on the glass (streaming rearward = right)
      const r = rng(shot.seed + 3); ctx.lineCap = 'round';
      for (let i = 0; i < 42; i++) {
        const y0 = WIN.y + r() * WIN.h, sp = 60 + r() * 220, len = 20 + r() * 70, x = WIN.x - 100 + wrap(r() * 900 + sp * lt, WIN.w + 200), y = y0 + (x - WIN.x) * 0.12;
        ctx.strokeStyle = `rgba(190,205,225,${0.12 + I * 0.25})`; ctx.lineWidth = 1.5 + r() * 2; ctx.beginPath(); ctx.moveTo(x - len, y - len * 0.12); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = `rgba(230,238,250,${0.3 + I * 0.4})`; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill();
      }
      ctx.drawImage(glassCanvas(), 0, 0);
      ctx.restore();
      ctx.drawImage(cabinCanvas(dark, false), 0, 0);
      if (I > 0.01) { ctx.globalAlpha = clamp(I * (dark ? 0.45 : 0.55)); ctx.drawImage(cabinCanvas(dark, true), 0, 0); ctx.globalAlpha = 1; }
      ctx.restore();
      if (I > 0.01) { ctx.fillStyle = `rgba(220,230,255,${I * 0.12})`; ctx.fillRect(0, 0, W, H); }
    }
  };

  // ------------------------------------------------------------------ KINDS.black
  KINDS.black = { draw(ctx) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); } };
})();
