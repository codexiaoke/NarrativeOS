import { z } from 'zod';

import {
  episodeContractDraftSchema,
  plotPlanDraftSchema,
  plotPlanVersionSchema,
} from './narrative-plot';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';
import {
  storyAgentCandidateStatusSchema,
  storyCandidateReviewReadinessSchema,
  storyAgentProviderIdSchema,
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
} from './story-agent';
import { creativeDecisionProposalSchema, creativeDecisionSchema } from './creative-decision';

export const NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION =
  'narrative.startStoryPlotStageAgentRun' as const;
export const NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION =
  'narrative.getStoryPlotStageAgentWorkspace' as const;
export const NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION =
  'narrative.cancelStoryPlotStageAgentRun' as const;
export const NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION =
  'narrative.adoptStoryPlotStageAgentCandidate' as const;
export const NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION =
  'narrative.rejectStoryPlotStageAgentCandidate' as const;

export const NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:start-story-plot-stage-agent-run' as const;
export const NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-story-plot-stage-agent-workspace' as const;
export const NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:cancel-story-plot-stage-agent-run' as const;
export const NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:adopt-story-plot-stage-agent-candidate' as const;
export const NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:reject-story-plot-stage-agent-candidate' as const;

export const executableStoryPlotStageIdSchema = z.enum(['plot_structure', 'scene_planning']);
export const storyPlotStageAgentRunIntentSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('expand_episodes'),
      targetEpisodeCount: z.number().int().min(2).max(1_000),
    })
    .strict(),
  z
    .object({
      episodeContractId: z.uuid(),
      kind: z.literal('plan_episode_scene'),
    })
    .strict(),
]);
const proposalReviewShape = {
  decisionProposals: z.array(creativeDecisionProposalSchema).max(6).optional(),
  openQuestions: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
  rationale: z.string().trim().min(1).max(2_000),
  summary: z.string().trim().min(1).max(500),
};
const uniqueStableIds = (maximum: number) =>
  z
    .array(z.uuid())
    .max(maximum)
    .superRefine((items, context) => {
      const seen = new Set<string>();
      items.forEach((item, index) => {
        if (seen.has(item)) {
          context.addIssue({
            code: 'custom',
            message: 'Stable identifiers must be unique.',
            path: [index],
          });
        }
        seen.add(item);
      });
    });
const uniqueBy = <T extends z.ZodType>(schema: T, key: (value: z.infer<T>) => string) =>
  z.array(schema).superRefine((items, context) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      const identity = key(item);
      if (seen.has(identity)) {
        context.addIssue({
          code: 'custom',
          message: 'Stable identifiers must be unique.',
          path: [index],
        });
      }
      seen.add(identity);
    });
  });

export const plotStructureStageProposalSchema = z
  .object({
    ...proposalReviewShape,
    plan: plotPlanDraftSchema,
    stageId: z.literal('plot_structure'),
  })
  .strict();
export const episodeExpansionChangeSetSchema = z
  .object({
    episodeContractUpserts: uniqueBy(
      episodeContractDraftSchema.superRefine((episode, context) => {
        if (episode.sceneContractIds.length > 0) {
          context.addIssue({
            code: 'custom',
            message: 'New Episode Contracts cannot claim Scene Contracts before scene planning.',
            path: ['sceneContractIds'],
          });
        }
      }),
      (item) => item.episodeContractId,
    )
      .min(1)
      .max(4),
    targetEpisodeCount: z.number().int().min(2).max(1_000),
  })
  .strict();
export const episodeExpansionStageProposalSchema = z
  .object({
    changeSet: episodeExpansionChangeSetSchema,
    coverage: z
      .object({
        fromEpisodeNumber: z.number().int().min(2).max(1_000),
        nextEpisodeNumber: z.number().int().min(2).max(1_000).nullable(),
        status: z.enum(['complete', 'in_progress']),
        throughEpisodeNumber: z.number().int().min(2).max(1_000),
      })
      .strict(),
    openQuestions: z.array(z.string().trim().min(1).max(300)).max(3).default([]),
    proposalKind: z.literal('episode_expansion'),
    rationale: z.string().trim().min(1).max(600),
    stageId: z.literal('plot_structure'),
    summary: z.string().trim().min(1).max(300),
  })
  .strict();
