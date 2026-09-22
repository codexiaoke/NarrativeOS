import { z } from 'zod';

import { artifactIdSchema, artifactMediaTypeSchema, artifactSha256Schema } from './artifact';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const MEDIA_GENERATION_GET_WORKSPACE_OPERATION = 'mediaGeneration.getWorkspace' as const;
export const MEDIA_GENERATION_SAVE_CONNECTION_OPERATION = 'mediaGeneration.saveConnection' as const;
export const MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION =
  'mediaGeneration.markConnectionChecked' as const;
export const MEDIA_GENERATION_TEST_CONNECTION_OPERATION = 'mediaGeneration.testConnection' as const;
export const MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION =
  'mediaGeneration.savePromptTemplate' as const;
export const MEDIA_GENERATION_SAVE_PRESET_OPERATION = 'mediaGeneration.savePreset' as const;
export const MEDIA_GENERATION_CREATE_JOB_OPERATION = 'mediaGeneration.createJob' as const;
export const MEDIA_GENERATION_CANCEL_JOB_OPERATION = 'mediaGeneration.cancelJob' as const;
export const MEDIA_GENERATION_RETRY_JOB_OPERATION = 'mediaGeneration.retryJob' as const;
export const MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION = 'mediaGeneration.adoptCandidate' as const;

export const MEDIA_GENERATION_GET_WORKSPACE_CHANNEL =
  'narrativeos:media-generation:get-workspace' as const;
export const MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL =
  'narrativeos:media-generation:save-connection' as const;
export const MEDIA_GENERATION_TEST_CONNECTION_CHANNEL =
  'narrativeos:media-generation:test-connection' as const;
export const MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL =
  'narrativeos:media-generation:save-prompt-template' as const;
export const MEDIA_GENERATION_SAVE_PRESET_CHANNEL =
  'narrativeos:media-generation:save-preset' as const;
export const MEDIA_GENERATION_CREATE_JOB_CHANNEL =
  'narrativeos:media-generation:create-job' as const;
export const MEDIA_GENERATION_CANCEL_JOB_CHANNEL =
  'narrativeos:media-generation:cancel-job' as const;
export const MEDIA_GENERATION_RETRY_JOB_CHANNEL = 'narrativeos:media-generation:retry-job' as const;
export const MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL =
  'narrativeos:media-generation:adopt-candidate' as const;

const stableIdSchema = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);

function parseHttpEndpoint(value: string): {
  readonly hasCredentials: boolean;
  readonly hasFragment: boolean;
  readonly hostname: string;
  readonly protocol: 'http:' | 'https:' | null;
} {
  const match = /^(https?):\/\/([^/?#]+)/iu.exec(value);
  if (match === null) {
    return {
      hasCredentials: false,
      hasFragment: value.includes('#'),
      hostname: '',
      protocol: null,
    };
  }
  const authority = match[2] ?? '';
  const hostAndPort = authority.split('@').at(-1) ?? '';
  const hostname = hostAndPort.startsWith('[')
    ? (hostAndPort.slice(1).split(']')[0] ?? '')
    : (hostAndPort.split(':')[0] ?? '');
  return {
    hasCredentials: authority.includes('@'),
    hasFragment: value.includes('#'),
    hostname: hostname.toLowerCase(),
    protocol: match[1]?.toLowerCase() === 'http' ? 'http:' : 'https:',
  };
}

export const comfyUiUpstreamEndpointSchema = z
  .url()
  .max(2_048)
  .transform((value, context) => {
    const endpoint = parseHttpEndpoint(value);
    if (endpoint.hasCredentials || endpoint.hasFragment) {
      context.addIssue({ code: 'custom', message: '连接地址不能包含凭据或片段。' });
      return z.NEVER;
    }
    if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
      context.addIssue({
        code: 'custom',
        message: '生成服务地址必须使用 HTTP 或 HTTPS。',
      });
      return z.NEVER;
    }
    return value.replace(/\/$/u, '');
  });
export const comfyUiProxyEndpointSchema = z
  .url()
  .max(2_048)
  .transform((value, context) => {
    const endpoint = parseHttpEndpoint(value);
    const loopback = ['127.0.0.1', '::1', 'localhost'].includes(endpoint.hostname);
    if (endpoint.hasCredentials || endpoint.hasFragment) {
      context.addIssue({ code: 'custom', message: '代理地址不能包含凭据或片段。' });
      return z.NEVER;
    }
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback)) {
      context.addIssue({
        code: 'custom',
        message: '远程代理必须使用 HTTPS，只有本机回环代理可使用 HTTP。',
      });
      return z.NEVER;
    }
    return value.replace(/\/$/u, '');
  });
export const mediaGenerationApiTokenSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_000)
  .regex(/^[\x21-\x7e]+$/u, '访问令牌只能包含可打印的 ASCII 字符。');
const jsonObjectSchema = z.record(z.string(), z.json());

export const mediaGenerationConnectorTypeSchema = z.literal('comfyui');
export const mediaGenerationDeploymentModeSchema = z.enum([
  'local',
  'managed_cloud',
  'remote_self_hosted',
]);
export const mediaGenerationConnectionStatusSchema = z.enum([
  'available',
  'unavailable',
  'unverified',
]);
export const mediaGenerationTargetTypeSchema = z.enum([
  'character',
  'prop',
  'scene',
  'storyboard_panel',
]);
export const mediaGenerationMediaKindSchema = z.enum(['audio', 'image', 'video']);
export const mediaGenerationJobStatusSchema = z.enum([
  'canceling',
  'canceled',
  'collecting',
  'completed',
  'failed',
  'preparing',
  'queued',
  'reconnect_required',
  'running',
  'submitted',
  'unknown',
]);
export const mediaGenerationCandidateStatusSchema = z.enum(['adopted', 'pending', 'rejected']);
export const mediaGenerationAssetStateSchema = z.enum(['active', 'archived']);
export const mediaGenerationPromptScopeSchema = z.enum([
  'character',
  'prop',
  'scene',
  'storyboard',
]);

