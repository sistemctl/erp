import { Op } from 'sequelize';
import models = require('../models');
import type ConfigModel = require('../models/ChatbotConfig');
import type ConversacionModel = require('../models/ChatbotConversacion');
import type MensajeModel = require('../models/ChatbotMensaje');
import type { ChatbotFoto, PoliticaPrivacidad, WhatsappEstadoDTO } from '../../shared/contracts';
import { descifrar } from '../utils/cifrado';
import { emitirCambio } from '../utils/eventos';
import { politicaConIA, TEXTO_PRIVACIDAD } from '../utils/privacidad';
import { leerFoto } from '../utils/foto-producto';
import { lineaAtencion } from '../utils/horario-atencion';
import { getPublicOrigin } from '../utils/public-url';
import { hoyBogota, inicioDiaBogota } from '../utils/rango-bogota';
import { avisarEspera, revisarApertura } from './avisos-push';
import { COMPROBANTE, esLegible, leerArchivo, MAX_ARCHIVOS } from './chatbot-lectura';
import { TEXTO_PERSONA } from './chatbot-motor';
import {
  aceptaExpresamente, AVISO_DATOS, BOTONES_PERMISO, decisionDeBoton, leerDecision, MOTIVO_RECHAZO, MOTIVO_SIN_RESPUESTA, PERMISO, PERMISO_FIN, RESULTADOS_PERMISO,
  TEXTO_GRACIAS, TEXTO_RECHAZO, TEXTO_RECORDATORIO, TEXTO_SIN_RESPUESTA, textoPermiso
} from './chatbot-permiso';
import { consultarIA, leerClave, MAX_CARACTERES, obtenerConfig, respuestasDeHoy } from './chatbot.service';
import { adaptadorDe } from './ia';
import { ErrorIA, type AdaptadorIA } from './ia/tipos';
import { descargarArchivo, enviarImagen, enviarTexto, ErrorWhatsapp, mostrarEscribiendo, tokenVerificacion, type CredencialesWhatsapp } from './whatsapp-api';

const { sequelize, ChatbotConversacion, ChatbotMensaje, ConfiguracionSistema } = models;
const DIA_MS = 24 * 3600_000;
/** Una nota de voz transcrita puede ser más larga que un mensaje escrito. */
const MAX_LEIDO = MAX_CARACTERES * 4;
/** Espera por si el cliente escribe en varios mensajes cortos. */
const ESPERA_MS = 2500;
/** Un mensaje que llega muy tarde (servidor caído) lo revisa una persona. */
const MAX_RETRASO_MS = 30 * 60_000;
/** Máximo de respuestas con IA por contacto al día: nadie puede agotar solo el límite general. */
const MAX_POR_CONTACTO = 30;
export const USO_TOKEN = 'whatsapp:token';
export const USO_SECRETO = 'whatsapp:secreto';
/** Lo que el cliente alcanzó a escribir antes de ver la pregunta del permiso no merece un recordatorio. */
const MARGEN_PERMISO_MS = 20_000;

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
  return { publicada: false, nombre: empresa?.empresa ?? '', direccion: empresa?.direccion ? `Sede principal: ${empresa.direccion}` : '', telefono: empresa?.telefono ?? '', correo: '', texto: politicaConIA(TEXTO_PRIVACIDAD, config.proveedor) ?? TEXTO_PRIVACIDAD };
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

/** El equipo lleva un rato sin escribir ni tomar el chat: si el cliente vuelve, lo atiende el bot. */
export function puedeRetomar(c: Pick<ConversacionModel, 'estado' | 'consentimiento' | 'esperandoDesde' | 'equipoEn' | 'ultimoMensajeEn'>, minutos: number, ahora: Date): boolean {
  if (c.estado !== 'persona') return false;
  const quieto = ahora.getTime() - ((c.equipoEn ?? c.ultimoMensajeEn)?.getTime() ?? 0);
  // Quien no aceptó el uso de sus datos sigue con el equipo; solo se le vuelve a preguntar si ya lo atendieron y pasó un día.
  return c.consentimiento === 'rechazado' ? !c.esperandoDesde && quieto > DIA_MS : quieto > minutos * 60_000;
}

