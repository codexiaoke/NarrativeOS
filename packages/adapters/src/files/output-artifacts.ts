import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { OutputArtifactFiles } from '@narrativeos/core/ports';
import { ContinuationRuntimeReportSchema } from '@narrativeos/contracts/production';
import { Value } from '@narrativeos/contracts/common';

export function createOutputArtifactFiles(root: string): OutputArtifactFiles {
  const path = (hash: string) => {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid artifact hash');
    return join(root, hash.slice(0, 2), hash);
  };
  return {
    async put(bytes, filename, expected) {
      if (!bytes.length || bytes.length > 512 * 1024 * 1024) throw new Error('Invalid artifact size');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if (expected && (expected.sizeBytes !== bytes.length || expected.sha256 !== sha256)) throw new Error('Output artifact checksum mismatch');
      let mimeType: string;
      if (/^frame-\d{6}\.png$/.test(filename) && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) mimeType = 'image/png';
      else if (filename === 'native-audio.wav' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') mimeType = 'audio/wav';
      else if (filename === 'continuation-report.json') {
        if (bytes.length > 64 * 1024 || !Value.Check(ContinuationRuntimeReportSchema, JSON.parse(bytes.toString('utf8'))))
          throw new Error('Invalid continuation report artifact');
        mimeType = 'application/json';
      }
      else if (['manifest.json', 'executed-api.json'].includes(filename)) { JSON.parse(bytes.toString('utf8')); mimeType = 'application/json'; }
      else if (filename === 'latent.safetensors' && bytes.length > 8) {
        const size = Number(bytes.readBigUInt64LE());
        if (!Number.isSafeInteger(size) || size < 2 || size > 1024 * 1024 || size + 8 > bytes.length) throw new Error('Invalid latent header');
        JSON.parse(bytes.toString('utf8', 8, size + 8)); mimeType = 'application/octet-stream';
      } else throw new Error('Unsupported output artifact');
      const target = path(sha256), temporary = `${target}.${randomUUID()}.tmp`;
      await mkdir(join(root, sha256.slice(0, 2)), { recursive: true, mode: 0o700 });
      try { await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 }); await rename(temporary, target); }
      finally { await rm(temporary, { force: true }); }
      return { sha256, mimeType, sizeBytes: bytes.length };
    },
    async read(hash) { return readFile(path(hash)); },
  };
}
