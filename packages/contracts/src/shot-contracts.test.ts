import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from './protocol';

import {
  createProductionCreateShotPlanRequest,
  productionCreateShotPlanRequestSchema,
  shotPlanDraftSchema,
  shotSequenceDraftSchema,
  type ShotPlanDraft,
} from './shot-contracts';

let idSequence = 0;
const nextId = (): string =>
  `40000000-0000-4000-8000-${(++idSequence).toString().padStart(12, '0')}`;

describe('shot contract schemas', () => {
  it('accepts a typed ShotPlan without Workflow or Provider fields', () => {
    const draft = createDraft();
    const request = createProductionCreateShotPlanRequest(nextId(), {
      draft,
      idempotencyKey: nextId(),
      projectId: nextId(),
      reason: '建立首个镜头生产合同。',
    });

    expect(request.operation).toBe('production.createShotPlanVersion');
    expect(request.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(request.payload.draft.timing.targetDurationFrames).toBe(72);
  });

  it('rejects arbitrary Workflow node fields at the public boundary', () => {
    const draft = createDraft();
    expect(() =>
      productionCreateShotPlanRequestSchema.parse({
        operation: 'production.createShotPlanVersion',
        payload: {
          draft: { ...draft, workflowNodeId: '42' },
          idempotencyKey: nextId(),
          projectId: nextId(),
          reason: '伪造节点绑定。',
        },
        protocolVersion: 17,
        requestId: nextId(),
      }),
    ).toThrow();
  });

  it('rejects invalid frame ranges, overlapping variation and unprotected dialogue', () => {
    const draft = createDraft();
    expect(() =>
      shotPlanDraftSchema.parse({
        ...draft,
        timing: {
          ...draft.timing,
          maximumDurationFrames: 40,
          minimumDurationFrames: 60,
          targetDurationFrames: 50,
        },
      }),
    ).toThrow(/min <= target <= max/u);
    expect(() =>
      shotPlanDraftSchema.parse({
        ...draft,
        variationPolicy: {
          ...draft.variationPolicy,
          allowedDimensions: ['lighting'],
          forbiddenDimensions: ['lighting'],
        },
      }),
    ).toThrow(/disjoint/u);
    expect(() =>
      shotPlanDraftSchema.parse({
        ...draft,
        sound: { ...draft.sound, dialogueLineIds: [nextId()] },
      }),
    ).toThrow(/protected/u);
  });

  it('keeps Sequence occurrence identity separate from ShotPlan identity', () => {
    const shotPlanVersionId = nextId();
    const sequence = shotSequenceDraftSchema.parse({
      expectedCurrentVersionId: null,
      items: [
        {
          existingSequenceItemId: null,
          shotPlanVersionId,
          targetDurationFrames: 72,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
        {
          existingSequenceItemId: null,
          shotPlanVersionId,
          targetDurationFrames: 72,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
      ],
      scriptSceneRef: { scriptSceneId: nextId(), version: 1 },
      shotSequenceId: nextId(),
    });

    expect(sequence.items).toHaveLength(2);
    expect(sequence.items.every((item) => item.existingSequenceItemId === null)).toBe(true);
  });
});

function createDraft(): ShotPlanDraft {
  const ids = {
    action: nextId(),
    attentionEntity: nextId(),
    coverage: nextId(),
    dialogue: nextId(),
    look: nextId(),
    lookBinding: nextId(),
    scene: nextId(),
    shot: nextId(),
    spatial: nextId(),
  };
  const release = () => nextId();
  return {
    alternativeCoverageBoundary: '必要时扩大为双人镜头，但不得改变信息顺序。',
    anchors: {
      coverageUnitIds: [ids.coverage],
      scriptActionBlockIds: [ids.action],
      scriptBeatIds: [nextId()],
      scriptDialogueLineIds: [ids.dialogue],
    },
    attentionTargets: [{ targetId: ids.attentionEntity, targetKind: 'story_entity' }],
    baseSequenceVersionId: null,
    camera: {
      angleConceptId: null,
      axisStrategy: 'preserve',
      cameraHeight: 'eye_level',
      compositionConceptIds: ['nos.cinema.composition.attention_target'],
      depthOfFieldIntent: '保持人物和证据之间的注意关系。',
      focusTarget: { targetId: ids.attentionEntity, targetKind: 'story_entity' },
      lensIntent: '维持自然空间关系，不制造夸张透视。',
      movementConceptIds: [],
      scaleConceptId: 'nos.cinema.camera.shot_scale.close_up',
      screenDirection: 'left_to_right',
    },
    capabilityRequirement: {
      cancellation: 'preferred',
      controlCapabilities: ['character_reference', 'layout'],
      heightPixels: 1_080,
      maximumReferenceCount: 4,
      privacy: 'local_only',
      targetMedia: 'video',
      widthPixels: 1_920,
    },
    continuityIntents: [
      {
        dimension: 'action',
        entryState: '人物开始检查证据。',
        exitState: '人物确认结果并抬头。',
        note: '动作必须完整可剪。',
        transition: 'must_change',
      },
    ],
    directorRationale: '用近景保护确认真相的表演转折。',
    emotionalTarget: '从怀疑转为不得不接受。',
    editorial: {
      cutInMotivation: '人物触碰证据时切入。',
      cutOutMotivation: '人物确认并产生反应后切出。',
      rhythmRole: 'emphasis',
      transitionIn: 'cut',
      transitionOut: 'cut',
    },
    expectedCurrentVersionId: null,
    eyelines: [
      {
        fromStoryEntityId: ids.attentionEntity,
        targetSpatialAnchorId: ids.spatial,
        targetStoryEntityId: null,
      },
    ],
    fallbackPolicy: {
      allowedDegradations: ['candidate_count', 'resolution'],
      neverChangeDimensions: ['story', 'blocking', 'look'],
      note: '不得移除角色身份或动作锚点。',
    },
    lockSet: {
      lockedDimensions: ['story', 'blocking', 'look'],
      lockedReferenceIds: [ids.look, ids.lookBinding],
    },
    mustCommunicatePropositionIds: [],
    performanceActions: ['检查', '迟疑', '确认'],
    purpose: '让观众与角色同时确认关键证据。',
    reviewState: 'approved',
    scriptSceneRef: { scriptSceneId: ids.scene, version: 1 },
    shotId: ids.shot,
    sound: {
      ambienceIntent: '保留房间底噪和证据纸张摩擦声。',
      audiblePerspective: 'subjective',
      dialogueLineIds: [ids.dialogue],
      postLapFrames: 0,
      preLapFrames: 0,
      silenceRequired: false,
      soundIntents: ['对白前短暂降低环境声。'],
    },
    spatialAnchorIds: [ids.spatial],
    subjectBindings: [
      {
        lookBindingVersionId: ids.lookBinding,
        role: 'primary',
        storyEntityId: ids.attentionEntity,
        visualLookVersionId: ids.look,
      },
    ],
    timing: {
      frameRate: { denominator: 1_001, numerator: 24_000 },
      handleInFrames: 12,
      handleOutFrames: 12,
      maximumDurationFrames: 96,
      minimumDurationFrames: 48,
      targetDurationFrames: 72,
    },
    upstream: {
      cinematicVocabularyReleaseId: 'nos.library.cinematic-vocabulary:core:v1',
      coveragePlanVersionId: release(),
      deliveryBriefReleaseId: release(),
      directingKnowledgeBindingVersionId: release(),
      directingProfileVersionId: release(),
      directingRulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v2',
      sceneDramaticAnalysisVersionId: release(),
      scriptReleaseId: release(),
      stagingPlanVersionId: release(),
      visualBibleReleaseId: release(),
    },
    variationPolicy: {
      allowedDimensions: ['lighting', 'composition'],
      candidateCount: 4,
      explorationDirections: ['探索主光方向但保持人物身份和动作。'],
      forbiddenDimensions: ['story', 'blocking', 'look'],
    },
  };
}
