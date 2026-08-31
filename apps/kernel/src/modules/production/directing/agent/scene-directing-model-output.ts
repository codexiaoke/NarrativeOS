import { randomUUID } from 'node:crypto';

import {
  sceneDirectingAgentProposalSchema,
  type SceneDirectingAgentProposal,
} from '@narrativeos/contracts';
import { z } from 'zod';

import { ProductionDirectingError } from '../domain/directing-plans';

const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const index = z.number().int().min(0).max(9_999);
const key = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{0,39}$/u);
const uniqueIndices = (maximum: number) =>
  z
    .array(index)
    .max(maximum)
    .refine((values) => new Set(values).size === values.length, 'Indices must be unique.');

const profileSchema = z
  .object({
    allowedTechniqueIndices: uniqueIndices(50),
    audienceRelationship: z.enum(['intimate', 'observational', 'participatory', 'subjective']),
    continuityStrategy: z.enum(['classical', 'discontinuous', 'expressive', 'mixed']),
    forbiddenTechniqueIndices: uniqueIndices(50),
    narrativePov: z.enum(['multiple_character', 'objective', 'omniscient', 'single_character']),
    performancePrinciples: z.array(text(500)).max(20),
    pointOfViewEntityIndices: uniqueIndices(20),
    rhythmStrategy: text(1_000),
    soundPrinciples: z.array(text(500)).max(20),
    visualPrinciples: z.array(text(500)).max(20),
  })
  .strict();

const analysisSchema = z
  .object({
    audienceInformation: z
      .array(
        z
          .object({
            intent: z.enum(['anticipate', 'hide', 'misunderstand', 'understand']),
            note: text(500),
            propositionIndex: index,
          })
          .strict(),
      )
      .max(100),
    beatAnalyses: z
      .array(
        z
          .object({
            audienceIntent: z.enum(['anticipate', 'hide', 'misunderstand', 'understand']),
            beatIndex: index,
            conflict: text(1_000),
            objective: text(1_000),
            performanceActions: z.array(text(500)).max(20),
            strategy: text(1_000),
            subtext: text(1_000),
            turningPoint: text(1_000),
          })
          .strict(),
      )
      .min(1)
      .max(200)
      .refine(
        (values) => new Set(values.map((value) => value.beatIndex)).size === values.length,
        'Beat indices must be unique.',
      ),
    conflict: text(2_000),
    exitState: text(1_000),
    mustPreserve: z.array(text(500)).max(30),
    objective: text(2_000),
    pointOfViewEntityIndices: uniqueIndices(20),
    prohibitedEarlyDisclosurePropositionIndices: uniqueIndices(100),
    requiredDialogueLineIndices: uniqueIndices(500),
    valueShift: z.object({ from: text(300), to: text(300) }).strict(),
  })
  .strict();

