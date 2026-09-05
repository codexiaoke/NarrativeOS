import { z } from 'zod';
import { projectCreativeBriefSchema } from './project-creative-brief';
import {
  projectDetailsSchema,
  projectIdSchema,
  projectNameSchema,
  deliveryClassificationSelectionSchema,
} from './project';
import {
  PROTOCOL_VERSION,
  protocolVersionSchema,
  requestIdSchema,
  idempotencyKeySchema,
  protocolErrorSchema,
} from './protocol';

const brief = projectCreativeBriefSchema.shape;
export const projectCreativeBriefPatchSchema = z
  .object({
    synopsis: brief.synopsis.removeDefault().optional(),
    creativeGoal: brief.creativeGoal.removeDefault().optional(),
    genre: brief.genre.removeDefault().optional(),
    tone: brief.tone.removeDefault().optional(),
    targetAudience: brief.targetAudience.removeDefault().optional(),
    sourceKind: brief.sourceKind.removeDefault().optional(),
    sourceNotes: brief.sourceNotes.removeDefault().optional(),
    requirements: brief.requirements.removeDefault().optional(),
    exclusions: brief.exclusions.removeDefault().optional(),
    presentation: brief.presentation.removeDefault().optional(),
    visualStyle: brief.visualStyle.removeDefault().optional(),
  })
  .strict();
export const projectDeliveryPatchSchema = deliveryClassificationSelectionSchema
  .omit({ structure: true })
  .partial()
  .extend({
    structure: z
      .union([
        z
          .object({
            kind: z.literal('single'),
            targetDurationSeconds: z
              .number()
              .int()
              .min(15)
              .max(14400)
              .describe('单部总时长，单位秒。例如10分钟填写600；single不使用每集时长或集数。'),
          })
          .strict(),
        z
          .object({
            kind: z.literal('series'),
            targetEpisodeCount: z.number().int().min(1).max(1000),
            targetEpisodeDurationSeconds: z.number().int().min(15).max(3600),
          })
          .strict(),
        z.object({ targetDurationSeconds: z.number().int().min(15).max(14400) }).strict(),
        z
          .object({
            targetEpisodeCount: z.number().int().min(1).max(1000).optional(),
            targetEpisodeDurationSeconds: z.number().int().min(15).max(3600).optional(),
          })
          .strict(),
      ])
      .describe(
        '切换单部：{kind:"single",targetDurationSeconds:600}；切换系列：{kind:"series",targetEpisodeCount:6,targetEpisodeDurationSeconds:120}。仅调整现有结构的集数或时长时，省略kind，仅传对应字段。',
      )
      .optional(),
  })
  .strict();
export const projectSettingsPatchSchema = z
  .object({
    name: projectNameSchema.optional(),
    deliveryClassification: projectDeliveryPatchSchema.optional(),
    creativeBrief: projectCreativeBriefPatchSchema.optional(),
  })
  .strict()
  .refine(
    (p) =>
      p.name !== undefined ||
      Object.keys(p.creativeBrief ?? {}).length > 0 ||
      Object.keys(p.deliveryClassification ?? {}).some(
        (k) =>
          k !== 'structure' || Object.keys(p.deliveryClassification?.structure ?? {}).length > 0,
      ),
    '请提供要修改的字段。',
  );
export const projectSettingsSchema = z
  .object({
    project: projectDetailsSchema,
    revision: z.number().int().min(0),
  })
  .strict();
export const projectUpdateSettingsResultSchema = projectSettingsSchema
  .extend({
    notice: z.string(),
  })
  .strict();
export const PROJECT_GET_SETTINGS_OPERATION = 'project.getSettings' as const;
export const PROJECT_UPDATE_SETTINGS_OPERATION = 'project.updateSettings' as const;
export const PROJECT_GET_SETTINGS_CHANNEL = 'narrativeos:project:get-settings' as const;
export const PROJECT_UPDATE_SETTINGS_CHANNEL = 'narrativeos:project:update-settings' as const;
export const projectGetSettingsRequestSchema = z
  .object({
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
    operation: z.literal(PROJECT_GET_SETTINGS_OPERATION),
    payload: z.object({ projectId: projectIdSchema }).strict(),
  })
  .strict();
export const projectUpdateSettingsRequestSchema = z
  .object({
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
    operation: z.literal(PROJECT_UPDATE_SETTINGS_OPERATION),
    payload: z
      .object({
        projectId: projectIdSchema,
        expectedRevision: z.number().int().min(0),
        expectedCreativeBriefRevision: z.number().int().min(0),
        expectedDeliveryClassificationVersionId: z.uuid(),
        idempotencyKey: idempotencyKeySchema,
        patch: projectSettingsPatchSchema,
      })
      .strict(),
  })
  .strict();
export const projectGetSettingsResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      operation: z.literal(PROJECT_GET_SETTINGS_OPERATION),
      ok: z.literal(true),
      result: projectSettingsSchema,
    })
    .strict(),
  z
    .object({
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      operation: z.literal(PROJECT_GET_SETTINGS_OPERATION),
      ok: z.literal(false),
      error: protocolErrorSchema,
    })
    .strict(),
]);
export const projectUpdateSettingsResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      operation: z.literal(PROJECT_UPDATE_SETTINGS_OPERATION),
      ok: z.literal(true),
      result: projectUpdateSettingsResultSchema,
    })
    .strict(),
  z
    .object({
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      operation: z.literal(PROJECT_UPDATE_SETTINGS_OPERATION),
      ok: z.literal(false),
      error: protocolErrorSchema,
    })
    .strict(),
]);
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectSettingsPatch = z.infer<typeof projectSettingsPatchSchema>;
export type ProjectUpdateSettingsRequest = z.infer<typeof projectUpdateSettingsRequestSchema>;
export type ProjectUpdateSettingsResult = z.infer<typeof projectUpdateSettingsResultSchema>;
export function createProjectGetSettingsRequest(requestId: string, projectId: string) {
  return projectGetSettingsRequestSchema.parse({
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    operation: PROJECT_GET_SETTINGS_OPERATION,
    payload: { projectId },
  });
}
export function createProjectUpdateSettingsRequest(
  requestId: string,
  payload: ProjectUpdateSettingsRequest['payload'],
) {
  return projectUpdateSettingsRequestSchema.parse({
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    operation: PROJECT_UPDATE_SETTINGS_OPERATION,
    payload,
  });
}
