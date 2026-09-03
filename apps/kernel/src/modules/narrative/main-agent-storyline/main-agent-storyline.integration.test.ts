import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createNarrativeCommitMainAgentCharacterDesignRequest,
  createNarrativeCommitMainAgentScreenplayEpisodeRequest,
  createNarrativeCommitMainAgentStoryCoreRequest,
  createNarrativeCommitMainAgentStorylineDesignRequest,
  createNarrativeGetMainAgentStorylineDesignRequest,
  createNarrativeInitializeRequest,
  createProjectCreateRequest,
  createStoryKnowledgeGetSnapshotRequest,
  type CompleteStoryDocument,
  type DeliveryClassificationSelection,
  type MainAgentCharacterDesignContent,
  type MainAgentScreenplayEpisodeDraft,
  type MainAgentStoryDesignContent,
  type MainAgentStorylineDesignContent,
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

describe('main-agent storyline commit', () => {
  it('versions a formal causal line and projects only its current events to Story Knowledge', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-main-storyline-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const created = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '主 Agent 故事线验证',
      }),
    );
    if (created?.ok !== true || created.operation !== 'project.create') {
      throw new Error('Project creation failed.');
    }
    const projectId = created.result.projectId;
    const initialized = await service.handle(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: '女儿在旧照相馆拆除前核对最后一卷底片。',
        mode: 'original',
        projectId,
        title: '最后一卷底片',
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

    const characterCommit = await service.handle(
      createNarrativeCommitMainAgentCharacterDesignRequest(randomUUID(), {
        content: characters(),
        idempotencyKey: randomUUID(),
        instruction: '建立正式人物与关系。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'character-design',
        skillVersion: '1',
      }),
    );
    if (characterCommit?.ok !== true) throw new Error('Character commit failed.');

    const firstDesign = storyline();
    const firstCommit = await service.handle(
      createNarrativeCommitMainAgentStorylineDesignRequest(randomUUID(), {
        content: firstDesign,
        idempotencyKey: randomUUID(),
        instruction: '把故事和人物展开为正式因果事件线。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'storyline-design',
        skillVersion: '1',
      }),
    );
    expect(firstCommit).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentStorylineDesign',
      result: { completionLevel: 'formal_storyline', eventCount: 9, version: 1 },
    });

    const secondDesign: MainAgentStorylineDesignContent = {
      ...firstDesign,
      events: firstDesign.events
        .filter((event) => event.eventKey !== 'e2b')
        .map((event) =>
          event.eventKey === 'e2c'
            ? {
                ...event,
                outcome: '林遥把核验方式改为公开交叉验证，父亲失去单独解释证据的空间。',
                predecessorEventKeys: ['e2a'],
                sequenceInEpisode: 2,
              }
            : event,
        ),
      summary: '第二版移除重复查证节点，并把第二集决定收束为公开交叉验证。',
    };
    const secondCommit = await service.handle(
      createNarrativeCommitMainAgentStorylineDesignRequest(randomUUID(), {
        content: secondDesign,
        idempotencyKey: randomUUID(),
        instruction: '删除第二集重复节点并强化不可逆选择。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'storyline-design',
        skillVersion: '1',
      }),
    );
    expect(secondCommit).toMatchObject({
      ok: true,
      result: { eventCount: 8, version: 2 },
    });

    const current = await service.handle(
      createNarrativeGetMainAgentStorylineDesignRequest(randomUUID(), { projectId }),
    );
    expect(current).toMatchObject({
      ok: true,
      operation: 'narrative.getMainAgentStorylineDesign',
      result: {
        storylineDesign: {
          content: { summary: secondDesign.summary },
          eventBindings: expect.arrayContaining([
            expect.objectContaining({ eventKey: 'e1a' }),
            expect.objectContaining({ eventKey: 'e3c' }),
          ]),
          version: 2,
        },
      },
    });

    const screenplayIdempotencyKey = randomUUID();
    const screenplayRequest = createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
      content: episodeOneScreenplay(),
      idempotencyKey: screenplayIdempotencyKey,
      instruction: '只把第一集写成可读、可表演的完整文学剧本。',
      modelId: 'mimo-v2.5-pro',
      projectId,
      providerId: 'deepseek-official',
      skillName: 'screenplay-writing',
      skillVersion: '1',
    });
    const screenplayCommit = await service.handle(screenplayRequest);
    expect(screenplayCommit).toMatchObject({
      ok: true,
      operation: 'narrative.commitMainAgentScreenplayEpisode',
      result: {
        completionLevel: 'formal_episode_script',
        dialogueLineCount: 3,
        episodeNumber: 1,
        sceneCount: 3,
        version: 1,
      },
    });
    const screenplayReplay = await service.handle({
      ...screenplayRequest,
      requestId: randomUUID(),
    });
    expect(screenplayReplay).toMatchObject({
      ok: true,
      result: { episodeNumber: 1, version: 1 },
    });

    const database = new Database(databasePath, { readonly: true });
    const knowledgeHead = database
      .prepare(
        `SELECT branch_id AS branchId FROM story_knowledge_project_heads
        WHERE project_id = ? AND is_default = 1`,
      )
      .get(projectId) as { readonly branchId: string };
    expect(
      database
        .prepare(
          `SELECT
            (SELECT count(*) FROM story_events) AS legacyEvents,
            (SELECT count(*) FROM story_knowledge_events) AS knowledgeEvents,
            (SELECT count(*) FROM narrative_storyline_design_versions) AS storylineVersions,
            (SELECT count(*) FROM narrative_main_agent_storyline_commits) AS commits,
            (SELECT count(*) FROM narrative_episode_contracts) AS episodeContracts,
            (SELECT count(*) FROM narrative_screenplay_episode_bindings) AS episodeBindings,
            (SELECT count(*) FROM narrative_structured_script_versions) AS scriptVersions`,
        )
        .get(),
    ).toEqual({
      commits: 2,
      episodeBindings: 1,
      episodeContracts: 3,
      knowledgeEvents: 9,
      legacyEvents: 0,
      scriptVersions: 1,
      storylineVersions: 2,
    });
    expect(
      database
        .prepare(
          'SELECT title FROM narrative_structured_script_versions ORDER BY version DESC LIMIT 1',
        )
        .pluck()
        .get(),
    ).toBe('第 1 集《第1层证据》');
    database.close();

    const knowledge = await service.handle(
      createStoryKnowledgeGetSnapshotRequest(randomUUID(), {
        branchId: knowledgeHead.branchId,
        projectId,
        worldOrdinal: 2_147_483_647,
      }),
    );
    if (knowledge?.ok !== true || knowledge.operation !== 'storyKnowledge.getSnapshot') {
      throw new Error('Knowledge snapshot failed.');
    }
    expect(knowledge.result.events).toHaveLength(8);
    expect(knowledge.result.events.map((event) => event.title)).not.toContain('第2集 · 事件 2-2');
    expect(knowledge.result.events[0]).toMatchObject({
      causalPredecessorIds: [],
      eventTypeKey: 'nos.event.discovery',
      participants: expect.arrayContaining([
        expect.objectContaining({ roleKey: 'nos.role.event.actor' }),
      ]),
    });

    const thirdDesign: MainAgentStorylineDesignContent = {
      ...secondDesign,
      events: secondDesign.events.map((event) =>
        event.eventKey === 'e2a'
          ? {
              ...event,
              action: '林遥将暗房登记本与底片袋上的日期逐项对齐。',
              trigger: '林遥发现登记本夹页留有与底片袋相同的日期。',
            }
          : event,
      ),
      summary: '第三版只修正第二集的首个核验动作。',
    };
    const thirdCommit = await service.handle(
      createNarrativeCommitMainAgentStorylineDesignRequest(randomUUID(), {
        content: thirdDesign,
        idempotencyKey: randomUUID(),
        instruction: '只修正第二集的首个核验动作。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'storyline-design',
        skillVersion: '1',
      }),
    );
    expect(thirdCommit).toMatchObject({ ok: true, result: { version: 3 } });

    const episodeTwoCommit = await service.handle(
      createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
        content: episodeTwoScreenplay(),
        idempotencyKey: randomUUID(),
        instruction: '只把第二集写成完整剧本。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'screenplay-writing',
        skillVersion: '1',
      }),
    );
    expect(episodeTwoCommit).toMatchObject({
      ok: true,
      result: { episodeNumber: 2, version: 1 },
    });

    const carriedDatabase = new Database(databasePath, { readonly: true });
    const currentPlotPlanVersionId = carriedDatabase
      .prepare('SELECT current_plot_plan_version_id FROM narrative_plot_plans')
      .pluck()
      .get() as string;
    expect(
      carriedDatabase
        .prepare(
          `SELECT episode.episode_number AS episodeNumber,
            version.version,
            version.plot_plan_version_id AS plotPlanVersionId
          FROM narrative_episode_contracts episode
          JOIN narrative_screenplay_episode_bindings binding
            ON binding.project_id = ?
            AND binding.episode_contract_id = episode.episode_contract_id
          JOIN narrative_structured_scripts script
            ON script.narrative_realization_id = binding.narrative_realization_id
          JOIN narrative_structured_script_versions version
            ON version.structured_script_version_id = script.current_structured_script_version_id
          WHERE episode.plot_plan_version_id = ?
          ORDER BY episode.episode_number`,
        )
        .all(projectId, currentPlotPlanVersionId),
    ).toEqual([
      { episodeNumber: 1, plotPlanVersionId: currentPlotPlanVersionId, version: 2 },
      { episodeNumber: 2, plotPlanVersionId: currentPlotPlanVersionId, version: 1 },
    ]);
    expect(
      carriedDatabase
        .prepare('SELECT count(*) FROM narrative_structured_script_versions')
        .pluck()
        .get(),
    ).toBe(3);
    carriedDatabase.close();

    const currentStory = completeStory();
    const revisedCompleteStory: CompleteStoryDocument = {
      ...currentStory,
      episodes: currentStory.episodes.map((episode) =>
        episode.episodeNumber === 2
          ? {
              ...episode,
              openingHook: '林遥将底片袋日期与登记本对照，确认第二层证据。',
            }
          : episode,
      ),
    };
    const storyCommit = await service.handle(
      createNarrativeCommitMainAgentStoryCoreRequest(randomUUID(), {
        content: storyDesign(revisedCompleteStory),
        idempotencyKey: randomUUID(),
        instruction: '只修改第二集开场钩子。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'story-design',
        skillVersion: '2',
      }),
    );
    expect(storyCommit).toMatchObject({ ok: true, result: { version: 2 } });

    const resyncedEpisodeTwo = await service.handle(
      createNarrativeCommitMainAgentScreenplayEpisodeRequest(randomUUID(), {
        content: episodeTwoScreenplay(),
        idempotencyKey: randomUUID(),
        instruction: '将第二集原样同步到新故事版本。',
        modelId: 'mimo-v2.5-pro',
        projectId,
        providerId: 'deepseek-official',
        skillName: 'screenplay-writing',
        skillVersion: '1',
      }),
    );
    expect(resyncedEpisodeTwo).toMatchObject({
      ok: true,
      result: { episodeNumber: 2, version: 1 },
    });

    const storyRevisionDatabase = new Database(databasePath, { readonly: true });
    const revisedPlotPlanVersionId = storyRevisionDatabase
      .prepare('SELECT current_plot_plan_version_id FROM narrative_plot_plans')
      .pluck()
      .get() as string;
    expect(revisedPlotPlanVersionId).not.toBe(currentPlotPlanVersionId);
    expect(
      storyRevisionDatabase
        .prepare(
          `SELECT episode.episode_number AS episodeNumber,
            version.version,
            version.plot_plan_version_id AS plotPlanVersionId
          FROM narrative_episode_contracts episode
          JOIN narrative_screenplay_episode_bindings binding
            ON binding.project_id = ?
            AND binding.episode_contract_id = episode.episode_contract_id
          JOIN narrative_structured_scripts script
            ON script.narrative_realization_id = binding.narrative_realization_id
          JOIN narrative_structured_script_versions version
            ON version.structured_script_version_id = script.current_structured_script_version_id
          WHERE episode.plot_plan_version_id = ?
          ORDER BY episode.episode_number`,
        )
        .all(projectId, revisedPlotPlanVersionId),
    ).toEqual([
      { episodeNumber: 1, plotPlanVersionId: revisedPlotPlanVersionId, version: 3 },
      { episodeNumber: 2, plotPlanVersionId: revisedPlotPlanVersionId, version: 1 },
    ]);
    expect(
      storyRevisionDatabase
        .prepare('SELECT count(*) FROM narrative_structured_script_versions')
        .pluck()
        .get(),
    ).toBe(5);
    storyRevisionDatabase.close();
    await service.close();
  });
});

