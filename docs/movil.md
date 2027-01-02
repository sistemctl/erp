# Interfaz

Cortes: teléfono < 768 px, tableta 768–991 px, escritorio ≥ 992 px. Las medidas y piezas comunes están en `assets/css/base.css`, lo móvil en `mobile.css`, el panel izquierdo del computador y los filtros en `menu.css`, e Inicio en `panel.css`. Nada se convierte solo: cada módulo declara sus piezas.

## Estilo

- Seis tamaños de letra (`--type-caption`, `small`, `body`, `title`, `page`, `display`) y tres redondeos (`--radius-sm`, `md`, `lg`). No se escriben medidas sueltas.
- La letra normal va en grosor 500. El texto secundario tiene contraste de 8:1 o más y el tenue de 6:1 o más, en todos los temas; no se usan grises sueltos, sino `--ink-secondary` y `--ink-muted`.
- Sombra (`--shadow-overlay`) solo en lo que flota: ventanas, menús y avisos. Lo demás se separa con borde o espacio.
- El azul es `--accent-color`, también para Tabler (`--tblr-primary`, `--tblr-blue`). Verde, naranja y rojo solo indican estado.
- Sin mayúsculas sostenidas ni franjas de color al borde.
- En computador, `data-plegable` en la tarjeta de filtros deja a la vista el buscador (`data-m-keep`) y pliega el resto en «Filtros». El buscador se aplica solo al dejar de escribir.
- Los estados guardados se muestran con `etiqueta()` (`utils/etiquetas.ts`), nunca en crudo ni en mayúsculas.
- En formularios, lo obligatorio va arriba y lo demás en «Más datos» (`<details>`).
- Los documentos impresos (`.cot-doc`, `.pos-receipt`, etiquetas, `@media print`) tienen sus propias medidas y no siguen estas reglas.
- Tabler, iconos, letra, Chart.js y JsBarcode se sirven desde `assets/vendor/`. Otra letra elegida en Apariencia sí viene de Google Fonts.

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

## Inicio

- `modules/dashboard-panel.ts` dibuja un solo panel para todos los anchos; `dashboard.ts` pide los datos, guarda período y sede, y abre los detalles.
- «Hoy» y «7 días» se comparan con el tramo anterior a partir de `/dashboard/graficas/ventas`; no hay cálculos nuevos en el servidor.
- Colores de la gráfica: ventas `#2563eb` (oscuro `#3b82f6`) y gastos `#ea580c`, validados para daltonismo y contraste.

## Cámara

- `cameraButton('id-del-campo', { then, continuous })` agrega el botón junto a un campo; solo se ve en teléfono y tableta. `then`: `enter`, `append` o el id del botón que consulta. Para otros casos, `openCameraScanner()` (así lo usa Venta).
- Usa el lector del navegador (Android) o `assets/vendor/zxing-wasm-3.1.9` (iPhone), que se descarga solo al abrir la cámara. Nada sale a servicios externos.
- Lee EAN, UPC, Code 128 y Code 39 dentro del recuadro. No lee QR.
- Exige HTTPS. Sin cámara o sin permiso, muestra el motivo y se puede escribir el código.
- `assets/vendor/` es la única carpeta donde `build.cjs` admite `.js`: librerías externas sin modificar, con su licencia y la versión en el nombre de la carpeta.

## Navegación

- Un solo menú, `gruposDelMenu()` en `app.ts`: uso diario primero y luego las áreas, sin repetir módulos. En el computador es el panel izquierdo; en celular y tableta se abre con `☰` y se cierra al elegir, tocar fuera o deslizar.
- El computador no tiene barra superior: acciones rápidas, búsqueda, usuario y tema están en el panel. Los grupos abiertos y el modo de solo iconos se recuerdan en el navegador (`erp.menu.grupos`, `erp.menu.compacto`).
- `BARRA_MOVIL` define los accesos de la barra inferior por rol. Quien no tiene Inicio conserva "Más".
- Cada pantalla lleva un solo título, el mismo del menú (`erpHeader({ title })`). En celular y tableta lo muestra la cabecera.
- Un botón `.btn-primary` por encabezado; los demás se ven discretos.
- Filtros desde 768 px: `.row.align-items-end` dentro de `.erp-filter-card` se acomoda en una fila con el buscador primero.

## Piezas comunes

- `utils/form-guard.ts`: doble envío, errores junto al campo, carga y Reintentar. Actúa en todos los tamaños.
- `utils/viewport.ts`: alto visible y teclado.
- `utils/mobile-ui.ts`: tipo de teclado por campo y formularios largos a pantalla completa.

## Comprobación

Con un PostgreSQL de pruebas y el backend compilado, `node audits/2026-12-26/lab.cjs` y en otra terminal:

- `verify.base-movil.cjs chromium|webkit`: todos los módulos, anchos y roles. Falla si una tabla o celda queda sin declarar.
- `flujos.cjs <carpeta> chromium|webkit`: recorridos en teléfono, sin guardar nada.
- `verify.menu.cjs chromium|webkit`: panel izquierdo, barra inferior, títulos y roles.
- `verify.panel.cjs chromium|webkit`: panel con datos simulados.
- `ventanas.cjs <carpeta> light|dark`: capturas de las ventanas principales en escritorio.
- `verify.contraste.cjs dark|light [ancho]`: textos ilegibles por color en cada pantalla.
- `verify.camara.cjs chromium|webkit`: escáner con cámara simulada.
- `shots.cjs` y `compare.cjs`: capturas y diferencia de píxeles contra otra versión (`SHOT_FRONT`).

Ejecútelos de uno en uno: juntos saturan un servidor pequeño y dan fallos falsos. La emulación no sustituye la prueba en un teléfono real.
