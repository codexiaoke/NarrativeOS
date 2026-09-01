import { z } from 'zod';

import { artifactIdSchema, artifactSha256Schema, artifactMediaTypeSchema } from './artifact';
import { cinematicConceptIdSchema } from './directing-knowledge';
import { directingScriptSceneRefSchema } from './directing-plans';
import { projectIdSchema } from './project';
import { rationalFrameRateSchema } from './release';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION =
  'production.createStoryboardDraft' as const;
export const PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION = 'production.saveStoryboardDraft' as const;
export const PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION =
  'production.submitStoryboardDraft' as const;
export const PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION =
  'production.getStoryboardWorkspace' as const;

export const PRODUCTION_CREATE_STORYBOARD_DRAFT_CHANNEL =
  'narrativeos:production:create-storyboard-draft' as const;
export const PRODUCTION_SAVE_STORYBOARD_DRAFT_CHANNEL =
  'narrativeos:production:save-storyboard-draft' as const;
export const PRODUCTION_SUBMIT_STORYBOARD_DRAFT_CHANNEL =
  'narrativeos:production:submit-storyboard-draft' as const;
export const PRODUCTION_GET_STORYBOARD_WORKSPACE_CHANNEL =
  'narrativeos:production:get-storyboard-workspace' as const;

const stableIdSchema = z.uuid();
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const uniqueStableIds = (maximum: number) =>
  z
    .array(stableIdSchema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Stable IDs must be unique.');
const uniqueConceptIds = (maximum: number) =>
  z
    .array(cinematicConceptIdSchema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Concept IDs must be unique.');

export const storyboardPanelKindSchema = z.enum([
  'camera_key',
  'end',
  'key_action',
  'start',
  'transition',
]);
export const storyboardPanelArtifactSourceSchema = z.enum([
  'ai_generated',
  'hand_drawn',
  'imported',
]);
export const storyboardImageMediaTypeSchema = artifactMediaTypeSchema.extract([
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);
export const storyboardDraftStateSchema = z.enum(['open', 'submitted']);

export const storyboardPanelAnchorSetSchema = z
  .object({
    scriptActionBlockIds: uniqueStableIds(200),
    scriptBeatIds: uniqueStableIds(200),
    scriptDialogueLineIds: uniqueStableIds(500),
    soundIntentOrdinals: z
      .array(z.number().int().min(0).max(99))
      .max(100)
      .refine((items) => new Set(items).size === items.length, 'Sound anchors must be unique.'),
  })
  .strict()
  .refine(
    (value) =>
      value.scriptActionBlockIds.length > 0 ||
      value.scriptBeatIds.length > 0 ||
      value.scriptDialogueLineIds.length > 0,
    'A Panel requires at least one Script anchor.',
  );

export const storyboardPanelFramingSchema = z
  .object({
    angleConceptId: cinematicConceptIdSchema.nullable(),
    cameraState: boundedText(1_000),
    compositionConceptIds: uniqueConceptIds(20),
    scaleConceptId: cinematicConceptIdSchema,
  })
  .strict();

export const storyboardPanelArtifactDraftSchema = z
  .object({
    artifactId: artifactIdSchema,
    expectedSha256: artifactSha256Schema,
    source: storyboardPanelArtifactSourceSchema,
  })
  .strict();

export const storyboardPanelArtifactBindingSchema = storyboardPanelArtifactDraftSchema
  .omit({ expectedSha256: true })
  .extend({
    mediaType: storyboardImageMediaTypeSchema,
    sha256: artifactSha256Schema,
  })
  .strict();

const storyboardPanelContentShape = {
  actionState: boundedText(2_000),
  anchors: storyboardPanelAnchorSetSchema,
  artifact: storyboardPanelArtifactDraftSchema.nullable(),
  caption: boundedText(1_000),
  framing: storyboardPanelFramingSchema,
  kind: storyboardPanelKindSchema,
  panelId: stableIdSchema,
  relativeFrame: z.number().int().min(0).max(999_999),
  shotId: stableIdSchema,
  shotPlanVersionId: stableIdSchema,
};

export const storyboardPanelDraftSchema = z
  .object({
    ...storyboardPanelContentShape,
    expectedCurrentVersionId: stableIdSchema.nullable(),
  })
  .strict();

export const storyboardTimingItemDraftSchema = z
  .object({
    durationFrames: z.number().int().min(1).max(1_000_000),
    panelIds: uniqueStableIds(500).min(1),
    sequenceItemId: stableIdSchema,
    shotPlanVersionId: stableIdSchema,
    transitionInFrames: z.number().int().min(0).max(100_000),
    transitionOutFrames: z.number().int().min(0).max(100_000),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.transitionInFrames > value.durationFrames ||
      value.transitionOutFrames > value.durationFrames
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Transition frames cannot exceed the occurrence duration.',
      });
    }
  });

