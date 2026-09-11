import { randomUUID } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import {
  ProjectInternalWritingService,
  writingSourceFingerprint,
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
    policy: 'semantic-narrative-state-v1',
    semanticStates: true,
  });
  expect(recipe.context).toMatchObject({
    currentScene: { sceneKey: 's2' },
    informationBoundary: { policy: 'Only current knowledge' },
    story: { ending: '告别' },
  });
  expect(JSON.stringify(recipe.context)).not.toContain('largeDuplicate');
  const captured = vi
    .spyOn(ProjectMainAgentScreenplayToolService.prototype, 'saveEpisode')
    .mockResolvedValue({ changed: true } as never);
  const output = recipe.schema.parse({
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
    policy: 'semantic-narrative-state-v1',
    semanticStates: true,
  });
  expect(f.recipeCalls[0]!.generationTimeoutMs).toBe(480_000);
  expect(context.currentEpisode).not.toHaveProperty('revisionTargets');
  expect(context.currentEpisode).toHaveProperty(
    'editableContent.scenes.0.elements.0.text',
    '保留这句原文。',
  );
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
    policy: 'semantic-narrative-state-v1',
    semanticStates: true,
  });
  expect(f.recipeCalls[0]!.context).toMatchObject({
    episode: { episodeNumber: 1, synopsis: '告别' },
    characters: { characters: [{ characterKey: 'lin' }, { characterKey: 'mei' }] },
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
