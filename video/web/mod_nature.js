// ===== mod_nature.js — jungle (parallax rainforest), river (creek / river with props), canopyx (cross-section diagram) =====
(function () {
  const TAU = Math.PI * 2;
  const M = 260;               // horizontal margin of parallax layers
  const LW = W + 2 * M;

  // small LRU for the big pre-rendered layer sets (each ~40 MB); sprites go through core's cached()
  const LRU = new Map();
  function lru(key, fn, max = 7) {
    if (LRU.has(key)) { const v = LRU.get(key); LRU.delete(key); LRU.set(key, v); return v; }
    const v = fn(); LRU.set(key, v);
    while (LRU.size > max) LRU.delete(LRU.keys().next().value);
    return v;
  }

  // ---------------- palettes ----------------
  const PAL = {
    day: { sky: [206, 222, 196], sky2: [118, 146, 112], fog: [146, 170, 140], green: [44, 82, 48], near: [7, 17, 11], light: [255, 238, 196], water: [22, 44, 38], rays: 0.30, mist: 0.16 },
    dim: { sky: [124, 140, 130], sky2: [58, 72, 64], fog: [82, 98, 90], green: [28, 48, 34], near: [4, 9, 7], light: [200, 216, 204], water: [14, 24, 22], rays: 0.16, mist: 0.22 },
    night: { sky: [36, 52, 74], sky2: [10, 16, 26], fog: [26, 38, 54], green: [12, 22, 28], near: [2, 4, 6], light: [150, 176, 214], water: [5, 9, 15], rays: 0.07, mist: 0.12 },
    dusk: { sky: [236, 158, 96], sky2: [118, 62, 46], fog: [168, 104, 72], green: [44, 40, 24], near: [12, 8, 7], light: [255, 184, 112], water: [34, 20, 18], rays: 0.30, mist: 0.16 },
    dawn: { sky: [222, 194, 178], sky2: [112, 112, 122], fog: [160, 152, 150], green: [36, 54, 46], near: [9, 12, 14], light: [255, 222, 192], water: [30, 32, 40], rays: 0.22, mist: 0.24 },
  };
  const pal = m => PAL[m] || PAL.dim;
  function layerCol(P, d) { return mix(mix(P.fog, P.green, smooth(0.0, 0.62, d)), P.near, smooth(0.38, 1.0, d)); }
  function jit(c, r, a) { const k = 1 + (r() - 0.5) * a; return [c[0] * k, c[1] * k * (1 + (r() - 0.5) * a * 0.4), c[2] * k]; }

  // ---------------- primitive painters ----------------
  function leaf(x, cx, cy, len, wid, ang) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const P = (u, v) => [cx + ca * u - sa * v, cy + sa * u + ca * v];
    const a = P(0, 0), b = P(len, 0), c1 = P(len * 0.3, wid), c2 = P(len * 0.75, wid * 0.8), c3 = P(len * 0.75, -wid * 0.8), c4 = P(len * 0.3, -wid);
    x.moveTo(a[0], a[1]); x.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], b[0], b[1]); x.bezierCurveTo(c3[0], c3[1], c4[0], c4[1], a[0], a[1]);
  }
  function blobCluster(x, r, cx, cy, rad, n, col, varA, leafy) {
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * rad;
      const px = cx + Math.cos(a) * d * 1.3, py = cy + Math.sin(a) * d * 0.75;
      x.fillStyle = rgba(jit(col, r, varA)); x.beginPath();
      if (leafy) leaf(x, px, py, rad * (0.25 + r() * 0.3), rad * (0.07 + r() * 0.06), r() * TAU);
      else x.ellipse(px, py, rad * (0.18 + r() * 0.22), rad * (0.13 + r() * 0.16), r() * 3, 0, TAU);
      x.fill();
    }
  }
  function frond(x, r, bx, by, len, ang, droop, wid, col) {
    // arched palm/fern frond: spine + leaflets
    const pts = []; const n = 16;
    for (let i = 0; i <= n; i++) { const t = i / n; const a = ang + droop * t * t; pts.push([bx + Math.cos(a) * len * t, by + Math.sin(a) * len * t + droop * len * 0.25 * t * t]); }
    x.strokeStyle = rgba(col); x.lineWidth = Math.max(1, wid * 0.18); x.beginPath(); x.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts) x.lineTo(p[0], p[1]); x.stroke();
    x.fillStyle = rgba(col); x.beginPath();
    for (let i = 2; i < n; i++) {
      const p = pts[i], q = pts[i + 1], da = Math.atan2(q[1] - p[1], q[0] - p[0]); const ll = wid * (1.4 - Math.abs(i / n - 0.45) * 1.6) * (0.8 + r() * 0.4);
      leaf(x, p[0], p[1], ll, ll * 0.16, da + 1.0 + r() * 0.3); leaf(x, p[0], p[1], ll, ll * 0.16, da - 1.0 - r() * 0.3);
    }
    x.fill();
  }
  function bigLeaf(x, r, bx, by, len, ang, col, rib) {
    x.fillStyle = rgba(col); x.beginPath(); leaf(x, bx, by, len, len * (0.2 + r() * 0.1), ang); x.fill();
    if (rib) { x.strokeStyle = rgba(rib, 0.5); x.lineWidth = 2; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx + Math.cos(ang) * len * 0.95, by + Math.sin(ang) * len * 0.95); x.stroke(); }
  }
  function trunk(x, r, tx, top, base, w, col, lean, buttress) {
    const g = x.createLinearGradient(tx - w, 0, tx + w, 0);
    g.addColorStop(0, rgba(mix(col, [0, 0, 0], 0.25))); g.addColorStop(0.45, rgba(col)); g.addColorStop(1, rgba(mix(col, [0, 0, 0], 0.35)));
    x.fillStyle = g; x.beginPath();
    const tl = tx + lean - w * 0.42, tr = tx + lean + w * 0.42;
    x.moveTo(tl, top); x.bezierCurveTo(tl - lean * 0.3, (top + base) / 2, tx - w * 0.5, base - 80, tx - w * 0.55, base);
    x.lineTo(tx + w * 0.55, base); x.bezierCurveTo(tx + w * 0.5, base - 80, tr - lean * 0.3, (top + base) / 2, tr, top); x.closePath(); x.fill();
    if (buttress) {
      x.fillStyle = rgba(mix(col, [0, 0, 0], 0.15));
      const nb = 2 + (r() * 3 | 0);
      for (let i = 0; i < nb; i++) {
        const side = i % 2 ? 1 : -1, reach = w * (1.2 + r() * 2.2), hgt = w * (1.5 + r() * 2.5), off = (r() - 0.5) * w * 0.3;
        x.beginPath(); x.moveTo(tx + off, base - hgt);
        x.quadraticCurveTo(tx + off + side * w * 0.35, base - hgt * 0.25, tx + off + side * reach, base + 4);
        x.lineTo(tx + off - side * w * 0.2, base + 4); x.closePath(); x.fill();
      }
    }
  }
  function liana(x, r, x0, y0, x1, y1, sag, lw, col) {
    x.strokeStyle = rgba(col); x.lineWidth = lw; x.beginPath(); x.moveTo(x0, y0);
    x.bezierCurveTo(lerp(x0, x1, 0.2) + (r() - 0.5) * 40, Math.max(y0, y1) + sag * 1.3, lerp(x0, x1, 0.8) + (r() - 0.5) * 40, Math.max(y0, y1) + sag * 1.3, x1, y1); x.stroke();
  }

  // ---------------- jungle: side-view layers ----------------
  const DEPTHS = [0.12, 0.32, 0.55, 0.78, 1.0];
  function floorY(d, water) { return water ? lerp(0.62, 0.79, d / 0.78) * H : lerp(0.62, 0.84, d / 0.78) * H; }

  function genSideLayer(P, i, seed, water) {
    const d = DEPTHS[i], r = rng(seed * 13 + i * 101 + (water ? 7 : 0));
    const c = mk(LW, H), x = c.getContext('2d');
    const col = layerCol(P, d), base = floorY(d, water);
    if (i === 0) {
      // sky glow behind everything
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, rgba(P.sky2)); g.addColorStop(0.35, rgba(P.sky)); g.addColorStop(0.75, rgba(mix(P.sky, P.fog, 0.6))); g.addColorStop(1, rgba(P.fog));
      x.fillStyle = g; x.fillRect(0, 0, LW, H);
      const rg = x.createRadialGradient(LW * 0.62, H * 0.28, 10, LW * 0.62, H * 0.28, H * 0.75);
      rg.addColorStop(0, rgba(P.light, 0.55)); rg.addColorStop(1, rgba(P.light, 0)); x.fillStyle = rg; x.fillRect(0, 0, LW, H);
    }
    if (i === 4) return genForeground(P, seed, water);
    // ground-fog veil over farther layers
    if (i > 0) {
      const g = x.createLinearGradient(0, base - H * 0.55, 0, base + 30);
      g.addColorStop(0, rgba(P.fog, 0)); g.addColorStop(1, rgba(P.fog, 0.32 * (1 - d * 0.6)));
      x.fillStyle = g; x.fillRect(0, 0, LW, base + 30);
    }
    // trunks
    const nT = Math.round(lerp(22, 6, d)), tw = lerp(8, 70, d);
    const trunks = [];
    for (let k = 0; k < nT; k++) {
      const tx = (k + 0.2 + r() * 0.6) / nT * LW, w = tw * (0.5 + r() * 0.9);
      trunks.push([tx, w]);
      trunk(x, r, tx, -20, base + 6, w, jit(col, r, 0.18), (r() - 0.5) * 40 * d, d > 0.25);
    }
    // palms
    const nP = d > 0.2 && d < 0.7 ? Math.round(lerp(1, 3, r())) : 0;
    for (let k = 0; k < nP; k++) {
      const px = r() * LW, ht = lerp(0.35, 0.6, r()) * H, lean = (r() - 0.5) * 120, pc = jit(col, r, 0.1);
      x.strokeStyle = rgba(pc); x.lineWidth = lerp(4, 14, d); x.beginPath(); x.moveTo(px, base); x.quadraticCurveTo(px + lean * 0.2, base - ht * 0.5, px + lean, base - ht); x.stroke();
      const n = 9; for (let f = 0; f < n; f++) frond(x, r, px + lean, base - ht, lerp(60, 170, d) * (0.7 + r() * 0.5), -Math.PI / 2 + (f / (n - 1) - 0.5) * 3.6, 0.9, lerp(12, 34, d), pc);
    }
    // lianas
    const nL = Math.round(lerp(10, 5, d));
    for (let k = 0; k < nL; k++) {
      const a = trunks[(r() * trunks.length) | 0], b = trunks[(r() * trunks.length) | 0];
      const lc = jit(col, r, 0.1), lw = lerp(1.2, 5, d);
      if (r() < 0.55) liana(x, r, a[0], -10, a[0] + (r() - 0.5) * 140, lerp(0.3, 0.75, r()) * H, H * 0.1, lw, lc);
      else { const bx = a[0] + (r() < 0.5 ? -1 : 1) * lerp(120, 380, r()); liana(x, r, a[0], lerp(0.05, 0.3, r()) * H, bx, lerp(0.05, 0.3, r()) * H, lerp(90, 260, r()), lw, lc); }
    }
    // canopy ceiling (ragged leaf masses at top)
    const ceil = lerp(0.06, 0.24, d) * H * (i === 0 ? 0.5 : 1);
    const nC = Math.round(LW / lerp(60, 160, d));
    for (let k = 0; k < nC; k++) {
      const cx = (k + r()) / nC * LW, cy = ceil * (0.2 + r() * 0.8) - 20, rad = lerp(50, 150, d) * (0.6 + r() * 0.8);
      blobCluster(x, r, cx, cy, rad, Math.round(lerp(10, 40, d)), col, 0.22, d > 0.4);
    }
    // understory shrubs + ferns along the floor
    const nS = Math.round(LW / lerp(50, 140, d));
    for (let k = 0; k < nS; k++) {
      const sx = r() * LW, sc = jit(col, r, 0.18);
      if (d > 0.3 && r() < 0.5) { const n = 7; for (let f = 0; f < n; f++) frond(x, r, sx, base, lerp(40, 170, d) * (0.6 + r() * 0.6), -Math.PI / 2 + (f / (n - 1) - 0.5) * 2.8, 0.8, lerp(10, 34, d), sc); }
      else blobCluster(x, r, sx, base - lerp(10, 40, d), lerp(30, 90, d), Math.round(lerp(6, 18, d)), sc, 0.2, d > 0.4);
    }
    // ground
    x.fillStyle = rgba(mix(col, [0, 0, 0], 0.1)); x.beginPath(); x.moveTo(0, H);
    for (let px = 0; px <= LW; px += 20) x.lineTo(px, base + Math.sin(px * 0.01 + i) * 6 + r() * 6);
    x.lineTo(LW, H); x.closePath(); x.fill();
    // light from above: lift tops, warm rim
    x.globalCompositeOperation = 'source-atop';
    const lg = x.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, rgba(P.light, 0.10 + 0.1 * (1 - d))); lg.addColorStop(0.5, rgba(P.light, 0.0)); lg.addColorStop(1, rgba([0, 0, 0], 0.12 * d));
    x.fillStyle = lg; x.fillRect(0, 0, LW, H);
    x.globalCompositeOperation = 'source-over';
    return c;
  }
  function genForeground(P, seed, water) {
    const r = rng(seed * 17 + 991 + (water ? 3 : 0));
    const c = mk(LW, H), x = c.getContext('2d');
    const col = mix(P.near, P.green, 0.18), rib = mix(col, P.light, 0.12);
    // left & right clusters of big leaves
    for (const side of [0, 1]) {
      const ex = side ? LW - M + 40 : M - 40, dir = side ? -1 : 1;
      for (let k = 0; k < 9; k++) {
        const by = lerp(-0.05, 0.9, r()) * H, len = lerp(180, 420, r());
        const ang = (side ? Math.PI : 0) + dir * lerp(-0.7, 0.6, r()) + (by > H * 0.5 ? -0.2 * dir : 0.2 * dir);
        bigLeaf(x, r, ex - dir * 120 * r(), by, len, ang, jit(col, r, 0.3), rib);
      }
      // fern in bottom corner
      for (let f = 0; f < 11; f++) frond(x, r, ex + dir * 60, H + 30, lerp(220, 420, r()), -Math.PI / 2 + dir * lerp(-0.2, 1.3, f / 10), dir * 0.7, 46, jit(col, r, 0.25));
    }
    // top-left hanging vine + leaves
    x.strokeStyle = rgba(col); x.lineWidth = 6; x.beginPath(); x.moveTo(M + 160, -10); x.bezierCurveTo(M + 210, 200, M + 120, 300, M + 190, 430); x.stroke();
    for (let k = 0; k < 8; k++) { const t = k / 8; bigLeaf(x, r, M + 160 + Math.sin(t * 3) * 30, t * 420, 70 + r() * 50, (k % 2 ? 0.5 : 2.6), col, null); }
    if (!water) {
      // low ferns along the bottom, sparse in the centre
      for (let k = 0; k < 14; k++) {
        const bx = M + r() * W; if (Math.abs(bx - LW / 2) < 300) continue;
        for (let f = 0; f < 7; f++) frond(x, r, bx, H + 20, lerp(90, 200, r()), -Math.PI / 2 + (f / 6 - 0.5) * 2.6, 0.6, 26, jit(col, r, 0.25));
      }
    } else {
      // dark near-bank mounds at the corners
      x.fillStyle = rgba(col);
      x.beginPath(); x.moveTo(0, H); x.lineTo(0, H * 0.84); x.quadraticCurveTo(M + 260, H * 0.86, M + 520, H); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(LW, H); x.lineTo(LW, H * 0.88); x.quadraticCurveTo(LW - M - 240, H * 0.9, LW - M - 460, H); x.closePath(); x.fill();
    }
    // soft depth-of-field
    const c2 = mk(LW, H), x2 = c2.getContext('2d'); x2.filter = 'blur(3px)'; x2.drawImage(c, 0, 0);
    return c2;
  }

  // ---------------- jungle: looking-up layers ----------------
  const UP_D = [0.12, 0.38, 0.68, 1.0];
  function genUpLayer(P, i, seed) {
    const d = UP_D[i], r = rng(seed * 29 + i * 71);
    const cw = W + 2 * M, ch = H + 2 * M, c = mk(cw, ch), x = c.getContext('2d');
    const col = layerCol(P, d * 0.85 + 0.12), ox = cw / 2 + 60, oy = M + H * 0.12; // light opening
    const vx = cw / 2, vy = M - H * 0.12;
    if (i === 0) {
      const g = x.createRadialGradient(ox, oy, 10, ox, oy + H * 0.2, H * 1.0);
      g.addColorStop(0, rgba(mix(P.light, [255, 255, 255], 0.5))); g.addColorStop(0.12, rgba(mix(P.sky, P.light, 0.5))); g.addColorStop(0.5, rgba(P.sky)); g.addColorStop(1, rgba(P.sky2));
      x.fillStyle = g; x.fillRect(0, 0, cw, ch);
    }
    // trunks converging towards a vanishing point above the frame
    const nT = Math.round(lerp(18, 5, d));
    for (let k = 0; k < nT; k++) {
      const bx = lerp(-0.5, 1.5, (k + r()) / nT) * cw, bw = lerp(22, 200, d) * (0.6 + r() * 0.7), by = ch + 40;
      const topT = lerp(0.62, 0.9, r());
      const tx = lerp(bx, vx, topT), ty = lerp(by, vy, topT), tw = bw * (1 - topT) * 1.1;
      const tc = jit(col, r, 0.14);
      const g = x.createLinearGradient(0, ty, 0, by); g.addColorStop(0, rgba(mix(tc, P.fog, 0.55 * (1 - d)))); g.addColorStop(1, rgba(tc));
      x.fillStyle = g; x.beginPath(); x.moveTo(bx - bw / 2, by); x.quadraticCurveTo(lerp(bx, tx, 0.5) - bw * 0.3, lerp(by, ty, 0.5), tx - tw / 2, ty); x.lineTo(tx + tw / 2, ty); x.quadraticCurveTo(lerp(bx, tx, 0.5) + bw * 0.3, lerp(by, ty, 0.5), bx + bw / 2, by); x.closePath(); x.fill();
      // side light on one edge
      x.fillStyle = rgba(P.light, 0.06 + 0.05 * (1 - d)); x.beginPath(); x.moveTo(bx + bw * 0.3, by); x.lineTo(tx + tw * 0.25, ty); x.lineTo(tx + tw / 2, ty); x.lineTo(bx + bw / 2, by); x.closePath(); x.fill();
      blobCluster(x, r, tx, ty, lerp(60, 160, d), Math.round(lerp(30, 60, d)), col, 0.22, true);
      if (r() < 0.6) liana(x, r, tx, ty, tx + (r() - 0.5) * 300, ty + lerp(150, 400, r()), 80, lerp(1.5, 5, d), col);
    }
    // canopy masses around the light opening
    const nC = Math.round(lerp(60, 20, d)), hole = lerp(200, 520, d);
    for (let k = 0; k < nC; k++) {
      let cx, cy, tries = 0;
      do { cx = lerp(-0.1, 1.1, r()) * cw; cy = lerp(-0.05, 0.55, Math.pow(r(), 1.3)) * ch; tries++; } while (Math.hypot((cx - ox) / 1.5, cy - oy) < hole && tries < 20);
      blobCluster(x, r, cx, cy, lerp(70, 210, d), Math.round(lerp(40, 80, d)), jit(col, r, 0.1), 0.25, true);
    }
    x.globalCompositeOperation = 'source-atop';
    const lg = x.createRadialGradient(ox, oy, 20, ox, oy, H * 0.9); lg.addColorStop(0, rgba(P.light, 0.32 * (1 - d * 0.6))); lg.addColorStop(1, rgba(P.light, 0));
    x.fillStyle = lg; x.fillRect(0, 0, cw, ch);
    x.globalCompositeOperation = 'source-over';
    if (i === 3) { const c2 = mk(cw, ch), x2 = c2.getContext('2d'); x2.filter = 'blur(2.5px)'; x2.drawImage(c, 0, 0); return c2; }
    return c;
  }
  function genUpSet(P, mood, seed) {
    const L = UP_D.map((d, i) => genUpLayer(P, i, seed));
    const b = L[0].getContext('2d'); b.drawImage(L[1], 0, 0);
    const f = L[2].getContext('2d'); f.drawImage(L[3], 0, 0);
    const ra = raysTex(P, mood, 'up', seed);
    b.save(); b.globalCompositeOperation = 'lighter'; b.globalAlpha = P.rays * 1.4; b.drawImage(ra, M - 40, M - 40, W + 80, H + 80); b.restore();
    f.save(); f.globalCompositeOperation = 'source-atop'; f.globalAlpha = P.rays * 0.6; f.drawImage(ra, M - 40, M - 40, W + 80, H + 80); f.restore();
    return { back: L[0], front: L[2] };
  }
  // ---------------- shared sprites ----------------
  function raysTex(P, mood, kind, k) {
    return cached('nat:rays:' + mood + ':' + kind + ':' + k, () => {
      const w = 960, h = 540, c = mk(w, h), x = c.getContext('2d'), r = rng(77 + k * 5 + (kind === 'up' ? 50 : 0));
      x.filter = 'blur(10px)';
      const n = 7;
      for (let i = 0; i < n; i++) {
        let sx, sy, ex, ey, w0, w1;
        if (kind === 'up') { const a = Math.PI / 2 + (r() - 0.5) * 1.6; sx = w / 2 + (r() - 0.5) * 200; sy = -20; ex = sx + Math.cos(a) * h * 1.3; ey = sy + Math.sin(a) * h * 1.3; w0 = 6 + r() * 14; w1 = 40 + r() * 70; }
        else { sx = lerp(0.2, 1.05, r()) * w; sy = -10; ex = sx - h * 0.45 - r() * 60; ey = h * 1.05; w0 = 8 + r() * 18; w1 = 40 + r() * 90; }
        const g = x.createLinearGradient(sx, sy, ex, ey); const a0 = 0.25 + r() * 0.5;
        g.addColorStop(0, rgba(P.light, a0)); g.addColorStop(0.6, rgba(P.light, a0 * 0.45)); g.addColorStop(1, rgba(P.light, 0));
        x.fillStyle = g; x.beginPath(); x.moveTo(sx - w0, sy); x.lineTo(sx + w0, sy); x.lineTo(ex + w1, ey); x.lineTo(ex - w1, ey); x.closePath(); x.fill();
      }
      return c;
    });
  }
  function mistTex() {
    return cached('nat:mist', () => {
      const w = 1024, h = 160, c = mk(w, h), x = c.getContext('2d'), r = rng(5150);
      x.filter = 'blur(14px)';
      for (let i = 0; i < 70; i++) {
        const cx = r() * w, cy = h * 0.5 + (r() - 0.5) * h * 0.35, rx = 60 + r() * 160, ry = 10 + r() * 22;
        for (const ox of [-w, 0, w]) { x.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.08})`; x.beginPath(); x.ellipse(cx + ox, cy, rx, ry, 0, 0, TAU); x.fill(); }
      }
      return c;
    });
  }
  function tintedMist(P, mood) {
    return cached('nat:mist:' + mood, () => {
      const m = mistTex(), c = mk(m.width, m.height), x = c.getContext('2d');
      x.drawImage(m, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = rgba(mix(P.fog, P.light, 0.35)); x.fillRect(0, 0, c.width, c.height); return c;
    });
  }
  function glowDot() {
    return cached('nat:glow', () => {
      const c = mk(32, 32), x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      g.addColorStop(0, 'rgba(230,255,180,1)'); g.addColorStop(0.25, 'rgba(200,240,140,0.5)'); g.addColorStop(1, 'rgba(160,220,120,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return c;
    });
  }
  function drawMist(ctx, P, mood, lt, amt, yBands) {
    const tex = tintedMist(P, mood);
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    yBands.forEach((y, k) => {
      const sp = 9 + k * 6, tw = 2600, th = 220 + k * 60;
      let ox = -((lt * sp + k * 700) % tw);
      ctx.globalAlpha = clamp(P.mist * amt * (1.6 - k * 0.25));
      ctx.drawImage(tex, ox, y - th / 2, tw, th); ctx.drawImage(tex, ox + tw, y - th / 2, tw, th);
    });
    ctx.restore();
  }
  function drawRain(ctx, lt, amt, seed, col) {
    const r = rng(seed + 33), n = Math.round(320 * amt);
    ctx.save(); ctx.strokeStyle = rgba(col, 0.16); ctx.lineWidth = 1.3; ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const sp = 1500 + r() * 900, x0 = r() * (W + 300), y0 = r() * H, len = 30 + r() * 40;
      const y = ((y0 + lt * sp) % (H + 120)) - 60, xx = (x0 - (y * 0.12)) % (W + 300) - 100;
      ctx.moveTo(xx, y); ctx.lineTo(xx - len * 0.12, y + len);
    }
    ctx.stroke(); ctx.restore();
  }
  function drawInsects(ctx, lt, seed, n = 34) {
    const r = rng(seed + 61), g = glowDot();
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const bx = r() * W, by = lerp(0.3, 0.9, r()) * H, f1 = 0.05 + r() * 0.08, f2 = 0.04 + r() * 0.07, ph = r() * TAU, s = 6 + r() * 12;
      const x = bx + Math.sin(lt * f1 * TAU + ph) * 60 + Math.sin(lt * f2 * 2.3 + ph * 2) * 25, y = by + Math.cos(lt * f2 * TAU + ph) * 30;
      ctx.globalAlpha = 0.25 + 0.6 * Math.pow(0.5 + 0.5 * Math.sin(lt * (0.6 + r()) + ph * 3), 3);
      ctx.drawImage(g, x - s / 2, y - s / 2, s, s);
    }
    ctx.restore();
  }

  // ---------------- figures and props ----------------
  // walking person silhouette; (x,y)=feet, h=height, ph=walk phase, dir=+1 right, o: {dress, wade(0..1 of h under water)}
  function person(ctx, x, y, h, ph, dir, col, o = {}) {
    ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
    ctx.fillStyle = rgba(col); ctx.strokeStyle = rgba(col); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const bob = Math.abs(Math.sin(ph)) * h * 0.012;
    const hipY = -h * 0.5 + bob, shY = -h * 0.8 + bob, legL = h * 0.25;
    // legs (two segments)
    const leg = (p) => {
      const th = Math.sin(p) * 0.38, kn = Math.max(0, Math.sin(p + 1.6)) * 0.55 + 0.05;
      const kx = Math.sin(th) * legL, ky = hipY + Math.cos(th) * legL;
      const fx = kx + Math.sin(th - kn) * legL, fy = ky + Math.cos(th - kn) * legL;
      ctx.lineWidth = h * (o.dress ? 0.05 : 0.07); ctx.beginPath(); ctx.moveTo(0, hipY); ctx.lineTo(kx, ky); ctx.lineTo(fx, Math.min(fy, 0)); ctx.stroke();
    };
    leg(ph + Math.PI); leg(ph);
    // torso
    ctx.beginPath();
    if (o.dress) {
      ctx.moveTo(-h * 0.055, shY + h * 0.02); ctx.lineTo(h * 0.06, shY + h * 0.02); ctx.lineTo(h * 0.05, hipY - h * 0.08);
      const sw = Math.sin(ph) * h * 0.01;
      ctx.lineTo(h * 0.11 + sw, hipY + h * 0.11); ctx.quadraticCurveTo(0, hipY + h * 0.135, -h * 0.1 + sw, hipY + h * 0.11); ctx.lineTo(-h * 0.045, hipY - h * 0.08); ctx.closePath();
    } else {
      ctx.moveTo(-h * 0.08, shY + h * 0.01); ctx.lineTo(h * 0.08, shY + h * 0.01); ctx.lineTo(h * 0.065, hipY + h * 0.02); ctx.lineTo(-h * 0.065, hipY + h * 0.02); ctx.closePath();
    }
    ctx.fill();
    // arms
    const arm = (p, amp, held) => {
      const a = held ? 0.5 : Math.sin(p) * amp, ex = Math.sin(a) * h * 0.17, ey = shY + h * 0.03 + Math.cos(a) * h * 0.17;
      const bend = held ? 1.6 : 0.25 + Math.max(0, Math.sin(p)) * 0.3;
      ctx.lineWidth = h * 0.04; ctx.beginPath(); ctx.moveTo(0, shY + h * 0.03); ctx.lineTo(ex, ey); ctx.lineTo(ex + Math.sin(a + bend) * h * 0.15, ey + Math.cos(a + bend) * h * 0.15); ctx.stroke();
    };
    arm(ph, 0.4, false); arm(ph + Math.PI, 0.3, !!o.held);
    // neck + head (+hair)
    ctx.lineWidth = h * 0.035; ctx.beginPath(); ctx.moveTo(h * 0.005, shY); ctx.lineTo(h * 0.01, shY - h * 0.05); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(h * 0.012, shY - h * 0.095, h * 0.052, h * 0.06, 0, 0, TAU); ctx.fill();
    if (o.dress) { ctx.beginPath(); ctx.moveTo(-h * 0.03, shY - h * 0.13); ctx.quadraticCurveTo(-h * 0.08, shY - h * 0.04, -h * 0.05, shY + h * 0.03); ctx.lineTo(-h * 0.01, shY); ctx.closePath(); ctx.fill(); }
    if (o.hat) { ctx.beginPath(); ctx.ellipse(h * 0.012, shY - h * 0.14, h * 0.085, h * 0.016, 0, 0, TAU); ctx.fill(); }
    if (o.carry) { ctx.lineWidth = h * 0.02; ctx.beginPath(); ctx.moveTo(-h * 0.2, shY - h * 0.02); ctx.lineTo(h * 0.25, shY + h * 0.05); ctx.stroke(); }
    ctx.restore();
  }
  // girl wading: figure + water ring + reflection.  wy = water surface y at her position.
  function wadingGirl(ctx, x, wy, h, lt, dir, col, waterCol, lightCol, refl = true) {
    const ph = lt * TAU * 0.55, depth = h * 0.2, y = wy + depth;
    // reflection
    if (refl) {
      ctx.save(); ctx.beginPath(); ctx.rect(x - h, wy, h * 2, h); ctx.clip();
      ctx.globalAlpha = 0.35; ctx.translate(0, 2 * wy); ctx.scale(1, -1);
      person(ctx, x + Math.sin(lt * 3) * 1.5, y, h, ph, dir, mix(col, waterCol, 0.3), { dress: true, held: true });
      ctx.restore();
    }
    ctx.save(); ctx.beginPath(); ctx.rect(x - h, wy - h * 1.2, h * 2, h * 1.2); ctx.clip();
    person(ctx, x, y, h, ph, dir, col, { dress: true, held: true });
    ctx.restore();
    // ripples
    ctx.save(); ctx.strokeStyle = rgba(lightCol, 0.35); ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      const u = ((lt * 0.5 + k / 3) % 1), rx = h * (0.1 + u * 0.55);
      ctx.globalAlpha = (1 - u) * 0.8; ctx.beginPath(); ctx.ellipse(x, wy + 1, rx, rx * 0.14, 0, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 0.6; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - h * 0.09, wy); ctx.lineTo(x + h * 0.09, wy); ctx.stroke();
    ctx.restore();
  }
  // row of three aircraft passenger seats, seen 3/4 from the front.  (x,y) = bottom centre, s = scale (~1 => 300px wide)
  function seats(ctx, x, y, s, ang, col, rim) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
    const rr = (a, b, w, h, rad) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(a, b, w, h, rad) : ctx.rect(a, b, w, h); ctx.fill(); };
    const dark = mix(col, [0, 0, 0], 0.45);
    // base rail + legs
    ctx.fillStyle = rgba(dark); ctx.fillRect(-150, -46, 300, 9);
    for (const lx of [-105, 100]) { ctx.beginPath(); ctx.moveTo(lx - 5, -40); ctx.lineTo(lx + 5, -40); ctx.lineTo(lx + 16, 0); ctx.lineTo(lx - 16, 0); ctx.closePath(); ctx.fill(); ctx.fillRect(lx - 20, -4, 40, 4); }
    for (let k = 0; k < 3; k++) {
      const cx = -100 + k * 100;
      ctx.fillStyle = rgba(col);
      ctx.save(); ctx.translate(cx, -78); ctx.rotate(-0.1);
      rr(-41, -128, 82, 128, 12);                       // back
      ctx.fillStyle = rgba(mix(col, rim || col, 0.22)); rr(-35, -124, 70, 26, 8);   // headrest cover
      ctx.restore();
      ctx.fillStyle = rgba(mix(col, [0, 0, 0], 0.2));
      ctx.beginPath(); ctx.moveTo(cx - 44, -80); ctx.lineTo(cx + 44, -80); ctx.lineTo(cx + 50, -50); ctx.lineTo(cx - 50, -50); ctx.closePath(); ctx.fill(); // cushion
    }
    ctx.fillStyle = rgba(dark);
    for (let k = 0; k < 4; k++) { const ax = -150 + k * 100; ctx.fillRect(ax - 5, -104, 10, 56); rr(ax - 7, -110, 36, 9, 4); }
    if (rim) {
      ctx.globalCompositeOperation = 'source-atop';
      const g = ctx.createLinearGradient(0, -230, 0, 0); g.addColorStop(0, rgba(rim, 0.16)); g.addColorStop(0.45, rgba(rim, 0.03)); g.addColorStop(1, rgba(rim, 0));
      ctx.fillStyle = g; ctx.fillRect(-200, -260, 400, 270);
    }
    ctx.restore();
  }
  function seatSprite(col, rim, key) {
    return cached('nat:seat:' + key, () => { const c = mk(460, 300), x = c.getContext('2d'); seats(x, 230, 280, 1, 0, col, rim); return c; });
  }

  // ---------------- camera helpers ----------------
  function cam(lt, shot, d, def) {
    const p = shot.p, u = clamp(lt / Math.max(shot.dur, 1)), zoom = p.zoom !== undefined ? p.zoom : def.zoom;
    const pan = p.pan !== undefined ? p.pan : def.pan;
    const z = 1 + zoom * u * (0.5 + 0.7 * d), ox = -pan * lt * (2 + 10 * d);
    return { z, ox };
  }

  // ---------------- KINDS.jungle ----------------
  let RS = null; // reflection scratch
  KINDS.jungle = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, mood = p.mood || 'dim', P = pal(mood), seed = (shot.seed || 1) % 3;
      const water = !!p.water, up = !!p.up, rays = !!p.rays;
      const def = { zoom: 0.04, pan: (shot.seed % 2 ? 0.45 : -0.45) };
      const cy = H * 0.55;
      if (up) return drawUp(ctx, lt, shot, P, mood, seed, def);
      const S = lru('jg:' + mood + ':' + seed + ':' + (water ? 1 : 0) + (rays ? 1 : 0), () => genSideSet(P, mood, seed + 1, water, rays));
      const drawL = (img, d, rects) => {
        const c = cam(lt, shot, d, def); const dx = W / 2 - (LW / 2) * c.z + c.ox, dy = cy - cy * c.z;
        if (!rects) { ctx.drawImage(img, dx, dy, LW * c.z, H * c.z); return; }
        for (const [sx, sy, sw, sh] of rects) ctx.drawImage(img, sx, sy, sw, sh, dx + sx * c.z, dy + sy * c.z, sw * c.z, sh * c.z);
      };
      { const c = cam(lt, shot, 0.2, def); ctx.drawImage(S.back, Math.round(W / 2 - LW / 2 + c.ox), 0); } // far: integer blit (fast path), no zoom
      drawL(S.mid, DEPTHS[3]);
      const c3 = cam(lt, shot, DEPTHS[3], def), map3 = (wx, wy) => [W / 2 + (wx - W / 2) * c3.z + c3.ox, cy + (wy - cy) * c3.z];
      if (rays) motes(ctx, lt, shot.seed, P);
      if (water) {
        const wy0 = H * 0.8, wyS = cy + (wy0 - cy) * c3.z, hw = H - wyS;
        if (!RS) RS = mk(W / 2, 300);
        const rx = RS.getContext('2d'), rh = Math.ceil(hw / 2);
        rx.setTransform(1, 0, 0, -1, 0, rh); rx.drawImage(ctx.canvas, 0, wyS - hw, W, hw, 0, 0, W / 2, rh); rx.setTransform(1, 0, 0, 1, 0, 0);
        const sh = 4;
        for (let y = 0; y < hw; y += sh) {
          const f = y / hw, off = (Math.sin(y * 0.09 + lt * 1.6) * 5 + Math.sin(y * 0.031 - lt * 0.9) * 7) * (0.3 + f);
          ctx.drawImage(RS, 0, y / 2, W / 2, sh / 2, off - 20, wyS + y, W + 40, sh + 1);
        }
        const g = ctx.createLinearGradient(0, wyS, 0, H); g.addColorStop(0, rgba(P.water, 0.3)); g.addColorStop(1, rgba(P.water, 0.8));
        ctx.fillStyle = g; ctx.fillRect(0, wyS, W, hw);
        ctx.fillStyle = rgba(mix(P.fog, P.light, 0.4), 0.35); ctx.fillRect(0, wyS - 1, W, 2);
        shimmer(ctx, lt, shot.seed, P, wyS, hw, 160, null);
        if (p.figure) {
          const u = clamp(lt / Math.max(shot.dur, 1)); const [fx] = map3(lerp(W * 0.42, W * 0.54, u), 0);
          const fwy = wyS + hw * 0.22, fh = 150 * c3.z;
          wadingGirl(ctx, fx, fwy, fh, lt, 1, mix(P.near, [0, 0, 0], 0.3), P.water, mix(P.light, P.fog, 0.3));
        }
      }
      if (p.seat) {
        const [sx, sy] = map3(W * 0.6, floorY(0.78, water) + 20);
        const spr = seatSprite(mix(P.near, P.green, 0.14), P.light, mood);
        const ang = -0.16 + (p.seatTilt || 0), sc = 0.8 * c3.z;
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang); ctx.drawImage(spr, -230 * sc, -280 * sc, 460 * sc, 300 * sc); ctx.restore();
        const fs = cached('nat:seatferns:' + mood, () => { const c = mk(700, 220), x = c.getContext('2d'), rr = rng(808), fc = mix(P.near, P.green, 0.12); for (let k = 0; k < 6; k++) frond(x, rr, 350 + (rr() < 0.5 ? -1 : 1) * (150 + rr() * 150), 215, 50 + rr() * 70, -Math.PI / 2 + (rr() - 0.5) * 2.4, 0.7, 22, jit(fc, rr, 0.3)); return c; });
        ctx.drawImage(fs, sx - 350 * c3.z, sy + 30 * c3.z - 215 * c3.z, 700 * c3.z, 220 * c3.z);
      }
      drawL(S.fg, 1.0, S.fgRects);
      if (p.mist) drawMist(ctx, P, mood, lt, p.mist, [H * 0.62, H * 0.76, H * 0.5]);
      else drawMist(ctx, P, mood, lt, 0.35, [H * 0.72]);
      post(ctx, P, lt, shot, p);
    }
  };
  function genSideSet(P, mood, seed, water, rays) {
    const L = DEPTHS.map((d, i) => genSideLayer(P, i, seed, water));
    const back = L[0], bx = back.getContext('2d');
    bx.drawImage(L[1], 0, 0); bx.drawImage(L[2], 0, 0);
    const mid = L[3];
    if (rays) {
      const ra = raysTex(P, mood, 'side', seed);
      bx.save(); bx.globalCompositeOperation = 'lighter'; bx.globalAlpha = P.rays * 1.2; bx.drawImage(ra, M - 60, 0, W + 120, H); bx.restore();
      const mx = mid.getContext('2d'); mx.save(); mx.globalCompositeOperation = 'source-atop'; mx.globalAlpha = P.rays * 0.9; mx.drawImage(ra, M - 60, 0, W + 120, H);
      mx.globalCompositeOperation = 'lighter'; mx.globalAlpha = P.rays * 0.55; mx.drawImage(ra, M - 60, 0, W + 120, H); mx.restore();
    }
    const fgRects = [[0, 0, M + 500, H], [LW - M - 500, 0, M + 500, H], [M + 500, H - 210, LW - 2 * M - 1000, 210]];
    return { back, mid, fg: L[4], fgRects };
  }
  function motes(ctx, lt, seed, P) {
    const r = rng(seed + 71); ctx.save(); ctx.fillStyle = rgba(mix(P.light, [255, 255, 255], 0.4)); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 70; i++) {
      const bx = r() * W, by = r() * H * 0.8, ph = r() * TAU, sp = 3 + r() * 6, s = 1 + r() * 2;
      const x = (bx + Math.sin(lt * 0.2 + ph) * 30 + lt * sp) % W, y = by + Math.sin(lt * 0.15 + ph * 2) * 20 + lt * 2;
      ctx.globalAlpha = (0.15 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(lt * 0.8 + ph), 2)) * P.rays * 2.2;
      ctx.fillRect(x, y % H, s, s);
    }
    ctx.restore();
  }
  function shimmer(ctx, lt, seed, P, y0, hh, n, halfW) {
    const r = rng(seed + 5); ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = rgba(P.light);
    for (let i = 0; i < n; i++) {
      const f = Math.pow(r(), 1.4), yy = y0 + 3 + f * (hh - 6), len = 8 + f * 60 + r() * 20, sp = (6 + r() * 10) * (0.3 + f * 1.4), ph = r() * TAU, w0 = r(), om = 0.5 + r() * 1.1;
      let xx = ((w0 * (W + 300) - lt * sp) % (W + 300)); if (xx < 0) xx += W + 300; xx -= 150;
      if (halfW && Math.abs(xx - W / 2) > halfW(f)) continue;
      const a = Math.pow(Math.max(0, Math.sin(lt * om + ph)), 3) * 0.3 * (0.35 + P.rays * 2);
      if (a < 0.01) continue; ctx.globalAlpha = a; ctx.fillRect(xx, yy, len, 1 + f * 2.5);
    }
    ctx.restore();
  }
  function drawRays(ctx, P, mood, kind, lt) {
    const a = raysTex(P, mood, kind, 0), b = raysTex(P, mood, kind, 1);
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    const dx = Math.sin(lt * 0.07) * 30;
    ctx.globalAlpha = P.rays * (0.75 + 0.25 * Math.sin(lt * 0.5)); ctx.drawImage(a, dx - 40, 0, W + 80, H);
    ctx.globalAlpha = P.rays * (0.55 + 0.35 * Math.sin(lt * 0.37 + 2)); ctx.drawImage(b, -dx - 40, 0, W + 80, H);
    ctx.restore();
  }
  function post(ctx, P, lt, shot, p) {
    if (p.rain) drawRain(ctx, lt, p.rain, shot.seed, mix(P.light, [255, 255, 255], 0.3));
    if (p.insects) drawInsects(ctx, lt, shot.seed);
    if (p.tint === 'red') {
      const pulse = 0.8 + 0.2 * Math.sin(lt * 1.3);
      ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(255,170,160,1)'; ctx.globalAlpha = 0.5; ctx.fillRect(0, 0, W, H); ctx.restore();
      const g = cached('nat:redvig', () => { const c = mk(W, H), x = c.getContext('2d'), gg = x.createRadialGradient(W / 2, H / 2, H * 0.24, W / 2, H / 2, H * 1.24); gg.addColorStop(0, 'rgba(120,10,6,0)'); gg.addColorStop(1, 'rgba(120,10,6,0.85)'); x.fillStyle = gg; x.fillRect(0, 0, W, H); return c; });
      ctx.save(); ctx.globalAlpha = 0.7 * pulse; ctx.drawImage(g, 0, 0); ctx.restore();
    }
  }
  function drawUp(ctx, lt, shot, P, mood, seed, def) {
    const p = shot.p, S = lru('jgup:' + mood + ':' + seed, () => genUpSet(P, mood, seed + 1));
    const u = clamp(lt / Math.max(shot.dur, 1)), zoom = p.zoom !== undefined ? p.zoom : 0.04;
    ctx.drawImage(S.back, Math.round(-M + Math.sin(lt * 0.05) * 6), -M);
    const z = 1 + zoom * u, rot = (u - 0.5) * 0.03;
    ctx.save(); ctx.translate(W / 2, H * 0.4); ctx.rotate(rot); ctx.scale(z, z); ctx.drawImage(S.front, -W / 2 - M, -H * 0.4 - M); ctx.restore();
    if (p.rays) motes(ctx, lt, shot.seed, P);
    if (p.mist) drawMist(ctx, P, mood, lt, p.mist, [H * 0.55, H * 0.75]);
    post(ctx, P, lt, shot, p);
  }

  // ---------------- KINDS.river ----------------
  function genRiver(P, mood, narrow, seed) {
    const r = rng(seed * 41 + (narrow ? 9 : 0));
    const hy = narrow ? H * 0.47 : H * 0.46;   // horizon / mirror line
    const top = Math.ceil(H - 2 * hy) + 40;   // extra rows above the frame needed for the mirror
    const ch = hy + top, cw = W + 200;
    const T = mk(cw, Math.ceil(ch)), x = T.getContext('2d');
    x.translate(100, top);
    // sky
    const g = x.createLinearGradient(0, -top, 0, hy); g.addColorStop(0, rgba(P.sky2)); g.addColorStop(0.7, rgba(P.sky)); g.addColorStop(1, rgba(mix(P.sky, P.light, 0.4)));
    x.fillStyle = g; x.fillRect(-100, -top, cw, ch);
    const sg = x.createRadialGradient(W * 0.5, hy, 10, W * 0.5, hy, H * 0.6); sg.addColorStop(0, rgba(P.light, 0.5)); sg.addColorStop(1, rgba(P.light, 0)); x.fillStyle = sg; x.fillRect(-100, -top, cw, ch);
    // soft cloud bands
    x.save(); x.filter = 'blur(18px)';
    for (let i = 0; i < 9; i++) { x.fillStyle = rgba(mix(P.sky, [255, 255, 255], 0.35), 0.18); x.beginPath(); x.ellipse(r() * W, hy * (0.15 + r() * 0.5), 200 + r() * 300, 20 + r() * 25, 0, 0, TAU); x.fill(); }
    x.restore();
    // tree lines, far to near
    const lines = narrow ? 3 : 4;
    for (let k = 0; k < lines; k++) {
      const d = (k + 1) / (lines + 1), col = layerCol(P, d * 0.85 + 0.05);
      const baseH = narrow ? lerp(30, 80, d) : lerp(16, 60, d);
      x.fillStyle = rgba(col); x.beginPath(); x.moveTo(-100, hy + 2);
      let px = -100;
      while (px < W + 100) {
        const w = lerp(20, 70, d) * (0.6 + r());
        const hh = baseH * (0.6 + r() * 0.9) + (r() < 0.12 ? baseH * 1.2 : 0);
        x.quadraticCurveTo(px + w * 0.1, hy - hh, px + w * 0.5, hy - hh * (1.05 + r() * 0.1)); x.quadraticCurveTo(px + w * 0.9, hy - hh, px + w, hy - hh * 0.6);
        px += w;
      }
      x.lineTo(W + 100, hy + 2); x.closePath(); x.fill();
      // emergent / palm silhouettes
      for (let e = 0; e < 4; e++) {
        const ex = r() * W, eh = baseH * (2 + r() * 1.5);
        x.strokeStyle = rgba(col); x.lineWidth = lerp(2, 5, d); x.beginPath(); x.moveTo(ex, hy); x.lineTo(ex + (r() - 0.5) * 20, hy - eh); x.stroke();
        if (r() < 0.5) { for (let f = 0; f < 8; f++) frond(x, r, ex, hy - eh, lerp(20, 50, d), -Math.PI / 2 + (f / 7 - 0.5) * 3.6, 0.9, lerp(5, 10, d), col); }
        else blobCluster(x, r, ex, hy - eh, lerp(25, 50, d), 14, col, 0.2, false);
      }
    }
    // tall forest wall for the near (right) bank, also mirrored
    if (!narrow) {
      const col = layerCol(P, 0.82);
      x.fillStyle = rgba(col); x.beginPath(); x.moveTo(W * 0.72, hy + 2);
      for (let px = W * 0.72; px <= W + 100; px += 30) { const t = (px - W * 0.72) / (W * 0.3); x.lineTo(px, hy - lerp(70, 420, Math.pow(clamp(t), 0.6)) - r() * 40); }
      x.lineTo(W + 100, hy + 2); x.closePath(); x.fill();
      for (let k = 0; k < 30; k++) { const t = r(); blobCluster(x, r, lerp(W * 0.72, W + 60, t), hy - lerp(60, 400, Math.pow(t, 0.6)), lerp(30, 90, t), 14, col, 0.2, true); }
    }
    // reflection: flipped, darkened, slightly blurred, half res
    const R = mk(cw / 2, Math.ceil(ch / 2)), rx = R.getContext('2d');
    rx.filter = 'blur(1.5px)'; rx.setTransform(0.5, 0, 0, -0.5, 0, ch / 2); rx.drawImage(T, 0, 0); rx.setTransform(1, 0, 0, 1, 0, 0); rx.filter = 'none';
    rx.globalCompositeOperation = 'source-atop';
    const wg = rx.createLinearGradient(0, 0, 0, ch / 2); wg.addColorStop(0, rgba(P.water, 0.25)); wg.addColorStop(1, rgba(P.water, 0.75)); rx.fillStyle = wg; rx.fillRect(0, 0, cw / 2, ch / 2);
    // near layer: banks / walls / overhang (drawn on top, in screen coords)
    const N = mk(W + 200, H), nx = N.getContext('2d'); nx.translate(100, 0);
    const nc = mix(P.near, P.green, 0.2), nc2 = layerCol(P, 0.7);
    let land = null;
    if (narrow) {
      // forest walls converging on the creek
      for (const side of [-1, 1]) {
        for (let layer = 0; layer < 3; layer++) {
          const col = layer === 0 ? nc2 : layer === 1 ? mix(nc2, nc, 0.5) : nc;
          const ex0 = W / 2 + side * lerp(70, 200, layer / 2), ex1 = W / 2 + side * lerp(560, 1100, layer / 2);
          nx.fillStyle = rgba(col); nx.beginPath(); nx.moveTo(ex0, hy + 4);
          for (let t = 0; t <= 1.0001; t += 0.05) { const xx = lerp(ex0, ex1, t) + (r() - 0.5) * 30, yy = lerp(hy + 4, H + 10, t * t * 0.6 + t * 0.4); nx.lineTo(xx, yy); }
          nx.lineTo(side > 0 ? W + 100 : -100, H + 10); nx.lineTo(side > 0 ? W + 100 : -100, -10);
          nx.lineTo(ex0 + side * 80, -10); nx.closePath(); nx.fill();
          for (let k = 0; k < 18; k++) { const t = r(); blobCluster(nx, r, lerp(ex0, ex1 + side * 200, t), lerp(hy - 80, H * 0.9, t * 0.6) - r() * 300, lerp(40, 140, layer / 2), 20, col, 0.22, true); }
          for (let k = 0; k < 4; k++) { const xx = lerp(ex0 + side * 30, ex1, r()); trunk(nx, r, xx, -10, lerp(hy, H * 0.85, Math.abs(xx - W / 2) / 1000), lerp(14, 50, layer / 2), jit(col, r, 0.12), 0, layer > 0); }
        }
      }
      // overhanging canopy at top + hanging lianas
      for (let k = 0; k < 26; k++) blobCluster(nx, r, r() * W, r() * 70 - 30, 110 + r() * 90, 26, nc, 0.25, true);
      for (let k = 0; k < 10; k++) liana(nx, r, r() * W, 0, r() * W, lerp(100, 300, r()), 120, 3, nc);
    } else {
      // near bank on the right (land), with forest edge
      land = { pts: [] };
      nx.fillStyle = rgba(mix(nc, P.fog, 0.08)); nx.beginPath(); nx.moveTo(W * 0.66, hy + 6);
      const edge = [];
      for (let t = 0; t <= 1.0001; t += 0.025) { const xx = W * 0.70 - W * 0.36 * Math.sqrt(t) - W * 0.06 * Math.sin(t * Math.PI) + Math.sin(t * 23) * 6 * t, yy = lerp(hy + 6, H + 10, t); edge.push([xx, yy]); nx.lineTo(xx, yy); }
      nx.lineTo(W + 100, H + 10); nx.lineTo(W + 100, hy + 6); nx.closePath(); nx.fill();
      land.edge = edge;
      // land shading: lighter toward the water and the back, darker in front; grass tufts
      nx.save(); nx.clip();
      const lg = nx.createLinearGradient(0, hy, 0, H); lg.addColorStop(0, rgba(mix(nc2, P.fog, 0.35))); lg.addColorStop(0.3, rgba(mix(nc2, P.fog, 0.12))); lg.addColorStop(0.6, rgba(mix(nc, nc2, 0.5))); lg.addColorStop(1, rgba(mix(nc, [0, 0, 0], 0.3)));
      nx.fillStyle = lg; nx.fillRect(0, hy, W + 100, H - hy + 20);
      for (let k = 0; k < 140; k++) { const gy = lerp(hy + 10, H, Math.pow(r(), 0.8)), f = (gy - hy) / (H - hy), gx = lerp(W * 0.25, W + 80, r()), gc = mix(nc, nc2, 0.6 - f * 0.5);
        for (let b = 0; b < 5; b++) { nx.strokeStyle = rgba(jit(gc, r, 0.3)); nx.lineWidth = 1 + f * 2; nx.beginPath(); nx.moveTo(gx + b * 3 * (1 + f), gy); nx.quadraticCurveTo(gx + b * 3, gy - 8 - f * 26, gx + (b - 2) * (5 + f * 10), gy - 10 - f * 36 * r()); nx.stroke(); } }
      // bushes scattered on the bank
      for (let k = 0; k < 16; k++) { const t = r(), by = lerp(hy + 30, H * 0.95, t * t), bx = lerp(W * 0.62, W * 1.02, r()); if (bx > W * 0.66 && bx < W * 0.9 && by < H * 0.72) continue; const bc = mix(nc, nc2, 0.5 - t * 0.4); for (let f = 0; f < 7; f++) frond(nx, r, bx, by, lerp(30, 110, t) * (0.7 + r() * 0.6), -Math.PI / 2 + (f / 6 - 0.5) * 2.6, 0.8, lerp(8, 26, t), jit(bc, r, 0.2)); }
      nx.restore();
      // muddy beach strip at the waterline (lighter)
      nx.strokeStyle = rgba(mix(nc, P.light, 0.12), 0.8); nx.lineWidth = 8; nx.beginPath(); edge.forEach((e, i) => i ? nx.lineTo(e[0] + 4, e[1]) : nx.moveTo(e[0] + 4, e[1])); nx.stroke();
      // forest edge behind the shelter
      const fc = layerCol(P, 0.9);
      for (let k = 0; k < 40; k++) { const t = r(); blobCluster(nx, r, lerp(W * 0.7, W + 80, t), hy - lerp(10, 330, Math.pow(t, 0.7)) + r() * 50, lerp(40, 110, t), 18, fc, 0.22, true); }
      for (let k = 0; k < 7; k++) { const xx = lerp(W * 0.74, W + 50, r()); trunk(nx, r, xx, -20, hy + lerp(20, 60, (xx - W * 0.7) / (W * 0.3)), 18 + r() * 22, jit(fc, r, 0.12), 0, true); }
      for (let k = 0; k < 5; k++) { const bx = lerp(W * 0.72, W, r()), by = hy + 40 + r() * 30; for (let f = 0; f < 7; f++) frond(nx, r, bx, by, 60 + r() * 50, -Math.PI / 2 + (f / 6 - 0.5) * 2.8, 0.8, 18, fc); }
      // foreground grasses bottom right
      for (let k = 0; k < 10; k++) { const bx = lerp(W * 0.55, W + 80, r()); for (let f = 0; f < 7; f++) frond(nx, r, bx, H + 20, 90 + r() * 120, -Math.PI / 2 + (f / 6 - 0.5) * 2.4, 0.7, 22, jit(nc, r, 0.2)); }
      // left bottom foreground leaves
      for (let f = 0; f < 9; f++) frond(nx, r, -40, H + 30, 260 + r() * 160, -Math.PI / 2 + lerp(0.1, 1.35, f / 8), 0.6, 40, jit(nc, r, 0.25));
    }
    // pre-composite the (opaque) upper scene under the near layer: one full-screen draw per frame instead of two
    const NC = mk(W + 200, H), ncx = NC.getContext('2d'); ncx.drawImage(T, 0, hy - T.height); ncx.drawImage(N, 0, 0);
    return { T, R, N: NC, hy, top, land };
  }
  function boatShape(ctx, x, y, s, col, wood) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    // hull (long narrow, bow to the left, pulled up so slightly tilted)
    ctx.rotate(-0.04);
    ctx.fillStyle = rgba(wood); ctx.beginPath(); ctx.moveTo(-170, -30); ctx.quadraticCurveTo(-120, 4, -40, 6); ctx.lineTo(130, 6); ctx.lineTo(140, -26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba(mix(wood, [0, 0, 0], 0.4)); ctx.fillRect(-150, -30, 290, 5);
    // thwarts
    ctx.fillStyle = rgba(col); for (const tx of [-60, 10, 80]) ctx.fillRect(tx, -34, 6, 10);
    // outboard motor at the stern, tilted up
    ctx.save(); ctx.translate(142, -28); ctx.rotate(-0.55);
    ctx.fillRect(-6, -26, 26, 22); ctx.fillRect(2, -6, 7, 52); ctx.beginPath(); ctx.ellipse(5, 48, 8, 4, 0, 0, TAU); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = rgba(col); ctx.beginPath(); ctx.moveTo(-6, -18); ctx.lineTo(-40, -30); ctx.stroke();
    ctx.restore();
    ctx.restore();
  }
  function shelterShape(ctx, x, y, s, col, roof, light) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = rgba(col);
    // raised floor + posts
    for (const px of [-100, -35, 35, 100]) ctx.fillRect(px - 4, -120, 8, 120);
    ctx.fillRect(-112, -30, 224, 8);
    // roof: thatch, gabled, ragged lower edge
    const r = rng(4411);
    ctx.fillStyle = rgba(roof); ctx.beginPath(); ctx.moveTo(-150, -110);
    for (let k = 0; k <= 20; k++) ctx.lineTo(-150 + k * 15, -110 + (r() * 10));
    ctx.lineTo(150, -110); ctx.lineTo(70, -175); ctx.lineTo(-70, -175); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba(light, 0.12); ctx.lineWidth = 1.5;
    for (let k = 0; k < 40; k++) { const t = r(); ctx.globalAlpha = 0.4 + r() * 0.6; ctx.beginPath(); ctx.moveTo(lerp(-70, 70, t), -175); ctx.lineTo(lerp(-150, 150, t) + (r() - 0.5) * 8, -104 + r() * 8); ctx.stroke(); } ctx.globalAlpha = 1;
    // dark interior under roof
    ctx.fillStyle = rgba(mix(col, [0, 0, 0], 0.5), 0.6); ctx.fillRect(-100, -108, 200, 78);
    ctx.restore();
  }
  KINDS.river = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, mood = p.mood || 'dim', P = pal(mood), narrow = !!p.narrow, seed = (shot.seed || 1) % 2;
      const S = lru('rv:' + mood + ':' + (narrow ? 1 : 0) + ':' + seed, () => genRiver(P, mood, narrow, seed + 1), 6);
      const u = clamp(lt / Math.max(shot.dur, 1)), zoom = p.zoom !== undefined ? p.zoom : 0.035;
      let fx = W * 0.5, fy = H * 0.5, z0 = 1;
      if (p.closer) { fx = W * 0.6; fy = H * 0.65; z0 = 1.4; }
      const z = z0 * (1 + zoom * u), drift = (narrow ? 0 : -lt * 2.5);
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-fx + drift, -fy);
      const hy = S.hy;
      // reflection with ripple strips
      const rh = H - hy + 40, sh = 4;
      for (let y = 0; y < rh; y += sh) {
        const f = y / rh, off = (Math.sin(y * 0.11 + lt * 1.4) * 3 + Math.sin(y * 0.037 - lt * 0.8) * 6) * (0.25 + f * 1.4);
        ctx.drawImage(S.R, 0, y / 2, S.R.width, sh / 2, -100 + off, hy + y, W + 200, sh + 1);
      }
      ctx.fillStyle = rgba(mix(P.sky, P.light, 0.5), 0.35); ctx.fillRect(-100, hy - 1, W + 200, 2);
      // current shimmer: streaks drifting downstream (to the left), perspective-scaled
      const r = rng(shot.seed + 9);
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = rgba(P.light);
      for (let i = 0; i < 220; i++) {
        const f = Math.pow(r(), 1.6), yy = hy + 3 + f * (H - hy), len = 6 + f * 70 + r() * 20, sp = (6 + r() * 10) * (0.3 + f * 1.5), ph = r() * TAU, w0 = r();
        let xx = ((w0 * (W + 300) - lt * sp) % (W + 300)); if (xx < 0) xx += W + 300; xx -= 150;
        if (narrow) { const half = lerp(60, 900, f); if (Math.abs(xx - W / 2) > half) continue; }
        const a = Math.pow(Math.max(0, Math.sin(lt * (0.5 + r()) + ph)), 3) * 0.3 * (0.4 + P.rays * 2);
        if (a < 0.01) continue; ctx.globalAlpha = a; ctx.fillRect(xx, yy, len, 1 + f * 2.5);
      }
      ctx.restore();
      // girl wading in the water
      if (p.figure) {
        const fh = narrow ? 120 : 92, wy = narrow ? H * 0.66 : H * 0.6;
        const gx = narrow ? lerp(W * 0.47, W * 0.53, u) : lerp(W * 0.3, W * 0.38, u);
        wadingGirl(ctx, gx, wy, fh, lt, narrow ? -1 : 1, mix(P.near, [0, 0, 0], 0.3), P.water, mix(P.light, P.fog, 0.2));
      }
      ctx.drawImage(S.N, -100, 0);
      if (!narrow && (p.shelter || p.boat)) {
        const col = mix(P.near, [0, 0, 0], 0.2), wood = mix(P.near, [120, 80, 50], 0.18);
        if (p.shelter) {
          // footpath from the shore up to the shelter
          const path = cached('nat:path:' + mood, () => { const c = mk(W, H), x = c.getContext('2d'); x.fillStyle = rgba(mix(P.near, P.light, 0.2));
            const B = (t, a, b, c2, d) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c2 + t ** 3 * d;
            for (let t = 0; t <= 1; t += 0.004) { const px = B(t, W * 0.73, W * 0.6, W * 0.58, W * 0.47), py = B(t, H * 0.64, H * 0.67, H * 0.78, H * 0.815), w = lerp(6, 16, t); x.globalAlpha = 0.05; x.beginPath(); x.ellipse(px, py, w * 1.6, w * 0.45, -0.25, 0, TAU); x.fill(); }
            return c; });
          ctx.drawImage(path, 0, 0);
          shelterShape(ctx, W * 0.77, H * 0.635, 1.1, col, mix(P.near, [110, 90, 50], 0.14), P.light);
        }
        if (p.boat) {
          ctx.save(); ctx.translate(W * 0.42, H * 0.81); ctx.scale(-1, 1); boatShape(ctx, 0, 0, 0.95, col, wood); ctx.restore();
          ctx.fillStyle = rgba(P.light, 0.14); ctx.fillRect(W * 0.31, H * 0.81 + 9, W * 0.08, 2);
        }
        if (p.men) {
          const rr = rng(902), n = 4;
          for (let k = 0; k < n; k++) {
            const t0 = 0.8 + k * 1.3, prog = clamp((lt - t0) / 16);
            const mx = lerp(W * 0.99 + k * 30, W * 0.87 - k * 46, ease(prog)), my = H * (0.645 + k * 0.016);
            const a = smooth(0, 0.18, prog);
            ctx.save(); ctx.globalAlpha = a;
            person(ctx, mx, my, 86 + rr() * 10, lt * TAU * 0.6 + k * 1.7, -1, mix(P.near, [0, 0, 0], 0.35), { hat: k % 2 === 0, carry: k === 1 });
            ctx.restore();
          }
        }
      }
      ctx.restore();
      if (mood === 'dawn' || mood === 'dim') drawMist(ctx, P, mood, lt, mood === 'dawn' ? 1 : 0.6, [H * 0.48, H * 0.58]);
    }
  };

  // ---------------- KINDS.canopyx ----------------
  const CX = { emergent: 0.17, canopyTop: 0.31, canopyBot: 0.5, under: 0.6, underBot: 0.78, floor: 0.86 };
  function genCanopyx() {
    return cached('nat:canopyx', () => {
      const c = mk(W, H), x = c.getContext('2d'), r = rng(2024);
      const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b1311'); bg.addColorStop(0.6, '#0a120f'); bg.addColorStop(1, '#060a08');
      x.fillStyle = bg; x.fillRect(0, 0, W, H);
      const rg = x.createRadialGradient(560, 300, 50, 560, 400, 900); rg.addColorStop(0, 'rgba(70,96,78,0.35)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = rg; x.fillRect(0, 0, W, H);
      const L = 120, R = 1080, fy = CX.floor * H;
      const cE = [64, 92, 70], cC = [38, 64, 46], cU = [28, 48, 36], cF = [20, 32, 25];
      // understory trees + palms
      for (let k = 0; k < 9; k++) {
        const tx = lerp(L, R, (k + r()) / 9), th = lerp(CX.under, CX.underBot - 0.04, r()) * H;
        x.strokeStyle = rgba(mix(cU, [0, 0, 0], 0.3)); x.lineWidth = 6; x.beginPath(); x.moveTo(tx, fy); x.lineTo(tx + (r() - 0.5) * 20, th); x.stroke();
        if (k % 3 === 0) for (let f = 0; f < 8; f++) frond(x, r, tx, th, 60 + r() * 30, -Math.PI / 2 + (f / 7 - 0.5) * 3.4, 0.9, 14, cU);
        else blobCluster(x, r, tx, th, 55, 26, cU, 0.18, true);
      }
      // canopy trunks + dense canopy band
      for (let k = 0; k < 7; k++) { const tx = lerp(L + 30, R - 30, (k + r()) / 7); trunk(x, r, tx, CX.canopyTop * H + 40, fy + 4, 20 + r() * 12, mix(cC, [0, 0, 0], 0.45), 0, true); }
      for (let k = 0; k < 70; k++) { const tx = lerp(L, R, r()), ty = lerp(CX.canopyTop + 0.04, CX.canopyBot - 0.04, r()) * H; blobCluster(x, r, tx, ty, 50 + r() * 50, 18, jit(cC, r, 0.15), 0.2, true); }
      // emergent trees
      for (const ex of [L + 170, L + 640, R - 90]) {
        const top = (CX.emergent + r() * 0.03) * H;
        trunk(x, r, ex, top + 30, fy + 4, 30, mix(cE, [0, 0, 0], 0.5), 0, true);
        for (let k = 0; k < 4; k++) blobCluster(x, r, ex + (k - 1.5) * 50, top + 10 + (k % 2) * 16, 70, 30, jit(cE, r, 0.1), 0.18, true);
      }
      // floor: ferns + litter
      x.fillStyle = rgba(cF); x.fillRect(L - 40, fy, R - L + 80, 6);
      for (let k = 0; k < 18; k++) { const bx = lerp(L, R, r()); for (let f = 0; f < 6; f++) frond(x, r, bx, fy, 30 + r() * 30, -Math.PI / 2 + (f / 5 - 0.5) * 2.6, 0.7, 10, mix(cF, cU, 0.5)); }
      // fade edges of the diagram into the background
      const eg = x.createLinearGradient(L - 60, 0, L + 80, 0); eg.addColorStop(0, '#0a120f'); eg.addColorStop(1, 'rgba(10,18,15,0)'); x.fillStyle = eg; x.fillRect(0, 0, L + 80, H);
      const eg2 = x.createLinearGradient(R - 80, 0, R + 60, 0); eg2.addColorStop(0, 'rgba(10,18,15,0)'); eg2.addColorStop(1, '#0a120f'); x.fillStyle = eg2; x.fillRect(R - 80, 0, W - R + 80, H);
      // ground line
      x.fillStyle = 'rgba(200,190,160,0.25)'; x.fillRect(L - 60, fy + 6, R - L + 120, 1.5);
      return c;
    });
  }
  // seat height through the shot (0..1 of H), slowing through layers
  function seatY(lt) {
    const keys = [[0, -0.12], [1.0, -0.1], [4.0, CX.emergent], [6.5, CX.canopyTop], [12, CX.canopyBot], [15, CX.under + 0.02], [18, CX.underBot], [20.5, CX.floor - 0.005]];
    if (lt <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (lt <= keys[i][0]) {
        const [t0, y0] = keys[i - 1], [t1, y1] = keys[i], u = (lt - t0) / (t1 - t0);
        // fast phase at the top, decelerating within layers
        const e = i <= 2 ? u * u * 0.4 + u * 0.6 : 1 - Math.pow(1 - u, 1.6);
        return lerp(y0, y1, e);
      }
    }
    return keys[keys.length - 1][1];
  }
  KINDS.canopyx = {
    draw(ctx, lt, shot, env) {
      const bg = genCanopyx(); ctx.drawImage(bg, 0, 0);
      const L = 120, R = 1080, sx = 600;
      // layer guides + labels
      const bands = [['EMERGENT', CX.emergent, CX.canopyTop], ['CANOPY', CX.canopyTop, CX.canopyBot], ['UNDERSTORY', CX.under, CX.underBot], ['FOREST FLOOR', CX.underBot + 0.03, CX.floor]];
      const ys = seatY(lt) * H, ga = appear(lt, 0.6, 1.0);
      ctx.save();
      for (const [name, a, b] of bands) {
        const y0 = a * H, inside = ys > y0 - 20 && ys < b * H + 10 ? 1 : 0;
        ctx.globalAlpha = ga * (0.55 + 0.45 * inside);
        ctx.fillStyle = 'rgba(200,196,170,0.22)';
        for (let xx = L - 60; xx < R + 60; xx += 14) ctx.fillRect(xx, y0, 7, 1);
        drawText(ctx, name, 64, y0 + 26, { size: 17, weight: 600, spacing: 4, color: inside ? AMBER : [168, 172, 156], shadow: false });
      }
      ctx.restore();
      // trajectory trail
      const st = clamp((lt - 1) / 2);
      ctx.save(); ctx.fillStyle = rgba(CREAM, 0.35);
      for (let yy = -20; yy < ys - 60; yy += 18) { const a = clamp((ys - 60 - yy) / 600); ctx.globalAlpha = 0.5 * (1 - a * 0.8) * st; ctx.beginPath(); ctx.arc(sx + Math.sin(yy * 0.01) * 6, yy, 2, 0, TAU); ctx.fill(); }
      ctx.restore();
      // leaves scattering when crossing the canopy / understory
      const r = rng(9091);
      ctx.save();
      for (let i = 0; i < 90; i++) {
        const band = i < 25 ? CX.emergent + 0.03 : i < 65 ? lerp(CX.canopyTop, CX.canopyBot, r()) : lerp(CX.under, CX.underBot, r());
        let tb = 0; for (let t = 0; t < 22; t += 0.1) { if (seatY(t) >= band) { tb = t; break; } }
        const age = lt - tb; if (age < 0) { r(); r(); r(); r(); continue; }
        const vx = (r() - 0.5) * 220, vy = -40 - r() * 60, sp = r() * TAU, sz = 6 + r() * 7;
        const px = sx + vx * (1 - Math.exp(-age * 1.5)) + Math.sin(age * 2 + sp) * 14, py = band * H + vy * (1 - Math.exp(-age * 2)) + age * 26;
        const a = clamp(1 - age / 6) * 0.85; if (a <= 0) continue;
        ctx.globalAlpha = a; ctx.fillStyle = i % 3 ? 'rgb(84,120,80)' : 'rgb(120,140,88)';
        ctx.beginPath(); leaf(ctx, px, py, sz, sz * 0.35, sp + age * 2); ctx.fill();
      }
      ctx.restore();
      // the seats
      const tumble = Math.sin(lt * 1.3) * 0.5 * Math.exp(-Math.max(0, lt - 4) * 0.25) + (lt > 18 ? -0.12 * smooth(18, 20.5, lt) : 0);
      ctx.save(); ctx.globalAlpha = smooth(0.6, 1.4, lt);
      seats(ctx, sx, ys, 0.32, tumble, [228, 220, 200], null);
      ctx.restore();
      // text on the right
      const lines = p => p.lines || [];
      let y = 430; const tx = 1240;
      for (const ln of lines(shot.p)) {
        const a = appear(lt, ln.at - shot.start, 0.6); const rise = (1 - easeOut(clamp((lt - (ln.at - shot.start)) / 0.7))) * 12;
        if (ln.style === 'kicker') {
          if (a > 0) { ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = rgba(AMBER, 0.9); ctx.fillRect(tx, y - 26 + rise, 40, 2); ctx.restore(); drawText(ctx, ln.text, tx, y + 20 + rise, { size: 26, weight: 600, spacing: 6, color: AMBER, alpha: a }); }
          y += 90;
        } else {
          const ws = wrapText(ctx, ln.text, 580, { size: 38 });
          for (const w of ws) { if (a > 0) drawText(ctx, w, tx, y + rise, { size: 38, weight: 400, color: CREAM, alpha: a }); y += 50; }
          y += 34;
        }
      }
    }
  };
})();
