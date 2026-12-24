import { Type, ReferenceSchema, LocalRefSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { EntityPayloadSchema } from '../changes/index.js';
import { StyleCoverSchema } from '../styles/index.js';
import { ProjectCreateOutputSchema } from '../projects/index.js';
const object = { additionalProperties: false } as const;
const text = (maxLength = 8000) => Type.String({ minLength: 1, maxLength });
const exact = { entryRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }) };
const base = { ...exact, name: text(100), summary: text(400), category: text(40), tags: Type.Array(text(40), { maxItems: 16 }),
  culturalScope: text(3000), adaptation: text(3000) };
export const ShotRecipeSchema = Type.Object({ ...base, kind: Type.Literal('shot'),
  technique: text(2000), suitable: text(2000), avoid: text(2000), example: text(4000), alternative: text(2000),
}, object);
export const LifeAssetSchema = Type.Object({ assetKey: text(80), kind: Type.Union((['character', 'scene', 'prop'] as const).map(v => Type.Literal(v))),
  name: text(100), description: text(4000), prompt: text(), image: StyleCoverSchema,
  observation: text(2000), usage: text(2000),
}, object);
export const LifePackSchema = Type.Object({ ...base, kind: Type.Literal('asset-pack'), assets: Type.Array(LifeAssetSchema, { minItems: 1, maxItems: 40 }) }, object);
export const ExampleShotSchema = Type.Object({ localRef: LocalRefSchema, sceneRef: LocalRefSchema,
  blockRefs: Type.Array(LocalRefSchema, { minItems: 1, maxItems: 20 }), characterRefs: Type.Array(LocalRefSchema, { maxItems: 20 }),
  title: text(200), action: text(4000), camera: text(2000), durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 15 }),
  prompt: text(), recipeRef: Type.Optional(ReferenceSchema),
}, object);
export const ExampleProjectSchema = Type.Object({ ...base, kind: Type.Literal('example'),
  brief: text(4000), performance: text(4000), sound: text(4000), productionNote: text(4000),
  content: Type.Array(Type.Object({ localRef: LocalRefSchema, payload: EntityPayloadSchema }, object), { minItems: 1, maxItems: 60 }),
  assets: Type.Array(Type.Object({ packRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), assetKey: text(80), anchorRef: LocalRefSchema }, object), { maxItems: 40 }),
  layouts: Type.Array(Type.Object({ locationRef: LocalRefSchema, name: text(200), fixedFacts: Type.Array(text(1000), { minItems: 1, maxItems: 20 }) }, object), { maxItems: 20 }),
  shots: Type.Array(ExampleShotSchema, { minItems: 1, maxItems: 60 }),
}, object);
export const CraftRecordSchema = Type.Union([ShotRecipeSchema, LifePackSchema, ExampleProjectSchema]);
export const CraftKindSchema = Type.Union((['shot', 'asset-pack', 'example'] as const).map(v => Type.Literal(v)));
export const CraftListInputSchema = Type.Object({ kind: Type.Optional(CraftKindSchema), category: Type.Optional(text(40)), query: Type.Optional(text(200)),
  after: Type.Optional(ReferenceSchema), catalogVersion: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })) }, object);
export const CraftListOutputSchema = Type.Object({ catalogVersion: ReferenceSchema, total: Type.Integer({ minimum: 0 }), categories: Type.Array(text(40)),
  entries: Type.Array(Type.Object({ ...base, kind: CraftKindSchema, assetCount: Type.Integer({ minimum: 0 }), shotCount: Type.Integer({ minimum: 0 }),
    previewAssetKey: Type.Optional(text(80)) }, object)), nextCursor: Type.Union([ReferenceSchema, Type.Null()]) }, object);
export const CraftReadInputSchema = Type.Object(exact, object);
export const CraftReadOutputSchema = Type.Object({ entry: CraftRecordSchema }, object);
export const CraftPreviewInputSchema = Type.Object({ ...exact, assetKey: text(80) }, object);
export const CraftPreviewOutputSchema = Type.Object({ asset: LifeAssetSchema }, object);
const write = { ...exact, scopeRef: ReferenceSchema, expectedNarrativeRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const ShotRecipeApplyInputSchema = Type.Object({ ...write, shotRef: ReferenceSchema, expectedProductionRevision: ReferenceSchema,
  camera: text(2000), note: text(2000) }, object);
export const LifeAssetApplyInputSchema = Type.Object({ ...write, assetKey: text(80), anchorRef: ReferenceSchema,
  expectedAssetRevision: ReferenceSchema, note: text(2000) }, object);
export const CraftApplyOutputSchema = Type.Object({ scopeRef: ReferenceSchema, narrativeRevision: ReferenceSchema, revision: ReferenceSchema,
  ref: ReferenceSchema, sourceRef: ReferenceSchema, selectionRef: ReferenceSchema, replayed: Type.Boolean() }, object);
export const ExampleCreateInputSchema = Type.Object({ ...exact, name: text(120), idempotencyKey: IdempotencyKeySchema }, object);
export const ExampleCreateOutputSchema = Type.Object({ ...ProjectCreateOutputSchema.properties, sourceRef: ReferenceSchema,
  assetCount: Type.Integer(), shotCount: Type.Integer(), sequenceRef: ReferenceSchema }, object);
export type CraftRecord = Static<typeof CraftRecordSchema>;
export type ShotRecipe = Static<typeof ShotRecipeSchema>;
export type LifeAsset = Static<typeof LifeAssetSchema>;
export type LifePack = Static<typeof LifePackSchema>;
export type ExampleProject = Static<typeof ExampleProjectSchema>;
export type CraftListInput = Static<typeof CraftListInputSchema>;
export type CraftListOutput = Static<typeof CraftListOutputSchema>;
export type CraftReadInput = Static<typeof CraftReadInputSchema>;
export type CraftPreviewInput = Static<typeof CraftPreviewInputSchema>;
export type ShotRecipeApplyInput = Static<typeof ShotRecipeApplyInputSchema>;
export type LifeAssetApplyInput = Static<typeof LifeAssetApplyInputSchema>;
export type CraftApplyOutput = Static<typeof CraftApplyOutputSchema>;
export type ExampleCreateInput = Static<typeof ExampleCreateInputSchema>;
export type ExampleCreateOutput = Static<typeof ExampleCreateOutputSchema>;
