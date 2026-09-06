import { z } from 'zod';

import { projectVisualProfileSchema } from './character-visuals';
import { stagingPlanContentSchema } from './directing-plans';
import { shotContinuityIntentSchema } from './shot-contracts';
import { storyboardPanelArtifactBindingSchema } from './storyboard-panels';
import { productionSceneDesignSchema } from './production-design';

const text = (max: number) => z.string().trim().min(1).max(max);
const texts = (count: number, max: number) => z.array(text(max)).max(count);

/** A design version identifies creative facts; it is never an image artifact. */
export const productionReferenceSlotSchema = z
  .object({
    role: z.enum(['character_look', 'environment', 'object', 'start_frame', 'end_frame']),
    sourceVersionId: z.uuid(),
    label: text(500),
    required: z.boolean(),
    artifact: storyboardPanelArtifactBindingSchema.nullable(),
    status: z.enum(['text_only', 'available']),
  })
  .strict()
  .refine(
    (slot) => (slot.status === 'available') === (slot.artifact !== null),
    'Only an actual artifact can make a reference available.',
  );

export const productionPromptSubjectSchema = z
  .object({
    storyEntityId: z.uuid(),
    visualLookVersionId: z.uuid(),
    lookBindingVersionId: z.uuid().nullable(),
    kind: z.enum(['character', 'location', 'prop']),
    name: text(500),
    description: text(8_000),
    label: text(500),
    designIntent: text(8_000),
    silhouette: text(4_000),
    negativeConstraints: texts(100, 2_000),
  })
  .strict();

export const productionPromptSpecificationSchema = z
  .object({
    compilerVersion: z.enum(['nos.production-prompt:v1', 'nos.production-prompt:v2']),
    source: z
      .object({
        creativeDocumentVersionIds: z.array(z.uuid()).max(10_000),
        directingProfileVersionId: z.uuid().nullable(),
        stagingPlanVersionId: z.uuid(),
      })
      .strict(),
    subjects: z.array(productionPromptSubjectSchema).max(100),
    visualStyle: projectVisualProfileSchema.nullable(),
    sceneDesign: productionSceneDesignSchema.optional(),
    spatialLayout: stagingPlanContentSchema,
    spatialRepresentation: z.literal('topological_text'),
    continuity: z.array(shotContinuityIntentSchema).max(50),
    dialogue: z
      .array(
        z
          .object({
            dialogueLineId: z.uuid(),
            speakerCharacterId: z.uuid(),
            speaker: text(500),
            text: text(10_000),
          })
          .strict(),
      )
      .max(500),
    prompts: z
      .object({
        image: text(120_000),
        video: text(120_000),
        negative: texts(200, 2_000),
        sound: text(30_000),
      })
      .strict(),
    referenceSlots: z.array(productionReferenceSlotSchema).max(200),
    referenceReadiness: z.enum(['needs_artifacts', 'ready']),
    durationEvidence: z.literal('planned'),
    unresolvedFacts: texts(100, 1_000),
  })
  .strict()
  .superRefine((specification, context) => {
    const missing = specification.referenceSlots.some(
      (slot) => slot.required && slot.artifact === null,
    );
    if ((specification.referenceReadiness === 'needs_artifacts') !== missing) {
      context.addIssue({
        code: 'custom',
        message: 'Reference readiness must reflect actual artifacts.',
      });
    }
    const slots = specification.referenceSlots.map(
      (slot) => `${slot.role}:${slot.sourceVersionId}`,
    );
    if (new Set(slots).size !== slots.length) {
      context.addIssue({
        code: 'custom',
        message: 'Reference slots must be unique by role and source version.',
      });
    }
  });

export type ProductionPromptSpecification = z.infer<typeof productionPromptSpecificationSchema>;
export type ProductionPromptSubject = z.infer<typeof productionPromptSubjectSchema>;
export type ProductionReferenceSlot = z.infer<typeof productionReferenceSlotSchema>;
