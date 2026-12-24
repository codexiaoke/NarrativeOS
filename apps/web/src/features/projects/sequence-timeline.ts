import type { SequenceRecord } from '@narrativeos/contracts/production';

type Entry = SequenceRecord['entries'][number];

export function sequenceDuration(entries: readonly Entry[]) {
  return entries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
}

export function locateSequenceEntry(entries: readonly Entry[], seconds: number) {
  if (!entries.length) return undefined;
  const total = sequenceDuration(entries), position = Math.max(0, Math.min(seconds, total));
  let startSeconds = 0;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    const endSeconds = startSeconds + entry.durationSeconds;
    if (position < endSeconds || index === entries.length - 1) {
      return { entry, index, startSeconds, localSeconds: Math.min(entry.durationSeconds, position - startSeconds) };
    }
    startSeconds = endSeconds;
  }
  return undefined;
}
