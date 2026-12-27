// Cambia el logo desde Configuración y comprueba que el icono del celular lo sigue: node verify.cambio-logo.cjs [chromium|webkit]. Solo en el laboratorio.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const assert = require('node:assert/strict'); const http = require('node:http');
const engines = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test')); const engine = process.argv[2] || 'chromium';
const lab = JSON.parse(fs.readFileSync(process.env.LAB_SESSION || path.join(os.tmpdir(), 'erp-movil-lab.json'))); const out = `/tmp/logo-${engine}`; fs.mkdirSync(out, { recursive: true });
assert.match(lab.base, /127\.0\.0\.1/);
(async () => {
  const logos = (process.env.LOGOS || '').split(',').filter(Boolean); const color = c => `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="${c}"/></svg>`;
  const s = http.createServer((q, r) => { const i = /logo(\d)/.exec(q.url)?.[1]; if (i && logos[i]) return r.end(fs.readFileSync(logos[i])); if (i) { r.setHeader('content-type', 'image/svg+xml'); return r.end(color(['#d00', '#0a0'][i])); } r.statusCode = 404; r.end('no'); }).listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r)); const url = n => `http://127.0.0.1:${s.address().port}/${n}?${engine}`;
  const b = await engines[engine].launch(); const c = await b.newContext({ viewport: { width: 1280, height: 900 } }); const u = lab.sesiones.superadmin;
  await c.addInitScript(x => { if (location.protocol === 'about:') return; localStorage.setItem('token', x.token); localStorage.setItem('usuario', JSON.stringify(x.usuario)); }, u);
  const p = await c.newPage(); const errores = []; p.on('pageerror', e => errores.push(e.message));
  const icono = async () => { const t = await (await fetch(lab.base)).text(); const h = /apple-touch-icon" sizes="180x180" href="([^"]+)"/.exec(t)[1]; const r = await fetch(lab.base + h); assert.equal(r.headers.get('content-type'), 'image/png'); return { h, b: Buffer.from(await r.arrayBuffer()) }; };
  const guardar = async logo => {
    await p.waitForTimeout(900); await p.goto('about:blank'); await p.goto(`${lab.base}/#/config`); await p.waitForFunction(() => document.querySelector('#cfg-logourl') && document.querySelector('#cfg-empresa')?.value);
    await p.evaluate(l => { document.querySelector('#cfg-logourl').value = l; }, logo);
    const [r] = await Promise.all([p.waitForResponse(x => x.url().endsWith('/config/sistema') && x.request().method() === 'PUT'), p.evaluate(() => document.querySelector('#cfg-logourl').closest('form').requestSubmit())]);
    assert.equal(r.status(), 200); return r.json();
  };
  const cero = await icono(); const vistos = [cero.h];
  for (const i of [0, 1]) { const r = await guardar(url(`logo${i}`)); assert.equal(r.avisoIcono, undefined); const x = await icono(); assert.ok(!vistos.includes(x.h), 'la dirección cambia'); vistos.push(x.h); fs.writeFileSync(`${out}/icono-${i}.png`, x.b); fs.writeFileSync(`${out}/adaptable-${i}.png`, Buffer.from(await (await fetch(`${lab.base}/icono-adaptable-512.png`)).arrayBuffer())); }
  const malo = await guardar(url('nada')); assert.match(malo.avisoIcono, /Se conserva el icono anterior/); assert.equal((await icono()).h, vistos[2]);
  await guardar(''); assert.equal((await icono()).h, cero.h, 'sin logo vuelve el genérico'); assert.deepEqual(errores, []);
  await b.close(); s.close(); console.log(`Cambio de logo ${engine}: correcto`);
})().catch(e => { console.log('FALLA', e.message.slice(0, 600)); process.exit(1); });
