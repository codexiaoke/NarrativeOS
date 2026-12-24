import { VideoApiSelectionSchema } from './video-api.js';
export { OutputPackManifestSchema, type OutputPackManifest } from './output-pack.js';
import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { CreativeSourceSchema, ImageSourceSchema } from '../media/index.js';
import { SequencePostSchema, SequencePostInputSchema, SequenceSoundCueSchema, PreviewImageInputSchema, PreviewImageSchema, SequenceRehearsalInputSchema, SequenceRehearsalSchema } from '../sequences/index.js';
export { SequenceSoundCueSchema } from '../sequences/index.js';
import { FilmExportRecordSchema, FilmExportSummarySchema } from '../films/index.js';
import { VideoPacingSchema, VideoPacingSummarySchema } from './pacing.js';
import { VideoRevisionRecordSchema, VideoRevisionReviewRecordSchema } from './reviews.js';
export { VideoPacingSchema, VideoPacingSummarySchema, type VideoPacing, type VideoPacingSummary } from './pacing.js';
import { ContinuationSelectionSchema, ContinuationRecordSchema, ConnectionIntentSchema, ContinuationSourceReviewRecordSchema } from './continuation.js';
import { ContinuationRuntimeReportSchema } from './continuation.js';
import { ContinuationDependencyInputSchema, QueuedContinuationRecordSchema } from './continuation-queue.js';
export { ContinuationDependencyInputSchema, QueuedContinuationWindowSchema, QueuedContinuationRecordSchema,
  type ContinuationDependencyInput, type QueuedContinuationWindow, type QueuedContinuationRecord } from './continuation-queue.js';
export { H3LatentMetadataSchema, ContinuationSelectionSchema, ContinuationRecordSchema, ConnectionIntentSchema,
  LatentInspectInputSchema, LatentInspectOutputSchema,
  ContinuationSourceReviewRecordSchema, ContinuationSourceReviewSaveInputSchema,
  type ContinuationSourceReviewRecord, type ContinuationSourceReviewSaveInput,
  ContinuationRuntimeReportSchema, type ContinuationRuntimeReport,
  type H3LatentMetadata, type ContinuationSelection, type ContinuationRecord, type LatentInspectInput, type LatentInspectOutput } from './continuation.js';

const NodeId = Type.String({ minLength: 1, maxLength: 128 });
export const WorkflowPortSchema = Type.Object({ nodeId: NodeId, inputName: Type.String({ minLength: 1, maxLength: 128 }),
  jsonPath: Type.Optional(Type.Array(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Integer({ minimum: 0, maximum: 10000 })]),
    { minItems: 1, maxItems: 16 })),
}, { additionalProperties: false });
export const WorkflowGraphSchema = Type.Record(Type.String(), Type.Object({ class_type: Type.String({ minLength: 1 }),
  inputs: Type.Record(Type.String(), Type.Unknown()), _meta: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
}, { additionalProperties: true }), { minProperties: 1, maxProperties: 500 });
export type WorkflowGraph = Static<typeof WorkflowGraphSchema>;
export const ImageSlotSchema = Type.Object({ slotId: ReferenceSchema, label: Type.String({ minLength: 1, maxLength: 120 }),
  role: Type.Union([Type.Literal('character'), Type.Literal('prop'), Type.Literal('scene'), Type.Literal('storyboard'), Type.Literal('other')]),
  port: WorkflowPortSchema, mirrorPorts: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })),
  shotSlotId: Type.Optional(ReferenceSchema),
  optional: Type.Optional(Type.Boolean({ description: '可选图片：未提供时保留原图空输入；标准LoadImage仅连接H3可选参考容器时，提交副本跳过该支路，不沿用默认图片。原始图保留。省略表示必填。' })),
}, { additionalProperties: false });
export const ReferenceMediaKindSchema = Type.Union([Type.Literal('audio'), Type.Literal('video')]);
export const ReferenceMediaMimeSchema = Type.Union([Type.Literal('audio/wav'), Type.Literal('audio/mpeg'), Type.Literal('video/mp4')]);
export const ReferenceMediaRecordSchema = Type.Object({ assetRef: ReferenceSchema, kind: ReferenceMediaKindSchema,
  label: Type.String({ minLength: 1, maxLength: 200 }), sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  mimeType: ReferenceMediaMimeSchema, sizeBytes: Type.Integer({ minimum: 1 }), source: ImageSourceSchema, createdAt: Type.String(),
  reusedFrom: Type.Optional(Type.Object({ projectRef: ReferenceSchema, scopeRef: ReferenceSchema, assetRef: ReferenceSchema, stateRevision: ReferenceSchema,
    collection: Type.Optional(Type.Union([Type.Literal('reference'), Type.Literal('generated')])), jobRef: Type.Optional(ReferenceSchema),
    sourceNeedsReview: Type.Optional(Type.Boolean()),
    note: Type.String({ minLength: 1, maxLength: 2000 }),
  }, { additionalProperties: false })),
}, { additionalProperties: false });
export const VoiceIdentitySchema = Type.Object({ voiceRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), characterRef: ReferenceSchema,
  characterRevision: ReferenceSchema, label: Type.String({ minLength: 1, maxLength: 200 }), description: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
  referenceAudioRefs: Type.Array(ReferenceSchema, { maxItems: 8, uniqueItems: true }), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export type VoiceIdentity = Static<typeof VoiceIdentitySchema>;
export const ReferenceMediaSlotSchema = Type.Object({ slotId: ReferenceSchema, label: Type.String({ minLength: 1, maxLength: 120 }),
  kind: ReferenceMediaKindSchema, port: WorkflowPortSchema,
  mirrorPorts: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })), shotSlotId: Type.Optional(ReferenceSchema),
  optional: Type.Optional(Type.Boolean({ description: '不提供参考时保留原图空输入；原图须已支持空输入。省略表示必填。' })),
}, { additionalProperties: false });
export const ShotPromptSlotSchema = Type.Object({ slotId: ReferenceSchema, label: Type.String({ minLength: 1, maxLength: 120 }),
  port: WorkflowPortSchema, mirrorPorts: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })),
  negativePort: Type.Optional(WorkflowPortSchema), negativeMirrors: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })),
  startFramesPort: WorkflowPortSchema, lengthFramesPort: WorkflowPortSchema,
}, { additionalProperties: false });
export const ShotPromptJoinSchema = Type.Object({ port: WorkflowPortSchema,
  separator: Type.String({ minLength: 1, maxLength: 8 }),
}, { additionalProperties: false });
export const DurationControlSchema = Type.Object({ port: WorkflowPortSchema,
  unit: Type.Union([Type.Literal('seconds'), Type.Literal('frames')]),
  minimum: Type.Number({ exclusiveMinimum: 0, maximum: 600 }), maximum: Type.Number({ exclusiveMinimum: 0, maximum: 600 }),
  integer: Type.Boolean(),
}, { additionalProperties: false });
export const LatentSlotSchema = Type.Object({ slotId: ReferenceSchema, label: Type.String({ minLength: 1, maxLength: 120 }),
  format: Type.Literal('narrativeos-h3-av-v1'), port: WorkflowPortSchema, sha256Port: WorkflowPortSchema,
  mirrorPorts: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })), optional: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });
