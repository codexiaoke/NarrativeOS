import { createHash, randomUUID } from 'node:crypto';

import {
  screenplayAgentProposalSchema,
  storyAgentProviderCredentialRef,
  storyAgentProviderSchema,
  storyAgentProviderUsesOutboundData,
  type NarrativeAdoptScreenplayAgentCandidateRequest,
  type NarrativeCancelScreenplayGenerationBatchRequest,
  type NarrativeCancelScreenplayAgentRunRequest,
  type NarrativeRejectScreenplayAgentCandidateRequest,
  type NarrativeRetryScreenplayGenerationEntryRequest,
  type NarrativeStartScreenplayAgentRunRequest,
  type NarrativeStartScreenplayGenerationBatchRequest,
  type PlotPlanVersion,
  type ScreenplayAgentAdoptionResult,
  type ScreenplayAgentWorkspace,
  type StoryCandidateStaleReason,
} from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import { ZodError } from 'zod';

import type { AgentRuntimePort } from '../../../platform/agent-runtime/agent-runtime-port';
import type { NarrativePlotService } from '../application/narrative-plot-service';
import type { NarrativeService } from '../application/narrative-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { StructuredScriptService } from '../application/structured-script-service';
import { storyCandidateReviewReadiness } from '../application/story-candidate-review-readiness';
import type { TemporalNarrativeGraphService } from '../application/temporal-graph-service';
import { NarrativeError } from '../domain/narrative';
import type { StoryFinalizationService } from '../finalization/story-finalization-service';
import { compileScreenplayContext } from './screenplay-context-compiler';
import {
  normalizeScreenplayProposalStructure,
  validateGroundedScreenplayProposal,
} from './screenplay-grounding-validator';
import {
  compileScreenplayModelOutput,
  normalizeScreenplayModelOutput,
  screenplayModelOutputSchema,
} from './screenplay-model-output';
import { createScreenplayOutputParameters } from './screenplay-output-parameters';
import {
  SqliteScreenplayAgentRepository,
  type ScreenplayCandidateRecord,
} from './sqlite-screenplay-agent-repository';

const AGENT_PRESET_VERSION = 'nos.agent.screenplay-author:v1';
const PROMPT_TEMPLATE_VERSION = 'nos.prompt.screenplay-author:v1';
const TOOL_POLICY_VERSION = 'nos.tool-policy.screenplay-author:v1';
const OUTPUT_CONTRACT_VERSION = 'nos.output.screenplay-candidate:v1';

