import { DataTypes, type Model, type Optional } from 'sequelize';
import sequelize = require('../config/database');
import type ChatbotMensaje = require('./ChatbotMensaje');

interface ChatbotConversacionAttributes {
  id: string;
  canal: 'simulador' | 'whatsapp';
  /** Usuario que prueba en el simulador. Sin llave foránea: un respaldo antiguo puede no traer estas tablas. */
  usuarioId: string | null;
  estado: 'bot' | 'persona';
  motivo: string | null;
  /** Verificaciones fallidas de reparaciones. */
  intentosReparacion: number;
  createdAt: Date;
  updatedAt: Date;
}
type ChatbotConversacionCreation = Optional<ChatbotConversacionAttributes, 'id' | 'usuarioId' | 'estado' | 'motivo' | 'intentosReparacion' | 'createdAt' | 'updatedAt'>;
interface ChatbotConversacion extends Model<ChatbotConversacionAttributes, ChatbotConversacionCreation>, ChatbotConversacionAttributes { mensajes?: ChatbotMensaje[]; }

const ChatbotConversacion = sequelize.define<ChatbotConversacion, Omit<ChatbotConversacionAttributes, 'createdAt' | 'updatedAt'>>('ChatbotConversacion', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  canal: { type: DataTypes.STRING(20), allowNull: false },
  usuarioId: { type: DataTypes.UUID, allowNull: true },
  estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'bot' },
  motivo: { type: DataTypes.STRING, allowNull: true },
  intentosReparacion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, { tableName: 'ChatbotConversaciones' });

export = ChatbotConversacion;
