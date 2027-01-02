import type { HorarioAtencion } from '../../shared/contracts';

/** Horario en hora de Bogotá (UTC-5 todo el año). dias: 0 domingo … 6 sábado. */
const BOGOTA_MS = 5 * 3600_000, DIA_MS = 24 * 3600_000;
const ymd = (fecha: Date) => fecha.toISOString().slice(0, 10);
const utc = (anio: number, mes: number, dia: number) => new Date(Date.UTC(anio, mes - 1, dia));
const sumar = (fecha: Date, dias: number) => new Date(fecha.getTime() + dias * DIA_MS);
const alLunes = (fecha: Date) => sumar(fecha, (8 - fecha.getUTCDay()) % 7);

function pascua(anio: number): Date {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(anio, Math.floor(n / 31), (n % 31) + 1);
}
/** Festivos de Colombia; los de la Ley Emiliani pasan al lunes. */
export function festivosColombia(anio: number): Set<string> {
  const p = pascua(anio);
  return new Set([
    ...[[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].map(([m, d]) => utc(anio, m, d)),
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].map(([m, d]) => alLunes(utc(anio, m, d))),
    ...[-3, -2, 43, 64, 71].map(dias => sumar(p, dias))
  ].map(ymd));
}

const HORA = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
/** null si los datos no forman un horario válido. */
export function validarHorario(valor: unknown): HorarioAtencion | null {
  const { dias, abre, cierra, festivos } = (valor ?? {}) as Record<string, unknown>;
  if (!Array.isArray(dias) || !dias.length || !dias.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
  if (typeof abre !== 'string' || typeof cierra !== 'string' || !HORA.test(abre) || !HORA.test(cierra) || abre >= cierra) return null;
  return { dias: [...new Set(dias as number[])].sort(), abre, cierra, festivos: festivos === true };
}

const hora12 = (hora: string) => { const [h, m] = hora.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
/** cuando: próxima apertura en palabras, solo si está cerrado. */
export function estadoAtencion(h: HorarioAtencion, ahora = new Date()): { abierto: boolean; cuando: string | null } {
  const local = new Date(ahora.getTime() - BOGOTA_MS), minuto = local.toISOString().slice(11, 16);
  for (let n = 0; n <= 30; n++) {
    const dia = sumar(local, n);
    if (!h.dias.includes(dia.getUTCDay()) || (!h.festivos && festivosColombia(dia.getUTCFullYear()).has(ymd(dia)))) continue;
    if (!n && minuto >= h.cierra) continue;
    if (!n && minuto >= h.abre) return { abierto: true, cuando: null };
    const nombre = n === 0 ? 'hoy' : n === 1 ? 'mañana' : `el ${dia.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '')}`;
    return { abierto: false, cuando: `${nombre} desde las ${hora12(h.abre)}` };
  }
  return { abierto: false, cuando: null };
}
/** Lo que se agrega al pasar un chat al equipo. */
export function lineaAtencion(config: { horario: string; horarioAtencion: HorarioAtencion | null }, ahora = new Date()): string {
  if (!config.horarioAtencion) return config.horario.trim() ? `Horario de atención: ${config.horario.trim()}` : '';
  const { abierto, cuando } = estadoAtencion(config.horarioAtencion, ahora);
  return abierto ? '' : `En este momento estamos cerrados.${cuando ? ` Te responderemos ${cuando.replace(/\.$/, '')}.` : ''}`;
}
