import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { VideoJobRecordSchema, VideoJobStatusSchema } from '../production/index.js';
import { FilmExportSummarySchema } from '../films/index.js';
const TaskStatus = Type.Union([...VideoJobStatusSchema.anyOf, Type.Literal('rendering')]);
export const TaskReadInputSchema = Type.Object({ projectRef: Type.Optional(ReferenceSchema), serverRef: Type.Optional(ReferenceSchema), batchRef: Type.Optional(ReferenceSchema),
  kinds: Type.Optional(Type.Array(Type.Union([Type.Literal('video'), Type.Literal('film')]), { minItems: 1, maxItems: 2, uniqueItems: true })),
  statuses: Type.Optional(Type.Array(TaskStatus, { minItems: 1, maxItems: 9, uniqueItems: true })),
  query: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })), catalogVersion: Type.Optional(ReferenceSchema), after: Type.Optional(ReferenceSchema),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
export const TaskTimingSchema = Type.Object({ totalMs: Type.Number({ minimum: 0 }), partial: Type.Boolean(),
  stages: Type.Array(Type.Object({ status: VideoJobStatusSchema, label: Type.String(), milliseconds: Type.Number({ minimum: 0 }) }, { additionalProperties: false })),
}, { additionalProperties: false });
export const VideoTaskSchema = Type.Object({ taskRef: ReferenceSchema, kind: Type.Literal('video'), projectRef: ReferenceSchema,
  projectName: Type.String(), scopeRef: ReferenceSchema, branchRef: ReferenceSchema, productionRevision: ReferenceSchema,
  title: Type.String(), job: Type.Omit(VideoJobRecordSchema, ['providerUrl', 'remoteOutput', 'remotePack', 'remoteVideoUrl']), timing: TaskTimingSchema,
  batchName: Type.Optional(Type.String()),
  jobControlVersion: ReferenceSchema, canClose: Type.Boolean(),
  canRetry: Type.Boolean(), canCancel: Type.Boolean(), needsReview: Type.Boolean(), adopted: Type.Boolean(),
}, { additionalProperties: false });
export const FilmTaskSchema = Type.Object({ taskRef: ReferenceSchema, kind: Type.Literal('film'), projectRef: ReferenceSchema,
  projectName: Type.String(), scopeRef: ReferenceSchema, branchRef: ReferenceSchema, productionRevision: ReferenceSchema,
  title: Type.String(), export: FilmExportSummarySchema, timing: TaskTimingSchema,
  canRetry: Type.Boolean(), canCancel: Type.Boolean(), needsReview: Type.Boolean(),
}, { additionalProperties: false });
export const TaskSchema = Type.Union([VideoTaskSchema, FilmTaskSchema]);
export const TaskReadOutputSchema = Type.Object({ catalogVersion: ReferenceSchema, observedAt: Type.String(), tasks: Type.Array(TaskSchema), total: Type.Integer({ minimum: 0 }),
  active: Type.Integer({ minimum: 0 }), succeeded: Type.Integer({ minimum: 0 }), failed: Type.Integer({ minimum: 0 }), cancelled: Type.Integer({ minimum: 0 }),
  nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
}, { additionalProperties: false });
export type TaskReadInput = Static<typeof TaskReadInputSchema>;
export type TaskReadOutput = Static<typeof TaskReadOutputSchema>;
export type VideoTask = Static<typeof VideoTaskSchema>;
export type FilmTask = Static<typeof FilmTaskSchema>;
export type Task = Static<typeof TaskSchema>;
export type TaskTiming = Static<typeof TaskTimingSchema>;
