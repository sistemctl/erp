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
  /** Identidad en WhatsApp: el código de usuario de Meta o, si falta, el número. */
  contacto: string | null;
  telefono: string | null;
  nombre: string | null;
  asignadoA: string | null;
  noLeidos: number;
  ultimoMensajeEn: Date | null;
  /** Último mensaje del cliente: WhatsApp permite responder durante las 24 horas siguientes. */
  ultimoClienteEn: Date | null;
  /** Última vez que el bot o el equipo escribió o tomó el chat. */
  equipoEn: Date | null;
  /** Desde cuándo hay algo pendiente para el equipo, aunque el bot haya vuelto a atender; null si no hay nada. */
  esperandoDesde: Date | null;
  /** Última vez que se le preguntó si acepta el tratamiento de sus datos. */
  avisoEn: Date | null;
  consentimiento: 'aceptado' | 'rechazado' | null;
  consentimientoEn: Date | null;
  /** Veces seguidas que se le preguntó sin respuesta. */
  permisoVeces: number;
  createdAt: Date;
  updatedAt: Date;
}
type ChatbotConversacionCreation = Optional<ChatbotConversacionAttributes, 'id' | 'usuarioId' | 'estado' | 'motivo' | 'intentosReparacion' | 'contacto' | 'telefono' | 'nombre' | 'asignadoA' | 'noLeidos' | 'ultimoMensajeEn' | 'ultimoClienteEn' | 'equipoEn' | 'esperandoDesde' | 'avisoEn' | 'consentimiento' | 'consentimientoEn' | 'permisoVeces' | 'createdAt' | 'updatedAt'>;
interface ChatbotConversacion extends Model<ChatbotConversacionAttributes, ChatbotConversacionCreation>, ChatbotConversacionAttributes { mensajes?: ChatbotMensaje[]; }

const ChatbotConversacion = sequelize.define<ChatbotConversacion, Omit<ChatbotConversacionAttributes, 'createdAt' | 'updatedAt'>>('ChatbotConversacion', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  canal: { type: DataTypes.STRING(20), allowNull: false },
  usuarioId: { type: DataTypes.UUID, allowNull: true },
  estado: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'bot' },
  motivo: { type: DataTypes.STRING, allowNull: true },
  intentosReparacion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  contacto: { type: DataTypes.STRING(160), allowNull: true },
  telefono: { type: DataTypes.STRING(20), allowNull: true },
  nombre: { type: DataTypes.STRING(160), allowNull: true },
  asignadoA: { type: DataTypes.UUID, allowNull: true },
  noLeidos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  ultimoMensajeEn: { type: DataTypes.DATE, allowNull: true },
  ultimoClienteEn: { type: DataTypes.DATE, allowNull: true },
  equipoEn: { type: DataTypes.DATE, allowNull: true },
  esperandoDesde: { type: DataTypes.DATE, allowNull: true },
  avisoEn: { type: DataTypes.DATE, allowNull: true },
  consentimiento: { type: DataTypes.STRING(20), allowNull: true },
  consentimientoEn: { type: DataTypes.DATE, allowNull: true },
  permisoVeces: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, { tableName: 'ChatbotConversaciones' });

export = ChatbotConversacion;
