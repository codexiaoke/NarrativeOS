import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
const object = { additionalProperties: false } as const;
const text = (maxLength = 8000) => Type.String({ minLength: 1, maxLength });
export const StyleKindSchema = Type.Union([Type.Literal('visual'), Type.Literal('creative')]);
export const StyleDefinitionSchema = Type.Object({
  kind: StyleKindSchema, category: text(40), name: text(80), summary: text(300),
  tags: Type.Array(text(40), { maxItems: 12, uniqueItems: true }),
  useCases: text(1000), sections: Type.Object({
    visual: Type.Optional(text()), character: Type.Optional(text()), scene: Type.Optional(text()), prop: Type.Optional(text()),
    script: Type.Optional(text()), dialogue: Type.Optional(text()), storyboard: Type.Optional(text()), video: Type.Optional(text()),
    example: text(), avoid: text(2000),
  }, object),
}, object);
export const StyleCoverSchema = Type.Object({ sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), mimeType: Type.Union([Type.Literal('image/png'), Type.Literal('image/jpeg'), Type.Literal('image/webp')]), width: Type.Integer({ minimum: 1 }), height: Type.Integer({ minimum: 1 }), sizeBytes: Type.Integer({ minimum: 1 }) }, object);
export const StyleRecordSchema = Type.Object({ styleRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), origin: Type.Union([Type.Literal('builtin'), Type.Literal('custom')]), definition: StyleDefinitionSchema, cover: Type.Optional(StyleCoverSchema), createdAt: text(50) }, object);
// A frozen creative direction is ordinary versioned content. It survives library edits,
// project export and restore; cover pictures never become production reference assets.
export const StyleSelectionSchema = Type.Object({ active: Type.Boolean(), style: StyleRecordSchema, adjustment: Type.String({ maxLength: 4000 }) }, object);
export const StyleLibraryStateSchema = Type.Object({ revision: ReferenceSchema, styles: Type.Array(StyleRecordSchema), favorites: Type.Array(ReferenceSchema, { uniqueItems: true }), archived: Type.Array(ReferenceSchema, { uniqueItems: true }) }, object);
export const StyleListInputSchema = Type.Object({ kind: Type.Optional(StyleKindSchema), category: Type.Optional(text(40)), query: Type.Optional(text(200)), view: Type.Optional(Type.Union(['all', 'favorites', 'mine', 'archived'].map(value => Type.Literal(value)))), after: Type.Optional(ReferenceSchema), catalogVersion: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })) }, object);
export const StyleSummarySchema = Type.Object({ styleRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), origin: Type.Union([Type.Literal('builtin'), Type.Literal('custom')]), kind: StyleKindSchema, category: text(40), name: text(80), summary: text(300), tags: Type.Array(text(40)), cover: Type.Optional(StyleCoverSchema), favorite: Type.Boolean(), archived: Type.Boolean() }, object);
export const StyleListOutputSchema = Type.Object({ revision: ReferenceSchema, catalogVersion: ReferenceSchema, total: Type.Integer(), categories: Type.Array(text(40)), styles: Type.Array(StyleSummarySchema), nextCursor: Type.Union([ReferenceSchema, Type.Null()]) }, object);
export const StyleReadInputSchema = Type.Object({ styleRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }) }, object);
export const StylePreviewInputSchema = Type.Object({ ...StyleReadInputSchema.properties, scopeRef: Type.Optional(ReferenceSchema), revision: Type.Optional(ReferenceSchema) }, object);
export const StylePreviewOutputSchema = Type.Object({ style: StyleRecordSchema }, object);
export type StylePreviewInput = Static<typeof StylePreviewInputSchema>;
export const StyleReadOutputSchema = Type.Object({ revision: ReferenceSchema, style: StyleRecordSchema, favorite: Type.Boolean(), archived: Type.Boolean() }, object);
const write = { expectedLibraryRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const StyleSaveInputSchema = Type.Object({ ...write, styleRef: Type.Optional(ReferenceSchema), definition: StyleDefinitionSchema, copyFrom: Type.Optional(StyleReadInputSchema),
  cover: Type.Optional(Type.Union([Type.Null(), Type.Object({ declaredMimeType: StyleCoverSchema.properties.mimeType, dataBase64: text(24_000_000) }, object)])) }, object);
export const StyleFavoriteInputSchema = Type.Object({ ...write, styleRef: ReferenceSchema, favorite: Type.Boolean() }, object);
export const StyleArchiveInputSchema = Type.Object({ ...write, styleRef: ReferenceSchema, archived: Type.Boolean() }, object);
export const StyleWriteOutputSchema = Type.Object({ revision: ReferenceSchema, styleRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), replayed: Type.Boolean() }, object);
export const StyleProjectReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema) }, object);
export const StyleProjectReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, selections: Type.Array(Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema, selection: StyleSelectionSchema, resultRefs: Type.Array(ReferenceSchema) }, object)) }, object);
export const StyleApplyInputSchema = Type.Object({ scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema, kind: StyleKindSchema,
  selection: Type.Union([Type.Null(), Type.Object({ styleRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), adjustment: Type.String({ maxLength: 4000 }) }, object)]),
  resultRefs: Type.Optional(Type.Array(ReferenceSchema, { maxItems: 40, uniqueItems: true })),
}, object);
export type StyleDefinition = Static<typeof StyleDefinitionSchema>;
export type StyleRecord = Static<typeof StyleRecordSchema>;
export type StyleLibraryState = Static<typeof StyleLibraryStateSchema>;
export type StyleListInput = Static<typeof StyleListInputSchema>;
export type StyleListOutput = Static<typeof StyleListOutputSchema>;
export type StyleReadInput = Static<typeof StyleReadInputSchema>;
export type StyleReadOutput = Static<typeof StyleReadOutputSchema>;
export type StyleSaveInput = Static<typeof StyleSaveInputSchema>;
export type StyleFavoriteInput = Static<typeof StyleFavoriteInputSchema>;
export type StyleArchiveInput = Static<typeof StyleArchiveInputSchema>;
export type StyleWriteOutput = Static<typeof StyleWriteOutputSchema>;
export type StyleProjectReadInput = Static<typeof StyleProjectReadInputSchema>;
export type StyleProjectReadOutput = Static<typeof StyleProjectReadOutputSchema>;
export type StyleApplyInput = Static<typeof StyleApplyInputSchema>;
