import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  autonomousStoryCreationRunSchema,
  storyAgentProviderSchema,
  storyWorkflowStageIdSchema,
  type AutonomousStoryCreationRun,
  type StoryAgentProvider,
  type StoryWorkflowStageId,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';
import { MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES } from './autonomous-story-creation-policy';

const MIGRATION_ID = '0059_project_autonomous_story_target';
const MAX_STAGE_ATTEMPTS = 3;
const STORY_STAGES: readonly StoryWorkflowStageId[] = [
  'creative_brief',
  'story_core',
  'world_building',
  'storyline',
  'plot_structure',
  'scene_planning',
  'validation',
  'script_handoff',
];

interface AutonomousRunRow {
  readonly activeStageId: StoryWorkflowStageId | null;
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
  readonly intentHash: string;
  readonly policy: 'auto_adopt_with_gates';
  readonly projectId: string;
  readonly providerJson: string;
  readonly remediationStageId: StoryWorkflowStageId | null;
  readonly resumeCount: number;
  readonly runId: string;
  readonly stageAttempt: number;
  readonly status: AutonomousStoryCreationRun['status'];
  readonly target: AutonomousStoryCreationRun['target'];
  readonly updatedAt: string;
  readonly validationRepairCycle: number;
  readonly validationRepairReason: string | null;
  readonly version: number;
}

export interface AutonomousStoryCreationExecution {
  readonly cancelRequested: boolean;
  readonly instruction: string;
  readonly provider: StoryAgentProvider;
  readonly validationRepairCycle: number;
  readonly validationRepairReason: string | null;
  readonly run: AutonomousStoryCreationRun;
}

export class SqliteAutonomousStoryCreationRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteAutonomousStoryCreationRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get(MIGRATION_ID);
    if (ready === undefined) {
      database.close();
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Autonomous Story Creation storage is unavailable.',
      );
    }
    return new SqliteAutonomousStoryCreationRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public startOrReplay(input: {
    readonly createdAt: string;
    readonly idempotencyKey: string;
    readonly instruction: string;
    readonly intentHash: string;
    readonly provider: StoryAgentProvider;
    readonly runId: string;
    readonly target: AutonomousStoryCreationRun['target'];
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const replay = this.#findByIdempotencyKey(input.idempotencyKey);
      if (replay !== undefined) {
        if (replay.intentHash !== input.intentHash) {
          throw new NarrativeError(
            'CONFLICT',
            'Autonomous creation idempotency key was reused for a different request.',
          );
        }
        return mapExecution(replay);
      }
      const active = this.#findActive();
      if (active !== undefined) {
        throw new NarrativeError(
          'CONFLICT',
          'An autonomous story creation run is already active for this project.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO narrative_autonomous_story_creation_runs (
            run_id, project_id, target, policy, authorization, instruction, provider_json,
            idempotency_key, intent_hash, status, active_stage_id, child_run_id,
            completed_stage_ids_json, stage_attempt, resume_count, version,
            block_code, block_message, failure_code, failure_message, remediation_stage_id,
            cancel_requested, cancel_idempotency_key, created_at, updated_at, completed_at
          ) VALUES (
            ?, ?, 'story_handoff', 'auto_adopt_with_gates', 'user_scoped_auto_adopt', ?, ?,
            ?, ?, 'queued', 'creative_brief', NULL, '[]', 0, 0, 1,
            NULL, NULL, NULL, NULL, NULL, 0, NULL, ?, ?, NULL
          )`,
        )
        .run(
          input.runId,
          this.projectId,
          input.instruction,
          JSON.stringify(input.provider),
          input.idempotencyKey,
          input.intentHash,
          input.createdAt,
          input.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO narrative_autonomous_story_creation_targets (run_id, target, created_at)
          VALUES (?, ?, ?)`,
        )
        .run(input.runId, input.target, input.createdAt);
      this.#recordEvent({
        eventType: 'RunCreated',
        occurredAt: input.createdAt,
        payload: { authorization: 'user_scoped_auto_adopt', target: input.target },
        runId: input.runId,
        stageId: 'creative_brief',
      });
      return this.getExecution(input.runId);
    })();
  }

  public getExecution(runId: string | null): AutonomousStoryCreationExecution {
    const row =
      runId === null
        ? this.#findLatest()
        : (this.database
            .prepare(`${RUN_SELECTION} WHERE project_id = ? AND run_id = ?`)
            .get(this.projectId, runId) as AutonomousRunRow | undefined);
    if (row === undefined) {
      throw new NarrativeError('NOT_FOUND', 'Autonomous story creation run was not found.');
    }
    return mapExecution(row);
  }

  public markRunning(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly resumed: boolean;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      const nextVersion = row.version + 1;
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET status = 'running', resume_count = resume_count + ?, version = ?, updated_at = ?,
            block_code = NULL, block_message = NULL, remediation_stage_id = NULL,
            failure_code = NULL, failure_message = NULL
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.resumed ? 1 : 0,
          nextVersion,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: input.resumed ? 'RunResumed' : 'RunStarted',
        occurredAt: input.occurredAt,
        payload: { resumeCount: row.resumeCount + (input.resumed ? 1 : 0) },
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public synchronizeWorkflow(input: {
    readonly activeStageId: StoryWorkflowStageId | null;
    readonly completedStageIds: readonly StoryWorkflowStageId[];
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      const previousCompleted = parseCompletedStageIds(row.completedStageIdsJson);
      const stageChanged = row.activeStageId !== input.activeStageId;
      const nextVersion = row.version + 1;
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET status = 'running', active_stage_id = ?, completed_stage_ids_json = ?,
            child_run_id = CASE WHEN ? = 1 THEN NULL ELSE child_run_id END,
            stage_attempt = CASE WHEN ? = 1 THEN 0 ELSE stage_attempt END,
            block_code = NULL, block_message = NULL, remediation_stage_id = NULL,
            failure_code = NULL, failure_message = NULL, version = ?, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.activeStageId,
          JSON.stringify(input.completedStageIds),
          stageChanged ? 1 : 0,
          stageChanged ? 1 : 0,
          nextVersion,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      for (const stageId of input.completedStageIds) {
        if (previousCompleted.includes(stageId)) continue;
        this.#recordEvent({
          eventType: 'StageCompleted',
          occurredAt: input.occurredAt,
          payload: { completedStageCount: input.completedStageIds.length },
          runId: input.runId,
          stageId,
        });
      }
      return this.getExecution(input.runId);
    })();
  }

  public scheduleValidationRepair(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly reason: string;
    readonly remediationStageId: StoryWorkflowStageId;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      const remediationIndex = STORY_STAGES.indexOf(input.remediationStageId);
      if (remediationIndex < 0 || remediationIndex >= STORY_STAGES.indexOf('validation')) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Validation repair must return to a generative story stage.',
        );
      }
      if (row.validationRepairCycle >= MAX_AUTONOMOUS_VALIDATION_REPAIR_CYCLES) {
        throw new NarrativeError('CONFLICT', 'Autonomous validation repair limit reached.');
      }
      const completedStageIds = parseCompletedStageIds(row.completedStageIdsJson).filter(
        (stageId) => STORY_STAGES.indexOf(stageId) < remediationIndex,
      );
      const repairCycle = row.validationRepairCycle + 1;
      const nextVersion = row.version + 1;
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET status = 'running', active_stage_id = ?, child_run_id = NULL,
            completed_stage_ids_json = ?, stage_attempt = 0,
            validation_repair_cycle = ?, validation_repair_reason = ?,
            block_code = NULL, block_message = NULL, remediation_stage_id = NULL,
            failure_code = NULL, failure_message = NULL, version = ?, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.remediationStageId,
          JSON.stringify(completedStageIds),
          repairCycle,
          input.reason,
          nextVersion,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageStarted',
        occurredAt: input.occurredAt,
        payload: {
          cause: 'validation_repair',
          reason: input.reason,
          repairCycle,
        },
        runId: input.runId,
        stageId: input.remediationStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public attachChildRun(input: {
    readonly childRunId: string;
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly stageId: StoryWorkflowStageId;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      if (row.activeStageId !== input.stageId) {
        throw new NarrativeError('CONFLICT', 'Autonomous creation stage changed.');
      }
      if (row.stageAttempt >= MAX_STAGE_ATTEMPTS) {
        throw new NarrativeError('CONFLICT', 'Autonomous creation stage retry limit reached.');
      }
      const nextVersion = row.version + 1;
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET child_run_id = ?, stage_attempt = stage_attempt + 1,
            validation_repair_reason = NULL, version = ?, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.childRunId,
          nextVersion,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageStarted',
        occurredAt: input.occurredAt,
        payload: { attempt: row.stageAttempt + 1, childRunId: input.childRunId },
        runId: input.runId,
        stageId: input.stageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public completeDeterministicRepair(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly stageId: StoryWorkflowStageId;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      if (row.activeStageId !== input.stageId || row.validationRepairReason === null) {
        throw new NarrativeError('CONFLICT', 'Deterministic story repair is no longer active.');
      }
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET validation_repair_reason = NULL, child_run_id = NULL, stage_attempt = 0,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(input.occurredAt, this.projectId, input.runId, input.expectedVersion);
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageStarted',
        occurredAt: input.occurredAt,
        payload: { cause: 'deterministic_repair_applied' },
        runId: input.runId,
        stageId: input.stageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public block(input: {
    readonly code: string;
    readonly expectedVersion: number;
    readonly message: string;
    readonly occurredAt: string;
    readonly remediationStageId: StoryWorkflowStageId | null;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.#finishNonTerminal(input, 'blocked', 'RunBlocked');
  }

  public fail(input: {
    readonly code: string;
    readonly expectedVersion: number;
    readonly message: string;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.#finishTerminal(input, 'failed', 'RunFailed');
  }

  public complete(input: {
    readonly completedStageIds: readonly StoryWorkflowStageId[];
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      if (!sameStages(input.completedStageIds, storyStagesForTarget(row.target))) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Autonomous creation cannot complete before every requested story stage.',
        );
      }
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET status = 'completed', active_stage_id = NULL, child_run_id = NULL,
            completed_stage_ids_json = ?, stage_attempt = 0,
            validation_repair_reason = NULL,
            block_code = NULL, block_message = NULL, remediation_stage_id = NULL,
            failure_code = NULL, failure_message = NULL,
            completed_at = ?, updated_at = ?, version = version + 1
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          JSON.stringify(input.completedStageIds),
          input.occurredAt,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'RunCompleted',
        occurredAt: input.occurredAt,
        payload: { completedStageCount: input.completedStageIds.length },
        runId: input.runId,
        stageId: null,
      });
      return this.getExecution(input.runId);
    })();
  }

  public requestCancel(input: {
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#read(input.runId);
      if (row.status === 'cancelled') return mapExecution(row);
      if (isTerminal(row.status)) {
        throw new NarrativeError('CONFLICT', 'Autonomous creation run is already finished.');
      }
      if (row.cancelRequested === 1) return mapExecution(row);
      this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET cancel_requested = 1, cancel_idempotency_key = ?, updated_at = ?, version = version + 1
          WHERE project_id = ? AND run_id = ?`,
        )
        .run(input.idempotencyKey, input.occurredAt, this.projectId, input.runId);
      this.#recordEvent({
        eventType: 'CancelRequested',
        occurredAt: input.occurredAt,
        payload: {},
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public cancel(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousStoryCreationExecution {
    return this.#finishTerminal(
      {
        code: 'CANCELLED_BY_USER',
        expectedVersion: input.expectedVersion,
        message: 'Autonomous story creation was cancelled by the user.',
        occurredAt: input.occurredAt,
        runId: input.runId,
      },
      'cancelled',
      'RunCancelled',
    );
  }

  #finishNonTerminal(
    input: {
      readonly code: string;
      readonly expectedVersion: number;
      readonly message: string;
      readonly occurredAt: string;
      readonly remediationStageId: StoryWorkflowStageId | null;
      readonly runId: string;
    },
    status: 'blocked',
    eventType: 'RunBlocked',
  ): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET status = ?, child_run_id = NULL, block_code = ?, block_message = ?,
            remediation_stage_id = ?, failure_code = NULL, failure_message = NULL,
            validation_repair_reason = NULL,
            updated_at = ?, version = version + 1
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          status,
          input.code,
          input.message,
          input.remediationStageId,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType,
        occurredAt: input.occurredAt,
        payload: { code: input.code, message: input.message },
        runId: input.runId,
        stageId: input.remediationStageId ?? row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  #finishTerminal(
    input: {
      readonly code: string;
      readonly expectedVersion: number;
      readonly message: string;
      readonly occurredAt: string;
      readonly runId: string;
    },
    status: 'cancelled' | 'failed',
    eventType: 'RunCancelled' | 'RunFailed',
  ): AutonomousStoryCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      if (row.status === status) return mapExecution(row);
      assertMutable(row);
      const failureCode = status === 'failed' ? input.code : null;
      const failureMessage = status === 'failed' ? input.message : null;
      const result = this.database
        .prepare(
          `UPDATE narrative_autonomous_story_creation_runs
          SET status = ?, child_run_id = NULL, block_code = NULL, block_message = NULL,
            remediation_stage_id = NULL, failure_code = ?, failure_message = ?,
            validation_repair_reason = NULL,
            completed_at = ?, updated_at = ?, version = version + 1
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          status,
          failureCode,
          failureMessage,
          input.occurredAt,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType,
        occurredAt: input.occurredAt,
        payload: { code: input.code, message: input.message },
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  #findByIdempotencyKey(idempotencyKey: string): AutonomousRunRow | undefined {
    return this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND idempotency_key = ?`)
      .get(this.projectId, idempotencyKey) as AutonomousRunRow | undefined;
  }

  #findActive(): AutonomousRunRow | undefined {
    return this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? AND status IN ('queued', 'running')
        ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(this.projectId) as AutonomousRunRow | undefined;
  }

  #findLatest(): AutonomousRunRow | undefined {
    return this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? ORDER BY updated_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId) as AutonomousRunRow | undefined;
  }

  #read(runId: string): AutonomousRunRow {
    const row = this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND run_id = ?`)
      .get(this.projectId, runId) as AutonomousRunRow | undefined;
    if (row === undefined) {
      throw new NarrativeError('NOT_FOUND', 'Autonomous story creation run was not found.');
    }
    return row;
  }

  #assertVersion(runId: string, expectedVersion: number): AutonomousRunRow {
    const row = this.#read(runId);
    if (row.version !== expectedVersion) {
      throw new NarrativeError('CONFLICT', 'Autonomous creation run version changed.');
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
      | 'StageStarted';
    readonly occurredAt: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly runId: string;
    readonly stageId: StoryWorkflowStageId | null;
  }): void {
    this.database
      .prepare(
        `INSERT INTO narrative_autonomous_story_creation_events (
          event_id, run_id, project_id, event_type, stage_id, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.runId,
        this.projectId,
        input.eventType,
        input.stageId,
        input.occurredAt,
        JSON.stringify(input.payload),
      );
  }
}

const RUN_SELECTION = `SELECT
  run_id AS runId, project_id AS projectId,
  COALESCE(
    (SELECT requested.target FROM narrative_autonomous_story_creation_targets AS requested
      WHERE requested.run_id = narrative_autonomous_story_creation_runs.run_id),
    target
  ) AS target,
  policy, authorization,
  instruction, provider_json AS providerJson, idempotency_key AS idempotencyKey,
  intent_hash AS intentHash, status, active_stage_id AS activeStageId,
  child_run_id AS childRunId, completed_stage_ids_json AS completedStageIdsJson,
  stage_attempt AS stageAttempt, resume_count AS resumeCount, version,
  block_code AS blockCode, block_message AS blockMessage,
  failure_code AS failureCode, failure_message AS failureMessage,
  remediation_stage_id AS remediationStageId, cancel_requested AS cancelRequested,
  validation_repair_cycle AS validationRepairCycle,
  validation_repair_reason AS validationRepairReason,
  created_at AS createdAt, updated_at AS updatedAt, completed_at AS completedAt
FROM narrative_autonomous_story_creation_runs`;

function mapExecution(row: AutonomousRunRow): AutonomousStoryCreationExecution {
  const completedStageIds = parseCompletedStageIds(row.completedStageIdsJson);
  return {
    cancelRequested: row.cancelRequested === 1,
    instruction: row.instruction,
    provider: storyAgentProviderSchema.parse(JSON.parse(row.providerJson)),
    validationRepairCycle: row.validationRepairCycle,
    validationRepairReason: row.validationRepairReason,
    run: autonomousStoryCreationRunSchema.parse({
      activeStageId: row.activeStageId,
      authorization: row.authorization,
      blocked:
        row.status === 'blocked' && row.blockCode !== null && row.blockMessage !== null
          ? {
              code: row.blockCode,
              message: row.blockMessage,
              remediationStageId: row.remediationStageId,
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
      progress: {
        completed: completedStageIds.length,
        total: storyStagesForTarget(row.target).length,
      },
      projectId: row.projectId,
      resumeCount: row.resumeCount,
      runId: row.runId,
      stageAttempt: row.stageAttempt,
      status: row.status,
      target: row.target,
      updatedAt: row.updatedAt,
      version: row.version,
    }),
  };
}

function parseCompletedStageIds(value: string): readonly StoryWorkflowStageId[] {
  return storyWorkflowStageIdSchema.array().max(8).parse(JSON.parse(value));
}

function storyStagesForTarget(
  target: AutonomousStoryCreationRun['target'],
): readonly StoryWorkflowStageId[] {
  return target === 'story_core' ? STORY_STAGES.slice(0, 2) : STORY_STAGES;
}

function assertMutable(row: AutonomousRunRow): void {
  if (isTerminal(row.status)) {
    throw new NarrativeError('CONFLICT', 'Autonomous creation run is already finished.');
  }
}

function isTerminal(status: AutonomousStoryCreationRun['status']): boolean {
  return status === 'cancelled' || status === 'completed' || status === 'failed';
}

function assertChanged(changes: number): void {
  if (changes !== 1) {
    throw new NarrativeError('CONFLICT', 'Autonomous creation run changed concurrently.');
  }
}

function sameStages(
  left: readonly StoryWorkflowStageId[],
  right: readonly StoryWorkflowStageId[],
): boolean {
  return left.length === right.length && left.every((stageId, index) => stageId === right[index]);
}