const stagingSchema = z
  .object({
    movements: z
      .array(
        z
          .object({
            actionBlockIndex: index.nullable(),
            beatIndex: index,
            description: text(1_000),
            fromAnchorKey: key,
            interactionEntityIndex: index.nullable(),
            order: z.number().int().min(0).max(10_000),
            storyEntityIndex: index,
            toAnchorKey: key,
          })
          .strict(),
      )
      .max(500),
    participants: z
      .array(
        z
          .object({
            entryAnchorKey: key,
            exitAnchorKey: key,
            finalFacing: z.enum([
              'camera',
              'camera_left',
              'camera_right',
              'scene_back',
              'scene_front',
              'unknown',
            ]),
            initialEyelineTargetEntityIndex: index.nullable(),
            initialFacing: z.enum([
              'camera',
              'camera_left',
              'camera_right',
              'scene_back',
              'scene_front',
              'unknown',
            ]),
            storyEntityIndex: index,
          })
          .strict(),
      )
      .min(1)
      .max(100),
    spatialAnchors: z
      .array(
        z
          .object({
            anchorKey: key,
            anchorKind: z.enum(['entry', 'exit', 'prop_position', 'zone']),
            label: text(120),
            storyEntityIndex: index.nullable(),
          })
          .strict(),
      )
      .min(2)
      .max(200)
      .refine(
        (values) => new Set(values.map((value) => value.anchorKey)).size === values.length,
        'Anchor keys must be unique.',
      ),
    spatialAxis: text(1_000),
  })
  .strict()
  .superRefine((staging, context) => {
    const anchors = new Set(staging.spatialAnchors.map((anchor) => anchor.anchorKey));
    const participantPositions = new Map<number, number>();
    const movementsByEntity = new Map<
      number,
      Array<{ readonly index: number; readonly movement: (typeof staging.movements)[number] }>
    >();

    staging.participants.forEach((participant, participantIndex) => {
      if (participantPositions.has(participant.storyEntityIndex)) {
        context.addIssue({
          code: 'custom',
          message: 'Staging participants must be unique by story entity.',
          path: ['participants', participantIndex, 'storyEntityIndex'],
        });
      } else {
        participantPositions.set(participant.storyEntityIndex, participantIndex);
      }
      for (const [field, anchorKey] of [
        ['entryAnchorKey', participant.entryAnchorKey],
        ['exitAnchorKey', participant.exitAnchorKey],
      ] as const) {
        if (!anchors.has(anchorKey)) {
          context.addIssue({
            code: 'custom',
            message: 'Participant anchors must be declared in spatialAnchors.',
            path: ['participants', participantIndex, field],
          });
        }
      }
    });

    staging.movements.forEach((movement, movementIndex) => {
      for (const [field, anchorKey] of [
        ['fromAnchorKey', movement.fromAnchorKey],
        ['toAnchorKey', movement.toAnchorKey],
      ] as const) {
        if (!anchors.has(anchorKey)) {
          context.addIssue({
            code: 'custom',
            message: 'Movement anchors must be declared in spatialAnchors.',
            path: ['movements', movementIndex, field],
          });
        }
      }
      if (!participantPositions.has(movement.storyEntityIndex)) {
        context.addIssue({
          code: 'custom',
          message: 'Every moving story entity must be declared as a participant.',
          path: ['movements', movementIndex, 'storyEntityIndex'],
        });
      }
      const movements = movementsByEntity.get(movement.storyEntityIndex) ?? [];
      movements.push({ index: movementIndex, movement });
      movementsByEntity.set(movement.storyEntityIndex, movements);
    });

    staging.participants.forEach((participant, participantIndex) => {
      const movements = [...(movementsByEntity.get(participant.storyEntityIndex) ?? [])].sort(
        (left, right) => left.movement.order - right.movement.order || left.index - right.index,
      );
      if (movements.length === 0) {
        if (participant.entryAnchorKey !== participant.exitAnchorKey) {
          context.addIssue({
            code: 'custom',
            message: 'A stationary participant must have the same entry and exit anchor.',
            path: ['participants', participantIndex, 'exitAnchorKey'],
          });
        }
        return;
      }
      const first = movements[0];
      const last = movements.at(-1);
      if (first?.movement.fromAnchorKey !== participant.entryAnchorKey) {
        context.addIssue({
          code: 'custom',
          message: 'The first movement must start at the participant entry anchor.',
          path: ['movements', first?.index ?? 0, 'fromAnchorKey'],
        });
      }
      for (let movementIndex = 1; movementIndex < movements.length; movementIndex += 1) {
        const previous = movements[movementIndex - 1];
        const current = movements[movementIndex];
        if (previous?.movement.toAnchorKey !== current?.movement.fromAnchorKey) {
          context.addIssue({
            code: 'custom',
            message: 'A participant movement must start where its previous movement ended.',
            path: ['movements', current?.index ?? 0, 'fromAnchorKey'],
          });
        }
        if (previous?.movement.order === current?.movement.order) {
          context.addIssue({
            code: 'custom',
            message: 'A participant movement sequence must use distinct order values.',
            path: ['movements', current?.index ?? 0, 'order'],
          });
        }
      }
      if (last?.movement.toAnchorKey !== participant.exitAnchorKey) {
        context.addIssue({
          code: 'custom',
          message: 'The last movement must end at the participant exit anchor.',
          path: ['participants', participantIndex, 'exitAnchorKey'],
        });
      }
    });
  });

