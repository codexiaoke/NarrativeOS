export function byteRange(header: string | undefined, size: number): { start: number; end: number } | 'invalid' | undefined {
  if (!header) return undefined;
  const match = header.match(/^bytes=(\d*)-(\d*)$/); if (!match || (!match[1] && !match[2])) return 'invalid';
  const suffix = Number(match[2]);
  const start = match[1] ? Number(match[1]) : Math.max(0, size - suffix);
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || (!match[1] && (!Number.isSafeInteger(suffix) || suffix <= 0)) || start < 0 || start >= size || end < start) return 'invalid';
  return { start, end };
}
