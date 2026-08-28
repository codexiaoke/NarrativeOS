import { useEffect, useMemo, useRef } from 'react';
import type { RuntimeCommandDescriptor } from '@narrativeos/runtime-contracts';
import clsx from 'clsx';
import css from './CommandMenu.module.css';

export interface DshCommandMenuProps {
  activeIndex: number;
  commands: readonly RuntimeCommandDescriptor[];
  error?: string | null;
  loading: boolean;
  open: boolean;
  query: string;
  onHighlight(index: number): void;
  onRetry?(): void;
  onSelect(command: RuntimeCommandDescriptor): void;
}

/** Renderer-neutral slash menu copied from DSH's composer overlay geometry. */
export function DshCommandMenu({
  activeIndex,
  commands,
  error = null,
  loading,
  open,
  query,
  onHighlight,
  onRetry,
  onSelect,
}: DshCommandMenuProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const normalized = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      commands.filter(
        (command) =>
          normalized.length === 0 ||
          command.name.toLowerCase().includes(normalized) ||
          command.description.toLowerCase().includes(normalized),
      ),
    [commands, normalized],
  );

  useEffect(() => {
    if (!open) return;
    cardRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  return (
    <div aria-label="命令" className={css.card} ref={cardRef} role="listbox">
      {loading && <div className={css.status}>正在加载命令…</div>}
      {!loading && error !== null && (
        <div className={css.error} role="alert">
          <span>{error}</span>
          {onRetry !== undefined && (
            <button
              className={css.retry}
              onClick={onRetry}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              type="button"
            >
              重试
            </button>
          )}
        </div>
      )}
      {!loading && error === null && filtered.length === 0 && (
        <div className={css.status}>没有匹配的命令</div>
      )}
      {!loading &&
        error === null &&
        filtered.map((command, index) => (
          <button
            aria-selected={index === activeIndex}
            className={clsx(css.row, index === activeIndex && css.rowActive)}
            key={command.name}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onMouseEnter={() => {
              onHighlight(index);
            }}
            onClick={() => {
              onSelect(command);
            }}
            role="option"
            type="button"
          >
            <span className={css.name}>/{command.name}</span>
            <span className={css.description}>{command.description}</span>
            {command.input !== undefined && <span className={css.hint}>{command.input.hint}</span>}
          </button>
        ))}
    </div>
  );
}

export function filteredCommandCount(
  commands: readonly RuntimeCommandDescriptor[],
  query: string,
): number {
  const normalized = query.trim().toLowerCase();
  return commands.filter(
    (command) =>
      normalized.length === 0 ||
      command.name.toLowerCase().includes(normalized) ||
      command.description.toLowerCase().includes(normalized),
  ).length;
}
