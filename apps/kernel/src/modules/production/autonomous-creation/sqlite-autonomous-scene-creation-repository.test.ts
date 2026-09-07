import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { DeliveryClassificationSelection } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../workspace-project';
import { migrateProjectDatabase } from '../../workspace-project/infrastructure/migrations';
import { SqliteAutonomousSceneCreationRepository } from './sqlite-autonomous-scene-creation-repository';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 75 },
};
const provider = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  modelId: 'qwen3',
  providerId: 'loopback_openai' as const,
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('SqliteAutonomousSceneCreationRepository', () => {
  it('upgrades a saved pre-scope task without changing its content or identity', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    const saved = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '继续原有文字制作。',
      intentHash: 'e'.repeat(64),
      provider,
      runId: randomUUID(),
      scriptSceneId: randomUUID(),
    });
    await repository.close();
    const db = new Database(fixture.databasePath);
    db.exec(
      "ALTER TABLE production_autonomous_scene_creation_runs DROP COLUMN directing_scope; DELETE FROM schema_migrations WHERE migration_id = '0075_project_directing_revision_scope';",
    );
    const before = db.prepare('SELECT * FROM production_autonomous_scene_creation_runs').get();
    migrateProjectDatabase(db);
    migrateProjectDatabase(db);
    expect(db.prepare('SELECT * FROM production_autonomous_scene_creation_runs').get()).toEqual({
      ...before!,
      directing_scope: 'auto',
    });
    db.close();
    const reopened = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    expect(reopened.getExecutionByRunId(saved.run.runId)).toEqual(saved);
    await reopened.close();
    await fixture.projects.close();
  });

  it('rejects a checkpoint if another connection commits after the freshness observation', async () => {
    const fixture = await createFixture();
    const sceneId = randomUUID();
    const writer = new Database(fixture.databasePath);
    seedReadyDirecting(writer, fixture.scope.projectId, sceneId);
    seedReadyShotSequence(writer, fixture.scope.projectId, sceneId);
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    try {
      const observed = repository.dataVersion();
      const input = {
        expectedDataVersion: observed,
        createdAt: timestamp(0),
        idempotencyKey: randomUUID(),
        instruction: '保留有效成果并继续。',
        intentHash: 'd'.repeat(64),
        provider,
        runId: randomUUID(),
        scriptSceneId: sceneId,
      };
      writer
        .prepare(
          'UPDATE production_shot_sequence_versions SET content_hash = ? WHERE script_scene_id = ?',
        )
        .run('c'.repeat(64), sceneId);
      expect(() => repository.startOrReplay(input)).toThrowError(
        expect.objectContaining({ code: 'CONFLICT', retryable: true }),
      );
      expect(
        writer
          .prepare('SELECT COUNT(*) AS count FROM production_autonomous_scene_creation_runs')
          .get(),
      ).toEqual({ count: 0 });
      expect(repository.dataVersion()).not.toBe(observed);
      const refreshed = repository.startOrReplay({
        ...input,
        expectedDataVersion: repository.dataVersion(),
        restartFromStageId: 'shots',
      });
      expect(refreshed.run).toMatchObject({
        activeStageId: 'shots',
        completedStageIds: ['directing'],
        status: 'queued',
      });
      // An idempotent replay remains the original result, never a second task.
      expect(repository.startOrReplay(input)).toEqual(refreshed);
    } finally {
      writer.close();
      await repository.close();
      await fixture.projects.close();
    }
  });

  it('persists an idempotent, ordered and recoverable scene production run', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    const runId = randomUUID();
    const sceneId = randomUUID();
    const idempotencyKey = randomUUID();
    const seed = {
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(0),
      idempotencyKey,
      instruction: '自动完成当前场的导演、镜头与完整分镜板。',
      directingScope: 'staging_descriptions' as const,
      intentHash: 'a'.repeat(64),
      provider,
      runId,
      scriptSceneId: sceneId,
    };
    const created = repository.startOrReplay(seed);
    expect(repository.startOrReplay(seed)).toEqual(created);
    expect(created.directingScope).toBe('staging_descriptions');
    expect(() => repository.startOrReplay({ ...seed, intentHash: 'b'.repeat(64) })).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    expect(() =>
      repository.startOrReplay({
        ...seed,
        expectedDataVersion: repository.dataVersion(),
        idempotencyKey: randomUUID(),
        intentHash: 'c'.repeat(64),
        runId: randomUUID(),
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));

    let execution = repository.markRunning({
      expectedVersion: created.run.version,
      occurredAt: timestamp(1),
      resumed: false,
      runId,
      scriptSceneId: sceneId,
    });
    const staleVersion = execution.run.version;
    execution = repository.attachChildRun({
      childRunId: randomUUID(),
      expectedVersion: execution.run.version,
      occurredAt: timestamp(2),
      runId,
      scriptSceneId: sceneId,
      stageId: 'directing',
    });
    expect(() =>
      repository.attachChildRun({
        childRunId: randomUUID(),
        expectedVersion: staleVersion,
        occurredAt: timestamp(2),
        runId,
        scriptSceneId: sceneId,
        stageId: 'directing',
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    execution = repository.retryStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(3),
      reason: '第一轮候选已失效。',
      runId,
      scriptSceneId: sceneId,
    });
    const reopened = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    expect(reopened.getExecutionByRunId(runId).directingScope).toBe('staging_descriptions');
    expect(reopened.getRetryFeedback({ runId, stageId: 'directing', stageAttempt: 1 })).toBe(
      '第一轮候选已失效。',
    );
    expect(reopened.getRetryFeedback({ runId, stageId: 'shots', stageAttempt: 1 })).toBeNull();
    expect(reopened.getRetryFeedback({ runId, stageId: 'directing', stageAttempt: 2 })).toBeNull();
    await reopened.close();
    execution = repository.attachChildRun({
      childRunId: randomUUID(),
      expectedVersion: execution.run.version,
      occurredAt: timestamp(4),
      runId,
      scriptSceneId: sceneId,
      stageId: 'directing',
    });
    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(5),
      runId,
      scriptSceneId: sceneId,
      stageId: 'directing',
    });
    expect(execution.run).toMatchObject({
      activeStageId: 'shots',
      completedStageIds: ['directing'],
      stageAttempt: 0,
    });
    for (const [index, stageId] of ['shots', 'storyboard_panels'].entries()) {
      execution = repository.attachChildRun({
        childRunId: randomUUID(),
        expectedVersion: execution.run.version,
        occurredAt: timestamp(6 + index * 2),
        runId,
        scriptSceneId: sceneId,
        stageId: stageId as 'shots' | 'storyboard_panels',
      });
      execution = repository.completeStage({
        expectedVersion: execution.run.version,
        occurredAt: timestamp(7 + index * 2),
        runId,
        scriptSceneId: sceneId,
        stageId: stageId as 'shots' | 'storyboard_panels',
      });
    }
    expect(execution.run).toMatchObject({
      activeStageId: null,
      completedStageIds: ['directing', 'shots', 'storyboard_panels'],
      progress: { completed: 3, total: 3 },
      status: 'completed',
    });
    expect(repository.getExecution(null, sceneId)).toEqual(execution);
    await repository.close();

    const database = new Database(fixture.databasePath);
    try {
      expect(count(database, 'production_autonomous_scene_creation_runs')).toBe(1);
      expect(count(database, 'production_autonomous_scene_creation_events')).toBe(11);
      expect(database.pragma('foreign_key_check')).toEqual([]);
      expect(() =>
        database
          .prepare(
            `UPDATE production_autonomous_scene_creation_runs
            SET completed_stage_ids_json = '["shots"]' WHERE run_id = ?`,
          )
          .run(runId),
      ).toThrow(/constraint/iu);
      expect(() =>
        database
          .prepare(
            `UPDATE production_autonomous_scene_creation_runs
            SET child_run_id = ? WHERE run_id = ?`,
          )
          .run(randomUUID(), runId),
      ).toThrow(/constraint/iu);
    } finally {
      database.close();
    }
    await fixture.projects.close();
  });

  it('persists cancellation and blocks later mutation', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    const sceneId = randomUUID();
    let execution = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '自动制作当前场。',
      intentHash: 'd'.repeat(64),
      provider,
      runId: randomUUID(),
      scriptSceneId: sceneId,
    });
    execution = repository.requestCancel({
      idempotencyKey: randomUUID(),
      occurredAt: timestamp(1),
      runId: execution.run.runId,
      scriptSceneId: sceneId,
    });
    expect(execution.cancelRequested).toBe(true);
    execution = repository.cancel({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(2),
      runId: execution.run.runId,
      scriptSceneId: sceneId,
    });
    expect(execution.run.status).toBe('cancelled');
    expect(() =>
      repository.markRunning({
        expectedVersion: execution.run.version,
        occurredAt: timestamp(3),
        resumed: true,
        runId: execution.run.runId,
        scriptSceneId: sceneId,
      }),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    await repository.close();
    await fixture.projects.close();
  });

  it('allows a release-only storyboard checkpoint to complete without another model child', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    const sceneId = randomUUID();
    const runId = randomUUID();
    let execution = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '复用正式分镜板并完成连续性发布。',
      intentHash: 'd'.repeat(64),
      provider,
      runId,
      scriptSceneId: sceneId,
    });
    execution = repository.markRunning({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(1),
      resumed: false,
      runId,
      scriptSceneId: sceneId,
    });
    for (const [index, stageId] of ['directing', 'shots'].entries()) {
      execution = repository.attachChildRun({
        childRunId: randomUUID(),
        expectedVersion: execution.run.version,
        occurredAt: timestamp(2 + index * 2),
        runId,
        scriptSceneId: sceneId,
        stageId: stageId as 'directing' | 'shots',
      });
      execution = repository.completeStage({
        expectedVersion: execution.run.version,
        occurredAt: timestamp(3 + index * 2),
        runId,
        scriptSceneId: sceneId,
        stageId: stageId as 'directing' | 'shots',
      });
    }

    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(6),
      runId,
      scriptSceneId: sceneId,
      stageId: 'storyboard_panels',
    });

    expect(execution.run).toMatchObject({
      childRunId: null,
      completedStageIds: ['directing', 'shots', 'storyboard_panels'],
      status: 'completed',
    });
    await repository.close();
    await fixture.projects.close();
  });

  it('starts from the first missing formal production stage', async () => {
    const fixture = await createFixture();
    const directingReadySceneId = randomUUID();
    const shotsReadySceneId = randomUUID();
    const database = new Database(fixture.databasePath);
    try {
      seedReadyDirecting(database, fixture.scope.projectId, directingReadySceneId);
      seedReadyDirecting(database, fixture.scope.projectId, shotsReadySceneId);
      seedReadyShotSequence(database, fixture.scope.projectId, shotsReadySceneId);
    } finally {
      database.close();
    }
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);

    const directingCheckpoint = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '从正式导演成果继续制作。',
      intentHash: 'e'.repeat(64),
      provider,
      runId: randomUUID(),
      scriptSceneId: directingReadySceneId,
    });
    expect(directingCheckpoint.run).toMatchObject({
      activeStageId: 'shots',
      completedStageIds: ['directing'],
      status: 'queued',
    });

    const shotsCheckpoint = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(1),
      idempotencyKey: randomUUID(),
      instruction: '从正式镜头成果继续制作。',
      intentHash: 'f'.repeat(64),
      provider,
      runId: randomUUID(),
      scriptSceneId: shotsReadySceneId,
    });
    expect(shotsCheckpoint.run).toMatchObject({
      activeStageId: 'storyboard_panels',
      completedStageIds: ['directing', 'shots'],
      status: 'queued',
    });

    await repository.close();
    await fixture.projects.close();
  });

  it('can deliberately restart from an AI-selected downstream stage', async () => {
    const fixture = await createFixture();
    const readySceneId = randomUUID();
    const incompleteSceneId = randomUUID();
    const database = new Database(fixture.databasePath);
    try {
      seedReadyDirecting(database, fixture.scope.projectId, readySceneId);
      seedReadyShotSequence(database, fixture.scope.projectId, readySceneId);
    } finally {
      database.close();
    }
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);

    const deliberateRestart = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '只重做镜头与下游分镜板，然后自动重新发布。',
      intentHash: '1'.repeat(64),
      provider,
      restartFromStageId: 'shots',
      runId: randomUUID(),
      scriptSceneId: readySceneId,
    });
    expect(deliberateRestart.run).toMatchObject({
      activeStageId: 'shots',
      completedStageIds: ['directing'],
      status: 'queued',
    });

    const missingUpstreamWins = repository.startOrReplay({
      expectedDataVersion: repository.dataVersion(),
      createdAt: timestamp(1),
      idempotencyKey: randomUUID(),
      instruction: '只重做分镜板。',
      intentHash: '2'.repeat(64),
      provider,
      restartFromStageId: 'storyboard_panels',
      runId: randomUUID(),
      scriptSceneId: incompleteSceneId,
    });
    expect(missingUpstreamWins.run).toMatchObject({
      activeStageId: 'directing',
      completedStageIds: [],
      status: 'queued',
    });

    await repository.close();
    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-auto-scene-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '单场景一键制作测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  return {
    databasePath: path.join(scope.projectRoot, 'project.sqlite'),
    projects,
    scope,
  };
}

