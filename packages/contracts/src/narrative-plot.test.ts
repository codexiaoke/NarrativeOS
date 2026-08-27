import { describe, expect, it } from 'vitest';

import {
  createNarrativePublishPlotPlanRequest,
  narrativePublishPlotPlanRequestSchema,
  plotPlanDraftSchema,
  type PlotPlanDraft,
} from './narrative-plot';
import { PROTOCOL_VERSION } from './protocol';

const ids = {
  arc: '10000000-0000-4000-8000-000000000001',
  beat: '10000000-0000-4000-8000-000000000002',
  branch: '10000000-0000-4000-8000-000000000003',
  canon: '10000000-0000-4000-8000-000000000004',
  character: '10000000-0000-4000-8000-000000000005',
  character2: '10000000-0000-4000-8000-000000000017',
  climax: '10000000-0000-4000-8000-000000000006',
  location: '10000000-0000-4000-8000-000000000007',
  obligation: '10000000-0000-4000-8000-000000000008',
  episode: '10000000-0000-4000-8000-000000000020',
  project: '10000000-0000-4000-8000-000000000009',
  proposition: '10000000-0000-4000-8000-000000000010',
  reality: '10000000-0000-4000-8000-000000000011',
  scene: '10000000-0000-4000-8000-000000000012',
  storyBaseline: '10000000-0000-4000-8000-000000000013',
  thread: '10000000-0000-4000-8000-000000000014',
  treatment: '10000000-0000-4000-8000-000000000018',
  treatmentElement: '10000000-0000-4000-8000-000000000019',
};