export const ContinuationControlsSchema = Type.Object({
  strategy: ContinuationRecordSchema.properties.strategy,
  unit: Type.Union([Type.Literal('seconds'), Type.Literal('frames')]),
  sourceEndPort: WorkflowPortSchema, contextPort: WorkflowPortSchema,
  strategyPort: Type.Optional(WorkflowPortSchema), redrawPort: Type.Optional(WorkflowPortSchema),
  reportNodeId: Type.Optional(NodeId),
}, { additionalProperties: false });
export const WorkflowRecordSchema = Type.Object({ workflowRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  name: Type.String({ minLength: 1, maxLength: 200 }), graph: WorkflowGraphSchema, graphHash: ReferenceSchema,
  importedFileName: Type.Optional(Type.String({ minLength: 1, maxLength: 255 })),
  sourcePath: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })),
  sourceHash: Type.Optional(ReferenceSchema), sourceDefinition: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  presetSource: Type.Optional(Type.Object({ presetRef: ReferenceSchema, presetVersion: ReferenceSchema,
    applicationUuid: ReferenceSchema, applicationVersion: ReferenceSchema,
    apiSha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), mappingSha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  }, { additionalProperties: false })),
  promptPort: WorkflowPortSchema, promptMirrors: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })),
  globalPromptPort: Type.Optional(WorkflowPortSchema), negativePort: Type.Optional(WorkflowPortSchema),
  negativeMirrors: Type.Optional(Type.Array(WorkflowPortSchema, { maxItems: 32 })),
  durationControl: Type.Optional(DurationControlSchema),
  imageSlots: Type.Array(ImageSlotSchema, { maxItems: 32 }),
  referenceMediaSlots: Type.Optional(Type.Array(ReferenceMediaSlotSchema, { maxItems: 32 })),
  latentSlots: Type.Optional(Type.Array(LatentSlotSchema, { minItems: 1, maxItems: 1 })),
  continuationControls: Type.Optional(ContinuationControlsSchema),
  shotPromptSlots: Type.Optional(Type.Array(ShotPromptSlotSchema, { minItems: 2, maxItems: 32 })),
  shotPromptJoin: Type.Optional(ShotPromptJoinSchema),
  frameRatePort: Type.Optional(WorkflowPortSchema), totalFramesPort: Type.Optional(WorkflowPortSchema),
  outputNodeId: NodeId, outputPackNodeId: Type.Optional(NodeId), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const ShotRecordSchema = Type.Object({ shotRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  sceneRef: ReferenceSchema, blockRefs: Type.Array(ReferenceSchema, { minItems: 1, maxItems: 20, uniqueItems: true }),
  narrativeFingerprint: ReferenceSchema, title: Type.String({ minLength: 1, maxLength: 200 }),
  action: Type.String({ minLength: 1, maxLength: 4000 }), camera: Type.String({ minLength: 1, maxLength: 2000 }),
  durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 30 }),
  characterRefs: Type.Array(ReferenceSchema, { maxItems: 20, uniqueItems: true }),
  spatialLayoutRef: Type.Optional(ReferenceSchema), spatialLayoutVersion: Type.Optional(Type.Integer({ minimum: 1 })),
  visualSubjectRefs: Type.Array(ReferenceSchema, { maxItems: 30, uniqueItems: true }), source: CreativeSourceSchema,
  createdAt: Type.String(),
}, { additionalProperties: false });
export const SpatialLayoutRecordSchema = Type.Object({ layoutRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  locationRef: ReferenceSchema, locationRevision: ReferenceSchema,
  name: Type.String({ minLength: 1, maxLength: 200 }),
  fixedFacts: Type.Array(Type.String({ minLength: 1, maxLength: 500 }), { minItems: 1, maxItems: 30 }),
  source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VideoPromptRecordSchema = Type.Object({ promptRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  deletedAt: Type.Optional(Type.String({ description: '已删除的提示词仅保留供历史任务追溯，不再出现在当前提示词列表或用于新生成。' })),
  shotRef: ReferenceSchema, shotVersion: Type.Integer({ minimum: 1 }), positive: Type.String({ minLength: 1, maxLength: 8000 }),
  global: Type.Optional(Type.String({ minLength: 1, maxLength: 8000 })),
  negative: Type.Optional(Type.String({ maxLength: 4000 })),
  modelContext: Type.Optional(Type.Object({ modelId: Type.String({ minLength: 1, maxLength: 120 }),
    inputMode: Type.String({ minLength: 1, maxLength: 120 }),
    guidelineUrl: Type.Optional(Type.String({ pattern: '^https://', maxLength: 1000 })),
    guidelineRevision: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
  }, { additionalProperties: false })), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export type VideoPromptRecord = Static<typeof VideoPromptRecordSchema>;
export const ReferenceSelectionSchema = Type.Object({ slotId: ReferenceSchema,
  source: Type.Union([Type.Literal('character'), Type.Literal('studio')]), candidateRef: ReferenceSchema,
}, { additionalProperties: false });
export const ResolvedReferenceSchema = Type.Object({ ...ReferenceSelectionSchema.properties,
  assetRef: ReferenceSchema, sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  mimeType: Type.Union([Type.Literal('image/png'), Type.Literal('image/jpeg'), Type.Literal('image/webp')]),
}, { additionalProperties: false });
export const ReferenceMediaSelectionSchema = Type.Object({ slotId: ReferenceSchema, assetRef: ReferenceSchema, voiceRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false });
export const ResolvedReferenceMediaSchema = Type.Object({ ...ReferenceMediaSelectionSchema.properties,
  kind: ReferenceMediaKindSchema, sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), mimeType: ReferenceMediaMimeSchema,
  voiceVersion: Type.Optional(Type.Integer({ minimum: 1 })),
}, { additionalProperties: false });
const NativeTimelineEntrySchema = Type.Object({ shotRef: ReferenceSchema,
  startSeconds: Type.Number({ minimum: 0, maximum: 600 }),
  durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 600 }),
}, { additionalProperties: false });
export const VideoPlanRecordSchema = Type.Object({ planRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  shotRef: ReferenceSchema, shotVersion: Type.Integer({ minimum: 1 }), narrativeFingerprint: ReferenceSchema,
  promptRef: ReferenceSchema, promptVersion: Type.Integer({ minimum: 1 }), workflowRef: Type.Optional(ReferenceSchema),
  workflowVersion: Type.Optional(Type.Integer({ minimum: 1 })), api: Type.Optional(VideoApiSelectionSchema), references: Type.Array(ResolvedReferenceSchema, { maxItems: 32 }),
  mediaReferences: Type.Optional(Type.Array(ResolvedReferenceMediaSchema, { maxItems: 32 })),
  nativeTimeline: Type.Optional(Type.Array(Type.Object({ ...NativeTimelineEntrySchema.properties,
    shotVersion: Type.Integer({ minimum: 1 }), narrativeFingerprint: ReferenceSchema,
  }, { additionalProperties: false }), { minItems: 2, maxItems: 32 })),
  shotPrompts: Type.Optional(Type.Array(Type.Object({ slotId: ReferenceSchema, shotRef: ReferenceSchema,
    shotVersion: Type.Integer({ minimum: 1 }), narrativeFingerprint: ReferenceSchema, promptRef: ReferenceSchema,
    promptVersion: Type.Integer({ minimum: 1 }), durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 600 }),
  }, { additionalProperties: false }), { minItems: 2, maxItems: 32 })),
  generationDuration: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 600 })),
  generationMode: Type.Optional(Type.Union([Type.Literal('independent'), Type.Literal('latent_continuation')], { description: '生成前须明确独立生成或潜空间续接；未指定的历史方案与草稿仍可读取，但不能提交新任务。' })),
  continuation: Type.Optional(ContinuationRecordSchema), connectionIntent: Type.Optional(ConnectionIntentSchema),
  pacing: Type.Optional(VideoPacingSchema), createdAt: Type.String(),
}, { additionalProperties: false });
export const VideoJobStatusSchema = Type.Union([Type.Literal('queued'), Type.Literal('submitting'), Type.Literal('running'),
  Type.Literal('reconciling'), Type.Literal('collecting'), Type.Literal('succeeded'), Type.Literal('failed'), Type.Literal('cancelled')]);
