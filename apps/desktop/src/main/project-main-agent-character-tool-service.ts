import { createHash, randomUUID } from 'node:crypto';

import {
  MAX_CHARACTER_DESIGN_COUNT,
  CharacterDesignRevisionError,
  characterRevisionIntentSchema,
  mergeCharacterDesignRevision,
  createNarrativeCommitMainAgentCharacterDesignRequest,
  mainAgentCharacterDesignContentSchema,
  mainAgentCharacterEpisodeStateSchema,
  narrativeCommitMainAgentCharacterDesignResponseSchema,
  type MainAgentCharacterDesignContent,
  type MainAgentCharacterDesignSnapshot,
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
    characters: z.array(characterToolDesignItemSchema).min(2).max(MAX_CHARACTER_DESIGN_COUNT),
    instruction: z.string().trim().min(1).max(4_000),
  })
  .strict();

export const characterReviseDesignArgumentsSchema = characterRevisionIntentSchema.safeExtend({
  changeKey: characterChangeKeySchema,
  instruction: z.string().trim().min(1).max(4_000),
});

export class ProjectMainAgentCharacterToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
    private readonly loadCurrentDesign: () => Promise<MainAgentCharacterDesignSnapshot | null>,
  ) {}

  public async saveDesign(input: z.infer<typeof characterSaveDesignArgumentsSchema>) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const { changeKey, instruction, ...contentInput } = input;
    const content = normalizeCharacterDesignContent(contentInput);
    return this.#commit(content, changeKey, instruction);
  }

  public async reviseDesign(input: z.infer<typeof characterReviseDesignArgumentsSchema>) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    const current = await this.loadCurrentDesign();
    if (current === null) {
      throw new ProjectAgentToolError(
        'CHARACTER_DESIGN_REQUIRED',
        '当前项目还没有完整人物设计，请先创建人物。',
      );
    }
    const content = mergeCharacterDesignContent(current.content, input);
    return this.#commit(content, input.changeKey, input.instruction);
  }

  async #commit(content: MainAgentCharacterDesignContent, changeKey: string, instruction: string) {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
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

export function mergeCharacterDesignContent(
  current: MainAgentCharacterDesignContent,
  input: z.infer<typeof characterReviseDesignArgumentsSchema>,
): MainAgentCharacterDesignContent {
  try {
    return mergeCharacterDesignRevision(current, input);
  } catch (error) {
    if (error instanceof CharacterDesignRevisionError)
      throw new ProjectAgentToolError(error.code, error.message);
    throw error;
  }
}

export function normalizeCharacterDesignContent(
  input: Omit<z.infer<typeof characterSaveDesignArgumentsSchema>, 'changeKey' | 'instruction'>,
): MainAgentCharacterDesignContent {
  return mainAgentCharacterDesignContentSchema.parse({
    ...input,
    characters: input.characters.map((character) => ({
      ...character,
      episodeStates: character.episodeStates.map((state, index) => ({
        ...state,
        episodeNumber: state.episodeNumber ?? index + 1,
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
