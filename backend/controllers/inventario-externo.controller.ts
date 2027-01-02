import type { Handler } from '../types/controller';
import type { InventarioExternoEstado } from '../../shared/contracts';
import { consultarInventarioExterno, leerConfigInventarioExterno } from '../services/inventario-externo.service';

/** Indica a la interfaz si esta instancia tiene configurado un inventario externo. */
export const getEstadoInventarioExterno: Handler = (_req, res) => {
  const config = leerConfigInventarioExterno();
  const estado: InventarioExternoEstado = { configurado: !!config, nombre: config?.nombre ?? null };
  return res.json(estado);
};

export const getInventarioExterno: Handler = async (req, res, next) => {
  try {
    const config = leerConfigInventarioExterno();
    if (!config) return res.status(404).json({ error: 'El inventario externo no está configurado.' });

    const buscar: unknown = req.query.buscar ?? '';
    if (typeof buscar !== 'string' || buscar.length > 100) {
      return res.status(400).json({ error: 'La búsqueda no es válida.' });
    }
    const page: unknown = req.query.page ?? '1';
    if (typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page)) {
      return res.status(400).json({ error: 'La página no es válida.' });
    }

    try {
      return res.json(await consultarInventarioExterno(config, {
        buscar: buscar.replaceAll('\0', ''), conStock: req.query.conStock === '1', page: Number(page)
      }));
    } catch (error) {
      // Fallo de la otra base: se informa sin detalles internos y sin afectar al resto del ERP.
      console.error('[Inventario externo]', error instanceof Error ? `${error.name}: ${error.message}` : 'Error desconocido');
      return res.status(503).json({
        error: `No hay conexión con el inventario de ${config.nombre}. Intente de nuevo en unos minutos.`,
        code: 'INVENTARIO_EXTERNO_NO_DISPONIBLE'
      });
    }
  } catch (error) { next(error); }
};
