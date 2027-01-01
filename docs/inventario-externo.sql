-- Se ejecuta en la base de la instancia que COMPARTE su inventario (ver inventario-externo.md).
-- Requiere la variable psql "clave". Se puede repetir sin riesgo; no modifica ninguna tabla.
\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA IF NOT EXISTS compartido;
REVOKE ALL ON SCHEMA compartido FROM PUBLIC;

-- Sin costos, clientes ni ventas. Existencias sumadas entre las sedes activas.
CREATE OR REPLACE VIEW compartido.inventario_productos WITH (security_barrier = true) AS
SELECT p.id, btrim(p.nombre::text) AS nombre, p."codigoBarras"::text AS codigo, c.nombre::text AS categoria,
  CASE WHEN p."esServicio" IS TRUE THEN 'servicio' WHEN p."esCombo" IS TRUE THEN 'combo' ELSE 'producto' END AS tipo,
  p."precioVenta" AS precio_venta, p."unidadMedida"::text AS unidad_medida,
  CASE WHEN p."esServicio" IS TRUE OR p."esCombo" IS TRUE THEN NULL
    ELSE COALESCE((SELECT sum(s.cantidad) FROM "StockSedes" s JOIN "Sedes" d ON d.id = s."sedeId"
      WHERE s."productoId" = p.id AND d.activa IS TRUE), 0) END AS cantidad
FROM "Productos" p LEFT JOIN "Categorias" c ON c.id = p."categoriaId"
WHERE p.activo IS TRUE;

SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inventario_lector') AS crear \gset
\if :crear
CREATE ROLE inventario_lector;
\endif
ALTER ROLE inventario_lector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  NOINHERIT CONNECTION LIMIT 6 PASSWORD :'clave';
ALTER ROLE inventario_lector SET default_transaction_read_only = on;
ALTER ROLE inventario_lector SET statement_timeout = '5s';
GRANT USAGE ON SCHEMA compartido TO inventario_lector;
GRANT SELECT ON compartido.inventario_productos TO inventario_lector;
COMMIT;
