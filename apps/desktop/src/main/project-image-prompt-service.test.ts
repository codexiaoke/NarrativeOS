import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { InternalCreationTaskService, type InternalCreationTask } from './internal-creation-task';
import {
  generateShotFramesSchema,
  ProjectImagePromptService,
  prepareImagePromptSchema,
} from './project-image-prompt-service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'image-prompt-'));
  roots.push(root);
  const projectId = randomUUID();
  const panelVersionId = randomUUID();
  const endPanelVersionId = randomUUID();
  const scene = {
    directing: { scene: { episodeNumber: 1, sceneNumber: 1, scriptSceneId: randomUUID() } },
    generationHandoffVersionId: randomUUID() as string | null,
    liveStatus: 'idle',
    issues: [] as string[],
    shots: [
      {
        item: { productionCode: 'SH001' },
        plan: { camera: 'close-up' },
        baseSchemeHash: null,
        issues: ['需要当前首帧和尾帧的真实图片。'],
        start: { panelVersionId, artifact: null, actionState: '黄铜钥匙放在柜台上' },
        end: { panelVersionId: endPanelVersionId, artifact: null, actionState: '黄铜钥匙被拿起' },
        units: [
          {
            unitId: randomUUID(),
            kind: 'panel_image',
            panelVersionIds: [panelVersionId],
            textSpecification: { prompts: { image: '黄铜钥匙静置于木柜台上，近景。' } },
          },
          {
            unitId: randomUUID(),
            kind: 'panel_image',
            panelVersionIds: [endPanelVersionId],
            textSpecification: { prompts: { image: '一只手从木柜台上拿起黄铜钥匙，近景。' } },
          },
        ],
      },
    ],
  };
  const preset = {
    id: randomUUID(),
    name: '现有图片工作流',
    mediaKind: 'image',
    current: {
      versionId: randomUUID(),
      workflowProfileVersionId: randomUUID(),
      supportedTargetTypes: ['scene', 'prop', 'storyboard_panel'],
      defaultParameters: { steps: 12 },
    },
    promptCapabilities: {
      workflowName: 'Existing image model',
      modelDependencies: ['existing-weight'],
      knownLimitations: ['不支持多参考图'],
      inputSlots: [{ slotId: 'positive_prompt', valueType: 'text' }],
    },
  };
  const production = {
    document: {
      current: {
        versionId: randomUUID(),
        content: {
          props: [
            { propKey: 'brass-key', propName: '黄铜钥匙', materials: '黄铜', markings: '无' },
          ],
          locations: [
            { locationKey: 'shop', locationName: '修伞铺', spatialLayout: '木柜台位于门左侧' },
          ],
          sceneStates: [
            {
              episodeNumber: 1,
              sceneKey: 's1',
              locationKey: 'shop',
              lighting: '暖灯',
              weather: '雨夜',
              setDressingChanges: [],
              unresolvedFacts: [],
              sourceVersionId: randomUUID(),
              sourceSceneFingerprint: 'a'.repeat(64),
            },
          ],
        },
      },
    },
    scenes: [
      {
        episodeNumber: 1,
        sceneNumber: 1,
        sceneKey: 's1',
        heading: '修伞铺 夜',
        stateFreshness: 'current',
      },
    ],
  };
  const sources = {
    media: vi.fn(async () => ({ presets: [preset] })),
    director: vi.fn(async () => ({ projectId, scenes: [scene] })),
    production: vi.fn(async () => production),
    series: vi.fn(async () => ({ project: { title: '雨停之前' } })),
  };
  const generate = vi.fn(async () => ({
    positive: 'Close-up of a brass key resting on a wooden counter.',
    negative: '',
  }));
  const runner = new InternalCreationTaskService({
    root: join(root, 'runs'),
    generate,
    modelConfigurationKey: async () => 'test-config',
  });
  const service = new ProjectImagePromptService(
    runner,
    join(root, 'prompts'),
    sources as unknown as ConstructorParameters<typeof ProjectImagePromptService>[2],
  );
  const task: InternalCreationTask = {
    projectId,
    parentTaskId: randomUUID(),
    instruction: '准备首帧图片提示词，不生成图片。',
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    signal: new AbortController().signal,
  };
  const input = prepareImagePromptSchema.parse({
    target: 'frame',
    episodeNumber: 1,
    sceneNumber: 1,
    shotCode: 'SH001',
    frame: 'start',
  });
  return { root, service, task, input, scene, preset, production, sources, generate };
}

