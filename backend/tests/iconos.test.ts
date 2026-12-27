import { test } from 'node:test';
import assert = require('node:assert/strict');
import express = require('express');
import fs = require('node:fs');
import os = require('node:os');
import path = require('node:path');
import type { AddressInfo } from 'node:net';
import runtime = require('../utils/runtime-paths');
import { crearRouterIconos } from '../utils/iconos';
import { componerIconos, sincronizarIconos, ICONOS } from '../utils/iconos-generar';

const LADOS: Record<string, number> = { 'icono-180.png': 180, 'icono-192.png': 192, 'icono-512.png': 512, 'icono-adaptable-512.png': 512 };

test('los iconos genéricos son PNG cuadrados del tamaño declarado', () => {
  for (const [archivo, lado] of Object.entries(LADOS)) {
    const png = fs.readFileSync(path.join(runtime.FRONTEND_ROOT, 'assets/img', archivo));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', archivo);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [lado, lado], archivo);
  }
});

test('el iPhone recibe una imagen: la del negocio si existe y, si no, la genérica', async () => {
  const uploadsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'iconos-'));
  let nombre: string | null = 'Negocio "Demo"';
  const app = express();
  app.use(crearRouterIconos({ uploadsRoot, frontendRoot: runtime.FRONTEND_ROOT, empresa: async () => { if (nombre === null) throw new Error('sin base'); return nombre; } }));
  app.use((_req, res) => { res.type('html').send('<!doctype html>'); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const rutas = ['/apple-touch-icon.png', '/apple-touch-icon.png?v=1', '/apple-touch-icon-precomposed.png', '/apple-touch-icon-120x120.png', '/apple-touch-icon-120x120-precomposed.png', '/icono-192.png', '/icono-512.png', '/icono-adaptable-512.png'];
    for (const ruta of rutas) {
      const r = await fetch(base + ruta);
      assert.equal(r.status, 200, ruta); assert.equal(r.headers.get('content-type'), 'image/png', ruta);
    }
    fs.mkdirSync(path.join(uploadsRoot, 'iconos')); fs.writeFileSync(path.join(uploadsRoot, 'iconos/icono-180.png'), 'propio');
    assert.equal(await (await fetch(`${base}/apple-touch-icon.png`)).text(), 'propio');

    const m = await fetch(`${base}/manifest.webmanifest`);
    assert.match(m.headers.get('content-type') || '', /application\/manifest\+json/);
    const manifest = await m.json() as { name: string; display: string; icons: { src: string }[] };
    assert.equal(manifest.name, nombre); assert.equal(manifest.display, 'browser'); assert.equal(manifest.icons.length, 3);
    nombre = null;
    assert.equal((await (await fetch(`${base}/manifest.webmanifest`)).json() as { name: string }).name, 'ERP');
  } finally {
    server.closeAllConnections(); server.close(); fs.rmSync(uploadsRoot, { recursive: true, force: true });
  }
});

