import { createHash, randomUUID } from 'node:crypto';

import {
  storyboardPanelAgentAdoptionResultSchema,
  storyboardPanelAgentProjectWorkspaceSchema,
  storyboardPanelAgentWorkspaceSchema,
  storyAgentProviderCredentialRef,
  storyAgentProviderUsesOutboundData,
  type ProductionAdoptStoryboardPanelAgentCandidateRequest,
  type ProductionCancelStoryboardPanelAgentRunRequest,
  type ProductionRejectStoryboardPanelAgentCandidateRequest,
  type ProductionStartStoryboardPanelAgentRunRequest,
  type StoryboardPanelAgentAdoptionResult,
  type StoryboardPanelAgentCandidate,
  type StoryboardPanelAgentProjectWorkspace,
  type StoryboardPanelAgentWorkspace,
  type StoryboardPanelCandidateReviewReadiness,
} from '@narrativeos/contracts';
import {
  AGENT_RUNTIME_EXECUTE_OPERATION,
  agentRuntimeExecuteRequestSchema,
} from '@narrativeos/contracts/internal';
import type { Logger } from '@narrativeos/diagnostics';
import { ZodError } from 'zod';

import type { AgentRuntimePort } from '../../../../platform/agent-runtime/agent-runtime-port';
import { agentExecutionFailureDetail } from '../../../../platform/agent-runtime/agent-execution-failure';
import {
  executeWithGroundingRepair,
  zodValidationDetail,
} from '../../../../platform/agent-runtime/grounded-output-repair';
import type { ProjectScopeResolver } from '../../directing/application/ports';
import type {
  StoryboardPanelAgentContextSource,
  StoryboardPanelsService,
} from '../application/storyboard-panels-service';
import { ProductionStoryboardError } from '../domain/storyboard-panels';
import { compileStoryboardPanelContext } from './storyboard-panel-context-compiler';
import {
  compileStoryboardPanelModelOutput,
  createStoryboardPanelOutputParameters,
  storyboardPanelModelOutputSchema,
  type StoryboardPanelReferenceContext,
} from './storyboard-panel-model-output';
import { SqliteStoryboardPanelAgentRepository } from './sqlite-storyboard-panel-agent-repository';

const AGENT_PRESET_VERSION = 'nos.agent.storyboard-panel-designer:v1';
const PROMPT_TEMPLATE_VERSION = 'nos.prompt.storyboard-panel-designer:v2';
const TOOL_POLICY_VERSION = 'nos.tool-policy.storyboard-panel-designer:v1';
const OUTPUT_CONTRACT_VERSION = 'nos.output.storyboard-panel-candidate:v2';
const RUNTIME_ADAPTER_VERSION = 'nos.runtime.dsh-subagent:v1';