function storyDesign(completeStory: CompleteStoryDocument): MainAgentStoryDesignContent {
  return {
    completeStory,
    decisionProposals: [],
    logline: '女儿在旧照相馆拆除前核对最后一卷底片。',
    openQuestions: [],
    rationale: '保留既有故事，只修正第二集开场钩子。',
    storyCore: {
      centralConflict: {
        dilemma: '女儿必须在保留家庭幻象与公开证据之间选择。',
        opposition: '父亲坚持旧叙述并限制女儿接触原始记录。',
      },
      dramaticQuestion: '女儿能否在拆除前还原底片编号被改写的真相？',
      emotionalPromise: {
        audienceExperience: '观众跟随逐层核验，看见家庭误解如何被事实拆解。',
        endingDirection: '证据公开，父女不立刻和解，但建立清晰边界。',
      },
      premise: '照相馆拆除前，女儿通过底片和账本追查被改写的记录。',
      protagonistDrive: {
        externalGoal: '在拆除前核对全部原始记录。',
        innerNeed: '学会区分理解动机与免除责任。',
        role: '会冲洗旧底片的女儿。',
      },
      stakes: {
        personal: '女儿可能永远失去理解过去的机会。',
        relational: '父亲继续隐瞒会彻底失去女儿的信任。',
        wider: '被错误指责的人无法恢复名誉。',
      },
      storyEngine: {
        escalationPattern: '每层原始记录都推翻上一层解释。',
        recurringMechanism: '女儿核对一份底片或账本，随即进行一次关系对质。',
      },
      thematicArgument: {
        counterPosition: '为了保护家人，沉默比真相更安全。',
        position: '理解动机不等于免除伤害责任。',
        transformation: '女儿从定罪转向要求承担，父亲从控制证据转向交出选择权。',
      },
    },
    themeDirection: '真相、责任与家庭边界。',
    title: '最后一卷底片',
  };
}

