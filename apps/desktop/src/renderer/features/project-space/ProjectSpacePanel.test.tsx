// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NarrativeOverview, ProjectSummary } from '@narrativeos/contracts';

import { ProjectSpacePanel } from './ProjectSpacePanel';
import type { ProjectSpaceBridge } from './project-space-model';

const project: ProjectSummary = {
  createdAt: '2026-08-29T00:00:00.000Z',
  formatVersion: 1,
  name: '雾灯',
  projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
  status: 'active',
};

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
});

function selectModule(label: '故事' | '剧本'): void {
  fireEvent.click(screen.getByLabelText('切换项目空间模块'));
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`, 'u') }));
}

function projectSpaceBridge(overrides: {
  readonly getOverview?: ProjectSpaceBridge['narrative']['getOverview'];
  readonly getPlotPlan?: ProjectSpaceBridge['narrative']['getPlotPlan'];
}): ProjectSpaceBridge {
  const unsupported = async (): Promise<never> => {
    throw new Error('Unexpected project-space query');
  };
  return {
    artifacts: { list: async () => [] },
    narrative: {
      getOverview: overrides.getOverview ?? (async () => null),
      getPlotPlan:
        overrides.getPlotPlan ??
        (async (input) => ({
          currentVersion: null,
          projectId: input.projectId,
          state: 'not_initialized',
        })),
      getScreenplayAgentWorkspace: unsupported,
      getStoryWorkflow: unsupported,
      getStructuredScript: unsupported,
      getWorldState: unsupported,
    },
    production: {
      getShotWorkspace: unsupported,
      getStoryboardReleaseWorkspace: unsupported,
      getStoryboardWorkspace: unsupported,
    },
  };
}

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => Promise<void>;
} {
  let resolver: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolver = resolve;
  });
  return {
    promise,
    resolve: async (value) => {
      if (resolver === undefined) throw new Error('Deferred promise was not initialized.');
      resolver(value);
      await promise;
    },
  };
}
