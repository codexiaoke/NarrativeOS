import { randomUUID } from 'node:crypto';

import { ipcMain } from 'electron';

import {
  AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
  AI_PROVIDER_DISCOVER_MODELS_CHANNEL,
  AI_PROVIDER_DISCOVER_MODELS_OPERATION,
  AI_PROVIDER_GET_CATALOG_CHANNEL,
  AI_PROVIDER_GET_CATALOG_OPERATION,
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL,
  AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
  AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL,
  AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL,
  AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
  AI_PROVIDER_TEST_CONNECTION_CHANNEL,
  AI_PROVIDER_TEST_CONNECTION_OPERATION,
  aiProviderDeleteCredentialRequestSchema,
  aiProviderDiscoverModelsRequestSchema,
  aiProviderGetCatalogRequestSchema,
  aiProviderGetTextModelSettingsRequestSchema,
  aiProviderGetTextModelSettingsResponseSchema,
  aiProviderSaveCredentialRequestSchema,
  aiProviderSetTextModelSettingsRequestSchema,
  aiProviderSetTextModelSettingsResponseSchema,
  aiProviderTestConnectionRequestSchema,
  createAiProviderErrorResponse,
  createAiProviderGetTextModelSettingsRequest,
  createAiProviderSetTextModelSettingsRequest,
  createAiProviderSuccessResponse,
  type AiProviderProfile,
  type ProtocolError,
  type TextModelSettings,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';

import { AiProviderConnectionError, type AiProviderService } from './ai-provider-service';
import { CredentialBrokerError } from './credential-broker';

export function registerAiProviderIpc(
  service: AiProviderService,
  kernelClient?: KernelClient,
  logger?: Logger,
): () => void {
  ipcMain.handle(AI_PROVIDER_GET_CATALOG_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    if (!aiProviderGetCatalogRequestSchema.shape.payload.safeParse(payload).success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_GET_CATALOG_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const settings = await getSettings(kernelClient, requestId);
      return createAiProviderSuccessResponse(
        AI_PROVIDER_GET_CATALOG_OPERATION,
        requestId,
        await service.getCatalog(settings),
      );
    } catch (error) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_GET_CATALOG_OPERATION,
        requestId,
        requestError(requestId, error),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = aiProviderSaveCredentialRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const profile = await getProfile(kernelClient, requestId, parsed.data.profileId);
      return createAiProviderSuccessResponse(
        AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
        requestId,
        await service.saveCredential(profile, parsed.data.apiKey),
      );
    } catch (error) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_SAVE_CREDENTIAL_OPERATION,
        requestId,
        requestError(requestId, error),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = aiProviderDeleteCredentialRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const profile = await getProfile(kernelClient, requestId, parsed.data.profileId);
      return createAiProviderSuccessResponse(
        AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
        requestId,
        await service.deleteCredential(profile),
      );
    } catch (error) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_DELETE_CREDENTIAL_OPERATION,
        requestId,
        requestError(requestId, error),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_TEST_CONNECTION_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = aiProviderTestConnectionRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_TEST_CONNECTION_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const profile = await getProfile(kernelClient, requestId, parsed.data.profileId);
      return createAiProviderSuccessResponse(
        AI_PROVIDER_TEST_CONNECTION_OPERATION,
        requestId,
        await service.testConnection(profile),
      );
    } catch (error) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_TEST_CONNECTION_OPERATION,
        requestId,
        requestError(requestId, error),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_DISCOVER_MODELS_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = aiProviderDiscoverModelsRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_DISCOVER_MODELS_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      return createAiProviderSuccessResponse(
        AI_PROVIDER_DISCOVER_MODELS_OPERATION,
        requestId,
        await service.discoverModels(parsed.data.profile, parsed.data.apiKey),
      );
    } catch (error) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_DISCOVER_MODELS_OPERATION,
        requestId,
        requestError(requestId, error),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    if (!aiProviderGetTextModelSettingsRequestSchema.shape.payload.safeParse(payload).success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const response = await requireKernelClient(kernelClient, requestId).request(
        createAiProviderGetTextModelSettingsRequest(requestId),
      );
      return aiProviderGetTextModelSettingsResponseSchema.parse(response);
    } catch (error) {
      const protocolError = kernelError(requestId, error);
      logKernelError(
        logger,
        protocolError,
        AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
        requestId,
      );
      return createAiProviderErrorResponse(
        AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_OPERATION,
        requestId,
        protocolError,
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = aiProviderSetTextModelSettingsRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      const response = await requireKernelClient(kernelClient, requestId).request(
        createAiProviderSetTextModelSettingsRequest(requestId, parsed.data),
      );
      return aiProviderSetTextModelSettingsResponseSchema.parse(response);
    } catch (error) {
      const protocolError = kernelError(requestId, error);
      logKernelError(
        logger,
        protocolError,
        AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
        requestId,
      );
      return createAiProviderErrorResponse(
        AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_OPERATION,
        requestId,
        protocolError,
      );
    }
  });

  return () => {
    ipcMain.removeHandler(AI_PROVIDER_GET_CATALOG_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_SAVE_CREDENTIAL_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_DELETE_CREDENTIAL_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_TEST_CONNECTION_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_DISCOVER_MODELS_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_GET_TEXT_MODEL_SETTINGS_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_SET_TEXT_MODEL_SETTINGS_CHANNEL);
  };
}

