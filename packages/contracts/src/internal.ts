import { z } from 'zod';

import {
  ARTIFACT_IMPORT_OPERATION,
  MAX_ARTIFACT_BYTE_SIZE,
  artifactDisplayNameSchema,
  artifactImportIpcPayloadSchema,
  artifactImportResponseSchema,
} from './artifact';
import { kernelRequestSchema, kernelResponseSchema } from './kernel-protocol';
import {
  mediaGenerationAttemptSchema,
  mediaGenerationCandidateSchema,
  mediaGenerationJobStatusSchema,
  mediaGenerationMediaKindSchema,
} from './media-generation';
export * from './agent-runtime';
export * from './image-generation-runtime';
export * from './research-runtime';
export * from './scene-directing-output-semantic';
import { PROTOCOL_VERSION, protocolVersionSchema, requestIdSchema } from './protocol';

export const trustedFileGrantSchema = z
  .object({
    byteSize: z.number().int().min(1).max(MAX_ARTIFACT_BYTE_SIZE),
    displayName: artifactDisplayNameSchema,
    expiresAt: z.iso.datetime(),
    grantId: z.uuid(),
    modifiedAtMilliseconds: z.number().int().nonnegative(),
    sourcePath: z.string().min(1).max(4096),
  })
  .strict();

export const INTERNAL_ARTIFACT_READ_WORKFLOW_OPERATION = 'internal.artifact.readWorkflow' as const;
export const INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION =
  'internal.mediaGeneration.startAttempt' as const;
export const INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION =
  'internal.mediaGeneration.updateAttempt' as const;
export const INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION =
  'internal.mediaGeneration.addCandidate' as const;

const internalRequestBase = {
  protocolVersion: protocolVersionSchema,
  requestId: requestIdSchema,
};
const internalResponse = <O extends string, R extends z.ZodType>(operation: O, result: R) =>
  z.discriminatedUnion('ok', [
    z
      .object({
        ...internalRequestBase,
        ok: z.literal(true),
        operation: z.literal(operation),
        result,
      })
      .strict(),
    z
      .object({
        ...internalRequestBase,
        error: z
          .object({
            code: z.string().min(1).max(120),
            message: z.string().min(1).max(2_000),
            retryable: z.boolean(),
            traceId: requestIdSchema,
          })
          .strict(),
        ok: z.literal(false),
        operation: z.literal(operation),
      })
      .strict(),
  ]);

export const internalArtifactReadWorkflowRequestSchema = z
  .object({
    ...internalRequestBase,
    operation: z.literal(INTERNAL_ARTIFACT_READ_WORKFLOW_OPERATION),
    payload: z.object({ artifactId: z.uuid(), projectId: z.uuid() }).strict(),
  })
  .strict();
export const internalArtifactReadWorkflowResponseSchema = internalResponse(
  INTERNAL_ARTIFACT_READ_WORKFLOW_OPERATION,
  z
    .object({
      artifactId: z.uuid(),
      json: z.record(z.string(), z.json()),
      sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    })
    .strict(),
);

export const internalMediaGenerationStartAttemptRequestSchema = z
  .object({
    ...internalRequestBase,
    operation: z.literal(INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION),
    payload: z.object({ jobId: z.uuid(), projectId: z.uuid() }).strict(),
  })
  .strict();
export const internalMediaGenerationStartAttemptResponseSchema = internalResponse(
  INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION,
  mediaGenerationAttemptSchema,
);

export const internalMediaGenerationUpdateAttemptRequestSchema = z
  .object({
    ...internalRequestBase,
    operation: z.literal(INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION),
    payload: z
      .object({
        attemptId: z.uuid(),
        errorCode: z.string().trim().min(1).max(120).nullable().optional(),
        errorMessage: z.string().trim().min(1).max(2_000).nullable().optional(),
        externalJobId: z.string().trim().min(1).max(240).nullable().optional(),
        externalMetadata: z.record(z.string(), z.json()).optional(),
        progress: z.number().min(0).max(1),
        projectId: z.uuid(),
        status: mediaGenerationJobStatusSchema,
      })
      .strict(),
  })
  .strict();
export const internalMediaGenerationUpdateAttemptResponseSchema = internalResponse(
  INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION,
  mediaGenerationAttemptSchema,
);

