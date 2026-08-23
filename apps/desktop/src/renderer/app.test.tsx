// @vitest-environment jsdom

import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './app';

afterEach(() => {
  cleanup();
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

    expect(await screen.findByText('SYSTEM READY')).toBeTruthy();
    expect(screen.getAllByText('SYSTEM READY')).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('SYSTEM READY');
    expect(document.querySelector('.status-badge')).toBeNull();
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

    expect(await screen.findByText('ACTION REQUIRED')).toBeTruthy();
    expect(screen.getAllByText('ACTION REQUIRED')).toHaveLength(1);
    expect(screen.queryByText(/private stack/u)).toBeNull();
  });

  it('shows the checking state while the kernel request is pending', () => {
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        system: {
          getHealth: vi.fn().mockReturnValue(new Promise(() => undefined)),
        },
      },
    });

    render(<App />);

    expect(screen.getAllByText('CHECKING')).toHaveLength(1);
  });

  it('renders the global workspace landmarks and active navigation', () => {
    Object.defineProperty(window, 'narrativeOS', {
      configurable: true,
      value: {
        system: {
          getHealth: vi.fn().mockReturnValue(new Promise(() => undefined)),
        },
      },
    });

    render(<App />);

    const navigation = screen.getByRole('navigation', { name: '主要导航' });

    expect(navigation).toBeTruthy();
    expect(navigation.querySelectorAll('.nav-item svg')).toHaveLength(7);
    for (const label of ['项目', '剧本', '分镜', '设定', '素材', '生成', '版本']) {
      expect(within(navigation).getByText(label)).toBeTruthy();
    }
    const projectSwitcher = screen.getByRole('button', { name: '切换项目' });

    expect(projectSwitcher.textContent).toContain('未命名本地');
    expect(projectSwitcher.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('button', { name: '设置' }).querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: '项目检查器' })).toBeTruthy();
    expect(screen.getByLabelText('生成队列')).toBeTruthy();
    const notificationButton = screen.getByRole('button', { name: '通知' });

    expect(notificationButton.querySelector('svg')).toBeTruthy();
    expect(notificationButton.textContent).toBe('');
    expect(screen.queryByRole('navigation', { name: '当前位置' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'NarrativeOS 项目总览' })).toBeNull();
    expect(document.querySelector('.wordmark')).toBeNull();
    expect(document.querySelector('.nav-item__indicator')).toBeNull();
    expect(document.querySelector('.kernel-status')).toBeNull();
    expect(screen.getByRole('button', { name: '项目总览' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });
});
