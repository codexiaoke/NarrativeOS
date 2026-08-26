import type { PlotPlanVersion, StoryPlotStageProposal } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import type { NarrativeError } from '../domain/narrative';
import { applyScenePlanningChangeSet } from './scene-plan-change-set';

describe('applyScenePlanningChangeSet', () => {
  it('merges bounded scene and beat upserts without changing locked structure', () => {
    const current = version();
    const firstBeat = current.beatContracts[0];
    if (firstBeat === undefined) throw new Error('Fixture beat is missing.');
    const beatDraft = stripVersionMetadata(firstBeat);
    const proposal: Extract<StoryPlotStageProposal, { stageId: 'scene_planning' }> = {
      changeSet: {
        beatContractUpserts: [
          {
            action: '顾鸣拆开被盐蚀封死的航海日志。',
            beatContractId: beatDraft.beatContractId,
            goal: beatDraft.goal,
            informationChange: beatDraft.informationChange,
            order: beatDraft.order,
            reaction: beatDraft.reaction,
            sceneContractId: beatDraft.sceneContractId,
          },
        ],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        sceneContractUpserts: [],
      },
      coverage: { nextScope: null, scope: '开场场景', status: 'complete' },
      openQuestions: [],
      rationale: '细化关键行动。',
      stageId: 'scene_planning',
      summary: '日志开场细化',
    };

    const merged = applyScenePlanningChangeSet(current, proposal);

    expect(merged.beatContracts[0]?.action).toBe('顾鸣拆开被盐蚀封死的航海日志。');
    expect(merged.plotThreads[0]).toMatchObject({ goal: current.plotThreads[0]?.goal });
    expect(merged.plotThreads[0]).not.toHaveProperty('createdAt');
  });

  it('removes a scene and all of its beats from the composed draft', () => {
    const current = version();
    const proposal: Extract<StoryPlotStageProposal, { stageId: 'scene_planning' }> = {
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [id(10)],
        sceneContractUpserts: [],
      },
      coverage: { nextScope: '补充新开场。', scope: '撤回旧开场。', status: 'in_progress' },
      openQuestions: [],
      rationale: '旧开场方向已放弃。',
      stageId: 'scene_planning',
      summary: '撤回旧开场',
    };

    expect(() => applyScenePlanningChangeSet(current, proposal)).toThrowError(
      expect.objectContaining<Partial<NarrativeError>>({ code: 'VALIDATION_ERROR' }),
    );
  });
});

function version(): PlotPlanVersion {
  const at = '2026-08-26T00:00:00.000Z';
  const versioned = { createdAt: at, createdBy: 'user' as const, version: 1 };
  return {
    arcContracts: [],
    beatContracts: [
      {
        ...versioned,
        action: '顾鸣翻开日志。',
        beatContractId: id(11),
        goal: '确认父亲留下的信息。',
        informationChange: '日志存在被撕走的一页。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '顾鸣决定继续查证。',
        referencedStoryEventIds: [],
        sceneContractId: id(10),
        stateDeltaRequirements: [],
      },
    ],
    branchId: id(2),
    canonScopeId: id(3),
    climaxContract: {
      ...versioned,
      activeChoice: '公开证词。',
      aftermath: '档案得到修正。',
      allowedUnresolvedObligationIds: [],
      climaxContractId: id(20),
      cost: '承担旧案压力。',
      failureRisk: '真相再次沉没。',
      finalCharacterState: '愿意共同作证。',
      irreversibleStateDeltaRequirements: [{ assertionId: id(30), kind: 'assertion_required' }],
      mustResolveObligationIds: [id(8)],
      opposingForce: '集体沉默。',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: id(7),
      protagonistCharacterId: id(6),
      requiredSetupObligationIds: [id(8)],
      themeQuestion: '沉默是否等同遗忘？',
    },
    contentHash: 'a'.repeat(64),
    createdAt: at,
    createdBy: 'user',
    dramaticObligations: [
      {
        ...versioned,
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: id(8),
        expectedPayoff: '揭开日志真相。',
        importance: 5,
        kind: 'question',
        lifecycleState: 'opened',
        payoffDiscourseRange: { endOrdinal: null, startOrdinal: 1 },
        plotThreadId: id(7),
        setupSceneContractId: id(10),
        title: '父亲留下了什么',
      },
    ],
    ontologyReleaseId: 'core:narrative:v1',
    plotChangeSet: {
      actor: 'user',
      createdAt: at,
      fromPlotPlanVersionId: null,
      plotChangeSetId: id(40),
      reason: '测试。',
      toPlotPlanVersionId: id(41),
    },
    plotPlanId: id(42),
    plotPlanVersionId: id(41),
    plotThreads: [
      {
        ...versioned,
        arcContractIds: [],
        conflict: '旧案被集体沉默掩盖。',
        endSceneContractId: id(10),
        endingRequirement: '留下共同证词。',
        goal: '查明父亲旧案。',
        kind: 'primary',
        participantCharacterIds: [id(6)],
        phase: 'setup',
        plotThreadId: id(7),
        startSceneContractId: id(10),
        title: '雾灯旧案',
      },
    ],
    projectId: id(1),
    realityFrameId: id(4),
    reason: '测试。',
    reviewStatus: 'accepted',
    sceneContracts: [
      {
        ...versioned,
        advancesObligationIds: [id(8)],
        closesObligationIds: [],
        disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        exitState: '顾鸣决定调查。',
        forbiddenStoryEventIds: [],
        goal: '读取父亲日志。',
        hook: '日志缺页。',
        locationStoryEntityId: null,
        nextPreconditions: [],
        obstacle: '日志被盐蚀。',
        plotThreadIds: [id(7)],
        povCharacterId: id(6),
        preconditions: [],
        presentCharacterIds: [id(6)],
        productionNotes: '',
        realizationConstraints: [],
        requiredActions: ['翻开日志。'],
        requiredChoices: [],
        requiredStoryEventIds: [],
        sceneContractId: id(10),
        stateDeltaRequirements: [],
        title: '旧日志',
        turn: '发现缺页。',
        worldRange: { endOrdinal: 2, startOrdinal: 1 },
      },
    ],
    storyBaseline: {
      canonScopeId: id(3),
      createdAt: at,
      factChangeSetId: null,
      mainBranchId: id(2),
      mainRealityFrameId: id(4),
      ontologyReleaseId: 'core:narrative:v1',
      parentStoryBaselineId: null,
      storyBaselineId: id(5),
      storyDesignVersionId: id(50),
      version: 1,
    },
    themeStatement: '沉默需要共同证词打破。',
    version: 1,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}

function stripVersionMetadata<
  T extends {
    readonly createdAt: string;
    readonly createdBy: 'user';
    readonly version: number;
  },
>(value: T): Omit<T, 'createdAt' | 'createdBy' | 'version'> {
  const content: { -readonly [Key in keyof T]?: T[Key] } = { ...value };
  delete content.createdAt;
  delete content.createdBy;
  delete content.version;
  return content as Omit<T, 'createdAt' | 'createdBy' | 'version'>;
}
