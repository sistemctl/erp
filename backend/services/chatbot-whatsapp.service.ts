import { Op } from 'sequelize';
import models = require('../models');
import type ConfigModel = require('../models/ChatbotConfig');
import type ConversacionModel = require('../models/ChatbotConversacion');
import type MensajeModel = require('../models/ChatbotMensaje');
import type { PoliticaPrivacidad, WhatsappEstadoDTO } from '../../shared/contracts';
import { descifrar } from '../utils/cifrado';
import { emitirCambio } from '../utils/eventos';
import { TEXTO_PRIVACIDAD } from '../utils/privacidad';
import { getPublicOrigin } from '../utils/public-url';
import { hoyBogota, inicioDiaBogota } from '../utils/rango-bogota';
import { TEXTO_PERSONA } from './chatbot-motor';
import { consultarIA, leerClave, MAX_CARACTERES, obtenerConfig, respuestasDeHoy } from './chatbot.service';
import { enviarTexto, ErrorWhatsapp, mostrarEscribiendo, tokenVerificacion, type CredencialesWhatsapp } from './whatsapp-api';

const { sequelize, ChatbotConversacion, ChatbotMensaje, ConfiguracionSistema } = models;
const DIA_MS = 24 * 3600_000;
/** Espera por si el cliente escribe en varios mensajes cortos. */
const ESPERA_MS = 2500;
/** Un mensaje que llega muy tarde (servidor caído) lo revisa una persona. */
const MAX_RETRASO_MS = 30 * 60_000;
/** Máximo de respuestas con IA por contacto al día: nadie puede agotar solo el límite general. */
const MAX_POR_CONTACTO = 30;
export const USO_TOKEN = 'whatsapp:token';
export const USO_SECRETO = 'whatsapp:secreto';
export const AVISO_DATOS = 'Este chat usa un asistente con inteligencia artificial. Al continuar, autorizas a {empresa} a tratar los datos que nos escribas para atender tu solicitud. Puedes pedir por aquí que los consultemos, corrijamos o eliminemos.';

export function credenciales(config: ConfigModel): CredencialesWhatsapp | null {
  const token = descifrar(config.waToken, USO_TOKEN);
  return token && config.waPhoneId ? { phoneId: config.waPhoneId, token } : null;
}
export const secretoApp = (config: ConfigModel) => descifrar(config.waAppSecret, USO_SECRETO);
export const ventanaHasta = (c: ConversacionModel) => c.ultimoClienteEn ? new Date(c.ultimoClienteEn.getTime() + DIA_MS) : null;
const avisar = () => emitirCambio('whatsapp', null);

export async function politicaPrivacidad(config: ConfigModel): Promise<PoliticaPrivacidad> {
  if (config.privacidad) return config.privacidad;
  const empresa = await ConfiguracionSistema.findOne({ attributes: ['empresa', 'direccion', 'telefono'] });
  return { publicada: false, nombre: empresa?.empresa ?? '', direccion: empresa?.direccion ? `Sede principal: ${empresa.direccion}` : '', telefono: empresa?.telefono ?? '', correo: '', texto: TEXTO_PRIVACIDAD };
}

export async function estadoWhatsapp(config: ConfigModel, completo: boolean): Promise<WhatsappEstadoDTO> {
  const origen = getPublicOrigin();
  const enviadosMes = await ChatbotMensaje.count({ where: { rol: { [Op.in]: ['bot', 'asesor'] }, waId: { [Op.ne]: null }, createdAt: { [Op.gte]: inicioDiaBogota(`${hoyBogota().slice(0, 7)}-01`) } } });
  return {
    conectado: !!(credenciales(config) && secretoApp(config) && config.waNumero), numero: config.waNumero, error: config.waError,
    phoneId: config.waPhoneId ?? '', wabaId: config.waWabaId ?? '', token: !!descifrar(config.waToken, USO_TOKEN), appSecret: !!secretoApp(config),
    webhookUrl: completo && origen ? `${origen}/api/whatsapp/webhook` : null, tokenVerificacion: completo ? tokenVerificacion() : null,
    modoPrueba: config.modoPrueba, numerosPrueba: config.numerosPrueba, avisoDatos: config.avisoDatos || AVISO_DATOS, enviadosMes,
    privacidad: await politicaPrivacidad(config), privacidadUrl: origen ? `${origen}/privacidad` : null
  };
}