test('initial frame preparation needs fresh text, not existing frame pixels; persists and reuses exact result', async () => {
  const f = await fixture();
  const receipt = await f.service.prepare(f.task, f.input);
  expect(receipt).toMatchObject({
    status: 'prepared',
    mediaGenerated: false,
    referencesBound: false,
  });
  const persisted = JSON.parse(
    await readFile(
      join(f.root, 'prompts', f.task.projectId, `${receipt.preparationId}.json`),
      'utf8',
    ),
  );
  expect(persisted.generationContext).toMatchObject({
    generationHandoffVersionId: f.scene.generationHandoffVersionId,
    panelVersionId: f.scene.shots[0]!.start.panelVersionId,
  });
  expect(persisted.preview).toEqual(receipt.preview);
  const request = f.generate.mock.calls[0] as unknown as [{ userPrompt: string }];
  expect(request[0].userPrompt).toContain('黄铜钥匙静置');
  expect(request[0].userPrompt).toContain('不支持多参考图');
  expect(await f.service.prepare(f.task, f.input)).toMatchObject({ reused: true });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('stale handoff, ambiguous preset and invalid scope fail before model usage', async () => {
  const f = await fixture();
  f.scene.generationHandoffVersionId = null;
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('正式镜头');
  f.sources.media.mockResolvedValueOnce({ presets: [f.preset, { ...f.preset, name: '另一个' }] });
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('指定一个');
  await expect(f.service.prepare(f.task, { ...f.input, sceneNumber: undefined })).rejects.toThrow(
    '场号',
  );
  expect(f.generate).not.toHaveBeenCalled();
});

test('source changes during generation cannot produce a saved preparation', async () => {
  const f = await fixture();
  f.generate.mockImplementationOnce(async () => {
    f.scene.generationHandoffVersionId = randomUUID();
    return { positive: 'A stale image.', negative: '' };
  });
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('正式来源已变化');
  await expect(readdir(join(f.root, 'prompts'))).rejects.toThrow();
});

test('live director status changes do not invalidate unchanged formal frame versions', async () => {
  const f = await fixture();
  f.generate.mockImplementationOnce(async () => {
    f.scene.liveStatus = 'generating';
    return { positive: 'A current storyboard frame.', negative: '' };
  });
  await expect(f.service.prepare(f.task, f.input)).resolves.toMatchObject({ status: 'prepared' });
});

test('shot frame generation prepares and submits start then end without exposing orchestration to agent', async () => {
  const f = await fixture();
  const createJob = vi.fn(
    async (input: { requestKey: string; role: string; targetId: string }) => ({
      contractVersion: 1,
      job: { id: randomUUID(), status: 'queued', targetId: input.targetId },
      message: 'submitted',
    }),
  );
  const receipt = await f.service.generateShotFrames(
    { ...f.task, instruction: '把这个镜头的首尾帧生成出来给我看。' },
    generateShotFramesSchema.parse({
      episodeNumber: 1,
      sceneNumber: 1,
      shotCode: 'SH001',
    }),
    { createJob } as unknown as Parameters<ProjectImagePromptService['generateShotFrames']>[2],
  );

  expect(receipt).toMatchObject({
    status: 'submitted',
    mediaGenerated: true,
    videoGenerated: false,
    candidatesAdopted: false,
    jobs: [{ frame: 'start' }, { frame: 'end' }],
  });
  expect(createJob).toHaveBeenCalledTimes(2);
  expect(createJob.mock.calls.map(([input]) => input.targetId)).toEqual([
    f.scene.shots[0]!.start.panelVersionId,
    f.scene.shots[0]!.end.panelVersionId,
  ]);
  expect(createJob.mock.calls.map(([input]) => input.role)).toEqual(['首帧', '尾帧']);
  expect(f.generate).toHaveBeenCalledTimes(2);

  await f.service.generateShotFrames(
    { ...f.task, instruction: '首帧再画一张。', regenerate: true },
    generateShotFramesSchema.parse({
      episodeNumber: 1,
      sceneNumber: 1,
      shotCode: 'SH001',
      frames: 'start',
      regenerate: true,
    }),
    { createJob } as unknown as Parameters<ProjectImagePromptService['generateShotFrames']>[2],
  );
  expect(createJob).toHaveBeenCalledTimes(3);
  expect(createJob.mock.calls[0]![0].requestKey).not.toBe(createJob.mock.calls[2]![0].requestKey);
  expect(createJob.mock.calls.map(([input]) => input.requestKey)).toEqual([
    expect.stringMatching(/^frame\.[0-9a-f-]{36}\.start$/u),
    expect.stringMatching(/^frame\.[0-9a-f-]{36}\.end$/u),
    expect.stringMatching(/^frame\.[0-9a-f-]{36}\.start$/u),
  ]);
  expect(f.generate).toHaveBeenCalledTimes(3);
});

test('unsupported negatives and untranslated prompts are rejected before persistence', async () => {
  const f = await fixture();
  f.generate.mockResolvedValueOnce({ positive: 'A brass key.', negative: 'blur' });
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow();
  f.generate.mockResolvedValueOnce({ positive: '黄铜钥匙。', negative: '' });
  await expect(
    f.service.prepare({ ...f.task, parentTaskId: randomUUID(), instruction: '再次准备' }, f.input),
  ).rejects.toThrow('必须使用英文');
  await expect(readdir(join(f.root, 'prompts'))).rejects.toThrow();
});

test('prop and scene prompts gather only their formal target context and stale scenes stop early', async () => {
  const f = await fixture();
  await f.service.prepare(
    f.task,
    prepareImagePromptSchema.parse({ target: 'prop', prop: '黄铜钥匙' }),
  );
  expect(f.sources.director).not.toHaveBeenCalled();
  const request = f.generate.mock.calls[0] as unknown as [{ userPrompt: string }];
  expect(request[0].userPrompt).toContain('黄铜');
  expect(request[0].userPrompt).not.toContain('木柜台位于门左侧');
  await f.service.prepare(
    f.task,
    prepareImagePromptSchema.parse({ target: 'scene', episodeNumber: 1, sceneNumber: 1 }),
  );
  const second = f.generate.mock.calls[1] as unknown as [{ userPrompt: string }];
  expect(second[0].userPrompt).toContain('木柜台位于门左侧');
  f.production.scenes[0]!.stateFreshness = 'stale';
  await expect(
    f.service.prepare(
      f.task,
      prepareImagePromptSchema.parse({ target: 'scene', episodeNumber: 1, sceneNumber: 1 }),
    ),
  ).rejects.toThrow('已过期');
  expect(f.generate).toHaveBeenCalledTimes(2);
});
