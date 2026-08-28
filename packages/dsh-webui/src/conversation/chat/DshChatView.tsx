// Scroll ownership follows the official DSH ChatView contract: the active
// conversation host owns overflow, while a standalone view owns its local
// `.scroll` element. Reader scrolls disarm bottom-follow, a newly submitted
// user turn always returns to the floor, and ResizeObserver follows streaming
// height changes only while the reader remains pinned.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconChevronDownOutline14, MessageText } from '../../primitives/index.ts';
import chatCss from './ChatView.module.css';
import messageCss from './MessageItem.module.css';

const FOLLOW_THRESHOLD = 24;

/** Active column host when present; otherwise the view-local scroller. */
function scrollerOf(from: HTMLElement): HTMLElement {
  return from.closest<HTMLElement>('[data-conversation-scroll]') ?? from;
}

export interface DshChatViewProps {
  children: ReactNode;
  /** Stable conversation/detail identity; changing it opens at the bottom. */
  sessionKey?: string | null;
  /** Stable user-turn identity; a new value force-scrolls the sender's words into view. */
  forceFollowKey?: string | null;
  toBottomLabel?: string;
}

/** Official DSH chat flow geometry over NarrativeOS-projected rows. */
export function DshChatView({
  children,
  sessionKey = null,
  forceFollowKey = null,
  toBottomLabel = '回到底部',
}: DshChatViewProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const observedTopRef = useRef(0);
  const openedRef = useRef(false);
  const sessionKeyRef = useRef<string | null>(sessionKey);
  const forceFollowKeyRef = useRef<string | null>(forceFollowKey);

  const toBottom = (element: HTMLElement): void => {
    element.scrollTop = element.scrollHeight;
    observedTopRef.current = element.scrollTop;
    atBottomRef.current = true;
    setAtBottom(true);
  };

  useLayoutEffect(() => {
    const local = listRef.current;
    if (local === null) return;
    const sessionChanged = sessionKeyRef.current !== sessionKey;
    const userTurnAppended =
      forceFollowKey !== null && forceFollowKeyRef.current !== forceFollowKey;
    sessionKeyRef.current = sessionKey;
    forceFollowKeyRef.current = forceFollowKey;
    if (!openedRef.current || sessionChanged || userTurnAppended) {
      openedRef.current = true;
      toBottom(scrollerOf(local));
    }
  }, [forceFollowKey, sessionKey]);

  const onScrollRef = useRef(() => {});
  onScrollRef.current = () => {
    const local = listRef.current;
    if (local === null) return;
    const element = scrollerOf(local);
    // Attribute follow ownership only to a reader-delivered position. Browser
    // clamps and delayed programmatic scroll events land on the observed
    // ledger and therefore preserve the current ownership state.
    const floor = Math.max(0, element.scrollHeight - element.clientHeight);
    const movedByReader =
      Math.abs(element.scrollTop - Math.min(observedTopRef.current, floor)) > 0.5;
    const isAtBottom = movedByReader
      ? floor - element.scrollTop <= FOLLOW_THRESHOLD + 1
      : atBottomRef.current;
    if (!movedByReader && isAtBottom) {
      toBottom(element);
      return;
    }
    observedTopRef.current = element.scrollTop;
    atBottomRef.current = isAtBottom;
    setAtBottom(isAtBottom);
  };

  useEffect(() => {
    const local = listRef.current;
    if (local === null) return;
    const element = scrollerOf(local);
    const onScroll = (): void => {
      onScrollRef.current();
    };
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
    };
  }, []);

  const followRef = useRef<(() => void) | null>(null);
  followRef.current = () => {
    const local = listRef.current;
    if (local === null || !atBottomRef.current) return;
    const element = scrollerOf(local);
    element.scrollTop = element.scrollHeight;
    observedTopRef.current = element.scrollTop;
  };

  useEffect(() => {
    const column = columnRef.current;
    const local = listRef.current;
    if (column === null || local === null || typeof ResizeObserver === 'undefined') return;
    const scrollport = scrollerOf(local);
    const composer = scrollport.querySelector<HTMLElement>('[data-composer-seat]');
    const observer = new ResizeObserver(() => {
      followRef.current?.();
    });
    observer.observe(column);
    if (composer !== null) observer.observe(composer);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div className={chatCss.root}>
      <div ref={listRef} className={chatCss.scroll}>
        <div ref={columnRef} className={chatCss.column}>
          {children}
        </div>
        {!atBottom && (
          <div className={chatCss.toBottomSlot}>
            <button
              type="button"
              className={chatCss.toBottom}
              aria-label={toBottomLabel}
              onClick={() => {
                const local = listRef.current;
                if (local !== null) toBottom(scrollerOf(local));
              }}
            >
              <IconChevronDownOutline14 />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Stable keyed item seat from the copied DSH ChatView. */
export function DshChatFlowItem({ children }: { children: ReactNode }) {
  return <div className={chatCss.flowItem}>{children}</div>;
}

/** Official DSH user-bubble DOM and presentation with optional turn metadata below it. */
export function DshUserBubble({
  text,
  images,
  meta,
}: {
  text: string;
  images?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <div className={messageCss.userRow}>
      <div className={messageCss.userStack}>
        {images}
        {text !== '' && (
          <div className={messageCss.bubble}>
            <MessageText text={text} />
          </div>
        )}
        {meta !== undefined && <div className={messageCss.userMeta}>{meta}</div>}
      </div>
    </div>
  );
}

/** Official active-turn status row. */
export function DshTurnStatus({ children }: { children: ReactNode }) {
  return <div className={chatCss.turnStatus}>{children}</div>;
}

/** Quiet settled-turn metadata in DSH's conversation-tail position. */
export function DshTurnTailStatus({ children }: { children: ReactNode }) {
  return (
    <div className={chatCss.turnTailStatus} role="status">
      {children}
    </div>
  );
}
