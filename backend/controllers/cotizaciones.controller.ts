import type { Handler } from '../types/controller';
import { requireUser } from '../utils/request-user';
import { transactionFinished } from '../utils/transaction-state';
import type { Attributes, WhereOptions, WhereAttributeHash, Transaction } from 'sequelize';
import type CotModel = require('../models/Cotizacion');
interface CotItem { descripcion: string; cantidad: number; precioUnitario: number | string; productoId?: string | null; }
type Body = { clienteId?: string; sedeId?: string; items?: CotItem[]; fechaVencimiento?: string; notas?: string; ventaId?: string; ordenReparacionId?: string; /** updatedAt que vio quien edita. */ version?: string };
import { nextDocumentNumber } from '../utils/document-number';
import { assertSedeAccess } from '../utils/sede';
import models = require('../models');
const { Cotizacion, ItemCotizacion, Cliente, Sede, Usuario, Producto, Venta, OrdenReparacion, ConfiguracionSistema, sequelize } = models;
import { Op } from 'sequelize';
import PDFDocument = require('pdfkit');
import { resolveQuerySede, resolveActionSede } from '../utils/sede';
import { generarCotizacionPDF as renderCotizacionPDF } from '../utils/cotizacion-pdf';
import { filtroFechaBogota } from '../utils/rango-bogota';
import { contiene } from '../utils/like';
import { httpError } from '../utils/http-error';
import { inventoryQuantity, moneyCents, moneyText } from '../utils/compra-unidad';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Valida lo escrito y calcula los totales: el navegador no los decide. */
async function leerDatos({ clienteId, items, fechaVencimiento, notas }: Body, transaction: Transaction) {
  if (!clienteId || !Array.isArray(items) || !items.length || !fechaVencimiento) throw httpError(400, 'Datos de cotización incompletos.');
  const vence = new Date(fechaVencimiento);
  if (Number.isNaN(vence.getTime())) throw httpError(400, 'La fecha de vencimiento no es válida.');
  if (!UUID.test(clienteId) || !await Cliente.findByPk(clienteId, { attributes: ['id'], transaction })) throw httpError(400, 'El cliente no existe.');
  let total = 0n;
  const lineas = items.map((item, i) => {
    const descripcion = String(item?.descripcion ?? '').trim(), productoId = item?.productoId || null;
    if (!descripcion || descripcion.length > 255) throw httpError(400, `Revise la descripción del ítem ${i + 1}.`);
    if (productoId && !UUID.test(productoId)) throw httpError(400, `El producto del ítem ${i + 1} no existe.`);
    try {
      const cantidad = inventoryQuantity(item.cantidad), precio = moneyCents(item.precioUnitario), subtotal = precio * BigInt(cantidad);
      total += subtotal;
      return { descripcion, cantidad, precioUnitario: moneyText(precio), subtotal: moneyText(subtotal), productoId };
    } catch (error) { throw httpError(400, `Ítem ${i + 1}: ${error instanceof Error ? error.message : 'cantidad o precio inválido.'}`); }
  });
  const ids = [...new Set(lineas.flatMap(l => l.productoId ?? []))];
  if (ids.length && await Producto.count({ where: { id: ids }, transaction }) !== ids.length) throw httpError(400, 'Uno de los productos ya no existe. Quítelo y agréguelo de nuevo.');
  return { clienteId, fechaVencimiento: vence, notas: String(notas ?? ''), total: moneyText(total), lineas };
}
/** createdAt creciente: conserva el orden en que se escribieron. */
async function guardarItems(cotizacionId: string, lineas: Awaited<ReturnType<typeof leerDatos>>['lineas'], transaction: Transaction) {
  const base = Date.now();
  for (const [i, linea] of lineas.entries()) await ItemCotizacion.create({ ...linea, cotizacionId, createdAt: new Date(base + i) }, { transaction });
}