// ── Recepción ──
type Objeto = Record<string, unknown>;
const objeto = (valor: unknown): Objeto => valor && typeof valor === 'object' && !Array.isArray(valor) ? valor as Objeto : {};
const lista = (valor: unknown): Objeto[] => Array.isArray(valor) ? valor.map(objeto) : [];
const cadena = (valor: unknown, maximo: number) => typeof valor === 'string' ? valor.replaceAll('\0', '').slice(0, maximo) : '';

interface Contenido { tipo: string; contenido: string; archivo: MensajeModel['archivo']; }
const ARCHIVOS: Record<string, string> = { image: 'imagen', audio: 'audio', video: 'video', document: 'documento', sticker: 'sticker' };
/** Convierte un mensaje de Meta. null: no es algo que se deba contestar (reacciones, avisos del sistema). */
export function leerMensaje(m: Objeto): Contenido | null {
  const tipo = cadena(m.type, 40), dato = objeto(m[tipo]);
  const texto = (contenido: string): Contenido => ({ tipo: 'texto', contenido, archivo: null });
  if (tipo === 'text') return texto(cadena(dato.body, 4096));
  if (tipo === 'button') return texto(cadena(dato.text, 1000));
  if (tipo === 'interactive') {
    const titulo = cadena(objeto(dato.button_reply).title, 1000) || cadena(objeto(dato.list_reply).title, 1000);
    return titulo ? texto(titulo) : { tipo: 'otro', contenido: '', archivo: null };
  }
  if (tipo === 'reaction' || tipo === 'system') return null;
  if (ARCHIVOS[tipo]) {
    const archivoId = cadena(dato.id, 200);
    return { tipo: ARCHIVOS[tipo], contenido: cadena(dato.caption, 4096), archivo: archivoId ? { id: archivoId, mime: cadena(dato.mime_type, 100), nombre: cadena(dato.filename, 200) || null } : null };
  }
  if (tipo === 'location' && Number.isFinite(dato.latitude) && Number.isFinite(dato.longitude)) {
    return { tipo: 'ubicacion', contenido: `https://maps.google.com/?q=${dato.latitude},${dato.longitude}`, archivo: null };
  }
  return { tipo: 'otro', contenido: '', archivo: null };
}

async function guardarEntrante(m: Objeto, contactos: Objeto[]): Promise<string | null> {
  const telefono = /^\d{6,20}$/.exec(cadena(m.from, 30))?.[0] ?? null;
  const contacto = cadena(m.from_user_id, 160) || telefono;
  const waId = cadena(m.id, 255), datos = leerMensaje(m);
  if (!contacto || !waId || !datos) return null;
  const perfil = contactos.find(c => c.user_id === contacto || (telefono && c.wa_id === telefono)) ?? {};
  const nombre = cadena(objeto(perfil.profile).name, 160) || null;
  const segundos = Number(m.timestamp), ahora = new Date();
  const enviado = Number.isFinite(segundos) && segundos > 0 ? new Date(Math.min(segundos * 1000, ahora.getTime())) : ahora;

  return sequelize.transaction(async transaction => {
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext($1))', { bind: [`whatsapp:${contacto}`], transaction });
    if (await ChatbotMensaje.count({ where: { waId }, transaction })) return null;
    const conversacion = await ChatbotConversacion.findOne({ where: { contacto }, transaction, lock: transaction.LOCK.UPDATE })
      ?? await ChatbotConversacion.create({ canal: 'whatsapp', contacto }, { transaction });
    // Ya atendida y sin movimiento en un día: el bot vuelve a recibir.
    const retoma = conversacion.estado === 'persona' && !conversacion.esperandoDesde && ahora.getTime() - (conversacion.ultimoMensajeEn?.getTime() ?? 0) > DIA_MS;
    const conBot = conversacion.estado === 'bot' || retoma;
    await ChatbotMensaje.create({ conversacionId: conversacion.id, rol: 'cliente', waId, ...datos, atendido: !conBot }, { transaction });
    await conversacion.update({
      ...(telefono ? { telefono } : {}), ...(nombre ? { nombre } : {}),
      ...(retoma ? { estado: 'bot' as const, motivo: null, asignadoA: null, intentosReparacion: 0 } : {}),
      noLeidos: conversacion.noLeidos + 1, ultimoMensajeEn: ahora,
      ultimoClienteEn: new Date(Math.max(enviado.getTime(), conversacion.ultimoClienteEn?.getTime() ?? 0)),
      ...(conBot || conversacion.esperandoDesde ? {} : { esperandoDesde: ahora })
    }, { transaction });
    return conBot ? conversacion.id : null;
  });
}

