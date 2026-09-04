import {
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  PROTOCOL_VERSION,
  type MediaGenerationJob,
  type MediaGenerationWorkspace,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';

import type { MediaGenerationJobExecutor } from './media-generation-executor';
import { ProjectMediaGenerationToolService } from './project-media-generation-tool-service';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const JOB_ID = '10000000-0000-4000-8000-000000000002';
const PRESET_VERSION_ID = '10000000-0000-4000-8000-000000000003';
const WORKFLOW_VERSION_ID = '10000000-0000-4000-8000-000000000004';
const CANDIDATE_ID = '10000000-0000-4000-8000-000000000005';
const ARTIFACT_ID = '10000000-0000-4000-8000-000000000006';
const ASSET_ID = '10000000-0000-4000-8000-000000000007';
const BINDING_ID = '10000000-0000-4000-8000-000000000008';
const NOW = '2026-09-04T03:00:00.000Z';

describe('ProjectMediaGenerationToolService', () => {
  it('creates a durable job through the Kernel and starts the desktop executor', async () => {
    const job = generationJob('preparing');
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION) {
        return success(MEDIA_GENERATION_CREATE_JOB_OPERATION, job);
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const service = createService(request, executor);

    const result = await service.createJob({
      context: { characterName: '林晚秋' },
      negativePrompt: '避免多余手指、文字和水印',
      parameters: { candidateCount: 2 },
      positivePrompt: '现代中国城市，林晚秋正面全身定妆照，二维动漫风格',
      presetVersionId: PRESET_VERSION_ID,
      requestKey: 'lin-wanqiu-front-v1',
      role: '人物正面全身图',
      targetId: 'lin-wanqiu',
      targetType: 'character',
    });

    expect(result.job.id).toBe(JOB_ID);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
        payload: expect.objectContaining({
          effectivePositivePrompt: expect.stringContaining('林晚秋'),
          projectId: PROJECT_ID,
        }),
      }),
    );
    expect(executor.execute).toHaveBeenCalledWith(JOB_ID, PROJECT_ID);
  });

  it('retries the same failed job without creating a duplicate job', async () => {
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION) {
        return success(
          MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
          workspace(generationJob('failed')),
        );
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const service = createService(request, executor);

    await service.retryJob({ jobId: JOB_ID });

    expect(request).toHaveBeenCalledOnce();
    expect(executor.execute).toHaveBeenCalledWith(JOB_ID, PROJECT_ID);
  });

  it('cancels both the durable job and its active external execution', async () => {
    const canceling = generationJob('canceling');
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_CANCEL_JOB_OPERATION) {
        return success(MEDIA_GENERATION_CANCEL_JOB_OPERATION, canceling);
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const service = createService(request, executor);

    await service.cancelJob({ jobId: JOB_ID });

    expect(executor.cancel).toHaveBeenCalledWith(JOB_ID);
  });

  it('derives the original target binding when a user adopts a real candidate', async () => {
    const completed = generationJob('completed', true);
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION) {
        return success(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, workspace(completed));
      }
      if (message.operation === MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION) {
        return success(MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, {
          asset: {
            createdAt: NOW,
            current: {
              artifactId: ARTIFACT_ID,
              candidateId: CANDIDATE_ID,
              createdAt: NOW,
              generationSnapshot: {},
              id: '10000000-0000-4000-8000-000000000009',
              parentVersionId: null,
              version: 1,
            },
            id: ASSET_ID,
            mediaKind: 'image',
            name: '林晚秋正面全身图',
            projectId: PROJECT_ID,
            state: 'active',
            updatedAt: NOW,
          },
          bindingId: BINDING_ID,
        });
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const service = createService(request, generationExecutor());

    await service.adoptCandidate({
      assetId: null,
      assetName: '林晚秋正面全身图',
      candidateId: CANDIDATE_ID,
      isPrimary: true,
    });

    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
        payload: expect.objectContaining({
          role: '人物正面全身图',
          targetId: 'lin-wanqiu',
          targetType: 'character',
        }),
      }),
    );
  });
});

function createService(request: ReturnType<typeof vi.fn>, executor: MediaGenerationJobExecutor) {
  return new ProjectMediaGenerationToolService(
    { request } as unknown as KernelClient,
    PROJECT_ID,
    executor,
  );
}

function generationExecutor(): MediaGenerationJobExecutor {
  return {
    cancel: vi.fn(async () => undefined),
    execute: vi.fn(),
    recover: vi.fn(async () => undefined),
  };
}

function generationJob(
  status: MediaGenerationJob['status'],
  withCandidate = false,
): MediaGenerationJob {
  return {
    attempts: [],
    candidates: withCandidate
      ? [
          {
            artifactId: ARTIFACT_ID,
            createdAt: NOW,
            height: 1_536,
            id: CANDIDATE_ID,
            jobId: JOB_ID,
            mediaKind: 'image',
            mediaType: 'image/png',
            ordinal: 0,
            sha256: 'a'.repeat(64),
            status: 'pending',
            width: 1_024,
          },
        ]
      : [],
    connectorType: 'comfyui',
    contextSnapshot: {},
    createdAt: NOW,
    effectiveNegativePrompt: '避免文字和水印',
    effectivePositivePrompt: '林晚秋正面全身图',
    finishedAt: status === 'completed' || status === 'failed' ? NOW : null,
    id: JOB_ID,
    parametersSnapshot: {},
    presetVersionId: PRESET_VERSION_ID,
    projectId: PROJECT_ID,
    role: '人物正面全身图',
    status,
    targetId: 'lin-wanqiu',
    targetType: 'character',
    updatedAt: NOW,
    workflowProfileVersionId: WORKFLOW_VERSION_ID,
  };
}

function workspace(job: MediaGenerationJob): MediaGenerationWorkspace {
  return {
    assets: [],
    bindings: [],
    connections: [],
    jobs: [job],
    presets: [],
    projectId: PROJECT_ID,
    promptTemplates: [],
  };
}

function success(operation: string, result: unknown) {
  return {
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: '10000000-0000-4000-8000-000000000010',
    result,
  };
}
