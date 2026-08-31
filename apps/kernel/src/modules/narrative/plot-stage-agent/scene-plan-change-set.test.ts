import type { PlotPlanVersion, StoryPlotStageProposal } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import type { NarrativeError } from '../domain/narrative';
import { applyEpisodeExpansionChangeSet } from './episode-plan-change-set';
import {
  applyScenePlanningChangeSet,
  applyValidatedScenePlanningChangeSet,
  nextScenePlanningOrdinals,
  normalizeScenePlanningProposalOrdinals,
} from './scene-plan-change-set';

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
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [
          {
            atmosphere: '盐雾从窗缝渗进旧船舱。',
            dramaticAction: '顾鸣从父亲日志的缺页中确认有人改动过证物。',
            elements: [
              {
                kind: 'action',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: id(61),
                text: '顾鸣用刀尖挑开被盐黏住的书脊。',
              },
            ],
            exitHook: '缺页背面露出另一个人的指印。',
            heading: '内景 · 旧船舱 · 夜',
            participants: [
              {
                characterId: id(6),
                exitChange: '从怀念父亲转为怀疑证物被篡改。',
                hiddenGoal: '证明父亲没有欺骗自己。',
                tactic: '从盐蚀和装订痕迹还原日志。',
                visibleGoal: '读出日志被遮住的内容。',
              },
            ],
            sceneContractId: id(10),
            sceneTreatmentId: id(60),
            turn: '缺页不是自然脱落，而是被人割走。',
          },
        ],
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
    expect(merged.sceneTreatments[0]).toMatchObject({
      heading: '内景 · 旧船舱 · 夜',
      sceneContractId: id(10),
    });
  });

  it('replaces the existing treatment for a scene when the candidate uses a new id', () => {
    const current = version();
    const existing = treatment(id(60), '内景 · 旧船舱 · 夜');
    const replacement = treatment(id(62), '内景 · 灯塔档案室 · 深夜');
    const proposal: Extract<StoryPlotStageProposal, { stageId: 'scene_planning' }> = {
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [replacement],
      },
      coverage: { nextScope: null, scope: '重写开场', status: 'complete' },
      openQuestions: [],
      rationale: '根据用户反馈重写同一场剧情。',
      stageId: 'scene_planning',
      summary: '开场剧情已重写',
    };

    const merged = applyScenePlanningChangeSet(
      {
        ...current,
        sceneTreatments: [
          { ...existing, createdAt: current.createdAt, createdBy: 'user', version: 1 },
        ],
      },
      proposal,
    );

    expect(merged.sceneTreatments).toEqual([replacement]);
  });

  it.each([
    {
      addresseeCharacterIds: [id(6)],
      expected: 'Scene Treatment speaker reference is invalid.',
      speakerCharacterId: id(99),
      subject: 'speaker',
    },
    {
      addresseeCharacterIds: [id(99)],
      expected: 'Scene Treatment addressee reference is invalid.',
      speakerCharacterId: id(6),
      subject: 'addressee',
    },
  ])('rejects a Dialogue $subject outside the scene participants before review', (fixture) => {
    const current = version();
    const proposedTreatment = treatment(id(60), '内景 · 旧船舱 · 夜');
    const proposal: ScenePlanningProposal = {
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [
          {
            ...proposedTreatment,
            elements: [
              {
                addresseeCharacterIds: fixture.addresseeCharacterIds,
                kind: 'dialogue',
                preservation: 'preserve_exact',
                purpose: 'reveal',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: id(62),
                speakerCharacterId: fixture.speakerCharacterId,
                subtext: '父亲的录音提醒顾鸣别再独自冒险。',
                text: '路上慢点，到了给爸回个电话。',
              },
            ],
          },
        ],
      },
      coverage: { nextScope: null, scope: '旧船舱场景', status: 'complete' },
      openQuestions: [],
      rationale: '验证场景人物引用。',
      stageId: 'scene_planning',
      summary: '旧船舱场景',
    };

    expect(() => applyValidatedScenePlanningChangeSet(current, proposal)).toThrowError(
      fixture.expected,
    );
  });

  it('accepts an offscreen recording represented as Action instead of Dialogue', () => {
    const current = version();
    const proposedTreatment = treatment(id(60), '内景 · 旧船舱 · 夜');
    const proposal: ScenePlanningProposal = {
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [
          {
            ...proposedTreatment,
            elements: [
              {
                kind: 'action',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: id(62),
                text: '旧收录机响起父亲录音：“路上慢点，到了给爸回个电话。”',
              },
            ],
          },
        ],
      },
      coverage: { nextScope: null, scope: '旧船舱场景', status: 'complete' },
      openQuestions: [],
      rationale: '以动作承载不在场人物的录音。',
      stageId: 'scene_planning',
      summary: '旧船舱场景',
    };

    expect(
      applyValidatedScenePlanningChangeSet(current, proposal).sceneTreatments[0],
    ).toMatchObject({
      elements: [{ kind: 'action' }],
    });
  });

  it('allocates global next ordinals for a new scene instead of trusting model values', () => {
    const current = version();
    const proposal = sceneProposal(
      sceneUpsert(current, {
        discourseStartOrdinal: 0,
        sceneContractId: id(70),
        title: '第二场',
        worldStartOrdinal: 0,
      }),
    );

    const normalized = normalizeScenePlanningProposalOrdinals(current, proposal);
    const merged = applyScenePlanningChangeSet(current, proposal);

    expect(normalized.changeSet.sceneContractUpserts[0]).toMatchObject({
      discourseStartOrdinal: 2,
      worldStartOrdinal: 2,
    });
    expect(merged.sceneContracts.find((scene) => scene.sceneContractId === id(70))).toMatchObject({
      discourseRange: { endOrdinal: 3, startOrdinal: 2 },
      worldRange: { endOrdinal: 3, startOrdinal: 2 },
    });
  });

  it('preserves complete formal ranges when updating an existing scene', () => {
    const current = version();
    const formalScene = current.sceneContracts[0];
    if (formalScene === undefined) throw new Error('Fixture scene is missing.');
    const proposal = sceneProposal(
      sceneUpsert(current, {
        discourseStartOrdinal: 999,
        title: '更新后的旧日志',
        worldStartOrdinal: 999,
      }),
    );

    const normalized = normalizeScenePlanningProposalOrdinals(current, proposal);
    const merged = applyScenePlanningChangeSet(current, proposal);

    expect(normalized.changeSet.sceneContractUpserts[0]).toMatchObject({
      discourseStartOrdinal: formalScene.discourseRange.startOrdinal,
      worldStartOrdinal: formalScene.worldRange.startOrdinal,
    });
    expect(merged.sceneContracts[0]).toMatchObject({
      discourseRange: formalScene.discourseRange,
      title: '更新后的旧日志',
      worldRange: formalScene.worldRange,
    });
  });

  it('reports exhausted ordinal axes without overflowing or falling back to zero', () => {
    const current = version();
    const worldExhausted = {
      ...current,
      sceneContracts: current.sceneContracts.map((scene) => ({
        ...scene,
        worldRange: { endOrdinal: null, startOrdinal: 2_147_483_647 },
      })),
    };

    expect(nextScenePlanningOrdinals(worldExhausted)).toEqual({
      nextDiscourseStartOrdinal: 2,
      nextWorldStartOrdinal: null,
    });
    expect(() =>
      normalizeScenePlanningProposalOrdinals(
        worldExhausted,
        sceneProposal(sceneUpsert(worldExhausted, { sceneContractId: id(70) })),
      ),
    ).toThrowError('Scene planning cannot allocate another world ordinal.');
  });

  it('uses the maximum legal ordinal once and closes its unit range with null', () => {
    const current = version();
    const almostExhausted = {
      ...current,
      sceneContracts: current.sceneContracts.map((scene) => ({
        ...scene,
        discourseRange: { endOrdinal: 2_147_483_647, startOrdinal: 2_147_483_646 },
        worldRange: { endOrdinal: 2_147_483_647, startOrdinal: 2_147_483_646 },
      })),
    };
    const merged = applyScenePlanningChangeSet(
      almostExhausted,
      sceneProposal(sceneUpsert(almostExhausted, { sceneContractId: id(70) })),
    );

    expect(merged.sceneContracts.find((scene) => scene.sceneContractId === id(70))).toMatchObject({
      discourseRange: { endOrdinal: null, startOrdinal: 2_147_483_647 },
      worldRange: { endOrdinal: null, startOrdinal: 2_147_483_647 },
    });
  });

  it('removes a scene and all of its beats from the composed draft', () => {
    const current = version();
    const proposal: Extract<StoryPlotStageProposal, { stageId: 'scene_planning' }> = {
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [id(10)],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [],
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

type ScenePlanningProposal = Extract<
  StoryPlotStageProposal,
  { readonly stageId: 'scene_planning' }
>;
type SceneContractUpsert = ScenePlanningProposal['changeSet']['sceneContractUpserts'][number];

function sceneProposal(scene: SceneContractUpsert): ScenePlanningProposal {
  return {
    changeSet: {
      beatContractUpserts: [],
      removedBeatContractIds: [],
      removedSceneContractIds: [],
      removedSceneTreatmentIds: [],
      sceneContractUpserts: [scene],
      sceneTreatmentUpserts: [],
    },
    coverage: { nextScope: '继续规划。', scope: '当前场景。', status: 'in_progress' },
    openQuestions: [],
    rationale: '测试场景序号分配。',
    stageId: 'scene_planning',
    summary: '测试场景候选。',
  };
}

function sceneUpsert(
  current: PlotPlanVersion,
  overrides: Partial<SceneContractUpsert> = {},
): SceneContractUpsert {
  const scene = current.sceneContracts[0];
  const episode = current.episodeContracts[0];
  if (scene === undefined || episode === undefined) throw new Error('Scene fixture is incomplete.');
  return {
    advancesObligationIds: scene.advancesObligationIds,
    closesObligationIds: scene.closesObligationIds,
    discourseStartOrdinal: scene.discourseRange.startOrdinal,
    episodeContractId: episode.episodeContractId,
    exitState: scene.exitState,
    goal: scene.goal,
    hook: scene.hook,
    locationStoryEntityId: scene.locationStoryEntityId,
    obstacle: scene.obstacle,
    plotThreadIds: scene.plotThreadIds,
    povCharacterId: scene.povCharacterId,
    presentCharacterIds: scene.presentCharacterIds,
    requiredActions: scene.requiredActions,
    sceneContractId: scene.sceneContractId,
    title: scene.title,
    turn: scene.turn,
    worldStartOrdinal: scene.worldRange.startOrdinal,
    ...overrides,
  };
}

describe('applyEpisodeExpansionChangeSet', () => {
  it('appends exactly the next bounded batch without changing existing plot content', () => {
    const current = version();
    const proposal = episodeExpansionProposal(8);

    const merged = applyEpisodeExpansionChangeSet(current, proposal, 90);

    expect(merged.episodeContracts).toHaveLength(5);
    expect(merged.episodeContracts.slice(1).map((episode) => episode.episodeNumber)).toEqual([
      2, 3, 4, 5,
    ]);
    expect(merged.episodeContracts[0]).toMatchObject({
      episodeContractId: current.episodeContracts[0]?.episodeContractId,
      sceneContractIds: [id(10)],
    });
    expect(merged.sceneContracts).toHaveLength(current.sceneContracts.length);
    expect(merged.beatContracts).toHaveLength(current.beatContracts.length);
    expect(merged.plotThreads[0]?.goal).toBe(current.plotThreads[0]?.goal);
  });

  it('rejects gaps, existing identities and Scene ownership in an expansion batch', () => {
    const current = version();
    const base = episodeExpansionProposal(2);
    const first = base.changeSet.episodeContractUpserts[0];
    if (first === undefined) throw new Error('Fixture Episode is missing.');

    for (const invalidEpisode of [
      { ...first, episodeNumber: 3 },
      { ...first, episodeContractId: current.episodeContracts[0]?.episodeContractId ?? '' },
      { ...first, sceneContractIds: [id(10)] },
    ]) {
      expect(() =>
        applyEpisodeExpansionChangeSet(
          current,
          {
            ...base,
            changeSet: { ...base.changeSet, episodeContractUpserts: [invalidEpisode] },
          },
          90,
        ),
      ).toThrowError(
        expect.objectContaining<Partial<NarrativeError>>({ code: 'VALIDATION_ERROR' }),
      );
    }
  });

  it('validates additions against Delivery duration without rewriting historical Episodes', () => {
    const current = version();
    const historical = {
      ...current,
      episodeContracts: current.episodeContracts.map((episode) => ({
        ...episode,
        targetDurationSeconds: 60,
      })),
    };
    const proposal = episodeExpansionProposal(2);

    const merged = applyEpisodeExpansionChangeSet(historical, proposal, 90);

    expect(merged.episodeContracts.map((episode) => episode.targetDurationSeconds)).toEqual([
      60, 90,
    ]);
  });

  it('rejects additions that do not match the Delivery episode duration', () => {
    const current = version();
    const base = episodeExpansionProposal(2);
    const first = base.changeSet.episodeContractUpserts[0];
    if (first === undefined) throw new Error('Fixture Episode is missing.');

    expect(() =>
      applyEpisodeExpansionChangeSet(
        current,
        {
          ...base,
          changeSet: {
            ...base.changeSet,
            episodeContractUpserts: [{ ...first, targetDurationSeconds: 60 }],
          },
        },
        90,
      ),
    ).toThrowError('Episode expansion must match the project delivery episode duration.');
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
    episodeContracts: [
      {
        ...versioned,
        endingHook: '日志缺页指向旧案。',
        episodeContractId: id(55),
        episodeNumber: 1,
        logline: '顾鸣从父亲日志开始调查旧案。',
        openingHook: '盐蚀日志出现人为割页痕迹。',
        sceneContractIds: [id(10)],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '日志缺页',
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
    sceneTreatments: [],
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

function episodeExpansionProposal(
  targetEpisodeCount: number,
): Extract<StoryPlotStageProposal, { proposalKind: 'episode_expansion' }> {
  const count = Math.min(4, targetEpisodeCount - 1);
  const episodeContractUpserts = Array.from({ length: count }, (_, index) => ({
    endingHook: `第 ${index + 2} 集结尾推动下一集。`,
    episodeContractId: id(70 + index),
    episodeNumber: index + 2,
    logline: `顾鸣在第 ${index + 2} 集继续追查旧案。`,
    openingHook: `第 ${index + 2} 集以新证据开场。`,
    sceneContractIds: [],
    seasonNumber: 1,
    targetDurationSeconds: 90,
    title: `旧案 ${index + 2}`,
  }));
  const throughEpisodeNumber = 1 + count;
  const complete = throughEpisodeNumber === targetEpisodeCount;
  return {
    changeSet: { episodeContractUpserts, targetEpisodeCount },
    coverage: {
      fromEpisodeNumber: 2,
      nextEpisodeNumber: complete ? null : throughEpisodeNumber + 1,
      status: complete ? 'complete' : 'in_progress',
      throughEpisodeNumber,
    },
    openQuestions: [],
    proposalKind: 'episode_expansion',
    rationale: '按连续的小批次补充分集骨架。',
    stageId: 'plot_structure',
    summary: '补充分集骨架',
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}

function treatment(sceneTreatmentId: string, heading: string) {
  return {
    atmosphere: '盐雾从窗缝渗进旧船舱。',
    dramaticAction: '顾鸣从父亲日志的缺页中确认有人改动过证物。',
    elements: [
      {
        kind: 'action' as const,
        referencedStoryEventIds: [],
        sceneTreatmentElementId: id(61),
        text: '顾鸣用刀尖挑开被盐黏住的书脊。',
      },
    ],
    exitHook: '缺页背面露出另一个人的指印。',
    heading,
    participants: [
      {
        characterId: id(6),
        exitChange: '从怀念父亲转为怀疑证物被篡改。',
        hiddenGoal: '证明父亲没有欺骗自己。',
        tactic: '从盐蚀和装订痕迹还原日志。',
        visibleGoal: '读出日志被遮住的内容。',
      },
    ],
    sceneContractId: id(10),
    sceneTreatmentId,
    turn: '缺页不是自然脱落，而是被人割走。',
  };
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
