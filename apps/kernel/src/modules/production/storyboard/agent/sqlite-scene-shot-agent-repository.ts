import type { AiReasoningEffort } from '@narrativeos/contracts';
import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  sceneShotAgentCandidateSchema,
  sceneShotAgentProposalSchema,
  sceneShotAgentRunSchema,
  sceneShotAgentWorkspaceSchema,
  type SceneShotAgentCandidate,
  type SceneShotAgentProposal,
  type SceneShotAgentRun,
  type SceneShotAgentWorkspace,
  type ShotUpstreamSnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import {
  stagingSourceReviewSchema,
  STAGING_SOURCE_REVIEW_VERSION,
  type StagingSourceReview,
} from './staging-source-review';

import type { ProjectScope } from '../../../workspace-project/application/ports';
import { ProductionShotError } from '../domain/shot-contracts';
import {
  SHOT_QUALITY_REVIEW_VERSION,
  sceneShotQualityReviewSchema,
  reviewCoversShotSequence,
  shotProposalHash,
  type SceneShotQualityReview,
} from './scene-shot-quality-review';

export interface PreparedSceneShotRun {
  readonly agentPresetVersionId: string;
  readonly baseShotSequenceVersionId: string | null;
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
  readonly upstream: ShotUpstreamSnapshot;
  readonly userPrompt: string;
}

