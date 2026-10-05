import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { ContentReadOutputSchema } from '../changes/index.js';
export const SeriesContextInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema),
  focusRef: Type.Optional(ReferenceSchema),
  includeRefs: Type.Optional(Type.Array(ReferenceSchema, { maxItems: 40, uniqueItems: true, description: '客户端为本轮创作明确选取的补充上下文，不自动推断相关剧情。' })),
  after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
export const SeriesContextOutputSchema = ContentReadOutputSchema;
export type SeriesContextInput = Static<typeof SeriesContextInputSchema>;
export type SeriesContextOutput = Static<typeof SeriesContextOutputSchema>;
