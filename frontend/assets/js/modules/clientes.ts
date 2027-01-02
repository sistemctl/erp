interface CompraCliente { numeroVenta: string; createdAt: string; total: string; pagos: { metodo: string }[]; }
interface ReparacionCliente { numeroOrden: string; createdAt: string; estado: string; tipoEquipo: string; marca: string; modelo: string; totalCobrado: string; }
interface FacturaCliente { estado: string; total: string; }
import { etiqueta } from '../utils/etiquetas.js';
import type { ClienteDTO } from '../../../../shared/contracts';
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { erpHeader } from '../utils/module-shell.js';
import { erpAction, erpActions } from '../utils/action-buttons.js';
import { showToast } from '../utils/toast.js';

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
} as Record<string, string>)[char] ?? char);

export async function initClientes(container: HTMLElement) {
  const usuario = requireUsuario();
  const isAdminOrGerente = ['admin', 'superadmin', 'gerente_sede'].includes(usuario.rol);
  let clientes: ClienteDTO[] = [];

  async function loadClientes() {
    try {
      clientes = (await apiFetch<ClienteDTO[]>('/clientes')) ?? [];
    } catch (e) {
      console.error('Error al cargar clientes:', e);
    }
  }

  await loadClientes();

  container.innerHTML = `
    <div class="container-xl erp-module">
      ${erpHeader({
        title: 'Clientes',
        subtitle: 'Historial de compras, reparaciones y control de deudas',
        actionsHtml: `
          <button id="btn-crear-cliente" class="btn btn-primary">
            <i class="ti ti-plus me-1"></i> Crear cliente
          </button>
        `
      })}

      <div class="erp-list-workspace">
      <div class="card erp-filter-card d-print-none" role="search">
        <div class="card-body">
          <div class="row g-2 align-items-end">
            <div class="col-12 col-md-6 col-lg-5">
              <label class="form-label" for="crm-search-input">Buscar</label>
              <input type="text" id="crm-search-input" class="form-control" placeholder="Nombre, documento o teléfono…" spellcheck="false" autocomplete="off">
            </div>
          </div>
        </div>
      </div>

      <div class="card erp-table-panel">
        <div class="table-responsive">
          <table data-m-cards class="table table-vcenter card-table table-hover mb-0">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Cédula / NIT</th>
                <th>Teléfono</th>
                <th>Correo Electrónico</th>
                <th>Dirección</th>
                <th class="w-1 text-end">Acciones</th>
              </tr>
            </thead>
            <tbody id="crm-table-body">
              <!-- Carga dinámica -->
            </tbody>
          </table>
        </div>
      </div>
      </div>
    </div>

    <!-- Modal Formulario Cliente (ficha · mismo lenguaje visual que ticket de taller) -->
    <div class="modal modal-blur fade" id="modal-form-cliente" tabindex="-1" role="dialog" aria-hidden="true" data-cli-ui="3.0.8">
      <div class="modal-dialog modal-dialog-centered" role="document">
        <div class="modal-content">
          <form id="form-cliente" class="cli-form">
            <input type="hidden" id="cli-id">
            <header class="cli-modal__header">
              <div class="cli-modal__heading">
                <p class="cli-modal__eyebrow">Ficha de cliente</p>
                <h5 class="modal-title cli-modal__title" id="modal-title-cliente">Registrar Cliente</h5>
                <p class="cli-modal__lede">Crea o actualiza el contacto en menos de un minuto.</p>
              </div>
              <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
            </header>
            <div class="modal-body cli-modal__body">
              <div class="cli-field">
                <label class="form-label required" for="form-cli-nombre">Nombre completo</label>
                <input type="text" id="form-cli-nombre" class="form-control" required placeholder="Ej: Carlos Mario Restrepo" autocomplete="name">
              </div>
              <div class="cli-field-grid">
                <div class="cli-field">
                  <label class="form-label" for="form-cli-documento">Cédula / NIT</label>
                  <input type="text" id="form-cli-documento" class="form-control" placeholder="Ej: 1017123456" autocomplete="off">
                </div>
                <div class="cli-field">
                  <label class="form-label" for="form-cli-telefono">Teléfono</label>
                  <input type="text" id="form-cli-telefono" class="form-control" placeholder="Ej: 3001234567" autocomplete="tel">
                </div>
              </div>
              <div class="cli-field">
                <label class="form-label" for="form-cli-email">Correo electrónico</label>
                <input type="email" id="form-cli-email" class="form-control" placeholder="Ej: carlos@gmail.com" spellcheck="false" autocomplete="email">
              </div>
              <div class="cli-field">
                <label class="form-label" for="form-cli-direccion">Dirección</label>
                <input type="text" id="form-cli-direccion" class="form-control" placeholder="Ej: Calle 45 #12-34" autocomplete="street-address">
              </div>
            </div>
            <footer class="cli-modal__footer">
              <button type="button" class="btn btn-ghost-secondary" data-bs-dismiss="modal">Cancelar</button>
              <button type="submit" class="btn btn-primary">Guardar Cliente</button>
            </footer>
          </form>
        </div>
      </div>
    </div>

    <!-- Modal Ficha de Cliente (Detalle CRM) -->
    <div class="modal modal-blur fade" id="modal-ficha-cliente" tabindex="-1" role="dialog" aria-hidden="true">
      <div class="modal-dialog modal-xl modal-dialog-centered" role="document">
        <div class="modal-content" id="ficha-cliente-content">
          <!-- Carga dinámica -->
        </div>
      </div>
    </div>
  `;

  const tbody = requireElement('crm-table-body', HTMLTableSectionElement);
  const modalForm = new bootstrap.Modal(requireElement('modal-form-cliente', HTMLDivElement));
  const modalFicha = new bootstrap.Modal(requireElement('modal-ficha-cliente', HTMLDivElement));

  function renderClientesTable(data: readonly ClienteDTO[]) {
    if (data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-secondary">No hay clientes registrados en el sistema.</td></tr>`;
      return;
    }

    tbody.innerHTML = data.map(c => `
      <tr>
        <td data-m="title">
          <div class="font-weight-medium text-dark">${escapeHtml(c.nombre)}</div>
        </td>
        <td data-m="meta">${c.documento ? escapeHtml(c.documento) : '<span class="text-secondary small">No registrado</span>'}</td>
        <td data-m="status">${c.telefono ? escapeHtml(c.telefono) : '<span class="text-secondary small">No registrado</span>'}</td>
        <td data-m="hide">${c.email ? escapeHtml(c.email) : '<span class="text-secondary small">No registrado</span>'}</td>
        <td data-m="hide" class="small text-secondary">${escapeHtml(c.direccion || 'N/A')}</td>
        <td data-m="actions" class="text-end erp-td-actions">
          ${erpActions(`
            ${erpAction('view', { className: 'btn-ficha-cli', attrs: { 'data-id': c.id }, label: 'Ver' })}
            ${erpAction('edit', { className: 'btn-edit-cli', attrs: { 'data-id': c.id } })}
          `)}
        </td>
      </tr>
    `).join('');

    // Listeners
    document.querySelectorAll('.btn-ficha-cli').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => openFicha(btn.dataset.id));
    });

    document.querySelectorAll('.btn-edit-cli').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => openEditForm(btn.dataset.id));
    });
  }

  renderClientesTable(clientes);

  // Search input filter
  requireElement('crm-search-input', HTMLInputElement).addEventListener('input', (e) => {
    if (!(e.currentTarget instanceof HTMLInputElement)) return;
    const val = e.currentTarget.value.toLowerCase().trim();
    const filtered = clientes.filter(c => 
      c.nombre.toLowerCase().includes(val) || 
      (c.documento && c.documento.includes(val)) || 
      (c.telefono && c.telefono.includes(val))
    );
    renderClientesTable(filtered);
  });

  // Open Create Form
  requireElement('btn-crear-cliente', HTMLButtonElement).addEventListener('click', () => {
    requireElement('form-cliente', HTMLFormElement).reset();
    requireElement('cli-id', HTMLInputElement).value = '';
    requireElement('modal-title-cliente', HTMLHeadingElement).textContent = 'Registrar Cliente';
    modalForm.show();
  });

  // Open Edit Form
  function openEditForm(id: string | undefined) {
    const c = clientes.find(cli => cli.id === id);
    if (!c) return;

    requireElement('cli-id', HTMLInputElement).value = c.id;
    requireElement('form-cli-nombre', HTMLInputElement).value = c.nombre;
    requireElement('form-cli-documento', HTMLInputElement).value = c.documento || '';
    requireElement('form-cli-telefono', HTMLInputElement).value = c.telefono || '';
    requireElement('form-cli-email', HTMLInputElement).value = c.email || '';
    requireElement('form-cli-direccion', HTMLInputElement).value = c.direccion || '';
    requireElement('modal-title-cliente', HTMLHeadingElement).textContent = 'Editar Cliente';
    modalForm.show();
  }

  // Submit Client Form
  requireElement('form-cliente', HTMLFormElement).addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = requireElement('cli-id', HTMLInputElement).value;
    const payload = {
      nombre: requireElement('form-cli-nombre', HTMLInputElement).value,
      documento: requireElement('form-cli-documento', HTMLInputElement).value,
      telefono: requireElement('form-cli-telefono', HTMLInputElement).value,
      email: requireElement('form-cli-email', HTMLInputElement).value,
      direccion: requireElement('form-cli-direccion', HTMLInputElement).value
    };

    try {
      if (id) {
        await apiFetch(`/clientes/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
      } else {
        await apiFetch('/clientes', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
      }
      modalForm.hide();
      await loadClientes();
      renderClientesTable(clientes);
    } catch (err) {
      alert('Error al guardar cliente: ' + errorMessage(err));
    }
  });

  // Open CRM Unified Ficha (Detail Modal)
  async function openFicha(id: string | undefined) {
    if (!id) return;
    const content = requireElement('ficha-cliente-content', HTMLDivElement);
    content.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary" role="status"></div></div>`;
    modalFicha.show();

    try {
      const c = await apiFetch<ClienteDTO>(`/clientes/${id}`);
      if (!c) throw new Error("No se encontró el cliente.");
      
      // Load History in Parallel
      // Si alguna consulta falla se avisa, en lugar de mostrar "sin compras" como si fuera cierto.
      const fallidas: string[] = [];
      const cargar = async <T,>(url: string, etiqueta: string): Promise<T[]> => {
        try { return (await apiFetch<T[]>(url)) ?? []; }
        catch { fallidas.push(etiqueta); return []; }
      };
      const enc = encodeURIComponent(String(id));
      const [compras, reparaciones, facturas] = await Promise.all([
        cargar<CompraCliente>(`/ventas?cliente=${enc}`, 'compras'),
        cargar<ReparacionCliente>(`/reparaciones?cliente=${enc}`, 'reparaciones'),
        cargar<FacturaCliente>(`/facturas?cliente=${enc}`, 'facturas')
      ]);

      const formatter = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

      const facturasMora = facturas.filter(f => ['pendiente', 'abono_parcial', 'vencida'].includes(f.estado));
      // Deuda real = saldo pendiente de cartera (no el total de las facturas con abonos).
      let totalDeuda: number;
      try {
        const cuentas = (await apiFetch<{ saldoPendiente: string | number; estado: string }[]>(`/cartera?cliente=${enc}`)) ?? [];
        totalDeuda = cuentas.filter(c => c.estado !== 'pagada')
          .reduce((acc, c) => acc + (parseFloat(String(c.saldoPendiente)) || 0), 0);
      } catch {
        // Sin acceso a cartera: aproximación con facturas pendientes.
        totalDeuda = facturasMora.reduce((acc, curr) => acc + parseFloat(curr.total), 0);
      }
      if (fallidas.length) {
        showToast('Información incompleta', `No se pudo cargar: ${fallidas.join(', ')}. La ficha puede estar incompleta.`, 'warning');
      }

      // Compras List HTML
      const comprasHtml = compras.length > 0 ? compras.map(com => `
        <tr>
          <td data-m="title"><span class="badge bg-blue text-white">${escapeHtml(com.numeroVenta)}</span></td>
          <td data-m="meta">${new Date(com.createdAt).toLocaleDateString()}</td>
          <td data-m="value" class="text-end fw-bold">${formatter.format(Number(com.total))}</td>
          <td data-m="status">${escapeHtml(com.pagos.map(p => etiqueta(p.metodo)).join(' + '))}</td>
        </tr>
      `).join('') : '<tr><td colspan="4" class="text-center py-3 text-secondary">Este cliente no ha realizado compras de catálogo.</td></tr>';

      // Reparaciones List HTML
      const reparacionesHtml = reparaciones.length > 0 ? reparaciones.map(rep => {
        let badgeClass = 'bg-blue-lt';
        if (rep.estado === 'entregado') badgeClass = 'bg-success-lt';
        else if (rep.estado === 'listo') badgeClass = 'bg-green-lt';
        else if (rep.estado === 'cancelado') badgeClass = 'bg-danger-lt';

        return `
          <tr>
            <td data-m="meta"><span class="badge bg-purple text-white">${escapeHtml(rep.numeroOrden)}</span></td>
            <td data-m="note">${new Date(rep.createdAt).toLocaleDateString()}</td>
            <td data-m="title">${escapeHtml(rep.tipoEquipo)} ${escapeHtml(rep.marca)} ${escapeHtml(rep.modelo)}</td>
            <td data-m="status"><span class="badge ${badgeClass}">${escapeHtml(etiqueta(rep.estado))}</span></td>
            <td data-m="value" class="text-end fw-bold">${formatter.format(Number(rep.totalCobrado))}</td>
          </tr>
        `;
      }).join('') : '<tr><td colspan="5" class="text-center py-3 text-secondary">Este cliente no registra órdenes de taller.</td></tr>';

      content.innerHTML = `
        <div class="modal-header">
          <h5 class="modal-title"><i class="ti ti-user-check me-1"></i>Ficha del Cliente CRM: <strong>${escapeHtml(c.nombre)}</strong></h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body">
          <div class="row mb-4">
            <!-- Columna Datos del Cliente -->
            <div class="col-md-7 border-end">
              <h4 class="text-primary mb-3">Información de Contacto</h4>
              <table class="table table-sm table-striped">
                <tbody>
                  <tr><th style="width: 140px;">Cédula / NIT</th><td>${escapeHtml(c.documento || 'No registrado')}</td></tr>
                  <tr><th>Teléfono</th><td>${escapeHtml(c.telefono || 'No registrado')}</td></tr>
                  <tr><th>Correo Electrónico</th><td>${escapeHtml(c.email || 'No registrado')}</td></tr>
                  <tr><th>Dirección</th><td>${escapeHtml(c.direccion || 'No registrada')}</td></tr>
                  <tr><th>Fecha Registro</th><td>${new Date(c.createdAt).toLocaleDateString()}</td></tr>
                </tbody>
              </table>
            </div>
            <!-- Columna Deuda / Finanzas -->
            <div class="col-md-5">
              <h4 class="text-primary mb-3">Estado de Cuenta</h4>
              <div class="card p-3 ${totalDeuda > 0 ? 'bg-danger-lt' : 'bg-success-lt'}">
                <span class="text-secondary small">Deuda Total Pendiente:</span>
                <div class="h1 fw-bold ${totalDeuda > 0 ? 'text-danger' : 'text-success'} mb-0">${formatter.format(totalDeuda)}</div>
                ${totalDeuda > 0 ? `<span class="small text-danger mt-1">Registra ${facturasMora.length} factura(s) pendiente(s) de pago.</span>` : '<span class="small text-success mt-1">Al día con sus cuentas.</span>'}
              </div>
            </div>
          </div>

          <!-- Pestañas de Historial -->
          <div class="card mt-4">
            <div class="card-header">
              <ul class="nav nav-tabs card-header-tabs" data-bs-toggle="tabs" role="tablist">
                <li class="nav-item" role="presentation">
                  <a href="#tab-cli-compras" class="nav-link active" data-bs-toggle="tab" aria-selected="true" role="tab">
                    <i class="ti ti-shopping-cart me-1"></i> Historial de Compras
                  </a>
                </li>
                <li class="nav-item" role="presentation">
                  <a href="#tab-cli-reparaciones" class="nav-link" data-bs-toggle="tab" aria-selected="false" role="tab" tabindex="-1">
                    <i class="ti ti-tool me-1"></i> Historial de Taller
                  </a>
                </li>
              </ul>
            </div>
            <div class="card-body">
              <div class="tab-content">
                <!-- Compras -->
                <div class="tab-pane active show" id="tab-cli-compras" role="tabpanel">
                  <table data-m-cards class="table table-sm table-vcenter">
                    <thead>
                      <tr>
                        <th>No. Venta</th>
                        <th>Fecha</th>
                        <th class="text-end">Total</th>
                        <th>Pago</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${comprasHtml}
                    </tbody>
                  </table>
                </div>

                <!-- Reparaciones -->
                <div class="tab-pane" id="tab-cli-reparaciones" role="tabpanel">
                  <table data-m-cards class="table table-sm table-vcenter">
                    <thead>
                      <tr>
                        <th>No. Orden</th>
                        <th>Fecha</th>
                        <th>Dispositivo</th>
                        <th>Estado</th>
                        <th class="text-end">Costo Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${reparacionesHtml}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" data-bs-dismiss="modal">Cerrar Ficha</button>
        </div>
      `;

    } catch (err) {
      content.innerHTML = `<div class="alert alert-danger m-3">${escapeHtml(errorMessage(err))}</div>`;
    }
  }
  watchDataChanges(container, ["clientes","ventas","cartera","facturas"], async () => {
    await loadClientes(); document.getElementById('crm-search-input')?.dispatchEvent(new Event('input'));
  });

}
