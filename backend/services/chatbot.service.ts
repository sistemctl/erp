import { Op } from 'sequelize';
import models = require('../models');
import type ConfigModel = require('../models/ChatbotConfig');
import type { ChatbotRespuesta } from '../../shared/contracts';
import { cifrar, descifrar } from '../utils/cifrado';
import { httpError } from '../utils/http-error';
import { hoyBogota, inicioDiaBogota } from '../utils/rango-bogota';
import { ejecutarHerramienta, type ContextoHerramientas } from './chatbot-herramientas';
import { conRespaldo, conversar, TEXTO_PERSONA, type TurnoPrevio } from './chatbot-motor';
import { adaptadorDe, respaldoDe } from './ia';
import { usaClave, type Proveedor, type ProveedorNube } from './ia/tipos';

const { ChatbotConfig, ChatbotConversacion, ChatbotMensaje, ConfiguracionSistema } = models;
export const MAX_CARACTERES = 1000;
const CAMPO_CLAVE = { gemini: 'claveGemini', openai: 'claveOpenai', deepseek: 'claveDeepseek' } as const;
const usoClave = (proveedor: ProveedorNube) => `chatbot:${proveedor}`;

export async function obtenerConfig(): Promise<ConfigModel> {
  const [config] = await ChatbotConfig.findOrCreate({ where: { nombre: 'principal' } });
  return config;
}
/** Ollama no usa clave: basta con que tenga dirección y modelo. null: falta configurar el proveedor. */
export const leerClave = (config: ConfigModel, proveedor: Proveedor): string | null =>
  usaClave(proveedor) ? descifrar(config[CAMPO_CLAVE[proveedor]], usoClave(proveedor)) : config.ollamaUrl && config.modeloOllama ? 'local' : null;
export function estadoClave(config: ConfigModel, proveedor: Proveedor): 'guardada' | 'sin_clave' | 'ilegible' {
  if (usaClave(proveedor) && !config[CAMPO_CLAVE[proveedor]]) return 'sin_clave';
  if (!usaClave(proveedor)) return leerClave(config, proveedor) ? 'guardada' : 'sin_clave';
  return leerClave(config, proveedor) ? 'guardada' : 'ilegible';
}
export async function guardarClave(proveedor: ProveedorNube, clave: string | null): Promise<void> {
  const config = await obtenerConfig();
  await config.update({ [CAMPO_CLAVE[proveedor]]: clave === null ? null : cifrar(clave, usoClave(proveedor)) });
}

export const respuestasDeHoy = () => ChatbotMensaje.count({ where: { rol: 'bot', proveedor: { [Op.ne]: null }, createdAt: { [Op.gte]: inicioDiaBogota(hoyBogota()) } } });
export async function usoActual(): Promise<{ hoy: number; mes: number; costoMesUsd: number }> {
  const where = { rol: 'bot' as const, proveedor: { [Op.ne]: null }, createdAt: { [Op.gte]: inicioDiaBogota(`${hoyBogota().slice(0, 7)}-01`) } };
  const [hoy, mes, costo] = await Promise.all([respuestasDeHoy(), ChatbotMensaje.count({ where }), ChatbotMensaje.sum('costoUsd', { where })]);
  return { hoy, mes, costoMesUsd: Number(costo) || 0 };
}

/** Pregunta a la IA elegida; no guarda nada. */
export async function consultarIA(entrada: {
  config: ConfigModel; proveedor: Proveedor; clave: string; mensaje: string; historial: TurnoPrevio[]; intentosReparacion: number; urlPublica: string;
}) {
  const { config, proveedor } = entrada;
  const empresa = (await ConfiguracionSistema.findOne({ attributes: ['empresa'] }))?.empresa || 'la tienda';
  const nuevoContexto = (): ContextoHerramientas => ({ config, urlPublica: entrada.urlPublica, intentosReparacion: entrada.intentosReparacion });
  let contexto = nuevoContexto();
  const inicio = Date.now();
  const r = await conRespaldo(adaptadorDe(proveedor, config), respaldoDe(proveedor, config), adaptador => {
    contexto = nuevoContexto();
    return conversar({
      adaptador, clave: entrada.clave, empresa, mensaje: entrada.mensaje, historial: entrada.historial, estilo: config.estiloHabla, expresiones: config.expresiones,
      ejecutar: (nombre, args) => ejecutarHerramienta(nombre, args, contexto)
    });
  });
  if (r.resultado === 'error') console.error(`[Chatbot] ${proveedor}: ${r.errorIA}`);
  return { r, duracionMs: Date.now() - inicio, intentosReparacion: contexto.intentosReparacion, empresa };
}

