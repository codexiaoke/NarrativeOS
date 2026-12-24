import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Value } from '@narrativeos/contracts/common';
import { StyleRecordSchema, type StyleRecord } from '@narrativeos/contracts/styles';
import type { StyleCatalog } from '@narrativeos/core/ports';
export function loadStyleCatalog(root: string): StyleCatalog {
  const raw: unknown = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8'));
  if (!Array.isArray(raw) || !raw.every(row => Value.Check(StyleRecordSchema,row) && row.origin === 'builtin')) throw new Error('内置风格目录不符合契约。');
  const rows = raw as StyleRecord[], ids = new Set<string>();
  for (const row of rows) { const id = `${row.styleRef}@${row.version}`; if(ids.has(id))throw new Error('内置风格版本重复。'); ids.add(id); }
  return { list: () => structuredClone(rows), async readCover(style) {
    if(!rows.some(row=>row.styleRef===style.styleRef&&row.version===style.version&&row.cover?.sha256===style.cover?.sha256)||!style.cover)throw new Error('未找到发行封面。');
    // Hash-only filenames are release-owned; no caller-supplied filesystem path.
    const path=join(root,'previews',style.cover.sha256+'.png'), stat=lstatSync(path);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16*1024*1024)throw new Error('风格封面文件无效。');
    const bytes=readFileSync(path);
    if(createHash('sha256').update(bytes).digest('hex')!==style.cover.sha256||bytes.length!==style.cover.sizeBytes)throw new Error('风格封面校验失败。');
    return bytes;
  } };
}
