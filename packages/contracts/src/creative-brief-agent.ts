import { z } from 'zod';

import { narrativeClassificationSelectionSchema } from './creative-classification';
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
  storyAgentProviderSchema,
  storyAgentRunStatusSchema,
} from './story-agent';

export const NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION =
  'narrative.startCreativeBriefAgentRun' as const;
export const NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION =
  'narrative.getCreativeBriefAgentWorkspace' as const;
export const NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION =
  'narrative.cancelCreativeBriefAgentRun' as const;
export const NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION =
  'narrative.adoptCreativeBriefAgentCandidate' as const;
export const NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION =
  'narrative.rejectCreativeBriefAgentCandidate' as const;

export const NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:start-creative-brief-agent-run' as const;
export const NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-creative-brief-agent-workspace' as const;
export const NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_CHANNEL =
  'narrativeos:narrative:cancel-creative-brief-agent-run' as const;
export const NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:adopt-creative-brief-agent-candidate' as const;
export const NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_CHANNEL =
  'narrativeos:narrative:reject-creative-brief-agent-candidate' as const;

export const creativeBriefResearchQuestionSchema = z
  .object({
    purpose: z.string().trim().min(1).max(500),
    question: z.string().trim().min(1).max(500),
  })
  .strict();

export const creativeBriefAnalysisSchema = z
  .object({
    audienceDescription: z.string().trim().min(1).max(500).nullable(),
    avoid: z.array(z.string().trim().min(1).max(300)).max(12),
    creativePriorities: z.array(z.string().trim().min(1).max(300)).max(8),
    desiredExperience: z.string().trim().min(1).max(1_200),
    mustKeep: z.array(z.string().trim().min(1).max(300)).max(12),
    productionConstraints: z.array(z.string().trim().min(1).max(300)).max(12),
    researchQuestions: z.array(creativeBriefResearchQuestionSchema).max(12),
  })
  .strict();

export const creativeSettingDocumentSchema = z
  .object({
    backgroundAndWorld: z
      .object({
        governingRules: z.array(z.string().trim().min(1).max(500)).max(8),
        timeAndPlace: z.string().trim().min(1).max(1_000),
        worldPremise: z.string().trim().min(1).max(1_500),
      })
      .strict(),
    creativeExpression: z
      .object({
        pacing: z.string().trim().min(1).max(600),
        pointOfView: z.string().trim().min(1).max(600),
        toneAndStyle: z.string().trim().min(1).max(1_000),
      })
      .strict(),
    logline: z.string().trim().min(1).max(500),
    storyEngine: z
      .object({
        centralConflict: z.string().trim().min(1).max(1_200),
        direction: z.string().trim().min(1).max(1_500),
        protagonistFocus: z.string().trim().min(1).max(1_000),
        stakes: z.string().trim().min(1).max(1_000),
      })
      .strict(),
    storyOverview: z.string().trim().min(1).max(2_000),
    thematicDesign: z
      .object({
        centralTheme: z.string().trim().min(1).max(800),
        dramaticQuestion: z.string().trim().min(1).max(800),
        emotionalExperience: z.string().trim().min(1).max(1_200),
      })
      .strict(),
    workingTitle: z.string().trim().min(1).max(120),
  })
  .strict();

export const creativeBriefDecisionOptionSchema = z
  .object({
    description: z.string().trim().min(1).max(500),
    impact: z.string().trim().min(1).max(800),
    label: z.string().trim().min(1).max(120),
    optionId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  })
  .strict();

export const creativeBriefDecisionProposalSchema = z
  .object({
    allowCustom: z.boolean(),
    context: z.string().trim().min(1).max(800),
    options: z.array(creativeBriefDecisionOptionSchema).min(2).max(4),
    question: z.string().trim().min(1).max(500),
    recommendationReason: z.string().trim().min(1).max(800),
    recommendedOptionId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  })
  .strict()
  .superRefine((proposal, context) => {
    const optionIds = proposal.options.map(({ optionId }) => optionId);
    if (new Set(optionIds).size !== optionIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Creative decision optionId values must be unique.',
        path: ['options'],
      });
    }
    if (!optionIds.includes(proposal.recommendedOptionId)) {
      context.addIssue({
        code: 'custom',
        message: 'recommendedOptionId must reference one of the decision options.',
        path: ['recommendedOptionId'],
      });
    }
  });

