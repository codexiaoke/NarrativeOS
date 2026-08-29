// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  CreativeBriefAgentWorkspace,
  NarrativeOverview,
  ProjectSummary,
  ScreenplayAgentWorkspace,
  StoryAgentWorkspace,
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

afterEach(() => cleanup());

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
  readonly getWorldState?: ProjectSpaceBridge['narrative']['getWorldState'];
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
      getStoryWorkflow: unsupported,
      getStructuredScript: unsupported,
      getWorldState: overrides.getWorldState ?? unsupported,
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
