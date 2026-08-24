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
  readonly onOpenProject: (projectId: string) => void;
  readonly onRetryProjects: () => void;
  readonly projectState: ProjectWorkspaceState;
  readonly systemStatus: AppLayoutStatus;
}

const navigationSections = [
  {
    items: [
      { accessibleLabel: '项目总览', icon: House, id: 'overview', label: '项目' },
      { accessibleLabel: '故事工作台', icon: BookOpen, id: 'story', label: '故事' },
      { accessibleLabel: '剧本工作台', icon: ScrollText, id: 'script', label: '剧本' },
      { accessibleLabel: '分镜工作台', icon: PanelsTopLeft, id: 'storyboard', label: '分镜' },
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
  const [activeView, setActiveView] = useState<
    'artifacts' | 'narrative' | 'overview' | 'script' | 'settings'
  >('overview');
  const currentProject = projectState.currentProject;
  const visibleProjectName = currentProject?.name ?? getProjectPlaceholder(projectState);
  const creating = projectState.phase === 'creating';
  const visibleView =
    currentProject === undefined && activeView !== 'settings' ? 'overview' : activeView;
  const isImmersiveView =
    visibleView === 'narrative' || visibleView === 'script' || visibleView === 'settings';

  function createProject(draft: ProjectCreationDraft): void {
    onCreateProject(draft);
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
                    (item.id === 'overview' && visibleView === 'overview') ||
                    (item.id === 'assets' && visibleView === 'artifacts') ||
                    (item.id === 'story' && visibleView === 'narrative') ||
                    (item.id === 'script' && visibleView === 'script');

                  return (
                    <button
                      className={`nav-item${isActive ? ' is-active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      aria-label={item.accessibleLabel}
                      key={item.id}
                      disabled={
                        (item.id === 'assets' || item.id === 'script' || item.id === 'story') &&
                        currentProject === undefined
                      }
                      onClick={() => {
                        if (item.id === 'overview') setActiveView('overview');
                        if (item.id === 'assets') setActiveView('artifacts');
                        if (item.id === 'story') setActiveView('narrative');
                        if (item.id === 'script') setActiveView('script');
                      }}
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
            onClick={() => setActiveView('settings')}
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
                  onClick={() => setActiveView('narrative')}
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
              ) : visibleView === 'narrative' && currentProject !== undefined ? (
                <StoryWorkspace
                  key={currentProject.projectId}
                  projectId={currentProject.projectId}
                />
              ) : visibleView === 'script' && currentProject !== undefined ? (
                <ScreenplayWorkspace
                  key={currentProject.projectId}
                  projectId={currentProject.projectId}
                />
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

function getProjectPlaceholder(state: ProjectWorkspaceState): string {
  if (state.phase === 'loading') {
    return '加载中';
  }

  if (state.phase === 'error') {
    return '项目异常';
  }

  return '无项目';
}
