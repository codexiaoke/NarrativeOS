import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BusinessError } from '@narrativeos/contracts/common';
import type { ReferenceMediaFiles } from '@narrativeos/core/ports';

const invalid = (): never => { throw new BusinessError({ code: 'INVALID_INPUT', message: '参考音频或视频的实际格式不受支持。', retryable: false }); };
const hashPattern = /^[a-f0-9]{64}$/;
function detect(bytes: Buffer): 'audio/wav' | 'audio/mpeg' | 'video/mp4' {
  if (bytes.length >= 44 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (bytes.length >= 4 && bytes.toString('ascii', 0, 3) === 'ID3') return 'audio/mpeg';
  if (bytes.length >= 4 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return 'audio/mpeg';
  return invalid();
}
export function createReferenceMediaFiles(root: string): ReferenceMediaFiles {
  const path = (sha256: string) => join(root, sha256.slice(0, 2), sha256);
  return {
    async put(bytes, declaredMimeType) {
      if (!bytes.length || bytes.length > 16 * 1024 * 1024) invalid();
      const mimeType = detect(bytes);
      if (mimeType !== declaredMimeType) invalid();
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const target = path(sha256), temporary = `${target}.${randomUUID()}.tmp`;
      await mkdir(join(root, sha256.slice(0, 2)), { recursive: true, mode: 0o700 });
      try { await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 }); await rename(temporary, target); }
      finally { await rm(temporary, { force: true }); }
      return { sha256, mimeType, sizeBytes: bytes.length };
    },
    async read(sha256) {
      if (!hashPattern.test(sha256)) invalid();
      return readFile(path(sha256));
    },
  };
}
