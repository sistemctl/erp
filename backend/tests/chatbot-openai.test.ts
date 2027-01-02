import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import { leerArchivo } from '../services/chatbot-lectura';
import { ADAPTADORES, respaldoDe } from '../services/ia';
import { openai } from '../services/ia/openai';
import { politicaConIA, TEXTO_PRIVACIDAD } from '../utils/privacidad';

const fetchReal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchReal; });
const imitar = (respuesta: unknown, estado = 200) => {
  const pedidos: { url: string; cuerpo: unknown; cabeceras: Headers }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => { pedidos.push({ url: String(url), cuerpo: init.body instanceof FormData ? init.body : JSON.parse(String(init.body)), cabeceras: new Headers(init.headers) }); return Response.json(respuesta, { status: estado }); }) as typeof fetch;
  return pedidos;
};
const texto = (t: string) => ({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: t }] }], usage: { input_tokens: 10, output_tokens: 5 } });

test('OpenAI: no guarda la conversación, no razona y declara las herramientas', async () => {
  const p = imitar(texto('Hola'));
  await openai.generar({ clave: 'k', sistema: 'Reglas', mensajes: [{ rol: 'usuario', texto: 'a' }, { rol: 'asistente', texto: 'b' }], herramientas: [{ nombre: 'f', descripcion: 'd', parametros: { type: 'object', properties: {} } }] });
  assert.equal(p[0].url, 'https://api.openai.com/v1/responses');
  assert.deepEqual(p[0].cuerpo, { model: 'gpt-6-luna', store: false, reasoning: { effort: 'none' }, max_output_tokens: 1500, instructions: 'Reglas', input: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], tools: [{ type: 'function', name: 'f', description: 'd', parameters: { type: 'object', properties: {} }, strict: false }] });
  assert.equal(respaldoDe('openai', { modeloGemini: 'gemini-3.8-flash' }), null); assert.equal(ADAPTADORES.openai, openai);
});

test('OpenAI: costo con caché, falta de saldo y respuestas vacías', async () => {
  assert.ok(Math.abs(openai.costo({ entrada: 1e6, salida: 1e6, cache: 0 }) - 0.6) < 1e-9);
  assert.ok(Math.abs(openai.costo({ entrada: 3e6, salida: 0, cache: 1e6, escritura: 1e6 }) - 0.235) < 1e-9);
  const pedir = () => openai.generar({ clave: 'k', mensajes: [] });
  for (const [cuerpo, estado, tipo] of [[{ error: { code: 'credit_balance_exhausted' } }, 429, 'saldo'], [{ error: { type: 'insufficient_quota' } }, 429, 'saldo'], [{ error: { code: 'rate_limit_exceeded' } }, 429, 'limite'],
    [{ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }, 200, 'bloqueada'], [{ output: [], incomplete_details: { reason: 'content_filter' } }, 200, 'bloqueada'], [{ output: [] }, 200, 'temporal']] as const) {
    imitar(cuerpo, estado); await assert.rejects(pedir(), { tipo });
  }
  imitar({ output: [{ type: 'function_call', call_id: 'c', name: 'f', arguments: '{mal' }] }); assert.deepEqual((await pedir()).llamadas, [{ id: 'c', nombre: 'f', args: {} }]);
});

test('OpenAI: lee fotos con el modelo y notas de voz con el servicio de voz', async () => {
  let p = imitar(texto('Una consola'));
  const foto = await leerArchivo(openai, 'k', 'imagen', 'image/jpeg', Buffer.from('abc')); assert.equal(foto?.texto, 'Una consola'); assert.ok(foto && foto.costoUsd > 0);
  assert.deepEqual((p[0].cuerpo as { input: { content: unknown[] }[] }).input[0].content[0], { type: 'input_image', image_url: 'data:image/jpeg;base64,YWJj', detail: 'auto' });
  p = imitar({ text: 'Un control azul', usage: { type: 'duration', seconds: 60 } });
  const voz = await leerArchivo(openai, 'k', 'audio', 'audio/ogg; codecs=opus', Buffer.from('abc')); assert.equal(voz?.texto, 'Un control azul'); assert.ok(Math.abs((voz?.costoUsd ?? 0) - 0.0045) < 1e-9);
  const f = p[0].cuerpo as FormData; assert.match(p[0].url, /audio\/transcriptions$/); assert.equal(p[0].cabeceras.get('content-type'), null); assert.equal(f.get('model'), 'gpt-transcribe'); assert.equal((f.get('file') as File).name, 'voz.ogg');
  imitar({ text: ' ' }); assert.equal((await leerArchivo(openai, 'k', 'audio', 'audio/ogg', Buffer.alloc(4000)))?.texto, '[no se entiende]');
  await assert.rejects(leerArchivo(openai, 'k', 'audio', 'audio/aac', Buffer.from('a')), { tipo: 'peticion' });
});

test('la política de privacidad nombra a la empresa de IA en uso', () => {
  const o = politicaConIA(TEXTO_PRIVACIDAD, 'openai'); assert.match(o ?? '', /y OpenAI, cuya inteligencia/); assert.doesNotMatch(o ?? '', /Google/);
  assert.equal(politicaConIA(o ?? '', 'gemini'), TEXTO_PRIVACIDAD); assert.equal(politicaConIA('Otro texto', 'openai'), null); assert.equal(politicaConIA('Usamos OpenAI.', 'openai'), 'Usamos OpenAI.');
});
