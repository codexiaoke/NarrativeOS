import { BusinessError, Value } from '@narrativeos/contracts/common';
import { WorkflowGraphSchema, type WorkflowGraph, type WorkflowRecord, type WorkflowRegisterInput } from '@narrativeos/contracts/production';
import type { System } from '../../ports/system.js';
import { skippableH3ImageSlot } from './image-references.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
type Port = { nodeId: string; inputName: string; jsonPath?: (string | number)[] };
export type WorkflowRegistration = Omit<WorkflowRegisterInput, 'scopeRef' | 'expectedProductionRevision' | 'idempotencyKey'>;
export function workflowPort(graph: WorkflowGraph, target: Port) {
  const node = graph[target.nodeId] ?? invalid('工作流映射的节点不存在。');
  if (!(target.inputName in node.inputs)) invalid('工作流映射的输入端口不存在。');
  let value: unknown = node.inputs[target.inputName];
  if (target.jsonPath?.length) {
    if (Array.isArray(value)) invalid('工作流映射不能进入节点连线。');
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch { invalid('工作流映射的时间线不是有效 JSON。'); }
    }
    for (const key of target.jsonPath) {
      if (typeof key === 'string' && ['__proto__', 'prototype', 'constructor'].includes(key)) invalid('工作流映射包含无效路径。');
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) invalid('工作流映射的时间线字段不存在。');
      value = (value as Record<string | number, unknown>)[key];
    }
  }
  if (Array.isArray(value) || (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')) invalid('工作流映射必须指向可替换的文本或文件名输入，不能覆盖图的连线。');
  return value;
}
export function workflowNumericPort(graph: WorkflowGraph, target: Port) {
  const value = workflowPort(graph, target);
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)))
    invalid('时长映射必须指向数值输入。');
  return Number(value);
}

