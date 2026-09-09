import type { StagingPlanVersion } from '@narrativeos/contracts';
import { ProductionShotError } from '../domain/shot-contracts';

/** Resolve formal staging once; array storage order is not the authored movement order. */
export function compileShotStagingContext(options: {
  staging: Pick<
    StagingPlanVersion,
    'spatialAnchors' | 'movements' | 'participants' | 'spatialAxis'
  >;
  elements: readonly {
    elementId: string;
    kind: 'action' | 'dialogue';
    text: string;
    scriptBeatId: string;
  }[];
  beatIds: readonly string[];
  subjects: readonly { storyEntityId: string; name: string }[];
}) {
  const { staging, elements, subjects } = options;
  const find = (ids: readonly string[], id: string, label: string) => {
    const index = ids.indexOf(id);
    if (index < 0)
      throw new ProductionShotError(
        'DEPENDENCY_ERROR',
        `Formal staging ${label} is unavailable in the current scene.`,
      );
    return index;
  };
  const subjectIds = subjects.map((subject) => subject.storyEntityId);
  const anchorIds = staging.spatialAnchors.map((anchor) => anchor.spatialAnchorId);
  const elementIds = elements.map((element) => element.elementId);
  const anchor = (id: string) => {
    const index = find(anchorIds, id, 'anchor');
    const item = staging.spatialAnchors[index]!;
    const subjectIndex =
      item.storyEntityId === null ? null : find(subjectIds, item.storyEntityId, 'anchor entity');
    return {
      index,
      label: item.label,
      kind: item.anchorKind,
      subjectIndex,
      subjectName: subjectIndex === null ? null : subjects[subjectIndex]!.name,
    };
  };
  return {
    spatialAxis: staging.spatialAxis,
    entryStateMeaning:
      'Scene opening, before the participant performs its first staged action; not the state after entering through a door.',
    movements: staging.movements
      .map((movement, index) => {
        const scriptElementIndex =
          movement.scriptActionBlockId === null
            ? null
            : find(elementIds, movement.scriptActionBlockId, 'source action');
        const source = scriptElementIndex === null ? null : elements[scriptElementIndex]!;
        if (source && (source.kind !== 'action' || source.scriptBeatId !== movement.scriptBeatId))
          throw new ProductionShotError(
            'DEPENDENCY_ERROR',
            'Formal staging movement must bind an action in its stated beat.',
          );
        const fromAnchor = anchor(movement.fromAnchorId);
        const toAnchor = anchor(movement.toAnchorId);
        const subjectIndex = find(subjectIds, movement.storyEntityId, 'moving subject');
        return {
          index,
          order: movement.order,
          beatIndex: find(options.beatIds, movement.scriptBeatId, 'beat'),
          scriptElementIndex,
          sourceAction: source === null ? null : { index: scriptElementIndex, text: source.text },
          description: movement.description,
          fromSpatialAnchorIndex: fromAnchor.index,
          toSpatialAnchorIndex: toAnchor.index,
          fromAnchor,
          toAnchor,
          subjectIndex,
          subjectName: subjects[subjectIndex]!.name,
          interactionSubjectIndex:
            movement.interactionEntityId === null
              ? null
              : find(subjectIds, movement.interactionEntityId, 'interaction target'),
        };
      })
      .sort((left, right) => left.order - right.order || left.index - right.index),
    participants: staging.participants.map((participant) => {
      const subjectIndex = find(subjectIds, participant.storyEntityId, 'participant');
      const entryAnchor = anchor(participant.entryAnchorId);
      const exitAnchor = anchor(participant.exitAnchorId);
      return {
        subjectIndex,
        subjectName: subjects[subjectIndex]!.name,
        entrySpatialAnchorIndex: entryAnchor.index,
        exitSpatialAnchorIndex: exitAnchor.index,
        entryAnchor,
        exitAnchor,
        initialFacing: participant.initialFacing,
        finalFacing: participant.finalFacing,
        initialEyelineSubjectIndex:
          participant.initialEyelineTargetEntityId === null
            ? null
            : find(subjectIds, participant.initialEyelineTargetEntityId, 'initial eyeline target'),
      };
    }),
  };
}
