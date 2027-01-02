type Field = HTMLInputElement | HTMLSelectElement;
const PANEL = '.erp-filter-card,[data-m-filter]';
const initial = new WeakMap<Field, string>();

function fieldsOf(card: Element): Field[] {
  return Array.from(card.querySelectorAll<Field>('input:not([type="hidden"]),select')).filter(field => !field.closest('[data-m-keep],.una-sede-oculto'));
}
function setOpen(card: Element, open: boolean): void {
  card.classList.toggle('is-open', open);
  card.querySelector('[data-m-filters]')?.setAttribute('aria-expanded', String(open));
}
/** Señala que hay filtros cambiados aunque el panel esté cerrado. */
function mark(card: Element): void {
  const toggle = card.querySelector('[data-m-filters]');
  if (!toggle) return;
  const changed = fieldsOf(card).filter(field => initial.has(field) && initial.get(field) !== field.value).length;
  const total = changed + card.querySelectorAll('[data-m-extra] .is-active').length;
  toggle.classList.toggle('has-filters', total > 0);
  toggle.setAttribute('data-total', total ? String(total) : '');
  toggle.setAttribute('aria-label', total ? `Filtros: ${total} puestos` : 'Filtros');
}

/** La búsqueda queda fija y los demás filtros se despliegan en su sitio: siempre en teléfono; en computador, con data-plegable. */
export function installFilterPanels(): void {
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const card = event.target.closest(PANEL);
    if (!card) return;
    if (event.target.closest('[data-m-filters]')) {
      for (const field of fieldsOf(card)) if (!initial.has(field)) initial.set(field, field.value);
      setOpen(card, !card.classList.contains('is-open'));
    } else if (event.target.closest('.erp-filter-submit,[data-m-apply]')) setOpen(card, false);
    else if (event.target.closest('button')) requestAnimationFrame(() => mark(card));
  });
  // Al dejar de escribir en el buscador se aplica solo, sin tener que pulsar «Filtrar».
  let espera: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener('input', event => {
    const campo = event.target;
    const card = campo instanceof HTMLInputElement && campo.closest('[data-m-keep]') ? campo.closest('[data-plegable]') : null;
    const aplicar = card?.querySelector<HTMLButtonElement>('.erp-filter-submit,[data-m-apply]');
    clearTimeout(espera);
    if (!aplicar) return;
    espera = setTimeout(() => {
      if (!aplicar.isConnected) return;
      if (aplicar.form) aplicar.form.requestSubmit(); else aplicar.click();
    }, 400);
  });
  document.addEventListener('change', event => {
    const card = event.target instanceof Element ? event.target.closest(PANEL) : null;
    if (card) mark(card);
  });
}
