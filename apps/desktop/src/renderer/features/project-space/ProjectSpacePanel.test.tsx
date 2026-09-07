// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assessScreenplayDuration } from '@narrativeos/contracts';

import type {
  AutonomousProjectCreationRun,
  AutonomousStoryCreationRun,
  AutonomousSceneCreationRun,
  CompleteStoryDocument,
  CharacterVisualCreativeDocument,
  CreativeBriefAgentWorkspace,
  EpisodeScreenplayCreativeDocument,
  EpisodeStorylineCreativeDocument,
  MediaGenerationWorkspace,
  NarrativeOverview,
  PlotPlanSnapshot,
  ProjectSummary,
  SceneDirectingAgentProjectWorkspace,
  ScenePanelImageGenerationRun,
  SceneShotAgentProjectWorkspace,
  SceneMediaGenerationWorkspace,
  SeriesCreativeDocumentContext,
  ScreenplayAgentWorkspace,
  ShotWorkspace,
  StoryAgentWorkspace,
  StoryCreativeDocument,
  StoryDevelopmentWorkflow,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
  StoryKnowledgeSnapshot,
  StoryboardReleaseWorkspace,
  StoryboardPanelAgentProjectWorkspace,
  StoryboardWorkspace,
  StructuredScriptCollection,
  StructuredScriptVersion,
  TextModelSettings,
  VisualBibleWorkspace,
  WorkflowCatalog,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { ProjectSpacePanel } from './ProjectSpacePanel';
import type { ProjectSpaceFocusRequest } from './project-space-focus';
import type { ProjectSpaceBridge } from './project-space-model';

const project: ProjectSummary = {
  createdAt: '2026-08-29T00:00:00.000Z',
  formatVersion: 1,
  name: '雾灯',
  projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
  status: 'active',
};

const otherProject: ProjectSummary = {
  ...project,
  name: '雨夜车站',
  projectId: '7687ac19-87bd-49e8-b35f-07ce71aef655',
};

const seriesContextProject = {
  aspectRatio: '9:16' as const,
  contentFormTermId: 'nos.delivery.form.dynamic_comic' as const,
  language: 'zh-CN' as const,
  name: project.name,
  projectId: project.projectId,
  quality: 'premium' as const,
  structure: {
    kind: 'series' as const,
    targetEpisodeCount: 3,
    targetEpisodeDurationSeconds: 180,
  },
};

const CANON_SCOPE_ID = '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f';
const STORY_BASELINE_ID = '5e513641-4cca-4e5b-baba-865908046714';
const STORY_DESIGN_VERSION_ID = '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d';
const MAIN_BRANCH_ID = '2bfd24c9-7ef8-4865-9a25-41959c614077';
const MAIN_REALITY_FRAME_ID = '087312ae-50cb-4a91-b9a4-cfa6f60e15a4';
const CHARACTER_ID = '735a49c2-fd8a-4648-b73d-5ce119086d95';
const SECOND_CHARACTER_ID = '2d88d667-8169-4d83-aa24-fec6f5e985cd';
const LOCATION_ID = 'b1da4438-caf4-4f30-bad7-f4e1581ab950';
const EXISTING_EVENT_ID = '42907af8-8e07-4c95-9962-f5896015c453';
const EXISTING_EVENT_VERSION_ID = 'b342b3cb-0922-488c-80a2-94b3a8201a0d';
const EXISTING_ASSERTION_ID = '90f30cbe-9eb7-4ad8-98ca-df8ab2419b32';
const FORMAL_SCRIPT_VERSION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30601';
const STORY_CANDIDATE_ID = '610f7b9a-b1b4-4d0e-9af6-e4817c2374da';
const MEDIA_GENERATION_HANDOFF_ID = '740af6d7-2ccd-4bcf-96db-e923a577bc48';
const MEDIA_GENERATION_HANDOFF_VERSION_ID = '96158499-34f9-46a3-afec-8e2b3cf70cb3';
const NOW = '2026-08-29T00:00:00.000Z';
const productionTextModelSettings: TextModelSettings = {
  profiles: [
    {
      authentication: {
        credentialRef: 'nos.credential.ai-provider.deepseek',
        kind: 'api-key',
      },
      baseUrl: 'https://api.deepseek.com',
      catalogProviderId: 'deepseek',
      displayName: 'DeepSeek',
      id: 'deepseek',
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [
        {
          contextWindow: 131_072,
          description: '创作模型',
          id: 'deepseek-chat',
          input: ['text'],
          maxOutputTokens: 8_192,
          name: 'DeepSeek Chat',
          reasoningEfforts: ['off'],
        },
      ],
      protocol: 'dsh-catalog',
      requestTimeoutMs: 120_000,
      source: 'dsh-catalog',
    },
  ],
  revision: 1,
  selection: {
    modelId: 'deepseek-chat',
    providerId: 'deepseek',
    reasoningEffort: 'off',
  },
  updatedAt: NOW,
};

const completeStoryDocument: CompleteStoryDocument = {
  causalSpine: {
    causalChain: [
      { cause: '林夏出租父亲空置的房间。', effect: '退休邮递员周明远成为租客。' },
      { cause: '林夏发现周明远每月少交一部分房租。', effect: '她开始追查缺少的钱。' },
      { cause: '她找到弟弟签收的汇款单。', effect: '姐弟被迫面对四年的断联。' },
    ],
    setupPayoffs: [
      {
        introducedInEpisode: 1,
        payoff: '汇款存根证明周明远一直替父亲完成没有完成的约定。',
        payoffEpisode: 3,
        setup: '周明远每月都把一个牛皮纸信封带出门。',
      },
    ],
    storyTruth:
      '父亲生前请老同事周明远在自己不在后继续照看姐弟，周明远租下房间只是为了用房租名义维持弟弟的生活费。',
  },
  ending: {
    centralQuestionAnswer: '林夏确认老人没有欺骗她，并主动联系弟弟说出父亲留下的真实安排。',
    cost: '她承认自己四年前用沉默逃避了家庭责任。',
    finalState: '空房仍租给周明远，但汇款改由姐弟共同决定。',
    protagonistChoice: '林夏放下报警的念头，邀请弟弟回家把账和旧事一次说清。',
    relationshipOutcome: '姐弟恢复联系，也把周明远当作父亲旧约的见证人。',
  },
  episodes: [
    {
      closingHook: '林夏看见收款人竟是四年没联系的弟弟。',
      complication: '周明远拒绝解释少交房租的去向。',
      decision: '林夏决定跟踪周明远。',
      episodeGoal: '确认租客是否在故意拖欠房租。',
      episodeNumber: 1,
      openingHook: '林夏清点房租时发现每月都少了同一个数目。',
      revelation: '老人把差额装进牛皮纸信封寄了出去。',
      stateChange: '林夏从信任租客变为怀疑，并锁定一条汇款线索。',
      synopsis: '林夏发现房租连续短缺，跟踪老人到邮局，意外看见弟弟的名字。',
      title: '少掉的房租',
    },
    {
      closingHook: '弟弟发来一句：这是爸答应我的钱。',
      complication: '弟弟拒接电话，周明远仍不肯透露父亲的约定。',
      decision: '林夏不再逼问老人，转而核对父亲留下的旧账本。',
      episodeGoal: '查清老人和弟弟为何共同隐瞒汇款。',
      episodeNumber: 2,
      openingHook: '林夏拿着汇款单当面质问周明远。',
      revelation: '汇款从父亲去世后的第一个月就开始了。',
      stateChange: '林夏从怀疑老人牟利转为意识到父亲曾安排一项长期约定。',
      synopsis: '林夏质问老人未果，从旧账本中找到父亲持续资助弟弟的记录。',
      title: '父亲的旧账',
    },
    {
      closingHook: '三个人重新坐进父亲的房间，第一次共同决定这个家的下一笔钱。',
      complication: '弟弟认为姐姐早已放弃这个家，不愿回来。',
      decision: '林夏先承认自己的逃避，再邀请弟弟共同处理父亲留下的约定。',
      episodeGoal: '让姐弟面对断联真相并决定约定是否继续。',
      episodeNumber: 3,
      openingHook: '林夏按照账本地址找到弟弟工作的修车铺。',
      revelation: '周明远租房并汇款，是父亲临终前托付的最后一件事。',
      stateChange: '姐弟从互相责怪转为共同承担家庭责任，老人也不再独自守约。',
      synopsis: '林夏找到弟弟，三人说清四年的误会，把秘密汇款改成公开的家庭决定。',
      title: '把话说完',
    },
  ],
  synopsis:
    '父亲去世后，林夏把他的房间租给退休邮递员周明远，却发现老人每月把一部分房租寄给断联四年的弟弟。她从怀疑租客，到追出父亲生前未说出口的照看约定，最终选择面对自己的逃避，让三个人共同结束秘密汇款。',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ProjectSpacePanel', () => {
  it('groups characters with scripts and scenes with directing, without changing the active group between subviews', async () => {
    render(
      <ProjectSpacePanel bridge={projectSpaceBridge({})} onClose={() => {}} project={project} />,
    );
    const nav = within(screen.getByRole('navigation', { name: '作品导航' }));
    expect(nav.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '概览',
      '剧本',
      '导演',
      '素材',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '人物' }));
    expect(nav.getByRole('button', { name: '查看剧本' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(nav.getByRole('button', { name: '查看导演' }));
    for (const label of ['场景', '分镜板', '镜头']) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(nav.getByRole('button', { name: '查看导演' }).getAttribute('aria-current')).toBe(
        'page',
      );
      expect(screen.getByRole('button', { name: label }).getAttribute('aria-current')).toBe('page');
    }
    fireEvent.click(nav.getByRole('button', { name: '查看剧本' }));
    expect(screen.getByRole('button', { name: '人物' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '场景' })).toBeNull();
  });

  it('renders the current versioned story document before the legacy overview', async () => {
    const candidateContent = storyCandidateWorkspace.latestCandidate?.content;
    const storyCore = candidateContent?.storyCore;
    if (candidateContent === undefined || storyCore === undefined) {
      throw new Error('Expected the story-core fixture to be complete.');
    }
    const storyDocument: StoryCreativeDocument = {
      createdAt: NOW,
      current: {
        authorType: 'agent',
        changeSet: { title: '午夜回响' },
        changeSummary: '只修改正式故事标题。',
        content: {
          completeStory: completeStoryDocument,
          logline: candidateContent.logline,
          storyCore,
          themeDirection: candidateContent.themeDirection,
          title: '午夜回响',
          world: {
            governingRules: ['末班车停运后，车站广播仍会播放失踪乘客留下的话。'],
            timeAndPlace: '当代南方小城，一座即将封闭的老火车站。',
            worldPremise: '暴雨夜里，错过的人只能借车站广播短暂留下线索。',
          },
        },
        createdAt: NOW,
        dependencies: [],
        documentId: '4f874d17-d861-4b63-925d-9075df50928c',
        modelId: 'mimo-v2.5-pro',
        parentVersionId: '9b1c149e-09c2-4ce8-8003-563d8c17e117',
        providerId: 'xiaomi',
        skillName: 'original-series-development',
        skillVersion: '1',
        versionId: 'e2066d9c-7e90-44c6-a57d-1f393235621f',
        versionNumber: 2,
      },
      documentId: '4f874d17-d861-4b63-925d-9075df50928c',
      documentKey: 'main',
      documentType: 'story_design',
      projectId: project.projectId,
      updatedAt: NOW,
    };
    const storylineDocument: EpisodeStorylineCreativeDocument = {
      createdAt: NOW,
      current: {
        authorType: 'agent',
        changeSet: { episodeNumber: 1, kind: 'replace' },
        changeSummary: '建立第一集正式故事线。',
        content: {
          episodeNumber: 1,
          events: [
            {
              action: '姐姐循着广播留下的方位冲进停用站台。',
              episodeEndHook: null,
              episodeNumber: 1,
              eventKey: 'follow_broadcast',
              eventType: 'discovery',
              knowledgeChange: {
                audienceLearns: ['广播确实来自失踪的妹妹。'],
                characterUpdates: [],
                withheld: [],
              },
              objective: '在广播中断前找到妹妹留下线索的位置。',
              outcome: '姐姐找到了妹妹遗落的旧车票。',
              participants: [{ characterKey: 'older_sister', role: 'actor' }],
              predecessorEventKeys: [],
              sequenceInEpisode: 1,
              stakes: '暴雨正在淹没最后一段可辨认的脚印。',
              stateChanges: [{ after: '确认妹妹来过车站。', before: null, kind: 'information' }],
              title: '广播指路',
              trigger: '停用广播突然叫出姐姐的名字。',
              turn: '广播给出的并不是出口，而是早已封闭的站台。',
            },
            {
              action: '姐姐撕开车票背面的封膜读取留言。',
              episodeEndHook: '妹妹的声音从身后已经断电的广播里再次响起。',
              episodeNumber: 1,
              eventKey: 'read_ticket',
              eventType: 'revelation',
              knowledgeChange: {
                audienceLearns: ['妹妹一直在主动引导姐姐靠近真相。'],
                characterUpdates: [],
                withheld: [],
              },
              objective: '确认妹妹失踪前真正想告诉自己的话。',
              outcome: '姐姐决定不再等待救援，独自进入封闭区。',
              participants: [{ characterKey: 'older_sister', role: 'actor' }],
              predecessorEventKeys: ['follow_broadcast'],
              sequenceInEpisode: 2,
              stakes: '进入封闭区意味着错过最后一班撤离车。',
              stateChanges: [{ after: '主动进入封闭区。', before: '等待救援。', kind: 'decision' }],
              title: '车票留言',
              trigger: '旧车票在雨水中显出一层隐藏字迹。',
              turn: '留言说明妹妹并非被困，而是在阻止某件事发生。',
            },
          ],
          summary: '姐姐沿妹妹留下的广播与车票线索进入封闭站区。',
        },
        createdAt: NOW,
        dependencies: [],
        documentId: 'cfec0f4d-116b-49f1-bcb7-b3398f24dcdd',
        modelId: 'mimo-v2.5-pro',
        parentVersionId: null,
        providerId: 'xiaomi',
        skillName: 'episode-storyline',
        skillVersion: '1',
        versionId: '204cf926-d7cb-479a-a123-ff0655b66661',
        versionNumber: 1,
      },
      documentId: 'cfec0f4d-116b-49f1-bcb7-b3398f24dcdd',
      documentKey: 'episode:0001',
      documentType: 'episode_storyline',
      projectId: project.projectId,
      updatedAt: NOW,
    };
    const getOverview = vi.fn(async (): Promise<NarrativeOverview | null> => narrativeOverview);
    const getSeriesContext = vi.fn(async () => ({
      characterRelationships: null,
      characters: null,
      project: seriesContextProject,
      screenplayQuality: emptyScreenplayQuality(3),
      screenplayVersions: [],
      screenplays: [],
      story: storyDocument,
      storylines: [storylineDocument],
    }));

    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getOverview, getSeriesContext })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('午夜回响')).toBeTruthy();
    expect(screen.getByText('v2')).toBeTruthy();
    expect(screen.getByText('3 集完整故事')).toBeTruthy();
    expect(screen.getByText(completeStoryDocument.causalSpine.storyTruth)).toBeTruthy();
    expect(getSeriesContext).toHaveBeenCalledWith(project.projectId);
    expect(getOverview).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '世界' }));
    expect(await screen.findByText('世界属于故事设计')).toBeTruthy();
    expect(screen.getByText('当代南方小城，一座即将封闭的老火车站。')).toBeTruthy();
    expect(screen.getByText('末班车停运后，车站广播仍会播放失踪乘客留下的话。')).toBeTruthy();
    expect(getSeriesContext).toHaveBeenCalledTimes(2);
    expect(getOverview).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '故事线' }));
    expect(await screen.findByText('故事线独立成稿')).toBeTruthy();
    expect(screen.getByText('广播指路')).toBeTruthy();
    expect(screen.getByText('车票留言')).toBeTruthy();
    expect(getSeriesContext).toHaveBeenCalledTimes(3);
  });

  it('shows every adopted story-core field in the formal overview', async () => {
    const candidateContent = storyCandidateWorkspace.latestCandidate?.content;
    const storyCore = candidateContent?.storyCore;
    if (candidateContent === undefined || storyCore === undefined) {
      throw new Error('Expected the story-core fixture to be complete.');
    }
    const getOverview = vi.fn(async (): Promise<NarrativeOverview> => ({
      ...narrativeOverview,
      currentStoryDesign: {
        ...narrativeOverview.currentStoryDesign,
        logline: candidateContent.logline,
        storyCore,
        themeDirection: candidateContent.themeDirection,
        title: candidateContent.title,
        version: 7,
      },
    }));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getOverview })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findAllByText('故事核心')).toHaveLength(2);
    expect(screen.getByText(/以下内容均已正式采用/u)).toBeTruthy();
    expect(screen.getByText('带着旧车票回乡的姐姐。')).toBeTruthy();
    expect(screen.getByText('在封站前找到失联的妹妹。')).toBeTruthy();
    expect(screen.getByText('暴雨、封站倒计时和彼此错认共同阻碍相认。')).toBeTruthy();
    expect(screen.getByText('错失解释误会与重新相认的最后机会。')).toBeTruthy();
    expect(screen.getByText('姐妹根据旧物和广播留言追索对方，却因信息差不断错身。')).toBeTruthy();
    expect(screen.getByText('以姐妹彼此认出、愿意重新开始收束。')).toBeTruthy();
    expect(screen.getByText('错过与和解')).toBeTruthy();
    expect(screen.getByText('姐姐从等待妹妹先原谅，转为先承担自己的离开。')).toBeTruthy();
    expect(screen.getAllByText(/AI 可修改/u)).toHaveLength(8);
  });

  it('shows the complete story truth, ending, and every episode in the formal overview', async () => {
    const getOverview = vi.fn(async (): Promise<NarrativeOverview> => ({
      ...narrativeOverview,
      currentStoryDesign: {
        ...narrativeOverview.currentStoryDesign,
        completeStory: completeStoryDocument,
        storyCore: storyCandidateWorkspace.latestCandidate?.content.storyCore ?? null,
        version: 8,
      },
    }));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getOverview })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('全剧故事设计')).toBeTruthy();
    expect(screen.getByText('3 集完整故事')).toBeTruthy();
    expect(screen.getByText(completeStoryDocument.synopsis)).toBeTruthy();
    expect(screen.getByText(completeStoryDocument.causalSpine.storyTruth)).toBeTruthy();
    expect(screen.getByText('核心问题已经得到回答')).toBeTruthy();
    expect(screen.getByText(completeStoryDocument.ending.centralQuestionAnswer)).toBeTruthy();
    for (const episode of completeStoryDocument.episodes) {
      expect(screen.getAllByText(episode.title).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(completeStoryDocument.episodes[0]?.stateChange ?? '')).toBeTruthy();
    expect(screen.queryByText(completeStoryDocument.episodes[1]?.stateChange ?? '')).toBeNull();

    const secondEpisode = completeStoryDocument.episodes[1];
    if (secondEpisode === undefined) throw new Error('Expected a second episode fixture.');
    fireEvent.click(
      screen.getByRole('option', {
        name: `查看第 ${String(secondEpisode.episodeNumber)} 集：${secondEpisode.title}`,
      }),
    );
    expect(screen.getByText(secondEpisode.stateChange)).toBeTruthy();
    expect(screen.getByText('逐集故事大纲')).toBeTruthy();
    expect(screen.getByText(/伏笔与回收/u)).toBeTruthy();
  });

  it('opens and closes the large project workspace without losing the current content', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getOverview: async () => narrativeOverview })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('年轻守灯人追查一艘不应存在的船。')).toBeTruthy();
    const panel = screen.getByRole('complementary', { name: `项目空间：${project.name}` });
    fireEvent.click(screen.getByRole('button', { name: '打开专注模式' }));
    expect(panel.getAttribute('data-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: '退出专注模式' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(panel.hasAttribute('data-expanded')).toBe(false);
    expect(screen.getByText('年轻守灯人追查一艘不应存在的船。')).toBeTruthy();
  });

  it('keeps a cached destination visible when an older refresh resolves late', async () => {
    const refresh = deferred<NarrativeOverview | null>();
    const getOverview = vi
      .fn<(projectId: string) => Promise<NarrativeOverview | null>>()
      .mockResolvedValueOnce(null)
      .mockReturnValueOnce(refresh.promise);
    const getPlotPlan = vi.fn(async (input: { readonly projectId: string }) => ({
      currentVersion: null,
      projectId: input.projectId,
      state: 'not_initialized' as const,
    }));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getOverview, getPlotPlan })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(
      await screen.findByText('在对话中描述你的故事，AI 建立的正式内容会出现在这里。'),
    ).toBeTruthy();
    selectModule('剧本');
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.getByText('先在对话中完善故事和分集规划，之后就可以逐集写剧本。')).toBeTruthy();

    selectModule('故事');
    expect(await screen.findByRole('heading', { name: '总览' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '刷新当前内容' }));
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: '正在载入项目内容' })).toBeNull();

    selectModule('剧本');
    expect(screen.getByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.getByText('先在对话中完善故事和分集规划，之后就可以逐集写剧本。')).toBeTruthy();
    await act(async () => refresh.resolve(null));

    expect(screen.getByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: '正在载入项目内容' })).toBeNull();
    expect(getPlotPlan).toHaveBeenCalledTimes(1);
  });

  it('shows episode progress and the adopted script as actions, dialogue and performance', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getOverview: async () => narrativeOverview,
          getScreenplayAgentWorkspace: async () => formalScreenplayWorkspace,
          getStructuredScript: async () => formalScriptCollection,
          getWorldState: async () => scriptWorldState,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('剧本');
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.getByText('第 1 集 · 正式草稿')).toBeTruthy();
    expect(screen.getByText('已写入项目正式内容')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '查看导演' }));
    fireEvent.click(screen.getByRole('button', { name: '场景' }));
    expect(await screen.findByRole('heading', { name: '场景' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '外景·旧车站站台·夜' })).toBeTruthy();
    expect(screen.getByText('末班车驶入站台，雨水沿车窗向后飞去。')).toBeTruthy();
    expect(screen.getByText('林舟')).toBeTruthy();
    expect(screen.getByText('沈叔')).toBeTruthy();
    expect(screen.getByText('姐，是你吗？')).toBeTruthy();
    expect(screen.getByText(/情绪：迟疑与期待 · 表达：隔着人潮/u)).toBeTruthy();
    expect(screen.getByText('停顿')).toBeTruthy();
    expect(screen.getByText('打断：沈叔不想让她继续喊出那个名字。')).toBeTruthy();
    expect(screen.queryByText('不应向普通用户展示的推理过程')).toBeNull();
    expect(screen.queryByText(FORMAL_SCRIPT_VERSION_ID)).toBeNull();
  });

  it('presents versioned literary scripts with episode, scene, quality, and version workspaces', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getSeriesContext: async () => versionedScreenplayContext(),
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('剧本');
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();
    for (const label of ['故事', '人物', '分集', '质量', '版本']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    expect(screen.getByText('第 1 季 · 第 1 集 · 存在 P0 阻断')).toBeTruthy();
    expect(screen.getByText('正式版本 v2')).toBeTruthy();
    expect(screen.getByText(/对白粗估.*全片目标 90 秒.*全片时长未验证/u)).toBeTruthy();
    expect(screen.getByText(/1 条动作.*1 条表演.*未计时/u)).toBeTruthy();
    expect(screen.queryByText(/预计全片|质量门通过/u)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '查看导演' }));
    fireEvent.click(screen.getByRole('button', { name: '场景' }));
    expect(await screen.findByRole('heading', { name: '场景' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '内景 · 旧车站广播室 · 深夜' })).toBeTruthy();
    expect(screen.getByText('2 个故事事件')).toBeTruthy();
    expect(screen.getByText('这一次，我不再替你决定。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '查看剧本' }));
    fireEvent.click(screen.getByRole('button', { name: '质量' }));
    expect(await screen.findByRole('heading', { name: '质量' })).toBeTruthy();
    expect(screen.getByText('七类长篇连续性账')).toBeTruthy();
    expect(screen.getByText('硬阻断问题')).toBeTruthy();
    expect(screen.getByText('第 1 集剧本可能与最新故事版本不一致。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '版本' }));
    expect(await screen.findByRole('heading', { name: '版本' })).toBeTruthy();
    expect(screen.getByText('第 1 集 · v2')).toBeTruthy();
    expect(screen.getByText('加强广播室对质与不可逆选择。')).toBeTruthy();
    expect(screen.getByText(/基于上一正式版本修改/u)).toBeTruthy();
  });

  it('presents formal storyboard panels, shot contracts and continuity in creator language', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getShotWorkspace: async () => formalShotWorkspace,
          getStoryboardReleaseWorkspace: async () => formalStoryboardReleaseWorkspace,
          getStoryboardWorkspace: async () => ({
            ...formalStoryboardWorkspace,
            issues: [
              'A fresh and ready current Shot Sequence is required.',
              'Current directing, delivery and visual releases are required.',
            ],
          }),
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    expect(await screen.findByRole('heading', { name: '分镜板' })).toBeTruthy();
    expect(
      (screen.getByRole('combobox', { name: '选择分镜场景' }) as HTMLSelectElement).value,
    ).toBe(SCRIPT_SCENE_ID);
    expect(screen.getByText('雨夜重逢 · 第 1 场')).toBeTruthy();
    expect(screen.getByText('当前场景还没有可用且与最新剧本一致的镜头顺序。')).toBeTruthy();
    expect(
      screen.getByText('当前场景还缺少已确认的导演方案、交付规格或人物与场景视觉设定。'),
    ).toBeTruthy();
    expect(screen.queryByText('A fresh and ready current Shot Sequence is required.')).toBeNull();
    expect(
      screen.queryByText('Current directing, delivery and visual releases are required.'),
    ).toBeNull();
    expect(screen.getByText('父亲的手册第一次进入画面')).toBeTruthy();
    expect(screen.getByText('顾鸣把潮湿的手册推到灯下。')).toBeTruthy();
    expect(screen.getByText('低机位缓慢推进，手册占据前景。')).toBeTruthy();
    expect(screen.getByText('已有画面')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '镜头' }));
    expect(await screen.findByRole('heading', { name: '镜头' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '让手册成为父亲缺席的视觉证据' })).toBeTruthy();
    expect(screen.getByText('克制地揭开第一层秘密，不急于解释幽灵船。')).toBeTruthy();
    expect(screen.getByText('生成控制：人物参考、场景参考、起始帧')).toBeTruthy();
    expect(screen.getByText('人物装造：顾鸣右袖保持湿透并卷到手肘。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '连续性' }));
    expect(await screen.findByRole('heading', { name: '连续性' })).toBeTruthy();
    expect(screen.getByText('右袖在相邻镜头中从卷起变成放下。')).toBeTruthy();
    expect(screen.getByText('保持右袖卷到手肘，除非对白明确触发变化。')).toBeTruthy();
    expect(screen.getByText('第 1 次发布')).toBeTruthy();
    expect(screen.queryByText(STORYBOARD_PANEL_VERSION_ID)).toBeNull();
  });

  it('lets a creator switch storyboard scenes without asking AI again', async () => {
    const getAutonomousSceneCreation = vi.fn(async () => null);
    const getStoryboardWorkspace = vi.fn(async () => formalStoryboardWorkspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousSceneCreation,
          getStoryboardWorkspace,
          getStructuredScript: async () => storyboardScriptCollectionWithTwoScenes,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    const selector = await screen.findByRole('combobox', { name: '选择分镜场景' });
    expect((selector as HTMLSelectElement).value).toBe(SCRIPT_SCENE_ID);
    expect(getStoryboardWorkspace).toHaveBeenLastCalledWith({
      projectId: project.projectId,
      scriptSceneId: SCRIPT_SCENE_ID,
    });

    fireEvent.change(selector, { target: { value: SECOND_STORYBOARD_SCRIPT_SCENE_ID } });

    await waitFor(() =>
      expect(getStoryboardWorkspace).toHaveBeenLastCalledWith({
        projectId: project.projectId,
        scriptSceneId: SECOND_STORYBOARD_SCRIPT_SCENE_ID,
      }),
    );
    expect(screen.getByText('内景·旧车站候车室·夜')).toBeTruthy();
    expect(getAutonomousSceneCreation).toHaveBeenLastCalledWith({
      projectId: project.projectId,
      runId: null,
      scriptSceneId: SECOND_STORYBOARD_SCRIPT_SCENE_ID,
    });
  });

  it('starts one-click scene production with the selected model and scene', async () => {
    const running = autonomousSceneRunFixture('running', 0, 'directing');
    const getAutonomousSceneCreation = vi
      .fn<ProjectSpaceBridge['production']['getAutonomousSceneCreation']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(running);
    const getTextModelSettings = vi.fn(async () => productionTextModelSettings);
    const startAutonomousSceneCreation = vi.fn(async () => running);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousSceneCreation,
          getStoryboardWorkspace: async () => formalStoryboardWorkspace,
          getStructuredScript: async () => formalScriptCollection,
          getTextModelSettings,
          startAutonomousSceneCreation,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    const start = await screen.findByRole('button', { name: 'AI 一键完成本场分镜' });
    fireEvent.click(start);
    fireEvent.click(start);

    await waitFor(() => expect(startAutonomousSceneCreation).toHaveBeenCalledOnce());
    expect(getTextModelSettings).toHaveBeenCalledOnce();
    expect(startAutonomousSceneCreation).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      instruction: expect.stringContaining('场面导演、完整镜头序列与完整分镜板'),
      projectId: project.projectId,
      provider: {
        baseUrl: 'https://api.deepseek.com',
        credentialRef: 'nos.credential.ai-provider.deepseek',
        dataOutboundApproved: true,
        modelId: 'deepseek-chat',
        providerId: 'deepseek',
      },
      restartFromStageId: 'directing',
      scriptSceneId: SCRIPT_SCENE_ID,
      target: 'storyboard_formal',
    });
    expect(await screen.findByRole('heading', { name: '正在制作：场面导演' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '停止场面导演' })).toBeTruthy();
  });

  it('polls one-click scene production until the formal storyboard is complete', async () => {
    vi.useFakeTimers();
    const getAutonomousSceneCreation = vi
      .fn<ProjectSpaceBridge['production']['getAutonomousSceneCreation']>()
      .mockResolvedValueOnce(autonomousSceneRunFixture('running', 1, 'shots'))
      .mockResolvedValue(autonomousSceneRunFixture('completed', 3, null));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousSceneCreation,
          getStoryboardWorkspace: async () => formalStoryboardWorkspace,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    selectModule('分镜');
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(screen.getByRole('heading', { name: '正在制作：镜头设计' })).toBeTruthy();
    expect(screen.getByText('1/3')).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    await act(async () => Promise.resolve());

    expect(screen.getByRole('heading', { name: '本场正式分镜已完成' })).toBeTruthy();
    expect(screen.getByText('3/3')).toBeTruthy();
    expect(getAutonomousSceneCreation).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(getAutonomousSceneCreation).toHaveBeenCalledTimes(2);
  });

  it('lets the creator stop an active one-click scene production run', async () => {
    const running = autonomousSceneRunFixture('running', 0, 'directing');
    const cancelled = autonomousSceneRunFixture('cancelled', 0, null);
    const getAutonomousSceneCreation = vi
      .fn<ProjectSpaceBridge['production']['getAutonomousSceneCreation']>()
      .mockResolvedValueOnce(running)
      .mockResolvedValue(cancelled);
    const cancelAutonomousSceneCreation = vi.fn(async () => cancelled);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          cancelAutonomousSceneCreation,
          getAutonomousSceneCreation,
          getStoryboardWorkspace: async () => formalStoryboardWorkspace,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    const stop = await screen.findByRole('button', { name: '停止场面导演' });
    fireEvent.click(stop);
    fireEvent.click(stop);

    await waitFor(() => expect(cancelAutonomousSceneCreation).toHaveBeenCalledOnce());
    expect(cancelAutonomousSceneCreation).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      runId: running.runId,
    });
    expect(await screen.findByRole('heading', { name: '本次制作已停止' })).toBeTruthy();
  });

  it('explains exhausted model credit without exposing the production error code', async () => {
    const onOpenModelSettings = vi.fn();
    const blocked: AutonomousSceneCreationRun = {
      ...autonomousSceneRunFixture('running', 0, 'directing'),
      blocked: {
        code: 'AI_CREDIT_EXHAUSTED',
        message: 'Internal upstream balance diagnostic.',
        stageId: 'directing',
      },
      status: 'blocked',
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousSceneCreation: async () => blocked,
          getStoryboardWorkspace: async () => formalStoryboardWorkspace,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        onOpenModelSettings={onOpenModelSettings}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    expect(await screen.findByRole('heading', { name: 'AI 需要处理后再继续' })).toBeTruthy();
    expect(screen.getByText(/当前模型额度不足/u)).toBeTruthy();
    expect(screen.queryByText(/AI_CREDIT_EXHAUSTED|Internal upstream/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '切换模型' }));
    expect(onOpenModelSettings).toHaveBeenCalledOnce();
  });

  it('shows scene generation readiness and handoff specifications without another AI request', async () => {
    const getSceneMediaGenerationHandoff = vi.fn(async () => formalMediaGenerationWorkspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getSceneMediaGenerationHandoff,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('生成');
    expect(await screen.findByRole('heading', { name: '工作台' })).toBeTruthy();
    expect(getSceneMediaGenerationHandoff).toHaveBeenCalledWith({
      projectId: project.projectId,
      scriptSceneId: SCRIPT_SCENE_ID,
    });
    expect(screen.getByText('可生成')).toBeTruthy();
    expect(
      screen.getByText('正式分镜、节奏与连续性已锁定，可以选择外部图片或视频服务继续生成。'),
    ).toBeTruthy();

    expect(screen.getByText('父亲的手册第一次进入画面')).toBeTruthy();
    expect(screen.getByText('顾鸣把潮湿的手册推到灯下。')).toBeTruthy();
    expect(screen.getByText(/1920 × 1080 · 允许云端生成/u)).toBeTruthy();
    expect(screen.getByText('参考约束：人物形象、场景环境')).toBeTruthy();
    expect(screen.queryByText(MEDIA_GENERATION_HANDOFF_VERSION_ID)).toBeNull();
  });

  it('在四页签生成模块中展示可视化提示词模板', async () => {
    const saveMediaPromptTemplate = vi.fn<
      ProjectSpaceBridge['mediaGeneration']['savePromptTemplate']
    >(async () => {
      throw new Error('测试结束后不继续刷新');
    });
    const getMediaGenerationWorkspace = vi.fn(
      async (projectId: string): Promise<MediaGenerationWorkspace> => ({
        assets: [],
        bindings: [],
        connections: [],
        jobs: [],
        presets: [],
        projectId,
        promptTemplates: [
          {
            createdAt: NOW,
            current: {
              changeSummary: '系统初始版本',
              createdAt: NOW,
              negativeTemplate: 'extra limbs, misaligned views, text, watermark',
              parentVersionId: null,
              positiveTemplate: '同一人物，正面、侧面、背面三视图，保持造型一致',
              projectTypeConstraints: {},
              variableSchema: {},
              version: 1,
              versionId: '424c8ca0-4161-4c39-b4e6-17ddd5da725f',
            },
            id: '03b79017-74d5-44fb-9133-a4dfb7f75133',
            locale: 'zh-CN',
            mediaKind: 'image',
            name: '人物标准三视图',
            projectId,
            scope: 'character',
            sourceType: 'builtin',
            updatedAt: NOW,
          },
        ],
      }),
    );
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getMediaGenerationWorkspace,
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getStructuredScript: async () => formalScriptCollection,
          saveMediaPromptTemplate,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('生成');
    expect(await screen.findByRole('button', { name: '工作台' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '查看素材' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '生成任务' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '提示词模板' }));

    expect(await screen.findByRole('heading', { name: '人物标准三视图' })).toBeTruthy();
    expect(screen.getByText('系统内置')).toBeTruthy();
    expect(getMediaGenerationWorkspace).toHaveBeenCalledWith(project.projectId);
    fireEvent.click(screen.getByRole('button', { name: '复制并修改' }));
    fireEvent.change(screen.getByLabelText('英文正向提示词'), {
      target: {
        value:
          'Live-action character turnaround reference, contemporary China, strict orthographic views, natural standing pose.',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存为新版本' }));
    await waitFor(() => expect(saveMediaPromptTemplate).toHaveBeenCalledOnce());
    expect(saveMediaPromptTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedCurrentVersionId: null,
        locale: 'zh-CN',
        name: '人物标准三视图（项目版）',
        positiveTemplate:
          'Live-action character turnaround reference, contemporary China, strict orthographic views, natural standing pose.',
        projectId: project.projectId,
      }),
    );
    expect(saveMediaPromptTemplate.mock.calls[0]?.[0]).not.toHaveProperty('id');
  });

  it('切换生成页签时重新读取跨页签保存的预设', async () => {
    const promptVersionId = '424c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const presetVersionId = '524c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const workflowVersionId = '624c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const emptyWorkspace: MediaGenerationWorkspace = {
      assets: [],
      bindings: [],
      connections: [],
      jobs: [],
      presets: [],
      projectId: project.projectId,
      promptTemplates: [],
    };
    const refreshedWorkspace: MediaGenerationWorkspace = {
      ...emptyWorkspace,
      presets: [
        {
          createdAt: NOW,
          current: {
            changeSummary: '桌面端保存',
            connectionId: null,
            createdAt: NOW,
            defaultParameters: { candidateCount: 1 },
            parentVersionId: null,
            promptTemplateVersionId: promptVersionId,
            supportedTargetTypes: ['character'],
            version: 1,
            versionId: presetVersionId,
            workflowProfileVersionId: workflowVersionId,
          },
          id: '724c8ca0-4161-4c39-b4e6-17ddd5da725f',
          mediaKind: 'image',
          name: '午夜回响人物标准图',
          projectId: project.projectId,
          updatedAt: NOW,
        },
      ],
      promptTemplates: [
        {
          createdAt: NOW,
          current: {
            changeSummary: '桌面端保存',
            createdAt: NOW,
            negativeTemplate: '不要文字和水印',
            parentVersionId: null,
            positiveTemplate: '林晚秋，正面全身，自然站姿',
            projectTypeConstraints: {},
            variableSchema: {},
            version: 1,
            versionId: promptVersionId,
          },
          id: '824c8ca0-4161-4c39-b4e6-17ddd5da725f',
          locale: 'zh-CN',
          mediaKind: 'image',
          name: '午夜回响人物标准图',
          projectId: project.projectId,
          scope: 'character',
          sourceType: 'user',
          updatedAt: NOW,
        },
      ],
    };
    const getMediaGenerationWorkspace = vi
      .fn<ProjectSpaceBridge['mediaGeneration']['getWorkspace']>()
      .mockResolvedValueOnce(emptyWorkspace)
      .mockResolvedValue(refreshedWorkspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getMediaGenerationWorkspace,
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
        navigationRequest={{ projectId: project.projectId, moduleId: 'generation', requestId: 1 }}
      />,
    );
    await screen.findByRole('heading', { name: '工作台' });

    expect(await screen.findByText(/先导入并发布一个 ComfyUI 工作流/u)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '提示词模板' }));
    expect(await screen.findByRole('heading', { name: '午夜回响人物标准图' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '工作台' }));

    expect(((await screen.findByLabelText('生成预设')) as HTMLSelectElement).value).toBe(
      presetVersionId,
    );
    expect(getMediaGenerationWorkspace).toHaveBeenCalledTimes(3);
  });

  it.each(['compatible', 'character_reference', 'seed'] as const)(
    'validates a ComfyUI job before submission (%s)',
    async (requiredInput) => {
      const promptVersionId = '424c8ca0-4161-4c39-b4e6-17ddd5da725f';
      const presetVersionId = '524c8ca0-4161-4c39-b4e6-17ddd5da725f';
      const workflowVersionId = '624c8ca0-4161-4c39-b4e6-17ddd5da725f';
      const mediaWorkspace: MediaGenerationWorkspace = {
        assets: [],
        bindings: [],
        connections: [],
        jobs: [],
        presets: [
          {
            createdAt: NOW,
            current: {
              changeSummary: '绑定本机图片工作流',
              connectionId: null,
              createdAt: NOW,
              defaultParameters: { candidateCount: 1 },
              parentVersionId: null,
              promptTemplateVersionId: promptVersionId,
              supportedTargetTypes: ['character'],
              version: 1,
              versionId: presetVersionId,
              workflowProfileVersionId: workflowVersionId,
            },
            id: '724c8ca0-4161-4c39-b4e6-17ddd5da725f',
            mediaKind: 'image',
            name: '人物正面全身图',
            projectId: project.projectId,
            updatedAt: NOW,
          },
        ],
        projectId: project.projectId,
        promptTemplates: [
          {
            createdAt: NOW,
            current: {
              changeSummary: '项目模板',
              createdAt: NOW,
              negativeTemplate: '人物变形，服装变化，文字水印',
              parentVersionId: null,
              positiveTemplate: '现代中国城市，真人写实，人物正面全身，自然站姿',
              projectTypeConstraints: {},
              variableSchema: {},
              version: 1,
              versionId: promptVersionId,
            },
            id: '824c8ca0-4161-4c39-b4e6-17ddd5da725f',
            locale: 'zh-CN',
            mediaKind: 'image',
            name: '人物正面全身图',
            projectId: project.projectId,
            scope: 'character',
            sourceType: 'user',
            updatedAt: NOW,
          },
        ],
      };
      const createMediaGenerationJob = vi.fn<ProjectSpaceBridge['mediaGeneration']['createJob']>(
        async (input) => ({
          attempts: [],
          candidates: [],
          connectorType: 'comfyui',
          contextSnapshot: input.contextSnapshot,
          createdAt: NOW,
          effectiveNegativePrompt: input.effectiveNegativePrompt,
          effectivePositivePrompt: input.effectivePositivePrompt,
          finishedAt: null,
          id: '924c8ca0-4161-4c39-b4e6-17ddd5da725f',
          parametersSnapshot: input.parametersSnapshot,
          presetVersionId: input.presetVersionId,
          projectId: input.projectId,
          role: input.role,
          status: 'preparing',
          targetId: input.targetId,
          targetType: input.targetType,
          updatedAt: NOW,
          workflowProfileVersionId: workflowVersionId,
        }),
      );
      render(
        <ProjectSpacePanel
          bridge={projectSpaceBridge({
            createMediaGenerationJob,
            getWorkflowCatalog: async () => {
              const catalog = workflowCatalogFixture(workflowVersionId);
              return {
                ...catalog,
                profiles: catalog.profiles.map((profile) => ({
                  ...profile,
                  manifest: {
                    ...profile.manifest,
                    inputSlots: [
                      ...profile.manifest.inputSlots,
                      ...(requiredInput !== 'compatible'
                        ? [
                            {
                              slotId: requiredInput,
                              required: true,
                              inputName: 'image',
                              nodeId: '3',
                              valueType: 'artifact' as const,
                            },
                          ]
                        : []),
                    ],
                  },
                })),
              };
            },
            getMediaGenerationWorkspace: async () => mediaWorkspace,
            getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
            getSeriesContext: async () => ({
              ...versionedCharacterContext(),
              characterVisual: characterVisualDocument,
            }),
            getStructuredScript: async () => formalScriptCollection,
          })}
          onClose={() => {}}
          project={project}
        />,
      );
      await screen.findByRole('heading', { name: '总览' });
      selectModule('生成');

      expect(await screen.findByRole('heading', { name: '生成工作台' })).toBeTruthy();
      const target = screen.getByLabelText('生成对象') as HTMLSelectElement;
      expect(target.tagName).toBe('SELECT');
      expect(target.value).toBe('son');
      expect(within(target).getByRole('option', { name: '林舟' })).toBeTruthy();
      expect((screen.getByLabelText('素材用途') as HTMLSelectElement).value).toBe('正面全身标准图');
      expect(
        (screen.getByLabelText('英文正向提示词（可随意修改）') as HTMLTextAreaElement).value,
      ).toBe('二维动漫人物设定，林舟，正面全身，清瘦挺拔，深灰旧风衣，右眉骨旧伤。');
      expect(await screen.findByText(/仅支持正向提示词/u)).toBeTruthy();
      expect(
        (screen.getByLabelText('负向提示词（当前工作流不支持）') as HTMLTextAreaElement).disabled,
      ).toBe(true);
      fireEvent.change(screen.getByLabelText('英文正向提示词（可随意修改）'), {
        target: {
          value:
            'Production-ready 2D animation character reference, strict front full-body view, lean build, worn dark-gray coat, old scar over the right brow, soft rainy-night light.',
        },
      });
      fireEvent.click(screen.getByRole('button', { name: '生成 1 个候选' }));

      if (requiredInput !== 'compatible') {
        expect(
          await screen.findByText(
            requiredInput === 'seed'
              ? /请补齐工作流必需的参数：随机种子/u
              : /尚不支持此工作流必需的输入：人物参考图/u,
          ),
        ).toBeTruthy();
        expect(createMediaGenerationJob).not.toHaveBeenCalled();
        return;
      }
      await waitFor(() => expect(createMediaGenerationJob).toHaveBeenCalledOnce());
      expect(createMediaGenerationJob).toHaveBeenCalledWith(
        expect.objectContaining({
          contextSnapshot: expect.objectContaining({ targetName: '林舟' }),
          effectiveNegativePrompt: '',
          effectivePositivePrompt:
            'Production-ready 2D animation character reference, strict front full-body view, lean build, worn dark-gray coat, old scar over the right brow, soft rainy-night light.',
          parametersSnapshot: expect.objectContaining({ candidateCount: 1 }),
          presetVersionId,
          projectId: project.projectId,
          role: '正面全身标准图',
          targetId: 'son',
          targetType: 'character',
        }),
      );
    },
  );

  it('plays and releases a verified generated video from the media library', async () => {
    const createObjectURL = vi.fn(() => 'blob:narrativeos-generated-video');
    const revokeObjectURL = vi.fn();
    class TestUrl extends URL {}
    Object.assign(TestUrl, { createObjectURL, revokeObjectURL });
    vi.stubGlobal('URL', TestUrl);
    const readMediaPreview = vi.fn(async () => ({
      bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
      mediaType: 'video/mp4' as const,
      sha256: 'd'.repeat(64),
    }));
    const videoAssetId = '924c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const videoArtifactId = 'a24c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const mediaWorkspace: MediaGenerationWorkspace = {
      assets: [
        {
          createdAt: NOW,
          current: {
            artifactId: videoArtifactId,
            candidateId: 'b24c8ca0-4161-4c39-b4e6-17ddd5da725f',
            createdAt: NOW,
            generationSnapshot: {
              context: {
                generationHandoffVersionId: '224c8ca0-4161-4c39-b4e6-17ddd5da725f',
              },
              source: 'comfyui',
            },
            id: 'c24c8ca0-4161-4c39-b4e6-17ddd5da725f',
            parentVersionId: null,
            version: 1,
          },
          id: videoAssetId,
          mediaKind: 'video',
          name: '林晚秋雨夜回望',
          projectId: project.projectId,
          state: 'active',
          updatedAt: NOW,
          versions: [
            {
              artifactId: videoArtifactId,
              candidateId: 'b24c8ca0-4161-4c39-b4e6-17ddd5da725f',
              createdAt: NOW,
              generationSnapshot: {
                context: {
                  generationHandoffVersionId: '224c8ca0-4161-4c39-b4e6-17ddd5da725f',
                },
              },
              id: 'c24c8ca0-4161-4c39-b4e6-17ddd5da725f',
              parentVersionId: null,
              version: 1,
            },
          ],
        },
      ],
      bindings: [
        {
          assetId: videoAssetId,
          boundAt: NOW,
          id: '324c8ca0-4161-4c39-b4e6-17ddd5da725f',
          isPrimary: true,
          projectId: project.projectId,
          role: '分镜视频',
          targetId: '第1集第1场分镜1',
          targetType: 'storyboard_panel',
        },
      ],
      connections: [],
      jobs: [],
      presets: [],
      projectId: project.projectId,
      promptTemplates: [],
    };
    const view = render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getMediaGenerationWorkspace: async () => mediaWorkspace,
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getStructuredScript: async () => formalScriptCollection,
          readMediaPreview,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });
    selectModule('生成');
    fireEvent.click(screen.getByRole('button', { name: '查看素材' }));
    fireEvent.click(await screen.findByRole('button', { name: '生成素材' }));

    const video = await screen.findByLabelText('林晚秋雨夜回望');
    expect(video.tagName).toBe('VIDEO');
    expect(video.getAttribute('src')).toBe('blob:narrativeos-generated-video');
    expect(readMediaPreview).toHaveBeenCalledWith(project.projectId, videoArtifactId);
    expect(screen.getByText(/分镜已经更新，这份素材可能过期/u)).toBeTruthy();
    expect(screen.getByText('版本历史（1）')).toBeTruthy();

    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:narrativeos-generated-video');
  });

  it('lets a consumer retry a failed ComfyUI task without recreating it', async () => {
    const failedJobId = 'd24c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const failedJob: MediaGenerationWorkspace['jobs'][number] = {
      attempts: [
        {
          attemptNumber: 1,
          errorCode: 'WORKFLOW_DEPENDENCY_MISSING',
          errorMessage: '工作流缺少所需模型，请补齐后重试。',
          externalJobId: null,
          externalMetadata: {},
          finishedAt: NOW,
          id: 'e24c8ca0-4161-4c39-b4e6-17ddd5da725f',
          jobId: failedJobId,
          progress: 0,
          startedAt: NOW,
          status: 'failed',
        },
      ],
      candidates: [],
      connectorType: 'comfyui',
      contextSnapshot: {},
      createdAt: NOW,
      effectiveNegativePrompt: '人物变形，文字水印',
      effectivePositivePrompt: '林晚秋，现代中国，真人写实，雨夜回望',
      finishedAt: NOW,
      id: failedJobId,
      parametersSnapshot: {},
      presetVersionId: 'f24c8ca0-4161-4c39-b4e6-17ddd5da725f',
      projectId: project.projectId,
      role: '雨夜回望镜头',
      status: 'failed',
      targetId: '林晚秋',
      targetType: 'character',
      updatedAt: NOW,
      workflowProfileVersionId: '124c8ca0-4161-4c39-b4e6-17ddd5da725f',
    };
    const workspace: MediaGenerationWorkspace = {
      assets: [],
      bindings: [],
      connections: [],
      jobs: [failedJob],
      presets: [],
      projectId: project.projectId,
      promptTemplates: [],
    };
    const retryMediaGenerationJob = vi.fn(async () => failedJob);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getMediaGenerationWorkspace: async () => workspace,
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getStructuredScript: async () => formalScriptCollection,
          retryMediaGenerationJob,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });
    selectModule('生成');
    fireEvent.click(await screen.findByRole('button', { name: '生成任务' }));
    fireEvent.click(await screen.findByRole('button', { name: '修复后重试' }));

    await waitFor(() => expect(retryMediaGenerationJob).toHaveBeenCalledOnce());
    expect(retryMediaGenerationJob).toHaveBeenCalledWith({
      jobId: failedJobId,
      projectId: project.projectId,
    });
  });

  it('starts the whole scene image run once and refreshes its durable progress', async () => {
    const running = scenePanelImageGenerationRunFixture('running');
    const getScenePanelImageGeneration = vi
      .fn<NonNullable<ProjectSpaceBridge['production']['getScenePanelImageGeneration']>>()
      .mockRejectedValueOnce(new Error('NOT_FOUND: no image run'))
      .mockResolvedValue(running);
    const startScenePanelImageGeneration = vi.fn(async () => running);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getScenePanelImageGeneration,
          getStructuredScript: async () => formalScriptCollection,
          startScenePanelImageGeneration,
        })}
        onClose={() => {}}
        project={project}
        navigationRequest={{ projectId: project.projectId, moduleId: 'generation', requestId: 1 }}
      />,
    );
    await screen.findByRole('heading', { name: '工作台' });

    const start = await screen.findByRole('button', { name: 'AI 生成本场全部关键画面' });
    fireEvent.click(start);
    fireEvent.click(start);

    await waitFor(() => expect(startScenePanelImageGeneration).toHaveBeenCalledOnce());
    expect(startScenePanelImageGeneration).toHaveBeenCalledWith({
      generationHandoffContentHash: formalMediaGenerationHandoff.contentHash,
      generationHandoffVersionId: formalMediaGenerationHandoff.generationHandoffVersionId,
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      scriptSceneId: SCRIPT_SCENE_ID,
    });
    expect(await screen.findByRole('heading', { name: '正在生成并写入正式分镜' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '停止生成' })).toBeTruthy();
    expect(getScenePanelImageGeneration).toHaveBeenLastCalledWith({
      projectId: project.projectId,
      runId: null,
      scriptSceneId: SCRIPT_SCENE_ID,
    });
  });

  it('guides a creator to configure the image model and retry a blocked run', async () => {
    vi.useFakeTimers();
    const blocked = scenePanelImageGenerationRunFixture('blocked', 'PROVIDER_NOT_CONFIGURED');
    const getScenePanelImageGeneration = vi.fn(async () => blocked);
    const retryScenePanelImageGeneration = vi.fn(async () => blocked);
    const onOpenModelSettings = vi.fn();
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getScenePanelImageGeneration,
          getStructuredScript: async () => formalScriptCollection,
          retryScenePanelImageGeneration,
        })}
        onClose={() => {}}
        onOpenModelSettings={onOpenModelSettings}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());
    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();

    selectModule('生成');
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());
    expect(screen.getByRole('heading', { name: '需要处理后继续' })).toBeTruthy();
    expect(screen.getAllByText(/还没有可用的图片模型或凭证/u)).toHaveLength(2);
    expect(screen.queryByText(/PROVIDER_NOT_CONFIGURED/u)).toBeNull();
    const callsAfterLoad = getScenePanelImageGeneration.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(4_500));
    expect(getScenePanelImageGeneration).toHaveBeenCalledTimes(callsAfterLoad);
    expect(screen.getByRole('button', { name: '配置图片模型' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '配置图片模型' }));
    expect(onOpenModelSettings).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: '修复后继续生成' }));
    await act(async () => Promise.resolve());
    expect(retryScenePanelImageGeneration).toHaveBeenCalledOnce();
    expect(retryScenePanelImageGeneration).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      runId: blocked.runId,
    });
  });

  it('renders and releases a verified storyboard image preview', async () => {
    const createObjectURL = vi.fn(() => 'blob:narrativeos-storyboard-preview');
    const revokeObjectURL = vi.fn();
    class TestUrl extends URL {}
    Object.assign(TestUrl, { createObjectURL, revokeObjectURL });
    vi.stubGlobal('URL', TestUrl);
    const readImagePreview = vi.fn(async () => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mediaType: 'image/png' as const,
      sha256: 'f'.repeat(64),
    }));
    const view = render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getStoryboardWorkspace: async () => formalStoryboardWorkspace,
          getStructuredScript: async () => formalScriptCollection,
          readImagePreview,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    const image = await screen.findByRole('img', {
      name: '分镜画面：父亲的手册第一次进入画面',
    });
    expect(image.getAttribute('src')).toBe('blob:narrativeos-storyboard-preview');
    expect(readImagePreview).toHaveBeenCalledWith(
      project.projectId,
      '50000000-0000-4000-8000-000000000008',
    );
    expect(createObjectURL).toHaveBeenCalledOnce();

    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:narrativeos-storyboard-preview');
  });

  it('limits the storyboard board to four image previews at a time', async () => {
    const basePanel = formalStoryboardWorkspace.panelVersions[0];
    const baseTiming = formalStoryboardWorkspace.currentTimingPlan;
    const baseItem = baseTiming?.items[0];
    if (basePanel === undefined || baseTiming === null || baseItem === undefined) {
      throw new Error('Storyboard fixture requires one timed panel.');
    }
    const panels = Array.from({ length: 5 }, (_, index) => ({
      ...basePanel,
      artifact:
        basePanel.artifact === null
          ? null
          : {
              ...basePanel.artifact,
              artifactId: `60000000-0000-4000-8002-${String(index + 1).padStart(12, '0')}`,
            },
      panelVersionId: `60000000-0000-4000-8003-${String(index + 1).padStart(12, '0')}`,
    }));
    const workspace = {
      ...formalStoryboardWorkspace,
      currentTimingPlan: {
        ...baseTiming,
        items: panels.map((panel, index) => ({
          ...baseItem,
          panelVersionIds: [panel.panelVersionId],
          sequenceItemId: `60000000-0000-4000-8004-${String(index + 1).padStart(12, '0')}`,
        })),
      },
      panelVersions: panels,
    } as unknown as StoryboardWorkspace;
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getStoryboardWorkspace: async () => workspace,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('分镜');
    expect(await screen.findByText('第 1/2 页')).toBeTruthy();
    expect(screen.getAllByText('父亲的手册第一次进入画面')).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(await screen.findByText('第 2/2 页')).toBeTruthy();
    expect(screen.getAllByText('父亲的手册第一次进入画面')).toHaveLength(1);
  });

  it('never treats an active image run from an older handoff as the current task', async () => {
    const outdatedRun: ScenePanelImageGenerationRun = {
      ...scenePanelImageGenerationRunFixture('running'),
      generationHandoffContentHash: 'c'.repeat(64),
      generationHandoffVersionId: '60000000-0000-4000-8000-000000000099',
    };
    const cancelScenePanelImageGeneration = vi.fn(async () => outdatedRun);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          cancelScenePanelImageGeneration,
          getSceneMediaGenerationHandoff: async () => formalMediaGenerationWorkspace,
          getScenePanelImageGeneration: async () => outdatedRun,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('生成');
    expect(await screen.findByRole('heading', { name: '先停止旧版画面任务' })).toBeTruthy();
    expect(screen.getByText(/不会绑定到当前版本/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'AI 生成本场全部关键画面' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '停止旧任务' }));
    await waitFor(() => expect(cancelScenePanelImageGeneration).toHaveBeenCalledOnce());
    expect(cancelScenePanelImageGeneration).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      runId: outdatedRun.runId,
    });
  });

  it('paginates large generation handoffs before loading their image previews', async () => {
    const firstUnit = formalMediaGenerationHandoff.units[0];
    if (firstUnit === undefined) throw new Error('Media generation fixture requires one unit.');
    const units = Array.from({ length: 5 }, (_, index) => ({
      ...firstUnit,
      unitId: `60000000-0000-4000-8001-${String(index + 1).padStart(12, '0')}`,
    }));
    const workspace = {
      ...formalMediaGenerationWorkspace,
      currentHandoff: { ...formalMediaGenerationHandoff, units },
    } as unknown as SceneMediaGenerationWorkspace;
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getSceneMediaGenerationHandoff: async () => workspace,
          getStructuredScript: async () => formalScriptCollection,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('生成');
    expect(await screen.findByText('第 1/2 页')).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: '父亲的手册第一次进入画面' })).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(await screen.findByText('第 2/2 页')).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: '父亲的手册第一次进入画面' })).toHaveLength(1);
  });

  it('translates every screenplay episode state into a creator-facing next step', async () => {
    const states: ScreenplayAgentWorkspace['episodes'][number]['state'][] = [
      'unplanned',
      'planned',
      'generating',
      'reviewable',
      'draft',
      'failed',
    ];
    const workspace: ScreenplayAgentWorkspace = {
      ...emptyScreenplayWorkspace,
      episodes: states.map((state, index) => ({
        episodeContractId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        episodeNumber: index + 1,
        narrativeRealizationId: null,
        sceneContractIds: [],
        seasonNumber: 1,
        state,
        structuredScriptVersionId: null,
        title: `分集 ${String(index + 1)}`,
      })),
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getScreenplayAgentWorkspace: async () => workspace })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    selectModule('剧本');
    await screen.findByText(/剧情待规划/u);
    for (const label of ['剧情待规划', '待写剧本', '正在生成', '待确认', '正式草稿', '生成失败']) {
      expect(screen.getAllByText(new RegExp(label, 'u')).length).toBeGreaterThan(0);
    }
    expect(screen.getByText('先补全这一集的剧情规划')).toBeTruthy();
    expect(screen.getByText('完成后进入待确认')).toBeTruthy();
    expect(screen.getByText('请在待确认中审阅')).toBeTruthy();
  });

  it('retries a failed project query', async () => {
    const getOverview = vi
      .fn<(projectId: string) => Promise<NarrativeOverview | null>>()
      .mockRejectedValueOnce(new Error('Kernel 暂时不可用'))
      .mockResolvedValueOnce(null);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getOverview })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect((await screen.findByRole('alert')).textContent).toContain('Kernel 暂时不可用');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(
      await screen.findByText('在对话中描述你的故事，AI 建立的正式内容会出现在这里。'),
    ).toBeTruthy();
    expect(getOverview).toHaveBeenCalledTimes(2);
  });

  it('refreshes committed content even when the current view is pinned', async () => {
    const getOverview = vi.fn(async () => null);
    const runtime = projectSpaceBridge({ getOverview });
    const { rerender } = render(
      <ProjectSpacePanel
        bridge={runtime}
        contentRevision={0}
        onClose={() => {}}
        project={project}
      />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: '固定当前视图' }));
    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        contentRevision={1}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    expect(getOverview).toHaveBeenCalledTimes(2);

    expect((screen.getByRole('button', { name: '跟随 AI' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: '取消固定' }));
    fireEvent.click(screen.getByRole('button', { name: '跟随 AI' }));
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(3));
    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        contentRevision={2}
        onClose={() => {}}
        project={project}
      />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(4));
  });

  it('reloads Pending when returning after a background candidate completed', async () => {
    const finalWorkspace: StoryAgentWorkspace = {
      ...storyCandidateWorkspace,
      latestCandidate:
        storyCandidateWorkspace.latestCandidate === null
          ? null
          : {
              ...storyCandidateWorkspace.latestCandidate,
              content: {
                ...storyCandidateWorkspace.latestCandidate.content,
                title: '雨夜站台·最终校正版',
              },
            },
    };
    const getStoryAgentWorkspace = vi
      .fn<(projectId: string) => Promise<StoryAgentWorkspace>>()
      .mockResolvedValueOnce(storyCandidateWorkspace)
      .mockResolvedValue(finalWorkspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '待确认的 AI 候选',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '雨夜站台' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '进度' }));
    await screen.findByRole('heading', { name: '进度' });
    fireEvent.click(screen.getByRole('button', { name: '待确认' }));

    expect(await screen.findByRole('heading', { name: '雨夜站台·最终校正版' })).toBeTruthy();
    expect(getStoryAgentWorkspace).toHaveBeenCalledTimes(2);
  });

  it('follows a structured AI focus and highlights the matching project object', async () => {
    const getOverview = vi.fn(async () => narrativeOverview);
    const getStoryKnowledgeSnapshot = vi.fn(async () => storyKnowledgeSnapshot);
    const runtime = projectSpaceBridge({ getOverview, getStoryKnowledgeSnapshot });
    const { rerender } = render(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={null}
        onClose={() => {}}
        project={project}
      />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(1));

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('story', 'characters', {
          key: `entity:${CHARACTER_ID}`,
          label: '人物顾鸣',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '人物' })).toBeTruthy();
    expect(await screen.findByText('林舟')).toBeTruthy();
    expect(screen.getByText('寻找失落记忆的航海家。')).toBeTruthy();
    expect(screen.getByText('父子关系：父亲（父母）')).toBeTruthy();
    expect(screen.getByText('人物目标：查明父亲失踪的真相')).toBeTruthy();
    expect(screen.getByText('知识版本')).toBeTruthy();
    expect(screen.getByText('AI 正在查看 人物顾鸣')).toBeTruthy();
    expect(screen.getByText('林舟').closest('article')?.dataset.aiFocused).toBe('true');
    expect(getStoryKnowledgeSnapshot).toHaveBeenCalledOnce();
  });

  it('keeps the AI-editable character knowledge visible without production looks', async () => {
    const getOverview = vi.fn(async () => narrativeOverview);
    const getVisualBible = vi.fn(async () => visualBibleWorkspace);
    const runtime = projectSpaceBridge({
      getOverview,
      getStoryKnowledgeSnapshot: async () => storyKnowledgeSnapshot,
      getVisualBible,
    });
    render(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('story', 'characters', { label: '人物档案' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '人物' })).toBeTruthy();
    expect(await screen.findByText('寻找失落记忆的航海家。')).toBeTruthy();
    expect(screen.getAllByText('人物知识节点 · AI 可修改')).toHaveLength(2);
    expect(screen.getAllByText('当前事实')).toHaveLength(2);
    expect(getVisualBible).not.toHaveBeenCalled();
  });

  it('shows the complete AI-authored character package from the v2 knowledge snapshot', async () => {
    const getWorldState = vi.fn();
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getStoryKnowledgeSnapshot: async () => ({
            ...storyKnowledgeSnapshot,
            characterDesign: characterDesignSnapshot,
          }),
          getWorldState,
        })}
        focusRequest={focusRequest('story', 'characters', { label: '完整人物设计' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('完整人物设计 · 第 1 版')).toBeTruthy();
    expect(screen.getByText('外在目标：在末班车前找到父亲。')).toBeTruthy();
    expect(screen.getByText('欲望：为父亲的失踪找到确定答案。')).toBeTruthy();
    expect(screen.getByText('第 1 集：彼此回避 → 开始对质（父亲留下的车票出现）')).toBeTruthy();
    expect(getWorldState).not.toHaveBeenCalled();
  });

  it('shows versioned character documents without consulting the knowledge projection', async () => {
    const getStoryKnowledgeSnapshot = vi.fn(async () => storyKnowledgeSnapshot);
    const getSeriesContext = vi.fn(async () => versionedCharacterContext());
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getSeriesContext, getStoryKnowledgeSnapshot })}
        focusRequest={focusRequest('story', 'characters', { label: '完整人物设计' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('完整人物设计 · 第 2 版 · 关系第 3 版')).toBeTruthy();
    expect(screen.getByText('父子围绕失踪真相形成深层对抗。')).toBeTruthy();
    expect(screen.getByText('外在目标：在末班车前找到父亲。')).toBeTruthy();
    expect(screen.getByText('第 1 集：彼此回避 → 开始对质（父亲留下的车票出现）')).toBeTruthy();
    expect(getSeriesContext).toHaveBeenCalledWith(project.projectId);
    expect(getStoryKnowledgeSnapshot).not.toHaveBeenCalled();
  });

  it('shows the project visual profile, character identity, and separately editable prompt pairs', async () => {
    const getSeriesContext = vi.fn(async () => ({
      ...versionedCharacterContext(),
      characterVisual: characterVisualDocument,
    }));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getSeriesContext })}
        focusRequest={focusRequest('story', 'characters', { label: '人物视觉设定' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('项目视觉本体 · AI 可修改')).toBeTruthy();
    expect(screen.getByText(/二维动漫 · 都市悬疑动漫 · 赛璐璐分层上色/u)).toBeTruthy();
    expect(screen.getByText(/中国；东部沿海；雾港市；旧车站片区；当代/u)).toBeTruthy();
    expect(screen.getByText('视觉身份与基础装造')).toBeTruthy();
    expect(screen.getByText('三视图 · 正面全身 · 第 1 版')).toBeTruthy();

    fireEvent.click(screen.getByText('三视图 · 正面全身 · 第 1 版'));
    expect(screen.getByText('正向提示词')).toBeTruthy();
    expect(screen.getByText('反向提示词')).toBeTruthy();
    expect(screen.getByText(/二维动漫人物设定，林舟，正面全身/u)).toBeTruthy();
    expect(screen.getByText(/不要改变右眉骨旧伤/u)).toBeTruthy();
  });

  it('shows the adopted character image in its matching visual slot', async () => {
    const createObjectURL = vi.fn(() => 'blob:narrativeos-character-visual');
    const revokeObjectURL = vi.fn();
    class TestUrl extends URL {}
    Object.assign(TestUrl, { createObjectURL, revokeObjectURL });
    vi.stubGlobal('URL', TestUrl);
    const artifactId = 'aa8c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const assetId = 'ab8c8ca0-4161-4c39-b4e6-17ddd5da725f';
    const readImagePreview = vi.fn(async () => ({
      bytes: new Uint8Array([137, 80, 78, 71]),
      mediaType: 'image/png' as const,
      sha256: 'a'.repeat(64),
    }));
    const mediaWorkspace: MediaGenerationWorkspace = {
      assets: [
        {
          createdAt: NOW,
          current: {
            artifactId,
            candidateId: 'ac8c8ca0-4161-4c39-b4e6-17ddd5da725f',
            createdAt: NOW,
            generationSnapshot: {},
            id: 'ad8c8ca0-4161-4c39-b4e6-17ddd5da725f',
            parentVersionId: 'ae8c8ca0-4161-4c39-b4e6-17ddd5da725f',
            version: 2,
          },
          id: assetId,
          mediaKind: 'image',
          name: '林舟-正面全身标准图',
          projectId: project.projectId,
          state: 'active',
          updatedAt: NOW,
        },
      ],
      bindings: [
        {
          assetId,
          boundAt: NOW,
          id: 'af8c8ca0-4161-4c39-b4e6-17ddd5da725f',
          isPrimary: true,
          projectId: project.projectId,
          role: '正面全身标准图',
          targetId: '林舟',
          targetType: 'character',
        },
      ],
      connections: [],
      jobs: [],
      presets: [],
      projectId: project.projectId,
      promptTemplates: [],
    };
    const view = render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getMediaGenerationWorkspace: async () => mediaWorkspace,
          getSeriesContext: async () => ({
            ...versionedCharacterContext(),
            characterVisual: characterVisualDocument,
          }),
          readImagePreview,
        })}
        focusRequest={focusRequest('story', 'characters', { label: '人物视觉设定' })}
        onClose={() => {}}
        project={project}
      />,
    );

    const image = await screen.findByRole('img', { name: '林舟 · 三视图 · 正面全身' });
    expect(image.getAttribute('src')).toBe('blob:narrativeos-character-visual');
    expect(screen.getByText('正式素材 · 第 2 版')).toBeTruthy();
    expect(screen.getByText('林舟-正面全身标准图 · 已绑定当前人物')).toBeTruthy();
    expect(readImagePreview).toHaveBeenCalledWith(project.projectId, artifactId);

    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:narrativeos-character-visual');
  });

  it('does not replay a consumed focus after switching projects and returning', async () => {
    const getOverview = vi.fn(async () => null);
    const getPlotPlan = vi.fn(async (input: { readonly projectId: string }) => ({
      currentVersion: null,
      projectId: input.projectId,
      state: 'not_initialized' as const,
    }));
    const runtime = projectSpaceBridge({ getOverview, getPlotPlan });
    const request = focusRequest('script', 'episodes', { label: '分集规划' });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledWith(project.projectId));

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={request}
        onClose={() => {}}
        project={project}
      />,
    );
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={request}
        onClose={() => {}}
        project={otherProject}
      />,
    );
    expect(await screen.findByRole('heading', { name: '总览' })).toBeTruthy();
    await waitFor(() => expect(getOverview).toHaveBeenCalledWith(otherProject.projectId));
    const plotCallsBeforeReturn = getPlotPlan.mock.calls.length;

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={request}
        onClose={() => {}}
        project={project}
      />,
    );
    expect(await screen.findByRole('heading', { name: '总览' })).toBeTruthy();
    await waitFor(() => expect(getOverview.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(getPlotPlan).toHaveBeenCalledTimes(plotCallsBeforeReturn);
    expect(screen.queryByText(/AI (?:正在查看|已定位到)/u)).toBeNull();
  });

  it('holds an AI focus while browsing manually and applies it only after user action', async () => {
    const getOverview = vi.fn(async () => narrativeOverview);
    const getStoryKnowledgeSnapshot = vi.fn(async () => storyKnowledgeSnapshot);
    const runtime = projectSpaceBridge({ getOverview, getStoryKnowledgeSnapshot });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(1));
    selectModule('剧本');
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('story', 'characters', { label: '人物列表' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(screen.getByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.getByText('AI 已定位到 人物列表')).toBeTruthy();
    expect(getStoryKnowledgeSnapshot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '查看' }));
    expect(await screen.findByRole('heading', { name: '人物' })).toBeTruthy();
    await waitFor(() => expect(getStoryKnowledgeSnapshot).toHaveBeenCalledOnce());
    expect(screen.getByText('跟随 AI')).toBeTruthy();
  });

  it('opens one-click progress automatically from manual browsing while respecting pinned views', async () => {
    const running = autonomousProjectRunFixture('running', 0, 'story');
    const runtime = projectSpaceBridge({
      getAutonomousProjectCreation: async () => running,
      getStoryWorkflow: async () => storyWorkflowFixture(0, 'creative_brief'),
    });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    selectModule('剧本');
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();
    const autonomousFocus = {
      ...focusRequest('production', 'progress', { label: '一条龙创作进度' }),
      toolName: 'workflow.start_autonomous_creation',
    };

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={autonomousFocus}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '正在完成：正式故事' })).toBeTruthy();
    expect(screen.queryByText('AI 已定位到 一条龙创作进度')).toBeNull();
    expect(screen.getByText('跟随 AI')).toBeTruthy();
  });

  it('does not move a pinned view until the user explicitly resumes AI follow', async () => {
    const getOverview = vi.fn(async () => null);
    const getPlotPlan = vi.fn(async (input: { readonly projectId: string }) => ({
      currentVersion: null,
      projectId: input.projectId,
      state: 'not_initialized' as const,
    }));
    const runtime = projectSpaceBridge({ getOverview, getPlotPlan });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '固定当前视图' }));

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('script', 'episodes', { label: '第 2 集' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();
    expect(screen.getByText('AI 已定位到 第 2 集')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '查看' })).toBeNull();
    expect(getPlotPlan).not.toHaveBeenCalled();

    const followButton = screen.getByRole('button', { name: '跟随 AI' }) as HTMLButtonElement;
    expect(followButton.disabled).toBe(true);
    fireEvent.click(followButton);
    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '取消固定' }));
    fireEvent.click(screen.getByRole('button', { name: '查看' }));
    expect(await screen.findByRole('heading', { name: '分集' })).toBeTruthy();
    await waitFor(() => expect(getPlotPlan).toHaveBeenCalledOnce());
  });

  it('shows the complete creative setting and decisions before adoption', async () => {
    const runtime = projectSpaceBridge({
      getCreativeBriefAgentWorkspace: async () => creativeBriefCandidateWorkspace,
      getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
      getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
    });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    await screen.findByRole('heading', { name: '总览' });

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('production', 'pending', { label: '待确认的 AI 候选' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '最后一班渡船' })).toBeTruthy();
    expect(screen.getByText('完整创作设定')).toBeTruthy();
    expect(screen.getByText('故事概览')).toBeTruthy();
    expect(
      screen.getByText('林夏在父亲遗物中发现录音，与维修工周屿沿三处场景追索真相。'),
    ).toBeTruthy();
    expect(screen.getByText('世界规则')).toBeTruthy();
    expect(screen.getByText('林夏最后是否乘船离开？')).toBeTruthy();
    expect(screen.getByText('乘船离开（推荐）')).toBeTruthy();
    expect(screen.getByRole('button', { name: '采纳并写入' })).toBeTruthy();
  });

  it('shows a story candidate in Pending and writes it only after explicit adoption', async () => {
    const adoption = deferred<{
      readonly narrative: NarrativeOverview;
      readonly workspace: StoryAgentWorkspace;
    }>();
    const adoptStoryAgentCandidate = vi.fn(() => adoption.promise);
    const adoptedResult = {
      narrative: narrativeOverview,
      workspace: { ...storyCandidateWorkspace, reviewReadiness: { state: 'closed' as const } },
    };
    const runtime = projectSpaceBridge({
      adoptStoryAgentCandidate,
      getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
      getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
      getStoryAgentWorkspace: async () => storyCandidateWorkspace,
    });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    await screen.findByRole('heading', { name: '总览' });

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('production', 'pending', { label: '待确认的 AI 候选' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '待确认' })).toBeTruthy();
    expect(await screen.findByText('雨夜站台')).toBeTruthy();
    expect(screen.getByText('完整故事核心')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '主角驱动力' })).toBeTruthy();
    expect(screen.getByText('在封站前找到失联的妹妹。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '失败代价' })).toBeTruthy();
    expect(screen.getByText('错失解释误会与重新相认的最后机会。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '故事引擎' })).toBeTruthy();
    expect(screen.getByText('每一条站内线索都缩小范围，也让末班车时间更近。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '情感承诺' })).toBeTruthy();
    expect(screen.getByText('以姐妹彼此认出、愿意重新开始收束。')).toBeTruthy();
    expect(screen.queryByText('这段 rationale 不应该显示')).toBeNull();
    const adoptButton = screen.getByRole('button', { name: '采纳并写入' });
    fireEvent.click(adoptButton);
    fireEvent.click(adoptButton);

    await waitFor(() => expect(adoptStoryAgentCandidate).toHaveBeenCalledOnce());
    expect(adoptStoryAgentCandidate).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateId: STORY_CANDIDATE_ID,
        idempotencyKey: expect.any(String),
        projectId: project.projectId,
      }),
    );
    await act(async () => adoption.resolve(adoptedResult));
  });

  it('shows accepted Story Events as the formal Storyline without exposing internal ids', async () => {
    const getPlotPlan = vi.fn(async (input: { readonly projectId: string }) => ({
      currentVersion: null,
      projectId: input.projectId,
      state: 'not_initialized' as const,
    }));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getOverview: async () => narrativeOverview,
          getPlotPlan,
          getStoryKnowledgeSnapshot: async () => storyKnowledgeSnapshot,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    fireEvent.click(screen.getByRole('button', { name: '故事线' }));

    expect(await screen.findByRole('heading', { name: '末班车进站' })).toBeTruthy();
    expect(screen.getByText('因果事件')).toBeTruthy();
    expect(screen.getByText('末班车驶入暴雨中的旧站台。')).toBeTruthy();
    expect(screen.getByText('林舟（行动者）')).toBeTruthy();
    expect(screen.getByText('雨夜车站')).toBeTruthy();
    expect(screen.getByText('末班车到站是错身事件的因果起点。')).toBeTruthy();
    expect(screen.getByText('故事起点（无前置事件）')).toBeTruthy();
    expect(screen.queryByText(EXISTING_EVENT_ID)).toBeNull();
    expect(screen.queryByText(EXISTING_EVENT_VERSION_ID)).toBeNull();
    expect(getPlotPlan).not.toHaveBeenCalled();
  });

  it('shows v2 world nodes, first-class relationships, and temporal facts together', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getOverview: async () => narrativeOverview,
          getStoryKnowledgeSnapshot: async () => storyKnowledgeSnapshot,
        })}
        onClose={() => {}}
        project={project}
      />,
    );
    await screen.findByRole('heading', { name: '总览' });

    fireEvent.click(screen.getByRole('button', { name: '世界' }));

    expect(await screen.findByRole('heading', { name: '雨夜车站' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '父子关系' })).toBeTruthy();
    expect(screen.getByText('第一类关系')).toBeTruthy();
    expect(screen.getByText('人物目标：查明父亲失踪的真相')).toBeTruthy();
    expect(screen.getByText('#0 起持续有效')).toBeTruthy();
  });

  it('refreshes a manually opened Pending view when a revised plot candidate arrives', async () => {
    let currentPlotWorkspace = plotCandidateWorkspace;
    const getStoryPlotStageAgentWorkspace = vi.fn(async (_projectId, stageId) =>
      stageId === 'plot_structure' ? currentPlotWorkspace : emptyScenePlanningWorkspace,
    );
    const runtime = projectSpaceBridge({
      getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
      getOverview: async () => narrativeOverview,
      getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
      getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
      getStoryPlotStageAgentWorkspace,
      getWorldState: async () => storylineWorldState,
    });
    const { rerender } = render(
      <ProjectSpacePanel bridge={runtime} onClose={() => {}} project={project} />,
    );
    await screen.findByRole('heading', { name: '总览' });
    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        onClose={() => {}}
        project={project}
        navigationRequest={{ projectId: project.projectId, moduleId: 'production', requestId: 1 }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '待确认' }));
    expect(
      await screen.findByText(plotCandidateWorkspace.latestCandidate?.content.summary ?? ''),
    ).toBeTruthy();

    const revisedSummary = '已完成中文校正的第二批剧情结构候选。';
    const latestCandidate = currentPlotWorkspace.latestCandidate;
    if (latestCandidate === null) throw new Error('Plot candidate fixture is missing.');
    currentPlotWorkspace = {
      ...currentPlotWorkspace,
      latestCandidate: {
        ...latestCandidate,
        content: { ...latestCandidate.content, summary: revisedSummary },
      },
    };
    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        contentRevision={1}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText(revisedSummary)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '待确认' })).toBeTruthy();
  });

  it('shows the complete plot structure in readable names before adoption', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getOverview: async () => narrativeOverview,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryPlotStageAgentWorkspace: async (_projectId, stageId) =>
            stageId === 'plot_structure'
              ? completePlotCandidateWorkspace
              : emptyScenePlanningWorkspace,
          getWorldState: async () => storylineWorldState,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '审阅完整剧情结构',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '分集结构与剧情推进' })).toBeTruthy();
    expect(screen.getByText('完整剧情结构')).toBeTruthy();
    expect(screen.getAllByText('回家不是等待被认出，而是主动走向仍在乎的人。')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: '第 1 集 · 雨夜错身' })).toBeTruthy();
    expect(screen.getByText('末班车冲进暴雨，两个相邻车门同时打开。')).toBeTruthy();
    expect(screen.getByText('妹妹的旧照片落在林舟脚边，背面写着当天日期。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '雨夜追认 · 主线 · 建立' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '林舟 · 人物弧' })).toBeTruthy();
    expect(screen.getByText('从回避旧事转为主动追认。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '湿透的旧照片 · 伏笔 · 重要度 5/5' })).toBeTruthy();
    expect(screen.getByText('旧照片让林舟确认背影与妹妹有关。')).toBeTruthy();
    expect(screen.getByText('回家是等待被认出，还是主动选择走向对方？')).toBeTruthy();
    expect(screen.getByText('林舟放弃登车，转身冲回暴雨中的站台。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '第 1 集 · 站台错身' })).toBeTruthy();
    expect(screen.getByText('雨夜车站 · 视角：林舟')).toBeTruthy();
    expect(screen.getByText('节拍 1：跟上熟悉的背影')).toBeTruthy();
    expect(screen.getByText('行动：林舟逆着下车人流追向站台出口。')).toBeTruthy();
    expect(screen.getByText('小雨！是你吗？')).toBeTruthy();
    expect(screen.getByText('潜台词：她害怕认错，也更怕再次错过。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '第一集是否只留下背影线索？' })).toBeTruthy();
    expect(screen.getByText('第二集开头是否直接接续站台追逐？')).toBeTruthy();
    expect(screen.queryByText('不应向普通用户展示的完整结构推理')).toBeNull();
    expect(screen.queryByText('不应向普通用户展示的结构推理')).toBeNull();
    expect(screen.queryByText(COMPLETE_PLOT_THREAD_ID)).toBeNull();
    expect(screen.queryByText(COMPLETE_PLOT_SCENE_ID)).toBeNull();
    expect(screen.queryByText(COMPLETE_PLOT_BEAT_ID)).toBeNull();
    expect(screen.queryByText(COMPLETE_PLOT_PROPOSITION_ID)).toBeNull();
    expect(screen.queryByText(EXISTING_EVENT_ID)).toBeNull();
  });

  it('shows complete scene planning in readable names before adoption', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getOverview: async () => narrativeOverview,
          getPlotPlan: async () => acceptedCompletePlotSnapshot,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryPlotStageAgentWorkspace: async (_projectId, stageId) =>
            stageId === 'plot_structure' ? emptyPlotStructureWorkspace : sceneCandidateWorkspace,
          getWorldState: async () => storylineWorldState,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '审阅完整场景规划',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '场景、节拍与对白意图' })).toBeTruthy();
    expect(screen.getByText('完整场景规划')).toBeTruthy();
    expect(screen.getByText('为第一集新建 1 个场景、1 个节拍和完整场景细化。')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '场景设计（1）' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '场内节拍（1）' })).toBeTruthy();
    expect(screen.queryByText(/SceneContract|BeatContract|SceneTreatment/u)).toBeNull();
    expect(screen.getByText('第一集雨夜车站重逢段落')).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: '第 1 集 · 雨夜错身 · 末班车到站（修改）' }),
    ).toBeTruthy();
    expect(screen.getByText('修改现有场景')).toBeTruthy();
    expect(screen.getByText('雨夜车站 · 视角：林舟')).toBeTruthy();
    expect(screen.getByText('雨夜追认')).toBeTruthy();
    expect(screen.getByText('湿透的旧照片')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '末班车到站 · 节拍 2（新增）' })).toBeTruthy();
    expect(screen.getByText('背影的停顿证明昵称命中了共同记忆。')).toBeTruthy();
    expect(screen.getByText('场景细化：外景·雨夜车站站台·夜')).toBeTruthy();
    expect(screen.getByText(/采纳后将替换该场景现有细化.*不会并存两份/u)).toBeTruthy();
    expect(screen.getByText('林舟护住旧照片，逆着下车人流冲向出口。')).toBeTruthy();
    expect(screen.getByText('小雨！是你吗？')).toBeTruthy();
    expect(screen.getByText('潜台词：她害怕认错，也更怕再次错过。')).toBeTruthy();
    expect(screen.getByText('站台错身 · 节拍 1')).toBeTruthy();
    expect(screen.getByText('无，当前范围已经完成')).toBeTruthy();
    expect(screen.queryByText('不应向普通用户展示的推理过程')).toBeNull();
    expect(screen.queryByText(SCENE_CONTRACT_ID)).toBeNull();
    expect(screen.queryByText(SCENE_PLAN_BEAT_ID)).toBeNull();
    expect(screen.queryByText(SCENE_PLAN_TREATMENT_ID)).toBeNull();
    expect(screen.queryByText(COMPLETE_PLOT_THREAD_ID)).toBeNull();
    expect(screen.queryByText(COMPLETE_PLOT_OBLIGATION_ID)).toBeNull();
    expect(screen.queryByText(EXISTING_EVENT_ID)).toBeNull();
  });

  it('lets a user review each remaining production candidate without exposing model rationale', async () => {
    const rejectStoryPlotStageAgentCandidate = vi.fn(async (input) =>
      input.stageId === 'plot_structure'
        ? emptyPlotStructureWorkspace
        : emptyScenePlanningWorkspace,
    );
    const rejectScreenplayAgentCandidate = vi.fn(async () => emptyScreenplayWorkspace);
    const runtime = projectSpaceBridge({
      getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
      getOverview: async () => narrativeOverview,
      getScreenplayAgentWorkspace: async () => screenplayCandidateWorkspace,
      getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
      getStoryPlotStageAgentWorkspace: async (_projectId, stageId) =>
        stageId === 'plot_structure' ? plotCandidateWorkspace : sceneCandidateWorkspace,
      getWorldState: async () => storylineWorldState,
      rejectScreenplayAgentCandidate,
      rejectStoryPlotStageAgentCandidate,
    });

    render(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('production', 'pending', {
          key: 'episode:1',
          label: '检查第 1 集剧本',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '扩展作品分集' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '场景、节拍与对白意图' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '第 1 集 · 雨夜重逢' })).toBeTruthy();
    expect(screen.getByText('1 场 · 1 句对白 · 1 段动作')).toBeTruthy();
    expect(screen.getByText('完整分集剧本')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '第 1 场 · 外景·旧车站站台·夜' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '节拍 1' })).toBeTruthy();
    expect(screen.getByText('末班车驶入站台，雨水沿车窗向后飞去。')).toBeTruthy();
    expect(screen.getByText('“姐，是你吗？”')).toBeTruthy();
    expect(screen.getByText(/林舟（画内）/u)).toBeTruthy();
    expect(screen.getByText(/隔着人潮，几乎不敢确认。 · 情绪：迟疑与期待/u)).toBeTruthy();
    expect(
      document
        .querySelector('[data-project-focus-key="episode:1"]')
        ?.getAttribute('data-ai-focused'),
    ).toBe('');
    expect(screen.queryByText('不应向普通用户展示的推理过程')).toBeNull();
    expect(screen.queryByText(EXISTING_EVENT_ID)).toBeNull();
    expect(screen.queryByText(EXISTING_EVENT_VERSION_ID)).toBeNull();

    fireEvent.click(reviewButton('扩展作品分集', '放弃'));
    await waitFor(() => expect(rejectStoryPlotStageAgentCandidate).toHaveBeenCalledTimes(1));
    expect(rejectStoryPlotStageAgentCandidate).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: project.projectId, stageId: 'plot_structure' }),
    );

    fireEvent.click(reviewButton('场景、节拍与对白意图', '放弃'));
    await waitFor(() => expect(rejectStoryPlotStageAgentCandidate).toHaveBeenCalledTimes(2));
    expect(rejectStoryPlotStageAgentCandidate).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: project.projectId, stageId: 'scene_planning' }),
    );

    fireEvent.click(reviewButton('第 1 集 · 雨夜重逢', '放弃'));
    await waitFor(() => expect(rejectScreenplayAgentCandidate).toHaveBeenCalledOnce());
    expect(rejectScreenplayAgentCandidate).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: project.projectId }),
    );
  });

  it('shows a scene directing candidate in Pending and lets the creator discard it', async () => {
    const rejectSceneDirectingAgentCandidate = vi.fn(async () =>
      sceneDirectingWorkspace.items[0] === undefined
        ? Promise.reject(new Error('Missing scene directing fixture.'))
        : sceneDirectingWorkspace.items[0],
    );
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          listSceneDirectingAgentWorkspaces: async () => sceneDirectingWorkspace,
          rejectSceneDirectingAgentCandidate,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '看看第一场的拍法',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '内景·旧灯塔档案室·雾夜' })).toBeTruthy();
    expect(screen.getAllByText('先跟着顾鸣观察，不急着切船票特写。')).toHaveLength(2);
    expect(screen.getByText('场景目标：确认档案确实被人动过。')).toBeTruthy();
    expect(screen.getByText('人物走位 1 处 · 覆盖设计 1 组')).toBeTruthy();
    expect(screen.getByText('完整导演方案')).toBeTruthy();
    expect(screen.getByText('主体起止与朝向')).toBeTruthy();
    expect(screen.queryByText('人物起止与朝向')).toBeNull();
    expect(screen.getByText(/朝向不限定/u)).toBeTruthy();
    expect(screen.getByText('让观众提前预感')).toBeTruthy();
    expect(screen.getByText('沈叔从桌边挪到档案柜前，挡住被改写的日期。')).toBeTruthy();
    expect(screen.getByText('要不要保留雾笛盖住最后半句对白？')).toBeTruthy();
    expect(screen.queryByText(DIRECTING_CANDIDATE_ID)).toBeNull();
    expect(screen.queryByText(/rationale/iu)).toBeNull();

    fireEvent.click(reviewButton('内景·旧灯塔档案室·雾夜', '放弃'));
    await waitFor(() => expect(rejectSceneDirectingAgentCandidate).toHaveBeenCalledOnce());
    expect(rejectSceneDirectingAgentCandidate).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateId: DIRECTING_CANDIDATE_ID,
        idempotencyKey: expect.any(String),
        projectId: project.projectId,
      }),
    );
  });

  it('highlights the requested first scene in the correct episode', async () => {
    const plotVersion = acceptedCompletePlotSnapshot.currentVersion;
    const directingItem = firstItem(sceneDirectingWorkspace.items);
    const directingScene = directingItem.scene;
    if (plotVersion === null || directingScene === null) {
      throw new Error('Cross-episode focus fixtures are missing.');
    }
    const secondSceneContractId = candidateStableId(60_001);
    const secondScriptSceneId = candidateStableId(60_002);
    const firstEpisode = firstItem(plotVersion.episodeContracts);
    const crossEpisodePlot: PlotPlanSnapshot = {
      ...acceptedCompletePlotSnapshot,
      currentVersion: {
        ...plotVersion,
        episodeContracts: [
          { ...firstEpisode, episodeNumber: 1, sceneContractIds: [SCENE_CONTRACT_ID] },
          {
            ...firstEpisode,
            episodeContractId: candidateStableId(60_003),
            episodeNumber: 2,
            sceneContractIds: [secondSceneContractId],
            title: '第二集',
          },
        ],
      },
    };
    const crossEpisodeScripts: StructuredScriptCollection = {
      ...formalScriptCollection,
      items: [
        {
          ...formalScriptVersion,
          scenes: [
            { ...FIRST_FORMAL_SCRIPT_SCENE, order: 0 },
            {
              ...FIRST_FORMAL_SCRIPT_SCENE,
              heading: '第二集第一场正式剧本',
              order: 1,
              sceneContractId: secondSceneContractId,
              scriptSceneId: secondScriptSceneId,
            },
          ],
        },
      ],
    };
    const directing: SceneDirectingAgentProjectWorkspace = {
      ...sceneDirectingWorkspace,
      items: [
        {
          ...directingItem,
          scene: {
            ...directingScene,
            heading: '第一集第一场',
            order: 0,
            scriptSceneId: SCRIPT_SCENE_ID,
          },
        },
        {
          ...directingItem,
          scene: {
            ...directingScene,
            heading: '第二集第一场',
            order: 0,
            scriptSceneId: secondScriptSceneId,
          },
        },
      ],
    };

    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getPlotPlan: async () => crossEpisodePlot,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStructuredScript: async () => crossEpisodeScripts,
          listSceneDirectingAgentWorkspaces: async () => directing,
        })}
        focusRequest={focusRequest('production', 'pending', {
          key: 'production:directing:2:1',
          label: '第 2 集第 1 场',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    const firstScene = await screen.findByRole('heading', { name: '第一集第一场' });
    const secondScene = screen.getByRole('heading', { name: '第二集第一场' });
    const firstWrapper = firstScene.closest('[data-project-focus-key]');
    const secondWrapper = secondScene.closest('[data-project-focus-key]');
    expect(firstWrapper?.getAttribute('data-project-focus-key')).toBe('production:directing:1:1');
    expect(firstWrapper?.getAttribute('data-ai-focused')).toBeNull();
    expect(secondWrapper?.getAttribute('data-project-focus-key')).toBe('production:directing:2:1');
    expect(secondWrapper?.getAttribute('data-ai-focused')).toBe('');
  });

  it('shows a scene shot candidate in Pending and lets the creator discard it', async () => {
    const workspace = sceneShotWorkspace.items[0];
    if (workspace === undefined) throw new Error('Missing scene shot fixture.');
    const rejectSceneShotAgentCandidate = vi.fn(async () => workspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          listSceneShotAgentWorkspaces: async () => sceneShotWorkspace,
          rejectSceneShotAgentCandidate,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '看看第一场的镜头方案',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: '内景·旧灯塔档案室·雾夜 · 镜头方案' }),
    ).toBeTruthy();
    expect(screen.getByText('一个长镜头跟着顾鸣进入档案室，停在被改写的柜门前。')).toBeTruthy();
    expect(screen.getByText('镜头 1 · 连续交代入场、空间和目标 · 视频 · 240 帧')).toBeTruthy();
    expect(screen.getByText('完整镜头方案（9 个镜头）')).toBeTruthy();
    expect(screen.getByText('镜头 9 · 补充镜头 9 · 视频 · 96 帧')).toBeTruthy();
    expect(screen.getByText('推门后要不要让海风声立刻消失？')).toBeTruthy();
    expect(screen.queryByText(SHOT_CANDIDATE_ID)).toBeNull();
    expect(screen.queryByText('内部模型推理不应该显示')).toBeNull();

    fireEvent.click(reviewButton('内景·旧灯塔档案室·雾夜 · 镜头方案', '放弃'));
    await waitFor(() => expect(rejectSceneShotAgentCandidate).toHaveBeenCalledOnce());
    expect(rejectSceneShotAgentCandidate).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateId: SHOT_CANDIDATE_ID,
        idempotencyKey: expect.any(String),
        projectId: project.projectId,
      }),
    );
  });

  it('shows key storyboard frames in Pending and lets the creator discard them', async () => {
    const workspace = storyboardPanelWorkspace.items[0];
    if (workspace === undefined) throw new Error('Missing storyboard panel fixture.');
    const rejectStoryboardPanelAgentCandidate = vi.fn(async () => workspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          listStoryboardPanelAgentWorkspaces: async () => storyboardPanelWorkspace,
          rejectStoryboardPanelAgentCandidate,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '看看开门和发现线索的关键画面',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(
      await screen.findByRole('heading', { name: '内景·旧灯塔档案室·雾夜 · 关键画面' }),
    ).toBeTruthy();
    expect(screen.getByText('用三张画面保留开门、发现线索和沈叔躲闪的反应。')).toBeTruthy();
    expect(screen.getByText('画格 1 · 起始 · 第 0 帧 · 顾鸣推开档案室的门')).toBeTruthy();
    expect(screen.getByText('完整分镜板（9 个画格）')).toBeTruthy();
    expect(screen.getByText('画格 9 · 关键动作 · 第 192 帧 · 第九格仍可完整审阅')).toBeTruthy();
    expect(screen.getByText('沈叔的反应要不要单独留一格？')).toBeTruthy();
    expect(screen.queryByText(STORYBOARD_PANEL_CANDIDATE_ID)).toBeNull();
    expect(screen.queryByText(/rationale/iu)).toBeNull();

    fireEvent.click(reviewButton('内景·旧灯塔档案室·雾夜 · 关键画面', '放弃'));
    await waitFor(() => expect(rejectStoryboardPanelAgentCandidate).toHaveBeenCalledOnce());
    expect(rejectStoryboardPanelAgentCandidate).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateId: STORYBOARD_PANEL_CANDIDATE_ID,
        idempotencyKey: expect.any(String),
        projectId: project.projectId,
      }),
    );
  });

  it('renders every production candidate without duplicate React keys', async () => {
    const panelWorkspace = firstItem(storyboardPanelWorkspace.items);
    const panelCandidate = panelWorkspace.latestCandidate;
    if (panelCandidate === null) throw new Error('Missing storyboard panel candidate fixture.');
    const repeatedConceptLabelsWorkspace = {
      ...storyboardPanelWorkspace,
      items: [
        {
          ...panelWorkspace,
          latestCandidate: {
            ...panelCandidate,
            content: {
              ...panelCandidate.content,
              panels: panelCandidate.content.panels.map((panel, index) =>
                index === 0
                  ? {
                      ...panel,
                      framing: {
                        ...panel.framing,
                        compositionConceptIds: ['nos.unknown.first', 'nos.unknown.second'],
                      },
                    }
                  : panel,
              ),
            },
          },
        },
      ],
    } as unknown as StoryboardPanelAgentProjectWorkspace;
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          listSceneDirectingAgentWorkspaces: async () => sceneDirectingWorkspace,
          listSceneShotAgentWorkspaces: async () => sceneShotWorkspace,
          listStoryboardPanelAgentWorkspaces: async () => repeatedConceptLabelsWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', {
          label: '检查同一场景的全部制作候选',
        })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '内景·旧灯塔档案室·雾夜' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '内景·旧灯塔档案室·雾夜 · 镜头方案' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '内景·旧灯塔档案室·雾夜 · 关键画面' })).toBeTruthy();
    expect(screen.getAllByText('未标注摄影概念')).toHaveLength(2);

    const duplicateKeyWarnings = consoleError.mock.calls.filter((call) =>
      call.some((value) => String(value).includes('same key')),
    );
    consoleError.mockRestore();
    expect(duplicateKeyWarnings).toEqual([]);
  });

  it('keeps already adopted work out of the user pending list', async () => {
    const adoptedCandidate = storyCandidateWorkspace.latestCandidate;
    if (adoptedCandidate === null) throw new Error('Story candidate fixture is missing.');
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => ({
            ...storyCandidateWorkspace,
            latestCandidate: {
              ...adoptedCandidate,
              status: 'adopted',
            },
            reviewReadiness: { state: 'closed' },
          }),
        })}
        focusRequest={focusRequest('production', 'pending', { label: '检查还需要确认的内容' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(
      await screen.findByText('在中间对话中让 AI 开始创作，生成的候选会集中出现在这里。'),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '雨夜站台' })).toBeNull();
  });

  it('keeps deprecated world and storyline candidate workspaces out of Pending', async () => {
    const getStoryStageAgentWorkspace = vi
      .fn<NonNullable<ProjectSpaceBridge['narrative']['getStoryStageAgentWorkspace']>>()
      .mockResolvedValueOnce(worldCandidateWorkspace)
      .mockResolvedValueOnce(storylineCandidateWorkspace)
      .mockResolvedValue(runningWorldBuildingWorkspace);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryStageAgentWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', { label: '检查正式候选入口' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(
      await screen.findByText('在中间对话中让 AI 开始创作，生成的候选会集中出现在这里。'),
    ).toBeTruthy();
    expect(getStoryStageAgentWorkspace).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: '人物、地点与世界规则' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '事件因果与人物推进' })).toBeNull();
  });

  it('refreshes Pending while a later creative run is still working', async () => {
    vi.useFakeTimers();
    const getStoryPlotStageAgentWorkspace = vi.fn(async (_projectId, stageId) =>
      stageId === 'plot_structure' ? runningPlotStructureWorkspace : emptyScenePlanningWorkspace,
    );
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryPlotStageAgentWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', { label: '正在补全剧情结构' })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(screen.getByText('剧情结构子 Agent 正在创作')).toBeTruthy();
    expect(getStoryPlotStageAgentWorkspace).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    await act(async () => Promise.resolve());

    expect(getStoryPlotStageAgentWorkspace.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('starts one-click story, people and screenplay creation with the selected model', async () => {
    const running = autonomousProjectRunFixture('running', 0, 'story');
    const getAutonomousProjectCreation = vi
      .fn<ProjectSpaceBridge['projects']['getAutonomousCreation']>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue(running);
    const getTextModelSettings = vi.fn(async () => productionTextModelSettings);
    const startAutonomousProjectCreation = vi.fn(async () => running);
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousProjectCreation,
          getStoryWorkflow: async () => storyWorkflowFixture(0, 'creative_brief'),
          getTextModelSettings,
          startAutonomousProjectCreation,
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );

    const start = await screen.findByRole('button', {
      name: 'AI 一键完成故事、人物与剧本',
    });
    fireEvent.click(start);
    fireEvent.click(start);

    await waitFor(() => expect(startAutonomousProjectCreation).toHaveBeenCalledOnce());
    expect(getTextModelSettings).toHaveBeenCalledOnce();
    expect(startAutonomousProjectCreation).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      instruction: expect.stringContaining('正式故事、人物关系和全部逐集正式剧本'),
      projectId: project.projectId,
      provider: {
        baseUrl: 'https://api.deepseek.com',
        credentialRef: 'nos.credential.ai-provider.deepseek',
        dataOutboundApproved: true,
        modelId: 'deepseek-chat',
        providerId: 'deepseek',
      },
      target: 'formal_screenplays',
    });
    expect(await screen.findByRole('heading', { name: '正在完成：正式故事' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '停止一条龙创作' })).toBeTruthy();
  });

  it('polls one-click project creation until every formal screenplay is complete', async () => {
    vi.useFakeTimers();
    const getAutonomousProjectCreation = vi
      .fn<ProjectSpaceBridge['projects']['getAutonomousCreation']>()
      .mockResolvedValueOnce(autonomousProjectRunFixture('running', 1, 'screenplays'))
      .mockResolvedValue(autonomousProjectRunFixture('completed', 2, null));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousProjectCreation,
          getStoryWorkflow: async () => storyWorkflowFixture(8, 'script_handoff'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(screen.getByRole('heading', { name: '正在完成：逐集正式剧本' })).toBeTruthy();
    expect(screen.getByText('1/2')).toBeTruthy();

    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    await act(async () => Promise.resolve());

    expect(screen.getByRole('heading', { name: '故事、人物与正式剧本已完成' })).toBeTruthy();
    expect(getAutonomousProjectCreation).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(getAutonomousProjectCreation).toHaveBeenCalledTimes(2);
  });

  it('keeps a blocked project run still, hides diagnostics, and resumes only on demand', async () => {
    vi.useFakeTimers();
    const blockedRun: AutonomousProjectCreationRun = {
      ...autonomousProjectRunFixture('blocked', 1, 'screenplays'),
      blocked: {
        code: 'SCREENPLAY_CHILD_BLOCKED',
        episodeContractId: 'f07c3c61-169d-4e6d-80db-550000000071',
        message:
          'DEPENDENCY_ERROR at episode f07c3c61-169d-4e6d-80db-550000000071: story_graph:nos.rel.possesses',
        scriptSceneId: null,
        stageId: 'screenplays',
      },
    };
    const getAutonomousProjectCreation = vi.fn(async () => blockedRun);
    const resumeAutonomousProjectCreation = vi.fn(async () =>
      autonomousProjectRunFixture('running', 1, 'screenplays'),
    );
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousProjectCreation,
          getStoryWorkflow: async () => storyWorkflowFixture(8, 'script_handoff'),
          resumeAutonomousProjectCreation,
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(screen.getByRole('heading', { name: 'AI 需要处理一个问题后继续' })).toBeTruthy();
    expect(screen.getByText(/有一集剧本还没有通过完整性或连续性检查/u)).toBeTruthy();
    expect(screen.queryByText(/DEPENDENCY_ERROR|story_graph:|550000000071/u)).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(getAutonomousProjectCreation).toHaveBeenCalledTimes(1);

    const resume = screen.getByRole('button', { name: '让 AI 继续处理' });
    await act(async () => {
      fireEvent.click(resume);
      fireEvent.click(resume);
      await Promise.resolve();
    });
    expect(resumeAutonomousProjectCreation).toHaveBeenCalledOnce();
    expect(resumeAutonomousProjectCreation).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      provider: {
        baseUrl: 'https://api.deepseek.com',
        credentialRef: 'nos.credential.ai-provider.deepseek',
        dataOutboundApproved: true,
        modelId: 'deepseek-chat',
        providerId: 'deepseek',
      },
      runId: blockedRun.runId,
    });
  });

  it('explains repeated model timeouts and offers model switching instead of blaming story data', async () => {
    const onOpenModelSettings = vi.fn();
    const blockedRun: AutonomousProjectCreationRun = {
      ...autonomousProjectRunFixture('blocked', 0, 'story'),
      blocked: {
        code: 'STAGE_RETRY_LIMIT_REACHED',
        episodeContractId: null,
        message: '“创作设定”连续三次未通过门禁：AGENT_RUNTIME_TIMEOUT',
        scriptSceneId: null,
        stageId: 'story',
      },
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousProjectCreation: async () => blockedRun,
          getStoryWorkflow: async () => storyWorkflowFixture(0, 'creative_brief'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        onOpenModelSettings={onOpenModelSettings}
        project={project}
      />,
    );

    expect(await screen.findByText(/当前模型连续超时，没有生成可采用的内容/u)).toBeTruthy();
    expect(screen.queryByText(/AGENT_RUNTIME_TIMEOUT|人物关系、事件因果/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '切换模型' }));
    expect(onOpenModelSettings).toHaveBeenCalledOnce();
  });

  it('cancels an active one-click project run without duplicating the command', async () => {
    const running = autonomousProjectRunFixture('running', 1, 'screenplays');
    const cancelAutonomousProjectCreation = vi.fn(async () => ({
      ...running,
      activeStageId: null,
      completedAt: NOW,
      status: 'cancelled' as const,
    }));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          cancelAutonomousProjectCreation,
          getAutonomousProjectCreation: async () => running,
          getStoryWorkflow: async () => storyWorkflowFixture(8, 'script_handoff'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );

    const cancel = await screen.findByRole('button', { name: '停止一条龙创作' });
    fireEvent.click(cancel);
    fireEvent.click(cancel);
    await waitFor(() => expect(cancelAutonomousProjectCreation).toHaveBeenCalledOnce());
    expect(cancelAutonomousProjectCreation).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      runId: running.runId,
    });
  });

  it('refreshes one-click progress until the autonomous run reaches a terminal state', async () => {
    vi.useFakeTimers();
    const getStoryWorkflow = vi
      .fn<() => Promise<StoryDevelopmentWorkflow>>()
      .mockResolvedValueOnce(storyWorkflowFixture(0, 'creative_brief'))
      .mockResolvedValue(storyWorkflowFixture(8, 'script_handoff'));
    const getAutonomousStoryCreation = vi
      .fn<() => Promise<AutonomousStoryCreationRun | null>>()
      .mockResolvedValueOnce(autonomousStoryRunFixture('running', 0, 'creative_brief'))
      .mockResolvedValue(autonomousStoryRunFixture('completed', 8, null));
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getAutonomousStoryCreation, getStoryWorkflow })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(screen.getByText('0/8')).toBeTruthy();
    expect(screen.getByRole('list', { name: '故事、人物与剧本创作时间线' })).toBeTruthy();
    expect(screen.getByText('步骤 1 · 自动创作中')).toBeTruthy();
    expect(screen.getAllByText(/· 等待$/u).length).toBeGreaterThan(0);

    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    await act(async () => Promise.resolve());

    expect(screen.getByText('8/8')).toBeTruthy();
    expect(screen.getByText('步骤 8 · 完成')).toBeTruthy();
    expect(getStoryWorkflow).toHaveBeenCalledTimes(2);
    expect(getAutonomousStoryCreation).toHaveBeenCalledTimes(2);

    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    expect(getStoryWorkflow).toHaveBeenCalledTimes(2);
    expect(getAutonomousStoryCreation).toHaveBeenCalledTimes(2);
  });

  it('shows only the two story-core steps for a story-only autonomous run', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousStoryCreation: async () =>
            autonomousStoryRunFixture('running', 1, 'story_core', 'story_core'),
          getAutonomousProjectCreation: async () =>
            autonomousProjectRunFixture('cancelled', 0, null),
          getStoryWorkflow: async () => storyWorkflowFixture(1, 'story_core'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '故事创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect((await screen.findAllByText('1/2')).length).toBeGreaterThan(0);
    expect(screen.getByText('AI 故事创作')).toBeTruthy();
    expect(screen.getByText('正在完成：故事核心')).toBeTruthy();
    expect(screen.queryByText('本次一条龙创作已停止')).toBeNull();
    expect(screen.queryByRole('button', { name: 'AI 一键完成故事、人物与剧本' })).toBeNull();
    const timeline = screen.getByRole('list', { name: '故事创作时间线' });
    expect(within(timeline).getByText('创作设定')).toBeTruthy();
    expect(within(timeline).getByText('故事核心')).toBeTruthy();
    expect(within(timeline).queryByText('人物与世界')).toBeNull();
    expect(within(timeline).queryByText('剧本交接')).toBeNull();
  });

  it('shows a completed stage as repairing while the autonomous run revisits it', async () => {
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousStoryCreation: async () =>
            autonomousStoryRunFixture('running', 6, 'world_building'),
          getStoryWorkflow: async () => storyWorkflowFixture(6, 'validation'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByText('步骤 3 · 自动修复中')).toBeTruthy();
    expect(screen.getByText('步骤 8 · 等待')).toBeTruthy();
  });

  it('explains an exhausted autonomous repair without exposing internal diagnostics', async () => {
    const blockedRun: AutonomousStoryCreationRun = {
      ...autonomousStoryRunFixture('running', 6, 'validation'),
      blocked: {
        code: 'VALIDATION_REPAIR_LIMIT_REACHED',
        message:
          'AI 已自动修复 2 轮，但校验仍未通过：Finding STORY_GRAPH_CONFLICT at story_graph:0c1599dd-4ff5-479f-ae9d-c555dcc82c37 for nos.rel.possesses.',
        remediationStageId: 'world_building',
      },
      status: 'blocked',
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousStoryCreation: async () => blockedRun,
          getStoryWorkflow: async () => storyWorkflowFixture(6, 'validation'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('list', { name: '故事、人物与剧本创作时间线' })).toBeTruthy();
    expect(screen.getByText('步骤 7 · 需要处理')).toBeTruthy();
    expect(screen.getByText(/故事中的关系或时间事实仍未通过检查/u)).toBeTruthy();
    expect(screen.queryByText(/STORY_GRAPH_CONFLICT|story_graph:|nos\.rel/u)).toBeNull();
  });

  it('stops a timed-out story run and offers model switching without exposing internals', async () => {
    const onOpenModelSettings = vi.fn();
    const blockedRun: AutonomousStoryCreationRun = {
      ...autonomousStoryRunFixture('running', 0, 'creative_brief', 'story_core'),
      blocked: {
        code: 'AGENT_RUNTIME_TIMEOUT',
        message: '“创作设定”执行未完成：AGENT_RUNTIME_TIMEOUT',
        remediationStageId: 'creative_brief',
      },
      stageAttempt: 1,
      status: 'blocked',
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getAutonomousStoryCreation: async () => blockedRun,
          getStoryWorkflow: async () => storyWorkflowFixture(0, 'creative_brief'),
        })}
        focusRequest={focusRequest('production', 'progress', { label: '故事创作进度' })}
        onClose={() => {}}
        onOpenModelSettings={onOpenModelSettings}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '当前模型生成超时' })).toBeTruthy();
    expect(screen.getAllByText(/系统已停止原样重试/u).length).toBeGreaterThan(0);
    expect(screen.queryByText(/AGENT_RUNTIME_TIMEOUT/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '切换模型' }));
    expect(onOpenModelSettings).toHaveBeenCalledOnce();
  });

  it('stops refreshing one-click progress after the user leaves the progress page', async () => {
    vi.useFakeTimers();
    const getStoryWorkflow = vi.fn(async () => storyWorkflowFixture(0, 'creative_brief'));
    const getAutonomousStoryCreation = vi.fn(async () =>
      autonomousStoryRunFixture('running', 0, 'creative_brief'),
    );
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({ getAutonomousStoryCreation, getStoryWorkflow })}
        focusRequest={focusRequest('production', 'progress', { label: '查看一条龙创作进度' })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(getStoryWorkflow).toHaveBeenCalledTimes(1);
    expect(getAutonomousStoryCreation).toHaveBeenCalledTimes(1);

    selectModule('故事');
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());
    expect(screen.getByRole('heading', { name: '总览' })).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(3_000));

    expect(getStoryWorkflow).toHaveBeenCalledTimes(1);
    expect(getAutonomousStoryCreation).toHaveBeenCalledTimes(1);
  });

  it('explains failed generation without exposing an internal error code', async () => {
    const failedPlotWorkspace: StoryPlotStageAgentWorkspace = {
      ...runningPlotStructureWorkspace,
      activeRun: {
        ...runningPlotStructureWorkspace.activeRun!,
        completedAt: NOW,
        errorCode: 'AGENT_OUTPUT_REJECTED',
        status: 'failed',
      },
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryPlotStageAgentWorkspace: async (_projectId, stageId) =>
            stageId === 'plot_structure' ? failedPlotWorkspace : emptyScenePlanningWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', { label: '检查生成失败提示' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect((await screen.findByRole('alert')).textContent).toContain(
      '本次候选没有通过完整性检查，请回到对话中重试；项目正式内容没有变化。',
    );
    expect(screen.queryByText('AGENT_OUTPUT_REJECTED')).toBeNull();
    expect(screen.queryByRole('button', { name: '切换模型' })).toBeNull();
  });

  it('explains exhausted model credit with a safe recovery action', async () => {
    const onOpenModelSettings = vi.fn();
    const failedPlotWorkspace: StoryPlotStageAgentWorkspace = {
      ...runningPlotStructureWorkspace,
      activeRun: {
        ...runningPlotStructureWorkspace.activeRun!,
        completedAt: NOW,
        errorCode: 'AI_CREDIT_EXHAUSTED',
        status: 'failed',
      },
    };
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryPlotStageAgentWorkspace: async (_projectId, stageId) =>
            stageId === 'plot_structure' ? failedPlotWorkspace : emptyScenePlanningWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', { label: '检查余额不足提示' })}
        onClose={() => {}}
        onOpenModelSettings={onOpenModelSettings}
        project={project}
      />,
    );

    expect((await screen.findByRole('alert')).textContent).toContain(
      '当前模型服务余额不足，请充值或在模型设置中切换到可用模型后重试；项目正式内容没有变化。',
    );
    expect(screen.queryByText('AI_CREDIT_EXHAUSTED')).toBeNull();
    expect(screen.queryByText('Insufficient Balance')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '切换模型' }));
    expect(onOpenModelSettings).toHaveBeenCalledOnce();
  });

  it('isolates an in-flight candidate review when the active project changes', async () => {
    const adoption = deferred<{
      readonly narrative: NarrativeOverview;
      readonly workspace: StoryAgentWorkspace;
    }>();
    const adoptStoryAgentCandidate = vi.fn(() => adoption.promise);
    const runtime = projectSpaceBridge({
      adoptStoryAgentCandidate,
      getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
      getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
      getStoryAgentWorkspace: async () => storyCandidateWorkspace,
    });
    const { rerender } = render(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('production', 'pending', { label: '项目 A 候选' })}
        onClose={() => {}}
        project={project}
      />,
    );
    const projectAAdopt = await screen.findByRole('button', { name: '采纳并写入' });
    fireEvent.click(projectAAdopt);
    await waitFor(() => expect(adoptStoryAgentCandidate).toHaveBeenCalledOnce());

    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('production', 'pending', { label: '项目 B 候选' }, otherProject)}
        onClose={() => {}}
        project={otherProject}
      />,
    );

    const projectBAdopt = await screen.findByRole('button', { name: '采纳并写入' });
    expect((projectBAdopt as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(projectBAdopt);
    expect(adoptStoryAgentCandidate).toHaveBeenCalledOnce();

    await act(async () => adoption.reject(new Error('项目 A 采纳失败')));
    await waitFor(() => expect((projectBAdopt as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText('项目 A 采纳失败')).toBeNull();
  });
});

