import crypto = require('crypto');

/** Cifra secretos guardados en la base (AES-256-GCM) con una llave derivada de JWT_SECRET. */
function llave(): Buffer {
  const secreto = process.env.JWT_SECRET;
  if (!secreto) throw new Error('JWT_SECRET no configurado.');
  return Buffer.from(crypto.hkdfSync('sha256', secreto, '', 'erp:secretos-guardados:v1', 32));
}

/** `uso` queda ligado al secreto: un valor no se puede mover a otro campo. */
export function cifrar(texto: string, uso: string): string {
  const iv = crypto.randomBytes(12);
  const cifrador = crypto.createCipheriv('aes-256-gcm', llave(), iv).setAAD(Buffer.from(uso));
  const datos = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  return ['v1', iv.toString('base64'), cifrador.getAuthTag().toString('base64'), datos.toString('base64')].join(':');
}

/** Devuelve null si no se puede leer (por ejemplo, si cambió JWT_SECRET). */
export function descifrar(valor: string | null | undefined, uso: string): string | null {
  const [version, iv, tag, datos] = String(valor || '').split(':');
  if (version !== 'v1' || !iv || !tag || !datos) return null;
  try {
    const descifrador = crypto.createDecipheriv('aes-256-gcm', llave(), Buffer.from(iv, 'base64'), { authTagLength: 16 })
      .setAAD(Buffer.from(uso)).setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([descifrador.update(Buffer.from(datos, 'base64')), descifrador.final()]).toString('utf8');
  } catch { return null; }
}