function completeStory(): CompleteStoryDocument {
  return {
    causalSpine: {
      causalChain: [1, 2, 3].map((index) => ({
        cause: `第${String(index)}层证据推翻上一层解释。`,
        effect: `林遥据此作出第${String(index)}个不可撤回的查证决定。`,
      })),
      setupPayoffs: [
        {
          introducedInEpisode: 1,
          payoff: '第三集编号与账本对应，证明父亲主动改写记录。',
          payoffEpisode: 3,
          setup: '底片袋编号有一位被墨水覆盖。',
        },
      ],
      storyTruth:
        '父亲当年为保住照相馆主动改写事故底片编号，让旧员工承担错误指控；女儿通过原始底片和账本还原完整因果，并迫使父亲公开承担自己的选择。',
    },
    ending: {
      centralQuestionAnswer: '女儿确认父亲主动改写记录并让他人承担错误指控，全部证据完成公开核验。',
      cost: '父亲失去照相馆经营权和家人的无条件信任。',
      finalState: '证据公开备份，照相馆完成交接，父女在清晰边界内重新开始对话。',
      protagonistChoice: '女儿选择公开证据且不替父亲免除责任，同时停止用误解定义自己。',
      relationshipOutcome: '父女没有立即和解，但结束隐瞒并建立可以继续对话的新关系。',
    },
    episodes: [1, 2, 3].map((episodeNumber) => ({
      closingHook: `第${String(episodeNumber)}集的新证据迫使下一步查证立刻发生。`,
      complication: '父亲坚持旧解释，并试图限制女儿接触原始记录。',
      decision: `林遥决定推进第${String(episodeNumber)}层公开核验。`,
      episodeGoal: `确认第${String(episodeNumber)}层编号与记录关系。`,
      episodeNumber,
      openingHook: '一张编号异常的底片被重新显影。',
      revelation: `第${String(episodeNumber)}层事实改变林遥对父亲选择的判断。`,
      stateChange: `第${String(episodeNumber)}集结束后，证据控制权和关系位置都不可逆地改变。`,
      synopsis:
        '林遥从编号异常出发进行核验，父亲用旧解释阻挡；新证据推翻解释后，林遥作出公开查证决定，双方关系和证据控制权随之改变。',
      title: `第${String(episodeNumber)}层证据`,
    })),
    seasons: [
      {
        centralConflict: '林遥越接近原始记录，父亲越必须面对自己主动改写证据的责任。',
        climax: '林遥完成公开核验，父亲失去经营权并承认自己对旧员工的伤害。',
        endingState: '证据公开备份，照相馆交接完成，父女在明确边界内恢复对话。',
        endEpisodeNumber: 3,
        nextSeasonHook: null,
        seasonGoal: '在照相馆交接前核验全部底片与账本，还原被改写的事故记录。',
        seasonNumber: 1,
        startEpisodeNumber: 1,
        title: '原始记录',
      },
    ],
    synopsis:
      '照相馆拆除前，林遥发现最后一卷底片的编号被改写。她逐集核对底片、账本和当事人口述，父亲不断用保护家庭的理由阻挡。证据最终证明父亲主动改写记录并让旧员工承担错误指控。林遥选择公开证据，不替父亲免除责任；父亲失去经营权，父女结束隐瞒，在明确边界内重新开始对话。',
  };
}

