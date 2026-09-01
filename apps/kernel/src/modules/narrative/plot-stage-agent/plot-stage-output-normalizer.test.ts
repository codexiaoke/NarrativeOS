import { describe, expect, it } from 'vitest';

import { plotStructureStageProposalSchema } from '@narrativeos/contracts';

import { validatePlotPlanDraft } from '../domain/plot-plan';
import { normalizePlotStageModelOutput } from './plot-stage-output-normalizer';

describe('normalizePlotStageModelOutput', () => {
  it('restores a complete plan that the model nested under the climax object', () => {
    const normalized = normalizePlotStageModelOutput(
      {
        openQuestions: [],
        plan: {
          arcContracts: [],
          beatContracts: [],
          climaxContract: {
            climaxContractId: 'climax',
            dramaticObligations: [],
            episodeContracts: [],
            plotThreads: [],
            sceneContracts: [],
            sceneTreatments: [],
            themeStatement: '误解会被真实行动纠正。',
          },
        },
        rationale: '恢复错层快照。',
        summary: '错层但语义完整。',
      },
      () => '90000000-0000-4000-8000-000000000001',
    ) as {
      plan: { climaxContract: Readonly<Record<string, unknown>>; themeStatement: string };
      stageId: string;
    };

    expect(normalized.stageId).toBe('plot_structure');
    expect(normalized.plan.themeStatement).toBe('误解会被真实行动纠正。');
    expect(normalized.plan.climaxContract).not.toHaveProperty('dramaticObligations');
    expect(normalized.plan.climaxContract).not.toHaveProperty('themeStatement');
  });

  it('turns semantic plot-local keys into consistent system IDs and removes invented facts', () => {
    let nextId = 1;
    const normalized = normalizePlotStageModelOutput(
      {
        openQuestions: [],
        rationale: '用一场戏完成误解、揭示与和解。',
        stageId: 'plot_structure',
        summary: '单集紧凑结构。',
        plan: {
          arcContracts: [
            {
              arcContractId: 'father-arc',
              cost: '面对丧妻创痛。',
              criticalChoice: '是否向儿子说出真相。',
              desire: '保存妻子的声音。',
              endState: '愿意与儿子共同聆听。',
              forbiddenStoryEventIds: [],
              need: '让儿子理解自己的沉默。',
              obstacle: '父子都不善表达。',
              obligationIds: ['recording-truth'],
              requiredStoryEventIds: ['10000000-0000-4000-8000-000000000003'],
              startState: '把哀伤封在房间里。',
              subject: {
                characterId: '10000000-0000-4000-8000-000000000001',
                kind: 'character',
              },
              themeRelation: '克制的表达也需要被看见。',
              turningPoints: ['争执', '录音响起'],
            },
          ],
          beatContracts: [
            {
              action: '儿子质问父亲。',
              beatContractId: 'argument-beat',
              goal: '阻止出租。',
              informationChange: '误解加深。',
              nextBeatContractId: null,
              order: 1,
              previousBeatContractId: null,
              reaction: '父亲沉默。',
              referencedStoryEventIds: ['10000000-0000-4000-8000-000000000003'],
              sceneContractId: 'home-scene',
              stateDeltaRequirements: [
                { assertionId: 'invented-assertion', kind: 'assertion_required' },
              ],
            },
          ],
          climaxContract: {
            activeChoice: '儿子按下播放键。',
            aftermath: '父子并肩听完录音。',
            allowedUnresolvedObligationIds: [],
            climaxContractId: 'recording-climax',
            cost: '承认彼此误解。',
            failureRisk: '关系继续破裂。',
            finalCharacterState: '父子愿意共同面对记忆。',
            irreversibleStateDeltaRequirements: [
              {
                fromState: 'opened',
                kind: 'obligation_transition_required',
                obligationId: 'recording-truth',
                toState: 'fulfilled',
              },
            ],
            mustResolveObligationIds: ['recording-truth'],
            opposingForce: '沉默与误解。',
            predecessorStoryEventIds: ['10000000-0000-4000-8000-000000000003'],
            primaryPlotThreadId: 'family-thread',
            protagonistCharacterId: '10000000-0000-4000-8000-000000000001',
            requiredSetupObligationIds: ['recording-truth'],
            themeQuestion: '亲情是否能穿过沉默？',
          },
          dramaticObligations: [
            {
              actualPayoffSceneContractId: 'home-scene',
              authorReason: '承载反转。',
              dramaticObligationId: 'recording-truth',
              expectedPayoff: '录音揭示出租真相。',
              importance: 5,
              kind: 'setup',
              lifecycleState: 'opened',
              payoffDiscourseRange: { endOrdinal: 2, startOrdinal: 1 },
              plotThreadId: 'family-thread',
              setupSceneContractId: 'home-scene',
              title: '旧录音真相',
            },
          ],
          episodeContracts: [
            {
              endingHook: '父亲没有解释，只把耳机递给儿子。',
              episodeContractId: 'episode-one',
              episodeNumber: 1,
              logline: '一场出租争执被旧录音反转。',
              openingHook: '儿子发现母亲房间住进陌生人。',
              sceneContractIds: ['home-scene'],
              seasonNumber: 1,
              targetDurationSeconds: 60,
              title: '爸，你的房间租出去了',
            },
            {
              endingHook: '修复进度卡在第二段录像。',
              episodeContractId: 'episode-two',
              episodeNumber: 2,
              logline: '儿子继续追查被锁住的房间。',
              openingHook: '修复师带来一盒新发现的录像带。',
              sceneContractIds: ['home-scene'],
              seasonNumber: 1,
              targetDurationSeconds: 60,
              title: '第二段录像',
            },
            {
              endingHook: '父子并肩听完告别。',
              episodeContractId: 'episode-three',
              episodeNumber: 3,
              logline: '最后一段录像揭开父亲的真正计划。',
              openingHook: '生日当天，房间里的投影机亮起。',
              sceneContractIds: ['home-scene'],
              seasonNumber: 1,
              targetDurationSeconds: 60,
              title: '第三段录像',
            },
          ],
          plotThreads: [
            {
              arcContractIds: ['father-arc'],
              conflict: '儿子把父亲的修复误认成遗忘。',
              endSceneContractId: 'home-scene',
              endingRequirement: '旧录音完成真相揭示。',
              goal: '让父子重新理解彼此。',
              kind: 'primary',
              participantCharacterIds: ['10000000-0000-4000-8000-000000000001'],
              phase: 'resolution',
              plotThreadId: 'family-thread',
              startSceneContractId: 'home-scene',
              title: '父子误解',
            },
          ],
          sceneContracts: [
            {
              advancesObligationIds: ['recording-truth'],
              closesObligationIds: ['recording-truth'],
              disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
              discourseRange: { endOrdinal: 2, startOrdinal: 1 },
              exitState: '父子开始和解。',
              forbiddenStoryEventIds: [],
              goal: '揭示出租真相。',
              hook: '陌生租客站在母亲房间门口。',
              locationStoryEntityId: '10000000-0000-4000-8000-000000000002',
              nextPreconditions: [],
              obstacle: '儿子拒绝听解释。',
              plotThreadIds: ['family-thread'],
              povCharacterId: '10000000-0000-4000-8000-000000000001',
              preconditions: [],
              presentCharacterIds: ['10000000-0000-4000-8000-000000000001'],
              productionNotes: '60 秒内完成。',
              realizationConstraints: [],
              requiredActions: ['争执', '播放录音', '递出耳机'],
              requiredChoices: [],
              requiredStoryEventIds: ['10000000-0000-4000-8000-000000000003'],
              sceneContractId: 'home-scene',
              stateDeltaRequirements: [
                { assertionId: 'invented-assertion', kind: 'assertion_required' },
              ],
              title: '出租争执',
              turn: '旧录音响起。',
              worldRange: { endOrdinal: 2, startOrdinal: 1 },
            },
          ],
          sceneTreatments: [],
          themeStatement: '真正的告别不是清空房间，而是一起听完回忆。',
        },
      },
      () => `90000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
    );
    const parsed = plotStructureStageProposalSchema.parse(normalized);
    const threadId = parsed.plan.plotThreads[0]?.plotThreadId;
    const sceneId = parsed.plan.sceneContracts[0]?.sceneContractId;
    const obligationId = parsed.plan.dramaticObligations[0]?.dramaticObligationId;

    expect(() => validatePlotPlanDraft(parsed.plan, null)).not.toThrow();
    expect(parsed.plan.climaxContract.primaryPlotThreadId).toBe(threadId);
    expect(parsed.plan.sceneContracts[0]?.plotThreadIds).toEqual([threadId]);
    expect(parsed.plan.episodeContracts[0]?.sceneContractIds).toEqual([sceneId]);
    expect(parsed.plan.episodeContracts[1]?.sceneContractIds).toEqual([]);
    expect(parsed.plan.episodeContracts[2]?.sceneContractIds).toEqual([]);
    expect(parsed.plan.sceneContracts[0]?.stateDeltaRequirements).toEqual([]);
    expect(parsed.plan.climaxContract.irreversibleStateDeltaRequirements).toEqual([
      {
        fromState: 'advanced',
        kind: 'obligation_transition_required',
        obligationId,
        toState: 'fulfilled',
      },
    ]);
  });

  it('assigns stable Episode identities and prevents the transport from claiming scenes', () => {
    expect(
      normalizePlotStageModelOutput(
        {
          changeSet: {
            episodeContractUpserts: [
              {
                endingHook: '旧船鸣笛靠岸。',
                episodeContractId: 'temporary-episode',
                episodeNumber: 2,
                logline: '顾鸣追查被改写的港口档案。',
                openingHook: '港务日志多出一页。',
                providerNote: 'discard me',
                sceneContractIds: ['should-not-survive'],
                seasonNumber: 1,
                targetDurationSeconds: 90,
                title: '返航记录',
              },
            ],
            targetEpisodeCount: 8,
          },
          coverage: {
            fromEpisodeNumber: 2,
            nextEpisodeNumber: 3,
            status: 'in_progress',
            throughEpisodeNumber: 2,
          },
          openQuestions: [],
          proposalKind: 'episode_expansion',
          rationale: '先追加下一集。',
          stageId: 'plot_structure',
          summary: '新增第二集',
        },
        () => '50000000-0000-4000-8000-000000000001',
      ),
    ).toMatchObject({
      changeSet: {
        episodeContractUpserts: [
          {
            episodeContractId: '50000000-0000-4000-8000-000000000001',
            sceneContractIds: [],
          },
        ],
      },
    });
  });

  it('defaults unchanged arrays and strips provider-only fields before strict validation', () => {
    expect(
      normalizePlotStageModelOutput(
        {
          changeSet: {
            exitHook: '沈叔停在门口。',
            participants: [
              {
                characterId: '20000000-0000-4000-8000-000000000001',
                displayName: '顾鸣',
                exitChange: '确认档案被改。',
                hiddenGoal: '确认沈叔是否知情。',
                tactic: '用证据逼问。',
                visibleGoal: '核对档案。',
              },
            ],
            providerNote: 'discard me',
            sceneTreatmentUpserts: [
              {
                atmosphere: '雾气压低灯光。',
                dramaticAction: '两人围绕旧档案试探。',
                elements: [
                  {
                    kind: 'action',
                    preservation: 'flexible',
                    sceneTreatmentElementId: '30000000-0000-4000-8000-000000000001',
                    text: '顾鸣翻开档案。',
                  },
                ],
                heading: '内景·旧灯塔·夜',
                sceneContractId: '10000000-0000-4000-8000-000000000001',
                sceneTreatmentId: '40000000-0000-4000-8000-000000000001',
                turn: '沉默成为知情证据。',
              },
            ],
          },
          coverage: { nextScope: null, scope: '第一场', status: 'complete' },
          openQuestions: [],
          rationale: '只细化第一场。',
          stageId: 'scene_planning',
          summary: '第一场可读剧情。',
        },
        () => '50000000-0000-4000-8000-000000000001',
      ),
    ).toMatchObject({
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [
          {
            elements: [
              {
                kind: 'action',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: '30000000-0000-4000-8000-000000000001',
                text: '顾鸣翻开档案。',
              },
            ],
            participants: [{ characterId: '20000000-0000-4000-8000-000000000001' }],
          },
        ],
      },
    });
  });

  it('anchors a one-scene plan and supplies its minimum beat when the model omits one', () => {
    let nextId = 1;
    const sceneContractId = '10000000-0000-4000-8000-000000000001';
    const normalized = normalizePlotStageModelOutput(
      {
        changeSet: {
          beatContractUpserts: [],
          sceneContractUpserts: [
            {
              advancesObligationIds: [],
              closesObligationIds: [],
              discourseStartOrdinal: 2,
              episodeContractId: '20000000-0000-4000-8000-000000000001',
              exitState: '周启开始怀疑自己的判断。',
              goal: '追问父亲为什么让林夏进入房间。',
              hook: '林夏手里露出一盒旧录像带。',
              locationStoryEntityId: null,
              obstacle: '周远拒绝解释。',
              plotThreadIds: ['30000000-0000-4000-8000-000000000001'],
              povCharacterId: '40000000-0000-4000-8000-000000000001',
              presentCharacterIds: ['40000000-0000-4000-8000-000000000001'],
              requiredActions: ['周启拦住准备离开的林夏。'],
              sceneContractId,
              title: '门口对质',
              turn: '周启看见标有母亲姓名的录像带。',
              worldStartOrdinal: 2,
            },
          ],
          sceneTreatmentUpserts: [
            {
              atmosphere: '走廊寂静。',
              dramaticAction: '周启拦住林夏追问。',
              elements: [],
              exitHook: '录像带从袋口滑出。',
              heading: '内景·周家走廊·夜',
              participants: [],
              sceneContractId: '50000000-0000-4000-8000-000000000001',
              sceneTreatmentId: 'treatment-two',
              turn: '周启认出母亲的字迹。',
            },
          ],
        },
        coverage: { nextScope: '下一场', scope: '门口对质', status: 'in_progress' },
        openQuestions: [],
        rationale: '推进误会。',
        stageId: 'scene_planning',
        summary: '新增一场。',
      },
      () => `90000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
    );

    expect(normalized).toMatchObject({
      changeSet: {
        beatContractUpserts: [
          {
            action: '周启拦住准备离开的林夏。',
            goal: '追问父亲为什么让林夏进入房间。',
            informationChange: '周启看见标有母亲姓名的录像带。',
            order: 0,
            reaction: '周启开始怀疑自己的判断。',
            sceneContractId,
          },
        ],
        sceneTreatmentUpserts: [{ sceneContractId }],
      },
    });
  });
});
