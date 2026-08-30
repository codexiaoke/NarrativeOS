import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  compileSceneShotModelOutput,
  sceneShotModelOutputSchema,
  type SceneShotReferenceContext,
} from './scene-shot-model-output';

describe('scene Shot model output', () => {
  it('grounds an ordinary creator request into safe complete Shot drafts', () => {
    const creatorRequest = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
    expect(creatorRequest).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
    const references = createReferences();
    const output = sceneShotModelOutputSchema.parse(createOutput());

    const proposal = compileSceneShotModelOutput(output, references);

    expect(proposal.summary).toContain('长镜头');
    expect(proposal.sequence).toHaveLength(1);
    expect(proposal.shots[0]).toMatchObject({
      anchors: {
        coverageUnitIds: [references.coverageUnits[0]?.coverageUnitId],
        scriptActionBlockIds: references.coverageUnits[0]?.actionBlockIds,
        scriptBeatIds: references.coverageUnits[0]?.scriptBeatIds,
        scriptDialogueLineIds: references.coverageUnits[0]?.dialogueLineIds,
      },
      baseSequenceVersionId: null,
      capabilityRequirement: {
        heightPixels: 1080,
        privacy: 'local_only',
        widthPixels: 1920,
      },
      expectedCurrentVersionId: null,
      lockSet: { lockedDimensions: ['story', 'look', 'continuity'] },
      reviewState: 'approved',
      upstream: references.upstream,
    });
  });

  it('rejects a candidate that omits required directing coverage', () => {
    const references = createReferences();
    references.coverageUnits.push({
      actionBlockIds: [randomUUID()],
      coverageUnitId: randomUUID(),
      dialogueLineIds: [],
      required: true,
      scriptBeatIds: [randomUUID()],
    });
    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(createOutput()), references),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});

function createReferences(): Mutable<SceneShotReferenceContext> {
  return {
    baseShotSequenceVersionId: null,
    cinematicConceptIds: ['nos.cinema.staging.axis', 'nos.cinema.composition.attention_target'],
    coverageUnits: [
      {
        actionBlockIds: [randomUUID()],
        coverageUnitId: randomUUID(),
        dialogueLineIds: [randomUUID()],
        required: true,
        scriptBeatIds: [randomUUID()],
      },
    ],
    frameRate: { denominator: 1, numerator: 24 },
    heightPixels: 1080,
    privacy: 'local_only',
    propositionIds: [randomUUID()],
    scaleConceptIds: ['nos.cinema.camera.shot_scale.wide'],
    sceneRef: { scriptSceneId: randomUUID(), version: 1 },
    spatialAnchorIds: [randomUUID(), randomUUID()],
    subjects: [
      {
        lookBindingVersionId: null,
        storyEntityId: randomUUID(),
        visualLookVersionId: randomUUID(),
      },
    ],
    upstream: {
      cinematicVocabularyReleaseId: 'nos.cinematic:v1',
      coveragePlanVersionId: randomUUID(),
      deliveryBriefReleaseId: randomUUID(),
      directingKnowledgeBindingVersionId: randomUUID(),
      directingProfileVersionId: randomUUID(),
      directingRulePackReleaseId: 'nos.directing-rules:v1',
      sceneDramaticAnalysisVersionId: randomUUID(),
      scriptReleaseId: randomUUID(),
      stagingPlanVersionId: randomUUID(),
      visualBibleReleaseId: randomUUID(),
    },
    widthPixels: 1920,
  };
}

function createOutput() {
  return {
    openQuestions: ['推门后是否让门外的海风声立刻消失？'],
    shots: [
      {
        alternativeCoverageBoundary: '如果空间无法连续调度，只在顾鸣发现档案柜时切一次。',
        attentionTargets: [{ index: 0, kind: 'subject' }],
        camera: {
          angleTechniqueIndex: null,
          axisStrategy: 'preserve',
          cameraHeight: 'eye_level',
          compositionTechniqueIndices: [1],
          depthOfFieldIntent: '人物清晰，远处档案柜逐步进入可辨认范围。',
          focusTarget: { index: 0, kind: 'subject' },
          lensIntent: '中等焦段贴近人物移动，同时保留档案室纵深。',
          movementTechniqueIndices: [],
          scaleIndex: 0,
          screenDirection: 'left_to_right',
        },
        continuity: [
          {
            dimension: 'spatial',
            entryState: '顾鸣站在档案室门外。',
            exitState: '顾鸣停在目标档案柜前。',
            note: '连续交代门、过道和档案柜的位置。',
            transition: 'must_change',
          },
        ],
        controlCapabilities: ['camera_path', 'character_reference', 'location_reference'],
        coverageUnitIndices: [0],
        directorRationale: '连续移动让空间探索与人物犹疑保持在同一股压力里。',
        editorial: {
          cutInMotivation: '顾鸣推开档案室门。',
          cutOutMotivation: '他在目标柜前停住。',
          rhythmRole: 'establish',
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
        emotionalTarget: '观众跟着顾鸣进入未知空间，逐步感到不安。',
        eyelines: [{ fromSubjectIndex: 0, target: { index: 1, kind: 'spatial_anchor' } }],
        explorationDirections: ['可以调整跟拍距离，但保持完整的空间运动。'],
        handleInFrames: 12,
        handleOutFrames: 12,
        maximumDurationFrames: 288,
        minimumDurationFrames: 192,
        performanceActions: ['推门后放慢脚步，目光沿档案柜编号移动。'],
        propositionIndices: [0],
        purpose: '用一个连续镜头完成入场、空间建立和目标锁定。',
        sound: {
          ambienceIntent: '门外海风逐渐被室内低频嗡鸣取代。',
          audiblePerspective: 'subjective',
          postLapFrames: 0,
          preLapFrames: 0,
          silenceRequired: false,
          soundIntents: ['脚步声随人物深入变得更清晰。'],
        },
        spatialAnchorIndices: [0, 1],
        subjectIndices: [0],
        targetDurationFrames: 240,
        targetMedia: 'storyboard_image',
      },
    ],
    summary: '用一个约十秒的长镜头完成入场、空间建立和目标锁定。',
  };
}

type Mutable<T> = {
  -readonly [K in keyof T]: T[K] extends readonly (infer Item)[] ? Item[] : T[K];
};
