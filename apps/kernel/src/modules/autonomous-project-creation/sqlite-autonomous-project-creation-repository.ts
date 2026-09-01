import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  autonomousProjectCreationRunSchema,
  storyAgentProviderSchema,
  type AutonomousProjectCreationChild,
  type AutonomousProjectCreationRun,
  type AutonomousProjectCreationStageId,
  type StoryAgentProvider,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../narrative/application/ports';
import { NarrativeError } from '../narrative/domain/narrative';

const MIGRATION_ID = '0058_project_autonomous_screenplay_target';
const SCREENPLAY_STAGES: readonly AutonomousProjectCreationStageId[] = ['story', 'screenplays'];
const STORYBOARD_STAGES: readonly AutonomousProjectCreationStageId[] = [
  'story',
  'screenplays',
  'storyboards',
];

export type AutonomousProjectCreationItemKind = 'episode' | 'scene';
export type AutonomousProjectCreationItemStatus = 'blocked' | 'completed' | 'pending' | 'running';

export interface AutonomousProjectCreationItem {
  readonly childRunId: string | null;
  readonly episodeContractId: string;
  readonly error: { readonly code: string; readonly message: string } | null;
  readonly itemId: string;
  readonly kind: AutonomousProjectCreationItemKind;
  readonly order: number;
  readonly status: AutonomousProjectCreationItemStatus;
  readonly structuredScriptVersionId: string | null;
}

export interface AutonomousProjectCreationExecution {
  readonly cancelRequested: boolean;
  readonly instruction: string;
  readonly items: readonly AutonomousProjectCreationItem[];
  readonly provider: StoryAgentProvider;
  readonly run: AutonomousProjectCreationRun;
}

interface RunRow {
  readonly activeStageId: AutonomousProjectCreationStageId | null;
  readonly authorization: 'user_scoped_auto_adopt';
  readonly blockCode: string | null;
  readonly blockEpisodeContractId: string | null;
  readonly blockMessage: string | null;
  readonly blockScriptSceneId: string | null;
  readonly blockStageId: AutonomousProjectCreationStageId | null;
  readonly cancelRequested: 0 | 1;
  readonly childEpisodeContractId: string | null;
  readonly childId: string | null;
  readonly childKind: AutonomousProjectCreationChild['kind'] | null;
  readonly childScriptSceneId: string | null;
  readonly childStructuredScriptVersionId: string | null;
  readonly completedAt: string | null;
  readonly completedEpisodeCount: number;
  readonly completedSceneCount: number;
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
  readonly resumeCount: number;
  readonly resumeIdempotencyKey: string | null;
  readonly runId: string;
  readonly status: AutonomousProjectCreationRun['status'];
  readonly target: AutonomousProjectCreationRun['target'];
  readonly totalEpisodeCount: number;
  readonly totalSceneCount: number;
  readonly updatedAt: string;
  readonly version: number;
}

interface ItemRow {
  readonly childRunId: string | null;
  readonly episodeContractId: string;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly itemId: string;
  readonly itemKind: AutonomousProjectCreationItemKind;
  readonly orderIndex: number;
  readonly status: AutonomousProjectCreationItemStatus;
  readonly structuredScriptVersionId: string | null;
}

const RUN_SELECTION = `SELECT
  active_stage_id AS activeStageId,
  authorization,
  block_code AS blockCode,
  block_episode_contract_id AS blockEpisodeContractId,
  block_message AS blockMessage,
  block_script_scene_id AS blockScriptSceneId,
  block_stage_id AS blockStageId,
  cancel_requested AS cancelRequested,
  child_episode_contract_id AS childEpisodeContractId,
  child_id AS childId,
  child_kind AS childKind,
  child_script_scene_id AS childScriptSceneId,
  child_structured_script_version_id AS childStructuredScriptVersionId,
  completed_at AS completedAt,
  completed_episode_count AS completedEpisodeCount,
  completed_scene_count AS completedSceneCount,
  completed_stage_ids_json AS completedStageIdsJson,
  created_at AS createdAt,
  failure_code AS failureCode,
  failure_message AS failureMessage,
  idempotency_key AS idempotencyKey,
  instruction,
  intent_hash AS intentHash,
  policy,
  project_id AS projectId,
  provider_json AS providerJson,
  resume_count AS resumeCount,
  resume_idempotency_key AS resumeIdempotencyKey,
  run_id AS runId,
  status,
  target,
  total_episode_count AS totalEpisodeCount,
  total_scene_count AS totalSceneCount,
  updated_at AS updatedAt,
  version
FROM project_autonomous_creation_runs`;

