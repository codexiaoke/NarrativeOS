import { z } from 'zod';

import { artifactRecordSchema } from './artifact';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION = 'production.saveVisualBibleVersion' as const;
export const PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION =
  'production.publishVisualBibleRelease' as const;
export const PRODUCTION_GET_VISUAL_BIBLE_OPERATION = 'production.getVisualBible' as const;
export const PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION =
  'production.revokeVisualBibleRelease' as const;

export const PRODUCTION_SAVE_VISUAL_BIBLE_CHANNEL =
  'narrativeos:production:save-visual-bible' as const;
export const PRODUCTION_PUBLISH_VISUAL_BIBLE_CHANNEL =
  'narrativeos:production:publish-visual-bible' as const;
export const PRODUCTION_GET_VISUAL_BIBLE_CHANNEL =
  'narrativeos:production:get-visual-bible' as const;
export const PRODUCTION_REVOKE_VISUAL_BIBLE_CHANNEL =
  'narrativeos:production:revoke-visual-bible' as const;

const stableId = z.uuid();
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const boundedTextList = (maximumItems: number, maximumLength: number) =>
  z.array(boundedText(maximumLength)).max(maximumItems);
const uniqueIds = (maximum: number) =>
  z
    .array(stableId)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');

export const visualSubjectKindSchema = z.enum(['character', 'location', 'prop']);
export const visualBibleWorldRangeSchema = z
  .object({
    endOrdinal: z.number().int().min(0).nullable(),
    startOrdinal: z.number().int().min(0),
  })
  .strict()
  .superRefine((range, context) => {
    if (range.endOrdinal !== null && range.endOrdinal < range.startOrdinal) {
      context.addIssue({ code: 'custom', message: 'World range end precedes its start.' });
    }
  });
export const visualBibleSceneRefSchema = z
  .object({ scriptSceneId: stableId, version: z.number().int().min(1) })
  .strict();
export const visualReferenceRoleSchema = z.enum([
  'color',
  'identity',
  'material',
  'shape',
  'spatial',
]);
export const visualReferenceRightsBasisSchema = z.enum([
  'authorized',
  'original',
  'project-declared',
  'unknown',
]);
export const visualReferenceArtifactInputSchema = z
  .object({
    artifactId: stableId,
    rightsBasis: visualReferenceRightsBasisSchema,
    role: visualReferenceRoleSchema,
  })
  .strict();
export const visualReferenceArtifactSchema = visualReferenceArtifactInputSchema
  .extend({
    mediaType: z.enum(['image/gif', 'image/jpeg', 'image/png', 'image/webp']),
    sha256: hash,
  })
  .strict();
