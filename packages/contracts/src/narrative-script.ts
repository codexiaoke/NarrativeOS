import { z } from 'zod';

import { storyGraphBaselineSchema } from './narrative-graph';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION =
  'narrative.saveStructuredScriptVersion' as const;
export const NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION = 'narrative.getStructuredScript' as const;
export const NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION =
  'narrative.analyzeStructuredScript' as const;
export const NARRATIVE_GET_DIALOGUE_FLOW_OPERATION = 'narrative.getDialogueFlowSnapshot' as const;

export const NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL =
  'narrativeos:narrative:save-structured-script' as const;
export const NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL =
  'narrativeos:narrative:get-structured-script' as const;
export const NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL =
  'narrativeos:narrative:analyze-structured-script' as const;
export const NARRATIVE_GET_DIALOGUE_FLOW_CHANNEL =
  'narrativeos:narrative:get-dialogue-flow' as const;

const stableId = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const stableIdList = (maximum = 100) => z.array(stableId).max(maximum);
const uniqueStableIdList = (maximum: number) =>
  stableIdList(maximum).refine(
    (items) => new Set(items).size === items.length,
    'Stable ID references must be unique.',
  );
const languageTagSchema = z
  .string()
  .regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/u)
  .max(16);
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

export const scriptSceneDraftSchema = z
  .object({
    entryText: z.string().trim().max(4_000),
    exitText: z.string().trim().max(4_000),
    heading: boundedText(200),
    order: z.number().int().min(0).max(10_000),
    productionNotes: z.string().trim().max(4_000),
    sceneContractId: stableId,
    scriptSceneId: stableId,
    summary: boundedText(2_000),
  })
  .strict();

export const scriptBeatDraftSchema = z
  .object({
    beatContractId: stableId,
    order: z.number().int().min(0).max(10_000),
    realizationSummary: boundedText(2_000),
    scriptBeatId: stableId,
    scriptSceneId: stableId,
  })
  .strict();

export const scriptActionBlockDraftSchema = z
  .object({
    order: z.number().int().min(0).max(10_000),
    referencedStoryEventIds: stableIdList(100),
    scriptActionBlockId: stableId,
    scriptBeatId: stableId,
    text: boundedText(8_000),
  })
  .strict();

export const speechPresentationIntentSchema = z.enum([
  'off_screen',
  'on_screen',
  'unspecified',
  'voice_over',
]);

const dialogueLineDraftCoreSchema = z
  .object({
    communicatedPropositionIds: stableIdList(20),
    continuationOfDialogueLineId: stableId.nullable(),
    deliveryIntent: boundedText(500),
    emotionalIntent: boundedText(500),
    isVoiceOver: z.boolean(),
    language: languageTagSchema,
    order: z.number().int().min(0).max(10_000),
    referencedStoryEventIds: stableIdList(100),
    scriptBeatId: stableId,
    speakerCharacterId: stableId,
    speechPresentationIntent: speechPresentationIntentSchema,
    targetDurationMilliseconds: z.number().int().min(100).max(120_000).nullable(),
    text: boundedText(2_000),
    dialogueLineId: stableId,
  })
  .strict()
  .superRefine((line, context) => {
    if (line.isVoiceOver !== (line.speechPresentationIntent === 'voice_over')) {
      context.addIssue({
        code: 'custom',
        message: 'isVoiceOver must be the compatibility projection of presentation intent.',
      });
    }
  });

function normalizeLegacyDialogueLine(value: unknown): unknown {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('isVoiceOver' in value) ||
    typeof value.isVoiceOver !== 'boolean'
  ) {
    return value;
  }
  const normalized: Record<string, unknown> = { ...value };
  if (
    !('continuationOfDialogueLineId' in value) ||
    value.continuationOfDialogueLineId === undefined
  ) {
    normalized.continuationOfDialogueLineId = null;
  }
  if (!('speechPresentationIntent' in value) || value.speechPresentationIntent === undefined) {
    normalized.speechPresentationIntent = value.isVoiceOver ? 'voice_over' : 'unspecified';
  }
  return normalized;
}

export const dialogueLineDraftSchema = z.preprocess(
  normalizeLegacyDialogueLine,
  dialogueLineDraftCoreSchema,
);

