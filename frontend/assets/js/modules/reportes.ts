import { etiqueta } from '../utils/etiquetas.js';
import { escapeHtml } from '../utils/html.js';
import type { SedeDTO } from '../../../../shared/contracts';
import type { CuentaDTO, CuentaPagarDTO, CarteraResumen, CuentasPagarResumen, FlujoCaja, MetodoVentaResumen, ProductoVentaResumen, InventarioValorizado } from '../types/finance.js';
interface ReportFilters { sede: string; desde: string; hasta: string; }
type CsvColumn<T> = { label: string } & ({ key: keyof T; value?: never } | { key?: never; value: (row: T) => unknown });
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { erpHeader } from '../utils/module-shell.js';
import { showToast } from '../utils/toast.js';

function defaultDateRange(days = 30) {
  const hasta = new Date();
  const desde = new Date();
  desde.setDate(desde.getDate() - days);
  return {
    desde: desde.toISOString().split('T')[0],
    hasta: hasta.toISOString().split('T')[0]
  };
}

function buildQuery(params: Partial<ReportFilters>) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== '' && v != null) q.set(k, v);
  });
  const s = q.toString();
  return s ? `?${s}` : '';
}

function downloadCsv<T>(filename: string, rows: readonly T[], columns: readonly CsvColumn<T>[]) {
  const escape = (val: unknown) => {
    const str = val == null ? '' : String(val);
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const header = columns.map(c => escape(c.label)).join(',');
  const lines = rows.map(row =>
    columns.map(c => escape(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(',')
  );
  const blob = new Blob(['\uFEFF' + [header, ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

let chartFlujo: InstanceType<typeof Chart> | null = null;
export function destroyReportes(): void {
  chartFlujo?.destroy();
  chartFlujo = null;
}

export async function initReportes(container: HTMLElement) {
  const usuario = requireUsuario();
  const allowed = ['admin', 'superadmin', 'gerente_sede', 'contador'].includes(usuario.rol);
  if (!allowed) {
    container.innerHTML = `<div class="container-xl erp-module py-5"><div class="alert alert-danger">No tiene permisos para ver reportes.</div></div>`;
    return;
  }

  const needsSede = !usuario.sedeId || ['admin', 'superadmin'].includes(usuario.rol);
  let sedes: SedeDTO[] = [];
  if (needsSede) {
    sedes = (await apiFetch<SedeDTO[]>('/config/sedes').catch(() => [])) ?? [];
  }

  const { desde, hasta } = defaultDateRange();
  const formatter = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

  container.innerHTML = `
    <div class="container-xl erp-module">
      ${erpHeader({
        title: 'Reportes',
        subtitle: 'Cartera, flujo de caja, ventas e inventario valorizado'
      })}

      <div class="card mb-2 erp-filter-card">
        <div class="card-body">
          <div class="row g-2 align-items-end">
            ${needsSede ? `
            <div class="col-md-3">
              <label class="form-label">Sede</label>
              <select id="rep-sede" class="form-select">
                <option value="">Todas</option>
                ${sedes.map(s => `<option value="${s.id}">${escapeHtml(s.nombre)}</option>`).join('')}
              </select>
            </div>` : ''}
            <div class="col-md-2">
              <label class="form-label">Desde</label>
              <input type="date" id="rep-desde" class="form-control" value="${desde}">
            </div>
            <div class="col-md-2">
              <label class="form-label">Hasta</label>
              <input type="date" id="rep-hasta" class="form-control" value="${hasta}">
            </div>
            <div class="col-md-2">
              <button type="button" class="btn btn-primary w-100" id="btn-rep-refresh"><i class="ti ti-refresh me-1"></i>Actualizar</button>
            </div>
            <div class="col-md-2">
              <button type="button" class="btn btn-outline-secondary w-100" id="btn-rep-export"><i class="ti ti-download me-1"></i>Exportar CSV</button>
            </div>
          </div>
        </div>
      </div>

      <ul class="nav nav-tabs mb-2" role="tablist">
        <li class="nav-item"><button class="nav-link active" data-bs-toggle="tab" data-bs-target="#rep-tab-cartera" type="button">Cartera</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#rep-tab-cpp" type="button">Cuentas por pagar</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#rep-tab-flujo" type="button">Flujo de caja</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#rep-tab-ventas" type="button">Ventas</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#rep-tab-inventario" type="button">Inventario</button></li>
      </ul>

      <div class="tab-content">
        <div class="tab-pane fade show active" id="rep-tab-cartera">
          <div class="row g-3 mb-3 m-kpis" id="rep-cartera-kpis"></div>
          <div class="card erp-table-panel"><div class="table-responsive"><table data-m-scroll class="table table-vcenter card-table"><thead><tr>
            <th>Cliente</th><th>Factura</th><th>Vencimiento</th><th class="text-end">Saldo</th><th>Estado</th><th class="text-center">Mora</th>
          </tr></thead><tbody id="rep-cartera-body"><tr><td colspan="6" class="text-center py-4 text-secondary">Cargando…</td></tr></tbody></table></div></div>
        </div>
        <div class="tab-pane fade" id="rep-tab-cpp">
          <div class="card erp-table-panel"><div class="table-responsive"><table data-m-scroll class="table table-vcenter card-table"><thead><tr>
            <th>OC</th><th>Proveedor</th><th>Vencimiento</th><th class="text-end">Saldo</th><th class="text-center">Mora</th>
          </tr></thead><tbody id="rep-cpp-body"><tr><td colspan="5" class="text-center py-4 text-secondary">Cargando…</td></tr></tbody></table></div></div>
        </div>
        <div class="tab-pane fade" id="rep-tab-flujo">
          <div class="row g-3 mb-3 m-kpis" id="rep-flujo-kpis"></div>
          <div class="card card-body"><canvas id="chart-rep-flujo" height="120"></canvas></div>
        </div>
        <div class="tab-pane fade" id="rep-tab-ventas">
          <div class="row g-3">
            <div class="col-lg-5"><div class="card"><div class="card-header"><h3 class="card-title">Por método de pago</h3></div><div class="card-body p-0"><table data-m-scroll class="table table-vcenter mb-0"><thead><tr><th>Método</th><th class="text-end">Total</th></tr></thead><tbody id="rep-metodos-body"></tbody></table></div></div></div>
            <div class="col-lg-7"><div class="card"><div class="card-header"><h3 class="card-title">Top productos</h3></div><div class="card-body p-0"><table data-m-scroll class="table table-vcenter mb-0"><thead><tr><th>Producto</th><th class="text-end">Unidades</th><th class="text-end">Ingresos</th></tr></thead><tbody id="rep-top-body"></tbody></table></div></div></div>
          </div>
        </div>
        <div class="tab-pane fade" id="rep-tab-inventario">
          <div class="row g-3 mb-3 m-kpis" id="rep-inv-kpis"></div>
          <div class="card erp-table-panel"><div class="table-responsive"><table data-m-scroll class="table table-vcenter card-table table-sm"><thead><tr>
            <th>Producto</th><th>Sede</th><th class="text-end">Cant.</th><th class="text-end">Valor costo</th><th class="text-end">Valor venta</th>
          </tr></thead><tbody id="rep-inv-body"></tbody></table></div></div>
        </div>
      </div>
    </div>
  `;

  let lastCartera: CuentaDTO[] = [];
  let lastCpp: CuentaPagarDTO[] = [];
  let activeTab = 'cartera';

  const filters = () => ({
    sede: document.querySelector<HTMLSelectElement>('#rep-sede')?.value || usuario.sedeId || '',
    desde: requireElement('rep-desde', HTMLInputElement).value,
    hasta: requireElement('rep-hasta', HTMLInputElement).value
  });

  document.querySelectorAll('[data-bs-toggle="tab"]').forEach(tab => {
    tab.addEventListener('shown.bs.tab', (e) => {
      if (!(e.currentTarget instanceof Element)) return;
      const id = e.currentTarget.getAttribute('data-bs-target') || '';
      if (id.includes('cartera')) activeTab = 'cartera';
      else if (id.includes('cpp')) activeTab = 'cpp';
      else if (id.includes('flujo')) activeTab = 'flujo';
      else if (id.includes('ventas')) activeTab = 'ventas';
      else if (id.includes('inventario')) activeTab = 'inventario';
      syncExportButton();
      if (!cargadas.has(activeTab)) void loadTab(activeTab);
    });
  });

  // Solo Cartera y Cuentas por pagar exportan CSV: el botón lo indica en vez de un alert.
  function syncExportButton() {
    const btn = document.getElementById('btn-rep-export');
    if (!(btn instanceof HTMLButtonElement)) return;
    const disponible = activeTab === 'cartera' || activeTab === 'cpp';
    btn.disabled = !disponible;
    btn.title = disponible ? 'Descargar CSV de esta pestaña' : 'CSV disponible en Cartera y Cuentas por pagar';
  }

  async function loadCartera(q: ReportFilters) {
    const data = await apiFetch<CarteraResumen>(`/analytics/finanzas/cartera${buildQuery({ sede: q.sede })}`);
    if (!data) throw new Error("El reporte no contiene datos.");
    lastCartera = data.items || [];
    requireElement('rep-cartera-kpis', HTMLDivElement).innerHTML = `
      <div class="col-md-4"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Total pendiente</div><div class="h2 mb-0">${formatter.format(data.totalPendiente)}</div></div></div></div>
      <div class="col-md-4"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Vencida</div><div class="h2 mb-0 text-danger">${formatter.format(data.totalVencida)}</div></div></div></div>
      <div class="col-md-4"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Al día</div><div class="h2 mb-0 text-success">${formatter.format(data.totalAlDia)}</div></div></div></div>
    `;
    const tbody = requireElement('rep-cartera-body', HTMLTableSectionElement);
    if (!lastCartera.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center py-4 text-secondary">Sin cuentas pendientes.</td></tr>';
      return;
    }
    tbody.innerHTML = lastCartera.map(r => `
      <tr>
        <td>${escapeHtml(r.cliente?.nombre || '—')}</td>
        <td>${escapeHtml(r.factura?.numeroFactura || '—')}</td>
        <td>${new Date(r.fechaVencimiento).toLocaleDateString()}</td>
        <td class="text-end fw-bold">${formatter.format(Number(r.saldoPendiente))}</td>
        <td><span class="badge ${r.estado === 'vencida' ? 'bg-red-lt' : 'bg-green-lt'}">${etiqueta(r.estado)}</span></td>
        <td class="text-center">${r.diasVencido > 0 ? r.diasVencido + ' d' : '—'}</td>
      </tr>
    `).join('');
  }

  async function loadCpp(q: ReportFilters) {
    const data = await apiFetch<CuentasPagarResumen>(`/analytics/finanzas/cuentas-por-pagar${buildQuery({ sede: q.sede })}`);
    if (!data) throw new Error("El reporte no contiene datos.");
    lastCpp = data.items || [];
    const tbody = requireElement('rep-cpp-body', HTMLTableSectionElement);
    if (!lastCpp.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-secondary">Sin cuentas por pagar.</td></tr>';
      return;
    }
    tbody.innerHTML = lastCpp.map(r => `
      <tr>
        <td>${r.numeroOrden || r.id?.slice(0, 8)}</td>
        <td>${escapeHtml(r.proveedor?.nombre || '—')}</td>
        <td class="${r.diasVencido > 0 ? 'text-danger fw-bold' : ''}">${r.fechaVencimientoPago ? new Date(r.fechaVencimientoPago).toLocaleDateString() : '—'}</td>
        <td class="text-end fw-bold text-danger">${formatter.format(Number(r.saldoPendiente))}</td>
        <td class="text-center">${r.diasVencido > 0 ? r.diasVencido + ' d' : 'Al día'}</td>
      </tr>
    `).join('');
  }

  async function loadFlujo(q: ReportFilters) {
    const data = await apiFetch<FlujoCaja>(`/analytics/finanzas/flujo-caja${buildQuery(q)}`);
    if (!data) throw new Error("El reporte no contiene datos.");
    requireElement('rep-flujo-kpis', HTMLDivElement).innerHTML = `
      <div class="col-md-3"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Ingresos</div><div class="h3 text-success mb-0">${formatter.format(data.ingresos)}</div></div></div></div>
      <div class="col-md-3"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Egresos</div><div class="h3 text-danger mb-0">${formatter.format(data.egresosTotal)}</div></div></div></div>
      <div class="col-md-3"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Neto</div><div class="h3 mb-0 ${data.neto >= 0 ? 'text-success' : 'text-danger'}">${formatter.format(data.neto)}</div></div></div></div>
    `;
    const canvas = requireElement('chart-rep-flujo', HTMLCanvasElement);
    if (!(canvas instanceof HTMLCanvasElement) || typeof Chart === 'undefined') return;
    if (chartFlujo) chartFlujo.destroy();
    chartFlujo = new Chart(canvas, {
      type: 'line',
      data: {
        labels: (data.serie || []).map(s => s.fecha),
        datasets: [{
          label: 'Ingresos',
          data: (data.serie || []).map(s => s.ingresos),
          borderColor: getComputedStyle(document.documentElement).getPropertyValue('--color-success').trim() || '#16a34a',
          tension: 0.3,
          fill: false
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx: { parsed: { y: number } }) => ` Ingresos: ${formatter.format(Number(ctx.parsed.y) || 0)}` } }
        },
        scales: { y: { min: 0, ticks: { precision: 0, callback: (v: number | string) => formatter.format(Number(v)) } } }
      }
    });
  }

  async function loadVentas(q: ReportFilters) {
    const [metodos, top] = await Promise.all([
      apiFetch<MetodoVentaResumen[]>(`/analytics/ventas/por-metodo-pago${buildQuery(q)}`),
      apiFetch<ProductoVentaResumen[]>(`/analytics/ventas/top-productos${buildQuery(q)}`)
    ]);
    requireElement('rep-metodos-body', HTMLTableSectionElement).innerHTML = ((metodos ?? [])).map(m => `
      <tr><td>${m.metodo}</td><td class="text-end fw-bold">${formatter.format(m.total)}</td></tr>
    `).join('') || '<tr><td colspan="2" class="text-center py-3 text-secondary">Sin datos</td></tr>';
    requireElement('rep-top-body', HTMLTableSectionElement).innerHTML = ((top ?? [])).map(p => `
      <tr><td>${escapeHtml(p.nombre)}</td><td class="text-end">${p.unidades}</td><td class="text-end fw-bold">${formatter.format(p.ingresos)}</td></tr>
    `).join('') || '<tr><td colspan="3" class="text-center py-3 text-secondary">Sin datos</td></tr>';
  }

  async function loadInventario(q: ReportFilters) {
    const data = await apiFetch<InventarioValorizado>(`/analytics/inventario/valorizado${buildQuery({ sede: q.sede })}`);
    if (!data) throw new Error("El reporte no contiene datos.");
    requireElement('rep-inv-kpis', HTMLDivElement).innerHTML = `
      <div class="col-md-4"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Valor costo</div><div class="h3 mb-0">${formatter.format(data.valorCosto)}</div></div></div></div>
      <div class="col-md-4"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Valor venta</div><div class="h3 mb-0">${formatter.format(data.valorVenta)}</div></div></div></div>
      <div class="col-md-4"><div class="card card-sm"><div class="card-body"><div class="text-secondary small">Margen potencial</div><div class="h3 mb-0 text-primary">${formatter.format(data.margenPotencial)}</div></div></div></div>
    `;
    const tbody = requireElement('rep-inv-body', HTMLTableSectionElement);
    const items = (data.items || []).filter(i => i.cantidad > 0).slice(0, 100);
    tbody.innerHTML = items.length ? items.map(i => `
      <tr><td>${escapeHtml(i.nombre)}</td><td>${i.sede}</td><td class="text-end">${i.cantidad}</td><td class="text-end">${formatter.format(i.valorCosto)}</td><td class="text-end">${formatter.format(i.valorVenta)}</td></tr>
    `).join('') : '<tr><td colspan="5" class="text-center py-4 text-secondary">Sin stock.</td></tr>';
  }

  // Cada pestaña se consulta al abrirla; "Actualizar" y los cambios de datos recargan la visible.
  const cargadas = new Set<string>();
  const loaders: Record<string, (q: ReportFilters) => Promise<void>> = {
    cartera: loadCartera, cpp: loadCpp, flujo: loadFlujo, ventas: loadVentas, inventario: loadInventario
  };
  async function loadTab(tab: string) {
    cargadas.add(tab);
    try {
      await loaders[tab]?.(filters());
    } catch (err) {
      cargadas.delete(tab);
      showToast('No se pudo cargar el reporte', errorMessage(err), 'error');
    }
  }

  async function refreshAll() {
    cargadas.clear();
    await loadTab(activeTab);
  }

  requireElement('btn-rep-refresh', HTMLButtonElement).addEventListener('click', refreshAll);
  requireElement('btn-rep-export', HTMLButtonElement).addEventListener('click', () => {
    const fecha = new Date().toISOString().split('T')[0];
    if (activeTab === 'cartera') {
      downloadCsv(`cartera_${fecha}.csv`, lastCartera, [
        { label: 'Cliente', value: r => r.cliente?.nombre },
        { label: 'Factura', value: r => r.factura?.numeroFactura },
        { label: 'Vencimiento', value: r => r.fechaVencimiento },
        { label: 'Saldo', key: 'saldoPendiente' },
        { label: 'Estado', key: 'estado' },
        { label: 'Días mora', key: 'diasVencido' }
      ]);
    } else if (activeTab === 'cpp') {
      downloadCsv(`cpp_${fecha}.csv`, lastCpp, [
        { label: 'OC', key: 'numeroOrden' },
        { label: 'Proveedor', value: r => r.proveedor?.nombre },
        { label: 'Vencimiento', value: r => r.fechaVencimientoPago },
        { label: 'Saldo', key: 'saldoPendiente' },
        { label: 'Días vencido', key: 'diasVencido' }
      ]);
    }
  });

  syncExportButton();
  await refreshAll();
  watchDataChanges(container, ["ventas","compras","cartera","facturas","inventario","series","caja","instalaciones","reparaciones"], async () => {
    await refreshAll();
  });

}
