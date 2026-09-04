import {
  MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
  MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
  MEDIA_GENERATION_CREATE_JOB_CHANNEL,
  MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
  MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
  PROTOCOL_VERSION,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerMediaGenerationIpc } from './media-generation-ipc';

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
        MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
        MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
        MEDIA_GENERATION_CREATE_JOB_CHANNEL,
        MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
        MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
        MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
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
});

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
