import { describe, expect, it } from 'vitest';

import {
  coveragePlanDraftSchema,
  createProductionCreateCoveragePlanRequest,
  createProductionCreateDirectingProfileRequest,
  createProductionCreateSceneDramaticAnalysisRequest,
  createProductionCreateStagingPlanRequest,
  directingProfileDraftSchema,
  productionCreateDirectingProfileRequestSchema,
  stagingPlanDraftSchema,
} from './directing-plans';
import { PROTOCOL_VERSION } from './protocol';

const id = (suffix: number): string =>
  `39000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('Directing plans contracts', () => {
  it('builds strict current-Protocol commands for the four-layer dependency chain', () => {
    const profile = createProductionCreateDirectingProfileRequest(id(1), {
      draft: profileDraft(),
      idempotencyKey: id(2),
      projectId: id(3),
      reason: '锁定项目导演档案。',
      upstream: {
        cinematicVocabularyReleaseId: 'nos.library.cinematic-vocabulary:v1',
        deliveryBriefReleaseId: id(4),
        directingKnowledgeBindingVersionId: id(5),
        directingRulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v2',
        scriptReleaseId: id(6),
        visualBibleReleaseId: id(7),
      },
    });
    const analysis = createProductionCreateSceneDramaticAnalysisRequest(id(8), {
      draft: analysisDraft(),
      idempotencyKey: id(9),
      projectId: id(3),
      reason: '锁定场景戏剧分析。',
    });
    const staging = createProductionCreateStagingPlanRequest(id(10), {
      draft: stagingDraft(),
      idempotencyKey: id(11),
      projectId: id(3),
      reason: '锁定场面调度。',
      visualBibleReleaseId: id(7),
    });
    const coverage = createProductionCreateCoveragePlanRequest(id(12), {
      draft: coverageDraft(),
      idempotencyKey: id(13),
      projectId: id(3),
      reason: '锁定覆盖计划。',
    });

    expect(
      [profile, analysis, staging, coverage].map((request) => request.protocolVersion),
    ).toEqual(Array.from({ length: 4 }, () => PROTOCOL_VERSION));
    expect([profile.operation, analysis.operation, staging.operation, coverage.operation]).toEqual([
      'production.createDirectingProfileVersion',
      'production.createSceneDramaticAnalysisVersion',
      'production.createStagingPlanVersion',
      'production.createCoveragePlanVersion',
    ]);
    expect(() =>
      productionCreateDirectingProfileRequestSchema.parse({
        ...profile,
        payload: { ...profile.payload, prompt: 'forbidden' },
      }),
    ).toThrow();
  });

  it('keeps POV and allowed/forbidden cinematic techniques internally consistent', () => {
    expect(() =>
      directingProfileDraftSchema.parse({
        ...profileDraft(),
        pointOfViewCharacterIds: [],
      }),
    ).toThrow(/exactly one/u);
    expect(() =>
      directingProfileDraftSchema.parse({
        ...profileDraft(),
        forbiddenTechniqueConceptIds: ['nos.cinema.camera.close_up'],
      }),
    ).toThrow(/disjoint/u);
  });

  it('rejects staging with unknown anchors and duplicate coverage identities', () => {
    expect(() =>
      stagingPlanDraftSchema.parse({
        ...stagingDraft(),
        movements: [{ ...stagingDraft().movements[0], toAnchorId: id(99) }],
      }),
    ).toThrow(/unknown anchor/u);
    expect(() =>
      coveragePlanDraftSchema.parse({
        ...coverageDraft(),
        coverageUnits: [coverageDraft().coverageUnits[0], coverageDraft().coverageUnits[0]],
      }),
    ).toThrow(/unique/u);
  });
});

function profileDraft() {
  return {
    allowedTechniqueConceptIds: ['nos.cinema.camera.close_up'],
    audienceRelationship: 'intimate' as const,
    continuityStrategy: 'classical' as const,
    directingProfileId: id(20),
    expectedCurrentVersionId: null,
    forbiddenTechniqueConceptIds: ['nos.cinema.editing.jump_cut'],
    narrativePov: 'single_character' as const,
    performancePrinciples: ['表演动作先于解释性对白。'],
    pointOfViewCharacterIds: [id(21)],
    rhythmStrategy: '由克制观察逐步压缩到转折。',
    soundPrinciples: ['保留环境底并让关键信息清晰。'],
    visualPrinciples: ['用空间距离表达关系变化。'],
  };
}

function analysisDraft() {
  return {
    audienceInformation: [
      { intent: 'understand' as const, note: '观众确认地点事实。', propositionId: id(22) },
    ],
    beatAnalyses: [
      {
        audienceIntent: 'understand' as const,
        conflict: '证据与旧信念冲突。',
        objective: '验证证据。',
        performanceActions: ['角色停顿后触碰证物。'],
        scriptBeatId: id(23),
        strategy: '先观察再确认。',
        subtext: '害怕真相成立。',
        turningPoint: '证据被验证。',
      },
    ],
    conflict: '旧信念与新证据冲突。',
    directingProfileVersionId: id(24),
    exitState: '角色接受必须行动。',
    expectedCurrentVersionId: null,
    mustPreserve: ['验证动作与关键停顿。'],
    objective: '让角色和观众同时确认真相。',
    pointOfViewCharacterIds: [id(21)],
    prohibitedEarlyDisclosurePropositionIds: [],
    requiredDialogueLineIds: [id(25)],
    sceneDramaticAnalysisId: id(26),
    sceneRef: { scriptSceneId: id(27), version: 1 },
    valueShift: { from: '怀疑', to: '确认' },
  };
}

function stagingDraft() {
  return {
    expectedCurrentVersionId: null,
    movements: [
      {
        description: '角色从门口走到证物桌。',
        fromAnchorId: id(30),
        interactionEntityId: id(33),
        movementId: id(34),
        order: 0,
        scriptActionBlockId: id(35),
        scriptBeatId: id(23),
        storyEntityId: id(21),
        toAnchorId: id(31),
      },
    ],
    participants: [
      {
        entryAnchorId: id(30),
        exitAnchorId: id(31),
        finalFacing: 'camera_left' as const,
        initialEyelineTargetEntityId: id(33),
        initialFacing: 'scene_front' as const,
        storyEntityId: id(21),
      },
    ],
    sceneDramaticAnalysisVersionId: id(28),
    spatialAnchors: [
      { anchorKind: 'entry' as const, label: '门口', spatialAnchorId: id(30), storyEntityId: null },
      {
        anchorKind: 'zone' as const,
        label: '证物桌',
        spatialAnchorId: id(31),
        storyEntityId: null,
      },
    ],
    spatialAxis: '门口到证物桌建立主轴。',
    stagingPlanId: id(32),
  };
}

function coverageDraft() {
  return {
    coveragePlanId: id(40),
    coverageUnits: [
      {
        alternativeStrategy: '空间不足时使用双人中景。',
        continuityProtections: ['axis', 'eyeline'] as Array<'axis' | 'eyeline'>,
        coverageType: 'master' as const,
        coverageUnitId: id(41),
        coveredActionBlockIds: [id(35)],
        coveredDialogueLineIds: [id(25)],
        coveredScriptBeatIds: [id(23)],
        performanceActions: ['保留触碰证物前的停顿。'],
        purpose: '完整保护验证动作和对白。',
        required: true,
      },
    ],
    editorialRiskNotes: ['必须保留转折前后的反应时间。'],
    expectedCurrentVersionId: null,
    sceneDramaticAnalysisVersionId: id(28),
    stagingPlanVersionId: id(42),
  };
}
