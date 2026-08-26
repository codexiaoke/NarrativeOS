import { createHash, randomUUID } from 'node:crypto';

import {
  DEEPSEEK_CREDENTIAL_REF,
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
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import { compileStageAgentContext } from './stage-context-compiler';
import {
  STAGE_AGENT_OUTPUT_CONTRACT_VERSION_ID,
  STAGE_AGENT_RUNTIME_ADAPTER_VERSION,
  STAGE_AGENT_TOOL_POLICY_VERSION_ID,
  stageAgentPreset,
} from './stage-agent-preset';
import { outputToolFor, validateStageProposal } from './stage-output-contract';
import { worldProposalOntologyIssues } from './stage-proposal-ontology-validator';
import { projectWorldDecisions } from './stage-workspace-projection';
import {
  SqliteStageAgentRepository,
  type AdoptionRecord,
  type AdoptionStep,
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
    if (input.provider.providerId === 'deepseek') {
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
      previousCandidate: currentWorkspace.latestCandidate?.content ?? null,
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
        credentialRef:
          input.provider.providerId === 'deepseek' ? input.provider.credentialRef : null,
        createdAt,
        dataOutboundApproved: input.provider.providerId === 'deepseek',
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        modelId: input.provider.modelId,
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
    return {
      ...workspace,
      decisions:
        stageId === 'world_building' ? [...projectWorldDecisions(workspace.candidateHistory)] : [],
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
    await this.options.workflows.assertAgentStage(input.projectId, input.stageId);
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
    const overview = await this.#requireOverview(input.projectId);
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId, input.stageId),
    );
    await this.#assertProposalMatchesOntology(input.projectId, overview, candidate.content);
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
          candidate,
          createdAt: new Date().toISOString(),
          idempotencyKey: input.idempotencyKey,
          steps: createAdoptionSteps(candidate.content),
        }),
      ));
    if (adoption.status !== 'completed') {
      adoption = await this.#executeAdoption(input.projectId, overview, candidate, adoption);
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
                execution.providerId === 'deepseek'
                  ? {
                      credentialRef: requireCredentialRef(execution.credentialRef),
                      kind: 'credential_ref',
                    }
                  : { kind: 'none' },
              baseUrl: execution.providerBaseUrl,
              id: execution.modelId,
              providerId: execution.providerId,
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
      const content = validateStageProposal(execution.stageId, response.result.output);
      const overview = await this.#requireOverview(projectId);
      try {
        await this.#assertProposalMatchesOntology(projectId, overview, content);
      } catch (error) {
        if (error instanceof NarrativeError && error.code === 'VALIDATION_ERROR') {
          throw new StageAgentExecutionError('MODEL_OUTPUT_ONTOLOGY_INVALID');
        }
        throw error;
      }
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
      });
    }
  }

  async #executeAdoption(
    projectId: string,
    overview: NarrativeOverview,
    candidate: StageAgentCandidateRecord,
    adoption: AdoptionRecord,
  ): Promise<AdoptionRecord> {
    let currentBaselineId = latestBaseline(adoption);
    const proposedIds = new Map(
      adoption.steps
        .filter((step) => step.proposalKey !== null && step.resultRecordId !== null)
        .map((step) => [step.proposalKey as string, step.resultRecordId as string]),
    );
    for (const step of adoption.steps) {
      if (step.status === 'completed') continue;
      const result = await this.#executeAdoptionStep(
        projectId,
        overview,
        candidate.content,
        step,
        currentBaselineId,
        proposedIds,
      );
      currentBaselineId = result.storyBaselineId;
      if (step.proposalKey !== null) proposedIds.set(step.proposalKey, result.recordId);
      await this.#withRepository(projectId, (repository) =>
        repository.completeAdoptionStep({
          adoptionId: adoption.adoptionId,
          completedAt: new Date().toISOString(),
          resultRecordId: result.recordId,
          resultStoryBaselineId: result.storyBaselineId,
          stepIndex: step.stepIndex,
        }),
      );
    }
    const refreshed = await this.#withRepository(projectId, (repository) =>
      repository.getAdoption(candidate.candidateId),
    );
    const changedRecordIds = refreshed.steps.flatMap((step) =>
      step.resultRecordId === null ? [] : [step.resultRecordId],
    );
    await this.#withRepository(projectId, (repository) =>
      repository.completeAdoption({
        adoptionId: refreshed.adoptionId,
        auditId: randomUUID(),
        candidateId: candidate.candidateId,
        changedRecordIds,
        completedAt: new Date().toISOString(),
        eventId: randomUUID(),
        finalStoryBaselineId: latestBaseline(refreshed),
        stageId: candidate.stageId,
      }),
    );
    return this.#withRepository(projectId, (repository) =>
      repository.getAdoption(candidate.candidateId),
    );
  }

  async #assertProposalMatchesOntology(
    projectId: string,
    overview: NarrativeOverview,
    proposal: StoryStageAgentProposal,
  ): Promise<void> {
    if (proposal.stageId !== 'world_building') return;
    const baseline = overview.currentStoryBaseline;
    const [ontology, worldState] = await Promise.all([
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
    ]);
    const issues = worldProposalOntologyIssues(proposal, ontology, worldState);
    if (issues.length > 0) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        `人物与世界候选不符合锁定本体：${issues[0]} 请让 AI 重新生成。`,
      );
    }
  }

  async #executeAdoptionStep(
    projectId: string,
    overview: NarrativeOverview,
    proposal: StoryStageAgentProposal,
    step: AdoptionStep,
    expectedStoryBaselineId: string,
    proposedIds: ReadonlyMap<string, string>,
  ): Promise<{ readonly recordId: string; readonly storyBaselineId: string }> {
    const baseline = overview.currentStoryBaseline;
    if (proposal.stageId === 'world_building') {
      if (step.stepKind === 'create_entity') {
        const entity = proposal.entities[step.stepIndex];
        if (entity === undefined)
          throw new NarrativeError('INTERNAL_ERROR', 'World proposal entity step is missing.');
        const result = await this.options.worldState.createStoryEntity({
          aliases: entity.aliases,
          canonScopeId: baseline.canonScopeId,
          description: entity.description,
          displayName: entity.displayName,
          entityTypeId: entity.entityTypeId,
          expectedStoryBaselineId,
          idempotencyKey: step.commandIdempotencyKey,
          projectId,
          reason: `采用人物与世界候选：${proposal.summary}`,
        });
        if (result.changedEntity === null)
          throw new NarrativeError('INTERNAL_ERROR', 'Entity adoption result is missing.');
        return {
          recordId: result.changedEntity.storyEntityId,
          storyBaselineId: result.baseline.storyBaselineId,
        };
      }
      const assertionIndex = step.stepIndex - proposal.entities.length;
      const assertion = proposal.assertions[assertionIndex];
      if (assertion === undefined)
        throw new NarrativeError('INTERNAL_ERROR', 'World proposal assertion step is missing.');
      const result = await this.options.worldState.assertStoryFact({
        assertion:
          assertion.predicateKind === 'relation'
            ? {
                object: {
                  kind: 'entity',
                  storyEntityId: resolveEntityRef(assertion.object, proposedIds),
                },
                predicateDefinitionId: assertion.predicateDefinitionId,
                predicateKind: 'relation',
              }
            : {
                predicateDefinitionId: assertion.predicateDefinitionId,
                predicateKind: 'field',
                scalarValue: assertion.value,
              },
        assertionKind: 'author_decision',
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        confidence: 1,
        discourseRange: assertion.discourseRange,
        evidence: [{ kind: 'author_decision', note: `用户采用 Agent 候选：${proposal.rationale}` }],
        expectedStoryBaselineId,
        idempotencyKey: step.commandIdempotencyKey,
        projectId,
        realityFrameId: baseline.mainRealityFrameId,
        reason: `采用人物与世界事实：${proposal.summary}`,
        subject: {
          kind: 'entity',
          storyEntityId: resolveEntityRef(assertion.subject, proposedIds),
        },
        supersedesAssertionId: null,
        worldRange: assertion.worldRange,
      });
      if (result.changedAssertion === null)
        throw new NarrativeError('INTERNAL_ERROR', 'Assertion adoption result is missing.');
      return {
        recordId: result.changedAssertion.assertionId,
        storyBaselineId: result.baseline.storyBaselineId,
      };
    }
    const event = proposal.events[step.stepIndex];
    if (event === undefined)
      throw new NarrativeError('INTERNAL_ERROR', 'Storyline proposal event step is missing.');
    const result = await this.options.worldState.recordStoryEvent({
      branchId: baseline.mainBranchId,
      canonScopeId: baseline.canonScopeId,
      discourseRange: event.discourseRange,
      eventType: event.eventType,
      evidence: [{ kind: 'author_decision', note: event.evidenceNote }],
      expectedStoryBaselineId,
      idempotencyKey: step.commandIdempotencyKey,
      locationEntityId: event.location?.storyEntityId ?? null,
      participants: event.participants,
      projectId,
      realityFrameId: baseline.mainRealityFrameId,
      reason: `采用故事线候选：${proposal.summary}`,
      title: event.title,
      worldRange: event.worldRange,
    });
    if (result.changedEvent === null)
      throw new NarrativeError('INTERNAL_ERROR', 'Event adoption result is missing.');
    return {
      recordId: result.changedEvent.storyEventId,
      storyBaselineId: result.baseline.storyBaselineId,
    };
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
      `我已经生成 ${content.events.length} 个故事事件，放在中间工作区等待你审阅。`,
    ].join('\n\n');
  }
  const decisionCount = content.decisionProposals?.length ?? 0;
  return [
    content.summary,
    `我已经形成一份完整的人物与世界候选：${content.entities.length} 个实体、${content.assertions.length} 条关系或规则。`,
    decisionCount > 0
      ? `其中有 ${decisionCount} 个会明显改变方向的创作决策，请在中间工作区直接选择。`
      : '当前没有必须由你选择的高影响分叉。',
  ].join('\n\n');
}

