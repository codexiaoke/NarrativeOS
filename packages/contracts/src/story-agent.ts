import { z } from 'zod';

import {
  DEEPSEEK_PROVIDER_ID,
  LOOPBACK_OPENAI_PROVIDER_ID,
  aiProviderBaseUrlSchema,
  aiProviderCredentialRefSchema,
  aiProviderProfileIdSchema,
  aiReasoningEffortSchema,
} from './ai-provider';
import { creativeDecisionProposalSchema, creativeDecisionSchema } from './creative-decision';
import {
  narrativeLoglineSchema,
  narrativeOverviewSchema,
  narrativeTitleSchema,
  storyCoreDocumentSchema,
} from './narrative';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_START_STORY_AGENT_RUN_OPERATION = 'narrative.startStoryAgentRun' as const;
export const NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION =
  'narrative.getStoryAgentWorkspace' as const;
export const NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION = 'narrative.cancelStoryAgentRun' as const;
export const NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION =
  'narrative.adoptStoryAgentCandidate' as const;
export const NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION =
  'narrative.rejectStoryAgentCandidate' as const;

export const NARRATIVE_START_STORY_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:start-story-agent-run' as const;
export const NARRATIVE_GET_STORY_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-story-agent-workspace' as const;
export const NARRATIVE_CANCEL_STORY_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:cancel-story-agent-run' as const;
export const NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:adopt-story-agent-candidate' as const;
export const NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:reject-story-agent-candidate' as const;

export const storyAgentRunStatusSchema = z.enum([
  'prepared',
  'running',
  'reviewable',
  'failed',
  'cancelled',
  'interrupted',
]);
export const storyAgentCandidateStatusSchema = z.enum(['pending', 'adopted', 'rejected']);

export const storyCandidateStaleReasonSchema = z.enum([
  'base_classification_changed',
  'base_handoff_changed',
  'base_plot_changed',
  'base_script_changed',
  'base_story_changed',
  'target_canon_changed',
]);

export const storyCandidateReviewReadinessSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('actionable') }).strict(),
  z.object({ state: z.literal('closed') }).strict(),
  z.object({ state: z.literal('none') }).strict(),
  z
    .object({
      reason: storyCandidateStaleReasonSchema,
      state: z.literal('stale'),
    })
    .strict(),
]);

export const loopbackOpenAiProviderSchema = z
  .object({
    baseUrl: z.url().max(500),
    modelId: z.string().trim().min(1).max(120),
    reasoningEffort: aiReasoningEffortSchema.optional(),
    providerId: z.literal('loopback_openai'),
  })
  .strict()
  .superRefine((provider, context) => {
    const loopbackUrlPattern =
      /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:\/.*)?$/;
    if (!loopbackUrlPattern.test(provider.baseUrl)) {
      context.addIssue({
        code: 'custom',
        message: 'Only unauthenticated HTTP loopback OpenAI-compatible providers are allowed.',
      });
    }
  });

export const deepSeekStoryAgentProviderSchema = z
  .object({
    baseUrl: aiProviderBaseUrlSchema,
    credentialRef: aiProviderCredentialRefSchema,
    dataOutboundApproved: z.literal(true),
    modelId: z.string().trim().min(1).max(120),
    reasoningEffort: aiReasoningEffortSchema.optional(),
    providerId: z.literal(DEEPSEEK_PROVIDER_ID),
  })
  .strict();

export const apiKeyStoryAgentProviderSchema = z
  .object({
    baseUrl: aiProviderBaseUrlSchema,
    credentialRef: aiProviderCredentialRefSchema,
    dataOutboundApproved: z.literal(true),
    modelId: z.string().trim().min(1).max(120),
    reasoningEffort: aiReasoningEffortSchema.optional(),
    providerId: aiProviderProfileIdSchema,
  })
  .strict()
  .superRefine((provider, context) => {
    if (
      provider.providerId === 'loopback_openai' ||
      provider.providerId === LOOPBACK_OPENAI_PROVIDER_ID
    ) {
      context.addIssue({
        code: 'custom',
        message: 'The reserved loopback Provider ID cannot use API-key authentication.',
        path: ['providerId'],
      });
    }
  });

