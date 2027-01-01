import type { InventarioExternoDTO, InventarioExternoEstado, InventarioExternoItem } from '../../../../shared/contracts.js';
import { apiRequired } from './api-required.js';
import { debounce } from './debounce.js';
import { requireElement } from './dom.js';
import { errorMessage } from './errors.js';
import { escapeHtml } from './html.js';
import { formatStockUnidad } from './unidad-medida.js';

/** La pestaña nace oculta: solo se muestra si el servidor tiene configurado un inventario externo. */
export function externoTabHtml(): string {
  return `<li id="inv-externo-item" class="nav-item d-none" role="presentation"><a id="inv-externo-tab" href="#tab-inventario-externo" class="nav-link" data-bs-toggle="tab" aria-selected="false" role="tab" tabindex="-1"><i class="ti ti-building-store me-1" aria-hidden="true"></i><span id="inv-externo-tab-nombre"></span></a></li>`;
}

export function externoPanelHtml(): string {
  return `<div class="tab-pane" id="tab-inventario-externo" role="tabpanel" aria-labelledby="inv-externo-tab">
    <section class="inv-investment" aria-label="Inventario externo, solo consulta">
      <div class="inv-investment-toolbar">
        <div><h2 class="h3 mb-1" id="inv-externo-titulo"></h2><p class="text-secondary mb-0">Solo consulta · estos productos no se pueden vender ni editar desde aquí</p></div>
      </div>
      <div class="card erp-filter-card mb-3" role="search"><div class="card-body"><div class="row g-2 align-items-end">
        <div class="col-12 col-md-6">
          <label class="form-label" for="inv-externo-buscar">Buscar</label>
          <input type="search" id="inv-externo-buscar" class="form-control" maxlength="100" placeholder="Nombre, código o categoría…" spellcheck="false" autocomplete="off">
        </div>
        <div class="col-auto"><label class="form-check form-switch mb-2"><input type="checkbox" id="inv-externo-con-stock" class="form-check-input"><span class="form-check-label">Solo con existencias</span></label></div>
        <div class="col-auto ms-md-auto"><button type="button" id="inv-externo-actualizar" class="btn btn-outline-secondary"><i class="ti ti-refresh me-1" aria-hidden="true"></i>Actualizar</button></div>
      </div></div></div>
      <div id="inv-externo-estado" class="text-secondary mb-3" role="status" aria-live="polite"></div>
      <div id="inv-externo-contenido" class="card erp-table-panel" hidden>
        <div class="table-responsive"><table data-m-cards class="table table-vcenter card-table mb-0">
          <thead><tr><th>Código</th><th>Producto</th><th>Categoría</th><th class="text-end">Venta</th><th class="text-end">Existencias</th></tr></thead>
          <tbody id="inv-externo-filas"></tbody>
        </table></div>
        <div id="inv-externo-paginacion" class="inv-investment-pagination" hidden>
          <button id="inv-externo-anterior" type="button" class="btn btn-outline-secondary" aria-label="Página anterior">Anterior</button><span id="inv-externo-pagina" class="text-secondary"></span><button id="inv-externo-siguiente" type="button" class="btn btn-outline-secondary" aria-label="Página siguiente">Siguiente</button>
        </div>
      </div>
    </section>
  </div>`;
}

const dinero = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 });

function existenciasHtml(item: InventarioExternoItem): string {
  if (item.cantidad === null) return `<span class="badge bg-secondary-lt">${item.tipo === 'combo' ? 'Combo' : 'Servicio'}</span>`;
  if (item.cantidad <= 0) return '<span class="badge bg-danger-lt">Agotado</span>';
  return `<strong>${escapeHtml(formatStockUnidad(item.cantidad, item.unidadMedida))}</strong>`;
}

export function externoFilasHtml(items: readonly InventarioExternoItem[]): string {
  if (!items.length) return '<tr><td colspan="5" class="text-center text-secondary py-4">No hay productos que coincidan con la búsqueda.</td></tr>';
  return items.map(item => `<tr>
    <td data-m="meta"><code class="small">${escapeHtml(item.codigo)}</code></td>
    <td data-m="title"><strong>${escapeHtml(item.nombre)}</strong></td>
    <td data-m="note">${escapeHtml(item.categoria || 'Sin categoría')}</td>
    <td data-m="value" class="text-end text-nowrap">${escapeHtml(dinero.format(Number(item.precioVenta)))}</td>
    <td data-m="status" class="text-end text-nowrap">${existenciasHtml(item)}</td>
  </tr>`).join('');
}

