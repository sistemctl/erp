import { randomUUID } from 'crypto';
import { ErrorIA, pedirJson, type AdaptadorIA, type Llamada, type MensajeIA } from './tipos';

interface Parte { text?: string; thought?: boolean; functionCall?: { id?: string; name?: string; args?: Record<string, unknown> }; }
interface Contenido { role: string; parts: unknown[]; }
interface RespuestaGemini {
  candidates?: { content?: { role?: string; parts?: Parte[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number; cachedContentTokenCount?: number };
}
const MODELO = 'gemini-3.5-flash-lite';

function aContenido(mensaje: MensajeIA): Contenido {
  if (mensaje.rol === 'nativo') return mensaje.nativo as Contenido;
  if (mensaje.rol === 'resultados') {
    return { role: 'user', parts: mensaje.resultados.map(({ llamada, resultado }) => ({
      // El id solo se devuelve si lo asignó Gemini.
      functionResponse: { ...(llamada.id.startsWith('local-') ? {} : { id: llamada.id }), name: llamada.nombre, response: { output: resultado } }
    })) };
  }
  return { role: mensaje.rol === 'asistente' ? 'model' : 'user', parts: [{ text: mensaje.texto }] };
}

/** API REST sin estado (generateContent): Google no conserva la conversación entre llamadas. */
export const gemini: AdaptadorIA = {
  nombre: 'Gemini',
  modelo: MODELO,
  async generar({ clave, modelo = MODELO, sistema, mensajes, herramientas, maxTokens = 1500, signal }) {
    if (!/^[\w.-]{1,80}$/.test(modelo)) throw new ErrorIA('modelo');
    const datos = await pedirJson(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, { 'x-goog-api-key': clave }, {
      ...(sistema ? { systemInstruction: { parts: [{ text: sistema }] } } : {}),
      contents: mensajes.map(aContenido),
      ...(herramientas?.length ? { tools: [{ functionDeclarations: herramientas.map(h => ({ name: h.nombre, description: h.descripcion, parametersJsonSchema: h.parametros })) }] } : {}),
      generationConfig: { maxOutputTokens: maxTokens }
    }, signal) as RespuestaGemini;
    const candidato = datos.candidates?.[0];
    const partes = candidato?.content?.parts ?? [];
    const llamadas: Llamada[] = partes.flatMap(({ functionCall: f }) => f?.name
      ? [{ id: f.id || `local-${randomUUID()}`, nombre: f.name, args: f.args && typeof f.args === 'object' ? f.args : {} }] : []);
    const texto = partes.filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
    if (!texto && !llamadas.length) throw new ErrorIA(candidato?.finishReason === 'MAX_TOKENS' ? 'temporal' : 'bloqueada');
    const uso = datos.usageMetadata ?? {};
    return {
      texto, llamadas, nativo: candidato?.content,
      uso: {
        entrada: (uso.promptTokenCount ?? 0) + (uso.toolUsePromptTokenCount ?? 0),
        salida: (uso.candidatesTokenCount ?? 0) + (uso.thoughtsTokenCount ?? 0),
        cache: uso.cachedContentTokenCount ?? 0
      }
    };
  },
  // US$ por millón de tokens, plan de pago (enero de 2027).
  costo: ({ entrada, salida }) => (entrada * 0.30 + salida * 2.50) / 1e6
};