export const visualPaletteSwatchSchema = z
  .object({
    hex: z.string().regex(/^#[0-9A-F]{6}$/u),
    name: boundedText(80),
    usage: boundedText(240),
  })
  .strict();

const identityIntentShape = {
  expectedCurrentVersionId: stableId.nullable(),
};
const styleBibleContentShape = {
  compositionPrinciples: boundedTextList(20, 500),
  lightingPrinciples: boundedTextList(20, 500),
  lineAndShapePrinciples: boundedTextList(20, 500),
  materialPrinciples: boundedTextList(20, 500),
  negativeConstraints: boundedTextList(30, 500),
  palette: z.array(visualPaletteSwatchSchema).max(24),
};
export const visualStyleBibleDraftSchema = z
  .object({
    ...identityIntentShape,
    ...styleBibleContentShape,
    visualStyleBibleId: stableId,
  })
  .strict();
export const visualStyleBibleVersionSchema = z
  .object({
    ...styleBibleContentShape,
    contentHash: hash,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    version: z.number().int().min(1),
    visualStyleBibleId: stableId,
    visualStyleBibleVersionId: stableId,
  })
  .strict();

const lookDraftCommonShape = {
  ...identityIntentShape,
  colorPalette: z.array(visualPaletteSwatchSchema).max(16),
  designIntent: boundedText(2_000),
  label: boundedText(120),
  materialNotes: boundedTextList(20, 500),
  negativeConstraints: boundedTextList(30, 500),
  referenceArtifacts: z.array(visualReferenceArtifactInputSchema).max(20),
  silhouette: boundedText(1_000),
  storyEntityId: stableId,
  visualLookId: stableId,
};
const lookVersionCommonShape = {
  colorPalette: z.array(visualPaletteSwatchSchema).max(16),
  contentHash: hash,
  createdAt: z.iso.datetime(),
  createdBy: z.literal('user'),
  designIntent: boundedText(2_000),
  label: boundedText(120),
  materialNotes: boundedTextList(20, 500),
  negativeConstraints: boundedTextList(30, 500),
  referenceArtifacts: z.array(visualReferenceArtifactSchema).max(20),
  silhouette: boundedText(1_000),
  storyEntityId: stableId,
  version: z.number().int().min(1),
  visualLookId: stableId,
  visualLookVersionId: stableId,
};

export const characterLookDraftSchema = z
  .object({
    ...lookDraftCommonShape,
    accessories: boundedTextList(20, 300),
    hair: boundedText(1_000),
    kind: z.literal('character'),
    makeup: boundedText(1_000),
    wardrobe: boundedTextList(20, 500),
  })
  .strict();
export const locationLookDraftSchema = z
  .object({
    ...lookDraftCommonShape,
    architecture: boundedText(1_000),
    kind: z.literal('location'),
    lighting: boundedText(1_000),
    setDressing: boundedTextList(30, 500),
    spatialLayout: boundedText(1_500),
    weather: boundedText(500),
  })
  .strict();
export const propLookDraftSchema = z
  .object({
    ...lookDraftCommonShape,
    condition: boundedText(500),
    form: boundedText(1_000),
    function: boundedText(1_000),
    kind: z.literal('prop'),
    markings: boundedTextList(20, 300),
  })
  .strict();
export const visualLookDraftSchema = z.discriminatedUnion('kind', [
  characterLookDraftSchema,
  locationLookDraftSchema,
  propLookDraftSchema,
]);
export const visualLookVersionSchema = z.discriminatedUnion('kind', [
  characterLookDraftSchema
    .omit({ expectedCurrentVersionId: true, referenceArtifacts: true })
    .extend({ ...lookVersionCommonShape })
    .strict(),
  locationLookDraftSchema
    .omit({ expectedCurrentVersionId: true, referenceArtifacts: true })
    .extend({ ...lookVersionCommonShape })
    .strict(),
  propLookDraftSchema
    .omit({ expectedCurrentVersionId: true, referenceArtifacts: true })
    .extend({ ...lookVersionCommonShape })
    .strict(),
]);

export const visualContinuityDimensionSchema = z.enum([
  'accessory',
  'architecture',
  'color',
  'condition',
  'hair',
  'lighting',
  'makeup',
  'material',
  'shape',
  'spatial-layout',
  'wardrobe',
  'weather',
]);
const continuityGroupContentShape = {
  allowDocumentedOverride: z.boolean(),
  baselineVisualLookId: stableId,
  changeReason: boundedText(500),
  dimensions: z
    .array(visualContinuityDimensionSchema)
    .min(1)
    .max(12)
    .refine((items) => new Set(items).size === items.length, 'Dimensions must be unique.'),
  label: boundedText(120),
  sceneRefs: z.array(visualBibleSceneRefSchema).min(1).max(500),
  storyEntityId: stableId,
  subjectKind: visualSubjectKindSchema,
  worldRange: visualBibleWorldRangeSchema,
};
export const continuityGroupDraftSchema = z
  .object({
    ...identityIntentShape,
    ...continuityGroupContentShape,
    continuityGroupId: stableId,
  })
  .strict();
export const continuityGroupVersionSchema = z
  .object({
    ...continuityGroupContentShape,
    baselineVisualLookVersionId: stableId,
    contentHash: hash,
    continuityGroupId: stableId,
    continuityGroupVersionId: stableId,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    version: z.number().int().min(1),
  })
  .strict();

const lookBindingContentShape = {
  continuityGroupId: stableId,
  overrideReason: boundedText(500).nullable(),
  sceneRef: visualBibleSceneRefSchema,
  storyEntityId: stableId,
  subjectKind: visualSubjectKindSchema,
  visualLookId: stableId,
  worldRange: visualBibleWorldRangeSchema,
};
export const lookBindingDraftSchema = z
  .object({
    ...identityIntentShape,
    ...lookBindingContentShape,
    lookBindingId: stableId,
  })
  .strict();
export const lookBindingVersionSchema = z
  .object({
    ...lookBindingContentShape,
    contentHash: hash,
    continuityGroupVersionId: stableId,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    lookBindingId: stableId,
    lookBindingVersionId: stableId,
    narrativeStateRef: z
      .object({
        branchId: stableId,
        canonScopeId: stableId,
        realityFrameId: stableId,
        storyBaselineId: stableId,
      })
      .strict(),
    version: z.number().int().min(1),
    visualLookVersionId: stableId,
  })
  .strict();

export const visualBibleDraftSchema = z
  .object({
    continuityGroups: z.array(continuityGroupDraftSchema).max(500),
    expectedCurrentVersionId: stableId.nullable(),
    lookBindings: z.array(lookBindingDraftSchema).max(2_000),
    looks: z.array(visualLookDraftSchema).min(1).max(500),
    styleBible: visualStyleBibleDraftSchema,
    visualBibleId: stableId,
  })
  .strict()
  .superRefine((draft, context) => {
    for (const [path, ids] of [
      ['looks', draft.looks.map((item) => item.visualLookId)],
      ['continuityGroups', draft.continuityGroups.map((item) => item.continuityGroupId)],
      ['lookBindings', draft.lookBindings.map((item) => item.lookBindingId)],
    ] as const) {
      if (new Set(ids).size !== ids.length) {
        context.addIssue({
          code: 'custom',
          message: `${path} identities must be unique.`,
          path: [path],
        });
      }
    }
  });

export const visualBibleChangeItemSchema = z
  .object({
    changeType: z.enum(['added', 'modified', 'removed']),
    fromVersionId: stableId.nullable(),
    memberId: stableId,
    memberKind: z.enum(['continuity_group', 'look', 'look_binding', 'style_bible']),
    toVersionId: stableId.nullable(),
  })
  .strict();
export const visualBibleChangeSetSchema = z
  .object({
    changeItems: z.array(visualBibleChangeItemSchema).min(1).max(3_001),
    createdAt: z.iso.datetime(),
    fromVisualBibleVersionId: stableId.nullable(),
    reason: boundedText(500),
    toVisualBibleVersionId: stableId,
    visualBibleChangeSetId: stableId,
  })
  .strict();
export const visualBibleImpactItemSchema = z
  .object({
    area: z.enum(['assets', 'continuity', 'prompts', 'quality-control', 'storyboard', 'workflows']),
    memberIds: uniqueIds(500),
    reason: boundedText(500),
    requiresReview: z.boolean(),
    severity: z.enum(['advisory', 'review']),
  })
  .strict();
export const visualBibleImpactAssessmentSchema = z
  .object({
    createdAt: z.iso.datetime(),
    impactAssessmentId: stableId,
    items: z.array(visualBibleImpactItemSchema).min(1).max(20),
    ruleVersion: z.literal('nos.visual-bible.impact:v1'),
    visualBibleChangeSetId: stableId,
  })
  .strict();

export const visualBibleVersionSchema = z
  .object({
    changeSet: visualBibleChangeSetSchema,
    contentHash: hash,
    continuityGroups: z.array(continuityGroupVersionSchema).max(500),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    deliveryBriefReleaseId: stableId,
    impactAssessment: visualBibleImpactAssessmentSchema,
    lookBindings: z.array(lookBindingVersionSchema).max(2_000),
    looks: z.array(visualLookVersionSchema).min(1).max(500),
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptReleaseId: stableId,
    styleBible: visualStyleBibleVersionSchema,
    version: z.number().int().min(1),
    visualBibleId: stableId,
    visualBibleVersionId: stableId,
    visualClassificationVersionId: stableId,
  })
  .strict();

const releaseLifecycleSchema = z.enum(['released', 'revoked', 'superseded']);
export const visualBibleReleaseSchema = z
  .object({
    approvedAt: z.iso.datetime(),
    approvedBy: z.literal('user'),
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    continuityGroupVersionIds: uniqueIds(500),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    deliveryBriefReleaseId: stableId,
    lifecycle: releaseLifecycleSchema,
    lookBindingVersionIds: uniqueIds(2_000),
    manifestHash: hash,
    ownerModule: z.literal('production-visual-development'),
    projectId: projectIdSchema,
    provenance: z.literal('user-approved'),
    releaseSequence: z.number().int().min(1),
    releasedAt: z.iso.datetime(),
    releasedBy: z.literal('user'),
    revokedAt: z.iso.datetime().nullable(),
    revokedBy: z.literal('user').nullable(),
    revocationReason: boundedText(500).nullable(),
    schemaVersion: z.literal(1),
    scriptReleaseId: stableId,
    styleBibleVersionId: stableId,
    supersededAt: z.iso.datetime().nullable(),
    supersededByReleaseId: stableId.nullable(),
    visualBibleReleaseId: stableId,
    visualBibleVersionId: stableId,
    visualClassificationVersionId: stableId,
    visualLookVersionIds: uniqueIds(500),
  })
  .strict()
  .superRefine((release, context) => {
    const revoked = release.lifecycle === 'revoked';
    if (
      revoked !==
      (release.revokedAt !== null &&
        release.revokedBy !== null &&
        release.revocationReason !== null)
    ) {
      context.addIssue({ code: 'custom', message: 'Visual Bible revocation metadata is invalid.' });
    }
    const superseded = release.lifecycle === 'superseded';
    if (superseded !== (release.supersededAt !== null && release.supersededByReleaseId !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Visual Bible supersession metadata is invalid.',
      });
    }
  });