async function guardarEntrante(config: ConfigModel, m: Objeto, contactos: Objeto[]): Promise<string | null> {
  const telefono = /^\d{6,20}$/.exec(cadena(m.from, 30))?.[0] ?? null;
  const contacto = cadena(m.from_user_id, 160) || telefono;
  const waId = cadena(m.id, 255), datos = leerMensaje(m);
  if (!contacto || !waId || !datos) return null;
  const perfil = contactos.find(c => c.user_id === contacto || (telefono && c.wa_id === telefono)) ?? {};
  const nombre = cadena(objeto(perfil.profile).name, 160) || null;
  const segundos = Number(m.timestamp), ahora = new Date();
  const enviado = Number.isFinite(segundos) && segundos > 0 ? new Date(Math.min(segundos * 1000, ahora.getTime())) : ahora;

  let empiezaAEsperar = false;
  const pendiente = await sequelize.transaction(async transaction => {
    await sequelize.query('SELECT pg_advisory_xact_lock(hashtext($1))', { bind: [`whatsapp:${contacto}`], transaction });
    if (await ChatbotMensaje.count({ where: { waId }, transaction })) return null;
    const conversacion = await ChatbotConversacion.findOne({ where: { contacto }, transaction, lock: transaction.LOCK.UPDATE })
      ?? await ChatbotConversacion.create({ canal: 'whatsapp', contacto }, { transaction });
    const descansado = puedeRetomar(conversacion, config.retomarMinutos, ahora) && !motivoSinBot(config, telefono ?? conversacion.telefono);
    // Pasó al equipo solo por no dar permiso, nadie lo ha tomado y ahora lo da.
    const porPermiso = conversacion.estado === 'persona' && !conversacion.asignadoA && [MOTIVO_RECHAZO, MOTIVO_SIN_RESPUESTA].includes(conversacion.motivo ?? '');
    const decision = decisionDeBoton(objeto(objeto(m.interactive).button_reply).id)
      ?? (datos.tipo !== 'texto' ? null : porPermiso ? (aceptaExpresamente(datos.contenido) ? 'acepto' as const : null)
        : conversacion.estado === 'bot' && conversacion.permisoVeces > 0 ? leerDecision(datos.contenido) : null);
    const aceptaAhora = porPermiso && decision === 'acepto', retoma = descansado || aceptaAhora;
    // Lo que el equipo dejó sin contestar sigue pendiente aunque el bot vuelva a atender.
    const sigue = descansado && !porPermiso && !!conversacion.esperandoDesde;
    const conBot = conversacion.estado === 'bot' || retoma;
    empiezaAEsperar = !conBot && !conversacion.esperandoDesde;
    await ChatbotMensaje.create({ conversacionId: conversacion.id, rol: 'cliente', waId, ...datos, resultado: decision, atendido: !conBot }, { transaction });
    await conversacion.update({
      ...(telefono ? { telefono } : {}), ...(nombre ? { nombre } : {}),
      ...(retoma ? { estado: 'bot' as const, asignadoA: null, intentosReparacion: 0, permisoVeces: 0, ...(sigue ? {} : { motivo: null, esperandoDesde: null }) } : {}),
      ...(decision ? { consentimiento: decision === 'acepto' ? 'aceptado' as const : 'rechazado' as const, consentimientoEn: ahora } : {}),
      noLeidos: conversacion.noLeidos + 1, ultimoMensajeEn: ahora,
      ultimoClienteEn: new Date(Math.max(enviado.getTime(), conversacion.ultimoClienteEn?.getTime() ?? 0)),
      ...(conBot || conversacion.esperandoDesde ? {} : { esperandoDesde: ahora })
    }, { transaction });
    return conBot ? conversacion.id : null;
  });
  if (empiezaAEsperar) void avisarEspera();
  return pendiente;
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
      const pendiente = await guardarEntrante(config, m, lista(valor.contacts));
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

const aTexto = (m: MensajeModel) => m.tipo === 'texto' ? m.contenido
  : m.tipo === 'sticker' ? '[El cliente envió un sticker]'
  : m.lectura && m.tipo === 'imagen' ? `[Foto del cliente: ${m.lectura}] ${m.contenido}`.trim()
  : m.lectura && m.tipo === 'audio' ? `[Nota de voz del cliente] ${m.lectura}` : `[El cliente envió: ${m.tipo}] ${m.tipo === 'ubicacion' ? '' : m.contenido}`.trim();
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

/** Qué hacer mientras el cliente no haya aceptado: preguntar, recordar una vez o pasar al equipo. */
async function turnoPermiso(config: ConfigModel, conversacion: ConversacionModel, pendientes: MensajeModel[]): Promise<Turno> {
  if (pendientes.some(m => m.resultado === 'no_acepto')) return { motivo: MOTIVO_RECHAZO, texto: TEXTO_RECHAZO, resultado: PERMISO_FIN };
  const veces = conversacion.permisoVeces;
  if (!veces) {
    const empresa = (await ConfiguracionSistema.findOne({ attributes: ['empresa'] }))?.empresa || 'la tienda', origen = getPublicOrigin();
    return { motivo: null, texto: textoPermiso(config, empresa, config.privacidad?.publicada && origen ? `${origen}/privacidad` : null), resultado: PERMISO, permisoVeces: 1 };
  }
  const ultimo = pendientes[pendientes.length - 1].createdAt.getTime();
  if (ultimo - (conversacion.avisoEn?.getTime() ?? 0) < MARGEN_PERMISO_MS) return { motivo: null, permisoVeces: veces };
  return veces === 1 ? { motivo: null, texto: TEXTO_RECORDATORIO, resultado: PERMISO, permisoVeces: 2 }
    : { motivo: MOTIVO_SIN_RESPUESTA, texto: TEXTO_SIN_RESPUESTA, resultado: PERMISO_FIN };
}

interface Lectura { motivo: string | null; entrada: number; salida: number; costoUsd: number; }
/** Lee las últimas fotos y notas de voz y guarda el resultado. Anota en `lectura` el costo y, si hay que pasar al equipo, el motivo. */
async function leerArchivos(cred: CredencialesWhatsapp, adaptador: AdaptadorIA, clave: string, mensajes: MensajeModel[], lectura: Lectura): Promise<void> {
  const ilegible = 'No se pudo leer la foto o la nota de voz del cliente';
  await Promise.all(mensajes.filter(m => m.archivo && m.tipo !== 'sticker' && !m.lectura).slice(-MAX_ARCHIVOS).map(async m => {
    try {
      const r = m.archivo && await leerArchivo(adaptador, clave, m.tipo, m.archivo.mime, await descargarArchivo(cred.token, m.archivo.id));
      if (!r) { lectura.motivo ??= ilegible; return; }
      lectura.entrada += r.uso.entrada; lectura.salida += r.uso.salida; lectura.costoUsd += r.costoUsd;
      await m.update({ lectura: r.texto });
    } catch (error) {
      if (!(error instanceof ErrorWhatsapp || error instanceof ErrorIA)) throw error;
      console.error(`[WhatsApp] Archivo sin leer: ${error.message}`);
      lectura.motivo ??= ilegible;
    }
  }));
  if (mensajes.some(m => m.tipo === 'imagen' && COMPROBANTE.test(m.lectura ?? ''))) lectura.motivo = 'El cliente envió un comprobante de pago: hay que verificarlo';
}

const FUERA_DEL_PERMISO = { [Op.or]: [{ resultado: null }, { resultado: { [Op.notIn]: RESULTADOS_PERMISO } }] };
/** Lo que el cliente preguntó antes de aceptar y nadie le ha contestado. */
async function sinResponder(id: string): Promise<MensajeModel[]> {
  const ultima = await ChatbotMensaje.findOne({ attributes: ['createdAt'], where: { conversacionId: id, rol: { [Op.ne]: 'cliente' }, ...FUERA_DEL_PERMISO }, order: [['createdAt', 'DESC']] });
  const desde = new Date(Math.max(ultima?.createdAt.getTime() ?? 0, Date.now() - DIA_MS));
  return (await ChatbotMensaje.findAll({ where: { conversacionId: id, rol: 'cliente', createdAt: { [Op.gt]: desde }, ...FUERA_DEL_PERMISO }, order: [['createdAt', 'DESC']], limit: 10 })).reverse();
}

/** Contesta los mensajes acumulados. Devuelve true si conviene revisar si llegaron más. */
async function atenderPendientes(id: string): Promise<boolean> {
  // La conversación se lee después: así nunca es más vieja que una aceptación ya recibida.
  const pendientes = await ChatbotMensaje.findAll({ where: { conversacionId: id, rol: 'cliente', atendido: false }, order: [['createdAt', 'ASC']] });
  const [config, conversacion] = await Promise.all([obtenerConfig(), ChatbotConversacion.findByPk(id)]);
  if (!conversacion || conversacion.estado !== 'bot' || !pendientes.length) return false;
  const ids = pendientes.map(m => m.id), cred = credenciales(config);

  const silencio = motivoSinBot(config, conversacion.telefono) ?? (!cred ? 'WhatsApp no está conectado' : null)
    ?? (Date.now() - pendientes[0].createdAt.getTime() > MAX_RETRASO_MS || Date.now() - (conversacion.ultimoClienteEn?.getTime() ?? 0) > MAX_RETRASO_MS ? 'El mensaje llegó con retraso' : null);
  if (silencio || !cred) { await cerrarTurno(id, ids, { motivo: silencio ?? '' }); return false; }

  const responder = async (turno: Turno) => {
    const atencion = turno.motivo ? lineaAtencion(config) : '';
    if (turno.texto && atencion) turno.texto += `\n\n${atencion}`;
    const mensaje = await cerrarTurno(id, ids, turno);
    if (mensaje) await entregar(config, cred, conversacion, mensaje);
    if (mensaje && mensaje.envio !== 'fallido') await enviarFotos(config, cred, conversacion, turno.fotos ?? [], turno.motivo ? 'persona' : 'bot');
    return !!mensaje;
  };
  if (conversacion.consentimiento !== 'aceptado') return responder(await turnoPermiso(config, conversacion, pendientes));

  const ultimoWaId = pendientes[pendientes.length - 1].waId;
  if (ultimoWaId) void mostrarEscribiendo(cred, ultimoWaId).catch(() => { /* solo es un detalle visual */ });

  const preguntas = pendientes.some(m => m.resultado === 'acepto') ? await sinResponder(id) : pendientes;
  if (!preguntas.length) return responder({ motivo: null, texto: TEXTO_GRACIAS, resultado: 'ok' });

  const clave = leerClave(config, config.proveedor);
  const delContacto = await ChatbotMensaje.count({ where: { conversacionId: id, rol: 'bot', proveedor: { [Op.ne]: null }, createdAt: { [Op.gte]: inicioDiaBogota(hoyBogota()) } } });
  let sinIA = preguntas.some(m => !['texto', 'sticker'].includes(m.tipo) && !esLegible(m.tipo, m.archivo?.mime)) ? 'El cliente envió un archivo o un mensaje que el bot no puede leer'
    : !config.leerArchivos && preguntas.some(m => ['imagen', 'audio'].includes(m.tipo) && !m.lectura) ? 'El cliente envió una foto o una nota de voz y el bot solo lee mensajes escritos'
    : !clave ? 'Falta configurar la IA'
    : delContacto >= MAX_POR_CONTACTO ? 'El cliente llegó al máximo de respuestas del bot por hoy'
    : await respuestasDeHoy() >= config.limiteDiario ? 'Se alcanzó el límite diario de respuestas' : null;

  const turno: Turno = { motivo: null };
  const lectura: Lectura = { motivo: null, entrada: 0, salida: 0, costoUsd: 0 };
  if (!sinIA && clave) { await leerArchivos(cred, adaptadorDe(config.proveedor, config), clave, preguntas, lectura); sinIA = lectura.motivo; }
  let texto: string;
  if (sinIA || !clave) {
    texto = TEXTO_PERSONA; turno.motivo = sinIA;
    if (lectura.costoUsd) turno.ia = { proveedor: config.proveedor, tokensEntrada: lectura.entrada, tokensSalida: lectura.salida, costoUsd: lectura.costoUsd.toFixed(6), duracionMs: 0, trazas: [], resultado: 'persona' };
  }
  else {
    const historial = (await ChatbotMensaje.findAll({ where: { conversacionId: id, id: { [Op.notIn]: [...ids, ...preguntas.map(m => m.id)] }, [Op.not]: { rol: 'bot', tipo: 'imagen' }, ...FUERA_DEL_PERMISO }, order: [['createdAt', 'DESC']], limit: 12 })).reverse()
      .filter(m => m.rol === 'cliente' || m.envio !== 'fallido').map(m => ({ rol: m.rol, contenido: aTexto(m), trazas: m.trazas }));
    const { r, duracionMs, intentosReparacion } = await consultarIA({
      config, proveedor: config.proveedor, clave, mensaje: preguntas.map(aTexto).join('\n').slice(-MAX_LEIDO), historial,
      intentosReparacion: conversacion.intentosReparacion, urlPublica: getPublicOrigin() ?? ''
    });
    texto = r.texto;
    turno.motivo = r.resultado === 'ok' ? null : r.motivo ?? 'El bot no pudo responder';
    turno.intentosReparacion = intentosReparacion;
    turno.fotos = r.fotos;
    turno.ia = { proveedor: config.proveedor, tokensEntrada: r.uso.entrada + lectura.entrada, tokensSalida: r.uso.salida + lectura.salida, costoUsd: (r.costoUsd + lectura.costoUsd).toFixed(6), duracionMs, trazas: r.trazas, resultado: r.resultado };
  }
  turno.texto = formatoWhatsapp(texto);
  return responder(turno);
}

interface Turno {
  motivo: string | null; texto?: string; intentosReparacion?: number; resultado?: string; fotos?: ChatbotFoto[];
  /** Preguntas del permiso que siguen sin respuesta; si falta, ya no hay ninguna pendiente. */
  permisoVeces?: number;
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
      equipoEn: ahora, permisoVeces: turno.permisoVeces ?? 0, ...(turno.resultado === PERMISO ? { avisoEn: ahora } : {}), ...(turno.texto ? { ultimoMensajeEn: ahora } : {}),
      ...(turno.motivo ? { estado: 'persona' as const, motivo: turno.motivo.slice(0, 255), esperandoDesde: actual.esperandoDesde ?? ahora } : { noLeidos: 0 })
    }, { transaction });
    // Lo que llegó mientras tanto queda para la persona que atienda.
    if (turno.motivo) await ChatbotMensaje.update({ atendido: true }, { where: { conversacionId: id, atendido: false }, transaction });
    if (!turno.texto) return null;
    return ChatbotMensaje.create({ conversacionId: id, rol: 'bot', contenido: turno.texto, envio: 'enviando', motivo: turno.motivo?.slice(0, 255) ?? null, ...(turno.ia ?? { resultado: turno.resultado ?? 'persona' }) }, { transaction });
  });
  avisar();
  if (turno.motivo) void avisarEspera();
  return mensaje;
}

