import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  DeliveryBriefRelease,
  DeliveryClassificationSelection,
  ScriptRelease,
  VisualClassificationVersion,
} from '@narrativeos/contracts';
import { VISUAL_CREATIVE_VOCABULARY_RELEASE_ID } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../workspace-project';
import type { DeliveryBriefReader, ScriptReleaseReader } from './application/ports';
import { VisualClassificationService } from './application/visual-classification-service';

const cleanupPaths: string[] = [];
const logger = {
  debug: () => undefined,
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 90 },
};
const selection = {
  motionStyleTermIds: ['nos.visual.motion.limited_animation'],
  paletteMoodTermIds: ['nos.visual.palette.muted'],
  realismLevelTermId: 'nos.visual.realism.stylized',
  renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
  styleFamilyTermIds: ['nos.visual.style.anime_inspired', 'nos.visual.style.graphic_novel'],
  visualMediumTermId: 'nos.visual.medium.two_d_animation',
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Visual Classification persistence', () => {
  it('persists version history, dependencies, minimal impacts and idempotency', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-visual-'));
    cleanupPaths.push(workspaceRoot);
    const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await projects.createProject({
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: '视觉分类项目',
    });
    const deliveryBriefReleaseId = randomUUID();
    const scriptReleaseId = randomUUID();
    const upstream = createUpstreamReaders(deliveryBriefReleaseId, scriptReleaseId);
    const service = createService(projects, upstream.deliveryBriefs, upstream.scriptReleases);

    const empty = await service.get({
      projectId: project.projectId,
      visualClassificationVersionId: null,
    });
    expect(empty).toMatchObject({ currentVersionId: null, items: [], state: 'empty' });
    expect(empty.vocabularyRelease.terms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ termId: 'nos.visual.medium.two_d_animation' }),
        expect.objectContaining({ termId: 'nos.visual.style.anime_inspired' }),
      ]),
    );

    const idempotencyKey = randomUUID();
    const input = {
      deliveryBriefReleaseId,
      expectedCurrentVersionId: null,
      idempotencyKey,
      projectId: project.projectId,
      reason: '确认首版视觉分类。',
      scriptReleaseId,
      selection,
      vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
    } as const;
    const [version1, replay] = await Promise.all([service.set(input), service.set(input)]);
    expect(replay).toEqual(version1);
    await expect(
      service.set({
        ...input,
        reason: '  确认首版视觉分类。  ',
        selection: {
          ...selection,
          styleFamilyTermIds: [...selection.styleFamilyTermIds].reverse(),
        },
      }),
    ).resolves.toEqual(version1);
    expect(version1).toMatchObject({
      deliveryBriefReleaseId,
      projectId: project.projectId,
      scriptReleaseId,
      selection,
      version: 1,
    });
    expect(version1.dependencies.map((dependency) => dependency.dependencyKind)).toEqual([
      'delivery_brief',
      'script_release',
    ]);
    expect(version1.changeSet.changeItems).toHaveLength(6);

    const concurrent = await Promise.allSettled([
      service.set({
        ...input,
        expectedCurrentVersionId: version1.visualClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '并发调整色调情绪 A。',
        selection: { ...selection, paletteMoodTermIds: ['nos.visual.palette.warm'] },
      }),
      service.set({
        ...input,
        expectedCurrentVersionId: version1.visualClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '并发调整色调情绪 B。',
        selection: { ...selection, paletteMoodTermIds: ['nos.visual.palette.warm'] },
      }),
    ]);
    const fulfilled = concurrent.filter(
      (result): result is PromiseFulfilledResult<VisualClassificationVersion> =>
        result.status === 'fulfilled',
    );
    const rejected = concurrent.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: 'CONFLICT' });
    const version2 = fulfilled[0]?.value;
    if (version2 === undefined) throw new Error('Concurrent Visual Classification did not commit.');
    expect(version2.version).toBe(2);
    expect(version2.visualClassificationId).toBe(version1.visualClassificationId);
    expect(version2.changeSet.changeItems).toEqual([
      {
        dimensionId: 'visual.palette_mood',
        newTermIds: ['nos.visual.palette.warm'],
        oldTermIds: ['nos.visual.palette.muted'],
      },
    ]);
    expect(version2.impactAssessment.items.every((item) => item.severity === 'advisory')).toBe(
      true,
    );

    const restarted = createService(projects, upstream.deliveryBriefs, upstream.scriptReleases);
    const collection = await restarted.get({
      projectId: project.projectId,
      visualClassificationVersionId: null,
    });
    expect(collection.currentVersionId).toBe(version2.visualClassificationVersionId);
    expect(collection.items.map((item) => item.version)).toEqual([2, 1]);
    await expect(
      restarted.get({
        projectId: project.projectId,
        visualClassificationVersionId: version1.visualClassificationVersionId,
      }),
    ).resolves.toMatchObject({
      currentVersionId: version2.visualClassificationVersionId,
      items: [{ visualClassificationVersionId: version1.visualClassificationVersionId }],
      state: 'ready',
    });

    await expect(
      restarted.set({
        ...input,
        expectedCurrentVersionId: version2.visualClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '错误维度不应进入事务。',
        selection: {
          ...selection,
          visualMediumTermId: 'nos.visual.style.anime_inspired',
        },
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      restarted.set({
        ...input,
        expectedCurrentVersionId: version1.visualClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '使用过期 current。',
        selection: { ...selection, paletteMoodTermIds: ['nos.visual.palette.cool'] },
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      restarted.set({
        ...input,
        expectedCurrentVersionId: version2.visualClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '没有分类变化。',
        selection: version2.selection,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${project.projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      expect(count(database, 'production_visual_classification_versions')).toBe(2);
      expect(count(database, 'production_visual_classification_commands')).toBe(2);
      expect(count(database, 'production_visual_classification_audit_log')).toBe(2);
      expect(count(database, 'production_visual_classification_outbox')).toBe(2);
      expect(count(database, 'narrative_projects')).toBe(0);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    const tamperedDatabase = new Database(
      path.join(workspaceRoot, 'projects', `${project.projectId}.nosproj`, 'project.sqlite'),
    );
    try {
      tamperedDatabase
        .prepare(
          `UPDATE production_visual_term_versions SET label_zh_cn = ?
          WHERE vocabulary_release_id = ? AND term_id = ?`,
        )
        .run(
          '被篡改的标签',
          VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
          'nos.visual.style.anime_inspired',
        );
    } finally {
      tamperedDatabase.close();
    }
    await expect(
      restarted.get({ projectId: project.projectId, visualClassificationVersionId: null }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
    await projects.close();
  });

  it('requires current matching upstream releases before any write', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-visual-gate-'));
    cleanupPaths.push(workspaceRoot);
    const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await projects.createProject({
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: '视觉门禁项目',
    });
    const deliveryBriefReleaseId = randomUUID();
    const scriptReleaseId = randomUUID();
    const upstream = createUpstreamReaders(deliveryBriefReleaseId, scriptReleaseId, {
      currentScriptReleaseId: null,
    });
    const service = createService(projects, upstream.deliveryBriefs, upstream.scriptReleases);

    await expect(
      service.set({
        deliveryBriefReleaseId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        reason: '不应绕过上游门禁。',
        scriptReleaseId,
        selection,
        vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      service.get({ projectId: project.projectId, visualClassificationVersionId: null }),
    ).resolves.toMatchObject({ items: [], state: 'empty' });
    await projects.close();
  });
});

function createService(
  projectScopes: Awaited<ReturnType<typeof createWorkspaceProjectService>>,
  deliveryBriefs: DeliveryBriefReader,
  scriptReleases: ScriptReleaseReader,
): VisualClassificationService {
  return new VisualClassificationService({
    clock: { now: () => new Date().toISOString() },
    deliveryBriefs,
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes,
    scriptReleases,
  });
}

function createUpstreamReaders(
  deliveryBriefReleaseId: string,
  scriptReleaseId: string,
  options: { readonly currentScriptReleaseId?: string | null } = {},
): { readonly deliveryBriefs: DeliveryBriefReader; readonly scriptReleases: ScriptReleaseReader } {
  const deliveryBrief = {
    deliveryBriefReleaseId,
    lifecycle: 'released',
    releaseSequence: 2,
  } as DeliveryBriefRelease;
  const scriptRelease = {
    deliveryBriefReleaseId,
    lifecycle: 'released',
    releaseSequence: 3,
    scriptReleaseId,
  } as ScriptRelease;
  return {
    deliveryBriefs: {
      get: () =>
        Promise.resolve({ currentReleaseId: deliveryBriefReleaseId, items: [deliveryBrief] }),
    },
    scriptReleases: {
      get: () =>
        Promise.resolve({
          currentReleaseId:
            'currentScriptReleaseId' in options
              ? (options.currentScriptReleaseId ?? null)
              : scriptReleaseId,
          items: [scriptRelease],
        }),
    },
  };
}

function count(database: Database.Database, table: string): number {
  return (
    database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { readonly count: number }
  ).count;
}
