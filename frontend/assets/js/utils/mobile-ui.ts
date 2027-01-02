import { mountFormGuard } from './form-guard.js';
import { mountViewport } from './viewport.js';

/**
 * Una instancia por vista; se destruye antes de desmontar el módulo. No altera la estructura:
 * las tarjetas, filtros y acciones se declaran en cada módulo (ver docs/movil.md).
 */
export function mountMobileUI(root: HTMLElement, route: string): () => void {
  const events = new AbortController();
  const externalModals = new Set<HTMLElement>();
  const owns = (node: Node) => root.contains(node) || [...externalModals].some(modal => modal.isConnected && modal.contains(node));
  const guard = mountFormGuard({ root, route, owns });
  const disposeViewport = mountViewport();
  let frame = 0;

  /** Teclado adecuado para cada dato y nombre accesible para campos que solo tienen texto de ejemplo. */
  function prepareFields(scope: HTMLElement): void {
    for (const field of scope.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')) {
      if (field instanceof HTMLInputElement && !field.inputMode) {
        if (field.type === 'number') field.inputMode = field.step && field.step !== '1' ? 'decimal' : 'numeric';
        else if (/telefono|phone|celular/.test(field.id)) field.inputMode = 'tel';
      }
      if (field.type !== 'hidden' && !field.getAttribute('aria-label') && !field.labels?.length && field.placeholder) field.setAttribute('aria-label', field.placeholder);
    }
    const modals = [...(scope.matches('.modal') ? [scope] : []), ...Array.from(scope.querySelectorAll<HTMLElement>('.modal'))];
    for (const modal of modals) {
      if (modal.matches('.m-sheet')) continue;
      if (modal.querySelector('.modal-lg,.modal-xl') || modal.querySelectorAll('input:not([type="hidden"]),select,textarea').length > 4) modal.classList.add('erp-mobile-long-modal');
    }
  }
  function scan(): void {
    for (const modal of externalModals) if (!modal.isConnected) externalModals.delete(modal);
    for (const scope of [root, ...externalModals]) prepareFields(scope);
    guard.restoreStatus();
  }
  // Solo agrega atributos y clases: no provoca nuevas observaciones.
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof HTMLElement) || root.contains(node)) continue;
      if (node.matches('.modal')) externalModals.add(node);
      for (const modal of node.querySelectorAll<HTMLElement>('.modal')) externalModals.add(modal);
    }
    cancelAnimationFrame(frame); frame = requestAnimationFrame(scan);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener('shown.bs.modal', event => {
    const modal = event.target;
    if (modal instanceof HTMLElement && !modal.matches('.m-sheet') && modal.querySelector('.modal-body') && modal.scrollHeight > window.innerHeight * .8) modal.classList.add('erp-mobile-long-modal');
  }, { signal: events.signal });
  // Las pestañas se desplazan en una fila: la elegida queda a la vista.
  root.addEventListener('shown.bs.tab', event => {
    if (event.target instanceof HTMLElement) event.target.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, { signal: events.signal });
  scan();

  return () => {
    observer.disconnect(); cancelAnimationFrame(frame); events.abort();
    guard.destroy(); disposeViewport();
    for (const modal of externalModals) { bootstrap.Modal.getInstance(modal)?.dispose(); modal.remove(); }
  };
}
