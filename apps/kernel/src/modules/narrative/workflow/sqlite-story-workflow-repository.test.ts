import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateProjectDatabase } from '../../workspace-project/infrastructure/migrations';
import { SqliteStoryWorkflowRepository } from './sqlite-story-workflow-repository';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

describe('SqliteStoryWorkflowRepository', () => {
  it('keeps completion history but reopens a completed stage after a later activation', async () => {
    const scope = await createScope();
    const repository = await SqliteStoryWorkflowRepository.open(scope);
    try {
      repository.activate({
        expectedVersion: 0,
        idempotencyKey: randomUUID(),
        ids: mutationIds(),
        intentHash: 'a'.repeat(64),
        stageId: 'creative_brief',
      });
      repository.complete({
        completedBy: 'automation',
        expectedVersion: 1,
        idempotencyKey: randomUUID(),
        ids: { ...mutationIds(), completionId: randomUUID() },
        intentHash: 'b'.repeat(64),
        output: { fingerprint: 'c'.repeat(64), metrics: {}, refs: [] },
        reason: '创作设定已通过自动检查。',
        stageId: 'creative_brief',
      });
      expect(repository.read().completions.has('creative_brief')).toBe(true);

      repository.activate({
        expectedVersion: 2,
        idempotencyKey: randomUUID(),
        ids: mutationIds(),
        intentHash: 'd'.repeat(64),
        stageId: 'creative_brief',
      });

      expect(repository.read().completions.has('creative_brief')).toBe(false);
      const database = new Database(path.join(scope.projectRoot, 'project.sqlite'), {
        readonly: true,
      });
      try {
        const row = database
          .prepare(
            'SELECT COUNT(*) AS count FROM narrative_story_workflow_stage_completions WHERE workflow_run_id = ?',
          )
          .get(repository.read().run?.workflowRunId) as { readonly count: number };
        expect(row.count).toBe(1);
      } finally {
        database.close();
      }
    } finally {
      await repository.close();
    }
  });
});

function mutationIds() {
  return {
    auditId: randomUUID(),
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    workflowRunId: randomUUID(),
  };
}

async function createScope() {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-story-workflow-'));
  roots.push(projectRoot);
  const projectId = randomUUID();
  const database = new Database(path.join(projectRoot, 'project.sqlite'));
  migrateProjectDatabase(database);
  database
    .prepare(
      `INSERT INTO project_metadata (
        project_id, name, status, format_version, created_at
      ) VALUES (?, '故事工作流测试', 'active', 1, '2026-09-02T00:00:00.000Z')`,
    )
    .run(projectId);
  database.close();
  return { projectId, projectRoot };
}