export const performanceBeatKindSchema = z.enum([
  'breath',
  'hesitation',
  'nonverbal_vocalization',
  'pause',
  'reaction',
  'silence',
]);
export const performanceBeatAudibilitySchema = z.enum(['audible', 'inaudible', 'unspecified']);
export const performanceDurationIntentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unspecified') }).strict(),
  z.object({ kind: z.literal('qualitative'), value: z.enum(['long', 'medium', 'short']) }).strict(),
  z
    .object({
      kind: z.literal('milliseconds'),
      maximum: z.number().int().min(0).max(120_000),
      minimum: z.number().int().min(0).max(120_000),
      preferred: z.number().int().min(0).max(120_000),
    })
    .strict()
    .refine(
      (value) => value.minimum <= value.preferred && value.preferred <= value.maximum,
      'Performance duration must satisfy minimum <= preferred <= maximum.',
    ),
]);
export const scriptPerformanceBeatDraftSchema = z
  .object({
    actionBlockId: stableId.nullable(),
    audibility: performanceBeatAudibilitySchema,
    characterIds: uniqueStableIdList(20),
    durationIntent: performanceDurationIntentSchema,
    kind: performanceBeatKindSchema,
    note: boundedText(1_000),
    order: z.number().int().min(0).max(10_000),
    scriptBeatId: stableId,
    scriptPerformanceBeatId: stableId,
  })
  .strict();

export const dialogueTimingRelationSchema = z.enum(['overlap', 'same_start']);
export const dialogueInteractionIntentSchema = z.enum([
  'chorus',
  'interruption',
  'neutral_overlap',
]);
export const dialogueOverlapIntentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unspecified') }).strict(),
  z
    .object({ kind: z.literal('qualitative'), value: z.enum(['brief', 'partial', 'substantial']) })
    .strict(),
  z
    .object({
      kind: z.literal('milliseconds'),
      maximum: z.number().int().min(1).max(120_000),
      minimum: z.number().int().min(1).max(120_000),
      preferred: z.number().int().min(1).max(120_000),
    })
    .strict()
    .refine(
      (value) => value.minimum <= value.preferred && value.preferred <= value.maximum,
      'Dialogue overlap must satisfy minimum <= preferred <= maximum.',
    ),
]);
export const dialogueInteractionDraftSchema = z
  .object({
    anchorDialogueLineId: stableId,
    dialogueInteractionId: stableId,
    entrantDialogueLineId: stableId,
    interactionIntent: dialogueInteractionIntentSchema,
    overlapIntent: dialogueOverlapIntentSchema,
    reason: boundedText(500),
    timingRelation: dialogueTimingRelationSchema,
  })
  .strict()
  .superRefine((interaction, context) => {
    if (interaction.anchorDialogueLineId === interaction.entrantDialogueLineId) {
      context.addIssue({ code: 'custom', message: 'Dialogue Interaction requires two lines.' });
    }
    if (
      interaction.interactionIntent === 'interruption' &&
      interaction.timingRelation !== 'overlap'
    ) {
      context.addIssue({ code: 'custom', message: 'Interruption requires overlap timing.' });
    }
  });

export const structuredScriptDraftSchema = z
  .object({
    actionBlocks: unique(scriptActionBlockDraftSchema, (item) => item.scriptActionBlockId).max(
      10_000,
    ),
    dialogueInteractions: unique(
      dialogueInteractionDraftSchema,
      (item) => item.dialogueInteractionId,
    ).max(10_000),
    dialogueLines: unique(dialogueLineDraftSchema, (item) => item.dialogueLineId).max(10_000),
    language: languageTagSchema,
    performanceBeats: unique(
      scriptPerformanceBeatDraftSchema,
      (item) => item.scriptPerformanceBeatId,
    ).max(10_000),
    scenes: unique(scriptSceneDraftSchema, (item) => item.scriptSceneId)
      .min(1)
      .max(500),
    scriptBeats: unique(scriptBeatDraftSchema, (item) => item.scriptBeatId)
      .min(1)
      .max(5_000),
    title: boundedText(120),
  })
  .strict();

const versionMetadataShape = {
  createdAt: z.iso.datetime(),
  createdBy: z.literal('user'),
  version: z.number().int().min(1),
};
const versioned = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
  schema.extend(versionMetadataShape).strict();

export const scriptSceneVersionSchema = versioned(scriptSceneDraftSchema);
export const scriptBeatVersionSchema = versioned(scriptBeatDraftSchema);
export const scriptActionBlockVersionSchema = versioned(scriptActionBlockDraftSchema);
export const dialogueLineVersionSchema = z.preprocess(
  normalizeLegacyDialogueLine,
  dialogueLineDraftCoreSchema.extend(versionMetadataShape).strict(),
);
export const scriptPerformanceBeatVersionSchema = versioned(scriptPerformanceBeatDraftSchema);
export const dialogueInteractionVersionSchema = versioned(dialogueInteractionDraftSchema);

