import { bindComfyUiImages } from './comfyui-image-inputs';
import { comfyUiWorkflowInputIssue, type ComfyUiImageBinding } from '@narrativeos/contracts';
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
  createExecutionValidateWorkflowCandidateRequest,
  createMediaGenerationGetWorkspaceRequest,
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
  mediaGenerationGetWorkspaceResponseSchema,
  type MediaGenerationConnection,
  type ProtocolError,
  type WorkflowImportCandidate,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import {
  createInternalArtifactReadWorkflowRequest,
  internalArtifactReadWorkflowResponseSchema,
} from '@narrativeos/contracts/internal';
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
      const connection = await getConnection(
        kernelClient,
        parsed.data.projectId,
        parsed.data.connectionId,
      );
      await dependencies.proxyManager.ensureLocalProxy(connection);
      const token = connection.credentialConfigured
        ? await dependencies.credentialBroker.resolve(credentialRefFor(connection.id))
        : undefined;
      const runtimeSnapshot = await dependencies.connector.inspectWorkflowRuntime(
        connection,
        token,
      );
      const candidate = await getWorkflowCandidate(
        kernelClient,
        parsed.data.projectId,
        parsed.data.candidateId,
      );
      const trialSnapshot = {
        ...runtimeSnapshot,
        ...(await runTrialIfReady({
          apiToken: token,
          candidate,
          connection,
          dependencies,
          kernelClient,
          projectId: parsed.data.projectId,
          runtimeSnapshot,
          referenceImages: parsed.data.referenceImages ?? [],
        })),
      };
      return executionValidateWorkflowCandidateResponseSchema.parse(
        await kernelClient.request(
          createExecutionValidateWorkflowCandidateRequest(requestId, {
            candidateId: parsed.data.candidateId,
            idempotencyKey: randomUUID(),
            projectId: parsed.data.projectId,
            runtimeSnapshot: trialSnapshot,
          }),
        ),
      );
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

async function getWorkflowCandidate(
  kernelClient: KernelClient,
  projectId: string,
  candidateId: string,
): Promise<WorkflowImportCandidate> {
  const response = executionGetWorkflowCatalogResponseSchema.parse(
    await kernelClient.request(
      createExecutionGetWorkflowCatalogRequest(randomUUID(), { limit: 200, projectId }),
    ),
  );
  if (!response.ok) throw new Error(response.error.code);
  const candidate = response.result.candidates.find((item) => item.candidateId === candidateId);
  if (candidate === undefined) throw new Error('NOT_FOUND');
  return candidate;
}

