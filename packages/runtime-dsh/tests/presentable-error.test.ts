import { describe, expect, it } from 'vitest';

import {
  isAiCreditExhaustedRuntimeError,
  isAiModelNotActivatedRuntimeError,
  presentNarrativeToolFailure,
  presentRuntimeError,
} from '../src/presentable-error.ts';

describe('presentRuntimeError', () => {
  it('turns runtime startup diagnostics into a concise user-facing message', () => {
    expect(
      presentRuntimeError(
        new Error('DSH Runtime exited (code 1).\nDSH stderr:\nplugin tree failed to load'),
      ),
    ).toBe('本地 AI 服务启动失败，请重试；如果仍失败，请检查模型设置。');
  });

  it('keeps credential and network recovery actions specific', () => {
    expect(presentRuntimeError(new Error('credential_not_configured'))).toBe(
      '请先配置当前模型服务的 API Key。',
    );
    expect(presentRuntimeError(new Error('fetch failed: ECONNRESET'))).toBe(
      '连接模型服务失败，请检查网络后重试。',
    );
  });

  it('turns provider balance failures into an actionable message', () => {
    expect(
      presentRuntimeError(
        new Error(
          '402: {"message":"Insufficient Balance","type":"unknown_error","code":"invalid_request_error"}',
        ),
      ),
    ).toBe('当前模型服务余额不足，请充值或切换模型后重试。');
    expect(isAiCreditExhaustedRuntimeError('当前模型服务余额不足，请充值或切换模型后重试。')).toBe(
      true,
    );
    expect(presentRuntimeError('AI_CREDIT_EXHAUSTED')).toBe(
      '当前模型服务余额不足，请充值或切换模型后重试。',
    );
  });

  it('keeps concise Chinese business errors and hides English internals', () => {
    expect(presentRuntimeError(new Error('当前回答仍在生成，请稍后再发送。'))).toBe(
      '当前回答仍在生成，请稍后再发送。',
    );
    expect(presentRuntimeError(new Error('unexpected adapter state'))).toBe(
      'AI 执行失败，请重试。',
    );
  });

  it('identifies explicit model activation failures without treating every HTTP 400 as one', () => {
    const message = '当前模型尚未开通，请在模型服务控制台开通该模型，或切换已开通的模型。';
    for (const source of [
      '400: {"message":"The product is not activated, please confirm that you have activated products and try again after activation."}',
      'AI_MODEL_NOT_ACTIVATED',
      message,
    ]) {
      expect(isAiModelNotActivatedRuntimeError(new Error(source))).toBe(true);
      expect(presentRuntimeError(source)).toBe(message);
    }
    expect(isAiModelNotActivatedRuntimeError('400: invalid max_tokens')).toBe(false);
    expect(isAiModelNotActivatedRuntimeError('invalid API key')).toBe(false);
  });
});

describe('presentNarrativeToolFailure', () => {
  it('hides review field IDs and explains that correction stays inside the task', () => {
    const raw =
      'Error: {"code":"QUALITY_NOT_ACCEPTED","message":"事件impersonate_luxun的action[c52]和outcome[c76]重复。","retryable":false}';
    const message = presentNarrativeToolFailure(raw);
    expect(message).toContain('系统正在修正');
    expect(message).not.toContain('impersonate_luxun');
    expect(message).not.toContain('[c52]');
  });

  it('reports an exhausted quality repair without asking the user to restart it', () => {
    const raw =
      'Error: {"code":"QUALITY_NOT_ACCEPTED","message":"已完成两次内部返修，仍未通过检查。","retryable":false}';
    const message = presentNarrativeToolFailure(raw);
    expect(message).toContain('经过内部自动修复后仍未通过');
    expect(message).toContain('系统已保留候选');
    expect(message).not.toContain('继续');
  });

  it('does not ask a user to choose or restart an internal event when no storyline was saved', () => {
    const raw =
      'Error: {"code":"NOT_FOUND","message":"事件未唯一匹配。可选事件：本集尚无故事线。","retryable":false}';
    const message = presentNarrativeToolFailure(raw);
    expect(message).toContain('故事线还没有正式保存');
    expect(message).not.toContain('未唯一匹配');
    expect(message).not.toContain('继续');
  });

  it('hides structured-agent retry budget codes', () => {
    const raw =
      'Error: {"code":"AGENT_MODEL_STEP_BUDGET_EXCEEDED","message":"内部文字任务失败：AGENT_MODEL_STEP_BUDGET_EXCEEDED。请核对任务记录，不自动重跑。","retryable":false}';
    const message = presentNarrativeToolFailure(raw);
    expect(message).toContain('没有按要求返回可检查的数据');
    expect(message).toContain('系统已保留候选');
    expect(message).not.toContain('继续');
    expect(message).not.toContain('AGENT_MODEL_STEP_BUDGET_EXCEEDED');
  });

  it('explains exhausted format correction without exposing its internal code', () => {
    const raw =
      'Error: {"code":"INTERNAL_FORMAT_RETRY_EXHAUSTED","message":"模型连续 2 次没有按要求提交数据格式。","retryable":false}';
    const message = presentNarrativeToolFailure(raw);
    expect(message).toContain('连续两次');
    expect(message).toContain('避免重复消耗');
    expect(message).not.toContain('INTERNAL_FORMAT_RETRY_EXHAUSTED');
  });

  it('keeps the actionable quality reason while removing internal evidence ids', () => {
    const raw =
      'Error: {"code":"QUALITY_NOT_ACCEPTED","message":"已完成两次内部返修，仍未通过检查：事件impersonate_luxun的action[c52]与outcome[c76]时间矛盾。","retryable":false}';
    const message = presentNarrativeToolFailure(raw);
    expect(message).toContain('具体问题');
    expect(message).toContain('时间矛盾');
    expect(message).not.toContain('impersonate_luxun');
    expect(message).not.toContain('[c52]');
  });
});
