import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { createKernelErrorResponse, createSystemHealthRequest } from './index';

test('transports detailed validation errors instead of failing while building the error response', () => {
  const message = '第6场事件映射倒退。'.repeat(40);
  const response = createKernelErrorResponse(createSystemHealthRequest(randomUUID()), {
    code: 'VALIDATION_ERROR',
    message,
    retryable: true,
    traceId: randomUUID(),
  });
  expect(response).toMatchObject({
    ok: false,
    error: { code: 'VALIDATION_ERROR', message, retryable: true },
  });
});
