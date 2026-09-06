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
export const SCREENPLAY_WORKSPACE_CHANNELS = {
  editText: 'narrativeos:screenplay:edit-text',
  previewRewrite: 'narrativeos:screenplay:preview-rewrite',
  cancelRewrite: 'narrativeos:screenplay:cancel-rewrite',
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
export const screenplayEditTextResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(SCREENPLAY_EDIT_TEXT_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: screenplayWorkspaceSaveResultSchema,
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      operation: z.literal(SCREENPLAY_EDIT_TEXT_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      error: protocolErrorSchema,
    })
    .strict(),
]);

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
export interface ScreenplayWorkspaceBridge {
  editText(input: ScreenplayEditTextInput): Promise<ScreenplayWorkspaceSaveResult>;
  previewRewrite(input: ScreenplayRewriteInput): Promise<ScreenplayRewriteResult>;
  cancelRewrite(requestId: string): Promise<void>;
}
