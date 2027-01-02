import { test, afterEach } from 'node:test';
import assert = require('node:assert/strict');
import { leerArchivo } from '../services/chatbot-lectura';
import { conversar } from '../services/chatbot-motor';
import { adaptadorDe, respaldoDe } from '../services/ia';
import { direccionOllama, esModeloLocal, modelosOllama, ollamaCon } from '../services/ia/ollama';
import { politicaConIA, TEXTO_PRIVACIDAD } from '../utils/privacidad';

const fetchReal = globalThis.fetch;
afterEach(() => { globalThis.fetch = fetchReal; });
const imitar = (...respuestas: unknown[]) => {
  const pedidos: { url: string; cuerpo: Record<string, unknown>; cabeceras: Headers }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    pedidos.push({ url: String(url), cuerpo: init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}, cabeceras: new Headers(init.headers) });
    const r = respuestas.shift(); return r instanceof Response ? r : Response.json(r);
  }) as typeof fetch;
  return pedidos;
};
const config = { modeloGemini: '', ollamaUrl: 'http://equipo:11434', modeloOllama: 'qwen3.5:2b' };
const ia = ollamaCon(config.ollamaUrl, config.modeloOllama);

test('Ollama: consulta la herramienta, devuelve el turno y no cuesta', async () => {
  const llamada = { role: 'assistant', content: '', tool_calls: [{ function: { name: 'buscar_productos', arguments: { consulta: 'control' } } }] };
  const p = imitar({ message: llamada, prompt_eval_count: 900, eval_count: 20 }, { message: { role: 'assistant', content: '<think>a ver</think>Está en $ 85.000.<br>' }, prompt_eval_count: 950, eval_count: 15 });
  const r = await conversar({ adaptador: adaptadorDe('ollama', config), clave: 'local', empresa: 'Demo', mensaje: '¿control?', historial: [], ejecutar: async (_n, args) => { assert.deepEqual(args, { consulta: 'control' }); return { resultado: { productos: [{ nombre: 'Control', precio: '$ 85.000' }] } }; } });
  assert.equal(r.texto, 'Está en $ 85.000.'); assert.equal(r.costoUsd, 0); assert.equal(r.uso.entrada, 1850);
  assert.equal(p[0].url, 'http://equipo:11434/api/chat'); assert.equal(p[0].cabeceras.get('authorization'), null); assert.equal(p[0].cuerpo.think, false); assert.equal((p[0].cuerpo.options as { num_ctx: number }).num_ctx, 8192);
  const m = p[1].cuerpo.messages as unknown[]; assert.deepEqual(m.at(-2), llamada); assert.deepEqual(m.at(-1), { role: 'tool', tool_name: 'buscar_productos', content: JSON.stringify({ productos: [{ nombre: 'Control', precio: '$ 85.000' }] }) });
  assert.equal(respaldoDe('ollama', config), null);
});

test('Ollama: fallos, fotos y notas de voz', async () => {
  imitar(new Response('{}', { status: 404 })); await assert.rejects(ia.generar({ clave: '', mensajes: [] }), { tipo: 'modelo' });
  imitar({ message: { role: 'assistant', content: '' } }); await assert.rejects(ia.generar({ clave: '', mensajes: [] }), { tipo: 'temporal' });
  const p = imitar({ message: { role: 'assistant', content: 'Una consola' } });
  assert.equal((await leerArchivo(ia, '', 'imagen', 'image/jpeg', Buffer.from('abc')))?.texto, 'Una consola'); assert.deepEqual((p[0].cuerpo.messages as { images?: string[] }[]).at(-1)?.images, ['YWJj']);
  await assert.rejects(leerArchivo(ia, '', 'audio', 'audio/ogg', Buffer.from('abc')), { tipo: 'peticion' });
});

test('Ollama: dirección y modelo se revisan antes de guardarlos', async () => {
  for (const [dada, queda] of [['192.168.1.50:11434', 'http://192.168.1.50:11434'], ['http://equipo:11434/', 'http://equipo:11434'], ['https://ia.ejemplo.com/v1/', 'https://ia.ejemplo.com'], ['localhost:11434', 'http://localhost:11434']]) assert.equal(direccionOllama(dada), queda);
  for (const mala of ['', 'ftp://equipo', 'file:///etc/passwd', 'http://a:b@equipo', 'http://equipo/otra', 'http://equipo?x=1', 'http://169.254.169.254', 'http://2852039166', 7, null]) assert.equal(direccionOllama(mala), null, String(mala));
  assert.ok(esModeloLocal('qwen3.5:2b') && esModeloLocal('hf.co/user/modelo:Q4_K_M')); for (const malo of ['', 'a b', '../x', 'qwen3.5:cloud', 'gpt-oss:120b-cloud', null]) assert.equal(esModeloLocal(malo), false, String(malo));
  imitar({ models: [{ name: 'qwen3.5:2b' }, { name: 'x:cloud' }, { name: 5 }, { name: 'gemma4:e4b' }] }); assert.deepEqual(await modelosOllama('http://e'), ['gemma4:e4b', 'qwen3.5:2b']);
  imitar({ otra: 'cosa' }); await assert.rejects(modelosOllama('http://e'), { tipo: 'peticion' });
});

test('con un modelo propio la política deja de nombrar a otra empresa y se puede volver', () => {
  const o = politicaConIA(TEXTO_PRIVACIDAD, 'ollama') ?? ''; assert.match(o, /y nuestro propio servidor, cuya inteligencia/); assert.doesNotMatch(o, /Google|OpenAI/);
  assert.equal(politicaConIA(o, 'gemini'), TEXTO_PRIVACIDAD); assert.equal(politicaConIA('Otro texto', 'ollama'), 'Otro texto');
});
