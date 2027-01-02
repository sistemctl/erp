const ESTADOS: Record<string, string> = {
  al_dia: 'Al día', abono_parcial: 'Abono parcial', en_proceso: 'En proceso', en_reparacion: 'En reparación', en_stock: 'En stock',
  diagnostico: 'Diagnóstico', listo: 'Listo para entregar', termino_fijo: 'Término fijo', obra_labor: 'Obra o labor', prestacion_servicios: 'Prestación de servicios',
  trade_in: 'Trade-In', sistecredito: 'Sistecrédito',
  CREATE: 'Creó', UPDATE: 'Modificó', DELETE: 'Eliminó', LOGIN: 'Ingresó', PRICE_OVERRIDE: 'Cambió un precio', EGRESO_CAJA: 'Retiró de caja'
};

/** Nombre legible de un estado, medio de pago o acción guardado en la base («al_dia» → «Al día»). Devuelve texto sin escapar. */
export function etiqueta(valor: string | null | undefined): string {
  const texto = String(valor ?? '');
  if (ESTADOS[texto]) return ESTADOS[texto];
  const limpio = texto.replace(/_/g, ' ');
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}
