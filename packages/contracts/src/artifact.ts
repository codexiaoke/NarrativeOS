import { z } from 'zod';

import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const ARTIFACT_SELECT_FILE_OPERATION = 'artifact.selectFile' as const;
export const ARTIFACT_IMPORT_OPERATION = 'artifact.import' as const;
export const ARTIFACT_LIST_OPERATION = 'artifact.list' as const;
export const ARTIFACT_READ_IMAGE_PREVIEW_OPERATION = 'artifact.readImagePreview' as const;
export const ARTIFACT_READ_MEDIA_PREVIEW_OPERATION = 'artifact.readMediaPreview' as const;
export const ARTIFACT_TRASH_OPERATION = 'artifact.trash' as const;
export const ARTIFACT_RESTORE_OPERATION = 'artifact.restore' as const;

export const ARTIFACT_SELECT_FILE_CHANNEL = 'narrativeos:artifact:select-file' as const;
export const ARTIFACT_IMPORT_CHANNEL = 'narrativeos:artifact:import' as const;
export const ARTIFACT_LIST_CHANNEL = 'narrativeos:artifact:list' as const;
export const ARTIFACT_READ_IMAGE_PREVIEW_CHANNEL =
  'narrativeos:artifact:read-image-preview' as const;
export const ARTIFACT_READ_MEDIA_PREVIEW_CHANNEL =
  'narrativeos:artifact:read-media-preview' as const;
export const ARTIFACT_TRASH_CHANNEL = 'narrativeos:artifact:trash' as const;
export const ARTIFACT_RESTORE_CHANNEL = 'narrativeos:artifact:restore' as const;

export const MAX_ARTIFACT_BYTE_SIZE = 2_147_483_648;
export const MAX_MEDIA_PREVIEW_BYTE_SIZE = 134_217_728;

export const artifactIdSchema = z.uuid();
export const fileGrantIdSchema = z.uuid();
export const artifactSha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);
export const artifactStoreIdSchema = z.string().regex(/^project:[0-9a-f-]{36}$/u);
export const artifactDisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((value) => !value.includes('/') && !value.includes('\\'));
export const artifactMediaTypeSchema = z.enum([
  'application/pdf',
  'audio/mpeg',
  'audio/wav',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/markdown',
  'text/plain',
  'video/mp4',
  'video/quicktime',
]);
export const artifactStateSchema = z.enum(['active', 'trashed']);
export const artifactListStateSchema = z.enum(['active', 'all', 'trashed']);
export const artifactImagePreviewMediaTypeSchema = artifactMediaTypeSchema.extract([
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
export const artifactMediaPreviewMediaTypeSchema = artifactMediaTypeSchema.extract([
  'audio/mpeg',
  'audio/wav',
  'video/mp4',
  'video/quicktime',
]);

export const fileGrantSchema = z
  .object({
    byteSize: z.number().int().min(1).max(MAX_ARTIFACT_BYTE_SIZE),
    displayName: artifactDisplayNameSchema,
    expiresAt: z.iso.datetime(),
    grantId: fileGrantIdSchema,
  })
  .strict();

export const artifactRecordSchema = z
  .object({
    artifactId: artifactIdSchema,
    byteSize: z.number().int().min(1).max(MAX_ARTIFACT_BYTE_SIZE),
    displayName: artifactDisplayNameSchema,
    importedAt: z.iso.datetime(),
    mediaType: artifactMediaTypeSchema,
    sha256: artifactSha256Schema,
    state: artifactStateSchema,
    storeId: artifactStoreIdSchema,
    trashedAt: z.iso.datetime().nullable(),
  })
  .strict();

const responseBaseShape = {
  protocolVersion: protocolVersionSchema,
  requestId: requestIdSchema,
};

export const artifactSelectFileResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(ARTIFACT_SELECT_FILE_OPERATION),
      result: z
        .object({
          grant: fileGrantSchema.nullable(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(ARTIFACT_SELECT_FILE_OPERATION),
    })
    .strict(),
]);

export const artifactImportIpcPayloadSchema = z
  .object({
    fileGrantId: fileGrantIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
  })
  .strict();

export const artifactImportResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(ARTIFACT_IMPORT_OPERATION),
      result: artifactRecordSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(ARTIFACT_IMPORT_OPERATION),
    })
    .strict(),
]);

