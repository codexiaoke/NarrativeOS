import type { WorkflowGraph, WorkflowCompatibility } from '@narrativeos/contracts/production';
const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
export function checkWorkflowMetadata(graph: WorkflowGraph, raw: unknown): WorkflowCompatibility {
  const metadata = object(raw);
  if (!metadata || !Object.keys(metadata).length || !Object.values(metadata).some(value => object(object(value)?.input))) throw new Error('Invalid node metadata');
  const issues: WorkflowCompatibility['issues'] = [];
  let count = 0;
  const add = (issue: WorkflowCompatibility['issues'][number]) => { count++; if (issues.length < 200) issues.push(issue); };
  for (const [nodeId, node] of Object.entries(graph)) {
    const info = object(metadata[node.class_type]);
    if (!info) { add({ kind: 'node', nodeId, nodeType: node.class_type, description: `服务器缺少节点 ${node.class_type.slice(0, 180)}。` }); continue; }
    const required = object(object(info.input)?.required) ?? {};
    for (const inputName of Object.keys(required)) {
      if (!Object.hasOwn(node.inputs, inputName)) add({ kind: 'input', nodeId, nodeType: node.class_type, inputName, description: `缺少节点必需输入 ${inputName.slice(0, 180)}。` });
    }
    const definitions = { ...required, ...(object(object(info.input)?.optional) ?? {}) };
    for (const [inputName, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value)) {
        const source = typeof value[0] === 'string' ? graph[value[0]] : undefined;
        const output = source ? object(metadata[source.class_type])?.output : undefined;
        if (value.length !== 2 || !source || !Number.isInteger(value[1]) || value[1] < 0 || Array.isArray(output) && value[1] >= output.length)
          add({ kind: 'connection', nodeId, nodeType: node.class_type, inputName, description: '连线引用了不存在的节点或输出。请在 ComfyUI 中修正并重新导出。' });
        continue;
      }
      const definition = definitions[inputName];
      const choices = Array.isArray(definition) && Array.isArray(definition[0]) ? definition[0] as unknown[] : undefined;
      // Uploaded reference filenames are dynamic; only fixed model choices are checked here.
      if (typeof value === 'string' && choices && (/\.(safetensors|gguf|pt|pth|bin)$/i.test(value) || /(?:model|ckpt|lora|vae|clip|encoder)[_ ]?(?:name|file)$/i.test(inputName)) && !choices.includes(value))
        add({ kind: 'model', nodeId, nodeType: node.class_type, inputName, description: `服务器模型清单中没有 ${value.slice(0, 180)}。` });
    }
  }
  return { status: count ? 'issues' : 'ready', issues, truncated: count > issues.length, message: count ? '发现工作流与服务器不匹配，请查看具体缺项。' : '节点和固定模型清单检查通过。实际运行、速度和声画质量仍需生成验证。' };
}