export class StoryboardPanelAgentService {
  readonly #reconciledProjects = new Set<string>();
  readonly #tasks = new Map<string, Promise<void>>();

  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly panels: StoryboardPanelsService;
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
    input: ProductionStartStoryboardPanelAgentRunRequest['payload'],
  ): Promise<StoryboardPanelAgentWorkspace> {
    await this.#reconcile(input.projectId);
    if (storyAgentProviderUsesOutboundData(input.provider)) {
      const project = await this.options.projectPolicy.openProject(input.projectId);
      if (project.deliveryClassification.privacy === 'local-only') {
        throw new ProductionStoryboardError(
          'DEPENDENCY_ERROR',
          'Project privacy policy does not allow cloud Providers.',
        );
      }
    }
    const source = await this.options.panels.getStoryboardPanelAgentContext(
      input.projectId,
      input.scriptSceneId,
    );
    const compilation = compileStoryboardPanelContext({
      instruction: input.instruction,
      source,
    });
    const intentHash = hash(
      JSON.stringify({
        instruction: input.instruction,
        provider: input.provider,
        sceneRef: source.sequence.scriptSceneRef,
        upstream: compilation.upstream,
      }),
    );
    const replay = await this.#withRepository(input.projectId, (repository) =>
      repository.replayStart(input.idempotencyKey, intentHash),
    );
    if (replay) return this.getWorkspace(input.projectId, input.scriptSceneId);
    const runId = randomUUID();
    await this.#withRepository(input.projectId, (repository) =>
      repository.prepareRun({
        agentPresetVersionId: AGENT_PRESET_VERSION,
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
        scriptSceneId: source.sequence.scriptSceneRef.scriptSceneId,
        scriptSceneVersion: source.sequence.scriptSceneRef.version,
        systemPrompt: compilation.systemPrompt,
        toolPolicyVersionId: TOOL_POLICY_VERSION,
        upstream: compilation.upstream,
        userPrompt: compilation.userPrompt,
      }),
    );
    const task = this.#execute(input.projectId, runId, compilation.references).finally(() =>
      this.#tasks.delete(runId),
    );
    this.#tasks.set(runId, task);
    this.options.logger.info('production.storyboard-panel-agent-run-prepared', {
      projectId: input.projectId,
      runId,
      scriptSceneId: input.scriptSceneId,
    });
    return this.getWorkspace(input.projectId, input.scriptSceneId);
  }

  public async getWorkspace(
    projectId: string,
    scriptSceneId: string,
  ): Promise<StoryboardPanelAgentWorkspace> {
    await this.#reconcile(projectId);
    const stored = await this.#withRepository(projectId, (repository) =>
      repository.getWorkspace(scriptSceneId),
    );
    let formal: StoryboardPanelAgentContextSource | null = null;
    try {
      formal = await this.options.panels.getStoryboardPanelAgentContext(projectId, scriptSceneId);
    } catch (error) {
      this.options.logger.warn('production.storyboard-panel-agent-formal-context-unavailable', {
        errorCode: error instanceof ProductionStoryboardError ? error.code : 'UNKNOWN',
        projectId,
        scriptSceneId,
      });
    }
    return storyboardPanelAgentWorkspaceSchema.parse({
      ...stored,
      reviewReadiness: reviewReadiness(stored.latestCandidate, formal),
    });
  }

  public async listProjectWorkspaces(
    projectId: string,
    limit: number,
  ): Promise<StoryboardPanelAgentProjectWorkspace> {
    await this.#reconcile(projectId);
    const sceneIds = await this.#withRepository(projectId, (repository) =>
      repository.listSceneIdsWithReviewActivity(limit + 1),
    );
    const items: StoryboardPanelAgentWorkspace[] = [];
    for (const scriptSceneId of sceneIds.slice(0, limit)) {
      items.push(await this.getWorkspace(projectId, scriptSceneId));
    }
    return storyboardPanelAgentProjectWorkspaceSchema.parse({
      items,
      projectId,
      truncated: sceneIds.length > limit,
    });
  }

  public async cancel(
    input: ProductionCancelStoryboardPanelAgentRunRequest['payload'],
  ): Promise<StoryboardPanelAgentWorkspace> {
    await this.#reconcile(input.projectId);
    const scriptSceneId = await this.#withRepository(input.projectId, (repository) =>
      repository.getRunSceneId(input.runId),
    );
    const cancelled = await this.#withRepository(input.projectId, (repository) =>
      repository.cancelRun(input.runId, new Date().toISOString()),
    );
    if (!cancelled) {
      throw new ProductionStoryboardError('CONFLICT', 'Storyboard Panel Agent run is not active.');
    }
    await this.options.runtime.cancel(input.runId);
    return this.getWorkspace(input.projectId, scriptSceneId);
  }

  public async reject(
    input: ProductionRejectStoryboardPanelAgentCandidateRequest['payload'],
  ): Promise<StoryboardPanelAgentWorkspace> {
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
    input: ProductionAdoptStoryboardPanelAgentCandidateRequest['payload'],
  ): Promise<StoryboardPanelAgentAdoptionResult> {
    await this.#reconcile(input.projectId);
    const candidate = await this.#withRepository(input.projectId, (repository) =>
      repository.getCandidate(input.candidateId),
    );
    const versions = await this.options.panels.adoptStoryboardPanelAgentCandidate({
      candidate,
      idempotencyKey: input.idempotencyKey,
      projectId: input.projectId,
    });
    return storyboardPanelAgentAdoptionResultSchema.parse({
      ...versions,
      workspace: await this.getWorkspace(input.projectId, candidate.sceneRef.scriptSceneId),
    });
  }

  public async close(): Promise<void> {
    for (const runId of this.#tasks.keys()) await this.options.runtime.cancel(runId);
    await Promise.allSettled(this.#tasks.values());
  }

  async #execute(
    projectId: string,
    runId: string,
    references: StoryboardPanelReferenceContext,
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
      const grounded = await executeWithGroundingRepair({
        execute: (userPrompt) =>
          this.options.runtime.execute(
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
                  description:
                    'Submit one grounded, reviewable full-scene Storyboard Panel candidate.',
                  label: '提交分镜板候选',
                  name: 'submit_storyboard_panel_candidate',
                  parameters: createStoryboardPanelOutputParameters(),
                },
                runId,
                systemPrompt: execution.systemPrompt,
                userPrompt,
              },
              requestId: randomUUID(),
            }),
          ),
        userPrompt: execution.userPrompt,
        validate: (output) => {
          try {
            return {
              ok: true as const,
              value: compileStoryboardPanelModelOutput(
                storyboardPanelModelOutputSchema.parse(output),
                references,
              ),
            };
          } catch (error) {
            if (error instanceof ZodError) {
              return {
                detail: zodValidationDetail(error),
                errorCode: 'MODEL_OUTPUT_SCHEMA_INVALID',
                ok: false as const,
              };
            }
            if (error instanceof ProductionStoryboardError) {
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
      if (grounded.kind === 'aborted') return;
      if (grounded.kind === 'failed') {
        throw new StoryboardPanelExecutionError(grounded.errorCode, grounded.detail);
      }
      const proposal = grounded.value;
      await this.#withRepository(projectId, (repository) =>
        repository.completeRun({
          attemptId,
          auditId: randomUUID(),
          candidateId: randomUUID(),
          completedAt: new Date().toISOString(),
          eventId: randomUUID(),
          proposal,
          runId,
        }),
      );
    } catch (error) {
      const errorCode =
        error instanceof StoryboardPanelExecutionError ? error.code : 'AGENT_RUN_FAILED';
      const failureDetail =
        error instanceof StoryboardPanelExecutionError
          ? error.validationDetail
          : agentExecutionFailureDetail(error);
      await this.#withRepository(projectId, (repository) =>
        repository.failRun(runId, attemptId, errorCode, new Date().toISOString(), failureDetail),
      ).catch(() => undefined);
      this.options.logger.error('production.storyboard-panel-agent-run-failed', {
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
    action: (repository: SqliteStoryboardPanelAgentRepository) => T | Promise<T>,
  ): Promise<T> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const repository = SqliteStoryboardPanelAgentRepository.open(scope);
    try {
      return await action(repository);
    } finally {
      await repository.close();
    }
  }
}

