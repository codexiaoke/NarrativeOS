import type { WorkflowGraph } from '@narrativeos/contracts/production';

type UiInput = { name: string; link?: number | null; widget?: { name: string } };
type UiNode = { id: number; type: string; mode?: number; inputs?: UiInput[];
  widgets_values?: unknown[] | Record<string, unknown>; widgets_values_named?: Record<string, unknown> };
type UiWorkflow = { nodes: UiNode[]; links: unknown[][] };
type ObjectInfo = Record<string, { input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } }>;
const frontend = new Set(['SetNode', 'GetNode', 'Note', 'MarkdownNote', 'Label (rgthree)', 'Reroute']);
// Some custom nodes keep their widgets in a fixed array even when the UI export omits
// the corresponding input descriptors. The order belongs to the node type, not to a
// specific user workflow or model file.
const widgetOrder: Record<string, readonly string[]> = {
  LTXDirector: ['start_second', 'end_second', 'duration_seconds', 'start_frame', 'end_frame', 'duration_frames',
    'timeline_data', 'local_prompts', 'segment_lengths', 'epsilon', 'guide_strength', 'use_custom_audio',
    'use_custom_motion', 'inpaint_audio', 'frame_rate', 'display_mode', 'custom_width', 'custom_height',
    'resize_method', 'divisible_by', 'img_compression', 'override_audio', 'global_prompt'],
  MiniMaxH3Director: ['task_type', 'global_prompt', 'bd_grp_sample', 'cfg', 'seed', '_seed_control',
    'frame_rate', 'width', 'height', 'ref_max_size', 'total_frames', 'timeline_data', 'bd_grp_advanced',
    'steps', 'sampler', 'scheduler', 'shift_video', 'shift_audio', 'bd_grp_perf',
    'clear_vram_between_segments', 'clear_vram_before_refine', '_extra'],
};
function record(value: unknown): Record<string, unknown> | undefined { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined; }
function scalarWidget(schema: unknown): boolean {
  if (!Array.isArray(schema)) return false;
  const [kind, rawOptions] = schema, options = record(rawOptions);
  return options?.forceInput !== true && (Array.isArray(kind) ||
    ['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO', 'COMFY_DYNAMICCOMBO_V3'].includes(kind));
}
function autogrowInput(schema: unknown): boolean {
  return Array.isArray(schema) && schema[0] === 'COMFY_AUTOGROW_V3';
}
function dynamicOptionFields(schema: unknown, selected: unknown): { required: string[]; allowed: Set<string> } | undefined {
  if (!Array.isArray(schema) || schema[0] !== 'COMFY_DYNAMICCOMBO_V3') return undefined;
  const options = record(schema[1])?.options;
  if (!Array.isArray(options)) return undefined;
  const option = options.map(record).find(item => item?.key === selected);
  const fields = record(option?.inputs);
  if (!fields) return undefined;
  const required = Object.keys(record(fields.required) ?? {});
  return { required, allowed: new Set([...required, ...Object.keys(record(fields.optional) ?? {})]) };
}
function validUi(value: unknown): value is UiWorkflow {
  const row = record(value);
  return !!row && Array.isArray(row.nodes) && Array.isArray(row.links) && row.nodes.every(item => {
    const node = record(item); return node && Number.isInteger(node.id) && typeof node.type === 'string';
  });
}
export function convertUiWorkflow(ui: unknown, info: unknown): WorkflowGraph {
  if (!validUi(ui) || !record(info)) throw new Error('不是可解析的 ComfyUI 网页工作流或节点目录。');
  const nodeMap = new Map(ui.nodes.map(node => [node.id, node]));
  const links = new Map<number, { originId: number; originSlot: number }>();
  for (const link of ui.links) {
    if (!Array.isArray(link) || !Number.isInteger(link[0]) || !Number.isInteger(link[1]) || !Number.isInteger(link[2])) throw new Error('工作流连线数据无效。');
    links.set(link[0] as number, { originId: link[1] as number, originSlot: link[2] as number });
  }
  const variables = new Map<string, UiNode>();
  for (const node of ui.nodes) if (node.type === 'SetNode') {
    const name = Array.isArray(node.widgets_values) ? node.widgets_values[0] : undefined;
    if (typeof name !== 'string' || variables.has(name)) throw new Error('工作流的 Set/Get 变量缺失或重复，无法安全转换。');
    variables.set(name, node);
  }
  function resolve(linkId: number, seen = new Set<number>()): [string, number] {
    if (seen.has(linkId)) throw new Error('工作流包含循环转接。'); seen.add(linkId);
    const link = links.get(linkId); if (!link) throw new Error('工作流引用了不存在的连线。');
    const origin = nodeMap.get(link.originId); if (!origin) throw new Error('工作流引用了不存在的节点。');
    if (origin.type === 'GetNode') {
      const name = Array.isArray(origin.widgets_values) ? origin.widgets_values[0] : undefined;
      const setter = typeof name === 'string' ? variables.get(name) : undefined;
      const inner = setter?.inputs?.[0]?.link;
      if (typeof inner !== 'number') throw new Error('工作流 Get 变量没有有效来源。');
      return resolve(inner, seen);
    }
    if (origin.type === 'Reroute') {
      const inner = origin.inputs?.[0]?.link;
      if (typeof inner !== 'number') throw new Error('工作流转接节点没有有效来源。');
      return resolve(inner, seen);
    }
    if (frontend.has(origin.type)) throw new Error(`工作流包含无法执行的前端节点：${origin.type}`);
    return [String(origin.id), link.originSlot];
  }
  const catalog = info as ObjectInfo;
  const graph: WorkflowGraph = {};
  for (const node of ui.nodes) {
    if (frontend.has(node.type) || node.mode === 2) continue;
    if (node.mode === 4) throw new Error(`工作流节点 ${node.id} 处于旁路模式，请先在 ComfyUI 中导出 API 工作流。`);
    const definition = catalog[node.type]; if (!definition) throw new Error(`云端缺少工作流节点：${node.type}`);
    const schemas = { ...(definition.input?.required ?? {}), ...(definition.input?.optional ?? {}) };
    const declared = new Set(Object.keys(schemas));
    const autogrow = Object.keys(schemas).filter(name => autogrowInput(schemas[name]));
    const inputs: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(node.widgets_values_named ?? {}))
      if (declared.has(name) && value !== undefined && value !== null) inputs[name] = value;
    const ordered = widgetOrder[node.type];
    if (ordered && Array.isArray(node.widgets_values)) {
      for (let index = 0; index < ordered.length; index++) {
        const name = ordered[index], value = node.widgets_values[index];
        if (name && declared.has(name) && !(name in inputs) && value !== undefined && value !== null) inputs[name] = value;
      }
    } else if (Array.isArray(node.widgets_values) && !(node.inputs ?? []).some(input => input.widget)) {
      // ComfyUI UI exports may omit scalar input descriptors altogether. For ordinary
      // nodes, object_info lists the widget inputs in their serialization order.
      const linked = new Set((node.inputs ?? []).filter(input => typeof input.link === 'number').map(input => input.name));
      const fields = Object.entries(schemas).filter(([name, schema]) => !linked.has(name) && scalarWidget(schema));
      for (let index = 0; index < Math.min(fields.length, node.widgets_values.length); index++) {
        const name = fields[index]?.[0], value = node.widgets_values[index];
        if (name && !(name in inputs) && value !== undefined && value !== null) inputs[name] = value;
      }
    }
    function dottedInputAllowed(name: string): boolean {
      const dot = name.indexOf('.');
      if (dot < 1) return false;
      const root = name.slice(0, dot), child = name.slice(dot + 1);
      return autogrow.includes(root) || dynamicOptionFields(schemas[root], inputs[root])?.allowed.has(child) === true;
    }
    for (const [name, value] of Object.entries(node.widgets_values_named ?? {}))
      if (dottedInputAllowed(name) && value !== undefined && value !== null) inputs[name] = value;
    let index = 0;
    for (const input of node.inputs ?? []) {
      let widgetValue: unknown;
      if (input.widget && !ordered) widgetValue = Array.isArray(node.widgets_values) ? node.widgets_values[index++] : record(node.widgets_values)?.[input.name];
      if (!declared.has(input.name) && !dottedInputAllowed(input.name)) continue;
      if (typeof input.link === 'number') inputs[input.name] = resolve(input.link);
      else if (input.widget && !(input.name in inputs) && widgetValue !== undefined && widgetValue !== null) inputs[input.name] = widgetValue;
    }
    const missing = Object.keys(definition.input?.required ?? {}).filter(name =>
      !(name in inputs) && !(autogrow.includes(name) && Object.keys(inputs).some(key => key.startsWith(`${name}.`))));
    for (const [name, schema] of Object.entries(schemas)) {
      const dynamic = dynamicOptionFields(schema, inputs[name]);
      for (const child of dynamic?.required ?? []) if (!(`${name}.${child}` in inputs)) missing.push(`${name}.${child}`);
    }
    if (missing.length) throw new Error(`节点 ${node.id} (${node.type}) 缺少必需输入：${missing.join('、')}`);
    graph[String(node.id)] = { class_type: node.type, inputs };
  }
  for (const [id, node] of Object.entries(graph)) for (const value of Object.values(node.inputs)) if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && !graph[value[0]]) throw new Error(`节点 ${id} 的来源节点未进入可执行图。`);
  return graph;
}
