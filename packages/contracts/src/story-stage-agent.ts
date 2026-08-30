import { z } from 'zod';

import { projectIdSchema } from './project';
import {
  narrativeTimeRangeSchema,
  storyEntityNarrativeProfileSchema,
  storyEntityTypeIdSchema,
  storyEventRoleSchema,
  storyEventTypeSchema,
  storyScalarValueSchema,
} from './narrative-graph';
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

export const NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION =
  'narrative.startStoryStageAgentRun' as const;
export const NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION =
  'narrative.getStoryStageAgentWorkspace' as const;
export const NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION =
  'narrative.cancelStoryStageAgentRun' as const;
export const NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION =
  'narrative.adoptStoryStageAgentCandidate' as const;
export const NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION =
  'narrative.rejectStoryStageAgentCandidate' as const;

export const NARRATIVE_START_STORY_STAGE_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:start-story-stage-agent-run' as const;
export const NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-story-stage-agent-workspace' as const;
export const NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:cancel-story-stage-agent-run' as const;
export const NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:adopt-story-stage-agent-candidate' as const;
export const NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:reject-story-stage-agent-candidate' as const;

export const executableStoryStageAgentStageIdSchema = z.enum(['world_building', 'storyline']);
export const proposedEntityKeySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/u);
export const stageAgentEntityRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), storyEntityId: z.uuid() }).strict(),
  z.object({ kind: z.literal('proposed'), proposedEntityKey: proposedEntityKeySchema }).strict(),
]);

const proposedEntitySchema = z
  .object({
    aliases: z.array(z.string().trim().min(1).max(120)).max(20),
    description: z.string().trim().max(2_000),
    displayName: z.string().trim().min(1).max(120),
    entityTypeId: storyEntityTypeIdSchema,
    narrativeProfile: storyEntityNarrativeProfileSchema.nullable().default(null),
    proposedEntityKey: proposedEntityKeySchema,
  })
  .strict();

const proposedEntityRevisionSchema = z
  .object({
    aliases: z.array(z.string().trim().min(1).max(120)).max(20),
    description: z.string().trim().max(2_000),
    displayName: z.string().trim().min(1).max(120),
    entityTypeId: storyEntityTypeIdSchema,
    expectedStoryEntityVersionId: z.uuid(),
    narrativeProfile: storyEntityNarrativeProfileSchema,
    storyEntityId: z.uuid(),
  })
  .strict();

const proposedAssertionCommon = {
  discourseRange: narrativeTimeRangeSchema.nullable(),
  predicateDefinitionId: z.string().regex(/^nos\.(?:field|rel)\.[a-z0-9_]+(?:\.[a-z0-9_]+)*$/u),
  subject: stageAgentEntityRefSchema,
  supersedesAssertionId: z.uuid().nullable().default(null),
  worldRange: narrativeTimeRangeSchema,
};
const proposedAssertionSchema = z.discriminatedUnion('predicateKind', [
  z
    .object({
      ...proposedAssertionCommon,
      object: stageAgentEntityRefSchema,
      predicateKind: z.literal('relation'),
    })
    .strict(),
  z
    .object({
      ...proposedAssertionCommon,
      predicateKind: z.literal('field'),
      value: storyScalarValueSchema,
    })
    .strict(),
]);

