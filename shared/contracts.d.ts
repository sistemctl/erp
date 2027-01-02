/** Contratos de transporte; no convierten ni validan datos recibidos. */
export type UUID = string;
export type DecimalText = string;
export type DateOnly = string;
export type IsoDateTime = string;
export type Role = 'superadmin' | 'admin' | 'gerente_sede' | 'cajero' | 'tecnico' | 'contador';
export interface SessionUser { id: UUID; nombre: string; rol: Role; sedeId: UUID | null; email?: string; sedeNombre?: string; }
export interface UserDTO extends SessionUser { email: string; sedeNombre: string; }
export interface RequestUser { userId: UUID; nombre: string; rol: Role; sedeId: UUID | null; }
export interface LoginResponse { token: string; usuario: UserDTO; }
export interface ApiErrorBody { error: string; code?: string; }
export interface SedeDTO { id: UUID; nombre: string; direccion: string; telefono: string | null; activa: boolean; }
export interface CategoriaDTO { id: UUID; nombre: string; }
export interface ClienteDTO {
  id: UUID; nombre: string; documento: string | null; telefono: string | null;
  email: string | null; direccion: string | null; sedeId: UUID; createdAt: IsoDateTime;
}
export interface ProveedorDTO {
  id: UUID; nombre: string; nit: string; contacto: string | null; telefono: string | null;
  email: string | null; banco: string | null; cuentaBancaria: string | null; activo: boolean;
  /** Campo opcional de presentación; el modelo actual no lo persiste. */
  direccion?: string | null;
}
export interface ProductoDTO {
  id: UUID; nombre: string; codigoBarras: string; descripcion: string | null;
  precioVenta: DecimalText; precioCosto: DecimalText; categoriaId: UUID;
  tieneIVA: boolean; stockMinimo: number; tieneNumeroSerie: boolean; esServicio: boolean;
  esCombo: boolean; unidadMedida: 'und' | 'm'; esReacondicionado: boolean; imagenUrl: string | null;
  activo?: boolean; categoriaNombre?: string; categoria?: Pick<CategoriaDTO, 'nombre'> & Partial<Pick<CategoriaDTO, 'id'>>; disponibilidadCombo?: number;
}
export interface StockDTO { id: UUID; productoId: UUID; sedeId: UUID; cantidad: number; producto?: ProductoDTO; }
export interface MovimientoDTO {
  id: UUID; fecha: IsoDateTime; tipo: 'entrada' | 'salida' | 'traslado_entrada' | 'traslado_salida' | 'ajuste';
  direccion: 'entrada' | 'salida'; producto: string; codigo: string; sede: string;
  cantidad: number; responsable: string; referencia: string; detalle: string;
}
export interface Paginated<T> { items: T[]; pagination: { page: number; limit: number; total: number; totalPages: number }; }
export interface InversionInventarioItem {
  id: UUID; productoId: UUID; nombre: string; codigoBarras: string;
  sedeId: UUID; sedeNombre: string; cantidad: number; unidadMedida: string;
  costoUnitario: DecimalText; inversionTotal: DecimalText; activo: boolean; sinCosto: boolean;
}
export interface InversionInventarioDTO extends Paginated<InversionInventarioItem> {
  consultadoEn: IsoDateTime;
  alcance: { sedeId: UUID | null; nombre: string };
  resumen: { inversionTotal: DecimalText; productosConExistencias: number; productosSinCosto: number };
  sedes: { sedeId: UUID; nombre: string; inversionTotal: DecimalText; productosConExistencias: number }[];
}
/** Producto de otra instancia del ERP (solo lectura). `cantidad` es null en servicios y combos. */
export interface InventarioExternoItem {
  id: UUID; nombre: string; codigo: string; categoria: string | null; tipo: 'producto' | 'servicio' | 'combo';
  precioVenta: DecimalText; unidadMedida: string; cantidad: number | null;
}
export interface InventarioExternoDTO extends Paginated<InventarioExternoItem> { origen: string; consultadoEn: IsoDateTime; }
export interface InventarioExternoEstado { configurado: boolean; nombre: string | null; }
export type ChatbotProveedor = 'gemini' | 'openai' | 'deepseek' | 'ollama';
export interface ChatbotPregunta { pregunta: string; respuesta: string; }
export interface ChatbotTraza { herramienta: string; args: Record<string, unknown>; resultado: Record<string, unknown>; }
/** Hora de Bogotá en formato HH:mm. dias: 0 domingo … 6 sábado. */
/** festivos: abren todos. festivosAbiertos: fechas YYYY-MM-DD de los festivos en que sí abren. */
export interface HorarioAtencion { dias: number[]; abre: string; cierra: string; festivos: boolean; festivosAbiertos?: string[]; }
export interface ChatbotConfigDTO {
  horarioAtencion: HorarioAtencion | null; proximosFestivos: { fecha: string; nombre: string }[];
  empresa: string; activo: boolean; proveedor: ChatbotProveedor; horario: string; direccion: string; garantia: string;
  mediosPago: string; bienvenida: string; estiloHabla: ChatbotEstilo; expresiones: string; preguntas: ChatbotPregunta[]; limiteDiario: number; retomarMinutos: number; leerArchivos: boolean; maxCaracteres: number;
  claves: Record<ChatbotProveedor, 'guardada' | 'sin_clave' | 'ilegible'>; modelos: Record<ChatbotProveedor, string>; ollamaUrl: string; modelosGemini: { id: string; nombre: string }[];
  deepseekAceptado: boolean; whatsapp: WhatsappEstadoDTO; uso: { hoy: number; mes: number; costoMesUsd: number }; puedeEditarIA: boolean;
}
export type ChatbotEstilo = 'neutral' | 'costeno' | 'costeno_marcado';
export interface PoliticaPrivacidad { publicada: boolean; nombre: string; direccion: string; telefono: string; correo: string; texto: string; }
export interface WhatsappEstadoDTO {
  conectado: boolean; numero: string | null; error: string | null; phoneId: string; wabaId: string; token: boolean; appSecret: boolean;
  /** Datos para configurar el webhook en Meta; solo para el superadministrador. */
  webhookUrl: string | null; tokenVerificacion: string | null;
  modoPrueba: boolean; numerosPrueba: string[]; avisoDatos: string; enviadosMes: number;
  privacidad: PoliticaPrivacidad; privacidadUrl: string | null;
}
export interface WhatsappChat {
  id: UUID; nombre: string; telefono: string | null; estado: 'bot' | 'persona'; motivo: string | null; asignadoA: UUID | null; asignadoNombre: string | null;
  noLeidos: number; esperandoDesde: string | null; ultimoMensajeEn: string | null; ventanaHasta: string | null; ultimoTexto: string;
  /** Si el cliente autorizó el tratamiento de sus datos; null: no ha respondido. */
  consentimiento: 'aceptado' | 'rechazado' | null; consentimientoEn: string | null;
}
export interface WhatsappMensaje {
  id: UUID; rol: 'cliente' | 'bot' | 'asesor'; tipo: string; contenido: string; archivo: { mime: string; nombre: string | null; /** Foto del catálogo enviada por el bot. */ url?: string } | null; autor: string | null;
  envio: 'enviando' | 'enviado' | 'entregado' | 'leido' | 'fallido' | null; errorEnvio: string | null; createdAt: string;
  /** Se envió con los botones Acepto y No acepto. */
  permiso: boolean;
  /** Lo que la IA entendió de la foto o la nota de voz. */
  lectura: string | null;
}
export interface WhatsappResumen { esperando: number; }
/** Lo que le falta a un producto para que el bot lo pueda ofrecer. `vendidos`: últimos 180 días. */
export interface CompletarProducto { id: UUID; nombre: string; precioVenta: number; descripcion: string | null; imagenUrl: string | null; vendidos: number; disponible: boolean; }
export interface CompletarProductosDTO { totales: { productos: number; precio: number; foto: number; descripcion: number }; hayMas: boolean; productos: CompletarProducto[]; }
/** Lo que pidió un cliente al bot. parecido: solo había productos similares. */
export interface InformeBusqueda { texto: string; personas: number; estado: 'disponible' | 'parecido' | 'agotado' | 'no_encontrado'; }
/** Semana de lunes a domingo en hora de Bogotá; solo WhatsApp, sin el simulador. */
export interface InformeSemanal {
  desde: string; hasta: string; enCurso: boolean;
  personas: number; nuevas: number; soloBot: number; conAsesor: number; respuestas: number; costoUsd: number;
  /** Personas que escribieron con el local cerrado; null: no hay horario configurado. */
  fueraHorario: number | null;
  /** Mediana de lo que tardó el equipo en contestar; null: no contestó ninguno. */
  esperaMinutos: number | null;
  /** Chats que hoy esperan a una persona. */
  esperando: number;
  /** Solo quienes están registrados como clientes con el mismo teléfono. */
  compras: { reconocidos: number; personas: number; ventas: number; total: number };
  anterior: { personas: number; soloBot: number; conAsesor: number };
  dias: { fecha: string; personas: number }[]; motivos: { motivo: string; veces: number }[];
  buscados: InformeBusqueda[]; faltantes: InformeBusqueda[];
}
/** Foto del catálogo que acompaña una respuesta del bot. */
export interface ChatbotFoto { texto: string; url: string; }
export interface ChatbotRespuesta {
  fotos: ChatbotFoto[];
  conversacionId: UUID; texto: string; resultado: 'ok' | 'persona' | 'error'; motivo: string | null; proveedor: ChatbotProveedor;
  trazas: ChatbotTraza[]; tokensEntrada: number; tokensSalida: number; costoUsd: number; duracionMs: number;
}
/** Los métodos de pago pueden ser personalizados en configuración. */
export interface PagoInput { metodo: string; monto: number; }
export interface PagoDTO { id: UUID; ventaId: UUID; metodo: string; monto: DecimalText; }
export interface CajaDTO {
  id: UUID; sedeId: UUID; usuarioAperturaId: UUID; estado: 'abierta' | 'cerrada'; fecha: DateOnly;
  montoApertura: DecimalText; totalVentasEfectivo: DecimalText; totalVentasNequi: DecimalText;
  totalVentasDaviplata: DecimalText; totalVentasTarjeta: DecimalText; totalVentasTransferencia: DecimalText;
  totalEgresos: DecimalText; cierrePendiente?: boolean; fechaOperativa?: DateOnly;
  totalesPorMetodo?: Record<string, number> | null;
}
export type CajaReporte = CajaDTO | { estado: 'sin_registro'; sedeId: UUID; fecha: DateOnly };
export interface VentaDTO {
  id: UUID; numeroVenta: string; clienteId: UUID | null; usuarioId: UUID; sedeId: UUID;
  subtotal: DecimalText; descuentoTotal: DecimalText; iva: DecimalText; total: DecimalText;
  esCredito: boolean; saldoPendiente: DecimalText; estado: 'completada' | 'credito' | 'anulada';
  devolucionEstado: 'ninguna' | 'parcial' | 'total'; observaciones: string | null; idempotencyKey: string | null;
}
/** Resultado calculado de POST /ventas: importes numéricos, distinto de VentaDTO. */
export interface VentaCreada {
  message: string; ventaId: UUID; numeroVenta: string; facturaId: UUID; numeroFactura: string;
  subtotal: number; descuentoTotal: number; iva: number; total: number; pagos: PagoInput[]; cambio: number;
  esCredito: boolean; items: VentaItemCalculado[];
}
export interface VentaItemCalculado { productoId: UUID | null; cantidad: number; precioBase: number; precioModificado: number; descuentoPct: number; subtotal: number; imei?: string | null; }
export interface DataChangeDetail { scope: string; sourceRoute: string; remote: boolean; }
export type QuickActionId = 'venta' | 'egreso' | 'abono';
export interface QuickActionDetail { action: QuickActionId; }
export interface QuickAction { id: QuickActionId; route: string; label: string; description: string; icon: string; }
export interface ApiResponses {
  '/auth/me': { usuario: UserDTO };
  '/config/sedes': SedeDTO[];
  '/productos': ProductoDTO[];
  '/inventario/stock': StockDTO[];
  '/inventario/movimientos': Paginated<MovimientoDTO>;
  '/inventario/inversion': InversionInventarioDTO;
  '/inventario/externo': InventarioExternoDTO;
  '/inventario/externo/estado': InventarioExternoEstado;
  '/caja/reporte': CajaReporte;
}