export function registerWorkflowRecord(input: WorkflowRegistration, system: System, previous?: WorkflowRecord): WorkflowRecord {
  let parsed: unknown;
  try { parsed = JSON.parse(input.apiJson); } catch { invalid('请导入有效的 ComfyUI API JSON 文件。'); }
  if (!Value.Check(WorkflowGraphSchema, parsed)) invalid('请用户导出并提供 API 调用图；不接受普通编辑器图，也不会自动转换或修补。');
  const graph = parsed as WorkflowGraph;
  if (input.source.kind !== 'user') invalid('工作流须来自用户提供的 API 文件；没有可用工作流时先与用户确认。');
  if (!Object.keys(graph).length) invalid('工作流不能为空。');
  const occupied: Port[] = [];
  const overlaps = (a: Port, b: Port) => {
    if (a.nodeId !== b.nodeId || a.inputName !== b.inputName) return false;
    const left = a.jsonPath ?? [], right = b.jsonPath ?? [];
    return left.slice(0, Math.min(left.length, right.length)).every((part, index) => part === right[index]);
  };
  const claim = (target: Port, expected: 'string' | 'number') => {
    if (occupied.some(other => overlaps(other, target))) invalid('工作流的两个参数不能覆盖同一字段。');
    occupied.push(target);
    const value = workflowPort(graph, target);
    if (expected === 'string' && typeof value !== 'string') invalid('提示词或参考图映射必须指向文本字段。');
    if (expected === 'number' && typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)))
      invalid('时长映射必须指向数值字段。');
  };
  claim(input.promptPort, 'string');
  for (const target of input.promptMirrors ?? []) claim(target, 'string');
  if (input.globalPromptPort) claim(input.globalPromptPort, 'string');
  if (input.negativeMirrors?.length && !input.negativePort) invalid('负面提示的镜像字段需要主输入映射。');
  if (input.negativePort) claim(input.negativePort, 'string');
  for (const target of input.negativeMirrors ?? []) claim(target, 'string');
  if (input.durationControl) {
    const control = input.durationControl, defaultValue = workflowNumericPort(graph, control.port);
    if (control.minimum > control.maximum || defaultValue < control.minimum || defaultValue > control.maximum ||
      (control.integer && !Number.isInteger(defaultValue)) || (control.unit === 'frames' && !control.integer))
      invalid('工作流的时长范围与当前数值不一致。');
    claim(control.port, 'number');
  }
  if (input.shotPromptSlots?.length) {
    if (input.durationControl) invalid('固定多镜头时间线不能同时登记独立可调总时长。');
    if (!input.frameRatePort || !input.totalFramesPort) invalid('多镜头工作流须映射帧率和总帧数。');
    const frameRate = workflowNumericPort(graph, input.frameRatePort ?? invalid('缺少帧率映射。'));
    const totalFrames = workflowNumericPort(graph, input.totalFramesPort ?? invalid('缺少总帧数映射。'));
    if (!Number.isInteger(frameRate) || frameRate < 1 || frameRate > 120 || !Number.isInteger(totalFrames)) invalid('多镜头时间线帧率或总帧数无效。');
    const promptSlotIds = new Set<string>(); let nextFrame = 0;
    for (const segment of input.shotPromptSlots) {
      if (promptSlotIds.has(segment.slotId)) invalid('多镜头提示词槽位重复。');
      promptSlotIds.add(segment.slotId);
      const start = workflowNumericPort(graph, segment.startFramesPort), length = workflowNumericPort(graph, segment.lengthFramesPort);
      if (!Number.isInteger(start) || !Number.isInteger(length) || start !== nextFrame || length < 1 || length / frameRate > 30)
        invalid('多镜头时间线须从零开始、无重叠连续排列，且单镜不超过三十秒。');
      nextFrame += length;
      claim(segment.port, 'string');
      for (const target of segment.mirrorPorts ?? []) claim(target, 'string');
      if (segment.negativeMirrors?.length && !segment.negativePort) invalid('镜头负面提示的镜像字段需要主输入映射。');
      if (segment.negativePort) claim(segment.negativePort, 'string');
      for (const target of segment.negativeMirrors ?? []) claim(target, 'string');
    }
    if (nextFrame !== totalFrames) invalid('多镜头时间线各段帧数与总帧数不一致。');
    if (input.shotPromptJoin) {
      claim(input.shotPromptJoin.port, 'string');
      const joined = workflowPort(graph, input.shotPromptJoin.port);
      if (typeof joined !== 'string' || joined.split(input.shotPromptJoin.separator).length !== input.shotPromptSlots.length)
        invalid('拼接提示词的段数与时间线镜头数量不一致。');
    }
  } else if (input.shotPromptJoin) invalid('拼接提示词须与多镜头槽位一起登记。');
  // Timing ports are read-only unless the duration control explicitly targets them.
  if (input.frameRatePort) {
    const fps = workflowNumericPort(graph, input.frameRatePort);
    if (fps <= 0 || fps > 120) invalid('工作流帧率无效。');
    if (input.latentSlots?.some(slot => slot.format === 'narrativeos-h3-av-v1') && fps !== 24)
      invalid('H3联合潜空间须声明24帧每秒的原生采样时钟，不能登记输出重定时帧率来核对十五秒上限。');
  }
  if (input.totalFramesPort && (!input.frameRatePort || workflowNumericPort(graph, input.totalFramesPort) <= 0))
    invalid('固定帧数需要可读取的正帧率和总帧数。');
  if (input.durationControl?.unit === 'frames' && !input.frameRatePort)
    invalid('按帧控制时长须映射原图的帧率，不能猜测片长。');
  if (input.latentSlots?.length && !input.durationControl && (!input.totalFramesPort || !input.frameRatePort))
    invalid('H3潜空间工作流须声明采样时长，或原生总帧数与24帧采样时钟，不能在付费执行后再猜窗口。');
  if (!graph[input.outputNodeId]) invalid('工作流输出节点不存在。');
  if (input.outputPackNodeId && graph[input.outputPackNodeId]?.class_type !== 'NarrativeOSOutputPack') invalid('输出归档节点不受支持或不存在。');
  const slotIds = new Set<string>();
  for (const slot of input.imageSlots) {
    if (slotIds.has(slot.slotId)) invalid('参考图槽位重复。');
    if (slot.shotSlotId && !input.shotPromptSlots?.some(item => item.slotId === slot.shotSlotId)) invalid('参考图关联了不存在的镜头槽位。');
    slotIds.add(slot.slotId);
    claim(slot.port, 'string');
    for (const target of slot.mirrorPorts ?? []) claim(target, 'string');
    if (slot.optional && [slot.port, ...(slot.mirrorPorts ?? [])].some(target => graph[target.nodeId]?.class_type === 'LoadImage') &&
      !skippableH3ImageSlot(graph, slot)) invalid('可选LoadImage只能用于独立的H3图片参考支路，不能同时连接尺寸、遮罩或其他节点。');
    if (slot.optional && !skippableH3ImageSlot(graph, slot) && [slot.port, ...(slot.mirrorPorts ?? [])].some(target => workflowPort(graph, target) !== ''))
      invalid('可选参考图的原始输入及镜像必须为空；请提供本身支持空参考的 API 图。');
  }
  for (const slot of input.referenceMediaSlots ?? []) {
    if (slotIds.has(slot.slotId)) invalid('参考素材槽位重复。');
    if (slot.shotSlotId && !input.shotPromptSlots?.some(item => item.slotId === slot.shotSlotId)) invalid('参考素材关联了不存在的镜头槽位。');
    slotIds.add(slot.slotId);
    claim(slot.port, 'string');
    for (const target of slot.mirrorPorts ?? []) claim(target, 'string');
    if (slot.optional && [slot.port, ...(slot.mirrorPorts ?? [])].some(target => workflowPort(graph, target) !== ''))
      invalid('可选音视频的原始输入及镜像必须为空；请提供本身支持空参考的 API 图。');
  }
  for (const slot of input.latentSlots ?? []) {
    if (slotIds.has(slot.slotId)) invalid('潜变量槽位与其他参考槽位重复。');
    slotIds.add(slot.slotId);
    if (graph[slot.port.nodeId]?.class_type !== 'NarrativeOSH3LatentLoader' || slot.port.inputName !== 'filename' || slot.port.jsonPath ||
      slot.sha256Port.nodeId !== slot.port.nodeId || slot.sha256Port.inputName !== 'sha256' || slot.sha256Port.jsonPath)
      invalid('H3潜变量必须映射到已存在的安全Loader文件名和SHA256输入，不能替换LATENT连线或任意文件读取节点。');
    claim(slot.port, 'string'); claim(slot.sha256Port, 'string');
    for (const target of slot.mirrorPorts ?? []) claim(target, 'string');
    if (slot.optional && [slot.port, slot.sha256Port, ...(slot.mirrorPorts ?? [])].some(target => workflowPort(graph, target) !== ''))
      invalid('可选潜变量输入及哈希须在用户原图中为空，不能把有默认来源的输入当作跳过。');
  }
  if (!!input.latentSlots?.length !== !!input.continuationControls)
    invalid('潜变量槽位与续接边界映射须一起登记；软件不会自动补续接节点。');
  if (input.continuationControls) {
    const controls = input.continuationControls;
    if (controls.reportNodeId && !graph[controls.reportNodeId]) invalid('声明的续接运行报告节点不存在。');
    claim(controls.sourceEndPort, 'number'); claim(controls.contextPort, 'number');
    if ([controls.sourceEndPort, controls.contextPort].some(target => workflowNumericPort(graph, target) <= 0 ||
      (controls.unit === 'frames' && !Number.isInteger(workflowNumericPort(graph, target)))))
      invalid('续接边界映射须指向原图中有效的正秒数或完整帧数。');
    if (controls.strategyPort) {
      claim(controls.strategyPort, 'string');
      if (workflowPort(graph, controls.strategyPort) !== controls.strategy) invalid('续接策略声明与原图输入不一致。');
    }
    if (controls.strategy === 'guide_redraw') {
      if (!controls.redrawPort) invalid('引导加重绘需要明确的重绘输入映射。');
      claim(controls.redrawPort!, 'number');
      const strength = workflowNumericPort(graph, controls.redrawPort!);
      if (strength <= 0 || strength > 1) invalid('原图软重绘强度须大于零且不超过一。');
    } else if (controls.redrawPort) invalid('当前续接策略不能声明软重绘输入。');
    const native = graph[controls.sourceEndPort.nodeId];
    if (native?.class_type === 'NarrativeOSH3Continuation' || graph[controls.contextPort.nodeId]?.class_type === 'NarrativeOSH3Continuation') {
      if (native?.class_type !== 'NarrativeOSH3Continuation' || controls.unit !== 'frames' || controls.sourceEndPort.inputName !== 'source_end_frames' ||
        controls.contextPort.nodeId !== controls.sourceEndPort.nodeId || controls.contextPort.inputName !== 'context_frames' ||
        controls.sourceEndPort.jsonPath || controls.contextPort.jsonPath || native.inputs.strategy !== controls.strategy)
        invalid('原生H3续接的帧边界和策略声明须对应同一原图节点，不能改变或猜测实际输入。');
      if (controls.strategyPort && (controls.strategyPort.nodeId !== controls.sourceEndPort.nodeId || controls.strategyPort.inputName !== 'strategy' || controls.strategyPort.jsonPath))
        invalid('原生H3策略映射必须对应续接节点本身。');
      if (controls.strategy === 'guide_redraw' && (controls.redrawPort?.nodeId !== controls.sourceEndPort.nodeId || controls.redrawPort.inputName !== 'redraw_strength' || controls.redrawPort.jsonPath))
        invalid('原生H3软重绘映射必须对应续接节点本身。');
      if (controls.strategy !== 'guide_redraw' && native!.inputs.redraw_strength !== undefined && native!.inputs.redraw_strength !== 0)
        invalid('原生H3引导或硬保护策略的原图重绘强度须为零，不能把软重绘当硬锁。');
    }
  }
  const readOnlyTiming = [input.frameRatePort, input.totalFramesPort,
    ...(input.shotPromptSlots ?? []).flatMap(slot => [slot.startFramesPort, slot.lengthFramesPort])].filter((value): value is Port => !!value);
  for (const target of readOnlyTiming) {
    for (const writable of occupied) {
      if (overlaps(writable, target) && !(input.durationControl?.unit === 'frames' &&
        writable === input.durationControl.port && target === input.totalFramesPort))
        invalid('提示词、参考或时长映射不能覆盖只读时间线参数。');
    }
  }
  if (previous && previous.graphHash !== system.fingerprint(graph))
    invalid('已导入的 API 图不可修改；请用户提供新的 API 文件并作为另一份工作流导入。');
  const workflowRef = previous?.workflowRef ?? system.newRef('workflow'), version = (previous?.version ?? 0) + 1;
  return { workflowRef, version, name: input.name, graph, graphHash: system.fingerprint(graph),
    promptPort: input.promptPort, ...(input.globalPromptPort ? { globalPromptPort: input.globalPromptPort } : {}),
    ...(input.promptMirrors ? { promptMirrors: input.promptMirrors } : {}),
    ...(input.negativePort ? { negativePort: input.negativePort } : {}),
    ...(input.negativeMirrors ? { negativeMirrors: input.negativeMirrors } : {}),
    imageSlots: input.imageSlots, outputNodeId: input.outputNodeId, ...(input.outputPackNodeId ? { outputPackNodeId: input.outputPackNodeId } : {}),
    ...(input.referenceMediaSlots ? { referenceMediaSlots: input.referenceMediaSlots } : {}),
    ...(input.latentSlots ? { latentSlots: input.latentSlots } : {}),
    ...(input.continuationControls ? { continuationControls: input.continuationControls } : {}),
    ...(input.shotPromptSlots ? { shotPromptSlots: input.shotPromptSlots } : {}),
    ...(input.frameRatePort ? { frameRatePort: input.frameRatePort } : {}),
    ...(input.totalFramesPort ? { totalFramesPort: input.totalFramesPort } : {}),
    ...(input.shotPromptJoin ? { shotPromptJoin: input.shotPromptJoin } : {}),
    ...(input.durationControl ? { durationControl: input.durationControl } : {}),
    importedFileName: input.fileName, sourceDefinition: structuredClone(graph), sourceHash: system.fingerprint(input.apiJson),
    source: input.source, createdAt: system.now() };

}
