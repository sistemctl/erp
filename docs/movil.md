# Interfaz móvil

Cortes: teléfono < 768 px, tableta 768–991 px, escritorio ≥ 992 px. Lo móvil vive en `assets/css/mobile.css` y no altera el escritorio. Nada se convierte solo: cada módulo declara sus piezas.

## Tarjetas

- `<table data-m-cards>` activa las tarjetas. `<table data-m-scroll>` es para comparar cifras: se desplaza con la primera columna fija.
- Cada `<td>` de una fila de datos lleva `data-m`:

| Valor | Uso |
|---|---|
| `title`, `value` | Primera línea: nombre y cifra principal |
| `meta`, `status` | Segunda línea |
| `note`, `flag` | Tercera línea |
| `detail` | Dato secundario; se despliega al tocar la tarjeta |
| `field` | Control editable, a todo el ancho |
| `lead` | Casilla junto al título |
| `actions` | Botones de la fila |
| `hide` | Solo para datos que también se ven al abrir el registro |

- `data-m-label="Vence"` antepone un rótulo.
- Los mensajes de carga, error y lista vacía usan `colspan` y no necesitan `data-m`. Las tablas de impresión y PDF no se declaran.
- Tocar una tarjeta abre su acción de consulta (`erpAction('view')` o `data-m-open`).

## Acciones y filtros

- `erpActions()` y `erpHeader()` agregan el botón ⋯. `utils/action-sheet.ts` abre una hoja cuyas opciones pulsan los botones originales. En el encabezado queda visible solo `.btn-primary`.
- Filtros: `.erp-filter-card` o `data-m-filter` como contenedor, un botón `data-m-filters` y `data-m-keep` en lo que siempre se ve (la búsqueda). Ver `utils/filter-panel.ts`.
- `focusOnDesktop()` evita abrir el teclado sin que la persona lo pida.

## Navegación

`BARRA_MOVIL` en `app.ts` define hasta cuatro accesos por rol. "Más" muestra todos los módulos permitidos; no aparece si caben todos en la barra.

## Piezas comunes

- `utils/form-guard.ts`: doble envío, errores junto al campo, carga y Reintentar. Actúa en todos los tamaños.
- `utils/viewport.ts`: alto visible y teclado.
- `utils/mobile-ui.ts`: tipo de teclado por campo y formularios largos a pantalla completa.

## Comprobación

Con un PostgreSQL de pruebas y el backend compilado, `node audits/2026-12-26/lab.cjs` y en otra terminal:

- `verify.base-movil.cjs chromium|webkit`: todos los módulos, anchos y roles. Falla si una tabla o celda queda sin declarar.
- `flujos.cjs <carpeta> chromium|webkit`: recorridos en teléfono, sin guardar nada.
- `shots.cjs` y `compare.cjs`: capturas y diferencia de píxeles contra otra versión (`SHOT_FRONT`).

Ejecútelos de uno en uno: juntos saturan un servidor pequeño y dan fallos falsos. La emulación no sustituye la prueba en un teléfono real.
