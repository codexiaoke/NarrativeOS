import {
  AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_CHANNEL,
  AI_PROVIDER_GET_CATALOG_CHANNEL,
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL,
  AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL,
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
} from '@narrativeos/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerAiProviderIpc } from './ai-provider-ipc';
import { AiProviderService } from './ai-provider-service';
import type { CredentialBroker } from './credential-broker';

type IpcHandler = (event: unknown, payload: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({ handlers: new Map<string, IpcHandler>() }));

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: IpcHandler) => electron.handlers.set(channel, handler),
    removeHandler: (channel: string) => electron.handlers.delete(channel),
  },
}));

beforeEach(() => electron.handlers.clear());

describe('AI Provider IPC', () => {
  it('accepts a credential once and returns status without returning the secret', async () => {
    let configured = false;
    const saveDeepSeekCredential = vi.fn(async () => {
      configured = true;
    });
    const service = new AiProviderService({
      deleteDeepSeekCredential: vi.fn(async () => {
        configured = false;
      }),
      getDeepSeekStatus: vi.fn(async () => ({
        configured,
        secureStorageAvailable: true,
      })),
      resolve: vi.fn(),
      saveDeepSeekCredential,
    } satisfies CredentialBroker);
    const dispose = registerAiProviderIpc(service);

    const secret = 'sk-private-test-value';
    const response = await getHandler(AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL)(undefined, {
      apiKey: secret,
    });

    expect(saveDeepSeekCredential).toHaveBeenCalledWith(secret);
    expect(response).toMatchObject({
      ok: true,
      result: {
        providers: [
          {
            baseUrl: DEEPSEEK_API_BASE_URL,
            configured: true,
            credentialRef: DEEPSEEK_CREDENTIAL_REF,
            providerId: 'deepseek',
          },
        ],
      },
    });
    expect(JSON.stringify(response)).not.toContain(secret);

    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects malformed keys before they reach credential storage', async () => {
    const saveDeepSeekCredential = vi.fn();
    registerAiProviderIpc(
      new AiProviderService({
        deleteDeepSeekCredential: vi.fn(),
        getDeepSeekStatus: vi.fn(async () => ({
          configured: false,
          secureStorageAvailable: true,
        })),
        resolve: vi.fn(),
        saveDeepSeekCredential,
      }),
    );

    const response = await getHandler(AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL)(undefined, {
      apiKey: 'bad key with spaces',
    });

    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(saveDeepSeekCredential).not.toHaveBeenCalled();
  });

  it('registers catalog and delete handlers beside the save handler', () => {
    registerAiProviderIpc(
      new AiProviderService({
        deleteDeepSeekCredential: vi.fn(),
        getDeepSeekStatus: vi.fn(),
        resolve: vi.fn(),
        saveDeepSeekCredential: vi.fn(),
      }),
    );

    expect(electron.handlers.has(AI_PROVIDER_GET_CATALOG_CHANNEL)).toBe(true);
    expect(electron.handlers.has(AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_CHANNEL)).toBe(true);
    expect(electron.handlers.has(AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL)).toBe(true);
  });

  it('returns a redacted connectivity result and stable authentication failure', async () => {
    const secret = 'sk-private-test-value';
    const providerFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response('private body', { status: 401 }));
    registerAiProviderIpc(
      new AiProviderService(
        {
          deleteDeepSeekCredential: vi.fn(),
          getDeepSeekStatus: vi.fn(),
          resolve: vi.fn(async () => secret),
          saveDeepSeekCredential: vi.fn(),
        },
        providerFetch,
      ),
    );

    const handler = getHandler(AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL);
    const success = await handler(undefined, {});
    const failure = await handler(undefined, {});

    expect(success).toMatchObject({
      ok: true,
      result: { providerId: 'deepseek', status: 'ready' },
    });
    expect(failure).toMatchObject({
      error: {
        code: 'DEPENDENCY_ERROR',
        details: { reason: 'authentication_rejected' },
        retryable: false,
      },
      ok: false,
    });
    expect(JSON.stringify([success, failure])).not.toContain(secret);
    expect(JSON.stringify([success, failure])).not.toContain('private body');
  });
});

function getHandler(channel: string): IpcHandler {
  const handler = electron.handlers.get(channel);
  if (handler === undefined) throw new Error(`Missing IPC handler for ${channel}`);
  return handler;
}
