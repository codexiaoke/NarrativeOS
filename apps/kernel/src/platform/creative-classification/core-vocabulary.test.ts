import { describe, expect, it } from 'vitest';

import {
  CORE_CREATIVE_CLASSIFICATION_TERMS,
  assertValidTaxonomy,
  createCoreCreativeVocabularyRelease,
} from './core-vocabulary';

describe('core creative classification vocabulary', () => {
  it('publishes stable orthogonal dimensions with an acyclic taxonomy', () => {
    const release = createCoreCreativeVocabularyRelease();

    expect(release.terms.length).toBeGreaterThan(70);
    expect(new Set(release.terms.map((term) => term.dimensionId))).toEqual(
      new Set([
        'delivery.content_form',
        'narrative.genre',
        'narrative.setting',
        'narrative.story_era',
        'narrative.tone',
        'narrative.world_mode',
        'visual.medium',
      ]),
    );
    expect(
      release.terms.find((term) => term.termId === 'nos.delivery.form.dynamic_comic'),
    ).toMatchObject({ dimensionId: 'delivery.content_form', ownerContext: 'workspace-project' });
    assertValidTaxonomy(CORE_CREATIVE_CLASSIFICATION_TERMS);
  });

  it('rejects cycles and cross-dimension parent links', () => {
    const base = CORE_CREATIVE_CLASSIFICATION_TERMS.slice(0, 2);
    expect(() =>
      assertValidTaxonomy([
        { ...base[0]!, broaderTermIds: [base[1]!.termId] },
        { ...base[1]!, broaderTermIds: [base[0]!.termId] },
      ]),
    ).toThrow(/acyclic/u);
    expect(() =>
      assertValidTaxonomy([
        CORE_CREATIVE_CLASSIFICATION_TERMS[0]!,
        {
          ...CORE_CREATIVE_CLASSIFICATION_TERMS.find(
            (term) => term.dimensionId === 'narrative.genre',
          )!,
          broaderTermIds: [CORE_CREATIVE_CLASSIFICATION_TERMS[0]!.termId],
        },
      ]),
    ).toThrow(/invalid broader/u);
  });
});