async function runTrialIfReady(input: {
  readonly referenceImages: readonly ComfyUiImageBinding[];
  readonly apiToken: string | undefined;
  readonly candidate: WorkflowImportCandidate;
  readonly connection: MediaGenerationConnection;
  readonly dependencies: MediaGenerationIpcDependencies;
  readonly kernelClient: KernelClient;
  readonly projectId: string;
  readonly runtimeSnapshot: {
    readonly availableModels: readonly string[];
    readonly availableNodeTypes: readonly string[];
  };
}): Promise<{ readonly dryRunError: string | null; readonly dryRunPassed: boolean }> {
  if (!trialDependenciesAvailable(input.candidate, input.runtimeSnapshot)) {
    return { dryRunError: null, dryRunPassed: false };
  }
  let externalJob:
    | {
        cancel(): Promise<unknown>;
        outputs: readonly { nodeId: string }[];
        result(signal?: AbortSignal): Promise<unknown>;
      }
    | undefined;
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), 300_000);
  try {
    const artifact = internalArtifactReadWorkflowResponseSchema.parse(
      await input.kernelClient.request(
        createInternalArtifactReadWorkflowRequest(randomUUID(), {
          artifactId: input.candidate.manifest.apiWorkflowArtifact.artifactId,
          projectId: input.projectId,
        }),
      ),
    );
    if (!artifact.ok) throw new Error(artifact.error.code);
    if (artifact.result.sha256 !== input.candidate.manifest.apiWorkflowArtifact.expectedSha256) {
      throw new Error('WORKFLOW_HASH_MISMATCH');
    }
    const graph = structuredClone(artifact.result.json);
    const values = {
      effectivePositivePrompt: 'A red cup on a white table, natural light',
      effectiveNegativePrompt: 'blurry, watermark',
      parametersSnapshot: { width: 512, height: 512, seed: 1, durationFrames: 9 },
      contextSnapshot: { workflowInputArtifacts: input.referenceImages },
    };
    const issue = comfyUiWorkflowInputIssue(input.candidate.manifest, values);
    if (issue !== null) return { dryRunPassed: false, dryRunError: issue };
    applyTrialInputs(graph, input.candidate.manifest);
    const client = input.dependencies.connector.createClient(
      input.connection.proxyUrl,
      input.apiToken,
    );
    await bindComfyUiImages({
      client,
      kernelClient: input.kernelClient,
      graph,
      projectId: input.projectId,
      values,
    });
    externalJob = await client.submit(client.workflows.fromJson(graph), {
      idempotencyKey: randomUUID(),
    });
    await externalJob.result(abortController.signal);
    const eligibleNodes = new Set(
      input.candidate.manifest.outputSlots
        .filter((slot) => slot.candidateEligible)
        .map((slot) => slot.nodeId),
    );
    if (!externalJob.outputs.some((output) => eligibleNodes.has(output.nodeId))) {
      throw new Error('NO_ELIGIBLE_OUTPUT');
    }
    return { dryRunError: null, dryRunPassed: true };
  } catch (error) {
    await externalJob?.cancel().catch(() => undefined);
    return { dryRunError: trialFailureMessage(error), dryRunPassed: false };
  } finally {
    clearTimeout(timer);
  }
}

function trialDependenciesAvailable(
  candidate: WorkflowImportCandidate,
  runtime: {
    readonly availableModels: readonly string[];
    readonly availableNodeTypes: readonly string[];
  },
): boolean {
  const nodeTypes = new Set(runtime.availableNodeTypes);
  const models = new Set(runtime.availableModels);
  return (
    !candidate.staticFindings.some((finding) => finding.severity === 'blocking') &&
    candidate.graphSummary.nodeTypes.every((nodeType) => nodeTypes.has(nodeType)) &&
    candidate.manifest.dependencies.every(
      (dependency) => dependency.kind !== 'model' || models.has(dependency.packageName),
    )
  );
}

function applyTrialInputs(graph: Record<string, unknown>, manifest: WorkflowManifest): void {
  for (const slot of manifest.inputSlots) {
    const node = graph[slot.nodeId];
    if (!isRecord(node) || !isRecord(node.inputs)) continue;
    const value = trialValue(slot.slotId);
    if (value !== undefined) node.inputs[slot.inputName] = value;
  }
}

function trialValue(slotId: string): number | string | undefined {
  return {
    duration_frames: 9,
    height: 512,
    negative_prompt: 'blurry, deformed, extra objects, text, watermark',
    positive_prompt: 'A red cup on a white table, clear subject, natural light',
    seed: 1,
    width: 512,
  }[slotId];
}

function trialFailureMessage(error: unknown): string {
  if (error instanceof Error && error.message === 'NO_ELIGIBLE_OUTPUT') {
    return '真实试跑已经结束，但没有返回可采用的图片或视频。';
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return '真实试跑超过五分钟，已停止等待；请检查 ComfyUI 队列。';
  }
  return 'ComfyUI 未能完成真实试跑，请在 ComfyUI 中检查缺失模型、节点输入和执行报错。';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function getConnection(
  kernelClient: KernelClient,
  projectId: string,
  connectionId: string,
): Promise<MediaGenerationConnection> {
  const response = mediaGenerationGetWorkspaceResponseSchema.parse(
    await kernelClient.request(createMediaGenerationGetWorkspaceRequest(randomUUID(), projectId)),
  );
  if (!response.ok) throw new Error(response.error.code);
  const connection = response.result.connections.find((item) => item.id === connectionId);
  if (connection === undefined) throw new Error('NOT_FOUND');
  return connection;
}

function credentialRefFor(connectionId: string): string {
  return `nos.credential.ai-provider.media-generation.${connectionId}`;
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
