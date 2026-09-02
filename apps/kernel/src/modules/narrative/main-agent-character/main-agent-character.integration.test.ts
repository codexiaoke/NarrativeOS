import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createNarrativeCommitMainAgentCharacterDesignRequest,
  createNarrativeGetWorldStateRequest,
  createNarrativeInitializeRequest,
  createProjectCreateRequest,
  createStoryKnowledgeGetSnapshotRequest,
  type CompleteStoryDocument,
  type DeliveryClassificationSelection,
  type MainAgentCharacterDesignContent,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from '../../../kernel-service';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'cloud-allowed',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 3, targetEpisodeDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('main-agent character commit', () => {
  it('atomically persists a versioned character package and graph relationships', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-main-character-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '主 Agent 人物验证',
      }),
    );
    if (created?.ok !== true || created.operation !== 'project.create') {
      throw new Error('Project creation failed.');
    }
    const projectId = created.result.projectId;
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '父女在旧照相馆里追查一卷底片。',
        mode: 'original',
        projectId,
        title: '最后一张底片',
      }),
    );
    if (initialized?.ok !== true || initialized.operation !== 'narrative.initialize') {
      throw new Error('Narrative initialization failed.');
    }
    const databasePath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'project.sqlite',
    );
    const writable = new Database(databasePath);
    writable
      .prepare('UPDATE story_design_versions SET complete_story_json = ?')
      .run(JSON.stringify(completeStory()));
    writable.close();

    const idempotencyKey = randomUUID();
    const content = characterDesign();
    const request = createNarrativeCommitMainAgentCharacterDesignRequest(randomUUID(), {
      content,
      idempotencyKey,
      instruction: '根据正式故事完成人物和关系设计。',
      modelId: 'mimo-v2.5-pro',
      projectId,
      providerId: 'deepseek-official',
      skillName: 'character-design',
      skillVersion: '1',
    });
    const committed = await service.handle(request);
    if (committed?.ok === false) throw new Error(JSON.stringify(committed.error));
    expect(committed).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentCharacterDesign',
      result: {
        characterCount: 2,
        completionLevel: 'full_character_design',
        relationshipCount: 1,
        version: 1,
      },
    });
    const replayed = await service.handle({ ...request, requestId: randomUUID() });
    expect(replayed).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentCharacterDesign',
      result: committed?.ok === true ? committed.result : undefined,
    });

    const coordinateDatabase = new Database(databasePath, { readonly: true });
    const graphCoordinates = coordinateDatabase
      .prepare(
        `SELECT project.target_canon_scope_id AS canonScopeId,
          project.main_branch_id AS branchId,
          project.current_story_baseline_id AS storyBaselineId,
          baseline.main_reality_frame_id AS realityFrameId
        FROM narrative_projects project
        JOIN story_baselines baseline
          ON baseline.story_baseline_id = project.current_story_baseline_id`,
      )
      .get() as {
      readonly branchId: string;
      readonly canonScopeId: string;
      readonly realityFrameId: string;
      readonly storyBaselineId: string;
    };
    coordinateDatabase.close();
    const world = await service.handle(
      createNarrativeGetWorldStateRequest(randomUUID(), {
        ...graphCoordinates,
        entityIds: [],
        projectId,
        reviewScope: 'accepted',
        worldOrdinal: 2_147_483_647,
      }),
    );
    expect(world).toMatchObject({
      ok: true,
      operation: 'narrative.getWorldStateAt',
      result: {
        characterDesign: {
          content: { summary: content.summary },
          version: 1,
        },
        entities: expect.arrayContaining([
          expect.objectContaining({ displayName: '林遥' }),
          expect.objectContaining({ displayName: '林正' }),
        ]),
      },
    });

    const knowledgeCoordinates = new Database(databasePath, { readonly: true });
    const knowledgeHead = knowledgeCoordinates
      .prepare(
        `SELECT branch_id AS branchId FROM story_knowledge_project_heads
        WHERE project_id = ? AND is_default = 1`,
      )
      .get(projectId) as { readonly branchId: string };
    knowledgeCoordinates.close();
    const knowledge = await service.handle(
      createStoryKnowledgeGetSnapshotRequest(randomUUID(), {
        branchId: knowledgeHead.branchId,
        projectId,
        worldOrdinal: 2_147_483_647,
      }),
    );
    expect(knowledge).toMatchObject({
      ok: true,
      operation: 'storyKnowledge.getSnapshot',
      result: {
        characterDesign: {
          content: { summary: content.summary },
          version: 1,
        },
        facts: [
          expect.objectContaining({
            value: { kind: 'string', value: content.relationships[0]!.finalState },
          }),
        ],
        nodes: expect.arrayContaining([
          expect.objectContaining({ displayName: '林遥', nodeTypeKey: 'nos.core.character' }),
          expect.objectContaining({ displayName: '林正', nodeTypeKey: 'nos.core.character' }),
        ]),
        relationships: [
          expect.objectContaining({
            displayName: '破裂的父女关系',
            relationshipTypeKey: 'nos.relationship.kinship.parent_child',
          }),
        ],
      },
    });

    const database = new Database(databasePath, { readonly: true });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM agent_runs) AS agentRuns,
              (SELECT count(*) FROM narrative_main_agent_character_commits) AS commits,
              (SELECT count(*) FROM narrative_character_design_versions) AS designs,
              (SELECT count(*) FROM narrative_character_design_members) AS members,
              (SELECT count(*) FROM narrative_character_relationship_members) AS relationships,
              (SELECT count(*) FROM story_knowledge_change_sets) AS knowledgeChangeSets,
              (SELECT count(*) FROM story_knowledge_relationships) AS knowledgeRelationships`,
          )
          .get(),
      ).toEqual({
        agentRuns: 0,
        commits: 1,
        designs: 1,
        knowledgeChangeSets: 1,
        knowledgeRelationships: 1,
        members: 2,
        relationships: 1,
      });
      expect(
        database
          .prepare(
            `SELECT count(*) AS count FROM story_baseline_assertions member
            JOIN story_assertions assertion ON assertion.assertion_id = member.assertion_id
            JOIN narrative_projects project
              ON project.current_story_baseline_id = member.story_baseline_id
            WHERE assertion.predicate_definition_id = 'nos.rel.related_to'`,
          )
          .get(),
      ).toEqual({ count: 1 });
    } finally {
      database.close();
      await service.close();
    }
  });
});

function completeStory(): CompleteStoryDocument {
  return {
    causalSpine: {
      causalChain: [1, 2, 3].map((index) => ({
        cause: `第${String(index)}个明确原因推动人物继续查证旧底片。`,
        effect: `第${String(index)}个直接结果改变父女对彼此的判断。`,
      })),
      setupPayoffs: [
        {
          introducedInEpisode: 1,
          payoff: '第三集底片与账本编号对应，证据链闭合。',
          payoffEpisode: 3,
          setup: '底片边缘出现三道划痕。',
        },
      ],
      storyTruth:
        '母亲当年主动保存家族账目证据，父亲因为恐惧选择隐瞒并让旧员工承担错误指控；女儿通过最后一卷底片还原全部因果，迫使父亲公开承认自己的选择。',
    },
    ending: {
      centralQuestionAnswer: '父女完成证据核对并公开父亲当年隐瞒真相、默许错误指控的全部责任。',
      cost: '父亲失去照相馆和家族支持。',
      finalState: '照相馆被拆除，证据完成备份，父女开始在边界内重新对话。',
      protagonistChoice: '女儿选择公开证据且不替父亲免除责任，同时停止用误解定义自己。',
      relationshipOutcome: '父女没有立即和解，但结束隐瞒并建立可以继续对话的新关系。',
    },
    episodes: [1, 2, 3].map((episodeNumber) => ({
      closingHook: `第${String(episodeNumber)}集结尾出现下一层证据。`,
      complication: '父亲试图阻止冲洗，拆迁倒计时也不断逼近。',
      decision: '女儿决定不交出底片，继续核对记录。',
      episodeGoal: '在本集确认一层底片线索的真实含义。',
      episodeNumber,
      openingHook: '暗房里突然显现一张从未见过的旧照片。',
      revelation: '照片时间与父亲过去的叙述无法同时成立。',
      stateChange: `第${String(episodeNumber)}集后父女关系进入新的对质阶段。`,
      synopsis:
        '女儿在拆迁倒计时中冲洗旧底片，父亲用旧叙述阻止她继续查证。新照片推翻上一层解释后，她决定保留证据并继续核对，父女关系因此进入新的对质阶段。',
      title: `第${String(episodeNumber)}层真相`,
    })),
    synopsis:
      '离家多年的女儿回到即将拆除的旧照相馆，在暗房中找到母亲留下的底片。她逐张冲洗并核对旧账本，发现父亲长期隐瞒家族错误，还让无辜旧员工承担指控。父亲起初不断阻止，后来在证据和女儿追问下交出最后线索。面对保住照相馆的交换，女儿仍决定公开真相，父亲也承认自己的选择。照相馆最终被拆除，父女没有立即和解，却结束了以隐瞒维持的关系。',
  };
}

function characterDesign(): MainAgentCharacterDesignContent {
  const makeCharacter = (
    characterKey: string,
    name: string,
    role: 'opponent' | 'protagonist',
  ): MainAgentCharacterDesignContent['characters'][number] => ({
    aliases: [],
    appearance: {
      everydayStyle: '朴素、耐脏且符合暗房工作的日常穿着。',
      hairAndMakeup: '自然克制，不做刻意修饰。',
      identityMarkers: ['随身携带旧相片'],
      stablePhysicalTraits: ['长期熬夜留下的疲态'],
    },
    arcDirection: '从防御和定罪，走向承担自身选择的后果。',
    blindSpot: '把保护动机误当成可以剥夺他人知情权。',
    bottomLine: '不能让无辜者继续承担错误指控。',
    centralConflict: '查明事实会直接撕开自己最想保住的家庭关系。',
    characterKey,
    description: `${name}是旧底片真相线的核心人物。`,
    desire: '让自己对过去的解释成为唯一可信版本。',
    episodeStates: [1, 2, 3].map((episodeNumber) => ({
      action: `第${String(episodeNumber)}集采取不可撤回的查证行动。`,
      consequence: `第${String(episodeNumber)}集结束后失去一种逃避空间。`,
      episodeNumber,
      knownFacts: [`已确认第${String(episodeNumber)}层底片信息。`],
      mistakenBeliefs: episodeNumber === 3 ? [] : ['仍误判对方的真正动机。'],
      relationshipPosition: `关系进入第${String(episodeNumber)}阶段。`,
      resistance: '坚持旧叙述，拒绝暴露软弱。',
      resources: ['底片线索', '个人记忆'],
      trigger: '新显影内容推翻上一层解释。',
    })),
    externalGoal: '在拆迁前确认最后一卷底片记录的事实。',
    fear: '害怕真相证明自己一直误解最亲近的人。',
    internalNeed: '学会区分理解动机与免除责任。',
    limitations: ['时间只剩三天', '无法单独验证全部旧记录'],
    name,
    personalityTraits: ['敏锐', '克制', '固执'],
    prohibitedBehaviors: ['不能无证据地突然原谅', '不能跳过对质直接和解'],
    resources: ['暗房技术', '旧账本线索'],
    role,
    secrets: ['曾私下保留一张没有交给家人的照片。'],
    speechStyle: '短句、先问证据再谈感受；激动时反而降低音量。',
    storyFunction:
      role === 'protagonist' ? '主动追查并作出最终选择的主角。' : '以隐瞒制造阻力的父亲。',
  });
  return {
    characters: [
      makeCharacter('daughter', '林遥', 'protagonist'),
      makeCharacter('father', '林正', 'opponent'),
    ],
    relationships: [
      {
        changes: [{ after: '开始对质', before: '彼此回避', cause: '旧底片显影', episodeNumber: 1 }],
        coreTension: '女儿需要真相，父亲害怕承担责任。',
        finalState: '承认伤害后保持边界，并开始诚实对话。',
        fromCharacterKey: 'father',
        fromWants: '保住女儿对家庭最后的记忆。',
        label: '破裂的父女关系',
        relationshipKey: 'daughter-father',
        startState: '多年疏远且互不信任。',
        toCharacterKey: 'daughter',
        toWants: '要求父亲完整说明旧事。',
        type: 'parent_child',
        withheldTruth: ['父亲曾默许错误指控。'],
      },
    ],
    summary: '围绕真相知情权建立父女对抗，两人的选择逐集改变关系。',
  };
}