export const creativeBriefCandidateContentSchema = z
  .object({
    briefAnalysis: creativeBriefAnalysisSchema.optional(),
    creativeSetting: creativeSettingDocumentSchema.optional(),
    decisionProposals: z.array(creativeBriefDecisionProposalSchema).max(6).optional(),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(8),
    rationale: z.string().trim().min(1).max(2_000),
    selection: narrativeClassificationSelectionSchema,
    summary: z.string().trim().min(1).max(500),
  })
  .strict();

export const creativeBriefAgentRunSchema = z
  .object({
    agentPresetVersionId: z.string().min(1).max(160),
    attemptCount: z.number().int().min(0).max(10),
    baseClassificationVersionId: z.uuid().nullable(),
    completedAt: z.iso.datetime().nullable(),
    contextSnapshotId: z.uuid(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().min(1).max(80).nullable(),
    modelId: z.string().min(1).max(120),
    promptTemplateVersionId: z.string().min(1).max(160),
    providerId: z.enum(['deepseek', 'loopback_openai']),
    runId: z.uuid(),
    status: storyAgentRunStatusSchema,
    targetCanonScopeId: z.uuid(),
  })
  .strict();

export const creativeBriefAgentCandidateSchema = z
  .object({
    baseClassificationVersionId: z.uuid().nullable(),
    candidateId: z.uuid(),
    content: creativeBriefCandidateContentSchema,
    createdAt: z.iso.datetime(),
    runId: z.uuid(),
    status: storyAgentCandidateStatusSchema,
    targetCanonScopeId: z.uuid(),
  })
  .strict();

export const creativeBriefMessageSchema = z
  .object({
    candidateId: z.uuid().nullable(),
    content: z.string().trim().min(1).max(8_000),
    createdAt: z.iso.datetime(),
    messageId: z.uuid(),
    role: z.enum(['user', 'assistant']),
    runId: z.uuid(),
  })
  .strict();

export const creativeResearchSourceSchema = z
  .object({
    contentHash: z.string().length(64),
    excerpt: z.string().trim().min(1).max(1_500),
    language: z.enum(['en', 'ja', 'ko', 'zh']),
    providerId: z.literal('bing_web'),
    retrievedAt: z.iso.datetime(),
    sourceId: z.uuid(),
    title: z.string().trim().min(1).max(300),
    url: z.url().max(1_000),
  })
  .strict();

export const creativeResearchTaskSchema = z
  .object({
    attemptCount: z.number().int().min(0).max(10),
    completedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    errorCode: z.string().trim().min(1).max(80).nullable(),
    purpose: z.string().trim().min(1).max(500),
    question: z.string().trim().min(1).max(500),
    sources: z.array(creativeResearchSourceSchema).max(5),
    status: z.enum(['needs_attention', 'queued', 'running', 'succeeded']),
    taskId: z.uuid(),
  })
  .strict();

export const creativeResearchDossierSchema = z
  .object({
    candidateId: z.uuid(),
    completedTaskCount: z.number().int().nonnegative(),
    createdAt: z.iso.datetime(),
    dossierId: z.uuid(),
    providerId: z.literal('bing_web'),
    status: z.enum(['needs_attention', 'queued', 'running', 'succeeded']),
    tasks: z.array(creativeResearchTaskSchema).max(12),
    totalTaskCount: z.number().int().nonnegative().max(12),
  })
  .strict();

export const creativeBriefCandidateHistoryEntrySchema = z
  .object({
    candidate: creativeBriefAgentCandidateSchema,
    instruction: z.string().trim().min(1).max(4_000),
    revision: z.number().int().min(1),
  })
  .strict();

export const creativeBriefDecisionSchema = z
  .object({
    allowCustom: z.boolean(),
    context: z.string().trim().min(1).max(800).nullable(),
    decisionId: z.string().regex(/^decision:[a-f0-9]{64}$/),
    introducedCandidateId: z.uuid(),
    introducedRevision: z.number().int().min(1),
    kind: z.enum(['choice', 'clarification']),
    options: z.array(creativeBriefDecisionOptionSchema).max(4),
    question: z.string().trim().min(1).max(500),
    recommendationReason: z.string().trim().min(1).max(800).nullable(),
    recommendedOptionId: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,63}$/)
      .nullable(),
    resolution: z.string().trim().min(1).max(4_000).nullable(),
    resolvedCandidateId: z.uuid().nullable(),
    resolvedRevision: z.number().int().min(1).nullable(),
    status: z.enum(['pending', 'resolved']),
  })
  .strict()
  .superRefine((decision, context) => {
    const optionIds = decision.options.map(({ optionId }) => optionId);
    if (decision.kind === 'choice') {
      if (decision.options.length < 2) {
        context.addIssue({
          code: 'custom',
          message: 'Choice decisions require at least two options.',
          path: ['options'],
        });
      }
      if (
        decision.context === null ||
        decision.recommendationReason === null ||
        decision.recommendedOptionId === null ||
        !optionIds.includes(decision.recommendedOptionId)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Choice decision recommendation fields must reference a valid option.',
          path: ['recommendedOptionId'],
        });
      }
    } else if (
      decision.options.length > 0 ||
      decision.recommendedOptionId !== null ||
      decision.recommendationReason !== null
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Clarification decisions cannot contain choice options.',
        path: ['options'],
      });
    }
  });

