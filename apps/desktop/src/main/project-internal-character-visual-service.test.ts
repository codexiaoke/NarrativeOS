import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type {
  SeriesCreativeDocumentContext,
  CreativeDocumentWriteCharacterVisualsRequest,
} from '@narrativeos/contracts';
import { InternalCreationTaskService, type InternalCreationTask } from './internal-creation-task';
import {
  ProjectInternalCharacterVisualService,
  developCharacterVisualSchema,
} from './project-internal-character-visual-service';
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true })));
});
const profile = {
  motionStyle: 'restrained',
  paletteMood: 'muted',
  realismLevel: 'natural',
  renderTechnique: 'photography',
  styleFamily: 'realistic drama',
  visualMedium: 'live_action' as const,
  storyWorld: {
    city: null,
    climate: null,
    country: null,
    culturalNotes: [],
    era: 'contemporary',
    locality: null,
    mode: 'fictional' as const,
    region: null,
    seasons: [],
  },
};
const direction = {
  ageAppearance: 'young adult',
  bodyProportions: 'lean',
  complexion: 'warm skin',
  facialStructure: 'oval face',
  identityMarkers: [],
  immutableConstraints: ['preserve identity'],
  stableHair: 'short black hair',
  accessories: [],
  condition: 'dry',
  makeup: 'none',
  wardrobe: ['old dark gray cotton work jacket with worn cuffs'],
};
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'internal-visual-'));
  roots.push(root);
  const doc = (content: unknown) => ({
    documentId: randomUUID(),
    current: { versionId: randomUUID(), versionNumber: 1, content, dependencies: [] },
  });
  const visual = (key: string) => ({
    characterId: randomUUID(),
    characterKey: key,
    name: key === 'lin' ? '小林' : '梅姨',
    identity: {
      ageAppearance: direction.ageAppearance,
      bodyProportions: direction.bodyProportions,
      complexion: direction.complexion,
      facialStructure: direction.facialStructure,
      identityMarkers: [],
      immutableConstraints: ['preserve identity'],
      stableHair: direction.stableHair,
    },
    look: {
      lookId: randomUUID(),
      label: '工作装',
      hair: 'short black hair',
      accessories: [],
      condition: 'dry',
      makeup: 'none',
      wardrobe: direction.wardrobe,
    },
    prompts: [
      {
        view: 'face_closeup',
        status: 'confirmed',
        effectivePositivePrompt: 'large prompt not needed in creation context',
      },
    ],
  });
  const data = {
    project: {
      name: '雨停之前',
      contentFormTermId: 'nos.delivery.form.film',
      creativeBrief: { content: { presentation: 'live-action' } },
    },
    story: doc({ world: { era: '当代' } }),
    characters: doc({
      characters: [
        { characterKey: 'lin', name: '小林', appearance: { everydayStyle: '深色工装' } },
        { characterKey: 'mei', name: '梅姨', appearance: { everydayStyle: '围裙' } },
      ],
    }),
    characterRelationships: null,
    storylines: [],
    screenplays: [],
    characterVisual: doc({
      projectProfile: profile,
      summary: '两个人',
      characters: [visual('lin'), visual('mei')],
    }),
  } as unknown as SeriesCreativeDocumentContext;
  data.characterVisual!.current.dependencies = [data.story!, data.characters!].map((d) => ({
    targetDocumentId: d.documentId,
    targetVersionId: d.current.versionId,
    dependencyKind: 'source',
  }));
  const generate = vi.fn(async (request: { outputTool: { name: string }; userPrompt: string }) =>
    request.outputTool.name === 'submit_creation_review'
      ? { issues: [], uncertainties: [] }
      : { wardrobe: ['dark gray cotton work jacket with worn cuffs'] },
  );
  const runner = new InternalCreationTaskService({
    root,
    modelConfigurationKey: async () => 'm3',
    generate,
  });
  const save = vi.fn(async (input: CreativeDocumentWriteCharacterVisualsRequest['payload']) => {
    const old = data.characterVisual;
    data.characterVisual = {
      ...old,
      documentId: old?.documentId ?? randomUUID(),
      current: {
        ...old?.current,
        versionId: randomUUID(),
        versionNumber: (old?.current.versionNumber ?? 0) + 1,
        dependencies: [data.story!, data.characters!].map((d) => ({
          targetDocumentId: d.documentId,
          targetVersionId: d.current.versionId,
          dependencyKind: 'source',
        })),
        content: {
          projectProfile: input.projectProfile,
          summary: '两个人',
          characters: input.characterDirections.map((d) => ({
            ...visual(d.characterKey),
            look: { ...visual(d.characterKey).look, wardrobe: d.wardrobe },
          })),
        },
      },
    } as never;
    return { ok: true, result: { document: data.characterVisual, replayed: false } } as never;
  });
  const service = new ProjectInternalCharacterVisualService(runner, {
    load: async () => data,
    save,
  });
  const task: InternalCreationTask = {
    projectId: randomUUID(),
    parentTaskId: randomUUID(),
    instruction: '精简小林服装描述，保留颜色面料与旧袖口',
    originalRequest: '精简小林服装描述，保留颜色面料与旧袖口',
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    signal: new AbortController().signal,
  };
  return { data, generate, save, service, task };
}
test('loads formal context once internally, limits output fields, reviews, pins versions and reuses a saved receipt', async () => {
  const f = await fixture();
  const previous = structuredClone(f.data.characterVisual);
  const input = developCharacterVisualSchema.parse({ character: '小林', fields: ['wardrobe'] });
  const result = await f.service.develop(f.task, input);
  expect(f.generate).toHaveBeenCalledTimes(2);
  expect(f.generate.mock.calls[0]![0].userPrompt).not.toContain('large prompt not needed');
  expect(f.generate.mock.calls[0]![0].userPrompt).toContain(f.task.originalRequest);
  expect(f.save).toHaveBeenCalledTimes(1);
  expect(f.save.mock.calls[0]![0]).toMatchObject({
    targetCharacterKeys: ['lin'],
    expectedCurrentVersionId: previous!.current.versionId,
    characterDirections: [
      {
        ...direction,
        characterKey: 'lin',
        wardrobe: ['dark gray cotton work jacket with worn cuffs'],
      },
    ],
  });
  expect(f.save.mock.calls[0]![0].expectedSourceVersions).toContainEqual({
    documentId: f.data.story!.documentId,
    versionId: f.data.story!.current.versionId,
  });
  expect(result).toMatchObject({
    status: 'saved',
    changes: [
      {
        character: '小林',
        fields: [{ field: 'wardrobe', after: ['dark gray cotton work jacket with worn cuffs'] }],
      },
    ],
  });
  expect(await f.service.develop(f.task, input)).toMatchObject({ reused: true });
  expect(f.generate).toHaveBeenCalledTimes(2);
});
test('does not save a new visual version when the model returns no actual change', async () => {
  const f = await fixture();
  f.generate.mockImplementation(async (request: { outputTool: { name: string } }) =>
    request.outputTool.name === 'submit_creation_review'
      ? ({ issues: [], uncertainties: [] } as never)
      : ({ wardrobe: direction.wardrobe } as never),
  );
  const result = await f.service.develop(
    { ...f.task, instruction: '核对现有服装但没有提出修改' },
    developCharacterVisualSchema.parse({ character: '小林', fields: ['wardrobe'] }),
  );
  expect(result).toMatchObject({ status: 'reused', changes: [{ fields: [] }] });
  expect(f.save).not.toHaveBeenCalled();
});
test('rejects missing scope, medium changes and stale sources before spending tokens', async () => {
  const f = await fixture();
  await expect(
    f.service.develop(f.task, developCharacterVisualSchema.parse({ character: '小林' })),
  ).rejects.toThrow('须指定');
  await expect(
    f.service.develop(f.task, developCharacterVisualSchema.parse({ fields: ['wardrobe'] })),
  ).rejects.toThrow('需指定');
  await expect(
    f.service.develop(
      f.task,
      developCharacterVisualSchema.parse({
        character: '小林',
        fields: ['wardrobe'],
        visualMedium: 'two_d_animation',
      }),
    ),
  ).rejects.toThrow('不能改变');
  f.data.story!.current.versionId = randomUUID();
  await expect(
    f.service.develop(
      f.task,
      developCharacterVisualSchema.parse({ character: '小林', fields: ['wardrobe'] }),
    ),
  ).rejects.toThrow('来源已变化');
  expect(f.generate).not.toHaveBeenCalled();
});
test('rejects model changes to another character or field and blocks writes after source changes', async () => {
  const f = await fixture();
  const input = developCharacterVisualSchema.parse({ character: '小林', fields: ['wardrobe'] });
  f.generate.mockResolvedValueOnce({
    characters: { lin: { wardrobe: ['coat'], makeup: 'changed' } },
  } as never);
  await expect(f.service.develop(f.task, input)).rejects.toBeDefined();
  expect(f.save).not.toHaveBeenCalled();
  f.generate.mockImplementationOnce(async () => {
    f.data.story!.current.versionId = randomUUID();
    return { wardrobe: ['coat'] };
  });
  await expect(
    f.service.develop({ ...f.task, instruction: '换一种简化要求' }, input),
  ).rejects.toBeDefined();
  expect(f.save).not.toHaveBeenCalled();
});
test('first design uses project medium, requires complete directions and checkpoints after first save', async () => {
  const f = await fixture();
  f.data.characterVisual = null;
  f.generate.mockResolvedValueOnce({
    characters: { lin: direction, mei: direction },
    projectProfile: profile,
  } as never);
  const result = await f.service.develop(f.task, developCharacterVisualSchema.parse({}));
  expect(result).toMatchObject({ status: 'saved' });
  expect(f.save.mock.calls[0]![0].targetCharacterKeys).toBeUndefined();
  expect(f.save.mock.calls[0]![0].characterDirections).toHaveLength(2);
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('infers live action for a film when the creative brief omits presentation', async () => {
  const f = await fixture();
  f.data.characterVisual = null;
  f.data.project.creativeBrief = { content: {} } as never;
  f.generate.mockResolvedValueOnce({
    characters: { lin: direction },
    projectProfile: profile,
  } as never);

  const result = await f.service.develop(
    f.task,
    developCharacterVisualSchema.parse({ character: '小林' }),
  );

  expect(result).toMatchObject({ status: 'saved', mediaGenerated: false });
  expect(f.save.mock.calls[0]![0].projectProfile.visualMedium).toBe('live_action');
});

test('creates only the requested first character together with the project profile', async () => {
  const f = await fixture();
  f.data.characterVisual = null;
  f.generate.mockResolvedValueOnce({
    characters: { lin: direction },
    projectProfile: profile,
  } as never);
  const result = await f.service.develop(
    f.task,
    developCharacterVisualSchema.parse({ character: '小林' }),
  );
  expect(result).toMatchObject({ status: 'saved', mediaGenerated: false });
  expect(f.save.mock.calls[0]![0]).toMatchObject({
    targetCharacterKeys: ['lin'],
    expectedCurrentVersionId: null,
    projectProfile: profile,
  });
  expect(f.save.mock.calls[0]![0].characterDirections).toEqual([
    { ...direction, characterKey: 'lin' },
  ]);
});

test('adds a missing character without requiring the existing cast to be rewritten', async () => {
  const f = await fixture();
  f.data.characterVisual!.current.content.characters =
    f.data.characterVisual!.current.content.characters.filter((c) => c.characterKey !== 'lin');
  f.generate.mockResolvedValueOnce(direction as never);
  await f.service.develop(f.task, developCharacterVisualSchema.parse({ character: '小林' }));
  expect(f.save.mock.calls[0]![0].characterDirections).toEqual([
    { ...direction, characterKey: 'lin' },
  ]);
  expect(f.save.mock.calls[0]![0].projectProfile).toEqual(profile);
});

test('rejects partial fields for an uninitialized character before generating or saving', async () => {
  const f = await fixture();
  f.data.characterVisual = null;
  await expect(
    f.service.develop(
      f.task,
      developCharacterVisualSchema.parse({ character: '小林', fields: ['wardrobe'] }),
    ),
  ).rejects.toMatchObject({
    code: 'VALIDATION_ERROR',
    message: expect.stringContaining('省略 fields'),
  });
  expect(f.generate).not.toHaveBeenCalled();
  expect(f.save).not.toHaveBeenCalled();
});
