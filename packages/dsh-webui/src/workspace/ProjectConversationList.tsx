import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';

import {
  IconCloseFill14,
  IconFolderClose16,
  IconSearchOutline16,
  StateDot,
} from '../primitives/index.ts';
import adapterCss from './ProjectConversationList.module.css';
import css from './WorkspaceBrowser.module.css';
import rowCss from './rows/Rows.module.css';

export interface SidebarProjectNode {
  readonly name: string;
  readonly projectId: string;
}

export interface SidebarConversationNode {
  readonly blank: boolean;
  readonly sessionId: string;
  readonly title: string;
  readonly updatedAt: number;
}

export type SidebarProjectListStatus = 'error' | 'loading' | 'ready';

export interface ProjectConversationListProps {
  readonly conversations: readonly SidebarConversationNode[];
  readonly projectError: string | null;
  readonly projectStatus: SidebarProjectListStatus;
  readonly projects: readonly SidebarProjectNode[];
  readonly runningSessionId: string | null;
  readonly selectedProjectId: string | null;
  readonly selectedSessionId: string | null;
  readonly wide: boolean;
  expandSidebar(): void;
  onOpenProject(projectId: string): void;
  onOpenSession(sessionId: string): void;
  onRetryProjects(): void;
}

/** Project navigation and durable DSH conversations for the AI-first sidebar. */
export function ProjectConversationList({
  conversations,
  projectError,
  projectStatus,
  projects,
  runningSessionId,
  selectedProjectId,
  selectedSessionId,
  wide,
  expandSidebar,
  onOpenProject,
  onOpenSession,
  onRetryProjects,
}: ProjectConversationListProps) {
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement | null>(null);
  const visibleConversations = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (normalized === '') return conversations;
    return conversations.filter((conversation) =>
      conversation.title.toLocaleLowerCase().includes(normalized),
    );
  }, [conversations, query]);

  useEffect(() => {
    if (wide && searchExpanded) searchInput.current?.focus();
  }, [searchExpanded, wide]);

  if (!wide) {
    return (
      <div className={clsx(css.root, css.rail)}>
        <div className={css.search}>
          <button
            aria-label="搜索对话"
            className={css.searchButton}
            onClick={() => {
              setSearchExpanded(true);
              expandSidebar();
            }}
            type="button"
          >
            <IconSearchOutline16 size={18} />
          </button>
        </div>
        <div className={css.listArea} />
      </div>
    );
  }

  return (
    <nav aria-label="项目与对话" className={clsx(css.root, adapterCss.root)}>
      <section aria-label="项目列表" className={adapterCss.projectSection}>
        <div className={css.sectionHeader}>
          <span className={clsx(css.sectionLabel, css.wide)}>项目</span>
        </div>
        <ListViewport className={adapterCss.projectList}>
          {projectStatus === 'loading' && <ListStatus>正在加载项目…</ListStatus>}
          {projectStatus === 'error' && (
            <div className={adapterCss.errorState} role="alert">
              <span>项目加载失败</span>
              {projectError !== null && (
                <span className={adapterCss.errorDetail}>{projectError}</span>
              )}
              <button className={adapterCss.retry} onClick={onRetryProjects} type="button">
                重试
              </button>
            </div>
          )}
          {projectStatus === 'ready' && projects.length === 0 && <ListStatus>暂无项目</ListStatus>}
          {projectStatus === 'ready' &&
            projects.map((project) => {
              const selected = project.projectId === selectedProjectId;
              return (
                <button
                  aria-current={selected ? 'page' : undefined}
                  aria-label={`打开项目：${project.name}`}
                  className={clsx(
                    rowCss.projectRow,
                    adapterCss.rowButton,
                    selected && rowCss.selected,
                  )}
                  key={project.projectId}
                  onClick={() => {
                    onOpenProject(project.projectId);
                  }}
                  type="button"
                >
                  <span className={clsx(rowCss.slot, selected && rowCss.folderActive)}>
                    <IconFolderClose16 size={16} />
                  </span>
                  <span className={rowCss.title}>{project.name}</span>
                </button>
              );
            })}
        </ListViewport>
      </section>

      <section aria-label="对话列表" className={adapterCss.conversationSection}>
        <div className={css.sectionHeader}>
          <span
            className={clsx(css.sectionLabel, css.wide, searchExpanded && css.sectionLabelHidden)}
          >
            对话
          </span>
          <div className={clsx(css.searchSlot, searchExpanded && css.searchSlotExpanded)}>
            <div className={clsx(css.search, searchExpanded && css.searchExpanded)}>
              <button
                aria-expanded={searchExpanded}
                aria-label="搜索对话"
                className={css.searchButton}
                onClick={() => {
                  setSearchExpanded(true);
                }}
                type="button"
              >
                <IconSearchOutline16 size={searchExpanded ? 11 : 14} />
              </button>
              <input
                aria-label="搜索对话"
                className={css.searchInput}
                onChange={(event) => {
                  setQuery(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  setQuery('');
                  setSearchExpanded(false);
                }}
                placeholder="搜索对话…"
                ref={searchInput}
                tabIndex={searchExpanded ? 0 : -1}
                type="text"
                value={query}
              />
              {searchExpanded && (
                <button
                  aria-label="清除搜索"
                  className={css.clearButton}
                  onClick={() => {
                    setQuery('');
                    setSearchExpanded(false);
                  }}
                  type="button"
                >
                  <IconCloseFill14 />
                </button>
              )}
            </div>
          </div>
        </div>
        <ListViewport>
          {visibleConversations.map((conversation) => {
            const running = conversation.sessionId === runningSessionId;
            const selected = conversation.sessionId === selectedSessionId;
            const title = conversation.blank ? '新对话' : conversation.title;
            return (
              <button
                aria-current={selected ? 'page' : undefined}
                aria-label={`打开对话：${title}`}
                className={clsx(
                  rowCss.sessionRow,
                  adapterCss.rowButton,
                  adapterCss.rowNoActions,
                  !running && rowCss.flatSessionRowWithoutStatus,
                  selected && rowCss.selected,
                )}
                key={conversation.sessionId}
                onClick={() => {
                  onOpenSession(conversation.sessionId);
                }}
                type="button"
              >
                {running && (
                  <span className={rowCss.slot}>
                    <StateDot state="ongoing" />
                  </span>
                )}
                <span className={rowCss.title}>{title}</span>
                {!conversation.blank && (
                  <span className={rowCss.time}>{relativeTime(conversation.updatedAt)}</span>
                )}
              </button>
            );
          })}
          {visibleConversations.length === 0 && <ListStatus>没有匹配的对话</ListStatus>}
        </ListViewport>
      </section>
    </nav>
  );
}

function ListViewport({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <div className={css.listArea}>
      <div className={clsx(css.treeBody, css.wide)}>
        <div className={clsx(css.list, className)}>{children}</div>
        <span className={css.fade} />
      </div>
    </div>
  );
}

function ListStatus({ children }: { readonly children: ReactNode }) {
  return (
    <div className={adapterCss.empty} role="status">
      {children}
    </div>
  );
}

function relativeTime(timestamp: number): string {
  const elapsed = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${String(minutes)}分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)}小时`;
  return `${String(Math.floor(hours / 24))}天`;
}
