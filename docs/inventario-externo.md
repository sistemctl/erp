# Inventario externo (solo consulta)

Permite que una instancia del ERP consulte en vivo los productos de otra. Aparece como una pestaña más en **Inventario** para superadmin, admin, gerente de sede y cajero. No permite vender, editar ni trasladar, y no muestra costos.

Los códigos internos `29…` se generan por separado en cada instancia y **se repiten con productos distintos**. Por eso estos datos no se mezclan con el catálogo propio ni se cruzan por código.

## Instancia que comparte (StarSystem)

`docs/inventario-externo.sql` crea la vista `compartido.inventario_productos` y el usuario `inventario_lector`, que solo puede leer esa vista:

```sh
CLAVE=$(openssl rand -hex 24)
{ printf "\\set clave '%s'\n" "$CLAVE"; cat docs/inventario-externo.sql; } |
  docker exec -i startsystem-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

Guarde la clave solo en el archivo de entorno de la otra instancia, nunca en Git. Si una migración futura cambia el tipo de una columna usada por la vista, elimine la vista antes y vuelva a ejecutar el archivo.

## Instancia que consulta (Servitec Gamers)

| Variable | Ejemplo |
|---|---|
| `INVENTARIO_EXTERNO_HOST` | `startsystem-postgres` |
| `INVENTARIO_EXTERNO_PORT` | `5432` |
| `INVENTARIO_EXTERNO_DB` | `erp_techstore` |
| `INVENTARIO_EXTERNO_USER` | `inventario_lector` |
| `INVENTARIO_EXTERNO_PASS` | (secreto) |
| `INVENTARIO_EXTERNO_NOMBRE` | `StarSystem` |

Si falta host, base, usuario o clave, la función queda desactivada y la pestaña no aparece. Si la otra base no responde, la pestaña muestra un aviso y el resto del ERP sigue trabajando.

## Red

La red Docker `inventario_compartido` une solo `servitecgamers-app` y `startsystem-postgres`. Al recrear el contenedor de la aplicación hay que volver a conectarlo:

```sh
docker network connect inventario_compartido servitecgamers-app
```

## Desactivar

Quite las variables `INVENTARIO_EXTERNO_*` y recree la aplicación. Para retirar el acceso en la base que comparte:

```sql
DROP VIEW compartido.inventario_productos;
DROP SCHEMA compartido;
DROP ROLE inventario_lector;
```