export const artifactListRequestSchema = z
  .object({
    operation: z.literal(ARTIFACT_LIST_OPERATION),
    payload: z
      .object({
        limit: z.number().int().min(1).max(100),
        projectId: projectIdSchema,
        state: artifactListStateSchema,
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const artifactListResultSchema = z
  .object({
    items: z.array(artifactRecordSchema).max(100),
  })
  .strict();

export const artifactListResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(ARTIFACT_LIST_OPERATION),
      result: artifactListResultSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(ARTIFACT_LIST_OPERATION),
    })
    .strict(),
]);

export const artifactReadImagePreviewRequestSchema = z
  .object({
    operation: z.literal(ARTIFACT_READ_IMAGE_PREVIEW_OPERATION),
    payload: z
      .object({
        artifactId: artifactIdSchema,
        projectId: projectIdSchema,
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const artifactReadImagePreviewResultSchema = z
  .object({
    bytes: z.custom<Uint8Array>(
      (value) =>
        value instanceof Uint8Array && value.byteLength >= 1 && value.byteLength <= 33_554_432,
      'Image preview bytes must be a non-empty Uint8Array no larger than 32 MiB.',
    ),
    mediaType: artifactImagePreviewMediaTypeSchema,
    sha256: artifactSha256Schema,
  })
  .strict();

export const artifactReadImagePreviewResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(ARTIFACT_READ_IMAGE_PREVIEW_OPERATION),
      result: artifactReadImagePreviewResultSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(ARTIFACT_READ_IMAGE_PREVIEW_OPERATION),
    })
    .strict(),
]);

export const artifactReadMediaPreviewRequestSchema = z
  .object({
    operation: z.literal(ARTIFACT_READ_MEDIA_PREVIEW_OPERATION),
    payload: z
      .object({
        artifactId: artifactIdSchema,
        projectId: projectIdSchema,
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const artifactReadMediaPreviewResultSchema = z
  .object({
    bytes: z.custom<Uint8Array>(
      (value) =>
        value instanceof Uint8Array &&
        value.byteLength >= 1 &&
        value.byteLength <= MAX_MEDIA_PREVIEW_BYTE_SIZE,
      'Media preview bytes must be a non-empty Uint8Array no larger than 128 MiB.',
    ),
    mediaType: artifactMediaPreviewMediaTypeSchema,
    sha256: artifactSha256Schema,
  })
  .strict();

export const artifactReadMediaPreviewResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(ARTIFACT_READ_MEDIA_PREVIEW_OPERATION),
      result: artifactReadMediaPreviewResultSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(ARTIFACT_READ_MEDIA_PREVIEW_OPERATION),
    })
    .strict(),
]);

function createArtifactMutationRequestSchema(operation: 'artifact.restore' | 'artifact.trash') {
  return z
    .object({
      operation: z.literal(operation),
      payload: z
        .object({
          artifactId: artifactIdSchema,
          idempotencyKey: idempotencyKeySchema,
          projectId: projectIdSchema,
        })
        .strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

function createArtifactMutationResponseSchema(operation: 'artifact.restore' | 'artifact.trash') {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ...responseBaseShape,
        ok: z.literal(true),
        operation: z.literal(operation),
        result: artifactRecordSchema,
      })
      .strict(),
    z
      .object({
        ...responseBaseShape,
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
      })
      .strict(),
  ]);
}

export const artifactTrashRequestSchema =
  createArtifactMutationRequestSchema(ARTIFACT_TRASH_OPERATION);
export const artifactTrashResponseSchema =
  createArtifactMutationResponseSchema(ARTIFACT_TRASH_OPERATION);
export const artifactRestoreRequestSchema = createArtifactMutationRequestSchema(
  ARTIFACT_RESTORE_OPERATION,
);
export const artifactRestoreResponseSchema = createArtifactMutationResponseSchema(
  ARTIFACT_RESTORE_OPERATION,
);

export type ArtifactRecord = z.infer<typeof artifactRecordSchema>;
export type ArtifactMediaType = z.infer<typeof artifactMediaTypeSchema>;
export type ArtifactListState = z.infer<typeof artifactListStateSchema>;
export type ArtifactImportIpcPayload = z.infer<typeof artifactImportIpcPayloadSchema>;
export type ArtifactImportResponse = z.infer<typeof artifactImportResponseSchema>;
export type ArtifactListRequest = z.infer<typeof artifactListRequestSchema>;
export type ArtifactListResponse = z.infer<typeof artifactListResponseSchema>;
export type ArtifactReadImagePreviewRequest = z.infer<typeof artifactReadImagePreviewRequestSchema>;
export type ArtifactReadImagePreviewResponse = z.infer<
  typeof artifactReadImagePreviewResponseSchema
