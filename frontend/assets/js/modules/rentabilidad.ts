import type { SedeDTO, SessionUser } from '../../../../shared/contracts';
interface VentaMargen { estado: string; total: string; numeroVenta: string; createdAt: string; sede?: { nombre: string } | null; cliente?: { nombre: string } | null; usuario?: { nombre: string } | null; items?: { cantidad: number; cantidadDevuelta?: number | null; subtotal?: string | number | null; costoUnitario?: string | number | null; producto?: { nombre: string; precioCosto: string; esServicio?: boolean } | null }[]; }
interface OrdenMargen { numeroOrden: string; createdAt: string; updatedAt: string; estado: string; tipoEquipo?: string; marca?: string; modelo?: string; costoManoObra?: string; costoRepuestos?: string; costoMateriales?: string; totalCobrado: string; tecnico?: { nombre: string } | null; sede?: { nombre: string } | null; cliente?: { nombre: string } | null; }
interface ReparacionMargen { orden?: OrdenMargen | null; totalCobrado: string; costoReal: string; }
interface CajaMargen { tipo: string; tipoClass: string; referencia: string; fecha: Date; sede: string; cliente: string; costo: number; total: number; margen: number; }
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { erpHeader } from '../utils/module-shell.js';
import { escapeHtml } from '../utils/html.js';

/**
 * Margen de una venta sin IVA (el IVA no es ingreso del negocio) y descontando
 * las unidades devueltas. El costo es el guardado en la venta; en ventas antiguas
 * (o de productos que no tenían costo) se usa el costo actual del producto.
 */
function margenVenta(v: VentaMargen) {
  let ingreso = 0;
  let costo = 0;
  for (const item of v.items || []) {
    const cantidad = parseInt(String(item.cantidad || 0), 10) || 0;
    if (cantidad <= 0) continue;
    const devuelta = Math.min(cantidad, parseInt(String(item.cantidadDevuelta || 0), 10) || 0);
    const neta = cantidad - devuelta;
    const subtotal = parseFloat(String(item.subtotal ?? 0)) || 0;
    ingreso += (subtotal / cantidad) * neta;
    const costoVenta = parseFloat(String(item.costoUnitario ?? ''));
    const costoUnitario = costoVenta > 0 ? costoVenta : (parseFloat(String(item.producto ? item.producto.precioCosto : 0)) || 0);
    costo += costoUnitario * neta;
  }
  ingreso = Math.round(ingreso * 100) / 100;
  costo = Math.round(costo * 100) / 100;
  return { ingreso, costo, margen: Math.round((ingreso - costo) * 100) / 100 };
}