const coverageSchema = z
  .object({
    coverageUnits: z
      .array(
        z
          .object({
            actionBlockIndices: uniqueIndices(200),
            alternativeStrategy: text(500).nullable(),
            continuityProtections: z
              .array(
                z.enum([
                  'action',
                  'axis',
                  'eyeline',
                  'look',
                  'screen_direction',
                  'sound',
                  'spatial',
                ]),
              )
              .max(7)
              .refine((values) => new Set(values).size === values.length),
            coverageType: z.enum([
              'insert',
              'master',
              'other',
              'pov',
              'reaction',
              'single',
              'two_shot',
            ]),
            dialogueLineIndices: uniqueIndices(500),
            performanceActions: z.array(text(500)).max(20),
            purpose: text(1_000),
            required: z.boolean(),
            scriptBeatIndices: uniqueIndices(200),
          })
          .strict(),
      )
      .min(1)
      .max(500),
    editorialRiskNotes: z.array(text(500)).max(30),
  })
  .strict();

export const sceneDirectingModelOutputSchema = z
  .object({
    analysis: analysisSchema,
    approach: text(1_000),
    coverage: coverageSchema,
    openQuestions: z.array(text(500)).max(10),
    profile: profileSchema.nullable(),
    staging: stagingSchema,
    summary: text(500),
  })
  .strict();

export type SceneDirectingModelOutput = z.infer<typeof sceneDirectingModelOutputSchema>;

export interface SceneDirectingReferenceContext {
  readonly actionBlockIds: readonly string[];
  readonly cinematicConceptIds: readonly string[];
  readonly dialogueLineIds: readonly string[];
  readonly propositionIds: readonly string[];
  readonly scriptBeatIds: readonly string[];
  readonly storyEntityIds: readonly string[];
}

