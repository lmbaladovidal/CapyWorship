/**
 * Contratos tipados y validados con Zod para la sincronización multipantalla
 * (Electron IPC, BroadcastChannel, SSE /events y WebSocket /ws/remote)
 * y la configuración de la aplicación (appsettings.json).
 *
 * Base para la migración progresiva a TypeScript en CapyWorship.
 */
import { z } from 'zod';

export const TransitionModeSchema = z.enum(['cut', 'fade']);
export const VideowallImageModeSchema = z.enum(['sticky', 'blur', 'black']);

export const ActiveAlertSchema = z
  .object({
    id: z.string().optional(),
    text: z.string(),
    position: z.string().optional(),
    opacity: z.number().min(0).max(100).optional(),
    fontSize: z.number().positive().optional(),
    expiresAt: z.number().nullable().optional(),
    showOnVideowall: z.boolean().optional()
  })
  .passthrough();

export const ProjectionPayloadSchema = z
  .object({
    __sid: z.string().optional(),
    __seq: z.number().int().nonnegative().optional(),
    liveDeckId: z.string().nullable().optional(),
    liveSlideIndex: z.number().int().optional(),
    liveContentType: z.enum(['song', 'scripture', 'presentation', 'announcement']).optional(),
    clearText: z.boolean().optional(),
    clearMedia: z.boolean().optional(),
    clearOverlays: z.boolean().optional(),
    forceTransparentBackground: z.boolean().optional(),
    videowallImageMode: VideowallImageModeSchema.optional(),
    textTransitionMode: TransitionModeSchema.optional(),
    mediaTransitionMode: TransitionModeSchema.optional(),
    transitionDurationMs: z.number().min(0).max(5000).optional(),
    mediaPlaybackRate: z.number().min(0.25).max(4).optional(),
    activeAlert: ActiveAlertSchema.nullable().optional()
  })
  .passthrough();

export const BroadcastMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('STATE_UPDATE'),
    payload: ProjectionPayloadSchema,
    timestamp: z.number().optional()
  }),
  z.object({
    type: z.literal('REQUEST_STATE')
  }),
  z.object({
    type: z.literal('AUDIENCE_PRESENCE'),
    active: z.boolean()
  }),
  z.object({
    type: z.literal('MEDIA_ENDED'),
    url: z.string(),
    timestamp: z.number().optional()
  }),
  z.object({
    type: z.literal('MEDIA_COMMAND'),
    command: z.record(z.string(), z.unknown()),
    timestamp: z.number().optional()
  })
]);

export const RemoteCommandSchema = z
  .object({
    type: z.string().min(1),
    action: z.string().optional(),
    deckId: z.string().optional(),
    slideIndex: z.number().int().nonnegative().optional(),
    token: z.string().optional()
  })
  .passthrough();

export const RemoteSnapshotSchema = z
  .object({
    liveDeckId: z.string().nullable().optional(),
    liveSlideIndex: z.number().int().optional(),
    liveSlideImage: z.string().nullable().optional(),
    nextSlideImage: z.string().nullable().optional(),
    clearText: z.boolean().optional(),
    clearMedia: z.boolean().optional(),
    clearAll: z.boolean().optional()
  })
  .passthrough();

export const AppSettingsSchema = z
  .object({
    Application: z
      .object({
        Name: z.string(),
        Version: z.string(),
        Environment: z.string().optional(),
        License: z.string().optional()
      })
      .optional(),
    AudienceServer: z
      .object({
        Host: z.string().default('0.0.0.0'),
        Port: z.number().int().min(1).max(65535).default(3456),
        LocalDomain: z.string().default('capyworship.local'),
        EnableMdns: z.boolean().default(true)
      })
      .optional(),
    resolume: z
      .object({
        enabled: z.boolean().default(false),
        host: z.string().default('127.0.0.1'),
        port: z.number().int().min(1).max(65535).default(8080)
      })
      .optional()
  })
  .passthrough();

export const BackupSummarySchema = z.object({
  decksCount: z.number().int().nonnegative(),
  templatesCount: z.number().int().nonnegative(),
  biblesCount: z.number().int().nonnegative(),
  sessionsCount: z.number().int().nonnegative(),
  combinationsCount: z.number().int().nonnegative(),
  hasAppSettings: z.boolean()
});

export const BackupEnvelopeSchema = z.object({
  format: z.literal('capyworship-backup'),
  schemaVersion: z.literal(1),
  appVersion: z.string(),
  createdAt: z.string(),
  summary: BackupSummarySchema,
  data: z
    .object({
      storage: z.record(z.string(), z.unknown()).optional(),
      bibles: z.string().nullable().optional(),
      sessions: z.record(z.string(), z.unknown()).optional(),
      combinations: z.record(z.string(), z.unknown()).optional(),
      appSettings: z.record(z.string(), z.unknown()).nullable().optional()
    })
    .passthrough()
});

export const AutoUpdateStateSchema = z.object({
  supported: z.boolean(),
  status: z.enum(['idle', 'checking', 'downloading', 'downloaded', 'error', 'unsupported']),
  version: z.string().nullable().optional(),
  percent: z.number().min(0).max(100).optional(),
  transferredBytes: z.number().nonnegative().optional(),
  totalBytes: z.number().nonnegative().optional(),
  error: z.string().nullable().optional()
});

export type ProjectionPayload = z.infer<typeof ProjectionPayloadSchema>;
export type BroadcastMessage = z.infer<typeof BroadcastMessageSchema>;
export type RemoteCommand = z.infer<typeof RemoteCommandSchema>;
export type RemoteSnapshot = z.infer<typeof RemoteSnapshotSchema>;
export type AppSettings = z.infer<typeof AppSettingsSchema>;
export type BackupEnvelope = z.infer<typeof BackupEnvelopeSchema>;
export type AutoUpdateState = z.infer<typeof AutoUpdateStateSchema>;

export function validateProjectionPayload(input: unknown) {
  return ProjectionPayloadSchema.safeParse(input);
}

export function validateBroadcastMessage(input: unknown) {
  return BroadcastMessageSchema.safeParse(input);
}

export function validateRemoteCommand(input: unknown) {
  return RemoteCommandSchema.safeParse(input);
}

export function validateAppSettings(input: unknown) {
  return AppSettingsSchema.safeParse(input);
}

export function validateBackupEnvelope(input: unknown) {
  return BackupEnvelopeSchema.safeParse(input);
}

export function validateAutoUpdateState(input: unknown) {
  return AutoUpdateStateSchema.safeParse(input);
}
