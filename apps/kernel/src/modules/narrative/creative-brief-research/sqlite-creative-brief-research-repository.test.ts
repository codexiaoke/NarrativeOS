import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { CREATIVE_BRIEF_RESEARCH_MIGRATION_SQL } from '../../workspace-project/infrastructure/creative-brief-research-migration';
import { SqliteCreativeBriefResearchRepository } from './sqlite-creative-brief-research-repository';

const cleanupPaths: string[] = [];
const projectId = id(1);
const candidateId = id(2);
const task = {
  inputHash: 'a'.repeat(64),
  inputSnapshotJson: '{"question":"test"}',
  operationId: id(3),
  purpose: '验证后台调研恢复机制。',
  question: '测试问题如何获得可靠来源？',
  taskId: id(4),
} as const;

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('SqliteCreativeBriefResearchRepository', () => {
  it('blocks outbound research when project privacy disallows it', async () => {
    const { projectRoot, repository } = await createRepository();
    repository.ensureDossier({
      candidateId,
      createdAt: '2026-08-25T00:00:00.000Z',
      dossierId: id(5),
      attentionEventIds: { auditId: 'audit-attention-test', eventId: 'event-attention-test' },
      eventIds: { auditId: 'audit-privacy-test', eventId: 'event-privacy-test' },
      language: 'zh',
      outboundAllowed: false,
      tasks: [task],
    });

    expect(repository.claimNext(claimInput(1))).toBeUndefined();
    expect(repository.getDossier(candidateId)).toMatchObject({
      status: 'needs_attention',
      tasks: [
        {
          attemptCount: 0,
          errorCode: 'RESEARCH_PRIVACY_BLOCKED',
          status: 'needs_attention',
        },
      ],
    });

    await repository.close();
    expect(path.basename(projectRoot)).toBe('project.nosproj');
  });

  it('recovers expired leases and stops after the bounded retry limit', async () => {
    const { repository } = await createRepository();
    repository.ensureDossier({
      candidateId,
      createdAt: '2026-08-25T00:00:00.000Z',
      dossierId: id(6),
      attentionEventIds: { auditId: 'audit-unused-test', eventId: 'event-unused-test' },
      eventIds: { auditId: 'audit-created-test', eventId: 'event-created-test' },
      language: 'zh',
      outboundAllowed: true,
      tasks: [task],
    });

    const expiredClaim = repository.claimNext(
      claimInput(1, '2026-08-25T00:00:00.000Z', '2026-08-25T00:01:00.000Z'),
    );
    expect(expiredClaim?.attemptNumber).toBe(1);
    expect(
      repository.reconcileExpiredLeases('2026-08-25T00:02:00.000Z', () => ({
        auditId: 'audit-expired-test',
        eventId: 'event-expired-test',
      })),
    ).toBe(1);

    const secondClaim = repository.claimNext(
      claimInput(2, '2026-08-25T00:02:00.000Z', '2026-08-25T00:03:00.000Z'),
    );
    expect(secondClaim?.attemptNumber).toBe(2);
    if (expiredClaim === undefined || secondClaim === undefined) {
      throw new Error('Expected research tasks to be claimed.');
    }
    expect(() =>
      repository.completeTask({
        claimed: expiredClaim,
        completedAt: '2026-08-25T00:02:01.000Z',
        eventIds: { auditId: 'audit-stale-test', eventId: 'event-stale-test' },
        sources: [],
      }),
    ).toThrow('Research lease is no longer valid.');

    expect(
      repository.failTask({
        claimed: secondClaim,
        errorCode: 'RESEARCH_NETWORK_ERROR',
        eventIds: { auditId: 'audit-retry-test', eventId: 'event-retry-test' },
        failedAt: '2026-08-25T00:02:01.000Z',
        nextAttemptAt: '2026-08-25T00:02:02.000Z',
        retryable: true,
      }),
    ).toEqual({ willRetry: true });

    const thirdClaim = repository.claimNext(
      claimInput(3, '2026-08-25T00:02:02.000Z', '2026-08-25T00:04:00.000Z'),
    );
    expect(thirdClaim?.attemptNumber).toBe(3);
    if (thirdClaim === undefined) throw new Error('Expected the final research retry.');
    expect(
      repository.failTask({
        claimed: thirdClaim,
        errorCode: 'RESEARCH_NETWORK_ERROR',
        eventIds: { auditId: 'audit-failed-test', eventId: 'event-failed-test' },
        failedAt: '2026-08-25T00:03:01.000Z',
        nextAttemptAt: '2026-08-25T00:03:02.000Z',
        retryable: true,
      }),
    ).toEqual({ willRetry: false });
    expect(repository.getDossier(candidateId)).toMatchObject({
      status: 'needs_attention',
      tasks: [
        {
          attemptCount: 3,
          errorCode: 'RESEARCH_NETWORK_ERROR',
          status: 'needs_attention',
        },
      ],
    });

    await repository.close();
  });

  it('marks an expired final attempt as needing attention instead of leaving it queued', async () => {
    const { repository } = await createRepository();
    repository.ensureDossier({
      candidateId,
      createdAt: '2026-08-25T00:00:00.000Z',
      dossierId: id(7),
      attentionEventIds: { auditId: 'audit-unused-test', eventId: 'event-unused-test' },
      eventIds: { auditId: 'audit-final-created-test', eventId: 'event-final-created-test' },
      language: 'zh',
      outboundAllowed: true,
      tasks: [task],
    });
    for (const attempt of [1, 2]) {
      const claimed = repository.claimNext(
        claimInput(
          attempt,
          `2026-08-25T00:0${attempt - 1}:00.000Z`,
          `2026-08-25T00:0${attempt}:00.000Z`,
        ),
      );
      if (claimed === undefined) throw new Error('Expected retryable research claim.');
      repository.failTask({
        claimed,
        errorCode: 'RESEARCH_NETWORK_ERROR',
        eventIds: {
          auditId: `audit-final-retry-${attempt}`,
          eventId: `event-final-retry-${attempt}`,
        },
        failedAt: `2026-08-25T00:0${attempt - 1}:01.000Z`,
        nextAttemptAt: `2026-08-25T00:0${attempt}:00.000Z`,
        retryable: true,
      });
    }
    const finalClaim = repository.claimNext(
      claimInput(3, '2026-08-25T00:02:00.000Z', '2026-08-25T00:03:00.000Z'),
    );
    expect(finalClaim?.attemptNumber).toBe(3);
    expect(
      repository.reconcileExpiredLeases('2026-08-25T00:04:00.000Z', () => ({
        auditId: 'audit-final-expired-test',
        eventId: 'event-final-expired-test',
      })),
    ).toBe(1);
    expect(repository.getDossier(candidateId)).toMatchObject({
      status: 'needs_attention',
      tasks: [
        {
          attemptCount: 3,
          errorCode: 'RESEARCH_LEASE_EXPIRED',
          status: 'needs_attention',
        },
      ],
    });
    expect(repository.claimNext(claimInput(4))).toBeUndefined();
    await repository.close();
  });
});

