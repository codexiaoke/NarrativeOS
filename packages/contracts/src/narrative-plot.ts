import { z } from 'zod';

import { audienceDisclosureStateValueSchema, epistemicStanceSchema } from './narrative-cognition';
import {
  narrativeTimeRangeSchema,
  storyGraphBaselineSchema,
  worldOrdinalSchema,
} from './narrative-graph';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION = 'narrative.publishPlotPlanVersion' as const;
export const NARRATIVE_GET_PLOT_PLAN_OPERATION = 'narrative.getPlotPlan' as const;
export const NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION = 'narrative.analyzePlotPlanAt' as const;

export const NARRATIVE_PUBLISH_PLOT_PLAN_CHANNEL =
  'narrativeos:narrative:publish-plot-plan' as const;
export const NARRATIVE_GET_PLOT_PLAN_CHANNEL = 'narrativeos:narrative:get-plot-plan' as const;
export const NARRATIVE_ANALYZE_PLOT_PLAN_CHANNEL =
  'narrativeos:narrative:analyze-plot-plan-at' as const;

const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const stableId = z.uuid();
const stableIdList = (maximum = 100) => z.array(stableId).max(maximum);
const unique = <T extends z.ZodType>(schema: T, key: (value: z.infer<T>) => string) =>
  z.array(schema).superRefine((items, context) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      const value = key(item);
      if (seen.has(value)) {
        context.addIssue({
          code: 'custom',
          message: 'Stable identifiers must be unique.',
          path: [index],
        });
      }
      seen.add(value);
    });
  });

export const plotThreadKindSchema = z.enum(['primary', 'secondary']);
export const plotThreadPhaseSchema = z.enum([
  'climax',
  'escalation',
  'resolution',
  'rising',
  'setup',
]);
export const obligationKindSchema = z.enum([
  'debt',
  'foreshadow',
  'goal',
  'promise',
  'question',
  'setup',
  'threat',
]);
export const obligationLifecycleStateSchema = z.enum([
  'advanced',
  'fulfilled',
  'intentionally_abandoned',
  'invalidated',
  'opened',
]);
export const disclosureModeSchema = z.enum([
  'action',
  'dialogue',
  'discovery',
  'image',
  'narration',
]);
export const sceneTreatmentDialoguePurposeSchema = z.enum([
  'conceal',
  'confront',
  'coordinate',
  'deflect',
  'persuade',
  'probe',
  'reassure',
  'reveal',
  'threaten',
]);
export const sceneTreatmentLinePreservationSchema = z.enum(['flexible', 'preserve_exact']);

export const episodeContractDraftSchema = z
  .object({
    endingHook: boundedText(2_000),
    episodeContractId: stableId,
    episodeNumber: z.number().int().min(1).max(1_000),
    logline: boundedText(2_000),
    openingHook: boundedText(2_000),
    sceneContractIds: stableIdList(500),
    seasonNumber: z.number().int().min(1).max(99),
    targetDurationSeconds: z.number().int().min(15).max(14_400),
    title: boundedText(200),
  })
  .strict();

export const stateDeltaRequirementSchema = z.discriminatedUnion('kind', [
  z.object({ assertionId: stableId, kind: z.literal('assertion_required') }).strict(),
  z
    .object({
      fromStance: epistemicStanceSchema.nullable(),
      holderCharacterId: stableId,
      kind: z.literal('epistemic_transition_required'),
      propositionId: stableId,
      toStance: epistemicStanceSchema,
    })
    .strict(),
  z
    .object({
      fromState: audienceDisclosureStateValueSchema,
      kind: z.literal('disclosure_transition_required'),
      propositionId: stableId,
      toState: audienceDisclosureStateValueSchema,
    })
    .strict(),
  z
    .object({
      fromState: obligationLifecycleStateSchema,
      kind: z.literal('obligation_transition_required'),
      obligationId: stableId,
      toState: obligationLifecycleStateSchema,
    })
    .strict(),
]);