async function getSettings(
  kernelClient: KernelClient | undefined,
  requestId: string,
): Promise<TextModelSettings> {
  const response = aiProviderGetTextModelSettingsResponseSchema.parse(
    await requireKernelClient(kernelClient, requestId).request(
      createAiProviderGetTextModelSettingsRequest(requestId),
    ),
  );
  if (!response.ok) throw new Error('Kernel rejected the AI model settings query.');
  return response.result;
}

async function getProfile(
  kernelClient: KernelClient | undefined,
  requestId: string,
  profileId: string,
): Promise<AiProviderProfile> {
  const profile = (await getSettings(kernelClient, requestId)).profiles.find(
    (candidate) => candidate.id === profileId,
  );
  if (profile === undefined) throw new ProfileNotFoundError();
  return profile;
}

class ProfileNotFoundError extends Error {}

function requireKernelClient(
  kernelClient: KernelClient | undefined,
  traceId: string,
): KernelClient {
  if (kernelClient === undefined) {
    throw new KernelClientError(
      'KERNEL_UNAVAILABLE',
      `Production Kernel is unavailable: ${traceId}`,
    );
  }
  return kernelClient;
}

function requestError(traceId: string, error: unknown): ProtocolError {
  if (error instanceof ProfileNotFoundError) {
    return {
      code: 'NOT_FOUND',
      message: 'The AI Provider Profile was not found.',
      retryable: false,
      traceId,
    };
  }
  if (error instanceof CredentialBrokerError) {
    return {
      code: 'DEPENDENCY_ERROR',
      details: { reason: error.code.toLowerCase() },
      message: 'Secure credential storage is unavailable.',
      retryable: error.code === 'CREDENTIAL_STORAGE_UNAVAILABLE',
      traceId,
    };
  }
  if (error instanceof AiProviderConnectionError) return connectionError(traceId, error);
  if (error instanceof KernelClientError) return kernelError(traceId, error);
  return {
    code: 'DEPENDENCY_ERROR',
    message: 'The AI Provider request failed.',
    retryable: false,
    traceId,
  };
}

function kernelError(traceId: string, error: unknown): ProtocolError {
  if (error instanceof KernelClientError) {
    return {
      code: error.code === 'KERNEL_TIMEOUT' ? 'KERNEL_TIMEOUT' : 'KERNEL_UNAVAILABLE',
      message: 'The global text model settings request failed.',
      retryable: error.code === 'KERNEL_TIMEOUT' || error.code === 'KERNEL_UNAVAILABLE',
      traceId,
    };
  }
  return {
    code: 'INTERNAL_ERROR',
    message: 'The global text model settings request failed.',
    retryable: false,
    traceId,
  };
}

function validationError(traceId: string): ProtocolError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'The AI Provider request is invalid.',
    retryable: false,
    traceId,
  };
}

function connectionError(traceId: string, error: AiProviderConnectionError): ProtocolError {
  return {
    code: 'DEPENDENCY_ERROR',
    details: { reason: error.reason },
    message: 'The AI Provider connection request failed.',
    retryable: error.retryable,
    traceId,
  };
}

function logKernelError(
  logger: Logger | undefined,
  error: ProtocolError,
  operation: string,
  requestId: string,
): void {
  logger?.error('desktop.kernel-request-failed', {
    code: error.code,
    operation,
    requestId,
  });
}
