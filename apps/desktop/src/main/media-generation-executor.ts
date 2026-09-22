import {
  PROTOCOL_VERSION,
  directorGetWorkspaceRequestSchema,
  directorGetWorkspaceResponseSchema,
} from '@narrativeos/contracts';
import { bindComfyUiImages } from './comfyui-image-inputs';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import type { Job } from '@comfyorg/sdk';
import {
  artifactImportResponseSchema,
  applyComfyUiWorkflowInputs,
  comfyUiWorkflowInputIssue,
  characterReferenceInputIssue,
  createExecutionGetWorkflowCatalogRequest,
  createMediaGenerationGetWorkspaceRequest,
  createProjectListRequest,
  executionGetWorkflowCatalogResponseSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  projectListResponseSchema,
  resolveComfyUiApiGraph,
  type MediaGenerationJob,
  type MediaGenerationJobStatus,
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

type ExternalJob = Pick<Job, 'cancel' | 'id' | 'outputs' | 'result' | 'status'>;

interface ActiveExecution {
  collecting?: boolean;
  phase?: 'queued' | 'running';
  downloadController?: AbortController;
  readonly imageBindings?: Awaited<ReturnType<typeof bindComfyUiImages>>;
  readonly attemptId: string;
  readonly externalJob: ExternalJob;
  readonly projectId: string;
}

export interface MediaGenerationJobExecutor {
  cancel(jobId: string): Promise<void>;
  execute(jobId: string, projectId: string): void;
  recover(): Promise<void>;
}

export class ComfyUiMediaGenerationExecutor implements MediaGenerationJobExecutor {
  readonly #active = new Map<string, ActiveExecution>();
  readonly #canceled = new Set<string>();
  readonly #starting = new Set<string>();
  #executionTail: Promise<void> = Promise.resolve();
  #collections = 0;
  readonly #collectionWaiters: Array<() => void> = [];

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
    if (this.#starting.has(jobId) || this.#active.has(jobId)) return;
    this.#starting.add(jobId);
    void this.#enqueue((release) => this.#execute(jobId, projectId, release))
      .catch((error: unknown) => {
        this.options.logger.error('desktop.media-generation-execution-failed', {
          errorKind: error instanceof Error ? error.name : 'UnknownError',
          jobId,
          projectId,
        });
      })
      .finally(() => this.#starting.delete(jobId));
  }

  public async recover(): Promise<void> {
    const projects = projectListResponseSchema.parse(
      await this.options.kernelClient.request(createProjectListRequest(randomUUID(), 100)),
    );
    if (!projects.ok) throw new Error(projects.error.code);
    for (const project of projects.result.items) {
      const workspace = mediaGenerationGetWorkspaceResponseSchema.parse(
        await this.options.kernelClient.request(
          createMediaGenerationGetWorkspaceRequest(randomUUID(), project.projectId),
        ),
      );
      if (!workspace.ok) {
        this.options.logger.warn('desktop.media-generation-recovery-project-skipped', {
          projectId: project.projectId,
        });
        continue;
      }
      for (const job of workspace.result.jobs.filter(
        (candidate) => !isTerminal(candidate.status),
      )) {
        this.#scheduleRecovery(job);
      }
    }
  }

  public async cancel(jobId: string): Promise<void> {
    this.#canceled.add(jobId);
    const active = this.#active.get(jobId);
    if (active === undefined) return;
    await this.#cancelActive(active);
  }

  async #execute(jobId: string, projectId: string, release: () => void): Promise<void> {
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
      const graph = prepareGraph(prepared.graph, prepared.manifest, prepared.job);
      await this.options.proxyManager.ensureLocalProxy(prepared.connection);
      const token = prepared.connection.credentialConfigured
        ? await this.options.credentialBroker.resolve(credentialRefFor(prepared.connection.id))
        : undefined;
      const client = this.options.connector.createClient(prepared.connection.proxyUrl, token);
      const imageBindings = await bindComfyUiImages({
        client,
        kernelClient: this.options.kernelClient,
        graph,
        projectId,
        values: prepared.job,
      });
      if (this.#canceled.has(jobId)) {
        await this.#cancelBeforeSubmission(attemptId, projectId);
        return;
      }
      await this.#assertCurrentDirectorConfirmation(prepared.job, prepared.preset);
      const externalJob = await client.submit(client.workflows.fromJson(graph), {
        idempotencyKey: `${prepared.job.id}:${attemptId}`,
      });
      const active = { attemptId, externalJob, projectId, imageBindings };
      this.#active.set(jobId, active);
      if (this.#canceled.has(jobId)) {
        await this.#cancelActive(active);
        return;
      }
      await this.#syncInferenceStatus(active);
      await this.#finishExecution(jobId, active, prepared.manifest, release);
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

  #scheduleRecovery(job: MediaGenerationJob): void {
    if (this.#starting.has(job.id) || this.#active.has(job.id)) return;
    this.#starting.add(job.id);
    void this.#enqueue((release) => this.#recoverJob(job, release))
      .catch((error: unknown) => {
        this.options.logger.warn('desktop.media-generation-recovery-deferred', {
          errorKind: error instanceof Error ? error.name : 'UnknownError',
          jobId: job.id,
          projectId: job.projectId,
        });
      })
      .finally(() => this.#starting.delete(job.id));
  }

  async #recoverJob(job: MediaGenerationJob, release: () => void): Promise<void> {
    const latestAttempt = job.attempts.at(-1);
    if (latestAttempt === undefined) {
      await this.#execute(job.id, job.projectId, release);
      return;
    }
    let phase: 'collect' | 'connect' | 'external' = 'connect';
    try {
      const prepared = await this.#prepare(job.id, job.projectId);
      const graph =
        latestAttempt.externalJobId === null
          ? prepareGraph(prepared.graph, prepared.manifest, job)
          : undefined;
      await this.options.proxyManager.ensureLocalProxy(prepared.connection);
      const token = prepared.connection.credentialConfigured
        ? await this.options.credentialBroker.resolve(credentialRefFor(prepared.connection.id))
        : undefined;
      const client = this.options.connector.createClient(prepared.connection.proxyUrl, token);
      const imageBindings =
        graph === undefined
          ? undefined
          : await bindComfyUiImages({
              client,
              kernelClient: this.options.kernelClient,
              graph,
              projectId: job.projectId,
              values: job,
            });
      if (latestAttempt.externalJobId === null)
        await this.#assertCurrentDirectorConfirmation(job, prepared.preset);
      const externalJob =
        latestAttempt.externalJobId === null
          ? await client.submit(client.workflows.fromJson(graph!), {
              idempotencyKey: `${job.id}:${latestAttempt.id}`,
            })
          : await client.jobs.get(latestAttempt.externalJobId);
      const active = {
        attemptId: latestAttempt.id,
        ...(imageBindings === undefined ? {} : { imageBindings }),
        externalJob,
        projectId: job.projectId,
      };
      this.#active.set(job.id, active);
      phase = 'external';
      if (job.status === 'canceling') {
        await this.#cancelActive(active);
        return;
      }
      if (externalJob.status === 'canceled') {
        await this.#updateAttempt(active, 'canceled', latestAttempt.progress);
        return;
      }
      if (['expired', 'failed'].includes(externalJob.status)) {
        await this.#updateAttemptFailure(
          latestAttempt.id,
          job.projectId,
          'COMFYUI_JOB_FAILED',
          'ComfyUI 中的生成任务已经失败，请检查工作流、模型和节点后重试。',
          externalJob.id,
        );
        return;
      }
      if (job.status !== 'collecting') {
        if (job.status === 'submitted' && externalJob.status === 'queued') {
          await this.#updateAttemptById(
            latestAttempt.id,
            job.projectId,
            'queued',
            latestAttempt.progress,
            externalJob.id,
            undefined,
            undefined,
            active.imageBindings,
          );
        }
        await this.#syncInferenceStatus(active);
      }
      phase = 'collect';
      await this.#finishExecution(
        job.id,
        active,
        prepared.manifest,
        release,
        job.status === 'collecting',
        new Set(job.candidates.map((candidate) => candidate.ordinal)),
      );
    } catch (error) {
      if (this.#canceled.has(job.id)) return;
      const reconnectStatus = ['reconnect_required', 'running', 'submitted', 'unknown'].includes(
        job.status,
      )
        ? 'reconnect_required'
        : 'unknown';
      if (
        phase === 'connect' &&
        !['WORKFLOW_INPUT_UNSUPPORTED', 'DIRECTOR_CONFIRMATION_CHANGED'].includes(
          executionErrorCode(error),
        )
      ) {
        await this.#updateAttemptStateSafely(
          latestAttempt.id,
          job.projectId,
          reconnectStatus,
          latestAttempt.progress,
          executionErrorCode(error),
          '暂时无法连接 ComfyUI，任务已保留；恢复连接后可以继续对账。',
          latestAttempt.externalJobId,
        );
      } else {
        await this.#updateAttemptStateSafely(
          latestAttempt.id,
          job.projectId,
          'failed',
          latestAttempt.progress,
          executionErrorCode(error),
          executionErrorMessage(error),
          latestAttempt.externalJobId,
        );
      }
      throw error;
    } finally {
      this.#active.delete(job.id);
      this.#canceled.delete(job.id);
    }
  }

  #enqueue(run: (release: () => void) => Promise<void>): Promise<void> {
    const previous = this.#executionTail;
    let release!: () => void;
    this.#executionTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Hold the GPU lane only through inference, never through local downloads/imports.
    return previous
      .catch(() => undefined)
      .then(() => run(release))
      .finally(release);
  }

  async #acquireCollection(): Promise<() => void> {
    if (this.#collections >= 2)
      await new Promise<void>((resolve) => this.#collectionWaiters.push(resolve));
    else this.#collections += 1;
    return () => {
      const next = this.#collectionWaiters.shift();
      if (next) next();
      else this.#collections -= 1;
    };
  }

  async #syncInferenceStatus(active: ActiveExecution, finished = false): Promise<void> {
    const phase = !finished && active.externalJob.status === 'queued' ? 'queued' : 'running';
    if (active.phase === phase || active.phase === 'running') return;
    await this.#updateAttempt(active, phase, 0);
    active.phase = phase;
  }

  async #finishExecution(
    jobId: string,
    active: ActiveExecution,
    manifest: WorkflowManifest,
    releaseInference: () => void,
    alreadyCollecting = false,
    existingOrdinals: ReadonlySet<number> = new Set(),
  ): Promise<void> {
    let statusWrite: Promise<void> | undefined;
    const timer = setInterval(() => {
      if (alreadyCollecting || statusWrite || this.#canceled.has(jobId)) return;
      // result() refreshes the SDK handle itself; this timer reads that state without extra network polling.
      statusWrite = this.#syncInferenceStatus(active)
        .catch(() => undefined)
        .finally(() => {
          statusWrite = undefined;
        });
    }, 1_000);
    timer.unref();
    try {
      await active.externalJob.result();
    } finally {
      clearInterval(timer);
      await statusWrite;
    }
    if (!this.#canceled.has(jobId) && !alreadyCollecting)
      await this.#syncInferenceStatus(active, true);
    active.collecting = true;
    releaseInference();
    if (this.#canceled.has(jobId)) return;
    if (!alreadyCollecting) await this.#updateAttempt(active, 'collecting', 0.9);
    const eligibleNodeIds = new Set(
      manifest.outputSlots.filter((slot) => slot.candidateEligible).map((slot) => slot.nodeId),
    );
    const outputs = active.externalJob.outputs.filter((output) =>
      eligibleNodeIds.has(output.nodeId),
    );
    if (outputs.length === 0) throw new Error('NO_ELIGIBLE_OUTPUT');
    const executionRoot = path.join(this.options.temporaryRoot, jobId, active.attemptId);
    const releaseCollection = await this.#acquireCollection();
    active.downloadController = new AbortController();
    try {
      if (this.#canceled.has(jobId)) return;
      await mkdir(executionRoot, { mode: 0o700, recursive: true });
      for (const [ordinal, output] of outputs.entries()) {
        if (existingOrdinals.has(ordinal)) continue;
        const mediaType = supportedMediaType(output.contentType);
        const destination = path.join(
          executionRoot,
          outputFileName(ordinal, output.name, mediaType),
        );
        if (this.#canceled.has(jobId)) return;
        const downloadStartedAt = Date.now();
        await output.toFile(destination, {
          timeoutMs: null,
          signal: active.downloadController.signal,
        });
        this.options.logger.info('desktop.media-generation-output-downloaded', {
          jobId,
          ordinal,
          elapsedMilliseconds: Date.now() - downloadStartedAt,
        });
        if (this.#canceled.has(jobId)) return;
        const metadata = await lstat(destination);
        const grantId = randomUUID();
        const importStartedAt = Date.now();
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
              projectId: active.projectId,
            }),
          ),
        );
        if (!imported.ok) throw new Error(imported.error.code);
        this.options.logger.info('desktop.media-generation-output-imported', {
          jobId,
          ordinal,
          elapsedMilliseconds: Date.now() - importStartedAt,
        });
        if (this.#canceled.has(jobId)) return;
        const candidate = internalMediaGenerationAddCandidateResponseSchema.parse(
          await this.options.kernelClient.request(
            createInternalMediaGenerationAddCandidateRequest(randomUUID(), {
              artifactId: imported.result.artifactId,
              height: null,
              jobId,
              mediaKind: mediaType === 'video/mp4' ? 'video' : 'image',
              mediaType,
              ordinal,
              projectId: active.projectId,
              sha256: imported.result.sha256,
              width: null,
            }),
          ),
        );
        if (!candidate.ok) throw new Error(candidate.error.code);
      }
    } finally {
      try {
        await rm(executionRoot, { force: true, recursive: true });
      } finally {
        releaseCollection();
      }
    }
    if (!this.#canceled.has(jobId)) await this.#updateAttempt(active, 'completed', 1);
  }

  async #assertCurrentDirectorConfirmation(job: MediaGenerationJob, preset: MediaGenerationPreset) {
    if (preset.mediaKind !== 'video' && !job.contextSnapshot.directorConfirmation) return;
    const reference = job.contextSnapshot.directorConfirmation as
      { shotId?: string; id?: string; schemeHash?: string } | undefined;
    if (!reference?.shotId) throw new Error('DIRECTOR_CONFIRMATION_CHANGED');
    const response = directorGetWorkspaceResponseSchema.parse(
      await this.options.kernelClient.request(
        directorGetWorkspaceRequestSchema.parse({
          operation: 'director.getWorkspace',
          protocolVersion: PROTOCOL_VERSION,
          requestId: randomUUID(),
          payload: { projectId: job.projectId },
        }),
      ),
    );
    if (!response.ok) throw new Error(response.error.message);
    const shot = response.result.scenes
      .flatMap((s) => s.shots)
      .find((s) => s.plan.shotId === reference.shotId && s.schemeHash === reference.schemeHash);
    if (
      !shot?.confirmationValid ||
      shot.confirmation?.id !== reference.id ||
      shot.videoPrompt?.positive !== job.effectivePositivePrompt ||
      shot.videoPrompt?.negative !== job.effectiveNegativePrompt
    )
      throw new Error('DIRECTOR_CONFIRMATION_CHANGED');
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
    status: 'canceled' | 'canceling' | 'collecting' | 'completed' | 'queued' | 'running',
    progress: number,
  ): Promise<void> {
    await this.#updateAttemptById(
      active.attemptId,
      active.projectId,
      status,
      progress,
      active.externalJob.id,
      undefined,
      undefined,
      active.imageBindings,
    );
  }

  async #updateAttemptById(
    attemptId: string,
    projectId: string,
    status: MediaGenerationJobStatus,
    progress: number,
    externalJobId?: string,
    errorCode?: string,
    errorMessage?: string,
    imageBindings?: Awaited<ReturnType<typeof bindComfyUiImages>>,
  ): Promise<void> {
    const response = internalMediaGenerationUpdateAttemptResponseSchema.parse(
      await this.options.kernelClient.request(
        createInternalMediaGenerationUpdateAttemptRequest(randomUUID(), {
          attemptId,
          ...(errorCode === undefined ? {} : { errorCode }),
          ...(errorMessage === undefined ? {} : { errorMessage }),
          ...(externalJobId === undefined ? {} : { externalJobId }),
          externalMetadata: {
            provider: 'comfyui',
            ...(imageBindings === undefined ? {} : { imageBindings }),
          },
          progress,
          projectId,
          status,
        }),
      ),
    );
    if (!response.ok) throw new Error(response.error.code);
  }

  async #updateAttemptFailure(
    attemptId: string,
    projectId: string,
    errorCode: string,
    errorMessage: string,
    externalJobId?: string,
  ): Promise<void> {
    await this.#updateAttemptById(
      attemptId,
      projectId,
      'failed',
      0,
      externalJobId,
      errorCode,
      errorMessage,
    );
  }

  async #updateAttemptStateSafely(
    attemptId: string,
    projectId: string,
    status: MediaGenerationJobStatus,
    progress: number,
    errorCode: string,
    errorMessage: string,
    externalJobId: string | null,
  ): Promise<void> {
    const response = internalMediaGenerationUpdateAttemptResponseSchema.safeParse(
      await this.options.kernelClient.request(
        createInternalMediaGenerationUpdateAttemptRequest(randomUUID(), {
          attemptId,
          errorCode,
          errorMessage,
          ...(externalJobId === null ? {} : { externalJobId }),
          externalMetadata: { provider: 'comfyui', recoveredAfterRestart: true },
          progress,
          projectId,
          status,
        }),
      ),
    );
    if (!response.success || !response.data.ok) {
      this.options.logger.warn('desktop.media-generation-recovery-state-not-saved', {
        projectId,
        status,
      });
    }
  }

  async #cancelBeforeSubmission(attemptId: string, projectId: string): Promise<void> {
    await this.#updateAttemptById(attemptId, projectId, 'canceling', 0);
    await this.#updateAttemptById(attemptId, projectId, 'canceled', 0);
  }

  async #cancelActive(active: ActiveExecution): Promise<void> {
    await this.#updateAttempt(active, 'canceling', 0);
    active.downloadController?.abort();
    // A finished cloud job must not interrupt the next job now using the GPU.
    if (!active.collecting) await active.externalJob.cancel();
    await this.#updateAttempt(active, 'canceled', 0);
  }
}

