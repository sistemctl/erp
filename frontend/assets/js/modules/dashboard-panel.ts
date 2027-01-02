import type { SedeDTO } from '../../../../shared/contracts.js';
import type { KpisDashboard, GraficaFila, GastoDashboard, ActividadDashboard } from '../types/dashboard.js';
import { escapeHtml, safeHref } from '../utils/html.js';
import { requireElement } from '../utils/dom.js';

/** Panel de inicio, igual en celular y computador: solo cambia el acomodo (ver panel.css). */
const enEscritorio = window.matchMedia('(min-width: 992px)');

const PERIODOS: Record<string, { boton: string; resultado: string; grafica: string }> = {
  hoy: { boton: 'Hoy', resultado: 'Resultado de hoy', grafica: 'Últimos 7 días' },
  semana: { boton: '7 días', resultado: 'Resultado de 7 días', grafica: 'Últimos 7 días' },
  mes: { boton: '30 días', resultado: 'Resultado de 30 días', grafica: 'Últimos 30 días' },
  año: { boton: '12 meses', resultado: 'Resultado de 12 meses', grafica: 'Últimos 12 meses' }
};
const MOVIMIENTOS_VISIBLES = 5;
const ICONOS: Record<string, { icono: string; signo: string }> = {
  POS: { icono: 'ti-shopping-cart', signo: '+' },
  CMP: { icono: 'ti-package-import', signo: '' },
  CJA: { icono: 'ti-cash-banknote', signo: '−' },
  PAG: { icono: 'ti-truck', signo: '−' }
};

const moneda = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const pesos = (value: number | null | undefined) => moneda.format(Number(value) || 0);
const gastoDe = (fila: GraficaFila) => fila.gastoTotal ?? fila.egresos ?? 0;
const ventaDe = (fila: GraficaFila) => fila.ventas ?? fila.total ?? 0;
const diaMes = (d: Date) => `${d.getDate()} ${d.toLocaleDateString('es-CO', { month: 'short' }).replace('.', '')}`;
const porcentaje = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);

interface OpcionesPanel { sedes: SedeDTO[]; sede: string; periodo: string; isAdmin: boolean; sedeNombre: string }
export interface DatosPanel { kpis: KpisDashboard; gastos: GastoDashboard; actividad: ActividadDashboard; grafica: GraficaFila[]; bucket: string; anterior: { etiqueta: string; valor: number } | null; periodo: string }
interface AccionesPanel { cambiar(periodo: string, sede: string): void; reintentar(): void }
export interface Panel { cargando(): void; datos(datos: DatosPanel): void; error(mensaje: string): void; irA(seccion: 'grafica' | 'analisis'): void }

