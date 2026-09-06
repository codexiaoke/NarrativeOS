import { z } from 'zod';

import { cinematicConceptIdSchema } from './directing-knowledge';
import { projectIdSchema } from './project';
import { productionCreativeSourceSchema } from './production-source';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION =
  'production.createDirectingProfileVersion' as const;
export const PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION =
  'production.createSceneDramaticAnalysisVersion' as const;
export const PRODUCTION_CREATE_STAGING_PLAN_OPERATION =
  'production.createStagingPlanVersion' as const;
export const PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION =
  'production.createCoveragePlanVersion' as const;
export const PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION =
  'production.getDirectingWorkspace' as const;

export const PRODUCTION_CREATE_DIRECTING_PROFILE_CHANNEL =
  'narrativeos:production:create-directing-profile' as const;
export const PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_CHANNEL =
  'narrativeos:production:create-scene-dramatic-analysis' as const;
export const PRODUCTION_CREATE_STAGING_PLAN_CHANNEL =
  'narrativeos:production:create-staging-plan' as const;
export const PRODUCTION_CREATE_COVERAGE_PLAN_CHANNEL =
  'narrativeos:production:create-coverage-plan' as const;
export const PRODUCTION_GET_DIRECTING_WORKSPACE_CHANNEL =
  'narrativeos:production:get-directing-workspace' as const;

const stableIdSchema = z.uuid();
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const boundedTextList = (maximumItems: number, maximumLength: number) =>
  z.array(boundedText(maximumLength)).max(maximumItems);
