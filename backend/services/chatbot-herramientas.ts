import { QueryTypes } from 'sequelize';
import models = require('../models');
import { ESTADO_LABELS } from '../controllers/public.controller';
import { palabrasBusqueda } from '../utils/chatbot-texto';
import { contiene } from '../utils/like';
import type { Herramienta } from './ia/tipos';
import type ConfigModel = require('../models/ChatbotConfig');

/**
 * Únicas acciones disponibles para la IA. Todas son de lectura y devuelven campos fijos:
 * nunca costos, cantidades, nombres de clientes, teléfonos ni documentos.
 */
const objeto = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required });
export const HERRAMIENTAS: Herramienta[] = [
  {
    nombre: 'buscar_productos',
    descripcion: 'Busca productos y servicios de la tienda. Devuelve nombre, precio y si hay disponibilidad. Úsala siempre antes de hablar de un precio o de si hay un producto.',
    parametros: objeto({ consulta: { type: 'string', description: 'Palabras clave del producto, por ejemplo "control ps4" o "cargador tipo c". Si pregunta por la consola misma ("un play 5"), escribe "consola play 5".' } }, ['consulta'])
  },
  {
    nombre: 'estado_reparacion',
    descripcion: 'Consulta el estado de una reparación. Necesita el número de orden y los últimos 4 dígitos del teléfono o del documento registrado; pídelos si faltan.',
    parametros: objeto({
      numero_orden: { type: 'string', description: 'Número de orden, por ejemplo OR-000123.' },
      ultimos_4: { type: 'string', description: 'Últimos 4 dígitos que escribió el cliente.' }
    }, ['numero_orden', 'ultimos_4'])
  },
  {
    nombre: 'info_negocio',
    descripcion: 'Devuelve horario, dirección, garantía, medios de pago y preguntas frecuentes del negocio.',
    parametros: objeto({}, [])
  },
  {
    nombre: 'pasar_a_persona',
    descripcion: 'Entrega la conversación a un asesor humano. Úsala si el cliente lo pide, si hay un reclamo, si quiere comprar, negociar o agendar, o si no tienes la información.',
    parametros: objeto({ motivo: { type: 'string', description: 'Resumen breve de lo que necesita el cliente.' } }, ['motivo'])
  }
];

export const MAX_INTENTOS_REPARACION = 5;
export interface ContextoHerramientas { config: ConfigModel; urlPublica: string; intentosReparacion: number; }
export interface ResultadoHerramienta { resultado: Record<string, unknown>; enlace?: string; pasarAPersona?: string; }

const pesos = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
interface FilaProducto { nombre: string; precio: string; unidad: string; servicio: boolean; combo: boolean; disponible: boolean; puntaje: number; total: number; }
/** translate() evita depender de la configuración regional de PostgreSQL para las tildes. */
export const BUSCAR_SQL = `
WITH base AS (
  SELECT p.id, btrim(p.nombre) AS nombre, p."precioVenta", p."unidadMedida", p."esServicio" IS TRUE AS servicio, p."esCombo" IS TRUE AS combo,
    lower(translate(concat_ws(' ', p.nombre, p."codigoBarras", c.nombre), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')) AS original
  FROM "Productos" p LEFT JOIN "Categorias" c ON c.id = p."categoriaId" WHERE p.activo IS TRUE
), catalogo AS (
  SELECT *, original || ' ' || regexp_replace(regexp_replace(original, 'play *station', 'play', 'g'), '\\m(play|ps) *([1-5])(?![0-9])', 'ps\\2', 'g') AS texto FROM base
), puntuado AS (
  SELECT *, (SELECT count(*) FROM unnest($patrones::text[]) AS t(patron) WHERE texto LIKE t.patron)::int AS puntaje FROM catalogo
), mejores AS (
  SELECT * FROM puntuado WHERE puntaje > 0 AND puntaje = (SELECT max(puntaje) FROM puntuado)
), con_stock AS (
  SELECT m.*, EXISTS (SELECT 1 FROM "StockSedes" s JOIN "Sedes" d ON d.id = s."sedeId" AND d.activa IS TRUE
    WHERE s."productoId" = m.id AND s.cantidad > 0) AS disponible FROM mejores m
)
SELECT nombre, "precioVenta"::text AS precio, "unidadMedida" AS unidad, servicio, combo, disponible, puntaje, count(*) OVER ()::int AS total
FROM con_stock ORDER BY disponible DESC, length(nombre), nombre LIMIT 8`;

