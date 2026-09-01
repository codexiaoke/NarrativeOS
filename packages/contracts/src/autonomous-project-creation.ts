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
import { storyAgentProviderSchema } from './story-agent';

export const PROJECT_START_AUTONOMOUS_CREATION_OPERATION =
  'project.startAutonomousCreation' as const;
export const PROJECT_GET_AUTONOMOUS_CREATION_OPERATION = 'project.getAutonomousCreation' as const;
export const PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION =
  'project.resumeAutonomousCreation' as const;
export const PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION =
  'project.cancelAutonomousCreation' as const;

export const PROJECT_START_AUTONOMOUS_CREATION_CHANNEL =
  'narrativeos:project:start-autonomous-creation' as const;
export const PROJECT_GET_AUTONOMOUS_CREATION_CHANNEL =
  'narrativeos:project:get-autonomous-creation' as const;
export const PROJECT_RESUME_AUTONOMOUS_CREATION_CHANNEL =
  'narrativeos:project:resume-autonomous-creation' as const;
export const PROJECT_CANCEL_AUTONOMOUS_CREATION_CHANNEL =
  'narrativeos:project:cancel-autonomous-creation' as const;

export const autonomousProjectCreationStageIdSchema = z.enum([
  'story',
  'screenplays',
  'storyboards',
]);
export const autonomousProjectCreationTargetSchema = z.enum([
  'formal_screenplays',
  'formal_storyboards',
]);
export const autonomousProjectCreationRunStatusSchema = z.enum([
  'queued',
  'running',
  'blocked',
  'completed',
  'cancelled',
  'failed',
]);

export const autonomousProjectCreationChildSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('story'), runId: z.uuid() }).strict(),
  z.object({ batchId: z.uuid(), kind: z.literal('screenplay_batch') }).strict(),
  z
    .object({
      episodeContractId: z.uuid(),
      kind: z.literal('scene'),
      runId: z.uuid(),
      scriptSceneId: z.uuid(),
      structuredScriptVersionId: z.uuid(),
    })
    .strict(),
]);

const progressCounterSchema = z
  .object({
    completed: z.number().int().min(0).max(500_000),
    total: z.number().int().min(0).max(500_000),
  })
  .strict()
  .refine((value) => value.completed <= value.total, 'Completed progress cannot exceed total.');

