import type { CreativeSourceVersions } from '@narrativeos/contracts';
import { createHash, randomUUID } from 'node:crypto';

import {
  characterDesignKeySchema,
  createNarrativeCommitMainAgentScreenplayEpisodeRequest,
  mainAgentScreenplayEpisodeDraftSchema,
  mainAgentScreenplaySceneBaseSchema,
  mainAgentScreenplaySceneSchema,
  narrativeCommitMainAgentScreenplayEpisodeResponseSchema,
  type MainAgentScreenplayEpisodeDraft,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';
import type { ScreenplayRevisionTargets } from './project-main-agent-screenplay-context';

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

const screenplayElementIdSchema = z.uuid();
const screenplaySceneKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);
const screenplayElementLocatorShape = {
  currentText: z.string().trim().min(1).max(8_000).optional(),
  elementId: screenplayElementIdSchema.optional(),
  sceneKey: screenplaySceneKeySchema.optional(),
};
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
      ...screenplayElementLocatorShape,
      kind: z.literal('action'),
      updates: screenplayActionUpdatesSchema,
    })
    .strict(),
  z
    .object({
      ...screenplayElementLocatorShape,
      kind: z.literal('dialogue'),
      updates: screenplayDialogueUpdatesSchema,
    })
    .strict(),
  z
    .object({
      ...screenplayElementLocatorShape,
      kind: z.literal('performance'),
      updates: screenplayPerformanceUpdatesSchema,
    })
    .strict(),
]);
type ScreenplayElementRevision = z.infer<typeof screenplayElementRevisionSchema>;
const screenplaySceneFieldUpdatesSchema = mainAgentScreenplaySceneBaseSchema
  .omit({
    elements: true,
    sceneKey: true,
    storylineEventKey: true,
    storylineEventKeys: true,
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, '场景字段修改不能为空。');
const screenplaySceneRevisionSchema = z
  .object({
    sceneKey: screenplaySceneKeySchema,
    updates: screenplaySceneFieldUpdatesSchema,
  })
  .strict();

export const screenplayReviseEpisodeArgumentsSchema = z
  .object({
    changeKey: screenplayChangeKeySchema,
    elementChanges: z.array(screenplayElementRevisionSchema).min(1).max(60).optional(),
    episodeNumber: mainAgentScreenplayEpisodeDraftSchema.shape.episodeNumber,
    instruction: z.string().trim().min(1).max(4_000),
    sceneChanges: z.array(screenplaySceneRevisionSchema).min(1).max(100).optional(),
  })
  .strict()
  .refine(
    (value) => value.elementChanges !== undefined || value.sceneChanges !== undefined,
    '剧本修改不能为空。',
  )
  .superRefine((value, context) => {
    const seenElementTargets = new Set<string>();
    value.elementChanges?.forEach((element, index) => {
      if (
        element.elementId === undefined &&
        (element.sceneKey === undefined || element.currentText === undefined)
      ) {
        context.addIssue({
          code: 'custom',
          message: '剧本元素必须提供 elementId，或同时提供 sceneKey 与 currentText。',
          path: ['elementChanges', index],
        });
        return;
      }
      const targetKey =
        element.elementId ?? `${element.sceneKey}\u0000${element.kind}\u0000${element.currentText}`;
      if (seenElementTargets.has(targetKey)) {
        context.addIssue({
          code: 'custom',
          message: '同一个剧本元素只能修改一次。',
          path: ['elementChanges', index],
        });
      }
      seenElementTargets.add(targetKey);
    });
    const seenSceneKeys = new Set<string>();
    value.sceneChanges?.forEach((scene, index) => {
      if (seenSceneKeys.has(scene.sceneKey)) {
        context.addIssue({
          code: 'custom',
          message: '同一个剧本场景只能修改一次。',
          path: ['sceneChanges', index, 'sceneKey'],
        });
      }
      seenSceneKeys.add(scene.sceneKey);
    });
  });

export class ProjectMainAgentScreenplayToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async saveEpisode(
    input: z.infer<typeof screenplaySaveEpisodeArgumentsSchema>,
    expectedCurrentVersionId: string | null,
    expectedSourceVersions?: CreativeSourceVersions,
  ) {
    const content = mainAgentScreenplayEpisodeDraftSchema.parse({
      episodeNumber: input.episodeNumber,
      scenes: input.scenes,
    });
    return this.#commit(
      content,
      input.changeKey,
      input.instruction,
      expectedCurrentVersionId,
      expectedSourceVersions,
    );
  }

  public async reviseEpisode(
    current: MainAgentScreenplayEpisodeDraft,
    revisionTargets: ScreenplayRevisionTargets,
    input: z.infer<typeof screenplayReviseEpisodeArgumentsSchema>,
    expectedCurrentVersionId: string,
  ) {
    return this.#commit(
      mergeScreenplayEpisodeDraft(current, revisionTargets, input),
      input.changeKey,
      input.instruction,
      expectedCurrentVersionId,
    );
  }

  async #commit(
    content: MainAgentScreenplayEpisodeDraft,
    changeKey: string,
    instruction: string,
    expectedCurrentVersionId: string | null,
    expectedSourceVersions?: CreativeSourceVersions,
  ) {
    const projectId = this.#requireProject();
    const response = narrativeCommitMainAgentScreenplayEpisodeResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
          content,
          expectedCurrentVersionId,
          expectedSourceVersions,
          idempotencyKey: screenplayCommitIdempotencyKey(
            projectId,
            content.episodeNumber,
            expectedCurrentVersionId,
            changeKey,
          ),
          instruction,
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'screenplay-writing',
          skillVersion: '2',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: response.result.changed
        ? `第 ${String(content.episodeNumber)} 集完整文学剧本已经正式保存。`
        : `提交内容及上游依赖与第 ${String(content.episodeNumber)} 集正式版本 v${response.result.version} 相同，未生成新版本。`,
      nextRequiredAction: response.result.changed
        ? '调用 screenplay.check_quality 审查刚保存的正式版本。'
        : '根据已有审查作实际修改；重复相同正文不会完成返修。若尚未审查当前版本，调用 screenplay.check_quality；同一正文及上游版本的审查结果会复用。',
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

export function screenplayCommitIdempotencyKey(
  projectId: string,
  episodeNumber: number,
  expectedCurrentVersionId: string | null,
  changeKey: string,
): string {
  return stableUuid(
    `${projectId}:screenplay-writing:${String(episodeNumber)}:${expectedCurrentVersionId ?? 'initial'}:${changeKey}`,
  );
}

export function mergeScreenplayEpisodeDraft(
  current: MainAgentScreenplayEpisodeDraft,
  revisionTargets: ScreenplayRevisionTargets,
  input: z.infer<typeof screenplayReviseEpisodeArgumentsSchema>,
): MainAgentScreenplayEpisodeDraft {
  if (current.episodeNumber !== input.episodeNumber) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_EPISODE_MISMATCH',
      `当前可编辑底稿是第 ${String(current.episodeNumber)} 集，不能作为第 ${String(input.episodeNumber)} 集修改。`,
    );
  }
  const sceneChanges = new Map(input.sceneChanges?.map((scene) => [scene.sceneKey, scene]) ?? []);
  for (const sceneKey of sceneChanges.keys()) {
    if (!current.scenes.some((scene) => screenplaySceneKey(scene) === sceneKey)) {
      throw new ProjectAgentToolError(
        'SCREENPLAY_SCENE_NOT_FOUND',
        `当前正式剧本中不存在场景 ${sceneKey}。`,
      );
    }
  }
  const targetById = indexRevisionTargets(current, revisionTargets);
  const elementChanges = new Map<number, Map<number, ScreenplayElementRevision>>();
  for (const elementChange of input.elementChanges ?? []) {
    const target = resolveElementRevisionTarget(targetById, elementChange);
    if (target === undefined) {
      throw new ProjectAgentToolError(
        'SCREENPLAY_ELEMENT_ID_NOT_FOUND',
        '没有找到指定的剧本元素。请直接复制最近一次质量检查中的 sceneKey、kind 与 currentText；不要猜测或截断 elementId。',
      );
    }
    if (target.kind !== elementChange.kind) {
      throw new ProjectAgentToolError(
        'SCREENPLAY_ELEMENT_KIND_MISMATCH',
        `指定的剧本元素不是 ${elementChange.kind}。`,
      );
    }
    const sceneElementChanges = elementChanges.get(target.sceneIndex) ?? new Map();
    sceneElementChanges.set(target.elementIndex, elementChange);
    elementChanges.set(target.sceneIndex, sceneElementChanges);
  }
  return mainAgentScreenplayEpisodeDraftSchema.parse({
    episodeNumber: current.episodeNumber,
    scenes: current.scenes.map((scene, sceneIndex) => {
      const sceneChange = sceneChanges.get(screenplaySceneKey(scene));
      const sceneElementChanges = elementChanges.get(sceneIndex);
      if (sceneChange === undefined && sceneElementChanges === undefined) return scene;
      return {
        ...scene,
        ...(sceneChange?.updates ?? {}),
        elements: scene.elements.map((element, index) => {
          const elementChange = sceneElementChanges?.get(index);
          return elementChange === undefined ? element : { ...element, ...elementChange.updates };
        }),
      };
    }),
  });
}

