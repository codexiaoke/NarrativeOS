import { expect, test } from 'vitest';
import { createKernelErrorResponse, createSystemHealthRequest } from './index';

test('transports detailed validation errors instead of failing while building the error response', () => {
  const message = '第6场事件映射倒退。'.repeat(40);
  const requestId = '11111111-1111-4111-8111-111111111111';
  const response = createKernelErrorResponse(createSystemHealthRequest(requestId), {
    code: 'VALIDATION_ERROR',
    message,
    retryable: true,
    traceId: requestId,
  });
  expect(response).toMatchObject({
    ok: false,
    error: { code: 'VALIDATION_ERROR', message, retryable: true },
  });
});
