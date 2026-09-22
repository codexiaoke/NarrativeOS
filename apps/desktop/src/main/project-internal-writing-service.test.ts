import { randomUUID } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import type { mainAgentCharacterDesignContentSchema } from '@narrativeos/contracts';
import { z } from 'zod';
import Ajv2020 from 'ajv/dist/2020.js';
import { AgentOutputFieldRepair } from './agent-output-field-repair';
import {
  ProjectInternalWritingService,
  writingSourceFingerprint,
  needsInitialScreenplayStoryline,
  promoteAttributedActionDialogue,
} from './project-internal-writing-service';
import {
  InternalCreationTaskService,
  type InternalCreationRecipe,
  type InternalCreationTask,
} from './internal-creation-task';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import { ProjectMainAgentScreenplayToolService } from './project-main-agent-screenplay-tool-service';

afterEach(() => vi.restoreAllMocks());
function fixture() {
  const scene = (key: string, text: string) => ({
    sceneKey: key,
    storylineEventKeys: [key],
    heading: '内景 修伞铺 夜',
    summary: text,
    entryText: '小林进门',
    exitText: '钥匙仍在手里',
    interiorExterior: 'interior',
    location: '修伞铺',
    timeOfDay: '夜',
    objective: '还钥匙',
    obstacle: '梅姨回避',
    turn: '小林坚持',
    outcome: '继续告别',
    productionNotes: '',
    elements: [{ kind: 'action', elementId: randomUUID(), text }],
  });
  const document = (content: unknown) => ({
    documentId: randomUUID(),
    current: { versionId: randomUUID(), versionNumber: 1, content },
  });
  const context = {
    project: {
      projectId: randomUUID(),
      name: '雨停之前',
      structure: { kind: 'single', targetDurationSeconds: 90 },
    },
    story: document({
      title: '雨停之前',
      completeStory: { episodes: [{ episodeNumber: 1, synopsis: '告别' }] },
    }),
    characters: document({
      summary: '两个人',
      characters: [
        { characterKey: 'lin', name: '小林', speechStyle: '克制', episodeStates: [] },
        { characterKey: 'mei', name: '梅姨', speechStyle: '简短', episodeStates: [] },
      ],
    }),
    characterRelationships: document({ relationships: [] }),
    characterVisual: null,
    storylines: [],
    screenplays: [
      document({
        episodeNumber: 1,
        title: '雨停之前',
        status: 'formal',
        scenes: [
          scene('s1', '保留这句原文。'),
          scene('s2', '小林把钥匙放下。'),
          scene('s3', '下一场不能提前改变。'),
        ],
      }),
    ],
  } as unknown as SeriesCreativeDocumentContext;
  vi.spyOn(ProjectCreativeDocumentToolService.prototype, 'readSeriesContext').mockResolvedValue(
    context,
  );
  const recipeCalls: InternalCreationRecipe<unknown>[] = [];
  const runner = new InternalCreationTaskService({
    root: '/unused',
    generate: async () => undefined,
    modelConfigurationKey: async () => 'model',
  });
  vi.spyOn(runner, 'run').mockImplementation(async (_task, recipe) => {
    recipeCalls.push(recipe as InternalCreationRecipe<unknown>);
    return { prepared: true };
  });
  const service = new ProjectInternalWritingService({} as KernelClient, runner);
  const task: InternalCreationTask = {
    projectId: context.project.projectId,
    parentTaskId: randomUUID(),
    instruction: '让动作更克制',
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    signal: new AbortController().signal,
  };
  return { context, service, task, recipeCalls, runner };
}

