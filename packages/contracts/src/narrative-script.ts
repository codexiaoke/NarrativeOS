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

export const NARRATIVE_SAVE_STRUCTURED_SCRIPT_CHANNEL =
  'narrativeos:narrative:save-structured-script' as const;
export const NARRATIVE_GET_STRUCTURED_SCRIPT_CHANNEL =
  'narrativeos:narrative:get-structured-script' as const;
export const NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_CHANNEL =
  'narrativeos:narrative:analyze-structured-script' as const;

const stableId = z.uuid();
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const stableIdList = (maximum = 100) => z.array(stableId).max(maximum);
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

export const dialogueLineDraftSchema = z
  .object({
    communicatedPropositionIds: stableIdList(20),
    deliveryIntent: boundedText(500),
    emotionalIntent: boundedText(500),
    isVoiceOver: z.boolean(),
    language: languageTagSchema,
    order: z.number().int().min(0).max(10_000),
    referencedStoryEventIds: stableIdList(100),
    scriptBeatId: stableId,
    speakerCharacterId: stableId,
    targetDurationMilliseconds: z.number().int().min(100).max(120_000).nullable(),
    text: boundedText(2_000),
    dialogueLineId: stableId,
  })
  .strict();

export const structuredScriptDraftSchema = z
  .object({
    actionBlocks: unique(scriptActionBlockDraftSchema, (item) => item.scriptActionBlockId).max(
      10_000,
    ),
    dialogueLines: unique(dialogueLineDraftSchema, (item) => item.dialogueLineId).max(10_000),
    language: languageTagSchema,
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
export const dialogueLineVersionSchema = versioned(dialogueLineDraftSchema);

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
    dialogueLines: z.array(dialogueLineVersionSchema).max(10_000),
    language: languageTagSchema,
    narrativeRealizationId: stableId,
    plotPlanVersionId: stableId,
    projectId: projectIdSchema,
    realityFrameId: stableId,
    reason: boundedText(500),
    reviewStatus: z.literal('draft'),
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
  'SCRIPT_SCENE_CONTRACT_UNIMPLEMENTED',
]);
export const structuredScriptDiagnosticSchema = z
  .object({
    code: structuredScriptDiagnosticCodeSchema,
    message: boundedText(500),
    ownerId: stableId,
    ownerKind: z.enum(['beat_contract', 'proposition', 'scene_contract', 'script_beat']),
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

export type StructuredScriptDraft = z.infer<typeof structuredScriptDraftSchema>;
export type StructuredScriptVersion = z.infer<typeof structuredScriptVersionSchema>;
export type StructuredScriptCollection = z.infer<typeof structuredScriptCollectionSchema>;
export type StructuredScriptAnalysis = z.infer<typeof structuredScriptAnalysisSchema>;
export type NarrativeSaveStructuredScriptRequest = z.infer<
  typeof narrativeSaveStructuredScriptRequestSchema
>;
export type NarrativeGetStructuredScriptRequest = z.infer<
  typeof narrativeGetStructuredScriptRequestSchema
>;
export type NarrativeAnalyzeStructuredScriptRequest = z.infer<
  typeof narrativeAnalyzeStructuredScriptRequestSchema
>;
export type NarrativeStructuredScriptResponse =
  | z.infer<typeof narrativeSaveStructuredScriptResponseSchema>
  | z.infer<typeof narrativeGetStructuredScriptResponseSchema>
  | z.infer<typeof narrativeAnalyzeStructuredScriptResponseSchema>;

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

export function createNarrativeStructuredScriptErrorResponse(
  operation:
    | typeof NARRATIVE_SAVE_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_GET_STRUCTURED_SCRIPT_OPERATION
    | typeof NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativeStructuredScriptResponse {
  const schemas = {
    [NARRATIVE_ANALYZE_STRUCTURED_SCRIPT_OPERATION]: narrativeAnalyzeStructuredScriptResponseSchema,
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
