import { z } from 'zod';

export const PROTOCOL_VERSION = 14 as const;

export const protocolVersionSchema = z.literal(PROTOCOL_VERSION);
export const requestIdSchema = z.uuid();
export const idempotencyKeySchema = z.uuid();

export const protocolErrorCodeSchema = z.enum([
  'CONFLICT',
  'DEPENDENCY_ERROR',
  'INTERNAL_ERROR',
  'KERNEL_TIMEOUT',
  'KERNEL_UNAVAILABLE',
  'NOT_FOUND',
  'PROTOCOL_MISMATCH',
  'VALIDATION_ERROR',
]);

export const protocolErrorSchema = z
  .object({
    code: protocolErrorCodeSchema,
    details: z
      .record(z.string().min(1).max(80), z.union([z.boolean(), z.number(), z.string().max(200)]))
      .optional(),
    message: z.string().min(1).max(200),
    retryable: z.boolean(),
    traceId: requestIdSchema,
  })
  .strict();

export type ProtocolError = z.infer<typeof protocolErrorSchema>;
export type ProtocolErrorCode = z.infer<typeof protocolErrorCodeSchema>;
