// @vitest-environment jsdom

import type {
  ClassificationDimensionId,
  ClassificationTermDefinition,
  CreativeBriefAgentWorkspace,
  CreativeClassificationSnapshot,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryDevelopmentWorkflow,
  StoryWorkflowStageId,
  StoryAssertion,
  StoryEntityVersion,
  StoryEventVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StoryWorkspaceSection } from '../../app-routes';
import { StoryWorkspace } from './story-workspace';

const projectId = id(1);
const characterId = id(2);
const locationId = id(3);
const eventId = id(4);
const createdAt = '2026-08-24T09:00:00.000Z';
const storyCore = {
  centralConflict: {
    dilemma: '追索真相会失去归航的最后机会。',
    opposition: '风暴、失忆与隐瞒真相的旧船员共同阻止主角。',
  },
  dramaticQuestion: '知道真相是否值得失去回家的机会？',
  emotionalPromise: {
    audienceExperience: '悬疑追索与归属感拉扯。',
    endingDirection: '主角接受真相带来的代价后重新定义归航。',
  },
  premise: '失忆航海家在风暴抵达前追索一段会改变自身身份的航海真相。',
  protagonistDrive: {
    externalGoal: '在风暴前找到航海日志并还原失踪记忆。',
    innerNeed: '接受身份不由过去单独决定。',
    role: '失忆的年轻航海家。',
  },
  stakes: {
    personal: '永远失去真实身份。',
    relational: '失去仍在等待他的同伴。',
    wider: '船队会重复二十年前的灾难。',
  },
  storyEngine: {
    escalationPattern: '每条线索都带来新的身份冲突并缩短避险时间。',
    recurringMechanism: '主角在调查线索与应对风暴危机之间持续取舍。',
  },
  thematicArgument: {
    counterPosition: '人只能忠于既定过去。',
    position: '面对真相后作出的选择比过去更能定义一个人。',
    transformation: '主角从执着恢复旧身份转向主动选择未来。',
  },
} as const;

const overview: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: id(5),
    createdAt,
    mainBranchId: id(6),
    mainRealityFrameId: id(7),
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: id(8),
    storyDesignVersionId: id(9),
    version: 3,
  },
  currentStoryDesign: {
    createdAt,
    createdBy: 'user',
    logline: '失忆的航海家必须在风暴抵达前找到被隐藏的真相。',
    storyCore,
    themeDirection: null,
    storyDesignVersionId: id(9),
    title: '逆风之海',
    version: 2,
  },
  initializedAt: createdAt,
  mode: 'original',
  narrativeProjectId: id(10),
  projectId,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: { canonScopeId: id(5), kind: 'target', label: '目标正典' },
};

const entities: readonly StoryEntityVersion[] = [
  {
    aliases: [],
    canonScopeId: id(5),
    createdAt,
    createdBy: 'user',
    description: '正在寻找失踪记忆的航海家。',
    displayName: '林舟',
    entityTypeId: 'nos.core.character',
    narrativeProfile: {
      appearance: {
        everydayStyle: '深色防水外套与旧工装裤。',
        hairAndMakeup: '短发带盐霜，眼下有长期值夜的疲惫。',
        identityMarkers: ['旧铜哨'],
        stablePhysicalTraits: ['左眉浅疤'],
        states: [],
      },
      arcDirection: '从独自追查转向信任同伴。',
      centralConflict: '寻找记忆会伤害同行者。',
      externalGoal: '找回失踪记忆。',
      internalNeed: '接受他人的帮助。',
      personalityTraits: ['克制', '固执'],
      profileKind: 'character',
      secrets: ['隐瞒铜哨来源。'],
      speechStyle: '短句，很少直接表达情绪。',
      storyFunction: '推动灯塔真相调查。',
    },
    storyEntityId: characterId,
    storyEntityVersionId: id(11),
    version: 1,
  },
  {
    aliases: [],
    canonScopeId: id(5),
    createdAt,
    createdBy: 'user',
    description: '风暴中的最后一座灯塔。',
    displayName: '北岸灯塔',
    entityTypeId: 'nos.core.location',
    narrativeProfile: null,
    storyEntityId: locationId,
    storyEntityVersionId: id(12),
    version: 1,
  },
];

const events: readonly StoryEventVersion[] = [
  {
    action: null,
    branchId: id(6),
    causalPredecessorEventIds: [],
    canonScopeId: id(5),
    createdAt,
    createdBy: 'user',
    discourseRange: { endOrdinal: 9, startOrdinal: 8 },
    eventType: 'discovery',
    evidence: [{ evidenceId: id(13), kind: 'author_decision', note: '用户确认。' }],
    locationEntityId: locationId,
    objective: null,
    outcome: null,
    participants: [{ role: 'actor', storyEntityId: characterId }],
    realityFrameId: id(7),
    reviewStatus: 'accepted',
    storyEventId: eventId,
    storyEventVersionId: id(14),
    stateDeltas: [],
    title: '林舟在灯塔找到旧航海日志',
    trigger: null,
    turn: null,
    version: 1,
    worldRange: { endOrdinal: 5, startOrdinal: 4 },
  },
];

const relation: StoryAssertion = {
  assertionId: id(15),
  assertionKind: 'author_decision',
  branchId: id(6),
  canonScopeId: id(5),
  confidence: 1,
  createdAt,
  createdBy: 'user',
  discourseRange: null,
  endedAtWorldOrdinal: null,
  evidence: [{ evidenceId: id(16), kind: 'author_decision', note: '用户确认。' }],
  object: { kind: 'entity', storyEntityId: locationId },
  ontologyReleaseId: 'core:narrative:v1',
  predicateDefinitionId: 'nos.rel.located_at',
  predicateKind: 'relation',
  realityFrameId: id(7),
  reviewStatus: 'accepted',
  subject: { kind: 'entity', storyEntityId: characterId },
  supersedesAssertionId: null,
  worldRange: { endOrdinal: null, startOrdinal: 0 },
};

const worldState: WorldStateSnapshot = {
  assertions: [relation],
  baseline: {
    canonScopeId: id(5),
    createdAt,
    factChangeSetId: id(17),
    mainBranchId: id(6),
    mainRealityFrameId: id(7),
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: id(18),
    storyBaselineId: id(8),
    storyDesignVersionId: id(9),
    version: 3,
  },
  conflicts: [],
  cursor: {
    branchId: id(6),
    canonScopeId: id(5),
    projectId,
    realityFrameId: id(7),
    reviewScope: 'accepted',
    storyBaselineId: id(8),
    worldOrdinal: 0,
  },
  entities: [...entities],
  events: [...events],
  inverseRelations: [],
};

const emptyPlotPlan: PlotPlanSnapshot = {
  currentVersion: null,
  projectId,
  state: 'not_initialized',
};

const ontology: NarrativeOntologySnapshot = {
  binding: {
    boundAt: createdAt,
    boundBy: 'system',
    narrativeProjectId: overview.narrativeProjectId,
    ontologyBindingVersionId: id(51),
    ontologyReleaseId: 'core:narrative:v1',
    projectId,
    reason: 'Initial Narrative ontology binding.',
    version: 1,
  },
  projectId,
  release: {
    contentHash: 'c'.repeat(64),
    fields: [],
    ontologyReleaseId: 'core:narrative:v1',
    packageId: 'core:narrative',
    publishedAt: createdAt,
    relations: [],
    schemaVersion: 1,
    status: 'published',
    types: [],
    version: 1,
  },
  state: 'ready',
};

const classificationTerms: readonly ClassificationTermDefinition[] = [
  classificationTerm(
    'nos.delivery.form.dynamic_comic',
    'delivery.content_form',
    '动态漫画',
    'workspace-project',
  ),
  classificationTerm('nos.narrative.era.unspecified', 'narrative.story_era', '未确定'),
  classificationTerm('nos.narrative.era.contemporary', 'narrative.story_era', '当代'),
  classificationTerm('nos.narrative.world.unspecified', 'narrative.world_mode', '未确定'),
  classificationTerm('nos.narrative.world.real_world', 'narrative.world_mode', '现实世界'),
  classificationTerm('nos.narrative.genre.suspense', 'narrative.genre', '悬疑'),
  classificationTerm('nos.narrative.genre.romance', 'narrative.genre', '爱情'),
  classificationTerm('nos.narrative.setting.urban', 'narrative.setting', '都市'),
  classificationTerm('nos.narrative.tone.restrained', 'narrative.tone', '克制'),
];

