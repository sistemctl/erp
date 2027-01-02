import { test } from 'node:test';
import assert = require('node:assert/strict');
import { grupoMotivo, lunesDe, resumir, type MensajeInforme } from '../services/chatbot-informe';

const m = (conversacionId: string, rol: MensajeInforme['rol'], hora: string, extra: Partial<MensajeInforme> = {}): MensajeInforme =>
  ({ conversacionId, rol, resultado: null, motivo: null, proveedor: null, costoUsd: 0, trazas: [], createdAt: new Date(`${hora}-05:00`), ...extra });
const busca = (consulta: string, resultado: Record<string, unknown>) => ({ proveedor: 'gemini', resultado: 'ok', costoUsd: '0.001', trazas: [{ herramienta: 'buscar_productos', args: { consulta }, resultado }] });
const HAY = { productos: [{ disponibilidad: 'agotado' }, { disponibilidad: 'disponible' }] }, AGOTADO = { productos: [{ disponibilidad: 'agotado' }] }, NADA = { productos: [] };
const HORARIO = { dias: [1, 2, 3, 4, 5, 6], abre: '08:30', cierra: '17:30', festivos: true };

test('la semana va de lunes a domingo', () => {
  assert.equal(lunesDe('2027-01-04'), '2027-01-04'); assert.equal(lunesDe('2027-01-03'), '2026-12-28'); assert.equal(lunesDe('2027-01-10'), '2027-01-04');
});

test('cuenta personas, no mensajes, y separa bot y asesor', () => {
  const r = resumir([
    m('a', 'cliente', '2027-01-04T10:00:00'), m('a', 'cliente', '2027-01-04T10:01:00'), m('a', 'bot', '2027-01-04T10:01:05', busca('control play 4', HAY)),
    m('b', 'cliente', '2027-01-04T23:30:00'), m('b', 'bot', '2027-01-04T23:30:05', { ...busca('Controles de PS4', AGOTADO), resultado: 'persona', motivo: 'El cliente quiere comprar' }), m('b', 'asesor', '2027-01-05T00:30:05'), m('b', 'asesor', '2027-01-05T09:00:00'),
    m('c', 'cliente', '2027-01-05T11:00:00'), m('c', 'bot', '2027-01-05T11:00:05', { ...busca('xbox series z', NADA) }), m('c', 'bot', '2027-01-05T11:01:00', { proveedor: 'gemini', resultado: 'error', motivo: 'Gemini: no respondió' }),
    m('d', 'cliente', '2027-01-05T12:00:00'), m('d', 'bot', '2027-01-05T12:00:05', { resultado: 'permiso' })
  ], '2027-01-04', HORARIO);
  assert.equal(r.personas, 4); assert.equal(r.soloBot, 1); assert.equal(r.conAsesor, 2); assert.equal(r.respuestas, 4); assert.ok(Math.abs(r.costoUsd - 0.003) < 1e-9);
  assert.equal(r.esperaMinutos, 60); assert.equal(r.fueraHorario, 1);
  assert.deepEqual(r.dias.map(d => d.personas), [2, 2, 0, 0, 0, 0, 0]); assert.equal(r.dias[6].fecha, '2027-01-10');
  assert.deepEqual(r.motivos, [{ motivo: 'Falla o límite de la IA', veces: 1 }, { motivo: 'Quiere comprar o negociar', veces: 1 }]);
  assert.deepEqual(r.buscados.find(b => b.texto === 'xbox series z'), { texto: 'xbox series z', personas: 1, estado: 'no_encontrado' });
  assert.ok(r.faltantes.every(b => b.estado !== 'disponible'));
});

test('une búsquedas iguales escritas distinto y distingue lo que solo tenía parecidos', () => {
  const r = resumir([m('a', 'bot', '2027-01-04T10:00:00', busca('control xbox', HAY)), m('b', 'bot', '2027-01-04T11:00:00', busca('Xbox controles', AGOTADO)), m('b', 'bot', '2027-01-04T11:05:00', busca('control xbox', AGOTADO)),
    m('c', 'bot', '2027-01-04T12:00:00', busca('spiderman ps5', { ...HAY, nota: 'Coincidencia parcial: aclara.' })), m('c', 'bot', '2027-01-04T12:00:00', busca('el la', HAY)), m('c', 'bot', '2027-01-04T12:00:00', busca('algo', { error: 'x' }))], '2027-01-04', null);
  assert.deepEqual(r.buscados.map(b => [b.texto, b.personas, b.estado]), [['control xbox', 2, 'agotado'], ['spiderman ps5', 1, 'parecido']]); assert.equal(r.fueraHorario, null); assert.equal(r.esperaMinutos, null);
});

test('agrupa los motivos que redacta la IA', () => {
  for (const [texto, grupo] of [['El cliente quiere comprar un control', 'Quiere comprar o negociar'], ['El cliente pidió un asesor', 'Pidió un asesor'], ['El cliente tiene un reclamo por garantía', 'Un reclamo o garantía'], ['El cliente envió un comprobante de pago: hay que verificarlo', 'Un pago por verificar'],
    ['El cliente envió una foto o una nota de voz y el bot solo lee mensajes escritos', 'Envió una foto, un audio o un archivo'], ['Se alcanzó el límite diario de respuestas', 'Falla o límite de la IA'], ['El cliente no aceptó el tratamiento de sus datos', 'No dio el permiso de datos'],
    ['Pregunta por la reparación de su consola', 'Una reparación'], ['No se encontró información del producto', 'El bot no tenía la información']]) assert.equal(grupoMotivo(texto), grupo, texto);
  assert.equal(grupoMotivo(null), 'Otro motivo');
});