/** Una respuesta a la vez por conversación. */
const enCurso = new Set<string>();

export async function responder(entrada: {
  mensaje: string; conversacionId: string | null; usuarioId: string; canal: 'simulador'; proveedor?: Proveedor; urlPublica: string;
}): Promise<ChatbotRespuesta> {
  const config = await obtenerConfig();
  const proveedor = entrada.proveedor ?? config.proveedor;
  const clave = leerClave(config, proveedor);
  if (!clave) throw httpError(409, `Falta configurar ${adaptadorDe(proveedor, config).nombre}. Un superadministrador debe hacerlo en la pestaña IA.`, 'CHATBOT_SIN_CLAVE');
  const conversacion = entrada.conversacionId
    ? await ChatbotConversacion.findOne({ where: { id: entrada.conversacionId, canal: entrada.canal, usuarioId: entrada.usuarioId } })
    : await ChatbotConversacion.create({ canal: entrada.canal, usuarioId: entrada.usuarioId });
  if (!conversacion) throw httpError(404, 'Conversación no encontrada.');
  if (enCurso.has(conversacion.id)) throw httpError(409, 'Espere la respuesta anterior.');
  enCurso.add(conversacion.id);
  try {
    const previos = (await ChatbotMensaje.findAll({ where: { conversacionId: conversacion.id }, order: [['createdAt', 'DESC']], limit: 12 })).reverse();
    await ChatbotMensaje.create({ conversacionId: conversacion.id, rol: 'cliente', contenido: entrada.mensaje });

    const responderSinIA = async (texto: string, resultado: ChatbotRespuesta['resultado'], motivo: string): Promise<ChatbotRespuesta> => {
      await ChatbotMensaje.create({ conversacionId: conversacion.id, rol: 'bot', contenido: texto, resultado });
      if (conversacion.estado !== 'persona') await conversacion.update({ estado: 'persona', motivo });
      return { conversacionId: conversacion.id, texto, resultado, motivo, proveedor, trazas: [], fotos: [], tokensEntrada: 0, tokensSalida: 0, costoUsd: 0, duracionMs: 0 };
    };
    if (conversacion.estado === 'persona') return await responderSinIA('Un asesor continuará con esta conversación.', 'persona', conversacion.motivo || 'La conversación ya está con un asesor');
    if (await respuestasDeHoy() >= config.limiteDiario) return await responderSinIA(TEXTO_PERSONA, 'persona', 'Se alcanzó el límite diario de respuestas');
    const { r, duracionMs, intentosReparacion } = await consultarIA({ config, proveedor, clave, mensaje: entrada.mensaje, historial: previos, intentosReparacion: conversacion.intentosReparacion, urlPublica: entrada.urlPublica });
    const primera = !previos.length && r.resultado === 'ok' && config.bienvenida.trim();
    const texto = primera ? `${config.bienvenida.trim()}\n\n${r.texto}` : r.texto;
    await ChatbotMensaje.create({
      conversacionId: conversacion.id, rol: 'bot', contenido: texto, proveedor, tokensEntrada: r.uso.entrada, tokensSalida: r.uso.salida,
      costoUsd: r.costoUsd.toFixed(6), duracionMs, trazas: r.trazas, resultado: r.resultado
    });
    await conversacion.update({
      intentosReparacion,
      ...(r.resultado === 'ok' ? {} : { estado: 'persona' as const, motivo: (r.motivo ?? '').slice(0, 255) })
    });
    return {
      conversacionId: conversacion.id, texto, resultado: r.resultado, motivo: r.motivo, proveedor, trazas: r.trazas, fotos: r.fotos,
      tokensEntrada: r.uso.entrada, tokensSalida: r.uso.salida, costoUsd: r.costoUsd, duracionMs
    };
  } finally { enCurso.delete(conversacion.id); }
}
