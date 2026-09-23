import type { WorkflowGraph } from '@narrativeos/contracts/production';

type UiInput = { name: string; link?: number | null; widget?: { name: string } };
type UiNode = { id: number; type: string; mode?: number; inputs?: UiInput[]; widgets_values?: unknown[] | Record<string, unknown> };
type UiWorkflow = { nodes: UiNode[]; links: unknown[][] };
type ObjectInfo = Record<string, { input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } }>;
const frontend = new Set(['SetNode', 'GetNode', 'Note', 'Label (rgthree)', 'Reroute']);
function record(value: unknown): Record<string, unknown> | undefined { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined; }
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
    const declared = new Set([...Object.keys(definition.input?.required ?? {}), ...Object.keys(definition.input?.optional ?? {})]);
    const inputs: Record<string, unknown> = {};
    let index = 0;
    for (const input of node.inputs ?? []) {
      let widgetValue: unknown;
      if (input.widget) widgetValue = Array.isArray(node.widgets_values) ? node.widgets_values[index++] : record(node.widgets_values)?.[input.name];
      if (!declared.has(input.name)) continue;
      if (typeof input.link === 'number') inputs[input.name] = resolve(input.link);
      else if (input.widget && widgetValue !== undefined && widgetValue !== null) inputs[input.name] = widgetValue;
    }
    const missing = Object.keys(definition.input?.required ?? {}).filter(name => !(name in inputs));
    if (missing.length) throw new Error(`节点 ${node.id} (${node.type}) 缺少必需输入：${missing.join('、')}`);
    graph[String(node.id)] = { class_type: node.type, inputs };
  }
  for (const [id, node] of Object.entries(graph)) for (const value of Object.values(node.inputs)) if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && !graph[value[0]]) throw new Error(`节点 ${id} 的来源节点未进入可执行图。`);
  return graph;
}