export const visualBibleSubjectOptionSchema = z
  .object({
    displayName: boundedText(120),
    storyEntityId: stableId,
    storyEntityVersionId: stableId,
    subjectKind: visualSubjectKindSchema,
  })
  .strict();
export const visualBibleSceneOptionSchema = visualBibleSceneRefSchema
  .extend({ heading: boundedText(200), order: z.number().int().min(0) })
  .strict();
export const visualBibleWorkspaceSchema = z
  .object({
    currentReleaseId: stableId.nullable(),
    currentVersionId: stableId.nullable(),
    projectId: projectIdSchema,
    referenceArtifacts: z.array(artifactRecordSchema).max(500),
    releases: z.array(visualBibleReleaseSchema).max(100),
    scenes: z.array(visualBibleSceneOptionSchema).max(500),
    state: z.enum(['blocked', 'empty', 'ready']),
    subjects: z.array(visualBibleSubjectOptionSchema).max(1_000),
    upstream: z
      .object({
        deliveryBriefReleaseId: stableId,
        scriptReleaseId: stableId,
        visualClassificationVersionId: stableId,
      })
      .strict()
      .nullable(),
    versions: z.array(visualBibleVersionSchema).max(100),
  })
  .strict();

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

export const productionSaveVisualBibleRequestSchema = requestSchema(
  PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION,
  {
    draft: visualBibleDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptReleaseId: stableId,
    visualClassificationVersionId: stableId,
  },
);
export const productionPublishVisualBibleRequestSchema = requestSchema(
  PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION,
  {
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    expectedCurrentReleaseId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    visualBibleVersionId: stableId,
  },
);
export const productionGetVisualBibleRequestSchema = requestSchema(
  PRODUCTION_GET_VISUAL_BIBLE_OPERATION,
  {
    projectId: projectIdSchema,
    visualBibleReleaseId: stableId.nullable(),
    visualBibleVersionId: stableId.nullable(),
  },
);
export const productionRevokeVisualBibleRequestSchema = requestSchema(
  PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    visualBibleReleaseId: stableId,
  },
);