export const VideoFileRecordSchema = Type.Object({ assetRef: ReferenceSchema, sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  mimeType: Type.Union([Type.Literal('video/mp4'), Type.Literal('video/webm')]), sizeBytes: Type.Integer({ minimum: 1 }), createdAt: Type.String(),
}, { additionalProperties: false });
export const VideoJobRecordSchema = Type.Object({ jobRef: ReferenceSchema, planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }),
  provider: Type.Optional(Type.Union([Type.Literal('comfyui'), Type.Literal('autodl')])),
  remoteVideoUrl: Type.Optional(Type.String({ maxLength: 8192 })),
  status: VideoJobStatusSchema, providerUrl: Type.String(), providerPromptId: Type.Optional(ReferenceSchema),
  apiReconciliation: Type.Optional(Type.Object({ linkedBy: ReferenceSchema, linkedAt: Type.String(), note: Type.String() }, { additionalProperties: false })),
  serverRef: Type.Optional(ReferenceSchema), serverName: Type.Optional(Type.String()),
  serverMaxConcurrent: Type.Optional(Type.Integer({ minimum: 1, maximum: 8 })),
  batchRef: Type.Optional(ReferenceSchema),
  dispatchAfterJobRef: Type.Optional(ReferenceSchema),
  continuationDependency: Type.Optional(QueuedContinuationRecordSchema),
  remoteOutput: Type.Optional(Type.Object({ filename: ReferenceSchema, subfolder: Type.String(), type: Type.String() }, { additionalProperties: false })),
  remotePack: Type.Optional(Type.Object({ filename: ReferenceSchema, subfolder: Type.String(), type: Type.String() }, { additionalProperties: false })),
  remoteContinuationReport: Type.Optional(ContinuationRuntimeReportSchema),
  remoteContinuationReportError: Type.Optional(Type.Union([Type.Literal('continuation_report_missing'), Type.Literal('continuation_report_invalid')])),
  outputArtifacts: Type.Optional(Type.Array(Type.Object({ filename: Type.String({ pattern: '^[a-zA-Z0-9_.-]+$', maxLength: 128 }),
    sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), sizeBytes: Type.Integer({ minimum: 1 }), mimeType: Type.String(),
  }, { additionalProperties: false }), { maxItems: 66 })),
  output: Type.Optional(VideoFileRecordSchema), errorCode: Type.Optional(Type.String()), stage: Type.String(),
  retryOfJobRef: Type.Optional(ReferenceSchema), cancelRequestedAt: Type.Optional(Type.String()),
  cancelAttemptedAt: Type.Optional(Type.String()),
  localClosure: Type.Optional(Type.Object({ closedAt: Type.String(), closedBy: Type.String(), reason: Type.String(),
    remoteStatus: Type.Literal('unconfirmed'), priorStatus: Type.Union([Type.Literal('running'), Type.Literal('reconciling')]),
  }, { additionalProperties: false })),
  statusHistory: Type.Optional(Type.Array(Type.Object({ status: VideoJobStatusSchema, enteredAt: Type.String() }, { additionalProperties: false }))),
  createdAt: Type.String(), updatedAt: Type.String(),
}, { additionalProperties: false });
export const VideoFeedbackDimensionSchema = Type.Union([
  Type.Literal('pacing'), Type.Literal('action'), Type.Literal('identity'), Type.Literal('skin'),
  Type.Literal('space'), Type.Literal('continuity'), Type.Literal('dialogue'), Type.Literal('sound_source'),
  Type.Literal('sound_effect'), Type.Literal('text_leakage'), Type.Literal('other'),
]);
export const VideoFeedbackRecordSchema = Type.Object({ feedbackRef: ReferenceSchema, jobRef: ReferenceSchema,
  dimension: VideoFeedbackDimensionSchema, atSeconds: Type.Optional(Type.Number({ minimum: 0, maximum: 600 })),
  description: Type.String({ minLength: 1, maxLength: 2000 }), source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const VideoAdoptionRecordSchema = Type.Object({ adoptionRef: ReferenceSchema, planRef: ReferenceSchema,
  planVersion: Type.Integer({ minimum: 1 }), jobRef: ReferenceSchema,
  note: Type.String({ minLength: 1, maxLength: 2000 }), clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
const SequenceClipSchema = Type.Object({ entryRef: ReferenceSchema, kind: Type.Literal('shot'), shotRef: ReferenceSchema,
  previewImage: Type.Optional(PreviewImageSchema),
  shotVersion: Type.Integer({ minimum: 1 }), jobRef: Type.Optional(ReferenceSchema),
  sourceInSeconds: Type.Number({ minimum: 0, maximum: 600 }), durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 60 }),
}, { additionalProperties: false });
const SequenceBlackSchema = Type.Object({ entryRef: ReferenceSchema, kind: Type.Literal('black'),
  durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 60 }),
}, { additionalProperties: false });
export const SequenceEntrySchema = Type.Union([SequenceClipSchema, SequenceBlackSchema]);
export const SequenceRecordSchema = Type.Object({ sequenceRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }),
  title: Type.String({ minLength: 1, maxLength: 200 }), entries: Type.Array(SequenceEntrySchema, { minItems: 1, maxItems: 80 }),
  soundCues: Type.Array(SequenceSoundCueSchema, { maxItems: 100 }),
  postProduction: Type.Optional(SequencePostSchema),
  rehearsal: Type.Optional(SequenceRehearsalSchema),
  source: CreativeSourceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export type SequenceRecord = Static<typeof SequenceRecordSchema>;
