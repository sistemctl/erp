// Diferencia de píxeles entre dos carpetas de capturas: node compare.cjs <antes> <despues>
const fs = require('node:fs'); const path = require('node:path');
const { chromium } = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
(async () => {
  const [a, b] = process.argv.slice(2); const browser = await chromium.launch(); const page = await browser.newPage();
  for (const file of fs.readdirSync(b).filter(f => fs.existsSync(path.join(a, f)))) {
    const uri = d => 'data:image/png;base64,' + fs.readFileSync(path.join(d, file)).toString('base64');
    const r = await page.evaluate(async srcs => {
      const px = await Promise.all(srcs.map(async src => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height); }));
      let n = 0, box = [1e9, 1e9, 0, 0]; const [p, q] = px;
      for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) > 24) { n++; const x = (i / 4) % p.width, y = Math.floor(i / 4 / p.width); box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]; }
      return { n, box };
    }, [uri(a), uri(b)]);
    console.log(file, r.n ? `${r.n} píxeles distintos en ${r.box}` : 'idéntica');
  }
  await browser.close();
})();
