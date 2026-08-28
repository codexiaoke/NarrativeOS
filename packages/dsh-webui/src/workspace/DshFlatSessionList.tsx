import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';

import { IconCloseFill14, IconSearchOutline16, StateDot } from '../primitives/index.ts';
import adapterCss from './DshFlatSessionList.module.css';
import css from './WorkspaceBrowser.module.css';
import rowCss from './rows/Rows.module.css';

export interface DshFlatSessionNode {
  readonly blank: boolean;
  readonly sessionId: string;
  readonly title: string;
  readonly updatedAt: number;
}

export interface DshFlatSessionListProps {
  readonly wide: boolean;
  readonly sessions: readonly DshFlatSessionNode[];
  readonly selectedSessionId: string | null;
  readonly runningSessionId: string | null;
  expandSidebar(): void;
  onOpenSession(sessionId: string): void;
}

/** Official DSH flat-session browser adapted to NarrativeOS' ungrouped creative sessions. */
export function DshFlatSessionList({
  wide,
  sessions,
  selectedSessionId,
  runningSessionId,
  expandSidebar,
  onOpenSession,
}: DshFlatSessionListProps) {
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement | null>(null);
  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (normalized === '') return sessions;
    return sessions.filter((session) => session.title.toLocaleLowerCase().includes(normalized));
  }, [query, sessions]);

  useEffect(() => {
    if (wide && searchExpanded) searchInput.current?.focus();
  }, [searchExpanded, wide]);

  if (!wide) {
    return (
      <div className={clsx(css.root, css.rail)}>
        <div className={css.search}>
          <button
            aria-label="搜索会话"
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
    <nav aria-label="创作会话" className={css.root}>
      <div className={css.sectionHeader}>
        <span
          className={clsx(css.sectionLabel, css.wide, searchExpanded && css.sectionLabelHidden)}
        >
          会话
        </span>
        <div className={clsx(css.searchSlot, searchExpanded && css.searchSlotExpanded)}>
          <div className={clsx(css.search, searchExpanded && css.searchExpanded)}>
            <button
              aria-expanded={searchExpanded}
              aria-label="搜索会话"
              className={css.searchButton}
              onClick={() => {
                setSearchExpanded(true);
              }}
              type="button"
            >
              <IconSearchOutline16 size={searchExpanded ? 11 : 14} />
            </button>
            <input
              aria-label="搜索创作会话"
              className={css.searchInput}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                setQuery('');
                setSearchExpanded(false);
              }}
              placeholder="搜索会话…"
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
      <div className={css.listArea}>
        <div className={clsx(css.treeBody, css.wide)}>
          <div aria-label="会话" className={css.list} role="tree">
            {visible.map((session) => {
              const running = session.sessionId === runningSessionId;
              const selected = session.sessionId === selectedSessionId;
              return (
                <div
                  aria-label={session.blank ? '新创作' : session.title}
                  aria-selected={selected}
                  className={clsx(
                    rowCss.sessionRow,
                    adapterCss.rowNoActions,
                    !running && rowCss.flatSessionRowWithoutStatus,
                    selected && rowCss.selected,
                  )}
                  key={session.sessionId}
                  onClick={() => {
                    onOpenSession(session.sessionId);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    onOpenSession(session.sessionId);
                  }}
                  role="treeitem"
                  tabIndex={0}
                >
                  {running && (
                    <span className={rowCss.slot}>
                      <StateDot state="ongoing" />
                    </span>
                  )}
                  <span className={rowCss.title}>{session.blank ? '新创作' : session.title}</span>
                  {!session.blank && (
                    <span className={rowCss.time}>{relativeTime(session.updatedAt)}</span>
                  )}
                </div>
              );
            })}
            {visible.length === 0 && <div className={adapterCss.empty}>没有匹配的会话</div>}
          </div>
          <span className={css.fade} />
        </div>
      </div>
    </nav>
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
