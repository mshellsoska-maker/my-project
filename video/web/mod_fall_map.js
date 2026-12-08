// ===== mod_fall_map.js : KINDS.fall, KINDS.aerial, KINDS.map =====
// Top-down rainforest canopy (falling / aerial) and a dark documentary map of Peru.
(function () {
  'use strict';
  const TEX = 2048;            // canopy tile size (texture px == "world" px at zoom 1)

  // ---------------------------------------------------------------- canopy texture
  function crownSprite(r, base, seed) {
    const R = rng(seed), S = Math.ceil(r * 2.6), c = mk(S, S), x = c.getContext('2d'), cx = S / 2, cy = S / 2;
    // dark contact shadow around the crown (towards lower right, sun from upper left)
    let g = x.createRadialGradient(cx + r * 0.18, cy + r * 0.22, r * 0.3, cx + r * 0.18, cy + r * 0.22, r * 1.25);
    g.addColorStop(0, 'rgba(2,6,3,0.75)'); g.addColorStop(1, 'rgba(2,6,3,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    const n = 6 + (R() * 6 | 0);
    const blobs = [];
    for (let i = 0; i < n; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * r * 0.5; blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (0.36 + R() * 0.26)]); }
    blobs.sort((p, q) => (p[0] + p[1]) - (q[0] + q[1])).reverse(); // lit (upper-left) blobs on top
    for (const [bx, by, br] of blobs) {
      const v = 0.85 + R() * 0.3, col = [base[0] * v, base[1] * v, base[2] * v];
      const hl = mix(col, [215, 220, 170], 0.38), dk = mix(col, [4, 10, 6], 0.45);
      g = x.createRadialGradient(bx - br * 0.4, by - br * 0.45, br * 0.05, bx, by, br);
      g.addColorStop(0, rgba(hl)); g.addColorStop(0.4, rgba(col)); g.addColorStop(0.8, rgba(dk, 0.9)); g.addColorStop(1, rgba(dk, 0));
      x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, 6.283); x.fill();
    }
    // leaf-cluster speckle
    for (let i = 0; i < 70; i++) {
      const a = R() * 6.283, d = Math.sqrt(R()) * r * 0.85, px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
      const lit = (cx - px + cy - py) / (r * 1.4) + (R() - 0.5) * 0.8;
      x.fillStyle = lit > 0.15 ? rgba(mix(base, [220, 225, 175], 0.45), 0.35) : `rgba(4,10,6,${0.25 + R() * 0.25})`;
      x.beginPath(); x.arc(px, py, 1.5 + R() * 3.5, 0, 6.283); x.fill();
    }
    return c;
  }

  function canopyTexture() {
    return cached('fm:canopy', () => {
      const c = mk(TEX, TEX), x = c.getContext('2d'), R = rng(5081);
      x.fillStyle = '#08100a'; x.fillRect(0, 0, TEX, TEX);
      // wrap-aware draw helper
      const wrap = (r, f) => { for (const dx of [-TEX, 0, TEX]) for (const dy of [-TEX, 0, TEX]) f(dx, dy); };
      // low-frequency tonal patches
      for (let i = 0; i < 60; i++) {
        const px = R() * TEX, py = R() * TEX, pr = 120 + R() * 300, col = mix([14, 30, 16], [34, 46, 22], R());
        wrap(pr, (dx, dy) => {
          const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, pr);
          g.addColorStop(0, rgba(col, 0.6)); g.addColorStop(1, rgba(col, 0));
          x.fillStyle = g; x.fillRect(px + dx - pr, py + dy - pr, pr * 2, pr * 2);
        });
      }
      // sprites: moody, slightly desaturated rainforest greens + rare flowering crowns
      const greens = [[46, 74, 38], [38, 66, 40], [58, 82, 42], [34, 58, 34], [66, 88, 50], [50, 70, 48], [42, 78, 46], [72, 90, 44], [30, 52, 36], [56, 76, 56]];
      const flowers = [[150, 128, 60], [128, 92, 70], [120, 104, 122], [150, 140, 96]];
      const spr = [];
      greens.forEach((col, i) => { for (let k = 0; k < 3; k++) spr.push(crownSprite(48, col, 100 + i * 7 + k)); });
      const fspr = flowers.map((col, i) => crownSprite(48, col, 900 + i));
      // crowns: small understory first, emergents last
      const N = 7600;
      const list = [];
      for (let i = 0; i < N; i++) {
        const big = R() < 0.07;
        const r = big ? 34 + R() * 26 : 11 + Math.pow(R(), 1.6) * 24;
        list.push([R() * TEX, R() * TEX, r, R() < 0.012 ? fspr[R() * fspr.length | 0] : spr[R() * spr.length | 0], R() * 6.283]);
      }
      list.sort((a, b) => a[2] - b[2]);
      for (const [px, py, r, s] of list) {
        const sz = r * 2.6;
        wrap(r, (dx, dy) => {
          const X = px + dx, Y = py + dy;
          if (X + sz < 0 || Y + sz < 0 || X - sz > TEX || Y - sz > TEX) return;
          x.drawImage(s, X - sz / 2, Y - sz / 2, sz, sz);
        });
      }
      // grade: desaturate a touch, add contrast
      const o = mk(TEX, TEX), ox = o.getContext('2d');
      ox.filter = 'saturate(0.78) contrast(1.08) brightness(0.95)'; ox.drawImage(c, 0, 0); ox.filter = 'none';
      return o;
    });
  }

  // soft macro modulation (breaks the tile repetition; also cloud shadows)
  function macroTexture() {
    return cached('fm:macro', () => {
      const S = 512, c = mk(S, S), x = c.getContext('2d'), R = rng(7123);
      for (let i = 0; i < 46; i++) {
        const px = R() * S, py = R() * S, pr = 40 + R() * 110, dark = R() < 0.65;
        for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
          const g = x.createRadialGradient(px + dx, py + dy, 0, px + dx, py + dy, pr);
          const col = dark ? [0, 4, 2] : [150, 160, 120], a = dark ? 0.32 : 0.07;
          g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0));
          x.fillStyle = g; x.fillRect(px + dx - pr, py + dy - pr, pr * 2, pr * 2);
        }
      }
      return c;
    });
  }

  function cloudSprite(k) {
    return cached('fm:cloud' + k, () => {
      const S = 320, c = mk(S, S), x = c.getContext('2d'), R = rng(311 + k * 17);
      for (let i = 0; i < 70; i++) {
        const a = R() * 6.283, d = Math.pow(R(), 0.8) * S * 0.3, px = S / 2 + Math.cos(a) * d * 1.25, py = S / 2 + Math.sin(a) * d * 0.8, pr = 18 + R() * 52;
        const g = x.createRadialGradient(px, py, 0, px, py, pr);
        const v = 215 + R() * 30;
        g.addColorStop(0, `rgba(${v},${v + 3},${v + 2},0.07)`); g.addColorStop(1, `rgba(${v},${v},${v},0)`);
        x.fillStyle = g; x.beginPath(); x.arc(px, py, pr, 0, 6.283); x.fill();
      }
      return c;
    });
  }

  // a meandering river in world coordinates (non-tiled)
  function riverPath(seed) {
    return cached('fm:river' + seed, () => {
      const R = rng(seed), pts = [], ph1 = R() * 6, ph2 = R() * 6, ph3 = R() * 6;
      for (let y = -16000; y <= 16000; y += 40) {
        const x = 700 * Math.sin(y / 1900 + ph1) + 260 * Math.sin(y / 610 + ph2) + 90 * Math.sin(y / 230 + ph3);
        pts.push([x, y]);
      }
      return { pts };
    });
  }

  // Draw the canopy ground under the camera.  cam: {x,y (world center), z (scale), a (rotation)}
  // mip chain of the canopy tile (avoids shimmer when minified, and is faster)
  function canopyMip(L) {
    return cached('fm:canopy' + L, () => {
      if (L === 0) return canopyTexture();
      const src = canopyMip(L - 1), S = src.width / 2, c = mk(S, S), x = c.getContext('2d');
      x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, S, S); return c;
    });
  }
  // super-tile: 4x4 canopy tiles with the macro modulation baked in (period 8192 world px)
  function superMip(L) {
    return cached('fm:super' + L, () => {
      const base = canopyMip(L), b = base.width, S = b * 4, c = mk(S, S), x = c.getContext('2d');
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) x.drawImage(base, i * b, j * b);
      const mac = macroTexture(), m = S / 2;
      x.imageSmoothingQuality = 'high';
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) x.drawImage(mac, i * m, j * m, m, m);
      return c;
    });
  }
  function lowres(s) { return cached('fm:lr' + s, () => mk(Math.round(W * s), Math.round(H * s))); }

  // opt.res: resolution factor of the target context (for mip selection)
  function drawGround(ctx, cam, opt) {
    const es = cam.z * (opt.res || 1);
    const L = clamp(Math.floor(Math.log2(1 / es) + 0.5), 1, 3), tex = superMip(L), tl = 1 << L;
    const pat = cached('fm:pat' + L, () => ctx.createPattern(tex, 'repeat'));
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.rotate(cam.a); ctx.scale(cam.z, cam.z); ctx.translate(-cam.x, -cam.y);
    // covering rectangle in world coords
    const rad = Math.hypot(W, H) / 2 / cam.z + 4;
    const x0 = cam.x - rad, y0 = cam.y - rad;
    ctx.save(); ctx.scale(tl, tl);
    ctx.fillStyle = pat; ctx.fillRect(x0 / tl, y0 / tl, rad * 2 / tl, rad * 2 / tl);
    ctx.restore();
    if (opt.river !== false) {
      const rv = riverPath(opt.riverSeed || 11);
      const rx = opt.riverX || 0, ra = opt.riverA || 0;
      // visible y-range in river-local coordinates -> build only that part of the path
      const lx = cam.x - rx, ly = cam.y, cy = -Math.sin(ra) * lx + Math.cos(ra) * ly, cxl = Math.cos(ra) * lx + Math.sin(ra) * ly;
      const i0 = Math.max(0, Math.floor((cy - rad - 400 + 16000) / 40)), i1 = Math.min(rv.pts.length - 1, Math.ceil((cy + rad + 400 + 16000) / 40));
      if (i1 > i0 + 2 && Math.abs(cxl) < rad + 1200) {
        const P = rv.pts, ws = opt.riverW || 30;
        const band = (extra) => {
          const L = [], Rr = [];
          for (let i = Math.max(1, i0); i <= Math.min(P.length - 2, i1); i++) {
            const dx = P[i + 1][0] - P[i - 1][0], dy = P[i + 1][1] - P[i - 1][1], l = Math.hypot(dx, dy) || 1;
            const nx = -dy / l, ny = dx / l, w = ws * (1 + 0.35 * Math.sin(i * 0.06 + 1.3) + 0.15 * Math.sin(i * 0.23)) + extra;
            L.push([P[i][0] + nx * w, P[i][1] + ny * w]); Rr.push([P[i][0] - nx * w, P[i][1] - ny * w]);
          }
          const pp = new Path2D(); L.forEach((q, k) => k ? pp.lineTo(q[0], q[1]) : pp.moveTo(q[0], q[1]));
          for (let k = Rr.length - 1; k >= 0; k--) pp.lineTo(Rr[k][0], Rr[k][1]); pp.closePath(); return pp;
        };
        ctx.save(); ctx.translate(rx, 0); ctx.rotate(ra);
        ctx.fillStyle = 'rgba(3,8,5,0.3)'; ctx.fill(band(40));
        ctx.fillStyle = 'rgba(3,8,5,0.55)'; ctx.fill(band(14));
        ctx.fillStyle = opt.riverCol || 'rgb(96,82,58)'; ctx.fill(band(0));
        ctx.fillStyle = 'rgba(160,165,160,0.10)'; ctx.fill(band(-ws * 0.45));
        ctx.restore();
      }
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------- seat row silhouette (top-down)
  function seatSprite() {
    return cached('fm:seats', () => {
      const c = mk(360, 220), x = c.getContext('2d');
      const rr = (X, Y, w, h, r) => { x.beginPath(); x.roundRect(X, Y, w, h, r); };
      x.translate(180, 110);
      // soft dark halo so it reads against the canopy
      const g = x.createRadialGradient(0, 0, 20, 0, 0, 108);
      g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(-180, -110, 360, 220);
      // floor rail / frame
      x.fillStyle = '#0b0c0e'; rr(-128, 30, 256, 12, 4); x.fill(); rr(-128, -18, 256, 8, 3); x.fill();
      for (let i = 0; i < 3; i++) {
        const sx = -120 + i * 82;
        // seat cushion
        x.fillStyle = '#121419'; rr(sx + 6, -34, 70, 76, 12); x.fill();
        x.fillStyle = 'rgba(70,78,92,0.14)'; rr(sx + 12, -26, 58, 30, 9); x.fill();
        // backrest (seen from above: thick top edge)
        x.fillStyle = '#0d0f13'; rr(sx + 2, -58, 78, 30, 10); x.fill();
        x.strokeStyle = 'rgba(190,190,175,0.22)'; x.lineWidth = 2; rr(sx + 2, -58, 78, 30, 10); x.stroke();
        // headrest cover
        x.fillStyle = 'rgba(120,124,128,0.18)'; rr(sx + 18, -55, 46, 10, 4); x.fill();
        // lap belt hint
        x.strokeStyle = 'rgba(150,150,140,0.28)'; x.lineWidth = 3; x.beginPath(); x.moveTo(sx + 12, 14); x.lineTo(sx + 70, 14); x.stroke();
      }
      // armrests
      x.fillStyle = '#08090b';
      for (let i = 0; i < 4; i++) { rr(-124 + i * 82, -40, 9, 84, 4); x.fill(); }
      x.strokeStyle = 'rgba(200,196,180,0.14)'; x.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) { rr(-124 + i * 82, -40, 9, 84, 4); x.stroke(); }
      return c;
    });
  }

  // ---------------------------------------------------------------- KINDS.fall
  KINDS.fall = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, dur = Math.max(shot.dur, 0.1), u = clamp(lt / dur, -0.2, 1.2);
      const z0 = p.z0 || 0.4, z1 = p.z1 || 0.8, spin = p.spin === undefined ? 0.4 : p.spin, dark = p.dark || 0;
      const z = z0 * Math.pow(z1 / z0, u);
      const R0 = rng(shot.seed);
      const a0 = R0() * 6.283;
      // spin: slightly accelerating with tumble wobble
      const ang = a0 + spin * lt + 0.06 * Math.sin(lt * 1.7) + 0.03 * Math.sin(lt * 4.3);
      const shakeAmp = 2 + 6 * clamp(z - 0.4);
      const sx = shakeAmp * (Math.sin(lt * 23.1) * 0.6 + Math.sin(lt * 37.7) * 0.4), sy = shakeAmp * (Math.sin(lt * 19.3) * 0.6 + Math.cos(lt * 31.9) * 0.4);
      const cam = { x: 3000 + R0() * 4000 + lt * 30, y: 2000 + R0() * 4000 + lt * 18, z, a: ang };
      const RS_ = 0.42, lb = lowres(RS_), lx = lb.getContext('2d'), mainCtx = ctx;
      lx.setTransform(RS_, 0, 0, RS_, 0, 0); lx.globalAlpha = 1; lx.globalCompositeOperation = 'source-over';
      ctx = lx;
      ctx.save(); ctx.translate(sx, sy);
      drawGround(ctx, cam, { res: RS_, riverSeed: 11 + (shot.seed % 5), riverX: cam.x + (R0() < .5 ? -1 : 1) * (900 + R0() * 500), riverA: (R0() - .5) * 0.6 });
      // zoom-blur echo: a slightly larger faint copy suggests rushing descent
      ctx.restore();
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.2 + 0.15 * clamp(z - 0.6);
      { const ew = lb.width * 1.04, eh = lb.height * 1.04; ctx.drawImage(lb, (lb.width - ew) / 2, (lb.height - eh) / 2, ew, eh); }
      ctx.restore();

      // altitude haze (more when higher)
      const high = clamp((1.0 - z) / 0.7);
      ctx.fillStyle = `rgba(150,164,160,${0.05 + 0.2 * high})`; ctx.fillRect(0, 0, W, H);
      // cool / desaturated grade
      ctx.fillStyle = `rgba(20,34,40,${0.1 + dark * 0.2})`; ctx.fillRect(0, 0, W, H);

      // a soft break of light drifting across the canopy
      {
        const lx0 = W / 2 + Math.cos(ang * 0.8 + 2) * 520, ly0 = H / 2 + Math.sin(ang * 0.8 + 2) * 300;
        const g = ctx.createRadialGradient(lx0, ly0, 0, lx0, ly0, 760);
        g.addColorStop(0, `rgba(120,112,80,${0.22 * (1 - dark)})`); g.addColorStop(1, 'rgba(120,112,80,0)');
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
      }
      // cloud / mist wisps rushing outward (3D, camera descending)
      const nW = 14, cloudy = 0.35 + 0.65 * high;
      const RW = rng(shot.seed + 9);
      const wisps = [];
      for (let i = 0; i < nW; i++) {
        const th = RW() * 6.283, rho = 0.25 + RW() * 0.6, ph = RW(), kind = RW() * 4 | 0, sz = 0.6 + RW() * 0.9, rate = 0.13 + RW() * 0.06;
        const d = 1 - ((ph + lt * rate * (0.6 + 0.8 * z)) % 1); // 1 (far) -> 0 (passing camera)
        wisps.push({ th, rho, d, kind, sz });
      }
      wisps.sort((a, b) => b.d - a.d);
      const drawWisp = w => {
        const d = Math.max(w.d, 0.02);
        const a = smooth(1, 0.5, w.d) * smooth(0.14, 0.42, w.d) * cloudy;
        if (a <= 0.02) return;
        if (a <= 0.01) return;
        const th = w.th + ang, r = w.rho * 560 / d, s = w.sz * 340 / d;
        const X = W / 2 + Math.cos(th) * r, Y = H / 2 + Math.sin(th) * r;
        if (X + s < 0 || X - s > W || Y + s < 0 || Y - s > H) return;
        ctx.save(); ctx.globalAlpha = a * 0.75; ctx.translate(X, Y); ctx.rotate(th);
        ctx.drawImage(cloudSprite(w.kind), -s * 0.75, -s * 0.5, s * 1.5, s);
        ctx.restore();
      };
      for (const w of wisps) drawWisp(w);
      // cinematic vignette + darken
      const vg = cached('fm:vg', () => {
        const c = mk(W / 2, H / 2), x = c.getContext('2d'), g = x.createRadialGradient(W / 4, H / 4, H * 0.1, W / 4, H / 4, H * 0.5);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, 'rgba(2,6,8,0.25)'); g.addColorStop(1, 'rgba(2,6,8,0.85)');
        x.fillStyle = g; x.fillRect(0, 0, W, H); return c;
      });
      ctx.drawImage(vg, 0, 0, W, H);
      if (dark > 0) { ctx.fillStyle = `rgba(0,0,0,${dark * 0.6})`; ctx.fillRect(0, 0, W, H); }
      ctx = mainCtx; ctx.imageSmoothingQuality = 'low'; ctx.drawImage(lb, 0, 0, W, H);

      // wind streaks radiating outward
      const RS = rng(shot.seed + 21);
      ctx.save(); ctx.lineCap = 'round';
      for (let i = 0; i < 70; i++) {
        const th = RS() * 6.283 + ang * 0.9, ph = RS(), sp = 0.7 + RS() * 0.8;
        const q = (ph + lt * sp) % 1, r0 = 140 + q * q * 1100, len = 30 + q * 260;
        const al = Math.sin(q * Math.PI) * (0.05 + 0.07 * clamp(z - 0.3)) * (0.6 + RS() * 0.8);
        ctx.strokeStyle = `rgba(225,232,228,${al})`; ctx.lineWidth = 0.8 + q * 2.2;
        ctx.beginPath(); ctx.moveTo(W / 2 + Math.cos(th) * r0, H / 2 + Math.sin(th) * r0);
        ctx.lineTo(W / 2 + Math.cos(th) * (r0 + len), H / 2 + Math.sin(th) * (r0 + len)); ctx.stroke();
      }
      ctx.restore();

      // the row of seats, wobbling at center
      const seat = seatSprite();
      const sScale = 0.78 + 0.06 * Math.sin(lt * 0.9);
      const wob = 0.35 * Math.sin(lt * 1.25 + 1) + 0.18 * Math.sin(lt * 2.9) + spin * 0.25 * lt;
      ctx.save();
      ctx.translate(W / 2 + 26 * Math.sin(lt * 0.71) + sx * 0.5, H / 2 + 18 * Math.sin(lt * 0.93 + 2) + sy * 0.5);
      ctx.rotate(wob); ctx.scale(sScale, sScale * (0.86 + 0.14 * Math.cos(lt * 1.6)));
      ctx.globalAlpha = 0.96;
      ctx.drawImage(seat, -180, -110);
      ctx.restore();

    }
  };

  // ---------------------------------------------------------------- airplane top-down
  function planeSprite(shadow) {
    return cached('fm:plane' + (shadow ? 's' : ''), () => {
      const c = mk(320, 320), x = c.getContext('2d');
      x.translate(160, 160);
      if (shadow) x.filter = 'blur(5px)';
      const body = shadow ? 'rgba(0,0,0,1)' : '#b9bbb6', dark = shadow ? 'rgba(0,0,0,1)' : '#7d817f';
      // nose points to +x
      x.fillStyle = body;
      // wings
      x.beginPath(); x.moveTo(18, -6); x.lineTo(6, -130); x.lineTo(-10, -130); x.lineTo(-16, -6); x.lineTo(-16, 6); x.lineTo(-10, 130); x.lineTo(6, 130); x.lineTo(18, 6); x.closePath(); x.fill();
      // tailplane
      x.beginPath(); x.moveTo(-88, -4); x.lineTo(-100, -44); x.lineTo(-110, -44); x.lineTo(-108, 0); x.lineTo(-110, 44); x.lineTo(-100, 44); x.lineTo(-88, 4); x.closePath(); x.fill();
      // fuselage
      x.beginPath(); x.ellipse(-10, 0, 104, 11, 0, 0, 6.283); x.fill();
      // engine nacelles
      x.fillStyle = dark;
      for (const s of [-1, 1]) { x.beginPath(); x.ellipse(14, s * 46, 24, 7, 0, 0, 6.283); x.fill(); }
      if (!shadow) {
        x.fillStyle = 'rgba(40,46,50,0.85)'; x.beginPath(); x.ellipse(78, 0, 10, 6, 0, 0, 6.283); x.fill(); // cockpit
        x.fillStyle = 'rgba(220,222,215,0.6)'; x.fillRect(-90, -2, 150, 3); // highlight
        x.strokeStyle = 'rgba(210,210,200,0.18)'; x.lineWidth = 1;
        for (const s of [-1, 1]) { x.beginPath(); x.arc(40, s * 46, 20, 0, 6.283); x.stroke(); } // prop discs
      }
      return c;
    });
  }

  // ---------------------------------------------------------------- KINDS.aerial
  KINDS.aerial = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, dur = Math.max(shot.dur, 0.1), R0 = rng(shot.seed);
      const cam = { x: 5000 + R0() * 3000 + lt * 9, y: 3000 + R0() * 3000 + lt * 5, z: 0.5 + 0.012 * lt, a: 0.35 + R0() * 0.4 + 0.004 * lt };
      const RS_ = 0.5, lb = lowres(RS_), lx = lb.getContext('2d'), mainCtx = ctx;
      lx.setTransform(RS_, 0, 0, RS_, 0, 0); lx.globalAlpha = 1;
      ctx = lx;
      drawGround(ctx, cam, { res: RS_, riverSeed: 21, riverX: cam.x + 1100, riverA: 0.3, riverW: 34, riverCol: 'rgb(108,92,66)' });
      // overcast gray-green grade
      const away = !!p.planeAway;
      ctx.fillStyle = 'rgba(130,142,136,0.30)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(16,26,26,0.12)'; ctx.fillRect(0, 0, W, H);

      // low drifting cloud wisps
      const RW = rng(shot.seed + 5);
      for (let i = 0; i < 9; i++) {
        const k = RW() * 4 | 0, s = 700 + RW() * 700, y = RW() * H, sp = 18 + RW() * 22;
        const xx = ((RW() * (W + s * 2) + lt * sp) % (W + s * 2)) - s;
        ctx.globalAlpha = 0.18 + RW() * 0.2;
        ctx.drawImage(cloudSprite(k), xx - s / 2, y - s * 0.35, s, s * 0.7);
      }
      ctx.globalAlpha = 1;
      const vg = cached('fm:vg2', () => {
        const c = mk(W / 2, H / 2), x = c.getContext('2d'), g = x.createRadialGradient(W / 4, H / 4, H * 0.15, W / 4, H / 4, H * 0.53);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(4,8,8,0.7)');
        x.fillStyle = g; x.fillRect(0, 0, W, H); return c;
      });
      ctx.drawImage(vg, 0, 0, W, H);
      ctx = mainCtx; ctx.imageSmoothingQuality = 'low'; ctx.drawImage(lb, 0, 0, W, H);

      if (p.plane) {
        let px, py, sc, al, heading;
        if (!away) {
          const t = (lt + 0.3) / (dur + 0.6);
          px = lerp(-260, W + 260, t); py = lerp(H * 0.78, H * 0.22, t) + 30 * Math.sin(t * 3);
          heading = Math.atan2(-(H * 0.56), W + 520); sc = 0.5; al = 1;
        } else {
          const t = clamp(lt / dur);
          const e = easeIn(t * 0.9) * 0.35 + t * 0.65;
          px = lerp(W * 0.42, W * 0.74, e); py = lerp(H * 0.62, H * 0.18, e);
          heading = Math.atan2(-(H * 0.44), W * 0.32); sc = lerp(0.5, 0.1, e); al = 1 - smooth(0.25, 1, t);
        }
        // shadow on the canopy, offset by the sun direction (larger offset = higher)
        const off = away ? 1 + clamp(lt / dur) * 0.6 : 1;
        ctx.save(); ctx.globalAlpha = 0.42 * al;
        ctx.translate(px + 150 * off * sc / 0.6, py + 95 * off * sc / 0.6); ctx.rotate(heading); ctx.scale(sc * 0.96, sc * 0.96);
        ctx.drawImage(planeSprite(true), -160, -160); ctx.restore();
        ctx.save(); ctx.globalAlpha = 0.95 * al;
        ctx.translate(px, py); ctx.rotate(heading); ctx.scale(sc, sc);
        ctx.drawImage(planeSprite(false), -160, -160); ctx.restore();
        // haze between camera and the distant plane
        if (away) { ctx.fillStyle = `rgba(150,160,155,${0.12 * clamp(lt / dur)})`; ctx.fillRect(0, 0, W, H); }
      }
    }
  };

  // ---------------------------------------------------------------- KINDS.map
  const SA_IDS = ['032', '068', '076', '152', '170', '218', '328', '600', '604', '740', '858', '862', '591', '188'];
  const BASE_K = 1000;
  function mapData() {
    return cached('fm:mapdata', () => {
      const proj = d3.geoMercator().scale(BASE_K).translate([0, 0]);
      const path = d3.geoPath(proj);
      const all = topojson.feature(ATLAS, ATLAS.objects.countries).features;
      const feats = all.filter(f => SA_IDS.includes(f.id));
      const land = new Path2D(), others = new Path2D();
      let peru = null;
      for (const f of feats) {
        const d = path(f); if (!d) continue;
        land.addPath(new Path2D(d));
        if (f.id === '604') peru = new Path2D(d); else others.addPath(new Path2D(d));
      }
      // borders between countries (shared arcs only) for crisp lines
      const geoms = { type: 'GeometryCollection', geometries: ATLAS.objects.countries.geometries.filter(g => SA_IDS.includes(g.id)) };
      const borders = new Path2D(path(topojson.mesh(ATLAS, geoms, (a, b) => a !== b)) || '');
      const grat = new Path2D(path(d3.geoGraticule().extent([[-100, -40], [-50, 15]]).step([2, 2])()) || '');
      return { proj, land, others, peru, borders, grat };
    });
  }

  function drawMarker(ctx, X, Y, m, a, lt0) {
    const col = m.red ? RED : m.accent ? AMBER : CREAM;
    const pop = easeOut(clamp(lt0 / 0.5)), over = 1 + 0.35 * Math.sin(clamp(lt0 / 0.5) * Math.PI);
    ctx.save(); ctx.globalAlpha = a;
    // pulsing rings
    for (let k = 0; k < 2; k++) {
      const q = ((lt0 + k * 1.1) / 2.2) % 1;
      if (lt0 + k * 1.1 < 0) continue;
      ctx.strokeStyle = rgba(col, 0.55 * (1 - q) * a); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X, Y, 8 + q * 34, 0, 6.283); ctx.stroke();
    }
    const g = ctx.createRadialGradient(X, Y, 0, X, Y, 26);
    g.addColorStop(0, rgba(col, 0.35)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, 26, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(6,8,10,0.9)'; ctx.beginPath(); ctx.arc(X, Y, 9 * pop * over, 0, 6.283); ctx.fill();
    ctx.fillStyle = rgba(col); ctx.beginPath(); ctx.arc(X, Y, 6 * pop * over, 0, 6.283); ctx.fill();
    // label
    const la = clamp((lt0 - 0.15) / 0.5), slide = (1 - easeOut(la)) * 12;
    if (la > 0) {
      drawText(ctx, m.label, X + 22 + slide, Y + 10, { size: 32, weight: 600, color: m.red ? mix(RED, CREAM, 0.25) : CREAM, alpha: la, shadowBlur: 12 });
      if (m.sub) drawText(ctx, m.sub, X + 23 + slide, Y + 40, { size: 20, weight: 400, color: m.accent ? mix(AMBER, CREAM, 0.3) : [190, 184, 170], alpha: la * clamp((lt0 - 0.4) / 0.5), spacing: 0.5, shadowBlur: 10 });
    }
    ctx.restore();
  }

  KINDS.map = {
    draw(ctx, lt, shot, env) {
      const p = shot.p, md = mapData();
      const v0 = p.view || [-82, -19, -68, 0], v1 = p.to || v0;
      const e = ease(clamp((lt - 0.2) / 3.2));
      const v = [0, 1, 2, 3].map(i => lerp(v0[i], v1[i], e));
      // fit (equivalent to fitExtent on a MultiPoint of the bbox corners)
      const A = md.proj([v[0], v[3]]), B = md.proj([v[2], v[1]]);
      const pad = 90, drift = 1 + 0.006 * lt;
      const f = Math.min((W - 2 * pad) / (B[0] - A[0]), (H - 2 * pad) / (B[1] - A[1])) * drift;
      const cx = (A[0] + B[0]) / 2, cy = (A[1] + B[1]) / 2;
      const tx = W / 2 - f * cx + 6 * Math.sin(lt * 0.21), ty = H / 2 - f * cy + 4 * Math.sin(lt * 0.17);
      const P = ll => { const q = md.proj(ll); return [q[0] * f + tx, q[1] * f + ty]; };
      const pxPerDeg = f * BASE_K * Math.PI / 180;

      // ocean
      const og = cached('fm:ocean', () => {
        const c = mk(W, H), x = c.getContext('2d'), g = x.createRadialGradient(W * 0.45, H * 0.45, 100, W * 0.5, H * 0.5, W * 0.8);
        g.addColorStop(0, '#0f171c'); g.addColorStop(1, '#05080b'); x.fillStyle = g; x.fillRect(0, 0, W, H); return c;
      });
      ctx.drawImage(og, 0, 0);
      ctx.save(); ctx.setTransform(f, 0, 0, f, tx, ty);
      ctx.strokeStyle = 'rgba(140,170,180,0.07)'; ctx.lineWidth = 1 / f; ctx.stroke(md.grat);
      // land
      ctx.fillStyle = '#151a1b'; ctx.fill(md.others);
      ctx.fillStyle = '#232a27'; ctx.fill(md.peru);
      ctx.restore();
      // tint the Amazon side green (gradient perpendicular to the Andes), clipped to land
      ctx.save(); ctx.setTransform(f, 0, 0, f, tx, ty); ctx.clip(md.land); ctx.setTransform(1, 0, 0, 1, 0, 0);
      const g0 = P([-76.2, -10.6]), g1 = P([-74.4, -9.0]);
      const lg = ctx.createLinearGradient(g0[0], g0[1], g1[0], g1[1]);
      lg.addColorStop(0, 'rgba(70,110,70,0)'); lg.addColorStop(1, 'rgba(70,110,70,0.13)');
      ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
      // faint organic texture on land (the canopy tile, heavily dimmed)
      { const tp = cached('fm:mappat', () => ctx.createPattern(superMip(3), 'repeat'));
        ctx.save(); ctx.globalAlpha = 0.07; ctx.translate(tx * 0.3, ty * 0.3); ctx.scale(0.9, 0.9); ctx.fillStyle = tp; ctx.fillRect(-tx * 0.4, -ty * 0.4, W / 0.85, H / 0.85); ctx.restore(); }
      const ag0 = P([-77.6, -11.6]), ag1 = P([-76.6, -10.7]);
      const lg2 = ctx.createLinearGradient(ag0[0], ag0[1], ag1[0], ag1[1]);
      lg2.addColorStop(0, 'rgba(150,120,80,0.07)'); lg2.addColorStop(1, 'rgba(150,120,80,0)');
      ctx.fillStyle = lg2; ctx.fillRect(0, 0, W, H);
      ctx.restore();
      // borders & coastlines
      ctx.save(); ctx.setTransform(f, 0, 0, f, tx, ty); ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(150,160,155,0.22)'; ctx.lineWidth = 1 / f; ctx.stroke(md.land);
      ctx.strokeStyle = 'rgba(150,160,155,0.3)'; ctx.lineWidth = 1 / f; ctx.stroke(md.borders);
      ctx.strokeStyle = rgba(AMBER, 0.08); ctx.lineWidth = 7 / f; ctx.stroke(md.peru);
      ctx.strokeStyle = rgba(AMBER, 0.55); ctx.lineWidth = 1.4 / f; ctx.stroke(md.peru);
      ctx.restore();

      // big faint country names
      const names = [['PERU', [-74.4, -14.4], 64, 0.16], ['BRAZIL', [-66.5, -8.5], 52, 0.09], ['ECUADOR', [-78.3, -1.6], 40, 0.09],
      ['COLOMBIA', [-73.2, 2.6], 40, 0.09], ['BOLIVIA', [-65.5, -16.2], 44, 0.09], ['CHILE', [-69.4, -21.0], 40, 0.09]];
      const sz = clamp(pxPerDeg / 80, 0.75, 1.25);
      for (const [n, ll, s, al] of names) {
        const q = P(ll); if (q[0] < -600 || q[0] > W + 600 || q[1] < -100 || q[1] > H + 100) continue;
        const o = { size: s * sz, weight: 600, spacing: 22 * sz }, hw = measure(ctx, n, o) / 2;
        const fit = clamp((Math.min(q[0] - hw, W - q[0] - hw, q[1] - o.size, H - q[1]) + 10) / 80);
        if (fit > 0) drawText(ctx, n, q[0], q[1], { ...o, align: 'center', color: CREAM, alpha: al * fit, shadow: false });
      }
      // ocean, Andes, Amazon basin
      { const q = P([-78.9, -11.0]), o = { size: 24, italic: true, weight: 400, spacing: 9 }, w = measure(ctx, 'PACIFIC OCEAN', o);
        const fit = clamp((q[0] - w - 40) / 120);
        if (fit > 0) drawText(ctx, 'PACIFIC OCEAN', q[0], q[1], { ...o, align: 'right', color: [150, 175, 185], alpha: 0.4 * fit, shadow: false }); }
      {
        const a0 = P([-78.6, -7.6]), a1 = P([-76.4, -10.4]), q = P([-77.75, -8.75]);
        ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(Math.atan2(a1[1] - a0[1], a1[0] - a0[0]));
        drawText(ctx, 'A N D E S', 0, 0, { size: 22 * sz, italic: true, weight: 400, spacing: 14 * sz, align: 'center', color: [205, 185, 150], alpha: 0.28, shadow: false });
        ctx.restore();
      }
      { const q = P([-71.6, -5.6]); drawText(ctx, 'AMAZON BASIN', q[0], q[1], { size: 24 * sz, italic: true, weight: 400, spacing: 12 * sz, align: 'center', color: [150, 190, 150], alpha: 0.3, shadow: false }); }

      // annotations
      for (const l of p.labels || []) {
        const a = appear(lt, (l.at || 0) - shot.start, 0.7); if (a <= 0) continue;
        const q = P(l.ll);
        drawText(ctx, l.text, q[0], q[1], { size: 22, italic: true, weight: 400, color: [200, 205, 190], alpha: a * 0.8, shadowBlur: 10 });
      }

      // routes
      for (const r of p.routes || []) {
        const at = (r.at || 0) - shot.start, d = r.dur || 3;
        const pr = at <= 0 && (r.at || 0) <= shot.start ? 1 : ease(clamp((lt - at) / d));
        if (pr <= 0) continue;
        const a = P(r.from), b = P(r.to), dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        let nx = -dy / len, ny = dx / len; if (ny > 0) { nx = -nx; ny = -ny; }
        const bulge = 0.16 * len, c = [(a[0] + b[0]) / 2 + nx * bulge, (a[1] + b[1]) / 2 + ny * bulge];
        const Q = t => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
        const n = 80, pts = []; for (let i = 0; i <= n; i++) pts.push(Q(pr * i / n));
        ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        const line = () => { ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke(); };
        if (r.dash) ctx.setLineDash([12, 10]);
        ctx.strokeStyle = rgba(AMBER, 0.14); ctx.lineWidth = 10; line();
        ctx.strokeStyle = rgba(AMBER, 0.95); ctx.lineWidth = 3; line();
        ctx.setLineDash([]);
        if (pr < 1 || lt - at - d < 0.8) {
          const h = pts[pts.length - 1], ha = pr < 1 ? 1 : clamp(1 - (lt - at - d) / 0.8);
          const g = ctx.createRadialGradient(h[0], h[1], 0, h[0], h[1], 30);
          g.addColorStop(0, `rgba(255,236,200,${0.95 * ha})`); g.addColorStop(0.25, rgba(AMBER, 0.6 * ha)); g.addColorStop(1, rgba(AMBER, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(h[0], h[1], 30, 0, 6.283); ctx.fill();
        }
        if (r.label) {
          const la = clamp((pr - 0.45) / 0.3); const m = Q(0.5);
          if (la > 0) drawText(ctx, r.label, m[0] + nx * 26, m[1] + ny * 26, { size: 22, weight: 600, spacing: 2, align: nx < 0 ? 'right' : 'left', color: mix(AMBER, CREAM, 0.2), alpha: la, shadowBlur: 10 });
        }
        ctx.restore();
      }

      // markers
      for (const m of p.markers || []) {
        const at = (m.at || 0) - shot.start;
        const lt0 = at <= 0 ? lt + 10 : lt - at; if (lt0 < 0) continue;
        const q = P(m.ll); drawMarker(ctx, q[0], q[1], m, clamp(lt0 / 0.3), lt0);
      }

      if (p.note) drawText(ctx, p.note, W - 60, H - 46, { size: 18, italic: true, weight: 400, align: 'right', color: [170, 170, 160], alpha: 0.6 * appear(lt, 0.8, 1), shadow: false });
    }
  };
})();
