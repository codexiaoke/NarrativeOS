import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { AssetRecordSchema, MediaWriteOutputSchema } from '../media/index.js';
const kind = Type.Union((['character', 'prop', 'scene', 'storyboard', 'audio', 'video'] as const).map(value => Type.Literal(value)));
export const AssetLibraryReadInputSchema = Type.Object({ projectRef: Type.Optional(ReferenceSchema), scopeRef: Type.Optional(ReferenceSchema), kind: Type.Optional(kind),
  collections: Type.Optional(Type.Array(Type.Union((['character', 'studio', 'reference', 'generated'] as const).map(value => Type.Literal(value))), { minItems: 1, maxItems: 4, uniqueItems: true })),
  query: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })), catalogVersion: Type.Optional(ReferenceSchema),
  after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
export const LibraryAssetSchema = Type.Object({ projectRef: ReferenceSchema, projectName: Type.String(), scopeRef: ReferenceSchema,
  sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), basisFingerprint: ReferenceSchema,
  sourceStateRevision: ReferenceSchema, collection: Type.Union((['character', 'studio', 'reference', 'generated'] as const).map(value => Type.Literal(value))),
  kind, candidateRef: ReferenceSchema, assetRef: ReferenceSchema, title: Type.String(), purpose: Type.String(),
  mimeType: Type.String(), sizeBytes: Type.Integer({ minimum: 1 }), width: Type.Optional(Type.Integer({ minimum: 1 })), height: Type.Optional(Type.Integer({ minimum: 1 })),
  adopted: Type.Boolean(), needsReview: Type.Boolean(), createdAt: Type.String(),
  semantics: Type.Optional(Type.Object({ indexRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), description: Type.String(), concepts: Type.Array(Type.String()), stale: Type.Boolean(), hasEmbedding: Type.Boolean() }, { additionalProperties: false })),
}, { additionalProperties: false });
export const AssetLibraryReadOutputSchema = Type.Object({ catalogVersion: ReferenceSchema, assets: Type.Array(LibraryAssetSchema, { maxItems: 20 }),
  total: Type.Integer({ minimum: 0 }), nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
}, { additionalProperties: false });
const base = { scopeRef: ReferenceSchema, idempotencyKey: IdempotencyKeySchema, sourceScopeRef: ReferenceSchema,
  sourceCollection: Type.Union([Type.Literal('character'), Type.Literal('studio')]), sourceCandidateRef: ReferenceSchema,
  expectedSourceRevision: ReferenceSchema, note: Type.String({ minLength: 1, maxLength: 2000 }),
};
export const AssetLibraryReuseInputSchema = Type.Union([
  Type.Object({ ...base, targetKind: Type.Literal('character'), expectedMediaRevision: ReferenceSchema, requirementRef: ReferenceSchema }, { additionalProperties: false }),
  Type.Object({ ...base, targetKind: Type.Literal('studio'), expectedStudioRevision: ReferenceSchema, subjectRef: ReferenceSchema }, { additionalProperties: false }),
]);
// Keep an object root for tool discovery while exposing the complete target variants.
export const AssetLibraryReuseObjectSchema = Type.Object({ ...base,
  targetKind: Type.Union([Type.Literal('character'), Type.Literal('studio')]), expectedMediaRevision: Type.Optional(ReferenceSchema), requirementRef: Type.Optional(ReferenceSchema),
  expectedStudioRevision: Type.Optional(ReferenceSchema), subjectRef: Type.Optional(ReferenceSchema),
}, { additionalProperties: false, allOf: [AssetLibraryReuseInputSchema] });
export const AssetLibraryReuseOutputSchema = MediaWriteOutputSchema;
export type AssetLibraryReadInput = Static<typeof AssetLibraryReadInputSchema>;
export type AssetLibraryReadOutput = Static<typeof AssetLibraryReadOutputSchema>;
export type LibraryAsset = Static<typeof LibraryAssetSchema>;
export type AssetLibraryReuseInput = Static<typeof AssetLibraryReuseInputSchema>;
export type ReusableImage = Static<typeof AssetRecordSchema>;
