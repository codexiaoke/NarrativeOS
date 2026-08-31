import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type {
  ShotPlanVersion,
  ShotSequenceVersion,
  StoryboardPanelVersion,
} from '@narrativeos/contracts';

import type { StoryboardPanelAgentContextSource } from '../application/storyboard-panels-service';
import { compileStoryboardPanelContext } from './storyboard-panel-context-compiler';
import {
  compileStoryboardPanelModelOutput,
  storyboardPanelModelOutputSchema,
  type StoryboardPanelReferenceContext,
} from './storyboard-panel-model-output';

describe('storyboard Panel model output', () => {
  it('grounds ordinary creator language into artifact-free Panel and Timing drafts', () => {
    const creatorRequest = '给第一场画一版分镜草图，动作转折多留两张。';
    expect(creatorRequest).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
    const references = createReferences();
    const output = storyboardPanelModelOutputSchema.parse({
      openQuestions: ['柜门打开前要不要多留一张手停住的画面？'],
      shots: [
        {
          panels: [
            {
              actionState: '顾鸣刚推开档案室门。',
              cameraState: '中景跟拍，门框压住画面左侧。',
              caption: '顾鸣进入档案室。',
              kind: 'start',
              relativeFrame: 0,
            },
            {
              actionState: '顾鸣的手停在被改写的柜门前。',
              cameraState: '保持同一轴线，柜门编号成为视觉中心。',
              caption: '他发现编号被人改过。',
              kind: 'key_action',
              relativeFrame: 120,
            },
            {
              actionState: '顾鸣收回手，抬眼确认门外没有跟随者。',
              cameraState: '同轴线收紧景别，以顾鸣的反应结束镜头。',
              caption: '顾鸣确认异样并收住动作。',
              kind: 'end',
              relativeFrame: 239,
            },
          ],
          shotIndex: 0,
        },
      ],
      summary: '用入场和停手两张关键画面保留长镜头里的动作转折。',
    });

    const proposal = compileStoryboardPanelModelOutput(output, references);

    expect(proposal.content.panels).toHaveLength(3);
    expect(proposal.content.panels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ artifact: null, relativeFrame: 0 }),
        expect.objectContaining({ artifact: null, relativeFrame: 120 }),
        expect.objectContaining({ artifact: null, relativeFrame: 239 }),
      ]),
    );
    expect(proposal.content.timingItems).toEqual([
      expect.objectContaining({ durationFrames: 240, panelIds: expect.any(Array) }),
    ]);
    expect(proposal.content.panels[0]?.anchors.scriptBeatIds).toEqual([
      references.plans[0]?.plan.anchors.scriptBeatIds[0],
    ]);
  });

  it('rejects missing Shot coverage and frames outside the occurrence', () => {
    const references = createReferences();
    expect(() =>
      compileStoryboardPanelModelOutput(
        {
          openQuestions: [],
          shots: [],
          summary: '缺少镜头。',
        },
        references,
      ),
    ).toThrow(/each locked Shot Plan index exactly once/u);
    expect(() =>
      compileStoryboardPanelModelOutput(
        {
          openQuestions: [],
          shots: [
            {
              panels: [
                {
                  actionState: '超出镜头时长。',
                  cameraState: '固定机位。',
                  caption: '非法帧。',
                  kind: 'end',
                  relativeFrame: 240,
                },
              ],
              shotIndex: 0,
            },
          ],
          summary: '非法帧。',
        },
        references,
      ),
    ).toThrow(/must be greater than -1 and below 240/u);
  });

  it('rejects sparse or unclosed Shot coverage before it can become formal', () => {
    const references = createReferences();
    expect(() =>
      compileStoryboardPanelModelOutput(
        {
          openQuestions: [],
          shots: [
            {
              panels: [panelOutput('start', 0), panelOutput('end', 239)],
              shotIndex: 0,
            },
          ],
          summary: '只有起止两张，无法覆盖长镜头的过程变化。',
        },
        references,
      ),
    ).toThrow(/requires at least 3 Panels/u);
    expect(() =>
      compileStoryboardPanelModelOutput(
        {
          openQuestions: [],
          shots: [
            {
              panels: [
                panelOutput('start', 0),
                panelOutput('key_action', 120),
                panelOutput('end', 220),
              ],
              shotIndex: 0,
            },
          ],
          summary: '末板没有落在镜头最后一帧。',
        },
        references,
      ),
    ).toThrow(/must end with an end Panel at frame 239/u);
  });

  it('compiles a bounded context without leaking formal identifiers to the model', () => {
    const references = createReferences();
    const source: StoryboardPanelAgentContextSource = {
      currentPanels: [],
      currentTiming: null,
      plans: references.plans.map((item) => item.plan),
      sequence: references.sequence,
    };
    const compiled = compileStoryboardPanelContext({
      instruction: '这场的动作转折多留两张，别把长镜头切碎。',
      source,
    });

    expect(compiled.contextJson).not.toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/iu,
    );
    expect(compiled.userPrompt).toContain('这场的动作转折多留两张，别把长镜头切碎。');
    expect(compiled.upstream.shotSequenceVersionId).toBe(references.sequence.shotSequenceVersionId);
    expect(JSON.parse(compiled.contextJson).shots[0]).toMatchObject({
      requiredEndFrame: 239,
      requiredPanelCount: 3,
      requiredStartFrame: 0,
    });
    expect(compiled.systemPrompt).toContain(
      '不能因 creator_request 要求少改或保持旧板而省略完整覆盖',
    );
  });
});

