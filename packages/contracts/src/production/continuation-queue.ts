import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { ContinuationSelectionSchema } from './continuation.js';

// The client declares the source relationship and creative window before generation.
// No artifact hash or candidate is invented while the named source is unfinished.
export const QueuedContinuationWindowSchema = Type.Object({
  ...Type.Omit(ContinuationSelectionSchema, ['sourceJobRef', 'sha256', 'sourceEndSeconds']).properties,
  sourceEnd: Type.Literal('artifact_end', { description: '使用指定源任务实际归档的视频结束点；不是最新候选或剪辑后秒点。' }),
}, { additionalProperties: false });
export const ContinuationDependencyInputSchema = Type.Object({
  ...QueuedContinuationWindowSchema.properties,
  source: Type.Union([
    Type.Object({ kind: Type.Literal('job'), jobRef: ReferenceSchema }, { additionalProperties: false }),
    Type.Object({ kind: Type.Literal('batch_item'), itemIndex: Type.Integer({ minimum: 0, maximum: 49,
      description: '当前批次中更早一项的零基索引；不能引用自身或未来项。' }) }, { additionalProperties: false }),
  ]),
}, { additionalProperties: false });
export const QueuedContinuationRecordSchema = Type.Object({
  ...QueuedContinuationWindowSchema.properties,
  sourceJobRef: ReferenceSchema,
  draftPlanVersion: Type.Integer({ minimum: 1 }),
}, { additionalProperties: false });
export type QueuedContinuationWindow = Static<typeof QueuedContinuationWindowSchema>;
export type ContinuationDependencyInput = Static<typeof ContinuationDependencyInputSchema>;
export type QueuedContinuationRecord = Static<typeof QueuedContinuationRecordSchema>;
