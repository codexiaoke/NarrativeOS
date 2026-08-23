import { describe, expect, it } from 'vitest';

import {
  createNarrativeSetClassificationRequest,
  narrativeClassificationSelectionSchema,
  narrativeSetClassificationRequestSchema,
} from './creative-classification';
import { CORE_CREATIVE_VOCABULARY_RELEASE_ID } from './classification-vocabulary';
import { PROTOCOL_VERSION } from './protocol';

const selection = {
  primaryGenreTermId: 'nos.narrative.genre.suspense',
  secondaryGenreTermIds: ['nos.narrative.genre.romance'],
  settingTermIds: ['nos.narrative.setting.urban'],
  storyEraTermId: 'nos.narrative.era.contemporary',
  toneTermIds: ['nos.narrative.tone.restrained'],
  worldModeTermId: 'nos.narrative.world.real_world',
};

describe('creative classification contracts', () => {
  it('creates a strict versioned Narrative classification command', () => {
    const request = createNarrativeSetClassificationRequest(
      '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
      {
        canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
        expectedCurrentVersionId: null,
        idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
        projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
        reason: '  建立目标故事分类。  ',
        selection,
        vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
      },
    );

    expect(request).toMatchObject({
      operation: 'narrative.setClassification',
      payload: { reason: '建立目标故事分类。', selection },
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      narrativeSetClassificationRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, visualMediumTermId: 'nos.visual.medium.live_action' },
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate and overlapping Genre selections', () => {
    expect(
      narrativeClassificationSelectionSchema.safeParse({
        ...selection,
        secondaryGenreTermIds: ['nos.narrative.genre.suspense', 'nos.narrative.genre.suspense'],
      }).success,
    ).toBe(false);
    expect(
      narrativeClassificationSelectionSchema.safeParse({
        ...selection,
        secondaryGenreTermIds: ['nos.narrative.genre.suspense'],
      }).success,
    ).toBe(false);
  });
});
