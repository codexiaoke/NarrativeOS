import { useState, type ReactNode } from 'react';
import type { ProjectSummary } from '@narrativeos/contracts';
import { IconPlusOutline16 } from '@narrativeos/dsh-webui/primitives';
import css from './ProjectSidebar.module.css';

export function ProjectSidebar(props: {
  topInset: number;
  settings: ReactNode;
  projects: readonly ProjectSummary[];
  selectedProjectId: string | null;
  runningProjectIds: ReadonlySet<string | null>;
  projectStatus: 'loading' | 'ready' | 'error';
  projectError: string | null;
  onNewProject(): void;
  onOpenProject(projectId: string): void;
  onOpenDestination(moduleId: 'assets' | 'generation'): void;
  onRetryProjects(): void;
}) {
  const [query, setQuery] = useState('');
  const visible = props.projects.filter((project) =>
    project.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <aside aria-label="项目导航" className={css.root} style={{ paddingTop: props.topInset + 8 }}>
      <header className={css.heading}>
        <SidebarIcon kind="project" />
        <h2>项目</h2>
        <span className={css.count}>{props.projects.length}</span>
        <button
          className={css.create}
          type="button"
          aria-label="新建项目"
          title="新建项目"
          onClick={props.onNewProject}
        >
          <IconPlusOutline16 size={18} />
          <span>新项目</span>
        </button>
      </header>
      <label className={css.search}>
        <SidebarIcon kind="search" />
        <input
          aria-label="搜索项目"
          placeholder="搜索项目…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <nav className={css.projects} aria-label="项目列表">
        {props.projectStatus === 'loading' && (
          <p className={css.notice} role="status">
            正在加载项目…
          </p>
        )}
        {props.projectStatus === 'error' && (
          <div className={css.notice} role="alert">
            <p>项目加载失败：{props.projectError}</p>
            <button type="button" onClick={props.onRetryProjects}>
              重试
            </button>
          </div>
        )}
        {props.projectStatus === 'ready' && visible.length === 0 && (
          <p className={css.notice}>
            {props.projects.length === 0 ? '暂无项目' : '没有匹配的项目'}
          </p>
        )}
        {visible.map((project) => {
          const running = props.runningProjectIds.has(project.projectId);
          return (
            <button
              key={project.projectId}
              type="button"
              className={css.project}
              aria-label={`打开项目：${project.name}`}
              aria-current={props.selectedProjectId === project.projectId ? 'page' : undefined}
              onClick={() => props.onOpenProject(project.projectId)}
            >
              <span className={css.cover} aria-label="待生成封面">
                <SidebarIcon kind="image" />
                <span>待生成封面</span>
              </span>
              <span className={css.information}>
                <strong title={project.name}>{project.name}</strong>
                <span className={css.metadata}>
                  {project.structure?.kind === 'series'
                    ? `计划 ${project.structure.targetEpisodeCount} 集`
                    : project.structure?.kind === 'single'
                      ? '单集作品'
                      : '集数待设定'}
                </span>
                <span className={css.metadata}>
                  创建于 {new Date(project.createdAt).toLocaleDateString('zh-CN')}
                </span>
                <span className={css.badge} data-state={running ? 'ongoing' : undefined}>
                  {running ? 'Agent 处理中' : '已创建'}
                </span>
              </span>
            </button>
          );
        })}
      </nav>
      <div className={css.footer}>
        <button
          type="button"
          className={css.destination}
          aria-label="素材库"
          title="素材库"
          disabled={props.selectedProjectId === null}
          onClick={() => props.onOpenDestination('assets')}
        >
          <SidebarIcon kind="image" />
          <span>素材库</span>
        </button>
        <button
          type="button"
          className={css.destination}
          aria-label="工作流"
          title="工作流"
          disabled={props.selectedProjectId === null}
          onClick={() => props.onOpenDestination('generation')}
        >
          <SidebarIcon kind="workflow" />
          <span>工作流</span>
        </button>
        {props.settings}
      </div>
    </aside>
  );
}

function SidebarIcon({ kind }: { kind: 'project' | 'image' | 'search' | 'workflow' }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === 'project' ? (
        <>
          <path d="M8 3h8l4 4v14H8zM16 3v5h4M4 7v14M11 12h6M11 16h6" />
        </>
      ) : kind === 'image' ? (
        <>
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="8" cy="8" r="1.5" />
          <path d="m3 17 6-6 4 4 3-3 5 5" />
        </>
      ) : kind === 'search' ? (
        <>
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </>
      ) : (
        <>
          <circle cx="6" cy="5" r="2" />
          <circle cx="6" cy="19" r="2" />
          <circle cx="18" cy="5" r="2" />
          <path d="M6 7v10M6 14c0-6 12-2 12-7" />
        </>
      )}
    </svg>
  );
}
