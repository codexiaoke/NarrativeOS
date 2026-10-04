import { Type, ReferenceSchema, type Static } from '../common/index.js';

const timing = {
  startSeconds: Type.Number({ minimum: 0, maximum: 15, description: '本次生成片段内的秒点，不是整集秒点。' }),
  durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 15 }),
};
export const VideoPacingSchema = Type.Object({ beats: Type.Array(Type.Union([
  Type.Object({ ...timing, kind: Type.Literal('dialogue'), blockRef: ReferenceSchema }, { additionalProperties: false }),
  Type.Object({ ...timing, kind: Type.Literal('action'), blockRef: ReferenceSchema,
    description: Type.String({ minLength: 1, maxLength: 1000, description: '创作 Agent 安排的动作内容。' }),
  }, { additionalProperties: false }),
  Type.Object({ ...timing, kind: Type.Literal('pause'),
    reason: Type.String({ minLength: 1, maxLength: 1000, description: '创作 Agent 安排这次停顿的意图。' }),
  }, { additionalProperties: false }),
]), { maxItems: 100, description: '可选的内容秒点记录，可以局部标注、重叠或重复引用。节奏由外部创作 Agent 判断，软件不以标注覆盖率限制生成。' }) }, { additionalProperties: false });
const range = { startSeconds: Type.Number(), durationSeconds: Type.Number() };
export const VideoPacingSummarySchema = Type.Object({
  planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }),
  generationSeconds: Type.Optional(Type.Number()), annotatedSeconds: Type.Number(),
  dialogueSeconds: Type.Number(), actionSeconds: Type.Number(), pauseSeconds: Type.Number(),
  unannotatedRanges: Type.Array(Type.Object(range, { additionalProperties: false })),
}, { additionalProperties: false, description: '可选秒点记录的时间统计，不是节奏评分、问题判定或生成门槛。未标注区间不代表画面空白。' });
export type VideoPacing = Static<typeof VideoPacingSchema>;
export type VideoPacingSummary = Static<typeof VideoPacingSummarySchema>;
