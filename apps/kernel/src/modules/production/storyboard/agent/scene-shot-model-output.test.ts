import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { buildShotPlanVersion } from '../domain/shot-contracts';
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

  it('rejects a candidate that omits a creator-requested continuity dimension', () => {
    const references = createReferences();
    references.requiredContinuityDimensions = ['spatial', 'prop'];
    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(createOutput()), references),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('prop'),
      }),
    );
  });

  it('rejects adjacent maintain states that do not match exactly', () => {
    const references = createReferences();
    const output = createOutput();
    const first = output.shots[0]!;
    output.shots = [
      {
        ...first,
        continuity: [
          {
            dimension: 'spatial',
            entryState: '人物站在门外。',
            exitState: '人物走到过道中央。',
            note: '保持空间连续。',
            transition: 'maintain',
          },
        ],
      },
      {
        ...first,
        continuity: [
          {
            dimension: 'spatial',
            entryState: '人物已经站在档案柜前。',
            exitState: '人物停在档案柜前。',
            note: '保持空间连续。',
            transition: 'maintain',
          },
        ],
      },
    ];

    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(output), references),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('0→1 spatial'),
      }),
    );
  });

  it('merges a compact revision onto the current Shot without repeating unchanged fields', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createOutput()),
      references,
    );
    const draft = initial.shots[0];
    if (draft === undefined) throw new Error('Expected an initial Shot draft.');
    const current = buildShotPlanVersion({
      createdAt: '2026-09-01T00:00:00.000Z',
      current: null,
      draft,
      ids: {
        changeSetId: randomUUID(),
        impactAssessmentId: randomUUID(),
        versionId: randomUUID(),
      },
      lineage: { kind: 'original', sourceShotIds: [] },
      projectId: randomUUID(),
      reason: '建立镜头。',
    });
    references.baseShotSequenceVersionId = randomUUID();
    references.requiredContinuityDimensions = ['spatial', 'lighting'];
    references.currentShots = [
      {
        plan: current,
        sequenceItem: {
          ordinal: 0,
          productionCode: 'SH001',
          sequenceItemId: randomUUID(),
          shotPlanVersionId: current.shotPlanVersionId,
          targetDurationFrames: 240,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
      },
    ];

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        openQuestions: [],
        proposalKind: 'revision',
        shotChanges: [
          {
            continuity: [
              {
                dimension: 'lighting',
                entryState: '门外冷光从人物右后方进入。',
                exitState: '室内顶灯成为主光，冷光只留轮廓。',
                transition: 'must_change',
              },
            ],
            shotIndex: 0,
            targetDurationFrames: 300,
          },
        ],
        shots: [],
        summary: '只调整时长与灯光连续性。',
      }),
      references,
    );

    expect(proposal.sequence).toEqual([
      expect.objectContaining({ shotId: current.shotId, targetDurationFrames: 300 }),
    ]);
    expect(proposal.shots).toHaveLength(1);
    expect(proposal.shots[0]).toMatchObject({
      camera: current.camera,
      expectedCurrentVersionId: current.shotPlanVersionId,
      purpose: current.purpose,
      shotId: current.shotId,
      timing: { targetDurationFrames: 300 },
    });
    expect(proposal.shots[0]?.continuityIntents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dimension: 'spatial' }),
        expect.objectContaining({
          dimension: 'lighting',
          exitState: '室内顶灯成为主光，冷光只留轮廓。',
        }),
      ]),
    );
  });

  it('rejects model arithmetic that misses the creator requested total frame count', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createOutput()),
      references,
    );
    const draft = initial.shots[0];
    if (draft === undefined) throw new Error('Expected an initial Shot draft.');
    const current = buildShotPlanVersion({
      createdAt: '2026-09-01T00:00:00.000Z',
      current: null,
      draft,
      ids: {
        changeSetId: randomUUID(),
        impactAssessmentId: randomUUID(),
        versionId: randomUUID(),
      },
      lineage: { kind: 'original', sourceShotIds: [] },
      projectId: randomUUID(),
      reason: '建立镜头。',
    });
    references.baseShotSequenceVersionId = randomUUID();
    references.currentShots = [
      {
        plan: current,
        sequenceItem: {
          ordinal: 0,
          productionCode: 'SH001',
          sequenceItemId: randomUUID(),
          shotPlanVersionId: current.shotPlanVersionId,
          targetDurationFrames: 240,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
      },
    ];
    references.requestedTotalDurationFrames = 300;

    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          openQuestions: [],
          proposalKind: 'revision',
          shotChanges: [{ continuity: [], shotIndex: 0, targetDurationFrames: 280 }],
          shots: [],
          summary: '调整总时长。',
        }),
        references,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('requested exactly 300 frames'),
      }),
    );
  });

  it('rejects a revision that references an unknown current Shot index', () => {
    const references = createReferences();
    references.baseShotSequenceVersionId = randomUUID();
    references.currentShots = [];
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          openQuestions: [],
          proposalKind: 'revision',
          shotChanges: [{ continuity: [], shotIndex: 3, targetDurationFrames: 120 }],
          shots: [],
          summary: '修改不存在的镜头。',
        }),
        references,
      ),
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
    currentShots: null,
    frameRate: { denominator: 1, numerator: 24 },
    heightPixels: 1080,
    privacy: 'local_only',
    propositionIds: [randomUUID()],
    requiredContinuityDimensions: [],
    requestedTotalDurationFrames: null,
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
    proposalKind: 'full',
    shotChanges: [],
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
