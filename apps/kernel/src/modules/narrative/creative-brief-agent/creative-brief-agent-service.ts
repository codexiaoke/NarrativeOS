import { createHash, randomUUID } from 'node:crypto';

import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  creativeBriefAgentWorkspaceSchema,
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  type CreativeBriefAgentWorkspace,
  type CreativeBriefCandidateContent,
  type DeliveryClassificationVersion,
  type NarrativeAdoptCreativeBriefAgentCandidateRequest,
  type NarrativeCancelCreativeBriefAgentRunRequest,
  type NarrativeOverview,
  type NarrativeRejectCreativeBriefAgentCandidateRequest,
  type NarrativeStartCreativeBriefAgentRunRequest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { AgentRuntimePort } from '../../../platform/agent-runtime/agent-runtime-port';
import type { NarrativeService } from '../application/narrative-service';
import type { ProjectScopeResolver } from '../application/ports';
import { NarrativeError } from '../domain/narrative';
import type { StoryWorkflowService } from '../workflow/story-workflow-service';
import type { CreativeBriefResearchService } from '../creative-brief-research/creative-brief-research-service';
import { storyCandidateReviewReadiness } from '../application/story-candidate-review-readiness';
import {
  CREATIVE_BRIEF_AGENT_PRESET_VERSION_ID,
  CREATIVE_BRIEF_CONTEXT_POLICY_VERSION_ID,
  CREATIVE_BRIEF_OUTPUT_CONTRACT_VERSION_ID,
  CREATIVE_BRIEF_PROMPT_TEMPLATE_VERSION_ID,
  CREATIVE_BRIEF_RUNTIME_ADAPTER_VERSION,
  CREATIVE_BRIEF_SKILL_VERSION_ID,
  CREATIVE_BRIEF_TOOL_POLICY_VERSION_ID,
} from './creative-brief-agent-preset';
import { compileCreativeBriefContext } from './creative-brief-context-compiler';
import {
  CREATIVE_BRIEF_OUTPUT_TOOL,
  validateCreativeBriefCandidate,
} from './creative-brief-output-contract';
import { SqliteCreativeBriefAgentRepository } from './sqlite-creative-brief-agent-repository';
import { projectCreativeBriefDecisions } from './creative-brief-workspace-projection';

