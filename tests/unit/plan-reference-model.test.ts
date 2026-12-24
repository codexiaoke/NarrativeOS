import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LibraryAsset } from '@narrativeos/contracts/library';
import { boundImageMetadata, referenceImageUrl } from '../../apps/web/src/features/projects/plan-reference-model.js';
test('执行参考按候选、素材、类型和哈希核对，当前采用不能替换历史绑定', () => {
  const base: LibraryAsset = { projectRef: 'project', projectName: '作品', scopeRef: 'scope', sha256: 'a'.repeat(64), basisFingerprint: 'basis', sourceStateRevision: 'state', collection: 'character', kind: 'character', candidateRef: 'old-candidate', assetRef: 'old-asset', title: '旧版三视图', purpose: 'full_body', mimeType: 'image/png', sizeBytes: 1, adopted: false, needsReview: true, createdAt: '2026-10-09' };
  const current = { ...base, candidateRef: 'new-candidate', assetRef: 'new-asset', sha256: 'b'.repeat(64), title: '新版已采用', adopted: true, needsReview: false };
  const reference = { slotId: 'person', source: 'character' as const, candidateRef: base.candidateRef, assetRef: base.assetRef, sha256: base.sha256, mimeType: 'image/png' as const };
  assert.equal(boundImageMetadata(reference, [current, base]), base);
  assert.equal(boundImageMetadata(reference, [{ ...base, sha256: current.sha256 }]), undefined);
  assert.equal(boundImageMetadata(reference, [{ ...base, collection: 'studio' }]), undefined);
  assert.equal(referenceImageUrl('scope with space', reference), '/api/media/files/old-asset?scopeRef=scope%20with%20space');
  assert.equal(referenceImageUrl('scope', { ...reference, source: 'studio' }), '/api/studio/files/old-asset?scopeRef=scope');
});
