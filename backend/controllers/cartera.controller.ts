import type { Handler } from '../types/controller';
import { requireUser } from '../utils/request-user';
import { transactionFinished } from '../utils/transaction-state';
import type { Attributes, WhereOptions } from 'sequelize';
import type CuentaModel = require('../models/CuentaPorCobrar');
import type FacturaModel = require('../models/Factura');
type Body = { monto?: number | string; metodo?: string; observaciones?: string; sedeId?: string };
import emailService = require('../services/email.service');
import models = require('../models');
const {
  CuentaPorCobrar,
  Abono,
  Factura,
  Venta,
  Cliente,
  Sede,
  Usuario,
  Caja,
  ConfiguracionSistema,
  sequelize
} = models;
import { Op } from 'sequelize';
import { resolveQuerySede } from '../utils/sede';
import { assertSedeAccess } from '../utils/sede';
import { findCajaAbierta } from '../utils/caja-abierta';
import { diasDeMora } from '../utils/credito';
import { hoyBogota, inicioDiaBogota } from '../utils/rango-bogota';

// --- GET ALL CUENTAS POR COBRAR (CARTERA) ---
export const getCartera: Handler<Body> = async (req, res, next) => {
  try {
    const { sede, cliente, estado, morosidad } = req.query;
    const where: WhereOptions<Attributes<CuentaModel>> = { anuladaAt: null };

    const querySedeId = resolveQuerySede(sede, requireUser(req));
    
    const includeFacturaWhere: WhereOptions<Attributes<FacturaModel>> = { estado: { [Op.ne]: 'anulada' } };
    if (querySedeId) {
      includeFacturaWhere.sedeId = querySedeId;
    }

    if (cliente) {
      where.clienteId = cliente;
    }

    if (estado) {
      where.estado = estado as Attributes<CuentaModel>['estado'];
    }

    const cartera = await CuentaPorCobrar.findAll({
      where,
      include: [
        { model: Cliente, as: 'cliente', attributes: ['nombre', 'documento', 'telefono', 'email'] },
        { 
          model: Factura, 
          as: 'factura', 
          where: includeFacturaWhere,
          attributes: ['numeroFactura', 'sedeId', 'total'],
          include: [{ model: Sede, as: 'sede', attributes: ['nombre'] }]
        }
      ],
      order: [['fechaVencimiento', 'ASC']]
    });

    const hoy = inicioDiaBogota(hoyBogota());

    // Calcular antigüedad en mora en tiempo real
    const itemsProcesados = cartera.map(cpc => {
      const plain = cpc.get({ plain: true }) as Attributes<CuentaModel> & { diasVencido?: number; semaforo?: string; clasificacion?: string };
      const diffDays = diasDeMora(plain.fechaVencimiento, hoy);
      
      let diasVencido = 0;
      let semaforo = 'green';
      let clasificacion = '0-30';

      if (diffDays > 0 && plain.estado !== 'pagada' && parseFloat(String(plain.saldoPendiente)) > 0) {
        diasVencido = diffDays;
        if (diasVencido > 90) {
          semaforo = 'red';
          clasificacion = '+90';
        } else if (diasVencido > 60) {
          semaforo = 'orange';
          clasificacion = '60-90';
        } else if (diasVencido > 30) {
          semaforo = 'yellow';
          clasificacion = '30-60';
        }
      }

      plain.diasVencido = diasVencido;
      plain.semaforo = semaforo;
      plain.clasificacion = clasificacion;
      
      return plain;
    });

    // Filtrar por morosidad/clasificación si se solicita
    let result = itemsProcesados;
    if (morosidad) {
      result = itemsProcesados.filter(item => item.clasificacion === morosidad);
    }

    return res.json(result);
  } catch (error) {
    next(error);
  }
};

