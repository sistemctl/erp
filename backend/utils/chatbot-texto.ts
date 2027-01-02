/** Filtros de texto del chatbot: lo que sale hacia la IA y lo que la IA puede decir. */

/** Oculta correos y números largos (teléfonos, documentos) salvo que sean claramente dinero. */
export function ocultarDatosPersonales(texto: string): string {
  return texto
    // El enlace de seguimiento abre datos del cliente.
    .replace(/https?:\/\/\S+\/(?:r|seguimiento)\/\S+/gi, '[enlace de seguimiento]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[correo oculto]')
    .replace(/(\$\s*)?(?<![\w-])(\+?\(?\d(?:[\s().-]*\d){6,})(?!\w)(\s*(?:pesos|mil\b|millones|cop\b))?/gi,
      (todo, moneda: string | undefined, _numero, unidad: string | undefined) => moneda || unidad ? todo : '[número oculto]');
}

const SIN_TILDE: Record<string, string> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u', ñ: 'n' };
export const normalizar = (texto: string) => texto.toLowerCase().replace(/[áéíóúüñ]/g, letra => SIN_TILDE[letra] ?? letra);

const VACIAS = new Set('a al algun alguna algo busco buscando como con cual cuanto cuesta cuestan de del disponible el en es esta hay la las lo los me necesito o para por precio precios que quiero si su sus te tiene tienen tienes tengo un una unas unos valor vale venden y'.split(' '));
/** "PlayStation 5", "Play 5" y "PS 5" son lo mismo: se buscan como "ps5". BUSCAR_SQL aplica la misma regla al catálogo. */
const unirPlay = (texto: string) => texto.replace(/play *station/g, 'play').replace(/\b(?:play|ps) *([1-5])(?!\d)/g, 'ps$1');
/** Palabras útiles de la búsqueda, sin tildes ni plural. */
export function palabrasBusqueda(consulta: string): string[] {
  const palabras = unirPlay(normalizar(consulta)).split(/[^a-z0-9.]+/).map(p => p.replace(/^\.+|\.+$/g, '')).filter(p => p.length > 1 && !VACIAS.has(p));
  return [...new Set(palabras.map(p => /\d/.test(p) ? p : p.length > 5 && p.endsWith('es') ? p.slice(0, -2) : p.length > 3 && p.endsWith('s') ? p.slice(0, -1) : p))].slice(0, 8);
}

function valorNumero(texto: string): number {
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(texto)) return Number(texto.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(texto)) return Number(texto.replace(/,/g, ''));
  return Number(texto.replace(',', '.'));
}
const NUMERO = /(\$\s*)?(?<![\w-])(\d+(?:[.,]\d+)*)(?:\s*(mil(?:l[oó]n(?:es)?)?|k|pesos|cop)(?![a-záéíóúñ]))?/gi;
const MEDIDA = /^\s*(?:mah|gb|mb|tb|hz|mhz|ghz|rpm|dpi|lm|w|v|mm|cm|nits)\b/i;

/** Valores que parecen dinero: con $, con unidad ("30 mil"), con miles ("30.000") o de 5 cifras o más. */
export function montosEnTexto(texto: string): number[] {
  const montos: number[] = [];
  for (const m of texto.matchAll(NUMERO)) {
    const [completo, moneda, numero, unidad] = m;
    const factor = !unidad ? 1 : /^mill/i.test(unidad) ? 1e6 : /^(?:mil|k)$/i.test(unidad) ? 1e3 : 1;
    const valor = valorNumero(numero) * factor;
    const miles = /^\d{1,3}(?:[.,]\d{3})+/.test(numero);
    if (!Number.isFinite(valor)) continue;
    if (moneda || unidad || ((miles || (valor >= 10_000 && valor < 1e8)) && !MEDIDA.test(texto.slice(m.index + completo.length)))) montos.push(valor);
  }
  return montos;
}

/** Todo número que aparece en los datos consultados, leído de la forma más amplia. */
export function numerosEnDatos(datos: string): Set<number> {
  const valores = new Set(montosEnTexto(datos));
  for (const [numero] of datos.matchAll(/\d+(?:[.,]\d+)*/g)) valores.add(valorNumero(numero));
  return valores;
}

/** Busca precios o descuentos que no salieron de los datos del negocio. */
export function valorNoRespaldado(respuesta: string, datos: string): string | null {
  const permitidos = numerosEnDatos(datos);
  const monto = montosEnTexto(respuesta).find(valor => !permitidos.has(valor));
  if (monto !== undefined) return String(monto);
  if (/descuento|rebaja|promoci[oó]n|oferta/i.test(respuesta)) {
    for (const [, pct] of respuesta.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|por ciento)/gi)) {
      if (!new RegExp(`(?<![\\d.,])${pct.replace('.', '\\.')}\\s*(?:%|por ciento)`, 'i').test(datos)) return `${pct}%`;
    }
  }
  return null;
}

/** Quita enlaces que no vienen de los datos del negocio. */
export function quitarEnlacesAjenos(respuesta: string, datos: string): string {
  return respuesta.replace(/\b(?:https?:\/\/|www\.)[^\s)>\]]+/gi, enlace => datos.includes(enlace.replace(/[.,;:!?]+$/, '')) ? enlace : '').replace(/[ \t]{2,}/g, ' ').trim();
}