const uniqueIds = (maximum: number) =>
  z
    .array(stableIdSchema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');
const uniqueConceptIds = (maximum: number) =>
  z
    .array(cinematicConceptIdSchema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Concept IDs must be unique.');

export const directingPlanFreshnessSchema = z.enum(['blocked', 'fresh', 'stale', 'unknown']);
export const directingPlanKindSchema = z.enum([
  'coverage_plan',
  'directing_profile',
  'scene_dramatic_analysis',
  'staging_plan',
]);
export const directingPlanDependencySchema = z
  .object({
    dependencyId: z.string().trim().min(5).max(180),
    dependencyKind: z.enum([
      'cinematic_vocabulary_release',
      'delivery_brief_release',
      'directing_knowledge_binding',
      'directing_profile_version',
      'directing_rule_pack_release',
      'scene_dramatic_analysis_version',
      'script_release',
      'staging_plan_version',
      'visual_bible_release',
      'creative_source',
    ]),
  })
  .strict();
export const directingPlanFreshnessAssessmentSchema = z
  .object({
    assessedAt: z.iso.datetime(),
    freshness: directingPlanFreshnessSchema,
    reasons: boundedTextList(20, 500),
  })
  .strict();
export const directingPlanChangeSetSchema = z
  .object({
    changedFieldIds: z
      .array(z.string().trim().min(1).max(120))
      .max(100)
      .refine((items) => new Set(items).size === items.length, 'Changed fields must be unique.'),
    createdAt: z.iso.datetime(),
    directingPlanChangeSetId: stableIdSchema,
    fromVersionId: stableIdSchema.nullable(),
    planId: stableIdSchema,
    planKind: directingPlanKindSchema,
    reason: boundedText(500),
    toVersionId: stableIdSchema,
  })
  .strict();
export const directingPlanImpactAssessmentSchema = z
  .object({
    createdAt: z.iso.datetime(),
    directingPlanChangeSetId: stableIdSchema,
    impactAssessmentId: stableIdSchema,
    items: z
      .array(
        z
          .object({
            area: z.enum([
              'coverage',
              'dramatic-analysis',
              'prompts',
              'rule-evaluation',
              'shot-plans',
              'staging',
            ]),
            reason: boundedText(500),
            requiresReview: z.boolean(),
            severity: z.enum(['advisory', 'review']),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    ruleVersion: z.literal('nos.directing-plan.impact:v1'),
  })
  .strict();

export const directingUpstreamSnapshotSchema = z
  .object({
    cinematicVocabularyReleaseId: z.string().trim().min(5).max(180),
    deliveryBriefReleaseId: stableIdSchema.nullable(),
    directingKnowledgeBindingVersionId: stableIdSchema.nullable(),
    directingRulePackReleaseId: z.string().trim().min(5).max(180),
    scriptReleaseId: stableIdSchema.nullable(),
    visualBibleReleaseId: stableIdSchema.nullable(),
    creativeSource: productionCreativeSourceSchema.optional(),
  })
  .strict()
  .refine(
    (source) =>
      source.creativeSource !== undefined
        ? source.scriptReleaseId === null && source.visualBibleReleaseId === null
        : source.scriptReleaseId !== null &&
          source.visualBibleReleaseId !== null &&
          source.deliveryBriefReleaseId !== null &&
          source.directingKnowledgeBindingVersionId !== null,
    'Production must identify either actual CreativeDocument sources or complete legacy releases.',
  );
export const directingProfileNarrativePovSchema = z.enum([
  'multiple_character',
  'objective',
  'omniscient',
  'single_character',
]);
export const directingAudienceRelationshipSchema = z.enum([
  'intimate',
  'observational',
  'participatory',
  'subjective',
]);
export const directingContinuityStrategySchema = z.enum([
  'classical',
  'discontinuous',
  'expressive',
  'mixed',
]);
const directingProfileContentShape = {
  allowedTechniqueConceptIds: uniqueConceptIds(50),
  audienceRelationship: directingAudienceRelationshipSchema,
  continuityStrategy: directingContinuityStrategySchema,
  forbiddenTechniqueConceptIds: uniqueConceptIds(50),
  narrativePov: directingProfileNarrativePovSchema,
  performancePrinciples: boundedTextList(20, 500),
  pointOfViewCharacterIds: uniqueIds(20),
  rhythmStrategy: boundedText(1_000),
  soundPrinciples: boundedTextList(20, 500),
  visualPrinciples: boundedTextList(20, 500),
};
export const directingProfileContentSchema = z
  .object(directingProfileContentShape)
  .strict()
  .superRefine((profile, context) => {
    if (
      profile.narrativePov === 'single_character' &&
      profile.pointOfViewCharacterIds.length !== 1
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Single-character POV requires exactly one character.',
        path: ['pointOfViewCharacterIds'],
      });
    }
    const forbidden = new Set(profile.forbiddenTechniqueConceptIds);
    if (profile.allowedTechniqueConceptIds.some((conceptId) => forbidden.has(conceptId))) {
      context.addIssue({
        code: 'custom',
        message: 'Allowed and forbidden techniques must be disjoint.',
      });
    }
  });
export const directingProfileDraftSchema = z
  .object({
    ...directingProfileContentShape,
    directingProfileId: stableIdSchema,
    expectedCurrentVersionId: stableIdSchema.nullable(),
  })
  .strict()
  .superRefine((profile, context) => {
    if (
      profile.narrativePov === 'single_character' &&
      profile.pointOfViewCharacterIds.length !== 1
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Single-character POV requires exactly one character.',
        path: ['pointOfViewCharacterIds'],
      });
    }
    const forbidden = new Set(profile.forbiddenTechniqueConceptIds);
    if (profile.allowedTechniqueConceptIds.some((conceptId) => forbidden.has(conceptId))) {
      context.addIssue({
        code: 'custom',
        message: 'Allowed and forbidden techniques must be disjoint.',
      });
    }
  });
export const directingProfileVersionSchema = z
  .object({
    ...directingProfileContentShape,
    changeSet: directingPlanChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dependencies: z.array(directingPlanDependencySchema).min(3).max(6),
    directingProfileId: stableIdSchema,
    directingProfileVersionId: stableIdSchema,
    impactAssessment: directingPlanImpactAssessmentSchema,
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    upstream: directingUpstreamSnapshotSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const directingScriptSceneRefSchema = z
  .object({ scriptSceneId: stableIdSchema, version: z.number().int().min(1) })
  .strict();
export const audienceInformationIntentSchema = z.enum([
  'anticipate',
  'hide',
  'misunderstand',
  'understand',
]);
export const sceneBeatDramaticAnalysisSchema = z
  .object({
    audienceIntent: audienceInformationIntentSchema,
    conflict: boundedText(1_000),
    objective: boundedText(1_000),
    performanceActions: boundedTextList(20, 500),
    scriptBeatId: stableIdSchema,
    strategy: boundedText(1_000),
    subtext: boundedText(1_000),
    turningPoint: boundedText(1_000),
  })
  .strict();
export const audienceInformationPlanSchema = z
  .object({
    intent: audienceInformationIntentSchema,
    note: boundedText(500),
    propositionId: stableIdSchema,
  })
  .strict();
const sceneDramaticAnalysisContentShape = {
  audienceInformation: z.array(audienceInformationPlanSchema).max(100),
  beatAnalyses: z.array(sceneBeatDramaticAnalysisSchema).min(1).max(200),
  conflict: boundedText(2_000),
  exitState: boundedText(1_000),
  mustPreserve: boundedTextList(30, 500),
  objective: boundedText(2_000),
  pointOfViewCharacterIds: uniqueIds(20),
  prohibitedEarlyDisclosurePropositionIds: uniqueIds(100),
  requiredDialogueLineIds: uniqueIds(500),
  valueShift: z.object({ from: boundedText(300), to: boundedText(300) }).strict(),
};
export const sceneDramaticAnalysisContentSchema = z
  .object(sceneDramaticAnalysisContentShape)
  .strict()
  .superRefine((analysis, context) => {
    const beatIds = analysis.beatAnalyses.map((beat) => beat.scriptBeatId);
    if (new Set(beatIds).size !== beatIds.length) {
      context.addIssue({ code: 'custom', message: 'Beat analyses must be unique.' });
    }
  });
export const sceneDramaticAnalysisDraftSchema = z
  .object({
    ...sceneDramaticAnalysisContentShape,
    directingProfileVersionId: stableIdSchema,
    expectedCurrentVersionId: stableIdSchema.nullable(),
    sceneDramaticAnalysisId: stableIdSchema,
    sceneRef: directingScriptSceneRefSchema,
  })
  .strict()
  .superRefine((analysis, context) => {
    const beatIds = analysis.beatAnalyses.map((beat) => beat.scriptBeatId);
    if (new Set(beatIds).size !== beatIds.length) {
      context.addIssue({ code: 'custom', message: 'Beat analyses must be unique.' });
    }
  });
export const sceneDramaticAnalysisVersionSchema = z
  .object({
    ...sceneDramaticAnalysisContentShape,
    changeSet: directingPlanChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dependencies: z.array(directingPlanDependencySchema).length(2),
    directingProfileVersionId: stableIdSchema,
    impactAssessment: directingPlanImpactAssessmentSchema,
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    sceneDramaticAnalysisId: stableIdSchema,
    sceneDramaticAnalysisVersionId: stableIdSchema,
    sceneRef: directingScriptSceneRefSchema,
    scriptReleaseId: stableIdSchema.nullable(),
    creativeSource: productionCreativeSourceSchema.optional(),
    version: z.number().int().min(1),
  })
  .strict();

export const stagingAnchorKindSchema = z.enum(['entry', 'exit', 'prop_position', 'zone']);
export const stagingFacingSchema = z.enum([
  'camera',
  'camera_left',
  'camera_right',
  'scene_back',
  'scene_front',
  'unknown',
]);
export const stagingSpatialAnchorSchema = z
  .object({
    anchorKind: stagingAnchorKindSchema,
    label: boundedText(120),
    spatialAnchorId: stableIdSchema,
    storyEntityId: stableIdSchema.nullable(),
  })
  .strict();
export const stagingParticipantSchema = z
  .object({
    entryAnchorId: stableIdSchema,
    exitAnchorId: stableIdSchema,
    finalFacing: stagingFacingSchema,
    initialFacing: stagingFacingSchema,
    initialEyelineTargetEntityId: stableIdSchema.nullable(),
    storyEntityId: stableIdSchema,
  })
  .strict();
export const stagingMovementSchema = z
  .object({
    description: boundedText(1_000),
    fromAnchorId: stableIdSchema,
    interactionEntityId: stableIdSchema.nullable(),
    movementId: stableIdSchema,
    order: z.number().int().min(0),
    scriptActionBlockId: stableIdSchema.nullable(),
    scriptBeatId: stableIdSchema,
    storyEntityId: stableIdSchema,
    toAnchorId: stableIdSchema,
  })
  .strict();
const stagingPlanContentShape = {
  movements: z.array(stagingMovementSchema).max(500),
  participants: z.array(stagingParticipantSchema).min(1).max(100),
  spatialAnchors: z.array(stagingSpatialAnchorSchema).min(2).max(200),
  spatialAxis: boundedText(1_000),
};
export const stagingPlanContentSchema = z
  .object(stagingPlanContentShape)
  .strict()
  .superRefine((plan, context) => {
    validateStagingReferences(plan, context);
  });
export const stagingPlanDraftSchema = z
  .object({
    ...stagingPlanContentShape,
    expectedCurrentVersionId: stableIdSchema.nullable(),
    sceneDramaticAnalysisVersionId: stableIdSchema,
    stagingPlanId: stableIdSchema,
  })
  .strict()
  .superRefine((plan, context) => {
    validateStagingReferences(plan, context);
  });
export const stagingPlanVersionSchema = z
  .object({
    ...stagingPlanContentShape,
    changeSet: directingPlanChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dependencies: z.array(directingPlanDependencySchema).min(2).max(3),
    impactAssessment: directingPlanImpactAssessmentSchema,
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneId: stableIdSchema,
    sceneDramaticAnalysisVersionId: stableIdSchema,
    stagingPlanId: stableIdSchema,
    stagingPlanVersionId: stableIdSchema,
    version: z.number().int().min(1),
    visualBibleReleaseId: stableIdSchema.nullable(),
    creativeSource: productionCreativeSourceSchema.optional(),
  })
  .strict();

export const coverageTypeSchema = z.enum([
  'insert',
  'master',
  'other',
  'pov',
  'reaction',
  'single',
  'two_shot',
]);
export const coverageContinuityProtectionSchema = z.enum([
  'action',
  'axis',
  'eyeline',
  'look',
  'screen_direction',
  'sound',
  'spatial',
]);
export const coverageUnitSchema = z
  .object({
    alternativeStrategy: boundedText(500).nullable(),
    continuityProtections: z
      .array(coverageContinuityProtectionSchema)
      .max(7)
      .refine((items) => new Set(items).size === items.length, 'Protections must be unique.'),
    coverageType: coverageTypeSchema,
    coverageUnitId: stableIdSchema,
    coveredActionBlockIds: uniqueIds(200),
    coveredDialogueLineIds: uniqueIds(500),
    coveredScriptBeatIds: uniqueIds(200),
    performanceActions: boundedTextList(20, 500),
    purpose: boundedText(1_000),
    required: z.boolean(),
  })
  .strict();
const coveragePlanContentShape = {
  coverageUnits: z.array(coverageUnitSchema).min(1).max(500),
  editorialRiskNotes: boundedTextList(30, 500),
};
export const coveragePlanContentSchema = z
  .object(coveragePlanContentShape)
  .strict()
  .superRefine((plan, context) => {
    const ids = plan.coverageUnits.map((unit) => unit.coverageUnitId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: 'custom', message: 'Coverage unit IDs must be unique.' });
    }
  });
export const coveragePlanDraftSchema = z
  .object({
    ...coveragePlanContentShape,
    coveragePlanId: stableIdSchema,
    expectedCurrentVersionId: stableIdSchema.nullable(),
    sceneDramaticAnalysisVersionId: stableIdSchema,
    stagingPlanVersionId: stableIdSchema,
  })
  .strict()
  .superRefine((plan, context) => {
    const ids = plan.coverageUnits.map((unit) => unit.coverageUnitId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: 'custom', message: 'Coverage unit IDs must be unique.' });
    }
  });
