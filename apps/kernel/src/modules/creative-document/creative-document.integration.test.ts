import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  characterRevisionIntentSchema,
  sameCreativeScene,
  productionSceneStateFieldsSchema,
  characterDocumentContentSchema,
  episodeScreenplayDocumentContentSchema,
} from '@narrativeos/contracts';
import type {
  MainAgentCharacterDesignContent,
  MainAgentScreenplayEpisodeDraft,
  MainAgentStorylineDesignContent,
  ProjectDetails,
  StoryDocumentWriteContent,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateProjectDatabase } from '../workspace-project/infrastructure/migrations';
import { CreativeProductionSourceService } from '../production/source/creative-production-source-service';
import { DirectingPlansService } from '../production/directing/application/directing-plans-service';
import { compileSceneDirectingContext } from '../production/directing/agent/scene-directing-context-compiler';
import { ShotContractsService } from '../production/storyboard/application/shot-contracts-service';
import { compileSceneShotContext } from '../production/storyboard/agent/scene-shot-context-compiler';
import { createDirectingKnowledgeLibraryService } from '../library';
import { createWorkspaceProjectService } from '../workspace-project';
import {
  createCharacterDocumentService,
  createProductionDesignDocumentService,
  createCreativeDocumentService,
  createScreenplayDocumentService,
  createStoryDocumentService,
  createStorylineDocumentService,
  episodeDocumentKey,
  type CreativeDocumentCommittedEvent,
} from '.';