const ITEM_SELECTION = `SELECT
  child_run_id AS childRunId,
  episode_contract_id AS episodeContractId,
  error_code AS errorCode,
  error_message AS errorMessage,
  item_id AS itemId,
  item_kind AS itemKind,
  order_index AS orderIndex,
  status,
  structured_script_version_id AS structuredScriptVersionId
FROM project_autonomous_creation_items`;

export class SqliteAutonomousProjectCreationRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(
    scope: ProjectScope,
  ): Promise<SqliteAutonomousProjectCreationRepository> {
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
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Autonomous Project Creation storage is unavailable.',
      );
    }
    return new SqliteAutonomousProjectCreationRepository(database, scope.projectId);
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
    readonly target: AutonomousProjectCreationRun['target'];
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const replay = this.#findByIdempotencyKey(input.idempotencyKey);
      if (replay !== undefined) {
        if (replay.intentHash !== input.intentHash) {
          conflict('Autonomous project creation idempotency key was reused.');
        }
        return this.#mapExecution(replay);
      }
      if (this.#findActive() !== undefined) {
        conflict('An autonomous project creation run is already active for this project.');
      }
      this.database
        .prepare(
          `INSERT INTO project_autonomous_creation_runs (
            run_id, project_id, target, policy, authorization, instruction, provider_json,
            idempotency_key, intent_hash, status, active_stage_id,
            completed_stage_ids_json, created_at, updated_at
          ) VALUES (
            ?, ?, ?, 'auto_adopt_with_gates',
            'user_scoped_auto_adopt', ?, ?, ?, ?, 'queued', 'story', '[]', ?, ?
          )`,
        )
        .run(
          input.runId,
          this.projectId,
          input.target,
          input.instruction,
          JSON.stringify(input.provider),
          input.idempotencyKey,
          input.intentHash,
          input.createdAt,
          input.createdAt,
        );
      this.#recordEvent({
        eventType: 'RunCreated',
        occurredAt: input.createdAt,
        payload: { authorization: 'user_scoped_auto_adopt', target: input.target },
        runId: input.runId,
        stageId: 'story',
      });
      return this.getExecution(input.runId);
    })();
  }

  public getExecution(runId: string | null): AutonomousProjectCreationExecution {
    const row =
      runId === null
        ? this.#findLatest()
        : (this.database
            .prepare(`${RUN_SELECTION} WHERE project_id = ? AND run_id = ?`)
            .get(this.projectId, runId) as RunRow | undefined);
    if (row === undefined) {
      throw new NarrativeError('NOT_FOUND', 'Autonomous project creation run was not found.');
    }
    return this.#mapExecution(row);
  }

  public listActiveExecutions(): readonly AutonomousProjectCreationExecution[] {
    const rows = this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? AND status IN ('queued', 'running')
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
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      if (row.status !== 'queued' && row.status !== 'running') {
        conflict('Autonomous project creation run cannot start from its current status.');
      }
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET status = 'running', resume_count = resume_count + ?, version = version + 1,
            updated_at = ?, block_code = NULL, block_message = NULL, block_stage_id = NULL,
            block_episode_contract_id = NULL, block_script_scene_id = NULL,
            failure_code = NULL, failure_message = NULL
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.resumed ? 1 : 0,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: input.resumed ? 'RunResumed' : 'RunStarted',
        occurredAt: input.occurredAt,
        payload: { recovered: input.resumed },
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public resume(input: {
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly provider?: StoryAgentProvider;
    readonly runId: string;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#requireRow(input.runId);
      if (row.resumeIdempotencyKey === input.idempotencyKey) return this.#mapExecution(row);
      if (row.status !== 'blocked') {
        conflict('Only a blocked autonomous project creation run can be resumed.');
      }
      this.database
        .prepare(
          `UPDATE project_autonomous_creation_items
          SET status = 'pending', child_run_id = NULL, error_code = NULL, error_message = NULL,
            updated_at = ?
          WHERE run_id = ? AND status = 'blocked'`,
        )
        .run(input.occurredAt, input.runId);
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET status = 'queued', child_kind = NULL, child_id = NULL,
            child_episode_contract_id = NULL, child_script_scene_id = NULL,
            child_structured_script_version_id = NULL, block_code = NULL,
            block_message = NULL, block_stage_id = NULL, block_episode_contract_id = NULL,
            block_script_scene_id = NULL, resume_idempotency_key = ?,
            provider_json = COALESCE(?, provider_json),
            resume_count = resume_count + 1, version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.idempotencyKey,
          input.provider === undefined ? null : JSON.stringify(input.provider),
          input.occurredAt,
          this.projectId,
          input.runId,
          row.version,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'RunResumed',
        occurredAt: input.occurredAt,
        payload: {
          cause: 'user_retry_after_remediation',
          providerOverride:
            input.provider === undefined
              ? null
              : { modelId: input.provider.modelId, providerId: input.provider.providerId },
        },
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public freezeEpisodeManifest(input: {
    readonly episodes: readonly {
      readonly episodeContractId: string;
      readonly order: number;
      readonly structuredScriptVersionId: string | null;
    }[];
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousProjectCreationExecution {
    return this.#freezeManifest({ ...input, kind: 'episode' });
  }

  public freezeSceneManifest(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scenes: readonly {
      readonly episodeContractId: string;
      readonly order: number;
      readonly scriptSceneId: string;
      readonly structuredScriptVersionId: string;
    }[];
  }): AutonomousProjectCreationExecution {
    return this.#freezeManifest({ ...input, kind: 'scene' });
  }

  public attachChild(input: {
    readonly child: AutonomousProjectCreationChild;
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly stageId: AutonomousProjectCreationStageId;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertRunningStage(row, input.stageId);
      if (row.childKind !== null) conflict('Autonomous project creation already has active work.');
      const child = childColumns(input.child);
      if (input.child.kind === 'scene') {
        const itemResult = this.database
          .prepare(
            `UPDATE project_autonomous_creation_items
            SET status = 'running', child_run_id = ?, error_code = NULL, error_message = NULL,
              updated_at = ?
            WHERE run_id = ? AND item_kind = 'scene' AND item_id = ?
              AND status IN ('pending', 'running')`,
          )
          .run(input.child.runId, input.occurredAt, input.runId, input.child.scriptSceneId);
        assertChanged(itemResult.changes);
      }
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET child_kind = ?, child_id = ?, child_episode_contract_id = ?,
            child_script_scene_id = ?, child_structured_script_version_id = ?,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          child.kind,
          child.id,
          child.episodeContractId,
          child.scriptSceneId,
          child.structuredScriptVersionId,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'ChildAttached',
        itemId: input.child.kind === 'scene' ? input.child.scriptSceneId : null,
        itemKind: input.child.kind === 'scene' ? 'scene' : null,
        occurredAt: input.occurredAt,
        payload: input.child,
        runId: input.runId,
        stageId: input.stageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public rewindForStoryRepair(input: {
    readonly childRunId: string;
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly reason: string;
    readonly runId: string;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertRunningStage(row, 'screenplays');
      this.database
        .prepare('DELETE FROM project_autonomous_creation_items WHERE run_id = ?')
        .run(input.runId);
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET active_stage_id = 'story', completed_stage_ids_json = '[]',
            child_kind = 'story', child_id = ?, child_episode_contract_id = NULL,
            child_script_scene_id = NULL, child_structured_script_version_id = NULL,
            total_episode_count = 0, completed_episode_count = 0,
            total_scene_count = 0, completed_scene_count = 0,
            block_code = NULL, block_message = NULL, block_stage_id = NULL,
            block_episode_contract_id = NULL, block_script_scene_id = NULL,
            failure_code = NULL, failure_message = NULL,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.childRunId,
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
          cause: 'downstream_story_repair',
          childRunId: input.childRunId,
          reason: input.reason,
        },
        runId: input.runId,
        stageId: 'story',
      });
      return this.getExecution(input.runId);
    })();
  }

  public clearChild(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      if (row.childKind === null) return this.#mapExecution(row);
      if (row.childKind === 'scene' && row.childScriptSceneId !== null) {
        this.database
          .prepare(
            `UPDATE project_autonomous_creation_items
            SET status = 'pending', child_run_id = NULL, updated_at = ?
            WHERE run_id = ? AND item_kind = 'scene' AND item_id = ? AND status = 'running'`,
          )
          .run(input.occurredAt, input.runId, row.childScriptSceneId);
      }
      this.#clearChildColumns(input.runId, input.expectedVersion, input.occurredAt);
      return this.getExecution(input.runId);
    })();
  }

  public completeItem(input: {
    readonly expectedVersion: number;
    readonly itemId: string;
    readonly kind: AutonomousProjectCreationItemKind;
    readonly occurredAt: string;
    readonly runId: string;
    readonly structuredScriptVersionId: string;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      const item = this.#requireItem(input.runId, input.kind, input.itemId);
      if (item.status === 'completed') return this.#mapExecution(row);
      const itemResult = this.database
        .prepare(
          `UPDATE project_autonomous_creation_items
          SET status = 'completed', child_run_id = NULL, structured_script_version_id = ?,
            error_code = NULL, error_message = NULL, updated_at = ?
          WHERE run_id = ? AND item_kind = ? AND item_id = ?`,
        )
        .run(
          input.structuredScriptVersionId,
          input.occurredAt,
          input.runId,
          input.kind,
          input.itemId,
        );
      assertChanged(itemResult.changes);
      const clearActiveScene =
        row.childKind === 'scene' &&
        input.kind === 'scene' &&
        row.childScriptSceneId === input.itemId;
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET completed_episode_count = (
              SELECT COUNT(*) FROM project_autonomous_creation_items
              WHERE run_id = ? AND item_kind = 'episode' AND status = 'completed'
            ),
            completed_scene_count = (
              SELECT COUNT(*) FROM project_autonomous_creation_items
              WHERE run_id = ? AND item_kind = 'scene' AND status = 'completed'
            ),
            child_kind = CASE WHEN ? = 1 THEN NULL ELSE child_kind END,
            child_id = CASE WHEN ? = 1 THEN NULL ELSE child_id END,
            child_episode_contract_id = CASE WHEN ? = 1 THEN NULL ELSE child_episode_contract_id END,
            child_script_scene_id = CASE WHEN ? = 1 THEN NULL ELSE child_script_scene_id END,
            child_structured_script_version_id = CASE WHEN ? = 1 THEN NULL
              ELSE child_structured_script_version_id END,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.runId,
          input.runId,
          clearActiveScene ? 1 : 0,
          clearActiveScene ? 1 : 0,
          clearActiveScene ? 1 : 0,
          clearActiveScene ? 1 : 0,
          clearActiveScene ? 1 : 0,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'ItemCompleted',
        itemId: input.itemId,
        itemKind: input.kind,
        occurredAt: input.occurredAt,
        payload: { structuredScriptVersionId: input.structuredScriptVersionId },
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public completeStage(input: {
    readonly expectedVersion: number;
    readonly occurredAt: string;
    readonly runId: string;
    readonly stageId: AutonomousProjectCreationStageId;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertRunningStage(row, input.stageId);
      const completed = parseStageIds(row.completedStageIdsJson);
      const stages = stagesForTarget(row.target);
      if (stages[completed.length] !== input.stageId) conflict('Project creation stage changed.');
      if (
        input.stageId === 'screenplays' &&
        (row.totalEpisodeCount === 0 || row.completedEpisodeCount !== row.totalEpisodeCount)
      ) {
        conflict('Every planned episode must have a formal screenplay before advancing.');
      }
      if (
        input.stageId === 'storyboards' &&
        (row.totalSceneCount === 0 || row.completedSceneCount !== row.totalSceneCount)
      ) {
        conflict('Every script scene must have a formal storyboard before completion.');
      }
      const nextCompleted = [...completed, input.stageId];
      const nextStage = stages[nextCompleted.length] ?? null;
      const completedAt = nextStage === null ? input.occurredAt : null;
      const status = nextStage === null ? 'completed' : 'running';
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET status = ?, active_stage_id = ?, completed_stage_ids_json = ?,
            child_kind = NULL, child_id = NULL, child_episode_contract_id = NULL,
            child_script_scene_id = NULL, child_structured_script_version_id = NULL,
            version = version + 1, updated_at = ?, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          status,
          nextStage,
          JSON.stringify(nextCompleted),
          input.occurredAt,
          completedAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'StageCompleted',
        occurredAt: input.occurredAt,
        payload: { completedStageCount: nextCompleted.length },
        runId: input.runId,
        stageId: input.stageId,
      });
      if (nextStage === null) {
        this.#recordEvent({
          eventType: 'RunCompleted',
          occurredAt: input.occurredAt,
          payload: {
            episodeCount: row.totalEpisodeCount,
            sceneCount: row.totalSceneCount,
          },
          runId: input.runId,
          stageId: null,
        });
      } else {
        this.#recordEvent({
          eventType: 'StageStarted',
          occurredAt: input.occurredAt,
          payload: {},
          runId: input.runId,
          stageId: nextStage,
        });
      }
      return this.getExecution(input.runId);
    })();
  }

  public block(input: {
    readonly code: string;
    readonly episodeContractId: string | null;
    readonly expectedVersion: number;
    readonly message: string;
    readonly occurredAt: string;
    readonly runId: string;
    readonly scriptSceneId: string | null;
    readonly stageId: AutonomousProjectCreationStageId;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertRunningStage(row, input.stageId);
      if (input.scriptSceneId !== null) {
        this.database
          .prepare(
            `UPDATE project_autonomous_creation_items
            SET status = 'blocked', child_run_id = NULL, error_code = ?, error_message = ?,
              updated_at = ?
            WHERE run_id = ? AND item_kind = 'scene' AND item_id = ?`,
          )
          .run(input.code, input.message, input.occurredAt, input.runId, input.scriptSceneId);
      } else if (input.episodeContractId !== null) {
        this.database
          .prepare(
            `UPDATE project_autonomous_creation_items
            SET status = 'blocked', child_run_id = NULL, error_code = ?, error_message = ?,
              updated_at = ?
            WHERE run_id = ? AND item_kind = 'episode' AND item_id = ?`,
          )
          .run(input.code, input.message, input.occurredAt, input.runId, input.episodeContractId);
      }
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET status = 'blocked', child_kind = NULL, child_id = NULL,
            child_episode_contract_id = NULL, child_script_scene_id = NULL,
            child_structured_script_version_id = NULL, block_code = ?, block_message = ?,
            block_stage_id = ?, block_episode_contract_id = ?, block_script_scene_id = ?,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          input.code,
          input.message,
          input.stageId,
          input.episodeContractId,
          input.scriptSceneId,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'RunBlocked',
        itemId: input.scriptSceneId ?? input.episodeContractId,
        itemKind:
          input.scriptSceneId !== null
            ? 'scene'
            : input.episodeContractId !== null
              ? 'episode'
              : null,
        occurredAt: input.occurredAt,
        payload: { code: input.code, message: input.message },
        runId: input.runId,
        stageId: input.stageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  public requestCancel(input: {
    readonly idempotencyKey: string;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#requireRow(input.runId);
      if (row.cancelRequested === 1) {
        if (
          row.status === 'cancelled' ||
          this.#cancelIdempotencyKey(input.runId) === input.idempotencyKey
        ) {
          return this.#mapExecution(row);
        }
        conflict('Autonomous project creation cancellation is already requested.');
      }
      assertMutable(row);
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET cancel_requested = 1, cancel_idempotency_key = ?, version = version + 1,
            updated_at = ? WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(input.idempotencyKey, input.occurredAt, this.projectId, input.runId, row.version);
      assertChanged(result.changes);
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
  }): AutonomousProjectCreationExecution {
    return this.#finish(input, 'cancelled', 'RunCancelled', null);
  }

  public fail(input: {
    readonly code: string;
    readonly expectedVersion: number;
    readonly message: string;
    readonly occurredAt: string;
    readonly runId: string;
  }): AutonomousProjectCreationExecution {
    return this.#finish(input, 'failed', 'RunFailed', {
      code: input.code,
      message: input.message,
    });
  }

  #freezeManifest(
    input:
      | {
          readonly episodes: readonly {
            readonly episodeContractId: string;
            readonly order: number;
            readonly structuredScriptVersionId: string | null;
          }[];
          readonly expectedVersion: number;
          readonly kind: 'episode';
          readonly occurredAt: string;
          readonly runId: string;
        }
      | {
          readonly expectedVersion: number;
          readonly kind: 'scene';
          readonly occurredAt: string;
          readonly runId: string;
          readonly scenes: readonly {
            readonly episodeContractId: string;
            readonly order: number;
            readonly scriptSceneId: string;
            readonly structuredScriptVersionId: string;
          }[];
        },
  ): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      const values =
        input.kind === 'episode'
          ? input.episodes.map((episode) => ({
              episodeContractId: episode.episodeContractId,
              itemId: episode.episodeContractId,
              order: episode.order,
              status: episode.structuredScriptVersionId === null ? 'pending' : 'completed',
              structuredScriptVersionId: episode.structuredScriptVersionId,
            }))
          : input.scenes.map((scene) => ({
              episodeContractId: scene.episodeContractId,
              itemId: scene.scriptSceneId,
              order: scene.order,
              status: 'pending' as const,
              structuredScriptVersionId: scene.structuredScriptVersionId,
            }));
      if (values.length === 0) conflict('Autonomous project manifest cannot be empty.');
      const existing = this.#items(input.runId, input.kind);
      if (existing.length > 0) {
        const same =
          existing.length === values.length &&
          existing.every((item, index) => {
            const value = values[index];
            return (
              value !== undefined &&
              item.itemId === value.itemId &&
              item.episodeContractId === value.episodeContractId &&
              item.order === value.order &&
              item.structuredScriptVersionId === value.structuredScriptVersionId
            );
          });
        if (!same) conflict('Autonomous project manifest is already frozen with other inputs.');
        return this.#mapExecution(row);
      }
      const insert = this.database.prepare(
        `INSERT INTO project_autonomous_creation_items (
          run_id, project_id, item_kind, item_id, episode_contract_id, order_index,
          structured_script_version_id, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const value of values) {
        insert.run(
          input.runId,
          this.projectId,
          input.kind,
          value.itemId,
          value.episodeContractId,
          value.order,
          value.structuredScriptVersionId,
          value.status,
          input.occurredAt,
          input.occurredAt,
        );
      }
      const completed = values.filter((value) => value.status === 'completed').length;
      const progressColumn = input.kind === 'episode' ? 'episode' : 'scene';
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET total_${progressColumn}_count = ?, completed_${progressColumn}_count = ?,
            version = version + 1, updated_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          values.length,
          completed,
          input.occurredAt,
          this.projectId,
          input.runId,
          input.expectedVersion,
        );
      assertChanged(result.changes);
      this.#recordEvent({
        eventType: 'ManifestFrozen',
        occurredAt: input.occurredAt,
        payload: { count: values.length, kind: input.kind },
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  #finish(
    input: {
      readonly expectedVersion: number;
      readonly occurredAt: string;
      readonly runId: string;
    },
    status: 'cancelled' | 'failed',
    eventType: 'RunCancelled' | 'RunFailed',
    failure: { readonly code: string; readonly message: string } | null,
  ): AutonomousProjectCreationExecution {
    return this.database.transaction(() => {
      const row = this.#assertVersion(input.runId, input.expectedVersion);
      assertMutable(row);
      if (status === 'cancelled' && row.cancelRequested !== 1) {
        conflict('Autonomous project creation cancellation was not requested.');
      }
      this.database
        .prepare(
          `UPDATE project_autonomous_creation_items
          SET status = 'pending', child_run_id = NULL, updated_at = ?
          WHERE run_id = ? AND status = 'running'`,
        )
        .run(input.occurredAt, input.runId);
      const result = this.database
        .prepare(
          `UPDATE project_autonomous_creation_runs
          SET status = ?, active_stage_id = NULL, child_kind = NULL, child_id = NULL,
            child_episode_contract_id = NULL, child_script_scene_id = NULL,
            child_structured_script_version_id = NULL, block_code = NULL,
            block_message = NULL, block_stage_id = NULL, block_episode_contract_id = NULL,
            block_script_scene_id = NULL, failure_code = ?, failure_message = ?,
            version = version + 1, updated_at = ?, completed_at = ?
          WHERE project_id = ? AND run_id = ? AND version = ?`,
        )
        .run(
          status,
          failure?.code ?? null,
          failure?.message ?? null,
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
        payload: failure ?? {},
        runId: input.runId,
        stageId: row.activeStageId,
      });
      return this.getExecution(input.runId);
    })();
  }

  #clearChildColumns(runId: string, expectedVersion: number, occurredAt: string): void {
    const result = this.database
      .prepare(
        `UPDATE project_autonomous_creation_runs
        SET child_kind = NULL, child_id = NULL, child_episode_contract_id = NULL,
          child_script_scene_id = NULL, child_structured_script_version_id = NULL,
          version = version + 1, updated_at = ?
        WHERE project_id = ? AND run_id = ? AND version = ?`,
      )
      .run(occurredAt, this.projectId, runId, expectedVersion);
    assertChanged(result.changes);
  }

  #assertVersion(runId: string, expectedVersion: number): RunRow {
    const row = this.#requireRow(runId);
    if (row.version !== expectedVersion) conflict('Autonomous project creation version changed.');
    return row;
  }

  #requireRow(runId: string): RunRow {
    const row = this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND run_id = ?`)
      .get(this.projectId, runId) as RunRow | undefined;
    if (row === undefined) {
      throw new NarrativeError('NOT_FOUND', 'Autonomous project creation run was not found.');
    }
    return row;
  }

  #requireItem(
    runId: string,
    kind: AutonomousProjectCreationItemKind,
    itemId: string,
  ): AutonomousProjectCreationItem {
    const row = this.database
      .prepare(`${ITEM_SELECTION} WHERE run_id = ? AND item_kind = ? AND item_id = ?`)
      .get(runId, kind, itemId) as ItemRow | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Project creation item was not found.');
    return mapItem(row);
  }

  #items(
    runId: string,
    kind?: AutonomousProjectCreationItemKind,
  ): readonly AutonomousProjectCreationItem[] {
    const rows = (
      kind === undefined
        ? this.database
            .prepare(`${ITEM_SELECTION} WHERE run_id = ? ORDER BY item_kind, order_index`)
            .all(runId)
        : this.database
            .prepare(`${ITEM_SELECTION} WHERE run_id = ? AND item_kind = ? ORDER BY order_index`)
            .all(runId, kind)
    ) as readonly ItemRow[];
    return rows.map(mapItem);
  }

  #findByIdempotencyKey(idempotencyKey: string): RunRow | undefined {
    return this.database
      .prepare(`${RUN_SELECTION} WHERE project_id = ? AND idempotency_key = ?`)
      .get(this.projectId, idempotencyKey) as RunRow | undefined;
  }

  #findActive(): RunRow | undefined {
    return this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? AND status IN ('queued', 'running', 'blocked')
        ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(this.projectId) as RunRow | undefined;
  }

  #findLatest(): RunRow | undefined {
    return this.database
      .prepare(
        `${RUN_SELECTION} WHERE project_id = ? ORDER BY updated_at DESC, run_id DESC LIMIT 1`,
      )
      .get(this.projectId) as RunRow | undefined;
  }

  #cancelIdempotencyKey(runId: string): string | null {
    const value = this.database
      .prepare(
        'SELECT cancel_idempotency_key AS value FROM project_autonomous_creation_runs WHERE run_id = ?',
      )
      .get(runId) as { readonly value: string | null } | undefined;
    return value?.value ?? null;
  }

  #mapExecution(row: RunRow): AutonomousProjectCreationExecution {
    return {
      cancelRequested: row.cancelRequested === 1,
      instruction: row.instruction,
      items: this.#items(row.runId),
      provider: storyAgentProviderSchema.parse(JSON.parse(row.providerJson)),
      run: mapRun(row),
    };
  }

  #recordEvent(input: {
    readonly eventType:
      | 'CancelRequested'
      | 'ChildAttached'
      | 'ItemCompleted'
      | 'ManifestFrozen'
      | 'RunBlocked'
      | 'RunCancelled'
      | 'RunCompleted'
      | 'RunCreated'
      | 'RunFailed'
      | 'RunResumed'
      | 'RunStarted'
      | 'StageCompleted'
      | 'StageStarted';
    readonly itemId?: string | null;
    readonly itemKind?: AutonomousProjectCreationItemKind | null;
    readonly occurredAt: string;
    readonly payload: unknown;
    readonly runId: string;
    readonly stageId: AutonomousProjectCreationStageId | null;
  }): void {
    this.database
      .prepare(
        `INSERT INTO project_autonomous_creation_events (
          event_id, run_id, project_id, event_type, stage_id, item_kind, item_id,
          occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.runId,
        this.projectId,
        input.eventType,
        input.stageId,
        input.itemKind ?? null,
        input.itemId ?? null,
        input.occurredAt,
        JSON.stringify(input.payload),
      );
  }
}

function mapRun(row: RunRow): AutonomousProjectCreationRun {
  return autonomousProjectCreationRunSchema.parse({
    activeChild: mapChild(row),
    activeStageId: row.activeStageId,
    authorization: row.authorization,
    blocked:
      row.blockCode === null || row.blockMessage === null || row.blockStageId === null
        ? null
        : {
            code: row.blockCode,
            episodeContractId: row.blockEpisodeContractId,
            message: row.blockMessage,
            scriptSceneId: row.blockScriptSceneId,
            stageId: row.blockStageId,
          },
    completedAt: row.completedAt,
    completedStageIds: parseStageIds(row.completedStageIdsJson),
    createdAt: row.createdAt,
    failure:
      row.failureCode === null || row.failureMessage === null
        ? null
        : { code: row.failureCode, message: row.failureMessage },
    policy: row.policy,
    progress: {
      episodes: { completed: row.completedEpisodeCount, total: row.totalEpisodeCount },
      scenes: { completed: row.completedSceneCount, total: row.totalSceneCount },
      stages: {
        completed: parseStageIds(row.completedStageIdsJson).length,
        total: stagesForTarget(row.target).length,
      },
    },
    projectId: row.projectId,
    resumeCount: row.resumeCount,
    runId: row.runId,
    status: row.status,
    target: row.target,
    updatedAt: row.updatedAt,
    version: row.version,
  });
}

function mapChild(row: RunRow): AutonomousProjectCreationChild | null {
  if (row.childKind === null || row.childId === null) return null;
  if (row.childKind === 'story') return { kind: 'story', runId: row.childId };
  if (row.childKind === 'screenplay_batch') {
    return { batchId: row.childId, kind: 'screenplay_batch' };
  }
  if (
    row.childEpisodeContractId === null ||
    row.childScriptSceneId === null ||
    row.childStructuredScriptVersionId === null
  ) {
    throw new NarrativeError('INTERNAL_ERROR', 'Autonomous project scene child is incomplete.');
  }
  return {
    episodeContractId: row.childEpisodeContractId,
    kind: 'scene',
    runId: row.childId,
    scriptSceneId: row.childScriptSceneId,
    structuredScriptVersionId: row.childStructuredScriptVersionId,
  };
}

function childColumns(child: AutonomousProjectCreationChild): {
  readonly episodeContractId: string | null;
  readonly id: string;
  readonly kind: AutonomousProjectCreationChild['kind'];
  readonly scriptSceneId: string | null;
  readonly structuredScriptVersionId: string | null;
} {
  if (child.kind === 'story') {
    return {
      episodeContractId: null,
      id: child.runId,
      kind: child.kind,
      scriptSceneId: null,
      structuredScriptVersionId: null,
    };
  }
  if (child.kind === 'screenplay_batch') {
    return {
      episodeContractId: null,
      id: child.batchId,
      kind: child.kind,
      scriptSceneId: null,
      structuredScriptVersionId: null,
    };
  }
  return {
    episodeContractId: child.episodeContractId,
    id: child.runId,
    kind: child.kind,
    scriptSceneId: child.scriptSceneId,
    structuredScriptVersionId: child.structuredScriptVersionId,
  };
}

function mapItem(row: ItemRow): AutonomousProjectCreationItem {
  return {
    childRunId: row.childRunId,
    episodeContractId: row.episodeContractId,
    error:
      row.errorCode === null || row.errorMessage === null
        ? null
        : { code: row.errorCode, message: row.errorMessage },
    itemId: row.itemId,
    kind: row.itemKind,
    order: row.orderIndex,
    status: row.status,
    structuredScriptVersionId: row.structuredScriptVersionId,
  };
}

function parseStageIds(value: string): readonly AutonomousProjectCreationStageId[] {
  const parsed = JSON.parse(value) as unknown;
  if (!Array.isArray(parsed)) {
    throw new NarrativeError('INTERNAL_ERROR', 'Project creation stage progress is invalid.');
  }
  return parsed as readonly AutonomousProjectCreationStageId[];
}

function stagesForTarget(
  target: AutonomousProjectCreationRun['target'],
): readonly AutonomousProjectCreationStageId[] {
  return target === 'formal_screenplays' ? SCREENPLAY_STAGES : STORYBOARD_STAGES;
}

function assertMutable(row: RunRow): void {
  if (row.status === 'cancelled' || row.status === 'completed' || row.status === 'failed') {
    conflict('Autonomous project creation run is already terminal.');
  }
}

function assertRunningStage(row: RunRow, stageId: AutonomousProjectCreationStageId): void {
  assertMutable(row);
  if (row.status !== 'running' || row.activeStageId !== stageId) {
    conflict('Autonomous project creation stage changed.');
  }
}

function assertChanged(changes: number | bigint): void {
  if (Number(changes) !== 1) conflict('Autonomous project creation changed concurrently.');
}

function conflict(message: string): never {
  throw new NarrativeError('CONFLICT', message);
}
