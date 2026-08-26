import path from 'node:path';

import Database from 'better-sqlite3';
import {
  screenplayAgentCandidateSchema,
  screenplayAgentProposalSchema,
  screenplayAgentWorkspaceSchema,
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
  readonly idempotencyKey: string;
  readonly instruction: string;
  readonly intentHash: string;
  readonly modelId: string;
  readonly outputContractVersionId: string;
  readonly promptHash: string;
  readonly promptTemplateVersionId: string;
  readonly providerBaseUrl: string;
  readonly providerId: 'deepseek' | 'loopback_openai';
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
  readonly modelId: string;
  readonly providerBaseUrl: string;
  readonly providerId: 'deepseek' | 'loopback_openai';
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
  readonly runId: string;
  readonly status: 'adopted' | 'pending' | 'rejected';
}

export interface ScreenplayAdoptionRecord {
  readonly adoptionId: string;
  readonly commandIdempotencyKey: string;
  readonly resultStructuredScriptVersionId: string | null;
  readonly status: 'completed' | 'running';
}

interface CandidateRow {
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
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
      .get('0038_project_screenplay_agent');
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

  public getWorkspace(): ScreenplayAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT run_id AS runId, base_script_handoff_version_id AS baseScriptHandoffVersionId,
        base_story_baseline_id AS baseStoryBaselineId,
        base_plot_plan_version_id AS basePlotPlanVersionId,
        base_structured_script_version_id AS baseStructuredScriptVersionId,
        context_snapshot_id AS contextSnapshotId,
        agent_preset_version_id AS agentPresetVersionId,
        prompt_template_version_id AS promptTemplateVersionId,
        provider_kind AS providerId, model_id AS modelId, status,
        attempt_count AS attemptCount, error_code AS errorCode,
        created_at AS createdAt, completed_at AS completedAt
        FROM narrative_screenplay_agent_runs
        WHERE project_id = ? ORDER BY created_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId);
    const candidate = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, run_id AS runId, content_json AS contentJson,
        status, created_at AS createdAt FROM narrative_screenplay_agent_candidates
        WHERE project_id = ? ORDER BY created_at DESC, candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId) as CandidateRow | undefined;
    const messages = this.database
      .prepare(
        `SELECT message_id AS messageId, run_id AS runId, role, content,
        candidate_id AS candidateId, created_at AS createdAt
        FROM narrative_screenplay_agent_messages WHERE project_id = ?
        ORDER BY created_at ASC, message_id ASC LIMIT 100`,
      )
      .all(this.projectId);
    const history = this.database
      .prepare(
        `WITH history AS (
          SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
          candidate.content_json AS contentJson, candidate.status,
          candidate.created_at AS createdAt, message.content AS instruction,
          ROW_NUMBER() OVER (ORDER BY candidate.created_at, candidate.candidate_id) AS revision
          FROM narrative_screenplay_agent_candidates candidate
          LEFT JOIN narrative_screenplay_agent_messages message
            ON message.run_id = candidate.run_id AND message.role = 'user'
          WHERE candidate.project_id = ?
        ) SELECT * FROM history ORDER BY revision DESC LIMIT 50`,
      )
      .all(this.projectId) as readonly (CandidateRow & {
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
              runId: candidate.runId,
              status: candidate.status,
            },
      messages,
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
    return this.getWorkspace();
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
          model_id, credential_ref, data_outbound_approved, idempotency_key, intent_hash,
          status, attempt_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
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
        `SELECT base_story_baseline_id AS baseStoryBaselineId,
        base_plot_plan_version_id AS basePlotPlanVersionId,
        provider_kind AS providerId, provider_base_url AS providerBaseUrl,
        model_id AS modelId, credential_ref AS credentialRef,
        system_prompt AS systemPrompt, user_prompt AS userPrompt
        FROM narrative_screenplay_agent_runs WHERE run_id = ?`,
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
        FROM narrative_screenplay_agent_candidates candidate
        JOIN narrative_screenplay_agent_runs run ON run.run_id = candidate.run_id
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
