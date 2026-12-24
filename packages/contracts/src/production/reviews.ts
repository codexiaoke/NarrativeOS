import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { CreativeSourceSchema } from '../media/index.js';
import { InspectionResultSchema } from './inspection.js';
const version = Type.Integer({ minimum: 1 });
const note = Type.String({ minLength: 1, maxLength: 2000 });
export const VideoRevisionRecordSchema = Type.Object({ revisionRef: ReferenceSchema,
  feedbackRefs: Type.Array(ReferenceSchema, { minItems: 1, maxItems: 30, uniqueItems: true }),
  targetPlanRef: ReferenceSchema, targetPlanVersion: version, changes: note, source: CreativeSourceSchema,
  clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VideoReviewFindingSchema = Type.Object({ feedbackRef: ReferenceSchema,
  status: Type.Union((['resolved', 'persists', 'uncertain', 'not_checked'] as const).map(value => Type.Literal(value))),
  observation: note, atSeconds: Type.Optional(Type.Number({ minimum: 0, maximum: 600 })),
}, { additionalProperties: false });
export const VideoRevisionReviewRecordSchema = Type.Object({ reviewRef: ReferenceSchema, revisionRef: ReferenceSchema,
  candidateJobRef: ReferenceSchema, candidateSha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  findings: Type.Array(VideoReviewFindingSchema, { minItems: 1, maxItems: 30 }),
  inspection: Type.Optional(InspectionResultSchema), source: CreativeSourceSchema, clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
const base = { scopeRef: ReferenceSchema, expectedProductionRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const VideoRevisionSaveInputSchema = Type.Object({ ...base,
  feedbackRefs: VideoRevisionRecordSchema.properties.feedbackRefs, targetPlanRef: ReferenceSchema, expectedPlanVersion: version,
  changes: note, source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VideoRevisionReviewSaveInputSchema = Type.Object({ ...base, revisionRef: ReferenceSchema, candidateJobRef: ReferenceSchema,
  findings: VideoRevisionReviewRecordSchema.properties.findings, inspectionRef: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$' })), source: CreativeSourceSchema,
}, { additionalProperties: false });
export type VideoRevisionSaveInput = Static<typeof VideoRevisionSaveInputSchema>;
export type VideoRevisionReviewSaveInput = Static<typeof VideoRevisionReviewSaveInputSchema>;
