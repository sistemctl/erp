import { randomUUID } from 'crypto';
import { ErrorIA, pedirJson, type AdaptadorIA, type Llamada, type MensajeIA, type UsoIA } from './tipos';

interface Parte { text?: string; thought?: boolean; functionCall?: { id?: string; name?: string; args?: Record<string, unknown> }; }
interface Contenido { role: string; parts: unknown[]; }
interface RespuestaGemini {
  candidates?: { content?: { role?: string; parts?: Parte[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number; cachedContentTokenCount?: number };
}
const MODELO = 'gemini-3.5-flash-lite';
interface DatosModelo { nombre: string; entrada: number; salida: number; /** Modelos que razonan antes de responder. */ razona?: 'low'; }
/** Modelos probados con el bot. Precios en US$ por millón de tokens, plan de pago (enero de 2027). */
export const MODELOS_GEMINI: Record<string, DatosModelo> = {
  [MODELO]: { nombre: 'Gemini 3.5 Flash-Lite', entrada: 0.30, salida: 2.50 },
  'gemini-3.8-flash': { nombre: 'Gemini 3.8 Flash', entrada: 1.50, salida: 7.50, razona: 'low' }
};
export const esModeloGemini = (valor: unknown): valor is string => typeof valor === 'string' && Object.hasOwn(MODELOS_GEMINI, valor);
/** Lo que gasta el razonamiento cuenta como salida: se suma aparte para no cortar la respuesta. */
const TOKENS_RAZONAR = 2000;

function aContenido(mensaje: MensajeIA): Contenido {
  if (mensaje.rol === 'nativo') return mensaje.nativo as Contenido;
  if (mensaje.rol === 'resultados') {
    return { role: 'user', parts: mensaje.resultados.map(({ llamada, resultado }) => ({
      // El id solo se devuelve si lo asignó Gemini.
      functionResponse: { ...(llamada.id.startsWith('local-') ? {} : { id: llamada.id }), name: llamada.nombre, response: { output: resultado } }
    })) };
  }
  return { role: mensaje.rol === 'asistente' ? 'model' : 'user', parts: [...(mensaje.archivo ? [{ inlineData: { mimeType: mensaje.archivo.mime, data: mensaje.archivo.datos } }] : []), { text: mensaje.texto }] };
}

/** API REST sin estado (generateContent): Google no conserva la conversación entre llamadas. */
export const gemini: AdaptadorIA = {
  nombre: 'Gemini',
  modelo: MODELO,
  async generar({ clave, modelo = MODELO, sistema, mensajes, herramientas, maxTokens = 1500, signal }) {
    if (!/^[\w.-]{1,80}$/.test(modelo)) throw new ErrorIA('modelo');
    const razona = esModeloGemini(modelo) ? MODELOS_GEMINI[modelo].razona : undefined;
    const datos = await pedirJson(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, { 'x-goog-api-key': clave }, {
      ...(sistema ? { systemInstruction: { parts: [{ text: sistema }] } } : {}),
      contents: mensajes.map(aContenido),
      ...(herramientas?.length ? { tools: [{ functionDeclarations: herramientas.map(h => ({ name: h.nombre, description: h.descripcion, parametersJsonSchema: h.parametros })) }] } : {}),
      generationConfig: razona ? { maxOutputTokens: maxTokens + TOKENS_RAZONAR, thinkingConfig: { thinkingLevel: razona } } : { maxOutputTokens: maxTokens }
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
  costo: uso => costoDe(MODELO, uso)
};
const costoDe = (modelo: string, { entrada, salida }: UsoIA) => (entrada * MODELOS_GEMINI[modelo].entrada + salida * MODELOS_GEMINI[modelo].salida) / 1e6;

/** Gemini con el modelo elegido; si ya no está en la lista, usa el recomendado. */
export function geminiCon(elegido: string): AdaptadorIA {
  const modelo = esModeloGemini(elegido) ? elegido : MODELO;
  // Con respaldo disponible no conviene esperar tanto al modelo elegido.
  const limite = (signal?: AbortSignal) => modelo === MODELO ? signal : AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]);
  return { ...gemini, modelo, generar: peticion => gemini.generar({ ...peticion, modelo, signal: limite(peticion.signal) }), costo: uso => costoDe(modelo, uso) };
}
