import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import crypto = require('crypto');
import jwt = require('jsonwebtoken');
process.env.JWT_SECRET ||= 'secreto-de-prueba-secreto-de-prueba-1';
import { estadoAtencion, festivosColombia, lineaAtencion, validarHorario } from '../utils/horario-atencion';
import { cabecerasAviso, clavePublica, endpointValido } from '../services/avisos-push';
import { COMPROBANTE, esLegible, leerArchivo } from '../services/chatbot-lectura';
import { datosNegocio } from '../services/chatbot-herramientas';
import { gemini } from '../services/ia/gemini';
import { descargarArchivo } from '../services/whatsapp-api';

const fetchReal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchReal; });
const H = { dias: [1, 2, 3, 4, 5, 6], abre: '08:30', cierra: '17:30', festivos: false };
/** Hora de Bogotá. */
const bog = (texto: string) => new Date(`${texto}:00-05:00`);

test('festivos de Colombia: fijos, de Ley Emiliani y de Semana Santa', () => {
  const f = festivosColombia(2027);
  assert.deepEqual([...f].sort(), ['2027-01-01', '2027-01-11', '2027-03-22', '2027-03-25', '2027-03-26', '2027-05-01', '2027-05-10', '2027-05-31', '2027-06-07', '2027-07-05', '2027-07-20', '2027-08-07', '2027-08-16', '2027-10-18', '2027-11-01', '2027-11-15', '2027-12-08', '2027-12-25']);
  assert.ok(festivosColombia(2026).has('2026-04-03') && festivosColombia(2026).has('2026-01-12'));
});

test('horario: abierto, cerrado y próxima apertura en hora de Bogotá', () => {
  const cuando = (t: string, h = H) => estadoAtencion(h, bog(t));
  assert.deepEqual(cuando('2027-01-02T08:30'), { abierto: true, cuando: null });
  assert.equal(cuando('2027-01-02T17:29').abierto, true); assert.equal(cuando('2027-01-02T17:30').abierto, false);
  assert.equal(cuando('2027-01-02T00:03').cuando, 'hoy desde las 8:30 a. m.');
  assert.equal(cuando('2027-01-04T23:59').cuando, 'mañana desde las 8:30 a. m.');
  assert.equal(cuando('2027-01-02T20:00').cuando, 'el lunes 4 de enero desde las 8:30 a. m.');
  assert.equal(cuando('2027-01-09T18:00').cuando, 'el martes 12 de enero desde las 8:30 a. m.');
  assert.equal(cuando('2027-01-11T10:00', { ...H, festivos: true }).abierto, true);
  assert.equal(lineaAtencion({ horario: 'L-V', horarioAtencion: null }), 'Horario de atención: L-V'); assert.equal(lineaAtencion({ horario: ' ', horarioAtencion: null }), '');
  assert.equal(lineaAtencion({ horario: 'x', horarioAtencion: H }, bog('2027-01-02T10:00')), '');
  assert.equal(lineaAtencion({ horario: 'x', horarioAtencion: H }, bog('2027-01-02T00:03')), 'En este momento estamos cerrados. Te responderemos hoy desde las 8:30 a. m.');
  assert.ok('ahora' in datosNegocio({ horario: 'x', direccion: '', garantia: '', mediosPago: '', preguntas: [], horarioAtencion: H }));
});

test('horario: rechaza datos incompletos', () => {
  assert.deepEqual(validarHorario({ ...H, dias: [3, 1, 3] }), { ...H, dias: [1, 3] });
  for (const malo of [null, {}, { ...H, dias: [] }, { ...H, dias: [7] }, { ...H, abre: '8:30' }, { ...H, abre: '18:00' }, { ...H, cierra: '24:00' }]) assert.equal(validarHorario(malo), null);
});

test('avisos: solo servicios conocidos, firmados y sin datos del cliente', () => {
  for (const si of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Qx', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.equal(endpointValido(si), true, si);
  for (const no of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.malo.co/x', 'https://malofcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://malopush.apple.com/x', '', null]) assert.equal(endpointValido(no), false, String(no));
  const c = cabecerasAviso('https://fcm.googleapis.com/fcm/send/abc'), [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(c.Authorization) ?? [];
  assert.equal(k, clavePublica()); const cruda = Buffer.from(k, 'base64url'); assert.equal(cruda.length, 65);
  const publica = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: cruda.subarray(1, 33).toString('base64url'), y: cruda.subarray(33).toString('base64url') } });
  const datos = jwt.verify(token, publica, { algorithms: ['ES256'] }) as jwt.JwtPayload;
  assert.equal(datos.aud, 'https://fcm.googleapis.com'); assert.ok((datos.exp ?? 0) * 1000 < Date.now() + 24 * 3600_000);
});

test('fotos y notas de voz: se envían a Gemini en el formato correcto y con límites', async () => {
  let cuerpo: any;
  globalThis.fetch = (async (_u: string, init: RequestInit) => { cuerpo = JSON.parse(String(init.body)); return Response.json({ candidates: [{ content: { parts: [{ text: ' Un control azul ' }] } }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 10 } }); }) as typeof fetch;
  const r = await leerArchivo(gemini, 'clave', 'audio', 'audio/ogg; codecs=opus', Buffer.from('abc'));
  assert.equal(r?.texto, 'Un control azul'); assert.deepEqual(cuerpo.contents[0].parts[0], { inlineData: { mimeType: 'audio/ogg', data: 'YWJj' } }); assert.match(cuerpo.contents[0].parts[1].text, /Transcribe/);
  cuerpo = null;
  assert.equal(await leerArchivo(gemini, 'clave', 'documento', 'application/pdf', Buffer.from('a')), null); assert.equal(await leerArchivo(gemini, 'clave', 'imagen', 'image/png', Buffer.alloc(7_000_000)), null); assert.equal(cuerpo, null);
  assert.ok(esLegible('imagen', 'image/jpeg') && !esLegible('imagen', 'image/svg+xml') && !esLegible('video', 'video/mp4') && !esLegible('imagen', undefined));
  assert.ok(COMPROBANTE.test('Comprobante de pago.') && !COMPROBANTE.test('Un control con comprobante de pago'));
  assert.ok(descargarArchivo);
});
