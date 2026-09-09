import type { AiReasoningEffort } from '@narrativeos/contracts';
import path from 'node:path';

import {
  storyPlotStageAgentCandidateSchema,
  storyPlotStageAgentWorkspaceSchema,
  storyPlotStageProposalSchema,
  type ExecutableStoryPlotStageId,
  type StoryPlotStageAgentCandidateHistoryEntry,
  type StoryPlotStageAgentWorkspace,
  type StoryPlotStageProposal,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';

export interface PlotStagePreparedRun {
  readonly agentPresetVersionId: string;
  readonly basePlotPlanVersionId: string | null;
  readonly baseStoryBaselineId: string;
  readonly contextHash: string;
  readonly contextJson: string;
  readonly contextSnapshotId: string;
  readonly credentialRef: string | null;
  readonly createdAt: string;
  readonly dataOutboundApproved: boolean;
  readonly idempotencyKey: string;
  readonly instruction: string;
  readonly intentHash: string;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly outputContractVersionId: string;
  readonly promptHash: string;
  readonly promptTemplateVersionId: string;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly runId: string;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly systemPrompt: string;
  readonly toolPolicyVersionId: string;
  readonly userPrompt: string;
  readonly userMessageId: string;
}

export interface PlotStageExecutionRecord {
  readonly basePlotPlanVersionId: string | null;
  readonly credentialRef: string | null;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly outputContractVersionId: string;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface PlotStageCandidateRecord {
  readonly basePlotPlanVersionId: string | null;
  readonly baseStoryBaselineId: string;
  readonly candidateId: string;
  readonly content: StoryPlotStageProposal;
  readonly runId: string;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly status: 'adopted' | 'pending' | 'rejected';
}

export interface PlotStageAdoptionRecord {
  readonly adoptionId: string;
  readonly commandIdempotencyKey: string;
  readonly resultPlotPlanVersionId: string | null;
  readonly status: 'completed' | 'running';
}

interface PlotStageCandidateRow {
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
  readonly runId: string;
  readonly stageId: ExecutableStoryPlotStageId;
  readonly status: PlotStageCandidateRecord['status'];
}

interface PlotStageMessageRow {
  readonly candidateId: string | null;
  readonly content: string;
  readonly createdAt: string;
  readonly messageId: string;
  readonly role: 'assistant' | 'user';
  readonly runId: string;
}

export class SqlitePlotStageAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqlitePlotStageAgentRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0037_project_plot_stage_conversation');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Plot Stage Agent storage is unavailable.');
    }
    return new SqlitePlotStageAgentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public interruptActiveRuns(at: string): void {
    this.database
      .prepare(
        `UPDATE narrative_plot_stage_agent_runs SET status = 'interrupted',
        error_code = 'KERNEL_RESTARTED', completed_at = ?
        WHERE project_id = ? AND status IN ('prepared', 'running')`,
      )
      .run(at, this.projectId);
  }

  public getWorkspace(stageId: ExecutableStoryPlotStageId): StoryPlotStageAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT run_id AS runId, stage_id AS stageId,
        base_story_baseline_id AS baseStoryBaselineId,
        base_plot_plan_version_id AS basePlotPlanVersionId,
        context_snapshot_id AS contextSnapshotId,
        agent_preset_version_id AS agentPresetVersionId,
        prompt_template_version_id AS promptTemplateVersionId,
        provider_kind AS providerId, model_id AS modelId, status,
        attempt_count AS attemptCount, error_code AS errorCode,
        created_at AS createdAt, completed_at AS completedAt
        FROM narrative_plot_stage_agent_runs
        WHERE project_id = ? AND stage_id = ? ORDER BY created_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId, stageId);
    const candidate = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, run_id AS runId, stage_id AS stageId,
        content_json AS contentJson, status, created_at AS createdAt
        FROM narrative_plot_stage_agent_candidates
        WHERE project_id = ? AND stage_id = ? ORDER BY created_at DESC, candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId, stageId) as PlotStageCandidateRow | undefined;
    const messages = this.database
      .prepare(
        `SELECT message_id AS messageId, run_id AS runId, role, content,
        candidate_id AS candidateId, created_at AS createdAt
        FROM narrative_plot_stage_agent_messages
        WHERE project_id = ? AND stage_id = ?
        ORDER BY created_at ASC, message_id ASC LIMIT 100`,
      )
      .all(this.projectId, stageId) as PlotStageMessageRow[];
    return storyPlotStageAgentWorkspaceSchema.parse({
      activeRun: run ?? null,
      candidateHistory: [],
      decisions: [],
      latestCandidate:
        candidate === undefined
          ? null
          : {
              candidateId: candidate.candidateId,
              content: parseStoredProposal(candidate.contentJson),
              createdAt: candidate.createdAt,
              runId: candidate.runId,
              stageId: candidate.stageId,
              status: candidate.status,
            },
      messages,
      stageId,
    });
  }

  public getCandidateHistory(
    stageId: ExecutableStoryPlotStageId,
  ): readonly StoryPlotStageAgentCandidateHistoryEntry[] {
    const rows = this.database
      .prepare(
        `WITH candidate_history AS (
          SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
            candidate.stage_id AS stageId, candidate.content_json AS contentJson,
            candidate.status, candidate.created_at AS createdAt,
            message.content AS instruction,
            ROW_NUMBER() OVER (
              ORDER BY candidate.created_at ASC, candidate.candidate_id ASC
            ) AS revision
          FROM narrative_plot_stage_agent_candidates candidate
          LEFT JOIN narrative_plot_stage_agent_messages message
            ON message.run_id = candidate.run_id AND message.role = 'user'
          WHERE candidate.project_id = ? AND candidate.stage_id = ?
        )
        SELECT * FROM candidate_history ORDER BY revision DESC LIMIT 50`,
      )
      .all(this.projectId, stageId) as readonly (PlotStageCandidateRow & {
      readonly instruction: string | null;
      readonly revision: number;
    })[];
    return rows.map((row) => ({
      candidate: storyPlotStageAgentCandidateSchema.parse({
        candidateId: row.candidateId,
        content: parseStoredProposal(row.contentJson),
        createdAt: row.createdAt,
        runId: row.runId,
        stageId: row.stageId,
        status: row.status,
      }),
      instruction: row.instruction,
      revision: row.revision,
    }));
  }

  public replayStart(
    stageId: ExecutableStoryPlotStageId,
    idempotencyKey: string,
    intentHash: string,
  ): StoryPlotStageAgentWorkspace | undefined {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash FROM narrative_plot_stage_agent_runs
        WHERE project_id = ? AND stage_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, stageId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash)
      throw new NarrativeError('CONFLICT', 'Plot Stage Agent idempotency key was reused.');
    return this.getWorkspace(stageId);
  }

  public prepareRun(input: PlotStagePreparedRun): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO narrative_plot_stage_agent_runs (
        run_id, project_id, stage_id, base_story_baseline_id, base_plot_plan_version_id,
        context_snapshot_id, context_json, context_hash, agent_preset_version_id,
        prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
        system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url,
        reasoning_effort, model_id, credential_ref, data_outbound_approved, idempotency_key, intent_hash,
        status, attempt_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'prepared', 0, ?)`,
        )
        .run(
          input.runId,
          this.projectId,
          input.stageId,
          input.baseStoryBaselineId,
          input.basePlotPlanVersionId,
          input.contextSnapshotId,
          input.contextJson,
          input.contextHash,
          input.agentPresetVersionId,
          input.promptTemplateVersionId,
          input.toolPolicyVersionId,
          input.outputContractVersionId,
          input.systemPrompt,
          input.userPrompt,
          input.promptHash,
          input.providerId,
          input.providerBaseUrl,
          input.reasoningEffort ?? null,
          input.modelId,
          input.credentialRef,
          input.dataOutboundApproved ? 1 : 0,
          input.idempotencyKey,
          input.intentHash,
          input.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_plot_stage_agent_messages (
          message_id, project_id, stage_id, run_id, role, content, candidate_id, created_at
        ) VALUES (?, ?, ?, ?, 'user', ?, NULL, ?)`,
        )
        .run(
          input.userMessageId,
          this.projectId,
          input.stageId,
          input.runId,
          input.instruction,
          input.createdAt,
        );
    })();
  }

  public startExecution(runId: string): PlotStageExecutionRecord {
    const changed = this.database
      .prepare(
        `UPDATE narrative_plot_stage_agent_runs SET status = 'running', attempt_count = attempt_count + 1
        WHERE run_id = ? AND project_id = ? AND status = 'prepared'`,
      )
      .run(runId, this.projectId).changes;
    if (changed !== 1)
      throw new NarrativeError('CONFLICT', 'Plot Stage Agent run is not prepared.');
    return this.database
      .prepare(
        `SELECT stage_id AS stageId, base_plot_plan_version_id AS basePlotPlanVersionId,
        provider_kind AS providerId,
        provider_base_url AS providerBaseUrl, model_id AS modelId, reasoning_effort AS reasoningEffort,
        credential_ref AS credentialRef, system_prompt AS systemPrompt, user_prompt AS userPrompt
        , output_contract_version_id AS outputContractVersionId
        FROM narrative_plot_stage_agent_runs WHERE run_id = ?`,
      )
      .get(runId) as PlotStageExecutionRecord;
  }

  public completeRun(input: {
    readonly assistantMessage: string;
    readonly assistantMessageId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly completedAt: string;
    readonly content: StoryPlotStageProposal;
    readonly eventId: string;
    readonly runId: string;
  }): void {
    this.database.transaction(() => {
      const row = this.database
        .prepare(
          `SELECT stage_id AS stageId FROM narrative_plot_stage_agent_runs
          WHERE run_id = ? AND project_id = ? AND status = 'running'`,
        )
        .get(input.runId, this.projectId) as
        { readonly stageId: ExecutableStoryPlotStageId } | undefined;
      if (row === undefined) return;
      this.database
        .prepare(
          `INSERT INTO narrative_plot_stage_agent_candidates (
          candidate_id, run_id, project_id, stage_id, content_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          row.stageId,
          JSON.stringify(input.content),
          input.completedAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_plot_stage_agent_messages (
          message_id, project_id, stage_id, run_id, role, content, candidate_id, created_at
        ) VALUES (?, ?, ?, ?, 'assistant', ?, ?, ?)`,
        )
        .run(
          input.assistantMessageId,
          this.projectId,
          row.stageId,
          input.runId,
          input.assistantMessage,
          input.candidateId,
          input.completedAt,
        );
      this.database
        .prepare(
          `UPDATE narrative_plot_stage_agent_runs SET status = 'reviewable', completed_at = ?
          WHERE run_id = ?`,
        )
        .run(input.completedAt, input.runId);
      this.#event(
        input.auditId,
        input.eventId,
        row.stageId,
        'StoryPlotStageCandidateCreated',
        input.completedAt,
        { candidateId: input.candidateId, runId: input.runId },
      );
    })();
  }

  public failRun(runId: string, code: string, at: string): void {
    this.database
      .prepare(
        `UPDATE narrative_plot_stage_agent_runs SET status = 'failed', error_code = ?, completed_at = ?
        WHERE run_id = ? AND project_id = ? AND status IN ('prepared', 'running')`,
      )
      .run(code, at, runId, this.projectId);
  }

  public cancelRun(runId: string, at: string): boolean {
    return (
      this.database
        .prepare(
          `UPDATE narrative_plot_stage_agent_runs SET status = 'cancelled', completed_at = ?
          WHERE run_id = ? AND project_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(at, runId, this.projectId).changes === 1
    );
  }

  public getCandidate(
    candidateId: string,
    stageId: ExecutableStoryPlotStageId,
  ): PlotStageCandidateRecord {
    const row = this.database
      .prepare(
        `SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
        candidate.stage_id AS stageId, candidate.content_json AS contentJson,
        candidate.status, run.base_story_baseline_id AS baseStoryBaselineId,
        run.base_plot_plan_version_id AS basePlotPlanVersionId
        FROM narrative_plot_stage_agent_candidates candidate
        JOIN narrative_plot_stage_agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.candidate_id = ? AND candidate.project_id = ? AND candidate.stage_id = ?`,
      )
      .get(candidateId, this.projectId, stageId) as
      | {
          readonly basePlotPlanVersionId: string | null;
          readonly baseStoryBaselineId: string;
          readonly candidateId: string;
          readonly contentJson: string;
          readonly runId: string;
          readonly stageId: ExecutableStoryPlotStageId;
          readonly status: PlotStageCandidateRecord['status'];
        }
      | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Plot Stage candidate not found.');
    return {
      ...row,
      content: parseStoredProposal(row.contentJson),
    };
  }

  public reject(input: {
    readonly auditId: string;
    readonly candidateId: string;
    readonly eventId: string;
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly stageId: ExecutableStoryPlotStageId;
  }): void {
    this.database.transaction(() => {
      if (this.#replayReview(input.idempotencyKey, input.candidateId, 'reject')) return;
      const changed = this.database
        .prepare(
          `UPDATE narrative_plot_stage_agent_candidates SET status = 'rejected', reviewed_at = ?
          WHERE candidate_id = ? AND project_id = ? AND stage_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, input.candidateId, this.projectId, input.stageId).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Candidate is not pending.');
      this.#review(input.idempotencyKey, input.candidateId, 'reject', input.occurredAt);
      this.#event(
        input.auditId,
        input.eventId,
        input.stageId,
        'StoryPlotStageCandidateRejected',
        input.occurredAt,
        { candidateId: input.candidateId },
      );
    })();
  }

  public beginAdoption(input: {
    readonly adoptionId: string;
    readonly candidate: PlotStageCandidateRecord;
    readonly commandIdempotencyKey: string;
    readonly createdAt: string;
    readonly idempotencyKey: string;
  }): PlotStageAdoptionRecord {
    return this.database.transaction(() => {
      if (this.#replayReview(input.idempotencyKey, input.candidate.candidateId, 'adopt'))
        return this.#adoption(input.candidate.candidateId);
      const existing = this.database
        .prepare(
          `SELECT 1 FROM narrative_plot_stage_agent_adoptions
          WHERE project_id = ? AND candidate_id = ? AND status = 'running'`,
        )
        .get(this.projectId, input.candidate.candidateId);
      if (existing !== undefined) return this.#adoption(input.candidate.candidateId);
      if (input.candidate.status !== 'pending')
        throw new NarrativeError('CONFLICT', 'Candidate is not pending.');
      this.database
        .prepare(
          `INSERT INTO narrative_plot_stage_agent_adoptions (
          adoption_id, candidate_id, project_id, stage_id, idempotency_key,
          command_idempotency_key, status, from_plot_plan_version_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?)`,
        )
        .run(
          input.adoptionId,
          input.candidate.candidateId,
          this.projectId,
          input.candidate.stageId,
          input.idempotencyKey,
          input.commandIdempotencyKey,
          input.candidate.basePlotPlanVersionId,
          input.createdAt,
        );
      this.#review(input.idempotencyKey, input.candidate.candidateId, 'adopt', input.createdAt);
      return this.#adoption(input.candidate.candidateId);
    })();
  }

  public replayAdoption(
    candidateId: string,
    idempotencyKey: string,
  ): PlotStageAdoptionRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT 1 FROM narrative_plot_stage_agent_adoptions
        WHERE project_id = ? AND candidate_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, candidateId, idempotencyKey);
    return row === undefined ? undefined : this.#adoption(candidateId);
  }

  public completeAdoption(input: {
    readonly auditId: string;
    readonly candidateId: string;
    readonly completedAt: string;
    readonly eventId: string;
    readonly plotPlanVersionId: string;
    readonly stageId: ExecutableStoryPlotStageId;
  }): void {
    this.database.transaction(() => {
      const adoption = this.#adoption(input.candidateId);
      const changed = this.database
        .prepare(
          `UPDATE narrative_plot_stage_agent_adoptions SET status = 'completed',
          result_plot_plan_version_id = ?, completed_at = ?
          WHERE adoption_id = ? AND status = 'running'`,
        )
        .run(input.plotPlanVersionId, input.completedAt, adoption.adoptionId).changes;
      if (changed !== 1) return;
      this.database
        .prepare(
          `UPDATE narrative_plot_stage_agent_candidates SET status = 'adopted', reviewed_at = ?
          WHERE candidate_id = ? AND status = 'pending'`,
        )
        .run(input.completedAt, input.candidateId);
      this.#event(
        input.auditId,
        input.eventId,
        input.stageId,
        'StoryPlotStageCandidateAdopted',
        input.completedAt,
        { candidateId: input.candidateId, plotPlanVersionId: input.plotPlanVersionId },
      );
    })();
  }

  #adoption(candidateId: string): PlotStageAdoptionRecord {
    const row = this.database
      .prepare(
        `SELECT adoption_id AS adoptionId, command_idempotency_key AS commandIdempotencyKey,
        result_plot_plan_version_id AS resultPlotPlanVersionId, status
        FROM narrative_plot_stage_agent_adoptions WHERE candidate_id = ? AND project_id = ?`,
      )
      .get(candidateId, this.projectId) as PlotStageAdoptionRecord | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Plot Stage adoption not found.');
    return row;
  }

  #replayReview(key: string, candidateId: string, operation: 'adopt' | 'reject'): boolean {
    const row = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation FROM narrative_plot_stage_agent_review_commands
        WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(key, this.projectId) as
      { readonly candidateId: string; readonly operation: string } | undefined;
    if (row === undefined) return false;
    if (row.candidateId !== candidateId || row.operation !== operation)
      throw new NarrativeError('CONFLICT', 'Review idempotency key was reused.');
    return true;
  }

  #review(key: string, candidateId: string, operation: 'adopt' | 'reject', at: string): void {
    this.database
      .prepare(
        `INSERT INTO narrative_plot_stage_agent_review_commands (
        idempotency_key, project_id, candidate_id, operation, created_at
      ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(key, this.projectId, candidateId, operation, at);
  }

  #event(
    auditId: string,
    eventId: string,
    stageId: ExecutableStoryPlotStageId,
    eventType: string,
    at: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const json = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO narrative_plot_stage_agent_audit_log
        (audit_id, project_id, stage_id, event_type, occurred_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, stageId, eventType, at, json);
    this.database
      .prepare(
        `INSERT INTO narrative_plot_stage_agent_outbox
        (event_id, project_id, stage_id, event_type, occurred_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(eventId, this.projectId, stageId, eventType, at, json);
  }
}

function parseStoredProposal(contentJson: string) {
  const parsed = JSON.parse(contentJson) as unknown;
  if (
    typeof parsed === 'object' &&
    parsed !== null &&
    'stageId' in parsed &&
    parsed.stageId === 'scene_planning' &&
    'changeSet' in parsed &&
    typeof parsed.changeSet === 'object' &&
    parsed.changeSet !== null
  ) {
    const changeSet = parsed.changeSet as Record<string, unknown>;
    changeSet.removedSceneTreatmentIds ??= [];
    changeSet.sceneTreatmentUpserts ??= [];
  }
  return storyPlotStageProposalSchema.parse(parsed);
}