export class ScreenplayAgentService {
  readonly #reconciled = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();
  readonly #batchTasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly finalization: StoryFinalizationService;
      readonly logger: Logger;
      readonly narrative: NarrativeService;
      readonly plots: NarrativePlotService;
      readonly projectPolicy: {
        openProject(projectId: string): Promise<{
          readonly deliveryClassification: {
            readonly privacy: 'cloud-allowed' | 'hybrid' | 'local-only';
          };
        }>;
      };
      readonly projectScopes: ProjectScopeResolver;
      readonly runtime: AgentRuntimePort;
      readonly scripts: StructuredScriptService;
      readonly worldState: TemporalNarrativeGraphService;
    },
  ) {}

  public async start(
    input: NarrativeStartScreenplayAgentRunRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    await this.#reconcile(input.projectId);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new NarrativeError('DEPENDENCY_ERROR', 'Project does not allow cloud Providers.');
      }
    }
    const [overview, finalization, plot, ontology] = await Promise.all([
      this.options.narrative.getOverview(input.projectId),
      this.options.finalization.getWorkspace(input.projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
      this.options.narrative.getOntology(input.projectId),
    ]);
    if (overview === null)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative is not initialized.');
    if (ontology.state !== 'ready') {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative Ontology is not initialized.');
    }
    const handoff = finalization.currentHandoff;
    const currentPlot = plot.currentVersion;
    if (!finalization.handoffIsCurrent || handoff === null || currentPlot === null) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'A current Script Handoff is required.');
    }
    const baseline = overview.currentStoryBaseline;
    if (
      handoff.storyBaselineId !== baseline.storyBaselineId ||
      handoff.plotPlanVersionId !== currentPlot.plotPlanVersionId ||
      handoff.ontologyReleaseId !== ontology.binding.ontologyReleaseId
    ) {
      throw new NarrativeError(
        'CONFLICT',
        'Script Handoff no longer matches current story inputs.',
      );
    }
    const episode = requireEpisode(currentPlot, input.episodeContractId);
    if (episode.sceneContractIds.length === 0) {
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'The selected episode does not have planned scenes yet.',
      );
    }
    const narrativeRealizationId = await this.#repo(input.projectId, (repository) =>
      repository.getEpisodeBinding(episode.episodeContractId),
    );
    const [currentScript, currentWorkspace] = await Promise.all([
      narrativeRealizationId === null
        ? Promise.resolve(null)
        : this.options.scripts
            .get({
              narrativeRealizationId,
              projectId: input.projectId,
              structuredScriptVersionId: null,
            })
            .then((collection) => collection.items[0] ?? null),
      this.getWorkspace(input.projectId, episode.episodeContractId),
    ]);
    const world = await this.options.worldState.getWorldState({
      branchId: currentPlot.branchId,
      canonScopeId: currentPlot.canonScopeId,
      entityIds: [],
      projectId: input.projectId,
      realityFrameId: currentPlot.realityFrameId,
      reviewScope: 'accepted',
      storyBaselineId: baseline.storyBaselineId,
      worldOrdinal: 2_147_483_647,
    });
    const intentHash = hash(
      JSON.stringify({
        handoffId: handoff.scriptHandoffVersionId,
        episodeContractId: episode.episodeContractId,
        instruction: input.instruction,
        plotId: currentPlot.plotPlanVersionId,
        provider: input.provider,
        scriptId: currentScript?.structuredScriptVersionId ?? null,
      }),
    );
    const replay = await this.#repo(input.projectId, (repository) =>
      repository.replayStart(input.idempotencyKey, intentHash),
    );
    if (replay !== undefined) return replay;
    const compilation = compileScreenplayContext({
      currentScript,
      episode,
      handoff,
      instruction: input.instruction,
      ontology,
      overview,
      plot: currentPlot,
      workspace: currentWorkspace,
      world,
    });
    const runId = randomUUID();
    await this.#repo(input.projectId, (repository) =>
      repository.prepareRun({
        agentPresetVersionId: AGENT_PRESET_VERSION,
        basePlotPlanVersionId: currentPlot.plotPlanVersionId,
        baseScriptHandoffVersionId: handoff.scriptHandoffVersionId,
        baseStoryBaselineId: baseline.storyBaselineId,
        baseStructuredScriptVersionId: currentScript?.structuredScriptVersionId ?? null,
        contextHash: compilation.contextHash,
        contextJson: compilation.contextJson,
        contextSnapshotId: randomUUID(),
        createdAt: new Date().toISOString(),
        credentialRef: storyAgentProviderCredentialRef(input.provider),
        dataOutboundApproved: storyAgentProviderUsesOutboundData(input.provider),
        episodeContractId: episode.episodeContractId,
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        modelId: input.provider.modelId,
        reasoningEffort: input.provider.reasoningEffort,
        outputContractVersionId: OUTPUT_CONTRACT_VERSION,
        promptHash: hash(`${compilation.systemPrompt}\n${compilation.userPrompt}`),
        promptTemplateVersionId: PROMPT_TEMPLATE_VERSION,
        providerBaseUrl: input.provider.baseUrl,
        providerId: input.provider.providerId,
        runId,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: TOOL_POLICY_VERSION,
        userMessageId: randomUUID(),
        userPrompt: compilation.userPrompt,
      }),
    );
    const task = this.#execute(input.projectId, runId).finally(() => this.#tasks.delete(runId));
    this.#tasks.set(runId, task);
    return this.getWorkspace(input.projectId, episode.episodeContractId);
  }

  public async getWorkspace(
    projectId: string,
    requestedEpisodeContractId: string | null = null,
  ): Promise<ScreenplayAgentWorkspace> {
    await this.#reconcile(projectId);
    const plot = await this.options.plots.get({ plotPlanVersionId: null, projectId });
    const currentPlot = plot.currentVersion;
    const episodeContractId =
      currentPlot === null
        ? null
        : (requestedEpisodeContractId ??
          currentPlot.episodeContracts[0]?.episodeContractId ??
          null);
    if (currentPlot !== null && episodeContractId !== null) {
      requireEpisode(currentPlot, episodeContractId);
    }
    const workspace = await this.#repo(projectId, (repository) =>
      repository.getWorkspace(episodeContractId),
    );
    const projections = await this.#repo(projectId, (repository) =>
      repository.getEpisodeProjections(),
    );
    const episodes = (currentPlot?.episodeContracts ?? []).map((episode) => {
      const projection = projections.find(
        (candidate) => candidate.episodeContractId === episode.episodeContractId,
      );
      return {
        episodeContractId: episode.episodeContractId,
        episodeNumber: episode.episodeNumber,
        narrativeRealizationId: projection?.narrativeRealizationId ?? null,
        sceneContractIds: episode.sceneContractIds,
        seasonNumber: episode.seasonNumber,
        state: episodeState(episode.sceneContractIds.length, projection),
        structuredScriptVersionId: projection?.structuredScriptVersionId ?? null,
        title: episode.title,
      } as const;
    });
    const projectedWorkspace = { ...workspace, episodes };
    const latest = workspace.latestCandidate;
    if (latest?.status !== 'pending') {
      return {
        ...projectedWorkspace,
        reviewReadiness: storyCandidateReviewReadiness(latest?.status ?? null),
      };
    }
    if (episodeContractId === null) return projectedWorkspace;
    const narrativeRealizationId = await this.#repo(projectId, (repository) =>
      repository.getEpisodeBinding(episodeContractId),
    );
    const [candidate, overview, finalization, currentScript] = await Promise.all([
      this.#repo(projectId, (repository) => repository.getCandidate(latest.candidateId)),
      this.options.narrative.getOverview(projectId),
      this.options.finalization.getWorkspace(projectId),
      narrativeRealizationId === null
        ? Promise.resolve(null)
        : this.options.scripts
            .get({
              narrativeRealizationId,
              projectId,
              structuredScriptVersionId: null,
            })
            .then((collection) => collection.items[0] ?? null),
    ]);
    let staleReason: StoryCandidateStaleReason | null =
      finalization.currentHandoff?.scriptHandoffVersionId !==
        candidate.baseScriptHandoffVersionId || !finalization.handoffIsCurrent
        ? 'base_handoff_changed'
        : overview?.currentStoryBaseline.storyBaselineId !== candidate.baseStoryBaselineId
          ? 'base_story_changed'
          : currentPlot?.plotPlanVersionId !== candidate.basePlotPlanVersionId
            ? 'base_plot_changed'
            : (currentScript?.structuredScriptVersionId ?? null) !==
                candidate.baseStructuredScriptVersionId
              ? 'base_script_changed'
              : null;
    if (
      staleReason !== null &&
      finalization.handoffIsCurrent &&
      currentPlot !== null &&
      overview !== null &&
      (await this.#canRebaseCandidate({
        candidate,
        currentPlot,
        currentStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        currentStructuredScriptVersionId: currentScript?.structuredScriptVersionId ?? null,
        projectId,
      }))
    ) {
      staleReason = null;
    }
    return {
      ...projectedWorkspace,
      reviewReadiness: storyCandidateReviewReadiness(latest.status, staleReason),
    };
  }

  public async startGenerationBatch(
    input: NarrativeStartScreenplayGenerationBatchRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    await this.#reconcile(input.projectId);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new NarrativeError('DEPENDENCY_ERROR', 'Project does not allow cloud Providers.');
      }
    }
    const [overview, finalization, plot, projections, latestBatch] = await Promise.all([
      this.options.narrative.getOverview(input.projectId),
      this.options.finalization.getWorkspace(input.projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
      this.#repo(input.projectId, (repository) => repository.getEpisodeProjections()),
      this.#repo(input.projectId, (repository) => repository.getGenerationBatch()),
    ]);
    const currentPlot = plot.currentVersion;
    const handoff = finalization.currentHandoff;
    if (
      overview === null ||
      currentPlot === null ||
      handoff === null ||
      !finalization.handoffIsCurrent
    ) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'A current Script Handoff is required.');
    }
    const requestedIds = new Set(input.episodeContractIds);
    const selected = currentPlot.episodeContracts.filter((episode) => {
      if (requestedIds.size > 0 && !requestedIds.has(episode.episodeContractId)) return false;
      if (episode.sceneContractIds.length === 0) return false;
      const projection = projections.find(
        (candidate) => candidate.episodeContractId === episode.episodeContractId,
      );
      return (
        (projection?.structuredScriptVersionId === null ||
          projection?.structuredScriptVersionId === undefined) &&
        projection?.candidateStatus !== 'pending' &&
        projection?.runStatus !== 'running' &&
        projection?.runStatus !== 'prepared'
      );
    });
    if (requestedIds.size > 0 && selected.length !== requestedIds.size) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Some selected episodes are unplanned or already have screenplay work.',
      );
    }
    if (selected.length === 0) {
      throw new NarrativeError('CONFLICT', 'There are no remaining planned episodes to generate.');
    }
    const intentHash = hash(
      JSON.stringify({
        episodeContractIds: selected.map((episode) => episode.episodeContractId),
        handoffId: handoff.scriptHandoffVersionId,
        instruction: input.instruction,
        plotPlanVersionId: currentPlot.plotPlanVersionId,
        provider: input.provider,
      }),
    );
    const replay = await this.#repo(input.projectId, (repository) =>
      repository.replayGenerationBatch(input.idempotencyKey, intentHash),
    );
    if (replay === undefined && latestBatch?.status === 'needs_attention') {
      throw new NarrativeError(
        'CONFLICT',
        'Resolve or retry the previous screenplay generation batch before starting another.',
      );
    }
    const batchId = replay?.batchId ?? randomUUID();
    if (replay === undefined) {
      await this.#repo(input.projectId, (repository) =>
        repository.prepareGenerationBatch({
          basePlotPlanVersionId: currentPlot.plotPlanVersionId,
          baseScriptHandoffVersionId: handoff.scriptHandoffVersionId,
          baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
          batchId,
          createdAt: new Date().toISOString(),
          credentialRef: storyAgentProviderCredentialRef(input.provider),
          entries: selected.map((episode) => ({
            entryId: randomUUID(),
            episodeContractId: episode.episodeContractId,
          })),
          idempotencyKey: input.idempotencyKey,
          instruction: input.instruction,
          intentHash,
          modelId: input.provider.modelId,
          reasoningEffort: input.provider.reasoningEffort,
          providerBaseUrl: input.provider.baseUrl,
          providerId: input.provider.providerId,
        }),
      );
    }
    this.#scheduleBatch(input.projectId, batchId);
    return this.getWorkspace(input.projectId, selected[0]?.episodeContractId ?? null);
  }

  public async cancelGenerationBatch(
    input: NarrativeCancelScreenplayGenerationBatchRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    const runIds = await this.#repo(input.projectId, (repository) =>
      repository.cancelGenerationBatch(input.batchId, new Date().toISOString()),
    );
    await Promise.allSettled(runIds.map((runId) => this.options.runtime.cancel(runId)));
    return this.getWorkspace(input.projectId);
  }

  public async retryGenerationEntry(
    input: NarrativeRetryScreenplayGenerationEntryRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    const batchId = await this.#repo(input.projectId, (repository) =>
      repository.retryGenerationEntry(
        input.entryId,
        input.idempotencyKey,
        new Date().toISOString(),
      ),
    );
    this.#scheduleBatch(input.projectId, batchId);
    return this.getWorkspace(input.projectId);
  }

  public async cancel(
    input: NarrativeCancelScreenplayAgentRunRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    const changed = await this.#repo(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!changed) throw new NarrativeError('CONFLICT', 'Screenplay Agent run is not active.');
    await this.options.runtime.cancel(input.runId);
    const episodeContractId = await this.#repo(input.projectId, (repository) =>
      repository.getRunEpisode(input.runId),
    );
    return this.getWorkspace(input.projectId, episodeContractId);
  }

  public async reject(
    input: NarrativeRejectScreenplayAgentCandidateRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    await this.#repo(input.projectId, (repository) =>
      repository.reject({
        auditId: randomUUID(),
        candidateId: input.candidateId,
        eventId: randomUUID(),
        idempotencyKey: input.idempotencyKey,
        occurredAt: new Date().toISOString(),
      }),
    );
    const candidate = await this.#repo(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId),
    );
    return this.getWorkspace(input.projectId, candidate.episodeContractId);
  }

  public async adopt(
    input: NarrativeAdoptScreenplayAgentCandidateRequest['payload'],
  ): Promise<ScreenplayAgentAdoptionResult> {
    const replay = await this.#repo(input.projectId, (repository) =>
      repository.replayAdoption(input.candidateId, input.idempotencyKey),
    );
    const candidate = await this.#repo(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId),
    );
    const narrativeRealizationId = await this.#repo(input.projectId, (repository) =>
      repository.getEpisodeBinding(candidate.episodeContractId),
    );
    const [overview, finalization, plot, currentScript] = await Promise.all([
      this.options.narrative.getOverview(input.projectId),
      this.options.finalization.getWorkspace(input.projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
      narrativeRealizationId === null
        ? Promise.resolve(null)
        : this.options.scripts
            .get({
              narrativeRealizationId,
              projectId: input.projectId,
              structuredScriptVersionId: null,
            })
            .then((collection) => collection.items[0] ?? null),
    ]);
    if (overview === null || plot.currentVersion === null) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Current story inputs are unavailable.');
    }
    const currentPlot = plot.currentVersion;
    const currentStoryBaselineId = overview.currentStoryBaseline.storyBaselineId;
    const currentStructuredScriptVersionId = currentScript?.structuredScriptVersionId ?? null;
    const candidateIsCurrent =
      currentStoryBaselineId === candidate.baseStoryBaselineId &&
      finalization.currentHandoff?.scriptHandoffVersionId ===
        candidate.baseScriptHandoffVersionId &&
      finalization.handoffIsCurrent &&
      currentPlot.plotPlanVersionId === candidate.basePlotPlanVersionId &&
      currentStructuredScriptVersionId === candidate.baseStructuredScriptVersionId;
    const candidateCanRebase =
      replay === undefined &&
      !candidateIsCurrent &&
      finalization.handoffIsCurrent &&
      (await this.#canRebaseCandidate({
        candidate,
        currentPlot,
        currentStoryBaselineId,
        currentStructuredScriptVersionId,
        projectId: input.projectId,
      }));
    if (replay === undefined && !candidateIsCurrent && !candidateCanRebase) {
      throw new NarrativeError('CONFLICT', 'Screenplay candidate is stale.');
    }
    requireEpisode(currentPlot, candidate.episodeContractId);
    const adoption =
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
    let script =
      adoption.resultStructuredScriptVersionId === null
        ? null
        : ((
            await this.options.scripts.get({
              narrativeRealizationId: null,
              projectId: input.projectId,
              structuredScriptVersionId: adoption.resultStructuredScriptVersionId,
            })
          ).items[0] ?? null);
    if (script === null) {
      const savedScript = await this.options.scripts.save({
        branchId: currentPlot.branchId,
        canonScopeId: currentPlot.canonScopeId,
        expectedCurrentStructuredScriptVersionId: candidate.baseStructuredScriptVersionId,
        idempotencyKey: adoption.commandIdempotencyKey,
        narrativeRealizationId: currentScript?.narrativeRealizationId ?? null,
        plotPlanVersionId: currentPlot.plotPlanVersionId,
        projectId: input.projectId,
        realityFrameId: currentPlot.realityFrameId,
        reason: `采用剧本候选：${candidate.content.summary}`,
        script: candidate.content.script,
        storyBaselineId: currentStoryBaselineId,
      });
      await this.#repo(input.projectId, (repository) =>
        repository.bindEpisode({
          at: new Date().toISOString(),
          episodeContractId: candidate.episodeContractId,
          narrativeRealizationId: savedScript.narrativeRealizationId,
        }),
      );
      await this.#repo(input.projectId, (repository) =>
        repository.completeAdoption({
          auditId: randomUUID(),
          candidateId: candidate.candidateId,
          completedAt: new Date().toISOString(),
          eventId: randomUUID(),
          structuredScriptVersionId: savedScript.structuredScriptVersionId,
        }),
      );
      if (candidateCanRebase) {
        this.options.logger.info('narrative.screenplay-candidate-rebased', {
          candidateId: candidate.candidateId,
          fromPlotPlanVersionId: candidate.basePlotPlanVersionId,
          projectId: input.projectId,
          toPlotPlanVersionId: currentPlot.plotPlanVersionId,
        });
      }
      script = savedScript;
    }
    return {
      script,
      workspace: await this.getWorkspace(input.projectId, candidate.episodeContractId),
    };
  }

  async #canRebaseCandidate(input: {
    readonly candidate: ScreenplayCandidateRecord;
    readonly currentPlot: PlotPlanVersion;
    readonly currentStoryBaselineId: string;
    readonly currentStructuredScriptVersionId: string | null;
    readonly projectId: string;
  }): Promise<boolean> {
    if (
      input.candidate.baseStoryBaselineId !== input.currentStoryBaselineId ||
      input.candidate.baseStructuredScriptVersionId !== input.currentStructuredScriptVersionId
    ) {
      return false;
    }
    const episode = input.currentPlot.episodeContracts.find(
      (candidate) => candidate.episodeContractId === input.candidate.episodeContractId,
    );
    if (episode === undefined) return false;
    try {
      const world = await this.options.worldState.getWorldState({
        branchId: input.currentPlot.branchId,
        canonScopeId: input.currentPlot.canonScopeId,
        entityIds: [],
        projectId: input.projectId,
        realityFrameId: input.currentPlot.realityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: input.currentStoryBaselineId,
        worldOrdinal: 2_147_483_647,
      });
      validateGroundedScreenplayProposal(
        input.candidate.content,
        input.currentPlot,
        world,
        episode,
      );
      return true;
    } catch {
      return false;
    }
  }

  public async close(): Promise<void> {
    for (const runId of this.#tasks.keys()) await this.options.runtime.cancel(runId);
    await Promise.allSettled(this.#tasks.values());
    await Promise.allSettled(this.#batchTasks.values());
  }

  #scheduleBatch(projectId: string, batchId: string): void {
    if (this.#batchTasks.has(batchId)) return;
    const task = this.#runBatch(projectId, batchId)
      .catch((error: unknown) => {
        this.options.logger.error('narrative.screenplay-generation-batch-failed', {
          batchId,
          failureCode: screenplayExecutionFailureCode(error),
          projectId,
        });
      })
      .finally(() => this.#batchTasks.delete(batchId));
    this.#batchTasks.set(batchId, task);
  }

  async #runBatch(projectId: string, batchId: string): Promise<void> {
    for (;;) {
      const entry = await this.#repo(projectId, (repository) =>
        repository.claimGenerationEntry(batchId, new Date().toISOString()),
      );
      if (entry === null) return;
      try {
        const [overview, finalization, plot] = await Promise.all([
          this.options.narrative.getOverview(projectId),
          this.options.finalization.getWorkspace(projectId),
          this.options.plots.get({ plotPlanVersionId: null, projectId }),
        ]);
        if (
          overview?.currentStoryBaseline.storyBaselineId !== entry.baseStoryBaselineId ||
          finalization.currentHandoff?.scriptHandoffVersionId !==
            entry.baseScriptHandoffVersionId ||
          !finalization.handoffIsCurrent ||
          plot.currentVersion?.plotPlanVersionId !== entry.basePlotPlanVersionId
        ) {
          throw new AgentFailure('BATCH_INPUTS_CHANGED');
        }
        requireEpisode(plot.currentVersion, entry.episodeContractId);
        const provider = storyAgentProviderSchema.parse({
          baseUrl: entry.providerBaseUrl,
          ...(entry.credentialRef === null
            ? {}
            : {
                credentialRef: requireCredential(entry.credentialRef),
                dataOutboundApproved: true as const,
              }),
          modelId: entry.modelId,
          reasoningEffort: entry.reasoningEffort ?? undefined,
          providerId: entry.providerId,
        });
        const workspace = await this.start({
          episodeContractId: entry.episodeContractId,
          idempotencyKey: deterministicUuid(
            entry.entryId,
            `attempt:${String(entry.attemptCount + 1)}`,
          ),
          instruction: entry.instruction,
          projectId,
          provider,
        });
        const runId = workspace.activeRun?.runId;
        if (runId === undefined) throw new AgentFailure('BATCH_RUN_NOT_CREATED');
        await this.#repo(projectId, (repository) =>
          repository.attachGenerationRun({
            at: new Date().toISOString(),
            attemptId: randomUUID(),
            entryId: entry.entryId,
            runId,
          }),
        );
        const runTask = this.#tasks.get(runId);
        if (runTask !== undefined) await runTask;
        await this.#repo(projectId, (repository) =>
          repository.completeGenerationEntry(entry.entryId, new Date().toISOString()),
        );
      } catch (error) {
        const failureCode = screenplayExecutionFailureCode(error);
        await this.#repo(projectId, (repository) =>
          repository.failGenerationEntry(entry.entryId, failureCode, new Date().toISOString()),
        ).catch(() => undefined);
        this.options.logger.error('narrative.screenplay-generation-entry-failed', {
          batchId,
          entryId: entry.entryId,
          episodeContractId: entry.episodeContractId,
          failureCode,
          failureMessage: error instanceof Error ? error.message : String(error),
          failureName: error instanceof Error ? error.name : typeof error,
          projectId,
        });
      }
    }
  }

  async #execute(projectId: string, runId: string): Promise<void> {
    try {
      const execution = await this.#repo(projectId, (repository) =>
        repository.startExecution(runId),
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
            outputTool: {
              description: 'Submit one grounded, reviewable Structured Script candidate.',
              label: '提交剧本候选',
              name: 'submit_screenplay_candidate',
              parameters: createScreenplayOutputParameters(),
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
      const legacyProposal = screenplayAgentProposalSchema.safeParse(response.result.output);
      const content = normalizeScreenplayProposalStructure(
        legacyProposal.success
          ? legacyProposal.data
          : compileScreenplayModelOutput(
              screenplayModelOutputSchema.parse(
                normalizeScreenplayModelOutput(response.result.output),
              ),
            ),
      );
      const plot = await this.options.plots.get({
        plotPlanVersionId: execution.basePlotPlanVersionId,
        projectId,
      });
      if (plot.currentVersion === null) throw new AgentFailure('BASE_PLOT_NOT_FOUND');
      const lockedWorld = await this.options.worldState.getWorldState({
        branchId: plot.currentVersion.branchId,
        canonScopeId: plot.currentVersion.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: plot.currentVersion.realityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: execution.baseStoryBaselineId,
        worldOrdinal: 2_147_483_647,
      });
      const episode = requireEpisode(plot.currentVersion, execution.episodeContractId);
      validateGroundedScreenplayProposal(content, plot.currentVersion, lockedWorld, episode);
      await this.#repo(projectId, (repository) =>
        repository.completeRun({
          assistantMessage: `${content.summary}\n\n${content.rationale}`,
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
      const failureCode = screenplayExecutionFailureCode(error);
      await this.#repo(projectId, (repository) =>
        repository.failRun(runId, failureCode, new Date().toISOString()),
      ).catch(() => undefined);
      this.options.logger.error('narrative.screenplay-agent-run-failed', {
        failureCode,
        projectId,
        runId,
      });
    }
  }

  async #reconcile(projectId: string): Promise<void> {
    if (this.#reconciled.has(projectId)) return;
    const batchIds = await this.#repo(projectId, (repository) => {
      const at = new Date().toISOString();
      repository.interruptActiveRuns(at);
      return repository.reconcileGenerationBatches(at);
    });
    this.#reconciled.add(projectId);
    batchIds.forEach((batchId) => this.#scheduleBatch(projectId, batchId));
  }

  async #repo<T>(
    projectId: string,
    action: (repository: SqliteScreenplayAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteScreenplayAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function requireEpisode(
  plot: PlotPlanVersion,
  episodeContractId: string,
): PlotPlanVersion['episodeContracts'][number] {
  const episode = plot.episodeContracts.find(
    (candidate) => candidate.episodeContractId === episodeContractId,
  );
  if (episode === undefined) {
    throw new NarrativeError('NOT_FOUND', 'Episode is not in the current Plot Plan.');
  }
  return episode;
}

function episodeState(
  sceneCount: number,
  projection:
    | {
        readonly candidateStatus: string | null;
        readonly runStatus: string | null;
        readonly structuredScriptVersionId: string | null;
      }
    | undefined,
): 'draft' | 'failed' | 'generating' | 'planned' | 'reviewable' | 'unplanned' {
  if (projection?.candidateStatus === 'pending') return 'reviewable';
  if (projection?.runStatus === 'prepared' || projection?.runStatus === 'running') {
    return 'generating';
  }
  if (projection?.structuredScriptVersionId !== null && projection !== undefined) return 'draft';
  if (projection?.runStatus === 'failed' || projection?.runStatus === 'interrupted')
    return 'failed';
  return sceneCount === 0 ? 'unplanned' : 'planned';
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function deterministicUuid(namespace: string, value: string): string {
  const valueHash = createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 32);
  return `${valueHash.slice(0, 8)}-${valueHash.slice(8, 12)}-5${valueHash.slice(13, 16)}-8${valueHash.slice(17, 20)}-${valueHash.slice(20)}`;
}

function requireCredential(value: string | null): string {
  if (value === null) throw new AgentFailure('CREDENTIAL_REF_MISSING');
  return value;
}

class AgentFailure extends Error {
  public constructor(public readonly code: string) {
    super('Screenplay Agent execution failed.');
  }
}

function screenplayExecutionFailureCode(error: unknown): string {
  if (error instanceof AgentFailure) return error.code;
  if (error instanceof ZodError) return 'MODEL_OUTPUT_SCHEMA_INVALID';
  if (error instanceof NarrativeError) return 'MODEL_OUTPUT_GROUNDING_INVALID';
  return 'AGENT_RUN_FAILED';
}