export async function initRentabilidad(container: HTMLElement) {
  const usuario = requireUsuario();
  const isAdminOrGerente = ['admin', 'superadmin', 'gerente_sede'].includes(usuario.rol);
  const isContador = usuario.rol === 'contador';

  if (!isAdminOrGerente && !isContador) {
    container.innerHTML = `
      <div class="container-xl erp-module py-5">
        <div class="alert alert-danger">
          <h4 class="alert-title">Acceso denegado</h4>
          <div class="text-secondary">No tienes permisos para ver el análisis de rentabilidad.</div>
        </div>
      </div>
    `;
    return;
  }

  let tecnicos: SessionUser[] = [];
  let sedes: SedeDTO[] = [];
  let vendedores: SessionUser[] = [];
  try {
    const allUsers = (await apiFetch<SessionUser[]>('/config/usuarios-operativos').catch(() => [])) ?? [];
    tecnicos = allUsers.filter(u => u.rol === 'tecnico');
    vendedores = allUsers;
    sedes = (await apiFetch<SedeDTO[]>('/config/sedes').catch(() => [])) ?? [];
  } catch (e) {
    console.error('Error al precargar filtros:', e);
  }

  const formatter = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0
  });

  function clampPct(n: number) {
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, n));
  }

  function margenTone(pct: number) {
    if (pct < 0) return 'is-neg';
    if (pct < 20) return 'is-low';
    if (pct < 45) return 'is-mid';
    return 'is-high';
  }

  function renderMargenMeter(pct: number) {
    const p = Number.isFinite(pct) ? pct : 0;
    const width = clampPct(Math.abs(p));
    return `
      <div class="rentab-meter ${margenTone(p)}" title="${p.toFixed(1)}%">
        <div class="rentab-meter__track">
          <div class="rentab-meter__fill" style="--rentab-fill:${width}%"></div>
        </div>
        <span class="rentab-meter__label">${p.toFixed(1)}%</span>
      </div>
    `;
  }

  function renderMargenStrip(el: HTMLElement, {
    ingresos,
    costos,
    margen,
    ingresoLabel = 'Ingresos',
    costoLabel = 'Costos',
    margenLabel = 'Margen neto'
  }: { ingresos: number; costos: number; margen: number; ingresoLabel?: string; costoLabel?: string; margenLabel?: string }) {
    const pct = ingresos > 0 ? (margen / ingresos) * 100 : 0;
    const costShare = ingresos > 0 ? clampPct((costos / ingresos) * 100) : 0;
    const gainShare = margen < 0 ? 0 : (ingresos > 0 ? clampPct((margen / ingresos) * 100) : 0);
    const barCost = margen < 0 ? 100 : costShare;

    el.innerHTML = `
      <div class="rentab-strip" data-tone="${margenTone(pct)}">
        <div class="rentab-strip__equation">
          <div class="rentab-strip__cell">
            <span class="rentab-strip__label">${ingresoLabel}</span>
            <span class="rentab-strip__value">${formatter.format(ingresos)}</span>
          </div>
          <span class="rentab-strip__op" aria-hidden="true">−</span>
          <div class="rentab-strip__cell rentab-strip__cell--cost">
            <span class="rentab-strip__label">${costoLabel}</span>
            <span class="rentab-strip__value">${formatter.format(costos)}</span>
          </div>
          <span class="rentab-strip__op" aria-hidden="true">=</span>
          <div class="rentab-strip__cell rentab-strip__cell--margen">
            <span class="rentab-strip__label">${margenLabel}</span>
            <span class="rentab-strip__value">${formatter.format(margen)}</span>
          </div>
          <div class="rentab-strip__pct">
            <span class="rentab-strip__label">Margen</span>
            <span class="rentab-strip__pct-value">${pct.toFixed(1)}%</span>
          </div>
        </div>
        <div class="rentab-strip__compose" role="img" aria-label="Composición del ingreso: costos y margen">
          <div class="rentab-strip__seg rentab-strip__seg--cost" style="--rentab-seg:${barCost}%"></div>
          <div class="rentab-strip__seg rentab-strip__seg--gain" style="--rentab-seg:${gainShare}%"></div>
        </div>
        <div class="rentab-strip__legend">
          <span><i class="rentab-dot rentab-dot--cost"></i> Costo sobre ingreso</span>
          <span><i class="rentab-dot rentab-dot--gain"></i> Margen sobre ingreso</span>
        </div>
      </div>
    `;

    requestAnimationFrame(() => {
      el.querySelector('.rentab-strip')?.classList.add('is-ready');
    });
  }

  container.innerHTML = `
    <div class="container-xl erp-module rentab">
      ${erpHeader({
        eyebrow: 'Rentabilidad',
        title: 'Márgenes de reparaciones',
        subtitle: 'Solo órdenes entregadas: lo cobrado frente al costo real de repuestos',
        titleId: 'rentabilidad-title',
        subId: 'rentabilidad-subtitle'
      })}

      <div class="rentab-switch d-print-none" role="tablist" aria-label="Vista de rentabilidad">
        <button type="button" class="rentab-switch__btn is-active" id="btn-tab-reparaciones" role="tab" aria-selected="true">
          <i class="ti ti-tool" aria-hidden="true"></i>
          <span>Reparaciones</span>
        </button>
        <button type="button" class="rentab-switch__btn" id="btn-tab-ventas" role="tab" aria-selected="false">
          <i class="ti ti-shopping-cart" aria-hidden="true"></i>
          <span>Ventas POS</span>
        </button>
        <button type="button" class="rentab-switch__btn" id="btn-tab-caja" role="tab" aria-selected="false">
          <i class="ti ti-wallet" aria-hidden="true"></i>
          <span>Caja consolidada</span>
        </button>
      </div>

      <div id="sec-reparaciones" class="rentab-panel">
        <form id="form-filtros-reparaciones" class="rentab-filters d-print-none">
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-tecnico">Técnico</label>
            <select id="filtro-tecnico" class="form-select">
              <option value="">Todos</option>
              ${tecnicos.map(t => `<option value="${t.id}">${escapeHtml(t.nombre)}</option>`).join('')}
            </select>
          </div>
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-desde-rep">Desde</label>
            <input type="date" id="filtro-desde-rep" class="form-control">
          </div>
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-hasta-rep">Hasta</label>
            <input type="date" id="filtro-hasta-rep" class="form-control">
          </div>
          <div class="rentab-filters__action">
            <button type="submit" class="btn btn-primary rentab-filters__submit">
              <i class="ti ti-filter me-1"></i>Aplicar
            </button>
          </div>
        </form>

        <div id="kpis-reparaciones" class="rentab-strip-host"></div>

        <section class="rentab-ledger">
          <header class="rentab-ledger__head">
            <div>
              <h2 class="rentab-ledger__title">Desglose · soporte técnico</h2>
              <p class="rentab-ledger__hint">Cada fila es una orden entregada</p>
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm rentab-print" onclick="window.print()">
              <i class="ti ti-printer me-1"></i>Imprimir
            </button>
          </header>
          <div class="table-responsive">
            <table data-m-scroll class="table table-vcenter rentab-table">
              <thead>
                <tr>
                  <th>Orden</th>
                  <th>Fecha</th>
                  <th>Equipo</th>
                  <th>Técnico</th>
                  <th class="text-end">Mano de obra</th>
                  <th class="text-end">Costo repuestos</th>
                  <th class="text-end">Total cobrado</th>
                  <th class="text-end">Margen</th>
                  <th>Margen %</th>
                </tr>
              </thead>
              <tbody id="reparaciones-table-body"></tbody>
            </table>
          </div>
        </section>
      </div>

      <div id="sec-ventas" class="rentab-panel d-none">
        <form id="form-filtros-ventas" class="rentab-filters d-print-none">
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-sede">Sede</label>
            <select id="filtro-sede" class="form-select">
              <option value="">Todas</option>
              ${sedes.map(s => `<option value="${s.id}">${escapeHtml(s.nombre)}</option>`).join('')}
            </select>
          </div>
          <div class="rentab-filters__field rentab-filters__field--wide">
            <label class="rentab-filters__label" for="filtro-vendedor">Vendedor</label>
            <select id="filtro-vendedor" class="form-select">
              <option value="">Todos</option>
              ${vendedores.map(v => `<option value="${v.id}">${escapeHtml(v.nombre)} (${v.rol})</option>`).join('')}
            </select>
          </div>
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-desde-vta">Desde</label>
            <input type="date" id="filtro-desde-vta" class="form-control">
          </div>
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-hasta-vta">Hasta</label>
            <input type="date" id="filtro-hasta-vta" class="form-control">
          </div>
          <div class="rentab-filters__action">
            <button type="submit" class="btn btn-primary rentab-filters__submit">
              <i class="ti ti-filter me-1"></i>Aplicar
            </button>
          </div>
        </form>

        <div id="kpis-ventas" class="rentab-strip-host"></div>

        <section class="rentab-ledger">
          <header class="rentab-ledger__head">
            <div>
              <h2 class="rentab-ledger__title">Desglose · ventas POS</h2>
              <p class="rentab-ledger__hint">Costo de inventario frente al total de la venta</p>
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm rentab-print" onclick="window.print()">
              <i class="ti ti-printer me-1"></i>Imprimir
            </button>
          </header>
          <div class="table-responsive">
            <table data-m-scroll class="table table-vcenter rentab-table">
              <thead>
                <tr>
                  <th>Venta</th>
                  <th>Fecha</th>
                  <th>Sede</th>
                  <th>Cliente</th>
                  <th>Artículos</th>
                  <th>Vendedor</th>
                  <th class="text-end">Costo</th>
                  <th class="text-end" title="Total vendido sin IVA y descontando devoluciones">Venta neta</th>
                  <th class="text-end">Margen</th>
                  <th>Margen %</th>
                </tr>
              </thead>
              <tbody id="ventas-table-body"></tbody>
            </table>
          </div>
        </section>
      </div>

      <div id="sec-caja" class="rentab-panel d-none">
        <form id="form-filtros-caja" class="rentab-filters d-print-none">
          <div class="rentab-filters__field rentab-filters__field--wide">
            <label class="rentab-filters__label" for="filtro-sede-caja">Sede</label>
            <select id="filtro-sede-caja" class="form-select">
              <option value="">Todas</option>
              ${sedes.map(s => `<option value="${s.id}">${escapeHtml(s.nombre)}</option>`).join('')}
            </select>
          </div>
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-desde-caja">Desde</label>
            <input type="date" id="filtro-desde-caja" class="form-control">
          </div>
          <div class="rentab-filters__field">
            <label class="rentab-filters__label" for="filtro-hasta-caja">Hasta</label>
            <input type="date" id="filtro-hasta-caja" class="form-control">
          </div>
          <div class="rentab-filters__action">
            <button type="submit" class="btn btn-primary rentab-filters__submit">
              <i class="ti ti-filter me-1"></i>Aplicar
            </button>
          </div>
        </form>

        <div id="kpis-caja" class="rentab-strip-host"></div>

        <section class="rentab-ledger">
          <header class="rentab-ledger__head">
            <div>
              <h2 class="rentab-ledger__title">Desglose · caja consolidada</h2>
              <p class="rentab-ledger__hint">Ventas, reparaciones e instalaciones cobradas</p>
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm rentab-print" onclick="window.print()">
              <i class="ti ti-printer me-1"></i>Imprimir
            </button>
          </header>
          <div class="table-responsive">
            <table data-m-scroll class="table table-vcenter rentab-table">
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Referencia</th>
                  <th>Fecha</th>
                  <th>Sede</th>
                  <th>Cliente</th>
                  <th class="text-end">Costo</th>
                  <th class="text-end">Recaudado</th>
                  <th class="text-end">Margen</th>
                  <th>Margen %</th>
                </tr>
              </thead>
              <tbody id="caja-table-body"></tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  `;

  const titleEl = requireElement('rentabilidad-title', HTMLElement);
  const subtitleEl = requireElement('rentabilidad-subtitle', HTMLElement);
  const btnReparaciones = requireElement('btn-tab-reparaciones', HTMLButtonElement);
  const btnVentas = requireElement('btn-tab-ventas', HTMLButtonElement);
  const btnCaja = requireElement('btn-tab-caja', HTMLButtonElement);
  const secReparaciones = requireElement('sec-reparaciones', HTMLDivElement);
  const secVentas = requireElement('sec-ventas', HTMLDivElement);
  const secCaja = requireElement('sec-caja', HTMLDivElement);

  const tbodyReparaciones = requireElement('reparaciones-table-body', HTMLTableSectionElement);
  const kpisReparaciones = requireElement('kpis-reparaciones', HTMLDivElement);
  const tbodyVentas = requireElement('ventas-table-body', HTMLTableSectionElement);
  const kpisVentas = requireElement('kpis-ventas', HTMLDivElement);
  const tbodyCaja = requireElement('caja-table-body', HTMLTableSectionElement);
  const kpisCaja = requireElement('kpis-caja', HTMLDivElement);

  function setTab(active: 'rep' | 'vta' | 'caja') {
    const map = [
      { btn: btnReparaciones, sec: secReparaciones, key: 'rep' },
      { btn: btnVentas, sec: secVentas, key: 'vta' },
      { btn: btnCaja, sec: secCaja, key: 'caja' }
    ];
    map.forEach(({ btn, sec, key }) => {
      const on = key === active;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      sec.classList.toggle('d-none', !on);
    });
  }

  btnReparaciones.addEventListener('click', () => {
    setTab('rep');
    titleEl.textContent = 'Márgenes de reparaciones';
    subtitleEl.textContent = 'Solo órdenes entregadas: lo cobrado frente al costo real de repuestos';
    loadReparacionesReport();
  });

  btnVentas.addEventListener('click', () => {
    setTab('vta');
    titleEl.textContent = 'Márgenes de ventas POS';
    subtitleEl.textContent = 'Precio de venta frente al costo de adquisición del inventario';
    loadVentasReport();
  });

  btnCaja.addEventListener('click', () => {
    setTab('caja');
    titleEl.textContent = 'Márgenes de caja';
    subtitleEl.textContent = 'Margen neto consolidado de ventas, reparaciones e instalaciones';
    loadCajaReport();
  });

  async function loadReparacionesReport() {
    tbodyReparaciones.innerHTML = `<tr><td colspan="9" class="rentab-table__loading"><span class="spinner-border spinner-border-sm text-primary" role="status"></span> Cargando…</td></tr>`;
    kpisReparaciones.innerHTML = '';

    try {
      const tecnico = requireElement('filtro-tecnico', HTMLSelectElement).value;
      const desde = requireElement('filtro-desde-rep', HTMLInputElement).value;
      const hasta = requireElement('filtro-hasta-rep', HTMLInputElement).value;

      const params = [];
      if (tecnico) params.push(`tecnico=${tecnico}`);
      if (desde) params.push(`desde=${desde}`);
      if (hasta) params.push(`hasta=${hasta}`);
      const query = params.length ? `?${params.join('&')}` : '';

      const data = (await apiFetch<ReparacionMargen[]>(`/reparaciones/rentabilidad/reporte${query}`)) ?? [];

      if (data.length === 0) {
        tbodyReparaciones.innerHTML = `<tr><td colspan="9" class="rentab-table__empty">No hay reparaciones entregadas en este período. El cobro se registra al entregar el equipo.</td></tr>`;
        kpisReparaciones.innerHTML = '';
        return;
      }

      let totalCobradoAcum = 0;
      let totalCostoAcum = 0;
      let totalMargenAcum = 0;

      tbodyReparaciones.innerHTML = data.map((r, i) => {
        const orden = r.orden;
        const manoObra = parseFloat(String(orden?.costoManoObra || 0));
        const costoRepuestos = parseFloat(String(orden?.costoRepuestos || 0));
        const cobrado = parseFloat(String(r.totalCobrado || 0));
        const costoReal = parseFloat(String(r.costoReal || 0));
        const margen = cobrado - costoReal;
        const pctMargen = cobrado > 0 ? (margen / cobrado) * 100 : 0;

        totalCobradoAcum += cobrado;
        totalCostoAcum += costoReal;
        totalMargenAcum += margen;

        return `
          <tr style="--rentab-row:${i}">
            <td><strong class="rentab-ref">${escapeHtml(orden?.numeroOrden || 'N/A')}</strong></td>
            <td class="rentab-muted">${orden?.createdAt ? new Date(orden?.createdAt).toLocaleDateString('es-CO') : '—'}</td>
            <td>${escapeHtml([orden?.tipoEquipo, orden?.marca, orden?.modelo].filter(Boolean).join(' ') || '—')}</td>
            <td>${escapeHtml(orden?.tecnico ? orden?.tecnico.nombre : '—')}</td>
            <td class="text-end rentab-num">${formatter.format(manoObra)}</td>
            <td class="text-end rentab-num rentab-num--cost">${formatter.format(costoRepuestos)}</td>
            <td class="text-end rentab-num rentab-num--ink">${formatter.format(cobrado)}</td>
            <td class="text-end rentab-num ${margen >= 0 ? 'rentab-num--gain' : 'rentab-num--loss'}">${formatter.format(margen)}</td>
            <td>${renderMargenMeter(pctMargen)}</td>
          </tr>
        `;
      }).join('');

      renderMargenStrip(kpisReparaciones, {
        ingresos: totalCobradoAcum,
        costos: totalCostoAcum,
        margen: totalMargenAcum,
        ingresoLabel: 'Ingresos',
        costoLabel: 'Costo repuestos',
        margenLabel: 'Margen neto'
      });
    } catch (err) {
      tbodyReparaciones.innerHTML = `<tr><td colspan="9" class="rentab-table__empty text-danger">Error al cargar: ${escapeHtml(errorMessage(err))}</td></tr>`;
      kpisReparaciones.innerHTML = '';
    }
  }

  // Ventas y Caja piden /ventas con los mismos filtros al refrescar juntas: una sola consulta.
  const ventasRecientes = new Map<string, { at: number; promesa: Promise<VentaMargen[]> }>();
  function fetchVentas(query: string): Promise<VentaMargen[]> {
    const hit = ventasRecientes.get(query);
    if (hit && Date.now() - hit.at < 3000) return hit.promesa;
    const promesa = apiFetch<VentaMargen[]>(`/ventas${query}`).then(v => v ?? []);
    ventasRecientes.set(query, { at: Date.now(), promesa });
    promesa.catch(() => ventasRecientes.delete(query));
    return promesa;
  }

  async function loadVentasReport() {
    tbodyVentas.innerHTML = `<tr><td colspan="10" class="rentab-table__loading"><span class="spinner-border spinner-border-sm text-primary" role="status"></span> Cargando…</td></tr>`;
    kpisVentas.innerHTML = '';

    try {
      const SedeId = requireElement('filtro-sede', HTMLSelectElement).value;
      const vendedor = requireElement('filtro-vendedor', HTMLSelectElement).value;
      const desde = requireElement('filtro-desde-vta', HTMLInputElement).value;
      const hasta = requireElement('filtro-hasta-vta', HTMLInputElement).value;

      const params = [];
      if (SedeId) params.push(`sede=${SedeId}`);
      if (vendedor) params.push(`usuario=${vendedor}`);
      if (desde) params.push(`desde=${desde}`);
      if (hasta) params.push(`hasta=${hasta}`);
      const query = params.length ? `?${params.join('&')}` : '';

      const ventas = await fetchVentas(query);
      const ventasValidas = (ventas ?? []).filter(v => v.estado !== 'anulada');

      if (ventasValidas.length === 0) {
        tbodyVentas.innerHTML = `<tr><td colspan="10" class="rentab-table__empty">No hay ventas en este período.</td></tr>`;
        kpisVentas.innerHTML = '';
        return;
      }

      let totalVentasAcum = 0;
      let totalCostoAcum = 0;
      let totalMargenAcum = 0;

      tbodyVentas.innerHTML = ventasValidas.map((v, i) => {
        const { ingreso: totalVenta, costo: costoVenta, margen } = margenVenta(v);
        const itemsInfo = (v.items || []).map(item => {
          const devuelta = parseInt(String(item.cantidadDevuelta || 0), 10) || 0;
          return `${item.cantidad}× ${item.producto ? item.producto.nombre : 'N/A'}${devuelta > 0 ? ` (dev. ${devuelta})` : ''}`;
        }).join(', ');

        const pctMargen = totalVenta > 0 ? (margen / totalVenta) * 100 : 0;

        totalVentasAcum += totalVenta;
        totalCostoAcum += costoVenta;
        totalMargenAcum += margen;

        return `
          <tr style="--rentab-row:${i}">
            <td><strong class="rentab-ref">${escapeHtml(v.numeroVenta || 'N/A')}</strong></td>
            <td class="rentab-muted">${v.createdAt ? new Date(v.createdAt).toLocaleDateString('es-CO') : '—'}</td>
            <td>${escapeHtml(v.sede ? v.sede.nombre : '—')}</td>
            <td>${escapeHtml(v.cliente ? v.cliente.nombre : 'Cliente general')}</td>
            <td class="rentab-items" title="${escapeHtml(itemsInfo)}">${escapeHtml(itemsInfo || '—')}</td>
            <td>${escapeHtml(v.usuario ? v.usuario.nombre : '—')}</td>
            <td class="text-end rentab-num rentab-num--cost">${formatter.format(costoVenta)}</td>
            <td class="text-end rentab-num rentab-num--ink">${formatter.format(totalVenta)}</td>
            <td class="text-end rentab-num ${margen >= 0 ? 'rentab-num--gain' : 'rentab-num--loss'}">${formatter.format(margen)}</td>
            <td>${renderMargenMeter(pctMargen)}</td>
          </tr>
        `;
      }).join('');

      renderMargenStrip(kpisVentas, {
        ingresos: totalVentasAcum,
        costos: totalCostoAcum,
        margen: totalMargenAcum,
        ingresoLabel: 'Ventas',
        costoLabel: 'Costo inventario',
        margenLabel: 'Margen neto'
      });
    } catch (err) {
      tbodyVentas.innerHTML = `<tr><td colspan="10" class="rentab-table__empty text-danger">Error al cargar: ${escapeHtml(errorMessage(err))}</td></tr>`;
      kpisVentas.innerHTML = '';
    }
  }

  async function loadCajaReport() {
    tbodyCaja.innerHTML = `<tr><td colspan="9" class="rentab-table__loading"><span class="spinner-border spinner-border-sm text-primary" role="status"></span> Cargando…</td></tr>`;
    kpisCaja.innerHTML = '';

    try {
      const SedeId = requireElement('filtro-sede-caja', HTMLSelectElement).value;
      const desde = requireElement('filtro-desde-caja', HTMLInputElement).value;
      const hasta = requireElement('filtro-hasta-caja', HTMLInputElement).value;

      const params = [];
      if (SedeId) params.push(`sede=${SedeId}`);
      if (desde) params.push(`desde=${desde}`);
      if (hasta) params.push(`hasta=${hasta}`);
      const query = params.length ? `?${params.join('&')}` : '';
      const queryInst = params.length
        ? `?estado=entregada&${params.join('&')}`
        : '?estado=entregada';

      const [ventas, reparaciones, instalaciones] = await Promise.all([
        fetchVentas(query).catch(() => []),
        apiFetch<OrdenMargen[]>(`/reparaciones${query}`).catch(() => []),
        apiFetch<OrdenMargen[]>(`/instalaciones${queryInst}`).catch(() => [])
      ]);

      const ventasValidas = (ventas ?? []).filter(v => v.estado !== 'anulada');
      const reparacionesEntregadas = (reparaciones ?? []).filter(o => o.estado === 'entregado');
      const instalacionesEntregadas = (Array.isArray(instalaciones) ? instalaciones : [])
        .filter(o => o.estado === 'entregada');

      if (
        ventasValidas.length === 0 &&
        reparacionesEntregadas.length === 0 &&
        instalacionesEntregadas.length === 0
      ) {
        tbodyCaja.innerHTML = `<tr><td colspan="9" class="rentab-table__empty">No hay movimientos cobrados en este período.</td></tr>`;
        return;
      }

      const itemsCaja: CajaMargen[] = [];
      let totalIngresos = 0;
      let totalCostos = 0;
      let totalMargen = 0;

      ventasValidas.forEach(v => {
        const { ingreso: totalVenta, costo: costoVenta, margen } = margenVenta(v);
        totalIngresos += totalVenta;
        totalCostos += costoVenta;
        totalMargen += margen;
        itemsCaja.push({
          tipo: 'VENTA',
          tipoClass: 'rentab-tipo--venta',
          referencia: v.numeroVenta || 'N/A',
          fecha: new Date(v.createdAt),
          sede: v.sede ? v.sede.nombre : '—',
          cliente: v.cliente ? v.cliente.nombre : 'Cliente general',
          costo: costoVenta,
          total: totalVenta,
          margen
        });
      });

      reparacionesEntregadas.forEach(o => {
        const cobrado = parseFloat(String(o.totalCobrado || 0));
        const costoRepuestos = parseFloat(String(o.costoRepuestos || 0));
        const margen = cobrado - costoRepuestos;
        totalIngresos += cobrado;
        totalCostos += costoRepuestos;
        totalMargen += margen;
        itemsCaja.push({
          tipo: 'REPARACIÓN',
          tipoClass: 'rentab-tipo--rep',
          referencia: o.numeroOrden || 'N/A',
          fecha: new Date(o.createdAt),
          sede: o.sede ? o.sede.nombre : '—',
          cliente: o.cliente ? o.cliente.nombre : 'Cliente general',
          costo: costoRepuestos,
          total: cobrado,
          margen
        });
      });

      instalacionesEntregadas.forEach(o => {
        const cobrado = parseFloat(String(o.totalCobrado || 0));
        const costoMateriales = parseFloat(String(o.costoMateriales || 0));
        const margen = cobrado - costoMateriales;
        totalIngresos += cobrado;
        totalCostos += costoMateriales;
        totalMargen += margen;
        itemsCaja.push({
          tipo: 'INSTALACIÓN',
          tipoClass: 'rentab-tipo--inst',
          referencia: o.numeroOrden || 'N/A',
          fecha: new Date(o.updatedAt || o.createdAt),
          sede: o.sede ? o.sede.nombre : '—',
          cliente: o.cliente ? o.cliente.nombre : 'Cliente general',
          costo: costoMateriales,
          total: cobrado,
          margen
        });
      });

      itemsCaja.sort((a, b) => b.fecha.getTime() - a.fecha.getTime());

      tbodyCaja.innerHTML = itemsCaja.map((item, i) => {
        const pctMargen = item.total > 0 ? (item.margen / item.total) * 100 : 0;
        return `
          <tr style="--rentab-row:${i}">
            <td><span class="rentab-tipo ${item.tipoClass}">${item.tipo}</span></td>
            <td><strong class="rentab-ref">${escapeHtml(item.referencia)}</strong></td>
            <td class="rentab-muted">${item.fecha.toLocaleDateString('es-CO')}</td>
            <td>${escapeHtml(item.sede)}</td>
            <td>${escapeHtml(item.cliente)}</td>
            <td class="text-end rentab-num rentab-num--cost">${formatter.format(item.costo)}</td>
            <td class="text-end rentab-num rentab-num--ink">${formatter.format(item.total)}</td>
            <td class="text-end rentab-num ${item.margen >= 0 ? 'rentab-num--gain' : 'rentab-num--loss'}">${formatter.format(item.margen)}</td>
            <td>${renderMargenMeter(pctMargen)}</td>
          </tr>
        `;
      }).join('');

      renderMargenStrip(kpisCaja, {
        ingresos: totalIngresos,
        costos: totalCostos,
        margen: totalMargen,
        ingresoLabel: 'Recaudado',
        costoLabel: 'Costo operación',
        margenLabel: 'Margen neto'
      });
    } catch (err) {
      tbodyCaja.innerHTML = `<tr><td colspan="9" class="rentab-table__empty text-danger">Error al cargar: ${escapeHtml(errorMessage(err))}</td></tr>`;
      kpisCaja.innerHTML = '';
    }
  }

  requireElement('form-filtros-reparaciones', HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    loadReparacionesReport();
  });
  requireElement('form-filtros-ventas', HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    loadVentasReport();
  });
  requireElement('form-filtros-caja', HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    loadCajaReport();
  });

  loadReparacionesReport();
  watchDataChanges(container, ['ventas', 'reparaciones', 'instalaciones', 'caja', 'compras'], async () => {
    await Promise.all([loadReparacionesReport(), loadVentasReport(), loadCajaReport()]);
  });
}