export const allowedDisclosureSchema = z
  .object({
    mode: disclosureModeSchema,
    propositionId: stableId,
    targetAfterState: audienceDisclosureStateValueSchema,
    targetBeforeState: audienceDisclosureStateValueSchema,
  })
  .strict();

export const disclosureContractSchema = z
  .object({
    allowedReveals: unique(allowedDisclosureSchema, (item) => item.propositionId).max(50),
    mustNotRevealPropositionIds: stableIdList(100),
  })
  .strict();

export const plotThreadDraftSchema = z
  .object({
    arcContractIds: stableIdList(20),
    conflict: boundedText(2_000),
    endSceneContractId: stableId.nullable(),
    endingRequirement: boundedText(2_000),
    goal: boundedText(2_000),
    kind: plotThreadKindSchema,
    participantCharacterIds: stableIdList(100).min(1),
    phase: plotThreadPhaseSchema,
    plotThreadId: stableId,
    startSceneContractId: stableId.nullable(),
    title: boundedText(200),
  })
  .strict();

export const dramaticObligationDraftSchema = z
  .object({
    actualPayoffSceneContractId: stableId.nullable(),
    authorReason: boundedText(1_000).nullable(),
    dramaticObligationId: stableId,
    expectedPayoff: boundedText(2_000),
    importance: z.number().int().min(1).max(5),
    kind: obligationKindSchema,
    lifecycleState: obligationLifecycleStateSchema,
    payoffDiscourseRange: narrativeTimeRangeSchema,
    plotThreadId: stableId,
    setupSceneContractId: stableId,
    title: boundedText(200),
  })
  .strict();

export const arcSubjectSchema = z.discriminatedUnion('kind', [
  z.object({ characterId: stableId, kind: z.literal('character') }).strict(),
  z.object({ kind: z.literal('plot_thread'), plotThreadId: stableId }).strict(),
]);

export const arcContractDraftSchema = z
  .object({
    arcContractId: stableId,
    cost: boundedText(2_000),
    criticalChoice: boundedText(2_000),
    desire: boundedText(2_000),
    endState: boundedText(2_000),
    forbiddenStoryEventIds: stableIdList(100),
    need: boundedText(2_000),
    obstacle: boundedText(2_000),
    obligationIds: stableIdList(100),
    requiredStoryEventIds: stableIdList(100),
    startState: boundedText(2_000),
    subject: arcSubjectSchema,
    themeRelation: boundedText(2_000),
    turningPoints: z.array(boundedText(1_000)).min(1).max(20),
  })
  .strict();

export const sceneContractDraftSchema = z
  .object({
    advancesObligationIds: stableIdList(100),
    closesObligationIds: stableIdList(100),
    disclosureContract: disclosureContractSchema,
    discourseRange: narrativeTimeRangeSchema,
    exitState: boundedText(2_000),
    forbiddenStoryEventIds: stableIdList(100),
    goal: boundedText(2_000),
    hook: boundedText(2_000),
    locationStoryEntityId: stableId.nullable(),
    nextPreconditions: z.array(boundedText(1_000)).max(50),
    obstacle: boundedText(2_000),
    plotThreadIds: stableIdList(20).min(1),
    povCharacterId: stableId,
    preconditions: z.array(boundedText(1_000)).max(50),
    presentCharacterIds: stableIdList(100).min(1),
    productionNotes: z.string().trim().max(4_000),
    realizationConstraints: z.array(boundedText(1_000)).max(50),
    requiredActions: z.array(boundedText(1_000)).min(1).max(50),
    requiredChoices: z.array(boundedText(1_000)).max(20),
    requiredStoryEventIds: stableIdList(100),
    sceneContractId: stableId,
    stateDeltaRequirements: z.array(stateDeltaRequirementSchema).max(100),
    title: boundedText(200),
    turn: boundedText(2_000),
    worldRange: narrativeTimeRangeSchema,
  })
  .strict();

