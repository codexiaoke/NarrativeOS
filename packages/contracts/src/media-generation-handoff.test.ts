import { describe, expect, it } from 'vitest';

import {
  mediaGenerationExecutionInputSchema,
  mediaGenerationExecutionOutputSchema,
  sceneMediaGenerationHandoffSchema,
  type SceneMediaGenerationHandoff,
} from './media-generation-handoff';

const id = (suffix: number) => `00000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;
const hash = 'a'.repeat(64);

function readyHandoff(): SceneMediaGenerationHandoff {
  return {
    blockers: [],
    compilerVersion: 'nos.scene-media-handoff.compiler:v1',
    contentHash: hash,
    createdAt: '2026-08-30T03:00:00.000Z',
    createdBy: 'system',
    generationHandoffId: id(1),
    generationHandoffVersionId: id(2),
    parentVersionId: null,
    projectId: id(3),
    readiness: 'ready',
    reason: '这场戏已经定稿，准备关键画面和镜头视频。',
    scriptSceneRef: { scriptSceneId: id(5), version: 1 },
    units: [
      {
        capabilityRequirement: {
          cancellation: 'required',
          controlCapabilities: ['character_reference'],
          heightPixels: 1080,
          maximumReferenceCount: 4,
          privacy: 'local_only',
          targetMedia: 'still_image',
          widthPixels: 1920,
        },
        durationFrames: null,
        frameRate: { denominator: 1, numerator: 24 },
        intent: {
          actionState: '顾鸣捏紧船票，停在档案柜前。',
          cameraIntent: '中近景，轻微低机位，人物偏右。',
          caption: '顾鸣发现船票背面的父亲签名。',
          emotionalTarget: '迟疑转为警觉。',
          performanceActions: ['先辨认字迹，再看向门外'],
          purpose: '让观众意识到船票是父亲留下的线索。',
          soundIntents: ['远处汽笛压住一半呼吸声'],
        },
        kind: 'panel_image',
        panelVersionIds: [id(7)],
        referenceRequirement: {
          lockedReferenceIds: [id(8)],
          maximumReferenceCount: 4,
          requiredKinds: ['character_look', 'object'],
        },
        sequenceItemId: id(9),
        shotPlanVersionId: id(10),
        unitId: id(11),
      },
    ],
    upstream: {
      continuityReportVersionId: id(12),
      deliveryClassificationVersionId: id(13),
      shotPlanVersionIds: [id(10)],
      shotSequenceVersionId: id(14),
      storyboardPanelVersionIds: [id(7)],
      timingPlanVersionId: id(15),
    },
    version: 1,
  };
}

describe('scene media generation handoff contracts', () => {
  it('accepts a provider-neutral immutable generation handoff', () => {
    expect(sceneMediaGenerationHandoffSchema.parse(readyHandoff()).readiness).toBe('ready');
  });

  it('rejects provider implementation fields and inconsistent readiness', () => {
    expect(() =>
      sceneMediaGenerationHandoffSchema.parse({
        ...readyHandoff(),
        providerUrl: 'http://127.0.0.1:8188',
      }),
    ).toThrow();
    expect(() =>
      sceneMediaGenerationHandoffSchema.parse({
        ...readyHandoff(),
        blockers: [
          {
            code: 'MISSING_CONTINUITY_REPORT',
            message: '还没有完成连续性检查。',
            scope: 'continuity',
            sequenceItemId: null,
          },
        ],
      }),
    ).toThrow(/readiness/u);
  });

  it('prevents local-only work from being routed to a cloud adapter', () => {
    const unit = readyHandoff().units[0];
    expect(() =>
      mediaGenerationExecutionInputSchema.parse({
        adapter: {
          adapterId: 'cloud-image',
          adapterVersion: '1.0.0',
          executionMode: 'cloud',
          maximumHeightPixels: 2048,
          maximumReferenceCount: 8,
          maximumWidthPixels: 2048,
          supportedControls: ['character_reference'],
          supportedTargetMedia: ['still_image'],
        },
        executionRequestId: id(16),
        generationHandoffContentHash: hash,
        generationHandoffVersionId: id(2),
        projectId: id(3),
        unit,
      }),
    ).toThrow(/Local-only/u);
  });

  it('validates technical image and video outputs without adopting project content', () => {
    expect(
      mediaGenerationExecutionOutputSchema.parse({
        durationFrames: null,
        executionRequestId: id(16),
        externalExecutionRef: 'job-42',
        heightPixels: 1080,
        mediaType: 'image/png',
        sha256: 'b'.repeat(64),
        targetMedia: 'still_image',
        unitId: id(11),
        widthPixels: 1920,
      }).targetMedia,
    ).toBe('still_image');
    expect(() =>
      mediaGenerationExecutionOutputSchema.parse({
        durationFrames: null,
        executionRequestId: id(16),
        externalExecutionRef: 'job-43',
        heightPixels: 1080,
        mediaType: 'image/png',
        sha256: 'c'.repeat(64),
        targetMedia: 'video',
        unitId: id(11),
        widthPixels: 1920,
      }),
    ).toThrow(/media type|duration/u);
  });
});
