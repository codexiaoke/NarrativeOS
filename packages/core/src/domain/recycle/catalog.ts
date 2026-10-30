import { StyleLibraryStateSchema } from '@narrativeos/contracts/styles';
import { Value, type TSchema } from '@narrativeos/contracts/common';
import { ContentSnapshotSchema } from '@narrativeos/contracts/changes';
import { MediaStateSchema } from '@narrativeos/contracts/media';
import { StudioStateSchema } from '@narrativeos/contracts/studio';
import { ProductionStateSchema } from '@narrativeos/contracts/production';
import { CreativeReviewStateSchema } from '@narrativeos/contracts/reviews';
import { GlobalWorkflowStateSchema } from '@narrativeos/contracts/production/workflows';
import type { RecycleBody, RecycleItem, RecycleKind, RecycleTarget, RecycleEntry } from '@narrativeos/contracts/recycle';
import { contextReferences } from '../series/references.js';
import type { EntityRecord } from '@narrativeos/contracts/changes';

export type Row = Record<string, unknown>;
export type Descriptor = { group: keyof RecycleBody; collection: string; key: string; kind: RecycleKind; label: string; schema: TSchema; automatic?: boolean };
const collections = <G extends keyof RecycleBody>(group: G, schema: TSchema, rows: [string, string, RecycleKind, string, boolean?][]): Descriptor[] =>
  rows.map(([collection, key, kind, label, automatic]) => ({ group, collection, key, kind, label, schema: schema.properties[collection].items, ...(automatic ? { automatic } : {}) }));
