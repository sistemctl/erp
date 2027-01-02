import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import crypto = require('crypto');
import { describirCodigo, descargarArchivo, enviarTexto, ErrorWhatsapp, firmaValida, tokenVerificacion } from '../services/whatsapp-api';
import { formatoWhatsapp, leerMensaje, motivoSinBot } from '../services/chatbot-whatsapp.service';
import { paginaPrivacidad, TEXTO_PRIVACIDAD } from '../utils/privacidad';
import { normalizarNumero } from '../controllers/whatsapp.controller';

const fetchReal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchReal; });
const TOKEN = 'token-de-prueba-1234567890', cred = { phoneId: '111222333', token: TOKEN };

test('webhook: solo acepta la firma exacta de Meta', () => {
  const cuerpo = Buffer.from('{"a":"ñ"}'), firma = (s: string) => `sha256=${crypto.createHmac('sha256', s).update(cuerpo).digest('hex')}`;
  assert.equal(firmaValida(cuerpo, firma('secreto'), 'secreto'), true);
  assert.equal(firmaValida(cuerpo, firma('otro'), 'secreto'), false);
  assert.equal(firmaValida(Buffer.from('{"a":"n"}'), firma('secreto'), 'secreto'), false);
  for (const mala of [undefined, '', 'sha256=', 'sha256=zz', 'sha1=abc']) assert.equal(firmaValida(cuerpo, mala, 'secreto'), false);
  process.env.JWT_SECRET ||= 'secreto-de-prueba-secreto-de-prueba-1';
  assert.match(tokenVerificacion(), /^[0-9a-f]{40}$/); assert.ok(!tokenVerificacion().includes(process.env.JWT_SECRET));
});

test('mensajes: reconoce texto, botones, archivos y lo que no se contesta', () => {
  assert.deepEqual(leerMensaje({ type: 'text', text: { body: 'hola\0' } }), { tipo: 'texto', contenido: 'hola', archivo: null });
  assert.equal(leerMensaje({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { title: 'Sí' } } })?.contenido, 'Sí');
  assert.deepEqual(leerMensaje({ type: 'image', image: { id: '9', mime_type: 'image/jpeg', caption: 'roto' } }), { tipo: 'imagen', contenido: 'roto', archivo: { id: '9', mime: 'image/jpeg', nombre: null } });
  assert.equal(leerMensaje({ type: 'audio', audio: { id: '8', mime_type: 'audio/ogg; codecs=opus' } })?.tipo, 'audio');
  assert.equal(leerMensaje({ type: 'reaction', reaction: { emoji: '👍' } }), null);
  for (const raro of [{}, { type: 'unsupported' }, { type: 'text' }, { type: 'location', location: { latitude: 'x' } }]) assert.doesNotThrow(() => leerMensaje(raro));
  assert.equal(leerMensaje({ type: 'unsupported' })?.tipo, 'otro');
});

test('el bot calla si está apagado, en prueba con otro número o con DeepSeek', () => {
  const base = { activo: true, modoPrueba: false, numerosPrueba: ['573001234567'], proveedor: 'gemini' as const };
  assert.equal(motivoSinBot(base, null), null);
  assert.match(motivoSinBot({ ...base, activo: false }, '573001234567') ?? '', /apagado/);
  assert.equal(motivoSinBot({ ...base, modoPrueba: true }, '573001234567'), null);
  assert.match(motivoSinBot({ ...base, modoPrueba: true }, '573009999999') ?? '', /prueba/);
  assert.match(motivoSinBot({ ...base, modoPrueba: true }, null) ?? '', /prueba/);
  assert.match(motivoSinBot({ ...base, proveedor: 'deepseek' }, null) ?? '', /DeepSeek/);
});

test('envío: usa el número o, si falta, el código de usuario; los errores no filtran la clave', async () => {
  const cuerpos: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_u: string, init: RequestInit) => { cuerpos.push(JSON.parse(String(init.body)) as Record<string, unknown>); return Response.json({ messages: [{ id: 'wamid.1' }] }); }) as typeof fetch;
  assert.equal(await enviarTexto(cred, { telefono: '573001234567', contacto: 'CO.1' }, 'hola'), 'wamid.1');
  await enviarTexto(cred, { telefono: null, contacto: 'CO.1' }, 'hola');
  assert.equal(cuerpos[0].to, '573001234567'); assert.ok(!('recipient' in cuerpos[0]));
  assert.equal(cuerpos[1].recipient, 'CO.1'); assert.ok(!('to' in cuerpos[1]));
  globalThis.fetch = (async () => Response.json({ error: { code: 190, message: `token ${TOKEN}` } }, { status: 401 })) as typeof fetch;
  await assert.rejects(enviarTexto(cred, { telefono: '1', contacto: null }, 'x'), (e: unknown) => e instanceof ErrorWhatsapp && e.deCuenta && !e.message.includes(TOKEN));
  assert.match(describirCodigo(200), /permiso/); assert.match(describirCodigo(999999), /999999/);
});

test('archivos: la clave solo viaja a servidores de Meta', async () => {
  for (const url of ['https://malo.com/a', 'http://lookaside.fbsbx.com/a', 'https://fbsbx.com.malo.com/a', 'https://malofbsbx.com/a', 'file:///etc/passwd', 'x']) {
    let llamadas = 0;
    globalThis.fetch = (async () => { llamadas++; return Response.json({ url }); }) as typeof fetch;
    await assert.rejects(descargarArchivo(TOKEN, '1'), ErrorWhatsapp); assert.equal(llamadas, 1, url);
  }
});

test('números y formato', () => {
  assert.equal(normalizarNumero('300 123-4567'), '573001234567'); assert.equal(normalizarNumero('+57 300 1234567'), '573001234567');
  assert.throws(() => normalizarNumero('123')); assert.throws(() => normalizarNumero(null));
  assert.equal(formatoWhatsapp('## Hola\n**Control** a $ 1'), 'Hola\n*Control* a $ 1'); assert.equal(formatoWhatsapp('a'.repeat(9000)).length, 4000);
});

test('política de privacidad: escapa los datos y separa las secciones', () => {
  const base = { publicada: true, nombre: 'Tienda <script>x</script>', direccion: 'Calle "1"', telefono: '300', correo: 'a@b.co', texto: 'Título\nUno\nDos\n\nSuelto <b>' };
  const html = paginaPrivacidad(base, new Date('2027-01-02T03:00:00Z'));
  assert.ok(!html.includes('<script>x') && !html.includes('<b>')); assert.ok(html.includes('<h2>Título</h2><p>Uno<br>Dos</p>') && html.includes('<p>Suelto &lt;b&gt;</p>')); assert.match(html, /1 de enero de 2027/);
  assert.equal((paginaPrivacidad({ ...base, texto: TEXTO_PRIVACIDAD }, new Date()).match(/<h2>/g) ?? []).length, 7);
});