export const beatContractDraftSchema = z
  .object({
    action: boundedText(2_000),
    beatContractId: stableId,
    goal: boundedText(2_000),
    informationChange: boundedText(2_000),
    nextBeatContractId: stableId.nullable(),
    order: z.number().int().min(0).max(10_000),
    previousBeatContractId: stableId.nullable(),
    reaction: boundedText(2_000),
    referencedStoryEventIds: stableIdList(100),
    sceneContractId: stableId,
    stateDeltaRequirements: z.array(stateDeltaRequirementSchema).max(100),
  })
  .strict();

export const sceneTreatmentParticipantSchema = z
  .object({
    characterId: stableId,
    exitChange: boundedText(1_000),
    hiddenGoal: boundedText(1_000),
    tactic: boundedText(1_000),
    visibleGoal: boundedText(1_000),
  })
  .strict();

export const sceneTreatmentElementSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('action'),
      referencedStoryEventIds: stableIdList(20),
      sceneTreatmentElementId: stableId,
      text: boundedText(4_000),
    })
    .strict(),
  z
    .object({
      addresseeCharacterIds: stableIdList(20),
      kind: z.literal('dialogue'),
      preservation: sceneTreatmentLinePreservationSchema,
      purpose: sceneTreatmentDialoguePurposeSchema,
      referencedStoryEventIds: stableIdList(20),
      sceneTreatmentElementId: stableId,
      speakerCharacterId: stableId,
      subtext: z.string().trim().max(1_000),
      text: boundedText(2_000),
    })
    .strict(),
]);

export const sceneTreatmentDraftSchema = z
  .object({
    atmosphere: boundedText(1_000),
    dramaticAction: boundedText(4_000),
    elements: unique(sceneTreatmentElementSchema, (item) => item.sceneTreatmentElementId)
      .min(1)
      .max(100),
    exitHook: boundedText(2_000),
    heading: boundedText(200),
    participants: unique(sceneTreatmentParticipantSchema, (item) => item.characterId)
      .min(1)
      .max(100),
    sceneContractId: stableId,
    sceneTreatmentId: stableId,
    turn: boundedText(2_000),
  })
  .strict();

export const climaxContractDraftSchema = z
  .object({
    activeChoice: boundedText(2_000),
    aftermath: boundedText(2_000),
    allowedUnresolvedObligationIds: stableIdList(100),
    climaxContractId: stableId,
    cost: boundedText(2_000),
    failureRisk: boundedText(2_000),
    finalCharacterState: boundedText(2_000),
    irreversibleStateDeltaRequirements: z.array(stateDeltaRequirementSchema).min(1).max(100),
    mustResolveObligationIds: stableIdList(100),
    opposingForce: boundedText(2_000),
    predecessorStoryEventIds: stableIdList(100),
    primaryPlotThreadId: stableId,
    protagonistCharacterId: stableId,
    requiredSetupObligationIds: stableIdList(100),
    themeQuestion: boundedText(2_000),
  })
  .strict();

export const plotPlanDraftSchema = z
  .object({
    arcContracts: unique(arcContractDraftSchema, (item) => item.arcContractId).max(100),
    beatContracts: unique(beatContractDraftSchema, (item) => item.beatContractId)
      .min(1)
      .max(1_000),
    climaxContract: climaxContractDraftSchema,
    dramaticObligations: unique(dramaticObligationDraftSchema, (item) => item.dramaticObligationId)
      .min(1)
      .max(500),
    episodeContracts: unique(episodeContractDraftSchema, (item) => item.episodeContractId)
      .min(1)
      .max(1_000),
    plotThreads: unique(plotThreadDraftSchema, (item) => item.plotThreadId)
      .min(1)
      .max(100),
    sceneContracts: unique(sceneContractDraftSchema, (item) => item.sceneContractId)
      .min(1)
      .max(500),
    sceneTreatments: unique(sceneTreatmentDraftSchema, (item) => item.sceneTreatmentId)
      .max(500)
      .default([]),
    themeStatement: boundedText(2_000),
  })
  .strict();