/** El equipo devuelve el chat. Si el cliente acaba de escribir y nadie le ha contestado, el bot le responde. */
export async function devolverAlBot(conversacion: ConversacionModel): Promise<void> {
  const config = await obtenerConfig(), { id, estado } = conversacion;
  await conversacion.update({ estado: 'bot', asignadoA: null, motivo: null, esperandoDesde: null, intentosReparacion: 0, permisoVeces: 0, noLeidos: 0 });
  if (estado !== 'persona' || !credenciales(config) || motivoSinBot(config, conversacion.telefono)) return;
  const ultima = await ChatbotMensaje.findOne({ attributes: ['createdAt'], where: { conversacionId: id, rol: { [Op.ne]: 'cliente' } }, order: [['createdAt', 'DESC']] });
  const desde = new Date(Math.max(ultima?.createdAt.getTime() ?? 0, Date.now() - MAX_RETRASO_MS + 60_000));
  const [abiertos] = await ChatbotMensaje.update({ atendido: false }, { where: { conversacionId: id, rol: 'cliente', resultado: null, createdAt: { [Op.gt]: desde } } });
  if (abiertos) programar(id);
}

async function marcarFallido(mensaje: MensajeModel, error: ErrorWhatsapp): Promise<void> {
  // Código 0: no se sabe si Meta alcanzó a recibirlo.
  const detalle = error.codigo ? error.message : `${error.message} Confirme si el mensaje llegó antes de repetirlo.`;
  await mensaje.update({ envio: 'fallido', errorEnvio: detalle.slice(0, 255) });
  if (mensaje.rol === 'bot') {
    await ChatbotConversacion.update({ estado: 'persona', motivo: `No se entregó la respuesta del bot: ${error.message}`.slice(0, 255), esperandoDesde: new Date() }, { where: { id: mensaje.conversacionId } });
    void avisarEspera();
  }
  if (error.deCuenta) await (await obtenerConfig()).update({ waError: error.message });
}

