import { createHash, randomUUID } from 'node:crypto';

import {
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
    characters: z.array(characterToolDesignItemSchema).min(2).max(12),
    instruction: z.string().trim().min(1).max(4_000),
  })
  .strict();

const characterDesignUpdatesSchema = mainAgentCharacterDesignContentSchema.shape.characters.element
  .omit({ characterKey: true, episodeStates: true })
  .partial()
  .strict();
const characterEpisodeStateUpdatesSchema = mainAgentCharacterEpisodeStateSchema
  .partial()
  .extend({ episodeNumber: mainAgentCharacterEpisodeStateSchema.shape.episodeNumber })
  .strict();
const characterRevisionSchema = z
  .object({
    characterKey: characterChangeKeySchema,
    episodeStates: z.array(characterEpisodeStateUpdatesSchema).max(1_000).default([]),
    updates: characterDesignUpdatesSchema.default({}),
  })
  .strict()
  .refine(
    (value) => value.episodeStates.length > 0 || Object.keys(value.updates).length > 0,
    '人物修改不能为空。',
  );
const relationshipUpdatesSchema = mainAgentCharacterDesignContentSchema.shape.relationships.element
  .omit({ changes: true, relationshipKey: true })
  .partial()
  .strict();
const relationshipRevisionSchema = z
  .object({
    changes:
      mainAgentCharacterDesignContentSchema.shape.relationships.element.shape.changes.optional(),
    relationshipKey: characterChangeKeySchema,
    updates: relationshipUpdatesSchema.default({}),
  })
  .strict()
  .refine(
    (value) => value.changes !== undefined || Object.keys(value.updates).length > 0,
    '关系修改不能为空。',
  );

export const characterReviseDesignArgumentsSchema = z
  .object({
    changeKey: characterChangeKeySchema,
    characters: z.array(characterRevisionSchema).max(12).default([]),
    instruction: z.string().trim().min(1).max(4_000),
    relationships: z.array(relationshipRevisionSchema).max(48).default([]),
    summary: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.characters.length > 0 || value.relationships.length > 0 || value.summary !== undefined,
    '请至少修改一项人物或关系内容。',
  )
  .superRefine((value, context) => {
    addDuplicateKeyIssues(
      value.characters.map((character) => character.characterKey),
      'characters',
      context,
    );
    addDuplicateKeyIssues(
      value.relationships.map((relationship) => relationship.relationshipKey),
      'relationships',
      context,
    );
    value.characters.forEach((character, characterIndex) => {
      addDuplicateKeyIssues(
        character.episodeStates.map((state) => state.episodeNumber),
        ['characters', characterIndex, 'episodeStates'],
        context,
      );
    });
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
  const characterRevisions = new Map(input.characters.map((item) => [item.characterKey, item]));
  for (const key of characterRevisions.keys()) {
    if (!current.characters.some((character) => character.characterKey === key)) {
      throw new ProjectAgentToolError('CHARACTER_NOT_FOUND', `当前人物设计中不存在人物 ${key}。`);
    }
  }
  const relationshipRevisions = new Map(
    input.relationships.map((item) => [item.relationshipKey, item]),
  );
  for (const key of relationshipRevisions.keys()) {
    if (!current.relationships.some((relationship) => relationship.relationshipKey === key)) {
      throw new ProjectAgentToolError(
        'RELATIONSHIP_NOT_FOUND',
        `当前关系图谱中不存在关系 ${key}。`,
      );
    }
  }

  return mainAgentCharacterDesignContentSchema.parse({
    characters: current.characters.map((character) => {
      const revision = characterRevisions.get(character.characterKey);
      if (revision === undefined) return character;
      const states = new Map(
        revision.episodeStates.map((state) => [state.episodeNumber, state] as const),
      );
      for (const episodeNumber of states.keys()) {
        if (!character.episodeStates.some((state) => state.episodeNumber === episodeNumber)) {
          throw new ProjectAgentToolError(
            'CHARACTER_EPISODE_NOT_FOUND',
            `人物 ${character.characterKey} 没有第 ${String(episodeNumber)} 集状态。`,
          );
        }
      }
      return {
        ...character,
        ...revision.updates,
        episodeStates: character.episodeStates.map((state) => ({
          ...state,
          ...states.get(state.episodeNumber),
        })),
      };
    }),
    relationships: current.relationships.map((relationship) => {
      const revision = relationshipRevisions.get(relationship.relationshipKey);
      return revision === undefined
        ? relationship
        : {
            ...relationship,
            ...revision.updates,
            changes: revision.changes ?? relationship.changes,
          };
    }),
    summary: input.summary ?? current.summary,
  });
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

function addDuplicateKeyIssues(
  keys: readonly (number | string)[],
  path: number | string | readonly (number | string)[],
  context: z.RefinementCtx,
): void {
  const seen = new Set<number | string>();
  for (const [index, key] of keys.entries()) {
    if (seen.has(key)) {
      context.addIssue({
        code: 'custom',
        message: `修改项 ${String(key)} 重复。`,
        path: [...(Array.isArray(path) ? path : [path]), index],
      });
    }
    seen.add(key);
  }
}
