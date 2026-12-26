export interface SheetOption { label: string; icon?: string; danger?: boolean; disabled?: boolean; current?: boolean; run: () => void; }

/** Hoja inferior de opciones. La opción se ejecuta cuando la hoja ya se cerró, para no apilar diálogos. */
export function openSheet(title: string, options: readonly SheetOption[], trigger?: HTMLElement): void {
  const sheet = document.createElement('div');
  sheet.className = 'modal fade m-sheet';
  sheet.tabIndex = -1;
  sheet.setAttribute('aria-label', title);
  sheet.innerHTML = '<div class="modal-dialog"><div class="modal-content"><div class="modal-header"><h2 class="modal-title"></h2><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button></div><div class="modal-body m-sheet__list"></div></div></div>';
  const heading = sheet.querySelector('.modal-title');
  const list = sheet.querySelector('.m-sheet__list');
  if (heading) heading.textContent = title;

  let chosen: SheetOption | null = null;
  for (const option of options) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'm-sheet__option';
    button.classList.toggle('is-danger', option.danger === true);
    if (option.current) button.setAttribute('aria-current', 'true');
    button.disabled = option.disabled === true;
    const icon = document.createElement('i');
    icon.className = `ti ${option.icon || 'ti-chevron-right'}`;
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = option.label;
    button.append(icon, label);
    button.addEventListener('click', () => { chosen = option; bootstrap.Modal.getOrCreateInstance(sheet).hide(); });
    list?.append(button);
  }
  sheet.addEventListener('hidden.bs.modal', () => {
    bootstrap.Modal.getInstance(sheet)?.dispose();
    sheet.remove();
    if (chosen) chosen.run();
    else if (trigger?.isConnected) trigger.focus();
  }, { once: true });
  document.body.append(sheet);
  bootstrap.Modal.getOrCreateInstance(sheet).show();
}

function labelOf(action: HTMLElement): string {
  return (action.textContent || '').replace(/\s+/g, ' ').trim() || action.getAttribute('aria-label') || action.title || 'Acción';
}

/**
 * Los botones originales no se mueven: cada opción pulsa el suyo, de modo que
 * permisos, eventos y confirmaciones son los mismos que en escritorio.
 */
function openActions(trigger: HTMLElement): void {
  const header = trigger.closest('.erp-header__actions');
  const owner = header || trigger.closest('td,.m-card');
  const selector = header ? ':is(.btn,.dropdown-item):not(.btn-primary,.dropdown-toggle)' : '.erp-actions :is(button,a[href])';
  const actions = Array.from(owner?.querySelectorAll<HTMLElement>(selector) || []).filter(action => !action.closest('.d-none,[hidden]'));
  const only = actions[0];
  if (!only) return;
  if (actions.length === 1 && !header) { only.click(); return; }

  const titleCell = header ? null : trigger.closest('tr,.m-card')?.querySelector('[data-m="title"]')?.cloneNode(true);
  if (titleCell instanceof Element) for (const decorative of titleCell.querySelectorAll('[aria-hidden="true"],small,.small,.badge')) decorative.remove();
  const title = (titleCell?.textContent || '').replace(/\s+/g, ' ').trim() || 'Acciones';
  openSheet(title, actions.map(action => ({
    label: labelOf(action),
    icon: Array.from(action.querySelector('.ti')?.classList || []).find(name => name.startsWith('ti-')),
    danger: action.matches('.erp-action-btn--delete,.erp-action-btn--anular,.text-danger,.btn-danger'),
    disabled: action instanceof HTMLButtonElement && action.disabled,
    // La lista pudo actualizarse mientras la hoja estaba abierta.
    run: () => { if (action.isConnected) action.click(); }
  })), trigger);
}

const INTERACTIVE = 'button,a,input,select,textarea,label,summary,[role="button"]';

/** Tocar una tarjeta abre su registro; si no tiene vista propia, despliega los datos secundarios. */
function openCard(target: Element): void {
  const row = target.closest<HTMLElement>('table[data-m-cards] > tbody > tr');
  if (!row || target.closest(INTERACTIVE) || !row.querySelector('[data-m]')) return;
  const view = row.querySelector<HTMLElement>('.erp-action-btn--view,[data-m-open]');
  if (view) view.click();
  else if (row.querySelector('[data-m="detail"]')) row.classList.toggle('is-expanded');
}

export function installActionSheets(): void {
  // En captura: la tarjeta completa también es pulsable y no debe abrirse a la vez.
  document.addEventListener('click', event => {
    const trigger = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-m-more]') : null;
    if (!trigger) return;
    event.preventDefault(); event.stopPropagation();
    openActions(trigger);
  }, true);
  document.addEventListener('click', event => {
    if (event.target instanceof Element && window.matchMedia('(max-width: 991.98px)').matches) openCard(event.target);
  });
}
