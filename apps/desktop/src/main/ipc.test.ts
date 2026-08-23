import {
  PROTOCOL_VERSION,
  PROJECT_CREATE_CHANNEL,
  PROJECT_LIST_CHANNEL,
  type KernelRequest,
  type KernelResponse,
  type ProjectBaseline,
  type ProjectSummary,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerDesktopIpc } from './ipc';

type IpcHandler = (event: unknown, payload: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({
  handlers: new Map<string, IpcHandler>(),
}));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: IpcHandler) => electron.handlers.set(channel, handler),
    removeHandler: (channel: string) => electron.handlers.delete(channel),
  },
}));

const project: ProjectSummary = {
  createdAt: '2026-08-23T10:00:00.000Z',
  formatVersion: 1,
  name: '星海计划',
  projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
  status: 'active',
};
const baseline: ProjectBaseline = {
  aspectRatio: '9:16',
  contentType: 'dynamic-comic',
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
const logger: Logger = {
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
};

beforeEach(() => {
  electron.handlers.clear();
  vi.clearAllMocks();
});

describe('desktop project IPC', () => {
  it('rejects unknown renderer fields before forwarding to the Kernel', async () => {
    const request = vi.fn<(request: KernelRequest) => Promise<KernelResponse>>();
    const dispose = registerDesktopIpc({ request } as unknown as KernelClient, logger);
    const handler = getHandler(PROJECT_CREATE_CHANNEL);

    const response = await handler(undefined, {
      baseline,
      creationSource: 'blank',
      idempotencyKey: 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef',
      name: '星海计划',
      path: '/private/forged',
    });

    expect(response).toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
      ok: false,
      operation: 'project.create',
    });
    expect(request).not.toHaveBeenCalled();
    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('builds a versioned request and validates the Kernel response', async () => {
    const request = vi.fn<(request: KernelRequest) => Promise<KernelResponse>>();
    request.mockImplementation(async (kernelRequest) => {
      if (kernelRequest.operation !== 'project.list') {
        throw new Error('Unexpected operation');
      }

      return {
        ok: true,
        operation: kernelRequest.operation,
        protocolVersion: PROTOCOL_VERSION,
        requestId: kernelRequest.requestId,
        result: { items: [project] },
      };
    });
    registerDesktopIpc({ request } as unknown as KernelClient, logger);

    const response = await getHandler(PROJECT_LIST_CHANNEL)(undefined, { limit: 20 });

    expect(response).toMatchObject({
      ok: true,
      operation: 'project.list',
      result: { items: [project] },
    });
    expect(request).toHaveBeenCalledWith({
      operation: 'project.list',
      payload: { limit: 20 },
      protocolVersion: PROTOCOL_VERSION,
      requestId: expect.any(String),
    });
  });
});

function getHandler(channel: string): IpcHandler {
  const handler = electron.handlers.get(channel);

  if (handler === undefined) {
    throw new Error(`IPC handler is not registered for ${channel}.`);
  }

  return handler;
}
