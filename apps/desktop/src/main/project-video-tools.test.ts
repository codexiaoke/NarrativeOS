import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';
import type { KernelClient } from '@narrativeos/kernel-client';
import {
  PROTOCOL_VERSION,
  workflowImportCandidateSchema,
  type WorkflowCatalog,
  type WorkflowImportCandidate,
} from '@narrativeos/contracts';

import { bundledMultiReferenceVideoWorkflowHash } from './bundled-video-workflows';
import {
  ensureBundledMultiReferenceVideoPreset,
  findReusableMultiReferenceVideoCandidate,
} from './project-video-tools';

function candidate(input: {
  readonly candidateId?: string;
  readonly createdAt: string;
  readonly hash?: string;
  readonly projectId?: string;
  readonly status?: WorkflowImportCandidate['status'];
}) {
  const projectId = input.projectId ?? randomUUID();
  const hash = input.hash ?? bundledMultiReferenceVideoWorkflowHash;
  const artifactId = randomUUID();
  return workflowImportCandidateSchema.parse({
    candidateId: input.candidateId ?? randomUUID(),
    createdAt: input.createdAt,
    createdBy: 'user',
    graphSummary: {
      apiGraphSha256: hash,
      authorGraphSha256: hash,
      maximumDepth: 1,
      nodeCount: 2,
      nodeTypes: ['PromptNode', 'SaveVideo'],
    },
    manifest: {
      apiWorkflowArtifact: {
        artifactId,
        expectedSha256: hash,
      },
      authorWorkflowArtifact: { artifactId, expectedSha256: hash },
      capability: {
        cancellation: 'reliable',
        controlCapabilities: [],
        maximumHeightPixels: 1_024,
        maximumReferenceCount: 5,
        maximumWidthPixels: 1_024,
        privacyModes: ['cloud_allowed'],
        scopes: ['single_shot'],
        targetMedia: ['video'],
      },
      compatibility: {
        adapterContractVersion: 1,
        maximumRuntimeVersion: null,
        minimumRuntimeVersion: '0.0.0',
        runtimeKind: 'comfyui',
      },
      dependencies: [],
      displayName: '视频 · H3 多图参考 720p',
      inputSlots: [
        {
          inputName: 'prompt',
          nodeId: '1',
          required: true,
          runtimeSource: { kind: 'positive_prompt' },
          slotId: 'positive_prompt',
          valueType: 'text',
        },
      ],
      knownLimitations: [],
      outputSlots: [
        {
          candidateEligible: true,
          mediaType: 'video/mp4',
          nodeId: '2',
          outputIndex: 0,
          quantityMaximum: 1,
          slotId: 'primary_video',
        },
      ],
      permissions: {
        customEndpoint: false,
        externalApi: false,
        networkAccess: false,
        projectFileRead: true,
        projectFileWrite: true,
      },
      reproducibility: 'seed_replayable',
      schemaVersion: 2,
    },
    projectId,
    reason: 'test',
    staticFindings: [],
    status: input.status ?? 'imported',
  });
}

function catalog(candidates: readonly WorkflowImportCandidate[]): WorkflowCatalog {
  return {
    candidates: [...candidates],
    dependencyReviews: [],
    isTruncated: false,
    profiles: [],
    projectId: randomUUID(),
    validationReports: [],
  };
}

describe('cloud multi-reference video workflow setup', () => {
  it('reuses the newest matching non-blocked candidate', () => {
    const older = candidate({ createdAt: '2026-09-20T00:00:00.000Z' });
    const newest = candidate({ createdAt: '2026-09-21T00:00:00.000Z' });
    const blocked = candidate({
      createdAt: '2026-09-22T00:00:00.000Z',
      status: 'blocked',
    });
    const unrelated = candidate({
      createdAt: '2026-09-23T00:00:00.000Z',
      hash: 'a'.repeat(64),
    });

    expect(
      findReusableMultiReferenceVideoCandidate(catalog([older, blocked, unrelated, newest])),
    ).toBe(newest);
  });

  it('returns a friendly non-retryable service error when cloud inspection is unavailable', async () => {
    const projectId = randomUUID();
    const reusable = candidate({ createdAt: '2026-09-22T00:00:00.000Z', projectId });
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === 'execution.getWorkflowCatalog') {
        return {
          ok: true,
          operation: message.operation,
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          result: { ...catalog([reusable]), projectId },
        };
      }
      throw new Error(`Unexpected operation: ${message.operation}`);
    });
    const validateWorkflow = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });

    await expect(
      ensureBundledMultiReferenceVideoPreset(
        { request } as unknown as KernelClient,
        validateWorkflow,
        {
          connectionId: randomUUID(),
          projectId,
          referenceImages: [],
        },
      ),
    ).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: '云端视频服务暂时没有响应，已保留工作流配置；连接恢复后可直接继续生成。',
    });
    expect(validateWorkflow).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledOnce();
  });
});
