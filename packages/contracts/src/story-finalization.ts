import { z } from 'zod';

import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

const stableIdSchema = z.uuid();
const contentHashSchema = z.string().regex(/^[a-f0-9]{64}$/u);

export const NARRATIVE_RUN_STORY_VALIDATION_OPERATION = 'narrative.runStoryValidation' as const;
export const NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION =
  'narrative.getStoryFinalizationWorkspace' as const;
export const NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION = 'narrative.createScriptHandoff' as const;

export const NARRATIVE_RUN_STORY_VALIDATION_CHANNEL =
  'narrativeos:narrative:run-story-validation' as const;
export const NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_CHANNEL =
  'narrativeos:narrative:get-story-finalization-workspace' as const;
export const NARRATIVE_CREATE_SCRIPT_HANDOFF_CHANNEL =
  'narrativeos:narrative:create-script-handoff' as const;

export const storyValidationFindingSchema = z
  .object({
    code: z.enum([
      'STORY_GRAPH_CONFLICT',
      'EVENT_PARTICIPANT_MISSING',
      'PLOT_DIAGNOSTIC',
      'PLOT_MISSING_SCENES',
      'PLOT_MISSING_BEATS',
      'PLOT_BASELINE_MISMATCH',
    ]),
    message: z.string().trim().min(1).max(500),
    ownerId: z.string().trim().min(1).max(160).nullable(),
    ownerKind: z.enum(['plot_plan', 'project', 'scene_contract', 'story_graph']),
    remediation: z
      .object({
        instruction: z.string().trim().min(1).max(4_000),
        stageId: z.enum(['plot_structure', 'scene_planning', 'storyline', 'world_building']),
      })
      .strict(),
    severity: z.enum(['hard', 'soft']),
  })
  .strict();

export const storyValidationReportVersionSchema = z
  .object({
    contentHash: contentHashSchema,
    createdAt: z.iso.datetime(),
    findings: z.array(storyValidationFindingSchema).max(2_000),
    ontologyReleaseId: z.string().trim().min(1).max(160),
    plotPlanVersionId: stableIdSchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    status: z.enum(['blocked', 'passing']),
    storyBaselineId: stableIdSchema,
    targetCanonScopeId: stableIdSchema,
    validationReportId: stableIdSchema,
    validationReportVersionId: stableIdSchema,
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((value, context) => {
    const hasHardFinding = value.findings.some((finding) => finding.severity === 'hard');
    if ((value.status === 'blocked') !== hasHardFinding) {
      context.addIssue({
        code: 'custom',
        message: 'Validation status must agree with hard findings.',
        path: ['status'],
      });
    }
  });

export const scriptHandoffVersionSchema = z
  .object({
    contentHash: contentHashSchema,
    createdAt: z.iso.datetime(),
    ontologyReleaseId: z.string().trim().min(1).max(160),
    plotPlanVersionId: stableIdSchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    scriptHandoffId: stableIdSchema,
    scriptHandoffVersionId: stableIdSchema,
    status: z.literal('ready'),
    storyBaselineId: stableIdSchema,
    targetCanonScopeId: stableIdSchema,
    validationReportVersionId: stableIdSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const storyFinalizationWorkspaceSchema = z
  .object({
    currentHandoff: scriptHandoffVersionSchema.nullable(),
    currentReport: storyValidationReportVersionSchema.nullable(),
    handoffIsCurrent: z.boolean(),
    projectId: projectIdSchema,
    reportIsCurrent: z.boolean(),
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

export const narrativeRunStoryValidationRequestSchema = requestSchema(
  NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
  {
    expectedCurrentValidationReportVersionId: stableIdSchema.nullable(),
    expectedPlotPlanVersionId: stableIdSchema,
    expectedStoryBaselineId: stableIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
  },
);
export const narrativeGetStoryFinalizationWorkspaceRequestSchema = requestSchema(
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
  { projectId: projectIdSchema },
);
export const narrativeCreateScriptHandoffRequestSchema = requestSchema(
  NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  {
    expectedCurrentScriptHandoffVersionId: stableIdSchema.nullable(),
    expectedPlotPlanVersionId: stableIdSchema,
    expectedStoryBaselineId: stableIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    validationReportVersionId: stableIdSchema,
  },
);

export const narrativeRunStoryValidationResponseSchema = responseSchema(
  NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
  storyValidationReportVersionSchema,
);
export const narrativeGetStoryFinalizationWorkspaceResponseSchema = responseSchema(
  NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
  storyFinalizationWorkspaceSchema,
);
export const narrativeCreateScriptHandoffResponseSchema = responseSchema(
  NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  scriptHandoffVersionSchema,
);

export type StoryValidationReportVersion = z.infer<typeof storyValidationReportVersionSchema>;
export type StoryValidationFinding = z.infer<typeof storyValidationFindingSchema>;
export type ScriptHandoffVersion = z.infer<typeof scriptHandoffVersionSchema>;
export type StoryFinalizationWorkspace = z.infer<typeof storyFinalizationWorkspaceSchema>;
export type NarrativeRunStoryValidationRequest = z.infer<
  typeof narrativeRunStoryValidationRequestSchema
>;
export type NarrativeGetStoryFinalizationWorkspaceRequest = z.infer<
  typeof narrativeGetStoryFinalizationWorkspaceRequestSchema
>;
export type NarrativeCreateScriptHandoffRequest = z.infer<
  typeof narrativeCreateScriptHandoffRequestSchema
>;
export type StoryFinalizationResponse =
  | z.infer<typeof narrativeRunStoryValidationResponseSchema>
  | z.infer<typeof narrativeGetStoryFinalizationWorkspaceResponseSchema>
  | z.infer<typeof narrativeCreateScriptHandoffResponseSchema>;

export function createNarrativeRunStoryValidationRequest(
  requestId: string,
  payload: NarrativeRunStoryValidationRequest['payload'],
) {
  return narrativeRunStoryValidationRequestSchema.parse({
    operation: NARRATIVE_RUN_STORY_VALIDATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetStoryFinalizationWorkspaceRequest(
  requestId: string,
  projectId: string,
) {
  return narrativeGetStoryFinalizationWorkspaceRequestSchema.parse({
    operation: NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeCreateScriptHandoffRequest(
  requestId: string,
  payload: NarrativeCreateScriptHandoffRequest['payload'],
) {
  return narrativeCreateScriptHandoffRequestSchema.parse({
    operation: NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryFinalizationErrorResponse(
  operation:
    | typeof NARRATIVE_RUN_STORY_VALIDATION_OPERATION
    | typeof NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION
    | typeof NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION,
  requestId: string,
  error: ProtocolError,
): StoryFinalizationResponse {
  const schemas = {
    [NARRATIVE_RUN_STORY_VALIDATION_OPERATION]: narrativeRunStoryValidationResponseSchema,
    [NARRATIVE_GET_STORY_FINALIZATION_WORKSPACE_OPERATION]:
      narrativeGetStoryFinalizationWorkspaceResponseSchema,
    [NARRATIVE_CREATE_SCRIPT_HANDOFF_OPERATION]: narrativeCreateScriptHandoffResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
