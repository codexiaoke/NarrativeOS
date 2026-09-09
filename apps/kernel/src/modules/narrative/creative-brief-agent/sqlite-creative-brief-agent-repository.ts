import type { AiReasoningEffort } from '@narrativeos/contracts';
import path from 'node:path';

import {
  creativeBriefAgentWorkspaceSchema,
  creativeBriefAgentCandidateSchema,
  creativeBriefCandidateContentSchema,
  type CreativeBriefAgentWorkspace,
  type CreativeBriefCandidateHistoryEntry,
  type CreativeBriefCandidateContent,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';

interface RunRow {
  readonly agentPresetVersionId: string;
  readonly attemptCount: number;
  readonly baseClassificationVersionId: string | null;
  readonly completedAt: string | null;
  readonly contextSnapshotId: string;
  readonly createdAt: string;
  readonly errorCode: string | null;
  readonly modelId: string;
  readonly promptTemplateVersionId: string;
  readonly providerId: string;
  readonly runId: string;
  readonly status: string;
  readonly targetCanonScopeId: string;
}

interface CandidateRow {
  readonly baseClassificationVersionId: string | null;
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
  readonly runId: string;
  readonly status: string;
  readonly targetCanonScopeId: string;
}

interface MessageRow {
  readonly candidateId: string | null;
  readonly content: string;
  readonly createdAt: string;
  readonly messageId: string;
  readonly role: 'assistant' | 'user';
  readonly runId: string;
}

export interface CreativeBriefPreparedRun {
  readonly agentPresetVersionId: string;
  readonly baseClassificationVersionId: string | null;
  readonly baseStoryBaselineId: string;
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly compiledPromptId: string;
  readonly contextContent: string;
  readonly contextHash: string;
  readonly contextPolicyVersionId: string;
  readonly contextSnapshotId: string;
  readonly credentialRef: string | null;
  readonly createdAt: string;
  readonly dataOutboundApproved: boolean;
  readonly idempotencyKey: string;
  readonly instruction: string;
  readonly intentHash: string;
  readonly layersJson: string;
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
  readonly skillVersionId: string;
  readonly systemPrompt: string;
  readonly targetCanonScopeId: string;
  readonly toolPolicyVersionId: string;
  readonly userPrompt: string;
  readonly userMessageId: string;
  readonly vocabularyReleaseId: string;
}

export interface CreativeBriefExecutionRecord {
  readonly credentialRef: string | null;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly runId: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface CreativeBriefCandidateForAdoption {
  readonly baseClassificationVersionId: string | null;
  readonly candidateId: string;
  readonly content: CreativeBriefCandidateContent;
  readonly runId: string;
  readonly status: 'adopted' | 'pending' | 'rejected';
  readonly targetCanonScopeId: string;
}

interface ReviewCommandRow {
  readonly candidateId: string;
  readonly operation: 'adopt' | 'reject';
}

export class SqliteCreativeBriefAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteCreativeBriefAgentRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0031_project_creative_brief_conversation');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Creative Brief Agent storage is unavailable.');
    }
    return new SqliteCreativeBriefAgentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public interruptActiveRuns(completedAt: string): void {
    this.database
      .prepare(
        `UPDATE agent_runs SET status = 'interrupted', error_code = 'KERNEL_RESTARTED',
          completed_at = ? WHERE project_id = ? AND status IN ('prepared', 'running')
          AND run_id IN (SELECT run_id FROM narrative_creative_brief_agent_runs)`,
      )
      .run(completedAt, this.projectId);
    this.database
      .prepare(
        `UPDATE agent_attempts SET status = 'failed', error_code = 'KERNEL_RESTARTED',
          completed_at = ? WHERE status = 'running' AND run_id IN (
            SELECT run.run_id FROM agent_runs run
            JOIN narrative_creative_brief_agent_runs brief ON brief.run_id = run.run_id
            WHERE run.project_id = ? AND run.status = 'interrupted'
          )`,
      )
      .run(completedAt, this.projectId);
  }

  public getWorkspace(): CreativeBriefAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT run.run_id AS runId, run.context_snapshot_id AS contextSnapshotId,
          run.agent_preset_version_id AS agentPresetVersionId,
          run.prompt_template_version_id AS promptTemplateVersionId,
          run.provider_kind AS providerId, run.model_id AS modelId,
          run.status, run.attempt_count AS attemptCount, run.error_code AS errorCode,
          run.created_at AS createdAt, run.completed_at AS completedAt,
          brief.target_canon_scope_id AS targetCanonScopeId,
          brief.base_classification_version_id AS baseClassificationVersionId
        FROM narrative_creative_brief_agent_runs brief
        JOIN agent_runs run ON run.run_id = brief.run_id
        WHERE brief.project_id = ? ORDER BY run.created_at DESC, run.run_id DESC LIMIT 1`,
      )
      .get(this.projectId) as RunRow | undefined;
    const candidate = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, run_id AS runId,
          target_canon_scope_id AS targetCanonScopeId,
          base_classification_version_id AS baseClassificationVersionId,
          content_json AS contentJson, status, created_at AS createdAt
        FROM narrative_creative_brief_candidates WHERE project_id = ? AND status != 'rejected'
        ORDER BY created_at DESC, candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId) as CandidateRow | undefined;
    const messages = this.database
      .prepare(
        `SELECT message_id AS messageId, run_id AS runId, role, content,
          candidate_id AS candidateId, created_at AS createdAt
        FROM narrative_creative_brief_messages WHERE project_id = ?
        ORDER BY created_at ASC, message_id ASC LIMIT 100`,
      )
      .all(this.projectId) as MessageRow[];
    return creativeBriefAgentWorkspaceSchema.parse({
      activeRun: run ?? null,
      latestCandidate:
        candidate === undefined
          ? null
          : {
              baseClassificationVersionId: candidate.baseClassificationVersionId,
              candidateId: candidate.candidateId,
              content: JSON.parse(candidate.contentJson) as unknown,
              createdAt: candidate.createdAt,
              runId: candidate.runId,
              status: candidate.status,
              targetCanonScopeId: candidate.targetCanonScopeId,
            },
      messages,
    });
  }

  public getCandidateHistory(): readonly CreativeBriefCandidateHistoryEntry[] {
    const rows = this.database
      .prepare(
        `WITH candidate_history AS (
          SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
            candidate.target_canon_scope_id AS targetCanonScopeId,
            candidate.base_classification_version_id AS baseClassificationVersionId,
            candidate.content_json AS contentJson, candidate.status,
            candidate.created_at AS createdAt, message.content AS instruction,
            ROW_NUMBER() OVER (
              ORDER BY candidate.created_at ASC, candidate.candidate_id ASC
            ) AS revision
          FROM narrative_creative_brief_candidates candidate
          JOIN narrative_creative_brief_messages message
            ON message.run_id = candidate.run_id AND message.role = 'user'
          WHERE candidate.project_id = ?
        )
        SELECT * FROM candidate_history ORDER BY revision DESC LIMIT 50`,
      )
      .all(this.projectId) as readonly (CandidateRow & {
      readonly instruction: string;
      readonly revision: number;
    })[];
    return rows.map((row) => ({
      candidate: creativeBriefAgentCandidateSchema.parse({
        baseClassificationVersionId: row.baseClassificationVersionId,
        candidateId: row.candidateId,
        content: creativeBriefCandidateContentSchema.parse(JSON.parse(row.contentJson) as unknown),
        createdAt: row.createdAt,
        runId: row.runId,
        status: row.status,
        targetCanonScopeId: row.targetCanonScopeId,
      }),
      instruction: row.instruction,
      revision: row.revision,
    }));
  }

  public getConversationHistory(): readonly MessageRow[] {
    return this.database
      .prepare(
        `SELECT message_id AS messageId, run_id AS runId, role, content,
          candidate_id AS candidateId, created_at AS createdAt
        FROM narrative_creative_brief_messages WHERE project_id = ?
        ORDER BY created_at DESC, message_id DESC LIMIT 40`,
      )
      .all(this.projectId)
      .reverse() as MessageRow[];
  }

  public prepareRun(input: CreativeBriefPreparedRun): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `INSERT INTO agent_context_snapshots (
            context_snapshot_id, project_id, story_baseline_id, canon_scope_id,
            ontology_release_id, branch_id, reality_frame_id, content_json,
            content_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.contextSnapshotId,
          this.projectId,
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
          `INSERT INTO agent_compiled_prompts (
            compiled_prompt_id, context_snapshot_id, agent_preset_version_id,
            skill_version_id, context_policy_version_id, tool_policy_version_id,
            prompt_template_version_id, output_contract_version_id, layers_json,
            system_prompt, user_prompt, content_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.compiledPromptId,
          input.contextSnapshotId,
          input.agentPresetVersionId,
          input.skillVersionId,
          input.contextPolicyVersionId,
          input.toolPolicyVersionId,
          input.promptTemplateVersionId,
          input.outputContractVersionId,
          input.layersJson,
          input.systemPrompt,
          input.userPrompt,
          input.promptHash,
          input.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO agent_runs (
            run_id, project_id, base_story_baseline_id, context_snapshot_id,
            compiled_prompt_id, agent_preset_version_id, prompt_template_version_id,
            provider_kind, provider_base_url, reasoning_effort, model_id, credential_ref,
            data_outbound_approved, idempotency_key, intent_hash,
            status, attempt_count, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'prepared', 0, ?)`,
        )
        .run(
          input.runId,
          this.projectId,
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
        );
      this.database
        .prepare(
          `INSERT INTO narrative_creative_brief_agent_runs (
            run_id, project_id, target_canon_scope_id, base_classification_version_id,
            vocabulary_release_id
          ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          input.runId,
          this.projectId,
          input.targetCanonScopeId,
          input.baseClassificationVersionId,
          input.vocabularyReleaseId,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_creative_brief_messages (
            message_id, project_id, run_id, role, content, candidate_id, created_at
          ) VALUES (?, ?, ?, 'user', ?, NULL, ?)`,
        )
        .run(input.userMessageId, this.projectId, input.runId, input.instruction, input.createdAt);
    })();
  }

  public replayStart(
    idempotencyKey: string,
    intentHash: string,
  ): CreativeBriefAgentWorkspace | undefined {
    const row = this.database
      .prepare(
        `SELECT run.intent_hash AS intentHash FROM agent_runs run
        JOIN narrative_creative_brief_agent_runs brief ON brief.run_id = run.run_id
        WHERE run.project_id = ? AND run.idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) {
      throw new NarrativeError('CONFLICT', 'Idempotency key was reused for another Brief run.');
    }
    return this.getWorkspace();
  }

  public startAttempt(
    attemptId: string,
    runId: string,
    adapterVersion: string,
    startedAt: string,
  ): CreativeBriefExecutionRecord {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE agent_runs SET status = 'running', attempt_count = attempt_count + 1
          WHERE run_id = ? AND project_id = ? AND status = 'prepared'
          AND run_id IN (SELECT run_id FROM narrative_creative_brief_agent_runs)`,
        )
        .run(runId, this.projectId).changes;
      if (changed !== 1)
        throw new NarrativeError('CONFLICT', 'Creative Brief Agent run is not prepared.');
      this.database
        .prepare(
          `INSERT INTO agent_attempts (
            attempt_id, run_id, attempt_number, runtime_adapter_version, status, started_at
          ) SELECT ?, run_id, attempt_count, ?, 'running', ? FROM agent_runs WHERE run_id = ?`,
        )
        .run(attemptId, adapterVersion, startedAt, runId);
      const row = this.database
        .prepare(
          `SELECT run.run_id AS runId, run.provider_kind AS providerId,
            run.provider_base_url AS providerBaseUrl, run.model_id AS modelId, run.reasoning_effort AS reasoningEffort,
            run.credential_ref AS credentialRef,
            prompt.system_prompt AS systemPrompt, prompt.user_prompt AS userPrompt
          FROM agent_runs run
          JOIN agent_compiled_prompts prompt ON prompt.compiled_prompt_id = run.compiled_prompt_id
          JOIN narrative_creative_brief_agent_runs brief ON brief.run_id = run.run_id
          WHERE run.run_id = ? AND run.project_id = ?`,
        )
        .get(runId, this.projectId) as CreativeBriefExecutionRecord | undefined;
      if (row === undefined)
        throw new NarrativeError('NOT_FOUND', 'Creative Brief Agent run was not found.');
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
    readonly content: CreativeBriefCandidateContent;
    readonly eventId: string;
    readonly runId: string;
  }): void {
    const content = creativeBriefCandidateContentSchema.parse(input.content);
    this.database.transaction(() => {
      const binding = this.database
        .prepare(
          `SELECT target_canon_scope_id AS targetCanonScopeId,
            base_classification_version_id AS baseClassificationVersionId
          FROM narrative_creative_brief_agent_runs WHERE run_id = ? AND project_id = ?`,
        )
        .get(input.runId, this.projectId) as
        | {
            readonly baseClassificationVersionId: string | null;
            readonly targetCanonScopeId: string;
          }
        | undefined;
      if (binding === undefined)
        throw new NarrativeError('NOT_FOUND', 'Creative Brief Agent run was not found.');
      const changed = this.database
        .prepare(
          `UPDATE agent_runs SET status = 'reviewable', completed_at = ?
          WHERE run_id = ? AND project_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, input.runId, this.projectId).changes;
      if (changed !== 1)
        throw new NarrativeError('CONFLICT', 'Creative Brief Agent run is no longer active.');
      this.database
        .prepare(
          `UPDATE agent_attempts SET status = 'completed', completed_at = ?
          WHERE attempt_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, input.attemptId, input.runId);
      this.database
        .prepare(
          `INSERT INTO narrative_creative_brief_candidates (
            candidate_id, run_id, project_id, target_canon_scope_id,
            base_classification_version_id, content_json, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          binding.targetCanonScopeId,
          binding.baseClassificationVersionId,
          JSON.stringify(content),
          input.completedAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_creative_brief_messages (
            message_id, project_id, run_id, role, content, candidate_id, created_at
          ) VALUES (?, ?, ?, 'assistant', ?, ?, ?)`,
        )
        .run(
          input.assistantMessageId,
          this.projectId,
          input.runId,
          input.assistantMessage,
          input.candidateId,
          input.completedAt,
        );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'CreativeBriefCandidateCreated',
        input.completedAt,
        { candidateId: input.candidateId, runId: input.runId },
      );
    })();
  }

  public failRun(runId: string, attemptId: string, errorCode: string, completedAt: string): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE agent_runs SET status = 'failed', error_code = ?, completed_at = ?
          WHERE run_id = ? AND project_id = ? AND status = 'running'
          AND run_id IN (SELECT run_id FROM narrative_creative_brief_agent_runs)`,
        )
        .run(errorCode, completedAt, runId, this.projectId);
      this.database
        .prepare(
          `UPDATE agent_attempts SET status = 'failed', error_code = ?, completed_at = ?
          WHERE attempt_id = ? AND status = 'running'`,
        )
        .run(errorCode, completedAt, attemptId);
    })();
  }

  public cancelRun(runId: string, completedAt: string): boolean {
    const changed = this.database
      .prepare(
        `UPDATE agent_runs SET status = 'cancelled', error_code = NULL, completed_at = ?
        WHERE run_id = ? AND project_id = ? AND status IN ('prepared', 'running')
        AND run_id IN (SELECT run_id FROM narrative_creative_brief_agent_runs)`,
      )
      .run(completedAt, runId, this.projectId).changes;
    this.database
      .prepare(
        `UPDATE agent_attempts SET status = 'cancelled', completed_at = ?
        WHERE run_id = ? AND status = 'running'`,
      )
      .run(completedAt, runId);
    return changed === 1;
  }

  public getCandidateForAdoption(candidateId: string): CreativeBriefCandidateForAdoption {
    const row = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, run_id AS runId,
          target_canon_scope_id AS targetCanonScopeId,
          base_classification_version_id AS baseClassificationVersionId,
          content_json AS contentJson, status
        FROM narrative_creative_brief_candidates
        WHERE candidate_id = ? AND project_id = ?`,
      )
      .get(candidateId, this.projectId) as
      | (Omit<CandidateRow, 'createdAt'> & {
          readonly status: 'adopted' | 'pending' | 'rejected';
        })
      | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Creative Brief candidate was not found.');
    return {
      baseClassificationVersionId: row.baseClassificationVersionId,
      candidateId: row.candidateId,
      content: creativeBriefCandidateContentSchema.parse(JSON.parse(row.contentJson) as unknown),
      runId: row.runId,
      status: row.status,
      targetCanonScopeId: row.targetCanonScopeId,
    };
  }

  public getAdoptedClassificationVersionId(
    idempotencyKey: string,
    candidateId: string,
  ): string | undefined {
    const command = this.#readReviewCommand(idempotencyKey);
    if (command === undefined) return undefined;
    if (command.candidateId !== candidateId || command.operation !== 'adopt') {
      throw new NarrativeError('CONFLICT', 'Idempotency key was reused for another review.');
    }
    const adoption = this.database
      .prepare(
        `SELECT narrative_classification_version_id AS classificationVersionId
        FROM narrative_creative_brief_adoptions
        WHERE project_id = ? AND candidate_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, candidateId, idempotencyKey) as
      { readonly classificationVersionId: string } | undefined;
    return adoption?.classificationVersionId;
  }

  public recordAdoption(input: {
    readonly adoptionId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly classificationVersionId: string;
    readonly eventId: string;
    readonly idempotencyKey: string;
    readonly occurredAt: string;
  }): void {
    this.database.transaction(() => {
      const receipt = this.#readReviewCommand(input.idempotencyKey);
      if (receipt !== undefined) {
        if (receipt.candidateId !== input.candidateId || receipt.operation !== 'adopt') {
          throw new NarrativeError('CONFLICT', 'Idempotency key was reused for another review.');
        }
        return;
      }
      const candidate = this.getCandidateForAdoption(input.candidateId);
      if (candidate.status !== 'pending')
        throw new NarrativeError('CONFLICT', 'Creative Brief candidate is not pending.');
      this.database
        .prepare(
          `INSERT INTO narrative_creative_brief_adoptions (
            adoption_id, candidate_id, run_id, project_id,
            narrative_classification_version_id, idempotency_key, adopted_by, adopted_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          input.adoptionId,
          input.candidateId,
          candidate.runId,
          this.projectId,
          input.classificationVersionId,
          input.idempotencyKey,
          input.occurredAt,
        );
      this.database
        .prepare(
          `UPDATE narrative_creative_brief_candidates SET status = 'adopted', reviewed_at = ?
          WHERE candidate_id = ? AND project_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, input.candidateId, this.projectId);
      this.#insertReviewCommand(input.idempotencyKey, input.candidateId, 'adopt', input.occurredAt);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'CreativeBriefCandidateAdopted',
        input.occurredAt,
        { candidateId: input.candidateId, classificationVersionId: input.classificationVersionId },
      );
    })();
  }

  public rejectCandidate(input: {
    readonly auditId: string;
    readonly candidateId: string;
    readonly eventId: string;
    readonly idempotencyKey: string;
    readonly occurredAt: string;
  }): void {
    this.database.transaction(() => {
      const receipt = this.#readReviewCommand(input.idempotencyKey);
      if (receipt !== undefined) {
        if (receipt.candidateId !== input.candidateId || receipt.operation !== 'reject') {
          throw new NarrativeError('CONFLICT', 'Idempotency key was reused for another review.');
        }
        return;
      }
      const changed = this.database
        .prepare(
          `UPDATE narrative_creative_brief_candidates SET status = 'rejected', reviewed_at = ?
          WHERE candidate_id = ? AND project_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, input.candidateId, this.projectId).changes;
      if (changed !== 1)
        throw new NarrativeError('CONFLICT', 'Creative Brief candidate is not pending.');
      this.#insertReviewCommand(
        input.idempotencyKey,
        input.candidateId,
        'reject',
        input.occurredAt,
      );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'CreativeBriefCandidateRejected',
        input.occurredAt,
        { candidateId: input.candidateId },
      );
    })();
  }

  #readReviewCommand(idempotencyKey: string): ReviewCommandRow | undefined {
    return this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM narrative_creative_brief_review_commands
        WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.projectId) as ReviewCommandRow | undefined;
  }

  #insertReviewCommand(
    idempotencyKey: string,
    candidateId: string,
    operation: 'adopt' | 'reject',
    createdAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO narrative_creative_brief_review_commands (
          idempotency_key, project_id, candidate_id, operation, created_at
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.projectId, candidateId, operation, createdAt);
  }

  #insertEvent(
    auditId: string,
    eventId: string,
    eventType:
      | 'CreativeBriefCandidateCreated'
      | 'CreativeBriefCandidateRejected'
      | 'CreativeBriefCandidateAdopted',
    occurredAt: string,
    payload: Readonly<Record<string, string>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO narrative_creative_brief_agent_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, eventType, occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO narrative_creative_brief_agent_outbox (
          event_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(eventId, this.projectId, eventType, occurredAt, payloadJson);
  }
}