export const VideoBatchRecordSchema = Type.Object({ batchRef: ReferenceSchema, name: Type.String({ minLength: 1, maxLength: 200 }),
  executionOrder: Type.Optional(Type.Union([Type.Literal('ordered'), Type.Literal('unordered')])),
  items: Type.Array(Type.Object({ jobRef: ReferenceSchema, planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }) }, { additionalProperties: false }), { minItems: 1, maxItems: 50 }),
  source: CreativeSourceSchema, clientId: ReferenceSchema, createdAt: Type.String(),
}, { additionalProperties: false });
export const ProductionStateSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  shots: Type.Array(ShotRecordSchema), prompts: Type.Array(VideoPromptRecordSchema), workflows: Type.Array(WorkflowRecordSchema),
  plans: Type.Array(VideoPlanRecordSchema), jobs: Type.Array(VideoJobRecordSchema), sequences: Type.Array(SequenceRecordSchema),
  referenceMedia: Type.Optional(Type.Array(ReferenceMediaRecordSchema)),
  voiceIdentities: Type.Optional(Type.Array(VoiceIdentitySchema)),
  batches: Type.Optional(Type.Array(VideoBatchRecordSchema)),
  filmExports: Type.Optional(Type.Array(FilmExportRecordSchema)),
  spatialLayouts: Type.Optional(Type.Array(SpatialLayoutRecordSchema)),
  videoFeedbacks: Type.Optional(Type.Array(VideoFeedbackRecordSchema)),
  videoAdoptions: Type.Optional(Type.Array(VideoAdoptionRecordSchema)),
  videoRevisions: Type.Optional(Type.Array(VideoRevisionRecordSchema)),
  videoRevisionReviews: Type.Optional(Type.Array(VideoRevisionReviewRecordSchema)),
  continuationSourceReviews: Type.Optional(Type.Array(ContinuationSourceReviewRecordSchema)),
}, { additionalProperties: false });
export type ProductionState = Static<typeof ProductionStateSchema>;
export type VideoJobRecord = Static<typeof VideoJobRecordSchema>;
export type WorkflowRecord = Static<typeof WorkflowRecordSchema>;
export type VideoPlanRecord = Static<typeof VideoPlanRecordSchema>;
export const ProductionReadInputSchema = Type.Object({ scopeRef: ReferenceSchema }, { additionalProperties: false });
export const WorkflowSummarySchema = Type.Object({ ...Type.Omit(WorkflowRecordSchema, ['graph', 'sourceDefinition']).properties,
  libraryScope: Type.Optional(Type.Union([Type.Literal('project'), Type.Literal('global')])),
}, { additionalProperties: false });
export const ProductionReadOutputSchema = Type.Object({ ...ProductionStateSchema.properties,
  filmExports: Type.Array(FilmExportSummarySchema),
  workflows: Type.Array(WorkflowSummarySchema), narrativeRevision: ReferenceSchema,
  globalWorkflowRevision: Type.Optional(ReferenceSchema), defaultWorkflowRef: Type.Optional(ReferenceSchema),
  shotReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(Type.String()) }, { additionalProperties: false })),
  planReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(Type.String()) }, { additionalProperties: false })),
  pacingSummaries: Type.Optional(Type.Array(VideoPacingSummarySchema)),
  sequenceReviews: Type.Array(Type.Object({ ref: ReferenceSchema, reasons: Type.Array(Type.String()) }, { additionalProperties: false })),
}, { additionalProperties: false });
export type ProductionReadOutput = Static<typeof ProductionReadOutputSchema>;
const WriteBase = { scopeRef: ReferenceSchema, expectedProductionRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const ShotSaveInputSchema = Type.Object({ ...WriteBase, shotRef: Type.Optional(ReferenceSchema),
  sceneRef: ReferenceSchema, blockRefs: ShotRecordSchema.properties.blockRefs, title: ShotRecordSchema.properties.title,
  action: ShotRecordSchema.properties.action, camera: ShotRecordSchema.properties.camera,
  durationSeconds: ShotRecordSchema.properties.durationSeconds, characterRefs: ShotRecordSchema.properties.characterRefs,
  spatialLayoutRef: ShotRecordSchema.properties.spatialLayoutRef,
  visualSubjectRefs: ShotRecordSchema.properties.visualSubjectRefs, source: CreativeSourceSchema,
}, { additionalProperties: false });
export const SpatialLayoutSaveInputSchema = Type.Object({ ...WriteBase, layoutRef: Type.Optional(ReferenceSchema),
  locationRef: ReferenceSchema, name: SpatialLayoutRecordSchema.properties.name,
  fixedFacts: SpatialLayoutRecordSchema.properties.fixedFacts, source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VideoPromptSaveInputSchema = Type.Object({ ...WriteBase, promptRef: Type.Optional(ReferenceSchema), shotRef: ReferenceSchema,
  positive: VideoPromptRecordSchema.properties.positive, global: VideoPromptRecordSchema.properties.global,
  negative: VideoPromptRecordSchema.properties.negative, modelContext: VideoPromptRecordSchema.properties.modelContext,
  source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VideoPromptDeleteInputSchema = Type.Object({ ...WriteBase, promptRef: ReferenceSchema }, { additionalProperties: false });
export const WorkflowRegisterInputSchema = Type.Object({ ...WriteBase, workflowRef: Type.Optional(ReferenceSchema),
  name: WorkflowRecordSchema.properties.name,
  fileName: Type.String({ minLength: 1, maxLength: 255 }),
  apiJson: Type.String({ minLength: 2, maxLength: 4_000_000,
    description: '用户手动导出的 ComfyUI API JSON 原文。直接读取文件，不转换编辑器图、不创建或改写节点。' }),
  promptPort: WorkflowPortSchema,
  promptMirrors: WorkflowRecordSchema.properties.promptMirrors,
  globalPromptPort: WorkflowRecordSchema.properties.globalPromptPort, negativePort: WorkflowRecordSchema.properties.negativePort,
  negativeMirrors: WorkflowRecordSchema.properties.negativeMirrors,
  durationControl: WorkflowRecordSchema.properties.durationControl,
  imageSlots: WorkflowRecordSchema.properties.imageSlots,
  referenceMediaSlots: WorkflowRecordSchema.properties.referenceMediaSlots,
  latentSlots: WorkflowRecordSchema.properties.latentSlots, continuationControls: WorkflowRecordSchema.properties.continuationControls,
  shotPromptSlots: WorkflowRecordSchema.properties.shotPromptSlots,
  shotPromptJoin: WorkflowRecordSchema.properties.shotPromptJoin,
  frameRatePort: WorkflowRecordSchema.properties.frameRatePort, totalFramesPort: WorkflowRecordSchema.properties.totalFramesPort,
  outputNodeId: NodeId, outputPackNodeId: Type.Optional(NodeId), source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VideoPlanSaveInputSchema = Type.Object({ ...WriteBase, planRef: Type.Optional(ReferenceSchema), shotRef: ReferenceSchema,
  promptRef: ReferenceSchema, api: Type.Optional(VideoApiSelectionSchema), workflowRef: Type.Optional(ReferenceSchema), expectedWorkflowVersion: Type.Optional(Type.Integer({ minimum: 1 })), references: Type.Array(ReferenceSelectionSchema, { maxItems: 32 }),
  mediaReferences: Type.Optional(Type.Array(ReferenceMediaSelectionSchema, { maxItems: 32 })),
  nativeTimeline: Type.Optional(Type.Array(NativeTimelineEntrySchema, { minItems: 2, maxItems: 32 })),
  shotPrompts: Type.Optional(Type.Array(Type.Object({ slotId: ReferenceSchema, shotRef: ReferenceSchema,
    promptRef: ReferenceSchema }, { additionalProperties: false }), { minItems: 2, maxItems: 32 })),
  generationDuration: VideoPlanRecordSchema.properties.generationDuration,
  generationMode: VideoPlanRecordSchema.properties.generationMode,
  continuation: Type.Optional(ContinuationSelectionSchema), connectionIntent: VideoPlanRecordSchema.properties.connectionIntent,
  pacing: VideoPlanRecordSchema.properties.pacing,
}, { additionalProperties: false });
export const ReferenceMediaImportInputSchema = Type.Object({ ...WriteBase,
  kind: ReferenceMediaKindSchema, label: ReferenceMediaRecordSchema.properties.label,
  declaredMimeType: ReferenceMediaMimeSchema, dataBase64: Type.String({ minLength: 1, maxLength: 22_000_000 }),
  source: ImageSourceSchema,
}, { additionalProperties: false });
export const ReferenceMediaReuseInputSchema = Type.Object({ ...WriteBase, sourceScopeRef: ReferenceSchema, sourceAssetRef: ReferenceSchema,
  sourceCollection: Type.Optional(Type.Union([Type.Literal('reference'), Type.Literal('generated')])), sourceJobRef: Type.Optional(ReferenceSchema),
  expectedSourceRevision: ReferenceSchema, label: ReferenceMediaRecordSchema.properties.label, note: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export type ReferenceMediaReuseInput = Static<typeof ReferenceMediaReuseInputSchema>;
export const VoiceIdentityReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, characterRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false });
export const VoiceIdentityReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, narrativeRevision: ReferenceSchema,
  identities: Type.Array(VoiceIdentitySchema), reviewRefs: Type.Array(ReferenceSchema),
}, { additionalProperties: false });
export const VoiceIdentitySaveInputSchema = Type.Object({ ...WriteBase, expectedNarrativeRevision: ReferenceSchema, voiceRef: Type.Optional(ReferenceSchema),
  characterRef: ReferenceSchema, label: VoiceIdentitySchema.properties.label, description: VoiceIdentitySchema.properties.description,
  referenceAudioRefs: VoiceIdentitySchema.properties.referenceAudioRefs, source: CreativeSourceSchema,
}, { additionalProperties: false });
export type VoiceIdentityReadInput = Static<typeof VoiceIdentityReadInputSchema>;
export type VoiceIdentityReadOutput = Static<typeof VoiceIdentityReadOutputSchema>;
export type VoiceIdentitySaveInput = Static<typeof VoiceIdentitySaveInputSchema>;
export const VideoJobSubmitInputSchema = Type.Object({ ...WriteBase, planRef: ReferenceSchema,
  serverRef: Type.Optional(ReferenceSchema),
  expectedPlanVersion: Type.Integer({ minimum: 1 }) }, { additionalProperties: false });
export const VideoJobCloseInputSchema = Type.Object({ scopeRef: ReferenceSchema, jobRef: ReferenceSchema,
  expectedJobVersion: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  reason: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export type VideoJobCloseInput = Static<typeof VideoJobCloseInputSchema>;
export const VideoJobCancelInputSchema = Type.Object({ ...WriteBase, jobRef: ReferenceSchema }, { additionalProperties: false });
export const VideoJobRetryInputSchema = Type.Object({ ...WriteBase, jobRef: ReferenceSchema, serverRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false });
export const VideoBatchSubmitInputSchema = Type.Object({ ...WriteBase, name: Type.String({ minLength: 1, maxLength: 200 }), source: CreativeSourceSchema,
  executionOrder: VideoBatchRecordSchema.properties.executionOrder,
  serverRef: Type.Optional(ReferenceSchema), items: Type.Array(Type.Object({ planRef: ReferenceSchema, expectedPlanVersion: Type.Integer({ minimum: 1 }),
    serverRef: Type.Optional(ReferenceSchema), continuationFrom: Type.Optional(ContinuationDependencyInputSchema),
  }, { additionalProperties: false }), { minItems: 1, maxItems: 50 }),
}, { additionalProperties: false });
export const VideoBatchCancelInputSchema = Type.Object({ ...WriteBase, batchRef: ReferenceSchema }, { additionalProperties: false });
export type VideoBatchSubmitInput = Static<typeof VideoBatchSubmitInputSchema>;
export type VideoBatchCancelInput = Static<typeof VideoBatchCancelInputSchema>;
export const VideoFeedbackSaveInputSchema = Type.Object({ ...WriteBase, jobRef: ReferenceSchema,
  dimension: VideoFeedbackDimensionSchema, atSeconds: VideoFeedbackRecordSchema.properties.atSeconds,
  description: VideoFeedbackRecordSchema.properties.description, source: CreativeSourceSchema,
}, { additionalProperties: false });
export const VideoAdoptInputSchema = Type.Object({ ...WriteBase, jobRef: ReferenceSchema,
  note: VideoAdoptionRecordSchema.properties.note,
}, { additionalProperties: false });
const SequenceClipInputSchema = Type.Object({ entryRef: Type.Optional(ReferenceSchema), kind: Type.Literal('shot'), shotRef: ReferenceSchema,
  previewImage: Type.Optional(PreviewImageInputSchema),
  jobRef: Type.Optional(ReferenceSchema), sourceInSeconds: Type.Number({ minimum: 0, maximum: 600 }),
  durationSeconds: SequenceClipSchema.properties.durationSeconds,
}, { additionalProperties: false });
const SequenceBlackInputSchema = Type.Object({ entryRef: Type.Optional(ReferenceSchema), kind: Type.Literal('black'),
  durationSeconds: SequenceBlackSchema.properties.durationSeconds,
}, { additionalProperties: false });
export const SequenceSaveInputSchema = Type.Object({ ...WriteBase, sequenceRef: Type.Optional(ReferenceSchema),
  title: SequenceRecordSchema.properties.title,
  entries: Type.Array(Type.Union([SequenceClipInputSchema, SequenceBlackInputSchema]), { minItems: 1, maxItems: 80 }),
  soundCues: Type.Array(Type.Object({ ...Type.Omit(SequenceSoundCueSchema, ['cueRef']).properties,
    cueRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false }), { maxItems: 100 }),
  source: CreativeSourceSchema,
  postProduction: Type.Optional(SequencePostInputSchema),
  rehearsal: Type.Optional(Type.Union([SequenceRehearsalInputSchema, Type.Null()])),
}, { additionalProperties: false });
export const ProductionWriteOutputSchema = Type.Object({ revision: ReferenceSchema, ref: ReferenceSchema,
  version: Type.Optional(Type.Integer({ minimum: 1 })), replayed: Type.Boolean(),
}, { additionalProperties: false });
export type ProductionWriteOutput = Static<typeof ProductionWriteOutputSchema>;
export type ShotSaveInput = Static<typeof ShotSaveInputSchema>;
export type SpatialLayoutSaveInput = Static<typeof SpatialLayoutSaveInputSchema>;
export type VideoPromptSaveInput = Static<typeof VideoPromptSaveInputSchema>;
export type VideoPromptDeleteInput = Static<typeof VideoPromptDeleteInputSchema>;
export type WorkflowRegisterInput = Static<typeof WorkflowRegisterInputSchema>;
export const WorkflowCheckInputSchema = Type.Object({ scopeRef: ReferenceSchema, workflowRef: ReferenceSchema,
  serverRef: Type.Optional(ReferenceSchema),
  expectedWorkflowVersion: Type.Integer({ minimum: 1 }),
}, { additionalProperties: false });
export const WorkflowCompatibilitySchema = Type.Object({
  status: Type.Union([Type.Literal('ready'), Type.Literal('issues'), Type.Literal('unavailable')]),
  message: Type.String({ maxLength: 500 }),
  issues: Type.Array(Type.Object({ kind: Type.Union([Type.Literal('node'), Type.Literal('model'), Type.Literal('input'), Type.Literal('connection')]),
    nodeId: Type.String(), nodeType: Type.String(), inputName: Type.Optional(Type.String()), description: Type.String({ maxLength: 500 }),
  }, { additionalProperties: false }), { maxItems: 200 }),
  truncated: Type.Boolean(),
}, { additionalProperties: false });
export const WorkflowCheckOutputSchema = Type.Object({ ...WorkflowCompatibilitySchema.properties,
  workflowRef: ReferenceSchema, checkedWorkflowVersion: Type.Integer({ minimum: 1 }), checkedAt: Type.String(),
  serverRef: Type.Optional(ReferenceSchema), providerUrl: Type.Optional(Type.String()),
}, { additionalProperties: false });
export type WorkflowCheckInput = Static<typeof WorkflowCheckInputSchema>;
export type WorkflowCheckOutput = Static<typeof WorkflowCheckOutputSchema>;
export type WorkflowCompatibility = Static<typeof WorkflowCompatibilitySchema>;
export type VideoPlanSaveInput = Static<typeof VideoPlanSaveInputSchema>;
export type VideoJobSubmitInput = Static<typeof VideoJobSubmitInputSchema>;
export type VideoJobCancelInput = Static<typeof VideoJobCancelInputSchema>;
export type VideoJobRetryInput = Static<typeof VideoJobRetryInputSchema>;
export type VideoFeedbackSaveInput = Static<typeof VideoFeedbackSaveInputSchema>;
export type VideoAdoptInput = Static<typeof VideoAdoptInputSchema>;
export type ReferenceMediaImportInput = Static<typeof ReferenceMediaImportInputSchema>;
export type SequenceSaveInput = Static<typeof SequenceSaveInputSchema>;
