import { describe, expect, it } from 'vitest';

import {
  PROTOCOL_VERSION,
  createProjectCreateRequest,
  createProjectListRequest,
  createProjectOpenRequest,
  kernelRequestSchema,
  projectCreateRequestSchema,
  projectDetailsSchema,
  projectSummarySchema,
  type DeliveryClassificationSelection,
} from './index';

const requestId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
const idempotencyKey = 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef';
const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};

describe('project contracts', () => {
  it('creates fixed operation envelopes without accepting paths', () => {
    expect(
      createProjectCreateRequest(requestId, {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey,
        name: '  Pilot  ',
      }),
    ).toEqual({
      operation: 'project.create',
      payload: { creationSource: 'blank', deliveryClassification, idempotencyKey, name: 'Pilot' },
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
    expect(createProjectListRequest(requestId)).toEqual({
      operation: 'project.list',
      payload: { limit: 50 },
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
    expect(createProjectOpenRequest(requestId, projectId)).toEqual({
      operation: 'project.open',
      payload: { projectId },
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
  });

  it('rejects unknown create fields and invalid names', () => {
    expect(
      projectCreateRequestSchema.safeParse({
        operation: 'project.create',
        payload: {
          creationSource: 'blank',
          deliveryClassification,
          idempotencyKey,
          name: 'Pilot',
          path: '/private/project',
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }).success,
    ).toBe(false);
    expect(
      projectCreateRequestSchema.safeParse({
        operation: 'project.create',
        payload: { creationSource: 'blank', deliveryClassification, idempotencyKey, name: '   ' },
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }).success,
    ).toBe(false);
    expect(
      projectCreateRequestSchema.safeParse({
        operation: 'project.create',
        payload: {
          deliveryClassification: {
            ...deliveryClassification,
            structure: { kind: 'series', targetEpisodeCount: 0, targetEpisodeDurationSeconds: 90 },
          },
          creationSource: 'blank',
          idempotencyKey,
          name: 'Pilot',
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }).success,
    ).toBe(false);
  });

  it('rejects the removed contentType contract and non-Term IDs', () => {
    expect(
      projectCreateRequestSchema.safeParse({
        operation: 'project.create',
        payload: {
          creationSource: 'blank',
          deliveryClassification: { ...deliveryClassification, contentType: 'dynamic-comic' },
          idempotencyKey,
          name: 'Pilot',
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }).success,
    ).toBe(false);
    expect(
      projectCreateRequestSchema.safeParse({
        operation: 'project.create',
        payload: {
          creationSource: 'blank',
          deliveryClassification: {
            ...deliveryClassification,
            contentFormTermId: 'dynamic-comic',
          },
          idempotencyKey,
          name: 'Pilot',
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }).success,
    ).toBe(false);
  });

  it('keeps project summaries free of storage paths', () => {
    expect(
      projectSummarySchema.safeParse({
        createdAt: '2026-08-23T10:00:00.000Z',
        formatVersion: 1,
        name: 'Pilot',
        projectId,
        status: 'active',
      }).success,
    ).toBe(true);
    expect(
      projectSummarySchema.safeParse({
        absolutePath: '/private/project',
        createdAt: '2026-08-23T10:00:00.000Z',
        formatVersion: 1,
        name: 'Pilot',
        projectId,
        status: 'active',
      }).success,
    ).toBe(false);
  });

  it('returns project details with a formal Delivery Classification version', () => {
    const deliveryClassificationVersion = {
      ...deliveryClassification,
      createdAt: '2026-08-23T10:00:00.000Z',
      createdBy: 'user',
      deliveryClassificationVersionId: '919eb22c-63d6-4dca-a86f-fb1543f80fc8',
      projectId,
      provenance: 'user-confirmed',
      reason: 'Initial project delivery classification.',
      reviewStatus: 'accepted',
      version: 1,
      vocabularyReleaseId: 'nos.core.creative:v1',
    };
    expect(
      projectDetailsSchema.safeParse({
        createdAt: '2026-08-23T10:00:00.000Z',
        creationSource: 'blank',
        deliveryClassification: deliveryClassificationVersion,
        formatVersion: 1,
        name: 'Pilot',
        projectId,
        status: 'active',
      }).success,
    ).toBe(true);
    expect(
      projectDetailsSchema.safeParse({
        createdAt: '2026-08-23T10:00:00.000Z',
        creationSource: 'blank',
        currentSnapshotId: 'internal',
        deliveryClassification: deliveryClassificationVersion,
        formatVersion: 1,
        name: 'Pilot',
        projectId,
        status: 'active',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown Kernel operations', () => {
    expect(
      kernelRequestSchema.safeParse({
        operation: 'project.deleteEverything',
        payload: {},
        protocolVersion: PROTOCOL_VERSION,
        requestId,
      }).success,
    ).toBe(false);
  });
});
