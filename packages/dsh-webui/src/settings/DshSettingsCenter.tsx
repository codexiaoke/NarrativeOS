import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import { IconCloseOutline16 } from '../primitives/index.ts';
import css from './SettingsRoot.module.css';

export interface DshSettingsSection {
  readonly content: ReactNode;
  readonly icon: ReactNode;
  readonly id: string;
  readonly label: string;
}

export interface DshSettingsCenterProps {
  readonly activeSectionId: string;
  readonly closeLabel?: string;
  onChangeSection(sectionId: string): void;
  onClose(): void;
  readonly open: boolean;
  readonly sections: readonly DshSettingsSection[];
  readonly title?: string;
}

/** Official DSH two-column settings shell adapted to controlled React content. */
export function DshSettingsCenter({
  activeSectionId,
  closeLabel = '关闭设置',
  onChangeSection,
  onClose,
  open,
  sections,
  title = '设置',
}: DshSettingsCenterProps) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const activeSection = sections.find((section) => section.id === activeSectionId) ?? sections[0];

  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    window.requestAnimationFrame(() => {
      closeRef.current?.focus({ preventScroll: true });
    });
    return () => {
      restoreFocusRef.current?.focus({ preventScroll: true });
      restoreFocusRef.current = null;
    };
  }, [open]);

  if (!open || activeSection === undefined) return null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => !element.hasAttribute('hidden'));
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={css.overlay} onKeyDown={handleKeyDown}>
      <button
        aria-hidden="true"
        className={css.mask}
        onClick={onClose}
        tabIndex={-1}
        type="button"
      />
      <section aria-labelledby={titleId} aria-modal="true" className={css.panel} role="dialog">
        <nav aria-label="设置分类" className={css.nav}>
          <div className={css.navTitle} id={titleId}>
            {title}
          </div>
          <div className={css.navList}>
            {sections.map((section) => (
              <button
                aria-current={section.id === activeSection.id ? 'page' : undefined}
                className={`${css.navCell} ${section.id === activeSection.id ? css.active : ''}`}
                key={section.id}
                onClick={() => {
                  onChangeSection(section.id);
                }}
                type="button"
              >
                <span aria-hidden="true" className={css.navIcon}>
                  {section.icon}
                </span>
                <span className={css.navLabel}>{section.label}</span>
              </button>
            ))}
          </div>
        </nav>
        <div className={css.content}>
          <header className={css.header}>
            <div className={css.actions}>
              <button
                aria-label={closeLabel}
                className={css.close}
                onClick={onClose}
                ref={closeRef}
                type="button"
              >
                <IconCloseOutline16 size={16} />
              </button>
            </div>
          </header>
          <div className={css.options}>{activeSection.content}</div>
        </div>
      </section>
    </div>
  );
}