function prepareGraph(
  source: Record<string, unknown>,
  manifest: WorkflowManifest,
  job: MediaGenerationJob,
): Record<string, unknown> {
  if (
    comfyUiWorkflowInputIssue(manifest, job) !== null ||
    characterReferenceInputIssue(manifest, job) !== null
  ) {
    throw new Error('WORKFLOW_INPUT_UNSUPPORTED');
  }
  const graph = resolveComfyUiApiGraph(structuredClone(source));
  applyComfyUiWorkflowInputs(graph, manifest, job);
  applyCandidateCount(graph, job.parametersSnapshot);
  return graph;
}

function applyCandidateCount(graph: Record<string, unknown>, parameters: Record<string, unknown>) {
  const raw = parameters.candidateCount;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) return;
  const count = Math.max(1, Math.min(8, raw));
  let bound = false;
  for (const node of Object.values(graph)) {
    if (isRecord(node) && isRecord(node.inputs) && 'batch_size' in node.inputs) {
      bound = true;
      node.inputs.batch_size = count;
    }
  }
  if (count > 1 && !bound) throw new Error('CANDIDATE_BATCH_UNSUPPORTED');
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

function isTerminal(status: MediaGenerationJobStatus): boolean {
  return ['canceled', 'completed', 'failed'].includes(status);
}

