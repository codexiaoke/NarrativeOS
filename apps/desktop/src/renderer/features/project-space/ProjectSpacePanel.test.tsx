// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  CreativeBriefAgentWorkspace,
  NarrativeOverview,
  ProjectSummary,
  ScreenplayAgentWorkspace,
  StoryAgentWorkspace,
  StoryPlotStageAgentWorkspace,
  StoryStageAgentWorkspace,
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

const CANON_SCOPE_ID = '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f';
const STORY_BASELINE_ID = '5e513641-4cca-4e5b-baba-865908046714';
const STORY_DESIGN_VERSION_ID = '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d';
const MAIN_BRANCH_ID = '2bfd24c9-7ef8-4865-9a25-41959c614077';
const MAIN_REALITY_FRAME_ID = '087312ae-50cb-4a91-b9a4-cfa6f60e15a4';
const CHARACTER_ID = '735a49c2-fd8a-4648-b73d-5ce119086d95';
const STORY_CANDIDATE_ID = '610f7b9a-b1b4-4d0e-9af6-e4817c2374da';
const NOW = '2026-08-29T00:00:00.000Z';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ProjectSpacePanel', () => {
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
    expect(screen.getByText('当前项目还没有正式剧情规划。')).toBeTruthy();

    selectModule('故事');
    expect(await screen.findByRole('heading', { name: '总览' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '刷新当前内容' }));
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('status', { name: '正在载入项目内容' })).toBeTruthy();

    selectModule('剧本');
    expect(screen.getByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.getByText('当前项目还没有正式剧情规划。')).toBeTruthy();
    await act(async () => refresh.resolve(null));

    expect(screen.getByRole('heading', { name: '分集' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: '正在载入项目内容' })).toBeNull();
    expect(getPlotPlan).toHaveBeenCalledTimes(1);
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

  it('refreshes after AI completion only while follow mode is active', async () => {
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
    expect(getOverview).toHaveBeenCalledTimes(1);

    expect((screen.getByRole('button', { name: '跟随 AI' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: '取消固定' }));
    fireEvent.click(screen.getByRole('button', { name: '跟随 AI' }));
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(2));
    rerender(
      <ProjectSpacePanel
        bridge={runtime}
        contentRevision={2}
        onClose={() => {}}
        project={project}
      />,
    );
    await waitFor(() => expect(getOverview).toHaveBeenCalledTimes(3));
  });

  it('follows a structured AI focus and highlights the matching project object', async () => {
    const getOverview = vi.fn(async () => narrativeOverview);
    const getWorldState = vi.fn(async () => worldState);
    const runtime = projectSpaceBridge({ getOverview, getWorldState });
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
    expect(screen.getByText('AI 正在查看 人物顾鸣')).toBeTruthy();
    expect(screen.getByText('林舟').closest('article')?.dataset.aiFocused).toBe('true');
    expect(getWorldState).toHaveBeenCalledOnce();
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
    const getWorldState = vi.fn(async () => worldState);
    const runtime = projectSpaceBridge({ getOverview, getWorldState });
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
    expect(getWorldState).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '查看' }));
    expect(await screen.findByRole('heading', { name: '人物' })).toBeTruthy();
    await waitFor(() => expect(getWorldState).toHaveBeenCalledOnce());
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

  it('lets a user review every later story candidate without exposing model rationale', async () => {
    const rejectStoryStageAgentCandidate = vi.fn(async (input) =>
      input.stageId === 'world_building' ? emptyWorldBuildingWorkspace : emptyStorylineWorkspace,
    );
    const rejectStoryPlotStageAgentCandidate = vi.fn(async (input) =>
      input.stageId === 'plot_structure'
        ? emptyPlotStructureWorkspace
        : emptyScenePlanningWorkspace,
    );
    const rejectScreenplayAgentCandidate = vi.fn(async () => emptyScreenplayWorkspace);
    const runtime = projectSpaceBridge({
      getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
      getScreenplayAgentWorkspace: async () => screenplayCandidateWorkspace,
      getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
      getStoryPlotStageAgentWorkspace: async (_projectId, stageId) =>
        stageId === 'plot_structure' ? plotCandidateWorkspace : sceneCandidateWorkspace,
      getStoryStageAgentWorkspace: async (_projectId, stageId) =>
        stageId === 'world_building' ? worldCandidateWorkspace : storylineCandidateWorkspace,
      rejectScreenplayAgentCandidate,
      rejectStoryPlotStageAgentCandidate,
      rejectStoryStageAgentCandidate,
    });

    render(
      <ProjectSpacePanel
        bridge={runtime}
        focusRequest={focusRequest('production', 'pending', { label: '检查 AI 的创作结果' })}
        onClose={() => {}}
        project={project}
      />,
    );

    expect(await screen.findByRole('heading', { name: '人物、地点与世界规则' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '事件因果与人物推进' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '扩展作品分集' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '场景、节拍与对白意图' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '第 1 集 · 雨夜重逢' })).toBeTruthy();
    expect(screen.getByText('新增 1 项 · 修订 0 项 · 关系与事实 0 项')).toBeTruthy();
    expect(screen.getByText('1 场 · 1 句对白 · 1 段动作')).toBeTruthy();
    expect(screen.queryByText('不应向普通用户展示的推理过程')).toBeNull();

    fireEvent.click(reviewButton('人物、地点与世界规则', '放弃'));
    await waitFor(() => expect(rejectStoryStageAgentCandidate).toHaveBeenCalledTimes(1));
    expect(rejectStoryStageAgentCandidate).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: project.projectId, stageId: 'world_building' }),
    );

    fireEvent.click(reviewButton('事件因果与人物推进', '放弃'));
    await waitFor(() => expect(rejectStoryStageAgentCandidate).toHaveBeenCalledTimes(2));
    expect(rejectStoryStageAgentCandidate).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: project.projectId, stageId: 'storyline' }),
    );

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

  it('refreshes Pending while a later creative run is still working', async () => {
    vi.useFakeTimers();
    const getStoryStageAgentWorkspace = vi.fn(async (_projectId, stageId) =>
      stageId === 'world_building' ? runningWorldBuildingWorkspace : emptyStorylineWorkspace,
    );
    render(
      <ProjectSpacePanel
        bridge={projectSpaceBridge({
          getCreativeBriefAgentWorkspace: async () => emptyCreativeBriefWorkspace,
          getScreenplayAgentWorkspace: async () => emptyScreenplayWorkspace,
          getStoryAgentWorkspace: async () => emptyStoryCoreWorkspace,
          getStoryStageAgentWorkspace,
        })}
        focusRequest={focusRequest('production', 'pending', { label: '正在补全人物与世界' })}
        onClose={() => {}}
        project={project}
      />,
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());

    expect(screen.getByText('人物与世界子 Agent 正在创作')).toBeTruthy();
    expect(getStoryStageAgentWorkspace).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(1_500));
    await act(async () => Promise.resolve());

    expect(getStoryStageAgentWorkspace.mock.calls.length).toBeGreaterThanOrEqual(4);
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

function selectModule(label: '故事' | '剧本'): void {
  fireEvent.click(screen.getByLabelText('切换项目空间模块'));
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`, 'u') }));
}

function reviewButton(title: string, action: '放弃' | '采纳并写入'): HTMLElement {
  const card = screen.getByRole('heading', { name: title }).closest('article');
  if (card === null) throw new Error(`Candidate card not found: ${title}`);
  return within(card).getByRole('button', { name: action });
}

function projectSpaceBridge(overrides: {
  readonly adoptStoryAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['adoptStoryAgentCandidate']
  >;
  readonly getCreativeBriefAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getCreativeBriefAgentWorkspace']
  >;
  readonly getOverview?: ProjectSpaceBridge['narrative']['getOverview'];
  readonly getPlotPlan?: ProjectSpaceBridge['narrative']['getPlotPlan'];
  readonly getScreenplayAgentWorkspace?: ProjectSpaceBridge['narrative']['getScreenplayAgentWorkspace'];
  readonly getStoryAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getStoryAgentWorkspace']
  >;
  readonly getStoryPlotStageAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getStoryPlotStageAgentWorkspace']
  >;
  readonly getStoryStageAgentWorkspace?: NonNullable<
    ProjectSpaceBridge['narrative']['getStoryStageAgentWorkspace']
  >;
  readonly getWorldState?: ProjectSpaceBridge['narrative']['getWorldState'];
  readonly rejectScreenplayAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['rejectScreenplayAgentCandidate']
  >;
  readonly rejectStoryPlotStageAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['rejectStoryPlotStageAgentCandidate']
  >;
  readonly rejectStoryStageAgentCandidate?: NonNullable<
    ProjectSpaceBridge['narrative']['rejectStoryStageAgentCandidate']
  >;
}): ProjectSpaceBridge {
  const unsupported = async (): Promise<never> => {
    throw new Error('Unexpected project-space query');
  };
  return {
    artifacts: { list: async () => [] },
    narrative: {
      ...(overrides.adoptStoryAgentCandidate === undefined
        ? {}
        : { adoptStoryAgentCandidate: overrides.adoptStoryAgentCandidate }),
      ...(overrides.getCreativeBriefAgentWorkspace === undefined
        ? {}
        : { getCreativeBriefAgentWorkspace: overrides.getCreativeBriefAgentWorkspace }),
      getOverview: overrides.getOverview ?? (async () => null),
      getPlotPlan:
        overrides.getPlotPlan ??
        (async (input) => ({
          currentVersion: null,
          projectId: input.projectId,
          state: 'not_initialized',
        })),
      getScreenplayAgentWorkspace: overrides.getScreenplayAgentWorkspace ?? unsupported,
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
      getStoryWorkflow: unsupported,
      getStructuredScript: unsupported,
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
      getShotWorkspace: unsupported,
      getStoryboardReleaseWorkspace: unsupported,
      getStoryboardWorkspace: unsupported,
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

const worldCandidateWorkspace: StoryStageAgentWorkspace = {
  ...emptyWorldBuildingWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30101',
    content: {
      assertions: [],
      assertionEnds: [],
      entities: [
        {
          aliases: ['姐姐'],
          description: '离家二十年、在雨夜回到旧车站的摄影师。',
          displayName: '林雨',
          entityTypeId: 'nos.core.character',
          narrativeProfile: null,
          proposedEntityKey: 'lin_yu',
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
      eventRevisions: [],
      events: [
        {
          action: '两人在同一列末班车的两侧下车，又在人潮中错过。',
          causalPredecessors: [],
          discourseRange: null,
          eventType: 'movement',
          evidenceNote: '来自用户描述的雨夜车站重逢。',
          location: null,
          objective: '让姐妹第一次进入同一空间。',
          outcome: '她们只看见一个似曾相识的背影。',
          participants: [],
          proposedEventKey: 'missed_reunion',
          stateDeltas: [],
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
const EPISODE_CONTRACT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30503';
const SCRIPT_SCENE_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30504';
const SCRIPT_BEAT_ID = 'f07c3c61-169d-4e6d-80db-55a7bff30505';

const sceneCandidateWorkspace: StoryPlotStageAgentWorkspace = {
  ...emptyScenePlanningWorkspace,
  latestCandidate: {
    candidateId: 'f07c3c61-169d-4e6d-80db-55a7bff30401',
    content: {
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [
          {
            advancesObligationIds: [],
            closesObligationIds: [],
            discourseStartOrdinal: 1,
            episodeContractId: EPISODE_CONTRACT_ID,
            exitState: '妹妹确信刚才的人就是姐姐。',
            goal: '让姐妹第一次看见对方。',
            hook: '广播里突然响起她们童年的昵称。',
            locationStoryEntityId: null,
            obstacle: '拥挤人潮遮挡视线。',
            plotThreadIds: ['f07c3c61-169d-4e6d-80db-55a7bff30404'],
            povCharacterId: CHARACTER_ID,
            presentCharacterIds: [CHARACTER_ID],
            requiredActions: ['姐姐下车', '妹妹追上去'],
            sceneContractId: SCENE_CONTRACT_ID,
            title: '末班车到站',
            turn: '姐姐听见昵称却选择继续离开。',
            worldStartOrdinal: 1,
          },
        ],
        sceneTreatmentUpserts: [],
      },
      coverage: {
        nextScope: null,
        scope: '第一集雨夜车站重逢段落',
        status: 'complete',
      },
      openQuestions: ['这次错身是否保留一句对白？'],
      rationale: '不应向普通用户展示的推理过程',
      stageId: 'scene_planning',
      summary: '把雨夜错身拆成可直接写作的场景和转折。',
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
            sceneContractId: SCENE_CONTRACT_ID,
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
      narrativeProfile: null,
      storyEntityId: CHARACTER_ID,
      storyEntityVersionId: '631357c8-3a45-435a-8752-f49897d44021',
      version: 1,
    },
  ],
  events: [],
  inverseRelations: [],
};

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