export const scenePlanningChangeSetSchema = z
  .object({
    beatContractUpserts: uniqueBy(
      z
        .object({
          action: z.string().trim().min(1).max(500),
          beatContractId: z.uuid(),
          goal: z.string().trim().min(1).max(500),
          informationChange: z.string().trim().min(1).max(500),
          order: z.number().int().min(0).max(10_000),
          reaction: z.string().trim().min(1).max(500),
          sceneContractId: z.uuid(),
        })
        .strict(),
      (item) => item.beatContractId,
    ).max(16),
    removedBeatContractIds: uniqueStableIds(50),
    removedSceneContractIds: uniqueStableIds(20),
    removedSceneTreatmentIds: uniqueStableIds(20).default([]),
    sceneContractUpserts: uniqueBy(
      z
        .object({
          advancesObligationIds: uniqueStableIds(8),
          closesObligationIds: uniqueStableIds(8),
          discourseStartOrdinal: z.number().int().min(0).max(2_147_483_647),
          exitState: z.string().trim().min(1).max(500),
          goal: z.string().trim().min(1).max(500),
          hook: z.string().trim().min(1).max(500),
          episodeContractId: z.uuid(),
          locationStoryEntityId: z.uuid().nullable(),
          obstacle: z.string().trim().min(1).max(500),
          plotThreadIds: uniqueStableIds(8).min(1),
          povCharacterId: z.uuid(),
          presentCharacterIds: uniqueStableIds(16).min(1),
          requiredActions: z.array(z.string().trim().min(1).max(500)).min(1).max(8),
          sceneContractId: z.uuid(),
          title: z.string().trim().min(1).max(200),
          turn: z.string().trim().min(1).max(500),
          worldStartOrdinal: z.number().int().min(0).max(2_147_483_647),
        })
        .strict(),
      (item) => item.sceneContractId,
    ).max(6),
    sceneTreatmentUpserts: uniqueBy(
      z
        .object({
          atmosphere: z.string().trim().min(1).max(1_000),
          dramaticAction: z.string().trim().min(1).max(4_000),
          elements: uniqueBy(
            z.discriminatedUnion('kind', [
              z
                .object({
                  kind: z.literal('action'),
                  referencedStoryEventIds: uniqueStableIds(20),
                  sceneTreatmentElementId: z.uuid(),
                  text: z.string().trim().min(1).max(4_000),
                })
                .strict(),
              z
                .object({
                  addresseeCharacterIds: uniqueStableIds(20),
                  kind: z.literal('dialogue'),
                  preservation: z.enum(['flexible', 'preserve_exact']),
                  purpose: z.enum([
                    'conceal',
                    'confront',
                    'coordinate',
                    'deflect',
                    'persuade',
                    'probe',
                    'reassure',
                    'reveal',
                    'threaten',
                  ]),
                  referencedStoryEventIds: uniqueStableIds(20),
                  sceneTreatmentElementId: z.uuid(),
                  speakerCharacterId: z.uuid(),
                  subtext: z.string().trim().max(1_000),
                  text: z.string().trim().min(1).max(2_000),
                })
                .strict(),
            ]),
            (item) => item.sceneTreatmentElementId,
          )
            .min(1)
            .max(100),
          exitHook: z.string().trim().min(1).max(2_000),
          heading: z.string().trim().min(1).max(200),
          participants: uniqueBy(
            z
              .object({
                characterId: z.uuid(),
                exitChange: z.string().trim().min(1).max(1_000),
                hiddenGoal: z.string().trim().min(1).max(1_000),
                tactic: z.string().trim().min(1).max(1_000),
                visibleGoal: z.string().trim().min(1).max(1_000),
              })
              .strict(),
            (item) => item.characterId,
          )
            .min(1)
            .max(16),
          sceneContractId: z.uuid(),
          sceneTreatmentId: z.uuid(),
          turn: z.string().trim().min(1).max(2_000),
        })
        .strict(),
      (item) => item.sceneTreatmentId,
    ).max(6),
  })
  .strict()
  .superRefine((value, context) => {
    const upsertedScenes = new Set(value.sceneContractUpserts.map((item) => item.sceneContractId));
    const upsertedBeats = new Set(value.beatContractUpserts.map((item) => item.beatContractId));
    value.removedSceneContractIds.forEach((id, index) => {
      if (upsertedScenes.has(id)) {
        context.addIssue({
          code: 'custom',
          message: 'A Scene Contract cannot be upserted and removed in the same ChangeSet.',
          path: ['removedSceneContractIds', index],
        });
      }
    });
    value.removedBeatContractIds.forEach((id, index) => {
      if (upsertedBeats.has(id)) {
        context.addIssue({
          code: 'custom',
          message: 'A Beat Contract cannot be upserted and removed in the same ChangeSet.',
          path: ['removedBeatContractIds', index],
        });
      }
    });
    if (
      value.sceneContractUpserts.length === 0 &&
      value.beatContractUpserts.length === 0 &&
      value.removedSceneContractIds.length === 0 &&
      value.removedBeatContractIds.length === 0 &&
      value.sceneTreatmentUpserts.length === 0 &&
      value.removedSceneTreatmentIds.length === 0
    ) {
      context.addIssue({ code: 'custom', message: 'Scene planning ChangeSet cannot be empty.' });
    }
  });