export class CreativeBriefAgentService {
  readonly #reconciledProjects = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly narrative: NarrativeService;
      readonly projectPolicy: {
        openProject(projectId: string): Promise<{
          readonly deliveryClassification: DeliveryClassificationVersion;
        }>;
      };
      readonly projectScopes: ProjectScopeResolver;
      readonly research: CreativeBriefResearchService;
      readonly runtime: AgentRuntimePort;
      readonly workflows: StoryWorkflowService;
    },
  ) {}

  public async start(
    input: NarrativeStartCreativeBriefAgentRunRequest['payload'],
  ): Promise<CreativeBriefAgentWorkspace> {
    await this.options.workflows.assertAgentStage(input.projectId, 'creative_brief');
    await this.#reconcile(input.projectId);
    const overview = await this.#requireOverview(input.projectId);
    const [project, classification] = await Promise.all([
      this.options.projectPolicy.openProject(input.projectId),
      this.options.narrative.getClassificationSnapshotData(input.projectId),
    ]);
    if (
      storyAgentProviderUsesOutboundData(input.provider) &&
      project.deliveryClassification.privacy === 'local-only'
    ) {
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Project privacy policy does not allow cloud Providers.',
      );
    }
    const currentWorkspace = await this.getWorkspace(input.projectId);
    const draftContext = {
      candidateHistory: currentWorkspace.candidateHistory,
      conversation: boundedConversation(currentWorkspace.messages),
      previousCandidate: currentWorkspace.latestCandidate?.content ?? null,
      researchDossier: currentWorkspace.researchDossier,
    };
    const compilation = compileCreativeBriefContext({
      conversation: draftContext.conversation,
      deliveryClassification: project.deliveryClassification,
      instruction: input.instruction,
      mode: overview.mode,
      narrative: classification,
      candidateHistory: draftContext.candidateHistory,
      previousCandidate: draftContext.previousCandidate,
      researchDossier: draftContext.researchDossier,
    });
    const baseClassificationVersionId =
      compilation.targetScope.currentClassification?.narrativeClassificationVersionId ?? null;
    const intentHash = createHash('sha256')
      .update(
        JSON.stringify({
          baseClassificationVersionId,
          contextHash: compilation.contextHash,
          instruction: input.instruction,
          provider: input.provider,
          targetCanonScopeId: compilation.targetScope.canonScope.canonScopeId,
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
        agentPresetVersionId: CREATIVE_BRIEF_AGENT_PRESET_VERSION_ID,
        baseClassificationVersionId,
        baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        branchId: overview.currentStoryBaseline.mainBranchId,
        canonScopeId: overview.targetCanon.canonScopeId,
        compiledPromptId: ids.compiledPromptId,
        contextContent: compilation.contextContent,
        contextHash: compilation.contextHash,
        contextPolicyVersionId: CREATIVE_BRIEF_CONTEXT_POLICY_VERSION_ID,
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
        outputContractVersionId: CREATIVE_BRIEF_OUTPUT_CONTRACT_VERSION_ID,
        promptHash: compilation.promptHash,
        promptTemplateVersionId: CREATIVE_BRIEF_PROMPT_TEMPLATE_VERSION_ID,
        providerBaseUrl: input.provider.baseUrl,
        providerId: input.provider.providerId,
        realityFrameId: overview.currentStoryBaseline.mainRealityFrameId,
        runId: ids.runId,
        skillVersionId: CREATIVE_BRIEF_SKILL_VERSION_ID,
        systemPrompt: compilation.systemPrompt,
        targetCanonScopeId: compilation.targetScope.canonScope.canonScopeId,
        toolPolicyVersionId: CREATIVE_BRIEF_TOOL_POLICY_VERSION_ID,
        userPrompt: compilation.userPrompt,
        userMessageId: ids.userMessageId,
        vocabularyReleaseId: classification.vocabularyRelease.vocabularyReleaseId,
      });
    });
    const task = this.#execute(input.projectId, ids.runId).finally(() => {
      this.#tasks.delete(ids.runId);
    });
    this.#tasks.set(ids.runId, task);
    this.options.logger.info('narrative.creative-brief-agent-run-prepared', {
      projectId: input.projectId,
      runId: ids.runId,
    });
    return this.getWorkspace(input.projectId);
  }

  public async getWorkspace(projectId: string): Promise<CreativeBriefAgentWorkspace> {
    await this.#reconcile(projectId);
    const { history, workspace } = await this.#withRepository(projectId, (repository) => ({
      history: repository.getCandidateHistory(),
      workspace: repository.getWorkspace(),
    }));
    const latestCandidate = workspace.latestCandidate;
    if (latestCandidate !== null) {
      await this.options.research.ensureCandidate(
        projectId,
        latestCandidate.candidateId,
        latestCandidate.content.briefAnalysis?.researchQuestions ?? [],
      );
    }
    const researchDossier =
      latestCandidate === null
        ? null
        : await this.options.research.getDossier(projectId, latestCandidate.candidateId);
    if (researchDossier?.status === 'queued' || researchDossier?.status === 'running') {
      this.options.research.kick(projectId);
    }
    let reviewReadiness = storyCandidateReviewReadiness(latestCandidate?.status ?? null);
    if (latestCandidate?.status === 'pending') {
      const [overview, classification] = await Promise.all([
        this.#requireOverview(projectId),
        this.options.narrative.getClassificationSnapshotData(projectId),
      ]);
      const targetScope = classification.scopes.find(
        ({ canonScope }) => canonScope.canonScopeId === overview.targetCanon.canonScopeId,
      );
      const currentClassificationVersionId =
        targetScope?.currentClassification?.narrativeClassificationVersionId ?? null;
      reviewReadiness = storyCandidateReviewReadiness(
        latestCandidate.status,
        latestCandidate.targetCanonScopeId !== overview.targetCanon.canonScopeId
          ? 'target_canon_changed'
          : latestCandidate.baseClassificationVersionId !== currentClassificationVersionId
            ? 'base_classification_changed'
            : null,
      );
    }
    return creativeBriefAgentWorkspaceSchema.parse({
      ...workspace,
      candidateHistory: history,
      decisions: projectCreativeBriefDecisions(history),
      researchDossier,
      reviewReadiness,
    });
  }

  public async cancel(
    input: NarrativeCancelCreativeBriefAgentRunRequest['payload'],
  ): Promise<CreativeBriefAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const cancelled = await this.#withRepository(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!cancelled) throw new NarrativeError('CONFLICT', 'Creative Brief Agent run is not active.');
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId);
  }

  public async reject(
    input: NarrativeRejectCreativeBriefAgentCandidateRequest['payload'],
  ): Promise<CreativeBriefAgentWorkspace> {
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
    input: NarrativeAdoptCreativeBriefAgentCandidateRequest['payload'],
  ): Promise<{ readonly workspace: CreativeBriefAgentWorkspace }> {
    await this.#reconcile(input.projectId);
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.getAdoptedClassificationVersionId(input.idempotencyKey, input.candidateId),
    );
    if (replay !== undefined) return { workspace: await this.getWorkspace(input.projectId) };
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidateForAdoption(input.candidateId),
    );
    if (candidate.status !== 'pending') {
      throw new NarrativeError('CONFLICT', 'Creative Brief candidate is not pending.');
    }
    const classification = await this.options.narrative.setClassification({
      canonScopeId: candidate.targetCanonScopeId,
      expectedCurrentVersionId: candidate.baseClassificationVersionId,
      idempotencyKey: input.idempotencyKey,
      projectId: input.projectId,
      reason: `采用 AI 创作设定候选：${candidate.content.summary}`.slice(0, 500),
      selection: candidate.content.selection,
      vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
    });
    await this.#withRepository(input.projectId, (repository) => {
      repository.recordAdoption({
        adoptionId: randomUUID(),
        auditId: randomUUID(),
        candidateId: input.candidateId,
        classificationVersionId: classification.narrativeClassificationVersionId,
        eventId: randomUUID(),
        idempotencyKey: input.idempotencyKey,
        occurredAt: new Date().toISOString(),
      });
    });
    return { workspace: await this.getWorkspace(input.projectId) };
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
          CREATIVE_BRIEF_RUNTIME_ADAPTER_VERSION,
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
          outputTool: CREATIVE_BRIEF_OUTPUT_TOOL,
          runId,
          systemPrompt: execution.systemPrompt,
          userPrompt: execution.userPrompt,
        },
        requestId: randomUUID(),
      });
      const response = await this.options.runtime.execute(request);
      if (!response.ok) throw new CreativeBriefExecutionError(response.error.code);
      if (response.result.stopReason === 'aborted') return;
      const content = validateCreativeBriefCandidate(response.result.output);
      const candidateId = randomUUID();
      await this.#withRepository(projectId, (repository) => {
        repository.completeRun({
          assistantMessage: formatAssistantMessage(content),
          assistantMessageId: randomUUID(),
          attemptId,
          auditId: randomUUID(),
          candidateId,
          completedAt: new Date().toISOString(),
          content,
          eventId: randomUUID(),
          runId,
        });
      });
      await this.options.research
        .ensureCandidate(projectId, candidateId, content.briefAnalysis?.researchQuestions ?? [])
        .catch(() => {
          this.options.logger.warn('narrative.creative-research-dossier-creation-failed', {
            candidateId,
            projectId,
          });
        });
    } catch (error) {
      const errorCode =
        error instanceof CreativeBriefExecutionError ? error.code : 'AGENT_RUN_FAILED';
      await this.#withRepository(projectId, (repository) => {
        repository.failRun(runId, attemptId, errorCode, new Date().toISOString());
      }).catch(() => undefined);
      this.options.logger.error('narrative.creative-brief-agent-run-failed', {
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
    action: (repository: SqliteCreativeBriefAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = await SqliteCreativeBriefAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

class CreativeBriefExecutionError extends Error {
  public constructor(public readonly code: string) {
    super(code);
  }
}

function requireCredentialRef(value: string | null): string {
  if (value === null)
    throw new NarrativeError('DEPENDENCY_ERROR', 'Cloud Provider credential is unavailable.');
  return value;
}

function boundedConversation(
  messages: readonly { readonly content: string; readonly role: 'assistant' | 'user' }[],
): readonly { readonly content: string; readonly role: 'assistant' | 'user' }[] {
  const result: { content: string; role: 'assistant' | 'user' }[] = [];
  let remaining = 12_000;
  for (const message of [...messages].reverse()) {
    if (remaining <= 0) break;
    const content = message.content.slice(0, remaining);
    result.unshift({ content, role: message.role });
    remaining -= content.length;
  }
  return result;
}

function formatAssistantMessage(content: CreativeBriefCandidateContent): string {
  const decision = content.decisionProposals?.[0];
  const researchCount = content.briefAnalysis?.researchQuestions.length ?? 0;
  const creativeSetting = content.creativeSetting;
  return [
    creativeSetting === undefined ? content.summary : `《${creativeSetting.workingTitle}》`,
    creativeSetting?.logline ?? content.rationale,
    '我已经根据这轮对话更新了中间的完整作品设定稿。你可以继续直接告诉我增加、修改或删除什么。',
    researchCount === 0
      ? null
      : `我整理了 ${researchCount} 个调研任务，正在后台自动查找真实来源。遇到证据不足或网络问题时我会反馈。`,
    decision === undefined
      ? content.openQuestions[0] === undefined
        ? null
        : `还有一项信息需要你补充：\n${content.openQuestions[0]}`
      : `我已经为一个会明显改变作品方向的问题准备了 ${decision.options.length} 个方案：\n${decision.question}\n请到“创作决策”直接选择，也可以在这里告诉我自定义方向。`,
  ]
    .filter((value): value is string => value !== null)
    .join('\n\n')
    .slice(0, 8_000);
}
