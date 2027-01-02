import test from 'node:test';
import assert from 'node:assert/strict';
import { diasDeMora } from '../utils/credito';
import { inicioDiaBogota } from '../utils/rango-bogota';

test('la mora se cuenta por día calendario de Colombia', () => {
  const hoy = inicioDiaBogota('2026-12-26');
  assert.equal(diasDeMora('2026-12-26T00:00:00-05:00', hoy), 0, 'vence hoy a primera hora');
  assert.equal(diasDeMora('2026-12-26T09:00:00-05:00', hoy), 0, 'vence hoy, ya pasada la hora de la venta');
  assert.equal(diasDeMora('2026-12-25T23:59:00-05:00', hoy), 1, 'venció ayer en la noche');
  assert.equal(diasDeMora('2026-12-25T00:30:00-05:00', hoy), 1, 'venció ayer de madrugada');
  assert.equal(diasDeMora('2026-11-26T14:00:00-05:00', hoy), 30);
  assert.equal(diasDeMora('2027-01-10T14:00:00-05:00', hoy), 0, 'aún no vence');
});
