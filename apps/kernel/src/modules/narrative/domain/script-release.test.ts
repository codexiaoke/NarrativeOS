import { describe, expect, it } from 'vitest';

import {
  deliveryBriefReleaseSchema,
  type DeliveryBriefRelease,
  type VersionDependency,
} from '@narrativeos/contracts';

import { assessDeliveryBriefImpact } from './script-release';

const id = (suffix: number): string =>
  `36000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;
const createdAt = '2026-08-24T00:00:00.000Z';

const dependency: VersionDependency = {
  compatibilityPolicyVersion: 'nos.release.compatibility:v1',
  createdAt,
  createdFrom: 'release_compilation',
  dependencyKind: 'structural',
  selector: {
    fieldPaths: ['deliveryClassification.structure', 'deliveryClassification.language'],
    memberIds: [],
    scope: 'fields',
  },
  upstreamVersionRef: { id: id(1), kind: 'delivery_brief', version: 1 },
  versionDependencyId: id(2),
};

describe('Script Release compatibility policy', () => {
  it('marks a different but semantically equal Delivery Brief compatible and current', () => {
    const assessment = assess(brief(1), brief(2));
    expect(assessment).toMatchObject({
      freshness: 'current',
      items: [],
      overallResult: 'compatible',
    });
  });

  it('marks language and structure changes regeneration-required and stale', () => {
    const locked = brief(1);
    const candidate = brief(2, {
      language: 'en',
      structure: { kind: 'series', targetEpisodeCount: 8, targetEpisodeDurationSeconds: 60 },
    });
    const assessment = assess(locked, candidate);
    expect(assessment).toMatchObject({
      freshness: 'stale',
      overallResult: 'regeneration_required',
      items: expect.arrayContaining([
        expect.objectContaining({ dependencyKind: 'audio', result: 'regeneration_required' }),
        expect.objectContaining({ dependencyKind: 'timing', result: 'regeneration_required' }),
      ]),
    });
  });

  it('blocks pending rights and revoked candidates without mutating the locked release', () => {
    const locked = brief(1);
    expect(assess(locked, brief(2, { rights: 'pending' }))).toMatchObject({
      freshness: 'blocked',
      overallResult: 'blocked',
    });
    const revoked = deliveryBriefReleaseSchema.parse({
      ...brief(3),
      lifecycle: 'revoked',
      revocationReason: 'Rights withdrawn.',
      revokedAt: createdAt,
      revokedBy: 'user',
    });
    expect(assess(locked, revoked)).toMatchObject({
      freshness: 'blocked',
      items: [expect.objectContaining({ fieldPath: 'lifecycle' })],
      overallResult: 'blocked',
    });
    expect(locked).toMatchObject({ lifecycle: 'released', revokedAt: null });
  });

  it('rejects inconsistent lifecycle metadata at the public contract boundary', () => {
    expect(
      deliveryBriefReleaseSchema.safeParse({
        ...brief(1),
        revocationReason: 'Impossible released state.',
        revokedAt: createdAt,
        revokedBy: 'user',
      }).success,
    ).toBe(false);
  });
});

function assess(
  locked: DeliveryBriefRelease,
  candidate: DeliveryBriefRelease,
): ReturnType<typeof assessDeliveryBriefImpact> {
  return assessDeliveryBriefImpact({
    assessedAt: createdAt,
    candidate,
    dependencies: [dependency],
    impactAssessmentId: id(90 + candidate.releaseSequence),
    locked,
    projectId: id(99),
    scriptReleaseId: id(98),
  });
}

function brief(
  releaseSequence: number,
  classification: Partial<DeliveryBriefRelease['deliveryClassification']> = {},
): DeliveryBriefRelease {
  return deliveryBriefReleaseSchema.parse({
    approvedAt: createdAt,
    approvedBy: 'user',
    budget: {
      cloudExecutionRequiresApproval: true,
      currency: 'CNY',
      maximumCostMinorUnits: 100_000,
    },
    changeSummary: `Delivery Brief v${releaseSequence}.`,
    compatibilityDeclaration: 'Compatibility fixture.',
    createdAt,
    createdBy: 'user',
    deliveryBriefReleaseId: id(releaseSequence),
    deliveryClassification: {
      aspectRatio: '16:9',
      contentFormTermId: 'nos.delivery.form.story_video',
      createdAt,
      createdBy: 'user',
      deliveryClassificationVersionId: id(20 + releaseSequence),
      language: 'zh-CN',
      primaryPlatform: 'undecided',
      privacy: 'local-only',
      projectId: id(99),
      provenance: 'user-confirmed',
      quality: 'standard',
      reason: 'Compatibility fixture.',
      reviewStatus: 'accepted',
      rights: 'original',
      structure: { kind: 'single', targetDurationSeconds: 120 },
      version: releaseSequence,
      vocabularyReleaseId: 'nos.core.creative:v1',
      ...classification,
    },
    deliverySpecification: {
      audioCodec: 'aac',
      audioSampleRateHz: 48_000,
      channelLayout: 'stereo',
      colorSpace: 'rec709',
      container: 'mp4',
      frameRate: { denominator: 1_001, numerator: 24_000 },
      heightPixels: 1_080,
      videoCodec: 'h264',
      widthPixels: 1_920,
    },
    lifecycle: 'released',
    manifestHash: releaseSequence.toString(16).padStart(64, '0'),
    ownerModule: 'workspace-project',
    policyDecisionSnapshotRefs: [],
    projectId: id(99),
    provenance: 'user-approved',
    releaseSequence,
    releasedAt: createdAt,
    releasedBy: 'user',
    revocationReason: null,
    revokedAt: null,
    revokedBy: null,
    schemaVersion: 1,
    supersededAt: null,
    supersededByReleaseId: null,
    upstreamReleaseRefs: [],
  });
}
