import { z } from 'zod';
import { episodeScreenplayCreativeDocumentSchema } from './creative-documents';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const SCREENPLAY_EDIT_TEXT_OPERATION = 'screenplay.editText' as const;
export const SCREENPLAY_READ_VERSION_OPERATION = 'screenplay.readVersion' as const;
export const SCREENPLAY_RESTORE_VERSION_OPERATION = 'screenplay.restoreVersion' as const;
export const SCREENPLAY_WORKSPACE_CHANNELS = {
  editText: 'narrativeos:screenplay:edit-text',
  previewRewrite: 'narrativeos:screenplay:preview-rewrite',
  cancelRewrite: 'narrativeos:screenplay:cancel-rewrite',
  readVersion: 'narrativeos:screenplay:read-version',
  restoreVersion: 'narrativeos:screenplay:restore-version',
  getReviews: 'narrativeos:screenplay:get-reviews',
  exportDocument: 'narrativeos:screenplay:export-document',
} as const;

// Offsets address UTF-16 code units, like textarea selections and DOM Ranges.
export const screenplayTextTargetSchema = z
  .object({
    projectId: projectIdSchema,
    episodeNumber: z.number().int().min(1).max(1_000),
    expectedCurrentVersionId: z.uuid(),
    sceneKey: z.string().min(1).max(64),
    elementIndex: z.number().int().min(0).max(999),
    expectedText: z.string().min(1).max(8_000),
    startOffset: z.number().int().min(0).max(8_000),
    endOffset: z.number().int().min(1).max(8_000),
  })
  .strict();

function validRange(input: ScreenplayTextTarget) {
  return input.startOffset < input.endOffset && input.endOffset <= input.expectedText.length;
}

export const screenplayEditTextPayloadSchema = screenplayTextTargetSchema
  .extend({
    idempotencyKey: idempotencyKeySchema,
    replacement: z.string().max(8_000),
  })
  .refine(validRange, '选段范围无效，请重新选择。');
export const screenplayRewriteInputSchema = screenplayTextTargetSchema
  .extend({
    requestId: z.uuid(),
    instruction: z.string().trim().min(1).max(2_000),
  })
  .refine(validRange, '选段范围无效，请重新选择。');
export const screenplayRewriteResultSchema = z
  .object({
    replacement: z.string().max(8_000),
  })
  .strict();
export const screenplayCancelRewriteInputSchema = z.object({ requestId: z.uuid() }).strict();

export const screenplayEditTextRequestSchema = z
  .object({
    operation: z.literal(SCREENPLAY_EDIT_TEXT_OPERATION),
    payload: screenplayEditTextPayloadSchema,
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();
export const screenplayWorkspaceSaveResultSchema = z
  .object({
    changed: z.boolean(),
    document: episodeScreenplayCreativeDocumentSchema,
  })
  .strict();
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
        ok: z.literal(false),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        error: protocolErrorSchema,
      })
      .strict(),
  ]);
}
export const screenplayEditTextResponseSchema = responseSchema(
  SCREENPLAY_EDIT_TEXT_OPERATION,
  screenplayWorkspaceSaveResultSchema,
);
export const screenplayReadVersionPayloadSchema = z
  .object({
    projectId: projectIdSchema,
    episodeNumber: z.number().int().min(1).max(1_000),
    versionId: z.uuid(),
  })
  .strict();
export const screenplayRestoreVersionPayloadSchema = screenplayReadVersionPayloadSchema.extend({
  expectedCurrentVersionId: z.uuid(),
  idempotencyKey: idempotencyKeySchema,
});
export const screenplayVersionSchema = episodeScreenplayCreativeDocumentSchema.shape.current;
export const screenplayReadVersionRequestSchema = screenplayEditTextRequestSchema.extend({
  operation: z.literal(SCREENPLAY_READ_VERSION_OPERATION),
  payload: screenplayReadVersionPayloadSchema,
});
export const screenplayRestoreVersionRequestSchema = screenplayEditTextRequestSchema.extend({
  operation: z.literal(SCREENPLAY_RESTORE_VERSION_OPERATION),
  payload: screenplayRestoreVersionPayloadSchema,
});
export const screenplayReadVersionResponseSchema = responseSchema(
  SCREENPLAY_READ_VERSION_OPERATION,
  screenplayVersionSchema,
);
export const screenplayRestoreVersionResponseSchema = responseSchema(
  SCREENPLAY_RESTORE_VERSION_OPERATION,
  screenplayWorkspaceSaveResultSchema,
);
export function createScreenplayReadVersionRequest(
  requestId: string,
  payload: ScreenplayReadVersionInput,
) {
  return screenplayReadVersionRequestSchema.parse({
    requestId,
    payload,
    operation: SCREENPLAY_READ_VERSION_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
  });
}
export function createScreenplayRestoreVersionRequest(
  requestId: string,
  payload: ScreenplayRestoreVersionInput,
) {
  return screenplayRestoreVersionRequestSchema.parse({
    requestId,
    payload,
    operation: SCREENPLAY_RESTORE_VERSION_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
  });
}

