import { createHash, randomUUID } from 'node:crypto';

import {
  createCreativeDocumentWriteStorylineRequest,
  creativeDocumentWriteStorylineResponseSchema,
  mainAgentStorylineDesignContentSchema,
  mainAgentStorylineEventSchema,
  mainAgentStorylineKnowledgeChangeSchema,
  mainAgentStorylineStateChangeSchema,
  type EpisodeStorylineCreativeDocument,
  type MainAgentStorylineDesignContent,
  type MainAgentStorylineDesignSnapshot,
  type SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';
import type { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';

const storylineChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

export const storylineGetContextArgumentsSchema = z
  .object({
    focusEpisodeNumbers: z
      .array(z.number().int().min(1).max(1_000))
      .min(1)
      .max(8)
      .optional()
      .describe(
        '局部修改时填写用户点名的 1–8 个集号；服务端只返回这些集及相邻集的故事线，并单独列出可原样复制的真实 eventKey。首次创建或续写下一批时省略。',
      ),
  })
  .strict();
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
        episodeNumber: z.number().int().min(1).max(1_000),
      })
      .strict(),
  )
  .min(1)
  .max(8)
  .superRefine((episodes, context) => {
    const seen = new Set<number>();
    episodes.forEach((episode, index) => {
      if (seen.has(episode.episodeNumber)) {
        context.addIssue({
          code: 'custom',
          message: '同一集只能在一个故事线批次中出现一次。',
          path: [index, 'episodeNumber'],
        });
      }
      seen.add(episode.episodeNumber);
    });
  });

export const storylineSaveDesignArgumentsSchema = z
  .object({
    changeKey: storylineChangeKeySchema,
    episodes: z
      .preprocess(parseSerializedJson, storylineToolEpisodesSchema)
      .describe(
        '直接提交本批 1–8 集的 JSON 数组，每集显式填写全剧 episodeNumber；如果模型误将数组序列化成合法 JSON 文本，服务端会自动归一化。非集尾事件省略 episodeEndHook 即可，服务端会自动补为 null；只有每集最后一个事件填写非空钩子。',
      ),
    instruction: z.string().trim().min(1).max(4_000),
    summary: z.string().trim().min(1).max(2_000),
  })
  .strict();

export function normalizeStorylineEpisodeEndHooks<
  T extends { readonly episodeEndHook: string | null },
>(events: readonly T[]): T[] {
  const lastIndex = events.length - 1;
  return events.map((event, index) => {
    const nullSentinel =
      typeof event.episodeEndHook === 'string' &&
      event.episodeEndHook.trim().toLowerCase() === 'null';
    if ((!nullSentinel && index === lastIndex) || event.episodeEndHook === null) return event;
    return { ...event, episodeEndHook: null };
  });
}

/** An event cannot be its own cause; remove only that impossible reference. */
export function normalizeStorylineSelfPredecessors<
  T extends { readonly eventKey: string; readonly predecessorEventKeys: readonly string[] },
