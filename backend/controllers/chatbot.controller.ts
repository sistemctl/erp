import type { Handler } from '../types/controller';
import type { ChatbotConfigDTO, ChatbotEstilo, ChatbotPregunta } from '../../shared/contracts';
import models = require('../models');
import { estadoClave, guardarClave, leerClave, MAX_CARACTERES, obtenerConfig, responder, usoActual } from '../services/chatbot.service';
import { estadoWhatsapp } from '../services/chatbot-whatsapp.service';
import { informeSemanal } from '../services/chatbot-informe';
import { adaptadorDe } from '../services/ia';
import { esModeloGemini, MODELOS_GEMINI } from '../services/ia/gemini';
import { direccionOllama, esModeloLocal, modelosOllama } from '../services/ia/ollama';
import { ErrorIA, esProveedor, usaClave, type Proveedor, type ProveedorNube } from '../services/ia/tipos';
import { proximosFestivos, validarHorario } from '../utils/horario-atencion';
import { politicaConIA } from '../utils/privacidad';
import { httpError } from '../utils/http-error';
import { getPublicOrigin } from '../utils/public-url';
import { requireUser } from '../utils/request-user';

type Body = Record<string, unknown>;
const ESTILOS: readonly unknown[] = ['neutral', 'costeno', 'costeno_marcado'] satisfies ChatbotEstilo[];
const TEXTOS = { horario: 1000, direccion: 500, garantia: 3000, mediosPago: 1000, bienvenida: 500, expresiones: 500 } as const;

export async function respuestaConfig(rol: string): Promise<ChatbotConfigDTO> {
  const [config, uso, sistema] = await Promise.all([obtenerConfig(), usoActual(), models.ConfiguracionSistema.findOne({ attributes: ['empresa'] })]);
  return {
    empresa: sistema?.empresa || '', activo: config.activo, proveedor: config.proveedor,
    horarioAtencion: config.horarioAtencion, proximosFestivos: proximosFestivos(), horario: config.horario, direccion: config.direccion, garantia: config.garantia, mediosPago: config.mediosPago,
    bienvenida: config.bienvenida, estiloHabla: config.estiloHabla, expresiones: config.expresiones, preguntas: config.preguntas, limiteDiario: config.limiteDiario, retomarMinutos: config.retomarMinutos, leerArchivos: config.leerArchivos, maxCaracteres: MAX_CARACTERES,
    claves: { gemini: estadoClave(config, 'gemini'), openai: estadoClave(config, 'openai'), deepseek: estadoClave(config, 'deepseek'), ollama: estadoClave(config, 'ollama') },
    modelos: { gemini: adaptadorDe('gemini', config).modelo, openai: adaptadorDe('openai', config).modelo, deepseek: adaptadorDe('deepseek', config).modelo, ollama: config.modeloOllama },
    ollamaUrl: rol === 'superadmin' ? config.ollamaUrl : '',
    modelosGemini: Object.entries(MODELOS_GEMINI).map(([id, { nombre }]) => ({ id, nombre })),
    deepseekAceptado: !!config.deepseekAceptadoEn, whatsapp: await estadoWhatsapp(config, rol === 'superadmin'), uso, puedeEditarIA: rol === 'superadmin'
  };
}

export const getConfig: Handler<Body> = async (req, res, next) => {
  try { return res.json(await respuestaConfig(requireUser(req).rol)); } catch (error) { next(error); }
};

export const getInforme: Handler<Body> = async (req, res, next) => {
  try {
    const { semana } = req.query;
    if (semana !== undefined && (typeof semana !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(semana))) throw httpError(400, 'La semana no es válida.');
    return res.json(await informeSemanal(semana, (await obtenerConfig()).horarioAtencion));
  } catch (error) { next(error); }
};

export function leerTexto(valor: unknown, maximo: number, campo: string): string {
  if (typeof valor !== 'string' || valor.length > maximo) throw httpError(400, `El campo ${campo} admite hasta ${maximo} caracteres.`);
  return valor.replaceAll('\0', '').trim();
}
function leerPreguntas(valor: unknown): ChatbotPregunta[] {
  if (!Array.isArray(valor) || valor.length > 40) throw httpError(400, 'Se admiten hasta 40 preguntas frecuentes.');
  return valor.map((item: unknown) => {
    const { pregunta, respuesta } = (item ?? {}) as Record<string, unknown>;
    const fila = { pregunta: leerTexto(pregunta, 300, 'pregunta'), respuesta: leerTexto(respuesta, 1000, 'respuesta') };
    if (!fila.pregunta || !fila.respuesta) throw httpError(400, 'Cada pregunta frecuente necesita pregunta y respuesta.');
    return fila;
  });
}

