import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SequenceRecord } from '@narrativeos/contracts/production';
import { locateSequenceEntry, sequenceDuration } from '../../apps/web/src/features/projects/sequence-timeline.js';

const entries: SequenceRecord['entries'] = [
  { entryRef: 'reaction', kind: 'shot', shotRef: 'shot-1', shotVersion: 1, sourceInSeconds: 4.2, durationSeconds: 1.4 },
  { entryRef: 'cut-to-black', kind: 'black', durationSeconds: 0.6 },
  { entryRef: 'reveal', kind: 'shot', shotRef: 'shot-2', shotVersion: 1, sourceInSeconds: 0, durationSeconds: 2.5 },
];

test('剪辑时间映射按成片使用时长切换，不按原视频长度', () => {
  assert.equal(sequenceDuration(entries), 4.5);
  assert.equal(locateSequenceEntry(entries, 1.39)?.entry.entryRef, 'reaction');
  assert.deepEqual(locateSequenceEntry(entries, 1.4)?.entry.entryRef, 'cut-to-black');
  assert.equal(locateSequenceEntry(entries, 2)?.entry.entryRef, 'reveal');
  assert.ok(Math.abs((locateSequenceEntry(entries, 2.3)?.localSeconds ?? 0) - 0.3) < 0.000001);
  assert.equal(locateSequenceEntry(entries, 4.5)?.entry.entryRef, 'reveal');
});