export function panelHtml({ sedes, sede, periodo, isAdmin, sedeNombre }: OpcionesPanel): string {
  const fecha = new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  return `
    <div class="m-dash d-print-none" id="m-dash" aria-busy="true">
      <div class="m-dash__top">
        <h1 class="erp-header__title m-dash__title">Inicio</h1>
        <p class="m-dash__date">${escapeHtml(fecha)}</p>
        ${isAdmin && sedes.length > 1 ? `
          <label class="m-dash__sede"><i class="ti ti-building-store" aria-hidden="true"></i>
            <select id="m-dash-sede" aria-label="Sede">
              <option value="">Todas las sedes</option>
              ${sedes.map(s => `<option value="${escapeHtml(s.id)}" ${String(s.id) === String(sede) ? 'selected' : ''}>${escapeHtml(s.nombre)}</option>`).join('')}
            </select>
          </label>` : `<p class="m-dash__date">${escapeHtml(isAdmin ? sedes[0]?.nombre || '' : sedeNombre)}</p>`}
      </div>
      <div class="m-dash__periods" role="group" aria-label="Período">
        ${Object.entries(PERIODOS).map(([id, p]) => `<button type="button" data-m-periodo="${id}" aria-pressed="${id === periodo}">${p.boton}</button>`).join('')}
      </div>
      <div class="m-dash__error" id="m-dash-error" role="alert" hidden>
        <i class="ti ti-cloud-off" aria-hidden="true"></i>
        <div><strong>No se pudo cargar el panel</strong><p id="m-dash-error-text"></p></div>
        <button type="button" class="btn btn-primary" id="m-dash-retry">Reintentar</button>
      </div>
      <div class="m-dash__grid" id="m-dash-body">
        <section class="m-dash__hero" aria-label="Resultado del período">
          <button type="button" class="m-dash__result" data-dash-window="utilidad" aria-haspopup="dialog">
            <span class="m-dash__label" id="m-dash-result-label">${PERIODOS[periodo]?.resultado || 'Resultado'}</span>
            <span class="m-dash__value" id="m-dash-result">—</span>
            <span class="m-dash__note" id="m-dash-note">Ventas menos gastos y pagos</span>
          </button>
          <div class="m-dash__flow">
            <button type="button" data-dash-window="ingresos" aria-haspopup="dialog"><span><i class="ti ti-arrow-down-left" aria-hidden="true"></i> Ventas</span><strong id="m-dash-in">—</strong></button>
            <button type="button" data-dash-window="gasto_total" aria-haspopup="dialog"><span><i class="ti ti-arrow-up-right" aria-hidden="true"></i> Gastos</span><strong id="m-dash-out">—</strong></button>
          </div>
          <button type="button" class="m-dash__cash" data-dash-window="caja" aria-haspopup="dialog">
            <i class="ti ti-cash" aria-hidden="true"></i><span>Efectivo en caja ahora</span><strong id="m-dash-cash">—</strong><i class="ti ti-chevron-right" aria-hidden="true"></i>
          </button>
        </section>
        <section class="m-dash__section" aria-labelledby="m-dash-alerts-title">
          <h2 id="m-dash-alerts-title">Requiere atención</h2>
          <div class="m-dash__card" id="m-dash-alerts"><div class="m-dash__skeleton"></div><div class="m-dash__skeleton"></div></div>
        </section>
        <section class="m-dash__section" id="m-dash-chart" aria-labelledby="m-dash-chart-title">
          <h2 id="m-dash-chart-title">Ventas y gastos</h2>
          <div class="m-dash__card m-chart">
            <div class="m-chart__readout" aria-live="polite">
              <p id="m-chart-date">—</p>
              <dl>
                <div><dt><span class="m-chart__key m-chart__key--in"></span>Ventas</dt><dd id="m-chart-in">—</dd></div>
                <div><dt><span class="m-chart__key m-chart__key--out"></span>Gastos</dt><dd id="m-chart-out">—</dd></div>
              </dl>
            </div>
            <div class="m-chart__plot" id="m-chart-plot" role="group" aria-label="Ventas y gastos por fecha. Use las flechas para recorrerla."></div>
            <details class="m-chart__table"><summary>Ver en tabla</summary>
              <table data-m-scroll><thead><tr><th scope="col">Fecha</th><th scope="col">Ventas</th><th scope="col">Gastos</th></tr></thead><tbody id="m-chart-rows"></tbody></table>
            </details>
          </div>
        </section>
        <section class="m-dash__section" aria-labelledby="m-dash-moves-title">
          <h2 id="m-dash-moves-title">Últimos movimientos</h2>
          <div class="m-dash__card"><ul class="m-dash__moves" id="m-dash-moves"></ul>
            <button type="button" class="m-dash__more" id="m-dash-more" aria-expanded="false" aria-controls="m-dash-moves" hidden>Ver más</button>
          </div>
        </section>
        <div class="m-dash__folds">
          <details class="m-dash__fold"${enEscritorio.matches ? ' open' : ''}><summary><i class="ti ti-chart-dots" aria-hidden="true"></i>Más cifras<i class="ti ti-chevron-down" aria-hidden="true"></i></summary><div class="m-dash__tiles" id="m-dash-tiles"></div></details>
          <details class="m-dash__fold" id="m-dash-analisis"><summary><i class="ti ti-report-money" aria-hidden="true"></i>Análisis de gasto<i class="ti ti-chevron-down" aria-hidden="true"></i></summary><div class="m-dash__spend" id="m-dash-spend"></div></details>
        </div>
      </div>
    </div>`;
}

