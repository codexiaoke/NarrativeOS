import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { PROTOCOL_VERSION, type SeriesCreativeDocumentContext } from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import {
  CharacterPromptPreparationService,
  prepareCharacterPromptSchema,
  type CharacterPromptTask,
} from './character-prompt-preparation';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'nos-prompt-preparation-'));
  directories.push(root);
  const projectId = randomUUID();
  const now = new Date().toISOString();
  const story = { documentId: randomUUID(), current: { versionId: randomUUID() } };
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
  const generate = vi.fn(async () => ({
    prompt:
      'A young man with an oval face and short black hair, navy jacket, face close-up in soft light.',
  }));
  const service = new CharacterPromptPreparationService({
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
    return { prompt: 'A portrait with soft light.' };
  });
  await expect(f.service.prepare(f.task)).rejects.toThrow('已变化');
  expect(f.request).not.toHaveBeenCalled();
  const abort = new AbortController();
  f.generate.mockImplementationOnce(async () => {
    abort.abort();
    return { prompt: 'A portrait with soft light.' };
  });
  await expect(f.service.prepare({ ...f.task, signal: abort.signal })).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
});

test('invalid output fails once without a blind creative retry', async () => {
  const f = await fixture();
  f.generate.mockResolvedValueOnce({ prompt: '这是一段中文说明，不是英文图片提示词。' });
  await expect(f.service.prepare(f.task)).rejects.toThrow();
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.request).not.toHaveBeenCalled();
});
