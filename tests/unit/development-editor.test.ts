import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { EntityPayloadSchema, type EntityRecord } from '@narrativeos/contracts/changes';
import { editorPayload, newEditor } from '../../apps/web/src/features/development/editor-model.js';
test('原文对应和研发状态编辑保留真实引用，草稿允许缺少创作内容', () => {
  const row: EntityRecord = { entityRef: 'plan', recordRevision: 'v1', clientId: 'test', coverage: 'partial', payload: { entityType: 'AdaptationPlan', data: { title: '改编', scope: '只读第一章', mappings: [{ sourceRef: 'source', targetRefs: ['scene', 'episode'], approach: '先演结果再揭示原因。' }] } } };
  assert.deepEqual(editorPayload(newEditor('AdaptationPlan', row)), row.payload);
  const draft = newEditor('DevelopmentProposal'); draft.values.title = '尚待探索';
  assert.deepEqual(editorPayload(draft), { entityType: 'DevelopmentProposal', data: { title: '尚待探索', status: 'draft' } });
  const mapping = newEditor('AdaptationPlan'); mapping.values.title = '缺少对应'; mapping.mappings = [{ sourceRef: '', targetRefs: [], approach: '' }]; assert.throws(() => editorPayload(mapping));
});
test('网页按导入批次和片段编号还原顺序，不按随机对象引用排序', async () => {
  const { documentOrder } = await import('../../apps/web/src/features/development/editor-model.js');
  const rows: EntityRecord[] = [3, 1, 2].map(part => ({ entityRef: 'ref' + (4-part), recordRevision: 'v1', coverage: 'unlinked', clientId: 'test', payload: { entityType: 'Source', data: { title: '原文片段', kind: 'document', excerpt: '片段' + part, document: { importRef: 'book-import', part, totalParts: 3 } } } }));
  assert.deepEqual(rows.sort(documentOrder).map(row => row.payload.entityType === 'Source' && row.payload.data.document!.part), [1, 2, 3]);
});
