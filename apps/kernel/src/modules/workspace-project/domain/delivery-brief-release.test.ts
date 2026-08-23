import { describe, expect, it } from 'vitest';

import type { DeliveryOutputSpecification } from '@narrativeos/contracts';

import { deliveryBriefManifestHash, validateDeliverySpecification } from './delivery-brief-release';

const specification: DeliveryOutputSpecification = {
  audioCodec: 'aac',
  audioSampleRateHz: 48_000,
  channelLayout: 'stereo',
  colorSpace: 'rec709',
  container: 'mp4',
  frameRate: { denominator: 1_001, numerator: 24_000 },
  heightPixels: 1_080,
  videoCodec: 'h264',
  widthPixels: 1_920,
};

describe('Delivery Brief Release domain', () => {
  it('requires resolution to match an authoritative standard aspect ratio exactly', () => {
    expect(() => validateDeliverySpecification('16:9', specification)).not.toThrow();
    expect(() =>
      validateDeliverySpecification('9:16', { ...specification, heightPixels: 1_920 }),
    ).toThrowError('Delivery resolution must match the authoritative aspect ratio.');
    expect(() => validateDeliverySpecification('other', specification)).not.toThrow();
  });

  it('creates an order-independent canonical manifest hash', () => {
    expect(deliveryBriefManifestHash({ budget: 100, format: 'mp4' })).toBe(
      deliveryBriefManifestHash({ format: 'mp4', budget: 100 }),
    );
    expect(deliveryBriefManifestHash({ budget: 101, format: 'mp4' })).not.toBe(
      deliveryBriefManifestHash({ format: 'mp4', budget: 100 }),
    );
  });
});
