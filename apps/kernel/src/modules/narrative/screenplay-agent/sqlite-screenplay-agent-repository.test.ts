import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { EPISODIC_SCREENPLAY_MIGRATION_SQL } from '../../workspace-project/infrastructure/episodic-screenplay-migration';
import { AGENT_REASONING_EFFORT_MIGRATION_SQL } from '../../workspace-project/infrastructure/agent-reasoning-effort-migration';
import { SqliteScreenplayAgentRepository } from './sqlite-screenplay-agent-repository';

const cleanupPaths: string[] = [];
const projectId = id(1);
const createdAt = '2026-08-27T08:00:00.000Z';

afterEach(async () => {
  await Promise.all(
    cleanupPaths.splice(0).map((target) => rm(target, { force: true, recursive: true })),
  );
});

describe('SqliteScreenplayAgentRepository generation batches', () => {
  it('recovers an unknown provider call as needs-attention and keeps queued episodes resumable', async () => {
    const repository = await createRepository();
    const batchId = id(10);
    const firstEntryId = id(11);
    const secondEntryId = id(12);
    prepareBatch(repository, batchId, [
      { entryId: firstEntryId, episodeContractId: id(21) },
      { entryId: secondEntryId, episodeContractId: id(22) },
    ]);

    expect(repository.claimGenerationEntry(batchId, createdAt)).toMatchObject({
      attemptCount: 0,
      entryId: firstEntryId,
      reasoningEffort: 'medium',
    });
    expect(repository.reconcileGenerationBatches('2026-08-27T08:01:00.000Z')).toEqual([batchId]);
    expect(repository.getGenerationBatch(batchId)).toMatchObject({
      entries: [
        {
          entryId: firstEntryId,
          errorCode: 'KERNEL_RESTARTED_DURING_PROVIDER_CALL',
          status: 'needs_attention',
        },
        { entryId: secondEntryId, status: 'queued' },
      ],
      status: 'running',
    });
    expect(repository.claimGenerationEntry(batchId, '2026-08-27T08:02:00.000Z')?.entryId).toBe(
      secondEntryId,
    );
    repository.failGenerationEntry(secondEntryId, 'PROVIDER_FAILED', '2026-08-27T08:03:00.000Z');
    expect(repository.getGenerationBatch(batchId)?.status).toBe('needs_attention');

    const retryKey = id(90);
    expect(
      repository.retryGenerationEntry(firstEntryId, retryKey, '2026-08-27T08:04:00.000Z'),
    ).toBe(batchId);
    expect(
      repository.retryGenerationEntry(firstEntryId, retryKey, '2026-08-27T08:04:01.000Z'),
    ).toBe(batchId);
    expect(repository.claimGenerationEntry(batchId, '2026-08-27T08:05:00.000Z')?.entryId).toBe(
      firstEntryId,
    );
    await repository.close();
  });

  it('cancels both the current and remaining episode entries without reopening them', async () => {
    const repository = await createRepository();
    const batchId = id(30);
    prepareBatch(repository, batchId, [
      { entryId: id(31), episodeContractId: id(41) },
      { entryId: id(32), episodeContractId: id(42) },
    ]);
    repository.claimGenerationEntry(batchId, createdAt);

    expect(repository.cancelGenerationBatch(batchId, '2026-08-27T08:01:00.000Z')).toEqual([]);
    expect(repository.getGenerationBatch(batchId)).toMatchObject({
      entries: [{ status: 'cancelled' }, { status: 'cancelled' }],
      status: 'cancelled',
    });
    expect(repository.claimGenerationEntry(batchId, '2026-08-27T08:02:00.000Z')).toBeNull();
    await repository.close();
  });
});

function prepareBatch(
  repository: SqliteScreenplayAgentRepository,
  batchId: string,
  entries: readonly { readonly entryId: string; readonly episodeContractId: string }[],
): void {
  repository.prepareGenerationBatch({
    basePlotPlanVersionId: id(4),
    baseScriptHandoffVersionId: id(2),
    baseStoryBaselineId: id(3),
    batchId,
    createdAt,
    credentialRef: null,
    entries,
    idempotencyKey: id(Number(batchId.slice(-2)) + 50),
    instruction: '逐集生成候选。',
    intentHash: 'a'.repeat(64),
    modelId: 'local',
    reasoningEffort: 'medium',
    providerBaseUrl: 'http://127.0.0.1:11434/v1',
    providerId: 'loopback_openai',
  });
}

async function createRepository(): Promise<SqliteScreenplayAgentRepository> {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-screenplay-batch-'));
  cleanupPaths.push(projectRoot);
  const database = new Database(path.join(projectRoot, 'project.sqlite'));
  database.exec(`
    CREATE TABLE schema_migrations (migration_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE project_metadata (project_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_realizations (narrative_realization_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_script_handoff_versions (script_handoff_version_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE story_baselines (story_baseline_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_plot_plan_versions (plot_plan_version_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_episode_contracts (
      episode_contract_id TEXT PRIMARY KEY NOT NULL,
      plot_plan_version_id TEXT NOT NULL,
      list_order INTEGER NOT NULL
    );
    CREATE TABLE narrative_structured_scripts (
      narrative_realization_id TEXT PRIMARY KEY NOT NULL,
      current_structured_script_version_id TEXT
    );
    CREATE TABLE narrative_structured_script_versions (
      structured_script_version_id TEXT PRIMARY KEY NOT NULL,
      narrative_realization_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      plot_plan_version_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE narrative_screenplay_agent_runs (
      run_id TEXT PRIMARY KEY NOT NULL,
      base_plot_plan_version_id TEXT NOT NULL,
      status TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE TABLE narrative_screenplay_agent_candidates (
      candidate_id TEXT PRIMARY KEY NOT NULL,
      run_id TEXT NOT NULL
    );
    INSERT INTO project_metadata VALUES ('${projectId}');
    INSERT INTO narrative_script_handoff_versions VALUES ('${id(2)}');
    INSERT INTO story_baselines VALUES ('${id(3)}');
    INSERT INTO narrative_plot_plan_versions VALUES ('${id(4)}');
  `);
  database.exec(EPISODIC_SCREENPLAY_MIGRATION_SQL);
  // This fixture contains only the batch tables; use their actual migration.
  database.exec(
    AGENT_REASONING_EFFORT_MIGRATION_SQL.split(';').find((sql) =>
      sql.includes('ALTER TABLE narrative_screenplay_generation_batches '),
    )!,
  );
  database
    .prepare('INSERT INTO schema_migrations VALUES (?)')
    .run('0041_project_episodic_screenplay');
  database.close();
  return SqliteScreenplayAgentRepository.open({ projectId, projectRoot });
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
