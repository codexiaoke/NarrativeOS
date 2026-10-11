import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Value } from '@narrativeos/contracts/common';
import { WorkflowGraphSchema, type WorkflowGraph } from '@narrativeos/contracts/production';
import type { GlobalWorkflowRegisterInput } from '@narrativeos/contracts/production/workflows';
import { system } from '@narrativeos/adapters/system';
import { COMFY_COMPANION_FILES } from './package-resource-filter.js';

// Manual developer export under the user's repair request; never invoked by generation/runtime.
export const V8_SOURCE_GRAPH_HASH = '3f3826ec58aa3c8b4811e0913f6b2f8a758701b7714811cec2c1f4a1d4652a45';
export const V8_CONTINUATION_FILE = 'U06-V8-原INT8-7图-H3潜空间续接-API.json';
type Mapping = Omit<GlobalWorkflowRegisterInput, 'apiJson' | 'expectedLibraryRevision' | 'idempotencyKey'>;

export function prepareV8Continuation(apiJson: string, expectedGraphHash: string) {
  const parsed: unknown = JSON.parse(apiJson);
  if (!Value.Check(WorkflowGraphSchema, parsed)) throw new Error('需要原始 ComfyUI API 图。');
  const original = parsed as WorkflowGraph;
  if (system.fingerprint(original) !== expectedGraphHash) throw new Error('原图指纹不匹配，停止修复。');
  if (original['7000'] || original['7001']) throw new Error('续接节点编号已占用，停止修复。');
  for (const [id, type] of [['132', 'PrimitiveFloat'], ['136', 'MiniMaxH3ReferenceToVideo'], ['677', 'ModelPreviewOverrideKJ'],
    ['729', 'BasicGuider'], ['730', 'SamplerCustomAdvanced'], ['732', 'VHS_VideoCombine'], ['4900', 'NarrativeOSOutputPack']]) {
    if (original[id!]?.class_type !== type) throw new Error(`V8 节点 ${id} 类型不符。`);
  }
  const graph = structuredClone(original);
  graph['132']!.inputs.value = 10.125; // Original 10 seconds already produced 243 frames via node 131.
  graph['7000'] = { class_type: 'NarrativeOSH3LatentLoader', inputs: { filename: '', sha256: '' },
    _meta: { title: 'NarrativeOS · 明确上段AV归档（空时旁路）' } };
  graph['7001'] = { class_type: 'NarrativeOSH3Continuation', inputs: {
    positive: ['136', 0], source_latent: ['7000', 0], target_latent: ['136', 1],
    source_end_frames: 192, context_frames: 22, strategy: 'guide', redraw_strength: 0, model: ['677', 0],
  }, _meta: { title: 'NarrativeOS · 原生AV guide续接与运行报告' } };
  graph['729']!.inputs.conditioning = ['7001', 0];
  graph['730']!.inputs.latent_image = ['7001', 1];
  const mapping: Mapping = {
    name: 'V8 原INT8｜7图｜潜空间续接 guide（云端待验收）', fileName: V8_CONTINUATION_FILE,
    promptPort: { nodeId: '664', inputName: 'prompt' },
    durationControl: { port: { nodeId: '132', inputName: 'value' }, unit: 'seconds', integer: false, minimum: 1, maximum: 14.375 },
    frameRatePort: { nodeId: '732', inputName: 'frame_rate' },
    imageSlots: ['137', '139', '144', '151', '4004', '4005', '4006'].map((nodeId, index) => ({
      slotId: `reference_${index + 1}`, label: `参考图片 ${index + 1}`, role: 'other', optional: false, port: { nodeId, inputName: 'image' },
    })),
    latentSlots: [{ slotId: 'previous-av', label: '明确选择的上段AV采样归档', format: 'narrativeos-h3-av-v1', optional: true,
      port: { nodeId: '7000', inputName: 'filename' }, sha256Port: { nodeId: '7000', inputName: 'sha256' } }],
    continuationControls: { strategy: 'guide', unit: 'frames', sourceEndPort: { nodeId: '7001', inputName: 'source_end_frames' },
      contextPort: { nodeId: '7001', inputName: 'context_frames' }, strategyPort: { nodeId: '7001', inputName: 'strategy' }, reportNodeId: '7001' },
    outputNodeId: '732', outputPackNodeId: '4900', setDefault: false,
    source: { kind: 'user', note: '用户原始七图V8为来源；2026-10-11用户明确委托“修复v8图？”，由外部客户端Codex另存修复API文件，并非用户重新手工导出。新增显式AV Loader/guide桥及报告，明确243帧默认窗口；原模型、LoRA、采样器、噪声表、VAE、参考图与输出归档保持原值。云端未验收，不改原图或统一默认。' },
  };
  const changes = [
    { path: '132.inputs.value', before: original['132']!.inputs.value, after: 10.125 },
    { path: '729.inputs.conditioning', before: original['729']!.inputs.conditioning, after: graph['729']!.inputs.conditioning },
    { path: '730.inputs.latent_image', before: original['730']!.inputs.latent_image, after: graph['730']!.inputs.latent_image },
    { path: '7000', added: graph['7000'] }, { path: '7001', added: graph['7001'] },
  ];
  return { graph, mapping, changes, sourceGraphHash: system.fingerprint(original), graphHash: system.fingerprint(graph) };
}

