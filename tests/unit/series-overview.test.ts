import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import { seriesOverview, stateConnections } from '../../apps/web/src/features/series/overview-model.js';
const row = (entityRef: string, payload: EntityRecord['payload']): EntityRecord => ({ entityRef, payload, coverage: 'unlinked', recordRevision: 'test-revision', clientId: 'test' });
test('连续剧总览保留分季范围，人物接续遵循明确引用而非播放集号', () => {
  const records = [row('season', { entityType: 'Season', data: { title: '第一季', number: 1 } }),
    row('first', { entityType: 'Episode', data: { title: '现在', number: 1, seasonRef: 'season' } }), row('second', { entityType: 'Episode', data: { title: '倒叙', number: 2, seasonRef: 'season' } }), row('unassigned', { entityType: 'Episode', data: { title: '外传', number: 1 } }),
    row('later', { entityType: 'CharacterState', data: { title: '知道秘密后', characterRef: 'hero', episodeRef: 'first', previousStateRef: 'earlier', knowledge: '已经知道秘密' } }),
    row('parallel', { entityType: 'CharacterState', data: { title: '另一路后果', characterRef: 'hero', previousStateRef: 'earlier', knowledge: '只知一半' } }),
    row('earlier', { entityType: 'CharacterState', data: { title: '倒叙入口', characterRef: 'hero', episodeRef: 'second', knowledge: '尚不知道秘密' } }),
    row('unlinked', { entityType: 'CharacterState', data: { title: '独立笔记', characterRef: 'hero', knowledge: '保持未关联' } })];
  const overview = seriesOverview(records, 'season'); assert.deepEqual(overview.episodes.map(row => row.entityRef), ['first','second']);
  assert.equal(seriesOverview(records,'unassigned').episodes[0]!.entityRef, 'unassigned');
  const states = stateConnections(overview.states, 'hero'); assert.deepEqual(states.map(({ row }) => row.entityRef), ['earlier','later','parallel','unlinked']);
  assert.deepEqual(states.map(({ depth }) => depth), [0,1,1,0]); assert.equal(states[0]!.row.payload.data.knowledge, '尚不知道秘密');
  assert.deepEqual(records.find(row => row.entityRef === 'later')!.payload, states[1]!.row.payload);
});
