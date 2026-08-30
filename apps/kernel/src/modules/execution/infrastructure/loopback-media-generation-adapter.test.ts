import { describe, expect, it } from 'vitest';

import type {
  MediaGenerationAdapterSnapshot,
  MediaGenerationExecutionInput,
} from '@narrativeos/contracts';

import { LoopbackMediaGenerationAdapter } from './loopback-media-generation-adapter';

const id = (suffix: number) => `00000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

const adapter: MediaGenerationAdapterSnapshot = {
  adapterId: 'loopback-media',
  adapterVersion: '1.0.0',
  executionMode: 'local' as const,
  maximumHeightPixels: 2160,
  maximumReferenceCount: 8,
  maximumWidthPixels: 3840,
  supportedControls: ['character_reference', 'start_frame', 'end_frame'],
  supportedTargetMedia: ['still_image', 'video'],
};

function input(targetMedia: 'still_image' | 'video'): MediaGenerationExecutionInput {
  return {
    adapter,
    executionRequestId: id(targetMedia === 'video' ? 2 : 1),
    generationHandoffContentHash: 'a'.repeat(64),
    generationHandoffVersionId: id(3),
    projectId: id(4),
    unit: {
      capabilityRequirement: {
        cancellation: 'required' as const,
        controlCapabilities:
          targetMedia === 'video'
            ? ['character_reference', 'start_frame', 'end_frame']
            : ['character_reference'],
        heightPixels: 1080,
        maximumReferenceCount: 4,
        privacy: 'local_only' as const,
        targetMedia,
        widthPixels: 1920,
      },
      durationFrames: targetMedia === 'video' ? 72 : null,
      frameRate: { denominator: 1, numerator: 24 },
      intent: {
        actionState: '顾鸣翻看船票。',
        cameraIntent: '中近景，焦点从票面转到眼神。',
        caption: '他在背面发现父亲的签名。',
        emotionalTarget: '迟疑转为警觉。',
        performanceActions: ['拇指压住票角'],
        purpose: '揭示新的线索。',
        soundIntents: ['门外脚步逐渐靠近'],
      },
      kind: targetMedia === 'video' ? ('shot_video' as const) : ('panel_image' as const),
      panelVersionIds: [id(5)],
      referenceRequirement: {
        lockedReferenceIds: [id(6)],
        maximumReferenceCount: 4,
        requiredKinds: ['character_look' as const],
      },
      sequenceItemId: id(7),
      shotPlanVersionId: id(8),
      unitId: id(targetMedia === 'video' ? 10 : 9),
    },
  };
}

describe('LoopbackMediaGenerationAdapter', () => {
  it('proves the image and video execution boundary without creating project facts', async () => {
    const loopback = new LoopbackMediaGenerationAdapter(adapter);
    const image = await loopback.execute(input('still_image'));
    const video = await loopback.execute(input('video'));

    expect(image.mediaType).toBe('image/png');
    expect(image.durationFrames).toBeNull();
    expect(video.mediaType).toBe('video/mp4');
    expect(video.durationFrames).toBe(72);
    expect(image.externalExecutionRef).toBeNull();
  });
});
