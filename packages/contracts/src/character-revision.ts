import { z } from 'zod';
import {
  MAX_CHARACTER_DESIGN_COUNT,
  MAX_CHARACTER_RELATIONSHIP_COUNT,
  mainAgentCharacterDesignContentSchema,
  mainAgentCharacterEpisodeStateSchema,
  type MainAgentCharacterDesignContent,
} from './main-agent-character';

export class CharacterDesignRevisionError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CharacterDesignRevisionError';
  }
}

const characterChangeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

const characterDesignUpdatesSchema = mainAgentCharacterDesignContentSchema.shape.characters.element
  .omit({ characterKey: true, episodeStates: true })
  .extend({
    appearance:
      mainAgentCharacterDesignContentSchema.shape.characters.element.shape.appearance.partial(),
  })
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

export const characterRevisionIntentSchema = z
  .object({
    removedCharacterKeys: z
      .array(characterChangeKeySchema)
      .max(MAX_CHARACTER_DESIGN_COUNT)
      .default([]),
    removedRelationshipKeys: z
      .array(characterChangeKeySchema)
      .max(MAX_CHARACTER_RELATIONSHIP_COUNT)
      .default([]),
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
      value.removedCharacterKeys.length > 0 ||
      value.removedRelationshipKeys.length > 0 ||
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

export type CharacterRevisionIntent = z.infer<typeof characterRevisionIntentSchema>;

export function mergeCharacterDesignRevision(
  current: MainAgentCharacterDesignContent,
  input: CharacterRevisionIntent,
): MainAgentCharacterDesignContent {
  for (const key of input.removedCharacterKeys) {
    if (!current.characters.some((item) => item.characterKey === key))
      throw new CharacterDesignRevisionError(
        'CHARACTER_NOT_FOUND',
        `当前人物设计中不存在人物 ${key}。`,
      );
    if (
      input.characters.some((item) => item.characterKey === key) ||
      input.episodeStates.some((item) => item.characterKey === key) ||
      input.addedCharacters.some((item) => item.characterKey === key)
    )
      throw new CharacterDesignRevisionError(
        'CONFLICTING_CHARACTER_CHANGE',
        `不能同时删除和修改人物 ${key}。`,
      );
  }
  for (const key of input.removedRelationshipKeys) {
    if (!current.relationships.some((item) => item.relationshipKey === key))
      throw new CharacterDesignRevisionError(
        'RELATIONSHIP_NOT_FOUND',
        `当前关系图谱中不存在关系 ${key}。`,
      );
    if (
      input.relationships.some((item) => item.relationshipKey === key) ||
      input.addedRelationships.some((item) => item.relationshipKey === key)
    )
      throw new CharacterDesignRevisionError(
        'CONFLICTING_RELATIONSHIP_CHANGE',
        `不能同时删除和修改关系 ${key}。`,
      );
  }
  for (const character of input.addedCharacters) {
    if (
      current.characters.some(
        (item) => item.characterKey === character.characterKey || item.name === character.name,
      )
    ) {
      throw new CharacterDesignRevisionError(
        'CHARACTER_ALREADY_EXISTS',
        `人物 ${character.name} 已存在，请修改而不是重复添加。`,
      );
    }
  }
  for (const relationship of input.addedRelationships) {
    if (
      current.relationships.some((item) => item.relationshipKey === relationship.relationshipKey)
    ) {
      throw new CharacterDesignRevisionError(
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
      throw new CharacterDesignRevisionError(
        'CHARACTER_NOT_FOUND',
        `当前人物设计中不存在人物 ${key}。`,
      );
    }
  }
  const relationshipRevisions = new Map(
    input.relationships.map((item) => [item.relationshipKey, item]),
  );
  for (const key of relationshipRevisions.keys()) {
    if (!current.relationships.some((relationship) => relationship.relationshipKey === key)) {
      throw new CharacterDesignRevisionError(
        'RELATIONSHIP_NOT_FOUND',
        `当前关系图谱中不存在关系 ${key}。`,
      );
    }
  }

  const merged = mainAgentCharacterDesignContentSchema.safeParse({
    characters: [
      ...current.characters
        .filter((character) => !input.removedCharacterKeys.includes(character.characterKey))
        .map((character) => {
          const revision = characterRevisions.get(character.characterKey);
          const states = episodeStateRevisions.get(character.characterKey) ?? new Map();
          if (revision === undefined && states.size === 0) return character;
          for (const episodeNumber of states.keys()) {
            if (!character.episodeStates.some((state) => state.episodeNumber === episodeNumber)) {
              throw new CharacterDesignRevisionError(
                'CHARACTER_EPISODE_NOT_FOUND',
                `人物 ${character.characterKey} 没有第 ${String(episodeNumber)} 集状态。`,
              );
            }
          }
          return {
            ...character,
            ...(revision?.updates ?? {}),
            appearance: { ...character.appearance, ...revision?.updates.appearance },
            episodeStates: character.episodeStates.map((state) => ({
              ...state,
              ...(states.get(state.episodeNumber)?.updates ?? {}),
            })),
          };
        }),
      ...input.addedCharacters,
    ],
    relationships: [
      ...current.relationships
        .filter(
          (relationship) =>
            !input.removedRelationshipKeys.includes(relationship.relationshipKey) &&
            !input.removedCharacterKeys.includes(relationship.fromCharacterKey) &&
            !input.removedCharacterKeys.includes(relationship.toCharacterKey),
        )
        .map((relationship) => {
          const revision = relationshipRevisions.get(relationship.relationshipKey);
          if (revision === undefined) return relationship;
          const changeRevisions = new Map(
            (revision.changes ?? []).map((change) => [change.episodeNumber, change]),
          );
          return {
            ...relationship,
            ...revision.updates,
            changes: [
              ...relationship.changes.filter(
                (change) => !changeRevisions.has(change.episodeNumber),
              ),
              ...changeRevisions.values(),
            ].sort((left, right) => left.episodeNumber - right.episodeNumber),
          };
        }),
      ...input.addedRelationships,
    ],
    summary: input.summary ?? current.summary,
  });
  if (!merged.success)
    throw new CharacterDesignRevisionError(
      'INVALID_CHARACTER_DESIGN',
      merged.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
    );
  return merged.data;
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
