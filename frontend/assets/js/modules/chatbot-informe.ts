import type { InformeBusqueda, InformeSemanal } from '../../../../shared/contracts.js';
import { apiRequired } from '../utils/api-required.js';
import { requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { escapeHtml } from '../utils/html.js';

const numero = (valor: number) => valor.toLocaleString('es-CO', { maximumFractionDigits: 0 });
const dinero = (valor: number) => `$ ${numero(valor)}`;
const PESOS_POR_DOLAR = 4000;
const fecha = (ymd: string, opciones: Intl.DateTimeFormatOptions) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-CO', { timeZone: 'UTC', ...opciones });
const mover = (ymd: string, dias: number) => { const f = new Date(`${ymd}T12:00:00Z`); f.setUTCDate(f.getUTCDate() + dias); return f.toISOString().slice(0, 10); };
const personas = (n: number) => `${numero(n)} ${n === 1 ? 'persona' : 'personas'}`;
function demora(minutos: number): string {
  if (minutos < 1) return 'menos de 1 min';
  if (minutos < 60) return `${numero(minutos)} min`;
  const horas = minutos / 60;
  return horas < 48 ? `${horas.toLocaleString('es-CO', { maximumFractionDigits: 1 })} h` : `${numero(horas / 24)} días`;
}
const ESTADOS: Record<InformeBusqueda['estado'], string> = {
  disponible: '<span class="badge bg-success-lt"><i class="ti ti-check" aria-hidden="true"></i> Disponible</span>',
  parecido: '<span class="badge bg-warning-lt"><i class="ti ti-arrows-shuffle" aria-hidden="true"></i> Solo parecidos</span>',
  agotado: '<span class="badge bg-warning-lt"><i class="ti ti-package-off" aria-hidden="true"></i> Agotado</span>',
  no_encontrado: '<span class="badge bg-danger-lt"><i class="ti ti-search-off" aria-hidden="true"></i> No está en el inventario</span>'
};

/** Pestaña Informe: la semana del bot en WhatsApp. */
export function montarInforme(panel: HTMLElement, signal: AbortSignal): { abrir(): void } {
  let semana = '', pedido = 0;
  panel.innerHTML = `<div class="ci-semana mb-3"><button type="button" class="btn btn-outline-secondary btn-icon" id="ci-antes" aria-label="Semana anterior"><i class="ti ti-chevron-left" aria-hidden="true"></i></button>
      <strong id="ci-titulo" aria-live="polite"></strong><button type="button" class="btn btn-outline-secondary btn-icon" id="ci-despues" aria-label="Semana siguiente" disabled><i class="ti ti-chevron-right" aria-hidden="true"></i></button></div><div id="ci-cuerpo"></div>`;
  const titulo = requireElement('ci-titulo', HTMLElement), cuerpo = requireElement('ci-cuerpo', HTMLElement);
  const antes = requireElement('ci-antes', HTMLButtonElement), despues = requireElement('ci-despues', HTMLButtonElement);

  const dato = (etiqueta: string, valor: string, nota: string) => `<div class="erp-stat-card ci-dato"><div class="erp-stat-card__label">${etiqueta}</div><div class="erp-stat-card__value">${valor}</div><div class="ci-nota">${nota}</div></div>`;
  /** Una sola medida: un color, y el número siempre escrito. */
  const barras = (filas: { nombre: string; valor: number; extra?: string }[]) => {
    const maximo = Math.max(1, ...filas.map(f => f.valor));
    return `<ul class="ci-barras">${filas.map(f => `<li><div class="ci-fila"><span class="ci-nombre">${escapeHtml(f.nombre)}</span>${f.extra ?? ''}<strong>${numero(f.valor)}</strong></div><div class="ci-pista" aria-hidden="true"><div class="ci-barra" style="width:${(f.valor / maximo * 100).toFixed(1)}%"></div></div></li>`).join('')}</ul>`;
  };
  const tarjeta = (nombre: string, ayuda: string, contenido: string) => `<div class="col-lg-6"><div class="card h-100"><div class="card-body"><h2 class="card-title mb-1">${nombre}</h2><p class="text-secondary small">${ayuda}</p>${contenido}</div></div></div>`;
  const vacio = (texto: string) => `<p class="text-secondary mb-0">${texto}</p>`;

  const pintar = (r: InformeSemanal) => {
    semana = r.desde; despues.disabled = r.enCurso;
    titulo.textContent = `${fecha(r.desde, { day: 'numeric', month: 'short' })} – ${fecha(r.hasta, { day: 'numeric', month: 'short', year: 'numeric' })}${r.enCurso ? ' (en curso)' : ''}`;
    const esperando = r.esperando ? `<div class="alert alert-warning"><i class="ti ti-clock me-1" aria-hidden="true"></i>${r.esperando === 1 ? 'Hoy hay 1 chat esperando' : `Hoy hay ${numero(r.esperando)} chats esperando`} a tu equipo. <a href="#/whatsapp">Ver chats</a></div>` : '';
    if (!r.personas) { cuerpo.innerHTML = `${esperando}<div class="card"><div class="card-body">${vacio('Nadie escribió por WhatsApp esta semana.')}</div></div>`; return; }
    const diferencia = r.personas - r.anterior.personas;
    const compara = r.enCurso ? `La semana anterior: ${numero(r.anterior.personas)}` : diferencia ? `${numero(Math.abs(diferencia))} ${diferencia > 0 ? 'más' : 'menos'} que la semana anterior` : 'Igual que la semana anterior';
    const porcentaje = (n: number) => `${numero(n / r.personas * 100)} % de quienes escribieron`;
    cuerpo.innerHTML = `${esperando}
      <div class="ci-datos mb-3">
        ${dato('Escribieron', numero(r.personas), `${personas(r.nuevas)} por primera vez. ${compara}`)}
        ${dato('Atendió solo el bot', numero(r.soloBot), porcentaje(r.soloBot))}
        ${dato('Pasaron a un asesor', numero(r.conAsesor), porcentaje(r.conAsesor))}
        ${dato('Tu equipo tardó', r.esperaMinutos === null ? '—' : demora(r.esperaMinutos), r.esperaMinutos === null ? 'Ningún asesor ha contestado' : 'Tiempo habitual en contestar')}
        ${dato('Escribieron con el local cerrado', r.fueraHorario === null ? '—' : numero(r.fueraHorario), r.fueraHorario === null ? 'Falta el horario en la pestaña Negocio' : porcentaje(r.fueraHorario))}
        ${dato('Compraron después', numero(r.compras.personas), r.compras.ventas ? `${dinero(r.compras.total)} en ${numero(r.compras.ventas)} ${r.compras.ventas === 1 ? 'venta' : 'ventas'}` : r.compras.reconocidos ? `De ${numero(r.compras.reconocidos)} que ya son clientes` : 'Ninguno está registrado con ese teléfono')}
      </div>
      <div class="row g-3">
        ${tarjeta('Lo piden y no lo tienes', 'Ideas para tu próximo pedido. Número de personas.', r.faltantes.length ? barras(r.faltantes.map(b => ({ nombre: b.texto, valor: b.personas, extra: ESTADOS[b.estado] }))) : vacio('Todo lo que pidieron estaba disponible.'))}
        ${tarjeta('Lo que más preguntan', 'Conviene que tengan foto, precio y descripción. Número de personas.', r.buscados.length ? barras(r.buscados.map(b => ({ nombre: b.texto, valor: b.personas, extra: ESTADOS[b.estado] }))) : vacio('Nadie preguntó por productos.'))}
        ${tarjeta('Por qué pasaron a un asesor', 'Si se repite una pregunta, agrégala en Negocio → Preguntas frecuentes. Número de veces.', r.motivos.length ? barras(r.motivos.map(m => ({ nombre: m.motivo, valor: m.veces }))) : vacio('El bot no pasó ningún chat.'))}
        ${tarjeta('Qué días escriben', 'Número de personas por día.', barras(r.dias.map(d => ({ nombre: fecha(d.fecha, { weekday: 'long', day: 'numeric' }), valor: d.personas }))))}
      </div>
      <p class="text-secondary small mt-3 mb-0">${numero(r.respuestas)} respuestas del bot, unos ${dinero(r.costoUsd * PESOS_POR_DOLAR)} en IA. «Compraron después» cuenta las ventas de los 7 días siguientes, solo si el cliente está registrado con el mismo teléfono con el que escribió.</p>`;
  };
  const cargar = async (cual: string) => {
    const mio = ++pedido; antes.disabled = despues.disabled = true;
    try {
      const r = await apiRequired<InformeSemanal>(`/chatbot/informe${cual ? `?semana=${cual}` : ''}`);
      if (signal.aborted || mio !== pedido) return;
      pintar(r);
    } catch (error) { if (!signal.aborted && mio === pedido) cuerpo.innerHTML = `<div class="alert alert-warning">${escapeHtml(errorMessage(error))}</div>`; }
    finally { if (mio === pedido) antes.disabled = false; }
  };
  antes.addEventListener('click', () => void cargar(semana ? mover(semana, -7) : ''), { signal });
  despues.addEventListener('click', () => void cargar(mover(semana, 7)), { signal });
  return { abrir() { void cargar(semana); } };
}
