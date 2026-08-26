import {
  Bell,
  BookOpen,
  Diamond,
  GitBranch,
  House,
  PanelsTopLeft,
  ScrollText,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';

import {
  projectWorkspacePath,
  storyWorkspacePath,
  type ProjectWorkspaceView,
  type WorkspaceRoute,
} from '../app-routes';
import {
  CreateProjectDialog,
  type ProjectCreationDraft,
} from '../features/projects/create-project-dialog';
import {
  aspectRatioLabels,
  contentFormLabels,
  formatProjectStructure,
  languageLabels,
  platformLabels,
  privacyLabels,
  qualityLabels,
  rightsLabels,
} from '../features/projects/project-presentation';
import { ArtifactWorkspace } from '../features/artifacts/artifact-workspace';
import { ScreenplayWorkspace } from '../features/narrative/screenplay-workspace';
import { StoryWorkspace } from '../features/narrative/story-workspace';
import type { ProjectWorkspaceState } from '../features/projects/project-state';
import { ProjectWorkspace } from '../features/projects/project-workspace';
import { AiProviderSettings } from '../features/settings/ai-provider-settings';
import { ProjectSwitcher } from './project-switcher';

export interface AppLayoutStatus {
  readonly label: string;
}

export interface AppLayoutProps {
  readonly onCreateProject: (draft: ProjectCreationDraft) => void;
  readonly onNavigate: (path: string) => void;
  readonly onOpenProject: (projectId: string) => void;
  readonly onRetryProjects: () => void;
  readonly projectState: ProjectWorkspaceState;
  readonly route: Exclude<WorkspaceRoute, { readonly kind: 'redirect' }>;
  readonly systemStatus: AppLayoutStatus;
}

const navigationSections = [
  {
    items: [
      { accessibleLabel: '项目总览', icon: House, label: '项目', view: 'overview' },
      { accessibleLabel: '故事工作台', icon: BookOpen, label: '故事', view: 'story' },
      { accessibleLabel: '剧本工作台', icon: ScrollText, label: '剧本', view: 'script' },
      {
        accessibleLabel: '分镜工作台',
        icon: PanelsTopLeft,
        label: '分镜',
        view: 'storyboard',
      },
    ],
    label: '创作',
  },
  {
    items: [
      { accessibleLabel: '素材库', icon: Diamond, label: '素材', view: 'artifacts' },
      { accessibleLabel: '生成中心', icon: Sparkles, label: '生成', view: 'generation' },
      { accessibleLabel: '版本与实验', icon: GitBranch, label: '版本', view: 'versions' },
    ],
    label: '制作',
  },
] as const;

export function AppLayout({
  onCreateProject,
  onNavigate,
  onOpenProject,
  onRetryProjects,
  projectState,
  route,
  systemStatus,
}: AppLayoutProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const currentProject = projectState.currentProject;
  const visibleProjectName = currentProject?.name ?? getProjectPlaceholder(projectState);
  const creating = projectState.phase === 'creating';
  const visibleView =
    route.kind === 'settings' ? 'settings' : route.kind === 'project' ? route.view : 'overview';
  const isImmersiveView =
    visibleView === 'story' ||
    visibleView === 'script' ||
    visibleView === 'storyboard' ||
    visibleView === 'generation' ||
    visibleView === 'versions' ||
    visibleView === 'settings';

  function createProject(draft: ProjectCreationDraft): void {
    onCreateProject(draft);
    setCreateDialogOpen(false);
  }

  function navigateToProjectView(view: ProjectWorkspaceView): void {
    if (currentProject === undefined) {
      if (view === 'overview') onNavigate('/projects');
      return;
    }
    onNavigate(projectWorkspacePath(currentProject.projectId, view));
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
          <ProjectSwitcher
            currentProjectId={currentProject?.projectId}
            items={projectState.items}
            onOpenProject={onOpenProject}
            onRequestCreate={() => setCreateDialogOpen(true)}
            visibleProjectName={visibleProjectName}
          />

          <nav className="primary-nav" aria-label="主要导航">
            {navigationSections.map((section) => (
              <section className="nav-section" key={section.label} aria-label={section.label}>
                <p className="nav-section__label">{section.label}</p>
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    (item.view === 'overview' && visibleView === 'overview') ||
                    item.view === visibleView;

                  return (
                    <button
                      className={`nav-item${isActive ? ' is-active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      aria-label={item.accessibleLabel}
                      key={item.view}
                      disabled={item.view !== 'overview' && currentProject === undefined}
                      onClick={() => navigateToProjectView(item.view)}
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

          <button
            aria-current={visibleView === 'settings' ? 'page' : undefined}
            className={`sidebar-settings${visibleView === 'settings' ? ' is-active' : ''}`}
            onClick={() => onNavigate('/settings')}
            type="button"
          >
            <Settings aria-hidden="true" size={16} />
            <span>设置</span>
          </button>
        </aside>

        <section
          className={`workspace-shell${isImmersiveView ? ' workspace-shell--immersive' : ''}`}
          aria-label="项目工作区"
        >
          {isImmersiveView ? null : (
            <header className="workspace-toolbar">
              <div className="workspace-actions">
                <button
                  className="secondary-button"
                  disabled={currentProject === undefined}
                  onClick={() =>
                    currentProject === undefined
                      ? undefined
                      : onNavigate(projectWorkspacePath(currentProject.projectId, 'story'))
                  }
                  type="button"
                >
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
          )}

          <div className={`workspace-grid${isImmersiveView ? ' workspace-grid--immersive' : ''}`}>
            <main
              id="workspace-content"
              className={`workspace-content${isImmersiveView ? ' workspace-content--immersive' : ''}`}
              tabIndex={-1}
            >
              {visibleView === 'settings' ? (
                <AiProviderSettings />
              ) : visibleView === 'artifacts' && currentProject !== undefined ? (
                <ArtifactWorkspace
                  key={currentProject.projectId}
                  projectId={currentProject.projectId}
                />
              ) : visibleView === 'story' && currentProject !== undefined ? (
                <StoryWorkspace
                  key={currentProject.projectId}
                  onSectionChange={(section) =>
                    onNavigate(storyWorkspacePath(currentProject.projectId, section))
                  }
                  projectId={currentProject.projectId}
                  section={
                    route.kind === 'project' ? (route.storySection ?? 'overview') : 'overview'
                  }
                />
              ) : visibleView === 'script' && currentProject !== undefined ? (
                <ScreenplayWorkspace
                  cloudAllowed={currentProject.deliveryClassification.privacy !== 'local-only'}
                  key={currentProject.projectId}
                  projectId={currentProject.projectId}
                />
              ) : route.kind === 'project' &&
                currentProject !== undefined &&
                isComingSoonView(route.view) ? (
                <ComingSoonWorkspace view={route.view} />
              ) : (
                <ProjectWorkspace
                  onOpenProject={onOpenProject}
                  onRequestCreate={() => setCreateDialogOpen(true)}
                  onRetry={onRetryProjects}
                  state={projectState}
                />
              )}
            </main>

            {isImmersiveView ? null : (
              <aside className="inspector" aria-label="项目检查器">
                <header className="inspector__header">
                  <div>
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
                      <dt>内容形态</dt>
                      <dd>
                        {currentProject
                          ? contentFormLabels[
                              currentProject.deliveryClassification.contentFormTermId
                            ]
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>主平台</dt>
                      <dd>
                        {currentProject
                          ? platformLabels[currentProject.deliveryClassification.primaryPlatform]
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>主要语言</dt>
                      <dd>
                        {currentProject
                          ? languageLabels[currentProject.deliveryClassification.language]
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>主画幅</dt>
                      <dd>
                        {currentProject
                          ? aspectRatioLabels[currentProject.deliveryClassification.aspectRatio]
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>作品结构</dt>
                      <dd>
                        {currentProject
                          ? formatProjectStructure(currentProject.deliveryClassification.structure)
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>质量档位</dt>
                      <dd>
                        {currentProject
                          ? qualityLabels[currentProject.deliveryClassification.quality]
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>隐私策略</dt>
                      <dd>
                        {currentProject
                          ? privacyLabels[currentProject.deliveryClassification.privacy]
                          : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>权利声明</dt>
                      <dd>
                        {currentProject
                          ? rightsLabels[currentProject.deliveryClassification.rights]
                          : '—'}
                      </dd>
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
            )}
          </div>

          {isImmersiveView ? null : (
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
          )}
        </section>
      </div>

      {createDialogOpen ? (
        <CreateProjectDialog
          creating={creating}
          onCancel={() => setCreateDialogOpen(false)}
          onCreate={createProject}
        />
      ) : null}
    </div>
  );
}

function ComingSoonWorkspace({ view }: { readonly view: ProjectWorkspaceView }) {
  const presentation = {
    generation: {
      description: '模型执行、任务队列与候选结果将在这里统一管理。',
      title: '生成中心',
    },
    storyboard: {
      description: '导演覆盖、镜头、画格与 Animatic 将在这里完成。',
      title: '分镜工作台',
    },
    versions: {
      description: '项目版本、实验分支和采用记录将在这里集中比较。',
      title: '版本与实验',
    },
  }[view as 'generation' | 'storyboard' | 'versions'];
  if (presentation === undefined) return null;

  return (
    <section className="route-placeholder" aria-labelledby="route-placeholder-title">
      <span>工作台路由已就绪</span>
      <h1 id="route-placeholder-title">{presentation.title}</h1>
      <p>{presentation.description}</p>
      <small>业务页面将在后续模块中接入；当前地址可刷新、前进和后退。</small>
    </section>
  );
}

function isComingSoonView(
  view: ProjectWorkspaceView,
): view is 'generation' | 'storyboard' | 'versions' {
  return view === 'generation' || view === 'storyboard' || view === 'versions';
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
