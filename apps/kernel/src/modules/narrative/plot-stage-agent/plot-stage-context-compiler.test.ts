import type { StoryPlotStageAgentMessage, WorldStateSnapshot } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  compilePlotStageContext,
  projectCompletedPlotStageConversation,
  projectPlotPlanContext,
  projectWorldContext,
} from './plot-stage-context-compiler';

describe('projectCompletedPlotStageConversation', () => {
  it('excludes orphan user messages left by failed model runs', () => {
    const completedRunId = id(1);
    const failedRunId = id(2);

    expect(
      projectCompletedPlotStageConversation([
        message(1, completedRunId, 'user', '规划下一场。'),
        message(2, completedRunId, 'assistant', '已形成候选。'),
        message(3, failedRunId, 'user', '一次生成完整作品。'),
      ]),
    ).toEqual([
      { content: '规划下一场。', role: 'user' },
      { content: '已形成候选。', role: 'assistant' },
    ]);
  });

  it('keeps scene planning context bounded to a recent scene window', () => {
    const sceneContracts = Array.from({ length: 5 }, (_, index) => ({
      discourseRange: { endOrdinal: index * 2 + 1, startOrdinal: index * 2 },
      hook: `hook-${index}`,
      sceneContractId: id(index + 1),
      title: `scene-${index}`,
      worldRange: { endOrdinal: index * 2 + 1, startOrdinal: index * 2 },
    }));
    const plan = {
      beatContracts: sceneContracts.map((scene, index) => ({
        beatContractId: id(index + 20),
        sceneContractId: scene.sceneContractId,
      })),
      sceneContracts,
      sceneTreatments: sceneContracts.map((scene, index) => ({
        atmosphere: `atmosphere-${index}`,
        dramaticAction: `dramatic-action-${index}`,
        elements: [
          {
            kind: 'action',
            referencedStoryEventIds: [],
            sceneTreatmentElementId: id(index + 40),
            text: index < 2 ? `OLD_TREATMENT_SENTINEL_${index}` : `recent-action-${index}`,
          },
        ],
        exitHook: `exit-${index}`,
        heading: `treatment-${index}`,
        participants: [
          {
            characterId: id(90),
            exitChange: '继续行动',
            hiddenGoal: '不愿承认害怕',
            tactic: '先观察再决定',
            visibleGoal: '找到线索',
          },
        ],
        sceneContractId: scene.sceneContractId,
        sceneTreatmentId: id(index + 50),
        turn: `turn-${index}`,
      })),
    } as unknown as Parameters<typeof projectPlotPlanContext>[1];

    const projected = projectPlotPlanContext('scene_planning', plan);
    expect(projected).toMatchObject({
      priorSceneIndex: [{ title: 'scene-0' }, { title: 'scene-1' }],
      recentBeatContracts: [
        { sceneContractId: id(3) },
        { sceneContractId: id(4) },
        { sceneContractId: id(5) },
      ],
      recentSceneContracts: [{ title: 'scene-2' }, { title: 'scene-3' }, { title: 'scene-4' }],
    });
    expect(JSON.stringify(projected)).not.toContain('OLD_TREATMENT_SENTINEL');
    expect(JSON.stringify(projected)).toContain('recent-action-4');
  });

  it.each(['plot_structure', 'scene_planning'] as const)(
    'removes production appearance and provenance from %s world context',
    (stageId) => {
      const world = {
        assertions: [],
        conflicts: [],
        entities: [
          {
            aliases: [],
            createdAt: '2026-08-26T00:00:00.000Z',
            description: '主角',
            displayName: '顾鸣',
            entityTypeId: 'character',
            narrativeProfile: {
              appearance: { stablePhysicalTraits: ['短发'] },
              externalGoal: '查清真相',
              profileKind: 'character',
            },
            storyEntityId: id(1),
          },
        ],
        events: [],
      } as unknown as WorldStateSnapshot;

      const projected = JSON.stringify(projectWorldContext(stageId, world));
      expect(projected).toContain('查清真相');
      expect(projected).not.toContain('stablePhysicalTraits');
      expect(projected).not.toContain('createdAt');
    },
  );

  it('tells plot revisions to preserve existing scenes and beats', () => {
    const compilation = compilePlotStageContext({
      deliveryClassification: {
        contentFormTermId: 'nos.delivery.form.series',
        structure: {
          kind: 'series',
          targetEpisodeCount: 24,
          targetEpisodeDurationSeconds: 90,
        },
      },
      instruction: '只修正高潮引用。',
      ontology: { state: 'uninitialized' },
      overview: {
        currentStoryBaseline: { storyBaselineId: id(3) },
        currentStoryDesign: { logline: '一句话', title: '雾灯' },
        targetCanon: {},
      },
      plot: { currentVersion: null },
      stageId: 'plot_structure',
      workspace: {
        candidateHistory: [],
        latestCandidate: null,
        messages: [],
        reviewReadiness: { state: 'empty' },
      },
      world: { assertions: [], conflicts: [], entities: [], events: [] },
    } as unknown as Parameters<typeof compilePlotStageContext>[0]);

    expect(compilation.systemPrompt).toContain(
      '修订已有正式 PlotPlan 时，必须完整保留所有未被用户要求改变的 SceneContract 与 BeatContract',
    );
    expect(compilation.contextJson).toContain('targetEpisodeCount');
  });

  it('compiles Episode expansion from a tail window without full scenes or world history', () => {
    const episodes = Array.from({ length: 12 }, (_, index) => ({
      endingHook: `ending-${index}`,
      episodeContractId: id(index + 100),
      episodeNumber: index + 1,
      logline: `episode-${index}`,
      openingHook: `opening-${index}`,
      sceneContractIds: [],
      seasonNumber: 1,
      targetDurationSeconds: 90,
      title: `title-${index}`,
    }));
    const compilation = compilePlotStageContext({
      deliveryClassification: {
        contentFormTermId: 'nos.delivery.form.series',
        structure: {
          kind: 'series',
          targetEpisodeCount: 20,
          targetEpisodeDurationSeconds: 90,
        },
      },
      instruction: '扩展到二十集。',
      intent: { kind: 'expand_episodes', targetEpisodeCount: 20 },
      ontology: { secretOntologySentinel: true },
      overview: {
        currentStoryDesign: { logline: '追查旧案。', title: '雾灯' },
      },
      plot: {
        currentVersion: {
          arcContracts: [],
          climaxContract: {
            activeChoice: '公开证词',
            aftermath: '旧案重审',
            cost: '承担代价',
            failureRisk: '真相沉没',
            opposingForce: '集体沉默',
            themeQuestion: '是否作证',
          },
          dramaticObligations: [],
          episodeContracts: episodes,
          plotThreads: [],
          sceneContracts: [{ title: 'FULL_SCENE_SENTINEL' }],
          themeStatement: '以共同证词打破沉默。',
        },
      },
      stageId: 'plot_structure',
      workspace: {
        candidateHistory: [],
        latestCandidate: null,
        messages: [{ content: 'FULL_CONVERSATION_SENTINEL' }],
        reviewReadiness: { state: 'none' },
      },
      world: {
        assertions: [{ scalarValue: 'FULL_ASSERTION_SENTINEL' }],
        conflicts: [],
        entities: [],
        events: [],
      },
    } as unknown as Parameters<typeof compilePlotStageContext>[0]);

    const context = JSON.parse(compilation.contextJson) as {
      readonly episodeExpansion: {
        readonly batchSize: number;
        readonly existingEpisodeCount: number;
      };
      readonly plotSpine: { readonly episodeTail: readonly { readonly episodeNumber: number }[] };
    };
    expect(context.episodeExpansion).toMatchObject({ batchSize: 4, existingEpisodeCount: 12 });
    expect(context.plotSpine.episodeTail.map((episode) => episode.episodeNumber)).toEqual([
      7, 8, 9, 10, 11, 12,
    ]);
    expect(compilation.contextJson).not.toContain('FULL_SCENE_SENTINEL');
    expect(compilation.contextJson).not.toContain('FULL_CONVERSATION_SENTINEL');
    expect(compilation.contextJson).not.toContain('FULL_ASSERTION_SENTINEL');
    expect(compilation.contextJson).not.toContain('secretOntologySentinel');
    expect(compilation.systemPrompt).toContain('最多 4 集');
    expect(compilation.systemPrompt).not.toContain('完整 PlotPlanDraft');
  });

  it('focuses scene planning on one Episode and a compact world index', () => {
    const targetEpisodeId = id(150);
    const priorSceneId = id(152);
    const compilation = compilePlotStageContext({
      deliveryClassification: {
        contentFormTermId: 'nos.delivery.form.series',
        structure: {
          kind: 'series',
          targetEpisodeCount: 8,
          targetEpisodeDurationSeconds: 90,
        },
      },
      instruction: '规划第二集第一场。',
      intent: { episodeContractId: targetEpisodeId, kind: 'plan_episode_scene' },
      ontology: { secretOntologySentinel: true },
      overview: { currentStoryDesign: { logline: '追查旧案。', title: '雾灯' } },
      plot: {
        currentVersion: {
          arcContracts: [],
          dramaticObligations: [],
          episodeContracts: [
            {
              endingHook: '第一集钩子',
              episodeContractId: id(149),
              episodeNumber: 1,
              logline: '第一集',
              openingHook: '第一集开场',
              sceneContractIds: [priorSceneId],
              seasonNumber: 1,
              targetDurationSeconds: 90,
              title: '旧日志',
            },
            {
              endingHook: '第二集钩子',
              episodeContractId: targetEpisodeId,
              episodeNumber: 2,
              logline: '第二集',
              openingHook: '第二集开场',
              sceneContractIds: [],
              seasonNumber: 1,
              targetDurationSeconds: 90,
              title: '返航记录',
            },
          ],
          plotThreads: [],
          sceneContracts: [
            {
              discourseRange: { endOrdinal: 10, startOrdinal: 9 },
              sceneContractId: priorSceneId,
              title: 'OTHER_EPISODE_SCENE_SENTINEL',
              worldRange: { endOrdinal: 5, startOrdinal: 4 },
            },
          ],
          sceneTreatments: [],
          themeStatement: '共同作证。',
        },
      },
      stageId: 'scene_planning',
      workspace: {
        candidateHistory: [],
        latestCandidate: {
          content: {
            changeSet: { sceneContractUpserts: [{ title: 'PREVIOUS_CANDIDATE_SENTINEL' }] },
            coverage: { nextScope: null, scope: '上一候选', status: 'complete' },
            rationale: '只修订明确问题。',
            stageId: 'scene_planning',
            summary: '上一份待审场景。',
          },
        },
        messages: [{ content: 'FULL_CONVERSATION_SENTINEL' }],
        reviewReadiness: { state: 'actionable' },
      },
      world: {
        assertions: [{ scalarValue: 'FULL_ASSERTION_SENTINEL' }],
        conflicts: [],
        entities: [
          {
            description: '调查者',
            displayName: '顾鸣',
            entityTypeId: 'nos.core.character',
            narrativeProfile: null,
            storyEntityId: id(151),
          },
        ],
        events: [],
      },
    } as unknown as Parameters<typeof compilePlotStageContext>[0]);

    expect(compilation.contextJson).toContain(targetEpisodeId);
    expect(compilation.contextJson).toContain('顾鸣');
    expect(compilation.contextJson).toContain('PREVIOUS_CANDIDATE_SENTINEL');
    expect(compilation.contextJson).not.toContain('OTHER_EPISODE_SCENE_SENTINEL');
    expect(compilation.contextJson).not.toContain('FULL_CONVERSATION_SENTINEL');
    expect(compilation.contextJson).not.toContain('FULL_ASSERTION_SENTINEL');
    expect(compilation.contextJson).not.toContain('secretOntologySentinel');
    expect(JSON.parse(compilation.contextJson)).toMatchObject({
      scenePlanning: {
        nextDiscourseStartOrdinal: 10,
        nextWorldStartOrdinal: 5,
        targetSceneContracts: [],
      },
    });
    expect(compilation.systemPrompt).toContain('只规划锁定上下文 scenePlanning.targetEpisode');
    expect(compilation.systemPrompt).toContain(
      '必须分别原样使用 scenePlanning.nextDiscourseStartOrdinal 与 scenePlanning.nextWorldStartOrdinal',
    );
    expect(compilation.systemPrompt).toContain(
      '必须以 previousCandidate 为底稿完整重发修订后的 ChangeSet',
    );
    expect(compilation.systemPrompt).toContain('不要在工具调用前输出分析、计划或解释');
    expect(compilation.systemPrompt).toContain('该场最多 2 个 Beat');
    expect(compilation.systemPrompt).toContain('使用 4–6 个按发生顺序交错的 Action/Dialogue');
    expect(compilation.systemPrompt).toContain('不能超过 6 个');
    expect(compilation.systemPrompt).toContain('text 不超过 80 个汉字');
    expect(compilation.systemPrompt).toContain(
      'sceneContractUpserts 每项只允许 advancesObligationIds',
    );
    expect(compilation.systemPrompt).toContain(
      'forbiddenStoryEventIds、nextPreconditions、disclosureContract、productionNotes、realizationConstraints 是只读正式上下文',
    );
    expect(compilation.systemPrompt).toContain(
      'beatContractUpserts 每项只允许 action、beatContractId、goal、informationChange、order、reaction、sceneContractId',
    );
    expect(compilation.systemPrompt).toContain(
      'SceneTreatment 与 element 的技术 ID 若不确定可用简短临时标识',
    );
    expect(compilation.systemPrompt).toContain(
      'Dialogue 的 speakerCharacterId 和全部 addresseeCharacterIds 都必须是该 SceneContract.presentCharacterIds 中的在场人物',
    );
    expect(compilation.systemPrompt).toContain('录音中的声音不得伪装成 Dialogue');
    expect(compilation.systemPrompt).toContain('禁止写字段名、ID');
  });

  it('keeps the generic scene-planning prompt below the runtime contract limit', () => {
    const scenes = Array.from({ length: 4 }, (_, index) => ({
      discourseRange: { endOrdinal: index + 1, startOrdinal: index },
      hook: `hook-${index}`,
      sceneContractId: id(index + 200),
      title: `scene-${index}`,
      worldRange: { endOrdinal: index + 1, startOrdinal: index },
    }));
    const treatments = scenes.map((scene, sceneIndex) => ({
      atmosphere: '风'.repeat(1_000),
      dramaticAction: '动作'.repeat(2_000),
      elements: Array.from({ length: 100 }, (_, elementIndex) => ({
        kind: 'action' as const,
        referencedStoryEventIds: [],
        sceneTreatmentElementId: id(300 + sceneIndex * 100 + elementIndex),
        text:
          sceneIndex === 0
            ? `GENERIC_OLD_TREATMENT_SENTINEL_${'旧'.repeat(3_000)}`
            : `recent-${sceneIndex}-${elementIndex}-${'新'.repeat(3_000)}`,
      })),
      exitHook: '离场'.repeat(1_000),
      heading: `treatment-${sceneIndex}`,
      participants: [],
      sceneContractId: scene.sceneContractId,
      sceneTreatmentId: id(800 + sceneIndex),
      turn: '转折'.repeat(1_000),
    }));
    const compilation = compilePlotStageContext({
      deliveryClassification: {
        contentFormTermId: 'nos.delivery.form.series',
        structure: {
          kind: 'series',
          targetEpisodeCount: 8,
          targetEpisodeDurationSeconds: 90,
        },
      },
      instruction: '继续规划下一场。'.repeat(200),
      ontology: { sentinel: 'GENERIC_FULL_ONTOLOGY_SENTINEL'.repeat(2_000) },
      overview: {
        currentStoryBaseline: { storyBaselineId: id(900) },
        currentStoryDesign: { logline: '追查旧案。', title: '雾灯' },
        targetCanon: {},
      },
      plot: {
        currentVersion: {
          beatContracts: [],
          episodeContracts: [],
          sceneContracts: scenes,
          sceneTreatments: treatments,
        },
      },
      stageId: 'scene_planning',
      workspace: {
        candidateHistory: [],
        latestCandidate: null,
        messages: [],
        reviewReadiness: { state: 'empty' },
      },
      world: {
        assertions: [{ scalarValue: 'GENERIC_FULL_ASSERTION_SENTINEL'.repeat(2_000) }],
        conflicts: [],
        entities: Array.from({ length: 30 }, (_, index) => ({
          description: '人物描述'.repeat(2_000),
          displayName: `人物-${index}`,
          entityTypeId: 'nos.core.character',
          narrativeProfile: {
            externalGoal: '找到真相'.repeat(2_000),
            profileKind: 'character',
          },
          storyEntityId: id(1_000 + index),
        })),
        events: Array.from({ length: 30 }, (_, index) => ({
          action: '采取行动'.repeat(2_000),
          eventType: 'move',
          locationEntityId: null,
          objective: '找到线索'.repeat(2_000),
          outcome: '继续前进'.repeat(2_000),
          participants: [],
          storyEventId: id(1_100 + index),
          title: `事件-${index}`,
          turn: '改变方向'.repeat(2_000),
        })),
      },
    } as unknown as Parameters<typeof compilePlotStageContext>[0]);

    expect(compilation.userPrompt.length).toBeLessThan(60_000);
    expect(compilation.contextJson).not.toContain('GENERIC_OLD_TREATMENT_SENTINEL');
    expect(compilation.contextJson).not.toContain('GENERIC_FULL_ONTOLOGY_SENTINEL');
    expect(compilation.contextJson).not.toContain('GENERIC_FULL_ASSERTION_SENTINEL');
    expect(compilation.contextJson).toContain('recent-3-99');
    expect(compilation.systemPrompt).toContain('录音中的声音不得伪装成 Dialogue');
  });
});

function message(
  value: number,
  runId: string,
  role: StoryPlotStageAgentMessage['role'],
  content: string,
): StoryPlotStageAgentMessage {
  return {
    candidateId: null,
    content,
    createdAt: '2026-08-26T00:00:00.000Z',
    messageId: id(value + 10),
    role,
    runId,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
