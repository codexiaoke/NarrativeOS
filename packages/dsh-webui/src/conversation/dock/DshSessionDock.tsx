import { useEffect, useId, useState } from 'react';
import type { RuntimeGoalSnapshot, RuntimeTodoItem } from '@narrativeos/runtime-contracts';
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconChevronUpOutline14,
  IconCloseOutline16,
  IconEditOutline16,
  IconGoalOutline16,
  IconPauseOutline16,
  IconPlayOutline16,
  IconTrashOutline16,
  Tooltip,
} from '../../primitives/index.ts';
import css from './SessionDock.module.css';

export interface DshSessionDockProps {
  goal: RuntimeGoalSnapshot | null;
  todos: readonly RuntimeTodoItem[];
  onGoalCommand(command: string): void;
}

/** Official-style Goal and Todo dock over runtime-neutral DSH projections. */
export function DshSessionDock({ goal, todos, onGoalCommand }: DshSessionDockProps) {
  return (
    <>
      <TodoPanel todos={todos} />
      <GoalBar goal={goal} onCommand={onGoalCommand} />
    </>
  );
}

function TodoPanel({ todos }: { todos: readonly RuntimeTodoItem[] }) {
  const [collapsed, setCollapsed] = useState(true);
  if (todos.length === 0) return null;
  const done = todos.filter((item) => item.status === 'completed').length;
  const active = todos.filter((item) => item.status === 'in_progress').length;
  const pending = todos.length - done - active;
  const summary = [
    done > 0 ? `已完成 ${done}` : '',
    active > 0 ? `进行中 ${active}` : '',
    pending > 0 ? `待处理 ${pending}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <section aria-label="任务清单" className={css.todoRoot}>
      <div className={css.todoBody}>
        <button
          aria-expanded={!collapsed}
          className={css.header}
          onClick={() => {
            setCollapsed((value) => !value);
          }}
          type="button"
        >
          <ChecklistGlyph />
          <span className={css.title}>任务清单</span>
          <span className={css.progress}>{summary}</span>
          <span aria-hidden className={css.chevron}>
            {collapsed ? <IconChevronUpOutline14 /> : <IconChevronDownOutline14 />}
          </span>
        </button>
        {!collapsed && (
          <ul className={css.list}>
            {todos.map((item) => (
              <li className={css.todoItem} data-status={item.status} key={item.content}>
                <TodoGlyph status={item.status} />
                <span className={css.content}>{item.content}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function GoalBar({
  goal,
  onCommand,
}: {
  goal: RuntimeGoalSnapshot | null;
  onCommand(command: string): void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  useEffect(() => {
    setEditing(false);
    setDraft(goal?.objective ?? '');
  }, [goal?.id, goal?.objective]);
  if (goal === null || goal.phase === 'complete') return null;
  const phase = { active: '目标进行中', paused: '目标已暂停', blocked: '目标受阻' }[goal.phase];
  if (editing) {
    return (
      <div className={css.goalDock}>
        <div className={css.goalBar}>
          <input
            aria-label="编辑目标"
            autoFocus
            className={css.objectiveInput}
            onChange={(event) => {
              setDraft(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setEditing(false);
              if (event.key === 'Enter' && draft.trim().length > 0) {
                onCommand(`/goal edit ${draft.trim()}`);
                setEditing(false);
              }
            }}
            value={draft}
          />
          <div className={css.actions}>
            <DockButton
              label="保存"
              onClick={() => {
                if (draft.trim().length > 0) onCommand(`/goal edit ${draft.trim()}`);
                setEditing(false);
              }}
            >
              <IconCheckOutline16 size={14} />
            </DockButton>
            <DockButton
              label="取消"
              onClick={() => {
                setEditing(false);
              }}
            >
              <IconCloseOutline16 size={14} />
            </DockButton>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={css.goalDock}>
      <div className={css.goalBar} title={goal.blockedReason?.message}>
        <span className={css.goalGlyph}>
          <IconGoalOutline16 size={14} />
        </span>
        <span className={css.title}>{phase}</span>
        <span className={css.objective}>{goal.objective}</span>
        <div className={css.actions}>
          {goal.phase === 'active' && (
            <DockButton
              label="暂停目标"
              onClick={() => {
                onCommand('/goal pause');
              }}
            >
              <IconPauseOutline16 size={14} />
            </DockButton>
          )}
          {(goal.phase === 'paused' || goal.phase === 'blocked') && (
            <DockButton
              label="继续目标"
              onClick={() => {
                onCommand('/goal resume');
              }}
            >
              <IconPlayOutline16 size={14} />
            </DockButton>
          )}
          <DockButton
            label="编辑目标"
            onClick={() => {
              setEditing(true);
            }}
          >
            <IconEditOutline16 size={14} />
          </DockButton>
          <DockButton
            label="清除目标"
            onClick={() => {
              onCommand('/goal clear');
            }}
          >
            <IconTrashOutline16 size={14} />
          </DockButton>
        </div>
      </div>
    </div>
  );
}

function DockButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip delayMs={500} label={label} side="bottom">
      <button aria-label={label} className={css.iconButton} onClick={onClick} type="button">
        {children}
      </button>
    </Tooltip>
  );
}

function ChecklistGlyph() {
  return (
    <svg aria-hidden className={css.lead} fill="none" height="14" viewBox="0 0 14 14" width="14">
      <path
        d="M5 3h6M5 7h6M5 11h6M2.2 3h.1M2.2 7h.1M2.2 11h.1"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.3"
      />
    </svg>
  );
}

function TodoGlyph({ status }: { status: RuntimeTodoItem['status'] }) {
  const gradientId = useId();
  if (status === 'completed')
    return (
      <span aria-hidden className={css.done}>
        <IconCheckOutline16 size={14} />
      </span>
    );
  if (status === 'in_progress') {
    return (
      <svg
        aria-hidden
        className={css.spinning}
        fill="none"
        height="14"
        viewBox="0 0 14 14"
        width="14"
      >
        <defs>
          <linearGradient id={gradientId}>
            <stop stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <circle cx="7" cy="7" r="6" stroke={`url(#${gradientId})`} strokeWidth="1.2" />
      </svg>
    );
  }
  return <span aria-hidden className={css.pending} />;
}
