import { ErrorIA, pedirJson, type AdaptadorIA, type Llamada, type MensajeIA } from './tipos';

interface MensajeOllama { role: string; content?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[]; }
interface RespuestaOllama { message?: MensajeOllama; prompt_eval_count?: number; eval_count?: number; }
/** Un equipo sin tarjeta gráfica tarda mucho más que un servicio en la nube. */
export const TIEMPO_OLLAMA_MS = 90_000;
/** Lo que el modelo puede leer de una vez; el valor de fábrica de Ollama corta las instrucciones del bot. */
const CONTEXTO = 8192;

/** Dirección base de Ollama, sin rutas. null: no es válida. */
export function direccionOllama(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor.trim() || valor.length > 200) return null;
  const texto = valor.trim();
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(texto) ? texto : `http://${texto}`); } catch { return null; }
  const ruta = url.pathname.replace(/\/+$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !['', '/v1', '/api'].includes(ruta)) return null;
  // Direcciones internas de los proveedores de nube: entregan credenciales del servidor.
  if (/^169\.254\.|^\[fe80:|^metadata\./i.test(url.hostname)) return null;
  return url.origin;
}
/** Los modelos «cloud» de Ollama se ejecutan en internet, no en el equipo propio. */
export const esModeloLocal = (valor: unknown): valor is string => typeof valor === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(valor) && !/[:-]cloud$/i.test(valor);

/** Modelos instalados en ese equipo. */
export async function modelosOllama(url: string): Promise<string[]> {
  let respuesta: Response;
  try { respuesta = await fetch(`${url}/api/tags`, { redirect: 'error', signal: AbortSignal.timeout(8000) }); } catch { throw new ErrorIA('temporal'); }
  if (!respuesta.ok) throw new ErrorIA('peticion', respuesta.status);
  const datos = await respuesta.json().catch(() => null) as { models?: { name?: unknown }[] } | null;
  if (!Array.isArray(datos?.models)) throw new ErrorIA('peticion');
  return datos.models.map(m => m?.name).filter(esModeloLocal).slice(0, 100).sort();
}

function aMensajes(mensaje: MensajeIA): unknown[] {
  if (mensaje.rol === 'nativo') return [mensaje.nativo];
  if (mensaje.rol === 'resultados') return mensaje.resultados.map(({ llamada, resultado }) => ({ role: 'tool', tool_name: llamada.nombre, content: JSON.stringify(resultado) }));
  if (mensaje.archivo && !mensaje.archivo.mime.startsWith('image/')) throw new ErrorIA('peticion'); // no lee notas de voz
  return [{ role: mensaje.rol === 'asistente' ? 'assistant' : 'user', content: mensaje.texto, ...(mensaje.archivo ? { images: [mensaje.archivo.datos] } : {}) }];
}
const leerArgumentos = (valor: unknown): Record<string, unknown> => valor && typeof valor === 'object' && !Array.isArray(valor) ? valor as Record<string, unknown> : {};

/** Modelo que corre en un equipo propio: sin clave y sin costo por respuesta. */
export const ollamaCon = (url: string, modeloElegido: string): AdaptadorIA => ({
  nombre: 'Ollama',
  modelo: modeloElegido,
  tiempoMs: TIEMPO_OLLAMA_MS,
  async generar({ modelo = modeloElegido, sistema, mensajes, herramientas, maxTokens = 600, signal }) {
    const datos = await pedirJson(`${url}/api/chat`, {}, {
      model: modelo, stream: false, think: false, keep_alive: '10m',
      messages: [...(sistema ? [{ role: 'system', content: sistema }] : []), ...mensajes.flatMap(aMensajes)],
      ...(herramientas?.length ? { tools: herramientas.map(h => ({ type: 'function', function: { name: h.nombre, description: h.descripcion, parameters: h.parametros } })) } : {}),
      options: { num_ctx: CONTEXTO, num_predict: maxTokens, temperature: 0.3 }
    }, signal, TIEMPO_OLLAMA_MS) as RespuestaOllama;
    const llamadas: Llamada[] = (datos.message?.tool_calls ?? []).flatMap((l, i) => l.function?.name ? [{ id: `o${i}`, nombre: l.function.name, args: leerArgumentos(l.function.arguments) }] : []);
    const texto = (datos.message?.content ?? '').replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').replace(/<br\s*\/?>/gi, '\n').trim();
    if (!texto && !llamadas.length) throw new ErrorIA('temporal');
    return { texto, llamadas, nativo: datos.message, uso: { entrada: datos.prompt_eval_count ?? 0, salida: datos.eval_count ?? 0, cache: 0 } };
  },
  costo: () => 0
});
