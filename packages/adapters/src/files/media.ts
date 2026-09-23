import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BusinessError } from '@narrativeos/contracts/common';
import type { MediaFiles, StoredImage } from '@narrativeos/core/ports';

const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const maximumBytes = 16 * 1024 * 1024;
function dimensions(bytes: Buffer): { mimeType: StoredImage['mimeType']; width: number; height: number } {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.length >= 24 && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { mimeType: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      while (bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === undefined || marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = bytes.readUInt16BE(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7) {
        return { mimeType: 'image/jpeg', width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
      }
      offset += length;
    }
  }
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { mimeType: 'image/webp', width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (kind === 'VP8L' && bytes[20] === 0x2f) return { mimeType: 'image/webp', width: 1 + (bytes[21]! | ((bytes[22]! & 0x3f) << 8)), height: 1 + ((bytes[22]! >> 6) | (bytes[23]! << 2) | ((bytes[24]! & 0x0f) << 10)) };
    if (kind === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) return { mimeType: 'image/webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  return invalid('无法识别图片格式或尺寸，请使用 PNG、JPEG 或 WebP 原图。');
}
export function createMediaFiles(root: string): MediaFiles {
  const path = (sha256: string) => join(root, sha256.slice(0, 2), sha256);
  return {
    async put(bytes, declaredMimeType) {
      if (!bytes.length || bytes.length > maximumBytes) invalid('图片大小须在 16 MB 以内。');
      const image = dimensions(bytes);
      if (image.mimeType !== declaredMimeType) invalid('图片实际格式与声明不一致。');
      if (image.width < 1 || image.height < 1 || image.width > 8192 || image.height > 8192 || image.width * image.height > 40_000_000) invalid('图片尺寸不受支持。');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const target = path(sha256); const temporary = `${target}.${randomUUID()}.tmp`;
      await mkdir(join(root, sha256.slice(0, 2)), { recursive: true, mode: 0o700 });
      try { await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 }); await rename(temporary, target); }
      finally { await rm(temporary, { force: true }); }
      return { ...image, sha256, sizeBytes: bytes.length };
    },
    async read(sha256) {
      if (!/^[a-f0-9]{64}$/.test(sha256)) invalid('图片引用无效。');
      return readFile(path(sha256));
    },
  };
}