// --- GET ALL COTIZACIONES ---
export const getCotizaciones: Handler<Body> = async (req, res, next) => {
  try {
    const { sede, estado, cliente, desde, hasta, buscar } = req.query;
    const where: WhereAttributeHash<Attributes<CotModel>> & { [Op.or]?: WhereOptions<Attributes<CotModel>>[] } = {};

    const querySedeId = resolveQuerySede(sede, requireUser(req));
    if (querySedeId) {
      where.sedeId = querySedeId;
    }

    if (estado) {
      where.estado = estado as Attributes<CotModel>['estado'];
    }

    if (cliente) {
      where.clienteId = cliente;
    }

    const rangoFechas = filtroFechaBogota(desde, hasta);
    if (rangoFechas) where.createdAt = rangoFechas;

    if (buscar) {
      where[Op.or] = [
        { numeroCotizacion: { [Op.iLike]: contiene(buscar) } },
        { '$cliente.nombre$': { [Op.iLike]: contiene(buscar) } }
      ];
    }

    const cotizaciones = await Cotizacion.findAll({
      where,
      include: [
        { model: Cliente, as: 'cliente', attributes: ['nombre', 'documento', 'telefono'] },
        { model: Sede, as: 'sede', attributes: ['nombre'] },
        { model: Usuario, as: 'usuario', attributes: ['nombre'] }
      ],
      order: [['createdAt', 'DESC']]
    });

    return res.json(cotizaciones);
  } catch (error) {
    next(error);
  }
};

// --- GET COTIZACION BY ID ---
export const getCotizacionById: Handler<Body> = async (req, res, next) => {
  try {
    const { id } = req.params;
    const cotizacion = await Cotizacion.findByPk(id, {
      include: [
        { model: Cliente, as: 'cliente' },
        { model: Sede, as: 'sede' },
        { model: Usuario, as: 'usuario', attributes: ['nombre'] },
        {
          model: ItemCotizacion,
          as: 'items',
          include: [{ model: Producto, as: 'producto', attributes: ['nombre', 'codigoBarras', 'precioVenta', 'tieneNumeroSerie', 'tieneIVA', 'unidadMedida'] }]
        }
      ],
      order: [[{ model: ItemCotizacion, as: 'items' }, 'createdAt', 'ASC']]
    });
    if (cotizacion) assertSedeAccess(requireUser(req), cotizacion.sedeId);

    if (!cotizacion) {
      return res.status(404).json({ error: 'Cotización no encontrada.' });
    }

    return res.json(cotizacion);
  } catch (error) {
    next(error);
  }
};

// --- CREAR COTIZACION ---
export const crearCotizacion: Handler<Body> = async (req, res, next) => {
  const transaction = await sequelize.transaction();
  req.auditTransaction = transaction;
  try {
    const { sedeId: bodySedeId } = req.body;
    let sedeId = await resolveActionSede(bodySedeId, requireUser(req), Sede, transaction);

    if (!sedeId) {
      sedeId = await resolveActionSede(null, requireUser(req), Sede, transaction);
    }

    if (!sedeId) {
      return res.status(400).json({ error: 'Debe especificar una sede para la cotización.' });
    }

    const usuarioId = requireUser(req).userId;

    const { lineas, ...datos } = await leerDatos(req.body, transaction);
    const numeroCotizacion = await nextDocumentNumber(sequelize, 'COT', transaction);
    const cotizacion = await Cotizacion.create({ ...datos, numeroCotizacion, usuarioId, sedeId, estado: 'borrador' }, { transaction });
    await guardarItems(cotizacion.id, lineas, transaction);

    await transaction.commit();

    if (req.logAudit) {
      await req.logAudit({
        accion: 'CREATE',
        modulo: 'Cotizacion',
        registroId: cotizacion.id,
        valorNuevo: cotizacion.toJSON()
      });
    }

    return res.status(201).json(cotizacion);
  } catch (error) {
    if (!transactionFinished(transaction)) await transaction.rollback();
    next(error);
  } finally {
    if (!transactionFinished(transaction)) await transaction.rollback();
  }
};