function selectModule(label: '分镜' | '故事' | '剧本' | '生成'): void {
  const writing = label === '故事' || label === '剧本';
  fireEvent.click(screen.getByRole('button', { name: writing ? '查看剧本' : '查看导演' }));
  fireEvent.click(
    screen.getByRole('button', {
      name:
        label === '故事'
          ? '故事'
          : label === '剧本'
            ? '分集'
            : label === '分镜'
              ? '分镜板'
              : '工作台',
    }),
  );
}

function reviewButton(title: string, action: '放弃' | '采纳并写入'): HTMLElement {
  const card = screen.getByRole('heading', { name: title }).closest('article');
  if (card === null) throw new Error(`Candidate card not found: ${title}`);
  return within(card).getByRole('button', { name: action });
}

function candidateStableId(value: number): string {
  return `f07c3c61-169d-4e6d-80db-${value.toString().padStart(12, '0')}`;
}

function workflowCatalogFixture(profileVersionId: string): WorkflowCatalog {
  const capability = {
    cancellation: 'reliable' as const,
    controlCapabilities: [],
    maximumHeightPixels: 2048,
    maximumReferenceCount: 0,
    maximumWidthPixels: 2048,
    privacyModes: ['local_only' as const],
    scopes: ['single_shot' as const],
    targetMedia: ['still_image' as const],
  };
  return {
    candidates: [],
    dependencyReviews: [],
    isTruncated: false,
    profiles: [
      {
        capability,
        candidateId: '624c8ca0-4161-4c39-b4e6-17ddd5da7260',
        contentHash: 'a'.repeat(64),
        createdAt: NOW,
        createdBy: 'user',
        dependencyReviewIds: [],
        manifest: {
          apiWorkflowArtifact: {
            artifactId: '624c8ca0-4161-4c39-b4e6-17ddd5da7261',
            expectedSha256: 'b'.repeat(64),
          },
          authorWorkflowArtifact: {
            artifactId: '624c8ca0-4161-4c39-b4e6-17ddd5da7262',
            expectedSha256: 'c'.repeat(64),
          },
          capability,
          compatibility: {
            adapterContractVersion: 1,
            maximumRuntimeVersion: null,
            minimumRuntimeVersion: '0.3.0',
            runtimeKind: 'comfyui',
          },
          dependencies: [
            {
              dependencyId: '624c8ca0-4161-4c39-b4e6-17ddd5da7263',
              kind: 'model',
              license: 'Apache-2.0',
              nodeTypes: ['UNETLoader'],
              packageName: 'z_image_turbo_int8_convrot.safetensors',
              registryId: null,
              sha256: 'd'.repeat(64),
              version: '1',
            },
          ],
          displayName: 'Z-Image Turbo character workflow',
          inputSlots: [
            {
              inputName: 'text',
              nodeId: '1',
              required: true,
              slotId: 'positive_prompt',
              valueType: 'text',
            },
          ],
          knownLimitations: ['Negative prompts are not supported.'],
          outputSlots: [
            {
              candidateEligible: true,
              mediaType: 'image/png',
              nodeId: '2',
              outputIndex: 0,
              quantityMaximum: 8,
              slotId: 'primary_image',
            },
          ],
          permissions: {
            customEndpoint: false,
            externalApi: false,
            networkAccess: false,
            projectFileRead: false,
            projectFileWrite: false,
          },
          reproducibility: 'seed_replayable',
          schemaVersion: 1,
        },
        profileId: '624c8ca0-4161-4c39-b4e6-17ddd5da7264',
        profileVersionId,
        projectId: project.projectId,
        publishedAt: NOW,
        revocation: null,
        status: 'published',
        validationReportId: '624c8ca0-4161-4c39-b4e6-17ddd5da7265',
        version: 1,
      },
    ],
    projectId: project.projectId,
    validationReports: [],
  };
}

