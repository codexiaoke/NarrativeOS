import { readFile } from 'node:fs/promises';

import {
  aiProviderPresetSchema,
  type AiProviderCatalog,
  type AiProviderConnectionTestResult,
  type AiProviderCredentialStatus,
  type AiProviderDiscoveredModels,
  type AiProviderPreset,
  type AiProviderProfile,
  type TextModelSettings,
} from '@narrativeos/contracts';

import type { CredentialBroker } from './credential-broker';

const DEFAULT_CONNECTION_TIMEOUT_MILLISECONDS = 10_000;
const MAX_CATALOG_BYTES = 2 * 1_024 * 1_024;
const MAX_DISCOVERY_RESPONSE_BYTES = 2 * 1_024 * 1_024;

export type AiProviderConnectionFailureReason =
  | 'authentication_rejected'
  | 'credential_unavailable'
  | 'network_unavailable'
  | 'provider_rejected'
  | 'response_invalid'
  | 'timeout';

export class AiProviderConnectionError extends Error {
  public constructor(
    public readonly reason: AiProviderConnectionFailureReason,
    public readonly retryable: boolean,
  ) {
    super('AI Provider request failed.');
    this.name = 'AiProviderConnectionError';
  }
}

export async function loadAiProviderPresets(
  catalogPath: string,
): Promise<readonly AiProviderPreset[]> {
  const bytes = await readFile(catalogPath);
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_CATALOG_BYTES) {
    throw new Error('DSH model catalog is invalid.');
  }
  const parsed: unknown = JSON.parse(bytes.toString('utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('presets' in parsed)) {
    throw new Error('DSH model catalog is invalid.');
  }
  return aiProviderPresetSchema.array().max(100).parse(parsed.presets);
}

export class AiProviderService {
  public constructor(
    private readonly credentialBroker: CredentialBroker,
    private readonly presets: readonly AiProviderPreset[],
    private readonly providerFetch: typeof globalThis.fetch = globalThis.fetch,
    private readonly connectionTimeoutMilliseconds = DEFAULT_CONNECTION_TIMEOUT_MILLISECONDS,
  ) {}

  public async getCatalog(settings: TextModelSettings): Promise<AiProviderCatalog> {
    const profiles = await Promise.all(
      settings.profiles.map(async (profile) => {
        const status = await this.getCredentialStatus(profile);
        return {
          configured: status.configured,
          profile,
          secureStorageAvailable: status.secureStorageAvailable,
        };
      }),
    );
    return {
      presets: [...this.presets],
      profiles,
      revision: settings.revision,
      selection: settings.selection,
      updatedAt: settings.updatedAt,
    };
  }

  public async getCredentialStatus(
    profile: AiProviderProfile,
  ): Promise<AiProviderCredentialStatus> {
    if (profile.authentication.kind === 'none') {
      return {
        configured: true,
        profileId: profile.id,
        secureStorageAvailable: true,
      };
    }
    const status = await this.credentialBroker.getStatus(profile.authentication.credentialRef);
    return { ...status, profileId: profile.id };
  }

  public async saveCredential(
    profile: AiProviderProfile,
    apiKey: string,
  ): Promise<AiProviderCredentialStatus> {
    if (profile.authentication.kind !== 'api-key') {
      throw new AiProviderConnectionError('provider_rejected', false);
    }
    await this.credentialBroker.save(profile.authentication.credentialRef, apiKey);
    return this.getCredentialStatus(profile);
  }

  public async deleteCredential(profile: AiProviderProfile): Promise<AiProviderCredentialStatus> {
    if (profile.authentication.kind !== 'api-key') {
      throw new AiProviderConnectionError('provider_rejected', false);
    }
    await this.credentialBroker.delete(profile.authentication.credentialRef);
    return this.getCredentialStatus(profile);
  }

  public async testConnection(profile: AiProviderProfile): Promise<AiProviderConnectionTestResult> {
    const apiKey = await this.#resolveApiKey(profile);
    const endpoint = this.#modelsEndpoint(profile);
    await this.#request(endpoint, profile, apiKey);
    return {
      checkedAt: new Date().toISOString(),
      endpoint,
      profileId: profile.id,
      status: 'ready',
    };
  }