function claimInput(attempt: number, now = '2026-08-25T00:00:00.000Z', leaseExpiresAt = now) {
  return {
    attemptId: `attempt-${attempt}`,
    fencingToken: `fencing-${attempt}`,
    leaseExpiresAt,
    now,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}

async function createRepository(): Promise<{
  readonly projectRoot: string;
  readonly repository: SqliteCreativeBriefResearchRepository;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-research-store-'));
  cleanupPaths.push(workspaceRoot);
  const projectRoot = path.join(workspaceRoot, 'project.nosproj');
  await mkdir(projectRoot);
  const database = new Database(path.join(projectRoot, 'project.sqlite'));
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE schema_migrations (migration_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE project_metadata (project_id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE narrative_creative_brief_candidates (candidate_id TEXT PRIMARY KEY NOT NULL);
  `);
  database.prepare('INSERT INTO project_metadata (project_id) VALUES (?)').run(projectId);
  database
    .prepare('INSERT INTO narrative_creative_brief_candidates (candidate_id) VALUES (?)')
    .run(candidateId);
  database.exec(CREATIVE_BRIEF_RESEARCH_MIGRATION_SQL);
  database
    .prepare('INSERT INTO schema_migrations (migration_id) VALUES (?)')
    .run('0032_project_creative_brief_research');
  database.close();
  return {
    projectRoot,
    repository: await SqliteCreativeBriefResearchRepository.open({ projectId, projectRoot }),
  };
}
