import type { ProductionState, VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';
import type { VideoPlanReadOutput, VideoPlanSelection, VideoInputsCompareOutput } from '@narrativeos/contracts/production/director';
import { workflowPromptBindings } from './prompt-bindings.js';
import { workflowNumericPort } from './workflow-registration.js';

type Records = Pick<ProductionState, 'scopeRef' | 'revision' | 'shots' | 'prompts' | 'workflows' | 'plans' | 'jobs' | 'sequences'>;
const exactPlan = (state: Records, selection: VideoPlanSelection) => state.plans.find(row => row.planRef === selection.planRef && row.version === selection.planVersion);
const exactWorkflow = (state: Records, plan: VideoPlanRecord) => state.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion);
function promptsFor(state: Records, plan: VideoPlanRecord) {
  return [{ promptRef: plan.promptRef, promptVersion: plan.promptVersion }, ...(plan.shotPrompts ?? [])]
    .map(binding => state.prompts.find(row => row.promptRef === binding.promptRef && row.version === binding.promptVersion));
}
function requestSeconds(workflow: WorkflowRecord, plan: VideoPlanRecord): number | undefined {
  try {
    const control = workflow.durationControl;
    if (control?.unit === 'seconds') return plan.generationDuration;
    const fps = workflow.latentSlots?.some(slot => slot.format === 'narrativeos-h3-av-v1') ? 24
      : workflow.frameRatePort ? workflowNumericPort(workflow.graph, workflow.frameRatePort) : undefined;
    const frames = control?.unit === 'frames' ? plan.generationDuration
      : workflow.totalFramesPort ? workflowNumericPort(workflow.graph, workflow.totalFramesPort) : undefined;
    return fps && frames !== undefined && Number.isFinite(frames / fps) ? frames / fps : undefined;
  } catch { return undefined; }
}
// Only expose picture numbers proved by the imported H3 graph's direct wiring.
// Slot order, names, optional gaps and prompt subject numbers are not image order.
export function describePictureBindings(workflow: WorkflowRecord, plan: VideoPlanRecord): NonNullable<VideoPlanReadOutput['imageBindings']> {
  const bindings = workflow.imageSlots.flatMap(slot => {
    if (!plan.references.some(reference => reference.slotId === slot.slotId)) return [];
    const ports = [slot.port, ...(slot.mirrorPorts ?? [])];
    const numbers = new Set<number>();
    for (const node of Object.values(workflow.graph)) {
      if (node.class_type !== 'MiniMaxH3ReferenceToVideo') continue;
      for (const [name, value] of Object.entries(node.inputs)) {
        const match = /^ref_images\.ref_image_([0-8])$/.exec(name);
        if (!match || !Array.isArray(value) || value.length !== 2 || value[1] !== 0) continue;
        if (ports.some(port => port.nodeId === value[0] && port.inputName === 'image'
          && !port.jsonPath?.length && workflow.graph[port.nodeId]?.class_type === 'LoadImage')) numbers.add(Number(match[1]) + 1);
      }
    }
    return numbers.size === 1 ? [{ slotId: slot.slotId, pictureNumber: [...numbers][0]! }] : [];
  });
  return bindings.filter(binding => bindings.filter(other => other.pictureNumber === binding.pictureNumber).length === 1);
}
export function describeVideoPlan(state: Records, plan: VideoPlanRecord, reviewReasons: string[]): VideoPlanReadOutput {
  const workflow = exactWorkflow(state, plan), unknowns: string[] = [];
  if (!workflow && !plan.api) unknowns.push('缺少准确版本的工作流，不能确认输入映射和请求时长。');
  const boundPrompts = promptsFor(state, plan), [shared, ...segments] = boundPrompts;
  if (boundPrompts.some(row => !row)) unknowns.push('缺少准确版本的提示词，不能确认完整输入。');
  let promptBindings: VideoPlanReadOutput['promptBindings'] = [];
  if (workflow && shared && segments.every(row => !!row)) {
    try { promptBindings = workflowPromptBindings(workflow, { prompt: shared.positive,
      ...(shared.global ? { globalPrompt: shared.global } : {}), ...(shared.negative ? { negativePrompt: shared.negative } : {}),
      ...(plan.shotPrompts ? { shotPrompts: plan.shotPrompts.map((row, i) => ({ slotId: row.slotId, prompt: segments[i]!.positive,
        ...(segments[i]!.negative ? { negativePrompt: segments[i]!.negative } : {}) })) } : {}),
    }); } catch { unknowns.push('提示词槽位绑定不完整，无法预览实际传入文本。'); }
  }
  const request = plan.api ? plan.generationDuration : workflow ? requestSeconds(workflow, plan) : undefined;
  if (request === undefined) unknowns.push('请求时长缺少可核对依据。');
  const continuation = plan.continuation, duration: VideoPlanReadOutput['duration'] = {};
  if (request !== undefined) duration.requestSeconds = request;
  if (plan.generationMode === 'independent') {
    duration.contextSeconds = 0; duration.newContentStartSeconds = 0;
    if (request !== undefined) duration.newContentSeconds = request;
  } else if (plan.generationMode === 'latent_continuation' && continuation) {
    Object.assign(duration, { contextSeconds: continuation.contextSeconds, newContentStartSeconds: continuation.newContentStartSeconds,
      newContentSeconds: continuation.newContentDurationSeconds, sourceStartSeconds: continuation.sourceEndSeconds - continuation.contextSeconds,
      sourceEndSeconds: continuation.sourceEndSeconds });
  } else unknowns.push(plan.generationMode ? '续接来源尚未绑定；重复上下文与新增内容时长待确认。' : '生成方式尚未确定；新增内容时长待确认。');
  let cursor = 0;
  const entries = plan.nativeTimeline ?? plan.shotPrompts?.map(row => {
    const startSeconds = cursor; cursor += row.durationSeconds; return { ...row, startSeconds };
  }) ?? [{ shotRef: plan.shotRef, shotVersion: plan.shotVersion, startSeconds: 0,
    durationSeconds: state.shots.find(row => row.shotRef === plan.shotRef && row.version === plan.shotVersion)?.durationSeconds ?? request ?? 0 }];
  const timeline = entries.map(row => {
    const shot = state.shots.find(item => item.shotRef === row.shotRef && item.version === row.shotVersion);
    if (!shot) unknowns.push(`缺少镜头 ${row.shotRef} 第 ${row.shotVersion} 版。`);
    return { shotRef: row.shotRef, shotVersion: row.shotVersion, startSeconds: row.startSeconds, durationSeconds: row.durationSeconds,
      ...(duration.newContentStartSeconds === undefined ? {} : { contextOverlapSeconds: Math.max(0, Math.min(row.startSeconds + row.durationSeconds, duration.newContentStartSeconds) - row.startSeconds) }),
      ...(shot ? { shot } : {}) };
  });
  const editUses = state.sequences.flatMap(sequence => sequence.entries.flatMap(entry => {
    if (entry.kind !== 'shot' || !entry.jobRef) return [];
    const job = state.jobs.find(row => row.jobRef === entry.jobRef);
    return job?.planRef === plan.planRef && job.planVersion === plan.version ? [{ sequenceRef: sequence.sequenceRef, sequenceVersion: sequence.version,
      title: sequence.title, entryRef: entry.entryRef, jobRef: entry.jobRef, sourceInSeconds: entry.sourceInSeconds, durationSeconds: entry.durationSeconds }] : [];
  }));
  const summary = workflow ? (({ graph: _graph, sourceDefinition: _sourceDefinition, ...row }) => row)(workflow) : undefined;
  return { scopeRef: state.scopeRef, revision: state.revision, plan, ...(summary ? { workflow: summary } : {}), timeline,
    prompts: boundPrompts.filter(row => !!row), promptBindings, imageBindings: plan.api ? plan.references.map((row, index) => ({ slotId: row.slotId, pictureNumber: index + 1 })) : workflow ? describePictureBindings(workflow, plan) : [],
    ...(plan.api && shared && request !== undefined ? { apiRequest: { ...plan.api, prompt: shared.positive, durationSeconds: request } } : {}),
    promptBoundary: plan.api ? 'declared_api_inputs' : 'declared_workflow_inputs', duration, editUses, reviewReasons, unknowns };
}

