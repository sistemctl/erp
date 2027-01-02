import type { ChatbotConfigDTO, ChatbotPregunta, ChatbotProveedor, ChatbotRespuesta } from '../../../../shared/contracts.js';
import { requireUsuario } from '../auth.js';
import { apiRequired } from '../utils/api-required.js';
import { eventElement, requireElement } from '../utils/dom.js';
import { errorMessage } from '../utils/errors.js';
import { escapeHtml } from '../utils/html.js';
import { erpHeader } from '../utils/module-shell.js';
import { showConfirm, showToast } from '../utils/toast.js';
import { montarInforme } from './chatbot-informe.js';
import { montarProductos } from './chatbot-productos.js';
import { montarWhatsapp } from './chatbot-whatsapp.js';

const DIAS = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']] as const;
/** Preguntas habituales en tiendas de videojuegos; las que queden sin respuesta no se guardan. */
const SUGERIDAS = ['¿Hacen envíos o domicilios? ¿Cuánto cuestan?', '¿Reciben consolas o juegos en parte de pago?', '¿Venden a crédito o permiten separar?', '¿Qué trae la consola al comprarla?', '¿Las consolas usadas tienen garantía?', '¿Cuánto cuesta la revisión y cuánto se demora?', '¿Instalan juegos? ¿Qué precio tiene?'];
const NOMBRES: Record<ChatbotProveedor, string> = { gemini: 'Gemini', openai: 'ChatGPT', deepseek: 'DeepSeek', ollama: 'Ollama (local)' };
const PROVEEDORES: ChatbotProveedor[] = ['gemini', 'openai', 'deepseek', 'ollama'];
const AVISO_DEEPSEEK = 'DeepSeek guarda los datos en China y puede usarlos para entrenar sus modelos. El sistema oculta teléfonos, documentos y correos, pero el resto de lo que escriba el cliente sí se envía. ¿Confirma que conoce este aviso?';
const HERRAMIENTAS: Record<string, string> = {
  buscar_productos: 'Buscó productos', enviar_foto: 'Envió fotos', estado_reparacion: 'Consultó una reparación', info_negocio: 'Leyó los datos del negocio', pasar_a_persona: 'Pasó a un asesor'
};
/** Costos medidos con preguntas reales; dólar a $ 4.000. */
const DETALLE_MODELO: Record<string, string> = {
  'gemini-3.5-flash-lite': 'Recomendado. Rápido y económico: unos 4 pesos colombianos por respuesta.',
  'gemini-3.8-flash': 'Más elaborado, pero tarda más: unos 20 pesos colombianos por respuesta. Si está saturado, responde Flash-Lite.'
};
const usd = (valor: number) => `US$ ${valor.toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: valor < 0.1 ? 5 : 2 })}`;
/** Texto seguro con enlaces http(s) activos. */
const textoMensaje = (texto: string) => escapeHtml(texto).replace(/https?:\/\/[^\s<]+/g, url => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);

let limpiar: (() => void) | null = null;

