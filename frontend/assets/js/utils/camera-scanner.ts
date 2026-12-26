import { showToast } from './toast.js';

/** Códigos de productos e IMEI. Los QR quedan fuera: en una caja suelen llevar a una página web. */
const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'];
const WASM_FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39'];
const VENDOR = '/assets/vendor/zxing-wasm-3.1.9/';
/** Un código que sigue frente a la cámara no se vuelve a leer hasta que deja de verse este tiempo. */
const REARM_MS = 2000;

interface NativeDetector { detect(source: HTMLCanvasElement): Promise<{ rawValue: string }[]>; }
interface NativeDetectorClass { new(options: { formats: string[] }): NativeDetector; getSupportedFormats(): Promise<string[]>; }
interface WasmReader {
  prepareZXingModule(options: { overrides: { wasmBinary: ArrayBuffer }; fireImmediately: true }): Promise<unknown>;
  readBarcodes(image: ImageData, options: { formats: string[]; tryHarder: boolean; maxNumberOfSymbols: number }): Promise<{ text: string; isValid: boolean }[]>;
}
type Decoder = (canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) => Promise<string>;

export interface ScanResult { ok: boolean; text: string; }
export interface ScanOptions {
  title: string;
  /** Sigue abierta para leer varios códigos seguidos. */
  continuous?: boolean;
  onCode(code: string): void | ScanResult | Promise<void | ScanResult>;
}

let decoder: Promise<Decoder> | null = null;
/** Lector del propio navegador (Android) o, si no existe (iPhone), uno servido por el ERP y descargado solo al usarlo. */
async function createDecoder(): Promise<Decoder> {
  const Native = (window as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  const supported = Native ? await Native.getSupportedFormats().catch(() => [] as string[]) : [];
  if (Native && ['ean_13', 'code_128'].every(format => supported.includes(format))) {
    const detector = new Native({ formats: NATIVE_FORMATS.filter(format => supported.includes(format)) });
    return async canvas => (await detector.detect(canvas))[0]?.rawValue || '';
  }
  // Se descarga todo antes de importar: el navegador recuerda una importación fallida y no dejaría reintentar.
  const [wasmBinary] = await Promise.all(['reader/zxing_reader.wasm', 'reader/index.js', 'share.js'].map(async file => {
    const response = await fetch(VENDOR + file);
    if (!response.ok) throw new Error(`No se pudo descargar ${file}`);
    return response.arrayBuffer();
  }));
  const reader = await import(`${VENDOR}reader/index.js`) as WasmReader;
  await reader.prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
  return async (canvas, context) => {
    const found = await reader.readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), { formats: WASM_FORMATS, tryHarder: true, maxNumberOfSymbols: 1 });
    return found[0]?.isValid ? found[0].text : '';
  };
}
function loadDecoder(): Promise<Decoder> {
  decoder ??= createDecoder().catch(error => { decoder = null; throw error; });
  return decoder;
}

function cameraProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'El navegador no tiene permiso para usar la cámara. Actívalo en los ajustes de este sitio o escribe el código.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No se encontró una cámara en este equipo. Escribe el código.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Otra aplicación está usando la cámara. Ciérrala e inténtalo de nuevo.';
  return 'No se pudo abrir el lector. Revisa la conexión e inténtalo de nuevo, o escribe el código.';
}

let closeCurrent: (() => void) | null = null;

