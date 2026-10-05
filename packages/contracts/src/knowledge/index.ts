import { Type, ReferenceSchema } from '../common/index.js';
export const SourceDataSchema = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 200 }), kind: Type.Union([Type.Literal('web'), Type.Literal('user'), Type.Literal('inference'), Type.Literal('document')]),
  excerpt: Type.String({ minLength: 1, maxLength: 16000 }), url: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  document: Type.Optional(Type.Object({ importRef: ReferenceSchema, part: Type.Integer({ minimum: 1, maximum: 64 }), totalParts: Type.Integer({ minimum: 1, maximum: 64 }) }, { additionalProperties: false, description: '原文导入批次和容量片段顺序，不表示章节或剧情结构。' })),
  locator: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })), accessedAt: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
}, { additionalProperties: false });
export const IntentDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), text: Type.String({ minLength: 1, maxLength: 8000 }) }, { additionalProperties: false });
export const UserDecisionDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), text: Type.String({ minLength: 1, maxLength: 8000 }), sourceRef: Type.String({ ...ReferenceSchema, description: '必须引用 Source(kind=user)，excerpt 保存实际用户原话，不混入 AI 解释或注记。' }),
  contextRefs: Type.Optional(Type.Array(ReferenceSchema, { maxItems: 4, uniqueItems: true, description: '仅可引用 Source 对象，不能引用 OpenQuestion 或其他业务对象。用于还原“选第二个”等指代；提议原文可保存为 Source(kind=inference)。原话已完整时可省略；上下文不能代替用户同意。' })),
}, { additionalProperties: false });
export const OpenQuestionDataSchema = Type.Object({ question: Type.String({ minLength: 1, maxLength: 2000 }), options: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 2000 }), { maxItems: 8 })), status: Type.Union([Type.Literal('open'), Type.Literal('pending'), Type.Literal('resolved')]), resolution: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })), decisionRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false });
