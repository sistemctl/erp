import type { RequestHandler } from 'express';
import { Op, QueryTypes } from 'sequelize';
import type { Handler } from '../types/controller';
import type { WhatsappChat, WhatsappMensaje } from '../../shared/contracts';
import models = require('../models');
import type MensajeModel = require('../models/ChatbotMensaje');
import { estadoClave, obtenerConfig } from '../services/chatbot.service';
import { clavePublica, endpointValido, guardarDispositivo } from '../services/avisos-push';
import { AVISO_DATOS, PERMISO } from '../services/chatbot-permiso';
import { credenciales, entregar, recibirWebhook, secretoApp, USO_SECRETO, USO_TOKEN, ventanaHasta } from '../services/chatbot-whatsapp.service';
import { consultarNumero, descargarArchivo, ErrorWhatsapp, firmaValida, registrarNumero, suscribirCuenta, tokenVerificacion } from '../services/whatsapp-api';
import { cifrar } from '../utils/cifrado';
import { emitirCambio } from '../utils/eventos';
import { httpError } from '../utils/http-error';
import { contiene } from '../utils/like';
import { requireUser } from '../utils/request-user';
import { leerTexto, respuestaConfig } from './chatbot.controller';

type Body = Record<string, unknown>;
const { sequelize, ChatbotConversacion, ChatbotMensaje, Usuario } = models;
/** Los fallos de Meta no son errores del servidor: se explican al usuario. */
const aHttp = (error: unknown) => error instanceof ErrorWhatsapp ? httpError(422, error.message, 'WHATSAPP_META') : error;

// ── Webhook público ──
export const verificarWebhook: RequestHandler = (req, res) => {
  const { 'hub.mode': modo, 'hub.verify_token': token, 'hub.challenge': reto } = req.query;
  if (modo !== 'subscribe' || token !== tokenVerificacion() || typeof reto !== 'string' || !/^[\w-]{1,200}$/.test(reto)) return void res.sendStatus(403);
  res.type('text/plain').send(reto);
};
export const webhook: RequestHandler = async (req, res) => {
  try {
    const config = await obtenerConfig();
    const secreto = secretoApp(config);
    if (!secreto || !Buffer.isBuffer(req.body) || !firmaValida(req.body, req.get('x-hub-signature-256'), secreto)) return void res.sendStatus(401);
    let cuerpo: unknown;
    try { cuerpo = JSON.parse(req.body.toString('utf8')); } catch { return void res.sendStatus(400); }
    await recibirWebhook(config, cuerpo);
    res.sendStatus(200);
  } catch (error) {
    // Con 500 Meta vuelve a intentarlo; los repetidos se descartan por su identificador.
    console.error('[WhatsApp] Webhook:', error instanceof Error ? error.message : error);
    res.sendStatus(500);
  }
};

