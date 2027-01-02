import { Op, QueryTypes } from 'sequelize';
import models = require('../models');
import type { ChatbotTraza, HorarioAtencion, InformeBusqueda, InformeSemanal } from '../../shared/contracts';
import { palabrasBusqueda } from '../utils/chatbot-texto';
import { estadoAtencion } from '../utils/horario-atencion';
import { finDiaBogota, hoyBogota, inicioDiaBogota, restarDias } from '../utils/rango-bogota';
import { PERMISO_FIN } from './chatbot-permiso';

/** Resumen de una semana de WhatsApp a partir de lo guardado. No consulta a la IA. */
export interface MensajeInforme {
  conversacionId: string; rol: 'cliente' | 'bot' | 'asesor'; resultado: string | null; motivo: string | null; proveedor: string | null;
  costoUsd: string | number; trazas: ChatbotTraza[]; createdAt: Date;
}
type Resumen = Omit<InformeSemanal, 'desde' | 'hasta' | 'enCurso' | 'nuevas' | 'esperando' | 'compras' | 'anterior'>;
const MAX_FILAS = 10;

/** Lunes de la semana de una fecha AAAA-MM-DD. */
export const lunesDe = (ymd: string): string => restarDias(ymd, (new Date(`${ymd}T12:00:00Z`).getUTCDay() + 6) % 7);

/** Los motivos los redacta la IA o el sistema: se agrupan para poder contarlos. */
export function grupoMotivo(motivo: string | null, resultado: string | null = null): string {
  const m = motivo ?? '';
  if (/no acept[oó] el tratamiento|no respondi[oó] si acepta/i.test(m)) return 'No dio el permiso de datos';
  if (/comprobante|\bpag(?:o|ó|ar)\b|transferencia|consign/i.test(m)) return 'Un pago por verificar';
  if (/foto|nota de voz|archivo|no puede leer/i.test(m)) return 'Envió una foto, un audio o un archivo';
  if (resultado === 'error' || /\bIA\b|l[ií]mite diario|m[aá]ximo de respuestas|Respuesta detenida/.test(m)) return 'Falla o límite de la IA';
  if (/reclam|garant|queja|molest|devol|da[ñn]ad|defect/i.test(m)) return 'Un reclamo o garantía';
  if (/repara|arregl|t[eé]cnic|revisi[oó]n|n[uú]mero de orden/i.test(m)) return 'Una reparación';
  if (/compr|apart|separ|reserv|negoci|descuento|rebaja|cotiza|cr[eé]dito|domicilio|env[ií]o/i.test(m)) return 'Quiere comprar o negociar';
  if (/no (?:se )?(?:encontr|tien|hay|est[aá]|aparec|sab)|sin informaci/i.test(m)) return 'El bot no tenía la información';
  if (/asesor|persona|humano/i.test(m)) return 'Pidió un asesor';
  return 'Otro motivo';
}

function estadoBusqueda(resultado: Record<string, unknown>): InformeBusqueda['estado'] | null {
  const productos = resultado.productos;
  if (!Array.isArray(productos)) return null;
  if (!productos.length) return 'no_encontrado';
  if (String(resultado.nota ?? '').startsWith('Coincidencia parcial')) return 'parecido';
  return productos.some((p: { disponibilidad?: unknown }) => p?.disponibilidad !== 'agotado') ? 'disponible' : 'agotado';
}
const mediana = (valores: number[]): number | null => {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b), mitad = v.length >> 1;
  return v.length % 2 ? v[mitad] : (v[mitad - 1] + v[mitad]) / 2;
};
const fechaBogota = (fecha: Date) => new Date(fecha.getTime() - 5 * 3600_000).toISOString().slice(0, 10);

/** mensajes: de una semana, en orden. */
export function resumir(mensajes: MensajeInforme[], lunes: string, horario: HorarioAtencion | null): Resumen {
  const personas = new Set<string>(), atendidas = new Set<string>(), conAsesor = new Set<string>(), fuera = new Set<string>();
  const porDia = new Map<string, Set<string>>(), motivos = new Map<string, number>(), espera = new Map<string, number>(), demoras: number[] = [];
  const busquedas = new Map<string, { texto: string; personas: Set<string>; estado: InformeBusqueda['estado'] }>();
  let respuestas = 0, costoUsd = 0;
  for (const m of mensajes) {
    const id = m.conversacionId;
    costoUsd += Number(m.costoUsd) || 0;
    if (m.rol === 'cliente') {
      personas.add(id);
      const dia = fechaBogota(m.createdAt); porDia.set(dia, (porDia.get(dia) ?? new Set()).add(id));
      if (horario && !estadoAtencion(horario, m.createdAt).abierto) fuera.add(id);
      continue;
    }
    if (m.rol === 'asesor') {
      conAsesor.add(id);
      const desde = espera.get(id);
      if (desde !== undefined) { demoras.push((m.createdAt.getTime() - desde) / 60_000); espera.delete(id); }
      continue;
    }
    if (m.proveedor) { respuestas++; atendidas.add(id); }
    if (m.resultado === 'persona' || m.resultado === 'error' || m.resultado === PERMISO_FIN) {
      conAsesor.add(id);
      if (!espera.has(id)) espera.set(id, m.createdAt.getTime());
      const pedido = m.trazas.find(t => t.herramienta === 'pasar_a_persona')?.args.motivo;
      const grupo = grupoMotivo(m.motivo ?? (typeof pedido === 'string' ? pedido : null), m.resultado);
      motivos.set(grupo, (motivos.get(grupo) ?? 0) + 1);
    }
    for (const t of m.trazas) {
      const consulta = t.herramienta === 'buscar_productos' && typeof t.args.consulta === 'string' ? t.args.consulta.trim().slice(0, 80) : '';
      const clave = palabrasBusqueda(consulta).sort().join(' '), estado = estadoBusqueda(t.resultado);
      if (!clave || !estado) continue;
      const previa = busquedas.get(clave);
      if (previa) { previa.personas.add(id); previa.estado = estado; } else busquedas.set(clave, { texto: consulta, personas: new Set([id]), estado });
    }
  }
  const ordenadas: InformeBusqueda[] = [...busquedas.values()].map(b => ({ texto: b.texto, personas: b.personas.size, estado: b.estado })).sort((a, b) => b.personas - a.personas || a.texto.localeCompare(b.texto, 'es'));
  return {
    personas: personas.size, conAsesor: [...conAsesor].filter(id => personas.has(id)).length,
    soloBot: [...atendidas].filter(id => personas.has(id) && !conAsesor.has(id)).length,
    respuestas, costoUsd, fueraHorario: horario ? fuera.size : null, esperaMinutos: mediana(demoras),
    dias: Array.from({ length: 7 }, (_, i) => { const fecha = restarDias(lunes, -i); return { fecha, personas: porDia.get(fecha)?.size ?? 0 }; }),
    motivos: [...motivos].map(([motivo, veces]) => ({ motivo, veces })).sort((a, b) => b.veces - a.veces || a.motivo.localeCompare(b.motivo, 'es')),
    buscados: ordenadas.slice(0, MAX_FILAS), faltantes: ordenadas.filter(b => b.estado !== 'disponible').slice(0, MAX_FILAS)
  };
}

