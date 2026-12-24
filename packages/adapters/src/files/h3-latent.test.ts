import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createH3LatentFiles, inspectH3LatentBytes } from './h3-latent.js';

function archive(dtype: 'F32' | 'F16' | 'BF16' = 'F32') {
  const width = dtype === 'F32' ? 4 : 2;
  const videoBytes = 1 * 24 * 7 * 2 * 2 * width, audioBytes = 1 * 32 * 2 * 37 * width;
  const header = { 'latent.0.0': { dtype, shape: [1, 24, 7, 2, 2], data_offsets: [0, videoBytes] },
    'latent.0.1': { dtype, shape: [1, 32, 2, 37], data_offsets: [videoBytes, videoBytes + audioBytes] } };
  const encode = (value: unknown, payload = Buffer.alloc(videoBytes + audioBytes)) => {
    const text = Buffer.from(JSON.stringify(value)); const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(text.length));
    return Buffer.concat([size, text, payload]);
  };
  return { header, videoBytes, audioBytes, encode, bytes: encode(header) };
}
test('H3 AV归档复算哈希、布局与24fps/40Hz时钟，支持原生三种浮点格式', () => {
  for (const dtype of ['F32', 'F16', 'BF16'] as const) {
    const { bytes } = archive(dtype), sha256 = createHash('sha256').update(bytes).digest('hex');
    const actual = inspectH3LatentBytes(bytes, { sha256, sizeBytes: bytes.length });
    assert.equal(actual.format, 'narrativeos-h3-av-v1'); assert.equal(actual.video.frameCount, 22);
    assert.equal(actual.video.width, 32); assert.equal(actual.video.durationSeconds, 22 / 24);
    assert.equal(actual.audio.latentFrames, 37); assert.equal(actual.audio.latentFrameRate, 40);
    assert.equal(actual.video.dtype, dtype); assert.equal(actual.sha256, sha256);
    assert.throws(() => inspectH3LatentBytes(bytes, { sha256: '0'.repeat(64), sizeBytes: bytes.length }), /checksum/);
    assert.throws(() => inspectH3LatentBytes(bytes, { sha256, sizeBytes: bytes.length + 1 }), /checksum/);
  }
});
test('H3归档拒绝重叠、空洞、截断、错误通道与音画时钟、非有限张量', () => {
  const sample = archive();
  const invalid = [
    { ...sample.header, extra: sample.header['latent.0.1'] },
    { ...sample.header, 'latent.0.0': { ...sample.header['latent.0.0'], shape: [1, 24, 7, 1, 4] } },
    { ...sample.header, 'latent.0.0': { ...sample.header['latent.0.0'], data_offsets: [1, sample.videoBytes + 1] } },
    { ...sample.header, 'latent.0.1': { ...sample.header['latent.0.1'], shape: [1, 32, 2, 36] } },
    { ...sample.header, 'latent.0.0': { ...sample.header['latent.0.0'], dtype: 'I32' } },
  ];
  for (const header of invalid) assert.throws(() => inspectH3LatentBytes(sample.encode(header)));
  assert.throws(() => inspectH3LatentBytes(sample.bytes.subarray(0, -1)));
  assert.throws(() => inspectH3LatentBytes(Buffer.concat([sample.bytes, Buffer.alloc(1)])));
  for (const dtype of ['F32', 'F16', 'BF16'] as const) {
    const row = archive(dtype), payload = Buffer.alloc(row.videoBytes + row.audioBytes);
    if (dtype === 'F32') payload.writeFloatLE(Number.NaN); else payload.writeUInt16LE(dtype === 'F16' ? 0x7c00 : 0x7f80);
    assert.throws(() => inspectH3LatentBytes(row.encode(row.header, payload)), /Non-finite/);
  }
});
test('专用latent文件端口只读内容地址并检测存储篡改与符号链接', async t => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-h3-latent-')); t.after(() => rm(root, { recursive: true, force: true }));
  const { bytes } = archive(), sha256 = createHash('sha256').update(bytes).digest('hex');
  await mkdir(join(root, sha256.slice(0, 2))); const path = join(root, sha256.slice(0, 2), sha256);
  await writeFile(path, bytes); const files = createH3LatentFiles(root);
  assert.deepEqual(await files.read(sha256), bytes); assert.equal((await files.inspect({ sha256, sizeBytes: bytes.length })).video.frameCount, 22);
  await assert.rejects(files.read('../secret'));
  await writeFile(path, Buffer.concat([bytes.subarray(0, -1), Buffer.from([1])])); await assert.rejects(files.read(sha256), /checksum/);
  await rm(path); const target = join(root, 'outside'); await writeFile(target, bytes); await symlink(target, path);
  await assert.rejects(files.read(sha256));
});
test('采样归档的可选AV mask只允许完整形状与0到1数值，不接受半对或越界mask', () => {
  const sample = archive(), videoMaskBytes = 7 * 2 * 2 * 4, audioMaskBytes = 37 * 4;
  const start = sample.videoBytes + sample.audioBytes;
  const header = { ...sample.header,
    'latent.1.0': { dtype: 'F32', shape: [1, 1, 7, 2, 2], data_offsets: [start, start + videoMaskBytes] },
    'latent.1.1': { dtype: 'F32', shape: [1, 1, 1, 37], data_offsets: [start + videoMaskBytes, start + videoMaskBytes + audioMaskBytes] } };
  const payload = Buffer.alloc(start + videoMaskBytes + audioMaskBytes);
  assert.equal(inspectH3LatentBytes(sample.encode(header, payload)).video.frameCount, 22);
  payload.writeFloatLE(1.1, start);
  assert.throws(() => inspectH3LatentBytes(sample.encode(header, payload)), /mask/);
  payload.writeFloatLE(0, start);
  const { 'latent.1.0': _videoMask, ...partial } = header;
  assert.throws(() => inspectH3LatentBytes(sample.encode(partial, payload)));
});
