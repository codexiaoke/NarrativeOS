// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { WebAccessSettings } from './WebAccessSettings';

afterEach(cleanup);
test('saves the chosen proxy and reports search and fetch outcomes independently', async () => {
  const status = {
    settings: { enabled: true, proxyMode: 'system' as const, proxyUrl: '' },
    state: 'ready' as const,
    message: '已就绪',
    sourceAvailable: true,
  };
  const bridge = {
    getStatus: vi.fn().mockResolvedValue(status),
    setSettings: vi.fn().mockResolvedValue(status),
    testConnection: vi
      .fn()
      .mockResolvedValue({
        search: { ok: true, message: '找到 3 条结果。' },
        fetch: { ok: false, message: '连接超时' },
      }),
    openSources: vi.fn().mockResolvedValue(undefined),
  };
  render(<WebAccessSettings bridge={bridge} />);
  await screen.findByText('已就绪');
  fireEvent.change(screen.getByLabelText('联网代理方式'), { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText('联网代理地址'), {
    target: { value: 'http://127.0.0.1:7897' },
  });
  fireEvent.click(screen.getByText('保存并测试连接'));
  await waitFor(() =>
    expect(bridge.setSettings).toHaveBeenCalledWith({
      enabled: true,
      proxyMode: 'custom',
      proxyUrl: 'http://127.0.0.1:7897',
    }),
  );
  await screen.findByText('搜索：通过 · 找到 3 条结果。');
  await screen.findByText('网页读取：未通过 · 连接超时');
  fireEvent.click(screen.getByText('查看许可证与对应源码'));
  expect(bridge.openSources).toHaveBeenCalledOnce();
});
