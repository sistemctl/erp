import { gemini } from './ia/gemini';
import type { MensajeIA } from './ia/tipos';

export interface ChatMessage { role?: string; content?: unknown }
interface ModelOptions { model?: string }
export const defaultModel = () => process.env.GEMINI_MODEL || gemini.modelo;

export const isConfigured = () => Boolean(process.env.GEMINI_API_KEY);

async function generar(mensajes: MensajeIA[], { model }: ModelOptions) {
  const clave = process.env.GEMINI_API_KEY;
  if (!clave) throw new Error('GEMINI_API_KEY no configurada');
  return (await gemini.generar({ clave, modelo: model || defaultModel(), mensajes, maxTokens: 8192 })).texto;
}

export const generateText = (prompt: string, options: ModelOptions = {}) => generar([{ rol: 'usuario', texto: prompt }], options);

export const chat = (messages: ChatMessage[], options: ModelOptions = {}) =>
  generar(messages.map(m => ({ rol: m.role === 'assistant' ? 'asistente' as const : 'usuario' as const, texto: String(m.content || '') })), options);
