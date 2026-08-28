import { z } from 'zod';

const uuidSchema = z.uuid();

export function normalizePlotStageModelOutput(input: unknown, createId: () => string): unknown {
  const proposal = objectValue(input);
  if (proposal?.proposalKind === 'episode_expansion') {
    const changeSet = objectValue(proposal.changeSet);
    if (changeSet === undefined) return input;
    return {
      ...proposal,
      changeSet: {
        ...changeSet,
        episodeContractUpserts: arrayValue(changeSet.episodeContractUpserts).map((episode) => {
          const normalized = pickObject(episode, [
            'endingHook',
            'episodeContractId',
            'episodeNumber',
            'logline',
            'openingHook',
            'sceneContractIds',
            'seasonNumber',
            'targetDurationSeconds',
            'title',
          ]);
          return {
            ...normalized,
            episodeContractId: validOrCreatedId(normalized.episodeContractId, createId),
            sceneContractIds: [],
          };
        }),
      },
    };
  }
  if (proposal === undefined || proposal.stageId !== 'scene_planning') return input;
  const changeSet = objectValue(proposal.changeSet);
  if (changeSet === undefined) return input;
  const treatmentInputs = arrayValue(changeSet.sceneTreatmentUpserts);
  const normalizedTreatmentInputs =
    treatmentInputs.length === 1
      ? [restoreLiftedTreatmentFields(treatmentInputs[0], changeSet)]
      : treatmentInputs;

  return {
    ...proposal,
    changeSet: {
      beatContractUpserts: arrayValue(changeSet.beatContractUpserts).map((item) =>
        pickObject(item, [
          'action',
          'beatContractId',
          'goal',
          'informationChange',
          'order',
          'reaction',
          'sceneContractId',
        ]),
      ),
      removedBeatContractIds: arrayValue(changeSet.removedBeatContractIds),
      removedSceneContractIds: arrayValue(changeSet.removedSceneContractIds),
      removedSceneTreatmentIds: arrayValue(changeSet.removedSceneTreatmentIds),
      sceneContractUpserts: arrayValue(changeSet.sceneContractUpserts).map((item) =>
        pickObject(item, [
          'advancesObligationIds',
          'closesObligationIds',
          'discourseStartOrdinal',
          'episodeContractId',
          'exitState',
          'goal',
          'hook',
          'locationStoryEntityId',
          'obstacle',
          'plotThreadIds',
          'povCharacterId',
          'presentCharacterIds',
          'requiredActions',
          'sceneContractId',
          'title',
          'turn',
          'worldStartOrdinal',
        ]),
      ),
      sceneTreatmentUpserts: normalizedTreatmentInputs.map((treatment) =>
        normalizeSceneTreatment(treatment, createId),
      ),
    },
  };
}

function restoreLiftedTreatmentFields(
  input: unknown,
  changeSet: Readonly<Record<string, unknown>>,
): unknown {
  const treatment = objectValue(input);
  if (treatment === undefined) return input;
  const restored = { ...treatment };
  for (const key of ['elements', 'exitHook', 'participants'] as const) {
    if (!(key in restored) && key in changeSet) restored[key] = changeSet[key];
  }
  return restored;
}

function normalizeSceneTreatment(
  input: unknown,
  createId: () => string,
): Readonly<Record<string, unknown>> {
  const treatment = pickObject(input, [
    'atmosphere',
    'dramaticAction',
    'elements',
    'exitHook',
    'heading',
    'participants',
    'sceneContractId',
    'sceneTreatmentId',
    'turn',
  ]);
  return {
    ...treatment,
    elements: arrayValue(treatment.elements).map((element) =>
      normalizeSceneTreatmentElement(element, createId),
    ),
    participants: arrayValue(treatment.participants).map((participant) =>
      pickObject(participant, ['characterId', 'exitChange', 'hiddenGoal', 'tactic', 'visibleGoal']),
    ),
    sceneTreatmentId: validOrCreatedId(treatment.sceneTreatmentId, createId),
  };
}

function normalizeSceneTreatmentElement(
  input: unknown,
  createId: () => string,
): Readonly<Record<string, unknown>> {
  const element = objectValue(input);
  if (element?.kind === 'dialogue') {
    const dialogue = pickObject(element, [
      'addresseeCharacterIds',
      'kind',
      'preservation',
      'purpose',
      'referencedStoryEventIds',
      'sceneTreatmentElementId',
      'speakerCharacterId',
      'subtext',
      'text',
    ]);
    return {
      ...dialogue,
      addresseeCharacterIds: arrayValue(dialogue.addresseeCharacterIds),
      referencedStoryEventIds: arrayValue(dialogue.referencedStoryEventIds),
      sceneTreatmentElementId: validOrCreatedId(dialogue.sceneTreatmentElementId, createId),
    };
  }
  const action = pickObject(element, [
    'kind',
    'referencedStoryEventIds',
    'sceneTreatmentElementId',
    'text',
  ]);
  return {
    ...action,
    referencedStoryEventIds: arrayValue(action.referencedStoryEventIds),
    sceneTreatmentElementId: validOrCreatedId(action.sceneTreatmentElementId, createId),
  };
}

function validOrCreatedId(value: unknown, createId: () => string): string {
  return uuidSchema.safeParse(value).success ? (value as string) : createId();
}

function arrayValue(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function pickObject(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  const object = objectValue(value);
  if (object === undefined) return {};
  return Object.fromEntries(keys.filter((key) => key in object).map((key) => [key, object[key]]));
}
