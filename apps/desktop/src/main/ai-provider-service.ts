import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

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
import type {
  ImageGenerationRuntimeFailureCode,
  ImageGenerationRuntimeGenerateRequest,
} from '@narrativeos/contracts/internal';

import type { CredentialBroker } from './credential-broker';

const DEFAULT_CONNECTION_TIMEOUT_MILLISECONDS = 10_000;
const MAX_CATALOG_BYTES = 2 * 1_024 * 1_024;
const MAX_DISCOVERY_RESPONSE_BYTES = 2 * 1_024 * 1_024;
const MAX_IMAGE_GENERATION_RESPONSE_BYTES = 90 * 1_024 * 1_024;
const MAX_PNG_DECOMPRESSED_BYTES = 128 * 1_024 * 1_024;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;
const PNG_CRC_TABLE = createPngCrcTable();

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

export class ImageGenerationProviderError extends Error {
  public constructor(
    public readonly code: ImageGenerationRuntimeFailureCode,
    public readonly retryable: boolean,
  ) {
    super('Image generation provider request failed.');
    this.name = 'ImageGenerationProviderError';
  }
}

export interface GeneratedImageResult {
  readonly bytes: Uint8Array;
  readonly executionMode: 'cloud' | 'local';
  readonly externalExecutionRef: string | null;
  readonly heightPixels: number;
  readonly mediaType: 'image/png';
  readonly modelId: string;
  readonly providerId: string;
  readonly revisedPrompt: string | null;
  readonly widthPixels: number;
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

