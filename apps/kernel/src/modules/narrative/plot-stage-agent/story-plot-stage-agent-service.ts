import { createHash, randomUUID } from 'node:crypto';

import {
  plotPlanDraftSchema,
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  storyPlotStageProposalSchema,
  type ExecutableStoryPlotStageId,
  type DeliveryClassificationSelection,
  type NarrativeAdoptStoryPlotStageAgentCandidateRequest,
  type NarrativeCancelStoryPlotStageAgentRunRequest,
  type NarrativeRejectStoryPlotStageAgentCandidateRequest,
  type NarrativeStartStoryPlotStageAgentRunRequest,
  type PlotPlanVersion,
  type StoryPlotStageAgentRunIntent,
  type StoryPlotStageAgentAdoptionResult,
  type StoryPlotStageAgentWorkspace,
} from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import { z } from 'zod';

import type { AgentRuntimePort } from '../../../platform/agent-runtime/agent-runtime-port';
import type { NarrativePlotService } from '../application/narrative-plot-service';
import type { NarrativeService } from '../application/narrative-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { TemporalNarrativeGraphService } from '../application/temporal-graph-service';
import { NarrativeError } from '../domain/narrative';
import { storyCandidateReviewReadiness } from '../application/story-candidate-review-readiness';
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import { compilePlotStageContext } from './plot-stage-context-compiler';
import { applyEpisodeExpansionChangeSet } from './episode-plan-change-set';
import { createPlotStageOutputParameters } from './plot-stage-output-parameters';
import { normalizePlotStageModelOutput } from './plot-stage-output-normalizer';
import { projectPlotStageDecisions } from './plot-stage-workspace-projection';
import {
  applyValidatedScenePlanningChangeSet,
  normalizeScenePlanningProposalOrdinals,
} from './scene-plan-change-set';
import {
  SqlitePlotStageAgentRepository,
  type PlotStageAdoptionRecord,
  type PlotStageCandidateRecord,
} from './sqlite-plot-stage-agent-repository';

const TOOL_POLICY_VERSION = 'nos.tool-policy.story-plot-stage:v1';
const OUTPUT_CONTRACT_VERSION = 'nos.output.story-plot-stage:v7';
const EPISODE_OUTPUT_CONTRACT_VERSION = 'nos.output.story-plot-stage:episode-expansion:v1';
const presets = {
  plot_structure: {
    agent: 'nos.agent.plot-architect:v1',
    prompt: 'nos.prompt.plot-architect:v1',
  },
  scene_planning: {
    agent: 'nos.agent.scene-planner:v1',
    prompt: 'nos.prompt.scene-planner:v3',
  },
} as const;

