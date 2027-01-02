import { deepseek } from './deepseek';
import { gemini } from './gemini';
import type { AdaptadorIA, Proveedor } from './tipos';

export const ADAPTADORES: Record<Proveedor, AdaptadorIA> = { gemini, deepseek };
