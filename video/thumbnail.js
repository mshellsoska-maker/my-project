// node thumbnail.js /path/out.png   -> 1920x1080 thumbnail (scale to 1280x720 for upload)
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  await pg.goto('file://' + path.join(__dirname, 'web/index.html')); await pg.evaluate(() => window.READY);
  const b64 = await pg.evaluate(() => {
    SHOTS.push({ id: 9998, start: 0, end: 8, dur: 8, kind: 'fall', p: { z0: 0.55, z1: 0.75, spin: 0.3 }, seed: 1007, cache: {} });
    renderSolo(9998, 3, 72);
    const c = document.getElementById('c'), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1100, 0); g.addColorStop(0, 'rgba(0,0,0,0.78)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 1200, 1080);
    drawText(x, 'SHE FELL', 90, 330, { font: 'serif', size: 170, weight: 700, color: CREAM, shadowBlur: 30 });
    drawText(x, '3,000 M', 90, 520, { font: 'serif', size: 210, weight: 700, color: AMBER, shadowBlur: 30 });
    drawText(x, 'AND SURVIVED 11 DAYS', 96, 640, { size: 64, weight: 700, spacing: 4, color: CREAM, shadowBlur: 24 });
    drawText(x, 'ALONE IN THE AMAZON', 96, 725, { size: 64, weight: 700, spacing: 4, color: CREAM, shadowBlur: 24 });
    x.fillStyle = rgba(AMBER); x.fillRect(96, 780, 260, 8);
    drawText(x, 'LANSA FLIGHT 508 · 1971', 96, 850, { size: 40, weight: 600, spacing: 6, color: [210, 200, 180] });
    return c.toDataURL('image/png').split(',')[1];
  });
  fs.writeFileSync(process.argv[2] || 'thumbnail.png', Buffer.from(b64, 'base64')); await b.close();
})();
