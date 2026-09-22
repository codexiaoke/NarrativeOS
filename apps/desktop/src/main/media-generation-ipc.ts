import { randomUUID } from 'node:crypto';

import { ipcMain } from 'electron';
import { ProjectAgentToolError } from './project-agent-query-service';
import { createProjectMediaService } from './project-media-service';
import { validateComfyUiWorkflow } from './workflow-validation';
import {
  MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL,
  MEDIA_GENERATION_GENERATE_CHARACTER_OPERATION,
  mediaGenerationGenerateCharacterRequestSchema,
  mediaGenerationGenerateCharacterResponseSchema,
} from '@narrativeos/contracts';

import {
  MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL,
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  MEDIA_GENERATION_CANCEL_JOB_CHANNEL,
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  MEDIA_GENERATION_RETRY_JOB_CHANNEL,
  MEDIA_GENERATION_RETRY_JOB_OPERATION,
  MEDIA_GENERATION_CREATE_JOB_CHANNEL,
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  MEDIA_GENERATION_GET_WORKSPACE_CHANNEL,
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  MEDIA_GENERATION_SAVE_PRESET_CHANNEL,
  MEDIA_GENERATION_SAVE_PRESET_OPERATION,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL,
  MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_OPERATION,
  MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL,
  MEDIA_GENERATION_SAVE_CONNECTION_OPERATION,
  MEDIA_GENERATION_TEST_CONNECTION_CHANNEL,
  MEDIA_GENERATION_TEST_CONNECTION_OPERATION,
  PROTOCOL_VERSION,
  createMediaGenerationAdoptCandidateRequest,
  createMediaGenerationCancelJobRequest,
  createMediaGenerationRetryJobRequest,
  createMediaGenerationCreateJobRequest,
  createMediaGenerationGetWorkspaceRequest,
  createMediaGenerationMarkConnectionCheckedRequest,
  createMediaGenerationSaveConnectionRequest,
  createMediaGenerationSavePresetRequest,
  createMediaGenerationSavePromptTemplateRequest,
  mediaGenerationAdoptCandidateRequestSchema,
  mediaGenerationAdoptCandidateResponseSchema,
  mediaGenerationCancelJobRequestSchema,
  mediaGenerationCancelJobResponseSchema,
  mediaGenerationRetryJobRequestSchema,
  mediaGenerationRetryJobResponseSchema,
  mediaGenerationCreateJobRequestSchema,
  mediaGenerationCreateJobResponseSchema,
  mediaGenerationGetWorkspaceRequestSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  mediaGenerationSaveConnectionIpcPayloadSchema,
  mediaGenerationSaveConnectionResponseSchema,
  mediaGenerationSavePresetRequestSchema,
  mediaGenerationSavePresetResponseSchema,
  mediaGenerationSavePromptTemplateRequestSchema,
  mediaGenerationSavePromptTemplateResponseSchema,
  mediaGenerationTestConnectionIpcPayloadSchema,
  mediaGenerationTestConnectionResponseSchema,
  type MediaGenerationConnection,
  type ProtocolError,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';

import { ComfyApiProxyManagerError, type ComfyApiProxyManager } from './comfy-api-proxy-manager';
import { ComfyUiConnectorError, type ComfyUiConnector } from './comfyui-connector';
import { CredentialBrokerError, type CredentialBroker } from './credential-broker';
import type { MediaGenerationJobExecutor } from './media-generation-executor';

export interface MediaGenerationIpcDependencies {
  readonly connector: ComfyUiConnector;
  readonly credentialBroker: CredentialBroker;
  readonly jobExecutor?: MediaGenerationJobExecutor;
  readonly proxyManager: ComfyApiProxyManager;
}

export function registerMediaGenerationIpc(
  kernelClient: KernelClient,
  logger: Logger,
  dependencies?: MediaGenerationIpcDependencies,
): () => void {
  ipcMain.handle(MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationGenerateCharacterRequestSchema.shape.payload.safeParse(payload);
    const respond = (error: ProtocolError) =>
      mediaGenerationGenerateCharacterResponseSchema.parse(
        failure(MEDIA_GENERATION_GENERATE_CHARACTER_OPERATION, requestId, error),
      );
    if (!parsed.success) return respond(validationError(requestId));
    if (!dependencies?.jobExecutor) return respond(unavailableError(requestId));
    try {
      const service = createProjectMediaService(
        kernelClient,
        parsed.data.projectId,
        dependencies.jobExecutor,
        (input) => validateComfyUiWorkflow(kernelClient, input, dependencies),
      );
      const result = await service.generateCharacterImage(
        {
          character: parsed.data.character,
          role: parsed.data.role,
          regenerate: parsed.data.regenerate,
        },
        parsed.data.requestKey,
      );
      return mediaGenerationGenerateCharacterResponseSchema.parse({
        protocolVersion: PROTOCOL_VERSION,
        operation: MEDIA_GENERATION_GENERATE_CHARACTER_OPERATION,
        requestId,
        ok: true,
        result: { jobId: result.job.id },
      });
    } catch (error) {
      return respond(mapMediaGenerationError(error, requestId));
    }
  });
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

  ipcMain.handle(MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationSaveConnectionIpcPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationSaveConnectionResponseSchema.parse(
        failure(MEDIA_GENERATION_SAVE_CONNECTION_OPERATION, requestId, validationError(requestId)),
      );
    }
    if (dependencies === undefined) {
      return mediaGenerationSaveConnectionResponseSchema.parse(
        failure(MEDIA_GENERATION_SAVE_CONNECTION_OPERATION, requestId, unavailableError(requestId)),
      );
    }
    const connectionId = parsed.data.id ?? randomUUID();
    const credentialRef = credentialRefFor(connectionId);
    let savedCredential = false;
    try {
      if (parsed.data.apiToken !== undefined) {
        await dependencies.credentialBroker.save(credentialRef, parsed.data.apiToken);
        savedCredential = true;
      }
      const credentialStatus = await dependencies.credentialBroker.getStatus(credentialRef);
      const connection = {
        baseUrl: parsed.data.baseUrl,
        deploymentMode: parsed.data.deploymentMode,
        expectedUpdatedAt: parsed.data.expectedUpdatedAt,
        id: connectionId,
        isDefault: parsed.data.isDefault,
        name: parsed.data.name,
        proxyUrl: parsed.data.proxyUrl,
      };
      return mediaGenerationSaveConnectionResponseSchema.parse(
        await kernelClient.request(
          createMediaGenerationSaveConnectionRequest(requestId, {
            ...connection,
            credentialRef: credentialStatus.configured ? credentialRef : null,
          }),
        ),
      );
    } catch (error) {
      if (savedCredential && parsed.data.id === undefined) {
        await dependencies.credentialBroker.delete(credentialRef).catch(() => {});
      }
      const protocolError = mapMediaGenerationError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_SAVE_CONNECTION_OPERATION, protocolError, requestId);
      return mediaGenerationSaveConnectionResponseSchema.parse(
        failure(MEDIA_GENERATION_SAVE_CONNECTION_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(MEDIA_GENERATION_TEST_CONNECTION_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationTestConnectionIpcPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationTestConnectionResponseSchema.parse(
        failure(MEDIA_GENERATION_TEST_CONNECTION_OPERATION, requestId, validationError(requestId)),
      );
    }
    if (dependencies === undefined) {
      return mediaGenerationTestConnectionResponseSchema.parse(
        failure(MEDIA_GENERATION_TEST_CONNECTION_OPERATION, requestId, unavailableError(requestId)),
      );
    }
    let connection: MediaGenerationConnection | undefined;
    try {
      connection = await getConnection(
        kernelClient,
        parsed.data.projectId,
        parsed.data.connectionId,
      );
      await dependencies.proxyManager.ensureLocalProxy(connection);
      const apiToken = connection.credentialConfigured
        ? await dependencies.credentialBroker.resolve(credentialRefFor(connection.id))
        : undefined;
      const capabilitySnapshot = await dependencies.connector.inspectConnection(
        connection,
        apiToken,
      );
      const checked = await kernelClient.request(
        createMediaGenerationMarkConnectionCheckedRequest(randomUUID(), {
          capabilitySnapshot,
          connectionId: connection.id,
          status: 'available',
        }),
      );
      if (!checked.ok) throw new Error(checked.error.code);
      return mediaGenerationTestConnectionResponseSchema.parse({
        ok: true,
        operation: MEDIA_GENERATION_TEST_CONNECTION_OPERATION,
        protocolVersion: PROTOCOL_VERSION,
        requestId,
        result: checked.result,
      });
    } catch (error) {
      if (connection !== undefined) {
        await kernelClient
          .request(
            createMediaGenerationMarkConnectionCheckedRequest(randomUUID(), {
              capabilitySnapshot: { checkedAt: new Date().toISOString() },
              connectionId: connection.id,
              status: 'unavailable',
            }),
          )
          .catch(() => {});
      }
      const protocolError = mapMediaGenerationError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_TEST_CONNECTION_OPERATION, protocolError, requestId);
      return mediaGenerationTestConnectionResponseSchema.parse(
        failure(MEDIA_GENERATION_TEST_CONNECTION_OPERATION, requestId, protocolError),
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
      const response = mediaGenerationCreateJobResponseSchema.parse(
        await kernelClient.request(createMediaGenerationCreateJobRequest(requestId, parsed.data)),
      );
      if (response.ok)
        dependencies?.jobExecutor?.execute(response.result.id, response.result.projectId);
      return response;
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
      const response = mediaGenerationCancelJobResponseSchema.parse(
        await kernelClient.request(createMediaGenerationCancelJobRequest(requestId, parsed.data)),
      );
      if (response.ok) await dependencies?.jobExecutor?.cancel(response.result.id);
      return response;
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_CANCEL_JOB_OPERATION, protocolError, requestId);
      return mediaGenerationCancelJobResponseSchema.parse(
        failure(MEDIA_GENERATION_CANCEL_JOB_OPERATION, requestId, protocolError),
      );
    }
  });

  ipcMain.handle(MEDIA_GENERATION_RETRY_JOB_CHANNEL, async (_event, payload: unknown) => {
    const requestId = randomUUID();
    const parsed = mediaGenerationRetryJobRequestSchema.shape.payload.safeParse(payload);
    if (!parsed.success) {
      return mediaGenerationRetryJobResponseSchema.parse(
        failure(MEDIA_GENERATION_RETRY_JOB_OPERATION, requestId, validationError(requestId)),
      );
    }
    try {
      const response = mediaGenerationRetryJobResponseSchema.parse(
        await kernelClient.request(createMediaGenerationRetryJobRequest(requestId, parsed.data)),
      );
      if (response.ok)
        dependencies?.jobExecutor?.execute(response.result.id, response.result.projectId);
      return response;
    } catch (error) {
      const protocolError = mapProtocolError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_RETRY_JOB_OPERATION, protocolError, requestId);
      return mediaGenerationRetryJobResponseSchema.parse(
        failure(MEDIA_GENERATION_RETRY_JOB_OPERATION, requestId, protocolError),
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
      if (parsed.data.targetType === 'character') {
        const result = await createProjectMediaService(
          kernelClient,
          parsed.data.projectId,
          dependencies?.jobExecutor,
          undefined,
        ).adoptCandidate({
          candidateId: parsed.data.candidateId,
          assetName: parsed.data.assetName,
          isPrimary: parsed.data.isPrimary,
        });
        return mediaGenerationAdoptCandidateResponseSchema.parse({
          protocolVersion: PROTOCOL_VERSION,
          operation: MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
          requestId,
          ok: true,
          result: { asset: result.asset, bindingId: result.bindingId },
        });
      }
      return mediaGenerationAdoptCandidateResponseSchema.parse(
        await kernelClient.request(
          createMediaGenerationAdoptCandidateRequest(requestId, parsed.data),
        ),
      );
    } catch (error) {
      const protocolError = mapMediaGenerationError(error, requestId);
      logFailure(logger, MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, protocolError, requestId);
      return mediaGenerationAdoptCandidateResponseSchema.parse(
        failure(MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, requestId, protocolError),
      );
    }
  });

  return () => {
    ipcMain.removeHandler(MEDIA_GENERATION_GENERATE_CHARACTER_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_GET_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_SAVE_CONNECTION_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_TEST_CONNECTION_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_SAVE_PROMPT_TEMPLATE_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_SAVE_PRESET_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_CREATE_JOB_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_CANCEL_JOB_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_RETRY_JOB_CHANNEL);
    ipcMain.removeHandler(MEDIA_GENERATION_ADOPT_CANDIDATE_CHANNEL);
  };
}

