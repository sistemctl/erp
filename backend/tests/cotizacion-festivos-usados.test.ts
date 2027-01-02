import { test } from 'node:test';
import assert = require('node:assert/strict');
import PDFDocument = require('pdfkit');
import { inflateSync } from 'zlib';
import { generarCotizacionPDF } from '../utils/cotizacion-pdf';
import { estadoAtencion, festivosEnPalabras, proximosFestivos, validarHorario } from '../utils/horario-atencion';
import { nombrePublico } from '../services/chatbot-herramientas';

async function textoPdf(estado: string): Promise<string> {
  const doc = new PDFDocument({ size: 'A4', margin: 0 }), partes: Buffer[] = [];
  const fin = new Promise(listo => doc.on('end', listo)); doc.on('data', d => partes.push(d));
  const datos = { id: 'x', numeroCotizacion: 'COT-000009', estado, createdAt: new Date('2027-01-03T02:00:00Z'), fechaVencimiento: new Date('2027-01-15T00:00:00Z'), items: [] };
  await generarCotizacionPDF(doc, datos as unknown as Parameters<typeof generarCotizacionPDF>[1], {}); doc.end(); await fin;
  const pdf = Buffer.concat(partes); let salida = '';
  for (let i = pdf.indexOf('stream\n'); i >= 0; i = pdf.indexOf('stream\n', i + 7)) {
    try { salida += inflateSync(pdf.subarray(i + 7)).toString('latin1'); } catch { /* imagen u otro objeto */ }
  }
  return [...salida.matchAll(/\[([^\]]*)\] TJ/g)].map(m => [...m[1].matchAll(/<([0-9a-f]+)>/g)].map(h => Buffer.from(h[1], 'hex').toString('latin1')).join('')).join('\n');
}
test('PDF de cotización: no muestra borrador y las fechas salen con el día correcto', async () => {
  const t = await textoPdf('borrador');
  assert.match(t, /COT-000009/); assert.doesNotMatch(t, /borrador|estado/i);
  assert.match(t, /02\/01\/2027/); assert.match(t, /15\/01\/2027/);
  assert.match(await textoPdf('aprobada'), /APROBADA/);
});

test('festivos elegidos: abren solo los marcados', () => {
  const ahora = new Date('2027-01-02T15:00:00Z'), H = { dias: [1, 2, 3, 4, 5, 6], abre: '08:30', cierra: '17:30', festivos: false };
  assert.deepEqual(proximosFestivos(ahora, 2), [{ fecha: '2027-01-11', nombre: 'Reyes Magos' }, { fecha: '2027-03-22', nombre: 'San José' }]);
  assert.equal(proximosFestivos(new Date('2027-12-20T15:00:00Z'), 2)[1].fecha, '2028-01-01');
  const lunes = new Date('2027-01-11T15:00:00Z'), con = validarHorario({ ...H, festivosAbiertos: ['2027-01-11'] });
  assert.ok(con); assert.equal(estadoAtencion(con, lunes).abierto, true); assert.equal(estadoAtencion(H, lunes).abierto, false);
  assert.match(festivosEnPalabras(con, ahora), /lunes 11 de enero \(Reyes Magos\)/); assert.match(festivosEnPalabras(H, ahora), /^Si preguntan/);
  for (const malo of [['2027-01-12'], ['hola'], 'x', [5]]) assert.equal(validarHorario({ ...H, festivosAbiertos: malo }), null);
  assert.deepEqual(validarHorario(H), H);
});

test('«- U» se muestra como usado', () => {
  assert.equal(nombrePublico('CONSOLA XBOX SERIES S - U'), 'CONSOLA XBOX SERIES S (usado)');
  assert.equal(nombrePublico('CD GTA -U '), 'CD GTA (usado)'); assert.equal(nombrePublico('CONTROL CUARTA GENERACION  U'), 'CONTROL CUARTA GENERACION (usado)');
  for (const n of ['NINTENDO WII U', 'CONSOLA XBOX SERIES S NUEVA', 'MENU']) assert.equal(nombrePublico(n), n);
});