describe('Narrative plot contracts', () => {
  it('builds a strict current-Protocol PlotPlan publication request', () => {
    const request = createNarrativePublishPlotPlanRequest('10000000-0000-4000-8000-000000000015', {
      branchId: ids.branch,
      canonScopeId: ids.canon,
      expectedCurrentPlotPlanVersionId: null,
      idempotencyKey: '10000000-0000-4000-8000-000000000016',
      plan: minimalPlan(),
      projectId: ids.project,
      realityFrameId: ids.reality,
      reason: '发布最小剧情契约。',
      storyBaselineId: ids.storyBaseline,
    });
    expect(request).toMatchObject({
      operation: 'narrative.publishPlotPlanVersion',
      protocolVersion: PROTOCOL_VERSION,
      payload: {
        plan: {
          climaxContract: { primaryPlotThreadId: ids.thread },
          plotThreads: [{ kind: 'primary' }],
        },
      },
    });
  });

  it('rejects duplicate stable object identities and unknown fields', () => {
    const plan = minimalPlan();
    expect(
      plotPlanDraftSchema.safeParse({
        ...plan,
        plotThreads: [plan.plotThreads[0], plan.plotThreads[0]],
      }).success,
    ).toBe(false);
    expect(
      narrativePublishPlotPlanRequestSchema.safeParse({
        operation: 'narrative.publishPlotPlanVersion',
        payload: {
          branchId: ids.branch,
          canonScopeId: ids.canon,
          expectedCurrentPlotPlanVersionId: null,
          idempotencyKey: '10000000-0000-4000-8000-000000000016',
          plan,
          projectId: ids.project,
          realityFrameId: ids.reality,
          reason: '发布最小剧情契约。',
          storyBaselineId: ids.storyBaseline,
          unsafeJsonPatch: [],
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId: '10000000-0000-4000-8000-000000000015',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid half-open ranges and uncontrolled state delta kinds', () => {
    const plan = minimalPlan();
    expect(
      plotPlanDraftSchema.safeParse({
        ...plan,
        sceneContracts: [
          {
            ...plan.sceneContracts[0],
            discourseRange: { endOrdinal: 1, startOrdinal: 1 },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      plotPlanDraftSchema.safeParse({
        ...plan,
        beatContracts: [
          {
            ...plan.beatContracts[0],
            stateDeltaRequirements: [{ kind: 'execute_arbitrary_script', source: '...' }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('accepts a readable multi-character Scene Treatment with preserved dialogue', () => {
    const plan = minimalPlan();
    const parsed = plotPlanDraftSchema.parse({
      ...plan,
      sceneTreatments: [
        {
          atmosphere: '暴雨敲打档案室铁窗。',
          dramaticAction: '两人围绕被伪造的寄信日期互相试探。',
          elements: [
            {
              addresseeCharacterIds: [ids.character2],
              kind: 'dialogue',
              preservation: 'preserve_exact',
              purpose: 'confront',
              referencedStoryEventIds: [],
              sceneTreatmentElementId: ids.treatmentElement,
              speakerCharacterId: ids.character,
              subtext: '主角已经掌握证据，但仍给对方最后一次坦白机会。',
              text: '日期可以伪造，盐留下的时间不行。',
            },
          ],
          exitHook: '门外的人听见了这句指控。',
          heading: '内景 · 旧档案室 · 雨夜',
          participants: [
            {
              characterId: ids.character,
              exitChange: '决定公开证据。',
              hiddenGoal: '逼对方主动认错。',
              tactic: '用物证逐步施压。',
              visibleGoal: '确认寄信时间。',
            },
            {
              characterId: ids.character2,
              exitChange: '意识到谎言已经暴露。',
              hiddenGoal: '保护幕后主使。',
              tactic: '否认并转移话题。',
              visibleGoal: '解释日期矛盾。',
            },
          ],
          sceneContractId: ids.scene,
          sceneTreatmentId: ids.treatment,
          turn: '物证证明寄信时间被人为改写。',
        },
      ],
    });
    expect(parsed.sceneTreatments[0]?.elements[0]).toMatchObject({
      preservation: 'preserve_exact',
      text: '日期可以伪造，盐留下的时间不行。',
    });
  });
});

function minimalPlan(): PlotPlanDraft {
  return {
    arcContracts: [
      {
        arcContractId: ids.arc,
        cost: '失去同伴的信任。',
        criticalChoice: '选择公开自己曾经隐瞒的真相。',
        desire: '找出港口失踪案的真相。',
        endState: '愿意承担真相带来的代价。',
        forbiddenStoryEventIds: [],
        need: '学会信任同伴。',
        obstacle: '错误线索与自我保护。',
        obligationIds: [ids.obligation],
        requiredStoryEventIds: [],
        startState: '只相信自己的判断。',
        subject: { characterId: ids.character, kind: 'character' },
        themeRelation: '真相需要信任才能被共同承担。',
        turningPoints: ['发现旧线索被伪造。'],
      },
    ],
    beatContracts: [
      {
        action: '主角检查旧信件的纸张。',
        beatContractId: ids.beat,
        goal: '确认信件是否来自失踪者。',
        informationChange: '主角意识到寄信时间被伪造。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '主角开始怀疑此前相信的证人。',
        referencedStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: '主角主动公开自己伪造证据的过往。',
      aftermath: '案件真相公开，但主角必须重新赢得同伴信任。',
      allowedUnresolvedObligationIds: [],
      climaxContractId: ids.climax,
      cost: '失去职业声誉。',
      failureRisk: '真凶利用沉默继续伤害他人。',
      finalCharacterState: '主角接受诚实的长期代价。',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: ids.obligation,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [ids.obligation],
      opposingForce: '真凶与主角对名誉受损的恐惧。',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: ids.thread,
      protagonistCharacterId: ids.character,
      requiredSetupObligationIds: [ids.obligation],
      themeQuestion: '真相是否值得个人声誉的代价？',
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: ids.obligation,
        expectedPayoff: '伪造的寄信时间在高潮中成为指认真凶的关键。',
        importance: 5,
        kind: 'foreshadow',
        lifecycleState: 'opened',
        payoffDiscourseRange: { endOrdinal: 100, startOrdinal: 50 },
        plotThreadId: ids.thread,
        setupSceneContractId: ids.scene,
        title: '信件时间异常',
      },
    ],
    episodeContracts: [
      {
        endingHook: '主角发现信件指向港口仓库。',
        episodeContractId: ids.episode,
        episodeNumber: 1,
        logline: '主角从一封旧信开始追查港口失踪案。',
        openingHook: '一封不可能在那个日期寄出的旧信重新出现。',
        sceneContractIds: [ids.scene],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '旧信',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [ids.arc],
        conflict: '主角必须在保护名誉和公开真相之间选择。',
        endSceneContractId: ids.scene,
        endingRequirement: '案件主因被揭示，主角承担公开真相的代价。',
        goal: '查明港口失踪案并阻止下一次伤害。',
        kind: 'primary',
        participantCharacterIds: [ids.character],
        phase: 'setup',
        plotThreadId: ids.thread,
        startSceneContractId: ids.scene,
        title: '雾港失踪案',
      },
    ],
    sceneContracts: [
      {
        advancesObligationIds: [ids.obligation],
        closesObligationIds: [],
        disclosureContract: {
          allowedReveals: [
            {
              mode: 'discovery',
              propositionId: ids.proposition,
              targetAfterState: 'hinted',
              targetBeforeState: 'hidden',
            },
          ],
          mustNotRevealPropositionIds: [],
        },
        discourseRange: { endOrdinal: 20, startOrdinal: 10 },
        exitState: '主角获得新的怀疑方向。',
        forbiddenStoryEventIds: [],
        goal: '验证旧信件。',
        hook: '信件纸张来自只有真凶能接触的仓库。',
        locationStoryEntityId: ids.location,
        nextPreconditions: ['主角需要前往仓库。'],
        obstacle: '信件表面没有明显破绽。',
        plotThreadIds: [ids.thread],
        povCharacterId: ids.character,
        preconditions: ['主角持有旧信件。'],
        presentCharacterIds: [ids.character],
        productionNotes: '',
        realizationConstraints: ['保持单一 POV。'],
        requiredActions: ['检查纸张和墨水。'],
        requiredChoices: [],
        requiredStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
        title: '检查旧信件',
        turn: '寄信时间被证伪。',
        worldRange: { endOrdinal: 20, startOrdinal: 10 },
      },
    ],
    sceneTreatments: [],
    themeStatement: '公开真相意味着主动承担代价。',
  };
}