// Compare frozen selections, never the latest shot/prompt of the same identity.
export function compareVideoInputs(state: Records, left: VideoPlanSelection, right: VideoPlanSelection): VideoInputsCompareOutput {
  const a = exactPlan(state, left), b = exactPlan(state, right), changes: string[] = [], unknowns: string[] = [];
  const result = () => ({ scopeRef: state.scopeRef, revision: state.revision, left, right, changes, unknowns: [...new Set(unknowns)], basis: 'saved_plan_versions' as const });
  if (!a || !b) { unknowns.push('历史方案不完整'); return result(); }
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;
  const compare = (label: string, x: unknown, y: unknown) => { if (JSON.stringify(canonical(x)) !== JSON.stringify(canonical(y))) changes.push(label); };
  const prompts = (plan: VideoPlanRecord) => promptsFor(state, plan).map(row => {
    if (!row) { unknowns.push('缺少历史提示词'); return null; }
    return [row.positive, row.global ?? '', row.negative ?? '', row.modelContext ?? {}];
  });
  compare('提示词', prompts(a), prompts(b));
  const workflow = (plan: VideoPlanRecord) => {
    if (plan.api) return plan.api;
    const row = exactWorkflow(state, plan);
    if (!row) { unknowns.push('缺少历史工作流'); return null; }
    const { workflowRef: _ref, version: _version, name: _name, createdAt: _at, source: _source, importedFileName: _file,
      presetSource: _preset, graph: _graph, sourceDefinition: _definition, ...execution } = row;
    return execution;
  };
  compare(a.api || b.api ? '生成来源与API参数' : '工作流图与输入映射', workflow(a), workflow(b));
  const ordered = <T extends { slotId: string }>(rows: readonly T[]) => [...rows].sort((a, b) => a.slotId.localeCompare(b.slotId));
  compare('参考图', ordered(a.references), ordered(b.references));
  compare('参考音视频', ordered(a.mediaReferences ?? []), ordered(b.mediaReferences ?? []));
  const timeline = (plan: VideoPlanRecord) => [plan.shotRef, plan.shotVersion, plan.narrativeFingerprint,
    plan.nativeTimeline ?? [], plan.shotPrompts?.map(({ promptRef: _p, promptVersion: _v, ...row }) => row) ?? []];
  compare('镜头与时间线', timeline(a), timeline(b));
  compare('生成长度', a.generationDuration, b.generationDuration);
  compare('生成方式', a.generationMode, b.generationMode);
  compare('续接来源与窗口', a.continuation, b.continuation);
  compare('连接意图', a.connectionIntent, b.connectionIntent);
  compare('节拍安排', a.pacing, b.pacing);
  return result();
}
