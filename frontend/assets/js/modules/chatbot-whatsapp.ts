import type { ChatbotConfigDTO } from '../../../../shared/contracts.js';
import { apiRequired } from '../utils/api-required.js';
import { eventElement, requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { escapeHtml } from '../utils/html.js';
import { showConfirm, showToast } from '../utils/toast.js';

/** Pestaña WhatsApp del chatbot: encendido, modo de prueba y conexión con Meta. */
export function montarWhatsapp(panel: HTMLElement, leer: () => ChatbotConfigDTO, guardar: (config: ChatbotConfigDTO) => void, signal: AbortSignal): { pintar(): void } {
  const secreto = (id: string, etiqueta: string, listo: boolean) => `<div class="mb-3"><label class="form-label" for="${id}">${etiqueta}</label>
    <input type="password" id="${id}" class="form-control" maxlength="1000" autocomplete="off" spellcheck="false" placeholder="${listo ? 'Guardada. Pega otra para reemplazarla' : 'Pegar'}"></div>`;
  const copiable = (etiqueta: string, valor: string) => `<div class="mb-3"><label class="form-label">${etiqueta}</label><div class="input-group">
    <input type="text" class="form-control" readonly value="${escapeHtml(valor)}" aria-label="${etiqueta}"><button type="button" class="btn btn-outline-secondary" data-copiar="${escapeHtml(valor)}">Copiar</button></div></div>`;

  const campo = (id: string, etiqueta: string, valor: string, maximo: number, tipo = 'text') => `<div class="col-md-6"><label class="form-label" for="${id}">${etiqueta}</label>
    <input type="${tipo}" id="${id}" class="form-control" maxlength="${maximo}" value="${escapeHtml(valor)}"></div>`;

  const pintar = () => {
    const config = leer(), w = config.whatsapp;
    const estado = w.conectado ? `<span class="badge bg-success-lt">Conectado${w.numero && w.numero !== 'conectado' ? `: ${escapeHtml(w.numero)}` : ''}</span>` : '<span class="badge bg-secondary-lt">Sin conectar</span>';
    panel.innerHTML = `${w.error ? `<div class="alert alert-danger">${escapeHtml(w.error)}</div>` : ''}
      <div class="row g-3"><div class="col-lg-6"><form id="wa-ajustes" class="card"><div class="card-header"><h2 class="card-title">Atención</h2><div class="ms-auto">${estado}</div></div><div class="card-body">
        <label class="form-check form-switch"><input type="checkbox" id="wa-activo" class="form-check-input" ${config.activo ? 'checked' : ''} ${w.conectado || config.activo ? '' : 'disabled'}><span class="form-check-label">El bot responde en WhatsApp</span></label>
        <div class="form-hint mb-3">${w.conectado ? 'Si lo apagas, los mensajes siguen llegando a Chats para que los responda el equipo.' : 'Se podrá encender cuando WhatsApp esté conectado.'}</div>
        <label class="form-check form-switch"><input type="checkbox" id="wa-prueba" class="form-check-input" ${w.modoPrueba ? 'checked' : ''}><span class="form-check-label">Modo de prueba</span></label>
        <div class="form-hint mb-3">El bot solo responde a los números de esta lista. Los demás chats pasan al equipo.</div>
        <div class="mb-3"><label class="form-label" for="wa-numeros">Números del equipo, uno por línea</label><textarea id="wa-numeros" class="form-control" rows="3" inputmode="tel" placeholder="300 123 4567">${escapeHtml(w.numerosPrueba.map(n => `+${n}`).join('\n'))}</textarea></div>
        <div class="mb-3"><label class="form-label" for="wa-aviso">Aviso de tratamiento de datos</label><textarea id="wa-aviso" class="form-control" rows="5" maxlength="800" required>${escapeHtml(w.avisoDatos)}</textarea>
          <div class="form-hint">El cliente lo ve primero, con los botones Acepto y No acepto. El bot solo responde si acepta. {empresa} se cambia por el nombre de tu negocio.</div></div>
        <p class="text-secondary">Este mes: ${w.enviadosMes.toLocaleString('es-CO')} respuestas enviadas. Meta regala 1.000 al mes por número.</p>
        <div class="text-end"><button type="submit" class="btn btn-primary">Guardar cambios</button></div></div></form></div>
      <div class="col-lg-6">${config.puedeEditarIA ? `<form id="wa-conexion" class="card mb-3" autocomplete="off"><div class="card-header"><h2 class="card-title">Conexión con Meta</h2></div><div class="card-body">
        <div class="mb-3"><label class="form-label" for="wa-phone">Identificador del número</label><input type="text" id="wa-phone" class="form-control" inputmode="numeric" maxlength="30" value="${escapeHtml(w.phoneId)}" placeholder="Phone number ID"></div>
        <div class="mb-3"><label class="form-label" for="wa-waba">Identificador de la cuenta de WhatsApp</label><input type="text" id="wa-waba" class="form-control" inputmode="numeric" maxlength="30" value="${escapeHtml(w.wabaId)}" placeholder="WhatsApp Business Account ID"></div>
        ${secreto('wa-token', 'Clave de acceso (token)', w.token)}${secreto('wa-secreto', 'Clave secreta de la app (App secret)', w.appSecret)}
        <div class="btn-list"><button type="submit" class="btn btn-primary">Guardar</button><button type="button" class="btn btn-outline-secondary" data-wa="probar" ${w.token && w.appSecret ? '' : 'disabled'}>Probar conexión</button>
          ${w.token || w.appSecret ? '<button type="button" class="btn btn-ghost-danger" data-wa="borrar">Desconectar</button>' : ''}</div></div></form>
        <div class="card"><div class="card-header"><h2 class="card-title">Datos para pegar en Meta</h2></div><div class="card-body">
          ${copiable('Dirección del webhook', w.webhookUrl ?? 'Falta configurar la dirección pública')}${copiable('Token de verificación', w.tokenVerificacion ?? '')}
          <details><summary>Activar un número nuevo</summary><form id="wa-registro" class="d-flex gap-2 mt-2"><input type="password" id="wa-pin" class="form-control" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="PIN de 6 números" aria-label="PIN de 6 números"><button type="submit" class="btn btn-outline-primary">Registrar</button></form>
          <div class="form-hint">Solo para el número propio. Elige el PIN y guárdalo: Meta lo pedirá si cambias de sistema.</div></details></div></div>`
    : '<div class="alert alert-info mb-0">Solo un superadministrador puede cambiar la conexión con Meta.</div>'}</div>
      <div class="col-12"><form id="wa-privacidad" class="card"><div class="card-header"><h2 class="card-title">Política de privacidad</h2><div class="ms-auto">${w.privacidad.publicada ? '<span class="badge bg-success-lt">Publicada</span>' : '<span class="badge bg-secondary-lt">Sin publicar</span>'}</div></div><div class="card-body">
        <p class="text-secondary">Meta pide este enlace para activar la app. Cualquier persona podrá ver estos datos, así que usa los del negocio.</p>
        <div class="row g-3 mb-3">
          ${campo('wa-pv-nombre', 'Nombre del negocio', w.privacidad.nombre, 150)}${campo('wa-pv-direccion', 'Dirección', w.privacidad.direccion, 250)}
          ${campo('wa-pv-telefono', 'Teléfono', w.privacidad.telefono, 60, 'tel')}${campo('wa-pv-correo', 'Correo de contacto', w.privacidad.correo, 150, 'email')}</div>
        <div class="mb-3"><label class="form-label" for="wa-pv-texto">Texto</label><textarea id="wa-pv-texto" class="form-control" rows="14" maxlength="12000">${escapeHtml(w.privacidad.texto)}</textarea>
          <div class="form-hint">Deja una línea en blanco entre secciones. La primera línea de cada sección es el título.</div></div>
        <label class="form-check form-switch"><input type="checkbox" id="wa-pv-publicada" class="form-check-input" ${w.privacidad.publicada ? 'checked' : ''}><span class="form-check-label">Publicar la página</span></label>
        ${w.privacidad.publicada && w.privacidadUrl ? copiable('Enlace para Meta', w.privacidadUrl) + `<a href="${escapeHtml(w.privacidadUrl)}" target="_blank" rel="noopener noreferrer">Ver la página</a>` : ''}
        <div class="text-end"><button type="submit" class="btn btn-primary">Guardar política</button></div></div></form></div></div>`;
  };
  const valor = (id: string) => requireElement(id, HTMLInputElement).value.trim();
  const ejecutar = async (boton: HTMLButtonElement | null, ruta: string, method: string, cuerpo: unknown, mensaje: string) => {
    if (boton) boton.disabled = true;
    try {
      const nueva = await apiRequired<ChatbotConfigDTO>(ruta, { method, ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }) });
      if (signal.aborted) return;
      guardar(nueva); pintar(); showToast('Listo', mensaje);
    } catch (error) { if (boton) boton.disabled = false; if (!signal.aborted) showToast('No se pudo completar', errorMessage(error), 'error'); }
  };
  panel.addEventListener('submit', async event => {
    event.preventDefault();
    const form = eventElement(event).closest('form'), boton = form?.querySelector<HTMLButtonElement>('button[type=submit]') ?? null;
    if (form?.id === 'wa-ajustes') {
      const activo = requireElement('wa-activo', HTMLInputElement).checked, modoPrueba = requireElement('wa-prueba', HTMLInputElement).checked;
      const antes = leer();
      if (activo && !modoPrueba && (!antes.activo || antes.whatsapp.modoPrueba) && !await showConfirm('Abrir a todos los clientes', `El bot responderá a cualquier persona que escriba.${antes.proveedor === 'gemini' ? ' Confirma que Gemini tiene el pago activado: en el plan gratuito, Google puede usar los chats de tus clientes.' : antes.proveedor === 'ollama' ? ' Confirma que el equipo con Ollama queda siempre encendido y responde rápido.' : ' Confirma que la cuenta de la IA tiene saldo.'}`)) return;
      await ejecutar(boton, '/whatsapp/ajustes', 'PUT', { activo, modoPrueba, avisoDatos: requireElement('wa-aviso', HTMLTextAreaElement).value, numerosPrueba: requireElement('wa-numeros', HTMLTextAreaElement).value.split(/[\n,;]+/).map(n => n.trim()).filter(Boolean) }, activo ? 'El bot está encendido.' : 'Cambios guardados.');
    } else if (form?.id === 'wa-privacidad') {
      const publicada = requireElement('wa-pv-publicada', HTMLInputElement).checked;
      await ejecutar(boton, '/whatsapp/privacidad', 'PUT', { publicada, nombre: valor('wa-pv-nombre'), direccion: valor('wa-pv-direccion'), telefono: valor('wa-pv-telefono'), correo: valor('wa-pv-correo'), texto: requireElement('wa-pv-texto', HTMLTextAreaElement).value }, publicada ? 'La página quedó publicada.' : 'Guardada sin publicar.');
    } else if (form?.id === 'wa-conexion') {
      await ejecutar(boton, '/whatsapp/conexion', 'PUT', { phoneId: valor('wa-phone'), wabaId: valor('wa-waba'), token: valor('wa-token'), appSecret: valor('wa-secreto') }, 'Datos guardados y cifrados. Ahora pulsa «Probar conexión».');
    } else if (form?.id === 'wa-registro' && boton) {
      boton.disabled = true;
      try { await apiRequired('/whatsapp/conexion/registrar', { method: 'POST', body: JSON.stringify({ pin: valor('wa-pin') }) }); showToast('Número registrado', 'Ahora pulsa «Probar conexión».'); }
      catch (error) { showToast('No se registró', errorMessage(error), 'error'); } finally { boton.disabled = false; }
    }
  }, { signal });
  panel.addEventListener('click', async event => {
    const boton = eventElement(event).closest<HTMLButtonElement>('button[data-wa], button[data-copiar]');
    if (!boton) return;
    if (boton.dataset.copiar !== undefined) {
      try { await navigator.clipboard.writeText(boton.dataset.copiar); showToast('Copiado', 'Pégalo en la página de Meta.'); } catch { showToast('No se pudo copiar', 'Selecciona el texto y cópialo.', 'warning'); }
    } else if (boton.dataset.wa === 'probar') await ejecutar(boton, '/whatsapp/conexion/probar', 'POST', {}, 'WhatsApp quedó conectado.');
    else if (await showConfirm('Desconectar WhatsApp', 'El bot dejará de recibir y responder mensajes. Los chats guardados se conservan.')) await ejecutar(boton, '/whatsapp/conexion', 'DELETE', undefined, 'WhatsApp desconectado.');
  }, { signal });
  pintar();
  return { pintar };
}