export const updateConfig: Handler<Body> = async (req, res, next) => {
  try {
    const body = req.body ?? {};
    const cambios: Record<string, unknown> = {};
    for (const [campo, maximo] of Object.entries(TEXTOS)) if (body[campo] !== undefined) cambios[campo] = leerTexto(body[campo], maximo, campo);
    if (body.estiloHabla !== undefined) {
      if (!ESTILOS.includes(body.estiloHabla)) throw httpError(400, 'La forma de hablar no es válida.');
      cambios.estiloHabla = body.estiloHabla;
    }
    if (body.horarioAtencion !== undefined) {
      const horario = validarHorario(body.horarioAtencion);
      if (body.horarioAtencion !== null && !horario) throw httpError(400, 'Elija al menos un día y una hora de cierre posterior a la de apertura.');
      cambios.horarioAtencion = horario;
    }
    if (body.leerArchivos !== undefined) {
      if (typeof body.leerArchivos !== 'boolean') throw httpError(400, 'El ajuste de fotos y notas de voz no es válido.');
      cambios.leerArchivos = body.leerArchivos;
    }
    if (body.preguntas !== undefined) cambios.preguntas = leerPreguntas(body.preguntas);
    if (body.limiteDiario !== undefined) {
      const limite = Number(body.limiteDiario);
      if (!Number.isInteger(limite) || limite < 0 || limite > 10_000) throw httpError(400, 'El límite diario debe estar entre 0 y 10.000.');
      cambios.limiteDiario = limite;
    }
    if (body.retomarMinutos !== undefined) {
      const minutos = body.retomarMinutos;
      if (typeof minutos !== 'number' || !Number.isInteger(minutos) || minutos < 15 || minutos > 1440) throw httpError(400, 'El bot puede volver a atender entre 15 minutos y 24 horas después.');
      cambios.retomarMinutos = minutos;
    }
    await (await obtenerConfig()).update(cambios);
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Chatbot', registroId: 'ajustes', valorNuevo: { campos: Object.keys(cambios) } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};

export const updateProveedor: Handler<Body> = async (req, res, next) => {
  try {
    const { proveedor, aceptaDeepseek } = req.body ?? {};
    if (!esProveedor(proveedor)) throw httpError(400, 'El proveedor de IA no es válido.');
    const config = await obtenerConfig();
    if (proveedor === 'deepseek' && !config.deepseekAceptadoEn && aceptaDeepseek !== true) {
      throw httpError(409, 'Confirme primero el aviso de privacidad de DeepSeek.', 'CHATBOT_CONFIRMAR_DEEPSEEK');
    }
    if (proveedor === 'deepseek' && config.activo) throw httpError(409, 'DeepSeek no se puede usar con clientes de WhatsApp. Apague primero la atención en la pestaña WhatsApp.');
    if (config.activo && estadoClave(config, proveedor) !== 'guardada') throw httpError(409, `Configure primero ${adaptadorDe(proveedor, config).nombre}: el bot está atendiendo clientes.`);
    // La política publicada debe nombrar a la empresa que procesa los mensajes.
    const politica = config.privacidad, texto = politica && politicaConIA(politica.texto, proveedor);
    if (politica?.publicada && texto === null) throw httpError(409, 'Su política de privacidad no nombra a la empresa de esta IA. Agréguela en la pestaña WhatsApp y vuelva a intentarlo.');
    const nuevaPolitica = politica && texto && texto !== politica.texto ? { privacidad: { ...politica, texto }, privacidadEn: new Date() } : {};
    if (proveedor === 'ollama' && !leerClave(config, proveedor)) throw httpError(409, 'Guarde primero la dirección y el modelo de Ollama.');
    await config.update({ proveedor, ...nuevaPolitica, ...(proveedor === 'deepseek' && !config.deepseekAceptadoEn ? { deepseekAceptadoEn: new Date() } : {}) });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Chatbot', registroId: 'proveedor', valorNuevo: { proveedor, politicaActualizada: 'privacidad' in nuevaPolitica } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};

export const updateModelo: Handler<Body> = async (req, res, next) => {
  try {
    const modelo = req.body?.modelo;
    if (!esModeloGemini(modelo)) throw httpError(400, 'El modelo de Gemini no es válido.');
    await (await obtenerConfig()).update({ modeloGemini: modelo });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Chatbot', registroId: 'modelo', valorNuevo: { modelo } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};

function leerDireccion(valor: unknown): string {
  const url = direccionOllama(valor);
  if (!url) throw httpError(400, 'La dirección de Ollama no es válida. Ejemplo: http://192.168.1.50:11434');
  return url;
}
export const updateOllama: Handler<Body> = async (req, res, next) => {
  try {
    const url = leerDireccion(req.body?.url), modelo = typeof req.body?.modelo === 'string' ? req.body.modelo.trim() : '';
    if (!esModeloLocal(modelo)) throw httpError(400, /cloud$/i.test(modelo) ? 'Ese modelo corre en internet, no en su equipo. Elija uno local.' : 'Escriba el nombre del modelo, por ejemplo qwen3.5:2b.');
    await (await obtenerConfig()).update({ ollamaUrl: url, modeloOllama: modelo });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Chatbot', registroId: 'ollama', valorNuevo: { url, modelo } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};
/** Modelos instalados en esa dirección, para elegirlos de una lista. */
export const listarOllama: Handler<Body> = async (req, res, next) => {
  try {
    const url = leerDireccion(req.body?.url);
    try { return res.json({ ok: true, modelos: await modelosOllama(url) }); }
    catch (error) {
      if (!(error instanceof ErrorIA)) throw error;
      return res.json({ ok: false, modelos: [], mensaje: 'No se encontró Ollama en esa dirección. Revise que el equipo esté encendido y que acepte conexiones de la red.' });
    }
  } catch (error) { next(error); }
};

function nubeDeRuta(valor: string): ProveedorNube {
  if (!usaClave(valor)) throw httpError(404, 'El proveedor de IA no usa clave.');
  return valor;
}
function proveedorDeRuta(valor: string): Proveedor {
  if (!esProveedor(valor)) throw httpError(404, 'El proveedor de IA no existe.');
  return valor;
}
export const putClave: Handler<Body> = async (req, res, next) => {
  try {
    const proveedor = nubeDeRuta(req.params.proveedor);
    const clave = typeof req.body?.clave === 'string' ? req.body.clave.trim() : '';
    if (!/^[\x21-\x7e]{20,300}$/.test(clave)) throw httpError(400, 'La clave no tiene un formato válido.');
    await guardarClave(proveedor, clave);
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Chatbot', registroId: `clave_${proveedor}`, valorNuevo: { info: 'Clave guardada' } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};
export const deleteClave: Handler<Body> = async (req, res, next) => {
  try {
    const proveedor = nubeDeRuta(req.params.proveedor);
    await guardarClave(proveedor, null);
    await req.logAudit?.({ accion: 'DELETE', modulo: 'Chatbot', registroId: `clave_${proveedor}`, valorNuevo: { info: 'Clave eliminada' } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};

/** Envía un saludo fijo, sin datos del negocio ni de clientes. */
export const probarProveedor: Handler<Body> = async (req, res, next) => {
  try {
    const proveedor = proveedorDeRuta(req.params.proveedor);
    const config = await obtenerConfig(), clave = leerClave(config, proveedor), adaptador = adaptadorDe(proveedor, config);
    if (!clave) throw httpError(409, usaClave(proveedor) ? 'Guarde primero la clave.' : 'Guarde primero la dirección y el modelo.', 'CHATBOT_SIN_CLAVE');
    const inicio = Date.now();
    try {
      await adaptador.generar({ clave, mensajes: [{ rol: 'usuario', texto: 'Responde solo: listo' }], maxTokens: 200 });
      return res.json({ ok: true, mensaje: `${adaptador.nombre} respondió en ${((Date.now() - inicio) / 1000).toFixed(1)} s.` });
    } catch (error) {
      if (!(error instanceof ErrorIA)) throw error;
      return res.json({ ok: false, mensaje: error.message });
    }
  } catch (error) { next(error); }
};

export const simular: Handler<Body> = async (req, res, next) => {
  try {
    const { mensaje, conversacionId, proveedor } = req.body ?? {};
    const texto = typeof mensaje === 'string' ? mensaje.replaceAll('\0', '').trim() : '';
    if (!texto || texto.length > MAX_CARACTERES) throw httpError(400, `Escriba un mensaje de hasta ${MAX_CARACTERES} caracteres.`);
    if (conversacionId != null && (typeof conversacionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(conversacionId))) throw httpError(400, 'La conversación no es válida.');
    if (proveedor !== undefined && !esProveedor(proveedor)) throw httpError(400, 'El proveedor de IA no es válido.');
    if (proveedor === 'deepseek' && !(await obtenerConfig()).deepseekAceptadoEn) {
      throw httpError(409, 'Un superadministrador debe confirmar primero el aviso de privacidad de DeepSeek en la pestaña IA.', 'CHATBOT_CONFIRMAR_DEEPSEEK');
    }
    return res.json(await responder({
      mensaje: texto, conversacionId: (conversacionId as string | undefined) ?? null, usuarioId: requireUser(req).userId,
      canal: 'simulador', proveedor, urlPublica: getPublicOrigin(req) ?? ''
    }));
  } catch (error) { next(error); }
};

/** El aviso se puede aceptar sin activar DeepSeek, para compararlo en el simulador. */
export const aceptarDeepseek: Handler<Body> = async (req, res, next) => {
  try {
    const config = await obtenerConfig();
    if (!config.deepseekAceptadoEn) await config.update({ deepseekAceptadoEn: new Date() });
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Chatbot', registroId: 'aviso_deepseek', valorNuevo: { info: 'Aviso de privacidad aceptado' } });
    return res.json(await respuestaConfig(requireUser(req).rol));
  } catch (error) { next(error); }
};