function characters(): MainAgentCharacterDesignContent {
  const makeCharacter = (
    characterKey: string,
    name: string,
    role: 'opponent' | 'protagonist',
  ): MainAgentCharacterDesignContent['characters'][number] => ({
    aliases: [],
    appearance: {
      everydayStyle: '朴素且方便暗房工作的日常穿着。',
      hairAndMakeup: '自然、克制。',
      identityMarkers: ['随身携带旧照片'],
      stablePhysicalTraits: ['长期熬夜的疲态'],
    },
    arcDirection: '从坚持旧叙述转向承担自己选择的后果。',
    blindSpot: '把沉默当成不会伤害别人的保护。',
    bottomLine: '不再让无辜者承担错误指控。',
    centralConflict: '查明事实会撕裂最想保住的家庭关系。',
    characterKey,
    description: `${name}是底片真相线的核心人物。`,
    desire: '让自己的过去解释成为唯一版本。',
    episodeStates: [1, 2, 3].map((episodeNumber) => ({
      action: `执行第${String(episodeNumber)}层查证或阻挡行动。`,
      consequence: `失去第${String(episodeNumber)}层逃避空间。`,
      episodeNumber,
      knownFacts: [`已确认第${String(episodeNumber)}层信息。`],
      mistakenBeliefs: episodeNumber === 3 ? [] : ['仍误判对方的动机。'],
      relationshipPosition: `关系进入第${String(episodeNumber)}阶段。`,
      resistance: '坚持旧叙述，拒绝暴露软弱。',
      resources: ['底片', '账本'],
      trigger: '新证据推翻上一层解释。',
    })),
    externalGoal: '在拆除前确认或控制全部原始记录。',
    fear: '害怕真相证明自己误解了最亲近的人。',
    internalNeed: '区分理解动机与免除责任。',
    limitations: ['时间有限', '无法单独验证全部记录'],
    name,
    personalityTraits: ['敏锐', '克制', '固执'],
    prohibitedBehaviors: ['不能无证据地突然原谅'],
    resources: ['暗房技术', '旧记录'],
    role,
    secrets: ['曾私下保留一份没有交出的原始编号。'],
    speechStyle: '短句，先问证据再谈感受。',
    storyFunction: role === 'protagonist' ? '主动查证并作出最终选择。' : '用隐瞒制造持续阻力。',
  });
  return {
    characters: [
      makeCharacter('daughter', '林遥', 'protagonist'),
      makeCharacter('father', '林正', 'opponent'),
    ],
    relationships: [
      {
        changes: [
          { after: '开始公开对质', before: '彼此回避', cause: '编号异常', episodeNumber: 1 },
          { after: '争夺证据控制权', before: '开始公开对质', cause: '账本出现', episodeNumber: 2 },
          {
            after: '承认责任并保持边界',
            before: '争夺证据控制权',
            cause: '证据公开',
            episodeNumber: 3,
          },
        ],
        coreTension: '女儿需要真相，父亲害怕承担责任。',
        finalState: '承认伤害后保持边界并开始诚实对话。',
        fromCharacterKey: 'father',
        fromWants: '保住女儿对家庭最后的记忆。',
        label: '破裂的父女关系',
        relationshipKey: 'father-daughter',
        startState: '多年疏远且互不信任。',
        toCharacterKey: 'daughter',
        toWants: '要求父亲完整说明旧事。',
        type: 'parent_child',
        withheldTruth: ['父亲主动改写过底片编号。'],
      },
    ],
    summary: '父女围绕事实知情权和责任承担形成三集对抗引擎。',
  };
}