function projectSpaceBridge(overrides: {
  readonly cancelAutonomousProjectCreation?: ProjectSpaceBridge['projects']['cancelAutonomousCreation'];
  readonly cancelScenePanelImageGeneration?: ProjectSpaceBridge['production']['cancelScenePanelImageGeneration'];
  readonly cancelAutonomousSceneCreation?: ProjectSpaceBridge['production']['cancelAutonomousSceneCreation'];
  readonly createMediaGenerationJob?: ProjectSpaceBridge['mediaGeneration']['createJob'];
  readonly adoptSceneDirectingAgentCandidate?: NonNullable<
    ProjectSpaceBridge['production']['adoptSceneDirectingAgentCandidate']
  >;
  readonly adoptStoryboardPanelAgentCandidate?: NonNullable<
    ProjectSpaceBridge['production']['adoptStoryboardPanelAgentCandidate']
  >;
  readonly adoptStoryAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['adoptStoryAgentCandidate']
  >;
  readonly getCreativeBriefAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getCreativeBriefAgentWorkspace']
  >;
  readonly getSeriesContext?: NonNullable<
    ProjectSpaceBridge['creativeDocuments']
  >['getSeriesContext'];
  readonly getAutonomousStoryCreation?: ProjectSpaceBridge['narrative']['getAutonomousStoryCreation'];
  readonly getAutonomousProjectCreation?: ProjectSpaceBridge['projects']['getAutonomousCreation'];
  readonly getAutonomousSceneCreation?: ProjectSpaceBridge['production']['getAutonomousSceneCreation'];
  readonly getMediaGenerationWorkspace?: ProjectSpaceBridge['mediaGeneration']['getWorkspace'];
  readonly getWorkflowCatalog?: NonNullable<ProjectSpaceBridge['execution']>['getWorkflowCatalog'];
  readonly getOverview?: ProjectSpaceBridge['narrative']['getOverview'];
  readonly getPlotPlan?: ProjectSpaceBridge['narrative']['getPlotPlan'];
  readonly getScreenplayAgentWorkspace?: ProjectSpaceBridge['narrative']['getScreenplayAgentWorkspace'];
  readonly getShotWorkspace?: ProjectSpaceBridge['production']['getShotWorkspace'];
  readonly getStoryboardReleaseWorkspace?: ProjectSpaceBridge['production']['getStoryboardReleaseWorkspace'];
  readonly getStoryboardWorkspace?: ProjectSpaceBridge['production']['getStoryboardWorkspace'];
  readonly getStructuredScript?: ProjectSpaceBridge['narrative']['getStructuredScript'];
  readonly getStoryAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getStoryAgentWorkspace']
  >;
  readonly getStoryPlotStageAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getStoryPlotStageAgentWorkspace']
  >;
  readonly getStoryStageAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getStoryStageAgentWorkspace']
  >;
  readonly getStoryWorkflow?: ProjectSpaceBridge['narrative']['getStoryWorkflow'];
  readonly getTextModelSettings?: ProjectSpaceBridge['aiProviders']['getTextModelSettings'];
  readonly getVisualBible?: NonNullable<ProjectSpaceBridge['production']['getVisualBible']>;
  readonly getSceneMediaGenerationHandoff?: ProjectSpaceBridge['production']['getSceneMediaGenerationHandoff'];
  readonly getScenePanelImageGeneration?: ProjectSpaceBridge['production']['getScenePanelImageGeneration'];
  readonly getWorldState?: ProjectSpaceBridge['narrative']['getWorldState'];
  readonly getStoryKnowledgeSnapshot?: ProjectSpaceBridge['storyKnowledge']['getSnapshot'];
  readonly initializeStoryKnowledge?: ProjectSpaceBridge['storyKnowledge']['initializeProject'];
  readonly listSceneDirectingAgentWorkspaces?: NonNullable<
    ProjectSpaceBridge['production']['listSceneDirectingAgentWorkspaces']
  >;
  readonly listSceneShotAgentWorkspaces?: NonNullable<
    ProjectSpaceBridge['production']['listSceneShotAgentWorkspaces']
  >;
  readonly listStoryboardPanelAgentWorkspaces?: NonNullable<
    ProjectSpaceBridge['production']['listStoryboardPanelAgentWorkspaces']
  >;
  readonly readImagePreview?: ProjectSpaceBridge['artifacts']['readImagePreview'];
  readonly readMediaPreview?: ProjectSpaceBridge['artifacts']['readMediaPreview'];
  readonly retryMediaGenerationJob?: ProjectSpaceBridge['mediaGeneration']['retryJob'];
  readonly rejectScreenplayAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['rejectScreenplayAgentCandidate']
  >;
  readonly rejectStoryPlotStageAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['rejectStoryPlotStageAgentCandidate']
  >;
  readonly rejectStoryStageAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['rejectStoryStageAgentCandidate']
  >;
  readonly rejectSceneDirectingAgentCandidate?: NonNullable<
    ProjectSpaceBridge['production']['rejectSceneDirectingAgentCandidate']
  >;
  readonly rejectSceneShotAgentCandidate?: NonNullable<
    ProjectSpaceBridge['production']['rejectSceneShotAgentCandidate']
  >;
  readonly rejectStoryboardPanelAgentCandidate?: NonNullable<
    ProjectSpaceBridge['production']['rejectStoryboardPanelAgentCandidate']
  >;
  readonly retryScenePanelImageGeneration?: ProjectSpaceBridge['production']['retryScenePanelImageGeneration'];
  readonly saveMediaPromptTemplate?: ProjectSpaceBridge['mediaGeneration']['savePromptTemplate'];
  readonly resumeAutonomousProjectCreation?: ProjectSpaceBridge['projects']['resumeAutonomousCreation'];
  readonly startAutonomousProjectCreation?: ProjectSpaceBridge['projects']['startAutonomousCreation'];
  readonly startAutonomousSceneCreation?: ProjectSpaceBridge['production']['startAutonomousSceneCreation'];
  readonly startScenePanelImageGeneration?: ProjectSpaceBridge['production']['startScenePanelImageGeneration'];
}): ProjectSpaceBridge {
  const unsupported = async (): Promise<never> => {
    throw new Error('Unexpected project-space query');
  };
  return {
    aiProviders: {
      getTextModelSettings:
        overrides.getTextModelSettings ?? (async () => productionTextModelSettings),
    },
    artifacts: {
      list: async () => [],
      ...(overrides.readImagePreview === undefined
        ? {}
        : { readImagePreview: overrides.readImagePreview }),
      ...(overrides.readMediaPreview === undefined
        ? {}
        : { readMediaPreview: overrides.readMediaPreview }),
    },
    ...(overrides.getSeriesContext === undefined
      ? {}
      : { creativeDocuments: { getSeriesContext: overrides.getSeriesContext } }),
    mediaGeneration: {
      adoptCandidate: unsupported,
      cancelJob: unsupported,
      createJob: overrides.createMediaGenerationJob ?? unsupported,
      getWorkspace:
        overrides.getMediaGenerationWorkspace ??
        (async (projectId): Promise<MediaGenerationWorkspace> => ({
          assets: [],
          bindings: [],
          connections: [],
          jobs: [],
          presets: [],
          projectId,
          promptTemplates: [],
        })),
      retryJob: overrides.retryMediaGenerationJob ?? unsupported,
      savePreset: unsupported,
      savePromptTemplate: overrides.saveMediaPromptTemplate ?? unsupported,
    },
    ...(overrides.getWorkflowCatalog === undefined
      ? {}
      : {
          execution: {
            analyzeComfyUiWorkflow: unsupported,
            getWorkflowCatalog: overrides.getWorkflowCatalog,
            importWorkflowCandidate: unsupported,
            publishWorkflowProfile: unsupported,
            reviewWorkflowDependency: unsupported,
            validateComfyUiWorkflow: unsupported,
          },
        }),
    projects: {
      open: async (projectId) => ({
        ...project,
        projectId,
        creationSource: 'blank',
        deliveryClassification: {
          ...seriesContextProject,
          projectId,
          primaryPlatform: 'douyin',
          privacy: 'cloud-allowed',
          rights: 'original',
          createdAt: NOW,
          createdBy: 'user',
          deliveryClassificationVersionId: project.projectId,
          provenance: 'user-confirmed',
          reason: 'test',
          reviewStatus: 'accepted',
          version: 1,
          vocabularyReleaseId: 'nos.core.creative:v1',
        },
      }),
      setCreativeBrief: async () => {
        throw new Error('Unexpected brief update');
      },
      cancelAutonomousCreation: overrides.cancelAutonomousProjectCreation ?? unsupported,
      getAutonomousCreation: overrides.getAutonomousProjectCreation ?? (async () => null),
      resumeAutonomousCreation: overrides.resumeAutonomousProjectCreation ?? unsupported,
      startAutonomousCreation: overrides.startAutonomousProjectCreation ?? unsupported,
    },
    narrative: {
      ...(overrides.adoptStoryAgentCandidate === undefined
        ? {}
        : { adoptStoryAgentCandidate: overrides.adoptStoryAgentCandidate }),
      ...(overrides.getCreativeBriefAgentWorkspace === undefined
        ? {}
        : { getCreativeBriefAgentWorkspace: overrides.getCreativeBriefAgentWorkspace }),
      getAutonomousStoryCreation: overrides.getAutonomousStoryCreation ?? (async () => null),
      getOverview: overrides.getOverview ?? (async () => null),
      getPlotPlan:
        overrides.getPlotPlan ??
        (async (input) => ({
          currentVersion: null,
          projectId: input.projectId,
          state: 'not_initialized',
        })),
      getScreenplayAgentWorkspace:
        overrides.getScreenplayAgentWorkspace ?? (async () => emptyScreenplayWorkspace),
      ...(overrides.getStoryAgentWorkspace === undefined
        ? {}
        : { getStoryAgentWorkspace: overrides.getStoryAgentWorkspace }),
      getStoryPlotStageAgentWorkspace:
        overrides.getStoryPlotStageAgentWorkspace ??
        (async (_projectId, stageId) =>
          stageId === 'plot_structure' ? emptyPlotStructureWorkspace : emptyScenePlanningWorkspace),
      getStoryStageAgentWorkspace:
        overrides.getStoryStageAgentWorkspace ??
        (async (_projectId, stageId) =>
          stageId === 'world_building' ? emptyWorldBuildingWorkspace : emptyStorylineWorkspace),
      getStoryWorkflow: overrides.getStoryWorkflow ?? unsupported,
      getStructuredScript:
        overrides.getStructuredScript ??
        (async () => ({ items: [], projectId: project.projectId, state: 'empty' })),
      getWorldState: overrides.getWorldState ?? unsupported,
      ...(overrides.rejectScreenplayAgentCandidate === undefined
        ? {}
        : { rejectScreenplayAgentCandidate: overrides.rejectScreenplayAgentCandidate }),
      ...(overrides.rejectStoryPlotStageAgentCandidate === undefined
        ? {}
        : { rejectStoryPlotStageAgentCandidate: overrides.rejectStoryPlotStageAgentCandidate }),
      ...(overrides.rejectStoryStageAgentCandidate === undefined
        ? {}
        : { rejectStoryStageAgentCandidate: overrides.rejectStoryStageAgentCandidate }),
    },
    production: {
      ...(overrides.cancelScenePanelImageGeneration === undefined
        ? {}
        : { cancelScenePanelImageGeneration: overrides.cancelScenePanelImageGeneration }),
      cancelAutonomousSceneCreation: overrides.cancelAutonomousSceneCreation ?? unsupported,
      ...(overrides.adoptSceneDirectingAgentCandidate === undefined
        ? {}
        : { adoptSceneDirectingAgentCandidate: overrides.adoptSceneDirectingAgentCandidate }),
      ...(overrides.adoptStoryboardPanelAgentCandidate === undefined
        ? {}
        : { adoptStoryboardPanelAgentCandidate: overrides.adoptStoryboardPanelAgentCandidate }),
      ...(overrides.getVisualBible === undefined
        ? {}
        : { getVisualBible: overrides.getVisualBible }),
      getSceneMediaGenerationHandoff: overrides.getSceneMediaGenerationHandoff ?? unsupported,
      ...(overrides.getScenePanelImageGeneration === undefined
        ? {}
        : { getScenePanelImageGeneration: overrides.getScenePanelImageGeneration }),
      getAutonomousSceneCreation: overrides.getAutonomousSceneCreation ?? (async () => null),
      getShotWorkspace: overrides.getShotWorkspace ?? unsupported,
      getStoryboardReleaseWorkspace: overrides.getStoryboardReleaseWorkspace ?? unsupported,
      getStoryboardWorkspace: overrides.getStoryboardWorkspace ?? unsupported,
      listSceneDirectingAgentWorkspaces:
        overrides.listSceneDirectingAgentWorkspaces ??
        (async (projectId) => ({ items: [], projectId, truncated: false })),
      listSceneShotAgentWorkspaces:
        overrides.listSceneShotAgentWorkspaces ??
        (async (projectId) => ({ items: [], projectId, truncated: false })),
      listStoryboardPanelAgentWorkspaces:
        overrides.listStoryboardPanelAgentWorkspaces ??
        (async (projectId) => ({ items: [], projectId, truncated: false })),
      ...(overrides.rejectSceneDirectingAgentCandidate === undefined
        ? {}
        : { rejectSceneDirectingAgentCandidate: overrides.rejectSceneDirectingAgentCandidate }),
      ...(overrides.rejectSceneShotAgentCandidate === undefined
        ? {}
        : { rejectSceneShotAgentCandidate: overrides.rejectSceneShotAgentCandidate }),
      ...(overrides.rejectStoryboardPanelAgentCandidate === undefined
        ? {}
        : { rejectStoryboardPanelAgentCandidate: overrides.rejectStoryboardPanelAgentCandidate }),
      ...(overrides.retryScenePanelImageGeneration === undefined
        ? {}
        : { retryScenePanelImageGeneration: overrides.retryScenePanelImageGeneration }),
      startAutonomousSceneCreation: overrides.startAutonomousSceneCreation ?? unsupported,
      ...(overrides.startScenePanelImageGeneration === undefined
        ? {}
        : { startScenePanelImageGeneration: overrides.startScenePanelImageGeneration }),
    },
    storyKnowledge: {
      getSnapshot:
        overrides.getStoryKnowledgeSnapshot ??
        (async (input) => ({
          events: [],
          facts: [],
          nodes: [],
          relationships: [],
          revision: {
            branchId: input.branchId,
            createdAt: NOW,
            ontologyPackageId: 'nos.story-knowledge.core@1',
            parentRevisionId: null,
            projectId: input.projectId,
            revisionId: STORY_DESIGN_VERSION_ID,
            sequence: 1,
            status: 'draft',
          },
          worldOrdinal: input.worldOrdinal,
        })),
      initializeProject:
        overrides.initializeStoryKnowledge ??
        (async (projectId) => ({
          branchId: MAIN_BRANCH_ID,
          currentRevision: {
            branchId: MAIN_BRANCH_ID,
            createdAt: NOW,
            ontologyPackageId: 'nos.story-knowledge.core@1',
            parentRevisionId: null,
            projectId,
            revisionId: STORY_DESIGN_VERSION_ID,
            sequence: 1,
            status: 'draft',
          },
        })),
    },
  };
}

