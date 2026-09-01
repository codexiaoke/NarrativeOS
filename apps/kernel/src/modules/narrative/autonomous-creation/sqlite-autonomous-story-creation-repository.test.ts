import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateProjectDatabase } from '../../workspace-project/infrastructure/migrations';
import { SqliteAutonomousStoryCreationRepository } from './sqlite-autonomous-story-creation-repository';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe('SqliteAutonomousStoryCreationRepository', () => {
  it('persists a versioned run, replays starts, and records workflow progress', async () => {
    const scope = await createScope();
    const repository = await SqliteAutonomousStoryCreationRepository.open(scope);
    const runId = randomUUID();
    const idempotencyKey = randomUUID();
    const created = repository.startOrReplay({
      createdAt: '2026-08-31T15:00:00.000Z',
      idempotencyKey,
      instruction: '一条龙完成雨夜悬疑故事并自动采用通过门禁的候选。',
      intentHash: 'a'.repeat(64),
      provider: {
        baseUrl: 'http://127.0.0.1:43124/v1',
        modelId: 'local-story-model',
        providerId: 'loopback_openai',
      },
      runId,
      target: 'story_handoff',
    });
    expect(created.run).toMatchObject({
      activeStageId: 'creative_brief',
      authorization: 'user_scoped_auto_adopt',
      completedStageIds: [],
      progress: { completed: 0, total: 8 },
      runId,
      status: 'queued',
      version: 1,
    });

    expect(
      repository.startOrReplay({
        createdAt: '2026-08-31T15:00:01.000Z',
        idempotencyKey,
        instruction: created.instruction,
        intentHash: 'a'.repeat(64),
        provider: created.provider,
        runId: randomUUID(),
        target: 'story_handoff',
      }).run.runId,
    ).toBe(runId);
    expect(() =>
      repository.startOrReplay({
        createdAt: '2026-08-31T15:00:01.000Z',
        idempotencyKey,
        instruction: '不同请求',
        intentHash: 'b'.repeat(64),
        provider: created.provider,
        runId: randomUUID(),
        target: 'story_handoff',
      }),
    ).toThrow(/idempotency key/u);

    const running = repository.markRunning({
      expectedVersion: 1,
      occurredAt: '2026-08-31T15:00:02.000Z',
      resumed: false,
      runId,
    });
    const synchronized = repository.synchronizeWorkflow({
      activeStageId: 'story_core',
      completedStageIds: ['creative_brief'],
      expectedVersion: running.run.version,
      occurredAt: '2026-08-31T15:00:03.000Z',
      runId,
    });
    const attached = repository.attachChildRun({
      childRunId: randomUUID(),
      expectedVersion: synchronized.run.version,
      occurredAt: '2026-08-31T15:00:04.000Z',
      runId,
      stageId: 'story_core',
    });
    expect(attached.run).toMatchObject({
      activeStageId: 'story_core',
      completedStageIds: ['creative_brief'],
      progress: { completed: 1, total: 8 },
      stageAttempt: 1,
      status: 'running',
    });

    const validation = repository.synchronizeWorkflow({
      activeStageId: 'validation',
      completedStageIds: [
        'creative_brief',
        'story_core',
        'world_building',
        'storyline',
        'plot_structure',
        'scene_planning',
      ],
      expectedVersion: attached.run.version,
      occurredAt: '2026-08-31T15:00:05.000Z',
      runId,
    });
    const repair = repository.scheduleValidationRepair({
      expectedVersion: validation.run.version,
      occurredAt: '2026-08-31T15:00:06.000Z',
      reason: '修复人物时间事实。',
      remediationStageId: 'world_building',
      runId,
    });
    expect(repair).toMatchObject({
      validationRepairCycle: 1,
      validationRepairReason: '修复人物时间事实。',
      run: {
        activeStageId: 'world_building',
        completedStageIds: ['creative_brief', 'story_core'],
        stageAttempt: 0,
      },
    });
    const repairedChild = repository.attachChildRun({
      childRunId: randomUUID(),
      expectedVersion: repair.run.version,
      occurredAt: '2026-08-31T15:00:07.000Z',
      runId,
      stageId: 'world_building',
    });
    expect(repairedChild).toMatchObject({
      validationRepairCycle: 1,
      validationRepairReason: null,
      run: { stageAttempt: 1 },
    });

    const blocked = repository.block({
      code: 'STORY_GRAPH_CONFLICT',
      expectedVersion: repairedChild.run.version,
      message: '人物时间事实存在冲突。',
      occurredAt: '2026-08-31T15:00:08.000Z',
      remediationStageId: 'world_building',
      runId,
    });
    expect(blocked.run).toMatchObject({
      blocked: {
        code: 'STORY_GRAPH_CONFLICT',
        remediationStageId: 'world_building',
      },
      childRunId: null,
      status: 'blocked',
    });
    await repository.close();

    const reopened = await SqliteAutonomousStoryCreationRepository.open(scope);
    expect(reopened.getExecution(runId).run).toEqual(blocked.run);
    await reopened.close();
  });

  it('distinguishes automation workflow completions in the migrated audit model', async () => {
    const scope = await createScope();
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    const workflowRunId = randomUUID();
    database
      .prepare(
        `INSERT INTO narrative_story_workflow_runs (
          workflow_run_id, project_id, definition_release_id, active_stage_id,
          version, created_at, updated_at
        ) VALUES (?, ?, 'nos.workflow.story-development:v1', 'creative_brief', 1, ?, ?)`,
      )
      .run(workflowRunId, scope.projectId, '2026-08-31T15:00:00.000Z', '2026-08-31T15:00:00.000Z');
    expect(() =>
      database
        .prepare(
          `INSERT INTO narrative_story_workflow_stage_completions (
            completion_id, workflow_run_id, stage_id, workflow_version, completed_by,
            reason, output_fingerprint, output_refs_json, output_metrics_json, completed_at
          ) VALUES (?, ?, 'creative_brief', 1, 'automation', ?, ?, '[]', '{}', ?)`,
        )
        .run(
          randomUUID(),
          workflowRunId,
          '用户已授权一条龙自动采用。',
          'c'.repeat(64),
          '2026-08-31T15:00:01.000Z',
        ),
    ).not.toThrow();
    database.close();
  });

  it('rejects duplicate stage identifiers when completing a run', async () => {
    const scope = await createScope();
    const repository = await SqliteAutonomousStoryCreationRepository.open(scope);
    const execution = repository.startOrReplay({
      createdAt: '2026-08-31T15:00:00.000Z',
      idempotencyKey: randomUUID(),
      instruction: '完成故事。',
      intentHash: 'd'.repeat(64),
      provider: {
        baseUrl: 'http://127.0.0.1:43124/v1',
        modelId: 'local-story-model',
        providerId: 'loopback_openai',
      },
      runId: randomUUID(),
      target: 'story_handoff',
    });
    expect(() =>
      repository.complete({
        completedStageIds: Array.from({ length: 8 }, () => 'creative_brief' as const),
        expectedVersion: execution.run.version,
        occurredAt: '2026-08-31T15:00:01.000Z',
        runId: execution.run.runId,
      }),
    ).toThrow(/every requested story stage/u);
    await repository.close();
  });

  it('completes a story-core target after only the two story design stages', async () => {
    const scope = await createScope();
    const repository = await SqliteAutonomousStoryCreationRepository.open(scope);
    const execution = repository.startOrReplay({
      createdAt: '2026-09-02T00:00:00.000Z',
      idempotencyKey: randomUUID(),
      instruction: '只完成故事核心，通过后自动采用并停止。',
      intentHash: 'e'.repeat(64),
      provider: {
        baseUrl: 'http://127.0.0.1:43124/v1',
        modelId: 'mimo-v2.5-pro',
        providerId: 'loopback_openai',
      },
      runId: randomUUID(),
      target: 'story_core',
    });

    expect(execution.run).toMatchObject({
      progress: { completed: 0, total: 2 },
      target: 'story_core',
    });
    const completed = repository.complete({
      completedStageIds: ['creative_brief', 'story_core'],
      expectedVersion: execution.run.version,
      occurredAt: '2026-09-02T00:00:01.000Z',
      runId: execution.run.runId,
    });
    expect(completed.run).toMatchObject({
      activeStageId: null,
      completedStageIds: ['creative_brief', 'story_core'],
      progress: { completed: 2, total: 2 },
      status: 'completed',
      target: 'story_core',
    });
    await repository.close();
  });
});

async function createScope() {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-autonomous-story-'));
  roots.push(projectRoot);
  const projectId = randomUUID();
  const database = new Database(path.join(projectRoot, 'project.sqlite'));
  migrateProjectDatabase(database);
  database
    .prepare(
      `INSERT INTO project_metadata (
        project_id, name, status, format_version, created_at
      ) VALUES (?, '自动故事测试', 'active', 1, '2026-08-31T15:00:00.000Z')`,
    )
    .run(projectId);
  database.close();
  return { projectId, projectRoot };
}