async function getConnection(
  kernelClient: KernelClient,
  projectId: string,
  connectionId: string,
): Promise<MediaGenerationConnection> {
  const response = await kernelClient.request(
    createMediaGenerationGetWorkspaceRequest(randomUUID(), projectId),
  );
  const parsed = mediaGenerationGetWorkspaceResponseSchema.parse(response);
  if (!parsed.ok) throw new Error(parsed.error.code);
  const connection = parsed.result.connections.find((candidate) => candidate.id === connectionId);
  if (connection === undefined) throw new Error('NOT_FOUND');
  return connection;
}

function credentialRefFor(connectionId: string): string {
  return `nos.credential.ai-provider.media-generation.${connectionId}`;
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

function unavailableError(traceId: string): ProtocolError {
  return {
    code: 'DEPENDENCY_ERROR',
    message: '生成服务连接器尚未就绪。',
    retryable: true,
    traceId,
  };
}

function mapMediaGenerationError(error: unknown, traceId: string): ProtocolError {
  if (error instanceof ProjectAgentToolError)
    return {
      code: error.code === 'CONFLICT' ? 'CONFLICT' : 'DEPENDENCY_ERROR',
      message:
        error.code === 'CONFLICT'
          ? '人物设定已经更新，请先复核这项图片要求，再按新设定生成。'
          : '当前图片生成条件还未准备好，请在对话中让 AI 检查图片连接和参考素材。',
      retryable: false,
      traceId,
    };
  if (error instanceof ComfyUiConnectorError) {
    if (error.code === 'AUTHENTICATION_REJECTED') {
      return {
        code: 'DEPENDENCY_ERROR',
        details: { reason: 'authentication_rejected' },
        message: '令牌未通过 ComfyUI 代理验证，请检查后重试。',
        retryable: false,
        traceId,
      };
    }
    return {
      code: 'DEPENDENCY_ERROR',
      details: { reason: 'comfyui_unreachable' },
      message: '无法连接 ComfyUI 或其代理，请确认服务已启动、地址正确。',
      retryable: true,
      traceId,
    };
  }
  if (error instanceof CredentialBrokerError) {
    return {
      code: 'DEPENDENCY_ERROR',
      details: { reason: 'credential_unavailable' },
      message: '无法从系统安全存储读取生成服务令牌。',
      retryable: false,
      traceId,
    };
  }
  if (error instanceof ComfyApiProxyManagerError) {
    const notInstalled = error.code === 'PROXY_NOT_INSTALLED';
    return {
      code: 'DEPENDENCY_ERROR',
      details: { reason: error.code.toLowerCase() },
      message: notInstalled
        ? '本机尚未安装 ComfyUI 官方代理，请先安装 comfy-api-proxy。'
        : error.code === 'PROXY_UPSTREAM_MISMATCH'
          ? '这个代理端口连接的是另一台 ComfyUI，请停止旧代理或换一个本机代理端口后重试。'
          : '本机 ComfyUI 代理启动失败，请检查地址和端口是否可用。',
      retryable: true,
      traceId,
    };
  }
  return mapProtocolError(error, traceId);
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