export const scenePlanningStageProposalSchema = z
  .object({
    ...proposalReviewShape,
    changeSet: scenePlanningChangeSetSchema,
    coverage: z
      .object({
        nextScope: z.string().trim().min(1).max(500).nullable(),
        scope: z.string().trim().min(1).max(500),
        status: z.enum(['complete', 'in_progress']),
      })
      .strict(),
    stageId: z.literal('scene_planning'),
  })
  .strict();
export const storyPlotStageProposalSchema = z.union([
  episodeExpansionStageProposalSchema,
  plotStructureStageProposalSchema,
  scenePlanningStageProposalSchema,
]);
export const storyPlotStageAgentRunSchema = z
  .object({
    agentPresetVersionId: z.string().min(1).max(160),
    attemptCount: z.number().int().min(0).max(10),
    basePlotPlanVersionId: z.uuid().nullable(),
    baseStoryBaselineId: z.uuid(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: z.uuid(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().min(1).max(80).nullable(),
    modelId: z.string().min(1).max(120),
    providerId: storyAgentProviderIdSchema,
    promptTemplateVersionId: z.string().min(1).max(160),
    runId: z.uuid(),
    stageId: executableStoryPlotStageIdSchema,
    status: storyAgentRunStatusSchema,
  })
  .strict();
export const storyPlotStageAgentCandidateSchema = z
  .object({
    candidateId: z.uuid(),
    content: storyPlotStageProposalSchema,
    createdAt: z.iso.datetime(),
    runId: z.uuid(),
    stageId: executableStoryPlotStageIdSchema,
    status: storyAgentCandidateStatusSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.stageId !== value.content.stageId) {
      context.addIssue({
        code: 'custom',
        message: 'Candidate stage must match proposal stage.',
        path: ['stageId'],
      });
    }
  });
export const storyPlotStageAgentMessageSchema = z
  .object({
    candidateId: z.uuid().nullable(),
    content: z.string().trim().min(1).max(8_000),
    createdAt: z.iso.datetime(),
    messageId: z.uuid(),
    role: z.enum(['user', 'assistant']),
    runId: z.uuid(),
  })
  .strict();
export const storyPlotStageAgentCandidateHistoryEntrySchema = z
  .object({
    candidate: storyPlotStageAgentCandidateSchema,
    instruction: z.string().trim().min(1).max(4_000).nullable(),
    revision: z.number().int().min(1),
  })
  .strict();
export const storyPlotStageAgentWorkspaceSchema = z
  .object({
    activeRun: storyPlotStageAgentRunSchema.nullable(),
    candidateHistory: z.array(storyPlotStageAgentCandidateHistoryEntrySchema).max(50).default([]),
    decisions: z.array(creativeDecisionSchema).max(100).default([]),
    latestCandidate: storyPlotStageAgentCandidateSchema.nullable(),
    messages: z.array(storyPlotStageAgentMessageSchema).max(100).default([]),
    reviewReadiness: storyCandidateReviewReadinessSchema.default({ state: 'none' }),
    stageId: executableStoryPlotStageIdSchema,
  })
  .strict();
export const storyPlotStageAgentAdoptionResultSchema = z
  .object({
    plotPlan: plotPlanVersionSchema,
    workspace: storyPlotStageAgentWorkspaceSchema,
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

export const narrativeStartStoryPlotStageAgentRunRequestSchema = requestSchema(
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    intent: storyPlotStageAgentRunIntentSchema.optional(),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    stageId: executableStoryPlotStageIdSchema,
  },
);
export const narrativeGetStoryPlotStageAgentWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, stageId: executableStoryPlotStageIdSchema },
);
export const narrativeCancelStoryPlotStageAgentRunRequestSchema = requestSchema(
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid(), stageId: executableStoryPlotStageIdSchema },
);
export const narrativeAdoptStoryPlotStageAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  {
    candidateId: z.uuid(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: executableStoryPlotStageIdSchema,
  },
);
export const narrativeRejectStoryPlotStageAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  {
    candidateId: z.uuid(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: executableStoryPlotStageIdSchema,
  },
);

export const narrativeStartStoryPlotStageAgentRunResponseSchema = responseSchema(
  NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);
export const narrativeGetStoryPlotStageAgentWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);
export const narrativeCancelStoryPlotStageAgentRunResponseSchema = responseSchema(
  NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);
export const narrativeAdoptStoryPlotStageAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  storyPlotStageAgentAdoptionResultSchema,
);
export const narrativeRejectStoryPlotStageAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  storyPlotStageAgentWorkspaceSchema,
);

