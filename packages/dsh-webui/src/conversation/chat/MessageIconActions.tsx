import { useCallback, useEffect, useRef, useState } from 'react';

import {
  IconCheckOutline16,
  IconCopyOutline16,
  Tooltip,
  writeClipboard,
} from '../../primitives/index.ts';
import type { ConversationTranslate } from '../contracts.ts';
import css from './MessageIconActions.module.css';
import { formatMessageClock, formatRunDuration } from './message-chrome.ts';
import { useCalendarDay } from './use-calendar-day.ts';

export interface MessageIconActionsProps {
  /** Plain text copied by the message action. */
  text: string;
  /** Unix epoch ms for the official date-aware clock. */
  time?: number | undefined;
  /** Whole-turn wall time in milliseconds. */
  runMs?: number | undefined;
  /** Clock before icons for user messages or after icons for assistant messages. */
  clock: 'start' | 'end';
  className?: string | undefined;
  t: ConversationTranslate;
}

/** Official DSH message footer chrome, adapted to the Cordis-free Web UI package. */
export function MessageIconActions({
  text,
  time,
  runMs,
  clock,
  className,
  t,
}: MessageIconActionsProps) {
  const day = useCalendarDay();
  const [copied, setCopied] = useState(false);
  const copyPending = useRef(false);
  const copyTimer = useRef<number | null>(null);
  const copyEpoch = useRef(0);

  useEffect(
    () => () => {
      copyEpoch.current += 1;
      copyPending.current = false;
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    },
    [],
  );

  const onCopy = useCallback(() => {
    if (copied || copyPending.current) return;
    const epoch = copyEpoch.current;
    copyPending.current = true;
    void writeClipboard(text).then((ok) => {
      if (epoch !== copyEpoch.current) return;
      copyPending.current = false;
      if (!ok) return;
      setCopied(true);
      copyTimer.current = window.setTimeout(() => {
        copyTimer.current = null;
        setCopied(false);
      }, 1_000);
    });
  }, [copied, text]);

  const clockElement =
    time === undefined ? null : (
      <span className={clock === 'start' ? css.timeStart : css.timeEnd}>
        {formatMessageClock(time, t, day)}
        {runMs !== undefined && (
          <>
            {' '}
            <span aria-hidden className={css.runTimeDot}>
              ·
            </span>{' '}
            {t('message.ranFor', { duration: formatRunDuration(runMs, t) })}
          </>
        )}
      </span>
    );

  return (
    <div className={className === undefined ? css.actions : `${css.actions} ${className}`}>
      {clock === 'start' ? clockElement : null}
      <Tooltip label={copied ? t('copied') : t('copy')} side="bottom">
        <button
          aria-label={copied ? t('copied') : t('copy')}
          className={css.action}
          onClick={onCopy}
          type="button"
        >
          {copied ? <IconCheckOutline16 /> : <IconCopyOutline16 />}
        </button>
      </Tooltip>
      {clock === 'end' ? clockElement : null}
    </div>
  );
}
