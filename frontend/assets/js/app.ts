import { isAuthenticated, getUsuario, logout } from './auth.js';
import { escapeHtml } from './utils/html.js';
import { showToast, type ToastType } from './utils/toast.js';
import { applyThemeFromCache, initThemeFromServer } from './utils/theme.js';
import { applyDocumentBranding, getCachedBrand, resolveAssetUrl } from './utils/branding.js';
import { isPublicSeguimientoLocation } from './modules/seguimiento-reparacion.js';
import { quickActionsForRole } from './utils/quick-actions.js';
import type { Role } from '../../../shared/contracts';
import { isModuleRoute, moduleRegistry, seguimientoModule, type ModuleRoute } from './utils/module-registry.js';
import { requireElement } from './utils/dom.js';
import { mountMobileUI } from './utils/mobile-ui.js';
import { installActionSheets } from './utils/action-sheet.js';
import { installFilterPanels } from './utils/filter-panel.js';
import { installCameraButtons } from './utils/camera-scanner.js';
import { instalarFormatoNumerico } from './utils/numero-input.js';
import { detectarModoUnaSede } from './utils/una-sede.js';
import { startServerEvents } from './utils/server-events.js';
import { iniciarAvisosWhatsapp } from './utils/whatsapp-avisos.js';
interface NavigationLink { name: string; hash: ModuleRoute | '#/auditlog'; icon: string; }
interface ShellConfig { empresa: string; logoUrl?: string | null; }
interface BrandingConfig extends ShellConfig { temaInterfaz?: Record<string, unknown>; }
// Anular global alert del navegador con una notificación Toast Premium animada
window.alert = (message?: unknown) => {
  let type: ToastType = 'info';
  const msgLower = String(message || '').toLowerCase();
  if (msgLower.includes('error') || msgLower.includes('fall') || msgLower.includes('insuficiente') || msgLower.includes('no se') || msgLower.includes('inválid') || msgLower.includes('duplicado') || msgLower.includes('no hay') || msgLower.includes('falta')) {
    type = 'error';
  } else if (msgLower.includes('exitosa') || msgLower.includes('éxito') || msgLower.includes('correcta') || msgLower.includes('creado') || msgLower.includes('eliminado') || msgLower.includes('guardado') || msgLower.includes('actualizad') || msgLower.includes('restaurada') || msgLower.includes('bien') || msgLower.includes('completad')) {
    type = 'success';
  } else if (msgLower.includes('atención') || msgLower.includes('advertencia') || msgLower.includes('cuidado') || msgLower.includes('requerid') || msgLower.includes('seguro')) {
    type = 'warning';
  }
  
  const title = type === 'success' ? 'Éxito' : type === 'error' ? 'Error' : 'Aviso';
  showToast(title, message, type);
};


const SIDEBAR_SECTIONS = [
  {
    id: 'inicio',
    label: 'Inicio',
    hashes: ['#/dashboard']
  },
  {
    id: 'comercial',
    label: 'Comercial',
    hashes: ['#/pos', '#/whatsapp', '#/ventas', '#/cotizaciones', '#/clientes', '#/tradein']
  },
  {
    id: 'servicio',
    label: 'Servicio técnico',
    hashes: ['#/reparaciones', '#/rma', '#/instalaciones']
  },
  {
    id: 'inventario',
    label: 'Inventario',
    hashes: ['#/inventario', '#/series']
  },
  {
    id: 'finanzas',
    label: 'Finanzas',
    hashes: ['#/caja', '#/facturacion', '#/cartera', '#/compras', '#/proveedores', '#/nomina', '#/rentabilidad', '#/reportes']
  },
  {
    id: 'sistema',
    label: 'Sistema',
    hashes: ['#/chatbot', '#/config']
  }
];

