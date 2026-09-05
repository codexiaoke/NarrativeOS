import {
  characterRevisionIntentSchema,
  mainAgentCharacterDesignContentSchema,
  mainAgentCharacterEpisodeStateSchema,
} from '@narrativeos/contracts';
import { z } from 'zod';

const character = mainAgentCharacterDesignContentSchema.shape.characters.element;
const relationship = mainAgentCharacterDesignContentSchema.shape.relationships.element;
const state = mainAgentCharacterEpisodeStateSchema;
const change = relationship.shape.changes.element;
const common = {
  changeKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9._-]*$/u)
    .describe('本次操作的稳定标识；修正同一次失败时沿用，不同操作使用不同标识。'),
  instruction: z.string().trim().min(1).max(4000).describe('本次创作修改的目的。'),
};
const profile = character.omit({ appearance: true, episodeStates: true });
const appearance = character.shape.appearance;
const relation = relationship.omit({ changes: true });

const fieldLabels: Record<string, string> = {
  aliases: '别名',
  arcDirection: '人物转变方向',
  blindSpot: '认知盲点',
  bottomLine: '行为底线',
  characterKey: '人物键，从现有上下文选取；新增时使用唯一英文短键',
  centralConflict: '人物核心冲突',
  description: '人物简介',
  desire: '人物欲望',
  externalGoal: '外在目标',
  fear: '恐惧',
  internalNeed: '内在需要',
  limitations: '人物限制',
  name: '人物姓名',
  personalityTraits: '性格特征',
  prohibitedBehaviors: '不可违背的行为约束',
  resources: '可用资源',
  role: '角色定位；功能性配角使用 supporting，师傅可使用 mentor',
  secrets: '秘密；没有时可为空列表',
  speechStyle: '说话方式',
  storyFunction: '人物在故事中承担的具体作用',
  everydayStyle: '日常穿着',
  hairAndMakeup: '发型与妆容',
  identityMarkers: '身份辨识特征',
  stablePhysicalTraits: '稳定外貌特征',
  action: '实际行动',
  consequence: '行动后果',
  episodeNumber: '全剧集号，使用正式故事中的集数',
  knownFacts: '当时已知事实',
  mistakenBeliefs: '当时的误判；没有时可为空列表',
  relationshipPosition: '当时的关系位置',
  resistance: '阻力或抵抗',
  trigger: '触发变化的事件',
  before: '变化前状态',
  after: '变化后状态',
  cause: '变化原因',
  coreTension: '核心张力',
  finalState: '最终状态',
  fromCharacterKey: '关系起点人物键',
  fromWants: '起点人物诉求',
  label: '关系名称',
  relationshipKey: '关系唯一英文短键',
  startState: '起始状态',
  toCharacterKey: '关系终点人物键',
  toWants: '终点人物诉求',
  type: '关系类型',
  withheldTruth: '双方隐瞒的事实；没有时可为空列表',
  summary: '人物设计总纲',
};
function fieldName(prefix: string, key: string): string {
  return key.startsWith(prefix) ? key : `${prefix}${key[0]!.toUpperCase()}${key.slice(1)}`;
}
function prefixed(prefix: string, shape: Record<string, z.ZodType>): Record<string, z.ZodType> {
  return Object.fromEntries(
    Object.entries(shape).map(([key, schema]) => [
      fieldName(prefix, key),
      schema.describe(
        `${prefix === 'episode' ? '人物在该集的状态' : prefix === 'relationship' ? '人物关系' : '关系变化'}：${fieldLabels[key] ?? key}。${schema.description ?? ''}`,
      ),
    ]),
  );
}
function pick(
  input: Record<string, unknown>,
  shape: Record<string, z.ZodType>,
  prefix = '',
): Record<string, unknown> {
  return Object.fromEntries(
    Object.keys(shape).flatMap((key) => {
      const field = fieldName(prefix, key);
      return input[field] === undefined ? [] : [[key, input[field]]];
    }),
  );
}

function tool(
  name: string,
  description: string,
  shape: Record<string, z.ZodType>,
  assemble: (input: Record<string, unknown>) => unknown,
) {
  const fields = Object.fromEntries(
    Object.entries(shape).map(([key, schema]) => [
      key,
      fieldLabels[key] === undefined
        ? schema
        : schema.describe(`${fieldLabels[key]}。${schema.description ?? ''}`),
    ]),
  );
  const schema = z.object({ ...fields, ...common }).strict();
  return {
    name,
    description: `${description} 所有参数均为明确的顶层字段或字符串列表；不要传对象、对象数组、JSON 字符串或点号路径。成功后可继续其他操作；同一操作失败时修正全部错误后最多重试一次。`,
    schema,
    assemble(input: unknown) {
      const parsed = schema.parse(input);
      return {
        changeKey: parsed.changeKey,
        changeSummary: parsed.instruction,
        changes: characterRevisionIntentSchema.parse(assemble(parsed)),
      };
    },
  };
}