function focusRequest(
  moduleId: ProjectSpaceFocusRequest['moduleId'],
  tabId: ProjectSpaceFocusRequest['tabId'],
  target: ProjectSpaceFocusRequest['target'],
  targetProject: ProjectSummary = project,
): ProjectSpaceFocusRequest {
  return {
    callId: 'call-focus',
    moduleId,
    projectId: targetProject.projectId,
    requestId: `focus-${targetProject.projectId}-${moduleId}-${tabId}`,
    runId: '870dc547-1cd8-42ae-87d2-08a6ed3c4257',
    sessionId: 'story-test',
    tabId,
    target,
    toolName: 'test.project.focus',
  };
}

const STORY_WORKFLOW_STAGES = [
  { label: '创作设定', stageId: 'creative_brief' },
  { label: '故事核心', stageId: 'story_core' },
  { label: '人物与世界', stageId: 'world_building' },
  { label: '故事线', stageId: 'storyline' },
  { label: '剧情结构', stageId: 'plot_structure' },
  { label: '场景规划', stageId: 'scene_planning' },
  { label: '一致性检查', stageId: 'validation' },
  { label: '剧本交接', stageId: 'script_handoff' },
] as const;

function storyWorkflowFixture(
  completed: number,
  activeStageId: StoryDevelopmentWorkflow['activeStageId'],
): StoryDevelopmentWorkflow {
  return {
    activeStageId,
    definitionReleaseId: 'nos.workflow.story-development:v1',
    progress: { completed, stale: 0, total: 8 },
    projectId: project.projectId,
    stages: STORY_WORKFLOW_STAGES.map(({ label, stageId }, index) => ({
      completion: null,
      description: `${label}的正式内容。`,
      isActive: completed < 8 && stageId === activeStageId,
      label,
      readiness: index < completed ? 'complete' : stageId === activeStageId ? 'ready' : 'blocked',
      requirements: [],
      stageId,
      staleReason: null,
    })),
    status: completed === 8 ? 'complete' : 'active',
    updatedAt: NOW,
    version: completed + 1,
    workflowRunId: 'f07c3c61-169d-4e6d-80db-550000000099',
  };
}