// --- EDITAR COTIZACION ---
export const actualizarCotizacion: Handler<Body> = async (req, res, next) => {
  const transaction = await sequelize.transaction();
  req.auditTransaction = transaction;
  try {
    const usuario = requireUser(req);
    const cotizacion = UUID.test(req.params.id) ? await Cotizacion.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE }) : null;
    if (!cotizacion) throw httpError(404, 'Cotización no encontrada.');
    assertSedeAccess(usuario, cotizacion.sedeId);
    if (cotizacion.estado === 'aprobada') throw httpError(400, 'Esta cotización ya se cobró y no se puede editar. Cree una nueva.');
    if (req.body.version && new Date(req.body.version).getTime() !== new Date(cotizacion.updatedAt).getTime()) throw httpError(409, 'Otra persona cambió esta cotización. Ábrala de nuevo para ver los cambios.');
    const sedeId = req.body.sedeId ? await resolveActionSede(req.body.sedeId, usuario, Sede, transaction) : cotizacion.sedeId;
    const { lineas, ...datos } = await leerDatos(req.body, transaction);
    const anteriores = await ItemCotizacion.findAll({ where: { cotizacionId: cotizacion.id }, order: [['createdAt', 'ASC']], transaction });
    const valorAnterior = { ...cotizacion.toJSON(), items: anteriores.map(i => i.toJSON()) };
    await cotizacion.update({ ...datos, sedeId: sedeId ?? cotizacion.sedeId }, { transaction });
    // Si solo cambiaron los ítems, igual debe quedar otra versión.
    cotizacion.changed('updatedAt', true); await cotizacion.save({ transaction });
    await ItemCotizacion.destroy({ where: { cotizacionId: cotizacion.id }, transaction });
    await guardarItems(cotizacion.id, lineas, transaction);
    await transaction.commit();
    await req.logAudit?.({ accion: 'UPDATE', modulo: 'Cotizacion', registroId: cotizacion.id, valorAnterior, valorNuevo: { ...cotizacion.toJSON(), items: lineas } });
    return res.json(cotizacion);
  } catch (error) { next(error); }
  finally { if (!transactionFinished(transaction)) await transaction.rollback(); }
};

// --- APROBAR COTIZACION ---
export const aprobarCotizacion: Handler<Body> = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { ventaId, ordenReparacionId } = req.body;
    if (!ventaId && !ordenReparacionId) {
      return res.status(400).json({ error: 'Debe vincular una venta o reparación para aprobar la cotización.' });
    }

    const cotizacion = await Cotizacion.findByPk(id);
    if (cotizacion) assertSedeAccess(requireUser(req), cotizacion.sedeId);
    if (!cotizacion) {
      return res.status(404).json({ error: 'Cotización no encontrada.' });
    }

    if (cotizacion.estado === 'aprobada') {
      return res.status(400).json({ error: 'La cotización ya ha sido aprobada.' });
    }

    const valorAnterior = cotizacion.toJSON();

    if (ventaId) {
      const venta = await Venta.findByPk(ventaId);
      if (!venta || String(venta.sedeId) !== String(cotizacion.sedeId) || String(venta.clienteId) !== String(cotizacion.clienteId)) {
        return res.status(400).json({ error: 'La venta debe corresponder al cliente y sede de la cotización.' });
      }
    }
    if (ordenReparacionId) {
      const orden = await OrdenReparacion.findByPk(ordenReparacionId);
      if (!orden || String(orden.sedeId) !== String(cotizacion.sedeId) || String(orden.clienteId) !== String(cotizacion.clienteId)) {
        return res.status(400).json({ error: 'La reparación debe corresponder al cliente y sede de la cotización.' });
      }
    }

    await cotizacion.update({
      estado: 'aprobada',
      ventaId: ventaId || null,
      ordenReparacionId: ordenReparacionId || null
    });

    if (req.logAudit) {
      await req.logAudit({
        accion: 'UPDATE',
        modulo: 'Cotizacion',
        registroId: cotizacion.id,
        valorAnterior,
        valorNuevo: cotizacion.toJSON()
      });
    }

    return res.json({ message: 'Cotización aprobada correctamente.', cotizacion });
  } catch (error) {
    next(error);
  }
};

// --- GENERAR COTIZACION PDF ---
export const generarCotizacionPDF: Handler<Body> = async (req, res, next) => {
  try {
    const { id } = req.params;
    const cotizacion = await Cotizacion.findByPk(id, {
      include: [
        { model: Cliente, as: 'cliente' },
        { model: Sede, as: 'sede' },
        { model: Usuario, as: 'usuario', attributes: ['nombre'] },
        {
          model: ItemCotizacion,
          as: 'items',
          include: [{ model: Producto, as: 'producto', attributes: ['codigoBarras', 'nombre', 'tieneIVA', 'unidadMedida'] }]
        }
      ],
      order: [[{ model: ItemCotizacion, as: 'items' }, 'createdAt', 'ASC']]
    });
    if (cotizacion) assertSedeAccess(requireUser(req), cotizacion.sedeId);

    if (!cotizacion) {
      return res.status(404).json({ error: 'Cotización no encontrada.' });
    }

    const config = await ConfiguracionSistema.findOne();
    const doc = new PDFDocument({ size: 'A4', margin: 0 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=cotizacion_${cotizacion.numeroCotizacion}.pdf`);
    doc.pipe(res);

    await renderCotizacionPDF(doc, cotizacion, config || {});

    doc.end();
  } catch (error) {
    next(error);
  }
};
