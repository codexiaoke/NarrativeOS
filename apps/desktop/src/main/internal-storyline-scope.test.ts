import { randomUUID } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import { mainAgentStorylineEventSchema } from '@narrativeos/contracts';
import { InternalCreationTaskService, type InternalCreationRecipe } from './internal-creation-task';
import { ProjectCreativeDocumentToolService } from './project-creative-document-tool-service';
import {
  ProjectInternalWritingService,
  developStorylineSchema,
} from './project-internal-writing-service';

afterEach(() => vi.restoreAllMocks());

function fixture() {
  const document = (content: unknown) => ({
    documentId: randomUUID(),
    current: {
      versionId: randomUUID(),
      versionNumber: 4,
      content,
    },
  });
  const events = ['小林放下工具', '梅姨收下钥匙', '梅姨递出黄伞'].map((title, i) =>
    mainAgentStorylineEventSchema.parse({
      eventKey: `evt_${i}`,
      episodeNumber: 1,
      sequenceInEpisode: i + 1,
      title,
      action: title,
      objective: '告别',
      outcome: '继续告别',
      stakes: '是否接受告别',
      trigger: '小林要离城',
      turn: '面对告别',
      episodeEndHook: null,
      eventType: 'action',
      predecessorEventKeys: i ? [`evt_${i - 1}`] : [],
      participants: [{ characterKey: 'lin', role: 'actor' }],
      knowledgeChange: { audienceLearns: [], characterUpdates: [], withheld: [] },
      stateChanges: [{ kind: 'prop', before: '钥匙在柜台', after: '钥匙在小林手里' }],
    }),
  );
  const current = document({ episodeNumber: 1, summary: '原有概要', events });
  const context = {
    project: { projectId: randomUUID() },
    story: document({ completeStory: { episodes: [{ episodeNumber: 1, synopsis: '告别' }] } }),
    characters: document({ characters: [{ characterKey: 'lin', episodeStates: [] }] }),
    characterRelationships: document({ relationships: [] }),
    characterVisual: null,
    storylines: [current],
    screenplays: [],
  } as unknown as SeriesCreativeDocumentContext;
  vi.spyOn(ProjectCreativeDocumentToolService.prototype, 'readSeriesContext').mockResolvedValue(
    context,
  );
  const runner = new InternalCreationTaskService({
    root: '/unused',
    generate: async () => undefined,
    modelConfigurationKey: async () => 'test',
  });
  const recipes: InternalCreationRecipe<unknown>[] = [];
  vi.spyOn(runner, 'run').mockImplementation(async (_task, recipe) => {
    recipes.push(recipe as InternalCreationRecipe<unknown>);
    return { prepared: true };
  });
  const request = vi
    .fn<(input: unknown) => Promise<never>>()
    .mockRejectedValue(new Error('captured kernel boundary'));
  const service = new ProjectInternalWritingService({ request } as unknown as KernelClient, runner);
  const task = {
    projectId: context.project.projectId,
    parentTaskId: randomUUID(),
    instruction: '补齐钥匙交接',
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' as const },
    signal: new AbortController().signal,
  };
  const run = (input: Record<string, unknown>) =>
    service.storyline(
      task,
      developStorylineSchema.parse({ episodeNumber: 1, instruction: task.instruction, ...input }),
    );
  return { events, current, context, runner, recipes, request, run, task };
}

test('existing storyline requires explicit local scope or whole-episode rewrite before any model call', async () => {
  const f = fixture();
  await expect(f.run({})).rejects.toThrow('局部修改指定');
  await expect(f.run({ events: ['evt_0'] })).rejects.toThrow('fields');
  await expect(f.run({ fields: ['action'] })).rejects.toThrow('events');
  await expect(
    f.run({ events: ['evt_0'], fields: ['action'], rewriteWhole: true }),
  ).rejects.toThrow('不能同时');
  await expect(f.run({ events: ['不存在'], fields: ['action'] })).rejects.toThrow(
    '小林放下工具 (evt_0)',
  );
  await expect(f.run({ events: ['evt_0', '小林放下工具'], fields: ['action'] })).rejects.toThrow(
    '重复指定',
  );
  expect(f.runner.run).not.toHaveBeenCalled();
  await f.run({ rewriteWhole: true });
  expect(f.recipes).toHaveLength(1);
});

