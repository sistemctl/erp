import { apiRequired } from '../utils/api-required.js';
import type { SessionUser, SedeDTO } from '../../../../shared/contracts.js';
import type { KpisDashboard, GraficaDashboard, GraficaFila, GastoDashboard, ActividadDashboard, DetalleDashboard, DetalleFila } from '../types/dashboard.js';
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { escapeHtml } from '../utils/html.js';
import { montarPanel, panelHtml } from './dashboard-panel.js';

const enCelular = window.matchMedia('(max-width: 991.98px)');

export async function initDashboard(container: HTMLElement) {
  let usuario = requireUsuario();
  const isAdmin = ['admin', 'superadmin'].includes(usuario.rol);
  const requiresSede = !isAdmin;

  if (requiresSede) {
    try {
      const me = await apiRequired<{usuario: SessionUser}>('/auth/me');
      if (me?.usuario) {
        usuario = { ...usuario, ...me.usuario };
        localStorage.setItem('usuario', JSON.stringify(usuario));
      }
    } catch (e) {
      console.warn('No se pudo refrescar la sede del usuario:', e);
    }
  }

  let sedes: SedeDTO[] = [];
  if (isAdmin) {
    try { sedes = await apiRequired<SedeDTO[]>('/config/sedes'); } catch (e) { console.error('Error al obtener las sedes:', e); }
  }

  const PERIODOS_VALIDOS = ['hoy', 'semana', 'mes', 'año'];
  const PERIODO_LABELS: Record<string,string> = {
    hoy: 'Hoy',
    semana: 'Últimos 7 días',
    mes: 'Último mes',
    año: 'Último año'
  };

  const hashParamsInit = new URLSearchParams(window.location.hash.split('?')[1] || '');
  let periodo = hashParamsInit.get('periodo') || localStorage.getItem('dashboard-periodo') || 'hoy';
  if (!PERIODOS_VALIDOS.includes(periodo)) periodo = 'hoy';

  let sede = isAdmin ? hashParamsInit.get('sede') || localStorage.getItem('dashboard-sede') || '' : usuario.sedeId || '';
  if (sede && isAdmin && sedes.length > 0 && !sedes.some(s => String(s.id) === String(sede))) sede = '';

  function recordarFiltros() {
    localStorage.setItem('dashboard-periodo', periodo);
    if (isAdmin) {
      localStorage.setItem('dashboard-sede', sede);
    }

    const params = new URLSearchParams(window.location.hash.split('?')[1] || '');
    params.set('periodo', periodo);
    if (isAdmin && sede) {
      params.set('sede', sede);
    } else {
      params.delete('sede');
    }
    params.delete('scroll');

    const qs = params.toString();
    const newHash = qs ? `#/dashboard?${qs}` : '#/dashboard';
    if (window.location.hash !== newHash) {
      history.replaceState(null, '', newHash);
    }
  }

  container.innerHTML = `
    <div class="container-xl erp-module dash">
      ${panelHtml({ sedes, sede, periodo, isAdmin, sedeNombre: usuario.sedeNombre || '' })}

      <div class="modal fade" id="dash-window-modal" tabindex="-1" aria-labelledby="dash-window-title" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
          <div class="modal-content dash-window">
            <div class="modal-header dash-window__head">
              <div>
                <p class="dash-window__chip" id="dash-window-chip">Período</p>
                <h2 class="modal-title dash-window__title" id="dash-window-title">Detalle</h2>
              </div>
              <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
            </div>
            <div class="modal-body dash-window__body">
              <div class="dash-window__hero">
                <span class="dash-window__hero-label" id="dash-window-valor-label">Valor</span>
                <span class="dash-window__hero-value" id="dash-window-valor">—</span>
              </div>
              <div id="dash-window-loading" class="dash-window__loading d-none">
                <span class="spinner-border spinner-border-sm text-primary" role="status"></span> Cargando…
              </div>
              <div id="dash-window-empty" class="dash-window__empty d-none"></div>
              <ul class="dash-window__list" id="dash-window-list"></ul>
            </div>
            <div class="modal-footer dash-window__foot">
              <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Cerrar</button>
              <a href="#/dashboard" class="btn btn-primary" id="dash-window-cta">Abrir módulo</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  function buildDashboardQuery(rango: string) {
    const params = new URLSearchParams({ periodo: rango });
    if (sede) params.set('sede', sede);
    return params.toString();
  }

  const formatterCOP = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0
  });
  let dashWindowModal: InstanceType<typeof bootstrap.Modal> | null = null;
  let cargaActual = 0;
  const panel = montarPanel(periodo, {
    cambiar(nuevoPeriodo, nuevaSede) {
      periodo = nuevoPeriodo;
      if (isAdmin) sede = nuevaSede;
      recordarFiltros();
      void loadDashboardData();
    },
    reintentar() { void loadDashboardData(); }
  });

  /** «Hoy» se acompaña de la semana y «7 días» se compara con los 7 anteriores. */
  async function graficaDelPanel(rango: string, base: GraficaFila[], bucket: string) {
    const amplio = ({ hoy: 'semana', semana: 'mes' } as Record<string, string>)[rango];
    if (!amplio) return { grafica: base, bucket, anterior: null };
    try {
      const res = await apiRequired<GraficaDashboard>(`/dashboard/graficas/ventas?${buildDashboardQuery(amplio)}`);
      const data = Array.isArray(res) ? res : (res.data || []);
      const previas = rango === 'hoy' ? data.slice(-2, -1) : data.slice(-14, -7);
      const valor = previas.reduce((suma, f) => suma + (f.ventas ?? f.total ?? 0) - (f.gastoTotal ?? f.egresos ?? 0), 0);
      return { grafica: data.slice(-7), bucket: 'day', anterior: { etiqueta: rango === 'hoy' ? 'Ayer' : '7 días anteriores', valor } };
    } catch {
      return { grafica: base, bucket, anterior: null };
    }
  }

  const loadDashboardData = async () => {
    const carga = ++cargaActual;
    const rango = periodo;
    // Al salir de la pantalla o pedir otro período, la respuesta anterior ya no se dibuja.
    const vigente = () => carga === cargaActual && document.getElementById('m-dash') !== null;
    panel.cargando();

    if (requiresSede && !sede) {
      panel.error('Tu usuario no tiene una sede asignada. Contacta al administrador para vincular tu cuenta a una sede.');
      return;
    }

    const query = buildDashboardQuery(rango);
    try {
      const [kpis, graficaRes, gastos, actividad] = await Promise.all([
        apiRequired<KpisDashboard>(`/dashboard/kpis?${query}`),
        apiRequired<GraficaDashboard>(`/dashboard/graficas/ventas?${query}`),
        apiRequired<GastoDashboard>(`/dashboard/gastos-por-categoria?${query}`),
        apiRequired<ActividadDashboard>(`/dashboard/actividad?${query}`)
      ]);
      if (!vigente()) return;
      const extra = Array.isArray(graficaRes) ? await graficaDelPanel(rango, graficaRes, 'day') : await graficaDelPanel(rango, graficaRes.data || [], graficaRes.bucket);
      if (!vigente()) return;
      panel.datos({ kpis, gastos, actividad, periodo: rango, ...extra });
      bindDashWindows();
    } catch (e) {
      if (!vigente()) return;
      console.error('Error al cargar datos del panel:', e);
      panel.error(errorMessage(e) || 'Error de conexión con el servidor.');
    }
  };

  const scrollTarget = hashParamsInit.get('scroll');
  const navEntry = performance.getEntriesByType('navigation')[0];
  const isPageReload = navEntry instanceof PerformanceNavigationTiming && (navEntry.type === 'reload' || navEntry.type === 'back_forward');

  recordarFiltros();
  await loadDashboardData();

  if (isPageReload) window.scrollTo({ top: 0, behavior: 'instant' });
  else if (scrollTarget) panel.irA(scrollTarget === 'chart' ? 'grafica' : 'analisis');

  function formatWindowMonto(row: DetalleFila) {
    if (row.monto === null || row.monto === undefined) return '';
    if (row.montoEsCantidad) {
      return `${row.monto}${row.montoSufijo || ''}`;
    }
    return formatterCOP.format(row.monto);
  }

  async function openDashWindow(tipo: string) {
    const modalEl = requireElement('dash-window-modal', HTMLDivElement);
    if (!modalEl) return;
    // Evita que un ancestro con stacking context recorte/desplace el modal
    if (modalEl.parentElement !== document.body) {
      document.body.appendChild(modalEl);
    }
    modalEl.classList.toggle('m-sheet', enCelular.matches);
    if (!dashWindowModal) dashWindowModal = new bootstrap.Modal(modalEl);

    const sedeLabel = isAdmin
      ? sedes.find(s => String(s.id) === String(sede))?.nombre || (sedes.length === 1 ? sedes[0]?.nombre : 'Todas las sedes')
      : (usuario.sedeNombre || 'Sede');

    requireElement('dash-window-chip', HTMLParagraphElement).textContent = `${PERIODO_LABELS[periodo] || periodo} · ${sedeLabel}`;
    requireElement('dash-window-title', HTMLElement).textContent = 'Cargando…';
    requireElement('dash-window-valor', HTMLSpanElement).textContent = '—';
    requireElement('dash-window-valor-label', HTMLSpanElement).textContent = '';
    requireElement('dash-window-list', HTMLElement).innerHTML = '';
    document.getElementById('dash-window-empty')?.classList.add('d-none');
    document.getElementById('dash-window-loading')?.classList.remove('d-none');

    const cta = requireElement('dash-window-cta', HTMLAnchorElement);
    cta.href = '#/dashboard';
    cta.textContent = 'Abrir módulo';
    cta.onclick = null;

    dashWindowModal.show();

    try {
      const query = buildDashboardQuery(periodo);
      const data = await apiRequired<DetalleDashboard>(`/dashboard/detalle/${encodeURIComponent(tipo)}?${query}`);

      document.getElementById('dash-window-loading')?.classList.add('d-none');
      requireElement('dash-window-title', HTMLElement).textContent = data.titulo || 'Detalle';
      requireElement('dash-window-valor-label', HTMLSpanElement).textContent = data.valorLabel || '';

      const valorEl = requireElement('dash-window-valor', HTMLSpanElement);
      if (typeof data.valor === 'number') {
        const esCantidad = ['unidades', 'reparaciones_activas', 'stock_bajo', 'clientes_nuevos', 'tiempo_promedio'].includes(tipo);
        valorEl.textContent = esCantidad
          ? (tipo === 'tiempo_promedio' ? `${data.valor} d` : String(data.valor))
          : formatterCOP.format(data.valor);
        valorEl.classList.toggle('is-negative', !esCantidad && data.valor < 0);
        valorEl.classList.toggle('is-positive', !esCantidad && data.valor >= 0 && tipo === 'utilidad');
      } else {
        valorEl.textContent = '—';
      }

      const filas = data.filas || [];
      const listEl = requireElement('dash-window-list', HTMLElement);
      const emptyEl = requireElement('dash-window-empty', HTMLDivElement);

      if (!filas.length) {
        emptyEl.textContent = data.vacio || 'Sin datos.';
        emptyEl.classList.remove('d-none');
        listEl.innerHTML = '';
      } else {
        emptyEl.classList.add('d-none');
        listEl.innerHTML = filas.map((row) => `
          <li class="dash-window__row">
            <div class="dash-window__row-main">
              <span class="dash-window__row-primary">${escapeHtml(row.primaria || '—')}</span>
              <span class="dash-window__row-secondary">${escapeHtml(row.secundaria || '')}</span>
            </div>
            ${row.monto !== null && row.monto !== undefined
              ? `<span class="dash-window__row-monto">${escapeHtml(formatWindowMonto(row))}</span>`
              : ''}
          </li>
        `).join('');
      }

      cta.textContent = data.linkLabel || 'Abrir módulo';
      if (data.scrollTarget) {
        cta.href = '#/dashboard';
        cta.onclick = (e) => {
          e.preventDefault();
          dashWindowModal?.hide();
          panel.irA(data.scrollTarget === 'dashboard-chart' ? 'grafica' : 'analisis');
        };
      } else if (tipo === 'gasto_total' || tipo === 'gastos' || tipo === 'compras_pagadas') {
        cta.href = '#/dashboard';
        cta.onclick = (e) => {
          e.preventDefault();
          dashWindowModal?.hide();
          panel.irA('analisis');
        };
      } else {
        cta.href = data.link || '#/dashboard';
        cta.onclick = () => dashWindowModal?.hide();
      }
    } catch (err) {
      document.getElementById('dash-window-loading')?.classList.add('d-none');
      requireElement('dash-window-title', HTMLElement).textContent = 'No se pudo cargar';
      const emptyEl = requireElement('dash-window-empty', HTMLDivElement);
      emptyEl.textContent = errorMessage(err) || 'Error de conexión.';
      emptyEl.classList.remove('d-none');
    }
  }

  function bindDashWindows(root: Document | Element = document) {
    root.querySelectorAll<HTMLElement>('[data-dash-window]').forEach((el) => {
      if (el.dataset.dashBound) return;
      el.dataset.dashBound = '1';
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const tipo = el.dataset.dashWindow;
        if (!tipo) return;
        openDashWindow(tipo);
      });
    });
  }

  bindDashWindows();
  watchDataChanges(container, ["ventas","compras","cartera","facturas","instalaciones","reparaciones","caja","rma"], async () => {
    await loadDashboardData();
  });

}
