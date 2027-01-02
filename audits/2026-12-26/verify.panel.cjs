// Panel móvil con datos simulados: node verify.panel.cjs [chromium|webkit] [filtro]. Capturas en /tmp/panel-<motor>.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const [engine = 'chromium', only = ''] = process.argv.slice(2);
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
const out = `/tmp/panel-${engine}`; fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const MALO = '<img src=x onerror="window.__ejecutado=1">';
const dia = n => { const d = new Date(Date.now() - n * 864e5); return d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }); };
const V = [820, 1240, 560, 1980, 1430, 0, 2310, 1100, 940, 1760, 2050, 380, 0, 1490, 1210, 890, 1640, 2480, 1330, 0, 720, 1580, 1120, 1900, 860, 2240, 0, 1370, 1690, 2145];
const G = [120, 0, 890, 210, 0, 0, 640, 90, 1300, 0, 330, 150, 0, 410, 0, 260, 980, 0, 120, 0, 75, 540, 0, 310, 1420, 180, 0, 95, 620, 385];
const mes = V.map((v, i) => ({ fecha: dia(29 - i), ventas: v * 1000, gastoTotal: G[i] * 1000 }));
const ano = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 11 + i); return { fecha: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, ventas: V[i] * 21000, gastoTotal: G[i + 6] * 16000 }; });
const suma = (l, k) => l.reduce((s, f) => s + f[k], 0);
const series = { hoy: mes.slice(-1), semana: mes.slice(-7), mes, 'año': ano };
const kpis = p => { const v = suma(series[p], 'ventas'), g = suma(series[p], 'gastoTotal'); return { ventasTotal: v, unidadesVendidas: 34, reparacionesActivas: 8, tiempoPromedio: 2.5, dineroEnCaja: 1245000, stockBajoCount: 4, totalCartera: 2704600, totalCarteraVencida: 214900, clientesNuevos: 6, totalGastos: g * .4, totalGastosOperativos: g * .4, totalComprasPagadas: g * .6, totalGastoEmpresa: g, pagosComprasDetalle: [{ proveedor: MALO, monto: g * .4, fecha: new Date().toISOString(), ordenRef: 'A1', fuenteFondos: 'caja_efectivo', fuenteLabel: 'Caja', pagadoPor: null, referencia: null }, { proveedor: 'Mayorista del Caribe S.A.S.', monto: g * .2, fecha: new Date().toISOString(), ordenRef: 'A2', fuenteFondos: 'otro', fuenteLabel: 'Otro', pagadoPor: null, referencia: null }], totalCompras: 0, totalOrdenesCompra: 0, totalEgresos: g, cuentasPorPagar: 2117000, resultadoNeto: v - g }; };
const claves = ['POS', 'CMP', 'CJA', 'PAG'];
const eventos = Array.from({ length: 12 }, (_, i) => ({ clave: claves[i % 4], cuando: new Date(Date.now() - i * 36e5).toISOString(), href: i === 1 ? 'javascript:alert(1)' : '#/ventas', titulo: i === 2 ? MALO : ['Vendió 1 Samsung Galaxy A56 256 GB', 'Recibió 12 Cable USB-C 1 m', 'Egreso Transporte: envío', 'Pagó a Mayorista del Caribe'][i % 4], detalle: ['María Alejandra Restrepo · V-3003', 'Mayorista · OC 91AF', 'Salida de caja', 'OC 91AF'][i % 4], monto: i % 4 === 1 ? null : 189900 + i * 1000 }));

async function abrir(browser, { width = 390, height = 844, rol = 'superadmin', tema = 'light', cambio = k => k, vacio = false, hash = '#/dashboard' } = {}) {
  const c = await browser.newContext({ viewport: { width, height }, locale: 'es-CO', timezoneId: 'America/Bogota', hasTouch: width < 992, reducedMotion: 'reduce' });
  await c.addInitScript(([s, t]) => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', t); }, [lab.sesiones[rol], tema]);
  const p = await c.newPage(); const estado = { falla: false, demora: {}, errores: [], pedidos: [] };
  p.on('pageerror', e => estado.errores.push(e.message));
  await p.route('**/api/dashboard/**', async r => {
    const u = new URL(r.request().url()); const q = u.searchParams.get('periodo'); const tipo = u.pathname.split('/dashboard/')[1]; estado.pedidos.push(`${tipo} ${q}`);
    if (tipo.startsWith('detalle')) return r.continue();
    if (estado.falla) return r.fulfill({ status: 500, json: { error: `Falla ${MALO}` } });
    if (estado.demora[q]) await new Promise(f => setTimeout(f, estado.demora[q]));
    const cuerpo = { kpis: cambio(kpis(q)), 'graficas/ventas': { periodo: q, bucket: q === 'año' ? 'month' : 'day', data: series[q] }, 'gastos-por-categoria': { totalGeneral: 1, porCategoria: [{ nombre: 'Transporte', total: 90000, cantidad: 2 }, { nombre: MALO, total: 40000, cantidad: 1 }], detalle: [] }, actividad: { alertas: [], eventos: vacio ? [] : eventos } }[tipo];
    await r.fulfill({ json: cuerpo }).catch(() => {});
  });
  await p.goto(`${lab.base}/${hash}`);
  return { p, c, estado };
}
const listo = p => p.waitForSelector('#m-dash:not([aria-busy])');
const foto = (p, n, fullPage = true) => p.screenshot({ path: `${out}/${n}.png`, fullPage });
const sinDesborde = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'desborde horizontal');
const texto = (p, s) => p.locator(s).innerText().then(t => t.replace(/\u00a0/g, ' '));

