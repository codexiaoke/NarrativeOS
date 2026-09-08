import { randomUUID } from 'node:crypto';
import {
  comfyUiWorkflowInputIssue,
  createExecutionGetWorkflowCatalogRequest,
  createExecutionValidateWorkflowCandidateRequest,
  createMediaGenerationGetWorkspaceRequest,
  executionGetWorkflowCatalogResponseSchema,
  executionValidateWorkflowCandidateResponseSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  type ComfyUiImageBinding,
  type MediaGenerationConnection,
  type WorkflowImportCandidate,
  type WorkflowManifest,
  type executionValidateComfyUiWorkflowIpcPayloadSchema,
} from '@narrativeos/contracts';
import {
  createInternalArtifactReadWorkflowRequest,
  internalArtifactReadWorkflowResponseSchema,
} from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { z } from 'zod';
import type { MediaGenerationIpcDependencies } from './media-generation-ipc';
import { bindComfyUiImages } from './comfyui-image-inputs';

export type ComfyUiWorkflowValidationInput = z.infer<
  typeof executionValidateComfyUiWorkflowIpcPayloadSchema
>;
export type ComfyUiWorkflowValidator = (
  input: ComfyUiWorkflowValidationInput,
) => Promise<z.infer<typeof executionValidateWorkflowCandidateResponseSchema>>;

export async function validateComfyUiWorkflow(
  kernelClient: KernelClient,
  input: ComfyUiWorkflowValidationInput,
  dependencies: MediaGenerationIpcDependencies,
) {
  const requestId = randomUUID();
  const connection = await getConnection(kernelClient, input.projectId, input.connectionId);
  await dependencies.proxyManager.ensureLocalProxy(connection);
  const token = connection.credentialConfigured
    ? await dependencies.credentialBroker.resolve(credentialRefFor(connection.id))
    : undefined;
  const runtimeSnapshot = await dependencies.connector.inspectWorkflowRuntime(connection, token);
  const candidate = await getWorkflowCandidate(kernelClient, input.projectId, input.candidateId);
  const trialSnapshot = {
    ...runtimeSnapshot,
    ...(await runTrialIfReady({
      apiToken: token,
      candidate,
      connection,
      dependencies,
      kernelClient,
      projectId: input.projectId,
      runtimeSnapshot,
      referenceImages: input.referenceImages ?? [],
    })),
  };
  return executionValidateWorkflowCandidateResponseSchema.parse(
    await kernelClient.request(
      createExecutionValidateWorkflowCandidateRequest(requestId, {
        candidateId: input.candidateId,
        idempotencyKey: randomUUID(),
        projectId: input.projectId,
        runtimeSnapshot: trialSnapshot,
      }),
    ),
  );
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
