import { apiRequired } from './api-required.js';
import { requireElement } from './dom.js';
import { errorMessage } from './errors.js';
import { showToast } from './toast.js';

const disponible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registrar = async () => { await navigator.serviceWorker.register('/assets/js/sw.js', { scope: '/' }); return navigator.serviceWorker.ready; };
const guardar = (endpoint: string, activo: boolean) => apiRequired('/whatsapp/avisos', { method: 'PUT', body: JSON.stringify({ endpoint, activo }) });
async function suscribir(registro: ServiceWorkerRegistration): Promise<PushSubscription> {
  const { clave } = await apiRequired<{ clave: string }>('/whatsapp/avisos');
  const opciones = { userVisibleOnly: true, applicationServerKey: clave };
  try { return await registro.pushManager.subscribe(opciones); } catch (error) {
    // La clave del servidor cambió: hay que renovar la anterior.
    const anterior = await registro.pushManager.getSubscription();
    if (!anterior) throw error;
    await anterior.unsubscribe();
    return registro.pushManager.subscribe(opciones);
  }
}

/** Botón para recibir avisos en este dispositivo aunque Servitec esté cerrado. */
export function iniciarAvisosDispositivo(id: string, signal: AbortSignal): void {
  const boton = requireElement(id, HTMLButtonElement);
  let activo = false;
  const pintar = () => {
    if (signal.aborted) return;
    boton.innerHTML = `<i class="ti ${activo ? 'ti-bell-ringing' : 'ti-bell'} me-1" aria-hidden="true"></i>${activo ? 'Avisos activados' : 'Activar avisos'}`;
    boton.setAttribute('aria-pressed', String(activo));
    boton.title = activo ? 'Este dispositivo avisa cuando un cliente espera. Pulsa para desactivarlo.' : 'Avisar en este dispositivo cuando un cliente espere, aunque Servitec esté cerrado.';
  };
  const revisar = async () => {
    if (!disponible() || Notification.permission !== 'granted') return;
    const actual = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();
    if (!actual) return;
    await guardar(actual.endpoint, true); // por si se restauró un respaldo anterior
    activo = true; pintar();
  };
  boton.addEventListener('click', async () => {
    if (!disponible()) {
      showToast('Este navegador no permite avisos', /iPhone|iPad/.test(navigator.userAgent) ? 'En iPhone, agrega Servitec a la pantalla de inicio y actívalos desde ahí.' : 'Prueba con Chrome, Edge o Firefox actualizados.', 'warning');
      return;
    }
    boton.disabled = true;
    try {
      if (activo) {
        const actual = await (await registrar()).pushManager.getSubscription();
        if (actual) { await guardar(actual.endpoint, false); await actual.unsubscribe(); }
        activo = false; showToast('Listo', 'Este dispositivo ya no avisará.');
      } else if (await Notification.requestPermission() !== 'granted') {
        showToast('Falta el permiso', 'Permite las notificaciones de esta página en el navegador y vuelve a intentarlo.', 'warning');
      } else {
        const registro = await registrar(), suscripcion = await suscribir(registro);
        await guardar(suscripcion.endpoint, true);
        activo = true;
        await registro.showNotification('Avisos activados', { body: 'Así te avisaremos cuando un cliente espere.', icon: '/assets/img/icono-192.png', tag: 'whatsapp-espera' });
      }
    } catch (error) { showToast('No se pudieron cambiar los avisos', errorMessage(error), 'error'); }
    boton.disabled = false; pintar();
  }, { signal });
  pintar();
  void revisar().catch(() => { /* se puede activar de nuevo con el botón */ });
}
