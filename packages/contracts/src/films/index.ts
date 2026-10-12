import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { SequencePostSchema, SequenceSoundCueSchema } from '../sequences/index.js';
const Hash = Type.String({ pattern: '^[a-f0-9]{64}$' });
export const FilmFormatSchema = Type.Union([Type.Literal('mp4'), Type.Literal('otio_bundle')]);
export const FilmSettingsSchema = Type.Object({ width: Type.Integer({ minimum: 256, maximum: 3840, multipleOf: 2 }),
  height: Type.Integer({ minimum: 256, maximum: 2160, multipleOf: 2 }), fps: Type.Union([Type.Literal(24), Type.Literal(25), Type.Literal(30)]),
  fit: Type.Union([Type.Literal('contain'), Type.Literal('crop')]),
}, { additionalProperties: false });
const ClipBase = { entryRef: ReferenceSchema, durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 60 }) };
export const FilmSpecSchema = Type.Object({ title: Type.String(), settings: FilmSettingsSchema, format: Type.Optional(FilmFormatSchema),
  soundCues: Type.Optional(Type.Array(SequenceSoundCueSchema, { maxItems: 100 })),
  entries: Type.Array(Type.Union([
    Type.Object({ ...ClipBase, kind: Type.Literal('black'), label: Type.Optional(Type.String({ minLength: 1, maxLength: 300 })) }, { additionalProperties: false }),
    Type.Object({ ...ClipBase, kind: Type.Literal('video'), sha256: Hash, mimeType: Type.Union([Type.Literal('video/mp4'), Type.Literal('video/webm')]), sourceInSeconds: Type.Number({ minimum: 0, maximum: 600 }) }, { additionalProperties: false }),
  ]), { minItems: 1, maxItems: 80 }),
  postProduction: Type.Optional(SequencePostSchema), audioFiles: Type.Array(Type.Object({ assetRef: ReferenceSchema, sha256: Hash,
    mimeType: Type.Union([Type.Literal('audio/wav'), Type.Literal('audio/mpeg')]) }, { additionalProperties: false }), { maxItems: 32 }),
}, { additionalProperties: false });
export const FilmArtifactSchema = Type.Object({ sha256: Hash, mimeType: Type.Union([Type.Literal('video/mp4'), Type.Literal('application/zip')]), sizeBytes: Type.Integer({ minimum: 1 }),
  durationSeconds: Type.Number({ exclusiveMinimum: 0 }), width: Type.Integer({ minimum: 1 }), height: Type.Integer({ minimum: 1 }),
  fps: Type.Number({ exclusiveMinimum: 0 }), hasAudio: Type.Boolean(),
}, { additionalProperties: false });
export const FilmStatusSchema = Type.Union((['queued', 'rendering', 'succeeded', 'failed', 'cancelled'] as const).map(value => Type.Literal(value)));
export const FilmPreviewInfoSchema = Type.Object({
  missingEntries: Type.Array(Type.Object({ entryRef: ReferenceSchema, shotRef: ReferenceSchema, title: Type.String(),
    reason: Type.Union([Type.Literal('unselected'), Type.Literal('unfinished'), Type.Literal('missing')]),
    atSeconds: Type.Number({ minimum: 0 }), durationSeconds: Type.Number({ exclusiveMinimum: 0 }),
  }, { additionalProperties: false }), { maxItems: 80 }),
  originalSources: Type.Array(Type.Object({ entryRef: ReferenceSchema, shotRef: ReferenceSchema, jobRef: ReferenceSchema,
    title: Type.String(),
    sha256: Hash, sourceInSeconds: Type.Number({ minimum: 0 }), durationSeconds: Type.Number({ exclusiveMinimum: 0 }),
  }, { additionalProperties: false }), { maxItems: 80 }),
}, { additionalProperties: false });
export const FilmExportRecordSchema = Type.Object({ exportRef: ReferenceSchema, sequenceRef: ReferenceSchema, sequenceVersion: Type.Integer({ minimum: 1 }),
  sequenceFingerprint: ReferenceSchema, title: Type.String(), format: Type.Optional(FilmFormatSchema), status: FilmStatusSchema, progress: Type.Number({ minimum: 0, maximum: 1 }), stage: Type.String(),
  spec: FilmSpecSchema, artifact: Type.Optional(FilmArtifactSchema), errorCode: Type.Optional(Type.String()),
  preview: Type.Optional(FilmPreviewInfoSchema),
  attemptRef: Type.Optional(ReferenceSchema), leaseUntil: Type.Optional(Type.String()), cancelRequested: Type.Optional(Type.Boolean()),
  createdAt: Type.String(), updatedAt: Type.String(), clientId: ReferenceSchema,
}, { additionalProperties: false });
export const FilmExportSummarySchema = Type.Object({ ...Type.Omit(FilmExportRecordSchema, ['spec', 'sequenceFingerprint', 'attemptRef', 'leaseUntil', 'clientId', 'preview']).properties,
  needsReview: Type.Boolean(),
}, { additionalProperties: false });
const Base = { scopeRef: ReferenceSchema, expectedProductionRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const FilmExportSubmitInputSchema = Type.Object({ ...Base, sequenceRef: ReferenceSchema, expectedSequenceVersion: Type.Integer({ minimum: 1 }),
  settings: FilmSettingsSchema, format: Type.Optional(FilmFormatSchema),
}, { additionalProperties: false });
export const FilmExportCancelInputSchema = Type.Object({ ...Base, exportRef: ReferenceSchema }, { additionalProperties: false });
export const FilmExportRetryInputSchema = FilmExportCancelInputSchema;
export const FilmExportReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, sequenceRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false });
export const FilmExportReadOutputSchema = Type.Object({ revision: ReferenceSchema, exports: Type.Array(FilmExportSummarySchema) }, { additionalProperties: false });
export const FilmPreviewSubmitInputSchema = Type.Omit(FilmExportSubmitInputSchema, ['format']);
export type FilmPreviewSubmitInput = Static<typeof FilmPreviewSubmitInputSchema>;
export const FilmPreviewReadOutputSchema = Type.Object({ revision: ReferenceSchema, previews: Type.Array(Type.Object({
  ...FilmExportSummarySchema.properties, ...FilmPreviewInfoSchema.properties,
}, { additionalProperties: false })) }, { additionalProperties: false });
export type FilmPreviewReadOutput = Static<typeof FilmPreviewReadOutputSchema>;
export const FilmReadinessInputSchema = Type.Object({}, { additionalProperties: false });
export const FilmReadinessOutputSchema = Type.Object({ ready: Type.Boolean(), message: Type.String(),
  ffmpegVersion: Type.Optional(Type.String()), ffprobeVersion: Type.Optional(Type.String()),
}, { additionalProperties: false });
export type FilmSettings = Static<typeof FilmSettingsSchema>;
export type FilmFormat = Static<typeof FilmFormatSchema>;
export type FilmSpec = Static<typeof FilmSpecSchema>;
export type FilmArtifact = Static<typeof FilmArtifactSchema>;
export type FilmExportRecord = Static<typeof FilmExportRecordSchema>;
export type FilmExportSummary = Static<typeof FilmExportSummarySchema>;
export type FilmExportSubmitInput = Static<typeof FilmExportSubmitInputSchema>;
export type FilmExportCancelInput = Static<typeof FilmExportCancelInputSchema>;
export type FilmExportRetryInput = Static<typeof FilmExportRetryInputSchema>;
export type FilmExportReadInput = Static<typeof FilmExportReadInputSchema>;
export type FilmExportReadOutput = Static<typeof FilmExportReadOutputSchema>;
export type FilmReadiness = Static<typeof FilmReadinessOutputSchema>;
