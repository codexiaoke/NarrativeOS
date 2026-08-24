import { describe, expect, it } from 'vitest';

import { assertAllowedLoopbackBaseUrl } from './loopback-policy';

describe('Agent Host loopback policy', () => {
  it.each([
    'http://localhost:11434/v1',
    'http://127.0.0.1:1234/v1',
    'http://[::1]:8080/v1',
  ])('allows an unauthenticated loopback endpoint: %s', (value) => {
    expect(() => assertAllowedLoopbackBaseUrl(value)).not.toThrow();
  });

  it.each([
    'https://localhost:11434/v1',
    'http://192.168.1.50:11434/v1',
    'http://user:password@127.0.0.1:11434/v1',
    'https://api.example.com/v1',
  ])('rejects a non-local or credential-bearing endpoint: %s', (value) => {
    expect(() => assertAllowedLoopbackBaseUrl(value)).toThrow();
  });
});