// --- REGISTRAR ABONO A CUENTA POR COBRAR ---
export const registrarAbonoCartera: Handler<Body> = async (req, res, next) => {
  const transaction = await sequelize.transaction();
  req.auditTransaction = transaction;
  try {
    const { id } = req.params;
    const { monto, metodo, observaciones, sedeId: bodySedeId } = req.body;

    // Mismo orden de bloqueo que la anulación: factura, cartera, caja.
    const referencia = await CuentaPorCobrar.findByPk(id, { transaction });
    if (!referencia) return res.status(404).json({ error: 'Cuenta por cobrar no encontrada.' });
    const factura = await Factura.findByPk(referencia.facturaId, { transaction, lock: transaction.LOCK.UPDATE });
    if (factura) assertSedeAccess(requireUser(req), factura.sedeId);
    if (!factura || factura.estado === 'anulada') {
      return res.status(400).json({ error: 'No se pueden registrar abonos a una factura anulada.' });
    }
    await CuentaPorCobrar.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    const cpc = await CuentaPorCobrar.findByPk(id, {
      include: [
        { model: Factura, as: 'factura' }
      ],
      transaction
    });

    if (!cpc) {
      return res.status(404).json({ error: 'Cuenta por cobrar no encontrada.' });
    }
    assertSedeAccess(requireUser(req), cpc.factura?.sedeId);
    if (cpc.anuladaAt) return res.status(400).json({ error: 'Esta cuenta por cobrar fue anulada.' });

    const sedeId = cpc.factura?.sedeId;
    if (!sedeId) {
      return res.status(400).json({ error: 'Debe especificar la sede para registrar el abono de cartera.' });
    }

    const usuarioId = requireUser(req).userId;

    if (!Number.isFinite(Number(monto)) || Number(monto) <= 0 || !metodo) {
      return res.status(400).json({ error: 'Monto y método de pago requeridos.' });
    }

    const config = await ConfiguracionSistema.findOne({ transaction });
    const metodosActivos = Array.isArray(config?.mediosPago)
      ? config.mediosPago.filter((medio) => medio?.id && medio.activo !== false).map((medio) => medio.id)
      : ['efectivo', 'nequi', 'daviplata', 'tarjeta', 'transferencia'];
    if (!metodosActivos.includes(metodo)) {
      return res.status(400).json({ error: 'El medio de pago seleccionado no está habilitado.' });
    }

    // 1. Validar caja abierta para la sede del cajero
    const { caja } = await findCajaAbierta({
      sedeId,
      usuarioId: usuarioId,
      transaction
    });

    if (!caja) {
      return res.status(400).json({ error: 'Debe abrir caja antes de registrar abonos de cartera.' });
    }

    // 2. Buscar la cuenta por cobrar (ya cargada arriba)

    if (!cpc) {
      return res.status(404).json({ error: 'Cuenta por cobrar no encontrada.' });
    }

    if (parseFloat(String(cpc.saldoPendiente)) <= 0) {
      return res.status(400).json({ error: 'Esta cuenta ya se encuentra totalmente cancelada.' });
    }

    // Importes en centavos: evita saldos residuales como 0.001 que dejan la cuenta
    // sin llegar a "pagada" y rechazan el siguiente abono.
    const montoCentavos = Math.round(Number(monto) * 100);
    if (!Number.isFinite(montoCentavos) || montoCentavos <= 0) {
      return res.status(400).json({ error: 'El monto del abono debe ser mayor que cero.' });
    }
    const saldoCentavos = Math.round((parseFloat(String(cpc.saldoPendiente)) || 0) * 100);
    const montoAbono = montoCentavos / 100;
    if (montoCentavos > saldoCentavos) {
      return res.status(400).json({ error: `El monto del abono supera el saldo pendiente de: ${cpc.saldoPendiente} COP.` });
    }

    const valorAnterior = cpc.toJSON();

    // 3. Crear registro de Abono
    const abono = await Abono.create({
      cajaId: caja.id,
      cuentaPorCobrarId: cpc.id,
      usuarioId,
      monto: montoAbono,
      metodo,
      observaciones: observaciones || ''
    }, { transaction });

    // 4. Actualizar saldos en la Cuenta Por Cobrar
    const nuevoTotalAbonado = (Math.round((parseFloat(String(cpc.totalAbonado)) || 0) * 100) + montoCentavos) / 100;
    const nuevoSaldoPendiente = (saldoCentavos - montoCentavos) / 100;
    const nuevoEstado = nuevoSaldoPendiente <= 0 ? 'pagada' : cpc.estado;

    await cpc.update({
      totalAbonado: nuevoTotalAbonado,
      saldoPendiente: nuevoSaldoPendiente,
      estado: nuevoEstado
    }, { transaction });

    // 5. Actualizar la Factura y la Venta si aplica
    if (factura) {
      const nuevoEstadoFactura = nuevoSaldoPendiente <= 0 ? 'pagada' : 'abono_parcial';
      await factura.update({ estado: nuevoEstadoFactura }, { transaction });

      if (factura.ventaId) {
        const venta = await Venta.findByPk(factura.ventaId, { transaction });
        if (venta) {
          const nuevoEstadoVenta = nuevoSaldoPendiente <= 0 ? 'completada' : 'credito';
          await venta.update({
            saldoPendiente: nuevoSaldoPendiente,
            estado: nuevoEstadoVenta
          }, { transaction });
        }
      }
    }

    // 6. Impactar el saldo en la Caja del Día
    if (metodo === 'efectivo') {
      await caja.update({ totalVentasEfectivo: parseFloat(String(caja.totalVentasEfectivo)) + montoAbono }, { transaction });
    } else if (metodo === 'nequi') {
      await caja.update({ totalVentasNequi: parseFloat(String(caja.totalVentasNequi)) + montoAbono }, { transaction });
    } else if (metodo === 'daviplata') {
      await caja.update({ totalVentasDaviplata: parseFloat(String(caja.totalVentasDaviplata)) + montoAbono }, { transaction });
    } else if (metodo === 'tarjeta') {
      await caja.update({ totalVentasTarjeta: parseFloat(String(caja.totalVentasTarjeta)) + montoAbono }, { transaction });
    } else if (metodo === 'transferencia') {
      await caja.update({ totalVentasTransferencia: parseFloat(String(caja.totalVentasTransferencia)) + montoAbono }, { transaction });
    } else {
      const totalesPorMetodo = { ...(caja.totalesPorMetodo || {}) };
      totalesPorMetodo[metodo] = (parseFloat(String(totalesPorMetodo[metodo])) || 0) + montoAbono;
      await caja.update({ totalesPorMetodo }, { transaction });
    }

    await transaction.commit();

    if (req.logAudit) {
      await req.logAudit({
        accion: 'UPDATE',
        modulo: 'Cartera',
        registroId: abono.id,
        valorAnterior,
        valorNuevo: cpc.toJSON()
      });
    }

    return res.status(201).json({ message: 'Abono registrado correctamente.', abono, cuentaPorCobrar: cpc });
  } catch (error) {
    if (!transactionFinished(transaction)) await transaction.rollback();
    next(error);
  } finally {
    if (!transactionFinished(transaction)) await transaction.rollback();
  }
};

