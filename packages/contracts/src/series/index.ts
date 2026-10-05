import { Type, ReferenceSchema, type Static } from '../common/index.js';
const text = (maxLength = 12000) => Type.Optional(Type.String({ minLength: 1, maxLength }));
const refs = () => Type.Optional(Type.Array(ReferenceSchema, { maxItems: 40, uniqueItems: true }));
const ref = () => Type.Optional(Type.Union([ReferenceSchema, Type.Null()]));
export const SharedBibleSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, entityRef: ReferenceSchema }, { additionalProperties: false,
  description: '明确引用另一作品的 IP 设定版本；读取仍需要来源作品权限，不自动同步或改写来源。' });
export const IPBibleDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }),
  premise: text(), tone: text(), worldRules: text(), storyEngine: text(), canonRefs: refs(), sourceRefs: refs(),
  sharedBible: Type.Optional(Type.Union([SharedBibleSchema, Type.Null()])),
}, { additionalProperties: false });
export const SeasonDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }),
  number: Type.Integer({ minimum: 1, maximum: 10000 }), ipBibleRef: ref(), synopsis: text(), progression: text(), ending: text(),
  characterRefs: refs(), plotlineRefs: refs(), sourceRefs: refs(),
}, { additionalProperties: false });
export const CharacterStateDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }),
  characterRef: ReferenceSchema, episodeRef: ref(), timeLabel: text(500), description: text(), knowledge: text(), goals: text(),
  relationships: Type.Optional(Type.Array(Type.Object({ characterRef: ReferenceSchema, description: Type.String({ minLength: 1, maxLength: 4000 }) }, { additionalProperties: false }), { maxItems: 40 })),
  previousStateRef: ref(), sourceRefs: refs(),
}, { additionalProperties: false });
export const StoryThreadDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }),
  kind: Type.Union(['foreshadowing', 'mystery', 'relationship', 'conflict', 'promise'].map(value => Type.Literal(value))),
  status: Type.Union(['planned', 'active', 'resolved', 'dropped'].map(value => Type.Literal(value))), summary: text(),
  ipBibleRef: ref(), characterRefs: refs(), sourceRefs: refs(),
  milestones: Type.Optional(Type.Array(Type.Object({
    phase: Type.Union(['plant', 'advance', 'reveal', 'payoff'].map(value => Type.Literal(value))), episodeRef: ReferenceSchema,
    sceneRef: Type.Optional(ReferenceSchema), eventRef: Type.Optional(ReferenceSchema), description: Type.String({ minLength: 1, maxLength: 4000 }),
  }, { additionalProperties: false }), { maxItems: 100, description: '外部客户端明确记录的铺垫、推进、揭示或兑现；排列是记录顺序，不推断世界时间。' })),
}, { additionalProperties: false });
export type IPBibleData = Static<typeof IPBibleDataSchema>;
export type SeasonData = Static<typeof SeasonDataSchema>;
export type CharacterStateData = Static<typeof CharacterStateDataSchema>;
export type StoryThreadData = Static<typeof StoryThreadDataSchema>;
