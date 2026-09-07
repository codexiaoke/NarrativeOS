import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';

import {
  IconCloseFill14,
  IconFolderOpen16,
  IconPlusOutline16,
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
  readonly projectId: string | null;
  readonly sessionId: string;
  readonly title: string;
  readonly updatedAt: number;
}

export type SidebarProjectListStatus = 'error' | 'loading' | 'ready';

export interface ProjectConversationListProps {
  readonly presentation?: 'tree' | 'projects';
  readonly conversations: readonly SidebarConversationNode[];
  readonly projectError: string | null;
  readonly projectStatus: SidebarProjectListStatus;
  readonly projects: readonly SidebarProjectNode[];
  readonly runningSessions: Readonly<Record<string, boolean>>;
  readonly selectedProjectId: string | null;
  readonly selectedSessionId: string | null;
  readonly wide: boolean;
  expandSidebar(): void;
  onOpenProject(projectId: string | null): void;
  onOpenSession(sessionId: string, projectId: string | null): void;
  onRequestCreate(): void;
  onRetryProjects(): void;
}

/** Project navigation and durable DSH conversations for the AI-first sidebar. */
export function ProjectConversationList({
  presentation = 'tree',
  conversations,
  projectError,
  projectStatus,
  projects,
  runningSessions,
  selectedProjectId,
  selectedSessionId,
  wide,
  expandSidebar,
  onOpenProject,
  onOpenSession,
  onRequestCreate,
  onRetryProjects,
}: ProjectConversationListProps) {
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement | null>(null);
  const groupedContent = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const projectIds = new Set(projects.map((project) => project.projectId));
    const matchesConversation = (conversation: SidebarConversationNode): boolean =>
      normalized === '' || conversation.title.toLocaleLowerCase().includes(normalized);
    const groups = projects
      .map((project) => {
        const projectConversations = conversations.filter(
          (conversation) => conversation.projectId === project.projectId,
        );
        const projectMatches = project.name.toLocaleLowerCase().includes(normalized);
        const visible =
          normalized === '' || projectMatches
            ? projectConversations
            : projectConversations.filter(matchesConversation);
        return {
          conversations: visible,
          project,
          visible: normalized === '' || projectMatches || visible.length > 0,
        };
      })
      .filter((group) => group.visible);
    const ungrouped = conversations.filter(
      (conversation) =>
        (conversation.projectId === null || !projectIds.has(conversation.projectId)) &&
        matchesConversation(conversation),
    );
    const otherVisible = normalized === '' || '其他'.includes(normalized) || ungrouped.length > 0;
    return { groups, otherVisible, ungrouped };
  }, [conversations, projects, query]);
  const selectedConversationProjectId = useMemo(() => {
    const selected = conversations.find(
      (conversation) => conversation.sessionId === selectedSessionId,
    );
    if (selected === undefined) return undefined;
    return selected.projectId !== null &&
      projects.some((project) => project.projectId === selected.projectId)
      ? selected.projectId
      : null;
  }, [conversations, projects, selectedSessionId]);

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
      {presentation === 'projects' ? (
        <>
          <div className={adapterCss.projectsHeading}>
            <strong>
              项目 <small>{projects.length}</small>
            </strong>
            <button type="button" onClick={onRequestCreate} aria-label="新建项目">
              <IconPlusOutline16 size={14} />
              新项目
            </button>
          </div>
          <div className={adapterCss.projectSearch}>
            <IconSearchOutline16 size={16} />
            <input
              ref={searchInput}
              aria-label="搜索对话"
              placeholder="搜索项目或对话…"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </>
      ) : (
        <div className={css.sectionHeader}>
          <span
            className={clsx(css.sectionLabel, css.wide, searchExpanded && css.sectionLabelHidden)}
          >
            项目与对话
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
                placeholder="搜索项目或对话…"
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
          <div className={clsx(css.headerActions, searchExpanded && css.headerActionsHidden)}>
            <button
              aria-label="新建项目"
              className={css.iconButton}
              onClick={onRequestCreate}
              title="新建项目"
              type="button"
            >
              <IconPlusOutline16 size={14} />
            </button>
          </div>
        </div>
      )}
      <ListViewport>
        <div aria-label="项目树" className={adapterCss.tree}>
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
          {projectStatus === 'ready' && projects.length === 0 && (
            <div className={adapterCss.emptyState}>
              <ListStatus>暂无项目</ListStatus>
              <button className={adapterCss.create} onClick={onRequestCreate} type="button">
                创建第一个项目
              </button>
            </div>
          )}
          {projectStatus === 'ready' &&
            groupedContent.groups.length > 0 &&
            groupedContent.groups.map(({ conversations: projectConversations, project }) => {
              const projectSelected = project.projectId === selectedProjectId;
              const projectRowSelected =
                projectSelected && selectedConversationProjectId !== project.projectId;
              return (
                <ConversationGroup
                  key={project.projectId}
                  presentation={presentation}
                  name={project.name}
                  projectId={project.projectId}
                  conversations={projectConversations}
                  projectSelected={projectSelected}
                  rowSelected={projectRowSelected}
                  selectedSessionId={selectedSessionId}
                  runningSessions={runningSessions}
                  query={query}
                  onOpenProject={onOpenProject}
                  onOpenSession={onOpenSession}
                />
              );
            })}
          {groupedContent.otherVisible && (
            <ConversationGroup
              name="其他"
              projectId={null}
              conversations={groupedContent.ungrouped}
              projectSelected={selectedProjectId === null}
              rowSelected={selectedProjectId === null && selectedConversationProjectId !== null}
              selectedSessionId={selectedSessionId}
              runningSessions={runningSessions}
              query={query}
              onOpenProject={onOpenProject}
              onOpenSession={onOpenSession}
            />
          )}
          {query.trim() !== '' &&
            groupedContent.groups.length === 0 &&
            !groupedContent.otherVisible && <ListStatus>没有匹配的项目或对话</ListStatus>}
        </div>
      </ListViewport>
    </nav>
  );
}

