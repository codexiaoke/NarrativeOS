import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { DeliveryClassificationSelection } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../workspace-project';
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
  it('persists an idempotent, ordered and recoverable scene production run', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousSceneCreationRepository.open(fixture.scope);
    const runId = randomUUID();
    const sceneId = randomUUID();
    const idempotencyKey = randomUUID();
    const seed = {
      createdAt: timestamp(0),
      idempotencyKey,
      instruction: '自动完成当前场的导演、镜头与完整分镜板。',
      intentHash: 'a'.repeat(64),
      provider,
      runId,
      scriptSceneId: sceneId,
    };
    const created = repository.startOrReplay(seed);
    expect(repository.startOrReplay(seed)).toEqual(created);
    expect(() => repository.startOrReplay({ ...seed, intentHash: 'b'.repeat(64) })).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    expect(() =>
      repository.startOrReplay({
        ...seed,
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
