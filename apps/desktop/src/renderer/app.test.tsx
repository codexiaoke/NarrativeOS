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

const modelCatalog = {
  models: [
    {
      description: '速度优先',
      id: 'deepseek-v4-flash',
      name: 'DeepSeek V4 Flash',
      provider: 'deepseek-official' as const,
      reasoningEfforts: ['off', 'low', 'high', 'max'] as const,
    },
    {
      description: '质量优先',
      id: 'deepseek-v4-pro',
      name: 'DeepSeek V4 Pro',
      provider: 'deepseek-official' as const,
      reasoningEfforts: ['off', 'low', 'high', 'max'] as const,
    },
  ],
  selection: {
    modelId: 'deepseek-v4-flash',
    provider: 'deepseek-official' as const,
    reasoningEffort: 'high' as const,
  },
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
        listModels: vi.fn(async () => modelCatalog),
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
        selectModel: vi.fn(async (input) => ({
          modelId: input.modelId,
          provider: input.provider,
          reasoningEffort: input.reasoningEffort,
        })),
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
    expect(screen.getByRole('treeitem', { name: '新创作' })).toBeTruthy();
    expect(screen.queryByText('登录')).toBeNull();
    await waitFor(() => {
      expect(screen.getByText('本地 DSH · 直连 DeepSeek')).toBeTruthy();
      expect(screen.getByRole('button', { name: '选择模型和思考强度' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '开始新创作' }));
    expect(screen.getAllByRole('treeitem', { name: '新创作' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: '收起侧栏' }));
    await waitFor(() => {
      expect(screen.queryByRole('navigation', { name: '创作会话' })).toBeNull();
      expect(screen.queryByRole('treeitem', { name: '新创作' })).toBeNull();
      expect(screen.getByRole('button', { name: '搜索会话' })).toBeTruthy();
    });
  });

  it('switches models and renders reasoning, tools, subagents, and workflows in the chat flow', async () => {
    const runtime = fakeBridge();
    render(<App bridge={runtime.bridge} />);
    const input = screen.getByRole('textbox', { name: '描述你想创作的内容' });
    await waitFor(() => {
      expect(input).not.toHaveProperty('disabled', true);
    });

    fireEvent.click(screen.getByRole('button', { name: '选择模型和思考强度' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /DeepSeek V4 Pro/u }));
    await waitFor(() => {
      expect(runtime.bridge.dsh.selectModel).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: 'deepseek-v4-pro' }),
      );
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
        text: '先检查人物动机与冲突是否成立。',
        type: 'reasoning.delta',
      });
      runtime.emit({
        callId: 'call-1',
        input: { description: '分析核心冲突' },
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        toolName: 'subagent',
        type: 'tool.started',
      });
      runtime.emit({
        childSessionId: 'child-1',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'subagent.started',
      });
      runtime.emit({
        name: '雨夜车站双版本',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.started',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        childSessionId: 'child-2',
        label: '悬疑版冲突',
        phase: '并行创作',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sequence: 1,
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.agent.started',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        outcome: 'completed',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sequence: 1,
        sessionId: sessionId ?? 'story-test',
        type: 'workflow.agent.completed',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        stopReason: 'completed',
        type: 'workflow.completed',
        workflowRunId: 'workflow-1',
      });
      runtime.emit({
        childSessionId: 'child-1',
        failed: false,
        output: '兄妹因误认而彼此回避。',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        stopReason: 'completed',
        type: 'subagent.completed',
      });
      runtime.emit({
        callId: 'call-1',
        failed: false,
        output: '核心冲突已返回',
        runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
        sessionId: sessionId ?? 'story-test',
        type: 'tool.completed',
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
    expect(screen.getByText('Think')).toBeTruthy();
    expect(screen.getByText('先检查人物动机与冲突是否成立。')).toBeTruthy();
    expect(screen.getByText('子 Agent 工具')).toBeTruthy();
    expect(screen.getByText('子 Agent')).toBeTruthy();
    const workflowTitle = screen.getByText('工作流 · 雨夜车站双版本');
    expect(workflowTitle).toBeTruthy();
    expect(workflowTitle.closest('[data-dsh-activity]')?.textContent).not.toContain('已完成');
    expect(
      workflowTitle.closest('[data-dsh-activity]')?.querySelector('[data-activity-separator]'),
    ).toBeNull();
    expect(
      screen.getByText('子 Agent 工具').closest('[data-dsh-activity]')?.textContent,
    ).not.toContain('已完成');
    expect(screen.queryByText('已完成')).toBeNull();
    expect(screen.getByRole('button', { name: '复制' })).toBeTruthy();
    expect(screen.getByText(/用时 \d+秒/u)).toBeTruthy();
  });
});
