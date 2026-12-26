// Comprobación de la base móvil contra lab.cjs. Las escrituras se interceptan: no guardan nada.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
const engine = process.argv[2] || 'chromium';
const TODOS = ['dashboard', 'pos', 'ventas', 'clientes', 'reparaciones', 'rma', 'instalaciones', 'rentabilidad', 'reportes', 'inventario', 'facturacion', 'caja', 'nomina', 'compras', 'proveedores', 'cotizaciones', 'tradein', 'cartera', 'config', 'series'];
let ok = 0; const fails = []; const avisos = []; const abiertas = [];
// Al fallar anota avisos HTTP, peticiones sin responder y qué tapa la pantalla, para distinguir un defecto de una máquina saturada.
const check = async (name, fn) => { try { await fn(); ok++; } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 4).join(' ')}\n     ${JSON.stringify({ avisos: avisos.slice(-4), estados: (await Promise.all(abiertas.map(a => Promise.race([a(), new Promise(z => setTimeout(z, 1500))])))).filter(x => x && (x.pendientes.length || x.pantalla?.ocupada === 'true' || x.pantalla?.fondos)) })}`); } };
(async () => {
  const browser = await engines[engine].launch();
  const open = async (rol, width, theme = 'light') => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'es-CO', hasTouch: width < 992, reducedMotion: 'reduce' });
    await context.addInitScript(([s, t]) => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', t); }, [lab.sesiones[rol], theme]);
    const writes = [];
    await context.route('**/api/**', async route => {
      if (['GET', 'HEAD'].includes(route.request().method())) return route.continue();
      writes.push(route.request().url()); await new Promise(r => setTimeout(r, 400));
      return route.fulfill({ status: 503, json: { error: 'Fallo simulado' } });
    });
    const page = await context.newPage(); page.setDefaultTimeout(10000); const errors = [];
    const enCurso = new Map(); page.on('request', q => enCurso.set(q, Date.now())); for (const ev of ['requestfinished', 'requestfailed']) page.on(ev, q => enCurso.delete(q));
    page.on('response', q => { if (q.status() >= 400) avisos.push(`${q.status()} ${new URL(q.url()).pathname}`); });
    abiertas.push(async () => ({ pendientes: [...enCurso].filter(([q]) => !q.url().includes('event')).map(([q, t]) => `${new URL(q.url()).pathname} ${Date.now() - t}ms`).slice(0, 5), pantalla: await page.evaluate(() => { const b = document.querySelector('#btn-crear-cliente')?.getBoundingClientRect(); const e = b && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { hash: location.hash, ocupada: document.querySelector('#main-content')?.getAttribute('aria-busy'), encima: e && (e.id || String(e.className)), modales: [...document.querySelectorAll('.modal')].filter(m => getComputedStyle(m).display !== 'none').map(m => m.id || m.className), fondos: document.querySelectorAll('.modal-backdrop').length }; }).catch(() => null) }));
    page.on('pageerror', e => errors.push(`${page.url().split('#')[1]}: ${e.message}`));
    return { context, page, writes, errors };
  };
  const go = async (page, mod) => {
    await page.goto(`${lab.base}/#/${mod}`);
    await page.waitForFunction(m => location.hash.startsWith('#/' + m) && !/Cargando módulo/.test(document.querySelector('#main-content')?.textContent || 'Cargando módulo') && document.querySelector('#main-content').textContent.trim().length > 20, mod, { timeout: 15000 });
    await page.waitForTimeout(150); await page.waitForFunction(() => document.querySelector('#main-content')?.getAttribute('aria-busy') !== 'true', null, { timeout: 8000 }); await page.waitForTimeout(80);
  };
  const views = async (width, theme, mods) => {
    const s = await open('superadmin', width, theme);
    for (const mod of mods) await check(`${width}/${theme}/${mod}`, async () => {
      await go(s.page, mod);
      const r = await s.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, nav: getComputedStyle(document.querySelector('.m-nav')).display, small: [...document.querySelectorAll('.m-nav__item,.m-more,.erp-topbar-actions button')].filter(e => e.offsetParent && (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44)).length, title: document.querySelector('#topbar-module-title')?.textContent, sinDeclarar: [...document.querySelectorAll('#main-content table')].filter(t => t.tHead && !t.closest('.cot-doc,.factura-print-host,.pos-receipt-print-host,.d-print-block') && !t.matches('[data-m-cards],[data-m-scroll]')).map(t => t.className), celdas: [...document.querySelectorAll('table[data-m-cards] > tbody > tr > td:not([data-m]):not([colspan])')].length, antiguo: document.querySelectorAll('.erp-mobile-record-toggle,.erp-mobile-filter-toolbar,.erp-mobile-action-menu').length }));
      assert.ok(r.over <= 0, `desborde ${r.over}px`); assert.equal(r.nav === 'none', width >= 992, 'barra'); if (width < 992) assert.equal(r.small, 0, 'botones pequeños'); assert.ok(r.title, 'título'); assert.deepEqual(r.sinDeclarar, [], 'tablas sin declarar'); assert.equal(r.celdas, 0, 'celdas sin declarar'); assert.equal(r.antiguo, 0, 'conversión antigua');
    });
    await check(`${width}/${theme}/sin errores JS`, () => assert.deepEqual(s.errors, []));
    await s.context.close();
  };
  const roles = async () => {
    const esperados = { superadmin: 5, admin: 5, gerente_sede: 5, cajero: 5, contador: 5, tecnico: 3 };
    for (const [rol, total] of Object.entries(esperados)) await check(`rol ${rol}`, async () => {
      const s = await open(rol, 360); await s.page.goto(lab.base); await s.page.waitForSelector('.m-nav__item');
      assert.equal(await s.page.locator('.m-nav__item').count(), total);
      if (rol !== 'tecnico') {
        await s.page.click('#mobile-more-btn'); await s.page.waitForSelector('#mobile-modules-modal.show');
        const lateral = await s.page.locator('#sidebar-menu a.nav-link').count();
        assert.equal(await s.page.locator('#mobile-modules-modal li:visible').count(), lateral, 'módulos visibles en Más');
        await s.page.fill('#mobile-module-search', 'garantia');
        assert.equal(await s.page.locator('#mobile-modules-modal li:visible').count(), rol === 'contador' ? 0 : 1, 'búsqueda sin tilde');
      }
      assert.deepEqual(s.errors, []); await s.context.close();
    });
  };
  const acciones = async () => {
    const s = await open('admin', 390);
    await check('acciones de tarjeta', async () => {
      await go(s.page, 'inventario'); await s.page.locator('td .m-more:visible').first().click();
      await s.page.waitForSelector('.m-sheet.show .m-sheet__option');
      assert.deepEqual(await s.page.locator('.m-sheet.show .m-sheet__option').allInnerTexts(), ['Etiqueta', 'Editar', 'Eliminar']);
      assert.equal(await s.page.locator('.modal.show').count(), 1, 'la tarjeta no debe abrirse a la vez');
      await s.page.waitForTimeout(500); assert.ok(await s.page.evaluate(() => document.querySelector('.m-sheet.show .modal-dialog').getBoundingClientRect().height < innerHeight / 2), 'hoja compacta');
      await s.page.locator('.m-sheet__option', { hasText: 'Editar' }).click();
      await s.page.waitForFunction(() => document.querySelector('.modal.show:not(.m-sheet)'), null, { timeout: 5000 });
      assert.equal(await s.page.locator('.m-sheet:not(#mobile-modules-modal)').count(), 0, 'hoja retirada');
    });
    await check('doble envío', async () => {
      await go(s.page, 'clientes'); await s.page.locator('button:visible', { hasText: 'Crear cliente' }).first().click();
      const form = s.page.locator('.modal.show #form-cliente'); await form.waitFor();
      await form.evaluate(f => { for (const e of f.elements) if (e.required && !e.value && e.tagName !== 'SELECT') e.value = e.type === 'email' ? 'a@example.invalid' : e.type === 'number' ? '1' : 'Prueba'; });
      s.writes.length = 0; await form.evaluate(f => { f.requestSubmit(); setTimeout(() => f.requestSubmit(), 60); setTimeout(() => f.requestSubmit(), 200); });
      await s.page.waitForTimeout(1300); assert.equal(s.writes.length, 1, `envíos: ${s.writes.length}`);
      assert.ok(await form.evaluate(f => [...f.elements].some(e => e.value === 'Prueba')), 'borrador conservado');
    });
    await check('tema desde el menú', async () => {
      await go(s.page, 'clientes').catch(() => {}); await s.page.reload(); await s.page.waitForSelector('.erp-user-chip');
      await s.page.click('.erp-user-chip'); await s.page.click('.m-theme [data-theme="dark"]');
      assert.equal(await s.page.getAttribute('body', 'data-bs-theme'), 'dark');
    });
    await check('acciones sin errores JS', () => assert.deepEqual(s.errors, [])); await s.context.close();
  };
  const mitades = [TODOS.slice(0, 10), TODOS.slice(10)];
  await Promise.all([...[[360, 'light'], [390, 'dark'], [768, 'light'], [1440, 'light']].flatMap(([w, t]) => mitades.map(m => views(w, t, m))), roles(), acciones()]);
  await browser.close();
  console.log(`${engine}: ${ok} correctas, ${fails.length} fallos`); for (const f of fails) console.log('  FALLO', f);
  process.exitCode = fails.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