export const productionSaveVisualBibleResponseSchema = responseSchema(
  PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION,
  visualBibleVersionSchema,
);
export const productionPublishVisualBibleResponseSchema = responseSchema(
  PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION,
  visualBibleReleaseSchema,
);
export const productionGetVisualBibleResponseSchema = responseSchema(
  PRODUCTION_GET_VISUAL_BIBLE_OPERATION,
  visualBibleWorkspaceSchema,
);
export const productionRevokeVisualBibleResponseSchema = responseSchema(
  PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
  visualBibleReleaseSchema,
);

export type VisualSubjectKind = z.infer<typeof visualSubjectKindSchema>;
export type VisualBibleDraft = z.infer<typeof visualBibleDraftSchema>;
export type VisualBibleVersion = z.infer<typeof visualBibleVersionSchema>;
export type VisualBibleRelease = z.infer<typeof visualBibleReleaseSchema>;
export type VisualBibleWorkspace = z.infer<typeof visualBibleWorkspaceSchema>;
export type VisualLookDraft = z.infer<typeof visualLookDraftSchema>;
export type VisualLookVersion = z.infer<typeof visualLookVersionSchema>;
export type ContinuityGroupDraft = z.infer<typeof continuityGroupDraftSchema>;
export type ContinuityGroupVersion = z.infer<typeof continuityGroupVersionSchema>;
export type LookBindingDraft = z.infer<typeof lookBindingDraftSchema>;
export type LookBindingVersion = z.infer<typeof lookBindingVersionSchema>;
export type ProductionSaveVisualBibleRequest = z.infer<
  typeof productionSaveVisualBibleRequestSchema
