import { EntityPayloadSchema, type EntityPayload, type EntityRecord } from '@narrativeos/contracts/changes';
import { Value } from '@narrativeos/contracts/common';
export type SeriesType = 'IPBible' | 'Season' | 'Episode' | 'CharacterState' | 'StoryThread';
export type Editor = { type: SeriesType; entityRef?: string; values: Record<string, string>; refs: Record<string, string[]>;
  relationships: { characterRef: string; description: string }[];
  milestones: { phase: string; episodeRef: string; sceneRef: string; eventRef: string; description: string }[];
  sharedBible?: { scopeRef: string; revision: string; entityRef: string } | undefined;
};
export function newEditor(type: SeriesType, row?: EntityRecord): Editor {
  const editor: Editor = { type, values: { kind: 'foreshadowing', status: 'planned' }, refs: {}, relationships: [], milestones: [] };
  if (!row) return editor;
  editor.entityRef = row.entityRef;
  for (const [key, value] of Object.entries(row.payload.data)) {
    if (typeof value === 'string' || typeof value === 'number') editor.values[key] = String(value);
    else if (Array.isArray(value) && value.every(item => typeof item === 'string')) editor.refs[key] = value;
  }
  if (row.payload.entityType === 'CharacterState') editor.relationships = row.payload.data.relationships?.map(r => ({ ...r })) ?? [];
  if (row.payload.entityType === 'StoryThread') editor.milestones = row.payload.data.milestones?.map(m => ({ ...m, sceneRef: m.sceneRef ?? '', eventRef: m.eventRef ?? '' })) ?? [];
  if (row.payload.entityType === 'IPBible' && row.payload.data.sharedBible) editor.sharedBible = { ...row.payload.data.sharedBible };
  return editor;
}
export function editorPayload(editor: Editor): EntityPayload {
  const data: Record<string, unknown> = { title: editor.values.title?.trim() ?? '' };
  const texts: Record<SeriesType, string[]> = { IPBible: ['premise', 'tone', 'worldRules', 'storyEngine'], Season: ['synopsis', 'progression', 'ending'], Episode: ['synopsis', 'opening', 'change', 'ending'], CharacterState: ['description', 'timeLabel', 'knowledge', 'goals'], StoryThread: ['summary'] };
  for (const key of texts[editor.type]) if (editor.values[key]?.trim()) data[key] = editor.values[key]!.trim();
  for (const [key, refs] of Object.entries(editor.refs)) if (refs.length) data[key] = refs;
  if (editor.type === 'Season' || editor.type === 'Episode') data.number = Number(editor.values.number);
  for (const key of editor.type === 'Season' || editor.type === 'StoryThread' ? ['ipBibleRef'] : editor.type === 'Episode' ? ['seasonRef'] : editor.type === 'CharacterState' ? ['characterRef', 'episodeRef', 'previousStateRef'] : []) {
    if (editor.values[key]) data[key] = editor.values[key];
  }
  if (editor.type === 'IPBible' && editor.sharedBible) data.sharedBible = editor.sharedBible;
  if (editor.type === 'CharacterState' && editor.relationships.length) data.relationships = editor.relationships;
  if (editor.type === 'StoryThread') {
    data.kind = editor.values.kind; data.status = editor.values.status;
    if (editor.milestones.length) data.milestones = editor.milestones.map(({ sceneRef, eventRef, ...rest }) => ({ ...rest, ...(sceneRef ? { sceneRef } : {}), ...(eventRef ? { eventRef } : {}) }));
  }
  const payload: unknown = { entityType: editor.type, data };
  if (!Value.Check(EntityPayloadSchema, payload)) throw new Error('请填写标题、有效编号，以及人物状态或伏笔节点所需的关联信息。其他创作内容可以暂时留空。');
  return payload;
}