export const autonomousProjectCreationRunSchema = z
  .object({
    activeChild: autonomousProjectCreationChildSchema.nullable(),
    activeStageId: autonomousProjectCreationStageIdSchema.nullable(),
    authorization: z.literal('user_scoped_auto_adopt'),
    blocked: z
      .object({
        code: z.string().trim().min(1).max(80),
        episodeContractId: z.uuid().nullable(),
        message: z.string().trim().min(1).max(500),
        scriptSceneId: z.uuid().nullable(),
        stageId: autonomousProjectCreationStageIdSchema,
      })
      .strict()
      .nullable(),
    completedAt: z.iso.datetime().nullable(),
    completedStageIds: z.array(autonomousProjectCreationStageIdSchema).max(3),
    createdAt: z.iso.datetime(),
    failure: z
      .object({
        code: z.string().trim().min(1).max(80),
        message: z.string().trim().min(1).max(500),
      })
      .strict()
      .nullable(),
    policy: z.literal('auto_adopt_with_gates'),
    progress: z
      .object({
        episodes: progressCounterSchema,
        scenes: progressCounterSchema,
        stages: z
          .object({
            completed: z.number().int().min(0).max(3),
            total: z.union([z.literal(2), z.literal(3)]),
          })
          .strict(),
      })
      .strict(),
    projectId: projectIdSchema,
    resumeCount: z.number().int().min(0).max(100),
    runId: z.uuid(),
    status: autonomousProjectCreationRunStatusSchema,
    target: autonomousProjectCreationTargetSchema,
    updatedAt: z.iso.datetime(),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((run, context) => {
    const stages =
      run.target === 'formal_screenplays'
        ? (['story', 'screenplays'] as const)
        : (['story', 'screenplays', 'storyboards'] as const);
    const terminal = ['cancelled', 'completed', 'failed'].includes(run.status);
    if (!run.completedStageIds.every((stageId, index) => stages[index] === stageId)) {
      context.addIssue({
        code: 'custom',
        message: 'Completed project stages must be a strict workflow prefix.',
        path: ['completedStageIds'],
      });
    }
    if ((run.status === 'blocked') !== (run.blocked !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Blocked run status must agree with blocked details.',
        path: ['blocked'],
      });
    }
    if ((run.status === 'failed') !== (run.failure !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Failed run status must agree with failure details.',
        path: ['failure'],
      });
    }
    if (run.progress.stages.completed !== run.completedStageIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Stage progress must agree with completed stages.',
        path: ['progress', 'stages', 'completed'],
      });
    }
    if (run.progress.stages.total !== stages.length) {
      context.addIssue({
        code: 'custom',
        message: 'Stage total must agree with the requested project target.',
        path: ['progress', 'stages', 'total'],
      });
    }
    if (terminal !== (run.completedAt !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Terminal run status must agree with completion time.',
        path: ['completedAt'],
      });
    }
    if (terminal && (run.activeStageId !== null || run.activeChild !== null)) {
      context.addIssue({
        code: 'custom',
        message: 'Terminal project runs cannot retain active work.',
        path: ['activeStageId'],
      });
    }
    if (!terminal) {
      const expectedStageId = stages[run.completedStageIds.length] ?? null;
      if (run.activeStageId !== expectedStageId) {
        context.addIssue({
          code: 'custom',
          message: 'Active project stage must follow completed stage progress.',
          path: ['activeStageId'],
        });
      }
    }
    if (run.activeChild !== null && run.status !== 'running') {
      context.addIssue({
        code: 'custom',
        message: 'Only running project creation can retain an active child.',
        path: ['activeChild'],
      });
    }
    if (run.status === 'completed' && run.completedStageIds.length !== stages.length) {
      context.addIssue({
        code: 'custom',
        message: 'Completed project runs must include every stage.',
        path: ['completedStageIds'],
      });
    }
    if (run.completedStageIds.includes('screenplays')) {
      if (
        run.progress.episodes.total === 0 ||
        run.progress.episodes.completed !== run.progress.episodes.total
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Completed screenplay stage requires every planned episode.',
          path: ['progress', 'episodes'],
        });
      }
    }
    if (run.completedStageIds.includes('storyboards')) {
      if (
        run.progress.scenes.total === 0 ||
        run.progress.scenes.completed !== run.progress.scenes.total
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Completed storyboard stage requires every script scene.',
          path: ['progress', 'scenes'],
        });
      }
    }
    if (run.target === 'formal_screenplays' && run.activeChild?.kind === 'scene') {
      context.addIssue({
        code: 'custom',
        message: 'Screenplay-only project creation cannot retain a Storyboard Scene child.',
        path: ['activeChild'],
      });
    }
  });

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

function responseSchema<O extends string>(operation: O) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: autonomousProjectCreationRunSchema,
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

export const projectStartAutonomousCreationRequestSchema = requestSchema(
  PROJECT_START_AUTONOMOUS_CREATION_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema,
    target: autonomousProjectCreationTargetSchema,
  },
);
export const projectGetAutonomousCreationRequestSchema = requestSchema(
  PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
  { projectId: projectIdSchema, runId: z.uuid().nullable() },
);
export const projectCancelAutonomousCreationRequestSchema = requestSchema(
  PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION,
  { idempotencyKey: idempotencyKeySchema, projectId: projectIdSchema, runId: z.uuid() },
);
export const projectResumeAutonomousCreationRequestSchema = requestSchema(
  PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    provider: storyAgentProviderSchema.optional(),
    runId: z.uuid(),
  },
);

