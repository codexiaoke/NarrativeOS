import type { ReactNode } from 'react';
import css from './ComposerAddMenu.module.css';

export interface DshComposerAddMenuItem {
  id: string;
  label: string;
  description?: string;
  icon: ReactNode;
  disabled?: boolean;
}

export interface DshComposerAddMenuGroup {
  id: string;
  label: string;
  items: readonly DshComposerAddMenuItem[];
}

export interface DshComposerAddMenuProps {
  groups: readonly DshComposerAddMenuGroup[];
  open: boolean;
  onSelect(id: string): void;
}

/** Extensible add surface anchored above DSH's composer card. */
export function DshComposerAddMenu({ groups, open, onSelect }: DshComposerAddMenuProps) {
  if (!open) return null;
  return (
    <div
      aria-label="添加"
      className={css.card}
      onClick={(event) => {
        event.stopPropagation();
      }}
      role="menu"
    >
      {groups.map((group) => (
        <section className={css.group} key={group.id}>
          <div className={css.groupLabel}>{group.label}</div>
          {group.items.map((item) => (
            <button
              className={css.row}
              disabled={item.disabled}
              key={item.id}
              onClick={() => {
                onSelect(item.id);
              }}
              role="menuitem"
              type="button"
            >
              <span className={css.icon} aria-hidden="true">
                {item.icon}
              </span>
              <span className={css.label}>{item.label}</span>
              {item.description !== undefined && (
                <span className={css.description}>{item.description}</span>
              )}
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}
