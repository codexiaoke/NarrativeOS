import { Value } from '@narrativeos/contracts/common';
import { WorkflowGraphSchema, type WorkflowGraph, type WorkflowRegisterInput, type ProductionReadOutput } from '@narrativeos/contracts/production';

type Port = WorkflowRegisterInput['promptPort'];
export type WorkflowField = { key: string; port: Port; nodeLabel: string; label: string; value: string | number; numeric: boolean };
export type WorkflowFile = { fileName: string; apiJson: string; graph: WorkflowGraph; fields: WorkflowField[] };
export const portKey = (port?: Port) => port ? JSON.stringify(port) : '';

export function parseWorkflowFile(fileName: string, apiJson: string): WorkflowFile {
  if (apiJson.length > 4_000_000) throw new Error('API JSON 文件不能超过 4 MB。');
  let graph: unknown;
  try { graph = JSON.parse(apiJson); } catch { throw new Error('文件不是有效的 JSON，请重新从 ComfyUI 导出 API 格式。'); }
  if (!Value.Check(WorkflowGraphSchema, graph)) throw new Error('请选择 ComfyUI 导出的 API 调用图。普通工作流图请先在 ComfyUI 中导出为 API 格式。');
  const fields: WorkflowField[] = [];
  for (const [nodeId, node] of Object.entries(graph as WorkflowGraph)) {
    const nodeLabel = typeof node._meta?.title === 'string' ? node._meta.title : node.class_type;
    for (const [inputName, raw] of Object.entries(node.inputs)) {
      // An array at the input root is a connection, never an editable file or prompt.
      if (Array.isArray(raw)) continue;
      const visit = (value: unknown, path: (string | number)[]) => {
        if (path.length > 16 || fields.length >= 8000) return;
        if (typeof value === 'string' || typeof value === 'number') {
          const port: Port = { nodeId, inputName, ...(path.length ? { jsonPath: path } : {}) };
          fields.push({ key: portKey(port), port, nodeLabel, label: [inputName, ...path].join(' / '), value,
            numeric: typeof value === 'number' || /^\d+(?:\.\d+)?$/.test(value) });
        } else if (value && typeof value === 'object') {
          for (const [key, child] of Object.entries(value)) {
            if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
            visit(child, [...path, Array.isArray(value) ? Number(key) : key]);
          }
        }
      };
      let nested: unknown;
      if (typeof raw === 'string') try { nested = JSON.parse(raw); } catch { /* Plain text is a field. */ }
      visit(raw, []);
      if (nested && typeof nested === 'object') visit(nested, []);
    }
  }
  return { fileName, apiJson, graph: graph as WorkflowGraph, fields };
}

export type ReferenceDraft = { id: string; label: string; type: 'character' | 'prop' | 'scene' | 'storyboard' | 'other' | 'audio' | 'video';
  field: string; mirrors: string[]; optional: boolean; shotSlotId: string };
export type ShotSlotDraft = { id: string; label: string; field: string; mirrors: string[]; negative: string; negativeMirrors: string[]; start: string; length: string };
export type LatentDraft = { enabled: boolean; id: string; label: string; file: string; sha256: string; mirrors: string[]; optional: boolean;
  strategy: 'guide' | 'masked' | 'guide_redraw'; unit: 'seconds' | 'frames'; sourceEnd: string; context: string; strategyField: string; redraw: string; report: string };
export type MappingDraft = { name: string; workflowRef?: string; prompt: string; promptMirrors: string[]; global: string; negative: string; negativeMirrors: string[];
  durationMode: 'fixed' | 'seconds' | 'frames'; duration: string; minimum: string; maximum: string; integer: boolean;
  fps: string; frames: string; output: string; outputPack: string; references: ReferenceDraft[]; shots: ShotSlotDraft[]; join: string; separator: string; latent: LatentDraft };