>;
export type ProductionPublishVisualBibleRequest = z.infer<
  typeof productionPublishVisualBibleRequestSchema
>;
export type ProductionGetVisualBibleRequest = z.infer<typeof productionGetVisualBibleRequestSchema>;
export type ProductionRevokeVisualBibleRequest = z.infer<
  typeof productionRevokeVisualBibleRequestSchema
>;
export type VisualBibleResponse =
  | z.infer<typeof productionSaveVisualBibleResponseSchema>
  | z.infer<typeof productionPublishVisualBibleResponseSchema>
  | z.infer<typeof productionGetVisualBibleResponseSchema>
  | z.infer<typeof productionRevokeVisualBibleResponseSchema>;

export function createProductionSaveVisualBibleRequest(
  requestId: string,
  payload: ProductionSaveVisualBibleRequest['payload'],
): ProductionSaveVisualBibleRequest {
  return productionSaveVisualBibleRequestSchema.parse({
    operation: PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionPublishVisualBibleRequest(
  requestId: string,
  payload: ProductionPublishVisualBibleRequest['payload'],
): ProductionPublishVisualBibleRequest {
  return productionPublishVisualBibleRequestSchema.parse({
    operation: PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetVisualBibleRequest(
  requestId: string,
  payload: ProductionGetVisualBibleRequest['payload'],
): ProductionGetVisualBibleRequest {
  return productionGetVisualBibleRequestSchema.parse({
    operation: PRODUCTION_GET_VISUAL_BIBLE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionRevokeVisualBibleRequest(
  requestId: string,
  payload: ProductionRevokeVisualBibleRequest['payload'],
): ProductionRevokeVisualBibleRequest {
  return productionRevokeVisualBibleRequestSchema.parse({
    operation: PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createVisualBibleErrorResponse(
  operation:
    | typeof PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION
    | typeof PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION
    | typeof PRODUCTION_GET_VISUAL_BIBLE_OPERATION
    | typeof PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION,
  requestId: string,
  error: ProtocolError,
): VisualBibleResponse {
  const schema = {
    [PRODUCTION_SAVE_VISUAL_BIBLE_OPERATION]: productionSaveVisualBibleResponseSchema,
    [PRODUCTION_PUBLISH_VISUAL_BIBLE_OPERATION]: productionPublishVisualBibleResponseSchema,
    [PRODUCTION_GET_VISUAL_BIBLE_OPERATION]: productionGetVisualBibleResponseSchema,
    [PRODUCTION_REVOKE_VISUAL_BIBLE_OPERATION]: productionRevokeVisualBibleResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as VisualBibleResponse;
}