export const creativeBriefAgentWorkspaceSchema = z
  .object({
    activeRun: creativeBriefAgentRunSchema.nullable(),
    candidateHistory: z.array(creativeBriefCandidateHistoryEntrySchema).max(50).default([]),
    decisions: z.array(creativeBriefDecisionSchema).max(100).default([]),
    latestCandidate: creativeBriefAgentCandidateSchema.nullable(),
    messages: z.array(creativeBriefMessageSchema).max(100),
    researchDossier: creativeResearchDossierSchema.nullable().default(null),
  })
  .strict();

export const creativeBriefAgentAdoptionResultSchema = z
  .object({
    workspace: creativeBriefAgentWorkspaceSchema,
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

export const narrativeStartCreativeBriefAgentRunRequestSchema = requestSchema(
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
  },
);
export const narrativeGetCreativeBriefAgentWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION,
  { projectId: projectIdSchema },
);
export const narrativeCancelCreativeBriefAgentRunRequestSchema = requestSchema(
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid() },
);
export const narrativeAdoptCreativeBriefAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  { candidateId: z.uuid(), idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);
export const narrativeRejectCreativeBriefAgentCandidateRequestSchema = requestSchema(
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  { candidateId: z.uuid(), idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema },
);

export const narrativeStartCreativeBriefAgentRunResponseSchema = responseSchema(
  NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  creativeBriefAgentWorkspaceSchema,
);
export const narrativeGetCreativeBriefAgentWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION,
  creativeBriefAgentWorkspaceSchema,
);
export const narrativeCancelCreativeBriefAgentRunResponseSchema = responseSchema(
  NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION,
  creativeBriefAgentWorkspaceSchema,
);
export const narrativeAdoptCreativeBriefAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  creativeBriefAgentAdoptionResultSchema,
);
export const narrativeRejectCreativeBriefAgentCandidateResponseSchema = responseSchema(
  NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  creativeBriefAgentWorkspaceSchema,
);

export type CreativeBriefCandidateContent = z.infer<typeof creativeBriefCandidateContentSchema>;
export type CreativeBriefAnalysis = z.infer<typeof creativeBriefAnalysisSchema>;
export type CreativeBriefResearchQuestion = z.infer<typeof creativeBriefResearchQuestionSchema>;
export type CreativeBriefDecisionOption = z.infer<typeof creativeBriefDecisionOptionSchema>;
export type CreativeBriefDecisionProposal = z.infer<typeof creativeBriefDecisionProposalSchema>;
export type CreativeSettingDocument = z.infer<typeof creativeSettingDocumentSchema>;
export type CreativeBriefMessage = z.infer<typeof creativeBriefMessageSchema>;
export type CreativeBriefCandidateHistoryEntry = z.infer<
  typeof creativeBriefCandidateHistoryEntrySchema
>;
export type CreativeBriefDecision = z.infer<typeof creativeBriefDecisionSchema>;
export type CreativeResearchDossier = z.infer<typeof creativeResearchDossierSchema>;
export type CreativeResearchSource = z.infer<typeof creativeResearchSourceSchema>;
export type CreativeResearchTask = z.infer<typeof creativeResearchTaskSchema>;
export type CreativeBriefAgentWorkspace = z.infer<typeof creativeBriefAgentWorkspaceSchema>;
export type NarrativeStartCreativeBriefAgentRunRequest = z.infer<
  typeof narrativeStartCreativeBriefAgentRunRequestSchema