export const worldBuildingProposalSchema = z
  .object({
    assertions: z.array(proposedAssertionSchema).max(30),
    assertionEnds: z
      .array(z.object({ assertionId: z.uuid(), endWorldOrdinal: z.number().int().min(1) }).strict())
      .max(30)
      .default([]),
    decisionProposals: z.array(creativeDecisionProposalSchema).max(6).optional(),
    entities: z.array(proposedEntitySchema).max(12),
    entityRevisions: z.array(proposedEntityRevisionSchema).max(12).default([]),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
    rationale: z.string().trim().min(1).max(2_000),
    stageId: z.literal('world_building'),
    summary: z.string().trim().min(1).max(500),
  })
  .strict()
  .superRefine((proposal, context) => {
    if (
      proposal.entities.length +
        proposal.entityRevisions.length +
        proposal.assertions.length +
        proposal.assertionEnds.length ===
      0
    ) {
      context.addIssue({ code: 'custom', message: 'World proposal must contain a change.' });
    }
    const keys = new Set(proposal.entities.map((entity) => entity.proposedEntityKey));
    if (keys.size !== proposal.entities.length) {
      context.addIssue({ code: 'custom', message: 'Proposed entity keys must be unique.' });
    }
    for (const assertion of proposal.assertions) {
      for (const ref of [
        assertion.subject,
        assertion.predicateKind === 'relation' ? assertion.object : null,
      ]) {
        if (ref?.kind === 'proposed' && !keys.has(ref.proposedEntityKey)) {
          context.addIssue({
            code: 'custom',
            message: 'Assertion references an unknown proposed entity.',
          });
        }
      }
    }
    const revisionIds = new Set(proposal.entityRevisions.map(({ storyEntityId }) => storyEntityId));
    if (revisionIds.size !== proposal.entityRevisions.length) {
      context.addIssue({ code: 'custom', message: 'Entity revisions must be unique.' });
    }
    const endedIds = new Set(proposal.assertionEnds.map(({ assertionId }) => assertionId));
    if (endedIds.size !== proposal.assertionEnds.length) {
      context.addIssue({ code: 'custom', message: 'Assertion ends must be unique.' });
    }
    for (const entity of [...proposal.entities, ...proposal.entityRevisions]) {
      if (
        entity.narrativeProfile !== null &&
        entity.narrativeProfile.profileKind !== entity.entityTypeId.replace('nos.core.', '')
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Entity narrative profile kind must match the entity type.',
        });
      }
    }
  });

export const proposedEventKeySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/u);
export const stageAgentEventRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), storyEventId: z.uuid() }).strict(),
  z.object({ kind: z.literal('proposed'), proposedEventKey: proposedEventKeySchema }).strict(),
]);

const storylineAssertFactDeltaSchema = z.discriminatedUnion('predicateKind', [
  z
    .object({
      discourseRange: narrativeTimeRangeSchema.nullable(),
      kind: z.literal('assert_fact'),
      object: z.object({ storyEntityId: z.uuid() }).strict(),
      predicateDefinitionId: z.string().regex(/^nos\.rel\.[a-z0-9_]+(?:\.[a-z0-9_]+)*$/u),
      predicateKind: z.literal('relation'),
      subject: z.object({ storyEntityId: z.uuid() }).strict(),
      supersedesAssertionId: z.uuid().nullable().default(null),
      worldRange: narrativeTimeRangeSchema,
    })
    .strict(),
  z
    .object({
      discourseRange: narrativeTimeRangeSchema.nullable(),
      kind: z.literal('assert_fact'),
      predicateDefinitionId: z.string().regex(/^nos\.field\.[a-z0-9_]+(?:\.[a-z0-9_]+)*$/u),
      predicateKind: z.literal('field'),
      subject: z.object({ storyEntityId: z.uuid() }).strict(),
      supersedesAssertionId: z.uuid().nullable().default(null),
      value: storyScalarValueSchema,
      worldRange: narrativeTimeRangeSchema,
    })
    .strict(),
]);
const storylineStateDeltaSchema = z.union([
  storylineAssertFactDeltaSchema,
  z
    .object({
      assertionId: z.uuid(),
      endWorldOrdinal: z.number().int().min(1),
      kind: z.literal('end_fact'),
    })
    .strict(),
]);

const proposedEventCommon = {
  action: z.string().trim().min(1).max(2_000),
  causalPredecessors: z.array(stageAgentEventRefSchema).max(30).default([]),
  discourseRange: narrativeTimeRangeSchema.nullable(),
  eventType: storyEventTypeSchema,
  evidenceNote: z.string().trim().min(1).max(2_000),
  location: z.object({ storyEntityId: z.uuid() }).strict().nullable(),
  objective: z.string().trim().min(1).max(1_000),
  outcome: z.string().trim().min(1).max(2_000),
  participants: z
    .array(z.object({ role: storyEventRoleSchema, storyEntityId: z.uuid() }).strict())
    .max(30),
  stateDeltas: z.array(storylineStateDeltaSchema).max(60).default([]),
  title: z.string().trim().min(1).max(160),
  trigger: z.string().trim().min(1).max(1_000),
  turn: z.string().trim().min(1).max(1_000),
  worldRange: narrativeTimeRangeSchema,
};

