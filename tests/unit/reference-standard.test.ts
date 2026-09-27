import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Value } from '@narrativeos/contracts/common';
import { SceneViewsSchema } from '@narrativeos/contracts/media';
import { prepareVisualPrompt, referenceStandard } from '../../packages/core/src/domain/media/reference-standard.js';

test('场景准备区分缺格草稿、完整生成文字和未执行的画面检查', () => {
  const views = { establishing: 'room', entrance: 'door', actionArea: 'aisle', keyStructure: 'window', spatialConsistency: 'door south, window east' };
  assert.equal(Value.Check(SceneViewsSchema, { ...views, people: 'allowed' }), false);
  const { entrance: _, ...incomplete } = views;
  assert.equal(Value.Check(SceneViewsSchema, incomplete), false);
  assert.equal(prepareVisualPrompt('scene', 'room').status, 'draft');
  assert.equal(prepareVisualPrompt('scene', 'room', { ...views, entrance: '  ' }).status, 'draft');
  const prepared = prepareVisualPrompt('scene', '3D room art direction', views);
  assert.equal(prepared.status, 'prepared');
  assert.match(prepared.executionText!, /3D room art direction/);
  for (const value of Object.values(views)) assert.ok(prepared.executionText!.includes(value));
  assert.equal(prepared.imageInspection, 'not_performed');
  assert.equal(prepareVisualPrompt('storyboard', '人物走入房间').executionText, '人物走入房间');
  assert.equal(prepareVisualPrompt('prop', '蓝色工具包').executionText, '蓝色工具包');
  const first = referenceStandard(); first.scene = 'changed by caller';
  assert.notEqual(referenceStandard().scene, first.scene);
});
