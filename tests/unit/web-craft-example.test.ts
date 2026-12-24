import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CraftRecord } from '@narrativeos/contracts/craft';
import { exampleReading } from '../../apps/web/src/features/craft/example-reading.js';

test('改编示例阅读保留原文、取舍、具名对应和有说话人的完整正文', () => {
  const catalog = JSON.parse(readFileSync('craft/catalog.json', 'utf8')) as CraftRecord[];
  const example = catalog.find(row => row.entryRef === 'craft:example:saturday-class')!;
  assert.ok(example.kind === 'example');
  const original = example.content.find(row => row.payload.entityType === 'Source')!;
  const plan = example.content.find(row => row.payload.entityType === 'AdaptationPlan')!;
  const scene = example.content.find(row => row.payload.entityType === 'Scene')!;
  assert.ok(original.payload.entityType === 'Source' && plan.payload.entityType === 'AdaptationPlan' && scene.payload.entityType === 'Scene');
  const sections = exampleReading(example.content);
  assert.equal(sections.find(row => row.key === original.localRef)?.paragraphs[0]?.text, original.payload.data.excerpt);
  const explanation = sections.find(row => row.key === plan.localRef)!.paragraphs.map(row => row.text).join('\n');
  for (const value of [plan.payload.data.scope, plan.payload.data.retained, plan.payload.data.changes, original.payload.data.title, scene.payload.data.title]) assert.ok(explanation.includes(value!));
  const script = sections.find(row => row.key === scene.localRef)!.paragraphs;
  assert.equal(script.length, scene.payload.data.blocks!.length);
  for (const [index, block] of scene.payload.data.blocks!.entries()) {
    assert.ok(script[index]!.text.endsWith(block.text));
    if (block.kind === 'dialogue') assert.ok(script[index]!.text.startsWith(block.speakerRef === 'new:lin' ? '林乔：' : '何姐：'));
    assert.equal(script[index]!.dialogue, block.kind === 'dialogue');
  }
});
