import { sameProductionUpstream } from '@narrativeos/contracts';
import { createHash, randomUUID } from 'node:crypto';

import {
  sceneDirectingAgentProjectWorkspaceSchema,
  sceneDirectingAgentWorkspaceSchema,
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  type DirectingUpstreamSnapshot,
  type ProductionAdoptSceneDirectingAgentCandidateRequest,
  type ProductionCancelSceneDirectingAgentRunRequest,
  type ProductionRejectSceneDirectingAgentCandidateRequest,
  type ProductionStartSceneDirectingAgentRunRequest,
  type SceneDirectingAgentAdoptionResult,
  type SceneDirectingAgentCandidate,
  type SceneDirectingAgentWorkspace,
  type SceneDirectingAgentProjectWorkspace,
  type SceneDirectingCandidateReviewReadiness,
} from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import { ZodError } from 'zod';

import { zodValidationDetail } from '../../../../platform/agent-runtime/grounded-output-repair';
import type { AgentRuntimePort } from '../../../../platform/agent-runtime/agent-runtime-port';
import { agentExecutionFailureDetail } from '../../../../platform/agent-runtime/agent-execution-failure';
import type { ProjectScopeResolver } from '../application/ports';
import type { DirectingPlansService } from '../application/directing-plans-service';
import { ProductionDirectingError } from '../domain/directing-plans';
import { compileSceneDirectingContext } from './scene-directing-context-compiler';
import {
  compileSceneDirectingModelOutput,
  createSceneDirectingOutputParameters,
  sceneDirectingOutputSchema,
  type SceneDirectingReferenceContext,
} from './scene-directing-model-output';
import {
  prepareReviewedSpatialCandidate,
  type SpatialReviewProof,
} from './spatial-candidate-review';
import { modelForShotStateRepair } from '../../storyboard/agent/shot-repair-model';

import { SqliteSceneDirectingAgentRepository } from './sqlite-scene-directing-agent-repository';

const AGENT_PRESET_VERSION = 'nos.agent.scene-director:v1';
const PROMPT_TEMPLATE_VERSION = 'nos.prompt.scene-director:v11';
const TOOL_POLICY_VERSION = 'nos.tool-policy.scene-director:v1';
const OUTPUT_CONTRACT_VERSION = 'nos.output.scene-directing-candidate:v8';
const RUNTIME_ADAPTER_VERSION = 'nos.runtime.dsh-subagent:v1';

