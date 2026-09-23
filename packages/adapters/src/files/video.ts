import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BusinessError } from '@narrativeos/contracts/common';
import type { VideoFiles } from '@narrativeos/core/ports';

const maximumBytes = 512 * 1024 * 1024;
const invalid = (): never => { throw new BusinessError({ code: 'INVALID_INPUT', message: '云端返回的视频文件无效。', retryable: false }); };
export function createVideoFiles(root: string): VideoFiles {
  const path = (hash: string) => join(root, hash.slice(0, 2), hash);
  return {
    async put(bytes) {
      if (!bytes.length || bytes.length > maximumBytes) invalid();
      const mimeType = bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp' ? 'video/mp4'
        : bytes.length > 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) ? 'video/webm' : invalid();
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const target = path(sha256), temporary = `${target}.${randomUUID()}.tmp`;
      await mkdir(join(root, sha256.slice(0, 2)), { recursive: true, mode: 0o700 });
      try { await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 }); await rename(temporary, target); }
      finally { await rm(temporary, { force: true }); }
      return { sha256, mimeType, sizeBytes: bytes.length };
    },
    async read(sha256) {
      if (!/^[a-f0-9]{64}$/.test(sha256)) invalid();
      return readFile(path(sha256));
    },
  };
}
