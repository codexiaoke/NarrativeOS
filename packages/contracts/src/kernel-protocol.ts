import { z } from 'zod';

import {
  artifactListRequestSchema,
  artifactListResponseSchema,
  artifactRestoreRequestSchema,
  artifactRestoreResponseSchema,
  artifactTrashRequestSchema,
  artifactTrashResponseSchema,
} from './artifact';
import {
  projectCreateRequestSchema,
  projectCreateResponseSchema,
  projectListRequestSchema,
  projectListResponseSchema,
  projectOpenRequestSchema,
  projectOpenResponseSchema,
} from './project';
import { type ProtocolError, protocolErrorSchema } from './protocol';
import { systemHealthRequestSchema, systemHealthResponseSchema } from './system-health';

export const kernelRequestSchema = z.union([
  systemHealthRequestSchema,
  projectCreateRequestSchema,
  projectListRequestSchema,
  projectOpenRequestSchema,
  artifactListRequestSchema,
  artifactTrashRequestSchema,
  artifactRestoreRequestSchema,
]);

export const kernelResponseSchema = z.union([
  systemHealthResponseSchema,
  projectCreateResponseSchema,
  projectListResponseSchema,
  projectOpenResponseSchema,
  artifactListResponseSchema,
  artifactTrashResponseSchema,
  artifactRestoreResponseSchema,
]);

export type KernelRequest = z.infer<typeof kernelRequestSchema>;
export type KernelResponse = z.infer<typeof kernelResponseSchema>;

export function createKernelErrorResponse(
  request: KernelRequest,
  error: ProtocolError,
): KernelResponse {
  return kernelResponseSchema.parse({
    error: protocolErrorSchema.parse(error),
    ok: false,
    operation: request.operation,
    protocolVersion: request.protocolVersion,
    requestId: request.requestId,
  });
}