const modulosPorRol: Record<Role, NavigationLink[]> = {
  superadmin: [
    { name: 'Inicio', hash: '#/dashboard', icon: 'ti-dashboard' },
    { name: 'Punto de venta', hash: '#/pos', icon: 'ti-shopping-cart' },
    { name: 'Ventas', hash: '#/ventas', icon: 'ti-receipt' },
    { name: 'Clientes', hash: '#/clientes', icon: 'ti-users-group' },
    { name: 'Chats', hash: '#/whatsapp', icon: 'ti-brand-whatsapp' },
    { name: 'Reparaciones', hash: '#/reparaciones', icon: 'ti-tool' },
    { name: 'Garantía / RMA', hash: '#/rma', icon: 'ti-shield-check' },
    { name: 'Instalaciones', hash: '#/instalaciones', icon: 'ti-home-bolt' },
    { name: 'Rentabilidad', hash: '#/rentabilidad', icon: 'ti-chart-bar' },
    { name: 'Reportes', hash: '#/reportes', icon: 'ti-report-analytics' },
    { name: 'Inventario', hash: '#/inventario', icon: 'ti-package' },
    { name: 'Facturación', hash: '#/facturacion', icon: 'ti-file-text' },
    { name: 'Caja', hash: '#/caja', icon: 'ti-building-store' },
    { name: 'Nómina', hash: '#/nomina', icon: 'ti-users' },
    { name: 'Compras', hash: '#/compras', icon: 'ti-truck' },
    { name: 'Proveedores', hash: '#/proveedores', icon: 'ti-building-factory' },
    { name: 'Cotizaciones', hash: '#/cotizaciones', icon: 'ti-file-invoice' },
    { name: 'Trade-In', hash: '#/tradein', icon: 'ti-refresh' },
    { name: 'Cartera', hash: '#/cartera', icon: 'ti-wallet' },
    { name: 'Chatbot', hash: '#/chatbot', icon: 'ti-message-chatbot' },
    { name: 'Configuración', hash: '#/config', icon: 'ti-settings' }
  ],
  admin: [
    { name: 'Inicio', hash: '#/dashboard', icon: 'ti-dashboard' },
    { name: 'Punto de venta', hash: '#/pos', icon: 'ti-shopping-cart' },
    { name: 'Ventas', hash: '#/ventas', icon: 'ti-receipt' },
    { name: 'Clientes', hash: '#/clientes', icon: 'ti-users-group' },
    { name: 'Chats', hash: '#/whatsapp', icon: 'ti-brand-whatsapp' },
    { name: 'Reparaciones', hash: '#/reparaciones', icon: 'ti-tool' },
    { name: 'Garantía / RMA', hash: '#/rma', icon: 'ti-shield-check' },
    { name: 'Instalaciones', hash: '#/instalaciones', icon: 'ti-home-bolt' },
    { name: 'Rentabilidad', hash: '#/rentabilidad', icon: 'ti-chart-bar' },
    { name: 'Reportes', hash: '#/reportes', icon: 'ti-report-analytics' },
    { name: 'Inventario', hash: '#/inventario', icon: 'ti-package' },
    { name: 'Facturación', hash: '#/facturacion', icon: 'ti-file-text' },
    { name: 'Caja', hash: '#/caja', icon: 'ti-building-store' },
    { name: 'Nómina', hash: '#/nomina', icon: 'ti-users' },
    { name: 'Compras', hash: '#/compras', icon: 'ti-truck' },
    { name: 'Proveedores', hash: '#/proveedores', icon: 'ti-building-factory' },
    { name: 'Cotizaciones', hash: '#/cotizaciones', icon: 'ti-file-invoice' },
    { name: 'Trade-In', hash: '#/tradein', icon: 'ti-refresh' },
    { name: 'Cartera', hash: '#/cartera', icon: 'ti-wallet' },
    { name: 'Chatbot', hash: '#/chatbot', icon: 'ti-message-chatbot' }
  ],
  gerente_sede: [
    { name: 'Inicio', hash: '#/dashboard', icon: 'ti-dashboard' },
    { name: 'Punto de venta', hash: '#/pos', icon: 'ti-shopping-cart' },
    { name: 'Ventas', hash: '#/ventas', icon: 'ti-receipt' },
    { name: 'Clientes', hash: '#/clientes', icon: 'ti-users-group' },
    { name: 'Chats', hash: '#/whatsapp', icon: 'ti-brand-whatsapp' },
    { name: 'Reparaciones', hash: '#/reparaciones', icon: 'ti-tool' },
    { name: 'Garantía / RMA', hash: '#/rma', icon: 'ti-shield-check' },
    { name: 'Instalaciones', hash: '#/instalaciones', icon: 'ti-home-bolt' },
    { name: 'Rentabilidad', hash: '#/rentabilidad', icon: 'ti-chart-bar' },
    { name: 'Reportes', hash: '#/reportes', icon: 'ti-report-analytics' },
    { name: 'Inventario', hash: '#/inventario', icon: 'ti-package' },
    { name: 'Facturación', hash: '#/facturacion', icon: 'ti-file-text' },
    { name: 'Caja', hash: '#/caja', icon: 'ti-building-store' },
    { name: 'Compras', hash: '#/compras', icon: 'ti-truck' },
    { name: 'Proveedores', hash: '#/proveedores', icon: 'ti-building-factory' },
    { name: 'Cotizaciones', hash: '#/cotizaciones', icon: 'ti-file-invoice' },
    { name: 'Trade-In', hash: '#/tradein', icon: 'ti-refresh' },
    { name: 'Cartera', hash: '#/cartera', icon: 'ti-wallet' }
  ],
  cajero: [
    { name: 'Punto de venta', hash: '#/pos', icon: 'ti-shopping-cart' },
    { name: 'Ventas', hash: '#/ventas', icon: 'ti-receipt' },
    { name: 'Clientes', hash: '#/clientes', icon: 'ti-users-group' },
    { name: 'Facturación', hash: '#/facturacion', icon: 'ti-file-text' },
    { name: 'Caja', hash: '#/caja', icon: 'ti-building-store' },
    { name: 'Cartera', hash: '#/cartera', icon: 'ti-wallet' },
    { name: 'Garantía / RMA', hash: '#/rma', icon: 'ti-shield-check' },
    { name: 'Reparaciones', hash: '#/reparaciones', icon: 'ti-tool' },
    { name: 'Inventario', hash: '#/inventario', icon: 'ti-package' }
  ],
  tecnico: [
    { name: 'Reparaciones', hash: '#/reparaciones', icon: 'ti-tool' },
    { name: 'Garantía / RMA', hash: '#/rma', icon: 'ti-shield-check' },
    { name: 'Instalaciones', hash: '#/instalaciones', icon: 'ti-home-bolt' }
  ],
  contador: [
    { name: 'Inicio', hash: '#/dashboard', icon: 'ti-dashboard' },
    { name: 'Ventas', hash: '#/ventas', icon: 'ti-receipt' },
    { name: 'Facturación', hash: '#/facturacion', icon: 'ti-file-text' },
    { name: 'Nómina', hash: '#/nomina', icon: 'ti-users' },
    { name: 'Compras', hash: '#/compras', icon: 'ti-truck' },
    { name: 'Proveedores', hash: '#/proveedores', icon: 'ti-building-factory' },
    { name: 'Caja', hash: '#/caja', icon: 'ti-building-store' },
    { name: 'Rentabilidad', hash: '#/rentabilidad', icon: 'ti-chart-bar' },
    { name: 'Reportes', hash: '#/reportes', icon: 'ti-report-analytics' }
  ]
};

/** Módulos de uso diario por rol: van arriba en el menú, siempre a la vista. */
const USO_DIARIO: Partial<Record<Role, string[]>> = {
  superadmin: ['#/dashboard', '#/pos', '#/caja', '#/reparaciones', '#/inventario', '#/whatsapp'],
  admin: ['#/dashboard', '#/pos', '#/caja', '#/reparaciones', '#/inventario', '#/whatsapp'],
  gerente_sede: ['#/dashboard', '#/pos', '#/caja', '#/reparaciones', '#/inventario', '#/whatsapp'],
  cajero: ['#/pos', '#/caja', '#/clientes', '#/reparaciones', '#/ventas'],
  contador: ['#/dashboard', '#/caja', '#/reportes', '#/rentabilidad']
};
const MENU_GRUPOS_KEY = 'erp.menu.grupos';
const MENU_COMPACTO_KEY = 'erp.menu.compacto';

function leerPreferencia(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function guardarPreferencia(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* sin almacenamiento */ } }
function gruposGuardados(): Record<string, boolean> {
  try { const valor: unknown = JSON.parse(leerPreferencia(MENU_GRUPOS_KEY) || '{}'); return valor && typeof valor === 'object' ? valor as Record<string, boolean> : {}; } catch { return {}; }
}

/** Orden único del menú, en computador y en celular: uso diario primero y después cada área, sin repetir módulos. */
function gruposDelMenu(modulos: readonly NavigationLink[], rol: Role): { id: string; label: string; items: NavigationLink[] }[] {
  const usados = new Set<string>();
  return [{ id: 'diario', label: 'Uso diario', hashes: USO_DIARIO[rol] || [] }, ...SIDEBAR_SECTIONS].map(({ id, label, hashes }) => {
    const items = hashes.filter(hash => !usados.has(hash)).map(hash => modulos.find(module => module.hash === hash)).filter((module): module is NavigationLink => module !== undefined);
    items.forEach(module => usados.add(module.hash));
    return { id, label, items };
  }).filter(grupo => grupo.items.length > 0);
}