test('single-scene generation receives local original text, neighboring scenes and the global information boundary', async () => {
  const f = fixture();
  await f.service.screenplay(
    f.task,
    { episodeNumber: 1, sceneNumber: 2, instruction: f.task.instruction, regenerate: false },
    {
      sourceFingerprint: writingSourceFingerprint(f.context),
      currentEpisode: { largeDuplicate: 'do not forward' },
      informationBoundary: { policy: 'Only current knowledge' },
      story: { ending: '告别' },
    },
  );
  const recipe = f.recipeCalls[0]!;
  expect(recipe.review).toMatchObject({
    policy: 'screenplay-semantic-narrative-state-v9',
    semanticStates: true,
    crossFieldScope: false,
  });
  expect(recipe.context).toMatchObject({
    currentScene: { sceneKey: 's2' },
    informationBoundary: { policy: 'Only current knowledge' },
    story: { ending: '告别' },
  });
  expect(JSON.stringify(recipe.context)).not.toContain('largeDuplicate');
  expect(recipe.systemPrompt).toContain('提交的是修改后的完整场次，不是差异片段');
  expect(recipe.systemPrompt).toContain('用户明确删除、禁止或用“只保留”排除的旧内容');
  expect(recipe.systemPrompt).toContain('这些删除要求优先于 currentScene');
  expect(recipe.systemPrompt).toContain('将带引号的可听原话写进 action.text');
  const captured = vi
    .spyOn(ProjectMainAgentScreenplayToolService.prototype, 'saveEpisode')
    .mockResolvedValue({ changed: true } as never);
  const output = recipe.schema.parse({
    targetSceneKey: 's2',
    heading: '内景 修伞铺 夜',
    summary: '小林松开钥匙',
    elements: [{ kind: 'action', text: '小林松开手，钥匙贴着柜台落下。' }],
  });
  await recipe.save(output, randomUUID());
  const submitted = captured.mock.calls[0]![0].scenes;
  expect(submitted.map((s) => s.sceneKey)).toEqual(['s1', 's2', 's3']);
  expect(submitted[0]?.elements).toEqual([{ kind: 'action', text: '保留这句原文。' }]);
  expect(submitted[2]?.elements).toEqual([{ kind: 'action', text: '下一场不能提前改变。' }]);
  expect(submitted[1]?.storylineEventKeys).toEqual(['s2']);
  expect(captured.mock.calls[0]![1]).toBe(f.context.screenplays[0]!.current.versionId);
  expect(captured.mock.calls[0]![2]).toContainEqual({
    documentId: f.context.story!.documentId,
    versionId: f.context.story!.current.versionId,
  });
  expect(
    recipe.schema.safeParse({
      targetSceneKey: 's1',
      heading: '内景 修伞铺 夜',
      summary: '小林松开钥匙',
      elements: [{ kind: 'action', text: '小林松开手，钥匙贴着柜台落下。' }],
    }).success,
  ).toBe(false);
  expect(
    recipe.schema.safeParse({
      targetSceneKey: 's2',
      heading: '内景 修伞铺 夜',
      summary: '陌生人说话',
      elements: [
        {
          kind: 'dialogue',
          characterKey: 'invented_off_screen',
          deliveryIntent: '画外传来',
          emotionalIntent: '平静',
          presentation: 'off_screen',
          targetDurationMilliseconds: 800,
          text: '回来吧。',
        },
      ],
    }).success,
  ).toBe(false);
  expect(
    recipe.schema.safeParse({
      targetSceneKey: 's2',
      heading: '内景 修伞铺 夜',
      summary: '小林松开钥匙',
      productionNotes: '用中景让观众看清她的手。',
      elements: [{ kind: 'action', text: '小林松开手，钥匙贴着柜台落下。' }],
    }).success,
  ).toBe(false);
  const validateProviderOutput = new Ajv2020({ strict: false }).compile(
    z.toJSONSchema(recipe.schema),
  );
  expect(
    validateProviderOutput({
      targetSceneKey: 's2',
      heading: '内景 修伞铺 夜',
      summary: '小林松开钥匙',
      productionNotes: '用中景让观众看清她的手。',
      elements: [{ kind: 'action', text: '小林松开手，钥匙贴着柜台落下。' }],
    }),
  ).toBe(false);
  expect(() =>
    recipe.validate?.(
      recipe.schema.parse({
        targetSceneKey: 's2',
        heading: '内景 修伞铺 夜',
        summary: '保留这句原文。',
        entryText: '小林进门',
        exitText: '钥匙仍在手里',
        interiorExterior: 'interior',
        location: '修伞铺',
        timeOfDay: '夜',
        objective: '还钥匙',
        obstacle: '梅姨回避',
        turn: '小林坚持',
        outcome: '继续告别',
        productionNotes: '',
        elements: [{ kind: 'action', text: '保留这句原文。' }],
      }),
    ),
  ).toThrow('完整复制了其他场次“s1”');
});

