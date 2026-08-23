import {
  Bell,
  ChevronDown,
  Diamond,
  GitBranch,
  House,
  Orbit,
  PanelsTopLeft,
  ScrollText,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';

import type { ProjectWorkspaceState } from '../features/projects/project-state';
import { ProjectWorkspace } from '../features/projects/project-workspace';

export interface AppLayoutStatus {
  readonly label: string;
}

export interface AppLayoutProps {
  readonly onCreateProject: (name: string) => void;
  readonly onOpenProject: (projectId: string) => void;
  readonly onRetryProjects: () => void;
  readonly projectState: ProjectWorkspaceState;
  readonly systemStatus: AppLayoutStatus;
}

const navigationSections = [
  {
    items: [
      { accessibleLabel: '项目总览', icon: House, id: 'overview', label: '项目' },
      { accessibleLabel: '故事与剧本', icon: ScrollText, id: 'story', label: '剧本' },
      { accessibleLabel: '分镜工作台', icon: PanelsTopLeft, id: 'storyboard', label: '分镜' },
      { accessibleLabel: '角色与世界观', icon: Orbit, id: 'world', label: '设定' },
    ],
    label: '创作',
  },
  {
    items: [
      { accessibleLabel: '素材库', icon: Diamond, id: 'assets', label: '素材' },
      { accessibleLabel: '生成中心', icon: Sparkles, id: 'generation', label: '生成' },
      { accessibleLabel: '版本与实验', icon: GitBranch, id: 'versions', label: '版本' },
    ],
    label: '制作',
  },
] as const;

export function AppLayout({
  onCreateProject,
  onOpenProject,
  onRetryProjects,
  projectState,
  systemStatus,
}: AppLayoutProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const currentProject = projectState.currentProject;
  const visibleProjectName = currentProject?.name ?? getProjectPlaceholder(projectState);
  const creating = projectState.phase === 'creating';

  function submitProject(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const normalizedName = projectName.trim();

    if (normalizedName.length === 0) {
      return;
    }

    onCreateProject(normalizedName);
    setProjectName('');
    setCreateDialogOpen(false);
  }

  return (
    <div className="app-layout">
      <header className="app-bar">
        <button className="command-search" type="button" aria-label="打开全局搜索">
          <span className="command-search__icon" aria-hidden="true">
            ⌕
          </span>
          <span>搜索素材、镜头或命令</span>
          <kbd>⌘ K</kbd>
        </button>

        <div className="app-bar__actions">
          <span className="visually-hidden" role="status">
            {systemStatus.label}
          </span>
          <button className="icon-button" type="button" aria-label="通知">
            <Bell aria-hidden="true" size={16} />
          </button>
          <button className="avatar-button" type="button" aria-label="打开用户菜单">
            K
          </button>
        </div>
      </header>

      <div className="desktop-shell">
        <aside className="sidebar" aria-label="项目导航">
          <button className="project-switcher" type="button" aria-label="切换项目">
            <span className="project-switcher__cover" aria-hidden="true">
              {Array.from(visibleProjectName)[0] ?? '项'}
            </span>
            <span className="project-switcher__copy">
              <strong>{visibleProjectName}</strong>
              <span>本地</span>
            </span>
            <span className="project-switcher__chevron" aria-hidden="true">
              <ChevronDown size={14} />
            </span>
          </button>

          <nav className="primary-nav" aria-label="主要导航">
            {navigationSections.map((section) => (
              <section className="nav-section" key={section.label} aria-label={section.label}>
                <p className="nav-section__label">{section.label}</p>
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.id === 'overview';

                  return (
                    <button
                      className={`nav-item${isActive ? ' is-active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      aria-label={item.accessibleLabel}
                      key={item.id}
                      type="button"
                    >
                      <span className="nav-item__icon" aria-hidden="true">
                        <Icon size={16} />
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </section>
            ))}
          </nav>

          <button className="sidebar-settings" type="button">
            <Settings aria-hidden="true" size={16} />
            <span>设置</span>
          </button>
        </aside>

        <section className="workspace-shell" aria-label="项目工作区">
          <header className="workspace-toolbar">
            <div className="workspace-title">
              <p className="eyebrow">PROJECT WORKSPACE</p>
              <div className="workspace-title__row">
                <h1>{currentProject?.name ?? '项目总览'}</h1>
                <span className="workspace-state">{getProjectStatus(projectState)}</span>
              </div>
              <p>本地项目与创作工作区。</p>
            </div>

            <div className="workspace-actions">
              <button className="secondary-button" type="button">
                导入剧本
              </button>
              <button
                className="primary-button"
                disabled={creating}
                onClick={() => setCreateDialogOpen(true)}
                type="button"
              >
                <span aria-hidden="true">+</span>
                {creating ? '创建中' : '新建项目'}
              </button>
              <button
                className="icon-button icon-button--bordered"
                type="button"
                aria-label="更多操作"
              >
                •••
              </button>
            </div>
          </header>

          <div className="workspace-grid">
            <main id="workspace-content" className="workspace-content" tabIndex={-1}>
              <ProjectWorkspace
                onOpenProject={onOpenProject}
                onRequestCreate={() => setCreateDialogOpen(true)}
                onRetry={onRetryProjects}
                state={projectState}
              />
            </main>

            <aside className="inspector" aria-label="项目检查器">
              <header className="inspector__header">
                <div>
                  <p className="section-kicker">INSPECTOR</p>
                  <h2>项目概览</h2>
                </div>
                <button className="icon-button" type="button" aria-label="收起项目检查器">
                  〉
                </button>
              </header>

              <section className="inspector-section" aria-labelledby="project-stats-title">
                <h3 id="project-stats-title">内容统计</h3>
                <dl className="project-stats">
                  <div>
                    <dt>分集</dt>
                    <dd>0</dd>
                  </div>
                  <div>
                    <dt>镜头</dt>
                    <dd>0</dd>
                  </div>
                  <div>
                    <dt>素材</dt>
                    <dd>0</dd>
                  </div>
                </dl>
              </section>

              <section className="inspector-section" aria-labelledby="project-settings-title">
                <h3 id="project-settings-title">项目设置</h3>
                <dl className="project-properties">
                  <div>
                    <dt>内容类型</dt>
                    <dd>未设置</dd>
                  </div>
                  <div>
                    <dt>默认画幅</dt>
                    <dd>16:9</dd>
                  </div>
                  <div>
                    <dt>存储位置</dt>
                    <dd>本地</dd>
                  </div>
                </dl>
              </section>

              <section
                className="inspector-section inspector-section--activity"
                aria-labelledby="activity-title"
              >
                <h3 id="activity-title">最近活动</h3>
                <div className="activity-empty">
                  <span aria-hidden="true">◌</span>
                  <p>项目活动将显示在这里。</p>
                </div>
              </section>
            </aside>
          </div>

          <footer className="task-dock" aria-label="生成队列">
            <div className="task-dock__title">
              <span className="task-dock__icon" aria-hidden="true">
                ✦
              </span>
              <span>
                <strong>生成队列</strong>
                <small>当前没有运行中的任务</small>
              </span>
            </div>
            <div className="task-dock__summary">
              <span>
                <strong>0</strong> 运行中
              </span>
              <span>
                <strong>0</strong> 等待中
              </span>
              <button type="button">打开任务中心</button>
            </div>
          </footer>
        </section>
      </div>

      {createDialogOpen ? (
        <div className="dialog-backdrop">
          <section
            aria-labelledby="create-project-title"
            aria-modal="true"
            className="create-project-dialog"
            role="dialog"
          >
            <p className="section-kicker">NEW PROJECT</p>
            <h2 id="create-project-title">创建项目</h2>
            <p>先给本地项目起一个名字，之后可以随时完善内容。</p>
            <form onSubmit={submitProject}>
              <label htmlFor="project-name">项目名称</label>
              <input
                autoFocus
                id="project-name"
                maxLength={80}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="例如：星海计划"
                required
                value={projectName}
              />
              <div className="create-project-dialog__actions">
                <button
                  className="secondary-button"
                  onClick={() => setCreateDialogOpen(false)}
                  type="button"
                >
                  取消
                </button>
                <button className="primary-button" type="submit">
                  创建
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function getProjectPlaceholder(state: ProjectWorkspaceState): string {
  if (state.phase === 'loading') {
    return '加载中';
  }

  if (state.phase === 'error') {
    return '项目异常';
  }

  return '无项目';
}

function getProjectStatus(state: ProjectWorkspaceState): string {
  if (state.phase === 'creating') {
    return '创建中';
  }

  if (state.phase === 'error') {
    return '需重试';
  }

  if (state.phase === 'loading') {
    return '同步中';
  }

  if (state.phase === 'ready') {
    return '已就绪';
  }

  return '未创建';
}
