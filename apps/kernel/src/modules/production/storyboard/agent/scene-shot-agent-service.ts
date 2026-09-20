import { sameProductionUpstream } from '@narrativeos/contracts';
import { createHash, randomUUID } from 'node:crypto';

import {
  sceneShotAgentAdoptionResultSchema,
  sceneShotAgentProjectWorkspaceSchema,
  sceneShotAgentWorkspaceSchema,
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  type ProductionAdoptSceneShotAgentCandidateRequest,
  type ProductionCancelSceneShotAgentRunRequest,
  type ProductionRejectSceneShotAgentCandidateRequest,
  type ProductionStartSceneShotAgentRunRequest,
  type SceneShotAgentAdoptionResult,
  type SceneShotAgentCandidate,
  type SceneShotAgentProposal,
  type SceneShotAgentProjectWorkspace,
  type SceneShotAgentWorkspace,
  type SceneShotCandidateReviewReadiness,
  type ShotWorkspace,
} from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
  type AgentRuntimeExecuteRequest,
  type AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import { ZodError } from 'zod';

import type { AgentRuntimePort } from '../../../../platform/agent-runtime/agent-runtime-port';
import { agentExecutionFailureDetail } from '../../../../platform/agent-runtime/agent-execution-failure';
import { IsolatedReviewRuntime } from '../../../../platform/agent-runtime/isolated-review-runtime';
import {
  executeWithGroundingRepair,
  zodValidationDetail,
} from '../../../../platform/agent-runtime/grounded-output-repair';
import type { ProjectScopeResolver } from '../../directing/application/ports';
import type { ShotContractsService } from '../application/shot-contracts-service';
import { ProductionShotError } from '../domain/shot-contracts';
import { createStagingSourceReview, stagingReviewDirectorIndexMap } from './staging-source-review';
import { createStagingFindingVerification } from './staging-finding-verification';
import { compileSceneShotContext } from './scene-shot-context-compiler';
import { createShotReviewLocalRepair } from './shot-review-local-repair';
import { modelForShotStateRepair } from './shot-repair-model';
import { createShotStateDeclarationRepair } from './shot-state-declaration-repair';
import { createShotContinuityRepair } from './shot-continuity-repair';
import { createShotCoverageBindingRepair } from './shot-coverage-binding-repair';
import {
  compileSceneShotModelOutput,
  canReviseCurrentShotSources,
  createSceneShotOutputParameters,
  parseSceneShotToolOutput,
  MissingShotContinuityError,
  type SceneShotReferenceContext,
} from './scene-shot-model-output';
import { SqliteSceneShotAgentRepository } from './sqlite-scene-shot-agent-repository';

import {
  createShotReviewRepairIndexMap,
  executeReviewedShotProposal,
  createSceneShotQualityReviewer,
  type SceneShotQualityReview,
} from './scene-shot-quality-review';

const AGENT_PRESET_VERSION = 'nos.agent.scene-shot-designer:v3';
const PROMPT_TEMPLATE_VERSION = 'nos.prompt.scene-shot-designer:v57';
const TOOL_POLICY_VERSION = 'nos.tool-policy.scene-shot-designer:v1';
const OUTPUT_CONTRACT_VERSION = 'nos.output.scene-shot-candidate:v23';
const RUNTIME_ADAPTER_VERSION = 'nos.runtime.dsh-subagent:v1';