function buildSidebarMenuHtml(modulos: readonly NavigationLink[], rol: Role): string {
  const guardados = gruposGuardados();
  const grupos = gruposDelMenu(modulos, rol);
  // Sin elección guardada se abren, en orden, los grupos que caben sin desplazarse.
  let libre = window.innerHeight - 226 - grupos.length * 34;
  return grupos.map(({ id, label, items }, i) => {
    const alto = items.length * 36;
    const abierto = i === 0 || (guardados[id] ?? alto <= libre);
    if (abierto) libre -= alto;
    return `<section class="side__group${abierto ? ' is-open' : ''}" data-grupo="${id}">
      ${i === 0 ? `<h2 class="side__label">${label}</h2>` : `<button type="button" class="side__label side__toggle" aria-expanded="${abierto}" aria-controls="menu-${id}"><span>${label}</span><i class="ti ti-chevron-down" aria-hidden="true"></i></button>`}
      <ul class="navbar-nav" id="menu-${id}">${items.map(m => `
        <li class="nav-item"><a class="nav-link" href="${m.hash}" data-hash="${m.hash}"><span class="nav-link-icon"><i class="ti ${m.icon}" aria-hidden="true"></i></span><span class="nav-link-title">${m.name}</span></a></li>`).join('')}
      </ul>
    </section>`;
  }).join('');
}

/** Accesos fijos de la barra inferior. ☰ abre el menú completo; quien no tiene Inicio conserva "Más". */
const BARRA_MOVIL: Record<Role, NavigationLink['hash'][]> = {
  superadmin: ['#/pos', '#/caja', '#/inventario', '#/reparaciones', '#/dashboard'],
  admin: ['#/pos', '#/caja', '#/inventario', '#/reparaciones', '#/dashboard'],
  gerente_sede: ['#/pos', '#/caja', '#/inventario', '#/reparaciones', '#/dashboard'],
  cajero: ['#/pos', '#/caja', '#/reparaciones', '#/clientes'],
  tecnico: ['#/reparaciones', '#/instalaciones', '#/rma'],
  contador: ['#/dashboard', '#/caja', '#/ventas', '#/reportes']
};
const ETIQUETA_MOVIL: Partial<Record<NavigationLink['hash'], string>> = {
  '#/pos': 'Vender', '#/inventario': 'Inventario', '#/dashboard': 'Inicio', '#/reparaciones': 'Taller',
  '#/instalaciones': 'Instalar', '#/rma': 'Garantía', '#/ventas': 'Ventas', '#/clientes': 'Clientes'
};

function buildMobileNavigation(modulos: readonly NavigationLink[], rol: Role, marca: { empresa: string; sede: string; logo: string }): string {
  const accesos = BARRA_MOVIL[rol]
    .map(hash => modulos.find(module => module.hash === hash))
    .filter((module): module is NavigationLink => module !== undefined);
  const hayMenu = modulos.length > accesos.length;
  const hayMas = hayMenu && !accesos.some(module => module.hash === '#/dashboard');
  const barra = `<nav class="m-nav d-print-none" aria-label="Navegación principal móvil">
    ${accesos.map(module => `<a href="${module.hash}" data-hash="${module.hash}" class="m-nav__item">
      <i class="ti ${module.icon}" aria-hidden="true"></i><span>${ETIQUETA_MOVIL[module.hash] || module.name}</span>
    </a>`).join('')}
    ${hayMas ? `<button type="button" id="mobile-more-btn" class="m-nav__item" data-bs-toggle="modal" data-bs-target="#mobile-modules-modal" aria-haspopup="dialog">
      <i class="ti ti-layout-grid" aria-hidden="true"></i><span>Más</span>
    </button>` : ''}
  </nav>`;
  if (!hayMenu) return barra;

  const grupos = gruposDelMenu(modulos, rol).map(({ label, items }) => `<section class="m-modules__group"><h3>${label}</h3><ul>${items.map(module => `
      <li><a class="nav-link" href="${module.hash}" data-hash="${module.hash}"><i class="ti ${module.icon}" aria-hidden="true"></i><span>${module.name}</span></a></li>`).join('')}</ul></section>`).join('');
  return `${barra}
  <div class="modal fade m-sheet m-drawer d-print-none" id="mobile-modules-modal" tabindex="-1" aria-labelledby="mobile-modules-title" aria-hidden="true">
    <div class="modal-dialog modal-dialog-scrollable"><div class="modal-content">
      <div class="modal-header">
        ${marca.logo ? `<img src="${escapeHtml(marca.logo)}" alt="" class="m-drawer__logo">` : ''}
        <div class="m-drawer__brand"><h2 class="modal-title" id="mobile-modules-title"><span class="visually-hidden">Menú de </span>${escapeHtml(marca.empresa)}</h2><p>${escapeHtml(marca.sede)}</p></div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar menú"></button>
      </div>
      <div class="m-drawer__search"><input id="mobile-module-search" type="search" class="form-control" placeholder="Buscar módulo…" aria-label="Buscar módulo" autocomplete="off"></div>
      <div class="modal-body m-modules" id="mobile-modules-list">
        <p id="mobile-module-empty" class="text-secondary" role="status" hidden>No hay módulos con ese nombre.</p>
        ${grupos}
      </div>
    </div></div>
  </div>`;
}

const ROL_META = {
  superadmin: { label: 'Superadmin', tone: 'violet' },
  admin: { label: 'Administrador', tone: 'blue' },
  gerente_sede: { label: 'Gerente de sede', tone: 'cyan' },
  cajero: { label: 'Cajero', tone: 'green' },
  tecnico: { label: 'Técnico', tone: 'amber' },
  contador: { label: 'Contador', tone: 'slate' },
};