const cleanupPaths: string[] = [];

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('creative documents', () => {
  it('checks the generation read set inside the save transaction while preserving exact replay', async () => {
    const fixture = await createFixture();
    const sourceInput = {
      authorType: 'user' as const,
      changeSet: {},
      changeSummary: '正式来源',
      content: { fact: 'old' },
      documentKey: 'main',
      documentType: 'story_design' as const,
      expectedCurrentVersionId: null,
      idempotencyKey: 'source-v1',
      projectId: fixture.projectId,
    };
    const source = await fixture.service.write(sourceInput);
    const generated = {
      ...sourceInput,
      documentType: 'character_design' as const,
      idempotencyKey: 'generated-v1',
      expectedSourceVersions: [
        { documentId: source.documentId, versionId: source.current.versionId },
      ],
    };
    const saved = await fixture.service.commit(generated);
    await fixture.service.write({
      ...sourceInput,
      idempotencyKey: 'source-v2',
      expectedCurrentVersionId: source.current.versionId,
      content: { fact: 'new' },
    });
    expect(await fixture.service.commit(generated)).toMatchObject({
      replayed: true,
      document: { documentId: saved.document.documentId },
    });
    await expect(
      fixture.service.commit({
        ...generated,
        idempotencyKey: 'stale-generation',
        documentType: 'character_relationships',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      await fixture.service.getCurrentByKey(fixture.projectId, 'character_relationships', 'main'),
    ).toBeUndefined();
    await expect(
      fixture.service.commit({
        ...generated,
        idempotencyKey: 'foreign-source',
        documentType: 'character_relationships',
        expectedSourceVersions: [{ documentId: randomUUID(), versionId: randomUUID() }],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('edits only the selected screenplay text, preserves provenance and dependencies, and replays safely after restart', async () => {
    const fixture = await createFixture();
    const projects = {
      resolveProjectScope: fixture.resolveProjectScope,
      openProject: async (id: string) => projectDetails(id),
    };
    const screenplays = createScreenplayDocumentService({ documents: fixture.service, projects });
    const content = episodeScreenplayDocumentContentSchema.parse({
      title: '渡口',
      episodeNumber: 1,
      seasonNumber: 1,
      targetDurationSeconds: 600,
      audiencePromise: '最后一班船',
      entryState: '等待',
      exitState: '告别',
      nextQuestion: '走向哪里',
      episodeObjective: '作出选择',
      scenes: [
        {
          sceneKey: 'dock',
          heading: '外景 渡口 黄昏',
          interiorExterior: 'exterior',
          location: '渡口',
          timeOfDay: '黄昏',
          summary: '父女告别',
          objective: '告别',
          obstacle: '不舍',
          turn: '递出船票',
          outcome: '放手',
          entryText: '',
          exitText: '',
          productionNotes: '',
          storylineEventKeys: ['farewell'],
          elements: [
            { kind: 'action', text: '她握住船票，望向父亲，迟迟没有上船。' },
            {
              kind: 'dialogue',
              characterKey: 'father',
              deliveryIntent: '挽留',
              emotionalIntent: '不舍',
              text: '船快开了。',
            },
          ],
        },
      ],
    });
    const source = await fixture.service.commit({
      authorType: 'user',
      changeSet: {},
      changeSummary: '底稿',
      content,
      documentKey: 'episode:0001',
      documentType: 'episode_screenplay',
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    const input = {
      projectId: fixture.projectId,
      episodeNumber: 1,
      expectedCurrentVersionId: source.document.current.versionId,
      sceneKey: 'dock',
      elementIndex: 0,
      expectedText:
        content.scenes[0]!.elements[0]!.kind === 'action'
          ? content.scenes[0]!.elements[0]!.text
          : '',
      startOffset: 6,
      endOffset: 10,
      replacement: '低下头',
      idempotencyKey: randomUUID(),
    };
    const changed = await screenplays.editText(input);
    expect(changed.changed).toBe(true);
    expect(changed.document.current).toMatchObject({
      authorType: 'user',
      modelId: null,
      providerId: null,
      skillName: null,
      parentVersionId: input.expectedCurrentVersionId,
      versionNumber: 2,
      dependencies: source.document.current.dependencies,
    });
    const expected = structuredClone(content);
    expected.scenes[0]!.sceneRevision = 2;
    expected.scenes[0]!.elements[0] = {
      kind: 'action',
      text: input.expectedText.slice(0, 6) + '低下头' + input.expectedText.slice(10),
    };
    expect(changed.document.current.content).toEqual(expected);
    const restarted = createScreenplayDocumentService({ documents: fixture.service, projects });
    expect(await restarted.editText(input)).toEqual(changed);
    await expect(
      restarted.editText({ ...input, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const next = {
      ...input,
      expectedCurrentVersionId: changed.document.current.versionId,
      expectedText: expected.scenes[0]!.elements[0].text,
      startOffset: 0,
      endOffset: expected.scenes[0]!.elements[0].text.length,
      idempotencyKey: randomUUID(),
    };
    await expect(restarted.editText({ ...next, expectedText: '猜测的原文' })).rejects.toMatchObject(
      { code: 'CONFLICT' },
    );
    await expect(restarted.editText({ ...next, replacement: '' })).rejects.toThrow();
    const same = await restarted.editText({ ...next, replacement: next.expectedText });
    expect(same.changed).toBe(false);
    expect(await restarted.readVersions(fixture.projectId)).toHaveLength(2);
    expect(
      (await fixture.service.getVersion(fixture.projectId, input.expectedCurrentVersionId)).content,
    ).toEqual(content);
    const restoreInput = {
      projectId: fixture.projectId,
      episodeNumber: 1,
      versionId: input.expectedCurrentVersionId,
      expectedCurrentVersionId: changed.document.current.versionId,
      idempotencyKey: randomUUID(),
    };
    expect((await restarted.readVersion(restoreInput)).content).toEqual(content);
    await expect(
      restarted.readVersion({ ...restoreInput, episodeNumber: 2 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const restored = await restarted.restoreVersion(restoreInput);
    expect(restored.document.current).toMatchObject({
      authorType: 'user',
      parentVersionId: changed.document.current.versionId,
      versionNumber: 3,
      content,
      changeSet: { kind: 'restore-version', sourceVersionId: input.expectedCurrentVersionId },
    });
    expect(await restarted.restoreVersion(restoreInput)).toEqual(restored);
    await expect(
      restarted.restoreVersion({ ...restoreInput, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      (
        await restarted.restoreVersion({
          ...restoreInput,
          expectedCurrentVersionId: restored.document.current.versionId,
          idempotencyKey: randomUUID(),
        })
      ).changed,
    ).toBe(false);
    expect(await restarted.readVersions(fixture.projectId)).toHaveLength(3);
    expect(
      (
        await restarted.readVersion({
          ...restoreInput,
          versionId: changed.document.current.versionId,
        })
      ).content,
    ).toEqual(expected);
  });

  it('durably reuses unchanged versions without notifications and still enforces the expected head', async () => {
    const fixture = await createFixture();
    const input = {
      authorType: 'user' as const,
      changeSet: {},
      changeSummary: '建立底稿。',
      content: { title: '渡口来信' },
      documentKey: 'main',
      documentType: 'story_design' as const,
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      skipIfUnchanged: true,
    };
    const first = await fixture.service.commit(input);
    const same = {
      ...input,
      changeSummary: '声称扩写，但实际内容相同。',
      expectedCurrentVersionId: first.document.current.versionId,
      idempotencyKey: randomUUID(),
    };
    const unchanged = await fixture.service.commit(same);
    expect(unchanged).toEqual({ document: first.document, event: null, replayed: false });
    expect(fixture.notifications).toHaveLength(1);
    const changed = await fixture.service.commit({
      ...same,
      content: { title: '渡口的来信' },
      idempotencyKey: randomUUID(),
    });
    expect(changed.document.current.versionNumber).toBe(2);
    expect(await fixture.service.commit(same)).toEqual({ ...unchanged, replayed: true });
    await expect(
      fixture.service.commit({ ...same, content: { title: '渡口的来信' } }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Matching the newest content must not bypass a stale expected version.
    await expect(
      fixture.service.commit({
        ...same,
        content: changed.document.current.content,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(fixture.notifications).toHaveLength(2);
    expect(
      await fixture.service.listVersions(fixture.projectId, first.document.documentId),
    ).toHaveLength(2);
    expect(
      await fixture.service.getCurrentById(fixture.projectId, first.document.documentId),
    ).toEqual(changed.document);
  });

  it.each(['MiniMax/MiniMax-M3', 'ZHIPU/GLM-5.3-Flash', 'm'.repeat(240)])(
    'persists and replays a document with the public model identity %s',
    async (modelId) => {
      const fixture = await createFixture();
      const input = {
        authorType: 'agent' as const,
        changeSet: { operation: 'replace' },
        changeSummary: '记录实际创作模型。',
        content: { title: '渡口来信' },
        documentKey: 'main',
        documentType: 'story_design' as const,
        expectedCurrentVersionId: null,
        idempotencyKey: 'model-identity-write',
        modelId,
        projectId: fixture.projectId,
        providerId: 'bailian',
        skillName: 'original-series-development',
        skillVersion: '1',
      };
      const first = await fixture.service.write(input);
      expect(first.current.modelId).toBe(modelId);
      expect(await fixture.service.write(input)).toEqual(first);
      expect(
        await fixture.service.getCurrentByKey(fixture.projectId, 'story_design', 'main'),
      ).toEqual(first);
      expect(await fixture.service.listVersions(fixture.projectId, first.documentId)).toHaveLength(
        1,
      );
      await expect(
        fixture.service.write({ ...input, projectId: 'invalid/project' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'Project ID is invalid.' });
    },
  );

  it.each(['', '   ', 'm'.repeat(241)])(
    'rejects invalid model metadata without writing a document',
    async (modelId) => {
      const fixture = await createFixture();
      await expect(
        fixture.service.write({
          authorType: 'user',
          changeSet: {},
          changeSummary: '记录模型。',
          content: { title: '渡口来信' },
          documentKey: 'main',
          documentType: 'story_design',
          expectedCurrentVersionId: null,
          idempotencyKey: 'invalid-model-write',
          modelId,
          projectId: fixture.projectId,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', message: 'Model ID is invalid.' });
      expect(
        await fixture.service.getCurrentByKey(fixture.projectId, 'story_design', 'main'),
      ).toBeUndefined();
    },
  );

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

  it('rolls back every document when one write in a batch fails', async () => {
    const fixture = await createFixture();
    await expect(
      fixture.service.commitBatch([
        {
          authorType: 'user',
          changeSet: { operation: 'replace' },
          changeSummary: '建立项目简报。',
          content: { audience: '都市青年' },
          documentKey: 'main',
          documentType: 'project_brief',
          expectedCurrentVersionId: null,
          idempotencyKey: 'batch-brief-1',
          projectId: fixture.projectId,
        },
        {
          authorType: 'agent',
          changeSet: { operation: 'replace' },
          changeSummary: '建立第一集剧本。',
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
          idempotencyKey: 'batch-screenplay-1',
          projectId: fixture.projectId,
          skillName: 'screenplay-writing',
          skillVersion: '1',
        },
      ]),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
    await expect(
      fixture.service.getCurrentByKey(fixture.projectId, 'project_brief', 'main'),
    ).resolves.toBeUndefined();
  });
});

describe('formal story documents', () => {
  it('does not accept a premise-only edit as a replacement for a missing formal world', async () => {
    const fixture = await createFixture();
    const projects = {
      openProject: async (projectId: string): Promise<ProjectDetails> => {
        if (projectId !== fixture.projectId) throw new Error('Project was not found.');
        return projectDetails(projectId);
      },
      resolveProjectScope: fixture.resolveProjectScope,
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });
    const legacyStory = await fixture.service.write({
      authorType: 'agent',
      changeSet: { operation: 'replace' },
      changeSummary: '迁移旧版正式故事。',
      content: { ...storyContent(), world: null },
      documentKey: 'main',
      documentType: 'story_design',
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    await expect(stories.checkContinuity(fixture.projectId)).resolves.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({
          code: 'STORY_WORLD_MISSING',
          path: 'world',
          severity: 'error',
        }),
      ]),
      valid: false,
    });
    await expect(
      stories.patch({
        changeSummary: '把世界设定写进故事前提。',
        changes: { storyCore: { premise: '这是一段混入故事前提的世界设定。' } },
        documentId: legacyStory.documentId,
        expectedCurrentVersionId: legacyStory.current.versionId,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: '正式故事文档缺少世界设定。',
    });

    const repaired = await stories.patch({
      changeSummary: '补全正式世界设定。',
      changes: { world: storyContent().world },
      documentId: legacyStory.documentId,
      expectedCurrentVersionId: legacyStory.current.versionId,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    expect(repaired.document.current.content.world).toEqual(storyContent().world);
  });

  it('writes and patches immutable story versions with commit events and continuity gates', async () => {
    const fixture = await createFixture();
    const projects = {
      openProject: async (projectId: string): Promise<ProjectDetails> => {
        if (projectId !== fixture.projectId) throw new Error('Project was not found.');
        return projectDetails(projectId);
      },
      resolveProjectScope: fixture.resolveProjectScope,
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });

    await expect(stories.readContext(fixture.projectId)).resolves.toMatchObject({ story: null });
    await expect(stories.checkContinuity(fixture.projectId)).resolves.toMatchObject({
      checkedVersionId: null,
      issues: [{ code: 'STORY_DOCUMENT_MISSING' }],
      valid: false,
    });

    const firstWrite = {
      changeSummary: '建立单集原创故事。',
      content: storyContent(),
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    } as const;
    const first = await stories.write(firstWrite);
    expect(first).toMatchObject({
      document: {
        documentKey: 'main',
        documentType: 'story_design',
        current: { content: { title: '失落的一分钟' }, versionNumber: 1 },
      },
      event: {
        documentId: first.document.documentId,
        eventType: 'creative-document.committed',
        versionId: first.document.current.versionId,
        versionNumber: 1,
      },
      replayed: false,
    });
    await expect(stories.write(firstWrite)).resolves.toEqual({ ...first, replayed: true });

    const revised = await stories.patch({
      changeSummary: '改强结尾选择与末尾钩子。',
      changes: {
        completeStory: {
          episodeChanges: [
            {
              episodeNumber: 1,
              updates: { closingHook: '林钟师听见全城的钟同时敲下失而复得的第六十秒。' },
            },
          ],
        },
        storyCore: { centralConflict: { dilemma: '放下过去，还是让全城继续付出代价。' } },
        title: '第六十秒',
        world: { timeAndPlace: '当代架空城市，中央钟楼在午夜前成为唯一行动地点。' },
      },
      documentId: first.document.documentId,
      expectedCurrentVersionId: first.document.current.versionId,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    expect(revised.document).toMatchObject({
      documentId: first.document.documentId,
      current: {
        content: {
          completeStory: {
            episodes: [
              expect.objectContaining({
                closingHook: '林钟师听见全城的钟同时敲下失而复得的第六十秒。',
              }),
            ],
          },
          logline: storyContent().logline,
          storyCore: {
            centralConflict: {
              dilemma: '放下过去，还是让全城继续付出代价。',
              opposition: storyContent().storyCore.centralConflict.opposition,
            },
          },
          title: '第六十秒',
          world: {
            governingRules: storyContent().world.governingRules,
            timeAndPlace: '当代架空城市，中央钟楼在午夜前成为唯一行动地点。',
            worldPremise: storyContent().world.worldPremise,
          },
        },
        parentVersionId: first.document.current.versionId,
        versionNumber: 2,
      },
    });
    expect(revised.event).not.toBeNull();
    expect(first.event).not.toBeNull();
    expect(revised.event?.eventId).not.toBe(first.event?.eventId);
    const replacementEpisode = {
      ...storyContent().completeStory.episodes[0]!,
      closingHook: '林钟师走出钟楼，发现整座城市第一次听见完整的午夜钟声。',
      title: '完整午夜',
    };
    const replaced = await stories.patch({
      changeSummary: '整体替换逐集故事大纲。',
      changes: { completeStory: { episodes: [replacementEpisode] } },
      documentId: first.document.documentId,
      expectedCurrentVersionId: revised.document.current.versionId,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    expect(replaced.document.current).toMatchObject({
      content: {
        completeStory: {
          episodes: [{ closingHook: replacementEpisode.closingHook, title: '完整午夜' }],
        },
      },
      parentVersionId: revised.document.current.versionId,
      versionNumber: 3,
    });
    await expect(stories.checkContinuity(fixture.projectId)).resolves.toMatchObject({
      checkedVersionId: replaced.document.current.versionId,
      issues: [
        { code: 'CHARACTER_DOCUMENT_MISSING' },
        { code: 'CHARACTER_RELATIONSHIP_DOCUMENT_MISSING' },
      ],
      valid: false,
    });
    await expect(
      stories.patch({
        changeSummary: '基于过期版本修改。',
        changes: { title: '过期修改' },
        documentId: first.document.documentId,
        expectedCurrentVersionId: first.document.current.versionId,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('formal character documents', () => {
  it.each([
    'creative_document_versions',
    'creative_document_commits',
    'creative_document_outbox',
    'creative_document_command_receipts',
  ])('rolls back the entire character command when %s fails', async (table) => {
    for (const existing of [false, true]) {
      const fixture = await createCharacterCommandFixture();
      if (existing) await fixture.characters.write(fixture.input);
      const database = new Database(fixture.databasePath);
      try {
        const snapshot = () => ({
          heads: database
            .prepare(
              'SELECT document_id, current_version_id FROM creative_documents ORDER BY document_id',
            )
            .all(),
          counts: [
            'creative_document_versions',
            'creative_document_dependencies',
            'creative_document_commits',
            'creative_document_outbox',
            'creative_document_command_receipts',
          ].map((name) => database.prepare(`SELECT count(*) AS count FROM ${name}`).get()),
        });
        const before = snapshot();
        const notificationsBefore = fixture.notifications.length;
        const condition =
          table === 'creative_document_command_receipts'
            ? "NEW.operation = 'characters.write'"
            : "NEW.document_id IN (SELECT document_id FROM creative_documents WHERE document_type = 'character_relationships')";
        database.exec(`CREATE TRIGGER fail_character_command BEFORE INSERT ON ${table} WHEN ${condition}
            BEGIN SELECT RAISE(ABORT, 'injected character command failure'); END;`);
        const input = { ...fixture.input, idempotencyKey: randomUUID() };
        await expect(fixture.characters.write(input)).rejects.toMatchObject({
          code: 'INTERNAL_ERROR',
        });
        expect(snapshot()).toEqual(before);
        expect(fixture.notifications).toHaveLength(notificationsBefore);
        database.exec('DROP TRIGGER fail_character_command');
        await expect(fixture.characters.write(input)).resolves.toMatchObject({
          characters: { document: { current: { versionNumber: existing ? 2 : 1 } } },
          relationships: { document: { current: { versionNumber: existing ? 2 : 1 } } },
        });
      } finally {
        database.close();
      }
    }
  });

  it('preserves appearance fields and atomically validates character and relationship removals', async () => {
    const fixture = await createCharacterCommandFixture();
    const first = await fixture.characters.write(fixture.input);
    const cast = characterContent();
    const change = (changes: unknown) =>
      fixture.characters.write({
        ...fixture.input,
        content: undefined,
        changes: characterRevisionIntentSchema.parse(changes),
        idempotencyKey: randomUUID(),
      });
    const hair = await change({
      characters: [
        {
          characterKey: cast.characters[1]!.characterKey,
          updates: { appearance: { hairAndMakeup: '扎起头发' } },
        },
      ],
    });
    expect(
      characterDocumentContentSchema.parse(hair.characters.document.current.content).characters[1]!
        .appearance,
    ).toEqual({
      ...cast.characters[1]!.appearance,
      hairAndMakeup: '扎起头发',
    });
    expect(hair.relationships.document.current.content).toEqual(
      first.relationships.document.current.content,
    );
    const added = {
      ...cast.characters[1]!,
      characterKey: 'clerk',
      name: '售票员',
      role: 'supporting',
    };
    const edge = {
      ...cast.relationships[0]!,
      relationshipKey: 'lin_clerk',
      toCharacterKey: 'clerk',
    };
    const expanded = await change({ addedCharacters: [added], addedRelationships: [edge] });
    await expect(change({ removedRelationshipKeys: ['lin_clerk'] })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    const afterRejected = await fixture.service.getCurrentByKey(
      fixture.projectId,
      'character_relationships',
      'main',
    );
    expect(afterRejected?.current.versionId).toBe(
      expanded.relationships.document.current.versionId,
    );
    const removed = await change({ removedCharacterKeys: ['clerk'] });
    expect(removed.characters.document.current.content).toEqual(
      hair.characters.document.current.content,
    );
    expect(removed.relationships.document.current.content).toEqual(
      hair.relationships.document.current.content,
    );
    await expect(
      change({ removedCharacterKeys: [cast.characters[0]!.characterKey] }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    const current = await fixture.service.getCurrentByKey(
      fixture.projectId,
      'character_design',
      'main',
    );
    expect(current?.current.versionId).toBe(removed.characters.document.current.versionId);
  });

  it('replays original full and incremental intents after concurrent retries and later changes', async () => {
    const fixture = await createCharacterCommandFixture();
    const first = await fixture.characters.write(fixture.input);
    const cast = characterContent();
    const revision = {
      ...fixture.input,
      content: undefined,
      changes: characterRevisionIntentSchema.parse({
        addedCharacters: [
          { ...cast.characters[1]!, characterKey: 'clerk', name: '售票员', role: 'supporting' },
        ],
        addedRelationships: [
          { ...cast.relationships[0]!, relationshipKey: 'lin_clerk', toCharacterKey: 'clerk' },
        ],
      }),
      idempotencyKey: randomUUID(),
      expectedCharacterVersionId: first.characters.document.current.versionId,
      expectedRelationshipVersionId: first.relationships.document.current.versionId,
    };
    const [second, concurrent] = await Promise.all([
      fixture.characters.write(revision),
      fixture.characters.write(revision),
    ]);
    expect(concurrent.characters.document).toEqual(second.characters.document);
    expect(second.characters.document.current.content.characters).toHaveLength(3);
    await fixture.characters.write({
      ...fixture.input,
      idempotencyKey: randomUUID(),
      content: { ...cast, summary: '之后的独立修改。' },
    });
    const replay = await fixture.characters.write(revision);
    expect(replay).toEqual({
      characters: { ...second.characters, replayed: true },
      relationships: { ...second.relationships, replayed: true },
    });
    await expect(fixture.characters.write(fixture.input)).resolves.toEqual({
      characters: { ...first.characters, replayed: true },
      relationships: { ...first.relationships, replayed: true },
    });
    await expect(
      fixture.characters.write({ ...revision, changeSummary: '复用标识但改变意图。' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      fixture.characters.write({ ...revision, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      await fixture.service.listVersions(fixture.projectId, first.characters.document.documentId),
    ).toHaveLength(3);
  });

  it('writes character profiles and relationships as separate versions tied to the story', async () => {
    const fixture = await createFixture();
    const projects = {
      openProject: async (projectId: string): Promise<ProjectDetails> => {
        if (projectId !== fixture.projectId) throw new Error('Project was not found.');
        return projectDetails(projectId);
      },
      resolveProjectScope: fixture.resolveProjectScope,
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });
    const characters = createCharacterDocumentService({ documents: fixture.service, projects });
    const story = await stories.write({
      changeSummary: '建立单集原创故事。',
      content: storyContent(),
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    const committed = await characters.write({
      changeSummary: '建立核心人物与关系。',
      content: characterContent(),
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    expect(committed.characters.document).toMatchObject({
      current: { content: { characters: [{ name: '林钟' }, { name: '周岚' }] } },
      documentType: 'character_design',
    });
    expect(committed.relationships.document).toMatchObject({
      current: {
        content: { relationships: [{ relationshipKey: 'lin_zhou' }] },
        dependencies: [
          { targetVersionId: story.document.current.versionId },
          { targetVersionId: committed.characters.document.current.versionId },
        ],
      },
      documentType: 'character_relationships',
    });
    await expect(stories.readContext(fixture.projectId)).resolves.toMatchObject({
      characterRelationships: { documentType: 'character_relationships' },
      characters: { documentType: 'character_design' },
      story: { documentType: 'story_design' },
    });
    await expect(stories.checkContinuity(fixture.projectId)).resolves.toMatchObject({
      issues: [],
      valid: true,
    });
  });

  it('rejects an incomplete cast before writing either character document', async () => {
    const fixture = await createFixture();
    const projects = {
      openProject: async (projectId: string): Promise<ProjectDetails> => projectDetails(projectId),
      resolveProjectScope: fixture.resolveProjectScope,
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });
    const characters = createCharacterDocumentService({ documents: fixture.service, projects });
    await stories.write({
      changeSummary: '建立单集原创故事。',
      content: storyContent(),
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });

    await expect(
      characters.write({
        changeSummary: '提交不完整人物。',
        content: {
          ...characterContent(),
          characters: characterContent().characters.map((character) => ({
            ...character,
            role: 'supporting' as const,
          })),
        },
        expectedCharacterVersionId: null,
        expectedRelationshipVersionId: null,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      fixture.service.getCurrentByKey(fixture.projectId, 'character_design', 'main'),
    ).resolves.toBeUndefined();
    await expect(
      fixture.service.getCurrentByKey(fixture.projectId, 'character_relationships', 'main'),
    ).resolves.toBeUndefined();
  });
});

describe('formal episode storyline documents', () => {
  it('revises existing episodes before a long series is complete without changing other heads', async () => {
    const fixture = await createFixture();
    const projects = {
      resolveProjectScope: fixture.resolveProjectScope,
      openProject: async (projectId: string): Promise<ProjectDetails> => {
        const project = projectDetails(projectId);
        return {
          ...project,
          deliveryClassification: {
            ...project.deliveryClassification,
            structure: {
              kind: 'series',
              targetEpisodeCount: 80,
              targetEpisodeDurationSeconds: 180,
            },
          },
        };
      },
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });
    const characters = createCharacterDocumentService({ documents: fixture.service, projects });
    const storylines = createStorylineDocumentService({ documents: fixture.service, projects });
    const metadata = {
      changeSummary: '长剧回归测试。',
      modelId: 'test-model',
      projectId: fixture.projectId,
      providerId: 'test-provider',
      skillName: 'original-series-development' as const,
      skillVersion: '1',
    };
    const story = storyContent();
    await stories.write({
      ...metadata,
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      content: {
        ...story,
        completeStory: {
          ...story.completeStory,
          episodes: Array.from({ length: 80 }, (_, index) => ({
            ...story.completeStory.episodes[0]!,
            episodeNumber: index + 1,
          })),
          seasons: [{ ...story.completeStory.seasons![0]!, endEpisodeNumber: 80 }],
        },
      },
    });
    await characters.write({
      ...metadata,
      content: characterContent(),
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: randomUUID(),
    });
    const content = {
      summary: '前五集的连续事件。',
      events: Array.from({ length: 5 }, (_, index) => {
        const episodeNumber = index + 1;
        return storylineContent().events.map((event, eventIndex) => ({
          ...event,
          episodeNumber,
          eventKey: `${event.eventKey}_${String(episodeNumber)}`,
          predecessorEventKeys:
            eventIndex === 0
              ? index === 0
                ? []
                : [`open_clock_${String(index)}`]
              : [`clock_stops_${String(episodeNumber)}`],
        }));
      }).flat(),
    };
    const first = await storylines.write({
      ...metadata,
      skillName: 'episode-storyline',
      content,
      episodeNumbers: [1, 2, 3, 4, 5],
      expectedEpisodes: [1, 2, 3, 4, 5].map((episodeNumber) => ({
        episodeNumber,
        versionId: null,
      })),
      idempotencyKey: randomUUID(),
      mode: 'append',
    });
    const revision = {
      ...metadata,
      skillName: 'episode-storyline' as const,
      content: {
        ...content,
        events: content.events.map((event) =>
          event.eventKey === 'open_clock_2'
            ? { ...event, outcome: '他决定先公开证据，再拆除发条。' }
            : event,
        ),
      },
      episodeNumbers: [2],
      expectedEpisodes: [{ episodeNumber: 2, versionId: first[1]!.document.current.versionId }],
      idempotencyKey: randomUUID(),
      mode: 'revise' as const,
    };
    await expect(storylines.write(revision)).resolves.toMatchObject([
      {
        document: {
          documentKey: 'episode:0002',
          current: { versionNumber: 2, changeSet: { affectedEpisodeNumbers: [3, 4, 5] } },
        },
      },
    ]);
    const current = await storylines.read(fixture.projectId);
    expect(current).toHaveLength(5);
    for (const index of [0, 2, 3, 4]) expect(current[index]).toEqual(first[index]!.document);
    await expect(storylines.write(revision)).resolves.toMatchObject([
      {
        replayed: true,
        document: {
          current: { versionNumber: 2, changeSet: { affectedEpisodeNumbers: [3, 4, 5] } },
        },
      },
    ]);
    await expect(
      storylines.write({ ...revision, idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      storylines.write({
        ...revision,
        episodeNumbers: [6],
        expectedEpisodes: [{ episodeNumber: 6, versionId: null }],
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
    await expect(
      storylines.write({
        ...revision,
        content: {
          ...content,
          events: content.events.map((event) =>
            event.eventKey === 'open_clock_2'
              ? { ...event, predecessorEventKeys: ['missing_event'] }
              : event,
          ),
        },
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('atomically versions every episode against the formal story and character package', async () => {
    const fixture = await createFixture();
    const projects = {
      openProject: async (projectId: string): Promise<ProjectDetails> => {
        if (projectId !== fixture.projectId) throw new Error('Project was not found.');
        return projectDetails(projectId);
      },
      resolveProjectScope: fixture.resolveProjectScope,
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });
    const characters = createCharacterDocumentService({ documents: fixture.service, projects });
    const storylines = createStorylineDocumentService({ documents: fixture.service, projects });
    const story = await stories.write({
      changeSummary: '建立完整故事。',
      content: storyContent(),
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    const cast = await characters.write({
      changeSummary: '建立人物与关系。',
      content: characterContent(),
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    const firstInput = {
      changeSummary: '建立第一集事件因果链。',
      content: storylineContent(),
      episodeNumbers: [1],
      expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      mode: 'replace_all' as const,
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'episode-storyline' as const,
      skillVersion: '1',
    };
    const first = await storylines.write(firstInput);

    expect(first).toHaveLength(1);
    expect(first[0]?.document).toMatchObject({
      current: {
        content: {
          episodeNumber: 1,
          events: [{ eventKey: 'clock_stops' }, { eventKey: 'open_clock' }],
        },
        versionNumber: 1,
      },
      documentKey: 'episode:0001',
      documentType: 'episode_storyline',
    });
    expect(first[0]?.document.current.dependencies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ targetVersionId: story.document.current.versionId }),
        expect.objectContaining({
          targetVersionId: cast.characters.document.current.versionId,
        }),
        expect.objectContaining({
          targetVersionId: cast.relationships.document.current.versionId,
        }),
      ]),
    );
    await expect(storylines.read(fixture.projectId)).resolves.toMatchObject([
      { documentId: first[0]?.document.documentId },
    ]);
    await expect(stories.checkContinuity(fixture.projectId)).resolves.toMatchObject({
      knowledgeGraph: {
        causalEdges: 1,
        characterNodes: 2,
        coveredEpisodes: 1,
        eventNodes: 2,
        relationshipEdges: 1,
        status: 'ready',
        targetEpisodes: 1,
      },
      valid: true,
    });
    await expect(storylines.write(firstInput)).resolves.toMatchObject([{ replayed: true }]);
    const firstVersionId = first[0]?.document.current.versionId;
    if (firstVersionId === undefined) throw new Error('First storyline version is missing.');
    const revisedContent = storylineContent();
    revisedContent.events[1] = {
      ...revisedContent.events[1]!,
      outcome: '他看见发条中的记忆，并决定亲手终止全城的时间停摆。',
    };
    const revised = await storylines.write({
      changeSummary: '明确第一集结尾的主动选择。',
      content: revisedContent,
      episodeNumbers: [1],
      expectedEpisodes: [{ episodeNumber: 1, versionId: firstVersionId }],
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      mode: 'revise',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'episode-storyline',
      skillVersion: '1',
    });
    expect(revised[0]?.document.current).toMatchObject({
      changeSet: { episodeNumber: 1, kind: 'patch' },
      parentVersionId: firstVersionId,
      versionNumber: 2,
    });
    await expect(
      storylines.write({
        changeSummary: '基于过期版本覆盖故事线。',
        content: storylineContent(),
        episodeNumbers: [1],
        expectedEpisodes: [{ episodeNumber: 1, versionId: firstVersionId }],
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        mode: 'replace_all',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'episode-storyline',
        skillVersion: '1',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('formal episode screenplay documents', () => {
  it('persists intercut A-B-A scenes and preserves their production order and identities', async () => {
    const fixture = await createFixture();
    const project = projectDetails(fixture.projectId);
    const projects = {
      openProject: async (): Promise<ProjectDetails> => project,
      resolveProjectScope: fixture.resolveProjectScope,
    };
    const stories = createStoryDocumentService({ documents: fixture.service, projects });
    const characters = createCharacterDocumentService({ documents: fixture.service, projects });
    const storylines = createStorylineDocumentService({ documents: fixture.service, projects });
    const screenplays = createScreenplayDocumentService({
      documents: fixture.service,
      projects,
    });
    await stories.write({
      changeSummary: '建立完整故事。',
      content: storyContent(),
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    await characters.write({
      changeSummary: '建立人物与关系。',
      content: characterContent(),
      expectedCharacterVersionId: null,
      expectedRelationshipVersionId: null,
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
    });
    await storylines.write({
      changeSummary: '建立第一集事件因果链。',
      content: storylineContent(),
      episodeNumbers: [1],
      expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
      idempotencyKey: randomUUID(),
      modelId: 'mimo-v2.5-pro',
      mode: 'replace_all',
      projectId: fixture.projectId,
      providerId: 'xiaomi',
      skillName: 'episode-storyline',
      skillVersion: '1',
    });

    const base = screenplayDraft().scenes[0]!;
    const scenes = [
      { ...base, sceneKey: 'tower_start', storylineEventKeys: ['clock_stops'] },
      {
        ...base,
        sceneKey: 'street',
        storylineEventKeys: ['open_clock'],
        heading: '外景 · 钟楼街口 · 深夜',
        location: '钟楼街口',
        interiorExterior: 'exterior' as const,
      },
      { ...base, sceneKey: 'tower_return', storylineEventKeys: ['clock_stops'] },
    ];
    await screenplays.commit({
      content: { episodeNumber: 1, scenes },
      expectedCurrentVersionId: null,
      idempotencyKey: randomUUID(),
      instruction: '交替呈现场景，验证叙事顺序。',
      modelId: 'test',
      providerId: 'test',
      projectId: fixture.projectId,
      skillName: 'screenplay-writing',
      skillVersion: '1',
    });
    const reopened = createScreenplayDocumentService({ documents: fixture.service, projects });
    const [saved] = await reopened.read(fixture.projectId);
    expect(saved!.current.content.scenes).toMatchObject(scenes);
    expect(saved!.current.content.scenes.map((scene) => scene.location)).toEqual([
      '中央钟楼',
      '钟楼街口',
      '中央钟楼',
    ]);
    const source = await new CreativeProductionSourceService({
      documents: fixture.service,
      projects,
    }).read(fixture.projectId);
    expect(source!.source.scenes.map((scene) => scene.sceneKey)).toEqual(
      scenes.map((scene) => scene.sceneKey),
    );
  });
  it.each([false, true])(
    'versions literary scripts, supports many-to-many event mapping, and exposes quality ledgers (legacy production: %s)',
    async (legacyProduction) => {
      const fixture = await createFixture();
      const project = projectDetails(fixture.projectId);
      const projects = {
        openProject: async (): Promise<ProjectDetails> => project,
        resolveProjectScope: fixture.resolveProjectScope,
      };
      const stories = createStoryDocumentService({ documents: fixture.service, projects });
      const characters = createCharacterDocumentService({ documents: fixture.service, projects });
      const storylines = createStorylineDocumentService({ documents: fixture.service, projects });
      const screenplays = createScreenplayDocumentService({
        documents: fixture.service,
        projects,
      });
      const story = await stories.write({
        changeSummary: '建立完整故事。',
        content: storyContent(),
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
      });
      await characters.write({
        changeSummary: '建立人物与关系。',
        content: characterContent(),
        expectedCharacterVersionId: null,
        expectedRelationshipVersionId: null,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
      });
      await storylines.write({
        changeSummary: '建立第一集事件因果链。',
        content: storylineContent(),
        episodeNumbers: [1],
        expectedEpisodes: [{ episodeNumber: 1, versionId: null }],
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        mode: 'replace_all',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'episode-storyline',
        skillVersion: '1',
      });

      const draft = screenplayDraft();
      const firstInput = {
        content: draft,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        instruction: '完成第一集文学剧本。',
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'screenplay-writing' as const,
        skillVersion: '1',
      };
      await expect(
        screenplays.commit({
          ...firstInput,
          idempotencyKey: randomUUID(),
          content: {
            ...draft,
            scenes: [{ ...draft.scenes[0]!, storylineEventKeys: ['unknown_event'] }],
          },
        }),
      ).rejects.toThrow(/不存在的正式故事线事件/u);
      const first = await screenplays.commit(firstInput);
      const productionSource = new CreativeProductionSourceService({
        documents: fixture.service,
        projects,
      });
      const firstSource = await productionSource.read(fixture.projectId);
      expect(firstSource!.script.actionBlocks.map((block) => block.elementKind)).toEqual([
        'action',
        'performance',
      ]);
      expect(firstSource!.source.documents).toContainEqual({
        documentId: first.commit.document.documentId,
        documentType: 'episode_screenplay',
        versionId: first.commit.document.current.versionId,
      });
      await expect(screenplays.commit(firstInput)).resolves.toMatchObject({
        commit: { replayed: true },
        result: first.result,
      });
      expect(first.result).toMatchObject({
        changed: true,
        episodeNumber: 1,
        sceneCount: 1,
        version: 1,
      });
      const unchangedInput = {
        ...firstInput,
        expectedCurrentVersionId: first.commit.document.current.versionId,
        idempotencyKey: randomUUID(),
        instruction: '重复提交相同正文。',
      };
      const notificationsBefore = fixture.notifications.length;
      const unchanged = await screenplays.commit(unchangedInput);
      expect(unchanged).toMatchObject({
        commit: { document: first.commit.document, event: null, replayed: false },
        result: { changed: false, version: 1, committedAt: first.result.committedAt },
      });
      for (let attempt = 0; attempt < 4; attempt++)
        expect(
          await screenplays.commit({ ...unchangedInput, idempotencyKey: randomUUID() }),
        ).toMatchObject({
          result: { changed: false, version: 1 },
        });
      expect(fixture.notifications).toHaveLength(notificationsBefore);
      expect(await screenplays.readVersions(fixture.projectId)).toHaveLength(1);
      expect(first.commit.document.current).toMatchObject({
        content: {
          audiencePromise: storyContent().completeStory.episodes[0]?.openingHook,
          episodeNumber: 1,
          scenes: [
            {
              interiorExterior: 'interior',
              location: '中央钟楼',
              sceneKey: 'clock_reveal',
              objective: draft.scenes[0]!.objective,
              obstacle: draft.scenes[0]!.obstacle,
              turn: draft.scenes[0]!.turn,
              outcome: draft.scenes[0]!.outcome,
              storylineEventKeys: ['clock_stops', 'open_clock'],
              timeOfDay: '深夜',
            },
          ],
          seasonNumber: 1,
          status: 'formal',
        },
        dependencies: expect.arrayContaining([
          expect.objectContaining({ dependencyKind: 'derived_from_story' }),
          expect.objectContaining({ dependencyKind: 'realizes_storyline' }),
        ]),
        versionNumber: 1,
      });
      await expect(screenplays.checkQuality(fixture.projectId)).resolves.toMatchObject({
        coverage: { completedEpisodes: 1, targetEpisodes: 1 },
        findingCounts: { P0: 0 },
        ledgers: expect.arrayContaining([
          expect.objectContaining({ kind: 'information', sceneKey: 'clock_reveal' }),
          expect.objectContaining({ kind: 'character', sceneKey: 'clock_reveal' }),
        ]),
      });

      await stories.patch({
        changeSummary: '明确剧名。',
        changes: { title: '归还第六十秒' },
        documentId: story.document.documentId,
        expectedCurrentVersionId: story.document.current.versionId,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
      });
      await expect(screenplays.checkQuality(fixture.projectId)).resolves.toMatchObject({
        findings: expect.arrayContaining([
          expect.objectContaining({ code: 'SCREENPLAY_DEPENDENCY_STALE', severity: 'P0' }),
          expect.objectContaining({ code: 'SCREENPLAY_UPSTREAM_DEPENDENCY_STALE', severity: 'P0' }),
        ]),
        status: 'blocked',
      });

      await expect(productionSource.read(fixture.projectId)).rejects.toThrow('来源已经变化');
      // Review in dependency order; rebinding only the screenplay must not hide old sources.
      const currentCast = await fixture.service.getCurrentByKey(
        fixture.projectId,
        'character_design',
        'main',
      );
      const currentRelationships = await fixture.service.getCurrentByKey(
        fixture.projectId,
        'character_relationships',
        'main',
      );
      await characters.write({
        changeSummary: '复核剧名变更，保留人物与关系。',
        content: characterContent(),
        expectedCharacterVersionId: currentCast!.current.versionId,
        expectedRelationshipVersionId: currentRelationships!.current.versionId,
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'character-refinement',
        skillVersion: '1',
      });
      const currentLine = await fixture.service.getCurrentByKey(
        fixture.projectId,
        'episode_storyline',
        episodeDocumentKey(1),
      );
      await storylines.write({
        changeSummary: '复核新来源，保留事件。',
        content: storylineContent(),
        episodeNumbers: [1],
        expectedEpisodes: [{ episodeNumber: 1, versionId: currentLine!.current.versionId }],
        idempotencyKey: randomUUID(),
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'episode-storyline',
        skillVersion: '1',
        mode: 'replace_all',
      });

      const second = await screenplays.commit({
        content: draft,
        expectedCurrentVersionId: first.commit.document.current.versionId,
        idempotencyKey: randomUUID(),
        instruction: '同步最新故事版本，保留已确认场景。',
        modelId: 'mimo-v2.5-pro',
        projectId: fixture.projectId,
        providerId: 'xiaomi',
        skillName: 'screenplay-writing',
        skillVersion: '1',
      });
      expect(second.result.version).toBe(2);
      expect(second.result.changed).toBe(true);
      const firstContent = episodeScreenplayDocumentContentSchema.parse(
        first.commit.document.current.content,
      );
      const secondContent = episodeScreenplayDocumentContentSchema.parse(
        second.commit.document.current.content,
      );
      expect(
        firstContent.scenes[0]!.elements.every((element) => element.elementId !== undefined),
      ).toBe(true);
      expect(secondContent.scenes[0]!.elements.map((element) => element.elementId)).toEqual(
        firstContent.scenes[0]!.elements.map((element) => element.elementId),
      );
      await expect(screenplays.commit(unchangedInput)).resolves.toEqual({
        ...unchanged,
        commit: { ...unchanged.commit, replayed: true },
      });
      await expect(screenplays.commit(firstInput)).resolves.toEqual({
        ...first,
        commit: { ...first.commit, replayed: true },
      });
      await expect(screenplays.readVersions(fixture.projectId)).resolves.toMatchObject([
        { episodeNumber: 1, versionNumber: 2 },
        { episodeNumber: 1, versionNumber: 1 },
      ]);
      const splitScene = {
        ...draft.scenes[0]!,
        sceneKey: 'clock_entry',
        storylineEventKeys: ['clock_stops'],
        objective: '先进入钟室寻找停摆原因。',
        obstacle: '铁门被倒转的齿轮卡住。',
        turn: '铜钥匙发烫，卡住的铁门松开。',
        outcome: '林钟推开门，尚未接触发条。',
        entryText: '林钟被拦在铁门外。',
        exitText: '铁门打开。',
        summary: '钥匙使他得以进入钟室。',
        elements: [
          { kind: 'action' as const, text: '林钟用肩膀顶住铁门。铜钥匙发烫，门缝逐渐扩大。' },
        ],
      };
      const legacyScene = { ...draft.scenes[0]! };
      delete legacyScene.objective;
      delete legacyScene.obstacle;
      delete legacyScene.turn;
      delete legacyScene.outcome;
      await screenplays.commit({
        ...firstInput,
        content: { ...draft, scenes: [splitScene, legacyScene] },
        expectedCurrentVersionId: second.commit.document.current.versionId,
        idempotencyKey: randomUUID(),
        instruction: '拆出进入钟室的过程，保留原场内设计。',
      });
      const reopened = createScreenplayDocumentService({ documents: fixture.service, projects });
      const [persisted] = await reopened.read(fixture.projectId);
      expect(persisted!.current.content.scenes.map((scene) => scene.sceneRevision)).toEqual([1, 1]);
      expect(persisted?.current.content.scenes).toMatchObject([
        splitScene,
        {
          objective: draft.scenes[0]!.objective,
          obstacle: draft.scenes[0]!.obstacle,
          turn: draft.scenes[0]!.turn,
          outcome: draft.scenes[0]!.outcome,
        },
      ]);
      const revised = await reopened.editText({
        projectId: fixture.projectId,
        episodeNumber: 1,
        sceneKey: 'clock_entry',
        elementIndex: 0,
        expectedCurrentVersionId: persisted!.current.versionId,
        expectedText: splitScene.elements[0]!.text,
        startOffset: 0,
        endOffset: splitScene.elements[0]!.text.length,
        replacement: '林钟以肩抵门。铜钥匙发烫，门缝渐渐扩大。',
        idempotencyKey: randomUUID(),
      });
      expect(revised.document.current.content.scenes.map((scene) => scene.sceneRevision)).toEqual([
        2, 1,
      ]);
      expect(revised.document.current.content.scenes[1]).toEqual(
        persisted!.current.content.scenes[1],
      );
      expect(revised.document.current.content.scenes[0]!.elements[0]!.elementId).toBe(
        persisted!.current.content.scenes[0]!.elements[0]!.elementId,
      );
      if (legacyProduction) {
        // Emulate an immutable pre-element-identity database without changing production readers.
        const database = new Database(fixture.databasePath);
        try {
          const documents = await reopened.read(fixture.projectId);
          for (const document of documents) {
            const content = structuredClone(document.current.content);
            for (const scene of content.scenes) {
              delete scene.sceneRevision;
              for (const element of scene.elements) delete element.elementId;
            }
            database
              .prepare(
                'UPDATE creative_document_versions SET content_json = ? WHERE version_id = ?',
              )
              .run(JSON.stringify(content), document.current.versionId);
          }
        } finally {
          database.close();
        }
      }
      await verifyCanonicalDirecting(fixture, productionSource, reopened);
    },
  );
});

async function verifyCanonicalDirecting(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  productionSource: CreativeProductionSourceService,
  screenplays: ReturnType<typeof createScreenplayDocumentService>,
) {
  const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
  const projectDatabase = new Database(fixture.databasePath);
  try {
    projectDatabase
      .prepare(
        'INSERT INTO project_metadata (project_id, name, status, format_version, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(fixture.projectId, '正式剧本制作回归', 'active', 1, '2026-09-07T00:00:00.000Z');
  } finally {
    projectDatabase.close();
  }
  const workspace = await createWorkspaceProjectService({
    logger,
    workspaceRoot: path.dirname(fixture.databasePath),
  });
  const library = createDirectingKnowledgeLibraryService({
    logger,
    workspaceRoot: path.dirname(fixture.databasePath),
  });
  const rejectLegacy = async () => {
    throw new Error('Canonical production must not read old releases.');
  };
  const service = new DirectingPlansService({
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes: { resolveProjectScope: fixture.resolveProjectScope },
    creativeSource: productionSource,
    deliveryBriefs: { get: rejectLegacy },
    directingBindings: {
      get: async () => ({
        currentBindingVersionId: null,
        items: [],
        projectId: fixture.projectId,
        state: 'empty',
      }),
    },
    directingKnowledge: library,
    scriptReleases: { get: rejectLegacy },
    structuredScripts: { get: rejectLegacy },
    visualBibles: { get: rejectLegacy },
    worldState: { getWorldState: rejectLegacy },
  });
  try {
    const productionDesigns = createProductionDesignDocumentService({ documents: fixture.service });
    const [formalScreenplay] = await screenplays.read(fixture.projectId);
    const firstScene = formalScreenplay!.current.content.scenes[0]!;
    const designMetadata = (expectedCurrentVersionId: string | null) => ({
      projectId: fixture.projectId,
      expectedCurrentVersionId,
      idempotencyKey: randomUUID(),
      changeSummary: '保存场景制作设计',
      providerId: 'test-provider',
      modelId: 'test-model',
      skillName: 'scene-production' as const,
      skillVersion: '2',
    });
    const locationFields = {
      locationName: firstScene.location,
      description: '砖砌钟室，铁门与维修通道相接。',
      architecture: '钟塔底部的拱顶砖房',
      materials: ['青砖', '生锈铁件'],
      palette: ['灰青', '暗铜'],
      spatialLayout: '铁门在南侧，钟体在北侧，东侧留出维修通道。',
      entrances: ['南侧铁门'],
      sightlines: ['从门口可见主齿轮'],
      lightingRules: '北侧高窗为主要日光入口',
      environmentRules: '地面保持干燥，机械持续低鸣',
      immutableConstraints: ['南门北钟的固定关系'],
      unresolvedFacts: ['尺寸未测量'],
    };
    const locationSaved = await productionDesigns.write({
      ...designMetadata(null),
      ...locationFields,
      kind: 'location',
    });
    const propFields = {
      propName: '铜钥匙',
      description: '原文开门时发烫的铜钥匙。',
      form: '细长匙杆与圆形匙柄',
      materials: ['铜'],
      palette: ['暗铜'],
      markings: ['圆形匙柄'],
      scaleReference: '可以握在一只手中',
      function: '开启钟室铁门',
      defaultCondition: '表面磨旧',
      immutableConstraints: ['保留匙柄圆孔'],
      unresolvedFacts: [],
    };
    const propSaved = await productionDesigns.write({
      ...designMetadata(locationSaved.document.current.versionId),
      ...propFields,
      kind: 'prop',
    });
    const sceneSaved = await productionDesigns.write({
      ...designMetadata(propSaved.document.current.versionId),
      kind: 'scene_state',
      episodeNumber: 1,
      sceneKey: firstScene.sceneKey,
      lighting: '高窗光线照亮门缝',
      weather: '无雨',
      setDressingChanges: [],
      characterStates: [],
      unresolvedFacts: [],
      propStates: [
        {
          propName: '铜钥匙',
          entryPosition: '林钟手中',
          entryHolderCharacterKey: null,
          entryCondition: '温度正常',
          exitPosition: '林钟手中',
          exitHolderCharacterKey: null,
          exitCondition: '发烫',
          changeEvidence: '正文写明铜钥匙发烫、门缝扩大。',
        },
      ],
    });
    const source = (await productionSource.read(fixture.projectId))!;
    expect(source.script.scenes[0]?.productionDesign).toMatchObject({
      stateFreshness: 'current',
      sceneState: { lighting: '高窗光线照亮门缝' },
      props: [{ propName: '铜钥匙' }],
    });
    expect(
      source.world.entities.some(
        (entity) => entity.entityTypeId === 'nos.core.prop' && entity.displayName === '铜钥匙',
      ),
    ).toBe(true);
    const unusedProp = await productionDesigns.write({
      ...designMetadata(sceneSaved.document.current.versionId),
      ...propFields,
      propName: '备用螺丝',
      kind: 'prop',
    });
    const afterUnused = (await productionSource.read(fixture.projectId))!;
    for (const scene of source.script.scenes)
      expect(sameCreativeScene(source.source, afterUnused.source, scene.scriptSceneId)).toBe(true);
    expect(afterUnused.world.entities.some((entity) => entity.displayName === '备用螺丝')).toBe(
      false,
    );
    const initial = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: null,
    });
    expect(initial.upstream).toMatchObject({
      scriptReleaseId: null,
      visualBibleReleaseId: null,
      creativeSource: { fingerprint: afterUnused.source.fingerprint },
    });
    expect(initial.scenes.map((scene) => scene.scene)).toMatchObject([
      { episodeNumber: 1, sceneNumber: 1, sceneKey: 'clock_entry' },
      { episodeNumber: 1, sceneNumber: 2, sceneKey: 'clock_reveal' },
    ]);
    const characterId = source.world.entities.find(
      (entity) => entity.entityTypeId === 'nos.core.character',
    )!.storyEntityId;
    const profile = await service.createProfile({
      projectId: fixture.projectId,
      idempotencyKey: randomUUID(),
      reason: '保存正式剧本的导演策略。',
      upstream: initial.upstream!,
      draft: {
        directingProfileId: randomUUID(),
        expectedCurrentVersionId: null,
        allowedTechniqueConceptIds: [],
        forbiddenTechniqueConceptIds: [],
        audienceRelationship: 'intimate',
        continuityStrategy: 'classical',
        narrativePov: 'single_character',
        pointOfViewCharacterIds: [characterId],
        performancePrinciples: ['让选择通过实际动作兑现。'],
        rhythmStrategy: '进入钟室后放慢，决定兑现时保持动作完整。',
        soundPrinciples: ['钥匙触碰与呼吸可辨。'],
        visualPrinciples: ['保留铁门与发条的空间联系。'],
      },
    });
    expect(
      profile.dependencies.some((dependency) => dependency.dependencyKind === 'creative_source'),
    ).toBe(true);
    for (const item of initial.scenes) {
      const scene = item.scene;
      const content = source.script.scenes.find(
        (item) => item.scriptSceneId === scene.scriptSceneId,
      )!;
      const analysis = await service.createAnalysis({
        projectId: fixture.projectId,
        idempotencyKey: randomUUID(),
        reason: '把本场实际目标落入戏剧分析。',
        draft: {
          directingProfileVersionId: profile.directingProfileVersionId,
          expectedCurrentVersionId: null,
          sceneDramaticAnalysisId: randomUUID(),
          sceneRef: { scriptSceneId: scene.scriptSceneId, version: scene.version },
          audienceInformation: [],
          prohibitedEarlyDisclosurePropositionIds: [],
          requiredDialogueLineIds: scene.dialogueLineIds,
          pointOfViewCharacterIds: [characterId],
          objective: content.objective!,
          conflict: content.obstacle!,
          exitState: content.exitText,
          mustPreserve: ['保留已写明的铜钥匙与动作顺序。'],
          valueShift: { from: content.entryText, to: content.exitText },
          beatAnalyses: source.script.scriptBeats
            .filter((beat) => beat.scriptSceneId === scene.scriptSceneId)
            .map((beat) => ({
              scriptBeatId: beat.scriptBeatId,
              objective: content.objective!,
              conflict: content.obstacle!,
              audienceIntent: 'anticipate' as const,
              performanceActions: ['完成正文动作'],
              strategy: '让动作结果带出决定。',
              subtext: '不舍但愿意承担代价。',
              turningPoint: content.turn!,
            })),
        },
      });
      expect(analysis.creativeSource?.fingerprint).toBe(afterUnused.source.fingerprint);
      const anchor = randomUUID();
      const staging = await service.createStaging({
        projectId: fixture.projectId,
        idempotencyKey: randomUUID(),
        reason: '建立可追溯的文字调度。',
        visualBibleReleaseId: null,
        draft: {
          expectedCurrentVersionId: null,
          sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
          stagingPlanId: randomUUID(),
          spatialAxis: '铁门与发条之间保持明确的行动方向。',
          movements: [],
          participants: [
            {
              storyEntityId: characterId,
              entryAnchorId: anchor,
              exitAnchorId: anchor,
              initialFacing: 'scene_front',
              finalFacing: 'scene_front',
              initialEyelineTargetEntityId: null,
            },
          ],
          spatialAnchors: [
            {
              anchorKind: 'zone',
              label: '人物操作区',
              spatialAnchorId: anchor,
              storyEntityId: characterId,
            },
            {
              anchorKind: 'entry',
              label: '铁门',
              spatialAnchorId: randomUUID(),
              storyEntityId: null,
            },
          ],
        },
      });
      await service.createCoverage({
        projectId: fixture.projectId,
        idempotencyKey: randomUUID(),
        reason: '保护正文动作、对白与表演。',
        draft: {
          coveragePlanId: randomUUID(),
          expectedCurrentVersionId: null,
          sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
          stagingPlanVersionId: staging.stagingPlanVersionId,
          editorialRiskNotes: ['不可省去决定兑现的表演动作。'],
          coverageUnits: [
            {
              coverageUnitId: randomUUID(),
              alternativeStrategy: null,
              continuityProtections: ['action', 'axis'],
              coverageType: 'master',
              coveredActionBlockIds: scene.actionBlockIds,
              coveredDialogueLineIds: scene.dialogueLineIds,
              coveredScriptBeatIds: scene.scriptBeatIds,
              performanceActions: ['保留原文顺序'],
              purpose: '完整保护本场行动和表演。',
              required: true,
            },
          ],
        },
      });
    }
    const workspace = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: null,
    });
    expect(workspace.scenes.map((scene) => scene.freshness.freshness)).toEqual(['fresh', 'fresh']);
    const directing = await service.getSceneDirectingAgentContext(
      fixture.projectId,
      initial.scenes[1]!.scene.scriptSceneId,
    );
    const compiled = JSON.parse(
      compileSceneDirectingContext({ instruction: '保留本场动作和表演顺序。', source: directing })
        .contextJson,
    );
    expect(
      compiled.scene.actionBlocks.some(
        (block: { elementKind: string }) => block.elementKind === 'performance',
      ),
    ).toBe(true);
    expect(compiled.scene.objective).toBe(source.script.scenes[1]!.objective);
    const shots = new ShotContractsService({
      clock: { now: () => new Date().toISOString() },
      idGenerator: { generate: randomUUID },
      logger,
      projectScopes: { resolveProjectScope: fixture.resolveProjectScope },
      creativeSource: productionSource,
      directingPlans: service,
      directingKnowledge: library,
      deliveryBriefs: { get: rejectLegacy },
      visualBibles: { get: rejectLegacy },
    });
    const shotContext = await shots.getSceneShotAgentContext(
      fixture.projectId,
      initial.scenes[1]!.scene.scriptSceneId,
    );
    const shotCompiled = compileSceneShotContext({
      instruction: '将人物兑现选择的动作设计成镜头。',
      source: shotContext,
    });
    expect(shotCompiled.references.subjects[0]!.storyEntityId).toBe(characterId);
    expect(
      JSON.parse(shotCompiled.contextJson).scene.scriptElements.some(
        (block: { elementKind: string }) => block.elementKind === 'performance',
      ),
    ).toBe(true);
    const [document] = await screenplays.read(fixture.projectId);
    const action = document!.current.content.scenes[0]!.elements[0]!;
    const text = action.kind === 'performance' ? action.note : action.text;
    await screenplays.editText({
      projectId: fixture.projectId,
      episodeNumber: 1,
      sceneKey: 'clock_entry',
      elementIndex: 0,
      expectedCurrentVersionId: document!.current.versionId,
      expectedText: text,
      startOffset: 0,
      endOffset: text.length,
      replacement: `${text}他站稳后继续推门。`,
      idempotencyKey: randomUUID(),
    });
    const changed = await service.getWorkspace({
      projectId: fixture.projectId,
      scriptSceneId: null,
    });
    expect(changed.currentProfile?.directingProfileVersionId).toBe(
      profile.directingProfileVersionId,
    );
    expect(changed.freshness.freshness).toBe('fresh');
    expect(changed.scenes.map((scene) => scene.freshness.freshness)).toEqual(['stale', 'fresh']);
    expect(changed.scenes[1]!.dramaticAnalysis).toEqual(workspace.scenes[1]!.dramaticAnalysis);
    const unaffectedShots = await shots.getSceneShotAgentContext(
      fixture.projectId,
      initial.scenes[1]!.scene.scriptSceneId,
    );
    expect(unaffectedShots.directing.scene.scene).toEqual(shotContext.directing.scene.scene);
    expect(
      unaffectedShots.directing.script.actionBlocks.filter((block) =>
        unaffectedShots.directing.scene.scene.actionBlockIds.includes(block.scriptActionBlockId),
      ),
    ).toEqual(
      shotContext.directing.script.actionBlocks.filter((block) =>
        shotContext.directing.scene.scene.actionBlockIds.includes(block.scriptActionBlockId),
      ),
    );
    const staleStateSource = (await productionSource.read(fixture.projectId))!;
    expect(staleStateSource.script.scenes[0]?.productionDesign).toMatchObject({
      stateFreshness: 'stale',
      sceneState: null,
    });
    const propChanged = await productionDesigns.write({
      ...designMetadata(unusedProp.document.current.versionId),
      ...propFields,
      markings: ['匙柄双重圆孔'],
      kind: 'prop',
    });
    // Rebind the stale state to this explicit new screenplay version, then change only that prop.
    const restoredState = await productionDesigns.write({
      ...productionSceneStateFieldsSchema
        .strip()
        .parse(sceneSaved.document.current.content.sceneStates[0]),
      ...designMetadata(propChanged.document.current.versionId),
      kind: 'scene_state',
    });
    const beforePropEdit = (await productionSource.read(fixture.projectId))!;
    await productionDesigns.write({
      ...designMetadata(restoredState.document.current.versionId),
      ...propFields,
      defaultCondition: '局部铜绿',
      kind: 'prop',
    });
    const afterPropEdit = (await productionSource.read(fixture.projectId))!;
    expect(
      sameCreativeScene(
        beforePropEdit.source,
        afterPropEdit.source,
        initial.scenes[0]!.scene.scriptSceneId,
      ),
    ).toBe(false);
    expect(
      sameCreativeScene(
        beforePropEdit.source,
        afterPropEdit.source,
        initial.scenes[1]!.scene.scriptSceneId,
      ),
    ).toBe(true);
    expect(
      (await service.getWorkspace({ projectId: fixture.projectId, scriptSceneId: null })).scenes[1]
        ?.freshness.freshness,
    ).toBe('fresh');
  } finally {
    await library.close();
    await workspace.close();
  }
}

async function createCharacterCommandFixture() {
  const fixture = await createFixture();
  const projects = {
    resolveProjectScope: fixture.resolveProjectScope,
    openProject: async (projectId: string) => projectDetails(projectId),
  };
  const metadata = {
    changeSummary: '人物命令回归测试。',
    idempotencyKey: randomUUID(),
    modelId: 'test-model',
    projectId: fixture.projectId,
    providerId: 'test-provider',
    skillName: 'original-series-development' as const,
    skillVersion: '1',
  };
  await createStoryDocumentService({ documents: fixture.service, projects }).write({
    ...metadata,
    content: storyContent(),
    expectedCurrentVersionId: null,
  });
  return {
    ...fixture,
    characters: createCharacterDocumentService({ documents: fixture.service, projects }),
    input: { ...metadata, idempotencyKey: randomUUID(), content: characterContent() },
  };
}

async function createFixture(): Promise<{
  readonly notifications: (readonly CreativeDocumentCommittedEvent[])[];
  readonly databasePath: string;
  readonly projectId: string;
  readonly resolveProjectScope: (projectId: string) => Promise<{
    readonly projectId: string;
    readonly projectRoot: string;
  }>;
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
  const notifications: (readonly CreativeDocumentCommittedEvent[])[] = [];
  const resolveProjectScope = async (requestedProjectId: string) => {
    if (requestedProjectId !== projectId) throw new Error('Project was not found.');
    return { projectId, projectRoot };
  };
  return {
    databasePath,
    notifications,
    projectId,
    resolveProjectScope,
    service: createCreativeDocumentService({
      projectScopes: { resolveProjectScope },
      onCommitted: (events) => notifications.push(events),
    }),
  };
}

function projectDetails(projectId: string): ProjectDetails {
  return {
    createdAt: '2026-09-03T00:00:00.000Z',
    creationSource: 'blank',
    deliveryClassification: {
      aspectRatio: '9:16',
      contentFormTermId: 'nos.delivery.form.dynamic_comic',
      createdAt: '2026-09-03T00:00:00.000Z',
      createdBy: 'user',
      deliveryClassificationVersionId: randomUUID(),
      language: 'zh-CN',
      primaryPlatform: 'douyin',
      privacy: 'cloud-allowed',
      projectId,
      provenance: 'user-confirmed',
      quality: 'standard',
      reason: '原创单集测试。',
      reviewStatus: 'accepted',
      rights: 'original',
      structure: { kind: 'single', targetDurationSeconds: 180 },
      version: 1,
      vocabularyReleaseId: 'nos.core.creative:v1',
    },
    formatVersion: 1,
    name: '第六十秒',
    projectId,
    status: 'active',
  };
}

function storyContent(): StoryDocumentWriteContent {
  return {
    completeStory: {
      causalSpine: {
        causalChain: [
          { cause: '全城的钟每夜同时停顿一分钟。', effect: '林钟师发现客人们丢失了相同的记忆。' },
          { cause: '林钟师追查停顿的机械声。', effect: '他找到父亲留下的中央钟室钥匙。' },
          {
            cause: '他用钥匙打开被封闭的钟室。',
            effect: '他必须在保留父亲记忆与归还全城时间之间选择。',
          },
        ],
        setupPayoffs: [
          {
            introducedInEpisode: 1,
            payoff: '钥匙打开中央钟室，迫使他面对真相。',
            payoffEpisode: 1,
            setup: '林钟师一直随身带着父亲的旧钥匙。',
          },
        ],
        storyTruth:
          '父亲曾为保住儿子最后一段童年记忆，让中央钟每天从全城借走一分钟；这份爱逐渐变成所有人的缺口。',
      },
      ending: {
        centralQuestionAnswer: '林钟师选择让时间重新属于每个人，而不是独占父亲留下的记忆。',
        cost: '他永久失去了父亲陪他修钟的最后一分钟记忆。',
        finalState: '全城的钟重新连续走动，林钟师开始用当下的生活继续纪念父亲。',
        protagonistChoice: '他亲手拆下保存私人记忆的发条，把被借走的时间归还全城。',
        relationshipOutcome: '他不再把父亲当成必须占有的过去，而是接受那段关系已经完成。',
      },
      episodes: [
        {
          closingHook: '全城的钟恢复走动，林钟师却已听不见父亲的声音。',
          complication: '每次他靠近真相，自己对父亲的记忆就更鲜明，放手也更困难。',
          decision: '林钟师决定拆下发条，不再让全城为他的私人记忆付出代价。',
          episodeGoal: '林钟师要在下一次停顿前找出全城失时的原因。',
          episodeNumber: 1,
          openingHook: '午夜到来，全城所有钟同时停了一分钟。',
          revelation: '林钟师发现中央钟里存着父亲留下的最后一分钟记忆。',
          stateChange: '他从拼命保留过去，转为主动承担失去并归还全城的时间。',
          synopsis:
            '全城每夜同时失去一分钟，林钟师从客人的记忆缺口追到中央钟室。他发现父亲为留住一段爱而让全城代为付费，最终亲手拆下发条，归还时间并承受忘记父亲的代价。',
          title: '失时',
        },
      ],
      seasons: [
        {
          centralConflict: '林钟必须在保留私人记忆与归还公共时间之间持续作出选择。',
          climax: '第一集结尾，林钟亲手拆下保存父亲记忆的发条。',
          endEpisodeNumber: 1,
          endingState: '全城时间恢复连续流动，林钟接受父亲的记忆无法继续被占有。',
          nextSeasonHook: null,
          seasonGoal: '查明全城失时的真相，并让公共时间重新属于每个人。',
          seasonNumber: 1,
          startEpisodeNumber: 1,
          title: '归还时间',
        },
      ],
      synopsis:
        '林钟师发现全城每夜都会丢失同一分钟与相关记忆。他沿着钟表的异常声追到父亲封存的中央钟室，看见父亲为保住两人最后一段回忆，让整座城市持续付出时间。在留住父亲与归还全城之间，他选择拆掉发条，失去那段记忆，也让所有钟重新向前。',
    },
    logline: '一名修表师必须在留住亡父最后一分钟记忆与归还全城被偷走的时间之间做出选择。',
    storyCore: {
      centralConflict: {
        dilemma: '留住父亲，还是归还全城的时间。',
        opposition: '中央钟将他的爱与全城的损失绑在一起。',
      },
      dramaticQuestion: '林钟师能否接受失去，让时间重新属于每个人？',
      emotionalPromise: {
        audienceExperience: '在悬疑倒计时中经历一次关于爱与放手的选择。',
        endingDirection: '以主动牺牲完成情感释放。',
      },
      premise: '在一座每天丢失一分钟的城市，修表师发现被偷走的时间藏着亡父留给他的记忆。',
      protagonistDrive: {
        externalGoal: '找出全城钟表停顿的原因并修复它。',
        innerNeed: '接受爱不需要通过永久占有记忆来证明。',
        role: '对时间异常最敏感的年轻修表师。',
      },
      stakes: {
        personal: '他可能永久失去父亲的最后记忆。',
        relational: '他与城市中每个被偷走时间的人站在对立面。',
        wider: '整座城市的记忆和时间将继续崩解。',
      },
      storyEngine: {
        escalationPattern: '每次停顿都夺走更重要的记忆，也让父亲的形象更清晰。',
        recurringMechanism: '修复一枚异常钟表，就揭开一段被偷走的时间。',
      },
      thematicArgument: {
        counterPosition: '只要记忆不消失，失去的人就仍然属于自己。',
        position: '爱的价值在于改变当下，不在于永久占有过去。',
        transformation: '林钟师从守住记忆转为承受遗忘，并选择继续生活。',
      },
    },
    themeDirection: '爱与放手：真正的纪念不是让世界为私人记忆付费。',
    title: '失落的一分钟',
    world: {
      governingRules: [
        '中央钟每天午夜从全城借走一分钟。',
        '被借走的时间会连同其中发生的记忆一起消失。',
      ],
      timeAndPlace: '当代架空城市，以中央钟楼和林钟师的钟表铺为核心地点。',
      worldPremise: '城市的公共时间被一枚保存私人记忆的发条持续侵占。',
    },
  };
}

function characterContent(): MainAgentCharacterDesignContent {
  const episodeState = {
    action: '进入中央钟室追查真相。',
    consequence: '被迫面对记忆的代价。',
    episodeNumber: 1,
    knownFacts: ['全城的钟会在午夜同时停摆。'],
    mistakenBeliefs: [],
    relationshipPosition: '彼此隐瞒核心动机。',
    resistance: '不愿相信对方会承担代价。',
    resources: ['中央钟室钥匙。'],
    trigger: '午夜钟声突然消失。',
  };
  const shared = {
    aliases: [],
    appearance: {
      everydayStyle: '磨旧的深色工装。',
      hairAndMakeup: '自然短发，不刻意修饰。',
      identityMarkers: ['随身携带铜制怀表。'],
      stablePhysicalTraits: ['右手有一道修表留下的旧伤。'],
    },
    arcDirection: '从逃避失去转为主动承担。',
    blindSpot: '把沉默误认为保护。',
    bottomLine: '不让无辜者继续承担代价。',
    centralConflict: '私人记忆与公共时间无法同时保全。',
    description: '守着旧钟表铺、对时间异常格外敏感的修表师。',
    desire: '保住与父亲有关的最后记忆。',
    episodeStates: [episodeState],
    externalGoal: '恢复全城正常流动的时间。',
    fear: '彻底忘记已经离世的父亲。',
    internalNeed: '接受爱不依赖永久占有记忆。',
    limitations: ['无法独自停止中央钟。'],
    personalityTraits: ['克制', '执拗'],
    prohibitedBehaviors: ['不会主动牺牲无辜者。'],
    resources: ['修表技术', '父亲留下的钥匙'],
    secrets: ['早已知道停摆与父亲有关。'],
    speechStyle: '句子短，常用钟表作比喻。',
    storyFunction: '推动真相调查并做出最终选择。',
  };
  return {
    characters: [
      { ...shared, characterKey: 'lin', name: '林钟', role: 'protagonist' },
      {
        ...shared,
        characterKey: 'zhou',
        name: '周岚',
        role: 'opponent',
        storyFunction: '阻止主角拆除中央钟，迫使他正视记忆的价值。',
      },
    ],
    relationships: [
      {
        changes: [
          {
            after: '共同承担公开真相的后果。',
            before: '彼此隐瞒。',
            cause: '林钟打开中央钟室并看见完整真相。',
            episodeNumber: 1,
          },
        ],
        coreTension: '林钟要归还时间，周岚要保住记忆。',
        finalState: '共同承担公开真相的后果。',
        fromCharacterKey: 'lin',
        fromWants: '让时间重新流动。',
        label: '守钟同盟',
        relationshipKey: 'lin_zhou',
        startState: '彼此隐瞒。',
        toCharacterKey: 'zhou',
        toWants: '保住中央钟里的记忆。',
        type: 'opposition',
        withheldTruth: ['中央钟保存的是林钟父亲的最后记忆。'],
      },
    ],
    summary: '两个守钟人围绕私人记忆与公共时间形成核心对抗。',
  };
}

function storylineContent(): MainAgentStorylineDesignContent {
  const event = {
    episodeNumber: 1,
    knowledgeChange: {
      audienceLearns: ['中央钟正在夺走全城的时间。'],
      characterUpdates: [],
      withheld: [],
    },
    participants: [{ characterKey: 'lin', role: 'actor' as const }],
    stakes: '下一次停摆会让更多人永久失去重要记忆。',
  };
  return {
    events: [
      {
        ...event,
        action: '林钟逐一比对停摆钟表的齿轮磨损。',
        episodeEndHook: null,
        eventKey: 'clock_stops',
        eventType: 'discovery',
        objective: '找出全城钟表同时停摆的共同原因。',
        outcome: '他确认所有异常都指向中央钟楼。',
        predecessorEventKeys: [],
        sequenceInEpisode: 1,
        stateChanges: [{ after: '确认异常源头。', before: null, kind: 'information' }],
        title: '钟表同时停摆',
        trigger: '午夜到来，全城钟表同时缺失一分钟。',
        turn: '普通机械故障不可能留下完全相同的磨损。',
      },
      {
        ...event,
        action: '林钟用父亲留下的钥匙打开中央钟。',
        episodeEndHook: '父亲的声音从停止的发条中叫出他的名字。',
        eventKey: 'open_clock',
        eventType: 'decision',
        objective: '在下一次停摆前关闭夺取时间的装置。',
        outcome: '他看见发条中封存着父亲最后一分钟的记忆。',
        predecessorEventKeys: ['clock_stops'],
        sequenceInEpisode: 2,
        stateChanges: [{ after: '决定拆除发条。', before: '只想修复故障。', kind: 'decision' }],
        title: '打开中央钟',
        trigger: '所有异常钟表在同一刻指向中央钟楼。',
        turn: '关闭装置也会永久删除父亲留下的记忆。',
      },
    ],
    summary: '林钟追查全城失时的源头，并在中央钟里发现父亲留下的记忆。',
  };
}

function screenplayDraft(): MainAgentScreenplayEpisodeDraft {
  return {
    episodeNumber: 1,
    scenes: [
      {
        elements: [
          {
            kind: 'action',
            text: '林钟推开中央钟室的铁门。停摆的齿轮忽然倒转，父亲留下的铜钥匙在他掌心发烫。',
          },
          {
            characterKey: 'lin',
            deliveryIntent: '压住颤抖，把决定说清楚',
            emotionalIntent: '不舍，却不再逃避',
            kind: 'dialogue',
            presentation: 'on_screen',
            targetDurationMilliseconds: 3_000,
            text: '这一分钟该还给他们，不该只留给我。',
          },
          {
            audibility: 'audible',
            characterKeys: ['lin'],
            duration: 'medium',
            kind: 'performance',
            note: '他慢慢吐出一口气，把钥匙插进发条锁孔。',
            performanceKind: 'breath',
          },
        ],
        entryText: '全城停在缺失的一分钟里。',
        exitText: '林钟决定拆除保存父亲记忆的发条。',
        heading: '内景 · 中央钟楼 · 深夜',
        interiorExterior: 'interior',
        location: '中央钟楼',
        productionNotes: '保持时间异常与人物选择的连续性。',
        objective: '打开中央钟，查明缺失的一分钟去了哪里。',
        obstacle: '发条保存着父亲的记忆，拆除意味着永久失去。',
        turn: '林钟承认私人记忆不能以全城的时间为代价。',
        outcome: '林钟将铜钥匙插进发条锁孔，开始兑现决定。',
        sceneKey: 'clock_reveal',
        storylineEventKeys: ['clock_stops', 'open_clock'],
        summary: '林钟追到失时源头，并在私人记忆与公共时间之间作出选择。',
        timeOfDay: '深夜',
      },
    ],
  };
}
