import crypto = require('crypto');

/** Cliente de la API oficial de WhatsApp (Meta Cloud API). */
const BASE = 'https://graph.facebook.com/v27.0';
export interface CredencialesWhatsapp { phoneId: string; token: string; }
export interface DestinoWhatsapp { telefono: string | null; contacto: string | null; }

const MENSAJES: Record<number, string> = {
  10: 'La clave de Meta no tiene permiso para esta operación.',
  100: 'Meta no reconoció los datos enviados. Revise los identificadores.',
  190: 'La clave de acceso de Meta venció o no es válida.',
  130429: 'WhatsApp está limitando los envíos. Intente en un momento.',
  131026: 'WhatsApp no pudo entregar el mensaje a este contacto.',
  131030: 'Este celular no está en la lista de destinatarios de prueba de Meta. Agréguelo en Meta, en «Paso 1. Pruébalo».',
  131042: 'Meta tiene un problema con el medio de pago de la cuenta.',
  131047: 'Pasaron más de 24 horas desde el último mensaje del cliente.',
  131048: 'WhatsApp restringió el número por reportes o bloqueos.',
  131056: 'Demasiados mensajes seguidos a este contacto. Intente en un momento.',
  133005: 'El PIN de verificación no es correcto.',
  133016: 'Demasiados intentos de registro. Hay que esperar 72 horas.'
};
/** Errores de la cuenta, no de un mensaje puntual: se muestran en los ajustes. */
const DE_CUENTA = new Set([10, 190, 131042, 131048]);
export const describirCodigo = (codigo: number) => MENSAJES[codigo]
  ?? (codigo >= 200 && codigo < 300 ? MENSAJES[10] : `Meta rechazó la operación (código ${codigo || 'desconocido'}).`);

/** Nunca incluye la clave ni el texto devuelto por Meta. */
export class ErrorWhatsapp extends Error {
  constructor(public readonly codigo: number, mensaje = describirCodigo(codigo)) { super(mensaje); this.name = 'ErrorWhatsapp'; }
  get deCuenta(): boolean { return DE_CUENTA.has(this.codigo) || (this.codigo >= 200 && this.codigo < 300); }
}

async function graph(token: string, ruta: string, cuerpo?: unknown): Promise<Record<string, unknown>> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${BASE}/${ruta}`, {
      method: cuerpo === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}`, ...(cuerpo === undefined || cuerpo instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      ...(cuerpo === undefined ? {} : { body: cuerpo instanceof FormData ? cuerpo : JSON.stringify(cuerpo) })
    });
  } catch { throw new ErrorWhatsapp(0, 'WhatsApp no respondió. Intente de nuevo en un momento.'); }
  const datos = await respuesta.json().catch(() => ({})) as Record<string, unknown>;
  if (respuesta.ok) return datos;
  throw new ErrorWhatsapp(Number((datos.error as { code?: number } | undefined)?.code) || 0);
}

const id = (valor: string) => encodeURIComponent(valor);

/** Límites de Meta para mensajes con botones: 1.024 caracteres de texto y 20 por título. */
export const MAX_TEXTO_BOTONES = 1024;
export interface BotonWhatsapp { id: string; titulo: string; }
/** Devuelve el identificador del mensaje. Aceptado no es entregado: eso llega por el webhook. */
export async function enviarTexto({ phoneId, token }: CredencialesWhatsapp, destino: DestinoWhatsapp, texto: string, botones: readonly BotonWhatsapp[] = []): Promise<string | null> {
  const datos = await graph(token, `${id(phoneId)}/messages`, {
    messaging_product: 'whatsapp', recipient_type: 'individual',
    ...(destino.telefono ? { to: destino.telefono } : { recipient: destino.contacto }),
    ...(botones.length ? {
      type: 'interactive',
      interactive: { type: 'button', body: { text: texto.slice(0, MAX_TEXTO_BOTONES) }, action: { buttons: botones.map(b => ({ type: 'reply', reply: { id: b.id, title: b.titulo } })) } }
    } : { type: 'text', text: { preview_url: false, body: texto } })
  });
  return (datos.messages as { id?: string }[] | undefined)?.[0]?.id ?? null;
}