export const enviarRecordatorio: Handler<Body> = async (req, res, next) => {
  try {
    const { id } = req.params;
    const config = await ConfiguracionSistema.findOne();
    if (!config?.emailActivo) {
      return res.status(400).json({ error: 'El canal de correo no está activo en configuración.' });
    }

    const cpc = await CuentaPorCobrar.findByPk(id, {
      include: [
        { model: Cliente, as: 'cliente', attributes: ['id', 'nombre', 'email'] },
        { model: Factura, as: 'factura', attributes: ['numeroFactura', 'total', 'sedeId', 'estado'] }
      ]
    });

    if (!cpc) {
      return res.status(404).json({ error: 'Cuenta por cobrar no encontrada.' });
    }
    assertSedeAccess(requireUser(req), cpc.factura?.sedeId);
    if (cpc.anuladaAt || cpc.factura?.estado === 'anulada') {
      return res.status(400).json({ error: 'Esta cuenta por cobrar fue anulada.' });
    }
    if (parseFloat(String(cpc.saldoPendiente)) <= 0) {
      return res.status(400).json({ error: 'Esta cuenta no tiene saldo pendiente.' });
    }

    await emailService.enviarRecordatorioCartera(config, cpc);
    return res.json({ message: 'Recordatorio enviado por correo.' });
  } catch (error) {
    next(error);
  }
};
