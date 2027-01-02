import { etiqueta } from '../utils/etiquetas.js';
import type { SedeDTO } from '../../../../shared/contracts';
import type { FacturaDocumento, EmpresaDocumento } from '../types/documents.js';
import { requireField } from '../utils/dom.js';
interface FacturaDTO extends FacturaDocumento { id: string; cliente: (NonNullable<FacturaDocumento['cliente']> & { email?: string | null }) | null; venta?: (NonNullable<FacturaDocumento['venta']> & { numeroVenta: string }) | null; ordenReparacion?: (NonNullable<FacturaDocumento['ordenReparacion']> & { numeroOrden: string }) | null; }
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { watchDataChanges } from '../utils/live-data.js';
import { apiFetch } from '../api.js';
import { requireUsuario } from '../auth.js';
import { showConfirm, showToast } from '../utils/toast.js';
import { erpHeader } from '../utils/module-shell.js';
import { erpAction, erpActions } from '../utils/action-buttons.js';
import { renderFacturaDocumento, printFacturaDocumento } from '../utils/factura-document.js';
import { escapeHtml } from '../utils/html.js';
import { reprintPosTicket } from '../utils/pos-ticket-reprint.js';

export async function initFacturacion(container: HTMLElement) {
  const usuario = requireUsuario();
  const isAdminOrGerente = ['admin', 'superadmin', 'gerente_sede'].includes(usuario.rol);
  let facturas: FacturaDTO[] = [];
  let sedes: SedeDTO[] = [];

  async function loadData() {
    try {
      facturas = (await apiFetch<FacturaDTO[]>('/facturas')) ?? [];
      sedes = (await apiFetch<SedeDTO[]>('/config/sedes').catch(() => [])) ?? [];
    } catch (e) {
      console.error('Error al cargar facturas:', e);
    }
  }

  await loadData();

  container.innerHTML = `
    <div class="container-xl erp-module">
      ${erpHeader({
        title: 'Facturación',
        subtitle: 'Consulta, impresión y anulación de comprobantes'
      })}

      <div class="erp-list-workspace">
      <div class="card erp-filter-card d-print-none" data-plegable>
        <div class="card-body"><button type="button" class="m-filters" data-m-filters aria-expanded="false"><i class="ti ti-adjustments-horizontal" aria-hidden="true"></i><span>Filtros</span></button>
          <form id="form-filtros-facturacion" class="row g-2 align-items-end">
            <div data-m-keep class="col-md-3">
              <label class="form-label">Buscar</label>
              <input type="text" id="filtro-buscar" class="form-control" placeholder="No. Factura o Cliente…" spellcheck="false">
            </div>
            <div class="col-md-2">
              <label class="form-label">Estado</label>
              <select id="filtro-estado" class="form-select">
                <option value="">Todos</option>
                <option value="pagada">Pagada</option>
                <option value="pendiente">Pendiente</option>
                <option value="abono_parcial">Abono Parcial</option>
                <option value="vencida">Vencida</option>
                <option value="anulada">Anulada</option>
              </select>
            </div>
            ${isAdminOrGerente && ['admin', 'superadmin'].includes(usuario.rol) ? `
              <div class="col-md-2">
                <label class="form-label">Sede</label>
                <select id="filtro-sede" class="form-select">
                  <option value="">Todas</option>
                  ${sedes.map(s => `<option value="${s.id}">${escapeHtml(s.nombre)}</option>`).join('')}
                </select>
              </div>
            ` : '<input type="hidden" id="filtro-sede" value="">'}
            <div class="col-md-2">
              <label class="form-label">Desde</label>
              <input type="date" id="filtro-desde" class="form-control">
            </div>
            <div class="col-md-2">
              <label class="form-label">Hasta</label>
              <input type="date" id="filtro-hasta" class="form-control">
            </div>
            <div class="col-md-1 d-flex align-items-end">
              <button type="submit" class="btn btn-primary w-100 erp-filter-submit" aria-label="Filtrar facturas"><i class="ti ti-filter me-1"></i>Filtrar</button>
            </div>
          </form>
        </div>
      </div>

      <div class="card erp-table-panel">
        <div class="table-responsive">
          <table data-m-cards class="table table-vcenter card-table table-hover mb-0">
            <thead>
              <tr>
                <th>No. Factura</th>
                <th>Fecha</th>
                <th>Cliente</th>
                <th>Sede</th>
                <th>Origen</th>
                <th class="text-end">Total</th>
                <th class="text-center">Estado</th>
                <th class="text-end">Acciones</th>
              </tr>
            </thead>
            <tbody id="facturas-table-body">
              <!-- Carga dinámica -->
            </tbody>
          </table>
        </div>
      </div>
      </div>
    </div>

    <!-- Modal Detalle Factura -->
    <div class="modal modal-blur fade" id="modal-detalle-factura" tabindex="-1" role="dialog" aria-hidden="true">
      <div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable" role="document">
        <div class="modal-content" id="detalle-factura-content">
          <!-- Carga dinámica -->
        </div>
      </div>
    </div>
  `;

  const tbody = requireElement('facturas-table-body', HTMLTableSectionElement);
  const modalDetalle = new bootstrap.Modal(requireElement('modal-detalle-factura', HTMLDivElement));

  function renderFacturasTable(data: readonly FacturaDTO[]) {
    const formatter = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 });

    if (data.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-secondary">No se encontraron facturas registradas.</td></tr>`;
      return;
    }

    tbody.innerHTML = data.map(f => {
      let badgeClass = 'bg-blue-lt';
      if (f.estado === 'pagada') badgeClass = 'bg-success-lt';
      else if (f.estado === 'anulada') badgeClass = 'bg-danger-lt';
      else if (f.estado === 'vencida') badgeClass = 'bg-red-lt';
      else if (f.estado === 'abono_parcial') badgeClass = 'bg-warning-lt';

      const origen = f.venta
        ? `Venta (${f.venta.numeroVenta})`
        : (f.ordenReparacion
          ? `Taller (${f.ordenReparacion.numeroOrden})`
          : (f.ordenInstalacion ? `Instalación (${f.ordenInstalacion.numeroOrden})` : 'Manual'));

      const puedeEnviarEmail = f.estado !== 'anulada' && f.cliente?.email;

      return `
        <tr>
          <td data-m="meta"><strong class="text-blue">${escapeHtml(f.numeroFactura)}</strong></td>
          <td data-m="note">${new Date(f.createdAt).toLocaleDateString()}</td>
          <td data-m="title">${escapeHtml(f.cliente ? f.cliente.nombre : 'Cliente General')}</td>
          <td data-m="hide">${escapeHtml(f.sede ? f.sede.nombre : 'N/A')}</td>
          <td data-m="flag">${origen}</td>
          <td data-m="value" class="text-end fw-bold">${formatter.format(Number(f.total))}</td>
          <td data-m="status" class="text-center">
            <span class="badge ${badgeClass} px-2 py-1">${escapeHtml(etiqueta(f.estado))}</span>
          </td>
          <td data-m="actions" class="text-end erp-td-actions">
            ${erpActions(`
              ${erpAction('view', { className: 'btn-ver-factura', attrs: { 'data-id': f.id } })}
              ${f.venta ? erpAction('ticket', { className: 'btn-ticket-factura', title: 'Reimprimir ticket POS', attrs: { 'data-id': f.id } }) : ''}
              ${erpAction('pdf', { className: 'btn-pdf-factura', attrs: { 'data-id': f.id } })}
              ${puedeEnviarEmail ? erpAction('mail', { className: 'btn-email-factura', attrs: { 'data-id': f.id, 'data-email': f.cliente?.email } }) : ''}
              ${isAdminOrGerente && f.estado !== 'anulada' ? erpAction('anular', { className: 'btn-anular-factura', attrs: { 'data-id': f.id } }) : ''}
            `)}
          </td>
        </tr>
      `;
    }).join('');

    // Attach listeners
    document.querySelectorAll('.btn-ver-factura').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => openDetalle(btn.dataset.id));
    });

    document.querySelectorAll('.btn-pdf-factura').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => downloadPdf(btn.dataset.id));
    });

    document.querySelectorAll('.btn-ticket-factura').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => reprintPosTicket(btn.dataset.id));
    });

    document.querySelectorAll('.btn-email-factura').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => enviarFacturaEmail(btn.dataset.id, btn.dataset.email));
    });

    document.querySelectorAll('.btn-anular-factura').forEach(btn => {
      if (!(btn instanceof HTMLButtonElement)) return;
      btn.addEventListener('click', () => anularFactura(btn.dataset.id));
    });
  }

  renderFacturasTable(facturas);

  // Filters Submit
  async function loadFacturasFiltradas() {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4"><div class="spinner-border text-primary" role="status"></div></td></tr>`;
    
    try {
      const buscar = requireElement('filtro-buscar', HTMLInputElement).value;
      const estado = requireElement('filtro-estado', HTMLSelectElement).value;
      const sede = requireField('filtro-sede').value;
      const desde = requireElement('filtro-desde', HTMLInputElement).value;
      const hasta = requireElement('filtro-hasta', HTMLInputElement).value;

      const params = [];
      if (buscar) params.push(`buscar=${encodeURIComponent(buscar)}`);
      if (estado) params.push(`estado=${estado}`);
      if (sede) params.push(`sede=${sede}`);
      if (desde) params.push(`desde=${desde}`);
      if (hasta) params.push(`hasta=${hasta}`);

      const query = params.length > 0 ? '?' + params.join('&') : '';
      const filtradas = (await apiFetch<FacturaDTO[]>(`/facturas${query}`)) ?? [];
      renderFacturasTable(filtradas);
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-danger">Error: ${escapeHtml(errorMessage(err))}</td></tr>`;
    }
  }
  requireElement('form-filtros-facturacion', HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    loadFacturasFiltradas();
  });

  // Open Details Modal
  async function openDetalle(id: string | undefined) {
    if (!id) return;
    const content = requireElement('detalle-factura-content', HTMLDivElement);
    content.innerHTML = `<div class="text-center py-5"><div class="spinner-border text-primary" role="status"></div></div>`;
    modalDetalle.show();

    try {
      const [f, config] = await Promise.all([
        apiFetch<FacturaDTO>(`/facturas/${id}`),
        apiFetch<EmpresaDocumento>('/config/sistema').catch(() => ({}))
      ]);

      if (!f) throw new Error("No se encontró la factura.");
      content.innerHTML = `
        <div class="modal-header d-print-none">
          <h5 class="modal-title">Comprobante de venta <strong>${escapeHtml(f.numeroFactura)}</strong></h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
        </div>
        <div class="modal-body cot-doc-modal-body">
          ${renderFacturaDocumento(f, config ?? {})}
        </div>
        <div class="modal-footer d-print-none">
          ${f.venta ? `
          <button type="button" class="btn btn-outline-dark" id="btn-ticket-pos-factura">
            <i class="ti ti-receipt me-1"></i> Ticket POS
          </button>` : ''}
          <button type="button" class="btn btn-outline-secondary" id="btn-imprimir-factura">
            <i class="ti ti-printer me-1"></i> Imprimir carta
          </button>
          <button type="button" class="btn btn-primary" id="modal-download-pdf">
            <i class="ti ti-file-text me-1"></i> Descargar PDF
          </button>
          ${f.cliente?.email && f.estado !== 'anulada' ? `
          <button type="button" class="btn btn-outline-primary" id="modal-email-factura">
            <i class="ti ti-mail me-1"></i> Enviar correo
          </button>` : ''}
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cerrar</button>
        </div>
      `;

      document.getElementById('btn-ticket-pos-factura')?.addEventListener('click', () => reprintPosTicket(f.id, config ?? undefined));
      document.getElementById('btn-imprimir-factura')?.addEventListener('click', () => printFacturaDocumento());
      document.getElementById('modal-download-pdf')?.addEventListener('click', () => downloadPdf(f.id, f.numeroFactura));
      document.getElementById('modal-email-factura')?.addEventListener('click', () => enviarFacturaEmail(f.id, f.cliente?.email));
    } catch (err) {
      content.innerHTML = `<div class="alert alert-danger m-3">${escapeHtml(errorMessage(err))}</div>`;
    }
  }

  // Download PDF Action
  async function downloadPdf(id: string | undefined, numero?: string) {
    if (!id) return;
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/facturas/${id}/pdf`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!response.ok) throw new Error('No se pudo descargar el PDF de la factura.');
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `factura_${numero || id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      alert(errorMessage(e));
    }
  }

  async function enviarFacturaEmail(id: string | undefined, email: string | null | undefined) {
    if (!id) return;
    if (!email) {
      showToast('Sin correo', 'El cliente no tiene email registrado.', 'warning');
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>(`/facturas/${id}/enviar-email`, { method: 'POST' });
      showToast('Correo enviado', res?.message || `Factura enviada a ${email}.`, 'success');
    } catch (err) {
      showToast('Error', errorMessage(err), 'error');
    }
  }

  // Void Invoice Action (Nota Crédito)
  async function anularFactura(id: string | undefined) {
    if (!id) return;
    const verificado = await showConfirm(
      'Anular factura completa',
      'Esto anula TODA la factura (no es una devolución parcial de un producto). Devuelve el stock completo, revierte IMEI y ajusta la caja abierta. Irreversible. Para devolver solo un ítem use Historial de Ventas → Devolver.'
    );
    if (!verificado) {
      return;
    }

    try {
      const res = await apiFetch<{ message: string }>(`/facturas/${id}/nota-credito`, { method: 'POST' });
      alert(res?.message);
      await loadData();
      renderFacturasTable(facturas);
    } catch (err) {
      alert('Error al anular factura: ' + errorMessage(err));
    }
  }
  watchDataChanges(container, ["facturas","ventas","reparaciones","instalaciones","cartera","config"], async () => {
    await loadFacturasFiltradas();
  });

}
