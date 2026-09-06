import { describe, expect, it } from 'vitest';

import { isAiCreditExhaustedRuntimeError, presentRuntimeError } from '../src/presentable-error.ts';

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
});
