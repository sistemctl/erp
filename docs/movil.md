# Interfaz móvil

Cortes: teléfono < 768 px, tableta 768–991 px, escritorio ≥ 992 px. Lo móvil vive en `assets/css/mobile.css` y no altera el escritorio.

## Tarjetas

Cada módulo declara qué va en su tarjeta; el CSS la dibuja, sin mover nodos.

- `<table data-m-cards>` activa las tarjetas.
- Cada `<td>` de una fila de datos lleva `data-m`: `title`, `value`, `meta`, `status`, `note`, `flag`, `actions` o `hide`.
- `hide` es solo para datos que también se ven al abrir el registro.
- Los mensajes de carga, error y lista vacía usan `colspan` y no necesitan `data-m`.
- Las tablas de impresión y PDF no se declaran.

`erpActions()` agrega el botón ⋯. `utils/action-sheet.ts` abre una hoja cuyas opciones pulsan los botones originales.

## Navegación

`BARRA_MOVIL` en `app.ts` define hasta cuatro accesos por rol. "Más" muestra todos los módulos permitidos; no aparece si caben todos en la barra.

## Piezas comunes

- `utils/form-guard.ts`: doble envío, errores junto al campo, carga y Reintentar. Actúa en todos los tamaños.
- `utils/viewport.ts`: alto visible y teclado.
- `utils/mobile-ui.ts` y la sección 4 de `mobile.css`: adaptación automática anterior. Transitoria; se retira al migrar el último módulo.

## Estado de la migración

- [x] Inventario: catálogo
- [ ] Resto de los módulos

## Comprobación

Con un PostgreSQL de pruebas y el backend compilado: `node audits/2026-12-26/lab.cjs` y, en otra terminal, `node audits/2026-12-26/verify.base-movil.cjs chromium` (o `webkit`). La emulación no sustituye la prueba en un teléfono real.
