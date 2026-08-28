import type { ConversationTranslate } from '../contracts.ts';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local calendar-day epoch (ms at local midnight) for an instant. */
export function startOfLocalDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Delay until the next local midnight after an instant. */
export function msUntilNextLocalMidnight(time: number): number {
  const next = new Date(time);
  next.setHours(24, 0, 0, 0);
  return Math.max(next.getTime() - time, 1);
}

/** Localized elapsed-time label shared by running and settled turn chrome. */
export function formatRunDuration(time: number, t: ConversationTranslate): string {
  const total = Math.max(0, Math.floor(time / 1_000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0
    ? t('duration.minutes', { minutes, seconds: String(seconds).padStart(2, '0') })
    : t('duration.seconds', { seconds });
}

/** Compact, date-aware local timestamp used by the official DSH message footer. */
export function formatMessageClock(
  time: number,
  t: ConversationTranslate,
  now: number = Date.now(),
): string {
  const date = new Date(time);
  const current = new Date(now);
  const clock = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  if (
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate()
  ) {
    return clock;
  }
  const variables = {
    d: date.getDate(),
    m: date.getMonth() + 1,
    y: date.getFullYear(),
  };
  const day =
    date.getFullYear() === current.getFullYear()
      ? t('clock.md', variables)
      : t('clock.ymd', variables);
  return `${day} ${clock}`;
}
