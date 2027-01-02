import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import sharp = require('sharp');
import { borrarFoto, esFotoPropia, guardarFoto, leerFoto, prepararFoto } from '../utils/foto-producto';
import { conversar, prometeAsesor, sinApartar } from '../services/chatbot-motor';
import { enviarImagen } from '../services/whatsapp-api';
import type { AdaptadorIA, RespuestaIA } from '../services/ia/tipos';

const fetchReal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchReal; });
const png = () => sharp({ create: { width: 2400, height: 1200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();

test('foto de producto: se convierte en JPEG liviano y solo se tocan archivos propios', async () => {
  const jpeg = await prepararFoto(await png()), m = await sharp(jpeg).metadata();
  assert.deepEqual([m.format, m.width, m.height], ['jpeg', 1200, 600]);
  const { dominant } = await sharp(jpeg).stats(); assert.ok(dominant.r > 240, 'la transparencia queda blanca');
  await assert.rejects(prepararFoto(Buffer.from('no es una foto')), /JPG, PNG o WebP/);
  const url = await guardarFoto(await png()); assert.ok(esFotoPropia(url)); assert.ok((await leerFoto(url))?.length); await borrarFoto(url); assert.equal(await leerFoto(url), null);
  for (const ajena of ['/uploads/productos/../../.env', '/uploads/reparaciones/a.jpg', 'https://otro.co/uploads/productos/a.jpg', '', null]) assert.equal(esFotoPropia(ajena), false);
  assert.equal(await leerFoto('/uploads/productos/../../.env'), null);
});

test('el bot solo adjunta fotos que entregó la herramienta y nunca al pasar a una persona', async () => {
  const foto = { texto: '*Control*\n$ 1.000', url: '/uploads/productos/x.jpg' };
  const correr = (final: Partial<RespuestaIA>) => {
    const turnos: Partial<RespuestaIA>[] = [{ llamadas: [{ id: '1', nombre: 'enviar_foto', args: { codigos: ['abcdef01'] } }] }, final];
    const adaptador: AdaptadorIA = { nombre: 'x', modelo: 'x', costo: () => 0, generar: async () => ({ texto: '', llamadas: [], nativo: {}, uso: { entrada: 1, salida: 1, cache: 0 }, ...turnos.shift() }) };
    return conversar({ adaptador, clave: 'k', empresa: 'Demo', mensaje: 'foto', historial: [], ejecutar: async nombre => nombre === 'enviar_foto' ? { resultado: { enviadas: ['Control'] }, fotos: [foto, foto] } : { resultado: {}, pasarAPersona: 'x' } });
  };
  assert.deepEqual((await correr({ texto: 'Aquí la tienes' })).fotos, [foto]);
  const p = await correr({ texto: 'Aquí la tienes. Ya te paso con un asesor.' }); assert.equal(p.resultado, 'persona'); assert.deepEqual(p.fotos, [foto]); assert.match(p.texto, /Aquí la tienes/); assert.ok(p.motivo);
  const r = await correr({ llamadas: [{ id: '2', nombre: 'pasar_a_persona', args: {} }] }); assert.equal(r.resultado, 'persona'); assert.deepEqual(r.fotos, []);
});

test('si el bot dice que pasa el chat, se pasa; si solo lo ofrece, no', () => {
  for (const t of ['No tengo la foto, pero un asesor te la envía: déjame y te paso con él.', 'Déjame te comunico con un asesor para que te ayude, ¿dale pues?', 'Te voy a comunicar con nuestro equipo.', 'Te paso de una con un compañero.', 'Voy a pasarte con ventas.', 'Listo, te conecto con un buen asesor']) assert.equal(prometeAsesor(t), true, t);
  for (const t of ['¿Te paso con un asesor?', 'Si quieres, te paso con un asesor.', 'Te paso la foto con el control incluido.', 'Un asesor puede confirmarlo.', 'La consola viene con un control.', '¿Quieres que te comunique con un asesor?']) assert.equal(prometeAsesor(t), false, t);
});

test('el bot no ofrece apartar productos', async () => {
  const Q = '¿Quieres que te comunique con un asesor?';
  assert.deepEqual(sinApartar('Está en $ 1.350.000. ¿Te la aparto o te comunico con un asesor, de una?'), { texto: `Está en $ 1.350.000. ${Q}`, ofrece: false });
  assert.equal(sinApartar('Trae disco de 1 TB, ¿de una te la apartamos con un asesor?').texto, `Trae disco de 1 TB, ${Q}`);
  assert.equal(sinApartar('¿Te llama la atención alguna para apartarla?').texto, Q);
  assert.deepEqual(sinApartar('Vale $ 20.000 y te lo separo hoy.'), { texto: 'Vale $ 20.000 y te lo separo hoy.', ofrece: true });
  for (const t of ['Por aquí no podemos apartar productos.', '¿Quieres ver otra?\n- Uno: $ 1.000\n- Dos: $ 2.500.000', 'Se vende por separado. ¡A la orden!', 'Guarda tus partidas en la memoria.']) assert.deepEqual(sinApartar(t), { texto: t, ofrece: false }, t);
  const correr = (info: string) => {
    const turnos: Partial<RespuestaIA>[] = [{ llamadas: [{ id: '1', nombre: 'info_negocio', args: {} }] }, { texto: '¿Te la apartamos con el 20?' }];
    const adaptador: AdaptadorIA = { nombre: 'x', modelo: 'x', costo: () => 0, generar: async () => ({ texto: '', llamadas: [], nativo: {}, uso: { entrada: 1, salida: 1, cache: 0 }, ...turnos.shift() }) };
    return conversar({ adaptador, clave: 'k', empresa: 'Demo', mensaje: 'x', historial: [], ejecutar: async () => ({ resultado: { info } }) });
  };
  assert.equal((await correr('Apartamos con un abono')).texto, '¿Te la apartamos con el 20?'); assert.equal((await correr('Abrimos a las 8')).texto, Q);
});

test('WhatsApp: sube la foto a Meta y la envía con su texto', async () => {
  const llamadas: { u: string; b: unknown; tipo: string | null }[] = [];
  globalThis.fetch = (async (u: string, init: RequestInit) => { llamadas.push({ u, b: init.body, tipo: new Headers(init.headers).get('content-type') }); return Response.json(u.endsWith('/media') ? { id: 'M1' } : { messages: [{ id: 'w1' }] }); }) as typeof fetch;
  assert.equal(await enviarImagen({ phoneId: '1', token: 't' }, { telefono: '573001234567', contacto: null }, Buffer.from('abc'), 'Control'), 'w1');
  const f = llamadas[0].b as FormData; assert.ok(f instanceof FormData); assert.equal(llamadas[0].tipo, null); assert.equal(f.get('messaging_product'), 'whatsapp'); assert.equal((f.get('file') as File).type, 'image/jpeg');
  const m = JSON.parse(String(llamadas[1].b)); assert.equal(m.type, 'image'); assert.deepEqual(m.image, { id: 'M1', caption: 'Control' });
});