function getInitials(nombre: string | undefined): string {
  return (nombre || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function getModuleLabel(rawHash: string, rol: Role): string {
  const hash = (rawHash || '#/dashboard').split('?')[0] || '#/dashboard';
  const params = new URLSearchParams((rawHash || '').split('?')[1] || '');
  if (hash === '#/config' && params.get('tab') === 'auditoria') return 'Auditoría';
  const modulos = modulosPorRol[rol] || [];
  const match = modulos.find((m) => {
    const base = m.hash.split('?')[0];
    return m.hash === rawHash || base === hash;
  });
  if (match) return match.name;
  const labels: Record<string, string> = {
    '#/config': 'Configuración',
    '#/series': 'Series / IMEI',
    '#/dashboard': 'Inicio',
  };
  return labels[hash] || 'Inicio';
}

/** True si el rol puede abrir esa ruta (menú o rutas satélite permitidas). */
function canAccessModule(rol: Role, hash: string): boolean {
  const base = (hash || '').split('?')[0] || '#/dashboard';
  const modulos = modulosPorRol[rol] || [];
  if (modulos.some((m) => m.hash.split('?')[0] === base)) return true;
  // Series/IMEI: quien ve inventario
  if (base === '#/series' && modulos.some((m) => m.hash.split('?')[0] === '#/inventario')) return true;
  // Auditoría vive bajo Configuración
  if (base === '#/auditlog' && modulos.some((m) => m.hash.split('?')[0] === '#/config')) return true;
  return false;
}

function updateTopbarContext(rawHash: string): void {
  const usuario = getUsuario();
  if (!usuario) return;
  const titleEl = document.getElementById('topbar-module-title');
  if (!titleEl) return;
  titleEl.textContent = getModuleLabel(rawHash, usuario.rol);
}

function bloquearAccionesRapidas(bloquear: boolean): void {
  document.querySelectorAll<HTMLButtonElement>('[data-quick-trigger]').forEach(boton => { boton.disabled = bloquear; });
}

// Router principal
let routerRunning = false;
let routerPending = false;
let activeMobileCleanup: (() => void) | null = null;
const closingDialogs = new Map<HTMLElement, Promise<void>>();
document.addEventListener('hide.bs.modal', event => {
  if (!(event.target instanceof HTMLElement) || closingDialogs.has(event.target)) return;
  const modal = event.target;
  closingDialogs.set(modal, new Promise(resolve => modal.addEventListener('hidden.bs.modal', () => {
    closingDialogs.delete(modal); resolve();
  }, { once: true })));
});
async function router() {
  routerPending = true;
  if (routerRunning) return;
  routerRunning = true;
  bloquearAccionesRapidas(true);
  try {
    // Los módulos usan elementos del documento: no pueden montarse simultáneamente.
    // Los cambios intermedios se agrupan y la siguiente carga lee la última ruta.
    while (routerPending) {
      routerPending = false;
      await renderRoute();
    }
  } finally {
    routerRunning = false;
    bloquearAccionesRapidas(false);
  }
}

async function renderRoute() {
  await Promise.all([...closingDialogs.values()]);
  // Cerrar Bootstrap antes de retirar sus nodos evita fondos y focos huérfanos.
  await Promise.all(Array.from(document.querySelectorAll<HTMLElement>('.modal.show')).map(modal => new Promise<void>(resolve => {
    const instance = bootstrap.Modal.getInstance(modal);
    if (!instance) { resolve(); return; }
    let timer: ReturnType<typeof setTimeout>;
    const finished = () => { clearTimeout(timer); modal.removeEventListener('hidden.bs.modal', finished); modal.removeEventListener('shown.bs.modal', hide); resolve(); };
    const hide = () => instance.hide();
    modal.addEventListener('hidden.bs.modal', finished, { once: true });
    modal.addEventListener('shown.bs.modal', hide, { once: true });
    timer = setTimeout(() => { instance.hide(); finished(); }, 1000);
    instance.hide();
  })));
  await Promise.all([...closingDialogs.values()]);
  activeMobileCleanup?.();
  activeMobileCleanup = null;
  const rawHash = window.location.hash || '#/dashboard';
  const hash = rawHash.split('?')[0] || '#/dashboard';
  const appContainer = requireElement('app', HTMLElement);

  // Seguimiento público (QR del cliente) — sin login ni shell del ERP
  // Soporta /r/OR-xxx, /seguimiento/OR-xxx y #/seguimiento/OR-xxx
  if (isPublicSeguimientoLocation(rawHash)) {
    if (window.activeModuleCleanup) {
      window.activeModuleCleanup();
      window.activeModuleCleanup = null;
    }
    const { init } = await seguimientoModule.load();
    await init(appContainer, rawHash);
    activeMobileCleanup = mountMobileUI(appContainer, '#/seguimiento');
    return;
  }

  // Etiquetas QR antiguas: #/reparaciones?buscar=OR-xxx → seguimiento público si no hay sesión
  if (!isAuthenticated() && hash === '#/reparaciones') {
    const params = new URLSearchParams(rawHash.includes('?') ? rawHash.split('?')[1] : '');
    const buscar = (params.get('buscar') || '').trim();
    if (buscar) {
      // Usar ruta estable (sin #) para que un refresh/reescaneo no pierda el fragmento
      window.location.replace(`${window.location.origin}/r/${encodeURIComponent(buscar)}`);
      return;
    }
  }

  // 1. Verificar si está logueado
  if (!isAuthenticated()) {
    await renderLoginView(appContainer);
    return;
  }

  // Verificar que los datos del usuario sean válidos (no null/corruptos)
  const usuarioActual = getUsuario();
  if (!usuarioActual || !usuarioActual.rol) {
    // Token existe pero datos de usuario son inválidos — limpiar y mostrar login
    localStorage.removeItem('token');
    localStorage.removeItem('usuario');
    await renderLoginView(appContainer);
    return;
  }

  // Si está logueado pero está en #/login, redirigir al primer módulo disponible
  if (hash === '#/login') {
    const modulos = modulosPorRol[usuarioActual.rol] || [];
    window.location.hash = modulos[0] ? modulos[0].hash : '#/dashboard';
    return;
  }

  // Bloquear deep-links a módulos fuera del rol (p. ej. cajero → #/instalaciones)
  if (!canAccessModule(usuarioActual.rol, hash)) {
    const modulos = modulosPorRol[usuarioActual.rol] || [];
    const fallback = modulos[0]?.hash || '#/dashboard';
    if (rawHash !== fallback) {
      window.location.hash = fallback;
    }
    return;
  }

  // Avisos en tiempo real de cambios hechos por otros usuarios o equipos.
  startServerEvents();

  // 2. Renderizar contenedor base con Sidebar y Topbar (si no se ha renderizado)
  if (!document.getElementById('sidebar-container')) {
    await renderBaseShell(appContainer);
  }
  iniciarAvisosWhatsapp(getUsuario()?.rol);

  // Actualizar el estado del menú activo en el sidebar
  updateActiveMenu(hash);
  updateTopbarContext(rawHash);

  // 3. Renderizar el módulo específico
  const contentContainer = requireElement('main-content', HTMLElement);
  contentContainer.innerHTML = `
    <div class="container-xl text-center py-5">
      <div class="spinner-border text-primary" role="status"></div>
      <div class="mt-2 text-secondary">Cargando módulo…</div>
    </div>
  `;

  // Cleanup anterior (por ejemplo, escáner de barras del POS)
  if (window.activeModuleCleanup) {
    window.activeModuleCleanup();
    window.activeModuleCleanup = null;
  }

  activeMobileCleanup = mountMobileUI(appContainer, hash);

  try {
    if (hash === '#/auditlog') {
      window.location.hash = '#/config?tab=auditoria';
      return;
    }
    if (isModuleRoute(hash)) {
      const lifecycle = await moduleRegistry[hash].load();
      await lifecycle.init(contentContainer, rawHash);
      if (lifecycle.destroy) window.activeModuleCleanup = lifecycle.destroy;
    } else {
      contentContainer.innerHTML = `
        <div class="container-xl py-5">
          <div class="alert alert-info">
            <h4 class="alert-title">Módulo en Desarrollo</h4>
            <div class="text-secondary">El módulo para la ruta <strong>${hash}</strong> se habilitará en la siguiente fase de desarrollo técnico.</div>
          </div>
        </div>
      `;
    }
  } catch (error) {
    console.error('Error al cargar módulo:', error);
    contentContainer.innerHTML = `
      <div class="container-xl py-5">
        <div class="alert alert-danger">
          <h4 class="alert-title">Error al cargar el módulo</h4>
          <div class="text-secondary">${error instanceof Error ? error.message : String(error)}</div>
          <button type="button" id="retry-module" class="btn btn-primary mt-3">Reintentar</button>
        </div>
      </div>
    `;
    document.getElementById('retry-module')?.addEventListener('click', () => { void router(); });
  }
}

// Vista de Login
async function renderLoginView(container: HTMLElement): Promise<void> {
  const colorScheme = localStorage.getItem('theme') || 'light';
  document.body.setAttribute('data-bs-theme', colorScheme);

  let brand = getCachedBrand();
  try {
    const { apiFetch } = await import('./api.js');
    const { applyTheme, applyThemeFromCache } = await import('./utils/theme.js');
    const remote = await apiFetch<BrandingConfig>('/config/branding');
    brand = applyDocumentBranding({
      empresa: remote?.empresa || brand.empresa,
      logoUrl: remote?.logoUrl || brand.logoUrl
    });
    if (remote?.temaInterfaz && Object.keys(remote.temaInterfaz).length > 0) {
      applyTheme(remote.temaInterfaz);
    } else {
      applyThemeFromCache();
    }
  } catch (_) {
    const { applyThemeFromCache } = await import('./utils/theme.js');
    applyThemeFromCache();
  }

  const logoMarkClass = brand.logoUrl
    ? 'login-panel__logo-mark login-panel__logo-mark--has-img'
    : 'login-panel__logo-mark';
  const logoInner = brand.logoUrl
    ? `<img src="${brand.logoUrl}" alt="${brand.empresa}" class="login-panel__logo-img">`
    : `<i class="ti ti-building-warehouse" aria-hidden="true"></i>`;
  const stageLogo = brand.logoUrl
    ? `<div class="login-panel__stage-brand"><img src="${brand.logoUrl}" alt="" class="login-panel__stage-logo"></div>`
    : '';

  container.className = 'login-page-wrap';
  container.innerHTML = `
    <div class="login-page">
      <div class="login-panel">
        <div class="login-panel__form">
          <header class="login-panel__brand">
            <div class="${logoMarkClass}">
              ${logoInner}
            </div>
            <div class="login-panel__brand-text">
              <div class="login-panel__product">${brand.empresa}</div>
              <div class="login-panel__company">Gestión Integrada · ERP</div>
            </div>
          </header>

          <div class="login-panel__welcome">
            <p class="login-panel__eyebrow">Acceso al sistema</p>
            <h1 class="login-panel__title">Bienvenido</h1>
            <p class="login-panel__subtitle">Ingresa con tu usuario corporativo para continuar.</p>
          </div>

          <div id="login-error" class="login-panel__error d-none" role="alert"></div>

          <form id="login-form" class="login-panel__form-fields" autocomplete="off" novalidate>
            <div class="login-panel__field">
              <label class="login-panel__label" for="login-email">Usuario</label>
              <div class="login-panel__input-wrap">
                <i class="ti ti-user login-panel__input-icon" aria-hidden="true"></i>
                <input type="text" id="login-email" class="login-panel__input" placeholder="correo o nombre de usuario" required autocomplete="username" spellcheck="false">
              </div>
            </div>
            <div class="login-panel__field">
              <label class="login-panel__label" for="login-password">Contraseña</label>
              <div class="login-panel__input-wrap">
                <i class="ti ti-lock login-panel__input-icon" aria-hidden="true"></i>
                <input type="password" id="login-password" class="login-panel__input" placeholder="Tu contraseña" required autocomplete="current-password">
                <button type="button" id="login-password-toggle" class="login-panel__password-toggle" aria-label="Mostrar contraseña" title="Mostrar contraseña" aria-pressed="false">
                  <i class="ti ti-eye" aria-hidden="true"></i>
                </button>
              </div>
            </div>
            <button type="submit" id="login-btn" class="login-panel__submit">
              <span>Iniciar sesión</span>
              <i class="ti ti-arrow-right" aria-hidden="true"></i>
            </button>
          </form>

          <footer class="login-panel__footer">Acceso restringido a personal autorizado</footer>
        </div>

        <aside class="login-panel__stage" aria-label="Vista de inventario">
          ${stageLogo}
          <div class="login-panel__stage-bg" aria-hidden="true"></div>
          <div class="login-panel__stage-glow" aria-hidden="true"></div>

          <div class="login-inv" aria-hidden="true">
            <div class="login-inv__badge">
              <span class="login-inv__live-dot"></span>
              Inventario en tiempo real
            </div>

            <div class="login-inv__warehouse">
              <div class="login-inv__rack">
                <div class="login-inv__shelf">
                  ${[1, 2, 3].map((row) => `
                    <div class="login-inv__row">
                      ${[1, 2, 3].map((col) => `
                        <div class="login-inv__slot login-inv__slot--r${row}c${col}">
                          <span class="login-inv__box"></span>
                          <span class="login-inv__qty"></span>
                        </div>
                      `).join('')}
                    </div>
                  `).join('')}
                </div>
                <div class="login-inv__scanner"></div>
                <div class="login-inv__beam"></div>
              </div>

              <div class="login-inv__float login-inv__float--sku">
                <i class="ti ti-barcode"></i>
                <span>SKU escaneado</span>
              </div>
              <div class="login-inv__float login-inv__float--stock">
                <i class="ti ti-package"></i>
                <span>+12 uds</span>
              </div>
              <div class="login-inv__float login-inv__float--imei">
                <i class="ti ti-qrcode"></i>
                <span>IMEI validado</span>
              </div>
            </div>

            <div class="login-inv__ticker" aria-hidden="true">
              <div class="login-inv__ticker-track">
                <span>Entrada de mercancía · Bodega principal</span>
                <span>Traslado confirmado · Sede Centro → Norte</span>
                <span>Alerta stock bajo · Audífonos Pro</span>
                <span>Serie registrada · Control PS5</span>
                <span>Entrada de mercancía · Bodega principal</span>
                <span>Traslado confirmado · Sede Centro → Norte</span>
                <span>Alerta stock bajo · Audífonos Pro</span>
                <span>Serie registrada · Control PS5</span>
              </div>
            </div>
          </div>

          <div class="login-panel__stage-copy">
            <h2 class="login-panel__stage-title">Tu almacén, siempre bajo control</h2>
            <p class="login-panel__stage-text">
              Stock por sede, series e IMEI, movimientos y alertas de mínimo — todo sincronizado mientras operas ventas y taller.
            </p>
          </div>
        </aside>
      </div>
    </div>
  `;

  const form = requireElement('login-form', HTMLFormElement);
  const btn = requireElement('login-btn', HTMLButtonElement);
  const passwordInput = requireElement('login-password', HTMLInputElement);
  const passwordToggle = requireElement('login-password-toggle', HTMLButtonElement);
  const submitDefaultHtml = btn.innerHTML;

  passwordToggle.addEventListener('click', () => {
    const visible = passwordInput.type === 'text';
    passwordInput.type = visible ? 'password' : 'text';
    passwordToggle.setAttribute('aria-pressed', String(!visible));
    passwordToggle.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
    passwordToggle.setAttribute('title', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
    passwordToggle.innerHTML = `<i class="ti ti-${visible ? 'eye' : 'eye-off'}" aria-hidden="true"></i>`;
    passwordInput.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = requireElement('login-email', HTMLInputElement).value;
    const password = passwordInput.value;
    const errorDiv = requireElement('login-error', HTMLElement);

    errorDiv.classList.add('d-none');
    btn.disabled = true;
    btn.innerHTML = 'Ingresando…';

    try {
      const { login } = await import('./auth.js');
      await login(email, password);
      router();
    } catch (err) {
      errorDiv.textContent = err instanceof Error ? err.message : 'No se pudo conectar. Verifica usuario y contraseña.';
      errorDiv.classList.remove('d-none');
      btn.disabled = false;
      btn.innerHTML = submitDefaultHtml;
    }
  });
  activeMobileCleanup = mountMobileUI(container, '#/login');
}

// Shell base con Sidebar y Topbar
async function renderBaseShell(container: HTMLElement): Promise<void> {
  const usuario = getUsuario();
  if (!usuario) { await renderLoginView(container); return; }
  const modulos = modulosPorRol[usuario.rol] || [];

  let config: ShellConfig = { empresa: 'TechStore Colombia' };
  try {
    const { apiFetch } = await import('./api.js');
    config = await apiFetch<ShellConfig>('/config/sistema') ?? config;
  } catch (err) {
    console.error('Error al obtener la configuración de la empresa:', err);
  }

  if (config?.empresa) {
    config = applyDocumentBranding({
      empresa: config.empresa,
      logoUrl: config.logoUrl
    });
  }

  const logoSrc = resolveAssetUrl(config.logoUrl);
  const rolMeta = ROL_META[usuario.rol] || { label: usuario.rol.replace(/_/g, ' '), tone: 'slate' };
  const userInitials = getInitials(usuario.nombre);
  const currentHash = window.location.hash || '#/dashboard';
  const initialModule = getModuleLabel(currentHash, usuario.rol);
  const palabras = (config.empresa || 'TechStore Colombia').split(' ');
  const primeraPalabra = palabras[0] || 'TechStore';
  const restoNombre = palabras.slice(1).join(' ') || '';

  const logoHtml = `
    <div class="d-flex align-items-center">
      ${logoSrc ? `<img src="${logoSrc}" alt="${config.empresa}" class="me-2 sidebar-logo">` : ''}
      <div>
        <span class="fs-2 fw-bold text-primary">${primeraPalabra}</span> <span class="fs-3 fw-light text-reset">${restoNombre}</span>
      </div>
    </div>
  `;

  // La clase vive en el contenedor del armazón: el inicio de sesión y las páginas públicas no la heredan.
  container.className = leerPreferencia(MENU_COMPACTO_KEY) === '1' ? 'page menu-compacto' : 'page';
  const acciones = quickActionsForRole(usuario.rol);
  const accionesHtml = (clase: string, alineacion = '') => acciones.length ? `
    <div class="dropdown erp-quick-actions ${clase}">
      <button type="button" class="btn erp-quick-actions-trigger" data-quick-trigger data-bs-toggle="dropdown" aria-expanded="false" aria-label="Acciones rápidas" title="Acciones rápidas" ${routerRunning ? 'disabled' : ''}>
        <i class="ti ti-bolt" aria-hidden="true"></i><span class="erp-quick-actions-label">Acciones rápidas</span>
      </button>
      <div class="dropdown-menu ${alineacion} erp-quick-actions-menu">
        <div class="dropdown-header">¿Qué quieres hacer?</div>
        ${acciones.map(action => `<button type="button" class="dropdown-item erp-quick-action" data-quick-action="${action.id}"><i class="ti ${action.icon}" aria-hidden="true"></i><span><strong>${action.label}</strong><small>${action.description}</small></span></button>`).join('')}
      </div>
    </div>` : '';
  const temaHtml = (clase: string, conTexto: boolean) => `<div class="${clase}" role="group" aria-label="Tema de la interfaz">
      <button type="button" class="erp-theme-btn" data-theme="light" title="Modo claro" aria-label="Activar modo claro"><i class="ti ti-sun" aria-hidden="true"></i>${conTexto ? '<span>Claro</span>' : ''}</button>
      <button type="button" class="erp-theme-btn" data-theme="dark" title="Modo oscuro" aria-label="Activar modo oscuro"><i class="ti ti-moon" aria-hidden="true"></i>${conTexto ? '<span>Oscuro</span>' : ''}</button>
    </div>`;
  const menuUsuarioHtml = (alineacion: string, tema: string) => `<div class="dropdown-menu ${alineacion} erp-user-dropdown">
      <div class="erp-user-dropdown-header">
        <span class="erp-user-avatar erp-user-avatar--lg" aria-hidden="true">${userInitials}</span>
        <div>
          <div class="erp-user-dropdown-name">${escapeHtml(usuario.nombre)}</div>
          <div class="erp-user-dropdown-email">${escapeHtml(usuario.email || '')}</div>
        </div>
      </div>
      <div class="dropdown-divider"></div>
      ${tema}
      <a href="#" data-logout class="dropdown-item text-danger"><i class="ti ti-logout me-2" aria-hidden="true"></i>Cerrar sesión</a>
    </div>`;

  container.innerHTML = `
    <!-- Computador: un solo panel, a la izquierda -->
    <aside id="sidebar-container" class="navbar navbar-vertical navbar-expand-lg d-print-none" aria-label="Menú principal">
      <div class="side">
        <div class="side__head">
          <div class="navbar-brand navbar-brand-autodark">
            <a href="#/dashboard" class="text-reset text-decoration-none" title="${escapeHtml(config.empresa)}">
              ${logoHtml}
            </a>
          </div>
          <button type="button" class="side__icon-btn" id="menu-compactar"><i class="ti" aria-hidden="true"></i></button>
        </div>
        ${accionesHtml('side__quick')}
        <div class="side__search"><i class="ti ti-search" aria-hidden="true"></i><input id="menu-buscar" type="search" class="form-control" placeholder="Buscar módulo" aria-label="Buscar módulo" autocomplete="off"></div>
        <nav class="side__list" id="sidebar-menu" aria-label="Módulos">
          ${buildSidebarMenuHtml(modulos, usuario.rol)}
          <p id="menu-vacio" class="side__empty" role="status" hidden>No hay módulos con ese nombre.</p>
        </nav>
        <div class="side__foot">
          <div class="dropup side__user">
            <button type="button" class="side__user-btn" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Menú de usuario">
              <span class="erp-user-avatar" aria-hidden="true">${userInitials}</span>
              <span class="side__user-meta"><strong>${escapeHtml(usuario.nombre)}</strong><small>${escapeHtml(rolMeta.label)} · ${escapeHtml(usuario.sedeNombre || 'Sin sede')}</small></span>
            </button>
            ${menuUsuarioHtml('', '')}
          </div>
          ${temaHtml('side__theme', false)}
        </div>
      </div>
    </aside>

    <div class="page-wrapper">
      <!-- Celular y tableta: cabecera delgada con ☰ y el título -->
      <header class="navbar erp-topbar d-flex d-print-none">
        <div class="container-xl erp-topbar-inner">
          ${modulos.length > BARRA_MOVIL[usuario.rol].length ? '<button type="button" class="m-menu" id="mobile-menu-btn" data-bs-toggle="modal" data-bs-target="#mobile-modules-modal" aria-haspopup="dialog" aria-label="Abrir menú"><i class="ti ti-menu-2" aria-hidden="true"></i></button>' : ''}
          <div class="erp-topbar-context" aria-live="polite">
            <h2 class="erp-topbar-title" id="topbar-module-title">${initialModule}</h2>
          </div>
          <div class="erp-topbar-actions">
            ${accionesHtml('', 'dropdown-menu-end')}
            <div class="nav-item dropdown">
              <button type="button" class="erp-user-chip" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Menú de usuario">
                <span class="erp-user-avatar" aria-hidden="true">${userInitials}</span>
              </button>
              ${menuUsuarioHtml('dropdown-menu-end', temaHtml('m-theme', true))}
            </div>
          </div>
        </div>
      </header>

      <!-- Main Area -->
      <div id="main-content" class="page-body"></div>
    </div>
    ${buildMobileNavigation(modulos, usuario.rol, { empresa: config.empresa || 'TechStore Colombia', sede: usuario.sedeNombre || rolMeta.label, logo: logoSrc || '' })}
  `;

  // Listener para logout
  document.querySelectorAll<HTMLElement>('[data-logout]').forEach(boton => boton.addEventListener('click', e => {
    e.preventDefault();
    logout();
  }));
  setupSidebar(container);
  setupMobileModules();

  // Dark/Light Theme Switcher nativo de Tabler
  document.querySelectorAll<HTMLButtonElement>('[data-quick-action]').forEach(button => {
    button.addEventListener('click', () => {
      const currentUser = getUsuario();
      if (!currentUser) return;
      const action = quickActionsForRole(currentUser.rol).find(item => item.id === button.dataset.quickAction);
      if (!action) return;
      const disparador = button.closest('.dropdown')?.querySelector('[data-quick-trigger]');
      if (disparador) bootstrap.Dropdown.getOrCreateInstance(disparador).hide();
      if (window.location.hash.split('?')[0] === action.route && !routerRunning) {
        window.dispatchEvent(new CustomEvent('erp:quick-action', { detail: { action: action.id } }));
      } else {
        window.location.hash = `${action.route}?accion=${action.id}`;
      }
    });
  });
  setupThemeToggler();
}

/** Muestra solo los módulos cuyo nombre contiene lo escrito; devuelve cómo volver a aplicarlo. */
function filtrarModulos(search: HTMLInputElement, empty: HTMLElement, grupos: readonly HTMLElement[]): () => void {
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const filter = () => {
    const term = normalize(search.value);
    let visible = 0;
    for (const group of grupos) {
      let matches = 0;
      for (const item of group.querySelectorAll<HTMLElement>('li')) {
        item.hidden = !normalize(item.textContent || '').includes(term);
        if (!item.hidden) matches++;
      }
      group.hidden = matches === 0;
      visible += matches;
    }
    empty.hidden = visible !== 0;
  };
  search.addEventListener('input', filter);
  return filter;
}

/** Panel izquierdo del computador: grupos plegables, menú de solo iconos y búsqueda. */
function setupSidebar(container: HTMLElement): void {
  const menu = requireElement('sidebar-menu', HTMLElement);
  menu.querySelectorAll<HTMLButtonElement>('.side__toggle').forEach(boton => boton.addEventListener('click', () => {
    const grupo = boton.closest<HTMLElement>('.side__group');
    if (!grupo) return;
    const abierto = grupo.classList.toggle('is-open');
    boton.setAttribute('aria-expanded', String(abierto));
    guardarPreferencia(MENU_GRUPOS_KEY, JSON.stringify({ ...gruposGuardados(), [grupo.dataset.grupo || '']: abierto }));
  }));

  const compactar = requireElement('menu-compactar', HTMLButtonElement);
  const reflejar = () => {
    const compacto = container.classList.contains('menu-compacto');
    const texto = compacto ? 'Mostrar el menú completo' : 'Reducir el menú a iconos';
    compactar.title = texto;
    compactar.setAttribute('aria-label', texto);
    compactar.querySelector('i')?.setAttribute('class', `ti ${compacto ? 'ti-chevrons-right' : 'ti-chevrons-left'}`);
    // Con solo iconos, el nombre aparece al pasar el cursor.
    menu.querySelectorAll<HTMLElement>('.nav-link').forEach(link => { if (compacto) link.title = link.textContent?.trim() || ''; else link.removeAttribute('title'); });
  };
  const search = requireElement('menu-buscar', HTMLInputElement);
  const filter = filtrarModulos(search, requireElement('menu-vacio', HTMLElement), [...menu.querySelectorAll<HTMLElement>('.side__group')]);
  const limpiar = () => { search.value = ''; menu.classList.remove('is-filtering'); filter(); };
  search.addEventListener('input', () => menu.classList.toggle('is-filtering', search.value.trim() !== ''));
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape') limpiar();
    if (event.key === 'Enter' && search.value.trim()) menu.querySelector<HTMLElement>('.side__group:not([hidden]) li:not([hidden]) a')?.click();
  });
  menu.addEventListener('click', event => { if (event.target instanceof Element && event.target.closest('a.nav-link')) limpiar(); });
  compactar.addEventListener('click', () => {
    guardarPreferencia(MENU_COMPACTO_KEY, container.classList.toggle('menu-compacto') ? '1' : '0');
    limpiar();
    reflejar();
  });
  reflejar();
}

/** Menú lateral del celular: búsqueda por nombre y cierre al elegir o deslizar a la izquierda. Los roles con pocos módulos no lo tienen. */
function setupMobileModules(): void {
  const sheet = document.getElementById('mobile-modules-modal');
  if (!sheet) return;
  const search = requireElement('mobile-module-search', HTMLInputElement);
  const filter = filtrarModulos(search, requireElement('mobile-module-empty', HTMLElement), [...sheet.querySelectorAll<HTMLElement>('.m-modules__group')]);
  let inicio: { x: number; y: number } | null = null;
  sheet.addEventListener('touchstart', event => { const t = event.touches[0]; inicio = event.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
  sheet.addEventListener('touchend', event => {
    const t = event.changedTouches[0];
    if (inicio && t && inicio.x - t.clientX > 60 && inicio.x - t.clientX > 2 * Math.abs(inicio.y - t.clientY)) bootstrap.Modal.getOrCreateInstance(sheet).hide();
    inicio = null;
  }, { passive: true });
  // Siempre se abre igual: desde arriba y sin búsqueda.
  sheet.addEventListener('hidden.bs.modal', () => { search.value = ''; filter(); });
  sheet.addEventListener('show.bs.modal', () => requireElement('mobile-modules-list', HTMLElement).scrollTo(0, 0));
  sheet.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('a.nav-link')) bootstrap.Modal.getOrCreateInstance(sheet).hide();
  });
}

