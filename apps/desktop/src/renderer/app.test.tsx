// @vitest-environment jsdom

import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './app';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('App', () => {
  it('shows the ready state returned by the capability bridge', async () => {
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        system: {
          getHealth: vi.fn().mockResolvedValue({
            protocolVersion: PROTOCOL_VERSION,
            service: 'production-kernel',
            startedAt: '2026-08-23T10:00:00.000Z',
            status: 'ready',
          }),
        },
      },
    });

    render(<App />);

    expect(await screen.findByText('Production Kernel 运行正常')).toBeTruthy();
    expect(screen.getByText('SYSTEM READY')).toBeTruthy();
  });

  it('shows a recoverable error without exposing internals', async () => {
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        system: {
          getHealth: vi.fn().mockRejectedValue(new Error('private stack and path')),
        },
      },
    });

    render(<App />);

    expect(await screen.findByText('无法连接 Production Kernel')).toBeTruthy();
    expect(screen.queryByText(/private stack/u)).toBeNull();
  });
});
