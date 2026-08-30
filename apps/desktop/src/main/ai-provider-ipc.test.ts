import {
  AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_DISCOVER_MODELS_CHANNEL,
  AI_PROVIDER_GET_CATALOG_CHANNEL,
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL,
  AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL,
  AI_PROVIDER_TEST_CONNECTION_CHANNEL,
  PROTOCOL_VERSION,
  type AiProviderProfile,
  type TextModelSettings,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerAiProviderIpc } from './ai-provider-ipc';
import { AiProviderService } from './ai-provider-service';
import { CredentialBrokerError, type CredentialBroker } from './credential-broker';

type IpcHandler = (event: unknown, payload: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({ handlers: new Map<string, IpcHandler>() }));
const PROFILE_CREDENTIAL_REF = 'nos.credential.ai-provider.openai-main';

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: IpcHandler) => electron.handlers.set(channel, handler),
    removeHandler: (channel: string) => electron.handlers.delete(channel),
  },
}));

const PROFILE: AiProviderProfile = {
  authentication: {
    credentialRef: PROFILE_CREDENTIAL_REF,
    kind: 'api-key',
  },
  baseUrl: 'https://api.openai.com/v1',
  catalogProviderId: 'openai',
  displayName: 'OpenAI 主账户',
  id: 'openai-main',
  maxImageBytes: 20 * 1_024 * 1_024,
  models: [
    {
      contextWindow: 272_000,
      description: '通用模型',
      id: 'gpt-test',
      input: ['text'],
      maxOutputTokens: 32_000,
      name: 'GPT Test',
      reasoningEfforts: ['off', 'high'],
    },
  ],
  protocol: 'dsh-catalog',
  requestTimeoutMs: 120_000,
  source: 'dsh-catalog',
};
const SETTINGS: TextModelSettings = {
  profiles: [PROFILE],
  revision: 2,
  selection: { modelId: 'gpt-test', providerId: 'openai-main', reasoningEffort: 'high' },
  updatedAt: '2026-08-29T03:00:00.000Z',
};

beforeEach(() => electron.handlers.clear());