const ORDEN_ENVIO = ['enviando', 'enviado', 'entregado', 'leido'] as const;
const ESTADOS_META: Record<string, typeof ORDEN_ENVIO[number]> = { sent: 'enviado', delivered: 'entregado', read: 'leido', played: 'leido' };
async function guardarEstado(s: Objeto): Promise<void> {
  const mensaje = await ChatbotMensaje.findOne({ where: { waId: cadena(s.id, 255), rol: { [Op.ne]: 'cliente' } } });
  if (!mensaje || mensaje.envio === 'fallido') return;
  if (s.status === 'failed') {
    const error = new ErrorWhatsapp(Number(lista(s.errors)[0]?.code) || 0);
    await marcarFallido(mensaje, error);
    return;
  }
  const nuevo = ESTADOS_META[cadena(s.status, 20)];
  if (nuevo && ORDEN_ENVIO.indexOf(nuevo) > ORDEN_ENVIO.indexOf(mensaje.envio ?? 'enviando')) await mensaje.update({ envio: nuevo });
}

/** Guarda lo recibido y responde enseguida a Meta; el bot contesta después. */
export async function recibirWebhook(config: ConfigModel, cuerpo: unknown): Promise<void> {
  const raiz = objeto(cuerpo);
  if (raiz.object !== 'whatsapp_business_account') return;
  let hubo = false;
  for (const cambio of lista(raiz.entry).flatMap(e => lista(e.changes))) {
    const valor = objeto(cambio.value);
    if (cambio.field !== 'messages' || objeto(valor.metadata).phone_number_id !== config.waPhoneId) continue;
    for (const m of lista(valor.messages)) {
      const pendiente = await guardarEntrante(m, lista(valor.contacts));
      if (pendiente) programar(pendiente);
      hubo = true;
    }
    for (const s of lista(valor.statuses)) { await guardarEstado(s); hubo = true; }
  }
  if (hubo) avisar();
}

// ── Respuesta del bot ──
const temporizadores = new Map<string, NodeJS.Timeout>();
const enCurso = new Set<string>();
function programar(id: string): void {
  clearTimeout(temporizadores.get(id));
  temporizadores.set(id, setTimeout(() => {
    temporizadores.delete(id);
    void atender(id).catch(error => console.error('[WhatsApp] No se pudo atender:', error instanceof Error ? error.message : error));
  }, ESPERA_MS));
}

const aTexto = (m: MensajeModel) => m.tipo === 'texto' ? m.contenido : `[El cliente envió: ${m.tipo}] ${m.tipo === 'ubicacion' ? '' : m.contenido}`.trim();
/** WhatsApp usa un solo asterisco para negrita. */
export const formatoWhatsapp = (texto: string) => texto.replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^#{1,6}\s+/gm, '').slice(0, 4000);

/** Motivo para entregar el chat a una persona sin escribirle al cliente, o null si el bot puede contestar. */
export function motivoSinBot(config: Pick<ConfigModel, 'activo' | 'modoPrueba' | 'numerosPrueba' | 'proveedor'>, telefono: string | null): string | null {
  if (!config.activo) return 'El bot está apagado';
  if (config.modoPrueba && !(telefono && config.numerosPrueba.includes(telefono))) return 'Modo de prueba: el bot solo responde a los números autorizados';
  if (config.proveedor === 'deepseek') return 'DeepSeek no se puede usar con clientes de WhatsApp';
  return null;
}

export async function atender(id: string): Promise<void> {
  if (enCurso.has(id)) { programar(id); return; }
  enCurso.add(id);
  try { while (await atenderPendientes(id)); } finally { enCurso.delete(id); }
}

/** El aviso de datos va con la primera respuesta; si esa no se entregó, hay que repetirlo. */
async function faltaAviso({ id, avisoEn }: ConversacionModel): Promise<boolean> {
  if (!avisoEn) return true;
  const conAviso = await ChatbotMensaje.findOne({ attributes: ['envio'], where: { conversacionId: id, rol: 'bot', createdAt: { [Op.gte]: avisoEn } }, order: [['createdAt', 'ASC']] });
  return conAviso?.envio === 'fallido';
}

