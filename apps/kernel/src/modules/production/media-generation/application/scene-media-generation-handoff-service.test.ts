import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type DeliveryClassificationVersion } from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { migrateProjectDatabase } from '../../../workspace-project/infrastructure/migrations';
import { SceneMediaGenerationHandoffService } from './scene-media-generation-handoff-service';

const id = (suffix: number) => `00000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const createdAt = '2026-08-30T05:00:00.000Z';
const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })),
  );
});

describe('SceneMediaGenerationHandoffService', () => {
  it('marks a saved specification stale when its formal source changes without new shot or panel versions', async () => {
    const root = await projectRoot();
    let nextId = 300;
    let state: 'ready' | 'stale' = 'ready';
    const service = createService(
      root,
      () => id(nextId++),
      () => state,
    );
    const saved = await service.prepare({
      expectedCurrentHandoffVersionId: null,
      idempotencyKey: id(84),
      projectId: id(1),
      reason: '准备文字规格',
      scriptSceneId: id(2),
    });
    state = 'stale';
    const workspace = await service.getWorkspace({ projectId: id(1), scriptSceneId: id(2) });
    expect(workspace.state).toBe('stale');
    expect(workspace.currentHandoff?.generationHandoffVersionId).toBe(
      saved.generationHandoffVersionId,
    );
    expect(workspace.history).toHaveLength(1);
  });
  it('persists and reuses a blocked handoff until formal storyboard dependencies exist', async () => {
    const root = await projectRoot();
    let nextId = 100;
    const service = createService(root, () => id(nextId++));
    const first = await service.prepare({
      expectedCurrentHandoffVersionId: null,
      idempotencyKey: id(80),
      projectId: id(1),
      reason: '这场戏现在能出图和视频了吗？',
      scriptSceneId: id(2),
    });
    const second = await service.prepare({
      expectedCurrentHandoffVersionId: first.generationHandoffVersionId,
      idempotencyKey: id(81),
      projectId: id(1),
      reason: '先把这场戏可以生成的关键画面准备好。',
      scriptSceneId: id(2),
    });
    const workspace = await service.getWorkspace({ projectId: id(1), scriptSceneId: id(2) });

    expect(first.readiness).toBe('blocked');
    expect(first.blockers.map((item) => item.code)).toEqual(
      expect.arrayContaining([
        'MISSING_STORYBOARD',
        'MISSING_TIMING_PLAN',
        'MISSING_CONTINUITY_REPORT',
      ]),
    );
    expect(second.generationHandoffVersionId).toBe(first.generationHandoffVersionId);
    expect(workspace.currentHandoff?.generationHandoffVersionId).toBe(
      first.generationHandoffVersionId,
    );
    expect(workspace.history).toHaveLength(1);

    const restarted = createService(root, () => id(nextId++));
    const restored = await restarted.getWorkspace({ projectId: id(1), scriptSceneId: id(2) });
    expect(restored.currentHandoff?.contentHash).toBe(first.contentHash);
  });

  it('rejects a stale expected version without adding a partial version', async () => {
    const root = await projectRoot();
    let nextId = 200;
    const service = createService(root, () => id(nextId++));
    await service.prepare({
      expectedCurrentHandoffVersionId: null,
      idempotencyKey: id(82),
      projectId: id(1),
      reason: '帮我看看第一场离生成还差什么。',
      scriptSceneId: id(2),
    });

    await expect(
      service.prepare({
        expectedCurrentHandoffVersionId: null,
        idempotencyKey: id(83),
        projectId: id(1),
        reason: '把能准备的画面先整理出来。',
        scriptSceneId: id(2),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const workspace = await service.getWorkspace({ projectId: id(1), scriptSceneId: id(2) });
    expect(workspace.history).toHaveLength(1);
  });
});

function createService(
  projectRoot: string,
  generate: () => string,
  shotState: () => 'ready' | 'stale' = () => 'ready',
) {
  const deliveryClassification: DeliveryClassificationVersion = {
    aspectRatio: '16:9',
    contentFormTermId: 'nos.delivery.form.short_drama',
    createdAt,
    createdBy: 'user',
    deliveryClassificationVersionId: id(3),
    language: 'zh-CN',
    primaryPlatform: 'undecided',
    privacy: 'cloud-allowed',
    projectId: id(1),
    provenance: 'user-confirmed',
    quality: 'standard',
    reason: '竖屏短剧创作。',
    reviewStatus: 'accepted',
    rights: 'original',
    structure: { kind: 'series', targetEpisodeCount: 8, targetEpisodeDurationSeconds: 180 },
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  };
  const shots = {
    currentSequence: {
      items: [],
      scriptSceneRef: { scriptSceneId: id(2), version: 1 },
      shotSequenceVersionId: id(4),
      validationReport: { readiness: 'ready' as const },
    },
    planVersions: [],
    sceneRef: { scriptSceneId: id(2), version: 1 },
    state: 'ready' as const,
  };
  const panels = {
    currentTimingPlan: null,
    panelVersions: [],
    scriptSceneRef: { scriptSceneId: id(2), version: 1 },
    state: 'empty' as const,
  };
  const releases = {
    continuityReports: [],
    currentContinuityReportVersionId: null,
  };
  return new SceneMediaGenerationHandoffService({
    clock: { now: () => createdAt },
    idGenerator: { generate },
    logger,
    panels: { getWorkspace: async () => panels },
    projectPolicy: { openProject: async () => ({ deliveryClassification }) },
    projectScopes: { resolveProjectScope: async () => ({ projectId: id(1), projectRoot }) },
    releases: { getWorkspace: async () => releases },
    shots: { getWorkspace: async () => ({ ...shots, state: shotState() }) },
  });
}

async function projectRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'narrativeos-media-handoff-'));
  temporaryRoots.push(root);
  const database = new Database(path.join(root, 'project.sqlite'));
  try {
    migrateProjectDatabase(database);
    database
      .prepare(
        `INSERT INTO project_metadata (project_id, name, status, format_version, created_at)
        VALUES (?, '生成交接测试', 'active', 1, ?)`,
      )
      .run(id(1), createdAt);
  } finally {
    database.close();
  }
  return root;
}