function executionErrorCode(error: unknown): string {
  if (!(error instanceof Error)) return 'GENERATION_FAILED';
  return /^[A-Z][A-Z0-9_]{1,119}$/u.test(error.message) ? error.message : error.name.slice(0, 120);
}

function executionErrorMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'DIRECTOR_CONFIRMATION_CHANGED')
    return '本镜尚未确认或上传期间方案已变化，视频未提交。请查看当前参考素材与动作方案后重新确认。';
  if (code === 'WORKFLOW_NOT_PUBLISHED') return '所选工作流尚未完成真实试跑并发布。';
  if (code === 'CONNECTION_NOT_FOUND') return '没有找到可用的 ComfyUI 连接。';
  if (code === 'CANDIDATE_BATCH_UNSUPPORTED')
    return '当前工作流没有批量输入，请每次生成一张候选，或选择支持批量的工作流。';
  if (code === 'NO_ELIGIBLE_OUTPUT') return 'ComfyUI 已完成，但工作流没有返回可采用的输出。';
  if (code === 'REQUIRED_INPUT_MISSING') return '工作流仍有必填输入没有映射。';
  if (code === 'WORKFLOW_INPUT_UNSUPPORTED')
    return '工作流含有当前无法绑定的输入，已停止提交，避免沿用模板中的旧参考素材。请先补齐输入适配或选择兼容工作流。';
  return 'ComfyUI 生成失败，请在任务详情中检查工作流、模型和节点。';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
