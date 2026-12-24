import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ContentReadOutput, EntityRecord } from '@narrativeos/contracts/changes';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { productionEpisodes, readProductionStructure, selectedProductionEpisode } from '../../apps/web/src/features/projects/production-episodes.js';

const row = (entityRef: string, payload: EntityRecord['payload']): EntityRecord => ({ entityRef, payload, coverage: 'unlinked', recordRevision: 'revision', clientId: 'fixture' });
const shot = (shotRef: string, sceneRef: string, blockRef = 'block'): ProductionReadOutput['shots'][number] => ({ shotRef, sceneRef, version: 1, blockRefs: [blockRef], narrativeFingerprint: 'story', title: '第99集也不能据此猜测归属', action: '已保存动作', camera: '固定', durationSeconds: 3, characterRefs: [], visualSubjectRefs: [], source: { kind: 'user', note: '分集归属测试' }, createdAt: '2026-10-16' });

test('制作镜头按场次的正式分集归属及季集、场次、段落顺序组织，任务定位与显式分集选择分别保留', () => {
  const entities = [
    row('season2', { entityType: 'Season', data: { title: '第二季', number: 2 } }),
    row('season1', { entityType: 'Season', data: { title: '第一季', number: 1 } }),
    row('later', { entityType: 'Episode', data: { title: '下一季', number: 1, seasonRef: 'season2' } }),
    row('second', { entityType: 'Episode', data: { title: '第二集', number: 2, seasonRef: 'season1' } }),
    row('first', { entityType: 'Episode', data: { title: '第一集', number: 1, seasonRef: 'season1' } }),
    row('scene2', { entityType: 'Scene', data: { title: '后场', episodeRef: 'second', orderInEpisode: 2 } }),
    row('scene1', { entityType: 'Scene', data: { title: '前场', episodeRef: 'second', orderInEpisode: 1, blocks: [{ kind: 'action', text: '先', blockRef: 'first' }, { kind: 'action', text: '后', blockRef: 'second' }] } }),
    row('scene3', { entityType: 'Scene', data: { title: '下一季场次', episodeRef: 'later', orderInEpisode: 1 } }),
  ];
  const shots = [shot('later-scene', 'scene2'), shot('later-block', 'scene1', 'second'), shot('target', 'scene3'), shot('first-block', 'scene1', 'first')];
  const before = structuredClone({ entities, shots });
  const groups = productionEpisodes(shots, entities);
  assert.deepEqual(groups.map(group => group.key), ['episode:first', 'episode:second', 'episode:later']);
  assert.deepEqual(groups[1]!.shots.map(shot => shot.shotRef), ['first-block', 'later-block', 'later-scene']);
  assert.equal(groups[0]!.shots.length, 0, '没有制作镜头的正式分集仍需可选');
  assert.equal(selectedProductionEpisode(groups, '', 'target')?.key, 'episode:later', '任务链接定位到自己的季集');
  assert.equal(selectedProductionEpisode(groups, 'episode:first', 'target')?.key, 'episode:first', '用户改选空分集后不能被旧任务拉回');
  assert.equal(selectedProductionEpisode(groups, '', '')?.key, 'episode:second');
  assert.deepEqual({ entities, shots }, before, '不改写镜头、场次和采用记录');
});

test('未分集和关联记录不可用分别展示，不按镜头标题或历史版本臆测分集', () => {
  const groups = productionEpisodes([shot('draft', 'draft-scene'), shot('missing-scene', 'gone'), shot('missing-episode', 'orphan')], [
    row('draft-scene', { entityType: 'Scene', data: { title: '第1集草稿', episodeRef: null } }),
    row('orphan', { entityType: 'Scene', data: { title: '关联缺失', episodeRef: 'gone-episode' } }),
  ]);
  assert.deepEqual(groups.map(group => [group.key, group.shots.map(shot => shot.shotRef)]), [['unassigned', ['draft']], ['unresolved', ['missing-scene', 'missing-episode']]]);
  assert.equal(productionEpisodes([], [])[0]?.kind, 'unassigned');
});

test('分集与场次完整翻页并固定制作读取的正文版本，拒绝混合版本与重复游标', async () => {
  const page = (entities: EntityRecord[], nextCursor: string | null): ContentReadOutput => ({ scopeRef: 'scope', revision: 'story', ontology: { namespace: 'narrativeos.filmmaking', version: '0.4.0' }, entities, references: [], nextCursor, total: 2, claims: [], claimsTruncated: false, claimsTotal: 0, reviewRefs: [] });
  const episode = row('episode', { entityType: 'Episode', data: { number: 1, title: '第一集' } });
  const scene = row('scene', { entityType: 'Scene', data: { title: '第二页场次', episodeRef: 'episode' } });
  let calls = 0;
  const entities = await readProductionStructure('scope', 'story', async input => {
    assert.equal(input.revision, 'story'); assert.deepEqual(input.entityTypes, ['Season', 'Episode', 'Scene']); assert.equal(input.claimsLimit, 0);
    calls++;
    assert.equal(input.after, calls === 1 ? undefined : 'cursor');
    return calls === 1 ? page([episode], 'cursor') : page([scene], null);
  });
  assert.equal(calls, 2); assert.deepEqual(entities.map(row => row.entityRef), ['episode', 'scene']);
  assert.equal(productionEpisodes([shot('linked', 'scene')], entities)[0]?.shots.length, 1, '第二页场次不能被误标未分集');
  await assert.rejects(readProductionStructure('scope', 'story', async () => ({ ...page([], null), revision: 'other' })), /版本不一致/);
  await assert.rejects(readProductionStructure('scope', 'story', async () => page([], 'same-cursor')), /未能完整读取/);
});