export function compileSceneDirectingModelOutput(
  output: SceneDirectingModelOutput,
  references: SceneDirectingReferenceContext,
): SceneDirectingAgentProposal {
  const anchors = new Map(
    output.staging.spatialAnchors.map((anchor) => [anchor.anchorKey, randomUUID()] as const),
  );
  const proposal = {
    analysis: {
      audienceInformation: output.analysis.audienceInformation.map((item) => ({
        intent: item.intent,
        note: item.note,
        propositionId: at(references.propositionIds, item.propositionIndex, '命题'),
      })),
      beatAnalyses: output.analysis.beatAnalyses.map((item) => ({
        audienceIntent: item.audienceIntent,
        conflict: item.conflict,
        objective: item.objective,
        performanceActions: item.performanceActions,
        scriptBeatId: at(references.scriptBeatIds, item.beatIndex, '剧本节拍'),
        strategy: item.strategy,
        subtext: item.subtext,
        turningPoint: item.turningPoint,
      })),
      conflict: output.analysis.conflict,
      exitState: output.analysis.exitState,
      mustPreserve: output.analysis.mustPreserve,
      objective: output.analysis.objective,
      pointOfViewCharacterIds: output.analysis.pointOfViewEntityIndices.map((value) =>
        at(references.storyEntityIds, value, '人物'),
      ),
      prohibitedEarlyDisclosurePropositionIds:
        output.analysis.prohibitedEarlyDisclosurePropositionIndices.map((value) =>
          at(references.propositionIds, value, '命题'),
        ),
      requiredDialogueLineIds: output.analysis.requiredDialogueLineIndices.map((value) =>
        at(references.dialogueLineIds, value, '对白'),
      ),
      valueShift: output.analysis.valueShift,
    },
    approach: output.approach,
    coverage: {
      coverageUnits: output.coverage.coverageUnits.map((unit) => ({
        alternativeStrategy: unit.alternativeStrategy,
        continuityProtections: unit.continuityProtections,
        coverageType: unit.coverageType,
        coverageUnitId: randomUUID(),
        coveredActionBlockIds: unit.actionBlockIndices.map((value) =>
          at(references.actionBlockIds, value, '动作段'),
        ),
        coveredDialogueLineIds: unit.dialogueLineIndices.map((value) =>
          at(references.dialogueLineIds, value, '对白'),
        ),
        coveredScriptBeatIds: unit.scriptBeatIndices.map((value) =>
          at(references.scriptBeatIds, value, '剧本节拍'),
        ),
        performanceActions: unit.performanceActions,
        purpose: unit.purpose,
        required: unit.required,
      })),
      editorialRiskNotes: output.coverage.editorialRiskNotes,
    },
    openQuestions: output.openQuestions,
    profile:
      output.profile === null
        ? null
        : {
            allowedTechniqueConceptIds: output.profile.allowedTechniqueIndices.map((value) =>
              at(references.cinematicConceptIds, value, '电影技法'),
            ),
            audienceRelationship: output.profile.audienceRelationship,
            continuityStrategy: output.profile.continuityStrategy,
            forbiddenTechniqueConceptIds: output.profile.forbiddenTechniqueIndices.map((value) =>
              at(references.cinematicConceptIds, value, '电影技法'),
            ),
            narrativePov: output.profile.narrativePov,
            performancePrinciples: output.profile.performancePrinciples,
            pointOfViewCharacterIds: output.profile.pointOfViewEntityIndices.map((value) =>
              at(references.storyEntityIds, value, '人物'),
            ),
            rhythmStrategy: output.profile.rhythmStrategy,
            soundPrinciples: output.profile.soundPrinciples,
            visualPrinciples: output.profile.visualPrinciples,
          },
    staging: {
      movements: output.staging.movements.map((movement) => ({
        description: movement.description,
        fromAnchorId: requireAnchor(anchors, movement.fromAnchorKey),
        interactionEntityId:
          movement.interactionEntityIndex === null
            ? null
            : at(references.storyEntityIds, movement.interactionEntityIndex, '人物或物件'),
        movementId: randomUUID(),
        order: movement.order,
        scriptActionBlockId:
          movement.actionBlockIndex === null
            ? null
            : at(references.actionBlockIds, movement.actionBlockIndex, '动作段'),
        scriptBeatId: at(references.scriptBeatIds, movement.beatIndex, '剧本节拍'),
        storyEntityId: at(references.storyEntityIds, movement.storyEntityIndex, '人物'),
        toAnchorId: requireAnchor(anchors, movement.toAnchorKey),
      })),
      participants: output.staging.participants.map((participant) => ({
        entryAnchorId: requireAnchor(anchors, participant.entryAnchorKey),
        exitAnchorId: requireAnchor(anchors, participant.exitAnchorKey),
        finalFacing: participant.finalFacing,
        initialEyelineTargetEntityId:
          participant.initialEyelineTargetEntityIndex === null
            ? null
            : at(
                references.storyEntityIds,
                participant.initialEyelineTargetEntityIndex,
                '视线目标',
              ),
        initialFacing: participant.initialFacing,
        storyEntityId: at(references.storyEntityIds, participant.storyEntityIndex, '人物'),
      })),
      spatialAnchors: output.staging.spatialAnchors.map((anchor) => ({
        anchorKind: anchor.anchorKind,
        label: anchor.label,
        spatialAnchorId: requireAnchor(anchors, anchor.anchorKey),
        storyEntityId:
          anchor.storyEntityIndex === null
            ? null
            : at(references.storyEntityIds, anchor.storyEntityIndex, '人物或物件'),
      })),
      spatialAxis: output.staging.spatialAxis,
    },
    summary: output.summary,
  };
  return sceneDirectingAgentProposalSchema.parse(proposal);
}

export function createSceneDirectingOutputParameters(
  references: SceneDirectingReferenceContext,
  options: { readonly profileRequired?: boolean } = {},
): Readonly<Record<string, unknown>> {
  const bounded = bindReferenceBounds(
    constrain(z.toJSONSchema(sceneDirectingModelOutputSchema)),
    references,
  );
  return (options.profileRequired === true ? requireProfileObject(bounded) : bounded) as Readonly<
    Record<string, unknown>
  >;
}

function at(values: readonly string[], selected: number, label: string): string {
  const value = values[selected];
  if (value === undefined) {
    throw new ProductionDirectingError(
      'VALIDATION_ERROR',
      `Scene directing output references an unknown ${label} index.`,
    );
  }
  return value;
}

function requireAnchor(anchors: ReadonlyMap<string, string>, anchorKey: string): string {
  const anchorId = anchors.get(anchorKey);
  if (anchorId === undefined) {
    throw new ProductionDirectingError(
      'VALIDATION_ERROR',
      'Scene directing movement references an unknown spatial anchor key.',
    );
  }
  return anchorId;
}