test('local output cannot change unselected events, fields, stable identifiers, order or summary', async () => {
  const f = fixture();
  await f.run({ events: ['小林放下工具', 'evt_1'], fields: ['action', 'stateChanges'] });
  const recipe = f.recipes[0]!;
  expect(recipe.context).toMatchObject({
    current: { events: f.events },
    selectedEvents: [f.events[0], f.events[1]],
  });
  expect(recipe.review).toBeDefined();
  for (const event of [
    { eventKey: 'evt_2', action: '越界' },
    { eventKey: 'evt_0', title: '改标题' },
    { eventKey: 'evt_0', sequenceInEpisode: 3 },
    { eventKey: 'evt_0', episodeNumber: 2 },
  ])
    expect(recipe.schema.safeParse({ events: [event] }).success).toBe(false);
  expect(
    recipe.schema.safeParse({
      events: [{ eventKey: 'evt_0', action: '取钥匙' }],
      summary: '改概要',
    }).success,
  ).toBe(false);
  const duplicate = recipe.schema.parse({
    events: [
      { eventKey: 'evt_0', action: '取钥匙' },
      { eventKey: 'evt_0', action: '取两次' },
    ],
  });
  expect(() => recipe.validate?.(duplicate)).toThrow('不能重复');
  expect(() => recipe.validate?.(recipe.schema.parse({ events: [{ eventKey: 'evt_0' }] }))).toThrow(
    '至少需要',
  );
  const output = recipe.schema.parse({
    events: [
      { eventKey: 'evt_1', action: '梅姨在门口接过小林递来的钥匙' },
      { eventKey: 'evt_0', action: '小林放下工具，从柜台取回钥匙，带到雨棚下' },
    ],
  });
  recipe.validate?.(output);
  await expect(recipe.save(output, randomUUID())).rejects.toThrow('captured kernel boundary');
  const sent = f.request.mock.calls[0]![0] as {
    payload: {
      content: { summary: string; events: unknown[] };
      expectedEpisodes: unknown[];
      expectedSourceVersions: unknown[];
    };
  };
  expect(sent.payload.content).toEqual({
    summary: '原有概要',
    events: [
      { ...f.events[0], action: '小林放下工具，从柜台取回钥匙，带到雨棚下' },
      { ...f.events[1], action: '梅姨在门口接过小林递来的钥匙' },
      f.events[2],
    ],
  });
  expect(sent.payload.expectedEpisodes).toEqual([
    { episodeNumber: 1, versionId: f.current.current.versionId },
  ]);
  expect(sent.payload.expectedSourceVersions).toContainEqual({
    documentId: f.context.story!.documentId,
    versionId: f.context.story!.current.versionId,
  });
});

test('first creation still works without an event selection', async () => {
  const f = fixture();
  f.context.storylines.splice(0);
  await f.run({});
  expect(f.recipes).toHaveLength(1);
  expect(
    f.recipes[0]!.schema.safeParse({
      summary: '故事线',
      events: f.events.map(({ episodeNumber, sequenceInEpisode, ...event }) => {
        expect(episodeNumber).toBe(1);
        expect(sequenceInEpisode).toBeGreaterThan(0);
        return event;
      }),
    }).success,
  ).toBe(true);
});

test('first creation removes invented withheld facts when the user requested no secrets', async () => {
  const f = fixture();
  f.context.storylines.splice(0);
  f.task.instruction = '姐妹正常关店，无秘密，不要隐瞒。妈妈只通过电话说一句。';
  await f.run({});
  const recipe = f.recipes[0]!;
  expect(recipe.systemPrompt).toContain('电话、广播、录音');
  const output = recipe.schema.parse({
    summary: '姐妹正常关店。',
    events: f.events.map(({ episodeNumber, sequenceInEpisode, ...event }, index) => ({
      ...event,
      knowledgeChange: {
        ...event.knowledgeChange,
        withheld:
          index === 0
            ? [{ fact: '妹妹事先写下频率却不告诉姐姐', fromCharacterKeys: ['lin'] }]
            : [],
      },
    })),
  });
  expect(
    (
      output as {
        events: { knowledgeChange: { withheld: unknown[] } }[];
      }
    ).events.every((event) => event.knowledgeChange.withheld.length === 0),
  ).toBe(true);
});