export const internalMediaGenerationAddCandidateRequestSchema = z
  .object({
    ...internalRequestBase,
    operation: z.literal(INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION),
    payload: z
      .object({
        artifactId: z.uuid(),
        height: z.number().int().min(1).max(65_536).nullable(),
        jobId: z.uuid(),
        mediaKind: mediaGenerationMediaKindSchema,
        mediaType: z.enum(['image/gif', 'image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
        ordinal: z.number().int().min(0).max(9_999),
        projectId: z.uuid(),
        sha256: z.string().regex(/^[a-f0-9]{64}$/u),
        width: z.number().int().min(1).max(65_536).nullable(),
      })
      .strict(),
  })
  .strict();
export const internalMediaGenerationAddCandidateResponseSchema = internalResponse(
  INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION,
  mediaGenerationCandidateSchema,
);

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
  internalArtifactReadWorkflowRequestSchema,
  internalMediaGenerationStartAttemptRequestSchema,
  internalMediaGenerationUpdateAttemptRequestSchema,
  internalMediaGenerationAddCandidateRequestSchema,
]);
export const internalKernelResponseSchema = z.union([
  kernelResponseSchema,
  artifactImportResponseSchema,
  internalArtifactReadWorkflowResponseSchema,
  internalMediaGenerationStartAttemptResponseSchema,
  internalMediaGenerationUpdateAttemptResponseSchema,
  internalMediaGenerationAddCandidateResponseSchema,
]);

export type InternalArtifactImportRequest = z.infer<typeof internalArtifactImportRequestSchema>;
export type InternalArtifactReadWorkflowRequest = z.infer<
  typeof internalArtifactReadWorkflowRequestSchema
>;
export type InternalMediaGenerationStartAttemptRequest = z.infer<
  typeof internalMediaGenerationStartAttemptRequestSchema
>;
export type InternalMediaGenerationUpdateAttemptRequest = z.infer<
  typeof internalMediaGenerationUpdateAttemptRequestSchema
>;
export type InternalMediaGenerationAddCandidateRequest = z.infer<
  typeof internalMediaGenerationAddCandidateRequestSchema
>;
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

function createInternalRequest<T extends { readonly operation: string }>(
  schema: { parse(value: unknown): T },
  operation: T['operation'],
  requestId: string,
  payload: unknown,
): T {
  return schema.parse({ operation, payload, protocolVersion: PROTOCOL_VERSION, requestId });
}

export function createInternalArtifactReadWorkflowRequest(
  requestId: string,
  payload: InternalArtifactReadWorkflowRequest['payload'],
): InternalArtifactReadWorkflowRequest {
  return createInternalRequest(
    internalArtifactReadWorkflowRequestSchema,
    INTERNAL_ARTIFACT_READ_WORKFLOW_OPERATION,
    requestId,
    payload,
  );
}

export function createInternalMediaGenerationStartAttemptRequest(
  requestId: string,
  payload: InternalMediaGenerationStartAttemptRequest['payload'],
): InternalMediaGenerationStartAttemptRequest {
  return createInternalRequest(
    internalMediaGenerationStartAttemptRequestSchema,
    INTERNAL_MEDIA_GENERATION_START_ATTEMPT_OPERATION,
    requestId,
    payload,
  );
}

export function createInternalMediaGenerationUpdateAttemptRequest(
  requestId: string,
  payload: InternalMediaGenerationUpdateAttemptRequest['payload'],
): InternalMediaGenerationUpdateAttemptRequest {
  return createInternalRequest(
    internalMediaGenerationUpdateAttemptRequestSchema,
    INTERNAL_MEDIA_GENERATION_UPDATE_ATTEMPT_OPERATION,
    requestId,
    payload,
  );
}

export function createInternalMediaGenerationAddCandidateRequest(
  requestId: string,
  payload: InternalMediaGenerationAddCandidateRequest['payload'],
): InternalMediaGenerationAddCandidateRequest {
  return createInternalRequest(
    internalMediaGenerationAddCandidateRequestSchema,
    INTERNAL_MEDIA_GENERATION_ADD_CANDIDATE_OPERATION,
    requestId,
    payload,
  );
}
