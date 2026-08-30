import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from './protocol';
import {
  createProductionStartStoryboardPanelAgentRunRequest,
  storyboardPanelAgentCandidateSchema,
} from './storyboard-panel-agent';

let idSequence = 0;
const nextId = (): string =>
  `43000000-0000-4000-8000-${(++idSequence).toString().padStart(12, '0')}`;

describe('storyboard Panel Agent contracts', () => {
  it('starts from ordinary creator language without exposing internal identifiers', () => {
    const instruction = '给第一场画一版分镜草图，动作转折多留两张。';
    expect(instruction).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);

    const request = createProductionStartStoryboardPanelAgentRunRequest(nextId(), {
      idempotencyKey: nextId(),
      instruction,
      projectId: nextId(),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'local-storyboard',
        providerId: 'loopback_openai',
      },
      scriptSceneId: nextId(),
    });

    expect(request.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(() =>
      createProductionStartStoryboardPanelAgentRunRequest(nextId(), {
        ...request.payload,
        extra: 'not allowed',
      } as typeof request.payload),
    ).toThrow();
  });

  it('accepts artifact-free generated Panels and rejects an injected Artifact', () => {
    const candidate = createCandidate();
    expect(storyboardPanelAgentCandidateSchema.parse(candidate).content.panels).toHaveLength(1);
    expect(() =>
      storyboardPanelAgentCandidateSchema.parse({
        ...candidate,
        content: {
          ...candidate.content,
          panels: [
            {
              ...candidate.content.panels[0],
              artifact: {
                artifactId: nextId(),
                expectedSha256: 'a'.repeat(64),
                source: 'imported',
              },
            },
          ],
        },
      }),
    ).toThrow(/artifact-free/u);
  });
});

function createCandidate() {
  const shotId = nextId();
  const shotPlanVersionId = nextId();
  const panelId = nextId();
  const sequenceItemId = nextId();
  const shotUpstream = {
    cinematicVocabularyReleaseId: 'nos.cinematic:v1',
    coveragePlanVersionId: nextId(),
    deliveryBriefReleaseId: nextId(),
    directingKnowledgeBindingVersionId: nextId(),
    directingProfileVersionId: nextId(),
    directingRulePackReleaseId: 'nos.directing-rules:v1',
    sceneDramaticAnalysisVersionId: nextId(),
    scriptReleaseId: nextId(),
    stagingPlanVersionId: nextId(),
    visualBibleReleaseId: nextId(),
  };
  return {
    candidateId: nextId(),
    content: {
      panels: [
        {
          actionState: '顾鸣推开档案室门，脚步放慢。',
          anchors: {
            scriptActionBlockIds: [nextId()],
            scriptBeatIds: [nextId()],
            scriptDialogueLineIds: [],
            soundIntentOrdinals: [0],
          },
          artifact: null,
          caption: '顾鸣进入档案室。',
          expectedCurrentVersionId: null,
          framing: {
            angleConceptId: null,
            cameraState: '中景跟拍，保留门框和档案柜纵深。',
            compositionConceptIds: ['nos.cinema.composition.attention_target'],
            scaleConceptId: 'nos.cinema.camera.shot_scale.medium',
          },
          kind: 'start',
          panelId,
          relativeFrame: 0,
          shotId,
          shotPlanVersionId,
        },
      ],
      timingItems: [
        {
          durationFrames: 240,
          panelIds: [panelId],
          sequenceItemId,
          shotPlanVersionId,
          transitionInFrames: 0,
          transitionOutFrames: 0,
        },
      ],
    },
    createdAt: '2026-08-30T00:00:00.000Z',
    openQuestions: ['推门后要不要让门外海风声立刻消失？'],
    runId: nextId(),
    sceneRef: { scriptSceneId: nextId(), version: 1 },
    status: 'pending',
    summary: '用一张开场关键帧建立人物进入档案室的空间关系。',
    upstream: {
      baseTimingPlanVersionId: null,
      shotPlanVersionIds: [shotPlanVersionId],
      shotSequenceVersionId: nextId(),
      shotUpstream,
    },
  };
}
