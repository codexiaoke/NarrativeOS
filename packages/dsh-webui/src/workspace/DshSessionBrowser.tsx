import { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  IconCloseFill14,
  IconArchiveOutline20,
  IconBranchOutline16,
  IconFolderClose16,
  IconFolderOpen16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconPlusOutline16,
  IconProjectAddOutline16,
  IconSearchOutline16,
  IconTrashOutline16,
  IconTriangleRightFill14,
  StateDot,
  Button,
  Menu,
  Modal,
} from '../primitives/index.ts';
import css from './WorkspaceBrowser.module.css';
import rowCss from './rows/Rows.module.css';

export interface DshSessionBrowserProps {
  wide: boolean;
  expandSidebar(): void;
  workspaces: readonly DshWorkspaceNode[];
  sessions: readonly DshSessionNode[];
  selectedSessionId: string | null;
  selectedWorkspaceId: string | null;
  runningSessionId: string | null;
  onOpenSession(sessionId: string): void;
  onNewSession(workspaceId?: string): void;
  onPickWorkspace(): void;
  onRenameWorkspace(workspaceId: string, title: string): Promise<void>;
  onDeleteWorkspace(workspaceId: string): Promise<void>;
  onMoveWorkspace(workspaceId: string, beforeWorkspaceId: string | null): Promise<void>;
  onRenameSession(sessionId: string, title: string): Promise<void>;
  onArchiveSession(sessionId: string): Promise<void>;
  onForkSession(sessionId: string): Promise<void>;
}

export interface DshWorkspaceNode {
  workspaceId: string;
  title: string;
  path: string;
  sessionIds: readonly string[];
  kind: 'local' | 'ungrouped';
}

export interface DshSessionNode {
  sessionId: string;
  workspaceId: string;
  title: string;
  updatedAt: number;
  blank: boolean;
}

