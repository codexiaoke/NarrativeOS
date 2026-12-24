import { StyleLibraryStateSchema } from '../styles/index.js';
import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { ContentSnapshotSchema } from '../changes/index.js';
import { MediaStateSchema } from '../media/index.js';
import { StudioStateSchema } from '../studio/index.js';
import { ProductionStateSchema } from '../production/index.js';
import { GlobalWorkflowStateSchema } from '../production/workflows.js';
import { CreativeReviewStateSchema } from '../reviews/index.js';
const object = { additionalProperties: false } as const;
export const RecycleKindSchema = Type.Union((['project', 'entity', 'claim', 'character_look', 'image_requirement', 'image_prompt', 'character_image',
  'visual_subject', 'visual_prompt', 'visual_image', 'spatial_layout', 'shot', 'video_prompt', 'video_plan', 'workflow', 'global_workflow', 'personal_style',
  'reference_media', 'voice_identity', 'sequence', 'video', 'film_export', 'batch', 'creative_review', 'related_record'] as const).map(value => Type.Literal(value)));
export const RecycleTargetSchema = Type.Object({ kind: RecycleKindSchema, ref: ReferenceSchema }, object);
export const RecycleItemSchema = Type.Object({ ...RecycleTargetSchema.properties, title: Type.String(), entityType: Type.Optional(Type.String()),
  versions: Type.Integer({ minimum: 1 }), automatic: Type.Boolean({ description: '随对象一并移动的图谱或采用等关联记录。' }) }, object);
const Scope = { scopeRef: ReferenceSchema };
export const RecycleCatalogInputSchema = Type.Object({ ...Scope, kind: Type.Optional(RecycleKindSchema), query: Type.Optional(Type.String({ maxLength: 200 })),
  after: Type.Optional(ReferenceSchema), catalogVersion: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })) }, object);
export const RecycleCatalogOutputSchema = Type.Object({ ...Scope, catalogVersion: ReferenceSchema, items: Type.Array(RecycleItemSchema), total: Type.Integer(), nextCursor: Type.Union([ReferenceSchema, Type.Null()]) }, object);
export const RecyclePreviewInputSchema = Type.Object({ ...Scope, targets: Type.Array(RecycleTargetSchema, { minItems: 1, maxItems: 100, uniqueItems: true }) }, object);
export const RecyclePreviewOutputSchema = Type.Object({ ...Scope, catalogVersion: ReferenceSchema, requested: Type.Array(RecycleItemSchema), affected: Type.Array(RecycleItemSchema),
  dependencies: Type.Array(Type.Object({ from: RecycleTargetSchema, to: RecycleTargetSchema }, object)),
  blockers: Type.Array(Type.Object({ target: RecycleTargetSchema, message: Type.String() }, object)),
  requiresDependents: Type.Boolean(), message: Type.String() }, object);
export const RecycleDeleteInputSchema = Type.Object({ ...RecyclePreviewInputSchema.properties, expectedCatalogVersion: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  includeDependents: Type.Boolean({ description: '仅在用户明确选择一并删除预览中的关联内容时填 true；不会自动取消正在执行的任务。' }), reason: Type.String({ minLength: 1, maxLength: 1000 }) }, object);
export const RecycleSummarySchema = Type.Object({ trashRef: ReferenceSchema, ...Scope, projectRef: Type.Optional(ReferenceSchema), projectName: Type.Optional(Type.String()),
  deletedAt: Type.String(), deletedBy: ReferenceSchema, reason: Type.String(), restoredAt: Type.Optional(Type.String()), restoredBy: Type.Optional(ReferenceSchema),
  requested: Type.Array(RecycleTargetSchema), requiredTargets: Type.Array(RecycleTargetSchema), items: Type.Array(RecycleItemSchema) }, object);
export const RecycleReadInputSchema = Type.Object({ scopeRef: Type.Optional(ReferenceSchema), status: Type.Optional(Type.Union([Type.Literal('deleted'), Type.Literal('restored'), Type.Literal('all')])),
  trashRef: Type.Optional(ReferenceSchema), after: Type.Optional(ReferenceSchema), catalogVersion: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })) }, object);
export const RecycleReadOutputSchema = Type.Object({ catalogVersion: ReferenceSchema, entries: Type.Array(RecycleSummarySchema), total: Type.Integer(), nextCursor: Type.Union([ReferenceSchema, Type.Null()]) }, object);
export const RecycleRestoreInputSchema = Type.Object({ ...Scope, trashRef: ReferenceSchema, expectedCatalogVersion: ReferenceSchema, idempotencyKey: IdempotencyKeySchema }, object);
export const RecycleWriteOutputSchema = Type.Object({ ...Scope, trashRef: ReferenceSchema, catalogVersion: ReferenceSchema, items: Type.Array(RecycleItemSchema), replayed: Type.Boolean() }, object);
// Stored bodies are internal typed snapshots, never an arbitrary JSON execution input.
export const RecycleBodySchema = Type.Object({ content: Type.Optional(ContentSnapshotSchema), media: Type.Optional(MediaStateSchema), studio: Type.Optional(StudioStateSchema),
  production: Type.Optional(ProductionStateSchema), reviews: Type.Optional(CreativeReviewStateSchema), styles: Type.Optional(StyleLibraryStateSchema), globalWorkflows: Type.Optional(GlobalWorkflowStateSchema) }, object);
export const RecycleEntrySchema = Type.Object({ ...RecycleSummarySchema.properties, orders: Type.Array(Type.Object({ group: Type.Union(['content', 'media', 'studio', 'production', 'reviews', 'styles', 'globalWorkflows'].map(value => Type.Literal(value))), collection: Type.String(), keys: Type.Array(ReferenceSchema) }, object)), body: RecycleBodySchema }, object);
export const RecycleStateSchema = Type.Object({ ...Scope, revision: ReferenceSchema, entries: Type.Array(RecycleEntrySchema) }, object);
export type RecycleKind = Static<typeof RecycleKindSchema>;
export type RecycleTarget = Static<typeof RecycleTargetSchema>;
export type RecycleItem = Static<typeof RecycleItemSchema>;
export type RecycleBody = Static<typeof RecycleBodySchema>;
export type RecycleEntry = Static<typeof RecycleEntrySchema>;
export type RecycleState = Static<typeof RecycleStateSchema>;
export type RecycleCatalogInput = Static<typeof RecycleCatalogInputSchema>;
export type RecyclePreviewInput = Static<typeof RecyclePreviewInputSchema>;
export type RecyclePreviewOutput = Static<typeof RecyclePreviewOutputSchema>;
export type RecycleDeleteInput = Static<typeof RecycleDeleteInputSchema>;
export type RecycleReadInput = Static<typeof RecycleReadInputSchema>;
export type RecycleRestoreInput = Static<typeof RecycleRestoreInputSchema>;
export type RecycleWriteOutput = Static<typeof RecycleWriteOutputSchema>;
