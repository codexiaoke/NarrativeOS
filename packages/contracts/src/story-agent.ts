import { z } from 'zod';

import { narrativeLoglineSchema, narrativeOverviewSchema, narrativeTitleSchema } from './narrative';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const NARRATIVE_START_STORY_AGENT_RUN_OPERATION =
  'narrative.startStoryAgentRun' as const;
export const NARRATIVE_GET_STORY_AGENT_WORKSPACE_OPERATION =
  'narrative.getStoryAgentWorkspace' as const;
export const NARRATIVE_CANCEL_STORY_AGENT_RUN_OPERATION =
  'narrative.cancelStoryAgentRun' as const;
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

export const loopbackOpenAiProviderSchema = z
  .object({
    baseUrl: z.url().max(500),
    modelId: z.string().trim().min(1).max(120),
  })
  .strict()
  .superRefine((provider, context) => {
    const loopbackUrlPattern = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:\/.*)?$/;
    if (!loopbackUrlPattern.test(provider.baseUrl)) {
      context.addIssue({
        code: 'custom',
        message: 'Only unauthenticated HTTP loopback OpenAI-compatible providers are allowed.',
      });
    }
  });

export const storyCoreCandidateContentSchema = z
  .object({
    logline: narrativeLoglineSchema,
    rationale: z.string().trim().min(1).max(2_000),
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

export const storyAgentWorkspaceSchema = z
  .object({
    activeRun: storyAgentRunSchema.nullable(),
    latestCandidate: storyAgentCandidateSchema.nullable(),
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
    provider: loopbackOpenAiProviderSchema,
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
export type StoryAgentCandidate = z.infer<typeof storyAgentCandidateSchema>;
export type StoryAgentRun = z.infer<typeof storyAgentRunSchema>;
export type StoryAgentWorkspace = z.infer<typeof storyAgentWorkspaceSchema>;
export type StoryCoreCandidateContent = z.infer<typeof storyCoreCandidateContentSchema>;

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