function panelOutput(
  kind: 'camera_key' | 'end' | 'key_action' | 'start' | 'transition',
  relativeFrame: number,
) {
  return {
    actionState: '人物动作状态清晰可判定。',
    cameraState: '保持既定轴线和构图关系。',
    caption: '关键画面。',
    kind,
    relativeFrame,
  };
}

function createReferences(): StoryboardPanelReferenceContext {
  const shotPlanVersionId = randomUUID();
  const scriptSceneId = randomUUID();
  const upstream = {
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
  };
  const plan = {
    anchors: {
      scriptActionBlockIds: [randomUUID()],
      scriptBeatIds: [randomUUID()],
      scriptDialogueLineIds: [],
    },
    camera: {
      angleConceptId: null,
      cameraHeight: 'eye_level',
      compositionConceptIds: ['nos.cinema.composition.attention_target'],
      depthOfFieldIntent: '人物清晰，档案柜逐渐进入可辨认范围。',
      lensIntent: '中等焦段跟拍。',
      scaleConceptId: 'nos.cinema.camera.shot_scale.medium',
      screenDirection: 'left_to_right',
    },
    continuityIntents: [],
    emotionalTarget: '跟随人物进入未知空间。',
    performanceActions: ['推门后放慢脚步。'],
    purpose: '连续交代入场、空间和目标。',
    shotId: randomUUID(),
    shotPlanVersionId,
    sound: {
      ambienceIntent: '门外海风逐渐被室内嗡鸣取代。',
      soundIntents: ['脚步逐渐清晰。'],
    },
    upstream,
  } as unknown as ShotPlanVersion;
  const sequence = {
    frameRate: { denominator: 1, numerator: 30 },
    items: [
      {
        sequenceItemId: randomUUID(),
        shotPlanVersionId,
        targetDurationFrames: 240,
        transitionInFrames: 0,
        transitionOutFrames: 0,
      },
    ],
    scriptSceneRef: { scriptSceneId, version: 1 },
    shotSequenceVersionId: randomUUID(),
  } as unknown as ShotSequenceVersion;
  return {
    currentTiming: null,
    plans: [
      {
        currentPanels: [] as StoryboardPanelVersion[],
        maximumRelativeFrameExclusive: 240,
        plan,
      },
    ],
    sequence,
  };
}