export class SceneDirectingAgentService {
  readonly #reconciledProjects = new Set<string>();
  readonly #controllers = new Map<string, AbortController>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly directingPlans: DirectingPlansService;
      readonly logger: Logger;
      readonly projectPolicy: {
        openProject(projectId: string): Promise<{
          readonly deliveryClassification: {
            readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
          };
        }>;
      };
      readonly projectScopes: ProjectScopeResolver;
      readonly runtime: AgentRuntimePort;
    },
  ) {}

  public async start(
    input: ProductionStartSceneDirectingAgentRunRequest['payload'],
  ): Promise<SceneDirectingAgentWorkspace> {
    await this.#reconcile(input.projectId);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new ProductionDirectingError(
          'DEPENDENCY_ERROR',
          'Project privacy policy does not allow cloud Providers.',
        );
      }
    }
    const source = await this.options.directingPlans.getSceneDirectingAgentContext(
      input.projectId,
      input.scriptSceneId,
    );
    const intentHash = hash(
      JSON.stringify({
        baseCoveragePlanVersionId: source.scene.coveragePlan?.coveragePlanVersionId ?? null,
        baseDirectingProfileVersionId: source.currentProfile?.directingProfileVersionId ?? null,
        baseSceneDramaticAnalysisVersionId:
          source.scene.dramaticAnalysis?.sceneDramaticAnalysisVersionId ?? null,
        baseStagingPlanVersionId: source.scene.stagingPlan?.stagingPlanVersionId ?? null,
        instruction: input.instruction,
        ...(input.directingScope && input.directingScope !== 'auto'
          ? { directingScope: input.directingScope }
          : {}),
        provider: input.provider,
        sceneRef: {
          scriptSceneId: source.scene.scene.scriptSceneId,
          version: source.scene.scene.version,
        },
        upstream: source.upstream,
      }),
    );
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.replayStart(input.idempotencyKey, intentHash),
    );
    if (replay) return this.getWorkspace(input.projectId, input.scriptSceneId);
    const compilation = compileSceneDirectingContext({
      directingScope: input.directingScope,
      instruction: input.instruction,
      source,
    });
    const references = compilation.references;
    // Reject an unavailable narrow edit before starting a model or preparing a run.
    createSceneDirectingOutputParameters(references, {
      profileRequired: compilation.profileRequired,
    });
    const runId = randomUUID();
    const createdAt = new Date().toISOString();
    await this.#withRepository(input.projectId, (repository) =>
      repository.prepareRun({
        agentPresetVersionId: AGENT_PRESET_VERSION,
        baseCoveragePlanVersionId: source.scene.coveragePlan?.coveragePlanVersionId ?? null,
        baseDirectingProfileVersionId: source.currentProfile?.directingProfileVersionId ?? null,
        baseSceneDramaticAnalysisVersionId:
          source.scene.dramaticAnalysis?.sceneDramaticAnalysisVersionId ?? null,
        baseStagingPlanVersionId: source.scene.stagingPlan?.stagingPlanVersionId ?? null,
        contextHash: compilation.contextHash,
        contextJson: compilation.contextJson,
        contextSnapshotId: randomUUID(),
        createdAt,
        credentialRef: storyAgentProviderCredentialRef(input.provider),
        dataOutboundApproved: storyAgentProviderUsesOutboundData(input.provider),
        idempotencyKey: input.idempotencyKey,
        intentHash,
        modelId: input.provider.modelId,
        reasoningEffort: input.provider.reasoningEffort,
        outputContractVersionId: OUTPUT_CONTRACT_VERSION,
        promptHash: hash(`${compilation.systemPrompt}\n${compilation.userPrompt}`),
        promptTemplateVersionId: PROMPT_TEMPLATE_VERSION,
        providerBaseUrl: input.provider.baseUrl,
        providerId: input.provider.providerId,
        runId,
        scriptSceneId: source.scene.scene.scriptSceneId,
        scriptSceneVersion: source.scene.scene.version,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: TOOL_POLICY_VERSION,
        upstream: source.upstream,
        userPrompt: compilation.userPrompt,
      }),
    );
    const controller = new AbortController();
    this.#controllers.set(runId, controller);
    const task = this.#execute(
      input.projectId,
      runId,
      references,
      compilation.profileRequired,
      controller.signal,
    ).finally(() => {
      this.#tasks.delete(runId);
      this.#controllers.delete(runId);
    });
    this.#tasks.set(runId, task);
    this.options.logger.info('production.scene-directing-agent-run-prepared', {
      projectId: input.projectId,
      runId,
      scriptSceneId: input.scriptSceneId,
    });
    return this.getWorkspace(input.projectId, input.scriptSceneId);
  }

  public async getWorkspace(
    projectId: string,
    scriptSceneId: string,
  ): Promise<SceneDirectingAgentWorkspace> {
    await this.#reconcile(projectId);
    const [stored, formal] = await Promise.all([
      this.#withRepository(projectId, (repository) => repository.getWorkspace(scriptSceneId)),
      this.options.directingPlans.getWorkspace({ projectId, scriptSceneId }),
    ]);
    const scene = formal.scenes[0] ?? null;
    return sceneDirectingAgentWorkspaceSchema.parse({
      ...stored,
      reviewReadiness: reviewReadiness(stored.latestCandidate, formal.upstream, formal, scene),
      scene: scene?.scene ?? null,
    });
  }

  public async listProjectWorkspaces(
    projectId: string,
    limit: number,
  ): Promise<SceneDirectingAgentProjectWorkspace> {
    await this.#reconcile(projectId);
    const sceneIds = await this.#withRepository(projectId, (repository) =>
      repository.listSceneIdsWithReviewActivity(limit + 1),
    );
    const items: SceneDirectingAgentWorkspace[] = [];
    for (const scriptSceneId of sceneIds.slice(0, limit)) {
      items.push(await this.getWorkspace(projectId, scriptSceneId));
    }
    return sceneDirectingAgentProjectWorkspaceSchema.parse({
      items,
      projectId,
      truncated: sceneIds.length > limit,
    });
  }

  public async cancel(
    input: ProductionCancelSceneDirectingAgentRunRequest['payload'],
  ): Promise<SceneDirectingAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const scriptSceneId = await this.#withRepository(input.projectId, (repository) =>
      repository.getRunSceneId(input.runId),
    );
    const cancelled = await this.#withRepository(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!cancelled) {
      throw new ProductionDirectingError('CONFLICT', 'Scene directing agent run is not active.');
    }
    this.#controllers.get(input.runId)?.abort();
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId, scriptSceneId);
  }

  public async reject(
    input: ProductionRejectSceneDirectingAgentCandidateRequest['payload'],
  ): Promise<SceneDirectingAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId),
    );
    await this.#withRepository(input.projectId, (repository) =>
      repository.rejectCandidate({
        auditId: randomUUID(),
        candidateId: input.candidateId,
        eventId: randomUUID(),
        idempotencyKey: input.idempotencyKey,
        occurredAt: new Date().toISOString(),
      }),
    );
    return this.getWorkspace(input.projectId, candidate.sceneRef.scriptSceneId);
  }

  public async adopt(
    input: ProductionAdoptSceneDirectingAgentCandidateRequest['payload'],
  ): Promise<SceneDirectingAgentAdoptionResult> {
    await this.#reconcile(input.projectId);
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId),
    );
    const result = await this.options.directingPlans.adoptSceneDirectingCandidate({
      candidate,
      idempotencyKey: input.idempotencyKey,
      projectId: input.projectId,
    });
    return {
      ...result,
      workspace: await this.getWorkspace(input.projectId, candidate.sceneRef.scriptSceneId),
    };
  }

  public async close(): Promise<void> {
    for (const controller of this.#controllers.values()) controller.abort();
    for (const runId of this.#tasks.keys()) await this.options.runtime.cancel(runId);
    await Promise.allSettled(this.#tasks.values());
  }

  async #execute(
    projectId: string,
    runId: string,
    references: SceneDirectingReferenceContext,
    profileRequired: boolean,
    signal: AbortSignal,
  ): Promise<void> {
    const attemptId = randomUUID();
    try {
      const execution = await this.#withRepository(projectId, (repository) =>
        repository.startAttempt(
          attemptId,
          runId,
          RUNTIME_ADAPTER_VERSION,
          new Date().toISOString(),
        ),
      );
      const response = await this.options.runtime.execute(
        agentRuntimeExecuteRequestSchema.parse({
          operation: AGENT_RUNTIME_EXECUTE_OPERATION,
          payload: {
            model: {
              authentication:
                execution.credentialRef === null
                  ? { kind: 'none' }
                  : {
                      credentialRef: requireCredential(execution.credentialRef),
                      kind: 'credential_ref',
                    },
              baseUrl: execution.providerBaseUrl,
              id: execution.modelId,
              providerId: execution.providerId,
              ...(execution.reasoningEffort == null
                ? {}
                : { reasoningEffort: execution.reasoningEffort }),
            },
            // A full proposal has several nested objects. Leave room for a malformed
            // first submission plus a semantic grounding repair without forcing the
            // consumer to restart the scene from chat.
            maxModelSteps: 6,
            outputTool: {
              description: 'Submit one grounded, reviewable scene directing candidate.',
              label: '提交场面导演候选',
              name: 'submit_scene_directing_candidate',
              parameters: createSceneDirectingOutputParameters(references, { profileRequired }),
            },
            runId,
            systemPrompt: execution.systemPrompt,
            userPrompt: execution.userPrompt,
          },
          requestId: randomUUID(),
        }),
      );
      if (!response.ok) {
        throw new SceneDirectingExecutionError(response.error.code, response.error.message);
      }
      if (response.result.stopReason === 'aborted') return;
      signal.throwIfAborted();
      let content;
      let spatialReview: SpatialReviewProof | undefined;
      try {
        const output = sceneDirectingOutputSchema.parse(response.result.output);
        if (profileRequired && (output.proposalKind !== 'full' || output.profile === null)) {
          throw new ZodError([
            {
              code: 'custom',
              message:
                'A missing or stale directing profile requires a complete reviewed profile in this candidate.',
              path: ['profile'],
            },
          ]);
        }
        if (!profileRequired && output.proposalKind === 'full' && output.profile !== null) {
          throw new ZodError([
            {
              code: 'custom',
              message:
                'A scene directing revision must reuse the current fresh directing profile instead of changing the project-wide profile.',
              path: ['profile'],
            },
          ]);
        }
        if (output.proposalKind === 'staging_spatial_revision') {
          const reviewed = await prepareReviewedSpatialCandidate({
            output,
            references,
            signal,
            execute: async (phase, request) => {
              signal.throwIfAborted();
              const childRunId = randomUUID();
              const abort = () => {
                void this.options.runtime.cancel(childRunId).catch(() => undefined);
              };
              signal.addEventListener('abort', abort, { once: true });
              try {
                const result = await this.options.runtime.execute(
                  agentRuntimeExecuteRequestSchema.parse({
                    operation: AGENT_RUNTIME_EXECUTE_OPERATION,
                    requestId: randomUUID(),
                    payload: {
                      runId: childRunId,
                      maxModelSteps: 2,
                      model: modelForShotStateRepair({
                        authentication:
                          execution.credentialRef === null
                            ? { kind: 'none' }
                            : {
                                kind: 'credential_ref',
                                credentialRef: requireCredential(execution.credentialRef),
                              },
                        baseUrl: execution.providerBaseUrl,
                        id: execution.modelId,
                        providerId: execution.providerId,
                        ...(execution.reasoningEffort == null
                          ? {}
                          : { reasoningEffort: execution.reasoningEffort }),
                      }),
                      systemPrompt: request.systemPrompt,
                      userPrompt: request.userPrompt,
                      outputTool: {
                        name:
                          phase === 'review'
                            ? 'submit_staging_source_consistency'
                            : phase === 'verify'
                              ? 'verify_staging_findings'
                              : 'submit_scene_directing_candidate',
                        label:
                          phase === 'review'
                            ? '检查候选空间来源'
                            : phase === 'verify'
                              ? '复核空间冲突证据'
                              : '修复候选空间调度',
                        description: 'Submit the bounded spatial review or repair.',
                        parameters: request.parameters,
                      },
                    },
                  }),
                );
                signal.throwIfAborted();
                if (!result.ok || result.result.stopReason !== 'completed')
                  throw new SceneDirectingExecutionError(
                    'SPATIAL_SOURCE_REVIEW_FAILED',
                    '空间候选检查或返修未完成，未交付候选。',
                  );
                return result.result.output;
              } finally {
                signal.removeEventListener('abort', abort);
              }
            },
          });
          content = reviewed.content;
          spatialReview = reviewed.proof;
        } else content = compileSceneDirectingModelOutput(output, references);
      } catch (error) {
        if (error instanceof ZodError) {
          throw new SceneDirectingExecutionError(
            'MODEL_OUTPUT_SCHEMA_INVALID',
            zodValidationDetail(error),
          );
        }
        if (error instanceof ProductionDirectingError) {
          this.options.logger.warn('production.scene-directing-agent-output-grounding-rejected', {
            actionBlockCount: references.actionBlockIds.length,
            cinematicConceptCount: references.cinematicConceptIds.length,
            dialogueLineCount: references.dialogueLineIds.length,
            message: error.message,
            projectId,
            propositionCount: references.propositionIds.length,
            runId,
            scriptBeatCount: references.scriptBeatIds.length,
            storyEntityCount: references.storyEntityIds.length,
          });
          throw new SceneDirectingExecutionError('MODEL_OUTPUT_GROUNDING_INVALID', error.message);
        }
        throw error;
      }
      await this.#withRepository(projectId, (repository) =>
        repository.completeRun({
          attemptId,
          auditId: randomUUID(),
          candidateId: randomUUID(),
          completedAt: new Date().toISOString(),
          content,
          ...(spatialReview ? { spatialReview } : {}),
          eventId: randomUUID(),
          runId,
        }),
      );
    } catch (error) {
      const errorCode =
        error instanceof SceneDirectingExecutionError ? error.code : 'AGENT_RUN_FAILED';
      const failureDetail =
        error instanceof SceneDirectingExecutionError
          ? error.validationDetail
          : agentExecutionFailureDetail(error);
      await this.#withRepository(projectId, (repository) =>
        repository.failRun(runId, attemptId, errorCode, new Date().toISOString(), failureDetail),
      ).catch(() => undefined);
      this.options.logger.error('production.scene-directing-agent-run-failed', {
        errorCode,
        projectId,
        runId,
        ...(failureDetail !== undefined ? { validationDetail: failureDetail } : {}),
      });
    }
  }

  async #reconcile(projectId: string): Promise<void> {
    if (this.#reconciledProjects.has(projectId)) return;
    await this.#withRepository(projectId, (repository) =>
      repository.interruptActiveRuns(new Date().toISOString()),
    );
    this.#reconciledProjects.add(projectId);
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteSceneDirectingAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = SqliteSceneDirectingAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function reviewReadiness(
  candidate: SceneDirectingAgentCandidate | null,
  currentUpstream: DirectingUpstreamSnapshot | null,
  formal: Awaited<ReturnType<DirectingPlansService['getWorkspace']>>,
  scene: Awaited<ReturnType<DirectingPlansService['getWorkspace']>>['scenes'][number] | null,
): SceneDirectingCandidateReviewReadiness {
  if (candidate === null) return { state: 'none' };
  if (candidate.status !== 'pending') return { state: 'closed' };
  if (
    currentUpstream === null ||
    !sameProductionUpstream(candidate.upstream, currentUpstream, candidate.sceneRef.scriptSceneId)
  ) {
    return { reason: 'upstream_changed', state: 'stale' };
  }
  if (scene === null || scene.scene.version !== candidate.sceneRef.version) {
    return { reason: 'scene_changed', state: 'stale' };
  }
  if (
    (formal.currentProfile?.directingProfileVersionId ?? null) !==
      candidate.baseDirectingProfileVersionId ||
    (scene.dramaticAnalysis?.sceneDramaticAnalysisVersionId ?? null) !==
      candidate.baseSceneDramaticAnalysisVersionId ||
    (scene.stagingPlan?.stagingPlanVersionId ?? null) !== candidate.baseStagingPlanVersionId ||
    (scene.coveragePlan?.coveragePlanVersionId ?? null) !== candidate.baseCoveragePlanVersionId
  ) {
    return { reason: 'directing_baseline_changed', state: 'stale' };
  }
  return { state: 'actionable' };
}

function requireCredential(value: string | null): string {
  if (value === null) throw new SceneDirectingExecutionError('CREDENTIAL_REF_MISSING');
  return value;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

class SceneDirectingExecutionError extends Error {
  public constructor(
    public readonly code: string,
    public readonly validationDetail?: string,
  ) {
    super('Scene directing Agent execution failed.');
  }
}