const versionMetadataShape = {
  createdAt: z.iso.datetime(),
  createdBy: z.literal('user'),
  version: z.number().int().min(1),
};
const versioned = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
  schema.extend(versionMetadataShape).strict();

export const plotThreadVersionSchema = versioned(plotThreadDraftSchema);
export const dramaticObligationVersionSchema = versioned(dramaticObligationDraftSchema);
export const arcContractVersionSchema = versioned(arcContractDraftSchema);
export const sceneContractVersionSchema = versioned(sceneContractDraftSchema);
export const beatContractVersionSchema = versioned(beatContractDraftSchema);
export const sceneTreatmentVersionSchema = versioned(sceneTreatmentDraftSchema);
export const episodeContractVersionSchema = versioned(episodeContractDraftSchema);
export const climaxContractVersionSchema = versioned(climaxContractDraftSchema);

export const plotChangeSetSchema = z
  .object({
    actor: z.literal('user'),
    createdAt: z.iso.datetime(),
    fromPlotPlanVersionId: stableId.nullable(),
    plotChangeSetId: stableId,
    reason: boundedText(500),
    toPlotPlanVersionId: stableId,
  })
  .strict();

export const plotPlanVersionSchema = z
  .object({
    arcContracts: z.array(arcContractVersionSchema).max(100),
    beatContracts: z.array(beatContractVersionSchema).min(1).max(1_000),
    branchId: stableId,
    canonScopeId: stableId,
    climaxContract: climaxContractVersionSchema,
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dramaticObligations: z.array(dramaticObligationVersionSchema).min(1).max(500),
    episodeContracts: z.array(episodeContractVersionSchema).min(1).max(1_000),
    ontologyReleaseId: z.literal('core:narrative:v1'),
    plotChangeSet: plotChangeSetSchema,
    plotPlanId: stableId,
    plotPlanVersionId: stableId,
    plotThreads: z.array(plotThreadVersionSchema).min(1).max(100),
    projectId: projectIdSchema,
    realityFrameId: stableId,
    reason: boundedText(500),
    reviewStatus: z.literal('accepted'),
    sceneContracts: z.array(sceneContractVersionSchema).min(1).max(500),
    sceneTreatments: z.array(sceneTreatmentVersionSchema).max(500).default([]),
    storyBaseline: storyGraphBaselineSchema,
    themeStatement: boundedText(2_000),
    version: z.number().int().min(1),
  })
  .strict();

export const plotPlanSnapshotSchema = z
  .object({
    currentVersion: plotPlanVersionSchema.nullable(),
    projectId: projectIdSchema,
    state: z.enum(['not_initialized', 'ready']),
  })
  .strict();

export const obligationDueStatusSchema = z.enum(['due', 'overdue', 'pending', 'resolved']);
export const plotDiagnosticCodeSchema = z.enum([
  'PLOT_OBLIGATION_OVERDUE',
  'PLOT_SCENE_WITHOUT_PROGRESSION',
  'PLOT_SECONDARY_THREAD_WITHOUT_ARC',
]);
export const plotDiagnosticSchema = z
  .object({
    code: plotDiagnosticCodeSchema,
    message: boundedText(500),
    ownerId: stableId,
    ownerKind: z.enum(['dramatic_obligation', 'plot_thread', 'scene_contract']),
    severity: z.enum(['info', 'warning']),
  })
  .strict();
