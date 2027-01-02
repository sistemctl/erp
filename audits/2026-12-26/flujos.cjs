// Capturas y comprobación de recorridos en teléfono: node flujos.cjs <carpeta> [motor] [filtro]. Nada se guarda.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const [out, engine = 'chromium', only = ''] = process.argv.slice(2);
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
const tap = (p, s, i = 0) => p.locator(s).locator('visible=true').nth(i).click();
const pausa = p => p.waitForTimeout(450);
const F = {
  async 'filtros-ventas'(p, s) { assert.equal(await p.locator('#tab-historial-ventas select:visible, .erp-filter-card select:visible').count(), 0); await tap(p, '[data-m-filters]'); await s('abierto'); assert.ok(await p.locator('.erp-filter-card select:visible').count() > 0); assert.equal(await p.locator('[data-m-filters]:visible').first().getAttribute('aria-expanded'), 'true'); await tap(p, '.erp-filter-submit'); await p.waitForFunction(() => !document.querySelector('.erp-filter-card.is-open')); },
  async 'detalle-ventas'(p, s) { await tap(p, 'tr:has([data-m="detail"]) [data-m="title"]'); await s('desplegada'); assert.ok(await p.locator('.is-expanded [data-m="detail"]:visible').count() > 0); },
  async 'encabezado-inventario'(p, s) { await tap(p, '.erp-header__actions > .m-more'); await p.waitForSelector('.m-sheet.show .m-sheet__option'); await pausa(p); await s('acciones'); },
  async 'filtros-inventario'(p, s) { await tap(p, '[data-m-filters]'); await s('abierto'); },
  async 'producto-inventario'(p, s) { await tap(p, '.erp-header__actions .btn-primary'); await p.waitForSelector('.modal.show'); await pausa(p); await s('formulario'); const b = await p.evaluate(() => { const b = [...document.querySelectorAll('.modal.show .modal-footer .btn-primary, .modal.show [type="submit"]')].find(e => e.offsetParent)?.getBoundingClientRect(); return b && b.bottom <= innerHeight && b.top >= 0; }); assert.ok(b, 'Guardar siempre visible'); },
  async 'venta-pos'(p, s) { for (const i of [0, 3, 5]) { await tap(p, '.btn-add-prod:not([disabled])', i); await p.waitForTimeout(200); for (let k = 0; k < 2 && await p.locator('.modal.show').count(); k++) { await p.keyboard.press('Escape'); await pausa(p); } } await s('agregados'); await tap(p, '#pos-mobile-cart-toggle'); await pausa(p); await s('carrito'); assert.ok(await p.locator('.pos-cart-line:visible').count() > 0, 'líneas'); await tap(p, '#pos-checkout-btn'); await pausa(p); await s('cobro'); assert.ok(await p.locator('#checkout-submit-btn:visible').count(), 'botón de cobro'); },
  async 'etapas-reparaciones'(p, s) { await tap(p, '.btn-mover-orden'); await p.waitForSelector('.m-sheet.show .m-sheet__option'); await pausa(p); await s('etapa'); assert.equal(await p.locator('.m-sheet__option').count(), 6); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.m-sheet:not(#mobile-modules-modal)')); await tap(p, '.m-stage', 1); assert.equal(await p.locator('.rep-kanban-col:visible').count(), 1); await tap(p, '.m-stage', 0); await tap(p, '.rep-card .rep-card__equipo'); await p.waitForSelector('.modal.show'); await pausa(p); await s('detalle'); },
  async 'orden-reparaciones'(p, s) { await tap(p, '#btn-nueva-orden'); await p.waitForSelector('.modal.show'); await pausa(p); await s('nueva'); },
  async 'detalle-instalaciones'(p, s) { await tap(p, '[data-m="title"]'); await p.waitForSelector('.modal.show'); await pausa(p); await s('abierta'); },
  async 'camara-instalaciones'(p, s) { await tap(p, '[data-m="title"]'); await p.waitForSelector('.modal.show [data-m-scan]'); await pausa(p); await p.locator('[data-m-scan="mat-scan"]').scrollIntoViewIfNeeded(); await s('campo'); },
  async 'camara-compras'(p, s) { await tap(p, '.nav-tabs .nav-link', 1); await pausa(p); await p.locator('[data-m-scan="oc-scan"]').scrollIntoViewIfNeeded(); await s('campo'); },
  async 'camara-tradein'(p, s) { await p.locator('[data-m-scan="ti-imei"]').scrollIntoViewIfNeeded(); await s('campo'); },
  async 'camara-reparaciones'(p, s) { await tap(p, '#btn-nueva-orden'); await p.waitForSelector('.modal.show'); await pausa(p); await p.locator('[data-m-scan="eq-imei"]').scrollIntoViewIfNeeded(); await s('campo'); assert.ok(await p.evaluate(() => { const b = document.querySelector('#modal-orden-reparacion .modal-footer').getBoundingClientRect(); return b.top > innerHeight / 2 && b.bottom <= innerHeight + 1; }), 'botones fijos abajo al desplazarse'); },
  async 'camara-series'(p, s) { await s('campo'); },
  async 'detalle-compras'(p, s) { await tap(p, '[data-m="title"]'); await p.waitForSelector('.modal.show'); await pausa(p); await s('abierta'); },
  async 'pestanas-caja'(p, s) { await tap(p, '.nav-tabs .nav-link', 3); await pausa(p); await s('movimientos'); assert.ok(await p.evaluate(() => { const r = document.querySelector('.nav-tabs .nav-link.active').getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }), 'pestaña a la vista'); await tap(p, '.nav-tabs .nav-link', 1); await pausa(p); await s('historial'); },
  async 'retiro-caja'(p, s) { await tap(p, '#btn-pos-egreso'); await p.waitForSelector('.modal.show'); await pausa(p); await s('formulario'); },
  async 'abono-cartera'(p, s) { await tap(p, 'td .m-more'); await p.waitForSelector('.m-sheet.show .m-sheet__option'); await pausa(p); await s('acciones'); await p.locator('.m-sheet__option', { hasText: 'Abonar' }).click(); await p.waitForSelector('.modal.show:not(.m-sheet)'); await pausa(p); await s('abono'); },
  async 'nombre-cartera'(p, s) { const malo = '<img src=x onerror="window.__ejecutado=1">'; await p.route('**/api/cartera*', async r => { const x = await r.fetch(); const d = await x.json(); d[0].pagadorExterno = malo; d[1].cliente.nombre = malo; await r.fulfill({ response: x, json: d }); }); await p.reload(); await p.waitForSelector('.btn-ver-cpc', { state: 'attached' }); await pausa(p); assert.equal(await p.evaluate(() => window.__ejecutado), undefined, 'código ejecutado desde un nombre'); assert.equal(await p.getByText('<img src=x', { exact: false }).count() >= 2, true, 'se muestra como texto'); await tap(p, '[data-m="title"]', 1); await p.waitForSelector('.modal.show'); await pausa(p); assert.equal(await p.evaluate(() => window.__ejecutado), undefined); },
  async 'tarjeta-clientes'(p, s) { await tap(p, '[data-m="title"]'); await p.waitForSelector('.modal.show'); await pausa(p); await s('ficha'); }
};
(async () => {
  fs.mkdirSync(out, { recursive: true }); const browser = await engines[engine].launch(); let ok = 0; const fails = [];
  const queue = Object.keys(F).filter(k => k.includes(only));
  await Promise.all(Array.from({ length: 4 }, async () => { for (let name; (name = queue.shift());) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-CO', hasTouch: true, reducedMotion: 'reduce' });
    await context.addInitScript(s => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', 'light'); }, lab.sesiones.superadmin);
    await context.route('**/api/**', r => ['GET', 'HEAD'].includes(r.request().method()) ? r.continue() : r.fulfill({ status: 503, json: { error: 'Fallo simulado' } }));
    const page = await context.newPage(); page.setDefaultTimeout(8000); const errors = []; page.on('pageerror', e => errors.push(e.message));
    try {
      const mod = name.split('-').pop(); await page.goto(`${lab.base}/#/${mod}`);
      await page.waitForFunction(() => { const m = document.querySelector('#main-content'); return m && !/Cargando módulo/.test(m.textContent) && m.textContent.trim().length > 20 && m.getAttribute('aria-busy') !== 'true'; }); await page.waitForTimeout(700);
      await F[name](page, async paso => { await page.screenshot({ path: path.join(out, `${name}-${paso}.png`) }); const o = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(o <= 0, `${paso}: desborde ${o}px`); });
      assert.deepEqual(errors, []); ok++;
    } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 5).join(' ')}`); await page.screenshot({ path: path.join(out, `FALLO-${name}.png`) }).catch(() => {}); }
    await context.close();
  } }));
  await browser.close(); console.log(`Recorridos ${engine}: ${ok} correctos, ${fails.length} fallos`); for (const f of fails) console.log('  FALLO', f); process.exitCode = fails.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