>;
export type ArtifactImagePreview = z.infer<typeof artifactReadImagePreviewResultSchema>;
export type ArtifactMediaPreview = z.infer<typeof artifactReadMediaPreviewResultSchema>;
export type ArtifactReadMediaPreviewRequest = z.infer<typeof artifactReadMediaPreviewRequestSchema>;
export type ArtifactReadMediaPreviewResponse = z.infer<
  typeof artifactReadMediaPreviewResponseSchema
>;
export type ArtifactRestoreRequest = z.infer<typeof artifactRestoreRequestSchema>;
export type ArtifactRestoreResponse = z.infer<typeof artifactRestoreResponseSchema>;
export type ArtifactSelectFileResponse = z.infer<typeof artifactSelectFileResponseSchema>;
export type ArtifactTrashRequest = z.infer<typeof artifactTrashRequestSchema>;
export type ArtifactTrashResponse = z.infer<typeof artifactTrashResponseSchema>;
export type FileGrant = z.infer<typeof fileGrantSchema>;

export function createArtifactListRequest(
  requestId: string,
  projectId: string,
  state: ArtifactListState = 'all',
  limit = 100,
): ArtifactListRequest {
  return artifactListRequestSchema.parse({
    operation: ARTIFACT_LIST_OPERATION,
    payload: { limit, projectId, state },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createArtifactTrashRequest(
  requestId: string,
  payload: ArtifactTrashRequest['payload'],
): ArtifactTrashRequest {
  return artifactTrashRequestSchema.parse({
    operation: ARTIFACT_TRASH_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createArtifactReadImagePreviewRequest(
  requestId: string,
  payload: ArtifactReadImagePreviewRequest['payload'],
): ArtifactReadImagePreviewRequest {
  return artifactReadImagePreviewRequestSchema.parse({
    operation: ARTIFACT_READ_IMAGE_PREVIEW_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createArtifactReadMediaPreviewRequest(
  requestId: string,
  payload: ArtifactReadMediaPreviewRequest['payload'],
): ArtifactReadMediaPreviewRequest {
  return artifactReadMediaPreviewRequestSchema.parse({
    operation: ARTIFACT_READ_MEDIA_PREVIEW_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createArtifactRestoreRequest(
  requestId: string,
  payload: ArtifactRestoreRequest['payload'],
): ArtifactRestoreRequest {
  return artifactRestoreRequestSchema.parse({
    operation: ARTIFACT_RESTORE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

function createArtifactErrorResponse(
  operation:
    | typeof ARTIFACT_IMPORT_OPERATION
    | typeof ARTIFACT_LIST_OPERATION
    | typeof ARTIFACT_READ_IMAGE_PREVIEW_OPERATION
    | typeof ARTIFACT_READ_MEDIA_PREVIEW_OPERATION
    | typeof ARTIFACT_RESTORE_OPERATION
    | typeof ARTIFACT_SELECT_FILE_OPERATION
    | typeof ARTIFACT_TRASH_OPERATION,
  requestId: string,
  error: ProtocolError,
): unknown {
  return {
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  };
}

export function createArtifactSelectFileResponse(
  requestId: string,
  grant: FileGrant | null,
): ArtifactSelectFileResponse {
  return artifactSelectFileResponseSchema.parse({
    ok: true,
    operation: ARTIFACT_SELECT_FILE_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result: { grant },
  });
}

export function createArtifactSelectFileErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactSelectFileResponse {
  return artifactSelectFileResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_SELECT_FILE_OPERATION, requestId, error),
  );
}

export function createArtifactImportErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactImportResponse {
  return artifactImportResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_IMPORT_OPERATION, requestId, error),
  );
}

export function createArtifactListErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactListResponse {
  return artifactListResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_LIST_OPERATION, requestId, error),
  );
}

export function createArtifactReadImagePreviewErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactReadImagePreviewResponse {
  return artifactReadImagePreviewResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_READ_IMAGE_PREVIEW_OPERATION, requestId, error),
  );
}

export function createArtifactReadMediaPreviewErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactReadMediaPreviewResponse {
  return artifactReadMediaPreviewResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_READ_MEDIA_PREVIEW_OPERATION, requestId, error),
  );
}

export function createArtifactTrashErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactTrashResponse {
  return artifactTrashResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_TRASH_OPERATION, requestId, error),
  );
}

export function createArtifactRestoreErrorResponse(
  requestId: string,
  error: ProtocolError,
): ArtifactRestoreResponse {
  return artifactRestoreResponseSchema.parse(
    createArtifactErrorResponse(ARTIFACT_RESTORE_OPERATION, requestId, error),
  );
}
