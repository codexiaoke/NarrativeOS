import { createHash, randomUUID } from 'node:crypto';

import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import {
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  type CreativeBriefAgentWorkspace,
  type NarrativeAdoptStoryAgentCandidateRequest,
  type NarrativeCancelStoryAgentRunRequest,
  type NarrativeRejectStoryAgentCandidateRequest,
  type NarrativeStartStoryAgentRunRequest,
  type NarrativeOverview,
  type StoryAgentWorkspace,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { AgentRuntimePort } from '../../../platform/agent-runtime/agent-runtime-port';
import type { NarrativePlotService } from '../application/narrative-plot-service';
import type { NarrativeService } from '../application/narrative-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { TemporalNarrativeGraphService } from '../application/temporal-graph-service';
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import { storyCandidateReviewReadiness } from '../application/story-candidate-review-readiness';
import { NarrativeError } from '../domain/narrative';
import {
  DSH_SUBAGENT_RUNTIME_ADAPTER_VERSION,
  STORY_ARCHITECT_AGENT_PRESET_VERSION_ID,
  STORY_ARCHITECT_CONTEXT_POLICY_VERSION_ID,
  STORY_ARCHITECT_PROMPT_TEMPLATE_VERSION_ID,
  STORY_ARCHITECT_SKILL_VERSION_ID,
  STORY_ARCHITECT_TOOL_POLICY_VERSION_ID,
  STORY_CORE_OUTPUT_CONTRACT_VERSION_ID,
} from './story-architect-preset';
import { compileStoryArchitectContext } from './story-context-compiler';
import {
  STORY_CORE_OUTPUT_TOOL,
  storyCoreInstructionQualityErrorCode,
  validateStoryCoreCandidate,
} from './story-output-contract';
import { SqliteStoryAgentRepository } from './sqlite-story-agent-repository';
import { projectStoryCoreDecisions } from './story-workspace-projection';

export class StoryAgentService {
  readonly #reconciledProjects = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly creativeBriefs: {
        getWorkspace(projectId: string): Promise<CreativeBriefAgentWorkspace>;
      };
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
      readonly worldState: TemporalNarrativeGraphService;
      readonly workflows: StoryWorkflowService;
    },
  ) {}

  public async start(
    input: NarrativeStartStoryAgentRunRequest['payload'],
  ): Promise<StoryAgentWorkspace> {
    await this.options.workflows.assertAgentStage(input.projectId, 'story_core');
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
    const [ontology, plot, worldState, classification, creativeBrief, currentWorkspace] =
      await Promise.all([
        this.options.narrative.getOntology(input.projectId),
        this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
        this.options.worldState.getWorldState({
          branchId: overview.currentStoryBaseline.mainBranchId,
          canonScopeId: overview.targetCanon.canonScopeId,
          entityIds: [],
          projectId: input.projectId,
          realityFrameId: overview.currentStoryBaseline.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
          worldOrdinal: 2_147_483_647,
        }),
        this.options.narrative.getClassificationSnapshotData(input.projectId),
        this.options.creativeBriefs.getWorkspace(input.projectId),
        this.getWorkspace(input.projectId),
      ]);
    const acceptedCreativeBrief =
      creativeBrief.candidateHistory.find(({ candidate }) => candidate.status === 'adopted')
        ?.candidate.content ?? null;
    const compilation = compileStoryArchitectContext({
      candidateHistory: currentWorkspace.candidateHistory,
      classification,
      conversation: boundedConversation(currentWorkspace.messages),
      creativeBrief: acceptedCreativeBrief,
      instruction: input.instruction,
      ontology,
      overview,
      plot,
      previousCandidate: currentWorkspace.latestCandidate?.content ?? null,
      researchDossier: creativeBrief.researchDossier,
      worldState,
    });
    const intentHash = createHash('sha256')
      .update(
        JSON.stringify({
          baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
          instruction: input.instruction,
          provider: input.provider,
        }),
      )
      .digest('hex');
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.replayStart(input.idempotencyKey, intentHash),
    );
    if (replay !== undefined) return this.getWorkspace(input.projectId);
    const ids = {
      compiledPromptId: randomUUID(),
      contextSnapshotId: randomUUID(),
      runId: randomUUID(),
      userMessageId: randomUUID(),
    };
    const createdAt = new Date().toISOString();
    await this.#withRepository(input.projectId, (repository) => {
      repository.prepareRun({
        agentPresetVersionId: STORY_ARCHITECT_AGENT_PRESET_VERSION_ID,
        baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        branchId: overview.currentStoryBaseline.mainBranchId,
        canonScopeId: overview.targetCanon.canonScopeId,
        compiledPromptId: ids.compiledPromptId,
        contextContent: compilation.contextContent,
        contextHash: compilation.contextHash,
        contextPolicyVersionId: STORY_ARCHITECT_CONTEXT_POLICY_VERSION_ID,
        contextSnapshotId: ids.contextSnapshotId,
        credentialRef: storyAgentProviderCredentialRef(input.provider),
        createdAt,
        dataOutboundApproved: storyAgentProviderUsesOutboundData(input.provider),
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        layersJson: JSON.stringify(compilation.layers),
        modelId: input.provider.modelId,
        reasoningEffort: input.provider.reasoningEffort,
        ontologyReleaseId: overview.currentStoryBaseline.ontologyVersionKey,
        outputContractVersionId: STORY_CORE_OUTPUT_CONTRACT_VERSION_ID,
        promptHash: compilation.promptHash,
        promptTemplateVersionId: STORY_ARCHITECT_PROMPT_TEMPLATE_VERSION_ID,
        providerBaseUrl: input.provider.baseUrl,
        providerId: input.provider.providerId,
        realityFrameId: overview.currentStoryBaseline.mainRealityFrameId,
        runId: ids.runId,
        skillVersionId: STORY_ARCHITECT_SKILL_VERSION_ID,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: STORY_ARCHITECT_TOOL_POLICY_VERSION_ID,
        userPrompt: compilation.userPrompt,
        userMessageId: ids.userMessageId,
      });
    });
    const task = this.#execute(input.projectId, ids.runId).finally(() => {
      this.#tasks.delete(ids.runId);
    });
    this.#tasks.set(ids.runId, task);
    this.options.logger.info('narrative.story-agent-run-prepared', {
      projectId: input.projectId,
      runId: ids.runId,
    });
    return this.getWorkspace(input.projectId);
  }

  public async getWorkspace(projectId: string): Promise<StoryAgentWorkspace> {
    await this.#reconcile(projectId);
    const { history, workspace } = await this.#withRepository(projectId, (repository) => ({
      history: repository.getCandidateHistory(),
      workspace: repository.getWorkspace(),
    }));
    let reviewReadiness = storyCandidateReviewReadiness(workspace.latestCandidate?.status ?? null);
    const latestCandidate = workspace.latestCandidate;
    if (latestCandidate?.status === 'pending') {
      const [overview, baseStoryBaselineId] = await Promise.all([
        this.#requireOverview(projectId),
        this.#withRepository(projectId, (repository) =>
          repository.getCandidateBaseStoryBaselineId(latestCandidate.candidateId),
        ),
      ]);
      reviewReadiness = storyCandidateReviewReadiness(
        latestCandidate.status,
        baseStoryBaselineId === overview.currentStoryBaseline.storyBaselineId
          ? null
          : 'base_story_changed',
      );
    }
    return {
      ...workspace,
      candidateHistory: [...history],
      decisions: [...projectStoryCoreDecisions(history)],
      reviewReadiness,
    };
  }

  public async cancel(
    input: NarrativeCancelStoryAgentRunRequest['payload'],
  ): Promise<StoryAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const cancelled = await this.#withRepository(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!cancelled) throw new NarrativeError('CONFLICT', 'Story Agent run is not active.');
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId);
  }

  public async reject(
    input: NarrativeRejectStoryAgentCandidateRequest['payload'],
  ): Promise<StoryAgentWorkspace> {
    await this.#reconcile(input.projectId);
    await this.#withRepository(input.projectId, (repository) => {
      repository.rejectCandidate({
        auditId: randomUUID(),
        candidateId: input.candidateId,
        eventId: randomUUID(),
        idempotencyKey: input.idempotencyKey,
        occurredAt: new Date().toISOString(),
      });
    });
    return this.getWorkspace(input.projectId);
  }

  public async adopt(
    input: NarrativeAdoptStoryAgentCandidateRequest['payload'],
  ): Promise<{ readonly narrative: NarrativeOverview; readonly workspace: StoryAgentWorkspace }> {
    await this.#reconcile(input.projectId);
    await this.#withRepository(input.projectId, (repository) => {
      repository.adoptCandidate({
        candidateId: input.candidateId,
        idempotencyKey: input.idempotencyKey,
        ids: {
          adoptionId: randomUUID(),
          auditId: randomUUID(),
          eventId: randomUUID(),
          occurredAt: new Date().toISOString(),
          storyBaselineId: randomUUID(),
          storyDesignVersionId: randomUUID(),
        },
      });
    });
    return {
      narrative: await this.#requireOverview(input.projectId),
      workspace: await this.getWorkspace(input.projectId),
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
          DSH_SUBAGENT_RUNTIME_ADAPTER_VERSION,
          new Date().toISOString(),
        ),
      );
      const request = agentRuntimeExecuteRequestSchema.parse({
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
          outputTool: STORY_CORE_OUTPUT_TOOL,
          runId,
          systemPrompt: execution.systemPrompt,
          userPrompt: execution.userPrompt,
        },
        requestId: randomUUID(),
      });
      const response = await this.options.runtime.execute(request);
      if (!response.ok) throw new StoryAgentExecutionError(response.error.code);
      if (response.result.stopReason === 'aborted') return;
      const content = validateStoryCoreCandidate(response.result.output);
      const qualityErrorCode = storyCoreInstructionQualityErrorCode(content, execution.instruction);
      if (qualityErrorCode !== null) throw new StoryAgentExecutionError(qualityErrorCode);
      await this.#withRepository(projectId, (repository) => {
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
        });
      });
    } catch (error) {
      const errorCode = error instanceof StoryAgentExecutionError ? error.code : 'AGENT_RUN_FAILED';
      await this.#withRepository(projectId, (repository) => {
        repository.failRun(runId, attemptId, errorCode, new Date().toISOString());
      }).catch(() => undefined);
      this.options.logger.error('narrative.story-agent-run-failed', {
        errorCode,
        projectId,
        runId,
      });
    }
  }

  async #reconcile(projectId: string): Promise<void> {
    if (this.#reconciledProjects.has(projectId)) return;
    await this.#withRepository(projectId, (repository) => {
      repository.interruptActiveRuns(new Date().toISOString());
    });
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
    action: (repository: SqliteStoryAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteStoryAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

class StoryAgentExecutionError extends Error {
  public constructor(public readonly code: string) {
    super('Story Agent execution failed.');
  }
}

function requireCredentialRef(credentialRef: string | null): string {
  if (credentialRef === null) throw new StoryAgentExecutionError('CREDENTIAL_REF_MISSING');
  return credentialRef;
}

function boundedConversation(
  messages: StoryAgentWorkspace['messages'],
): readonly { readonly content: string; readonly role: 'assistant' | 'user' }[] {
  const selected: { readonly content: string; readonly role: 'assistant' | 'user' }[] = [];
  let length = 0;
  for (const message of [...messages].reverse()) {
    if (length + message.content.length > 4_000) break;
    selected.push({ content: message.content, role: message.role });
    length += message.content.length;
  }
  return selected.reverse();
}

function formatAssistantMessage(content: {
  readonly decisionProposals?: readonly unknown[] | undefined;
  readonly logline: string;
  readonly openQuestions: readonly string[];
  readonly title: string;
}): string {
  const decisionCount = content.decisionProposals?.length ?? 0;
  const reviewSummary = [
    decisionCount > 0 ? `${decisionCount} 个创作决策` : null,
    content.openQuestions.length > 0 ? `${content.openQuestions.length} 个待确认问题` : null,
  ].filter((item): item is string => item !== null);
  return [
    `《${content.title}》`,
    content.logline,
    '我已经生成了一份完整的故事核心候选稿，放在中间工作区等待你审阅。',
    reviewSummary.length > 0
      ? `其中包含${reviewSummary.join('和')}。`
      : '当前没有必须由你确认的问题。',
  ].join('\n\n');
}
