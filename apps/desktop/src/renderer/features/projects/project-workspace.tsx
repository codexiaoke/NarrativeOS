import { FolderOpen, Plus, RotateCcw } from 'lucide-react';

import type { ProjectWorkspaceState } from './project-state';
import {
  aspectRatioLabels,
  contentFormLabels,
  formatProjectStructure,
  platformLabels,
} from './project-presentation';

export interface ProjectWorkspaceProps {
  readonly onOpenProject: (projectId: string) => void;
  readonly onRequestCreate: () => void;
  readonly onRetry: () => void;
  readonly state: ProjectWorkspaceState;
}

const workspaceModules = [
  {
    description: '管理故事大纲、分集节拍与剧本版本。',
    icon: '≡',
    label: '故事与剧本',
    meta: '尚未建立',
  },
  {
    description: '组织镜头、提示词、画面与连续性。',
    icon: '▦',
    label: '分镜工作台',
    meta: '0 个镜头',
  },
  {
    description: '跟踪生成任务、资源消耗与结果审核。',
    icon: '✦',
    label: '生成中心',
    meta: '队列空闲',
  },
] as const;

export function ProjectWorkspace({
  onOpenProject,
  onRequestCreate,
  onRetry,
  state,
}: ProjectWorkspaceProps) {
  if (state.phase === 'loading') {
    return (
      <section className="project-state-panel" aria-live="polite" role="status">
        <span className="project-state-panel__spinner" aria-hidden="true" />
        <h2>加载项目</h2>
        <p>正在连接本地工作区。</p>
      </section>
    );
  }

  if (state.phase === 'error') {
    return (
      <section className="project-state-panel project-state-panel--error" role="alert">
        <RotateCcw aria-hidden="true" size={22} />
        <h2>项目不可用</h2>
        <p>本地工作区暂时无法访问，请重试。</p>
        <button className="secondary-button" type="button" onClick={onRetry}>
          重新加载
        </button>
      </section>
    );
  }

  if (state.phase === 'empty') {
    return (
      <section className="welcome-panel" aria-labelledby="welcome-title">
        <div className="welcome-panel__copy">
          <h2 id="welcome-title">从一个清晰的想法开始。</h2>
          <p>创建本地项目，后续的剧本、分镜、素材与生成结果都会在同一项目中组织。</p>
          <div className="welcome-panel__actions">
            <button className="primary-button" type="button" onClick={onRequestCreate}>
              <Plus aria-hidden="true" size={15} />
              创建项目
            </button>
          </div>
        </div>
        <WorkspaceVisual />
      </section>
    );
  }

  if (state.phase === 'creating' && state.currentProject === undefined) {
    return (
      <section className="project-state-panel" aria-live="polite" role="status">
        <span className="project-state-panel__spinner" aria-hidden="true" />
        <h2>创建项目</h2>
        <p>正在初始化本地项目与存储。</p>
      </section>
    );
  }

  const currentProject = state.currentProject;

  if (currentProject === undefined) {
    return null;
  }

  return (
    <>
      <section className="project-hero" aria-labelledby="current-project-title">
        <div>
          <h2 id="current-project-title">{currentProject.name}</h2>
          <div className="project-hero__baseline" aria-label="项目基线">
            <span>
              {contentFormLabels[currentProject.deliveryClassification.contentFormTermId]}
            </span>
            <span>{platformLabels[currentProject.deliveryClassification.primaryPlatform]}</span>
            <span>{aspectRatioLabels[currentProject.deliveryClassification.aspectRatio]}</span>
            <span>{formatProjectStructure(currentProject.deliveryClassification.structure)}</span>
          </div>
        </div>
        {state.phase === 'creating' ? (
          <span className="project-hero__status" role="status">
            创建中
          </span>
        ) : (
          <span className="project-hero__status">已就绪</span>
        )}
      </section>

      <section className="recent-projects" aria-labelledby="recent-projects-title">
        <div className="section-heading">
          <div>
            <h2 id="recent-projects-title">最近项目</h2>
          </div>
          <span>{state.items.length} 个项目</span>
        </div>
        <div className="project-list">
          {state.items.map((project) => {
            const isCurrent = project.projectId === currentProject.projectId;

            return (
              <button
                className={`project-card${isCurrent ? ' is-current' : ''}`}
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={`打开项目 ${project.name}`}
                key={project.projectId}
                onClick={() => onOpenProject(project.projectId)}
                type="button"
              >
                <span className="project-card__icon" aria-hidden="true">
                  <FolderOpen size={17} />
                </span>
                <span className="project-card__copy">
                  <strong>{project.name}</strong>
                  <small>{formatCreatedAt(project.createdAt)}</small>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="workspace-modules" aria-labelledby="modules-title">
        <div className="section-heading">
          <div>
            <h2 id="modules-title">核心工作区</h2>
          </div>
          <span>将随项目内容自动更新</span>
        </div>
        <div className="module-grid">
          {workspaceModules.map((module) => (
            <article className="module-card" key={module.label}>
              <div className="module-card__topline">
                <span className="module-card__icon" aria-hidden="true">
                  {module.icon}
                </span>
                <span className="module-card__meta">{module.meta}</span>
              </div>
              <h3>{module.label}</h3>
              <p>{module.description}</p>
              <button type="button" aria-label={`打开${module.label}`}>
                打开工作区 <span aria-hidden="true">↗</span>
              </button>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

function WorkspaceVisual() {
  return (
    <div className="welcome-visual" aria-hidden="true">
      <span className="welcome-visual__grid" />
      <span className="welcome-visual__node welcome-visual__node--story">故事</span>
      <span className="welcome-visual__node welcome-visual__node--shot">分镜</span>
      <span className="welcome-visual__node welcome-visual__node--asset">素材</span>
      <span className="welcome-visual__node welcome-visual__node--output">成片</span>
      <span className="welcome-visual__line welcome-visual__line--one" />
      <span className="welcome-visual__line welcome-visual__line--two" />
      <span className="welcome-visual__line welcome-visual__line--three" />
    </div>
  );
}

function formatCreatedAt(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));
}
