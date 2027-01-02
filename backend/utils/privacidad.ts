import type { PoliticaPrivacidad } from '../../shared/contracts';

/** Texto inicial; se edita en Chatbot → WhatsApp. Secciones separadas por una línea en blanco; la primera línea es el título. */
export const TEXTO_PRIVACIDAD = `Qué datos usamos
Tu nombre, número de teléfono y los mensajes, fotos o audios que nos envías por WhatsApp. Si tienes una reparación, también los datos de tu orden.

Para qué los usamos
Para responder tus preguntas, informarte sobre productos y reparaciones y darte soporte. No vendemos tus datos ni los usamos para enviarte publicidad sin tu permiso.

Quién más los procesa
Meta, que presta el servicio de WhatsApp, y Google, cuya inteligencia artificial ayuda a redactar las respuestas. Pueden procesarlos fuera de Colombia. Antes de enviar un mensaje a la inteligencia artificial, el sistema oculta los teléfonos, documentos y correos que detecta. Las fotos y notas de voz también se le envían para poder entenderlas, tal como las mandas.

Cuánto tiempo los guardamos
Mientras hagan falta para atenderte o lo exija la ley, o hasta que pidas eliminarlos.

Tus derechos
Puedes conocer, actualizar, corregir o eliminar tus datos y retirar tu autorización. Respondemos las consultas en máximo 10 días hábiles y los reclamos en máximo 15 días hábiles. También puedes presentar una queja ante la Superintendencia de Industria y Comercio.

Cómo pedir que eliminemos tus datos
Escríbenos por WhatsApp o al correo de contacto de esta página, desde el número que usaste para hablar con nosotros, y pide que eliminemos tu conversación.`;

const EMPRESA_IA: Record<string, string> = { gemini: 'Google', openai: 'OpenAI', ollama: 'nuestro propio servidor' };
/** La política debe nombrar a la empresa de IA en uso. null: el texto se cambió y no se puede ajustar solo. */
export function politicaConIA(texto: string, proveedor: string): string | null {
  const empresa = EMPRESA_IA[proveedor];
  if (!empresa) return texto;
  const ajustada = texto.replace(/\b(?:Google|OpenAI|nuestro propio servidor)(?=, cuya inteligencia artificial)/g, empresa);
  // Con un modelo propio no hay otra empresa que nombrar.
  return proveedor === 'ollama' || ajustada.includes(empresa) ? ajustada : null;
}

const ENTIDADES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapar = (texto: string) => texto.replace(/[&<>"']/g, c => ENTIDADES[c]);

export function paginaPrivacidad(p: PoliticaPrivacidad, actualizada: Date): string {
  const secciones = p.texto.split(/\n\s*\n/).map(bloque => bloque.trim()).filter(Boolean).map(bloque => {
    const [titulo, ...resto] = bloque.split('\n');
    return resto.length ? `<h2>${escapar(titulo)}</h2><p>${resto.map(escapar).join('<br>')}</p>` : `<p>${escapar(titulo)}</p>`;
  }).join('\n');
  return `<!doctype html><html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Política de privacidad · ${escapar(p.nombre)}</title>
<style>:root{color-scheme:light dark}body{font:17px/1.6 system-ui,sans-serif;max-width:680px;margin:0 auto;padding:32px 20px 64px}h1{font-size:1.7rem;line-height:1.25}h2{font-size:1.1rem;margin:28px 0 4px}p{margin:0 0 12px;overflow-wrap:anywhere}footer{margin-top:36px;opacity:.7;font-size:.9rem}</style></head><body>
<h1>Política de privacidad de ${escapar(p.nombre)}</h1>
<h2>Responsable de tus datos</h2><p>${escapar(p.nombre)}<br>${escapar(p.direccion)}<br>Teléfono: ${escapar(p.telefono)}<br>Correo: ${escapar(p.correo)}</p>
${secciones}
<footer>Última actualización: ${actualizada.toLocaleDateString('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' })}</footer></body></html>`;
}
