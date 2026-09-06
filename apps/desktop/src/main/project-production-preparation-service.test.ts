import { randomUUID } from 'node:crypto';
import {
  PROTOCOL_VERSION,
  PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION,
  productionCreativeSourceSchema,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';

import {
  findCurrentVisualBibleVersion,
  ProjectProductionPreparationService,
} from './project-production-preparation-service';

const id = (suffix: number): string =>
  `38000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('ProjectProductionPreparationService', () => {
  it('prepares formal creative documents without assembling or publishing legacy copies', async () => {
    const projectId = randomUUID();
    const documentId = randomUUID();
    const versionId = randomUUID();
    const source = productionCreativeSourceSchema.parse({
      kind: 'creative_documents',
      documents: [{ documentId, versionId, documentType: 'episode_screenplay' }],
      deliveryClassificationVersionId: randomUUID(),
      designFingerprint: 'a'.repeat(64),
      fingerprint: 'b'.repeat(64),
      scenes: [
        {
          documentId,
          versionId,
          episodeNumber: 1,
          episodeTitle: '潮水',
          sceneNumber: 1,
          sceneKey: 'ferry',
          scriptSceneId: randomUUID(),
          revision: 1,
          contentHash: 'c'.repeat(64),
        },
      ],
    });
    const request = vi.fn(async (message: { operation: string; requestId: string }) => {
      if (message.operation !== PRODUCTION_GET_DIRECTING_WORKSPACE_OPERATION)
        throw new Error(`Unexpected legacy read or write: ${message.operation}`);
      return {
        ok: true,
        requestId: message.requestId,
        operation: message.operation,
        protocolVersion: PROTOCOL_VERSION,
        result: {
          projectId,
          state: 'empty',
          currentProfile: null,
          profileVersions: [],
          dramaticAnalysisVersions: [],
          stagingPlanVersions: [],
          coveragePlanVersions: [],
          scenes: [],
          freshness: { assessedAt: '2026-09-07T00:00:00.000Z', freshness: 'unknown', reasons: [] },
          upstream: {
            creativeSource: source,
            scriptReleaseId: null,
            visualBibleReleaseId: null,
            deliveryBriefReleaseId: null,
            directingKnowledgeBindingVersionId: null,
            cinematicVocabularyReleaseId: 'cinema-v1',
            directingRulePackReleaseId: 'rules-v1',
          },
        },
      };
    });
    const service = new ProjectProductionPreparationService(
      { request } as unknown as KernelClient,
      projectId,
    );
    await expect(service.prepare()).resolves.toMatchObject({
      status: 'ready',
      counts: { episodes: 1, scenes: 1 },
      source,
      steps: [expect.objectContaining({ action: '复用' })],
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('never reuses a historical Visual Bible version even when its upstream releases match', () => {
    const historical = version(1, 11, 21, 31);
    const current = version(2, 12, 22, 32);

    expect(
      findCurrentVisualBibleVersion(
        {
          currentVersionId: current.visualBibleVersionId,
          versions: [historical, current],
        },
        {
          deliveryBriefReleaseId: historical.deliveryBriefReleaseId,
          scriptReleaseId: historical.scriptReleaseId,
          visualClassificationVersionId: historical.visualClassificationVersionId,
        },
      ),
    ).toBeUndefined();
  });

  it('reuses the current Visual Bible version when all upstream releases match', () => {
    const current = version(2, 12, 22, 32);

    expect(
      findCurrentVisualBibleVersion(
        { currentVersionId: current.visualBibleVersionId, versions: [current] },
        {
          deliveryBriefReleaseId: current.deliveryBriefReleaseId,
          scriptReleaseId: current.scriptReleaseId,
          visualClassificationVersionId: current.visualClassificationVersionId,
        },
      ),
    ).toEqual(current);
  });
});

function version(
  versionSuffix: number,
  deliverySuffix: number,
  scriptSuffix: number,
  classificationSuffix: number,
) {
  return {
    deliveryBriefReleaseId: id(deliverySuffix),
    scriptReleaseId: id(scriptSuffix),
    visualBibleVersionId: id(versionSuffix),
    visualClassificationVersionId: id(classificationSuffix),
  };
}
