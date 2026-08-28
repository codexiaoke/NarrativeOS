import { type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import { IconChevronDownOutline14 } from './icons/index.tsx';
import css from './DisclosureRow.module.css';

/** Shared 24px disclosure chrome for compact flow rows. */
export interface DisclosureRowProps {
  icon: ReactNode;
  title: string;
  open: boolean;
  expandable: boolean;
  onToggle: () => void;
  /** Makes the complete title row the disclosure target. */
  expandOnRowClick?: boolean | undefined;
  /** Replaces the collapsed icon with a chevron while the row is hovered. */
  previewChevron?: boolean | undefined;
  /** Keeps `collapsedContent` inline while open. */
  keepContentWhenOpen?: boolean | undefined;
  /** Activates an external details surface when this row is not a disclosure. */
  onActivate?: (() => void) | undefined;
  /** Marks the external details target currently selected by this row. */
  selected?: boolean | undefined;
  collapsedContent?: ReactNode;
  children?: ReactNode;
  className?: string | undefined;
  rowClassName?: string | undefined;
  leadingClassName?: string | undefined;
  chevronClassName?: string | undefined;
  titleClassName?: string | undefined;
}

/**
 * Render one disclosure header and its controlled expanded content.
 * @param props - Visual content, controlled state, and interaction policy.
 * @returns the disclosure row.
 */
export function DisclosureRow({
  icon,
  title,
  open,
  expandable,
  onToggle,
  expandOnRowClick = false,
  previewChevron = expandable,
  keepContentWhenOpen = false,
  onActivate,
  selected = false,
  collapsedContent,
  children,
  className,
  rowClassName,
  leadingClassName,
  chevronClassName,
  titleClassName,
}: DisclosureRowProps) {
  const rowExpands = expandable && expandOnRowClick;
  const rowActivates = !rowExpands && onActivate !== undefined;
  const rowInteractive = rowExpands || rowActivates;
  const toggleFromLeading = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    onToggle();
  };
  const activateFromKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!rowInteractive || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    if (rowExpands) onToggle();
    else onActivate?.();
  };
  const collapsedLeading = previewChevron ? (
    <>
      <span className={css.iconIdle}>{icon}</span>
      <IconChevronDownOutline14 className={clsx(chevronClassName, css.chevronHover)} />
    </>
  ) : (
    icon
  );
  const leading = open ? (
    <IconChevronDownOutline14 className={chevronClassName} />
  ) : (
    collapsedLeading
  );

  return (
    <div className={clsx(css.root, className)} data-open={open || undefined}>
      <div
        className={clsx(css.row, rowClassName)}
        data-disclosure-row
        data-interactive={rowInteractive || undefined}
        data-selected={selected || undefined}
        role={rowInteractive ? 'button' : undefined}
        tabIndex={rowInteractive ? 0 : undefined}
        aria-expanded={rowExpands ? open : undefined}
        aria-pressed={rowActivates ? selected : undefined}
        onClick={rowInteractive ? (rowExpands ? onToggle : onActivate) : undefined}
        onKeyDown={rowInteractive ? activateFromKeyboard : undefined}
      >
        {expandable && !rowExpands ? (
          <button
            type="button"
            className={clsx(css.leading, leadingClassName)}
            aria-expanded={open}
            onClick={toggleFromLeading}
          >
            {leading}
          </button>
        ) : (
          <span className={clsx(css.leading, leadingClassName)}>{leading}</span>
        )}
        <span className={clsx(css.title, titleClassName)}>{title}</span>
        {(keepContentWhenOpen || !open) && collapsedContent}
      </div>
      {open && children}
    </div>
  );
}
