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
const FIJOS = [[1, 1, 'Año Nuevo'], [5, 1, 'Día del Trabajo'], [7, 20, 'Independencia'], [8, 7, 'Batalla de Boyacá'], [12, 8, 'Inmaculada Concepción'], [12, 25, 'Navidad']] as const;
const AL_LUNES = [[1, 6, 'Reyes Magos'], [3, 19, 'San José'], [6, 29, 'San Pedro y San Pablo'], [8, 15, 'Asunción'], [10, 12, 'Día de la Raza'], [11, 1, 'Todos los Santos'], [11, 11, 'Independencia de Cartagena']] as const;
const DE_PASCUA = [[-3, 'Jueves Santo'], [-2, 'Viernes Santo'], [43, 'Ascensión'], [64, 'Corpus Christi'], [71, 'Sagrado Corazón']] as const;
function listaFestivos(anio: number): { fecha: string; nombre: string }[] {
  const p = pascua(anio);
  return [
    ...FIJOS.map(([m, d, nombre]) => ({ fecha: ymd(utc(anio, m, d)), nombre })),
    ...AL_LUNES.map(([m, d, nombre]) => ({ fecha: ymd(alLunes(utc(anio, m, d))), nombre })),
    ...DE_PASCUA.map(([dias, nombre]) => ({ fecha: ymd(sumar(p, dias)), nombre }))
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
}
export const festivosColombia = (anio: number): Set<string> => new Set(listaFestivos(anio).map(f => f.fecha));
export function proximosFestivos(ahora = new Date(), cuantos = 8): { fecha: string; nombre: string }[] {
  const hoy = ymd(new Date(ahora.getTime() - BOGOTA_MS)), anio = Number(hoy.slice(0, 4));
  return [...listaFestivos(anio), ...listaFestivos(anio + 1)].filter(f => f.fecha >= hoy).slice(0, cuantos);
}

const HORA = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
/** null si los datos no forman un horario válido. */
export function validarHorario(valor: unknown): HorarioAtencion | null {
  const { dias, abre, cierra, festivos, festivosAbiertos } = (valor ?? {}) as Record<string, unknown>;
  if (!Array.isArray(dias) || !dias.length || !dias.every(d => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
  if (typeof abre !== 'string' || typeof cierra !== 'string' || !HORA.test(abre) || !HORA.test(cierra) || abre >= cierra) return null;
  const fechas = festivosAbiertos ?? [];
  if (!Array.isArray(fechas) || fechas.length > 40 || !fechas.every(f => typeof f === 'string' && /^20\d\d-/.test(f) && festivosColombia(Number(f.slice(0, 4))).has(f))) return null;
  return { dias: [...new Set(dias as number[])].sort(), abre, cierra, festivos: festivos === true, ...(fechas.length ? { festivosAbiertos: [...new Set(fechas as string[])].sort() } : {}) };
}

const hora12 = (hora: string) => { const [h, m] = hora.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'a. m.' : 'p. m.'}`; };
/** cuando: próxima apertura en palabras, solo si está cerrado. */
export function estadoAtencion(h: HorarioAtencion, ahora = new Date()): { abierto: boolean; cuando: string | null } {
  const local = new Date(ahora.getTime() - BOGOTA_MS), minuto = local.toISOString().slice(11, 16);
  for (let n = 0; n <= 30; n++) {
    const dia = sumar(local, n);
    // Un festivo marcado como abierto cuenta aunque ese día de la semana no abran.
    const marcado = h.festivosAbiertos?.includes(ymd(dia)) ?? false;
    if (!marcado && (!h.dias.includes(dia.getUTCDay()) || (!h.festivos && festivosColombia(dia.getUTCFullYear()).has(ymd(dia))))) continue;
    if (!n && minuto >= h.cierra) continue;
    if (!n && minuto >= h.abre) return { abierto: true, cuando: null };
    const nombre = n === 0 ? 'hoy' : n === 1 ? 'mañana' : `el ${dia.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '')}`;
    return { abierto: false, cuando: `${nombre} desde las ${hora12(h.abre)}` };
  }
  return { abierto: false, cuando: null };
}
const enPalabras = (fecha: string) => new Date(`${fecha}T00:00:00Z`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
/** Para el bot: qué festivos abren, sin suponer los que no se han decidido. */
export function festivosEnPalabras(h: HorarioAtencion, ahora = new Date()): string {
  if (h.festivos) return 'Abrimos los festivos en el mismo horario.';
  const abren = proximosFestivos(ahora).filter(f => h.festivosAbiertos?.includes(f.fecha));
  return `${abren.length ? `Abrimos estos festivos: ${abren.map(f => `${enPalabras(f.fecha)} (${f.nombre})`).join(', ')}. ` : ''}Si preguntan por otro festivo, no afirmes que abrimos ni que cerramos: un asesor lo confirma.`;
}
/** Lo que se agrega al pasar un chat al equipo. */
export function lineaAtencion(config: { horario: string; horarioAtencion: HorarioAtencion | null }, ahora = new Date()): string {
  if (!config.horarioAtencion) return config.horario.trim() ? `Horario de atención: ${config.horario.trim()}` : '';
  const { abierto, cuando } = estadoAtencion(config.horarioAtencion, ahora);
  return abierto ? '' : `En este momento estamos cerrados.${cuando ? ` Te responderemos ${cuando.replace(/\.$/, '')}.` : ''}`;
}
