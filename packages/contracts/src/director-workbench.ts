import { z } from 'zod';
import { directingSceneWorkspaceSchema } from './directing-plans';
import { shotPlanVersionSchema, shotSequenceItemSchema } from './shot-contracts';
import { storyboardPanelVersionSchema } from './storyboard-panels';
import { sceneMediaGenerationUnitSchema } from './media-generation-handoff';
import { protocolErrorSchema, protocolVersionSchema, requestIdSchema } from './protocol';

export const DIRECTOR_GET_WORKSPACE_OPERATION = 'director.getWorkspace' as const;
export const DIRECTOR_CONFIRM_SHOT_OPERATION = 'director.confirmShot' as const;
export const DIRECTOR_GET_WORKSPACE_CHANNEL = 'narrativeos:director:get-workspace' as const;
export const DIRECTOR_CONFIRM_SHOT_CHANNEL = 'narrativeos:director:confirm-shot' as const;
const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const promptWorkflowSchema = z
  .object({ presetVersionId: z.uuid(), workflowProfileVersionId: z.uuid() })
  .strict();
export const directorConfirmationSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    shotId: z.uuid(),
    shotPlanVersionId: z.uuid(),
    schemeHash: hash,
    confirmedAt: z.iso.datetime(),
    source: z.enum(['user_click', 'user_message']),
    evidence: z.string().min(1).max(2000),
  })
  .strict();
export const directorVideoPromptSchema = z
  .object({
    positive: z.string().trim().min(1).max(100000),
    negative: z.string().trim().max(100000),
    baseSchemeHash: hash,
    updatedAt: z.iso.datetime(),
    preparedFor: promptWorkflowSchema.optional(),
  })
  .strict();
export const directorShotSchema = z
  .object({
    plan: shotPlanVersionSchema,
    item: shotSequenceItemSchema,
    start: storyboardPanelVersionSchema.nullable(),
    end: storyboardPanelVersionSchema.nullable(),
    units: z.array(sceneMediaGenerationUnitSchema),
    baseSchemeHash: hash.nullable(),
    videoPrompt: directorVideoPromptSchema.nullable(),
    schemeHash: hash.nullable(),
    confirmation: directorConfirmationSchema.nullable(),
    confirmationValid: z.boolean(),
    issues: z.array(z.string()),
  })
  .strict();
export const directorSceneSchema = z
  .object({
    directing: directingSceneWorkspaceSchema,
    shots: z.array(directorShotSchema),
    issues: z.array(z.string()),
    generationHandoffVersionId: z.uuid().nullable(),
  })
  .strict();
export const directorWorkspaceSchema = z
  .object({
    projectId: z.uuid(),
    scenes: z.array(directorSceneSchema),
  })
  .strict();
const request = <O extends string, S extends z.ZodRawShape>(operation: O, shape: S) =>
  z
    .object({
      operation: z.literal(operation),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      payload: z.object(shape).strict(),
    })
    .strict();
const response = <O extends string, S extends z.ZodType>(operation: O, result: S) =>
  z.discriminatedUnion('ok', [
    z
      .object({
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        ok: z.literal(true),
        result,
      })
      .strict(),
    z
      .object({
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        ok: z.literal(false),
        error: protocolErrorSchema,
      })
      .strict(),
  ]);
export const directorGetWorkspaceRequestSchema = request(DIRECTOR_GET_WORKSPACE_OPERATION, {
  projectId: z.uuid(),
});
export const directorGetWorkspaceResponseSchema = response(
  DIRECTOR_GET_WORKSPACE_OPERATION,
  directorWorkspaceSchema,
);
export const directorConfirmShotRequestSchema = request(DIRECTOR_CONFIRM_SHOT_OPERATION, {
  projectId: z.uuid(),
  shotId: z.uuid(),
  expectedSchemeHash: hash,
  source: z.enum(['user_click', 'user_message']),
  evidence: z.string().min(1).max(2000),
});
export const directorConfirmShotResponseSchema = response(
  DIRECTOR_CONFIRM_SHOT_OPERATION,
  directorConfirmationSchema,
);
export type DirectorWorkspace = z.infer<typeof directorWorkspaceSchema>;
export type DirectorScene = z.infer<typeof directorSceneSchema>;
export type DirectorShot = z.infer<typeof directorShotSchema>;
export type DirectorConfirmation = z.infer<typeof directorConfirmationSchema>;
export type DirectorConfirmShotInput = z.infer<typeof directorConfirmShotRequestSchema>['payload'];
export interface DirectorBridge {
  getWorkspace(projectId: string): Promise<DirectorWorkspace>;
  confirmShot(
    input: Omit<DirectorConfirmShotInput, 'source' | 'evidence'>,
  ): Promise<DirectorConfirmation>;
}

export const DIRECTOR_SAVE_VIDEO_PROMPT_OPERATION = 'director.saveVideoPrompt' as const;
export const directorSaveVideoPromptRequestSchema = request(DIRECTOR_SAVE_VIDEO_PROMPT_OPERATION, {
  projectId: z.uuid(),
  shotId: z.uuid(),
  expectedBaseSchemeHash: hash,
  expectedPromptHash: hash.nullable().optional(),
  preparedFor: promptWorkflowSchema.optional(),
  positive: z.string().trim().min(1).max(100000),
  negative: z.string().trim().max(100000),
});
export const directorSaveVideoPromptResponseSchema = response(
  DIRECTOR_SAVE_VIDEO_PROMPT_OPERATION,
  directorVideoPromptSchema,
);
export type DirectorSaveVideoPromptInput = z.infer<
  typeof directorSaveVideoPromptRequestSchema
>['payload'];
