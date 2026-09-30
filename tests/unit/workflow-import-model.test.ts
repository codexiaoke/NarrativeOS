import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { WorkflowRegisterInputSchema } from '@narrativeos/contracts/production';
import { parseWorkflowFile, emptyMapping, buildWorkflowRegistration, portKey } from '../../apps/web/src/features/projects/workflow-import-model.js';

test('网页导入保留文件原文，支持 JSON 内输入且不把连线列为可写字段', () => {
  const raw = '{\n "1": {"class_type":"Text", "inputs":{"text":"原文", "director":"{\\"shots\\":[{\\"prompt\\":\\"局部\\",\\"frames\\":96}]}"}},\n "2":{"class_type":"Timing","inputs":{"seconds":8,"fps":24}},\n "3":{"class_type":"OptionalRef","inputs":{"audio":""}},\n "4":{"class_type":"SaveVideo","inputs":{"video":["2",0]}}\n}';
  const file = parseWorkflowFile('user-api.json', raw);
  assert.equal(file.apiJson, raw);
  assert.ok(file.fields.some(field => field.port.jsonPath?.join('/') === 'shots/0/prompt'));
  assert.ok(!file.fields.some(field => field.port.nodeId === '4'));
  const draft = { ...emptyMapping('有声短片'), prompt: portKey({ nodeId: '1', inputName: 'text' }), output: '4', durationMode: 'seconds' as const,
    duration: portKey({ nodeId: '2', inputName: 'seconds' }), references: [{ id: 'audio', label: '声音参考', type: 'audio' as const,
      field: portKey({ nodeId: '3', inputName: 'audio' }), optional: true, mirrors: [], shotSlotId: '' }] };
  const input = buildWorkflowRegistration(file, draft, 'scope', 'production:empty', 'once');
  assert.ok(Value.Check(WorkflowRegisterInputSchema, input)); assert.equal(input.apiJson, raw);
  assert.equal(input.referenceMediaSlots?.[0]?.optional, true);
  assert.deepEqual(file.graph, JSON.parse(raw));
  assert.throws(() => parseWorkflowFile('ui.json', '{"nodes":[],"links":[]}'));
  assert.throws(() => parseWorkflowFile('bad.json', '{'));
  assert.throws(() => buildWorkflowRegistration(file, { ...draft, prompt: portKey({ nodeId: '4', inputName: 'video', jsonPath: [0] }) }, 'scope', 'rev', 'x'));
  assert.throws(() => buildWorkflowRegistration(file, { ...draft, references: [{ ...draft.references[0]!, field: draft.prompt }] }, 'scope', 'rev', 'x'));
});
