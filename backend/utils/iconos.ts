import express = require('express');
import fs = require('node:fs');
import path = require('node:path');
import { ICONOS } from './iconos-generar';

interface Opciones { uploadsRoot: string; frontendRoot: string; empresa(): Promise<string | null | undefined>; }

/**
 * Página principal e iconos de pantalla de inicio (iPhone y Android).
 * Cada negocio guarda los suyos en uploads/iconos; si falta alguno se entrega el genérico de assets/img.
 * La dirección lleva la versión del archivo: al cambiar el icono cambia la dirección y ninguna caché entrega el anterior.
 */
export function crearRouterIconos({ uploadsRoot, frontendRoot, empresa }: Opciones) {
  const router = express.Router();
  const ruta = (archivo: string) => {
    const propio = path.join(uploadsRoot, 'iconos', archivo);
    return fs.existsSync(propio) ? propio : path.join(frontendRoot, 'assets/img', archivo);
  };
  const version = (archivo: string) => {
    try { const { mtimeMs, size } = fs.statSync(ruta(archivo)); return `${Math.trunc(mtimeMs).toString(36)}${size.toString(36)}`; } catch { return '0'; }
  };

  router.get(['/', '/index.html'], (_req, res) => {
    const html = fs.readFileSync(path.join(frontendRoot, 'index.html'), 'utf8')
      .replace(/(href="\/apple-touch-icon\.png)[^"]*"/, `$1?v=${version('icono-180.png')}"`);
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate').set('Pragma', 'no-cache').type('html').send(html);
  });

  const enviar = (archivo: string): express.RequestHandler => (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300, must-revalidate');
    res.sendFile(ruta(archivo), { cacheControl: false });
  };
  // iOS también prueba por su cuenta variantes con tamaño y "-precomposed".
  router.get(/^\/apple-touch-icon(?:-\d+x\d+)?(?:-precomposed)?\.png$/, enviar('icono-180.png'));
  for (const archivo of ICONOS.slice(1)) router.get(`/${archivo}`, enviar(archivo));

  router.get('/manifest.webmanifest', async (_req, res) => {
    const nombre = (await empresa().catch(() => null))?.trim() || 'ERP';
    const icono = (archivo: string, lado: number, purpose: string) => ({ src: `/${archivo}?v=${version(archivo)}`, sizes: `${lado}x${lado}`, type: 'image/png', purpose });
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
      icons: [icono('icono-192.png', 192, 'any'), icono('icono-512.png', 512, 'any'), icono('icono-adaptable-512.png', 512, 'maskable')]
    }));
  });
  return router;
}