async function buscarProductos(args: Record<string, unknown>): Promise<ResultadoHerramienta> {
  const palabras = palabrasBusqueda(String(args.consulta ?? '').slice(0, 200));
  if (!palabras.length) return { resultado: { error: 'Indica qué producto busca el cliente.' } };
  const filas = await models.sequelize.query<FilaProducto>(BUSCAR_SQL, { type: QueryTypes.SELECT, bind: { patrones: palabras.map(contiene) } });
  if (!filas.length) return { resultado: { productos: [], nota: 'No se encontró en el catálogo. Ofrece pasar con un asesor.' } };
  return { resultado: {
    productos: filas.map(f => ({
      nombre: f.nombre,
      precio: Number(f.precio) > 1 ? `$ ${pesos.format(Number(f.precio))}${f.unidad === 'm' ? ' por metro' : ''}` : 'consultar con un asesor',
      disponibilidad: f.servicio ? 'servicio' : f.combo ? 'consultar con un asesor' : f.disponible ? 'disponible' : 'agotado'
    })),
    ...(filas[0].puntaje < palabras.length ? { nota: 'Coincidencia parcial: aclara que son opciones parecidas.' } : {}),
    ...(filas[0].total > filas.length ? { hay_mas: 'Hay más resultados; pide al cliente que precise marca o modelo.' } : {})
  } };
}

/** Últimos 4 dígitos utilizables. Se descartan datos genéricos como 222222222 (Consumidor Final). */
export function ultimosCuatro(dato: string | null | undefined, minimo: number): string | null {
  const digitos = String(dato ?? '').replace(/\D/g, '');
  return digitos.length >= minimo && !/^(\d)\1+$/.test(digitos) && !/^(?:1234567|12345678|123456789|1234567890)$/.test(digitos) ? digitos.slice(-4) : null;
}

const NO_COINCIDE = 'No hay una orden que coincida con esos datos. Pide revisar el número de orden y los 4 dígitos, sin decir cuál de los dos falló.';
async function estadoReparacion(args: Record<string, unknown>, contexto: ContextoHerramientas): Promise<ResultadoHerramienta> {
  const numero = /^\D*(\d{1,9})\D*$/.exec(String(args.numero_orden ?? '').slice(0, 30))?.[1];
  const cuatro = /^\d{4}$/.exec(String(args.ultimos_4 ?? '').trim())?.[0];
  if (!numero || !cuatro) return { resultado: { error: 'Faltan datos: pide el número de orden y los últimos 4 dígitos del teléfono o documento registrado.' } };
  const orden = await models.OrdenReparacion.findOne({
    where: { numeroOrden: `OR-${String(Number(numero)).padStart(6, '0')}` },
    attributes: ['tipoEquipo', 'marca', 'modelo', 'estado', 'fechaEstimadaEntrega', 'tokenPublico'],
    include: [{ model: models.Cliente, as: 'cliente', attributes: ['telefono', 'documento'] }]
  });
  const validos = [ultimosCuatro(orden?.cliente?.telefono, 7), ultimosCuatro(orden?.cliente?.documento, 6)];
  if (!orden || !validos.includes(cuatro)) {
    contexto.intentosReparacion++;
    return { resultado: { error: NO_COINCIDE }, ...(contexto.intentosReparacion >= MAX_INTENTOS_REPARACION ? { pasarAPersona: 'Demasiados intentos de consultar una reparación' } : {}) };
  }
  return {
    resultado: {
      estado: ESTADO_LABELS[orden.estado] || orden.estado,
      equipo: [orden.tipoEquipo, orden.marca, orden.modelo].filter(Boolean).join(' '),
      ...(orden.fechaEstimadaEntrega && !['entregado', 'cancelado'].includes(orden.estado) ? { entrega_estimada: new Date(orden.fechaEstimadaEntrega).toLocaleDateString('es-CO', { timeZone: 'America/Bogota' }) } : {}),
      nota: 'El enlace de seguimiento se agrega automáticamente al final de tu mensaje.'
    },
    // El enlace abre datos del cliente: se agrega al mensaje sin enviarlo a la IA.
    enlace: `${contexto.urlPublica}/r/${encodeURIComponent(orden.tokenPublico)}`
  };
}

export function datosNegocio(config: Pick<ConfigModel, 'horario' | 'direccion' | 'garantia' | 'mediosPago' | 'preguntas'>): Record<string, unknown> {
  const datos = { horario: config.horario, direccion: config.direccion, garantia: config.garantia, medios_de_pago: config.mediosPago };
  return {
    ...Object.fromEntries(Object.entries(datos).filter(([, valor]) => valor.trim())),
    ...(config.preguntas.length ? { preguntas_frecuentes: config.preguntas } : {}),
    nota: 'Si el dato que pide el cliente no está aquí, no lo supongas: pasa con un asesor.'
  };
}

export async function ejecutarHerramienta(nombre: string, args: Record<string, unknown>, contexto: ContextoHerramientas): Promise<ResultadoHerramienta> {
  switch (nombre) {
    case 'buscar_productos': return buscarProductos(args);
    case 'estado_reparacion': return estadoReparacion(args, contexto);
    case 'info_negocio': return { resultado: datosNegocio(contexto.config) };
    case 'pasar_a_persona': return { resultado: { ok: true }, pasarAPersona: String(args.motivo ?? '').trim().slice(0, 200) || 'El cliente pidió un asesor' };
    default: return { resultado: { error: 'Herramienta no disponible.' } };
  }
}