const proposedEventSchema = z
  .object({ ...proposedEventCommon, proposedEventKey: proposedEventKeySchema })
  .strict();
const proposedEventRevisionSchema = z
  .object({
    ...proposedEventCommon,
    expectedStoryEventVersionId: z.uuid(),
    storyEventId: z.uuid(),
  })
  .strict();

export const storylineProposalSchema = z
  .object({
    decisionProposals: z.array(creativeDecisionProposalSchema).max(6).optional(),
    eventRevisions: z.array(proposedEventRevisionSchema).max(20).default([]),
    events: z.array(proposedEventSchema).max(20).default([]),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
    rationale: z.string().trim().min(1).max(2_000),
    stageId: z.literal('storyline'),
    summary: z.string().trim().min(1).max(500),
  })
  .strict()
  .superRefine((proposal, context) => {
    if (proposal.events.length + proposal.eventRevisions.length === 0) {
      context.addIssue({ code: 'custom', message: 'Storyline proposal must contain a change.' });
    }
    const proposedKeys = new Set(proposal.events.map(({ proposedEventKey }) => proposedEventKey));
    if (proposedKeys.size !== proposal.events.length) {
      context.addIssue({ code: 'custom', message: 'Proposed event keys must be unique.' });
    }
    const revisionIds = new Set(proposal.eventRevisions.map(({ storyEventId }) => storyEventId));
    if (revisionIds.size !== proposal.eventRevisions.length) {
      context.addIssue({ code: 'custom', message: 'Event revisions must be unique.' });
    }
    const proposedEdges = new Map<string, string[]>();
    for (const event of [...proposal.events, ...proposal.eventRevisions]) {
      const participantKeys = new Set(
        event.participants.map(({ role, storyEntityId }) => `${role}:${storyEntityId}`),
      );
      if (participantKeys.size !== event.participants.length) {
        context.addIssue({
          code: 'custom',
          message: 'Event participants must be unique by role and entity.',
        });
      }
      const causalKeys = event.causalPredecessors.map((ref) =>
        ref.kind === 'existing'
          ? `existing:${ref.storyEventId}`
          : `proposed:${ref.proposedEventKey}`,
      );
      if (new Set(causalKeys).size !== causalKeys.length) {
        context.addIssue({ code: 'custom', message: 'Causal predecessors must be unique.' });
      }
      const eventKey = 'proposedEventKey' in event ? event.proposedEventKey : null;
      for (const predecessor of event.causalPredecessors) {
        if (predecessor.kind === 'proposed' && !proposedKeys.has(predecessor.proposedEventKey)) {
          context.addIssue({ code: 'custom', message: 'Unknown proposed causal predecessor.' });
        }
        if (
          eventKey !== null &&
          predecessor.kind === 'proposed' &&
          predecessor.proposedEventKey === eventKey
        ) {
          context.addIssue({ code: 'custom', message: 'An event cannot cause itself.' });
        }
      }
      if (eventKey !== null) {
        proposedEdges.set(
          eventKey,
          event.causalPredecessors
            .filter(
              (ref): ref is Extract<typeof ref, { kind: 'proposed' }> => ref.kind === 'proposed',
            )
            .map(({ proposedEventKey }) => proposedEventKey),
        );
      }
      const outcomeOrdinal = event.worldRange.endOrdinal ?? event.worldRange.startOrdinal;
      for (const delta of event.stateDeltas) {
        const deltaOrdinal =
          delta.kind === 'end_fact' ? delta.endWorldOrdinal : delta.worldRange.startOrdinal;
        if (deltaOrdinal < outcomeOrdinal) {
          context.addIssue({
            code: 'custom',
            message: 'State delta cannot precede event outcome.',
          });
        }
      }
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const hasCycle = (key: string): boolean => {
      if (visiting.has(key)) return true;
      if (visited.has(key)) return false;
      visiting.add(key);
      const cyclic = (proposedEdges.get(key) ?? []).some((predecessor) => hasCycle(predecessor));
      visiting.delete(key);
      visited.add(key);
      return cyclic;
    };
    if ([...proposedEdges.keys()].some((key) => hasCycle(key))) {
      context.addIssue({ code: 'custom', message: 'Proposed causal graph must be acyclic.' });
    }
  });

export const storyStageAgentProposalSchema = z.discriminatedUnion('stageId', [
  worldBuildingProposalSchema,
  storylineProposalSchema,
]);
export const storyStageAgentRunSchema = z
  .object({
    agentPresetVersionId: z.string().min(1).max(160),
    attemptCount: z.number().int().min(0).max(10),
    baseStoryBaselineId: z.uuid(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: z.uuid(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().min(1).max(80).nullable(),
    modelId: z.string().min(1).max(120),
    providerId: storyAgentProviderIdSchema,
    promptTemplateVersionId: z.string().min(1).max(160),
    runId: z.uuid(),
    stageId: executableStoryStageAgentStageIdSchema,
    status: storyAgentRunStatusSchema,
  })
  .strict();
export const storyStageAgentCandidateSchema = z
  .object({
    candidateId: z.uuid(),
    content: storyStageAgentProposalSchema,
    createdAt: z.iso.datetime(),
    runId: z.uuid(),
    stageId: executableStoryStageAgentStageIdSchema,
    status: storyAgentCandidateStatusSchema,
  })
  .strict()
  .superRefine((candidate, context) => {
    if (candidate.stageId !== candidate.content.stageId) {
      context.addIssue({ code: 'custom', message: 'Candidate stage does not match its content.' });
    }
  });
export const storyStageAgentMessageSchema = z
  .object({
    candidateId: z.uuid().nullable(),
    content: z.string().trim().min(1).max(8_000),
    createdAt: z.iso.datetime(),
    messageId: z.uuid(),
    role: z.enum(['user', 'assistant']),
    runId: z.uuid(),
    stageId: executableStoryStageAgentStageIdSchema,
  })
  .strict();
export const storyStageAgentCandidateHistoryEntrySchema = z
  .object({
    candidate: storyStageAgentCandidateSchema,
    instruction: z.string().trim().min(1).max(4_000).nullable(),
    revision: z.number().int().min(1),
  })
  .strict();
export const storyStageAgentWorkspaceSchema = z
  .object({
    activeRun: storyStageAgentRunSchema.nullable(),
    candidateHistory: z.array(storyStageAgentCandidateHistoryEntrySchema).max(50).default([]),
    decisions: z.array(creativeDecisionSchema).max(100).default([]),
    latestCandidate: storyStageAgentCandidateSchema.nullable(),
    messages: z.array(storyStageAgentMessageSchema).max(100).default([]),
    reviewReadiness: storyCandidateReviewReadinessSchema.default({ state: 'none' }),
    stageId: executableStoryStageAgentStageIdSchema,
  })
  .strict();
export const storyStageAgentAdoptionResultSchema = z
  .object({
    changedRecordIds: z.array(z.uuid()).max(80),
    finalStoryBaselineId: z.uuid(),
    workspace: storyStageAgentWorkspaceSchema,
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

export const narrativeStartStoryStageAgentRunRequestSchema = requestSchema(
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    stageId: executableStoryStageAgentStageIdSchema,
  },
);
export const narrativeGetStoryStageAgentWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, stageId: executableStoryStageAgentStageIdSchema },
);
export const narrativeCancelStoryStageAgentRunRequestSchema = requestSchema(
  NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid(), stageId: executableStoryStageAgentStageIdSchema },
);
export const narrativeAdoptStoryStageAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  {
    candidateId: z.uuid(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: executableStoryStageAgentStageIdSchema,
  },
);
export const narrativeRejectStoryStageAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  {
    candidateId: z.uuid(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    stageId: executableStoryStageAgentStageIdSchema,
  },
);

export const narrativeStartStoryStageAgentRunResponseSchema = responseSchema(
  NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION,
  storyStageAgentWorkspaceSchema,
);
export const narrativeGetStoryStageAgentWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION,
  storyStageAgentWorkspaceSchema,
);
export const narrativeCancelStoryStageAgentRunResponseSchema = responseSchema(
  NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION,
  storyStageAgentWorkspaceSchema,
);
export const narrativeAdoptStoryStageAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  storyStageAgentAdoptionResultSchema,
);
export const narrativeRejectStoryStageAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  storyStageAgentWorkspaceSchema,
);

