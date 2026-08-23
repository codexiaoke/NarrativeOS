import { describe, expect, it } from 'vitest';

import {
  createNarrativePublishScriptReleaseRequest,
  createProjectPublishDeliveryBriefRequest,
  dependencySelectorSchema,
  narrativePublishScriptReleaseRequestSchema,
  projectPublishDeliveryBriefRequestSchema,
} from './release';
import { PROTOCOL_VERSION } from './protocol';

const id = (suffix: number): string =>
  `35000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

const deliveryPayload = {
  budget: {
    cloudExecutionRequiresApproval: true,
    currency: 'CNY',
    maximumCostMinorUnits: 20_000,
  },
  changeSummary: '锁定首版交付约束。',
  compatibilityDeclaration: '供首版剧本发布使用。',
  deliverySpecification: {
    audioCodec: 'aac' as const,
    audioSampleRateHz: 48_000 as const,
    channelLayout: 'stereo' as const,
    colorSpace: 'rec709' as const,
    container: 'mp4' as const,
    frameRate: { denominator: 1_001, numerator: 24_000 },
    heightPixels: 1_080,
    videoCodec: 'h264' as const,
    widthPixels: 1_920,
  },
  expectedCurrentDeliveryBriefReleaseId: null,
  idempotencyKey: id(2),
  projectId: id(3),
};

describe('Delivery Brief and Script Release contracts', () => {
  it('builds a strict current-Protocol Delivery Brief request with rational frame rate and budget', () => {
    expect(createProjectPublishDeliveryBriefRequest(id(1), deliveryPayload)).toMatchObject({
      operation: 'project.publishDeliveryBriefRelease',
      payload: {
        budget: { currency: 'CNY', maximumCostMinorUnits: 20_000 },
        deliverySpecification: { frameRate: { denominator: 1_001, numerator: 24_000 } },
      },
      protocolVersion: PROTOCOL_VERSION,
    });
  });

  it('rejects a caller-forged classification and malformed delivery specification', () => {
    const request = createProjectPublishDeliveryBriefRequest(id(1), deliveryPayload);
    expect(
      projectPublishDeliveryBriefRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, deliveryClassification: { aspectRatio: '9:16' } },
      }).success,
    ).toBe(false);
    expect(
      projectPublishDeliveryBriefRequestSchema.safeParse({
        ...request,
        payload: {
          ...request.payload,
          deliverySpecification: {
            ...request.payload.deliverySpecification,
            frameRate: { denominator: 0, numerator: 24_000 },
          },
        },
      }).success,
    ).toBe(false);
  });

  it('builds a strict Script Release request and rejects unknown fields', () => {
    const request = createNarrativePublishScriptReleaseRequest(id(4), {
      changeSummary: '锁定首版剧本。',
      compatibilityDeclaration: '与当前交付简报一致。',
      deliveryBriefReleaseId: id(5),
      expectedCurrentScriptReleaseId: null,
      idempotencyKey: id(6),
      projectId: id(3),
      reason: '进入视觉开发。',
      structuredScriptVersionId: id(7),
    });
    expect(request).toMatchObject({
      operation: 'narrative.publishScriptRelease',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      narrativePublishScriptReleaseRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, sql: 'SELECT *' },
      }).success,
    ).toBe(false);
  });

  it('enforces release, field and member dependency selector invariants', () => {
    expect(
      dependencySelectorSchema.safeParse({
        fieldPaths: ['deliveryClassification.language'],
        memberIds: [],
        scope: 'release',
      }).success,
    ).toBe(false);
    expect(
      dependencySelectorSchema.safeParse({ fieldPaths: [], memberIds: [], scope: 'fields' })
        .success,
    ).toBe(false);
    expect(
      dependencySelectorSchema.safeParse({
        fieldPaths: [],
        memberIds: [id(8)],
        scope: 'members',
      }).success,
    ).toBe(true);
  });
});
