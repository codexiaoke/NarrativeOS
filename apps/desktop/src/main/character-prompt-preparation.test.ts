import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { PROTOCOL_VERSION, type SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import { KernelClientError, type KernelClient } from '@narrativeos/kernel-client';
import {
  CharacterPromptPreparationService,
  prepareCharacterPromptSchema,
  type CharacterPromptTask,
} from './character-prompt-preparation';

const positive = (directions = 'Face close-up in soft light.') => ({
  appearance: 'A young man with an oval face, short black hair and a navy jacket.',
  composition: 'A photographic head-and-shoulders portrait.',
  directions,
});
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function fixture(modelTimeoutMs?: number) {
  const root = await mkdtemp(join(tmpdir(), 'nos-prompt-preparation-'));
  directories.push(root);
  const projectId = randomUUID();
  const now = new Date().toISOString();
  const story = {
    documentId: randomUUID(),
    current: {
      versionId: randomUUID(),
      content: { completeStory: { synopsis: 'Two sisters quietly close their shop.' } },
    },
  };
  const characters = { documentId: randomUUID(), current: { versionId: randomUUID() } };
  const documentId = randomUUID();
  const prompt = {
    assetKind: 'face_closeup',
    view: 'face_closeup',
    promptId: randomUUID(),
    revision: 1,
    baseNegativePrompt: 'blurred face',
    basePositivePrompt: 'A young man in a navy jacket.',
    effectiveNegativePrompt: 'blurred face',
    effectivePositivePrompt: 'A young man in a navy jacket.',
    editNote: null,
    editScope: 'one_image',
    status: 'confirmed',
    negativeCompilationId: randomUUID(),
    positiveCompilationId: randomUUID(),
    negativeTemplateVersionId: randomUUID(),
    positiveTemplateVersionId: randomUUID(),
  };
  const character = {
    characterId: randomUUID(),
    characterKey: 'lin',
    name: '林',
    sourceFingerprint: 'a'.repeat(64),
    identity: {
      ageAppearance: '26 years old',
      bodyProportions: 'lean',
      complexion: 'warm',
      facialStructure: 'oval face',
      stableHair: 'short black hair',
      identityMarkers: [],
      immutableConstraints: ['oval face'],
    },
    look: {
      lookId: randomUUID(),
      label: 'work',
      accessories: [],
      condition: 'clean',
      hair: 'short black hair',
      makeup: 'natural',
      wardrobe: ['navy jacket'],
    },
    prompts: [prompt],
  };
  let context = {
    project: { projectId, name: 'Test' },
    story,
    characters,
    screenplays: [],
    storylines: [],
    characterVisual: {
      documentId,
      projectId,
      documentType: 'character_visual',
      documentKey: 'main',
      createdAt: now,
      updatedAt: now,
      current: {
        documentId,
        versionId: randomUUID(),
        versionNumber: 1,
        authorType: 'agent',
        changeSet: {},
        changeSummary: 'initial',
        createdAt: now,
        parentVersionId: null,
        modelId: null,
        providerId: null,
        skillName: null,
        skillVersion: null,
        dependencies: [story, characters].map((d) => ({
          dependencyKind: 'source',
          targetDocumentId: d.documentId,
          targetVersionId: d.current.versionId,
        })),
        content: {
          summary: 'visual design',
          characters: [
            character,
            {
              ...structuredClone(character),
              name: 'Unrelated',
              characterKey: 'other',
              characterId: randomUUID(),
            },
          ],
          projectProfile: {
            motionStyle: 'natural',
            paletteMood: 'warm',
            realismLevel: 'realistic',
            renderTechnique: 'photographic',
            styleFamily: 'cinematic',
            visualMedium: 'live_action',
            storyWorld: {
              city: null,
              climate: null,
              country: null,
              culturalNotes: [],
              era: 'contemporary',
              locality: null,
              mode: 'real',
              region: null,
              seasons: [],
            },
          },
        },
      },
    },
  } as unknown as SeriesCreativeDocumentContext;
  const request = vi.fn(async (message) => {
    expect(message.payload.expectedCurrentVersionId).toBe(
      context.characterVisual!.current.versionId,
    );
    const next = structuredClone(context);
    const current = next.characterVisual!.current;
    current.versionId = randomUUID();
    current.versionNumber += 1;
    const p = current.content.characters[0]!.prompts[0]!;
    if (message.payload.positivePrompt) p.effectivePositivePrompt = message.payload.positivePrompt;
    if (message.payload.negativePrompt) p.effectiveNegativePrompt = message.payload.negativePrompt;
    p.revision += 1;
    context = next;
    return {
      ok: true,
      operation: message.operation,
      protocolVersion: PROTOCOL_VERSION,
      requestId: message.requestId,
      result: {
        document: next.characterVisual,
        characterCount: 2,
        promptCount: 2,
        replayed: false,
      },
    };
  });
  const generate = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => positive());
  const service = new CharacterPromptPreparationService({
    ...(modelTimeoutMs === undefined ? {} : { modelTimeoutMs }),
    root,
    kernel: { request } as unknown as KernelClient,
    generate,
    loadContext: async () => structuredClone(context),
  });
  const task: CharacterPromptTask = {
    projectId,
    parentTaskId: randomUUID(),
    selection: { provider: 'test', modelId: 'test-model', reasoningEffort: 'medium' },
    modelConfigurationKey: 'revision-1',
    signal: new AbortController().signal,
    input: prepareCharacterPromptSchema.parse({
      character: '林',
      view: 'face_closeup',
      instruction: '柔和光线',
    }),
  };
  return { root, service, task, request, generate, context: () => context };
}