export const storyAgentProviderSchema = z.union([
  loopbackOpenAiProviderSchema,
  apiKeyStoryAgentProviderSchema,
]);

export const storyAgentProviderIdSchema = aiProviderProfileIdSchema;

export const storyCoreCandidateContentSchema = z
  .object({
    decisionProposals: z.array(creativeDecisionProposalSchema).max(6).optional(),
    logline: narrativeLoglineSchema,
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
    rationale: z.string().trim().min(1).max(2_000),
    storyCore: storyCoreDocumentSchema.optional(),
    themeDirection: z.string().trim().min(1).max(500),
    title: narrativeTitleSchema,
  })
  .strict();

export const storyAgentRunSchema = z
  .object({
    agentPresetVersionId: z.string().min(1).max(120),
    attemptCount: z.number().int().min(0).max(10),
    baseStoryBaselineId: z.uuid(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: z.uuid(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().min(1).max(80).nullable(),
    modelId: z.string().min(1).max(120),
    providerId: storyAgentProviderIdSchema,
    promptTemplateVersionId: z.string().min(1).max(120),
    runId: z.uuid(),
    status: storyAgentRunStatusSchema,
  })
  .strict();

export const storyAgentCandidateSchema = z
  .object({
    candidateId: z.uuid(),
    content: storyCoreCandidateContentSchema,
    createdAt: z.iso.datetime(),
    runId: z.uuid(),
    status: storyAgentCandidateStatusSchema,
  })
  .strict();

export const storyAgentMessageSchema = z
  .object({
    candidateId: z.uuid().nullable(),
    content: z.string().trim().min(1).max(8_000),
    createdAt: z.iso.datetime(),
    messageId: z.uuid(),
    role: z.enum(['user', 'assistant']),
    runId: z.uuid(),
  })
  .strict();

export const storyAgentCandidateHistoryEntrySchema = z
  .object({
    candidate: storyAgentCandidateSchema,
    instruction: z.string().trim().min(1).max(4_000),
    revision: z.number().int().min(1),
  })
  .strict();

export const storyAgentWorkspaceSchema = z
  .object({
    activeRun: storyAgentRunSchema.nullable(),
    candidateHistory: z.array(storyAgentCandidateHistoryEntrySchema).max(50).default([]),
    decisions: z.array(creativeDecisionSchema).max(100).default([]),
    latestCandidate: storyAgentCandidateSchema.nullable(),
    messages: z.array(storyAgentMessageSchema).max(100).default([]),
    reviewReadiness: storyCandidateReviewReadinessSchema.default({ state: 'none' }),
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

function responseSchema<T extends string, R extends z.ZodType>(operation: T, result: R) {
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

export const narrativeStartStoryAgentRunRequestSchema = requestSchema(
  NARRATIVE_START_STORY_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
  },
);
export const narrativeGetStoryAgentWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema },
);
export const narrativeCancelStoryAgentRunRequestSchema = requestSchema(
  NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid() },
);
export const narrativeAdoptStoryAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION,
  { candidateId: z.uuid(), idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);
export const narrativeRejectStoryAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
  { candidateId: z.uuid(), idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);

export const narrativeStartStoryAgentRunResponseSchema = responseSchema(
  NARRATIVE_START_STORY_AGENT_RUN_OPERATION,
  storyAgentWorkspaceSchema,
);
export const narrativeGetStoryAgentWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION,
  storyAgentWorkspaceSchema,
);
export const narrativeCancelStoryAgentRunResponseSchema = responseSchema(
  NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION,
  storyAgentWorkspaceSchema,
);
export const narrativeAdoptStoryAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION,
  z.object({ narrative: narrativeOverviewSchema, workspace: storyAgentWorkspaceSchema }).strict(),
);
export const narrativeRejectStoryAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
  storyAgentWorkspaceSchema,
);

export type LoopbackOpenAiProvider = z.infer<typeof loopbackOpenAiProviderSchema>;
export type DeepSeekStoryAgentProvider = z.infer<typeof deepSeekStoryAgentProviderSchema>;
export type ApiKeyStoryAgentProvider = z.infer<typeof apiKeyStoryAgentProviderSchema>;
export type StoryAgentProvider = z.infer<typeof storyAgentProviderSchema>;

