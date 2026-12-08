// Preview frames.  Usage:
//   node preview.js --shot 12 --t 3.5 --out /path/a.png      (one shot, isolated, local time t)
//   node preview.js --kind jungle --p '{"mood":"day"}' --t 2 --dur 8 --out a.png   (ad-hoc params)
//   node preview.js --global 245.3 --out a.png                (full composite at global time)
//   node preview.js --bench 48 --shot 12                      (ms per frame incl. jpeg encode)
//   node preview.js --sheet --out sheet.png [--kinds sky,window]  (contact sheet, every shot at 40% of its length)
// Prints browser console errors. Screenshots at 1x.
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
const a = process.argv.slice(2); const arg = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; }; const has = k => a.includes('--' + k);
(async () => {
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const errs = []; pg.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); }); pg.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await pg.goto('file://' + path.join(__dirname, 'web/index.html')); await pg.evaluate(() => window.READY);
  const out = arg('out', 'preview.png'); const t = parseFloat(arg('t', '2'));
  const shotPng = async () => Buffer.from((await pg.evaluate(() => document.getElementById('c').toDataURL('image/png'))).split(',')[1], 'base64');
  if (has('sheet')) {
    const kinds = arg('kinds', null); const ids = await pg.evaluate(k => SHOTS.filter(s => !k || k.split(',').includes(s.kind)).map(s => s.id), kinds);
    const tiles = [];
    for (const id of ids) { await pg.evaluate(([id]) => { const s = SHOTS.find(z => z.id === id); renderSolo(id, s.dur * 0.4 + 0.5, 100); }, [id]); tiles.push(await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 480; c.height = 270; c.getContext('2d').drawImage(document.getElementById('c'), 0, 0, 480, 270); return c.toDataURL('image/jpeg', .8); })); }
    const html = `<body style="margin:0;background:#222;display:flex;flex-wrap:wrap;width:1920px">${tiles.map((d, i) => `<div style="position:relative"><img src="${d}" width=480 height=270><span style="position:absolute;left:6px;top:4px;color:#ff0;font:bold 20px sans-serif;text-shadow:0 0 4px #000">${ids[i]}</span></div>`).join('')}</body>`;
    const p2 = await b.newPage({ viewport: { width: 1920, height: 270 * Math.ceil(tiles.length / 4) } }); await p2.setContent(html); await p2.screenshot({ path: out, fullPage: true });
  } else if (arg('bench')) {
    // node preview.js --bench 48 --shot 12   -> ms per frame for that shot (draw + jpeg encode)
    const n = parseInt(arg('bench')), id = parseInt(arg('shot', '0'));
    const ms = await pg.evaluate(([id, n]) => { const s = SHOTS.find(z => z.id === id); renderSolo(id, 0.1, 0); const t0 = performance.now(); for (let i = 0; i < n; i++) { renderSolo(id, (i / n) * s.dur, i); document.getElementById('c').toDataURL('image/jpeg', .9); } return (performance.now() - t0) / n; }, [id, n]);
    console.log('shot', id, 'ms/frame', ms.toFixed(1));
  } else if (arg('global')) {
    const T = parseFloat(arg('global')); await pg.evaluate(([T]) => render(T, Math.round(T * 24)), [T]); fs.writeFileSync(out, await shotPng());
  } else if (arg('kind')) {
    const p = JSON.parse(arg('p', '{}')); const dur = parseFloat(arg('dur', '8'));
    await pg.evaluate(([kind, p, dur, t]) => { SHOTS.push({ id: 9999, start: 0, end: dur, dur, kind, p, seed: 4242, cache: {} }); renderSolo(9999, t, Math.round(t * 24)); }, [arg('kind'), p, dur, t]);
    fs.writeFileSync(out, await shotPng());
  } else {
    const id = parseInt(arg('shot', '0')); await pg.evaluate(([id, t]) => renderSolo(id, t, Math.round(t * 24)), [id, t]); fs.writeFileSync(out, await shotPng());
  }
  if (errs.length) console.log('CONSOLE:\n' + [...new Set(errs)].slice(0, 30).join('\n')); else console.log('ok, no console errors');
  await b.close();
})();
