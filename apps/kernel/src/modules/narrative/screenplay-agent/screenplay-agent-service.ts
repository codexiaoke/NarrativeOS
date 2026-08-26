import { createHash, randomUUID } from 'node:crypto';

import {
  DEEPSEEK_CREDENTIAL_REF,
  screenplayAgentProposalSchema,
  type NarrativeAdoptScreenplayAgentCandidateRequest,
  type NarrativeCancelScreenplayAgentRunRequest,
  type NarrativeRejectScreenplayAgentCandidateRequest,
  type NarrativeStartScreenplayAgentRunRequest,
  type ScreenplayAgentAdoptionResult,
  type ScreenplayAgentWorkspace,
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
  screenplayModelOutputSchema,
} from './screenplay-model-output';
import { createScreenplayOutputParameters } from './screenplay-output-parameters';
import { SqliteScreenplayAgentRepository } from './sqlite-screenplay-agent-repository';

const AGENT_PRESET_VERSION = 'nos.agent.screenplay-author:v1';
const PROMPT_TEMPLATE_VERSION = 'nos.prompt.screenplay-author:v1';
const TOOL_POLICY_VERSION = 'nos.tool-policy.screenplay-author:v1';
const OUTPUT_CONTRACT_VERSION = 'nos.output.screenplay-candidate:v1';

