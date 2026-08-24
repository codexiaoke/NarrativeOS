import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  type AiProviderCatalog,
  type DeepSeekConnectionTestResult,
} from '@narrativeos/contracts';

import type { CredentialBroker } from './credential-broker';

const DEEPSEEK_MODELS_ENDPOINT = `${DEEPSEEK_API_BASE_URL}/models` as const;
const DEFAULT_CONNECTION_TIMEOUT_MILLISECONDS = 10_000;

export type AiProviderConnectionFailureReason =
  | 'authentication_rejected'
  | 'credential_unavailable'
  | 'network_unavailable'
  | 'provider_rejected'
  | 'timeout';

export class AiProviderConnectionError extends Error {
  public constructor(
    public readonly reason: AiProviderConnectionFailureReason,
    public readonly retryable: boolean,
  ) {
    super('AI Provider connection test failed.');
    this.name = 'AiProviderConnectionError';
  }
}

export class AiProviderService {
  public constructor(
    private readonly credentialBroker: CredentialBroker,
    private readonly providerFetch: typeof globalThis.fetch = globalThis.fetch,
    private readonly connectionTimeoutMilliseconds = DEFAULT_CONNECTION_TIMEOUT_MILLISECONDS,
  ) {}

  public async getCatalog(): Promise<AiProviderCatalog> {
    const status = await this.credentialBroker.getDeepSeekStatus();
    return {
      providers: [
        {
          baseUrl: DEEPSEEK_API_BASE_URL,
          configured: status.configured,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          displayName: 'DeepSeek',
          providerId: 'deepseek',
          recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
          secureStorageAvailable: status.secureStorageAvailable,
        },
      ],
    };
  }

  public async saveDeepSeekCredential(apiKey: string): Promise<AiProviderCatalog> {
    await this.credentialBroker.saveDeepSeekCredential(apiKey);
    return this.getCatalog();
  }

  public async deleteDeepSeekCredential(): Promise<AiProviderCatalog> {
    await this.credentialBroker.deleteDeepSeekCredential();
    return this.getCatalog();
  }

  public async testDeepSeekConnection(): Promise<DeepSeekConnectionTestResult> {
    let apiKey: string;
    try {
      apiKey = await this.credentialBroker.resolve(DEEPSEEK_CREDENTIAL_REF);
    } catch {
      throw new AiProviderConnectionError('credential_unavailable', false);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.connectionTimeoutMilliseconds);
    try {
      const response = await this.providerFetch(DEEPSEEK_MODELS_ENDPOINT, {
        headers: { Authorization: `Bearer ${apiKey}` },
        method: 'GET',
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        throw new AiProviderConnectionError('authentication_rejected', false);
      }
      if (!response.ok) {
        throw new AiProviderConnectionError('provider_rejected', response.status >= 500);
      }
      return {
        checkedAt: new Date().toISOString(),
        endpoint: DEEPSEEK_MODELS_ENDPOINT,
        providerId: 'deepseek',
        status: 'ready',
      };
    } catch (error) {
      if (error instanceof AiProviderConnectionError) throw error;
      if (controller.signal.aborted) throw new AiProviderConnectionError('timeout', true);
      throw new AiProviderConnectionError('network_unavailable', true);
    } finally {
      clearTimeout(timeout);
    }
  }
}