function storyline(): MainAgentStorylineDesignContent {
  return {
    events: [1, 2, 3].flatMap((episodeNumber) =>
      [1, 2, 3].map((sequenceInEpisode) => {
        const ordinal = (episodeNumber - 1) * 3 + sequenceInEpisode;
        const eventKey = `e${String(episodeNumber)}${String.fromCharCode(96 + sequenceInEpisode)}`;
        return {
          action: `林遥执行第${String(ordinal)}次可验证查证行动。`,
          episodeEndHook:
            sequenceInEpisode === 3
              ? episodeNumber === 3
                ? '证据完成公开备份，父女第一次在不隐瞒的前提下对话。'
                : `新的记录把查证直接推向第${String(episodeNumber + 1)}集。`
              : null,
          episodeNumber,
          eventKey,
          eventType:
            sequenceInEpisode === 1
              ? ('discovery' as const)
              : sequenceInEpisode === 2
                ? ('revelation' as const)
                : ('decision' as const),
          knowledgeChange: {
            audienceLearns: [`观众确认第${String(ordinal)}层证据。`],
            characterUpdates: [
              {
                characterKey: 'daughter',
                discardsBeliefs: ordinal === 1 ? [] : [`放弃第${String(ordinal - 1)}层误判。`],
                learns: [`确认第${String(ordinal)}层事实。`],
              },
            ],
            withheld:
              episodeNumber === 3
                ? []
                : [{ fact: '父亲改写记录的完整动机。', fromCharacterKeys: ['daughter'] }],
          },
          objective: '确认底片编号与账本记录的直接关系。',
          outcome: `第${String(ordinal)}层旧解释被证据固定为不可继续维持的矛盾。`,
          participants: [
            { characterKey: 'daughter', role: 'actor' as const },
            { characterKey: 'father', role: 'affected' as const },
          ],
          predecessorEventKeys:
            ordinal === 1
              ? []
              : [
                  `e${String(Math.ceil((ordinal - 1) / 3))}${String.fromCharCode(
                    96 + (((ordinal - 2) % 3) + 1),
                  )}`,
                ],
          sequenceInEpisode,
          stakes: '若判断错误，原始证据会在照相馆交接前失去核验机会。',
          stateChanges: [
            {
              after: `林遥决定推进第${String(ordinal)}层核验。`,
              before: ordinal === 1 ? null : `仍停留在第${String(ordinal - 1)}层判断。`,
              kind: 'decision' as const,
            },
          ],
          title: `事件 ${String(episodeNumber)}-${String(sequenceInEpisode)}`,
          trigger: '上一项证据留下可以立刻核对的新矛盾。',
          turn: '父亲的口头解释与原始编号无法同时成立。',
        };
      }),
    ),
    summary: '九个正式事件把三集查证、信息差、选择和关系代价连接为单向因果链。',
  };
}