export function montarPanel(periodoInicial: string, acciones: AccionesPanel): Panel {
  const raiz = requireElement('m-dash', HTMLDivElement);
  const pieza = (id: string) => requireElement(id, HTMLElement, raiz);
  const plot = pieza('m-chart-plot');
  const mas = requireElement('m-dash-more', HTMLButtonElement, raiz);
  const sede = raiz.querySelector<HTMLSelectElement>('#m-dash-sede');
  let periodo = periodoInicial;
  let verTodos = false;
  let filas: GraficaFila[] = [];
  let porMes = false;

  const pintarPeriodo = () => {
    raiz.querySelectorAll<HTMLElement>('[data-m-periodo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mPeriodo === periodo)));
  };
  raiz.querySelectorAll<HTMLElement>('[data-m-periodo]').forEach(boton => boton.addEventListener('click', () => {
    if (!boton.dataset.mPeriodo || boton.dataset.mPeriodo === periodo) return;
    periodo = boton.dataset.mPeriodo;
    verTodos = false;
    pintarPeriodo();
    acciones.cambiar(periodo, sede?.value || '');
  }));
  sede?.addEventListener('change', () => { verTodos = false; acciones.cambiar(periodo, sede.value); });
  pieza('m-dash-retry').addEventListener('click', () => acciones.reintentar());
  mas.addEventListener('click', () => { verTodos = !verTodos; pintarMas(); });

  function pintarMas() {
    const items = [...pieza('m-dash-moves').children];
    items.forEach((li, i) => li.toggleAttribute('hidden', !verTodos && i >= MOVIMIENTOS_VISIBLES));
    mas.hidden = items.length <= MOVIMIENTOS_VISIBLES;
    mas.textContent = verTodos ? 'Ver menos' : `Ver ${items.length - MOVIMIENTOS_VISIBLES} más`;
    mas.setAttribute('aria-expanded', String(verTodos));
  }

  const fechaDe = (clave: string, corta: boolean) => {
    const d = new Date(porMes ? `${clave.slice(0, 7)}-15T12:00:00` : `${clave}T12:00:00`);
    if (porMes) return d.toLocaleDateString('es-CO', corta ? { month: 'short' } : { month: 'long', year: 'numeric' }).replace('.', '');
    if (!corta) return d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
    return filas.length <= 7 ? d.toLocaleDateString('es-CO', { weekday: 'short' }).replace('.', '') : diaMes(d);
  };

  function elegir(indice: number, enfocar = false) {
    const fila = filas[indice];
    if (!fila) return;
    plot.querySelectorAll<HTMLElement>('.m-chart__col').forEach((col, i) => {
      col.setAttribute('aria-pressed', String(i === indice));
      col.tabIndex = i === indice ? 0 : -1;
      if (enfocar && i === indice) col.focus();
    });
    pieza('m-chart-date').textContent = fechaDe(fila.fecha, false);
    pieza('m-chart-in').textContent = pesos(ventaDe(fila));
    pieza('m-chart-out').textContent = pesos(gastoDe(fila));
  }
  const columnaDe = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('.m-chart__col') : null);
  plot.addEventListener('click', e => { const col = columnaDe(e.target); if (col) elegir(Number(col.dataset.i)); });
  plot.addEventListener('pointermove', e => { const col = columnaDe(document.elementFromPoint(e.clientX, e.clientY)); if (col) elegir(Number(col.dataset.i)); });
  plot.addEventListener('keydown', e => {
    const actual = Number(columnaDe(e.target)?.dataset.i);
    const destino = { ArrowLeft: actual - 1, ArrowRight: actual + 1, Home: 0, End: filas.length - 1 }[e.key];
    if (destino === undefined || !filas[destino]) return;
    e.preventDefault();
    elegir(destino, true);
  });

  function pintarGrafica(datos: DatosPanel) {
    filas = datos.grafica;
    porMes = datos.bucket === 'month';
    pieza('m-dash-chart-title').textContent = `Ventas y gastos · ${(PERIODOS[datos.periodo] || PERIODOS.hoy).grafica.toLowerCase()}`;
    const maximo = Math.max(1, ...filas.flatMap(f => [ventaDe(f), gastoDe(f)]));
    const alto = (valor: number) => (valor > 0 ? Math.max(2, (valor / maximo) * 100) : 0);
    // Hasta 12 columnas llevan todas su fecha; con 30, una por semana contando desde hoy.
    const conFecha = (i: number) => filas.length <= 12 || (filas.length - 1 - i) % 7 === 0;
    plot.dataset.columnas = String(filas.length);
    plot.innerHTML = filas.map((f, i) => `
      <button type="button" class="m-chart__col" data-i="${i}" aria-label="${escapeHtml(`${fechaDe(f.fecha, false)}: ventas ${pesos(ventaDe(f))}, gastos ${pesos(gastoDe(f))}`)}">
        <span class="m-chart__bars"><span class="m-chart__bar m-chart__bar--in" style="height:${alto(ventaDe(f))}%"></span><span class="m-chart__bar m-chart__bar--out" style="height:${alto(gastoDe(f))}%"></span></span>
        <span class="m-chart__tick">${conFecha(i) ? escapeHtml(fechaDe(f.fecha, true)) : ''}</span>
      </button>`).join('');
    pieza('m-chart-rows').innerHTML = [...filas].reverse().map(f => `<tr><th scope="row">${escapeHtml(fechaDe(f.fecha, true))}${filas.length <= 7 ? ` ${Number(f.fecha.slice(8, 10))}` : ''}</th><td>${pesos(ventaDe(f))}</td><td>${pesos(gastoDe(f))}</td></tr>`).join('');
    elegir(filas.length - 1);
  }

  function pintarAlertas(k: KpisDashboard) {
    const alertas = [
      { ver: k.totalCarteraVencida > 0, tono: 'danger', icono: 'ti-calendar-exclamation', win: 'cartera_vencida', titulo: 'Cartera vencida', texto: 'Pagos atrasados', valor: pesos(k.totalCarteraVencida) },
      { ver: k.stockBajoCount > 0, tono: 'warn', icono: 'ti-package-off', win: 'stock_bajo', titulo: 'Stock bajo', texto: 'Por debajo del mínimo', valor: `${k.stockBajoCount} ${k.stockBajoCount === 1 ? 'producto' : 'productos'}` },
      { ver: k.cuentasPorPagar > 0, tono: 'info', icono: 'ti-truck', win: 'cuentas_por_pagar', titulo: 'Por pagar', texto: 'A proveedores', valor: pesos(k.cuentasPorPagar) },
      { ver: k.reparacionesActivas > 0, tono: 'info', icono: 'ti-tool', win: 'reparaciones_activas', titulo: 'Taller', texto: 'Trabajo sin entregar', valor: `${k.reparacionesActivas} ${k.reparacionesActivas === 1 ? 'orden' : 'órdenes'}` }
    ].filter(a => a.ver);
    pieza('m-dash-alerts').innerHTML = alertas.length ? alertas.map(a => `
      <button type="button" class="m-dash__alert" data-dash-window="${a.win}" aria-haspopup="dialog">
        <span class="m-dash__icon m-dash__icon--${a.tono}"><i class="ti ${a.icono}" aria-hidden="true"></i></span>
        <span class="m-dash__text"><strong>${a.titulo}</strong><small>${a.texto}</small></span>
        <span class="m-dash__amount">${a.valor}</span><i class="ti ti-chevron-right" aria-hidden="true"></i>
      </button>`).join('') : `
      <div class="m-dash__empty"><span class="m-dash__icon m-dash__icon--ok"><i class="ti ti-check" aria-hidden="true"></i></span><span class="m-dash__text"><strong>Todo al día</strong><small>Sin pagos atrasados, faltantes ni trabajo pendiente</small></span></div>`;
  }

  function pintarMovimientos(actividad: ActividadDashboard, periodoActual: string) {
    const eventos = actividad?.eventos || [];
    const cuando = (iso: string) => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return periodoActual === 'hoy' ? d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : diaMes(d);
    };
    pieza('m-dash-moves').innerHTML = eventos.length ? eventos.map(ev => {
      const tipo = ICONOS[ev.clave] || { icono: 'ti-point', signo: '' };
      const monto = ev.monto != null && ev.monto !== '' ? `${tipo.signo}${pesos(ev.monto)}` : '';
      return `<li><a class="m-dash__move" href="${safeHref(ev.href, '#/dashboard')}">
        <span class="m-dash__icon"><i class="ti ${tipo.icono}" aria-hidden="true"></i></span>
        <span class="m-dash__text"><strong>${escapeHtml(ev.titulo || '—')}</strong><small>${escapeHtml(ev.detalle || '')}</small></span>
        <span class="m-dash__meta"><strong>${monto}</strong><small>${cuando(ev.cuando)}</small></span></a></li>`;
    }).join('') : `<li class="m-dash__empty"><span class="m-dash__icon"><i class="ti ti-moon" aria-hidden="true"></i></span><span class="m-dash__text"><strong>Sin movimientos</strong><small>Las ventas, compras y egresos aparecerán aquí</small></span></li>`;
    pintarMas();
  }

  function pintarCifras(k: KpisDashboard) {
    const cifra = (win: string, etiqueta: string, valor: string) => `<button type="button" data-dash-window="${win}" aria-haspopup="dialog"><span>${etiqueta}</span><strong>${valor}</strong></button>`;
    pieza('m-dash-tiles').innerHTML = [
      cifra('unidades', 'Unidades vendidas', String(k.unidadesVendidas)),
      cifra('clientes_nuevos', 'Clientes nuevos', String(k.clientesNuevos)),
      cifra('cartera', 'Cartera total', pesos(k.totalCartera)),
      cifra('tiempo_promedio', 'Tiempo en taller', `${Number(k.tiempoPromedio).toLocaleString('es-CO')} ${Number(k.tiempoPromedio) === 1 ? 'día' : 'días'}`)
    ].join('');
  }

  function pintarGasto(k: KpisDashboard, gastos: GastoDashboard) {
    const caja = Number(k.totalGastosOperativos ?? k.totalGastos) || 0;
    const compras = Number(k.totalComprasPagadas) || 0;
    const total = Number(k.totalGastoEmpresa) || 0;
    const barra = (nombre: string, valor: number, base: number) => `<span class="m-dash__bar-text"><span>${escapeHtml(nombre)}</span><strong>${pesos(valor)}</strong><small>${porcentaje(valor, base)}%</small></span><span class="m-dash__track" aria-hidden="true"><span style="width:${Math.min(100, porcentaje(valor, base))}%"></span></span>`;
    const lista = (titulo: string, filasGasto: { nombre: string; total: number }[], base: number) => filasGasto.length ? `<h3>${titulo}</h3><ul>${filasGasto.slice(0, 5).map(f => `<li>${barra(f.nombre, f.total, base)}</li>`).join('')}</ul>` : '';
    const proveedores = new Map<string, number>();
    for (const p of k.pagosComprasDetalle || []) proveedores.set(p.proveedor || 'Proveedor', (proveedores.get(p.proveedor || 'Proveedor') || 0) + (Number(p.monto) || 0));
    const categorias = (gastos?.porCategoria || []).filter(c => Number(c.total) > 0).map(c => ({ nombre: c.nombre, total: Number(c.total) }));
    const ventas = Number(k.ventasTotal) || 0;
    const fecha = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : diaMes(d); };
    const detalle = (titulo: string, items: { titulo: string; datos: (string | null | undefined)[]; monto: number }[]) => items.length ? `<details class="m-dash__detail"><summary>${titulo} (${items.length})</summary><ul>${items.map(i => `<li><span class="m-dash__text"><strong>${escapeHtml(i.titulo)}</strong><small>${escapeHtml(i.datos.filter(Boolean).join(' · '))}</small></span><strong>${pesos(i.monto)}</strong></li>`).join('')}</ul></details>` : '';
    pieza('m-dash-spend').innerHTML = total > 0 ? `
      <p>${ventas > 0 ? `Los gastos equivalen al <strong>${porcentaje(total, ventas)}%</strong> de las ventas.` : 'Hubo gastos, pero ninguna venta en el período.'}</p>
      <button type="button" data-dash-window="gastos" aria-haspopup="dialog">${barra('Egresos de caja', caja, total)}</button>
      <button type="button" data-dash-window="compras_pagadas" aria-haspopup="dialog">${barra('Pagos a proveedores', compras, total)}</button>
      ${lista('Egresos por categoría', categorias, caja)}
      ${lista('Pagos por proveedor', [...proveedores].map(([nombre, valor]) => ({ nombre, total: valor })).sort((a, b) => b.total - a.total), compras)}
      ${detalle('Ver cada egreso', (gastos?.detalle || []).map(e => ({ titulo: e.motivo || e.categoria, datos: [e.categoria, fecha(e.fecha), e.usuario], monto: e.monto })))}
      ${detalle('Ver cada pago', (k.pagosComprasDetalle || []).map(d => ({ titulo: d.proveedor || 'Proveedor', datos: [d.ordenRef, fecha(d.fecha), d.fuenteLabel, d.pagadoPor, d.referencia], monto: d.monto })))}` : '<p>Sin gastos en el período.</p>';
  }

  return {
    cargando() { raiz.setAttribute('aria-busy', 'true'); },
    datos(d) {
      periodo = d.periodo;
      pintarPeriodo();
      const resultado = pieza('m-dash-result');
      resultado.textContent = pesos(d.kpis.resultadoNeto).replace('-', '−');
      pieza('m-dash-result-label').textContent = (PERIODOS[d.periodo] || PERIODOS.hoy).resultado;
      pieza('m-dash-note').textContent = d.anterior ? `${d.anterior.etiqueta}: ${pesos(d.anterior.valor).replace('-', '−')}` : 'Ventas menos gastos y pagos';
      pieza('m-dash-in').textContent = pesos(d.kpis.ventasTotal);
      pieza('m-dash-out').textContent = pesos(d.kpis.totalGastoEmpresa);
      pieza('m-dash-cash').textContent = pesos(d.kpis.dineroEnCaja);
      for (const id of ['m-dash-result', 'm-dash-in', 'm-dash-out']) pieza(id).classList.toggle('is-long', (pieza(id).textContent || '').length > 13);
      pintarAlertas(d.kpis);
      pintarGrafica(d);
      pintarMovimientos(d.actividad, d.periodo);
      pintarCifras(d.kpis);
      pintarGasto(d.kpis, d.gastos);
      pieza('m-dash-error').hidden = true;
      pieza('m-dash-body').hidden = false;
      raiz.removeAttribute('aria-busy');
    },
    error(mensaje) {
      pieza('m-dash-error-text').textContent = mensaje;
      pieza('m-dash-error').hidden = false;
      // Cifras de otro período junto a un aviso de error confundirían: se ocultan hasta recuperar la conexión.
      pieza('m-dash-body').hidden = true;
      raiz.removeAttribute('aria-busy');
    },
    irA(seccion) {
      const destino = pieza(seccion === 'grafica' ? 'm-dash-chart' : 'm-dash-analisis');
      if (destino instanceof HTMLDetailsElement) destino.open = true;
      destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
}