function bindReferenceBounds(value: unknown, references: SceneDirectingReferenceContext): unknown {
  const fieldBounds = new Map<string, number>([
    ['actionBlockIndex', references.actionBlockIds.length],
    ['actionBlockIndices', references.actionBlockIds.length],
    ['allowedTechniqueIndices', references.cinematicConceptIds.length],
    ['beatIndex', references.scriptBeatIds.length],
    ['dialogueLineIndices', references.dialogueLineIds.length],
    ['forbiddenTechniqueIndices', references.cinematicConceptIds.length],
    ['initialEyelineTargetEntityIndex', references.storyEntityIds.length],
    ['interactionEntityIndex', references.storyEntityIds.length],
    ['pointOfViewEntityIndices', references.storyEntityIds.length],
    ['prohibitedEarlyDisclosurePropositionIndices', references.propositionIds.length],
    ['propositionIndex', references.propositionIds.length],
    ['requiredDialogueLineIndices', references.dialogueLineIds.length],
    ['scriptBeatIndices', references.scriptBeatIds.length],
    ['storyEntityIndex', references.storyEntityIds.length],
  ]);
  const arrayFields = new Set([
    'actionBlockIndices',
    'allowedTechniqueIndices',
    'dialogueLineIndices',
    'forbiddenTechniqueIndices',
    'pointOfViewEntityIndices',
    'prohibitedEarlyDisclosurePropositionIndices',
    'requiredDialogueLineIndices',
    'scriptBeatIndices',
  ]);
  return visitOutputSchema(value, fieldBounds, arrayFields, references.propositionIds.length);
}

function requireProfileObject(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.properties)) return value;
  const profile = value.properties.profile;
  if (!isRecord(profile) || !Array.isArray(profile.anyOf)) return value;
  const objectBranch = profile.anyOf.find((branch) => isRecord(branch) && branch.type === 'object');
  if (objectBranch === undefined) return value;
  return {
    ...value,
    properties: { ...value.properties, profile: objectBranch },
  };
}

function visitOutputSchema(
  value: unknown,
  fieldBounds: ReadonlyMap<string, number>,
  arrayFields: ReadonlySet<string>,
  propositionCount: number,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => visitOutputSchema(item, fieldBounds, arrayFields, propositionCount));
  }
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      name,
      visitOutputSchema(item, fieldBounds, arrayFields, propositionCount),
    ]),
  );
  const properties = result.properties;
  if (!isRecord(properties)) return result;
  for (const [fieldName, bound] of fieldBounds) {
    const property = properties[fieldName];
    if (property === undefined) continue;
    properties[fieldName] = bindIndexProperty(property, bound, arrayFields.has(fieldName));
  }
  const audienceInformation = properties.audienceInformation;
  if (propositionCount === 0 && audienceInformation !== undefined) {
    properties.audienceInformation = bindArrayMaximum(audienceInformation, 0);
  }
  return result;
}

function bindIndexProperty(value: unknown, count: number, isArray: boolean): unknown {
  if (count === 0) {
    // Empty referenced collections are expressed through maxItems: 0. Avoid a
    // contradictory integer range (0..-1), which providers may reject outright.
    return isArray ? bindArrayMaximum(value, 0) : value;
  }
  const bounded = bindIntegerMaximum(value, count - 1);
  return isArray ? bindArrayMaximum(bounded, count) : bounded;
}

function bindIntegerMaximum(value: unknown, maximum: number): unknown {
  if (Array.isArray(value)) return value.map((item) => bindIntegerMaximum(item, maximum));
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, bindIntegerMaximum(item, maximum)]),
  );
  if (value.type === 'integer') result.maximum = maximum;
  return result;
}

function bindArrayMaximum(value: unknown, maximum: number): unknown {
  if (!isRecord(value)) return value;
  return {
    ...value,
    maxItems: Math.min(typeof value.maxItems === 'number' ? value.maxItems : maximum, maximum),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function constrain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(constrain);
  if (typeof value !== 'object' || value === null) return value;
  const source = value as Readonly<Record<string, unknown>>;
  const result = Object.fromEntries(
    Object.entries(source).map(([name, item]) => [name, constrain(item)]),
  );
  if (source.type === 'string' && source.const === undefined && source.enum === undefined) {
    result.maxLength = Math.min(typeof source.maxLength === 'number' ? source.maxLength : 500, 500);
  }
  if (source.type === 'array') {
    result.maxItems = Math.min(typeof source.maxItems === 'number' ? source.maxItems : 24, 24);
  }
  return result;
}