/** Sube la foto a Meta y la envía: así no depende de que Meta pueda abrir la página. */
export async function enviarImagen({ phoneId, token }: CredencialesWhatsapp, destino: DestinoWhatsapp, jpeg: Buffer, pie: string): Promise<string | null> {
  const formulario = new FormData();
  formulario.append('messaging_product', 'whatsapp'); formulario.append('type', 'image/jpeg');
  formulario.append('file', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'producto.jpg');
  const subida = await graph(token, `${id(phoneId)}/media`, formulario);
  if (typeof subida.id !== 'string') throw new ErrorWhatsapp(0, 'Meta no recibió la foto.');
  const datos = await graph(token, `${id(phoneId)}/messages`, {
    messaging_product: 'whatsapp', recipient_type: 'individual', ...(destino.telefono ? { to: destino.telefono } : { recipient: destino.contacto }),
    type: 'image', image: { id: subida.id, caption: pie.slice(0, 1024) }
  });
  return (datos.messages as { id?: string }[] | undefined)?.[0]?.id ?? null;
}

/** Marca como leído y muestra "escribiendo…". */
export async function mostrarEscribiendo({ phoneId, token }: CredencialesWhatsapp, mensajeId: string): Promise<void> {
  await graph(token, `${id(phoneId)}/messages`, { messaging_product: 'whatsapp', status: 'read', message_id: mensajeId, typing_indicator: { type: 'text' } });
}

export async function consultarNumero({ phoneId, token }: CredencialesWhatsapp): Promise<{ numero: string; nombre: string; estado: string }> {
  const d = await graph(token, `${id(phoneId)}?fields=display_phone_number,verified_name,status`);
  return { numero: String(d.display_phone_number ?? ''), nombre: String(d.verified_name ?? ''), estado: String(d.status ?? '') };
}
/** Pide a Meta que envíe al webhook los mensajes de esta cuenta. */
export async function suscribirCuenta(token: string, wabaId: string): Promise<void> { await graph(token, `${id(wabaId)}/subscribed_apps`, {}); }
export async function registrarNumero({ phoneId, token }: CredencialesWhatsapp, pin: string): Promise<void> {
  await graph(token, `${id(phoneId)}/register`, { messaging_product: 'whatsapp', pin });
}

const MAX_ARCHIVO = 25 * 1024 * 1024;
const HOST_META = /(?:^|\.)(?:fbsbx\.com|fbcdn\.net|whatsapp\.net|facebook\.com)$/;
/** Descarga una foto o audio recibido. Meta lo conserva 7 días; aquí no se guarda. */
export async function descargarArchivo(token: string, archivoId: string): Promise<Buffer> {
  const { url } = await graph(token, id(archivoId));
  const destino = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null;
  // La clave solo se envía a servidores de Meta.
  if (destino?.protocol !== 'https:' || !HOST_META.test(destino.hostname)) throw new ErrorWhatsapp(0, 'Meta devolvió una dirección no válida para el archivo.');
  const partes: Buffer[] = [];
  let total = 0;
  try {
    const respuesta = await fetch(destino, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (!respuesta.ok || !respuesta.body) throw new Error(String(respuesta.status));
    for await (const parte of respuesta.body) {
      total += parte.length;
      if (total > MAX_ARCHIVO) throw new ErrorWhatsapp(0, 'El archivo es demasiado grande para abrirlo aquí.');
      partes.push(Buffer.from(parte));
    }
  } catch (error) {
    throw error instanceof ErrorWhatsapp ? error : new ErrorWhatsapp(0, 'No se pudo descargar el archivo. WhatsApp solo lo conserva 7 días.');
  }
  return Buffer.concat(partes);
}

export function firmaValida(cuerpo: Buffer, cabecera: string | undefined, secreto: string): boolean {
  const recibida = /^sha256=([0-9a-f]{64})$/i.exec(cabecera ?? '')?.[1];
  if (!recibida) return false;
  return crypto.timingSafeEqual(Buffer.from(recibida, 'hex'), crypto.createHmac('sha256', secreto).update(cuerpo).digest());
}
/** Token que Meta repite al validar la dirección del webhook. Se deriva: no hay que guardarlo. */
export function tokenVerificacion(): string {
  return crypto.createHmac('sha256', process.env.JWT_SECRET || '').update('erp:whatsapp:webhook:v1').digest('hex').slice(0, 40);
}
