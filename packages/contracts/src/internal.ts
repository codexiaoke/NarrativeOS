import { z } from 'zod';

import {
  ARTIFACT_IMPORT_OPERATION,
  artifactDisplayNameSchema,
  artifactImportIpcPayloadSchema,
  artifactImportResponseSchema,
} from './artifact';
import { kernelRequestSchema, kernelResponseSchema } from './kernel-protocol';
export * from './agent-runtime';
export * from './image-generation-runtime';
export * from './research-runtime';
export * from './scene-directing-output-semantic';
import { PROTOCOL_VERSION, protocolVersionSchema, requestIdSchema } from './protocol';

export const trustedFileGrantSchema = z
  .object({
    byteSize: z.number().int().min(1).max(67_108_864),
    displayName: artifactDisplayNameSchema,
    expiresAt: z.iso.datetime(),
    grantId: z.uuid(),
    modifiedAtMilliseconds: z.number().int().nonnegative(),
    sourcePath: z.string().min(1).max(4096),
  })
  .strict();

export const internalArtifactImportRequestSchema = z
  .object({
    operation: z.literal(ARTIFACT_IMPORT_OPERATION),
    payload: artifactImportIpcPayloadSchema.extend({ grant: trustedFileGrantSchema }).strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const internalKernelRequestSchema = z.union([
  kernelRequestSchema,
  internalArtifactImportRequestSchema,
]);
export const internalKernelResponseSchema = z.union([
  kernelResponseSchema,
  artifactImportResponseSchema,
]);

export type InternalArtifactImportRequest = z.infer<typeof internalArtifactImportRequestSchema>;
export type InternalKernelRequest = z.infer<typeof internalKernelRequestSchema>;
export type InternalKernelResponse = z.infer<typeof internalKernelResponseSchema>;
export type TrustedFileGrant = z.infer<typeof trustedFileGrantSchema>;

export function createInternalArtifactImportRequest(
  requestId: string,
  payload: InternalArtifactImportRequest['payload'],
): InternalArtifactImportRequest {
  return internalArtifactImportRequestSchema.parse({
    operation: ARTIFACT_IMPORT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