test('whole-episode screenplay schema exposes only formal character keys', async () => {
  const f = fixture();
  Object.assign(f.context, {
    screenplays: [],
    storylines: [
      {
        documentId: randomUUID(),
        current: {
          versionId: randomUUID(),
          versionNumber: 1,
          content: {
            episodeNumber: 1,
            events: [
              {
                episodeNumber: 1,
                eventKey: 's1',
                participants: [{ characterKey: 'lin', role: 'actor' }],
              },
            ],
          },
        },
      },
    ],
  });
  await f.service.screenplay(
    f.task,
    { episodeNumber: 1, instruction: '完成正式剧本', regenerate: false },
    { sourceFingerprint: writingSourceFingerprint(f.context) },
  );
  const recipe = f.recipeCalls[0]!;
  const candidate = {
    scenes: [
      {
        sceneKey: 's1',
        storylineEventKeys: ['s1'],
        heading: '内景 修伞铺 夜',
        summary: '小林开口',
        elements: [
          { kind: 'action', text: '小林站在柜台边。' },
          {
            kind: 'dialogue',
            characterKey: 'lin',
            deliveryIntent: '轻声',
            emotionalIntent: '克制',
            presentation: 'on_screen',
            targetDurationMilliseconds: 800,
            text: '我走了。',
          },
        ],
      },
    ],
  };
  expect(recipe.schema.safeParse(candidate).success).toBe(true);
  expect(
    recipe.schema.safeParse({
      ...candidate,
      scenes: [
        {
          ...candidate.scenes[0],
          elements: [
            candidate.scenes[0]!.elements[0],
            { ...candidate.scenes[0]!.elements[1], characterKey: 'mother_off_screen' },
          ],
        },
      ],
    }).success,
  ).toBe(false);
  expect(recipe.systemPrompt).toContain('["lin","mei"]');
  expect(recipe.systemPrompt).toContain('*_off_screen');
  expect(recipe.systemPrompt).toContain('不能把“人物名：『台词』”塞进 action');
  expect(recipe.systemPrompt).toContain('该场 storylineEventKeys 所关联事件参与者的并集');
  expect(
    recipe.schema.safeParse({
      ...candidate,
      scenes: [
        {
          ...candidate.scenes[0],
          elements: [
            candidate.scenes[0]!.elements[0],
            { ...candidate.scenes[0]!.elements[1], characterKey: 'mei' },
          ],
        },
      ],
    }).success,
  ).toBe(false);
});

test('promotes exact formally attributed speech without inventing a character for background voices', async () => {
  const f = fixture();
  Object.assign(f.context, { screenplays: [] });
  await f.service.screenplay(
    f.task,
    { episodeNumber: 1, instruction: '完成正式剧本', regenerate: false },
    { sourceFingerprint: writingSourceFingerprint(f.context) },
  );
  const recipe = f.recipeCalls[0]!;
  const parsed = recipe.schema.parse({
    scenes: [
      {
        sceneKey: 's1',
        storylineEventKeys: ['s1'],
        heading: '内景 修伞铺 夜',
        summary: '小林回应电话里的妈妈',
        elements: [
          {
            kind: 'action',
            text: '电话里，妈妈说："回头跟家里说一声。"小林应了一句："知道了。"',
          },
        ],
      },
    ],
  }) as { scenes: { elements: { kind: string; characterKey?: string; text: string }[] }[] };

  expect(parsed.scenes[0]!.elements).toEqual([
    {
      kind: 'action',
      text: '电话里，妈妈说："回头跟家里说一声。"小林应了一句：',
    },
    expect.objectContaining({ characterKey: 'lin', kind: 'dialogue', text: '知道了。' }),
  ]);
});

test('does not promote role-only quotes or alter existing structured dialogue', () => {
  const existing = {
    characterKey: 'lin',
    deliveryIntent: '轻声',
    emotionalIntent: '克制',
    kind: 'dialogue' as const,
    presentation: 'on_screen' as const,
    targetDurationMilliseconds: null,
    text: '我知道了。',
  };
  const result = promoteAttributedActionDialogue(
    [{ kind: 'action', text: '姐姐问：“这本子还有几页？”' }, existing],
    [
      { characterKey: 'lin', name: '小林' },
      { characterKey: 'mei', name: '梅姨' },
    ],
  );

  expect(result).toEqual([{ kind: 'action', text: '姐姐问：“这本子还有几页？”' }, existing]);
});