export function mountInventarioExterno(container: HTMLElement): () => void {
  const pane = container.querySelector<HTMLElement>('#tab-inventario-externo');
  if (!pane) return () => {};
  const tab = requireElement('inv-externo-tab', HTMLAnchorElement);
  const buscar = requireElement('inv-externo-buscar', HTMLInputElement);
  const conStock = requireElement('inv-externo-con-stock', HTMLInputElement);
  const actualizar = requireElement('inv-externo-actualizar', HTMLButtonElement);
  const estado = requireElement('inv-externo-estado', HTMLElement);
  const contenido = requireElement('inv-externo-contenido', HTMLElement);
  const anterior = requireElement('inv-externo-anterior', HTMLButtonElement);
  const siguiente = requireElement('inv-externo-siguiente', HTMLButtonElement);
  const events = new AbortController();
  const options = { signal: events.signal };
  let page = 1, pages = 1, requestId = 0, disposed = false;
  const vigente = (id: number) => !disposed && pane.isConnected && id === requestId;

  const render = (data: InventarioExternoDTO) => {
    page = data.pagination.page; pages = data.pagination.totalPages;
    requireElement('inv-externo-filas', HTMLTableSectionElement).innerHTML = externoFilasHtml(data.items);
    anterior.disabled = page <= 1; siguiente.disabled = page >= pages;
    requireElement('inv-externo-paginacion', HTMLElement).hidden = pages <= 1;
    requireElement('inv-externo-pagina', HTMLElement).textContent = `Página ${page} de ${pages}`;
    estado.className = 'text-secondary mb-3';
    estado.textContent = `${data.pagination.total} producto${data.pagination.total === 1 ? '' : 's'} · Consultado ${new Date(data.consultadoEn).toLocaleString('es-CO')}`;
    contenido.hidden = false;
  };
  const load = async () => {
    const id = ++requestId;
    estado.className = 'text-secondary mb-3'; estado.textContent = 'Consultando…';
    pane.setAttribute('aria-busy', 'true'); anterior.disabled = true; siguiente.disabled = true;
    const params = new URLSearchParams({ page: String(page) });
    if (buscar.value.trim()) params.set('buscar', buscar.value.trim());
    if (conStock.checked) params.set('conStock', '1');
    try {
      const data = await apiRequired<InventarioExternoDTO>(`/inventario/externo?${params}`, { silent: true });
      if (vigente(id)) render(data);
    } catch (error) {
      if (!vigente(id)) return;
      contenido.hidden = true; estado.className = 'alert alert-warning mb-3'; estado.textContent = errorMessage(error);
    } finally { if (vigente(id)) pane.removeAttribute('aria-busy'); }
  };
  const desdeInicio = () => { page = 1; void load(); };
  const alEscribir = debounce(desdeInicio, 350);

  buscar.addEventListener('input', () => alEscribir(), options);
  buscar.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); alEscribir.flush(); } }, options);
  conStock.addEventListener('change', desdeInicio, options);
  actualizar.addEventListener('click', () => void load(), options);
  anterior.addEventListener('click', () => { if (page > 1) { page--; void load(); } }, options);
  siguiente.addEventListener('click', () => { if (page < pages) { page++; void load(); } }, options);
  // Se consulta cada vez que se abre: las existencias de la otra instancia cambian sin aviso.
  tab.addEventListener('shown.bs.tab', () => void load(), options);

  void apiRequired<InventarioExternoEstado>('/inventario/externo/estado', { silent: true }).then(({ configurado, nombre }) => {
    if (disposed || !pane.isConnected || !configurado) return;
    requireElement('inv-externo-tab-nombre', HTMLElement).textContent = `Inventario ${nombre ?? 'externo'}`;
    requireElement('inv-externo-titulo', HTMLElement).textContent = `Inventario de ${nombre ?? 'otra instancia'}`;
    requireElement('inv-externo-item', HTMLElement).classList.remove('d-none');
  }).catch(() => { /* Sin estado no se muestra la pestaña; el resto del inventario sigue igual. */ });

  return () => { disposed = true; requestId++; alEscribir.cancel(); events.abort(); };
}
