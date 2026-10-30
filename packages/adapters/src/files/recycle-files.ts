import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { BusinessError } from '@narrativeos/contracts/common';
import type { RecycleFiles } from '@narrativeos/core/ports';
export function createRecycleFiles(roots: { media: string; video: string; references: string; films: string }): RecycleFiles {
  return { async verify(body) {
    const files = new Map<string, { hash: string; size?: number }>();
    function collect(root: string, file: { sha256: string; sizeBytes?: number } | undefined) {
      if (!file) return;
      if (!/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error('Invalid stored file hash.');
      files.set(join(root, file.sha256.slice(0, 2), file.sha256), { hash: file.sha256, ...(file.sizeBytes ? { size: file.sizeBytes } : {}) });
    }
    for (const state of [body.media, body.studio]) state?.assets.forEach(file => collect(roots.media, file));
    for (const entity of body.content?.entities ?? []) if (entity.payload.entityType === 'DevelopmentProposal') collect(roots.media, entity.payload.data.styleSelection?.style.cover);
    body.styles?.styles.forEach(row => collect(roots.media, row.cover));
    const state = body.production;
    state?.referenceMedia?.forEach(file => collect(roots.references, file));
    for (const plan of state?.plans ?? []) { plan.references.forEach(file => collect(roots.media, file)); plan.mediaReferences?.forEach(file => collect(roots.references, file)); }
    for (const job of state?.jobs ?? []) { collect(roots.video, job.output); job.outputArtifacts?.forEach(file => collect(roots.video, file)); }
    for (const sequence of state?.sequences ?? []) {
      sequence.entries.forEach(row => { if (row.kind === 'shot') collect(roots.media, row.previewImage); });
      sequence.postProduction?.graphics.forEach(row => { if (row.kind === 'image') collect(roots.media, row); });
      sequence.rehearsal?.audioClips.forEach(row => collect(roots.references, row));
    }
    for (const film of state?.filmExports ?? []) {
      collect(join(roots.films, 'objects'), film.artifact);
      film.spec.audioFiles.forEach(file => collect(roots.references, file));
      film.spec.entries.forEach(row => { if (row.kind === 'video') collect(roots.video, row); });
      film.spec.postProduction?.graphics.forEach(row => { if (row.kind === 'image') collect(roots.media, row); });
    }
    for (const [path, expected] of files) {
      try {
        const stat = await lstat(path);
        if (!stat.isFile() || (expected.size !== undefined && stat.size !== expected.size)) throw new Error('File size or type mismatch');
        const hash = createHash('sha256'); for await (const chunk of createReadStream(path)) hash.update(chunk);
        if (hash.digest('hex') !== expected.hash) throw new Error('File hash mismatch');
      } catch { throw new BusinessError({ code: 'INVALID_INPUT', message: '恢复所需的媒体文件缺失或校验失败，请先从备份找回原文件；本次没有恢复任何记录。', retryable: false }); }
    }
  } };
}
