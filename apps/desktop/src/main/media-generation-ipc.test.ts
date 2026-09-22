import {
  MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL,
  MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
  MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
  MEDIA_GENERATION_CREATE_JOB_CHANNEL,
  MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
  MEDIA_GENERATION_RETRY_JOB_CHANNEL,
  MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
  MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
  MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
  PROTOCOL_VERSION,
  type MediaGenerationConnection,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  registerMediaGenerationIpc,
  type MediaGenerationIpcDependencies,
} from './media-generation-ipc';

type IpcHandler = (event: unknown, payload: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({ handlers: new Map<string, IpcHandler>() }));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: IpcHandler) => electron.handlers.set(channel, handler),
    removeHandler: (channel: string) => electron.handlers.delete(channel),
  },
}));

beforeEach(() => electron.handlers.clear());

describe('media generation IPC', () => {
  it('registers only the named media-generation capabilities', () => {
    const dispose = registerMediaGenerationIpc(kernelClient().client, logger());

    expect([...electron.handlers.keys()].sort()).toEqual(
      [
        MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL,
        MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
        MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
        MEDIA_GENERATION_CREATE_JOB_CHANNEL,
        MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
        MEDIA_GENERATION_RETRY_JOB_CHANNEL,
        MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
        MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
        MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
        MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
      ].sort(),
    );

    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('validates renderer input and proxies a workspace request to the Kernel', async () => {
    const kernel = kernelClient();
    registerMediaGenerationIpc(kernel.client, logger());
    const handler = getHandler(MEDIA_GENERATION_GET_WORKSPACE_CHANNEL);

    const response = await handler(undefined, {
      projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
    });
    const invalid = await handler(undefined, { projectId: '../../escape' });

    expect(response).toMatchObject({ ok: true, result: { promptTemplates: [] } });
    expect(kernel.request).toHaveBeenCalledOnce();
    expect(kernel.request).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'mediaGeneration.getWorkspace' }),
    );
    expect(invalid).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
  });

  it('stores a ComfyUI token through the credential broker and never returns it', async () => {
    const connection = connectionRecord({ credentialConfigured: true });
    const request = vi.fn(async (message: { operation: string; requestId: string }) => ({
      ok: true as const,
      operation: message.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: message.requestId,
      result: connection,
    }));
    const credentials = {
      delete: vi.fn(async () => undefined),
      getStatus: vi.fn(async () => ({ configured: true, secureStorageAvailable: true })),
      resolve: vi.fn(async () => 'secret-token'),
      save: vi.fn(async () => undefined),
    };
    registerMediaGenerationIpc({ close: vi.fn(), request } as unknown as KernelClient, logger(), {
      connector: { inspectConnection: vi.fn() },
      credentialBroker: credentials,
      proxyManager: { ensureLocalProxy: vi.fn() },
    } as unknown as MediaGenerationIpcDependencies);

    const response = await getHandler(MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL)(undefined, {
      apiToken: 'secret-token',
      baseUrl: 'http://192.168.1.100:8288/',
      deploymentMode: 'local',
      expectedUpdatedAt: null,
      id: connection.id,
      isDefault: true,
      name: '局域网 ComfyUI',
      proxyUrl: 'http://127.0.0.1:8189/',
    });

    expect(credentials.save).toHaveBeenCalledWith(
      `nos.credential.ai-provider.media-generation.${connection.id}`,
      'secret-token',
    );
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'mediaGeneration.saveConnection',
        payload: expect.objectContaining({
          baseUrl: 'http://192.168.1.100:8288',
          credentialRef: `nos.credential.ai-provider.media-generation.${connection.id}`,
          proxyUrl: 'http://127.0.0.1:8189',
        }),
      }),
    );
    expect(JSON.stringify(response)).not.toContain('secret-token');
  });

  it('starts and cancels the real background executor only after Kernel acceptance', async () => {
    const job = {
      attempts: [],
      candidates: [],
      connectorType: 'comfyui',
      contextSnapshot: {},
      createdAt: '2026-09-04T10:00:00.000Z',
      effectiveNegativePrompt: '',
      effectivePositivePrompt: '林晚秋正面全身定妆照',
      finishedAt: null,
      id: '91000000-0000-4000-8000-000000000002',
      parametersSnapshot: {},
      presetVersionId: '91000000-0000-4000-8000-000000000003',
      projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
      role: '正面全身图',
      status: 'queued',
      targetId: 'lin-wanqiu',
      targetType: 'character',
      updatedAt: '2026-09-04T10:00:00.000Z',
      workflowProfileVersionId: '91000000-0000-4000-8000-000000000004',
    };
    const request = vi.fn(async (message: { operation: string; requestId: string }) => ({
      ok: true as const,
      operation: message.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: message.requestId,
      result:
        message.operation === 'mediaGeneration.createJob'
          ? job
          : {
              ...job,
              status: message.operation === 'mediaGeneration.retryJob' ? 'failed' : 'canceling',
            },
    }));
    const jobExecutor = { cancel: vi.fn(async () => undefined), execute: vi.fn() };
    registerMediaGenerationIpc({ close: vi.fn(), request } as unknown as KernelClient, logger(), {
      connector: { inspectConnection: vi.fn() },
      credentialBroker: {},
      jobExecutor,
      proxyManager: {},
    } as unknown as MediaGenerationIpcDependencies);

    const createResponse = await getHandler(MEDIA_GENERATION_CREATE_JOB_CHANNEL)(undefined, {
      contextSnapshot: {},
      effectiveNegativePrompt: '',
      effectivePositivePrompt: '林晚秋正面全身定妆照',
      idempotencyKey: '91000000-0000-4000-8000-000000000005',
      parametersSnapshot: {},
      presetVersionId: job.presetVersionId,
      projectId: job.projectId,
      role: job.role,
      targetId: job.targetId,
      targetType: job.targetType,
    });
    const cancelResponse = await getHandler(MEDIA_GENERATION_CANCEL_JOB_CHANNEL)(undefined, {
      jobId: job.id,
      projectId: job.projectId,
    });
    const retryResponse = await getHandler(MEDIA_GENERATION_RETRY_JOB_CHANNEL)(undefined, {
      jobId: job.id,
      projectId: job.projectId,
    });

    expect(createResponse).toMatchObject({ ok: true });
    expect(cancelResponse).toMatchObject({ ok: true });
    expect(retryResponse).toMatchObject({ ok: true });
    expect(jobExecutor.execute).toHaveBeenCalledTimes(2);
    expect(jobExecutor.execute).toHaveBeenNthCalledWith(1, job.id, job.projectId);
    expect(jobExecutor.execute).toHaveBeenNthCalledWith(2, job.id, job.projectId);
    expect(jobExecutor.cancel).toHaveBeenCalledWith(job.id);
  });
});

