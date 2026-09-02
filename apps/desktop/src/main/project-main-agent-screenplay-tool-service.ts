import { createHash, randomUUID } from 'node:crypto';

import {
  characterDesignKeySchema,
  createNarrativeCommitMainAgentScreenplayEpisodeRequest,
  mainAgentScreenplayEpisodeDraftSchema,
  mainAgentScreenplaySceneSchema,
  narrativeCommitMainAgentScreenplayEpisodeResponseSchema,
  type MainAgentScreenplayEpisodeDraft,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const screenplayChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

export const screenplaySaveEpisodeArgumentsSchema = z
  .object({
    changeKey: screenplayChangeKeySchema,
    episodeNumber: mainAgentScreenplayEpisodeDraftSchema.shape.episodeNumber,
    instruction: z.string().trim().min(1).max(4_000),
    scenes: z.preprocess(
      parseSerializedJson,
      z.array(mainAgentScreenplaySceneSchema).min(1).max(100),
    ),
  })
  .strict();

const screenplayElementNumberSchema = z.number().int().min(1).max(60);
const screenplayExpectedTextSchema = z.string().trim().min(1).max(8_000);
const screenplayActionUpdatesSchema = z
  .object({ text: z.string().trim().min(1).max(8_000).optional() })
  .strict()
  .refine((value) => Object.keys(value).length > 0, '动作修改不能为空。');
const screenplayDialogueUpdatesSchema = z
  .object({
    characterKey: characterDesignKeySchema.optional(),
    deliveryIntent: z.string().trim().min(1).max(500).optional(),
    emotionalIntent: z.string().trim().min(1).max(500).optional(),
    presentation: z.enum(['off_screen', 'on_screen', 'voice_over']).optional(),
    targetDurationMilliseconds: z.number().int().min(100).max(120_000).nullable().optional(),
    text: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, '对白修改不能为空。');
const screenplayPerformanceUpdatesSchema = z
  .object({
    audibility: z.enum(['audible', 'inaudible', 'unspecified']).optional(),
    characterKeys: z.array(characterDesignKeySchema).max(20).optional(),
    duration: z.enum(['short', 'medium', 'long']).optional(),
    note: z.string().trim().min(1).max(1_000).optional(),
    performanceKind: z
      .enum(['breath', 'hesitation', 'nonverbal_vocalization', 'pause', 'reaction', 'silence'])
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, '表演节拍修改不能为空。');
const screenplayElementRevisionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      elementNumber: screenplayElementNumberSchema,
      expectedText: screenplayExpectedTextSchema,
      kind: z.literal('action'),
      updates: screenplayActionUpdatesSchema,
    })
    .strict(),
  z
    .object({
      elementNumber: screenplayElementNumberSchema,
      expectedText: screenplayExpectedTextSchema,
      kind: z.literal('dialogue'),
      updates: screenplayDialogueUpdatesSchema,
    })
    .strict(),
  z
    .object({
      elementNumber: screenplayElementNumberSchema,
      expectedText: screenplayExpectedTextSchema,
      kind: z.literal('performance'),
      updates: screenplayPerformanceUpdatesSchema,
    })
    .strict(),
]);
const screenplaySceneFieldUpdatesSchema = mainAgentScreenplaySceneSchema
  .omit({ elements: true, storylineEventKey: true })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, '场景字段修改不能为空。');
const screenplaySceneRevisionSchema = z
  .object({
    elements: z.array(screenplayElementRevisionSchema).min(1).max(60).optional(),
    storylineEventKey: mainAgentScreenplaySceneSchema.shape.storylineEventKey,
    updates: screenplaySceneFieldUpdatesSchema.optional(),
  })
  .strict()
  .refine(
    (value) => value.elements !== undefined || value.updates !== undefined,
    '场景修改不能为空。',
  )
  .superRefine((value, context) => {
    const seen = new Set<number>();
    value.elements?.forEach((element, index) => {
      if (seen.has(element.elementNumber)) {
        context.addIssue({
          code: 'custom',
          message: '同一个场景元素只能修改一次。',
          path: ['elements', index, 'elementNumber'],
        });
      }
      seen.add(element.elementNumber);
    });
  });

