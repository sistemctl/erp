const fs = require('node:fs'); const path = require('node:path');
const { webkit } = require(path.resolve(__dirname, '../../backend/node_modules/@playwright/test'));
(async () => {
  const lab = JSON.parse(fs.readFileSync('/tmp/erp-movil-lab.json')); const out = process.argv[2]; const b = await webkit.launch();
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await c.addInitScript(s => { localStorage.setItem('token', s.token); localStorage.setItem('usuario', JSON.stringify(s.usuario)); }, lab.sesiones.admin);
  const p = await c.newPage(); await p.goto(`${lab.base}/#/inventario`); await p.locator('.m-more:visible').nth(1).click(); await p.waitForSelector('.m-sheet.show .modal-dialog'); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/hoja-acciones.png` });
  await p.locator('.m-sheet.show .btn-close').click(); await p.waitForSelector('.modal-backdrop', { state: 'detached' }); await p.click('#mobile-more-btn'); await p.waitForSelector('.m-sheet.show .modal-dialog'); await p.waitForTimeout(900); await p.screenshot({ path: `${out}/hoja-mas.png` });
  await p.locator('#mobile-modules-modal .btn-close').click(); await p.waitForSelector('.modal-backdrop', { state: 'detached' }); await p.click('.erp-user-chip'); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/menu-usuario.png` }); await b.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
