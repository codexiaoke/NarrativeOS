import { createHash, randomUUID } from 'node:crypto';

import {
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  type ExecutableStoryStageAgentStageId,
  type NarrativeAdoptStoryStageAgentCandidateRequest,
  type NarrativeCancelStoryStageAgentRunRequest,
  type NarrativeOverview,
  type NarrativeRejectStoryStageAgentCandidateRequest,
  type NarrativeStartStoryStageAgentRunRequest,
  type StoryStageAgentAdoptionResult,
  type StoryStageAgentProposal,
  type StoryStageAgentWorkspace,
} from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';

import type { AgentRuntimePort } from '../../../platform/agent-runtime/agent-runtime-port';
import type { NarrativePlotService } from '../application/narrative-plot-service';
import type { NarrativeService } from '../application/narrative-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { TemporalNarrativeGraphService } from '../application/temporal-graph-service';
import { NarrativeError } from '../domain/narrative';
import { storyCandidateReviewReadiness } from '../application/story-candidate-review-readiness';
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import { compileStageAgentContext } from './stage-context-compiler';
import {
  STAGE_AGENT_OUTPUT_CONTRACT_VERSION_ID,
  STAGE_AGENT_RUNTIME_ADAPTER_VERSION,
  STAGE_AGENT_TOOL_POLICY_VERSION_ID,
  stageAgentPreset,
} from './stage-agent-preset';
import { outputToolFor, validateStageProposal } from './stage-output-contract';
import {
  normalizeWorldProposal,
  normalizeStorylineStateDeltas,
  storylineProposalOntologyIssues,
  worldProposalOntologyIssues,
} from './stage-proposal-ontology-validator';
import { projectStoryStageDecisions } from './stage-workspace-projection';
import {
  SqliteStageAgentRepository,
  type AdoptionRecord,
  type StageAgentCandidateRecord,
} from './sqlite-stage-agent-repository';