test('one internal call saves only the selected prompt and returns a compact receipt; repeat reuses across instances', async () => {
  const f = await fixture();
  const before = structuredClone(f.context());
  const result = await f.service.prepare(f.task);
  expect(result).toMatchObject({ status: 'saved', reused: false, versionNumber: 2 });
  expect(result).not.toHaveProperty('document');
  expect(JSON.stringify(result).length).toBeLessThan(1200);
  expect(f.generate).toHaveBeenCalledTimes(1);
  const supplied = (f.generate.mock.calls[0] as unknown as [{ userPrompt: string }])[0].userPrompt;
  expect(supplied).not.toContain('Unrelated');
  expect(supplied).toContain('navy jacket');
  expect(supplied).toContain('Two sisters quietly close their shop.');
  expect(f.request.mock.calls[0]![0].payload).not.toHaveProperty('negativePrompt');
  expect(f.context().characterVisual!.current.content.characters[1]).toEqual(
    before.characterVisual!.current.content.characters[1],
  );
  expect(f.context().characterVisual!.current.content.characters[0]!.identity).toEqual(
    before.characterVisual!.current.content.characters[0]!.identity,
  );
  const restarted = new CharacterPromptPreparationService({
    root: f.root,
    kernel: { request: f.request } as unknown as KernelClient,
    generate: f.generate,
    loadContext: async () => structuredClone(f.context()),
  });
  expect(await restarted.prepare(f.task)).toMatchObject({ reused: true });
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.request).toHaveBeenCalledTimes(1);
  const records = await readdir(join(f.root, f.task.projectId));
  expect(await readFile(join(f.root, f.task.projectId, `${result.runId}.json`), 'utf8')).toContain(
    f.task.parentTaskId,
  );
  expect(records).toHaveLength(2);
  await restarted.prepare({ ...f.task, input: { ...f.task.input, regenerate: true } });
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('passes original user wording separately and does not reuse a different request', async () => {
  const f = await fixture();
  await f.service.prepare({ ...f.task, userRequest: '双手抱箱走到门口，轻轻回头。' });
  const request = (f.generate.mock.calls[0] as unknown as [{ userPrompt: string }])[0];
  expect(JSON.parse(request.userPrompt)).toMatchObject({
    userRequest: '双手抱箱走到门口，轻轻回头。',
  });
  expect(JSON.parse(request.userPrompt)).not.toHaveProperty('instruction');
  expect(Object.keys(JSON.parse(request.userPrompt)).at(-1)).toBe('userRequest');
  expect(request.userPrompt).not.toContain(f.task.input.instruction);
  await f.service.prepare({ ...f.task, userRequest: '双手抱箱，正面站立。' });
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('compiles compact sections once and excludes inherited negative prose from positive context', async () => {
  const f = await fixture();
  const prompt = f.context().characterVisual!.current.content.characters[0]!.prompts[0]!;
  prompt.effectivePositivePrompt = 'Standing beside a counter.\nReverse: bad anatomy, cropped legs';
  const parts = positive('Stand beside the counter with both shoes visible.');
  f.generate.mockResolvedValueOnce(parts);
  await f.service.prepare(f.task);
  const supplied = f.generate.mock.calls[0]![0] as { userPrompt: string };
  expect(JSON.parse(supplied.userPrompt).currentPrompt).toBe('Standing beside a counter.');
  expect(f.request.mock.calls[0]![0].payload.positivePrompt).toBe(
    [parts.appearance, parts.composition, parts.directions].join('\n\n'),
  );
  expect(f.request.mock.calls[0]![0].payload).not.toHaveProperty('negativePrompt');
});

test('negative revisions remain separate and do not acquire positive composition fields', async () => {
  const f = await fixture();
  f.generate.mockResolvedValueOnce({ prompt: 'cropped feet, duplicate limbs' });
  await f.service.prepare({ ...f.task, input: { ...f.task.input, side: 'negative' } });
  expect(f.request.mock.calls[0]![0].payload.negativePrompt).toBe('cropped feet, duplicate limbs');
  expect(f.request.mock.calls[0]![0].payload).not.toHaveProperty('positivePrompt');
});

test('accepts complete visual details beyond the style target without a needless repair', async () => {
  const f = await fixture();
  f.generate.mockResolvedValueOnce({
    ...positive(),
    appearance: 'Identity and wardrobe detail. '.repeat(20),
  });
  await expect(f.service.prepare(f.task)).resolves.toMatchObject({ status: 'saved' });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('overlong output is rejected without truncating a requested action or saving it', async () => {
  const f = await fixture();
  f.generate.mockResolvedValueOnce(positive('Look back over the shoulder. '.repeat(150)));
  await expect(f.service.prepare(f.task)).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
});

test('unresolved targets and stale sources fail before spending model tokens', async () => {
  const f = await fixture();
  await expect(
    f.service.prepare({ ...f.task, input: { ...f.task.input, character: 'Missing' } }),
  ).rejects.toThrow('人物');
  f.context().characters!.current.versionId = randomUUID();
  await expect(f.service.prepare(f.task)).rejects.toThrow('复核');
  expect(f.generate).not.toHaveBeenCalled();
  expect(f.request).not.toHaveBeenCalled();
});

test('a source change during generation or cancellation cannot overwrite formal work', async () => {
  const f = await fixture();
  f.generate.mockImplementationOnce(async () => {
    f.context().characterVisual!.current.versionId = randomUUID();
    return positive();
  });
  await expect(f.service.prepare(f.task)).rejects.toThrow('已变化');
  expect(f.request).not.toHaveBeenCalled();
  const abort = new AbortController();
  f.generate.mockImplementationOnce(async () => {
    abort.abort();
    return positive();
  });
  await expect(f.service.prepare({ ...f.task, signal: abort.signal })).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
});

test('invalid output fails once without a blind creative retry', async () => {
  const f = await fixture();
  f.generate.mockResolvedValueOnce(positive('这是一段中文说明，不是英文图片提示词。'));
  await expect(f.service.prepare(f.task)).rejects.toThrow();
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.request).not.toHaveBeenCalled();
});

test('a hung model times out, receives cancellation, releases the lock, and cannot save a late result', async () => {
  const f = await fixture(50);
  let late!: (value: unknown) => void;
  const pending = new Promise<unknown>((resolve) => {
    late = resolve;
  });
  f.generate.mockImplementationOnce(() => pending);
  await expect(f.service.prepare(f.task)).rejects.toThrow('超时');
  const modelTask = (f.generate.mock.calls[0] as unknown as [unknown, CharacterPromptTask])[1];
  expect(modelTask.signal.aborted).toBe(true);
  expect(f.request).not.toHaveBeenCalled();
  const saved = await f.service.prepare(f.task);
  expect(saved).toMatchObject({ status: 'saved', versionNumber: 2 });
  late(positive('A late portrait that must never replace the newer result.'));
  await new Promise((resolve) => setImmediate(resolve));
  expect(f.request).toHaveBeenCalledTimes(1);
  const records = await readdir(join(f.root, f.task.projectId));
  const audits = await Promise.all(
    records.map(async (p) => JSON.parse(await readFile(join(f.root, f.task.projectId, p), 'utf8'))),
  );
  expect(audits).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ status: 'failed', error: expect.stringContaining('超时') }),
    ]),
  );
});

