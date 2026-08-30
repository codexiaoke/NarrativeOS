import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeAdoptStoryStageAgentCandidateRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeGetStoryStageAgentWorkspaceRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeInitializeRequest,
  createNarrativeStartStoryStageAgentRunRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import type { AgentRuntimePort } from '../../platform/agent-runtime/agent-runtime-port';
import { confirmTargetNarrativeClassification } from '../../test-support/narrative-classification';
import { seedCompleteStoryCore } from '../../test-support/story-core';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'hybrid',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('World and storyline stage agents', () => {
  it('adopts ontology-aware world and storyline proposals without completing workflow stages', async () => {
    const runtime = new QueueAgentRuntime();
    const { projectId, service, workspaceRoot } = await createProjectService(runtime);
    await initializeAndEnterWorld(service, projectId, workspaceRoot);

    const startedWorld = await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '创建守塔人和灯塔，并建立所在关系。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'world_building',
      }),
    );
    expect(startedWorld).toMatchObject({ ok: true, result: { stageId: 'world_building' } });
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.outputTool.name).toBe('submit_world_building_proposal');
    runtime.complete({
      assertions: [
        {
          discourseRange: null,
          object: { kind: 'proposed', proposedEntityKey: 'lighthouse' },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
          subject: { kind: 'proposed', proposedEntityKey: 'keeper' },
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      decisionProposals: [
        {
          allowCustom: true,
          context: '守塔人的代价会决定人物弧光。',
          options: [
            {
              description: '每次点灯都会失去一段记忆。',
              impact: '主角必须在守护他人与保留自我之间选择。',
              label: '记忆代价',
              optionId: 'memory_price',
            },
            {
              description: '点灯会缩短守塔人的寿命。',
              impact: '冲突更直接，但人物关系的谜团较弱。',
              label: '寿命代价',
              optionId: 'life_price',
            },
          ],
          question: '守塔人点灯需要付出什么代价？',
          recommendationReason: '记忆代价更贴合真相与身份主题。',
          recommendedOptionId: 'memory_price',
        },
      ],
      entities: [
        {
          aliases: [],
          description: '风暴中的守塔人。',
          displayName: '林舟',
          entityTypeId: 'nos.core.character',
          narrativeProfile: {
            appearance: {
              everydayStyle: '深色防水外套和旧工装裤。',
              hairAndMakeup: '短发被海风吹乱，面部保留疲惫感。',
              identityMarkers: ['随身携带旧铜哨'],
              stablePhysicalTraits: ['左眉有一道浅疤'],
              states: [
                {
                  continuityRequirements: ['外套保持湿透状态'],
                  description: '风暴点灯后衣物湿透，手背有灼伤。',
                  forbiddenElements: ['不能恢复成干燥整洁状态'],
                  label: '风暴点灯后',
                  stateKey: 'after_storm_lighting',
                  trigger: '第一次在风暴中点亮旧灯塔。',
                },
              ],
            },
            arcDirection: '从独自承担转向信任同伴。',
            centralConflict: '守护他人会逐步侵蚀自己的记忆。',
            externalGoal: '让旧灯塔在风暴中重新亮起。',
            internalNeed: '承认自己无法独自承担守塔责任。',
            personalityTraits: ['克制', '固执'],
            profileKind: 'character',
            secrets: ['曾经主动离开灯塔。'],
            speechStyle: '短句，很少解释自己的情绪。',
            storyFunction: '承担守护与记忆代价的核心冲突。',
          },
          proposedEntityKey: 'keeper',
        },
        {
          aliases: [],
          description: '海岸最后一座灯塔。',
          displayName: '旧灯塔',
          entityTypeId: 'nos.core.location',
          narrativeProfile: {
            atmosphere: '潮湿、封闭，风暴中持续震动。',
            dramaticFunction: '迫使守塔人在代价与救援之间选择。',
            profileKind: 'location',
            socialMeaning: '海岸居民对共同记忆的最后寄托。',
            spatialRules: ['顶层灯室只能从内部锁闭。'],
          },
          proposedEntityKey: 'lighthouse',
        },
      ],
      rationale: '建立核心角色、地点和空间关系。',
      openQuestions: [],
      stageId: 'world_building',
      summary: '守塔人与旧灯塔',
    });
    const worldWorkspace = await waitForCandidate(service, projectId, 'world_building');
    expect(worldWorkspace.reviewReadiness).toEqual({ state: 'actionable' });
    expect(worldWorkspace.messages).toHaveLength(2);
    expect(worldWorkspace.messages.map(({ role }) => role)).toEqual(['user', 'assistant']);
    expect(worldWorkspace.candidateHistory).toHaveLength(1);
    expect(worldWorkspace.decisions).toMatchObject([
      {
        question: '守塔人点灯需要付出什么代价？',
        recommendedOptionId: 'memory_price',
        status: 'pending',
      },
    ]);
    const worldCandidateId = worldWorkspace.latestCandidate?.candidateId;
    if (worldCandidateId === undefined) throw new Error('World candidate missing.');
    const adoptedWorld = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: worldCandidateId,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'world_building',
      }),
    );
    if (
      adoptedWorld?.ok !== true ||
      adoptedWorld.operation !== 'narrative.adoptStoryStageAgentCandidate'
    ) {
      throw new Error(`World adoption failed: ${JSON.stringify(adoptedWorld)}`);
    }
    expect(adoptedWorld.result.changedRecordIds).toHaveLength(3);
    expect(adoptedWorld.result.workspace.latestCandidate?.status).toBe('adopted');
    expect(adoptedWorld.result.workspace.reviewReadiness).toEqual({ state: 'closed' });

    const [characterId] = adoptedWorld.result.changedRecordIds;
    if (characterId === undefined) throw new Error('Character id missing.');
    const projectDatabasePath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'project.sqlite',
    );
    const profileDatabase = new Database(projectDatabasePath, { readonly: true });
    const characterVersion = profileDatabase
      .prepare(
        `SELECT version.story_entity_version_id AS storyEntityVersionId
        FROM story_entity_versions version
        JOIN story_entities entity ON entity.story_entity_id = version.story_entity_id
        WHERE entity.story_entity_id = ? ORDER BY version.version DESC LIMIT 1`,
      )
      .get(characterId) as { readonly storyEntityVersionId: string } | undefined;
    profileDatabase.close();
    if (characterVersion === undefined) throw new Error('Character version missing.');

    await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '把林舟的文字形象改成更有海上救援经验，并保留其他正式内容。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'world_building',
      }),
    );
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete({
      assertions: [],
      assertionEnds: [],
      decisionProposals: [],
      entities: [],
      entityRevisions: [
        {
          aliases: ['老林'],
          description: '具有多年海上救援经验的守塔人。',
          displayName: '林舟',
          entityTypeId: 'nos.core.character',
          expectedStoryEntityVersionId: characterVersion.storyEntityVersionId,
          narrativeProfile: {
            appearance: {
              everydayStyle: '旧救援队防水外套配耐磨工装裤。',
              hairAndMakeup: '短发夹着盐霜，眼下有长期值夜的疲惫。',
              identityMarkers: ['救援队旧铜哨'],
              stablePhysicalTraits: ['左眉浅疤', '手背绳索磨痕'],
              states: [],
            },
            arcDirection: '从独自承担转向信任同伴。',
            centralConflict: '救援经验让他更清楚每次点灯的代价。',
            externalGoal: '让旧灯塔在风暴中重新亮起。',
            internalNeed: '承认自己无法独自承担守塔责任。',
            personalityTraits: ['克制', '果断'],
            profileKind: 'character',
            secrets: ['一次失败救援促使他离开灯塔。'],
            speechStyle: '使用简短、明确的救援指令。',
            storyFunction: '以专业判断推动守护与记忆代价的冲突。',
          },
          storyEntityId: characterId,
        },
      ],
      openQuestions: [],
      rationale: '按用户要求只修订林舟的正式文字档案。',
      stageId: 'world_building',
      summary: '林舟文字档案修订',
    });
    const revisedWorkspace = await waitForCandidate(
      service,
      projectId,
      'world_building',
      worldCandidateId,
    );
    const revisionCandidateId = revisedWorkspace.latestCandidate?.candidateId;
    if (revisionCandidateId === undefined) throw new Error('Revision candidate missing.');
    const adoptedRevision = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: revisionCandidateId,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'world_building',
      }),
    );
    if (
      adoptedRevision?.ok !== true ||
      adoptedRevision.operation !== 'narrative.adoptStoryStageAgentCandidate'
    ) {
      throw new Error(`World revision adoption failed: ${JSON.stringify(adoptedRevision)}`);
    }
    expect(adoptedRevision.result.changedRecordIds).toEqual([characterId]);

    const afterWorld = await service.handle(
      createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
    );
    if (
      afterWorld?.ok !== true ||
      afterWorld.operation !== 'narrative.getStoryDevelopmentWorkflow'
    ) {
      throw new Error('Workflow query failed.');
    }
    const worldStage = afterWorld.result.stages.find(({ stageId }) => stageId === 'world_building');
    expect(worldStage).toMatchObject({ isActive: true, readiness: 'ready' });
    expect(
      worldStage?.requirements.find(({ requirementId }) => requirementId.endsWith('.character')),
    ).toMatchObject({ satisfied: true });

    const completedWorld = await service.handle(
      createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: afterWorld.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '确认人物与世界。',
        stageId: 'world_building',
      }),
    );
    if (
      completedWorld?.ok !== true ||
      completedWorld.operation !== 'narrative.completeStoryDevelopmentStage'
    ) {
      throw new Error('World stage completion failed.');
    }
    const activatedStoryline = await service.handle(
      createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
        expectedWorkflowVersion: completedWorld.result.version,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'storyline',
      }),
    );
    if (activatedStoryline?.ok !== true) throw new Error('Storyline activation failed.');

    const [, locationId] = adoptedWorld.result.changedRecordIds;
    if (characterId === undefined || locationId === undefined)
      throw new Error('Entity ids missing.');
    await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '创建风暴来临时守塔人点灯的起始事件。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'storyline',
      }),
    );
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    expect(runtime.request?.payload.outputTool.name).toBe('submit_storyline_proposal');
    runtime.complete({
      events: [
        {
          action: '守塔人点亮灯塔。',
          causalPredecessors: [],
          discourseRange: { endOrdinal: 2, startOrdinal: 1 },
          eventType: 'action',
          evidenceNote: '用户要求的故事开端。',
          location: { storyEntityId: locationId },
          objective: '为风暴中的船只指引航向。',
          outcome: '灯塔重新发出信号。',
          participants: [{ role: 'actor', storyEntityId: characterId }],
          proposedEventKey: 'light_the_tower',
          stateDeltas: [
            {
              discourseRange: { endOrdinal: null, startOrdinal: 2 },
              kind: 'assert_fact',
              predicateDefinitionId: 'nos.field.character.role_function',
              predicateKind: 'field',
              subject: { storyEntityId: characterId },
              supersedesAssertionId: null,
              value: { kind: 'string', value: '成为违令的海上守望者。' },
              worldRange: { endOrdinal: null, startOrdinal: 2 },
            },
          ],
          title: '风暴前点亮灯塔',
          trigger: '风暴逼近海岸。',
          turn: '守塔人决定违背封灯命令。',
          worldRange: { endOrdinal: 2, startOrdinal: 1 },
        },
        {
          action: '远处船只回应灯光。',
          causalPredecessors: [{ kind: 'proposed', proposedEventKey: 'light_the_tower' }],
          discourseRange: { endOrdinal: 3, startOrdinal: 2 },
          eventType: 'discovery',
          evidenceNote: '点灯直接引发回应。',
          location: { storyEntityId: locationId },
          objective: '确认信号是否被看见。',
          outcome: '守塔人确认海面仍有人等待救援。',
          participants: [{ role: 'observer', storyEntityId: characterId }],
          proposedEventKey: 'answering_light',
          stateDeltas: [],
          title: '海面出现回应灯光',
          trigger: '灯塔重新发出信号。',
          turn: '回应来自本应沉没的航道。',
          worldRange: { endOrdinal: 3, startOrdinal: 2 },
        },
      ],
      eventRevisions: [],
      openQuestions: [],
      rationale: '用明确行动开启因果链。',
      stageId: 'storyline',
      summary: '风暴来临前的点灯行动',
    });
    const storylineWorkspace = await waitForCandidate(service, projectId, 'storyline');
    const storylineCandidateId = storylineWorkspace.latestCandidate?.candidateId;
    if (storylineCandidateId === undefined) throw new Error('Storyline candidate missing.');
    const adoptionKey = randomUUID();
    const adoptedStoryline = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: storylineCandidateId,
        idempotencyKey: adoptionKey,
        projectId,
        stageId: 'storyline',
      }),
    );
    if (
      adoptedStoryline?.ok !== true ||
      adoptedStoryline.operation !== 'narrative.adoptStoryStageAgentCandidate'
    ) {
      throw new Error(`Storyline adoption failed: ${JSON.stringify(adoptedStoryline)}`);
    }
    expect(adoptedStoryline.result.changedRecordIds).toHaveLength(4);
    const replayedAdoption = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId: storylineCandidateId,
        idempotencyKey: adoptionKey,
        projectId,
        stageId: 'storyline',
      }),
    );
    expect(replayedAdoption).toEqual(
      expect.objectContaining({
        ok: true,
        result: expect.objectContaining({
          changedRecordIds: adoptedStoryline.result.changedRecordIds,
        }),
      }),
    );

    const afterStoryline = await service.handle(
      createNarrativeGetStoryWorkflowRequest(randomUUID(), projectId),
    );
    if (
      afterStoryline?.ok !== true ||
      afterStoryline.operation !== 'narrative.getStoryDevelopmentWorkflow'
    ) {
      throw new Error('Workflow query after Storyline adoption failed.');
    }
    expect(
      afterStoryline.result.stages.find(({ stageId }) => stageId === 'world_building'),
    ).toMatchObject({ readiness: 'complete' });
    expect(
      afterStoryline.result.stages.find(({ stageId }) => stageId === 'storyline'),
    ).toMatchObject({ isActive: true, readiness: 'ready' });

    const database = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      expect(database.prepare(`SELECT COUNT(*) AS count FROM story_entities`).get()).toEqual({
        count: 2,
      });
      expect(database.prepare(`SELECT COUNT(*) AS count FROM story_entity_versions`).get()).toEqual(
        {
          count: 3,
        },
      );
      const currentCharacterProfile = database
        .prepare(
          `SELECT version.narrative_profile_json AS narrativeProfileJson
          FROM narrative_projects project
          JOIN story_baseline_entity_versions member
            ON member.story_baseline_id = project.current_story_baseline_id
          JOIN story_entity_versions version
            ON version.story_entity_version_id = member.story_entity_version_id
          WHERE member.story_entity_id = ?`,
        )
        .get(characterId) as { readonly narrativeProfileJson: string } | undefined;
      expect(currentCharacterProfile?.narrativeProfileJson).toContain('旧救援队防水外套');
      expect(database.prepare(`SELECT COUNT(*) AS count FROM story_events`).get()).toEqual({
        count: 2,
      });
      expect(
        database.prepare(`SELECT COUNT(*) AS count FROM story_event_state_deltas`).get(),
      ).toEqual({ count: 1 });
      expect(
        database
          .prepare(
            `SELECT COUNT(*) AS count FROM story_assertions
            WHERE assertion_kind = 'event_effect'`,
          )
          .get(),
      ).toEqual({ count: 1 });
      expect(
        database
          .prepare(
            `SELECT COUNT(*) AS count FROM story_assertions
            WHERE predicate_definition_id = 'nos.rel.causes'`,
          )
          .get(),
      ).toEqual({ count: 1 });
      expect(
        database
          .prepare(
            `SELECT COUNT(*) AS count FROM narrative_stage_agent_adoption_steps WHERE status = 'completed'`,
          )
          .get(),
      ).toEqual({ count: 0 });
      expect(
        database
          .prepare('SELECT COUNT(*) AS count FROM narrative_storyline_changeset_commands')
          .get(),
      ).toEqual({ count: 1 });
      expect(
        database.prepare('SELECT COUNT(*) AS count FROM narrative_world_changeset_commands').get(),
      ).toEqual({ count: 2 });
    } finally {
      database.close();
    }
    await service.close();
  }, 10_000);

  it('rolls back the whole world ChangeSet when one proposed fact is invalid', async () => {
    const runtime = new QueueAgentRuntime();
    const { projectId, service, workspaceRoot } = await createProjectService(runtime);
    await initializeAndEnterWorld(service, projectId, workspaceRoot);
    await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '创建一个人物和两个地点，并尝试让人物同时位于两个地点。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'world_building',
      }),
    );
    await vi.waitFor(() => expect(runtime.ready).toBe(true));
    runtime.complete({
      assertions: ['north', 'south'].map((proposedEntityKey) => ({
        discourseRange: null,
        object: { kind: 'proposed', proposedEntityKey },
        predicateDefinitionId: 'nos.rel.located_at',
        predicateKind: 'relation',
        subject: { kind: 'proposed', proposedEntityKey: 'keeper' },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      })),
      assertionEnds: [],
      decisionProposals: [],
      entities: [
        {
          aliases: [],
          description: '守塔人。',
          displayName: '守塔人',
          entityTypeId: 'nos.core.character',
          narrativeProfile: null,
          proposedEntityKey: 'keeper',
        },
        {
          aliases: [],
          description: '北岸。',
          displayName: '北岸',
          entityTypeId: 'nos.core.location',
          narrativeProfile: null,
          proposedEntityKey: 'north',
        },
        {
          aliases: [],
          description: '南岸。',
          displayName: '南岸',
          entityTypeId: 'nos.core.location',
          narrativeProfile: null,
          proposedEntityKey: 'south',
        },
      ],
      entityRevisions: [],
      openQuestions: [],
      rationale: '构造互斥空间事实以验证回滚。',
      stageId: 'world_building',
      summary: '冲突候选',
    });
    const workspace = await waitForCandidate(service, projectId, 'world_building');
    const candidateId = workspace.latestCandidate?.candidateId;
    if (candidateId === undefined) throw new Error('Candidate missing.');
    const databasePath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'project.sqlite',
    );
    const beforeDatabase = new Database(databasePath, { readonly: true });
    const before = beforeDatabase
      .prepare(
        `SELECT current_story_baseline_id AS storyBaselineId
        FROM narrative_projects WHERE project_id = ?`,
      )
      .get(projectId) as { readonly storyBaselineId: string };
    beforeDatabase.close();

    const adoption = await service.handle(
      createNarrativeAdoptStoryStageAgentCandidateRequest(randomUUID(), {
        candidateId,
        idempotencyKey: randomUUID(),
        projectId,
        stageId: 'world_building',
      }),
    );
    expect(adoption).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const afterDatabase = new Database(databasePath, { readonly: true });
    try {
      expect(
        afterDatabase
          .prepare(
            `SELECT current_story_baseline_id AS storyBaselineId
            FROM narrative_projects WHERE project_id = ?`,
          )
          .get(projectId),
      ).toEqual(before);
      expect(afterDatabase.prepare('SELECT COUNT(*) AS count FROM story_entities').get()).toEqual({
        count: 0,
      });
      expect(
        afterDatabase
          .prepare('SELECT COUNT(*) AS count FROM narrative_world_changeset_commands')
          .get(),
      ).toEqual({ count: 0 });
    } finally {
      afterDatabase.close();
    }
    await service.close();
  });

  it('rejects a stage agent when its stage is not active', async () => {
    const runtime = new QueueAgentRuntime();
    const { projectId, service } = await createProjectService(runtime);
    await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '测试故事。',
        mode: 'original',
        projectId,
        title: '测试',
      }),
    );
    const response = await service.handle(
      createNarrativeStartStoryStageAgentRunRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        instruction: '提前创建世界。',
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        stageId: 'world_building',
      }),
    );
    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    await service.close();
  });
});

