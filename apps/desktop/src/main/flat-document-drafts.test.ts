import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { NARRATIVE_DRAFT_TOOL_GROUPS } from '@narrativeos/runtime-dsh';
import {
  DocumentDraftStore,
  FLAT_DOCUMENT_TOOLS,
  draftPositions,
  editDocumentDraft,
  validateDocumentDraft,
} from './flat-document-drafts';

function screenplay() {
  const store = new DocumentDraftStore();
  const draft = store.begin(
    'screenplay',
    { episodeNumber: 1, scenes: [] },
    {},
    { changeKey: 'write-one', instruction: '写第一集' },
  );
  const edit = (name: string, input: Record<string, unknown>) => {
    const tool = FLAT_DOCUMENT_TOOLS.find((tool) => tool.name === `screenplay.${name}`)!;
    return editDocumentDraft(store, tool, tool.schema.parse({ draftId: draft.id, ...input }));
  };
  edit('set_scene', {
    sceneKey: 'pier',
    heading: '外景 渡口 黄昏',
    summary: '两人在末班船离开前对质。',
    entryText: '他握着船票走来。',
    storylineEventKeys: ['departure'],
  });
  edit('set_action', { sceneKey: 'pier', position: 1, text: '他把船票按在潮湿的栏杆上。' });
  edit('set_dialogue', {
    sceneKey: 'pier',
    position: 2,
    characterKey: 'father',
    text: '我还没走。',
    deliveryIntent: '阻止对方离开',
    emotionalIntent: '压住恐惧',
    presentation: 'voice_over',
    targetDurationMilliseconds: 2400,
  });
  return { store, draft, edit };
}

describe('flat document drafts', () => {
  it('exposes only explicit scalar fields and primitive lists across all four domains', () => {
    expect(FLAT_DOCUMENT_TOOLS.map((tool) => tool.name).toSorted()).toEqual(
      Object.values(NARRATIVE_DRAFT_TOOL_GROUPS).flat().toSorted(),
    );
    function inspect(value: unknown): void {
      if (!value || typeof value !== 'object') return;
      const node = value as Record<string, unknown>;
      expect(node.type).not.toBe('object');
      Object.values(node).forEach((child) =>
        Array.isArray(child) ? child.forEach(inspect) : inspect(child),
      );
    }
    for (const tool of FLAT_DOCUMENT_TOOLS) {
      const schema = z.toJSONSchema(tool.schema);
      expect(schema.additionalProperties).toBe(false);
      Object.values(schema.properties ?? {}).forEach(inspect);
      expect(
        tool.schema.safeParse({ draftId: '00000000-0000-4000-8000-000000000000', content: {} })
          .success,
      ).toBe(false);
    }
  });

  it('assembles a new screenplay and preserves omitted default-valued fields on later edits', () => {
    const { draft, edit } = screenplay();
    edit('set_dialogue', { sceneKey: 'pier', position: 2, text: '我会留到末班船离开。' });
    edit('set_scene', { sceneKey: 'pier', summary: '父亲明确表示留下。' });
    const saved = validateDocumentDraft(draft);
    expect(saved).toMatchObject({
      scenes: [
        {
          entryText: '他握着船票走来。',
          elements: [
            { kind: 'action' },
            {
              text: '我会留到末班船离开。',
              presentation: 'voice_over',
              targetDurationMilliseconds: 2400,
            },
          ],
        },
      ],
    });
    edit('set_scene', { sceneKey: 'pier', entryText: '' });
    expect(validateDocumentDraft(draft)).toMatchObject({ scenes: [{ entryText: '' }] });
  });

  it('moves and removes elements while rejecting wrong kinds and invalid locations atomically', () => {
    const { draft, edit } = screenplay();
    const before = structuredClone(draft.content);
    const revision = draft.revision;
    expect(() => edit('set_action', { sceneKey: 'pier', position: 2, text: '覆盖对白' })).toThrow(
      /另一种元素工具/u,
    );
    expect(() =>
      edit('set_action', { sceneKey: 'missing', position: 1, text: '写错场景' }),
    ).toThrow(/找不到/u);
    expect(draft.content).toEqual(before);
    expect(draft.revision).toBe(revision);
    edit('move_element', { sceneKey: 'pier', position: 2, toPosition: 1 });
    expect(draftPositions(draft)).toMatchObject({
      elementPositions: [
        { position: 1, kind: 'dialogue' },
        { position: 2, kind: 'action' },
      ],
    });
    edit('remove_element', { sceneKey: 'pier', position: 2 });
    expect(draftPositions(draft)).toMatchObject({
      elementPositions: [{ position: 1, kind: 'dialogue' }],
    });
  });

  it('keeps incomplete work editable after validation fails and isolates drafts by owner and domain', () => {
    const store = new DocumentDraftStore();
    const input = { changeKey: 'story-one', instruction: '创建故事' };
    const draft = store.begin('story', {}, {}, input);
    expect(() => validateDocumentDraft(draft)).toThrow();
    const tool = FLAT_DOCUMENT_TOOLS.find((tool) => tool.name === 'story.set_fields')!;
    expect(editDocumentDraft(store, tool, { draftId: draft.id, title: '渡口' })).toMatchObject({
      formalSaved: false,
      status: 'draft',
    });
    expect(store.begin('story', {}, {}, input).id).toBe(draft.id);
    expect(() => store.begin('story', {}, {}, { ...input, instruction: '另一项目意图' })).toThrow(
      /另一项修改/u,
    );
    expect(() => store.get(draft.id, 'cast')).toThrow(/找不到/u);
    expect(() => new DocumentDraftStore().get(draft.id, 'story')).toThrow(/找不到/u);
    draft.touchedAt = Date.now() - 3 * 60 * 60 * 1000;
    expect(() => store.get(draft.id, 'story')).toThrow(/过期/u);
  });

  it('does not allow editing a committing or committed snapshot', () => {
    const { draft, edit } = screenplay();
    draft.busy = true;
    expect(() => edit('set_scene', { sceneKey: 'pier', summary: '并发覆盖' })).toThrow(/正在提交/u);
    draft.busy = false;
    draft.result = { saved: true };
    expect(() => edit('set_scene', { sceneKey: 'pier', summary: '保存后覆盖' })).toThrow(
      /已经提交/u,
    );
  });
});
