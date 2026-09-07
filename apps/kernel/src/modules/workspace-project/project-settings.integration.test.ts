import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, test, expect } from 'vitest';
import {
  DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
  projectCreativeBriefSchema,
  projectSettingsPatchSchema,
  type ProjectSettings,
  type ProjectSettingsPatch,
} from '@narrativeos/contracts';
import { createWorkspaceProjectService } from '.';
const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const action of cleanup.splice(0).reverse()) await action();
});
const logger = { info: () => {}, error: () => {} };
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'nos-project-settings-'));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const service = await createWorkspaceProjectService({ workspaceRoot: root, logger });
  cleanup.push(() => service.close());
  const creation = {
    name: '旧名称',
    deliveryClassification: DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
    creationSource: 'blank' as const,
    idempotencyKey: randomUUID(),
    creativeBrief: projectCreativeBriefSchema.parse({
      genre: '悬疑',
      exclusions: '不要失忆',
      tone: '克制',
    }),
  };
  const project = await service.createProject(creation);
  const dbPath = path.join(root, 'projects', `${project.projectId}.nosproj`, 'project.sqlite');
  return { service, project, root, creation, dbPath };
}
function command(current: ProjectSettings, patch: ProjectSettingsPatch) {
  return {
    projectId: current.project.projectId,
    expectedRevision: current.revision,
    expectedCreativeBriefRevision: current.project.creativeBrief?.revision ?? 0,
    expectedDeliveryClassificationVersionId:
      current.project.deliveryClassification.deliveryClassificationVersionId,
    idempotencyKey: randomUUID(),
    patch,
  };
}
test('patches name, nested duration and brief atomically; preserves omitted fields, old versions and survives reopening', async () => {
  const { service, project, root, creation, dbPath } = await fixture();
  const old = await service.getSettings(project.projectId);
  const patch = projectSettingsPatchSchema.parse({
    name: '新名称',
    deliveryClassification: { structure: { targetEpisodeDurationSeconds: 120 } },
    creativeBrief: { genre: '家庭悬疑', exclusions: '' },
  });
  expect(patch.creativeBrief).toEqual({ genre: '家庭悬疑', exclusions: '' });
  const input = command(old, patch);
  const result = await service.updateSettings(input);
  expect(result).toMatchObject({
    revision: 1,
    project: {
      name: '新名称',
      deliveryClassification: {
        structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 120 },
        version: 2,
      },
      creativeBrief: { content: { genre: '家庭悬疑', tone: '克制', exclusions: '' }, revision: 2 },
    },
  });
  expect(await service.updateSettings(input)).toEqual(result);
  await expect(
    service.updateSettings({ ...input, patch: { name: '冲突名称' } }),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(service.updateSettings(command(old, { name: '过时窗口' }))).rejects.toMatchObject({
    code: 'CONFLICT',
  });
  expect(await service.openProject(project.projectId)).toEqual(result.project);
  expect(await service.listProjects(20)).toMatchObject([
    { name: '新名称', structure: result.project.deliveryClassification.structure },
  ]);
  expect(result.project.structure).toEqual(result.project.deliveryClassification.structure);
  expect((await service.createProject(creation)).name).toBe('新名称');
  const db = new Database(dbPath, { readonly: true });
  try {
    expect(db.prepare('SELECT count(*) n FROM project_settings_versions').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT count(*) n FROM delivery_classification_versions').get()).toEqual({
      n: 2,
    });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  } finally {
    db.close();
  }
  const reopened = await createWorkspaceProjectService({ workspaceRoot: root, logger });
  cleanup.push(() => reopened.close());
  expect(await reopened.getSettings(project.projectId)).toEqual({
    project: result.project,
    revision: 1,
  });
});
test('rejects incomplete structure switches and concurrent brief edits without partial writes', async () => {
  const { service, project } = await fixture();
  const current = await service.getSettings(project.projectId);
  await expect(
    service.updateSettings(
      command(current, {
        name: '不能部分保存',
        deliveryClassification: { structure: { targetDurationSeconds: 600 } },
      }),
    ),
  ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  expect(await service.getSettings(project.projectId)).toEqual(current);
  await service.setCreativeBrief({
    projectId: project.projectId,
    content: projectCreativeBriefSchema.parse({ genre: '科幻' }),
    expectedRevision: 1,
    idempotencyKey: randomUUID(),
  });
  await expect(
    service.updateSettings(command(current, { name: '过时修改' })),
  ).rejects.toMatchObject({ code: 'CONFLICT' });
  const latest = await service.getSettings(project.projectId);
  const changed = await service.updateSettings(
    command(latest, {
      deliveryClassification: { structure: { kind: 'single', targetDurationSeconds: 600 } },
    }),
  );
  expect(changed.project.deliveryClassification.structure).toEqual({
    kind: 'single',
    targetDurationSeconds: 600,
  });
  expect(changed.project.creativeBrief?.content.genre).toBe('科幻');
});
test('migrates an existing project without resetting creation data and backs up first', async () => {
  const { service, project, root, dbPath } = await fixture();
  await service.close();
  cleanup.pop();
  const db = new Database(dbPath);
  try {
    db.exec(
      "DROP TABLE project_settings_versions; DELETE FROM schema_migrations WHERE migration_id='0071_project_settings';",
    );
  } finally {
    db.close();
  }
  const reopened = await createWorkspaceProjectService({ workspaceRoot: root, logger });
  cleanup.push(() => reopened.close());
  expect(await reopened.getSettings(project.projectId)).toEqual({ project, revision: 0 });
  const files = await readdir(root, { recursive: true });
  expect(files.some((file) => file.includes('0071_project_settings'))).toBe(true);
});
