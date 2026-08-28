import { useCallback, useId, useRef, type ReactNode } from 'react';
import clsx from 'clsx';
import { FishLogo } from '../../primitives/index.ts';
import css from './ConversationRoot.module.css';
import heroCss from './HeroShell.module.css';

export interface DshConversationRootProps {
  empty: boolean;
  headline: string;
  previewLabel?: string | undefined;
  heroBrandMark?: ReactNode;
  heroContext?: ReactNode;
  conversation: ReactNode;
  composer: ReactNode;
  composerDock?: ReactNode;
}

/** Copied DSH resident conversation skeleton with NarrativeOS data/event seats. */
export function DshConversationRoot({
  empty,
  headline,
  previewLabel,
  heroBrandMark,
  heroContext,
  conversation,
  composer,
  composerDock,
}: DshConversationRootProps) {
  // Publish the sticky composer's live height for ChatView's floating
  // back-to-bottom control. This is the official DSH seat observer contract.
  const seatObserver = useRef<ResizeObserver | null>(null);
  const seatResizeRef = useCallback((seat: HTMLDivElement | null): void => {
    seatObserver.current?.disconnect();
    seatObserver.current = null;
    const scroller = seat?.parentElement ?? null;
    if (seat === null || scroller === null) return;
    seatObserver.current = new ResizeObserver(() => {
      scroller.style.setProperty('--dsh-composer-height', `${seat.offsetHeight}px`);
    });
    seatObserver.current.observe(seat);
  }, []);

  return (
    <div className={css.root} data-phase={empty ? 'hero' : 'active'}>
      <div className={css.scrollBody} data-conversation-scroll="">
        {!empty && <div className={css.viewArea}>{conversation}</div>}
        <div ref={seatResizeRef} className={css.composerSeat} data-composer-seat="">
          <div className={clsx(css.composerStack, empty && css.composerHero)}>
            {empty && <HeroGlow className={css.heroGlow} />}
            {empty && (
              <div className={heroCss.root}>
                <div className={heroCss.stack}>
                  <div className={heroCss.headline}>
                    <span className={heroCss.fishHitbox}>
                      {heroBrandMark ?? <FishLogo size={34} className={heroCss.fish} />}
                    </span>
                    <span className={heroCss.headlineText}>{headline}</span>
                    {previewLabel !== undefined && (
                      <span className={heroCss.previewBadge}>{previewLabel}</span>
                    )}
                  </div>
                  <div className={heroCss.body} />
                </div>
              </div>
            )}
            {empty && heroContext !== undefined && (
              <div className={css.heroWorkspaceRow}>{heroContext}</div>
            )}
            {composerDock}
            {composer}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Official DSH empty-state glow, kept local to the copied skeleton. */
function HeroGlow({ className }: { className?: string | undefined }) {
  const glowFilterId = `empty-glow-${useId().replace(/:/g, '')}`;
  return (
    <svg className={className} viewBox="0 0 1051 468" fill="none" aria-hidden="true">
      <defs>
        <filter
          id={glowFilterId}
          x="0"
          y="0"
          width="1051"
          height="468"
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feGaussianBlur stdDeviation="50" result="effect1_foregroundBlur" />
        </filter>
      </defs>
      <g filter={`url(#${glowFilterId})`}>
        <ellipse cx="525.5" cy="234" rx="425.5" ry="134" fill="#6187D8" fillOpacity="0.08" />
      </g>
    </svg>
  );
}
