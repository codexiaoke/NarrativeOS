import { createHash } from 'node:crypto';

import {
  imageGenerationRuntimeGenerateRequestSchema,
  type ImageGenerationRuntimeGenerateResponse,
} from '@narrativeos/contracts/internal';
import {
  scenePanelImageGenerationRunSchema,
  type ProductionCancelScenePanelImageGenerationRequest,
  type ProductionGetScenePanelImageGenerationRequest,
  type ProductionRetryScenePanelImageGenerationRequest,
  type ProductionStartScenePanelImageGenerationRequest,
  type SceneMediaGenerationUnit,
  type ScenePanelImageGenerationRun,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { ArtifactService } from '../../../artifact';
import type { ImageGenerationRuntimePort } from '../../../../platform/image-generation-runtime/image-generation-runtime-port';
import type { Clock, IdGenerator, ProjectScopeResolver } from '../../directing/application/ports';
import type { StoryboardPanelsService } from '../../storyboard/application/storyboard-panels-service';
import { ProductionMediaGenerationError } from '../domain/scene-media-generation-handoff';
import {
  SqliteScenePanelImageGenerationRepository,
  type ScenePanelImageGenerationExecution,
  type ScenePanelImageUnitExecution,
} from '../infrastructure/sqlite-scene-panel-image-generation-repository';
import type { SceneMediaGenerationHandoffService } from './scene-media-generation-handoff-service';

const PREFERRED_IMAGE_MODEL_ID = 'gpt-image-2';

export class ScenePanelImageGenerationService {
  readonly #controllers = new Map<string, AbortController>();
  readonly #startTasks = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<ScenePanelImageGenerationRun> }
  >();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly artifacts: ArtifactService;
      readonly clock: Clock;
      readonly handoffs: SceneMediaGenerationHandoffService;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly panels: StoryboardPanelsService;
      readonly projectScopes: ProjectScopeResolver;
      readonly runtime: ImageGenerationRuntimePort;
    },
  ) {}

  public start(
    input: ProductionStartScenePanelImageGenerationRequest['payload'],
  ): Promise<ScenePanelImageGenerationRun> {
    const fingerprint = hash(input);
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const running = this.#startTasks.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionMediaGenerationError(
            'CONFLICT',
            'Image generation idempotency key is already in use.',
          ),
        );
      }
      return running.task;
    }
    const task = this.#start(input, fingerprint).finally(() => this.#startTasks.delete(key));
    this.#startTasks.set(key, { fingerprint, task });
    return task;
  }

  public async get(
    input: ProductionGetScenePanelImageGenerationRequest['payload'],
  ): Promise<ScenePanelImageGenerationRun> {
    const repository = await this.#open(input.projectId);
    try {
      return repository.get(input.runId, input.scriptSceneId).run;
    } finally {
      await repository.close();
    }
  }

  public async retry(
    input: ProductionRetryScenePanelImageGenerationRequest['payload'],
  ): Promise<ScenePanelImageGenerationRun> {
    const repository = await this.#open(input.projectId);
    let execution: ScenePanelImageGenerationExecution;
    try {
      execution = repository.retry({
        idempotencyKey: input.idempotencyKey,
        intentHash: hash(input),
        occurredAt: this.options.clock.now(),
        runId: input.runId,
      });
    } finally {
      await repository.close();
    }
    this.#kick(input.projectId, execution.run.runId);
    return execution.run;
  }

  public async cancel(
    input: ProductionCancelScenePanelImageGenerationRequest['payload'],
  ): Promise<ScenePanelImageGenerationRun> {
    let repository = await this.#open(input.projectId);
    let execution: ScenePanelImageGenerationExecution;
    try {
      execution = repository.requestCancel({
        idempotencyKey: input.idempotencyKey,
        intentHash: hash(input),
        occurredAt: this.options.clock.now(),
        runId: input.runId,
      });
    } finally {
      await repository.close();
    }
    const controller = this.#controllers.get(input.runId);
    controller?.abort();
    const active = execution.units.find((unit) => unit.unit.unitId === execution.run.activeUnitId);
    if (controller === undefined && active?.status === 'running') {
      await this.options.runtime.cancel(active.executionRequestId).catch(() => false);
    }
    await this.#tasks.get(input.runId)?.catch(() => undefined);
    repository = await this.#open(input.projectId);
    try {
      execution = repository.getByRunId(input.runId);
      if (!['cancelled', 'completed', 'failed'].includes(execution.run.status)) {
        execution = repository.markCancelled(input.runId, this.options.clock.now());
      }
      return execution.run;
    } finally {
      await repository.close();
    }
  }

  public async recover(projectIds: readonly string[]): Promise<void> {
    for (const projectId of projectIds) {
      const repository = await this.#open(projectId);
      try {
        for (const execution of repository.listRecoverable()) {
          const unit = execution.units.find(
            (candidate) => candidate.unit.unitId === execution.run.activeUnitId,
          );
          if (execution.run.status === 'running' && unit?.status === 'running') {
            repository.block({
              code: 'IMAGE_GENERATION_RESULT_UNKNOWN_AFTER_RESTART',
              message: '上次图片生成在应用退出时仍在执行，请确认模型侧结果后再重试。',
              occurredAt: this.options.clock.now(),
              retryable: true,
              runId: execution.run.runId,
              unitId: unit.unit.unitId,
            });
            continue;
          }
          this.#kick(projectId, execution.run.runId);
        }
      } finally {
        await repository.close();
      }
    }
  }

  public async close(): Promise<void> {
    for (const controller of this.#controllers.values()) controller.abort();
    await Promise.allSettled(this.#tasks.values());
    this.#controllers.clear();
  }

  async #start(
    input: ProductionStartScenePanelImageGenerationRequest['payload'],
    fingerprint: string,
  ): Promise<ScenePanelImageGenerationRun> {
    const replayRepository = await this.#open(input.projectId);
    try {
      const replay = replayRepository.replayStart(input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay.run;
    } finally {
      await replayRepository.close();
    }
    const workspace = await this.options.handoffs.getWorkspace({
      projectId: input.projectId,
      scriptSceneId: input.scriptSceneId,
    });
    const handoff = workspace.currentHandoff;
    if (
      workspace.state !== 'ready' ||
      handoff === null ||
      handoff.generationHandoffVersionId !== input.generationHandoffVersionId ||
      handoff.contentHash !== input.generationHandoffContentHash ||
      handoff.upstream.timingPlanVersionId === null
    ) {
      throw new ProductionMediaGenerationError(
        'CONFLICT',
        'A fresh and ready Scene Media Handoff is required.',
      );
    }
    const units = handoff.units.filter(
      (unit): unit is SceneMediaGenerationUnit & { readonly kind: 'panel_image' } =>
        unit.kind === 'panel_image',
    );
    if (units.length === 0) {
      throw new ProductionMediaGenerationError(
        'DEPENDENCY_ERROR',
        'The Scene Media Handoff has no Panel image units.',
      );
    }
    const createdAt = this.options.clock.now();
    const repository = await this.#open(input.projectId);
    let execution: ScenePanelImageGenerationExecution;
    try {
      execution = repository.startOrReplay({
        createdAt,
        currentTimingPlanVersionId: handoff.upstream.timingPlanVersionId,
        generationHandoffContentHash: handoff.contentHash,
        generationHandoffVersionId: handoff.generationHandoffVersionId,
        idempotencyKey: input.idempotencyKey,
        intentHash: fingerprint,
        runId: this.options.idGenerator.generate(),
        scriptSceneId: input.scriptSceneId,
        units: units.map((unit) => {
          const promptText = compilePanelImagePrompt(unit);
          return {
            executionRequestId: this.options.idGenerator.generate(),
            originalPanelVersionId: unit.panelVersionIds[0]!,
            promptHash: hash(promptText),
            promptText,
            unit,
          };
        }),
      });
    } finally {
      await repository.close();
    }
    this.#kick(input.projectId, execution.run.runId);
    return execution.run;
  }

  #kick(projectId: string, runId: string): void {
    if (this.#tasks.has(runId)) return;
    const controller = new AbortController();
    this.#controllers.set(runId, controller);
    const task = this.#execute(projectId, runId, controller.signal)
      .catch(() => {
        this.options.logger.error('production.scene-panel-images.run-failed', {
          projectId,
          runId,
        });
      })
      .finally(() => {
        this.#controllers.delete(runId);
        this.#tasks.delete(runId);
      });
    this.#tasks.set(runId, task);
  }

  async #execute(projectId: string, runId: string, signal: AbortSignal): Promise<void> {
    const repository = await this.#open(projectId);
    try {
      let execution = repository.getByRunId(runId);
      if (!['queued', 'running'].includes(execution.run.status)) return;
      execution = repository.markRunning({
        expectedVersion: execution.run.version,
        occurredAt: this.options.clock.now(),
        resumed: execution.run.status === 'running',
        runId,
      });
      while (execution.run.status === 'running') {
        if (signal.aborted || execution.cancelRequested) {
          repository.markCancelled(runId, this.options.clock.now());
          return;
        }
        const unit = activeUnit(execution);
        execution = repository.markUnitRunning({
          occurredAt: this.options.clock.now(),
          runId,
          unitId: unit.unit.unitId,
        });
        const runningUnit = activeUnit(execution);
        const response = await this.#generate(projectId, execution, runningUnit, signal);
        if (signal.aborted || repository.getByRunId(runId).cancelRequested) {
          repository.markCancelled(runId, this.options.clock.now());
          return;
        }
        if (!response.ok) {
          const issue = response.error;
          if (issue.code === 'CANCELLED' && repository.getByRunId(runId).cancelRequested) {
            repository.markCancelled(runId, this.options.clock.now());
            return;
          }
          const retryLimitReached = runningUnit.attempt >= 10;
          const terminal = issue.code === 'RESPONSE_INVALID' || retryLimitReached;
          if (terminal) {
            repository.fail({
              code: retryLimitReached ? 'IMAGE_GENERATION_RETRY_LIMIT_REACHED' : issue.code,
              message: retryLimitReached
                ? '图片连续生成失败次数已达到上限，请检查模型配置或提示词后重新开始。'
                : issue.message,
              occurredAt: this.options.clock.now(),
              retryable: retryLimitReached ? false : issue.retryable,
              runId,
              unitId: runningUnit.unit.unitId,
            });
          } else {
            repository.block({
              code: issue.code,
              message: issue.message,
              occurredAt: this.options.clock.now(),
              retryable: issue.retryable,
              runId,
              unitId: runningUnit.unit.unitId,
            });
          }
          return;
        }
        try {
          const artifact = await this.options.artifacts.persistGeneratedArtifact({
            bytes: response.result.bytes,
            displayName: `AI分镜-${runningUnit.unit.unitId}.png`,
            idempotencyKey: runningUnit.executionRequestId,
            mediaType: response.result.mediaType,
            projectId,
            provenance: {
              modelId: response.result.modelId,
              promptHash: runningUnit.promptHash,
              providerId: response.result.providerId,
              source: 'media_generation',
              sourceRef: `${runId}:${runningUnit.unit.unitId}`,
            },
          });
          if (signal.aborted || repository.getByRunId(runId).cancelRequested) {
            repository.markCancelled(runId, this.options.clock.now());
            return;
          }
          const adoption = await this.options.panels.bindGeneratedPanelArtifact({
            artifactId: artifact.artifactId,
            expectedArtifactSha256: artifact.sha256,
            expectedCurrentPanelVersionId: runningUnit.originalPanelVersionId,
            expectedCurrentTimingPlanVersionId: execution.run.currentTimingPlanVersionId,
            generationRunId: runId,
            idempotencyKey: runningUnit.executionRequestId,
            projectId,
            scriptSceneId: execution.run.scriptSceneId,
            unitId: runningUnit.unit.unitId,
          });
          if (signal.aborted || repository.getByRunId(runId).cancelRequested) {
            repository.markCancelled(runId, this.options.clock.now());
            return;
          }
          execution = repository.completeUnit({
            artifactId: artifact.artifactId,
            boundPanelVersionId: adoption.panelVersion.panelVersionId,
            boundTimingPlanVersionId: adoption.timingPlanVersion.timingPlanVersionId,
            externalExecutionRef: response.result.externalExecutionRef,
            modelId: response.result.modelId,
            occurredAt: this.options.clock.now(),
            providerId: response.result.providerId,
            runId,
            unitId: runningUnit.unit.unitId,
          });
        } catch (error) {
          if (signal.aborted || repository.getByRunId(runId).cancelRequested) {
            repository.markCancelled(runId, this.options.clock.now());
            return;
          }
          const issue = issueFrom(error);
          const input = {
            ...issue,
            code: runningUnit.attempt >= 10 ? 'IMAGE_GENERATION_RETRY_LIMIT_REACHED' : issue.code,
            message:
              runningUnit.attempt >= 10
                ? '图片绑定连续失败次数已达到上限，请刷新分镜交接后重新开始。'
                : issue.message,
            occurredAt: this.options.clock.now(),
            retryable: runningUnit.attempt >= 10 ? false : issue.retryable,
            runId,
            unitId: runningUnit.unit.unitId,
          };
          if (runningUnit.attempt >= 10) repository.fail(input);
          else repository.block(input);
          return;
        }
      }
    } finally {
      await repository.close();
    }
  }

  async #generate(
    projectId: string,
    execution: ScenePanelImageGenerationExecution,
    unit: ScenePanelImageUnitExecution,
    signal: AbortSignal,
  ): Promise<ImageGenerationRuntimeGenerateResponse> {
    const request = imageGenerationRuntimeGenerateRequestSchema.parse({
      operation: 'image-generation-runtime.generate',
      payload: {
        executionRequestId: unit.executionRequestId,
        preferredModelId: PREFERRED_IMAGE_MODEL_ID,
        privacy: unit.unit.capabilityRequirement.privacy,
        prompt: unit.promptText,
        requestedHeightPixels: unit.unit.capabilityRequirement.heightPixels,
        requestedWidthPixels: unit.unit.capabilityRequirement.widthPixels,
      },
      requestId: this.options.idGenerator.generate(),
    });
    if (signal.aborted) return cancelledResponse(request);
    const cancelProvider = (): void => {
      void this.options.runtime.cancel(unit.executionRequestId).catch(() => false);
    };
    signal.addEventListener('abort', cancelProvider, { once: true });
    try {
      return await this.options.runtime.generate(request);
    } catch {
      return {
        error: {
          code: 'NETWORK_UNAVAILABLE',
          message: '图片生成运行时暂时不可用。',
          retryable: true,
        },
        ok: false,
        operation: request.operation,
        requestId: request.requestId,
      };
    } finally {
      signal.removeEventListener('abort', cancelProvider);
      this.options.logger.info('production.scene-panel-images.provider-finished', {
        projectId,
        runId: execution.run.runId,
        unitId: unit.unit.unitId,
      });
    }
  }

  async #open(projectId: string): Promise<SqliteScenePanelImageGenerationRepository> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    return SqliteScenePanelImageGenerationRepository.open(scope);
  }
}

