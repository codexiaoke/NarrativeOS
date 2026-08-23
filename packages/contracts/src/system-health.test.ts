import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION, createSystemHealthRequest, systemHealthResponseSchema } from './index';

const requestId = 'b929b913-e68b-46b0-91aa-20f23f2ba249';

describe('system health contract', () => {
  it('creates a versioned request envelope', () => {
    expect(createSystemHealthRequest(requestId)).toEqual({
      operation: 'system.getHealth',
      payload: {},
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });
  });

  it('rejects an incompatible protocol version', () => {
    const parsed = systemHealthResponseSchema.safeParse({
      ok: true,
      operation: 'system.getHealth',
      protocolVersion: PROTOCOL_VERSION + 1,
      requestId,
      result: {
        protocolVersion: PROTOCOL_VERSION + 1,
        service: 'production-kernel',
        startedAt: '2026-08-23T10:00:00.000Z',
        status: 'ready',
      },
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects unknown response fields', () => {
    const parsed = systemHealthResponseSchema.safeParse({
      debugStack: 'must not cross the boundary',
      ok: false,
      operation: 'system.getHealth',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Kernel request failed.',
      },
    });

    expect(parsed.success).toBe(false);
  });
});