test('cancellation stops waiting for an unresponsive model and concurrent requests do not start another call', async () => {
  const f = await fixture();
  const abort = new AbortController();
  let started!: () => void;
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  let rejectLate!: (error: Error) => void;
  f.generate.mockImplementationOnce(() => {
    started();
    return new Promise((_, reject) => {
      rejectLate = reject;
    });
  });
  const run = f.service.prepare({ ...f.task, signal: abort.signal });
  const rejected = expect(run).rejects.toThrow('cancelled test');
  await entered;
  await expect(f.service.prepare(f.task)).rejects.toThrow('已有');
  expect(f.generate).toHaveBeenCalledTimes(1);
  abort.abort(new Error('cancelled test'));
  await rejected;
  expect(f.request).not.toHaveBeenCalled();
  rejectLate(new Error('late provider failure'));
  expect(await f.service.prepare(f.task)).toMatchObject({ status: 'saved' });
});

test('cache receipts must match the current document, target and shape before reuse', async () => {
  const f = await fixture();
  const saved = await f.service.prepare(f.task);
  const directory = join(f.root, f.task.projectId);
  const path = join(
    directory,
    (await readdir(directory)).find((p) => p !== `${saved.runId}.json`)!,
  );
  const cached = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(
    path,
    JSON.stringify({ ...cached, receipt: { ...cached.receipt, versionId: randomUUID() } }),
  );
  expect(await f.service.prepare(f.task)).toMatchObject({ reused: false, versionNumber: 3 });
  const current = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...current, receipt: { status: 'saved' } }));
  expect(await f.service.prepare(f.task)).toMatchObject({ reused: false, versionNumber: 4 });
  expect(f.generate).toHaveBeenCalledTimes(3);
});

