import { z } from 'zod';

import { canonKindSchema, canonScopeSchema } from './narrative';
import { projectContentTypeSchema, projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION =
  'creativeClassification.getSnapshot' as const;
export const NARRATIVE_SET_CLASSIFICATION_OPERATION = 'narrative.setClassification' as const;

export const CREATIVE_CLASSIFICATION_GET_SNAPSHOT_CHANNEL =
  'narrativeos:creative-classification:get-snapshot' as const;
export const NARRATIVE_SET_CLASSIFICATION_CHANNEL =
  'narrativeos:narrative:set-classification' as const;

export const CORE_CREATIVE_VOCABULARY_RELEASE_ID = 'nos.core.creative:v1' as const;

export const classificationDimensionIdSchema = z.enum([
  'delivery.content_form',
  'narrative.genre',
  'narrative.setting',
  'narrative.story_era',
  'narrative.tone',
  'narrative.world_mode',
  'visual.medium',
]);
export const classificationOwnerContextSchema = z.enum([
  'narrative',
  'production',
  'workspace-project',
]);
export const classificationTermStatusSchema = z.enum([
  'deprecated',
  'draft',
  'published',
  'review',
  'revoked',
]);
export const classificationTermIdSchema = z
  .string()
  .min(5)
  .max(160)
  .regex(
    /^(?:nos\.(?:delivery|narrative|visual)\.[a-z0-9_]+\.[a-z0-9_]+|project:[0-9a-f-]+:[a-z0-9_.-]+)$/u,
  );
export const vocabularyReleaseIdSchema = z.string().min(5).max(120);

export const classificationTermDefinitionSchema = z
  .object({
    aliases: z.array(z.string().trim().min(1).max(80)).max(20),
    broaderTermIds: z.array(classificationTermIdSchema).max(20),
    canonicalKey: z
      .string()
      .regex(/^[a-z0-9_]+$/u)
      .max(80),
    description: z.string().trim().min(1).max(500),
    dimensionId: classificationDimensionIdSchema,
    label: z.string().trim().min(1).max(80),
    ownerContext: classificationOwnerContextSchema,
    replacementTermIds: z.array(classificationTermIdSchema).max(20),
    status: classificationTermStatusSchema,
    termId: classificationTermIdSchema,
  })
  .strict();

export const creativeVocabularyReleaseSchema = z
  .object({
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    packageId: z.literal('nos.core.creative'),
    publishedAt: z.iso.datetime(),
    schemaVersion: z.literal(1),
    status: z.literal('published'),
    terms: z.array(classificationTermDefinitionSchema).min(1).max(200),
    version: z.literal(1),
    vocabularyReleaseId: z.literal(CORE_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict();

export const deliveryClassificationCompatibilitySchema = z
  .object({
    contentFormTermId: classificationTermIdSchema,
    contentType: projectContentTypeSchema,
    inferredDimensionIds: z.array(classificationDimensionIdSchema).length(0),
    source: z.literal('project-content-type-compatibility'),
    vocabularyReleaseId: z.literal(CORE_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict();

function uniqueTermIds(maximum: number) {
  return z
    .array(classificationTermIdSchema)
    .max(maximum)
    .refine((values) => new Set(values).size === values.length, 'Term IDs must be unique.');
}

export const narrativeClassificationSelectionSchema = z
  .object({
    primaryGenreTermId: classificationTermIdSchema.nullable(),
    secondaryGenreTermIds: uniqueTermIds(8),
    settingTermIds: uniqueTermIds(12),
    storyEraTermId: classificationTermIdSchema,
    toneTermIds: uniqueTermIds(8),
    worldModeTermId: classificationTermIdSchema,
  })
  .strict()
  .superRefine((selection, context) => {
    if (
      selection.primaryGenreTermId !== null &&
      selection.secondaryGenreTermIds.includes(selection.primaryGenreTermId)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Primary Genre cannot also be a Secondary Genre.',
        path: ['secondaryGenreTermIds'],
      });
    }
  });

export const classificationChangeItemSchema = z
  .object({
    dimensionId: classificationDimensionIdSchema,
    newTermIds: z.array(classificationTermIdSchema).max(20),
    oldTermIds: z.array(classificationTermIdSchema).max(20),
  })
  .strict();

export const classificationChangeSetSchema = z
  .object({
    canonScopeId: z.uuid(),
    changeItems: z.array(classificationChangeItemSchema).min(1).max(20),
    changeSetId: z.uuid(),
    createdAt: z.iso.datetime(),
    newClassificationVersionId: z.uuid(),
    oldClassificationVersionId: z.uuid().nullable(),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const classificationImpactAreaSchema = z.enum([
  'characters',
  'dramatic-obligations',
  'locations',
  'music-and-tone',
  'plot-and-climax',
  'prompts',
  'retrieval',
  'scenes',
  'story-baseline',
  'story-design',
  'visual-development',
]);
export const classificationImpactItemSchema = z
  .object({
    area: classificationImpactAreaSchema,
    reason: z.string().trim().min(1).max(240),
    requiresReview: z.boolean(),
    severity: z.enum(['advisory', 'review']),
  })
  .strict();
export const classificationImpactAssessmentSchema = z
  .object({
    changeSetId: z.uuid(),
    createdAt: z.iso.datetime(),
    impactAssessmentId: z.uuid(),
    items: z.array(classificationImpactItemSchema).min(1).max(30),
  })
  .strict();

export const narrativeClassificationVersionSchema = z
  .object({
    canonKind: canonKindSchema,
    canonScopeId: z.uuid(),
    changeSet: classificationChangeSetSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    impactAssessment: classificationImpactAssessmentSchema,
    narrativeClassificationVersionId: z.uuid(),
    narrativeProjectId: z.uuid(),
    provenance: z.literal('user-confirmed'),
    reason: z.string().trim().min(1).max(500),
    reviewStatus: z.literal('accepted'),
    selection: narrativeClassificationSelectionSchema,
    version: z.number().int().min(1),
    vocabularyReleaseId: z.literal(CORE_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict();

export const narrativeClassificationScopeSnapshotSchema = z
  .object({
    canonScope: canonScopeSchema,
    currentClassification: narrativeClassificationVersionSchema.nullable(),
  })
  .strict();

export const creativeClassificationSnapshotSchema = z
  .object({
    composedAt: z.iso.datetime(),
    delivery: deliveryClassificationCompatibilitySchema,
    narrative: z.discriminatedUnion('state', [
      z
        .object({ scopes: z.array(z.never()).length(0), state: z.literal('not_initialized') })
        .strict(),
      z
        .object({
          scopes: z.array(narrativeClassificationScopeSnapshotSchema).min(1).max(101),
          state: z.literal('ready'),
        })
        .strict(),
    ]),
    projectId: projectIdSchema,
    schemaVersion: z.literal(1),
    snapshotHash: z.string().regex(/^[a-f0-9]{64}$/u),
    visual: z.object({ state: z.literal('not_configured') }).strict(),
    vocabularyRelease: creativeVocabularyReleaseSchema,
  })
  .strict();

function requestSchema<T extends z.ZodRawShape>(operation: string, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

export const creativeClassificationGetSnapshotRequestSchema = requestSchema(
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
  { projectId: projectIdSchema },
);
export const narrativeSetClassificationRequestSchema = requestSchema(
  NARRATIVE_SET_CLASSIFICATION_OPERATION,
  {
    canonScopeId: z.uuid(),
    expectedCurrentVersionId: z.uuid().nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    selection: narrativeClassificationSelectionSchema,
    vocabularyReleaseId: z.literal(CORE_CREATIVE_VOCABULARY_RELEASE_ID),
  },
);

function responseSchema<T extends string, R extends z.ZodType>(operation: T, resultSchema: R) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: resultSchema,
      })
      .strict(),
    z
      .object({
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
  ]);
}

export const creativeClassificationGetSnapshotResponseSchema = responseSchema(
  CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
  creativeClassificationSnapshotSchema,
);
export const narrativeSetClassificationResponseSchema = responseSchema(
  NARRATIVE_SET_CLASSIFICATION_OPERATION,
  narrativeClassificationVersionSchema,
);

export type ClassificationDimensionId = z.infer<typeof classificationDimensionIdSchema>;
export type ClassificationTermDefinition = z.infer<typeof classificationTermDefinitionSchema>;
export type ClassificationTermId = z.infer<typeof classificationTermIdSchema>;
export type CreativeClassificationGetSnapshotRequest = z.infer<
  typeof creativeClassificationGetSnapshotRequestSchema
>;
export type CreativeClassificationResponse =
  | z.infer<typeof creativeClassificationGetSnapshotResponseSchema>
  | z.infer<typeof narrativeSetClassificationResponseSchema>;
export type CreativeClassificationSnapshot = z.infer<typeof creativeClassificationSnapshotSchema>;
export type CreativeVocabularyRelease = z.infer<typeof creativeVocabularyReleaseSchema>;
export type NarrativeClassificationSelection = z.infer<
  typeof narrativeClassificationSelectionSchema
>;
export type NarrativeClassificationScopeSnapshot = z.infer<
  typeof narrativeClassificationScopeSnapshotSchema
>;
export type NarrativeClassificationVersion = z.infer<typeof narrativeClassificationVersionSchema>;
export type NarrativeSetClassificationRequest = z.infer<
  typeof narrativeSetClassificationRequestSchema
>;

export function createCreativeClassificationGetSnapshotRequest(
  requestId: string,
  projectId: string,
): CreativeClassificationGetSnapshotRequest {
  return creativeClassificationGetSnapshotRequestSchema.parse({
    operation: CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeSetClassificationRequest(
  requestId: string,
  payload: NarrativeSetClassificationRequest['payload'],
): NarrativeSetClassificationRequest {
  return narrativeSetClassificationRequestSchema.parse({
    operation: NARRATIVE_SET_CLASSIFICATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createCreativeClassificationErrorResponse(
  operation:
    | typeof CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION
    | typeof NARRATIVE_SET_CLASSIFICATION_OPERATION,
  requestId: string,
  error: ProtocolError,
): CreativeClassificationResponse {
  const schema =
    operation === CREATIVE_CLASSIFICATION_GET_SNAPSHOT_OPERATION
      ? creativeClassificationGetSnapshotResponseSchema
      : narrativeSetClassificationResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
