import { Type, ReferenceSchema, type Static } from '../common/index.js';
const hash = Type.String({ pattern: '^[a-f0-9]{64}$' });
const seconds = Type.Number({ minimum: 0, maximum: 600 });
export const InspectionSelectionSchema = Type.Object({
  frameTimes: Type.Array(seconds, { maxItems: 8, uniqueItems: true }),
  audio: Type.Optional(Type.Object({ startSeconds: seconds, durationSeconds: Type.Number({ exclusiveMinimum: 0, maximum: 30 }) }, { additionalProperties: false })),
}, { additionalProperties: false });
export const InspectionArtifactSchema = Type.Object({ sha256: hash, mimeType: Type.Union([Type.Literal('image/jpeg'), Type.Literal('audio/wav')]),
  sizeBytes: Type.Integer({ minimum: 1, maximum: 8 * 1024 * 1024 }), atSeconds: seconds,
  durationSeconds: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 30 })),
}, { additionalProperties: false });
export const InspectionResultSchema = Type.Object({ inspectionRef: hash, sourceSha256: hash, processorVersion: Type.Literal('1'),
  durationSeconds: Type.Number({ exclusiveMinimum: 0 }), width: Type.Integer({ minimum: 1 }), height: Type.Integer({ minimum: 1 }),
  fps: Type.Number({ minimum: 0 }), hasAudio: Type.Boolean(), selection: InspectionSelectionSchema,
  artifacts: Type.Array(InspectionArtifactSchema, { maxItems: 9 }),
}, { additionalProperties: false });
export const VideoInspectInputSchema = Type.Object({ scopeRef: ReferenceSchema, jobRef: ReferenceSchema,
  ...InspectionSelectionSchema.properties,
}, { additionalProperties: false });
export const VideoInspectOutputSchema = Type.Object({ ...InspectionResultSchema.properties, scopeRef: ReferenceSchema,
  jobRef: ReferenceSchema, planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }),
}, { additionalProperties: false });
export type InspectionSelection = Static<typeof InspectionSelectionSchema>;
export type InspectionResult = Static<typeof InspectionResultSchema>;
export type VideoInspectInput = Static<typeof VideoInspectInputSchema>;
export type VideoInspectOutput = Static<typeof VideoInspectOutputSchema>;