/** Abre la cámara trasera y entrega cada código leído. La cámara se apaga siempre al cerrar, cambiar de pantalla o salir de la app. */
export async function openCameraScanner({ title, continuous = false, onCode }: ScanOptions): Promise<void> {
  if (closeCurrent) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    showToast('Cámara no disponible', window.isSecureContext ? 'Este navegador no permite usar la cámara. Escribe el código.' : 'La cámara solo funciona entrando por la dirección segura (https).', 'warning');
    return;
  }
  const trigger = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'm-scan';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<video class="m-scan__video" playsinline muted></video>
    <div class="m-scan__bar"><h2 class="m-scan__title"></h2>
      <button type="button" class="m-scan__btn" data-scan-torch hidden aria-pressed="false" aria-label="Linterna"><i class="ti ti-bulb" aria-hidden="true"></i></button>
      <button type="button" class="m-scan__btn" data-scan-close aria-label="Cerrar cámara"><i class="ti ti-x" aria-hidden="true"></i></button></div>
    <div class="m-scan__frame" aria-hidden="true"></div>
    <div class="m-scan__foot"><p class="m-scan__status" role="status">Abriendo la cámara…</p>
      <button type="button" class="btn btn-primary m-scan__done" data-scan-close></button></div>`;
  const video = dialog.querySelector('video') as HTMLVideoElement;
  const frame = dialog.querySelector('.m-scan__frame') as HTMLElement;
  const status = dialog.querySelector('.m-scan__status') as HTMLElement;
  const torch = dialog.querySelector('[data-scan-torch]') as HTMLButtonElement;
  (dialog.querySelector('.m-scan__title') as HTMLElement).textContent = title;
  (dialog.querySelector('.m-scan__done') as HTMLElement).textContent = continuous ? 'Listo' : 'Escribir el código';

  let stream: MediaStream | null = null;
  let closed = false;
  let timer = 0;
  const events = new AbortController();
  const say = (text: string, state = '') => { status.textContent = text; dialog.dataset.state = state; };
  const stopCamera = () => { for (const track of stream?.getTracks() || []) track.stop(); stream = null; video.srcObject = null; };
  const close = () => {
    if (closed) return;
    closed = true; closeCurrent = null;
    clearTimeout(timer); events.abort(); stopCamera();
    const toasts = dialog.querySelector('.premium-toast-container');
    if (toasts) document.body.append(toasts);
    dialog.close(); dialog.remove();
    if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
  };
  closeCurrent = close;
  const options = { signal: events.signal };
  dialog.addEventListener('click', event => { if (event.target instanceof Element && event.target.closest('[data-scan-close]')) close(); }, options);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); }, options);
  // El formulario que está detrás no debe recibir estas teclas (Escape lo cerraría).
  dialog.addEventListener('keydown', event => event.stopPropagation(), options);
  window.addEventListener('hashchange', close, options);
  window.addEventListener('pagehide', close, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); }, options);
  // Dentro del formulario abierto, para que este no le quite el foco.
  (document.querySelector('.modal.show') || document.body).append(dialog);
  dialog.showModal();

  let decode: Decoder;
  try {
    const ready = loadDecoder();
    ready.catch(() => undefined);
    const media = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    // Se cerró mientras el navegador pedía permiso: la cámara no puede quedar encendida.
    if (closed) { for (const track of media.getTracks()) track.stop(); return; }
    stream = media; video.srcObject = media;
    await video.play();
    decode = await ready;
  } catch (error) {
    if (!closed) { stopCamera(); say(cameraProblem(error), 'error'); }
    return;
  }
  if (closed) return;

  const track = stream.getVideoTracks()[0];
  const capabilities = (track?.getCapabilities?.() || {}) as { torch?: boolean; focusMode?: string[] };
  const apply = (constraint: Record<string, unknown>) => track.applyConstraints({ advanced: [constraint as MediaTrackConstraintSet] });
  if (capabilities.focusMode?.includes('continuous')) void apply({ focusMode: 'continuous' }).catch(() => undefined);
  if (capabilities.torch) {
    torch.hidden = false;
    torch.addEventListener('click', () => {
      const on = torch.getAttribute('aria-pressed') !== 'true';
      apply({ torch: on }).then(() => torch.setAttribute('aria-pressed', String(on))).catch(() => { torch.hidden = true; });
    }, options);
  }
  track?.addEventListener('ended', () => { if (!closed) { stopCamera(); say('La cámara se detuvo. Ciérrala y vuelve a abrirla.', 'error'); } }, options);

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) { close(); return; }
  const hint = 'Pon el código dentro del recuadro';
  say(hint);
  let candidate = '', accepted = '', lastSeen = 0, failures = 0, count = 0;

  /** Solo la zona del recuadro: en una caja hay varios códigos juntos y la persona apunta a uno. */
  const capture = (): boolean => {
    const view = video.getBoundingClientRect(), box = frame.getBoundingClientRect();
    if (!video.videoWidth || !view.width) return false;
    const scale = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
    const left = Math.round((box.left - view.left - (view.width - video.videoWidth * scale) / 2) / scale);
    const top = Math.round((box.top - view.top - (view.height - video.videoHeight * scale) / 2) / scale);
    // Píxeles enteros y, con cámaras de poca resolución, el doble de tamaño: las barras finas quedan legibles.
    const width = Math.round(box.width / scale), height = Math.round(box.height / scale), zoom = width < 640 ? 2 : Math.min(1, 1280 / width);
    canvas.width = Math.round(width * zoom); canvas.height = Math.round(height * zoom);
    context.drawImage(video, left, top, width, height, 0, 0, canvas.width, canvas.height);
    return true;
  };
  const scan = async (): Promise<void> => {
    try {
      if (capture()) {
        // Un EAN que empieza por 0 es un UPC: se entrega de 12 dígitos, igual que los lectores USB.
        const code = (await decode(canvas, context)).trim().replace(/^0(\d{12})$/, '$1');
        if (closed) return;
        failures = 0;
        const now = performance.now();
        if (accepted && now - lastSeen > REARM_MS) { accepted = ''; if (dialog.dataset.state) say(count ? `${hint} · ${count} leídos` : hint); }
        if (code && code === accepted) lastSeen = now;
        // Dos lecturas iguales seguidas: descarta una lectura parcial.
        else if (code && code === candidate) {
          candidate = ''; accepted = code; count++;
          navigator.vibrate?.(60);
          if (!continuous) { close(); await onCode(code); return; }
          say(`Leído: ${code}`, 'busy');
          const result = await onCode(code);
          if (closed) return;
          say(result?.text || `Leído: ${code}`, result && !result.ok ? 'warn' : 'ok');
          if (result && !result.ok) count--;
          lastSeen = performance.now();
        } else candidate = code;
      }
    } catch {
      if (closed) return;
      // Un fallo aislado no interrumpe; si se repite, se avisa en vez de aparentar que está leyendo.
      if (++failures >= 10) { stopCamera(); say(cameraProblem(null), 'error'); return; }
    }
    timer = window.setTimeout(() => void scan(), 120);
  };
  void scan();
}

/** Botón de cámara junto a un campo. `then`: qué hacer al leer ("enter", "append" o el id del botón que consulta). Solo se ve en teléfono y tableta. */
export function cameraButton(field: string, { then = '', continuous = false, label = 'Escanear con la cámara' } = {}): string {
  return `<button type="button" class="m-scan-btn" data-m-scan="${field}"${then ? ` data-m-scan-then="${then}"` : ''}${continuous ? ' data-m-scan-continuous' : ''} aria-label="${label}"><i class="ti ti-camera" aria-hidden="true"></i></button>`;
}

export function installCameraButtons(): void {
  document.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-m-scan]') : null;
    if (!button) return;
    const id = button.dataset.mScan || '', then = button.dataset.mScanThen || '';
    void openCameraScanner({
      title: 'Escanear código', continuous: button.hasAttribute('data-m-scan-continuous'),
      onCode(code) {
        const field = document.getElementById(id);
        if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return { ok: false, text: 'El campo ya no está disponible.' };
        if (then === 'append') {
          const lines = field.value.split(/[\n,]+/).map(line => line.trim()).filter(Boolean);
          if (lines.includes(code)) return { ok: false, text: `Ya estaba en la lista: ${code}` };
          field.value = [...lines, code].join('\n');
        } else field.value = code;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
        if (then === 'enter') for (const type of ['keydown', 'keypress']) field.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', bubbles: true, cancelable: true }));
        else if (then && then !== 'append') document.getElementById(then)?.click();
        return { ok: true, text: `Leído: ${code}` };
      }
    });
  });
}