export type ExecutableStoryStageAgentStageId = z.infer<
  typeof executableStoryStageAgentStageIdSchema
>;
export type StoryStageAgentProposal = z.infer<typeof storyStageAgentProposalSchema>;
export type WorldBuildingProposal = z.infer<typeof worldBuildingProposalSchema>;
export type StorylineProposal = z.infer<typeof storylineProposalSchema>;
export type StoryStageAgentCandidateHistoryEntry = z.infer<
  typeof storyStageAgentCandidateHistoryEntrySchema
>;
export type StoryStageAgentMessage = z.infer<typeof storyStageAgentMessageSchema>;
export type StoryStageAgentWorkspace = z.infer<typeof storyStageAgentWorkspaceSchema>;
export type StoryStageAgentAdoptionResult = z.infer<typeof storyStageAgentAdoptionResultSchema>;
export type NarrativeStartStoryStageAgentRunRequest = z.infer<
  typeof narrativeStartStoryStageAgentRunRequestSchema
>;
export type NarrativeGetStoryStageAgentWorkspaceRequest = z.infer<
  typeof narrativeGetStoryStageAgentWorkspaceRequestSchema
>;
export type NarrativeCancelStoryStageAgentRunRequest = z.infer<
  typeof narrativeCancelStoryStageAgentRunRequestSchema
