import { DataTypes, type Model, type Optional } from 'sequelize';
import sequelize = require('../config/database');
import type { ChatbotTraza } from '../../shared/contracts';

interface ChatbotMensajeAttributes {
  id: string;
  conversacionId: string;
  rol: 'cliente' | 'bot';
  contenido: string;
  proveedor: string | null;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: string | number;
  duracionMs: number;
  trazas: ChatbotTraza[];
  resultado: string | null;
  createdAt: Date;
  updatedAt: Date;
}
type ChatbotMensajeCreation = Optional<ChatbotMensajeAttributes, 'id' | 'proveedor' | 'tokensEntrada' | 'tokensSalida' | 'costoUsd' | 'duracionMs' | 'trazas' | 'resultado' | 'createdAt' | 'updatedAt'>;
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
  resultado: { type: DataTypes.STRING(20), allowNull: true }
}, { tableName: 'ChatbotMensajes', indexes: [{ fields: ['conversacionId'] }, { fields: ['createdAt'] }] });

export = ChatbotMensaje;
