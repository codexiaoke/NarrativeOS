import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { CreativeSourceSchema } from '../media/index.js';
const note = Type.String({ minLength: 1, maxLength: 4000 });
export const CreativeReviewTargetSchema = Type.Union([
  Type.Object({ kind: Type.Literal('entity'), ref: ReferenceSchema, contentRevision: ReferenceSchema }, { additionalProperties: false }),
  Type.Object({ kind: Type.Union([Type.Literal('shot'), Type.Literal('sequence'), Type.Literal('video_plan')]), ref: ReferenceSchema, version: Type.Integer({ minimum: 1 }) }, { additionalProperties: false }),
]);
export const CreativeReviewBasisSchema = Type.Object({ target: CreativeReviewTargetSchema, label: Type.String(),
  fingerprint: Type.String(), recordVersion: Type.String(),
}, { additionalProperties: false });
export const CreativeIssueInputSchema = Type.Object({ observation: note, basis: note,
  category: Type.Optional(Type.Union((['observation', 'understanding', 'craft', 'preference', 'execution'] as const).map(value => Type.Literal(value)))),
  suggestion: Type.Optional(note), blockRef: Type.Optional(ReferenceSchema), excerpt: Type.Optional(note),
}, { additionalProperties: false });
const meta = { ref: ReferenceSchema, source: CreativeSourceSchema, clientId: ReferenceSchema, createdAt: Type.String() };
export const CreativeReviewCheckSchema = Type.Object({ area: note,
  status: Type.Union((['reviewed', 'uncertain', 'not_checked'] as const).map(value => Type.Literal(value))), observation: note,
}, { additionalProperties: false });
const checks = Type.Optional(Type.Array(CreativeReviewCheckSchema, { minItems: 1, maxItems: 30 }));
export const CreativeReviewRecordSchema = Type.Object({ ...meta, basis: CreativeReviewBasisSchema, goal: note, coverage: note,
  checks,
  issues: Type.Array(Type.Object({ issueRef: ReferenceSchema, ...CreativeIssueInputSchema.properties }, { additionalProperties: false }), { maxItems: 30 }),
}, { additionalProperties: false });
export const CreativeReviewChoiceSchema = Type.Object({ issueRef: ReferenceSchema,
  choice: Type.Union([Type.Literal('accept'), Type.Literal('defer'), Type.Literal('decline')]), reason: note,
}, { additionalProperties: false });
export const CreativeReviewDecisionSchema = Type.Object({ ...meta,
  choices: Type.Array(CreativeReviewChoiceSchema, { minItems: 1, maxItems: 30 }),
}, { additionalProperties: false });
export const CreativeRevisionRecordSchema = Type.Object({ ...meta, issueRefs: Type.Array(ReferenceSchema, { minItems: 1, maxItems: 30, uniqueItems: true }),
  before: CreativeReviewBasisSchema, after: CreativeReviewBasisSchema, changes: note,
}, { additionalProperties: false });
export const CreativeRecheckFindingSchema = Type.Object({ issueRef: ReferenceSchema,
  status: Type.Union((['resolved', 'persists', 'uncertain', 'not_checked'] as const).map(value => Type.Literal(value))), observation: note,
}, { additionalProperties: false });
export const CreativeRecheckRecordSchema = Type.Object({ ...meta, revisionRef: ReferenceSchema, basis: CreativeReviewBasisSchema,
  findings: Type.Array(CreativeRecheckFindingSchema, { minItems: 1, maxItems: 30 }),
  newConcerns: Type.Array(note, { maxItems: 30 }),
}, { additionalProperties: false });
export const CreativeReviewStateSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  reviews: Type.Array(CreativeReviewRecordSchema), decisions: Type.Array(CreativeReviewDecisionSchema),
  revisions: Type.Array(CreativeRevisionRecordSchema), rechecks: Type.Array(CreativeRecheckRecordSchema),
}, { additionalProperties: false });
const base = { scopeRef: ReferenceSchema, expectedReviewRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema, source: CreativeSourceSchema };
export const CreativeReviewSaveInputSchema = Type.Object({ ...base, target: CreativeReviewTargetSchema, goal: note, coverage: note,
  checks, issues: Type.Array(CreativeIssueInputSchema, { maxItems: 30 }),
}, { additionalProperties: false });
export const CreativeReviewDecisionSaveInputSchema = Type.Object({ ...base, choices: CreativeReviewDecisionSchema.properties.choices }, { additionalProperties: false });
export const CreativeRevisionSaveInputSchema = Type.Object({ ...base, issueRefs: CreativeRevisionRecordSchema.properties.issueRefs,
  target: CreativeReviewTargetSchema, changes: note,
}, { additionalProperties: false });
export const CreativeRecheckSaveInputSchema = Type.Object({ ...base, revisionRef: ReferenceSchema,
  findings: CreativeRecheckRecordSchema.properties.findings, newConcerns: CreativeRecheckRecordSchema.properties.newConcerns,
}, { additionalProperties: false });
export const CreativeReviewReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, targetRef: Type.Optional(ReferenceSchema),
  catalogVersion: Type.Optional(ReferenceSchema), after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
export const CreativeReviewRowSchema = Type.Union([
  Type.Object({ kind: Type.Literal('review'), record: CreativeReviewRecordSchema, current: Type.Boolean() }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('decision'), record: CreativeReviewDecisionSchema }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('revision'), record: CreativeRevisionRecordSchema, current: Type.Boolean() }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal('recheck'), record: CreativeRecheckRecordSchema, current: Type.Boolean() }, { additionalProperties: false }),
]);
export const CreativeReviewReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  catalogVersion: ReferenceSchema, records: Type.Array(CreativeReviewRowSchema, { maxItems: 20 }), total: Type.Integer({ minimum: 0 }), nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
}, { additionalProperties: false });
export const CreativeReviewWriteOutputSchema = Type.Object({ revision: ReferenceSchema, ref: ReferenceSchema,
  issueRefs: Type.Array(ReferenceSchema, { maxItems: 30 }), replayed: Type.Boolean(),
}, { additionalProperties: false });
export type CreativeReviewTarget = Static<typeof CreativeReviewTargetSchema>;
export type CreativeReviewBasis = Static<typeof CreativeReviewBasisSchema>;
export type CreativeReviewState = Static<typeof CreativeReviewStateSchema>;
export type CreativeReviewReadInput = Static<typeof CreativeReviewReadInputSchema>;
export type CreativeReviewReadOutput = Static<typeof CreativeReviewReadOutputSchema>;
export type CreativeReviewSaveInput = Static<typeof CreativeReviewSaveInputSchema>;
export type CreativeReviewDecisionSaveInput = Static<typeof CreativeReviewDecisionSaveInputSchema>;
export type CreativeRevisionSaveInput = Static<typeof CreativeRevisionSaveInputSchema>;
export type CreativeRecheckSaveInput = Static<typeof CreativeRecheckSaveInputSchema>;
export type CreativeReviewWriteOutput = Static<typeof CreativeReviewWriteOutputSchema>;
