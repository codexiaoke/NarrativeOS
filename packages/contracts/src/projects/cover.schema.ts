import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { AssetRecordSchema, AssetImportInputSchema } from '../media/index.js';

export const ProjectCoverSchema = Type.Object({
  ...Type.Pick(AssetRecordSchema, ['assetRef', 'sha256', 'mimeType', 'width', 'height', 'sizeBytes', 'source', 'createdAt']).properties,
  selectedBy: ReferenceSchema,
  selectedFrom: Type.Optional(Type.Object({ scopeRef: ReferenceSchema,
    collection: Type.Union([Type.Literal('character'), Type.Literal('studio')]),
    assetRef: ReferenceSchema, stateRevision: ReferenceSchema,
  }, { additionalProperties: false })),
}, { additionalProperties: false });
export const ProjectCoverReadInputSchema = Type.Object({ projectRef: ReferenceSchema }, { additionalProperties: false });
export const ProjectCoverStateSchema = Type.Object({ projectRef: ReferenceSchema, revision: ReferenceSchema,
  cover: Type.Union([ProjectCoverSchema, Type.Null()]),
}, { additionalProperties: false });
const write = { projectRef: ReferenceSchema, expectedCoverRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const ProjectCoverSetInputSchema = Type.Object({ ...write,
  cover: Type.Union([Type.Null(), Type.Object({ scopeRef: ReferenceSchema,
    collection: Type.Union([Type.Literal('character'), Type.Literal('studio')]),
    assetRef: ReferenceSchema, expectedSourceRevision: ReferenceSchema,
  }, { additionalProperties: false })]),
}, { additionalProperties: false });
export const ProjectCoverImportInputSchema = Type.Object({ ...write,
  ...Type.Pick(AssetImportInputSchema, ['declaredMimeType', 'dataBase64', 'source']).properties,
}, { additionalProperties: false });
export const ProjectCoverWriteOutputSchema = Type.Object({ ...ProjectCoverStateSchema.properties, replayed: Type.Boolean() }, { additionalProperties: false });
export type ProjectCover = Static<typeof ProjectCoverSchema>;
export type ProjectCoverState = Static<typeof ProjectCoverStateSchema>;
export type ProjectCoverReadInput = Static<typeof ProjectCoverReadInputSchema>;
export type ProjectCoverSetInput = Static<typeof ProjectCoverSetInputSchema>;
export type ProjectCoverImportInput = Static<typeof ProjectCoverImportInputSchema>;
export type ProjectCoverWriteOutput = Static<typeof ProjectCoverWriteOutputSchema>;
