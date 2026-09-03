import { createHash, randomUUID } from 'node:crypto';

import {
  completeStoryDocumentSchema,
  completeStoryEpisodeSchema,
  createNarrativeCommitMainAgentStoryCoreRequest,
  mainAgentStoryDesignContentSchema,
  narrativeCommitMainAgentStoryCoreResponseSchema,
  type MainAgentStoryDesignContent,
  type NarrativeOverview,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const storyChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

const storyToolSetupPayoffSchema =
  completeStoryDocumentSchema.shape.causalSpine.shape.setupPayoffs.element
    .extend({
      introducedInEpisode:
        completeStoryDocumentSchema.shape.causalSpine.shape.setupPayoffs.element.shape.introducedInEpisode.optional(),
      payoffEpisode:
        completeStoryDocumentSchema.shape.causalSpine.shape.setupPayoffs.element.shape.payoffEpisode.optional(),
    })
    .strict();
const storyToolCompleteStorySchema = z
  .object({
    ...completeStoryDocumentSchema.shape,
    causalSpine: completeStoryDocumentSchema.shape.causalSpine
      .extend({
        setupPayoffs: z.array(storyToolSetupPayoffSchema).min(1).max(24),
      })
      .strict(),
    episodes: z
      .array(
        completeStoryEpisodeSchema
          .extend({
            episodeNumber: completeStoryEpisodeSchema.shape.episodeNumber.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(1_000),
  })
  .strict();

export const storySaveDesignArgumentsSchema = mainAgentStoryDesignContentSchema
  .extend({
    changeKey: storyChangeKeySchema,
    completeStory: storyToolCompleteStorySchema,
    instruction: z.string().trim().min(1).max(4_000),
  })
  .strict();

const storyCoreUpdatesSchema = mainAgentStoryDesignContentSchema.shape.storyCore
  .partial()
  .extend({
    centralConflict: mainAgentStoryDesignContentSchema.shape.storyCore.shape.centralConflict
      .partial()
      .optional(),
    emotionalPromise: mainAgentStoryDesignContentSchema.shape.storyCore.shape.emotionalPromise
      .partial()
      .optional(),
    protagonistDrive: mainAgentStoryDesignContentSchema.shape.storyCore.shape.protagonistDrive
      .partial()
      .optional(),
    stakes: mainAgentStoryDesignContentSchema.shape.storyCore.shape.stakes.partial().optional(),
    storyEngine: mainAgentStoryDesignContentSchema.shape.storyCore.shape.storyEngine
      .partial()
      .optional(),
    thematicArgument: mainAgentStoryDesignContentSchema.shape.storyCore.shape.thematicArgument
      .partial()
      .optional(),
  })
  .strict();
const storyEpisodeUpdatesSchema = completeStoryEpisodeSchema
  .omit({ episodeNumber: true })
  .partial()
  .strict();
const storyEpisodeRevisionSchema = z
  .object({
    episodeNumber: completeStoryEpisodeSchema.shape.episodeNumber,
    updates: storyEpisodeUpdatesSchema,
  })
  .strict()
  .refine((value) => Object.keys(value.updates).length > 0, '分集修改不能为空。');
const completeStoryUpdatesSchema = z
  .object({
    causalSpine: z
      .object({
        causalChain: completeStoryDocumentSchema.shape.causalSpine.shape.causalChain.optional(),
        setupPayoffs: completeStoryDocumentSchema.shape.causalSpine.shape.setupPayoffs.optional(),
        storyTruth: completeStoryDocumentSchema.shape.causalSpine.shape.storyTruth.optional(),
      })
      .strict()
      .optional(),
    ending: completeStoryDocumentSchema.shape.ending.partial().strict().optional(),
    episodes: z.array(storyEpisodeRevisionSchema).max(1_000).default([]),
    seasons: completeStoryDocumentSchema.shape.seasons,
    synopsis: completeStoryDocumentSchema.shape.synopsis.optional(),
  })
  .strict();
const storyRevisionUpdatesSchema = z
  .object({
    completeStory: completeStoryUpdatesSchema.optional(),
    logline: mainAgentStoryDesignContentSchema.shape.logline.optional(),
    rationale: mainAgentStoryDesignContentSchema.shape.rationale.optional(),
    storyCore: storyCoreUpdatesSchema.optional(),
    themeDirection: mainAgentStoryDesignContentSchema.shape.themeDirection.optional(),
    title: mainAgentStoryDesignContentSchema.shape.title.optional(),
  })
  .strict();

export const storyReviseDesignArgumentsSchema = z
  .object({
    changeKey: storyChangeKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    updates: storyRevisionUpdatesSchema,
  })
  .strict()
  .refine((value) => Object.keys(value.updates).length > 0, '请至少修改一项故事内容。')
  .superRefine((value, context) => {
    const seen = new Set<number>();
    for (const [index, episode] of (value.updates.completeStory?.episodes ?? []).entries()) {
      if (seen.has(episode.episodeNumber)) {
        context.addIssue({
          code: 'custom',
          message: `第 ${String(episode.episodeNumber)} 集修改重复。`,
          path: ['updates', 'completeStory', 'episodes', index],
        });
      }
      seen.add(episode.episodeNumber);
    }
  });

export class ProjectMainAgentStoryToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
    private readonly loadCurrentDesign: () => Promise<
      NarrativeOverview['currentStoryDesign'] | null
    >,
  ) {}

  public async saveDesign(input: z.infer<typeof storySaveDesignArgumentsSchema>) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const { changeKey, instruction, ...contentInput } = input;
    const content = normalizeStoryDesignContent(contentInput);
    return this.#commit(content, changeKey, instruction);
  }

  public async reviseDesign(input: z.infer<typeof storyReviseDesignArgumentsSchema>) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const current = await this.loadCurrentDesign();
    if (
      current === null ||
      current.completeStory === null ||
      current.storyCore === null ||
      current.themeDirection === null
    ) {
      throw new ProjectAgentToolError(
        'STORY_DESIGN_REQUIRED',
        '当前项目还没有完整故事设计，请先创建故事。',
      );
    }
    const content = mergeStoryDesignContent(
      {
        ...current,
        completeStory: current.completeStory,
        storyCore: current.storyCore,
        themeDirection: current.themeDirection,
      },
      input,
    );
    return this.#commit(content, input.changeKey, input.instruction);
  }

  async #commit(content: MainAgentStoryDesignContent, changeKey: string, instruction: string) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const response = narrativeCommitMainAgentStoryCoreResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCommitMainAgentStoryCoreRequest(randomUUID(), {
          content,
          idempotencyKey: stableUuid(`${this.projectId}:story-design:${changeKey}`),
          instruction,
          modelId: this.modelSelection.modelId,
          projectId: this.projectId,
          providerId: this.modelSelection.provider,
          skillName: 'story-design',
          skillVersion: '2',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 2,
      message: '完整故事设计已经保存。',
      ...response.result,
    };
  }
}