test('storyline generation and review reject unprofiled people acting or speaking', async () => {
  const f = fixture();
  await f.service.storyline(f.task, {
    episodeNumber: 1,
    instruction: '建立第一集故事线',
    regenerate: false,
    rewriteWhole: false,
  });
  const recipe = f.recipeCalls[0]!;
  expect(recipe.systemPrompt).toContain('不能在事件 action、trigger、turn 或 outcome 中行动、说话');
  expect(recipe.review).toMatchObject({
    policy: 'storyline-semantic-narrative-state-v4',
    crossFieldScope: true,
  });
  expect(recipe.review?.systemPrompt).toContain('每个实际行动者、说话者、发声者和到场人物');
  const event = (eventKey: string, predecessorEventKeys: string[], characterKey: string) => ({
    action: '人物完成一次可见行动。',
    episodeEndHook: null,
    eventKey,
    eventType: 'action',
    knowledgeChange: {
      audienceLearns: [],
      characterUpdates: [{ characterKey, discardsBeliefs: [], learns: [] }],
      withheld: [],
    },
    objective: '收好店里的最后一件物品。',
    outcome: '物品被稳妥收好。',
    participants: [{ characterKey, role: 'actor' }],
    predecessorEventKeys,
    stakes: '今晚必须完成关店。',
    stateChanges: [{ before: '物品未收好', after: '物品已收好', kind: 'physical' }],
    title: eventKey,
    trigger: '关店时间到了。',
    turn: '人物决定马上动手。',
  });
  const valid = {
    summary: '两个人完成关店。',
    events: [event('event_one', [], 'lin'), event('event_two', ['event_one'], 'mei')],
  };
  expect(recipe.schema.safeParse(valid).success).toBe(true);
  expect(
    recipe.schema.safeParse({
      ...valid,
      events: [valid.events[0], event('radio_event', ['event_one'], 'radio_mama')],
    }).success,
  ).toBe(false);
});

test('existing stories require an explicit episode or global rewrite scope before generation', async () => {
  const f = fixture();
  await expect(
    f.service.story(f.task, {
      instruction: '让第一集更紧张',
      regenerate: false,
      rewriteWhole: false,
    }),
  ).rejects.toThrow('局部优化请指定');
  expect(f.runner.run).not.toHaveBeenCalled();
  await f.service.story(f.task, {
    instruction: '让第一集更紧张',
    episodeNumber: 1,
    regenerate: false,
    rewriteWhole: false,
  });
  expect(f.recipeCalls[0]!.scope).toMatchObject({ episodeNumber: 1 });
});

test('whole story creation leaves enough time for MiniMax schema repair', async () => {
  const f = fixture();
  Object.assign(f.context, { story: null });
  await f.service.story(f.task, {
    instruction: '把九十秒故事完整写好',
    regenerate: false,
    rewriteWhole: false,
  });
  expect(f.recipeCalls[0]!.generationTimeoutMs).toBe(360_000);
  expect(f.recipeCalls[0]!.systemPrompt).toContain('不得把目标时长、题材、叙事范围');
  expect(f.recipeCalls[0]!.systemPrompt).toContain('不能把正式结局写成被规则禁止');
  expect(JSON.stringify(z.toJSONSchema(f.recipeCalls[0]!.schema))).toContain(
    '每条规则必须与正式结局和状态变化同时成立',
  );
});

test('whole story save receipt exposes generated facts instead of the agent input draft', async () => {
  const f = fixture();
  Object.assign(f.context, { story: null });
  await f.service.story(f.task, {
    instruction: '名字、年龄和店铺种类由内部创作决定',
    regenerate: false,
    rewriteWhole: false,
  });
  vi.spyOn(ProjectCreativeDocumentToolService.prototype, 'writeStory').mockResolvedValue({
    document: {
      documentId: randomUUID(),
      current: { versionId: randomUUID(), versionNumber: 1 },
    },
  } as never);

  const receipt = await f.recipeCalls[0]!.save(
    {
      title: '关店以后',
      logline: '林小满和林小禾一起关掉粮油店。',
      storyCore: { protagonistDrive: { role: '妹妹林小禾，32岁。' } },
      completeStory: {
        synopsis: '姐姐林小满和妹妹林小禾在粮油店完成最后一次打烊。',
        ending: { finalState: '两人带着收音机离开已经熄灯的粮油店。' },
      },
    } as never,
    randomUUID(),
  );

  expect(receipt).toMatchObject({
    preview: {
      title: '关店以后',
      protagonist: '妹妹林小禾，32岁。',
      synopsis: expect.stringContaining('姐姐林小满和妹妹林小禾'),
      ending: expect.stringContaining('粮油店'),
    },
  });
});

