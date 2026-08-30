import { createHash } from 'node:crypto';

import {
  mediaGenerationExecutionInputSchema,
  mediaGenerationExecutionOutputSchema,
  type MediaGenerationAdapterSnapshot,
} from '@narrativeos/contracts';

import type { MediaGenerationExecutionPort } from '../application/media-generation-execution-port';

export class LoopbackMediaGenerationAdapter implements MediaGenerationExecutionPort {
  public constructor(private readonly snapshot: MediaGenerationAdapterSnapshot) {}

  public async execute(input: Parameters<MediaGenerationExecutionPort['execute']>[0]) {
    const validated = mediaGenerationExecutionInputSchema.parse(input);
    if (JSON.stringify(validated.adapter) !== JSON.stringify(this.snapshot)) {
      throw new Error('Execution input does not match the configured Adapter Snapshot.');
    }
    const target = validated.unit.capabilityRequirement.targetMedia;
    return mediaGenerationExecutionOutputSchema.parse({
      durationFrames: target === 'video' ? validated.unit.durationFrames : null,
      executionRequestId: validated.executionRequestId,
      externalExecutionRef: null,
      heightPixels: validated.unit.capabilityRequirement.heightPixels,
      mediaType: target === 'video' ? 'video/mp4' : 'image/png',
      sha256: createHash('sha256').update(JSON.stringify(validated)).digest('hex'),
      targetMedia: target,
      unitId: validated.unit.unitId,
      widthPixels: validated.unit.capabilityRequirement.widthPixels,
    });
  }
}
