import { DataTypes, type Model, type Optional } from 'sequelize';
import sequelize = require('../config/database');
import type { ChatbotEstilo, ChatbotPregunta, HorarioAtencion, PoliticaPrivacidad } from '../../shared/contracts';

interface ChatbotConfigAttributes {
  id: string;
  /** Fila única: siempre "principal". */
  nombre: string;
  activo: boolean;
  proveedor: 'gemini' | 'openai' | 'deepseek' | 'ollama';
  modeloGemini: string;
  /** Equipo propio con Ollama y modelo instalado en él; vacíos: sin configurar. */
  ollamaUrl: string;
  modeloOllama: string;
  /** Claves cifradas (utils/cifrado.ts); nunca salen por la API. */
  claveGemini: string | null;
  claveOpenai: string | null;
  claveDeepseek: string | null;
  deepseekAceptadoEn: Date | null;
  horario: string;
  /** Para saber si hay equipo atendiendo; null: no se usa. */
  horarioAtencion: HorarioAtencion | null;
  /** Dispositivos del equipo que reciben avisos. La dirección nunca sale por la API. */
  avisosPush: { endpoint: string; usuarioId: string }[];
  direccion: string;
  garantia: string;
  mediosPago: string;
  bienvenida: string;
  estiloHabla: ChatbotEstilo;
  /** Palabras que el negocio quiere que el bot use o evite. */
  expresiones: string;
  preguntas: ChatbotPregunta[];
  limiteDiario: number;
  /** Minutos sin respuesta del equipo para que el bot vuelva a atender un chat. */
  retomarMinutos: number;
  /** Fotos y notas de voz gastan más: apagado, pasan al equipo sin usar la IA. */
  leerArchivos: boolean;
  /** WhatsApp (API oficial de Meta). El token y el secreto de la app se guardan cifrados. */
  waPhoneId: string | null;
  waWabaId: string | null;
  waToken: string | null;
  waAppSecret: string | null;
  waNumero: string | null;
  waError: string | null;
  /** En modo de prueba el bot solo responde a `numerosPrueba`. */
  modoPrueba: boolean;
  numerosPrueba: string[];
  avisoDatos: string;
  /** null: se proponen los datos de la empresa. */
  privacidad: PoliticaPrivacidad | null;
  privacidadEn: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
type ChatbotConfigCreation = Optional<ChatbotConfigAttributes, keyof ChatbotConfigAttributes>;
interface ChatbotConfig extends Model<ChatbotConfigAttributes, ChatbotConfigCreation>, ChatbotConfigAttributes {}

/** Una definición nueva por campo: Sequelize escribe en ella el nombre de la columna. */
const texto = () => ({ type: DataTypes.TEXT, allowNull: false, defaultValue: '' });
const ChatbotConfig = sequelize.define<ChatbotConfig, Omit<ChatbotConfigAttributes, 'createdAt' | 'updatedAt'>>('ChatbotConfig', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  nombre: { type: DataTypes.STRING(20), allowNull: false, unique: true, defaultValue: 'principal' },
  activo: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  proveedor: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'gemini', validate: { isIn: [['gemini', 'openai', 'deepseek', 'ollama']] } },
  modeloGemini: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'gemini-3.5-flash-lite' },
  ollamaUrl: { type: DataTypes.STRING(200), allowNull: false, defaultValue: '' },
  modeloOllama: { type: DataTypes.STRING(100), allowNull: false, defaultValue: '' },
  claveGemini: { type: DataTypes.TEXT, allowNull: true },
  claveOpenai: { type: DataTypes.TEXT, allowNull: true },
  claveDeepseek: { type: DataTypes.TEXT, allowNull: true },
  deepseekAceptadoEn: { type: DataTypes.DATE, allowNull: true },
  horarioAtencion: { type: DataTypes.JSONB, allowNull: true },
  avisosPush: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  horario: texto(), direccion: texto(), garantia: texto(), mediosPago: texto(), bienvenida: texto(),
  estiloHabla: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'neutral', validate: { isIn: [['neutral', 'costeno', 'costeno_marcado']] } },
  expresiones: texto(),
  preguntas: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  limiteDiario: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 200 },
  retomarMinutos: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 60 },
  leerArchivos: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  waPhoneId: { type: DataTypes.STRING(40), allowNull: true },
  waWabaId: { type: DataTypes.STRING(40), allowNull: true },
  waToken: { type: DataTypes.TEXT, allowNull: true },
  waAppSecret: { type: DataTypes.TEXT, allowNull: true },
  waNumero: { type: DataTypes.STRING(40), allowNull: true },
  waError: { type: DataTypes.STRING, allowNull: true },
  modoPrueba: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  numerosPrueba: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
  avisoDatos: texto(),
  privacidad: { type: DataTypes.JSONB, allowNull: true },
  privacidadEn: { type: DataTypes.DATE, allowNull: true }
}, { tableName: 'ChatbotConfig' });

export = ChatbotConfig;