export const projectStartAutonomousCreationResponseSchema = responseSchema(
  PROJECT_START_AUTONOMOUS_CREATION_OPERATION,
);
export const projectGetAutonomousCreationResponseSchema = responseSchema(
  PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
);
export const projectCancelAutonomousCreationResponseSchema = responseSchema(
  PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION,
);
export const projectResumeAutonomousCreationResponseSchema = responseSchema(
  PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION,
);

export function createProjectStartAutonomousCreationRequest(
  requestId: string,
  payload: ProjectStartAutonomousCreationRequest['payload'],
) {
  return projectStartAutonomousCreationRequestSchema.parse({
    operation: PROJECT_START_AUTONOMOUS_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectGetAutonomousCreationRequest(
  requestId: string,
  payload: ProjectGetAutonomousCreationRequest['payload'],
) {
  return projectGetAutonomousCreationRequestSchema.parse({
    operation: PROJECT_GET_AUTONOMOUS_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectCancelAutonomousCreationRequest(
  requestId: string,
  payload: ProjectCancelAutonomousCreationRequest['payload'],
) {
  return projectCancelAutonomousCreationRequestSchema.parse({
    operation: PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectResumeAutonomousCreationRequest(
  requestId: string,
  payload: ProjectResumeAutonomousCreationRequest['payload'],
) {
  return projectResumeAutonomousCreationRequestSchema.parse({
    operation: PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

function errorResponse(operation: string, requestId: string, error: ProtocolError) {
  return {
    error: protocolErrorSchema.parse(error),
    ok: false as const,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  };
}

export function createProjectStartAutonomousCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return projectStartAutonomousCreationResponseSchema.parse(
    errorResponse(PROJECT_START_AUTONOMOUS_CREATION_OPERATION, requestId, error),
  );
}

export function createProjectGetAutonomousCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return projectGetAutonomousCreationResponseSchema.parse(
    errorResponse(PROJECT_GET_AUTONOMOUS_CREATION_OPERATION, requestId, error),
  );
}

export function createProjectCancelAutonomousCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return projectCancelAutonomousCreationResponseSchema.parse(
    errorResponse(PROJECT_CANCEL_AUTONOMOUS_CREATION_OPERATION, requestId, error),
  );
}

export function createProjectResumeAutonomousCreationErrorResponse(
  requestId: string,
  error: ProtocolError,
) {
  return projectResumeAutonomousCreationResponseSchema.parse(
    errorResponse(PROJECT_RESUME_AUTONOMOUS_CREATION_OPERATION, requestId, error),
  );
}

export type AutonomousProjectCreationStageId = z.infer<
  typeof autonomousProjectCreationStageIdSchema
>;
export type AutonomousProjectCreationRun = z.infer<typeof autonomousProjectCreationRunSchema>;
export type AutonomousProjectCreationChild = z.infer<typeof autonomousProjectCreationChildSchema>;
export type ProjectStartAutonomousCreationRequest = z.infer<
  typeof projectStartAutonomousCreationRequestSchema
>;
export type ProjectGetAutonomousCreationRequest = z.infer<
  typeof projectGetAutonomousCreationRequestSchema
>;
export type ProjectCancelAutonomousCreationRequest = z.infer<
  typeof projectCancelAutonomousCreationRequestSchema
>;
export type ProjectResumeAutonomousCreationRequest = z.infer<
  typeof projectResumeAutonomousCreationRequestSchema
>;
export type ProjectStartAutonomousCreationResponse = z.infer<
  typeof projectStartAutonomousCreationResponseSchema
>;
export type ProjectGetAutonomousCreationResponse = z.infer<
  typeof projectGetAutonomousCreationResponseSchema
>;
export type ProjectCancelAutonomousCreationResponse = z.infer<
  typeof projectCancelAutonomousCreationResponseSchema
>;
export type ProjectResumeAutonomousCreationResponse = z.infer<
  typeof projectResumeAutonomousCreationResponseSchema
>;
