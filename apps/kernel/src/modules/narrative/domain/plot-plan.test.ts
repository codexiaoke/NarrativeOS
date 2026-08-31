import type { PlotPlanDraft, PlotPlanVersion } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  analyzePlotPlan,
  currentPlotPlanDiscourseOrdinal,
  plotPlanContentHash,
  validatePlotPlanDraft,
} from './plot-plan';

const id = (suffix: number): string =>
  `10000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

describe('Plot Plan domain policy', () => {
  it('hashes equivalent object key order identically', () => {
    expect(plotPlanContentHash({ a: 1, b: { c: 2 } })).toBe(
      plotPlanContentHash({ b: { c: 2 }, a: 1 }),
    );
  });

  it('rejects mixed author-plan references and invalid obligation transitions', () => {
    const plan = makePlan();
    const scene = first(plan.sceneContracts);
    expect(() =>
      validatePlotPlanDraft(
        {
          ...plan,
          sceneContracts: [
            {
              ...scene,
              disclosureContract: {
                allowedReveals: [
                  {
                    mode: 'discovery',
                    propositionId: id(20),
                    targetAfterState: 'hinted',
                    targetBeforeState: 'hidden',
                  },
                ],
                mustNotRevealPropositionIds: [id(20)],
              },
            },
          ],
        },
        null,
      ),
    ).toThrow('Scene allowed and forbidden disclosure Propositions must be disjoint.');
    expect(() =>
      validatePlotPlanDraft(
        {
          ...plan,
          climaxContract: {
            ...plan.climaxContract,
            irreversibleStateDeltaRequirements: [
              {
                fromState: 'opened',
                kind: 'obligation_transition_required',
                obligationId: id(4),
                toState: 'fulfilled',
              },
            ],
          },
        },
        null,
      ),
    ).toThrow('Opened Dramatic Obligation must advance before reaching a terminal state.');
  });

  it('returns stable pending, due, overdue and resolved obligation diagnoses', () => {
    const opened = makeVersion(makePlan());
    expect(analyzePlotPlan(opened, 0).obligations[0]?.dueStatus).toBe('pending');
    expect(analyzePlotPlan(opened, 60).obligations[0]?.dueStatus).toBe('due');
    expect(analyzePlotPlan(opened, 100)).toMatchObject({
      diagnostics: [{ code: 'PLOT_OBLIGATION_OVERDUE', ownerId: id(4) }],
      obligations: [{ dueStatus: 'overdue' }],
    });
    const plan = makePlan();
    const fulfilledPlan: PlotPlanDraft = {
      ...plan,
      dramaticObligations: [
        {
          ...first(plan.dramaticObligations),
          actualPayoffSceneContractId: id(5),
          lifecycleState: 'fulfilled',
        },
      ],
    };
    expect(analyzePlotPlan(makeVersion(fulfilledPlan), 100).obligations[0]?.dueStatus).toBe(
      'resolved',
    );
  });

  it('derives the validation cursor from the latest planned scene instead of infinity', () => {
    const version = makeVersion(makePlan());
    const discourseOrdinal = currentPlotPlanDiscourseOrdinal(version);

    expect(discourseOrdinal).toBe(20);
    expect(analyzePlotPlan(version, discourseOrdinal)).toMatchObject({
      diagnostics: [],
      obligations: [{ dueStatus: 'pending' }],
    });
  });

  it('rejects Scene Treatment dialogue bound to a character outside the scene', () => {
    const plan = makePlan();
    const scene = first(plan.sceneContracts);
    expect(() =>
      validatePlotPlanDraft(
        {
          ...plan,
          sceneTreatments: [
            {
              atmosphere: '雨夜档案室。',
              dramaticAction: '主角核验线索。',
              elements: [
                {
                  addresseeCharacterIds: [id(9)],
                  kind: 'dialogue',
                  preservation: 'preserve_exact',
                  purpose: 'confront',
                  referencedStoryEventIds: [],
                  sceneTreatmentElementId: id(32),
                  speakerCharacterId: id(31),
                  subtext: '试探对方是否知情。',
                  text: '你早就知道这封信是假的。',
                },
              ],
              exitHook: '门外传来脚步。',
              heading: '内景 · 档案室 · 夜',
              participants: [
                {
                  characterId: id(31),
                  exitChange: '转为警觉。',
                  hiddenGoal: '掩饰自己的过失。',
                  tactic: '先发制人。',
                  visibleGoal: '确认信件真伪。',
                },
              ],
              sceneContractId: scene.sceneContractId,
              sceneTreatmentId: id(30),
              turn: '信件被证伪。',
            },
          ],
        },
        null,
      ),
    ).toThrow('Scene Treatment participant must be present in the Scene Contract.');
  });

  it('requires contiguous episodes and assigns each scene exactly once', () => {
    const plan = makePlan();
    expect(() =>
      validatePlotPlanDraft(
        {
          ...plan,
          episodeContracts: [{ ...first(plan.episodeContracts), episodeNumber: 2 }],
        },
        null,
      ),
    ).toThrow('Episode numbers must be contiguous within a season.');
    expect(() =>
      validatePlotPlanDraft(
        {
          ...plan,
          episodeContracts: [
            first(plan.episodeContracts),
            {
              ...first(plan.episodeContracts),
              episodeContractId: id(34),
              episodeNumber: 2,
            },
          ],
        },
        null,
      ),
    ).toThrow('A Scene Contract can belong to only one Episode Contract.');
    expect(() =>
      validatePlotPlanDraft(
        {
          ...plan,
          episodeContracts: [{ ...first(plan.episodeContracts), sceneContractIds: [] }],
        },
        null,
      ),
    ).toThrow('Every Scene Contract must belong to one Episode Contract.');
  });
});

function first<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error('Test fixture must not be empty.');
  return item;
}

function makePlan(): PlotPlanDraft {
  return {
    arcContracts: [
      {
        arcContractId: id(2),
        cost: '代价',
        criticalChoice: '选择',
        desire: '欲望',
        endState: '结束状态',
        forbiddenStoryEventIds: [],
        need: '需求',
        obstacle: '障碍',
        obligationIds: [id(4)],
        requiredStoryEventIds: [],
        startState: '开始状态',
        subject: { characterId: id(9), kind: 'character' },
        themeRelation: '主题关系',
        turningPoints: ['转折'],
      },
    ],
    beatContracts: [
      {
        action: '行动',
        beatContractId: id(3),
        goal: '目标',
        informationChange: '信息变化',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '反应',
        referencedStoryEventIds: [],
        sceneContractId: id(5),
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: '主动选择',
      aftermath: '后果',
      allowedUnresolvedObligationIds: [],
      climaxContractId: id(6),
      cost: '真实代价',
      failureRisk: '失败风险',
      finalCharacterState: '最终状态',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: id(4),
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [id(4)],
      opposingForce: '对抗力量',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: id(1),
      protagonistCharacterId: id(9),
      requiredSetupObligationIds: [id(4)],
      themeQuestion: '主题问题',
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: id(4),
        expectedPayoff: '预期兑现',
        importance: 5,
        kind: 'promise',
        lifecycleState: 'opened',
        payoffDiscourseRange: { endOrdinal: 100, startOrdinal: 50 },
        plotThreadId: id(1),
        setupSceneContractId: id(5),
        title: '义务',
      },
    ],
    episodeContracts: [
      {
        endingHook: '结尾钩子',
        episodeContractId: id(33),
        episodeNumber: 1,
        logline: '第一集梗概',
        openingHook: '开场钩子',
        sceneContractIds: [id(5)],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '第一集',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [id(2)],
        conflict: '冲突',
        endSceneContractId: id(5),
        endingRequirement: '结局要求',
        goal: '主线目标',
        kind: 'primary',
        participantCharacterIds: [id(9)],
        phase: 'setup',
        plotThreadId: id(1),
        startSceneContractId: id(5),
        title: '主线',
      },
    ],
    sceneContracts: [
      {
        advancesObligationIds: [id(4)],
        closesObligationIds: [],
        disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
        discourseRange: { endOrdinal: 20, startOrdinal: 10 },
        exitState: '离场状态',
        forbiddenStoryEventIds: [],
        goal: '场景目标',
        hook: '钩子',
        locationStoryEntityId: null,
        nextPreconditions: [],
        obstacle: '场景障碍',
        plotThreadIds: [id(1)],
        povCharacterId: id(9),
        preconditions: [],
        presentCharacterIds: [id(9)],
        productionNotes: '',
        realizationConstraints: [],
        requiredActions: ['必要行动'],
        requiredChoices: [],
        requiredStoryEventIds: [],
        sceneContractId: id(5),
        stateDeltaRequirements: [],
        title: '场景',
        turn: '转折',
        worldRange: { endOrdinal: 20, startOrdinal: 10 },
      },
    ],
    sceneTreatments: [],
    themeStatement: '主题',
  };
}

function makeVersion(plan: PlotPlanDraft): PlotPlanVersion {
  const createdAt = '2026-08-23T00:00:00.000Z';
  const metadata = { createdAt, createdBy: 'user' as const, version: 1 };
  return {
    ...plan,
    arcContracts: plan.arcContracts.map((item) => ({ ...item, ...metadata })),
    beatContracts: plan.beatContracts.map((item) => ({ ...item, ...metadata })),
    branchId: id(11),
    canonScopeId: id(12),
    climaxContract: { ...plan.climaxContract, ...metadata },
    contentHash: 'a'.repeat(64),
    createdAt,
    createdBy: 'user',
    dramaticObligations: plan.dramaticObligations.map((item) => ({ ...item, ...metadata })),
    episodeContracts: plan.episodeContracts.map((item) => ({ ...item, ...metadata })),
    ontologyReleaseId: 'core:narrative:v1',
    plotChangeSet: {
      actor: 'user',
      createdAt,
      fromPlotPlanVersionId: null,
      plotChangeSetId: id(13),
      reason: '测试',
      toPlotPlanVersionId: id(14),
    },
    plotPlanId: id(15),
    plotPlanVersionId: id(14),
    plotThreads: plan.plotThreads.map((item) => ({ ...item, ...metadata })),
    projectId: id(16),
    realityFrameId: id(17),
    reason: '测试',
    reviewStatus: 'accepted',
    sceneContracts: plan.sceneContracts.map((item) => ({ ...item, ...metadata })),
    sceneTreatments: plan.sceneTreatments.map((item) => ({ ...item, ...metadata })),
    storyBaseline: {
      canonScopeId: id(12),
      createdAt,
      factChangeSetId: null,
      mainBranchId: id(11),
      mainRealityFrameId: id(17),
      ontologyReleaseId: 'core:narrative:v1',
      parentStoryBaselineId: null,
      storyBaselineId: id(18),
      storyDesignVersionId: id(19),
      version: 1,
    },
    version: 1,
  };
}