function episodeOneScreenplay(): MainAgentScreenplayEpisodeDraft {
  return {
    episodeNumber: 1,
    scenes: ['e1a', 'e1b', 'e1c'].map((storylineEventKey, index) => ({
      elements: [
        {
          kind: 'action' as const,
          text: `林遥把第${String(index + 1)}份记录放到灯箱上，逐项核对编号。`,
        },
        {
          characterKey: index === 1 ? 'father' : 'daughter',
          deliveryIntent: '短句，不解释多余背景。',
          emotionalIntent: '压住情绪，只追问眼前证据。',
          kind: 'dialogue' as const,
          presentation: 'on_screen' as const,
          targetDurationMilliseconds: null,
          text: index === 1 ? '别再翻了。' : '这个编号，对不上。',
        },
      ],
      entryText: '灯箱亮起，纸面细节进入可见范围。',
      exitText: '新矛盾被固定，下一次核验已无法回避。',
      heading: `内景·照相馆暗房·日·第${String(index + 1)}场`,
      productionNotes: '保持动作清楚、对白克制。',
      storylineEventKey,
      summary: `林遥通过第${String(index + 1)}层核验推进事实并承受关系压力。`,
    })),
  };
}

function episodeTwoScreenplay(): MainAgentScreenplayEpisodeDraft {
  return {
    episodeNumber: 2,
    scenes: ['e2a', 'e2c'].map((storylineEventKey, index) => ({
      elements: [
        {
          kind: 'action' as const,
          text:
            index === 0
              ? '林遥把登记本和底片袋并排放在灯箱上，逐项对齐日期。'
              : '林遥将核验结果拍照留存，当面要求公开交叉验证。',
        },
        {
          characterKey: index === 0 ? 'daughter' : 'father',
          deliveryIntent: '短句，只回应眼前证据。',
          emotionalIntent: '克制但不退让。',
          kind: 'dialogue' as const,
          presentation: 'on_screen' as const,
          targetDurationMilliseconds: null,
          text: index === 0 ? '这两个日期，对上了。' : '你非要让所有人都看见？',
        },
      ],
      entryText: '灯箱上的两份记录同时进入视线。',
      exitText: '核验结果被保存，无法再被单独收回。',
      heading: `内景·照相馆暗房·日·第${String(index + 1)}场`,
      productionNotes: '保持证据动作和人物反应清楚。',
      storylineEventKey,
      summary: `第二集第${String(index + 1)}个事件推进核验与公开冲突。`,
    })),
  };
}