export class StoryPlotStageAgentService {
  readonly #reconciled = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly narrative: NarrativeService;
      readonly plots: NarrativePlotService;
      readonly projectPolicy: {
        openProject(projectId: string): Promise<{
          readonly deliveryClassification: DeliveryClassificationSelection;
        }>;
      };
      readonly projectScopes: ProjectScopeResolver;
      readonly runtime: AgentRuntimePort;
      readonly workflows: StoryWorkflowService;
      readonly worldState: TemporalNarrativeGraphService;
    },
  ) {}

  public async start(
    input: NarrativeStartStoryPlotStageAgentRunRequest['payload'],
  ): Promise<StoryPlotStageAgentWorkspace> {
    await this.options.workflows.assertAgentStage(input.projectId, input.stageId);
    await this.#reconcile(input.projectId);
    const [overview, project] = await Promise.all([
      this.options.narrative.getOverview(input.projectId),
      this.options.projectPolicy.openProject(input.projectId),
    ]);
    if (overview === null)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative is not initialized.');
    assertIntentMatchesStage(input.stageId, input.intent);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      if (project.deliveryClassification.privacy === 'local-only')
        throw new NarrativeError('DEPENDENCY_ERROR', 'Project does not allow cloud Providers.');
    }
    const baseline = overview.currentStoryBaseline;
    const [ontology, plot, world, currentWorkspace] = await Promise.all([
      this.options.narrative.getOntology(input.projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
      this.options.worldState.getWorldState({
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        entityIds: [],
        projectId: input.projectId,
        realityFrameId: baseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: baseline.storyBaselineId,
        worldOrdinal: 2_147_483_647,
      }),
      this.getWorkspace(input.projectId, input.stageId),
    ]);
    if (input.stageId === 'scene_planning' && plot.currentVersion === null)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Scene planning requires a current Plot Plan.');
    assertIntentMatchesCurrentPlan(input.intent, plot.currentVersion);
    const intentHash = hash(
      JSON.stringify({
        baselineId: baseline.storyBaselineId,
        instruction: input.instruction,
        intent: input.intent ?? null,
        plotPlanVersionId: plot.currentVersion?.plotPlanVersionId ?? null,
        provider: input.provider,
        stageId: input.stageId,
      }),
    );
    const replay = await this.#repo(input.projectId, (repository) =>
      repository.replayStart(input.stageId, input.idempotencyKey, intentHash),
    );
    if (replay !== undefined) return replay;
    const compilation = compilePlotStageContext({
      deliveryClassification: project.deliveryClassification,
      instruction: input.instruction,
      ontology,
      overview,
      plot,
      stageId: input.stageId,
      workspace: currentWorkspace,
      world,
      ...(input.intent === undefined ? {} : { intent: input.intent }),
    });
    const preset = presets[input.stageId];
    const runId = randomUUID();
    await this.#repo(input.projectId, (repository) =>
      repository.prepareRun({
        agentPresetVersionId: preset.agent,
        basePlotPlanVersionId: plot.currentVersion?.plotPlanVersionId ?? null,
        baseStoryBaselineId: baseline.storyBaselineId,
        contextHash: compilation.contextHash,
        contextJson: compilation.contextJson,
        contextSnapshotId: randomUUID(),
        credentialRef: storyAgentProviderCredentialRef(input.provider),
        createdAt: new Date().toISOString(),
        dataOutboundApproved: storyAgentProviderUsesOutboundData(input.provider),
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        modelId: input.provider.modelId,
        reasoningEffort: input.provider.reasoningEffort,
        outputContractVersionId:
          input.intent?.kind === 'expand_episodes'
            ? EPISODE_OUTPUT_CONTRACT_VERSION
            : OUTPUT_CONTRACT_VERSION,
        promptHash: hash(`${compilation.systemPrompt}\n${compilation.userPrompt}`),
        promptTemplateVersionId: preset.prompt,
        providerBaseUrl: input.provider.baseUrl,
        providerId: input.provider.providerId,
        runId,
        stageId: input.stageId,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: TOOL_POLICY_VERSION,
        userPrompt: compilation.userPrompt,
        userMessageId: randomUUID(),
      }),
    );
    const task = this.#execute(input.projectId, runId).finally(() => this.#tasks.delete(runId));
    this.#tasks.set(runId, task);
    return this.getWorkspace(input.projectId, input.stageId);
  }

  public async getWorkspace(
    projectId: string,
    stageId: ExecutableStoryPlotStageId,
  ): Promise<StoryPlotStageAgentWorkspace> {
    await this.#reconcile(projectId);
    const { history, workspace } = await this.#repo(projectId, (repository) => ({
      history: repository.getCandidateHistory(stageId),
      workspace: repository.getWorkspace(stageId),
    }));
    let reviewReadiness = storyCandidateReviewReadiness(workspace.latestCandidate?.status ?? null);
    const latestCandidate = workspace.latestCandidate;
    if (latestCandidate?.status === 'pending') {
      const [overview, current, candidate] = await Promise.all([
        this.options.narrative.getOverview(projectId),
        this.options.plots.get({ plotPlanVersionId: null, projectId }),
        this.#repo(projectId, (repository) =>
          repository.getCandidate(latestCandidate.candidateId, stageId),
        ),
      ]);
      if (overview === null)
        throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative is not initialized.');
      reviewReadiness = storyCandidateReviewReadiness(
        latestCandidate.status,
        candidate.baseStoryBaselineId !== overview.currentStoryBaseline.storyBaselineId
          ? 'base_story_changed'
          : candidate.basePlotPlanVersionId !== (current.currentVersion?.plotPlanVersionId ?? null)
            ? 'base_plot_changed'
            : null,
      );
    }
    return {
      ...workspace,
      candidateHistory: [...history],
      decisions: [...projectPlotStageDecisions(history)],
      reviewReadiness,
    };
  }

  public async cancel(
    input: NarrativeCancelStoryPlotStageAgentRunRequest['payload'],
  ): Promise<StoryPlotStageAgentWorkspace> {
    const changed = await this.#repo(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!changed) throw new NarrativeError('CONFLICT', 'Plot Stage Agent run is not active.');
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId, input.stageId);
  }

  public async reject(
    input: NarrativeRejectStoryPlotStageAgentCandidateRequest['payload'],
  ): Promise<StoryPlotStageAgentWorkspace> {
    await this.#repo(input.projectId, (repository) =>
      repository.reject({
        auditId: randomUUID(),
        candidateId: input.candidateId,
        eventId: randomUUID(),
        idempotencyKey: input.idempotencyKey,
        occurredAt: new Date().toISOString(),
        stageId: input.stageId,
      }),
    );
    return this.getWorkspace(input.projectId, input.stageId);
  }

  public async adopt(
    input: NarrativeAdoptStoryPlotStageAgentCandidateRequest['payload'],
  ): Promise<StoryPlotStageAgentAdoptionResult> {
    await this.options.workflows.assertAgentStage(input.projectId, input.stageId);
    const replay = await this.#repo(input.projectId, (repository) =>
      repository.replayAdoption(input.candidateId, input.idempotencyKey),
    );
    const [overview, project] = await Promise.all([
      this.options.narrative.getOverview(input.projectId),
      this.options.projectPolicy.openProject(input.projectId),
    ]);
    if (overview === null)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative is not initialized.');
    const current = await this.options.plots.get({
      plotPlanVersionId: null,
      projectId: input.projectId,
    });
    const candidate = await this.#repo(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId, input.stageId),
    );
    if (
      replay === undefined &&
      (candidate.baseStoryBaselineId !== overview.currentStoryBaseline.storyBaselineId ||
        candidate.basePlotPlanVersionId !== (current.currentVersion?.plotPlanVersionId ?? null))
    ) {
      throw new NarrativeError('CONFLICT', 'Plot Stage candidate is stale.');
    }
    let proposedPlan;
    try {
      proposedPlan =
        candidate.content.stageId === 'scene_planning'
          ? applyValidatedScenePlanningChangeSet(
              requireCurrentPlotPlan(current.currentVersion),
              candidate.content,
            )
          : 'proposalKind' in candidate.content
            ? applyEpisodeExpansionChangeSet(
                requireCurrentPlotPlan(current.currentVersion),
                candidate.content,
                requireSeriesEpisodeDuration(project.deliveryClassification),
              )
            : candidate.content.plan;
    } catch (error) {
      this.options.logger.error('narrative.story-plot-stage-candidate-validation-failed', {
        candidateId: candidate.candidateId,
        diagnostic: proposalFailureDiagnostic(error) ?? null,
        projectId: input.projectId,
      });
      throw error;
    }
    let adoption =
      replay ??
      (await this.#repo(input.projectId, (repository) =>
        repository.beginAdoption({
          adoptionId: randomUUID(),
          candidate,
          commandIdempotencyKey: randomUUID(),
          createdAt: new Date().toISOString(),
          idempotencyKey: input.idempotencyKey,
        }),
      ));
    let plotPlan =
      adoption.resultPlotPlanVersionId === null
        ? null
        : (
            await this.options.plots.get({
              plotPlanVersionId: adoption.resultPlotPlanVersionId,
              projectId: input.projectId,
            })
          ).currentVersion;
    if (plotPlan === null) {
      const published = await this.#publish(
        input.projectId,
        overview,
        current.currentVersion,
        candidate,
        adoption,
        proposedPlan,
      ).catch((error: unknown) => {
        this.options.logger.error('narrative.story-plot-stage-candidate-adoption-failed', {
          candidateId: candidate.candidateId,
          diagnostic: proposalFailureDiagnostic(error) ?? null,
          projectId: input.projectId,
        });
        throw error;
      });
      plotPlan = published;
      await this.#repo(input.projectId, (repository) =>
        repository.completeAdoption({
          auditId: randomUUID(),
          candidateId: candidate.candidateId,
          completedAt: new Date().toISOString(),
          eventId: randomUUID(),
          plotPlanVersionId: published.plotPlanVersionId,
          stageId: candidate.stageId,
        }),
      );
      adoption = await this.#repo(input.projectId, (repository) =>
        repository.replayAdoption(input.candidateId, input.idempotencyKey),
      ).then((value) => {
        if (value === undefined)
          throw new NarrativeError('INTERNAL_ERROR', 'Adoption disappeared.');
        return value;
      });
    }
    if (adoption.status !== 'completed')
      throw new NarrativeError('INTERNAL_ERROR', 'Plot adoption did not complete.');
    return { plotPlan, workspace: await this.getWorkspace(input.projectId, input.stageId) };
  }

  public async close(): Promise<void> {
    for (const runId of this.#tasks.keys()) await this.options.runtime.cancel(runId);
    await Promise.allSettled(this.#tasks.values());
  }

  async #execute(projectId: string, runId: string): Promise<void> {
    try {
      const execution = await this.#repo(projectId, (repository) =>
        repository.startExecution(runId),
      );
      const isEpisodeExpansion =
        execution.outputContractVersionId === EPISODE_OUTPUT_CONTRACT_VERSION;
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
            outputTool: {
              description: isEpisodeExpansion
                ? 'Submit the next bounded Episode Contract expansion delta.'
                : execution.stageId === 'plot_structure'
                  ? 'Submit one complete reviewable PlotPlan proposal.'
                  : 'Submit one bounded reviewable Scene and Beat ChangeSet.',
              label: isEpisodeExpansion
                ? '提交分集扩展候选'
                : execution.stageId === 'plot_structure'
                  ? '提交剧情计划候选'
                  : '提交场景变更候选',
              name: 'submit_story_plot_stage_proposal',
              parameters: createPlotStageOutputParameters(
                execution.stageId,
                isEpisodeExpansion ? 'expand_episodes' : undefined,
              ),
            },
            runId,
            systemPrompt: execution.systemPrompt,
            userPrompt: execution.userPrompt,
          },
          requestId: randomUUID(),
        }),
      );
      if (!response.ok) throw new AgentFailure(response.error.code);
      if (response.result.stopReason === 'aborted') return;
      let content = storyPlotStageProposalSchema.parse(
        normalizePlotStageModelOutput(response.result.output, randomUUID),
      );
      if (content.stageId !== execution.stageId)
        throw new NarrativeError('VALIDATION_ERROR', 'Proposal stage does not match run stage.');
      if (content.stageId === 'plot_structure' && !('proposalKind' in content)) {
        plotPlanDraftSchema.parse(content.plan);
      }
      if (isEpisodeExpansion && !('proposalKind' in content)) {
        throw new NarrativeError('VALIDATION_ERROR', 'Episode expansion did not return a delta.');
      }
      if (content.stageId === 'scene_planning') {
        const basePlot = await this.options.plots.get({
          plotPlanVersionId: execution.basePlotPlanVersionId,
          projectId,
        });
        const currentPlan = requireCurrentPlotPlan(basePlot.currentVersion);
        content = normalizeScenePlanningProposalOrdinals(currentPlan, content);
        applyValidatedScenePlanningChangeSet(currentPlan, content);
      }
      await this.#repo(projectId, (repository) =>
        repository.completeRun({
          assistantMessage: assistantMessageFor(content),
          assistantMessageId: randomUUID(),
          auditId: randomUUID(),
          candidateId: randomUUID(),
          completedAt: new Date().toISOString(),
          content,
          eventId: randomUUID(),
          runId,
        }),
      );
    } catch (error) {
      await this.#repo(projectId, (repository) =>
        repository.failRun(runId, plotStageExecutionFailureCode(error), new Date().toISOString()),
      ).catch(() => undefined);
      this.options.logger.error('narrative.story-plot-stage-agent-run-failed', {
        diagnostic: proposalFailureDiagnostic(error) ?? null,
        projectId,
        runId,
      });
    }
  }

  #publish(
    projectId: string,
    overview: NonNullable<Awaited<ReturnType<NarrativeService['getOverview']>>>,
    current: Awaited<ReturnType<NarrativePlotService['get']>>['currentVersion'],
    candidate: PlotStageCandidateRecord,
    adoption: PlotStageAdoptionRecord,
    plan: ReturnType<typeof applyValidatedScenePlanningChangeSet>,
  ) {
    const baseline = overview.currentStoryBaseline;
    return this.options.plots.publish({
      branchId: baseline.mainBranchId,
      canonScopeId: baseline.canonScopeId,
      expectedCurrentPlotPlanVersionId: candidate.basePlotPlanVersionId,
      idempotencyKey: adoption.commandIdempotencyKey,
      plan,
      projectId,
      realityFrameId: baseline.mainRealityFrameId,
      reason: `采用${
        'proposalKind' in candidate.content
          ? '分集扩展'
          : candidate.stageId === 'plot_structure'
            ? '剧情结构'
            : '场景规划'
      }候选：${candidate.content.summary}`,
      storyBaselineId: baseline.storyBaselineId,
    });
  }

  async #reconcile(projectId: string): Promise<void> {
    if (this.#reconciled.has(projectId)) return;
    await this.#repo(projectId, (repository) =>
      repository.interruptActiveRuns(new Date().toISOString()),
    );
    this.#reconciled.add(projectId);
  }

  async #repo<T>(
    projectId: string,
    action: (repository: SqlitePlotStageAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqlitePlotStageAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function proposalFailureDiagnostic(error: unknown): string | undefined {
  if (error instanceof z.ZodError) {
    return error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('\n')
      .slice(0, 2_000);
  }
  if (error instanceof NarrativeError) return `${error.code}: ${error.message}`.slice(0, 2_000);
  return undefined;
}

function plotStageExecutionFailureCode(error: unknown): string {
  if (error instanceof AgentFailure) return error.code;
  if (error instanceof z.ZodError) return 'AGENT_OUTPUT_REJECTED';
  if (error instanceof NarrativeError && error.code === 'VALIDATION_ERROR') {
    return 'AGENT_OUTPUT_REJECTED';
  }
  return 'AGENT_RUN_FAILED';
}

function requireCurrentPlotPlan(
  current: Awaited<ReturnType<NarrativePlotService['get']>>['currentVersion'],
): NonNullable<Awaited<ReturnType<NarrativePlotService['get']>>['currentVersion']> {
  if (current === null) {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Scene planning requires a current Plot Plan.');
  }
  return current;
}

function requireSeriesEpisodeDuration(classification: DeliveryClassificationSelection): number {
  if (classification.structure.kind !== 'series') {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      'Episode expansion requires a series Delivery Classification.',
    );
  }
  return classification.structure.targetEpisodeDurationSeconds;
}