const classification: CreativeClassificationSnapshot = {
  composedAt: createdAt,
  delivery: {
    aspectRatio: '9:16',
    contentFormTermId: 'nos.delivery.form.dynamic_comic',
    createdAt,
    createdBy: 'user',
    deliveryClassificationVersionId: id(52),
    language: 'zh-CN',
    primaryPlatform: 'douyin',
    privacy: 'local-only',
    projectId,
    provenance: 'user-confirmed',
    quality: 'standard',
    reason: 'Initial project delivery classification.',
    reviewStatus: 'accepted',
    rights: 'original',
    structure: {
      kind: 'series',
      targetEpisodeCount: 24,
      targetEpisodeDurationSeconds: 90,
    },
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
  narrative: {
    scopes: [
      {
        canonScope: overview.targetCanon,
        currentClassification: {
          canonKind: 'target',
          canonScopeId: overview.targetCanon.canonScopeId,
          changeSet: {
            canonScopeId: overview.targetCanon.canonScopeId,
            changeItems: [
              {
                dimensionId: 'narrative.story_era',
                newTermIds: ['nos.narrative.era.contemporary'],
                oldTermIds: [],
              },
            ],
            changeSetId: id(53),
            createdAt,
            newClassificationVersionId: id(54),
            oldClassificationVersionId: null,
            reason: '确认目标故事分类。',
          },
          createdAt,
          createdBy: 'user',
          impactAssessment: {
            changeSetId: id(53),
            createdAt,
            impactAssessmentId: id(55),
            items: [
              {
                area: 'story-baseline',
                reason: '首次分类需要复核故事基线。',
                requiresReview: true,
                severity: 'review',
              },
            ],
          },
          narrativeClassificationVersionId: id(54),
          narrativeProjectId: overview.narrativeProjectId,
          provenance: 'user-confirmed',
          reason: '确认目标故事分类。',
          reviewStatus: 'accepted',
          selection: {
            primaryGenreTermId: 'nos.narrative.genre.suspense',
            secondaryGenreTermIds: [],
            settingTermIds: ['nos.narrative.setting.urban'],
            storyEraTermId: 'nos.narrative.era.contemporary',
            toneTermIds: ['nos.narrative.tone.restrained'],
            worldModeTermId: 'nos.narrative.world.real_world',
          },
          version: 1,
          vocabularyReleaseId: 'nos.core.creative:v1',
        },
      },
    ],
    state: 'ready',
  },
  projectId,
  schemaVersion: 1,
  snapshotHash: 'b'.repeat(64),
  visual: { state: 'not_configured' },
  vocabularyRelease: {
    contentHash: 'a'.repeat(64),
    packageId: 'nos.core.creative',
    publishedAt: createdAt,
    schemaVersion: 1,
    status: 'published',
    terms: [...classificationTerms],
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
};

function storyWorkflow(
  initialized: boolean,
  activeStageId: StoryWorkflowStageId = initialized ? 'story_core' : 'creative_brief',
): StoryDevelopmentWorkflow {
  const definitions = [
    ['creative_brief', '创作设定', '确认创作模式、目标正典与本体基线。'],
    ['story_core', '故事核心', '明确标题、核心命题与一句话故事。'],
    ['world_building', '人物与世界', '建立角色、地点和世界规则。'],
    ['storyline', '故事线', '组织正式故事事件。'],
    ['plot_structure', '剧情结构', '锁定主副线和人物弧。'],
    ['scene_planning', '场景规划', '建立场景与节拍契约。'],
    ['validation', '验证锁定', '检查事实、因果和覆盖。'],
    ['script_handoff', '剧本交接', '冻结输入并交给剧本。'],
  ] as const;
  return {
    activeStageId,
    definitionReleaseId: 'nos.workflow.story-development:v1',
    progress: { completed: initialized ? 1 : 0, stale: 0, total: 8 },
    projectId,
    stages: definitions.map(([stageId, label, description], index) => ({
      completion:
        initialized && index === 0
          ? {
              completedAt: createdAt,
              completedBy: 'user',
              completionId: id(40),
              output: { fingerprint: 'a'.repeat(64), metrics: {}, refs: [] },
              reason: '确认',
              stageId,
              workflowVersion: 1,
            }
          : null,
      description,
      isActive: stageId === activeStageId,
      label,
      readiness: !initialized
        ? index === 0
          ? 'blocked'
          : 'blocked'
        : index === 0
          ? 'complete'
          : index === 1
            ? 'ready'
            : 'blocked',
      requirements: [],
      stageId,
      staleReason: null,
    })),
    status: 'active',
    updatedAt: initialized ? createdAt : null,
    version: initialized ? 1 : 0,
    workflowRunId: initialized ? id(41) : null,
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('StoryWorkspace', () => {
  it('renders the real story projection and switches between stages and graph views', async () => {
    const bridge = installBridge(overview);
    renderStoryWorkspace('overview', false);

    expect(
      await screen.findByText('逆风之海', { selector: '#story-workspace-title' }),
    ).toBeTruthy();
    expect(screen.getByText(overview.currentStoryDesign.logline)).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: '故事创作阶段' })).toBeNull();
    expect(screen.getByRole('navigation', { name: '故事内容' })).toBeTruthy();
    expect(screen.getAllByText('故事总览').length).toBeGreaterThan(0);
    expect(screen.queryByRole('complementary', { name: '故事创作辅助' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 创作伙伴' }));
    expect(screen.getByLabelText('给故事核心 AI 发送消息')).toBeTruthy();
    const assistant = screen.getByRole('complementary', { name: '故事创作辅助' });
    expect(within(assistant).queryByText('AI 助手')).toBeNull();
    expect(within(assistant).queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('button', { name: '故事诊断' })).toBeNull();
    expect(screen.queryByRole('button', { name: '历史版本' })).toBeNull();

    const directory = screen.getByRole('complementary', { name: '故事内容目录' });
    fireEvent.click(within(directory).getByRole('button', { name: /^人物/u }));
    await waitFor(() => expect(screen.getAllByText('林舟').length).toBeGreaterThan(0));
    expect(bridge.activateStoryWorkflowStage).not.toHaveBeenCalled();
    expect(bridge.completeStoryWorkflowStage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('tab', { name: '图谱' }));
    expect(screen.getByRole('region', { name: '故事知识图谱' })).toBeTruthy();
    expect(screen.getAllByText('北岸灯塔').length).toBeGreaterThan(0);
    expect(
      screen.getByText((_, element) =>
        element?.tagName === 'SPAN' ? element.textContent === '林舟 位于 北岸灯塔' : false,
      ),
    ).toBeTruthy();
    expect(bridge.getWorldState).toHaveBeenCalledWith({
      branchId: overview.currentStoryBaseline.mainBranchId,
      canonScopeId: overview.currentStoryBaseline.canonScopeId,
      entityIds: [],
      projectId,
      realityFrameId: overview.currentStoryBaseline.mainRealityFrameId,
      reviewScope: 'accepted',
      storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
      worldOrdinal: 2_147_483_647,
    });
  });

  it('uses a structured creative setting workbench and reviews AI candidates in the canvas', async () => {
    const bridge = installBridge(overview);
    const completedWorkflow = storyWorkflow(true, 'creative_brief');
    bridge.getStoryWorkflow.mockResolvedValue({
      ...completedWorkflow,
      progress: { completed: 8, stale: 0, total: 8 },
    });
    const candidateWorkspaceBase: CreativeBriefAgentWorkspace = {
      activeRun: {
        agentPresetVersionId: 'nos.agent.brief-analyst:v1',
        attemptCount: 1,
        baseClassificationVersionId: id(54),
        completedAt: createdAt,
        contextSnapshotId: id(56),
        createdAt,
        errorCode: null,
        modelId: 'qwen2.5:14b',
        promptTemplateVersionId: 'nos.prompt.brief-analyst:v1',
        providerId: 'loopback_openai',
        runId: id(57),
        status: 'reviewable',
        targetCanonScopeId: overview.targetCanon.canonScopeId,
      },
      reviewReadiness: { state: 'actionable' },
      candidateHistory: [],
      decisions: [],
      latestCandidate: {
        baseClassificationVersionId: id(54),
        candidateId: id(58),
        content: {
          briefAnalysis: {
            audienceDescription: '喜欢克制悬疑与人物关系的成年观众',
            avoid: ['把冲突简化成反派阴谋'],
            creativePriorities: ['人物选择', '悬疑可信度'],
            desiredExperience: '让观众在熟悉都市中逐步感到身份和记忆都不可靠。',
            mustKeep: ['当代都市', '主角主动追查真相'],
            productionConstraints: ['核心地点控制在三个以内'],
            researchQuestions: [
              {
                purpose: '让主角的调查路径具备现实可信度。',
                question: '都市公共监控资料通常如何申请调阅？',
              },
            ],
          },
          creativeSetting: {
            backgroundAndWorld: {
              governingRules: ['所有身份变更都会在公共记录中留下版本痕迹。'],
              timeAndPlace: '当代沿海都市，故事集中在旧城区与市政档案馆。',
              worldPremise: '熟悉的现实城市里，个人记忆与公共身份记录开始出现无法解释的偏差。',
            },
            creativeExpression: {
              pacing: '克制铺陈异常，再让调查与人物关系同步加速。',
              pointOfView: '紧贴主角的限制视角，让观众与主角一起验证线索。',
              toneAndStyle: '写实、克制、持续不安，避免夸张反派阴谋。',
            },
            logline:
              '一名市政档案员发现自己的身份记录正在被逐步改写，必须在所有人忘记他之前找到最初的版本。',
            storyEngine: {
              centralConflict: '主角越接近身份记录被修改的真相，身边的人就越无法认出他。',
              direction: '从个人档案异常追到一套影响整座城市的身份修订机制。',
              protagonistFocus: '熟悉版本追踪、却逐渐失去社会身份的市政档案员。',
              stakes: '失败会让主角从公共记录和亲密关系中同时消失。',
            },
            storyOverview:
              '主角在例行校验中发现自己的出生记录出现第二个版本，随后工作、住所和关系证明开始依次失效。',
            thematicDesign: {
              centralTheme: '身份由个人记忆、公共记录和他人的承认共同构成。',
              dramaticQuestion: '当所有证明都不再承认你，你还能用什么确认自己是谁。',
              emotionalExperience: '让观众在熟悉都市中逐步感到身份和记忆都不可靠。',
            },
            workingTitle: '失名档案',
          },
          decisionProposals: [
            {
              allowCustom: true,
              context: '时代稳定性会影响身份记录系统的规则、调查路径和视觉连续性。',
              options: [
                {
                  description: '全片保持当代沿海都市，不引入跨时代段落。',
                  impact: '调查机制更写实，制作范围更集中。',
                  label: '始终保持当代',
                  optionId: 'contemporary_only',
                },
                {
                  description: '用二十年前的短段落揭示身份记录第一次被修改。',
                  impact: '真相层次更丰富，但会增加时代考据和场景成本。',
                  label: '加入历史段落',
                  optionId: 'historical_flashback',
                },
              ],
              question: '主角是否始终处于当代都市？',
              recommendationReason: '当前故事的压迫感来自熟悉现实被改写，保持当代更聚焦。',
              recommendedOptionId: 'contemporary_only',
            },
          ],
          openQuestions: [],
          rationale: '强化都市悬疑方向，同时保留用户确认权。',
          selection: {
            primaryGenreTermId: 'nos.narrative.genre.romance',
            secondaryGenreTermIds: ['nos.narrative.genre.suspense'],
            settingTermIds: ['nos.narrative.setting.urban'],
            storyEraTermId: 'nos.narrative.era.contemporary',
            toneTermIds: ['nos.narrative.tone.restrained'],
            worldModeTermId: 'nos.narrative.world.real_world',
          },
          summary: '都市爱情悬疑候选',
        },
        createdAt,
        runId: id(57),
        status: 'pending',
        targetCanonScopeId: overview.targetCanon.canonScopeId,
      },
      messages: [
        {
          candidateId: null,
          content: '我想写一个都市悬疑故事。',
          createdAt,
          messageId: id(59),
          role: 'user',
          runId: id(57),
        },
        {
          candidateId: id(58),
          content: '这个方向适合都市爱情悬疑。我还想确认主角是否始终处于当代都市。',
          createdAt,
          messageId: id(60),
          role: 'assistant',
          runId: id(57),
        },
      ],
      researchDossier: null,
    };
    const candidate = candidateWorkspaceBase.latestCandidate;
    if (candidate === null) throw new Error('Candidate fixture is required.');
    const candidateWorkspace: CreativeBriefAgentWorkspace = {
      ...candidateWorkspaceBase,
      candidateHistory: [
        {
          candidate,
          instruction: '我想写一个都市悬疑故事。',
          revision: 1,
        },
      ],
      decisions: [
        {
          allowCustom: true,
          context: '时代稳定性会影响身份记录系统的规则、调查路径和视觉连续性。',
          decisionId: `decision:${'a'.repeat(64)}`,
          introducedCandidateId: candidate.candidateId,
          introducedRevision: 1,
          kind: 'choice',
          options: candidate.content.decisionProposals?.[0]?.options ?? [],
          question: '主角是否始终处于当代都市？',
          recommendationReason: '当前故事的压迫感来自熟悉现实被改写，保持当代更聚焦。',
          recommendedOptionId: 'contemporary_only',
          resolution: null,
          resolvedCandidateId: null,
          resolvedRevision: null,
          status: 'pending',
        },
      ],
      researchDossier: {
        candidateId: candidate.candidateId,
        completedTaskCount: 1,
        createdAt,
        dossierId: id(63),
        providerId: 'bing_web',
        status: 'succeeded',
        tasks: [
          {
            attemptCount: 1,
            completedAt: createdAt,
            createdAt,
            errorCode: null,
            purpose: '让主角的调查路径具备现实可信度。',
            question: '都市公共监控资料通常如何申请调阅？',
            sources: [
              {
                contentHash: 'b'.repeat(64),
                excerpt: '公共监控资料的调阅通常受到权限、程序和用途限制。',
                language: 'zh',
                providerId: 'bing_web',
                retrievedAt: createdAt,
                sourceId: id(65),
                title: '闭路电视',
                url: 'https://baike.baidu.com/item/CCTV',
              },
            ],
            status: 'succeeded',
            taskId: id(64),
          },
        ],
        totalTaskCount: 1,
      },
    };
    bridge.getCreativeBriefAgentWorkspace.mockResolvedValue(candidateWorkspace);
    const rejectedWorkspace = {
      ...candidateWorkspace,
      latestCandidate: { ...candidateWorkspace.latestCandidate, status: 'rejected' as const },
    };
    bridge.rejectCreativeBriefAgentCandidate.mockResolvedValue(rejectedWorkspace);
    bridge.startCreativeBriefAgentRun.mockResolvedValueOnce(candidateWorkspace).mockResolvedValue({
      ...rejectedWorkspace,
      activeRun: {
        ...candidateWorkspace.activeRun,
        completedAt: null,
        runId: id(61),
        status: 'prepared' as const,
      },
      messages: [
        ...candidateWorkspace.messages,
        {
          candidateId: null,
          content: '主角始终在当代都市。',
          createdAt,
          messageId: id(62),
          role: 'user' as const,
          runId: id(61),
        },
      ],
    });
    renderStoryWorkspace('setting');

    expect(await screen.findByText(/身份和记忆都不可靠/u)).toBeTruthy();
    expect(screen.getByText('整体结构已建立 · 继续确认草稿')).toBeTruthy();
    expect(screen.queryByText(/8\/8/u)).toBeNull();
    expect(screen.getAllByText('失名档案')).toHaveLength(2);
    expect(screen.getAllByText('我想写一个都市悬疑故事。')).toHaveLength(1);
    expect(screen.getByText('喜欢克制悬疑与人物关系的成年观众')).toBeTruthy();
    const outline = screen.getByRole('complementary', { name: '故事内容目录' });
    expect(within(outline).queryByLabelText('当前阶段门禁')).toBeNull();
    for (const chapter of ['故事总览', '作品设定', '故事核心', '人物', '世界', '版本历史']) {
      expect(within(outline).getByText(chapter)).toBeTruthy();
    }
    expect(screen.queryByRole('tablist', { name: '故事视图' })).toBeNull();
    expect(screen.queryByPlaceholderText('搜索当前阶段')).toBeNull();
    const assistant = screen.getByRole('complementary', { name: '故事创作辅助' });
    expect(within(assistant).queryByText('Brief Analyst')).toBeNull();
    expect(within(assistant).queryByText('AI Provider')).toBeNull();
    expect(within(assistant).getByText('我想写一个都市悬疑故事。')).toBeTruthy();
    expect(within(assistant).getByText(/这个方向适合都市爱情悬疑/u)).toBeTruthy();
    expect(
      within(assistant).getByText(/后台调研已完成，共整理 1 项任务、1 条真实来源/u),
    ).toBeTruthy();
    expect(within(assistant).getByLabelText('给 AI 发送消息')).toBeTruthy();
    expect(within(assistant).getByRole('button', { name: '发送消息' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '确认这版作品设定' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '放弃这版' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '调研依据' }));
    expect(screen.getByText('都市公共监控资料通常如何申请调阅？')).toBeTruthy();
    expect(screen.getByText('闭路电视')).toBeTruthy();
    expect(screen.getByText('已完成')).toBeTruthy();
    expect(screen.getByText(/不会直接改写已确认的作品内容/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '创作决策' }));
    expect(screen.getByText('主角是否始终处于当代都市？')).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择方案：始终保持当代' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择方案：加入历史段落' })).toBeTruthy();
    expect(screen.getByText('AI 推荐')).toBeTruthy();
    expect(screen.getByText(/推荐理由：当前故事的压迫感/u)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '选择方案：始终保持当代' }));
    await waitFor(() => expect(bridge.startCreativeBriefAgentRun).toHaveBeenCalledOnce());
    expect(bridge.startCreativeBriefAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        instruction: expect.stringMatching(
          /我选择创作决策“主角是否始终处于当代都市？”中的方案“始终保持当代”[\s\S]*保留其他未要求改变的内容/u,
        ),
        provider: expect.objectContaining({ providerId: 'loopback_openai' }),
      }),
    );
    bridge.startCreativeBriefAgentRun.mockClear();

    fireEvent.click(within(outline).getByRole('button', { name: /版本历史/u }));
    expect(screen.getByRole('heading', { name: '版本历史' })).toBeTruthy();
    expect(screen.getByText('1 个版本')).toBeTruthy();

    fireEvent.click(within(outline).getByRole('button', { name: /^作品设定/u }));
    fireEvent.click(screen.getByRole('tab', { name: '设定稿' }));

    fireEvent.click(screen.getByRole('button', { name: '放弃这版' }));
    await waitFor(() => expect(bridge.rejectCreativeBriefAgentCandidate).toHaveBeenCalledOnce());
    expect(screen.queryByRole('button', { name: '确认这版作品设定' })).toBeNull();
    for (const removedCopy of [
      '最近候选已拒绝',
      '保留最初表达，不被 AI 回复覆盖',
      '来自最近一次结构化候选',
      '约束后续 Agent，不会自动写入 Story Bible',
    ]) {
      expect(screen.queryByText(removedCopy)).toBeNull();
    }

    fireEvent.change(within(assistant).getByLabelText('给 AI 发送消息'), {
      target: { value: '主角始终在当代都市。' },
    });
    fireEvent.click(within(assistant).getByRole('button', { name: '发送消息' }));
    await waitFor(() => expect(bridge.startCreativeBriefAgentRun).toHaveBeenCalledOnce());
    expect(bridge.startCreativeBriefAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        instruction: '主角始终在当代都市。',
        provider: expect.objectContaining({ providerId: 'loopback_openai' }),
      }),
    );
    expect(await within(assistant).findByText('主角始终在当代都市。')).toBeTruthy();
    expect(within(assistant).getByRole('button', { name: '停止生成' })).toBeTruthy();
  });

  it('starts the first AI-authored creative setting from one natural-language idea', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(99) });
    const bridge = installBridge(null);
    bridge.getOverview.mockResolvedValueOnce(null).mockResolvedValue(overview);
    renderStoryWorkspace('overview');

    expect(
      await screen.findByRole('heading', { name: '粘贴一个片段，或说说你想做的场景' }),
    ).toBeTruthy();
    expect(screen.getByRole('navigation', { name: '故事内容' })).toBeTruthy();
    expect(screen.queryByRole('tab', { name: '图谱' })).toBeNull();
    expect(screen.queryByLabelText('故事标题')).toBeNull();
    expect(screen.queryByLabelText('一句话故事')).toBeNull();
    expect(screen.queryByText(/正典|基线|Ontology|Story Graph|JSON|UUID/u)).toBeNull();

    const idea =
      '我想写一个海边小城的悬疑故事。女儿整理父亲遗物时，发现他每年都在给一个不存在的人寄信。';
    fireEvent.change(screen.getByLabelText('你的片段或想法'), {
      target: { value: idea },
    });
    const startButton = screen.getByRole('button', { name: '开始创作' });
    await waitFor(() => expect(startButton.hasAttribute('disabled')).toBe(false));
    fireEvent.click(startButton);

    await waitFor(() => expect(bridge.initialize).toHaveBeenCalledOnce());
    expect(bridge.initialize).toHaveBeenCalledWith({
      idempotencyKey: id(99),
      logline: idea,
      mode: 'original',
      projectId,
      title: '未命名故事',
    });
    await waitFor(() => expect(bridge.startCreativeBriefAgentRun).toHaveBeenCalledOnce());
    expect(bridge.startCreativeBriefAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        instruction: idea,
        projectId,
        provider: expect.objectContaining({ providerId: 'loopback_openai' }),
      }),
    );
    expect(
      await screen.findByText('逆风之海', { selector: '#story-workspace-title' }),
    ).toBeTruthy();
    expect(screen.getByRole('tab', { name: '设定稿' })).toBeTruthy();
  });

  it('keeps the initialized story usable when the first AI run cannot start', async () => {
    const bridge = installBridge(null);
    bridge.getOverview.mockResolvedValueOnce(null).mockResolvedValue(overview);
    bridge.startCreativeBriefAgentRun.mockRejectedValueOnce(new Error('provider unavailable'));
    renderStoryWorkspace('overview');

    fireEvent.change(await screen.findByLabelText('你的片段或想法'), {
      target: { value: '一个老人每天为已经消失的火车站报时。' },
    });
    const startButton = screen.getByRole('button', { name: '开始创作' });
    await waitFor(() => expect(startButton.hasAttribute('disabled')).toBe(false));
    fireEvent.click(startButton);

    expect(
      await screen.findByText('逆风之海', { selector: '#story-workspace-title' }),
    ).toBeTruthy();
    expect(await screen.findByText(/启动失败/u)).toBeTruthy();
    expect(bridge.initialize).toHaveBeenCalledOnce();
  });

  it('offers a retry without exposing internal errors', async () => {
    const bridge = installBridge(overview);
    bridge.getOverview.mockRejectedValueOnce(new Error('/private/project.sqlite'));
    renderStoryWorkspace('overview');

    expect((await screen.findByRole('alert')).textContent).toContain('故事工作台暂时不可用');
    expect(screen.queryByText(/private\/project/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    expect(
      await screen.findByText('逆风之海', { selector: '#story-workspace-title' }),
    ).toBeTruthy();
  });

  it('starts Story Architect and requires explicit candidate adoption', async () => {
    const bridge = installBridge(overview);
    const candidateWorkspace = {
      activeRun: {
        agentPresetVersionId: 'nos.agent.story-architect:v1',
        attemptCount: 1,
        baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        completedAt: createdAt,
        contextSnapshotId: id(20),
        createdAt,
        errorCode: null,
        modelId: 'qwen2.5:14b',
        promptTemplateVersionId: 'nos.prompt.story-architect:v1',
        runId: id(21),
        status: 'reviewable' as const,
      },
      candidateHistory: [],
      decisions: [],
      latestCandidate: {
        candidateId: id(22),
        content: {
          logline: '航海家必须在真相与归航之间选择。',
          rationale: '把核心冲突集中到不可逆选择。',
          storyCore,
          themeDirection: '真相的代价',
          title: '逆风归航',
        },
        createdAt,
        runId: id(21),
        status: 'pending' as const,
      },
    };
    bridge.startStoryAgentRun.mockResolvedValue(candidateWorkspace);
    bridge.adoptStoryAgentCandidate.mockResolvedValue({
      narrative: overview,
      workspace: {
        ...candidateWorkspace,
        latestCandidate: { ...candidateWorkspace.latestCandidate, status: 'adopted' as const },
      },
    });
    renderStoryWorkspace('core');

    const composer = await screen.findByLabelText('给故事核心 AI 发送消息');
    fireEvent.change(composer, { target: { value: '强化故事核心冲突。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(await screen.findByText('逆风归航')).toBeTruthy();
    expect(bridge.startStoryAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId,
        provider: {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'qwen2.5:14b',
          providerId: 'loopback_openai',
        },
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: /采用为正式故事核心/u }));
    await waitFor(() => expect(bridge.adoptStoryAgentCandidate).toHaveBeenCalledTimes(1));
  });

  it('keeps candidate adoption separate from explicit workflow completion', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(97) });
    const bridge = installBridge(overview);
    renderStoryWorkspace('core');

    fireEvent.click(await screen.findByRole('button', { name: '确认「故事核心」' }));
    await waitFor(() => expect(bridge.completeStoryWorkflowStage).toHaveBeenCalledOnce());
    expect(bridge.completeStoryWorkflowStage).toHaveBeenCalledWith({
      expectedWorkflowVersion: 1,
      idempotencyKey: id(97),
      projectId,
      reason: '用户在故事工作台确认“故事核心”阶段产物与门禁。',
      stageId: 'story_core',
    });
    expect(bridge.adoptStoryAgentCandidate).not.toHaveBeenCalled();
  });

  it('uses global DeepSeek settings and refuses a local-only project before execution', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(98) });
    const bridge = installBridge(overview, true);
    bridge.startStoryAgentRun.mockResolvedValue({ activeRun: null, latestCandidate: null });
    renderStoryWorkspace('core');

    const composer = await screen.findByLabelText('给故事核心 AI 发送消息');
    fireEvent.change(composer, { target: { value: '强化故事核心冲突。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));

    expect(await screen.findByText(/当前项目为仅限本地，不能使用全局 DeepSeek/u)).toBeTruthy();
    expect(bridge.startStoryAgentRun).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('AI Provider')).toBeNull();
  });

  it('keeps inactive world generation read-only instead of reporting a DeepSeek key error', async () => {
    const bridge = installBridge(overview);
    const blockedWorkflow = storyWorkflow(true, 'creative_brief');
    bridge.getStoryWorkflow.mockResolvedValue({
      ...blockedWorkflow,
      progress: { completed: 0, stale: 0, total: 8 },
      stages: blockedWorkflow.stages.map((stage) => ({
        ...stage,
        completion: null,
        readiness: stage.stageId === 'creative_brief' ? ('ready' as const) : ('blocked' as const),
      })),
    });
    bridge.getWorldState.mockResolvedValue({
      ...worldState,
      assertions: [],
      entities: [],
      events: [],
      inverseRelations: [],
    });

    renderStoryWorkspace('characters');

    expect(await screen.findByText('人物与世界尚未进入创作阶段')).toBeTruthy();
    expect(screen.getAllByText(/请先完成「创作设定」/u).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '生成第一版人物与世界' })).toBeNull();
    expect(
      (screen.getByLabelText('给人物与世界 AI 发送消息') as HTMLTextAreaElement).disabled,
    ).toBe(true);
    expect(screen.queryByText(/检查 DeepSeek 凭据/u)).toBeNull();
    expect(bridge.startStoryStageAgentRun).not.toHaveBeenCalled();
  });

  it('runs and adopts a world-building candidate inside the active workflow step', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(96) });
    const bridge = installBridge(overview);
    const worldWorkflow = storyWorkflow(true, 'world_building');
    bridge.getStoryWorkflow.mockResolvedValue({
      ...worldWorkflow,
      progress: { completed: 2, stale: 0, total: 8 },
      stages: worldWorkflow.stages.map((stage) => ({
        ...stage,
        readiness:
          stage.stageId === 'creative_brief' || stage.stageId === 'story_core'
            ? ('complete' as const)
            : stage.stageId === 'world_building'
              ? ('ready' as const)
              : ('blocked' as const),
      })),
    });
    const candidateWorkspace = {
      activeRun: {
        agentPresetVersionId: 'nos.agent.world-architect:v1',
        attemptCount: 1,
        baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        completedAt: createdAt,
        contextSnapshotId: id(30),
        createdAt,
        errorCode: null,
        modelId: 'qwen2.5:14b',
        promptTemplateVersionId: 'nos.prompt.world-architect:v1',
        providerId: 'loopback_openai' as const,
        runId: id(31),
        stageId: 'world_building' as const,
        status: 'reviewable' as const,
      },
      latestCandidate: {
        candidateId: id(32),
        content: {
          assertions: [],
          decisionProposals: [
            {
              allowCustom: true,
              context: '代价会决定人物弧光。',
              options: [
                {
                  description: '点灯会失去一段记忆。',
                  impact: '强化身份与真相冲突。',
                  label: '记忆代价',
                  optionId: 'memory_price',
                },
                {
                  description: '点灯会缩短寿命。',
                  impact: '强化牺牲感。',
                  label: '寿命代价',
                  optionId: 'life_price',
                },
              ],
              question: '点灯需要付出什么代价？',
              recommendationReason: '更贴合主题。',
              recommendedOptionId: 'memory_price',
            },
          ],
          entities: [
            {
              aliases: [],
              description: '故事主角。',
              displayName: '林舟',
              entityTypeId: 'nos.core.character' as const,
              proposedEntityKey: 'lin_zhou',
            },
          ],
          rationale: '建立主要角色。',
          openQuestions: [],
          stageId: 'world_building' as const,
          summary: '主要角色候选',
        },
        createdAt,
        runId: id(31),
        stageId: 'world_building' as const,
        status: 'pending' as const,
      },
      candidateHistory: [],
      decisions: [
        {
          allowCustom: true,
          context: '代价会决定人物弧光。',
          decisionId: `decision:${'a'.repeat(64)}`,
          introducedCandidateId: id(32),
          introducedRevision: 1,
          kind: 'choice' as const,
          options: [
            {
              description: '点灯会失去一段记忆。',
              impact: '强化身份与真相冲突。',
              label: '记忆代价',
              optionId: 'memory_price',
            },
            {
              description: '点灯会缩短寿命。',
              impact: '强化牺牲感。',
              label: '寿命代价',
              optionId: 'life_price',
            },
          ],
          question: '点灯需要付出什么代价？',
          recommendationReason: '更贴合主题。',
          recommendedOptionId: 'memory_price',
          resolution: null,
          resolvedCandidateId: null,
          resolvedRevision: null,
          status: 'pending' as const,
        },
      ],
      messages: [],
      stageId: 'world_building' as const,
    };
    bridge.startStoryStageAgentRun.mockResolvedValue(candidateWorkspace);
    bridge.adoptStoryStageAgentCandidate.mockResolvedValue({
      changedRecordIds: [characterId],
      finalStoryBaselineId: id(33),
      workspace: {
        ...candidateWorkspace,
        latestCandidate: { ...candidateWorkspace.latestCandidate, status: 'adopted' as const },
      },
    });
    renderStoryWorkspace('characters');

    expect(await screen.findByText('文字形象与妆造')).toBeTruthy();
    expect(screen.getByText('深色防水外套与旧工装裤。')).toBeTruthy();
    const composer = await screen.findByLabelText('给人物与世界 AI 发送消息');
    fireEvent.change(composer, { target: { value: '生成完整的人物与世界候选。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(await screen.findByText('主要角色候选')).toBeTruthy();
    expect(bridge.startStoryStageAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({ projectId, stageId: 'world_building' }),
    );
    fireEvent.click(screen.getByRole('tab', { name: '创作决策' }));
    fireEvent.click(screen.getByRole('button', { name: /记忆代价/u }));
    await waitFor(() => expect(bridge.startStoryStageAgentRun).toHaveBeenCalledTimes(2));
    expect(bridge.startStoryStageAgentRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        instruction: expect.stringContaining(
          '我选择人物与世界决策“点灯需要付出什么代价？”中的方案“记忆代价”',
        ),
      }),
    );
    fireEvent.click(screen.getByRole('tab', { name: '编辑' }));
    fireEvent.click(screen.getByRole('button', { name: /采用为正式人物与世界/u }));
    await waitFor(() => expect(bridge.adoptStoryStageAgentCandidate).toHaveBeenCalledOnce());
    expect(bridge.completeStoryWorkflowStage).not.toHaveBeenCalled();
  });

  it('reviews a causal storyline candidate in the canvas and keeps continuous AI chat', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(94) });
    const bridge = installBridge(overview);
    bridge.getStoryWorkflow.mockResolvedValue(storyWorkflow(true, 'storyline'));
    const candidateWorkspace = {
      activeRun: null,
      candidateHistory: [],
      decisions: [
        {
          allowCustom: true,
          context: '该选择会改变后半段因果链。',
          decisionId: `decision:${'b'.repeat(64)}`,
          introducedCandidateId: id(70),
          introducedRevision: 1,
          kind: 'choice' as const,
          options: [
            {
              description: '主角公开日志。',
              impact: '冲突转向公开追捕。',
              label: '公开真相',
              optionId: 'reveal_truth',
            },
            {
              description: '主角暂时隐藏日志。',
              impact: '冲突转向同伴信任。',
              label: '隐藏真相',
              optionId: 'hide_truth',
            },
          ],
          question: '主角是否立即公开航海日志？',
          recommendationReason: '公开会更快推动外部冲突。',
          recommendedOptionId: 'reveal_truth',
          resolution: null,
          resolvedCandidateId: null,
          resolvedRevision: null,
          status: 'pending' as const,
        },
      ],
      latestCandidate: {
        candidateId: id(70),
        content: {
          decisionProposals: [
            {
              allowCustom: true,
              context: '公开日志会立即改变主角面临的外部冲突。',
              options: [
                {
                  description: '主角公开日志。',
                  impact: '冲突转向公开追捕。',
                  label: '公开真相',
                  optionId: 'reveal_truth',
                },
                {
                  description: '主角暂时隐藏日志。',
                  impact: '冲突转向同伴信任。',
                  label: '隐藏真相',
                  optionId: 'hide_truth',
                },
              ],
              question: '主角是否立即公开航海日志？',
              recommendationReason: '公开会更快推动外部冲突。',
              recommendedOptionId: 'reveal_truth',
            },
          ],
          eventRevisions: [],
          events: [
            {
              action: '林舟打开日志并辨认失踪航线。',
              causalPredecessors: [{ kind: 'existing' as const, storyEventId: eventId }],
              discourseRange: { endOrdinal: 11, startOrdinal: 10 },
              eventType: 'revelation' as const,
              evidenceNote: '用户要求继续调查日志。',
              location: { storyEntityId: locationId },
              objective: '确认日志记录的失踪航线。',
              outcome: '林舟确认风暴与旧失踪案存在直接联系。',
              participants: [{ role: 'actor' as const, storyEntityId: characterId }],
              proposedEventKey: 'decode_log',
              stateDeltas: [],
              title: '林舟读懂旧航海日志',
              trigger: '林舟在灯塔找到旧航海日志。',
              turn: '日志上出现林舟自己的旧签名。',
              worldRange: { endOrdinal: 7, startOrdinal: 6 },
            },
          ],
          openQuestions: [],
          rationale: '让已有发现直接推动身份真相。',
          stageId: 'storyline' as const,
          summary: '日志揭示身份线索',
        },
        createdAt,
        runId: id(71),
        stageId: 'storyline' as const,
        status: 'pending' as const,
      },
      messages: [
        {
          candidateId: null,
          content: '让主角继续调查日志。',
          createdAt,
          messageId: id(72),
          role: 'user' as const,
          runId: id(71),
          stageId: 'storyline' as const,
        },
        {
          candidateId: id(70),
          content: '我已经形成一组可审阅的故事线变更。',
          createdAt,
          messageId: id(73),
          role: 'assistant' as const,
          runId: id(71),
          stageId: 'storyline' as const,
        },
      ],
      stageId: 'storyline' as const,
    };
    bridge.getStoryStageAgentWorkspace.mockImplementation(async (_projectId, stageId) =>
      stageId === 'storyline'
        ? candidateWorkspace
        : {
            activeRun: null,
            candidateHistory: [],
            decisions: [],
            latestCandidate: null,
            messages: [],
            stageId,
          },
    );
    bridge.startStoryStageAgentRun.mockResolvedValue(candidateWorkspace);
    bridge.adoptStoryStageAgentCandidate.mockResolvedValue({
      changedRecordIds: [id(74)],
      finalStoryBaselineId: id(75),
      workspace: candidateWorkspace,
    });

    renderStoryWorkspace('storyline');

    expect(await screen.findByText('日志揭示身份线索')).toBeTruthy();
    expect(screen.getByText('确认日志记录的失踪航线。')).toBeTruthy();
    expect(screen.getAllByText(/林舟在灯塔找到旧航海日志/u).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('给故事线 AI 发送消息')).toBeTruthy();
    expect(screen.getByText('我已经形成一组可审阅的故事线变更。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /公开真相/u }));
    await waitFor(() => expect(bridge.startStoryStageAgentRun).toHaveBeenCalledOnce());
    expect(bridge.startStoryStageAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({
        instruction: expect.stringContaining(
          '我选择故事线决策“主角是否立即公开航海日志？”中的方案“公开真相”',
        ),
        stageId: 'storyline',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: '采用整批变更' }));
    await waitFor(() => expect(bridge.adoptStoryStageAgentCandidate).toHaveBeenCalledOnce());
    expect(bridge.completeStoryWorkflowStage).not.toHaveBeenCalled();
  });

  it('keeps an inactive storyline read-only and explains the workflow gate', async () => {
    const bridge = installBridge(overview);
    const worldWorkflow = storyWorkflow(true, 'world_building');
    bridge.getStoryWorkflow.mockResolvedValue({
      ...worldWorkflow,
      stages: worldWorkflow.stages.map((stage) => ({
        ...stage,
        readiness:
          stage.stageId === 'creative_brief' || stage.stageId === 'story_core'
            ? ('complete' as const)
            : stage.stageId === 'world_building'
              ? ('ready' as const)
              : ('blocked' as const),
        requirements:
          stage.stageId === 'storyline'
            ? [
                {
                  kind: 'hard' as const,
                  label: '完成“人物与世界”',
                  message: '请先完成并确认“人物与世界”。',
                  requirementId: 'nos.workflow.story.storyline.previous',
                  satisfied: false,
                },
              ]
            : stage.requirements,
      })),
    });
    bridge.getWorldState.mockResolvedValue({ ...worldState, events: [] });
    bridge.getStoryStageAgentWorkspace.mockImplementation(async (_projectId, stageId) => ({
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
      stageId,
    }));

    renderStoryWorkspace('storyline');

    expect(await screen.findByText('故事线尚未进入创作阶段')).toBeTruthy();
    expect(screen.getAllByText(/请先完成「人物与世界」/u).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '生成第一版故事线' })).toBeNull();
    expect(screen.queryByRole('button', { name: '在此继续创作' })).toBeNull();
    expect((screen.getByLabelText('给故事线 AI 发送消息') as HTMLTextAreaElement).disabled).toBe(
      true,
    );
    expect(bridge.startStoryStageAgentRun).not.toHaveBeenCalled();
  });

  it('allows entering an incomplete stage when only its own output requirements are missing', async () => {
    const bridge = installBridge(overview);
    const coreWorkflow = storyWorkflow(true, 'story_core');
    bridge.getStoryWorkflow.mockResolvedValue({
      ...coreWorkflow,
      progress: { completed: 2, stale: 0, total: 8 },
      stages: coreWorkflow.stages.map((stage) => ({
        ...stage,
        completion:
          stage.stageId === 'creative_brief' || stage.stageId === 'story_core'
            ? stage.completion
            : null,
        readiness:
          stage.stageId === 'creative_brief' || stage.stageId === 'story_core'
            ? ('complete' as const)
            : ('blocked' as const),
        requirements:
          stage.stageId === 'world_building'
            ? [
                {
                  kind: 'hard' as const,
                  label: '完成“故事核心”',
                  message: '“故事核心”已确认。',
                  requirementId: 'nos.workflow.story.world_building.previous',
                  satisfied: true,
                },
                {
                  kind: 'hard' as const,
                  label: '补全人物文字档案',
                  message: '需要先进入本阶段让 AI 生成。',
                  requirementId: 'nos.workflow.story.world_building.character_dossier',
                  satisfied: false,
                },
              ]
            : stage.requirements,
      })),
    });

    renderStoryWorkspace('characters');

    fireEvent.click(await screen.findByRole('button', { name: '在此继续创作' }));
    await waitFor(() => expect(bridge.activateStoryWorkflowStage).toHaveBeenCalledOnce());
    expect(bridge.activateStoryWorkflowStage).toHaveBeenCalledWith(
      expect.objectContaining({ stageId: 'world_building' }),
    );
  });

  it('runs and adopts a plot-structure candidate without completing the workflow stage', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(95) });
    const bridge = installBridge(overview);
    const candidateWorkspace = {
      activeRun: {
        agentPresetVersionId: 'nos.agent.plot-architect:v1',
        attemptCount: 1,
        basePlotPlanVersionId: null,
        baseStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
        completedAt: createdAt,
        contextSnapshotId: id(34),
        createdAt,
        errorCode: null,
        modelId: 'qwen2.5:14b',
        promptTemplateVersionId: 'nos.prompt.plot-architect:v1',
        providerId: 'loopback_openai' as const,
        runId: id(35),
        stageId: 'plot_structure' as const,
        status: 'reviewable' as const,
      },
      latestCandidate: {
        candidateId: id(36),
        content: {
          plan: {
            arcContracts: [
              {
                arcContractId: id(41),
                cost: '失去离开的机会。',
                criticalChoice: '留下点灯。',
                desire: '离开海岛。',
                endState: '主动守护同伴。',
                need: '接受帮助。',
                startState: '拒绝依靠他人。',
                turningPoints: ['发现灯塔被破坏。'],
              },
            ],
            beatContracts: [{ beatContractId: id(42), sceneContractId: id(43) }],
            climaxContract: {
              activeChoice: '留下共同点灯。',
              aftermath: '船队安全归航。',
              cost: '失去逃离机会。',
              failureRisk: '船队触礁。',
              opposingForce: '风暴与破坏者。',
              themeQuestion: '守护是否值得付出代价？',
            },
            dramaticObligations: [
              {
                dramaticObligationId: id(44),
                expectedPayoff: '在高潮中重新点亮灯塔。',
                importance: 5,
                kind: 'promise',
                lifecycleState: 'opened',
                title: '灯塔必须亮起',
              },
            ],
            plotThreads: [
              {
                conflict: '风暴和破坏阻止灯塔亮起。',
                endingRequirement: '灯塔必须在船队抵达前亮起。',
                goal: '修复并点亮灯塔。',
                kind: 'primary',
                phase: 'rising',
                plotThreadId: id(45),
                title: '风暴守望',
              },
            ],
            sceneContracts: [
              {
                discourseRange: { endOrdinal: 2, startOrdinal: 1 },
                goal: '检查灯塔。',
                sceneContractId: id(43),
                title: '风暴前的灯塔',
                turn: '发现人为破坏。',
              },
            ],
            themeStatement: '守护意味着接受共同承担。',
          },
          rationale: '把承诺、人物弧与高潮组织成一份可追溯结构。',
          stageId: 'plot_structure' as const,
          summary: '灯塔故事剧情结构候选',
        },
        createdAt,
        runId: id(35),
        stageId: 'plot_structure' as const,
        status: 'pending' as const,
      },
      messages: [
        {
          candidateId: null,
          content: '生成剧情结构。',
          createdAt,
          messageId: id(37),
          role: 'user' as const,
          runId: id(35),
        },
        {
          candidateId: id(36),
          content: '已经形成完整剧情结构候选。',
          createdAt,
          messageId: id(38),
          role: 'assistant' as const,
          runId: id(35),
        },
      ],
      reviewReadiness: { state: 'actionable' as const },
      stageId: 'plot_structure' as const,
    };
    bridge.getStoryWorkflow.mockResolvedValue(storyWorkflow(true, 'plot_structure'));
    bridge.startStoryPlotStageAgentRun.mockResolvedValue(candidateWorkspace);
    bridge.adoptStoryPlotStageAgentCandidate.mockResolvedValue({
      plotPlan: {},
      workspace: {
        ...candidateWorkspace,
        latestCandidate: { ...candidateWorkspace.latestCandidate, status: 'adopted' as const },
      },
    });
    renderStoryWorkspace('plot');

    const input = await screen.findByRole('textbox', { name: '给剧情结构 AI 发送消息' });
    fireEvent.change(input, { target: { value: '生成剧情结构。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));
    expect(await screen.findByText(/灯塔故事剧情结构候选/u)).toBeTruthy();
    expect(bridge.startStoryPlotStageAgentRun).toHaveBeenCalledWith(
      expect.objectContaining({ projectId, stageId: 'plot_structure' }),
    );
    fireEvent.click(screen.getByRole('button', { name: /采用为正式版本/u }));
    await waitFor(() => expect(bridge.adoptStoryPlotStageAgentCandidate).toHaveBeenCalledOnce());
    expect(bridge.completeStoryWorkflowStage).not.toHaveBeenCalled();
  });

  it('runs deterministic validation from the validation workflow node', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(94) });
    const bridge = installBridge(overview);
    bridge.getStoryWorkflow.mockResolvedValue(storyWorkflow(true, 'validation'));
    const plotPlanVersionId = id(70);
    bridge.getPlotPlan.mockResolvedValue({
      currentVersion: {
        arcContracts: [],
        beatContracts: [],
        dramaticObligations: [],
        plotPlanVersionId,
        plotThreads: [],
        sceneContracts: [],
        version: 2,
      },
      projectId,
      state: 'ready',
    });
    const report = {
      contentHash: 'a'.repeat(64),
      createdAt,
      findings: [
        {
          code: 'PLOT_MISSING_SCENES' as const,
          message: '剧情计划还没有场景契约。',
          ownerId: plotPlanVersionId,
          ownerKind: 'plot_plan' as const,
          remediation: {
            instruction:
              '请修复验证 Finding PLOT_MISSING_SCENES，只提交解决这条 Finding 所需的最小场景规划候选。',
            stageId: 'scene_planning' as const,
          },
          severity: 'hard' as const,
        },
      ],
      ontologyReleaseId: 'core:narrative:v1',
      plotPlanVersionId,
      projectId,
      reason: '验证。',
      status: 'blocked' as const,
      storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
      targetCanonScopeId: overview.targetCanon.canonScopeId,
      validationReportId: id(71),
      validationReportVersionId: id(72),
      version: 1,
    };
    bridge.getStoryFinalizationWorkspace
      .mockResolvedValueOnce({
        currentHandoff: null,
        currentReport: null,
        handoffIsCurrent: false,
        projectId,
        reportIsCurrent: false,
      })
      .mockResolvedValue({
        currentHandoff: null,
        currentReport: report,
        handoffIsCurrent: false,
        projectId,
        reportIsCurrent: true,
      });
    bridge.runStoryValidation.mockResolvedValue(report);
    bridge.startStoryPlotStageAgentRun.mockResolvedValue({
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
      reviewReadiness: { state: 'none' },
      stageId: 'scene_planning',
    });
    renderStoryWorkspace('diagnostics');

    expect(await screen.findByText('检查正式故事，逐项处理问题')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '运行验证' }));
    await waitFor(() => expect(bridge.runStoryValidation).toHaveBeenCalledOnce());
    expect(bridge.runStoryValidation).toHaveBeenCalledWith({
      expectedCurrentValidationReportVersionId: null,
      expectedPlotPlanVersionId: plotPlanVersionId,
      expectedStoryBaselineId: overview.currentStoryBaseline.storyBaselineId,
      idempotencyKey: id(94),
      projectId,
      reason: '用户在故事工作台运行确定性验证并锁定当前输入。',
    });
    expect(await screen.findByText('存在硬阻塞')).toBeTruthy();
    expect(screen.getByText('剧情计划还没有场景契约。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '交给 AI 修复' }));
    await waitFor(() =>
      expect(bridge.activateStoryWorkflowStage).toHaveBeenCalledWith(
        expect.objectContaining({ projectId, stageId: 'scene_planning' }),
      ),
    );
    await waitFor(() =>
      expect(bridge.startStoryPlotStageAgentRun).toHaveBeenCalledWith(
        expect.objectContaining({
          instruction: expect.stringContaining('PLOT_MISSING_SCENES'),
          projectId,
          stageId: 'scene_planning',
        }),
      ),
    );
    expect(bridge.completeStoryWorkflowStage).not.toHaveBeenCalled();
  });

  it('shows the recommended script handoff after validation is complete', async () => {
    const bridge = installBridge(overview);
    const validationWorkflow = storyWorkflow(true, 'validation');
    bridge.getStoryWorkflow.mockResolvedValue({
      ...validationWorkflow,
      progress: { completed: 7, stale: 0, total: 8 },
      stages: validationWorkflow.stages.map((stage, index) => ({
        ...stage,
        completion:
          index < 7
            ? {
                completedAt: createdAt,
                completedBy: 'user' as const,
                completionId: id(80 + index),
                output: { fingerprint: 'c'.repeat(64), metrics: {}, refs: [] },
                reason: '确认',
                stageId: stage.stageId,
                workflowVersion: 7,
              }
            : null,
        readiness: index < 7 ? ('complete' as const) : ('ready' as const),
      })),
    });
    const plotPlanVersionId = id(89);
    bridge.getPlotPlan.mockResolvedValue({
      currentVersion: {
        arcContracts: [],
        beatContracts: [],
        dramaticObligations: [],
        plotPlanVersionId,
        plotThreads: [],
        sceneContracts: [],
        version: 6,
      },
      projectId,
      state: 'ready',
    });
    bridge.getStoryFinalizationWorkspace.mockResolvedValue({
      currentHandoff: null,
      currentReport: {
        contentHash: 'd'.repeat(64),
        createdAt,
        findings: [],
        ontologyReleaseId: 'core:narrative:v1',
        plotPlanVersionId,
        projectId,
        reason: '验证通过。',
        status: 'passing',
        storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
        targetCanonScopeId: overview.targetCanon.canonScopeId,
        validationReportId: id(90),
        validationReportVersionId: id(91),
        version: 5,
      },
      handoffIsCurrent: false,
      projectId,
      reportIsCurrent: true,
    });

    renderStoryWorkspace('diagnostics');

    expect(await screen.findByText('冻结故事输入，交给剧本工作台')).toBeTruthy();
    expect(screen.getByRole('button', { name: '在此继续创作' })).toBeTruthy();
    expect(screen.queryByText('检查正式故事，逐项处理问题')).toBeNull();
    expect(screen.queryByText(/项待确认/u)).toBeNull();
  });
});