>;
export type NarrativeGetCreativeBriefAgentWorkspaceRequest = z.infer<
  typeof narrativeGetCreativeBriefAgentWorkspaceRequestSchema
>;
export type NarrativeCancelCreativeBriefAgentRunRequest = z.infer<
  typeof narrativeCancelCreativeBriefAgentRunRequestSchema
>;
export type NarrativeAdoptCreativeBriefAgentCandidateRequest = z.infer<
  typeof narrativeAdoptCreativeBriefAgentCandidateRequestSchema
>;
export type NarrativeRejectCreativeBriefAgentCandidateRequest = z.infer<
  typeof narrativeRejectCreativeBriefAgentCandidateRequestSchema
>;
export type CreativeBriefAgentResponse =
  | z.infer<typeof narrativeStartCreativeBriefAgentRunResponseSchema>
  | z.infer<typeof narrativeGetCreativeBriefAgentWorkspaceResponseSchema>
  | z.infer<typeof narrativeCancelCreativeBriefAgentRunResponseSchema>
  | z.infer<typeof narrativeAdoptCreativeBriefAgentCandidateResponseSchema>
  | z.infer<typeof narrativeRejectCreativeBriefAgentCandidateResponseSchema>;

function createRequest<O extends string, T>(operation: O, requestId: string, payload: T) {
  return { operation, payload, protocolVersion: PROTOCOL_VERSION, requestId };
}

export function createNarrativeStartCreativeBriefAgentRunRequest(
  requestId: string,
  payload: NarrativeStartCreativeBriefAgentRunRequest['payload'],
) {
  return narrativeStartCreativeBriefAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION, requestId, payload),
  );
}

export function createNarrativeGetCreativeBriefAgentWorkspaceRequest(
  requestId: string,
  projectId: string,
) {
  return narrativeGetCreativeBriefAgentWorkspaceRequestSchema.parse(
    createRequest(NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION, requestId, { projectId }),
  );
}

export function createNarrativeCancelCreativeBriefAgentRunRequest(
  requestId: string,
  payload: NarrativeCancelCreativeBriefAgentRunRequest['payload'],
) {
  return narrativeCancelCreativeBriefAgentRunRequestSchema.parse(
    createRequest(NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION, requestId, payload),
  );
}

export function createNarrativeAdoptCreativeBriefAgentCandidateRequest(
  requestId: string,
  payload: NarrativeAdoptCreativeBriefAgentCandidateRequest['payload'],
) {
  return narrativeAdoptCreativeBriefAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}

export function createNarrativeRejectCreativeBriefAgentCandidateRequest(
  requestId: string,
  payload: NarrativeRejectCreativeBriefAgentCandidateRequest['payload'],
) {
  return narrativeRejectCreativeBriefAgentCandidateRequestSchema.parse(
    createRequest(NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION, requestId, payload),
  );
}

export function createCreativeBriefAgentErrorResponse(
  operation:
    | typeof NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION
    | typeof NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION
    | typeof NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION
    | typeof NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION
    | typeof NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION,
  requestId: string,
  error: ProtocolError,
): CreativeBriefAgentResponse {
  const schemas = {
    [NARRATIVE_START_CREATIVE_BRIEF_AGENT_RUN_OPERATION]:
      narrativeStartCreativeBriefAgentRunResponseSchema,
    [NARRATIVE_GET_CREATIVE_BRIEF_AGENT_WORKSPACE_OPERATION]:
      narrativeGetCreativeBriefAgentWorkspaceResponseSchema,
    [NARRATIVE_CANCEL_CREATIVE_BRIEF_AGENT_RUN_OPERATION]:
      narrativeCancelCreativeBriefAgentRunResponseSchema,
    [NARRATIVE_ADOPT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION]:
      narrativeAdoptCreativeBriefAgentCandidateResponseSchema,
    [NARRATIVE_REJECT_CREATIVE_BRIEF_AGENT_CANDIDATE_OPERATION]:
      narrativeRejectCreativeBriefAgentCandidateResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
