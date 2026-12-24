import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Value } from '@narrativeos/contracts/common';
import { CraftRecordSchema, type CraftRecord } from '@narrativeos/contracts/craft';
import type { CraftCatalog } from '@narrativeos/core/ports';
export function loadCraftCatalog(root: string): CraftCatalog {
  const raw: unknown = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8'));
  if (!Array.isArray(raw) || !raw.every(row => Value.Check(CraftRecordSchema, row))) throw new Error('创作库不符合契约。');
  const rows = raw as CraftRecord[], identities = new Set<string>();
  for (const row of rows) {
    const id = `${row.entryRef}@${row.version}`;
    if (identities.has(id)) throw new Error('创作库版本重复。');
    identities.add(id);
    if (row.kind === 'asset-pack' && new Set(row.assets.map(a => a.assetKey)).size !== row.assets.length) throw new Error('素材键重复。');
  }
  const images = rows.flatMap(row => row.kind === 'asset-pack' ? row.assets : []);
  return { list: () => structuredClone(rows), async readImage(asset) {
    if (!images.some(a => a.image.sha256 === asset.image.sha256 && a.image.sizeBytes === asset.image.sizeBytes)) throw new Error('图片不在发行目录。');
    const path = join(root, 'media', asset.image.sha256 + '.png'), stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('素材文件无效。');
    const bytes = readFileSync(path);
    if (bytes.length !== asset.image.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== asset.image.sha256) throw new Error('素材校验失败。');
    return bytes;
  } };
}
