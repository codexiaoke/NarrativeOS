import { describe, expect, it } from 'vitest';

import { agentExecutionFailureDetail } from './agent-execution-failure';

describe('agentExecutionFailureDetail', () => {
  it('keeps a bounded useful reason without credentials', () => {
    const detail = agentExecutionFailureDetail(
      new Error(`状态修复器异常\nBearer secret-token authorization=private ${'原因'.repeat(400)}`),
    );

    expect(detail).toContain('状态修复器异常');
    expect(detail).toContain('Bearer [redacted]');
    expect(detail).toContain('authorization=[redacted]');
    expect(detail).not.toContain('secret-token');
    expect(detail).not.toContain('private');
    expect(detail.length).toBeLessThanOrEqual(500);
  });

  it('provides a consumer-readable fallback for empty failures', () => {
    expect(agentExecutionFailureDetail(undefined)).toContain('自动恢复规则重试');
  });
});