/** Contesta los mensajes acumulados. Devuelve true si conviene revisar si llegaron más. */
async function atenderPendientes(id: string): Promise<boolean> {
  const [config, conversacion, pendientes] = await Promise.all([
    obtenerConfig(), ChatbotConversacion.findByPk(id), ChatbotMensaje.findAll({ where: { conversacionId: id, rol: 'cliente', atendido: false }, order: [['createdAt', 'ASC']] })
  ]);
  if (!conversacion || conversacion.estado !== 'bot' || !pendientes.length) return false;
  const ids = pendientes.map(m => m.id), cred = credenciales(config);

  const silencio = motivoSinBot(config, conversacion.telefono) ?? (!cred ? 'WhatsApp no está conectado' : null)
    ?? (Date.now() - pendientes[0].createdAt.getTime() > MAX_RETRASO_MS || Date.now() - (conversacion.ultimoClienteEn?.getTime() ?? 0) > MAX_RETRASO_MS ? 'El mensaje llegó con retraso' : null);
  if (silencio || !cred) { await cerrarTurno(id, ids, { motivo: silencio ?? '' }); return false; }

  const ultimoWaId = pendientes[pendientes.length - 1].waId;
  if (ultimoWaId) void mostrarEscribiendo(cred, ultimoWaId).catch(() => { /* solo es un detalle visual */ });

  const clave = leerClave(config, config.proveedor);
  const delContacto = await ChatbotMensaje.count({ where: { conversacionId: id, rol: 'bot', proveedor: { [Op.ne]: null }, createdAt: { [Op.gte]: inicioDiaBogota(hoyBogota()) } } });
  const sinIA = pendientes.some(m => m.tipo !== 'texto') ? 'El cliente envió un archivo o un mensaje que el bot no puede leer'
    : !clave ? 'Falta la clave de la IA'
    : delContacto >= MAX_POR_CONTACTO ? 'El cliente llegó al máximo de respuestas del bot por hoy'
    : await respuestasDeHoy() >= config.limiteDiario ? 'Se alcanzó el límite diario de respuestas' : null;

  const turno: Turno = { motivo: null };
  let texto: string;
  if (sinIA || !clave) { texto = TEXTO_PERSONA; turno.motivo = sinIA; }
  else {
    const historial = (await ChatbotMensaje.findAll({ where: { conversacionId: id, id: { [Op.notIn]: ids } }, order: [['createdAt', 'DESC']], limit: 12 })).reverse()
      .filter(m => m.rol === 'cliente' || m.envio !== 'fallido').map(m => ({ rol: m.rol, contenido: aTexto(m), trazas: m.trazas }));
    const { r, duracionMs, intentosReparacion } = await consultarIA({
      config, proveedor: config.proveedor, clave, mensaje: pendientes.map(m => m.contenido).join('\n').slice(-MAX_CARACTERES), historial,
      intentosReparacion: conversacion.intentosReparacion, urlPublica: getPublicOrigin() ?? ''
    });
    texto = r.texto;
    turno.motivo = r.resultado === 'ok' ? null : r.motivo ?? 'El bot no pudo responder';
    turno.intentosReparacion = intentosReparacion;
    turno.ia = { proveedor: config.proveedor, tokensEntrada: r.uso.entrada, tokensSalida: r.uso.salida, costoUsd: r.costoUsd.toFixed(6), duracionMs, trazas: r.trazas, resultado: r.resultado };
  }
  if (turno.motivo && config.horario.trim()) texto += `\n\nHorario de atención: ${config.horario.trim()}`;
  if (await faltaAviso(conversacion)) {
    const empresa = (await ConfiguracionSistema.findOne({ attributes: ['empresa'] }))?.empresa || 'la tienda';
    const enlace = config.privacidad?.publicada && getPublicOrigin() ? `\nPolítica de privacidad: ${getPublicOrigin()}/privacidad` : '';
    texto = [config.bienvenida.trim(), texto, `_${(config.avisoDatos || AVISO_DATOS).replaceAll('{empresa}', empresa)}_${enlace}`].filter(Boolean).join('\n\n');
    turno.aviso = true;
  }
  turno.texto = formatoWhatsapp(texto);
  const mensaje = await cerrarTurno(id, ids, turno);
  if (!mensaje) return false;
  await entregar(config, cred, conversacion, mensaje);
  return true;
}

