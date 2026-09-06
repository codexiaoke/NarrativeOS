import { z } from 'zod';

import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { characterDesignKeySchema } from './main-agent-character';
import { storylineEventKeySchema } from './main-agent-storyline';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION =
  'narrative.commitMainAgentScreenplayEpisode' as const;

export const mainAgentScreenplaySkillNameSchema = z.literal('screenplay-writing');
const screenplayText = (maximum: number) => z.string().trim().min(1).max(maximum);

export const mainAgentScreenplayElementSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('action'),
      text: screenplayText(8_000),
    })
    .strict(),
  z
    .object({
      characterKey: characterDesignKeySchema,
      deliveryIntent: screenplayText(500),
      emotionalIntent: screenplayText(500),
      kind: z.literal('dialogue'),
      presentation: z
        .enum(['off_screen', 'on_screen', 'voice_over'])
        .optional()
        .default('on_screen'),
      targetDurationMilliseconds: z.number().int().min(100).max(120_000).nullable().default(null),
      text: screenplayText(2_000),
    })
    .strict(),
  z
    .object({
      audibility: z.enum(['audible', 'inaudible', 'unspecified']).default('unspecified'),
      characterKeys: z.array(characterDesignKeySchema).max(20),
      duration: z.enum(['short', 'medium', 'long']).default('short'),
      kind: z.literal('performance'),
      note: screenplayText(1_000),
      performanceKind: z.enum([
        'breath',
        'hesitation',
        'nonverbal_vocalization',
        'pause',
        'reaction',
        'silence',
      ]),
    })
    .strict(),
]);

export const MAX_SCREENPLAY_SCENE_ELEMENTS = 120;
export const mainAgentScreenplaySceneElementsSchema = z
  .array(mainAgentScreenplayElementSchema)
  .min(1)
  .max(MAX_SCREENPLAY_SCENE_ELEMENTS);

export const mainAgentScreenplaySceneBaseSchema = z
  .object({
    elements: mainAgentScreenplaySceneElementsSchema,
    entryText: z.string().trim().max(4_000).default(''),
    exitText: z.string().trim().max(4_000).default(''),
    heading: screenplayText(200),
    interiorExterior: z.enum(['exterior', 'interior', 'mixed']).optional(),
    location: screenplayText(160).optional(),
    productionNotes: z.string().trim().max(4_000).default(''),
    sceneKey: storylineEventKeySchema.optional(),
    storylineEventKey: storylineEventKeySchema.optional(),
    storylineEventKeys: z.array(storylineEventKeySchema).min(1).max(12).optional(),
    summary: screenplayText(2_000),
    timeOfDay: screenplayText(80).optional(),
  })
  .strict();

export const mainAgentScreenplaySceneSchema = mainAgentScreenplaySceneBaseSchema.superRefine(
  (scene, context) => {
    const eventKeys =
      scene.storylineEventKeys ??
      (scene.storylineEventKey === undefined ? [] : [scene.storylineEventKey]);
    if (eventKeys.length === 0) {
      context.addIssue({
        code: 'custom',
        message: '场景必须关联至少一个正式故事线事件。',
        path: ['storylineEventKeys'],
      });
    }
    if (new Set(eventKeys).size !== eventKeys.length) {
      context.addIssue({
        code: 'custom',
        message: '同一场景不能重复关联同一个故事线事件。',
        path: ['storylineEventKeys'],
      });
    }
  },
);

export const mainAgentScreenplayEpisodeContentSchema = z
  .object({
    episodeNumber: z.number().int().min(1).max(1_000),
    scenes: z.array(mainAgentScreenplaySceneSchema).min(1).max(100),
    title: screenplayText(120),
  })
  .strict();

export const mainAgentScreenplayEpisodeDraftSchema = mainAgentScreenplayEpisodeContentSchema
  .omit({ title: true })
  .strict();

export const mainAgentScreenplayCommitResultSchema = z
  .object({
    actionBlockCount: z.number().int().min(0),
    changed: z.boolean().default(true),
    committedAt: z.iso.datetime(),
    completionLevel: z.literal('formal_episode_script'),
    dialogueLineCount: z.number().int().min(0),
    episodeNumber: z.number().int().min(1).max(1_000),
    performanceBeatCount: z.number().int().min(0),
    sceneCount: z.number().int().min(1).max(100),
    skillName: mainAgentScreenplaySkillNameSchema,
    skillVersion: z.string().trim().min(1).max(80),
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeCommitMainAgentScreenplayEpisodeRequestSchema = z
  .object({
    operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION),
    payload: z
      .object({
        content: mainAgentScreenplayEpisodeDraftSchema,
        expectedCurrentVersionId: z.uuid().nullable().optional(),
        idempotencyKey: idempotencyKeySchema,
        instruction: z.string().trim().min(1).max(4_000),
        modelId: textModelIdSchema,
        projectId: projectIdSchema,
        providerId: aiProviderProfileIdSchema,
        skillName: mainAgentScreenplaySkillNameSchema,
        skillVersion: z.string().trim().min(1).max(80),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const narrativeCommitMainAgentScreenplayEpisodeResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: mainAgentScreenplayCommitResultSchema,
    })
    .strict(),
  z
    .object({
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict(),
]);

export type MainAgentScreenplayEpisodeContent = z.infer<
  typeof mainAgentScreenplayEpisodeContentSchema
>;
export type MainAgentScreenplayEpisodeDraft = z.infer<typeof mainAgentScreenplayEpisodeDraftSchema>;

/** Shared rough reading-time estimate; never a guarantee of performed duration. */
export function estimateScreenplayDuration(content: {
  readonly scenes: readonly {
    readonly elements: readonly z.infer<typeof mainAgentScreenplayElementSchema>[];
  }[];
}): number {
  let milliseconds = 0;
  for (const element of content.scenes.flatMap((scene) => scene.elements)) {
    if (element.kind === 'dialogue')
      milliseconds +=
        element.targetDurationMilliseconds ?? Math.max(800, element.text.length * 250);
    else if (element.kind === 'action') milliseconds += Math.max(1500, element.text.length * 120);
    else
      milliseconds +=
        element.duration === 'long' ? 4000 : element.duration === 'medium' ? 2000 : 800;
  }
  return Math.round(milliseconds / 1000);
}
export type MainAgentScreenplayCommitResult = z.infer<typeof mainAgentScreenplayCommitResultSchema>;
export type NarrativeCommitMainAgentScreenplayEpisodeRequest = z.infer<
  typeof narrativeCommitMainAgentScreenplayEpisodeRequestSchema
>;

export function createNarrativeCommitMainAgentScreenplayEpisodeRequest(
  requestId: string,
  payload: NarrativeCommitMainAgentScreenplayEpisodeRequest['payload'],
): NarrativeCommitMainAgentScreenplayEpisodeRequest {
  return narrativeCommitMainAgentScreenplayEpisodeRequestSchema.parse({
    operation: NARRATIVE_COMMIT_MAIN_AGENT_SCREENPLAY_EPISODE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
