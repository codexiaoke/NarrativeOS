import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import {
  DSH_RUNTIME_EVENT_CHANNEL,
  DSH_RUNTIME_LIST_MODELS_CHANNEL,
  DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL,
  DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL,
  DSH_RUNTIME_SELECT_MODEL_CHANNEL,
  DSH_RUNTIME_SEND_MESSAGE_CHANNEL,
  DSH_RUNTIME_START_SESSION_CHANNEL,
} from '@narrativeos/runtime-contracts';

import { registerDshIpc } from './dsh-ipc';

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, input: unknown) => unknown>(),
  removeHandler: vi.fn(),
  send: vi.fn(),
}));

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: electron.send } }],
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, input: unknown) => unknown) => {
      electron.handlers.set(channel, handler);
    },
    removeHandler: electron.removeHandler,
  },
}));

describe('registerDshIpc', () => {
  beforeEach(() => {
    electron.handlers.clear();
    electron.removeHandler.mockReset();
    electron.send.mockReset();
  });

  it('validates named calls, forwards runtime events, and removes every handler', async () => {
    const listenerHolder: {
      current?: (event: { readonly type: 'runtime.closed'; readonly message: string }) => void;
    } = {};
    const removeListener = vi.fn();
    const runtime = {
      onEvent: vi.fn((listener) => {
        listenerHolder.current = listener;
        return removeListener;
      }),
      listModels: vi.fn(() => ({ models: [], selection: {} })),
      listStoredSessions: vi.fn(async () => ({ sessions: [] })),
      loadStoredSession: vi.fn(async (sessionId) => ({
        createdAt: 1,
        sessionId,
        title: '雨夜重逢',
        turns: [],
        updatedAt: 2,
      })),
      selectModel: vi.fn(async (_sessionId, selection) => selection),
      sendMessage: vi.fn(async () => ({
        messageId: 'message-1',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
      })),
      startSession: vi.fn(() => 'story-1'),
      status: vi.fn(),
    } as unknown as DshRuntimeAdapter;

    const dispose = registerDshIpc(runtime);
    await expect(async () =>
      electron.handlers.get(DSH_RUNTIME_START_SESSION_CHANNEL)?.({}, { sessionId: '../escape' }),
    ).rejects.toThrow();
    await expect(
      electron.handlers.get(DSH_RUNTIME_SEND_MESSAGE_CHANNEL)?.(
        {},
        { sessionId: 'story-1', text: '开始创作' },
      ),
    ).resolves.toMatchObject({ messageId: 'message-1' });
    await expect(
      electron.handlers.get(DSH_RUNTIME_SELECT_MODEL_CHANNEL)?.(
        {},
        {
          modelId: 'deepseek-v4-pro',
          provider: 'deepseek-official',
          reasoningEffort: 'max',
          sessionId: 'story-1',
        },
      ),
    ).resolves.toMatchObject({ modelId: 'deepseek-v4-pro', reasoningEffort: 'max' });
    expect(electron.handlers.has(DSH_RUNTIME_LIST_MODELS_CHANNEL)).toBe(true);
    await expect(
      electron.handlers.get(DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL)?.({}, undefined),
    ).resolves.toEqual({ sessions: [] });
    await expect(
      electron.handlers.get(DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL)?.(
        {},
        { sessionId: 'story-1' },
      ),
    ).resolves.toMatchObject({ sessionId: 'story-1', title: '雨夜重逢' });
    await expect(
      electron.handlers.get(DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL)?.(
        {},
        { sessionId: '../escape' },
      ),
    ).rejects.toThrow();

    listenerHolder.current?.({ message: 'closed', type: 'runtime.closed' });
    expect(electron.send).toHaveBeenCalledWith(DSH_RUNTIME_EVENT_CHANNEL, {
      message: 'closed',
      type: 'runtime.closed',
    });

    dispose();
    expect(removeListener).toHaveBeenCalledOnce();
    expect(electron.removeHandler).toHaveBeenCalledTimes(10);
  });
});
