import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import {
  artifactImportResponseSchema,
  createExecutionGetWorkflowCatalogRequest,
  createMediaGenerationGetWorkspaceRequest,
  executionGetWorkflowCatalogResponseSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  type MediaGenerationJob,
  type MediaGenerationPreset,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import {
  createInternalArtifactImportRequest,
  createInternalArtifactReadWorkflowRequest,
  createInternalMediaGenerationAddCandidateRequest,
  createInternalMediaGenerationStartAttemptRequest,
  createInternalMediaGenerationUpdateAttemptRequest,
  internalArtifactReadWorkflowResponseSchema,
  internalMediaGenerationAddCandidateResponseSchema,
  internalMediaGenerationStartAttemptResponseSchema,
  internalMediaGenerationUpdateAttemptResponseSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import type { KernelClient } from '@narrativeos/kernel-client';

import type { ComfyUiConnector } from './comfyui-connector';
import type { CredentialBroker } from './credential-broker';
import type { ComfyApiProxyManager } from './comfy-api-proxy-manager';

interface CancelableExternalJob {
  cancel(): Promise<unknown>;
  readonly id: string;
}

interface ActiveExecution {
  readonly attemptId: string;
  readonly externalJob: CancelableExternalJob;
  readonly projectId: string;
}

export interface MediaGenerationJobExecutor {
  cancel(jobId: string): Promise<void>;
  execute(jobId: string, projectId: string): void;
}

export class ComfyUiMediaGenerationExecutor implements MediaGenerationJobExecutor {
  readonly #active = new Map<string, ActiveExecution>();
  readonly #canceled = new Set<string>();

  public constructor(
    private readonly options: {
      readonly connector: ComfyUiConnector;
      readonly credentialBroker: CredentialBroker;
      readonly kernelClient: KernelClient;
      readonly logger: Logger;
      readonly proxyManager: ComfyApiProxyManager;
      readonly temporaryRoot: string;
    },
  ) {}

  public execute(jobId: string, projectId: string): void {
    void this.#execute(jobId, projectId).catch((error: unknown) => {
      this.options.logger.error('desktop.media-generation-execution-failed', {
        errorKind: error instanceof Error ? error.name : 'UnknownError',
        jobId,
        projectId,
      });
    });
  }

  public async cancel(jobId: string): Promise<void> {
    this.#canceled.add(jobId);
    const active = this.#active.get(jobId);
    if (active === undefined) return;
    await this.#cancelActive(active);
  }

  async #execute(jobId: string, projectId: string): Promise<void> {
    let attemptId: string | undefined;
    try {
      const attemptResponse = internalMediaGenerationStartAttemptResponseSchema.parse(
        await this.options.kernelClient.request(
          createInternalMediaGenerationStartAttemptRequest(randomUUID(), { jobId, projectId }),
        ),
      );
      if (!attemptResponse.ok) throw new Error(attemptResponse.error.code);
      attemptId = attemptResponse.result.id;
      if (this.#canceled.has(jobId)) {
        await this.#cancelBeforeSubmission(attemptId, projectId);
        return;
      }
      const prepared = await this.#prepare(jobId, projectId);
      if (this.#canceled.has(jobId)) {
        await this.#cancelBeforeSubmission(attemptId, projectId);
        return;
      }
      await this.options.proxyManager.ensureLocalProxy(prepared.connection);
      const token = prepared.connection.credentialConfigured
        ? await this.options.credentialBroker.resolve(credentialRefFor(prepared.connection.id))
        : undefined;
      const client = this.options.connector.createClient(prepared.connection.proxyUrl, token);
      const graph = structuredClone(prepared.graph);
      applyWorkflowInputs(graph, prepared.manifest, prepared.job);
      applyCandidateCount(graph, prepared.job.parametersSnapshot);
      const externalJob = await client.submit(client.workflows.fromJson(graph), {
        idempotencyKey: prepared.job.id,
      });
      const active = { attemptId, externalJob, projectId };
      this.#active.set(jobId, active);
      if (this.#canceled.has(jobId)) {
        await this.#cancelActive(active);
        return;
      }
      await this.#updateAttempt(active, 'running', 0.05);
      await externalJob.result();
      if (this.#canceled.has(jobId)) return;
      await this.#updateAttempt(active, 'collecting', 0.9);
      const eligibleNodeIds = new Set(
        prepared.manifest.outputSlots
          .filter((slot) => slot.candidateEligible)
          .map((slot) => slot.nodeId),
      );
      const outputs = externalJob.outputs.filter((output) => eligibleNodeIds.has(output.nodeId));
      if (outputs.length === 0) throw new Error('NO_ELIGIBLE_OUTPUT');
      const executionRoot = path.join(this.options.temporaryRoot, jobId, attemptId);
      await mkdir(executionRoot, { mode: 0o700, recursive: true });
      try {
        for (const [ordinal, output] of outputs.entries()) {
          const mediaType = supportedMediaType(output.contentType);
          const destination = path.join(
            executionRoot,
            outputFileName(ordinal, output.name, mediaType),
          );
          await output.toFile(destination, { timeoutMs: null });
          const metadata = await lstat(destination);
          const grantId = randomUUID();
          const imported = artifactImportResponseSchema.parse(
            await this.options.kernelClient.request(
              createInternalArtifactImportRequest(randomUUID(), {
                fileGrantId: grantId,
                grant: {
                  byteSize: metadata.size,
                  displayName: path.basename(destination),
                  expiresAt: new Date(Date.now() + 60_000).toISOString(),
                  grantId,
                  modifiedAtMilliseconds: Math.trunc(metadata.mtimeMs),
                  sourcePath: destination,
                },
                idempotencyKey: randomUUID(),
                projectId,
              }),
            ),
          );
          if (!imported.ok) throw new Error(imported.error.code);
          const candidate = internalMediaGenerationAddCandidateResponseSchema.parse(
            await this.options.kernelClient.request(
              createInternalMediaGenerationAddCandidateRequest(randomUUID(), {
                artifactId: imported.result.artifactId,
                height: null,
                jobId,
                mediaKind: mediaType === 'video/mp4' ? 'video' : 'image',
                mediaType,
                ordinal,
                projectId,
                sha256: imported.result.sha256,
                width: null,
              }),
            ),
          );
          if (!candidate.ok) throw new Error(candidate.error.code);
        }
      } finally {
        await rm(executionRoot, { force: true, recursive: true });
      }
      await this.#updateAttempt(active, 'completed', 1);
    } catch (error) {
      if (attemptId !== undefined && !this.#canceled.has(jobId)) {
        const response = internalMediaGenerationUpdateAttemptResponseSchema.safeParse(
          await this.options.kernelClient.request(
            createInternalMediaGenerationUpdateAttemptRequest(randomUUID(), {
              attemptId,
              errorCode: executionErrorCode(error),
              errorMessage: executionErrorMessage(error),
              progress: 0,
              projectId,
              status: 'failed',
            }),
          ),
        );
        if (!response.success || !response.data.ok) {
          this.options.logger.warn('desktop.media-generation-failure-state-not-saved', {
            jobId,
            projectId,
          });
        }
      }
      throw error;
    } finally {
      this.#active.delete(jobId);
      this.#canceled.delete(jobId);
    }
  }

  async #prepare(jobId: string, projectId: string) {
    const workspace = mediaGenerationGetWorkspaceResponseSchema.parse(
      await this.options.kernelClient.request(
        createMediaGenerationGetWorkspaceRequest(randomUUID(), projectId),
      ),
    );
    if (!workspace.ok) throw new Error(workspace.error.code);
    const job = workspace.result.jobs.find((item) => item.id === jobId);
    if (job === undefined) throw new Error('JOB_NOT_FOUND');
    const preset = workspace.result.presets.find(
      (item) => item.current.versionId === job.presetVersionId,
    );
    if (preset === undefined) throw new Error('PRESET_NOT_FOUND');
    const connection =
      workspace.result.connections.find((item) => item.id === preset.current.connectionId) ??
      workspace.result.connections.find((item) => item.isDefault);
    if (connection === undefined) throw new Error('CONNECTION_NOT_FOUND');
    const catalog = executionGetWorkflowCatalogResponseSchema.parse(
      await this.options.kernelClient.request(
        createExecutionGetWorkflowCatalogRequest(randomUUID(), { limit: 200, projectId }),
      ),
    );
    if (!catalog.ok) throw new Error(catalog.error.code);
    const profile = catalog.result.profiles.find(
      (item) =>
        item.profileVersionId === job.workflowProfileVersionId && item.status === 'published',
    );
    if (profile === undefined) throw new Error('WORKFLOW_NOT_PUBLISHED');
    const artifact = internalArtifactReadWorkflowResponseSchema.parse(
      await this.options.kernelClient.request(
        createInternalArtifactReadWorkflowRequest(randomUUID(), {
          artifactId: profile.manifest.apiWorkflowArtifact.artifactId,
          projectId,
        }),
      ),
    );
    if (!artifact.ok) throw new Error(artifact.error.code);
    if (artifact.result.sha256 !== profile.manifest.apiWorkflowArtifact.expectedSha256) {
      throw new Error('WORKFLOW_HASH_MISMATCH');
    }
    return {
      connection,
      graph: artifact.result.json,
      job,
      manifest: profile.manifest,
      preset,
    } satisfies {
      readonly connection: (typeof workspace.result.connections)[number];
      readonly graph: Record<string, unknown>;
      readonly job: MediaGenerationJob;
      readonly manifest: WorkflowManifest;
      readonly preset: MediaGenerationPreset;
    };
  }

  async #updateAttempt(
    active: ActiveExecution,
    status: 'canceled' | 'canceling' | 'collecting' | 'completed' | 'running',
    progress: number,
  ): Promise<void> {
    await this.#updateAttemptById(
      active.attemptId,
      active.projectId,
      status,
      progress,
      active.externalJob.id,
    );
  }

  async #updateAttemptById(
    attemptId: string,
    projectId: string,
    status: 'canceled' | 'canceling' | 'collecting' | 'completed' | 'running',
    progress: number,
    externalJobId?: string,
  ): Promise<void> {
    const response = internalMediaGenerationUpdateAttemptResponseSchema.parse(
      await this.options.kernelClient.request(
        createInternalMediaGenerationUpdateAttemptRequest(randomUUID(), {
          attemptId,
          ...(externalJobId === undefined ? {} : { externalJobId }),
          externalMetadata: { provider: 'comfyui' },
          progress,
          projectId,
          status,
        }),
      ),
    );
    if (!response.ok) throw new Error(response.error.code);
  }

  async #cancelBeforeSubmission(attemptId: string, projectId: string): Promise<void> {
    await this.#updateAttemptById(attemptId, projectId, 'canceling', 0);
    await this.#updateAttemptById(attemptId, projectId, 'canceled', 0);
  }

  async #cancelActive(active: ActiveExecution): Promise<void> {
    await this.#updateAttempt(active, 'canceling', 0);
    await active.externalJob.cancel();
    await this.#updateAttempt(active, 'canceled', 0);
  }
}

