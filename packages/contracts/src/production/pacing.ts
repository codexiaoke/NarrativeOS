import { Type, ReferenceSchema, type Static } from '../common/index.js';

const timing = {
  startSeconds: Type.Number({ minimum: 0, maximum: 15, description: '本次生成片段内的秒点，不是整集秒点。' }),
  durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 15 }),
};
export const VideoPacingSchema = Type.Object({ beats: Type.Array(Type.Union([
  Type.Object({ ...timing, kind: Type.Literal('dialogue'), blockRef: ReferenceSchema }, { additionalProperties: false }),
  Type.Object({ ...timing, kind: Type.Literal('action'), blockRef: ReferenceSchema,
    description: Type.String({ minLength: 1, maxLength: 1000, description: '这段动作的起点、接触与完成结果；不要用全段笼统的“保持快节奏”。' }),
  }, { additionalProperties: false }),
  Type.Object({ ...timing, kind: Type.Literal('pause'),
    reason: Type.String({ minLength: 1, maxLength: 1000, description: '停顿期间观众在等待什么、停顿如何结束。' }),
  }, { additionalProperties: false }),
]), { maxItems: 100, description: '对白与动作允许重叠，对白可跨切点。草稿可不完整；提交生成前须补齐时序。' }) }, { additionalProperties: false });
const range = { startSeconds: Type.Number(), durationSeconds: Type.Number() };
export const VideoPacingCheckSchema = Type.Object({
  planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }), ruleVersion: Type.String(),
  status: Type.Union([Type.Literal('missing'), Type.Literal('incomplete'), Type.Literal('timed')]),
  generationSeconds: Type.Optional(Type.Number()), coveredSeconds: Type.Number(),
  dialogueSeconds: Type.Number(), actionSeconds: Type.Number(), pauseSeconds: Type.Number(),
  unallocatedRanges: Type.Array(Type.Object(range, { additionalProperties: false })),
  issues: Type.Array(Type.Object({ kind: Type.Union([Type.Literal('missing_timing'), Type.Literal('invalid_timing'),
    Type.Literal('duration_unavailable'), Type.Literal('unallocated_time'), Type.Literal('dialogue_untimed')]),
    description: Type.String(), blockRef: Type.Optional(ReferenceSchema),
  }, { additionalProperties: false })),
  attentionRanges: Type.Array(Type.Object({ ...range, kind: Type.Union([Type.Literal('action'), Type.Literal('pause')]),
    description: Type.String(),
  }, { additionalProperties: false })),
}, { additionalProperties: false });
export type VideoPacing = Static<typeof VideoPacingSchema>;
export type VideoPacingCheck = Static<typeof VideoPacingCheckSchema>;
