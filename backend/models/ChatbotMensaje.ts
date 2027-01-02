import { DataTypes, type Model, type Optional } from 'sequelize';
import sequelize = require('../config/database');
import type { ChatbotTraza } from '../../shared/contracts';

interface ChatbotMensajeAttributes {
  id: string;
  conversacionId: string;
  rol: 'cliente' | 'bot' | 'asesor';
  contenido: string;
  proveedor: string | null;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: string | number;
  duracionMs: number;
  trazas: ChatbotTraza[];
  resultado: string | null;
  /** Por qué esta respuesta pasó el chat a un asesor. */
  motivo: string | null;
  /** Identificador de Meta: evita procesar dos veces el mismo mensaje. */
  waId: string | null;
  tipo: string;
  /** url: foto del catálogo enviada por el bot; los demás archivos están en Meta. */
  archivo: { id: string; mime: string; nombre: string | null; url?: string } | null;
  /** Transcripción del audio o descripción de la foto, hecha por la IA. */
  lectura: string | null;
  /** Asesor que lo escribió. */
  usuarioId: string | null;
  envio: 'enviando' | 'enviado' | 'entregado' | 'leido' | 'fallido' | null;
  errorEnvio: string | null;
  /** false: mensaje del cliente que el bot todavía debe contestar. */
  atendido: boolean;
  createdAt: Date;
  updatedAt: Date;
}
type ChatbotMensajeCreation = Optional<ChatbotMensajeAttributes, 'id' | 'proveedor' | 'tokensEntrada' | 'tokensSalida' | 'costoUsd' | 'duracionMs' | 'trazas' | 'resultado' | 'motivo' | 'waId' | 'tipo' | 'archivo' | 'lectura' | 'usuarioId' | 'envio' | 'errorEnvio' | 'atendido' | 'createdAt' | 'updatedAt'>;
interface ChatbotMensaje extends Model<ChatbotMensajeAttributes, ChatbotMensajeCreation>, ChatbotMensajeAttributes {}

const ChatbotMensaje = sequelize.define<ChatbotMensaje, Omit<ChatbotMensajeAttributes, 'createdAt' | 'updatedAt'>>('ChatbotMensaje', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  conversacionId: { type: DataTypes.UUID, allowNull: false },
  rol: { type: DataTypes.STRING(20), allowNull: false },
  contenido: { type: DataTypes.TEXT, allowNull: false },
  /** Proveedor de IA consultado; null si la respuesta no usó IA. */
  proveedor: { type: DataTypes.STRING(20), allowNull: true },
  tokensEntrada: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  tokensSalida: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  costoUsd: { type: DataTypes.DECIMAL(12, 6), allowNull: false, defaultValue: 0 },
  duracionMs: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  trazas: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  resultado: { type: DataTypes.STRING(20), allowNull: true },
  motivo: { type: DataTypes.STRING, allowNull: true },
  waId: { type: DataTypes.STRING, allowNull: true },
  tipo: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'texto' },
  archivo: { type: DataTypes.JSONB, allowNull: true },
  lectura: { type: DataTypes.TEXT, allowNull: true },
  usuarioId: { type: DataTypes.UUID, allowNull: true },
  envio: { type: DataTypes.STRING(20), allowNull: true },
  errorEnvio: { type: DataTypes.STRING, allowNull: true },
  atendido: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, { tableName: 'ChatbotMensajes', indexes: [{ fields: ['conversacionId'] }, { fields: ['createdAt'] }] });

export = ChatbotMensaje;