function applyWorkflowInputs(
  graph: Record<string, unknown>,
  manifest: WorkflowManifest,
  job: MediaGenerationJob,
): void {
  for (const slot of manifest.inputSlots) {
    const node = graph[slot.nodeId];
    if (!isRecord(node) || !isRecord(node.inputs)) {
      throw new Error('WORKFLOW_INPUT_MISSING');
    }
    const value = valueForSlot(slot.slotId, job);
    if (value !== undefined) node.inputs[slot.inputName] = value;
    else if (slot.required) throw new Error('REQUIRED_INPUT_MISSING');
  }
}

function valueForSlot(slotId: string, job: MediaGenerationJob): unknown {
  if (slotId === 'positive_prompt') return job.effectivePositivePrompt;
  if (slotId === 'negative_prompt') return job.effectiveNegativePrompt;
  const parameterName = {
    duration_frames: 'durationFrames',
    height: 'height',
    seed: 'seed',
    width: 'width',
  }[slotId];
  return parameterName === undefined ? undefined : job.parametersSnapshot[parameterName];
}

function applyCandidateCount(graph: Record<string, unknown>, parameters: Record<string, unknown>) {
  const raw = parameters.candidateCount;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return;
  const count = Math.max(1, Math.min(8, raw));
  for (const node of Object.values(graph)) {
    if (isRecord(node) && isRecord(node.inputs) && 'batch_size' in node.inputs) {
      node.inputs.batch_size = count;
    }
  }
}

