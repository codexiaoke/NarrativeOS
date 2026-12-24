import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { AssetRecordSchema, CreativeSourceSchema, ImageSourceSchema } from '../media/index.js';

export const VisualKindSchema = Type.Union([Type.Literal('prop'), Type.Literal('scene'), Type.Literal('storyboard')]);
export const VisualSubjectSchema = Type.Object({
  subjectRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), kind: VisualKindSchema,
  anchorRef: ReferenceSchema, anchorFingerprint: ReferenceSchema,
  blockRef: Type.Optional(ReferenceSchema), name: Type.String({ minLength: 1, maxLength: 200 }),
  description: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VisualPromptSchema = Type.Object({
  promptRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), subjectRef: ReferenceSchema,
  subjectVersion: Type.Integer({ minimum: 1 }), purpose: Type.String({ minLength: 1, maxLength: 120 }),
  text: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VisualCandidateSchema = Type.Object({
  candidateRef: ReferenceSchema, subjectRef: ReferenceSchema, subjectVersion: Type.Integer({ minimum: 1 }),
  anchorFingerprint: ReferenceSchema, assetRef: ReferenceSchema,
  promptRef: Type.Optional(ReferenceSchema), promptVersion: Type.Optional(Type.Integer({ minimum: 1 })), createdAt: Type.String(),
}, { additionalProperties: false });
export const VisualAdoptionSchema = Type.Object({
  adoptionRef: ReferenceSchema, subjectRef: ReferenceSchema, candidateRef: ReferenceSchema,
  clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VisualReviewSchema = Type.Object({
  reviewRef: ReferenceSchema, candidateRef: ReferenceSchema, subjectVersion: Type.Integer({ minimum: 1 }),
  anchorFingerprint: ReferenceSchema, promptVersion: Type.Optional(Type.Integer({ minimum: 1 })),
  note: Type.String({ minLength: 1, maxLength: 2000 }), clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const StudioStateSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  subjects: Type.Array(VisualSubjectSchema), prompts: Type.Array(VisualPromptSchema),
  assets: Type.Array(AssetRecordSchema), candidates: Type.Array(VisualCandidateSchema),
  adoptions: Type.Array(VisualAdoptionSchema), reviews: Type.Array(VisualReviewSchema),
}, { additionalProperties: false });
export type StudioState = Static<typeof StudioStateSchema>;
export const StudioReadInputSchema = Type.Object({ scopeRef: ReferenceSchema,
  subjectRef: Type.Optional(ReferenceSchema), candidateRef: Type.Optional(ReferenceSchema),
  detail: Type.Optional(Type.Union([Type.Literal('current'), Type.Literal('full')], { description: '默认 current 返回最新设计及采用；full 展开历史。' })),
  includePrompts: Type.Optional(Type.Boolean({ description: '默认不附提示词正文；detail=full 默认附带。' })),
}, { additionalProperties: false });
export type StudioReadInput = Static<typeof StudioReadInputSchema>;
const ReviewReasonSchema = Type.Union([
  Type.Literal('source_changed'), Type.Literal('design_changed'), Type.Literal('prompt_changed'),
]);
export const StudioReadOutputSchema = Type.Object({ ...StudioStateSchema.properties,
  narrativeRevision: ReferenceSchema,
  historyIncluded: Type.Boolean(), promptsIncluded: Type.Boolean(), promptCount: Type.Integer({ minimum: 0 }),
  subjectReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(ReviewReasonSchema) }, { additionalProperties: false })),
  candidateReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(ReviewReasonSchema) }, { additionalProperties: false })),
}, { additionalProperties: false });
export const ConnectedStudioReadOutputSchema = Type.Omit(StudioReadOutputSchema, ['historyIncluded', 'promptsIncluded', 'promptCount']);
export type StudioReadOutput = Static<typeof StudioReadOutputSchema>;
const WriteBase = { scopeRef: ReferenceSchema, expectedStudioRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const VisualSubjectSaveInputSchema = Type.Object({ ...WriteBase, subjectRef: Type.Optional(ReferenceSchema),
  kind: VisualKindSchema, anchorRef: ReferenceSchema, blockRef: Type.Optional(ReferenceSchema),
  name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VisualPromptSaveInputSchema = Type.Object({ ...WriteBase, subjectRef: ReferenceSchema, promptRef: Type.Optional(ReferenceSchema),
  purpose: Type.String({ minLength: 1, maxLength: 120 }), text: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VisualImportInputSchema = Type.Object({ ...WriteBase, subjectRef: ReferenceSchema, promptRef: Type.Optional(ReferenceSchema),
  declaredMimeType: Type.Union([Type.Literal('image/png'), Type.Literal('image/jpeg'), Type.Literal('image/webp')]),
  dataBase64: Type.String({ minLength: 1, maxLength: 22_000_000 }), source: ImageSourceSchema,
}, { additionalProperties: false });
export const VisualAdoptInputSchema = Type.Object({ ...WriteBase, subjectRef: ReferenceSchema, candidateRef: ReferenceSchema }, { additionalProperties: false });
export const VisualReviewInputSchema = Type.Object({ ...WriteBase, candidateRef: ReferenceSchema,
  note: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export const StudioWriteOutputSchema = Type.Object({ revision: ReferenceSchema, ref: ReferenceSchema,
  version: Type.Optional(Type.Integer({ minimum: 1 })), replayed: Type.Boolean(),
}, { additionalProperties: false });
export type StudioWriteOutput = Static<typeof StudioWriteOutputSchema>;
export type VisualSubjectSaveInput = Static<typeof VisualSubjectSaveInputSchema>;
export type VisualPromptSaveInput = Static<typeof VisualPromptSaveInputSchema>;
export type VisualImportInput = Static<typeof VisualImportInputSchema>;
export type VisualAdoptInput = Static<typeof VisualAdoptInputSchema>;
export type VisualReviewInput = Static<typeof VisualReviewInputSchema>;
