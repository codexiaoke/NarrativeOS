import { randomUUID } from 'node:crypto';

import { ipcMain } from 'electron';

import {
  MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  MEDIA_GENERATION_CREATE_JOB_CHANNEL,
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
  MEDIA_GENERATION_SAVE_PRESET_OPERATION,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
  PROTOCOL_VERSION,
  createMediaGenerationAdoptCandidateRequest,
  createMediaGenerationCancelJobRequest,
  createMediaGenerationCreateJobRequest,
  createMediaGenerationGetWorkspaceRequest,
  createMediaGenerationSavePresetRequest,
  createMediaGenerationSavePromptTemplateRequest,
  mediaGenerationAdoptCandidateRequestSchema,
  mediaGenerationAdoptCandidateResponseSchema,
  mediaGenerationCancelJobRequestSchema,
  mediaGenerationCancelJobResponseSchema,
  mediaGenerationCreateJobRequestSchema,
  mediaGenerationCreateJobResponseSchema,
  mediaGenerationGetWorkspaceRequestSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  mediaGenerationSavePresetRequestSchema,
  mediaGenerationSavePresetResponseSchema,
  mediaGenerationSavePromptTemplateRequestSchema,
  mediaGenerationSavePromptTemplateResponseSchema,
  type ProtocolError,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';

export function registerMediaGenerationIpc(kernelClient: KernelClient, logger: Logger): () => void {
  ipcMain.handle(MEDIA_GENERATION_GET_WORKSPACE_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationGetWorkspaceRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationGetWorkspaceResponseSchema.parse(
        failure(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      return mediaGenerationGetWorkspaceResponseSchema.parse(
        await kernelClient.request(
          createMediaGenerationGetWorkspaceRequest(requestId, parsed.data.projectId),
        ),
      );
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_GET_WORKSPACE_OPERATION, protocolError, requestId);
      return mediaGenerationGetWorkspaceResponseSchema.parse(
        failure(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(
    MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
    async (_event, payload: unknown) => {
      const requestId = randomUUID();
      const parsed =
        mediaGenerationSavePromptTemplateRequestSchema.shape.payload.safeParse(payload);
      if (!parsed.success) {
        return mediaGenerationSavePromptTemplateResponseSchema.parse(
          failure(
            MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
            requestId,
            validationError(requestId),
          ),
        );
      }
      try {
        return mediaGenerationSavePromptTemplateResponseSchema.parse(
          await kernelClient.request(
            createMediaGenerationSavePromptTemplateRequest(requestId, parsed.data),
          ),
        );
      } catch (error) {
        const protocolError = mapProtocolError(error, requestId);
        logFailure(
          logger,
          MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
          protocolError,
          requestId,
        );
        return mediaGenerationSavePromptTemplateResponseSchema.parse(
          failure(MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION, requestId, protocolError),
        );
      }
    },
  );

  ipcMain.handle(MEDIA_GENERATION_SAVE_PRESET_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationSavePresetRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationSavePresetResponseSchema.parse(
        failure(MEDIA_GENERATION_SAVE_PRESET_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      return mediaGenerationSavePresetResponseSchema.parse(
        await kernelClient.request(createMediaGenerationSavePresetRequest(requestId, parsed.data)),
      );
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_SAVE_PRESET_OPERATION, protocolError, requestId);
      return mediaGenerationSavePresetResponseSchema.parse(
        failure(MEDIA_GENERATION_SAVE_PRESET_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(MEDIA_GENERATION_CREATE_JOB_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationCreateJobRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationCreateJobResponseSchema.parse(
        failure(MEDIA_GENERATION_CREATE_JOB_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      return mediaGenerationCreateJobResponseSchema.parse(
        await kernelClient.request(createMediaGenerationCreateJobRequest(requestId, parsed.data)),
      );
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_CREATE_JOB_OPERATION, protocolError, requestId);
      return mediaGenerationCreateJobResponseSchema.parse(
        failure(MEDIA_GENERATION_CREATE_JOB_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(MEDIA_GENERATION_CANCEL_JOB_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationCancelJobRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationCancelJobResponseSchema.parse(
        failure(MEDIA_GENERATION_CANCEL_JOB_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      return mediaGenerationCancelJobResponseSchema.parse(
        await kernelClient.request(createMediaGenerationCancelJobRequest(requestId, parsed.data)),
      );
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_CANCEL_JOB_OPERATION, protocolError, requestId);
      return mediaGenerationCancelJobResponseSchema.parse(
        failure(MEDIA_GENERATION_CANCEL_JOB_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationAdoptCandidateRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationAdoptCandidateResponseSchema.parse(
        failure(MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      return mediaGenerationAdoptCandidateResponseSchema.parse(
        await kernelClient.request(
          createMediaGenerationAdoptCandidateRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, protocolError, requestId);
      return mediaGenerationAdoptCandidateResponseSchema.parse(
        failure(MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, requestId, protocolError),
      );
    }
  });

  return () => {
    ipcMain.removeHandler(MEDIA_GENERATION_GET_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_SAVE_PRESET_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_CREATE_JOB_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_CANCEL_JOB_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL);
  };
}

function failure(operation: string, requestId: string, error: ProtocolError) {
  return {
    error,
    ok: false as const,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  };
}

function validationError(traceId: string): ProtocolError {
  return {
    code: 'VALIDATION_ERROR',
    message: '媒体生成请求格式无效。',
    retryable: false,
    traceId,
  };
}

function mapProtocolError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof KernelClientError && error.code === 'KERNEL_TIMEOUT') {
    return {
      code: 'KERNEL_TIMEOUT',
      message: '媒体生成服务响应超时。',
      retryable: true,
      traceId,
    };
  }
  return {
    code: 'KERNEL_UNAVAILABLE',
    message: '媒体生成服务暂时不可用。',
    retryable: true,
    traceId,
  };
}

function logFailure(
  logger: Logger,
  operation: string,
  error: ProtocolError,
  requestId: string,
): void {
  logger.error('desktop.media-generation-request-failed', {
    code: error.code,
    operation,
    requestId,
  });
}
