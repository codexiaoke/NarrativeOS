import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type {
  ArtifactRecord,
  DeliveryClassificationSelection,
  ScriptRelease,
  StructuredScriptVersion,
  VisualBibleDraft,
  VisualClassificationVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../../workspace-project';
import type {
  ArtifactReader,
  ScriptReleaseReader,
  StructuredScriptReader,
  VisualClassificationReader,
  WorldStateReader,
} from './application/ports';
import { VisualBibleService } from './application/visual-bible-service';

const cleanupPaths: string[] = [];
const logger = {
  debug: () => undefined,
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.film',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'premium',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

interface DraftIds {
  readonly artifact: string;
  readonly baseline: string;
  readonly binding: string;
  readonly branch: string;
  readonly canon: string;
  readonly character: string;
  readonly characterLook: string;
  readonly group: string;
  readonly location: string;
  readonly locationLook: string;
  readonly reality: string;
  readonly scene: string;
  readonly style: string;
  readonly visualBible: string;
}

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Visual Bible persistence', () => {
  it('saves typed versions, reuses unchanged children and manages release lifecycle', async () => {
    const fixture = await createFixture();
    const service = createService(fixture.projects, fixture.upstream);
    const empty = await service.get({
      projectId: fixture.projectId,
      visualBibleReleaseId: null,
      visualBibleVersionId: null,
    });
    expect(empty).toMatchObject({ state: 'empty', upstream: fixture.upstreamIds });
    expect(empty.subjects).toHaveLength(2);
    expect(empty.scenes).toHaveLength(1);
    expect(empty.referenceArtifacts).toHaveLength(1);

    const input = {
      draft: createDraft(fixture.ids),
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '保存首版视觉圣经。',
      scriptReleaseId: fixture.upstreamIds.scriptReleaseId,
      visualClassificationVersionId: fixture.upstreamIds.visualClassificationVersionId,
    };
    const [version1, replay] = await Promise.all([service.save(input), service.save(input)]);
    expect(replay).toEqual(version1);
    expect(version1).toMatchObject({
      deliveryBriefReleaseId: fixture.upstreamIds.deliveryBriefReleaseId,
      scriptReleaseId: fixture.upstreamIds.scriptReleaseId,
      version: 1,
      visualClassificationVersionId: fixture.upstreamIds.visualClassificationVersionId,
    });
    expect(version1.looks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'character',
          referenceArtifacts: [
            expect.objectContaining({
              artifactId: fixture.ids.artifact,
              mediaType: 'image/png',
              sha256: 'a'.repeat(64),
            }),
          ],
        }),
        expect.objectContaining({ kind: 'location' }),
      ]),
    );
    expect(version1.lookBindings[0]?.narrativeStateRef).toMatchObject({
      branchId: fixture.ids.branch,
      storyBaselineId: fixture.ids.baseline,
    });

    const version2Draft = toNextDraft(version1);
    const character = version2Draft.looks.find((look) => look.kind === 'character');
    if (character === undefined) throw new Error('Character Look fixture is missing.');
    character.designIntent = '更明确的克制感，并增加海上生活留下的磨损。';
    const version2 = await service.save({
      ...input,
      draft: version2Draft,
      idempotencyKey: randomUUID(),
      reason: '调整角色造型。',
    });
    expect(version2.version).toBe(2);
    expect(version2.styleBible.visualStyleBibleVersionId).toBe(
      version1.styleBible.visualStyleBibleVersionId,
    );
    expect(version2.looks.find((look) => look.kind === 'location')?.visualLookVersionId).toBe(
      version1.looks.find((look) => look.kind === 'location')?.visualLookVersionId,
    );
    expect(version2.changeSet.changeItems.some((item) => item.memberKind === 'look')).toBe(true);

    await expect(
      service.save({
        ...input,
        draft: toNextDraft(version2),
        idempotencyKey: randomUUID(),
        reason: '无变化不应写入。',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const release1Input = {
      changeSummary: '首个可生产视觉版本。',
      compatibilityDeclaration: '锁定当前剧本和视觉分类。',
      expectedCurrentReleaseId: null,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      visualBibleVersionId: version2.visualBibleVersionId,
    };
    const release1 = await service.publish(release1Input);
    expect(await service.publish(release1Input)).toEqual(release1);
    expect(release1).toMatchObject({ lifecycle: 'released', releaseSequence: 1 });

    const version3Draft = toNextDraft(version2);
    version3Draft.styleBible.lightingPrinciples = ['低照度侧光，并保留雾中轮廓光。'];
    const version3 = await service.save({
      ...input,
      draft: version3Draft,
      idempotencyKey: randomUUID(),
      reason: '调整场景轮廓光。',
    });
    const release2 = await service.publish({
      ...release1Input,
      expectedCurrentReleaseId: release1.visualBibleReleaseId,
      idempotencyKey: randomUUID(),
      visualBibleVersionId: version3.visualBibleVersionId,
    });
    const history = await service.get({
      projectId: fixture.projectId,
      visualBibleReleaseId: null,
      visualBibleVersionId: null,
    });
    expect(history.currentReleaseId).toBe(release2.visualBibleReleaseId);
    expect(history.releases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          lifecycle: 'superseded',
          supersededByReleaseId: release2.visualBibleReleaseId,
          visualBibleReleaseId: release1.visualBibleReleaseId,
        }),
      ]),
    );
    const revoked = await service.revoke({
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '发现视觉方向需要重新确认。',
      visualBibleReleaseId: release2.visualBibleReleaseId,
    });
    expect(revoked).toMatchObject({ lifecycle: 'revoked', revokedBy: 'user' });

    const restarted = createService(fixture.projects, fixture.upstream);
    await expect(
      restarted.get({
        projectId: fixture.projectId,
        visualBibleReleaseId: null,
        visualBibleVersionId: version1.visualBibleVersionId,
      }),
    ).resolves.toMatchObject({
      currentReleaseId: null,
      currentVersionId: version3.visualBibleVersionId,
      versions: [{ visualBibleVersionId: version1.visualBibleVersionId }],
    });
    const republished = await restarted.publish({
      ...release1Input,
      expectedCurrentReleaseId: null,
      idempotencyKey: randomUUID(),
      visualBibleVersionId: version3.visualBibleVersionId,
    });
    expect(republished.releaseSequence).toBe(3);

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_visual_bible_versions')).toBe(3);
      expect(count(database, 'production_visual_style_bible_versions')).toBe(2);
      expect(count(database, 'production_visual_bible_releases')).toBe(3);
      expect(count(database, 'production_visual_bible_commands')).toBe(7);
      expect(count(database, 'production_visual_bible_audit_log')).toBe(7);
      expect(count(database, 'production_visual_bible_outbox')).toBe(7);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.projects.close();
  });

  it('rejects invalid subject, scene and non-image references without partial writes', async () => {
    const fixture = await createFixture();
    const service = createService(fixture.projects, fixture.upstream);
    const invalidSubject = createDraft(fixture.ids);
    const firstLook = invalidSubject.looks[0];
    if (firstLook === undefined) throw new Error('Look fixture is missing.');
    invalidSubject.looks[0] = { ...firstLook, storyEntityId: randomUUID() };
    await expect(
      service.save({
        draft: invalidSubject,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '无效主体。',
        scriptReleaseId: fixture.upstreamIds.scriptReleaseId,
        visualClassificationVersionId: fixture.upstreamIds.visualClassificationVersionId,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const invalidScene = createDraft(fixture.ids);
    const firstBinding = invalidScene.lookBindings[0];
    if (firstBinding === undefined) throw new Error('Binding fixture is missing.');
    invalidScene.lookBindings[0] = {
      ...firstBinding,
      sceneRef: { scriptSceneId: randomUUID(), version: 1 },
    };
    await expect(
      service.save({
        draft: invalidScene,
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '无效场景。',
        scriptReleaseId: fixture.upstreamIds.scriptReleaseId,
        visualClassificationVersionId: fixture.upstreamIds.visualClassificationVersionId,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    fixture.upstream.artifacts.resolveActiveArtifactRef = () =>
      Promise.resolve({ ...fixture.upstream.image, mediaType: 'application/pdf' });
    await expect(
      service.save({
        draft: createDraft(fixture.ids),
        idempotencyKey: randomUUID(),
        projectId: fixture.projectId,
        reason: '无效参考图。',
        scriptReleaseId: fixture.upstreamIds.scriptReleaseId,
        visualClassificationVersionId: fixture.upstreamIds.visualClassificationVersionId,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'production_visual_bible_versions')).toBe(0);
      expect(count(database, 'production_visual_bible_commands')).toBe(0);
    } finally {
      database.close();
    }
    await fixture.projects.close();
  });
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-visual-bible-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '视觉圣经项目',
  });
  const ids = {
    artifact: randomUUID(),
    baseline: randomUUID(),
    binding: randomUUID(),
    branch: randomUUID(),
    canon: randomUUID(),
    character: randomUUID(),
    characterLook: randomUUID(),
    group: randomUUID(),
    location: randomUUID(),
    locationLook: randomUUID(),
    reality: randomUUID(),
    scene: randomUUID(),
    style: randomUUID(),
    visualBible: randomUUID(),
  };
  const upstreamIds = {
    deliveryBriefReleaseId: randomUUID(),
    scriptReleaseId: randomUUID(),
    visualClassificationVersionId: randomUUID(),
  };
  return {
    databasePath: path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    ),
    ids,
    projectId: project.projectId,
    projects,
    upstream: createUpstream(ids, upstreamIds),
    upstreamIds,
  };
}

function createUpstream(
  ids: DraftIds,
  upstreamIds: {
    readonly deliveryBriefReleaseId: string;
    readonly scriptReleaseId: string;
    readonly visualClassificationVersionId: string;
  },
) {
  const image: ArtifactRecord = {
    artifactId: ids.artifact,
    byteSize: 128,
    displayName: '角色参考.png',
    importedAt: '2026-08-24T00:00:00.000Z',
    mediaType: 'image/png',
    sha256: 'a'.repeat(64),
    state: 'active',
    storeId: `project:${randomUUID()}`,
    trashedAt: null,
  };
  const scriptRelease = {
    ...upstreamIds,
    branchId: ids.branch,
    canonScopeId: ids.canon,
    deliveryBriefReleaseId: upstreamIds.deliveryBriefReleaseId,
    lifecycle: 'released',
    memberVersionRefs: [{ memberId: ids.scene, memberKind: 'scene', version: 1 }],
    narrativeRealizationId: randomUUID(),
    realityFrameId: ids.reality,
    scriptReleaseId: upstreamIds.scriptReleaseId,
    storyBaselineId: ids.baseline,
    structuredScriptVersionId: randomUUID(),
  } as unknown as ScriptRelease;
  const classification = {
    deliveryBriefReleaseId: upstreamIds.deliveryBriefReleaseId,
    scriptReleaseId: upstreamIds.scriptReleaseId,
    visualClassificationVersionId: upstreamIds.visualClassificationVersionId,
  } as VisualClassificationVersion;
  const artifacts: ArtifactReader & {
    resolveActiveArtifactRef: ArtifactReader['resolveActiveArtifactRef'];
  } = {
    listArtifacts: () => Promise.resolve([image]),
    resolveActiveArtifactRef: () => Promise.resolve(image),
  };
  return {
    artifacts,
    image,
    scriptReleases: {
      get: () =>
        Promise.resolve({
          currentReleaseId: upstreamIds.scriptReleaseId,
          items: [scriptRelease],
        }),
    } satisfies ScriptReleaseReader,
    structuredScripts: {
      get: () =>
        Promise.resolve({
          items: [
            {
              scenes: [{ heading: '内景 灯塔 夜', order: 0, scriptSceneId: ids.scene, version: 1 }],
              structuredScriptVersionId: scriptRelease.structuredScriptVersionId,
            } as StructuredScriptVersion,
          ],
          projectId: randomUUID(),
          state: 'ready',
        }),
    } satisfies StructuredScriptReader,
    visualClassifications: {
      get: () =>
        Promise.resolve({
          currentVersionId: upstreamIds.visualClassificationVersionId,
          items: [classification],
          projectId: randomUUID(),
          state: 'ready',
          vocabularyRelease: {} as never,
        }),
    } satisfies VisualClassificationReader,
    worldState: {
      getWorldState: () =>
        Promise.resolve({
          entities: [
            {
              displayName: '沈砚',
              entityTypeId: 'nos.core.character',
              storyEntityId: ids.character,
              storyEntityVersionId: randomUUID(),
            },
            {
              displayName: '旧灯塔',
              entityTypeId: 'nos.core.location',
              storyEntityId: ids.location,
              storyEntityVersionId: randomUUID(),
            },
          ],
        } as WorldStateSnapshot),
    } satisfies WorldStateReader,
  };
}

function createDraft(ids: DraftIds): VisualBibleDraft {
  const sceneRef = { scriptSceneId: ids.scene, version: 1 };
  return {
    continuityGroups: [
      {
        allowDocumentedOverride: false,
        baselineVisualLookId: ids.characterLook,
        changeReason: '角色在同一场保持基础造型。',
        continuityGroupId: ids.group,
        dimensions: ['hair', 'wardrobe'],
        expectedCurrentVersionId: null,
        label: '首场角色连续性',
        sceneRefs: [sceneRef],
        storyEntityId: ids.character,
        subjectKind: 'character',
        worldRange: { endOrdinal: 20, startOrdinal: 0 },
      },
    ],
    expectedCurrentVersionId: null,
    lookBindings: [
      {
        continuityGroupId: ids.group,
        expectedCurrentVersionId: null,
        lookBindingId: ids.binding,
        overrideReason: null,
        sceneRef,
        storyEntityId: ids.character,
        subjectKind: 'character',
        visualLookId: ids.characterLook,
        worldRange: { endOrdinal: 20, startOrdinal: 0 },
      },
    ],
    looks: [
      {
        accessories: ['银色胸针'],
        colorPalette: [{ hex: '#243447', name: '深海蓝', usage: '外套主色' }],
        designIntent: '克制、可靠并保留海上生活痕迹。',
        expectedCurrentVersionId: null,
        hair: '短发，被海风吹乱。',
        kind: 'character',
        label: '沈砚基础造型',
        makeup: '轻微疲惫感。',
        materialNotes: ['旧羊毛与磨损皮革'],
        negativeConstraints: ['禁止现代品牌标识'],
        referenceArtifacts: [
          { artifactId: ids.artifact, rightsBasis: 'original', role: 'identity' },
        ],
        silhouette: '窄肩长外套。',
        storyEntityId: ids.character,
        visualLookId: ids.characterLook,
        wardrobe: ['深蓝长外套'],
      },
      {
        architecture: '石砌圆塔与锈蚀金属楼梯。',
        colorPalette: [{ hex: '#6A7780', name: '雾灰', usage: '墙面与空气' }],
        designIntent: '潮湿、孤立并保留长期无人维护的痕迹。',
        expectedCurrentVersionId: null,
        kind: 'location',
        label: '旧灯塔内景',
        lighting: '旋转灯扫过低照度空间。',
        materialNotes: ['潮湿石材', '锈蚀铁件'],
        negativeConstraints: ['禁止现代电子屏'],
        referenceArtifacts: [],
        setDressing: ['旧航海图', '煤油灯'],
        silhouette: '纵向高耸的圆筒空间。',
        spatialLayout: '楼梯沿墙盘旋，中央保持挑空。',
        storyEntityId: ids.location,
        visualLookId: ids.locationLook,
        weather: '窗外浓雾与细雨。',
      },
    ],
    styleBible: {
      compositionPrinciples: ['人物与负空间保持张力。'],
      expectedCurrentVersionId: null,
      lightingPrinciples: ['低照度侧光。'],
      lineAndShapePrinciples: ['纵向线条强调压迫感。'],
      materialPrinciples: ['保留潮湿表面反光。'],
      negativeConstraints: ['禁止高饱和糖果色。'],
      palette: [{ hex: '#243447', name: '深海蓝', usage: '主色' }],
      visualStyleBibleId: ids.style,
    },
    visualBibleId: ids.visualBible,
  };
}

function toNextDraft(version: Awaited<ReturnType<VisualBibleService['save']>>): VisualBibleDraft {
  return {
    continuityGroups: version.continuityGroups.map((item) => {
      const {
        baselineVisualLookVersionId: _baseline,
        contentHash: _hash,
        continuityGroupVersionId,
        createdAt: _createdAt,
        createdBy: _createdBy,
        version: _version,
        ...content
      } = item;
      void [_baseline, _hash, _createdAt, _createdBy, _version];
      return { ...content, expectedCurrentVersionId: continuityGroupVersionId };
    }),
    expectedCurrentVersionId: version.visualBibleVersionId,
    lookBindings: version.lookBindings.map((item) => {
      const {
        contentHash: _hash,
        continuityGroupVersionId: _groupVersion,
        createdAt: _createdAt,
        createdBy: _createdBy,
        lookBindingVersionId,
        narrativeStateRef: _state,
        version: _version,
        visualLookVersionId: _lookVersion,
        ...content
      } = item;
      void [_hash, _groupVersion, _createdAt, _createdBy, _state, _version, _lookVersion];
      return { ...content, expectedCurrentVersionId: lookBindingVersionId };
    }),
    looks: version.looks.map((item) => {
      const {
        contentHash: _hash,
        createdAt: _createdAt,
        createdBy: _createdBy,
        referenceArtifacts,
        version: _version,
        visualLookVersionId,
        ...content
      } = item;
      void [_hash, _createdAt, _createdBy, _version];
      return {
        ...content,
        expectedCurrentVersionId: visualLookVersionId,
        referenceArtifacts: referenceArtifacts.map(({ artifactId, rightsBasis, role }) => ({
          artifactId,
          rightsBasis,
          role,
        })),
      };
    }),
    styleBible: (() => {
      const {
        contentHash: _hash,
        createdAt: _createdAt,
        createdBy: _createdBy,
        version: _version,
        visualStyleBibleVersionId,
        ...content
      } = version.styleBible;
      void [_hash, _createdAt, _createdBy, _version];
      return { ...content, expectedCurrentVersionId: visualStyleBibleVersionId };
    })(),
    visualBibleId: version.visualBibleId,
  };
}

function createService(
  projectScopes: Awaited<ReturnType<typeof createWorkspaceProjectService>>,
  upstream: ReturnType<typeof createUpstream>,
): VisualBibleService {
  return new VisualBibleService({
    artifacts: upstream.artifacts,
    clock: { now: () => new Date().toISOString() },
    idGenerator: { generate: randomUUID },
    logger,
    projectScopes,
    scriptReleases: upstream.scriptReleases,
    structuredScripts: upstream.structuredScripts,
    visualClassifications: upstream.visualClassifications,
    worldState: upstream.worldState,
  });
}

function count(database: Database.Database, table: string): number {
  return (
    database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { readonly count: number }
  ).count;
}