export async function writeV8ContinuationKit(sourcePath: string, destination: string) {
  const sourceBytes = await readFile(sourcePath);
  const repaired = prepareV8Continuation(sourceBytes.toString('utf8'), V8_SOURCE_GRAPH_HASH);
  // A fresh directory prevents replacing a previous reviewed export or the user's original.
  await mkdir(destination);
  const writeJson = (file: string, value: unknown) => writeFile(join(destination, file), `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
  await writeJson(V8_CONTINUATION_FILE, repaired.graph);
  await writeJson('NarrativeOS-端口映射.json', repaired.mapping);
  const companionRoot = join(destination, 'custom_nodes/narrativeos-h3-continuation');
  await mkdir(companionRoot, { recursive: true });
  const companionHashes: Record<string, string> = {};
  for (const file of COMFY_COMPANION_FILES) {
    const source = resolve('integrations/comfyui/narrativeos-h3-continuation', file);
    await copyFile(source, join(companionRoot, file));
    companionHashes[file] = createHash('sha256').update(await readFile(source)).digest('hex');
  }
  await writeJson('修复清单.json', { createdAt: system.now(), sourceFile: basename(sourcePath),
    sourceFileSha256: createHash('sha256').update(sourceBytes).digest('hex'), sourceGraphHash: repaired.sourceGraphHash,
    graphHash: repaired.graphHash, author: 'external-client Codex', authorization: '2026-10-11 用户：修复v8图？',
    changes: repaired.changes, companionHashes, gpuTested: false, paidTasksSubmitted: false, qualityAccepted: false });
  await writeFile(join(destination, '使用说明.md'), `# V8 七图潜空间续接修复包\n\n本包由外部客户端按用户修复委托另存；原图保留。API图不是普通编辑器图，不能导入编辑器后当作已保留全部端口。\n\n1. 在没有生成任务时，将 custom_nodes/narrativeos-h3-continuation 完整复制到现有 ComfyUI 的 custom_nodes 下并重启。依赖使用 ComfyUI 已有的 PyTorch、safetensors、aiohttp；不需新模型。\n2. NarrativeOS 导入 API 文件时使用“NarrativeOS-端口映射.json”中的准确声明。保持原七张参考图槽位；新图独立登记，不替换历史计划或统一默认。\n3. 第一段选择独立生成，filename 和 sha256 留空，节点明确旁路。续段选择潜空间续接，绑定经过归档核对和来源审看的成功任务；软件将真实二进制和 SHA256 传给 Loader。不能填写本机文件路径或用 MP4 冒充潜空间。\n4. source_end_frames/context_frames 的192/22只是空源时不生效的示例。由客户端根据所选源和剧情填写实际原生帧边界（17k+5）；两者都必须合法，context须小于新窗口，画布须一致。\n5. 默认原始窗口10.125秒=243帧，等于原10秒输入经原节点131补齐后的实际窗口。续接按24fps选择合法原始窗口；最大14.375秒=345帧。上下文计入原始窗口，不自动裁掉；片长与净新增区间在报告中分别查看。\n6. 此图采用原生AV guide，不冻结重叠前缀，不改原模型或采样器。7001节点的history ui.text为typed运行报告，NarrativeOS按声明回收；图有输入端口不等于接缝画质通过。\n\n本机接线/映射/CPU数据验证与云端GPU验收分开。当前实例已停机，本包未提交付费生成；安装后的节点兼容、一次独立生成和一次真实续接及声画接缝还需云端验收。\n`, { flag: 'wx' });
  return { destination: resolve(destination), graphHash: repaired.graphHash };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [sourcePath, destination] = process.argv.slice(2);
  if (!sourcePath || !destination) throw new Error('用法：pnpm exec tsx scripts/prepare-v8-continuation.ts <原始API文件> <新目录>');
  console.log(JSON.stringify(await writeV8ContinuationKit(resolve(sourcePath), resolve(destination))));
}
