import { QueryTypes, Sequelize } from 'sequelize';
import type { InventarioExternoDTO } from '../../shared/contracts';
import { contiene } from '../utils/like';

/**
 * Consulta de SOLO LECTURA al inventario de otra instancia del ERP.
 * Lee únicamente la vista compartido.inventario_productos (docs/inventario-externo.sql) con un
 * usuario que no tiene acceso a ninguna otra tabla. Los códigos internos se repiten entre
 * instancias con productos distintos: estos datos nunca se cruzan con el catálogo propio.
 */
export interface ConfigInventarioExterno { nombre: string; host: string; port: number; database: string; user: string; password: string; }

export function leerConfigInventarioExterno(env: NodeJS.ProcessEnv = process.env): ConfigInventarioExterno | null {
  const host = (env.INVENTARIO_EXTERNO_HOST || '').trim();
  const database = (env.INVENTARIO_EXTERNO_DB || '').trim();
  const user = (env.INVENTARIO_EXTERNO_USER || '').trim();
  const password = env.INVENTARIO_EXTERNO_PASS || '';
  if (!host || !database || !user || !password) return null;
  return {
    host, database, user, password,
    port: Number(env.INVENTARIO_EXTERNO_PORT) || 5432,
    nombre: (env.INVENTARIO_EXTERNO_NOMBRE || '').trim() || 'externo'
  };
}

let conexion: { clave: string; db: Sequelize } | null = null;

/** Conexión perezosa: si la otra base está caída, este ERP arranca y trabaja con normalidad. */
function conectar(config: ConfigInventarioExterno): Sequelize {
  const clave = JSON.stringify(config);
  if (conexion?.clave === clave) return conexion.db;
  void conexion?.db.close().catch(() => {});
  const db = new Sequelize(config.database, config.user, config.password, {
    host: config.host,
    port: config.port,
    dialect: 'postgres',
    logging: false,
    pool: { max: 3, min: 0, acquire: 5000, idle: 10000 },
    retry: { max: 1 },
    dialectOptions: {
      application_name: 'inventario-externo',
      connectionTimeoutMillis: 3000,
      statement_timeout: 5000,
      query_timeout: 6000,
      options: '-c default_transaction_read_only=on'
    }
  });
  conexion = { clave, db };
  return db;
}

export async function cerrarInventarioExterno(): Promise<void> {
  const actual = conexion;
  conexion = null;
  await actual?.db.close();
}

/** Cada palabra debe aparecer en el nombre, el código o la categoría, en cualquier orden. */
export function patronesBusqueda(texto: string): string[] {
  return texto.trim().split(/\s+/).filter(Boolean).slice(0, 10).map(contiene);
}

/** Una sola sentencia: el total y la página ven los mismos datos. */
export const INVENTARIO_EXTERNO_SQL = `
WITH filtrado AS (
  SELECT id, nombre, codigo, categoria, tipo, precio_venta, unidad_medida, cantidad
  FROM compartido.inventario_productos
  WHERE concat_ws(' ', nombre, codigo, categoria) ILIKE ALL($patrones::text[])
    AND (NOT $conStock::boolean OR cantidad > 0)
), meta AS (
  SELECT count(*)::int AS total, GREATEST(ceil(count(*) / 50.0)::int, 1) AS paginas FROM filtrado
), pagina AS (
  SELECT * FROM filtrado ORDER BY nombre ASC, id ASC
  LIMIT 50 OFFSET ((SELECT LEAST($page::int, paginas) FROM meta) - 1) * 50
)
SELECT jsonb_build_object(
  'consultadoEn', statement_timestamp(),
  'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'codigo', codigo,
    'categoria', categoria, 'tipo', tipo, 'precioVenta', precio_venta::text, 'unidadMedida', unidad_medida,
    'cantidad', cantidad) ORDER BY nombre ASC, id ASC) FROM pagina), '[]'::jsonb),
  'pagination', (SELECT jsonb_build_object('page', LEAST($page::int, paginas), 'limit', 50,
    'total', total, 'totalPages', paginas) FROM meta)
) AS reporte`;

export async function consultarInventarioExterno(
  config: ConfigInventarioExterno,
  filtros: { buscar: string; conStock: boolean; page: number }
): Promise<InventarioExternoDTO> {
  const [row] = await conectar(config).query<{ reporte: Omit<InventarioExternoDTO, 'origen'> }>(INVENTARIO_EXTERNO_SQL, {
    type: QueryTypes.SELECT,
    bind: { patrones: patronesBusqueda(filtros.buscar), conStock: filtros.conStock, page: filtros.page }
  });
  return { origen: config.nombre, ...row.reporte };
}
