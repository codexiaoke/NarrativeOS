import { Comfy } from '@comfyorg/sdk';

import type { MediaGenerationConnection } from '@narrativeos/contracts';

const COMFY_BASE_URL_ENV = 'COMFY_BASE_URL';
const CONNECTION_TIMEOUT_MS = 10_000;

export type ComfyUiConnectorErrorCode =
  'AUTHENTICATION_REJECTED' | 'CONNECTION_FAILED' | 'INVALID_RESPONSE';

export class ComfyUiConnectorError extends Error {
  public constructor(
    public readonly code: ComfyUiConnectorErrorCode,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'ComfyUiConnectorError';
  }
}

type JsonValue = boolean | null | number | string | JsonValue[] | JsonObject;
interface JsonObject {
  [key: string]: JsonValue;
}

export type ComfyUiCapabilitySnapshot = Record<string, JsonValue>;
export interface ComfyUiWorkflowRuntimeSnapshot {
  readonly availableModels: string[];
  readonly availableNodeTypes: string[];
  readonly checkedAt: string;
  readonly dryRunError: string | null;
  readonly dryRunPassed: boolean;
  readonly runtimeVersion: string;
}

export class ComfyUiConnector {
  public constructor(
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  public createClient(proxyUrl: string, apiToken?: string): Comfy {
    const previous = process.env[COMFY_BASE_URL_ENV];
    process.env[COMFY_BASE_URL_ENV] = proxyUrl;
    try {
      return new Comfy({
        ...(apiToken === undefined ? {} : { apiKey: apiToken }),
        clientInfo: 'narrativeos/0.1.0',
        fetch: this.fetchImpl,
        timeoutMs: CONNECTION_TIMEOUT_MS,
      });
    } finally {
      if (previous === undefined) delete process.env[COMFY_BASE_URL_ENV];
      else process.env[COMFY_BASE_URL_ENV] = previous;
    }
  }

  public async inspectConnection(
    connection: MediaGenerationConnection,
    apiToken?: string,
  ): Promise<ComfyUiCapabilitySnapshot> {
    this.createClient(connection.proxyUrl, apiToken);
    const headers = apiToken === undefined ? undefined : { Authorization: `Bearer ${apiToken}` };
    const health = await this.#requestJson(`${connection.proxyUrl}/api/v2/health`, undefined);
    await this.#requestJson(`${connection.proxyUrl}/api/v2/jobs?limit=1`, headers);
    const [systemStats, objectInfo] = await Promise.all([
      this.#optionalJson(`${connection.baseUrl}/system_stats`),
      this.#optionalJson(`${connection.baseUrl}/object_info`),
    ]);
    return {
      checkedAt: this.now(),
      comfyUi: {
        deviceCount: readDeviceCount(systemStats),
        nodeCount: objectInfo === null ? null : Object.keys(objectInfo).length,
        reachable: systemStats !== null || objectInfo !== null,
        version: readComfyUiVersion(systemStats),
      },
      proxy: {
        apiVersion: 'v2',
        authenticated: apiToken !== undefined,
        reachable: true,
        status: readStatus(health),
      },
      sdk: { name: '@comfyorg/sdk', version: '0.1.8' },
    };
  }

  public async inspectWorkflowRuntime(
    connection: MediaGenerationConnection,
    apiToken?: string,
  ): Promise<ComfyUiWorkflowRuntimeSnapshot> {
    const headers = apiToken === undefined ? undefined : { Authorization: `Bearer ${apiToken}` };
    await this.#requestJson(`${connection.proxyUrl}/api/v2/health`, undefined);
    await this.#requestJson(`${connection.proxyUrl}/api/v2/jobs?limit=1`, headers);
    const [systemStats, objectInfo] = await Promise.all([
      this.#requestJson(`${connection.baseUrl}/system_stats`, undefined),
      this.#requestJson(`${connection.baseUrl}/object_info`, undefined),
    ]);
    return {
      availableModels: readAvailableModels(objectInfo),
      availableNodeTypes: Object.keys(objectInfo).sort(),
      checkedAt: this.now(),
      dryRunError: null,
      dryRunPassed: false,
      runtimeVersion: readComfyUiVersion(systemStats) ?? 'unknown',
    };
  }

  async #optionalJson(url: string): Promise<Record<string, unknown> | null> {
    try {
      return await this.#requestJson(url, undefined);
    } catch {
      return null;
    }
  }

  async #requestJson(
    url: string,
    headers: Readonly<Record<string, string>> | undefined,
  ): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        ...(headers === undefined ? {} : { headers }),
        signal: AbortSignal.timeout(CONNECTION_TIMEOUT_MS),
      });
    } catch (error) {
      throw new ComfyUiConnectorError('CONNECTION_FAILED', { cause: error });
    }
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      throw new ComfyUiConnectorError('AUTHENTICATION_REJECTED');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ComfyUiConnectorError('CONNECTION_FAILED');
    }
    try {
      const body: unknown = await response.json();
      if (!isRecord(body)) throw new ComfyUiConnectorError('INVALID_RESPONSE');
      return body;
    } catch (error) {
      if (error instanceof ComfyUiConnectorError) throw error;
      throw new ComfyUiConnectorError('INVALID_RESPONSE', { cause: error });
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStatus(value: Record<string, unknown>): string {
  return typeof value.status === 'string' && value.status.trim() !== '' ? value.status : 'ok';
}

function readComfyUiVersion(value: Record<string, unknown> | null): string | null {
  if (value === null) return null;
  const system = isRecord(value.system) ? value.system : null;
  const version = system?.comfyui_version;
  return typeof version === 'string' ? version : null;
}

function readDeviceCount(value: Record<string, unknown> | null): number | null {
  if (value === null) return null;
  return Array.isArray(value.devices) ? value.devices.length : null;
}

function readAvailableModels(objectInfo: Record<string, unknown>): string[] {
  const values = new Set<string>();
  for (const [nodeType, node] of Object.entries(objectInfo)) {
    if (!isRecord(node) || !isRecord(node.input)) continue;
    for (const group of ['required', 'optional']) {
      const inputs = node.input[group];
      if (!isRecord(inputs)) continue;
      for (const [inputName, definition] of Object.entries(inputs)) {
        if (!(
          /(?:ckpt|clip|diffusion|lora|model|unet|vae).*name|^(?:model|unet|vae)$/iu.test(
            inputName,
          ) ||
          (inputName === 'name' && /loader/iu.test(nodeType))
        )) {
          continue;
        }
        if (!Array.isArray(definition) || !Array.isArray(definition[0])) continue;
        for (const candidate of definition[0]) {
          if (typeof candidate === 'string' && candidate.trim() !== '') values.add(candidate);
        }
      }
    }
  }
  return [...values].sort();
}