function connectionRecord(
  overrides: Partial<MediaGenerationConnection> = {},
): MediaGenerationConnection {
  return {
    baseUrl: 'http://192.168.1.100:8288',
    capabilitySnapshot: {},
    connectorType: 'comfyui',
    createdAt: '2026-09-04T10:00:00.000Z',
    credentialConfigured: false,
    deploymentMode: 'local',
    id: '9f7b914c-afc4-4fdc-8c6c-33c813a75ada',
    isDefault: true,
    lastCheckedAt: null,
    name: '局域网 ComfyUI',
    proxyUrl: 'http://127.0.0.1:8189',
    status: 'unverified',
    updatedAt: '2026-09-04T10:00:00.000Z',
    ...overrides,
  };
}

function getHandler(channel: string): IpcHandler {
  const handler = electron.handlers.get(channel);
  if (handler === undefined) throw new Error(`Missing IPC handler: ${channel}`);
  return handler;
}

function kernelClient(): {
  readonly client: KernelClient;
  readonly request: ReturnType<typeof vi.fn>;
} {
  const request = vi.fn(async (message: { operation: string; requestId: string }) => ({
    ok: true as const,
    operation: message.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: message.requestId,
    result: {
      assets: [],
      bindings: [],
      connections: [],
      jobs: [],
      presets: [],
      projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
      promptTemplates: [],
    },
  }));
  return { client: { close: vi.fn(), request } as unknown as KernelClient, request };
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
