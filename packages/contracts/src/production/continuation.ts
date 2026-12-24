import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { CreativeSourceSchema } from '../media/index.js';

const hash = Type.String({ pattern: '^[a-f0-9]{64}$' });
const seconds = Type.Number({ minimum: 0, maximum: 600 });
const positiveSeconds = Type.Number({ exclusiveMinimum: 0, maximum: 15 });
const dtype = Type.Union([Type.Literal('F32'), Type.Literal('F16'), Type.Literal('BF16')]);
const shape = (rank: number) => Type.Array(Type.Integer({ minimum: 1, maximum: 1_000_000 }), { minItems: rank, maxItems: rank });

export const H3LatentMetadataSchema = Type.Object({
  format: Type.Literal('narrativeos-h3-av-v1'), sha256: hash,
  sizeBytes: Type.Integer({ minimum: 1, maximum: 512 * 1024 * 1024 }),
  video: Type.Object({ dtype, shape: shape(5), frameCount: Type.Integer({ minimum: 1 }), frameRate: Type.Literal(24),
    durationSeconds: Type.Number({ exclusiveMinimum: 0 }), width: Type.Integer({ minimum: 1 }), height: Type.Integer({ minimum: 1 }),
  }, { additionalProperties: false }),
  audio: Type.Object({ dtype, shape: shape(4), latentFrames: Type.Integer({ minimum: 1 }), latentFrameRate: Type.Literal(40),
    durationSeconds: Type.Number({ exclusiveMinimum: 0 }),
  }, { additionalProperties: false }),
}, { additionalProperties: false });
export type H3LatentMetadata = Static<typeof H3LatentMetadataSchema>;

export const ContinuationSelectionSchema = Type.Object({
  slotId: ReferenceSchema, sourceJobRef: ReferenceSchema, artifactFilename: Type.Literal('latent.safetensors'), sha256: hash,
  sourceEndSeconds: positiveSeconds, contextSeconds: positiveSeconds,
  newContentStartSeconds: seconds, newContentDurationSeconds: positiveSeconds,
  redrawStrength: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  note: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export type ContinuationSelection = Static<typeof ContinuationSelectionSchema>;
export const ContinuationRecordSchema = Type.Object({
  ...ContinuationSelectionSchema.properties,
  strategy: Type.Union([Type.Literal('guide'), Type.Literal('masked'), Type.Literal('guide_redraw')]),
  sourcePlanRef: ReferenceSchema, sourcePlanVersion: Type.Integer({ minimum: 1 }),
  sourceWorkflowRef: ReferenceSchema, sourceWorkflowVersion: Type.Integer({ minimum: 1 }), sourceWorkflowGraphHash: ReferenceSchema,
  sourceVideoSha256: hash, sourceArtifactSizeBytes: Type.Integer({ minimum: 1, maximum: 512 * 1024 * 1024 }),
  sourceAdoptionJobRef: Type.Optional(ReferenceSchema),
}, { additionalProperties: false });
export type ContinuationRecord = Static<typeof ContinuationRecordSchema>;

export const ConnectionIntentSchema = Type.Object({
  kind: Type.Union([Type.Literal('continuous'), Type.Literal('same_scene_cut'), Type.Literal('new_scene'), Type.Literal('audio_bridge')]),
  note: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });

export const LatentInspectInputSchema = Type.Object({ scopeRef: ReferenceSchema, jobRef: ReferenceSchema }, { additionalProperties: false });
export const LatentInspectOutputSchema = Type.Object({
  scopeRef: ReferenceSchema, jobRef: ReferenceSchema, planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }),
  workflowRef: ReferenceSchema, workflowVersion: Type.Integer({ minimum: 1 }), workflowGraphHash: ReferenceSchema,
  sourceVideoSha256: hash, artifactFilename: Type.Literal('latent.safetensors'),
  status: Type.Union([Type.Literal('available'), Type.Literal('missing'), Type.Literal('unsupported'), Type.Literal('corrupt')]),
  message: Type.String({ minLength: 1, maxLength: 1000 }), metadata: Type.Optional(H3LatentMetadataSchema),
  actualVideo: Type.Optional(Type.Object({ durationSeconds: Type.Number({ exclusiveMinimum: 0 }), frameRate: Type.Number({ minimum: 0 }),
    width: Type.Integer({ minimum: 1 }), height: Type.Integer({ minimum: 1 }),
  }, { additionalProperties: false })),
  executedApiSha256: Type.Optional(hash), sourceNeedsReview: Type.Boolean(),
  lineageTruncated: Type.Optional(Type.Boolean({ description: '来源链展示最多200段；true表示仍有未列出的祖先。技术依赖核对仍覆盖完整可达来源。' })),
  lineage: Type.Array(Type.Object({ jobRef: ReferenceSchema, planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }),
    sha256: hash, sourceEndSeconds: positiveSeconds, contextSeconds: positiveSeconds,
  }, { additionalProperties: false }), { maxItems: 200 }),
}, { additionalProperties: false });
export type LatentInspectInput = Static<typeof LatentInspectInputSchema>;
export type LatentInspectOutput = Static<typeof LatentInspectOutputSchema>;

