import fs = require('node:fs');
import path = require('node:path');
import type { Sharp } from 'sharp';
import { normalizeLogoUrl } from './branding-url';

export const ICONOS = ['icono-180.png', 'icono-192.png', 'icono-512.png', 'icono-adaptable-512.png'] as const;
const MAX_BYTES = 8 * 1024 * 1024;
const ESPERA_MS = 8000;
type Color = { r: number; g: number; b: number };

async function leerLogo(logoUrl: string, uploadsRoot: string, frontendRoot: string): Promise<Buffer> {
  if (/^https?:\/\//i.test(logoUrl)) {
    const res = await fetch(logoUrl, { signal: AbortSignal.timeout(ESPERA_MS) });
    if (!res.ok || !res.body) throw new Error(`el enlace respondió ${res.status}`);
    const partes: Uint8Array[] = []; let total = 0;
    for await (const parte of res.body as unknown as AsyncIterable<Uint8Array>) {
      total += parte.length;
      if (total > MAX_BYTES) throw new Error('la imagen pesa más de 8 MB');
      partes.push(parte);
    }
    return Buffer.concat(partes);
  }
  const [raiz, relativa] = logoUrl.startsWith('/uploads/') ? [uploadsRoot, logoUrl.slice(9)] : [path.join(frontendRoot, 'assets'), logoUrl.replace(/^\/assets\//, '')];
  const archivo = path.resolve(raiz, decodeURIComponent(relativa.split(/[?#]/)[0]));
  if (!/^\/(uploads|assets)\//.test(logoUrl) || !archivo.startsWith(path.resolve(raiz) + path.sep)) throw new Error('la ruta no es válida');
  return fs.promises.readFile(archivo);
}

/** Color de fondo del logo y si la imagen es opaca (todas las esquinas iguales = fondo liso). */
async function analizar(img: Sharp): Promise<{ fondo: Color; opaca: boolean; lisa: boolean }> {
  const n = 64;
  const d = await img.clone().resize(n, n, { fit: 'fill' }).raw().toBuffer();
  const px = (x: number, y: number) => { const i = (y * n + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const esquinas = [px(0, 0), px(n - 1, 0), px(0, n - 1), px(n - 1, n - 1)];
  if (esquinas.some(e => e[3] < 250)) {
    // Transparente: fondo blanco, salvo que el logo sea claro y se perdería.
    let luz = 0, peso = 0;
    for (let i = 0; i < d.length; i += 4) { luz += (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) * d[i + 3]; peso += d[i + 3]; }
    return { fondo: peso && luz / peso > 200 ? { r: 31, g: 41, b: 55 } : { r: 255, g: 255, b: 255 }, opaca: false, lisa: true };
  }
  const [r, g, b] = [0, 1, 2].map(c => Math.round(esquinas.reduce((s, e) => s + e[c], 0) / 4));
  return { fondo: { r, g, b }, opaca: true, lisa: esquinas.every(e => Math.abs(e[0] - r) + Math.abs(e[1] - g) + Math.abs(e[2] - b) < 36) };
}

/** Convierte cualquier logo en los cuatro iconos cuadrados que piden iPhone y Android. */
export async function componerIconos(logo: Buffer): Promise<Record<typeof ICONOS[number], Buffer>> {
  // Carga diferida: si la librería faltara, el ERP arranca igual y solo falla el icono.
  const { default: sharp } = await import('sharp');
  const base = await sharp(logo, { limitInputPixels: 40_000_000 }).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').ensureAlpha().png().toBuffer({ resolveWithObject: true });
  const { fondo, opaca, lisa } = await analizar(sharp(base.data));
  const recorte = await sharp(base.data).trim({ background: opaca ? fondo : { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 24 }).png().toBuffer({ resolveWithObject: true }).catch(() => base);
  const { width: w, height: h } = base.info;
  const { width: rw, height: rh } = recorte.info;
  const casiCuadrada = (x: number, y: number) => x / y > 0.8 && x / y < 1.25;
  const ocupa = (rw * rh) / (w * h);

  // Un logo cuadrado y opaco llena el icono, sin marco. Si solo lo rodea un borde fino, ese borde se descarta.
  let llena: { imagen: Buffer; fondo: Color; lisa: boolean } | null = null;
  if (casiCuadrada(rw, rh) && ocupa > 0.9) {
    const m = Math.ceil(Math.max(rw, rh) * 0.015);
    const interior = await sharp(recorte.data).extract({ left: m, top: m, width: rw - 2 * m, height: rh - 2 * m }).png().toBuffer();
    const a = await analizar(sharp(interior));
    if (a.opaca) llena = { imagen: interior, fondo: a.fondo, lisa: a.lisa };
  }
  if (!llena && opaca && casiCuadrada(w, h) && (!lisa || ocupa > 0.55)) llena = { imagen: base.data, fondo, lisa };

  const alargada = Math.max(rw / rh, rh / rw) > 1.6;
  const hacer = async (lado: number, proporcion: number) => {
    const interior = Math.round(lado * proporcion);
    const imagen = await sharp(llena ? llena.imagen : recorte.data).resize(interior, interior, llena ? { fit: 'cover' } : { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    return sharp({ create: { width: lado, height: lado, channels: 3, background: llena ? llena.fondo : fondo } }).composite([{ input: imagen, gravity: 'centre' }]).png().toBuffer();
  };
  const normal = llena ? 1 : alargada ? 0.92 : 0.8;
  // Android recorta en círculo: el contenido va más adentro.
  const adaptable = llena ? (llena.lisa ? 0.74 : 1) : alargada ? 0.76 : 0.6;
  const [a, b, c, d] = await Promise.all([hacer(180, normal), hacer(192, normal), hacer(512, normal), hacer(512, adaptable)]);
  return { 'icono-180.png': a, 'icono-192.png': b, 'icono-512.png': c, 'icono-adaptable-512.png': d };
}

interface Rutas { uploadsRoot: string; frontendRoot: string }
let turno: Promise<unknown> = Promise.resolve();

/**
 * Deja los iconos de uploads/iconos de acuerdo con el logo configurado.
 * origen.json recuerda de qué logo salieron: mientras no cambie, no se tocan (así se respeta un icono hecho a mano).
 * Devuelve null si todo está bien o el motivo si no se pudo; en ese caso se conservan los anteriores.
 */
export function sincronizarIconos(logo: unknown, { uploadsRoot, frontendRoot }: Rutas): Promise<string | null> {
  const tarea = turno.then(async () => {
    const logoUrl = normalizeLogoUrl(logo);
    const carpeta = path.join(uploadsRoot, 'iconos');
    const registro = path.join(carpeta, 'origen.json');
    try {
      const previo = await fs.promises.readFile(registro, 'utf8').then(t => (JSON.parse(t) as { logoUrl: string | null }).logoUrl).catch(() => undefined);
      if (previo === logoUrl || (previo === undefined && !logoUrl)) return null;
      if (logoUrl) {
        const iconos = await componerIconos(await leerLogo(logoUrl, uploadsRoot, frontendRoot));
        await fs.promises.mkdir(carpeta, { recursive: true });
        for (const nombre of ICONOS) await fs.promises.writeFile(path.join(carpeta, `${nombre}.nuevo`), iconos[nombre]);
        for (const nombre of ICONOS) await fs.promises.rename(path.join(carpeta, `${nombre}.nuevo`), path.join(carpeta, nombre));
      } else {
        for (const nombre of ICONOS) await fs.promises.rm(path.join(carpeta, nombre), { force: true });
      }
      await fs.promises.writeFile(registro, JSON.stringify({ logoUrl }));
      return null;
    } catch (error) {
      const motivo = error instanceof Error ? (error.name === 'TimeoutError' ? 'el enlace tardó demasiado' : error.message) : String(error);
      console.warn('[Iconos] No se pudo crear el icono con el logo:', motivo);
      return motivo;
    }
  });
  turno = tarea;
  return tarea;
}
