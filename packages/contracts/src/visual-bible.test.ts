import { describe, expect, it } from 'vitest';

import {
  createProductionSaveVisualBibleRequest,
  productionSaveVisualBibleRequestSchema,
  type VisualBibleDraft,
  visualBibleDraftSchema,
  visualBibleReleaseSchema,
} from './visual-bible';
import { PROTOCOL_VERSION } from './protocol';

const ids = {
  binding: '3bd95b99-a923-49f6-bb25-6449c9a11cc1',
  classification: 'f6218864-b666-42bc-89b0-44a1c847a79e',
  group: 'cce7841d-1b77-4e25-9590-0663d7691040',
  look: '1c758c1c-acf3-4860-94e7-94324035d67c',
  project: '02f01f84-0e56-47cf-adbf-e579b81fe935',
  scene: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
  scriptRelease: '0e47afde-667d-488c-b22a-ef9007ca66fe',
  style: '381a5a29-b30d-4369-a716-43addbb8e51e',
  subject: '697869a8-eb4c-4ce4-ac83-f90511170607',
  visualBible: '55c8b712-3158-48eb-a0a3-c55e214b3697',
};

const draft: VisualBibleDraft = {
  continuityGroups: [
    {
      allowDocumentedOverride: false,
      baselineVisualLookId: ids.look,
      changeReason: '角色在本场保持同一造型。',
      continuityGroupId: ids.group,
      dimensions: ['hair', 'wardrobe'],
      expectedCurrentVersionId: null,
      label: '首场角色连续性',
      sceneRefs: [{ scriptSceneId: ids.scene, version: 1 }],
      storyEntityId: ids.subject,
      subjectKind: 'character',
      worldRange: { endOrdinal: 20, startOrdinal: 0 },
    },
  ],
  expectedCurrentVersionId: null,
  lookBindings: [
    {
      continuityGroupId: ids.group,
      expectedCurrentVersionId: null,
      lookBindingId: ids.binding,
      overrideReason: null,
      sceneRef: { scriptSceneId: ids.scene, version: 1 },
      storyEntityId: ids.subject,
      subjectKind: 'character',
      visualLookId: ids.look,
      worldRange: { endOrdinal: 20, startOrdinal: 0 },
    },
  ],
  looks: [
    {
      accessories: ['银色胸针'],
      colorPalette: [{ hex: '#243447', name: '深海蓝', usage: '外套主色' }],
      designIntent: '克制、可靠并保留海上生活痕迹。',
      expectedCurrentVersionId: null,
      hair: '短发，被海风吹乱。',
      kind: 'character',
      label: '沈砚基础造型',
      makeup: '轻微疲惫感。',
      materialNotes: ['旧羊毛与磨损皮革'],
      negativeConstraints: ['禁止现代品牌标识'],
      referenceArtifacts: [],
      silhouette: '窄肩长外套。',
      storyEntityId: ids.subject,
      visualLookId: ids.look,
      wardrobe: ['深蓝长外套'],
    },
  ],
  styleBible: {
    compositionPrinciples: ['人物与负空间保持张力。'],
    expectedCurrentVersionId: null,
    lightingPrinciples: ['低照度侧光。'],
    lineAndShapePrinciples: ['以纵向线条强调压迫感。'],
    materialPrinciples: ['保留潮湿表面反光。'],
    negativeConstraints: ['禁止高饱和糖果色。'],
    palette: [{ hex: '#243447', name: '深海蓝', usage: '主色' }],
    visualStyleBibleId: ids.style,
  },
  visualBibleId: ids.visualBible,
};

describe('Visual Bible contracts', () => {
  it('builds a strict current-Protocol save command', () => {
    const request = createProductionSaveVisualBibleRequest('82c645e0-392b-490e-8ca0-d684c328a969', {
      draft,
      idempotencyKey: 'df9f7a33-450e-4e13-b1d2-50b92db8b0e1',
      projectId: ids.project,
      reason: '  锁定首版视觉圣经草稿。  ',
      scriptReleaseId: ids.scriptRelease,
      visualClassificationVersionId: ids.classification,
    });
    expect(request).toMatchObject({
      operation: 'production.saveVisualBibleVersion',
      payload: { reason: '锁定首版视觉圣经草稿。' },
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      productionSaveVisualBibleRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, providerPrompt: 'forbidden' },
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate identities and inverted world ranges', () => {
    expect(
      visualBibleDraftSchema.safeParse({
        ...draft,
        looks: [draft.looks[0], draft.looks[0]],
      }).success,
    ).toBe(false);
    expect(
      visualBibleDraftSchema.safeParse({
        ...draft,
        lookBindings: [
          { ...draft.lookBindings[0], worldRange: { endOrdinal: 2, startOrdinal: 3 } },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects released lifecycle with revocation metadata', () => {
    expect(
      visualBibleReleaseSchema.safeParse({
        approvedAt: '2026-08-24T10:00:00.000Z',
        approvedBy: 'user',
        changeSummary: '首版。',
        compatibilityDeclaration: '首版无前序。',
        continuityGroupVersionIds: [],
        createdAt: '2026-08-24T10:00:00.000Z',
        createdBy: 'user',
        deliveryBriefReleaseId: ids.project,
        lifecycle: 'released',
        lookBindingVersionIds: [],
        manifestHash: 'a'.repeat(64),
        ownerModule: 'production-visual-development',
        projectId: ids.project,
        provenance: 'user-approved',
        releaseSequence: 1,
        releasedAt: '2026-08-24T10:00:00.000Z',
        releasedBy: 'user',
        revokedAt: '2026-08-24T11:00:00.000Z',
        revokedBy: 'user',
        revocationReason: '不应存在。',
        schemaVersion: 1,
        scriptReleaseId: ids.scriptRelease,
        styleBibleVersionId: ids.style,
        supersededAt: null,
        supersededByReleaseId: null,
        visualBibleReleaseId: ids.binding,
        visualBibleVersionId: ids.visualBible,
        visualClassificationVersionId: ids.classification,
        visualLookVersionIds: [],
      }).success,
    ).toBe(false);
  });
});
