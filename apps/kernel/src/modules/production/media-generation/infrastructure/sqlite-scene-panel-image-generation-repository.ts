import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  sceneMediaGenerationUnitSchema,
  scenePanelImageGenerationRunSchema,
  type SceneMediaGenerationUnit,
  type ScenePanelImageGenerationRun,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../../directing/application/ports';
import { ProductionMediaGenerationError } from '../domain/scene-media-generation-handoff';

const MIGRATION_ID = '0056_project_scene_panel_image_generation';

type RunStatus = ScenePanelImageGenerationRun['status'];

interface RunRow {
  readonly activeUnitId: string | null;
  readonly blockCode: string | null;
  readonly blockMessage: string | null;
  readonly blockRetryable: 0 | 1 | null;
  readonly cancelRequested: 0 | 1;
  readonly completedAt: string | null;
  readonly completedUnitCount: number;
  readonly createdAt: string;
  readonly currentTimingPlanVersionId: string;
  readonly failureCode: string | null;
  readonly failureMessage: string | null;
  readonly failureRetryable: 0 | 1 | null;
  readonly generationHandoffContentHash: string;
  readonly generationHandoffVersionId: string;
  readonly idempotencyKey: string;
  readonly intentHash: string;
  readonly projectId: string;
  readonly resumeCount: number;
  readonly runId: string;
  readonly scriptSceneId: string;
  readonly status: RunStatus;
  readonly totalUnitCount: number;
  readonly updatedAt: string;
  readonly version: number;
}

interface UnitRow {
  readonly artifactId: string | null;
  readonly attempt: number;
  readonly boundPanelVersionId: string | null;
  readonly boundTimingPlanVersionId: string | null;
  readonly completedAt: string | null;
  readonly executionRequestId: string;
  readonly externalExecutionRef: string | null;
  readonly failureCode: string | null;
  readonly failureMessage: string | null;
  readonly failureRetryable: 0 | 1 | null;
  readonly modelId: string | null;
  readonly ordinal: number;
  readonly originalPanelVersionId: string;
  readonly promptHash: string;
  readonly promptText: string;
  readonly providerId: string | null;
  readonly status: RunStatus;
  readonly unitId: string;
  readonly unitJson: string;
  readonly updatedAt: string;
}

export interface ScenePanelImageUnitExecution {
  readonly attempt: number;
  readonly executionRequestId: string;
  readonly originalPanelVersionId: string;
  readonly promptHash: string;
  readonly promptText: string;
  readonly status: RunStatus;
  readonly unit: SceneMediaGenerationUnit;
}

export interface ScenePanelImageGenerationExecution {
  readonly cancelRequested: boolean;
  readonly run: ScenePanelImageGenerationRun;
  readonly units: readonly ScenePanelImageUnitExecution[];
}

export class SqliteScenePanelImageGenerationRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteScenePanelImageGenerationRepository {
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
      throw new ProductionMediaGenerationError(
        'DEPENDENCY_ERROR',
        'Scene image generation storage is unavailable.',
      );
    }
    return new SqliteScenePanelImageGenerationRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public startOrReplay(input: {
    readonly createdAt: string;
    readonly currentTimingPlanVersionId: string;
    readonly generationHandoffContentHash: string;
    readonly generationHandoffVersionId: string;
    readonly idempotencyKey: string;
    readonly intentHash: string;
    readonly runId: string;
    readonly scriptSceneId: string;
    readonly units: readonly {
      readonly executionRequestId: string;
      readonly originalPanelVersionId: string;
      readonly promptHash: string;
      readonly promptText: string;
      readonly unit: SceneMediaGenerationUnit;
    }[];
  }): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const replay = this.replayStart(input.idempotencyKey, input.intentHash);
      if (replay !== undefined) return replay;
      if (input.units.length === 0) invalid('Image generation run requires at least one unit.');
      if (
        new Set(input.units.map((unit) => unit.unit.unitId)).size !== input.units.length ||
        new Set(input.units.map((unit) => unit.executionRequestId)).size !== input.units.length
      ) {
        invalid('Image generation units require unique IDs.');
      }
      const active = this.database
        .prepare(
          `SELECT 1 FROM production_scene_panel_image_runs
          WHERE project_id = ? AND script_scene_id = ?
            AND status IN ('queued', 'running', 'blocked')`,
        )
        .get(this.projectId, input.scriptSceneId);
      if (active !== undefined)
        conflict('An image generation run is already active for this scene.');
      this.database
        .prepare(
          `INSERT INTO production_scene_panel_image_runs (
            run_id, project_id, script_scene_id, generation_handoff_version_id,
            generation_handoff_content_hash, current_timing_plan_version_id,
            idempotency_key, intent_hash, status, active_unit_id,
            completed_unit_count, total_unit_count, resume_count, version,
            block_code, block_message, block_retryable, failure_code, failure_message,
            failure_retryable, cancel_requested, created_at, updated_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, 0, ?, 0, 1,
            NULL, NULL, NULL, NULL, NULL, NULL, 0, ?, ?, NULL)`,
        )
        .run(
          input.runId,
          this.projectId,
          input.scriptSceneId,
          input.generationHandoffVersionId,
          input.generationHandoffContentHash,
          input.currentTimingPlanVersionId,
          input.idempotencyKey,
          input.intentHash,
          input.units[0]!.unit.unitId,
          input.units.length,
          input.createdAt,
          input.createdAt,
        );
      const insertUnit = this.database.prepare(
        `INSERT INTO production_scene_panel_image_units (
          run_id, unit_id, project_id, ordinal, original_panel_version_id,
          execution_request_id, unit_json, prompt_text, prompt_hash, status, attempt,
          provider_id, model_id, external_execution_ref, artifact_id,
          bound_panel_version_id, bound_timing_plan_version_id,
          failure_code, failure_message, failure_retryable,
          created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', 0,
          NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
      );
      input.units.forEach((unit, ordinal) =>
        insertUnit.run(
          input.runId,
          unit.unit.unitId,
          this.projectId,
          ordinal,
          unit.originalPanelVersionId,
          unit.executionRequestId,
          JSON.stringify(unit.unit),
          unit.promptText,
          unit.promptHash,
          input.createdAt,
          input.createdAt,
        ),
      );
      this.#event(input.runId, input.units[0]!.unit.unitId, 'RunCreated', input.createdAt, {
        totalUnitCount: input.units.length,
      });
      return this.getByRunId(input.runId);
    });
  }

  public get(runId: string | null, scriptSceneId: string): ScenePanelImageGenerationExecution {
    const row =
      runId === null
        ? (this.database
            .prepare(
              `${RUN_SELECT} WHERE project_id = ? AND script_scene_id = ?
              ORDER BY created_at DESC, run_id DESC LIMIT 1`,
            )
            .get(this.projectId, scriptSceneId) as RunRow | undefined)
        : (this.database
            .prepare(`${RUN_SELECT} WHERE project_id = ? AND script_scene_id = ? AND run_id = ?`)
            .get(this.projectId, scriptSceneId, runId) as RunRow | undefined);
    if (row === undefined) notFound();
    return this.#mapExecution(row);
  }

  public getByRunId(runId: string): ScenePanelImageGenerationExecution {
    const row = this.database
      .prepare(`${RUN_SELECT} WHERE project_id = ? AND run_id = ?`)
      .get(this.projectId, runId) as RunRow | undefined;
    if (row === undefined) notFound();
    return this.#mapExecution(row);
  }

  public replayStart(
    idempotencyKey: string,
    intentHash: string,
  ): ScenePanelImageGenerationExecution | undefined {
    const row = this.#findByIdempotencyKey(idempotencyKey);
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) conflict('Image run idempotency key was reused.');
    return this.#mapExecution(row);
  }

  public listRecoverable(): readonly ScenePanelImageGenerationExecution[] {
    const rows = this.database
      .prepare(
        `${RUN_SELECT} WHERE project_id = ? AND status IN ('queued', 'running')
        ORDER BY updated_at ASC, run_id ASC`,
      )
      .all(this.projectId) as readonly RunRow[];
    return rows.map((row) => this.#mapExecution(row));
  }

  public markRunning(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly resumed: boolean;
    readonly runId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      if (!['queued', 'running'].includes(row.status)) conflict('Image run is not runnable.');
      const result = this.database
        .prepare(
          `UPDATE production_scene_panel_image_runs
          SET status = 'running', resume_count = resume_count + ?, version = version + 1,
            updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.resumed ? 1 : 0,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      changed(result.changes);
      this.#event(
        input.runId,
        row.activeUnitId,
        input.resumed ? 'RunResumed' : 'RunStarted',
        input.occurredAt,
        { resumeCount: row.resumeCount + (input.resumed ? 1 : 0) },
      );
      return this.getByRunId(input.runId);
    });
  }

  public markUnitRunning(input: {
    readonly occurredAt: string;
    readonly runId: string;
    readonly unitId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const run = this.#findRun(input.runId);
      if (run.status !== 'running' || run.activeUnitId !== input.unitId) {
        conflict('Active image unit changed.');
      }
      const unit = this.#findUnit(input.runId, input.unitId);
      if (unit.status === 'running') return this.#mapExecution(run);
      if (unit.status !== 'queued' || unit.attempt >= 10) conflict('Image unit is not runnable.');
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_units
            SET status = 'running', attempt = attempt + 1, updated_at = ?
            WHERE run_id = ? AND unit_id = ? AND status = 'queued'`,
          )
          .run(input.occurredAt, input.runId, input.unitId).changes,
      );
      this.#event(input.runId, input.unitId, 'UnitStarted', input.occurredAt, {
        attempt: unit.attempt + 1,
      });
      return this.getByRunId(input.runId);
    });
  }

  public completeUnit(input: {
    readonly artifactId: string;
    readonly boundPanelVersionId: string;
    readonly boundTimingPlanVersionId: string;
    readonly externalExecutionRef: string | null;
    readonly modelId: string;
    readonly occurredAt: string;
    readonly providerId: string;
    readonly runId: string;
    readonly unitId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const run = this.#findRun(input.runId);
      if (run.status !== 'running' || run.activeUnitId !== input.unitId) {
        conflict('Active image unit changed before completion.');
      }
      if (run.cancelRequested === 1) {
        conflict('Image generation was cancelled before completion.');
      }
      const unit = this.#findUnit(input.runId, input.unitId);
      if (unit.status !== 'running') conflict('Image unit is not running.');
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_units
            SET status = 'completed', provider_id = ?, model_id = ?,
              external_execution_ref = ?, artifact_id = ?, bound_panel_version_id = ?,
              bound_timing_plan_version_id = ?, updated_at = ?, completed_at = ?
            WHERE run_id = ? AND unit_id = ? AND status = 'running'`,
          )
          .run(
            input.providerId,
            input.modelId,
            input.externalExecutionRef,
            input.artifactId,
            input.boundPanelVersionId,
            input.boundTimingPlanVersionId,
            input.occurredAt,
            input.occurredAt,
            input.runId,
            input.unitId,
          ).changes,
      );
      const next = this.database
        .prepare(
          `SELECT unit_id AS unitId FROM production_scene_panel_image_units
          WHERE run_id = ? AND status = 'queued' ORDER BY ordinal ASC LIMIT 1`,
        )
        .get(input.runId) as { readonly unitId: string } | undefined;
      const completedCount = run.completedUnitCount + 1;
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_runs
            SET status = ?, active_unit_id = ?, completed_unit_count = ?,
              current_timing_plan_version_id = ?, version = version + 1,
              updated_at = ?, completed_at = ?
            WHERE project_id = ? AND run_id = ? AND version = ?`,
          )
          .run(
            next === undefined ? 'completed' : 'running',
            next?.unitId ?? null,
            completedCount,
            input.boundTimingPlanVersionId,
            input.occurredAt,
            next === undefined ? input.occurredAt : null,
            this.projectId,
            input.runId,
            run.version,
          ).changes,
      );
      this.#event(input.runId, input.unitId, 'UnitCompleted', input.occurredAt, {
        artifactId: input.artifactId,
        boundPanelVersionId: input.boundPanelVersionId,
      });
      if (next === undefined) {
        this.#event(input.runId, null, 'RunCompleted', input.occurredAt, {
          completedUnitCount: completedCount,
        });
      }
      return this.getByRunId(input.runId);
    });
  }

  public block(input: {
    readonly code: string;
    readonly message: string;
    readonly occurredAt: string;
    readonly retryable: boolean;
    readonly runId: string;
    readonly unitId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#finishWithIssue('blocked', input);
  }

  public fail(input: {
    readonly code: string;
    readonly message: string;
    readonly occurredAt: string;
    readonly retryable: boolean;
    readonly runId: string;
    readonly unitId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#finishWithIssue('failed', input);
  }

  public retry(input: {
    readonly idempotencyKey: string;
    readonly intentHash: string;
    readonly occurredAt: string;
    readonly runId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const replay = this.#commandReplay(
        input.idempotencyKey,
        'retry',
        input.runId,
        input.intentHash,
      );
      if (replay) return this.getByRunId(input.runId);
      const run = this.#findRun(input.runId);
      if (!['blocked', 'failed'].includes(run.status)) conflict('Image run cannot be retried.');
      const unit = this.database
        .prepare(
          `SELECT unit_id AS unitId, attempt FROM production_scene_panel_image_units
          WHERE run_id = ? AND status IN ('blocked', 'failed')
          ORDER BY ordinal ASC LIMIT 1`,
        )
        .get(input.runId) as { readonly attempt: number; readonly unitId: string } | undefined;
      if (unit === undefined) conflict('Image run has no failed unit to retry.');
      if (unit.attempt >= 10) conflict('Image unit retry limit was reached.');
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_units
            SET status = 'queued', failure_code = NULL, failure_message = NULL,
              failure_retryable = NULL, updated_at = ?, completed_at = NULL
            WHERE run_id = ? AND unit_id = ? AND status IN ('blocked', 'failed')`,
          )
          .run(input.occurredAt, input.runId, unit.unitId).changes,
      );
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_runs
            SET status = 'queued', active_unit_id = ?, block_code = NULL,
              block_message = NULL, block_retryable = NULL, failure_code = NULL,
              failure_message = NULL, failure_retryable = NULL, cancel_requested = 0,
              version = version + 1, updated_at = ?, completed_at = NULL
            WHERE project_id = ? AND run_id = ? AND status IN ('blocked', 'failed')`,
          )
          .run(unit.unitId, input.occurredAt, this.projectId, input.runId).changes,
      );
      this.#recordCommand(
        input.idempotencyKey,
        input.runId,
        'retry',
        input.intentHash,
        input.occurredAt,
      );
      this.#event(input.runId, unit.unitId, 'RunRetried', input.occurredAt, {});
      return this.getByRunId(input.runId);
    });
  }

  public requestCancel(input: {
    readonly idempotencyKey: string;
    readonly intentHash: string;
    readonly occurredAt: string;
    readonly runId: string;
  }): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const replay = this.#commandReplay(
        input.idempotencyKey,
        'cancel',
        input.runId,
        input.intentHash,
      );
      if (replay) return this.getByRunId(input.runId);
      const run = this.#findRun(input.runId);
      this.#recordCommand(
        input.idempotencyKey,
        input.runId,
        'cancel',
        input.intentHash,
        input.occurredAt,
      );
      if (['cancelled', 'completed', 'failed'].includes(run.status)) return this.#mapExecution(run);
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_runs
            SET cancel_requested = 1, version = version + 1, updated_at = ?
            WHERE project_id = ? AND run_id = ? AND version = ?`,
          )
          .run(input.occurredAt, this.projectId, input.runId, run.version).changes,
      );
      this.#event(input.runId, run.activeUnitId, 'CancelRequested', input.occurredAt, {});
      return this.getByRunId(input.runId);
    });
  }

  public markCancelled(runId: string, occurredAt: string): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const run = this.#findRun(runId);
      if (run.status === 'cancelled') return this.#mapExecution(run);
      if (['completed', 'failed'].includes(run.status)) return this.#mapExecution(run);
      this.database
        .prepare(
          `UPDATE production_scene_panel_image_units
          SET status = 'cancelled', updated_at = ?, completed_at = ?,
            failure_code = NULL, failure_message = NULL, failure_retryable = NULL
          WHERE run_id = ? AND status IN ('queued', 'running', 'blocked')`,
        )
        .run(occurredAt, occurredAt, runId);
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_runs
            SET status = 'cancelled', active_unit_id = NULL, block_code = NULL,
              block_message = NULL, block_retryable = NULL, cancel_requested = 1,
              version = version + 1, updated_at = ?, completed_at = ?
            WHERE project_id = ? AND run_id = ?`,
          )
          .run(occurredAt, occurredAt, this.projectId, runId).changes,
      );
      this.#event(runId, run.activeUnitId, 'RunCancelled', occurredAt, {});
      return this.getByRunId(runId);
    });
  }

  #finishWithIssue(
    status: 'blocked' | 'failed',
    input: {
      readonly code: string;
      readonly message: string;
      readonly occurredAt: string;
      readonly retryable: boolean;
      readonly runId: string;
      readonly unitId: string;
    },
  ): ScenePanelImageGenerationExecution {
    return this.#write(() => {
      const run = this.#findRun(input.runId);
      if (run.activeUnitId !== input.unitId || !['queued', 'running'].includes(run.status)) {
        conflict('Active image unit changed before failure handling.');
      }
      const completedAt = status === 'failed' ? input.occurredAt : null;
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_units
            SET status = ?, failure_code = ?, failure_message = ?, failure_retryable = ?,
              updated_at = ?, completed_at = ?
            WHERE run_id = ? AND unit_id = ? AND status IN ('queued', 'running')`,
          )
          .run(
            status,
            input.code,
            input.message,
            input.retryable ? 1 : 0,
            input.occurredAt,
            completedAt,
            input.runId,
            input.unitId,
          ).changes,
      );
      const runFields =
        status === 'blocked'
          ? `block_code = ?, block_message = ?, block_retryable = ?`
          : `failure_code = ?, failure_message = ?, failure_retryable = ?`;
      changed(
        this.database
          .prepare(
            `UPDATE production_scene_panel_image_runs
            SET status = ?, ${runFields}, active_unit_id = ?, version = version + 1,
              updated_at = ?, completed_at = ?
            WHERE project_id = ? AND run_id = ? AND version = ?`,
          )
          .run(
            status,
            input.code,
            input.message,
            input.retryable ? 1 : 0,
            status === 'blocked' ? input.unitId : null,
            input.occurredAt,
            completedAt,
            this.projectId,
            input.runId,
            run.version,
          ).changes,
      );
      this.#event(
        input.runId,
        input.unitId,
        status === 'blocked' ? 'RunBlocked' : 'RunFailed',
        input.occurredAt,
        { code: input.code, retryable: input.retryable },
      );
      return this.getByRunId(input.runId);
    });
  }

  #mapExecution(row: RunRow): ScenePanelImageGenerationExecution {
    const units = this.#unitRows(row.runId);
    const run = scenePanelImageGenerationRunSchema.parse({
      activeUnitId: row.activeUnitId,
      blocked:
        row.blockCode === null
          ? null
          : {
              code: row.blockCode,
              message: row.blockMessage,
              retryable: row.blockRetryable === 1,
            },
      completedAt: row.completedAt,
      createdAt: row.createdAt,
      currentTimingPlanVersionId: row.currentTimingPlanVersionId,
      failure:
        row.failureCode === null
          ? null
          : {
              code: row.failureCode,
              message: row.failureMessage,
              retryable: row.failureRetryable === 1,
            },
      generationHandoffContentHash: row.generationHandoffContentHash,
      generationHandoffVersionId: row.generationHandoffVersionId,
      progress: { completed: row.completedUnitCount, total: row.totalUnitCount },
      projectId: row.projectId,
      resumeCount: row.resumeCount,
      runId: row.runId,
      scriptSceneId: row.scriptSceneId,
      status: row.status,
      units: units.map((unit) => ({
        artifactId: unit.artifactId,
        boundPanelVersionId: unit.boundPanelVersionId,
        boundTimingPlanVersionId: unit.boundTimingPlanVersionId,
        completedAt: unit.completedAt,
        executionRequestId: unit.executionRequestId,
        failure:
          unit.failureCode === null
            ? null
            : {
                code: unit.failureCode,
                message: unit.failureMessage,
                retryable: unit.failureRetryable === 1,
              },
        originalPanelVersionId: unit.originalPanelVersionId,
        promptHash: unit.promptHash,
        status: unit.status,
        unitId: unit.unitId,
        updatedAt: unit.updatedAt,
      })),
      updatedAt: row.updatedAt,
      version: row.version,
    });
    return {
      cancelRequested: row.cancelRequested === 1,
      run,
      units: units.map((unit) => ({
        attempt: unit.attempt,
        executionRequestId: unit.executionRequestId,
        originalPanelVersionId: unit.originalPanelVersionId,
        promptHash: unit.promptHash,
        promptText: unit.promptText,
        status: unit.status,
        unit: sceneMediaGenerationUnitSchema.parse(JSON.parse(unit.unitJson)),
      })),
    };
  }

  #assertVersion(runId: string, version: number): RunRow {
    const row = this.#findRun(runId);
    if (row.version !== version) conflict('Image run changed concurrently.');
    return row;
  }

  #findByIdempotencyKey(idempotencyKey: string): RunRow | undefined {
    return this.database
      .prepare(`${RUN_SELECT} WHERE project_id = ? AND idempotency_key = ?`)
      .get(this.projectId, idempotencyKey) as RunRow | undefined;
  }

  #findRun(runId: string): RunRow {
    const row = this.database
      .prepare(`${RUN_SELECT} WHERE project_id = ? AND run_id = ?`)
      .get(this.projectId, runId) as RunRow | undefined;
    if (row === undefined) notFound();
    return row;
  }

  #findUnit(runId: string, unitId: string): UnitRow {
    const row = this.database
      .prepare(`${UNIT_SELECT} WHERE project_id = ? AND run_id = ? AND unit_id = ?`)
      .get(this.projectId, runId, unitId) as UnitRow | undefined;
    if (row === undefined) notFound();
    return row;
  }

  #unitRows(runId: string): readonly UnitRow[] {
    return this.database
      .prepare(`${UNIT_SELECT} WHERE project_id = ? AND run_id = ? ORDER BY ordinal ASC`)
      .all(this.projectId, runId) as readonly UnitRow[];
  }

  #commandReplay(
    idempotencyKey: string,
    operation: 'cancel' | 'retry',
    runId: string,
    intentHash: string,
  ): boolean {
    const row = this.database
      .prepare(
        `SELECT operation, run_id AS runId, intent_hash AS intentHash
        FROM production_scene_panel_image_commands
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as
      | { readonly intentHash: string; readonly operation: string; readonly runId: string }
      | undefined;
    if (row === undefined) return false;
    if (row.operation !== operation || row.runId !== runId || row.intentHash !== intentHash) {
      conflict('Image run command idempotency key was reused.');
    }
    return true;
  }

  #recordCommand(
    idempotencyKey: string,
    runId: string,
    operation: 'cancel' | 'retry',
    intentHash: string,
    occurredAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO production_scene_panel_image_commands (
          idempotency_key, project_id, run_id, operation, intent_hash, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.projectId, runId, operation, intentHash, occurredAt);
  }

  #event(
    runId: string,
    unitId: string | null,
    eventType: string,
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    this.database
      .prepare(
        `INSERT INTO production_scene_panel_image_events (
          event_id, run_id, project_id, unit_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        runId,
        this.projectId,
        unitId,
        eventType,
        occurredAt,
        JSON.stringify(payload),
      );
  }

  #write<T>(write: () => T): T {
    try {
      return this.database.transaction(write)();
    } catch (error) {
      if (error instanceof ProductionMediaGenerationError) throw error;
      throw new ProductionMediaGenerationError(
        'INTERNAL_ERROR',
        'Scene image generation data could not be saved.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }
}

const RUN_SELECT = `SELECT
  run_id AS runId, project_id AS projectId, script_scene_id AS scriptSceneId,
  generation_handoff_version_id AS generationHandoffVersionId,
  generation_handoff_content_hash AS generationHandoffContentHash,
  current_timing_plan_version_id AS currentTimingPlanVersionId,
  idempotency_key AS idempotencyKey, intent_hash AS intentHash, status,
  active_unit_id AS activeUnitId, completed_unit_count AS completedUnitCount,
  total_unit_count AS totalUnitCount, resume_count AS resumeCount, version,
  block_code AS blockCode, block_message AS blockMessage,
  block_retryable AS blockRetryable, failure_code AS failureCode,
  failure_message AS failureMessage, failure_retryable AS failureRetryable,
  cancel_requested AS cancelRequested, created_at AS createdAt,
  updated_at AS updatedAt, completed_at AS completedAt
FROM production_scene_panel_image_runs`;

const UNIT_SELECT = `SELECT
  unit_id AS unitId, ordinal, original_panel_version_id AS originalPanelVersionId,
  execution_request_id AS executionRequestId, unit_json AS unitJson,
  prompt_text AS promptText, prompt_hash AS promptHash, status, attempt,
  provider_id AS providerId, model_id AS modelId,
  external_execution_ref AS externalExecutionRef, artifact_id AS artifactId,
  bound_panel_version_id AS boundPanelVersionId,
  bound_timing_plan_version_id AS boundTimingPlanVersionId,
  failure_code AS failureCode, failure_message AS failureMessage,
  failure_retryable AS failureRetryable, updated_at AS updatedAt,
  completed_at AS completedAt
FROM production_scene_panel_image_units`;

function changed(changes: number | bigint): void {
  if (Number(changes) !== 1) conflict('Scene image generation changed concurrently.');
}

function conflict(message: string): never {
  throw new ProductionMediaGenerationError('CONFLICT', message);
}

function invalid(message: string): never {
  throw new ProductionMediaGenerationError('VALIDATION_ERROR', message);
}

function notFound(): never {
  throw new ProductionMediaGenerationError(
    'NOT_FOUND',
    'Scene image generation run was not found.',
  );
}
