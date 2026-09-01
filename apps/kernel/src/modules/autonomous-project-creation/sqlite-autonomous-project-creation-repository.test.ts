import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { DeliveryClassificationSelection } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../workspace-project';
import { SqliteAutonomousProjectCreationRepository } from './sqlite-autonomous-project-creation-repository';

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
  structure: {
    kind: 'series',
    targetEpisodeCount: 2,
    targetEpisodeDurationSeconds: 90,
  },
};
const provider = {
  baseUrl: 'http://127.0.0.1:11434/v1',
  modelId: 'qwen3',
  providerId: 'loopback_openai' as const,
};

afterEach(async () => {
  await Promise.all(
    cleanupPaths.splice(0).map((cleanupPath) => rm(cleanupPath, { force: true, recursive: true })),
  );
});

describe('SqliteAutonomousProjectCreationRepository', () => {
  it('persists an idempotent project run through every formal storyboard', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousProjectCreationRepository.open(fixture.scope);
    const runId = randomUUID();
    const idempotencyKey = randomUUID();
    const seed = {
      createdAt: timestamp(0),
      idempotencyKey,
      instruction: '一次完成故事、两集可拍剧本和所有场景正式分镜。',
      intentHash: 'a'.repeat(64),
      provider,
      runId,
      target: 'formal_storyboards' as const,
    };
    const created = repository.startOrReplay(seed);
    expect(repository.startOrReplay(seed)).toEqual(created);
    expect(created.run).toMatchObject({
      activeStageId: 'story',
      completedStageIds: [],
      progress: {
        episodes: { completed: 0, total: 0 },
        scenes: { completed: 0, total: 0 },
        stages: { completed: 0, total: 3 },
      },
      status: 'queued',
    });

    let execution = repository.markRunning({
      expectedVersion: created.run.version,
      occurredAt: timestamp(1),
      resumed: false,
      runId,
    });
    execution = repository.attachChild({
      child: { kind: 'story', runId: randomUUID() },
      expectedVersion: execution.run.version,
      occurredAt: timestamp(2),
      runId,
      stageId: 'story',
    });
    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(3),
      runId,
      stageId: 'story',
    });

    const firstEpisodeId = randomUUID();
    const secondEpisodeId = randomUUID();
    const firstScriptId = randomUUID();
    execution = repository.freezeEpisodeManifest({
      episodes: [
        {
          episodeContractId: firstEpisodeId,
          order: 0,
          structuredScriptVersionId: firstScriptId,
        },
        {
          episodeContractId: secondEpisodeId,
          order: 1,
          structuredScriptVersionId: null,
        },
      ],
      expectedVersion: execution.run.version,
      occurredAt: timestamp(4),
      runId,
    });
    execution = repository.attachChild({
      child: { batchId: randomUUID(), kind: 'screenplay_batch' },
      expectedVersion: execution.run.version,
      occurredAt: timestamp(5),
      runId,
      stageId: 'screenplays',
    });
    const secondScriptId = randomUUID();
    execution = repository.completeItem({
      expectedVersion: execution.run.version,
      itemId: secondEpisodeId,
      kind: 'episode',
      occurredAt: timestamp(6),
      runId,
      structuredScriptVersionId: secondScriptId,
    });
    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(7),
      runId,
      stageId: 'screenplays',
    });
    expect(execution.run.progress.episodes).toEqual({ completed: 2, total: 2 });

    const firstSceneId = randomUUID();
    const secondSceneId = randomUUID();
    execution = repository.freezeSceneManifest({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(8),
      runId,
      scenes: [
        {
          episodeContractId: firstEpisodeId,
          order: 0,
          scriptSceneId: firstSceneId,
          structuredScriptVersionId: firstScriptId,
        },
        {
          episodeContractId: secondEpisodeId,
          order: 1,
          scriptSceneId: secondSceneId,
          structuredScriptVersionId: secondScriptId,
        },
      ],
    });
    for (const [index, scene] of [
      {
        episodeContractId: firstEpisodeId,
        scriptSceneId: firstSceneId,
        structuredScriptVersionId: firstScriptId,
      },
      {
        episodeContractId: secondEpisodeId,
        scriptSceneId: secondSceneId,
        structuredScriptVersionId: secondScriptId,
      },
    ].entries()) {
      execution = repository.attachChild({
        child: { kind: 'scene', runId: randomUUID(), ...scene },
        expectedVersion: execution.run.version,
        occurredAt: timestamp(9 + index * 2),
        runId,
        stageId: 'storyboards',
      });
      execution = repository.completeItem({
        expectedVersion: execution.run.version,
        itemId: scene.scriptSceneId,
        kind: 'scene',
        occurredAt: timestamp(10 + index * 2),
        runId,
        structuredScriptVersionId: scene.structuredScriptVersionId,
      });
    }
    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(13),
      runId,
      stageId: 'storyboards',
    });
    expect(execution.run).toMatchObject({
      activeChild: null,
      activeStageId: null,
      completedStageIds: ['story', 'screenplays', 'storyboards'],
      progress: {
        episodes: { completed: 2, total: 2 },
        scenes: { completed: 2, total: 2 },
        stages: { completed: 3, total: 3 },
      },
      status: 'completed',
    });
    await repository.close();

    const database = new Database(fixture.databasePath);
    try {
      expect(count(database, 'project_autonomous_creation_runs')).toBe(1);
      expect(count(database, 'project_autonomous_creation_items')).toBe(4);
      expect(count(database, 'project_autonomous_creation_events')).toBeGreaterThan(10);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.projects.close();
  });

  it('completes a screenplay target without creating Storyboard Scene items', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousProjectCreationRepository.open(fixture.scope);
    const runId = randomUUID();
    let execution = repository.startOrReplay({
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '先完成故事、人物和全部正式剧本。',
      intentHash: 'c'.repeat(64),
      provider,
      runId,
      target: 'formal_screenplays',
    });
    execution = repository.markRunning({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(1),
      resumed: false,
      runId,
    });
    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(2),
      runId,
      stageId: 'story',
    });
    execution = repository.freezeEpisodeManifest({
      episodes: [
        {
          episodeContractId: randomUUID(),
          order: 0,
          structuredScriptVersionId: randomUUID(),
        },
      ],
      expectedVersion: execution.run.version,
      occurredAt: timestamp(3),
      runId,
    });
    execution = repository.completeStage({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(4),
      runId,
      stageId: 'screenplays',
    });

    expect(execution.run).toMatchObject({
      activeStageId: null,
      completedStageIds: ['story', 'screenplays'],
      progress: {
        episodes: { completed: 1, total: 1 },
        scenes: { completed: 0, total: 0 },
        stages: { completed: 2, total: 2 },
      },
      status: 'completed',
      target: 'formal_screenplays',
    });
    expect(execution.items).toHaveLength(1);
    expect(execution.items.every((item) => item.kind === 'episode')).toBe(true);
    await repository.close();
    await fixture.projects.close();
  });

  it('resumes only a blocked run and preserves completed work before cancellation', async () => {
    const fixture = await createFixture();
    const repository = await SqliteAutonomousProjectCreationRepository.open(fixture.scope);
    let execution = repository.startOrReplay({
      createdAt: timestamp(0),
      idempotencyKey: randomUUID(),
      instruction: '完成全部正式分镜。',
      intentHash: 'b'.repeat(64),
      provider,
      runId: randomUUID(),
      target: 'formal_storyboards',
    });
    execution = repository.markRunning({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(1),
      resumed: false,
      runId: execution.run.runId,
    });
    execution = repository.block({
      code: 'MODEL_UNAVAILABLE',
      episodeContractId: null,
      expectedVersion: execution.run.version,
      message: '文本模型暂时不可用。',
      occurredAt: timestamp(2),
      runId: execution.run.runId,
      scriptSceneId: null,
      stageId: 'story',
    });
    const resumeKey = randomUUID();
    const replacementProvider = { ...provider, modelId: 'qwen3-retry' };
    execution = repository.resume({
      idempotencyKey: resumeKey,
      occurredAt: timestamp(3),
      provider: replacementProvider,
      runId: execution.run.runId,
    });
    expect(
      repository.resume({
        idempotencyKey: resumeKey,
        occurredAt: timestamp(4),
        runId: execution.run.runId,
      }),
    ).toEqual(execution);
    expect(execution).toMatchObject({
      provider: replacementProvider,
      run: { blocked: null, resumeCount: 1, status: 'queued' },
    });
    execution = repository.markRunning({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(5),
      resumed: false,
      runId: execution.run.runId,
    });
    execution = repository.requestCancel({
      idempotencyKey: randomUUID(),
      occurredAt: timestamp(6),
      runId: execution.run.runId,
    });
    execution = repository.cancel({
      expectedVersion: execution.run.version,
      occurredAt: timestamp(7),
      runId: execution.run.runId,
    });
    expect(execution.run.status).toBe('cancelled');
    await repository.close();
    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-auto-project-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '项目一条龙测试',
  });
  const scope = await projects.resolveProjectScope(project.projectId);
  return {
    databasePath: path.join(scope.projectRoot, 'project.sqlite'),
    projects,
    scope,
  };
}

function timestamp(offsetSeconds: number): string {
  return new Date(Date.UTC(2026, 8, 1, 3, 0, offsetSeconds)).toISOString();
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}
