/**
 * Hoja inferior con las acciones de una tarjeta. Los botones originales no se mueven:
 * cada opción pulsa el suyo, de modo que permisos, eventos y confirmaciones son los mismos.
 */
function openActionSheet(trigger: HTMLElement): void {
  const cell = trigger.closest('td,.m-card');
  const actions = Array.from(cell?.querySelectorAll<HTMLElement>('.erp-actions :is(button,a[href])') || []);
  if (!actions.length) return;
  const card = trigger.closest('tr,.m-card');
  const titleCell = card?.querySelector('[data-m="title"]')?.cloneNode(true);
  if (titleCell instanceof Element) for (const decorative of titleCell.querySelectorAll('[aria-hidden="true"]')) decorative.remove();
  const title = titleCell?.textContent?.trim() || 'Acciones';

  const sheet = document.createElement('div');
  sheet.className = 'modal fade m-sheet';
  sheet.tabIndex = -1;
  sheet.setAttribute('aria-label', `Acciones: ${title}`);
  sheet.innerHTML = '<div class="modal-dialog"><div class="modal-content"><div class="modal-header"><h2 class="modal-title"></h2><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button></div><div class="modal-body m-sheet__list"></div></div></div>';
  const heading = sheet.querySelector('.modal-title');
  const list = sheet.querySelector('.m-sheet__list');
  if (heading) heading.textContent = title;

  let chosen: HTMLElement | null = null;
  for (const action of actions) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'm-sheet__option';
    if (action.matches('.erp-action-btn--delete,.erp-action-btn--anular,.text-danger,.btn-danger')) option.classList.add('is-danger');
    if (action instanceof HTMLButtonElement) option.disabled = action.disabled;
    const icon = action.querySelector('.ti')?.cloneNode(true);
    const label = document.createElement('span');
    label.textContent = action.textContent?.trim() || action.getAttribute('aria-label') || action.title;
    if (icon) option.append(icon);
    option.append(label);
    option.addEventListener('click', () => { chosen = action; bootstrap.Modal.getOrCreateInstance(sheet).hide(); });
    list?.append(option);
  }
  sheet.addEventListener('hidden.bs.modal', () => {
    bootstrap.Modal.getInstance(sheet)?.dispose();
    sheet.remove();
    // La lista pudo actualizarse mientras la hoja estaba abierta.
    if (chosen?.isConnected) chosen.click();
    else if (trigger.isConnected) trigger.focus();
  }, { once: true });
  document.body.append(sheet);
  bootstrap.Modal.getOrCreateInstance(sheet).show();
}

/** En captura: la tarjeta completa también es pulsable y no debe abrirse a la vez. */
export function installActionSheets(): void {
  document.addEventListener('click', event => {
    const trigger = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-m-more]') : null;
    if (!trigger) return;
    event.preventDefault(); event.stopPropagation();
    openActionSheet(trigger);
  }, true);
}