test('an outdated writing context or nonexistent scene fails before creating a model recipe', async () => {
  const f = fixture();
  await expect(
    f.service.screenplay(
      f.task,
      { episodeNumber: 1, sceneNumber: 2, instruction: '修改', regenerate: false },
      { sourceFingerprint: 'outdated' },
    ),
  ).rejects.toThrow('正式来源已变化');
  await expect(
    f.service.screenplay(
      f.task,
      { episodeNumber: 1, sceneNumber: 9, instruction: '修改', regenerate: false },
      { sourceFingerprint: writingSourceFingerprint(f.context) },
    ),
  ).rejects.toThrow('场次');
  expect(f.runner.run).not.toHaveBeenCalled();
  await expect(
    f.service.screenplay(
      f.task,
      { episodeNumber: 1, instruction: '只刷新来源不要修改正文', regenerate: false },
      { sourceFingerprint: writingSourceFingerprint(f.context) },
    ),
  ).rejects.toThrow('仅刷新来源不应重新调用模型');
  expect(f.runner.run).not.toHaveBeenCalled();
});

test.each([1, 2])(
  'character generation respects the %i-episode story before saving',
  async (episodeCount) => {
    const f = fixture();
    if (episodeCount === 2)
      f.context.story!.current.content.completeStory.episodes.push({
        ...f.context.story!.current.content.completeStory.episodes[0]!,
        episodeNumber: 2,
      });
    await f.service.characters(f.task, { instruction: '建立人物关系', regenerate: false });
    const schema = f.recipeCalls[0]!.schema as typeof mainAgentCharacterDesignContentSchema;
    const changes = schema.shape.relationships.element.shape.changes;
    const first = { before: '隐瞒', after: '坦白', cause: '拿出账本', episodeNumber: 1 };
    const second = { before: '坦白', after: '共担', cause: '分担开销', episodeNumber: 2 };
    expect(changes.safeParse([first]).success).toBe(true);
    expect(changes.safeParse([first, second]).success).toBe(episodeCount === 2);
    if (episodeCount === 1) {
      expect(changes.safeParse([first, { ...second, episodeNumber: 1 }]).success).toBe(false);
      expect(changes.safeParse([second]).success).toBe(false);
      const validate = new Ajv2020().compile(z.toJSONSchema(changes));
      const candidate = {
        summary: '保留人物设计',
        relationships: [{ changes: [first, { ...second, episodeNumber: 1 }] }],
      };
      expect(validate(candidate.relationships[0]!.changes)).toBe(false);
      const repair = new AgentOutputFieldRepair();
      const offer = repair.offer(
        candidate,
        validate.errors!.map((error) => ({
          keyword: error.keyword,
          path: `$/relationships/0/changes${error.instancePath}`,
        })),
      )!;
      expect(offer.paths).toEqual(['$/relationships/0/changes']);
      const combined = { ...first, after: second.after, cause: '拿出账本坦白，再分担开销' };
      const fixed = repair.apply({
        _outputRepair: {
          candidateId: offer.candidateId,
          fields: [
            {
              path: offer.paths[0],
              arrayValue: [combined],
            },
          ],
        },
      });
      expect(fixed).toEqual({ ...candidate, relationships: [{ changes: [combined] }] });
      expect(validate([combined])).toBe(true);
      expect(z.toJSONSchema(schema)).toMatchObject({
        properties: {
          relationships: { items: { properties: { changes: { maxItems: 1 } } } },
          characters: {
            items: {
              properties: {
                episodeStates: {
                  maxItems: 1,
                  items: { properties: { episodeNumber: { const: 1 } } },
                },
              },
            },
          },
        },
      });
    }
    expect(f.recipeCalls[0]!.systemPrompt).toContain('不删除重要变化来凑条数');
    expect(f.recipeCalls[0]!.systemPrompt).toContain('只能且必须恰好一人的 role=protagonist');
    expect(f.recipeCalls[0]!.systemPrompt).toContain('不同姓名年龄，不构成改名授权');
    expect(f.recipeCalls[0]!.systemPrompt).toContain('每一对人物不分 from/to 方向只能提交一条');
    expect(z.toJSONSchema(schema)).toMatchObject({
      properties: {
        characters: {
          items: {
            properties: {
              role: { description: expect.stringContaining('恰好一人是 protagonist') },
            },
          },
        },
        relationships: {
          description: expect.stringContaining('每一对人物不分方向最多一条'),
          items: {
            properties: {
              fromCharacterKey: { description: expect.stringContaining('本次 characters') },
              toCharacterKey: {
                description: expect.stringContaining('不能与 fromCharacterKey 相同'),
              },
            },
          },
        },
      },
    });
  },
);