export const storyboardDraftContentSchema = z
  .object({
    panels: z.array(storyboardPanelDraftSchema).min(1).max(10_000),
    timingItems: z.array(storyboardTimingItemDraftSchema).min(1).max(2_000),
  })
  .strict()
  .superRefine((value, context) => {
    const panelIds = value.panels.map((panel) => panel.panelId);
    if (new Set(panelIds).size !== panelIds.length) {
      context.addIssue({ code: 'custom', message: 'Panel identities must be unique.' });
    }
    const occurrences = value.timingItems.map((item) => item.sequenceItemId);
    if (new Set(occurrences).size !== occurrences.length) {
      context.addIssue({ code: 'custom', message: 'Timing occurrences must be unique.' });
    }
    const positions = value.panels.map(
      (panel) => `${panel.shotPlanVersionId}:${panel.relativeFrame}`,
    );
    if (new Set(positions).size !== positions.length) {
      context.addIssue({
        code: 'custom',
        message: 'A Shot Plan cannot contain duplicate Panel frames.',
      });
    }
    const panelsById = new Map(value.panels.map((panel) => [panel.panelId, panel]));
    const referencedPanelIds = new Set<string>();
    for (const timing of value.timingItems) {
      let previousFrame = -1;
      for (const panelId of timing.panelIds) {
        const panel = panelsById.get(panelId);
        if (panel === undefined) {
          context.addIssue({ code: 'custom', message: 'Timing references an unknown Panel.' });
          continue;
        }
        referencedPanelIds.add(panelId);
        if (panel.shotPlanVersionId !== timing.shotPlanVersionId) {
          context.addIssue({
            code: 'custom',
            message: 'Timing and Panel must reference the same Shot Plan.',
          });
        }
        if (panel.relativeFrame >= timing.durationFrames) {
          context.addIssue({
            code: 'custom',
            message: 'Panel frame must be inside its occurrence duration.',
          });
        }
        if (panel.relativeFrame <= previousFrame) {
          context.addIssue({
            code: 'custom',
            message: 'Panels must be ordered by strictly increasing relative frame.',
          });
        }
        previousFrame = panel.relativeFrame;
      }
    }
    if (value.panels.some((panel) => !referencedPanelIds.has(panel.panelId))) {
      context.addIssue({ code: 'custom', message: 'Every Panel must be used by Timing.' });
    }
  });

export const storyboardDraftCheckpointSchema = z
  .object({
    checkpointId: stableIdSchema,
    content: storyboardDraftContentSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    draftRevision: z.number().int().min(0),
    draftSessionId: stableIdSchema,
  })
  .strict();

export const storyboardDraftSessionSchema = z
  .object({
    baseShotSequenceVersionId: stableIdSchema,
    createdAt: z.iso.datetime(),
    currentCheckpoint: storyboardDraftCheckpointSchema,
    draftRevision: z.number().int().min(0),
    draftSessionId: stableIdSchema,
    frameRate: rationalFrameRateSchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneRef: directingScriptSceneRefSchema,
    state: storyboardDraftStateSchema,
    submittedAt: z.iso.datetime().nullable(),
    updatedAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.currentCheckpoint.draftSessionId !== value.draftSessionId ||
      value.currentCheckpoint.draftRevision !== value.draftRevision
    ) {
      context.addIssue({ code: 'custom', message: 'Draft checkpoint does not match its session.' });
    }
    if ((value.state === 'submitted') !== (value.submittedAt !== null)) {
      context.addIssue({ code: 'custom', message: 'Draft submission state is inconsistent.' });
    }
  });

export const storyboardChangeSetSchema = z
  .object({
    changeSetId: stableIdSchema,
    changedFieldIds: z.array(z.string().trim().min(1).max(120)).max(100),
    createdAt: z.iso.datetime(),
    fromVersionId: stableIdSchema.nullable(),
    reason: boundedText(500),
    targetId: stableIdSchema,
    targetKind: z.enum(['panel', 'timing_plan']),
    toVersionId: stableIdSchema,
  })
  .strict();