export const ContinuationSourceReviewRecordSchema = Type.Object({
  reviewRef: ReferenceSchema, targetPlanRef: ReferenceSchema, targetPlanVersion: Type.Integer({ minimum: 1 }),
  sourceJobRef: ReferenceSchema, artifactSha256: hash, sourceDependencyFingerprint: hash,
  decision: Type.Union([Type.Literal('reuse'), Type.Literal('reject')]), note: Type.String({ minLength: 1, maxLength: 2000 }),
  source: CreativeSourceSchema, clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const ContinuationSourceReviewSaveInputSchema = Type.Object({
  scopeRef: ReferenceSchema, expectedProductionRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  targetPlanRef: ReferenceSchema, expectedPlanVersion: Type.Integer({ minimum: 1 }),
  sourceJobRef: ReferenceSchema, artifactSha256: hash,
  decision: ContinuationSourceReviewRecordSchema.properties.decision, note: ContinuationSourceReviewRecordSchema.properties.note,
  source: CreativeSourceSchema,
}, { additionalProperties: false });
export type ContinuationSourceReviewRecord = Static<typeof ContinuationSourceReviewRecordSchema>;
export type ContinuationSourceReviewSaveInput = Static<typeof ContinuationSourceReviewSaveInputSchema>;

const unchangedSampling = { schemaVersion: Type.Literal(1), modelModified: Type.Literal(false), samplerModified: Type.Literal(false), qualityAccepted: Type.Literal(false) };
export const ContinuationRuntimeReportSchema = Type.Union([
  Type.Object({ ...unchangedSampling, strategy: ContinuationRecordSchema.properties.strategy,
    implementation: Type.Union([Type.Literal('native-guide'), Type.Literal('native-guide-with-static-av-noise-mask')]),
    sourceEndFrames: Type.Integer({ minimum: 1 }), sourceStartFrames: Type.Integer({ minimum: 0 }),
    contextFrames: Type.Integer({ minimum: 1 }), contextVideoTokens: Type.Integer({ minimum: 1 }),
    sourceAudioStart: Type.Integer({ minimum: 0 }), sourceAudioEnd: Type.Integer({ minimum: 1 }), contextAudioTokens: Type.Integer({ minimum: 1 }),
    targetFrameCount: Type.Integer({ minimum: 1 }), newContentStartSeconds: seconds, newContentDurationSeconds: positiveSeconds,
    redrawStrength: Type.Number({ minimum: 0, maximum: 1 }), pixelFallbackUsed: Type.Literal(false),
  }, { additionalProperties: false }),
  Type.Object({ ...unchangedSampling, strategy: Type.Literal('independent'), sourceStatus: Type.Literal('empty') }, { additionalProperties: false }),
]);
export type ContinuationRuntimeReport = Static<typeof ContinuationRuntimeReportSchema>;