function cancelledResponse(
  request: ReturnType<typeof imageGenerationRuntimeGenerateRequestSchema.parse>,
): ImageGenerationRuntimeGenerateResponse {
  return {
    error: { code: 'CANCELLED', message: '图片生成已取消。', retryable: true },
    ok: false,
    operation: request.operation,
    requestId: request.requestId,
  };
}

function activeUnit(execution: ScenePanelImageGenerationExecution): ScenePanelImageUnitExecution {
  const unit = execution.units.find(
    (candidate) => candidate.unit.unitId === execution.run.activeUnitId,
  );
  if (unit === undefined) {
    throw new ProductionMediaGenerationError(
      'INTERNAL_ERROR',
      'Active Scene image unit is unavailable.',
    );
  }
  return unit;
}

function compilePanelImagePrompt(unit: SceneMediaGenerationUnit): string {
  if (unit.textSpecification?.referenceReadiness === 'needs_artifacts') {
    throw new ProductionMediaGenerationError(
      'DEPENDENCY_ERROR',
      '这张关键画面的必要参考只有文字设计，尚未绑定实际图片。',
    );
  }
  if (unit.textSpecification !== undefined) return unit.textSpecification.prompts.image;
  const intent = unit.intent;
  return [
    '生成一张可直接用于影视分镜与动态预演的高质量电影感关键帧。',
    '只呈现画面，不绘制字幕、对白文字、标牌文字、水印、UI 或分镜边框。',
    `叙事目的：${intent.purpose}`,
    `画面动作与状态：${intent.actionState}`,
    `人物表演：${intent.performanceActions.join('；')}`,
    `摄影设计：${intent.cameraIntent}`,
    `情绪目标：${intent.emotionalTarget}`,
    `画面语义说明（不要把文字画进图片）：${intent.caption}`,
    `声音所暗示的环境氛围：${intent.soundIntents.join('；')}`,
    '保持人物身份、服装、空间方向、道具状态和光线逻辑连续；构图清楚，可拍摄，可作为后续镜头的视觉依据。',
  ].join('\n');
}

function issueFrom(error: unknown): {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
} {
  if (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code.length <= 80
  ) {
    return {
      code: error.code,
      message:
        error.code === 'CONFLICT'
          ? '分镜在图片生成期间发生变化，已保留图片但没有覆盖新版本。'
          : '生成图片已保留，但绑定分镜时遇到可恢复问题。',
      retryable: error.code !== 'VALIDATION_ERROR',
    };
  }
  return {
    code: 'IMAGE_ARTIFACT_BINDING_FAILED',
    message: '生成图片已保留，但暂时无法绑定到分镜。',
    retryable: true,
  };
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function parseScenePanelImageGenerationRun(value: unknown): ScenePanelImageGenerationRun {
  return scenePanelImageGenerationRunSchema.parse(value);
}
