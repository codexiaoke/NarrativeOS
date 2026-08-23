import { describe, expect, it } from 'vitest';

import {
  normalizeProjectCreationIntent,
  projectCreationIntentFingerprint,
  type DeliveryClassificationSelection,
} from './project';

const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 90 },
};

describe('Project Delivery Classification', () => {
  it('normalizes a stable Content Form Term into the creation intent', () => {
    const intent = normalizeProjectCreationIntent({
      creationSource: 'blank',
      deliveryClassification,
      name: '  项目  ',
    });

    expect(intent).toEqual({
      creationSource: 'blank',
      deliveryClassification,
      name: '项目',
    });
    expect(projectCreationIntentFingerprint(intent)).toContain('nos.delivery.form.dynamic_comic');
    expect(projectCreationIntentFingerprint(intent)).not.toContain('visual');
  });

  it('rejects a legacy contentType value at the domain boundary', () => {
    expect(() =>
      normalizeProjectCreationIntent({
        creationSource: 'blank',
        deliveryClassification: {
          ...deliveryClassification,
          contentFormTermId:
            'dynamic-comic' as DeliveryClassificationSelection['contentFormTermId'],
        },
        name: '项目',
      }),
    ).toThrow('Delivery Content Form is invalid.');
  });
});
