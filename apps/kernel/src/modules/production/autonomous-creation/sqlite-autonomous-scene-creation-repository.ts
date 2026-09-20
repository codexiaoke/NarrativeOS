import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  autonomousSceneCreationRunSchema,
  autonomousSceneCreationStageIdSchema,
  storyAgentProviderSchema,
  type AutonomousSceneCreationRun,
  type AutonomousSceneCreationStageId,
  type StoryAgentProvider,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../directing/application/ports';
import { ProductionStoryboardError } from '../storyboard/domain/storyboard-panels';

const MIGRATION_ID = '0054_project_autonomous_scene_creation';
const MAX_STAGE_ATTEMPTS = 3;
export const MAX_SOURCE_REPAIR_ATTEMPTS = 4;
const STAGES: readonly AutonomousSceneCreationStageId[] = [
  'directing',
  'shots',
  'storyboard_panels',
];

interface AutonomousSceneRunRow {
  readonly activeStageId: AutonomousSceneCreationStageId | null;
  readonly authorization: 'user_scoped_auto_adopt';
  readonly blockCode: string | null;
  readonly blockMessage: string | null;
  readonly cancelRequested: 0 | 1;
  readonly childRunId: string | null;
  readonly completedAt: string | null;
  readonly completedStageIdsJson: string;
  readonly createdAt: string;
  readonly failureCode: string | null;
  readonly failureMessage: string | null;
  readonly idempotencyKey: string;
  readonly instruction: string;
  readonly directingScope: 'auto' | 'full' | 'staging_descriptions';
  readonly intentHash: string;
  readonly policy: 'auto_adopt_with_gates';
  readonly projectId: string;
  readonly providerJson: string;
  readonly resumeCount: number;
  readonly runId: string;
  readonly scriptSceneId: string;
  readonly stageAttempt: number;
  readonly status: AutonomousSceneCreationRun['status'];
  readonly target: 'storyboard_formal';
  readonly updatedAt: string;
  readonly version: number;
}

interface ExistingSceneCheckpoint {
  readonly activeStageId: AutonomousSceneCreationStageId | null;
  readonly completedStageIds: readonly AutonomousSceneCreationStageId[];
  readonly status: 'completed' | 'queued';
}

export interface AutonomousSceneCreationExecution {
  readonly cancelRequested: boolean;
  readonly instruction: string;
  readonly directingScope: 'auto' | 'full' | 'staging_descriptions';
  readonly provider: StoryAgentProvider;
  readonly run: AutonomousSceneCreationRun;
}

export class SceneCheckpointChangedError extends ProductionStoryboardError {
  public constructor() {
    super('CONFLICT', '正式数据在制作进度核对期间发生变化，需要重新核对当前版本。', true);
  }
}

export class SqliteAutonomousSceneCreationRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteAutonomousSceneCreationRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get(MIGRATION_ID) === undefined
    ) {
      database.close();
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Autonomous Scene Creation storage is unavailable.',
      );
    }
    return new SqliteAutonomousSceneCreationRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  /** Compare only on this same open connection; not a persisted project version. */
  public dataVersion(): number {
    return this.database.pragma('data_version', { simple: true }) as number;
  }

  public startOrReplay(input: {
    readonly expectedDataVersion: number;
    readonly createdAt: string;
    readonly idempotencyKey: string;
    readonly instruction: string;
    readonly directingScope?: 'auto' | 'full' | 'staging_descriptions';
    readonly intentHash: string;
    readonly provider: StoryAgentProvider;
    readonly restartFromStageId?: AutonomousSceneCreationStageId | null;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.database
      .transaction(() => {
        const replay = this.#findByIdempotencyKey(input.idempotencyKey);
        if (replay !== undefined) {
          if (replay.intentHash !== input.intentHash) {
            conflict('Autonomous scene creation idempotency key was reused.');
          }
          return mapExecution(replay);
        }
        if (this.dataVersion() !== input.expectedDataVersion)
          throw new SceneCheckpointChangedError();
        if (this.#findActive(input.scriptSceneId) !== undefined) {
          conflict('An autonomous scene creation run is already active for this scene.');
        }
        const checkpoint = this.#resolveExistingSceneCheckpoint(
          input.scriptSceneId,
          input.restartFromStageId ?? null,
        );
        const completedAt = checkpoint.status === 'completed' ? input.createdAt : null;
        this.database
          .prepare(
            `INSERT INTO production_autonomous_scene_creation_runs (
            run_id, project_id, script_scene_id, target, policy, authorization,
            instruction, directing_scope, provider_json, idempotency_key, intent_hash, status,
            active_stage_id, child_run_id, completed_stage_ids_json, stage_attempt,
            resume_count, version, block_code, block_message, failure_code,
            failure_message, cancel_requested, cancel_idempotency_key,
            created_at, updated_at, completed_at
          ) VALUES (
            ?, ?, ?, 'storyboard_formal', 'auto_adopt_with_gates',
            'user_scoped_auto_adopt', ?, ?, ?, ?, ?, ?, ?, NULL,
            ?, 0, 0, 1, NULL, NULL, NULL, NULL, 0, NULL, ?, ?, ?
          )`,
          )
          .run(
            input.runId,
            this.projectId,
            input.scriptSceneId,
            input.instruction,
            input.directingScope ?? 'auto',
            JSON.stringify(input.provider),
            input.idempotencyKey,
            input.intentHash,
            checkpoint.status,
            checkpoint.activeStageId,
            JSON.stringify(checkpoint.completedStageIds),
            input.createdAt,
            input.createdAt,
            completedAt,
          );
        this.#recordEvent({
          eventType: 'RunCreated',
          occurredAt: input.createdAt,
          payload: {
            authorization: 'user_scoped_auto_adopt',
            reusedFormalStageIds: checkpoint.completedStageIds,
            target: 'storyboard_formal',
          },
          runId: input.runId,
          scriptSceneId: input.scriptSceneId,
          stageId: checkpoint.activeStageId ?? 'storyboard_panels',
        });
        return this.getExecution(input.runId, input.scriptSceneId);
      })
      .immediate();
  }

  #resolveExistingSceneCheckpoint(
    scriptSceneId: string,
    restartFromStageId: AutonomousSceneCreationStageId | null,
  ): ExistingSceneCheckpoint {
    const directingPlanCount = this.database
      .prepare(
        `SELECT COUNT(DISTINCT plan_kind) AS count
        FROM production_directing_plan_identities
        WHERE project_id = ? AND script_scene_id = ?
          AND plan_kind IN ('scene_dramatic_analysis', 'staging_plan', 'coverage_plan')
          AND current_version_id IS NOT NULL`,
      )
      .get(this.projectId, scriptSceneId) as { readonly count: number };
    if (directingPlanCount.count !== 3) {
      return forceRestartCheckpoint(
        { activeStageId: 'directing', completedStageIds: [], status: 'queued' },
        restartFromStageId,
      );
    }

    const shotSequence = this.database
      .prepare(
        `SELECT sequence.current_sequence_version_id AS versionId
        FROM production_shot_sequences AS sequence
        JOIN production_shot_sequence_versions AS version
          ON version.shot_sequence_version_id = sequence.current_sequence_version_id
        WHERE sequence.project_id = ? AND sequence.script_scene_id = ?
          AND version.readiness = 'ready'`,
      )
      .get(this.projectId, scriptSceneId) as { readonly versionId: string } | undefined;
    if (shotSequence === undefined) {
      return forceRestartCheckpoint(
        {
          activeStageId: 'shots',
          completedStageIds: ['directing'],
          status: 'queued',
        },
        restartFromStageId,
      );
    }

    const releasedStoryboard = this.database
      .prepare(
        `SELECT 1
        FROM production_storyboard_release_bindings AS binding
        JOIN production_storyboard_releases AS release
          ON release.storyboard_release_id = binding.current_storyboard_release_id
        WHERE binding.project_id = ? AND binding.script_scene_id = ?
          AND release.lifecycle = 'released'
          AND release.shot_sequence_version_id = ?`,
      )
      .get(this.projectId, scriptSceneId, shotSequence.versionId);
    if (releasedStoryboard === undefined) {
      return forceRestartCheckpoint(
        {
          activeStageId: 'storyboard_panels',
          completedStageIds: ['directing', 'shots'],
          status: 'queued',
        },
        restartFromStageId,
      );
    }

    return forceRestartCheckpoint(
      {
        activeStageId: null,
        completedStageIds: ['directing', 'shots', 'storyboard_panels'],
        status: 'completed',
      },
      restartFromStageId,
    );
  }

  public getExecution(
    runId: string | null,
    scriptSceneId: string,
  ): AutonomousSceneCreationExecution {
    const row =
      runId === null
        ? this.#findLatest(scriptSceneId)
        : (this.database
            .prepare(`${RUN_SELECTION} WHERE project_id = ? AND script_scene_id = ? AND run_id = ?`)
            .get(this.projectId, scriptSceneId, runId) as AutonomousSceneRunRow | undefined);
    if (row === undefined) {
      throw new ProductionStoryboardError(
        'NOT_FOUND',
        'Autonomous scene creation run was not found.',
      );
    }
    return mapExecution(row);
  }

  public listActiveExecutions(): readonly AutonomousSceneCreationExecution[] {
    const rows = this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? AND status IN ('queued', 'running')
        ORDER BY updated_at ASC, run_id ASC`,
      )
      .all(this.projectId) as readonly AutonomousSceneRunRow[];
    return rows.map(mapExecution);
  }

  public getExecutionByRunId(runId: string): AutonomousSceneCreationExecution {
    const row = this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND run_id = ?`)
      .get(this.projectId, runId) as AutonomousSceneRunRow | undefined;
    if (row === undefined) {
      throw new ProductionStoryboardError(
        'NOT_FOUND',
        'Autonomous scene creation run was not found.',
      );
    }
    return mapExecution(row);
  }

  public markRunning(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly resumed: boolean;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      assertMutable(row);
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET status = 'running', resume_count = resume_count + ?, version = version + 1,
            updated_at = ?, block_code = NULL, block_message = NULL,
            failure_code = NULL, failure_message = NULL
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.resumed ? 1 : 0,
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: input.resumed ? 'RunResumed' : 'RunStarted',
        occurredAt: input.occurredAt,
        payload: { resumeCount: row.resumeCount + (input.resumed ? 1 : 0) },
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  public attachChildRun(input: {
    readonly childRunId: string;
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string;
    readonly stageId: AutonomousSceneCreationStageId;
  }): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      assertMutable(row);
      if (row.activeStageId !== input.stageId || row.childRunId !== null) {
        conflict('Autonomous scene creation stage changed.');
      }
      if (row.stageAttempt >= MAX_STAGE_ATTEMPTS) {
        conflict('Autonomous scene creation stage retry limit reached.');
      }
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET child_run_id = ?, stage_attempt = stage_attempt + 1,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.childRunId,
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageStarted',
        occurredAt: input.occurredAt,
        payload: { attempt: row.stageAttempt + 1, childRunId: input.childRunId },
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: input.stageId,
      });
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  public getSourceRepairCount(runId: string): number {
    const row = this.database
      .prepare(
        `SELECT COUNT(*) AS count
      FROM production_autonomous_scene_creation_events
      WHERE project_id = ? AND run_id = ? AND event_type = 'StageRetried' AND json_extract(payload_json, '$.sourceRepair') = 1`,
      )
      .get(this.projectId, runId) as { count: number };
    return row.count;
  }

  public repairDirectingSource(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly reason: string;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): boolean {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      assertMutable(row);
      if (row.activeStageId !== 'shots')
        conflict('Source repair requires the shot stage to be active.');
      // Count durable events, so restart or a return to Shots never resets this allowance.
      if (this.getSourceRepairCount(input.runId) >= MAX_SOURCE_REPAIR_ATTEMPTS) return false;
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
        SET active_stage_id = 'directing', child_run_id = NULL,
          completed_stage_ids_json = '[]', stage_attempt = 0,
          directing_scope = 'full', version = version + 1, updated_at = ?
        WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageRetried',
        stageId: 'directing',
        occurredAt: input.occurredAt,
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        payload: { reason: input.reason, sourceRepair: true },
      });
      return true;
    })();
  }

  public getRetryFeedback(input: {
    readonly runId: string;
    readonly stageId: AutonomousSceneCreationStageId;
    readonly stageAttempt: number;
  }): string | null {
    if (input.stageId === 'directing' && input.stageAttempt === 0) {
      const rows = this.database
        .prepare(
          `SELECT json_extract(payload_json, '$.reason') AS reason
           FROM production_autonomous_scene_creation_events
           WHERE project_id = ? AND run_id = ? AND stage_id = 'directing'
             AND event_type = 'StageRetried'
             AND json_extract(payload_json, '$.sourceRepair') = 1
           ORDER BY occurred_at ASC, rowid ASC`,
        )
        .all(this.projectId, input.runId) as readonly { readonly reason: unknown }[];
      const reasons = rows
        .map((row) => row.reason)
        .filter((reason): reason is string => typeof reason === 'string');
      return reasons.length === 0 ? null : combineSourceRepairReasons(reasons);
    }
    const row = this.database
      .prepare(
        `SELECT json_extract(payload_json, '$.reason') AS reason
         FROM production_autonomous_scene_creation_events
         WHERE project_id = ? AND run_id = ? AND stage_id = ?
           AND ((event_type = 'StageRetried'
           AND json_extract(payload_json, '$.attempt') = ?)
           OR (event_type = 'StageRetried' AND json_extract(payload_json, '$.sourceRepair') = 1 AND ? = 0))
         ORDER BY occurred_at DESC, rowid DESC LIMIT 1`,
      )
      .get(this.projectId, input.runId, input.stageId, input.stageAttempt, input.stageAttempt) as
      { readonly reason: unknown } | undefined;
    return typeof row?.reason === 'string' ? row.reason : null;
  }

  public retryStage(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly reason: string;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      assertMutable(row);
      if (row.activeStageId === null || row.childRunId === null) {
        conflict('Autonomous scene creation has no child run to retry.');
      }
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET child_run_id = NULL, version = version + 1, updated_at = ?
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageRetried',
        occurredAt: input.occurredAt,
        payload: { attempt: row.stageAttempt, reason: input.reason },
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  public completeStage(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string;
    readonly stageId: AutonomousSceneCreationStageId;
  }): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      assertMutable(row);
      if (
        row.activeStageId !== input.stageId ||
        (row.childRunId === null && input.stageId !== 'storyboard_panels')
      ) {
        conflict('Autonomous scene creation stage changed.');
      }
      const completed = parseCompletedStageIds(row.completedStageIdsJson);
      const expectedIndex = completed.length;
      if (STAGES[expectedIndex] !== input.stageId) {
        conflict('Autonomous scene stages must complete in order.');
      }
      const completedStageIds = [...completed, input.stageId];
      const nextStageId = STAGES[completedStageIds.length] ?? null;
      const completedAt = nextStageId === null ? input.occurredAt : null;
      const nextStatus = nextStageId === null ? 'completed' : 'running';
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET status = ?, active_stage_id = ?, child_run_id = NULL,
            completed_stage_ids_json = ?, stage_attempt = 0,
            block_code = NULL, block_message = NULL,
            failure_code = NULL, failure_message = NULL,
            completed_at = ?, updated_at = ?, version = version + 1
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          nextStatus,
          nextStageId,
          JSON.stringify(completedStageIds),
          completedAt,
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageCompleted',
        occurredAt: input.occurredAt,
        payload: { completedStageCount: completedStageIds.length },
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: input.stageId,
      });
      if (nextStageId === null) {
        this.#recordEvent({
          eventType: 'RunCompleted',
          occurredAt: input.occurredAt,
          payload: { completedStageCount: completedStageIds.length },
          runId: input.runId,
          scriptSceneId: input.scriptSceneId,
          stageId: null,
        });
      }
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  public block(input: {
    readonly code: string;
    readonly expectedVersion: number;
    readonly message: string;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      assertMutable(row);
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET status = 'blocked', child_run_id = NULL, block_code = ?, block_message = ?,
            failure_code = NULL, failure_message = NULL, updated_at = ?, version = version + 1
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.code,
          input.message,
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'RunBlocked',
        occurredAt: input.occurredAt,
        payload: { code: input.code, message: input.message },
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  public fail(input: {
    readonly code: string;
    readonly expectedVersion: number;
    readonly message: string;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.#finishTerminal(input, 'failed', 'RunFailed');
  }

  public requestCancel(input: {
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#read(input.runId, input.scriptSceneId);
      if (row.status === 'cancelled' || row.cancelRequested === 1) return mapExecution(row);
      if (isTerminal(row.status)) conflict('Autonomous scene creation run is already finished.');
      this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET cancel_requested = 1, cancel_idempotency_key = ?,
            updated_at = ?, version = version + 1
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ?`,
        )
        .run(
          input.idempotencyKey,
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
        );
      this.#recordEvent({
        eventType: 'CancelRequested',
        occurredAt: input.occurredAt,
        payload: {},
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  public cancel(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string;
  }): AutonomousSceneCreationExecution {
    return this.#finishTerminal(
      {
        code: 'CANCELLED_BY_USER',
        expectedVersion: input.expectedVersion,
        message: 'Autonomous scene creation was cancelled by the user.',
        occurredAt: input.occurredAt,
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
      },
      'cancelled',
      'RunCancelled',
    );
  }

  #finishTerminal(
    input: {
      readonly code: string;
      readonly expectedVersion: number;
      readonly message: string;
      readonly occurredAt: string;
      readonly runId: string;
      readonly scriptSceneId: string;
    },
    status: 'cancelled' | 'failed',
    eventType: 'RunCancelled' | 'RunFailed',
  ): AutonomousSceneCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.scriptSceneId, input.expectedVersion);
      if (row.status === status) return mapExecution(row);
      assertMutable(row);
      const result = this.database
        .prepare(
          `UPDATE production_autonomous_scene_creation_runs
          SET status = ?, active_stage_id = NULL, child_run_id = NULL,
            block_code = NULL, block_message = NULL,
            failure_code = ?, failure_message = ?, completed_at = ?, updated_at = ?,
            version = version + 1
          WHERE project_id = ? AND script_scene_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          status,
          status === 'failed' ? input.code : null,
          status === 'failed' ? input.message : null,
          input.occurredAt,
          input.occurredAt,
          this.projectId,
          input.scriptSceneId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType,
        occurredAt: input.occurredAt,
        payload: { code: input.code, message: input.message },
        runId: input.runId,
        scriptSceneId: input.scriptSceneId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId, input.scriptSceneId);
    })();
  }

  #findByIdempotencyKey(idempotencyKey: string): AutonomousSceneRunRow | undefined {
    return this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND idempotency_key = ?`)
      .get(this.projectId, idempotencyKey) as AutonomousSceneRunRow | undefined;
  }

  #findActive(scriptSceneId: string): AutonomousSceneRunRow | undefined {
    return this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? AND script_scene_id = ?
        AND status IN ('queued', 'running') ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(this.projectId, scriptSceneId) as AutonomousSceneRunRow | undefined;
  }

  #findLatest(scriptSceneId: string): AutonomousSceneRunRow | undefined {
    return this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? AND script_scene_id = ?
        ORDER BY updated_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId, scriptSceneId) as AutonomousSceneRunRow | undefined;
  }

  #read(runId: string, scriptSceneId: string): AutonomousSceneRunRow {
    const row = this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND script_scene_id = ? AND run_id = ?`)
      .get(this.projectId, scriptSceneId, runId) as AutonomousSceneRunRow | undefined;
    if (row === undefined) {
      throw new ProductionStoryboardError(
        'NOT_FOUND',
        'Autonomous scene creation run was not found.',
      );
    }
    return row;
  }

  #assertVersion(
    runId: string,
    scriptSceneId: string,
    expectedVersion: number,
  ): AutonomousSceneRunRow {
    const row = this.#read(runId, scriptSceneId);
    if (row.version !== expectedVersion) {
      conflict('Autonomous scene creation run version changed.');
    }
    return row;
  }

  #recordEvent(input: {
    readonly eventType:
      | 'CancelRequested'
      | 'RunBlocked'
      | 'RunCancelled'
      | 'RunCompleted'
      | 'RunCreated'
      | 'RunFailed'
      | 'RunResumed'
      | 'RunStarted'
      | 'StageCompleted'
      | 'StageRetried'
      | 'StageStarted';
    readonly occurredAt: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly runId: string;
    readonly scriptSceneId: string;
    readonly stageId: AutonomousSceneCreationStageId | null;
  }): void {
    this.database
      .prepare(
        `INSERT INTO production_autonomous_scene_creation_events (
          event_id, run_id, project_id, script_scene_id, event_type,
          stage_id, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.runId,
        this.projectId,
        input.scriptSceneId,
        input.eventType,
        input.stageId,
        input.occurredAt,
        JSON.stringify(input.payload),
      );
  }
}

function combineSourceRepairReasons(reasons: readonly string[]): string {
  const findings: unknown[] = [];
  let nextAction: unknown;
  let reviewIndexPolicy: unknown;
  let sourceIndexMap: unknown;
  for (const reason of reasons) {
    try {
      const parsed = JSON.parse(reason) as Record<string, unknown>;
      if (Array.isArray(parsed.findings)) findings.push(...parsed.findings);
      if (parsed.nextAction !== undefined) nextAction = parsed.nextAction;
      if (parsed.reviewIndexPolicy !== undefined) reviewIndexPolicy = parsed.reviewIndexPolicy;
      if (parsed.sourceIndexMap !== undefined) sourceIndexMap = parsed.sourceIndexMap;
    } catch {
      findings.push({ explanation: reason, kind: 'unstructured_source_review' });
    }
  }
  const uniqueFindings = [
    ...new Map(findings.map((finding) => [JSON.stringify(finding), finding])).values(),
  ];
  return JSON.stringify({
    sourceReviewCount: reasons.length,
    ...(reviewIndexPolicy === undefined ? {} : { reviewIndexPolicy }),
    ...(sourceIndexMap === undefined ? {} : { sourceIndexMap }),
    findings: uniqueFindings,
    ...(nextAction === undefined ? {} : { nextAction }),
  });
}

const RUN_SELECTION = `SELECT
  run_id AS runId, project_id AS projectId, script_scene_id AS scriptSceneId,
  target, policy, authorization, instruction, directing_scope AS directingScope, provider_json AS providerJson,
  idempotency_key AS idempotencyKey, intent_hash AS intentHash, status,
  active_stage_id AS activeStageId, child_run_id AS childRunId,
  completed_stage_ids_json AS completedStageIdsJson, stage_attempt AS stageAttempt,
  resume_count AS resumeCount, version, block_code AS blockCode,
  block_message AS blockMessage, failure_code AS failureCode,
  failure_message AS failureMessage, cancel_requested AS cancelRequested,
  created_at AS createdAt, updated_at AS updatedAt, completed_at AS completedAt
FROM production_autonomous_scene_creation_runs`;

function forceRestartCheckpoint(
  existing: ExistingSceneCheckpoint,
  restartFromStageId: AutonomousSceneCreationStageId | null,
): ExistingSceneCheckpoint {
  if (restartFromStageId === null) return existing;
  const requestedIndex = STAGES.indexOf(restartFromStageId);
  const missingIndex =
    existing.activeStageId === null ? STAGES.length : STAGES.indexOf(existing.activeStageId);
  const startIndex = Math.min(requestedIndex, missingIndex);
  return {
    activeStageId: STAGES[startIndex] ?? null,
    completedStageIds: STAGES.slice(0, startIndex),
    status: 'queued',
  };
}

function mapExecution(row: AutonomousSceneRunRow): AutonomousSceneCreationExecution {
  const completedStageIds = parseCompletedStageIds(row.completedStageIdsJson);
  return {
    cancelRequested: row.cancelRequested === 1,
    instruction: row.instruction,
    directingScope: row.directingScope,
    provider: storyAgentProviderSchema.parse(JSON.parse(row.providerJson)),
    run: autonomousSceneCreationRunSchema.parse({
      activeStageId: row.activeStageId,
      authorization: row.authorization,
      blocked:
        row.status === 'blocked' && row.blockCode !== null && row.blockMessage !== null
          ? {
              code: row.blockCode,
              message: row.blockMessage,
              stageId: requireStage(row.activeStageId),
            }
          : null,
      childRunId: row.childRunId,
      completedAt: row.completedAt,
      completedStageIds,
      createdAt: row.createdAt,
      failure:
        row.status === 'failed' && row.failureCode !== null && row.failureMessage !== null
          ? { code: row.failureCode, message: row.failureMessage }
          : null,
      policy: row.policy,
      progress: { completed: completedStageIds.length, total: 3 },
      projectId: row.projectId,
      resumeCount: row.resumeCount,
      runId: row.runId,
      scriptSceneId: row.scriptSceneId,
      stageAttempt: row.stageAttempt,
      status: row.status,
      target: row.target,
      updatedAt: row.updatedAt,
      version: row.version,
    }),
  };
}

function parseCompletedStageIds(value: string): readonly AutonomousSceneCreationStageId[] {
  return autonomousSceneCreationStageIdSchema.array().max(3).parse(JSON.parse(value));
}

function requireStage(
  stageId: AutonomousSceneCreationStageId | null,
): AutonomousSceneCreationStageId {
  if (stageId === null) {
    throw new ProductionStoryboardError(
      'INTERNAL_ERROR',
      'Blocked autonomous scene creation lost its active stage.',
    );
  }
  return stageId;
}

function assertMutable(row: AutonomousSceneRunRow): void {
  if (isTerminal(row.status)) conflict('Autonomous scene creation run is already finished.');
}

function isTerminal(status: AutonomousSceneCreationRun['status']): boolean {
  return status === 'cancelled' || status === 'completed' || status === 'failed';
}

function assertChanged(changes: number): void {
  if (changes !== 1) conflict('Autonomous scene creation run changed concurrently.');
}

function conflict(message: string): never {
  throw new ProductionStoryboardError('CONFLICT', message);
}