function indexRevisionTargets(
  current: MainAgentScreenplayEpisodeDraft,
  revisionTargets: ScreenplayRevisionTargets,
): ReadonlyMap<
  string,
  {
    readonly currentText: string;
    readonly elementIndex: number;
    readonly kind: string;
    readonly sceneIndex: number;
    readonly sceneKey: string;
  }
> {
  if (current.scenes.length !== revisionTargets.length) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_REVISION_TARGETS_INVALID',
      '当前剧本的精确修改索引已失效，请重新读取本轮上下文。',
    );
  }
  const targetById = new Map<
    string,
    {
      readonly currentText: string;
      readonly elementIndex: number;
      readonly kind: string;
      readonly sceneIndex: number;
      readonly sceneKey: string;
    }
  >();
  revisionTargets.forEach((sceneTargets, sceneIndex) => {
    const scene = current.scenes[sceneIndex];
    if (
      scene === undefined ||
      screenplaySceneKey(scene) !== sceneTargets.sceneKey ||
      scene.elements.length !== sceneTargets.elements.length
    ) {
      throw new ProjectAgentToolError(
        'SCREENPLAY_REVISION_TARGETS_INVALID',
        '当前剧本的精确修改索引已失效，请重新读取本轮上下文。',
      );
    }
    sceneTargets.elements.forEach((target, elementIndex) => {
      const element = scene.elements[elementIndex];
      const currentText = element?.kind === 'performance' ? element.note : element?.text;
      if (
        element === undefined ||
        element.kind !== target.kind ||
        currentText !== target.currentText ||
        targetById.has(target.elementId)
      ) {
        throw new ProjectAgentToolError(
          'SCREENPLAY_REVISION_TARGETS_INVALID',
          '当前剧本的精确修改索引已失效，请重新读取本轮上下文。',
        );
      }
      targetById.set(target.elementId, {
        currentText: target.currentText,
        elementIndex,
        kind: target.kind,
        sceneIndex,
        sceneKey: sceneTargets.sceneKey,
      });
    });
  });
  return targetById;
}

