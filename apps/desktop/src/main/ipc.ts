import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';

import {
  PROJECT_CREATE_CHANNEL,
  PROJECT_CREATE_OPERATION,
  PROJECT_LIST_CHANNEL,
  PROJECT_LIST_OPERATION,
  PROJECT_OPEN_CHANNEL,
  PROJECT_OPEN_OPERATION,
  SYSTEM_GET_HEALTH_CHANNEL,
  createProjectCreateErrorResponse,
  createProjectCreateRequest,
  createProjectListErrorResponse,
  createProjectListRequest,
  createProjectOpenErrorResponse,
  createProjectOpenRequest,
  createSystemHealthErrorResponse,
  createSystemHealthRequest,
  projectCreateRequestSchema,
  projectCreateResponseSchema,
  projectListRequestSchema,
  projectListResponseSchema,
  projectOpenRequestSchema,
  projectOpenResponseSchema,
  systemHealthResponseSchema,
  type ProjectCreateResponse,
  type ProjectListResponse,
  type ProjectOpenResponse,
  type ProtocolError,
  type SystemHealthResponse,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';

export function registerDesktopIpc(kernelClient: KernelClient, logger: Logger): () => void {
  ipcMain.handle(SYSTEM_GET_HEALTH_CHANNEL, async (): Promise<SystemHealthResponse> => {
    const requestId = randomUUID();

    try {
      const response = await kernelClient.request(createSystemHealthRequest(requestId));
      return systemHealthResponseSchema.parse(response);
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logger.error('desktop.kernel-request-failed', {
        code: protocolError.code,
        requestId,
      });
      return createSystemHealthErrorResponse(requestId, protocolError);
    }
  });

  ipcMain.handle(
    PROJECT_CREATE_CHANNEL,
    async (_event, payload: unknown): Promise<ProjectCreateResponse> => {
      const requestId = randomUUID();
      const parsedPayload = projectCreateRequestSchema.shape.payload.safeParse(payload);

      if (!parsedPayload.success) {
        return createProjectCreateErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createProjectCreateRequest(requestId, parsedPayload.data),
        );
        return projectCreateResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, PROJECT_CREATE_OPERATION, protocolError, requestId);
        return createProjectCreateErrorResponse(requestId, protocolError);
      }
    },
  );

  ipcMain.handle(
    PROJECT_LIST_CHANNEL,
    async (_event, payload: unknown): Promise<ProjectListResponse> => {
      const requestId = randomUUID();
      const parsedPayload = projectListRequestSchema.shape.payload.safeParse(payload);

      if (!parsedPayload.success) {
        return createProjectListErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createProjectListRequest(requestId, parsedPayload.data.limit),
        );
        return projectListResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, PROJECT_LIST_OPERATION, protocolError, requestId);
        return createProjectListErrorResponse(requestId, protocolError);
      }
    },
  );

  ipcMain.handle(
    PROJECT_OPEN_CHANNEL,
    async (_event, payload: unknown): Promise<ProjectOpenResponse> => {
      const requestId = randomUUID();
      const parsedPayload = projectOpenRequestSchema.shape.payload.safeParse(payload);

      if (!parsedPayload.success) {
        return createProjectOpenErrorResponse(requestId, validationError(requestId));
      }

      try {
        const response = await kernelClient.request(
          createProjectOpenRequest(requestId, parsedPayload.data.projectId),
        );
        return projectOpenResponseSchema.parse(response);
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logKernelFailure(logger, PROJECT_OPEN_OPERATION, protocolError, requestId);
        return createProjectOpenErrorResponse(requestId, protocolError);
      }
    },
  );

  return () => {
    ipcMain.removeHandler(PROJECT_CREATE_CHANNEL);
    ipcMain.removeHandler(PROJECT_LIST_CHANNEL);
    ipcMain.removeHandler(PROJECT_OPEN_CHANNEL);
    ipcMain.removeHandler(SYSTEM_GET_HEALTH_CHANNEL);
  };
}

function mapProtocolError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof KernelClientError && error.code === 'KERNEL_TIMEOUT') {
    return {
      code: 'KERNEL_TIMEOUT',
      message: 'Production Kernel did not respond in time.',
      retryable: true,
      traceId,
    };
  }

  if (error instanceof KernelClientError) {
    return {
      code: 'KERNEL_UNAVAILABLE',
      message: 'Production Kernel is unavailable.',
      retryable: true,
      traceId,
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: 'The desktop request failed.',
    retryable: false,
    traceId,
  };
}

function validationError(traceId: string): ProtocolError {
  return {
    code: 'VALIDATION_ERROR',
    message: 'The request is invalid.',
    retryable: false,
    traceId,
  };
}

function logKernelFailure(
  logger: Logger,
  operation: string,
  error: ProtocolError,
  requestId: string,
): void {
  logger.error('desktop.kernel-request-failed', {
    code: error.code,
    operation,
    requestId,
  });
}