export function storyAgentProviderCredentialRef(provider: StoryAgentProvider): string | null {
  return 'credentialRef' in provider ? provider.credentialRef : null;
}

export function storyAgentProviderUsesOutboundData(provider: StoryAgentProvider): boolean {
  return 'credentialRef' in provider;
}
export type StoryAgentCandidate = z.infer<typeof storyAgentCandidateSchema>;
export type StoryAgentCandidateHistoryEntry = z.infer<typeof storyAgentCandidateHistoryEntrySchema>;
export type StoryAgentMessage = z.infer<typeof storyAgentMessageSchema>;
export type StoryAgentRun = z.infer<typeof storyAgentRunSchema>;
export type StoryAgentWorkspace = z.infer<typeof storyAgentWorkspaceSchema>;
export type StoryCandidateReviewReadiness = z.infer<typeof storyCandidateReviewReadinessSchema>;
export type StoryCandidateStaleReason = z.infer<typeof storyCandidateStaleReasonSchema>;
export type StoryCoreCandidateContent = z.infer<typeof storyCoreCandidateContentSchema>;
export type NarrativeStartStoryAgentRunRequest = z.infer<
  typeof narrativeStartStoryAgentRunRequestSchema
>;
export type NarrativeGetStoryAgentWorkspaceRequest = z.infer<
  typeof narrativeGetStoryAgentWorkspaceRequestSchema
>;
export type NarrativeCancelStoryAgentRunRequest = z.infer<
  typeof narrativeCancelStoryAgentRunRequestSchema
>;
export type NarrativeAdoptStoryAgentCandidateRequest = z.infer<
  typeof narrativeAdoptStoryAgentCandidateRequestSchema
>;
export type NarrativeRejectStoryAgentCandidateRequest = z.infer<
  typeof narrativeRejectStoryAgentCandidateRequestSchema
>;
export type StoryAgentResponse =
  | z.infer<typeof narrativeStartStoryAgentRunResponseSchema>
  | z.infer<typeof narrativeGetStoryAgentWorkspaceResponseSchema>
  | z.infer<typeof narrativeCancelStoryAgentRunResponseSchema>
  | z.infer<typeof narrativeAdoptStoryAgentCandidateResponseSchema>
  | z.infer<typeof narrativeRejectStoryAgentCandidateResponseSchema>;

export function createNarrativeStartStoryAgentRunRequest(
  requestId: string,
  payload: z.infer<typeof narrativeStartStoryAgentRunRequestSchema>['payload'],
) {
  return narrativeStartStoryAgentRunRequestSchema.parse({
    operation: NARRATIVE_START_STORY_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetStoryAgentWorkspaceRequest(requestId: string, projectId: string) {
  return narrativeGetStoryAgentWorkspaceRequestSchema.parse({
    operation: NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeCancelStoryAgentRunRequest(
  requestId: string,
  payload: NarrativeCancelStoryAgentRunRequest['payload'],
) {
  return narrativeCancelStoryAgentRunRequestSchema.parse({
    operation: NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeAdoptStoryAgentCandidateRequest(
  requestId: string,
  payload: NarrativeAdoptStoryAgentCandidateRequest['payload'],
) {
  return narrativeAdoptStoryAgentCandidateRequestSchema.parse({
    operation: NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeRejectStoryAgentCandidateRequest(
  requestId: string,
  payload: NarrativeRejectStoryAgentCandidateRequest['payload'],
) {
  return narrativeRejectStoryAgentCandidateRequestSchema.parse({
    operation: NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryAgentErrorResponse(
  operation:
    | typeof NARRATIVE_START_STORY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): StoryAgentResponse {
  const schemas = {
    [NARRATIVE_START_STORY_AGENT_RUN_OPERATION]: narrativeStartStoryAgentRunResponseSchema,
    [NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION]: narrativeGetStoryAgentWorkspaceResponseSchema,
    [NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION]: narrativeCancelStoryAgentRunResponseSchema,
    [NARRATIVE_ADOPT_STORY_AGENT_CANDIDATE_OPERATION]:
      narrativeAdoptStoryAgentCandidateResponseSchema,
    [NARRATIVE_REJECT_STORY_AGENT_CANDIDATE_OPERATION]:
      narrativeRejectStoryAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