function timestamp(offsetSeconds: number): string {
  return new Date(Date.UTC(2026, 7, 31, 12, 0, offsetSeconds)).toISOString();
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}

function seedReadyDirecting(
  database: Database.Database,
  projectId: string,
  scriptSceneId: string,
): void {
  database.transaction(() => {
    for (const planKind of ['scene_dramatic_analysis', 'staging_plan', 'coverage_plan']) {
      const planId = randomUUID();
      const versionId = randomUUID();
      database
        .prepare(
          `INSERT INTO production_directing_plan_identities
            (plan_id, project_id, plan_kind, script_scene_id, current_version_id, created_at)
          VALUES (?, ?, ?, ?, NULL, ?)`,
        )
        .run(planId, projectId, planKind, scriptSceneId, timestamp(0));
      database
        .prepare(
          `INSERT INTO production_directing_plan_versions
            (version_id, plan_id, project_id, plan_kind, version, parent_version_id,
              script_scene_id, content_hash, snapshot_json, reason, created_by, created_at)
          VALUES (?, ?, ?, ?, 1, NULL, ?, ?, '{}', '测试正式导演检查点', 'user', ?)`,
        )
        .run(versionId, planId, projectId, planKind, scriptSceneId, 'a'.repeat(64), timestamp(0));
      database
        .prepare(
          `UPDATE production_directing_plan_identities
          SET current_version_id = ? WHERE plan_id = ?`,
        )
        .run(versionId, planId);
    }
  })();
}