class QueueAgentRuntime implements AgentRuntimePort {
  #request: AgentRuntimeExecuteRequest | undefined;
  #requestId = '';
  #resolve: ((response: AgentRuntimeExecuteResponse) => void) | undefined;

  public cancel(): Promise<boolean> {
    return Promise.resolve(false);
  }

  public execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResponse> {
    this.#request = request;
    this.#requestId = request.requestId;
    return new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  public get ready(): boolean {
    return this.#resolve !== undefined;
  }

  public get request(): AgentRuntimeExecuteRequest | undefined {
    return this.#request;
  }

  public complete(output: Record<string, unknown>): void {
    const resolve = this.#resolve;
    if (resolve === undefined) throw new Error('Agent Runtime request has not started.');
    this.#resolve = undefined;
    resolve({
      ok: true,
      operation: 'agent-runtime.execute',
      requestId: this.#requestId,
      result: { output, stopReason: 'completed' },
    } as AgentRuntimeExecuteResponse);
  }
}

async function createProjectService(runtime: AgentRuntimePort): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-stage-agent-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ agentRuntime: runtime, logger, workspaceRoot });
  const created = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: 'Stage Agent 测试项目',
    }),
  );
  if (created?.ok !== true || created.operation !== 'project.create') {
    throw new Error('Project creation failed.');
  }
  return { projectId: created.result.projectId, service, workspaceRoot };
}