function assertIntentMatchesStage(
  stageId: ExecutableStoryPlotStageId,
  intent: StoryPlotStageAgentRunIntent | undefined,
): void {
  if (
    (intent?.kind === 'expand_episodes' && stageId !== 'plot_structure') ||
    (intent?.kind === 'plan_episode_scene' && stageId !== 'scene_planning')
  ) {
    throw new NarrativeError('VALIDATION_ERROR', 'Plot Agent intent does not match its stage.');
  }
}

function assertIntentMatchesCurrentPlan(
  intent: StoryPlotStageAgentRunIntent | undefined,
  current: PlotPlanVersion | null,
): void {
  if (intent === undefined) return;
  if (current === null) {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Episodic planning requires a current Plot Plan.');
  }
  if (
    intent.kind === 'expand_episodes' &&
    intent.targetEpisodeCount <= current.episodeContracts.length
  ) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      'Episode expansion target must exceed the current episode count.',
    );
  }
  if (
    intent.kind === 'plan_episode_scene' &&
    !current.episodeContracts.some(
      (episode) => episode.episodeContractId === intent.episodeContractId,
    )
  ) {
    throw new NarrativeError('NOT_FOUND', 'The requested Episode is not in the current Plot Plan.');
  }
}

function assistantMessageFor(content: z.infer<typeof storyPlotStageProposalSchema>): string {
  const decisionProposals = 'decisionProposals' in content ? (content.decisionProposals ?? []) : [];
  const decisionNote =
    decisionProposals.length === 0
      ? ''
      : `\n\n我同时列出了 ${decisionProposals.length} 个会改变剧情方向的决策，请在中间画布选择。`;
  const questionNote =
    content.openQuestions.length === 0
      ? ''
      : `\n\n还有 ${content.openQuestions.length} 个信息缺口需要后续确认。`;
  return `${content.summary}\n\n${content.rationale}${decisionNote}${questionNote}`;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function requireCredential(value: string | null): string {
  if (value === null) throw new AgentFailure('CREDENTIAL_REF_MISSING');
  return value;
}

class AgentFailure extends Error {
  public constructor(public readonly code: string) {
    super('Plot Stage Agent execution failed.');
  }
}
