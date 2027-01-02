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
    // SHOT_FRONT: compara otra compilación de la interfaz contra el mismo servidor y los mismos datos.
    if (process.env.SHOT_FRONT) await context.route(url => url.origin === new URL(lab.base).origin && !url.pathname.startsWith('/api/'), (route, request) => {
      const file = path.join(process.env.SHOT_FRONT, path.normalize(new URL(request.url()).pathname)); const existe = fs.existsSync(file) && fs.statSync(file).isFile();
      return existe ? route.fulfill({ path: file }) : new URL(request.url()).pathname === '/' ? route.fulfill({ path: path.join(process.env.SHOT_FRONT, 'index.html') }) : route.continue();
    });
    const queue = mods.split(',');
    await Promise.all(Array.from({ length: Number(process.env.SHOT_PAGES) || 4 }, async () => {
      const page = await context.newPage();
      page.on('pageerror', e => console.log('ERROR JS', width, page.url().split('#')[1], e.message));
      for (let mod; (mod = queue.shift());) {
        await page.goto(`${lab.base}/#/${mod}`); await page.waitForTimeout(300); await page.waitForFunction(() => { const m = document.querySelector('#main-content'); return m && !/Cargando módulo/.test(m.textContent) && m.textContent.trim().length > 20 && m.getAttribute('aria-busy') !== 'true'; }, null, { timeout: 15000 }); await page.waitForTimeout(700);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 0) console.log('DESBORDE', width, mod, over);
        // Solo se guarda cuando dos capturas seguidas coinciden: fuentes y datos ya asentados.
        const shot = () => page.screenshot({ fullPage: process.env.SHOT_FULL === '1' });
        await page.evaluate(() => document.fonts.ready); let last = await shot(), stable = false;
        for (let i = 0; i < 8 && !stable; i++) { await page.waitForTimeout(300); const next = await shot(); stable = next.equals(last); last = next; }
        if (!stable) console.log('SIN ASENTAR', width, mod);
        fs.writeFileSync(path.join(out, `${mod}-${width}.png`), last);
      }
    }));
    await context.close();
  }
  await browser.close(); console.log('Capturas listas');
})().catch(e => { console.error(e); process.exitCode = 1; });
