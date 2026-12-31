/**
 * Contratos Zod en tiempo de ejecución para el renderer (ESM).
 * Se usa con safeParse en BroadcastSync para detectar payloads malformados
 * sin interrumpir jamás la proyección en vivo.
 */
import { z } from 'zod';

export const ProjectionPayloadSchema = z
  .object({
    __sid: z.string().optional(),
    __seq: z.number().int().nonnegative().optional(),
    liveDeckId: z.string().nullable().optional(),
    liveSlideIndex: z.number().int().optional(),
    clearText: z.boolean().optional(),
    clearMedia: z.boolean().optional(),
    clearOverlays: z.boolean().optional(),
    forceTransparentBackground: z.boolean().optional(),
    videowallImageMode: z.enum(['sticky', 'blur', 'black']).optional(),
    transitionDurationMs: z.number().min(0).max(5000).optional(),
    mediaPlaybackRate: z.number().min(0.25).max(4).optional()
  })
  .passthrough();

export const BroadcastMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('STATE_UPDATE'),
    payload: ProjectionPayloadSchema.nullable(),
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
    url: z.string().optional(),
    timestamp: z.number().optional()
  }),
  z.object({
    type: z.literal('MEDIA_COMMAND'),
    command: z.unknown(),
    timestamp: z.number().optional()
  })
]);

export function validateProjectionPayload(input) {
  return ProjectionPayloadSchema.safeParse(input);
}

export function validateBroadcastMessage(input) {
  return BroadcastMessageSchema.safeParse(input);
}
