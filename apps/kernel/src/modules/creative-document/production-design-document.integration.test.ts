import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  episodeScreenplayDocumentContentSchema,
  type ProductionDesignWriteInput,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '../workspace-project';
import { createCreativeDocumentService, createProductionDesignDocumentService } from '.';
import { CREATIVE_DOCUMENT_MIGRATION_SQL } from './infrastructure/creative-document-migration';
import { PRODUCTION_DESIGN_MIGRATION_SQL } from './infrastructure/production-design-migration';

const paths: string[] = [];
afterEach(async () => {
  await Promise.all(
    paths.splice(0).map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

describe('formal production design', () => {
  it('rejects a production write whose formal screenplay read set has changed', async () => {
    const { designs, documents, projectId, screenplay } = await createFixture();
    const original = screenplay;
    await documents.write({
      authorType: 'user',
      changeSet: {},
      changeSummary: '更新剧本',
      content: { ...original.current.content, title: '新标题' },
      documentType: 'episode_screenplay',
      documentKey: 'episode:0001',
      expectedCurrentVersionId: original.current.versionId,
      idempotencyKey: randomUUID(),
      projectId,
    });
    await expect(
      designs.write({
        ...metadata(projectId, null),
        ...locationFields(),
        kind: 'location',
        expectedSourceVersions: [
          { documentId: original.documentId, versionId: original.current.versionId },
        ],
      }),
    ).rejects.toThrow('正式来源已变化');
    expect((await designs.getContext(projectId)).document).toBeNull();
  });

  it('preserves existing document identities, versions, dependency links and receipts during migration', () => {
    const db = new Database(':memory:');
    try {
      db.pragma('foreign_keys = ON');
      db.exec(CREATIVE_DOCUMENT_MIGRATION_SQL);
      db.exec(`
        INSERT INTO creative_documents VALUES ('story','p','story_design','main','story-v1','now','now');
        INSERT INTO creative_documents VALUES ('script','p','episode_screenplay','episode:0001','script-v1','now','now');
        INSERT INTO creative_document_versions VALUES ('story-v1','story',NULL,1,'{}','story','{}','user',NULL,NULL,NULL,NULL,'now');
        INSERT INTO creative_document_versions VALUES ('script-v1','script',NULL,1,'{}','script','{}','user',NULL,NULL,NULL,NULL,'now');
        INSERT INTO creative_document_dependencies VALUES ('script-v1','story','story-v1','uses_story','now');
        INSERT INTO creative_document_commits VALUES ('p','once','hash','script','script-v1','now');
        INSERT INTO creative_document_outbox VALUES ('event','p','script','script-v1','creative-document.committed','{}','now',NULL);
      `);
      db.pragma('foreign_keys = OFF');
      db.transaction(() => {
        db.exec(PRODUCTION_DESIGN_MIGRATION_SQL);
        expect(db.pragma('foreign_key_check')).toEqual([]);
        expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
      })();
      db.pragma('foreign_keys = ON');
      expect(
        db
          .prepare('SELECT current_version_id FROM creative_documents WHERE document_id = ?')
          .get('script'),
      ).toEqual({ current_version_id: 'script-v1' });
      expect(
        db.prepare('SELECT target_version_id FROM creative_document_dependencies').get(),
      ).toEqual({ target_version_id: 'story-v1' });
      expect(db.prepare('SELECT version_id FROM creative_document_commits').get()).toEqual({
        version_id: 'script-v1',
      });
      expect(db.prepare('SELECT published_at FROM creative_document_outbox').get()).toEqual({
        published_at: null,
      });
      db.exec(
        "INSERT INTO creative_documents VALUES ('design','p','production_design','main',NULL,'now','now')",
      );
      expect(() =>
        db.exec(
          "INSERT INTO creative_documents VALUES ('invalid','p','arbitrary','main',NULL,'now','now')",
        ),
      ).toThrow();
    } finally {
      db.close();
    }
  });

  it('versions shared places, props and independent scene conditions, with scoped freshness and replay after restart', async () => {
    const fixture = await createFixture();
    try {
      const { designs, documents, projectId, screenplay } = fixture;
      const locationInput = {
        ...metadata(projectId, null),
        ...locationFields(),
        kind: 'location' as const,
      };
      const location = await designs.write(locationInput);
      const prop = await designs.write({
        ...metadata(projectId, location.document.current.versionId),
        kind: 'prop',
        propName: '钥匙',
        description: '教室的旧钥匙',
        form: '单片黄铜钥匙',
        materials: ['黄铜'],
        palette: ['暗金'],
        markings: ['匙柄刻三号'],
        scaleReference: '一只成人手掌可以握住',
        function: '开启教室木门',
        defaultCondition: '磨旧但可用',
        immutableConstraints: ['保留三号刻痕'],
        unresolvedFacts: [],
      });
      const stateInput: ProductionDesignWriteInput = {
        ...metadata(projectId, prop.document.current.versionId),
        kind: 'scene_state',
        episodeNumber: 1,
        sceneKey: 'classroom',
        lighting: '西窗入射的傍晚余光',
        weather: '雨停后有风',
        setDressingChanges: ['一张课桌移到门旁'],
        characterStates: [],
        unresolvedFacts: [],
        propStates: [
          {
            propName: '钥匙',
            entryPosition: '窗台',
            entryHolderCharacterKey: null,
            entryCondition: '干燥',
            exitPosition: '门边挂钩',
            exitHolderCharacterKey: null,
            exitCondition: '干燥',
            changeEvidence: '原文将钥匙从窗台挂回门边。',
          },
        ],
      };
      await expect(
        designs.write({
          ...stateInput,
          propStates: ['手表', '帆布包'].map((propName) => ({
            ...stateInput.propStates[0]!,
            propName,
          })),
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('手表、帆布包'),
      });
      await expect(
        designs.write({
          ...stateInput,
          propStates: [stateInput.propStates[0]!, stateInput.propStates[0]!],
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('只能有一条'),
      });
      expect((await designs.getContext(projectId)).document!.current.versionId).toBe(
        prop.document.current.versionId,
      );
      // Rejected submissions did not consume the key or mutate the formal document.
      const state = await designs.write(stateInput);
      expect(state.document.current.content.locations).toEqual(
        location.document.current.content.locations,
      );
      expect(state.document.current.content.sceneStates[0]).toMatchObject({
        sourceDocumentId: screenplay.documentId,
        sourceVersionId: screenplay.current.versionId,
        locationKey: '旧教室',
        lighting: '西窗入射的傍晚余光',
      });
      expect((await designs.getContext(projectId)).scenes[0]!.stateFreshness).toBe('current');

      const revision = await designs.write({
        ...metadata(projectId, state.document.current.versionId),
        ...locationFields(),
        kind: 'location',
        architecture: '木桁架砖墙教室，北侧墙面有修补痕迹。',
      });
      expect(revision.document.current.content.props).toEqual(prop.document.current.content.props);
      expect(revision.document.current.content.sceneStates).toEqual(
        state.document.current.content.sceneStates,
      );
      const restarted = createProductionDesignDocumentService({ documents });
      expect((await restarted.write(locationInput)).document.current.versionId).toBe(
        location.document.current.versionId,
      );
      expect((await restarted.getContext(projectId)).document!.current.versionId).toBe(
        revision.document.current.versionId,
      );
      await expect(
        restarted.write({ ...locationInput, idempotencyKey: randomUUID() }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      const restored = await restarted.restoreVersion({
        ...metadata(projectId, revision.document.current.versionId),
        sourceVersionNumber: 3,
      });
      expect(restored.document.current.content).toEqual(state.document.current.content);
      expect(restored.document.current.parentVersionId).toBe(revision.document.current.versionId);

      const content = structuredClone(screenplay.current.content);
      const parsed = episodeScreenplayDocumentContentSchema.parse(content);
      parsed.scenes[1]!.summary = '只调整渡口这场，不影响教室状态。';
      const otherScene = await documents.write({
        authorType: 'user',
        changeSet: {},
        changeSummary: '修改另一场',
        content: parsed,
        documentType: 'episode_screenplay',
        documentKey: 'episode:0001',
        expectedCurrentVersionId: screenplay.current.versionId,
        idempotencyKey: randomUUID(),
        projectId,
      });
      expect((await restarted.getContext(projectId)).scenes[0]!.stateFreshness).toBe('current');
      parsed.scenes[0]!.elements[0] = { kind: 'action', text: '钥匙留在窗台，没有挂回去。' };
      await documents.write({
        authorType: 'user',
        changeSet: {},
        changeSummary: '修改本场道具动作',
        content: parsed,
        documentType: 'episode_screenplay',
        documentKey: 'episode:0001',
        expectedCurrentVersionId: otherScene.current.versionId,
        idempotencyKey: randomUUID(),
        projectId,
      });
      expect((await restarted.getContext(projectId)).scenes[0]!.stateFreshness).toBe('stale');
      const beforeInvalid = restored.document.current.versionId;
      await expect(
        restarted.write({
          ...stateInput,
          expectedCurrentVersionId: beforeInvalid,
          idempotencyKey: randomUUID(),
          propStates: [
            { ...stateInput.propStates[0]!, entryHolderCharacterKey: 'invented_character' },
          ],
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect((await restarted.getContext(projectId)).document!.current.versionId).toBe(
        beforeInvalid,
      );
    } finally {
      await fixture.projects.close();
    }
  });
});

function metadata(projectId: string, expectedCurrentVersionId: string | null) {
  return {
    projectId,
    expectedCurrentVersionId,
    idempotencyKey: randomUUID(),
    changeSummary: '保存制作设计。',
    modelId: 'qwen3-plus',
    providerId: 'bailian',
    skillName: 'scene-production' as const,
    skillVersion: '1',
  };
}
function locationFields() {
  return {
    locationName: '旧教室',
    description: '面海的小学旧教室。',
    architecture: '砖墙、木桁架和旧木门。',
    materials: ['粉白石灰墙', '磨损木地板'],
    palette: ['灰白', '旧木棕'],
    spatialLayout: '西窗与东门隔着两列课桌相对，北墙是黑板。',
    entrances: ['东门'],
    sightlines: ['东门可以看见西窗台'],
    lightingRules: '主要光源来自西窗。',
    environmentRules: '风从窗缝进入，室内没有持续积水。',
    immutableConstraints: ['西窗东门的位置固定'],
    unresolvedFacts: ['房间尺寸还未设计。'],
  };
}
async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-production-design-'));
  paths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({
    workspaceRoot,
    logger: { info() {}, error() {} },
  });
  const project = await projects.createProject({
    creationSource: 'blank',
    name: '归还钥匙',
    idempotencyKey: randomUUID(),
    deliveryClassification: {
      aspectRatio: '9:16',
      contentFormTermId: 'nos.delivery.form.short_drama',
      language: 'zh-CN',
      primaryPlatform: 'douyin',
      privacy: 'cloud-allowed',
      quality: 'standard',
      rights: 'original',
      structure: { kind: 'single', targetDurationSeconds: 60 },
    },
  });
  const documents = createCreativeDocumentService({ projectScopes: projects });
  const content = episodeScreenplayDocumentContentSchema.parse({
    title: '归还钥匙',
    episodeNumber: 1,
    seasonNumber: 1,
    targetDurationSeconds: 60,
    audiencePromise: '学会告别',
    entryState: '归来',
    exitState: '放下',
    nextQuestion: '明天去哪',
    episodeObjective: '归还钥匙',
    scenes: ['旧教室', '渡口'].map((location, index) => ({
      sceneKey: index === 0 ? 'classroom' : 'dock',
      heading: location,
      interiorExterior: index === 0 ? 'interior' : 'exterior',
      location,
      timeOfDay: '傍晚',
      summary: '归还钥匙后走到渡口',
      objective: '归还钥匙',
      obstacle: '不舍',
      turn: '挂回钥匙',
      outcome: '离开',
      entryText: '',
      exitText: '',
      productionNotes: '',
      storylineEventKeys: ['return'],
      elements: [
        { kind: 'action', text: index === 0 ? '将钥匙从窗台挂回门边。' : '风中，船慢慢离开。' },
      ],
    })),
  });
  const screenplay = await documents.write({
    authorType: 'user',
    changeSet: {},
    changeSummary: '正式剧本',
    content,
    documentType: 'episode_screenplay',
    documentKey: 'episode:0001',
    expectedCurrentVersionId: null,
    idempotencyKey: randomUUID(),
    projectId: project.projectId,
  });
  return {
    projects,
    projectId: project.projectId,
    documents,
    screenplay,
    designs: createProductionDesignDocumentService({ documents }),
  };
}
