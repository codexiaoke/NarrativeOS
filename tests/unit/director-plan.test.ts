import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProductionState, VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';
import { describeVideoPlan, compareVideoInputs } from '../../packages/core/src/domain/production/director.js';
import { workflowPromptBindings } from '@narrativeos/core/production';

function fixture() {
  const workflow = { workflowRef: 'workflow', version: 1, graphHash: 'hash', name: '用户图',
    graph: { '1': { class_type: 'Text', inputs: { text: '', fps: 24, frames: 260 } } },
    imageSlots: [], promptPort: { nodeId: '1', inputName: 'text' }, frameRatePort: { nodeId: '1', inputName: 'fps' },
    totalFramesPort: { nodeId: '1', inputName: 'frames' },
    durationControl: { unit: 'seconds', port: { nodeId: '1', inputName: 'seconds' } },
  } as unknown as WorkflowRecord;
  const plan = { planRef: 'plan', version: 1, shotRef: 'context', shotVersion: 1, promptRef: 'prompt', promptVersion: 1,
    workflowRef: 'workflow', workflowVersion: 1, references: [], generationMode: 'latent_continuation', generationDuration: 260 / 24,
    continuation: { sourceJobRef: 'source', sha256: 'old-hash', contextSeconds: 22 / 24, sourceEndSeconds: 277 / 24,
      newContentStartSeconds: 22 / 24, newContentDurationSeconds: 238 / 24 },
    nativeTimeline: [{ shotRef: 'context', shotVersion: 1, startSeconds: 0, durationSeconds: 22 / 24 },
      { shotRef: 'action', shotVersion: 1, startSeconds: 22 / 24, durationSeconds: 238 / 24 }],
  } as unknown as VideoPlanRecord;
  const state = { scopeRef: 'scope', revision: 'revision', plans: [plan], workflows: [workflow],
    shots: [{ shotRef: 'context', version: 1, title: '上下文', action: '上一段', durationSeconds: 22 / 24 },
      { shotRef: 'action', version: 1, title: '完整还包', action: '接稳后松手', durationSeconds: 238 / 24 },
      { shotRef: 'action', version: 2, title: '更新后的镜头', action: '另一个动作', durationSeconds: 3 }],
    prompts: [{ promptRef: 'prompt', version: 1, positive: '原稿' }, { promptRef: 'prompt', version: 2, positive: '新稿' }],
    sequences: [{ sequenceRef: 'edit', version: 1, title: '讨论稿', entries: [{ kind: 'shot', entryRef: 'entry', jobRef: 'candidate', sourceInSeconds: 22 / 24, durationSeconds: 8 }] }],
    jobs: [{ jobRef: 'candidate', planRef: 'plan', planVersion: 1 }],
  } as unknown as ProductionState;
  return { state, plan, workflow };
}
test('F-R1 separates 260-frame request, 22-frame context, 238-frame new content and actual edit selection', () => {
  const { state, plan } = fixture(), result = describeVideoPlan(state, plan, []);
  assert.equal(result.duration.requestSeconds, 260 / 24);
  assert.equal(result.duration.contextSeconds, 22 / 24);
  assert.equal(result.duration.newContentSeconds, 238 / 24);
  assert.equal(result.editUses[0]!.durationSeconds, 8);
  assert.equal(result.timeline[1]!.shot!.title, '完整还包');
  assert.equal(result.timeline[0]!.contextOverlapSeconds, 22 / 24);
  assert.equal(result.promptBindings[0]!.text, '原稿');
});
test('frame-controlled and fixed workflow durations use the actual clock; an unbound continuation stays unknown', () => {
  const { state, plan, workflow } = fixture();
  workflow.durationControl!.unit = 'frames'; plan.generationDuration = 260;
  assert.equal(describeVideoPlan(state, plan, []).duration.requestSeconds, 260 / 24);
  delete workflow.durationControl; delete plan.generationDuration;
  assert.equal(describeVideoPlan(state, plan, []).duration.requestSeconds, 260 / 24);
  delete plan.continuation;
  const pending = describeVideoPlan(state, plan, []);
  assert.equal(pending.duration.newContentSeconds, undefined);
  assert.equal(pending.duration.contextSeconds, undefined);
  assert.ok(pending.unknowns.some(note => note.includes('来源尚未绑定')));
});
test('input comparison catches each previously omitted input even when all prompt words and images are unchanged', () => {
  for (const [label, mutate] of [
    ['镜头与时间线', (p: VideoPlanRecord) => { p.shotRef = 'another-shot'; }],
    ['镜头与时间线', (p: VideoPlanRecord) => { p.nativeTimeline![1]!.startSeconds += 0.1; }],
    ['生成方式', (p: VideoPlanRecord) => { p.generationMode = 'independent'; }],
    ['续接来源与窗口', (p: VideoPlanRecord) => { p.continuation!.sourceJobRef = 'different-source'; }],
    ['续接来源与窗口', (p: VideoPlanRecord) => { p.continuation!.sha256 = 'different-hash'; }],
    ['续接来源与窗口', (p: VideoPlanRecord) => { p.continuation!.sourceEndSeconds -= 0.1; }],
    ['续接来源与窗口', (p: VideoPlanRecord) => { p.continuation!.redrawStrength = 0.3; }],
  ] as const) {
    const { state, plan } = fixture(), other = structuredClone(plan); other.version = 2; mutate(other); state.plans.push(other);
    assert.deepEqual(compareVideoInputs(state, { planRef: 'plan', planVersion: 1 }, { planRef: 'plan', planVersion: 2 }).changes, [label]);
  }
});
test('same graph with changed prompt input mapping is a difference; missing historical data cannot claim equality', () => {
  const { state, plan, workflow } = fixture();
  state.workflows.push({ ...workflow, version: 2, promptPort: { nodeId: '2', inputName: 'text' } });
  state.plans.push({ ...plan, version: 2, workflowVersion: 2 });
  const compare = () => compareVideoInputs(state, { planRef: 'plan', planVersion: 1 }, { planRef: 'plan', planVersion: 2 });
  assert.deepEqual(compare().changes, ['工作流图与输入映射']);
  state.prompts = []; state.workflows = [];
  assert.ok(compare().unknowns.includes('缺少历史提示词'));
  assert.ok(compare().unknowns.includes('缺少历史工作流'));
});
test('shared prompt mapping preserves mirrors, per-shot text, joins and final overwrite order', () => {
  const { workflow } = fixture(), port = (inputName: string) => ({ nodeId: '1', inputName });
  Object.assign(workflow, { promptMirrors: [port('mirror')], globalPromptPort: port('global'), negativePort: port('negative'),
    shotPromptSlots: [{ slotId: 'first', port: port('local1') }, { slotId: 'second', port: port('local2') }],
    shotPromptJoin: { port: port('joined'), separator: ' | ' } });
  const result = workflowPromptBindings(workflow, { prompt: 'shared', globalPrompt: 'space', shotPrompts: [{ slotId: 'first', prompt: 'offer' }, { slotId: 'second', prompt: 'receive' }] });
  assert.deepEqual(Object.fromEntries(result.map(row => [row.port.inputName, row.text])), { text: 'shared', mirror: 'shared', local1: 'offer', local2: 'receive', joined: 'offer | receive', global: 'space', negative: '' });
});