function renderStoryWorkspace(initialSection: StoryWorkspaceSection, assistantOpen = true): void {
  if (assistantOpen) {
    window.localStorage.setItem(
      `narrativeos.workbench-layout.${projectId}.story.assistant`,
      'open',
    );
  }
  function Harness() {
    const [section, setSection] = useState(initialSection);
    return <StoryWorkspace onSectionChange={setSection} projectId={projectId} section={section} />;
  }
  render(<Harness />);
}

function installBridge(initialOverview: NarrativeOverview | null, deepSeekConfigured = false) {
  const getOverview = vi.fn().mockResolvedValue(initialOverview);
  const getWorldState = vi.fn().mockResolvedValue(worldState);
  const getPlotPlan = vi.fn().mockResolvedValue(emptyPlotPlan);
  const initialize = vi.fn().mockResolvedValue(overview);
  const getStoryAgentWorkspace = vi.fn().mockResolvedValue({
    activeRun: null,
    latestCandidate: null,
  });
  const startStoryAgentRun = vi.fn();
  const adoptStoryAgentCandidate = vi.fn();
  const cancelStoryAgentRun = vi.fn();
  const rejectStoryAgentCandidate = vi.fn();
  const getClassificationSnapshot = vi.fn().mockResolvedValue(classification);
  const setClassification = vi.fn();
  const getOntology = vi.fn().mockResolvedValue(ontology);
  const emptyBriefWorkspace: CreativeBriefAgentWorkspace = {
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    researchDossier: null,
    reviewReadiness: { state: 'none' },
  };
  const getCreativeBriefAgentWorkspace = vi.fn().mockResolvedValue(emptyBriefWorkspace);
  const startCreativeBriefAgentRun = vi.fn().mockResolvedValue(emptyBriefWorkspace);
  const adoptCreativeBriefAgentCandidate = vi.fn();
  const cancelCreativeBriefAgentRun = vi.fn();
  const rejectCreativeBriefAgentCandidate = vi.fn();
  const initialWorkflow = storyWorkflow(initialOverview !== null);
  const getStoryWorkflow = vi.fn().mockResolvedValue(initialWorkflow);
  const activateStoryWorkflowStage = vi.fn().mockImplementation(async ({ stageId }) => ({
    ...initialWorkflow,
    activeStageId: stageId,
    stages: initialWorkflow.stages.map((item) => ({ ...item, isActive: item.stageId === stageId })),
    version: initialWorkflow.version + 1,
  }));
  const completeStoryWorkflowStage = vi.fn().mockResolvedValue(initialWorkflow);
  const getStoryStageAgentWorkspace = vi.fn().mockImplementation(async (_projectId, stageId) => ({
    activeRun: null,
    latestCandidate: null,
    stageId,
  }));
  const startStoryStageAgentRun = vi.fn();
  const adoptStoryStageAgentCandidate = vi.fn();
  const cancelStoryStageAgentRun = vi.fn();
  const rejectStoryStageAgentCandidate = vi.fn();
  const getStoryPlotStageAgentWorkspace = vi
    .fn()
    .mockImplementation(async (_projectId, stageId) => ({
      activeRun: null,
      latestCandidate: null,
      stageId,
    }));
  const startStoryPlotStageAgentRun = vi.fn();
  const adoptStoryPlotStageAgentCandidate = vi.fn();
  const cancelStoryPlotStageAgentRun = vi.fn();
  const rejectStoryPlotStageAgentCandidate = vi.fn();
  const getStoryFinalizationWorkspace = vi.fn().mockResolvedValue({
    currentHandoff: null,
    currentReport: null,
    handoffIsCurrent: false,
    projectId,
    reportIsCurrent: false,
  });
  const runStoryValidation = vi.fn();
  const createScriptHandoff = vi.fn();
  const getAiProviderCatalog = vi.fn().mockResolvedValue({
    providers: [
      {
        baseUrl: 'https://api.deepseek.com',
        configured: deepSeekConfigured,
        credentialRef: 'nos.credential.ai-provider.deepseek.default',
        displayName: 'DeepSeek',
        providerId: 'deepseek',
        recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
        secureStorageAvailable: true,
      },
    ],
  });
  const getTextModelSettings = vi.fn().mockResolvedValue(
    deepSeekConfigured
      ? {
          modelId: 'deepseek-chat',
          providerId: 'deepseek',
          revision: 2,
          updatedAt: '2026-08-25T03:01:00.000Z',
        }
      : {
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'qwen2.5:14b',
          providerId: 'loopback_openai',
          revision: 1,
          updatedAt: '2026-08-25T03:00:00.000Z',
        },
  );

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      aiProviders: { getCatalog: getAiProviderCatalog, getTextModelSettings },
      creativeClassification: { getSnapshot: getClassificationSnapshot },
      narrative: {
        getOverview,
        getPlotPlan,
        getStoryAgentWorkspace,
        getWorldState,
        initialize,
        getOntology,
        setClassification,
        getCreativeBriefAgentWorkspace,
        startCreativeBriefAgentRun,
        adoptCreativeBriefAgentCandidate,
        cancelCreativeBriefAgentRun,
        rejectCreativeBriefAgentCandidate,
        startStoryAgentRun,
        adoptStoryAgentCandidate,
        cancelStoryAgentRun,
        rejectStoryAgentCandidate,
        getStoryWorkflow,
        activateStoryWorkflowStage,
        completeStoryWorkflowStage,
        getStoryStageAgentWorkspace,
        startStoryStageAgentRun,
        adoptStoryStageAgentCandidate,
        cancelStoryStageAgentRun,
        rejectStoryStageAgentCandidate,
        getStoryPlotStageAgentWorkspace,
        startStoryPlotStageAgentRun,
        adoptStoryPlotStageAgentCandidate,
        cancelStoryPlotStageAgentRun,
        rejectStoryPlotStageAgentCandidate,
        getStoryFinalizationWorkspace,
        runStoryValidation,
        createScriptHandoff,
      },
    },
  });

  return {
    adoptStoryAgentCandidate,
    cancelStoryAgentRun,
    getOverview,
    getPlotPlan,
    getStoryAgentWorkspace,
    getStoryWorkflow,
    getAiProviderCatalog,
    getClassificationSnapshot,
    setClassification,
    getOntology,
    getCreativeBriefAgentWorkspace,
    startCreativeBriefAgentRun,
    adoptCreativeBriefAgentCandidate,
    cancelCreativeBriefAgentRun,
    rejectCreativeBriefAgentCandidate,
    getWorldState,
    initialize,
    activateStoryWorkflowStage,
    completeStoryWorkflowStage,
    getStoryStageAgentWorkspace,
    startStoryStageAgentRun,
    adoptStoryStageAgentCandidate,
    cancelStoryStageAgentRun,
    rejectStoryStageAgentCandidate,
    getStoryPlotStageAgentWorkspace,
    startStoryPlotStageAgentRun,
    adoptStoryPlotStageAgentCandidate,
    cancelStoryPlotStageAgentRun,
    rejectStoryPlotStageAgentCandidate,
    getStoryFinalizationWorkspace,
    runStoryValidation,
    createScriptHandoff,
    rejectStoryAgentCandidate,
    startStoryAgentRun,
  };
}

function classificationTerm(
  termId: string,
  dimensionId: ClassificationDimensionId,
  label: string,
  ownerContext: ClassificationTermDefinition['ownerContext'] = 'narrative',
): ClassificationTermDefinition {
  return {
    aliases: [],
    broaderTermIds: [],
    canonicalKey: termId.split('.').at(-1) ?? termId,
    description: `${label}分类。`,
    dimensionId,
    label,
    ownerContext,
    replacementTermIds: [],
    status: 'published',
    termId,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