export const mediaGenerationConnectionSchema = z
  .object({
    baseUrl: comfyUiUpstreamEndpointSchema,
    capabilitySnapshot: jsonObjectSchema,
    connectorType: mediaGenerationConnectorTypeSchema,
    createdAt: z.iso.datetime(),
    credentialConfigured: z.boolean(),
    deploymentMode: mediaGenerationDeploymentModeSchema,
    id: stableIdSchema,
    isDefault: z.boolean(),
    lastCheckedAt: z.iso.datetime().nullable(),
    name: boundedText(120),
    proxyUrl: comfyUiProxyEndpointSchema,
    status: mediaGenerationConnectionStatusSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();

export const mediaPromptTemplateVersionSchema = z
  .object({
    changeSummary: boundedText(1_000),
    createdAt: z.iso.datetime(),
    negativeTemplate: z.string().trim().max(100_000),
    parentVersionId: stableIdSchema.nullable(),
    positiveTemplate: boundedText(100_000),
    projectTypeConstraints: jsonObjectSchema,
    variableSchema: jsonObjectSchema,
    version: z.number().int().min(1),
    versionId: stableIdSchema,
  })
  .strict();

export const mediaPromptTemplateSchema = z
  .object({
    createdAt: z.iso.datetime(),
    current: mediaPromptTemplateVersionSchema,
    id: stableIdSchema,
    locale: z.enum(['zh-CN', 'zh-TW']),
    mediaKind: mediaGenerationMediaKindSchema,
    name: boundedText(120),
    projectId: projectIdSchema,
    scope: mediaGenerationPromptScopeSchema,
    sourceType: z.enum(['builtin', 'user']),
    updatedAt: z.iso.datetime(),
  })
  .strict();

export const mediaGenerationPresetVersionSchema = z
  .object({
    changeSummary: boundedText(1_000),
    connectionId: stableIdSchema.nullable(),
    createdAt: z.iso.datetime(),
    defaultParameters: jsonObjectSchema,
    parentVersionId: stableIdSchema.nullable(),
    promptTemplateVersionId: stableIdSchema,
    supportedTargetTypes: z.array(mediaGenerationTargetTypeSchema).min(1).max(4),
    version: z.number().int().min(1),
    versionId: stableIdSchema,
    workflowProfileVersionId: stableIdSchema.nullable(),
  })
  .strict();

export const mediaGenerationPresetSchema = z
  .object({
    createdAt: z.iso.datetime(),
    current: mediaGenerationPresetVersionSchema,
    id: stableIdSchema,
    mediaKind: mediaGenerationMediaKindSchema,
    name: boundedText(120),
    projectId: projectIdSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();

export const mediaGenerationAttemptSchema = z
  .object({
    attemptNumber: z.number().int().min(1),
    errorCode: boundedText(120).nullable(),
    errorMessage: boundedText(2_000).nullable(),
    externalJobId: boundedText(240).nullable(),
    externalMetadata: jsonObjectSchema,
    finishedAt: z.iso.datetime().nullable(),
    id: stableIdSchema,
    jobId: stableIdSchema,
    progress: z.number().min(0).max(1),
    startedAt: z.iso.datetime(),
    status: mediaGenerationJobStatusSchema,
  })
  .strict();

export const mediaGenerationCandidateSchema = z
  .object({
    artifactId: artifactIdSchema,
    createdAt: z.iso.datetime(),
    height: z.number().int().min(1).max(65_536).nullable(),
    id: stableIdSchema,
    jobId: stableIdSchema,
    mediaKind: mediaGenerationMediaKindSchema,
    mediaType: artifactMediaTypeSchema,
    ordinal: z.number().int().min(0).max(9_999),
    sha256: artifactSha256Schema,
    status: mediaGenerationCandidateStatusSchema,
    width: z.number().int().min(1).max(65_536).nullable(),
  })
  .strict();

export const mediaAssetVersionSchema = z
  .object({
    artifactId: artifactIdSchema,
    candidateId: stableIdSchema,
    createdAt: z.iso.datetime(),
    generationSnapshot: jsonObjectSchema,
    id: stableIdSchema,
    parentVersionId: stableIdSchema.nullable(),
    version: z.number().int().min(1),
  })
  .strict();

export const mediaAssetSchema = z
  .object({
    createdAt: z.iso.datetime(),
    current: mediaAssetVersionSchema,
    id: stableIdSchema,
    mediaKind: mediaGenerationMediaKindSchema,
    name: boundedText(255),
    projectId: projectIdSchema,
    state: mediaGenerationAssetStateSchema,
    updatedAt: z.iso.datetime(),
    versions: z.array(mediaAssetVersionSchema).max(10_000).optional(),
  })
  .strict();

export const mediaAssetBindingSchema = z
  .object({
    assetId: stableIdSchema,
    boundAt: z.iso.datetime(),
    id: stableIdSchema,
    isPrimary: z.boolean(),
    projectId: projectIdSchema,
    role: boundedText(120),
    targetId: boundedText(240),
    targetType: mediaGenerationTargetTypeSchema,
  })
  .strict();

export const mediaGenerationJobSchema = z
  .object({
    attempts: z.array(mediaGenerationAttemptSchema).max(100),
    candidates: z.array(mediaGenerationCandidateSchema).max(1_000),
    connectorType: mediaGenerationConnectorTypeSchema,
    contextSnapshot: jsonObjectSchema,
    createdAt: z.iso.datetime(),
    effectiveNegativePrompt: z.string().trim().max(100_000),
    effectivePositivePrompt: boundedText(100_000),
    finishedAt: z.iso.datetime().nullable(),
    id: stableIdSchema,
    parametersSnapshot: jsonObjectSchema,
    presetVersionId: stableIdSchema,
    projectId: projectIdSchema,
    role: boundedText(120),
    status: mediaGenerationJobStatusSchema,
    targetId: boundedText(240),
    targetType: mediaGenerationTargetTypeSchema,
    updatedAt: z.iso.datetime(),
    workflowProfileVersionId: stableIdSchema,
  })
  .strict();

export const mediaGenerationWorkspaceSchema = z
  .object({
    assets: z.array(mediaAssetSchema).max(10_000),
    bindings: z.array(mediaAssetBindingSchema).max(20_000),
    connections: z.array(mediaGenerationConnectionSchema).max(100),
    jobs: z.array(mediaGenerationJobSchema).max(1_000),
    presets: z.array(mediaGenerationPresetSchema).max(1_000),
    projectId: projectIdSchema,
    promptTemplates: z.array(mediaPromptTemplateSchema).max(1_000),
  })
  .strict();

const requestBaseShape = {
  protocolVersion: protocolVersionSchema,
  requestId: requestIdSchema,
};

function requestSchema<O extends string, P extends z.ZodType>(operation: O, payload: P) {
  return z
    .object({
      ...requestBaseShape,
      operation: z.literal(operation),
      payload,
    })
    .strict();
}

function responseSchema<O extends string, R extends z.ZodType>(operation: O, result: R) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ...requestBaseShape,
        ok: z.literal(true),
        operation: z.literal(operation),
        result,
      })
      .strict(),
    z
      .object({
        ...requestBaseShape,
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
      })
      .strict(),
  ]);
}

