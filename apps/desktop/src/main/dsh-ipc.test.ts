import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import {
  DSH_RUNTIME_ANSWER_QUESTION_CHANNEL,
  DSH_RUNTIME_EVENT_CHANNEL,
  DSH_RUNTIME_LIST_MODELS_CHANNEL,
  DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL,
  DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL,
  DSH_RUNTIME_SELECT_MODEL_CHANNEL,
  DSH_RUNTIME_SEND_MESSAGE_CHANNEL,
  DSH_RUNTIME_START_SESSION_CHANNEL,
} from '@narrativeos/runtime-contracts';
import { PROTOCOL_VERSION } from '@narrativeos/contracts';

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
  const projectId = 'b899d28e-e9e5-4cb8-b45e-458944fa12f2';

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
    const startSession = vi.fn(() => 'story-1');
    const answerQuestion = vi.fn(async () => {});
    const runtime = {
      answerQuestion,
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
      startSession,
      status: vi.fn(),
    } as unknown as DshRuntimeAdapter;

    const kernelRequest = vi.fn(
      async (request: { readonly requestId: string }): Promise<unknown> => ({
        ok: true,
        operation: 'project.open',
        protocolVersion: PROTOCOL_VERSION,
        requestId: request.requestId,
        result: {
          createdAt: '2026-08-29T06:00:00.000Z',
          creationSource: 'blank',
          deliveryClassification: {
            aspectRatio: '16:9',
            contentFormTermId: 'nos.delivery.form.short_drama',
            createdAt: '2026-08-29T06:00:00.000Z',
            createdBy: 'user',
            deliveryClassificationVersionId: '919eb22c-63d6-4dca-a86f-fb1543f80fc8',
            language: 'zh-CN',
            primaryPlatform: 'douyin',
            privacy: 'cloud-allowed',
            projectId,
            provenance: 'user-confirmed',
            quality: 'standard',
            reason: '测试项目范围。',
            reviewStatus: 'accepted',
            rights: 'original',
            structure: {
              kind: 'series',
              targetEpisodeCount: 8,
              targetEpisodeDurationSeconds: 120,
            },
            version: 1,
            vocabularyReleaseId: 'nos.core.creative:v1',
          },
          formatVersion: 1,
          name: '雾灯',
          projectId,
          status: 'active',
        },
      }),
    );
    const kernel = { request: kernelRequest } as unknown as KernelClient;

    const dispose = registerDshIpc(runtime, kernel);
    await expect(async () =>
      electron.handlers.get(DSH_RUNTIME_START_SESSION_CHANNEL)?.({}, { sessionId: '../escape' }),
    ).rejects.toThrow();
    await expect(
      electron.handlers.get(DSH_RUNTIME_START_SESSION_CHANNEL)?.(
        {},
        { projectId, sessionId: 'story-1' },
      ),
    ).resolves.toEqual({ sessionId: 'story-1' });
    expect(startSession).toHaveBeenCalledWith('story-1', projectId);
    expect(kernelRequest).toHaveBeenCalledOnce();
    startSession.mockClear();
    kernelRequest.mockImplementationOnce(async (request) => ({
      error: {
        code: 'NOT_FOUND',
        message: 'Project not found.',
        retryable: false,
        traceId: '68e7e450-eed5-4c17-a8b4-fbd78840fc29',
      },
      ok: false,
      operation: 'project.open',
      protocolVersion: PROTOCOL_VERSION,
      requestId: request.requestId,
    }));
    await expect(
      electron.handlers.get(DSH_RUNTIME_START_SESSION_CHANNEL)?.(
        {},
        { projectId: '7687ac19-87bd-49e8-b35f-07ce71aef655', sessionId: 'story-missing' },
      ),
    ).rejects.toThrow(/不存在/u);
    expect(startSession).not.toHaveBeenCalled();
    await expect(
      electron.handlers.get(DSH_RUNTIME_SEND_MESSAGE_CHANNEL)?.(
        {},
        { sessionId: 'story-1', text: '开始创作' },
      ),
    ).resolves.toMatchObject({ messageId: 'message-1' });
    const questionAnswer = {
      answers: [{ id: 'ending', selected: ['克制和解'] }],
    };
    await expect(
      electron.handlers.get(DSH_RUNTIME_ANSWER_QUESTION_CHANNEL)?.(
        {},
        {
          sessionId: 'story-1',
          requestId: '492c5c73-b10c-4492-94b6-6b0b0b3704c6',
          answer: questionAnswer,
        },
      ),
    ).resolves.toBeUndefined();
    expect(answerQuestion).toHaveBeenCalledWith(
      'story-1',
      '492c5c73-b10c-4492-94b6-6b0b0b3704c6',
      questionAnswer,
    );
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
    expect(electron.removeHandler).toHaveBeenCalledTimes(11);
  });
});
