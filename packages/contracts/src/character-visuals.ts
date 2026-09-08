import { z } from 'zod';

import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { characterDesignKeySchema } from './main-agent-character';
import { creativeSourceVersionsSchema } from './creative-source-versions';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION =
  'creativeDocument.writeCharacterVisuals' as const;
export const CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION =
  'creativeDocument.reviseCharacterVisualPrompt' as const;
export const CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION =
  'creativeDocument.restoreCharacterVisualVersion' as const;

export const CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION =
  'creativeDocument.reviewCharacterVisualSources' as const;

export const characterVisualSkillNameSchema = z.literal('character-visual-development');
export const characterVisualMediumSchema = z.enum([
  'two_d_animation',
  'three_d_animation',
  'live_action',
]);
export const storyWorldModeSchema = z.enum(['fictional', 'hybrid', 'real']);
export const characterImageAssetKindSchema = z.enum([
  'turnaround',
  'face_closeup',
  'expression_sheet',
  'pose_sheet',
  'costume_reference',
]);
export const characterImageViewSchema = z.enum([
  'turnaround_sheet',
  'front_full_body',
  'side_full_body',
  'back_full_body',
  'three_quarter',
  'face_closeup',
  'expression_sheet',
  'pose_sheet',
  'costume_reference',
]);
export const characterPromptEditScopeSchema = z.enum([
  'one_image',
  'current_look',
  'character_identity',
  'project_template',
]);

const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const boundedTextList = (maximumItems: number, maximumLength: number) =>
  z.array(boundedText(maximumLength)).max(maximumItems);
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);

export const projectVisualProfileSchema = z
  .object({
    motionStyle: boundedText(200),
    paletteMood: boundedText(200),
    realismLevel: boundedText(200),
    renderTechnique: boundedText(200),
    storyWorld: z
      .object({
        city: boundedText(160).nullable(),
        climate: boundedText(200).nullable(),
        country: boundedText(160).nullable(),
        culturalNotes: boundedTextList(20, 300),
        era: boundedText(200),
        locality: boundedText(300).nullable(),
        mode: storyWorldModeSchema,
        region: boundedText(160).nullable(),
        seasons: boundedTextList(8, 120),
      })
      .strict(),
    styleFamily: boundedText(200),
    visualMedium: characterVisualMediumSchema,
  })
  .strict();

export const characterVisualDirectionSchema = z
  .object({
    accessories: boundedTextList(20, 300).optional(),
    ageAppearance: boundedText(300).optional(),
    bodyProportions: boundedText(500).optional(),
    characterKey: characterDesignKeySchema,
    complexion: boundedText(300).optional(),
    condition: boundedText(500).optional(),
    facialStructure: boundedText(500).optional(),
    identityMarkers: boundedTextList(20, 500).optional(),
    immutableConstraints: boundedTextList(20, 500).optional(),
    makeup: boundedText(500).optional(),
    stableHair: boundedText(500).optional(),
    wardrobe: boundedTextList(20, 500).optional(),
  })
  .strict();

export const characterVisualIdentitySchema = z
  .object({
    ageAppearance: boundedText(300),
    bodyProportions: boundedText(500),
    complexion: boundedText(300),
    facialStructure: boundedText(500),
    identityMarkers: boundedTextList(20, 500),
    immutableConstraints: boundedTextList(30, 500),
    stableHair: boundedText(500),
  })
  .strict();

export const characterVisualLookSchema = z
  .object({
    accessories: boundedTextList(20, 300),
    condition: boundedText(500),
    hair: boundedText(500),
    label: boundedText(120),
    lookId: z.uuid(),
    makeup: boundedText(500),
    wardrobe: boundedTextList(20, 500),
  })
  .strict();

export const characterVisualPromptSchema = z
  .object({
    assetKind: characterImageAssetKindSchema,
    baseNegativePrompt: boundedText(20_000),
    basePositivePrompt: boundedText(20_000),
    editNote: boundedText(1_000).nullable(),
    editScope: characterPromptEditScopeSchema,
    effectiveNegativePrompt: boundedText(20_000),
    effectivePositivePrompt: boundedText(20_000),
    negativeCompilationId: z.uuid(),
    negativeTemplateVersionId: z.uuid(),
    positiveCompilationId: z.uuid(),
    positiveTemplateVersionId: z.uuid(),
    promptId: z.uuid(),
    revision: z.number().int().min(1),
    status: z.enum(['confirmed', 'review_required']),
    view: characterImageViewSchema,
  })
  .strict();

export const characterVisualItemSchema = z
  .object({
    characterId: z.uuid(),
    characterKey: characterDesignKeySchema,
    identity: characterVisualIdentitySchema,
    look: characterVisualLookSchema,
    name: boundedText(120),
    prompts: z.array(characterVisualPromptSchema).min(1).max(16),
    sourceFingerprint: hashSchema,
  })
  .strict();

export const characterVisualDocumentContentSchema = z
  .object({
    characters: z.array(characterVisualItemSchema).min(1).max(200),
    projectProfile: projectVisualProfileSchema,
    summary: boundedText(2_000),
  })
  .strict();

const creativeDocumentDependencySchema = z
  .object({
    dependencyKind: boundedText(128),
    targetDocumentId: z.uuid(),
    targetVersionId: z.uuid(),
  })
  .strict();

export const characterVisualDocumentVersionSchema = z
  .object({
    authorType: z.enum(['agent', 'system', 'user']),
    changeSet: z.record(z.string(), z.json()),
    changeSummary: boundedText(1_000),
    content: characterVisualDocumentContentSchema,
    createdAt: z.iso.datetime(),
    dependencies: z.array(creativeDocumentDependencySchema),
    documentId: z.uuid(),
    modelId: textModelIdSchema.nullable(),
    parentVersionId: z.uuid().nullable(),
    providerId: aiProviderProfileIdSchema.nullable(),
    skillName: z.string().min(1).max(128).nullable(),
    skillVersion: z.string().min(1).max(128).nullable(),
    versionId: z.uuid(),
    versionNumber: z.number().int().min(1),
  })
  .strict();

