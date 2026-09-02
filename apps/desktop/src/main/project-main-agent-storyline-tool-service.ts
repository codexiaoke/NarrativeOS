import { createHash, randomUUID } from 'node:crypto';

import {
  createNarrativeCommitMainAgentStorylineDesignRequest,
  createNarrativeGetMainAgentStorylineDesignRequest,
  mainAgentStorylineDesignContentSchema,
  mainAgentStorylineEventSchema,
  mainAgentStorylineKnowledgeChangeSchema,
  mainAgentStorylineStateChangeSchema,
  narrativeCommitMainAgentStorylineDesignResponseSchema,
  narrativeGetMainAgentStorylineDesignResponseSchema,
  type MainAgentStorylineDesignContent,
  type MainAgentStorylineDesignSnapshot,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const storylineChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);
const storylineToolEventSchema = mainAgentStorylineEventSchema
  .omit({ episodeNumber: true, sequenceInEpisode: true })
  .extend({
    episodeEndHook: mainAgentStorylineEventSchema.shape.episodeEndHook.optional().default(null),
  })
  .strict();
const storylineToolEpisodesSchema = z
  .array(
    z
      .object({
        events: z.array(storylineToolEventSchema).min(2).max(100),
      })
      .strict(),
  )
  .min(1)
  .max(1_000);

export const storylineSaveDesignArgumentsSchema = z
  .object({
    changeKey: storylineChangeKeySchema,
    episodes: z
      .preprocess(parseSerializedJson, storylineToolEpisodesSchema)
      .describe(
        '优先直接提交 JSON 数组；如果模型误将数组序列化成合法 JSON 文本，服务端会自动归一化。非集尾事件省略 episodeEndHook 即可，服务端会自动补为 null；只有每集最后一个事件填写非空钩子。',
      ),
    instruction: z.string().trim().min(1).max(4_000),
    summary: z.string().trim().min(1).max(2_000),
  })
  .strict();

const storylineKnowledgeChangeUpdatesSchema = mainAgentStorylineKnowledgeChangeSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, '故事事件信息变化修改不能为空。');
const storylineEventUpdatesSchema = mainAgentStorylineEventSchema
  .omit({
    episodeNumber: true,
    eventKey: true,
    knowledgeChange: true,
    sequenceInEpisode: true,
    stateChanges: true,
  })
  .partial()
  .extend({
    knowledgeChange: storylineKnowledgeChangeUpdatesSchema.optional(),
    stateChanges: z.array(mainAgentStorylineStateChangeSchema).min(1).max(8).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.stateChanges?.forEach((change, index) => {
      if (seen.has(change.kind)) {
        context.addIssue({
          code: 'custom',
          message: '同一种故事状态变化只能修改一次。',
          path: ['stateChanges', index, 'kind'],
        });
      }
      seen.add(change.kind);
    });
  });
const storylineEventRevisionSchema = z
  .object({
    eventKey: mainAgentStorylineEventSchema.shape.eventKey,
    updates: storylineEventUpdatesSchema,
  })
  .strict()
  .refine((value) => Object.keys(value.updates).length > 0, '故事事件修改不能为空。');

export const storylineReviseDesignArgumentsSchema = z
  .object({
    changeKey: storylineChangeKeySchema,
    events: z.array(storylineEventRevisionSchema).min(1).max(100),
    instruction: z.string().trim().min(1).max(4_000),
    summary: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();
    value.events.forEach((event, index) => {
      if (seen.has(event.eventKey)) {
        context.addIssue({
          code: 'custom',
          message: '同一个故事事件只能修改一次。',
          path: ['events', index, 'eventKey'],
        });
      }
      seen.add(event.eventKey);
    });
  });

export class ProjectMainAgentStorylineToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async getDesign(): Promise<MainAgentStorylineDesignSnapshot | null> {
    const projectId = this.#requireProject();
    const response = narrativeGetMainAgentStorylineDesignResponseSchema.parse(
      await this.kernel.request(
        createNarrativeGetMainAgentStorylineDesignRequest(randomUUID(), { projectId }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return response.result.storylineDesign;
  }

  public async listDesign() {
    const current = await this.getDesign();
    return {
      contractVersion: 1,
      storylineDesign: current,
    };
  }

  public async saveDesign(input: z.infer<typeof storylineSaveDesignArgumentsSchema>) {
    const content = mainAgentStorylineDesignContentSchema.parse({
      events: input.episodes.flatMap((episode, episodeIndex) =>
        episode.events.map((event, eventIndex) => ({
          ...event,
          episodeNumber: episodeIndex + 1,
          sequenceInEpisode: eventIndex + 1,
        })),
      ),
      summary: input.summary,
    });
    return this.#commit(content, input.changeKey, input.instruction);
  }

  public async reviseDesign(input: z.infer<typeof storylineReviseDesignArgumentsSchema>) {
    const current = await this.getDesign();
    if (current === null) {
      throw new ProjectAgentToolError(
        'STORYLINE_DESIGN_REQUIRED',
        '当前项目还没有正式故事线，请先创建完整故事线。',
      );
    }
    return this.#commit(
      mergeStorylineDesignContent(current.content, input),
      input.changeKey,
      input.instruction,
    );
  }

  async #commit(content: MainAgentStorylineDesignContent, changeKey: string, instruction: string) {
    const projectId = this.#requireProject();
    const response = narrativeCommitMainAgentStorylineDesignResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCommitMainAgentStorylineDesignRequest(randomUUID(), {
          content,
          idempotencyKey: stableUuid(`${projectId}:storyline-design:${changeKey}`),
          instruction,
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'storyline-design',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: '正式故事线、事件因果链和信息边界已经保存。',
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

export function mergeStorylineDesignContent(
  current: MainAgentStorylineDesignContent,
  input: z.infer<typeof storylineReviseDesignArgumentsSchema>,
): MainAgentStorylineDesignContent {
  const revisions = new Map(input.events.map((event) => [event.eventKey, event.updates]));
  for (const eventKey of revisions.keys()) {
    if (!current.events.some((event) => event.eventKey === eventKey)) {
      throw new ProjectAgentToolError(
        'STORYLINE_EVENT_NOT_FOUND',
        `当前正式故事线中不存在事件 ${eventKey}。`,
      );
    }
  }
  return mainAgentStorylineDesignContentSchema.parse({
    events: current.events.map((event) => {
      const updates = revisions.get(event.eventKey);
      if (updates === undefined) return event;
      return {
        ...event,
        ...updates,
        knowledgeChange:
          updates.knowledgeChange === undefined
            ? event.knowledgeChange
            : { ...event.knowledgeChange, ...updates.knowledgeChange },
        stateChanges:
          updates.stateChanges === undefined
            ? event.stateChanges
            : mergeStateChanges(event.stateChanges, updates.stateChanges),
      };
    }),
    summary: input.summary ?? current.summary,
  });
}

function mergeStateChanges(
  current: MainAgentStorylineDesignContent['events'][number]['stateChanges'],
  updates: MainAgentStorylineDesignContent['events'][number]['stateChanges'],
) {
  const updatesByKind = new Map(updates.map((change) => [change.kind, change]));
  const currentKinds = new Set(current.map((change) => change.kind));
  return [
    ...current.map((change) => updatesByKind.get(change.kind) ?? change),
    ...updates.filter((change) => !currentKinds.has(change.kind)),
  ];
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseSerializedJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
