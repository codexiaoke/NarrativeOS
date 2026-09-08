import { validateComfyUiWorkflow } from './workflow-validation';
import { randomUUID } from 'node:crypto';

import { ipcMain } from 'electron';

import {
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL,
  EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
  EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL,
  EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL,
  EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL,
  EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL,
  EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
  EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL,
  EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
  PROTOCOL_VERSION,
  createExecutionAnalyzeComfyUiWorkflowRequest,
  createExecutionGetWorkflowCatalogRequest,
  createExecutionImportWorkflowCandidateRequest,
  createExecutionPublishWorkflowProfileRequest,
  createExecutionReviewWorkflowDependencyRequest,
  executionAnalyzeComfyUiWorkflowRequestSchema,
  executionAnalyzeComfyUiWorkflowResponseSchema,
  executionGetWorkflowCatalogRequestSchema,
  executionGetWorkflowCatalogResponseSchema,
  executionImportWorkflowCandidateRequestSchema,
  executionImportWorkflowCandidateResponseSchema,
  executionPublishWorkflowProfileRequestSchema,
  executionPublishWorkflowProfileResponseSchema,
  executionReviewWorkflowDependencyRequestSchema,
  executionReviewWorkflowDependencyResponseSchema,
  executionValidateComfyUiWorkflowIpcPayloadSchema,
  executionValidateWorkflowCandidateResponseSchema,
  type ProtocolError,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';

import type { MediaGenerationIpcDependencies } from './media-generation-ipc';

export function registerWorkflowCatalogIpc(
  kernelClient: KernelClient,
  logger: Logger,
  dependencies?: MediaGenerationIpcDependencies,
): () => void {
  ipcMain.handle(EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = executionAnalyzeComfyUiWorkflowRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return executionAnalyzeComfyUiWorkflowResponseSchema.parse(
        failure(
          EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
          requestId,
          validationError(requestId),
        ),
      );
    }
    try {
      return executionAnalyzeComfyUiWorkflowResponseSchema.parse(
        await kernelClient.request(
          createExecutionAnalyzeComfyUiWorkflowRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      return executionAnalyzeComfyUiWorkflowResponseSchema.parse(
        failure(
          EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_OPERATION,
          requestId,
          mapProtocolError(error, requestId),
        ),
      );
    }
  });

  ipcMain.handle(EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = executionImportWorkflowCandidateRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return executionImportWorkflowCandidateResponseSchema.parse(
        failure(
          EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
          requestId,
          validationError(requestId),
        ),
      );
    }
    try {
      return executionImportWorkflowCandidateResponseSchema.parse(
        await kernelClient.request(
          createExecutionImportWorkflowCandidateRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      return executionImportWorkflowCandidateResponseSchema.parse(
        failure(
          EXECUTION_IMPORT_WORKFLOW_CANDIDATE_OPERATION,
          requestId,
          mapProtocolError(error, requestId),
        ),
      );
    }
  });

  ipcMain.handle(EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = executionGetWorkflowCatalogRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return executionGetWorkflowCatalogResponseSchema.parse(
        failure(EXECUTION_GET_WORKFLOW_CATALOG_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      return executionGetWorkflowCatalogResponseSchema.parse(
        await kernelClient.request(
          createExecutionGetWorkflowCatalogRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      return executionGetWorkflowCatalogResponseSchema.parse(
        failure(
          EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
          requestId,
          mapProtocolError(error, requestId),
        ),
      );
    }
  });

  ipcMain.handle(EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = executionValidateComfyUiWorkflowIpcPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return executionValidateWorkflowCandidateResponseSchema.parse(
        failure(
          EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
          requestId,
          validationError(requestId),
        ),
      );
    }
    if (dependencies === undefined) {
      return executionValidateWorkflowCandidateResponseSchema.parse(
        failure(
          EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION,
          requestId,
          unavailableError(requestId),
        ),
      );
    }
    try {
      return await validateComfyUiWorkflow(kernelClient, parsed.data, dependencies);
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logger.warn('desktop.comfyui-workflow-validation-failed', {
        code: protocolError.code,
        requestId,
      });
      return executionValidateWorkflowCandidateResponseSchema.parse(
        failure(EXECUTION_VALIDATE_WORKFLOW_CANDIDATE_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = executionReviewWorkflowDependencyRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return executionReviewWorkflowDependencyResponseSchema.parse(
        failure(
          EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
          requestId,
          validationError(requestId),
        ),
      );
    }
    try {
      return executionReviewWorkflowDependencyResponseSchema.parse(
        await kernelClient.request(
          createExecutionReviewWorkflowDependencyRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      return executionReviewWorkflowDependencyResponseSchema.parse(
        failure(
          EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_OPERATION,
          requestId,
          mapProtocolError(error, requestId),
        ),
      );
    }
  });

  ipcMain.handle(EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = executionPublishWorkflowProfileRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return executionPublishWorkflowProfileResponseSchema.parse(
        failure(
          EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
          requestId,
          validationError(requestId),
        ),
      );
    }
    try {
      return executionPublishWorkflowProfileResponseSchema.parse(
        await kernelClient.request(
          createExecutionPublishWorkflowProfileRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      return executionPublishWorkflowProfileResponseSchema.parse(
        failure(
          EXECUTION_PUBLISH_WORKFLOW_PROFILE_OPERATION,
          requestId,
          mapProtocolError(error, requestId),
        ),
      );
    }
  });

  return () => {
    ipcMain.removeHandler(EXECUTION_ANALYZE_COMFY_UI_WORKFLOW_CHANNEL);
    ipcMain.removeHandler(EXECUTION_IMPORT_WORKFLOW_CANDIDATE_CHANNEL);
    ipcMain.removeHandler(EXECUTION_GET_WORKFLOW_CATALOG_CHANNEL);
    ipcMain.removeHandler(EXECUTION_VALIDATE_COMFY_UI_WORKFLOW_CHANNEL);
    ipcMain.removeHandler(EXECUTION_REVIEW_WORKFLOW_DEPENDENCY_CHANNEL);
    ipcMain.removeHandler(EXECUTION_PUBLISH_WORKFLOW_PROFILE_CHANNEL);
  };
}

function failure(operation: string, requestId: string, error: ProtocolError) {
  return { error, ok: false as const, operation, protocolVersion: PROTOCOL_VERSION, requestId };
}

function validationError(traceId: string): ProtocolError {
  return {
    code: 'VALIDATION_ERROR',
    message: '工作流请求格式无效。',
    retryable: false,
    traceId,
  };
}

function unavailableError(traceId: string): ProtocolError {
  return {
    code: 'DEPENDENCY_ERROR',
    message: 'ComfyUI 工作流检查服务尚未就绪。',
    retryable: true,
    traceId,
  };
}

function mapProtocolError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof KernelClientError && error.code === 'KERNEL_TIMEOUT') {
    return {
      code: 'KERNEL_TIMEOUT',
      message: '工作流检查超时，请稍后重试。',
      retryable: true,
      traceId,
    };
  }
  return {
    code: 'DEPENDENCY_ERROR',
    message:
      error instanceof Error && error.message === 'NOT_FOUND'
        ? '没有找到所选生成服务。'
        : '工作流检查暂时失败，请确认 ComfyUI 已启动后重试。',
    retryable: true,
    traceId,
  };
}