export const coveragePlanVersionSchema = z
  .object({
    ...coveragePlanContentShape,
    changeSet: directingPlanChangeSetSchema,
    contentHash: hashSchema,
    coveragePlanId: stableIdSchema,
    coveragePlanVersionId: stableIdSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dependencies: z.array(directingPlanDependencySchema).length(3),
    impactAssessment: directingPlanImpactAssessmentSchema,
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneId: stableIdSchema,
    sceneDramaticAnalysisVersionId: stableIdSchema,
    stagingPlanVersionId: stableIdSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const directingSceneOptionSchema = directingScriptSceneRefSchema
  .extend({
    episodeNumber: z.number().int().min(1).optional(),
    episodeTitle: boundedText(120).optional(),
    sceneNumber: z.number().int().min(1).optional(),
    sceneKey: boundedText(64).optional(),
    actionBlockIds: uniqueIds(2_000),
    dialogueLineIds: uniqueIds(2_000),
    heading: boundedText(200),
    summary: boundedText(4_000).optional(),
    order: z.number().int().min(0),
    propositionIds: uniqueIds(1_000),
    scriptBeatIds: uniqueIds(1_000),
    storyEntityIds: uniqueIds(1_000),
  })
  .strict();
export const directingSceneWorkspaceSchema = z
  .object({
    coveragePlan: coveragePlanVersionSchema.nullable(),
    dramaticAnalysis: sceneDramaticAnalysisVersionSchema.nullable(),
    freshness: directingPlanFreshnessAssessmentSchema,
    scene: directingSceneOptionSchema,
    stagingPlan: stagingPlanVersionSchema.nullable(),
  })
  .strict();
export const directingWorkspaceSchema = z
  .object({
    coveragePlanVersions: z.array(coveragePlanVersionSchema).max(1_000),
    currentProfile: directingProfileVersionSchema.nullable(),
    dramaticAnalysisVersions: z.array(sceneDramaticAnalysisVersionSchema).max(1_000),
    freshness: directingPlanFreshnessAssessmentSchema,
    profileVersions: z.array(directingProfileVersionSchema).max(100),
    projectId: projectIdSchema,
    scenes: z.array(directingSceneWorkspaceSchema).max(500),
    stagingPlanVersions: z.array(stagingPlanVersionSchema).max(1_000),
    state: z.enum(['blocked', 'empty', 'ready', 'stale']),
    upstream: directingUpstreamSnapshotSchema.nullable(),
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

export const productionCreateDirectingProfileRequestSchema = requestSchema(
  PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION,
  {
    draft: directingProfileDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    upstream: directingUpstreamSnapshotSchema,
  },
);
export const productionCreateSceneDramaticAnalysisRequestSchema = requestSchema(
  PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION,
  {
    draft: sceneDramaticAnalysisDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const productionCreateStagingPlanRequestSchema = requestSchema(
  PRODUCTION_CREATE_STAGING_PLAN_OPERATION,
  {
    draft: stagingPlanDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    visualBibleReleaseId: stableIdSchema.nullable(),
  },
);
export const productionCreateCoveragePlanRequestSchema = requestSchema(
  PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION,
  {
    draft: coveragePlanDraftSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const productionGetDirectingWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableIdSchema.nullable() },
);

export const productionCreateDirectingProfileResponseSchema = responseSchema(
  PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION,
  directingProfileVersionSchema,
);
export const productionCreateSceneDramaticAnalysisResponseSchema = responseSchema(
  PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION,
  sceneDramaticAnalysisVersionSchema,
);
export const productionCreateStagingPlanResponseSchema = responseSchema(
  PRODUCTION_CREATE_STAGING_PLAN_OPERATION,
  stagingPlanVersionSchema,
);
export const productionCreateCoveragePlanResponseSchema = responseSchema(
  PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION,
  coveragePlanVersionSchema,
);
export const productionGetDirectingWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  directingWorkspaceSchema,
);

export type DirectingProfileDraft = z.infer<typeof directingProfileDraftSchema>;
export type DirectingProfileVersion = z.infer<typeof directingProfileVersionSchema>;
export type SceneDramaticAnalysisDraft = z.infer<typeof sceneDramaticAnalysisDraftSchema>;
export type SceneDramaticAnalysisVersion = z.infer<typeof sceneDramaticAnalysisVersionSchema>;
export type StagingPlanDraft = z.infer<typeof stagingPlanDraftSchema>;
export type StagingPlanVersion = z.infer<typeof stagingPlanVersionSchema>;
export type CoveragePlanDraft = z.infer<typeof coveragePlanDraftSchema>;
export type CoveragePlanVersion = z.infer<typeof coveragePlanVersionSchema>;
export type DirectingSceneOption = z.infer<typeof directingSceneOptionSchema>;
export type DirectingSceneWorkspace = z.infer<typeof directingSceneWorkspaceSchema>;
export type DirectingUpstreamSnapshot = z.infer<typeof directingUpstreamSnapshotSchema>;
export type DirectingWorkspace = z.infer<typeof directingWorkspaceSchema>;
export type ProductionCreateDirectingProfileRequest = z.infer<
  typeof productionCreateDirectingProfileRequestSchema
>;
export type ProductionCreateSceneDramaticAnalysisRequest = z.infer<
  typeof productionCreateSceneDramaticAnalysisRequestSchema
>;
export type ProductionCreateStagingPlanRequest = z.infer<
  typeof productionCreateStagingPlanRequestSchema
>;
export type ProductionCreateCoveragePlanRequest = z.infer<
  typeof productionCreateCoveragePlanRequestSchema
>;
export type ProductionGetDirectingWorkspaceRequest = z.infer<
  typeof productionGetDirectingWorkspaceRequestSchema
>;
export type DirectingPlansResponse =
  | z.infer<typeof productionCreateDirectingProfileResponseSchema>
  | z.infer<typeof productionCreateSceneDramaticAnalysisResponseSchema>
  | z.infer<typeof productionCreateStagingPlanResponseSchema>
  | z.infer<typeof productionCreateCoveragePlanResponseSchema>
  | z.infer<typeof productionGetDirectingWorkspaceResponseSchema>;
export type DirectingPlansOperation = DirectingPlansResponse['operation'];

export function createProductionCreateDirectingProfileRequest(
  requestId: string,
  payload: ProductionCreateDirectingProfileRequest['payload'],
): ProductionCreateDirectingProfileRequest {
  return productionCreateDirectingProfileRequestSchema.parse({
    operation: PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionCreateSceneDramaticAnalysisRequest(
  requestId: string,
  payload: ProductionCreateSceneDramaticAnalysisRequest['payload'],
): ProductionCreateSceneDramaticAnalysisRequest {
  return productionCreateSceneDramaticAnalysisRequestSchema.parse({
    operation: PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionCreateStagingPlanRequest(
  requestId: string,
  payload: ProductionCreateStagingPlanRequest['payload'],
): ProductionCreateStagingPlanRequest {
  return productionCreateStagingPlanRequestSchema.parse({
    operation: PRODUCTION_CREATE_STAGING_PLAN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionCreateCoveragePlanRequest(
  requestId: string,
  payload: ProductionCreateCoveragePlanRequest['payload'],
): ProductionCreateCoveragePlanRequest {
  return productionCreateCoveragePlanRequestSchema.parse({
    operation: PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProductionGetDirectingWorkspaceRequest(
  requestId: string,
  payload: ProductionGetDirectingWorkspaceRequest['payload'],
): ProductionGetDirectingWorkspaceRequest {
  return productionGetDirectingWorkspaceRequestSchema.parse({
    operation: PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createDirectingPlansErrorResponse(
  operation: DirectingPlansOperation,
  requestId: string,
  error: ProtocolError,
): DirectingPlansResponse {
  const schema = {
    [PRODUCTION_CREATE_DIRECTING_PROFILE_OPERATION]: productionCreateDirectingProfileResponseSchema,
    [PRODUCTION_CREATE_SCENE_DRAMATIC_ANALYSIS_OPERATION]:
      productionCreateSceneDramaticAnalysisResponseSchema,
    [PRODUCTION_CREATE_STAGING_PLAN_OPERATION]: productionCreateStagingPlanResponseSchema,
    [PRODUCTION_CREATE_COVERAGE_PLAN_OPERATION]: productionCreateCoveragePlanResponseSchema,
    [PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION]: productionGetDirectingWorkspaceResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as DirectingPlansResponse;
}

function validateStagingReferences(
  plan: z.infer<z.ZodObject<typeof stagingPlanContentShape>>,
  context: z.RefinementCtx,
): void {
  const anchorIds = plan.spatialAnchors.map((anchor) => anchor.spatialAnchorId);
  const participantIds = plan.participants.map((participant) => participant.storyEntityId);
  const movementIds = plan.movements.map((movement) => movement.movementId);
  if (new Set(anchorIds).size !== anchorIds.length) {
    context.addIssue({ code: 'custom', message: 'Spatial anchor IDs must be unique.' });
  }
  if (new Set(participantIds).size !== participantIds.length) {
    context.addIssue({ code: 'custom', message: 'Staging participants must be unique.' });
  }
  if (new Set(movementIds).size !== movementIds.length) {
    context.addIssue({ code: 'custom', message: 'Movement IDs must be unique.' });
  }
  const anchors = new Set(anchorIds);
  if (
    plan.participants.some(
      (participant) =>
        !anchors.has(participant.entryAnchorId) || !anchors.has(participant.exitAnchorId),
    ) ||
    plan.movements.some(
      (movement) => !anchors.has(movement.fromAnchorId) || !anchors.has(movement.toAnchorId),
    )
  ) {
    context.addIssue({ code: 'custom', message: 'Staging references an unknown anchor.' });
  }
}