function autonomousStoryRunFixture(
  status: 'completed' | 'running',
  completed: number,
  activeStageId: AutonomousStoryCreationRun['activeStageId'],
  target: AutonomousStoryCreationRun['target'] = 'story_handoff',
): AutonomousStoryCreationRun {
  const total = target === 'story_core' ? 2 : 8;
  return {
    activeStageId,
    authorization: 'user_scoped_auto_adopt',
    blocked: null,
    childRunId: null,
    completedAt: status === 'completed' ? NOW : null,
    completedStageIds: STORY_WORKFLOW_STAGES.slice(0, completed)
      .filter((_, index) => index < total)
      .map(({ stageId }) => stageId),
    createdAt: NOW,
    failure: null,
    policy: 'auto_adopt_with_gates',
    progress: { completed, total },
    projectId: project.projectId,
    resumeCount: 0,
    runId: 'f07c3c61-169d-4e6d-80db-550000000098',
    stageAttempt: 0,
    status,
    target,
    updatedAt: NOW,
    version: completed + 1,
  };
}

function autonomousProjectRunFixture(
  status: 'blocked' | 'cancelled' | 'completed' | 'running',
  completed: number,
  activeStageId: AutonomousProjectCreationRun['activeStageId'],
): AutonomousProjectCreationRun {
  const stageIds = ['story', 'screenplays'] as const;
  const terminal = status === 'cancelled' || status === 'completed';
  const episodes = completed >= 2 ? { completed: 3, total: 3 } : { completed: 0, total: 3 };
  const scenes = { completed: 0, total: 0 };
  return {
    activeChild: null,
    activeStageId,
    authorization: 'user_scoped_auto_adopt',
    blocked:
      status === 'blocked'
        ? {
            code: 'STAGE_BLOCKED',
            episodeContractId: null,
            message: '当前阶段需要处理。',
            scriptSceneId: null,
            stageId: activeStageId ?? 'story',
          }
        : null,
    completedAt: terminal ? NOW : null,
    completedStageIds: stageIds.slice(0, completed),
    createdAt: NOW,
    failure: null,
    policy: 'auto_adopt_with_gates',
    progress: {
      episodes,
      scenes,
      stages: { completed, total: 2 },
    },
    projectId: project.projectId,
    resumeCount: 0,
    runId: 'f07c3c61-169d-4e6d-80db-550000000097',
    status,
    target: 'formal_screenplays',
    updatedAt: NOW,
    version: completed + 1,
  };
}

function autonomousSceneRunFixture(
  status: 'cancelled' | 'completed' | 'running',
  completed: number,
  activeStageId: AutonomousSceneCreationRun['activeStageId'],
  scriptSceneId = SCRIPT_SCENE_ID,
): AutonomousSceneCreationRun {
  const stageIds = ['directing', 'shots', 'storyboard_panels'] as const;
  const terminal = status === 'cancelled' || status === 'completed';
  return {
    activeStageId,
    authorization: 'user_scoped_auto_adopt',
    blocked: null,
    childRunId: null,
    completedAt: terminal ? NOW : null,
    completedStageIds: stageIds.slice(0, completed),
    createdAt: NOW,
    failure: null,
    policy: 'auto_adopt_with_gates',
    progress: { completed, total: 3 },
    projectId: project.projectId,
    resumeCount: 0,
    runId: '4ed729cb-6fe5-4210-b890-2ec4ac0fc267',
    scriptSceneId,
    stageAttempt: 0,
    status,
    target: 'storyboard_formal',
    updatedAt: NOW,
    version: completed + 1,
  };
}

const narrativeOverview: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: CANON_SCOPE_ID,
    createdAt: NOW,
    mainBranchId: MAIN_BRANCH_ID,
    mainRealityFrameId: MAIN_REALITY_FRAME_ID,
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: STORY_BASELINE_ID,
    storyDesignVersionId: STORY_DESIGN_VERSION_ID,
    version: 1,
  },
  currentStoryDesign: {
    completeStory: null,
    createdAt: NOW,
    createdBy: 'user',
    logline: '年轻守灯人追查一艘不应存在的船。',
    storyCore: null,
    storyDesignVersionId: STORY_DESIGN_VERSION_ID,
    themeDirection: null,
    title: '雾灯',
    version: 1,
  },
  initializedAt: NOW,
  mode: 'original',
  narrativeProjectId: 'f14806ad-f17d-4384-ae18-312a6b537aa3',
  projectId: project.projectId,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: { canonScopeId: CANON_SCOPE_ID, kind: 'target', label: '目标正典' },
};

const emptyCreativeBriefWorkspace: CreativeBriefAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  researchDossier: null,
  reviewReadiness: { state: 'none' },
};

const creativeBriefCandidateWorkspace: CreativeBriefAgentWorkspace = {
  ...emptyCreativeBriefWorkspace,
  latestCandidate: {
    baseClassificationVersionId: null,
    candidateId: '20000000-0000-4000-8000-000000000001',
    content: {
      briefAnalysis: {
        audienceDescription: '喜欢现实悬疑与亲情题材的短视频观众',
        avoid: ['不把录音解释为灵异现象'],
        creativePriorities: ['停航倒计时', '父女和解'],
        desiredExperience: '先紧张追索，再获得温暖但克制的情感释放。',
        mustKeep: ['三集九十秒', '渡口、维修棚、旧灯塔'],
        productionConstraints: ['主要角色不超过三人'],
        researchQuestions: [],
      },
      creativeSetting: {
        backgroundAndWorld: {
          governingRules: ['台风来临后渡船必须停航', '录音来自现实存储介质'],
          timeAndPlace: '当代东南沿海离岛，台风登陆前一夜。',
          worldPremise: '小岛依靠每日最后一班渡船与外界相连。',
        },
        creativeExpression: {
          pacing: '每集以新录音开局，以更危险的线索收尾。',
          pointOfView: '紧贴林夏的限制视角。',
          toneAndStyle: '现实、克制，悬疑压力中保留亲情温度。',
        },
        logline: '林夏必须在停航前循着父亲录音找到失踪孩子。',
        storyEngine: {
          centralConflict: '救人倒计时与林夏逃避父亲往事的内心阻力同时升级。',
          direction: '从录音碎片追到旧灯塔，在救人行动中完成父女告别。',
          protagonistFocus: '回乡处理遗物的年轻快递员林夏。',
          stakes: '失败会让孩子失去获救窗口，林夏也会永远误解父亲。',
        },
        storyOverview: '林夏在父亲遗物中发现录音，与维修工周屿沿三处场景追索真相。',
        thematicDesign: {
          centralTheme: '迟到的爱仍能抵达。',
          dramaticQuestion: '林夏能否在失去之前听懂父亲未说出口的话。',
          emotionalExperience: '从猜疑、紧迫走向理解与释怀。',
        },
        workingTitle: '最后一班渡船',
      },
      decisionProposals: [
        {
          allowCustom: true,
          context: '结局方向会改变第三集的情感余韵。',
          options: [
            {
              description: '救出孩子后乘末班船离岛。',
              impact: '完成感更强。',
              label: '乘船离开',
              optionId: 'leave',
            },
            {
              description: '救出孩子后留在岛上。',
              impact: '回归意味更强。',
              label: '选择留下',
              optionId: 'stay',
            },
          ],
          question: '林夏最后是否乘船离开？',
          recommendationReason: '乘船离开能兑现片名并形成清晰动作收束。',
          recommendedOptionId: 'leave',
        },
      ],
      openQuestions: [],
      rationale: '围绕用户指定的低成本现实悬疑方向展开。',
      selection: {
        primaryGenreTermId: 'nos.narrative.genre.suspense',
        secondaryGenreTermIds: ['nos.narrative.genre.family'],
        settingTermIds: ['nos.narrative.setting.rural'],
        storyEraTermId: 'nos.narrative.era.contemporary',
        toneTermIds: ['nos.narrative.tone.restrained'],
        worldModeTermId: 'nos.narrative.world.real_world',
      },
      summary: '三集现实悬疑亲情动态漫的完整创作设定。',
    },
    createdAt: NOW,
    runId: '20000000-0000-4000-8000-000000000002',
    status: 'pending',
    targetCanonScopeId: CANON_SCOPE_ID,
  },
  reviewReadiness: { state: 'actionable' },
};

const emptyScreenplayWorkspace: ScreenplayAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  episodeContractId: null,
  episodes: [],
  generationBatch: null,
  latestCandidate: null,
  messages: [],
  projectId: project.projectId,
  reviewReadiness: { state: 'none' },
};

const emptyStoryCoreWorkspace: StoryAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  reviewReadiness: { state: 'none' },
};

const emptyWorldBuildingWorkspace: StoryStageAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  reviewReadiness: { state: 'none' },
  stageId: 'world_building',
};

const emptyStorylineWorkspace: StoryStageAgentWorkspace = {
  ...emptyWorldBuildingWorkspace,
  stageId: 'storyline',
};

const emptyPlotStructureWorkspace: StoryPlotStageAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: null,
  messages: [],
  reviewReadiness: { state: 'none' },
  stageId: 'plot_structure',
};

const emptyScenePlanningWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyPlotStructureWorkspace,
  stageId: 'scene_planning',
};

const runningPlotStructureWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyPlotStructureWorkspace,
  activeRun: {
    agentPresetVersionId: 'plot-structure-v1',
    attemptCount: 1,
    basePlotPlanVersionId: null,
    baseStoryBaselineId: STORY_BASELINE_ID,
    completedAt: null,
    contextSnapshotId: 'f07c3c61-169d-4e6d-80db-55a7bff30011',
    createdAt: NOW,
    errorCode: null,
    modelId: 'deepseek-chat',
    promptTemplateVersionId: 'plot-structure-prompt-v1',
    providerId: 'deepseek',
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30012',
    stageId: 'plot_structure',
    status: 'running',
  },
};

const worldCandidateWorkspace: StoryStageAgentWorkspace = {
  ...emptyWorldBuildingWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30101',
    content: {
      assertions: [
        {
          discourseRange: null,
          object: { kind: 'proposed', proposedEntityKey: 'rain_station' },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
          subject: { kind: 'proposed', proposedEntityKey: 'lin_yu' },
          supersedesAssertionId: null,
          worldRange: { endOrdinal: null, startOrdinal: 0 },
        },
      ],
      assertionEnds: [],
      entities: [
        {
          aliases: ['姐姐'],
          description: '离家二十年、在雨夜回到旧车站的摄影师。',
          displayName: '林雨',
          entityTypeId: 'nos.core.character',
          narrativeProfile: {
            appearance: {
              everydayStyle: '深色防水外套配旧相机包。',
              hairAndMakeup: '短发被雨打湿，不做精致妆面。',
              identityMarkers: ['父亲的旧相机'],
              stablePhysicalTraits: ['左手虎口有旧疤'],
              states: [
                {
                  continuityRequirements: ['外套从肩部开始逐渐湿透'],
                  description: '进入暴雨后的湿透状态。',
                  forbiddenElements: ['湿痕不能在后续镜头突然消失'],
                  label: '雨中寻找',
                  stateKey: 'searching_in_rain',
                  trigger: '林雨离开候车室进入站台暴雨。',
                },
              ],
            },
            arcDirection: '从等待妹妹先原谅，到主动承认当年的离开。',
            centralConflict: '越接近妹妹，越害怕真相证明自己来得太迟。',
            externalGoal: '在末班车离开前找到失散的妹妹。',
            internalNeed: '承认自己当年离开造成的伤害。',
            personalityTraits: ['克制', '敏锐'],
            profileKind: 'character',
            secrets: ['她一直保留妹妹寄出的最后一张车票'],
            speechStyle: '句子短，习惯先观察再回答。',
            storyFunction: '推动雨夜寻找并承担和解选择的主角。',
          },
          proposedEntityKey: 'lin_yu',
        },
        {
          aliases: ['旧车站'],
          description: '暴雨中即将停运的老式海边车站。',
          displayName: '雨夜车站',
          entityTypeId: 'nos.core.location',
          narrativeProfile: {
            atmosphere: '雨声、旧广播和昏黄灯管构成封闭压迫感。',
            dramaticFunction: '让姐妹在有限路线里数次擦肩并最终相认。',
            profileKind: 'location',
            socialMeaning: '一座见证离开与归来的公共记忆空间。',
            spatialRules: ['站台尽头只允许一条通往旧候车室的通道。'],
          },
          proposedEntityKey: 'rain_station',
        },
      ],
      entityRevisions: [],
      openQuestions: ['妹妹是否知道姐姐当年离开的真正原因？'],
      rationale: '不应向普通用户展示的推理过程',
      stageId: 'world_building',
      summary: '补全姐妹身份、旧车站与二十年前的失约。',
    },
    createdAt: NOW,
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30102',
    stageId: 'world_building',
    status: 'pending',
  },
  reviewReadiness: { state: 'actionable' },
};