function createAdoptionSteps(proposal: StoryStageAgentProposal) {
  if (proposal.stageId === 'world_building') {
    return [
      ...proposal.entities.map((entity, stepIndex) => ({
        commandIdempotencyKey: randomUUID(),
        proposalKey: entity.proposedEntityKey,
        stepIndex,
        stepKind: 'create_entity' as const,
      })),
      ...proposal.assertions.map((_assertion, index) => ({
        commandIdempotencyKey: randomUUID(),
        proposalKey: null,
        stepIndex: proposal.entities.length + index,
        stepKind: 'assert_fact' as const,
      })),
    ];
  }
  return proposal.events.map((_event, stepIndex) => ({
    commandIdempotencyKey: randomUUID(),
    proposalKey: null,
    stepIndex,
    stepKind: 'record_event' as const,
  }));
}

function resolveEntityRef(
  ref:
    | { readonly kind: 'existing'; readonly storyEntityId: string }
    | { readonly kind: 'proposed'; readonly proposedEntityKey: string },
  proposedIds: ReadonlyMap<string, string>,
): string {
  if (ref.kind === 'existing') return ref.storyEntityId;
  const id = proposedIds.get(ref.proposedEntityKey);
  if (id === undefined)
    throw new NarrativeError('INTERNAL_ERROR', 'Proposed entity reference is unresolved.');
  return id;
}

function latestBaseline(adoption: AdoptionRecord): string {
  return (
    [...adoption.steps].reverse().find((step) => step.resultStoryBaselineId !== null)
      ?.resultStoryBaselineId ?? adoption.fromStoryBaselineId
  );
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

class StageAgentExecutionError extends Error {
  public constructor(public readonly code: string) {
    super('Story Stage Agent execution failed.');
  }
}

function requireCredentialRef(value: string | null): string {
  if (value === null || value !== DEEPSEEK_CREDENTIAL_REF)
    throw new StageAgentExecutionError('CREDENTIAL_REF_MISSING');
  return value;
}