function supportedMediaType(value: string) {
  if (['image/gif', 'image/jpeg', 'image/png', 'image/webp', 'video/mp4'].includes(value)) {
    return value as 'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4';
  }
  throw new Error('UNSUPPORTED_OUTPUT_TYPE');
}

function outputFileName(ordinal: number, originalName: string, mediaType: string): string {
  const extension = {
    'image/gif': '.gif',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
  }[mediaType];
  const stem = path
    .basename(originalName, path.extname(originalName))
    .replace(/[^\p{L}\p{N}._-]+/gu, '-');
  return `${String(ordinal + 1).padStart(2, '0')}-${stem.slice(0, 120) || '候选'}${extension ?? ''}`;
}

function credentialRefFor(connectionId: string): string {
  return `nos.credential.ai-provider.media-generation.${connectionId}`;
}

function executionErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'GENERATION_FAILED';
  return /^[A-Z][A-Z0-9_]{1,119}$/u.test(error.message) ? error.message : error.name.slice(0, 120);
}

function executionErrorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'WORKFLOW_NOT_PUBLISHED') return '所选工作流尚未完成真实试跑并发布。';
  if (code === 'CONNECTION_NOT_FOUND') return '没有找到可用的 ComfyUI 连接。';
  if (code === 'NO_ELIGIBLE_OUTPUT') return 'ComfyUI 已完成，但工作流没有返回可采用的输出。';
  if (code === 'REQUIRED_INPUT_MISSING') return '工作流仍有必填输入没有映射。';
  return 'ComfyUI 生成失败，请在任务详情中检查工作流、模型和节点。';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
