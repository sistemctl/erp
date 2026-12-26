// Icono de pantalla de inicio: node verify.icono.cjs <url> [nombre esperado]. Solo lee; sirve también contra la página pública.
const path = require('node:path'); const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
const [base, nombre] = process.argv.slice(2);
(async () => {
  await Promise.all([[webkit, devices['iPhone 13'], 'iPhone'], [chromium, devices['Pixel 5'], 'Android']].map(async ([motor, equipo, etiqueta]) => {
    const b = await motor.launch(); const p = await (await b.newContext(equipo)).newPage(); const errores = []; p.on('pageerror', e => errores.push(e.message));
    await p.goto(base); await p.waitForSelector('input[type=password]', { timeout: 20000 });
    const r = await p.evaluate(async () => {
      const mide = async u => { const x = await fetch(u); const i = new Image(); i.src = URL.createObjectURL(await x.blob()); await i.decode(); return [x.headers.get('content-type'), i.naturalWidth, i.naturalHeight]; };
      const man = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
      return { icono: await mide(document.querySelector('link[rel=apple-touch-icon]').href), sinEnlace: await mide('/apple-touch-icon-precomposed.png'), titulo: document.querySelector('#app-title').content, man, tam: await Promise.all(man.icons.map(async i => [i.sizes, (await mide(i.src)).slice(1).join('x')])) };
    });
    assert.deepEqual(r.icono, ['image/png', 180, 180]); assert.deepEqual(r.sinEnlace, r.icono); for (const [a, c] of r.tam) assert.equal(a, c);
    if (nombre) { assert.equal(r.titulo, nombre); assert.equal(r.man.name, nombre); } assert.deepEqual(errores, []);
    console.log(`${etiqueta}: icono 180x180, ${r.tam.length} iconos del manifiesto, nombre "${r.titulo}"`); await b.close();
  }));
})().catch(e => { console.log('FALLA', e.message); process.exit(1); });