export const storyboardImpactAssessmentSchema = z
  .object({
    changeSetId: stableIdSchema,
    createdAt: z.iso.datetime(),
    impactAssessmentId: stableIdSchema,
    items: z
      .array(
        z
          .object({
            area: z.enum(['animatic', 'audio', 'candidates', 'continuity', 'prompts', 'timeline']),
            reason: boundedText(500),
            requiresReview: z.boolean(),
            severity: z.enum(['advisory', 'review']),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    ruleVersion: z.literal('nos.storyboard.impact:v1'),
  })
  .strict();

export const storyboardPanelVersionSchema = z
  .object({
    ...storyboardPanelContentShape,
    artifact: storyboardPanelArtifactBindingSchema.nullable(),
    changeSet: storyboardChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    impactAssessment: storyboardImpactAssessmentSchema,
    panelVersionId: stableIdSchema,
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.changeSet.targetKind !== 'panel' ||
      value.changeSet.targetId !== value.panelId ||
      value.changeSet.toVersionId !== value.panelVersionId ||
      value.impactAssessment.changeSetId !== value.changeSet.changeSetId
    ) {
      context.addIssue({ code: 'custom', message: 'Panel change metadata is inconsistent.' });
    }
  });

export const storyboardTimingItemSchema = z
  .object({
    durationFrames: z.number().int().min(1).max(1_000_000),
    panelVersionIds: uniqueStableIds(500).min(1),
    recordEndFrameExclusive: z.number().int().min(1).max(2_000_000_000),
    recordStartFrame: z.number().int().min(0).max(1_999_999_999),
    sequenceItemId: stableIdSchema,
    shotPlanVersionId: stableIdSchema,
    transitionInFrames: z.number().int().min(0).max(100_000),
    transitionOutFrames: z.number().int().min(0).max(100_000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.recordEndFrameExclusive - value.recordStartFrame !== value.durationFrames) {
      context.addIssue({ code: 'custom', message: 'Record range must equal occurrence duration.' });
    }
    if (
      value.transitionInFrames > value.durationFrames ||
      value.transitionOutFrames > value.durationFrames
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Transition frames cannot exceed the occurrence duration.',
      });
    }
  });

export const storyboardTimingPlanVersionSchema = z
  .object({
    changeSet: storyboardChangeSetSchema,
    contentHash: hashSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    frameRate: rationalFrameRateSchema,
    impactAssessment: storyboardImpactAssessmentSchema,
    items: z.array(storyboardTimingItemSchema).min(1).max(2_000),
    parentVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneRef: directingScriptSceneRefSchema,
    shotSequenceVersionId: stableIdSchema,
    timingPlanId: stableIdSchema,
    timingPlanVersionId: stableIdSchema,
    totalDurationFrames: z.number().int().min(1).max(2_000_000_000),
    version: z.number().int().min(1),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.changeSet.targetKind !== 'timing_plan' ||
      value.changeSet.targetId !== value.timingPlanId ||
      value.changeSet.toVersionId !== value.timingPlanVersionId ||
      value.impactAssessment.changeSetId !== value.changeSet.changeSetId
    ) {
      context.addIssue({ code: 'custom', message: 'Timing change metadata is inconsistent.' });
    }
    let nextStart = 0;
    for (const item of value.items) {
      if (item.recordStartFrame !== nextStart) {
        context.addIssue({ code: 'custom', message: 'Timing record ranges must be contiguous.' });
        return;
      }
      nextStart = item.recordEndFrameExclusive;
    }
    if (nextStart !== value.totalDurationFrames) {
      context.addIssue({
        code: 'custom',
        message: 'Timing total does not match its record range.',
      });
    }
  });

export const storyboardSubmitResultSchema = z
  .object({
    draft: storyboardDraftSessionSchema,
    panelVersions: z.array(storyboardPanelVersionSchema).min(1).max(10_000),
    timingPlanVersion: storyboardTimingPlanVersionSchema,
  })
  .strict();

