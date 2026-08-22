import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';

import {
  SYSTEM_GET_HEALTH_CHANNEL,
  createSystemHealthErrorResponse,
  createSystemHealthRequest,
  systemHealthResponseSchema,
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
      const protocolError = mapProtocolError(error);
      logger.error('desktop.kernel-request-failed', {
        code: protocolError.code,
        requestId,
      });
      return createSystemHealthErrorResponse(requestId, protocolError);
    }
  });

  return () => ipcMain.removeHandler(SYSTEM_GET_HEALTH_CHANNEL);
}

function mapProtocolError(error: unknown): ProtocolError {
  if (error instanceof KernelClientError && error.code === 'KERNEL_TIMEOUT') {
    return {
      code: 'KERNEL_TIMEOUT',
      message: 'Production Kernel did not respond in time.',
    };
  }

  if (error instanceof KernelClientError) {
    return {
      code: 'KERNEL_UNAVAILABLE',
      message: 'Production Kernel is unavailable.',
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: 'The system health request failed.',
  };
}