export class ScreenplayAgentService {
  readonly #reconciled = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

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
    if (input.provider.providerId === 'deepseek') {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new NarrativeError('DEPENDENCY_ERROR', 'Project does not allow cloud Providers.');
      }
    }
    const [overview, finalization, plot, scripts, ontology, currentWorkspace] = await Promise.all([
      this.options.narrative.getOverview(input.projectId),
      this.options.finalization.getWorkspace(input.projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
      this.options.scripts.get({
        narrativeRealizationId: null,
        projectId: input.projectId,
        structuredScriptVersionId: null,
      }),
      this.options.narrative.getOntology(input.projectId),
      this.getWorkspace(input.projectId),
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
    const currentScript = scripts.items[0] ?? null;
    const intentHash = hash(
      JSON.stringify({
        handoffId: handoff.scriptHandoffVersionId,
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
        credentialRef:
          input.provider.providerId === 'deepseek' ? input.provider.credentialRef : null,
        dataOutboundApproved: input.provider.providerId === 'deepseek',
        idempotencyKey: input.idempotencyKey,
        instruction: input.instruction,
        intentHash,
        modelId: input.provider.modelId,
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
    return this.getWorkspace(input.projectId);
  }

  public async getWorkspace(projectId: string): Promise<ScreenplayAgentWorkspace> {
    await this.#reconcile(projectId);
    const workspace = await this.#repo(projectId, (repository) => repository.getWorkspace());
    const latest = workspace.latestCandidate;
    if (latest?.status !== 'pending') {
      return {
        ...workspace,
        reviewReadiness: storyCandidateReviewReadiness(latest?.status ?? null),
      };
    }
    const [candidate, overview, finalization, plot, scripts] = await Promise.all([
      this.#repo(projectId, (repository) => repository.getCandidate(latest.candidateId)),
      this.options.narrative.getOverview(projectId),
      this.options.finalization.getWorkspace(projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId }),
      this.options.scripts.get({
        narrativeRealizationId: null,
        projectId,
        structuredScriptVersionId: null,
      }),
    ]);
    const staleReason =
      finalization.currentHandoff?.scriptHandoffVersionId !==
        candidate.baseScriptHandoffVersionId || !finalization.handoffIsCurrent
        ? 'base_handoff_changed'
        : overview?.currentStoryBaseline.storyBaselineId !== candidate.baseStoryBaselineId
          ? 'base_story_changed'
          : plot.currentVersion?.plotPlanVersionId !== candidate.basePlotPlanVersionId
            ? 'base_plot_changed'
            : (scripts.items[0]?.structuredScriptVersionId ?? null) !==
                candidate.baseStructuredScriptVersionId
              ? 'base_script_changed'
              : null;
    return {
      ...workspace,
      reviewReadiness: storyCandidateReviewReadiness(latest.status, staleReason),
    };
  }

  public async cancel(
    input: NarrativeCancelScreenplayAgentRunRequest['payload'],
  ): Promise<ScreenplayAgentWorkspace> {
    const changed = await this.#repo(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!changed) throw new NarrativeError('CONFLICT', 'Screenplay Agent run is not active.');
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId);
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
    return this.getWorkspace(input.projectId);
  }

  public async adopt(
    input: NarrativeAdoptScreenplayAgentCandidateRequest['payload'],
  ): Promise<ScreenplayAgentAdoptionResult> {
    const replay = await this.#repo(input.projectId, (repository) =>
      repository.replayAdoption(input.candidateId, input.idempotencyKey),
    );
    const [candidate, overview, finalization, plot, scripts] = await Promise.all([
      this.#repo(input.projectId, (repository) => repository.getCandidate(input.candidateId)),
      this.options.narrative.getOverview(input.projectId),
      this.options.finalization.getWorkspace(input.projectId),
      this.options.plots.get({ plotPlanVersionId: null, projectId: input.projectId }),
      this.options.scripts.get({
        narrativeRealizationId: null,
        projectId: input.projectId,
        structuredScriptVersionId: null,
      }),
    ]);
    const currentScript = scripts.items[0] ?? null;
    if (
      replay === undefined &&
      (overview?.currentStoryBaseline.storyBaselineId !== candidate.baseStoryBaselineId ||
        finalization.currentHandoff?.scriptHandoffVersionId !==
          candidate.baseScriptHandoffVersionId ||
        !finalization.handoffIsCurrent ||
        plot.currentVersion?.plotPlanVersionId !== candidate.basePlotPlanVersionId ||
        (currentScript?.structuredScriptVersionId ?? null) !==
          candidate.baseStructuredScriptVersionId)
    ) {
      throw new NarrativeError('CONFLICT', 'Screenplay candidate is stale.');
    }
    if (overview === null || plot.currentVersion === null) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Current story inputs are unavailable.');
    }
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
        branchId: plot.currentVersion.branchId,
        canonScopeId: plot.currentVersion.canonScopeId,
        expectedCurrentStructuredScriptVersionId: candidate.baseStructuredScriptVersionId,
        idempotencyKey: adoption.commandIdempotencyKey,
        narrativeRealizationId: currentScript?.narrativeRealizationId ?? null,
        plotPlanVersionId: candidate.basePlotPlanVersionId,
        projectId: input.projectId,
        realityFrameId: plot.currentVersion.realityFrameId,
        reason: `采用剧本候选：${candidate.content.summary}`,
        script: candidate.content.script,
        storyBaselineId: candidate.baseStoryBaselineId,
      });
      await this.#repo(input.projectId, (repository) =>
        repository.completeAdoption({
          auditId: randomUUID(),
          candidateId: candidate.candidateId,
          completedAt: new Date().toISOString(),
          eventId: randomUUID(),
          structuredScriptVersionId: savedScript.structuredScriptVersionId,
        }),
      );
      script = savedScript;
    }
    return { script, workspace: await this.getWorkspace(input.projectId) };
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
      const response = await this.options.runtime.execute(
        agentRuntimeExecuteRequestSchema.parse({
          operation: AGENT_RUNTIME_EXECUTE_OPERATION,
          payload: {
            model: {
              authentication:
                execution.providerId === 'deepseek'
                  ? {
                      credentialRef: requireCredential(execution.credentialRef),
                      kind: 'credential_ref',
                    }
                  : { kind: 'none' },
              baseUrl: execution.providerBaseUrl,
              id: execution.modelId,
              providerId: execution.providerId,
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
          : compileScreenplayModelOutput(screenplayModelOutputSchema.parse(response.result.output)),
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
      validateGroundedScreenplayProposal(content, plot.currentVersion, lockedWorld);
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
    await this.#repo(projectId, (repository) =>
      repository.interruptActiveRuns(new Date().toISOString()),
    );
    this.#reconciled.add(projectId);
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

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function requireCredential(value: string | null): string {
  if (value !== DEEPSEEK_CREDENTIAL_REF) throw new AgentFailure('CREDENTIAL_REF_MISSING');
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