function seedReadyShotSequence(
  database: Database.Database,
  projectId: string,
  scriptSceneId: string,
): void {
  database.transaction(() => {
    const sequenceId = randomUUID();
    const versionId = randomUUID();
    database
      .prepare(
        `INSERT INTO production_shot_sequences
          (shot_sequence_id, project_id, script_scene_id, current_sequence_version_id, created_at)
        VALUES (?, ?, ?, NULL, ?)`,
      )
      .run(sequenceId, projectId, scriptSceneId, timestamp(0));
    database
      .prepare(
        `INSERT INTO production_shot_sequence_versions
          (shot_sequence_version_id, shot_sequence_id, project_id, script_scene_id, version,
            parent_version_id, total_duration_frames, frame_rate_numerator,
            frame_rate_denominator, readiness, content_hash, snapshot_json, reason,
            created_by, created_at)
        VALUES (?, ?, ?, ?, 1, NULL, 1800, 30, 1, 'ready', ?, '{}',
          '测试正式镜头检查点', 'user', ?)`,
      )
      .run(versionId, sequenceId, projectId, scriptSceneId, 'b'.repeat(64), timestamp(0));
    database
      .prepare(
        `UPDATE production_shot_sequences
        SET current_sequence_version_id = ? WHERE shot_sequence_id = ?`,
      )
      .run(versionId, sequenceId);
  })();
}
