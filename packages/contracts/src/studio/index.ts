import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { AssetRecordSchema, CreativeSourceSchema, ImageSourceSchema, ReferenceStandardSchema, SceneViewsSchema, ImagePreparationSchema } from '../media/index.js';

export const VisualKindSchema = Type.Union([Type.Literal('prop'), Type.Literal('scene'), Type.Literal('storyboard')]);
export const VisualSubjectSchema = Type.Object({
  subjectRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), kind: VisualKindSchema,
  anchorRef: ReferenceSchema, anchorFingerprint: ReferenceSchema,
  blockRef: Type.Optional(ReferenceSchema), name: Type.String({ minLength: 1, maxLength: 200 }),
  description: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VisualPromptSchema = Type.Object({
  sceneViews: Type.Optional(SceneViewsSchema), preparation: Type.Optional(ImagePreparationSchema),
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
export const StudioReadInputSchema = Type.Object({ scopeRef: ReferenceSchema }, { additionalProperties: false });
const ReviewReasonSchema = Type.Union([
  Type.Literal('source_changed'), Type.Literal('design_changed'), Type.Literal('prompt_changed'),
]);
export const StudioReadOutputSchema = Type.Object({ ...StudioStateSchema.properties,
  narrativeRevision: ReferenceSchema, referenceStandard: ReferenceStandardSchema,
  promptPreparations: Type.Array(Type.Object({ promptRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), preparation: ImagePreparationSchema }, { additionalProperties: false })),
  subjectReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(ReviewReasonSchema) }, { additionalProperties: false })),
  candidateReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(ReviewReasonSchema) }, { additionalProperties: false })),
}, { additionalProperties: false });
export type StudioReadOutput = Static<typeof StudioReadOutputSchema>;
const WriteBase = { scopeRef: ReferenceSchema, expectedStudioRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const VisualSubjectSaveInputSchema = Type.Object({ ...WriteBase, subjectRef: Type.Optional(ReferenceSchema),
  kind: VisualKindSchema, anchorRef: ReferenceSchema, blockRef: Type.Optional(ReferenceSchema),
  name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VisualPromptSaveInputSchema = Type.Object({ ...WriteBase, sceneViews: Type.Optional(SceneViewsSchema), subjectRef: ReferenceSchema, promptRef: Type.Optional(ReferenceSchema),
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
export const StudioWriteOutputSchema = Type.Object({ preparation: Type.Optional(ImagePreparationSchema), revision: ReferenceSchema, ref: ReferenceSchema,
  version: Type.Optional(Type.Integer({ minimum: 1 })), replayed: Type.Boolean(),
}, { additionalProperties: false });
export type StudioWriteOutput = Static<typeof StudioWriteOutputSchema>;
export type VisualSubjectSaveInput = Static<typeof VisualSubjectSaveInputSchema>;
export type VisualPromptSaveInput = Static<typeof VisualPromptSaveInputSchema>;
export type VisualImportInput = Static<typeof VisualImportInputSchema>;
export type VisualAdoptInput = Static<typeof VisualAdoptInputSchema>;
export type VisualReviewInput = Static<typeof VisualReviewInputSchema>;
