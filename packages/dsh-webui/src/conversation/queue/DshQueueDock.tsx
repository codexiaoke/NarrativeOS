import { useEffect, useId, useState } from 'react';
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconChevronUpOutline14,
  IconCloseOutline16,
  IconEditOutline16,
  IconQueueOutline14,
  IconSendOutline14,
  IconTrashOutline16,
  Tooltip,
} from '../../primitives/index.ts';
import css from './QueueDock.module.css';

export interface DshQueuedPrompt {
  id: string;
  text: string;
}

export interface DshQueueDockProps {
  items: readonly DshQueuedPrompt[];
  running: boolean;
  onEdit(id: string, text: string): void;
  onRemove(id: string): void;
  onSteer(id: string): void;
}

/** Callback adapter over DSH's official queue dock presentation. */
export function DshQueueDock({ items, running, onEdit, onRemove, onSteer }: DshQueueDockProps) {
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [collapsed, setCollapsed] = useState(true);
  const listId = useId();

  useEffect(() => {
    if (items.length === 0) setCollapsed(true);
    if (editing !== null && !items.some((item) => item.id === editing.id)) setEditing(null);
  }, [editing, items]);

  if (items.length === 0) return null;
  const expanded = !collapsed || editing !== null;
  const listVisible = items.length === 1 || expanded;

  const saveEdit = (): void => {
    if (editing === null || editing.text.trim().length === 0) return;
    onEdit(editing.id, editing.text.trim());
    setEditing(null);
  };

  return (
    <div className={css.dock} data-queue-dock="">
      <div className={css.panel}>
        {items.length > 1 && (
          <button
            aria-controls={listId}
            aria-expanded={expanded}
            className={css.header}
            disabled={editing !== null}
            onClick={() => {
              setCollapsed((value) => !value);
            }}
            type="button"
          >
            <span aria-hidden className={css.lead}>
              <IconQueueOutline14 />
            </span>
            <span className={css.count}>已排队 {items.length} 条消息</span>
            <span aria-hidden className={css.chevron}>
              {expanded ? <IconChevronDownOutline14 /> : <IconChevronUpOutline14 />}
            </span>
          </button>
        )}
        <ul className={css.list} hidden={!listVisible} id={listId}>
          {listVisible &&
            items.map((item) => (
              <li className={css.row} key={item.id}>
                {items.length === 1 && (
                  <span aria-hidden className={css.lead}>
                    <IconQueueOutline14 />
                  </span>
                )}
                {editing?.id === item.id ? (
                  <input
                    aria-label="编辑排队消息"
                    autoFocus
                    className={css.editor}
                    onChange={(event) => {
                      setEditing({ id: item.id, text: event.currentTarget.value });
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setEditing(null);
                      if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        saveEdit();
                      }
                    }}
                    value={editing.text}
                  />
                ) : (
                  <span className={css.preview}>{item.text}</span>
                )}
                <div className={css.actions}>
                  {editing?.id === item.id ? (
                    <>
                      <Tooltip delayMs={500} label="保存" side="bottom">
                        <button
                          aria-label="保存"
                          className={css.action}
                          disabled={editing.text.trim().length === 0}
                          onClick={saveEdit}
                          type="button"
                        >
                          <IconCheckOutline16 size={14} />
                        </button>
                      </Tooltip>
                      <Tooltip delayMs={500} label="取消编辑" side="bottom">
                        <button
                          aria-label="取消编辑"
                          className={css.action}
                          onClick={() => {
                            setEditing(null);
                          }}
                          type="button"
                        >
                          <IconCloseOutline16 size={14} />
                        </button>
                      </Tooltip>
                    </>
                  ) : (
                    <>
                      <Tooltip delayMs={500} label="编辑" side="bottom">
                        <button
                          aria-label="编辑"
                          className={css.action}
                          onClick={() => {
                            setEditing({ id: item.id, text: item.text });
                          }}
                          type="button"
                        >
                          <IconEditOutline16 size={14} />
                        </button>
                      </Tooltip>
                      <Tooltip delayMs={500} label="移除" side="bottom">
                        <button
                          aria-label="移除"
                          className={css.action}
                          onClick={() => {
                            onRemove(item.id);
                          }}
                          type="button"
                        >
                          <IconTrashOutline16 size={14} />
                        </button>
                      </Tooltip>
                      <Tooltip delayMs={500} disabled={!running} label="立即发送" side="bottom">
                        <button
                          aria-label="立即发送"
                          className={css.action}
                          disabled={!running}
                          onClick={() => {
                            onSteer(item.id);
                          }}
                          type="button"
                        >
                          <IconSendOutline14 />
                        </button>
                      </Tooltip>
                    </>
                  )}
                </div>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}
