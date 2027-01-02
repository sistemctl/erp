import { ErrorIA, pedirJson, type AdaptadorIA, type Llamada, type MensajeIA, type UsoIA } from './tipos';

interface Elemento { type?: string; call_id?: string; name?: string; arguments?: string; content?: { type?: string; text?: string }[]; }
interface RespuestaOpenAI {
  output?: Elemento[]; incomplete_details?: { reason?: string } | null;
  usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } };
}
const BASE = 'https://api.openai.com/v1';
const MODELO = 'gpt-6-luna';
const MODELO_VOZ = 'gpt-transcribe';
/** US$ por millón de tokens y por minuto de voz (enero de 2027). */
const TARIFA = { entrada: 0.10, cache: 0.01, escritura: 0.125, salida: 0.50, minutoVoz: 0.0045 };
/** Formatos de voz que admite OpenAI; el nombre del archivo debe llevar la extensión. */
const EXTENSION: Record<string, string> = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' };
/** Las notas de voz de WhatsApp ocupan unos 2 KB por segundo; solo se usa si no informan la duración. */
const BYTES_POR_SEGUNDO = 2000;

function aEntrada(mensaje: MensajeIA): unknown[] {
  // Los elementos del turno anterior se devuelven sin cambios, como pide la API al no guardar la conversación.
  if (mensaje.rol === 'nativo') return mensaje.nativo as unknown[];
  if (mensaje.rol === 'resultados') return mensaje.resultados.map(({ llamada, resultado }) => ({ type: 'function_call_output', call_id: llamada.id, output: JSON.stringify(resultado) }));
  const role = mensaje.rol === 'asistente' ? 'assistant' : 'user';
  if (!mensaje.archivo) return [{ role, content: mensaje.texto }];
  return [{ role, content: [{ type: 'input_image', image_url: `data:${mensaje.archivo.mime};base64,${mensaje.archivo.datos}`, detail: 'auto' }, { type: 'input_text', text: mensaje.texto }] }];
}
/** El modelo puede devolver argumentos mal formados: se tratan como vacíos y la herramienta los rechaza. */
function leerArgumentos(texto: string | undefined): Record<string, unknown> {
  try {
    const valor: unknown = JSON.parse(texto || '{}');
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor as Record<string, unknown> : {};
  } catch { return {}; }
}
const costo = ({ entrada, salida, cache, escritura = 0 }: UsoIA) =>
  (Math.max(entrada - cache - escritura, 0) * TARIFA.entrada + cache * TARIFA.cache + escritura * TARIFA.escritura + salida * TARIFA.salida) / 1e6;

/** API Responses con store: false: OpenAI no guarda la conversación para consultarla después. */
export const openai: AdaptadorIA = {
  nombre: 'ChatGPT',
  modelo: MODELO,
  async generar({ clave, modelo = MODELO, sistema, mensajes, herramientas, maxTokens = 1500, signal }) {
    const datos = await pedirJson(`${BASE}/responses`, { Authorization: `Bearer ${clave}` }, {
      model: modelo, store: false, reasoning: { effort: 'none' }, max_output_tokens: maxTokens,
      ...(sistema ? { instructions: sistema } : {}),
      input: mensajes.flatMap(aEntrada),
      ...(herramientas?.length ? { tools: herramientas.map(h => ({ type: 'function', name: h.nombre, description: h.descripcion, parameters: h.parametros, strict: false })) } : {})
    }, signal) as RespuestaOpenAI;
    const elementos = datos.output ?? [];
    const llamadas: Llamada[] = elementos.flatMap(e => e.type === 'function_call' && e.name && e.call_id ? [{ id: e.call_id, nombre: e.name, args: leerArgumentos(e.arguments) }] : []);
    const partes = elementos.flatMap(e => e.type === 'message' ? e.content ?? [] : []);
    const texto = partes.filter(p => p.type === 'output_text').map(p => p.text ?? '').join('').trim();
    if (!texto && !llamadas.length) throw new ErrorIA(datos.incomplete_details?.reason === 'content_filter' || partes.some(p => p.type === 'refusal') ? 'bloqueada' : 'temporal');
    const uso = datos.usage ?? {};
    return {
      texto, llamadas, nativo: elementos,
      uso: { entrada: uso.input_tokens ?? 0, salida: uso.output_tokens ?? 0, cache: uso.input_tokens_details?.cached_tokens ?? 0, escritura: uso.input_tokens_details?.cache_write_tokens ?? 0 }
    };
  },
  costo,
  async transcribir({ clave, mime, datos, signal }) {
    const extension = EXTENSION[mime];
    if (!extension) throw new ErrorIA('peticion');
    const formulario = new FormData();
    formulario.append('model', MODELO_VOZ); formulario.append('response_format', 'json'); formulario.append('languages[]', 'es');
    formulario.append('file', new Blob([new Uint8Array(datos)], { type: mime }), `voz.${extension}`);
    const r = await pedirJson(`${BASE}/audio/transcriptions`, { Authorization: `Bearer ${clave}` }, formulario, signal) as { text?: string; usage?: { seconds?: number } };
    return { texto: (r.text ?? '').trim() || '[no se entiende]', costoUsd: (r.usage?.seconds ?? datos.length / BYTES_POR_SEGUNDO) / 60 * TARIFA.minutoVoz };
  }
};
