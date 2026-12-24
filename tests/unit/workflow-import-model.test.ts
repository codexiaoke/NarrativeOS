import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { WorkflowRegisterInputSchema } from '@narrativeos/contracts/production';
import { parseWorkflowFile, emptyMapping, buildWorkflowRegistration, portKey, mappingFromSaved } from '../../apps/web/src/features/projects/workflow-import-model.js';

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

test('网页可把原H3图片加载输入标为可选，保留旧文件原文交由共享服务核对支路', () => {
  const graph = { text: { class_type: 'Text', inputs: { prompt: 'draft' } }, image: { class_type: 'LoadImage', inputs: { image: 'old.png' } },
    h3: { class_type: 'MiniMaxH3ReferenceToVideo', inputs: { 'ref_images.ref_image_0': ['image', 0], seconds: 6 } } };
  const raw = JSON.stringify(graph), file = parseWorkflowFile('h3.json', raw);
  const draft = { ...emptyMapping('H3'), prompt: portKey({ nodeId: 'text', inputName: 'prompt' }), output: 'h3', durationMode: 'seconds' as const,
    duration: portKey({ nodeId: 'h3', inputName: 'seconds' }), references: [{ id: 'image', label: '参考图', type: 'other' as const,
      field: portKey({ nodeId: 'image', inputName: 'image' }), optional: true, mirrors: [], shotSlotId: '' }] };
  const input = buildWorkflowRegistration(file, draft, 'scope', 'rev', 'key');
  assert.equal(input.imageSlots[0]!.optional, true); assert.equal(input.apiJson, raw); assert.deepEqual(file.graph, graph);
});

test('潜空间映射保留原图并往返准确的加载指纹与时间端口，不伪造续接能力', () => {
  const graph = { '1': { class_type: 'Text', inputs: { text: '原提示词' } }, '2': { class_type: 'Timing', inputs: { seconds: 8 } },
    '3': { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' } },
    '4': { class_type: 'UserContinuation', inputs: { source_end: 8, context: 1, strategy: 'guide_redraw', redraw: 0.1 } },
    '5': { class_type: 'SaveVideo', inputs: { video: ['4', 0] } },
    '6': { class_type: 'ExistingModelLoader', inputs: { model_name: 'fixture-int8.safetensors' } },
    '7': { class_type: 'ExistingSampler', inputs: { sampler_name: 'er_sde', model: ['6', 0] } } };
  const raw = JSON.stringify(graph), file = parseWorkflowFile('continuation.json', raw);
  const field = (nodeId: string, inputName: string) => portKey({ nodeId, inputName });
  const draft = { ...emptyMapping('用户续接图'), prompt: field('1', 'text'), output: '5', durationMode: 'seconds' as const, duration: field('2', 'seconds'),
    latent: { ...emptyMapping().latent, enabled: true, optional: true, strategy: 'guide_redraw' as const, file: field('3', 'filename'), sha256: field('3', 'sha256'),
      sourceEnd: field('4', 'source_end'), context: field('4', 'context'), strategyField: field('4', 'strategy'), redraw: field('4', 'redraw'), report: '4' } };
  const input = buildWorkflowRegistration(file, draft, 'scope', 'revision', 'once');
  assert.ok(Value.Check(WorkflowRegisterInputSchema, input)); assert.equal(input.apiJson, raw); assert.deepEqual(file.graph, graph);
  assert.equal(input.latentSlots?.[0]?.format, 'narrativeos-h3-av-v1'); assert.equal(input.latentSlots?.[0]?.sha256Port.inputName, 'sha256');
  assert.equal(input.continuationControls?.strategy, 'guide_redraw');
  assert.equal(input.continuationControls?.reportNodeId, '4');
  const saved = { ...input, workflowRef: 'workflow', version: 2, graphHash: 'graph-hash', createdAt: '2026-10-09' };
  const restored = mappingFromSaved(saved); assert.deepEqual(restored.latent, draft.latent);
  assert.throws(() => buildWorkflowRegistration(file, { ...draft, latent: { ...draft.latent, sourceEnd: '' } }, 'scope', 'revision', 'x'));
  assert.throws(() => buildWorkflowRegistration(file, { ...draft, latent: { ...draft.latent, sha256: field('1', 'text') } }, 'scope', 'revision', 'x'));
  const withoutContinuation = buildWorkflowRegistration(file, { ...draft, latent: { ...draft.latent, enabled: false } }, 'scope', 'revision', 'x');
  assert.equal(withoutContinuation.latentSlots, undefined); assert.equal(withoutContinuation.continuationControls, undefined);
});
