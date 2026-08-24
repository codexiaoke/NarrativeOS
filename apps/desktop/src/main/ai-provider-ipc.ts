import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';

import {
  AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_CHANNEL,
  AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
  AI_PROVIDER_GET_CATALOG_CHANNEL,
  AI_PROVIDER_GET_CATALOG_OPERATION,
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL,
  AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
  AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL,
  AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
  aiProviderDeleteDeepSeekCredentialRequestSchema,
  aiProviderGetCatalogRequestSchema,
  aiProviderSaveDeepSeekCredentialRequestSchema,
  aiProviderTestDeepSeekConnectionRequestSchema,
  createAiProviderCatalogSuccessResponse,
  createAiProviderConnectionSuccessResponse,
  createAiProviderErrorResponse,
  type ProtocolError,
} from '@narrativeos/contracts';

import { AiProviderConnectionError, type AiProviderService } from './ai-provider-service';

export function registerAiProviderIpc(service: AiProviderService): () => void {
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
      return createAiProviderCatalogSuccessResponse(
        AI_PROVIDER_GET_CATALOG_OPERATION,
        requestId,
        await service.getCatalog(),
      );
    } catch {
      return createAiProviderErrorResponse(
        AI_PROVIDER_GET_CATALOG_OPERATION,
        requestId,
        dependencyError(requestId),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = aiProviderSaveDeepSeekCredentialRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      return createAiProviderCatalogSuccessResponse(
        AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
        requestId,
        await service.saveDeepSeekCredential(parsed.data.apiKey),
      );
    } catch {
      return createAiProviderErrorResponse(
        AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_OPERATION,
        requestId,
        dependencyError(requestId),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_CHANNEL, async (_event, payload) => {
    const requestId = randomUUID();
    if (!aiProviderDeleteDeepSeekCredentialRequestSchema.shape.payload.safeParse(payload).success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      return createAiProviderCatalogSuccessResponse(
        AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
        requestId,
        await service.deleteDeepSeekCredential(),
      );
    } catch {
      return createAiProviderErrorResponse(
        AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_OPERATION,
        requestId,
        dependencyError(requestId),
      );
    }
  });

  ipcMain.handle(AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL, async (_event, payload) => {
    const requestId = randomUUID();
    if (!aiProviderTestDeepSeekConnectionRequestSchema.shape.payload.safeParse(payload).success) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
        requestId,
        validationError(requestId),
      );
    }
    try {
      return createAiProviderConnectionSuccessResponse(
        requestId,
        await service.testDeepSeekConnection(),
      );
    } catch (error) {
      return createAiProviderErrorResponse(
        AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_OPERATION,
        requestId,
        connectionError(requestId, error),
      );
    }
  });

  return () => {
    ipcMain.removeHandler(AI_PROVIDER_GET_CATALOG_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_SAVE_DEEPSEEK_CREDENTIAL_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_DELETE_DEEPSEEK_CREDENTIAL_CHANNEL);
    ipcMain.removeHandler(AI_PROVIDER_TEST_DEEPSEEK_CONNECTION_CHANNEL);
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

function dependencyError(traceId: string): ProtocolError {
  return {
    code: 'DEPENDENCY_ERROR',
    message: 'Secure credential storage is unavailable.',
    retryable: false,
    traceId,
  };
}

function connectionError(traceId: string, error: unknown): ProtocolError {
  const failure =
    error instanceof AiProviderConnectionError
      ? error
      : new AiProviderConnectionError('network_unavailable', true);
  return {
    code: 'DEPENDENCY_ERROR',
    details: { reason: failure.reason },
    message: 'The DeepSeek connection test failed.',
    retryable: failure.retryable,
    traceId,
  };
}
