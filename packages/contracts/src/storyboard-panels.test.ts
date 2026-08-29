import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from './protocol';

import {
  createProductionSaveStoryboardDraftRequest,
  storyboardDraftContentSchema,
  storyboardTimingPlanVersionSchema,
  type StoryboardDraftContent,
} from './storyboard-panels';

let idSequence = 0;
const nextId = (): string =>
  `41000000-0000-4000-8000-${(++idSequence).toString().padStart(12, '0')}`;

describe('storyboard Panel and Timing contracts', () => {
  it('accepts typed Panel drafts and keeps Panel, Shot and occurrence identities separate', () => {
    const content = createContent();
    const request = createProductionSaveStoryboardDraftRequest(nextId(), {
      content,
      draftSessionId: nextId(),
      expectedRevision: 0,
      idempotencyKey: nextId(),
      projectId: nextId(),
    });

    expect(request.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(content.panels[0]?.panelId).not.toBe(content.panels[0]?.shotId);
    expect(content.timingItems[0]?.sequenceItemId).not.toBe(content.panels[0]?.panelId);
  });

  it('rejects duplicate Panel positions and transition frames outside an occurrence', () => {
    const content = createContent();
    expect(() =>
      storyboardDraftContentSchema.parse({
        ...content,
        panels: [content.panels[0], { ...content.panels[0], panelId: nextId() }],
      }),
    ).toThrow(/duplicate Panel frames/u);
    expect(() =>
      storyboardDraftContentSchema.parse({
        ...content,
        timingItems: [
          {
            ...content.timingItems[0],
            transitionOutFrames: 73,
          },
        ],
      }),
    ).toThrow(/cannot exceed/u);
  });

  it('rejects non-image media and discontinuous formal record ranges', () => {
    const timingPlanId = nextId();
    const timingPlanVersionId = nextId();
    const changeSetId = nextId();
    const base = {
      changeSet: {
        changeSetId,
        changedFieldIds: ['timing.items'],
        createdAt: '2026-08-24T00:00:00.000Z',
        fromVersionId: null,
        reason: '建立分镜节奏。',
        targetId: timingPlanId,
        targetKind: 'timing_plan',
        toVersionId: timingPlanVersionId,
      },
      contentHash: 'a'.repeat(64),
      createdAt: '2026-08-24T00:00:00.000Z',
      createdBy: 'user',
      frameRate: { denominator: 1_001, numerator: 24_000 },
      impactAssessment: {
        changeSetId,
        createdAt: '2026-08-24T00:00:00.000Z',
        impactAssessmentId: nextId(),
        items: [
          {
            area: 'animatic',
            reason: '节奏需要复核。',
            requiresReview: true,
            severity: 'review',
          },
        ],
        ruleVersion: 'nos.storyboard.impact:v1',
      },
      items: [
        {
          durationFrames: 72,
          panelVersionIds: [nextId()],
          recordEndFrameExclusive: 73,
          recordStartFrame: 1,
          sequenceItemId: nextId(),
          shotPlanVersionId: nextId(),
          transitionInFrames: 0,
          transitionOutFrames: 0,
        },
      ],
      parentVersionId: null,
      projectId: nextId(),
      reason: '建立分镜节奏。',
      scriptSceneRef: { scriptSceneId: nextId(), version: 1 },
      shotSequenceVersionId: nextId(),
      timingPlanId,
      timingPlanVersionId,
      totalDurationFrames: 73,
      version: 1,
    };

    expect(() => storyboardTimingPlanVersionSchema.parse(base)).toThrow(/contiguous/u);
    const content = createContent();
    expect(() =>
      storyboardDraftContentSchema.parse({
        ...content,
        panels: [
          {
            ...content.panels[0],
            artifact: {
              ...content.panels[0]?.artifact,
              artifactId: nextId(),
              expectedSha256: 'b'.repeat(64),
              mediaType: 'audio/wav',
              source: 'imported',
            },
          },
        ],
      }),
    ).toThrow();
  });
});

function createContent(): StoryboardDraftContent {
  const panelId = nextId();
  const shotPlanVersionId = nextId();
  return storyboardDraftContentSchema.parse({
    panels: [
      {
        actionState: '人物拿起证据并确认细节。',
        anchors: {
          scriptActionBlockIds: [nextId()],
          scriptBeatIds: [nextId()],
          scriptDialogueLineIds: [],
          soundIntentOrdinals: [0],
        },
        artifact: {
          artifactId: nextId(),
          expectedSha256: 'a'.repeat(64),
          source: 'imported',
        },
        caption: '关键动作：确认线索。',
        expectedCurrentVersionId: null,
        framing: {
          angleConceptId: null,
          cameraState: '固定机位，保持人物与证据关系。',
          compositionConceptIds: ['nos.cinema.composition.attention_target'],
          scaleConceptId: 'nos.cinema.camera.shot_scale.close_up',
        },
        kind: 'key_action',
        panelId,
        relativeFrame: 24,
        shotId: nextId(),
        shotPlanVersionId,
      },
    ],
    timingItems: [
      {
        durationFrames: 72,
        panelIds: [panelId],
        sequenceItemId: nextId(),
        shotPlanVersionId,
        transitionInFrames: 0,
        transitionOutFrames: 0,
      },
    ],
  });
}
