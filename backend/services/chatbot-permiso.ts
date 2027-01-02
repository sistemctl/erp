import type ConfigModel = require('../models/ChatbotConfig');
import { MAX_TEXTO_BOTONES, type BotonWhatsapp } from './whatsapp-api';

/** Autorización del cliente para tratar sus datos: sin ella, nada de lo que escribe llega a la IA. */
export type Decision = 'acepto' | 'no_acepto';
export const BOTONES_PERMISO: readonly BotonWhatsapp[] = [{ id: 'permiso:acepto', titulo: 'Acepto' }, { id: 'permiso:no_acepto', titulo: 'No acepto' }];
/** `resultado` de los mensajes del trámite: no son parte de la conversación que lee la IA. */
export const PERMISO = 'permiso', PERMISO_FIN = 'permiso_fin';
export const RESULTADOS_PERMISO: string[] = [PERMISO, PERMISO_FIN, 'acepto', 'no_acepto'];

export const AVISO_DATOS = 'Soy el asistente virtual de {empresa} y uso inteligencia artificial. Para atenderte necesitamos tu permiso para tratar los mensajes, fotos y audios que nos envíes. Puedes pedir por aquí que los consultemos, corrijamos o eliminemos.';
export const TEXTO_RECORDATORIO = 'Para ayudarte por aquí necesitamos tu respuesta: ¿nos das permiso para tratar tus datos? Toca un botón o escribe *acepto* o *no acepto*.';
export const TEXTO_RECHAZO = 'Entendido, no usaremos el asistente con inteligencia artificial. Un asesor de nuestro equipo te responderá por este mismo chat. Si cambias de opinión, escribe *acepto*.';
export const TEXTO_SIN_RESPUESTA = 'Te voy a comunicar con un asesor de nuestro equipo. Si prefieres que te responda el asistente, escribe *acepto*.';
export const TEXTO_GRACIAS = '¡Listo, gracias! ¿En qué te puedo ayudar?';
export const MOTIVO_RECHAZO = 'El cliente no aceptó el tratamiento de sus datos';
export const MOTIVO_SIN_RESPUESTA = 'El cliente no respondió si acepta el tratamiento de sus datos';

const plano = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
const SI = /^(?:si|si claro|claro|claro que si|ok|dale|acepto|si acepto|aceptar|autorizo|si autorizo|de acuerdo|estoy de acuerdo)$/;
const NO = /^(?:no|no gracias|no acepto|no aceptar|no autorizo)$/;
/** Solo cuenta una respuesta que no diga nada más; cualquier otra cosa es una pregunta del cliente. */
export function leerDecision(texto: string): Decision | null {
  const t = plano(texto);
  return SI.test(t) ? 'acepto' : NO.test(t) ? 'no_acepto' : null;
}
/** Sin una pregunta pendiente, "sí" u "ok" pueden referirse a otra cosa. */
export const aceptaExpresamente = (texto: string) => /^(?:si )?acepto$/.test(plano(texto));
export function decisionDeBoton(id: unknown): Decision | null {
  return id === BOTONES_PERMISO[0].id ? 'acepto' : id === BOTONES_PERMISO[1].id ? 'no_acepto' : null;
}

export function textoPermiso(config: Pick<ConfigModel, 'bienvenida' | 'avisoDatos' | 'estiloHabla'>, empresa: string, enlace: string | null): string {
  const bienvenida = config.bienvenida.trim(), final = enlace ? `\n\nPolítica de privacidad: ${enlace}` : '';
  const aviso = (config.avisoDatos || AVISO_DATOS).replaceAll('{empresa}', empresa).slice(0, MAX_TEXTO_BOTONES - final.length);
  const saludo = bienvenida ? `${bienvenida}\n\n` : config.estiloHabla === 'neutral' ? '¡Hola! ' : '¡Quiubo! ';
  // Si todo no cabe, lo que no puede faltar es el aviso y el enlace.
  return (saludo.length + aviso.length + final.length <= MAX_TEXTO_BOTONES ? saludo : '') + aviso + final;
}