export function mergeStoryDesignContent(
  current: NarrativeOverview['currentStoryDesign'] & {
    readonly completeStory: NonNullable<NarrativeOverview['currentStoryDesign']['completeStory']>;
    readonly storyCore: NonNullable<NarrativeOverview['currentStoryDesign']['storyCore']>;
    readonly themeDirection: string;
  },
  input: z.infer<typeof storyReviseDesignArgumentsSchema>,
): MainAgentStoryDesignContent {
  const updates = input.updates;
  const storyUpdates = updates.completeStory;
  const episodeUpdates = new Map(
    (storyUpdates?.episodes ?? []).map((episode) => [episode.episodeNumber, episode.updates]),
  );
  for (const episodeNumber of episodeUpdates.keys()) {
    if (
      !current.completeStory.episodes.some((episode) => episode.episodeNumber === episodeNumber)
    ) {
      throw new ProjectAgentToolError(
        'STORY_EPISODE_NOT_FOUND',
        `当前故事中不存在第 ${String(episodeNumber)} 集。`,
      );
    }
  }
  return mainAgentStoryDesignContentSchema.parse({
    completeStory: {
      ...current.completeStory,
      ...(storyUpdates?.synopsis === undefined ? {} : { synopsis: storyUpdates.synopsis }),
      causalSpine: {
        ...current.completeStory.causalSpine,
        ...(storyUpdates?.causalSpine ?? {}),
      },
      ending: {
        ...current.completeStory.ending,
        ...(storyUpdates?.ending ?? {}),
      },
      episodes: current.completeStory.episodes.map((episode) => ({
        ...episode,
        ...(episodeUpdates.get(episode.episodeNumber) ?? {}),
      })),
      ...(storyUpdates?.seasons === undefined ? {} : { seasons: storyUpdates.seasons }),
    },
    decisionProposals: [],
    logline: updates.logline ?? current.logline,
    openQuestions: [],
    rationale: updates.rationale ?? input.instruction,
    storyCore: mergeStoryCore(current.storyCore, updates.storyCore),
    themeDirection: updates.themeDirection ?? current.themeDirection,
    title: updates.title ?? current.title,
  });
}

function mergeStoryCore(
  current: NonNullable<NarrativeOverview['currentStoryDesign']['storyCore']>,
  updates: z.infer<typeof storyCoreUpdatesSchema> | undefined,
) {
  if (updates === undefined) return current;
  return {
    ...current,
    ...updates,
    centralConflict: { ...current.centralConflict, ...updates.centralConflict },
    emotionalPromise: { ...current.emotionalPromise, ...updates.emotionalPromise },
    protagonistDrive: { ...current.protagonistDrive, ...updates.protagonistDrive },
    stakes: { ...current.stakes, ...updates.stakes },
    storyEngine: { ...current.storyEngine, ...updates.storyEngine },
    thematicArgument: { ...current.thematicArgument, ...updates.thematicArgument },
  };
}

function normalizeStoryDesignContent(
  input: Omit<z.infer<typeof storySaveDesignArgumentsSchema>, 'changeKey' | 'instruction'>,
): MainAgentStoryDesignContent {
  const episodeCount = input.completeStory.episodes.length;
  return mainAgentStoryDesignContentSchema.parse({
    ...input,
    completeStory: {
      ...input.completeStory,
      causalSpine: {
        ...input.completeStory.causalSpine,
        setupPayoffs: input.completeStory.causalSpine.setupPayoffs.map((item) => ({
          ...item,
          introducedInEpisode: item.introducedInEpisode ?? 1,
          payoffEpisode: item.payoffEpisode ?? episodeCount,
        })),
      },
      episodes: input.completeStory.episodes.map((episode, index) => ({
        ...episode,
        episodeNumber: index + 1,
      })),
    },
  });
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
