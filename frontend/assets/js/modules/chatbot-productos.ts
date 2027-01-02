import type { CompletarProducto, CompletarProductosDTO } from '../../../../shared/contracts.js';
import { apiRequired } from '../utils/api-required.js';
import { eventElement, requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { escapeHtml } from '../utils/html.js';
import { showConfirm, showToast } from '../utils/toast.js';

const FILTROS = [['precio', 'Sin precio'], ['foto', 'Sin foto'], ['descripcion', 'Sin descripción'], ['todo', 'Todos']] as const;
const numero = (valor: number) => valor.toLocaleString('es-CO', { maximumFractionDigits: 0 });
const soloDigitos = (texto: string) => texto.replace(/\D/g, '').slice(0, 10);

/** Pestaña Productos: completar precio, foto y descripción empezando por lo más vendido. */
export function montarProductos(panel: HTMLElement, signal: AbortSignal): { abrir(): void } {
  let falta = 'precio', pagina = 1, pedido = 0, abierto = false, espera = 0;
  const productos = new Map<string, CompletarProducto>();
  panel.innerHTML = `<div class="card"><div class="card-body">
      <p class="text-secondary">El bot responde con lo que hay aquí. Empieza por los primeros: son los que más se vendieron en los últimos 6 meses.</p>
      <div class="cp-filtros mb-3" id="cp-filtros" role="group" aria-label="Qué falta"></div>
      <div class="cp-busqueda"><input type="search" id="cp-buscar" class="form-control" placeholder="Buscar producto…" aria-label="Buscar producto" autocomplete="off">
        <label class="form-check form-switch mb-0"><input type="checkbox" id="cp-agotados" class="form-check-input"><span class="form-check-label">Incluir agotados</span></label></div>
    </div><div id="cp-lista" class="cp-lista" aria-live="polite"></div>
    <div class="card-body text-center" id="cp-pie" hidden><button type="button" class="btn btn-outline-secondary" id="cp-mas">Ver más</button></div></div>`;
  const lista = requireElement('cp-lista', HTMLElement), filtros = requireElement('cp-filtros', HTMLElement), pie = requireElement('cp-pie', HTMLElement);
  const buscar = requireElement('cp-buscar', HTMLInputElement), agotados = requireElement('cp-agotados', HTMLInputElement);

  const pintarFiltros = (t: CompletarProductosDTO['totales'] | null) => {
    filtros.innerHTML = FILTROS.map(([id, nombre]) => `<button type="button" class="btn btn-sm ${id === falta ? 'btn-primary' : 'btn-outline-secondary'}" data-falta="${id}" aria-pressed="${id === falta}">${nombre}${t ? ` · ${numero(id === 'todo' ? t.productos : t[id])}` : ''}</button>`).join('');
  };
  const foto = (p: CompletarProducto) => `<label class="cp-foto" title="${p.imagenUrl ? 'Cambiar foto' : 'Agregar foto'}"><input type="file" accept="image/jpeg,image/png,image/webp" class="visually-hidden" data-foto aria-label="Foto de ${escapeHtml(p.nombre)}">
      ${p.imagenUrl ? `<img src="${escapeHtml(p.imagenUrl)}" alt="" loading="lazy">` : '<i class="ti ti-camera-plus" aria-hidden="true"></i><span>Foto</span>'}</label>
      ${p.imagenUrl ? '<button type="button" class="btn btn-sm btn-link text-danger p-0" data-quitar-foto>Quitar</button>' : ''}`;
  const fila = (p: CompletarProducto) => `<form class="cp-item" data-id="${p.id}"><div class="cp-item__foto">${foto(p)}</div><div class="cp-item__datos">
      <div><strong>${escapeHtml(p.nombre)}</strong> <small class="text-secondary">${p.vendidos ? `${numero(p.vendidos)} vendidos` : 'Sin ventas recientes'}${p.disponible ? '' : ' · Agotado'}</small></div>
      <div class="cp-item__campos"><label class="cp-precio"><span class="form-label">Precio</span><span class="input-group"><span class="input-group-text">$</span><input type="text" class="form-control" inputmode="numeric" autocomplete="off" data-precio value="${p.precioVenta >= 2 ? numero(p.precioVenta) : ''}" placeholder="0"></span></label>
        <label class="cp-descripcion"><span class="form-label">Descripción</span><textarea class="form-control" rows="2" maxlength="2000" data-descripcion placeholder="Qué trae, si es nueva o usada, color, capacidad…">${escapeHtml(p.descripcion ?? '')}</textarea></label></div>
      <div class="text-end"><button type="submit" class="btn btn-sm btn-primary" disabled>Guardar</button></div></div></form>`;

  const cargar = async (continuar = false) => {
    const mio = ++pedido;
    pagina = continuar ? pagina + 1 : 1;
    const r = await apiRequired<CompletarProductosDTO>(`/productos/completar?${new URLSearchParams({ falta, pagina: String(pagina), q: buscar.value.trim(), agotados: agotados.checked ? '1' : '0' })}`);
    if (signal.aborted || mio !== pedido) return;
    if (!continuar) { lista.innerHTML = ''; productos.clear(); }
    // Al completar productos la lista se corre: se omiten los que ya se ven.
    const nuevos = r.productos.filter(p => !productos.has(p.id));
    for (const p of nuevos) productos.set(p.id, p);
    lista.insertAdjacentHTML('beforeend', nuevos.map(fila).join(''));
    if (!productos.size) lista.innerHTML = `<p class="text-secondary text-center p-4 mb-0">${buscar.value.trim() ? 'No hay productos con ese nombre en esta lista.' : '¡Listo! Aquí no falta nada.'}</p>`;
    pie.hidden = !r.hayMas; pintarFiltros(r.totales);
  };
  const totales = async () => {
    const r = await apiRequired<CompletarProductosDTO>(`/productos/completar?${new URLSearchParams({ falta: 'precio', agotados: agotados.checked ? '1' : '0' })}`);
    if (!signal.aborted) pintarFiltros(r.totales);
  };
  const recargar = () => void cargar().catch(error => { if (!signal.aborted) { lista.innerHTML = `<div class="alert alert-warning m-3">${escapeHtml(errorMessage(error))}</div>`; } });
  const pendientes = () => lista.querySelector('.cp-item button[type=submit]:not([disabled])');
  const cambiarVista = async (aplicar: () => void, deshacer?: () => void) => {
    if (pendientes() && !await showConfirm('Hay cambios sin guardar', 'Si cambias la lista se perderán. ¿Continuar?')) { deshacer?.(); return; }
    aplicar(); recargar();
  };

  const de = (nodo: Element) => { const form = nodo.closest<HTMLFormElement>('.cp-item'), producto = productos.get(form?.dataset.id ?? ''); return form && producto ? { form, producto } : null; };
  const leer = (form: HTMLFormElement) => ({ precio: form.querySelector<HTMLInputElement>('[data-precio]')?.value ?? '', descripcion: form.querySelector<HTMLTextAreaElement>('[data-descripcion]')?.value.trim() ?? '' });
  const cambios = (form: HTMLFormElement, p: CompletarProducto) => {
    const { precio, descripcion } = leer(form), valor = Number(soloDigitos(precio));
    return { ...(soloDigitos(precio) && valor !== p.precioVenta ? { precioVenta: valor } : {}), ...(descripcion !== (p.descripcion ?? '').trim() ? { descripcion } : {}) };
  };
  lista.addEventListener('input', event => {
    const campo = eventElement(event), item = de(campo);
    if (!item || campo.matches('[data-foto]')) return;
    if (campo instanceof HTMLInputElement) { const d = soloDigitos(campo.value); campo.value = d ? numero(Number(d)) : ''; }
    const boton = item.form.querySelector<HTMLButtonElement>('button[type=submit]');
    if (boton) { boton.disabled = !Object.keys(cambios(item.form, item.producto)).length; boton.textContent = 'Guardar'; }
  }, { signal });
  lista.addEventListener('submit', async event => {
    event.preventDefault();
    const item = de(eventElement(event)), boton = item?.form.querySelector<HTMLButtonElement>('button[type=submit]');
    if (!item || !boton) return;
    const cuerpo = cambios(item.form, item.producto);
    if (!Object.keys(cuerpo).length) return;
    boton.disabled = true;
    try {
      Object.assign(item.producto, await apiRequired<Pick<CompletarProducto, 'precioVenta' | 'descripcion'>>(`/productos/completar/${item.producto.id}`, { method: 'PUT', body: JSON.stringify(cuerpo) }));
      if (signal.aborted) return;
      const quedan = !!Object.keys(cambios(item.form, item.producto)).length; // siguió escribiendo mientras se guardaba
      boton.disabled = !quedan; boton.textContent = quedan ? 'Guardar' : 'Guardado';
      await totales();
    } catch (error) { boton.disabled = false; if (!signal.aborted) showToast('No se guardó', errorMessage(error), 'error'); }
  }, { signal });
  const pintarFoto = (form: HTMLFormElement, p: CompletarProducto) => { const caja = form.querySelector('.cp-item__foto'); if (caja) caja.innerHTML = foto(p); };
  lista.addEventListener('change', async event => {
    const campo = eventElement(event), item = de(campo);
    if (!item || !(campo instanceof HTMLInputElement) || !campo.matches('[data-foto]') || !campo.files?.[0]) return;
    const datos = new FormData(); datos.append('foto', campo.files[0]);
    item.form.querySelector('.cp-foto')?.classList.add('is-subiendo');
    try {
      const r = await apiRequired<{ imagenUrl: string }>(`/productos/completar/${item.producto.id}/foto`, { method: 'POST', body: datos });
      item.producto.imagenUrl = r.imagenUrl;
      if (!signal.aborted) await totales();
    } catch (error) { if (!signal.aborted) showToast('No se subió la foto', errorMessage(error), 'error'); }
    if (!signal.aborted) pintarFoto(item.form, item.producto);
  }, { signal });
  lista.addEventListener('click', async event => {
    const item = de(eventElement(event));
    if (!item || !eventElement(event).closest('[data-quitar-foto]')) return;
    if (!await showConfirm('Quitar foto', `El bot ya no podrá enviar la foto de ${item.producto.nombre}.`)) return;
    try {
      await apiRequired(`/productos/completar/${item.producto.id}/foto`, { method: 'DELETE' });
      item.producto.imagenUrl = null;
      if (!signal.aborted) { pintarFoto(item.form, item.producto); await totales(); }
    } catch (error) { if (!signal.aborted) showToast('No se quitó la foto', errorMessage(error), 'error'); }
  }, { signal });
  filtros.addEventListener('click', event => {
    const elegido = eventElement(event).closest<HTMLElement>('[data-falta]')?.dataset.falta;
    if (elegido && elegido !== falta) void cambiarVista(() => { falta = elegido; });
  }, { signal });
  buscar.addEventListener('input', () => { clearTimeout(espera); espera = window.setTimeout(() => void cambiarVista(() => undefined), 350); }, { signal });
  agotados.addEventListener('change', () => void cambiarVista(() => undefined, () => { agotados.checked = !agotados.checked; }), { signal });
  requireElement('cp-mas', HTMLButtonElement).addEventListener('click', event => {
    const boton = event.currentTarget as HTMLButtonElement; boton.disabled = true;
    void cargar(true).catch(error => { pagina--; if (!signal.aborted) showToast('No se pudo cargar', errorMessage(error), 'error'); }).finally(() => { boton.disabled = false; });
  }, { signal });
  pintarFiltros(null);
  return { abrir() { if (!abierto) { abierto = true; recargar(); } } };
}
