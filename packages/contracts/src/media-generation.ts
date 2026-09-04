import { z } from 'zod';

import { artifactIdSchema, artifactMediaTypeSchema, artifactSha256Schema } from './artifact';
import { projectIdSchema } from './project';

const stableIdSchema = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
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
    baseUrl: z.url(),
    capabilitySnapshot: jsonObjectSchema,
    connectorType: mediaGenerationConnectorTypeSchema,
    createdAt: z.iso.datetime(),
    credentialConfigured: z.boolean(),
    deploymentMode: mediaGenerationDeploymentModeSchema,
    id: stableIdSchema,
    isDefault: z.boolean(),
    lastCheckedAt: z.iso.datetime().nullable(),
    name: boundedText(120),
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