export function emptyMapping(name = ''): MappingDraft {
  return { name, prompt: '', promptMirrors: [], global: '', negative: '', negativeMirrors: [], durationMode: 'fixed', duration: '',
    minimum: '1', maximum: '15', integer: false, fps: '', frames: '', output: '', outputPack: '', references: [], shots: [], join: '', separator: '|',
    latent: { enabled: false, id: 'previous-latent', label: '上段潜空间', file: '', sha256: '', mirrors: [], optional: false, strategy: 'guide', unit: 'seconds', sourceEnd: '', context: '', strategyField: '', redraw: '', report: '' } };
}
export function mappingFromSaved(saved: ProductionReadOutput['workflows'][number]): MappingDraft {
  return { ...emptyMapping(saved.name), workflowRef: saved.workflowRef, prompt: portKey(saved.promptPort), promptMirrors: saved.promptMirrors?.map(portKey) ?? [],
    global: portKey(saved.globalPromptPort), negative: portKey(saved.negativePort), negativeMirrors: saved.negativeMirrors?.map(portKey) ?? [],
    durationMode: saved.durationControl?.unit ?? 'fixed', duration: portKey(saved.durationControl?.port),
    minimum: String(saved.durationControl?.minimum ?? 1), maximum: String(saved.durationControl?.maximum ?? 15), integer: saved.durationControl?.integer ?? false,
    fps: portKey(saved.frameRatePort), frames: portKey(saved.totalFramesPort), output: saved.outputNodeId, outputPack: saved.outputPackNodeId ?? '',
    references: [...saved.imageSlots.map(slot => ({ ...slot, type: slot.role })), ...(saved.referenceMediaSlots ?? []).map(slot => ({ ...slot, type: slot.kind }))]
      .map(slot => ({ id: slot.slotId, label: slot.label, type: slot.type, field: portKey(slot.port), mirrors: slot.mirrorPorts?.map(portKey) ?? [], optional: slot.optional ?? false, shotSlotId: slot.shotSlotId ?? '' })),
    shots: (saved.shotPromptSlots ?? []).map(slot => ({ id: slot.slotId, label: slot.label, field: portKey(slot.port), mirrors: slot.mirrorPorts?.map(portKey) ?? [],
      negative: portKey(slot.negativePort), negativeMirrors: slot.negativeMirrors?.map(portKey) ?? [], start: portKey(slot.startFramesPort), length: portKey(slot.lengthFramesPort) })),
    join: portKey(saved.shotPromptJoin?.port), separator: saved.shotPromptJoin?.separator ?? '|',
    latent: { ...emptyMapping().latent, enabled: !!saved.latentSlots?.length, id: saved.latentSlots?.[0]?.slotId ?? 'previous-latent', label: saved.latentSlots?.[0]?.label ?? '上段潜空间',
      file: portKey(saved.latentSlots?.[0]?.port), sha256: portKey(saved.latentSlots?.[0]?.sha256Port), mirrors: saved.latentSlots?.[0]?.mirrorPorts?.map(portKey) ?? [], optional: saved.latentSlots?.[0]?.optional ?? false,
      strategy: saved.continuationControls?.strategy ?? 'guide', unit: saved.continuationControls?.unit ?? 'seconds', sourceEnd: portKey(saved.continuationControls?.sourceEndPort), context: portKey(saved.continuationControls?.contextPort),
      strategyField: portKey(saved.continuationControls?.strategyPort), redraw: portKey(saved.continuationControls?.redrawPort), report: saved.continuationControls?.reportNodeId ?? '' } };
}
export function buildWorkflowRegistration(file: WorkflowFile, draft: MappingDraft, scopeRef: string, revision: string, key: string): WorkflowRegisterInput {
  const field = (key: string) => file.fields.find(item => item.key === key) ?? (() => { throw new Error('请选择文件中存在的输入字段。'); })();
  const port = (key: string) => field(key).port;
  const mirrors = (keys: string[]) => keys.length ? { mirrorPorts: keys.map(port) } : {};
  if (!draft.name.trim() || !draft.output || !file.graph[draft.output]) throw new Error('请填写名称并选择视频输出节点。');
  if (draft.durationMode === 'fixed' && (!draft.fps || !draft.frames)) throw new Error('固定片长需要选择原图中的帧率和总帧数。');
  if (draft.durationMode === 'frames' && !draft.fps) throw new Error('按帧控制片长需要选择原图中的帧率。');
  if (draft.latent.enabled && !draft.latent.label.trim()) throw new Error('请填写潜空间输入用途。');
  if (draft.latent.enabled && draft.latent.optional && [draft.latent.file, draft.latent.sha256, ...draft.latent.mirrors].some(key => field(key).value !== '')) throw new Error('可选潜空间的原图文件与指纹输入必须为空。');
  const reference = (row: ReferenceDraft) => {
    if (!row.label.trim()) throw new Error('请填写参考用途。');
    // Image branch eligibility is checked by the shared application service.
    if (row.optional && (row.type === 'audio' || row.type === 'video') && [row.field, ...row.mirrors].some(key => field(key).value !== '')) throw new Error('可选参考的原图输入及镜像必须为空。');
    return { slotId: row.id, label: row.label.trim(), port: port(row.field), ...mirrors(row.mirrors), optional: row.optional,
      ...(row.shotSlotId ? { shotSlotId: row.shotSlotId } : {}) };
  };
  const number = (text: string) => { if (!text.trim() || !Number.isFinite(Number(text))) throw new Error('请填写有效的片长范围。'); return Number(text); };
  return { scopeRef, expectedProductionRevision: revision, idempotencyKey: key, ...(draft.workflowRef ? { workflowRef: draft.workflowRef } : {}),
    fileName: file.fileName, apiJson: file.apiJson, name: draft.name.trim(), promptPort: port(draft.prompt),
    ...(draft.promptMirrors.length ? { promptMirrors: draft.promptMirrors.map(port) } : {}),
    ...(draft.global ? { globalPromptPort: port(draft.global) } : {}), ...(draft.negative ? { negativePort: port(draft.negative) } : {}),
    ...(draft.negativeMirrors.length ? { negativeMirrors: draft.negativeMirrors.map(port) } : {}),
    imageSlots: draft.references.filter(row => row.type !== 'audio' && row.type !== 'video').map(row => ({ ...reference(row), role: row.type as WorkflowRegisterInput['imageSlots'][number]['role'] })),
    ...(draft.references.some(row => row.type === 'audio' || row.type === 'video') ? { referenceMediaSlots: draft.references.filter(row => row.type === 'audio' || row.type === 'video').map(row => ({ ...reference(row), kind: row.type as 'audio' | 'video' })) } : {}),
    ...(draft.latent.enabled ? { latentSlots: [{ slotId: draft.latent.id, label: draft.latent.label.trim(), format: 'narrativeos-h3-av-v1', port: port(draft.latent.file), sha256Port: port(draft.latent.sha256), ...mirrors(draft.latent.mirrors), optional: draft.latent.optional }],
      continuationControls: { strategy: draft.latent.strategy, unit: draft.latent.unit, sourceEndPort: port(draft.latent.sourceEnd), contextPort: port(draft.latent.context), ...(draft.latent.strategyField ? { strategyPort: port(draft.latent.strategyField) } : {}), ...(draft.latent.redraw ? { redrawPort: port(draft.latent.redraw) } : {}), ...(draft.latent.report ? { reportNodeId: draft.latent.report } : {}) } } : {}),
    ...(draft.durationMode !== 'fixed' ? { durationControl: { port: port(draft.duration), unit: draft.durationMode, minimum: number(draft.minimum), maximum: number(draft.maximum), integer: draft.durationMode === 'frames' || draft.integer } } : {}),
    ...(draft.fps ? { frameRatePort: port(draft.fps) } : {}), ...(draft.frames ? { totalFramesPort: port(draft.frames) } : {}),
    ...(draft.shots.length ? { shotPromptSlots: draft.shots.map(row => ({ slotId: row.id, label: row.label.trim(), port: port(row.field), ...mirrors(row.mirrors),
      ...(row.negative ? { negativePort: port(row.negative) } : {}), ...(row.negativeMirrors.length ? { negativeMirrors: row.negativeMirrors.map(port) } : {}), startFramesPort: port(row.start), lengthFramesPort: port(row.length) })) } : {}),
    ...(draft.join ? { shotPromptJoin: { port: port(draft.join), separator: draft.separator } } : {}),
    outputNodeId: draft.output, ...(draft.outputPack ? { outputPackNodeId: draft.outputPack } : {}), source: { kind: 'user', note: '网页导入用户 API 文件并确认输入映射' } };
}
