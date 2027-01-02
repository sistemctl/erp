import { etiqueta } from '../utils/etiquetas.js';
import { cameraButton } from '../utils/camera-scanner.js';
import type { ClienteDTO, SedeDTO } from '../../../../shared/contracts';
interface TradeInDTO { id: string; productoInventarioId: string; valoracion: string; imei: string | null; createdAt: string; marca: string; modelo: string; tipoEquipo: string; estadoFisico: string; sede?: { nombre: string } | null; }
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { erpHeader } from '../utils/module-shell.js';
import { escapeHtml } from '../utils/html.js';

export async function initTradeIn(container: HTMLElement) {
  const usuario = requireUsuario();
  const needsSedePicker = !usuario.sedeId || ['admin', 'superadmin'].includes(usuario.rol);

  let clientes: ClienteDTO[] = [];
  let sedes: SedeDTO[] = [];
  try {
    clientes = (await apiFetch<ClienteDTO[]>('/clientes').catch(() => [])) ?? [];
    if (needsSedePicker) {
      sedes = (await apiFetch<SedeDTO[]>('/config/sedes').catch(() => [])) ?? [];
    }
  } catch (e) {
    console.error(e);
  }

  const defaultSedeId = usuario.sedeId || (sedes[0]?.id || '');

  container.innerHTML = `
    <div class="container-xl erp-module">
      ${erpHeader({
        title: 'Trade-In',
        subtitle: 'Recepción, valoración y reingreso al inventario'
      })}

      <div class="row row-cards">
        <!-- FORMULARIO DE VALORACIÓN -->
        <div class="col-lg-5">
          <div class="card">
            <div class="card-header"><h3 class="card-title">Registrar y Valorar Equipo</h3></div>
            <div class="card-body">
              <form id="form-registrar-tradein">
                <div class="mb-3">
                  <label class="form-label">Cliente que Entrega</label>
                  <input type="hidden" id="ti-cliente" value="">
                  <button type="button" id="btn-buscar-cliente-tradein" class="btn btn-outline-secondary w-100 text-start d-flex align-items-center justify-content-between">
                    <span id="ti-cliente-nombre">Seleccionar cliente</span>
                    <i class="ti ti-search"></i>
                  </button>
                </div>

                ${needsSedePicker ? `
                <div class="mb-3">
                  <label class="form-label required">Sede destino (inventario)</label>
                  <select id="ti-sede" class="form-select" required>
                    ${sedes.length === 0 ? '<option value="">Sin sedes</option>' : sedes.map(s => `<option value="${s.id}" ${s.id === defaultSedeId ? 'selected' : ''}>${escapeHtml(s.nombre)}</option>`).join('')}
                  </select>
                </div>
                ` : ''}

                <div class="mb-3">
                  <label class="form-label">Tipo de Equipo</label>
                  <input type="text" id="ti-tipo" class="form-control" placeholder="Ej: Celular, Consola, Portátil" required>
                </div>

                <div class="row">
                  <div class="col-6 mb-3">
                    <label class="form-label">Marca</label>
                    <input type="text" id="ti-marca" class="form-control" placeholder="Ej: Apple, Sony" required>
                  </div>
                  <div class="col-6 mb-3">
                    <label class="form-label">Modelo</label>
                    <input type="text" id="ti-modelo" class="form-control" placeholder="Ej: iPhone 13 Pro" required>
                  </div>
                </div>

                <div class="mb-3">
                  <label class="form-label">Número de Serie / IMEI (Recomendado)</label>
                  <input type="text" id="ti-imei" class="form-control" placeholder="Ej: 357890123456789">${cameraButton('ti-imei')}
                </div>

                <div class="mb-3">
                  <label class="form-label">Estado Físico del Equipo</label>
                  <select id="ti-estado" class="form-select" required>
                    <option value="excelente">Excelente (Como nuevo)</option>
                    <option value="bueno">Bueno (Pocos rayones)</option>
                    <option value="regular">Regular (Desgaste notorio)</option>
                    <option value="malo">Malo (Daños estéticos / pantalla rota)</option>
                  </select>
                </div>

                <div class="mb-3">
                  <label class="form-label">Valoración / Costo (COP)</label>
                  <div class="input-group">
                    <span class="input-group-text">$</span>
                    <input type="number" id="ti-valoracion" class="form-control form-control-lg fw-bold text-success" placeholder="Ej: 800000" min="0" step="1000" required>
                  </div>
                  <div class="text-secondary small mt-1">Lo que pagas o recibes por el equipo. Se registra como costo en inventario.</div>
                </div>

                <div class="row g-3 mb-3">
                  <div class="col-md-5">
                    <label class="form-label">Margen sugerido</label>
                    <select id="ti-margen" class="form-select">
                      <option value="20">20%</option>
                      <option value="30" selected>30%</option>
                      <option value="50">50%</option>
                      <option value="custom">Personalizado</option>
                    </select>
                  </div>
                  <div class="col-md-7">
                    <label class="form-label">Precio de venta (COP)</label>
                    <div class="input-group">
                      <span class="input-group-text">$</span>
                      <input type="number" id="ti-precio-venta" class="form-control fw-bold" placeholder="Ej: 1040000" min="0" step="1000" required>
                    </div>
                  </div>
                </div>
                <p class="text-secondary small mb-4" id="ti-precio-hint">Sugerido: costo + margen. Puede editar el precio de venta manualmente.</p>

                <button type="submit" class="btn btn-success w-100 btn-lg">
                  <i class="ti ti-plus me-1"></i> Confirmar y Registrar en Inventario
                </button>
              </form>
            </div>
          </div>
        </div>

        <!-- HISTORIAL DE TRADE-INS -->
        <div class="col-lg-7">
          <div class="card erp-table-panel">
            <div class="card-header"><h3 class="card-title">Historial de Equipos Recibidos</h3></div>
            <div class="table-responsive">
              <table data-m-cards class="table table-vcenter card-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Equipo</th>
                    <th>IMEI/Serie</th>
                    <th>Estado</th>
                    <th class="text-end">Valoración</th>
                    <th>Sede</th>
                  </tr>
                </thead>
                <tbody id="tradeins-table-body">
                  <tr><td colspan="6" class="text-center py-4 text-secondary">Cargando trade-ins…</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="modal modal-blur fade" id="modal-buscar-cliente-tradein" tabindex="-1" aria-hidden="true">
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable pos-client-search-dialog" role="document">
        <div class="modal-content pos-client-search-modal">
          <div class="modal-header pos-client-search-header">
            <div class="d-flex align-items-center gap-2">
              <span class="avatar avatar-sm bg-primary-lt text-primary"><i class="ti ti-users"></i></span>
              <div>
                <h5 class="modal-title">Buscar cliente</h5>
                <div class="text-secondary small">Selecciona quién entrega el equipo</div>
              </div>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
          </div>
          <div class="modal-body pos-client-search-body">
            <div class="input-icon">
              <span class="input-icon-addon"><i class="ti ti-search"></i></span>
              <input type="search" id="ti-cliente-busqueda" class="form-control form-control-lg" placeholder="Nombre, documento o teléfono" autocomplete="off">
            </div>
            <div class="d-flex align-items-center justify-content-between mt-4 mb-2">
              <span class="text-secondary small fw-semibold text-uppercase">Resultados</span>
              <span id="ti-clientes-contador" class="text-secondary small"></span>
            </div>
            <div id="ti-clientes-resultados" class="pos-client-results"></div>
          </div>
        </div>
      </div>
    </div>
  `;

  const formatter = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });
  const modalBuscarCliente = new bootstrap.Modal(requireElement('modal-buscar-cliente-tradein', HTMLDivElement));

  const seleccionarCliente = (cliente: ClienteDTO | null | undefined) => {
    requireElement('ti-cliente', HTMLInputElement).value = cliente?.id || '';
    requireElement('ti-cliente-nombre', HTMLSpanElement).textContent = cliente?.nombre || 'Seleccionar cliente';
  };
  const renderClientesTradeIn = (query = '') => {
    const term = query.trim().toLowerCase();
    const results = clientes.filter((cliente) => {
      const haystack = `${cliente.nombre || ''} ${cliente.documento || ''} ${cliente.telefono || ''}`.toLowerCase();
      return !term || haystack.includes(term);
    }).slice(0, 50);
    requireElement('ti-clientes-contador', HTMLSpanElement).textContent = results.length === 50 && clientes.length > 50
      ? '50 resultados'
      : `${results.length} ${results.length === 1 ? 'cliente' : 'clientes'}`;
    const list = requireElement('ti-clientes-resultados', HTMLDivElement);
    list.innerHTML = results.length ? results.map((cliente) => `
      <button type="button" class="checkout-cliente-opcion ti-cliente-opcion" data-id="${cliente.id}">
        <span class="avatar avatar-sm checkout-cliente-avatar">${(cliente.nombre || '?').trim().charAt(0).toUpperCase()}</span>
        <span class="checkout-cliente-info">
          <span class="checkout-cliente-titulo">${escapeHtml(cliente.nombre || 'Sin nombre')}</span>
          <span class="checkout-cliente-meta"><i class="ti ti-id-badge"></i>${escapeHtml(cliente.documento || 'Sin documento')}${cliente.telefono ? `<span class="checkout-cliente-separador">·</span><i class="ti ti-phone"></i>${escapeHtml(cliente.telefono)}` : ''}</span>
        </span>
        <i class="ti ti-chevron-right checkout-cliente-arrow"></i>
      </button>
    `).join('') : '<div class="pos-client-empty"><i class="ti ti-user-off"></i><span>No se encontraron clientes.</span></div>';
    list.querySelectorAll<HTMLButtonElement>('.ti-cliente-opcion').forEach((button) => button.addEventListener('click', () => {
      seleccionarCliente(clientes.find((cliente) => String(cliente.id) === button.dataset.id));
      modalBuscarCliente.hide();
    }));
  };
  requireElement('btn-buscar-cliente-tradein', HTMLButtonElement).addEventListener('click', () => {
    const input = requireElement('ti-cliente-busqueda', HTMLInputElement);
    input.value = '';
    renderClientesTradeIn();
    modalBuscarCliente.show();
    setTimeout(() => input.focus(), 150);
  });
  requireElement('ti-cliente-busqueda', HTMLInputElement).addEventListener('input', (event) => renderClientesTradeIn(requireElement('ti-cliente-busqueda', HTMLInputElement).value));

  const valoracionEl = requireElement('ti-valoracion', HTMLInputElement);
  const margenEl = requireElement('ti-margen', HTMLSelectElement);
  const precioVentaEl = requireElement('ti-precio-venta', HTMLInputElement);
  const precioHintEl = requireElement('ti-precio-hint', HTMLParagraphElement);
  let precioVentaManual = false;

  const calcPrecioSugerido = () => {
    const costo = parseFloat(valoracionEl.value) || 0;
    const margen = parseFloat(margenEl.value);
    if (margenEl.value === 'custom' || !Number.isFinite(margen)) return null;
    return Math.round(costo * (1 + margen / 100));
  };

  const updatePrecioHint = () => {
    if (!precioHintEl) return;
    const costo = parseFloat(valoracionEl.value) || 0;
    const venta = parseFloat(precioVentaEl.value) || 0;
    if (!costo || !venta) {
      precioHintEl.textContent = 'Sugerido: costo + margen. Puede editar el precio de venta manualmente.';
      return;
    }
    const margenReal = ((venta - costo) / costo) * 100;
    precioHintEl.textContent = `Margen sobre costo: ${margenReal.toFixed(1)}%. También se usará como saldo a favor en el POS.`;
  };

  const syncPrecioVenta = () => {
    if (precioVentaManual || margenEl.value === 'custom') {
      updatePrecioHint();
      return;
    }
    const sugerido = calcPrecioSugerido();
    if (sugerido !== null) {
      precioVentaEl.value = sugerido ? String(sugerido) : '';
    }
    updatePrecioHint();
  };

  valoracionEl.addEventListener('input', () => {
    precioVentaManual = false;
    if (margenEl.value === 'custom') margenEl.value = '30';
    syncPrecioVenta();
  });

  margenEl.addEventListener('change', () => {
    if (margenEl.value === 'custom') {
      precioVentaManual = true;
      precioVentaEl.focus();
      updatePrecioHint();
      return;
    }
    precioVentaManual = false;
    syncPrecioVenta();
  });

  precioVentaEl.addEventListener('input', () => {
    precioVentaManual = true;
    if (margenEl.value !== 'custom') margenEl.value = 'custom';
    updatePrecioHint();
  });

  // Submit Trade-In
  requireElement('form-registrar-tradein', HTMLFormElement).addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!requireElement('ti-cliente', HTMLInputElement).value) {
      alert('Seleccione el cliente que entrega el equipo.');
      return;
    }

    const payload: { clienteId: string; tipoEquipo: string; marca: string; modelo: string; imei: string | null; estadoFisico: string; valoracion: number; precioVenta: number; sedeId?: string } = {
      clienteId: requireElement('ti-cliente', HTMLInputElement).value,
      tipoEquipo: requireElement('ti-tipo', HTMLInputElement).value.trim(),
      marca: requireElement('ti-marca', HTMLInputElement).value.trim(),
      modelo: requireElement('ti-modelo', HTMLInputElement).value.trim(),
      imei: requireElement('ti-imei', HTMLInputElement).value.trim() || null,
      estadoFisico: requireElement('ti-estado', HTMLSelectElement).value,
      valoracion: parseFloat(requireElement('ti-valoracion', HTMLInputElement).value),
      precioVenta: parseFloat(requireElement('ti-precio-venta', HTMLInputElement).value)
    };

    if (!Number.isFinite(payload.valoracion) || payload.valoracion < 0) {
      alert('Ingrese una valoración válida.');
      return;
    }
    if (!Number.isFinite(payload.precioVenta) || payload.precioVenta < 0) {
      alert('Ingrese un precio de venta válido.');
      return;
    }

    if (needsSedePicker) {
      const sedeVal = document.querySelector<HTMLSelectElement>('#ti-sede')?.value;
      if (!sedeVal) {
        alert('Debe seleccionar la sede destino.');
        return;
      }
      payload.sedeId = sedeVal;
    }

    try {
      const res = await apiFetch<TradeInDTO>('/trade-in', {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      alert(`Trade-In registrado correctamente.\nEl equipo ingresó al inventario como producto reacondicionado y está listo para ser facturado o usado como parte de pago.`);
      
      if (!res) throw new Error('No se recibió el equipo registrado.');
      // Guardar en el localStorage del POS para cargarlo inmediatamente si están en venta activa
      localStorage.setItem('appliedTradeIn', JSON.stringify({
        id: res.id,
        productoId: res.productoInventarioId,
        valoracion: res.valoracion,
        descripcion: `${payload.marca} ${payload.modelo} (IMEI: ${res.imei})`
      }));

      requireElement('form-registrar-tradein', HTMLFormElement).reset();
      seleccionarCliente(null);
      precioVentaManual = false;
      margenEl.value = '30';
      loadTradeIns();

    } catch (err) {
      alert(errorMessage(err));
    }
  });

  // Cargar Historial
  const loadTradeIns = async () => {
    const tbody = requireElement('tradeins-table-body', HTMLTableSectionElement);
    if (!tbody) return;

    try {
      const filterSedeId = usuario.sedeId || document.querySelector<HTMLSelectElement>('#ti-sede')?.value || '';
      const query = filterSedeId ? `?sede=${filterSedeId}` : '';
      const data = (await apiFetch<TradeInDTO[]>(`/trade-in${query}`)) ?? [];

      if (data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-secondary">No se han registrado equipos usados todavía.</td></tr>`;
        return;
      }

      tbody.innerHTML = data.map(ti => {
        let physicalBadge = 'bg-success-lt';
        if (ti.estadoFisico === 'regular') physicalBadge = 'bg-warning-lt';
        else if (ti.estadoFisico === 'malo') physicalBadge = 'bg-danger-lt';

        return `
          <tr>
            <td data-m="note">${new Date(ti.createdAt).toLocaleDateString()}</td>
            <td data-m="title">
              <strong class="text-dark">${escapeHtml(ti.marca)} ${escapeHtml(ti.modelo)}</strong><br>
              <span class="text-secondary small">${escapeHtml(ti.tipoEquipo)}</span>
            </td>
            <td data-m="meta"><code>${escapeHtml(ti.imei || 'N/A')}</code></td>
            <td data-m="status"><span class="badge ${physicalBadge}">${escapeHtml(etiqueta(ti.estadoFisico))}</span></td>
            <td data-m="value" class="text-end fw-bold text-success">${formatter.format(Number(ti.valoracion))}</td>
            <td data-m="detail" data-m-label="Sede">${escapeHtml(ti.sede ? ti.sede.nombre : 'N/A')}</td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-danger">Error: ${escapeHtml(errorMessage(err))}</td></tr>`;
    }
  };

  await loadTradeIns();
  watchDataChanges(container, ["trade-in","ventas"], async () => {
    await loadTradeIns();
  });

}
