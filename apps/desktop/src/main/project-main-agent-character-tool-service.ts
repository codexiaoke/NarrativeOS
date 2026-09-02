import { createHash, randomUUID } from 'node:crypto';

import {
  createNarrativeCommitMainAgentCharacterDesignRequest,
  mainAgentCharacterDesignContentSchema,
  mainAgentCharacterEpisodeStateSchema,
  narrativeCommitMainAgentCharacterDesignResponseSchema,
  type MainAgentCharacterDesignContent,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const characterChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

const characterToolEpisodeStateSchema = mainAgentCharacterEpisodeStateSchema
  .extend({
    episodeNumber: mainAgentCharacterEpisodeStateSchema.shape.episodeNumber.optional(),
  })
  .strict();
const characterToolDesignItemSchema = mainAgentCharacterDesignContentSchema.shape.characters.element
  .extend({
    episodeStates: z.array(characterToolEpisodeStateSchema).min(1).max(1_000),
  })
  .strict();

export const characterSaveDesignArgumentsSchema = mainAgentCharacterDesignContentSchema
  .extend({
    changeKey: characterChangeKeySchema,
    characters: z.array(characterToolDesignItemSchema).min(2).max(12),
    instruction: z.string().trim().min(1).max(4_000),
  })
  .strict();

export class ProjectMainAgentCharacterToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
  ) {}

  public async saveDesign(input: z.infer<typeof characterSaveDesignArgumentsSchema>) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const { changeKey, instruction, ...contentInput } = input;
    const content = normalizeCharacterDesignContent(contentInput);
    const response = narrativeCommitMainAgentCharacterDesignResponseSchema.parse(
      await this.kernel.request(
        createNarrativeCommitMainAgentCharacterDesignRequest(randomUUID(), {
          content,
          idempotencyKey: stableUuid(`${this.projectId}:character-design:${changeKey}`),
          instruction,
          modelId: this.modelSelection.modelId,
          projectId: this.projectId,
          providerId: this.modelSelection.provider,
          skillName: 'character-design',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: '完整人物设计和关系图谱已经保存。',
      ...response.result,
    };
  }
}

function normalizeCharacterDesignContent(
  input: Omit<z.infer<typeof characterSaveDesignArgumentsSchema>, 'changeKey' | 'instruction'>,
): MainAgentCharacterDesignContent {
  return mainAgentCharacterDesignContentSchema.parse({
    ...input,
    characters: input.characters.map((character) => ({
      ...character,
      episodeStates: character.episodeStates.map((state, index) => ({
        ...state,
        episodeNumber: index + 1,
      })),
    })),
  });
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
