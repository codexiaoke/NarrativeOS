import { createHash, randomUUID } from 'node:crypto';

import {
  MAX_CHARACTER_DESIGN_COUNT,
  MAX_CHARACTER_RELATIONSHIP_COUNT,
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

const characterDesignUpdatesSchema = mainAgentCharacterDesignContentSchema.shape.characters.element
  .omit({ characterKey: true, episodeStates: true })
  .partial()
  .strict();
const characterEpisodeStateUpdatesSchema = mainAgentCharacterEpisodeStateSchema
  .omit({ episodeNumber: true })
  .partial()
  .strict();
const characterRevisionSchema = z
  .object({
    characterKey: characterChangeKeySchema,
    updates: characterDesignUpdatesSchema.default({}),
  })
  .strict();
const characterEpisodeStateRevisionSchema = z
  .object({
    characterKey: characterChangeKeySchema,
    episodeNumber: mainAgentCharacterEpisodeStateSchema.shape.episodeNumber,
    updates: characterEpisodeStateUpdatesSchema,
  })
  .strict()
  .refine((value) => Object.keys(value.updates).length > 0, '分集状态修改不能为空。');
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
  )
  .superRefine((value, context) => {
    if (value.changes === undefined) return;
    addDuplicateKeyIssues(
      value.changes.map((change) => `episode:${String(change.episodeNumber)}`),
      'changes',
      context,
    );
  });

export const characterReviseDesignArgumentsSchema = z
  .object({
    addedCharacters: z
      .array(mainAgentCharacterDesignContentSchema.shape.characters.element)
      .max(MAX_CHARACTER_DESIGN_COUNT)
      .default([])
      .describe(
        '仅提交新增人物的完整档案，不能重复现有人物。功能性人物用 supporting；必填字符串不得为空，按其实际职责填写简短内容。',
      ),
    addedRelationships: z
      .array(mainAgentCharacterDesignContentSchema.shape.relationships.element)
      .max(MAX_CHARACTER_RELATIONSHIP_COUNT)
      .default([])
      .describe(
        '仅提交新增关系。每个新增人物（包括功能性 NPC）都必须出现在关系端点中，不得孤立；端点可为现有人物或本次新增人物。不能重复已有关系键；同龄朋友不是 sibling，除非确实为兄弟姐妹。',
      ),
    changeKey: characterChangeKeySchema,
    characters: z
      .array(characterRevisionSchema)
      .max(MAX_CHARACTER_DESIGN_COUNT)
      .default([])
      .transform((items) => items.filter((item) => Object.keys(item.updates).length > 0))
      .describe('只修改人物档案字段。必须是数组；逐集状态不放在这里，也不要提交空 updates 占位。'),
    episodeStates: z
      .array(characterEpisodeStateRevisionSchema)
      .max(1_000)
      .default([])
      .describe('只修改某人物某一集的认知、资源、关系或行动状态。必须是数组。'),
    instruction: z.string().trim().min(1).max(4_000),
    relationships: z
      .array(relationshipRevisionSchema)
      .max(MAX_CHARACTER_RELATIONSHIP_COUNT)
      .default([])
      .describe('只修改已存在的人物关系。必须是数组。'),
    summary: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.addedCharacters.length > 0 ||
      value.addedRelationships.length > 0 ||
      value.characters.length > 0 ||
      value.episodeStates.length > 0 ||
      value.relationships.length > 0 ||
      value.summary !== undefined,
    '请至少修改一项人物或关系内容。',
  )
  .superRefine((value, context) => {
    addDuplicateKeyIssues(
      value.addedCharacters.map((character) => character.characterKey),
      'addedCharacters',
      context,
    );
    addDuplicateKeyIssues(
      value.addedRelationships.map((relationship) => relationship.relationshipKey),
      'addedRelationships',
      context,
    );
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
    addDuplicateKeyIssues(
      value.episodeStates.map(
        (state) => `${state.characterKey}:episode:${String(state.episodeNumber)}`,
      ),
      'episodeStates',
      context,
    );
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
  for (const character of input.addedCharacters) {
    if (
      current.characters.some(
        (item) => item.characterKey === character.characterKey || item.name === character.name,
      )
    ) {
      throw new ProjectAgentToolError(
        'CHARACTER_ALREADY_EXISTS',
        `人物 ${character.name} 已存在，请修改而不是重复添加。`,
      );
    }
  }
  for (const relationship of input.addedRelationships) {
    if (
      current.relationships.some((item) => item.relationshipKey === relationship.relationshipKey)
    ) {
      throw new ProjectAgentToolError(
        'RELATIONSHIP_ALREADY_EXISTS',
        `关系 ${relationship.relationshipKey} 已存在，请修改而不是重复添加。`,
      );
    }
  }
  const characterRevisions = new Map(input.characters.map((item) => [item.characterKey, item]));
  const episodeStateRevisions = new Map<
    string,
    Map<number, (typeof input.episodeStates)[number]>
  >();
  for (const state of input.episodeStates) {
    const states = episodeStateRevisions.get(state.characterKey) ?? new Map();
    states.set(state.episodeNumber, state);
    episodeStateRevisions.set(state.characterKey, states);
  }
  for (const key of new Set([...characterRevisions.keys(), ...episodeStateRevisions.keys()])) {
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
    characters: [
      ...current.characters.map((character) => {
        const revision = characterRevisions.get(character.characterKey);
        const states = episodeStateRevisions.get(character.characterKey) ?? new Map();
        if (revision === undefined && states.size === 0) return character;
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
          ...(revision?.updates ?? {}),
          episodeStates: character.episodeStates.map((state) => ({
            ...state,
            ...(states.get(state.episodeNumber)?.updates ?? {}),
          })),
        };
      }),
      ...input.addedCharacters,
    ],
    relationships: [
      ...current.relationships.map((relationship) => {
        const revision = relationshipRevisions.get(relationship.relationshipKey);
        if (revision === undefined) return relationship;
        const changeRevisions = new Map(
          (revision.changes ?? []).map((change) => [change.episodeNumber, change]),
        );
        return {
          ...relationship,
          ...revision.updates,
          changes: [
            ...relationship.changes.filter((change) => !changeRevisions.has(change.episodeNumber)),
            ...changeRevisions.values(),
          ].sort((left, right) => left.episodeNumber - right.episodeNumber),
        };
      }),
      ...input.addedRelationships,
    ],
    summary: input.summary ?? current.summary,
  });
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