export async function initChatbot(container: HTMLElement): Promise<void> {
  destroyChatbot();
  const usuario = requireUsuario();
  if (!['admin', 'superadmin'].includes(usuario.rol)) {
    container.innerHTML = '<div class="container-xl erp-module py-5"><div class="alert alert-danger">No tienes permisos para administrar el chatbot.</div></div>';
    return;
  }
  const eventos = new AbortController();
  const opciones = { signal: eventos.signal };
  limpiar = () => eventos.abort();

  let config: ChatbotConfigDTO;
  try {
    config = await apiRequired<ChatbotConfigDTO>('/chatbot/config');
  } catch (error) {
    container.innerHTML = `<div class="container-xl erp-module py-5"><div class="alert alert-warning">No se pudo abrir el chatbot. ${escapeHtml(errorMessage(error))}</div></div>`;
    return;
  }
  if (eventos.signal.aborted) return;
  let preguntas: ChatbotPregunta[] = [];
  let conversacionId: string | null = null;
  let ocupado = false;
  let turno = 0;

  const area = (id: string, etiqueta: string, ayuda: string, filas: number, maximo: number) => `
    <div class="mb-3"><label class="form-label" for="${id}">${etiqueta}</label>
      <textarea id="${id}" class="form-control" rows="${filas}" maxlength="${maximo}" placeholder="${ayuda}"></textarea></div>`;

  container.innerHTML = `
    <div class="container-xl erp-module chatbot-module">
      ${erpHeader({ title: 'Chatbot', subtitle: 'Respuestas automáticas para tus clientes' })}
      <ul class="nav nav-tabs mb-3" data-bs-toggle="tabs" role="tablist">
        <li class="nav-item" role="presentation"><a href="#tab-chatbot-simulador" class="nav-link active" data-bs-toggle="tab" role="tab" aria-selected="true"><i class="ti ti-messages me-1" aria-hidden="true"></i>Simulador</a></li>
        <li class="nav-item" role="presentation"><a href="#tab-chatbot-informe" class="nav-link" data-bs-toggle="tab" role="tab" aria-selected="false" tabindex="-1"><i class="ti ti-chart-bar me-1" aria-hidden="true"></i>Informe</a></li>
        <li class="nav-item" role="presentation"><a href="#tab-chatbot-ajustes" class="nav-link" data-bs-toggle="tab" role="tab" aria-selected="false" tabindex="-1"><i class="ti ti-building-store me-1" aria-hidden="true"></i>Negocio</a></li>
        <li class="nav-item" role="presentation"><a href="#tab-chatbot-productos" class="nav-link" data-bs-toggle="tab" role="tab" aria-selected="false" tabindex="-1"><i class="ti ti-package me-1" aria-hidden="true"></i>Productos</a></li>
        <li class="nav-item" role="presentation"><a href="#tab-chatbot-ia" class="nav-link" data-bs-toggle="tab" role="tab" aria-selected="false" tabindex="-1"><i class="ti ti-cpu me-1" aria-hidden="true"></i>IA</a></li>
        <li class="nav-item" role="presentation"><a href="#tab-chatbot-whatsapp" class="nav-link" data-bs-toggle="tab" role="tab" aria-selected="false" tabindex="-1"><i class="ti ti-brand-whatsapp me-1" aria-hidden="true"></i>WhatsApp</a></li>
      </ul>
      <div class="tab-content">
        <div class="tab-pane active show" id="tab-chatbot-simulador" role="tabpanel">
          <div class="row g-3">
            <div class="col-lg-7"><div class="card chatbot-card">
              <div class="card-header d-flex flex-wrap gap-2 align-items-center">
                <label class="form-label mb-0" for="chatbot-proveedor-prueba">Probar con</label>
                <select id="chatbot-proveedor-prueba" class="form-select w-auto"></select>
                <button type="button" id="chatbot-nueva" class="btn btn-outline-secondary ms-auto"><i class="ti ti-plus me-1" aria-hidden="true"></i>Nueva conversación</button>
              </div>
              <div id="chatbot-aviso" class="alert alert-warning m-3 mb-0" hidden></div>
              <div id="chatbot-mensajes" class="chatbot-mensajes" role="log" aria-live="polite" aria-label="Conversación de prueba"></div>
              <form id="chatbot-form" class="card-footer d-flex gap-2">
                <input type="text" id="chatbot-texto" class="form-control" maxlength="${config.maxCaracteres}" placeholder="Escribe como si fueras un cliente…" aria-label="Mensaje del cliente" autocomplete="off">
                <button type="submit" id="chatbot-enviar" class="btn btn-primary"><i class="ti ti-send me-1" aria-hidden="true"></i>Enviar</button>
              </form>
            </div></div>
            <div class="col-lg-5"><div class="card"><div class="card-header"><h2 class="card-title">Cómo respondió</h2></div>
              <div id="chatbot-detalle" class="card-body text-secondary">Envía un mensaje para ver qué datos consultó la IA, cuánto tardó y cuánto costó.</div></div></div>
          </div>
        </div>
        <div class="tab-pane" id="tab-chatbot-ajustes" role="tabpanel">
          <form id="chatbot-ajustes"><div class="row g-3">
            <div class="col-lg-6"><div class="card"><div class="card-header"><h2 class="card-title">Lo que el bot puede contar</h2></div><div class="card-body">
              ${area('chatbot-horario', 'Horario de atención', 'Lunes a viernes de 8 a. m. a 6 p. m.…', 2, 1000)}
              <fieldset class="mb-3" id="chatbot-atencion"><label class="form-check form-switch"><input type="checkbox" id="chatbot-atencion-usar" class="form-check-input"><span class="form-check-label">Avisar al cliente si estamos cerrados</span></label>
                <div id="chatbot-atencion-datos"><div class="wa-horario mb-2">${DIAS.map(([n, nombre]) => `<label class="form-check mb-0"><input type="checkbox" class="form-check-input" data-dia="${n}"><span class="form-check-label">${nombre}</span></label>`).join('')}</div>
                <div class="wa-horario"><label>Abre <input type="time" id="chatbot-abre" class="form-control d-inline-block w-auto"></label><label>Cierra <input type="time" id="chatbot-cierra" class="form-control d-inline-block w-auto"></label>
                <label class="form-check mb-0"><input type="checkbox" id="chatbot-festivos" class="form-check-input"><span class="form-check-label">Abrimos todos los festivos</span></label></div>
                <div id="chatbot-festivos-lista" class="mt-2"><div class="form-label mb-1">Festivos que abrimos</div><div class="wa-horario" id="chatbot-festivos-fechas"></div></div></div>
                <div class="form-hint">Al pasar un chat al equipo, el bot dice cuándo le responderán. Los avisos a tus dispositivos solo suenan en este horario.</div></fieldset>
              ${area('chatbot-direccion', 'Dirección y cómo llegar', 'Dirección de cada sede', 2, 500)}
              ${area('chatbot-garantia', 'Garantía', 'Tiempos y condiciones por tipo de producto o servicio', 4, 3000)}
              ${area('chatbot-medios', 'Medios de pago', 'Efectivo, Nequi, tarjeta…', 2, 1000)}
              ${area('chatbot-bienvenida', 'Mensaje de bienvenida', 'Se agrega a la primera respuesta (opcional)', 2, 500)}
            </div></div></div>
            <div class="col-lg-6"><div class="card mb-3"><div class="card-header"><h2 class="card-title">Preguntas frecuentes</h2>
                <button type="button" id="chatbot-sugerir" class="btn btn-sm btn-ghost-primary ms-auto me-2">Ver sugeridas</button>
                <button type="button" id="chatbot-agregar" class="btn btn-sm btn-outline-primary"><i class="ti ti-plus me-1" aria-hidden="true"></i>Agregar</button></div>
              <div id="chatbot-preguntas" class="card-body"></div></div>
              <div class="card mb-3"><div class="card-header"><h2 class="card-title">Cómo habla</h2></div><div class="card-body">
                <div class="mb-3"><label class="form-label" for="chatbot-estilo">Forma de hablar</label>
                  <select id="chatbot-estilo" class="form-select"><option value="neutral">Neutral</option><option value="costeno">Costeño suave</option><option value="costeno_marcado">Costeño marcado</option></select>
                  <div class="form-hint">En reclamos y garantías el bot habla con calma y sin expresiones.</div></div>
                ${area('chatbot-expresiones', 'Expresiones propias', 'Usa «a la orden». No digas «mi amor». (Opcional)', 2, 500)}
              </div></div>
              <div class="card"><div class="card-header"><h2 class="card-title">Control</h2></div><div class="card-body">
                <div><label class="form-label" for="chatbot-limite">Máximo de respuestas con IA al día</label>
                  <input type="number" id="chatbot-limite" class="form-control" min="0" max="10000" step="1" inputmode="numeric">
                  <div class="form-hint">Al llegar al límite, el bot pasa las conversaciones a un asesor.</div></div>
                <div class="mt-3"><label class="form-label" for="chatbot-retomar">Si un asesor no contesta, el bot vuelve a atender después de</label>
                  <select id="chatbot-retomar" class="form-select"><option value="15">15 minutos</option><option value="30">30 minutos</option><option value="60">1 hora</option><option value="120">2 horas</option><option value="240">4 horas</option><option value="480">8 horas</option><option value="1440">1 día</option></select>
                  <div class="form-hint">Cuenta desde el último mensaje del equipo o del bot. El chat sigue marcado como pendiente para tu equipo.</div></div>
              </div></div></div>
          </div><div class="mt-3 text-end"><button type="submit" class="btn btn-primary">Guardar cambios</button></div></form>
        </div>
        <div class="tab-pane" id="tab-chatbot-informe" role="tabpanel"><div id="chatbot-informe"></div></div>
        <div class="tab-pane" id="tab-chatbot-productos" role="tabpanel"><div id="chatbot-productos"></div></div>
        <div class="tab-pane" id="tab-chatbot-ia" role="tabpanel"><div id="chatbot-ia"></div></div>
        <div class="tab-pane" id="tab-chatbot-whatsapp" role="tabpanel"><div id="chatbot-whatsapp"></div></div>
      </div>
    </div>`;

  const mensajes = requireElement('chatbot-mensajes', HTMLElement);
  const texto = requireElement('chatbot-texto', HTMLInputElement);
  const enviar = requireElement('chatbot-enviar', HTMLButtonElement);
  const selector = requireElement('chatbot-proveedor-prueba', HTMLSelectElement);
  const detalle = requireElement('chatbot-detalle', HTMLElement);
  const aviso = requireElement('chatbot-aviso', HTMLElement);
  const panelIA = requireElement('chatbot-ia', HTMLElement);
  const listaPreguntas = requireElement('chatbot-preguntas', HTMLElement);
  const campos = {
    horario: requireElement('chatbot-horario', HTMLTextAreaElement), direccion: requireElement('chatbot-direccion', HTMLTextAreaElement),
    garantia: requireElement('chatbot-garantia', HTMLTextAreaElement), mediosPago: requireElement('chatbot-medios', HTMLTextAreaElement),
    bienvenida: requireElement('chatbot-bienvenida', HTMLTextAreaElement), expresiones: requireElement('chatbot-expresiones', HTMLTextAreaElement)
  };
  const limite = requireElement('chatbot-limite', HTMLInputElement), retomar = requireElement('chatbot-retomar', HTMLSelectElement);
  const estilo = requireElement('chatbot-estilo', HTMLSelectElement);

  // ── Simulador ──
  const disponible = (p: ChatbotProveedor) => config.claves[p] === 'guardada' && (p !== 'deepseek' || config.deepseekAceptado);
  const pintarSelector = () => {
    const elegido = PROVEEDORES.find(p => p === selector.value && disponible(p)) ?? (disponible(config.proveedor) ? config.proveedor : PROVEEDORES.find(disponible));
    selector.innerHTML = PROVEEDORES.map(p => `<option value="${p}" ${disponible(p) ? '' : 'disabled'} ${p === elegido ? 'selected' : ''}>${NOMBRES[p]}${p === config.proveedor ? ' (activa)' : ''}${disponible(p) ? '' : ' — sin configurar'}</option>`).join('');
    aviso.hidden = !!elegido;
    aviso.textContent = config.puedeEditarIA ? 'Para probar, configura una IA en la pestaña IA.' : 'Falta configurar la IA. Pídele a un superadministrador que guarde la clave.';
    texto.disabled = enviar.disabled = !elegido || ocupado;
  };
  const agregar = (rol: 'cliente' | 'bot' | 'nota', contenido: string) => {
    mensajes.querySelector('.chatbot-vacio')?.remove();
    const burbuja = document.createElement('div');
    burbuja.className = `chatbot-msj chatbot-msj--${rol}`;
    burbuja.innerHTML = rol === 'bot' ? textoMensaje(contenido) : escapeHtml(contenido);
    mensajes.append(burbuja);
    mensajes.scrollTop = mensajes.scrollHeight;
    return burbuja;
  };
  const nueva = () => {
    turno++; conversacionId = null; ocupado = false;
    mensajes.innerHTML = '<div class="chatbot-vacio text-secondary">Prueba, por ejemplo: «¿Tienes controles de PS4?», «¿Cómo va mi reparación?» o «¿A qué hora abren?»</div>';
    pintarSelector();
  };
  const pintarDetalle = (r: ChatbotRespuesta) => {
    const estado = r.resultado === 'ok' ? '<span class="badge bg-success-lt">Respondió la IA</span>' : r.resultado === 'persona' ? '<span class="badge bg-warning-lt">Pasó a un asesor</span>' : '<span class="badge bg-danger-lt">Falló la IA</span>';
    detalle.innerHTML = `<div class="mb-2">${estado}</div>${r.motivo ? `<p class="text-body">${escapeHtml(r.motivo)}</p>` : ''}
      <dl class="row mb-2"><dt class="col-5">IA</dt><dd class="col-7">${NOMBRES[r.proveedor]}</dd><dt class="col-5">Tiempo</dt><dd class="col-7">${(r.duracionMs / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} s</dd>
        <dt class="col-5">Costo estimado</dt><dd class="col-7">${usd(r.costoUsd)}</dd><dt class="col-5">Tokens</dt><dd class="col-7">${(r.tokensEntrada + r.tokensSalida).toLocaleString('es-CO')}</dd></dl>
      ${r.trazas.map(t => `<details class="chatbot-traza"><summary>${escapeHtml(HERRAMIENTAS[t.herramienta] ?? t.herramienta)}</summary><pre>${escapeHtml(JSON.stringify({ consulta: t.args, respuesta: t.resultado }, null, 2))}</pre></details>`).join('') || '<p class="mb-0">No consultó datos del sistema.</p>'}`;
  };

  requireElement('chatbot-form', HTMLFormElement).addEventListener('submit', async event => {
    event.preventDefault();
    const mensaje = texto.value.trim();
    if (!mensaje || ocupado) return;
    const actual = turno;
    ocupado = true; texto.value = ''; pintarSelector();
    agregar('cliente', mensaje);
    const espera = agregar('nota', 'Escribiendo…');
    try {
      const r = await apiRequired<ChatbotRespuesta>('/chatbot/simulador', { method: 'POST', body: JSON.stringify({ mensaje, conversacionId, proveedor: selector.value }) });
      if (eventos.signal.aborted || actual !== turno) return;
      conversacionId = r.conversacionId;
      espera.remove(); agregar('bot', r.texto); pintarDetalle(r);
      for (const foto of r.fotos) {
        const burbuja = agregar('bot', foto.texto.replaceAll('*', '')), imagen = Object.assign(new Image(), { src: foto.url, alt: 'Foto del producto' });
        imagen.addEventListener('load', () => { mensajes.scrollTop = mensajes.scrollHeight; }, opciones);
        burbuja.classList.add('chatbot-msj--foto'); burbuja.prepend(imagen);
      }
      if (r.resultado !== 'ok') agregar('nota', 'La conversación quedó en manos de un asesor. Inicia una nueva para seguir probando.');
    } catch (error) {
      if (eventos.signal.aborted || actual !== turno) return;
      espera.remove(); agregar('nota', errorMessage(error)); texto.value = mensaje;
    } finally {
      if (!eventos.signal.aborted && actual === turno) { ocupado = false; pintarSelector(); texto.focus(); }
    }
  }, opciones);
  requireElement('chatbot-nueva', HTMLButtonElement).addEventListener('click', () => { nueva(); texto.focus(); }, opciones);

  // ── Negocio ──
  const leerPreguntas = (): ChatbotPregunta[] => [...listaPreguntas.querySelectorAll<HTMLElement>('.chatbot-pregunta')].map(fila => ({
    pregunta: fila.querySelector('input')?.value.trim() ?? '', respuesta: fila.querySelector('textarea')?.value.trim() ?? ''
  }));
  const pintarPreguntas = () => {
    listaPreguntas.innerHTML = preguntas.length ? preguntas.map((p, i) => `<div class="chatbot-pregunta">
      <div class="d-flex gap-2 mb-2"><input type="text" class="form-control" maxlength="300" value="${escapeHtml(p.pregunta)}" placeholder="¿Hacen domicilios?" aria-label="Pregunta ${i + 1}">
        <button type="button" class="btn btn-icon btn-ghost-danger" data-quitar="${i}" aria-label="Quitar pregunta ${i + 1}"><i class="ti ti-trash" aria-hidden="true"></i></button></div>
      <textarea class="form-control" rows="2" maxlength="1000" placeholder="Respuesta" aria-label="Respuesta ${i + 1}">${escapeHtml(p.respuesta)}</textarea></div>`).join('')
      : '<p class="text-secondary mb-0">Agrega las preguntas que más te hacen y su respuesta.</p>';
  };
  const atencion = {
    usar: requireElement('chatbot-atencion-usar', HTMLInputElement), datos: requireElement('chatbot-atencion-datos', HTMLElement), festivos: requireElement('chatbot-festivos', HTMLInputElement), lista: requireElement('chatbot-festivos-lista', HTMLElement), fechas: requireElement('chatbot-festivos-fechas', HTMLElement),
    abre: requireElement('chatbot-abre', HTMLInputElement), cierra: requireElement('chatbot-cierra', HTMLInputElement), dias: [...container.querySelectorAll<HTMLInputElement>('[data-dia]')]
  };
  const pintarAtencion = () => {
    const h = config.horarioAtencion;
    atencion.usar.checked = !!h; atencion.datos.hidden = !h; atencion.festivos.checked = h?.festivos ?? false; atencion.lista.hidden = atencion.festivos.checked;
    atencion.fechas.innerHTML = config.proximosFestivos.map(f => `<label class="form-check mb-0"><input type="checkbox" class="form-check-input" data-festivo="${f.fecha}" ${h?.festivosAbiertos?.includes(f.fecha) ? 'checked' : ''}><span class="form-check-label">${new Date(`${f.fecha}T00:00:00Z`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })} <small class="text-secondary">${escapeHtml(f.nombre)}</small></span></label>`).join('');
    atencion.abre.value = h?.abre ?? '08:30'; atencion.cierra.value = h?.cierra ?? '17:30';
    for (const dia of atencion.dias) dia.checked = (h?.dias ?? [1, 2, 3, 4, 5, 6]).includes(Number(dia.dataset.dia));
  };
  const leerAtencion = () => !atencion.usar.checked ? null
    : { dias: atencion.dias.filter(d => d.checked).map(d => Number(d.dataset.dia)), abre: atencion.abre.value, cierra: atencion.cierra.value, festivos: atencion.festivos.checked, festivosAbiertos: [...atencion.fechas.querySelectorAll<HTMLInputElement>('input:checked')].map(f => f.dataset.festivo ?? '') };
  atencion.festivos.addEventListener('change', () => { atencion.lista.hidden = atencion.festivos.checked; }, opciones);
  atencion.usar.addEventListener('change', () => { atencion.datos.hidden = !atencion.usar.checked; }, opciones);

  const pintarAjustes = () => {
    pintarAtencion();
    for (const clave of Object.keys(campos) as (keyof typeof campos)[]) campos[clave].value = config[clave];
    limite.value = String(config.limiteDiario); retomar.value = String(config.retomarMinutos);
    estilo.value = config.estiloHabla;
    preguntas = config.preguntas.map(p => ({ ...p })); pintarPreguntas();
  };
  requireElement('chatbot-sugerir', HTMLButtonElement).addEventListener('click', () => {
    const actuales = leerPreguntas(), faltan = SUGERIDAS.filter(s => !actuales.some(p => p.pregunta === s));
    if (!faltan.length) { showToast('Ya están todas', 'Escribe las respuestas y guarda los cambios.'); return; }
    preguntas = [...actuales.filter(p => p.pregunta || p.respuesta), ...faltan.map(pregunta => ({ pregunta, respuesta: '' }))]; pintarPreguntas();
  }, opciones);
  requireElement('chatbot-agregar', HTMLButtonElement).addEventListener('click', () => {
    preguntas = [...leerPreguntas(), { pregunta: '', respuesta: '' }]; pintarPreguntas();
    listaPreguntas.querySelector<HTMLInputElement>('.chatbot-pregunta:last-child input')?.focus();
  }, opciones);
  listaPreguntas.addEventListener('click', event => {
    const boton = eventElement(event).closest<HTMLElement>('[data-quitar]');
    if (!boton) return;
    preguntas = leerPreguntas().filter((_, i) => i !== Number(boton.dataset.quitar)); pintarPreguntas();
  }, opciones);
  requireElement('chatbot-ajustes', HTMLFormElement).addEventListener('submit', async event => {
    event.preventDefault();
    try {
      config = await apiRequired<ChatbotConfigDTO>('/chatbot/config', { method: 'PUT', body: JSON.stringify({
        ...Object.fromEntries(Object.entries(campos).map(([clave, campo]) => [clave, campo.value])),
        preguntas: leerPreguntas().filter(p => p.respuesta || (p.pregunta && !SUGERIDAS.includes(p.pregunta))), horarioAtencion: leerAtencion(), limiteDiario: Number(limite.value), ...(retomar.value ? { retomarMinutos: Number(retomar.value) } : {}), estiloHabla: estilo.value
      }) });
      if (eventos.signal.aborted) return;
      pintarAjustes(); showToast('Guardado', 'El bot usará estos datos desde la próxima respuesta.');
    } catch (error) { showToast('No se guardó', errorMessage(error), 'error'); }
  }, opciones);

  // ── IA ──
  const pintarIA = () => {
    const editable = config.puedeEditarIA;
    const datos: Record<ChatbotProveedor, { detalle: string; enlace: string }> = {
      gemini: { detalle: 'Con facturación activa, Google no usa los chats para mejorar sus productos; en el plan gratuito sí puede.', enlace: 'https://aistudio.google.com' },
      openai: { detalle: 'De OpenAI. Económico: unos 2 pesos colombianos por respuesta (estimado). No usa los chats para entrenar. La suscripción de ChatGPT no sirve aquí: se recarga saldo aparte.', enlace: 'https://platform.openai.com/api-keys' },
      deepseek: { detalle: 'Unos US$ 1,20 por cada 1.000 respuestas. Guarda los datos en China y puede usarlos para entrenar sus modelos.', enlace: 'https://platform.deepseek.com' },
      ollama: { detalle: 'Un modelo que corre en tu propio equipo: no cobra por respuesta ni envía los chats a otra empresa. Sin tarjeta gráfica tarda cerca de un minuto por respuesta y se equivoca más. No lee notas de voz.', enlace: 'https://ollama.com/search?c=tools' }
    };
    panelIA.innerHTML = `
      <p class="text-secondary">Hoy: ${config.uso.hoy.toLocaleString('es-CO')} de ${config.limiteDiario.toLocaleString('es-CO')} respuestas · Este mes: ${config.uso.mes.toLocaleString('es-CO')} respuestas, ${usd(config.uso.costoMesUsd)} (estimado)</p>
      ${editable ? '' : '<div class="alert alert-info">Solo un superadministrador puede cambiar la IA o las claves.</div>'}
      <div class="card mb-3"><div class="card-body"><label class="form-check form-switch mb-1"><input type="checkbox" id="chatbot-leer-archivos" class="form-check-input" ${config.leerArchivos ? 'checked' : ''}><span class="form-check-label">Leer fotos y notas de voz de los clientes</span></label>
        <div class="form-hint">${config.leerArchivos ? 'Encendido: el bot las entiende y responde. Cada una tiene un costo adicional.' : 'Apagado: el bot solo lee mensajes escritos. Si llega una foto o un audio, pasa el chat al equipo sin gastar.'}</div></div></div>
      <div class="row g-3">${PROVEEDORES.map(p => {
        const clave = config.claves[p], esActiva = config.proveedor === p;
        const estado = p === 'ollama' ? (clave === 'guardada' ? '<span class="badge bg-success-lt">Configurado</span>' : '<span class="badge bg-secondary-lt">Sin configurar</span>') : clave === 'guardada' ? '<span class="badge bg-success-lt">Clave guardada</span>' : clave === 'ilegible' ? '<span class="badge bg-danger-lt">Hay que escribir la clave de nuevo</span>' : '<span class="badge bg-secondary-lt">Sin clave</span>';
        return `<div class="col-lg-6"><div class="card chatbot-ia${esActiva ? ' is-activa' : ''}"><div class="card-header"><h2 class="card-title">${NOMBRES[p]}</h2><div class="ms-auto d-flex gap-2">${esActiva ? '<span class="badge bg-primary-lt">Activa</span>' : ''}${estado}</div></div>
          <div class="card-body"><p>${datos[p].detalle}</p>${p === 'gemini' ? `<div class="mb-3"><label class="form-label" for="chatbot-modelo">Modelo</label>
            <select id="chatbot-modelo" class="form-select" ${editable ? '' : 'disabled'}>${config.modelosGemini.map(m => `<option value="${escapeHtml(m.id)}" ${m.id === config.modelos.gemini ? 'selected' : ''}>${escapeHtml(m.nombre)}</option>`).join('')}</select>
            <div class="form-hint">${escapeHtml(DETALLE_MODELO[config.modelos.gemini] ?? '')}</div></div>` : ''}
          <p class="text-secondary small">${p === 'gemini' || p === 'ollama' ? '' : `Modelo: ${escapeHtml(config.modelos[p])} · `}<a href="${datos[p].enlace}" target="_blank" rel="noopener noreferrer">${p === 'ollama' ? 'Ver modelos disponibles' : 'Obtener la clave'}</a></p>
          ${editable ? `${p === 'ollama' ? `<form data-ollama class="mb-3"><label class="form-label" for="ollama-url">Dirección del equipo</label>
            <input id="ollama-url" class="form-control mb-2" maxlength="200" autocomplete="off" spellcheck="false" placeholder="http://192.168.1.50:11434" value="${escapeHtml(config.ollamaUrl)}" required>
            <label class="form-label" for="ollama-modelo">Modelo</label>
            <div class="d-flex gap-2"><input id="ollama-modelo" class="form-control" maxlength="100" list="ollama-lista" autocomplete="off" spellcheck="false" placeholder="qwen3.5:2b" value="${escapeHtml(config.modelos.ollama)}" required><datalist id="ollama-lista"></datalist>
              <button type="button" class="btn btn-outline-secondary" data-buscar-ollama>Buscar</button><button type="submit" class="btn btn-outline-primary">Guardar</button></div>
            <div class="form-hint" id="ollama-ayuda">«Buscar» muestra los modelos instalados en ese equipo.</div></form>` : `<form data-clave="${p}" class="d-flex gap-2 mb-3"><input type="password" class="form-control" maxlength="300" autocomplete="off" spellcheck="false" aria-label="Clave de ${NOMBRES[p]}" placeholder="${clave === 'guardada' ? 'Pegar una clave nueva para reemplazarla' : 'Pegar la clave de API'}"><button type="submit" class="btn btn-outline-primary">Guardar</button></form>`}
            <div class="btn-list"><button type="button" class="btn btn-primary" data-activar="${p}" ${esActiva ? 'disabled' : ''}>${esActiva ? 'En uso' : `Usar ${NOMBRES[p]}`}</button>
              ${p === 'deepseek' && !config.deepseekAceptado ? '<button type="button" class="btn btn-outline-secondary" data-aceptar>Permitir en el simulador</button>' : ''}
              <button type="button" class="btn btn-outline-secondary" data-probar="${p}" ${clave === 'guardada' ? '' : 'disabled'}>Probar conexión</button>
              ${clave === 'sin_clave' || p === 'ollama' ? '' : `<button type="button" class="btn btn-ghost-danger" data-borrar="${p}">Borrar clave</button>`}</div>` : ''}
          </div></div></div>`;
      }).join('')}</div>`;
  };
  const guardarIA = async (ruta: string, method: string, cuerpo: unknown, mensaje: string) => {
    try {
      config = await apiRequired<ChatbotConfigDTO>(ruta, { method, ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }) });
      if (eventos.signal.aborted) return;
      pintarIA();
      if (ruta === '/chatbot/proveedor') { selector.value = config.proveedor; whatsapp.pintar(); }
      pintarSelector(); showToast('Listo', mensaje);
    } catch (error) { if (!eventos.signal.aborted) pintarIA(); showToast('No se pudo completar', errorMessage(error), 'error'); }
  };
  panelIA.addEventListener('submit', event => {
    event.preventDefault();
    if (eventElement(event).closest('[data-ollama]')) {
      void guardarIA('/chatbot/ollama', 'PUT', { url: requireElement('ollama-url', HTMLInputElement).value, modelo: requireElement('ollama-modelo', HTMLInputElement).value }, 'Ollama quedó guardado. Usa «Probar conexión» para comprobarlo.');
      return;
    }
    const form = eventElement(event).closest<HTMLFormElement>('[data-clave]');
    const campo = form?.querySelector('input');
    if (!form || !campo?.value.trim()) return;
    const clave = campo.value.trim(); campo.value = '';
    void guardarIA(`/chatbot/claves/${form.dataset.clave}`, 'PUT', { clave }, 'La clave quedó guardada y cifrada. Usa «Probar conexión» para comprobarla.');
  }, opciones);
  panelIA.addEventListener('change', event => {
    const leer = eventElement(event).closest<HTMLInputElement>('#chatbot-leer-archivos');
    if (leer) {
      leer.disabled = true;
      void guardarIA('/chatbot/config', 'PUT', { leerArchivos: leer.checked }, leer.checked ? 'El bot ya lee fotos y notas de voz.' : 'El bot ahora solo lee mensajes escritos.');
      return;
    }
    const lista = eventElement(event).closest<HTMLSelectElement>('#chatbot-modelo');
    if (!lista) return;
    lista.disabled = true;
    void guardarIA('/chatbot/modelo', 'PUT', { modelo: lista.value }, `El bot ahora usa ${lista.selectedOptions[0]?.textContent ?? 'el modelo elegido'}.`);
  }, opciones);
  panelIA.addEventListener('click', async event => {
    const boton = eventElement(event).closest<HTMLButtonElement>('button[data-activar], button[data-probar], button[data-borrar], button[data-aceptar], button[data-buscar-ollama]');
    if (!boton) return;
    const { activar, probar, borrar } = boton.dataset;
    if ('buscarOllama' in boton.dataset) {
      const ayuda = requireElement('ollama-ayuda', HTMLElement), campo = requireElement('ollama-modelo', HTMLInputElement);
      boton.disabled = true; ayuda.textContent = 'Buscando…';
      try {
        const r = await apiRequired<{ ok: boolean; modelos: string[]; mensaje?: string }>('/chatbot/ollama/modelos', { method: 'POST', body: JSON.stringify({ url: requireElement('ollama-url', HTMLInputElement).value }) });
        requireElement('ollama-lista', HTMLDataListElement).innerHTML = r.modelos.map(m => `<option value="${escapeHtml(m)}"></option>`).join('');
        if (!campo.value && r.modelos[0]) campo.value = r.modelos[0];
        ayuda.textContent = !r.ok ? r.mensaje ?? 'No se encontró Ollama.' : r.modelos.length ? `Instalados: ${r.modelos.join(', ')}` : 'Ollama respondió, pero no tiene modelos instalados.';
      } catch (error) { ayuda.textContent = errorMessage(error); } finally { boton.disabled = false; }
      return;
    }
    if (activar) {
      const requiereAviso = activar === 'deepseek' && !config.deepseekAceptado;
      if (requiereAviso && !await showConfirm('Aviso de privacidad', AVISO_DEEPSEEK)) return;
      const empresa = activar === 'openai' ? 'OpenAI' : activar === 'ollama' ? 'nuestro propio servidor' : 'Google';
      if (activar !== 'deepseek' && config.whatsapp.privacidad.publicada && !config.whatsapp.privacidad.texto.includes(empresa)
        && !await showConfirm(`Usar ${NOMBRES[activar as ChatbotProveedor]}`, `Los mensajes de tus clientes los procesará ${activar === 'ollama' ? 'tu propio equipo, que puede tardar en responder' : empresa}. Tu política de privacidad publicada se actualizará para decirlo.`)) return;
      await guardarIA('/chatbot/proveedor', 'PUT', { proveedor: activar, aceptaDeepseek: requiereAviso }, `El bot ahora usa ${NOMBRES[activar as ChatbotProveedor]}.`);
    } else if ('aceptar' in boton.dataset) {
      if (await showConfirm('Aviso de privacidad', AVISO_DEEPSEEK)) await guardarIA('/chatbot/aviso-deepseek', 'POST', {}, 'Ya puedes comparar DeepSeek en el simulador.');
    } else if (borrar) {
      if (await showConfirm('Borrar clave', `El bot no podrá usar ${NOMBRES[borrar as ChatbotProveedor]} hasta guardar otra clave.`)) await guardarIA(`/chatbot/claves/${borrar}`, 'DELETE', undefined, 'Clave borrada.');
    } else if (probar) {
      boton.disabled = true;
      try {
        const r = await apiRequired<{ ok: boolean; mensaje: string }>(`/chatbot/claves/${probar}/probar`, { method: 'POST', body: '{}' });
        showToast(r.ok ? 'Conexión correcta' : 'No funcionó', r.mensaje, r.ok ? 'success' : 'error');
      } catch (error) { showToast('No funcionó', errorMessage(error), 'error'); } finally { boton.disabled = false; }
    }
  }, opciones);

  const whatsapp = montarWhatsapp(requireElement('chatbot-whatsapp', HTMLElement), () => config, nueva_ => { config = nueva_; }, eventos.signal);
  const productos = montarProductos(requireElement('chatbot-productos', HTMLElement), eventos.signal);
  container.querySelector('a[href="#tab-chatbot-productos"]')?.addEventListener('click', () => productos.abrir(), opciones);
  const informe = montarInforme(requireElement('chatbot-informe', HTMLElement), eventos.signal);
  container.querySelector('a[href="#tab-chatbot-informe"]')?.addEventListener('click', () => informe.abrir(), opciones);
  nueva(); pintarAjustes(); pintarIA();
}

export function destroyChatbot(): void { limpiar?.(); limpiar = null; }
