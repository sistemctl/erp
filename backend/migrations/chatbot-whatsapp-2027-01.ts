import type { Sequelize } from 'sequelize';

// Las columnas las añade migrateColumnasModelo. Los índices van aquí porque sync() los
// crearía antes de que exista la columna en una base que ya tenía el chatbot.
export async function migrateChatbotWhatsapp(sequelize: Sequelize): Promise<void> {
  await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS chatbot_mensajes_wa_id ON "ChatbotMensajes" ("waId")');
  await sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS chatbot_conversaciones_contacto ON "ChatbotConversaciones" ("contacto")');
  await sequelize.query('CREATE INDEX IF NOT EXISTS chatbot_mensajes_sin_atender ON "ChatbotMensajes" ("conversacionId") WHERE NOT "atendido"');
}