export type ExecutableStoryPlotStageId = z.infer<typeof executableStoryPlotStageIdSchema>;
export type StoryPlotStageAgentRunIntent = z.infer<typeof storyPlotStageAgentRunIntentSchema>;
export type StoryPlotStageProposal = z.infer<typeof storyPlotStageProposalSchema>;
export type StoryPlotStageAgentCandidateHistoryEntry = z.infer<
  typeof storyPlotStageAgentCandidateHistoryEntrySchema
>;
export type StoryPlotStageAgentMessage = z.infer<typeof storyPlotStageAgentMessageSchema>;
export type StoryPlotStageAgentWorkspace = z.infer<typeof storyPlotStageAgentWorkspaceSchema>;
export type StoryPlotStageAgentAdoptionResult = z.infer<
  typeof storyPlotStageAgentAdoptionResultSchema
>;
export type NarrativeStartStoryPlotStageAgentRunRequest = z.infer<
  typeof narrativeStartStoryPlotStageAgentRunRequestSchema
>;
export type NarrativeGetStoryPlotStageAgentWorkspaceRequest = z.infer<
  typeof narrativeGetStoryPlotStageAgentWorkspaceRequestSchema
>;
export type NarrativeCancelStoryPlotStageAgentRunRequest = z.infer<
  typeof narrativeCancelStoryPlotStageAgentRunRequestSchema
>;
export type NarrativeAdoptStoryPlotStageAgentCandidateRequest = z.infer<
  typeof narrativeAdoptStoryPlotStageAgentCandidateRequestSchema
>;
export type NarrativeRejectStoryPlotStageAgentCandidateRequest = z.infer<
  typeof narrativeRejectStoryPlotStageAgentCandidateRequestSchema
>;
export type StoryPlotStageAgentResponse =
  | z.infer<typeof narrativeStartStoryPlotStageAgentRunResponseSchema>
  | z.infer<typeof narrativeGetStoryPlotStageAgentWorkspaceResponseSchema>
  | z.infer<typeof narrativeCancelStoryPlotStageAgentRunResponseSchema>
  | z.infer<typeof narrativeAdoptStoryPlotStageAgentCandidateResponseSchema>
  | z.infer<typeof narrativeRejectStoryPlotStageAgentCandidateResponseSchema>;

function createRequest<O extends string, T>(operation: O, requestId: string, payload: T) {
  return { operation, payload, protocolVersion: PROTOCOL_VERSION, requestId };
}

export function createNarrativeStartStoryPlotStageAgentRunRequest(
  requestId: string,
  payload: NarrativeStartStoryPlotStageAgentRunRequest['payload'],
) {
  return narrativeStartStoryPlotStageAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeGetStoryPlotStageAgentWorkspaceRequest(
  requestId: string,
  payload: NarrativeGetStoryPlotStageAgentWorkspaceRequest['payload'],
) {
  return narrativeGetStoryPlotStageAgentWorkspaceRequestSchema.parse(
    createRequest(NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION, requestId, payload),
  );
}
export function createNarrativeCancelStoryPlotStageAgentRunRequest(
  requestId: string,
  payload: NarrativeCancelStoryPlotStageAgentRunRequest['payload'],
) {
  return narrativeCancelStoryPlotStageAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeAdoptStoryPlotStageAgentCandidateRequest(
  requestId: string,
  payload: NarrativeAdoptStoryPlotStageAgentCandidateRequest['payload'],
) {
  return narrativeAdoptStoryPlotStageAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}
export function createNarrativeRejectStoryPlotStageAgentCandidateRequest(
  requestId: string,
  payload: NarrativeRejectStoryPlotStageAgentCandidateRequest['payload'],
) {
  return narrativeRejectStoryPlotStageAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}

export function createStoryPlotStageAgentErrorResponse(
  operation:
    | typeof NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): StoryPlotStageAgentResponse {
  const schemas = {
    [NARRATIVE_START_STORY_PLOT_STAGE_AGENT_RUN_OPERATION]:
      narrativeStartStoryPlotStageAgentRunResponseSchema,
    [NARRATIVE_GET_STORY_PLOT_STAGE_AGENT_WORKSPACE_OPERATION]:
      narrativeGetStoryPlotStageAgentWorkspaceResponseSchema,
    [NARRATIVE_CANCEL_STORY_PLOT_STAGE_AGENT_RUN_OPERATION]:
      narrativeCancelStoryPlotStageAgentRunResponseSchema,
    [NARRATIVE_ADOPT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION]:
      narrativeAdoptStoryPlotStageAgentCandidateResponseSchema,
    [NARRATIVE_REJECT_STORY_PLOT_STAGE_AGENT_CANDIDATE_OPERATION]:
      narrativeRejectStoryPlotStageAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