function reviewReadiness(
  candidate: StoryboardPanelAgentCandidate | null,
  formal: StoryboardPanelAgentContextSource | null,
): StoryboardPanelCandidateReviewReadiness {
  if (candidate === null) return { state: 'none' };
  if (candidate.status !== 'pending') return { state: 'closed' };
  if (formal === null) return { reason: 'shot_baseline_changed', state: 'stale' };
  if (
    candidate.sceneRef.scriptSceneId !== formal.sequence.scriptSceneRef.scriptSceneId ||
    candidate.sceneRef.version !== formal.sequence.scriptSceneRef.version ||
    candidate.upstream.shotSequenceVersionId !== formal.sequence.shotSequenceVersionId ||
    !sameValues(candidate.upstream.shotPlanVersionIds, [
      ...new Set(formal.sequence.items.map((item) => item.shotPlanVersionId)),
    ])
  ) {
    return { reason: 'shot_baseline_changed', state: 'stale' };
  }
  if (
    candidate.upstream.baseTimingPlanVersionId !==
    (formal.currentTiming?.timingPlanVersionId ?? null)
  ) {
    return { reason: 'storyboard_baseline_changed', state: 'stale' };
  }
  if (formal.plans.some((plan) => !sameValue(plan.upstream, candidate.upstream.shotUpstream))) {
    return { reason: 'upstream_changed', state: 'stale' };
  }
  return { state: 'actionable' };
}

function sameValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function requireCredential(value: string | null): string {
  if (value === null) throw new StoryboardPanelExecutionError('CREDENTIAL_REF_MISSING');
  return value;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

class StoryboardPanelExecutionError extends Error {
  public constructor(
    public readonly code: string,
    public readonly validationDetail?: string,
  ) {
    super('Storyboard Panel Agent execution failed.');
  }
}
