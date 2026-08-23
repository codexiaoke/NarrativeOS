import { z } from 'zod';

import {
  PROTOCOL_VERSION,
  type ProtocolError,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const SYSTEM_GET_HEALTH_OPERATION = 'system.getHealth' as const;
export const SYSTEM_GET_HEALTH_CHANNEL = 'narrativeos:system:get-health' as const;

export const systemHealthRequestSchema = z
  .object({
    operation: z.literal(SYSTEM_GET_HEALTH_OPERATION),
    payload: z.object({}).strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const systemHealthResultSchema = z
  .object({
    protocolVersion: protocolVersionSchema,
    service: z.literal('production-kernel'),
    startedAt: z.iso.datetime(),
    status: z.literal('ready'),
  })
  .strict();

const responseBaseSchema = z.object({
  operation: z.literal(SYSTEM_GET_HEALTH_OPERATION),
  protocolVersion: protocolVersionSchema,
  requestId: requestIdSchema,
});

export const systemHealthResponseSchema = z.discriminatedUnion('ok', [
  responseBaseSchema
    .extend({
      ok: z.literal(true),
      result: systemHealthResultSchema,
    })
    .strict(),
  responseBaseSchema
    .extend({
      error: protocolErrorSchema,
      ok: z.literal(false),
    })
    .strict(),
]);

export type SystemHealthRequest = z.infer<typeof systemHealthRequestSchema>;
export type SystemHealthResponse = z.infer<typeof systemHealthResponseSchema>;
export type SystemHealthResult = z.infer<typeof systemHealthResultSchema>;

export function createSystemHealthRequest(requestId: string): SystemHealthRequest {
  return systemHealthRequestSchema.parse({
    operation: SYSTEM_GET_HEALTH_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createSystemHealthErrorResponse(
  requestId: string,
  error: ProtocolError,
): SystemHealthResponse {
  return systemHealthResponseSchema.parse({
    error,
    ok: false,
    operation: SYSTEM_GET_HEALTH_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
