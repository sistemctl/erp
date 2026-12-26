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
  toggle.classList.toggle('has-filters', changed > 0);
  toggle.setAttribute('aria-label', changed ? `Filtros: ${changed} cambiados` : 'Filtros');
}

/** En teléfono la búsqueda queda fija y los demás filtros se despliegan en su sitio (ver mobile.css). */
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
  document.addEventListener('change', event => {
    const card = event.target instanceof Element ? event.target.closest(PANEL) : null;
    if (card) mark(card);
  });
}
