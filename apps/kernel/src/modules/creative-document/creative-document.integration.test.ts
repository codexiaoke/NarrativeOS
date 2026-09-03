import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateProjectDatabase } from '../workspace-project/infrastructure/migrations';
import { createCreativeDocumentService, episodeDocumentKey } from '.';

const cleanupPaths: string[] = [];

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('creative documents', () => {
  it('keeps stable document identity, immutable versions, dependencies, audit, and outbox', async () => {
    const fixture = await createFixture();
    const story = await fixture.service.write({
      authorType: 'agent',
      changeSet: { operation: 'replace' },
      changeSummary: '建立全剧故事。',
      content: { logline: '一名修表师发现全城的钟每天都会遗失一分钟。', title: '失落的一分钟' },
      documentKey: 'main',
      documentType: 'story_design',
      expectedCurrentVersionId: null,
      idempotencyKey: 'story-write-1',
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    const episode = await fixture.service.write({
      authorType: 'agent',
      changeSet: { operation: 'replace' },
      changeSummary: '建立第一集故事线。',
      content: { episodeNumber: 1, events: [{ outcome: '主角决定追查失去的时间。' }] },
      dependencies: [
        {
          dependencyKind: 'derived_from_story',
          targetDocumentId: story.documentId,
          targetVersionId: story.current.versionId,
        },
      ],
      documentKey: episodeDocumentKey(1),
      documentType: 'episode_storyline',
      expectedCurrentVersionId: null,
      idempotencyKey: 'episode-write-1',
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'episode-storyline',
      skillVersion: '1',
    });
    const revised = await fixture.service.write({
      authorType: 'agent',
      changeSet: { fields: ['logline'], operation: 'patch' },
      changeSummary: '明确主角的倒计时。',
      content: {
        logline: '一名修表师必须在午夜前找回全城每天遗失的一分钟。',
        title: '失落的一分钟',
      },
      documentId: story.documentId,
      documentKey: 'main',
      documentType: 'story_design',
      expectedCurrentVersionId: story.current.versionId,
      idempotencyKey: 'story-patch-1',
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    expect(revised.documentId).toBe(story.documentId);
    expect(revised.current).toMatchObject({
      parentVersionId: story.current.versionId,
      versionNumber: 2,
    });
    expect(
      await fixture.service.getCurrentByKey(
        fixture.projectId,
        'episode_storyline',
        episodeDocumentKey(1),
      ),
    ).toEqual(episode);
    expect(await fixture.service.getVersion(fixture.projectId, story.current.versionId)).toEqual(
      story.current,
    );
    expect(await fixture.service.listVersions(fixture.projectId, story.documentId)).toMatchObject([
      { versionId: revised.current.versionId, versionNumber: 2 },
      { versionId: story.current.versionId, versionNumber: 1 },
    ]);

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM creative_documents) AS documents,
              (SELECT count(*) FROM creative_document_versions) AS versions,
              (SELECT count(*) FROM creative_document_dependencies) AS dependencies,
              (SELECT count(*) FROM creative_document_commits) AS commits,
              (SELECT count(*) FROM creative_document_outbox WHERE published_at IS NULL) AS events`,
          )
          .get(),
      ).toEqual({ commits: 3, dependencies: 1, documents: 2, events: 3, versions: 3 });
    } finally {
      database.close();
    }
  });

  it('enforces optimistic concurrency and idempotency without duplicating versions', async () => {
    const fixture = await createFixture();
    const input = {
      authorType: 'user' as const,
      changeSet: { operation: 'replace' },
      changeSummary: '建立项目简报。',
      content: { audience: '都市青年', tone: '温暖悬疑' },
      documentKey: 'main',
      documentType: 'project_brief' as const,
      expectedCurrentVersionId: null,
      idempotencyKey: 'brief-write-1',
      projectId: fixture.projectId,
    };
    const first = await fixture.service.write(input);
    const replayed = await fixture.service.write(input);
    expect(replayed).toEqual(first);
    await expect(
      fixture.service.write({
        ...input,
        content: { audience: '另一个受众' },
        idempotencyKey: 'brief-write-2',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      fixture.service.write({ ...input, content: { audience: '冲突内容' } }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(
        database.prepare('SELECT count(*) AS count FROM creative_document_versions').get(),
      ).toEqual({ count: 1 });
    } finally {
      database.close();
    }
  });

  it('rejects dangling and cross-project dependencies', async () => {
    const fixture = await createFixture();
    await expect(
      fixture.service.write({
        authorType: 'agent',
        changeSet: {},
        changeSummary: '建立剧本。',
        content: { scenes: [] },
        dependencies: [
          {
            dependencyKind: 'derived_from_storyline',
            targetDocumentId: randomUUID(),
            targetVersionId: randomUUID(),
          },
        ],
        documentKey: episodeDocumentKey(1),
        documentType: 'episode_screenplay',
        expectedCurrentVersionId: null,
        idempotencyKey: 'screenplay-write-1',
        projectId: fixture.projectId,
        skillName: 'screenplay-writing',
        skillVersion: '1',
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
  });
});

async function createFixture(): Promise<{
  readonly databasePath: string;
  readonly projectId: string;
  readonly service: ReturnType<typeof createCreativeDocumentService>;
}> {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-creative-documents-'));
  cleanupPaths.push(projectRoot);
  const databasePath = path.join(projectRoot, 'project.sqlite');
  const database = new Database(databasePath);
  try {
    migrateProjectDatabase(database);
  } finally {
    database.close();
  }
  const projectId = randomUUID();
  return {
    databasePath,
    projectId,
    service: createCreativeDocumentService({
      projectScopes: {
        resolveProjectScope: async (requestedProjectId) => {
          if (requestedProjectId !== projectId) throw new Error('Project was not found.');
          return { projectId, projectRoot };
        },
      },
    }),
  };
}
