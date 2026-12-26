import { captureFormRequestOrigin } from '../api.js';

let sequence = 0;
type ButtonLike = HTMLButtonElement | HTMLInputElement;
interface GuardOptions { root: HTMLElement; route: string; owns: (node: Node) => boolean; }
export interface FormGuard { restoreStatus(): void; destroy(): void; }

/**
 * Protege la operación en cualquier tamaño de pantalla: impide el doble envío, muestra los errores
 * junto al campo y distingue una carga o un fallo de una lista vacía. No contiene presentación móvil.
 */
export function mountFormGuard({ root, route, owns }: GuardOptions): FormGuard {
  const events = new AbortController();
  const pendingForms = new Map<HTMLFormElement, { count: number; buttons: Map<ButtonLike, boolean> }>();
  const pendingReads = new Map<string, number>();
  const failedReads = new Map<string, string>();
  let readStatus: HTMLElement | null = null;
  const listen = (target: EventTarget, type: string, listener: EventListener, capture = false) => target.addEventListener(type, listener, { signal: events.signal, capture });
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    element.className = className;
    if (text) element.textContent = text;
    return element;
  };

  listen(document, 'invalid', event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
    if (!owns(field)) return;
    field.setAttribute('aria-invalid', 'true');
    let message = field.parentElement?.querySelector<HTMLElement>('.erp-mobile-field-error');
    if (!message) { message = make('span', 'erp-mobile-field-error'); message.id = `mobile-field-error-${++sequence}`; field.after(message); }
    message.textContent = field.validationMessage;
    const describedBy = new Set((field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean)); describedBy.add(message.id);
    field.setAttribute('aria-describedby', [...describedBy].join(' '));
  }, true);
  listen(document, 'input', event => {
    const field = event.target;
    if ((field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) && owns(field) && field.validity.valid) {
      field.removeAttribute('aria-invalid');
      const message = field.parentElement?.querySelector('.erp-mobile-field-error');
      if (message) { field.setAttribute('aria-describedby', (field.getAttribute('aria-describedby') || '').split(' ').filter(id => id !== message.id).join(' ')); message.remove(); }
    }
  });
  listen(document, 'submit', event => {
    if (event.target instanceof HTMLFormElement && pendingForms.has(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); }
    else if (event.target instanceof HTMLFormElement) captureFormRequestOrigin(event.target);
  }, true);
  listen(document, 'erp:read-state', event => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('endpoint' in detail) || typeof detail.endpoint !== 'string' || !('state' in detail) || !('sourceRoute' in detail) || detail.sourceRoute !== route) return;
    const count = pendingReads.get(detail.endpoint) || 0;
    if (detail.state === 'pending') pendingReads.set(detail.endpoint, count + 1);
    else {
      if (count <= 1) pendingReads.delete(detail.endpoint); else pendingReads.set(detail.endpoint, count - 1);
      if (detail.state === 'success') failedReads.delete(detail.endpoint);
      if (detail.state === 'error') failedReads.set(detail.endpoint, 'message' in detail && typeof detail.message === 'string' ? detail.message : 'No se pudo actualizar la información.');
    }
    const main = root.querySelector<HTMLElement>('#main-content');
    if (!main) return;
    main.setAttribute('aria-busy', String(pendingReads.size > 0));
    if (!pendingReads.size && !failedReads.size) { readStatus?.remove(); readStatus = null; return; }
    if (!readStatus) { readStatus = make('div', 'erp-mobile-load-state'); readStatus.setAttribute('role', 'status'); main.prepend(readStatus); }
    const message = make('span', '', failedReads.size ? [...failedReads.values()][0] : 'Actualizando información…');
    readStatus.replaceChildren(message);
    readStatus.classList.toggle('erp-mobile-load-error', failedReads.size > 0);
    if (failedReads.size && !pendingReads.size) {
      const retry = make('button', 'btn btn-outline-primary', 'Reintentar'); retry.type = 'button';
      retry.addEventListener('click', () => window.dispatchEvent(new Event('erp:retry-read')), { once: true }); readStatus.append(retry);
    }
  });
  listen(document, 'erp:form-request', event => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('form' in detail) || !(detail.form instanceof HTMLFormElement) || !('pending' in detail)) return;
    const form = detail.form;
    if (!owns(form)) return;
    if (detail.pending === true) {
      let state = pendingForms.get(form);
      if (!state) { state = { count: 0, buttons: new Map() }; pendingForms.set(form, state); }
      state.count++;
      for (const button of Array.from(form.elements)) if ((button instanceof HTMLButtonElement || button instanceof HTMLInputElement) && button.type === 'submit') { if (!state.buttons.has(button)) state.buttons.set(button, button.disabled); button.disabled = true; }
      form.setAttribute('aria-busy', 'true');
    } else {
      const state = pendingForms.get(form);
      if (state && --state.count <= 0) { for (const [button, disabled] of state.buttons) button.disabled = disabled; form.removeAttribute('aria-busy'); pendingForms.delete(form); }
    }
  });
  return {
    /** El módulo pudo reemplazar su contenido mientras había una consulta en curso. */
    restoreStatus() {
      const main = root.querySelector('#main-content');
      if (main && readStatus && !main.contains(readStatus) && (pendingReads.size || failedReads.size)) main.prepend(readStatus);
    },
    destroy() {
      events.abort();
      for (const [form, state] of pendingForms) { for (const [button, disabled] of state.buttons) button.disabled = disabled; form.removeAttribute('aria-busy'); }
      readStatus?.remove(); root.querySelector('#main-content')?.removeAttribute('aria-busy');
    }
  };
}
