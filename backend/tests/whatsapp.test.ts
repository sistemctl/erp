import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import crypto = require('crypto');
import { describirCodigo, descargarArchivo, enviarTexto, ErrorWhatsapp, firmaValida, tokenVerificacion } from '../services/whatsapp-api';
import { aceptaExpresamente, AVISO_DATOS, BOTONES_PERMISO, decisionDeBoton, leerDecision, textoPermiso } from '../services/chatbot-permiso';
import { formatoWhatsapp, leerMensaje, motivoSinBot, puedeRetomar } from '../services/chatbot-whatsapp.service';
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

test('permiso de datos: reconoce la respuesta solo cuando es clara', () => {
  for (const si of ['Sí', 'SI.', 'acepto', 'Sí, acepto 👍', 'ok', 'de acuerdo']) assert.equal(leerDecision(si), 'acepto', si);
  for (const no of ['No', 'no acepto', 'No, gracias', 'NO ACEPTO!!']) assert.equal(leerDecision(no), 'no_acepto', no);
  for (const otra of ['', 'hola', '¿aceptan tarjeta?', 'sí, ¿tienen play 5?', 'no me prende', 'acepto cambios?', '👍', 'nosi']) assert.equal(leerDecision(otra), null, otra);
  assert.equal(aceptaExpresamente('Acepto'), true); for (const ambiguo of ['ok', 'sí', 'no acepto']) assert.equal(aceptaExpresamente(ambiguo), false);
  assert.deepEqual(BOTONES_PERMISO.map(b => decisionDeBoton(b.id)), ['acepto', 'no_acepto']); assert.equal(decisionDeBoton('otro'), null); assert.equal(decisionDeBoton(undefined), null);
});

test('permiso de datos: cabe en los límites de Meta y siempre lleva el aviso y el enlace', async () => {
  const base = { bienvenida: '', avisoDatos: '', estiloHabla: 'costeno' as const }, enlace = 'https://ejemplo.co/privacidad';
  assert.equal(textoPermiso(base, 'Demo', enlace), `¡Quiubo! ${AVISO_DATOS.replace('{empresa}', 'Demo')}\n\nPolítica de privacidad: ${enlace}`);
  assert.match(textoPermiso({ ...base, estiloHabla: 'neutral' }, 'Demo', null), /^¡Hola! Soy/); assert.ok(!textoPermiso(base, 'Demo', null).includes('Política'));
  const largo = textoPermiso({ ...base, bienvenida: 'b'.repeat(500), avisoDatos: 'a'.repeat(800) }, 'Demo', enlace);
  assert.ok(largo.length <= 1024 && largo.startsWith('a') && largo.endsWith(enlace));
  let cuerpo: Record<string, any> = {};
  globalThis.fetch = (async (_u: string, init: RequestInit) => { cuerpo = JSON.parse(String(init.body)); return Response.json({ messages: [{ id: 'w' }] }); }) as typeof fetch;
  await enviarTexto(cred, { telefono: '573001234567', contacto: null }, '¿Aceptas?', BOTONES_PERMISO);
  assert.equal(cuerpo.type, 'interactive'); assert.ok(!('text' in cuerpo));
  assert.deepEqual(cuerpo.interactive, { type: 'button', body: { text: '¿Aceptas?' }, action: { buttons: [{ type: 'reply', reply: { id: 'permiso:acepto', title: 'Acepto' } }, { type: 'reply', reply: { id: 'permiso:no_acepto', title: 'No acepto' } }] } });
  assert.ok(BOTONES_PERMISO.every(b => b.titulo.length <= 20));
});

test('el bot vuelve a atender si el equipo no contesta', () => {
  const ahora = new Date('2027-01-02T15:19:00Z'), hace = (min: number) => new Date(ahora.getTime() - min * 60_000);
  const base = { estado: 'persona' as const, consentimiento: 'aceptado' as const, esperandoDesde: hace(120), equipoEn: hace(120), ultimoMensajeEn: hace(1) };
  assert.equal(puedeRetomar(base, 60, ahora), true, 'nadie contestó en 2 horas, aunque el cliente siga escribiendo');
  assert.equal(puedeRetomar(base, 240, ahora), false); assert.equal(puedeRetomar({ ...base, equipoEn: hace(59) }, 60, ahora), false);
  assert.equal(puedeRetomar({ ...base, esperandoDesde: null }, 60, ahora), true, 'el asesor contestó y pasó el tiempo');
  assert.equal(puedeRetomar({ ...base, estado: 'bot' }, 60, ahora), false);
  assert.equal(puedeRetomar({ ...base, equipoEn: null, ultimoMensajeEn: hace(90) }, 60, ahora), true, 'chats anteriores a este cambio');
  const no = { ...base, consentimiento: 'rechazado' as const, equipoEn: hace(3000) };
  assert.equal(puedeRetomar(no, 60, ahora), false); assert.equal(puedeRetomar({ ...no, esperandoDesde: null }, 60, ahora), true); assert.equal(puedeRetomar({ ...no, esperandoDesde: null, equipoEn: hace(120) }, 60, ahora), false);
});