const CASOS = {
  async periodos(b) {
    const { p, estado } = await abrir(b); await listo(p);
    assert.match(await texto(p, '#m-dash-result'), /1\.760\.000/); assert.match(await texto(p, '#m-dash-note'), /Ayer: \$ 1\.070\.000/);
    assert.equal(await p.locator('.m-chart__col').count(), 7); await foto(p, 'hoy');
    for (const [id, n, nota] of [['semana', 7, /7 días anteriores: \$ 5\.947\.000|7 días anteriores: \$/], ['mes', 30, /Ventas menos/], ['año', 12, /Ventas menos/]]) {
      await p.click(`[data-m-periodo="${id}"]`); await p.waitForFunction(k => document.querySelectorAll('.m-chart__col').length === k && !document.querySelector('#m-dash[aria-busy]'), n);
      assert.match(await texto(p, '#m-dash-note'), nota); assert.equal(await p.locator(`[data-m-periodo="${id}"]`).getAttribute('aria-pressed'), 'true');
      assert.ok(p.url().includes(encodeURIComponent(id)) || p.url().includes(id)); await sinDesborde(p); await foto(p, id === 'año' ? 'anio' : id);
    }
    await p.reload(); await listo(p); assert.equal(await p.locator('.m-chart__col').count(), 12, 'recuerda el período'); assert.deepEqual(estado.errores, []);
  },
  async semanaAnterior(b) {
    const { p } = await abrir(b, { hash: '#/dashboard?periodo=semana' }); await listo(p); const prev = mes.slice(-14, -7); const v = suma(prev, 'ventas') - suma(prev, 'gastoTotal');
    assert.ok((await texto(p, '#m-dash-note')).replace(/\D/g, '').endsWith(String(v)), await texto(p, '#m-dash-note'));
  },
  async grafica(b) {
    const { p } = await abrir(b); await listo(p); await p.locator('.m-chart__col').nth(2).click(); assert.match(await texto(p, '#m-chart-in'), new RegExp((mes.at(-5).ventas / 1000).toLocaleString('es-CO')));
    await p.keyboard.press('ArrowRight'); assert.equal(await p.locator('.m-chart__col').nth(3).getAttribute('aria-pressed'), 'true'); await p.keyboard.press('End'); assert.equal(await p.evaluate(() => document.activeElement.dataset.i), '6');
    await p.click('.m-chart__table summary'); assert.equal(await p.locator('#m-chart-rows tr:visible').count(), 7);
  },
  async movimientosYSecciones(b) {
    const { p, estado } = await abrir(b); await listo(p); assert.equal(await p.locator('#m-dash-moves li:visible').count(), 5);
    await p.click('#m-dash-more'); assert.equal(await p.locator('#m-dash-moves li:visible').count(), 12);
    for (const s of await p.locator('.m-dash__fold > summary').all()) await s.click(); await sinDesborde(p); await foto(p, 'desplegado');
    assert.equal(await p.evaluate(() => window.__ejecutado), undefined, 'código ejecutado desde un nombre'); assert.ok(!(await p.locator('.m-dash__move').nth(1).getAttribute('href')).startsWith('javascript')); assert.deepEqual(estado.errores, []);
  },
  async detalle(b) {
    const { p, estado } = await abrir(b); await listo(p); await p.click('[data-dash-window="stock_bajo"] >> visible=true'); await p.waitForSelector('.dash-window__row'); await p.waitForTimeout(400); await foto(p, 'detalle', false);
    const r = await p.evaluate(() => { const m = document.querySelector('#dash-window-modal .modal-content').getBoundingClientRect(); return { abajo: Math.round(m.bottom - innerHeight), ancho: Math.round(m.width) }; }); assert.ok(Math.abs(r.abajo) <= 1 && r.ancho === 390, JSON.stringify(r));
    await p.click('#dash-window-modal .btn-close'); await p.waitForSelector('.modal.show', { state: 'detached' }).catch(() => {}); await p.waitForTimeout(400);
    await p.click('.m-dash__flow [data-dash-window="gasto_total"]'); await p.waitForSelector('#dash-window-modal.show'); await p.waitForFunction(() => !/Cargando/.test(document.querySelector('#dash-window-title').textContent)); await p.waitForTimeout(400); await p.click('#dash-window-cta'); await p.waitForTimeout(700);
    assert.ok(await p.evaluate(() => document.querySelector('#m-dash-analisis').open), 'abre el análisis'); assert.deepEqual(estado.errores, []);
  },
  async error(b) {
    const { p, estado } = await abrir(b); await listo(p); estado.falla = true; await p.click('[data-m-periodo="mes"]'); await p.waitForSelector('#m-dash-error:not([hidden])'); assert.equal(await p.locator('.m-dash__hero:visible').count(), 0); await p.waitForTimeout(400); assert.equal(await p.getByRole('button', { name: 'Reintentar' }).count(), 1, 'un solo aviso'); await foto(p, 'error', false);
    estado.falla = false; await p.click('#m-dash-retry'); await p.waitForSelector('#m-dash-body:not([hidden])'); assert.equal(await p.locator('.m-chart__col').count(), 30); assert.equal(await p.evaluate(() => window.__ejecutado), undefined); assert.deepEqual(estado.errores, []);
  },
  async errorEscritorio(b) {
    const { p, estado } = await abrir(b, { width: 1440 }); await listo(p); await foto(p, 'escritorio'); estado.falla = true; await p.click('[data-m-periodo="mes"]'); await p.waitForSelector('#m-dash-error:not([hidden])'); await foto(p, 'escritorio-error', false);
    estado.falla = false; await p.click('#m-dash-retry'); await p.waitForSelector('#m-dash-body:not([hidden])'); assert.equal(await p.locator('.m-chart__col').count(), 30);
    assert.ok(await p.locator('.m-dash__detail summary').count(), 'lista de egresos o pagos'); assert.equal(await p.locator('.m-menu:visible, .m-nav:visible').count(), 0); await sinDesborde(p);
    assert.equal(await p.evaluate(() => window.__ejecutado), undefined); assert.deepEqual(estado.errores, []);
  },
  async respuestaTardia(b) {
    const { p, estado } = await abrir(b); await listo(p); estado.demora = { mes: 1200 }; await p.click('[data-m-periodo="mes"]'); await p.click('[data-m-periodo="año"]'); await p.waitForFunction(() => document.querySelectorAll('.m-chart__col').length === 12); await p.waitForTimeout(1500);
    assert.equal(await p.locator('.m-chart__col').count(), 12, 'gana el último período pedido');
    estado.demora = { hoy: 900, semana: 900 }; await p.click('[data-m-periodo="hoy"]'); await p.evaluate(() => { location.hash = '#/clientes'; }); await p.waitForTimeout(1800); assert.deepEqual(estado.errores, [], 'salir antes de que cargue');
  },
  async menu(b) {
    await Promise.all([[390, 'light'], [320, 'dark'], [768, 'light']].map(async ([width, tema]) => {
      const { p, c, estado } = await abrir(b, { hash: '#/cartera', width, tema }); await p.waitForSelector('.m-menu:visible'); const r = await p.locator('.m-menu').boundingBox(); assert.ok(r.x < 16 && r.width >= 44 && r.height >= 44, 'botón a la izquierda'); await p.waitForTimeout(600);
      const cerrado = () => p.waitForFunction(() => !document.querySelector('.m-drawer.show, .modal-backdrop'), null, { timeout: 5000 });
      const abrirMenu = async boton => { await p.click(boton); await p.waitForSelector('.m-drawer.show'); await p.waitForFunction(() => Math.abs(document.querySelector('.m-drawer .modal-dialog').getBoundingClientRect().left) < 1); };
      await foto(p, `cabecera-${width}`, false); await abrirMenu('.m-menu'); await foto(p, `menu-${width}`, false);
      const m = await p.evaluate(() => { const r = document.querySelector('.m-drawer .modal-content').getBoundingClientRect(); const l = [...document.querySelectorAll('.m-drawer a.nav-link')]; return { alto: Math.round(r.height), ancho: r.width, hashes: l.map(a => a.dataset.hash), grupo: document.querySelector('.m-modules__group h3').textContent, primero: l[0].textContent.trim(), chicos: l.filter(a => a.getBoundingClientRect().height < 44).length, activo: document.querySelector('.m-drawer .active').textContent.trim(), lateral: [...document.querySelectorAll('#sidebar-menu a.nav-link')].map(a => a.dataset.hash) }; });
      assert.equal(m.alto, 844); assert.ok(m.ancho < width, 'deja ver la pantalla'); assert.deepEqual(m.hashes, m.lateral, 'mismo orden que el menú del computador'); assert.equal(m.grupo, 'Uso diario'); assert.equal(m.primero, 'Inicio'); assert.equal(m.chicos, 0); assert.equal(m.activo, 'Cartera'); await p.evaluate(() => { document.querySelector('.m-drawer .modal-body').scrollTop = 999; });
      await p.mouse.click(width - 8, 400); await cerrado(); await abrirMenu('.m-menu'); assert.equal(await p.evaluate(() => document.querySelector('.m-drawer .modal-body').scrollTop), 0, 'se abre desde arriba'); await p.keyboard.press('Escape'); await cerrado(); await abrirMenu('.m-menu');
      await p.evaluate(() => { const e = document.querySelector('.m-drawer .modal-body'); const f = (tipo, x) => { const ev = new Event(tipo, { bubbles: true }); const q = [{ clientX: x, clientY: 300 }]; Object.defineProperty(ev, 'touches', { value: tipo === 'touchend' ? [] : q }); Object.defineProperty(ev, 'changedTouches', { value: q }); e.dispatchEvent(ev); }; f('touchstart', 220); f('touchend', 90); }); await cerrado();
      await abrirMenu('.m-menu'); await p.click('.m-drawer [data-hash="#/dashboard"]'); await listo(p); await cerrado(); assert.equal(await texto(p, '#topbar-module-title'), 'Inicio'); await sinDesborde(p); assert.deepEqual(estado.errores, []); await c.close();
    }));
  },
  async roles(b) {
    await Promise.all(['admin', 'gerente_sede', 'contador'].map(async rol => { const { p, c, estado } = await abrir(b, { rol }); await listo(p); await sinDesborde(p); assert.deepEqual(estado.errores, [], rol); await c.close(); }));
    await Promise.all(['cajero', 'tecnico'].map(async rol => { const { p, c } = await abrir(b, { rol, hash: rol === 'cajero' ? '#/caja' : '#/reparaciones' }); await p.waitForSelector('.m-nav'); assert.equal(await p.locator('.m-menu').count(), rol === 'cajero' ? 1 : 0, rol); assert.equal(await p.locator('.m-drawer [data-hash="#/dashboard"]').count(), 0, `${rol} no ve Inicio`); await c.close(); }));
  },
  async extremos(b) {
    await Promise.all([[320, 'light', k => ({ ...k, resultadoNeto: -1204704600, ventasTotal: 1204704600, totalGastoEmpresa: 2409409200, dineroEnCaja: 104704600, totalCarteraVencida: 999888777 }), 'perdida-320'], [390, 'dark', k => k, 'oscuro'], [360, 'light', k => ({ ...k, totalCarteraVencida: 0, stockBajoCount: 0, cuentasPorPagar: 0, reparacionesActivas: 0 }), 'al-dia'], [768, 'dark', k => k, 'tableta-oscuro']].map(async ([width, tema, cambio, n]) => {
      const { p, c, estado } = await abrir(b, { width, tema, cambio, vacio: n === 'al-dia' }); await listo(p); await sinDesborde(p); await foto(p, n);
      const chicos = await p.evaluate(() => [...document.querySelectorAll('.m-dash :is(button, a, select, summary)')].filter(e => e.offsetParent && !e.matches('.m-chart__col') && (e.getBoundingClientRect().height < 43.5)).map(e => e.className || e.id || e.textContent.trim().slice(0, 20))); assert.deepEqual(chicos, [], `${n}: botones pequeños`);
      const cortado = await p.evaluate(() => [...document.querySelectorAll('.m-dash__hero *, .m-dash__alert *')].filter(e => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline' || (e.matches('strong') && e.getClientRects().length > 1)).map(e => e.className || e.tagName)); assert.deepEqual(cortado, [], `${n}: texto cortado`); assert.deepEqual(estado.errores, []); await c.close();
    }));
  },
  async giro(b) {
    const { p, estado } = await abrir(b, { width: 1200 }); await p.waitForTimeout(900); await p.setViewportSize({ width: 390, height: 844 }); await listo(p); assert.match(await texto(p, '#m-dash-result'), /1\.760\.000/); assert.deepEqual(estado.errores, []);
  }
};
(async () => {
  const browser = await engines[engine].launch(); let bien = 0; const fallos = []; const cola = Object.entries(CASOS).filter(([n]) => n.includes(only));
  await Promise.all(Array.from({ length: 3 }, async () => { for (let caso; (caso = cola.shift());) { try { await caso[1](browser); bien++; } catch (e) { fallos.push(`${caso[0]}: ${e.message.split('\n').slice(0, 6).join(' ')}`); } } }));
  await browser.close(); console.log(`Panel ${engine}: ${bien} correctas, ${fallos.length} fallos`); fallos.forEach(f => console.log('  FALLO', f)); process.exitCode = fallos.length ? 1 : 0;
})();