export const plotPlanAnalysisSchema = z
  .object({
    diagnostics: z.array(plotDiagnosticSchema).max(1_000),
    discourseOrdinal: worldOrdinalSchema,
    obligations: z
      .array(
        z
          .object({
            dramaticObligationId: stableId,
            dueStatus: obligationDueStatusSchema,
            lifecycleState: obligationLifecycleStateSchema,
          })
          .strict(),
      )
      .max(500),
    plotPlanVersionId: stableId,
    projectId: projectIdSchema,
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

export const narrativePublishPlotPlanRequestSchema = requestSchema(
  NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION,
  {
    branchId: stableId,
    canonScopeId: stableId,
    expectedCurrentPlotPlanVersionId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    plan: plotPlanDraftSchema,
    projectId: projectIdSchema,
    realityFrameId: stableId,
    reason: boundedText(500),
    storyBaselineId: stableId,
  },
);
export const narrativeGetPlotPlanRequestSchema = requestSchema(NARRATIVE_GET_PLOT_PLAN_OPERATION, {
  plotPlanVersionId: stableId.nullable(),
  projectId: projectIdSchema,
});
export const narrativeAnalyzePlotPlanRequestSchema = requestSchema(
  NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
  {
    discourseOrdinal: worldOrdinalSchema,
    plotPlanVersionId: stableId,
    projectId: projectIdSchema,
  },
);

export const narrativePublishPlotPlanResponseSchema = responseSchema(
  NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION,
  plotPlanVersionSchema,
);
export const narrativeGetPlotPlanResponseSchema = responseSchema(
  NARRATIVE_GET_PLOT_PLAN_OPERATION,
  plotPlanSnapshotSchema,
);
export const narrativeAnalyzePlotPlanResponseSchema = responseSchema(
  NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
  plotPlanAnalysisSchema,
);

export type PlotPlanDraft = z.infer<typeof plotPlanDraftSchema>;
export type PlotPlanVersion = z.infer<typeof plotPlanVersionSchema>;
export type SceneTreatmentDraft = z.infer<typeof sceneTreatmentDraftSchema>;
export type SceneTreatmentVersion = z.infer<typeof sceneTreatmentVersionSchema>;
export type PlotPlanSnapshot = z.infer<typeof plotPlanSnapshotSchema>;
export type PlotPlanAnalysis = z.infer<typeof plotPlanAnalysisSchema>;
export type NarrativePublishPlotPlanRequest = z.infer<typeof narrativePublishPlotPlanRequestSchema>;
export type NarrativeGetPlotPlanRequest = z.infer<typeof narrativeGetPlotPlanRequestSchema>;
export type NarrativeAnalyzePlotPlanRequest = z.infer<typeof narrativeAnalyzePlotPlanRequestSchema>;
export type NarrativePlotResponse =
  | z.infer<typeof narrativePublishPlotPlanResponseSchema>
  | z.infer<typeof narrativeGetPlotPlanResponseSchema>
  | z.infer<typeof narrativeAnalyzePlotPlanResponseSchema>;

export function createNarrativePublishPlotPlanRequest(
  requestId: string,
  payload: NarrativePublishPlotPlanRequest['payload'],
): NarrativePublishPlotPlanRequest {
  return narrativePublishPlotPlanRequestSchema.parse({
    operation: NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetPlotPlanRequest(
  requestId: string,
  projectId: string,
  plotPlanVersionId: string | null = null,
): NarrativeGetPlotPlanRequest {
  return narrativeGetPlotPlanRequestSchema.parse({
    operation: NARRATIVE_GET_PLOT_PLAN_OPERATION,
    payload: { plotPlanVersionId, projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeAnalyzePlotPlanRequest(
  requestId: string,
  payload: NarrativeAnalyzePlotPlanRequest['payload'],
): NarrativeAnalyzePlotPlanRequest {
  return narrativeAnalyzePlotPlanRequestSchema.parse({
    operation: NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativePlotErrorResponse(
  operation:
    | typeof NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION
    | typeof NARRATIVE_GET_PLOT_PLAN_OPERATION
    | typeof NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativePlotResponse {
  const schemas = {
    [NARRATIVE_ANALYZE_PLOT_PLAN_OPERATION]: narrativeAnalyzePlotPlanResponseSchema,
    [NARRATIVE_GET_PLOT_PLAN_OPERATION]: narrativeGetPlotPlanResponseSchema,
    [NARRATIVE_PUBLISH_PLOT_PLAN_OPERATION]: narrativePublishPlotPlanResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as NarrativePlotResponse;
}