>(events: readonly T[]): T[] {
  return events.map((event) => {
    if (!event.predecessorEventKeys.includes(event.eventKey)) return event;
    return {
      ...event,
      predecessorEventKeys: event.predecessorEventKeys.filter((key) => key !== event.eventKey),
    } as T;
  });
}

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
    eventKey: mainAgentStorylineEventSchema.shape.eventKey.describe(
      '必须从 storyline.get_context 返回的 revisionTargets 原样复制；不得根据标题、集号或用户描述自拟。',
    ),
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
  #context: SeriesCreativeDocumentContext | null = null;

  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
    private readonly creativeDocuments: ProjectCreativeDocumentToolService,
  ) {}

  public async getDesign(): Promise<MainAgentStorylineDesignSnapshot | null> {
    return combineStorylineDocuments((await this.readContext()).storylines);
  }

  public async readContext(): Promise<SeriesCreativeDocumentContext> {
    this.#context ??= await this.creativeDocuments.readSeriesContext();
    return this.#context;
  }

  public async listDesign() {
    const current = await this.getDesign();
    return {
      contractVersion: 2,
      storylineDesign: current,
    };
  }

  public async saveDesign(input: z.infer<typeof storylineSaveDesignArgumentsSchema>) {
    const current = await this.getDesign();
    const batchContent = mainAgentStorylineDesignContentSchema.parse({
      events: input.episodes.flatMap((episode) =>
        normalizeStorylineEpisodeEndHooks(normalizeStorylineSelfPredecessors(episode.events)).map(
          (event, eventIndex) => ({
            ...event,
            episodeNumber: episode.episodeNumber,
            sequenceInEpisode: eventIndex + 1,
          }),
        ),
      ),
      summary: input.summary,
    });
    const episodeNumbers = input.episodes
      .map((episode) => episode.episodeNumber)
      .toSorted((left, right) => left - right);
    const context = await this.readContext();
    const targetEpisodeCount =
      context.project.structure.kind === 'series'
        ? context.project.structure.targetEpisodeCount
        : 1;
    const replacesAll =
      episodeNumbers.length === targetEpisodeCount &&
      episodeNumbers.every((episodeNumber, index) => episodeNumber === index + 1);
    const replaysLatestBatch =
      current !== null &&
      isLatestStorylineBatchReplay(current.content, batchContent, episodeNumbers);
    if (
      current !== null &&
      !replacesAll &&
      !replaysLatestBatch &&
      current.content.events.some((event) => episodeNumbers.includes(event.episodeNumber))
    ) {
      throw new ProjectAgentToolError(
        'STORYLINE_EPISODE_ALREADY_EXISTS',
        '本批包含已存在的分集；局部修改请使用事件修订。',
      );
    }
    const content = mainAgentStorylineDesignContentSchema.parse({
      events:
        replacesAll || replaysLatestBatch
          ? batchContent.events
          : [...(current?.content.events ?? []), ...batchContent.events],
      summary: current?.content.summary ?? batchContent.summary,
    });
    const committedContent = replaysLatestBatch ? current.content : content;
    return this.#commit(
      committedContent,
      input.changeKey,
      input.instruction,
      episodeNumbers,
      replacesAll ? 'replace_all' : 'append',
      replaysLatestBatch,
    );
  }

  public async reviseDesign(input: z.infer<typeof storylineReviseDesignArgumentsSchema>) {
    const current = await this.getDesign();
    if (current === null) {
      throw new ProjectAgentToolError(
        'STORYLINE_DESIGN_REQUIRED',
        '当前项目还没有正式故事线，请先展开至少一集。',
      );
    }
    const episodeNumbers = [
      ...new Set(
        input.events.map((revision) => {
          const event = current.content.events.find(
            (candidate) => candidate.eventKey === revision.eventKey,
          );
          if (event === undefined) {
            throw storylineEventNotFoundError(current.content, revision.eventKey);
          }
          return event.episodeNumber;
        }),
      ),
    ];
    return this.#commit(
      mergeStorylineDesignContent(current.content, input),
      input.changeKey,
      input.instruction,
      episodeNumbers,
      'revise',
    );
  }

  async #commit(
    content: MainAgentStorylineDesignContent,
    changeKey: string,
    instruction: string,
    episodeNumbers: readonly number[],
    mode: 'append' | 'replace_all' | 'revise',
    replaysAppend = false,
  ) {
    const projectId = this.#requireProject();
    const context = await this.readContext();
    const episodeCount =
      context.project.structure.kind === 'series'
        ? context.project.structure.targetEpisodeCount
        : 1;
    const currentByEpisode = new Map(
      context.storylines.map((document) => [
        document.current.content.episodeNumber,
        document.current.versionId,
      ]),
    );
    const response = creativeDocumentWriteStorylineResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteStorylineRequest(randomUUID(), {
          changeSummary: instruction.slice(0, 1_000),
          content,
          episodeNumbers: [...episodeNumbers],
          expectedEpisodes: episodeNumbers.map((episodeNumber) => ({
            episodeNumber,
            versionId: replaysAppend ? null : (currentByEpisode.get(episodeNumber) ?? null),
          })),
          idempotencyKey: stableUuid(`${projectId}:episode-storyline:${changeKey}`),
          modelId: this.modelSelection.modelId,
          mode,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'episode-storyline',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    const updatedByEpisode = new Map(
      context.storylines.map((document) => [document.current.content.episodeNumber, document]),
    );
    response.result.episodes.forEach(({ document }) => {
      updatedByEpisode.set(document.current.content.episodeNumber, document);
    });
    const updatedStorylines = [...updatedByEpisode.values()];
    this.#context = { ...context, storylines: updatedStorylines };
    return {
      contractVersion: 2,
      message: '正式故事线、事件因果链和信息边界已经保存。',
      affectedEpisodeNumbers: response.result.affectedEpisodeNumbers,
      committedAt: response.result.episodes[0]?.document.updatedAt,
      completionLevel: 'formal_storyline',
      coverage: {
        completedEpisodeCount: updatedStorylines.length,
        nextEpisodeNumber:
          updatedStorylines.length >= episodeCount ? null : updatedStorylines.length + 1,
        targetEpisodeCount: episodeCount,
      },
      episodeCount,
      eventCount: content.events.length,
      skillName: 'episode-storyline',
      skillVersion: '1',
      versions: response.result.episodes.map(({ document }) => ({
        episodeNumber: document.current.content.episodeNumber,
        version: document.current.versionNumber,
      })),
    };
  }

  #requireProject(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.projectId;
  }
}

function isLatestStorylineBatchReplay(
  current: MainAgentStorylineDesignContent,
  batch: MainAgentStorylineDesignContent,
  episodeNumbers: readonly number[],
): boolean {
  const currentEpisodeNumbers = [
    ...new Set(current.events.map((event) => event.episodeNumber)),
  ].toSorted((left, right) => left - right);
  if (
    episodeNumbers.length === 0 ||
    episodeNumbers.at(-1) !== currentEpisodeNumbers.at(-1) ||
    !episodeNumbers.every((episodeNumber) => currentEpisodeNumbers.includes(episodeNumber))
  ) {
    return false;
  }
  return episodeNumbers.every((episodeNumber) => {
    const currentEvents = current.events.filter((event) => event.episodeNumber === episodeNumber);
    const batchEvents = batch.events.filter((event) => event.episodeNumber === episodeNumber);
    return JSON.stringify(currentEvents) === JSON.stringify(batchEvents);
  });
}

