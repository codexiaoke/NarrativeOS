import type { CinematicConcept } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { createCoreCinematicVocabularyRelease } from '../../../../platform/directing-knowledge/core-directing-knowledge';
import { selectShotCameraTechniqueIndices } from './shot-camera-techniques';

describe('shot camera technique options', () => {
  it('does not offer audience effects, scale roots or other categories as camera angles', () => {
    const vocabulary = createCoreCinematicVocabularyRelease().concepts;
    const choices = selectShotCameraTechniqueIndices(vocabulary, vocabulary);
    expect(choices.angle).toEqual([]);
    expect(choices.movement).toEqual([]);
    expect(choices.composition.map((index) => vocabulary[index]!.conceptId)).toEqual([
      'nos.cinema.composition.attention_target',
    ]);
  });

  it('follows published ancestry while rejecting category mismatches and unavailable concepts', () => {
    const example = createCoreCinematicVocabularyRelease().concepts[0]!;
    const concept = (
      conceptId: string,
      broaderConceptIds: string[] = [],
      extra: Partial<CinematicConcept> = {},
    ): CinematicConcept => ({
      ...example,
      conceptId,
      broaderConceptIds,
      schemeId: 'nos.cinema.scheme.camera',
      ...extra,
    });
    const vocabulary = [
      concept('nos.cinema.camera.angle'),
      concept('nos.cinema.camera.angle.low', ['nos.cinema.camera.angle']),
      concept('nos.cinema.camera.angle.low.variant', ['nos.cinema.camera.angle.low']),
      concept('nos.cinema.camera.movement'),
      concept('nos.cinema.camera.movement.dolly', ['nos.cinema.camera.movement']),
      concept('nos.cinema.camera.angle.fake', ['nos.cinema.camera.angle'], {
        schemeId: 'nos.cinema.scheme.audience_effect',
      }),
      concept('nos.cinema.camera.angle.old', ['nos.cinema.camera.angle'], { deprecated: true }),
      concept('nos.cinema.camera.cycle.one', ['nos.cinema.camera.cycle.two']),
      concept('nos.cinema.camera.cycle.two', ['nos.cinema.camera.cycle.one']),
      concept('nos.cinema.camera.angle.orphan', ['nos.cinema.camera.missing']),
    ];
    const techniques = [vocabulary[4]!, vocabulary[2]!, ...vocabulary];
    expect(selectShotCameraTechniqueIndices(techniques, vocabulary)).toEqual({
      angle: [1, 3, 4],
      composition: [],
      movement: [0, 6],
    });
    const unavailableRoot = vocabulary.map((item) =>
      item.conceptId === 'nos.cinema.camera.angle' ? { ...item, deprecated: true } : item,
    );
    expect(selectShotCameraTechniqueIndices(unavailableRoot, unavailableRoot).angle).toEqual([]);
  });
});