export function createScreenplayEditTextRequest(
  requestId: string,
  payload: ScreenplayEditTextInput,
) {
  return screenplayEditTextRequestSchema.parse({
    operation: SCREENPLAY_EDIT_TEXT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export type ScreenplayTextTarget = z.infer<typeof screenplayTextTargetSchema>;
export type ScreenplayEditTextInput = z.infer<typeof screenplayEditTextPayloadSchema>;
export type ScreenplayRewriteInput = z.infer<typeof screenplayRewriteInputSchema>;
export type ScreenplayRewriteResult = z.infer<typeof screenplayRewriteResultSchema>;
export type ScreenplayWorkspaceSaveResult = z.infer<typeof screenplayWorkspaceSaveResultSchema>;
export type ScreenplayVersion = z.infer<typeof screenplayVersionSchema>;
export type ScreenplayReadVersionInput = z.infer<typeof screenplayReadVersionPayloadSchema>;
export type ScreenplayRestoreVersionInput = z.infer<typeof screenplayRestoreVersionPayloadSchema>;
export const screenplayReviewLocationSchema = z
  .object({
    sceneKey: z.string().min(1).max(64),
    elementIndex: z.number().int().min(0).max(119),
    quote: z.string().min(1).max(8_000),
  })
  .strict();
export const screenplayReviewIssueSchema = z
  .object({
    severity: z.enum(['blocking', 'suggestion', 'uncertainty']),
    message: z.string().min(1).max(60_000),
    locations: z.array(screenplayReviewLocationSchema).max(24_000),
  })
  .strict();
export const screenplaySavedReviewSchema = z
  .object({
    reviewId: z.string().regex(/^[a-f0-9]{64}$/),
    projectId: projectIdSchema,
    episodeNumber: z.number().int().min(1).max(1_000),
    screenplayVersionId: z.uuid(),
    createdAt: z.iso.datetime(),
    providerId: z.string(),
    modelId: z.string(),
    accepted: z.boolean(),
    averageScore: z.number().min(1).max(5),
    scores: z
      .object({
        dramaticDrive: z.number(),
        characterVoice: z.number(),
        causality: z.number(),
        endingPayoff: z.number(),
        pacing: z.number(),
        specificity: z.number(),
      })
      .strict(),
    issues: z.array(screenplayReviewIssueSchema).max(10_000),
  })
  .strict();
export const screenplayGetReviewsInputSchema = z.object({ projectId: projectIdSchema }).strict();
export const screenplayGetReviewsResultSchema = z.array(screenplaySavedReviewSchema).max(1_000);
export type ScreenplaySavedReview = z.infer<typeof screenplaySavedReviewSchema>;
export type ScreenplayReviewIssue = z.infer<typeof screenplayReviewIssueSchema>;
export const screenplayExportInputSchema = z
  .object({
    projectId: projectIdSchema,
    format: z.enum(['docx', 'pdf']),
    episodes: z
      .array(
        z
          .object({ episodeNumber: z.number().int().min(1).max(1_000), versionId: z.uuid() })
          .strict(),
      )
      .min(1)
      .max(1_000),
  })
  .strict()
  .refine(
    (input) =>
      new Set(input.episodes.map((item) => item.episodeNumber)).size === input.episodes.length,
    '导出分集不能重复。',
  );
export const screenplayExportResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('cancelled') }).strict(),
  z
    .object({
      status: z.literal('saved'),
      filePath: z.string().min(1),
      format: z.enum(['docx', 'pdf']),
      episodeCount: z.number().int().min(1),
    })
    .strict(),
]);
export type ScreenplayExportInput = z.infer<typeof screenplayExportInputSchema>;
export type ScreenplayExportResult = z.infer<typeof screenplayExportResultSchema>;
export interface ScreenplayWorkspaceBridge {
  exportDocument(input: ScreenplayExportInput): Promise<ScreenplayExportResult>;
  getReviews(projectId: string): Promise<ScreenplaySavedReview[]>;
  readVersion(input: ScreenplayReadVersionInput): Promise<ScreenplayVersion>;
  restoreVersion(input: ScreenplayRestoreVersionInput): Promise<ScreenplayWorkspaceSaveResult>;
  editText(input: ScreenplayEditTextInput): Promise<ScreenplayWorkspaceSaveResult>;
  previewRewrite(input: ScreenplayRewriteInput): Promise<ScreenplayRewriteResult>;
  cancelRewrite(requestId: string): Promise<void>;
}
