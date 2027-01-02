import { QueryTypes } from 'sequelize';
import type { Handler } from '../types/controller';
import type { CompletarProducto, CompletarProductosDTO } from '../../shared/contracts';
import models = require('../models');
import { moneyCents, moneyText } from '../utils/compra-unidad';
import { borrarFoto, guardarFoto } from '../utils/foto-producto';
import { httpError } from '../utils/http-error';
import { contiene } from '../utils/like';

/** Precio, foto y descripción que le faltan al catálogo para que el bot pueda responder. Primero lo más vendido. */
type Body = Record<string, unknown>;
const POR_PAGINA = 20;
/** Un precio de menos de $ 1.000 casi siempre es un dato provisional o mal escrito. */
const SIN = { precio: '"precioVenta" < 1000', foto: `coalesce("imagenUrl", '') = ''`, descripcion: `btrim(coalesce(descripcion, '')) = ''` } as const;
type Falta = keyof typeof SIN;
const BASE_SQL = `
WITH vendidos AS (
  SELECT i."productoId" AS id, sum(i.cantidad)::float AS vendidos FROM "ItemsVenta" i JOIN "Ventas" v ON v.id = i."ventaId" WHERE v."createdAt" > now() - interval '180 days' GROUP BY 1
), lista AS (
  SELECT p.id, btrim(p.nombre) AS nombre, p.descripcion, p."precioVenta", p."imagenUrl", coalesce(v.vendidos, 0) AS vendidos,
    p."esServicio" IS TRUE OR p."esCombo" IS TRUE OR EXISTS (SELECT 1 FROM "StockSedes" s JOIN "Sedes" d ON d.id = s."sedeId" AND d.activa IS TRUE WHERE s."productoId" = p.id AND s.cantidad > 0) AS disponible
  FROM "Productos" p LEFT JOIN vendidos v ON v.id = p.id WHERE p.activo IS TRUE
)`;
type Fila = Omit<CompletarProducto, 'precioVenta'> & { precioVenta: string };

export const listar: Handler<Body> = async (req, res, next) => {
  try {
    const falta = Object.hasOwn(SIN, String(req.query.falta)) ? SIN[req.query.falta as Falta] : 'true';
    const pagina = Math.min(500, Math.max(1, Number.parseInt(String(req.query.pagina), 10) || 1));
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    const alcance = req.query.agotados === '1' ? 'true' : 'disponible';
    const [[totales], filas] = await Promise.all([
      models.sequelize.query<CompletarProductosDTO['totales']>(`${BASE_SQL} SELECT count(*)::int AS productos, ${Object.entries(SIN).map(([k, c]) => `(count(*) FILTER (WHERE ${c}))::int AS ${k}`).join(', ')} FROM lista WHERE ${alcance}`, { type: QueryTypes.SELECT }),
      models.sequelize.query<Fila>(`${BASE_SQL} SELECT * FROM lista WHERE ${alcance} AND ${falta} ${q ? 'AND lower(nombre) LIKE lower($q)' : ''} ORDER BY vendidos DESC, "precioVenta" DESC, nombre, id LIMIT ${POR_PAGINA + 1} OFFSET ${(pagina - 1) * POR_PAGINA}`, { type: QueryTypes.SELECT, bind: q ? { q: contiene(q) } : {} })
    ]);
    return res.json({ totales, hayMas: filas.length > POR_PAGINA, productos: filas.slice(0, POR_PAGINA).map(f => ({ ...f, precioVenta: Number(f.precioVenta) })) } satisfies CompletarProductosDTO);
  } catch (error) { next(error); }
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function buscar(id: string) {
  const producto = UUID.test(id) ? await models.Producto.findOne({ where: { id, activo: true } }) : null;
  if (!producto) throw httpError(404, 'El producto no existe o está inactivo.');
  return producto;
}
export const guardar: Handler<Body> = async (req, res, next) => {
  try {
    const producto = await buscar(req.params.id), { precioVenta, descripcion } = req.body ?? {};
    const cambios: { precioVenta?: string; descripcion?: string | null } = {};
    if (precioVenta !== undefined) {
      if (typeof precioVenta !== 'number' || !Number.isInteger(precioVenta) || precioVenta < 0 || precioVenta > 1_000_000_000) throw httpError(400, 'El precio debe ser un número en pesos, sin decimales.');
      cambios.precioVenta = moneyText(moneyCents(precioVenta));
    }
    if (descripcion !== undefined) {
      if (typeof descripcion !== 'string' || descripcion.length > 2000) throw httpError(400, 'La descripción admite hasta 2.000 caracteres.');
      cambios.descripcion = descripcion.replaceAll('\0', '').trim() || null;
    }
    const valorAnterior = { precioVenta: producto.precioVenta, descripcion: producto.descripcion };
    await producto.update(cambios);
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Productos', registroId: producto.id, valorAnterior, valorNuevo: cambios });
    return res.json({ precioVenta: Number(producto.precioVenta), descripcion: producto.descripcion });
  } catch (error) { next(error); }
};
async function cambiarFoto(id: string, nueva: Buffer | null) {
  const producto = await buscar(id), anterior = producto.imagenUrl, imagenUrl = nueva ? await guardarFoto(nueva) : null;
  try { await producto.update({ imagenUrl }); } catch (error) { await borrarFoto(imagenUrl); throw error; }
  await borrarFoto(anterior);
  return { id: producto.id, anterior, imagenUrl };
}
export const subirFoto: Handler<Body> = async (req, res, next) => {
  try {
    if (!req.file?.buffer.length) throw httpError(400, 'Elige una foto.');
    const { id, anterior, imagenUrl } = await cambiarFoto(req.params.id, req.file.buffer);
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Productos', registroId: id, valorAnterior: { imagenUrl: anterior }, valorNuevo: { imagenUrl } });
    return res.json({ imagenUrl });
  } catch (error) { next(error); }
};
export const quitarFoto: Handler<Body> = async (req, res, next) => {
  try {
    const { id, anterior } = await cambiarFoto(req.params.id, null);
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Productos', registroId: id, valorAnterior: { imagenUrl: anterior }, valorNuevo: { imagenUrl: null } });
    return res.json({ imagenUrl: null });
  } catch (error) { next(error); }
};
