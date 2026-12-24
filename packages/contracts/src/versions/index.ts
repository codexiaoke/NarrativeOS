import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { EntityRecordSchema, ClaimRecordSchema } from '../changes/index.js';
export const VersionRecordSchema = Type.Object({ revision: ReferenceSchema, parentRevision: Type.Union([ReferenceSchema, Type.Null()]), summary: Type.String(), restoredFrom: Type.Optional(ReferenceSchema), clientId: ReferenceSchema, createdAt: Type.String() }, { additionalProperties: false });
export type VersionRecord = Static<typeof VersionRecordSchema>;
export const VersionsListInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema), before: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 30 })) }, { additionalProperties: false });
export const VersionsListOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, versions: Type.Array(VersionRecordSchema), nextCursor: Type.Union([ReferenceSchema, Type.Null()]) }, { additionalProperties: false });
const Cursor = Type.String({ minLength: 1, maxLength: 300 });
export const VersionsCompareInputSchema = Type.Object({ scopeRef: ReferenceSchema, fromRevision: ReferenceSchema, toRevision: ReferenceSchema, after: Type.Optional(Cursor), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })) }, { additionalProperties: false });
const common = { ref: ReferenceSchema, cursor: Cursor, change: Type.Union([Type.Literal('added'), Type.Literal('removed'), Type.Literal('modified')]) };
export const VersionDifferenceSchema = Type.Union([
  Type.Object({ ...common, kind: Type.Literal('entity'), before: Type.Union([EntityRecordSchema, Type.Null()]), after: Type.Union([EntityRecordSchema, Type.Null()]) }, { additionalProperties: false }),
  Type.Object({ ...common, kind: Type.Literal('claim'), before: Type.Union([ClaimRecordSchema, Type.Null()]), after: Type.Union([ClaimRecordSchema, Type.Null()]) }, { additionalProperties: false }),
]);
export const VersionsCompareOutputSchema = Type.Object({ scopeRef: ReferenceSchema, fromRevision: ReferenceSchema, toRevision: ReferenceSchema, differences: Type.Array(VersionDifferenceSchema), fromReviewRefs: Type.Array(ReferenceSchema), toReviewRefs: Type.Array(ReferenceSchema), total: Type.Integer(), nextCursor: Type.Union([Cursor, Type.Null()]) }, { additionalProperties: false });
export type VersionsListInput = Static<typeof VersionsListInputSchema>;
export type VersionsListOutput = Static<typeof VersionsListOutputSchema>;
export type VersionsCompareInput = Static<typeof VersionsCompareInputSchema>;
export type VersionsCompareOutput = Static<typeof VersionsCompareOutputSchema>;
export type VersionDifference = Static<typeof VersionDifferenceSchema>;