const getWorkspacePayloadSchema = z.object({ projectId: projectIdSchema }).strict();
const saveConnectionPayloadSchema = z
  .object({
    baseUrl: comfyUiUpstreamEndpointSchema,
    credentialRef: boundedText(240).nullable(),
    deploymentMode: mediaGenerationDeploymentModeSchema,
    expectedUpdatedAt: z.iso.datetime().nullable(),
    id: stableIdSchema.optional(),
    isDefault: z.boolean(),
    name: boundedText(120),
    proxyUrl: comfyUiProxyEndpointSchema,
  })
  .strict();
export const mediaGenerationSaveConnectionIpcPayloadSchema = saveConnectionPayloadSchema
  .omit({ credentialRef: true })
  .extend({ apiToken: mediaGenerationApiTokenSchema.optional() })
  .strict();
export const mediaGenerationTestConnectionIpcPayloadSchema = z
  .object({ connectionId: stableIdSchema, projectId: projectIdSchema })
  .strict();
const markConnectionCheckedPayloadSchema = z
  .object({
    capabilitySnapshot: jsonObjectSchema,
    connectionId: stableIdSchema,
    status: mediaGenerationConnectionStatusSchema.extract(['available', 'unavailable']),
  })
  .strict();
const savePromptTemplatePayloadSchema = z
  .object({
    changeSummary: boundedText(1_000),
    expectedCurrentVersionId: stableIdSchema.nullable(),
    id: stableIdSchema.optional(),
    locale: z.enum(['zh-CN', 'zh-TW']),
    mediaKind: mediaGenerationMediaKindSchema,
    name: boundedText(120),
    negativeTemplate: z.string().trim().max(100_000),
    positiveTemplate: boundedText(100_000),
    projectId: projectIdSchema,
    projectTypeConstraints: jsonObjectSchema,
    scope: mediaGenerationPromptScopeSchema,
    variableSchema: jsonObjectSchema,
  })
  .strict();
const savePresetPayloadSchema = z
  .object({
    changeSummary: boundedText(1_000),
    connectionId: stableIdSchema.nullable(),
    defaultParameters: jsonObjectSchema,
    expectedCurrentVersionId: stableIdSchema.nullable(),
    id: stableIdSchema.optional(),
    mediaKind: mediaGenerationMediaKindSchema,
    name: boundedText(120),
    projectId: projectIdSchema,
    promptTemplateVersionId: stableIdSchema,
    supportedTargetTypes: z.array(mediaGenerationTargetTypeSchema).min(1).max(4),
    workflowProfileVersionId: stableIdSchema.nullable(),
  })
  .strict();