const runningWorldBuildingWorkspace: StoryStageAgentWorkspace = {
  ...emptyWorldBuildingWorkspace,
  activeRun: {
    agentPresetVersionId: 'world-building-v1',
    attemptCount: 1,
    baseStoryBaselineId: STORY_BASELINE_ID,
    completedAt: null,
    contextSnapshotId: 'f07c3c61-169d-4e6d-80db-55a7bff30111',
    createdAt: NOW,
    errorCode: null,
    modelId: 'deepseek-chat',
    promptTemplateVersionId: 'world-building-prompt-v1',
    providerId: 'deepseek',
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30112',
    stageId: 'world_building',
    status: 'running',
  },
};

const storylineCandidateWorkspace: StoryStageAgentWorkspace = {
  ...emptyStorylineWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30201',
    content: {
      decisionProposals: [
        {
          allowCustom: true,
          context: '确认身份的先后会改变这一段的情感主动权。',
          options: [
            {
              description: '让林舟先认出对方并主动追上。',
              impact: '林舟承担行动推进。',
              label: '林舟先确认',
              optionId: 'lin_first',
            },
          ],
          question: '谁先确认身份？',
          recommendationReason: '让主角主动追上更能兑现寻找目标。',
          recommendedOptionId: 'lin_first',
        },
      ],
      eventRevisions: [
        {
          action: '末班车在暴雨中驶入站台，两人分别从相邻车门下车。',
          causalPredecessors: [],
          discourseRange: null,
          eventType: 'movement',
          evidenceNote: '校正正式事件的下车方向，避免空间穿帮。',
          expectedStoryEventVersionId: EXISTING_EVENT_VERSION_ID,
          location: { storyEntityId: LOCATION_ID },
          objective: '建立两人即将错身的空间关系。',
          outcome: '两人进入同一站台区域。',
          participants: [{ role: 'actor', storyEntityId: CHARACTER_ID }],
          stateDeltas: [],
          storyEventId: EXISTING_EVENT_ID,
          title: '末班车进站（校正）',
          trigger: '末班车到达旧车站。',
          turn: '暴雨遮住相邻车门的视线。',
          worldRange: { endOrdinal: 1, startOrdinal: 0 },
        },
      ],
      events: [
        {
          action: '两人在同一列末班车的两侧下车，又在人潮中错过。',
          causalPredecessors: [{ kind: 'existing', storyEventId: EXISTING_EVENT_ID }],
          discourseRange: null,
          eventType: 'movement',
          evidenceNote: '来自用户描述的雨夜车站重逢。',
          location: { storyEntityId: LOCATION_ID },
          objective: '让姐妹第一次进入同一空间。',
          outcome: '她们只看见一个似曾相识的背影。',
          participants: [{ role: 'actor', storyEntityId: CHARACTER_ID }],
          proposedEventKey: 'missed_reunion',
          stateDeltas: [
            {
              discourseRange: null,
              kind: 'assert_fact',
              object: { storyEntityId: LOCATION_ID },
              predicateDefinitionId: 'nos.rel.located_at',
              predicateKind: 'relation',
              subject: { storyEntityId: CHARACTER_ID },
              supersedesAssertionId: null,
              worldRange: { endOrdinal: null, startOrdinal: 2 },
            },
            {
              assertionId: EXISTING_ASSERTION_ID,
              endWorldOrdinal: 2,
              kind: 'end_fact',
            },
          ],
          title: '雨夜错身',
          trigger: '末班车同时到站。',
          turn: '姐姐听见童年昵称却没有回头。',
          worldRange: { endOrdinal: 2, startOrdinal: 1 },
        },
      ],
      openQuestions: ['谁会先确认对方的身份？'],
      rationale: '不应向普通用户展示的推理过程',
      stageId: 'storyline',
      summary: '把错身、追认和隐瞒真相串成连续因果。',
    },
    createdAt: NOW,
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30202',
    stageId: 'storyline',
    status: 'pending',
  },
  reviewReadiness: { state: 'actionable' },
};

const COMPLETE_PLOT_EPISODE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31001';
const COMPLETE_PLOT_THREAD_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31002';
const COMPLETE_PLOT_OBLIGATION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31003';
const COMPLETE_PLOT_ARC_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31004';
const COMPLETE_PLOT_SCENE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31005';
const COMPLETE_PLOT_BEAT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31006';
const COMPLETE_PLOT_TREATMENT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31008';
const COMPLETE_PLOT_TREATMENT_ELEMENT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31009';
const COMPLETE_PLOT_PROPOSITION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff31012';

const completePlotCandidateWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyPlotStructureWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff31010',
    content: {
      decisionProposals: [
        {
          allowCustom: true,
          context: '结尾是否明确相认，会改变第一集钩子的悬念强度。',
          options: [
            {
              description: '只让林舟看见熟悉背影，不立刻确认身份。',
              impact: '保留下一集继续追认的动力。',
              label: '保留背影悬念',
              optionId: 'keep_silhouette',
            },
          ],
          question: '第一集是否只留下背影线索？',
          recommendationReason: '短剧首集需要一个明确但未完全解答的视觉钩子。',
          recommendedOptionId: 'keep_silhouette',
        },
      ],
      openQuestions: ['第二集开头是否直接接续站台追逐？'],
      plan: {
        arcContracts: [
          {
            arcContractId: COMPLETE_PLOT_ARC_ID,
            cost: '必须承认自己曾主动放弃寻找。',
            criticalChoice: '在末班车关门前转身追上背影。',
            desire: '确认背影是不是失散的妹妹。',
            endState: '从回避旧事转为主动追认。',
            forbiddenStoryEventIds: [],
            need: '承认重逢需要她先承担行动。',
            obstacle: '暴雨、人群和即将关闭的站门。',
            obligationIds: [COMPLETE_PLOT_OBLIGATION_ID],
            requiredStoryEventIds: [EXISTING_EVENT_ID],
            startState: '把归来解释成一次普通路过。',
            subject: { characterId: CHARACTER_ID, kind: 'character' },
            themeRelation: '主动追认使“回家是一种选择”落到行动上。',
            turningPoints: ['听见童年昵称', '看见旧照片从背影口袋滑落'],
          },
        ],
        beatContracts: [
          {
            action: '林舟逆着下车人流追向站台出口。',
            beatContractId: COMPLETE_PLOT_BEAT_ID,
            goal: '跟上熟悉的背影',
            informationChange: '观众确认背影携带两人的旧照片。',
            nextBeatContractId: null,
            order: 0,
            previousBeatContractId: null,
            reaction: '背影听见昵称后停顿半拍，却没有回头。',
            referencedStoryEventIds: [EXISTING_EVENT_ID],
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
            stateDeltaRequirements: [],
          },
        ],
        climaxContract: {
          activeChoice: '林舟放弃登车，转身冲回暴雨中的站台。',
          aftermath: '末班车驶离，她手中只剩妹妹掉落的旧照片。',
          allowedUnresolvedObligationIds: [],
          climaxContractId: 'f07c3c61-169d-4e6d-80db-55a7bff31007',
          cost: '失去当晚离开旧城的机会。',
          failureRisk: '一旦站门关闭，她可能再次与妹妹错过多年。',
          finalCharacterState: '愿意留在旧城，主动完成这次寻找。',
          irreversibleStateDeltaRequirements: [
            {
              fromState: 'opened',
              kind: 'obligation_transition_required',
              obligationId: COMPLETE_PLOT_OBLIGATION_ID,
              toState: 'fulfilled',
            },
          ],
          mustResolveObligationIds: [COMPLETE_PLOT_OBLIGATION_ID],
          opposingForce: '关门倒计时、暴雨和拥挤人流。',
          predecessorStoryEventIds: [EXISTING_EVENT_ID],
          primaryPlotThreadId: COMPLETE_PLOT_THREAD_ID,
          protagonistCharacterId: CHARACTER_ID,
          requiredSetupObligationIds: [COMPLETE_PLOT_OBLIGATION_ID],
          themeQuestion: '回家是等待被认出，还是主动选择走向对方？',
        },
        dramaticObligations: [
          {
            actualPayoffSceneContractId: COMPLETE_PLOT_SCENE_ID,
            authorReason: '不应向普通用户展示的结构推理',
            dramaticObligationId: COMPLETE_PLOT_OBLIGATION_ID,
            expectedPayoff: '旧照片让林舟确认背影与妹妹有关。',
            importance: 5,
            kind: 'foreshadow',
            lifecycleState: 'opened',
            payoffDiscourseRange: { endOrdinal: 2, startOrdinal: 1 },
            plotThreadId: COMPLETE_PLOT_THREAD_ID,
            setupSceneContractId: COMPLETE_PLOT_SCENE_ID,
            title: '湿透的旧照片',
          },
        ],
        episodeContracts: [
          {
            endingHook: '妹妹的旧照片落在林舟脚边，背面写着当天日期。',
            episodeContractId: COMPLETE_PLOT_EPISODE_ID,
            episodeNumber: 1,
            logline: '林舟在暴雨站台看见疑似失散妹妹的背影，并决定追上去。',
            openingHook: '末班车冲进暴雨，两个相邻车门同时打开。',
            sceneContractIds: [COMPLETE_PLOT_SCENE_ID],
            seasonNumber: 1,
            targetDurationSeconds: 90,
            title: '雨夜错身',
          },
        ],
        plotThreads: [
          {
            arcContractIds: [COMPLETE_PLOT_ARC_ID],
            conflict: '林舟想确认身份，但背影始终被人流和暴雨遮断。',
            endSceneContractId: COMPLETE_PLOT_SCENE_ID,
            endingRequirement: '以旧照片建立妹妹确实到过站台的证据。',
            goal: '在站门关闭前确认熟悉背影的身份。',
            kind: 'primary',
            participantCharacterIds: [CHARACTER_ID],
            phase: 'setup',
            plotThreadId: COMPLETE_PLOT_THREAD_ID,
            startSceneContractId: COMPLETE_PLOT_SCENE_ID,
            title: '雨夜追认',
          },
        ],
        sceneContracts: [
          {
            advancesObligationIds: [COMPLETE_PLOT_OBLIGATION_ID],
            closesObligationIds: [COMPLETE_PLOT_OBLIGATION_ID],
            disclosureContract: {
              allowedReveals: [
                {
                  mode: 'image',
                  propositionId: COMPLETE_PLOT_PROPOSITION_ID,
                  targetAfterState: 'hinted',
                  targetBeforeState: 'hidden',
                },
              ],
              mustNotRevealPropositionIds: ['f07c3c61-169d-4e6d-80db-55a7bff31013'],
            },
            discourseRange: { endOrdinal: 2, startOrdinal: 1 },
            exitState: '林舟确认背影与妹妹有关，但仍未见到正脸。',
            forbiddenStoryEventIds: [],
            goal: '让林舟在站门关闭前追上熟悉背影。',
            hook: '旧照片背面出现当天日期。',
            locationStoryEntityId: LOCATION_ID,
            nextPreconditions: ['林舟拿到旧照片并继续寻找照片主人。'],
            obstacle: '暴雨、人流和快速关闭的站门。',
            plotThreadIds: [COMPLETE_PLOT_THREAD_ID],
            povCharacterId: CHARACTER_ID,
            preconditions: ['末班车已抵达旧车站。'],
            presentCharacterIds: [CHARACTER_ID],
            productionNotes: '保持妹妹只以背影出现，不提前展示正脸。',
            realizationConstraints: ['全场在同一站台完成。'],
            requiredActions: ['林舟逆着人流追赶', '旧照片从背影口袋滑落'],
            requiredChoices: ['林舟放弃上车，选择继续追赶'],
            requiredStoryEventIds: [EXISTING_EVENT_ID],
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
            stateDeltaRequirements: [
              {
                fromState: 'opened',
                kind: 'obligation_transition_required',
                obligationId: COMPLETE_PLOT_OBLIGATION_ID,
                toState: 'fulfilled',
              },
            ],
            title: '站台错身',
            turn: '背影听见昵称停顿，却被关门人流重新隔开。',
            worldRange: { endOrdinal: 2, startOrdinal: 1 },
          },
        ],
        sceneTreatments: [
          {
            atmosphere: '雨声、刹车声和关门提示音不断叠高。',
            dramaticAction: '林舟逆行追赶，背影在出口前停顿又离开。',
            elements: [
              {
                addresseeCharacterIds: [],
                kind: 'dialogue',
                preservation: 'preserve_exact',
                purpose: 'probe',
                referencedStoryEventIds: [EXISTING_EVENT_ID],
                sceneTreatmentElementId: COMPLETE_PLOT_TREATMENT_ELEMENT_ID,
                speakerCharacterId: CHARACTER_ID,
                subtext: '她害怕认错，也更怕再次错过。',
                text: '小雨！是你吗？',
              },
            ],
            exitHook: '照片背面的当天日期进入画面。',
            heading: '外景·雨夜车站站台·夜',
            participants: [
              {
                characterId: CHARACTER_ID,
                exitChange: '从犹豫转为继续追查。',
                hiddenGoal: '确认自己并没有被妹妹彻底遗忘。',
                tactic: '用童年昵称逼背影回头。',
                visibleGoal: '确认背影身份。',
              },
            ],
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
            sceneTreatmentId: COMPLETE_PLOT_TREATMENT_ID,
            turn: '背影停顿证明她听懂了昵称。',
          },
        ],
        themeStatement: '回家不是等待被认出，而是主动走向仍在乎的人。',
      },
      rationale: '不应向普通用户展示的完整结构推理',
      stageId: 'plot_structure',
      summary: '用雨夜错身、旧照片和关门倒计时建立第一集完整结构。',
    },
    createdAt: NOW,
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff31011',
    stageId: 'plot_structure',
    status: 'pending',
  },
  reviewReadiness: { state: 'actionable' },
};

const acceptedCompletePlotSnapshot = (() => {
  const content = completePlotCandidateWorkspace.latestCandidate?.content;
  if (content === undefined || content.stageId !== 'plot_structure' || !('plan' in content)) {
    throw new Error('Complete plot fixture is missing.');
  }
  return {
    currentVersion: content.plan,
    projectId: project.projectId,
    state: 'ready',
  } as unknown as PlotPlanSnapshot;
})();

const plotCandidateWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyPlotStructureWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30301',
    content: {
      changeSet: {
        episodeContractUpserts: [
          {
            endingHook: '妹妹在旧照片背面看见姐姐留下的地址。',
            episodeContractId: 'f07c3c61-169d-4e6d-80db-55a7bff30303',
            episodeNumber: 2,
            logline: '妹妹沿着照片中的线索寻找姐姐。',
            openingHook: '雨停后，站台只剩下一张湿透的照片。',
            sceneContractIds: [],
            seasonNumber: 1,
            targetDurationSeconds: 90,
            title: '照片背面',
          },
        ],
        targetEpisodeCount: 5,
      },
      coverage: {
        fromEpisodeNumber: 2,
        nextEpisodeNumber: 3,
        status: 'in_progress',
        throughEpisodeNumber: 2,
      },
      openQuestions: ['第五集是否让姐妹正式和解？'],
      proposalKind: 'episode_expansion',
      rationale: '不应向普通用户展示的推理过程',
      stageId: 'plot_structure',
      summary: '先补出第二集，让寻找从一张旧照片开始。',
    },
    createdAt: NOW,
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30302',
    stageId: 'plot_structure',
    status: 'pending',
  },
  reviewReadiness: { state: 'actionable' },
};

const SCENE_CONTRACT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30403';
const SCENE_PLAN_BEAT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30404';
const SCENE_PLAN_TREATMENT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30405';
const SCENE_PLAN_ACTION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30406';
const SCENE_PLAN_DIALOGUE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30407';
const EPISODE_CONTRACT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30503';
const SCRIPT_SCENE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30504';
const SCRIPT_BEAT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30505';
const DIRECTING_CANDIDATE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30701';
const SHOT_CANDIDATE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30801';
const STORYBOARD_PANEL_CANDIDATE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30901';

const sceneDirectingWorkspace: SceneDirectingAgentProjectWorkspace = {
  items: [
    {
      activeRun: null,
      candidateHistory: [],
      latestCandidate: {
        baseCoveragePlanVersionId: null,
        baseDirectingProfileVersionId: null,
        baseSceneDramaticAnalysisVersionId: null,
        baseStagingPlanVersionId: null,
        candidateId: DIRECTING_CANDIDATE_ID,
        content: {
          analysis: {
            audienceInformation: [],
            beatAnalyses: [
              {
                audienceIntent: 'anticipate',
                conflict: '顾鸣逼近真相，沈叔试图维持沉默。',
                objective: '让沈叔露出他知道档案被改过。',
                performanceActions: ['停顿', '遮住日期'],
                scriptBeatId: SCRIPT_BEAT_ID,
                strategy: '先让动作露出破绽，再让对白追上。',
                subtext: '沈叔害怕的不是档案，而是档案背后的人。',
                turningPoint: '沈叔下意识挡住被重写的日期。',
              },
            ],
            conflict: '追问真相与保护旧秘密正面冲突。',
            exitState: '顾鸣确认沈叔在隐瞒。',
            mustPreserve: ['被改写的日期必须先被观众看见。'],
            objective: '确认档案确实被人动过。',
            pointOfViewCharacterIds: [CHARACTER_ID],
            prohibitedEarlyDisclosurePropositionIds: [],
            requiredDialogueLineIds: [],
            valueShift: { from: '怀疑', to: '确认有人隐瞒' },
          },
          approach: '先跟着顾鸣观察，不急着切船票特写。',
          coverage: {
            coverageUnits: [
              {
                alternativeStrategy: null,
                continuityProtections: ['axis', 'eyeline'],
                coverageType: 'master',
                coverageUnitId: 'f07c3c61-169d-4e6d-80db-55a7bff30702',
                coveredActionBlockIds: [],
                coveredDialogueLineIds: [],
                coveredScriptBeatIds: [SCRIPT_BEAT_ID],
                performanceActions: ['保留遮挡日期前的半拍迟疑。'],
                purpose: '在连续空间里保护追问和遮挡。',
                required: true,
              },
            ],
            editorialRiskNotes: ['不要过早用特写解释船票来源。'],
          },
          openQuestions: ['要不要保留雾笛盖住最后半句对白？'],
          profile: null,
          staging: {
            movements: [
              {
                description: '沈叔从桌边挪到档案柜前，挡住被改写的日期。',
                fromAnchorId: 'f07c3c61-169d-4e6d-80db-55a7bff30703',
                interactionEntityId: null,
                movementId: 'f07c3c61-169d-4e6d-80db-55a7bff30705',
                order: 1,
                scriptActionBlockId: null,
                scriptBeatId: SCRIPT_BEAT_ID,
                storyEntityId: CHARACTER_ID,
                toAnchorId: 'f07c3c61-169d-4e6d-80db-55a7bff30704',
              },
            ],
            participants: [
              {
                entryAnchorId: 'f07c3c61-169d-4e6d-80db-55a7bff30703',
                exitAnchorId: 'f07c3c61-169d-4e6d-80db-55a7bff30704',
                finalFacing: 'camera_left',
                initialEyelineTargetEntityId: null,
                initialFacing: 'unknown',
                storyEntityId: CHARACTER_ID,
              },
            ],
            spatialAnchors: [
              {
                anchorKind: 'entry',
                label: '档案桌边',
                spatialAnchorId: 'f07c3c61-169d-4e6d-80db-55a7bff30703',
                storyEntityId: null,
              },
              {
                anchorKind: 'zone',
                label: '档案柜前',
                spatialAnchorId: 'f07c3c61-169d-4e6d-80db-55a7bff30704',
                storyEntityId: null,
              },
            ],
            spatialAxis: '以档案桌和档案柜连线为主轴。',
          },
          summary: '用遮挡、停顿和雾笛把秘密压在动作下面。',
        },
        createdAt: NOW,
        runId: 'f07c3c61-169d-4e6d-80db-55a7bff30706',
        sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
        status: 'pending',
        upstream: {
          cinematicVocabularyReleaseId: 'nos.cinematic.core:v1',
          deliveryBriefReleaseId: 'f07c3c61-169d-4e6d-80db-55a7bff30707',
          directingKnowledgeBindingVersionId: 'f07c3c61-169d-4e6d-80db-55a7bff30708',
          directingRulePackReleaseId: 'nos.directing.foundation:v1',
          scriptReleaseId: 'f07c3c61-169d-4e6d-80db-55a7bff30709',
          visualBibleReleaseId: 'f07c3c61-169d-4e6d-80db-55a7bff30710',
        },
      },
      projectId: project.projectId,
      reviewReadiness: { state: 'actionable' },
      scene: {
        actionBlockIds: [],
        dialogueLineIds: [],
        heading: '内景·旧灯塔档案室·雾夜',
        order: 1,
        propositionIds: [],
        scriptBeatIds: [SCRIPT_BEAT_ID],
        scriptSceneId: SCRIPT_SCENE_ID,
        storyEntityIds: [CHARACTER_ID],
        version: 1,
      },
    },
  ],
  projectId: project.projectId,
  truncated: false,
};

const directingUpstream = {
  cinematicVocabularyReleaseId: 'nos.cinematic.core:v1',
  coveragePlanVersionId: candidateStableId(30_001),
  deliveryBriefReleaseId: candidateStableId(30_002),
  directingKnowledgeBindingVersionId: candidateStableId(30_003),
  directingProfileVersionId: candidateStableId(30_004),
  directingRulePackReleaseId: 'nos.directing.foundation:v1',
  sceneDramaticAnalysisVersionId: candidateStableId(30_005),
  scriptReleaseId: candidateStableId(30_006),
  stagingPlanVersionId: candidateStableId(30_007),
  visualBibleReleaseId: candidateStableId(30_008),
} as const;

const candidateShotPlans = Array.from({ length: 9 }, (_, index) => {
  const ordinal = index + 1;
  const shotId = candidateStableId(31_000 + ordinal);
  return {
    alternativeCoverageBoundary: '不得用解释性插入镜头替代人物的连续动作。',
    anchors: {
      coverageUnitIds: [candidateStableId(32_000 + ordinal)],
      scriptActionBlockIds: [],
      scriptBeatIds: [SCRIPT_BEAT_ID],
      scriptDialogueLineIds: [],
    },
    attentionTargets: [{ targetId: CHARACTER_ID, targetKind: 'story_entity' }],
    baseSequenceVersionId: null,
    camera: {
      angleConceptId: null,
      axisStrategy: 'preserve',
      cameraHeight: 'eye_level',
      compositionConceptIds: [],
      depthOfFieldIntent: '人物和档案柜保持在同一叙事焦点内。',
      focusTarget: { targetId: CHARACTER_ID, targetKind: 'story_entity' },
      lensIntent: '使用自然透视，不夸张空间纵深。',
      movementConceptIds: ['nos.cinema.camera.movement.tracking'],
      scaleConceptId: 'nos.cinema.camera.shot_scale.medium_shot',
      screenDirection: 'left_to_right',
    },
    capabilityRequirement: {
      cancellation: 'preferred',
      controlCapabilities: ['character_reference', 'location_reference'],
      heightPixels: 1920,
      maximumReferenceCount: 4,
      privacy: 'local_only',
      targetMedia: 'video',
      widthPixels: 1080,
    },
    continuityIntents: [
      {
        dimension: 'screen_direction',
        entryState: '顾鸣从画面左侧进入。',
        exitState: '顾鸣停在画面右侧档案柜前。',
        note: '保持人物从左向右的行动方向。',
        transition: 'maintain',
      },
    ],
    directorRationale: '用连续观察代替抢先解释，让观众与顾鸣同时发现异常。',
    editorial: {
      cutInMotivation: '门被推开，空间第一次显露。',
      cutOutMotivation: '人物停在被改写的日期前。',
      rhythmRole: ordinal === 1 ? 'establish' : 'emphasis',
      transitionIn: 'cut',
      transitionOut: 'cut',
    },
    emotionalTarget:
      ordinal === 1 ? '从警觉推进到确认异常。' : `补足第 ${String(ordinal)} 个情绪落点。`,
    expectedCurrentVersionId: null,
    eyelines: [],
    fallbackPolicy: {
      allowedDegradations: ['candidate_count'],
      neverChangeDimensions: ['story', 'continuity'],
      note: '可以减少生成候选数量，但不能改变故事动作和连续性。',
    },
    lockSet: {
      lockedDimensions: ['story', 'continuity'],
      lockedReferenceIds: [CHARACTER_ID],
    },
    mustCommunicatePropositionIds: [],
    performanceActions: ['推门后先观察，再走向档案柜。'],
    purpose: ordinal === 1 ? '连续交代入场、空间和目标' : `补充镜头 ${String(ordinal)}`,
    reviewState: 'approved',
    scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
    shotId,
    sound: {
      ambienceIntent: '海风与雾笛保持远处层次。',
      audiblePerspective: 'objective',
      dialogueLineIds: [],
      postLapFrames: 0,
      preLapFrames: 0,
      silenceRequired: false,
      soundIntents: ['门轴声与湿鞋落地声清晰可辨。'],
    },
    spatialAnchorIds: [],
    subjectBindings: [
      {
        lookBindingVersionId: null,
        role: 'primary',
        storyEntityId: CHARACTER_ID,
        visualLookVersionId: candidateStableId(33_000 + ordinal),
      },
    ],
    timing: {
      frameRate: { denominator: 1, numerator: 24 },
      handleInFrames: 0,
      handleOutFrames: 0,
      maximumDurationFrames: ordinal === 1 ? 300 : 120,
      minimumDurationFrames: 48,
      targetDurationFrames: ordinal === 1 ? 240 : 96,
    },
    upstream: directingUpstream,
    variationPolicy: {
      allowedDimensions: ['camera'],
      candidateCount: 1,
      explorationDirections: ['只允许微调机位距离。'],
      forbiddenDimensions: ['story', 'continuity'],
    },
  } as const;
});

const sceneShotWorkspace = {
  items: [
    {
      activeRun: null,
      candidateHistory: [],
      latestCandidate: {
        baseShotSequenceVersionId: null,
        candidateId: SHOT_CANDIDATE_ID,
        content: {
          openQuestions: ['推门后要不要让海风声立刻消失？'],
          sequence: candidateShotPlans.map((shot) => ({
            shotId: shot.shotId,
            targetDurationFrames: shot.timing.targetDurationFrames,
            transitionIn: 'cut',
            transitionOut: 'cut',
          })),
          shots: candidateShotPlans,
          summary: '一个长镜头跟着顾鸣进入档案室，停在被改写的柜门前。',
        },
        createdAt: NOW,
        runId: candidateStableId(34_001),
        sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
        status: 'pending',
        upstream: directingUpstream,
      },
      projectId: project.projectId,
      reviewReadiness: { state: 'actionable' },
      scene: {
        actionBlockIds: [],
        dialogueLineIds: [],
        heading: '内景·旧灯塔档案室·雾夜',
        order: 0,
        propositionIds: [],
        scriptBeatIds: [SCRIPT_BEAT_ID],
        scriptSceneId: SCRIPT_SCENE_ID,
        storyEntityIds: [CHARACTER_ID],
        version: 1,
      },
    },
  ],
  projectId: project.projectId,
  truncated: false,
} as unknown as SceneShotAgentProjectWorkspace;

const candidatePanels = Array.from({ length: 9 }, (_, index) => ({
  actionState: index === 0 ? '顾鸣推开档案室的门。' : `第 ${String(index + 1)} 个动作状态。`,
  anchors: {
    scriptActionBlockIds: [],
    scriptBeatIds: [SCRIPT_BEAT_ID],
    scriptDialogueLineIds: [],
    soundIntentOrdinals: [],
  },
  artifact: null,
  caption:
    index === 0
      ? '顾鸣推开档案室的门'
      : index === 8
        ? '第九格仍可完整审阅'
        : `第 ${String(index + 1)} 格关键动作`,
  expectedCurrentVersionId: null,
  framing: {
    angleConceptId: null,
    cameraState: '保持人物行动方向与档案柜空间关系。',
    compositionConceptIds: [],
    scaleConceptId: 'nos.cinema.camera.shot_scale.medium_shot',
  },
  kind: index === 0 ? 'start' : 'key_action',
  panelId: candidateStableId(35_000 + index),
  relativeFrame: index * 24,
  shotId: candidateShotPlans[0]?.shotId ?? candidateStableId(31_001),
  shotPlanVersionId: candidateStableId(36_001),
}));

const storyboardPanelWorkspace = {
  items: [
    {
      activeRun: null,
      candidateHistory: [],
      latestCandidate: {
        candidateId: STORYBOARD_PANEL_CANDIDATE_ID,
        content: {
          panels: candidatePanels,
          timingItems: [
            {
              durationFrames: 216,
              panelIds: candidatePanels.map((panel) => panel.panelId),
              sequenceItemId: candidateStableId(37_001),
              shotPlanVersionId: candidateStableId(36_001),
              transitionInFrames: 0,
              transitionOutFrames: 0,
            },
          ],
        },
        createdAt: NOW,
        openQuestions: ['沈叔的反应要不要单独留一格？'],
        runId: candidateStableId(38_001),
        sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
        status: 'pending',
        summary: '用三张画面保留开门、发现线索和沈叔躲闪的反应。',
        upstream: {
          baseTimingPlanVersionId: null,
          shotPlanVersionIds: [candidateStableId(36_001)],
          shotSequenceVersionId: candidateStableId(39_001),
          shotUpstream: directingUpstream,
        },
      },
      projectId: project.projectId,
      reviewReadiness: { state: 'actionable' },
      scene: {
        actionBlockIds: [],
        dialogueLineIds: [],
        heading: '内景·旧灯塔档案室·雾夜',
        order: 0,
        propositionIds: [],
        scriptBeatIds: [SCRIPT_BEAT_ID],
        scriptSceneId: SCRIPT_SCENE_ID,
        storyEntityIds: [CHARACTER_ID],
        version: 1,
      },
    },
  ],
  projectId: project.projectId,
  truncated: false,
} as unknown as StoryboardPanelAgentProjectWorkspace;

const sceneCandidateWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyScenePlanningWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30401',
    content: {
      changeSet: {
        beatContractUpserts: [
          {
            action: '林舟逆着关门人流追向站台出口。',
            beatContractId: SCENE_PLAN_BEAT_ID,
            goal: '确认熟悉背影是否听懂童年昵称。',
            informationChange: '背影的停顿证明昵称命中了共同记忆。',
            order: 1,
            reaction: '背影停顿半拍，却被人流重新隔开。',
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
          },
        ],
        removedBeatContractIds: [COMPLETE_PLOT_BEAT_ID],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [
          {
            advancesObligationIds: [COMPLETE_PLOT_OBLIGATION_ID],
            closesObligationIds: [],
            discourseStartOrdinal: 1,
            episodeContractId: COMPLETE_PLOT_EPISODE_ID,
            exitState: '妹妹确信刚才的人就是姐姐。',
            goal: '让姐妹第一次看见对方。',
            hook: '广播里突然响起她们童年的昵称。',
            locationStoryEntityId: LOCATION_ID,
            obstacle: '拥挤人潮遮挡视线。',
            plotThreadIds: [COMPLETE_PLOT_THREAD_ID],
            povCharacterId: CHARACTER_ID,
            presentCharacterIds: [CHARACTER_ID],
            requiredActions: ['姐姐下车', '妹妹追上去'],
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
            title: '末班车到站',
            turn: '姐姐听见昵称却选择继续离开。',
            worldStartOrdinal: 1,
          },
        ],
        sceneTreatmentUpserts: [
          {
            atmosphere: '雨声、刹车声与关门提示音不断叠高。',
            dramaticAction: '林舟逆行追赶，背影在出口前停顿又离开。',
            elements: [
              {
                kind: 'action',
                referencedStoryEventIds: [EXISTING_EVENT_ID],
                sceneTreatmentElementId: SCENE_PLAN_ACTION_ID,
                text: '林舟护住旧照片，逆着下车人流冲向出口。',
              },
              {
                addresseeCharacterIds: [],
                kind: 'dialogue',
                preservation: 'preserve_exact',
                purpose: 'probe',
                referencedStoryEventIds: [EXISTING_EVENT_ID],
                sceneTreatmentElementId: SCENE_PLAN_DIALOGUE_ID,
                speakerCharacterId: CHARACTER_ID,
                subtext: '她害怕认错，也更怕再次错过。',
                text: '小雨！是你吗？',
              },
            ],
            exitHook: '背影消失，只留下被雨打湿的旧照片。',
            heading: '外景·雨夜车站站台·夜',
            participants: [
              {
                characterId: CHARACTER_ID,
                exitChange: '从犹豫转为继续追查。',
                hiddenGoal: '确认自己没有被妹妹彻底遗忘。',
                tactic: '用童年昵称逼背影回头。',
                visibleGoal: '确认背影身份。',
              },
            ],
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
            sceneTreatmentId: SCENE_PLAN_TREATMENT_ID,
            turn: '背影停顿证明她听懂了昵称。',
          },
        ],
      },
      coverage: {
        nextScope: null,
        scope: '第一集雨夜车站重逢段落',
        status: 'complete',
      },
      openQuestions: ['这次错身是否保留一句对白？'],
      rationale: '不应向普通用户展示的推理过程',
      stageId: 'scene_planning',
      summary: '为第一集新建 SceneContract + BeatContract(1, order 0/0) + 完整 SceneTreatment。',
    },
    createdAt: NOW,
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30402',
    stageId: 'scene_planning',
    status: 'pending',
  },
  reviewReadiness: { state: 'actionable' },
};

const screenplayCandidateWorkspace: ScreenplayAgentWorkspace = {
  ...emptyScreenplayWorkspace,
  episodeContractId: EPISODE_CONTRACT_ID,
  episodes: [
    {
      episodeContractId: EPISODE_CONTRACT_ID,
      episodeNumber: 1,
      narrativeRealizationId: null,
      sceneContractIds: [SCENE_CONTRACT_ID],
      seasonNumber: 1,
      state: 'reviewable',
      structuredScriptVersionId: null,
      title: '雨夜重逢',
    },
  ],
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30501',
    content: {
      coverage: {
        nextScope: null,
        sceneContractIds: [SCENE_CONTRACT_ID],
        status: 'complete',
      },
      rationale: '不应向普通用户展示的推理过程',
      script: {
        actionBlocks: [
          {
            order: 1,
            referencedStoryEventIds: [],
            scriptActionBlockId: 'f07c3c61-169d-4e6d-80db-55a7bff30506',
            scriptBeatId: SCRIPT_BEAT_ID,
            text: '末班车驶入站台，雨水沿车窗向后飞去。',
          },
        ],
        dialogueInteractions: [],
        dialogueLines: [
          {
            communicatedPropositionIds: [],
            continuationOfDialogueLineId: null,
            deliveryIntent: '隔着人潮，几乎不敢确认。',
            dialogueLineId: 'f07c3c61-169d-4e6d-80db-55a7bff30507',
            emotionalIntent: '迟疑与期待',
            isVoiceOver: false,
            language: 'zh',
            order: 2,
            referencedStoryEventIds: [],
            scriptBeatId: SCRIPT_BEAT_ID,
            speakerCharacterId: CHARACTER_ID,
            speechPresentationIntent: 'on_screen',
            targetDurationMilliseconds: null,
            text: '姐，是你吗？',
          },
        ],
        language: 'zh',
        performanceBeats: [],
        scenes: [
          {
            entryText: '雨夜。',
            exitText: '列车驶离。',
            heading: '外景·旧车站站台·夜',
            order: 1,
            productionNotes: '',
            sceneContractId: COMPLETE_PLOT_SCENE_ID,
            scriptSceneId: SCRIPT_SCENE_ID,
            summary: '姐妹在人潮中短暂看见对方。',
          },
        ],
        scriptBeats: [
          {
            beatContractId: 'f07c3c61-169d-4e6d-80db-55a7bff30508',
            order: 1,
            realizationSummary: '错身后第一次呼喊。',
            scriptBeatId: SCRIPT_BEAT_ID,
            scriptSceneId: SCRIPT_SCENE_ID,
          },
        ],
        title: '雨夜重逢',
      },
      summary: '完成第一集雨夜车站的动作和对白。',
    },
    createdAt: NOW,
    episodeContractId: EPISODE_CONTRACT_ID,
    runId: 'f07c3c61-169d-4e6d-80db-55a7bff30502',
    status: 'pending',
  },
  reviewReadiness: { state: 'actionable' },
};

const storyCandidateWorkspace: StoryAgentWorkspace = {
  activeRun: null,
  candidateHistory: [],
  decisions: [],
  latestCandidate: {
    candidateId: STORY_CANDIDATE_ID,
    content: {
      logline: '姐妹在雨夜车站错身，却都以为对方已经离世。',
      openQuestions: ['最终由谁先认出对方？'],
      rationale: '这段 rationale 不应该显示',
      storyCore: {
        centralConflict: {
          dilemma: '追查妹妹会让她错过自己唯一的离城列车。',
          opposition: '暴雨、封站倒计时和彼此错认共同阻碍相认。',
        },
        dramaticQuestion: '姐妹能否在封站前认出彼此？',
        emotionalPromise: {
          audienceExperience: '在倒计时悬念中体验克制的亲情修复。',
          endingDirection: '以姐妹彼此认出、愿意重新开始收束。',
        },
        premise: '一对失散姐妹在暴雨封站前循着旧物寻找彼此，却数次擦肩而过。',
        protagonistDrive: {
          externalGoal: '在封站前找到失联的妹妹。',
          innerNeed: '放下对当年离别的自责，主动说出真相。',
          role: '带着旧车票回乡的姐姐。',
        },
        stakes: {
          personal: '她会再次独自离开，并确认自己永远失去了妹妹。',
          relational: '错失解释误会与重新相认的最后机会。',
          wider: '末班车停运后，两人会被暴雨隔在不同城市。',
        },
        storyEngine: {
          escalationPattern: '每一条站内线索都缩小范围，也让末班车时间更近。',
          recurringMechanism: '姐妹根据旧物和广播留言追索对方，却因信息差不断错身。',
        },
        thematicArgument: {
          counterPosition: '错过太久的关系已经没有重来的资格。',
          position: '承认错过并主动靠近，仍可能让关系重新开始。',
          transformation: '姐姐从等待妹妹先原谅，转为先承担自己的离开。',
        },
      },
      themeDirection: '错过与和解',
      title: '雨夜站台',
    },
    createdAt: NOW,
    runId: '9858a31a-78c7-4730-bc9e-e8aa341f0262',
    status: 'pending',
  },
  messages: [],
  reviewReadiness: { state: 'actionable' },
};

const worldState: WorldStateSnapshot = {
  assertions: [],
  baseline: {
    canonScopeId: CANON_SCOPE_ID,
    createdAt: NOW,
    factChangeSetId: null,
    mainBranchId: MAIN_BRANCH_ID,
    mainRealityFrameId: MAIN_REALITY_FRAME_ID,
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: null,
    storyBaselineId: STORY_BASELINE_ID,
    storyDesignVersionId: STORY_DESIGN_VERSION_ID,
    version: 1,
  },
  conflicts: [],
  cursor: {
    branchId: MAIN_BRANCH_ID,
    canonScopeId: CANON_SCOPE_ID,
    projectId: project.projectId,
    realityFrameId: MAIN_REALITY_FRAME_ID,
    reviewScope: 'accepted',
    storyBaselineId: STORY_BASELINE_ID,
    worldOrdinal: 0,
  },
  entities: [
    {
      aliases: ['阿舟'],
      canonScopeId: CANON_SCOPE_ID,
      createdAt: NOW,
      createdBy: 'user',
      description: '寻找失落记忆的航海家。',
      displayName: '林舟',
      entityTypeId: 'nos.core.character',
      narrativeProfile: {
        appearance: {
          everydayStyle: '常穿褪色海员夹克和旧皮靴。',
          hairAndMakeup: '短发被海风吹乱，眼下保留疲惫感。',
          identityMarkers: ['父亲留下的银色指南针'],
          stablePhysicalTraits: ['左眉有一道旧伤'],
          states: [
            {
              continuityRequirements: ['夹克右袖始终保持撕裂'],
              description: '暴雨后全身湿透，右袖被铁钉划破。',
              forbiddenElements: ['伤口不能出现在左臂'],
              label: '风暴受伤',
              stateKey: 'storm_injured',
              trigger: '林舟在灯塔外墙攀爬时被铁钉划伤。',
            },
          ],
        },
        arcDirection: '从独自寻找真相转为接受同伴共同作证。',
        centralConflict: '越接近真相，越可能失去仅存的归属。',
        externalGoal: '查明父亲失踪和幽灵船之间的关系。',
        internalNeed: '承认自己无法独自承担所有责任。',
        personalityTraits: ['克制', '固执'],
        profileKind: 'character',
        secrets: ['他曾在事故当夜见过父亲'],
        speechStyle: '句子短，回避直说自己的恐惧。',
        storyFunction: '追查旧事故并迫使港口共同作证的主角。',
      },
      storyEntityId: CHARACTER_ID,
      storyEntityVersionId: '631357c8-3a45-435a-8752-f49897d44021',
      version: 1,
    },
  ],
  events: [],
  inverseRelations: [],
};

const storylineWorldState: WorldStateSnapshot = {
  ...worldState,
  assertions: [
    {
      assertionId: EXISTING_ASSERTION_ID,
      assertionKind: 'author_decision',
      branchId: MAIN_BRANCH_ID,
      canonScopeId: CANON_SCOPE_ID,
      confidence: 1,
      createdAt: NOW,
      createdBy: 'user',
      discourseRange: null,
      endedAtWorldOrdinal: null,
      evidence: [
        {
          evidenceId: '15621dcf-0d8b-4f4e-b42e-2b14a6c95522',
          kind: 'author_decision',
          note: '林舟随末班车抵达旧车站。',
        },
      ],
      object: { kind: 'entity', storyEntityId: LOCATION_ID },
      ontologyReleaseId: 'core:narrative:v1',
      predicateDefinitionId: 'nos.rel.located_at',
      predicateKind: 'relation',
      realityFrameId: MAIN_REALITY_FRAME_ID,
      reviewStatus: 'accepted',
      subject: { kind: 'entity', storyEntityId: CHARACTER_ID },
      supersedesAssertionId: null,
      worldRange: { endOrdinal: null, startOrdinal: 0 },
    },
  ],
  entities: [
    ...worldState.entities,
    {
      aliases: ['旧车站'],
      canonScopeId: CANON_SCOPE_ID,
      createdAt: NOW,
      createdBy: 'user',
      description: '暴雨中的海边末班车站。',
      displayName: '雨夜车站',
      entityTypeId: 'nos.core.location',
      narrativeProfile: null,
      storyEntityId: LOCATION_ID,
      storyEntityVersionId: 'a898ea08-a4b6-41cb-8496-fe2569697835',
      version: 1,
    },
  ],
  events: [
    {
      action: '末班车驶入暴雨中的旧站台。',
      branchId: MAIN_BRANCH_ID,
      causalPredecessorEventIds: [],
      canonScopeId: CANON_SCOPE_ID,
      createdAt: NOW,
      createdBy: 'user',
      discourseRange: null,
      eventType: 'movement',
      evidence: [
        {
          evidenceId: '47b8b511-0d25-45f8-8416-b7d08c244f21',
          kind: 'author_decision',
          note: '末班车到站是错身事件的因果起点。',
        },
      ],
      locationEntityId: LOCATION_ID,
      objective: '把主要人物带入同一空间。',
      outcome: '两人抵达旧车站。',
      participants: [{ role: 'actor', storyEntityId: CHARACTER_ID }],
      realityFrameId: MAIN_REALITY_FRAME_ID,
      reviewStatus: 'accepted',
      stateDeltas: [],
      storyEventId: EXISTING_EVENT_ID,
      storyEventVersionId: EXISTING_EVENT_VERSION_ID,
      title: '末班车进站',
      trigger: '列车进入末班运行时段。',
      turn: '暴雨遮住站台视线。',
      version: 1,
      worldRange: { endOrdinal: 1, startOrdinal: 0 },
    },
  ],
};

const storyKnowledgeSnapshot: StoryKnowledgeSnapshot = {
  events: [
    {
      causalPredecessorIds: [],
      createdRevisionId: STORY_DESIGN_VERSION_ID,
      discourseRange: null,
      eventId: EXISTING_EVENT_ID,
      eventRevisionId: EXISTING_EVENT_VERSION_ID,
      eventTypeKey: 'nos.event.movement',
      evidence: [
        {
          createdRevisionId: STORY_DESIGN_VERSION_ID,
          evidenceId: '47b8b511-0d25-45f8-8416-b7d08c244f21',
          kind: 'author_decision',
          note: '末班车到站是错身事件的因果起点。',
        },
      ],
      evidenceIds: ['47b8b511-0d25-45f8-8416-b7d08c244f21'],
      locationNodeId: LOCATION_ID,
      participants: [{ nodeId: CHARACTER_ID, ordinal: 0, roleKey: 'nos.role.event.actor' }],
      summary: '末班车驶入暴雨中的旧站台。',
      title: '末班车进站',
      version: 1,
      worldRange: { endOrdinal: 1, startOrdinal: 0 },
    },
  ],
  facts: [
    {
      assertedRevisionId: STORY_DESIGN_VERSION_ID,
      assertionKind: 'author_decision',
      confidence: 1,
      discourseRange: null,
      effectiveEndOrdinal: null,
      evidence: [
        {
          createdRevisionId: STORY_DESIGN_VERSION_ID,
          evidenceId: '15621dcf-0d8b-4f4e-b42e-2b14a6c95522',
          kind: 'author_decision',
          note: '确认主角在开篇的明确目标。',
        },
      ],
      evidenceIds: ['15621dcf-0d8b-4f4e-b42e-2b14a6c95522'],
      factId: EXISTING_ASSERTION_ID,
      predicateKey: 'nos.predicate.character.goal',
      reviewStatus: 'accepted',
      subjectNodeId: CHARACTER_ID,
      value: { kind: 'string', value: '查明父亲失踪的真相' },
      worldRange: { endOrdinal: null, startOrdinal: 0 },
    },
  ],
  nodes: [
    {
      createdRevisionId: STORY_DESIGN_VERSION_ID,
      description: '寻找失落记忆的航海家。',
      displayName: '林舟',
      nodeId: CHARACTER_ID,
      nodeRevisionId: '631357c8-3a45-435a-8752-f49897d44021',
      nodeTypeKey: 'nos.core.character',
      version: 1,
    },
    {
      createdRevisionId: STORY_DESIGN_VERSION_ID,
      description: '林舟失踪多年的父亲。',
      displayName: '父亲',
      nodeId: SECOND_CHARACTER_ID,
      nodeRevisionId: '2d88d667-8169-4d83-aa24-fec6f5e985ce',
      nodeTypeKey: 'nos.core.character',
      version: 1,
    },
    {
      createdRevisionId: STORY_DESIGN_VERSION_ID,
      description: '暴雨中的海边末班车站。',
      displayName: '雨夜车站',
      nodeId: LOCATION_ID,
      nodeRevisionId: 'a898ea08-a4b6-41cb-8496-fe2569697835',
      nodeTypeKey: 'nos.core.location',
      version: 1,
    },
  ],
  relationships: [
    {
      createdRevisionId: STORY_DESIGN_VERSION_ID,
      description: '失踪让父子关系长期冻结。',
      displayName: '父子关系',
      participants: [
        { nodeId: SECOND_CHARACTER_ID, ordinal: 0, roleKey: 'nos.role.kinship.parent' },
        { nodeId: CHARACTER_ID, ordinal: 1, roleKey: 'nos.role.kinship.child' },
      ],
      relationshipId: '61dda6a4-0503-470f-a7c5-f6bf9b702291',
      relationshipNodeRevisionId: 'e219c848-d5a0-42d8-85a0-6fe77bde9379',
      relationshipTypeKey: 'nos.relationship.kinship.parent_child',
      version: 1,
    },
  ],
  revision: {
    branchId: MAIN_BRANCH_ID,
    createdAt: NOW,
    ontologyPackageId: 'nos.story-knowledge.core@1',
    parentRevisionId: STORY_BASELINE_ID,
    projectId: project.projectId,
    revisionId: STORY_DESIGN_VERSION_ID,
    sequence: 2,
    status: 'draft',
  },
  worldOrdinal: 2_147_483_647,
};

const characterDesignSnapshot: NonNullable<StoryKnowledgeSnapshot['characterDesign']> = {
  characterBindings: [
    { characterKey: 'son', storyEntityId: CHARACTER_ID },
    { characterKey: 'father', storyEntityId: SECOND_CHARACTER_ID },
  ],
  committedAt: NOW,
  content: {
    characters: [
      {
        aliases: [],
        appearance: {
          everydayStyle: '被雨浸透的旧风衣。',
          hairAndMakeup: '湿发贴额，面容疲惫。',
          identityMarkers: ['旧指南针'],
          stablePhysicalTraits: ['右眉骨旧伤'],
        },
        arcDirection: '从追求唯一答案走向接受父亲的复杂选择。',
        blindSpot: '把父亲的沉默全部理解成抛弃。',
        bottomLine: '不用无辜者换取真相。',
        centralConflict: '找到真相也可能失去维持多年的恨意。',
        characterKey: 'son',
        description: '寻找失落记忆的航海家。',
        desire: '为父亲的失踪找到确定答案。',
        episodeStates: [
          {
            action: '留在站台核对旧车票。',
            consequence: '无法再相信父亲是主动离开。',
            episodeNumber: 1,
            knownFacts: ['车票日期与官方记录不符。'],
            mistakenBeliefs: ['父亲从未试图回来。'],
            relationshipPosition: '从定罪转为强制对质。',
            resistance: '拒绝听站务员解释。',
            resources: ['旧车票', '站务档案'],
            trigger: '父亲留下的车票出现。',
          },
        ],
        externalGoal: '在末班车前找到父亲。',
        fear: '害怕父亲确实主动抛弃自己。',
        internalNeed: '学会用事实更新对亲密关系的判断。',
        limitations: ['只有一小时', '记忆不完整'],
        name: '林舟',
        personalityTraits: ['克制', '执拗'],
        prohibitedBehaviors: ['不能在无证据时突然原谅'],
        resources: ['航海经验', '旧站档案'],
        role: 'protagonist',
        secrets: ['曾收到父亲没有寄出的信。'],
        speechStyle: '短句，先问时间和证据。',
        storyFunction: '主动追查父亲失踪真相。',
      },
    ],
    relationships: [
      {
        changes: [
          {
            after: '开始对质',
            before: '彼此回避',
            cause: '父亲留下的车票出现',
            episodeNumber: 1,
          },
        ],
        coreTension: '儿子要答案，父亲要阻止他重蹈自己的选择。',
        finalState: '确认彼此选择后重新对话。',
        fromCharacterKey: 'father',
        fromWants: '保护儿子不再追查。',
        label: '冻结的父子关系',
        relationshipKey: 'father-son',
        startState: '彼此回避',
        toCharacterKey: 'son',
        toWants: '逼父亲说出全部真相。',
        type: 'parent_child',
        withheldTruth: ['父亲曾试图回来。'],
      },
    ],
    summary: '父子围绕失踪真相形成深层对抗。',
  },
  version: 1,
};

const characterVisualDocument: CharacterVisualCreativeDocument = {
  createdAt: NOW,
  current: {
    authorType: 'agent',
    changeSet: { kind: 'replace' },
    changeSummary: '为人物建立稳定视觉身份与首批图片提示词。',
    content: {
      characters: [
        {
          characterId: 'b1723185-2d2d-4bf4-8d72-75585f6a7970',
          characterKey: 'son',
          identity: {
            ageAppearance: '二十八岁左右',
            bodyProportions: '清瘦挺拔，肩线略窄',
            complexion: '东亚自然肤色，眼下有疲惫感',
            facialStructure: '窄长脸，眉骨清晰，下颌克制',
            identityMarkers: ['旧指南针', '右眉骨旧伤'],
            immutableConstraints: ['右眉骨旧伤位置不可变化'],
            stableHair: '黑色短发，额前略乱',
          },
          look: {
            accessories: ['旧指南针'],
            condition: '雨夜后衣料微湿',
            hair: '短发被雨打湿后自然贴额',
            label: '雨夜寻人装造',
            lookId: '7dbb57db-9b4a-4491-b9b0-71e00996295c',
            makeup: '自然妆感，保留眼下疲惫',
            wardrobe: ['深灰旧风衣', '暗色衬衫', '旧皮靴'],
          },
          name: '林舟',
          prompts: [
            {
              assetKind: 'turnaround',
              baseNegativePrompt: '不要改变右眉骨旧伤，不要夸张姿势，不要文字水印。',
              basePositivePrompt:
                '二维动漫人物设定，林舟，正面全身，清瘦挺拔，深灰旧风衣，右眉骨旧伤。',
              editNote: null,
              editScope: 'one_image',
              effectiveNegativePrompt: '不要改变右眉骨旧伤，不要夸张姿势，不要文字水印。',
              effectivePositivePrompt:
                '二维动漫人物设定，林舟，正面全身，清瘦挺拔，深灰旧风衣，右眉骨旧伤。',
              negativeCompilationId: 'c820155c-55b4-4d0c-860a-3d82d2c1b74c',
              negativeTemplateVersionId: 'd00bcdd8-a0de-4fe3-9276-a161af00a82b',
              positiveCompilationId: '7e19f3d4-67ef-42d1-b9da-f5f5388163f6',
              positiveTemplateVersionId: 'fb0ac6bb-b9c4-490b-bd69-fe3137b28e5d',
              promptId: '9bdd1100-a2d6-4c1f-99da-ac75a115af26',
              revision: 1,
              status: 'confirmed',
              view: 'front_full_body',
            },
          ],
          sourceFingerprint: 'a'.repeat(64),
        },
      ],
      projectProfile: {
        motionStyle: '克制写实，动作幅度自然',
        paletteMood: '冷蓝灰夜景配少量暖黄灯光',
        realismLevel: '偏写实',
        renderTechnique: '赛璐璐分层上色',
        storyWorld: {
          city: '雾港市',
          climate: '潮湿多雨',
          country: '中国',
          culturalNotes: ['当代中国城市日常', '旧地铁站公共空间'],
          era: '当代',
          locality: '旧车站片区',
          mode: 'fictional',
          region: '东部沿海',
          seasons: ['初秋'],
        },
        styleFamily: '都市悬疑动漫',
        visualMedium: 'two_d_animation',
      },
      summary: '先建立稳定人物身份、基础装造和后续出图所需提示词。',
    },
    createdAt: NOW,
    dependencies: [],
    documentId: '5e634d0d-0e9c-4197-a936-6f7425caea2a',
    modelId: 'mimo-v2.5-pro',
    parentVersionId: null,
    providerId: 'xiaomi',
    skillName: 'character-visual-development',
    skillVersion: '1',
    versionId: 'be8daf90-2a49-4fc7-9fa7-62a719c8d850',
    versionNumber: 1,
  },
  documentId: '5e634d0d-0e9c-4197-a936-6f7425caea2a',
  documentKey: 'main',
  documentType: 'character_visual',
  projectId: project.projectId,
  updatedAt: NOW,
};

function versionedCharacterContext(): SeriesCreativeDocumentContext {
  const commonVersion = {
    authorType: 'agent' as const,
    changeSet: { kind: 'replace' },
    changeSummary: '建立核心人物与关系。',
    createdAt: NOW,
    dependencies: [],
    modelId: 'mimo-v2.5-pro',
    parentVersionId: null,
    providerId: 'xiaomi',
    skillName: 'original-series-development',
    skillVersion: '1',
  };
  return {
    characterRelationships: {
      createdAt: NOW,
      current: {
        ...commonVersion,
        content: { relationships: characterDesignSnapshot.content.relationships },
        documentId: '11339917-61c7-449c-8917-5767baadf449',
        versionId: '33fbdb83-2fa2-40b7-aef8-a0cfbb9d5ce9',
        versionNumber: 3,
      },
      documentId: '11339917-61c7-449c-8917-5767baadf449',
      documentKey: 'main',
      documentType: 'character_relationships',
      projectId: project.projectId,
      updatedAt: NOW,
    },
    characters: {
      createdAt: NOW,
      current: {
        ...commonVersion,
        content: {
          characters: characterDesignSnapshot.content.characters,
          summary: characterDesignSnapshot.content.summary,
        },
        documentId: '94d2013e-0580-4d69-94bd-2786f8e89189',
        versionId: '898333a9-a15c-474f-a784-92a0a984d2db',
        versionNumber: 2,
      },
      documentId: '94d2013e-0580-4d69-94bd-2786f8e89189',
      documentKey: 'main',
      documentType: 'character_design',
      projectId: project.projectId,
      updatedAt: NOW,
    },
    project: seriesContextProject,
    screenplayQuality: emptyScreenplayQuality(3),
    screenplayVersions: [],
    screenplays: [],
    story: null,
    storylines: [],
  };
}

function emptyScreenplayQuality(
  targetEpisodes: number,
): SeriesCreativeDocumentContext['screenplayQuality'] {
  return {
    coverage: { completedEpisodes: 0, targetEpisodes },
    episodeReports: [],
    findingCounts: { P0: 0, P1: 0, P2: 0 },
    findings: [],
    ledgers: [],
    status: 'empty',
  };
}