// ── Conexión y ajustes ──
const identificador = (valor: unknown, campo: string) => {
  const texto = typeof valor === 'string' ? valor.trim() : '';
  if (!/^\d{5,30}$/.test(texto)) throw httpError(400, `${campo} debe contener solo números.`);
  return texto;
};
const secreto = (valor: unknown, campo: string) => {
  const texto = typeof valor === 'string' ? valor.trim() : '';
  if (!/^[\x21-\x7e]{16,1000}$/.test(texto)) throw httpError(400, `${campo} no tiene un formato válido.`);
  return texto;
};
export const guardarConexion: Handler<Body> = async (req, res, next) => {
  try {
    const { phoneId, wabaId, token, appSecret } = req.body ?? {};
    const config = await obtenerConfig();
    const cambios = {
      waPhoneId: identificador(phoneId, 'El identificador del número'), waWabaId: identificador(wabaId, 'El identificador de la cuenta'),
      ...(token ? { waToken: cifrar(secreto(token, 'La clave de acceso'), USO_TOKEN) } : {}),
      ...(appSecret ? { waAppSecret: cifrar(secreto(appSecret, 'La clave secreta de la app'), USO_SECRETO) } : {})
    };
    // Cualquier cambio obliga a comprobar de nuevo la conexión antes de atender.
    await config.update({ ...cambios, waNumero: null, waError: null, activo: false });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'WhatsApp', registroId: 'conexion', valorNuevo: { phoneId: cambios.waPhoneId, wabaId: cambios.waWabaId, claveNueva: !!token, secretoNuevo: !!appSecret } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};
export const borrarConexion: Handler<Body> = async (req, res, next) => {
  try {
    await (await obtenerConfig()).update({ waPhoneId: null, waWabaId: null, waToken: null, waAppSecret: null, waNumero: null, waError: null, activo: false });
    await req.logAudit?.({ accion: 'DELETE', modulo: 'WhatsApp', registroId: 'conexion', valorNuevo: { info: 'Conexión eliminada' } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};
export const probarConexion: Handler<Body> = async (req, res, next) => {
  try {
    const config = await obtenerConfig(), cred = credenciales(config);
    if (!cred || !config.waWabaId || !secretoApp(config)) throw httpError(409, 'Complete y guarde primero los cuatro datos de Meta.');
    try {
      const numero = await consultarNumero(cred);
      await suscribirCuenta(cred.token, config.waWabaId);
      await config.update({ waNumero: numero.numero || 'conectado', waError: null });
    } catch (error) {
      if (error instanceof ErrorWhatsapp) await config.update({ waNumero: null, activo: false, waError: error.message });
      throw error;
    }
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(aHttp(error)); }
};
export const registrar: Handler<Body> = async (req, res, next) => {
  try {
    const pin = req.body?.pin, cred = credenciales(await obtenerConfig());
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) throw httpError(400, 'El PIN debe tener 6 números.');
    if (!cred) throw httpError(409, 'Guarde primero los datos de Meta.');
    await registrarNumero(cred, pin);
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'WhatsApp', registroId: 'registro', valorNuevo: { info: 'Número registrado en la API' } });
    return res.json({ ok: true });
  } catch (error) { next(aHttp(error)); }
};

/** Número internacional sin signos; los celulares colombianos de 10 dígitos reciben el 57. */
export function normalizarNumero(valor: unknown): string {
  const digitos = String(valor ?? '').replace(/\D/g, '');
  const numero = /^3\d{9}$/.test(digitos) ? `57${digitos}` : digitos;
  if (!/^[1-9]\d{9,14}$/.test(numero)) throw httpError(400, `"${String(valor).slice(0, 30)}" no es un número válido.`);
  return numero;
}
export const guardarAjustes: Handler<Body> = async (req, res, next) => {
  try {
    const { activo, modoPrueba, numerosPrueba, avisoDatos } = req.body ?? {};
    const config = await obtenerConfig();
    if (typeof activo !== 'boolean' || typeof modoPrueba !== 'boolean') throw httpError(400, 'Los ajustes no son válidos.');
    if (!Array.isArray(numerosPrueba) || numerosPrueba.length > 30) throw httpError(400, 'Se admiten hasta 30 números de prueba.');
    const aviso = leerTexto(avisoDatos, 800, 'aviso de datos');
    if (!aviso) throw httpError(400, 'El aviso de tratamiento de datos es obligatorio.');
    if (activo) {
      if (!config.waNumero || !credenciales(config) || !secretoApp(config)) throw httpError(409, 'Conecte y pruebe WhatsApp antes de atender clientes.');
      if (config.proveedor === 'deepseek') throw httpError(409, 'DeepSeek no se puede usar con clientes de WhatsApp: Meta no permite que sus chats entrenen otras IA. Elija Gemini o ChatGPT.');
      if (estadoClave(config, config.proveedor) !== 'guardada') throw httpError(409, 'Falta la clave de la IA en la pestaña IA.');
    }
    const numeros = [...new Set(numerosPrueba.map(normalizarNumero))];
    const anterior = { activo: config.activo, modoPrueba: config.modoPrueba };
    await config.update({ activo, modoPrueba, numerosPrueba: numeros, avisoDatos: aviso === AVISO_DATOS ? '' : aviso });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'WhatsApp', registroId: 'ajustes', valorAnterior: anterior, valorNuevo: { activo, modoPrueba, numerosPrueba: numeros.length } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};

export const guardarPrivacidad: Handler<Body> = async (req, res, next) => {
  try {
    const { publicada, nombre, direccion, telefono, correo, texto } = req.body ?? {};
    if (typeof publicada !== 'boolean') throw httpError(400, 'Los datos de la política no son válidos.');
    const privacidad = {
      publicada, nombre: leerTexto(nombre, 150, 'nombre'), direccion: leerTexto(direccion, 250, 'dirección'), telefono: leerTexto(telefono, 60, 'teléfono'),
      correo: leerTexto(correo, 150, 'correo'), texto: leerTexto(texto, 12_000, 'texto').replace(/\r\n/g, '\n')
    };
    if (privacidad.correo && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(privacidad.correo)) throw httpError(400, 'El correo de contacto no es válido.');
    if (publicada && Object.values(privacidad).some(valor => valor === '')) throw httpError(400, 'Para publicar la página complete nombre, dirección, teléfono, correo y texto.');
    await (await obtenerConfig()).update({ privacidad, privacidadEn: new Date() });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'WhatsApp', registroId: 'privacidad', valorNuevo: { publicada } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};

// ── Avisos en los dispositivos del equipo ──
export const claveAvisos: Handler<Body> = (_req, res) => res.json({ clave: clavePublica() });
export const guardarAviso: Handler<Body> = async (req, res, next) => {
  try {
    const { endpoint, activo } = req.body ?? {};
    if (!endpointValido(endpoint) || typeof activo !== 'boolean') throw httpError(400, 'Este navegador no permite recibir avisos.');
    await obtenerConfig();
    await guardarDispositivo(endpoint, requireUser(req).userId, activo);
    return res.json({ ok: true });
  } catch (error) { next(error); }
};

// ── Bandeja ──
interface FilaChat {
  id: string; nombre: string | null; telefono: string | null; estado: 'bot' | 'persona'; motivo: string | null; asignadoA: string | null; asignadoNombre: string | null;
  noLeidos: number; esperandoDesde: Date | null; ultimoMensajeEn: Date | null; ultimoClienteEn: Date | null; tipo: string | null; contenido: string | null;
  consentimiento: WhatsappChat['consentimiento']; consentimientoEn: Date | null;
}
const CHATS_SQL = `
SELECT c.id, c.nombre, c.telefono, c.estado, c.motivo, c."asignadoA", u.nombre AS "asignadoNombre", c."noLeidos", c."esperandoDesde", c."ultimoMensajeEn", c."ultimoClienteEn", c.consentimiento, c."consentimientoEn", m.tipo, left(m.contenido, 120) AS contenido
FROM "ChatbotConversaciones" c LEFT JOIN "Usuarios" u ON u.id = c."asignadoA"
LEFT JOIN LATERAL (SELECT tipo, contenido FROM "ChatbotMensajes" WHERE "conversacionId" = c.id ORDER BY "createdAt" DESC LIMIT 1) m ON true
WHERE c.canal = 'whatsapp'`;
const aChat = (f: FilaChat): WhatsappChat => ({
  id: f.id, nombre: f.nombre || (f.telefono ? `+${f.telefono}` : 'Cliente'), telefono: f.telefono, estado: f.estado, motivo: f.motivo, asignadoA: f.asignadoA, asignadoNombre: f.asignadoNombre,
  noLeidos: f.noLeidos, esperandoDesde: f.esperandoDesde?.toISOString() ?? null, ultimoMensajeEn: f.ultimoMensajeEn?.toISOString() ?? null,
  ventanaHasta: f.ultimoClienteEn ? new Date(f.ultimoClienteEn.getTime() + 24 * 3600_000).toISOString() : null,
  consentimiento: f.consentimiento, consentimientoEn: f.consentimientoEn?.toISOString() ?? null,
  ultimoTexto: f.tipo && f.tipo !== 'texto' ? `[${f.tipo}] ${f.tipo === 'ubicacion' ? '' : f.contenido ?? ''}`.trim() : f.contenido ?? ''
});

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function buscarChat(id: string) {
  const chat = UUID.test(id) ? await ChatbotConversacion.findOne({ where: { id, canal: 'whatsapp' } }) : null;
  if (!chat) throw httpError(404, 'El chat no existe.');
  return chat;
}
async function detalle(id: string): Promise<{ chat: WhatsappChat; mensajes: WhatsappMensaje[] }> {
  const [[fila], mensajes] = await Promise.all([
    sequelize.query<FilaChat>(`${CHATS_SQL} AND c.id = $id`, { type: QueryTypes.SELECT, bind: { id } }),
    ChatbotMensaje.findAll({ where: { conversacionId: id }, order: [['createdAt', 'DESC']], limit: 200 })
  ]);
  if (!fila) throw httpError(404, 'El chat no existe.');
  const autores = new Map((await Usuario.findAll({ attributes: ['id', 'nombre'], where: { id: [...new Set(mensajes.flatMap(m => m.usuarioId ?? []))] } })).map(u => [u.id, u.nombre]));
  const aMensaje = (m: MensajeModel): WhatsappMensaje => ({
    id: m.id, rol: m.rol, tipo: m.tipo, contenido: m.contenido, archivo: m.archivo ? { mime: m.archivo.mime, nombre: m.archivo.nombre, ...(m.archivo.url ? { url: m.archivo.url } : {}) } : null,
    autor: m.usuarioId ? autores.get(m.usuarioId) ?? 'Asesor' : null, envio: m.envio, errorEnvio: m.errorEnvio, permiso: m.resultado === PERMISO, lectura: m.lectura, createdAt: m.createdAt.toISOString()
  });
  return { chat: aChat(fila), mensajes: mensajes.reverse().map(aMensaje) };
}

export const resumen: Handler<Body> = async (_req, res, next) => {
  try { return res.json({ esperando: await ChatbotConversacion.count({ where: { canal: 'whatsapp', estado: 'persona', esperandoDesde: { [Op.ne]: null } } }) }); } catch (error) { next(error); }
};
export const listarChats: Handler<Body> = async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const filas = await sequelize.query<FilaChat>(`${CHATS_SQL} ${req.query.filtro === 'esperando' ? 'AND c."esperandoDesde" IS NOT NULL' : ''}
      ${q ? 'AND (lower(c.nombre) LIKE lower($q) OR c.telefono LIKE $q)' : ''}
      ORDER BY c."esperandoDesde" ASC NULLS LAST, c."ultimoMensajeEn" DESC NULLS LAST LIMIT 100`, { type: QueryTypes.SELECT, bind: q ? { q: contiene(q) } : {} });
    return res.json(filas.map(aChat));
  } catch (error) { next(error); }
};
export const verChat: Handler<Body> = async (req, res, next) => {
  try { return res.json(await detalle((await buscarChat(req.params.id)).id)); } catch (error) { next(error); }
};
export const marcarLeido: Handler<Body> = async (req, res, next) => {
  try {
    const chat = await buscarChat(req.params.id);
    if (chat.noLeidos) { await chat.update({ noLeidos: 0 }); emitirCambio('whatsapp', req.get('x-client-id') ?? null); }
    return res.json({ ok: true });
  } catch (error) { next(error); }
};
export const tomarChat: Handler<Body> = async (req, res, next) => {
  try {
    const chat = await buscarChat(req.params.id), { userId } = requireUser(req);
    await sequelize.transaction(async transaction => {
      const actual = await ChatbotConversacion.findByPk(chat.id, { transaction, lock: transaction.LOCK.UPDATE });
      await actual?.update({ estado: 'persona', asignadoA: userId, motivo: actual.estado === 'bot' ? null : actual.motivo, noLeidos: 0 }, { transaction });
      await ChatbotMensaje.update({ atendido: true }, { where: { conversacionId: chat.id, atendido: false }, transaction });
    });
    emitirCambio('whatsapp', null);
    return res.json(await detalle(chat.id));
  } catch (error) { next(error); }
};
export const devolverChat: Handler<Body> = async (req, res, next) => {
  try {
    const chat = await buscarChat(req.params.id);
    await chat.update({ estado: 'bot', asignadoA: null, motivo: null, esperandoDesde: null, intentosReparacion: 0, permisoVeces: 0, noLeidos: 0 });
    emitirCambio('whatsapp', null);
    return res.json(await detalle(chat.id));
  } catch (error) { next(error); }
};
export const responderChat: Handler<Body> = async (req, res, next) => {
  try {
    const chat = await buscarChat(req.params.id), { userId } = requireUser(req);
    const texto = leerTexto(req.body?.texto, 4000, 'mensaje');
    if (!texto) throw httpError(400, 'Escriba un mensaje.');
    const config = await obtenerConfig(), cred = credenciales(config);
    if (!cred) throw httpError(409, 'WhatsApp no está conectado.');
    const hasta = ventanaHasta(chat);
    if (!hasta || hasta.getTime() <= Date.now()) throw httpError(409, 'Pasaron más de 24 horas desde el último mensaje del cliente. WhatsApp no permite escribirle hasta que vuelva a escribir.', 'WHATSAPP_VENTANA');
    const mensaje = await sequelize.transaction(async transaction => {
      const actual = await ChatbotConversacion.findByPk(chat.id, { transaction, lock: transaction.LOCK.UPDATE });
      await actual?.update({ estado: 'persona', asignadoA: userId, noLeidos: 0, ultimoMensajeEn: new Date() }, { transaction });
      await ChatbotMensaje.update({ atendido: true }, { where: { conversacionId: chat.id, atendido: false }, transaction });
      return ChatbotMensaje.create({ conversacionId: chat.id, rol: 'asesor', usuarioId: userId, contenido: texto, envio: 'enviando' }, { transaction });
    });
    await entregar(config, cred, chat, mensaje);
    // Solo deja de esperar si la respuesta salió.
    if (mensaje.envio !== 'fallido') await ChatbotConversacion.update({ esperandoDesde: null }, { where: { id: chat.id, ultimoClienteEn: chat.ultimoClienteEn } });
    emitirCambio('whatsapp', null);
    return res.json(await detalle(chat.id));
  } catch (error) { next(error); }
};
/** Permite cumplir una solicitud de eliminación de datos. */
export const eliminarChat: Handler<Body> = async (req, res, next) => {
  try {
    const chat = await buscarChat(req.params.id);
    await sequelize.transaction(async transaction => {
      await ChatbotMensaje.destroy({ where: { conversacionId: chat.id }, transaction });
      await chat.destroy({ transaction });
    });
    await req.logAudit?.({ accion: 'DELETE', modulo: 'WhatsApp', registroId: chat.id, valorNuevo: { info: 'Chat eliminado' } });
    emitirCambio('whatsapp', null);
    return res.json({ ok: true });
  } catch (error) { next(error); }
};

const MIME_SEGURO = /^(?:image\/(?:jpeg|png|webp|gif)|audio\/(?:ogg|mpeg|mp4|aac|amr)|video\/(?:mp4|3gpp)|application\/pdf)$/;
export const verArchivo: Handler<Body> = async (req, res, next) => {
  try {
    const mensaje = UUID.test(req.params.id) ? await ChatbotMensaje.findByPk(req.params.id) : null;
    if (!mensaje?.archivo?.id) throw httpError(404, 'El archivo no existe.');
    const cred = credenciales(await obtenerConfig());
    if (!cred) throw httpError(409, 'WhatsApp no está conectado.');
    const datos = await descargarArchivo(cred.token, mensaje.archivo.id);
    const mime = mensaje.archivo.mime.split(';')[0].trim().toLowerCase();
    res.set({ 'Content-Type': MIME_SEGURO.test(mime) ? mime : 'application/octet-stream', 'Content-Disposition': MIME_SEGURO.test(mime) ? 'inline' : 'attachment', 'X-Content-Type-Options': 'nosniff' });
    return res.send(datos);
  } catch (error) { next(aHttp(error)); }
};
