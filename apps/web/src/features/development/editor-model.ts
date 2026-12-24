import { EntityPayloadSchema, type EntityPayload, type EntityRecord } from '@narrativeos/contracts/changes';
import { Value } from '@narrativeos/contracts/common';
export type DevelopmentType = 'AdaptationPlan' | 'DevelopmentProposal';
export type Editor = { type: DevelopmentType; entityRef?: string; values: Record<string, string>; refs: Record<string, string[]>;
  mappings: { sourceRef: string; targetRefs: string[]; approach: string }[] };
export const fields: Record<DevelopmentType, [string, string][]> = {
  AdaptationPlan: [['medium', '目标作品形式'], ['scope', '已读原文与改编范围'], ['brief', '改编方向'], ['retained', '保留的核心'], ['changes', '调整与原因']],
  DevelopmentProposal: [['description', '剧情方案'], ['rationale', '为什么这样发展'], ['consequences', '后续影响与代价'], ['openIssues', '待探索的问题']],
};
export const labels = { AdaptationPlan: '小说改编方案', DevelopmentProposal: '剧情研发候选' };
export const statuses: Record<string, string> = { draft: '草稿', proposed: '待选择', adopted: '已采用', rejected: '已否决' };
export function newEditor(type: DevelopmentType, row?: EntityRecord): Editor {
  const editor: Editor = { type, values: { status: 'draft' }, refs: {}, mappings: [] };
  if (!row) return editor;
  editor.entityRef = row.entityRef;
  for (const [key, value] of Object.entries(row.payload.data)) {
    if (typeof value === 'string') editor.values[key] = value;
    else if (Array.isArray(value) && value.every(item => typeof item === 'string')) editor.refs[key] = value;
  }
  if (row.payload.entityType === 'AdaptationPlan') editor.mappings = row.payload.data.mappings?.map(mapping => ({ ...mapping, targetRefs: [...mapping.targetRefs], approach: mapping.approach ?? '' })) ?? [];
  return editor;
}
export function editorPayload(editor: Editor): EntityPayload {
  const data: Record<string, unknown> = { title: editor.values.title?.trim() ?? '' };
  for (const [key] of fields[editor.type]) if (editor.values[key]?.trim()) data[key] = editor.values[key]!.trim();
  for (const key of editor.type === 'AdaptationPlan' ? ['sourceRefs'] : ['contextRefs', 'sourceRefs', 'resultRefs']) if (editor.refs[key]?.length) data[key] = editor.refs[key];
  if (editor.type === 'AdaptationPlan' && editor.mappings.length) data.mappings = editor.mappings.map(({ approach, ...rest }) => ({ ...rest, ...(approach.trim() ? { approach: approach.trim() } : {}) }));
  if (editor.type === 'DevelopmentProposal' && editor.values.status) data.status = editor.values.status;
  const payload: unknown = { entityType: editor.type, data };
  if (!Value.Check(EntityPayloadSchema, payload)) throw new Error('请填写标题；原文对应条目需要选择原文和剧本结果。其余内容可以留空。');
  return payload;
}
export function documentOrder(first: EntityRecord, second: EntityRecord): number {
  const a = first.payload.entityType === 'Source' ? first.payload.data.document : undefined;
  const b = second.payload.entityType === 'Source' ? second.payload.data.document : undefined;
  if (a && b) return a.importRef.localeCompare(b.importRef) || a.part - b.part;
  return a ? -1 : b ? 1 : first.entityRef.localeCompare(second.entityRef);
}