>;
export type NarrativeAdoptStoryStageAgentCandidateRequest = z.infer<
  typeof narrativeAdoptStoryStageAgentCandidateRequestSchema
>;
export type NarrativeRejectStoryStageAgentCandidateRequest = z.infer<
  typeof narrativeRejectStoryStageAgentCandidateRequestSchema
>;
export type StoryStageAgentResponse =
  | z.infer<typeof narrativeStartStoryStageAgentRunResponseSchema>
  | z.infer<typeof narrativeGetStoryStageAgentWorkspaceResponseSchema>
  | z.infer<typeof narrativeCancelStoryStageAgentRunResponseSchema>
  | z.infer<typeof narrativeAdoptStoryStageAgentCandidateResponseSchema>
  | z.infer<typeof narrativeRejectStoryStageAgentCandidateResponseSchema>;

function createRequest<O extends string, T>(operation: O, requestId: string, payload: T) {
  return { operation, payload, protocolVersion: PROTOCOL_VERSION, requestId };
}
export function createNarrativeStartStoryStageAgentRunRequest(
  requestId: string,
  payload: NarrativeStartStoryStageAgentRunRequest['payload'],
) {
  return narrativeStartStoryStageAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeGetStoryStageAgentWorkspaceRequest(
  requestId: string,
  payload: NarrativeGetStoryStageAgentWorkspaceRequest['payload'],
) {
  return narrativeGetStoryStageAgentWorkspaceRequestSchema.parse(
    createRequest(NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION, requestId, payload),
  );
}
export function createNarrativeCancelStoryStageAgentRunRequest(
  requestId: string,
  payload: NarrativeCancelStoryStageAgentRunRequest['payload'],
) {
  return narrativeCancelStoryStageAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION, requestId, payload),
  );
}
export function createNarrativeAdoptStoryStageAgentCandidateRequest(
  requestId: string,
  payload: NarrativeAdoptStoryStageAgentCandidateRequest['payload'],
) {
  return narrativeAdoptStoryStageAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}
export function createNarrativeRejectStoryStageAgentCandidateRequest(
  requestId: string,
  payload: NarrativeRejectStoryStageAgentCandidateRequest['payload'],
) {
  return narrativeRejectStoryStageAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}

export function createStoryStageAgentErrorResponse(
  operation:
    | typeof NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): StoryStageAgentResponse {
  const schemas = {
    [NARRATIVE_START_STORY_STAGE_AGENT_RUN_OPERATION]:
      narrativeStartStoryStageAgentRunResponseSchema,
    [NARRATIVE_GET_STORY_STAGE_AGENT_WORKSPACE_OPERATION]:
      narrativeGetStoryStageAgentWorkspaceResponseSchema,
    [NARRATIVE_CANCEL_STORY_STAGE_AGENT_RUN_OPERATION]:
      narrativeCancelStoryStageAgentRunResponseSchema,
    [NARRATIVE_ADOPT_STORY_STAGE_AGENT_CANDIDATE_OPERATION]:
      narrativeAdoptStoryStageAgentCandidateResponseSchema,
    [NARRATIVE_REJECT_STORY_STAGE_AGENT_CANDIDATE_OPERATION]:
      narrativeRejectStoryStageAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
