import { describe, expect, it } from 'vitest';

import { VISUAL_CREATIVE_VOCABULARY_RELEASE_ID } from './classification-vocabulary';
import { PROTOCOL_VERSION } from './protocol';
import {
  createProductionSetVisualClassificationRequest,
  productionSetVisualClassificationRequestSchema,
  visualClassificationDimensionIdSchema,
  visualClassificationSelectionSchema,
} from './visual-classification';

const selection = {
  motionStyleTermIds: ['nos.visual.motion.limited_animation'],
  paletteMoodTermIds: ['nos.visual.palette.muted'],
  realismLevelTermId: 'nos.visual.realism.stylized',
  renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
  styleFamilyTermIds: ['nos.visual.style.anime_inspired'],
  visualMediumTermId: 'nos.visual.medium.two_d_animation',
};

describe('Visual Classification contracts', () => {
  it('creates a strict current-Protocol command', () => {
    const request = createProductionSetVisualClassificationRequest(
      'f6218864-b666-42bc-89b0-44a1c847a79e',
      {
        deliveryBriefReleaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
        expectedCurrentVersionId: null,
        idempotencyKey: 'cce7841d-1b77-4e25-9590-0663d7691040',
        projectId: '1c758c1c-acf3-4860-94e7-94324035d67c',
        reason: '  确认二维风格方向。  ',
        scriptReleaseId: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
        selection,
        vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
      },
    );

    expect(request).toMatchObject({
      operation: 'production.setVisualClassification',
      payload: { reason: '确认二维风格方向。', selection },
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      productionSetVisualClassificationRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, exactColor: '#123456' },
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate multi-select Terms', () => {
    expect(
      visualClassificationSelectionSchema.safeParse({
        ...selection,
        paletteMoodTermIds: ['nos.visual.palette.muted', 'nos.visual.palette.muted'],
      }).success,
    ).toBe(false);
    expect(visualClassificationDimensionIdSchema.safeParse('narrative.genre').success).toBe(false);
  });
});
