/** Mantiene el alto visible y oculta la barra inferior mientras el teclado está abierto. */
export function mountViewport(): () => void {
  const compact = window.matchMedia('(max-width: 991.98px)');
  const events = new AbortController();
  const options = { signal: events.signal };
  let viewportBaseline = window.visualViewport?.height || window.innerHeight;
  let viewportWidth = window.innerWidth;
  let disposed = false;

  function viewport(): void {
    if (disposed) return;
    const view = window.visualViewport;
    const focused = document.activeElement;
    const editing = focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement || focused instanceof HTMLSelectElement;
    if (!editing || viewportWidth !== window.innerWidth) { viewportBaseline = window.innerHeight; viewportWidth = window.innerWidth; }
    const keyboard = compact.matches && editing && Boolean(view && viewportBaseline - view.height > 140 && view.scale < 1.1);
    document.body.classList.toggle('erp-keyboard-open', keyboard);
    document.body.style.setProperty('--erp-visible-height', `${view?.height || window.innerHeight}px`);
    if (keyboard && focused instanceof HTMLElement) focused.scrollIntoView({ block: 'nearest' });
  }
  compact.addEventListener('change', viewport, options);
  window.addEventListener('resize', viewport, options);
  window.visualViewport?.addEventListener('resize', viewport, options);
  document.addEventListener('focusin', viewport, options);
  document.addEventListener('focusout', () => requestAnimationFrame(viewport), options);
  viewport();
  return () => {
    disposed = true; events.abort();
    document.body.classList.remove('erp-keyboard-open'); document.body.style.removeProperty('--erp-visible-height');
  };
}

/** Deja el campo listo para escribir o escanear, salvo en teléfono: allí abriría el teclado sin pedirlo. */
export function focusOnDesktop(field: HTMLElement | null | undefined): void {
  if (field && !window.matchMedia('(max-width: 991.98px) and (pointer: coarse)').matches) field.focus();
}