  public async discoverModels(
    profile: AiProviderProfile,
    transientApiKey?: string,
  ): Promise<AiProviderDiscoveredModels> {
    if (!['openai-completions', 'openai-responses'].includes(this.#effectiveApi(profile))) {
      throw new AiProviderConnectionError('provider_rejected', false);
    }
    const apiKey = await this.#resolveApiKey(profile, transientApiKey);
    const response = await this.#request(this.#modelsEndpoint(profile), profile, apiKey);
    const body = await readLimitedJson(response);
    const models = parseDiscoveredModels(body);
    return { models, profileId: profile.id };
  }

  async #resolveApiKey(
    profile: AiProviderProfile,
    transientApiKey?: string,
  ): Promise<string | undefined> {
    if (transientApiKey !== undefined) return transientApiKey;
    if (profile.authentication.kind === 'none') return undefined;
    try {
      return await this.credentialBroker.resolve(profile.authentication.credentialRef);
    } catch {
      throw new AiProviderConnectionError('credential_unavailable', false);
    }
  }

  #modelsEndpoint(profile: AiProviderProfile): string {
    const api = this.#effectiveApi(profile);
    if (api === 'anthropic-messages' || api === 'mistral-conversations') {
      return appendPath(profile.baseUrl, 'v1/models');
    }
    return appendPath(profile.baseUrl, 'models');
  }

  #effectiveApi(profile: AiProviderProfile): string {
    if (profile.catalogProviderId === undefined) return profile.protocol;
    return (
      this.presets.find((candidate) => candidate.catalogProviderId === profile.catalogProviderId)
        ?.api ?? profile.protocol
    );
  }

  async #request(
    endpoint: string,
    profile: AiProviderProfile,
    apiKey: string | undefined,
  ): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.connectionTimeoutMilliseconds);
    try {
      const headers: Record<string, string> = {};
      const api = this.#effectiveApi(profile);
      if (apiKey !== undefined) {
        if (api === 'anthropic-messages') {
          headers['anthropic-version'] = '2023-06-01';
          headers['x-api-key'] = apiKey;
        } else if (api === 'google-generative-ai') {
          headers['x-goog-api-key'] = apiKey;
        } else {
          headers.Authorization = `Bearer ${apiKey}`;
        }
      }
      const response = await this.providerFetch(endpoint, {
        headers,
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        throw new AiProviderConnectionError('authentication_rejected', false);
      }
      if (response.status >= 300 && response.status < 400) {
        throw new AiProviderConnectionError('provider_rejected', false);
      }
      if (!response.ok) {
        throw new AiProviderConnectionError('provider_rejected', response.status >= 500);
      }
      const length = response.headers.get('content-length');
      if (length !== null && Number(length) > MAX_DISCOVERY_RESPONSE_BYTES) {
        throw new AiProviderConnectionError('response_invalid', false);
      }
      return response;
    } catch (error) {
      if (error instanceof AiProviderConnectionError) throw error;
      if (controller.signal.aborted) throw new AiProviderConnectionError('timeout', true);
      throw new AiProviderConnectionError('network_unavailable', true);
    } finally {
      clearTimeout(timeout);
    }
  }
}

function appendPath(baseUrl: string, suffix: string): string {
  const normalized = baseUrl.replace(/\/$/u, '');
  if (suffix === 'v1/models' && normalized.endsWith('/v1')) return `${normalized}/models`;
  return `${normalized}/${suffix}`;
}

async function readLimitedJson(response: Response): Promise<unknown> {
  if (response.body === null) throw new AiProviderConnectionError('response_invalid', false);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      byteLength += chunk.value.byteLength;
      if (byteLength > MAX_DISCOVERY_RESPONSE_BYTES) {
        await reader.cancel();
        throw new AiProviderConnectionError('response_invalid', false);
      }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    if (error instanceof AiProviderConnectionError) throw error;
    throw new AiProviderConnectionError('response_invalid', false);
  } finally {
    reader.releaseLock();
  }
}

function parseDiscoveredModels(value: unknown): { readonly id: string; readonly name: string }[] {
  if (typeof value !== 'object' || value === null || !('data' in value)) {
    throw new AiProviderConnectionError('response_invalid', false);
  }
  const data = value.data;
  if (!Array.isArray(data)) throw new AiProviderConnectionError('response_invalid', false);
  const seen = new Set<string>();
  const models: { id: string; name: string }[] = [];
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null || !('id' in entry)) continue;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (id.length === 0 || id.length > 240 || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, name: id });
    if (models.length === 2_000) break;
  }
  return models.sort((left, right) => left.id.localeCompare(right.id));
}
