/** Contrato común de los proveedores de IA del chatbot. */
/** Servicios en internet: necesitan clave. */
export const PROVEEDORES_NUBE = ['gemini', 'openai', 'deepseek'] as const;
export type ProveedorNube = typeof PROVEEDORES_NUBE[number];
/** Ollama corre en un equipo propio: usa dirección y modelo en vez de clave. */
export const PROVEEDORES = [...PROVEEDORES_NUBE, 'ollama'] as const;
export type Proveedor = typeof PROVEEDORES[number];
export const esProveedor = (valor: unknown): valor is Proveedor => PROVEEDORES.includes(valor as Proveedor);
export const usaClave = (valor: unknown): valor is ProveedorNube => PROVEEDORES_NUBE.includes(valor as ProveedorNube);

export interface Herramienta { nombre: string; descripcion: string; parametros: Record<string, unknown>; }
export interface Llamada { id: string; nombre: string; args: Record<string, unknown>; }
export type MensajeIA =
  /** archivo: foto o audio en base64. Gemini admite ambos; OpenAI, solo fotos; DeepSeek, ninguno. */
  | { rol: 'usuario' | 'asistente'; texto: string; archivo?: { mime: string; datos: string } }
  /** Turno del modelo tal como llegó: algunos proveedores exigen devolverlo sin cambios. */
  | { rol: 'nativo'; nativo: unknown }
  | { rol: 'resultados'; resultados: { llamada: Llamada; resultado: Record<string, unknown> }[] };
/** escritura: tokens guardados en caché, si el proveedor los cobra aparte. */
export interface UsoIA { entrada: number; salida: number; cache: number; escritura?: number; }
export interface PeticionIA {
  clave: string; modelo?: string; sistema?: string; mensajes: MensajeIA[];
  herramientas?: Herramienta[]; maxTokens?: number; signal?: AbortSignal;
}
export interface RespuestaIA { texto: string; llamadas: Llamada[]; nativo: unknown; uso: UsoIA; }
export interface AdaptadorIA {
  nombre: string; modelo: string;
  /** Tiempo máximo para toda la respuesta, si necesita más del habitual. */
  tiempoMs?: number;
  generar(peticion: PeticionIA): Promise<RespuestaIA>;
  /** Costo estimado en dólares según la tarifa publicada. */
  costo(uso: UsoIA, fecha?: Date): number;
  /** Notas de voz, si el proveedor usa un servicio aparte. */
  transcribir?(peticion: { clave: string; mime: string; datos: Buffer; signal?: AbortSignal }): Promise<{ texto: string; costoUsd: number }>;
}

export type TipoErrorIA = 'clave' | 'saldo' | 'limite' | 'modelo' | 'temporal' | 'bloqueada' | 'peticion';
const MENSAJES: Record<TipoErrorIA, string> = {
  clave: 'La clave no es válida o no tiene permiso.',
  saldo: 'La cuenta no tiene saldo.',
  limite: 'Se alcanzó el límite de uso o de gasto de la cuenta.',
  modelo: 'El modelo configurado no está disponible.',
  temporal: 'El servicio de IA no respondió. Intente de nuevo en un momento.',
  bloqueada: 'El servicio de IA no quiso responder a ese mensaje.',
  peticion: 'El servicio de IA rechazó la consulta.'
};
/** Nunca incluye la clave ni el texto devuelto por el proveedor. */
export class ErrorIA extends Error {
  constructor(public readonly tipo: TipoErrorIA, public readonly estado?: number) {
    super(MENSAJES[tipo]);
    this.name = 'ErrorIA';
  }
}

const esperar = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** POST con tiempo límite y un solo reintento si el servicio está saturado. */
export async function pedirJson(url: string, cabeceras: Record<string, string>, cuerpo: unknown, signal?: AbortSignal, limiteMs = 20_000): Promise<unknown> {
  for (let intento = 0; ; intento++) {
    let respuesta: Response;
    try {
      const limite = AbortSignal.timeout(limiteMs);
      respuesta = await fetch(url, {
        method: 'POST', redirect: 'error',
        headers: { ...(cuerpo instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...cabeceras },
        body: cuerpo instanceof FormData ? cuerpo : JSON.stringify(cuerpo),
        signal: signal ? AbortSignal.any([signal, limite]) : limite
      });
      if (respuesta.ok) return await respuesta.json();
    } catch { throw new ErrorIA('temporal'); }
    const estado = respuesta.status;
    const detalle = await respuesta.text().catch(() => '');
    if ([500, 502, 503, 504].includes(estado)) {
      if (intento === 0 && !signal?.aborted) { await esperar(700); continue; }
      throw new ErrorIA('temporal', estado);
    }
    if (estado === 401 || estado === 403 || /API_KEY_INVALID|API key not valid/i.test(detalle)) throw new ErrorIA('clave', estado);
    if (estado === 402 || (estado === 429 && /credit_balance_exhausted|insufficient_quota/.test(detalle))) throw new ErrorIA('saldo', estado);
    if (estado === 429) throw new ErrorIA('limite', estado);
    if (estado === 404) throw new ErrorIA('modelo', estado);
    throw new ErrorIA('peticion', estado);
  }
}