  public async generateImage(
    settings: TextModelSettings,
    input: ImageGenerationRuntimeGenerateRequest['payload'],
    signal?: AbortSignal,
  ): Promise<GeneratedImageResult> {
    const selection = selectImageProvider(settings, input.preferredModelId);
    if (input.privacy === 'local_only' && selection.executionMode !== 'local') {
      throw new ImageGenerationProviderError('IMAGE_PROVIDER_NOT_CONFIGURED', false);
    }
    const apiKey = await this.#resolveImageApiKey(selection.profile);
    const timeoutMilliseconds = Math.min(selection.profile.requestTimeoutMs, 180_000);
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted === true) controller.abort();
    const timeout = setTimeout(abort, timeoutMilliseconds);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'Idempotency-Key': input.executionRequestId,
      };
      if (apiKey !== undefined) headers.Authorization = `Bearer ${apiKey}`;
      const response = await this.providerFetch(
        appendPath(selection.profile.baseUrl, 'images/generations'),
        {
          body: JSON.stringify({
            model: selection.modelId,
            n: 1,
            output_format: 'png',
            prompt: input.prompt,
            quality: 'medium',
            size: selectImageSize(input.requestedWidthPixels, input.requestedHeightPixels),
          }),
          headers,
          method: 'POST',
          redirect: 'manual',
          signal: controller.signal,
        },
      );
      if (response.status === 401 || response.status === 403) {
        throw new ImageGenerationProviderError('AUTHENTICATION_REJECTED', false);
      }
      if (response.status >= 300 && response.status < 400) {
        throw new ImageGenerationProviderError('PROVIDER_REJECTED', false);
      }
      const body = await readLimitedJson(response, MAX_IMAGE_GENERATION_RESPONSE_BYTES).catch(
        (error: unknown) => {
          if (error instanceof ImageGenerationProviderError) throw error;
          throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
        },
      );
      if (!response.ok) {
        const quotaExhausted =
          response.status === 429 && providerErrorCode(body) === 'insufficient_quota';
        throw new ImageGenerationProviderError(
          quotaExhausted ? 'PROVIDER_QUOTA_EXHAUSTED' : 'PROVIDER_REJECTED',
          !quotaExhausted &&
            (response.status === 408 || response.status === 429 || response.status >= 500),
        );
      }
      const decoded = parseGeneratedImage(body);
      return {
        ...decoded,
        executionMode: selection.executionMode,
        externalExecutionRef: boundedHeader(response.headers.get('x-request-id')),
        modelId: selection.modelId,
        providerId: selection.profile.id,
      };
    } catch (error) {
      if (error instanceof ImageGenerationProviderError) throw error;
      if (controller.signal.aborted) {
        throw new ImageGenerationProviderError(signal?.aborted ? 'CANCELLED' : 'TIMEOUT', true);
      }
      throw new ImageGenerationProviderError('NETWORK_UNAVAILABLE', true);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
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

  async #resolveImageApiKey(profile: AiProviderProfile): Promise<string | undefined> {
    if (profile.authentication.kind === 'none') return undefined;
    try {
      return await this.credentialBroker.resolve(profile.authentication.credentialRef);
    } catch {
      throw new ImageGenerationProviderError('IMAGE_PROVIDER_NOT_CONFIGURED', false);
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

async function readLimitedJson(
  response: Response,
  maximumBytes = MAX_DISCOVERY_RESPONSE_BYTES,
): Promise<unknown> {
  if (response.body === null) throw new AiProviderConnectionError('response_invalid', false);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      byteLength += chunk.value.byteLength;
      if (byteLength > maximumBytes) {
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

function selectImageProvider(
  settings: TextModelSettings,
  preferredModelId: string,
): {
  readonly executionMode: 'cloud' | 'local';
  readonly modelId: string;
  readonly profile: AiProviderProfile;
} {
  const compatible = settings.profiles.filter((profile) => {
    const preset = profile.catalogProviderId === 'openai';
    const explicit = ['openai-completions', 'openai-responses'].includes(profile.protocol);
    const declared = profile.models.some((model) => model.id === preferredModelId);
    return (preset || explicit) && (preset || declared || looksLikeImageProvider(profile));
  });
  const selected = compatible.find((profile) => profile.id === settings.selection.providerId);
  const exact = compatible.filter((profile) =>
    profile.models.some((model) => model.id === preferredModelId),
  );
  const profile =
    selected ??
    (exact.length === 1 ? exact[0] : undefined) ??
    (exact.length === 0 && compatible.length === 1 ? compatible[0] : undefined);
  if (profile === undefined) {
    throw new ImageGenerationProviderError('IMAGE_PROVIDER_NOT_CONFIGURED', false);
  }
  const declaredModel = profile.models.find((model) => model.id === preferredModelId)?.id;
  const imageModel = profile.models.find((model) => isImageModel(model.id, model.name))?.id;
  const modelId = declaredModel ?? imageModel ?? preferredModelId;
  return { executionMode: executionModeOf(profile.baseUrl), modelId, profile };
}

function looksLikeImageProvider(profile: AiProviderProfile): boolean {
  return profile.models.some((model) => isImageModel(model.id, model.name));
}

function isImageModel(id: string, name: string): boolean {
  return /^gpt-image-/iu.test(id) || /(?:^|[\s_-])image(?:$|[\s_-])/iu.test(`${id} ${name}`);
}

function executionModeOf(baseUrl: string): 'cloud' | 'local' {
  const hostname = new URL(baseUrl).hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
    ? 'local'
    : 'cloud';
}

function selectImageSize(widthPixels: number, heightPixels: number): string {
  const ratio = widthPixels / heightPixels;
  if (ratio > 1.2) return '1536x1024';
  if (ratio < 0.83) return '1024x1536';
  return '1024x1024';
}

function parseGeneratedImage(value: unknown): {
  readonly bytes: Uint8Array;
  readonly heightPixels: number;
  readonly mediaType: 'image/png';
  readonly revisedPrompt: string | null;
  readonly widthPixels: number;
} {
  if (typeof value !== 'object' || value === null || !('data' in value)) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  const data = value.data;
  if (!Array.isArray(data) || data.length !== 1) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  const item = data[0];
  if (
    typeof item !== 'object' ||
    item === null ||
    !('b64_json' in item) ||
    typeof item.b64_json !== 'string' ||
    item.b64_json.length < 32 ||
    item.b64_json.length > MAX_IMAGE_GENERATION_RESPONSE_BYTES
  ) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  const encoded = item.b64_json;
  if (
    encoded.trim() !== encoded ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/u.test(encoded)
  ) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  if (bytes.byteLength < 24 || bytes.byteLength > 67_108_864) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  const dimensions = parsePngDimensions(bytes);
  const revisedPrompt =
    'revised_prompt' in item &&
    typeof item.revised_prompt === 'string' &&
    item.revised_prompt.trim().length > 0 &&
    item.revised_prompt.length <= 30_000
      ? item.revised_prompt.trim()
      : null;
  return {
    bytes: new Uint8Array(bytes),
    ...dimensions,
    mediaType: 'image/png',
    revisedPrompt,
  };
}

function parsePngDimensions(bytes: Uint8Array): {
  readonly heightPixels: number;
  readonly widthPixels: number;
} {
  if (PNG_SIGNATURE.some((value, index) => bytes[index] !== value)) {
    throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let bitDepth = 0;
  let colorType = -1;
  let heightPixels = 0;
  let interlaceMethod = -1;
  let offset: number = PNG_SIGNATURE.length;
  let idatEnded = false;
  let sawIdat = false;
  let sawIend = false;
  let sawIhdr = false;
  let sawPlte = false;
  let widthPixels = 0;
  const compressedParts: Uint8Array[] = [];
  while (offset < bytes.byteLength) {
    if (bytes.byteLength - offset < 12) invalidPng();
    const length = view.getUint32(offset);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;
    if (dataEnd < dataStart || chunkEnd > bytes.byteLength) invalidPng();
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    if (!/^[A-Za-z]{4}$/u.test(type)) invalidPng();
    if (sawIdat && type !== 'IDAT' && type !== 'IEND') idatEnded = true;
    if (view.getUint32(dataEnd) !== pngCrc32(bytes.subarray(offset + 4, dataEnd))) invalidPng();
    if (!sawIhdr && type !== 'IHDR') invalidPng();
    if (type === 'IHDR') {
      if (sawIhdr || offset !== PNG_SIGNATURE.length || length !== 13) invalidPng();
      sawIhdr = true;
      widthPixels = view.getUint32(dataStart);
      heightPixels = view.getUint32(dataStart + 4);
      bitDepth = bytes[dataStart + 8]!;
      colorType = bytes[dataStart + 9]!;
      interlaceMethod = bytes[dataStart + 12]!;
      if (
        widthPixels < 64 ||
        widthPixels > 16_384 ||
        heightPixels < 64 ||
        heightPixels > 16_384 ||
        !validPngColorFormat(bitDepth, colorType) ||
        bytes[dataStart + 10] !== 0 ||
        bytes[dataStart + 11] !== 0 ||
        (interlaceMethod !== 0 && interlaceMethod !== 1)
      ) {
        invalidPng();
      }
    } else if (type === 'PLTE') {
      if (!sawIhdr || sawIdat || sawPlte || length === 0 || length % 3 !== 0 || length > 768) {
        invalidPng();
      }
      sawPlte = true;
    } else if (type === 'IDAT') {
      if (!sawIhdr || sawIend || idatEnded || (colorType === 3 && !sawPlte)) invalidPng();
      sawIdat = true;
      compressedParts.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      if (!sawIdat || sawIend || length !== 0 || chunkEnd !== bytes.byteLength) invalidPng();
      sawIend = true;
    } else if (isCriticalPngChunk(type)) {
      invalidPng();
    }
    offset = chunkEnd;
  }
  if (!sawIhdr || !sawIdat || !sawIend) invalidPng();
  const samplesPerPixel = pngSamplesPerPixel(colorType);
  const expectedBytes = expectedPngDecodedBytes(
    widthPixels,
    heightPixels,
    samplesPerPixel * bitDepth,
    interlaceMethod,
  );
  if (expectedBytes < 1 || expectedBytes > MAX_PNG_DECOMPRESSED_BYTES) invalidPng();
  let decodedByteLength: number;
  try {
    decodedByteLength = inflateSync(
      Buffer.concat(compressedParts.map((part) => Buffer.from(part))),
      {
        maxOutputLength: MAX_PNG_DECOMPRESSED_BYTES,
      },
    ).byteLength;
  } catch {
    invalidPng();
  }
  if (decodedByteLength! !== expectedBytes) {
    invalidPng();
  }
  return { heightPixels, widthPixels };
}

function validPngColorFormat(bitDepth: number, colorType: number): boolean {
  switch (colorType) {
    case 0:
      return [1, 2, 4, 8, 16].includes(bitDepth);
    case 2:
    case 4:
    case 6:
      return [8, 16].includes(bitDepth);
    case 3:
      return [1, 2, 4, 8].includes(bitDepth);
    default:
      return false;
  }
}

function pngSamplesPerPixel(colorType: number): number {
  switch (colorType) {
    case 0:
    case 3:
      return 1;
    case 2:
      return 3;
    case 4:
      return 2;
    case 6:
      return 4;
    default:
      invalidPng();
  }
}

function expectedPngDecodedBytes(
  widthPixels: number,
  heightPixels: number,
  bitsPerPixel: number,
  interlaceMethod: number,
): number {
  const scanline = (width: number, height: number): number =>
    height === 0 ? 0 : height * (1 + Math.ceil((width * bitsPerPixel) / 8));
  if (interlaceMethod === 0) return scanline(widthPixels, heightPixels);
  const passes = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
  ] as const;
  return passes.reduce((total, [startX, startY, stepX, stepY]) => {
    const width = widthPixels <= startX ? 0 : Math.ceil((widthPixels - startX) / stepX);
    const height = heightPixels <= startY ? 0 : Math.ceil((heightPixels - startY) / stepY);
    return total + scanline(width, height);
  }, 0);
}

function isCriticalPngChunk(type: string): boolean {
  const first = type.charCodeAt(0);
  return first >= 65 && first <= 90;
}

function invalidPng(): never {
  throw new ImageGenerationProviderError('RESPONSE_INVALID', false);
}

function createPngCrcTable(): Uint32Array {
  return Uint32Array.from({ length: 256 }, (_value, index) => {
    let current = index;
    for (let bit = 0; bit < 8; bit += 1) {
      current = (current & 1) === 1 ? 0xedb88320 ^ (current >>> 1) : current >>> 1;
    }
    return current >>> 0;
  });
}

function pngCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = PNG_CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function providerErrorCode(value: unknown): string | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('error' in value) ||
    typeof value.error !== 'object' ||
    value.error === null ||
    !('code' in value.error) ||
    typeof value.error.code !== 'string'
  ) {
    return null;
  }
  return value.error.code;
}

function boundedHeader(value: string | null): string | null {
  if (value === null) return null;
  const normalized = value.trim();
  return normalized.length >= 1 && normalized.length <= 500 ? normalized : null;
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
