// @vitest-environment jsdom

import { PROTOCOL_VERSION, type ProjectSummary } from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './app';

const project: ProjectSummary = {
  createdAt: '2026-08-23T10:00:00.000Z',
  formatVersion: 1,
  name: '星海计划',
  projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
  status: 'active',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('App', () => {
  it('loads and opens the persisted project returned by the capability bridge', async () => {
    const bridge = installBridge({ projects: [project] });

    render(<App />);

    expect(await screen.findByRole('heading', { level: 2, name: project.name })).toBeTruthy();
    expect(bridge.projects.list).toHaveBeenCalledOnce();
    expect(bridge.projects.open).toHaveBeenCalledWith(project.projectId);
    expect(screen.getByRole('status').textContent).toBe('系统就绪');
    for (const obsoleteLabel of [
      'PROJECT WORKSPACE',
      'CURRENT PROJECT',
      'RECENT PROJECTS',
      'CORE WORKFLOW',
      'INSPECTOR',
    ]) {
      expect(screen.queryByText(obsoleteLabel)).toBeNull();
    }
    expect(screen.queryByText(/\.nosproj|workspace\.sqlite|\/Users\//u)).toBeNull();
  });

  it('creates the first project from the empty state', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.create.mockResolvedValue(project);
    render(<App />);

    expect(await screen.findByRole('heading', { name: '从一个清晰的想法开始。' })).toBeTruthy();
    expect(screen.queryByText('LOCAL WORKSPACE')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '创建项目' }));
    const dialog = screen.getByRole('dialog', { name: '创建项目' });
    expect(within(dialog).queryByText('NEW PROJECT')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('项目名称'), {
      target: { value: '  星海计划  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '创建' }));

    expect(await screen.findByRole('heading', { level: 2, name: project.name })).toBeTruthy();
    expect(bridge.projects.create).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      name: '星海计划',
    });
  });

  it('shows creating while project storage initialization is pending', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.create.mockReturnValue(new Promise(() => undefined));
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '创建项目' }));
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '漫游者' } });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));

    expect(await screen.findByRole('heading', { name: '创建项目' })).toBeTruthy();
    expect(
      screen.getAllByRole('status').some((status) => status.textContent?.includes('创建项目')),
    ).toBe(true);
  });

  it('retries a failed project list without exposing internal errors', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.list.mockRejectedValueOnce(new Error('/private/workspace.sqlite'));
    render(<App />);

    expect((await screen.findByRole('alert')).textContent).toContain('项目不可用');
    expect(screen.queryByText(/private\/workspace/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(await screen.findByRole('heading', { name: '从一个清晰的想法开始。' })).toBeTruthy();
    expect(bridge.projects.list).toHaveBeenCalledTimes(2);
  });

  it('shows the system error only through its private status label', async () => {
    installBridge({ healthError: true, projects: [] });
    render(<App />);

    expect(await screen.findByText('需要处理')).toBeTruthy();
    expect(screen.getAllByText('需要处理')).toHaveLength(1);
    expect(screen.queryByText(/private stack and path/u)).toBeNull();
  });

  it('renders compact global landmarks and icon navigation', () => {
    installBridge({ pending: true, projects: [] });
    render(<App />);

    const navigation = screen.getByRole('navigation', { name: '主要导航' });
    expect(navigation.querySelectorAll('.nav-item svg')).toHaveLength(7);
    for (const label of ['项目', '剧本', '分镜', '设定', '素材', '生成', '版本']) {
      expect(within(navigation).getByText(label)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: '切换项目' }).textContent).toContain('加载中本地');
    expect(screen.getByRole('button', { name: '设置' }).querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: '项目检查器' })).toBeTruthy();
    expect(screen.getByLabelText('生成队列')).toBeTruthy();
    expect(screen.getByRole('button', { name: '通知' }).querySelector('svg')).toBeTruthy();
    expect(document.querySelector('.wordmark')).toBeNull();
    expect(document.querySelector('.nav-item__indicator')).toBeNull();
    expect(document.querySelector('.kernel-status')).toBeNull();
    expect(screen.getByRole('button', { name: '项目总览' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });
});

function installBridge(options: {
  readonly healthError?: boolean;
  readonly pending?: boolean;
  readonly projects: readonly ProjectSummary[];
}) {
  const pending = new Promise<never>(() => undefined);
  const projects = {
    create:
      vi.fn<
        (input: {
          readonly idempotencyKey: string;
          readonly name: string;
        }) => Promise<ProjectSummary>
      >(),
    list: vi.fn<() => Promise<readonly ProjectSummary[]>>().mockResolvedValue(options.projects),
    open: vi
      .fn<(projectId: string) => Promise<ProjectSummary>>()
      .mockImplementation(async (projectId) => {
        const found = options.projects.find((item) => item.projectId === projectId);

        if (found === undefined) {
          throw new Error('Project not found');
        }

        return found;
      }),
  };

  if (options.pending === true) {
    projects.list.mockReturnValue(pending);
  }

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      projects,
      system: {
        getHealth: vi.fn().mockImplementation(() => {
          if (options.pending === true) {
            return pending;
          }

          if (options.healthError === true) {
            return Promise.reject(new Error('private stack and path'));
          }

          return Promise.resolve({
            protocolVersion: PROTOCOL_VERSION,
            service: 'production-kernel',
            startedAt: '2026-08-23T10:00:00.000Z',
            status: 'ready',
          });
        }),
      },
    },
  });

  return { projects };
}
