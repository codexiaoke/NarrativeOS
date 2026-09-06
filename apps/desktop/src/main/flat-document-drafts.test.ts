import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { NARRATIVE_DRAFT_TOOL_GROUPS } from '@narrativeos/runtime-dsh';
import {
  MAX_SCREENPLAY_SCENE_ELEMENTS,
  mainAgentStorylineKnowledgeChangeSchema,
  episodeScreenplaySceneContentSchema,
} from '@narrativeos/contracts';
import {
  DocumentDraftStore,
  FLAT_DOCUMENT_TOOLS,
  draftPositions,
  draftReceipt,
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
  it('initializes empty-allowed knowledge lists on creation and preserves existing lists on patch', () => {
    const store = new DocumentDraftStore();
    const draft = store.begin(
      'storyline',
      { events: [{ eventKey: 'departure', knowledgeChange: { characterUpdates: [] } }] },
      {},
      { changeKey: 'knowledge', instruction: '记录告别后的认知变化' },
    );
    const tool = FLAT_DOCUMENT_TOOLS.find((tool) => tool.name === 'storyline.set_knowledge')!;
    const edit = (input: Record<string, unknown>) =>
      editDocumentDraft(
        store,
        tool,
        tool.schema.parse({
          draftId: draft.id,
          eventKey: 'departure',
          characterKey: 'apprentice',
          ...input,
        }),
      );
    const knowledge = () =>
      z
        .object({
          events: z.array(
            z.object({
              knowledgeChange: z.object({
                characterUpdates: mainAgentStorylineKnowledgeChangeSchema.shape.characterUpdates,
              }),
            }),
          ),
        })
        .parse(draft.content).events[0]!.knowledgeChange.characterUpdates[0]!;
    edit({ learns: ['店主已经同意他离开。'] });
    expect(knowledge()).toEqual({
      characterKey: 'apprentice',
      learns: ['店主已经同意他离开。'],
      discardsBeliefs: [],
    });
    edit({ discardsBeliefs: ['店主会一直阻拦他。'] });
    edit({ learns: ['店主用送伞表达支持。'] });
    expect(knowledge().discardsBeliefs).toEqual(['店主会一直阻拦他。']);
    edit({ discardsBeliefs: [] });
    expect(knowledge().discardsBeliefs).toEqual([]);
  });
  it('preserves independent scene design when rewriting text and rejects invalid patches atomically', () => {
    const { draft, edit } = screenplay();
    const design = {
      objective: '让父亲说清留下的原因。',
      obstacle: '父亲只说船还没开。',
      turn: '父亲把退回的船票放在她面前。',
      outcome: '她知道父亲主动留下。',
    };
    edit('set_scene', { sceneKey: 'pier', ...design });
    edit('write_scene', {
      sceneKey: 'pier',
      heading: '外景 渡口 黄昏',
      interiorExterior: 'exterior',
      location: '渡口',
      timeOfDay: '黄昏',
      summary: '退回的船票暴露了父亲的决定。',
      entryText: '她等着父亲回答。',
      exitText: '她放下行李。',
      storylineEventKeys: ['departure'],
      body: '父亲将退票回执放在她面前。\n\n她放下行李。',
    });
    expect(validateDocumentDraft(draft)).toMatchObject({ scenes: [design] });
    const before = structuredClone(draft.content);
    expect(() => edit('set_scene', { sceneKey: 'pier', turn: '' })).toThrow();
    expect(draft.content).toEqual(before);
    edit('set_scene', { sceneKey: 'pier', turn: '她看见父亲掌心的退票回执。' });
    expect(validateDocumentDraft(draft)).toMatchObject({
      scenes: [{ ...design, turn: '她看见父亲掌心的退票回执。' }],
    });
  });

  it('reports repeated whole-scene text as unchanged and still permits a real revision', () => {
    const { store, draft } = screenplay();
    const tool = FLAT_DOCUMENT_TOOLS.find((item) => item.name === 'screenplay.write_scene')!;
    const input = tool.schema.parse({
      draftId: draft.id,
      sceneKey: 'pier',
      heading: '外景 渡口 黄昏',
      interiorExterior: 'exterior',
      location: '渡口',
      timeOfDay: '黄昏',
      summary: '他放下船票。',
      entryText: '他拿着船票。',
      exitText: '船票留在栏杆上。',
      storylineEventKeys: ['departure'],
      body: '他把船票放在栏杆上。\n\n他收回了手。',
    });
    expect(editDocumentDraft(store, tool, input).changed).toBe(true);
    const before = structuredClone(draft.content);
    const revision = draft.revision;
    for (let attempt = 0; attempt < 4; attempt++) {
      expect(editDocumentDraft(store, tool, input)).toMatchObject({
        changed: false,
        draftRevision: revision,
        formalSaved: false,
        nextRequiredAction: expect.stringContaining('重复提交相同文字'),
      });
    }
    expect(draft.content).toEqual(before);
    expect(editDocumentDraft(store, tool, { ...input, body: '他把船票撕成两半。' })).toMatchObject({
      changed: true,
      draftRevision: revision + 1,
    });
  });

  it('keeps the revision stable for identical patches and moves to the existing position', () => {
    const { draft, edit } = screenplay();
    const revision = draft.revision;
    expect(
      edit('set_dialogue', { sceneKey: 'pier', position: 2, text: '我还没走。' }),
    ).toMatchObject({ changed: false, draftRevision: revision });
    expect(edit('move_element', { sceneKey: 'pier', position: 2, toPosition: 2 })).toMatchObject({
      changed: false,
      draftRevision: revision,
    });
    expect(edit('move_element', { sceneKey: 'pier', position: 2, toPosition: 1 })).toMatchObject({
      changed: true,
      draftRevision: revision + 1,
    });
  });

  it.each([61, MAX_SCREENPLAY_SCENE_ELEMENTS])(
    'keeps %i scene elements valid across whole-scene editing and both save contracts',
    (count) => {
      const { store, draft } = screenplay();
      const tool = FLAT_DOCUMENT_TOOLS.find((item) => item.name === 'screenplay.write_scene')!;
      const input = tool.schema.parse({
        draftId: draft.id,
        sceneKey: 'pier',
        heading: '外景 渡口 黄昏',
        interiorExterior: 'exterior',
        location: '渡口',
        timeOfDay: '黄昏',
        summary: '他整理好工具，准备收工。',
        entryText: '他打开工具箱。',
        exitText: '他提起工具箱。',
        storylineEventKeys: ['departure'],
        body: Array.from({ length: count }, (_, index) => `他收起第 ${index + 1} 件工具。`).join(
          '\n\n',
        ),
      });
      editDocumentDraft(store, tool, input);
      expect(() => validateDocumentDraft(draft)).not.toThrow();
      const elements = (draft.content.scenes as { elements: unknown[] }[])[0]!.elements;
      expect(elements).toHaveLength(count);
      expect(episodeScreenplaySceneContentSchema.shape.elements.safeParse(elements).success).toBe(
        true,
      );
      const before = structuredClone(draft.content);
      const revision = draft.revision;
      expect(() =>
        editDocumentDraft(store, tool, {
          ...input,
          body: Array.from(
            { length: MAX_SCREENPLAY_SCENE_ELEMENTS + 1 },
            () => '他收起工具。',
          ).join('\n\n'),
        }),
      ).toThrow(/场景 pier.*121.*120.*原草稿保留/u);
      expect(draft.content).toEqual(before);
      expect(draft.revision).toBe(revision);
    },
  );

  it('rejects an overflowing append before changing the draft and still allows edits at the limit', () => {
    const { draft, edit } = screenplay();
    for (let position = 3; position <= MAX_SCREENPLAY_SCENE_ELEMENTS; position++)
      edit('set_action', { sceneKey: 'pier', position, text: `他收起第 ${position} 件工具。` });
    expect(() => validateDocumentDraft(draft)).not.toThrow();
    const before = structuredClone(draft.content);
    const revision = draft.revision;
    for (const [name, fields] of [
      ['set_action', { text: '他放下工具箱。' }],
      ['set_dialogue', { text: '走吧。', characterKey: 'father' }],
      ['set_performance', { note: '他停顿片刻。' }],
    ] as const)
      expect(() =>
        edit(name, { sceneKey: 'pier', position: MAX_SCREENPLAY_SCENE_ELEMENTS + 1, ...fields }),
      ).toThrow(/场景 pier.*121.*120/u);
    expect(draft.content).toEqual(before);
    expect(draft.revision).toBe(revision);
    edit('set_action', {
      sceneKey: 'pier',
      position: MAX_SCREENPLAY_SCENE_ELEMENTS,
      text: '他合上工具箱。',
    });
    expect(() => validateDocumentDraft(draft)).not.toThrow();
    expect((draft.content.scenes as { elements: unknown[] }[])[0]!.elements).toHaveLength(
      MAX_SCREENPLAY_SCENE_ELEMENTS,
    );
  });

  it('writes a whole playable scene in order and rejects unknown speakers without losing the previous draft', () => {
    const store = new DocumentDraftStore();
    const draft = store.begin(
      'screenplay',
      { episodeNumber: 1, scenes: [] },
      {
        characters: [
          { characterKey: 'lin', name: '林钟' },
          { characterKey: 'zhou', name: '周岚' },
        ],
        targetDurationSeconds: 600,
      },
      { changeKey: 'whole-scene', instruction: '写完整场景' },
    );
    const tool = FLAT_DOCUMENT_TOOLS.find((item) => item.name === 'screenplay.write_scene')!;
    const input = tool.schema.parse({
      draftId: draft.id,
      sceneKey: 'clock',
      heading: '内景 钟表铺 夜',
      interiorExterior: 'interior',
      location: '钟表铺',
      timeOfDay: '夜',
      summary: '林钟阻止周岚拿走发条。',
      entryText: '周岚伸向发条。',
      exitText: '周岚停下手。',
      storylineEventKeys: ['clock_stops'],
      body: '周岚伸手去拿发条。林钟把它按在柜台上。\n\n对白 林钟（压住颤抖）：先把手拿开。\n\n表演：周岚停顿，松开了手。\n\n对白 周岚：那你把时间还给我。',
    });
    const receipt = editDocumentDraft(store, tool, input);
    expect(receipt.durationAssessment).toMatchObject({
      spokenCharacterCount: 13,
      untimedActionCount: 1,
      untimedPerformanceCount: 1,
    });
    expect(receipt.targetDurationSeconds).toBe(600);
    expect(receipt.durationStatus).toBe('unverified');
    expect(receipt).not.toHaveProperty('remainingDurationSeconds');
    expect(receipt.nextRequiredAction).toContain('screenplay.write_scene');
    expect(validateDocumentDraft(draft)).toMatchObject({
      scenes: [
        {
          sceneKey: 'clock',
          elements: [
            { kind: 'action' },
            { kind: 'dialogue', characterKey: 'lin', deliveryIntent: '压住颤抖' },
            { kind: 'performance', characterKeys: ['zhou'] },
            { kind: 'dialogue', characterKey: 'zhou' },
          ],
        },
      ],
    });
    const before = structuredClone(draft.content);
    expect(() =>
      editDocumentDraft(store, tool, { ...input, body: '对白 陌生人：交出来。' }),
    ).toThrow(/正式人物/u);
    expect(draft.content).toEqual(before);
    editDocumentDraft(store, tool, { ...input, sceneKey: 'street', heading: '外景 街道 夜' });
    editDocumentDraft(store, tool, { ...input, body: '林钟收起发条。' });
    expect((draft.content.scenes as { sceneKey: string }[]).map((scene) => scene.sceneKey)).toEqual(
      ['clock', 'street'],
    );
    expect((draft.content.scenes as unknown[])[1]).toMatchObject({
      elements: (before.scenes as { elements: unknown[] }[])[0]!.elements,
    });
  });

  it.each([80, 85, 115, 120])(
    'does not certify a short line by declaring its duration to be %i seconds',
    (seconds) => {
      const content = {
        episodeNumber: 1,
        scenes: [
          {
            elements: [
              {
                kind: 'dialogue',
                characterKey: 'father',
                text: '等最后一班船离开。',
                emotionalIntent: '不舍',
                deliveryIntent: '挽留',
                targetDurationMilliseconds: seconds * 1000,
              },
            ],
          },
        ],
      };
      const draft = new DocumentDraftStore().begin(
        'screenplay',
        content,
        { targetDurationSeconds: 100 },
        { changeKey: 'duration', instruction: '检查完整缺口' },
      );
      const receipt = draftReceipt(draft);
      expect(receipt).toMatchObject({
        targetDurationSeconds: 100,
        durationStatus: 'unverified',
        durationAssessment: {
          dialogueComparison: 'below_target',
          unverifiedDialogueTimingCount: 1,
        },
      });
      expect(draft.content).toEqual(content);
      expect(receipt).not.toHaveProperty('remainingDurationSeconds');
      expect(receipt.nextRequiredAction).toContain('全片时长未验证');
      expect(receipt.nextRequiredAction).not.toContain('已在目标');
      draft.result = { saved: true };
      expect(draftReceipt(draft)).not.toHaveProperty('nextRequiredAction');
    },
  );

  it('finishes missing events before asking the writer to fill the whole duration gap', () => {
    const draft = new DocumentDraftStore().begin(
      'screenplay',
      { episodeNumber: 1, scenes: [] },
      { targetDurationSeconds: 600, requiredEventKeys: ['discovery', 'choice', 'consequence'] },
      { changeKey: 'complete-arc', instruction: '写出完整作品' },
    );
    const scene = (eventKey: string) => ({
      storylineEventKeys: [eventKey],
      elements: [{ kind: 'action', text: '他把钥匙留在桌上，转身关门。' }],
    });
    draft.content.scenes = [scene('discovery')];
    const partial = draftReceipt(draft);
    expect(partial.remainingEventKeys).toEqual(['choice', 'consequence']);
    expect(partial.nextRequiredAction).toContain('继续用 screenplay.write_scene 完成后续场景');
    expect(partial.nextRequiredAction).not.toContain('扩写');
    draft.content.scenes = [scene('discovery'), scene('choice'), scene('consequence')];
    const complete = draftReceipt(draft);
    expect(complete.remainingEventKeys).toEqual([]);
    expect(complete.nextRequiredAction).toContain('统筹各场');
    expect(complete.durationEstimateScope).toBe('dialogue_only');
  });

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

  it('locates existing dialogue by exact text and gives usable positions after a kind mismatch', () => {
    const { draft, edit } = screenplay();
    edit('set_dialogue', { sceneKey: 'pier', currentText: '我还没走。', text: '我等你说完。' });
    expect(validateDocumentDraft(draft)).toMatchObject({
      scenes: [{ elements: [{ kind: 'action' }, { kind: 'dialogue', text: '我等你说完。' }] }],
    });
    expect(() =>
      edit('set_dialogue', { sceneKey: 'pier', position: 1, text: '错误的位置' }),
    ).toThrow(/准确位置与原文.*我等你说完/u);
    expect(() =>
      edit('set_dialogue', { sceneKey: 'pier', currentText: '不存在的台词', text: '错误覆盖' }),
    ).toThrow(/原文没有对应唯一/u);
    expect(() => edit('set_dialogue', { sceneKey: 'pier', text: '没有定位' })).toThrow(
      /currentText/u,
    );
  });

  it('uses unique original text after positions shift and requires disambiguation for repeated lines', () => {
    const { draft, edit } = screenplay();
    edit('move_element', { sceneKey: 'pier', position: 2, toPosition: 1 });
    edit('set_dialogue', {
      sceneKey: 'pier',
      position: 2,
      currentText: '我还没走。',
      text: '我等你说完。',
    });
    edit('set_dialogue', {
      sceneKey: 'pier',
      position: 3,
      characterKey: 'father',
      text: '我等你说完。',
    });
    const unchanged = structuredClone(draft.content);
    const revision = draft.revision;
    for (const fields of [{}, { position: 2 }])
      expect(() =>
        edit('set_dialogue', {
          sceneKey: 'pier',
          currentText: '我等你说完。',
          text: '这次我听你的。',
          ...fields,
        }),
      ).toThrow(/原文没有对应唯一/u);
    expect(draft.content).toEqual(unchanged);
    expect(draft.revision).toBe(revision);
    edit('set_dialogue', {
      sceneKey: 'pier',
      position: 3,
      currentText: '我等你说完。',
      text: '这次我听你的。',
    });
    expect(validateDocumentDraft(draft)).toMatchObject({
      scenes: [
        {
          elements: [
            { kind: 'dialogue', text: '我等你说完。' },
            { kind: 'action', text: '他把船票按在潮湿的栏杆上。' },
            { kind: 'dialogue', text: '这次我听你的。' },
          ],
        },
      ],
    });
  });

  it('makes a newly appended dialogue saveable without optional performance directions and preserves explicit directions during edits', () => {
    const { draft, edit } = screenplay();
    edit('set_dialogue', {
      sceneKey: 'pier',
      position: 3,
      characterKey: 'father',
      text: '我们回家吧。',
    });
    expect(validateDocumentDraft(draft)).toMatchObject({
      scenes: [
        {
          elements: [
            { kind: 'action' },
            { kind: 'dialogue', deliveryIntent: '阻止对方离开', emotionalIntent: '压住恐惧' },
            {
              kind: 'dialogue',
              deliveryIntent: '按本场情境自然表达',
              emotionalIntent: '按本场情境自然表达',
            },
          ],
        },
      ],
    });
    edit('set_dialogue', { sceneKey: 'pier', currentText: '我还没走。', text: '我陪你回去。' });
    expect(validateDocumentDraft(draft)).toMatchObject({
      scenes: [
        {
          elements: [
            { kind: 'action' },
            { deliveryIntent: '阻止对方离开', emotionalIntent: '压住恐惧' },
            { kind: 'dialogue', text: '我们回家吧。' },
          ],
        },
      ],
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
    expect(store.get(draft.id, 'story').content.title).toBe('渡口');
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

describe('persistent document drafts', () => {
  it('preserves fields and the original version across restart, including failed edits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'nos-durable-draft-'));
    try {
      const file = join(root, 'drafts.json');
      const store = new DocumentDraftStore(file);
      const draft = await store.transaction(() =>
        store.begin(
          'story',
          { title: '旧名' },
          { versionId: 'original-version' },
          { changeKey: 'revise', instruction: '修改名字' },
        ),
      );
      const tool = FLAT_DOCUMENT_TOOLS.find((item) => item.name === 'story.set_fields')!;
      await store.transaction(() =>
        editDocumentDraft(store, tool, { draftId: draft.id, title: '新名' }),
      );
      await expect(
        store.transaction(() => {
          store.get(draft.id, 'story').content.title = '不能残留的半次修改';
          throw new Error('rejected');
        }),
      ).rejects.toThrow('rejected');
      const restored = new DocumentDraftStore(file);
      expect(await restored.transaction(() => restored.get(draft.id, 'story'))).toMatchObject({
        content: { title: '新名' },
        base: { versionId: 'original-version' },
        revision: 1,
      });
      await restored.transaction(() => {
        restored.get(draft.id, 'story').result = { versionId: 'saved-version' };
      });
      const committed = new DocumentDraftStore(file);
      expect(
        await committed.transaction(() =>
          committed.begin('story', {}, {}, { changeKey: 'revise', instruction: '修改名字' }),
        ),
      ).toMatchObject({ id: draft.id, result: { versionId: 'saved-version' } });
      await expect(
        committed.transaction(() => committed.get(draft.id, 'story', true)),
      ).rejects.toThrow(/已经提交/u);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serializes simultaneous field changes without losing either edit', async () => {
    const root = await mkdtemp(join(tmpdir(), 'nos-draft-order-'));
    try {
      const store = new DocumentDraftStore(join(root, 'drafts.json'));
      const draft = await store.transaction(() =>
        store.begin('story', {}, {}, { changeKey: 'write', instruction: '写作' }),
      );
      const tool = FLAT_DOCUMENT_TOOLS.find((item) => item.name === 'story.set_fields')!;
      await Promise.all([
        store.transaction(() =>
          editDocumentDraft(store, tool, { draftId: draft.id, title: '标题' }),
        ),
        store.transaction(() =>
          editDocumentDraft(store, tool, { draftId: draft.id, logline: '一句话故事' }),
        ),
      ]);
      const restored = new DocumentDraftStore(join(root, 'drafts.json'));
      expect(await restored.transaction(() => restored.get(draft.id, 'story'))).toMatchObject({
        content: { title: '标题', logline: '一句话故事' },
        revision: 2,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('preserves an unreadable file instead of silently replacing work', async () => {
    const root = await mkdtemp(join(tmpdir(), 'nos-draft-corrupt-'));
    try {
      const file = join(root, 'drafts.json');
      await writeFile(file, '{broken');
      const store = new DocumentDraftStore(file);
      await expect(
        store.transaction(() =>
          store.begin('story', {}, {}, { changeKey: 'new', instruction: '新任务' }),
        ),
      ).rejects.toThrow(/原文件已保留/u);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
