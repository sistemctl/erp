// Capturas de la demostración: node shots.cjs <carpeta> [modulos] [anchos] [rol] [motor]
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const [out, mods = 'inventario,pos,caja,reparaciones,instalaciones,dashboard,ventas,facturacion,cartera,compras,clientes', widths = '390', rol = 'superadmin', engine = 'chromium'] = process.argv.slice(2);
(async () => {
  const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
  fs.mkdirSync(out, { recursive: true });
  const browser = await engines[engine].launch();
  for (const width of widths.split(',').map(Number)) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'es-CO', hasTouch: width < 992, reducedMotion: 'reduce' });
    await context.addInitScript(s => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', 'light'); }, lab.sesiones[rol]);
    const queue = mods.split(',');
    await Promise.all(Array.from({ length: Number(process.env.SHOT_PAGES) || 4 }, async () => {
      const page = await context.newPage();
      page.on('pageerror', e => console.log('ERROR JS', width, page.url().split('#')[1], e.message));
      for (let mod; (mod = queue.shift());) {
        await page.goto(`${lab.base}/#/${mod}`); await page.waitForTimeout(300); await page.waitForFunction(() => { const m = document.querySelector('#main-content'); return m && !/Cargando módulo/.test(m.textContent) && m.textContent.trim().length > 20 && m.getAttribute('aria-busy') !== 'true'; }, null, { timeout: 15000 }); await page.waitForTimeout(700);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 0) console.log('DESBORDE', width, mod, over);
        await page.screenshot({ path: path.join(out, `${mod}-${width}.png`) });
      }
    }));
    await context.close();
  }
  await browser.close(); console.log('Capturas listas');
})().catch(e => { console.error(e); process.exitCode = 1; });