function versionedScreenplayContext(): SeriesCreativeDocumentContext {
  const base = versionedCharacterContext();
  const storyCore = storyCandidateWorkspace.latestCandidate?.content.storyCore;
  const candidate = storyCandidateWorkspace.latestCandidate?.content;
  if (storyCore === undefined || candidate === undefined) {
    throw new Error('Expected a complete story fixture.');
  }
  const story: StoryCreativeDocument = {
    createdAt: NOW,
    current: {
      authorType: 'agent',
      changeSet: { kind: 'replace' },
      changeSummary: '建立完整故事。',
      content: {
        completeStory: completeStoryDocument,
        logline: candidate.logline,
        storyCore,
        themeDirection: candidate.themeDirection,
        title: '午夜回响',
        world: {
          governingRules: ['人物只能通过停运后的广播留下最后一段话。'],
          timeAndPlace: '当代南方小城，一座即将封闭的老火车站。',
          worldPremise: '旧车站的末班广播让未完成的告别重新出现。',
        },
      },
      createdAt: NOW,
      dependencies: [],
      documentId: candidateStableId(50_001),
      modelId: 'mimo-v2.5-pro',
      parentVersionId: null,
      providerId: 'xiaomi',
      skillName: 'original-series-development',
      skillVersion: '1',
      versionId: candidateStableId(50_002),
      versionNumber: 1,
    },
    documentId: candidateStableId(50_001),
    documentKey: 'main',
    documentType: 'story_design',
    projectId: project.projectId,
    updatedAt: NOW,
  };
  const screenplay: EpisodeScreenplayCreativeDocument = {
    createdAt: NOW,
    current: {
      authorType: 'agent',
      changeSet: { episodeNumber: 1, kind: 'replace' },
      changeSummary: '加强广播室对质与不可逆选择。',
      content: {
        audiencePromise: '停运后的广播里突然响起妹妹失踪前的声音。',
        entryState: '林夏仍把失踪归咎于弟弟。',
        episodeNumber: 1,
        episodeObjective: '林夏必须确认广播里的声音来自何处。',
        exitState: '林夏确认弟弟一直替父亲隐瞒真相。',
        nextQuestion: '她是否愿意听完父亲最后的留言？',
        scenes: [
          {
            elements: [
              {
                kind: 'action',
                text: '林夏拔掉广播电源，扬声器里的雨声却没有停。弟弟把最后一张车票推到她面前。',
              },
              {
                characterKey: 'son',
                deliveryIntent: '正视对方，不再回避',
                emotionalIntent: '愧疚中带着决断',
                kind: 'dialogue',
                presentation: 'on_screen',
                targetDurationMilliseconds: 2_800,
                text: '这一次，我不再替你决定。',
              },
              {
                audibility: 'audible',
                characterKeys: ['son'],
                duration: 'medium',
                kind: 'performance',
                note: '他松开压住车票的手，后退半步。',
                performanceKind: 'reaction',
              },
            ],
            entryText: '姐弟都以为对方仍会继续隐瞒。',
            exitText: '弟弟交出车票，也交回选择权。',
            heading: '内景 · 旧车站广播室 · 深夜',
            interiorExterior: 'interior',
            location: '旧车站广播室',
            objective: '逼对方说出广播与失踪的关系。',
            obstacle: '两人都害怕最后的留言坐实父亲已经放弃归来。',
            outcome: '弟弟交出最后一张车票。',
            productionNotes: '保持车票状态与上一场一致。',
            sceneKey: 'broadcast_confrontation',
            storylineEventKeys: ['follow_broadcast', 'return_choice'],
            summary: '姐弟在广播室争夺真相的解释权。',
            timeOfDay: '深夜',
            turn: '弟弟主动承认自己一直保存最后一张车票。',
          },
        ],
        seasonNumber: 1,
        status: 'formal',
        targetDurationSeconds: 90,
        title: completeStoryDocument.episodes[0]?.title ?? '第一集',
      },
      createdAt: NOW,
      dependencies: [],
      documentId: candidateStableId(50_003),
      modelId: 'mimo-v2.5-pro',
      parentVersionId: candidateStableId(50_004),
      providerId: 'xiaomi',
      skillName: 'screenplay-writing',
      skillVersion: '1',
      versionId: candidateStableId(50_005),
      versionNumber: 2,
    },
    documentId: candidateStableId(50_003),
    documentKey: 'episode:0001',
    documentType: 'episode_screenplay',
    projectId: project.projectId,
    updatedAt: NOW,
  };
  return {
    ...base,
    screenplayQuality: {
      coverage: { completedEpisodes: 1, targetEpisodes: 3 },
      episodeReports: [
        {
          episodeNumber: 1,
          durationAssessment: assessScreenplayDuration(screenplay.current.content, 90),
          findingCounts: { P0: 1, P1: 0, P2: 0 },
          status: 'blocked',
          targetDurationSeconds: 90,
        },
      ],
      findingCounts: { P0: 1, P1: 1, P2: 0 },
      findings: [
        {
          code: 'SCREENPLAY_DEPENDENCY_STALE',
          episodeNumber: 1,
          evidence: '剧本依赖的故事版本已经更新。',
          message: '第 1 集剧本可能与最新故事版本不一致。',
          recommendation: '重新读取正式故事并审查受影响场景。',
          sceneKey: null,
          severity: 'P0',
        },
        {
          code: 'SCREENPLAY_COVERAGE_INCOMPLETE',
          episodeNumber: null,
          evidence: '已经完成 1 集，项目目标为 3 集。',
          message: '全剧文学剧本尚未完成。',
          recommendation: '完成剩余分集。',
          sceneKey: null,
          severity: 'P1',
        },
      ],
      ledgers: [
        {
          after: '弟弟交出最后一张车票。',
          before: '弟弟隐瞒车票。',
          episodeNumber: 1,
          evidence: '广播室对质。',
          kind: 'prop',
          sceneKey: 'broadcast_confrontation',
        },
        {
          after: '林夏知道父亲留下了最后留言。',
          before: null,
          episodeNumber: 1,
          evidence: '广播再次响起。',
          kind: 'information',
          sceneKey: 'broadcast_confrontation',
        },
      ],
      status: 'blocked',
    },
    screenplayVersions: [
      {
        changeSummary: '加强广播室对质与不可逆选择。',
        createdAt: NOW,
        documentId: screenplay.documentId,
        episodeNumber: 1,
        parentVersionId: candidateStableId(50_004),
        versionId: candidateStableId(50_005),
        versionNumber: 2,
      },
      {
        changeSummary: '建立第一集文学剧本。',
        createdAt: NOW,
        documentId: screenplay.documentId,
        episodeNumber: 1,
        parentVersionId: null,
        versionId: candidateStableId(50_004),
        versionNumber: 1,
      },
    ],
    screenplays: [screenplay],
    story,
  };
}

const scriptWorldState: WorldStateSnapshot = {
  ...worldState,
  entities: [
    ...worldState.entities,
    {
      aliases: [],
      canonScopeId: CANON_SCOPE_ID,
      createdAt: NOW,
      createdBy: 'user',
      description: '在旧车站守了三十年的站务员。',
      displayName: '沈叔',
      entityTypeId: 'nos.core.character',
      narrativeProfile: null,
      storyEntityId: SECOND_CHARACTER_ID,
      storyEntityVersionId: '2d88d667-8169-4d83-aa24-fec6f5e985ce',
      version: 1,
    },
  ],
};

const FORMAL_REALIZATION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30602';
const FORMAL_ACTION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30603';
const FORMAL_DIALOGUE_LINE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30604';
const FORMAL_SECOND_DIALOGUE_LINE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30605';
const FORMAL_PERFORMANCE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30606';
const FORMAL_INTERACTION_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30607';

const formalScriptVersion: StructuredScriptVersion = {
  actionBlocks: [
    {
      createdAt: NOW,
      createdBy: 'user',
      order: 0,
      referencedStoryEventIds: [],
      scriptActionBlockId: FORMAL_ACTION_ID,
      scriptBeatId: SCRIPT_BEAT_ID,
      text: '末班车驶入站台，雨水沿车窗向后飞去。',
      version: 1,
    },
  ],
  branchId: MAIN_BRANCH_ID,
  canonScopeId: CANON_SCOPE_ID,
  contentHash: 'e'.repeat(64),
  createdAt: NOW,
  createdBy: 'user',
  dialogueInteractions: [
    {
      anchorDialogueLineId: FORMAL_DIALOGUE_LINE_ID,
      createdAt: NOW,
      createdBy: 'user',
      dialogueInteractionId: FORMAL_INTERACTION_ID,
      entrantDialogueLineId: FORMAL_SECOND_DIALOGUE_LINE_ID,
      interactionIntent: 'interruption',
      overlapIntent: { kind: 'qualitative', value: 'brief' },
      reason: '沈叔不想让她继续喊出那个名字。',
      timingRelation: 'overlap',
      version: 1,
    },
  ],
  dialogueLines: [
    {
      communicatedPropositionIds: [],
      continuationOfDialogueLineId: null,
      createdAt: NOW,
      createdBy: 'user',
      deliveryIntent: '隔着人潮，几乎不敢确认。',
      dialogueLineId: FORMAL_DIALOGUE_LINE_ID,
      emotionalIntent: '迟疑与期待',
      isVoiceOver: false,
      language: 'zh-CN',
      order: 1,
      referencedStoryEventIds: [],
      scriptBeatId: SCRIPT_BEAT_ID,
      speakerCharacterId: CHARACTER_ID,
      speechPresentationIntent: 'on_screen',
      targetDurationMilliseconds: 1_800,
      text: '姐，是你吗？',
      version: 1,
    },
    {
      communicatedPropositionIds: [],
      continuationOfDialogueLineId: null,
      createdAt: NOW,
      createdBy: 'user',
      deliveryIntent: '抢在她第二次喊之前。',
      dialogueLineId: FORMAL_SECOND_DIALOGUE_LINE_ID,
      emotionalIntent: '警惕',
      isVoiceOver: false,
      language: 'zh-CN',
      order: 2,
      referencedStoryEventIds: [],
      scriptBeatId: SCRIPT_BEAT_ID,
      speakerCharacterId: SECOND_CHARACTER_ID,
      speechPresentationIntent: 'on_screen',
      targetDurationMilliseconds: 900,
      text: '别喊。',
      version: 1,
    },
  ],
  language: 'zh-CN',
  narrativeRealizationId: FORMAL_REALIZATION_ID,
  performanceBeats: [
    {
      actionBlockId: FORMAL_ACTION_ID,
      audibility: 'inaudible',
      characterIds: [CHARACTER_ID],
      createdAt: NOW,
      createdBy: 'user',
      durationIntent: { kind: 'qualitative', value: 'short' },
      kind: 'pause',
      note: '她盯着车门关闭，没有立刻追上去。',
      order: 3,
      scriptBeatId: SCRIPT_BEAT_ID,
      scriptPerformanceBeatId: FORMAL_PERFORMANCE_ID,
      version: 1,
    },
  ],
  plotPlanVersionId: 'f07c3c61-169d-4e6d-80db-55a7bff30608',
  projectId: project.projectId,
  realityFrameId: MAIN_REALITY_FRAME_ID,
  reason: '采用第一集雨夜车站剧本。',
  reviewStatus: 'draft',
  scenes: [
    {
      createdAt: NOW,
      createdBy: 'user',
      entryText: '雨声盖住远处广播。',
      exitText: '列车驶离，站台恢复安静。',
      heading: '外景·旧车站站台·夜',
      order: 0,
      productionNotes: '对白克制，雨声不要压住短句。',
      sceneContractId: SCENE_CONTRACT_ID,
      scriptSceneId: SCRIPT_SCENE_ID,
      summary: '林舟在人潮里认出姐姐，却被沈叔打断。',
      version: 1,
    },
  ],
  scriptBeats: [
    {
      beatContractId: 'f07c3c61-169d-4e6d-80db-55a7bff30609',
      createdAt: NOW,
      createdBy: 'user',
      order: 0,
      realizationSummary: '错身之后，林舟第一次喊出姐姐。',
      scriptBeatId: SCRIPT_BEAT_ID,
      scriptSceneId: SCRIPT_SCENE_ID,
      version: 1,
    },
  ],
  scriptChangeSet: {
    actor: 'user',
    createdAt: NOW,
    fromStructuredScriptVersionId: null,
    reason: '采用第一集雨夜车站剧本。',
    scriptChangeSetId: 'f07c3c61-169d-4e6d-80db-55a7bff30610',
    toStructuredScriptVersionId: FORMAL_SCRIPT_VERSION_ID,
  },
  storyBaseline: worldState.baseline,
  structuredScriptVersionId: FORMAL_SCRIPT_VERSION_ID,
  title: '雨夜重逢',
  version: 1,
};

const formalScriptCollection: StructuredScriptCollection = {
  items: [formalScriptVersion],
  projectId: project.projectId,
  state: 'ready',
};

const SECOND_STORYBOARD_SCRIPT_SCENE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30611';
const FIRST_FORMAL_SCRIPT_SCENE = firstItem(formalScriptVersion.scenes);
const storyboardScriptCollectionWithTwoScenes: StructuredScriptCollection = {
  ...formalScriptCollection,
  items: [
    {
      ...formalScriptVersion,
      scenes: [
        ...formalScriptVersion.scenes,
        {
          ...FIRST_FORMAL_SCRIPT_SCENE,
          heading: '内景·旧车站候车室·夜',
          order: 1,
          scriptSceneId: SECOND_STORYBOARD_SCRIPT_SCENE_ID,
          summary: '林舟在候车室里发现姐姐留下的湿伞。',
        },
      ],
    },
  ],
};

function firstItem<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error('Expected test fixture item.');
  return item;
}

const formalScreenplayWorkspace: ScreenplayAgentWorkspace = {
  ...emptyScreenplayWorkspace,
  episodes: [
    {
      episodeContractId: EPISODE_CONTRACT_ID,
      episodeNumber: 1,
      narrativeRealizationId: FORMAL_REALIZATION_ID,
      sceneContractIds: [SCENE_CONTRACT_ID],
      seasonNumber: 1,
      state: 'draft',
      structuredScriptVersionId: FORMAL_SCRIPT_VERSION_ID,
      title: '雨夜重逢',
    },
  ],
};

const visualBibleWorkspace: VisualBibleWorkspace = {
  currentReleaseId: null,
  currentVersionId: '40000000-0000-4000-8000-000000000001',
  projectId: project.projectId,
  referenceArtifacts: [],
  releases: [],
  scenes: [
    {
      heading: '外景·旧灯塔外墙·暴雨夜',
      order: 0,
      scriptSceneId: '40000000-0000-4000-8000-000000000002',
      version: 1,
    },
  ],
  state: 'ready',
  subjects: [
    {
      displayName: '林舟',
      storyEntityId: CHARACTER_ID,
      storyEntityVersionId: '631357c8-3a45-435a-8752-f49897d44021',
      subjectKind: 'character',
    },
  ],
  upstream: {
    deliveryBriefReleaseId: '40000000-0000-4000-8000-000000000003',
    scriptReleaseId: '40000000-0000-4000-8000-000000000004',
    visualClassificationVersionId: '40000000-0000-4000-8000-000000000005',
  },
  versions: [
    {
      changeSet: {
        changeItems: [],
        createdAt: NOW,
        fromVisualBibleVersionId: null,
        reason: '确认人物基础造型。',
        toVisualBibleVersionId: '40000000-0000-4000-8000-000000000001',
        visualBibleChangeSetId: '40000000-0000-4000-8000-000000000006',
      },
      contentHash: 'a'.repeat(64),
      continuityGroups: [
        {
          allowDocumentedOverride: false,
          baselineVisualLookId: '40000000-0000-4000-8000-000000000007',
          baselineVisualLookVersionId: '40000000-0000-4000-8000-000000000008',
          changeReason: '灯塔段落保持基础服装和湿润状态。',
          contentHash: 'b'.repeat(64),
          continuityGroupId: '40000000-0000-4000-8000-000000000009',
          continuityGroupVersionId: '40000000-0000-4000-8000-000000000010',
          createdAt: NOW,
          createdBy: 'user',
          dimensions: ['hair', 'wardrobe'],
          label: '灯塔夜连续性',
          sceneRefs: [{ scriptSceneId: '40000000-0000-4000-8000-000000000002', version: 1 }],
          storyEntityId: CHARACTER_ID,
          subjectKind: 'character',
          version: 1,
          worldRange: { endOrdinal: 20, startOrdinal: 0 },
        },
      ],
      createdAt: NOW,
      createdBy: 'user',
      deliveryBriefReleaseId: '40000000-0000-4000-8000-000000000003',
      impactAssessment: {
        createdAt: NOW,
        impactAssessmentId: '40000000-0000-4000-8000-000000000011',
        items: [
          {
            area: 'continuity',
            memberIds: ['40000000-0000-4000-8000-000000000009'],
            reason: '基础人物造型需要贯穿灯塔段落。',
            requiresReview: false,
            severity: 'advisory',
          },
        ],
        ruleVersion: 'nos.visual-bible.impact:v1',
        visualBibleChangeSetId: '40000000-0000-4000-8000-000000000006',
      },
      lookBindings: [
        {
          contentHash: 'c'.repeat(64),
          continuityGroupId: '40000000-0000-4000-8000-000000000009',
          continuityGroupVersionId: '40000000-0000-4000-8000-000000000010',
          createdAt: NOW,
          createdBy: 'user',
          lookBindingId: '40000000-0000-4000-8000-000000000012',
          lookBindingVersionId: '40000000-0000-4000-8000-000000000013',
          narrativeStateRef: {
            branchId: MAIN_BRANCH_ID,
            canonScopeId: CANON_SCOPE_ID,
            realityFrameId: MAIN_REALITY_FRAME_ID,
            storyBaselineId: STORY_BASELINE_ID,
          },
          overrideReason: null,
          sceneRef: { scriptSceneId: '40000000-0000-4000-8000-000000000002', version: 1 },
          storyEntityId: CHARACTER_ID,
          subjectKind: 'character',
          version: 1,
          visualLookId: '40000000-0000-4000-8000-000000000007',
          visualLookVersionId: '40000000-0000-4000-8000-000000000008',
          worldRange: { endOrdinal: 20, startOrdinal: 0 },
        },
      ],
      looks: [
        {
          accessories: ['银色胸针'],
          colorPalette: [{ hex: '#243447', name: '深海蓝', usage: '外套主色' }],
          contentHash: 'd'.repeat(64),
          createdAt: NOW,
          createdBy: 'user',
          designIntent: '克制、可靠并保留长期海上生活的磨损痕迹。',
          hair: '短发，被海风吹乱。',
          kind: 'character',
          label: '林舟基础造型',
          makeup: '轻微疲惫感，雨水冲淡面部颜色。',
          materialNotes: ['旧羊毛', '磨损皮革'],
          negativeConstraints: ['禁止现代品牌标识'],
          referenceArtifacts: [],
          silhouette: '窄肩长外套形成克制的纵向轮廓。',
          storyEntityId: CHARACTER_ID,
          version: 1,
          visualLookId: '40000000-0000-4000-8000-000000000007',
          visualLookVersionId: '40000000-0000-4000-8000-000000000008',
          wardrobe: ['深蓝长外套', '磨损皮靴'],
        },
      ],
      projectId: project.projectId,
      reason: '建立人物和灯塔段落的制作造型。',
      scriptReleaseId: '40000000-0000-4000-8000-000000000004',
      styleBible: {
        compositionPrinciples: ['人物与负空间保持张力。'],
        contentHash: 'e'.repeat(64),
        createdAt: NOW,
        createdBy: 'user',
        lightingPrinciples: ['低照度侧光。'],
        lineAndShapePrinciples: ['纵向线条强调压迫感。'],
        materialPrinciples: ['保留潮湿表面反光。'],
        negativeConstraints: ['禁止高饱和糖果色。'],
        palette: [{ hex: '#243447', name: '深海蓝', usage: '主色' }],
        version: 1,
        visualStyleBibleId: '40000000-0000-4000-8000-000000000014',
        visualStyleBibleVersionId: '40000000-0000-4000-8000-000000000015',
      },
      version: 1,
      visualBibleId: '40000000-0000-4000-8000-000000000016',
      visualBibleVersionId: '40000000-0000-4000-8000-000000000001',
      visualClassificationVersionId: '40000000-0000-4000-8000-000000000005',
    },
  ],
};

const STORYBOARD_SHOT_PLAN_VERSION_ID = '50000000-0000-4000-8000-000000000001';
const STORYBOARD_SEQUENCE_ITEM_ID = '50000000-0000-4000-8000-000000000002';
const STORYBOARD_PANEL_VERSION_ID = '50000000-0000-4000-8000-000000000003';
const STORYBOARD_TIMING_PLAN_VERSION_ID = '50000000-0000-4000-8000-000000000004';
const STORYBOARD_CONTINUITY_REPORT_ID = '50000000-0000-4000-8000-000000000005';
const STORYBOARD_ANIMATIC_ID = '50000000-0000-4000-8000-000000000006';
const STORYBOARD_RELEASE_ID = '50000000-0000-4000-8000-000000000007';

const formalStoryboardWorkspace = {
  checkpoints: [],
  currentDraft: null,
  currentTimingPlan: {
    frameRate: { denominator: 1, numerator: 24 },
    items: [
      {
        durationFrames: 72,
        panelVersionIds: [STORYBOARD_PANEL_VERSION_ID],
        recordEndFrameExclusive: 72,
        recordStartFrame: 0,
        sequenceItemId: STORYBOARD_SEQUENCE_ITEM_ID,
        shotPlanVersionId: STORYBOARD_SHOT_PLAN_VERSION_ID,
        transitionInFrames: 0,
        transitionOutFrames: 0,
      },
    ],
    timingPlanVersionId: STORYBOARD_TIMING_PLAN_VERSION_ID,
    totalDurationFrames: 72,
  },
  draftSessions: [],
  issues: [],
  panelVersions: [
    {
      actionState: '顾鸣把潮湿的手册推到灯下。',
      artifact: {
        artifactId: '50000000-0000-4000-8000-000000000008',
        mediaType: 'image/png',
        sha256: 'f'.repeat(64),
        source: 'hand_drawn',
      },
      caption: '父亲的手册第一次进入画面',
      framing: {
        angleConceptId: 'nos.cinema.camera.angle.low_angle',
        cameraState: '低机位缓慢推进，手册占据前景。',
        compositionConceptIds: [],
        scaleConceptId: 'nos.cinema.camera.shot_scale.close_up',
      },
      kind: 'key_action',
      panelVersionId: STORYBOARD_PANEL_VERSION_ID,
      relativeFrame: 24,
    },
  ],
  projectId: project.projectId,
  scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  state: 'ready',
  timingPlanVersions: [],
} as unknown as StoryboardWorkspace;

const formalShotWorkspace = {
  currentSequence: {
    frameRate: { denominator: 1, numerator: 24 },
    items: [
      {
        ordinal: 0,
        productionCode: 'SH001',
        sequenceItemId: STORYBOARD_SEQUENCE_ITEM_ID,
        shotPlanVersionId: STORYBOARD_SHOT_PLAN_VERSION_ID,
        targetDurationFrames: 72,
        transitionIn: 'cut',
        transitionOut: 'cut',
      },
    ],
    totalDurationFrames: 72,
  },
  freshness: {
    assessedAt: NOW,
    issues: [],
    readiness: 'ready',
    ruleVersion: 'nos.shot-contract.validation:v1',
  },
  planVersions: [
    {
      camera: {
        angleConceptId: 'nos.cinema.camera.angle.low_angle',
        axisStrategy: 'preserve',
        cameraHeight: 'low',
        compositionConceptIds: [],
        depthOfFieldIntent: '手册清晰，人物保持轻微虚焦。',
        focusTarget: {
          targetId: '50000000-0000-4000-8000-000000000009',
          targetKind: 'story_entity',
        },
        lensIntent: '50mm，避免夸张透视。',
        movementConceptIds: ['nos.cinema.camera.movement.push_in'],
        scaleConceptId: 'nos.cinema.camera.shot_scale.close_up',
        screenDirection: 'left_to_right',
      },
      capabilityRequirement: {
        cancellation: 'preferred',
        controlCapabilities: ['character_reference', 'location_reference', 'start_frame'],
        heightPixels: 1080,
        maximumReferenceCount: 3,
        privacy: 'cloud_allowed',
        targetMedia: 'video',
        widthPixels: 1920,
      },
      continuityIntents: [
        {
          dimension: 'look',
          entryState: '右袖卷到手肘',
          exitState: '右袖卷到手肘',
          note: '顾鸣右袖保持湿透并卷到手肘。',
          transition: 'maintain',
        },
      ],
      editorial: {
        cutInMotivation: '手册进入灯光。',
        cutOutMotivation: '顾鸣抬眼。',
        rhythmRole: 'emphasis',
        transitionIn: 'cut',
        transitionOut: 'cut',
      },
      emotionalTarget: '克制地揭开第一层秘密，不急于解释幽灵船。',
      performanceActions: ['顾鸣先压住手册，再慢慢松开右手。'],
      purpose: '让手册成为父亲缺席的视觉证据',
      reviewState: 'approved',
      shotPlanVersionId: STORYBOARD_SHOT_PLAN_VERSION_ID,
      sound: {
        ambienceIntent: '雨声被灯塔厚墙压低。',
        soundIntents: ['纸页与木桌摩擦声'],
      },
    },
  ],
  projectId: project.projectId,
  sceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  sequenceVersions: [],
  state: 'ready',
  upstream: null,
} as unknown as ShotWorkspace;

const formalStoryboardReleaseWorkspace = {
  animaticTimelineVersions: [
    {
      animaticTimelineVersionId: STORYBOARD_ANIMATIC_ID,
      frameRate: { denominator: 1, numerator: 24 },
      panelClips: [{ panelVersionId: STORYBOARD_PANEL_VERSION_ID }],
      scratchCues: [{ kind: 'ambience', label: '雨声' }],
      totalDurationFrames: 72,
      version: 1,
    },
  ],
  continuityReports: [
    {
      continuityReportVersionId: STORYBOARD_CONTINUITY_REPORT_ID,
      items: [
        {
          continuityEdgeId: '50000000-0000-4000-8000-000000000010',
          dimension: 'look',
          fromValue: '右袖卷到手肘',
          message: '右袖在相邻镜头中从卷起变成放下。',
          outcome: 'warning',
          suggestion: '保持右袖卷到手肘，除非对白明确触发变化。',
          toValue: '右袖放下',
        },
      ],
      overallResult: 'warning',
    },
  ],
  currentAnimaticTimelineVersionId: STORYBOARD_ANIMATIC_ID,
  currentContinuityReportVersionId: STORYBOARD_CONTINUITY_REPORT_ID,
  currentReleaseId: STORYBOARD_RELEASE_ID,
  intentionalDeviations: [],
  issues: [],
  projectId: project.projectId,
  releases: [
    {
      changeSummary: '确认第一场手册镜头与人物右袖连续性。',
      compatibilityDeclaration: '可以交给图像和视频生成服务。',
      lifecycle: 'released',
      releaseSequence: 1,
      storyboardReleaseId: STORYBOARD_RELEASE_ID,
    },
  ],
  scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  state: 'released',
} as unknown as StoryboardReleaseWorkspace;

const formalMediaGenerationHandoff = {
  blockers: [],
  compilerVersion: 'nos.scene-media-handoff.compiler:v1',
  contentHash: 'a'.repeat(64),
  createdAt: NOW,
  createdBy: 'system',
  generationHandoffId: MEDIA_GENERATION_HANDOFF_ID,
  generationHandoffVersionId: MEDIA_GENERATION_HANDOFF_VERSION_ID,
  parentVersionId: null,
  projectId: project.projectId,
  readiness: 'ready',
  reason: '把第一场的关键画面和镜头视频准备好。',
  scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  units: [
    {
      capabilityRequirement: {
        cancellation: 'preferred',
        controlCapabilities: ['character_reference', 'location_reference'],
        heightPixels: 1080,
        maximumReferenceCount: 3,
        privacy: 'cloud_allowed',
        targetMedia: 'image',
        widthPixels: 1920,
      },
      durationFrames: null,
      frameRate: { denominator: 1, numerator: 24 },
      intent: {
        actionState: '顾鸣把潮湿的手册推到灯下。',
        cameraIntent: '低机位缓慢推进，手册占据前景。',
        caption: '父亲的手册第一次进入画面',
        emotionalTarget: '克制地揭开第一层秘密。',
        performanceActions: ['顾鸣先压住手册，再慢慢松开右手。'],
        purpose: '让手册成为父亲缺席的视觉证据。',
        soundIntents: ['雨声被灯塔厚墙压低。'],
      },
      kind: 'panel_image',
      panelVersionIds: [STORYBOARD_PANEL_VERSION_ID],
      referenceRequirement: {
        lockedReferenceIds: [],
        maximumReferenceCount: 3,
        requiredKinds: ['character_look', 'environment'],
      },
      sequenceItemId: STORYBOARD_SEQUENCE_ITEM_ID,
      shotPlanVersionId: STORYBOARD_SHOT_PLAN_VERSION_ID,
      unitId: '3066a234-b25e-4a94-aa85-d4a9ea20dbdd',
    },
  ],
  upstream: {
    continuityReportVersionId: STORYBOARD_CONTINUITY_REPORT_ID,
    deliveryClassificationVersionId: '87cc5d6a-98b1-4f55-81dc-055403ad97d4',
    shotPlanVersionIds: [STORYBOARD_SHOT_PLAN_VERSION_ID],
    shotSequenceVersionId: '6c80d742-ff21-46fd-a008-6c28e133ff7c',
    storyboardPanelVersionIds: [STORYBOARD_PANEL_VERSION_ID],
    timingPlanVersionId: STORYBOARD_TIMING_PLAN_VERSION_ID,
  },
  version: 1,
};

const formalMediaGenerationWorkspace = {
  currentHandoff: formalMediaGenerationHandoff,
  history: [formalMediaGenerationHandoff],
  issues: [],
  projectId: project.projectId,
  scriptSceneRef: { scriptSceneId: SCRIPT_SCENE_ID, version: 1 },
  state: 'ready',
} as unknown as SceneMediaGenerationWorkspace;

function scenePanelImageGenerationRunFixture(
  status: 'blocked' | 'completed' | 'running',
  issueCode = 'PROVIDER_NOT_CONFIGURED',
): ScenePanelImageGenerationRun {
  const completed = status === 'completed';
  const blocked = status === 'blocked';
  const issue = {
    code: issueCode,
    message: 'Internal image provider diagnostic.',
    retryable: true,
  };
  return {
    activeUnitId: completed ? null : (formalMediaGenerationHandoff.units[0]?.unitId ?? null),
    blocked: blocked ? issue : null,
    completedAt: completed ? NOW : null,
    createdAt: NOW,
    currentTimingPlanVersionId: STORYBOARD_TIMING_PLAN_VERSION_ID,
    failure: null,
    generationHandoffContentHash: formalMediaGenerationHandoff.contentHash,
    generationHandoffVersionId: formalMediaGenerationHandoff.generationHandoffVersionId,
    progress: { completed: completed ? 1 : 0, total: 1 },
    projectId: project.projectId,
    resumeCount: 0,
    runId: '60000000-0000-4000-8000-000000000001',
    scriptSceneId: SCRIPT_SCENE_ID,
    status,
    units: [
      {
        artifactId: completed ? '60000000-0000-4000-8000-000000000002' : null,
        boundPanelVersionId: completed ? '60000000-0000-4000-8000-000000000003' : null,
        boundTimingPlanVersionId: completed ? '60000000-0000-4000-8000-000000000004' : null,
        completedAt: completed ? NOW : null,
        executionRequestId: '60000000-0000-4000-8000-000000000005',
        failure: blocked ? issue : null,
        originalPanelVersionId: STORYBOARD_PANEL_VERSION_ID,
        promptHash: 'b'.repeat(64),
        status,
        unitId: formalMediaGenerationHandoff.units[0]?.unitId ?? '',
        updatedAt: NOW,
      },
    ],
    updatedAt: NOW,
    version: 1,
  };
}

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly reject: (error: Error) => Promise<void>;
  readonly resolve: (value: T) => Promise<void>;
} {
  let rejecter: ((error: Error) => void) | undefined;
  let resolver: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolver = resolve;
    rejecter = reject;
  });
  return {
    promise,
    reject: async (error) => {
      if (rejecter === undefined) throw new Error('Deferred promise was not initialized.');
      rejecter(error);
      await promise.catch(() => undefined);
    },
    resolve: async (value) => {
      if (resolver === undefined) throw new Error('Deferred promise was not initialized.');
      resolver(value);
      await promise;
    },
  };
}
