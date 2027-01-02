import { deepseek } from './deepseek';
import { gemini, geminiCon } from './gemini';
import { ollamaCon } from './ollama';
import { openai } from './openai';
import type { AdaptadorIA, Proveedor, ProveedorNube } from './tipos';

export interface ModelosElegidos { modeloGemini: string; ollamaUrl: string; modeloOllama: string; }
export const ADAPTADORES: Record<ProveedorNube, AdaptadorIA> = { gemini, openai, deepseek };
export const adaptadorDe = (proveedor: Proveedor, config: ModelosElegidos): AdaptadorIA =>
  proveedor === 'gemini' ? geminiCon(config.modeloGemini) : proveedor === 'ollama' ? ollamaCon(config.ollamaUrl, config.modeloOllama) : ADAPTADORES[proveedor];
/** Si el modelo elegido de Gemini está saturado responde el recomendado. Nunca se pasa a otro proveedor. */
export const respaldoDe = (proveedor: Proveedor, config: { modeloGemini: string }): AdaptadorIA | null =>
  proveedor === 'gemini' && geminiCon(config.modeloGemini).modelo !== gemini.modelo ? gemini : null;
