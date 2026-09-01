import { describe, expect, it } from 'vitest';

import { kernelRequestSchema } from './kernel-protocol';
import {
  createProductionCancelScenePanelImageGenerationRequest,
  createProductionGetScenePanelImageGenerationRequest,
  createProductionRetryScenePanelImageGenerationRequest,
  createProductionStartScenePanelImageGenerationRequest,
  scenePanelImageGenerationRunSchema,
} from './scene-panel-image-generation';

const id = (suffix: number) => `00000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;
const hash = 'a'.repeat(64);

describe('Scene Panel image generation contract', () => {
  it('includes start, get, retry and cancel requests in the public Kernel protocol', () => {
    const requests = [
      createProductionStartScenePanelImageGenerationRequest(id(1), {
        generationHandoffContentHash: hash,
        generationHandoffVersionId: id(2),
        idempotencyKey: id(3),
        projectId: id(4),
        scriptSceneId: id(5),
      }),
      createProductionGetScenePanelImageGenerationRequest(id(6), {
        projectId: id(4),
        runId: id(7),
        scriptSceneId: id(5),
      }),
      createProductionRetryScenePanelImageGenerationRequest(id(8), {
        idempotencyKey: id(9),
        projectId: id(4),
        runId: id(7),
      }),
      createProductionCancelScenePanelImageGenerationRequest(id(10), {
        idempotencyKey: id(11),
        projectId: id(4),
        runId: id(7),
      }),
    ];

    expect(requests.map((request) => kernelRequestSchema.parse(request).operation)).toEqual([
      'production.startScenePanelImageGeneration',
      'production.getScenePanelImageGeneration',
      'production.retryScenePanelImageGeneration',
      'production.cancelScenePanelImageGeneration',
    ]);
  });

  it('rejects terminal runs with incomplete generated-image bindings', () => {
    const queued = {
      activeUnitId: id(12),
      blocked: null,
      completedAt: null,
      createdAt: '2026-09-01T00:00:00.000Z',
      currentTimingPlanVersionId: id(13),
      failure: null,
      generationHandoffContentHash: hash,
      generationHandoffVersionId: id(14),
      progress: { completed: 0, total: 1 },
      projectId: id(4),
      resumeCount: 0,
      runId: id(7),
      scriptSceneId: id(5),
      status: 'queued' as const,
      units: [
        {
          artifactId: null,
          boundPanelVersionId: null,
          boundTimingPlanVersionId: null,
          completedAt: null,
          executionRequestId: id(15),
          failure: null,
          originalPanelVersionId: id(16),
          promptHash: hash,
          status: 'queued' as const,
          unitId: id(12),
          updatedAt: '2026-09-01T00:00:00.000Z',
        },
      ],
      updatedAt: '2026-09-01T00:00:00.000Z',
      version: 1,
    };

    expect(scenePanelImageGenerationRunSchema.parse(queued)).toEqual(queued);
    expect(
      scenePanelImageGenerationRunSchema.safeParse({
        ...queued,
        activeUnitId: null,
        completedAt: '2026-09-01T00:01:00.000Z',
        status: 'completed',
        units: [
          {
            ...queued.units[0],
            completedAt: '2026-09-01T00:01:00.000Z',
            status: 'completed',
          },
        ],
      }).success,
    ).toBe(false);
  });
});
