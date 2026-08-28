import { useRef, type ReactNode } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import css from './DetailsPanel.module.css';

gsap.registerPlugin(useGSAP);

export interface DshDetailsPanelProps {
  title: string;
  children: ReactNode;
  open?: boolean;
  onClose(): void;
}

/** Official DSH details-column chrome with an NarrativeOS-owned content slot. */
export function DshDetailsPanel({ title, children, open = true, onClose }: DshDetailsPanelProps) {
  const panelRef = useRef<HTMLElement | null>(null);

  useGSAP(
    () => {
      const panel = panelRef.current;
      if (panel === null) return;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        gsap.set(panel, { x: open ? 0 : 28, autoAlpha: open ? 1 : 0 });
        return;
      }
      if (open) {
        gsap.fromTo(
          panel,
          { x: 28, autoAlpha: 0 },
          {
            x: 0,
            autoAlpha: 1,
            duration: 0.24,
            ease: 'power2.out',
            overwrite: 'auto',
            clearProps: 'transform,opacity,visibility',
          },
        );
        return;
      }
      gsap.to(panel, {
        x: 28,
        autoAlpha: 0,
        duration: 0.18,
        ease: 'power2.in',
        overwrite: 'auto',
      });
    },
    { dependencies: [open], scope: panelRef, revertOnUpdate: true },
  );

  return (
    <aside ref={panelRef} className={css.root} aria-hidden={!open} aria-label={title} inert={!open}>
      <header className={css.header}>
        <div className={css.title}>{title}</div>
        <button type="button" className={css.close} aria-label="关闭详情" onClick={onClose}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>
      <div className={css.body}>{children}</div>
    </aside>
  );
}
