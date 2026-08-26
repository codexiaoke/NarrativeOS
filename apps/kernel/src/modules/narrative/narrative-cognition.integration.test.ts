import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeCreatePropositionRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeGetAudienceDisclosureRequest,
  createNarrativeGetCharacterKnowledgeRequest,
  createNarrativeGetWorldStateRequest,
  createNarrativeInitializeRequest,
  createNarrativeSetAudienceDisclosureStateRequest,
  createNarrativeSetCharacterEpistemicStateRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import {
  dropEpistemicDisclosureSchema,
  dropScreenplayAgentSchema,
} from '../../test-support/legacy-project-schema';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Narrative cognition persistence', () => {
  it('versions character knowledge and audience disclosure on independent time axes', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-cognition-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '认知与揭示');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '侦探误信嫌疑人仍在码头，而观众逐步看到真相。',
        mode: 'original',
        projectId,
        title: '雾港疑云',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    const context = initialized.result.currentStoryBaseline;
    const canonScopeId = initialized.result.targetCanon.canonScopeId;
    const character = await createEntity(
      service,
      projectId,
      canonScopeId,
      context.storyBaselineId,
      '沈砚',
      'nos.core.character',
    );
    const location = await createEntity(
      service,
      projectId,
      canonScopeId,
      character.baselineId,
      '旧码头',
      'nos.core.location',
    );

    const propositionKey = randomUUID();
    const propositionRequest = createNarrativeCreatePropositionRequest(randomUUID(), {
      canonicalExpression: '沈砚位于旧码头',
      canonScopeId,
      claim: {
        object: { kind: 'entity', storyEntityId: location.entityId },
        predicateDefinitionId: 'nos.rel.located_at',
        predicateKind: 'relation',
        subject: { kind: 'entity', storyEntityId: character.entityId },
      },
      evidence: [{ kind: 'author_decision', note: '用于表达角色相信的命题，不声明为世界事实。' }],
      expectedStoryBaselineId: location.baselineId,
      idempotencyKey: propositionKey,
      projectId,
      reason: '登记认知命题。',
    });
    const proposition = await service.handle(propositionRequest);
    if (proposition?.ok !== true || proposition.operation !== 'narrative.createProposition') {
      throw new Error(`Proposition creation failed: ${JSON.stringify(proposition)}`);
    }
    const propositionVersion = proposition.result.changedProposition;
    if (propositionVersion === null) throw new Error('Proposition result is missing.');
    expect(await service.handle(propositionRequest)).toMatchObject({
      ok: true,
      result: proposition.result,
    });

    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(database.prepare('SELECT count(*) AS count FROM story_assertions').get()).toEqual({
        count: 0,
      });
    } finally {
      database.close();
    }

    const believed = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '开场时侦探依据旧线索作出判断。' },
        confidence: 0.8,
        evidence: [{ kind: 'author_decision', note: '人物认知设计。' }],
        expectedStoryBaselineId: proposition.result.baseline.storyBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '设置角色初始误解。',
        stance: 'misinformed',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    if (
      believed?.ok !== true ||
      believed.operation !== 'narrative.setCharacterEpistemicState' ||
      believed.result.changedCharacterEpistemicState === null
    ) {
      throw new Error(`Epistemic state creation failed: ${JSON.stringify(believed)}`);
    }
    const believedState = believed.result.changedCharacterEpistemicState;

    const characterAtZero = await queryCharacter(
      service,
      projectId,
      canonScopeId,
      context.mainBranchId,
      context.mainRealityFrameId,
      believed.result.baseline.storyBaselineId,
      character.entityId,
      propositionVersion.propositionId,
      0,
    );
    expect(characterAtZero.result.states).toMatchObject([
      { epistemicStateId: believedState.epistemicStateId, stance: 'misinformed' },
    ]);
    const audienceBeforeDisclosure = await queryAudience(
      service,
      projectId,
      canonScopeId,
      context.mainBranchId,
      context.mainRealityFrameId,
      believed.result.baseline.storyBaselineId,
      propositionVersion.propositionId,
      0,
    );
    expect(audienceBeforeDisclosure.result.states).toEqual([]);

    const hidden = await service.handle(
      createNarrativeSetAudienceDisclosureStateRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: context.mainBranchId,
        canonScopeId,
        disclosureState: 'hidden',
        discourseRange: { endOrdinal: null, startOrdinal: 0 },
        evidence: [{ kind: 'author_decision', note: '开场不向观众呈现该命题。' }],
        expectedStoryBaselineId: believed.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '设置初始观众揭示状态。',
        source: { kind: 'author_decision', note: '悬疑结构要求。' },
        supersedesDisclosureStateId: null,
      }),
    );
    if (
      hidden?.ok !== true ||
      hidden.operation !== 'narrative.setAudienceDisclosureState' ||
      hidden.result.changedAudienceDisclosureState === null
    ) {
      throw new Error(`Disclosure state creation failed: ${JSON.stringify(hidden)}`);
    }
    const hiddenState = hidden.result.changedAudienceDisclosureState;

    const knows = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '第十个世界时间点取得确证。' },
        confidence: 1,
        evidence: [{ kind: 'author_decision', note: '角色发现真相。' }],
        expectedStoryBaselineId: hidden.result.baseline.storyBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '终止旧认知并确认新认知。',
        stance: 'knows',
        supersedesEpistemicStateId: believedState.epistemicStateId,
        worldRange: { endOrdinal: null, startOrdinal: 10 },
      }),
    );
    if (knows?.ok !== true || knows.operation !== 'narrative.setCharacterEpistemicState') {
      throw new Error(`Epistemic supersession failed: ${JSON.stringify(knows)}`);
    }

    const revealed = await service.handle(
      createNarrativeSetAudienceDisclosureStateRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: context.mainBranchId,
        canonScopeId,
        disclosureState: 'revealed',
        discourseRange: { endOrdinal: null, startOrdinal: 20 },
        evidence: [{ kind: 'author_decision', note: '第二十个叙事时间点揭示真相。' }],
        expectedStoryBaselineId: knows.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '终止隐藏状态并正式揭示。',
        source: { kind: 'author_decision', note: '结构转折。' },
        supersedesDisclosureStateId: hiddenState.disclosureStateId,
      }),
    );
    if (revealed?.ok !== true || revealed.operation !== 'narrative.setAudienceDisclosureState') {
      throw new Error(`Disclosure supersession failed: ${JSON.stringify(revealed)}`);
    }
    const currentBaselineId = revealed.result.baseline.storyBaselineId;

    expect(
      (
        await queryCharacter(
          service,
          projectId,
          canonScopeId,
          context.mainBranchId,
          context.mainRealityFrameId,
          currentBaselineId,
          character.entityId,
          propositionVersion.propositionId,
          9,
        )
      ).result.states,
    ).toMatchObject([{ stance: 'misinformed' }]);
    expect(
      (
        await queryCharacter(
          service,
          projectId,
          canonScopeId,
          context.mainBranchId,
          context.mainRealityFrameId,
          currentBaselineId,
          character.entityId,
          propositionVersion.propositionId,
          10,
        )
      ).result.states,
    ).toMatchObject([{ stance: 'knows' }]);
    expect(
      (
        await queryAudience(
          service,
          projectId,
          canonScopeId,
          context.mainBranchId,
          context.mainRealityFrameId,
          currentBaselineId,
          propositionVersion.propositionId,
          19,
        )
      ).result.states,
    ).toMatchObject([{ disclosureState: 'hidden' }]);
    expect(
      (
        await queryAudience(
          service,
          projectId,
          canonScopeId,
          context.mainBranchId,
          context.mainRealityFrameId,
          currentBaselineId,
          propositionVersion.propositionId,
          20,
        )
      ).result.states,
    ).toMatchObject([{ disclosureState: 'revealed' }]);

    const historical = await queryCharacter(
      service,
      projectId,
      canonScopeId,
      context.mainBranchId,
      context.mainRealityFrameId,
      believed.result.baseline.storyBaselineId,
      character.entityId,
      propositionVersion.propositionId,
      10,
    );
    expect(historical.result.states).toMatchObject([{ stance: 'misinformed' }]);

    const overlapping = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '冲突测试。' },
        confidence: 0.5,
        evidence: [{ kind: 'author_decision', note: '冲突测试。' }],
        expectedStoryBaselineId: currentBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证重叠保护。',
        stance: 'suspects',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 11 },
      }),
    );
    expect(overlapping).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const stale = await service.handle(
      createNarrativeSetAudienceDisclosureStateRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: context.mainBranchId,
        canonScopeId,
        disclosureState: 'hinted',
        discourseRange: { endOrdinal: null, startOrdinal: 30 },
        evidence: [{ kind: 'author_decision', note: '过期基线测试。' }],
        expectedStoryBaselineId: hidden.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证过期基线拒绝。',
        source: { kind: 'author_decision', note: '过期基线测试。' },
        supersedesDisclosureStateId: null,
      }),
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const wrongHolder = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '错误 holder 测试。' },
        confidence: 1,
        evidence: [{ kind: 'author_decision', note: '错误 holder 测试。' }],
        expectedStoryBaselineId: currentBaselineId,
        holderCharacterId: location.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证 holder 类型。',
        stance: 'knows',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 40 },
      }),
    );
    expect(wrongHolder).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const wrongEvent = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { cognitiveCause: 'discovers', kind: 'story_event', storyEventId: randomUUID() },
        confidence: 1,
        evidence: [{ kind: 'author_decision', note: '错误 Event 测试。' }],
        expectedStoryBaselineId: currentBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证 Event 引用。',
        stance: 'knows',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 40 },
      }),
    );
    expect(wrongEvent).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const reusedKey = await service.handle(
      createNarrativeCreatePropositionRequest(randomUUID(), {
        ...propositionRequest.payload,
        canonicalExpression: '同一幂等键的不同意图',
        expectedStoryBaselineId: currentBaselineId,
      }),
    );
    expect(reusedKey).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const alternateBranchId = randomUUID();
    const dreamRealityFrameId = randomUUID();
    const graphDatabase = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      graphDatabase
        .prepare(
          `INSERT INTO narrative_story_branches (
            branch_id, narrative_project_id, canon_scope_id, parent_branch_id, label, created_at
          ) SELECT ?, narrative_project_id, target_canon_scope_id, ?, '认知替代分支', ?
          FROM narrative_projects WHERE project_id = ?`,
        )
        .run(alternateBranchId, context.mainBranchId, new Date().toISOString(), projectId);
      graphDatabase
        .prepare(
          `INSERT INTO narrative_reality_frames (
            reality_frame_id, narrative_project_id, canon_scope_id,
            parent_reality_frame_id, kind, label, created_at
          ) SELECT ?, narrative_project_id, target_canon_scope_id, ?, 'dream', '认知梦境', ?
          FROM narrative_projects WHERE project_id = ?`,
        )
        .run(dreamRealityFrameId, context.mainRealityFrameId, new Date().toISOString(), projectId);
    } finally {
      graphDatabase.close();
    }
    const alternate = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: alternateBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '只在替代分支成立。' },
        confidence: 0.5,
        evidence: [{ kind: 'author_decision', note: '替代分支认知。' }],
        expectedStoryBaselineId: currentBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证分支隔离。',
        stance: 'suspects',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    if (alternate?.ok !== true || alternate.operation !== 'narrative.setCharacterEpistemicState') {
      throw new Error(`Alternate branch state failed: ${JSON.stringify(alternate)}`);
    }
    const dream = await service.handle(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId,
        cause: { kind: 'author_decision', note: '只在梦境现实帧成立。' },
        confidence: 0.6,
        evidence: [{ kind: 'author_decision', note: '梦境认知。' }],
        expectedStoryBaselineId: alternate.result.baseline.storyBaselineId,
        holderCharacterId: character.entityId,
        idempotencyKey: randomUUID(),
        projectId,
        propositionId: propositionVersion.propositionId,
        realityFrameId: dreamRealityFrameId,
        reason: '验证现实帧隔离。',
        stance: 'believes',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    if (dream?.ok !== true || dream.operation !== 'narrative.setCharacterEpistemicState') {
      throw new Error(`Dream state failed: ${JSON.stringify(dream)}`);
    }
    expect(
      (
        await queryCharacter(
          service,
          projectId,
          canonScopeId,
          alternateBranchId,
          context.mainRealityFrameId,
          dream.result.baseline.storyBaselineId,
          character.entityId,
          propositionVersion.propositionId,
          0,
        )
      ).result.states,
    ).toMatchObject([{ stance: 'suspects' }]);
    expect(
      (
        await queryCharacter(
          service,
          projectId,
          canonScopeId,
          context.mainBranchId,
          dreamRealityFrameId,
          dream.result.baseline.storyBaselineId,
          character.entityId,
          propositionVersion.propositionId,
          0,
        )
      ).result.states,
    ).toMatchObject([{ stance: 'believes' }]);

    const auditDatabase = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        auditDatabase
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_cognition_commands) AS commands,
              (SELECT count(*) FROM narrative_cognition_audit_log) AS audits,
              (SELECT count(*) FROM narrative_cognition_outbox) AS outbox`,
          )
          .get(),
      ).toEqual({ audits: 7, commands: 7, outbox: 7 });
    } finally {
      auditDatabase.close();
    }

    await service.close();
    service = await createKernelService({ logger, workspaceRoot });
    const afterRestart = await queryAudience(
      service,
      projectId,
      canonScopeId,
      context.mainBranchId,
      context.mainRealityFrameId,
      dream.result.baseline.storyBaselineId,
      propositionVersion.propositionId,
      20,
    );
    expect(afterRestart.result.states).toMatchObject([{ disclosureState: 'revealed' }]);
    await service.close();
  });

  it('migrates a temporal graph project with an external backup and empty cognition sets', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-cognition-migrate-'));
    cleanupPaths.push(workspaceRoot);
    let service = await createKernelService({ logger, workspaceRoot });
    const projectId = await createProject(service, '九版认知迁移');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '既有时态图在新增认知模型时保持不变。',
        mode: 'original',
        projectId,
        title: '认知迁移',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    const context = initialized.result.currentStoryBaseline;
    const entity = await createEntity(
      service,
      projectId,
      initialized.result.targetCanon.canonScopeId,
      context.storyBaselineId,
      '迁移角色',
      'nos.core.character',
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropEpistemicDisclosureSchema(database);
    } finally {
      database.close();
    }

    service = await createKernelService({ logger, workspaceRoot });
    const world = await service.handle(
      createNarrativeGetWorldStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: entity.baselineId,
        worldOrdinal: 0,
      }),
    );
    expect(world).toMatchObject({
      ok: true,
      result: {
        baseline: { storyBaselineId: entity.baselineId },
        entities: [{ displayName: '迁移角色' }],
      },
    });
    const audience = await queryAudience(
      service,
      projectId,
      initialized.result.targetCanon.canonScopeId,
      context.mainBranchId,
      context.mainRealityFrameId,
      entity.baselineId,
      randomUUID(),
      0,
    );
    expect(audience.result.states).toEqual([]);
    expect(audience.result.propositions).toEqual([]);
    await service.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0010_project_epistemic_disclosure',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0010_project_epistemic_disclosure',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
        '0006_project_creative_classification',
        '0007_project_delivery_classification',
        '0008_project_narrative_ontology_release',
        '0009_project_temporal_narrative_graph',
      ],
    });
  });
});

async function createProject(service: KernelService, name: string): Promise<string> {
  const response = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name,
    }),
  );
  if (response?.ok !== true || response.operation !== 'project.create') {
    throw new Error('Project creation did not succeed.');
  }
  return response.result.projectId;
}

async function createEntity(
  service: KernelService,
  projectId: string,
  canonScopeId: string,
  expectedStoryBaselineId: string,
  displayName: string,
  entityTypeId: 'nos.core.character' | 'nos.core.location',
): Promise<{ readonly baselineId: string; readonly entityId: string }> {
  const response = await service.handle(
    createNarrativeCreateStoryEntityRequest(randomUUID(), {
      aliases: [],
      canonScopeId,
      description: `${displayName}的 Story Bible 身份。`,
      displayName,
      entityTypeId,
      expectedStoryBaselineId,
      idempotencyKey: randomUUID(),
      projectId,
      reason: `创建${displayName}。`,
    }),
  );
  if (
    response?.ok !== true ||
    response.operation !== 'narrative.createStoryEntity' ||
    response.result.changedEntity === null
  ) {
    throw new Error(`Entity creation failed: ${JSON.stringify(response)}`);
  }
  return {
    baselineId: response.result.baseline.storyBaselineId,
    entityId: response.result.changedEntity.storyEntityId,
  };
}

async function queryCharacter(
  service: KernelService,
  projectId: string,
  canonScopeId: string,
  branchId: string,
  realityFrameId: string,
  storyBaselineId: string,
  characterId: string,
  propositionId: string,
  worldOrdinal: number,
) {
  const response = await service.handle(
    createNarrativeGetCharacterKnowledgeRequest(randomUUID(), {
      branchId,
      canonScopeId,
      characterIds: [characterId],
      projectId,
      propositionIds: [propositionId],
      realityFrameId,
      reviewScope: 'accepted',
      storyBaselineId,
      worldOrdinal,
    }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.getCharacterKnowledgeAt') {
    throw new Error(`Character knowledge query failed: ${JSON.stringify(response)}`);
  }
  return response;
}

async function queryAudience(
  service: KernelService,
  projectId: string,
  canonScopeId: string,
  branchId: string,
  realityFrameId: string,
  storyBaselineId: string,
  propositionId: string,
  discourseOrdinal: number,
) {
  const response = await service.handle(
    createNarrativeGetAudienceDisclosureRequest(randomUUID(), {
      audienceScope: 'general',
      branchId,
      canonScopeId,
      discourseOrdinal,
      projectId,
      propositionIds: [propositionId],
      realityFrameId,
      reviewScope: 'accepted',
      storyBaselineId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'narrative.getAudienceDisclosureAt') {
    throw new Error(`Audience disclosure query failed: ${JSON.stringify(response)}`);
  }
  return response;
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
