import type { AiReasoningEffort } from '@narrativeos/contracts';
import path from 'node:path';

import {
  storyStageAgentProposalSchema,
  storyStageAgentWorkspaceSchema,
  type ExecutableStoryStageAgentStageId,
  type StoryStageAgentCandidateHistoryEntry,
  type StoryStageAgentMessage,
  type StoryStageAgentProposal,
  type StoryStageAgentWorkspace,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';

interface RunRow {
  readonly agentPresetVersionId: string;
  readonly attemptCount: number;
  readonly baseStoryBaselineId: string;
  readonly completedAt: string | null;
  readonly contextSnapshotId: string;
  readonly createdAt: string;
  readonly errorCode: string | null;
  readonly modelId: string;
  readonly promptTemplateVersionId: string;
  readonly providerId: string;
  readonly runId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly status: string;
}

interface CandidateRow {
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
  readonly runId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly status: string;
}

interface CandidateHistoryRow extends CandidateRow {
  readonly instruction: string | null;
  readonly revision: number;
}

interface MessageRow {
  readonly candidateId: string | null;
  readonly content: string;
  readonly createdAt: string;
  readonly messageId: string;
  readonly role: 'assistant' | 'user';
  readonly runId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
}

export interface StageAgentPreparedRun {
  readonly agentPresetVersionId: string;
  readonly baseStoryBaselineId: string;
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly compiledPromptId: string;
  readonly contextContent: string;
  readonly contextHash: string;
  readonly contextSnapshotId: string;
  readonly credentialRef: string | null;
  readonly createdAt: string;
  readonly dataOutboundApproved: boolean;
  readonly idempotencyKey: string;
  readonly instruction: string;
  readonly intentHash: string;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly ontologyReleaseId: string;
  readonly outputContractVersionId: string;
  readonly promptHash: string;
  readonly promptTemplateVersionId: string;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly realityFrameId: string;
  readonly runId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly systemPrompt: string;
  readonly toolPolicyVersionId: string;
  readonly userPrompt: string;
  readonly userMessageId: string;
}

export interface StageAgentExecutionRecord {
  readonly credentialRef: string | null;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly runId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface StageAgentCandidateRecord {
  readonly baseStoryBaselineId: string;
  readonly candidateId: string;
  readonly content: StoryStageAgentProposal;
  readonly runId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly status: 'adopted' | 'pending' | 'rejected';
}

export interface AdoptionStep {
  readonly commandIdempotencyKey: string;
  readonly completedAt: string | null;
  readonly proposalKey: string | null;
  readonly resultRecordId: string | null;
  readonly resultStoryBaselineId: string | null;
  readonly status: 'completed' | 'pending';
  readonly stepIndex: number;
  readonly stepKind: 'assert_fact' | 'create_entity' | 'record_event';
}

export interface AdoptionRecord {
  readonly adoptionId: string;
  readonly candidateId: string;
  readonly changedRecordIds: readonly string[];
  readonly finalStoryBaselineId: string | null;
  readonly fromStoryBaselineId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly status: 'completed' | 'failed' | 'running';
  readonly steps: readonly AdoptionStep[];
}

export class SqliteStageAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteStageAgentRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0034_project_world_workbench');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Story Stage Agent storage is unavailable.');
    }
    return new SqliteStageAgentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public interruptActiveRuns(completedAt: string): void {
    this.database
      .prepare(
        `UPDATE narrative_stage_agent_runs SET status = 'interrupted',
          error_code = 'KERNEL_RESTARTED', completed_at = ?
        WHERE project_id = ? AND status IN ('prepared', 'running')`,
      )
      .run(completedAt, this.projectId);
    this.database
      .prepare(
        `UPDATE narrative_stage_agent_attempts SET status = 'failed',
          error_code = 'KERNEL_RESTARTED', completed_at = ?
        WHERE status = 'running' AND run_id IN (
          SELECT run_id FROM narrative_stage_agent_runs
          WHERE project_id = ? AND status = 'interrupted'
        )`,
      )
      .run(completedAt, this.projectId);
  }

  public getWorkspace(stageId: ExecutableStoryStageAgentStageId): StoryStageAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT run_id AS runId, stage_id AS stageId,
          base_story_baseline_id AS baseStoryBaselineId,
          context_snapshot_id AS contextSnapshotId,
          agent_preset_version_id AS agentPresetVersionId,
          prompt_template_version_id AS promptTemplateVersionId,
          provider_kind AS providerId, model_id AS modelId, status,
          attempt_count AS attemptCount, error_code AS errorCode,
          created_at AS createdAt, completed_at AS completedAt
        FROM narrative_stage_agent_runs
        WHERE project_id = ? AND stage_id = ?
        ORDER BY created_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId, stageId) as RunRow | undefined;
    const candidate = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, run_id AS runId, stage_id AS stageId,
          content_json AS contentJson, status, created_at AS createdAt
        FROM narrative_stage_agent_candidates
        WHERE project_id = ? AND stage_id = ?
        ORDER BY created_at DESC, candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId, stageId) as CandidateRow | undefined;
    const history = this.getCandidateHistory(stageId);
    const messages = this.getMessages(stageId);
    return storyStageAgentWorkspaceSchema.parse({
      activeRun: run ?? null,
      candidateHistory: history,
      decisions: [],
      latestCandidate:
        candidate === undefined
          ? null
          : {
              candidateId: candidate.candidateId,
              content: JSON.parse(candidate.contentJson) as unknown,
              createdAt: candidate.createdAt,
              runId: candidate.runId,
              stageId: candidate.stageId,
              status: candidate.status,
            },
      stageId,
      messages,
    });
  }

  public getCandidateHistory(
    stageId: ExecutableStoryStageAgentStageId,
  ): readonly StoryStageAgentCandidateHistoryEntry[] {
    const rows = this.database
      .prepare(
        `WITH ranked AS (
          SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
            candidate.stage_id AS stageId, candidate.content_json AS contentJson,
            candidate.status, candidate.created_at AS createdAt, run.instruction,
            ROW_NUMBER() OVER (
              PARTITION BY candidate.project_id, candidate.stage_id
              ORDER BY candidate.created_at, candidate.candidate_id
            ) AS revision
          FROM narrative_stage_agent_candidates candidate
          JOIN narrative_stage_agent_runs run ON run.run_id = candidate.run_id
          WHERE candidate.project_id = ? AND candidate.stage_id = ?
        )
        SELECT * FROM ranked ORDER BY revision DESC LIMIT 50`,
      )
      .all(this.projectId, stageId) as readonly CandidateHistoryRow[];
    return rows.map((row) => ({
      candidate: {
        candidateId: row.candidateId,
        content: storyStageAgentProposalSchema.parse(JSON.parse(row.contentJson) as unknown),
        createdAt: row.createdAt,
        runId: row.runId,
        stageId: row.stageId,
        status: row.status as 'adopted' | 'pending' | 'rejected',
      },
      instruction: row.instruction,
      revision: row.revision,
    }));
  }

  public getMessages(stageId: ExecutableStoryStageAgentStageId): readonly StoryStageAgentMessage[] {
    const rows = this.database
      .prepare(
        `SELECT messageId, projectId, stageId, runId, role, content, candidateId, createdAt
        FROM (
          SELECT message_id AS messageId, project_id AS projectId, stage_id AS stageId,
            run_id AS runId, role, content, candidate_id AS candidateId, created_at AS createdAt
          FROM narrative_stage_agent_messages
          WHERE project_id = ? AND stage_id = ?
          ORDER BY created_at DESC, message_id DESC LIMIT 100
        ) ORDER BY createdAt, messageId`,
      )
      .all(this.projectId, stageId) as readonly MessageRow[];
    return rows.map((row) => ({
      candidateId: row.candidateId,
      content: row.content,
      createdAt: row.createdAt,
      messageId: row.messageId,
      role: row.role,
      runId: row.runId,
      stageId: row.stageId,
    }));
  }

  public prepareRun(input: StageAgentPreparedRun): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_context_snapshots (
            context_snapshot_id, project_id, stage_id, story_baseline_id,
            canon_scope_id, ontology_release_id, branch_id, reality_frame_id,
            content_json, content_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.contextSnapshotId,
          this.projectId,
          input.stageId,
          input.baseStoryBaselineId,
          input.canonScopeId,
          input.ontologyReleaseId,
          input.branchId,
          input.realityFrameId,
          input.contextContent,
          input.contextHash,
          input.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_compiled_prompts (
            compiled_prompt_id, context_snapshot_id, agent_preset_version_id,
            prompt_template_version_id, tool_policy_version_id,
            output_contract_version_id, system_prompt, user_prompt, content_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.compiledPromptId,
          input.contextSnapshotId,
          input.agentPresetVersionId,
          input.promptTemplateVersionId,
          input.toolPolicyVersionId,
          input.outputContractVersionId,
          input.systemPrompt,
          input.userPrompt,
          input.promptHash,
          input.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_runs (
            run_id, project_id, stage_id, base_story_baseline_id,
            context_snapshot_id, compiled_prompt_id, agent_preset_version_id,
            prompt_template_version_id, provider_kind, provider_base_url, reasoning_effort, model_id,
            credential_ref, data_outbound_approved, idempotency_key, intent_hash,
            status, attempt_count, created_at, instruction
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'prepared', 0, ?, ?)`,
        )
        .run(
          input.runId,
          this.projectId,
          input.stageId,
          input.baseStoryBaselineId,
          input.contextSnapshotId,
          input.compiledPromptId,
          input.agentPresetVersionId,
          input.promptTemplateVersionId,
          input.providerId,
          input.providerBaseUrl,
          input.reasoningEffort ?? null,
          input.modelId,
          input.credentialRef,
          input.dataOutboundApproved ? 1 : 0,
          input.idempotencyKey,
          input.intentHash,
          input.createdAt,
          input.instruction,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_messages (
            message_id, project_id, stage_id, run_id, role, content, created_at
          ) VALUES (?, ?, ?, ?, 'user', ?, ?)`,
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

  public replayStart(
    stageId: ExecutableStoryStageAgentStageId,
    idempotencyKey: string,
    intentHash: string,
  ): StoryStageAgentWorkspace | undefined {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash FROM narrative_stage_agent_runs
        WHERE project_id = ? AND stage_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, stageId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) {
      throw new NarrativeError('CONFLICT', 'Stage Agent idempotency key was reused.');
    }
    return this.getWorkspace(stageId);
  }

  public startAttempt(
    attemptId: string,
    runId: string,
    adapterVersion: string,
    startedAt: string,
  ): StageAgentExecutionRecord {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE narrative_stage_agent_runs
          SET status = 'running', attempt_count = attempt_count + 1
          WHERE run_id = ? AND project_id = ? AND status = 'prepared'`,
        )
        .run(runId, this.projectId).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Stage Agent run is not prepared.');
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_attempts (
            attempt_id, run_id, attempt_number, runtime_adapter_version, status, started_at
          ) SELECT ?, run_id, attempt_count, ?, 'running', ?
          FROM narrative_stage_agent_runs WHERE run_id = ?`,
        )
        .run(attemptId, adapterVersion, startedAt, runId);
      const row = this.database
        .prepare(
          `SELECT run.run_id AS runId, run.stage_id AS stageId,
            run.provider_kind AS providerId, run.provider_base_url AS providerBaseUrl,
            run.model_id AS modelId, run.reasoning_effort AS reasoningEffort, run.credential_ref AS credentialRef,
            prompt.system_prompt AS systemPrompt, prompt.user_prompt AS userPrompt
          FROM narrative_stage_agent_runs run
          JOIN narrative_stage_agent_compiled_prompts prompt
            ON prompt.compiled_prompt_id = run.compiled_prompt_id
          WHERE run.run_id = ? AND run.project_id = ?`,
        )
        .get(runId, this.projectId) as StageAgentExecutionRecord | undefined;
      if (row === undefined)
        throw new NarrativeError('NOT_FOUND', 'Stage Agent run was not found.');
      return row;
    })();
  }

  public completeRun(input: {
    readonly assistantMessage: string;
    readonly assistantMessageId: string;
    readonly attemptId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly completedAt: string;
    readonly content: StoryStageAgentProposal;
    readonly eventId: string;
    readonly runId: string;
  }): void {
    const content = storyStageAgentProposalSchema.parse(input.content);
    this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE narrative_stage_agent_runs SET status = 'reviewable', completed_at = ?
          WHERE run_id = ? AND project_id = ? AND stage_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, input.runId, this.projectId, content.stageId).changes;
      if (changed !== 1)
        throw new NarrativeError('CONFLICT', 'Stage Agent run is no longer active.');
      this.database
        .prepare(
          `UPDATE narrative_stage_agent_attempts SET status = 'completed', completed_at = ?
          WHERE attempt_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, input.attemptId, input.runId);
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_candidates (
            candidate_id, run_id, project_id, stage_id, content_json, status, created_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          content.stageId,
          JSON.stringify(content),
          input.completedAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_messages (
            message_id, project_id, stage_id, run_id, role, content, candidate_id, created_at
          ) VALUES (?, ?, ?, ?, 'assistant', ?, ?, ?)`,
        )
        .run(
          input.assistantMessageId,
          this.projectId,
          content.stageId,
          input.runId,
          input.assistantMessage,
          input.candidateId,
          input.completedAt,
        );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        content.stageId,
        'StoryStageAgentCandidateCreated',
        input.completedAt,
        {
          candidateId: input.candidateId,
          runId: input.runId,
        },
      );
    })();
  }

  public failRun(runId: string, attemptId: string, errorCode: string, completedAt: string): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE narrative_stage_agent_runs SET status = 'failed', error_code = ?, completed_at = ?
        WHERE run_id = ? AND project_id = ? AND status = 'running'`,
        )
        .run(errorCode, completedAt, runId, this.projectId);
      this.database
        .prepare(
          `UPDATE narrative_stage_agent_attempts SET status = 'failed', error_code = ?, completed_at = ?
        WHERE attempt_id = ? AND status = 'running'`,
        )
        .run(errorCode, completedAt, attemptId);
    })();
  }

  public cancelRun(runId: string, completedAt: string): boolean {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE narrative_stage_agent_runs SET status = 'cancelled', completed_at = ?
        WHERE run_id = ? AND project_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(completedAt, runId, this.projectId).changes;
      this.database
        .prepare(
          `UPDATE narrative_stage_agent_attempts SET status = 'cancelled', completed_at = ?
        WHERE run_id = ? AND status = 'running'`,
        )
        .run(completedAt, runId);
      return changed === 1;
    })();
  }

  public rejectCandidate(input: {
    readonly auditId: string;
    readonly candidateId: string;
    readonly eventId: string;
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly stageId: ExecutableStoryStageAgentStageId;
  }): void {
    this.database.transaction(() => {
      if (this.#replayReview(input.idempotencyKey, input.candidateId, 'reject')) return;
      const changed = this.database
        .prepare(
          `UPDATE narrative_stage_agent_candidates SET status = 'rejected', reviewed_at = ?
        WHERE candidate_id = ? AND project_id = ? AND stage_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, input.candidateId, this.projectId, input.stageId).changes;
      if (changed !== 1)
        throw new NarrativeError('CONFLICT', 'Stage Agent candidate is not pending.');
      this.#insertReviewCommand(
        input.idempotencyKey,
        input.candidateId,
        'reject',
        input.occurredAt,
      );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        input.stageId,
        'StoryStageAgentCandidateRejected',
        input.occurredAt,
        { candidateId: input.candidateId },
      );
    })();
  }

  public getCandidate(
    candidateId: string,
    stageId: ExecutableStoryStageAgentStageId,
  ): StageAgentCandidateRecord {
    const row = this.database
      .prepare(
        `SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
        candidate.stage_id AS stageId, candidate.content_json AS contentJson,
        candidate.status, run.base_story_baseline_id AS baseStoryBaselineId
      FROM narrative_stage_agent_candidates candidate
      JOIN narrative_stage_agent_runs run ON run.run_id = candidate.run_id
      WHERE candidate.candidate_id = ? AND candidate.project_id = ? AND candidate.stage_id = ?`,
      )
      .get(candidateId, this.projectId, stageId) as
      (CandidateRow & { readonly baseStoryBaselineId: string }) | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Stage Agent candidate was not found.');
    return {
      baseStoryBaselineId: row.baseStoryBaselineId,
      candidateId: row.candidateId,
      content: storyStageAgentProposalSchema.parse(JSON.parse(row.contentJson) as unknown),
      runId: row.runId,
      stageId: row.stageId,
      status: row.status as StageAgentCandidateRecord['status'],
    };
  }

  public beginAdoption(input: {
    readonly adoptionId: string;
    readonly candidate: StageAgentCandidateRecord;
    readonly createdAt: string;
    readonly idempotencyKey: string;
    readonly steps: readonly {
      readonly commandIdempotencyKey: string;
      readonly proposalKey: string | null;
      readonly stepIndex: number;
      readonly stepKind: AdoptionStep['stepKind'];
    }[];
  }): AdoptionRecord {
    return this.database.transaction(() => {
      const replay = this.#replayReview(input.idempotencyKey, input.candidate.candidateId, 'adopt');
      if (replay) return this.#readAdoption(input.candidate.candidateId);
      if (input.candidate.status !== 'pending') {
        throw new NarrativeError('CONFLICT', 'Stage Agent candidate is not pending.');
      }
      const existing = this.database
        .prepare(
          'SELECT idempotency_key AS idempotencyKey FROM narrative_stage_agent_adoptions WHERE candidate_id = ?',
        )
        .get(input.candidate.candidateId) as { readonly idempotencyKey: string } | undefined;
      if (existing !== undefined) {
        throw new NarrativeError('CONFLICT', 'Stage Agent candidate already has another adoption.');
      }
      this.database
        .prepare(
          `INSERT INTO narrative_stage_agent_adoptions (
          adoption_id, candidate_id, run_id, project_id, stage_id, idempotency_key,
          status, from_story_baseline_id, adopted_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'running', ?, 'user', ?)`,
        )
        .run(
          input.adoptionId,
          input.candidate.candidateId,
          input.candidate.runId,
          this.projectId,
          input.candidate.stageId,
          input.idempotencyKey,
          input.candidate.baseStoryBaselineId,
          input.createdAt,
        );
      const insertStep = this.database.prepare(
        `INSERT INTO narrative_stage_agent_adoption_steps (
          adoption_id, step_index, step_kind, proposal_key,
          command_idempotency_key, status
        ) VALUES (?, ?, ?, ?, ?, 'pending')`,
      );
      for (const step of input.steps) {
        insertStep.run(
          input.adoptionId,
          step.stepIndex,
          step.stepKind,
          step.proposalKey,
          step.commandIdempotencyKey,
        );
      }
      this.#insertReviewCommand(
        input.idempotencyKey,
        input.candidate.candidateId,
        'adopt',
        input.createdAt,
      );
      return this.#readAdoption(input.candidate.candidateId);
    })();
  }

  public replayAdoption(candidateId: string, idempotencyKey: string): AdoptionRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT candidate_id AS candidateId FROM narrative_stage_agent_adoptions
        WHERE project_id = ? AND candidate_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, candidateId, idempotencyKey) as
      { readonly candidateId: string } | undefined;
    return row === undefined ? undefined : this.#readAdoption(row.candidateId);
  }

  public completeAdoptionStep(input: {
    readonly adoptionId: string;
    readonly completedAt: string;
    readonly resultRecordId: string;
    readonly resultStoryBaselineId: string;
    readonly stepIndex: number;
  }): void {
    const changed = this.database
      .prepare(
        `UPDATE narrative_stage_agent_adoption_steps
      SET status = 'completed', result_record_id = ?, result_story_baseline_id = ?, completed_at = ?
      WHERE adoption_id = ? AND step_index = ? AND status = 'pending'`,
      )
      .run(
        input.resultRecordId,
        input.resultStoryBaselineId,
        input.completedAt,
        input.adoptionId,
        input.stepIndex,
      ).changes;
    if (changed !== 1) throw new NarrativeError('CONFLICT', 'Adoption step is not pending.');
  }

  public completeAdoption(input: {
    readonly adoptionId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly changedRecordIds: readonly string[];
    readonly completedAt: string;
    readonly eventId: string;
    readonly finalStoryBaselineId: string;
    readonly stageId: ExecutableStoryStageAgentStageId;
  }): void {
    this.database.transaction(() => {
      const pending = this.database
        .prepare(
          `SELECT 1 FROM narrative_stage_agent_adoption_steps
        WHERE adoption_id = ? AND status = 'pending' LIMIT 1`,
        )
        .get(input.adoptionId);
      if (pending !== undefined)
        throw new NarrativeError('CONFLICT', 'Adoption steps are incomplete.');
      const changed = this.database
        .prepare(
          `UPDATE narrative_stage_agent_adoptions SET status = 'completed',
          final_story_baseline_id = ?, changed_record_ids_json = ?, completed_at = ?
        WHERE adoption_id = ? AND status = 'running'`,
        )
        .run(
          input.finalStoryBaselineId,
          JSON.stringify(input.changedRecordIds),
          input.completedAt,
          input.adoptionId,
        ).changes;
      if (changed !== 1) return;
      this.database
        .prepare(
          `UPDATE narrative_stage_agent_candidates SET status = 'adopted', reviewed_at = ?
        WHERE candidate_id = ? AND status = 'pending'`,
        )
        .run(input.completedAt, input.candidateId);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        input.stageId,
        'StoryStageAgentCandidateAdopted',
        input.completedAt,
        {
          candidateId: input.candidateId,
          changedRecordIds: input.changedRecordIds,
          finalStoryBaselineId: input.finalStoryBaselineId,
        },
      );
    })();
  }

  public getAdoption(candidateId: string): AdoptionRecord {
    return this.#readAdoption(candidateId);
  }

  #readAdoption(candidateId: string): AdoptionRecord {
    const row = this.database
      .prepare(
        `SELECT adoption_id AS adoptionId, candidate_id AS candidateId,
        stage_id AS stageId, status, from_story_baseline_id AS fromStoryBaselineId,
        final_story_baseline_id AS finalStoryBaselineId,
        changed_record_ids_json AS changedRecordIdsJson
      FROM narrative_stage_agent_adoptions
      WHERE candidate_id = ? AND project_id = ?`,
      )
      .get(candidateId, this.projectId) as
      | {
          readonly adoptionId: string;
          readonly candidateId: string;
          readonly changedRecordIdsJson: string | null;
          readonly finalStoryBaselineId: string | null;
          readonly fromStoryBaselineId: string;
          readonly stageId: ExecutableStoryStageAgentStageId;
          readonly status: AdoptionRecord['status'];
        }
      | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Stage Agent adoption was not found.');
    const steps = this.database
      .prepare(
        `SELECT step_index AS stepIndex, step_kind AS stepKind,
        proposal_key AS proposalKey, command_idempotency_key AS commandIdempotencyKey,
        status, result_record_id AS resultRecordId,
        result_story_baseline_id AS resultStoryBaselineId, completed_at AS completedAt
      FROM narrative_stage_agent_adoption_steps
      WHERE adoption_id = ? ORDER BY step_index`,
      )
      .all(row.adoptionId) as readonly AdoptionStep[];
    return {
      adoptionId: row.adoptionId,
      candidateId: row.candidateId,
      changedRecordIds:
        row.changedRecordIdsJson === null ? [] : (JSON.parse(row.changedRecordIdsJson) as string[]),
      finalStoryBaselineId: row.finalStoryBaselineId,
      fromStoryBaselineId: row.fromStoryBaselineId,
      stageId: row.stageId,
      status: row.status,
      steps,
    };
  }

  #replayReview(
    idempotencyKey: string,
    candidateId: string,
    operation: 'adopt' | 'reject',
  ): boolean {
    const row = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
      FROM narrative_stage_agent_review_commands
      WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.projectId) as
      { readonly candidateId: string; readonly operation: string } | undefined;
    if (row === undefined) return false;
    if (row.candidateId !== candidateId || row.operation !== operation) {
      throw new NarrativeError('CONFLICT', 'Stage Agent review idempotency key was reused.');
    }
    return true;
  }

  #insertReviewCommand(
    idempotencyKey: string,
    candidateId: string,
    operation: 'adopt' | 'reject',
    createdAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO narrative_stage_agent_review_commands (
        idempotency_key, project_id, candidate_id, operation, created_at
      ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.projectId, candidateId, operation, createdAt);
  }

  #insertEvent(
    auditId: string,
    eventId: string,
    stageId: ExecutableStoryStageAgentStageId,
    eventType:
      | 'StoryStageAgentCandidateAdopted'
      | 'StoryStageAgentCandidateCreated'
      | 'StoryStageAgentCandidateRejected',
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const json = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO narrative_stage_agent_audit_log (
        audit_id, project_id, stage_id, event_type, occurred_at, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, stageId, eventType, occurredAt, json);
    this.database
      .prepare(
        `INSERT INTO narrative_stage_agent_outbox (
        event_id, project_id, stage_id, event_type, occurred_at, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(eventId, this.projectId, stageId, eventType, occurredAt, json);
  }
}
