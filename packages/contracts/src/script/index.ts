import { Type, ReferenceSchema, LocalRefSchema, type Static } from '../common/index.js';
const References = Type.Array(ReferenceSchema, { maxItems: 20, uniqueItems: true });
export const EpisodeDataSchema = Type.Object({
  number: Type.Integer({ minimum: 1, maximum: 10000 }), title: Type.String({ minLength: 1, maxLength: 200 }),
  seasonRef: Type.Optional(Type.Union([ReferenceSchema, Type.Null()])),
  opening: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
  change: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
  ending: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
  contextRefs: Type.Optional(Type.Array(ReferenceSchema, { maxItems: 40, uniqueItems: true })),
  synopsis: Type.Optional(Type.String({ minLength: 1, maxLength: 12000, description: '用户或外部客户端提供的本集概要，不由软件自动生成。' })),
}, { additionalProperties: false });
const action = { kind: Type.Literal('action'), text: Type.String({ minLength: 1, maxLength: 8000 }), characterRefs: Type.Optional(References) };
const dialogue = { kind: Type.Literal('dialogue'), text: Type.String({ minLength: 1, maxLength: 4000 }),
  speakerRef: Type.Optional(ReferenceSchema), delivery: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })) };
export const SceneBlockPayloadSchema = Type.Union([Type.Object(action, { additionalProperties: false }), Type.Object(dialogue, { additionalProperties: false })]);
export const SceneBlockSchema = Type.Union([
  Type.Object({ blockRef: ReferenceSchema, ...action }, { additionalProperties: false }),
  Type.Object({ blockRef: ReferenceSchema, ...dialogue }, { additionalProperties: false }),
]);
export const SceneDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }),
  body: Type.Optional(Type.String({ minLength: 1, maxLength: 30000, description: '自由文本草稿；与 blocks 互斥，转结构化时用 entity_replace。' })),
  blocks: Type.Optional(Type.Array(SceneBlockSchema, { maxItems: 200, description: '有序行动与对白；新段落 blockRef 使用 new:名称，保存后复用返回的稳定引用。' })),
  locationRef: Type.Optional(ReferenceSchema), timeLabel: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
  characterRefs: Type.Optional(References), eventRefs: Type.Optional(References),
  episodeRef: Type.Optional(Type.Union([ReferenceSchema, Type.Null()], { description: '本集引用；null 表示尚未分集。' })),
  orderInEpisode: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 10000 }), Type.Null()], { description: '集内播放顺序，不表示故事世界时间；null 表示尚未排序。' })),
}, { additionalProperties: false });
const after = Type.Optional(Type.Union([ReferenceSchema, Type.Null()], { description: '指定同场次段落作为前一段；null 表示开头，省略表示末尾。' }));
const update = Type.Union([
  Type.Object({ ...Type.Partial(Type.Object(action)).properties, kind: Type.Literal('action') }, { additionalProperties: false }),
  Type.Object({ ...Type.Partial(Type.Object(dialogue)).properties, kind: Type.Literal('dialogue') }, { additionalProperties: false }),
]);
export const SceneEditOperationSchema = Type.Object({ action: Type.Literal('scene_edit'), sceneRef: ReferenceSchema, edits: Type.Array(Type.Union([
  Type.Object({ action: Type.Literal('insert'), localRef: LocalRefSchema, afterBlockRef: after, block: SceneBlockPayloadSchema }, { additionalProperties: false }),
  Type.Object({ action: Type.Literal('update'), blockRef: ReferenceSchema, changes: update }, { additionalProperties: false }),
  Type.Object({ action: Type.Literal('replace'), blockRef: ReferenceSchema, block: SceneBlockPayloadSchema }, { additionalProperties: false }),
  Type.Object({ action: Type.Literal('remove'), blockRef: ReferenceSchema }, { additionalProperties: false }),
  Type.Object({ action: Type.Literal('move'), blockRef: ReferenceSchema, afterBlockRef: after }, { additionalProperties: false }),
]), { minItems: 1, maxItems: 64 }) }, { additionalProperties: false });
export type SceneData = Static<typeof SceneDataSchema>;
export type SceneBlock = Static<typeof SceneBlockSchema>;
export type SceneEditOperation = Static<typeof SceneEditOperationSchema>;
export const ScriptOutlineInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema),
  seasonRef: Type.Optional(Type.Union([ReferenceSchema, Type.Null()])),
  after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
export const ScriptOutlineOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  episodes: Type.Array(Type.Object({ episodeRef: ReferenceSchema, recordRevision: ReferenceSchema,
    ...EpisodeDataSchema.properties, seasonTitle: Type.Optional(Type.String()), sceneCount: Type.Integer({ minimum: 0 }), orderedSceneCount: Type.Integer({ minimum: 0 }),
  }, { additionalProperties: false }), { maxItems: 20 }),
  total: Type.Integer({ minimum: 0 }), unassignedSceneCount: Type.Integer({ minimum: 0 }),
  nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
}, { additionalProperties: false });
export type ScriptOutlineInput = Static<typeof ScriptOutlineInputSchema>;
export type ScriptOutlineOutput = Static<typeof ScriptOutlineOutputSchema>;
