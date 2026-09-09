import type { AiReasoningEffort } from '@narrativeos/contracts';
import path from 'node:path';

import {
  storyAgentWorkspaceSchema,
  storyAgentCandidateSchema,
  storyCoreCandidateContentSchema,
  storyCoreDocumentSchema,
  type StoryAgentCandidateHistoryEntry,
  type StoryAgentWorkspace,
  type StoryCoreCandidateContent,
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
  readonly status: string;
}

interface CandidateRow {
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
  readonly runId: string;
  readonly status: string;
}

interface MessageRow {
  readonly candidateId: string | null;
  readonly content: string;
  readonly createdAt: string;
  readonly messageId: string;
  readonly role: 'assistant' | 'user';
  readonly runId: string;
}

export interface StoryAgentPreparedRun {
  readonly agentPresetVersionId: string;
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
  readonly layersJson: string;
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
  readonly skillVersionId: string;
  readonly systemPrompt: string;
  readonly toolPolicyVersionId: string;
  readonly userPrompt: string;
  readonly userMessageId: string;
}

export interface StoryAgentExecutionRecord {
  readonly credentialRef: string | null;
  readonly instruction: string;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly runId: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

export interface StoryAgentAdoptionIds {
  readonly adoptionId: string;
  readonly auditId: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly storyBaselineId: string;
  readonly storyDesignVersionId: string;
}

export class SqliteStoryAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteStoryAgentRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0033_project_story_core_workbench');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Story Agent storage is unavailable.');
    }
    return new SqliteStoryAgentRepository(database, scope.projectId);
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
          AND NOT EXISTS (
            SELECT 1 FROM narrative_creative_brief_agent_runs brief
            WHERE brief.run_id = agent_runs.run_id
          )`,
      )
      .run(completedAt, this.projectId);
    this.database
      .prepare(
        `UPDATE agent_attempts SET status = 'failed', error_code = 'KERNEL_RESTARTED',
          completed_at = ? WHERE status = 'running' AND run_id IN (
            SELECT run.run_id FROM agent_runs run
            WHERE run.project_id = ? AND run.status = 'interrupted'
              AND NOT EXISTS (
                SELECT 1 FROM narrative_creative_brief_agent_runs brief
                WHERE brief.run_id = run.run_id
              )
          )`,
      )
      .run(completedAt, this.projectId);
  }

  public getWorkspace(): StoryAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT run_id AS runId, base_story_baseline_id AS baseStoryBaselineId,
          context_snapshot_id AS contextSnapshotId,
          agent_preset_version_id AS agentPresetVersionId,
          prompt_template_version_id AS promptTemplateVersionId,
          provider_kind AS providerId, model_id AS modelId,
          status, attempt_count AS attemptCount,
          error_code AS errorCode, created_at AS createdAt, completed_at AS completedAt
        FROM agent_runs run WHERE run.project_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM narrative_creative_brief_agent_runs brief
            WHERE brief.run_id = run.run_id
          )
        ORDER BY run.created_at DESC, run.run_id DESC LIMIT 1`,
      )
      .get(this.projectId) as RunRow | undefined;
    const candidate = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, run_id AS runId, content_json AS contentJson,
          status, created_at AS createdAt FROM narrative_story_core_candidates
        WHERE project_id = ? AND status != 'rejected'
        ORDER BY created_at DESC, candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId) as CandidateRow | undefined;
    const messages = this.database
      .prepare(
        `SELECT message_id AS messageId, run_id AS runId, role, content,
          candidate_id AS candidateId, created_at AS createdAt
        FROM narrative_story_core_messages WHERE project_id = ?
        ORDER BY created_at ASC, message_id ASC LIMIT 100`,
      )
      .all(this.projectId) as MessageRow[];
    return storyAgentWorkspaceSchema.parse({
      activeRun: run ?? null,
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
    });
  }

  public getCandidateHistory(): readonly StoryAgentCandidateHistoryEntry[] {
    const rows = this.database
      .prepare(
        `WITH candidate_history AS (
          SELECT candidate.candidate_id AS candidateId, candidate.run_id AS runId,
            candidate.content_json AS contentJson, candidate.status,
            candidate.created_at AS createdAt, message.content AS instruction,
            ROW_NUMBER() OVER (
              ORDER BY candidate.created_at ASC, candidate.candidate_id ASC
            ) AS revision
          FROM narrative_story_core_candidates candidate
          JOIN narrative_story_core_messages message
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
      candidate: storyAgentCandidateSchema.parse({
        candidateId: row.candidateId,
        content: storyCoreCandidateContentSchema.parse(JSON.parse(row.contentJson) as unknown),
        createdAt: row.createdAt,
        runId: row.runId,
        status: row.status,
      }),
      instruction: row.instruction,
      revision: row.revision,
    }));
  }

  public getCandidateBaseStoryBaselineId(candidateId: string): string {
    const row = this.database
      .prepare(
        `SELECT run.base_story_baseline_id AS baseStoryBaselineId
        FROM narrative_story_core_candidates candidate
        JOIN agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.candidate_id = ? AND candidate.project_id = ?`,
      )
      .get(candidateId, this.projectId) as { readonly baseStoryBaselineId: string } | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Story Agent candidate was not found.');
    return row.baseStoryBaselineId;
  }

  public getConversationHistory(): readonly MessageRow[] {
    return this.database
      .prepare(
        `SELECT message_id AS messageId, run_id AS runId, role, content,
          candidate_id AS candidateId, created_at AS createdAt
        FROM narrative_story_core_messages WHERE project_id = ?
        ORDER BY created_at DESC, message_id DESC LIMIT 40`,
      )
      .all(this.projectId) as MessageRow[];
  }

  public prepareRun(input: StoryAgentPreparedRun): void {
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
          `INSERT INTO narrative_story_core_messages (
            message_id, project_id, run_id, role, content, candidate_id, created_at
          ) VALUES (?, ?, ?, 'user', ?, NULL, ?)`,
        )
        .run(input.userMessageId, this.projectId, input.runId, input.instruction, input.createdAt);
    })();
  }

  public replayStart(idempotencyKey: string, intentHash: string): StoryAgentWorkspace | undefined {
    const row = this.database
      .prepare(
        `SELECT run.intent_hash AS intentHash FROM agent_runs run
        WHERE run.project_id = ? AND run.idempotency_key = ?
          AND NOT EXISTS (
            SELECT 1 FROM narrative_creative_brief_agent_runs brief
            WHERE brief.run_id = run.run_id
          )`,
      )
      .get(this.projectId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) {
      throw new NarrativeError(
        'CONFLICT',
        'Idempotency key was reused for another Story Agent run.',
      );
    }
    return this.getWorkspace();
  }

  public startAttempt(
    attemptId: string,
    runId: string,
    adapterVersion: string,
    startedAt: string,
  ): StoryAgentExecutionRecord {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE agent_runs SET status = 'running', attempt_count = attempt_count + 1
          WHERE run_id = ? AND project_id = ? AND status = 'prepared'
            AND NOT EXISTS (
              SELECT 1 FROM narrative_creative_brief_agent_runs brief
              WHERE brief.run_id = agent_runs.run_id
            )`,
        )
        .run(runId, this.projectId).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Story Agent run is not prepared.');
      this.database
        .prepare(
          `INSERT INTO agent_attempts (
            attempt_id, run_id, attempt_number, runtime_adapter_version, status, started_at
          ) SELECT ?, run_id, attempt_count, ?, 'running', ? FROM agent_runs WHERE run_id = ?`,
        )
        .run(attemptId, adapterVersion, startedAt, runId);
      const row = this.database
        .prepare(
          `SELECT r.run_id AS runId, r.provider_kind AS providerId,
            r.provider_base_url AS providerBaseUrl, r.model_id AS modelId, r.reasoning_effort AS reasoningEffort,
            r.credential_ref AS credentialRef,
            p.system_prompt AS systemPrompt, p.user_prompt AS userPrompt,
            message.content AS instruction
          FROM agent_runs r JOIN agent_compiled_prompts p
            ON p.compiled_prompt_id = r.compiled_prompt_id
          JOIN narrative_story_core_messages message
            ON message.run_id = r.run_id AND message.role = 'user'
          WHERE r.run_id = ? AND r.project_id = ?
            AND NOT EXISTS (
              SELECT 1 FROM narrative_creative_brief_agent_runs brief
              WHERE brief.run_id = r.run_id
            )`,
        )
        .get(runId, this.projectId) as StoryAgentExecutionRecord | undefined;
      if (row === undefined)
        throw new NarrativeError('NOT_FOUND', 'Story Agent run was not found.');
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
    readonly content: StoryCoreCandidateContent;
    readonly eventId: string;
    readonly runId: string;
  }): void {
    const content = storyCoreCandidateContentSchema.parse(input.content);
    this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE agent_runs SET status = 'reviewable', completed_at = ?
          WHERE run_id = ? AND project_id = ? AND status = 'running'
            AND NOT EXISTS (
              SELECT 1 FROM narrative_creative_brief_agent_runs brief
              WHERE brief.run_id = agent_runs.run_id
            )`,
        )
        .run(input.completedAt, input.runId, this.projectId).changes;
      if (changed !== 1)
        throw new NarrativeError('CONFLICT', 'Story Agent run is no longer active.');
      this.database
        .prepare(
          `UPDATE agent_attempts SET status = 'completed', completed_at = ?
          WHERE attempt_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, input.attemptId, input.runId);
      this.database
        .prepare(
          `INSERT INTO narrative_story_core_candidates (
            candidate_id, run_id, project_id, content_json, status, created_at
          ) VALUES (?, ?, ?, ?, 'pending', ?)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          JSON.stringify(content),
          input.completedAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_story_core_messages (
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
        'StoryAgentCandidateCreated',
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
          `UPDATE agent_runs SET status = 'failed', error_code = ?, completed_at = ?
          WHERE run_id = ? AND project_id = ? AND status = 'running'
            AND NOT EXISTS (
              SELECT 1 FROM narrative_creative_brief_agent_runs brief
              WHERE brief.run_id = agent_runs.run_id
            )`,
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
          AND NOT EXISTS (
            SELECT 1 FROM narrative_creative_brief_agent_runs brief
            WHERE brief.run_id = agent_runs.run_id
          )`,
      )
      .run(completedAt, runId, this.projectId).changes;
    if (changed === 1) {
      this.database
        .prepare(
          `UPDATE agent_attempts SET status = 'cancelled', completed_at = ?
          WHERE run_id = ? AND status = 'running'`,
        )
        .run(completedAt, runId);
    }
    return changed === 1;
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
          `UPDATE narrative_story_core_candidates SET status = 'rejected', reviewed_at = ?
          WHERE candidate_id = ? AND project_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, input.candidateId, this.projectId).changes;
      if (changed !== 1) throw new NarrativeError('CONFLICT', 'Story candidate is not pending.');
      this.#insertReviewCommand(
        input.idempotencyKey,
        input.candidateId,
        'reject',
        input.occurredAt,
      );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'StoryAgentCandidateRejected',
        input.occurredAt,
        {
          candidateId: input.candidateId,
        },
      );
    })();
  }

  public adoptCandidate(input: {
    readonly candidateId: string;
    readonly idempotencyKey: string;
    readonly ids: StoryAgentAdoptionIds;
  }): void {
    try {
      this.database.transaction(() => {
        const receipt = this.#readReviewCommand(input.idempotencyKey);
        if (receipt !== undefined) {
          if (receipt.candidateId !== input.candidateId || receipt.operation !== 'adopt') {
            throw new NarrativeError('CONFLICT', 'Idempotency key was reused for another review.');
          }
          return;
        }
        const row = this.database
          .prepare(
            `SELECT c.content_json AS contentJson, c.status, c.run_id AS runId,
            r.base_story_baseline_id AS baseStoryBaselineId,
            r.compiled_prompt_id AS compiledPromptId,
            r.context_snapshot_id AS contextSnapshotId,
            n.narrative_project_id AS narrativeProjectId,
            n.current_story_baseline_id AS currentStoryBaselineId,
            n.current_story_design_version_id AS currentStoryDesignVersionId,
            n.target_canon_scope_id AS canonScopeId, n.main_branch_id AS mainBranchId,
            n.ontology_version_key AS ontologyReleaseId,
            b.main_reality_frame_id AS mainRealityFrameId
          FROM narrative_story_core_candidates c
          JOIN agent_runs r ON r.run_id = c.run_id
          JOIN narrative_projects n ON n.project_id = c.project_id
          JOIN story_baselines b ON b.story_baseline_id = n.current_story_baseline_id
          WHERE c.candidate_id = ? AND c.project_id = ?`,
          )
          .get(input.candidateId, this.projectId) as AdoptionRow | undefined;
        if (row === undefined)
          throw new NarrativeError('NOT_FOUND', 'Story candidate was not found.');
        if (row.status !== 'pending')
          throw new NarrativeError('CONFLICT', 'Story candidate is not pending.');
        if (row.currentStoryBaselineId !== row.baseStoryBaselineId) {
          throw new NarrativeError(
            'CONFLICT',
            'The story baseline changed after this candidate was generated.',
          );
        }
        const content = storyCoreCandidateContentSchema.parse(
          JSON.parse(row.contentJson) as unknown,
        );
        const versions = this.database
          .prepare(
            `SELECT
            (SELECT MAX(version) + 1 FROM story_design_versions WHERE narrative_project_id = ?) AS designVersion,
            (SELECT MAX(version) + 1 FROM story_baselines WHERE narrative_project_id = ?) AS baselineVersion`,
          )
          .get(row.narrativeProjectId, row.narrativeProjectId) as {
          readonly baselineVersion: number;
          readonly designVersion: number;
        };
        this.database
          .prepare(
            `INSERT INTO story_design_versions (
            story_design_version_id, narrative_project_id, version, title, logline,
            theme_direction, story_core_json, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
          )
          .run(
            input.ids.storyDesignVersionId,
            row.narrativeProjectId,
            versions.designVersion,
            content.title,
            content.logline,
            content.themeDirection,
            content.storyCore === undefined
              ? null
              : JSON.stringify(storyCoreDocumentSchema.parse(content.storyCore)),
            input.ids.occurredAt,
          );
        this.database
          .prepare(
            `INSERT INTO story_baselines (
            story_baseline_id, narrative_project_id, canon_scope_id,
            story_design_version_id, version, main_branch_id, main_reality_frame_id,
            ontology_version_key, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.ids.storyBaselineId,
            row.narrativeProjectId,
            row.canonScopeId,
            input.ids.storyDesignVersionId,
            versions.baselineVersion,
            row.mainBranchId,
            row.mainRealityFrameId,
            row.ontologyReleaseId,
            input.ids.occurredAt,
          );
        this.database
          .prepare(
            `INSERT INTO story_graph_baselines (
            story_baseline_id, narrative_project_id, canon_scope_id,
            parent_story_baseline_id, fact_change_set_id, main_branch_id,
            main_reality_frame_id, ontology_release_id
          ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
          )
          .run(
            input.ids.storyBaselineId,
            row.narrativeProjectId,
            row.canonScopeId,
            row.currentStoryBaselineId,
            row.mainBranchId,
            row.mainRealityFrameId,
            row.ontologyReleaseId,
          );
        this.#copyBaselineMembership(row.currentStoryBaselineId, input.ids.storyBaselineId);
        const updated = this.database
          .prepare(
            `UPDATE narrative_projects SET current_story_design_version_id = ?,
            current_story_baseline_id = ? WHERE narrative_project_id = ?
            AND current_story_baseline_id = ?`,
          )
          .run(
            input.ids.storyDesignVersionId,
            input.ids.storyBaselineId,
            row.narrativeProjectId,
            row.currentStoryBaselineId,
          ).changes;
        if (updated !== 1)
          throw new NarrativeError('CONFLICT', 'The story baseline changed during adoption.');
        this.database
          .prepare(
            `INSERT INTO narrative_story_core_adoptions (
            adoption_id, candidate_id, run_id, project_id,
            from_story_design_version_id, to_story_design_version_id,
            from_story_baseline_id, to_story_baseline_id, compiled_prompt_id,
            context_snapshot_id, idempotency_key, adopted_by, adopted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
          )
          .run(
            input.ids.adoptionId,
            input.candidateId,
            row.runId,
            this.projectId,
            row.currentStoryDesignVersionId,
            input.ids.storyDesignVersionId,
            row.currentStoryBaselineId,
            input.ids.storyBaselineId,
            row.compiledPromptId,
            row.contextSnapshotId,
            input.idempotencyKey,
            input.ids.occurredAt,
          );
        this.database
          .prepare(
            `UPDATE narrative_story_core_candidates SET status = 'adopted', reviewed_at = ?
          WHERE candidate_id = ?`,
          )
          .run(input.ids.occurredAt, input.candidateId);
        this.#insertReviewCommand(
          input.idempotencyKey,
          input.candidateId,
          'adopt',
          input.ids.occurredAt,
        );
        this.#insertEvent(
          input.ids.auditId,
          input.ids.eventId,
          'StoryAgentCandidateAdopted',
          input.ids.occurredAt,
          {
            candidateId: input.candidateId,
            fromStoryBaselineId: row.currentStoryBaselineId,
            toStoryBaselineId: input.ids.storyBaselineId,
          },
        );
      })();
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Story candidate adoption failed.', false, {
        cause: error,
      });
    }
  }

  #copyBaselineMembership(fromBaselineId: string, toBaselineId: string): void {
    const memberships: readonly [string, string][] = [
      ['story_baseline_entity_versions', 'story_entity_id, story_entity_version_id'],
      ['story_baseline_event_versions', 'story_event_id, story_event_version_id'],
      ['story_baseline_assertions', 'assertion_id'],
      ['story_baseline_assertion_terminations', 'assertion_termination_id'],
      ['story_baseline_proposition_versions', 'proposition_id, proposition_version_id'],
      ['story_baseline_epistemic_states', 'epistemic_state_id'],
      ['story_baseline_epistemic_terminations', 'termination_id'],
      ['story_baseline_disclosure_states', 'disclosure_state_id'],
      ['story_baseline_disclosure_terminations', 'termination_id'],
    ];
    for (const [table, columns] of memberships) {
      this.database
        .prepare(
          `INSERT INTO ${table} (story_baseline_id, ${columns})
          SELECT ?, ${columns} FROM ${table} WHERE story_baseline_id = ?`,
        )
        .run(toBaselineId, fromBaselineId);
    }
  }

  #readReviewCommand(idempotencyKey: string): ReviewCommandRow | undefined {
    return this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM narrative_story_agent_review_commands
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
        `INSERT INTO narrative_story_agent_review_commands (
          idempotency_key, project_id, candidate_id, operation, created_at
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.projectId, candidateId, operation, createdAt);
  }

  #insertEvent(
    auditId: string,
    eventId: string,
    eventType: string,
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO narrative_story_agent_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, eventType, occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO narrative_story_agent_outbox (
          event_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(eventId, this.projectId, eventType, occurredAt, payloadJson);
  }
}

interface AdoptionRow {
  readonly baseStoryBaselineId: string;
  readonly canonScopeId: string;
  readonly compiledPromptId: string;
  readonly contentJson: string;
  readonly contextSnapshotId: string;
  readonly currentStoryBaselineId: string;
  readonly currentStoryDesignVersionId: string;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly narrativeProjectId: string;
  readonly ontologyReleaseId: string;
  readonly runId: string;
  readonly status: string;
}

interface ReviewCommandRow {
  readonly candidateId: string;
  readonly operation: 'adopt' | 'reject';
}
