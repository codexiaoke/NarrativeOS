import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { scriptDirectory } from '../../apps/web/src/features/projects/reader-model.js';
const row = (entityRef: string, payload: EntityRecord['payload']): EntityRecord => ({ entityRef, payload, coverage: 'unlinked', recordRevision: 'revision', clientId: 'fixture' });
test('剧本按保存的季、集和场次顺序阅读，未分集草稿保留且不猜测故事顺序', () => {
  const entities = [
    row('unassigned', { entityType: 'Scene', data: { title: '草稿' } }),
    row('second-episode', { entityType: 'Episode', data: { number: 2, title: '后来', seasonRef: 'season' } }),
    row('later', { entityType: 'Scene', data: { title: '后来', episodeRef: 'second-episode', orderInEpisode: 1 } }),
    row('second', { entityType: 'Scene', data: { title: '雨停', episodeRef: 'first-episode', orderInEpisode: 2 } }),
    row('season', { entityType: 'Season', data: { title: '第一季', number: 1 } }),
    row('first-episode', { entityType: 'Episode', data: { number: 1, title: '开始', seasonRef: 'season' } }),
    row('first', { entityType: 'Scene', data: { title: '门口', episodeRef: 'first-episode', orderInEpisode: 1 } }),
  ];
  assert.deepEqual(scriptDirectory(entities).episodes.map(row => row.entityRef), ['first-episode', 'second-episode']);
  assert.deepEqual(scriptDirectory(entities).scenes.map(row => row.entityRef), ['first', 'second', 'later', 'unassigned']);
  assert.deepEqual(scriptDirectory(entities, 'first-episode', '雨').scenes.map(row => row.entityRef), ['second']);
  assert.deepEqual(scriptDirectory(entities, 'unassigned').scenes.map(row => row.entityRef), ['unassigned']);
  assert.equal(entities[0]!.entityRef, 'unassigned', '排序不修改保存内容或调用方数组');
});
