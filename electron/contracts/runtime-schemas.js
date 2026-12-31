/**
 * Contratos Zod en tiempo de ejecución para el proceso principal de Electron (CommonJS).
 * Valida comandos WebSocket del Control Remoto y configuración appsettings.json
 * usando safeParse para nunca derribar una proyección en vivo.
 */
const { z } = require('zod');

const RemotePingMessageSchema = z.object({
  type: z.literal('ping')
}).passthrough();

const RemoteCommandMessageSchema = z.object({
  type: z.literal('command'),
  action: z.string().min(1).max(64),
  deckId: z.string().min(1).max(256).optional(),
  slideIndex: z.number().int().nonnegative().optional()
}).passthrough();

const RemoteIncomingMessageSchema = z.discriminatedUnion('type', [
  RemotePingMessageSchema,
  RemoteCommandMessageSchema
]);

const AppSettingsSchema = z.object({
  Application: z.object({
    Name: z.string().optional(),
    Version: z.string().optional(),
    Environment: z.string().optional(),
    License: z.string().optional()
  }).passthrough().optional(),
  AudienceServer: z.object({
    Host: z.string().min(1).default('0.0.0.0'),
    Port: z.number().int().min(1).max(65535).default(3456),
    LocalDomain: z.string().min(1).default('capyworship.local'),
    EnableMdns: z.boolean().default(true)
  }).passthrough().optional(),
  resolume: z.object({
    enabled: z.boolean().default(false),
    host: z.string().min(1).default('127.0.0.1'),
    port: z.number().int().min(1).max(65535).default(8080)
  }).passthrough().optional()
}).passthrough();

function validateRemoteIncomingMessage(input) {
  return RemoteIncomingMessageSchema.safeParse(input);
}

function validateAppSettings(input) {
  return AppSettingsSchema.safeParse(input);
}

module.exports = {
  RemoteIncomingMessageSchema,
  AppSettingsSchema,
  validateRemoteIncomingMessage,
  validateAppSettings
};
