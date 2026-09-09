import type { AiReasoningEffort } from '@narrativeos/contracts';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  screenplayAgentCandidateSchema,
  screenplayAgentProposalSchema,
  screenplayAgentWorkspaceSchema,
  screenplayGenerationBatchSchema,
  type ScreenplayGenerationBatch,
  type ScreenplayAgentProposal,
  type ScreenplayAgentWorkspace,
} from '@narrativeos/contracts';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';

export interface ScreenplayPreparedRun {
  readonly agentPresetVersionId: string;
  readonly basePlotPlanVersionId: string;
  readonly baseScriptHandoffVersionId: string;
  readonly baseStoryBaselineId: string;
  readonly baseStructuredScriptVersionId: string | null;
  readonly contextHash: string;
  readonly contextJson: string;
  readonly contextSnapshotId: string;
  readonly createdAt: string;
  readonly credentialRef: string | null;
  readonly dataOutboundApproved: boolean;
  readonly episodeContractId: string;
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
  readonly systemPrompt: string;
  readonly toolPolicyVersionId: string;
  readonly userMessageId: string;
  readonly userPrompt: string;
}

export interface ScreenplayExecutionRecord {
  readonly basePlotPlanVersionId: string;
  readonly baseStoryBaselineId: string;
  readonly credentialRef: string | null;
  readonly episodeContractId: string;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface ScreenplayCandidateRecord {
  readonly basePlotPlanVersionId: string;
  readonly baseScriptHandoffVersionId: string;
  readonly baseStoryBaselineId: string;
  readonly baseStructuredScriptVersionId: string | null;
  readonly candidateId: string;
  readonly content: ScreenplayAgentProposal;
  readonly episodeContractId: string;
  readonly runId: string;
  readonly status: 'adopted' | 'pending' | 'rejected';
}

export interface ScreenplayAdoptionRecord {
  readonly adoptionId: string;
  readonly commandIdempotencyKey: string;
  readonly resultStructuredScriptVersionId: string | null;
  readonly status: 'completed' | 'running';
}

export interface ScreenplayEpisodeProjectionRecord {
  readonly candidateStatus: 'adopted' | 'pending' | 'rejected' | null;
  readonly episodeContractId: string;
  readonly narrativeRealizationId: string | null;
  readonly runStatus:
    'cancelled' | 'failed' | 'interrupted' | 'prepared' | 'reviewable' | 'running' | null;
  readonly structuredScriptVersionId: string | null;
}

export interface ScreenplayBatchExecutionRecord {
  readonly attemptCount: number;
  readonly basePlotPlanVersionId: string;
  readonly baseScriptHandoffVersionId: string;
  readonly baseStoryBaselineId: string;
  readonly batchId: string;
  readonly credentialRef: string | null;
  readonly entryId: string;
  readonly episodeContractId: string;
  readonly instruction: string;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly providerBaseUrl: string;
  readonly providerId: string;
}

interface CandidateRow {
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
  readonly episodeContractId: string;
  readonly runId: string;
  readonly status: ScreenplayCandidateRecord['status'];
}

export class SqliteScreenplayAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteScreenplayAgentRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0041_project_episodic_screenplay');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Screenplay Agent storage is unavailable.');
    }
    return new SqliteScreenplayAgentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public interruptActiveRuns(at: string): void {
    this.database
      .prepare(
        `UPDATE narrative_screenplay_agent_runs SET status = 'interrupted',
        error_code = 'KERNEL_RESTARTED', completed_at = ?
        WHERE project_id = ? AND status IN ('prepared', 'running')`,
      )
      .run(at, this.projectId);
  }

  public reconcileGenerationBatches(at: string): readonly string[] {
    return this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET status = 'needs_attention', error_code = 'KERNEL_RESTARTED_DURING_PROVIDER_CALL',
            updated_at = ?
          WHERE status = 'running'`,
        )
        .run(at);
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_attempts
          SET outcome = 'needs_attention', completed_at = ?
          WHERE outcome IS NULL AND run_id IN (
            SELECT current_run_id FROM narrative_screenplay_generation_entries
            WHERE status = 'needs_attention'
          )`,
        )
        .run(at);
      const rows = this.database
        .prepare(
          `SELECT batch_id AS batchId FROM narrative_screenplay_generation_batches
          WHERE project_id = ? AND status IN ('queued', 'running')
          ORDER BY created_at`,
        )
        .all(this.projectId) as readonly { readonly batchId: string }[];
      return rows.map((row) => row.batchId);
    })();
  }

  public getWorkspace(episodeContractId: string | null): ScreenplayAgentWorkspace {
    if (episodeContractId === null) {
      return screenplayAgentWorkspaceSchema.parse({
        activeRun: null,
        candidateHistory: [],
        episodeContractId: null,
        generationBatch: this.getGenerationBatch(),
        latestCandidate: null,
        messages: [],
        projectId: this.projectId,
      });
    }
    const run = this.database
      .prepare(
        `SELECT run.run_id AS runId,
        run.base_script_handoff_version_id AS baseScriptHandoffVersionId,
        run.base_story_baseline_id AS baseStoryBaselineId,
        run.base_plot_plan_version_id AS basePlotPlanVersionId,
        run.base_structured_script_version_id AS baseStructuredScriptVersionId,
        run.context_snapshot_id AS contextSnapshotId,
        scope.episode_contract_id AS episodeContractId,
        run.agent_preset_version_id AS agentPresetVersionId,
        run.prompt_template_version_id AS promptTemplateVersionId,
        run.provider_kind AS providerId, run.model_id AS modelId, run.status,
        run.attempt_count AS attemptCount, run.error_code AS errorCode,
        run.created_at AS createdAt, run.completed_at AS completedAt
        FROM narrative_screenplay_agent_runs run
        JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = run.run_id
        WHERE run.project_id = ? AND scope.episode_contract_id = ?
        ORDER BY run.created_at DESC, run.run_id DESC LIMIT 1`,
      )
      .get(this.projectId, episodeContractId);
    const candidate = this.database
      .prepare(
        `SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
        candidate.content_json AS contentJson,
        candidate.status, candidate.created_at AS createdAt,
        scope.episode_contract_id AS episodeContractId
        FROM narrative_screenplay_agent_candidates candidate
        JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = candidate.run_id
        WHERE candidate.project_id = ? AND scope.episode_contract_id = ?
        ORDER BY candidate.created_at DESC, candidate.candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId, episodeContractId) as CandidateRow | undefined;
    const messages = this.database
      .prepare(
        `SELECT message.message_id AS messageId, message.run_id AS runId,
        message.role, message.content, message.candidate_id AS candidateId,
        message.created_at AS createdAt
        FROM narrative_screenplay_agent_messages message
        JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = message.run_id
        WHERE message.project_id = ? AND scope.episode_contract_id = ?
        ORDER BY message.created_at ASC, message.message_id ASC LIMIT 100`,
      )
      .all(this.projectId, episodeContractId);
    const history = this.database
      .prepare(
        `WITH history AS (
          SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
          candidate.content_json AS contentJson, candidate.status,
          candidate.created_at AS createdAt, scope.episode_contract_id AS episodeContractId,
          message.content AS instruction,
          ROW_NUMBER() OVER (ORDER BY candidate.created_at, candidate.candidate_id) AS revision
          FROM narrative_screenplay_agent_candidates candidate
          LEFT JOIN narrative_screenplay_agent_messages message
            ON message.run_id = candidate.run_id AND message.role = 'user'
          JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = candidate.run_id
          WHERE candidate.project_id = ? AND scope.episode_contract_id = ?
        ) SELECT * FROM history ORDER BY revision DESC LIMIT 50`,
      )
      .all(this.projectId, episodeContractId) as readonly (CandidateRow & {
      readonly instruction: string | null;
      readonly revision: number;
    })[];
    return screenplayAgentWorkspaceSchema.parse({
      activeRun: run ?? null,
      candidateHistory: history.map((row) => ({
        candidate: screenplayAgentCandidateSchema.parse({
          candidateId: row.candidateId,
          content: JSON.parse(row.contentJson) as unknown,
          createdAt: row.createdAt,
          episodeContractId: row.episodeContractId,
          runId: row.runId,
          status: row.status,
        }),
        instruction: row.instruction,
        revision: row.revision,
      })),
      latestCandidate:
        candidate === undefined
          ? null
          : {
              candidateId: candidate.candidateId,
              content: JSON.parse(candidate.contentJson) as unknown,
              createdAt: candidate.createdAt,
              episodeContractId: candidate.episodeContractId,
              runId: candidate.runId,
              status: candidate.status,
            },
      messages,
      episodeContractId,
      generationBatch: this.getGenerationBatch(),
      projectId: this.projectId,
    });
  }

  public replayStart(
    idempotencyKey: string,
    intentHash: string,
  ): ScreenplayAgentWorkspace | undefined {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash FROM narrative_screenplay_agent_runs
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash)
      throw new NarrativeError('CONFLICT', 'Screenplay Agent idempotency key was reused.');
    return this.getWorkspace(this.#runEpisode(idempotencyKey));
  }

  public prepareRun(input: ScreenplayPreparedRun): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_agent_runs (
          run_id, project_id, base_script_handoff_version_id, base_story_baseline_id,
          base_plot_plan_version_id, base_structured_script_version_id,
          context_snapshot_id, context_json, context_hash, agent_preset_version_id,
          prompt_template_version_id, tool_policy_version_id, output_contract_version_id,
          system_prompt, user_prompt, prompt_hash, provider_kind, provider_base_url,
          reasoning_effort, model_id, credential_ref, data_outbound_approved, idempotency_key, intent_hash,
          status, attempt_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          'prepared', 0, ?)`,
        )
        .run(
          input.runId,
          this.projectId,
          input.baseScriptHandoffVersionId,
          input.baseStoryBaselineId,
          input.basePlotPlanVersionId,
          input.baseStructuredScriptVersionId,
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
          `INSERT INTO narrative_screenplay_agent_messages
          (message_id, project_id, run_id, role, content, candidate_id, created_at)
          VALUES (?, ?, ?, 'user', ?, NULL, ?)`,
        )
        .run(input.userMessageId, this.projectId, input.runId, input.instruction, input.createdAt);
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_agent_run_episodes (run_id, episode_contract_id)
          VALUES (?, ?)`,
        )
        .run(input.runId, input.episodeContractId);
    })();
  }

  public startExecution(runId: string): ScreenplayExecutionRecord {
    const changed = this.database
      .prepare(
        `UPDATE narrative_screenplay_agent_runs SET status = 'running',
        attempt_count = attempt_count + 1
        WHERE run_id = ? AND project_id = ? AND status = 'prepared'`,
      )
      .run(runId, this.projectId).changes;
    if (changed !== 1)
      throw new NarrativeError('CONFLICT', 'Screenplay Agent run is not prepared.');
    return this.database
      .prepare(
        `SELECT run.base_story_baseline_id AS baseStoryBaselineId,
        base_plot_plan_version_id AS basePlotPlanVersionId,
        scope.episode_contract_id AS episodeContractId,
        provider_kind AS providerId, provider_base_url AS providerBaseUrl,
        model_id AS modelId, reasoning_effort AS reasoningEffort, credential_ref AS credentialRef,
        system_prompt AS systemPrompt, user_prompt AS userPrompt
        FROM narrative_screenplay_agent_runs run
        JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = run.run_id
        WHERE run.run_id = ?`,
      )
      .get(runId) as ScreenplayExecutionRecord;
  }

  public completeRun(input: {
    readonly assistantMessage: string;
    readonly assistantMessageId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly completedAt: string;
    readonly content: ScreenplayAgentProposal;
    readonly eventId: string;
    readonly runId: string;
  }): void {
    this.database.transaction(() => {
      const run = this.database
        .prepare(
          `SELECT 1 FROM narrative_screenplay_agent_runs
          WHERE run_id = ? AND project_id = ? AND status = 'running'`,
        )
        .get(input.runId, this.projectId);
      if (run === undefined) return;
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_agent_candidates
          (candidate_id, run_id, project_id, content_json, status, created_at)
          VALUES (?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          JSON.stringify(input.content),
          input.completedAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_agent_messages
          (message_id, project_id, run_id, role, content, candidate_id, created_at)
          VALUES (?, ?, ?, 'assistant', ?, ?, ?)`,
        )
        .run(
          input.assistantMessageId,
          this.projectId,
          input.runId,
          input.assistantMessage,
          input.candidateId,
          input.completedAt,
        );
      this.database
        .prepare(
          `UPDATE narrative_screenplay_agent_runs SET status = 'reviewable', completed_at = ?
          WHERE run_id = ?`,
        )
        .run(input.completedAt, input.runId);
      this.#event(input.auditId, input.eventId, 'ScreenplayCandidateCreated', input.completedAt, {
        candidateId: input.candidateId,
        runId: input.runId,
      });
    })();
  }

  public failRun(runId: string, code: string, at: string): void {
    this.database
      .prepare(
        `UPDATE narrative_screenplay_agent_runs SET status = 'failed', error_code = ?, completed_at = ?
        WHERE run_id = ? AND project_id = ? AND status IN ('prepared', 'running')`,
      )
      .run(code, at, runId, this.projectId);
  }

  public cancelRun(runId: string, at: string): boolean {
    return (
      this.database
        .prepare(
          `UPDATE narrative_screenplay_agent_runs SET status = 'cancelled', completed_at = ?
          WHERE run_id = ? AND project_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(at, runId, this.projectId).changes === 1
    );
  }

  public getCandidate(candidateId: string): ScreenplayCandidateRecord {
    const row = this.database
      .prepare(
        `SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
        candidate.content_json AS contentJson, candidate.status,
        run.base_script_handoff_version_id AS baseScriptHandoffVersionId,
        run.base_story_baseline_id AS baseStoryBaselineId,
        run.base_plot_plan_version_id AS basePlotPlanVersionId,
        run.base_structured_script_version_id AS baseStructuredScriptVersionId
        , scope.episode_contract_id AS episodeContractId
        FROM narrative_screenplay_agent_candidates candidate
        JOIN narrative_screenplay_agent_runs run ON run.run_id = candidate.run_id
        JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = run.run_id
        WHERE candidate.candidate_id = ? AND candidate.project_id = ?`,
      )
      .get(candidateId, this.projectId) as
      (Omit<ScreenplayCandidateRecord, 'content'> & { readonly contentJson: string }) | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Screenplay candidate not found.');
    return {
      ...row,
      content: screenplayAgentProposalSchema.parse(JSON.parse(row.contentJson) as unknown),
    };
  }

  public reject(input: {
    readonly auditId: string;
    readonly candidateId: string;
    readonly eventId: string;
    readonly idempotencyKey: string;
    readonly occurredAt: string;
  }): void {
    this.database.transaction(() => {
      if (this.#replayReview(input.idempotencyKey, input.candidateId, 'reject')) return;
      const changed = this.database
        .prepare(
          `UPDATE narrative_screenplay_agent_candidates SET status = 'rejected', reviewed_at = ?
          WHERE candidate_id = ? AND project_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, input.candidateId, this.projectId).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Candidate is not pending.');
      this.#review(input.idempotencyKey, input.candidateId, 'reject', input.occurredAt);
      this.#event(input.auditId, input.eventId, 'ScreenplayCandidateRejected', input.occurredAt, {
        candidateId: input.candidateId,
      });
    })();
  }

  public getEpisodeBinding(episodeContractId: string): string | null {
    const row = this.database
      .prepare(
        `SELECT narrative_realization_id AS narrativeRealizationId
        FROM narrative_screenplay_episode_bindings
        WHERE project_id = ? AND episode_contract_id = ?`,
      )
      .get(this.projectId, episodeContractId) as
      { readonly narrativeRealizationId: string } | undefined;
    return row?.narrativeRealizationId ?? null;
  }

  public getGenerationBatch(batchId: string | null = null): ScreenplayGenerationBatch | null {
    const batch = this.database
      .prepare(
        `SELECT batch_id AS batchId, status, created_at AS createdAt,
          completed_at AS completedAt
        FROM narrative_screenplay_generation_batches
        WHERE project_id = ? AND (? IS NULL OR batch_id = ?)
        ORDER BY created_at DESC, batch_id DESC LIMIT 1`,
      )
      .get(this.projectId, batchId, batchId) as
      | {
          readonly batchId: string;
          readonly completedAt: string | null;
          readonly createdAt: string;
          readonly status: string;
        }
      | undefined;
    if (batch === undefined) return null;
    const entries = this.database
      .prepare(
        `SELECT entry_id AS entryId, episode_contract_id AS episodeContractId,
          status, current_run_id AS runId, candidate_id AS candidateId,
          attempt_count AS attemptCount, error_code AS errorCode
        FROM narrative_screenplay_generation_entries
        WHERE batch_id = ? ORDER BY list_order`,
      )
      .all(batch.batchId);
    return screenplayGenerationBatchSchema.parse({ ...batch, entries });
  }

  public replayGenerationBatch(
    idempotencyKey: string,
    intentHash: string,
  ): ScreenplayGenerationBatch | undefined {
    const row = this.database
      .prepare(
        `SELECT batch_id AS batchId, intent_hash AS intentHash
        FROM narrative_screenplay_generation_batches
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as
      { readonly batchId: string; readonly intentHash: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) {
      throw new NarrativeError('CONFLICT', 'Generation batch idempotency key was reused.');
    }
    return this.getGenerationBatch(row.batchId) ?? undefined;
  }

  public prepareGenerationBatch(input: {
    readonly basePlotPlanVersionId: string;
    readonly baseScriptHandoffVersionId: string;
    readonly baseStoryBaselineId: string;
    readonly batchId: string;
    readonly createdAt: string;
    readonly credentialRef: string | null;
    readonly entries: readonly {
      readonly entryId: string;
      readonly episodeContractId: string;
    }[];
    readonly idempotencyKey: string;
    readonly instruction: string;
    readonly intentHash: string;
    readonly modelId: string;
    readonly reasoningEffort?: AiReasoningEffort | null | undefined;
    readonly providerBaseUrl: string;
    readonly providerId: string;
  }): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_generation_batches (
            batch_id, project_id, base_script_handoff_version_id, base_story_baseline_id,
            base_plot_plan_version_id, provider_kind, provider_base_url, reasoning_effort, model_id,
            credential_ref, instruction, idempotency_key, intent_hash, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
        )
        .run(
          input.batchId,
          this.projectId,
          input.baseScriptHandoffVersionId,
          input.baseStoryBaselineId,
          input.basePlotPlanVersionId,
          input.providerId,
          input.providerBaseUrl,
          input.reasoningEffort ?? null,
          input.modelId,
          input.credentialRef,
          input.instruction,
          input.idempotencyKey,
          input.intentHash,
          input.createdAt,
        );
      const insert = this.database.prepare(
        `INSERT INTO narrative_screenplay_generation_entries (
          entry_id, batch_id, episode_contract_id, list_order, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'queued', ?, ?)`,
      );
      input.entries.forEach((entry, index) =>
        insert.run(
          entry.entryId,
          input.batchId,
          entry.episodeContractId,
          index,
          input.createdAt,
          input.createdAt,
        ),
      );
    })();
  }

  public claimGenerationEntry(batchId: string, at: string): ScreenplayBatchExecutionRecord | null {
    return this.database.transaction(() => {
      const row = this.database
        .prepare(
          `SELECT entry.entry_id AS entryId, entry.episode_contract_id AS episodeContractId,
            entry.attempt_count AS attemptCount,
            batch.batch_id AS batchId,
            batch.base_script_handoff_version_id AS baseScriptHandoffVersionId,
            batch.base_story_baseline_id AS baseStoryBaselineId,
            batch.base_plot_plan_version_id AS basePlotPlanVersionId,
            batch.provider_kind AS providerId, batch.provider_base_url AS providerBaseUrl,
            batch.model_id AS modelId, batch.reasoning_effort AS reasoningEffort, batch.credential_ref AS credentialRef,
            batch.instruction
          FROM narrative_screenplay_generation_entries entry
          JOIN narrative_screenplay_generation_batches batch ON batch.batch_id = entry.batch_id
          WHERE entry.batch_id = ? AND batch.project_id = ? AND entry.status = 'queued'
            AND batch.status IN ('queued', 'running')
          ORDER BY entry.list_order LIMIT 1`,
        )
        .get(batchId, this.projectId) as ScreenplayBatchExecutionRecord | undefined;
      if (row === undefined) {
        this.#finishGenerationBatch(batchId, at);
        return null;
      }
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET status = 'running', error_code = NULL, updated_at = ?
          WHERE entry_id = ? AND status = 'queued'`,
        )
        .run(at, row.entryId);
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_batches SET status = 'running'
          WHERE batch_id = ? AND status = 'queued'`,
        )
        .run(batchId);
      return row;
    })();
  }

  public attachGenerationRun(input: {
    readonly at: string;
    readonly attemptId: string;
    readonly entryId: string;
    readonly runId: string;
  }): void {
    this.database.transaction(() => {
      const entry = this.database
        .prepare(
          `SELECT attempt_count AS attemptCount FROM narrative_screenplay_generation_entries
          WHERE entry_id = ? AND status = 'running'`,
        )
        .get(input.entryId) as { readonly attemptCount: number } | undefined;
      if (entry === undefined) throw new NarrativeError('CONFLICT', 'Batch entry is not running.');
      const attemptNumber = entry.attemptCount + 1;
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET current_run_id = ?, attempt_count = ?, updated_at = ? WHERE entry_id = ?`,
        )
        .run(input.runId, attemptNumber, input.at, input.entryId);
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_generation_attempts (
            attempt_id, entry_id, attempt_number, run_id, created_at
          ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(input.attemptId, input.entryId, attemptNumber, input.runId, input.at);
    })();
  }

  public completeGenerationEntry(entryId: string, at: string): void {
    this.database.transaction(() => {
      const row = this.database
        .prepare(
          `SELECT entry.batch_id AS batchId, entry.current_run_id AS runId,
            run.error_code AS errorCode,
            candidate.candidate_id AS candidateId
          FROM narrative_screenplay_generation_entries entry
          JOIN narrative_screenplay_agent_runs run ON run.run_id = entry.current_run_id
          LEFT JOIN narrative_screenplay_agent_candidates candidate ON candidate.run_id = run.run_id
          WHERE entry.entry_id = ? AND entry.status = 'running'`,
        )
        .get(entryId) as
        | {
            readonly batchId: string;
            readonly candidateId: string | null;
            readonly errorCode: string | null;
            readonly runId: string;
          }
        | undefined;
      if (row === undefined) return;
      const status = row.candidateId === null ? 'failed' : 'reviewable';
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET status = ?, candidate_id = ?, error_code = ?, updated_at = ? WHERE entry_id = ?`,
        )
        .run(status, row.candidateId, row.errorCode, at, entryId);
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_attempts
          SET outcome = ?, completed_at = ? WHERE run_id = ?`,
        )
        .run(status, at, row.runId);
      this.#finishGenerationBatch(row.batchId, at);
    })();
  }

  public retryGenerationEntry(entryId: string, idempotencyKey: string, at: string): string {
    return this.database.transaction(() => {
      const replay = this.database
        .prepare(
          `SELECT entry_id AS entryId, batch_id AS batchId
          FROM narrative_screenplay_generation_retry_commands
          WHERE project_id = ? AND idempotency_key = ?`,
        )
        .get(this.projectId, idempotencyKey) as
        { readonly batchId: string; readonly entryId: string } | undefined;
      if (replay !== undefined) {
        if (replay.entryId !== entryId) {
          throw new NarrativeError('CONFLICT', 'Retry idempotency key was reused.');
        }
        return replay.batchId;
      }
      const row = this.database
        .prepare(
          `SELECT batch_id AS batchId, attempt_count AS attemptCount
          FROM narrative_screenplay_generation_entries
          WHERE entry_id = ? AND status IN ('failed', 'needs_attention')`,
        )
        .get(entryId) as { readonly attemptCount: number; readonly batchId: string } | undefined;
      if (row === undefined) throw new NarrativeError('CONFLICT', 'Batch entry cannot be retried.');
      if (row.attemptCount >= 10) throw new NarrativeError('CONFLICT', 'Retry limit reached.');
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET status = 'queued', current_run_id = NULL, candidate_id = NULL,
            error_code = NULL, updated_at = ? WHERE entry_id = ?`,
        )
        .run(at, entryId);
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_batches
          SET status = 'queued', completed_at = NULL WHERE batch_id = ?`,
        )
        .run(row.batchId);
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_generation_retry_commands
          (idempotency_key, project_id, entry_id, batch_id, created_at)
          VALUES (?, ?, ?, ?, ?)`,
        )
        .run(idempotencyKey, this.projectId, entryId, row.batchId, at);
      return row.batchId;
    })();
  }

  public failGenerationEntry(entryId: string, errorCode: string, at: string): void {
    this.database.transaction(() => {
      const row = this.database
        .prepare(
          `SELECT batch_id AS batchId FROM narrative_screenplay_generation_entries
          WHERE entry_id = ? AND status IN ('queued', 'running')`,
        )
        .get(entryId) as { readonly batchId: string } | undefined;
      if (row === undefined) return;
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET status = 'failed', error_code = ?, updated_at = ? WHERE entry_id = ?`,
        )
        .run(errorCode, at, entryId);
      this.#finishGenerationBatch(row.batchId, at);
    })();
  }

  public cancelGenerationBatch(batchId: string, at: string): readonly string[] {
    return this.database.transaction(() => {
      const runIds = this.database
        .prepare(
          `SELECT current_run_id AS runId FROM narrative_screenplay_generation_entries
          WHERE batch_id = ? AND status = 'running' AND current_run_id IS NOT NULL`,
        )
        .all(batchId) as readonly { readonly runId: string }[];
      const changed = this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_batches
          SET status = 'cancelled', completed_at = ?
          WHERE batch_id = ? AND project_id = ? AND status IN ('queued', 'running')`,
        )
        .run(at, batchId, this.projectId).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Batch is not active.');
      this.database
        .prepare(
          `UPDATE narrative_screenplay_generation_entries
          SET status = 'cancelled', updated_at = ?
          WHERE batch_id = ? AND status IN ('queued', 'running')`,
        )
        .run(at, batchId);
      this.database
        .prepare(
          `UPDATE narrative_screenplay_agent_runs SET status = 'cancelled', completed_at = ?
          WHERE run_id IN (
            SELECT current_run_id FROM narrative_screenplay_generation_entries
            WHERE batch_id = ?
          ) AND status IN ('prepared', 'running')`,
        )
        .run(at, batchId);
      return runIds.map((row) => row.runId);
    })();
  }

  public getEpisodeProjections(): readonly ScreenplayEpisodeProjectionRecord[] {
    return this.database
      .prepare(
        `WITH latest_runs AS (
          SELECT scope.episode_contract_id AS episodeContractId, run.run_id AS runId,
            run.status AS runStatus,
            ROW_NUMBER() OVER (
              PARTITION BY scope.episode_contract_id
              ORDER BY run.created_at DESC, run.run_id DESC
            ) AS position
          FROM narrative_screenplay_agent_runs run
          JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = run.run_id
          WHERE run.project_id = ?
        ), latest_candidates AS (
          SELECT scope.episode_contract_id AS episodeContractId,
            candidate.status AS candidateStatus,
            ROW_NUMBER() OVER (
              PARTITION BY scope.episode_contract_id
              ORDER BY candidate.created_at DESC, candidate.candidate_id DESC
            ) AS position
          FROM narrative_screenplay_agent_candidates candidate
          JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = candidate.run_id
          WHERE candidate.project_id = ?
        ), episode_ids AS (
          SELECT episode_contract_id AS episodeContractId
          FROM narrative_screenplay_episode_bindings WHERE project_id = ?
          UNION
          SELECT scope.episode_contract_id AS episodeContractId
          FROM narrative_screenplay_agent_run_episodes scope
          JOIN narrative_screenplay_agent_runs run ON run.run_id = scope.run_id
          WHERE run.project_id = ?
        )
        SELECT episode.episodeContractId,
          binding.narrative_realization_id AS narrativeRealizationId,
          script.current_structured_script_version_id AS structuredScriptVersionId,
          run.runStatus, candidate.candidateStatus
        FROM episode_ids episode
        LEFT JOIN narrative_screenplay_episode_bindings binding
          ON binding.project_id = ? AND binding.episode_contract_id = episode.episodeContractId
        LEFT JOIN narrative_structured_scripts script
          ON script.narrative_realization_id = binding.narrative_realization_id
        LEFT JOIN latest_runs run
          ON run.episodeContractId = episode.episodeContractId AND run.position = 1
        LEFT JOIN latest_candidates candidate
          ON candidate.episodeContractId = episode.episodeContractId AND candidate.position = 1`,
      )
      .all(
        this.projectId,
        this.projectId,
        this.projectId,
        this.projectId,
        this.projectId,
      ) as readonly ScreenplayEpisodeProjectionRecord[];
  }

  public getRunEpisode(runId: string): string {
    const row = this.database
      .prepare(
        `SELECT scope.episode_contract_id AS episodeContractId
        FROM narrative_screenplay_agent_run_episodes scope
        JOIN narrative_screenplay_agent_runs run ON run.run_id = scope.run_id
        WHERE run.project_id = ? AND run.run_id = ?`,
      )
      .get(this.projectId, runId) as { readonly episodeContractId: string } | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Screenplay run not found.');
    return row.episodeContractId;
  }

  public bindEpisode(input: {
    readonly at: string;
    readonly episodeContractId: string;
    readonly narrativeRealizationId: string;
  }): void {
    this.database
      .prepare(
        `INSERT INTO narrative_screenplay_episode_bindings (
          project_id, episode_contract_id, narrative_realization_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(project_id, episode_contract_id) DO UPDATE SET
          narrative_realization_id = excluded.narrative_realization_id,
          updated_at = excluded.updated_at`,
      )
      .run(
        this.projectId,
        input.episodeContractId,
        input.narrativeRealizationId,
        input.at,
        input.at,
      );
  }

  public beginAdoption(input: {
    readonly adoptionId: string;
    readonly candidate: ScreenplayCandidateRecord;
    readonly commandIdempotencyKey: string;
    readonly createdAt: string;
    readonly idempotencyKey: string;
  }): ScreenplayAdoptionRecord {
    return this.database.transaction(() => {
      if (this.#replayReview(input.idempotencyKey, input.candidate.candidateId, 'adopt'))
        return this.#adoption(input.candidate.candidateId);
      if (input.candidate.status !== 'pending')
        throw new NarrativeError('CONFLICT', 'Candidate is not pending.');
      this.database
        .prepare(
          `INSERT INTO narrative_screenplay_agent_adoptions (
          adoption_id, candidate_id, project_id, idempotency_key, command_idempotency_key,
          status, from_structured_script_version_id, created_at
        ) VALUES (?, ?, ?, ?, ?, 'running', ?, ?)`,
        )
        .run(
          input.adoptionId,
          input.candidate.candidateId,
          this.projectId,
          input.idempotencyKey,
          input.commandIdempotencyKey,
          input.candidate.baseStructuredScriptVersionId,
          input.createdAt,
        );
      this.#review(input.idempotencyKey, input.candidate.candidateId, 'adopt', input.createdAt);
      return this.#adoption(input.candidate.candidateId);
    })();
  }

  public replayAdoption(
    candidateId: string,
    idempotencyKey: string,
  ): ScreenplayAdoptionRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT 1 FROM narrative_screenplay_agent_adoptions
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
    readonly structuredScriptVersionId: string;
  }): void {
    this.database.transaction(() => {
      const adoption = this.#adoption(input.candidateId);
      const changed = this.database
        .prepare(
          `UPDATE narrative_screenplay_agent_adoptions SET status = 'completed',
          result_structured_script_version_id = ?, completed_at = ?
          WHERE adoption_id = ? AND status = 'running'`,
        )
        .run(input.structuredScriptVersionId, input.completedAt, adoption.adoptionId).changes;
      if (changed !== 1) return;
      this.database
        .prepare(
          `UPDATE narrative_screenplay_agent_candidates SET status = 'adopted', reviewed_at = ?
          WHERE candidate_id = ? AND status = 'pending'`,
        )
        .run(input.completedAt, input.candidateId);
      this.#event(input.auditId, input.eventId, 'ScreenplayCandidateAdopted', input.completedAt, {
        candidateId: input.candidateId,
        structuredScriptVersionId: input.structuredScriptVersionId,
      });
    })();
  }

  #adoption(candidateId: string): ScreenplayAdoptionRecord {
    const row = this.database
      .prepare(
        `SELECT adoption_id AS adoptionId, command_idempotency_key AS commandIdempotencyKey,
        result_structured_script_version_id AS resultStructuredScriptVersionId, status
        FROM narrative_screenplay_agent_adoptions WHERE candidate_id = ? AND project_id = ?`,
      )
      .get(candidateId, this.projectId) as ScreenplayAdoptionRecord | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Screenplay adoption not found.');
    return row;
  }

  #finishGenerationBatch(batchId: string, at: string): void {
    const counts = this.database
      .prepare(
        `SELECT
          sum(CASE WHEN status IN ('queued', 'running') THEN 1 ELSE 0 END) AS active,
          sum(CASE WHEN status IN ('failed', 'needs_attention') THEN 1 ELSE 0 END) AS attention
        FROM narrative_screenplay_generation_entries WHERE batch_id = ?`,
      )
      .get(batchId) as { readonly active: number; readonly attention: number };
    if (counts.active > 0) return;
    this.database
      .prepare(
        `UPDATE narrative_screenplay_generation_batches SET status = ?, completed_at = ?
        WHERE batch_id = ? AND status IN ('queued', 'running')`,
      )
      .run(counts.attention > 0 ? 'needs_attention' : 'completed', at, batchId);
  }

  #runEpisode(idempotencyKey: string): string | null {
    const row = this.database
      .prepare(
        `SELECT scope.episode_contract_id AS episodeContractId
        FROM narrative_screenplay_agent_runs run
        JOIN narrative_screenplay_agent_run_episodes scope ON scope.run_id = run.run_id
        WHERE run.project_id = ? AND run.idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as { readonly episodeContractId: string } | undefined;
    return row?.episodeContractId ?? null;
  }

  #replayReview(key: string, candidateId: string, operation: 'adopt' | 'reject'): boolean {
    const row = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM narrative_screenplay_agent_review_commands WHERE idempotency_key = ? AND project_id = ?`,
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
        `INSERT INTO narrative_screenplay_agent_review_commands
        (idempotency_key, project_id, candidate_id, operation, created_at)
        VALUES (?, ?, ?, ?, ?)`,
      )
      .run(key, this.projectId, candidateId, operation, at);
  }

  #event(
    auditId: string,
    eventId: string,
    eventType: string,
    at: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const json = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO narrative_screenplay_agent_audit_log
        (audit_id, project_id, event_type, occurred_at, payload_json) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, eventType, at, json);
    this.database
      .prepare(
        `INSERT INTO narrative_screenplay_agent_outbox
        (event_id, project_id, event_type, occurred_at, payload_json) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(eventId, this.projectId, eventType, at, json);
  }
}