export interface SceneShotExecutionRecord {
  readonly contextJson: string;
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
  readonly baseShotSequenceVersionId: string | null;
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
  readonly baseShotSequenceVersionId: string | null;
  readonly candidateId: string;
  readonly contentJson: string;
  readonly createdAt: string;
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
  base_shot_sequence_version_id AS baseShotSequenceVersionId,
  context_snapshot_id AS contextSnapshotId,
  agent_preset_version_id AS agentPresetVersionId,
  prompt_template_version_id AS promptTemplateVersionId,
  provider_kind AS providerId, model_id AS modelId, status,
  attempt_count AS attemptCount, error_code AS errorCode, error_message AS errorMessage,
  created_at AS createdAt, completed_at AS completedAt`;

const CANDIDATE_SELECTION = `candidate.candidate_id AS candidateId,
  candidate.run_id AS runId, candidate.content_json AS contentJson,
  candidate.status, candidate.created_at AS createdAt,
  run.script_scene_id AS scriptSceneId,
  run.script_scene_version AS scriptSceneVersion,
  run.upstream_json AS upstreamJson,
  run.base_shot_sequence_version_id AS baseShotSequenceVersionId`;

export class SqliteSceneShotAgentRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteSceneShotAgentRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0046_project_scene_shot_agent');
    if (ready === undefined) {
      database.close();
      throw new ProductionShotError('DEPENDENCY_ERROR', 'Scene Shot Agent storage is unavailable.');
    }
    return new SqliteSceneShotAgentRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public interruptActiveRuns(completedAt: string): void {
    this.database.transaction(() => {
      this.database
        .prepare(
          `UPDATE production_scene_shot_agent_runs
          SET status = 'interrupted', error_code = 'KERNEL_RESTARTED', completed_at = ?
          WHERE project_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(completedAt, this.projectId);
      this.database
        .prepare(
          `UPDATE production_scene_shot_agent_attempts
          SET status = 'failed', error_code = 'KERNEL_RESTARTED', completed_at = ?
          WHERE project_id = ? AND status = 'running'`,
        )
        .run(completedAt, this.projectId);
    })();
  }

  public getWorkspace(scriptSceneId: string): SceneShotAgentWorkspace {
    const run = this.database
      .prepare(
        `SELECT ${RUN_SELECTION} FROM production_scene_shot_agent_runs
        WHERE project_id = ? AND script_scene_id = ?
        ORDER BY created_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId, scriptSceneId) as RunRow | undefined;
    const candidateRows = this.database
      .prepare(
        `SELECT ${CANDIDATE_SELECTION}
        FROM production_scene_shot_agent_candidates candidate
        JOIN production_scene_shot_agent_runs run ON run.run_id = candidate.run_id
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
        FROM production_scene_shot_agent_candidates candidate
        JOIN production_scene_shot_agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.project_id = ? AND run.script_scene_id = ?
          AND candidate.status = 'pending'
        ORDER BY candidate.created_at DESC, candidate.candidate_id DESC LIMIT 1`,
      )
      .get(this.projectId, scriptSceneId) as CandidateRow | undefined;
    const latestCandidate =
      pendingRow === undefined ? (candidateHistory[0] ?? null) : mapCandidate(pendingRow);
    return sceneShotAgentWorkspaceSchema.parse({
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
        FROM production_scene_shot_agent_runs run
        WHERE run.project_id = ?
          AND run.run_id = (
            SELECT latest.run_id FROM production_scene_shot_agent_runs latest
            WHERE latest.project_id = run.project_id
              AND latest.script_scene_id = run.script_scene_id
            ORDER BY latest.created_at DESC, latest.run_id DESC LIMIT 1
          )
          AND (
            run.status IN ('prepared', 'running', 'failed', 'interrupted')
            OR EXISTS (
              SELECT 1 FROM production_scene_shot_agent_candidates candidate
              JOIN production_scene_shot_agent_runs candidate_run ON candidate_run.run_id = candidate.run_id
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

  public getCandidate(candidateId: string): SceneShotAgentCandidate {
    const row = this.database
      .prepare(
        `SELECT ${CANDIDATE_SELECTION}
        FROM production_scene_shot_agent_candidates candidate
        JOIN production_scene_shot_agent_runs run ON run.run_id = candidate.run_id
        WHERE candidate.project_id = ? AND candidate.candidate_id = ?`,
      )
      .get(this.projectId, candidateId) as CandidateRow | undefined;
    if (row === undefined) {
      throw new ProductionShotError('NOT_FOUND', 'Scene Shot candidate was not found.');
    }
    return mapCandidate(row);
  }

  public getRunSceneId(runId: string): string {
    const row = this.database
      .prepare(
        `SELECT script_scene_id AS scriptSceneId
        FROM production_scene_shot_agent_runs WHERE project_id = ? AND run_id = ?`,
      )
      .get(this.projectId, runId) as { readonly scriptSceneId: string } | undefined;
    if (row === undefined) {
      throw new ProductionShotError('NOT_FOUND', 'Scene Shot Agent run was not found.');
    }
    return row.scriptSceneId;
  }

  public replayStart(idempotencyKey: string, intentHash: string): boolean {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash FROM production_scene_shot_agent_runs
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as { readonly intentHash: string } | undefined;
    if (row === undefined) return false;
    if (row.intentHash !== intentHash) {
      throw new ProductionShotError(
        'CONFLICT',
        'Idempotency key was reused for another Scene Shot Agent run.',
      );
    }
    return true;
  }

  public prepareRun(input: PreparedSceneShotRun): void {
    this.database
      .transaction(() => {
        const active = this.database
          .prepare(
            `SELECT run_id AS runId FROM production_scene_shot_agent_runs
          WHERE project_id = ? AND script_scene_id = ? AND status IN ('prepared', 'running')`,
          )
          .get(this.projectId, input.scriptSceneId) as { readonly runId: string } | undefined;
        if (active !== undefined) {
          throw new ProductionShotError(
            'CONFLICT',
            `本场镜头任务 ${active.runId} 仍在执行。请读取该任务并等待完成，再处理新要求；不要重复启动或把历史完成结果当成本次结果。`,
            true,
          );
        }
        this.database
          .prepare(
            `INSERT INTO production_scene_shot_agent_runs (
            run_id, project_id, script_scene_id, script_scene_version, upstream_json,
            base_shot_sequence_version_id, context_snapshot_id, context_json, context_hash,
            agent_preset_version_id, prompt_template_version_id, tool_policy_version_id,
            output_contract_version_id, system_prompt, user_prompt, prompt_hash,
            provider_kind, provider_base_url, reasoning_effort, model_id, credential_ref, data_outbound_approved,
            idempotency_key, intent_hash, status, attempt_count, error_code, created_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            'prepared', 0, NULL, ?, NULL)`,
          )
          .run(
            input.runId,
            this.projectId,
            input.scriptSceneId,
            input.scriptSceneVersion,
            JSON.stringify(input.upstream),
            input.baseShotSequenceVersionId,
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
  ): SceneShotExecutionRecord {
    return this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE production_scene_shot_agent_runs
          SET status = 'running', attempt_count = attempt_count + 1
          WHERE project_id = ? AND run_id = ? AND status = 'prepared' AND attempt_count < 10`,
        )
        .run(this.projectId, runId).changes;
      if (changed !== 1) {
        throw new ProductionShotError('CONFLICT', 'Scene Shot Agent run is not prepared.');
      }
      this.database
        .prepare(
          `INSERT INTO production_scene_shot_agent_attempts (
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
            context_json AS contextJson, user_prompt AS userPrompt
          FROM production_scene_shot_agent_runs
          WHERE project_id = ? AND run_id = ?`,
        )
        .get(this.projectId, runId) as SceneShotExecutionRecord | undefined;
      if (row === undefined) {
        throw new ProductionShotError('NOT_FOUND', 'Scene Shot Agent run was not found.');
      }
      return row;
    })();
  }

  public isRunRunning(runId: string): boolean {
    return (
      this.database
        .prepare(
          `SELECT 1 FROM production_scene_shot_agent_runs WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .get(this.projectId, runId) !== undefined
    );
  }

  public readStagingSourceReview(
    cacheKey: string,
  ): { reviewId: string; review: StagingSourceReview } | undefined {
    const row = this.database
      .prepare(
        `SELECT review_id AS reviewId, payload_json AS payloadJson
      FROM production_scene_staging_source_reviews WHERE project_id = ? AND cache_key = ?`,
      )
      .get(this.projectId, cacheKey) as { reviewId: string; payloadJson: string } | undefined;
    if (!row) return undefined;
    const payload = JSON.parse(row.payloadJson) as { reviewVersion: string; review: unknown };
    if (payload.reviewVersion !== STAGING_SOURCE_REVIEW_VERSION) return undefined;
    return { reviewId: row.reviewId, review: stagingSourceReviewSchema.parse(payload.review) };
  }

  public recordStagingSourceReview(input: {
    reviewId: string;
    runId: string;
    cacheKey: string;
    review: StagingSourceReview;
    verification?: unknown;
    material: unknown;
    modelPolicy: unknown;
    runtimeRunIds: readonly string[];
    occurredAt: string;
  }): void {
    const review = stagingSourceReviewSchema.parse(input.review);
    this.database.transaction(() => {
      if (!this.isRunRunning(input.runId))
        throw new ProductionShotError('CONFLICT', 'Staging source review run is no longer active.');
      this.database
        .prepare(
          `INSERT INTO production_scene_staging_source_reviews
        (review_id, project_id, cache_key, run_id, occurred_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.reviewId,
          this.projectId,
          input.cacheKey,
          input.runId,
          input.occurredAt,
          JSON.stringify({
            reviewVersion: STAGING_SOURCE_REVIEW_VERSION,
            review,
            ...(input.verification === undefined ? {} : { verification: input.verification }),
            material: input.material,
            modelPolicy: input.modelPolicy,
            runtimeRunIds: input.runtimeRunIds,
          }),
        );
    })();
  }

  public useStagingSourceReview(
    runId: string,
    cacheKey: string,
    occurredAt: string,
  ): { reviewId: string; review: StagingSourceReview } {
    return this.database.transaction(() => {
      if (!this.isRunRunning(runId))
        throw new ProductionShotError('CONFLICT', 'Staging source review run is no longer active.');
      const review = this.readStagingSourceReview(cacheKey);
      if (!review)
        throw new ProductionShotError(
          'NOT_FOUND',
          'Staging source review does not match the requested source and policy.',
        );
      this.database
        .prepare(
          `INSERT INTO production_scene_staging_source_review_uses (run_id, project_id, review_id, occurred_at) VALUES (?, ?, ?, ?)`,
        )
        .run(runId, this.projectId, review.reviewId, occurredAt);
      return review;
    })();
  }

  public recordQualityReview(input: {
    readonly runId: string;
    readonly content: SceneShotAgentProposal;
    readonly review: SceneShotQualityReview;
    readonly reviewRuntimeRunIds?: readonly string[];
    readonly reviewId: string;
    readonly occurredAt: string;
  }): void {
    const review = sceneShotQualityReviewSchema.parse(input.review);
    this.database.transaction(() => {
      const run = this.database
        .prepare(
          `SELECT context_hash AS contextHash, model_id AS modelId, provider_kind AS providerId
         FROM production_scene_shot_agent_runs WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .get(this.projectId, input.runId) as
        { contextHash: string; modelId: string; providerId: string } | undefined;
      if (run === undefined)
        throw new ProductionShotError('CONFLICT', 'Shot review run is no longer active.');
      this.database
        .prepare(
          `INSERT INTO production_scene_shot_quality_reviews
        (review_id, project_id, run_id, occurred_at, payload_json) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          input.reviewId,
          this.projectId,
          input.runId,
          input.occurredAt,
          JSON.stringify({
            ...run,
            runId: input.runId,
            reviewVersion: SHOT_QUALITY_REVIEW_VERSION,
            proposalHash: shotProposalHash(input.content),
            proposal: input.content,
            review,
            reviewRuntimeRunIds: input.reviewRuntimeRunIds ?? [],
          }),
        );
    })();
  }

  public completeRun(input: {
    readonly attemptId: string;
    readonly auditId: string;
    readonly candidateId: string;
    readonly completedAt: string;
    readonly content: SceneShotAgentProposal;
    readonly eventId: string;
    readonly runId: string;
  }): void {
    const content = sceneShotAgentProposalSchema.parse(input.content);
    this.database.transaction(() => {
      const run = this.database
        .prepare(
          `SELECT ${RUN_SELECTION} FROM production_scene_shot_agent_runs
          WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .get(this.projectId, input.runId) as RunRow | undefined;
      if (run === undefined)
        throw new ProductionShotError('CONFLICT', 'Scene Shot Agent run is no longer active.');
      if (run.agentPresetVersionId === 'nos.agent.scene-shot-designer:v3') {
        const sourceReview = this.database
          .prepare(
            `SELECT review.payload_json AS payloadJson
          FROM production_scene_staging_source_review_uses AS use
          JOIN production_scene_staging_source_reviews AS review ON review.review_id = use.review_id AND review.project_id = use.project_id
          WHERE use.project_id = ? AND use.run_id = ?`,
          )
          .get(this.projectId, input.runId) as { payloadJson: string } | undefined;
        if (
          !sourceReview ||
          stagingSourceReviewSchema.parse(JSON.parse(sourceReview.payloadJson).review).verdict !==
            'consistent'
        )
          throw new ProductionShotError(
            'VALIDATION_ERROR',
            'Formal staging sources must pass review before candidate persistence.',
          );
      }
      if (
        ['nos.agent.scene-shot-designer:v2', 'nos.agent.scene-shot-designer:v3'].includes(
          run.agentPresetVersionId,
        )
      ) {
        const receipt = this.database
          .prepare(
            `SELECT payload_json AS payloadJson FROM production_scene_shot_quality_reviews
           WHERE project_id = ? AND run_id = ?
           ORDER BY rowid DESC LIMIT 1`,
          )
          .get(this.projectId, input.runId) as { payloadJson: string } | undefined;
        const payload =
          receipt === undefined
            ? null
            : (JSON.parse(receipt.payloadJson) as {
                proposalHash: string;
                review: SceneShotQualityReview;
              });
        if (
          payload === null ||
          payload.proposalHash !== shotProposalHash(content) ||
          !reviewCoversShotSequence(payload.review, content.sequence.length) ||
          payload.review.checks.some((check) => check.verdict !== 'pass')
        )
          throw new ProductionShotError(
            'VALIDATION_ERROR',
            'The exact Shot proposal must pass semantic review before candidate persistence.',
          );
      }
      const candidate = sceneShotAgentCandidateSchema.safeParse({
        baseShotSequenceVersionId: run.baseShotSequenceVersionId,
        candidateId: input.candidateId,
        content,
        createdAt: input.completedAt,
        runId: input.runId,
        sceneRef: { scriptSceneId: run.scriptSceneId, version: run.scriptSceneVersion },
        status: 'pending',
        upstream: JSON.parse(run.upstreamJson) as unknown,
      });
      if (!candidate.success)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'Scene Shot candidate must lock the run Scene, baseline and exact upstream before it can be saved. No candidate or completion state was written.',
        );
      const changed = this.database
        .prepare(
          `UPDATE production_scene_shot_agent_runs
          SET status = 'reviewable', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, this.projectId, input.runId).changes;
      if (changed !== 1) {
        throw new ProductionShotError('CONFLICT', 'Scene Shot Agent run is no longer active.');
      }
      this.database
        .prepare(
          `UPDATE production_scene_shot_agent_attempts
          SET status = 'completed', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND attempt_id = ? AND status = 'running'`,
        )
        .run(input.completedAt, this.projectId, input.runId, input.attemptId);
      this.database
        .prepare(
          `INSERT INTO production_scene_shot_agent_candidates (
            candidate_id, run_id, project_id, content_json, content_hash,
            status, created_at, reviewed_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL)`,
        )
        .run(
          input.candidateId,
          input.runId,
          this.projectId,
          JSON.stringify(content),
          hashJson(content),
          input.completedAt,
        );
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'SceneShotCandidateCreated',
        input.completedAt,
        {
          candidateId: input.candidateId,
          runId: input.runId,
        },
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
          `UPDATE production_scene_shot_agent_runs
          SET status = 'failed', error_code = ?, error_message = ?, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status = 'running'`,
        )
        .run(errorCode, errorMessage?.slice(0, 4_000) ?? null, completedAt, this.projectId, runId);
      this.database
        .prepare(
          `UPDATE production_scene_shot_agent_attempts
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
          `UPDATE production_scene_shot_agent_runs
          SET status = 'cancelled', error_code = NULL, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND status IN ('prepared', 'running')`,
        )
        .run(completedAt, this.projectId, runId).changes;
      this.database
        .prepare(
          `UPDATE production_scene_shot_agent_attempts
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
          throw new ProductionShotError(
            'CONFLICT',
            'Idempotency key was reused for another Scene Shot Agent review.',
          );
        }
        return;
      }
      const changed = this.database
        .prepare(
          `UPDATE production_scene_shot_agent_candidates
          SET status = 'rejected', reviewed_at = ?
          WHERE project_id = ? AND candidate_id = ? AND status = 'pending'`,
        )
        .run(input.occurredAt, this.projectId, input.candidateId).changes;
      if (changed !== 1) {
        throw new ProductionShotError(
          'CONFLICT',
          'Scene Shot candidate is no longer pending review.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_scene_shot_agent_review_commands (
            idempotency_key, project_id, candidate_id, operation, created_at
          ) VALUES (?, ?, ?, 'reject', ?)`,
        )
        .run(input.idempotencyKey, this.projectId, input.candidateId, input.occurredAt);
      this.#insertEvent(
        input.auditId,
        input.eventId,
        'SceneShotCandidateRejected',
        input.occurredAt,
        { candidateId: input.candidateId },
      );
    })();
  }

  #readReviewCommand(idempotencyKey: string): ReviewCommandRow | undefined {
    return this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM production_scene_shot_agent_review_commands
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as ReviewCommandRow | undefined;
  }

  #insertEvent(
    auditId: string,
    eventId: string,
    eventType:
      'SceneShotCandidateAdopted' | 'SceneShotCandidateCreated' | 'SceneShotCandidateRejected',
    occurredAt: string,
    payload: Readonly<Record<string, string>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO production_scene_shot_agent_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(auditId, this.projectId, eventType, occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO production_scene_shot_agent_outbox (
          event_id, project_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, NULL)`,
      )
      .run(eventId, this.projectId, eventType, occurredAt, payloadJson);
  }
}

function mapRun(row: RunRow): SceneShotAgentRun {
  const { scriptSceneId, scriptSceneVersion, upstreamJson, ...run } = row;
  return sceneShotAgentRunSchema.parse({
    ...run,
    sceneRef: { scriptSceneId, version: scriptSceneVersion },
    upstream: JSON.parse(upstreamJson) as unknown,
  });
}

function mapCandidate(row: CandidateRow): SceneShotAgentCandidate {
  const { contentJson, scriptSceneId, scriptSceneVersion, upstreamJson, ...candidate } = row;
  return sceneShotAgentCandidateSchema.parse({
    ...candidate,
    content: JSON.parse(contentJson) as unknown,
    sceneRef: { scriptSceneId, version: scriptSceneVersion },
    upstream: JSON.parse(upstreamJson) as unknown,
  });
}

function hashJson(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