export const characterVisualCreativeDocumentSchema = z
  .object({
    createdAt: z.iso.datetime(),
    current: characterVisualDocumentVersionSchema,
    documentId: z.uuid(),
    documentKey: z.literal('main'),
    documentType: z.literal('character_visual'),
    projectId: projectIdSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();

const writeMetadataShape = {
  changeSummary: boundedText(1_000),
  idempotencyKey: idempotencyKeySchema,
  modelId: textModelIdSchema,
  projectId: projectIdSchema,
  providerId: aiProviderProfileIdSchema,
  skillName: characterVisualSkillNameSchema,
  skillVersion: boundedText(80),
};

export const creativeDocumentWriteCharacterVisualsRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION),
    payload: z
      .object({
        ...writeMetadataShape,
        assetKinds: z.array(characterImageAssetKindSchema).min(1).max(5),
        characterDirections: z.array(characterVisualDirectionSchema).max(200),
        targetCharacterKeys: z.array(characterDesignKeySchema).min(1).max(200).optional(),
        expectedCurrentVersionId: z.uuid().nullable(),
        expectedSourceVersions: creativeSourceVersionsSchema.optional(),
        projectProfile: projectVisualProfileSchema,
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const creativeDocumentReviseCharacterVisualPromptRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION),
    payload: z
      .object({
        ...writeMetadataShape,
        assetKind: characterImageAssetKindSchema,
        characterKey: characterDesignKeySchema,
        editNote: boundedText(1_000),
        editScope: characterPromptEditScopeSchema,
        expectedCurrentVersionId: z.uuid(),
        negativePrompt: boundedText(20_000).optional(),
        positivePrompt: boundedText(20_000).optional(),
        view: characterImageViewSchema,
      })
      .strict()
      .refine(
        (value) => value.positivePrompt !== undefined || value.negativePrompt !== undefined,
        '至少修改正向提示词或反向提示词。',
      ),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const creativeDocumentRestoreCharacterVisualVersionRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION),
    payload: z
      .object({
        ...writeMetadataShape,
        expectedCurrentVersionId: z.uuid(),
        sourceVersionNumber: z.number().int().min(1),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

const characterVisualCommitResultSchema = z
  .object({
    characterCount: z.number().int().min(1).max(200),
    document: characterVisualCreativeDocumentSchema,
    promptCount: z.number().int().min(1).max(3_200),
    replayed: z.boolean(),
  })
  .strict();

function responseSchema<O extends string>(operation: O) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: characterVisualCommitResultSchema,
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

export const creativeDocumentWriteCharacterVisualsResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION,
);
export const creativeDocumentReviseCharacterVisualPromptResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION,
);
export const creativeDocumentRestoreCharacterVisualVersionResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION,
);

export type ProjectVisualProfile = z.infer<typeof projectVisualProfileSchema>;
export type CharacterVisualMedium = z.infer<typeof characterVisualMediumSchema>;
export type CharacterVisualDirection = z.infer<typeof characterVisualDirectionSchema>;
export type CharacterVisualDocumentContent = z.infer<typeof characterVisualDocumentContentSchema>;
export type CharacterVisualCreativeDocument = z.infer<typeof characterVisualCreativeDocumentSchema>;
export type CreativeDocumentWriteCharacterVisualsRequest = z.infer<
  typeof creativeDocumentWriteCharacterVisualsRequestSchema
>;
export type CreativeDocumentReviseCharacterVisualPromptRequest = z.infer<
  typeof creativeDocumentReviseCharacterVisualPromptRequestSchema
>;
export type CreativeDocumentRestoreCharacterVisualVersionRequest = z.infer<
  typeof creativeDocumentRestoreCharacterVisualVersionRequestSchema
>;

export function createCreativeDocumentWriteCharacterVisualsRequest(
  requestId: string,
  payload: CreativeDocumentWriteCharacterVisualsRequest['payload'],
) {
  return creativeDocumentWriteCharacterVisualsRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_WRITE_CHARACTER_VISUALS_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createCreativeDocumentReviseCharacterVisualPromptRequest(
  requestId: string,
  payload: CreativeDocumentReviseCharacterVisualPromptRequest['payload'],
) {
  return creativeDocumentReviseCharacterVisualPromptRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_REVISE_CHARACTER_VISUAL_PROMPT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createCreativeDocumentRestoreCharacterVisualVersionRequest(
  requestId: string,
  payload: CreativeDocumentRestoreCharacterVisualVersionRequest['payload'],
) {
  return creativeDocumentRestoreCharacterVisualVersionRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_RESTORE_CHARACTER_VISUAL_VERSION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export const creativeDocumentReviewCharacterVisualSourcesRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION),
    payload: z
      .object({
        ...writeMetadataShape,
        expectedCurrentVersionId: z.uuid(),
        expectedStoryVersionId: z.uuid(),
        expectedCharacterVersionId: z.uuid(),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();
export const creativeDocumentReviewCharacterVisualSourcesResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION,
);
export type CreativeDocumentReviewCharacterVisualSourcesRequest = z.infer<
  typeof creativeDocumentReviewCharacterVisualSourcesRequestSchema
>;
export function createCreativeDocumentReviewCharacterVisualSourcesRequest(
  requestId: string,
  payload: CreativeDocumentReviewCharacterVisualSourcesRequest['payload'],
) {
  return creativeDocumentReviewCharacterVisualSourcesRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_REVIEW_CHARACTER_VISUAL_SOURCES_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