interface Turno {
  motivo: string | null; texto?: string; intentosReparacion?: number; aviso?: boolean;
  ia?: Pick<MensajeModel, 'proveedor' | 'tokensEntrada' | 'tokensSalida' | 'costoUsd' | 'duracionMs' | 'trazas' | 'resultado'>;
}
/** Registra el turno antes de enviarlo. null: no hay nada que enviar (por ejemplo, un asesor tomó el chat mientras tanto). */
async function cerrarTurno(id: string, ids: string[], turno: Turno): Promise<MensajeModel | null> {
  const mensaje = await sequelize.transaction(async transaction => {
    const actual = await ChatbotConversacion.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    await ChatbotMensaje.update({ atendido: true }, { where: { id: { [Op.in]: ids } }, transaction });
    if (!actual || actual.estado !== 'bot') return null;
    const ahora = new Date();
    await actual.update({
      ...(turno.intentosReparacion === undefined ? {} : { intentosReparacion: turno.intentosReparacion }),
      ...(turno.aviso ? { avisoEn: ahora } : {}), ...(turno.texto ? { ultimoMensajeEn: ahora } : {}),
      ...(turno.motivo ? { estado: 'persona' as const, motivo: turno.motivo.slice(0, 255), esperandoDesde: ahora } : { noLeidos: 0 })
    }, { transaction });
    // Lo que llegó mientras tanto queda para la persona que atienda.
    if (turno.motivo) await ChatbotMensaje.update({ atendido: true }, { where: { conversacionId: id, atendido: false }, transaction });
    if (!turno.texto) return null;
    return ChatbotMensaje.create({ conversacionId: id, rol: 'bot', contenido: turno.texto, envio: 'enviando', ...(turno.ia ?? { resultado: 'persona' }) }, { transaction });
  });
  avisar();
  return mensaje;
}

async function marcarFallido(mensaje: MensajeModel, error: ErrorWhatsapp): Promise<void> {
  // Código 0: no se sabe si Meta alcanzó a recibirlo.
  const detalle = error.codigo ? error.message : `${error.message} Confirme si el mensaje llegó antes de repetirlo.`;
  await mensaje.update({ envio: 'fallido', errorEnvio: detalle.slice(0, 255) });
  if (mensaje.rol === 'bot') {
    await ChatbotConversacion.update({ estado: 'persona', motivo: `No se entregó la respuesta del bot: ${error.message}`.slice(0, 255), esperandoDesde: new Date() }, { where: { id: mensaje.conversacionId } });
  }
  if (error.deCuenta) await (await obtenerConfig()).update({ waError: error.message });
}

/** Envía un mensaje ya registrado. No se reintenta: repetirlo podría duplicarlo. */
export async function entregar(config: ConfigModel, cred: CredencialesWhatsapp, conversacion: ConversacionModel, mensaje: MensajeModel): Promise<void> {
  try {
    const waId = await enviarTexto(cred, conversacion, mensaje.contenido);
    await mensaje.update({ waId, envio: 'enviado' });
    if (config.waError) await config.update({ waError: null });
  } catch (error) {
    if (!(error instanceof ErrorWhatsapp)) throw error;
    console.error(`[WhatsApp] Envío fallido (código ${error.codigo}).`);
    await marcarFallido(mensaje, error);
  }
  avisar();
}

/** Retoma lo que quedó a medias si el servidor se reinició. */
export async function revisarPendientes(): Promise<void> {
  const colgados = await ChatbotMensaje.findAll({ where: { envio: 'enviando', createdAt: { [Op.lt]: new Date(Date.now() - 2 * 60_000) } }, limit: 50 });
  for (const m of colgados) await marcarFallido(m, new ErrorWhatsapp(0, 'El servidor se reinició durante el envío.'));
  const pendientes = await ChatbotMensaje.findAll({
    attributes: ['conversacionId'], where: { atendido: false, createdAt: { [Op.lt]: new Date(Date.now() - 15_000) } }, group: ['conversacionId'], limit: 50
  });
  for (const { conversacionId } of pendientes) if (!enCurso.has(conversacionId) && !temporizadores.has(conversacionId)) programar(conversacionId);
  if (colgados.length) avisar();
}
export function iniciarWhatsapp(): void {
  const revisar = () => void revisarPendientes().catch(error => console.error('[WhatsApp] Revisión:', error instanceof Error ? error.message : error));
  setTimeout(revisar, 5000).unref();
  setInterval(revisar, 60_000).unref();
}