const createJobPayloadSchema = z
  .object({
    contextSnapshot: jsonObjectSchema,
    effectiveNegativePrompt: z.string().trim().max(100_000),
    effectivePositivePrompt: boundedText(100_000),
    idempotencyKey: idempotencyKeySchema,
    parametersSnapshot: jsonObjectSchema,
    presetVersionId: stableIdSchema,
    projectId: projectIdSchema,
    role: boundedText(120),
    targetId: boundedText(240),
    targetType: mediaGenerationTargetTypeSchema,
  })
  .strict();
const cancelJobPayloadSchema = z
  .object({ jobId: stableIdSchema, projectId: projectIdSchema })
  .strict();
const retryJobPayloadSchema = cancelJobPayloadSchema;
const adoptCandidatePayloadSchema = z
  .object({
    assetId: stableIdSchema.nullable(),
    assetName: boundedText(255),
    candidateId: stableIdSchema,
    isPrimary: z.boolean(),
    projectId: projectIdSchema,
    role: boundedText(120),
    targetId: boundedText(240),
    targetType: mediaGenerationTargetTypeSchema,
  })
  .strict();

export const mediaGenerationGetWorkspaceRequestSchema = requestSchema(
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  getWorkspacePayloadSchema,
);
export const mediaGenerationGetWorkspaceResponseSchema = responseSchema(
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  mediaGenerationWorkspaceSchema,
);
export const mediaGenerationSaveConnectionRequestSchema = requestSchema(
  MEDIA_GENERATION_SAVE_CONNECTION_OPERATION,
  saveConnectionPayloadSchema,
);
export const mediaGenerationSaveConnectionResponseSchema = responseSchema(
  MEDIA_GENERATION_SAVE_CONNECTION_OPERATION,
  mediaGenerationConnectionSchema,
);
export const mediaGenerationTestConnectionResponseSchema = responseSchema(
  MEDIA_GENERATION_TEST_CONNECTION_OPERATION,
  mediaGenerationConnectionSchema,
);
export const mediaGenerationMarkConnectionCheckedRequestSchema = requestSchema(
  MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION,
  markConnectionCheckedPayloadSchema,
);
export const mediaGenerationMarkConnectionCheckedResponseSchema = responseSchema(
  MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION,
  mediaGenerationConnectionSchema,
);
export const mediaGenerationSavePromptTemplateRequestSchema = requestSchema(
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
  savePromptTemplatePayloadSchema,
);
export const mediaGenerationSavePromptTemplateResponseSchema = responseSchema(
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
  mediaPromptTemplateSchema,
);
export const mediaGenerationSavePresetRequestSchema = requestSchema(
  MEDIA_GENERATION_SAVE_PRESET_OPERATION,
  savePresetPayloadSchema,
);
export const mediaGenerationSavePresetResponseSchema = responseSchema(
  MEDIA_GENERATION_SAVE_PRESET_OPERATION,
  mediaGenerationPresetSchema,
);
export const mediaGenerationCreateJobRequestSchema = requestSchema(
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  createJobPayloadSchema,
);
export const mediaGenerationCreateJobResponseSchema = responseSchema(
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  mediaGenerationJobSchema,
);
export const mediaGenerationCancelJobRequestSchema = requestSchema(
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  cancelJobPayloadSchema,
);
export const mediaGenerationCancelJobResponseSchema = responseSchema(
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  mediaGenerationJobSchema,
);
export const mediaGenerationRetryJobRequestSchema = requestSchema(
  MEDIA_GENERATION_RETRY_JOB_OPERATION,
  retryJobPayloadSchema,
);
export const mediaGenerationRetryJobResponseSchema = responseSchema(
  MEDIA_GENERATION_RETRY_JOB_OPERATION,
  mediaGenerationJobSchema,
);
export const mediaGenerationAdoptCandidateRequestSchema = requestSchema(
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  adoptCandidatePayloadSchema,
);
export const mediaGenerationAdoptCandidateResponseSchema = responseSchema(
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  z.object({ asset: mediaAssetSchema, bindingId: stableIdSchema }).strict(),
);

