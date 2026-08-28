const FALLBACK_MESSAGE = '操作未完成，请刷新当前事项后重试。';
const TECHNICAL_TOKEN = /\b(?:[A-Za-z][A-Za-z0-9_]*|\d{3,})\b/u;
const CHINESE_TEXT = /[\p{Script=Han}]/u;

/** Keeps Gate failures useful to business users without leaking runtime coordinates. */
export function requiredActionErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : '';
  const firstLine = raw.split('\n', 1)[0]?.trim() ?? '';
  if (firstLine.length === 0 || !CHINESE_TEXT.test(firstLine) || TECHNICAL_TOKEN.test(firstLine)) {
    return FALLBACK_MESSAGE;
  }
  return firstLine.length <= 180 ? firstLine : `${firstLine.slice(0, 177)}…`;
}
