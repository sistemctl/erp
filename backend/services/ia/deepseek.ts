import { ErrorIA, pedirJson, type AdaptadorIA, type Llamada, type MensajeIA } from './tipos';

interface MensajeDeepseek { role: string; content?: string | null; tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[]; }
interface RespuestaDeepseek {
  choices?: { message?: MensajeDeepseek; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
}
const MODELO = 'deepseek-flash';

function aMensajes(mensaje: MensajeIA): unknown[] {
  if (mensaje.rol === 'nativo') return [mensaje.nativo];
  if (mensaje.rol === 'resultados') {
    return mensaje.resultados.map(({ llamada, resultado }) => ({ role: 'tool', tool_call_id: llamada.id, content: JSON.stringify(resultado) }));
  }
  return [{ role: mensaje.rol === 'asistente' ? 'assistant' : 'user', content: mensaje.texto }];
}

/** El modelo puede devolver argumentos mal formados: se tratan como vacíos y la herramienta los rechaza. */
function leerArgumentos(texto: string | undefined): Record<string, unknown> {
  try {
    const valor: unknown = JSON.parse(texto || '{}');
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor as Record<string, unknown> : {};
  } catch { return {}; }
}

/** Horas pico (lunes a viernes, UTC): la tarifa es el doble. En Colombia caen de noche y madrugada. */
export function esHoraPico(fecha: Date): boolean {
  const dia = fecha.getUTCDay(), hora = fecha.getUTCHours();
  return dia >= 1 && dia <= 5 && ((hora >= 1 && hora < 4) || (hora >= 6 && hora < 10));
}

export const deepseek: AdaptadorIA = {
  nombre: 'DeepSeek',
  modelo: MODELO,
  async generar({ clave, modelo = MODELO, sistema, mensajes, herramientas, maxTokens = 1500, signal }) {
    const datos = await pedirJson('https://api.deepseek.com/chat/completions', { Authorization: `Bearer ${clave}` }, {
      model: modelo,
      thinking: { type: 'disabled' },
      messages: [...(sistema ? [{ role: 'system', content: sistema }] : []), ...mensajes.flatMap(aMensajes)],
      ...(herramientas?.length ? { tools: herramientas.map(h => ({ type: 'function', function: { name: h.nombre, description: h.descripcion, parameters: h.parametros } })) } : {}),
      max_tokens: maxTokens,
      temperature: 0.3
    }, signal) as RespuestaDeepseek;
    const opcion = datos.choices?.[0];
    const llamadas: Llamada[] = (opcion?.message?.tool_calls ?? []).flatMap(l => l.function?.name
      ? [{ id: l.id, nombre: l.function.name, args: leerArgumentos(l.function.arguments) }] : []);
    const texto = (opcion?.message?.content ?? '').trim();
    if (!texto && !llamadas.length) throw new ErrorIA(opcion?.finish_reason === 'content_filter' ? 'bloqueada' : 'temporal');
    return {
      texto, llamadas, nativo: opcion?.message,
      uso: { entrada: datos.usage?.prompt_tokens ?? 0, salida: datos.usage?.completion_tokens ?? 0, cache: datos.usage?.prompt_cache_hit_tokens ?? 0 }
    };
  },
  // US$ por millón de tokens fuera de hora pico (enero de 2027).
  costo: ({ entrada, salida, cache }, fecha = new Date()) =>
    (Math.max(entrada - cache, 0) * 0.15 + cache * 0.003 + salida * 0.60) * (esHoraPico(fecha) ? 2 : 1) / 1e6
};