test('a cache write failure after saving reports the saved version and removes temporary files', async () => {
  const f = await fixture();
  const first = await f.service.prepare(f.task);
  const directory = join(f.root, f.task.projectId);
  const path = join(
    directory,
    (await readdir(directory)).find((p) => p !== `${first.runId}.json`)!,
  );
  f.generate.mockImplementationOnce(async () => {
    await rm(path);
    await mkdir(path);
    return positive('A revised portrait in warm, soft light.');
  });
  expect(
    await f.service.prepare({ ...f.task, input: { ...f.task.input, regenerate: true } }),
  ).toMatchObject({
    status: 'saved',
    versionNumber: 3,
    cacheWarning: expect.any(String),
  });
  expect(f.request).toHaveBeenCalledTimes(2);
  expect((await readdir(directory)).some((p) => p.endsWith('.tmp'))).toBe(false);
});

test.each(['before-save', 'after-save'] as const)(
  'replays only the save after a transport timeout %s without another model call',
  async (phase) => {
    const f = await fixture();
    const save = f.request.getMockImplementation()!;
    f.request.mockImplementationOnce(async (command) => {
      if (phase === 'after-save') {
        const receipt = await save(command);
        f.request.mockImplementationOnce(async (retry) => {
          expect(retry.payload).toEqual(command.payload);
          return {
            ...receipt,
            requestId: retry.requestId,
            result: { ...receipt.result, replayed: true },
          };
        });
      }
      throw new KernelClientError('KERNEL_TIMEOUT', 'Lost save acknowledgement');
    });
    expect(await f.service.prepare(f.task)).toMatchObject({ status: 'saved', versionNumber: 2 });
    expect(f.generate).toHaveBeenCalledTimes(1);
    expect(f.request).toHaveBeenCalledTimes(2);
    expect(f.request.mock.calls[0]![0].payload).toEqual(f.request.mock.calls[1]![0].payload);
    expect(f.request.mock.calls[0]![0].requestId).not.toEqual(
      f.request.mock.calls[1]![0].requestId,
    );
  },
);

test('a repeated save timeout is bounded, and a definite failure is never automatically retried', async () => {
  const f = await fixture();
  f.request.mockRejectedValue(new KernelClientError('KERNEL_TIMEOUT', 'Save timeout'));
  await expect(f.service.prepare(f.task)).rejects.toThrow('保存结果尚未确认');
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.request).toHaveBeenCalledTimes(2);
  const directory = join(f.root, f.task.projectId);
  const audit = JSON.parse(await readFile(join(directory, (await readdir(directory))[0]!), 'utf8'));
  expect(audit).toMatchObject({ status: 'save_unconfirmed', command: f.request.mock.calls[0]![0] });
  f.request
    .mockClear()
    .mockRejectedValue(new KernelClientError('KERNEL_UNAVAILABLE', 'Kernel unavailable'));
  await expect(f.service.prepare(f.task)).rejects.toThrow('保存结果尚未确认');
  expect(f.request).toHaveBeenCalledTimes(1);
});
