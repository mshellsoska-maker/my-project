// ===== mod_info.js — typographic / infographic kinds =====
// card, quote, title, seats, plane, stream, timeline, book
(function () {
  const MUTED = [204, 196, 180];
  const INK = [10, 14, 20];             // blueprint navy-black
  const LINE = [214, 222, 226];         // blueprint cream-white
  const WATER = [150, 196, 212];

  // ---------------------------------------------------------------- text styles
  const ST = {
    huge: { font: 'serif', size: 300, weight: 400, lh: 0.86, color: CREAM },
    big: { font: 'serif', size: 120, weight: 400, lh: 1.04, color: CREAM },
    bigred: { font: 'serif', size: 120, weight: 400, lh: 1.04, color: RED },
    mid: { font: 'serif', size: 68, weight: 400, lh: 1.22, color: CREAM },
    small: { font: 'sans', size: 36, weight: 400, lh: 1.42, color: MUTED },
    smallred: { font: 'sans', size: 36, weight: 500, lh: 1.42, color: mix(RED, CREAM, 0.12) },
    kicker: { font: 'sans', size: 26, weight: 600, lh: 1.6, color: AMBER, spacing: 6, caps: true },
    item: { font: 'sans', size: 44, weight: 400, lh: 1.36, color: CREAM, bullet: AMBER },
    itemred: { font: 'sans', size: 44, weight: 500, lh: 1.36, color: mix(RED, CREAM, 0.3), bullet: RED },
  };
  const styleOf = n => ST[n] || ST.mid;
  const fo = (st, size) => ({ font: st.font, size: size || st.size, weight: st.weight, spacing: st.spacing || 0, italic: st.italic });

  function gapBetween(a, b) {
    const A = a.name, B = b.name;
    if (A === 'kicker' && B !== 'kicker') return a.rule ? 44 : 14;
    if (B === 'kicker') return A === 'huge' ? 4 : 30;
    if (A === 'huge' || B === 'huge') return 10;
    if (a.st.bullet && b.st.bullet) return 10;
    if ((B === 'small' || B === 'smallred') && (A === 'small' || A === 'smallred')) return 2;
    if (B === 'small' || B === 'smallred') return 14;
    if ((A === 'small' || A === 'smallred') && (B === 'mid' || B === 'big' || B === 'bigred')) return 40;
    return 22;
  }

  // lay out a stack of lines: returns {items,total,w}
  function layoutLines(ctx, lines, maxW, ruleOK = true) {
    const items = [];
    lines.forEach((ln, i) => {
      const name = ST[ln.style] ? ln.style : (ln.style ? 'mid' : 'mid');
      const st = styleOf(name), txt = st.caps ? ln.text.toUpperCase() : ln.text;
      const indent = st.bullet ? 58 : 0, mw = maxW - indent;
      let o = fo(st), rows = wrapText(ctx, txt, mw, o), guard = 0;
      while ((rows.some(r => measure(ctx, r, o) > mw) || rows.length > 3) && guard++ < 20) { o = { ...o, size: o.size * 0.92 }; rows = wrapText(ctx, txt, mw, o); }
      const rh = o.size * st.lh;
      const w = Math.max(...rows.map(r => measure(ctx, r, o))) + indent;
      items.push({ ln, name, st, o, rows, rh, h: rows.length * rh, indent, w });
    });
    items.forEach((it, i) => { it.rule = ruleOK && it.name === 'kicker' && i < items.length - 1 && items[i + 1].name !== 'kicker'; });
    let y = 0, w = 0;
    items.forEach((it, i) => { if (i > 0) { it.gap = gapBetween(items[i - 1], it); y += it.gap; } it.y = y; y += it.h; w = Math.max(w, it.w); });
    return { items, total: y, w };
  }

  // draw a laid-out stack. o: {x (centre x or left x), top, align:'center'|'left', at0 (time offset)}
  function drawLines(ctx, lt, L, o) {
    const center = o.align !== 'left';
    L.items.forEach((it, i) => {
      const at = it.ln.at - (o.t0 || 0);
      const a = appear(lt, at, 0.6); if (a <= 0) return;
      const rise = (1 - easeOut((lt - at) / 0.9)) * 16;
      const sz = it.o.size, cap = (it.st.font === 'serif' ? 0.335 : 0.36) * sz;
      it.rows.forEach((row, r) => {
        const by = o.top + it.y + r * it.rh + it.rh / 2 + cap + rise;
        if (center) {
          drawText(ctx, row, o.x + (it.o.spacing || 0) / 2, by, { ...it.o, align: 'center', color: it.st.color, alpha: a, shadowBlur: sz > 100 ? 30 : 16 });
        } else {
          if (it.st.bullet && r === 0) {
            ctx.save(); ctx.globalAlpha *= a; ctx.fillStyle = rgba(it.st.bullet, 0.95);
            const bw = 30 * easeOut((lt - at) / 0.6);
            ctx.fillRect(o.x, by - sz * 0.33, bw, 3); ctx.restore();
          }
          drawText(ctx, row, o.x + it.indent, by, { ...it.o, color: it.st.color, alpha: a, shadowBlur: 16 });
        }
      });
      if (it.rule) {
        const nx = L.items[i + 1], ry = o.top + nx.y - nx.gap / 2 + rise * 0.5;
        const rw = (center ? 72 : 96) * easeOut((lt - at - 0.15) / 0.9);
        ctx.save(); ctx.globalAlpha *= a * 0.85; ctx.fillStyle = rgba(AMBER);
        ctx.fillRect(center ? o.x - rw / 2 : o.x, ry - 1, rw, 2); ctx.restore();
      }
    });
  }

  function shade() {
    return cached('info:shade', () => {
      const c = mk(1600, 1000), x = c.getContext('2d');
      const g = x.createRadialGradient(800, 500, 40, 800, 500, 760);
      g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.6, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.setTransform(1, 0, 0, 0.62, 0, 190); x.fillStyle = g; x.fillRect(0, -400, 1600, 1800);
      return c;
    });
  }
  function drawShade(ctx, cx, cy, a = 1, sx = 1) {
    const s = shade(); ctx.save(); ctx.globalAlpha *= a; ctx.drawImage(s, cx - 800 * sx, cy - 500, 1600 * sx, 1000); ctx.restore();
  }

  function bgDraw(ctx, name, lt, dur) {
    drawBackdrop(ctx, name || 'dark', lt, dur);
  }

  // ---------------------------------------------------------------- card
  KINDS.card = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur;
      bgDraw(ctx, p.bg || 'dark', lt, dur);
      const T0 = shot.start;
      if (p.split) return drawSplit(ctx, lt, shot);
      const left = p.layout === 'left';
      const maxW = left ? 1240 : 1520;
      if (!shot.cache.L) shot.cache.L = layoutLines(ctx, (p.lines || []).map(l => ({ ...l })), maxW);
      const L = shot.cache.L;
      const drift = (lt / Math.max(dur, 1)) * 6;
      const top = H / 2 - L.total / 2 - drift + 6;
      if (left) {
        const x0 = 300;
        drawShade(ctx, x0 + L.w / 2, H / 2, 1, 0.9);
        // thin amber vertical hairline at the left of the list
        const a = appear(lt, (p.lines[0] ? p.lines[0].at - T0 : 0), 0.8);
        ctx.save(); ctx.globalAlpha = a * 0.35; ctx.fillStyle = rgba(AMBER);
        const hh = L.total * easeOut((lt - (p.lines[0].at - T0)) / 1.6);
        ctx.fillRect(x0 - 46, top, 1.5, hh); ctx.restore();
        drawLines(ctx, lt, L, { x: x0, top, align: 'left', t0: T0 });
      } else {
        drawShade(ctx, W / 2, H / 2, 1, Math.max(0.7, L.w / 1300));
        drawLines(ctx, lt, L, { x: W / 2, top, align: 'center', t0: T0 });
      }
    }
  };

  function drawSplit(ctx, lt, shot) {
    const sp = shot.p.split, T0 = shot.start, cx = W / 2, cy = H / 2;
    drawShade(ctx, cx, cy, 1, 1);
    const first = Math.min(...sp.map(s => s.at - T0));
    // divider
    const da = appear(lt, first - 0.2, 0.8), dh = 300 * easeOut((lt - first + 0.2) / 1.2);
    ctx.save(); ctx.globalAlpha = da * 0.7; ctx.fillStyle = rgba(AMBER); ctx.fillRect(cx - 1, cy - dh / 2 + 10, 2, dh); ctx.restore();
    const lastAt = Math.max(...sp.map(s => s.at - T0));
    sp.forEach((s, i) => {
      const at = s.at - T0, a = appear(lt, at, 0.6); if (a <= 0) return;
      const x = cx + (i === 0 ? -1 : 1) * 330;
      const rise = (1 - easeOut((lt - at) / 0.9)) * 16;
      const isLast = i === sp.length - 1;
      // the earlier option recedes once the later one arrives
      const dim = !isLast ? 1 - 0.45 * smooth(lastAt, lastAt + 1.0, lt) : 1;
      const col = isLast && sp.length > 1 ? mix(CREAM, AMBER, 0.55) : CREAM;
      let o = fo(ST.big, 150); o.spacing = 10;
      while (measure(ctx, s.text, o) > 560) o.size *= 0.92;
      drawText(ctx, s.text, x + 5, cy + 40 + rise, { ...o, align: 'center', color: col, alpha: a * dim, shadowBlur: 30 });
      if (s.sub) {
        const so = fo(ST.small); const rows = wrapText(ctx, s.sub, 560, so);
        rows.forEach((r, k) => drawText(ctx, r, x, cy + 112 + k * 48 + rise, { ...so, align: 'center', color: MUTED, alpha: a * dim * appear(lt, at + 0.3, 0.6) }));
      }
    });
  }

  // ---------------------------------------------------------------- quote
  KINDS.quote = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur;
      bgDraw(ctx, 'storm', lt, dur);
      drawShade(ctx, W / 2, H / 2, 1.2, 1.1);
      const rows = (p.text || '').split('\n');
      const a = appear(lt, 0.1, 0.9);
      const s = 1.035 - 0.035 * easeOut(lt / Math.max(dur, 1));
      let size = 96; const o = { font: 'serif', italic: true, size, weight: 400 };
      while (rows.some(r => measure(ctx, r, o) > 1560) && o.size > 40) o.size *= 0.94;
      size = o.size; const lh = size * 1.25, total = rows.length * lh;
      ctx.save(); ctx.translate(W / 2, H / 2 - 30); ctx.scale(s, s);
      rows.forEach((r, i) => {
        const ra = appear(lt, 0.1 + i * 0.35, 0.9);
        drawText(ctx, r, 0, -total / 2 + i * lh + lh / 2 + size * 0.3 + (1 - ra) * 10, { ...o, align: 'center', color: CREAM, alpha: ra * a, shadowBlur: 30 });
      });
      ctx.restore();
      const aa = appear(lt, 0.9, 0.8), y = H / 2 - 30 + total / 2 + 50;
      ctx.save(); ctx.globalAlpha = aa * 0.8; ctx.fillStyle = rgba(AMBER);
      const rw = 70 * easeOut((lt - 0.9) / 1);
      ctx.fillRect(W / 2 - rw / 2, y, rw, 2); ctx.restore();
      if (p.attrib) {
        const ko = { size: 24, weight: 600, spacing: 5 };
        let t = p.attrib.toUpperCase();
        drawText(ctx, t, W / 2 + 2.5, y + 56, { ...ko, align: 'center', color: AMBER, alpha: aa });
      }
    }
  };

  // ---------------------------------------------------------------- title
  KINDS.title = {
    draw(ctx, lt, shot) {
      const dur = shot.dur;
      bgDraw(ctx, 'storm', lt, dur);
      drawShade(ctx, W / 2, H / 2, 1.3, 1.2);
      const z = 1 + 0.03 * clamp(lt / Math.max(dur, 1));
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
      const txt = 'FLIGHT 508', sp0 = 40, sp = sp0 - 12 * easeOut(lt / 2.2);
      const o = { font: 'serif', size: 176, weight: 400, spacing: sp };
      const tw = measure(ctx, txt, o) - sp, x0 = W / 2 - tw / 2, by = H / 2 + 20;
      for (let i = 0; i < txt.length; i++) {
        const ch = txt[i]; if (ch === ' ') continue;
        const px = x0 + measure(ctx, txt.slice(0, i), o);
        const t0 = 0.25 + i * 0.09, a = ease(clamp((lt - t0) / 0.8));
        if (a <= 0) continue;
        drawText(ctx, ch, px, by + (1 - a) * 18, { ...o, spacing: 0, color: CREAM, alpha: a, shadowBlur: 34 });
      }
      // rule
      const rw = 620 * ease(clamp((lt - 0.8) / 1.0));
      ctx.fillStyle = rgba(AMBER, 0.9); ctx.fillRect(W / 2 - rw / 2, by + 52, rw, 2);
      // subtitle
      const sa = appear(lt, 1.35, 0.9);
      drawText(ctx, 'THE SOLE SURVIVOR', W / 2 + 7, by + 122 + (1 - sa) * 10, { size: 34, weight: 500, spacing: 14, align: 'center', color: MUTED, alpha: sa });
      ctx.restore();
    }
  };

  // ---------------------------------------------------------------- blueprint background
  function blueprintBG(key, opt = {}) {
    return cached('info:bp:' + key, () => {
      const c = mk(W, H), x = c.getContext('2d');
      const g = x.createRadialGradient(W / 2, H * 0.45, 60, W / 2, H / 2, W * 0.75);
      g.addColorStop(0, '#111a26'); g.addColorStop(1, '#05080d');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      if (opt.grid !== false) {
        x.lineWidth = 1;
        for (let i = 0; i <= W; i += 40) { x.strokeStyle = i % 200 === 0 ? 'rgba(150,180,210,0.075)' : 'rgba(150,180,210,0.032)'; x.beginPath(); x.moveTo(i + .5, 0); x.lineTo(i + .5, H); x.stroke(); }
        for (let j = 0; j <= H; j += 40) { x.strokeStyle = j % 200 === 0 ? 'rgba(150,180,210,0.075)' : 'rgba(150,180,210,0.032)'; x.beginPath(); x.moveTo(0, j + .5); x.lineTo(W, j + .5); x.stroke(); }
      }
      return c;
    });
  }

  // ---------------------------------------------------------------- seats
  // world coords: row r at x=(r-19)*PITCH, y: 0 = cabin centre; nose to the right (+x), starboard at the bottom
  const PITCH = 92, SW = 60, SH = 56;
  const YS = { A: -178, B: -114, D: 42, E: 106, F: 170 };
  const WALL_IN = 212, WALL_OUT = 230;
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function drawSeat(ctx, cx, cy, s, col, a, fill) {
    if (fill) { ctx.fillStyle = fill; rr(ctx, cx - SW / 2, cy - SH / 2, SW, SH, 8); ctx.fill(); }
    ctx.lineWidth = 1.5 / s; ctx.strokeStyle = rgba(col, a);
    rr(ctx, cx - SW / 2, cy - SH / 2, SW, SH, 8); ctx.stroke();
    rr(ctx, cx - SW / 2 - 4, cy - SH / 2 + 2, 14, SH - 4, 5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 14, cy - SH / 2 - 3); ctx.lineTo(cx + 22, cy - SH / 2 - 3); ctx.moveTo(cx - 14, cy + SH / 2 + 3); ctx.lineTo(cx + 22, cy + SH / 2 + 3); ctx.stroke();
  }

  KINDS.seats = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur, T0 = shot.start;
      ctx.drawImage(blueprintBG('seats'), 0, 0);
      const year = !!p.year;
      // camera
      let s, cx, cy;
      if (year) {
        const k = ease(clamp(lt / dur));
        s = 2.9 + 0.35 * k; cx = 30; cy = YS.F - 10;
      } else if (p.zoom) {
        const zd = Math.min(dur * 0.78, 3.6), k = ease(clamp((lt - 0.1) / zd));
        s = lerp(0.95, 1.9, k); cx = lerp(-60, 10, k); cy = lerp(0, 40, k);
      } else { s = 1.1; cx = 0; cy = 0; }
      const ox = W / 2, oy = year ? 400 : H / 2;
      const X = wx => ox + (wx - cx) * s, Y = wy => oy + (wy - cy) * s;
      const ghost = year ? 0.09 * (1 - 0.6 * smooth(0, dur * 0.6, lt)) : 1;

      ctx.save(); ctx.translate(ox, oy); ctx.scale(s, s); ctx.translate(-cx, -cy);
      const xmin = cx - ox / s - PITCH, xmax = cx + ox / s + PITCH;
      // fuselage walls
      ctx.lineWidth = 1.6 / s;
      ctx.strokeStyle = rgba(LINE, 0.55 * ghost);
      ctx.beginPath();
      for (const yy of [-WALL_OUT, -WALL_IN, WALL_IN, WALL_OUT]) { ctx.moveTo(xmin, yy); ctx.lineTo(xmax, yy); }
      ctx.stroke();
      // centreline
      ctx.setLineDash([24 / s, 10 / s, 4 / s, 10 / s]); ctx.strokeStyle = rgba(LINE, 0.12 * ghost);
      ctx.beginPath(); ctx.moveTo(xmin, -36); ctx.lineTo(xmax, -36); ctx.stroke(); ctx.setLineDash([]);
      // rows
      const r0 = Math.floor(19 + xmin / PITCH), r1 = Math.ceil(19 + xmax / PITCH);
      for (let r = r0; r <= r1; r++) {
        const rx = (r - 19) * PITCH;
        // windows
        ctx.strokeStyle = rgba(LINE, 0.35 * ghost); ctx.lineWidth = 1.2 / s;
        rr(ctx, rx - 12, -WALL_OUT + 4, 24, WALL_OUT - WALL_IN - 8, 4); ctx.stroke();
        if (!(r === 19 && !year)) { rr(ctx, rx - 12, WALL_IN + 4, 24, WALL_OUT - WALL_IN - 8, 4); ctx.stroke(); }
        // left side (top): faint rows of two
        for (const k of ['A', 'B']) drawSeat(ctx, rx, YS[k], s, LINE, 0.22 * ghost, null);
        for (const k of ['D', 'E', 'F']) {
          if (r === 19 && (k === 'F' || (k === 'E' && p.mother != null))) continue;
          drawSeat(ctx, rx, YS[k], s, LINE, 0.5 * ghost, null);
        }
      }
      // row 19 window (glows faintly)
      ctx.fillStyle = rgba(AMBER, 0.35); rr(ctx, -12, WALL_IN + 4, 24, WALL_OUT - WALL_IN - 8, 4); ctx.fill();
      ctx.strokeStyle = rgba(AMBER, 0.9); ctx.lineWidth = 1.4 / s; ctx.stroke();
      // mother seat 19E
      if (p.mother != null) {
        const ma = smooth(0, 1.2, lt - (p.mother - T0));
        ctx.save(); ctx.shadowColor = rgba(CREAM, 0.6 * ma); ctx.shadowBlur = 26 * ma;
        drawSeat(ctx, 0, YS.E, s, mix(LINE, CREAM, ma), 0.5 + 0.4 * ma, rgba(CREAM, 0.03 + 0.13 * ma));
        ctx.restore();
      }
      // Juliane 19F
      const ja = year ? appear(lt, 0.4, 1.4) : smooth(0, 1, lt - 0.2);
      const pulse = 0.85 + 0.15 * Math.sin(lt * 2.2);
      ctx.save(); ctx.shadowColor = rgba(AMBER, 0.85 * ja); ctx.shadowBlur = 40 * pulse * ja;
      drawSeat(ctx, 0, YS.F, s, mix(LINE, AMBER, ja), 0.55 + 0.45 * ja, rgba(AMBER, 0.08 + 0.5 * ja * pulse));
      ctx.restore();
      ctx.restore();

      // row numbers in the aisle (screen space)
      if (!year || true) {
        for (let r = r0; r <= r1; r++) {
          const sx = X((r - 19) * PITCH), sy = Y(-62);
          if (sx < -40 || sx > W + 40) continue;
          const hi = r === 19;
          const sz = Math.max(16, Math.min(34, 13 * s)) * (hi ? 1.25 : 1);
          drawText(ctx, String(r), sx, sy, { size: sz, weight: hi ? 600 : 500, align: 'center', color: hi ? AMBER : LINE, alpha: (hi ? 0.95 : 0.35) * (hi ? 1 : ghost), shadow: false });
        }
      }
      // FWD marker
      if (!year) {
        const fa = 0.45 * (1 - smooth(1.05, 1.35, s));
        if (fa > 0.01) drawText(ctx, 'FWD  →', W - 110, 96, { size: 22, weight: 600, spacing: 5, align: 'right', color: LINE, alpha: fa, shadow: false });
        if (fa > 0.01) drawText(ctx, 'CABIN · SCHEMATIC', 110, 96, { size: 22, weight: 600, spacing: 5, color: LINE, alpha: fa, shadow: false });
      }
      // labels
      if (!year) {
        const la = appear(lt, Math.min(0.9, dur * 0.3), 0.7);
        const fx = X(0), fy = Y(YS.F + SH / 2 + 4), ly = Y(WALL_OUT) + 62;
        ctx.save(); ctx.globalAlpha = la; ctx.strokeStyle = rgba(AMBER, 0.85); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, ly - 34); ctx.stroke();
        ctx.fillStyle = rgba(AMBER); ctx.beginPath(); ctx.arc(fx, fy, 3, 0, 7); ctx.fill(); ctx.restore();
        const lsz = Math.min(44, 22 + 10 * s);
        drawText(ctx, '19F — Juliane', fx, ly + 6, { font: 'serif', size: lsz, align: 'center', color: CREAM, alpha: la });
        if (p.mother != null) {
          const ma = appear(lt, p.mother - T0, 0.8);
          if (ma > 0) {
            const ex = X(0), ey = Y(YS.E - SH / 2 - 4), gx = X(PITCH / 2), ay = Y(-14);
            ctx.save(); ctx.globalAlpha = ma * 0.8; ctx.strokeStyle = rgba(CREAM, 0.8); ctx.lineWidth = 1.3;
            ctx.beginPath(); ctx.moveTo(X(SW / 2 + 2), Y(YS.E)); ctx.lineTo(gx, Y(YS.E)); ctx.lineTo(gx, ay); ctx.lineTo(gx + 14, ay); ctx.stroke();
            ctx.fillStyle = rgba(CREAM); ctx.beginPath(); ctx.arc(X(SW / 2 + 2), Y(YS.E), 2.5, 0, 7); ctx.fill(); ctx.restore();
            drawText(ctx, 'her mother', gx + 24, ay + 10, { font: 'serif', italic: true, size: Math.min(38, 18 + 9 * s), color: CREAM, alpha: ma });
          }
        }
      } else {
        // year variant: label beside the single seat
        const la = appear(lt, 1.0, 1.0);
        const fx = X(SW / 2 + 40), fy = Y(YS.F) + 22;
        drawText(ctx, '19F', fx, fy, { font: 'serif', size: 72, color: AMBER, alpha: la });
        const lines = p.lines || [];
        if (!shot.cache.L) shot.cache.L = layoutLines(ctx, lines, 1500);
        const L = shot.cache.L;
        drawShade(ctx, W / 2, 860, 0.8, 0.9);
        drawLines(ctx, lt, L, { x: W / 2, top: 840 - L.total / 2, align: 'center', t0: T0 });
      }
      if (!year && p.lines && p.lines.length) {
        if (!shot.cache.L) shot.cache.L = layoutLines(ctx, p.lines, 1500);
        const L = shot.cache.L; drawLines(ctx, lt, L, { x: W / 2, top: H - 90 - L.total, align: 'center', t0: T0 });
      }
    }
  };

  // ---------------------------------------------------------------- polyline helpers
  function bez(p0, p1, p2, p3, n = 24) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
    }
    return out;
  }
  function chain(...segs) { const out = []; for (const s of segs) { for (let i = 0; i < s.length; i++) { if (out.length && i === 0) { const l = out[out.length - 1]; if (Math.hypot(l[0] - s[0][0], l[1] - s[0][1]) < 0.01) continue; } out.push(s[i]); } } return out; }
  function poly(pts) { return { pts, len: plen(pts) }; }
  function plen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
  function ellipsePts(cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2, n = 48) { const o = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; o.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return o; }
  function rrPts(x, y, w, h, r) {
    return chain([[x + r, y], [x + w - r, y]], ellipsePts(x + w - r, y + r, r, r, -Math.PI / 2, 0, 6), [[x + w, y + r], [x + w, y + h - r]], ellipsePts(x + w - r, y + h - r, r, r, 0, Math.PI / 2, 6), [[x + w - r, y + h], [x + r, y + h]], ellipsePts(x + r, y + h - r, r, r, Math.PI / 2, Math.PI, 6), [[x, y + h - r], [x, y + r]], ellipsePts(x + r, y + r, r, r, Math.PI, Math.PI * 1.5, 6));
  }
  // stroke a polyline up to fraction f of its length
  function strokePartial(ctx, P, f) {
    if (f <= 0) return; const pts = P.pts; const target = P.len * clamp(f);
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (acc + d >= target) { const t = (target - acc) / (d || 1); ctx.lineTo(lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)); break; }
      ctx.lineTo(pts[i][0], pts[i][1]); acc += d;
    }
    ctx.stroke();
  }

  // ---------------------------------------------------------------- plane (blueprint side elevation, nose right)
  function planeGeo() {
    return cached('info:planeGeo', () => {
      const G = []; // {P, t0, d, col, w, a, dash}
      const add = (pts, t0, d, o = {}) => G.push({ P: poly(pts), t0, d, col: o.col || LINE, w: o.w || 1.6, a: o.a || 0.92, dash: o.dash });
      const top = 328, bot = 472, cyc = 400;
      // centreline
      add([[180, cyc], [1760, cyc]], 0.1, 1.2, { col: LINE, w: 1, a: 0.18, dash: [26, 8, 4, 8] });
      // fuselage top: tail -> nose
      add(chain(bez([302, 352], [380, 344], [470, 334], [600, top]), [[600, top], [1480, top]], bez([1480, top], [1580, top], [1640, 352], [1664, 404])), 0.3, 2.0);
      // fuselage bottom: tail -> nose
      add(chain(bez([302, 372], [420, 390], [560, 450], [760, bot]), [[760, bot], [1500, bot]], bez([1500, bot], [1600, bot], [1662, 450], [1664, 404])), 0.45, 2.0);
      // tail cone cap
      add([[302, 352], [296, 362], [302, 372]], 2.2, 0.3);
      // cockpit windows
      add([[1556, 344], [1600, 344], [1624, 362], [1566, 364], [1556, 344]], 2.0, 0.6, { col: AMBER, w: 1.4 });
      add([[1520, 344], [1548, 344], [1558, 364], [1522, 364], [1520, 344]], 2.1, 0.6, { col: AMBER, w: 1.4 });
      // cabin windows
      for (let i = 0; i < 24; i++) { const x = 620 + i * 36; if (x > 1430 && x < 1470) continue; add(rrPts(x, 366, 15, 19, 6), 1.6 + i * 0.035, 0.35, { col: LINE, w: 1.2, a: 0.7 }); }
      // doors
      add(rrPts(1452, 350, 30, 100, 6), 2.2, 0.5, { col: LINE, w: 1.2, a: 0.55 });
      add(rrPts(668, 350, 30, 96, 6), 2.25, 0.5, { col: LINE, w: 1.2, a: 0.55 });
      // panel line
      add([[600, 418], [1520, 418]], 2.4, 0.8, { col: LINE, w: 1, a: 0.22 });
      // fin
      add(chain(bez([700, top], [620, top], [560, 318], [520, 296]), [[520, 296], [412, 176], [338, 174], [314, 345]]), 1.4, 1.4);
      add([[376, 176], [356, 340]], 2.4, 0.5, { col: LINE, w: 1, a: 0.4, dash: [6, 6] });
      // horizontal stabiliser (root + raised tip from dihedral)
      add(chain(bez([316, 350], [360, 338], [430, 334], [488, 338]), bez([488, 338], [440, 346], [370, 352], [316, 350])), 1.9, 0.9, { col: LINE, w: 1.4 });
      add([[470, 330], [400, 308], [340, 308], [320, 344]], 2.3, 0.8, { col: LINE, w: 1, a: 0.45 });
      // wing: root airfoil + raised tip outline (dihedral)
      add(chain(bez([1210, 470], [1190, 452], [1100, 448], [900, 468]), bez([900, 468], [1000, 478], [1150, 480], [1210, 470])), 1.5, 1.0, { col: LINE, w: 1.5 });
      add([[1200, 462], [1090, 430], [990, 430], [906, 462]], 2.0, 0.9, { col: LINE, w: 1, a: 0.4 });
      // nacelles: outboard (behind, raised) then inboard
      const nac = (dx, dy, a, t0) => {
        const P = (x, y) => [x + dx, y + dy];
        add(chain(bez(P(1336, 446), P(1336, 430), P(1320, 425), P(1292, 425)), [P(1292, 425), P(1130, 427)], bez(P(1130, 427), P(1090, 429), P(1060, 440), P(1036, 454))), t0, 1.0, { col: AMBER, w: 1.5, a });
        add(chain(bez(P(1336, 446), P(1336, 462), P(1320, 468), P(1292, 469)), [P(1292, 469), P(1160, 475)], bez(P(1160, 475), P(1140, 476), P(1120, 474), P(1104, 471))), t0 + 0.1, 0.9, { col: AMBER, w: 1.5, a });
        add([P(1336, 437), P(1366, 446), P(1336, 455)], t0 + 0.6, 0.4, { col: AMBER, w: 1.3, a });
        add([P(1250, 426), P(1250, 468)], t0 + 0.7, 0.4, { col: AMBER, w: 1, a: a * 0.4 });
      };
      nac(-34, -24, 0.38, 2.1);
      nac(0, 0, 0.95, 2.3);
      // dimension line
      add([[296, 580], [1664, 580]], 3.1, 1.0, { col: LINE, w: 1, a: 0.45 });
      add([[296, 566], [296, 594]], 3.1, 0.3, { col: LINE, w: 1, a: 0.45 });
      add([[1664, 566], [1664, 594]], 3.9, 0.3, { col: LINE, w: 1, a: 0.45 });
      add([[296, 540], [296, 562]], 3.1, 0.3, { col: LINE, w: 1, a: 0.25, dash: [4, 4] });
      add([[1664, 420], [1664, 562]], 3.6, 0.5, { col: LINE, w: 1, a: 0.25, dash: [4, 4] });
      return G;
    });
  }
  function drawProp(ctx, cx, cy, r, ang, a) {
    ctx.save(); ctx.globalAlpha *= a;
    ctx.setLineDash([5, 7]); ctx.strokeStyle = rgba(AMBER, 0.45); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(cx, cy, 9, r, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = rgba(AMBER, 0.9); ctx.lineWidth = 2.2;
    for (let k = 0; k < 4; k++) {
      const t = ang + k * Math.PI / 2, ey = Math.cos(t) * r, ex = Math.sin(t) * 8;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + ex, cy + ey); ctx.stroke();
    }
    ctx.restore();
  }

  KINDS.plane = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur, T0 = shot.start;
      ctx.drawImage(blueprintBG('plane'), 0, 0);
      const G = planeGeo();
      const done = lt > 4.6;
      const z = 1 + 0.025 * clamp(lt / dur);
      ctx.save(); ctx.translate(W / 2, 400); ctx.scale(z, z); ctx.translate(-W / 2, -400);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (done && shot.cache.planeImg) ctx.drawImage(shot.cache.planeImg, 0, 0);
      else {
        const target = done ? (shot.cache.planeImg = mk(W, H)).getContext('2d') : ctx;
        if (done) { target.lineCap = 'round'; target.lineJoin = 'round'; }
        for (const g of G) {
          const f = done ? 1 : easeOut((lt - g.t0) / g.d); if (f <= 0) continue;
          target.setLineDash(g.dash || []);
          target.strokeStyle = rgba(g.col, g.a * 0.18); target.lineWidth = g.w + 4; strokePartial(target, g.P, f);
          target.strokeStyle = rgba(g.col, g.a); target.lineWidth = g.w; strokePartial(target, g.P, f);
        }
        target.setLineDash([]);
        if (done) ctx.drawImage(shot.cache.planeImg, 0, 0);
      }
      // propellers
      const pa = smooth(2.6, 3.6, lt);
      if (pa > 0) {
        drawProp(ctx, 1306, 422, 84, lt * 1.3 + 0.7, pa * 0.4);
        drawProp(ctx, 1340, 446, 90, lt * 1.3, pa);
      }
      // dimension label + view label
      const la = appear(lt, 3.8, 0.8);
      drawText(ctx, '≈ 32 m', 980, 568, { size: 22, weight: 500, spacing: 3, align: 'center', color: LINE, alpha: la * 0.7, shadow: false });
      ctx.restore();
      drawText(ctx, 'SIDE ELEVATION · SCHEMATIC', 110, 96, { size: 22, weight: 600, spacing: 5, color: LINE, alpha: 0.45 * appear(lt, 0.3, 0.8), shadow: false });
      // spec lines
      if (!shot.cache.L) shot.cache.L = layoutLines(ctx, p.lines || [], 1500);
      const L = shot.cache.L;
      drawLines(ctx, lt, L, { x: W / 2, top: Math.max(640, 850 - L.total / 2), align: 'center', t0: T0 });
    }
  };

  // ---------------------------------------------------------------- stream
  function topoTexture() {
    return cached('info:topo', () => {
      const c = mk(W, H), x = c.getContext('2d');
      const g = x.createRadialGradient(W / 2, H * 0.4, 80, W / 2, H / 2, W * 0.75);
      g.addColorStop(0, '#0f1714'); g.addColorStop(1, '#040605'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      const r = rng(508); const waves = [];
      for (let i = 0; i < 7; i++) waves.push([r() * 0.006 + 0.0015, r() * 0.006 + 0.0015, r() * 6.28, r() * 6.28, 0.6 + r()]);
      const f = (px, py) => { let v = 0; for (const w of waves) v += w[4] * Math.sin(px * w[0] + w[2]) * Math.cos(py * w[1] + w[3]); return v + (1600 - px) * 0.0012 + (py) * 0.0008; };
      const cs = 12, nx = Math.ceil(W / cs) + 1, ny = Math.ceil(H / cs) + 1, F = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[j * nx + i] = f(i * cs, j * cs);
      x.lineWidth = 1;
      for (let lv = -4; lv <= 4; lv += 0.32) {
        x.strokeStyle = Math.abs((lv * 100 | 0) % 160) < 20 ? 'rgba(170,190,160,0.10)' : 'rgba(170,190,160,0.05)';
        x.beginPath();
        for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
          const a = F[j * nx + i] - lv, b = F[j * nx + i + 1] - lv, cc = F[(j + 1) * nx + i + 1] - lv, d = F[(j + 1) * nx + i] - lv;
          const pts = [];
          const X0 = i * cs, Y0 = j * cs;
          if ((a > 0) !== (b > 0)) pts.push([X0 + cs * a / (a - b), Y0]);
          if ((b > 0) !== (cc > 0)) pts.push([X0 + cs, Y0 + cs * b / (b - cc)]);
          if ((d > 0) !== (cc > 0)) pts.push([X0 + cs * d / (d - cc), Y0 + cs]);
          if ((a > 0) !== (d > 0)) pts.push([X0, Y0 + cs * a / (a - d)]);
          if (pts.length >= 2) { x.moveTo(pts[0][0], pts[0][1]); x.lineTo(pts[1][0], pts[1][1]); if (pts.length === 4) { x.moveTo(pts[2][0], pts[2][1]); x.lineTo(pts[3][0], pts[3][1]); } }
        }
        x.stroke();
      }
      return c;
    });
  }
  function streamGeo(seed) {
    return cached('info:streamGeo:' + seed, () => {
      const r = rng(seed);
      const base = bez([150, 150], [760, 90], [860, 640], [1600, 560], 600);
      // resample base by arc length then add meanders along the normal
      const pts = [];
      const N = 420; const BL = poly(base);
      const at = (P, f) => { const target = P.len * f; let acc = 0; const q = P.pts; for (let i = 1; i < q.length; i++) { const d = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (acc + d >= target) { const t = (target - acc) / (d || 1); return [lerp(q[i - 1][0], q[i][0], t), lerp(q[i - 1][1], q[i][1], t), (q[i][0] - q[i - 1][0]) / d, (q[i][1] - q[i - 1][1]) / d]; } acc += d; } const l = q[q.length - 1]; return [l[0], l[1], 1, 0]; };
      const ph1 = r() * 6, ph2 = r() * 6;
      for (let i = 0; i <= N; i++) {
        const f = i / N, b = at(BL, f), nx = -b[3], ny = b[2];
        const m = (36 + 50 * f) * Math.sin(f * 21 + ph1) * Math.min(1, f * 8) * (1 - smooth(0.93, 1, f)) + 14 * Math.sin(f * 53 + ph2) * (1 - f);
        pts.push([b[0] + nx * m, b[1] + ny * m]);
      }
      const P = poly(pts);
      // cumulative lengths for lookup
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      P.cum = cum;
      // tributaries
      const tribs = [];
      [[0.26, 1], [0.38, -1], [0.55, 1], [0.66, -1], [0.8, 1]].forEach(([fj, side], k) => {
        const j = Math.round(fj * N), J = pts[j], nb = pts[Math.min(N, j + 1)], pb = pts[Math.max(0, j - 1)];
        const tx = nb[0] - pb[0], ty = nb[1] - pb[1], tl = Math.hypot(tx, ty); const ux = tx / tl, uy = ty / tl;
        const len = 170 + r() * 150;
        const sx = J[0] - ux * len * 0.55 + (-uy) * side * len * 0.85, sy = J[1] - uy * len * 0.55 + ux * side * len * 0.85;
        const tp = []; const ph = r() * 6;
        for (let i = 0; i <= 40; i++) { const t = i / 40; const bx = lerp(sx, J[0], t), by = lerp(sy, J[1], t); const w = 14 * Math.sin(t * 9 + ph) * (1 - t); tp.push([bx + (-uy) * w, by + ux * w]); }
        tribs.push({ fj, P: poly(tp), w: 1.3 + k * 0.25 });
      });
      // village
      const end = pts[N]; const houses = [];
      for (let i = 0; i < 16; i++) { const a = r() * 6.28, d = 18 + r() * 70; houses.push([end[0] + 40 + Math.cos(a) * d * 1.2, end[1] + Math.sin(a) * d * 0.7, 6 + r() * 5]); }
      return { P, tribs, houses, N };
    });
  }
  function pointAt(P, f) {
    const target = P.len * clamp(f), c = P.cum; let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] < target) lo = m; else hi = m; }
    const d = c[hi] - c[lo] || 1, t = (target - c[lo]) / d, a = P.pts[lo], b = P.pts[hi];
    const tx = (b[0] - a[0]) / d, ty = (b[1] - a[1]) / d;
    return { x: lerp(a[0], b[0], t), y: lerp(a[1], b[1], t), tx, ty, i: lo };
  }

  KINDS.stream = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur, T0 = shot.start;
      ctx.drawImage(topoTexture(), 0, 0);
      const G = streamGeo(17), P = G.P;
      // progress keyframes from labels
      const labels = (p.labels || []).slice().sort((a, b) => a.f - b.f);
      const endT = dur * 0.92;
      let kf = [[0.3, 0]];
      for (const l of labels) { const t = clamp(l.at - T0 - 0.3, kf[kf.length - 1][0] + 0.2, endT); kf.push([t, l.f]); }
      if (kf[kf.length - 1][1] < 1) kf.push([Math.max(endT, kf[kf.length - 1][0] + 0.5), 1]);
      let prog = 0;
      if (labels.length === 0) prog = ease(clamp((lt - 0.3) / (dur * 0.85)));
      else {
        if (lt >= kf[kf.length - 1][0]) prog = 1;
        else for (let i = 1; i < kf.length; i++) if (lt < kf[i][0]) { const t = (lt - kf[i - 1][0]) / (kf[i][0] - kf[i - 1][0]); prog = lerp(kf[i - 1][1], kf[i][1], i === kf.length - 1 ? easeOut(t) : clamp(t)); break; }
      }
      prog = clamp(prog);
      const wAt = f => 1.6 + 13 * Math.pow(f, 1.5);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // tributaries
      for (const tb of G.tribs) {
        const tf = smooth(tb.fj - 0.12, tb.fj + 0.01, prog); if (tf <= 0) continue;
        ctx.strokeStyle = rgba(WATER, 0.18); ctx.lineWidth = tb.w + 5; strokePartial(ctx, tb.P, tf);
        ctx.strokeStyle = rgba(WATER, 0.8); ctx.lineWidth = tb.w; strokePartial(ctx, tb.P, tf);
      }
      // main stream in chunks with growing width
      const head = pointAt(P, prog), lastI = head.i, pts = P.pts, CH = 6;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < lastI + 1; i += CH) {
          const j = Math.min(i + CH, lastI + 1), f = i / G.N;
          ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]);
          for (let k = i + 1; k <= j && k <= lastI; k++) ctx.lineTo(pts[k][0], pts[k][1]);
          if (j > lastI) ctx.lineTo(head.x, head.y);
          if (pass === 0) { ctx.strokeStyle = rgba(WATER, 0.14); ctx.lineWidth = wAt(f) + 10; }
          else { ctx.strokeStyle = rgba(WATER, 0.88); ctx.lineWidth = wAt(f); }
          ctx.stroke();
        }
      }
      // flow dashes
      if (prog > 0.02) {
        ctx.save(); ctx.setLineDash([10, 34]); ctx.lineDashOffset = -lt * 60; ctx.strokeStyle = 'rgba(235,245,250,0.35)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k <= lastI; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.lineTo(head.x, head.y); ctx.stroke(); ctx.restore();
      }
      // head glow
      if (prog > 0 && prog < 1) { ctx.save(); ctx.fillStyle = 'rgba(230,245,250,0.9)'; ctx.shadowColor = rgba(WATER, 1); ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(head.x, head.y, 2 + wAt(prog) * 0.35, 0, 7); ctx.fill(); ctx.restore(); }
      // source marker
      const sa = appear(lt, 0.2, 0.6);
      ctx.save(); ctx.globalAlpha = sa; ctx.strokeStyle = rgba(WATER, 0.7); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], 7, 0, 7); ctx.stroke(); ctx.restore();
      // village
      const va = smooth(0.9, 1, prog);
      for (const h of G.houses) {
        const a = va * (0.25 + 0.75 * smooth(0.95, 1, prog));
        ctx.save(); ctx.globalAlpha = a;
        ctx.shadowColor = rgba(AMBER, 0.9); ctx.shadowBlur = 16 * smooth(0.97, 1, prog);
        ctx.fillStyle = rgba(AMBER, 0.95); ctx.fillRect(h[0] - h[2] / 2, h[1] - h[2] / 2, h[2], h[2]);
        ctx.restore();
      }
      // labels
      labels.forEach((l, k) => {
        const reach = Math.max(l.at - T0, 0);
        const a = appear(lt, reach, 0.6) * smooth(l.f - 0.04, l.f, prog + 0.001); if (a <= 0) return;
        const q = pointAt(P, Math.min(l.f, 0.999));
        let nx = -q.ty, ny = q.tx; if (ny > 0) { nx = -nx; ny = -ny; } // normal pointing up
        const side = l.f > 0.95 ? 1 : (k % 2 === 0 ? 1 : -1);
        let off = 28 + wAt(l.f) / 2 + 24;
        let lx = q.x + nx * off * side, ly = q.y + ny * off * side;
        if (l.f > 0.95) { lx = q.x + 40; ly = q.y - 110; }
        ctx.save(); ctx.globalAlpha = a; ctx.strokeStyle = rgba(CREAM, 0.6); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(q.x + (lx - q.x) * 0.2, q.y + (ly - q.y) * 0.2); ctx.lineTo(q.x + (lx - q.x) * 0.72, q.y + (ly - q.y) * 0.72); ctx.stroke();
        ctx.fillStyle = rgba(CREAM); ctx.beginPath(); ctx.arc(q.x, q.y, 3, 0, 7); ctx.fill(); ctx.restore();
        const up = ly < q.y;
        drawText(ctx, l.text, lx, ly + (up ? -2 : 26), { size: 32, weight: 500, align: 'center', color: l.f > 0.95 ? AMBER : CREAM, alpha: a, spacing: 1 });
      });
      // rule lines
      const lines = (p.lines || []).map(l => ({ text: l.text, at: l.at }));
      if (lines.length) {
        const o = { font: 'serif', size: 64, weight: 400, spacing: 5 };
        const lh = 84, top = 1080 - 120 - lines.length * lh;
        drawShade(ctx, W / 2, top + lines.length * lh / 2 + 20, 0.6, 0.8);
        lines.forEach((l, i) => {
          const at = l.at - T0, a = appear(lt, at, 0.6); if (a <= 0) return;
          const rise = (1 - easeOut((lt - at) / 0.9)) * 14;
          let oo = { ...o }; while (measure(ctx, l.text, oo) > 1600) oo.size *= 0.94;
          drawText(ctx, l.text, W / 2 + 2.5, top + i * lh + lh / 2 + 22 + rise, { ...oo, align: 'center', color: i === lines.length - 1 ? mix(CREAM, AMBER, 0.35) : CREAM, alpha: a, shadowBlur: 24 });
        });
      }
    }
  };

  // ---------------------------------------------------------------- timeline
  KINDS.timeline = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur, T0 = shot.start, items = p.items || [];
      bgDraw(ctx, 'dark', lt, dur);
      const n = items.length; if (!n) return;
      const x0 = 300, x1 = 1620, ly = 560;
      const xs = items.map((_, i) => n === 1 ? W / 2 : lerp(x0, x1, i / (n - 1)));
      const drift = -10 * clamp(lt / dur);
      ctx.save(); ctx.translate(drift, 0);
      // base line
      const ba = appear(lt, 0.2, 0.8);
      ctx.fillStyle = rgba(LINE, 0.18 * ba); ctx.fillRect(x0 - 120, ly - 1, (x1 - x0 + 240) * easeOut((lt - 0.2) / 1.6), 2);
      // lit progress line
      let litX = x0 - 120;
      items.forEach((it, i) => {
        const at = it.at - T0; const prevX = i === 0 ? x0 - 120 : xs[i - 1];
        const k = ease(clamp((lt - (at - 0.6)) / 0.6)); if (k > 0) litX = lerp(prevX, xs[i], k);
      });
      ctx.fillStyle = rgba(AMBER, 0.85); ctx.fillRect(x0 - 120, ly - 1.5, Math.max(0, litX - (x0 - 120)), 3);
      // nodes
      let lastLit = -1; items.forEach((it, i) => { if (lt >= it.at - T0) lastLit = i; });
      items.forEach((it, i) => {
        const at = it.at - T0, a = appear(lt, at, 0.5), x = xs[i];
        ctx.save();
        ctx.strokeStyle = rgba(LINE, 0.4 + 0.5 * a); ctx.lineWidth = 2; ctx.fillStyle = '#080b0e';
        ctx.beginPath(); ctx.arc(x, ly, 11, 0, 7); ctx.fill(); ctx.stroke();
        if (a > 0) {
          const cur = i === lastLit ? 1 : 0.6;
          ctx.shadowColor = rgba(AMBER, 0.9); ctx.shadowBlur = 22 * a * cur;
          ctx.fillStyle = rgba(AMBER, a * (0.7 + 0.3 * cur)); ctx.beginPath(); ctx.arc(x, ly, 7 + 2 * a, 0, 7); ctx.fill();
        }
        ctx.restore();
        if (a <= 0) return;
        const rise = (1 - easeOut((lt - at) / 0.9)) * 14;
        const lo = { font: 'serif', size: 56, weight: 400 }; const maxw = (x1 - x0) / Math.max(1, n - 1) - 30;
        const rows = wrapText(ctx, it.label, maxw, lo); let oo = { ...lo }; while (rows.some(r => measure(ctx, r, oo) > maxw)) oo.size *= 0.94;
        const dimc = i === lastLit ? CREAM : mix(CREAM, [150, 150, 150], 0.25);
        rows.forEach((r, k) => drawText(ctx, r, x, ly - 50 - (rows.length - 1 - k) * oo.size * 1.1 - rise, { ...oo, align: 'center', color: dimc, alpha: a }));
        ctx.save(); ctx.globalAlpha = a * 0.5; ctx.fillStyle = rgba(AMBER); ctx.fillRect(x - 0.5, ly + 14, 1, 26 * a); ctx.restore();
        if (it.sub) {
          const so = { size: 32, weight: 400 }; const sr = wrapText(ctx, it.sub, maxw, so);
          sr.forEach((r, k) => drawText(ctx, r, x, ly + 82 + k * 42 + rise, { ...so, align: 'center', color: MUTED, alpha: appear(lt, at + 0.25, 0.6) }));
        }
      });
      ctx.restore();
    }
  };

  // ---------------------------------------------------------------- book
  function coverTex() {
    return cached('info:cover', () => {
      const w = 660, h = 1000, c = mk(w, h), x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#1f3a2c'); g.addColorStop(1, '#122219');
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      // cloth texture
      const r = rng(31);
      for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${r() < .5 ? '255,255,255' : '0,0,0'},${0.02 + r() * 0.03})`; x.fillRect(r() * w, r() * h, 1 + r() * 3, 1); }
      x.strokeStyle = rgba(AMBER, 0.85); x.lineWidth = 3; x.strokeRect(44, 44, w - 88, h - 88);
      x.lineWidth = 1.5; x.strokeRect(58, 58, w - 116, h - 116);
      x.fillStyle = rgba(AMBER, 0.85); x.fillRect(w / 2 - 110, h * 0.58, 220, 3);
      // abstract motif: a thin descending stream line
      x.strokeStyle = rgba(AMBER, 0.6); x.lineWidth = 2; x.beginPath();
      for (let i = 0; i <= 60; i++) { const t = i / 60; const px = w / 2 + Math.sin(t * 9) * 40 * (1 - t * 0.5), py = h * 0.18 + t * h * 0.32; i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke();
      x.fillStyle = rgba(AMBER, 0.5);
      for (let i = 0; i < 3; i++) x.fillRect(w / 2 - 60 + i * 50, h * 0.66, 20, 2);
      return c;
    });
  }
  function texQuad(ctx, img, p0, p1, p3) {
    // map image (0,0)->p0, (w,0)->p1, (0,h)->p3 (affine)
    const w = img.width, h = img.height;
    ctx.save(); ctx.setTransform((p1[0] - p0[0]) / w, (p1[1] - p0[1]) / w, (p3[0] - p0[0]) / h, (p3[1] - p0[1]) / h, p0[0], p0[1]);
    ctx.drawImage(img, 0, 0); ctx.restore();
  }
  KINDS.book = {
    draw(ctx, lt, shot) {
      const p = shot.p, dur = shot.dur, T0 = shot.start;
      bgDraw(ctx, 'dark', lt, dur);
      const a = appear(lt, 0, 0.9);
      const th = -0.48 - 0.2 * Math.sin(lt * 0.35 - 0.6), ph = 0.16 + 0.03 * Math.sin(lt * 0.5);
      const float = Math.sin(lt * 0.8) * 8;
      const cx = 640, cy = 520 + float, S = 560;
      const bw = 0.66, bh = 1, bd = 0.13;
      const proj = (x, y, z) => {
        // rotate about Y then X, perspective
        let X = x * Math.cos(th) + z * Math.sin(th), Z = -x * Math.sin(th) + z * Math.cos(th), Y = y;
        const Y2 = Y * Math.cos(ph) - Z * Math.sin(ph), Z2 = Y * Math.sin(ph) + Z * Math.cos(ph);
        const f = 9 / (9 + Z2);
        return [cx + X * S * f, cy + Y2 * S * f, Z2];
      };
      const hx = bw / 2, hy = bh / 2, hz = bd / 2;
      const V = {};
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) V[`${sx}${sy}${sz}`] = proj(sx * hx, sy * hy, sz * hz);
      const v = (a, b, c) => V[`${a}${b}${c}`];
      ctx.save(); ctx.globalAlpha = a;
      // shadow
      const shd = cached('info:bookShadow', () => { const c = mk(700, 200), x = c.getContext('2d'); x.filter = 'blur(24px)'; x.fillStyle = 'rgba(0,0,0,0.6)'; x.beginPath(); x.ellipse(350, 100, 260, 30, 0, 0, 7); x.fill(); return c; });
      const sw = (260 - float) / 260; ctx.drawImage(shd, cx + 20 - 350 * sw, 800, 700 * sw, 200);
      const face = (pts, fill, stroke) => { ctx.beginPath(); pts.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); } };
      // front cover is at z = -hz (towards viewer, camera at -z? we use Z2 positive = away), so the face with smaller Z faces us
      // spine at x=-hx, pages at x=+hx, top y=-hy
      const front = [v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1)];
      const spine = [v(-1, -1, 1), v(-1, -1, -1), v(-1, 1, -1), v(-1, 1, 1)];
      const pagesR = [v(1, -1, -1), v(1, -1, 1), v(1, 1, 1), v(1, 1, -1)];
      const topF = [v(-1, -1, 1), v(1, -1, 1), v(1, -1, -1), v(-1, -1, -1)];
      const cross = q => (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      // sides
      if (cross(spine) > 0) { face(spine, '#0f1d15', 'rgba(232,176,92,0.25)'); const m = (i, t) => [lerp(spine[i][0], spine[i + 1 > 3 ? 0 : i + 1][0], t), 0];
        ctx.strokeStyle = rgba(AMBER, 0.6); ctx.lineWidth = 1.5;
        for (const t of [0.08, 0.92]) { const p1 = [lerp(spine[0][0], spine[3][0], t), lerp(spine[0][1], spine[3][1], t)], p2 = [lerp(spine[1][0], spine[2][0], t), lerp(spine[1][1], spine[2][1], t)]; ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke(); } }
      if (cross(pagesR) > 0) { face(pagesR, '#d9cfb8', null); ctx.strokeStyle = 'rgba(120,100,70,0.25)'; ctx.lineWidth = 1; for (let i = 1; i < 14; i++) { const t = i / 14; const p1 = [lerp(pagesR[0][0], pagesR[1][0], t), lerp(pagesR[0][1], pagesR[1][1], t)], p2 = [lerp(pagesR[3][0], pagesR[2][0], t), lerp(pagesR[3][1], pagesR[2][1], t)]; ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke(); } }
      if (cross(topF) > 0) face(topF, '#cfc4ab', null);
      // front cover
      face(front, '#18291f', null);
      ctx.save(); ctx.beginPath(); front.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.clip();
      texQuad(ctx, coverTex(), front[0], front[1], front[3]); ctx.restore();
      // light sheen
      const sh = ctx.createLinearGradient(front[0][0], front[0][1], front[2][0], front[2][1]);
      sh.addColorStop(0, 'rgba(255,240,210,0.10)'); sh.addColorStop(0.5, 'rgba(255,240,210,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.25)');
      face(front, sh, 'rgba(0,0,0,0.5)');
      ctx.restore();
      // lines on the right
      if (!shot.cache.L) shot.cache.L = layoutLines(ctx, p.lines || [], 760);
      const L = shot.cache.L;
      drawLines(ctx, lt, L, { x: 1080, top: H / 2 - L.total / 2, align: 'left', t0: T0 });
    }
  };
})();
