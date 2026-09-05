import { z } from 'zod';

export const PROTOCOL_VERSION = 54 as const;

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
    // Actionable creative validation can include scene keys and repair steps.
    // Keep it bounded without turning an ordinary failure into a transport timeout.
    message: z.string().min(1).max(4000),
    retryable: z.boolean(),
    traceId: requestIdSchema,
  })
  .strict();

export type ProtocolError = z.infer<typeof protocolErrorSchema>;
export type ProtocolErrorCode = z.infer<typeof protocolErrorCodeSchema>;