test('whole-cast validation rejects unknown, self and duplicate relationship endpoints before save', async () => {
  const f = fixture();
  await f.service.characters(f.task, { instruction: '建立完整人物包', regenerate: false });
  const validate = f.recipeCalls[0]!.validate!;
  const characters = [{ characterKey: 'lin' }, { characterKey: 'mei' }];
  const relationship = {
    fromCharacterKey: 'lin',
    label: '小林与梅姨',
    toCharacterKey: 'mei',
  };

  expect(() => validate({ characters, relationships: [relationship] } as never)).not.toThrow();
  expect(() =>
    validate({
      characters,
      relationships: [{ ...relationship, toCharacterKey: 'mentioned_mother' }],
    } as never),
  ).toThrow('只能引用本次 characters 中的正式人物');
  expect(() =>
    validate({
      characters,
      relationships: [{ ...relationship, toCharacterKey: 'lin' }],
    } as never),
  ).toThrow('不能连接人物自身');
  expect(() =>
    validate({
      characters,
      relationships: [
        relationship,
        { ...relationship, fromCharacterKey: 'mei', label: '梅姨与小林', toCharacterKey: 'lin' },
      ],
    } as never),
  ).toThrow('不分方向只能提交一条');
});

test('an empty cast returns correctable scope feedback and then accepts whole-cast creation', async () => {
  const f = fixture();
  f.context.characters = null;
  f.context.characterRelationships = null;
  await expect(
    f.service.characters(f.task, {
      character: '陈立川',
      fields: ['description'],
      instruction: '建立完整人物包',
      regenerate: false,
    }),
  ).rejects.toMatchObject({
    code: 'VALIDATION_ERROR',
    message: expect.stringContaining('省略 character 和 fields'),
  });
  expect(f.runner.run).not.toHaveBeenCalled();
  await f.service.characters(f.task, { instruction: '建立完整人物包', regenerate: false });
  expect(f.runner.run).toHaveBeenCalledTimes(1);
});

test('whole-cast save receipt exposes the formal names instead of requiring the agent to repeat its input', async () => {
  const f = fixture();
  await f.service.characters(f.task, { instruction: '建立完整人物包', regenerate: false });
  vi.spyOn(ProjectCreativeDocumentToolService.prototype, 'writeCharacters').mockResolvedValue({
    versions: {},
  } as never);
  const content = {
    summary: f.context.characters!.current.content.summary,
    characters: f.context.characters!.current.content.characters,
    relationships: f.context.characterRelationships!.current.content.relationships,
  };

  const receipt = await f.recipeCalls[0]!.save(content as never, randomUUID());

  expect(receipt).toMatchObject({
    savedCharacters: [
      { characterKey: 'lin', name: '小林' },
      { characterKey: 'mei', name: '梅姨' },
    ],
    savedSummary: '两个人',
  });
});

test('targeted character refinement excludes unrelated character dossiers and fixes its stable key at save time', async () => {
  const f = fixture();
  await f.service.characters(f.task, {
    character: '小林',
    fields: ['speechStyle'],
    instruction: '说话更克制',
    regenerate: false,
  });
  const recipe = f.recipeCalls[0]!;
  expect(recipe.context).toMatchObject({ character: { characterKey: 'lin' } });
  expect(JSON.stringify(recipe.context)).not.toContain('梅姨');
  expect(recipe.schema.safeParse({ characterKey: 'new-key' }).success).toBe(false);
  expect(
    recipe.schema.safeParse({ speechStyle: '新声线', storyFunction: '不允许修改' }).success,
  ).toBe(false);
  const captured = vi
    .spyOn(ProjectCreativeDocumentToolService.prototype, 'writeCharacters')
    .mockResolvedValue({ versions: {} } as never);
  const patch = recipe.schema.parse({ speechStyle: '告别时用短句，想说舍不得时停顿。' });
  const receipt = await recipe.save(patch, randomUUID());
  expect(captured.mock.calls[0]![0].content?.characters[0]).toEqual({
    ...f.context.characters!.current.content.characters[0],
    speechStyle: '告别时用短句，想说舍不得时停顿。',
  });
  expect(receipt).toMatchObject({
    changedCharacter: '小林',
    changedFields: ['speechStyle'],
    preview: { speechStyle: '告别时用短句，想说舍不得时停顿。' },
  });
  await expect(
    f.service.characters(f.task, { character: '不存在', instruction: '修改', regenerate: false }),
  ).rejects.toThrow('未唯一匹配');
});