export const FLAT_CHARACTER_TOOLS = [
  tool(
    'characters.add_character',
    '向已有正式人物设计新增一位完整人物，并同时保存首次分集状态和一条与现有人物的关系。characterKey 为新人物键；relationshipFromCharacterKey/relationshipToCharacterKey 必须包含新人物键，另一端从 series.read_context 选取。外貌直接填 everydayStyle、hairAndMakeup、identityMarkers、stablePhysicalTraits；人物分集状态填 episode*，关系填 relationship*，关系首次变化填 change*。全部内容一起原子保存，不能只存孤立人物。多位人物依次调用即可。',
    {
      ...profile.shape,
      ...appearance.shape,
      ...prefixed('episode', state.shape),
      ...prefixed('relationship', relation.shape),
      ...prefixed('change', change.shape),
    },
    (input) => ({
      addedCharacters: [
        {
          ...pick(input, profile.shape),
          appearance: pick(input, appearance.shape),
          episodeStates: [pick(input, state.shape, 'episode')],
        },
      ],
      addedRelationships: [
        {
          ...pick(input, relation.shape, 'relationship'),
          changes: [pick(input, change.shape, 'change')],
        },
      ],
    }),
  ),
  tool(
    'characters.update_character',
    '修改一位现有人物。characterKey 从正式上下文选取，只填写需要变化的顶层字段；省略字段保留原值。外貌可只改一个字段，不需要重传其他外貌。允许为空的列表传 [] 表示清空。',
    {
      ...profile.omit({ characterKey: true }).partial().shape,
      ...appearance.partial().shape,
      characterKey: character.shape.characterKey,
    },
    (input) => {
      const appearanceUpdates = pick(input, appearance.shape);
      return {
        characters: [
          {
            characterKey: input.characterKey,
            updates: {
              ...pick(input, profile.omit({ characterKey: true }).shape),
              ...(Object.keys(appearanceUpdates).length === 0
                ? {}
                : { appearance: appearanceUpdates }),
            },
          },
        ],
      };
    },
  ),
  tool(
    'characters.update_episode_state',
    '修改现有人物某个已存在集数的认知、资源和行动状态。characterKey 和 episodeNumber 必填，其余只填变化字段。不得重写人物档案。',
    {
      ...state.omit({ episodeNumber: true }).partial().shape,
      characterKey: character.shape.characterKey,
      episodeNumber: state.shape.episodeNumber,
    },
    (input) => ({
      episodeStates: [
        {
          characterKey: input.characterKey,
          episodeNumber: input.episodeNumber,
          updates: pick(input, state.omit({ episodeNumber: true }).shape),
        },
      ],
    }),
  ),
  tool(
    'characters.add_relationship',
    '在两个已存在人物之间新增一条关系及其首次变化。双方人物键从正式上下文选取。关系字段直接填写，首次变化填写 change*。有方向的关系必须核对双方角色。',
    { ...relation.shape, ...prefixed('change', change.shape) },
    (input) => ({
      addedRelationships: [
        { ...pick(input, relation.shape), changes: [pick(input, change.shape, 'change')] },
      ],
    }),
  ),
  tool(
    'characters.update_relationship',
    '修改一条已存在关系的基本信息，只填变化字段。relationshipKey 从正式上下文选取。分集变化使用 characters.set_relationship_change。',
    {
      ...relation.omit({ relationshipKey: true }).partial().shape,
      relationshipKey: relationship.shape.relationshipKey,
    },
    (input) => ({
      relationships: [
        {
          relationshipKey: input.relationshipKey,
          updates: pick(input, relation.omit({ relationshipKey: true }).shape),
        },
      ],
    }),
  ),
  tool(
    'characters.set_relationship_change',
    '保存某条现有关系在指定集数的变化，填写 episodeNumber、before、after、cause。相同集数替换，其他集数保留。',
    { relationshipKey: relationship.shape.relationshipKey, ...change.shape },
    (input) => ({
      relationships: [
        { relationshipKey: input.relationshipKey, changes: [pick(input, change.shape)] },
      ],
    }),
  ),
  tool(
    'characters.update_summary',
    '仅在用户明确要求时修改人物设计总纲，人物档案与关系保留。',
    { summary: mainAgentCharacterDesignContentSchema.shape.summary },
    (input) => ({ summary: input.summary }),
  ),
  tool(
    'characters.remove_character',
    '用户明确要求删除人物时使用。程序同时删除其关联关系，再校验剩余人物和关系；若破坏完整性则整次拒绝，不部分删除。',
    { characterKey: character.shape.characterKey },
    (input) => ({ removedCharacterKeys: [input.characterKey] }),
  ),
  tool(
    'characters.remove_relationship',
    '用户明确要求删除关系时使用。若删除后人物孤立或破坏完整性则整次拒绝。',
    { relationshipKey: relationship.shape.relationshipKey },
    (input) => ({ removedRelationshipKeys: [input.relationshipKey] }),
  ),
] as const;