/** Envía un mensaje ya registrado. No se reintenta: repetirlo podría duplicarlo. */
export async function entregar(config: ConfigModel, cred: CredencialesWhatsapp, conversacion: ConversacionModel, mensaje: MensajeModel): Promise<void> {
  try {
    const foto = mensaje.archivo?.url ? await leerFoto(mensaje.archivo.url) : null;
    if (mensaje.archivo?.url && !foto) throw new ErrorWhatsapp(0, 'La foto del producto ya no está.');
    const waId = foto ? await enviarImagen(cred, conversacion, foto, mensaje.contenido) : await enviarTexto(cred, conversacion, mensaje.contenido, mensaje.resultado === PERMISO ? BOTONES_PERMISO : []);
    await mensaje.update({ waId, envio: 'enviado' });
    if (config.waError) await config.update({ waError: null });
  } catch (error) {
    if (!(error instanceof ErrorWhatsapp)) throw error;
    console.error(`[WhatsApp] Envío fallido (código ${error.codigo}).`);
    await marcarFallido(mensaje, error);
  }
  avisar();
}

/** Las fotos salen después del texto, en orden, y cada una cuenta como un mensaje. */
async function enviarFotos(config: ConfigModel, cred: CredencialesWhatsapp, conversacion: ConversacionModel, fotos: ChatbotFoto[], estado: 'bot' | 'persona'): Promise<void> {
  for (const { texto, url } of fotos) {
    // Si alguien tomó el chat mientras tanto, el bot no envía nada más.
    if ((await ChatbotConversacion.findByPk(conversacion.id, { attributes: ['estado'] }))?.estado !== estado) return;
    const mensaje = await ChatbotMensaje.create({ conversacionId: conversacion.id, rol: 'bot', tipo: 'imagen', contenido: texto, archivo: { id: '', mime: 'image/jpeg', nombre: null, url }, envio: 'enviando', resultado: 'ok' });
    await entregar(config, cred, conversacion, mensaje);
    if (mensaje.envio === 'fallido') return;
  }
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
  const revisar = () => void Promise.all([revisarPendientes(), revisarApertura()]).catch(error => console.error('[WhatsApp] Revisión:', error instanceof Error ? error.message : error));
  setTimeout(revisar, 5000).unref();
  setInterval(revisar, 60_000).unref();
}
