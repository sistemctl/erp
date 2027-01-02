import { deepseek } from './deepseek';
import { gemini, geminiCon } from './gemini';
import { openai } from './openai';
import type { AdaptadorIA, Proveedor } from './tipos';

export const ADAPTADORES: Record<Proveedor, AdaptadorIA> = { gemini, openai, deepseek };
export const adaptadorDe = (proveedor: Proveedor, config: { modeloGemini: string }): AdaptadorIA => proveedor === 'gemini' ? geminiCon(config.modeloGemini) : ADAPTADORES[proveedor];
/** Si el modelo elegido de Gemini está saturado responde el recomendado. Nunca se pasa a otro proveedor. */
export const respaldoDe = (proveedor: Proveedor, config: { modeloGemini: string }): AdaptadorIA | null =>
  proveedor === 'gemini' && adaptadorDe(proveedor, config).modelo !== gemini.modelo ? gemini : null;
