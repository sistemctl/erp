// Texto ilegible por color en todas las pantallas: node verify.contraste.cjs [dark|light] [ancho] [minimo]
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { chromium } = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const [tema = 'dark', ancho = '390', minimo = '3'] = process.argv.slice(2);
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json')));
const mods = 'dashboard,pos,caja,reparaciones,inventario,ventas,cotizaciones,clientes,tradein,rma,instalaciones,facturacion,cartera,compras,proveedores,nomina,reportes,rentabilidad,series,config'.split(',');
const medir = ([min, raiz]) => {
  const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true });
  const rgba = v => { g.clearRect(0, 0, 1, 1); g.fillStyle = v; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const sobre = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = k => { const [r, v, b] = k.slice(0, 3).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
  const out = new Map(); const w = document.createTreeWalker(document.querySelector(raiz), NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    if (!n.data.trim()) continue; const e = n.parentElement; if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest('[disabled], .visually-hidden, svg, option')) continue;
    const cab = e.closest("thead"); if (cab && getComputedStyle(cab).clipPath !== "none") continue;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (b.width < 3 || b.height < 3) continue;
    const capas = []; let imagen = false; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none' && p !== document.body && p !== document.documentElement) imagen = true; const k = rgba(s.backgroundColor); if (k[3] > 0) capas.push(k); if (k[3] === 1) break; }
    if (imagen) continue; const fondo = capas.reverse().reduce((a, k) => sobre(k, a), [255, 255, 255, 1]); const t = sobre(rgba(getComputedStyle(e).color), fondo); const [x, y] = [lum(t), lum(fondo)].sort((a, q) => q - a); const razon = (x + .05) / (y + .05);
    if (razon < min) { const k = `${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\s+/g, '.')}`; if (!out.has(k)) out.set(k, `${razon.toFixed(1)} «${n.data.trim().slice(0, 28)}» dentro de ${e.parentElement.tagName.toLowerCase()}.${String(e.parentElement.className).slice(0, 40)}`); }
  }
  return [...out].map(([k, v]) => `${k} → ${v}`);
};
(async () => {
  const b = await chromium.launch(); const cx = await b.newContext({ viewport: { width: Number(ancho), height: 844 }, locale: 'es-CO', reducedMotion: 'reduce' });
  await cx.addInitScript(([s, t]) => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); localStorage.setItem('theme', t); }, [lab.sesiones.superadmin, tema]);
  await cx.route('**/api/**', r => (['GET', 'HEAD'].includes(r.request().method()) ? r.continue() : r.fulfill({ status: 503, json: { error: 'Prueba' } })));
  let total = 0, ventanas = 0; const cola = [...mods];
  await Promise.all(Array.from({ length: 3 }, async () => { const p = await cx.newPage(); for (let m; (m = cola.shift());) { await p.goto(`${lab.base}/#/${m}`); await p.waitForTimeout(1500); const f = await p.evaluate(medir, [Number(minimo), '#main-content']);
    // Además, el primer formulario y el primer detalle de cada pantalla.
    for (const [n, sel] of [['formulario', '#main-content .btn-primary:visible'], ['detalle', '#main-content td button:visible']]) { await p.goto('about:blank'); await p.goto(`${lab.base}/#/${m}`); await p.waitForTimeout(1200); await p.locator(sel).first().click({ timeout: 800 }).catch(() => {}); await p.waitForTimeout(700); if (await p.locator('.modal.show').count()) { ventanas++; f.push(...(await p.evaluate(medir, [Number(minimo), '.modal.show'])).map(x => `[${n}] ${x}`)); } }
    total += f.length; if (f.length) console.log(`${m}\n   ${f.join('\n   ')}`); } }));
  await b.close(); console.log(`Contraste ${tema} ${ancho}: ${total} textos por debajo de ${minimo}:1 (${mods.length} pantallas y ${ventanas} ventanas)`); process.exitCode = total ? 1 : 0;
})();
