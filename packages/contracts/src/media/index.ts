import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';

export const ImagePurposeSchema = Type.Union([
  Type.Literal('face_closeup'), Type.Literal('full_body'), Type.Literal('side_profile'),
  Type.Literal('expression'), Type.Literal('outfit'), Type.Literal('action_pose'),
]);
export const ImageFramingSchema = Type.Union([
  Type.Literal('head_and_shoulders'), Type.Literal('head_to_toe'), Type.Literal('detail_crop'),
]);
export const CreativeSourceSchema = Type.Object({
  kind: Type.Union([Type.Literal('user'), Type.Literal('ai')]),
  note: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export const ImageSourceSchema = Type.Object({
  kind: Type.Union([Type.Literal('user_import'), Type.Literal('client_generated')]),
  client: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
  model: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  note: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
}, { additionalProperties: false });

export const LookRecordSchema = Type.Object({ lookRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), characterRef: ReferenceSchema,
  characterRevision: ReferenceSchema, name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.String({ minLength: 1, maxLength: 8000 }),
  source: CreativeSourceSchema, createdAt: Type.String() }, { additionalProperties: false });
export const AssetRequirementRecordSchema = Type.Object({ requirementRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  characterRef: ReferenceSchema, characterRevision: ReferenceSchema, lookRef: ReferenceSchema, lookVersion: Type.Integer({ minimum: 1 }),
  purpose: ImagePurposeSchema, brief: Type.String({ minLength: 1, maxLength: 4000 }), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const ImagePromptRecordSchema = Type.Object({ promptRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  requirementRef: ReferenceSchema, requirementVersion: Type.Integer({ minimum: 1 }), lookRef: ReferenceSchema,
  lookVersion: Type.Integer({ minimum: 1 }), characterRef: ReferenceSchema, characterRevision: ReferenceSchema,
  purpose: ImagePurposeSchema, framing: ImageFramingSchema,
  focus: Type.String({ minLength: 1, maxLength: 2000 }), text: Type.String({ minLength: 1, maxLength: 8000 }),
  source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const AssetRecordSchema = Type.Object({ assetRef: ReferenceSchema, sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  mimeType: Type.Union([Type.Literal('image/png'), Type.Literal('image/jpeg'), Type.Literal('image/webp')]),
  width: Type.Integer({ minimum: 1 }), height: Type.Integer({ minimum: 1 }), sizeBytes: Type.Integer({ minimum: 1 }),
  source: ImageSourceSchema, createdAt: Type.String(),
  reusedFrom: Type.Optional(Type.Object({ projectRef: ReferenceSchema, scopeRef: ReferenceSchema, collection: Type.Union([Type.Literal('character'), Type.Literal('studio')]),
    candidateRef: ReferenceSchema, assetRef: ReferenceSchema, stateRevision: ReferenceSchema, note: Type.String({ minLength: 1, maxLength: 2000 }),
  }, { additionalProperties: false })),
}, { additionalProperties: false });
export const AssetCandidateRecordSchema = Type.Object({ candidateRef: ReferenceSchema, requirementRef: ReferenceSchema,
  requirementVersion: Type.Integer({ minimum: 1 }), assetRef: ReferenceSchema, promptRef: Type.Optional(ReferenceSchema),
  promptVersion: Type.Optional(Type.Integer({ minimum: 1 })), characterRef: ReferenceSchema, characterRevision: ReferenceSchema,
  lookRef: ReferenceSchema, lookVersion: Type.Integer({ minimum: 1 }), createdAt: Type.String(),
}, { additionalProperties: false });
export const AssetAdoptionRecordSchema = Type.Object({ adoptionRef: ReferenceSchema, requirementRef: ReferenceSchema,
  candidateRef: ReferenceSchema, clientId: ReferenceSchema, createdAt: Type.String() }, { additionalProperties: false });
export const AssetReviewRecordSchema = Type.Object({ reviewRef: ReferenceSchema, candidateRef: ReferenceSchema,
  characterRevision: ReferenceSchema, lookVersion: Type.Integer({ minimum: 1 }),
  requirementVersion: Type.Integer({ minimum: 1 }), promptVersion: Type.Optional(Type.Integer({ minimum: 1 })),
  note: Type.String({ minLength: 1, maxLength: 2000 }), clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const MediaStateSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  looks: Type.Array(LookRecordSchema), requirements: Type.Array(AssetRequirementRecordSchema), prompts: Type.Array(ImagePromptRecordSchema),
  assets: Type.Array(AssetRecordSchema), candidates: Type.Array(AssetCandidateRecordSchema), adoptions: Type.Array(AssetAdoptionRecordSchema),
  reviews: Type.Optional(Type.Array(AssetReviewRecordSchema)),
}, { additionalProperties: false });
export type MediaState = Static<typeof MediaStateSchema>;
export type AssetRecord = Static<typeof AssetRecordSchema>;

const WriteBase = { scopeRef: ReferenceSchema, expectedMediaRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const LookSaveInputSchema = Type.Object({ ...WriteBase, characterRef: ReferenceSchema, lookRef: Type.Optional(ReferenceSchema),
  name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const RequirementSaveInputSchema = Type.Object({ ...WriteBase, lookRef: ReferenceSchema, requirementRef: Type.Optional(ReferenceSchema),
  purpose: ImagePurposeSchema, brief: Type.String({ minLength: 1, maxLength: 4000 }), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const ImagePromptSaveInputSchema = Type.Object({ ...WriteBase, requirementRef: ReferenceSchema, promptRef: Type.Optional(ReferenceSchema),
  framing: ImageFramingSchema, focus: Type.String({ minLength: 1, maxLength: 2000 }),
  text: Type.String({ minLength: 1, maxLength: 8000 }), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const ImagePrepareInputSchema = Type.Object({ ...WriteBase, characterRef: ReferenceSchema,
  look: Type.Union([
    Type.Object({ mode: Type.Literal('reuse'), lookRef: ReferenceSchema }, { additionalProperties: false }),
    Type.Object({ mode: Type.Literal('save'), lookRef: Type.Optional(ReferenceSchema), name: LookSaveInputSchema.properties.name,
      description: LookSaveInputSchema.properties.description }, { additionalProperties: false }),
  ]),
  requirement: Type.Object({ requirementRef: Type.Optional(ReferenceSchema), purpose: ImagePurposeSchema,
    brief: RequirementSaveInputSchema.properties.brief }, { additionalProperties: false }),
  prompt: Type.Object({ promptRef: Type.Optional(ReferenceSchema), framing: ImageFramingSchema,
    focus: ImagePromptSaveInputSchema.properties.focus, text: ImagePromptSaveInputSchema.properties.text }, { additionalProperties: false }),
  source: CreativeSourceSchema,
}, { additionalProperties: false });
export const ImagePrepareOutputSchema = Type.Object({ revision: ReferenceSchema, ref: ReferenceSchema, replayed: Type.Boolean(),
  prepared: Type.Object({ lookRef: ReferenceSchema, lookVersion: Type.Integer({ minimum: 1 }),
    requirementRef: ReferenceSchema, requirementVersion: Type.Integer({ minimum: 1 }),
    promptRef: ReferenceSchema, promptVersion: Type.Integer({ minimum: 1 }) }, { additionalProperties: false }),
}, { additionalProperties: false });
export type ImagePrepareInput = Static<typeof ImagePrepareInputSchema>;
export type ImagePrepareOutput = Static<typeof ImagePrepareOutputSchema>;
export const AssetImportInputSchema = Type.Object({ ...WriteBase, requirementRef: ReferenceSchema, promptRef: Type.Optional(ReferenceSchema),
  declaredMimeType: Type.Union([Type.Literal('image/png'), Type.Literal('image/jpeg'), Type.Literal('image/webp')]),
  dataBase64: Type.String({ minLength: 1, maxLength: 22_000_000 }), source: ImageSourceSchema,
}, { additionalProperties: false });
export const AssetAdoptInputSchema = Type.Object({ ...WriteBase, requirementRef: ReferenceSchema, candidateRef: ReferenceSchema }, { additionalProperties: false });
export const AssetReviewInputSchema = Type.Object({ ...WriteBase, candidateRef: ReferenceSchema,
  note: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export const MediaWriteOutputSchema = Type.Object({ revision: ReferenceSchema, ref: ReferenceSchema, version: Type.Optional(Type.Integer({ minimum: 1 })), replayed: Type.Boolean() }, { additionalProperties: false });
export const MediaReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, characterRef: ReferenceSchema,
  lookRef: Type.Optional(ReferenceSchema), requirementRef: Type.Optional(ReferenceSchema), candidateRef: Type.Optional(ReferenceSchema),
  detail: Type.Optional(Type.Union([Type.Literal('current'), Type.Literal('full')], { description: '默认 current 只读最新造型、需求及采用；full 展开历史版本。' })),
  includePrompts: Type.Optional(Type.Boolean({ description: '默认不附提示词正文；detail=full 默认附带。' })),
}, { additionalProperties: false });
export type MediaReadInput = Static<typeof MediaReadInputSchema>;
export const ImagePreviewInputSchema = Type.Object({ scopeRef: ReferenceSchema, assetRef: ReferenceSchema,
  kind: Type.Union([Type.Literal('character'), Type.Literal('studio')]),
}, { additionalProperties: false });
export const ImagePreviewOutputSchema = Type.Object({ assetRef: ReferenceSchema,
  kind: Type.Union([Type.Literal('character'), Type.Literal('studio')]),
  mimeType: AssetRecordSchema.properties.mimeType, width: Type.Integer({ minimum: 1 }),
  height: Type.Integer({ minimum: 1 }), sizeBytes: Type.Integer({ minimum: 1 }),
}, { additionalProperties: false });
export const ReviewItemSchema = Type.Object({ ref: ReferenceSchema, reasons: Type.Array(Type.Union([
  Type.Literal('character_changed'), Type.Literal('look_changed'), Type.Literal('requirement_changed'), Type.Literal('prompt_changed'),
])) }, { additionalProperties: false });
export const MediaReadOutputSchema = Type.Object({ ...MediaStateSchema.properties, narrativeRevision: ReferenceSchema,
  historyIncluded: Type.Boolean(), promptsIncluded: Type.Boolean(), promptCount: Type.Integer({ minimum: 0 }),
  requirementReviews: Type.Array(ReviewItemSchema), promptReviews: Type.Array(ReviewItemSchema), candidateReviews: Type.Array(ReviewItemSchema),
}, { additionalProperties: false });
export const ConnectedMediaReadOutputSchema = Type.Omit(MediaReadOutputSchema, ['historyIncluded', 'promptsIncluded', 'promptCount']);
export type MediaReadOutput = Static<typeof MediaReadOutputSchema>;
export type LookSaveInput = Static<typeof LookSaveInputSchema>;
export type RequirementSaveInput = Static<typeof RequirementSaveInputSchema>;
export type ImagePromptSaveInput = Static<typeof ImagePromptSaveInputSchema>;
export type AssetImportInput = Static<typeof AssetImportInputSchema>;
export type AssetAdoptInput = Static<typeof AssetAdoptInputSchema>;
export type AssetReviewInput = Static<typeof AssetReviewInputSchema>;
export type MediaWriteOutput = Static<typeof MediaWriteOutputSchema>;
