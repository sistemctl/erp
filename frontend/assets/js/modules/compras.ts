import { cameraButton } from '../utils/camera-scanner.js';
import { apiRequired } from '../utils/api-required.js';
import type { ProductoDTO, ProveedorDTO, SedeDTO } from '../../../../shared/contracts.js';
import type { PagoCompraColumns } from '../types/model-columns.js';
import type { CompraDTO, CompraCart, RecepcionCompra, DevolucionCompra } from '../types/purchases.js';
import { eventField, eventElement, requireSelector, requireField } from '../utils/dom.js';
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { erpAction, erpActions } from '../utils/action-buttons.js';
import { erpHeader } from '../utils/module-shell.js';
import { initBarcodeScanner, destroyBarcodeScanner } from '../utils/barcode.js';
import { showToast } from '../utils/toast.js';
import { mountRolloCalculator } from '../utils/compra-rollo.js';
import { normalizeCompraUnidad, moneyCents } from '../utils/compra-unidad.js';
import { labelUnidadMedida } from '../utils/unidad-medida.js';
import { escapeHtml } from '../utils/html.js';

let comprasKeydownHandler: ((event: KeyboardEvent) => void) | null = null;

export async function initCompras(container: HTMLElement) {
  destroyBarcodeScanner();
  const usuario = requireUsuario();
  const isAdminOrContador = ['admin', 'superadmin', 'contador'].includes(usuario.rol);
  const isAdminOrGerente = ['admin', 'superadmin', 'gerente_sede'].includes(usuario.rol);

  let compras: CompraDTO[] = [];
  let proveedores: ProveedorDTO[] = [];
  let productos: ProductoDTO[] = [];
  let sedes: SedeDTO[] = [];
  let cartItems: CompraCart[] = []; // Carro para crear orden de compra

  async function loadInitialData() {
    try {
      compras = await apiRequired<CompraDTO[]>('/compras');
      proveedores = await apiRequired<ProveedorDTO[]>('/proveedores');
      productos = await apiRequired<ProductoDTO[]>('/productos').then(prods => prods.filter(p => p.activo !== false && !p.esCombo));
      sedes = await apiRequired<SedeDTO[]>('/config/sedes').catch(() => []);
    } catch (e) {
      console.error('Error al precargar datos de compras:', e);
    }
  }

  await loadInitialData();

  const defaultSedeId = usuario.sedeId || (sedes[0]?.id || '');

  const formatter = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

  const FUENTE_FONDOS_LABELS: Record<string,string> = {
    caja_efectivo: 'Caja (efectivo)',
    efectivo_externo: 'Dinero externo',
    transferencia_empresa: 'Transferencia empresa',
    otro: 'Otro'
  };

  function badgeOrigen(fuente: string, monto: number | null = null, extraTitle = '') {
    const label = FUENTE_FONDOS_LABELS[fuente] || fuente;
    const title = monto != null
      ? `${label} — ${formatter.format(Number(monto))}${extraTitle ? ` · ${extraTitle}` : ''}`
      : label;
    return `<span class="compras-origen-badge compras-origen-badge--${fuente}" title="${title}">${escapeHtml(label)}</span>`;
  }

  function renderOrigenPagoCell(pagos: (PagoCompraColumns & {usuario?: {nombre: string} | null})[] | undefined, estadoPago: string) {
    if (!pagos || pagos.length === 0) {
      if (estadoPago === 'pagado' || estadoPago === 'abono_parcial') {
        return '<span class="compras-sin-detalle" title="Pago anterior al registro de origen">Sin detalle</span>';
      }
      return '<span class="compras-sin-detalle">Sin pagos</span>';
    }
    return `<div class="compras-origen-stack">${pagos.map((p) => {
      const extra = [p.pagadoPor, p.referencia].filter(Boolean).join(' · ');
      return badgeOrigen(p.fuenteFondos, parseFloat(p.monto), extra);
    }).join('')}</div>`;
  }

  const ORIGEN_LEYENDA = [
    { key: 'caja_efectivo', desc: 'Efectivo del turno en caja' },
    { key: 'transferencia_empresa', desc: 'Cuenta bancaria de la empresa' },
    { key: 'efectivo_externo', desc: 'Tercero, socio o caja menor' },
    { key: 'otro', desc: 'Otro medio no clasificado' }
  ];

  function renderOrigenLeyendaHtml() {
    return ORIGEN_LEYENDA.map((o) => `
      <span class="compras-origen-key compras-origen-key--${o.key}" title="${o.desc}">
        <span class="compras-origen-key__dot" aria-hidden="true"></span>
        <span class="compras-origen-key__label">${FUENTE_FONDOS_LABELS[o.key]}</span>
        <span class="compras-origen-key__desc">— ${o.desc}</span>
      </span>
    `).join('');
  }

  function renderHistorialPagosHtml(pagos: (PagoCompraColumns & {usuario?: {nombre: string} | null})[] | undefined) {
    if (!pagos || pagos.length === 0) {
      return `<p class="text-secondary small mb-0">Aún no hay pagos registrados para esta orden.</p>`;
    }
    return `
      <div class="table-responsive compras-pagos-table">
        <table data-m-cards class="table table-sm compras-table mb-0">
          <thead>
            <tr>
              <th>Fecha</th>
              <th class="text-end">Monto</th>
              <th>Origen del dinero</th>
              <th>Pagado por</th>
              <th>Referencia</th>
              <th>Registró</th>
            </tr>
          </thead>
          <tbody>
            ${pagos.map((p) => `
              <tr>
                <td data-m="meta" class="text-nowrap">${new Date(p.createdAt).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td data-m="value" class="text-end fw-bold text-danger">${formatter.format(Number(p.monto))}</td>
                <td data-m="title">${badgeOrigen(p.fuenteFondos)}</td>
                <td data-m="note" data-m-label="Pagó" class="small">${p.pagadoPor || '—'}</td>
                <td data-m="detail" data-m-label="Referencia" class="small text-secondary">${escapeHtml(p.referencia || '—')}</td>
                <td data-m="detail" data-m-label="Registró" class="small">${escapeHtml(p.usuario ? p.usuario.nombre : '—')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="container-xl erp-module compras-module">
      ${erpHeader({
        eyebrow: 'Abastecimiento',
        title: 'Compras e inventario entrante',
        subtitle: 'Órdenes de compra, recepción de mercancía y cuentas por pagar'
      })}

      <div class="card compras-shell mb-3 d-print-none">
        <div class="card-header compras-tabs-head bg-transparent border-bottom">
          <ul class="nav nav-tabs card-header-tabs compras-tabs" data-bs-toggle="tabs" role="tablist">
            <li class="nav-item" role="presentation">
              <a href="#tab-ordenes-compra" class="nav-link active" data-bs-toggle="tab" aria-selected="true" role="tab">
                <i class="ti ti-receipt me-1"></i> Historial de Órdenes
              </a>
            </li>
            ${isAdminOrContador ? `
              <li class="nav-item" role="presentation">
                <a href="#tab-nueva-oc" class="nav-link" data-bs-toggle="tab" aria-selected="false" role="tab" tabindex="-1">
                  <i class="ti ti-plus me-1"></i> Nueva Orden (OC)
                </a>
              </li>
            ` : ''}
            <li class="nav-item" role="presentation">
              <a href="#tab-cuentas-pagar" class="nav-link" data-bs-toggle="tab" aria-selected="false" role="tab" tabindex="-1">
                <i class="ti ti-wallet me-1"></i> Cuentas por Pagar (CPP)
              </a>
            </li>
          </ul>
        </div>
        <div class="card-body">
          <div class="tab-content">
            <!-- TAB 1: HISTORIAL DE ÓRDENES -->
            <div class="tab-pane active show" id="tab-ordenes-compra" role="tabpanel">
              <div class="compras-oc-layout">
                <div id="compras-oc-summary" class="compras-summary-grid"></div>

                <div class="compras-table-panel">
                  <div class="compras-table-panel__head">
                    <h3 class="compras-table-panel__title">Órdenes de compra</h3>
                    <span class="compras-table-panel__count" id="compras-oc-count"></span>
                  </div>
                  <div class="compras-oc-filtros d-print-none" data-m-filter role="search" aria-label="Filtrar órdenes de compra"><button type="button" class="m-filters" data-m-filters aria-expanded="false"><i class="ti ti-adjustments-horizontal" aria-hidden="true"></i><span>Filtros</span></button>
                    <div data-m-keep class="compras-oc-filtros__field compras-oc-filtros__field--grow">
                      <label class="form-label mb-1" for="oc-filtro-q">Buscar</label>
                      <input type="search" id="oc-filtro-q" class="form-control form-control-sm" placeholder="No. de orden o proveedor" autocomplete="off">
                    </div>
                    <div class="compras-oc-filtros__field">
                      <label class="form-label mb-1" for="oc-filtro-estado">Mercancía</label>
                      <select id="oc-filtro-estado" class="form-select form-select-sm">
                        <option value="">Todas</option>
                        <option value="pendiente">Pendiente</option>
                        <option value="parcial">Parcial</option>
                        <option value="recibida">Recibida</option>
                        <option value="cancelada">Cancelada</option>
                      </select>
                    </div>
                    <div class="compras-oc-filtros__field">
                      <label class="form-label mb-1" for="oc-filtro-pago">Pago</label>
                      <select id="oc-filtro-pago" class="form-select form-select-sm">
                        <option value="">Todos</option>
                        <option value="pendiente">Por pagar</option>
                        <option value="abono_parcial">Abono parcial</option>
                        <option value="pagado">Pagado</option>
                      </select>
                    </div>
                    <div class="compras-oc-filtros__field">
                      <label class="form-label mb-1" for="oc-filtro-desde">Desde</label>
                      <input type="date" id="oc-filtro-desde" class="form-control form-control-sm">
                    </div>
                    <div class="compras-oc-filtros__field">
                      <label class="form-label mb-1" for="oc-filtro-hasta">Hasta</label>
                      <input type="date" id="oc-filtro-hasta" class="form-control form-control-sm">
                    </div>
                    <div class="compras-oc-filtros__field">
                      <button type="button" id="oc-filtro-limpiar" class="btn btn-sm btn-outline-secondary">
                        <i class="ti ti-filter-off me-1"></i> Limpiar
                      </button>
                    </div>
                  </div>
                  <div class="compras-table-scroll">
                    <table data-m-cards class="table compras-table mb-0">
                      <thead>
                        <tr>
                          <th>Orden</th>
                          <th>Fecha</th>
                          <th>Proveedor</th>
                          <th>Sede</th>
                          <th class="text-end">Total</th>
                          <th>Estado</th>
                          <th>Origen del pago</th>
                          <th class="text-end compras-th-actions">Acciones</th>
                        </tr>
                      </thead>
                      <tbody id="compras-table-body"></tbody>
                    </table>
                  </div>
                  <div class="compras-origen-foot d-print-none" aria-label="Leyenda de origen del dinero">
                    <span class="compras-origen-foot__title">Origen del pago:</span>
                    ${renderOrigenLeyendaHtml()}
                  </div>
                </div>
              </div>
            </div>

            <!-- TAB 2: NUEVA ORDEN (OC) -->
            ${isAdminOrContador ? `
              <div class="tab-pane" id="tab-nueva-oc" role="tabpanel">
                <form id="form-nueva-oc" class="oc-form">
                  <header class="oc-form__header">
                    <p class="oc-form__eyebrow">Orden de compra</p>
                    <h3 class="oc-form__title">Nueva orden</h3>
                    <p class="oc-form__lede">Proveedor, productos y emitir. El stock entra al <strong>recibir</strong> la mercancía.</p>
                  </header>

                  <section class="oc-section" aria-labelledby="oc-sec-proveedor">
                    <header class="oc-section__head">
                      <span class="oc-section__mark" aria-hidden="true">01</span>
                      <div>
                        <h4 id="oc-sec-proveedor" class="oc-section__title">Proveedor y destino</h4>
                        <p class="oc-section__hint">Proveedor, sede y fecha de llegada.</p>
                      </div>
                    </header>
                    <div class="oc-field-grid">
                      <div class="oc-field">
                        <label class="form-label required" for="btn-buscar-proveedor-oc">Proveedor</label>
                        <input type="hidden" id="oc-proveedor" value="">
                        <button type="button" id="btn-buscar-proveedor-oc" class="btn btn-outline-secondary w-100 text-start d-flex align-items-center justify-content-between"><span id="oc-proveedor-nombre">Seleccionar proveedor</span><i class="ti ti-search"></i></button>
                      </div>
                      <div class="oc-field">
                        <label class="form-label required" for="oc-sede">Sede destino</label>
                        <select id="oc-sede" class="form-select" required>
                          ${sedes.length === 0 ? '<option value="">Sin sedes configuradas</option>' : sedes.map(s => `<option value="${s.id}" ${s.id === defaultSedeId ? 'selected' : ''}>${escapeHtml(s.nombre)}</option>`).join('')}
                        </select>
                      </div>
                      <div class="oc-field">
                        <label class="form-label" for="oc-fecha-esperada">Fecha esperada</label>
                        <input type="date" id="oc-fecha-esperada" class="form-control">
                      </div>
                      <div class="oc-field">
                        <label class="form-label" for="oc-observaciones">Observaciones</label>
                        <input type="text" id="oc-observaciones" class="form-control" placeholder="Pedido urgente, referencia factura…">
                      </div>
                    </div>
                  </section>

                  <section class="oc-section" aria-labelledby="oc-sec-productos">
                    <header class="oc-section__head">
                      <span class="oc-section__mark" aria-hidden="true">02</span>
                      <div>
                        <h4 id="oc-sec-productos" class="oc-section__title">Productos</h4>
                        <p class="oc-section__hint">F2 para escanear, o busque y agregue.</p>
                      </div>
                    </header>

                    <div class="oc-add-panel">
                      <div class="oc-field oc-add-panel__scan">
                        <label class="form-label d-flex align-items-center gap-2" for="oc-scan">
                          <span>Escanear código</span>
                          <kbd class="small px-1 py-0" title="Atajo de teclado">F2</kbd>
                        </label>
                        <div class="input-group">
                          <span class="input-group-text"><i class="ti ti-barcode" aria-hidden="true"></i></span>
                          <input type="text" id="oc-scan" class="form-control" placeholder="Apunte el lector y escanee…" autocomplete="off" spellcheck="false" inputmode="none">
                        </div>${cameraButton('oc-scan', { then: 'enter' })}
                      </div>

                      <div class="oc-add-panel__compose">
                        <div class="oc-field oc-field--picker">
                          <label class="form-label" for="btn-oc-buscar-producto">Producto</label>
                          <div class="oc-product-picker" id="oc-product-picker">
                            <input type="hidden" id="oc-producto-select" value="" autocomplete="off">
                            <div class="oc-product-picker__control input-group">
                              <span class="input-group-text" aria-hidden="true"><i class="ti ti-package"></i></span>
                              <input
                                type="text"
                                id="oc-producto-display"
                                class="form-control"
                                placeholder="Ningún producto seleccionado"
                                readonly
                                tabindex="-1"
                              >
                              <button type="button" class="btn btn-outline-primary" id="btn-oc-buscar-producto" title="Buscar producto">
                                <i class="ti ti-search me-1" aria-hidden="true"></i>Buscar
                              </button>
                              <button type="button" class="btn btn-outline-secondary oc-product-picker__clear" id="oc-producto-clear" title="Limpiar" aria-label="Limpiar producto" hidden>
                                <i class="ti ti-x" aria-hidden="true"></i>
                              </button>
                            </div>
                          </div>
                        </div>
                        <div class="oc-field oc-field--cost">
                          <label class="form-label" for="oc-producto-costo">Costo</label>
                          <div class="input-group">
                            <span class="input-group-text">$</span>
                            <input type="number" id="oc-producto-costo" class="form-control" placeholder="0" min="0" step="0.01" inputmode="decimal">
                          </div>
                        </div>
                        <div class="oc-field oc-field--qty">
                          <label class="form-label" for="oc-producto-cantidad">Cant.</label>
                          <input type="number" id="oc-producto-cantidad" class="form-control" value="1" min="1" inputmode="numeric">
                        </div>
                        <div class="oc-field oc-field--action">
                          <button type="button" id="btn-add-item-oc" class="btn btn-primary">
                            <i class="ti ti-plus" aria-hidden="true"></i>
                            <span>Agregar</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div class="oc-cart">
                      <h5 class="oc-cart__title">Artículos de la orden</h5>
                      <div class="table-responsive">
                        <table data-m-cards class="table table-vcenter oc-cart-table mb-0">
                          <thead>
                            <tr>
                              <th>Producto</th>
                              <th class="text-center" style="width: 110px;">Cantidad</th>
                              <th class="text-end" style="width: 150px;">Costo unit.</th>
                              <th class="text-end" style="width: 140px;">Total</th>
                              <th style="width: 48px;"></th>
                            </tr>
                          </thead>
                          <tbody id="oc-items-body">
                            <tr><td colspan="5" class="text-center text-secondary py-2">El carrito está vacío. Agregue productos arriba.</td></tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </section>

                  <footer class="oc-form__footer">
                    <div class="oc-form__total">
                      <span class="oc-form__total-label">Total orden</span>
                      <strong id="oc-cart-total" class="oc-form__total-value">$ 0</strong>
                    </div>
                    <button type="submit" class="btn btn-primary oc-form__submit">
                      <i class="ti ti-clipboard-check me-1" aria-hidden="true"></i>Emitir orden de compra
                    </button>
                  </footer>
                </form>
              </div>
            ` : ''}

            <!-- TAB 3: CUENTAS POR PAGAR (CPP) -->
            <div class="tab-pane" id="tab-cuentas-pagar" role="tabpanel">
              <div class="compras-table-panel">
                <div class="compras-table-panel__head">
                  <h3 class="compras-table-panel__title">Cuentas por pagar</h3>
                  <span class="compras-table-panel__count" id="cpp-count"></span>
                </div>
                <div class="compras-oc-filtros d-print-none" role="search" aria-label="Filtrar cuentas por pagar">
                    <div class="compras-oc-filtros__field compras-oc-filtros__field--wide">
                      <label class="form-label mb-1" for="cpp-filtro-mora">Antigüedad</label>
                      <select id="cpp-filtro-mora" class="form-select form-select-sm">
                        <option value="">Todas las CPP</option>
                        <option value="al_dia">Al día</option>
                        <option value="0-30">Vencida 0-30 días</option>
                        <option value="30-60">Vencida 30-60 días</option>
                        <option value="60-90">Vencida 60-90 días</option>
                        <option value="+90">Vencida +90 días</option>
                      </select>
                    </div>
                </div>
                <div class="compras-table-scroll">
                <table data-m-cards class="table compras-table mb-0">
                  <thead>
                    <tr>
                      <th>Factura / OC No.</th>
                      <th>Proveedor</th>
                      <th>Fecha Vencimiento</th>
                      <th class="text-center">Días</th>
                      <th class="text-end">Total Factura</th>
                      <th class="text-end">Saldo Pendiente</th>
                      <th class="text-center">Estado Pago</th>
                      <th class="text-end">Acciones</th>
                    </tr>
                  </thead>
                  <tbody id="cpp-table-body">
                    <!-- Dinámico -->
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Modal Buscar producto (Nueva OC) -->
    <div class="modal modal-blur fade" id="modal-oc-producto" tabindex="-1" role="dialog" aria-labelledby="modal-oc-producto-title" aria-hidden="true">
      <div class="modal-dialog modal-xl modal-dialog-centered" role="document">
        <div class="modal-content oc-product-modal">
          <div class="modal-header oc-product-modal__header">
            <div>
              <h5 class="modal-title" id="modal-oc-producto-title">Buscar producto</h5>
              <p class="oc-product-modal__lede mb-0">Busque → fije costo → agregue. El modal sigue abierto para cargar varios.</p>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
          </div>
          <div class="modal-body oc-product-modal__body p-0">
            <aside class="oc-product-modal__cats" aria-label="Categorías">
              <p class="oc-product-modal__rail-label">Categorías</p>
              <div id="oc-producto-chips" class="oc-product-modal__cat-list" role="list"></div>
            </aside>
            <div class="oc-product-modal__main">
              <div class="oc-product-modal__search input-group">
                <span class="input-group-text"><i class="ti ti-search" aria-hidden="true"></i></span>
                <input
                  type="search"
                  id="oc-producto-search"
                  class="form-control"
                  placeholder="Nombre o código…"
                  autocomplete="off"
                  spellcheck="false"
                >
              </div>
              <div id="oc-producto-list" class="oc-product-modal__list" role="listbox"></div>
            </div>
            <aside class="oc-product-modal__added" aria-label="Productos en esta orden">
              <div class="oc-product-modal__ticket-head">
                <p class="oc-product-modal__rail-label mb-0">En esta orden</p>
                <span class="oc-product-modal__ticket-hint" id="oc-modal-ticket-hint">Vacía</span>
              </div>
              <div class="oc-product-modal__compose" id="oc-modal-compose" hidden>
                <div class="oc-product-modal__compose-head">
                  <div class="oc-product-modal__compose-name">
                    <span class="oc-product-modal__compose-label">Para agregar</span>
                    <strong id="oc-modal-prod-name">—</strong>
                  </div>
                  <button type="button" class="btn btn-ghost-secondary btn-icon btn-sm oc-product-modal__compose-cancel" id="oc-modal-compose-cancel" aria-label="Cancelar selección" title="Cancelar">
                    <i class="ti ti-x" aria-hidden="true"></i>
                  </button>
                </div>
                <div class="oc-product-modal__compose-fields">
                  <div class="oc-field oc-field--cost">
                    <label class="form-label" for="oc-modal-costo">Costo</label>
                    <div class="input-group">
                      <span class="input-group-text">$</span>
                      <input type="number" id="oc-modal-costo" class="form-control" placeholder="0" min="0" step="0.01" inputmode="decimal">
                    </div>
                  </div>
                  <div class="oc-field oc-field--qty">
                    <label class="form-label" for="oc-modal-cant">Cant.</label>
                    <input type="number" id="oc-modal-cant" class="form-control" value="1" min="1" inputmode="numeric">
                  </div>
                  <div class="oc-field oc-field--action">
                    <button type="button" id="oc-modal-add" class="btn btn-primary">
                      <i class="ti ti-plus" aria-hidden="true"></i>
                      <span>Agregar</span>
                    </button>
                  </div>
                </div>
              </div>
              <div id="oc-modal-cart-list" class="oc-product-modal__added-list"></div>
            </aside>
          </div>
          <div class="modal-footer oc-product-modal__footer">
            <div class="oc-product-modal__cart-summary" id="oc-modal-cart-summary" aria-live="polite">
              0 en la orden · $ 0
            </div>
            <button type="button" class="btn btn-primary" data-bs-dismiss="modal" id="oc-modal-listo">Listo</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Modal Recepción de Mercancías -->
    <div class="modal modal-blur fade" id="modal-recibir-mercancia" tabindex="-1" role="dialog" aria-hidden="true">
      <div class="modal-dialog modal-xl modal-dialog-centered" role="document">
        <div class="modal-content" id="recibir-mercancia-content">
          <!-- Dinámico -->
        </div>
      </div>
    </div>

    <!-- Modal Devolución de Mercancías -->
    <div class="modal modal-blur fade" id="modal-devolver-mercancia" tabindex="-1" role="dialog" aria-hidden="true">
      <div class="modal-dialog modal-xl modal-dialog-centered" role="document">
        <div class="modal-content" id="devolver-mercancia-content">
          <!-- Dinámico -->
        </div>
      </div>
    </div>

    <!-- Modal Ver Detalle Compra -->
    <div class="modal modal-blur fade" id="modal-ver-compra" tabindex="-1" role="dialog" aria-hidden="true">
      <div class="modal-dialog modal-lg modal-dialog-centered" role="document">
        <div class="modal-content" id="ver-compra-content">
          <!-- Dinámico -->
        </div>
      </div>
    </div>

    <!-- Modal Registrar Pago Cuenta -->
    <div class="modal modal-blur fade" id="modal-pagar-cuenta" tabindex="-1" role="dialog" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered" role="document">
        <div class="modal-content">
          <form id="form-pagar-cuenta">
            <input type="hidden" id="pago-compra-id">
            <div class="modal-header">
              <h5 class="modal-title">Registrar Abono a Proveedor</h5>
              <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body">
              <div class="mb-3">
                <label class="form-label">Proveedor</label>
                <input type="text" id="pago-prov-nombre" class="form-control-plaintext fw-bold" readonly>
              </div>
              <div class="row">
                <div class="col-6 mb-3">
                  <label class="form-label">Total Compra</label>
                  <input type="text" id="pago-total-compra" class="form-control-plaintext" readonly>
                </div>
                <div class="col-6 mb-3">
                  <label class="form-label">Saldo Pendiente</label>
                  <input type="text" id="pago-saldo-actual" class="form-control-plaintext text-danger" readonly>
                </div>
              </div>
              <div class="mb-3">
                <label class="form-label required">Monto del Pago / Abono ($ COP)</label>
                <input type="number" id="pago-monto-input" class="form-control" required min="0.01" step="0.01" inputmode="decimal">
              </div>
              <div class="mb-3">
                <label class="form-label required">Origen del dinero</label>
                <select id="pago-fuente-fondos" class="form-select" required>
                  <option value="caja_efectivo">Caja — efectivo del turno</option>
                  <option value="efectivo_externo">Dinero externo / tercero</option>
                  <option value="transferencia_empresa" selected>Transferencia de la empresa</option>
                  <option value="otro">Otro</option>
                </select>
                <div id="pago-hint-caja" class="form-hint text-secondary small d-none">Se descontará de la caja abierta en esta sede.</div>
                <div id="pago-hint-externo" class="form-hint text-secondary small">No afecta el efectivo del turno en caja.</div>
              </div>
              <div class="mb-3" id="pago-pagado-por-wrap">
                <label class="form-label">Pagado por / responsable</label>
                <input type="text" id="pago-pagado-por" class="form-control" placeholder="Ej: César, socio, caja menor empresa…">
              </div>
              <div class="mb-3">
                <label class="form-label">Referencia (opcional)</label>
                <input type="text" id="pago-referencia" class="form-control" placeholder="Ej: Transferencia Bancolombia ref. 12345">
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-link link-secondary" data-bs-dismiss="modal">Cancelar</button>
              <button type="submit" class="btn btn-primary ms-auto">Registrar Pago</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;

  document.getElementById('modal-buscar-proveedor-oc')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="modal modal-blur fade" id="modal-buscar-proveedor-oc" tabindex="-1"><div class="modal-dialog modal-dialog-centered modal-dialog-scrollable pos-client-search-dialog"><div class="modal-content pos-client-search-modal"><div class="modal-header pos-client-search-header"><div class="d-flex align-items-center gap-2"><span class="avatar avatar-sm bg-primary-lt text-primary"><i class="ti ti-building-store"></i></span><div><h5 class="modal-title">Buscar proveedor</h5><div class="text-secondary small">Selecciona el proveedor de esta orden</div></div></div><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body pos-client-search-body"><div class="input-icon"><span class="input-icon-addon"><i class="ti ti-search"></i></span><input type="search" id="oc-proveedor-busqueda" class="form-control form-control-lg" placeholder="Nombre, NIT o teléfono"></div><div class="d-flex justify-content-between mt-4 mb-2"><span class="text-secondary small fw-semibold text-uppercase">Resultados</span><span id="oc-proveedores-contador" class="text-secondary small"></span></div><div id="oc-proveedores-resultados" class="pos-client-results"></div></div></div></div></div>`);

  const tbodyCompras = requireElement('compras-table-body', HTMLTableSectionElement);
  const tbodyCpp = requireElement('cpp-table-body', HTMLTableSectionElement);
  const modalRecibir = new bootstrap.Modal(requireElement('modal-recibir-mercancia', HTMLDivElement));
  const modalDevolver = new bootstrap.Modal(requireElement('modal-devolver-mercancia', HTMLDivElement));
  const modalVer = new bootstrap.Modal(requireElement('modal-ver-compra', HTMLDivElement));
  const modalPagar = new bootstrap.Modal(requireElement('modal-pagar-cuenta', HTMLDivElement));
  const modalBuscarProveedor = new bootstrap.Modal(requireElement('modal-buscar-proveedor-oc', HTMLDivElement));

  const proveedorInput = requireElement('oc-proveedor', HTMLInputElement);
  if (proveedorInput) {
    const renderProveedores = (query = '') => {
      const term = query.trim().toLowerCase();
      const results = proveedores.filter((p) => !term || `${p.nombre || ''} ${p.nit || ''} ${p.telefono || ''}`.toLowerCase().includes(term)).slice(0, 50);
      requireElement('oc-proveedores-contador', HTMLSpanElement).textContent = String(`${results.length} ${results.length === 1 ? 'proveedor' : 'proveedores'}`);
      const list = requireElement('oc-proveedores-resultados', HTMLDivElement);
      list.innerHTML = results.map((p) => `<button type="button" class="checkout-cliente-opcion oc-proveedor-opcion" data-id="${p.id}"><span class="avatar avatar-sm checkout-cliente-avatar">${(p.nombre || '?').trim().charAt(0).toUpperCase()}</span><span class="checkout-cliente-info"><span class="checkout-cliente-titulo">${escapeHtml(p.nombre || 'Sin nombre')}</span><span class="checkout-cliente-meta"><i class="ti ti-id-badge"></i>${p.nit || 'Sin NIT'}</span></span><i class="ti ti-chevron-right checkout-cliente-arrow"></i></button>`).join('') || '<div class="pos-client-empty"><i class="ti ti-building-off"></i><span>No se encontraron proveedores.</span></div>';
      list.querySelectorAll<HTMLElement>('.oc-proveedor-opcion').forEach((btn) => btn.addEventListener('click', () => {
        const proveedor = proveedores.find((p) => String(p.id) === btn.dataset.id);
        proveedorInput.value = String(proveedor?.id || '');
        requireElement('oc-proveedor-nombre', HTMLSpanElement).textContent = String(proveedor?.nombre || 'Seleccionar proveedor');
        modalBuscarProveedor.hide();
      }));
    };
    requireElement('btn-buscar-proveedor-oc', HTMLButtonElement).addEventListener('click', async () => {
      try { proveedores = await apiRequired<ProveedorDTO[]>('/proveedores'); }
      catch (error) { showToast('No se pudieron actualizar los proveedores', errorMessage(error), 'error'); return; }
      if (!container.isConnected || window.location.hash.split('?')[0] !== '#/compras') return;
      const input = requireElement('oc-proveedor-busqueda', HTMLInputElement); input.value = String(''); renderProveedores(); modalBuscarProveedor.show(); setTimeout(() => input.focus(), 150);
    });
    requireElement('oc-proveedor-busqueda', HTMLInputElement).addEventListener('input', (event) => renderProveedores(eventField(event).value));
  }

  function estadoMercPill(estado: string) {
    const map: Record<string,string> = {
      pendiente: 'compras-pill--warn',
      recibida: 'compras-pill--ok',
      parcial: 'compras-pill--info',
      cancelada: 'compras-pill--muted'
    };
    const labels: Record<string,string> = { pendiente: 'Merc. pendiente', recibida: 'Recibida', parcial: 'Parcial', cancelada: 'Cancelada' };
    return `<span class="compras-pill ${map[estado] || 'compras-pill--muted'}">${labels[estado] || estado}</span>`;
  }

  function estadoPagoPill(estadoPago: string) {
    const map: Record<string,string> = {
      pagado: 'compras-pill--ok',
      abono_parcial: 'compras-pill--warn',
      pendiente: 'compras-pill--danger'
    };
    const labels: Record<string,string> = { pagado: 'Pagado', abono_parcial: 'Abono parcial', pendiente: 'Por pagar' };
    return `<span class="compras-pill ${map[estadoPago] || 'compras-pill--muted'}">${labels[estadoPago] || estadoPago}</span>`;
  }

  function ocFiltroValue(id: string) {
    return document.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.value.trim() || '';
  }

  function fechaLocalIso(value: string) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function hayFiltrosOc() {
    return ['oc-filtro-q', 'oc-filtro-estado', 'oc-filtro-pago', 'oc-filtro-desde', 'oc-filtro-hasta'].some((id) => ocFiltroValue(id) !== '');
  }

  function getComprasFiltradas() {
    const q = normalizeOcSearch(ocFiltroValue('oc-filtro-q'));
    const estado = ocFiltroValue('oc-filtro-estado');
    const pago = ocFiltroValue('oc-filtro-pago');
    const desde = ocFiltroValue('oc-filtro-desde');
    const hasta = ocFiltroValue('oc-filtro-hasta');
    const tokens = q.split(/\s+/).filter(Boolean);

    return compras.filter((c) => {
      if (estado && c.estado !== estado) return false;
      if (pago && c.estadoPago !== pago) return false;
      if (desde || hasta) {
        const fecha = fechaLocalIso(c.createdAt);
        if (desde && fecha < desde) return false;
        if (hasta && fecha > hasta) return false;
      }
      if (tokens.length) {
        const shortId = c.id.split('-')[0];
        const haystack = normalizeOcSearch(`oc-${shortId} ${shortId} ${c.proveedor?.nombre || ''} ${c.sede?.nombre || ''}`);
        if (!tokens.every((t) => haystack.includes(t))) return false;
      }
      return true;
    });
  }

  function renderComprasSummary(lista: typeof compras) {
    const summaryEl = requireElement('compras-oc-summary', HTMLDivElement);
    const countEl = requireElement('compras-oc-count', HTMLSpanElement);
    if (!summaryEl) return;

    const porFuente = { caja_efectivo: 0, efectivo_externo: 0, transferencia_empresa: 0, otro: 0 };
    let totalPagado = 0;
    let pendientePago = 0;

    lista.forEach((c) => {
      pendientePago += Number(c.saldoPendiente || 0);
      (c.pagos || []).forEach((p) => {
        const m = parseFloat(p.monto);
        totalPagado += m;
        if (porFuente[p.fuenteFondos] !== undefined) porFuente[p.fuenteFondos] += m;
      });
    });

    if (countEl) {
      const plural = (n: number) => `${n} orden${n === 1 ? '' : 'es'}`;
      countEl.textContent = lista.length === compras.length
        ? plural(compras.length)
        : `${lista.length} de ${plural(compras.length)}`;
    }

    const topFuente = Object.entries(porFuente).sort((a, b) => b[1] - a[1]).find(([, v]) => v > 0);

    summaryEl.innerHTML = `
      <div class="compras-stat-card">
        <span class="compras-stat-card__label">${lista.length === compras.length ? 'Órdenes registradas' : 'Órdenes filtradas'}</span>
        <span class="compras-stat-card__value">${lista.length}</span>
      </div>
      <div class="compras-stat-card compras-stat-card--accent">
        <span class="compras-stat-card__label">Total pagado a proveedores</span>
        <span class="compras-stat-card__value">${formatter.format(Number(totalPagado))}</span>
      </div>
      <div class="compras-stat-card">
        <span class="compras-stat-card__label">Saldo por pagar</span>
        <span class="compras-stat-card__value compras-stat-card__value--danger">${formatter.format(Number(pendientePago))}</span>
      </div>
      <div class="compras-stat-card compras-stat-card--fuente">
        <span class="compras-stat-card__label">Principal origen del dinero</span>
        ${topFuente
          ? `<div class="compras-stat-card__fuente">${badgeOrigen(topFuente[0], topFuente[1])}</div>`
          : '<span class="compras-stat-card__value compras-stat-card__value--sm">Sin pagos</span>'}
      </div>
    `;
  }

  function renderComprasTable() {
    const lista = getComprasFiltradas();
    renderComprasSummary(lista);

    if (lista.length === 0) {
      const msg = compras.length === 0 || !hayFiltrosOc()
        ? 'No hay órdenes de compra registradas.'
        : 'Ninguna orden coincide con los filtros.';
      tbodyCompras.innerHTML = `<tr><td colspan="8" class="text-center py-5 compras-empty">${msg}</td></tr>`;
      return;
    }

    tbodyCompras.innerHTML = lista.map(c => {
      const shortId = c.id.split('-')[0].toUpperCase();
      const provNombre = c.proveedor ? c.proveedor.nombre : 'N/A';

      return `
        <tr class="compras-row">
          <td data-m="meta"><span class="compras-oc-id">OC-${shortId}</span></td>
          <td data-m="note" class="compras-td-date">${new Date(c.createdAt).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
          <td data-m="title" class="compras-td-prov" title="${provNombre}">${provNombre}</td>
          <td data-m="hide" class="compras-td-sede">${escapeHtml(c.sede ? c.sede.nombre : '—')}</td>
          <td data-m="value" class="text-end compras-td-total">${formatter.format(Number(c.total))}</td>
          <td data-m="status" class="compras-td-estado">
            <div class="compras-estado-stack">
              ${estadoMercPill(c.estado)}
              ${estadoPagoPill(c.estadoPago)}
            </div>
          </td>
          <td data-m="hide" class="compras-td-origen">${renderOrigenPagoCell(c.pagos, c.estadoPago)}</td>
          <td data-m="actions" class="compras-td-actions erp-td-actions">
            <div class="erp-actions">
              ${erpAction('view', { className: 'btn-ver-oc', attrs: { 'data-id': c.id } })}
              ${isAdminOrGerente && (c.estado === 'pendiente' || c.estado === 'parcial') ? erpAction('recv', { className: 'btn-recibir-merc', attrs: { 'data-id': c.id } }) : ''}
              ${isAdminOrGerente && (c.estado === 'recibida' || c.estado === 'parcial') ? erpAction('return', { className: 'btn-devolver-merc', attrs: { 'data-id': c.id } }) : ''}
            </div><button type="button" class="m-more" data-m-more aria-haspopup="dialog" aria-label="Más acciones"><i class="ti ti-dots-vertical" aria-hidden="true"></i></button>
          </td>
        </tr>
      `;
    }).join('');

    // Attach receipt and devolution listeners
    document.querySelectorAll<HTMLElement>('.btn-ver-oc').forEach(btn => {
      btn.addEventListener('click', () => openVerCompra(btn.dataset.id || ''));
    });

    document.querySelectorAll<HTMLElement>('.btn-recibir-merc').forEach(btn => {
      btn.addEventListener('click', () => openRecibirMercancia(btn.dataset.id || ''));
    });

    document.querySelectorAll<HTMLElement>('.btn-devolver-merc').forEach(btn => {
      btn.addEventListener('click', () => openDevolverMercancia(btn.dataset.id || ''));
    });
  }

  function cppMoraMeta(fechaVencimientoPago: string | null) {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const vence = fechaVencimientoPago ? new Date(fechaVencimientoPago) : null;
    if (!vence) return { diasVencido: 0, diasHasta: null, clasificacion: 'al_dia', semaforo: 'green' };
    const diffDays = Math.ceil((vence.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0) {
      return { diasVencido: 0, diasHasta: diffDays, clasificacion: 'al_dia', semaforo: 'green' };
    }
    const mora = Math.abs(diffDays);
    let clasificacion = '0-30';
    if (mora > 90) clasificacion = '+90';
    else if (mora > 60) clasificacion = '60-90';
    else if (mora > 30) clasificacion = '30-60';
    return { diasVencido: mora, diasHasta: diffDays, clasificacion, semaforo: mora > 30 ? 'red' : 'orange' };
  }

  function renderCppTable() {
    const filtroMora = document.querySelector<HTMLInputElement | HTMLSelectElement>('#cpp-filtro-mora')?.value || '';
    let outstanding = compras.filter(c => ['pendiente', 'parcial', 'recibida'].includes(c.estado) && parseFloat(c.saldoPendiente) > 0);

    if (filtroMora) {
      outstanding = outstanding.filter(c => {
        const meta = cppMoraMeta(c.fechaVencimientoPago);
        if (filtroMora === 'al_dia') return meta.clasificacion === 'al_dia';
        return meta.clasificacion === filtroMora;
      });
    }

    const cppCountEl = document.getElementById('cpp-count');
    if (cppCountEl) cppCountEl.textContent = `${outstanding.length} cuenta${outstanding.length === 1 ? '' : 's'}`;

    if (outstanding.length === 0) {
      tbodyCpp.innerHTML = `<tr><td colspan="8" class="text-center py-5 compras-empty">${filtroMora ? 'Ninguna cuenta coincide con el filtro.' : 'No registra cuentas por pagar pendientes.'}</td></tr>`;
      return;
    }

    tbodyCpp.innerHTML = outstanding.map(c => {
      const shortId = c.id.split('-')[0].toUpperCase();
      let payBadge = 'bg-danger-lt';
      if (c.estadoPago === 'pagado') payBadge = 'bg-success-lt';
      else if (c.estadoPago === 'abono_parcial') payBadge = 'bg-warning-lt';

      const meta = cppMoraMeta(c.fechaVencimientoPago);
      const diasLabel = meta.diasVencido > 0
        ? `<span class="badge bg-red-lt">${meta.diasVencido} d vencida</span>`
        : `<span class="badge bg-green-lt">${meta.diasHasta ?? 0} d</span>`;

      return `
        <tr>
          <td data-m="meta"><span class="badge bg-blue text-white">OC-${shortId}</span></td>
          <td data-m="title"><strong>${escapeHtml(c.proveedor ? c.proveedor.nombre : 'N/A')}</strong></td>
          <td data-m="note" data-m-label="Vence" class="${meta.diasVencido > 0 ? 'text-danger fw-bold' : ''}">
            ${c.fechaVencimientoPago ? new Date(c.fechaVencimientoPago).toLocaleDateString() : 'N/A'}
            ${meta.diasVencido > 0 ? ' <span class="badge bg-red-lt">VENCIDA</span>' : ''}
          </td>
          <td data-m="flag" class="text-center">${diasLabel}</td>
          <td data-m="detail" data-m-label="Total factura" class="text-end">${formatter.format(Number(c.total))}</td>
          <td data-m="value" class="text-end text-danger fw-bold">${formatter.format(Number(c.saldoPendiente))}</td>
          <td data-m="status" class="text-center"><span class="badge ${payBadge} px-2 py-1">${c.estadoPago.toUpperCase()}</span></td>
          <td data-m="field" class="text-end">
            ${isAdminOrContador ? `
              <button class="btn btn-primary btn-sm btn-pagar-oc" data-id="${c.id}"><i class="ti ti-cash me-1"></i>Abonar</button>
            ` : ''}
          </td>
        </tr>
      `;
    }).join('');

    document.querySelectorAll<HTMLElement>('.btn-pagar-oc').forEach(btn => {
      btn.addEventListener('click', () => openAbonarCuenta(btn.dataset.id || ''));
    });
  }

  renderComprasTable();
  renderCppTable();

  document.getElementById('cpp-filtro-mora')?.addEventListener('change', renderCppTable);

  let ocFiltroTimer: ReturnType<typeof setTimeout> | undefined;
  document.getElementById('oc-filtro-q')?.addEventListener('input', () => {
    clearTimeout(ocFiltroTimer);
    ocFiltroTimer = setTimeout(renderComprasTable, 150);
  });
  ['oc-filtro-estado', 'oc-filtro-pago', 'oc-filtro-desde', 'oc-filtro-hasta'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', renderComprasTable);
  });
  document.getElementById('oc-filtro-limpiar')?.addEventListener('click', () => {
    ['oc-filtro-q', 'oc-filtro-estado', 'oc-filtro-pago', 'oc-filtro-desde', 'oc-filtro-hasta'].forEach((id) => {
      const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`);
      if (el) el.value = '';
    });
    renderComprasTable();
  });

  const hashParams = new URLSearchParams(window.location.hash.split('?')[1] || '');
  if (hashParams.get('tab') === 'cpp') {
    const cppTab = document.querySelector('a[href="#tab-cuentas-pagar"]');
    if (cppTab) bootstrap.Tab.getOrCreateInstance(cppTab).show();
  }

  // Nueva OC: Add items to Cart
  const selectProd = requireElement('oc-producto-select', HTMLInputElement);
  const displayProd = requireElement('oc-producto-display', HTMLInputElement);
  const inputCosto = requireElement('oc-producto-costo', HTMLInputElement);
  const inputCant = requireElement('oc-producto-cantidad', HTMLInputElement);
  const btnAddItem = requireElement('btn-add-item-oc', HTMLButtonElement);
  const btnBuscarProducto = requireElement('btn-oc-buscar-producto', HTMLButtonElement);
  const tbodyCart = requireElement('oc-items-body', HTMLTableSectionElement);
  const labelTotal = requireElement('oc-cart-total', HTMLElement);
  const ocScan = requireElement('oc-scan', HTMLInputElement);
  const searchProd = requireElement('oc-producto-search', HTMLInputElement);
  const listProd = requireElement('oc-producto-list', HTMLDivElement);
  const chipsProd = requireElement('oc-producto-chips', HTMLDivElement);
  const clearProdBtn = requireElement('oc-producto-clear', HTMLButtonElement);
  const modalProductoEl = requireElement('modal-oc-producto', HTMLDivElement);
  const modalProducto = modalProductoEl ? bootstrap.Modal.getOrCreateInstance(modalProductoEl) : null;
  const modalCompose = requireElement('oc-modal-compose', HTMLDivElement);
  const modalProdName = requireElement('oc-modal-prod-name', HTMLElement);
  const modalCosto = requireElement('oc-modal-costo', HTMLInputElement);
  const modalCant = requireElement('oc-modal-cant', HTMLInputElement);
  const modalAddBtn = requireElement('oc-modal-add', HTMLButtonElement);
  const modalCartSummary = requireElement('oc-modal-cart-summary', HTMLDivElement);
  const modalCartList = requireElement('oc-modal-cart-list', HTMLDivElement);
  const rolloMain = mountRolloCalculator(inputCosto, inputCant, requireElement('oc-product-picker', HTMLDivElement).closest('.oc-add-panel') as HTMLElement);
  const rolloModal = mountRolloCalculator(modalCosto, modalCant, modalCompose);
  let pickerMatches: ProductoDTO[] = [];
  let pickerActiveIdx = -1;
  let pickerCategoriaId = '';
  let modalSelectedProd: ProductoDTO | null = null;

  function escapeOcHtml(value: unknown) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeOcSearch(value: unknown) {
    return String(value ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function findProductoByBarcode(barcode: string) {
    const code = String(barcode || '').trim().toLowerCase();
    if (!code) return null;
    return productos.find((p) => String(p.codigoBarras || '').trim().toLowerCase() === code) || null;
  }

  function productoCategoriaNombre(prod: ProductoDTO) {
    return prod?.categoria?.nombre || prod?.categoriaNombre || '';
  }

  function productoCategoriaId(prod: ProductoDTO) {
    return String(prod?.categoriaId || prod?.categoria?.id || '');
  }

  function categoriaChipLabel(nombre: string) {
    const raw = String(nombre || '').trim();
    if (!raw) return '';
    const parts = raw.split('/').map((p) => p.trim()).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : raw;
  }

  function productoSearchHaystack(prod: ProductoDTO) {
    return normalizeOcSearch(`${prod?.nombre || ''} ${prod?.codigoBarras || ''} ${productoCategoriaNombre(prod)}`);
  }

  function getPickerCategorias() {
    const map = new Map<string,string>();
    productos.forEach((p) => {
      const id = productoCategoriaId(p);
      const nombre = productoCategoriaNombre(p);
      if (!id || !nombre || map.has(id)) return;
      map.set(id, nombre);
    });
    return Array.from(map.entries())
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  function scoreProductoMatch(prod: ProductoDTO, queryNorm: string, tokens: string[]) {
    const nombre = normalizeOcSearch(prod?.nombre || '');
    const codigo = normalizeOcSearch(prod?.codigoBarras || '');
    const haystack = productoSearchHaystack(prod);
    if (tokens.some((t) => !haystack.includes(t))) return -1;

    let score = 0;
    if (queryNorm && nombre.startsWith(queryNorm)) score += 100;
    else if (queryNorm && codigo.startsWith(queryNorm)) score += 90;
    else if (queryNorm && nombre.includes(queryNorm)) score += 50;
    else if (queryNorm && codigo.includes(queryNorm)) score += 40;
    if (tokens.length > 1) score += 10;
    return score;
  }

  function filterProductosPicker(query = '', categoriaId = '') {
    const qRaw = String(query || '').trim();
    const qNorm = normalizeOcSearch(qRaw);
    const tokens = qNorm.split(/\s+/).filter(Boolean);
    const catId = String(categoriaId || '');
    const canListByQuery = qNorm.length >= 2;

    // Catálogo vacío
    if (!productos.length) return { mode: 'guide', matches: [], query: qRaw };

    let list = productos;
    if (catId) list = list.filter((p) => productoCategoriaId(p) === catId);

    if (canListByQuery) {
      list = list
        .map((p) => ({ p, score: scoreProductoMatch(p, qNorm, tokens) }))
        .filter((row) => row.score >= 0)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return String(a.p.nombre || '').localeCompare(String(b.p.nombre || ''), 'es');
        })
        .map((row) => row.p);
    } else {
      // "Todas" o categoría sin texto: listar productos (A–Z), no bloquear con la guía
      list = [...list].sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
    }

    const limit = canListByQuery || catId ? 40 : 80;
    return { mode: 'results', matches: list.slice(0, limit), query: qRaw, total: list.length, limit };
  }

  function highlightOcMatch(text: string, query: string) {
    const raw = String(text ?? '');
    const q = String(query || '').trim();
    if (!raw || !q || q.length < 2) return escapeOcHtml(raw);

    const normText = normalizeOcSearch(raw);
    const tokens = normalizeOcSearch(q).split(/\s+/).filter((t) => t.length >= 2);
    if (!tokens.length) return escapeOcHtml(raw);

    let best: {idx: number; len: number} | null = null;
    for (const token of tokens) {
      const idx = normText.indexOf(token);
      if (idx < 0) continue;
      if (!best || idx < best.idx) best = { idx, len: token.length };
    }
    if (!best) return escapeOcHtml(raw);

    let normPos = 0;
    let start = -1;
    let end = -1;
    for (let i = 0; i < raw.length; i++) {
      const ch = normalizeOcSearch(raw[i]);
      if (!ch) continue;
      if (normPos === best.idx) start = i;
      normPos += ch.length;
      if (start >= 0 && normPos >= best.idx + best.len) {
        end = i + 1;
        break;
      }
    }
    if (start < 0 || end < 0) return escapeOcHtml(raw);

    return (
      escapeOcHtml(raw.slice(0, start)) +
      `<mark class="oc-product-picker__mark">${escapeOcHtml(raw.slice(start, end))}</mark>` +
      escapeOcHtml(raw.slice(end))
    );
  }

  function syncPickerClearBtn() {
    if (!clearProdBtn) return;
    clearProdBtn.hidden = !(selectProd?.value || displayProd?.value);
  }

  function highlightPickerItem(idx: number) {
    if (!listProd) return;
    const items = Array.from(listProd.querySelectorAll<HTMLElement>('[role="option"]'));
    items.forEach((el, i) => {
      const on = i === idx;
      el.setAttribute('aria-selected', on ? 'true' : 'false');
      el.classList.toggle('is-active', on);
      if (on) el.scrollIntoView({ block: 'nearest' });
    });
    pickerActiveIdx = idx;
  }

  function renderProductoPickerRows(matches: ProductoDTO[], query: string) {
    return matches.map((p, idx) => {
      const codigo = p.codigoBarras || 's/c';
      const cat = productoCategoriaNombre(p);
      const catShort = categoriaChipLabel(cat);
      const costo = (Number(p.precioCosto) || 0);
      return `
        <button type="button" class="oc-product-picker__item" role="option" id="oc-prod-opt-${idx}" data-id="${escapeOcHtml(p.id)}" aria-selected="false">
          <span class="oc-product-picker__main">
            <span class="oc-product-picker__name">${highlightOcMatch(p.nombre || 'Producto', query)}</span>
            <span class="oc-product-picker__meta">
              <span class="oc-product-picker__sku">${highlightOcMatch(codigo, query)}</span>
              ${cat ? `<span class="oc-product-picker__dot" aria-hidden="true">·</span><span class="oc-product-picker__cat" title="${escapeOcHtml(cat)}">${escapeOcHtml(catShort)}</span>` : ''}
            </span>
          </span>
          <span class="oc-product-picker__cost">${formatter.format(Number(costo))}</span>
        </button>
      `;
    }).join('');
  }

  function renderProductoPickerChips() {
    if (!chipsProd) return;
    const cats = getPickerCategorias();
    chipsProd.innerHTML = `
      <button type="button" class="oc-product-modal__cat${!pickerCategoriaId ? ' is-active' : ''}" data-categoria="" role="listitem">
        Todas
      </button>
      ${cats.map((c) => {
        const short = categoriaChipLabel(c.nombre);
        return `
          <button type="button" class="oc-product-modal__cat${pickerCategoriaId === c.id ? ' is-active' : ''}" data-categoria="${escapeOcHtml(c.id)}" title="${escapeOcHtml(c.nombre)}" role="listitem">
            ${escapeOcHtml(short)}
          </button>
        `;
      }).join('')}
    `;
  }

  function renderProductoPicker(query = '') {
    if (!listProd) return;
    const result = filterProductosPicker(query, pickerCategoriaId);
    pickerMatches = result.matches;
    pickerActiveIdx = -1;
    renderProductoPickerChips();

    if (result.mode === 'guide') {
      listProd.innerHTML = `
        <div class="oc-product-picker__guide">
          <p class="oc-product-picker__guide-title">No hay productos en el catálogo</p>
          <p class="oc-product-picker__guide-hint">Cree productos en Inventario para usarlos aquí.</p>
        </div>
      `;
      return;
    }

    if (pickerMatches.length === 0) {
      listProd.innerHTML = `<div class="oc-product-picker__empty">Sin coincidencias. Pruebe otro término o categoría.</div>`;
      return;
    }

    const shown = pickerMatches.length;
    const total = Number(result.total || shown);
    const more = total > shown;
    listProd.innerHTML = `
      <div class="oc-product-picker__count">${shown}${more ? ` / ${total}` : ''} producto${shown === 1 ? '' : 's'}${more ? ' · filtre para acotar' : ''}</div>
      ${renderProductoPickerRows(pickerMatches, result.query || query)}
    `;
  }

  async function openProductoPickerModal() {
    try { productos = (await apiRequired<ProductoDTO[]>('/productos')).filter(p => p.activo !== false && !p.esCombo); }
    catch (error) { showToast('No se pudo actualizar el catálogo', errorMessage(error), 'error'); return; }
    if (!container.isConnected) return;
    if (!modalProducto) return;
    pickerCategoriaId = '';
    if (searchProd) searchProd.value = String('');
    clearModalCompose();
    renderProductoPicker('');
    updateModalCartSummary();
    modalProducto.show();
  }

  function clearProductoPicker({ keepFocus = false } = {}) {
    rolloMain.selectProduct(null);
    if (selectProd) selectProd.value = String('');
    if (displayProd) displayProd.value = String('');
    if (inputCosto) inputCosto.value = String('');
    pickerCategoriaId = '';
    syncPickerClearBtn();
    if (keepFocus) btnBuscarProducto?.focus();
  }

  function updateModalCartSummary() {
    const n = cartItems.length;
    const tot = cartItems.reduce((sum, item) => sum + totalLinea(item), 0);
    if (modalCartSummary) {
      modalCartSummary.textContent = String(`${n} en la orden · ${formatter.format(Number(tot))}`);
    }
    const ticketHint = requireElement('oc-modal-ticket-hint', HTMLSpanElement);
    if (ticketHint) {
      ticketHint.textContent = String(n === 0 ? 'Vacía' : `${n}`);
      ticketHint.classList.toggle('is-filled', n > 0);
    }

    if (!modalCartList) return;
    if (cartItems.length === 0) {
      modalCartList.innerHTML = `
        <div class="oc-product-modal__added-empty">
          <span class="oc-product-modal__added-empty-title">Sin ítems aún</span>
          <span class="oc-product-modal__added-empty-hint">Elija un producto de la lista, fije costo y pulse Agregar.</span>
        </div>`;
      return;
    }

    modalCartList.innerHTML = cartItems.map((item, idx) => {
      const sub = item.cantidadPedida * Number(item.precioUnitario);
      return `
        <div class="oc-product-modal__added-item" data-idx="${idx}">
          <div class="oc-product-modal__added-top">
            <strong class="oc-product-modal__added-name" title="${escapeOcHtml(item.nombre)}">${escapeOcHtml(item.nombre)}</strong>
            <button type="button" class="btn btn-ghost-danger btn-icon btn-sm oc-modal-remove-item" data-idx="${idx}" aria-label="Quitar de la orden">
              <i class="ti ti-trash" aria-hidden="true"></i>
            </button>
          </div>
          <div class="oc-product-modal__added-meta">
            <span>× ${item.cantidadPedida} ${labelUnidadMedida(item.unidadMedida)}</span>
            <span>${formatter.format(Number(item.precioUnitario))}/${labelUnidadMedida(item.unidadMedida)}</span>
            <span class="oc-product-modal__added-sub">${formatter.format(Number(sub))}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function clearModalCompose({ clearForm = false } = {}) {
    rolloModal.selectProduct(null);
    modalSelectedProd = null;
    if (modalCompose) modalCompose.hidden = true;
    if (modalProdName) modalProdName.textContent = String('—');
    if (modalCosto) modalCosto.value = String('');
    if (modalCant) modalCant.value = String(1);
    if (clearForm) {
      if (selectProd) selectProd.value = String('');
      if (displayProd) displayProd.value = String('');
      if (inputCosto) inputCosto.value = String('');
      if (inputCant) inputCant.value = String(1);
      syncPickerClearBtn();
      highlightPickerItem(-1);
      searchProd?.focus();
    }
  }

  function selectProductoEnFormulario(prod: ProductoDTO) {
    if (!prod) return;
    if (selectProd) selectProd.value = String(prod.id);
    if (displayProd) displayProd.value = String(prod.nombre || '');
    if (inputCosto) inputCosto.value = String((Number(prod.precioCosto) || 0));
    if (inputCant && (!inputCant.value || parseInt(inputCant.value, 10) < 1)) {
      inputCant.value = String(1);
    }
    syncPickerClearBtn();
    selectProd?.dispatchEvent(new Event('change', { bubbles: true }));
    rolloMain.selectProduct(prod);
  }

  function chooseProductoFromPicker(prod: ProductoDTO) {
    if (!prod) return;
    modalSelectedProd = prod;
    selectProductoEnFormulario(prod);
    if (modalCompose) modalCompose.hidden = false;
    if (modalProdName) modalProdName.textContent = String(prod.nombre || 'Producto');
    const costo = (Number(prod.precioCosto) || 0);
    if (modalCosto) modalCosto.value = String(costo > 0 ? costo : '');
    if (modalCant) modalCant.value = String(1);
    rolloModal.selectProduct(prod);
    modalCompose?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // Keep modal open for multi-add
    if (costo <= 0) {
      modalCosto?.focus();
      modalCosto?.select?.();
    } else {
      modalCant?.focus();
      modalCant?.select?.();
    }
  }

  function addFromModalCompose() {
    const prod = modalSelectedProd || productos.find((p) => p.id === selectProd?.value);
    if (!prod) {
      showToast('Sin producto', 'Elija un producto de la lista.', 'warning');
      return;
    }
    const costo = Number(modalCosto?.value || 0);
    const cant = Number(modalCant?.value || 0);
    if (costo <= 0 || cant <= 0) {
      showToast('Datos incompletos', 'Indique costo y cantidad válidos.', 'warning');
      modalCosto?.focus();
      return;
    }

    if (!addProductoAlCarrito({
      productoId: prod.id,
      nombre: prod.nombre,
      cantidadPedida: cant,
      precioUnitario: costo,
      rollo: rolloModal.rollo()
    })) return;
    showToast('Producto agregado', `${prod.nombre} × ${cant}`, 'success');
    updateModalCartSummary();
    clearModalCompose();
    if (selectProd) selectProd.value = String('');
    if (displayProd) displayProd.value = String('');
    if (inputCosto) inputCosto.value = String('');
    if (inputCant) inputCant.value = String(1);
    syncPickerClearBtn();
    if (searchProd) {
      searchProd.value = String('');
      renderProductoPicker('');
      searchProd.focus();
    }
  }

  /** Total de una línea en pesos. En compras por rollo es el costo real del rollo (no el precio por metro redondeado × metros). */
  function totalLinea(item: CompraCart): number {
    if (item.rollo) return Number(moneyCents(item.rollo.costoTotalRollo) * BigInt(item.rollo.cantidadRollos)) / 100;
    return Number(moneyCents(String(item.precioUnitario)) * BigInt(item.cantidadPedida)) / 100;
  }

  function addProductoAlCarrito({ productoId, nombre, cantidadPedida, precioUnitario, rollo = null }: CompraCart) {
    const product = productos.find(item => item.id === productoId);
    try {
      const canonical = normalizeCompraUnidad({ cantidadPedida, precioUnitario }, product?.unidadMedida || 'und');
      cantidadPedida = canonical.cantidadPedida; precioUnitario = Number(canonical.precioUnitario);
    } catch (error) { showToast('Datos inválidos', errorMessage(error), 'warning'); return false; }
    const exist = cartItems.find((item) => item.productoId === productoId);
    if (exist) {
      if (moneyCents(exist.precioUnitario) !== moneyCents(precioUnitario)) { showToast('Costo diferente', 'El producto ya está agregado con otro costo. Edite o retire esa línea antes de agregarlo nuevamente.', 'warning'); return false; }
      const mismoRollo = exist.rollo && rollo && exist.rollo.costoTotalRollo === rollo.costoTotalRollo && exist.rollo.metrosPorRollo === rollo.metrosPorRollo;
      if (Boolean(exist.rollo) !== Boolean(rollo) || (exist.rollo && !mismoRollo)) {
        showToast('Presentación diferente', 'El producto ya está en la orden con otra presentación (rollo o por metro). Edite o retire esa línea antes de agregarlo.', 'warning');
        return false;
      }
      exist.cantidadPedida += cantidadPedida;
      if (exist.rollo && rollo) exist.rollo.cantidadRollos += rollo.cantidadRollos;
    } else {
      cartItems.push({
        productoId,
        nombre,
        cantidadPedida,
        precioUnitario,
        unidadMedida: product?.unidadMedida || 'und',
        rollo
      });
    }
    renderCart();
    updateModalCartSummary();
    return true;
  }

  async function aplicarCodigoEscaneado(codigoRaw: string) {
    const codigo = String(codigoRaw || '').trim();
    if (!codigo) return;

    let prod = findProductoByBarcode(codigo);
    if (!prod) {
      try {
        const sedeId = document.querySelector<HTMLInputElement | HTMLSelectElement>('#oc-sede')?.value || usuario.sedeId || '';
        const q = sedeId ? `?sedeId=${encodeURIComponent(sedeId)}` : '';
        const found = await apiRequired<ProductoDTO>(`/productos/barcode/${encodeURIComponent(codigo)}${q}`);
        prod = found;
        if (prod?.id && !productos.some((p) => p.id === found.id)) {
          productos.push(prod);
        }
      } catch (err) {
        showToast('Código no encontrado', errorMessage(err) || `No hay producto con código: ${codigo}`, 'error');
        return;
      }
    }

    if (!prod) {
      showToast('Código no encontrado', `No hay producto con código: ${codigo}`, 'error');
      return;
    }

    selectProductoEnFormulario(prod);
    if (ocScan) ocScan.value = String('');

    const costo = (Number(inputCosto?.value || prod.precioCosto) || 0);
    const cant = Number(inputCant?.value || 1);

    if (costo <= 0) {
      showToast('Producto encontrado', `${prod.nombre}: indique el costo y pulse Agregar.`, 'warning');
      inputCosto?.focus();
      inputCosto?.select?.();
      return;
    }

    if (!addProductoAlCarrito({
      productoId: prod.id,
      nombre: prod.nombre,
      cantidadPedida: cant,
      precioUnitario: costo,
      rollo: rolloMain.rollo()
    })) return;
    if (inputCant) inputCant.value = String(1);
    clearProductoPicker();
    showToast('Producto agregado', `${prod.nombre} × ${cant}`, 'success');
  }

  if (btnBuscarProducto) {
    btnBuscarProducto.addEventListener('click', () => openProductoPickerModal());
  }

  if (displayProd) {
    displayProd.addEventListener('click', () => openProductoPickerModal());
  }

  if (modalProductoEl && searchProd && listProd) {
    modalProductoEl.addEventListener('shown.bs.modal', () => {
      searchProd.focus();
      searchProd.select?.();
    });

    searchProd.addEventListener('input', () => {
      renderProductoPicker(searchProd.value);
      if (pickerMatches.length) highlightPickerItem(0);
    });

    searchProd.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = Math.min((pickerActiveIdx < 0 ? -1 : pickerActiveIdx) + 1, pickerMatches.length - 1);
        if (next >= 0) highlightPickerItem(next);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (pickerMatches.length === 0) return;
        const prev = Math.max(pickerActiveIdx - 1, 0);
        highlightPickerItem(prev);
        return;
      }
      if (e.key === 'Enter') {
        if (pickerActiveIdx < 0 || !pickerMatches[pickerActiveIdx]) return;
        e.preventDefault();
        chooseProductoFromPicker(pickerMatches[pickerActiveIdx]);
      }
    });

    chipsProd?.addEventListener('click', (e) => {
      const chip = eventElement(e).closest<HTMLElement>('[data-categoria]');
      if (!chip) return;
      pickerCategoriaId = chip.getAttribute('data-categoria') || '';
      renderProductoPicker(searchProd.value);
      if (pickerMatches.length) highlightPickerItem(0);
      searchProd.focus();
    });

    listProd.addEventListener('click', (e) => {
      const item = eventElement(e).closest<HTMLElement>('[data-id]');
      if (!item) return;
      const prod = productos.find((p) => p.id === item.dataset.id);
      if (prod) chooseProductoFromPicker(prod);
    });

    modalAddBtn?.addEventListener('click', () => addFromModalCompose());

    document.getElementById('oc-modal-compose-cancel')?.addEventListener('click', () => {
      clearModalCompose({ clearForm: true });
    });

    modalCompose?.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      clearModalCompose({ clearForm: true });
    });

    [modalCosto, modalCant].forEach((el) => {
      el?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        addFromModalCompose();
      });
    });

    modalCartList?.addEventListener('click', (e) => {
      const btn = eventElement(e).closest<HTMLElement>('.oc-modal-remove-item');
      if (!btn) return;
      const idx = parseInt(btn.dataset.idx || '0', 10);
      if (!Number.isFinite(idx) || idx < 0 || idx >= cartItems.length) return;
      cartItems.splice(idx, 1);
      renderCart();
    });
  }

  if (clearProdBtn) {
    clearProdBtn.addEventListener('click', () => clearProductoPicker({ keepFocus: true }));
  }

  if (ocScan) {
    ocScan.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      aplicarCodigoEscaneado(ocScan.value);
    });
  }

  if (selectProd) {
    selectProd.addEventListener('change', () => {
      const pId = selectProd.value;
      if (!pId) return;
      const prod = productos.find((p) => p.id === pId);
      if (prod && inputCosto) {
        inputCosto.value = String((Number(prod.precioCosto) || 0));
      }
    });

    btnAddItem?.addEventListener('click', () => {
      const pId = selectProd.value;
      const costo = Number(inputCosto?.value || 0);
      const cant = Number(inputCant?.value || 0);

      if (!pId || costo <= 0 || cant <= 0) {
        showToast('Datos incompletos', 'Seleccione producto, costo y cantidad válidos.', 'warning');
        btnBuscarProducto?.focus();
        return;
      }

      const prod = productos.find((p) => p.id === pId);
      if (!prod) return;

      if (!addProductoAlCarrito({
        productoId: pId,
        nombre: prod.nombre,
        cantidadPedida: cant,
        precioUnitario: costo,
        rollo: rolloMain.rollo()
      })) return;
      if (inputCant) inputCant.value = String(1);
      clearProductoPicker({ keepFocus: true });
    });

    // Lector USB HID global: solo si la pestaña Nueva OC está activa y no hay foco en oc-scan
    initBarcodeScanner((barcode) => {
      const tabNuevaOc = requireElement('tab-nueva-oc', HTMLDivElement);
      if (!tabNuevaOc || !tabNuevaOc.classList.contains('active')) return;
      if (document.activeElement === ocScan) return; // oc-scan maneja Enter propio
      if (document.activeElement === searchProd) return;
      if (document.activeElement === modalCosto || document.activeElement === modalCant) return;
      aplicarCodigoEscaneado(barcode);
    });
  }

  function renderCart() {
    if (!tbodyCart || !labelTotal) return;

    if (cartItems.length === 0) {
      tbodyCart.innerHTML = `<tr><td colspan="5" class="text-center text-secondary py-3">El carrito está vacío. Agregue productos arriba.</td></tr>`;
      labelTotal.textContent = String('$ 0');
      updateModalCartSummary();
      return;
    }

    let tot = 0;
    tbodyCart.innerHTML = cartItems.map((item, idx) => {
      const sub = totalLinea(item);
      tot += sub;
      return `
        <tr>
          <td data-m="title"><strong>${escapeHtml(item.nombre)}</strong><small class="d-block text-secondary">${labelUnidadMedida(item.unidadMedida)}${item.rollo ? ` · ${item.rollo.cantidadRollos} rollo(s) de ${item.rollo.metrosPorRollo} m` : ''}</small></td>
          <td data-m="field" data-m-label="Cantidad" class="text-center">
            <input type="number" class="form-control form-control-sm text-center oc-cart-qty" data-idx="${idx}" min="1" value="${item.cantidadPedida}" aria-label="Cantidad">
          </td>
          <td data-m="field" data-m-label="Costo unitario" class="text-end">
            <input type="number" class="form-control form-control-sm text-end oc-cart-costo" data-idx="${idx}" min="0" step="0.01" value="${item.precioUnitario}" aria-label="Costo por ${labelUnidadMedida(item.unidadMedida)}">
          </td>
          <td data-m="value" class="text-end fw-bold text-primary oc-cart-sub" data-idx="${idx}">${formatter.format(Number(sub))}</td>
          <td data-m="actions">
            <button type="button" class="btn btn-outline-danger btn-icon btn-sm btn-remove-cart" data-idx="${idx}" aria-label="Eliminar ítem del carrito">
              <i class="ti ti-trash"></i>
            </button>
          </td>
        </tr>
      `;
    }).join('');

    labelTotal.textContent = String(formatter.format(Number(tot)));
    updateModalCartSummary();

    tbodyCart.querySelectorAll<HTMLInputElement>('.oc-cart-qty').forEach((input) => {
      input.addEventListener('change', () => {
        const i = parseInt(input.dataset.idx || '0', 10);
        const val = Number(input.value);
        if (!Number.isSafeInteger(val) || val < 1 || val > 2147483647) {
          input.value = String(cartItems[i].cantidadPedida);
          return;
        }
        cartItems[i].cantidadPedida = val;
        cartItems[i].rollo = null; // edición manual: deja de ser compra por rollo
        renderCart();
      });
    });

    tbodyCart.querySelectorAll<HTMLInputElement>('.oc-cart-costo').forEach((input) => {
      input.addEventListener('change', () => {
        const i = parseInt(input.dataset.idx || '0', 10);
        // Misma validación que al agregar: costo > 0 con máximo 2 decimales.
        try {
          if (!(moneyCents(input.value.trim()) > 0n)) throw new Error('El costo unitario debe ser mayor que cero.');
        } catch (error) {
          showToast('Costo inválido', errorMessage(error), 'warning');
          input.value = String(cartItems[i].precioUnitario);
          return;
        }
        const val = Number((Number(moneyCents(input.value.trim())) / 100).toFixed(2));
        cartItems[i].precioUnitario = val;
        cartItems[i].rollo = null; // edición manual: deja de ser compra por rollo
        renderCart();
      });
    });

    tbodyCart.querySelectorAll<HTMLElement>('.btn-remove-cart').forEach((btn) => {
      btn.addEventListener('click', () => {
        cartItems.splice(parseInt(btn.dataset.idx || '0', 10), 1);
        renderCart();
      });
    });
  }

  // Submit Nueva OC
  const formOC = requireElement('form-nueva-oc', HTMLFormElement);
  if (formOC) {
    formOC.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (cartItems.length === 0) {
        showToast('Carrito vacío', 'Agregue al menos un artículo a la orden.', 'warning');
        return;
      }

      const sedeId = document.querySelector<HTMLInputElement | HTMLSelectElement>('#oc-sede')?.value;
      if (!sedeId) {
        showToast('Sede requerida', 'Seleccione la sede destino del inventario.', 'warning');
        return;
      }

      const proveedorId = document.querySelector<HTMLInputElement | HTMLSelectElement>('#oc-proveedor')?.value;
      if (!proveedorId) {
        showToast('Proveedor requerido', 'Seleccione el proveedor.', 'warning');
        return;
      }

      const submitBtn = formOC.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const payload = {
          proveedorId,
          sedeId,
          fechaEsperada: requireElement('oc-fecha-esperada', HTMLInputElement).value || null,
          observaciones: requireElement('oc-observaciones', HTMLInputElement).value || '',
          items: cartItems.map(({ productoId, cantidadPedida, precioUnitario, rollo }) => rollo
            ? { productoId, presentacion: 'rollo', costoTotalRollo: rollo.costoTotalRollo, metrosPorRollo: rollo.metrosPorRollo, cantidadRollos: rollo.cantidadRollos }
            : { productoId, presentacion: 'unidad', cantidadPedida, precioUnitario })
        };

        await apiFetch('/compras', {
          method: 'POST',
          body: JSON.stringify(payload)
        });

        showToast('Orden emitida', 'La OC quedó pendiente. El stock entra al recibir la mercancía.', 'success');
        cartItems = [];
        formOC.reset();
        requireElement('oc-proveedor-nombre', HTMLSpanElement).textContent = String('Seleccionar proveedor');
        if (requireElement('oc-sede', HTMLSelectElement) && defaultSedeId) {
          requireElement('oc-sede', HTMLSelectElement).value = String(defaultSedeId);
        }
        clearProductoPicker();
        renderCart();

        const tabListEl = document.querySelector('a[href="#tab-ordenes-compra"]');
        if (tabListEl) {
          bootstrap.Tab.getOrCreateInstance(tabListEl).show();
        }

        await loadInitialData();
        renderComprasTable();
        renderCppTable();
      } catch (err) {
        showToast('Error', errorMessage(err) || 'No se pudo emitir la orden.', 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  // F2 → enfocar escáner en Nueva OC (si la pestaña está activa y no hay modal)
  if (comprasKeydownHandler) {
    document.removeEventListener('keydown', comprasKeydownHandler);
  }
  comprasKeydownHandler = (e) => {
    if (e.key !== 'F2') return;
    if (document.querySelector('.modal.show')) return;
    const tabNuevaOc = requireElement('tab-nueva-oc', HTMLDivElement);
    const scan = requireElement('oc-scan', HTMLInputElement);
    if (!tabNuevaOc?.classList.contains('active') || !scan) return;
    e.preventDefault();
    scan.focus();
    scan.select();
  };
  document.addEventListener('keydown', comprasKeydownHandler);

  // Open Recepción Modal
  async function openRecibirMercancia(id: string) {
    const modalContent = requireElement('recibir-mercancia-content', HTMLDivElement);
    modalContent.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary" role="status"></div></div>`;
    modalRecibir.show();

    try {
      const oc = compras.find(c => c.id === id);
      if (!oc) throw new Error('Orden no encontrada');

      const shortId = oc.id.split('-')[0].toUpperCase();

      modalContent.innerHTML = `
        <form id="form-recibir-oc">
          <input type="hidden" id="rec-compra-id" value="${oc.id}">
          <div class="modal-header">
            <h5 class="modal-title">Recepción de Mercancía: <strong>OC-${shortId}</strong></h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <p class="text-secondary small mb-3">Ingrese las cantidades físicas que están ingresando al almacén de la sede: <strong>${escapeHtml(oc.sede ? oc.sede.nombre : 'N/A')}</strong>.</p>
            <table data-m-cards class="table table-sm table-striped">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th class="text-center">Pedidas</th>
                  <th class="text-center">Recibidas Previamente</th>
                  <th class="text-center" style="width: 140px;">Recibiendo Ahora</th>
                </tr>
              </thead>
              <tbody>
                ${oc.items.map(item => {
                  const maxPosible = item.cantidadPedida - Number(item.cantidadRecibida);
                  const isSerialized = item.producto.tieneNumeroSerie;
                  return `
                    <tr class="align-middle">
                      <td data-m="title">
                        <strong>${escapeHtml(item.producto.nombre)}</strong>
                        <div class="mt-2 form-check form-switch small">
                          <input class="form-check-input switch-recibir-seriales" type="checkbox" data-pid="${item.productoId}" ${isSerialized ? 'checked disabled title="Producto serializado: los seriales son obligatorios"' : ''}>
                          <label class="form-check-label text-secondary fw-semibold">Registrar Seriales / IMEIs${isSerialized ? ' (obligatorio)' : ''}</label>
                        </div>
                        <div class="mt-2 container-series-input ${isSerialized ? '' : 'd-none'}" data-pid="${item.productoId}">
                          <textarea class="form-control form-control-sm input-recibir-series" 
                                    data-pid="${item.productoId}" 
                                    rows="4" 
                                    placeholder="Escriba o escanee los seriales (uno por línea o comas)…" spellcheck="false" ${isSerialized ? 'required' : ''}></textarea>
                          <div class="small text-secondary mt-1"><span class="badge bg-blue-lt counter-series-rec" data-pid="${item.productoId}">0</span> de <span class="badge bg-secondary-lt max-series-rec" data-pid="${item.productoId}">${maxPosible}</span> seriales requeridos</div>
                        </div>
                      </td>
                      <td data-m="meta" data-m-label="Pedidas" class="text-center">${item.cantidadPedida} ${labelUnidadMedida(item.producto?.unidadMedida)}</td>
                      <td data-m="status" data-m-label="Ya recibidas" class="text-center text-blue">${item.cantidadRecibida}</td>
                      <td data-m="field" data-m-label="Recibir ahora" class="text-center">
                        <input type="number" class="form-control form-control-sm input-recibir-cant" 
                                data-pid="${item.productoId}" 
                                value="${maxPosible}" 
                                min="0" 
                                max="${maxPosible}" required>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-link link-secondary" data-bs-dismiss="modal">Cancelar</button>
            <button type="submit" class="btn btn-success ms-auto"><i class="ti ti-package me-1"></i>Ingresar a Inventario</button>
          </div>
        </form>
      `;

      // Listeners para actualizar dinámicamente los contadores de seriales y switches
      const modalForm = requireElement('form-recibir-oc', HTMLFormElement);
      
      modalForm.querySelectorAll<HTMLInputElement>('.switch-recibir-seriales').forEach(sw => {
        sw.addEventListener('change', (e) => {
          const pid = sw.dataset.pid;
          const container = requireSelector(`.container-series-input[data-pid="${pid}"]`, HTMLElement, modalForm);
          const textarea = requireSelector(`.input-recibir-series[data-pid="${pid}"]`, HTMLTextAreaElement, modalForm);
          if (sw.checked) {
            container.classList.remove('d-none');
            textarea.required = true;
          } else {
            container.classList.add('d-none');
            textarea.required = false;
            textarea.value = String('');
            const counterBadge = modalForm.querySelector(`.counter-series-rec[data-pid="${pid}"]`);
            if (counterBadge) counterBadge.textContent = String('0');
          }
        });
      });

      modalForm.querySelectorAll<HTMLInputElement>('.input-recibir-cant').forEach(input => {
        input.addEventListener('input', (e) => {
          const pid = input.dataset.pid;
          const maxBadge = modalForm.querySelector(`.max-series-rec[data-pid="${pid}"]`);
          if (maxBadge) {
            maxBadge.textContent = String(eventField(e).value);
          }
        });
      });

      modalForm.querySelectorAll<HTMLTextAreaElement>('.input-recibir-series').forEach(textarea => {
        textarea.addEventListener('input', (e) => {
          const pid = textarea.dataset.pid;
          const counterBadge = modalForm.querySelector(`.counter-series-rec[data-pid="${pid}"]`);
          if (counterBadge) {
            const text = eventField(e).value;
            const count = text.split(/[\n,]+/).map(s => s.trim()).filter(s => s.length > 0).length;
            counterBadge.textContent = String(count);
          }
        });
      });

      // Submit Recepción
      modalForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const inputs = document.querySelectorAll<HTMLInputElement>('.input-recibir-cant');
        const items: RecepcionCompra[] = [];
        let validationError = null;

        inputs.forEach(input => {
          const pid = input.dataset.pid;
          const cant = Number(input.value || '0');
          if (!Number.isSafeInteger(cant) || cant < 0) { validationError = 'Indique cantidades enteras; para cables son metros completos.'; return; }
          
          const switchSeries = requireSelector(`.switch-recibir-seriales[data-pid="${pid}"]`, HTMLInputElement, modalForm);
          const seriesTextarea = requireSelector(`.input-recibir-series[data-pid="${pid}"]`, HTMLTextAreaElement, modalForm);
          let series: string[] = [];
          
          if (switchSeries && switchSeries.checked && seriesTextarea && cant > 0) {
            const textVal = seriesTextarea.value.trim();
            series = textVal.split(/[\n,]+/).map(s => s.trim()).filter(s => s.length > 0);
            if (series.length !== cant) {
              validationError = `Debe ingresar exactamente ${cant} seriales para el producto serializado.`;
            }
          }

          items.push({
            productoId: pid || '',
            cantidadRecibida: cant,
            series
          });
        });

        if (validationError) {
          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Error de Validación', validationError, 'error');
          return;
        }

        try {
          await apiFetch(`/compras/${oc.id}/recibir`, {
            method: 'POST',
            body: JSON.stringify({ items })
          });
          modalRecibir.hide();
          await loadInitialData();
          renderComprasTable();
          renderCppTable();

          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Éxito', 'Inventario entrante y seriales actualizados con éxito.', 'success');
        } catch (err) {
          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Error', errorMessage(err), 'error');
        }
      });

    } catch (err) {
      modalContent.innerHTML = `<div class="alert alert-danger m-3">${escapeHtml(errorMessage(err))}</div>`;
    }
  }

  // Open Devolución Modal
  async function openDevolverMercancia(id: string) {
    const modalContent = requireElement('devolver-mercancia-content', HTMLDivElement);
    modalContent.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary" role="status"></div></div>`;
    modalDevolver.show();

    try {
      const oc = compras.find(c => c.id === id);
      if (!oc) throw new Error('Orden no encontrada');

      const shortId = oc.id.split('-')[0].toUpperCase();

      modalContent.innerHTML = `
        <form id="form-devolver-oc">
          <input type="hidden" id="dev-compra-id" value="${oc.id}">
          <div class="modal-header">
            <h5 class="modal-title">Devolución de Mercancía: <strong>OC-${shortId}</strong></h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <p class="text-secondary small mb-3">Ingrese las cantidades de mercancía que se devolverán al proveedor. Se descontarán del almacén de la sede: <strong>${escapeHtml(oc.sede ? oc.sede.nombre : 'N/A')}</strong>.</p>
            <table data-m-cards class="table table-sm table-striped">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th class="text-center">Recibidas</th>
                  <th class="text-center" style="width: 140px;">Cantidad a Devolver</th>
                </tr>
              </thead>
              <tbody>
                ${oc.items.filter(item => Number(item.cantidadRecibida) > 0).map(item => {
                  const maxPosible = item.cantidadRecibida;
                  const isSerialized = item.producto.tieneNumeroSerie;
                  return `
                    <tr class="align-middle">
                      <td data-m="title">
                        <strong>${escapeHtml(item.producto.nombre)}</strong>
                        <div class="mt-2 form-check form-switch small">
                          <input class="form-check-input switch-devolver-seriales" type="checkbox" data-pid="${item.productoId}" ${isSerialized ? 'checked' : ''}>
                          <label class="form-check-label text-secondary fw-semibold">Ingresar Seriales / IMEIs a Devolver</label>
                        </div>
                        <div class="mt-2 container-series-dev-input ${isSerialized ? '' : 'd-none'}" data-pid="${item.productoId}">
                          <textarea class="form-control form-control-sm input-devolver-series" 
                                    data-pid="${item.productoId}" 
                                    rows="4" 
                                    placeholder="Escriba o escanee los seriales a devolver (uno por línea o comas)…" spellcheck="false" ${isSerialized ? 'required' : ''}></textarea>
                          <div class="small text-secondary mt-1"><span class="badge bg-danger-lt counter-series-dev" data-pid="${item.productoId}">0</span> de <span class="badge bg-secondary-lt max-series-dev" data-pid="${item.productoId}">0</span> seriales ingresados</div>
                        </div>
                      </td>
                      <td data-m="meta" data-m-label="Recibidas" class="text-center text-success fw-bold">${item.cantidadRecibida}</td>
                      <td data-m="field" data-m-label="Devolver" class="text-center">
                        <input type="number" class="form-control form-control-sm input-devolver-cant" 
                                data-pid="${item.productoId}" 
                                value="0" 
                                min="0" 
                                max="${maxPosible}" required>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-link link-secondary" data-bs-dismiss="modal">Cancelar</button>
            <button type="submit" class="btn btn-danger ms-auto"><i class="ti ti-arrow-back me-1"></i>Procesar Devolución</button>
          </div>
        </form>
      `;

      // Listeners
      const modalForm = requireElement('form-devolver-oc', HTMLFormElement);
      
      modalForm.querySelectorAll<HTMLInputElement>('.switch-devolver-seriales').forEach(sw => {
        sw.addEventListener('change', (e) => {
          const pid = sw.dataset.pid;
          const container = requireSelector(`.container-series-dev-input[data-pid="${pid}"]`, HTMLElement, modalForm);
          const textarea = requireSelector(`.input-devolver-series[data-pid="${pid}"]`, HTMLTextAreaElement, modalForm);
          if (sw.checked) {
            container.classList.remove('d-none');
            textarea.required = true;
          } else {
            container.classList.add('d-none');
            textarea.required = false;
            textarea.value = String('');
            const counterBadge = modalForm.querySelector(`.counter-series-dev[data-pid="${pid}"]`);
            if (counterBadge) counterBadge.textContent = String('0');
          }
        });
      });

      modalForm.querySelectorAll<HTMLInputElement>('.input-devolver-cant').forEach(input => {
        input.addEventListener('input', (e) => {
          const pid = input.dataset.pid;
          const maxBadge = modalForm.querySelector(`.max-series-dev[data-pid="${pid}"]`);
          if (maxBadge) {
            maxBadge.textContent = String(eventField(e).value);
          }
        });
      });

      modalForm.querySelectorAll<HTMLTextAreaElement>('.input-devolver-series').forEach(textarea => {
        textarea.addEventListener('input', (e) => {
          const pid = textarea.dataset.pid;
          const counterBadge = modalForm.querySelector(`.counter-series-dev[data-pid="${pid}"]`);
          if (counterBadge) {
            const text = eventField(e).value;
            const count = text.split(/[\n,]+/).map(s => s.trim()).filter(s => s.length > 0).length;
            counterBadge.textContent = String(count);
          }
        });
      });

      // Submit Devolución
      modalForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const inputs = modalForm.querySelectorAll<HTMLInputElement>('.input-devolver-cant');
        const items: DevolucionCompra[] = [];
        let validationError = null;
        let totalDevuelto = 0;

        inputs.forEach(input => {
          const pid = input.dataset.pid;
          const cant = Number(input.value || '0');
          if (!Number.isSafeInteger(cant) || cant < 0) { validationError = 'Indique cantidades enteras; para cables son metros completos.'; return; }
          if (cant > 0) {
            totalDevuelto += cant;
            const switchSeries = requireSelector(`.switch-devolver-seriales[data-pid="${pid}"]`, HTMLInputElement, modalForm);
            const seriesTextarea = requireSelector(`.input-devolver-series[data-pid="${pid}"]`, HTMLTextAreaElement, modalForm);
            let series: string[] = [];
            
            if (switchSeries && switchSeries.checked && seriesTextarea) {
              const textVal = seriesTextarea.value.trim();
              series = textVal.split(/[\n,]+/).map(s => s.trim()).filter(s => s.length > 0);
              if (series.length !== cant) {
                validationError = `Debe ingresar exactamente ${cant} seriales para el producto serializado.`;
              }
            }

            items.push({
              productoId: pid || '',
              cantidadDevolver: cant,
              series
            });
          }
        });

        if (totalDevuelto === 0) {
          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Error de Validación', 'Debe especificar al menos un ítem con cantidad mayor a 0 para devolver.', 'error');
          return;
        }

        if (validationError) {
          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Error de Validación', validationError, 'error');
          return;
        }

        try {
          await apiFetch(`/compras/${oc.id}/devolver`, {
            method: 'POST',
            body: JSON.stringify({ items })
          });
          modalDevolver.hide();
          await loadInitialData();
          renderComprasTable();
          renderCppTable();

          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Éxito', 'Mercancía devuelta e inventario actualizado con éxito.', 'success');
        } catch (err) {
          const { showToast } = await import('../utils/toast.js').catch(() => ({ showToast: alert }));
          showToast('Error', errorMessage(err), 'error');
        }
      });

    } catch (err) {
      modalContent.innerHTML = `<div class="alert alert-danger m-3">${escapeHtml(errorMessage(err))}</div>`;
    }
  }

  // Open Ver Compra Modal
  function openVerCompra(id: string) {
    const modalContent = requireElement('ver-compra-content', HTMLDivElement);
    const oc = compras.find(c => c.id === id);
    if (!oc) return;

    const shortId = oc.id.split('-')[0].toUpperCase();
    let badgeClass = 'bg-warning-lt';
    if (oc.estado === 'recibida') badgeClass = 'bg-success-lt';
    else if (oc.estado === 'parcial') badgeClass = 'bg-blue-lt';
    else if (oc.estado === 'cancelada') badgeClass = 'bg-danger-lt';

    let payBadge = 'bg-danger-lt';
    if (oc.estadoPago === 'pagado') payBadge = 'bg-success-lt';
    else if (oc.estadoPago === 'abono_parcial') payBadge = 'bg-warning-lt';

    modalContent.innerHTML = `
      <div class="modal-header">
        <h5 class="modal-title">Detalle de Orden de Compra: <strong>OC-${shortId}</strong></h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div class="row mb-3">
          <div class="col-md-6">
            <div class="text-secondary small">Proveedor</div>
            <div class="fw-bold">${escapeHtml(oc.proveedor ? oc.proveedor.nombre : 'N/A')}</div>
            ${oc.proveedor && oc.proveedor.nit ? `<div class="text-secondary small">NIT: ${oc.proveedor.nit}</div>` : ''}
          </div>
          <div class="col-md-6 text-md-end">
            <div class="text-secondary small">Sede Destino</div>
            <div class="fw-bold">${escapeHtml(oc.sede ? oc.sede.nombre : 'N/A')}</div>
            <div class="text-secondary small">Registrada por: ${escapeHtml(oc.usuario ? oc.usuario.nombre : 'N/A')}</div>
          </div>
        </div>
        <div class="row mb-4 border-top border-bottom py-2 bg-light">
          <div class="col-6 col-md-3">
            <div class="text-secondary small">Fecha Emisión</div>
            <div class="fw-bold">${new Date(oc.createdAt).toLocaleDateString()}</div>
          </div>
          <div class="col-6 col-md-3">
            <div class="text-secondary small">Estado Mercancía</div>
            <div><span class="badge ${badgeClass}">${oc.estado.toUpperCase()}</span></div>
          </div>
          <div class="col-6 col-md-3">
            <div class="text-secondary small">Estado Pago</div>
            <div><span class="badge ${payBadge}">${oc.estadoPago.toUpperCase()}</span></div>
          </div>
          <div class="col-6 col-md-3 text-end">
            <div class="text-secondary small">Saldo Pendiente</div>
            <div class="fw-bold text-danger">${formatter.format(Number(oc.saldoPendiente))}</div>
          </div>
        </div>

        <h6 class="mb-2">Productos en esta Orden</h6>
        <div class="table-responsive mb-3">
          <table data-m-cards class="table table-sm table-striped">
            <thead>
              <tr>
                <th>Producto</th>
                <th class="text-center">Cant. Pedida</th>
                <th class="text-center">Cant. Recibida</th>
                <th class="text-end">Costo Unitario</th>
                <th class="text-end">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${oc.items.map(item => `
                <tr>
                  <td data-m="title">
                    <div><strong>${escapeHtml(item.producto ? item.producto.nombre : 'N/A')}</strong></div>
                    ${item.producto && item.producto.codigoBarras ? `<div class="text-secondary small">${escapeHtml(item.producto.codigoBarras)}</div>` : ''}
                  </td>
                  <td data-m="meta" data-m-label="Pedidas" class="text-center">${item.cantidadPedida} ${labelUnidadMedida(item.producto?.unidadMedida)}</td>
                  <td data-m="status" data-m-label="Recibidas" class="text-center text-blue fw-bold">${item.cantidadRecibida}</td>
                  <td data-m="note" data-m-label="Costo unitario" class="text-end">${formatter.format(Number(item.precioUnitario))}</td>
                  <td data-m="value" class="text-end fw-bold">${formatter.format(Number(item.cantidadPedida * Number(item.precioUnitario)))}</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr>
                <td data-m="title" colspan="4" class="text-end fw-bold">TOTAL:</td>
                <td data-m="value" class="text-end fw-bold text-primary">${formatter.format(Number(oc.total))}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <h6 class="mb-2 mt-4"><i class="ti ti-cash me-1"></i> Historial de pagos y origen del dinero</h6>
        ${renderHistorialPagosHtml(oc.pagos)}

        ${oc.observaciones ? `
          <div class="mb-3">
            <div class="text-secondary small">Observaciones:</div>
            <p class="mb-0 text-secondary italic small">${escapeHtml(oc.observaciones)}</p>
          </div>
        ` : ''}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary ms-auto" data-bs-dismiss="modal">Cerrar</button>
      </div>
    `;

    modalVer.show();
  }

  // Open Registrar Pago Account
  function openAbonarCuenta(id: string) {
    const oc = compras.find(c => c.id === id);
    if (!oc) return;

    requireElement('pago-compra-id', HTMLInputElement).value = String(oc.id);
    requireElement('pago-prov-nombre', HTMLInputElement).value = String(oc.proveedor ? oc.proveedor.nombre : 'N/A');
    requireElement('pago-total-compra', HTMLInputElement).value = String(formatter.format(Number(oc.total)));
    requireElement('pago-saldo-actual', HTMLInputElement).value = String(formatter.format(Number(oc.saldoPendiente)));
    requireElement('pago-monto-input', HTMLInputElement).value = String(oc.saldoPendiente);
    requireElement('pago-monto-input', HTMLInputElement).setAttribute('max', oc.saldoPendiente);
    requireElement('pago-fuente-fondos', HTMLSelectElement).value = String('transferencia_empresa');
    requireElement('pago-pagado-por', HTMLInputElement).value = String('');
    requireElement('pago-referencia', HTMLInputElement).value = String('');
    document.getElementById('pago-fuente-fondos')?.dispatchEvent(new Event('change'));

    modalPagar.show();
  }

  // Submit Pago Cuenta
  requireElement('form-pagar-cuenta', HTMLFormElement).addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = requireElement('pago-compra-id', HTMLInputElement).value;
    const monto = requireElement('pago-monto-input', HTMLInputElement).value;
    const fuenteFondos = requireElement('pago-fuente-fondos', HTMLSelectElement).value;
    const pagadoPor = requireElement('pago-pagado-por', HTMLInputElement).value.trim();
    const referencia = requireElement('pago-referencia', HTMLInputElement).value.trim();

    try {
      const res = await apiRequired<{message: string}>(`/compras/${id}/pago`, {
        method: 'PUT',
        body: JSON.stringify({ monto, fuenteFondos, pagadoPor: pagadoPor || null, referencia: referencia || null })
      });
      modalPagar.hide();
      alert(res.message || 'Pago registrado correctamente.');
      await loadInitialData();
      renderComprasTable();
      renderCppTable();
    } catch (err) {
      alert('Error al procesar pago: ' + errorMessage(err));
    }
  });

  const pagoFuenteSelect = requireElement('pago-fuente-fondos', HTMLSelectElement);
  const pagoHintCaja = requireElement('pago-hint-caja', HTMLDivElement);
  const pagoHintExterno = requireElement('pago-hint-externo', HTMLDivElement);
  if (pagoFuenteSelect) {
    const updatePagoHints = () => {
      const esCaja = pagoFuenteSelect.value === 'caja_efectivo';
      pagoHintCaja?.classList.toggle('d-none', !esCaja);
      pagoHintExterno?.classList.toggle('d-none', esCaja);
    };
    pagoFuenteSelect.addEventListener('change', updatePagoHints);
    updatePagoHints();
  }
  watchDataChanges(container, ["productos","proveedores","compras"], async () => {
    await loadInitialData(); renderComprasTable(); renderCppTable(); if (modalProductoEl?.classList.contains('show')) renderProductoPicker(searchProd?.value || '');
  }, { allowDuringModal: true });

}

export function destroyCompras() {
  destroyBarcodeScanner();
  if (comprasKeydownHandler) {
    document.removeEventListener('keydown', comprasKeydownHandler);
    comprasKeydownHandler = null;
  }
}

