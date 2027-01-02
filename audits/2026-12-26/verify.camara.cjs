// Escáner con cámara simulada: node verify.camara.cjs chromium|webkit [filtro]. La lectura es real; nada se guarda.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
const [engine = 'chromium', only = ''] = process.argv.slice(2);
const EAN = '7702004003508'; const A = '7700000000005', B = '7700000000001';
const camara = () => {
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720; const g = canvas.getContext('2d');
  let main = null, extra = null, tick = 0;
  const paint = () => { g.fillStyle = '#c9c2b4'; g.fillRect(0, 0, 1280, 720); if (extra) g.drawImage(extra, 640 - extra.width / 2, 10); if (main) g.drawImage(main, 640 - main.width / 2, 302 - main.height / 2 + (tick % 3)); g.fillStyle = tick++ % 2 ? '#777' : '#888'; g.fillRect(0, 700, 20, 20); };
  const barra = (code, format) => { if (!code) return null; const c = document.createElement('canvas'); JsBarcode(c, code, { format: format || 'CODE128', width: 2, height: 90, margin: 14, displayValue: true }); return c; };
  window.__cam = { tracks: [], pedidos: 0, modo: 'ok', show: (code, format) => { main = barra(code, format); }, extra: code => { extra = barra(code); }, encendida: () => window.__cam.tracks.some(t => t.readyState === 'live') };
  setInterval(paint, 60); paint();
  const media = {};
  media.getUserMedia = async c => {
    const cam = window.__cam; cam.pedidos++; cam.pedido = c;
    if (cam.modo === 'negado') throw new DOMException('no', 'NotAllowedError');
    if (cam.modo === 'lento') await new Promise(r => setTimeout(r, 900));
    const s = canvas.captureStream(15); cam.tracks.push(...s.getTracks()); return s;
  };
  Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true });
};
const estado = p => p.locator('.m-scan__status').textContent();
const espera = (p, re, t = 9000) => p.waitForFunction(s => new RegExp(s).test(document.querySelector('.m-scan__status')?.textContent || ''), re, { timeout: t });
const listo = p => espera(p, 'recuadro', 12000);
const apagada = async p => { await p.waitForFunction(() => !document.querySelector('.m-scan') && !window.__cam.encendida(), null, { timeout: 5000 }); };
const T = {
  async pos(p, s) {
    await p.click('#pos-camera'); await listo(p); await s('abierta'); await p.evaluate(c => __cam.show(c), A); await espera(p, '1 en el carrito'); await s('leida');
    await p.waitForTimeout(3500); assert.match(await estado(p), /1 en el carrito/, 'sostener el producto no lo suma otra vez');
    await p.evaluate(() => __cam.show('')); await p.waitForTimeout(2600); await p.evaluate(c => __cam.show(c), A); await espera(p, '2 en el carrito');
    await p.evaluate(c => __cam.show(c), B); await espera(p, '3 en el carrito');
    await p.evaluate(() => __cam.show('NOEXISTE99')); await espera(p, 'No encontrado: NOEXISTE99'); assert.equal(await p.locator('.m-scan .premium-toast').count() > 0, true, 'aviso visible sobre la cámara'); await s('no-encontrado');
    await p.click('.m-scan__done'); await apagada(p); assert.match(await p.locator('#pos-mobile-cart-toggle').innerText(), /3 productos/);
  },
  async 'inventario-buscar'(p) {
    await p.click('[data-m-scan="search-inventario"]'); await listo(p); await p.evaluate(c => __cam.show(c), A); await apagada(p);
    assert.equal(await p.inputValue('#search-inventario'), A); await p.waitForFunction(() => document.querySelectorAll('#inventario-table-body tr').length === 1);
  },
  async 'inventario-formulario'(p, s) {
    await p.click('.erp-header__actions .btn-primary'); await p.waitForSelector('.modal.show #prod-codigo'); await p.waitForTimeout(500); await s('campo');
    await p.click('[data-m-scan="prod-codigo"]'); await listo(p); await p.keyboard.press('Escape'); await apagada(p); assert.equal(await p.locator('.modal.show #prod-codigo').count(), 1, 'Escape cierra solo la cámara');
    await p.click('[data-m-scan="prod-codigo"]'); await listo(p); await p.evaluate(c => { __cam.extra('OTRO-CODIGO-1'); __cam.show(c, 'EAN13'); }, EAN); await apagada(p);
    assert.equal(await p.inputValue('#prod-codigo'), EAN, 'lee el código del recuadro, no el vecino');
  },
  async 'inventario-upc'(p) {
    await p.click('[data-m-scan="search-inventario"]'); await listo(p); await p.evaluate(() => __cam.show('036000291452', 'UPC')); await apagada(p); assert.equal(await p.inputValue('#search-inventario'), '036000291452', 'UPC de 12 dígitos, como el lector USB');
  },
  async 'series-continuo'(p, s, writes) {
    await p.click('#btn-nueva-serie'); await p.waitForSelector('.modal.show #reg-imei'); await p.waitForTimeout(400); await p.click('[data-m-scan="reg-imei"]'); await listo(p);
    await p.evaluate(() => __cam.show('356938035643801')); await espera(p, 'Leído: 356938035643801'); await p.evaluate(() => __cam.show('356938035643802')); await espera(p, 'Leído: 356938035643802');
    await p.evaluate(() => __cam.show('356938035643801')); await espera(p, 'Ya estaba'); await p.click('.m-scan__done'); await apagada(p);
    assert.equal(await p.inputValue('#reg-imei'), '356938035643801\n356938035643802'); assert.match(await p.locator('#seriales-counter').textContent(), /^2/); await s('lista');
    await p.click('#tab-continuous-mode'); await p.waitForTimeout(400); await p.evaluate(() => __cam.show('')); writes.length = 0; await p.click('[data-m-scan="reg-imei-continuous"]'); await listo(p); await p.evaluate(() => __cam.show('356938035643803')); await espera(p, 'Leído'); await p.waitForTimeout(900);
    assert.equal(writes.length, 1, 'un registro por lectura');
  },
  async 'rma-consulta'(p) { await p.click('[data-m-scan="rma-serie"]'); await listo(p); await Promise.all([p.waitForRequest(x => x.url().includes('356938035643809')), p.evaluate(() => __cam.show('356938035643809'))]); await apagada(p); },
  async 'pos-negado'(p, s) { await p.evaluate(() => { __cam.modo = 'negado'; }); await p.click('#pos-camera'); await espera(p, 'no tiene permiso'); await s('mensaje'); await p.click('.m-scan__done'); await apagada(p); await p.fill('#pos-search-input', 'cable'); },
  async 'pos-cierre-temprano'(p) { await p.evaluate(() => { __cam.modo = 'lento'; }); await p.click('#pos-camera'); await p.waitForSelector('.m-scan'); await p.click('.m-scan__btn[data-scan-close]'); await p.waitForTimeout(1300); assert.equal(await p.evaluate(() => __cam.pedidos), 1); await apagada(p); },
  async 'pos-cambio-de-pantalla'(p) { await p.click('#pos-camera'); await listo(p); assert.equal(await p.evaluate(() => __cam.encendida()), true); await p.evaluate(() => { location.hash = '#/caja'; }); await apagada(p); },
  async 'pos-sin-https'(p) { await p.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })); await p.click('#pos-camera'); await p.waitForSelector('.premium-toast'); assert.equal(await p.locator('.m-scan').count(), 0); },
  async 'pos-lector-nativo'(p, s, w, red) {
    await p.evaluate(c => { window.BarcodeDetector = class { static async getSupportedFormats() { return ['ean_13', 'code_128', 'qr_code']; } async detect(x) { if (!(x instanceof HTMLCanvasElement)) throw Error('fuente'); return [{ rawValue: c }]; } }; }, A);
    await p.click('#pos-camera'); await espera(p, '1 en el carrito'); assert.equal(red.filter(u => u.includes('/vendor/')).length, 0, 'no descarga la librería si el navegador ya lee códigos');
  },
  async 'pos-sin-lector'(p) { await p.route('**/vendor/**', r => r.abort()); await p.click('#pos-camera'); await espera(p, 'No se pudo abrir el lector'); assert.equal(await p.evaluate(() => __cam.encendida()), false); await p.click('.m-scan__done'); await p.unroute('**/vendor/**'); await p.click('#pos-camera'); await listo(p); }
};
(async () => {
  const out = `/tmp/cam-${engine}`; fs.mkdirSync(out, { recursive: true }); const browser = await engines[engine].launch(); let ok = 0; const fails = []; const queue = Object.keys(T).filter(k => k.includes(only));
  const start = async width => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, locale: 'es-CO', hasTouch: width < 992, reducedMotion: 'reduce' });
    await context.addInitScript(s => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', 'light'); }, lab.sesiones.superadmin); await context.addInitScript(camara);
    const writes = [], red = []; await context.route('**/api/**', r => { if (['GET', 'HEAD'].includes(r.request().method())) return r.continue(); writes.push(r.request().url()); return r.fulfill({ status: 503, json: { error: 'Fallo simulado' } }); });
    const page = await context.newPage(); page.setDefaultTimeout(9000); const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('request', r => red.push(r.url())); return { context, page, writes, red, errors };
  };
  const go = async (page, mod) => { await page.goto(`${lab.base}/#/${mod}`); await page.waitForFunction(() => { const m = document.querySelector('#main-content'); return m && !/Cargando módulo/.test(m.textContent) && m.textContent.trim().length > 20 && m.getAttribute('aria-busy') !== 'true' && window.JsBarcode; }, null, { timeout: 15000 }); await page.waitForTimeout(600); };
  await Promise.all(Array.from({ length: 3 }, async () => { for (let name; (name = queue.shift());) {
    const { context, page, writes, red, errors } = await start(390);
    try {
      await go(page, name.split('-')[0]); const antes = red.length; await T[name](page, paso => page.screenshot({ path: path.join(out, `${name}-${paso}.png`) }), writes, red);
      assert.deepEqual(red.slice(antes).filter(u => /^https?:/.test(u) && !u.startsWith(lab.base) && !/fonts\.g|tabler|bootstrap/.test(u)), [], 'sin servicios externos'); assert.deepEqual(errors, []); ok++;
    } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 6).join(' ')} | ${await estado(page).catch(() => '')}`); await page.screenshot({ path: path.join(out, `FALLO-${name}.png`) }).catch(() => {}); }
    await context.close();
  } }));
  if (!only) { const { context, page } = await start(1440); try { for (const m of ['pos', 'inventario', 'series', 'rma']) { await go(page, m); assert.equal(await page.locator('.m-scan-btn:visible').count(), 0, `escritorio ${m}`); } ok++; } catch (e) { fails.push(e.message); } await context.close(); }
  await browser.close(); console.log(`Cámara ${engine}: ${ok} correctas, ${fails.length} fallos`); for (const f of fails) console.log('  FALLO', f); process.exitCode = fails.length ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