export class SceneShotAgentService {
  readonly #reviews: IsolatedReviewRuntime;
  #closing = false;
  readonly #reconciledProjects = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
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
      readonly shots: ShotContractsService;
    },
  ) {
    this.#reviews = new IsolatedReviewRuntime(options.runtime);
  }

  public async start(
    input: ProductionStartSceneShotAgentRunRequest['payload'],
  ): Promise<SceneShotAgentWorkspace> {
    await this.#reconcile(input.projectId);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new ProductionShotError(
          'DEPENDENCY_ERROR',
          'Project privacy policy does not allow cloud Providers.',
        );
      }
    }
    const source = await this.options.shots.getSceneShotAgentContext(
      input.projectId,
      input.scriptSceneId,
    );
    const baseShotSequenceVersionId =
      source.currentShotWorkspace.currentSequence?.shotSequenceVersionId ?? null;
    const intentHash = hash(
      JSON.stringify({
        baseShotSequenceVersionId,
        instruction: input.instruction,
        provider: input.provider,
        sceneRef: source.directing.scene.scene,
        upstream: source.upstream,
      }),
    );
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.replayStart(input.idempotencyKey, intentHash),
    );
    if (replay) return this.getWorkspace(input.projectId, input.scriptSceneId);
    const compilation = compileSceneShotContext({ instruction: input.instruction, source });
    const runId = randomUUID();
    await this.#withRepository(input.projectId, (repository) =>
      repository.prepareRun({
        agentPresetVersionId: AGENT_PRESET_VERSION,
        baseShotSequenceVersionId,
        contextHash: compilation.contextHash,
        contextJson: compilation.contextJson,
        contextSnapshotId: randomUUID(),
        createdAt: new Date().toISOString(),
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
        scriptSceneId: source.directing.scene.scene.scriptSceneId,
        scriptSceneVersion: source.directing.scene.scene.version,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: TOOL_POLICY_VERSION,
        upstream: source.upstream,
        userPrompt: compilation.userPrompt,
      }),
    );
    const task = this.#execute(input.projectId, runId, compilation.references).finally(() =>
      this.#tasks.delete(runId),
    );
    this.#tasks.set(runId, task);
    this.options.logger.info('production.scene-shot-agent-run-prepared', {
      projectId: input.projectId,
      runId,
      scriptSceneId: input.scriptSceneId,
    });
    return this.getWorkspace(input.projectId, input.scriptSceneId);
  }

  public async getWorkspace(
    projectId: string,
    scriptSceneId: string,
  ): Promise<SceneShotAgentWorkspace> {
    await this.#reconcile(projectId);
    const [stored, formal] = await Promise.all([
      this.#withRepository(projectId, (repository) => repository.getWorkspace(scriptSceneId)),
      this.options.shots.getWorkspace({ projectId, scriptSceneId }),
    ]);
    return sceneShotAgentWorkspaceSchema.parse({
      ...stored,
      reviewReadiness: reviewReadiness(stored.latestCandidate, formal),
    });
  }

  public async listProjectWorkspaces(
    projectId: string,
    limit: number,
  ): Promise<SceneShotAgentProjectWorkspace> {
    await this.#reconcile(projectId);
    const sceneIds = await this.#withRepository(projectId, (repository) =>
      repository.listSceneIdsWithReviewActivity(limit + 1),
    );
    const items: SceneShotAgentWorkspace[] = [];
    for (const scriptSceneId of sceneIds.slice(0, limit)) {
      items.push(await this.getWorkspace(projectId, scriptSceneId));
    }
    return sceneShotAgentProjectWorkspaceSchema.parse({
      items,
      projectId,
      truncated: sceneIds.length > limit,
    });
  }

  public async cancel(
    input: ProductionCancelSceneShotAgentRunRequest['payload'],
  ): Promise<SceneShotAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const scriptSceneId = await this.#withRepository(input.projectId, (repository) =>
      repository.getRunSceneId(input.runId),
    );
    const cancelled = await this.#withRepository(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!cancelled) {
      throw new ProductionShotError('CONFLICT', 'Scene Shot Agent run is not active.');
    }
    await Promise.all([
      this.options.runtime.cancel(input.runId),
      this.#reviews.cancel(input.runId),
    ]);
    return this.getWorkspace(input.projectId, scriptSceneId);
  }

  public async reject(
    input: ProductionRejectSceneShotAgentCandidateRequest['payload'],
  ): Promise<SceneShotAgentWorkspace> {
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
    input: ProductionAdoptSceneShotAgentCandidateRequest['payload'],
  ): Promise<SceneShotAgentAdoptionResult> {
    await this.#reconcile(input.projectId);
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId),
    );
    const versions = await this.options.shots.adoptSceneShotCandidate({
      candidate,
      idempotencyKey: input.idempotencyKey,
      projectId: input.projectId,
    });
    return sceneShotAgentAdoptionResultSchema.parse({
      ...versions,
      workspace: await this.getWorkspace(input.projectId, candidate.sceneRef.scriptSceneId),
    });
  }

  public async close(): Promise<void> {
    this.#closing = true;
    for (const runId of this.#tasks.keys())
      await Promise.all([this.options.runtime.cancel(runId), this.#reviews.cancel(runId)]);
    await Promise.allSettled(this.#tasks.values());
  }

  async #execute(
    projectId: string,
    runId: string,
    references: SceneShotReferenceContext,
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
      const model = {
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
      };
      let lastModelOutput: unknown;
      let lastProposal: SceneShotAgentProposal | undefined;
      let lastReview: SceneShotQualityReview | undefined;
      const reviewRuntimeRunIds: string[] = [];
      const executeRuntime = async (
        request: AgentRuntimeExecuteRequest,
        isolatedReview = false,
        reviewIds = reviewRuntimeRunIds,
      ): Promise<AgentRuntimeExecuteResponse> => {
        const running = await this.#withRepository(projectId, (repository) =>
          repository.isRunRunning(runId),
        );
        if (!running || this.#closing)
          return {
            ok: true,
            operation: AGENT_RUNTIME_EXECUTE_OPERATION,
            requestId: request.requestId,
            result: { stopReason: 'aborted', output: {} },
          };
        return isolatedReview
          ? this.#reviews.execute(runId, request, (id) => reviewIds.push(id))
          : this.options.runtime.execute(request);
      };
      const sourceModel = modelForShotStateRepair(model);
      const sourceModelPolicy = {
        id: sourceModel.id,
        providerId: sourceModel.providerId,
        endpointHash: hash(sourceModel.baseUrl),
        reasoningEffort: sourceModel.reasoningEffort ?? 'default',
      };
      const sourceReview = createStagingSourceReview({
        contextJson: execution.contextJson,
        sourceVersions: { upstream: references.upstream, sceneRef: references.sceneRef },
        modelPolicy: sourceModelPolicy,
      });
      const cachedSourceReview = await this.#withRepository(projectId, (repository) =>
        repository.readStagingSourceReview(sourceReview.cacheKey),
      );
      if (cachedSourceReview === undefined) {
        const sourceRuntimeRunIds: string[] = [];
        const checked = await executeWithGroundingRepair({
          userPrompt: sourceReview.userPrompt,
          execute: (userPrompt) =>
            executeRuntime(
              agentRuntimeExecuteRequestSchema.parse({
                operation: AGENT_RUNTIME_EXECUTE_OPERATION,
                requestId: randomUUID(),
                payload: {
                  model: sourceModel,
                  runId,
                  maxModelSteps: 2,
                  systemPrompt: sourceReview.systemPrompt,
                  userPrompt,
                  outputTool: {
                    name: 'submit_staging_source_consistency',
                    label: '核对剧本与空间调度',
                    description:
                      'Report only grounded conflicts in formal staging sources before Shot generation.',
                    parameters: sourceReview.parameters,
                  },
                },
              }),
              true,
              sourceRuntimeRunIds,
            ),
          validate: (output) => {
            try {
              return { ok: true, value: sourceReview.parse(output) };
            } catch (error) {
              if (error instanceof ZodError)
                return {
                  ok: false,
                  errorCode: 'STAGING_SOURCE_REVIEW_INVALID',
                  detail: zodValidationDetail(error),
                };
              throw error;
            }
          },
        });
        if (checked.kind === 'aborted') return;
        if (checked.kind === 'failed')
          throw new SceneShotExecutionError(checked.errorCode, checked.detail);
        let verifiedReview = checked.value;
        let verification: unknown;
        if (checked.value.verdict === 'blocked') {
          const verifier = createStagingFindingVerification(sourceReview.material, checked.value);
          const verified = await executeWithGroundingRepair({
            userPrompt: verifier.userPrompt,
            execute: (userPrompt) =>
              executeRuntime(
                agentRuntimeExecuteRequestSchema.parse({
                  operation: AGENT_RUNTIME_EXECUTE_OPERATION,
                  requestId: randomUUID(),
                  payload: {
                    model: sourceModel,
                    runId,
                    maxModelSteps: 2,
                    systemPrompt: verifier.systemPrompt,
                    userPrompt,
                    outputTool: {
                      name: 'verify_staging_findings',
                      label: '复核来源冲突证据',
                      description:
                        'Verify every source allegation against the complete immutable formal material.',
                      parameters: verifier.parameters,
                    },
                  },
                }),
                true,
                sourceRuntimeRunIds,
              ),
            validate: (output) => {
              try {
                return { ok: true, value: verifier.parse(output) };
              } catch (error) {
                if (error instanceof ZodError)
                  return {
                    ok: false,
                    errorCode: 'STAGING_FINDING_VERIFICATION_INVALID',
                    detail: zodValidationDetail(error),
                  };
                throw error;
              }
            },
          });
          if (verified.kind === 'aborted') return;
          if (verified.kind === 'failed')
            throw new SceneShotExecutionError(verified.errorCode, verified.detail);
          verifiedReview = verified.value.review;
          verification = verified.value.verification;
        }
        await this.#withRepository(projectId, (repository) =>
          repository.recordStagingSourceReview({
            runId,
            reviewId: randomUUID(),
            cacheKey: sourceReview.cacheKey,
            review: verifiedReview,
            verification,
            material: sourceReview.material,
            modelPolicy: sourceModelPolicy,
            runtimeRunIds: sourceRuntimeRunIds,
            occurredAt: new Date().toISOString(),
          }),
        );
      } else sourceReview.parse(cachedSourceReview.review);
      const sourceReceipt = await this.#withRepository(projectId, (repository) =>
        repository.useStagingSourceReview(runId, sourceReview.cacheKey, new Date().toISOString()),
      );
      this.options.logger.info('production.scene-staging-source-review', {
        projectId,
        runId,
        reviewId: sourceReceipt.reviewId,
        cached: cachedSourceReview !== undefined,
        verdict: sourceReceipt.review.verdict,
      });
      if (sourceReceipt.review.verdict === 'blocked')
        throw new SceneShotExecutionError(
          'SHOT_STAGING_SOURCE_CONFLICT',
          JSON.stringify({
            sourceReviewId: sourceReceipt.reviewId,
            reviewIndexPolicy:
              '以下 findings 的 element/scriptElementIndex 是审读动作与对白混排下标，不是导演输出 actionBlockIndex；提交必须用下列映射及当前导演上下文原文核对。movement/anchor/participant 也必须按当前方案身份核对，不复制旧审读下标。',
            sourceIndexMap: stagingReviewDirectorIndexMap(references.scriptElements),
            findings: sourceReceipt.review.findings,
            nextAction:
              '先核对并修正正式导演调度与剧本的来源冲突；不要通过重写剧本或重复生成镜头来消除本错误。',
          }),
        );
      const reviewShots = createSceneShotQualityReviewer({
        verifyBlockingFindings: true,
        isActive: async () =>
          !this.#closing &&
          this.#withRepository(projectId, (repository) => repository.isRunRunning(runId)),
        references,
        sourcePrompt: execution.userPrompt,
        execute: (systemPrompt, userPrompt, parameters, phase) =>
          executeRuntime(
            agentRuntimeExecuteRequestSchema.parse({
              operation: AGENT_RUNTIME_EXECUTE_OPERATION,
              requestId: randomUUID(),
              payload: {
                model,
                runId,
                systemPrompt,
                userPrompt,
                outputTool: {
                  name:
                    phase === 'verify'
                      ? 'submit_scene_shot_finding_verification'
                      : 'submit_scene_shot_quality_review',
                  label: phase === 'verify' ? '复核镜头问题证据' : '审读镜头文字质量',
                  description:
                    phase === 'verify'
                      ? 'Verify each indexed allegation against captured source and candidate evidence; retain real or unresolved conflicts.'
                      : 'Review all five semantic dimensions of the exact proposed Shot sequence with grounded evidence.',
                  parameters,
                },
              },
            }),
            true,
          ),
      });
      const grounded = await executeReviewedShotProposal({
        references,
        propose: (feedback) => {
          let localValidationIssue: string | undefined;
          let localRepair:
            | ReturnType<typeof createShotCoverageBindingRepair>
            | ReturnType<typeof createShotContinuityRepair>
            | ReturnType<typeof createShotStateDeclarationRepair>
            | ReturnType<typeof createShotReviewLocalRepair> =
            feedback !== null && lastReview !== undefined
              ? createShotReviewLocalRepair({
                  candidate: lastModelOutput,
                  review: lastReview,
                  allowExistingRevision: canReviseCurrentShotSources(references),
                  sourcePrompt: execution.userPrompt,
                })
              : null;
          return executeWithGroundingRepair({
            nextLocalRepairKey: () => localRepair?.name ?? null,
            execute: (userPrompt) =>
              executeRuntime(
                agentRuntimeExecuteRequestSchema.parse({
                  operation: AGENT_RUNTIME_EXECUTE_OPERATION,
                  payload: {
                    model:
                      localRepair?.name === 'submit_shot_local_repairs'
                        ? modelForShotStateRepair(model)
                        : model,
                    outputTool:
                      localRepair === null
                        ? {
                            description:
                              'Submit one grounded, reviewable full Shot proposal or explicit per-shot state revision.',
                            label: '提交场景分镜候选',
                            name: 'submit_scene_shot_candidate',
                            parameters: createSceneShotOutputParameters(
                              references.currentShots?.length ?? 0,
                              canReviseCurrentShotSources(references),
                              references.cameraTechniqueIndices,
                              references.scriptElements,
                              references.propositionIds.length,
                              references.scriptElements.flatMap((element, index) =>
                                references.coverageUnits.some(
                                  (unit) =>
                                    unit.required &&
                                    unit.dialogueLineIds.includes(element.elementId),
                                )
                                  ? [index]
                                  : [],
                              ),
                            ),
                          }
                        : {
                            description: localRepair.description,
                            label: localRepair.label,
                            name: localRepair.name,
                            parameters: localRepair.parameters,
                          },
                    // A long scene can contain more than ten shots and nested sound,
                    // continuity, coverage, and capability fields. Leave two additional
                    // bounded correction steps so a consumer request does not stop on
                    // routine schema omissions. Local repairs stay small and bounded.
                    maxModelSteps: localRepair === null ? 6 : 2,
                    runId,
                    systemPrompt: localRepair?.systemPrompt ?? execution.systemPrompt,
                    userPrompt:
                      localRepair === null
                        ? userPrompt
                        : localRepair.userPrompt +
                          (localValidationIssue === undefined
                            ? ''
                            : `\n最近一次完整校验反馈（数据）：${JSON.stringify({ validationIssue: localValidationIssue.slice(0, 4000) })}`),
                  },
                  requestId: randomUUID(),
                }),
              ),
            userPrompt:
              feedback === null
                ? execution.userPrompt
                : `${execution.userPrompt}

上一版尚未采用，以下为独立审读意见。逐项对照正式原文和实际候选字段修正，意见不能覆盖用户保留范围或正式剧情。按原输出工具提交完整有效结果。
${
  canReviseCurrentShotSources(references)
    ? `状态修复必须改实际字段，不能只改 summary、purpose 或注释。审读 shotIndex 是最终播放顺序，不是修改前编号。下面的宿主映射中 currentShotIndex 才用于 revision/camera_patch 的 shotChanges.shotIndex；fullOrSplitShotIndex 用于 full/split 的 shots 数组位置，null 表示不是该类目标。不能直接拿重排或拆分后的审读编号去修改原镜。
${JSON.stringify(lastProposal === undefined ? [] : createShotReviewRepairIndexMap(lastProposal, references))}
revision：使用宿主映射的 currentShotIndex，在 shotChanges[].continuityStates 按 dimension 修改本镜 entryState/exitState（动作前/动作全部完成后），不是切点的前后。boundaries、sceneStartStates、sceneEndStates 全为空；未涉及的镜头/维度保持。审读 plan.continuityIntents 已按维度命名，直接使用维度名，不猜数组编号。连续入口用 entryFromPreviousExit=true，由宿主复用前镜最终出口并标记连续切接；不填写 transition。首镜明确 entryState；确实跳变时填写 entryState 和 entryCut=must_change，entryCut 只约束进入本镜的切点，不是本镜内部变化。场首或场尾变化不代表中间镜头自动修复。视线问题使用 shotChanges.eyelines 修改真实绑定，不能只写注释。full 的出口/入口分别通过对应切点与场首尾表达；split 只改两个子镜，使用 fullOrSplitShotIndex 局部位置。camera_patch 继续使用本镜 cameraEntryState/cameraExitState。
`
    : '整场修复仍使用当前简化 full 工具。审读 shotIndex 是 shots 数组从 0 开始的位置；直接修正这些镜头的实际字段。每镜 continuityStates 明确本镜动作开始前的 entryState 与动作完成后的 exitState；连续入口用 entryFromPreviousExit=true，不再提交 boundaries。不得用注释代替实际状态、视线或摄影修正。'
}
${feedback}
上一版工具输出（索引仍以原始正式上下文为准）：
${JSON.stringify(lastModelOutput)}`,
            validate: (output) => {
              try {
                if (localRepair !== null) output = localRepair.apply(output);
                localRepair = null;
                lastModelOutput = output;
                const compile = (candidate: unknown) =>
                  compileSceneShotModelOutput(
                    parseSceneShotToolOutput(candidate, canReviseCurrentShotSources(references)),
                    references,
                  );
                try {
                  lastProposal = compile(output);
                } catch (error) {
                  const repair = createShotCoverageBindingRepair({
                    candidate: output,
                    error:
                      error instanceof MissingShotContinuityError ? error.coverage?.error : error,
                    allowExistingRevision: canReviseCurrentShotSources(references),
                    coverageUnitCount: references.coverageUnits.length,
                    references,
                    sourcePrompt: execution.userPrompt,
                  });
                  const forced = repair?.forcedCorrections();
                  if (!forced || !repair) throw error;
                  output = repair.apply(forced);
                  lastModelOutput = output;
                  this.options.logger.info('production.scene-shot-coverage-forced-bindings', {
                    runId,
                    projectId,
                    patchesJson: JSON.stringify(forced.patches),
                  });
                  // Metadata completion does not waive continuity or semantic review.
                  lastProposal = compile(output);
                }
                return {
                  ok: true as const,
                  value: lastProposal,
                };
              } catch (error) {
                localValidationIssue =
                  error instanceof ZodError
                    ? zodValidationDetail(error)
                    : error instanceof Error
                      ? error.message
                      : '局部补丁未通过完整校验。';
                if (error instanceof ZodError) {
                  return {
                    detail: zodValidationDetail(error),
                    errorCode: 'MODEL_OUTPUT_SCHEMA_INVALID',
                    ok: false as const,
                  };
                }
                if (error instanceof ProductionShotError) {
                  localRepair =
                    createShotContinuityRepair({
                      candidate: output,
                      error,
                      allowExistingRevision: canReviseCurrentShotSources(references),
                      sourcePrompt: execution.userPrompt,
                    }) ??
                    createShotCoverageBindingRepair({
                      candidate: output,
                      error,
                      allowExistingRevision: canReviseCurrentShotSources(references),
                      coverageUnitCount: references.coverageUnits.length,
                      references,
                      sourcePrompt: execution.userPrompt,
                    }) ??
                    createShotStateDeclarationRepair({
                      candidate: output,
                      allowExistingRevision: canReviseCurrentShotSources(references),
                      sourcePrompt: execution.userPrompt,
                    });
                  return {
                    detail: error.message,
                    errorCode: 'MODEL_OUTPUT_GROUNDING_INVALID',
                    ok: false as const,
                  };
                }
                throw error;
              }
            },
          });
        },
        review: reviewShots,
        record: (content, review) => {
          lastReview = review;
          return this.#withRepository(projectId, (repository) =>
            repository.recordQualityReview({
              runId,
              content,
              review,
              reviewRuntimeRunIds,
              reviewId: randomUUID(),
              occurredAt: new Date().toISOString(),
            }),
          );
        },
      });
      if (grounded.kind === 'aborted') return;
      if (grounded.kind === 'failed') {
        throw new SceneShotExecutionError(grounded.errorCode, grounded.detail);
      }
      const content = grounded.value;
      await this.#withRepository(projectId, (repository) =>
        repository.completeRun({
          attemptId,
          auditId: randomUUID(),
          candidateId: randomUUID(),
          completedAt: new Date().toISOString(),
          content,
          eventId: randomUUID(),
          runId,
        }),
      );
    } catch (error) {
      const errorCode =
        error instanceof SceneShotExecutionError
          ? error.code
          : error instanceof ZodError
            ? 'AGENT_REQUEST_SCHEMA_INVALID'
            : 'AGENT_RUN_FAILED';
      const validationDetail =
        error instanceof SceneShotExecutionError
          ? error.validationDetail
          : error instanceof ZodError
            ? zodValidationDetail(error)
            : agentExecutionFailureDetail(error);
      await this.#withRepository(projectId, (repository) =>
        repository.failRun(runId, attemptId, errorCode, new Date().toISOString(), validationDetail),
      ).catch(() => undefined);
      this.options.logger.error('production.scene-shot-agent-run-failed', {
        errorCode,
        projectId,
        runId,
        ...(validationDetail !== undefined ? { validationDetail } : {}),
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
    action: (repository: SqliteSceneShotAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = SqliteSceneShotAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function reviewReadiness(
  candidate: SceneShotAgentCandidate | null,
  formal: ShotWorkspace,
): SceneShotCandidateReviewReadiness {
  if (candidate === null) return { state: 'none' };
  if (candidate.status !== 'pending') return { state: 'closed' };
  if (
    formal.upstream === null ||
    !sameProductionUpstream(candidate.upstream, formal.upstream, candidate.sceneRef.scriptSceneId)
  ) {
    return { reason: 'upstream_changed', state: 'stale' };
  }
  if (formal.sceneRef === null || formal.sceneRef.version !== candidate.sceneRef.version) {
    return { reason: 'scene_changed', state: 'stale' };
  }
  if (
    (formal.currentSequence?.shotSequenceVersionId ?? null) !== candidate.baseShotSequenceVersionId
  ) {
    return { reason: 'shot_baseline_changed', state: 'stale' };
  }
  return { state: 'actionable' };
}

function requireCredential(value: string | null): string {
  if (value === null) throw new SceneShotExecutionError('CREDENTIAL_REF_MISSING');
  return value;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

class SceneShotExecutionError extends Error {
  public constructor(
    public readonly code: string,
    public readonly validationDetail?: string,
  ) {
    super('Scene Shot Agent execution failed.');
  }
}