export type MediaGenerationGetWorkspaceRequest = z.infer<
  typeof mediaGenerationGetWorkspaceRequestSchema
>;
export type MediaGenerationGetWorkspaceResponse = z.infer<
  typeof mediaGenerationGetWorkspaceResponseSchema
>;
export type MediaGenerationSaveConnectionRequest = z.infer<
  typeof mediaGenerationSaveConnectionRequestSchema
>;
export type MediaGenerationSaveConnectionResponse = z.infer<
  typeof mediaGenerationSaveConnectionResponseSchema
>;
export type MediaGenerationSaveConnectionIpcPayload = z.infer<
  typeof mediaGenerationSaveConnectionIpcPayloadSchema
>;
export type MediaGenerationTestConnectionIpcPayload = z.infer<
  typeof mediaGenerationTestConnectionIpcPayloadSchema
>;
export type MediaGenerationSavePromptTemplateRequest = z.infer<
  typeof mediaGenerationSavePromptTemplateRequestSchema
>;
export type MediaGenerationSavePromptTemplateResponse = z.infer<
  typeof mediaGenerationSavePromptTemplateResponseSchema
>;
export type MediaGenerationSavePresetRequest = z.infer<
  typeof mediaGenerationSavePresetRequestSchema
>;
export type MediaGenerationSavePresetResponse = z.infer<
  typeof mediaGenerationSavePresetResponseSchema
>;
export type MediaGenerationCreateJobRequest = z.infer<typeof mediaGenerationCreateJobRequestSchema>;
export type MediaGenerationCreateJobResponse = z.infer<
  typeof mediaGenerationCreateJobResponseSchema
>;
export type MediaGenerationCancelJobRequest = z.infer<typeof mediaGenerationCancelJobRequestSchema>;
export type MediaGenerationCancelJobResponse = z.infer<
  typeof mediaGenerationCancelJobResponseSchema
>;
export type MediaGenerationRetryJobRequest = z.infer<typeof mediaGenerationRetryJobRequestSchema>;
export type MediaGenerationRetryJobResponse = z.infer<typeof mediaGenerationRetryJobResponseSchema>;
export type MediaGenerationAdoptCandidateRequest = z.infer<
  typeof mediaGenerationAdoptCandidateRequestSchema
>;
export type MediaGenerationAdoptCandidateResponse = z.infer<
  typeof mediaGenerationAdoptCandidateResponseSchema
>;