export const storyboardWorkspaceSchema = z
  .object({
    checkpoints: z.array(storyboardDraftCheckpointSchema).max(10_000),
    currentDraft: storyboardDraftSessionSchema.nullable(),
    currentTimingPlan: storyboardTimingPlanVersionSchema.nullable(),
    draftSessions: z.array(storyboardDraftSessionSchema).max(2_000),
    issues: z.array(boundedText(500)).max(200),
    panelVersions: z.array(storyboardPanelVersionSchema).max(50_000),
    projectId: projectIdSchema,
    scriptSceneRef: directingScriptSceneRefSchema.nullable(),
    state: z.enum(['blocked', 'empty', 'ready', 'stale']),
    timingPlanVersions: z.array(storyboardTimingPlanVersionSchema).max(2_000),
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

export const productionCreateStoryboardDraftRequestSchema = requestSchema(
  PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION,
  {
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    scriptSceneId: stableIdSchema,
  },
);
export const productionSaveStoryboardDraftRequestSchema = requestSchema(
  PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION,
  {
    content: storyboardDraftContentSchema,
    draftSessionId: stableIdSchema,
    expectedRevision: z.number().int().min(0),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
  },
);
export const productionSubmitStoryboardDraftRequestSchema = requestSchema(
  PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION,
  {
    draftSessionId: stableIdSchema,
    expectedRevision: z.number().int().min(0),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const productionGetStoryboardWorkspaceRequestSchema = requestSchema(
  PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
  { projectId: projectIdSchema, scriptSceneId: stableIdSchema.nullable() },
);

export const productionCreateStoryboardDraftResponseSchema = responseSchema(
  PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION,
  storyboardDraftSessionSchema,
);
export const productionSaveStoryboardDraftResponseSchema = responseSchema(
  PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION,
  storyboardDraftSessionSchema,
);
export const productionSubmitStoryboardDraftResponseSchema = responseSchema(
  PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION,
  storyboardSubmitResultSchema,
);
export const productionGetStoryboardWorkspaceResponseSchema = responseSchema(
  PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
  storyboardWorkspaceSchema,
);

export type StoryboardPanelDraft = z.infer<typeof storyboardPanelDraftSchema>;
export type StoryboardDraftContent = z.infer<typeof storyboardDraftContentSchema>;
export type StoryboardDraftCheckpoint = z.infer<typeof storyboardDraftCheckpointSchema>;
export type StoryboardDraftSession = z.infer<typeof storyboardDraftSessionSchema>;
export type StoryboardPanelVersion = z.infer<typeof storyboardPanelVersionSchema>;
export type StoryboardTimingPlanVersion = z.infer<typeof storyboardTimingPlanVersionSchema>;
export type StoryboardSubmitResult = z.infer<typeof storyboardSubmitResultSchema>;
export type StoryboardWorkspace = z.infer<typeof storyboardWorkspaceSchema>;
export type ProductionCreateStoryboardDraftRequest = z.infer<
  typeof productionCreateStoryboardDraftRequestSchema
>;
export type ProductionSaveStoryboardDraftRequest = z.infer<
  typeof productionSaveStoryboardDraftRequestSchema
>;
export type ProductionSubmitStoryboardDraftRequest = z.infer<
  typeof productionSubmitStoryboardDraftRequestSchema
>;
export type ProductionGetStoryboardWorkspaceRequest = z.infer<
  typeof productionGetStoryboardWorkspaceRequestSchema
>;

export type StoryboardPanelsResponse =
  | z.infer<typeof productionCreateStoryboardDraftResponseSchema>
  | z.infer<typeof productionSaveStoryboardDraftResponseSchema>
  | z.infer<typeof productionSubmitStoryboardDraftResponseSchema>
  | z.infer<typeof productionGetStoryboardWorkspaceResponseSchema>;
export type StoryboardPanelsOperation = StoryboardPanelsResponse['operation'];

export function createProductionCreateStoryboardDraftRequest(
  requestId: string,
  payload: ProductionCreateStoryboardDraftRequest['payload'],
): ProductionCreateStoryboardDraftRequest {
  return productionCreateStoryboardDraftRequestSchema.parse({
    operation: PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionSaveStoryboardDraftRequest(
  requestId: string,
  payload: ProductionSaveStoryboardDraftRequest['payload'],
): ProductionSaveStoryboardDraftRequest {
  return productionSaveStoryboardDraftRequestSchema.parse({
    operation: PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionSubmitStoryboardDraftRequest(
  requestId: string,
  payload: ProductionSubmitStoryboardDraftRequest['payload'],
): ProductionSubmitStoryboardDraftRequest {
  return productionSubmitStoryboardDraftRequestSchema.parse({
    operation: PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProductionGetStoryboardWorkspaceRequest(
  requestId: string,
  payload: ProductionGetStoryboardWorkspaceRequest['payload'],
): ProductionGetStoryboardWorkspaceRequest {
  return productionGetStoryboardWorkspaceRequestSchema.parse({
    operation: PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryboardPanelsErrorResponse(
  operation: StoryboardPanelsOperation,
  requestId: string,
  error: ProtocolError,
): StoryboardPanelsResponse {
  const schema = {
    [PRODUCTION_CREATE_STORYBOARD_DRAFT_OPERATION]: productionCreateStoryboardDraftResponseSchema,
    [PRODUCTION_SAVE_STORYBOARD_DRAFT_OPERATION]: productionSaveStoryboardDraftResponseSchema,
    [PRODUCTION_SUBMIT_STORYBOARD_DRAFT_OPERATION]: productionSubmitStoryboardDraftResponseSchema,
    [PRODUCTION_GET_STORYBOARD_WORKSPACE_OPERATION]: productionGetStoryboardWorkspaceResponseSchema,
  }[operation];
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as StoryboardPanelsResponse;
}
