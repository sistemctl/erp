import { randomUUID } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import path = require('path');
import sharp = require('sharp');
import { httpError } from './http-error';
import runtimePaths = require('./runtime-paths');

/** Fotos del catálogo: JPEG liviano, que es lo que admite WhatsApp. */
const CARPETA = path.join(runtimePaths.UPLOADS_ROOT, 'productos');
const RUTA = /^\/uploads\/productos\/([0-9a-f-]{36}\.jpg)$/;
export const esFotoPropia = (url: string | null | undefined): url is string => RUTA.test(url ?? '');

export async function prepararFoto(original: Buffer): Promise<Buffer> {
  try {
    return await sharp(original, { limitInputPixels: 60_000_000 }).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).toColourspace('srgb').jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  } catch { throw httpError(400, 'No se pudo leer la foto. Usa una imagen JPG, PNG o WebP.'); }
}
export async function guardarFoto(original: Buffer): Promise<string> {
  const datos = await prepararFoto(original), nombre = `${randomUUID()}.jpg`;
  await mkdir(CARPETA, { recursive: true });
  await writeFile(path.join(CARPETA, nombre), datos);
  return `/uploads/productos/${nombre}`;
}
/** Solo borra archivos de esta carpeta. */
export async function borrarFoto(url: string | null): Promise<void> {
  const nombre = RUTA.exec(url ?? '')?.[1];
  if (nombre) await unlink(path.join(CARPETA, nombre)).catch(() => { /* ya no estaba */ });
}
export async function leerFoto(url: string): Promise<Buffer | null> {
  const nombre = RUTA.exec(url)?.[1];
  return nombre ? readFile(path.join(CARPETA, nombre)).catch(() => null) : null;
}
