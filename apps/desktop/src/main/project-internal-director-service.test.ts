import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { DirectorWorkspace, DirectorSaveVideoPromptInput } from '@narrativeos/contracts';
import { InternalCreationTaskService, type InternalCreationTask } from './internal-creation-task';
import { ProjectInternalDirectorService } from './project-internal-director-service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'director-prompt-'));
  roots.push(root);
  const workspace = {
    projectId: randomUUID(),
    scenes: [
      {
        directing: { scene: { episodeNumber: 1, sceneNumber: 1 }, intent: '克制的告别' },
        issues: [],
        shots: [
          {
            plan: { shotId: randomUUID(), action: '放下钥匙' },
            item: { productionCode: 'SH001', targetDurationFrames: 120 },
            baseSchemeHash: 'a'.repeat(64),
            issues: [],
            videoPrompt: null,
            start: {
              artifact: { artifactId: randomUUID(), sha256: 'b'.repeat(64) },
              actionState: '手握钥匙',
            },
            end: {
              artifact: { artifactId: randomUUID(), sha256: 'c'.repeat(64) },
              actionState: '钥匙放在柜台',
            },
            units: [
              {
                kind: 'shot_video',
                textSpecification: {
                  action: '放下钥匙，抬眼看店主',
                  referenceSlots: [
                    {
                      role: 'character_look',
                      sourceVersionId: randomUUID(),
                      label: '陈穗人物参考：黑色高领与深色外套',
                      required: true,
                      artifact: { artifactId: randomUUID(), sha256: 'd'.repeat(64) },
                      status: 'available',
                    },
                    {
                      role: 'environment',
                      sourceVersionId: randomUUID(),
                      label: '关店后的餐馆空间参考',
                      required: true,
                      artifact: { artifactId: randomUUID(), sha256: 'e'.repeat(64) },
                      status: 'available',
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
  } as unknown as DirectorWorkspace;
  const preset = {
    id: randomUUID(),
    name: '既有多图参考视频',
    mediaKind: 'video',
    current: {
      versionId: randomUUID(),
      workflowProfileVersionId: randomUUID(),
      supportedTargetTypes: ['scene'],
      defaultParameters: {},
    },
    promptCapabilities: {
      workflowName: 'Existing video model',
      modelDependencies: ['existing-model'],
      knownLimitations: ['无声音输出'],
      availableInputSlots: [
        'custom.reference_image_1',
        'custom.reference_image_2',
        'positive_prompt',
        'duration_frames',
        'frame_rate',
      ],
      inputSlots: [
        'custom.reference_image_1',
        'custom.reference_image_2',
        'positive_prompt',
        'duration_frames',
        'frame_rate',
      ].map((slotId, i) => ({
        slotId,
        nodeId: String(i),
        inputName: 'value',
        valueType: i < 2 ? 'artifact' : i === 2 ? 'text' : 'number',
      })),
    },
  };
  const shot = workspace.scenes[0]!.shots[0]!;
  const generate = vi.fn(async () => ({
    positive: 'He places the brass key on the counter and looks up.',
    negative: '',
  }));
  const sources = {
    workspace: vi.fn(async () => workspace),
    media: vi.fn(async () => ({ presets: [preset] })) as never,
    save: vi.fn(async (input: DirectorSaveVideoPromptInput) => {
      shot.videoPrompt = {
        positive: input.positive,
        negative: input.negative,
        baseSchemeHash: input.expectedBaseSchemeHash,
        preparedFor: input.preparedFor,
        updatedAt: new Date().toISOString(),
      };
      return shot.videoPrompt;
    }),
  };
  const runner = new InternalCreationTaskService({
    root,
    generate,
    modelConfigurationKey: async () => 'minimax-config',
  });
  const service = new ProjectInternalDirectorService(runner, sources);
  const task: InternalCreationTask = {
    projectId: workspace.projectId,
    parentTaskId: randomUUID(),
    instruction: '保持克制动作，准备视频提示词',
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    signal: new AbortController().signal,
  };
  const input = {
    episodeNumber: 1,
    sceneNumber: 1,
    shotCode: 'SH001',
    instruction: task.instruction,
    regenerate: false,
  };
  return { service, task, input, workspace, shot, preset, generate, sources };
}

test('one internal call compiles formal shot and workflow context, pins the save and reuses its exact receipt', async () => {
  const f = await fixture();
  const result = await f.service.prepare(f.task, f.input);
  expect(result).toMatchObject({
    status: 'saved',
    videoGenerated: false,
    requiresUserConfirmation: true,
  });
  expect(f.sources.save).toHaveBeenCalledWith(
    expect.objectContaining({
      expectedBaseSchemeHash: f.shot.baseSchemeHash,
      expectedPromptHash: null,
      preparedFor: {
        presetVersionId: f.preset.current.versionId,
        workflowProfileVersionId: f.preset.current.workflowProfileVersionId,
      },
    }),
  );
  const request = f.generate.mock.calls[0] as unknown as [
    { userPrompt: string; outputTool: { parameters: unknown } },
  ];
  expect(request[0].userPrompt).toContain('陈穗人物参考：黑色高领与深色外套');
  expect(request[0].userPrompt).toContain('关店后的餐馆空间参考');
  expect(request[0].userPrompt).toContain('无声音输出');
  expect(JSON.stringify(request[0].outputTool.parameters)).toContain('const');
  expect(await f.service.prepare(f.task, f.input)).toMatchObject({ reused: true });
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.sources.save).toHaveBeenCalledTimes(1);
});

test('missing references or video specification returns a concrete prerequisite before spending tokens', async () => {
  const f = await fixture();
  f.shot.baseSchemeHash = null;
  f.workspace.scenes[0]!.issues = ['Current directing, delivery and visual releases are required.'];
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('导演、交付与视觉方案需要更新');
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('不是缺少用户确认');
  f.shot.baseSchemeHash = 'a'.repeat(64);
  f.workspace.scenes[0]!.issues = [];
  f.shot.units = [];
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('视频文字规格');
  expect(f.generate).not.toHaveBeenCalled();
  expect(f.sources.save).not.toHaveBeenCalled();
});

test('incompatible reference bindings and unsupported negative prompts cannot be saved', async () => {
  const f = await fixture();
  f.preset.promptCapabilities.inputSlots[1]!.nodeId = '0';
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('独立');
  expect(f.generate).not.toHaveBeenCalled();
  f.preset.promptCapabilities.inputSlots[1]!.nodeId = '1';
  f.generate.mockResolvedValueOnce({ positive: 'The same action.', negative: 'bad quality' });
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow();
  expect(f.sources.save).not.toHaveBeenCalled();
});

test('requires numeric duration controls, including integer ports, before calling the model', async () => {
  const f = await fixture();
  const duration = f.preset.promptCapabilities.inputSlots.find(
    (s) => s.slotId === 'duration_frames',
  )!;
  duration.valueType = 'string';
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('没有匹配');
  expect(f.generate).not.toHaveBeenCalled();
  duration.valueType = 'integer';
  expect(await f.service.prepare(f.task, f.input)).toMatchObject({ status: 'saved' });
});

test('a prompt changed during generation is detected even when the reference scheme stays the same', async () => {
  const f = await fixture();
  f.generate.mockImplementationOnce(async () => {
    f.shot.videoPrompt = {
      positive: 'A newer edit.',
      negative: '',
      baseSchemeHash: f.shot.baseSchemeHash!,
      updatedAt: new Date().toISOString(),
    };
    return { positive: 'A stale generated edit.', negative: '' };
  });
  await expect(f.service.prepare(f.task, f.input)).rejects.toThrow('正式来源已变化');
  expect(f.sources.save).not.toHaveBeenCalled();
});
