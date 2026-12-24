import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MediaReadOutput } from '@narrativeos/contracts/media';
import { characterPortrait } from '../../apps/web/src/features/projects/character-portrait-model.js';

function media(): MediaReadOutput {
  const source = { kind: 'user' as const, note: '头像测试' };
  const data: MediaReadOutput = { scopeRef: 'scope', revision: 'media', narrativeRevision: 'story', historyIncluded: false, promptsIncluded: false, promptCount: 0,
    looks: [], requirements: [], prompts: [], candidates: [], assets: [], adoptions: [], requirementReviews: [], promptReviews: [], candidateReviews: [] };
  for (const [ref, characterRef, purpose, date] of [
    ['face-old', 'person', 'face_closeup', '2026-10-01'], ['face-new', 'person', 'face_closeup', '2026-10-03'],
    ['body', 'person', 'full_body', '2026-10-04'], ['other', 'someone-else', 'face_closeup', '2026-10-05'],
  ] as const) {
    const common = { characterRef, characterRevision: 'story', lookRef: 'look', lookVersion: 1, createdAt: date };
    const requirementRef = purpose === 'face_closeup' ? `${characterRef}-face` : `${characterRef}-body`;
    if (!data.requirements.some(row => row.requirementRef === requirementRef)) data.requirements.push({ ...common, requirementRef, version: 1, purpose, brief: '人物参考', source });
    data.candidates.push({ ...common, candidateRef: ref, assetRef: ref, requirementRef, requirementVersion: 1 });
    data.assets.push({ assetRef: ref, sha256: 'a'.repeat(64), mimeType: 'image/png', width: 600, height: 800, sizeBytes: 100, source: { kind: 'user_import' }, createdAt: date });
  }
  data.adoptions.push({ adoptionRef: 'adoption', requirementRef: 'person-face', candidateRef: 'face-old', clientId: 'test', createdAt: '2026-10-02' });
  return data;
}

test('人物头像沿用当前采用，候选更新不替换已采用的脸，且不改写素材状态', () => {
  const data = media(), before = structuredClone(data);
  data.adoptions.push({ adoptionRef: 'body-adoption', requirementRef: 'person-body', candidateRef: 'body', clientId: 'test', createdAt: '2026-10-05' });
  const withBody = structuredClone(data);
  assert.equal(characterPortrait(data, 'person')?.asset.assetRef, 'face-old');
  assert.deepEqual(data, withBody);
  data.adoptions = [];
  assert.equal(characterPortrait(data, 'person')?.asset.assetRef, 'face-new');
  assert.equal(characterPortrait(data, 'person')?.adopted, false);
  assert.equal(characterPortrait(before, 'missing-person'), undefined, '不能借用别人的头像');
});

test('头像跟随最新采用，丢失文件记录时回退到本人的真实候选', () => {
  const data = media();
  data.adoptions.push({ adoptionRef: 'new-adoption', requirementRef: 'person-face', candidateRef: 'face-new', clientId: 'test', createdAt: '2026-10-06' });
  assert.equal(characterPortrait(data, 'person')?.asset.assetRef, 'face-new');
  data.assets = data.assets.filter(row => row.assetRef !== 'face-new');
  assert.equal(characterPortrait(data, 'person')?.asset.assetRef, 'face-old');
  data.assets = [];
  assert.equal(characterPortrait(data, 'person'), undefined);
});