export const scriptChangeSetSchema = z
  .object({
    actor: z.literal('user'),
    createdAt: z.iso.datetime(),
    fromStructuredScriptVersionId: stableId.nullable(),
    reason: boundedText(500),
    scriptChangeSetId: stableId,
    toStructuredScriptVersionId: stableId,
  })
  .strict();

export const structuredScriptVersionSchema = z
  .object({
    actionBlocks: z.array(scriptActionBlockVersionSchema).max(10_000),
    branchId: stableId,
    canonScopeId: stableId,
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    dialogueInteractions: z.array(dialogueInteractionVersionSchema).max(10_000),
    dialogueLines: z.array(dialogueLineVersionSchema).max(10_000),
    language: languageTagSchema,
    narrativeRealizationId: stableId,
    plotPlanVersionId: stableId,
    projectId: projectIdSchema,
    realityFrameId: stableId,
    reason: boundedText(500),
    reviewStatus: z.literal('draft'),
    performanceBeats: z.array(scriptPerformanceBeatVersionSchema).max(10_000),
    scenes: z.array(scriptSceneVersionSchema).min(1).max(500),
    scriptBeats: z.array(scriptBeatVersionSchema).min(1).max(5_000),
    scriptChangeSet: scriptChangeSetSchema,
    storyBaseline: storyGraphBaselineSchema,
    structuredScriptVersionId: stableId,
    title: boundedText(120),
    version: z.number().int().min(1),
  })
  .strict();

export const structuredScriptCollectionSchema = z
  .object({
    items: z.array(structuredScriptVersionSchema).max(100),
    projectId: projectIdSchema,
    state: z.enum(['empty', 'ready']),
  })
  .strict();

export const structuredScriptDiagnosticCodeSchema = z.enum([
  'SCRIPT_ALLOWED_REVEAL_UNIMPLEMENTED',
  'SCRIPT_BEAT_CONTRACT_UNIMPLEMENTED',
  'SCRIPT_BEAT_WITHOUT_ELEMENTS',
  'SCRIPT_CONTINUATION_WITHOUT_INTERRUPTION',
  'SCRIPT_INTERRUPTION_MARK_WITHOUT_RELATION',
  'SCRIPT_REACTION_WITHOUT_ACTION',
  'SCRIPT_SILENCE_WITHOUT_ACTION',
  'SCRIPT_SCENE_CONTRACT_UNIMPLEMENTED',
]);
export const structuredScriptDiagnosticSchema = z
  .object({
    code: structuredScriptDiagnosticCodeSchema,
    message: boundedText(500),
    ownerId: stableId,
    ownerKind: z.enum([
      'beat_contract',
      'dialogue_line',
      'performance_beat',
      'proposition',
      'scene_contract',
      'script_beat',
    ]),
    severity: z.enum(['info', 'warning']),
  })
  .strict();
export const structuredScriptAnalysisSchema = z
  .object({
    diagnostics: z.array(structuredScriptDiagnosticSchema).max(10_000),
    plotPlanVersionId: stableId,
    projectId: projectIdSchema,
    structuredScriptVersionId: stableId,
  })
  .strict();

export const dialogueFlowElementSchema = z
  .object({
    beatOrder: z.number().int().min(0).max(10_000),
    elementId: stableId,
    elementKind: z.enum(['action', 'dialogue', 'performance_beat']),
    elementOrder: z.number().int().min(0).max(10_000),
    scriptBeatId: stableId,
  })
  .strict();
export const dialogueContinuationChainSchema = z.array(stableId).min(2).max(10_000);
export const dialogueFlowSceneSchema = z
  .object({
    continuationChains: z.array(dialogueContinuationChainSchema).max(10_000),
    dialogueInteractions: z.array(dialogueInteractionVersionSchema).max(10_000),
    dialogueLines: z.array(dialogueLineVersionSchema).max(10_000),
    orderedElements: z.array(dialogueFlowElementSchema).max(30_000),
    performanceBeats: z.array(scriptPerformanceBeatVersionSchema).max(10_000),
    scriptSceneId: stableId,
  })
  .strict();