const CONVERSATION_PAGE_SIZE = 5;

function ConversationGroup({
  presentation = 'tree',
  name,
  projectId,
  conversations,
  projectSelected,
  rowSelected,
  selectedSessionId,
  runningSessions,
  query,
  onOpenProject,
  onOpenSession,
}: {
  presentation?: 'tree' | 'projects';
  name: string;
  projectId: string | null;
  conversations: readonly SidebarConversationNode[];
  projectSelected: boolean;
  rowSelected: boolean;
  selectedSessionId: string | null;
  runningSessions: Readonly<Record<string, boolean>>;
  query: string;
  onOpenProject: ProjectConversationListProps['onOpenProject'];
  onOpenSession: ProjectConversationListProps['onOpenSession'];
}) {
  const listId = useId();
  const sorted = useMemo(
    () => [...conversations].sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations],
  );
  const selectedIndex = sorted.findIndex((item) => item.sessionId === selectedSessionId);
  const initialCount = Math.max(
    CONVERSATION_PAGE_SIZE,
    Math.ceil((selectedIndex + 1) / CONVERSATION_PAGE_SIZE) * CONVERSATION_PAGE_SIZE,
  );
  const search = query.trim().toLocaleLowerCase();
  const activeSession = selectedIndex >= 0 ? selectedSessionId : null;
  const [view, setView] = useState({
    selection: activeSession,
    search,
    expanded: selectedIndex >= 0,
    count: initialCount,
  });
  // Reveal an externally selected/new conversation, but let the user collapse its group afterwards.
  if (view.selection !== activeSession || view.search !== search) {
    setView({
      selection: activeSession,
      search,
      expanded: selectedIndex >= 0 || view.expanded,
      count: view.search !== search ? CONVERSATION_PAGE_SIZE : Math.max(view.count, initialCount),
    });
  }
  const expanded = search !== '' || view.expanded;
  const visibleCount = Math.max(view.count, initialCount);
  const remaining = Math.max(0, sorted.length - visibleCount);
  const label = projectId === null ? '打开分组：其他' : `打开项目：${name}`;
  return (
    <section aria-label={projectId === null ? name : `项目：${name}`} className={adapterCss.group}>
      <button
        aria-current={rowSelected ? 'page' : undefined}
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={listId}
        className={clsx(
          rowCss.projectRow,
          adapterCss.rowButton,
          rowSelected && rowCss.selected,
          presentation === 'projects' && adapterCss.projectCard,
        )}
        data-project-active={projectSelected || undefined}
        onClick={() => {
          if (search) {
            onOpenProject(projectId);
            return;
          }
          setView((current) => ({ ...current, expanded: !projectSelected || !expanded }));
          if (!projectSelected || !expanded) onOpenProject(projectId);
        }}
        type="button"
      >
        <span className={clsx(rowCss.slot, projectSelected && rowCss.folderActive)}>
          <IconFolderOpen16 size={16} />
        </span>
        <span className={presentation === 'projects' ? adapterCss.projectCopy : rowCss.title}>
          <span>{name}</span>
          {presentation === 'projects' && (
            <small>
              {sorted.some((item) => runningSessions[item.sessionId])
                ? 'Agent 正在工作'
                : `${sorted.length} 个对话`}
            </small>
          )}
        </span>
        {presentation !== 'projects' && <span className={adapterCss.count}>{sorted.length}</span>}
        <svg
          className={adapterCss.chevron}
          data-expanded={expanded}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m6 4 4 4-4 4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {expanded && (
        <div
          id={listId}
          aria-label={projectId === null ? '其他对话' : `${name}的对话`}
          className={adapterCss.children}
        >
          {sorted
            .slice(0, view.count)
            .map((conversation) =>
              renderConversationRow(
                conversation,
                projectId,
                runningSessions,
                selectedSessionId,
                onOpenSession,
              ),
            )}
          {sorted.length === 0 && <ListStatus>暂无会话</ListStatus>}
          {remaining > 0 && (
            <button
              className={adapterCss.loadMore}
              type="button"
              aria-label={`显示${name}的更多会话，还剩 ${remaining} 条`}
              onClick={() =>
                setView((current) => ({
                  ...current,
                  count: visibleCount + CONVERSATION_PAGE_SIZE,
                }))
              }
            >
              <span className={adapterCss.ellipsis} aria-hidden="true">
                …
              </span>
              <span>更多会话</span>
              <span className={adapterCss.remaining}>{remaining}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function renderConversationRow(
  conversation: SidebarConversationNode,
  projectId: string | null,
  runningSessions: Readonly<Record<string, boolean>>,
  selectedSessionId: string | null,
  onOpenSession: (sessionId: string, projectId: string | null) => void,
): ReactNode {
  const running = runningSessions[conversation.sessionId] === true;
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
        onOpenSession(conversation.sessionId, projectId);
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
