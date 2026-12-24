import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOutputArtifactFiles } from './output-artifacts.js';

test('本机history续接报告按业务schema校验后独立归档，保留原始JSON和哈希', async t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-output-report-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = createOutputArtifactFiles(root);
  const active = { schemaVersion: 1, strategy: 'masked', implementation: 'native-guide-with-static-av-noise-mask',
    sourceEndFrames: 192, sourceStartFrames: 170, contextFrames: 22, contextVideoTokens: 7,
    sourceAudioStart: 283, sourceAudioEnd: 320, contextAudioTokens: 37, targetFrameCount: 73,
    newContentStartSeconds: 22 / 24, newContentDurationSeconds: 51 / 24, redrawStrength: 0,
    modelModified: false, samplerModified: false, pixelFallbackUsed: false, qualityAccepted: false };
  const independent = { schemaVersion: 1, strategy: 'independent', sourceStatus: 'empty',
    modelModified: false, samplerModified: false, qualityAccepted: false };
  for (const report of [active, independent]) {
    const bytes = Buffer.from(JSON.stringify(report, null, 2));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const saved = await files.put(bytes, 'continuation-report.json', { sha256, sizeBytes: bytes.length });
    assert.deepEqual(saved, { sha256, sizeBytes: bytes.length, mimeType: 'application/json' });
    assert.deepEqual(await files.read(sha256), bytes);
  }
});

test('缺字段、伪造质量结论、过长或校验和不符的续接报告均不落盘', async t => {
  const root = mkdtempSync(join(tmpdir(), 'narrativeos-output-invalid-report-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = createOutputArtifactFiles(root);
  const independent = { schemaVersion: 1, strategy: 'independent', sourceStatus: 'empty',
    modelModified: false, samplerModified: false, qualityAccepted: false };
  for (const invalid of [Buffer.from('{invalid}'), Buffer.from('{}'),
    Buffer.from(JSON.stringify({ ...independent, qualityAccepted: true })),
    Buffer.from(JSON.stringify({ ...independent, arbitraryData: 'untrusted' })),
    Buffer.from(JSON.stringify(independent) + ' '.repeat(64 * 1024))]) {
    await assert.rejects(files.put(invalid, 'continuation-report.json'));
  }
  const valid = Buffer.from(JSON.stringify(independent));
  await assert.rejects(files.put(valid, 'continuation-report.json', { sha256: 'a'.repeat(64), sizeBytes: valid.length }));
  assert.deepEqual(readdirSync(root), []);
});
