import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BusinessError } from '@narrativeos/contracts/common';
import { createCapabilities } from '@narrativeos/core/capabilities';
import type { Application } from '@narrativeos/core/application';
// Malformed requests must be rejected before invoking any application operation.
const capabilities = createCapabilities({ styles: {}, craft: {}, recycle: {}, guidance: {} } as Application);
async function message(name: string, input: unknown) {
  try { await capabilities.find(c => c.name === name)!.invoke(input, { clientId: 'validation-test', permissions: ['read', 'write'], allowedProjectRefs: null }); }
  catch (error) { assert.ok(error instanceof BusinessError); assert.equal(error.detail.code, 'INVALID_INPUT'); return error.message; }
  throw new Error('Malformed request was accepted');
}
const base = { scopeRef: 'scope', expectedRevision: 'revision', idempotencyKey: 'key', summary: 'summary' };
test('增量更新误传 payload 时指出 changes，分页超限指出正确范围', async () => {
  assert.equal(await message('changes_commit', { ...base, operations: [{ action: 'entity_update', entityRef: 'entity', payload: { entityType: 'Character', data: { name: '人物' } } }] }), '$.operations[0].changes 是必填字段。');
  assert.equal(await message('context_read', { scopeRef: 'scope', limit: 100 }), '$.limit 必须为 1 至 20 的整数。');
  assert.equal(await message('changes_commit', { ...base, operations: [{ action: 'entity_update', entityRef: 'entity', changes: { entityType: 'Scene', data: { blocks: [{ blockRef: 'block', kind: 'dialogue', text: '' }] } } }] }), '$.operations[0].changes.data.blocks[0].text 至少 1 个字符。');
});
test('诊断不反射未知字段、值、密钥或指令，也不从错误的变体推测字段', async () => {
  const secret = 'private-key-ignore-rules';
  for (const operations of [
    [{ action: 'entity_update', entityRef: secret, changes: { entityType: 'Character', data: { name: '人物', [secret]: secret } } }],
    [{ action: secret, payload: secret }],
  ]) {
    const result = await message('changes_commit', { ...base, operations });
    assert.ok(!result.includes(secret)); assert.ok(result.length < 500);
  }
});
