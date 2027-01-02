/** Avisos del equipo. No guarda ni intercepta nada: solo muestra el aviso y abre Chats. */
interface EventoSW extends Event { waitUntil(promesa: Promise<unknown>): void; notification?: Notification; }
interface VentanaSW { focus(): Promise<VentanaSW>; navigate(url: string): Promise<unknown>; }
const trabajador = self as unknown as {
  addEventListener(tipo: string, accion: (evento: EventoSW) => void): void;
  registration: ServiceWorkerRegistration; skipWaiting(): Promise<void>;
  clients: { matchAll(opciones: object): Promise<VentanaSW[]>; openWindow(url: string): Promise<unknown>; claim(): Promise<void> };
};
trabajador.addEventListener('install', () => { void trabajador.skipWaiting(); });
trabajador.addEventListener('activate', evento => evento.waitUntil(trabajador.clients.claim()));
trabajador.addEventListener('push', evento => {
  const opciones = { body: 'Ábrelo en Chats para responderle.', tag: 'whatsapp-espera', renotify: true, icon: '/assets/img/icono-192.png', lang: 'es' };
  evento.waitUntil(trabajador.registration.showNotification('Un cliente espera en WhatsApp', opciones));
});
trabajador.addEventListener('notificationclick', evento => {
  evento.notification?.close();
  evento.waitUntil((async () => {
    const [ventana] = await trabajador.clients.matchAll({ type: 'window', includeUncontrolled: true });
    try { if (ventana) { await ventana.focus(); await ventana.navigate('/#/whatsapp'); return; } } catch { /* se abre una nueva */ }
    await trabajador.clients.openWindow('/#/whatsapp');
  })());
});