export const dialogueFlowSnapshotSchema = z
  .object({
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    projectId: projectIdSchema,
    ruleVersion: z.literal('nos.dialogue-flow:v1'),
    scenes: z.array(dialogueFlowSceneSchema).min(1).max(500),
    scriptReleaseId: stableId,
    structuredScriptVersionId: stableId,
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

export const narrativeSaveStructuredScriptRequestSchema = requestSchema(
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION,
  {
    branchId: stableId,
    canonScopeId: stableId,
    expectedCurrentStructuredScriptVersionId: stableId.nullable(),
    idempotencyKey: idempotencyKeySchema,
    narrativeRealizationId: stableId.nullable(),
    plotPlanVersionId: stableId,
    projectId: projectIdSchema,
    realityFrameId: stableId,
    reason: boundedText(500),
    script: structuredScriptDraftSchema,
    storyBaselineId: stableId,
  },
);
export const narrativeGetStructuredScriptRequestSchema = requestSchema(
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  {
    narrativeRealizationId: stableId.nullable(),
    projectId: projectIdSchema,
    structuredScriptVersionId: stableId.nullable(),
  },
).superRefine((request, context) => {
  if (
    request.payload.narrativeRealizationId !== null &&
    request.payload.structuredScriptVersionId !== null
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Query by realization or version, not both.',
      path: ['payload'],
    });
  }
});
export const narrativeAnalyzeStructuredScriptRequestSchema = requestSchema(
  NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
  {
    projectId: projectIdSchema,
    structuredScriptVersionId: stableId,
  },
);
export const narrativeGetDialogueFlowRequestSchema = requestSchema(
  NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
  {
    projectId: projectIdSchema,
    scriptReleaseId: stableId,
    scriptSceneId: stableId.nullable(),
  },
);

export const narrativeSaveStructuredScriptResponseSchema = responseSchema(
  NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION,
  structuredScriptVersionSchema,
);
export const narrativeGetStructuredScriptResponseSchema = responseSchema(
  NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
  structuredScriptCollectionSchema,
);
export const narrativeAnalyzeStructuredScriptResponseSchema = responseSchema(
  NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
  structuredScriptAnalysisSchema,
);
export const narrativeGetDialogueFlowResponseSchema = responseSchema(
  NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
  dialogueFlowSnapshotSchema,
);

export type StructuredScriptDraft = z.infer<typeof structuredScriptDraftSchema>;
export type StructuredScriptVersion = z.infer<typeof structuredScriptVersionSchema>;
export type StructuredScriptCollection = z.infer<typeof structuredScriptCollectionSchema>;
export type StructuredScriptAnalysis = z.infer<typeof structuredScriptAnalysisSchema>;
export type DialogueFlowSnapshot = z.infer<typeof dialogueFlowSnapshotSchema>;
export type NarrativeSaveStructuredScriptRequest = z.infer<
  typeof narrativeSaveStructuredScriptRequestSchema
>;
export type NarrativeGetStructuredScriptRequest = z.infer<
  typeof narrativeGetStructuredScriptRequestSchema
>;
export type NarrativeAnalyzeStructuredScriptRequest = z.infer<
  typeof narrativeAnalyzeStructuredScriptRequestSchema
>;
export type NarrativeGetDialogueFlowRequest = z.infer<
  typeof narrativeGetDialogueFlowRequestSchema
>;
export type NarrativeStructuredScriptResponse =
  | z.infer<typeof narrativeSaveStructuredScriptResponseSchema>
  | z.infer<typeof narrativeGetStructuredScriptResponseSchema>
  | z.infer<typeof narrativeAnalyzeStructuredScriptResponseSchema>
  | z.infer<typeof narrativeGetDialogueFlowResponseSchema>;

export function createNarrativeSaveStructuredScriptRequest(
  requestId: string,
  payload: NarrativeSaveStructuredScriptRequest['payload'],
): NarrativeSaveStructuredScriptRequest {
  return narrativeSaveStructuredScriptRequestSchema.parse({
    operation: NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetStructuredScriptRequest(
  requestId: string,
  payload: NarrativeGetStructuredScriptRequest['payload'],
): NarrativeGetStructuredScriptRequest {
  return narrativeGetStructuredScriptRequestSchema.parse({
    operation: NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeAnalyzeStructuredScriptRequest(
  requestId: string,
  payload: NarrativeAnalyzeStructuredScriptRequest['payload'],
): NarrativeAnalyzeStructuredScriptRequest {
  return narrativeAnalyzeStructuredScriptRequestSchema.parse({
    operation: NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetDialogueFlowRequest(
  requestId: string,
  payload: NarrativeGetDialogueFlowRequest['payload'],
): NarrativeGetDialogueFlowRequest {
  return narrativeGetDialogueFlowRequestSchema.parse({
    operation: NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeStructuredScriptErrorResponse(
  operation:
    | typeof NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_GET_DIALOGUE_FLOW_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativeStructuredScriptResponse {
  const schemas = {
    [NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION]: narrativeAnalyzeStructuredScriptResponseSchema,
    [NARRATIVE_GET_DIALOGUE_FLOW_OPERATION]: narrativeGetDialogueFlowResponseSchema,
    [NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION]: narrativeGetStructuredScriptResponseSchema,
    [NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION]: narrativeSaveStructuredScriptResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as NarrativeStructuredScriptResponse;
}
