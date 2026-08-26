import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  createArtifactTrashRequest,
  createCreativeClassificationGetSnapshotRequest,
  createNarrativeAssertStoryFactRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeEndStoryAssertionRequest,
  createNarrativeGetOntologyRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeGetWorldStateRequest,
  createNarrativeInitializeRequest,
  createNarrativeRegisterSourceDocumentRequest,
  createNarrativeRegisterTargetRealizationRequest,
  createNarrativeRecordStoryEventRequest,
  createNarrativeSetClassificationRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
  type StorylineProposal,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import type { StorylineChangeSetIds } from './application/temporal-graph-service';
import { SqliteTemporalGraphRepository } from './infrastructure/sqlite-temporal-graph-repository';
import {
  dropCreativeClassificationSchema,
  dropNarrativeOntologySchema,
  dropScreenplayAgentSchema,
  dropTemporalNarrativeGraphSchema,
  restoreLegacyProjectSettingsSchema,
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

describe('format-neutral Narrative persistence', () => {
  it('does not create Story Graph business rows before Narrative initialization', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('空图谱项目');
    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_story_branches) AS branches,
              (SELECT count(*) FROM narrative_reality_frames) AS frames,
              (SELECT count(*) FROM story_graph_baselines) AS baselines,
              (SELECT count(*) FROM story_entities) AS entities,
              (SELECT count(*) FROM story_events) AS events,
              (SELECT count(*) FROM story_assertions) AS assertions`,
          )
          .get(),
      ).toEqual({ assertions: 0, baselines: 0, branches: 0, entities: 0, events: 0, frames: 0 });
    } finally {
      database.close();
      await service.close();
    }
  });

  it('versions temporal facts and queries world state from an explicit historical Baseline', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('时态故事图');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '领航员在风暴前抵达灯塔。',
        mode: 'original',
        projectId,
        title: '灯塔航线',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    const context = initialized.result.currentStoryBaseline;
    const createEntity = async (
      displayName: string,
      entityTypeId: 'nos.core.character' | 'nos.core.location',
      expectedStoryBaselineId: string,
      idempotencyKey = randomUUID(),
    ) =>
      service.handle(
        createNarrativeCreateStoryEntityRequest(randomUUID(), {
          aliases: [],
          canonScopeId: initialized.result.targetCanon.canonScopeId,
          description: `${displayName}的 Story Bible 身份。`,
          displayName,
          entityTypeId,
          expectedStoryBaselineId,
          idempotencyKey,
          projectId,
          reason: `创建${displayName}。`,
        }),
      );
    const entityKey = randomUUID();
    const character = await createEntity(
      '林澜',
      'nos.core.character',
      context.storyBaselineId,
      entityKey,
    );
    if (character?.ok !== true || character.operation !== 'narrative.createStoryEntity') {
      throw new Error(`Character creation did not succeed: ${JSON.stringify(character)}`);
    }
    const characterEntity = character.result.changedEntity;
    if (characterEntity === null) throw new Error('Character result is missing.');
    const replay = await createEntity(
      '林澜',
      'nos.core.character',
      context.storyBaselineId,
      entityKey,
    );
    expect(replay).toMatchObject({ ok: true, result: character.result });
    const location = await createEntity(
      '北岸灯塔',
      'nos.core.location',
      character.result.baseline.storyBaselineId,
    );
    if (location?.ok !== true || location.operation !== 'narrative.createStoryEntity') {
      throw new Error('Location creation did not succeed.');
    }
    const locationEntity = location.result.changedEntity;
    if (locationEntity === null) throw new Error('Location result is missing.');
    const assertion = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: {
            kind: 'entity',
            storyEntityId: locationEntity.storyEntityId,
          },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'author_decision',
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: { endOrdinal: 30, startOrdinal: 20 },
        evidence: [{ kind: 'author_decision', note: '作者确认角色在此时抵达灯塔。' }],
        expectedStoryBaselineId: location.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '确认角色位置。',
        subject: {
          kind: 'entity',
          storyEntityId: characterEntity.storyEntityId,
        },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 10 },
      }),
    );
    if (assertion?.ok !== true || assertion.operation !== 'narrative.assertStoryFact') {
      throw new Error('Story assertion did not succeed.');
    }
    const changedAssertion = assertion.result.changedAssertion;
    if (changedAssertion === null) throw new Error('Story assertion result is missing.');
    const alternateBranchId = randomUUID();
    const dreamRealityFrameId = randomUUID();
    const graphDatabase = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      graphDatabase
        .prepare(
          `INSERT INTO narrative_story_branches (
            branch_id, narrative_project_id, canon_scope_id, parent_branch_id, label, created_at
          ) SELECT ?, narrative_project_id, target_canon_scope_id, ?, '替代分支', ?
          FROM narrative_projects WHERE project_id = ?`,
        )
        .run(alternateBranchId, context.mainBranchId, new Date().toISOString(), projectId);
      graphDatabase
        .prepare(
          `INSERT INTO narrative_reality_frames (
            reality_frame_id, narrative_project_id, canon_scope_id,
            parent_reality_frame_id, kind, label, created_at
          ) SELECT ?, narrative_project_id, target_canon_scope_id, ?, 'dream', '梦境', ?
          FROM narrative_projects WHERE project_id = ?`,
        )
        .run(dreamRealityFrameId, context.mainRealityFrameId, new Date().toISOString(), projectId);
    } finally {
      graphDatabase.close();
    }
    const alternateAssertion = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: { kind: 'entity', storyEntityId: locationEntity.storyEntityId },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'author_decision',
        branchId: alternateBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: '只在替代分支梦境中成立。' }],
        expectedStoryBaselineId: assertion.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: dreamRealityFrameId,
        reason: '确认替代分支梦境事实。',
        subject: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 10 },
      }),
    );
    if (
      alternateAssertion?.ok !== true ||
      alternateAssertion.operation !== 'narrative.assertStoryFact' ||
      alternateAssertion.result.changedAssertion === null
    ) {
      throw new Error('Alternate branch assertion did not succeed.');
    }
    const event = await service.handle(
      createNarrativeRecordStoryEventRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        discourseRange: { endOrdinal: 30, startOrdinal: 20 },
        eventType: 'movement',
        evidence: [{ kind: 'author_decision', note: '作者确认移动事件。' }],
        expectedStoryBaselineId: alternateAssertion.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        locationEntityId: locationEntity.storyEntityId,
        participants: [{ role: 'actor', storyEntityId: characterEntity.storyEntityId }],
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '记录抵达事件。',
        title: '林澜抵达北岸灯塔',
        worldRange: { endOrdinal: 11, startOrdinal: 10 },
      }),
    );
    if (event?.ok !== true || event.operation !== 'narrative.recordStoryEvent') {
      throw new Error('Story Event did not succeed.');
    }
    const overlappingLocation = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: { kind: 'entity', storyEntityId: locationEntity.storyEntityId },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'author_decision',
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: '重叠位置不应静默覆盖。' }],
        expectedStoryBaselineId: event.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '尝试写入重叠位置。',
        subject: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: 30, startOrdinal: 15 },
      }),
    );
    expect(overlappingLocation).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    const currentState = await service.handle(
      createNarrativeGetWorldStateRequest(randomUUID(), {
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        entityIds: [characterEntity.storyEntityId],
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: event.result.baseline.storyBaselineId,
        worldOrdinal: 10,
      }),
    );
    if (currentState?.ok !== true) {
      throw new Error(`World state query failed: ${JSON.stringify(currentState)}`);
    }
    expect(currentState).toMatchObject({
      ok: true,
      result: {
        assertions: [{ predicateDefinitionId: 'nos.rel.located_at' }],
        entities: [{ displayName: '林澜' }],
        events: [{ eventType: 'movement', title: '林澜抵达北岸灯塔' }],
        inverseRelations: [
          {
            inversePredicateDefinitionId: 'nos.rel.contains',
            object: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
            sourceAssertionId: changedAssertion.assertionId,
            sourcePredicateDefinitionId: 'nos.rel.located_at',
            subject: { kind: 'entity', storyEntityId: locationEntity.storyEntityId },
          },
        ],
      },
    });
    const alternateState = await service.handle(
      createNarrativeGetWorldStateRequest(randomUUID(), {
        branchId: alternateBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: dreamRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: event.result.baseline.storyBaselineId,
        worldOrdinal: 10,
      }),
    );
    expect(alternateState).toMatchObject({
      ok: true,
      result: {
        assertions: [{ assertionId: alternateAssertion.result.changedAssertion.assertionId }],
        events: [],
      },
    });
    const ended = await service.handle(
      createNarrativeEndStoryAssertionRequest(randomUUID(), {
        assertionId: changedAssertion.assertionId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        endWorldOrdinal: 20,
        expectedStoryBaselineId: event.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '角色离开灯塔。',
      }),
    );
    if (ended?.ok !== true || ended.operation !== 'narrative.endStoryAssertion') {
      throw new Error('Assertion termination did not succeed.');
    }
    const invalidRangeType = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'author_decision',
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: '错误的 Relation range。' }],
        expectedStoryBaselineId: ended.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证 Relation range。',
        subject: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 20 },
      }),
    );
    expect(invalidRangeType).toMatchObject({
      error: { code: 'VALIDATION_ERROR', message: expect.stringMatching(/range/u) },
      ok: false,
    });
    const invalidScalarKind = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          predicateDefinitionId: 'nos.field.character.name',
          predicateKind: 'field',
          scalarValue: { kind: 'boolean', value: true },
        },
        assertionKind: 'author_decision',
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: '错误的 Field value kind。' }],
        expectedStoryBaselineId: ended.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '验证 Field value kind。',
        subject: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    expect(invalidScalarKind).toMatchObject({
      error: { code: 'VALIDATION_ERROR', message: expect.stringMatching(/scalar/u) },
      ok: false,
    });
    const scalarFact = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          predicateDefinitionId: 'nos.field.character.name',
          predicateKind: 'field',
          scalarValue: { kind: 'string', value: '林澜' },
        },
        assertionKind: 'author_decision',
        branchId: context.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: '作者确认角色姓名。' }],
        expectedStoryBaselineId: ended.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: context.mainRealityFrameId,
        reason: '确认角色姓名字段。',
        subject: { kind: 'entity', storyEntityId: characterEntity.storyEntityId },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    expect(scalarFact).toMatchObject({
      ok: true,
      result: {
        changedAssertion: {
          predicateDefinitionId: 'nos.field.character.name',
          scalarValue: { kind: 'string', value: '林澜' },
        },
      },
    });
    await expect(
      service.handle(
        createNarrativeGetWorldStateRequest(randomUUID(), {
          branchId: context.mainBranchId,
          canonScopeId: initialized.result.targetCanon.canonScopeId,
          entityIds: [],
          projectId,
          realityFrameId: context.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: ended.result.baseline.storyBaselineId,
          worldOrdinal: 20,
        }),
      ),
    ).resolves.toMatchObject({ ok: true, result: { assertions: [] } });
    await expect(
      service.handle(
        createNarrativeGetWorldStateRequest(randomUUID(), {
          branchId: context.mainBranchId,
          canonScopeId: initialized.result.targetCanon.canonScopeId,
          entityIds: [],
          projectId,
          realityFrameId: context.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: assertion.result.baseline.storyBaselineId,
          worldOrdinal: 20,
        }),
      ),
    ).resolves.toMatchObject({
      ok: true,
      result: { assertions: [{ assertionId: changedAssertion.assertionId }] },
    });
    const stale = await createEntity(
      '过期写入',
      'nos.core.location',
      assertion.result.baseline.storyBaselineId,
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_fact_change_sets) AS changeSets,
              (SELECT count(*) FROM narrative_graph_audit_log) AS audits,
              (SELECT count(*) FROM narrative_graph_outbox) AS outboxEvents`,
          )
          .get(),
      ).toEqual({ audits: 7, changeSets: 7, outboxEvents: 7 });
    } finally {
      database.close();
    }
    await service.close();
  });

  it('rolls back an invalid Storyline ChangeSet and revisions keep the stable Event identity', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('原子故事线');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '守塔人在风暴前违令点灯。',
        mode: 'original',
        projectId,
        title: '原子故事线',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    const baseline = initialized.result.currentStoryBaseline;
    const character = await service.handle(
      createNarrativeCreateStoryEntityRequest(randomUUID(), {
        aliases: [],
        canonScopeId: baseline.canonScopeId,
        description: '灯塔守望者。',
        displayName: '守塔人',
        entityTypeId: 'nos.core.character',
        expectedStoryBaselineId: baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '建立守塔人。',
      }),
    );
    if (
      character?.ok !== true ||
      character.operation !== 'narrative.createStoryEntity' ||
      character.result.changedEntity === null
    ) {
      throw new Error('Character creation did not succeed.');
    }
    const location = await service.handle(
      createNarrativeCreateStoryEntityRequest(randomUUID(), {
        aliases: [],
        canonScopeId: baseline.canonScopeId,
        description: '风暴海岸的灯塔。',
        displayName: '北岸灯塔',
        entityTypeId: 'nos.core.location',
        expectedStoryBaselineId: character.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '建立北岸灯塔。',
      }),
    );
    if (
      location?.ok !== true ||
      location.operation !== 'narrative.createStoryEntity' ||
      location.result.changedEntity === null
    ) {
      throw new Error('Location creation did not succeed.');
    }
    await service.close();

    const projectRoot = path.join(workspaceRoot, 'projects', `${projectId}.nosproj`);
    const repository = await SqliteTemporalGraphRepository.open({ projectId, projectRoot });
    const coordinates = {
      branchId: baseline.mainBranchId,
      canonScopeId: baseline.canonScopeId,
      projectId,
      realityFrameId: baseline.mainRealityFrameId,
    };
    const invalidProposal: StorylineProposal = {
      eventRevisions: [],
      events: [
        {
          action: '守塔人点亮灯塔。',
          causalPredecessors: [],
          discourseRange: { endOrdinal: 2, startOrdinal: 1 },
          eventType: 'action' as const,
          evidenceNote: '原子回滚测试。',
          location: { storyEntityId: location.result.changedEntity.storyEntityId },
          objective: '向海面示警。',
          outcome: '灯塔亮起。',
          participants: [
            { role: 'actor' as const, storyEntityId: character.result.changedEntity.storyEntityId },
          ],
          proposedEventKey: 'light_tower',
          stateDeltas: [
            locatedAtDelta(
              character.result.changedEntity.storyEntityId,
              location.result.changedEntity.storyEntityId,
            ),
            locatedAtDelta(
              character.result.changedEntity.storyEntityId,
              location.result.changedEntity.storyEntityId,
            ),
          ],
          title: '风暴前点亮灯塔',
          trigger: '风暴逼近。',
          turn: '守塔人违背封灯命令。',
          worldRange: { endOrdinal: 2, startOrdinal: 1 },
        },
      ],
      openQuestions: [],
      rationale: '验证整批事务回滚。',
      stageId: 'storyline' as const,
      summary: '无效重复状态变化',
    };
    const baseEvent = invalidProposal.events[0];
    if (baseEvent === undefined) throw new Error('Storyline test event is unavailable.');
    const { proposedEventKey, ...revisionEvent } = baseEvent;
    expect(proposedEventKey).toBe('light_tower');
    const invalidIds = storylineIds({ assertions: 2, events: 1, stateDeltas: 2 });
    expect(() =>
      repository.applyStorylineChangeSet(
        {
          ...coordinates,
          expectedStoryBaselineId: location.result.baseline.storyBaselineId,
          idempotencyKey: randomUUID(),
          proposal: invalidProposal,
          reason: '验证原子回滚。',
        },
        invalidIds,
      ),
    ).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    const afterRollback = await repository.getWorldState({
      ...coordinates,
      entityIds: [],
      reviewScope: 'accepted',
      storyBaselineId: location.result.baseline.storyBaselineId,
      worldOrdinal: 2_147_483_647,
    });
    expect(afterRollback.events).toHaveLength(0);

    const firstIds = storylineIds({ events: 1 });
    const first = await repository.applyStorylineChangeSet(
      {
        ...coordinates,
        expectedStoryBaselineId: location.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        proposal: {
          ...invalidProposal,
          events: [{ ...baseEvent, stateDeltas: [] }],
          rationale: '建立可修订的正式事件。',
          summary: '点灯事件',
        },
        reason: '建立点灯事件。',
      },
      firstIds,
    );
    const storyEventId = firstIds.eventIds[0];
    const firstVersionId = firstIds.eventVersionIds[0];
    if (storyEventId === undefined || firstVersionId === undefined) {
      throw new Error('Event ID allocation failed.');
    }
    const revisionIds = storylineIds({ revisions: 1 });
    const revised = await repository.applyStorylineChangeSet(
      {
        ...coordinates,
        expectedStoryBaselineId: first.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        proposal: {
          eventRevisions: [
            {
              ...revisionEvent,
              action: '守塔人用备用燃料重新点亮主灯。',
              expectedStoryEventVersionId: firstVersionId,
              outcome: '主灯恢复并照亮禁航区。',
              stateDeltas: [],
              storyEventId,
              title: '守塔人重新点亮主灯',
            },
          ],
          events: [],
          openQuestions: [],
          rationale: '只修订用户点名的正式事件。',
          stageId: 'storyline',
          summary: '点灯事件修订',
        },
        reason: '修订点灯事件。',
      },
      revisionIds,
    );
    const state = await repository.getWorldState({
      ...coordinates,
      entityIds: [],
      reviewScope: 'accepted',
      storyBaselineId: revised.baseline.storyBaselineId,
      worldOrdinal: 2_147_483_647,
    });
    expect(state.events).toEqual([
      expect.objectContaining({
        outcome: '主灯恢复并照亮禁航区。',
        storyEventId,
        title: '守塔人重新点亮主灯',
        version: 2,
      }),
    ]);
    expect(revised.baseline.version).toBe(first.baseline.version + 1);
    await repository.close();
  });

  it('initializes an original Narrative and registers an immutable target realization', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('原创故事');
    await expect(
      service.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      ok: true,
      result: { projectId, state: 'not_initialized' },
    });
    const uninitializedDatabase = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        uninitializedDatabase
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_ontology_releases) AS releases,
              (SELECT count(*) FROM narrative_ontology_bindings) AS bindings`,
          )
          .get(),
      ).toEqual({ bindings: 0, releases: 1 });
    } finally {
      uninitializedDatabase.close();
    }
    const idempotencyKey = randomUUID();
    const initializePayload = {
      idempotencyKey,
      logline: '失忆的航海家必须在风暴前找回真实身份。',
      mode: 'original' as const,
      projectId,
      title: '逆风之海',
    };
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), initializePayload),
    );
    const replayed = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), initializePayload),
    );
    expect(initialized).toMatchObject({
      ok: true,
      operation: 'narrative.initialize',
      result: {
        currentStoryBaseline: { ontologyVersionKey: 'core:narrative:v1', version: 1 },
        currentStoryDesign: { title: '逆风之海', version: 1 },
        mode: 'original',
        sourceCanons: [],
        sources: [],
        targetCanon: { kind: 'target' },
      },
    });
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    expect(replayed).toMatchObject({ ok: true, result: initialized.result });
    const ontology = await service.handle(
      createNarrativeGetOntologyRequest(randomUUID(), projectId),
    );
    expect(ontology).toMatchObject({
      ok: true,
      operation: 'narrative.getOntology',
      result: {
        binding: {
          narrativeProjectId: initialized.result.narrativeProjectId,
          ontologyReleaseId: 'core:narrative:v1',
          projectId,
          version: 1,
        },
        projectId,
        release: {
          ontologyReleaseId: 'core:narrative:v1',
          packageId: 'core:narrative',
          status: 'published',
        },
        state: 'ready',
      },
    });
    if (ontology?.ok !== true || ontology.operation !== 'narrative.getOntology') {
      throw new Error('Narrative Ontology query did not succeed.');
    }
    if (ontology.result.state !== 'ready') {
      throw new Error('Narrative Ontology was not bound.');
    }
    expect(ontology.result.release.types.length).toBeGreaterThanOrEqual(10);
    expect(ontology.result.release.fields.length).toBeGreaterThanOrEqual(10);
    expect(ontology.result.release.relations.length).toBeGreaterThanOrEqual(10);
    expect(JSON.stringify(ontology)).not.toContain(workspaceRoot);

    const sourcePath = path.join(workspaceRoot, 'draft.md');
    await writeFile(sourcePath, '# 第一幕\n风暴逼近。\n', 'utf8');
    const artifactId = await importDocument(service, projectId, sourcePath);
    const registrationKey = randomUUID();
    const registrationPayload = {
      artifactId,
      idempotencyKey: registrationKey,
      projectId,
      realizationType: 'screenplay' as const,
      title: '逆风之海 第一稿',
    };
    const registered = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), registrationPayload),
    );
    expect(registered).toMatchObject({
      ok: true,
      operation: 'narrative.registerTargetRealization',
      result: {
        realizations: [
          {
            artifact: { artifactId, displayName: 'draft.md', mediaType: 'text/markdown' },
            canonScopeId: initialized.result.targetCanon.canonScopeId,
            parentVersionId: null,
            realizationType: 'screenplay',
            storyBaselineId: initialized.result.currentStoryBaseline.storyBaselineId,
            version: 1,
          },
        ],
      },
    });
    expect(JSON.stringify(registered)).not.toContain(sourcePath);
    expect(JSON.stringify(registered)).not.toContain('风暴逼近');

    await service.handle(
      createArtifactTrashRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    const replayAfterTrash = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), registrationPayload),
    );
    expect(replayAfterTrash).toMatchObject({
      ok: true,
      result: registered?.ok ? registered.result : {},
    });
    const rejected = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), {
        ...registrationPayload,
        idempotencyKey: randomUUID(),
      }),
    );
    expect(rejected).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    await service.close();

    const restarted = await createKernelService({ logger, workspaceRoot });
    const persisted = await restarted.handle(
      createNarrativeGetOverviewRequest(randomUUID(), projectId),
    );
    expect(persisted).toMatchObject({
      ok: true,
      result: { realizations: [{ artifact: { artifactId } }], sources: [] },
    });
    await expect(
      restarted.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      ok: true,
      result: { binding: { version: 1 }, state: 'ready' },
    });
    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_commands) AS commands,
              (SELECT count(*) FROM narrative_audit_log) AS audits,
              (SELECT count(*) FROM narrative_outbox) AS outboxEvents,
              (SELECT count(*) FROM narrative_ontology_binding_versions) AS ontologyBindings,
              (SELECT count(*) FROM narrative_ontology_audit_log) AS ontologyAudits,
              (SELECT count(*) FROM narrative_ontology_outbox) AS ontologyOutboxEvents`,
          )
          .get(),
      ).toEqual({
        audits: 2,
        commands: 2,
        ontologyAudits: 1,
        ontologyBindings: 1,
        ontologyOutboxEvents: 1,
        outboxEvents: 2,
      });
    } finally {
      database.close();
    }
    await restarted.close();
  });

  it('isolates adaptation sources from the Target Canon and rejects target realization', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('改编故事');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '把长篇小说改编为短剧。',
        mode: 'adaptation',
        projectId,
        title: '雾城来信',
      }),
    );
    const sourcePath = path.join(workspaceRoot, 'novel.txt');
    await writeFile(sourcePath, '第一章：来信抵达。', 'utf8');
    const artifactId = await importDocument(service, projectId, sourcePath);
    const registered = await service.handle(
      createNarrativeRegisterSourceDocumentRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
        sourceDocumentType: 'novel',
        title: '雾城来信 原著',
      }),
    );
    expect(registered).toMatchObject({
      ok: true,
      result: {
        mode: 'adaptation',
        realizations: [],
        sourceCanons: [{ kind: 'source' }],
        sources: [{ artifact: { artifactId }, sourceDocumentType: 'novel' }],
      },
    });
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    if (registered?.ok !== true || registered.operation !== 'narrative.registerSourceDocument') {
      throw new Error('Source registration did not succeed.');
    }
    expect(registered.result.sourceCanons[0]?.canonScopeId).not.toBe(
      initialized.result.targetCanon.canonScopeId,
    );
    expect(registered.result.currentStoryBaseline.canonScopeId).toBe(
      initialized.result.targetCanon.canonScopeId,
    );

    const targetCharacter = await service.handle(
      createNarrativeCreateStoryEntityRequest(randomUUID(), {
        aliases: [],
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        description: '目标改编中的角色。',
        displayName: '改编角色',
        entityTypeId: 'nos.core.character',
        expectedStoryBaselineId: registered.result.currentStoryBaseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '创建目标改编角色。',
      }),
    );
    if (
      targetCharacter?.ok !== true ||
      targetCharacter.operation !== 'narrative.createStoryEntity' ||
      targetCharacter.result.changedEntity === null
    ) {
      throw new Error('Target character creation did not succeed.');
    }
    const targetLocation = await service.handle(
      createNarrativeCreateStoryEntityRequest(randomUUID(), {
        aliases: [],
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        description: '目标改编中的地点。',
        displayName: '改编地点',
        entityTypeId: 'nos.core.location',
        expectedStoryBaselineId: targetCharacter.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '创建目标改编地点。',
      }),
    );
    if (
      targetLocation?.ok !== true ||
      targetLocation.operation !== 'narrative.createStoryEntity' ||
      targetLocation.result.changedEntity === null
    ) {
      throw new Error('Target location creation did not succeed.');
    }
    const sourceDocumentVersionId = registered.result.sources[0]?.sourceDocumentVersionId;
    if (sourceDocumentVersionId === undefined) throw new Error('Source Document is missing.');
    const adaptationFact = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: {
            kind: 'entity',
            storyEntityId: targetLocation.result.changedEntity.storyEntityId,
          },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'adaptation_decision',
        branchId: initialized.result.currentStoryBaseline.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [
          {
            kind: 'source_document',
            locatorLabel: '第一章：来信抵达',
            sourceDocumentVersionId,
          },
        ],
        expectedStoryBaselineId: targetLocation.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: initialized.result.currentStoryBaseline.mainRealityFrameId,
        reason: '确认目标改编事实并引用原作证据。',
        subject: {
          kind: 'entity',
          storyEntityId: targetCharacter.result.changedEntity.storyEntityId,
        },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
    expect(adaptationFact).toMatchObject({
      ok: true,
      result: {
        changedAssertion: {
          assertionKind: 'adaptation_decision',
          evidence: [{ kind: 'source_document', sourceDocumentVersionId }],
        },
      },
    });
    if (adaptationFact?.ok !== true || adaptationFact.operation !== 'narrative.assertStoryFact') {
      throw new Error('Adaptation fact did not succeed.');
    }
    const sourceFactRejected = await service.handle(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: {
            kind: 'entity',
            storyEntityId: targetLocation.result.changedEntity.storyEntityId,
          },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'source_explicit',
        branchId: initialized.result.currentStoryBaseline.mainBranchId,
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [
          {
            kind: 'source_document',
            locatorLabel: '第一章：来信抵达',
            sourceDocumentVersionId,
          },
        ],
        expectedStoryBaselineId: adaptationFact.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId,
        realityFrameId: initialized.result.currentStoryBaseline.mainRealityFrameId,
        reason: '不得把原作显式事实写入目标正典。',
        subject: {
          kind: 'entity',
          storyEntityId: targetCharacter.result.changedEntity.storyEntityId,
        },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 1 },
      }),
    );
    expect(sourceFactRejected).toMatchObject({
      error: { code: 'VALIDATION_ERROR', message: expect.stringMatching(/Canon/u) },
      ok: false,
    });

    const targetRejected = await service.handle(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
        realizationType: 'screenplay',
        title: '改编稿',
      }),
    );
    expect(targetRejected).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const foreignProjectId = await createProjectInService(service, '其他项目');
    const foreignPath = path.join(workspaceRoot, 'foreign.txt');
    await writeFile(foreignPath, 'foreign project document', 'utf8');
    const foreignArtifactId = await importDocument(service, foreignProjectId, foreignPath);
    const crossProjectRejected = await service.handle(
      createNarrativeRegisterSourceDocumentRequest(randomUUID(), {
        artifactId: foreignArtifactId,
        idempotencyKey: randomUUID(),
        projectId,
        sourceDocumentType: 'reference',
        title: '跨项目来源',
      }),
    );
    expect(crossProjectRejected).toMatchObject({ error: { code: 'NOT_FOUND' }, ok: false });

    const conflict = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '不同意图。',
        mode: 'original',
        projectId,
        title: '另一故事',
      }),
    );
    expect(conflict).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });
    await service.close();
  });

  it('migrates a version 4 project with an external backup and Artifact inventory', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('四版项目');
    const sourcePath = path.join(workspaceRoot, 'existing.txt');
    await writeFile(sourcePath, 'existing narrative document', 'utf8');
    await importDocument(service, projectId, sourcePath);
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, projectId, 'story-video');
      dropCreativeClassificationSchema(database);
      database.exec(`
        DROP TABLE narrative_outbox;
        DROP TABLE narrative_audit_log;
        DROP TABLE narrative_commands;
        DROP TABLE narrative_realization_versions;
        DROP TABLE narrative_realizations;
        DROP TABLE source_document_versions;
        DROP TABLE source_works;
        DROP TABLE story_baselines;
        DROP TABLE story_design_versions;
        DROP TABLE canon_scopes;
        DROP TABLE narrative_projects;
        DELETE FROM schema_migrations WHERE migration_id IN (
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification'
        );
      `);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    await expect(
      restarted.handle(createNarrativeGetOverviewRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({ ok: true, result: null });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0005_project_format_neutral_narrative',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly artifacts: readonly unknown[];
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      artifacts: [expect.objectContaining({ size: 27 })],
      beforeMigrationId: '0005_project_format_neutral_narrative',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
      ],
    });
  });

  it('keeps Source and Target classifications independent with versioned impacts', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('分类隔离');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '把古代原作改编为现代都市商战。',
        mode: 'adaptation',
        projectId,
        title: '城阙之间',
      }),
    );
    const sourcePath = path.join(workspaceRoot, 'source.txt');
    await writeFile(sourcePath, '古代架空世界中的宫廷权谋。', 'utf8');
    const artifactId = await importDocument(service, projectId, sourcePath);
    const sourceRegistered = await service.handle(
      createNarrativeRegisterSourceDocumentRequest(randomUUID(), {
        artifactId,
        idempotencyKey: randomUUID(),
        projectId,
        sourceDocumentType: 'novel',
        title: '城阙之间 原作',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    if (
      sourceRegistered?.ok !== true ||
      sourceRegistered.operation !== 'narrative.registerSourceDocument'
    ) {
      throw new Error('Source registration did not succeed.');
    }
    const sourceCanonScopeId = sourceRegistered.result.sourceCanons[0]?.canonScopeId;
    if (sourceCanonScopeId === undefined) throw new Error('Source Canon was not created.');

    const initialSnapshot = await service.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    expect(initialSnapshot).toMatchObject({
      ok: true,
      operation: 'creativeClassification.getSnapshot',
      result: {
        delivery: {
          contentFormTermId: 'nos.delivery.form.story_video',
          version: 1,
        },
        narrative: {
          scopes: [
            { canonScope: { kind: 'target' }, currentClassification: null },
            { canonScope: { kind: 'source' }, currentClassification: null },
          ],
          state: 'ready',
        },
        visual: { state: 'not_configured' },
      },
    });

    const sourceKey = randomUUID();
    const sourcePayload = {
      canonScopeId: sourceCanonScopeId,
      expectedCurrentVersionId: null,
      idempotencyKey: sourceKey,
      projectId,
      reason: '记录原作分类，不覆盖目标改编。',
      selection: ancientFantasySelection(),
      vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
    };
    const sourceClassification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), sourcePayload),
    );
    const sourceReplay = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), sourcePayload),
    );
    expect(sourceClassification).toMatchObject({
      ok: true,
      result: {
        canonKind: 'source',
        selection: {
          storyEraTermId: 'nos.narrative.era.ancient',
          worldModeTermId: 'nos.narrative.world.fantasy_world',
        },
        version: 1,
      },
    });
    expect(sourceReplay).toEqual(
      sourceClassification?.ok === true
        ? { ...sourceClassification, requestId: sourceReplay?.requestId }
        : sourceClassification,
    );
    if (
      sourceClassification?.ok !== true ||
      sourceClassification.operation !== 'narrative.setClassification'
    ) {
      throw new Error('Source classification did not succeed.');
    }
    const updatedSourceClassification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        ...sourcePayload,
        expectedCurrentVersionId: sourceClassification.result.narrativeClassificationVersionId,
        idempotencyKey: randomUUID(),
        reason: '把原作基调调整为暗黑。',
        selection: { ...sourcePayload.selection, toneTermIds: ['nos.narrative.tone.dark'] },
      }),
    );
    expect(updatedSourceClassification).toMatchObject({
      ok: true,
      result: {
        changeSet: {
          changeItems: [{ dimensionId: 'narrative.tone' }],
          oldClassificationVersionId: sourceClassification.result.narrativeClassificationVersionId,
        },
        impactAssessment: {
          items: [
            expect.objectContaining({ area: 'music-and-tone', severity: 'advisory' }),
            expect.objectContaining({ area: 'prompts', severity: 'advisory' }),
          ],
        },
        version: 2,
      },
    });

    const targetClassification = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        canonScopeId: initialized.result.targetCanon.canonScopeId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '目标改编迁移到当代都市商战。',
        selection: contemporaryBusinessSelection(),
        vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
      }),
    );
    expect(targetClassification).toMatchObject({
      ok: true,
      result: {
        canonKind: 'target',
        selection: {
          settingTermIds: ['nos.narrative.setting.urban', 'nos.narrative.setting.workplace'],
          storyEraTermId: 'nos.narrative.era.contemporary',
          worldModeTermId: 'nos.narrative.world.real_world',
        },
      },
    });

    const wrongDimension = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        ...sourcePayload,
        idempotencyKey: randomUUID(),
        selection: {
          ...sourcePayload.selection,
          storyEraTermId: 'nos.visual.medium.two_d_animation',
        },
      }),
    );
    expect(wrongDimension).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    const stale = await service.handle(
      createNarrativeSetClassificationRequest(randomUUID(), {
        ...sourcePayload,
        idempotencyKey: randomUUID(),
        reason: '尝试以过期版本更新。',
        selection: { ...sourcePayload.selection, toneTermIds: ['nos.narrative.tone.dark'] },
      }),
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const finalSnapshot = await service.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    expect(finalSnapshot).toMatchObject({
      ok: true,
      result: {
        narrative: {
          scopes: [
            {
              canonScope: { kind: 'target' },
              currentClassification: {
                selection: { storyEraTermId: 'nos.narrative.era.contemporary' },
              },
            },
            {
              canonScope: { kind: 'source' },
              currentClassification: {
                selection: { storyEraTermId: 'nos.narrative.era.ancient' },
              },
            },
          ],
        },
      },
    });
    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM narrative_classification_versions) AS versions,
              (SELECT count(*) FROM narrative_classification_change_sets) AS changeSets,
              (SELECT count(*) FROM narrative_classification_impact_assessments) AS impacts,
              (SELECT count(*) FROM narrative_classification_audit_log) AS audits,
              (SELECT count(*) FROM narrative_classification_outbox) AS outboxEvents`,
          )
          .get(),
      ).toEqual({ audits: 3, changeSets: 3, impacts: 3, outboxEvents: 3, versions: 3 });
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await service.close();
  });

  it('migrates a version 7 Narrative to a project-bound Ontology release with a backup', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('七版本体项目');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '旧故事基线获得显式的版本化本体绑定。',
        mode: 'original',
        projectId,
        title: '本体迁移',
      }),
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropNarrativeOntologySchema(database);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    await expect(
      restarted.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      ok: true,
      result: {
        binding: {
          ontologyReleaseId: 'core:narrative:v1',
          reason: 'Existing Story Baseline ontology binding.',
          version: 1,
        },
        release: { ontologyReleaseId: 'core:narrative:v1' },
        state: 'ready',
      },
    });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0008_project_narrative_ontology_release',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toEqual(
      expect.objectContaining({
        beforeMigrationId: '0008_project_narrative_ontology_release',
        sourceDatabaseMigrations: [
          '0001_project_metadata',
          '0002_project_setting_snapshots',
          '0003_project_setting_snapshot_ownership',
          '0004_project_artifact_store',
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification',
        ],
      }),
    );
  });

  it('migrates a version 8 Narrative to an empty temporal graph with a backup', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('八版时态图项目');
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '旧故事基线只获得图上下文，不伪造任何事实。',
        mode: 'original',
        projectId,
        title: '时态图迁移',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization did not succeed.');
    }
    const initialBaselineId = initialized.result.currentStoryBaseline.storyBaselineId;
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropTemporalNarrativeGraphSchema(database);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    const overview = await restarted.handle(
      createNarrativeGetOverviewRequest(randomUUID(), projectId),
    );
    if (overview?.ok !== true || overview.operation !== 'narrative.getOverview') {
      throw new Error('Migrated Narrative overview was not available.');
    }
    if (overview.result === null) throw new Error('Migrated Narrative was not initialized.');
    expect(overview.result.currentStoryBaseline).toMatchObject({
      mainRealityFrameId: expect.any(String),
      storyBaselineId: initialBaselineId,
      version: 1,
    });
    const graph = await restarted.handle(
      createNarrativeGetWorldStateRequest(randomUUID(), {
        branchId: overview.result.currentStoryBaseline.mainBranchId,
        canonScopeId: overview.result.targetCanon.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: overview.result.currentStoryBaseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: initialBaselineId,
        worldOrdinal: 0,
      }),
    );
    expect(graph).toMatchObject({
      ok: true,
      result: { assertions: [], entities: [], events: [] },
    });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0009_project_temporal_narrative_graph',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0009_project_temporal_narrative_graph',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
        '0006_project_creative_classification',
        '0007_project_delivery_classification',
        '0008_project_narrative_ontology_release',
      ],
    });
  });

  it('rejects a tampered immutable Ontology release', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('本体完整性项目');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '本体内容变更必须发布新版本，不能静默覆写。',
        mode: 'original',
        projectId,
        title: '完整性检查',
      }),
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      database
        .prepare(
          `UPDATE narrative_ontology_type_definitions SET label = ?
          WHERE ontology_release_id = 'core:narrative:v1' AND type_id = 'nos.core.character'`,
        )
        .run('被静默修改的角色');
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    await expect(
      restarted.handle(createNarrativeGetOntologyRequest(randomUUID(), projectId)),
    ).resolves.toMatchObject({
      error: { code: 'DEPENDENCY_ERROR', message: expect.stringMatching(/integrity/u) },
      ok: false,
    });
    await restarted.close();
  });

  it('migrates a version 5 project without reinterpreting its legacy Content Form', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService('五版分类项目');
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '旧项目保持原有故事与交付语义。',
        mode: 'original',
        projectId,
        title: '旧项目',
      }),
    );
    await service.close();

    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      dropScreenplayAgentSchema(database);
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, projectId, 'story-video');
      dropCreativeClassificationSchema(database);
      database
        .prepare(
          "DELETE FROM schema_migrations WHERE migration_id = '0006_project_creative_classification'",
        )
        .run();
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    const overview = await restarted.handle(
      createNarrativeGetOverviewRequest(randomUUID(), projectId),
    );
    const classification = await restarted.handle(
      createCreativeClassificationGetSnapshotRequest(randomUUID(), projectId),
    );
    expect(overview).toMatchObject({
      ok: true,
      result: { currentStoryDesign: { title: '旧项目' }, mode: 'original' },
    });
    expect(classification).toMatchObject({
      ok: true,
      result: {
        delivery: {
          contentFormTermId: 'nos.delivery.form.unspecified',
          version: 1,
        },
        narrative: {
          scopes: [{ canonScope: { kind: 'target' }, currentClassification: null }],
        },
        visual: { state: 'not_configured' },
      },
    });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0006_project_creative_classification',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      beforeMigrationId: '0006_project_creative_classification',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
        '0004_project_artifact_store',
        '0005_project_format_neutral_narrative',
      ],
    });
  });
});

function ancientFantasySelection() {
  return {
    primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
    secondaryGenreTermIds: ['nos.narrative.genre.romance', 'nos.narrative.genre.suspense'],
    settingTermIds: ['nos.narrative.setting.jianghu', 'nos.narrative.setting.palace'],
    storyEraTermId: 'nos.narrative.era.ancient',
    toneTermIds: ['nos.narrative.tone.restrained'],
    worldModeTermId: 'nos.narrative.world.fantasy_world',
  };
}

function contemporaryBusinessSelection() {
  return {
    primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
    secondaryGenreTermIds: ['nos.narrative.genre.crime'],
    settingTermIds: ['nos.narrative.setting.urban', 'nos.narrative.setting.workplace'],
    storyEraTermId: 'nos.narrative.era.contemporary',
    toneTermIds: ['nos.narrative.tone.fast_paced', 'nos.narrative.tone.realistic'],
    worldModeTermId: 'nos.narrative.world.real_world',
  };
}

function locatedAtDelta(storyEntityId: string, locationEntityId: string) {
  return {
    discourseRange: { endOrdinal: null, startOrdinal: 2 },
    kind: 'assert_fact' as const,
    object: { storyEntityId: locationEntityId },
    predicateDefinitionId: 'nos.rel.located_at',
    predicateKind: 'relation' as const,
    subject: { storyEntityId },
    supersedesAssertionId: null,
    worldRange: { endOrdinal: null, startOrdinal: 2 },
  };
}

function storylineIds(input: {
  readonly assertions?: number;
  readonly causalAssertions?: number;
  readonly events?: number;
  readonly revisions?: number;
  readonly stateDeltas?: number;
  readonly terminations?: number;
}): StorylineChangeSetIds {
  const createMany = (count = 0): readonly string[] =>
    Array.from({ length: count }, () => randomUUID());
  return {
    assertionEvidenceIds: createMany(input.assertions),
    assertionIds: createMany(input.assertions),
    auditId: randomUUID(),
    causalAssertionEvidenceIds: createMany(input.causalAssertions),
    causalAssertionIds: createMany(input.causalAssertions),
    eventEvidenceIds: createMany(input.events),
    eventId: randomUUID(),
    eventIds: createMany(input.events),
    eventVersionIds: createMany(input.events),
    factChangeSetId: randomUUID(),
    occurredAt: new Date().toISOString(),
    revisionEvidenceIds: createMany(input.revisions),
    revisionVersionIds: createMany(input.revisions),
    stateDeltaIds: createMany(input.stateDeltas),
    storyBaselineId: randomUUID(),
    terminationIds: createMany(input.terminations),
  };
}

async function createProjectService(name: string): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-narrative-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ logger, workspaceRoot });
  const projectId = await createProjectInService(service, name);
  return { projectId, service, workspaceRoot };
}

async function createProjectInService(service: KernelService, name: string): Promise<string> {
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

async function importDocument(
  service: KernelService,
  projectId: string,
  sourcePath: string,
): Promise<string> {
  const sourceStat = await lstat(sourcePath);
  const grantId = randomUUID();
  const response = await service.handle(
    createInternalArtifactImportRequest(randomUUID(), {
      fileGrantId: grantId,
      grant: {
        byteSize: sourceStat.size,
        displayName: path.basename(sourcePath),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        grantId,
        modifiedAtMilliseconds: Math.trunc(sourceStat.mtimeMs),
        sourcePath,
      },
      idempotencyKey: randomUUID(),
      projectId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'artifact.import') {
    throw new Error('Artifact import did not succeed.');
  }
  return response.result.artifactId;
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
