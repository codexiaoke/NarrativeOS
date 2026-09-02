import { createHash, randomUUID } from 'node:crypto';

import {
  completeStoryDocumentSchema,
  completeStoryEpisodeSchema,
  createNarrativeCommitMainAgentStoryCoreRequest,
  mainAgentStoryDesignContentSchema,
  narrativeCommitMainAgentStoryCoreResponseSchema,
  type MainAgentStoryDesignContent,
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
const storyToolCompleteStorySchema = completeStoryDocumentSchema
  .extend({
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

export class ProjectMainAgentStoryToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async saveDesign(input: z.infer<typeof storySaveDesignArgumentsSchema>) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const { changeKey, instruction, ...contentInput } = input;
    const content = normalizeStoryDesignContent(contentInput);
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