export const screenplayReviseEpisodeArgumentsSchema = z
  .object({
    changeKey: screenplayChangeKeySchema,
    episodeNumber: mainAgentScreenplayEpisodeDraftSchema.shape.episodeNumber,
    instruction: z.string().trim().min(1).max(4_000),
    scenes: z.array(screenplaySceneRevisionSchema).min(1).max(100),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.scenes.forEach((scene, index) => {
      if (seen.has(scene.storylineEventKey)) {
        context.addIssue({
          code: 'custom',
          message: '同一个剧本场景只能修改一次。',
          path: ['scenes', index, 'storylineEventKey'],
        });
      }
      seen.add(scene.storylineEventKey);
    });
  });

export class ProjectMainAgentScreenplayToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async saveEpisode(input: z.infer<typeof screenplaySaveEpisodeArgumentsSchema>) {
    const content = mainAgentScreenplayEpisodeDraftSchema.parse({
      episodeNumber: input.episodeNumber,
      scenes: input.scenes,
    });
    return this.#commit(content, input.changeKey, input.instruction);
  }

  public async reviseEpisode(
    current: MainAgentScreenplayEpisodeDraft,
    input: z.infer<typeof screenplayReviseEpisodeArgumentsSchema>,
  ) {
    return this.#commit(
      mergeScreenplayEpisodeDraft(current, input),
      input.changeKey,
      input.instruction,
    );
  }

  async #commit(content: MainAgentScreenplayEpisodeDraft, changeKey: string, instruction: string) {
    const projectId = this.#requireProject();
    const response = narrativeCommitMainAgentScreenplayEpisodeResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
          content,
          idempotencyKey: stableUuid(
            `${projectId}:screenplay-writing:${String(content.episodeNumber)}:${changeKey}`,
          ),
          instruction,
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'screenplay-writing',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: `第 ${String(content.episodeNumber)} 集完整文学剧本已经正式保存。`,
      ...response.result,
    };
  }

  #requireProject(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.projectId;
  }
}

export function mergeScreenplayEpisodeDraft(
  current: MainAgentScreenplayEpisodeDraft,
  input: z.infer<typeof screenplayReviseEpisodeArgumentsSchema>,
): MainAgentScreenplayEpisodeDraft {
  if (current.episodeNumber !== input.episodeNumber) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_EPISODE_MISMATCH',
      `当前可编辑底稿是第 ${String(current.episodeNumber)} 集，不能作为第 ${String(input.episodeNumber)} 集修改。`,
    );
  }
  const revisions = new Map(input.scenes.map((scene) => [scene.storylineEventKey, scene]));
  for (const eventKey of revisions.keys()) {
    if (!current.scenes.some((scene) => scene.storylineEventKey === eventKey)) {
      throw new ProjectAgentToolError(
        'SCREENPLAY_SCENE_NOT_FOUND',
        `当前正式剧本中不存在故事线场景 ${eventKey}。`,
      );
    }
  }
  return mainAgentScreenplayEpisodeDraftSchema.parse({
    episodeNumber: current.episodeNumber,
    scenes: current.scenes.map((scene) => {
      const revision = revisions.get(scene.storylineEventKey);
      if (revision === undefined) return scene;
      const elementRevisions = new Map(
        revision.elements?.map((element) => [element.elementNumber, element]) ?? [],
      );
      for (const elementNumber of elementRevisions.keys()) {
        if (scene.elements[elementNumber - 1] === undefined) {
          throw new ProjectAgentToolError(
            'SCREENPLAY_ELEMENT_NOT_FOUND',
            `场景 ${scene.storylineEventKey} 没有第 ${String(elementNumber)} 个元素。`,
          );
        }
      }
      return {
        ...scene,
        ...(revision.updates ?? {}),
        elements: scene.elements.map((element, index) => {
          const elementRevision = elementRevisions.get(index + 1);
          if (elementRevision === undefined) return element;
          if (element.kind !== elementRevision.kind) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_ELEMENT_KIND_MISMATCH',
              `场景 ${scene.storylineEventKey} 第 ${String(index + 1)} 个元素不是 ${elementRevision.kind}。`,
            );
          }
          const currentText = element.kind === 'performance' ? element.note : element.text;
          if (currentText !== elementRevision.expectedText) {
            throw new ProjectAgentToolError(
              'SCREENPLAY_ELEMENT_CHANGED',
              `场景 ${scene.storylineEventKey} 第 ${String(index + 1)} 个元素已变化，请依据本轮上下文重试。`,
            );
          }
          return { ...element, ...elementRevision.updates };
        }),
      };
    }),
  });
}

function parseSerializedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