function resolveElementRevisionTarget(
  targetById: ReturnType<typeof indexRevisionTargets>,
  change: ScreenplayElementRevision,
): ReturnType<typeof indexRevisionTargets> extends ReadonlyMap<string, infer Target>
  ? Target | undefined
  : never {
  const exact = change.elementId === undefined ? undefined : targetById.get(change.elementId);
  if (exact !== undefined) return exact;
  if (change.sceneKey === undefined || change.currentText === undefined) return undefined;
  const matches = [...targetById.values()].filter(
    (target) =>
      target.sceneKey === change.sceneKey &&
      target.kind === change.kind &&
      target.currentText === change.currentText,
  );
  if (matches.length > 1) {
    throw new ProjectAgentToolError(
      'SCREENPLAY_ELEMENT_TARGET_AMBIGUOUS',
      '同一场中存在多个文字相同的剧本元素，请从最近一次质量检查结果复制完整 elementId。',
    );
  }
  return matches[0];
}

function screenplaySceneKey(scene: MainAgentScreenplayEpisodeDraft['scenes'][number]): string {
  const sceneKey = scene.sceneKey ?? scene.storylineEventKey ?? scene.storylineEventKeys?.[0];
  if (sceneKey === undefined) {
    throw new ProjectAgentToolError('SCREENPLAY_SCENE_KEY_REQUIRED', '剧本场景缺少稳定标识。');
  }
  return sceneKey;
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
