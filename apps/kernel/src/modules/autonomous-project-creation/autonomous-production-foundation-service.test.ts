import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  automaticDeliverySpecification,
  automaticVisualClassification,
  buildAutomaticVisualBibleDraft,
} from './autonomous-production-foundation-service';

describe('Autonomous production foundation', () => {
  it('derives delivery and visual defaults from the project classification', () => {
    expect(automaticDeliverySpecification('9:16')).toMatchObject({
      frameRate: { denominator: 1, numerator: 24 },
      heightPixels: 1_920,
      widthPixels: 1_080,
    });
    expect(automaticVisualClassification('nos.delivery.form.dynamic_comic')).toMatchObject({
      motionStyleTermIds: ['nos.visual.motion.limited_animation'],
      visualMediumTermId: 'nos.visual.medium.two_d_animation',
    });
    expect(automaticVisualClassification('nos.delivery.form.short_drama')).toMatchObject({
      motionStyleTermIds: ['nos.visual.motion.naturalistic'],
      visualMediumTermId: 'nos.visual.medium.live_action',
    });
  });

  it('creates editable looks for every available production subject', () => {
    const draft = buildAutomaticVisualBibleDraft(randomUUID(), {
      subjects: [
        {
          displayName: '旧录音机',
          storyEntityId: randomUUID(),
          storyEntityVersionId: randomUUID(),
          subjectKind: 'prop',
        },
        {
          displayName: '陈建国',
          storyEntityId: randomUUID(),
          storyEntityVersionId: randomUUID(),
          subjectKind: 'character',
        },
        {
          displayName: '旧房间',
          storyEntityId: randomUUID(),
          storyEntityVersionId: randomUUID(),
          subjectKind: 'location',
        },
      ],
    });

    expect(draft.looks.map((look) => look.kind)).toEqual(['character', 'location', 'prop']);
    expect(draft.looks).toHaveLength(3);
    expect(draft.styleBible.negativeConstraints).toContain(
      '禁止无剧情依据的造型漂移、空间跳变和高频风格切换。',
    );
    expect(draft.continuityGroups).toEqual([]);
    expect(draft.lookBindings).toEqual([]);
  });

  it('refuses to publish an empty visual identity foundation', () => {
    expect(() => buildAutomaticVisualBibleDraft(randomUUID(), { subjects: [] })).toThrow(
      'Visual Bible requires at least one current Story Entity subject.',
    );
  });
});
