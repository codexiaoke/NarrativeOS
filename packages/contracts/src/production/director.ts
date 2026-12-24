import { VideoApiSelectionSchema } from './video-api.js';
import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { ShotRecordSchema, VideoPlanRecordSchema, VideoPromptRecordSchema, WorkflowPortSchema, WorkflowSummarySchema } from './index.js';

export const VideoPlanSelectionSchema = Type.Object({ planRef: ReferenceSchema, planVersion: Type.Integer({ minimum: 1 }) }, { additionalProperties: false });
export const VideoPlanReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, ...VideoPlanSelectionSchema.properties }, { additionalProperties: false });
export const WorkflowPromptValuesSchema = Type.Object({ prompt: Type.String(), globalPrompt: Type.Optional(Type.String()), negativePrompt: Type.Optional(Type.String()),
  shotPrompts: Type.Optional(Type.Array(Type.Object({ slotId: ReferenceSchema, prompt: Type.String(), negativePrompt: Type.Optional(Type.String()) }, { additionalProperties: false }))),
}, { additionalProperties: false });
export const PromptBindingSchema = Type.Object({ role: Type.String(), port: WorkflowPortSchema, text: Type.String() }, { additionalProperties: false });
export const VideoPlanReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  plan: VideoPlanRecordSchema, workflow: Type.Optional(WorkflowSummarySchema),
  timeline: Type.Array(Type.Object({ shotRef: ReferenceSchema, shotVersion: Type.Integer({ minimum: 1 }),
    startSeconds: Type.Number(), durationSeconds: Type.Number(), contextOverlapSeconds: Type.Optional(Type.Number()),
    shot: Type.Optional(ShotRecordSchema),
  }, { additionalProperties: false })),
  prompts: Type.Array(VideoPromptRecordSchema), promptBindings: Type.Array(PromptBindingSchema),
  imageBindings: Type.Optional(Type.Array(Type.Object({ slotId: ReferenceSchema,
    pictureNumber: Type.Integer({ minimum: 1, maximum: 30 }),
  }, { additionalProperties: false }))),
  apiRequest: Type.Optional(Type.Object({ ...VideoApiSelectionSchema.properties, prompt: Type.String(), durationSeconds: Type.Number() }, { additionalProperties: false })),
  promptBoundary: Type.Union([Type.Literal('declared_workflow_inputs'), Type.Literal('declared_api_inputs')]),
  duration: Type.Object({ requestSeconds: Type.Optional(Type.Number()), contextSeconds: Type.Optional(Type.Number()),
    newContentStartSeconds: Type.Optional(Type.Number()), newContentSeconds: Type.Optional(Type.Number()),
    sourceStartSeconds: Type.Optional(Type.Number()), sourceEndSeconds: Type.Optional(Type.Number()),
  }, { additionalProperties: false }),
  editUses: Type.Array(Type.Object({ sequenceRef: ReferenceSchema, sequenceVersion: Type.Integer({ minimum: 1 }), title: Type.String(),
    entryRef: ReferenceSchema, jobRef: ReferenceSchema, sourceInSeconds: Type.Number(), durationSeconds: Type.Number(),
  }, { additionalProperties: false })),
  reviewReasons: Type.Array(Type.String()), unknowns: Type.Array(Type.String()),
}, { additionalProperties: false });
export const VideoInputsCompareInputSchema = Type.Object({ scopeRef: ReferenceSchema, left: VideoPlanSelectionSchema, right: VideoPlanSelectionSchema }, { additionalProperties: false });
export const VideoInputsCompareOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  left: VideoPlanSelectionSchema, right: VideoPlanSelectionSchema,
  changes: Type.Array(Type.String()), unknowns: Type.Array(Type.String()),
  basis: Type.Literal('saved_plan_versions'),
}, { additionalProperties: false });
export type VideoPlanSelection = Static<typeof VideoPlanSelectionSchema>;
export type VideoPlanReadInput = Static<typeof VideoPlanReadInputSchema>;
export type VideoPlanReadOutput = Static<typeof VideoPlanReadOutputSchema>;
export type VideoInputsCompareInput = Static<typeof VideoInputsCompareInputSchema>;
export type VideoInputsCompareOutput = Static<typeof VideoInputsCompareOutputSchema>;
export type WorkflowPromptValues = Static<typeof WorkflowPromptValuesSchema>;
export type PromptBinding = Static<typeof PromptBindingSchema>;
