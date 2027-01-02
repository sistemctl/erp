// Panel izquierdo y barra inferior: node verify.menu.cjs [chromium|webkit] [filtro]. Capturas en /tmp/menu-<motor>. Las escrituras se interceptan.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const [engine = 'chromium', only = ''] = process.argv.slice(2);
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
const out = `/tmp/menu-${engine}`; fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const TITULOS = { dashboard: 'Inicio', pos: 'Punto de venta', caja: 'Caja', reparaciones: 'Reparaciones', inventario: 'Inventario', ventas: 'Ventas', cotizaciones: 'Cotizaciones', clientes: 'Clientes', tradein: 'Trade-In', rma: 'Garantía / RMA', instalaciones: 'Instalaciones', facturacion: 'Facturación', cartera: 'Cartera', compras: 'Compras', proveedores: 'Proveedores', nomina: 'Nómina', rentabilidad: 'Rentabilidad', reportes: 'Reportes', config: 'Configuración', series: 'Series / IMEI' };
async function abrir(b, { width = 1440, height = 844, rol = 'superadmin', tema = 'light', hash = 'cartera' } = {}) {
  const c = await b.newContext({ viewport: { width, height }, locale: 'es-CO', hasTouch: width < 992, reducedMotion: 'reduce' });
  await c.addInitScript(([s, t]) => { if (!localStorage.getItem('token') && !sessionStorage.getItem('listo')) { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', t); sessionStorage.setItem('listo', '1'); } }, [lab.sesiones[rol], tema]);
  const p = await c.newPage(); const errores = []; p.on('pageerror', e => errores.push(e.message));
  await p.route('**/api/**', r => (r.request().method() === 'GET' ? r.continue() : r.fulfill({ json: {} })));
  await p.goto(`${lab.base}/#/${hash}`); await p.waitForSelector(width < 992 ? '.m-nav a' : '#sidebar-menu a'); return { p, c, errores };
}
const ir = async (p, m) => { await p.evaluate(h => { location.hash = h; }, `#/${m}`); await p.waitForFunction(h => document.querySelector(`#sidebar-menu .active [data-hash="#/${h}"]`) || h === 'series', m); await p.waitForSelector('#main-content h1:visible', { timeout: 8000 }); };
// Recargar con consultas en curso las cancela, y WebKit lo informa como error de la página.
const recargar = async p => { await p.waitForFunction(() => document.querySelector('#main-content')?.getAttribute('aria-busy') !== 'true'); await p.waitForTimeout(900); await p.reload(); };
const ancho = p => p.evaluate(() => Math.round(document.querySelector('#sidebar-container').getBoundingClientRect().width));
const esperaAncho = (p, w) => p.waitForFunction(w => Math.round(document.querySelector('#sidebar-container').getBoundingClientRect().width) === w && Math.round(document.querySelector('.page-wrapper').getBoundingClientRect().left) === w, w, { timeout: 4000 });
const dentro = (p, s) => p.locator(s).first().evaluate(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width > 0; });
const CASOS = {
  async unTitulo(b) {
    await Promise.all([[1440, 844], [992, 700]].map(async ([width, height]) => {
      const { p, c, errores } = await abrir(b, { width, height });
      for (const [m, t] of Object.entries(TITULOS)) {
        await ir(p, m); await p.waitForTimeout(150);
        const r = await p.evaluate(() => ({ h1: [...document.querySelectorAll('h1')].filter(e => e.getClientRects().length).map(e => e.textContent.trim()), barra: getComputedStyle(document.querySelector('.erp-topbar')).display, sobra: document.documentElement.scrollWidth - innerWidth, visible: (() => { const a = document.querySelector('#sidebar-menu .active a'); if (!a) return true; const r = a.getBoundingClientRect(), l = document.querySelector('#sidebar-menu').getBoundingClientRect(); return r.top >= l.top - 1 && r.bottom <= l.bottom + 1; })() }));
        assert.deepEqual(r.h1, [t], `${m} ${width}`); assert.equal(r.barra, 'none'); assert.ok(r.sobra <= 0, `desborde ${m} ${width}`); assert.ok(r.visible, `módulo activo a la vista: ${m} ${width}`);
      }
      assert.deepEqual(errores, []); await c.close();
    }));
  },
  async gruposYCompacto(b) {
    const { p, errores } = await abrir(b, { height: 1080, hash: 'inventario' }); const g = '[data-grupo="finanzas"]';
    assert.equal(await p.locator('.side__toggle[aria-expanded="false"]').count(), 0, 'en pantalla alta todo abierto'); await p.click(`${g} .side__toggle`); assert.equal(await p.locator(`${g} li:visible`).count(), 0);
    await recargar(p); await p.waitForSelector('#sidebar-menu a'); assert.equal(await p.locator(`${g} li:visible`).count(), 0, 'recuerda el grupo cerrado');
    await ir(p, 'cartera'); assert.ok(await p.locator(`${g} li:visible`).count(), 'abre el grupo del módulo activo'); await recargar(p); await p.waitForSelector('#sidebar-menu a');
    const antes = await ancho(p); await p.click('#menu-compactar'); await esperaAncho(p, 68); assert.equal(await p.locator('#sidebar-menu li:visible').count(), 19, 'todos los iconos'); assert.equal(await p.locator('#sidebar-menu [data-hash="#/caja"]').getAttribute('title'), 'Caja');
    await p.screenshot({ path: `${out}/compacto.png` }); await recargar(p); await p.waitForSelector('#sidebar-menu a'); await esperaAncho(p, 68);
    await p.click('.side__user-btn'); assert.ok(await dentro(p, '.side__user .dropdown-menu.show'), 'menú de usuario a la vista'); await p.keyboard.press('Escape'); await p.click('#menu-compactar'); await esperaAncho(p, antes); assert.deepEqual(errores, []);
  },
  async nombreCompleto(b) {
    const logo = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38"><rect width="38" height="38"/></svg>');
    await Promise.all([['Servitec Gamers', logo, 2], ['Star System BPO', null, 1], ['Star System BPO', logo, 2], ['Comunicaciones del Caribe', logo, 2]].map(async ([empresa, logoUrl, lineas], i) => {
      const { p, c, errores } = await abrir(b, { width: i % 2 ? 992 : 1440, tema: i % 2 ? 'dark' : 'light', hash: 'clientes' });
      await p.route('**/api/config/**', async r => { const u = r.request().url(); if (!/config\/(branding|sistema)/.test(u)) return r.continue(); const a = await r.fetch(); await r.fulfill({ response: a, json: { ...(await a.json()), empresa, logoUrl } }); });
      await recargar(p); await p.waitForFunction(n => document.querySelector('.side__head .navbar-brand')?.textContent.replace(/\s+/g, ' ').trim() === n, empresa); await p.evaluate(() => document.fonts.ready);
      const r = await p.evaluate(() => { const e = document.querySelector('.side__head .navbar-brand a > div > div'), t = e.getBoundingClientRect(), h = document.querySelector('.side__head').getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); return { corte: Math.max(e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight), lineas: new Set([...g.getClientRects()].filter(x => x.width > 1).map(x => Math.round(x.top / 8))).size, cabe: t.top >= h.top && t.bottom <= h.bottom && t.right <= document.querySelector('#menu-compactar').getBoundingClientRect().left }; });
      await p.locator('.side__head').screenshot({ path: `${out}/nombre-${i}.png` });
      assert.ok(r.corte <= 1, `${empresa} cortado ${JSON.stringify(r)}`); assert.ok(r.cabe, `${empresa} se sale`); assert.equal(r.lineas, lineas, `${empresa}: líneas`); assert.deepEqual(errores, []); await c.close();
    }));
  },
  async buscar(b) {
    const { p, errores } = await abrir(b, { height: 700 }); await p.fill('#menu-buscar', 'nomina'); assert.deepEqual((await p.locator('#sidebar-menu li:visible').allInnerTexts()).map(t => t.trim()), ['Nómina']); await p.keyboard.press('Enter'); await p.waitForFunction(() => location.hash === '#/nomina'); assert.equal(await p.inputValue('#menu-buscar'), '');
    await p.fill('#menu-buscar', 'zzz'); assert.ok(await p.locator('#menu-vacio').isVisible()); await p.keyboard.press('Escape'); assert.ok(!(await p.locator('#menu-vacio').isVisible())); assert.deepEqual(errores, []);
  },
  async accionesTemaYSalida(b) {
    const { p, errores } = await abrir(b); await p.click('.side__quick [data-quick-trigger]'); assert.ok(await dentro(p, '.side__quick .dropdown-menu.show')); await p.screenshot({ path: `${out}/acciones.png` });
    await p.click('.side__quick [data-quick-action="egreso"]'); await p.waitForSelector('.modal.show', { timeout: 8000 }); assert.ok(p.url().includes('#/caja')); await p.keyboard.press('Escape'); await p.waitForTimeout(600);
    await p.evaluate(() => { location.hash = '#/cartera'; }); await recargar(p); await p.click('.side__theme .erp-theme-btn:visible'); assert.equal(await p.getAttribute('body', 'data-bs-theme'), 'dark'); assert.equal(await p.locator('.side__theme .erp-theme-btn:visible').count(), 1); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/oscuro.png` });
    await p.click('.side__user-btn'); assert.ok(await dentro(p, '.side__user .dropdown-menu.show')); await p.click('.side__user [data-logout]'); await p.waitForSelector('input[type=password]'); assert.equal(await p.locator('.menu-compacto, #sidebar-container').count(), 0); assert.deepEqual(errores, []);
  },
  async roles(b) {
    const barra = { superadmin: ['Vender', 'Caja', 'Inventario', 'Taller', 'Inicio'], admin: ['Vender', 'Caja', 'Inventario', 'Taller', 'Inicio'], gerente_sede: ['Vender', 'Caja', 'Inventario', 'Taller', 'Inicio'], cajero: ['Vender', 'Caja', 'Taller', 'Clientes', 'Más'], tecnico: ['Taller', 'Instalar', 'Garantía'], contador: ['Inicio', 'Caja', 'Ventas', 'Reportes'] };
    const total = { superadmin: 19, admin: 18, gerente_sede: 17, cajero: 9, tecnico: 3, contador: 9 };
    for (const rol of Object.keys(barra).filter(r => lab.sesiones[r])) {
      const hash = rol === 'tecnico' ? 'reparaciones' : 'caja'; const [d, m] = await Promise.all([abrir(b, { rol, hash }), abrir(b, { rol, hash, width: 390 })]);
      const links = await d.p.locator('#sidebar-menu a').evaluateAll(l => l.map(a => a.dataset.hash)); assert.equal(links.length, total[rol], rol); assert.equal(new Set(links).size, links.length, `${rol}: repetidos`);
      assert.deepEqual((await m.p.locator('.m-nav__item').allInnerTexts()).map(t => t.trim()), barra[rol], rol);
      assert.equal(await m.p.locator('.m-menu:visible').count(), rol === 'tecnico' ? 0 : 1); if (rol !== 'tecnico') assert.equal(await m.p.locator('.m-drawer a.nav-link').count(), total[rol], `${rol}: menú del celular`);
      assert.deepEqual([...d.errores, ...m.errores], []); await d.c.close(); await m.c.close();
    }
  },
  async celular(b) {
    await Promise.all([[320, 'dark'], [390, 'light'], [820, 'light']].map(async ([width, tema]) => {
      const { p, errores } = await abrir(b, { width, tema }); assert.equal(await p.locator('#sidebar-container:visible').count(), 0, 'un solo panel'); await p.waitForTimeout(700);
      const h1 = await p.evaluate(() => [...document.querySelectorAll('.erp-header__main')].some(e => e.getBoundingClientRect().width > 2)); assert.ok(!h1, 'título sin repetir'); await p.screenshot({ path: `${out}/celular-${width}.png` });
      await p.click('.m-nav [data-hash="#/dashboard"]'); await p.waitForSelector('#m-dash:not([aria-busy])'); assert.equal(await p.locator('.m-nav .is-active').innerText().then(t => t.trim()), 'Inicio');
      await p.click('.erp-topbar [data-quick-trigger]'); assert.ok(await dentro(p, '.erp-topbar .erp-quick-actions-menu.show')); await p.click('.erp-topbar [data-quick-action="abono"]'); await p.waitForFunction(() => location.hash.startsWith('#/cartera')); assert.deepEqual(errores, []);
    }));
  },
  async cambioDeAncho(b) {
    const { p, errores } = await abrir(b, { hash: 'dashboard' }); await p.waitForSelector('#m-dash:not([aria-busy])'); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300); assert.ok(await p.locator('.m-nav').isVisible()); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.setViewportSize({ width: 1440, height: 844 }); await p.waitForTimeout(300); assert.ok(await p.locator('#sidebar-container').isVisible()); assert.equal(await p.locator('.erp-topbar:visible, .m-nav:visible').count(), 0); assert.deepEqual(errores, []);
  }
};
(async () => {
  const browser = await engines[engine].launch(); let ok = 0, mal = 0; const cola = Object.entries(CASOS).filter(([n]) => n.includes(only));
  await Promise.all([0, 1].map(async () => { for (let c; (c = cola.shift());) { try { await c[1](browser); ok++; } catch (e) { mal++; console.log(`FALLA ${c[0]}: ${String(e.message).split('\n').slice(0, 8).join(' ').slice(0, 500)}`); } } }));
  console.log(`Menú ${engine}: ${ok} correctas, ${mal} fallos`); await browser.close(); process.exit(mal ? 1 : 0);
})();
