import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  PROTOCOL_VERSION,
  directorWorkspaceSchema,
  type MediaGenerationAttempt,
  type MediaGenerationJob,
  type MediaGenerationJobStatus,
  type MediaGenerationWorkspace,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ComfyApiProxyManager } from './comfy-api-proxy-manager';
import type { ComfyUiConnector } from './comfyui-connector';
import type { CredentialBroker } from './credential-broker';
import { ComfyUiMediaGenerationExecutor } from './media-generation-executor';

const ids = Array.from(
  { length: 20 },
  (_, index) => `91000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
);
const id = (index: number): string => ids[index] ?? ids[0] ?? '';
const projectId = id(0);
const jobId = id(1);
const attemptId = id(2);
const sha256 = 'a'.repeat(64);
const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })),
  );
});

describe('ComfyUiMediaGenerationExecutor', () => {
  it.each(['new', 'recovery', 'changed-during-upload'] as const)(
    'submits both immutable director frames through the executor (%s)',
    async (mode) => {
      const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-video-frames-'));
      temporaryRoots.push(temporaryRoot);
      const director = directorWorkspaceSchema.parse(
        JSON.parse(
          await readFile(
            new URL('./test-fixtures/director-video-workspace.json', import.meta.url),
            'utf8',
          ),
        ),
      );
      director.projectId = projectId;
      const shot = director.scenes[0]!.shots[0]!;
      const frames = (['start', 'end'] as const).map((kind, index) => ({
        kind,
        artifactId: id(16 + index),
        hash: (index === 0 ? 'b' : 'c').repeat(64),
        bytes: new Uint8Array([137, 80, 78, 71, index]),
        uploaded: `uploaded-${kind}`,
      }));
      shot.schemeHash = sha256;
      shot.videoPrompt = {
        positive: job().effectivePositivePrompt,
        negative: job().effectiveNegativePrompt,
        baseSchemeHash: sha256,
        updatedAt: '2026-09-09T00:00:00.000Z',
      };
      shot.confirmationValid = true;
      shot.confirmation = {
        id: id(15),
        projectId,
        shotId: shot.plan.shotId,
        shotPlanVersionId: shot.plan.shotPlanVersionId,
        schemeHash: sha256,
        confirmedAt: '2026-09-09T00:00:00.000Z',
        source: 'user_click',
        evidence: 'Isolated fixture confirmation, no user project writes.',
      };
      for (const [index, panel] of [shot.start!, shot.end!].entries())
        panel.artifact = {
          artifactId: frames[index]!.artifactId,
          sha256: frames[index]!.hash,
          mediaType: 'image/png',
          source: 'ai_generated',
        };
      directorWorkspaceSchema.parse(director);
      const videoJob: MediaGenerationJob = {
        ...job(),
        targetType: 'scene',
        targetId: director.scenes[0]!.directing.scene.scriptSceneId,
        parametersSnapshot: { candidateCount: 1 },
        contextSnapshot: {
          directorConfirmation: {
            id: shot.confirmation.id,
            shotId: shot.plan.shotId,
            schemeHash: sha256,
          },
          workflowInputArtifacts: frames.map((f) => ({
            nodeId: f.kind,
            inputName: 'image',
            artifactId: f.artifactId,
            expectedSha256: f.hash,
          })),
        },
        ...(mode === 'recovery'
          ? { status: 'submitted', attempts: [{ ...attempt('submitted'), externalJobId: null }] }
          : {}),
      };
      const media = workspace(videoJob);
      media.presets[0]!.mediaKind = 'video';
      const videoManifest = manifest();
      videoManifest.capability.targetMedia = ['video'];
      videoManifest.inputSlots.push(
        ...frames.map((f) => ({
          nodeId: f.kind,
          inputName: 'image',
          slotId: `${f.kind}_frame` as const,
          required: true,
          runtimeSource: { kind: 'artifact' as const },
          valueType: 'artifact' as const,
        })),
      );
      videoManifest.outputSlots[0]!.mediaType = 'video/mp4';
      const graph = {
        ...workflowGraph(),
        start: { class_type: 'LoadImage', inputs: { image: 'template-start.png' } },
        end: { class_type: 'LoadImage', inputs: { image: 'template-end.png' } },
      };
      const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
      const kernel = createKernelClient(requests, true, media, { manifest: videoManifest, graph });
      const baseRequest = kernel.request.bind(kernel);
      kernel.request = vi.fn(async (message) => {
        if (
          message.operation === 'director.getWorkspace' ||
          message.operation === 'artifact.readImagePreview'
        ) {
          requests.push({ operation: message.operation, payload: message.payload });
          const f = frames.find(
            (f) => f.artifactId === (message.payload as { artifactId?: string }).artifactId,
          );
          return {
            ok: true,
            operation: message.operation,
            requestId: message.requestId,
            protocolVersion: PROTOCOL_VERSION,
            result:
              message.operation === 'director.getWorkspace'
                ? director
                : { bytes: f!.bytes, sha256: f!.hash, mediaType: 'image/png' },
          };
        }
        return baseRequest(message);
      }) as KernelClient['request'];
      const uploads: string[] = [];
      const submit = vi.fn(async () => ({
        id: 'dual-frame-test',
        outputs: [],
        cancel: async () => undefined,
        result: async () => ({ status: 'success' }),
      }));
      const connector = {
        createClient: () => ({
          submit,
          workflows: { fromJson: (value: unknown) => value },
          assets: {
            fromBytes: (bytes: Uint8Array) => {
              const f = frames.find((f) => f.bytes[4] === bytes[4])!;
              return {
                commit: async () => {
                  uploads.push(f.uploaded);
                  if (mode === 'changed-during-upload' && f.kind === 'end')
                    shot.confirmationValid = false;
                  return f.uploaded;
                },
                asReference: async () => ({ class_type: 'core/ASSET', inputs: { id: f.uploaded } }),
              };
            },
          },
        }),
      };
      const executor = createExecutor({ connector, kernelClient: kernel, temporaryRoot });
      if (mode === 'recovery') await executor.recover();
      else executor.execute(jobId, projectId);
      await vi.waitFor(() =>
        expect(
          requests.some(
            (r) =>
              r.operation === 'internal.mediaGeneration.updateAttempt' &&
              r.payload.status === 'failed',
          ),
        ).toBe(true),
      );
      expect(uploads).toEqual(['uploaded-start', 'uploaded-end']);
      if (mode === 'changed-during-upload') {
        expect(submit).not.toHaveBeenCalled();
        expect(requests.some((r) => r.payload.errorCode === 'DIRECTOR_CONFIRMATION_CHANGED')).toBe(
          true,
        );
      } else {
        expect(submit).toHaveBeenCalledOnce();
        expect(submit).toHaveBeenCalledWith(
          expect.objectContaining({
            start: {
              class_type: 'LoadImage',
              inputs: { image: { class_type: 'core/ASSET', inputs: { id: 'uploaded-start' } } },
            },
            end: {
              class_type: 'LoadImage',
              inputs: { image: { class_type: 'core/ASSET', inputs: { id: 'uploaded-end' } } },
            },
          }),
          { idempotencyKey: `${jobId}:${attemptId}` },
        );
        // This connector intentionally returns no video: assert submission, never media quality.
        const metadata = requests.find((r) => r.payload.status === 'running')?.payload
          .externalMetadata as {
          imageBindings: Array<{ sha256: string; uploadedAssetId: string }>;
        };
        expect(metadata.imageBindings.map((b) => [b.sha256, b.uploadedAssetId])).toEqual(
          frames.map((f) => [f.hash, f.uploaded]),
        );
      }
      expect(graph.start.inputs.image).toBe('template-start.png');
      expect(graph.end.inputs.image).toBe('template-end.png');
    },
  );

  it.each(['new', 'recovery'] as const)(
    'rejects an unbound optional reference during %s submission instead of submitting a template image',
    async (mode) => {
      const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
      temporaryRoots.push(temporaryRoot);
      const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
      const template = workflowGraph();
      template['reference'] = {
        class_type: 'LoadImage',
        inputs: { image: 'previous-project.png' },
      };
      const templateManifest = manifest();
      templateManifest.inputSlots.push({
        slotId: 'character_reference',
        inputName: 'image',
        nodeId: 'reference',
        required: false,
        runtimeSource: { kind: 'artifact' },
        valueType: 'artifact',
      });
      const persisted =
        mode === 'recovery'
          ? workspace({
              ...job(),
              status: 'submitted',
              attempts: [{ ...attempt('submitted'), externalJobId: null }],
            })
          : undefined;
      const kernelClient = createKernelClient(requests, true, persisted, {
        manifest: templateManifest,
        graph: template,
      });
      const connector = { createClient: vi.fn() };
      const executor = createExecutor({ connector, kernelClient, temporaryRoot });

      if (mode === 'recovery') await executor.recover();
      else executor.execute(jobId, projectId);

      await vi.waitFor(() =>
        expect(
          requests.find(
            (request) =>
              request.operation === 'internal.mediaGeneration.updateAttempt' &&
              request.payload.status === 'failed',
          )?.payload,
        ).toMatchObject({ errorCode: 'WORKFLOW_INPUT_UNSUPPORTED' }),
      );
      expect(connector.createClient).not.toHaveBeenCalled();
      expect(template['reference']).toMatchObject({ inputs: { image: 'previous-project.png' } });
    },
  );

  it.each(['new', 'recovery'] as const)(
    'rechecks director confirmation immediately before %s video submission',
    async (mode) => {
      const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-director-executor-'));
      temporaryRoots.push(temporaryRoot);
      const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
      const persistedJob = {
        ...job(),
        contextSnapshot: {
          ...job().contextSnapshot,
          directorConfirmation: { shotId: id(9), schemeHash: sha256, id: id(10) },
        },
        ...(mode === 'recovery'
          ? {
              status: 'submitted' as const,
              attempts: [{ ...attempt('submitted'), externalJobId: null }],
            }
          : {}),
      };
      const kernel = createKernelClient(requests, true, workspace(persistedJob));
      const original = kernel.request.bind(kernel);
      kernel.request = vi.fn(async (message) =>
        message.operation === 'director.getWorkspace'
          ? {
              ok: true,
              operation: message.operation,
              protocolVersion: PROTOCOL_VERSION,
              requestId: message.requestId,
              result: { projectId, scenes: [] },
            }
          : original(message),
      ) as KernelClient['request'];
      const submit = vi.fn();
      const connector = {
        createClient: vi.fn(() => ({
          submit,
          workflows: { fromJson: (graph: Record<string, unknown>) => graph },
        })),
      };
      const executor = createExecutor({ connector, kernelClient: kernel, temporaryRoot });
      if (mode === 'recovery') await executor.recover();
      else executor.execute(jobId, projectId);
      await vi.waitFor(() =>
        expect(
          requests.find(
            (r) =>
              r.operation === 'internal.mediaGeneration.updateAttempt' &&
              r.payload.errorCode === 'DIRECTOR_CONFIRMATION_CHANGED',
          )?.payload.status,
        ).toBe('failed'),
      );
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it('rejects unsupported candidate batches before submitting instead of silently returning one image', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
    temporaryRoots.push(temporaryRoot);
    const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
    const graph = workflowGraph();
    for (const node of Object.values(graph))
      delete (node as { inputs: Record<string, unknown> }).inputs.batch_size;
    const kernelClient = createKernelClient(
      requests,
      true,
      workspace({ ...job(), parametersSnapshot: { candidateCount: 2 } }),
      { manifest: manifest(), graph },
    );
    const connector = { createClient: vi.fn() };
    createExecutor({ connector, kernelClient, temporaryRoot }).execute(jobId, projectId);
    await vi.waitFor(() =>
      expect(
        requests.find(
          (r) =>
            r.operation === 'internal.mediaGeneration.updateAttempt' &&
            r.payload.status === 'failed',
        )?.payload,
      ).toMatchObject({ errorCode: 'CANDIDATE_BATCH_UNSUPPORTED' }),
    );
    expect(connector.createClient).not.toHaveBeenCalled();
  });

  it('submits a published workflow, maps prompts and imports eligible outputs', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
    temporaryRoots.push(temporaryRoot);
    const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
    let submittedGraph: Record<string, unknown> | undefined;
    const kernelClient = createKernelClient(requests);
    const connector = {
      createClient: vi.fn(() => ({
        submit: vi.fn(async (graph: Record<string, unknown>) => {
          submittedGraph = graph;
          return {
            cancel: vi.fn(async () => undefined),
            id: 'comfy-job-1',
            outputs: [
              {
                contentType: 'image/png',
                name: 'ComfyUI_00001_.png',
                nodeId: '4',
                toFile: async (destination: string) => {
                  await writeFile(destination, Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]));
                  return destination;
                },
              },
            ],
            result: vi.fn(async () => ({ status: 'success' })),
          };
        }),
        workflows: { fromJson: (graph: Record<string, unknown>) => graph },
      })),
    };
    const executor = createExecutor({ connector, kernelClient, temporaryRoot });

    executor.execute(jobId, projectId);

    await vi.waitFor(() => {
      expect(
        requests.some(
          (request) =>
            request.operation === 'internal.mediaGeneration.updateAttempt' &&
            request.payload.status === 'completed',
        ),
      ).toBe(true);
    });
    expect(submittedGraph).toMatchObject({
      '1': { inputs: { text: '雨夜车站里的林晚秋，电影感写实摄影' } },
      '2': { inputs: { text: '低清晰度，人物变形' } },
      '3': { inputs: { batch_size: 3 } },
    });
    expect(requests.map((request) => request.operation)).toEqual(
      expect.arrayContaining(['artifact.import', 'internal.mediaGeneration.addCandidate']),
    );
    expect(connector.createClient).toHaveBeenCalledWith('http://127.0.0.1:8189', undefined);
    await expect(readFile(path.join(temporaryRoot, jobId, attemptId))).rejects.toThrow();
  });

  it.each([false, true])(
    'releases inference during collection and respects cancellation=%s',
    async (cancelDuringDownload) => {
      const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
      temporaryRoots.push(temporaryRoot);
      const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
      const secondJobId = id(15);
      const persisted = workspace();
      persisted.jobs.push({ ...job(), id: secondJobId, targetId: 'chen-he' });
      const kernelClient = createKernelClient(requests, true, persisted);
      let finishFirst!: () => void;
      const firstResult = new Promise<void>((resolve) => {
        finishFirst = resolve;
      });
      let finishDownload!: () => void;
      const firstDownload = new Promise<void>((resolve) => {
        finishDownload = resolve;
      });
      const cancelCloud = vi.fn(async () => undefined);
      const submit = vi.fn(
        async (workflow: unknown, options: { readonly idempotencyKey: string }) => {
          void workflow;
          void options;
          const submissionNumber = submit.mock.calls.length;
          return {
            cancel: cancelCloud,
            id: `comfy-job-${submissionNumber}`,
            outputs: [
              {
                contentType: 'image/png',
                name: 'output.png',
                nodeId: '4',
                toFile: async (destination: string) => {
                  if (submissionNumber === 1) await firstDownload;
                  await writeFile(destination, Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]));
                  return destination;
                },
              },
            ],
            result: vi.fn(async () => {
              if (submissionNumber === 1) await firstResult;
              return { status: 'success' };
            }),
            status: 'queued',
          };
        },
      );
      const executor = createExecutor({
        connector: {
          createClient: vi.fn(() => ({
            submit,
            workflows: { fromJson: (graph: Record<string, unknown>) => graph },
          })),
        },
        kernelClient,
        temporaryRoot,
      });

      executor.execute(jobId, projectId);
      executor.execute(secondJobId, projectId);

      await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(submit).toHaveBeenCalledOnce();
      expect(
        requests
          .filter((r) => r.operation === 'internal.mediaGeneration.updateAttempt')
          .map((r) => r.payload.status),
      ).toEqual(['queued']);
      finishFirst();
      await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
      expect(
        requests.some(
          (r) =>
            r.operation === 'internal.mediaGeneration.addCandidate' && r.payload.jobId === jobId,
        ),
      ).toBe(false);
      if (cancelDuringDownload) {
        await executor.cancel(jobId);
        expect(cancelCloud).not.toHaveBeenCalled();
      }
      finishDownload();
      await vi.waitFor(() =>
        expect(
          requests.filter(
            (r) =>
              r.operation === 'internal.mediaGeneration.updateAttempt' &&
              r.payload.status === 'completed',
          ),
        ).toHaveLength(cancelDuringDownload ? 1 : 2),
      );
      expect(
        requests.some(
          (r) =>
            r.operation === 'internal.mediaGeneration.addCandidate' && r.payload.jobId === jobId,
        ),
      ).toBe(!cancelDuringDownload);
      expect(submit.mock.calls.map((call) => call[1])).toEqual([
        { idempotencyKey: `${jobId}:${attemptId}` },
        { idempotencyKey: `${secondJobId}:${attemptId}` },
      ]);
    },
  );

  it('records a Chinese actionable failure when the workflow is not published', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
    temporaryRoots.push(temporaryRoot);
    const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
    const kernelClient = createKernelClient(requests, false);
    const executor = createExecutor({
      connector: { createClient: vi.fn() },
      kernelClient,
      temporaryRoot,
    });

    executor.execute(jobId, projectId);

    await vi.waitFor(() => {
      expect(
        requests.find(
          (request) =>
            request.operation === 'internal.mediaGeneration.updateAttempt' &&
            request.payload.status === 'failed',
        )?.payload,
      ).toMatchObject({
        errorCode: 'WORKFLOW_NOT_PUBLISHED',
        errorMessage: '所选工作流尚未完成真实试跑并发布。',
      });
    });
  });

  it('rehydrates a running ComfyUI job after restart and collects its outputs', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
    temporaryRoots.push(temporaryRoot);
    const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
    const persistedJob: MediaGenerationJob = {
      ...job(),
      attempts: [{ ...attempt('running'), externalJobId: 'comfy-job-1', progress: 0.4 }],
      status: 'running',
    };
    const kernelClient = createKernelClient(requests, true, workspace(persistedJob));
    const resumedJob = {
      cancel: vi.fn(async () => undefined),
      id: 'comfy-job-1',
      outputs: [
        {
          contentType: 'image/png',
          name: 'ComfyUI_recovered.png',
          nodeId: '4',
          toFile: async (destination: string) => {
            await writeFile(destination, Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]));
            return destination;
          },
        },
      ],
      result: vi.fn(async () => resumedJob),
      status: 'running',
    };
    const get = vi.fn(async () => resumedJob);
    const connector = {
      createClient: vi.fn(() => ({ jobs: { get }, workflows: { fromJson: vi.fn() } })),
    };
    const executor = createExecutor({ connector, kernelClient, temporaryRoot });

    await executor.recover();

    await vi.waitFor(() => {
      expect(
        requests.some(
          (request) =>
            request.operation === 'internal.mediaGeneration.updateAttempt' &&
            request.payload.status === 'completed',
        ),
      ).toBe(true);
    });
    expect(get).toHaveBeenCalledWith('comfy-job-1');
    expect(
      requests.some((request) => request.operation === 'internal.mediaGeneration.startAttempt'),
    ).toBe(false);
    expect(requests.map((request) => request.operation)).toContain(
      'internal.mediaGeneration.addCandidate',
    );
  });

  it('keeps a disconnected recovered job for later reconciliation instead of failing it', async () => {
    const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'nos-media-executor-'));
    temporaryRoots.push(temporaryRoot);
    const requests: Array<{ operation: string; payload: Record<string, unknown> }> = [];
    const persistedJob: MediaGenerationJob = {
      ...job(),
      attempts: [{ ...attempt('running'), externalJobId: 'comfy-job-1', progress: 0.4 }],
      status: 'running',
    };
    const kernelClient = createKernelClient(requests, true, workspace(persistedJob));
    const executor = createExecutor({
      connector: {
        createClient: vi.fn(() => ({
          jobs: { get: vi.fn(async () => Promise.reject(new Error('network unavailable'))) },
          workflows: { fromJson: vi.fn() },
        })),
      },
      kernelClient,
      temporaryRoot,
    });

    await executor.recover();

    await vi.waitFor(() => {
      expect(
        requests.find(
          (request) =>
            request.operation === 'internal.mediaGeneration.updateAttempt' &&
            request.payload.status === 'reconnect_required',
        )?.payload,
      ).toMatchObject({
        errorMessage: '暂时无法连接 ComfyUI，任务已保留；恢复连接后可以继续对账。',
      });
    });
    expect(
      requests.some(
        (request) =>
          request.operation === 'internal.mediaGeneration.updateAttempt' &&
          request.payload.status === 'failed',
      ),
    ).toBe(false);
  });
});

function createExecutor(input: {
  readonly connector: object;
  readonly kernelClient: KernelClient;
  readonly temporaryRoot: string;
}) {
  return new ComfyUiMediaGenerationExecutor({
    connector: input.connector as ComfyUiConnector,
    credentialBroker: {
      delete: vi.fn(),
      getStatus: vi.fn(),
      resolve: vi.fn(),
      save: vi.fn(),
    } as unknown as CredentialBroker,
    kernelClient: input.kernelClient,
    logger: logger(),
    proxyManager: {
      ensureLocalProxy: vi.fn(async () => undefined),
    } as unknown as ComfyApiProxyManager,
    temporaryRoot: input.temporaryRoot,
  });
}

function createKernelClient(
  requests: Array<{ operation: string; payload: Record<string, unknown> }>,
  published = true,
  workspaceOverride?: ReturnType<typeof workspace>,
  workflowOverride?: { manifest: WorkflowManifest; graph: Record<string, unknown> },
): KernelClient {
  const request = vi.fn(
    async (message: { operation: string; payload: Record<string, unknown>; requestId: string }) => {
      requests.push({ operation: message.operation, payload: message.payload });
      return responseFor(message, published, workspaceOverride, workflowOverride);
    },
  );
  return { close: vi.fn(), request } as unknown as KernelClient;
}

function responseFor(
  message: { operation: string; payload: Record<string, unknown>; requestId: string },
  published: boolean,
  workspaceOverride?: ReturnType<typeof workspace>,
  workflowOverride?: { manifest: WorkflowManifest; graph: Record<string, unknown> },
): unknown {
  const success = (result: unknown) => ({
    ok: true as const,
    operation: message.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: message.requestId,
    result,
  });
  if (message.operation === 'internal.mediaGeneration.startAttempt') {
    return success(attempt('submitted'));
  }
  if (message.operation === 'project.list') {
    return success({
      items: [
        {
          createdAt: '2026-09-04T10:00:00.000Z',
          formatVersion: 1,
          name: '午夜回响',
          projectId,
          status: 'active',
        },
      ],
    });
  }
  if (message.operation === 'mediaGeneration.getWorkspace') {
    return success(workspaceOverride ?? workspace());
  }
  if (message.operation === 'execution.getWorkflowCatalog') {
    return success({
      candidates: [],
      dependencyReviews: [],
      isTruncated: false,
      profiles: published
        ? [{ ...profile(), ...(workflowOverride ? { manifest: workflowOverride.manifest } : {}) }]
        : [],
      projectId,
      validationReports: [],
    });
  }
  if (message.operation === 'internal.artifact.readWorkflow') {
    return success({ artifactId: id(8), json: workflowOverride?.graph ?? workflowGraph(), sha256 });
  }
  if (message.operation === 'internal.mediaGeneration.updateAttempt') {
    return success(attempt(message.payload.status as MediaGenerationJobStatus));
  }
  if (message.operation === 'artifact.import') {
    return success({
      artifactId: id(9),
      byteSize: 8,
      displayName: '01-ComfyUI_00001_.png',
      importedAt: '2026-09-04T10:00:00.000Z',
      mediaType: 'image/png',
      sha256,
      state: 'active',
      storeId: `project:${projectId}`,
      trashedAt: null,
    });
  }
  if (message.operation === 'internal.mediaGeneration.addCandidate') {
    return success({
      artifactId: id(9),
      createdAt: '2026-09-04T10:00:00.000Z',
      height: null,
      id: id(10),
      jobId,
      mediaKind: 'image',
      mediaType: 'image/png',
      ordinal: 0,
      sha256,
      status: 'pending',
      width: null,
    });
  }
  throw new Error(`Unexpected operation: ${message.operation}`);
}

function workspace(jobValue: MediaGenerationJob = job()): MediaGenerationWorkspace {
  return {
    assets: [],
    bindings: [],
    connections: [
      {
        baseUrl: 'http://192.168.1.100:8288',
        capabilitySnapshot: {},
        connectorType: 'comfyui',
        createdAt: '2026-09-04T10:00:00.000Z',
        credentialConfigured: false,
        deploymentMode: 'local',
        id: id(3),
        isDefault: true,
        lastCheckedAt: '2026-09-04T10:00:00.000Z',
        name: '局域网 ComfyUI',
        proxyUrl: 'http://127.0.0.1:8189',
        status: 'available',
        updatedAt: '2026-09-04T10:00:00.000Z',
      },
    ],
    jobs: [jobValue],
    presets: [
      {
        createdAt: '2026-09-04T10:00:00.000Z',
        current: {
          changeSummary: '测试预设',
          connectionId: id(3),
          createdAt: '2026-09-04T10:00:00.000Z',
          defaultParameters: {},
          parentVersionId: null,
          promptTemplateVersionId: id(5),
          supportedTargetTypes: ['character'],
          version: 1,
          versionId: id(6),
          workflowProfileVersionId: id(7),
        },
        id: id(4),
        mediaKind: 'image',
        name: '人物定妆图',
        projectId,
        updatedAt: '2026-09-04T10:00:00.000Z',
      },
    ],
    projectId,
    promptTemplates: [],
  };
}

function job(): MediaGenerationJob {
  return {
    attempts: [],
    candidates: [],
    connectorType: 'comfyui',
    contextSnapshot: { characterId: 'lin-wanqiu', characterGenerationMode: 'initial_design' },
    createdAt: '2026-09-04T10:00:00.000Z',
    effectiveNegativePrompt: '低清晰度，人物变形',
    effectivePositivePrompt: '雨夜车站里的林晚秋，电影感写实摄影',
    finishedAt: null,
    id: jobId,
    parametersSnapshot: { candidateCount: 3 },
    presetVersionId: id(6),
    projectId,
    role: '正面全身图',
    status: 'queued',
    targetId: 'lin-wanqiu',
    targetType: 'character',
    updatedAt: '2026-09-04T10:00:00.000Z',
    workflowProfileVersionId: id(7),
  };
}

function attempt(status: MediaGenerationJobStatus): MediaGenerationAttempt {
  return {
    attemptNumber: 1,
    errorCode: status === 'failed' ? 'WORKFLOW_NOT_PUBLISHED' : null,
    errorMessage: status === 'failed' ? '所选工作流尚未完成真实试跑并发布。' : null,
    externalJobId: status === 'submitted' ? null : 'comfy-job-1',
    externalMetadata: {},
    finishedAt: ['canceled', 'completed', 'failed'].includes(status)
      ? '2026-09-04T10:01:00.000Z'
      : null,
    id: attemptId,
    jobId,
    progress: status === 'completed' ? 1 : 0,
    startedAt: '2026-09-04T10:00:00.000Z',
    status,
  };
}

function profile() {
  return {
    capability: manifest().capability,
    candidateId: id(11),
    contentHash: sha256,
    createdAt: '2026-09-04T10:00:00.000Z',
    createdBy: 'user',
    dependencyReviewIds: [],
    manifest: manifest(),
    profileId: id(12),
    profileVersionId: id(7),
    projectId,
    publishedAt: '2026-09-04T10:00:00.000Z',
    revocation: null,
    status: 'published',
    validationReportId: id(13),
    version: 1,
  };
}

function manifest(): WorkflowManifest {
  return {
    apiWorkflowArtifact: { artifactId: id(8), expectedSha256: sha256 },
    authorWorkflowArtifact: { artifactId: id(14), expectedSha256: 'b'.repeat(64) },
    capability: {
      cancellation: 'reliable',
      controlCapabilities: ['character_reference'],
      maximumHeightPixels: 2048,
      maximumReferenceCount: 4,
      maximumWidthPixels: 2048,
      privacyModes: ['local_only'],
      scopes: ['single_shot'],
      targetMedia: ['still_image'],
    },
    compatibility: {
      adapterContractVersion: 1,
      maximumRuntimeVersion: null,
      minimumRuntimeVersion: '0.3.0',
      runtimeKind: 'comfyui',
    },
    dependencies: [],
    displayName: '人物定妆图工作流',
    inputSlots: [
      {
        inputName: 'text',
        nodeId: '1',
        required: true,
        runtimeSource: { kind: 'positive_prompt' },
        slotId: 'positive_prompt',
        valueType: 'text',
      },
      {
        inputName: 'text',
        nodeId: '2',
        required: false,
        runtimeSource: { kind: 'negative_prompt' },
        slotId: 'negative_prompt',
        valueType: 'text',
      },
    ],
    knownLimitations: [],
    outputSlots: [
      {
        candidateEligible: true,
        mediaType: 'image/png',
        nodeId: '4',
        outputIndex: 0,
        quantityMaximum: 8,
        slotId: 'primary_image',
      },
    ],
    permissions: {
      customEndpoint: false,
      externalApi: false,
      networkAccess: false,
      projectFileRead: false,
      projectFileWrite: false,
    },
    reproducibility: 'seed_replayable',
    schemaVersion: 2,
  };
}

function workflowGraph(): Record<string, unknown> {
  return {
    '1': { class_type: 'CLIPTextEncode', inputs: { text: '旧正向提示词' } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: '旧反向提示词' } },
    '3': { class_type: 'EmptyLatentImage', inputs: { batch_size: 1 } },
    '4': { class_type: 'SaveImage', inputs: { images: ['3', 0] } },
  };
}

function logger(): Logger {
  return {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    withContext: vi.fn(),
  } as unknown as Logger;
}
