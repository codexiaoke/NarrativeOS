import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { CreativeSourceSchema } from '../media/index.js';
import { LibraryAssetSchema, AssetLibraryReadInputSchema } from './index.js';
export const AssetEmbeddingSchema = Type.Object({ modelId: Type.String({ minLength: 1, maxLength: 200 }), modelRevision: Type.String({ minLength: 1, maxLength: 200 }),
  values: Type.Array(Type.Number({ minimum: -1_000_000, maximum: 1_000_000 }), { minItems: 2, maxItems: 4096 }),
}, { additionalProperties: false });
const concepts = Type.Array(Type.String({ minLength: 1, maxLength: 120 }), { minItems: 1, maxItems: 32, uniqueItems: true });
export const AssetSemanticIndexSchema = Type.Object({ indexRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  collection: LibraryAssetSchema.properties.collection, candidateRef: ReferenceSchema, assetRef: ReferenceSchema,
  sha256: LibraryAssetSchema.properties.sha256, basisFingerprint: ReferenceSchema, sourceStateRevision: ReferenceSchema,
  description: Type.String({ minLength: 1, maxLength: 2000 }), concepts, embedding: Type.Optional(AssetEmbeddingSchema),
  source: CreativeSourceSchema, clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const LibraryStateSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, indexes: Type.Array(AssetSemanticIndexSchema) }, { additionalProperties: false });
export const AssetSemanticsReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, candidateRef: Type.Optional(ReferenceSchema),
  revision: Type.Optional(ReferenceSchema), after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
export const AssetSemanticsReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  indexes: Type.Array(Type.Object({ ...Type.Omit(AssetSemanticIndexSchema, ['embedding']).properties,
    embedding: Type.Optional(Type.Object({ modelId: Type.String(), modelRevision: Type.String(), dimensions: Type.Integer() }, { additionalProperties: false })), stale: Type.Boolean(),
  }, { additionalProperties: false }), { maxItems: 20 }), total: Type.Integer({ minimum: 0 }), nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
}, { additionalProperties: false });
export const AssetSemanticsSaveInputSchema = Type.Object({ scopeRef: ReferenceSchema, expectedLibraryRevision: ReferenceSchema,
  expectedSourceRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema, collection: LibraryAssetSchema.properties.collection,
  candidateRef: ReferenceSchema, description: AssetSemanticIndexSchema.properties.description, concepts,
  embedding: Type.Optional(AssetEmbeddingSchema), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const AssetSemanticsWriteOutputSchema = Type.Object({ revision: ReferenceSchema, ref: ReferenceSchema, version: Type.Integer({ minimum: 1 }), replayed: Type.Boolean() }, { additionalProperties: false });
const filters = Type.Pick(AssetLibraryReadInputSchema, ['projectRef', 'scopeRef', 'kind', 'collections', 'after', 'catalogVersion', 'limit']).properties;
export const AssetSemanticSearchInputSchema = Type.Object({ ...filters, query: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  method: Type.Union([Type.Literal('concepts'), Type.Literal('embedding')]), concepts: Type.Optional(concepts), embedding: Type.Optional(AssetEmbeddingSchema),
}, { additionalProperties: false, allOf: [Type.Union([
  Type.Object({ method: Type.Literal('concepts'), concepts, embedding: Type.Optional(Type.Never()) }),
  Type.Object({ method: Type.Literal('embedding'), embedding: AssetEmbeddingSchema, concepts: Type.Optional(Type.Never()) }),
])] });
export const AssetSemanticSearchOutputSchema = Type.Object({ catalogVersion: ReferenceSchema,
  method: AssetSemanticSearchInputSchema.properties.method,
  assets: Type.Array(Type.Object({ ...LibraryAssetSchema.properties, match: Type.Object({ indexRef: ReferenceSchema, indexVersion: Type.Integer({ minimum: 1 }),
    matchedConcepts: Type.Array(Type.String()), similarity: Type.Optional(Type.Number({ minimum: -1, maximum: 1 })),
  }, { additionalProperties: false }) }, { additionalProperties: false }), { maxItems: 20 }),
  total: Type.Integer({ minimum: 0 }), nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
  coverage: Type.Object({ totalAssets: Type.Integer({ minimum: 0 }), indexedAssets: Type.Integer({ minimum: 0 }),
    searchableAssets: Type.Integer({ minimum: 0 }), staleIndexes: Type.Integer({ minimum: 0 }), unindexedAssets: Type.Integer({ minimum: 0 }) }, { additionalProperties: false }),
}, { additionalProperties: false });
export type LibraryState = Static<typeof LibraryStateSchema>;
export type AssetSemanticIndex = Static<typeof AssetSemanticIndexSchema>;
export type AssetSemanticsReadInput = Static<typeof AssetSemanticsReadInputSchema>;
export type AssetSemanticsReadOutput = Static<typeof AssetSemanticsReadOutputSchema>;
export type AssetSemanticsSaveInput = Static<typeof AssetSemanticsSaveInputSchema>;
export type AssetSemanticsWriteOutput = Static<typeof AssetSemanticsWriteOutputSchema>;
export type AssetSemanticSearchInput = Static<typeof AssetSemanticSearchInputSchema>;
export type AssetSemanticSearchOutput = Static<typeof AssetSemanticSearchOutputSchema>;