test('internal repair binds the reviewed version and preserves the original scene scope', async () => {
  const f = fixture();
  const input = {
    episodeNumber: 1,
    sceneNumber: 2,
    instruction: f.task.instruction,
    regenerate: false,
  };
  const context = { sourceFingerprint: writingSourceFingerprint(f.context) };
  await expect(
    f.service.screenplay(f.task, input, context, {
      reviewedVersionId: randomUUID(),
      findings: [],
      editorial: undefined,
    }),
  ).rejects.toThrow('审读后的正式剧本已变化');
  expect(f.recipeCalls).toHaveLength(0);
  const reviewedVersionId = f.context.screenplays[0]!.current.versionId;
  await f.service.screenplay(f.task, input, context, {
    reviewedVersionId,
    findings: [{ sceneKey: 's2' }],
    editorial: undefined,
  });
  expect(f.recipeCalls[0]!.scope).toMatchObject({ sceneNumber: 2, repairOf: reviewedVersionId });
  expect(f.recipeCalls[0]!.context).toMatchObject({
    currentScene: { sceneKey: 's2' },
    internalRepairFeedback: { reviewedVersionId },
  });
});

test('whole-episode creation keeps the original script once without duplicate patch handles', async () => {
  const f = fixture();
  await f.service.screenplay(
    f.task,
    { episodeNumber: 1, rewriteWhole: true, regenerate: false, instruction: f.task.instruction },
    {
      sourceFingerprint: writingSourceFingerprint(f.context),
      currentEpisode: { revisionTargets: [{ currentText: 'duplicate' }] },
      informationBoundary: { policy: 'preserve canon' },
    },
  );
  const context = f.recipeCalls[0]!.context as Record<string, unknown>;
  expect(context).toMatchObject({
    informationBoundary: { policy: 'preserve canon' },
    currentEpisode: {
      editableContent: { scenes: [{ sceneKey: 's1' }, { sceneKey: 's2' }, { sceneKey: 's3' }] },
    },
  });
  expect(f.recipeCalls[0]!.review).toMatchObject({
    policy: 'screenplay-semantic-narrative-state-v9',
    semanticStates: true,
    crossFieldScope: false,
  });
  expect(f.recipeCalls[0]!.generationTimeoutMs).toBe(480_000);
  expect(f.recipeCalls[0]!.systemPrompt).toContain(
    '不能把动作节拍、柜台不同位置、案板与灶台等同一空间内的区域拆成新场',
  );
  expect(f.recipeCalls[0]!.systemPrompt).toContain('默认只提交一个 scene');
  expect(f.recipeCalls[0]!.systemPrompt).toContain('每个 scene 都必须填写至少一个正式 storylineEventKeys');
  expect(f.recipeCalls[0]!.systemPrompt).toContain('配件箱、布袋、杯子、收据');
  expect(f.recipeCalls[0]!.systemPrompt).toContain(
    '正式人物身份固定为 [{"characterKey":"lin","name":"小林"},{"characterKey":"mei","name":"梅姨"}]',
  );
  expect(context.currentEpisode).not.toHaveProperty('revisionTargets');
  expect(context.currentEpisode).toHaveProperty(
    'editableContent.scenes.0.elements.0.text',
    '保留这句原文。',
  );
});

test('a repeated whole-episode request reuses the matching saved screenplay before quality review', async () => {
  const f = fixture();
  Object.assign(f.context.screenplays[0]!.current, { changeSummary: f.task.instruction });

  const receipt = await f.service.screenplay(
    f.task,
    { episodeNumber: 1, rewriteWhole: false, regenerate: false, instruction: f.task.instruction },
    { sourceFingerprint: writingSourceFingerprint(f.context) },
  );

  expect(receipt).toMatchObject({
    changed: false,
    episodeNumber: 1,
    reused: true,
    version: f.context.screenplays[0]!.current.versionNumber,
    versionId: f.context.screenplays[0]!.current.versionId,
  });
  expect(f.runner.run).not.toHaveBeenCalled();
});

