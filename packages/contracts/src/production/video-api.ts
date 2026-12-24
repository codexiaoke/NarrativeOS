import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';

export const SeedanceModelIdSchema = Type.Union([
  Type.Literal('doubao-seedance-2-0-260128'), Type.Literal('doubao-seedance-2-0-fast-260128'),
  Type.Literal('doubao-seedance-2-0-mini-260615'), Type.Literal('doubao-seedance-2-5-260628'), Type.Literal('doubao‑seedance‑2‑5‑260628'),
]);
export const VideoApiSelectionSchema = Type.Object({
  provider: Type.Literal('autodl'), modelId: SeedanceModelIdSchema,
  resolution: Type.Union([Type.Literal('480p'), Type.Literal('720p'), Type.Literal('1080p')]),
  ratio: Type.Union([Type.Literal('16:9'), Type.Literal('9:16'), Type.Literal('1:1'), Type.Literal('4:3'), Type.Literal('3:4'), Type.Literal('21:9'), Type.Literal('adaptive')]),
  generateAudio: Type.Boolean(), watermark: Type.Boolean(),
}, { additionalProperties: false });
export type VideoApiSelection = Static<typeof VideoApiSelectionSchema>;
export const VideoApiCatalogInputSchema = Type.Object({}, { additionalProperties: false });
export const VideoApiCatalogOutputSchema = Type.Object({ providers: Type.Array(Type.Object({
  provider: Type.Literal('autodl'), name: Type.String(), configured: Type.Boolean(), enabled: Type.Boolean(),
  maxConcurrent: Type.Integer({ minimum: 1, maximum: 8 }),
  documentationUrl: Type.String(), supportsCancellation: Type.Literal(false), supportsReconciliation: Type.Literal(false),
  models: Type.Array(Type.Object({ modelId: SeedanceModelIdSchema, name: Type.String(),
    inputModes: Type.Array(Type.Union([Type.Literal('text_to_video'), Type.Literal('reference_images')])),
    resolutions: Type.Array(VideoApiSelectionSchema.properties.resolution), ratios: Type.Array(VideoApiSelectionSchema.properties.ratio),
    maxImages: Type.Integer(), imageSlotPattern: Type.Literal('image:1…image:N'),
    duration: Type.Object({ minimum: Type.Number(), maximum: Type.Number(), integer: Type.Boolean() }, { additionalProperties: false }),
  }, { additionalProperties: false })),
}, { additionalProperties: false })) }, { additionalProperties: false });
export type VideoApiCatalogOutput = Static<typeof VideoApiCatalogOutputSchema>;

export const VideoJobReconcileInputSchema = Type.Object({ scopeRef: ReferenceSchema, jobRef: ReferenceSchema,
  expectedJobVersion: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  providerTaskId: Type.String({ pattern: '^[a-zA-Z0-9_-]{1,128}$' }),
  note: Type.String({ minLength: 1, maxLength: 2000, description: '用户从 AutoDL 调用记录核对此任务编号的依据。不能猜测编号。' }),
}, { additionalProperties: false });
export type VideoJobReconcileInput = Static<typeof VideoJobReconcileInputSchema>;
