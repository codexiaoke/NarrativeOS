// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AiProviderSettings } from './ai-provider-settings';

const unconfigured = catalog(false);
const configured = catalog(true);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AiProviderSettings', () => {
  it('saves a DeepSeek key one-way and clears the password field', async () => {
    const saveDeepSeekCredential = vi.fn().mockResolvedValue(configured);
    installBridge({
      deleteDeepSeekCredential: vi.fn(),
      getCatalog: vi.fn().mockResolvedValue(unconfigured),
      saveDeepSeekCredential,
    });
    render(<AiProviderSettings />);

    expect(await screen.findByText('未配置')).toBeTruthy();
    const input = screen.getByLabelText('API Key') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'sk-private-test-value' } });
    fireEvent.click(screen.getByRole('button', { name: '保存 Key' }));

    await waitFor(() =>
      expect(saveDeepSeekCredential).toHaveBeenCalledWith('sk-private-test-value'),
    );
    expect(input.value).toBe('');
    expect(screen.getByText('已配置')).toBeTruthy();
    expect(document.body.textContent).not.toContain('sk-private-test-value');
  });

  it('deletes the local credential and returns to unconfigured state', async () => {
    const deleteDeepSeekCredential = vi.fn().mockResolvedValue(unconfigured);
    installBridge({
      deleteDeepSeekCredential,
      getCatalog: vi.fn().mockResolvedValue(configured),
      saveDeepSeekCredential: vi.fn(),
    });
    render(<AiProviderSettings />);

    fireEvent.click(await screen.findByRole('button', { name: /删除本机凭据/u }));
    await waitFor(() => expect(deleteDeepSeekCredential).toHaveBeenCalledOnce());
    expect(screen.getByText('未配置')).toBeTruthy();
  });
});

function installBridge(aiProviders: {
  deleteDeepSeekCredential: ReturnType<typeof vi.fn>;
  getCatalog: ReturnType<typeof vi.fn>;
  saveDeepSeekCredential: ReturnType<typeof vi.fn>;
}): void {
  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: { aiProviders },
  });
}

function catalog(configured: boolean) {
  return {
    providers: [
      {
        baseUrl: 'https://api.deepseek.com',
        configured,
        credentialRef: 'nos.credential.ai-provider.deepseek.default',
        displayName: 'DeepSeek',
        providerId: 'deepseek',
        recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
        secureStorageAvailable: true,
      },
    ],
  };
}