test('storyline creation shares semantic review and formal episode context', async () => {
  const f = fixture();
  await f.service.storyline(f.task, {
    instruction: f.task.instruction,
    episodeNumber: 1,
    regenerate: false,
    rewriteWhole: false,
  });
  expect(f.recipeCalls[0]!.review).toMatchObject({
    policy: 'storyline-semantic-narrative-state-v4',
    semanticStates: true,
    crossFieldScope: true,
  });
  expect(f.recipeCalls[0]!.context).toMatchObject({
    episode: { episodeNumber: 1, synopsis: '告别' },
    characters: { characters: [{ characterKey: 'lin' }, { characterKey: 'mei' }] },
  });
  expect(f.recipeCalls[0]!.systemPrompt).toContain('每个事件的 participants 至少有一名 role=actor');
  expect(f.recipeCalls[0]!.systemPrompt).toContain(
    '正式人物身份固定为 [{"characterKey":"lin","name":"小林"},{"characterKey":"mei","name":"梅姨"}]',
  );
  expect(f.recipeCalls[0]!.systemPrompt).toContain('stateChanges 必须记录 kind=decision');
  expect(f.recipeCalls[0]!.systemPrompt).toContain('输出根对象只能包含 summary 和 events');
  expect(f.recipeCalls[0]!.systemPrompt).toContain('收音机等道具不能作为 participant');
  expect(f.recipeCalls[0]!.systemPrompt).toContain('必须提交原生 JSON 数组');
  expect(f.recipeCalls[0]!.generationTimeoutMs).toBe(360_000);
  expect(JSON.stringify(z.toJSONSchema(f.recipeCalls[0]!.schema))).toContain(
    '每个事件至少有一名 role=actor',
  );
});

test('a plain-user continuation resumes an uncommitted whole episode instead of resolving internal event keys', async () => {
  const f = fixture();
  await f.service.storyline(
    {
      ...f.task,
      instruction: '继续',
      originalRequest: '真人写实的，一集大概两分钟',
      continuesPrevious: true,
    },
    {
      instruction: '修复事件内部字段',
      episodeNumber: 1,
      events: ['impersonate_luxun'],
      fields: ['outcome'],
      regenerate: false,
      rewriteWhole: false,
    },
  );
  expect(f.recipeCalls).toHaveLength(1);
  expect(f.recipeCalls[0]!.scope).toEqual({
    episodeNumber: 1,
    events: null,
    fields: null,
  });
  expect(f.recipeCalls[0]!.context).toMatchObject({
    current: null,
    selectedEvents: null,
    editableFields: null,
  });
});
test('local scene review includes nonadjacent actual text when returning to an action line', async () => {
  const f = fixture();
  await f.service.screenplay(
    f.task,
    {
      instruction: f.task.instruction,
      episodeNumber: 1,
      sceneNumber: 3,
      regenerate: false,
      rewriteWhole: false,
    },
    { sourceFingerprint: writingSourceFingerprint(f.context) },
  );
  expect(f.recipeCalls[0]!.context).toMatchObject({
    currentScene: { sceneKey: 's3' },
    neighboringScenes: [{ sceneKey: 's2' }],
    continuityScenes: [{ sceneKey: 's1', elements: [{ text: '保留这句原文。' }] }],
  });
});

test('only prepares a missing storyline for a first whole-episode screenplay with established upstream facts', () => {
  const { context } = fixture();
  const first = { ...context, screenplays: [] };
  expect(needsInitialScreenplayStoryline(first, { episodeNumber: 1 })).toBe(true);
  expect(needsInitialScreenplayStoryline(context, { episodeNumber: 1 })).toBe(false);
  expect(needsInitialScreenplayStoryline(first, { episodeNumber: 1, sceneNumber: 1 })).toBe(false);
  expect(needsInitialScreenplayStoryline(first, { episodeNumber: 2 })).toBe(false);
  expect(
    needsInitialScreenplayStoryline({ ...first, characters: null }, { episodeNumber: 1 }),
  ).toBe(false);
  expect(needsInitialScreenplayStoryline({ ...first, story: null }, { episodeNumber: 1 })).toBe(
    false,
  );
  expect(
    needsInitialScreenplayStoryline(
      { ...first, characterRelationships: null },
      { episodeNumber: 1 },
    ),
  ).toBe(false);
  const existing = {
    current: { content: { episodeNumber: 1 } },
  } as SeriesCreativeDocumentContext['storylines'][number];
  expect(
    needsInitialScreenplayStoryline({ ...first, storylines: [existing] }, { episodeNumber: 1 }),
  ).toBe(false);
  expect(
    needsInitialScreenplayStoryline(
      {
        ...first,
        storylines: [
          {
            ...existing,
            current: {
              ...existing.current,
              content: { ...existing.current.content, episodeNumber: 2 },
            },
          },
        ],
      },
      { episodeNumber: 1 },
    ),
  ).toBe(true);
});
