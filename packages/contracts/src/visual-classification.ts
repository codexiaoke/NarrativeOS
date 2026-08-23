import { z } from 'zod';

import {
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  classificationTermDefinitionSchema,
  classificationTermIdSchema,
} from './classification-vocabulary';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION =
  'production.setVisualClassification' as const;
export const PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION =
  'production.getVisualClassification' as const;
export const PRODUCTION_SET_VISUAL_CLASSIFICATION_CHANNEL =
  'narrativeos:production:set-visual-classification' as const;
export const PRODUCTION_GET_VISUAL_CLASSIFICATION_CHANNEL =
  'narrativeos:production:get-visual-classification' as const;

const stableIdSchema = z.uuid();
export const visualClassificationDimensionIdSchema = z.enum([
  'visual.medium',
  'visual.style_family',
  'visual.render_technique',
  'visual.motion_style',
  'visual.realism_level',
  'visual.palette_mood',
]);

function uniqueTermIds(maximum: number) {
  return z
    .array(classificationTermIdSchema)
    .max(maximum)
    .refine((values) => new Set(values).size === values.length, 'Term IDs must be unique.');
}

export const visualVocabularyReleaseSchema = z
  .object({
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    packageId: z.literal('nos.core.visual'),
    publishedAt: z.iso.datetime(),
    schemaVersion: z.literal(1),
    status: z.literal('published'),
    terms: z.array(classificationTermDefinitionSchema).min(1).max(200),
    version: z.literal(1),
    vocabularyReleaseId: z.literal(VISUAL_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict();

export const visualClassificationSelectionSchema = z
  .object({
    motionStyleTermIds: uniqueTermIds(8),
    paletteMoodTermIds: uniqueTermIds(8),
    realismLevelTermId: classificationTermIdSchema,
    renderTechniqueTermIds: uniqueTermIds(8),
    styleFamilyTermIds: uniqueTermIds(8),
    visualMediumTermId: classificationTermIdSchema,
  })
  .strict();

export const visualClassificationDependencySchema = z
  .object({
    createdAt: z.iso.datetime(),
    dependencyKind: z.enum(['delivery_brief', 'script_release']),
    releaseId: stableIdSchema,
    releaseSequence: z.number().int().min(1),
    versionDependencyId: stableIdSchema,
  })
  .strict();

export const visualClassificationChangeItemSchema = z
  .object({
    dimensionId: visualClassificationDimensionIdSchema,
    newTermIds: z.array(classificationTermIdSchema).max(20),
    oldTermIds: z.array(classificationTermIdSchema).max(20),
  })
  .strict();

export const visualClassificationChangeSetSchema = z
  .object({
    changeItems: z.array(visualClassificationChangeItemSchema).min(1).max(6),
    changeSetId: stableIdSchema,
    createdAt: z.iso.datetime(),
    newVisualClassificationVersionId: stableIdSchema,
    oldVisualClassificationVersionId: stableIdSchema.nullable(),
    reason: z.string().trim().min(1).max(500),
    visualClassificationId: stableIdSchema,
  })
  .strict();

export const visualClassificationImpactAreaSchema = z.enum([
  'assets',
  'prompts',
  'quality-control',
  'storyboard',
  'visual-bible',
  'workflows',
]);
export const visualClassificationImpactItemSchema = z
  .object({
    area: visualClassificationImpactAreaSchema,
    reason: z.string().trim().min(1).max(240),
    requiresReview: z.boolean(),
    severity: z.enum(['advisory', 'review']),
  })
  .strict();
export const visualClassificationImpactAssessmentSchema = z
  .object({
    changeSetId: stableIdSchema,
    createdAt: z.iso.datetime(),
    impactAssessmentId: stableIdSchema,
    items: z.array(visualClassificationImpactItemSchema).min(1).max(20),
    ruleVersion: z.literal('nos.visual-classification.impact:v1'),
  })
  .strict();

export const visualClassificationVersionSchema = z
  .object({
    changeSet: visualClassificationChangeSetSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    deliveryBriefReleaseId: stableIdSchema,
    deliveryBriefReleaseSequence: z.number().int().min(1),
    dependencies: z.array(visualClassificationDependencySchema).length(2),
    impactAssessment: visualClassificationImpactAssessmentSchema,
    projectId: projectIdSchema,
    provenance: z.literal('user-confirmed'),
    reason: z.string().trim().min(1).max(500),
    reviewStatus: z.literal('accepted'),
    scriptReleaseId: stableIdSchema,
    scriptReleaseSequence: z.number().int().min(1),
    selection: visualClassificationSelectionSchema,
    version: z.number().int().min(1),
    visualClassificationId: stableIdSchema,
    visualClassificationVersionId: stableIdSchema,
    vocabularyReleaseId: z.literal(VISUAL_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict()
  .superRefine((version, context) => {
    for (const kind of ['delivery_brief', 'script_release'] as const) {
      if (
        version.dependencies.filter((dependency) => dependency.dependencyKind === kind).length !== 1
      ) {
        context.addIssue({
          code: 'custom',
          message: `Visual Classification requires exactly one ${kind} dependency.`,
          path: ['dependencies'],
        });
      }
    }
  });

export const visualClassificationCollectionSchema = z
  .object({
    currentVersionId: stableIdSchema.nullable(),
    items: z.array(visualClassificationVersionSchema).max(100),
    projectId: projectIdSchema,
    state: z.enum(['empty', 'ready']),
    vocabularyRelease: visualVocabularyReleaseSchema,
  })
  .strict()
  .superRefine((collection, context) => {
    if (collection.state === 'empty') {
      if (collection.currentVersionId !== null || collection.items.length !== 0) {
        context.addIssue({
          code: 'custom',
          message: 'An empty Visual Classification collection cannot contain versions.',
          path: ['state'],
        });
      }
      return;
    }

    if (collection.currentVersionId === null || collection.items.length === 0) {
      context.addIssue({
        code: 'custom',
        message: 'A ready Visual Classification collection must have items and a current version.',
        path: ['currentVersionId'],
      });
    }
  });

function requestSchema<T extends z.ZodRawShape, O extends string>(operation: O, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

function responseSchema<O extends string, R extends z.ZodType>(operation: O, result: R) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result,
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

export const productionSetVisualClassificationRequestSchema = requestSchema(
  PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION,
  {
    deliveryBriefReleaseId: stableIdSchema,
    expectedCurrentVersionId: stableIdSchema.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    scriptReleaseId: stableIdSchema,
    selection: visualClassificationSelectionSchema,
    vocabularyReleaseId: z.literal(VISUAL_CREATIVE_VOCABULARY_RELEASE_ID),
  },
);
export const productionGetVisualClassificationRequestSchema = requestSchema(
  PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
  { projectId: projectIdSchema, visualClassificationVersionId: stableIdSchema.nullable() },
);
export const productionSetVisualClassificationResponseSchema = responseSchema(
  PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION,
  visualClassificationVersionSchema,
);
export const productionGetVisualClassificationResponseSchema = responseSchema(
  PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
  visualClassificationCollectionSchema,
);

export type VisualVocabularyRelease = z.infer<typeof visualVocabularyReleaseSchema>;
export type VisualClassificationSelection = z.infer<typeof visualClassificationSelectionSchema>;
export type VisualClassificationVersion = z.infer<typeof visualClassificationVersionSchema>;
export type VisualClassificationCollection = z.infer<typeof visualClassificationCollectionSchema>;
export type ProductionSetVisualClassificationRequest = z.infer<
  typeof productionSetVisualClassificationRequestSchema
>;
export type ProductionGetVisualClassificationRequest = z.infer<
  typeof productionGetVisualClassificationRequestSchema
>;
export type VisualClassificationResponse =
  | z.infer<typeof productionSetVisualClassificationResponseSchema>
  | z.infer<typeof productionGetVisualClassificationResponseSchema>;

export function createProductionSetVisualClassificationRequest(
  requestId: string,
  payload: ProductionSetVisualClassificationRequest['payload'],
): ProductionSetVisualClassificationRequest {
  return productionSetVisualClassificationRequestSchema.parse({
    operation: PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetVisualClassificationRequest(
  requestId: string,
  payload: ProductionGetVisualClassificationRequest['payload'],
): ProductionGetVisualClassificationRequest {
  return productionGetVisualClassificationRequestSchema.parse({
    operation: PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createVisualClassificationErrorResponse(
  operation:
    | typeof PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION
    | typeof PRODUCTION_GET_VISUAL_CLASSIFICATION_OPERATION,
  requestId: string,
  error: ProtocolError,
): VisualClassificationResponse {
  const schema =
    operation === PRODUCTION_SET_VISUAL_CLASSIFICATION_OPERATION
      ? productionSetVisualClassificationResponseSchema
      : productionGetVisualClassificationResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as VisualClassificationResponse;
}