async function initializeAndEnterWorld(
  service: KernelService,
  projectId: string,
  workspaceRoot: string,
): Promise<void> {
  const initialized = await service.handle(
    createNarrativeInitializeRequest(randomUUID(), {
      idempotencyKey: randomUUID(),
      logline: '守塔人必须在风暴前修复最后一盏灯。',
      mode: 'original',
      projectId,
      title: '最后的灯塔',
    }),
  );
  if (initialized?.ok !== true) throw new Error('Narrative initialization failed.');
  await confirmTargetNarrativeClassification(service, projectId);
  seedCompleteStoryCore(workspaceRoot, projectId);
  let version = 0;
  for (const action of [
    { kind: 'complete', stageId: 'creative_brief' },
    { kind: 'activate', stageId: 'story_core' },
    { kind: 'complete', stageId: 'story_core' },
    { kind: 'activate', stageId: 'world_building' },
  ] as const) {
    if (action.kind === 'complete') {
      const response = await service.handle(
        createNarrativeCompleteStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: version,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '测试确认。',
          stageId: action.stageId,
        }),
      );
      if (
        response?.ok !== true ||
        response.operation !== 'narrative.completeStoryDevelopmentStage'
      ) {
        throw new Error(`Workflow completion failed: ${JSON.stringify(response)}`);
      }
      version = response.result.version;
    } else {
      const response = await service.handle(
        createNarrativeActivateStoryWorkflowStageRequest(randomUUID(), {
          expectedWorkflowVersion: version,
          idempotencyKey: randomUUID(),
          projectId,
          stageId: action.stageId,
        }),
      );
      if (
        response?.ok !== true ||
        response.operation !== 'narrative.activateStoryDevelopmentStage'
      ) {
        throw new Error(`Workflow activation failed: ${JSON.stringify(response)}`);
      }
      version = response.result.version;
    }
  }
}

async function waitForCandidate(
  service: KernelService,
  projectId: string,
  stageId: 'storyline' | 'world_building',
  previousCandidateId?: string,
) {
  let workspace:
    | Extract<
        NonNullable<Awaited<ReturnType<KernelService['handle']>>>,
        { ok: true; operation: 'narrative.getStoryStageAgentWorkspace' }
      >['result']
    | undefined;
  await vi.waitFor(async () => {
    const response = await service.handle(
      createNarrativeGetStoryStageAgentWorkspaceRequest(randomUUID(), { projectId, stageId }),
    );
    if (response?.ok === true && response.operation === 'narrative.getStoryStageAgentWorkspace') {
      workspace = response.result;
    }
    expect(workspace?.latestCandidate).not.toBeNull();
    if (previousCandidateId !== undefined) {
      expect(workspace?.latestCandidate?.candidateId).not.toBe(previousCandidateId);
    }
  });
  if (workspace === undefined) throw new Error('Stage workspace missing.');
  return workspace;
}