export function combineStorylineDocuments(
  documents: readonly EpisodeStorylineCreativeDocument[],
): MainAgentStorylineDesignSnapshot | null {
  if (documents.length === 0) return null;
  const ordered = documents.toSorted(
    (left, right) => left.current.content.episodeNumber - right.current.content.episodeNumber,
  );
  return {
    committedAt: ordered.reduce(
      (latest, document) => (document.updatedAt > latest ? document.updatedAt : latest),
      ordered[0]?.updatedAt ?? new Date(0).toISOString(),
    ),
    content: mainAgentStorylineDesignContentSchema.parse({
      events: ordered.flatMap((document) => document.current.content.events),
      summary: ordered[0]?.current.content.summary,
    }),
    eventBindings: [],
    version: Math.max(...ordered.map((document) => document.current.versionNumber)),
  };
}

export function mergeStorylineDesignContent(
  current: MainAgentStorylineDesignContent,
  input: z.infer<typeof storylineReviseDesignArgumentsSchema>,
): MainAgentStorylineDesignContent {
  const revisions = new Map(input.events.map((event) => [event.eventKey, event.updates]));
  for (const eventKey of revisions.keys()) {
    if (!current.events.some((event) => event.eventKey === eventKey)) {
      throw storylineEventNotFoundError(current, eventKey);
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

export function createStorylineContextView(
  current: MainAgentStorylineDesignSnapshot | null,
  focusEpisodeNumbers: readonly number[] | undefined,
) {
  if (current === null) {
    return {
      revisionTargets: [],
      storylineDesign: null,
      storylineCoverage: { completedEpisodeCount: 0, lastCompletedEpisodeNumber: null },
    };
  }
  const completedEpisodeNumbers = [
    ...new Set(current.content.events.map((event) => event.episodeNumber)),
  ].toSorted((left, right) => left - right);
  if (focusEpisodeNumbers === undefined) {
    return {
      revisionTargets: [],
      storylineDesign: current,
      storylineCoverage: {
        completedEpisodeCount: completedEpisodeNumbers.length,
        lastCompletedEpisodeNumber: completedEpisodeNumbers.at(-1) ?? null,
      },
    };
  }
  const requested = [...new Set(focusEpisodeNumbers)].toSorted((left, right) => left - right);
  const visibleEpisodes = new Set(
    requested.flatMap((episodeNumber) => [episodeNumber - 1, episodeNumber, episodeNumber + 1]),
  );
  const focusedEvents = current.content.events.filter((event) =>
    visibleEpisodes.has(event.episodeNumber),
  );
  return {
    revisionTargets: requested.map((episodeNumber) => ({
      episodeNumber,
      events: current.content.events
        .filter((event) => event.episodeNumber === episodeNumber)
        .map((event) => ({
          current: event,
          eventKey: event.eventKey,
          sequenceInEpisode: event.sequenceInEpisode,
          title: event.title,
        })),
    })),
    storylineDesign: {
      ...current,
      content: { ...current.content, events: focusedEvents },
    },
    storylineCoverage: {
      completedEpisodeCount: completedEpisodeNumbers.length,
      lastCompletedEpisodeNumber: completedEpisodeNumbers.at(-1) ?? null,
    },
  };
}

function storylineEventNotFoundError(
  current: MainAgentStorylineDesignContent,
  missingEventKey: string,
) {
  const inferredEpisodeNumber = inferEpisodeNumberFromEventKey(missingEventKey);
  const candidates =
    inferredEpisodeNumber === null
      ? []
      : current.events.filter((event) => event.episodeNumber === inferredEpisodeNumber);
  const correction =
    inferredEpisodeNumber === null || candidates.length === 0
      ? '请从 storyline.get_context 返回的 revisionTargets 原样复制 eventKey，不能自拟。'
      : `第${String(inferredEpisodeNumber)}集可修订的真实 eventKey 只有：${candidates.map((event) => event.eventKey).join('、')}。请原样复制，不能自拟。`;
  return new ProjectAgentToolError(
    'STORYLINE_EVENT_NOT_FOUND',
    `当前正式故事线中不存在事件 ${missingEventKey}。${correction}`,
  );
}

function inferEpisodeNumberFromEventKey(eventKey: string): number | null {
  const match = /(?:^|[^a-z0-9])ep0*(\d{1,4})(?:[^0-9]|$)/iu.exec(eventKey);
  if (match?.[1] === undefined) return null;
  const episodeNumber = Number(match[1]);
  return Number.isInteger(episodeNumber) && episodeNumber > 0 ? episodeNumber : null;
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
