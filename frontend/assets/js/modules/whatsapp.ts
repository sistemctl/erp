import type { WhatsappChat, WhatsappMensaje } from '../../../../shared/contracts.js';
import { requireUsuario } from '../auth.js';
import { apiRequired } from '../utils/api-required.js';
import { eventElement, requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { escapeHtml } from '../utils/html.js';
import { iniciarAvisosDispositivo } from '../utils/avisos-dispositivo.js';
import { watchDataChanges } from '../utils/live-data.js';
import { erpHeader } from '../utils/module-shell.js';
import { showConfirm, showToast } from '../utils/toast.js';

interface Detalle { chat: WhatsappChat; mensajes: WhatsappMensaje[]; }
const ARCHIVOS: Record<string, string> = { imagen: 'Ver foto', audio: 'Escuchar audio', video: 'Ver video', documento: 'Abrir documento', sticker: 'Ver sticker' };
const ENVIOS: Record<string, { icono: string; texto: string }> = {
  enviando: { icono: 'ti-clock', texto: 'Enviando' }, enviado: { icono: 'ti-check', texto: 'Enviado' }, entregado: { icono: 'ti-checks', texto: 'Entregado' },
  leido: { icono: 'ti-checks text-primary', texto: 'Leído' }, fallido: { icono: 'ti-alert-circle text-danger', texto: 'No se envió' }
};
const hora = (fecha: string) => new Date(fecha).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' });
const dia = (fecha: string | number) => new Date(fecha).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' });
const momento = (fecha: string | null) => !fecha ? '' : dia(fecha) === dia(Date.now()) ? hora(fecha) : dia(fecha);
const espera = (desde: string) => {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(desde)) / 60_000));
  return min < 1 ? 'Espera ahora' : min < 60 ? `Espera hace ${min} min` : min < 1440 ? `Espera hace ${Math.floor(min / 60)} h` : `Espera hace ${Math.floor(min / 1440)} d`;
};
/** Texto seguro con enlaces y el formato de WhatsApp: *negrita* y líneas completas en _cursiva_. */
const conFormato = (texto: string) => escapeHtml(texto)
  .replace(/https?:\/\/[^\s<]+/g, url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`)
  .replace(/(^|\s)\*([^*\s](?:[^*\n]*[^*\s])?)\*(?=\s|[.,:;!?]|$)/g, '$1<strong>$2</strong>').replace(/^_(.+)_$/gm, '<em>$1</em>');

let limpiar: (() => void) | null = null;
export async function initWhatsapp(container: HTMLElement): Promise<void> {
  destroyWhatsapp();
  const usuario = requireUsuario();
  if (!['admin', 'superadmin', 'gerente_sede'].includes(usuario.rol)) {
    container.innerHTML = '<div class="container-xl erp-module py-5"><div class="alert alert-danger">No tienes permisos para ver los chats.</div></div>';
    return;
  }
  const eventos = new AbortController();
  const opciones = { signal: eventos.signal };
  const urls = new Set<string>();
  container.innerHTML = `
    <div class="container-xl erp-module wa-module" id="wa-module">
      ${erpHeader({ title: 'Chats', subtitle: 'Conversaciones de WhatsApp con tus clientes' })}
      <div class="card wa-panel" id="wa-panel">
        <aside class="wa-lista">
          <div class="wa-filtros">
            <input type="search" id="wa-buscar" class="form-control" placeholder="Buscar nombre o número…" aria-label="Buscar chat" autocomplete="off">
            <label class="form-check form-switch mb-0"><input type="checkbox" id="wa-esperando" class="form-check-input"><span class="form-check-label">Solo los que esperan</span></label>
            <button type="button" id="wa-avisos" class="btn btn-sm btn-outline-secondary">Activar avisos</button>
          </div>
          <div id="wa-chats" class="wa-chats"><p class="text-secondary p-3 mb-0">Cargando…</p></div>
        </aside>
        <section class="wa-chat" id="wa-chat" aria-label="Conversación"><div class="wa-vacio text-secondary">Elige un chat para ver la conversación.</div></section>
      </div>
    </div>`;
  iniciarAvisosDispositivo('wa-avisos', eventos.signal);
  const panel = requireElement('wa-panel', HTMLElement), lista = requireElement('wa-chats', HTMLElement), vista = requireElement('wa-chat', HTMLElement);
  const buscar = requireElement('wa-buscar', HTMLInputElement), soloEspera = requireElement('wa-esperando', HTMLInputElement);
  let chats: WhatsappChat[] = [], abierto: string | null = null, actual: Detalle | null = null, pedido = 0, ocupado = false;

  const pintarLista = () => {
    lista.innerHTML = chats.map(c => `<button type="button" class="wa-item${c.id === abierto ? ' is-abierto' : ''}" data-chat="${c.id}">
      <span class="wa-item__fila"><strong>${escapeHtml(c.nombre)}</strong><small>${momento(c.ultimoMensajeEn)}</small></span>
      <span class="wa-item__fila"><span class="wa-item__texto">${escapeHtml(c.ultimoTexto)}</span>${c.noLeidos ? `<span class="badge bg-primary text-white">${c.noLeidos}</span>` : ''}</span>
      <span class="wa-item__fila">${c.esperandoDesde ? `<span class="badge bg-warning-lt">${espera(c.esperandoDesde)}</span>${c.estado === 'bot' ? '<span class="badge bg-secondary-lt">Bot</span>' : ''}` : c.estado === 'bot' ? '<span class="badge bg-secondary-lt">Bot</span>' : `<span class="badge bg-success-lt">${escapeHtml(c.asignadoNombre ?? 'Asesor')}</span>`}</span>
    </button>`).join('') || `<p class="text-secondary p-3 mb-0">${buscar.value.trim() || soloEspera.checked ? 'No hay chats con ese filtro.' : 'Aquí aparecerán los chats cuando un cliente escriba a tu WhatsApp.'}</p>`;
  };
  const cargarLista = async () => {
    const mio = ++pedido;
    const nuevos = await apiRequired<WhatsappChat[]>(`/whatsapp/chats?${new URLSearchParams({ q: buscar.value.trim(), filtro: soloEspera.checked ? 'esperando' : '' })}`);
    if (eventos.signal.aborted || mio !== pedido) return;
    chats = nuevos; pintarLista();
  };

  const burbuja = (m: WhatsappMensaje) => {
    const envio = m.envio ? ENVIOS[m.envio] : null;
    const archivo = m.archivo?.url ? `<div class="wa-archivo"><img src="${escapeHtml(m.archivo.url)}" alt="Foto del producto" loading="lazy"></div>` : m.archivo ? `<div class="wa-archivo" data-archivo="${m.id}"><button type="button" class="btn btn-sm btn-outline-secondary">${ARCHIVOS[m.tipo] ?? 'Abrir archivo'}</button></div>` : '';
    const texto = m.contenido ? conFormato(m.contenido) : m.archivo || m.lectura ? '' : '<em>Mensaje que no se puede mostrar. Revísalo con el cliente.</em>';
    return `<div class="chatbot-msj chatbot-msj--${m.rol === 'cliente' ? 'bot' : 'cliente'}${m.rol === 'bot' ? ' wa-msj--bot' : ''}">${m.rol === 'cliente' ? '' : `<span class="wa-msj__autor">${m.rol === 'bot' ? 'Bot' : escapeHtml(m.autor ?? 'Asesor')}</span>`}${archivo}${texto}${m.lectura ? `<span class="wa-msj__lectura">${m.tipo === 'audio' ? 'Transcripción' : 'En la foto'}: ${escapeHtml(m.lectura)}</span>` : ''}${m.permiso ? '<span class="wa-msj__botones"><span>Acepto</span><span>No acepto</span></span>' : ''}<span class="wa-msj__pie">${hora(m.createdAt)}${envio ? ` <i class="ti ${envio.icono}" title="${envio.texto}" aria-label="${envio.texto}"></i>` : ''}</span>${m.errorEnvio ? `<span class="wa-msj__error">${escapeHtml(m.errorEnvio)}</span>` : ''}</div>`;
  };
  const pintarEstado = () => {
    if (!actual) return;
    const { chat } = actual, vencida = !chat.ventanaHasta || Date.parse(chat.ventanaHasta) <= Date.now();
    requireElement('wa-nombre', HTMLElement).innerHTML = `<strong>${escapeHtml(chat.nombre)}</strong><small>${chat.telefono ? `+${escapeHtml(chat.telefono)}` : 'Número oculto por el cliente'}</small>`;
    requireElement('wa-acciones', HTMLElement).innerHTML = `${chat.estado === 'bot' || chat.asignadoA !== usuario.id ? '<button type="button" class="btn btn-sm btn-primary" data-accion="tomar">Tomar chat</button>' : ''}
      ${chat.estado === 'persona' ? '<button type="button" class="btn btn-sm btn-outline-secondary" data-accion="devolver">Devolver al bot</button>' : chat.esperandoDesde ? '<button type="button" class="btn btn-sm btn-outline-secondary" data-accion="devolver">Ya no espera</button>' : ''}
      ${usuario.rol === 'gerente_sede' ? '' : '<button type="button" class="btn btn-sm btn-icon btn-ghost-danger" data-accion="eliminar" aria-label="Eliminar chat" title="Eliminar chat"><i class="ti ti-trash" aria-hidden="true"></i></button>'}`;
    requireElement('wa-estado', HTMLElement).textContent = (chat.estado === 'bot' ? `El bot está respondiendo. Si escribes, tomas el chat.${chat.esperandoDesde ? ` · Pendiente para el equipo${chat.motivo ? `: ${chat.motivo}` : ''}` : ''}`
      : `${chat.asignadoNombre ? `Atiende ${chat.asignadoNombre}` : 'Espera a un asesor'}${chat.motivo ? ` · ${chat.motivo}` : ''}`)
      + (chat.consentimiento && chat.consentimientoEn ? ` · ${chat.consentimiento === 'aceptado' ? 'Aceptó' : 'No aceptó'} el uso de sus datos el ${dia(chat.consentimientoEn)}, ${hora(chat.consentimientoEn)}` : ' · Aún no acepta el uso de sus datos');
    const campo = requireElement('wa-texto', HTMLTextAreaElement);
    campo.disabled = vencida; requireElement('wa-enviar', HTMLButtonElement).disabled = vencida || ocupado;
    campo.placeholder = vencida ? 'Pasaron 24 horas. Podrás escribir cuando el cliente vuelva a escribirte.' : 'Escribe una respuesta…';
  };
  const pintarChat = (detalle: Detalle, abrir: boolean) => {
    const antes = actual; actual = detalle;
    if (abrir) vista.innerHTML = `<header class="wa-cabecera"><button type="button" class="btn btn-icon btn-ghost-secondary wa-volver" id="wa-volver" aria-label="Volver a la lista"><i class="ti ti-arrow-left" aria-hidden="true"></i></button><div id="wa-nombre" class="wa-nombre"></div><div id="wa-acciones" class="btn-list ms-auto flex-nowrap"></div></header>
      <p id="wa-estado" class="wa-estado"></p><div id="wa-mensajes" class="chatbot-mensajes" role="log" aria-live="polite"></div>
      <form id="wa-form" class="wa-form"><textarea id="wa-texto" class="form-control" rows="2" maxlength="4000" aria-label="Respuesta"></textarea><button type="submit" id="wa-enviar" class="btn btn-primary" aria-label="Enviar"><i class="ti ti-send" aria-hidden="true"></i></button></form>`;
    pintarEstado(); // antes de desplazar: cambia la altura de la conversación
    const caja = requireElement('wa-mensajes', HTMLElement);
    if (abrir || JSON.stringify(antes?.mensajes) !== JSON.stringify(detalle.mensajes)) {
      const alFinal = abrir || caja.scrollHeight - caja.scrollTop - caja.clientHeight < 80;
      // Conserva las fotos y audios que ya se abrieron.
      const abiertos = new Map([...caja.querySelectorAll<HTMLElement>('[data-archivo][data-listo]')].map(n => [n.dataset.archivo, n]));
      caja.innerHTML = detalle.mensajes.map(burbuja).join('');
      for (const nodo of caja.querySelectorAll<HTMLElement>('[data-archivo]')) { const previo = abiertos.get(nodo.dataset.archivo); if (previo) nodo.replaceWith(previo); }
      if (alFinal) caja.scrollTop = caja.scrollHeight;
    }
  };
  const cargarChat = async (id: string, abrir: boolean) => {
    const detalle = await apiRequired<Detalle>(`/whatsapp/chats/${id}`);
    if (eventos.signal.aborted || id !== abierto) return;
    pintarChat(detalle, abrir);
    if (!detalle.chat.noLeidos) return;
    await apiRequired(`/whatsapp/chats/${id}/leido`, { method: 'POST', body: '{}' });
    const fila = chats.find(c => c.id === id);
    if (fila && !eventos.signal.aborted) { fila.noLeidos = 0; pintarLista(); }
  };
  const cerrar = () => { abierto = null; actual = null; panel.classList.remove('is-chat'); vista.innerHTML = '<div class="wa-vacio text-secondary">Elige un chat para ver la conversación.</div>'; pintarLista(); };
  const avisarError = (titulo: string, error: unknown) => { if (!eventos.signal.aborted) showToast(titulo, errorMessage(error), 'error'); };

  lista.addEventListener('click', async event => {
    const id = eventElement(event).closest<HTMLElement>('[data-chat]')?.dataset.chat;
    if (!id) return;
    abierto = id; panel.classList.add('is-chat'); pintarLista();
    try { await cargarChat(id, true); await cargarLista(); } catch (error) { avisarError('No se pudo abrir el chat', error); cerrar(); }
  }, opciones);
  let espera_ = 0;
  buscar.addEventListener('input', () => { clearTimeout(espera_); espera_ = window.setTimeout(() => void cargarLista().catch(e => avisarError('No se pudo buscar', e)), 300); }, opciones);
  soloEspera.addEventListener('change', () => void cargarLista().catch(e => avisarError('No se pudo filtrar', e)), opciones);

  const enviar = async () => {
    const campo = requireElement('wa-texto', HTMLTextAreaElement), texto = campo.value.trim(), id = abierto;
    if (!texto || ocupado || !id) return;
    ocupado = true; campo.value = ''; pintarEstado();
    try {
      const detalle = await apiRequired<Detalle>(`/whatsapp/chats/${id}/mensajes`, { method: 'POST', body: JSON.stringify({ texto }) });
      ocupado = false;
      if (eventos.signal.aborted) return;
      if (id === abierto) { pintarChat(detalle, false); const caja = requireElement('wa-mensajes', HTMLElement); caja.scrollTop = caja.scrollHeight; }
      await cargarLista();
    } catch (error) {
      ocupado = false;
      if (!eventos.signal.aborted && id === abierto) { campo.value = texto; pintarEstado(); }
      avisarError('No se envió', error);
    }
  };
  vista.addEventListener('submit', event => { event.preventDefault(); void enviar(); }, opciones);
  vista.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.target instanceof HTMLTextAreaElement && matchMedia('(hover: hover)').matches) { event.preventDefault(); void enviar(); }
  }, opciones);

  const abrirArchivo = async (caja: HTMLElement) => {
    const boton = caja.querySelector('button'), mensaje = actual?.mensajes.find(m => m.id === caja.dataset.archivo);
    if (!boton || !mensaje) return;
    boton.disabled = true;
    try {
      const respuesta = await fetch(`/api/whatsapp/archivos/${mensaje.id}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` }, ...opciones });
      if (!respuesta.ok) throw new Error(((await respuesta.json().catch(() => ({}))) as { error?: string }).error || 'No se pudo abrir el archivo.');
      const url = URL.createObjectURL(await respuesta.blob()); urls.add(url);
      const nodo = ['imagen', 'sticker'].includes(mensaje.tipo) ? Object.assign(new Image(), { src: url, alt: 'Foto enviada por el cliente' })
        : mensaje.tipo === 'audio' ? Object.assign(document.createElement('audio'), { src: url, controls: true })
        : mensaje.tipo === 'video' ? Object.assign(document.createElement('video'), { src: url, controls: true })
        : Object.assign(document.createElement('a'), { href: url, download: mensaje.archivo?.nombre || 'documento', textContent: `Descargar ${mensaje.archivo?.nombre || 'documento'}` });
      caja.replaceChildren(nodo); caja.dataset.listo = '1';
    } catch (error) { boton.disabled = false; avisarError('No se pudo abrir', error); }
  };
  vista.addEventListener('click', async event => {
    const destino = eventElement(event), id = abierto;
    if (destino.closest('#wa-volver')) { cerrar(); return; }
    const archivo = destino.closest('button') ? destino.closest<HTMLElement>('[data-archivo]') : null;
    if (archivo) { await abrirArchivo(archivo); return; }
    const boton = destino.closest<HTMLButtonElement>('button[data-accion]');
    if (!boton || !id) return;
    const accion = boton.dataset.accion;
    try {
      if (accion === 'eliminar') {
        if (!await showConfirm('Eliminar chat', 'Se borrarán de Servitec todos los mensajes de este cliente. No se puede deshacer.')) return;
        await apiRequired(`/whatsapp/chats/${id}`, { method: 'DELETE' });
        cerrar();
      } else {
        boton.disabled = true;
        const detalle = await apiRequired<Detalle>(`/whatsapp/chats/${id}/${accion}`, { method: 'POST', body: '{}' });
        if (id === abierto && !eventos.signal.aborted) pintarChat(detalle, false);
      }
      await cargarLista();
    } catch (error) { boton.disabled = false; avisarError('No se pudo completar', error); }
  }, opciones);

  const dejarDeVigilar = watchDataChanges(requireElement('wa-module', HTMLElement), ['whatsapp'], async () => {
    await cargarLista();
    const id = abierto;
    if (!id) return;
    try { await cargarChat(id, false); } catch (error) {
      if ((error as { status?: number }).status !== 404) throw error;
      if (id === abierto) { cerrar(); showToast('Chat eliminado', 'Otra persona eliminó esta conversación.', 'info'); }
    }
  });
  // Actualiza "Espera hace…" y el cierre de la ventana de 24 horas.
  const reloj = window.setInterval(() => { pintarLista(); pintarEstado(); }, 60_000);
  limpiar = () => { eventos.abort(); dejarDeVigilar(); clearInterval(reloj); clearTimeout(espera_); for (const url of urls) URL.revokeObjectURL(url); };
  try { await cargarLista(); } catch (error) { if (!eventos.signal.aborted) lista.innerHTML = `<p class="text-danger p-3 mb-0">${escapeHtml(errorMessage(error))}</p>`; }
}
export function destroyWhatsapp(): void { limpiar?.(); limpiar = null; }