/** Lee un PNG y devuelve su color en un punto (fracción del lado). */
async function color(png: Buffer, x: number, y: number): Promise<number[]> {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
  return [...data.subarray(i, i + 3)];
}
const svg = (w: number, h: number, cuerpo: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${cuerpo}</svg>`);
const cerca = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 12);

test('compone iconos cuadrados y opacos con cualquier forma de logo', async () => {
  const casos: [string, Buffer, number[], number[]][] = [ // nombre, logo, color de la esquina, color del centro
    ['alargado sobre blanco', svg(447, 447, '<rect width="447" height="447" fill="#fff"/><rect x="14" y="190" width="420" height="66" fill="#00358b"/>'), [255, 255, 255], [0, 53, 139]],
    ['cuadrado lleno', svg(400, 400, '<rect width="400" height="400" fill="#201e1e"/><rect x="20" y="20" width="360" height="360" fill="#d00"/>'), [32, 30, 30], [221, 0, 0]],
    ['cuadrado con borde fino transparente', svg(400, 404, '<rect x="1" y="4" width="398" height="398" fill="#201e1e"/><rect x="100" y="100" width="200" height="200" fill="#d00"/>'), [32, 30, 30], [221, 0, 0]],
    ['claro y transparente', svg(300, 200, '<rect x="50" y="50" width="200" height="100" fill="#fff"/>'), [31, 41, 55], [255, 255, 255]],
    ['oscuro y transparente', svg(300, 300, '<circle cx="150" cy="150" r="100" fill="#123"/>'), [255, 255, 255], [17, 34, 51]]
  ];
  for (const [nombre, logo, esquina, centro] of casos) {
    const iconos = await componerIconos(logo);
    for (const archivo of ICONOS) {
      const png = iconos[archivo];
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [LADOS[archivo], LADOS[archivo]], nombre);
      assert.ok(cerca(await color(png, 0.01, 0.01), esquina), `${nombre} ${archivo} esquina ${await color(png, 0.01, 0.01)}`);
      assert.ok(cerca(await color(png, 0.5, 0.5), centro), `${nombre} ${archivo} centro ${await color(png, 0.5, 0.5)}`);
    }
  }
  await assert.rejects(componerIconos(Buffer.from('<html>no es una imagen</html>')));
});

test('el icono y su dirección cambian solo cuando cambia el logo', async () => {
  const uploadsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'iconos-')); const frontendRoot = runtime.FRONTEND_ROOT; const rutas = { uploadsRoot, frontendRoot };
  const carpeta = path.join(uploadsRoot, 'iconos'); const icono = path.join(carpeta, 'icono-180.png');
  let descargas = 0;
  const app = express();
  app.get('/logo-:color', (req, res) => { descargas += 1; res.type('svg').send(svg(100, 100, `<rect width="100" height="100" fill="#${req.params.color}"/>`)); });
  app.get('/pagina', (_req, res) => { res.type('html').send('<html></html>'); });
  app.use(crearRouterIconos({ ...rutas, empresa: async () => 'Demo' }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const direccion = async () => { const r = await fetch(base); assert.match(r.headers.get('cache-control') || '', /no-store/); return /apple-touch-icon" sizes="180x180" href="([^"]+)"/.exec(await r.text())?.[1] ?? ''; };
  try {
    const generica = await direccion(); assert.match(generica, /^\/apple-touch-icon\.png\?v=\w+$/);
    assert.equal(await sincronizarIconos(`${base}/logo-ff0000`, rutas), null); assert.ok(cerca(await color(fs.readFileSync(icono), 0.5, 0.5), [255, 0, 0]));
    const roja = await direccion(); assert.notEqual(roja, generica); assert.equal((await fetch(base + roja)).headers.get('content-type'), 'image/png');
    assert.equal(await sincronizarIconos(`${base}/logo-ff0000`, rutas), null); assert.equal(descargas, 1, 'mismo logo: no se rehace'); assert.equal(await direccion(), roja);
    assert.equal(await sincronizarIconos(`${base}/logo-0000ff`, rutas), null); assert.ok(cerca(await color(fs.readFileSync(icono), 0.5, 0.5), [0, 0, 255])); const azul = await direccion(); assert.notEqual(azul, roja);
    for (const malo of [`${base}/pagina`, `${base}/no-existe`, '/uploads/../../.env', '/etc/passwd']) assert.ok(await sincronizarIconos(malo, rutas), malo);
    assert.equal(await direccion(), azul, 'si el enlace falla se conserva el anterior'); assert.deepEqual(fs.readdirSync(carpeta).sort(), [...ICONOS, 'origen.json'].sort());
    assert.equal(await sincronizarIconos(null, rutas), null); assert.equal(await direccion(), generica, 'sin logo vuelve el genérico');
    fs.writeFileSync(path.join(carpeta, 'origen.json'), JSON.stringify({ logoUrl: `${base}/logo-00ff00` })); fs.writeFileSync(icono, 'hecho a mano');
    assert.equal(await sincronizarIconos(`${base}/logo-00ff00`, rutas), null); assert.equal(fs.readFileSync(icono, 'utf8'), 'hecho a mano');
  } finally {
    server.closeAllConnections(); server.close(); fs.rmSync(uploadsRoot, { recursive: true, force: true });
  }
});