/** DSH WorkspaceBrowser/Rows presentation adapted to the single NarrativeOS terminal session. */
export function DshSessionBrowser({
  wide,
  expandSidebar,
  workspaces,
  sessions,
  selectedSessionId,
  selectedWorkspaceId,
  runningSessionId,
  onOpenSession,
  onNewSession,
  onPickWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onMoveWorkspace,
  onRenameSession,
  onArchiveSession,
  onForkSession,
}: DshSessionBrowserProps) {
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsedWorkspaceIds, setCollapsedWorkspaceIds] = useState<readonly string[]>([]);
  const [workspaceMenuId, setWorkspaceMenuId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<DshWorkspaceNode | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DshWorkspaceNode | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [sessionMenuId, setSessionMenuId] = useState<string | null>(null);
  const [sessionRenameTarget, setSessionRenameTarget] = useState<DshSessionNode | null>(null);
  const [sessionRenameDraft, setSessionRenameDraft] = useState('');
  const [sessionRenameError, setSessionRenameError] = useState<string | null>(null);
  const [sessionRenaming, setSessionRenaming] = useState(false);
  const [sessionActionError, setSessionActionError] = useState<string | null>(null);
  const [draggingWorkspaceId, setDraggingWorkspaceId] = useState<string | null>(null);
  const [workspaceDrop, setWorkspaceDrop] = useState<{
    workspaceId: string;
    half: 'before' | 'after';
  } | null>(null);
  const composing = useRef(false);
  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (normalized.length === 0) return sessions;
    return sessions.filter((session) => session.title.toLocaleLowerCase().includes(normalized));
  }, [query, sessions]);
  const visibleById = useMemo(
    () => new Map(visible.map((session) => [session.sessionId, session])),
    [visible],
  );
  const renameTitle = renameDraft.trim();
  const renameDuplicate = workspaces.some(
    (workspace) =>
      workspace.workspaceId !== renameTarget?.workspaceId && workspace.title === renameTitle,
  );
  const renameBlocked =
    renaming ||
    renameTarget === null ||
    renameTitle.length === 0 ||
    renameTitle === renameTarget.title ||
    renameDuplicate;

  const confirmRename = (): void => {
    if (renameBlocked || renameTarget === null) return;
    setRenaming(true);
    setRenameError(null);
    void onRenameWorkspace(renameTarget.workspaceId, renameTitle)
      .then(() => {
        setRenaming(false);
        setRenameTarget(null);
      })
      .catch((error: unknown) => {
        setRenaming(false);
        setRenameError(error instanceof Error ? error.message : String(error));
      });
  };

  const confirmDelete = (): void => {
    if (deleting || deleteTarget === null) return;
    setDeleting(true);
    setDeleteError(null);
    void onDeleteWorkspace(deleteTarget.workspaceId)
      .then(() => {
        setDeleting(false);
        setDeleteTarget(null);
      })
      .catch((error: unknown) => {
        setDeleting(false);
        setDeleteError(error instanceof Error ? error.message : String(error));
      });
  };

  const confirmSessionRename = (): void => {
    const title = sessionRenameDraft.trim();
    if (sessionRenaming || sessionRenameTarget === null || title.length === 0) return;
    setSessionRenaming(true);
    setSessionRenameError(null);
    void onRenameSession(sessionRenameTarget.sessionId, title)
      .then(() => {
        setSessionRenaming(false);
        setSessionRenameTarget(null);
      })
      .catch((error: unknown) => {
        setSessionRenaming(false);
        setSessionRenameError(error instanceof Error ? error.message : String(error));
      });
  };

  if (!wide) {
    return (
      <div className={clsx(css.root, css.rail)}>
        <div className={css.sectionHeader}>
          <div className={css.headerActions}>
            <button
              type="button"
              className={css.iconButton}
              aria-label="添加工作区"
              onClick={onPickWorkspace}
            >
              <IconProjectAddOutline16 size={18} />
            </button>
          </div>
        </div>
        <div className={css.search}>
          <button
            type="button"
            className={css.searchButton}
            aria-label="搜索会话"
            onClick={expandSidebar}
          >
            <IconSearchOutline16 size={18} />
          </button>
        </div>
        <div className={css.listArea} />
      </div>
    );
  }

  return (
    <div className={css.root}>
      <div className={css.sectionHeader}>
        <span
          className={clsx(css.sectionLabel, css.wide, searchExpanded && css.sectionLabelHidden)}
        >
          会话
        </span>
        <div className={clsx(css.searchSlot, searchExpanded && css.searchSlotExpanded)}>
          <div className={clsx(css.search, searchExpanded && css.searchExpanded)}>
            <button
              type="button"
              className={css.searchButton}
              aria-label="搜索会话"
              aria-expanded={searchExpanded}
              onClick={() => {
                setSearchExpanded(true);
              }}
            >
              <IconSearchOutline16 size={searchExpanded ? 11 : 14} />
            </button>
            <input
              className={css.searchInput}
              type="text"
              placeholder="搜索会话…"
              tabIndex={searchExpanded ? 0 : -1}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                setQuery('');
                setSearchExpanded(false);
              }}
            />
            {searchExpanded && (
              <button
                type="button"
                className={css.clearButton}
                aria-label="清除搜索"
                onClick={() => {
                  setQuery('');
                  setSearchExpanded(false);
                }}
              >
                <IconCloseFill14 />
              </button>
            )}
          </div>
        </div>
        <div className={clsx(css.headerActions, searchExpanded && css.headerActionsHidden)}>
          <button
            type="button"
            className={css.iconButton}
            aria-label="添加工作区"
            onClick={onPickWorkspace}
          >
            <IconProjectAddOutline16 />
          </button>
        </div>
      </div>
      <div className={css.listArea}>
        <div className={clsx(css.treeBody, css.wide)}>
          <div className={css.list} role="tree" aria-label="会话">
            {workspaces.map((workspace) => {
              const manageable = workspace.kind === 'local';
              const workspaceSessions = workspace.sessionIds
                .map((sessionId) => visibleById.get(sessionId))
                .filter((session): session is DshSessionNode => session !== undefined);
              if (query.trim().length > 0 && workspaceSessions.length === 0) return null;
              const expanded = !collapsedWorkspaceIds.includes(workspace.workspaceId);
              const containsCurrent = workspace.workspaceId === selectedWorkspaceId;
              return (
                <div
                  className={clsx(
                    css.groupSection,
                    workspaceDrop?.workspaceId === workspace.workspaceId &&
                      workspaceDrop.half === 'before' &&
                      css.workspaceDropBefore,
                    workspaceDrop?.workspaceId === workspace.workspaceId &&
                      workspaceDrop.half === 'after' &&
                      css.workspaceDropAfter,
                  )}
                  key={workspace.workspaceId}
                  onDragOver={(event) => {
                    if (!manageable) return;
                    if (
                      draggingWorkspaceId === null ||
                      draggingWorkspaceId === workspace.workspaceId
                    )
                      return;
                    event.preventDefault();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    const half =
                      event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
                    setWorkspaceDrop({ workspaceId: workspace.workspaceId, half });
                  }}
                  onDrop={(event) => {
                    if (draggingWorkspaceId === null || workspaceDrop === null) return;
                    event.preventDefault();
                    const remaining = workspaces.filter(
                      (candidate) =>
                        candidate.kind === 'local' && candidate.workspaceId !== draggingWorkspaceId,
                    );
                    const targetIndex = remaining.findIndex(
                      (candidate) => candidate.workspaceId === workspace.workspaceId,
                    );
                    const beforeWorkspaceId =
                      workspaceDrop.half === 'before'
                        ? workspace.workspaceId
                        : (remaining[targetIndex + 1]?.workspaceId ?? null);
                    setDraggingWorkspaceId(null);
                    setWorkspaceDrop(null);
                    void onMoveWorkspace(draggingWorkspaceId, beforeWorkspaceId);
                  }}
                >
                  <div
                    className={clsx(
                      rowCss.projectRow,
                      workspaceMenuId === workspace.workspaceId && rowCss.menuOpen,
                    )}
                    role="treeitem"
                    aria-expanded={expanded}
                    tabIndex={0}
                    title={workspace.path}
                    draggable={manageable}
                    onDragStart={(event) => {
                      if (!manageable) return;
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', workspace.workspaceId);
                      setDraggingWorkspaceId(workspace.workspaceId);
                    }}
                    onDragEnd={() => {
                      setDraggingWorkspaceId(null);
                      setWorkspaceDrop(null);
                    }}
                    onClick={() => {
                      setCollapsedWorkspaceIds((current) =>
                        expanded
                          ? [...current, workspace.workspaceId]
                          : current.filter((id) => id !== workspace.workspaceId),
                      );
                    }}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      setCollapsedWorkspaceIds((current) =>
                        expanded
                          ? [...current, workspace.workspaceId]
                          : current.filter((id) => id !== workspace.workspaceId),
                      );
                    }}
                  >
                    <span
                      className={clsx(
                        rowCss.slot,
                        rowCss.folder,
                        containsCurrent && rowCss.folderActive,
                      )}
                    >
                      {expanded ? <IconFolderOpen16 /> : <IconFolderClose16 />}
                    </span>
                    <span className={clsx(rowCss.slot, rowCss.chevron)}>
                      <IconTriangleRightFill14
                        className={clsx(rowCss.arrow, expanded && rowCss.arrowOpen)}
                      />
                    </span>
                    <span className={rowCss.projectText}>
                      <span className={rowCss.title}>{workspace.title}</span>
                    </span>
                    <span className={rowCss.rowActions}>
                      {manageable && (
                        <Menu
                          open={workspaceMenuId === workspace.workspaceId}
                          onClose={() => {
                            setWorkspaceMenuId(null);
                          }}
                          items={[
                            { id: 'rename', label: '重命名', icon: <IconEditOutline16 /> },
                            {
                              id: 'delete',
                              label: '删除工作区',
                              icon: <IconTrashOutline16 />,
                              danger: true,
                            },
                          ]}
                          onSelect={(id) => {
                            setWorkspaceMenuId(null);
                            if (id === 'rename') {
                              setRenameTarget(workspace);
                              setRenameDraft(workspace.title);
                              setRenameError(null);
                            }
                            if (id === 'delete') {
                              setDeleteTarget(workspace);
                              setDeleteError(null);
                            }
                          }}
                          portal
                          closeOnPointerLeave
                          anchor={
                            <button
                              type="button"
                              className={rowCss.iconButton}
                              aria-label={`${workspace.title} 工作区操作`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setWorkspaceMenuId((current) =>
                                  current === workspace.workspaceId ? null : workspace.workspaceId,
                                );
                              }}
                            >
                              <IconEllipsisOutline16 />
                            </button>
                          }
                        />
                      )}
                      {manageable && (
                        <button
                          type="button"
                          className={rowCss.iconButton}
                          aria-label={`在 ${workspace.title} 中新建会话`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onNewSession(workspace.workspaceId);
                          }}
                        >
                          <IconPlusOutline16 />
                        </button>
                      )}
                    </span>
                  </div>
                  {expanded &&
                    workspaceSessions.map((session) => (
                      <div
                        className={clsx(
                          rowCss.sessionRow,
                          session.sessionId === selectedSessionId && rowCss.selected,
                          sessionMenuId === session.sessionId && rowCss.menuOpen,
                        )}
                        role="treeitem"
                        aria-selected={session.sessionId === selectedSessionId}
                        key={session.sessionId}
                        tabIndex={0}
                        onClick={() => {
                          onOpenSession(session.sessionId);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== 'Enter' && event.key !== ' ') return;
                          event.preventDefault();
                          onOpenSession(session.sessionId);
                        }}
                      >
                        <span className={rowCss.slot}>
                          {session.sessionId === runningSessionId && <StateDot state="ongoing" />}
                        </span>
                        <span className={rowCss.title}>
                          {session.blank ? '新会话' : session.title}
                        </span>
                        {!session.blank && (
                          <span className={rowCss.time}>{relativeTime(session.updatedAt)}</span>
                        )}
                        {!session.blank && (
                          <span className={rowCss.rowActions}>
                            <Menu
                              open={sessionMenuId === session.sessionId}
                              onClose={() => {
                                setSessionMenuId(null);
                              }}
                              items={[
                                { id: 'rename', label: '重命名', icon: <IconEditOutline16 /> },
                                { id: 'fork', label: '分支会话', icon: <IconBranchOutline16 /> },
                                {
                                  id: 'archive',
                                  label: '归档会话',
                                  icon: <IconArchiveOutline20 size={16} />,
                                },
                              ]}
                              onSelect={(id) => {
                                setSessionMenuId(null);
                                if (id === 'rename') {
                                  setSessionRenameTarget(session);
                                  setSessionRenameDraft(session.title);
                                  setSessionRenameError(null);
                                }
                                if (id === 'fork') {
                                  setSessionActionError(null);
                                  void onForkSession(session.sessionId).catch((error: unknown) => {
                                    setSessionActionError(
                                      error instanceof Error ? error.message : String(error),
                                    );
                                  });
                                }
                                if (id === 'archive') {
                                  setSessionActionError(null);
                                  void onArchiveSession(session.sessionId).catch(
                                    (error: unknown) => {
                                      setSessionActionError(
                                        error instanceof Error ? error.message : String(error),
                                      );
                                    },
                                  );
                                }
                              }}
                              portal
                              closeOnPointerLeave
                              anchor={
                                <button
                                  type="button"
                                  className={rowCss.iconButton}
                                  aria-label={`${session.title} 会话操作`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setSessionMenuId((current) =>
                                      current === session.sessionId ? null : session.sessionId,
                                    );
                                  }}
                                >
                                  <IconEllipsisOutline16 />
                                </button>
                              }
                            />
                          </span>
                        )}
                      </div>
                    ))}
                </div>
              );
            })}
            {visible.length === 0 && <div className={css.empty}>没有匹配的会话</div>}
            {sessionActionError !== null && (
              <div className={css.searchWarning} role="alert">
                {sessionActionError}
              </div>
            )}
          </div>
          <span className={css.fade} />
        </div>
      </div>
      <Modal
        open={sessionRenameTarget !== null}
        onClose={() => {
          if (!sessionRenaming) setSessionRenameTarget(null);
        }}
        closeLabel="关闭"
        title="重命名会话"
        footer={
          <>
            <Button
              variant="outline"
              disabled={sessionRenaming}
              onClick={() => {
                setSessionRenameTarget(null);
              }}
            >
              取消
            </Button>
            <Button
              variant="primary"
              disabled={sessionRenaming || sessionRenameDraft.trim().length === 0}
              onClick={confirmSessionRename}
            >
              重命名
            </Button>
          </>
        }
      >
        <input
          className={css.renameInput}
          value={sessionRenameDraft}
          aria-label="会话名称"
          autoFocus
          disabled={sessionRenaming}
          onFocus={(event) => {
            event.target.select();
          }}
          onChange={(event) => {
            setSessionRenameDraft(event.target.value);
            setSessionRenameError(null);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || composing.current) return;
            event.preventDefault();
            confirmSessionRename();
          }}
        />
        {sessionRenameError !== null && (
          <div className={css.renameError} role="alert">
            {sessionRenameError}
          </div>
        )}
      </Modal>
      <Modal
        open={renameTarget !== null}
        onClose={() => {
          if (!renaming) setRenameTarget(null);
        }}
        closeLabel="关闭"
        title="重命名工作区"
        footer={
          <>
            <Button
              variant="outline"
              disabled={renaming}
              onClick={() => {
                setRenameTarget(null);
              }}
            >
              取消
            </Button>
            <Button variant="primary" disabled={renameBlocked} onClick={confirmRename}>
              重命名
            </Button>
          </>
        }
      >
        <input
          className={css.renameInput}
          value={renameDraft}
          aria-label="工作区名称"
          autoFocus
          disabled={renaming}
          onFocus={(event) => {
            event.target.select();
          }}
          onChange={(event) => {
            setRenameDraft(event.target.value);
            setRenameError(null);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || composing.current) return;
            event.preventDefault();
            confirmRename();
          }}
        />
        {renameDuplicate && (
          <div className={css.renameError} role="alert">
            已存在同名工作区。
          </div>
        )}
        {renameError !== null && (
          <div className={css.renameError} role="alert">
            {renameError}
          </div>
        )}
      </Modal>
      <Modal
        open={deleteTarget !== null}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        closeLabel="关闭"
        title="删除工作区"
        {...(deleteTarget === null
          ? {}
          : {
              description: `仅移除“${deleteTarget.title}”的工作区登记，不会删除本地目录或 DSH 会话文件。`,
            })}
        footer={
          <>
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => {
                setDeleteTarget(null);
              }}
            >
              取消
            </Button>
            <Button
              variant="outline"
              className={css.deleteAction}
              disabled={deleting}
              onClick={confirmDelete}
            >
              删除工作区
            </Button>
          </>
        }
      >
        {deleting && (
          <div className={css.deleteStatus} role="status">
            正在删除工作区登记…
          </div>
        )}
        {deleteError !== null && (
          <div className={css.renameError} role="alert">
            {deleteError}
          </div>
        )}
      </Modal>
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
  const days = Math.floor(hours / 24);
  return `${String(days)}天`;
}
