import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReferenceMediaFiles } from './reference-media.js';
import { BusinessError } from '@narrativeos/contracts/common';

test('参考音视频以实际格式校验并按内容哈希保存，错误声明不入库', async t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-references-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = createReferenceMediaFiles(root);
  const wav = Buffer.alloc(44); wav.write('RIFF', 0); wav.write('WAVE', 8);
  const saved = await files.put(wav, 'audio/wav');
  assert.equal(saved.mimeType, 'audio/wav');
  assert.deepEqual(await files.read(saved.sha256), wav);
  await assert.rejects(files.put(wav, 'video/mp4'), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
  await assert.rejects(files.put(Buffer.from('not a video'), 'video/mp4'), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
  await assert.rejects(files.read('../bad'), error => error instanceof BusinessError && error.detail.code === 'INVALID_INPUT');
});
