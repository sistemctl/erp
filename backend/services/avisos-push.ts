import crypto = require('crypto');
import jwt = require('jsonwebtoken');
import { Op } from 'sequelize';
import models = require('../models');
import { estadoAtencion } from '../utils/horario-atencion';
import { getPublicOrigin } from '../utils/public-url';
import { obtenerConfig } from './chatbot.service';

/**
 * Avisos al celular o computador del equipo aunque Servitec esté cerrado (Web Push).
 * Se envían sin contenido: por Google, Apple o Mozilla no pasa ningún dato del cliente.
 */
export interface DispositivoAviso { endpoint: string; usuarioId: string; }
export const ROLES_AVISO = ['admin', 'superadmin', 'gerente_sede'];
const MAX_DISPOSITIVOS = 30, SEPARACION_MS = 30_000;
const HOSTS = /^(?:fcm\.googleapis\.com|(?:[\w-]+\.)*push\.services\.mozilla\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)*notify\.windows\.com)$/;
/** Solo servicios de avisos conocidos: el servidor hace peticiones a esta dirección. */
export function endpointValido(valor: unknown): valor is string {
  if (typeof valor !== 'string' || valor.length > 1000 || !URL.canParse(valor)) return false;
  const url = new URL(valor);
  return url.protocol === 'https:' && !url.port && !url.username && HOSTS.test(url.hostname);
}

/** Par de claves del servidor, derivado como el token del webhook: no hay que guardarlo. */
function claves(): { publica: string; privada: crypto.KeyObject } {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(crypto.createHmac('sha256', process.env.JWT_SECRET || '').update('erp:avisos-push:v1').digest());
  const publica = ecdh.getPublicKey();
  const privada = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: publica.subarray(1, 33).toString('base64url'), y: publica.subarray(33).toString('base64url'), d: ecdh.getPrivateKey().toString('base64url').padStart(43, 'A') } });
  return { publica: publica.toString('base64url'), privada };
}
export const clavePublica = () => claves().publica;
export function cabecerasAviso(endpoint: string): Record<string, string> {
  const { publica, privada } = claves();
  const token = jwt.sign({ aud: new URL(endpoint).origin, sub: getPublicOrigin() ?? 'https://localhost' }, privada, { algorithm: 'ES256', expiresIn: '12h', noTimestamp: true });
  return { Authorization: `vapid t=${token}, k=${publica}`, TTL: '3600', Urgency: 'high', Topic: 'whatsapp-espera' };
}

export async function guardarDispositivo(endpoint: string, usuarioId: string, activo: boolean): Promise<void> {
  await models.sequelize.transaction(async transaction => {
    const config = await models.ChatbotConfig.findOne({ where: { nombre: 'principal' }, transaction, lock: transaction.LOCK.UPDATE });
    if (!config) return;
    const otros = config.avisosPush.filter(d => d.endpoint !== endpoint);
    await config.update({ avisosPush: activo ? [...otros, { endpoint, usuarioId }].slice(-MAX_DISPOSITIVOS) : otros }, { transaction });
  });
}

async function enviar(): Promise<void> {
  const { avisosPush } = await obtenerConfig();
  if (!avisosPush.length) return;
  const activos = new Set((await models.Usuario.findAll({ attributes: ['id'], where: { id: { [Op.in]: avisosPush.map(d => d.usuarioId) }, activo: true, rol: { [Op.in]: ROLES_AVISO } } })).map(u => u.id));
  await Promise.all(avisosPush.filter(d => activos.has(d.usuarioId)).map(async ({ endpoint, usuarioId }) => {
    try {
      const r = await fetch(endpoint, { method: 'POST', redirect: 'error', headers: cabecerasAviso(endpoint), signal: AbortSignal.timeout(10_000) });
      // El navegador canceló el permiso o la clave del servidor cambió.
      if ([403, 404, 410].includes(r.status)) await guardarDispositivo(endpoint, usuarioId, false);
      else if (!r.ok) console.error(`[Avisos] El servicio de avisos respondió ${r.status}.`);
    } catch { console.error('[Avisos] El servicio de avisos no respondió.'); }
  }));
}

let ultimo = 0, pendiente: NodeJS.Timeout | null = null;
function lanzar(): void {
  if (pendiente) return;
  pendiente = setTimeout(() => {
    pendiente = null; ultimo = Date.now();
    void enviar().catch(error => console.error('[Avisos]', error instanceof Error ? error.message : error));
  }, Math.max(0, ultimo + SEPARACION_MS - Date.now()));
  pendiente.unref();
}
/** Un chat empezó a esperar. Fuera del horario no se molesta al equipo: se avisa al abrir. */
export async function avisarEspera(): Promise<void> {
  try {
    const { horarioAtencion } = await obtenerConfig();
    if (!horarioAtencion || estadoAtencion(horarioAtencion).abierto) lanzar();
  } catch (error) { console.error('[Avisos]', error instanceof Error ? error.message : error); }
}
let estabaAbierto: boolean | null = null;
/** Se llama cada minuto: al abrir, avisa si quedaron chats esperando. */
export async function revisarApertura(ahora = new Date()): Promise<void> {
  const { horarioAtencion } = await obtenerConfig();
  const abierto = horarioAtencion ? estadoAtencion(horarioAtencion, ahora).abierto : null;
  const abrio = abierto === true && estabaAbierto === false;
  estabaAbierto = abierto;
  if (abrio && await models.ChatbotConversacion.count({ where: { canal: 'whatsapp', estado: 'persona', esperandoDesde: { [Op.ne]: null } } })) lanzar();
}