const MENSAJES_SQL = `
SELECT m."conversacionId", m.rol, m.resultado, m.motivo, m.proveedor, m."costoUsd", m.trazas, m."createdAt"
FROM "ChatbotMensajes" m JOIN "ChatbotConversaciones" c ON c.id = m."conversacionId" AND c.canal = 'whatsapp'
WHERE m."createdAt" BETWEEN $desde AND $hasta ORDER BY m."createdAt"`;
/** Ventas hasta 7 días después de escribir, de quienes están registrados con ese mismo teléfono. */
const COMPRAS_SQL = `
WITH charlas AS (
  SELECT c.id, right(regexp_replace(c.telefono, '\\D', '', 'g'), 10) AS tel, min(m."createdAt") AS desde, max(m."createdAt") AS hasta
  FROM "ChatbotConversaciones" c JOIN "ChatbotMensajes" m ON m."conversacionId" = c.id AND m.rol = 'cliente'
  WHERE c.canal = 'whatsapp' AND c.telefono IS NOT NULL AND m."createdAt" BETWEEN $desde AND $hasta GROUP BY c.id
), conocidos AS (
  SELECT h.id, h.desde, h.hasta, k.id AS cliente FROM charlas h JOIN "Clientes" k ON length(h.tel) = 10 AND right(regexp_replace(coalesce(k.telefono, ''), '\\D', '', 'g'), 10) = h.tel
), ventas AS (
  SELECT DISTINCT ON (v.id) v.id, v.total, k.id AS charla FROM conocidos k JOIN "Ventas" v ON v."clienteId" = k.cliente AND v.estado <> 'anulada' AND v."createdAt" BETWEEN k.desde AND k.hasta + interval '7 days'
)
SELECT (SELECT count(DISTINCT id) FROM conocidos)::int AS reconocidos, (SELECT count(DISTINCT charla) FROM ventas)::int AS personas, (SELECT count(*) FROM ventas)::int AS ventas, (SELECT coalesce(sum(total), 0) FROM ventas)::text AS total`;

export async function informeSemanal(fecha: string | undefined, horario: HorarioAtencion | null): Promise<InformeSemanal> {
  const hoy = hoyBogota();
  const pedida = fecha ? fechaBogota(inicioDiaBogota(fecha)) : hoy; // valida la fecha
  const desde = lunesDe(pedida > hoy ? hoy : pedida), hasta = restarDias(desde, -6);
  const rango = (lunes: string) => ({ desde: inicioDiaBogota(lunes), hasta: finDiaBogota(restarDias(lunes, -6)) });
  const leer = (lunes: string) => models.sequelize.query<MensajeInforme>(MENSAJES_SQL, { type: QueryTypes.SELECT, bind: rango(lunes) });
  const previa = restarDias(desde, 7);
  const [mensajes, anteriores, [compras], nuevas, esperando] = await Promise.all([
    leer(desde), leer(previa),
    models.sequelize.query<{ reconocidos: number; personas: number; ventas: number; total: string }>(COMPRAS_SQL, { type: QueryTypes.SELECT, bind: rango(desde) }),
    models.ChatbotConversacion.count({ where: { canal: 'whatsapp', createdAt: { [Op.between]: [rango(desde).desde, rango(desde).hasta] } } }),
    models.ChatbotConversacion.count({ where: { canal: 'whatsapp', estado: 'persona', esperandoDesde: { [Op.ne]: null } } })
  ]);
  const { personas, soloBot, conAsesor } = resumir(anteriores, previa, null);
  return { desde, hasta, enCurso: hasta >= hoy, ...resumir(mensajes, desde, horario), nuevas, esperando, compras: { ...compras, total: Number(compras.total) }, anterior: { personas, soloBot, conAsesor } };
}
