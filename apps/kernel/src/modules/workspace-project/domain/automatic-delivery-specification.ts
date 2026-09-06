import type { ProjectDetails } from '@narrativeos/contracts';

/** Initial text planning specification; it does not claim a renderer's capabilities. */
export function automaticDeliverySpecification(
  aspectRatio: ProjectDetails['deliveryClassification']['aspectRatio'],
) {
  const dimensions =
    aspectRatio === '9:16'
      ? { heightPixels: 1_920, widthPixels: 1_080 }
      : aspectRatio === '1:1'
        ? { heightPixels: 1_080, widthPixels: 1_080 }
        : aspectRatio === '4:3'
          ? { heightPixels: 1_080, widthPixels: 1_440 }
          : { heightPixels: 1_080, widthPixels: 1_920 };
  return {
    audioCodec: 'aac' as const,
    audioSampleRateHz: 48_000 as const,
    channelLayout: 'stereo' as const,
    colorSpace: 'rec709' as const,
    container: 'mp4' as const,
    frameRate: { denominator: 1, numerator: 24 },
    ...dimensions,
    videoCodec: 'h264' as const,
  };
}