describe('AI Provider IPC', () => {
  it('stores a credential for the requested Profile and never returns the secret', async () => {
    let configured = false;
    const save = vi.fn(async () => {
      configured = true;
    });
    const broker = credentialBroker({
      getStatus: vi.fn(async () => ({ configured, secureStorageAvailable: true })),
      save,
    });
    const dispose = registerAiProviderIpc(new AiProviderService(broker, []), kernelClient().client);

    const secret = 'sk-private-test-value';
    const response = await getHandler(AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL)(undefined, {
      apiKey: secret,
      profileId: PROFILE.id,
    });

    expect(save).toHaveBeenCalledWith(PROFILE_CREDENTIAL_REF, secret);
    expect(response).toMatchObject({
      ok: true,
      result: { configured: true, profileId: PROFILE.id, secureStorageAvailable: true },
    });
    expect(JSON.stringify(response)).not.toContain(secret);

    dispose();
    expect(electron.handlers.size).toBe(0);
  });

  it('rejects malformed keys before credential storage', async () => {
    const save = vi.fn();
    registerAiProviderIpc(
      new AiProviderService(credentialBroker({ save }), []),
      kernelClient().client,
    );

    const response = await getHandler(AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL)(undefined, {
      apiKey: 'bad key with spaces',
      profileId: PROFILE.id,
    });

    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(save).not.toHaveBeenCalled();
  });

  it('reports unavailable secure storage without exposing credential details', async () => {
    const save = vi.fn(async () => {
      throw new CredentialBrokerError('CREDENTIAL_STORAGE_UNAVAILABLE');
    });
    registerAiProviderIpc(
      new AiProviderService(credentialBroker({ save }), []),
      kernelClient().client,
    );

    const response = await getHandler(AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL)(undefined, {
      apiKey: 'sk-private-test-value',
      profileId: PROFILE.id,
    });

    expect(response).toMatchObject({
      error: {
        code: 'DEPENDENCY_ERROR',
        details: { reason: 'credential_storage_unavailable' },
        message: 'Secure credential storage is unavailable.',
        retryable: true,
      },
      ok: false,
    });
    expect(JSON.stringify(response)).not.toContain('sk-private-test-value');
  });

  it('registers every named Provider operation without a generic IPC entry point', () => {
    registerAiProviderIpc(new AiProviderService(credentialBroker(), []), kernelClient().client);

    expect([...electron.handlers.keys()].sort()).toEqual(
      [
        AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL,
        AI_PROVIDER_DISCOVER_MODELS_CHANNEL,
        AI_PROVIDER_GET_CATALOG_CHANNEL,
        AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL,
        AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL,
        AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL,
        AI_PROVIDER_TEST_CONNECTION_CHANNEL,
      ].sort(),
    );
  });

  it('proxies the complete multi-Provider configuration through Kernel validation', async () => {
    const kernel = kernelClient();
    registerAiProviderIpc(new AiProviderService(credentialBroker(), []), kernel.client, logger());

    const getResponse = await getHandler(AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL)(
      undefined,
      {},
    );
    const setResponse = await getHandler(AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL)(undefined, {
      configuration: { profiles: SETTINGS.profiles, selection: SETTINGS.selection },
      expectedRevision: 1,
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
    });

    expect(getResponse).toMatchObject({ ok: true, result: { revision: 2 } });
    expect(setResponse).toMatchObject({
      ok: true,
      result: { selection: { providerId: 'openai-main' } },
    });
    expect(kernel.request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ operation: 'aiProvider.setTextModelSettings' }),
    );

    const invalid = await getHandler(AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL)(undefined, {
      configuration: {
        profiles: [{ ...PROFILE, baseUrl: 'http://remote.example.test/v1' }],
        selection: SETTINGS.selection,
      },
      expectedRevision: 2,
      idempotencyKey: '00000000-0000-4000-8000-000000000003',
    });
    expect(invalid).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    expect(kernel.request).toHaveBeenCalledTimes(2);
  });

  it('tests the selected Profile and redacts authentication failures', async () => {
    const secret = 'sk-private-test-value';
    const providerFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response('private body', { status: 401 }));
    registerAiProviderIpc(
      new AiProviderService(
        credentialBroker({ resolve: vi.fn(async () => secret) }),
        [],
        providerFetch,
      ),
      kernelClient().client,
    );

    const handler = getHandler(AI_PROVIDER_TEST_CONNECTION_CHANNEL);
    const success = await handler(undefined, { profileId: PROFILE.id });
    const failure = await handler(undefined, { profileId: PROFILE.id });

    expect(success).toMatchObject({
      ok: true,
      result: { profileId: PROFILE.id, status: 'ready' },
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

function credentialBroker(overrides: Partial<CredentialBroker> = {}): CredentialBroker {
  return {
    delete: vi.fn(async () => {}),
    getStatus: vi.fn(async () => ({ configured: true, secureStorageAvailable: true })),
    resolve: vi.fn(async () => 'sk-test-only'),
    save: vi.fn(async () => {}),
    ...overrides,
  };
}

function kernelClient(): {
  readonly client: KernelClient;
  readonly request: ReturnType<typeof vi.fn>;
} {
  const request = vi.fn(async (message: { operation: string; requestId: string }) => ({
    ok: true,
    operation: message.operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: message.requestId,
    result: SETTINGS,
  }));
  return { client: { request } as unknown as KernelClient, request };
}

function logger(): Logger {
  return { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
}

function getHandler(channel: string): IpcHandler {
  const handler = electron.handlers.get(channel);
  if (handler === undefined) throw new Error(`Missing IPC handler for ${channel}`);
  return handler;
}