export const descriptors: Descriptor[] = [
  ...collections('content', ContentSnapshotSchema, [['entities', 'entityRef', 'entity', '创作内容'], ['claims', 'claimRef', 'claim', '图谱关联', true]]),
  ...collections('media', MediaStateSchema, [['looks', 'lookRef', 'character_look', '人物造型'], ['requirements', 'requirementRef', 'image_requirement', '人物图片需求'],
    ['prompts', 'promptRef', 'image_prompt', '人物图片提示词'], ['candidates', 'candidateRef', 'character_image', '人物图片'],
    ['adoptions', 'adoptionRef', 'related_record', '图片采用记录', true], ['reviews', 'reviewRef', 'related_record', '图片复核记录', true]]),
  ...collections('studio', StudioStateSchema, [['subjects', 'subjectRef', 'visual_subject', '视觉设计'], ['prompts', 'promptRef', 'visual_prompt', '视觉图片提示词'],
    ['candidates', 'candidateRef', 'visual_image', '场景、道具或分镜图片'], ['adoptions', 'adoptionRef', 'related_record', '视觉采用记录', true], ['reviews', 'reviewRef', 'related_record', '视觉复核记录', true]]),
  ...collections('production', ProductionStateSchema, [['shots', 'shotRef', 'shot', '分镜'], ['prompts', 'promptRef', 'video_prompt', '视频提示词'],
    ['plans', 'planRef', 'video_plan', '视频方案'], ['workflows', 'workflowRef', 'workflow', '作品工作流'], ['sequences', 'sequenceRef', 'sequence', '剪辑序列'],
    ['referenceMedia', 'assetRef', 'reference_media', '音视频参考'], ['voiceIdentities', 'voiceRef', 'voice_identity', '人物声线'], ['spatialLayouts', 'layoutRef', 'spatial_layout', '空间布局'],
    ['jobs', 'jobRef', 'video', '视频与生成记录'], ['filmExports', 'exportRef', 'film_export', '成片与导出记录'], ['batches', 'batchRef', 'batch', '生成批次'],
    ['videoAdoptions', 'adoptionRef', 'related_record', '视频采用记录', true], ['videoFeedbacks', 'feedbackRef', 'related_record', '视频反馈', true],
    ['videoRevisions', 'revisionRef', 'related_record', '视频返修记录', true], ['videoRevisionReviews', 'reviewRef', 'related_record', '视频返修复核', true],
    ['continuationSourceReviews', 'reviewRef', 'related_record', '续接来源复核', true]]),
  ...collections('reviews', CreativeReviewStateSchema, [['reviews', 'ref', 'creative_review', '审读记录'], ['decisions', 'ref', 'related_record', '审读取舍', true],
    ['revisions', 'ref', 'related_record', '审读返修', true], ['rechecks', 'ref', 'related_record', '审读复查', true]]),
  ...collections('styles', StyleLibraryStateSchema, [['styles', 'styleRef', 'personal_style', '个人风格']]),
  ...collections('globalWorkflows', GlobalWorkflowStateSchema, [['workflows', 'workflowRef', 'global_workflow', '全局工作流']]),
];
export function rows(body: RecycleBody, descriptor: Descriptor): Row[] {
  return ((body[descriptor.group] as unknown as Record<string, unknown> | undefined)?.[descriptor.collection] ?? []) as Row[];
}
export function setRows(body: RecycleBody, descriptor: Descriptor, value: Row[]): void {
  const state = body[descriptor.group] as unknown as Record<string, unknown>;
  if (Object.hasOwn(state, descriptor.collection) || value.length) state[descriptor.collection] = value;
}
export type Node = { item: RecycleItem; descriptor?: Descriptor; rows: Row[]; refs: Set<string> };
export const targetKey = (target: RecycleTarget) => `${target.kind}:${target.ref}`;
// Walk only declared contract properties. Free prose, workflow graph inputs,
// imported JSON and fixed cross-project provenance never become dependencies.
const provenance = new Set(['reusedFrom', 'sharedBible', 'contextVersions', 'evidenceVersions', 'confirmation', 'pendingReview', 'recipeSource', 'styleSelection']);
function contractReferences(schema: TSchema, value: unknown, field = '', rootKey = '', depth = 0): string[] {
  if (value == null) return [];
  if (depth > 0 && provenance.has(field)) return [];
  if (typeof value === 'string') return /Refs?$/.test(field) && !(depth === 1 && field === rootKey) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(item => contractReferences(schema.items ?? {}, item, field, rootKey, depth + 1));
  if (schema.anyOf) {
    const variant = (schema.anyOf as TSchema[]).find(candidate => Value.Check(candidate, value));
    return variant ? contractReferences(variant, value, field, rootKey, depth) : [];
  }
  if (typeof value !== 'object') return [];
  return Object.entries(schema.properties ?? {}).flatMap(([key, child]) => contractReferences(child as TSchema, (value as Row)[key], key, rootKey, depth + 1));
}
export function catalog(body: RecycleBody): Node[] {
  const nodes: Node[] = [];
  for (const descriptor of descriptors) {
    const groups = new Map<string, Row[]>();
    for (const row of rows(body, descriptor)) {
      const ref = row[descriptor.key]; if (typeof ref !== 'string') throw new Error(`Missing recycle identity: ${descriptor.group}.${descriptor.collection}.${descriptor.key}`);
      groups.set(ref, [...(groups.get(ref) ?? []), row]);
    }
    for (const [ref, versions] of groups) {
      if (descriptor.kind === 'video_prompt' && versions.every(row => row.deletedAt)) continue;
      const latest = versions.reduce((a, b) => Number(b.version ?? 0) >= Number(a.version ?? 0) ? b : a);
      const payload = latest.payload as EntityRecord['payload'] | undefined;
      const data = payload?.data as unknown as Row | undefined;
      const title = String(data?.title ?? data?.name ?? data?.text ?? (latest.definition as Row | undefined)?.name ?? latest.title ?? latest.name ?? latest.label ?? latest.brief ?? (latest.claim as Row | undefined)?.text ?? descriptor.label).slice(0, 200);
      const refs = new Set(versions.flatMap(row => descriptor.kind === 'entity' ? contextReferences((row as unknown as EntityRecord).payload) : contractReferences(descriptor.schema, row, '', descriptor.key)));
      if (descriptor.group === 'reviews') for (const row of versions) for (const field of ['basis', 'before', 'after']) {
        const basis = row[field] as { target?: { ref?: string } } | undefined; if (basis?.target?.ref) refs.add(basis.target.ref);
      }
      nodes.push({ item: { kind: descriptor.kind, ref, title, versions: versions.length, automatic: descriptor.automatic ?? false,
        ...(payload ? { entityType: payload.entityType } : {}) }, descriptor, rows: versions, refs });
    }
  }
  // Removing the currently adopted candidate also moves its older adoption
  // records, so an older choice cannot silently become current again.
  for (const descriptor of descriptors.filter(row => row.collection === 'adoptions' || row.collection === 'videoAdoptions')) {
    const groups = new Map<string, Node[]>();
    for (const node of nodes.filter(node => node.descriptor === descriptor)) {
      const row = node.rows[0]!;
      const key = String(row.requirementRef ?? row.subjectRef ?? `${row.planRef}:${row.planVersion}`);
      groups.set(key, [...(groups.get(key) ?? []), node]);
    }
    for (const group of groups.values()) for (const node of group.slice(0, -1)) node.refs.add(group.at(-1)!.item.ref);
  }
  const byRef = new Map(nodes.map(node => [node.item.ref, node]));
  for (const node of nodes) if (['character_image', 'visual_image', 'image_prompt', 'visual_prompt', 'video_prompt', 'video_plan', 'video'].includes(node.item.kind)) {
    const related = [...node.refs].map(ref => byRef.get(ref)).filter((row): row is Node => !!row);
    const owner = ['entity', 'visual_subject', 'shot', 'video_plan', 'image_requirement'].flatMap(kind => related.filter(row => row.item.kind === kind))[0];
    if (owner) node.item.title = `${owner.item.title} · ${node.descriptor!.label}`.slice(0, 200);
  }
  return nodes;
}
export function splitBody(body: RecycleBody, selected: Set<string>): { kept: RecycleBody; removed: RecycleBody } {
  const kept = structuredClone(body), removed = structuredClone(body);
  for (const descriptor of descriptors) if (body[descriptor.group]) {
    const selectedRow = (row: Row) => selected.has(targetKey({ kind: descriptor.kind, ref: String(row[descriptor.key]) }));
    setRows(kept, descriptor, rows(body, descriptor).filter(row => !selectedRow(row)));
    setRows(removed, descriptor, rows(body, descriptor).filter(selectedRow));
  }
  // Immutable image files stay available to historical versions and frozen uses.
  for (const group of ['media', 'studio'] as const) if (removed[group]) removed[group]!.assets = [];
  if (removed.globalWorkflows && !selected.has(targetKey({ kind: 'global_workflow', ref: removed.globalWorkflows.defaultWorkflowRef ?? '' }))) removed.globalWorkflows.defaultWorkflowRef = null;
  if (kept.globalWorkflows && selected.has(targetKey({ kind: 'global_workflow', ref: kept.globalWorkflows.defaultWorkflowRef ?? '' }))) kept.globalWorkflows.defaultWorkflowRef = null;
  if (body.styles) {
    const deleted = new Set([...selected].filter(key => key.startsWith('personal_style:')).map(key => key.slice('personal_style:'.length)));
    for (const field of ['favorites', 'archived'] as const) {
      kept.styles![field] = body.styles[field].filter(ref => !deleted.has(ref));
      removed.styles![field] = body.styles[field].filter(ref => deleted.has(ref));
    }
  }
  return { kept, removed };
}

export const rowKey = (descriptor: Descriptor, row: Row) => `${row[descriptor.key]}:${row.version ?? ''}`;
export function restoreOrders(body: RecycleBody): RecycleEntry['orders'] {
  return descriptors.filter(descriptor => body[descriptor.group]).map(descriptor => ({ group: descriptor.group, collection: descriptor.collection, keys: rows(body, descriptor).map(row => rowKey(descriptor, row)) }));
}
export function mergeRows(descriptor: Descriptor, current: Row[], restored: Row[], orders: RecycleEntry['orders']): Row[] {
  const indices = new Map((orders.find(order => order.group === descriptor.group && order.collection === descriptor.collection)?.keys ?? []).map((key, index) => [key, index]));
  const combined = [...current, ...restored];
  const old = combined.filter(row => indices.has(rowKey(descriptor, row))).sort((a, b) => indices.get(rowKey(descriptor, a))! - indices.get(rowKey(descriptor, b))!);
  return [...old, ...combined.filter(row => !indices.has(rowKey(descriptor, row)))];
}
