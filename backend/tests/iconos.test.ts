import { test } from 'node:test';
import assert = require('node:assert/strict');
import express = require('express');
import fs = require('node:fs');
import os = require('node:os');
import path = require('node:path');
import type { AddressInfo } from 'node:net';
import runtime = require('../utils/runtime-paths');
import { crearRouterIconos } from '../utils/iconos';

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
