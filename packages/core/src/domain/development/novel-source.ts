import { BusinessError } from '@narrativeos/contracts/common';
import type { EntityPayload } from '@narrativeos/contracts/changes';
export function novelSources(title: string, text: string, locator: string | undefined, importRef: string): EntityPayload[] {
  if (!title.trim() || !text.trim()) throw new BusinessError({ code: 'INVALID_INPUT', message: '请填写原文标题并导入非空文本。', retryable: false });
  const sources: EntityPayload[] = []; let start = 0;
  while (start < text.length) {
    let end = Math.min(start + 16000, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/u.test(text[end - 1]!)) end--;
    const index = sources.length + 1;
    sources.push({ entityType: 'Source', data: { title: `${title.trim().slice(0, 185)}${text.length > 16000 ? ` · 片段${index}` : ''}`, kind: 'document', excerpt: text.slice(start, end),
      locator: `${locator?.trim() || title.trim()} · 原文字符 ${start + 1}—${end}` } }); start = end;
  }
  for (const [index, source] of sources.entries()) if (source.entityType === 'Source') source.data.document = { importRef, part: index + 1, totalParts: sources.length };
  return sources;
}