export function createMediaGenerationGetWorkspaceRequest(
  requestId: string,
  projectId: string,
): MediaGenerationGetWorkspaceRequest {
  return mediaGenerationGetWorkspaceRequestSchema.parse({
    operation: MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationSaveConnectionRequest(
  requestId: string,
  payload: MediaGenerationSaveConnectionRequest['payload'],
): MediaGenerationSaveConnectionRequest {
  return mediaGenerationSaveConnectionRequestSchema.parse({
    operation: MEDIA_GENERATION_SAVE_CONNECTION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationMarkConnectionCheckedRequest(
  requestId: string,
  payload: z.infer<typeof markConnectionCheckedPayloadSchema>,
) {
  return mediaGenerationMarkConnectionCheckedRequestSchema.parse({
    operation: MEDIA_GENERATION_MARK_CONNECTION_CHECKED_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationSavePromptTemplateRequest(
  requestId: string,
  payload: MediaGenerationSavePromptTemplateRequest['payload'],
): MediaGenerationSavePromptTemplateRequest {
  return mediaGenerationSavePromptTemplateRequestSchema.parse({
    operation: MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationSavePresetRequest(
  requestId: string,
  payload: MediaGenerationSavePresetRequest['payload'],
): MediaGenerationSavePresetRequest {
  return mediaGenerationSavePresetRequestSchema.parse({
    operation: MEDIA_GENERATION_SAVE_PRESET_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationCreateJobRequest(
  requestId: string,
  payload: MediaGenerationCreateJobRequest['payload'],
): MediaGenerationCreateJobRequest {
  return mediaGenerationCreateJobRequestSchema.parse({
    operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationCancelJobRequest(
  requestId: string,
  payload: MediaGenerationCancelJobRequest['payload'],
): MediaGenerationCancelJobRequest {
  return mediaGenerationCancelJobRequestSchema.parse({
    operation: MEDIA_GENERATION_CANCEL_JOB_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationRetryJobRequest(
  requestId: string,
  payload: MediaGenerationRetryJobRequest['payload'],
): MediaGenerationRetryJobRequest {
  return mediaGenerationRetryJobRequestSchema.parse({
    operation: MEDIA_GENERATION_RETRY_JOB_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createMediaGenerationAdoptCandidateRequest(
  requestId: string,
  payload: MediaGenerationAdoptCandidateRequest['payload'],
): MediaGenerationAdoptCandidateRequest {
  return mediaGenerationAdoptCandidateRequestSchema.parse({
    operation: MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export type MediaAsset = z.infer<typeof mediaAssetSchema>;
export type MediaAssetBinding = z.infer<typeof mediaAssetBindingSchema>;
export type MediaAssetVersion = z.infer<typeof mediaAssetVersionSchema>;
export type MediaGenerationAttempt = z.infer<typeof mediaGenerationAttemptSchema>;
export type MediaGenerationCandidate = z.infer<typeof mediaGenerationCandidateSchema>;
export type MediaGenerationConnection = z.infer<typeof mediaGenerationConnectionSchema>;
export type MediaGenerationDeploymentMode = z.infer<typeof mediaGenerationDeploymentModeSchema>;
export type MediaGenerationJob = z.infer<typeof mediaGenerationJobSchema>;
export type MediaGenerationJobStatus = z.infer<typeof mediaGenerationJobStatusSchema>;
export type MediaGenerationMediaKind = z.infer<typeof mediaGenerationMediaKindSchema>;
export type MediaGenerationPreset = z.infer<typeof mediaGenerationPresetSchema>;
export type MediaGenerationPresetVersion = z.infer<typeof mediaGenerationPresetVersionSchema>;
export type MediaGenerationTargetType = z.infer<typeof mediaGenerationTargetTypeSchema>;
export type MediaGenerationWorkspace = z.infer<typeof mediaGenerationWorkspaceSchema>;
export type MediaPromptTemplate = z.infer<typeof mediaPromptTemplateSchema>;
export type MediaPromptTemplateVersion = z.infer<typeof mediaPromptTemplateVersionSchema>;

// Desktop intent endpoint: runtime resolves workflow, reference and prompt versions.
export const MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL =
  'narrativeos:media-generation:generate-character' as const;
export const MEDIA_GENERATION_GENERATE_CHARACTER_OPERATION =
  'mediaGeneration.generateCharacter' as const;
export const mediaGenerationGenerateCharacterRequestSchema = requestSchema(
  MEDIA_GENERATION_GENERATE_CHARACTER_OPERATION,
  z
    .object({
      projectId: projectIdSchema,
      character: boundedText(120),
      role: boundedText(120),
      regenerate: z.boolean().default(false),
      requestKey: idempotencyKeySchema,
    })
    .strict(),
);
export const mediaGenerationGenerateCharacterResponseSchema = responseSchema(
  MEDIA_GENERATION_GENERATE_CHARACTER_OPERATION,
  z.object({ jobId: z.uuid() }).strict(),
);
export type MediaGenerationGenerateCharacterRequest = z.infer<
  typeof mediaGenerationGenerateCharacterRequestSchema
>;
