import type { Role, WhatsappResumen } from '../../../../shared/contracts.js';
import { showToast } from './toast.js';

/** Avisa en cualquier pantalla cuando un cliente de WhatsApp espera a una persona. */
const ROLES: Role[] = ['admin', 'superadmin', 'gerente_sede'];
let esperando: number | null = null, iniciado = false, timer = 0;

function pintar(): void {
  for (const enlace of document.querySelectorAll('a[data-hash="#/whatsapp"]')) {
    enlace.querySelector('.wa-contador')?.remove();
    if (esperando) {
      const contador = document.createElement('span');
      contador.className = 'badge bg-warning text-dark ms-auto wa-contador';
      contador.textContent = String(esperando);
      contador.setAttribute('aria-label', `${esperando} esperando`);
      enlace.append(contador);
    }
  }
}
async function consultar(): Promise<void> {
  const token = localStorage.getItem('token');
  if (!token) { esperando = null; return; }
  try {
    const respuesta = await fetch('/api/whatsapp/resumen', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!respuesta.ok) return;
    const total = (await respuesta.json() as WhatsappResumen).esperando;
    if (esperando !== null && total > esperando && window.location.hash.split('?')[0] !== '#/whatsapp') showToast('Un cliente espera en WhatsApp', 'Ábrelo en el menú, en Chats.', 'warning');
    esperando = total; pintar();
  } catch { /* se vuelve a consultar con el próximo aviso */ }
}
const pronto = () => { clearTimeout(timer); timer = window.setTimeout(() => void consultar(), 300); };

/** Idempotente: se llama en cada navegación porque el menú puede haberse vuelto a dibujar. */
export function iniciarAvisosWhatsapp(rol: Role | undefined): void {
  if (!rol || !ROLES.includes(rol)) { esperando = null; return; }
  if (!iniciado) {
    iniciado = true;
    window.addEventListener('erp:data-changed', event => { if ((event as CustomEvent<{ scope?: string }>).detail?.scope === 'whatsapp') pronto(); });
    window.addEventListener('erp:retry-read', pronto);
  }
  if (esperando === null) pronto(); else pintar();
}