function updateActiveMenu(hash: string): void {
  const links = document.querySelectorAll('#sidebar-menu .nav-link, #mobile-modules-modal .nav-link');
  links.forEach(l => {
    const linkHash = l.getAttribute('data-hash') || '';
    const linkBase = linkHash.split('?')[0];
    const activo = linkHash === hash || linkBase === hash;
    l.parentElement?.classList.toggle('active', activo);
    if (activo) l.setAttribute('aria-current', 'page');
    else l.removeAttribute('aria-current');
  });
  // El grupo del módulo activo se abre para que se vea dónde estás; no cambia lo que se recuerda.
  const grupo = document.querySelector('#sidebar-menu .nav-item.active')?.closest('.side__group');
  grupo?.classList.add('is-open');
  grupo?.querySelector('.side__toggle')?.setAttribute('aria-expanded', 'true');
  document.querySelector('#sidebar-menu .nav-item.active')?.scrollIntoView({ block: 'nearest' });
  let directActive = false;
  document.querySelectorAll('.m-nav a[data-hash]').forEach(link => {
    const active = link.getAttribute('data-hash') === hash.split('?')[0];
    directActive ||= active;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.getElementById('mobile-more-btn')?.classList.toggle('is-active', !directActive);
}

function setupThemeToggler() {
  const searchParams = new URLSearchParams(window.location.search);
  const theme = searchParams.get('theme');
  if (theme) {
    localStorage.setItem('theme', theme);
    // Eliminar parámetro de la URL
    searchParams.delete('theme');
    const newPath = window.location.pathname + (searchParams.toString() ? '?' + searchParams.toString() : '') + window.location.hash;
    window.history.replaceState(null, '', newPath);
  }

  // Sin elección guardada se sigue la preferencia del sistema operativo.
  const stored = localStorage.getItem('theme');
  const currentTheme = stored === 'dark' || stored === 'light'
    ? stored
    : (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.body.setAttribute('data-bs-theme', currentTheme);

  document.querySelectorAll('.erp-theme-btn[data-theme]').forEach((el) => {
    const theme = el.getAttribute('data-theme');
    el.classList.toggle('is-active', theme === currentTheme);
    el.setAttribute('aria-pressed', theme === currentTheme ? 'true' : 'false');
  });

  document.querySelectorAll<HTMLElement>('[href*="?theme="], .erp-theme-btn[data-theme]').forEach((el) => {
    if (el.dataset.themeBound) return;
    el.dataset.themeBound = '1';
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const nextTheme = el.getAttribute('data-theme') || el.getAttribute('href')?.split('=')[1];
      if (!nextTheme) return;
      localStorage.setItem('theme', nextTheme);
      document.body.setAttribute('data-bs-theme', nextTheme);
      setupThemeToggler();
      applyThemeFromCache();
    });
  });

  applyThemeFromCache();
}

// Con type="module" + defer, el DOM ya está listo cuando este script ejecuta.
// Llamar router() directamente en vez de esperar DOMContentLoaded.
window.addEventListener('hashchange', router);
// Si la empresa tiene una sola sede, se ocultan selectores y columnas de sede.
window.addEventListener('hashchange', () => { void detectarModoUnaSede(); });

// Ejecutar router inmediatamente (el DOM ya está listo)
applyThemeFromCache();
applyDocumentBranding(getCachedBrand());
// Campos numéricos con formato colombiano (100.000) en toda la aplicación.
instalarFormatoNumerico(document.body);
installActionSheets();
installFilterPanels();
installCameraButtons();
void detectarModoUnaSede();

(async () => {
  if (isAuthenticated()) {
    try {
      const { apiFetch } = await import('./api.js');
      await initThemeFromServer(apiFetch);
    } catch (err) {
      /* tema por defecto si falla la API */
    }
  }
  await router();
})();
