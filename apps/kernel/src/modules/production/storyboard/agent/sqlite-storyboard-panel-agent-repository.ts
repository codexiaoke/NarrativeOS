import type { AiReasoningEffort } from '@narrativeos/contracts';
import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  storyboardPanelAgentCandidateSchema,
  storyboardPanelAgentProposalSchema,
  storyboardPanelAgentRunSchema,
  storyboardPanelAgentWorkspaceSchema,
  type StoryboardPanelAgentCandidate,
  type StoryboardPanelAgentProposal,
  type StoryboardPanelAgentRun,
  type StoryboardPanelAgentUpstream,
  type StoryboardPanelAgentWorkspace,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../../../workspace-project/application/ports';
import { ProductionStoryboardError } from '../domain/storyboard-panels';

export interface PreparedStoryboardPanelRun {
  readonly agentPresetVersionId: string;
  readonly contextHash: string;
  readonly contextJson: string;
  readonly contextSnapshotId: string;
  readonly createdAt: string;
  readonly credentialRef: string | null;
  readonly dataOutboundApproved: boolean;
  readonly idempotencyKey: string;
  readonly intentHash: string;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly outputContractVersionId: string;
  readonly promptHash: string;
  readonly promptTemplateVersionId: string;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly runId: string;
  readonly scriptSceneId: string;
  readonly scriptSceneVersion: number;
  readonly systemPrompt: string;
  readonly toolPolicyVersionId: string;
  readonly upstream: StoryboardPanelAgentUpstream;
  readonly userPrompt: string;
}

export interface StoryboardPanelExecutionRecord {
  readonly credentialRef: string | null;
  readonly modelId: string;
  readonly reasoningEffort?: AiReasoningEffort | null | undefined;
  readonly providerBaseUrl: string;
  readonly providerId: string;
  readonly runId: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
}

interface RunRow {
  readonly agentPresetVersionId: string;
  readonly attemptCount: number;
  readonly completedAt: string | null;
  readonly contextSnapshotId: string;
  readonly createdAt: string;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly modelId: string;
  readonly promptTemplateVersionId: string;
  readonly providerId: string;
  readonly runId: string;
  readonly scriptSceneId: string;
  readonly scriptSceneVersion: number;
  readonly status: string;
  readonly upstreamJson: string;
}

interface CandidateRow {
  readonly candidateId: string;
  readonly createdAt: string;
  readonly proposalJson: string;
  readonly runId: string;
  readonly scriptSceneId: string;
  readonly scriptSceneVersion: number;
  readonly status: string;
  readonly upstreamJson: string;
}

interface ReviewCommandRow {
  readonly candidateId: string;
  readonly operation: 'adopt' | 'reject';
}

const RUN_SELECTION = `run_id AS runId, script_scene_id AS scriptSceneId,
  script_scene_version AS scriptSceneVersion, upstream_json AS upstreamJson,
  context_snapshot_id AS contextSnapshotId,
  agent_preset_version_id AS agentPresetVersionId,
  prompt_template_version_id AS promptTemplateVersionId,
  provider_kind AS providerId, model_id AS modelId, status,
  attempt_count AS attemptCount, error_code AS errorCode, error_message AS errorMessage,
  created_at AS createdAt, completed_at AS completedAt`;

const CANDIDATE_SELECTION = `candidate.candidate_id AS candidateId,
  candidate.run_id AS runId, candidate.proposal_json AS proposalJson,
  candidate.status, candidate.created_at AS createdAt,
  run.script_scene_id AS scriptSceneId,
  run.script_scene_version AS scriptSceneVersion,
  run.upstream_json AS upstreamJson`;

export class SqliteStoryboardPanelAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteStoryboardPanelAgentRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0047_project_storyboard_panel_agent');
    if (ready === undefined) {
      database.close();
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Storyboard Panel Agent storage is unavailable.',
      );
    }
    return new SqliteStoryboardPanelAgentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public interruptActiveRuns(completedAt: string): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_runs
          SET status = 'interrupted', error_code = 'KERNEL_RESTARTED', completed_at = ?
          WHERE project_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(completedAt, this.projectId);
      this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_attempts
          SET status = 'failed', error_code = 'KERNEL_RESTARTED', completed_at = ?
          WHERE project_id = ? AND status = 'running'`,
        )
        .run(completedAt, this.projectId);
    })();
  }

  public getWorkspace(scriptSceneId: string): StoryboardPanelAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT ${RUN_SELECTION} FROM production_storyboard_panel_agent_runs
        WHERE project_id = ? AND script_scene_id = ?
        ORDER BY created_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId, scriptSceneId) as RunRow | undefined;
    const candidateRows = this.database
      .prepare(
        `SELECT ${CANDIDATE_SELECTION}
        FROM production_storyboard_panel_agent_candidates candidate
        JOIN production_storyboard_panel_agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.project_id = ? AND run.script_scene_id = ?
        ORDER BY candidate.created_at DESC, candidate.candidate_id DESC LIMIT 20`,
      )
      .all(this.projectId, scriptSceneId) as readonly CandidateRow[];
    const candidateHistory = candidateRows.map(mapCandidate);
    // Keep the newest unresolved candidate reachable even when later attempts
    // have been rejected or the chronological history window has rolled over.
    // The service still checks its source versions and baseline before adoption.
    const pendingRow = this.database
      .prepare(
        `SELECT ${CANDIDATE_SELECTION}
        FROM production_storyboard_panel_agent_candidates candidate
        JOIN production_storyboard_panel_agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.project_id = ? AND run.script_scene_id = ?
          AND candidate.status = 'pending'
        ORDER BY candidate.created_at DESC, candidate.candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId, scriptSceneId) as CandidateRow | undefined;
    const latestCandidate =
      pendingRow === undefined ? (candidateHistory[0] ?? null) : mapCandidate(pendingRow);
    return storyboardPanelAgentWorkspaceSchema.parse({
      activeRun: run === undefined ? null : mapRun(run),
      candidateHistory,
      latestCandidate,
      projectId: this.projectId,
      reviewReadiness:
        latestCandidate === null
          ? { state: 'none' }
          : latestCandidate.status === 'pending'
            ? { state: 'actionable' }
            : { state: 'closed' },
      scene: null,
    });
  }

  public listSceneIdsWithReviewActivity(limit: number): readonly string[] {
    const rows = this.database
      .prepare(
        `SELECT run.script_scene_id AS scriptSceneId
        FROM production_storyboard_panel_agent_runs run
        WHERE run.project_id = ?
          AND run.run_id = (
            SELECT latest.run_id FROM production_storyboard_panel_agent_runs latest
            WHERE latest.project_id = run.project_id
              AND latest.script_scene_id = run.script_scene_id
            ORDER BY latest.created_at DESC, latest.run_id DESC LIMIT 1
          )
          AND (
            run.status IN ('prepared', 'running', 'failed', 'interrupted')
            OR EXISTS (
              SELECT 1 FROM production_storyboard_panel_agent_candidates candidate
              JOIN production_storyboard_panel_agent_runs candidate_run ON candidate_run.run_id = candidate.run_id
              WHERE candidate.project_id = run.project_id
                AND candidate_run.script_scene_id = run.script_scene_id
                AND candidate.status = 'pending'
            )
          )
        ORDER BY run.created_at DESC, run.run_id DESC LIMIT ?`,
      )
      .all(this.projectId, limit) as readonly { readonly scriptSceneId: string }[];
    return rows.map(({ scriptSceneId }) => scriptSceneId);
  }

  public getCandidate(candidateId: string): StoryboardPanelAgentCandidate {
    const row = this.database
      .prepare(
        `SELECT ${CANDIDATE_SELECTION}
        FROM production_storyboard_panel_agent_candidates candidate
        JOIN production_storyboard_panel_agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.project_id = ? AND candidate.candidate_id = ?`,
      )
      .get(this.projectId, candidateId) as CandidateRow | undefined;
    if (row === undefined) {
      throw new ProductionStoryboardError('NOT_FOUND', 'Storyboard Panel candidate was not found.');
    }
    return mapCandidate(row);
  }

  public getRunSceneId(runId: string): string {
    const row = this.database
      .prepare(
        `SELECT script_scene_id AS scriptSceneId
        FROM production_storyboard_panel_agent_runs WHERE project_id = ? AND run_id = ?`,
      )
      .get(this.projectId, runId) as { readonly scriptSceneId: string } | undefined;
    if (row === undefined) {
      throw new ProductionStoryboardError('NOT_FOUND', 'Storyboard Panel Agent run was not found.');
    }
    return row.scriptSceneId;
  }

  public replayStart(idempotencyKey: string, intentHash: string): boolean {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash FROM production_storyboard_panel_agent_runs
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return false;
    if (row.intentHash !== intentHash) {
      throw new ProductionStoryboardError(
        'CONFLICT',
        'Idempotency key was reused for another Storyboard Panel Agent run.',
      );
    }
    return true;
  }

  public prepareRun(input: PreparedStoryboardPanelRun): void {
    this.database
      .transaction(() => {
        const active = this.database
          .prepare(
            `SELECT run_id AS runId FROM production_storyboard_panel_agent_runs
          WHERE project_id = ? AND script_scene_id = ? AND status IN ('prepared', 'running')`,
          )
          .get(this.projectId, input.scriptSceneId) as { readonly runId: string } | undefined;
        if (active !== undefined) {
          throw new ProductionStoryboardError(
            'CONFLICT',
            `本场文字分镜任务 ${active.runId} 仍在执行。请读取该任务并等待完成，再处理新要求；不要重复启动或把历史完成结果当成本次结果。`,
            true,
          );
        }
        this.database
          .prepare(
            `INSERT INTO production_storyboard_panel_agent_runs (
            run_id, project_id, script_scene_id, script_scene_version, upstream_json,
            context_snapshot_id, context_json, context_hash,
            agent_preset_version_id, prompt_template_version_id, tool_policy_version_id,
            output_contract_version_id, system_prompt, user_prompt, prompt_hash,
            provider_kind, provider_base_url, reasoning_effort, model_id, credential_ref, data_outbound_approved,
            idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            'prepared', 0, NULL, ?, NULL)`,
          )
          .run(
            input.runId,
            this.projectId,
            input.scriptSceneId,
            input.scriptSceneVersion,
            JSON.stringify(input.upstream),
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
      })
      .immediate();
  }

  public startAttempt(
    attemptId: string,
    runId: string,
    adapterVersion: string,
    startedAt: string,
  ): StoryboardPanelExecutionRecord {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_runs
          SET status = 'running', attempt_count = attempt_count + 1
          WHERE project_id = ? AND run_id = ? AND status = 'prepared' AND attempt_count < 10`,
        )
        .run(this.projectId, runId).changes;
      if (changed !== 1) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Panel Agent run is not prepared.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_attempts (
            attempt_id, run_id, project_id, adapter_version, status,
            error_code, started_at, completed_at
          ) VALUES (?, ?, ?, ?, 'running', NULL, ?, NULL)`,
        )
        .run(attemptId, runId, this.projectId, adapterVersion, startedAt);
      const row = this.database
        .prepare(
          `SELECT run_id AS runId, provider_kind AS providerId,
            provider_base_url AS providerBaseUrl, model_id AS modelId, reasoning_effort AS reasoningEffort,
            credential_ref AS credentialRef, system_prompt AS systemPrompt,
            user_prompt AS userPrompt
          FROM production_storyboard_panel_agent_runs
          WHERE project_id = ? AND run_id = ?`,
        )
        .get(this.projectId, runId) as StoryboardPanelExecutionRecord | undefined;
      if (row === undefined) {
        throw new ProductionStoryboardError(
          'NOT_FOUND',
          'Storyboard Panel Agent run was not found.',
        );
      }
      return row;
    })();
  }

  public completeRun(input: {
    readonly attemptId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly completedAt: string;
    readonly eventId: string;
    readonly proposal: StoryboardPanelAgentProposal;
    readonly runId: string;
  }): void {
    const proposal = storyboardPanelAgentProposalSchema.parse(input.proposal);
    this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_runs
          SET status = 'reviewable', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, this.projectId, input.runId).changes;
      if (changed !== 1) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Panel Agent run is no longer active.',
        );
      }
      this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_attempts
          SET status = 'completed', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND attempt_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, this.projectId, input.runId, input.attemptId);
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_candidates (
            candidate_id, run_id, project_id, proposal_json, content_hash,
            status, created_at, reviewed_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          JSON.stringify(proposal),
          hashJson(proposal),
          input.completedAt,
        );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'StoryboardPanelCandidateCreated',
        input.completedAt,
        { candidateId: input.candidateId, runId: input.runId },
      );
    })();
  }

  public failRun(
    runId: string,
    attemptId: string,
    errorCode: string,
    completedAt: string,
    errorMessage?: string,
  ): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_runs
          SET status = 'failed', error_code = ?, error_message = ?, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(errorCode, errorMessage?.slice(0, 4_000) ?? null, completedAt, this.projectId, runId);
      this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_attempts
          SET status = 'failed', error_code = ?, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND attempt_id = ? AND status = 'running'`,
        )
        .run(errorCode, completedAt, this.projectId, runId, attemptId);
    })();
  }

  public cancelRun(runId: string, completedAt: string): boolean {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_runs
          SET status = 'cancelled', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(completedAt, this.projectId, runId).changes;
      this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_attempts
          SET status = 'aborted', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(completedAt, this.projectId, runId);
      return changed === 1;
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
          throw new ProductionStoryboardError(
            'CONFLICT',
            'Idempotency key was reused for another Storyboard Panel Agent review.',
          );
        }
        return;
      }
      const changed = this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_candidates
          SET status = 'rejected', reviewed_at = ?
          WHERE project_id = ? AND candidate_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, this.projectId, input.candidateId).changes;
      if (changed !== 1) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Panel candidate is no longer pending review.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_review_commands (
            idempotency_key, project_id, candidate_id, operation, created_at
          ) VALUES (?, ?, ?, 'reject', ?)`,
        )
        .run(input.idempotencyKey, this.projectId, input.candidateId, input.occurredAt);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'StoryboardPanelCandidateRejected',
        input.occurredAt,
        { candidateId: input.candidateId },
      );
    })();
  }

  #readReviewCommand(idempotencyKey: string): ReviewCommandRow | undefined {
    return this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM production_storyboard_panel_agent_review_commands
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as ReviewCommandRow | undefined;
  }

  #insertEvent(
    auditId: string,
    eventId: string,
    eventType:
      | 'StoryboardPanelCandidateAdopted'
      | 'StoryboardPanelCandidateCreated'
      | 'StoryboardPanelCandidateRejected',
    occurredAt: string,
    payload: Readonly<Record<string, string>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO production_storyboard_panel_agent_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, eventType, occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO production_storyboard_panel_agent_outbox (
          event_id, project_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, NULL)`,
      )
      .run(eventId, this.projectId, eventType, occurredAt, payloadJson);
  }
}

function mapRun(row: RunRow): StoryboardPanelAgentRun {
  const { scriptSceneId, scriptSceneVersion, upstreamJson, ...run } = row;
  return storyboardPanelAgentRunSchema.parse({
    ...run,
    sceneRef: { scriptSceneId, version: scriptSceneVersion },
    upstream: JSON.parse(upstreamJson) as unknown,
  });
}

function mapCandidate(row: CandidateRow): StoryboardPanelAgentCandidate {
  const { proposalJson, scriptSceneId, scriptSceneVersion, upstreamJson, ...candidate } = row;
  const proposal = storyboardPanelAgentProposalSchema.parse(JSON.parse(proposalJson) as unknown);
  return storyboardPanelAgentCandidateSchema.parse({
    ...candidate,
    ...proposal,
    sceneRef: { scriptSceneId, version: scriptSceneVersion },
    upstream: JSON.parse(upstreamJson) as unknown,
  });
}

function hashJson(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
