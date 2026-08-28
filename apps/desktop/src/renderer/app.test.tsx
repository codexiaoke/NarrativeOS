// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AiProviderCatalog } from '@narrativeos/contracts';
import type { RuntimeEvent, RuntimeSendMessageInput } from '@narrativeos/runtime-contracts';

import { App } from './app';

class ResizeObserverStub {
  observe(): void {}
  disconnect(): void {}
}

const catalog: AiProviderCatalog = {
  providers: [
    {
      baseUrl: 'https://api.deepseek.com' as const,
      configured: true,
      credentialRef: 'nos.credential.ai-provider.deepseek.default' as const,
      displayName: 'DeepSeek' as const,
      providerId: 'deepseek' as const,
      recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
      secureStorageAvailable: true,
    },
  ],
};

function fakeBridge() {
  let listener: ((event: RuntimeEvent) => void) | undefined;
  return {
    bridge: {
      aiProviders: {
        getCatalog: vi.fn(async () => catalog),
        saveDeepSeekCredential: vi.fn(async () => catalog),
      },
      dsh: {
        cancel: vi.fn(async () => {}),
        executeCommand: vi.fn(async () => {}),
        listCommands: vi.fn(async () => []),
        onEvent: vi.fn((next: (event: RuntimeEvent) => void) => {
          listener = next;
          return () => {
            listener = undefined;
          };
        }),
        sendMessage: vi.fn(async (input: RuntimeSendMessageInput) => {
          void input;
          return {
            messageId: 'message-1',
            runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
          };
        }),
        startSession: vi.fn(async (input?: { readonly sessionId?: string }) => ({
          sessionId: input?.sessionId ?? 'story-test',
        })),
        status: vi.fn(async () => ({
          availability: 'ready' as const,
          descriptor: {
            displayName: 'DeepSeek Harness' as const,
            id: 'dsh' as const,
            transport: 'headless-json-rpc' as const,
          },
          detail: '本地 DSH Runtime 已就绪。',
        })),
      },
    },
    emit(event: RuntimeEvent) {
      listener?.(event);
    },
  };
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  document.body.setAttribute('data-ds-dark-theme', '');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('opens on one AI-native prompt with secondary session navigation', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);

    expect(screen.getByRole('main', { name: 'NarrativeOS AI 创作工作台' })).toBeTruthy();
    expect(screen.getByText('把片段或场景交给我')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: '描述你想创作的内容' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: '创作会话' })).toBeTruthy();
    expect(screen.queryByText('登录')).toBeNull();
    await waitFor(() => {
      expect(screen.getByText('本地 DSH · 直连 DeepSeek')).toBeTruthy();
    });
  });

  it('streams only the user-visible answer and ignores reasoning deltas', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => {
      expect(input).not.toHaveProperty('disabled', true);
    });

    fireEvent.change(input, { target: { value: '一名女孩在雨夜车站等待失踪的哥哥。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    await waitFor(() => {
      expect(runtime.bridge.dsh.sendMessage).toHaveBeenCalledOnce();
    });
    const sessionId = runtime.bridge.dsh.sendMessage.mock.calls[0]?.[0].sessionId;
    expect(sessionId).toBeTruthy();

    act(() => {
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        text: '这段内部推理不应显示',
        type: 'reasoning.delta',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        text: '我们先确定这场等待会改变什么。',
        type: 'message.completed',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'run.completed',
      });
    });

    expect(screen.getAllByText('一名女孩在雨夜车站等待失踪的哥哥。')).toHaveLength(2);
    expect(screen.getByText('我们先确定这场等待会改变什么。')).toBeTruthy();
    expect(screen.queryByText('这段内部推理不应显示')).toBeNull();
  });
});
