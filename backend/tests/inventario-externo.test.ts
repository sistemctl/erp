import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import express = require('express');
import type { AddressInfo } from 'node:net';
import { getEstadoInventarioExterno, getInventarioExterno } from '../controllers/inventario-externo.controller';
import { cerrarInventarioExterno, leerConfigInventarioExterno, patronesBusqueda, INVENTARIO_EXTERNO_SQL } from '../services/inventario-externo.service';
import inventarioRoutes = require('../routes/inventario.routes');

const CLAVE = 'clave-super-secreta';
const ENTORNO = {
  INVENTARIO_EXTERNO_HOST: '127.0.0.1', INVENTARIO_EXTERNO_PORT: '1', INVENTARIO_EXTERNO_DB: 'otra',
  INVENTARIO_EXTERNO_USER: 'inventario_lector', INVENTARIO_EXTERNO_PASS: CLAVE, INVENTARIO_EXTERNO_NOMBRE: 'StarSystem'
};
const limpiar = () => { for (const k of Object.keys(ENTORNO)) delete process.env[k]; };
afterEach(async () => { limpiar(); await cerrarInventarioExterno(); });

async function pedir(ruta: string): Promise<{ status: number; texto: string }> {
  const app = express();
  app.get('/estado', getEstadoInventarioExterno as unknown as express.RequestHandler);
  app.get('/externo', getInventarioExterno as unknown as express.RequestHandler);
  app.use('/api/inventario', inventarioRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${ruta}`);
    return { status: r.status, texto: await r.text() };
  } finally { server.closeAllConnections(); server.close(); }
}

test('sin configuración completa la función queda desactivada', async () => {
  limpiar();
  assert.equal(leerConfigInventarioExterno({ ...ENTORNO, INVENTARIO_EXTERNO_PASS: '' }), null);
  assert.deepEqual(JSON.parse((await pedir('/estado')).texto), { configurado: false, nombre: null });
  assert.equal((await pedir('/externo')).status, 404);
});

test('el estado informa el nombre pero nunca datos de conexión', async () => {
  Object.assign(process.env, ENTORNO);
  assert.deepEqual(JSON.parse((await pedir('/estado')).texto), { configurado: true, nombre: 'StarSystem' });
});

test('si la otra base no responde devuelve 503 sin detalles internos', async () => {
  Object.assign(process.env, ENTORNO);
  const r = await pedir('/externo?buscar=cable');
  assert.equal(r.status, 503);
  assert.equal(JSON.parse(r.texto).code, 'INVENTARIO_EXTERNO_NO_DISPONIBLE');
  for (const dato of [CLAVE, '127.0.0.1', 'inventario_lector', 'ECONNREFUSED']) assert.ok(!r.texto.includes(dato), dato);
});

test('rechaza páginas y búsquedas no válidas antes de consultar', async () => {
  Object.assign(process.env, ENTORNO);
  for (const q of ['page=0', 'page=-1', 'page=abc', 'page=1&page=2', 'page=99999999', `buscar=${'x'.repeat(101)}`, 'buscar=a&buscar=b']) {
    assert.equal((await pedir(`/externo?${q}`)).status, 400, q);
  }
});

test('las rutas exigen sesión', async () => {
  Object.assign(process.env, ENTORNO);
  assert.equal((await pedir('/api/inventario/externo')).status, 401);
  assert.equal((await pedir('/api/inventario/externo/estado')).status, 401);
});

test('cada palabra se busca por separado y los comodines se toman como texto', () => {
  assert.deepEqual(patronesBusqueda('  cable   50% '), ['%cable%', '%50\\%%']);
  assert.deepEqual(patronesBusqueda('   '), []);
});

test('la consulta solo lee la vista compartida y no pide costos', () => {
  assert.match(INVENTARIO_EXTERNO_SQL, /FROM compartido\.inventario_productos/);
  assert.doesNotMatch(INVENTARIO_EXTERNO_SQL, /costo|"Productos"|INSERT|UPDATE|DELETE/i);
});