export class StoryStageAgentService {
  readonly #reconciledProjects = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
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
      readonly workflows: StoryWorkflowService;
      readonly worldState: TemporalNarrativeGraphService;
    },
  ) {}

  public async start(
    input: NarrativeStartStoryStageAgentRunRequest['payload'],
  ): Promise<StoryStageAgentWorkspace> {
    await this.options.workflows.assertAgentStage(input.projectId, input.stageId);
    await this.#reconcile(input.projectId);
    const overview = await this.#requireOverview(input.projectId);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new NarrativeError(
          'DEPENDENCY_ERROR',
          'Project privacy policy does not allow cloud Providers.',
        );
      }
    }
    const intentHash = hash(
      JSON.stringify({
        baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        instruction: input.instruction,
        provider: input.provider,
        stageId: input.stageId,
      }),
    );
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.replayStart(input.stageId, input.idempotencyKey, intentHash),
    );
    if (replay !== undefined) return this.getWorkspace(input.projectId, input.stageId);
    const baseline = overview.currentStoryBaseline;
    const [ontology, plot, worldState, currentWorkspace] = await Promise.all([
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
    const compilation = compileStageAgentContext({
      candidateHistory: currentWorkspace.candidateHistory,
      conversation: boundedConversation(currentWorkspace.messages),
      instruction: input.instruction,
      ontology,
      overview,
      plot,
      previousCandidate:
        currentWorkspace.latestCandidate?.status === 'pending'
          ? currentWorkspace.latestCandidate.content
          : null,
      stageId: input.stageId,
      worldState,
    });
    const preset = stageAgentPreset(input.stageId);
    const ids = {
      compiledPromptId: randomUUID(),
      contextSnapshotId: randomUUID(),
      runId: randomUUID(),
      userMessageId: randomUUID(),
    };
    const createdAt = new Date().toISOString();
    const workspace = await this.#withRepository(input.projectId, (repository) => {
      repository.prepareRun({
        agentPresetVersionId: preset.agentPresetVersionId,
        baseStoryBaselineId: baseline.storyBaselineId,
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        compiledPromptId: ids.compiledPromptId,
        contextContent: compilation.contextContent,
        contextHash: compilation.contextHash,
        contextSnapshotId: ids.contextSnapshotId,
        credentialRef: storyAgentProviderCredentialRef(input.provider),
        createdAt,
        dataOutboundApproved: storyAgentProviderUsesOutboundData(input.provider),
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        modelId: input.provider.modelId,
        reasoningEffort: input.provider.reasoningEffort,
        ontologyReleaseId: baseline.ontologyVersionKey,
        outputContractVersionId: STAGE_AGENT_OUTPUT_CONTRACT_VERSION_ID,
        promptHash: compilation.promptHash,
        promptTemplateVersionId: preset.promptTemplateVersionId,
        providerBaseUrl: input.provider.baseUrl,
        providerId: input.provider.providerId,
        realityFrameId: baseline.mainRealityFrameId,
        runId: ids.runId,
        stageId: input.stageId,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: STAGE_AGENT_TOOL_POLICY_VERSION_ID,
        userPrompt: compilation.userPrompt,
        userMessageId: ids.userMessageId,
      });
      return repository.getWorkspace(input.stageId);
    });
    const task = this.#execute(input.projectId, ids.runId).finally(() =>
      this.#tasks.delete(ids.runId),
    );
    this.#tasks.set(ids.runId, task);
    this.options.logger.info('narrative.story-stage-agent-run-prepared', {
      projectId: input.projectId,
      runId: ids.runId,
      stageId: input.stageId,
    });
    return { ...workspace, decisions: currentWorkspace.decisions };
  }

  public async getWorkspace(
    projectId: string,
    stageId: ExecutableStoryStageAgentStageId,
  ): Promise<StoryStageAgentWorkspace> {
    await this.#reconcile(projectId);
    const workspace = await this.#withRepository(projectId, (repository) =>
      repository.getWorkspace(stageId),
    );
    let reviewReadiness = storyCandidateReviewReadiness(workspace.latestCandidate?.status ?? null);
    const latestCandidate = workspace.latestCandidate;
    if (latestCandidate?.status === 'pending') {
      const [overview, candidate] = await Promise.all([
        this.#requireOverview(projectId),
        this.#withRepository(projectId, (repository) =>
          repository.getCandidate(latestCandidate.candidateId, stageId),
        ),
      ]);
      reviewReadiness = storyCandidateReviewReadiness(
        latestCandidate.status,
        candidate.baseStoryBaselineId === overview.currentStoryBaseline.storyBaselineId
          ? null
          : 'base_story_changed',
      );
    }
    return {
      ...workspace,
      decisions: [...projectStoryStageDecisions(workspace.candidateHistory)],
      reviewReadiness,
    };
  }

  public async cancel(
    input: NarrativeCancelStoryStageAgentRunRequest['payload'],
  ): Promise<StoryStageAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const cancelled = await this.#withRepository(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!cancelled) throw new NarrativeError('CONFLICT', 'Stage Agent run is not active.');
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId, input.stageId);
  }

  public async reject(
    input: NarrativeRejectStoryStageAgentCandidateRequest['payload'],
  ): Promise<StoryStageAgentWorkspace> {
    await this.#reconcile(input.projectId);
    await this.#withRepository(input.projectId, (repository) =>
      repository.rejectCandidate({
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
    input: NarrativeAdoptStoryStageAgentCandidateRequest['payload'],
  ): Promise<StoryStageAgentAdoptionResult> {
    await this.#reconcile(input.projectId);
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.replayAdoption(input.candidateId, input.idempotencyKey),
    );
    if (replay?.status === 'completed' && replay.finalStoryBaselineId !== null) {
      return {
        changedRecordIds: [...replay.changedRecordIds],
        finalStoryBaselineId: replay.finalStoryBaselineId,
        workspace: await this.getWorkspace(input.projectId, input.stageId),
      };
    }
    await this.options.workflows.assertAgentStage(input.projectId, input.stageId);
    const overview = await this.#requireOverview(input.projectId);
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId, input.stageId),
    );
    const adoptionCandidate = {
      ...candidate,
      content: await this.#normalizeAndAssertProposalMatchesOntology(
        input.projectId,
        overview,
        candidate.content,
      ),
    };
    if (
      replay === undefined &&
      candidate.baseStoryBaselineId !== overview.currentStoryBaseline.storyBaselineId
    ) {
      throw new NarrativeError(
        'CONFLICT',
        'Stage Agent candidate is stale against the current Story Baseline.',
      );
    }
    let adoption =
      replay ??
      (await this.#withRepository(input.projectId, (repository) =>
        repository.beginAdoption({
          adoptionId: randomUUID(),
          candidate: adoptionCandidate,
          createdAt: new Date().toISOString(),
          idempotencyKey: input.idempotencyKey,
          steps: [],
        }),
      ));
    if (adoption.status !== 'completed') {
      adoption = await this.#executeAdoption(
        input.projectId,
        overview,
        adoptionCandidate,
        adoption,
      );
    }
    if (adoption.finalStoryBaselineId === null) {
      throw new NarrativeError(
        'INTERNAL_ERROR',
        'Stage Agent adoption did not produce a Story Baseline.',
      );
    }
    return {
      changedRecordIds: [...adoption.changedRecordIds],
      finalStoryBaselineId: adoption.finalStoryBaselineId,
      workspace: await this.getWorkspace(input.projectId, input.stageId),
    };
  }

  public async close(): Promise<void> {
    for (const runId of this.#tasks.keys()) await this.options.runtime.cancel(runId);
    await Promise.allSettled(this.#tasks.values());
  }

  async #execute(projectId: string, runId: string): Promise<void> {
    const attemptId = randomUUID();
    try {
      const execution = await this.#withRepository(projectId, (repository) =>
        repository.startAttempt(
          attemptId,
          runId,
          STAGE_AGENT_RUNTIME_ADAPTER_VERSION,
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
                      credentialRef: requireCredentialRef(execution.credentialRef),
                      kind: 'credential_ref',
                    },
              baseUrl: execution.providerBaseUrl,
              id: execution.modelId,
              providerId: execution.providerId,
              ...(execution.reasoningEffort == null
                ? {}
                : { reasoningEffort: execution.reasoningEffort }),
            },
            outputTool: outputToolFor(execution.stageId),
            runId,
            systemPrompt: execution.systemPrompt,
            userPrompt: execution.userPrompt,
          },
          requestId: randomUUID(),
        }),
      );
      if (!response.ok) throw new StageAgentExecutionError(response.error.code);
      if (response.result.stopReason === 'aborted') return;
      let content: StoryStageAgentProposal;
      try {
        content = validateStageProposal(execution.stageId, response.result.output);
      } catch (error) {
        throw new StageAgentExecutionError(
          'MODEL_OUTPUT_SCHEMA_INVALID',
          validationIssuePaths(error),
        );
      }
      const overview = await this.#requireOverview(projectId);
      content = await this.#normalizeAndAssertProposalMatchesOntology(projectId, overview, content);
      await this.#withRepository(projectId, (repository) =>
        repository.completeRun({
          assistantMessage: formatAssistantMessage(content),
          assistantMessageId: randomUUID(),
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
      const errorCode = error instanceof StageAgentExecutionError ? error.code : 'AGENT_RUN_FAILED';
      await this.#withRepository(projectId, (repository) =>
        repository.failRun(runId, attemptId, errorCode, new Date().toISOString()),
      ).catch(() => undefined);
      this.options.logger.error('narrative.story-stage-agent-run-failed', {
        errorCode,
        projectId,
        runId,
        validationIssuePaths:
          error instanceof StageAgentExecutionError ? error.validationIssuePaths.join(',') : '',
      });
    }
  }

  async #executeAdoption(
    projectId: string,
    overview: NarrativeOverview,
    candidate: StageAgentCandidateRecord,
    adoption: AdoptionRecord,
  ): Promise<AdoptionRecord> {
    if (candidate.content.stageId === 'world_building') {
      return this.#executeWorldAdoption(
        projectId,
        overview,
        candidate,
        candidate.content,
        adoption,
      );
    }
    return this.#executeStorylineAdoption(
      projectId,
      overview,
      candidate,
      candidate.content,
      adoption,
    );
  }

  async #executeStorylineAdoption(
    projectId: string,
    overview: NarrativeOverview,
    candidate: StageAgentCandidateRecord,
    proposal: Extract<StoryStageAgentProposal, { readonly stageId: 'storyline' }>,
    adoption: AdoptionRecord,
  ): Promise<AdoptionRecord> {
    const baseline = overview.currentStoryBaseline;
    const result = await this.options.worldState.applyStorylineChangeSet({
      branchId: baseline.mainBranchId,
      canonScopeId: baseline.canonScopeId,
      expectedStoryBaselineId: candidate.baseStoryBaselineId,
      idempotencyKey: adoption.adoptionId,
      projectId,
      proposal,
      realityFrameId: baseline.mainRealityFrameId,
      reason: `采用故事线候选：${proposal.summary}`,
    });
    await this.#withRepository(projectId, (repository) =>
      repository.completeAdoption({
        adoptionId: adoption.adoptionId,
        auditId: randomUUID(),
        candidateId: candidate.candidateId,
        changedRecordIds: result.changedRecordIds,
        completedAt: new Date().toISOString(),
        eventId: randomUUID(),
        finalStoryBaselineId: result.baseline.storyBaselineId,
        stageId: candidate.stageId,
      }),
    );
    return this.#withRepository(projectId, (repository) =>
      repository.getAdoption(candidate.candidateId),
    );
  }

  async #executeWorldAdoption(
    projectId: string,
    overview: NarrativeOverview,
    candidate: StageAgentCandidateRecord,
    proposal: Extract<StoryStageAgentProposal, { readonly stageId: 'world_building' }>,
    adoption: AdoptionRecord,
  ): Promise<AdoptionRecord> {
    const baseline = overview.currentStoryBaseline;
    const result = await this.options.worldState.applyWorldBuildingChangeSet({
      branchId: baseline.mainBranchId,
      canonScopeId: baseline.canonScopeId,
      expectedStoryBaselineId: candidate.baseStoryBaselineId,
      idempotencyKey: adoption.adoptionId,
      projectId,
      proposal,
      realityFrameId: baseline.mainRealityFrameId,
      reason: `采用人物与世界候选：${proposal.summary}`,
    });
    await this.#withRepository(projectId, (repository) =>
      repository.completeAdoption({
        adoptionId: adoption.adoptionId,
        auditId: randomUUID(),
        candidateId: candidate.candidateId,
        changedRecordIds: result.changedRecordIds,
        completedAt: new Date().toISOString(),
        eventId: randomUUID(),
        finalStoryBaselineId: result.baseline.storyBaselineId,
        stageId: candidate.stageId,
      }),
    );
    return this.#withRepository(projectId, (repository) =>
      repository.getAdoption(candidate.candidateId),
    );
  }

  async #normalizeAndAssertProposalMatchesOntology(
    projectId: string,
    overview: NarrativeOverview,
    proposal: StoryStageAgentProposal,
  ): Promise<StoryStageAgentProposal> {
    const baseline = overview.currentStoryBaseline;
    const [ontology, worldState, allBaselineAssertions] = await Promise.all([
      this.options.narrative.getOntology(projectId),
      this.options.worldState.getWorldState({
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: baseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: baseline.storyBaselineId,
        worldOrdinal: 2_147_483_647,
      }),
      this.options.worldState.getBaselineAssertions({
        projectId,
        storyBaselineId: baseline.storyBaselineId,
      }),
    ]);
    const baselineAssertions = allBaselineAssertions.filter(
      (assertion) =>
        assertion.branchId === baseline.mainBranchId &&
        assertion.canonScopeId === baseline.canonScopeId &&
        assertion.realityFrameId === baseline.mainRealityFrameId &&
        assertion.reviewStatus === 'accepted',
    );
    const normalization =
      proposal.stageId === 'storyline'
        ? normalizeStorylineStateDeltas(proposal, baselineAssertions)
        : normalizeWorldProposal(proposal, ontology, worldState);
    if (normalization.repairs.length > 0) {
      this.options.logger.info('narrative.story-stage-proposal-normalized', {
        projectId,
        repairCount: normalization.repairs.length,
        repairKinds: normalization.repairs.map(({ kind, reason }) => `${kind}:${reason}`).join(','),
      });
    }
    const normalizedProposal = normalization.proposal;
    const issues =
      normalizedProposal.stageId === 'world_building'
        ? worldProposalOntologyIssues(normalizedProposal, ontology, worldState)
        : storylineProposalOntologyIssues(
            normalizedProposal,
            ontology,
            worldState,
            baselineAssertions,
          );
    if (issues.length > 0) {
      throw new StageAgentExecutionError('MODEL_OUTPUT_ONTOLOGY_INVALID', issues.slice(0, 20));
    }
    return normalizedProposal;
  }

  async #reconcile(projectId: string): Promise<void> {
    if (this.#reconciledProjects.has(projectId)) return;
    await this.#withRepository(projectId, (repository) =>
      repository.interruptActiveRuns(new Date().toISOString()),
    );
    this.#reconciledProjects.add(projectId);
  }

  async #requireOverview(projectId: string): Promise<NarrativeOverview> {
    const overview = await this.options.narrative.getOverview(projectId);
    if (overview === null)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative is not initialized.');
    return overview;
  }

  async #withRepository<T>(
    projectId: string,
    action: (repository: SqliteStageAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteStageAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function boundedConversation(
  messages: StoryStageAgentWorkspace['messages'],
): readonly { readonly content: string; readonly role: 'assistant' | 'user' }[] {
  const selected: { readonly content: string; readonly role: 'assistant' | 'user' }[] = [];
  let length = 0;
  for (const message of [...messages].reverse()) {
    if (length + message.content.length > 12_000) break;
    selected.push({ content: message.content, role: message.role });
    length += message.content.length;
  }
  return selected.reverse();
}

function formatAssistantMessage(content: StoryStageAgentProposal): string {
  if (content.stageId === 'storyline') {
    return [
      content.summary,
      `我已经形成 ${content.events.length} 个新事件和 ${content.eventRevisions.length} 个事件修订，包含直接因果与状态变化，放在中间工作区等待你审阅。`,
      (content.decisionProposals?.length ?? 0) > 0
        ? `其中有 ${content.decisionProposals?.length ?? 0} 个会改变故事方向的决策，请直接选择。`
        : '当前没有必须由你选择的高影响分叉。',
    ].join('\n\n');
  }
  const decisionCount = content.decisionProposals?.length ?? 0;
  const dossierCount = content.entities.length + content.entityRevisions.length;
  const factCount = content.assertions.length + content.assertionEnds.length;
  return [
    content.summary,
    `我已经形成一份人物与世界变更候选：${dossierCount} 份新建或修改档案、${factCount} 条新增或终止事实。`,
    decisionCount > 0
      ? `其中有 ${decisionCount} 个会明显改变方向的创作决策，请在中间工作区直接选择。`
      : '当前没有必须由你选择的高影响分叉。',
  ].join('\n\n');
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

class StageAgentExecutionError extends Error {
  public constructor(
    public readonly code: string,
    public readonly validationIssuePaths: readonly string[] = [],
  ) {
    super('Story Stage Agent execution failed.');
  }
}

function validationIssuePaths(error: unknown): readonly string[] {
  if (typeof error !== 'object' || error === null || !('issues' in error)) return [];
  const issues = error.issues;
  if (!Array.isArray(issues)) return [];
  return issues.slice(0, 20).flatMap((issue) => {
    if (typeof issue !== 'object' || issue === null || !('path' in issue)) return [];
    const path = issue.path;
    if (!Array.isArray(path)) return [];
    return [path.map(String).join('.') || '<root>'];
  });
}

function requireCredentialRef(value: string | null): string {
  if (value === null) throw new StageAgentExecutionError('CREDENTIAL_REF_MISSING');
  return value;
}
