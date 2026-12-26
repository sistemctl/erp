import express = require('express');
import fs = require('node:fs');
import path = require('node:path');

interface Opciones { uploadsRoot: string; frontendRoot: string; empresa(): Promise<string | null | undefined>; }

/**
 * Iconos de pantalla de inicio (iPhone y Android).
 * Cada negocio guarda los suyos en uploads/iconos; si falta alguno se entrega el genérico de assets/img.
 */
export function crearRouterIconos({ uploadsRoot, frontendRoot, empresa }: Opciones) {
  const router = express.Router();
  const enviar = (archivo: string): express.RequestHandler => (_req, res) => {
    const propio = path.join(uploadsRoot, 'iconos', archivo);
    res.set('Cache-Control', 'public, max-age=300, must-revalidate');
    res.sendFile(fs.existsSync(propio) ? propio : path.join(frontendRoot, 'assets/img', archivo), { cacheControl: false });
  };

  // iOS también prueba por su cuenta variantes con tamaño y "-precomposed".
  router.get(/^\/apple-touch-icon(?:-\d+x\d+)?(?:-precomposed)?\.png$/, enviar('icono-180.png'));
  for (const archivo of ['icono-192.png', 'icono-512.png', 'icono-adaptable-512.png']) router.get(`/${archivo}`, enviar(archivo));

  router.get('/manifest.webmanifest', async (_req, res) => {
    const nombre = (await empresa().catch(() => null))?.trim() || 'ERP';
    res.set('Cache-Control', 'no-cache');
    res.type('application/manifest+json').send(JSON.stringify({
      name: nombre,
      short_name: nombre,
      lang: 'es-CO',
      start_url: '/',
      scope: '/',
      display: 'browser', // acceso directo normal: conserva la sesión y los controles del navegador
      background_color: '#ffffff',
      theme_color: '#ffffff',
      icons: [
        { src: '/icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icono-adaptable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    }));
  });
  return router;
}
