import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../workspace-project';
import type { DeliveryClassificationSelection } from '../workspace-project/domain/project';
import { PromptAssetService } from './application/prompt-asset-service';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined };
const userId = 'local-user';
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 3, targetEpisodeDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('prompt asset center', () => {
  it('layers system, user, and project assets and records reproducible compilations', async () => {
    const fixture = await createFixture();
    const systemAsset = await fixture.assets.putAsset({
      assetKey: 'story/tone',
      assetType: 'story-style',
      body: '系统基调',
      changeSummary: '建立系统默认基调。',
      expectedCurrentVersionId: null,
      metadata: { source: 'builtin' },
      scope: 'system',
      scopeOwnerId: 'system',
    });
    const userAsset = await fixture.assets.putAsset({
      assetKey: 'story/tone',
      assetType: 'story-style',
      body: '用户基调',
      changeSummary: '建立用户基调。',
      expectedCurrentVersionId: null,
      metadata: {},
      scope: 'user',
      scopeOwnerId: userId,
    });
    const projectAsset = await fixture.assets.putAsset({
      assetKey: 'story/tone',
      assetType: 'story-style',
      body: '项目基调：克制、温暖。',
      changeSummary: '建立项目专属基调。',
      expectedCurrentVersionId: null,
      metadata: { approved: true },
      projectId: fixture.projectId,
      scope: 'project',
      scopeOwnerId: fixture.projectId,
    });
    expect(systemAsset.current.body).toBe('系统基调');
    expect(userAsset.current.body).toBe('用户基调');
    await expect(
      fixture.assets.listAssets({ projectId: fixture.projectId, userId }),
    ).resolves.toEqual([projectAsset]);

    const template = await fixture.assets.putTemplate({
      body: '为《{{ canon.title }}》写故事。{% include "story/tone" %}',
      changeSummary: '建立原创故事模板。',
      expectedCurrentVersionId: null,
      maxOutputCharacters: 1_000,
      scope: 'user',
      scopeOwnerId: userId,
      templateKey: 'story/original-series',
      variableSchema: {
        variables: [{ path: 'canon.title', required: true, type: 'string' }],
      },
    });
    const compilation = await fixture.assets.compile({
      modelParameters: { temperature: 0.6 },
      projectId: fixture.projectId,
      targetModelId: 'mimo-v2.5-pro',
      templateVersionId: template.current.templateVersionId,
      userId,
      variables: { canon: { title: '失落的一分钟' } },
    });
    expect(compilation).toMatchObject({
      assetVersionIds: [projectAsset.current.assetVersionId],
      finalPrompt: '为《失落的一分钟》写故事。项目基调：克制、温暖。',
      modelParameters: { temperature: 0.6 },
      outputRef: null,
      projectId: fixture.projectId,
      targetModelId: 'mimo-v2.5-pro',
      templateVersionId: template.current.templateVersionId,
    });
    await expect(
      fixture.assets.inspectCompilation(fixture.projectId, compilation.compilationId),
    ).resolves.toEqual(compilation);
    const batch = await fixture.assets.compileMany({
      items: [
        {
          modelParameters: { language: 'zh-CN' },
          variables: { canon: { title: '第一张人物图' } },
        },
        {
          modelParameters: { language: 'zh-CN' },
          variables: { canon: { title: '第二张人物图' } },
        },
      ],
      projectId: fixture.projectId,
      targetModelId: 'canonical.zh',
      templateVersionId: template.current.templateVersionId,
      userId,
    });
    expect(batch.map((item) => item.finalPrompt)).toEqual([
      '为《第一张人物图》写故事。项目基调：克制、温暖。',
      '为《第二张人物图》写故事。项目基调：克制、温暖。',
    ]);
    await expect(
      fixture.assets.getTemplateByKey({
        projectId: fixture.projectId,
        templateKey: template.templateKey,
        userId,
      }),
    ).resolves.toMatchObject({ templateId: template.templateId });
    await expect(
      fixture.assets.bind({
        projectId: fixture.projectId,
        purpose: 'story-development',
        templateId: template.templateId,
        templateVersionId: template.current.templateVersionId,
        userId,
      }),
    ).resolves.toMatchObject({ purpose: 'story-development', templateId: template.templateId });

    const database = new Database(fixture.projectDatabasePath, { readonly: true });
    try {
      expect(
        database
          .prepare(
            `SELECT asset_version_ids_json AS assetVersions,
              variable_snapshot_json AS variables,
              validation_json AS validation
            FROM prompt_compilations WHERE compilation_id = ?`,
          )
          .get(compilation.compilationId),
      ).toEqual({
        assetVersions: JSON.stringify([projectAsset.current.assetVersionId]),
        validation: JSON.stringify({ status: 'valid' }),
        variables: JSON.stringify({ canon: { title: '失落的一分钟' } }),
      });
    } finally {
      database.close();
      await fixture.projects.close();
    }
  });

  it('versions assets and templates with optimistic concurrency and keeps old templates usable', async () => {
    const fixture = await createFixture();
    const asset = await fixture.assets.putAsset({
      assetKey: 'dialogue/rules',
      assetType: 'dialogue',
      body: '对白必须简洁。',
      changeSummary: '建立对白规则。',
      expectedCurrentVersionId: null,
      metadata: {},
      scope: 'user',
      scopeOwnerId: userId,
    });
    const revisedAsset = await fixture.assets.putAsset({
      assetId: asset.assetId,
      assetKey: asset.assetKey,
      assetType: asset.assetType,
      body: '对白必须简洁，并体现人物目的。',
      changeSummary: '补充对白行动目的。',
      expectedCurrentVersionId: asset.current.assetVersionId,
      metadata: {},
      scope: 'user',
      scopeOwnerId: userId,
    });
    expect(revisedAsset).toMatchObject({
      assetId: asset.assetId,
      current: { parentVersionId: asset.current.assetVersionId, versionNumber: 2 },
    });
    await expect(
      fixture.assets.putAsset({
        ...assetInput(asset),
        body: '冲突改动',
        expectedCurrentVersionId: asset.current.assetVersionId,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const template = await fixture.assets.putTemplate({
      body: '旧版 {{ user.request }}',
      changeSummary: '建立模板。',
      expectedCurrentVersionId: null,
      maxOutputCharacters: 100,
      projectId: fixture.projectId,
      scope: 'project',
      scopeOwnerId: fixture.projectId,
      templateKey: 'screenplay/episode',
      variableSchema: {
        variables: [{ path: 'user.request', required: true, type: 'string' }],
      },
    });
    await fixture.assets.putTemplate({
      body: '新版 {{ user.request }}',
      changeSummary: '升级模板。',
      expectedCurrentVersionId: template.current.templateVersionId,
      maxOutputCharacters: 100,
      projectId: fixture.projectId,
      scope: 'project',
      scopeOwnerId: fixture.projectId,
      templateId: template.templateId,
      templateKey: template.templateKey,
      variableSchema: template.current.variableSchema,
    });
    await expect(
      fixture.assets.preview({
        projectId: fixture.projectId,
        templateVersionId: template.current.templateVersionId,
        userId,
        variables: { user: { request: '写第一集' } },
      }),
    ).resolves.toMatchObject({ finalPrompt: '旧版 写第一集' });
    await fixture.projects.close();
  });
});

function assetInput(asset: {
  readonly assetId: string;
  readonly assetKey: string;
  readonly assetType: string;
}) {
  return {
    assetId: asset.assetId,
    assetKey: asset.assetKey,
    assetType: asset.assetType,
    changeSummary: '冲突修改。',
    metadata: {},
    scope: 'user' as const,
    scopeOwnerId: userId,
  };
}

async function createFixture(): Promise<{
  readonly assets: PromptAssetService;
  readonly projectDatabasePath: string;
  readonly projectId: string;
  readonly projects: Awaited<ReturnType<typeof createWorkspaceProjectService>>;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-prompt-assets-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: 'Prompt 资产测试',
  });
  return {
    assets: new PromptAssetService({ projectScopes: projects, workspaceRoot }),
    projectDatabasePath: path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    ),
    projectId: project.projectId,
    projects,
  };
}
