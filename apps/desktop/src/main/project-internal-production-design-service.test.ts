import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { InternalCreationTaskService, type InternalCreationTask } from './internal-creation-task';
import {
  ProjectInternalProductionDesignService,
  developProductionDesignSchema,
} from './project-internal-production-design-service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
const prop = (name: string) => ({
  propKey: name,
  propName: name,
  description: '黄铜店门钥匙',
  form: '单片钥匙带红色圆环',
  materials: ['黄铜'],
  palette: ['暗金', '红'],
  markings: ['无刻字'],
  scaleReference: '成人手掌可以握住',
  function: '开门',
  defaultCondition: '旧而可用',
  immutableConstraints: ['保留红环'],
  unresolvedFacts: [],
});
const location = {
  locationKey: '修伞铺',
  locationName: '修伞铺',
  description: '旧店',
  architecture: '平房',
  materials: ['木'],
  palette: ['棕'],
  spatialLayout: '柜台位于门左侧',
  entrances: ['从街边进门'],
  sightlines: ['柜台可见门口'],
  lightingRules: '暖灯',
  environmentRules: '雨声可闻',
  immutableConstraints: [],
  unresolvedFacts: [],
};
const state = (name: string) => ({
  propName: name,
  entryPosition: '柜台',
  entryHolderCharacterKey: null,
  entryCondition: '干燥',
  exitPosition: '柜台',
  exitHolderCharacterKey: null,
  exitCondition: '干燥',
  changeEvidence: '留在柜台。',
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'production-design-'));
  roots.push(root);
  const version = randomUUID();
  const series = {
    project: { name: '雨停之前' },
    story: null,
    characters: null,
    characterRelationships: null,
    storylines: [],
    screenplays: [
      {
        documentId: randomUUID(),
        current: {
          versionId: version,
          content: {
            episodeNumber: 1,
            scenes: [
              {
                sceneKey: 'shop',
                location: '修伞铺',
                elements: [{ kind: 'action', text: '钥匙和工具留在柜台上。' }],
              },
              {
                sceneKey: 'outside',
                location: '雨棚',
                elements: [{ kind: 'action', text: '街上继续下雨。' }],
              },
            ],
          },
        },
      },
    ],
  };
  const production = {
    document: {
      documentId: randomUUID(),
      current: {
        versionId: randomUUID(),
        versionNumber: 1,
        content: {
          locations: [structuredClone(location)],
          props: [prop('钥匙'), prop('工具')],
          sceneStates: [
            {
              episodeNumber: 1,
              sceneKey: 'shop',
              locationKey: '修伞铺',
              sourceVersionId: version,
              lighting: '暖灯',
              weather: '雨夜',
              setDressingChanges: [],
              characterStates: [],
              propStates: [state('钥匙'), state('工具')],
              unresolvedFacts: [],
            },
          ],
        },
      },
    },
    versions: [],
    scenes: [],
    characters: [],
  };
  let output: unknown = { description: '系红环的黄铜店门钥匙。' };
  const generate = vi.fn(async (request: { outputTool: { name: string } }) =>
    request.outputTool.name === 'submit_creation_review'
      ? { issues: [], uncertainties: [] }
      : structuredClone(output),
  );
  const save = vi.fn(async (input: Record<string, unknown>) => {
    const doc = production.document;
    if (input.kind === 'prop') {
      const row = doc.current.content.props.find((p) => p.propName === input.propName)!;
      for (const key of Object.keys(row))
        if (Object.hasOwn(input, key)) Object.assign(row, { [key]: input[key] });
    } else if (input.kind === 'location')
      doc.current.content.locations.push({
        ...location,
        locationName: input.locationName as string,
        locationKey: input.locationName as string,
      });
    else
      Object.assign(doc.current.content.sceneStates[0]!, {
        propStates: input.propStates,
        sourceVersionId: version,
      });
    doc.current.versionId = randomUUID();
    doc.current.versionNumber += 1;
    return { document: doc, replayed: false, changed: true };
  });
  const sources = {
    production: async () => structuredClone(production),
    series: async () => structuredClone(series),
    save,
  };
  const runner = new InternalCreationTaskService({
    root,
    generate,
    modelConfigurationKey: async () => 'test',
  });
  const service = new ProjectInternalProductionDesignService(
    runner,
    sources as unknown as ConstructorParameters<typeof ProjectInternalProductionDesignService>[1],
  );
  const task: InternalCreationTask = {
    projectId: randomUUID(),
    parentTaskId: randomUUID(),
    instruction: '只简化钥匙描述，保留其他设定。',
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    signal: new AbortController().signal,
  };
  const input = developProductionDesignSchema.parse({
    kind: 'prop',
    name: '钥匙',
    fields: ['description'],
  });
  return {
    service,
    task,
    input,
    production,
    series,
    save,
    generate,
    setOutput: (value: unknown) => {
      output = value;
    },
  };
}

test('scoped prop creation receives formal context, preserves other fields and reuses exact saved result', async () => {
  const f = await fixture();
  const before = structuredClone(f.production.document.current.content);
  const result = await f.service.develop(f.task, f.input);
  expect(result).toMatchObject({
    status: 'saved',
    preview: { description: '系红环的黄铜店门钥匙。' },
    mediaGenerated: false,
  });
  expect(f.save.mock.calls[0]![0]).toMatchObject({
    expectedSourceVersions: [
      {
        documentId: f.series.screenplays[0]!.documentId,
        versionId: f.series.screenplays[0]!.current.versionId,
      },
    ],
    ...Object.fromEntries(Object.entries(before.props[0]!).filter(([key]) => key !== 'propKey')),
    description: '系红环的黄铜店门钥匙。',
  });
  expect(f.production.document.current.content.props[1]).toEqual(before.props[1]);
  expect(await f.service.develop(f.task, f.input)).toMatchObject({ reused: true });
  expect(f.generate).toHaveBeenCalledTimes(2);
  expect(f.save).toHaveBeenCalledTimes(1);
});

test('scope errors and stale single-field scene updates stop before model usage', async () => {
  const f = await fixture();
  await expect(f.service.develop(f.task, { ...f.input, fields: ['lighting'] })).rejects.toThrow(
    '支持的字段',
  );
  await expect(f.service.develop(f.task, { ...f.input, fields: undefined })).rejects.toThrow(
    '指定字段',
  );
  f.production.document.current.content.sceneStates[0]!.sourceVersionId = randomUUID();
  await expect(
    f.service.develop(
      f.task,
      developProductionDesignSchema.parse({
        kind: 'scene_state',
        episodeNumber: 1,
        sceneNumber: 1,
        fields: ['lighting'],
      }),
    ),
  ).rejects.toThrow('完整复核');
  expect(f.generate).not.toHaveBeenCalled();
});

test('model cannot add fields or save against changed formal sources', async () => {
  const f = await fixture();
  f.setOutput({ description: '新描述', function: '新增剧情机关' });
  await expect(f.service.develop(f.task, f.input)).rejects.toThrow();
  expect(f.save).not.toHaveBeenCalled();
  const g = await fixture();
  g.generate.mockImplementationOnce(async () => {
    g.series.screenplays[0]!.current.versionId = randomUUID();
    return { description: '旧来源候选' };
  });
  await expect(g.service.develop(g.task, g.input)).rejects.toThrow('正式来源已变化');
  expect(g.save).not.toHaveBeenCalled();
});

test('scene subject patch cannot overwrite a different prop state', async () => {
  const f = await fixture();
  const other = structuredClone(
    f.production.document.current.content.sceneStates[0]!.propStates[1],
  );
  f.setOutput({ propStates: [{ ...state('钥匙'), changeEvidence: '钥匙始终留在柜台。' }] });
  const input = developProductionDesignSchema.parse({
    kind: 'scene_state',
    episodeNumber: 1,
    sceneNumber: 1,
    fields: ['propStates'],
    subject: '钥匙',
  });
  await f.service.develop(f.task, input);
  expect(f.production.document.current.content.sceneStates[0]!.propStates[1]).toEqual(other);
  expect(f.production.document.current.content.sceneStates[0]!.propStates[0]!.changeEvidence).toBe(
    '钥匙始终留在柜台。',
  );
  f.setOutput({ propStates: [{ ...state('工具'), changeEvidence: '越界' }] });
  await expect(
    f.service.develop({ ...f.task, instruction: '再简化钥匙状态' }, input),
  ).rejects.toThrow();
  expect(f.save).toHaveBeenCalledTimes(1);
});

test('first location creation can checkpoint its new head after saving without demanding an edit scope', async () => {
  const f = await fixture();
  const { locationKey: _key, locationName: _name, ...fields } = location;
  void _key;
  void _name;
  f.setOutput(fields);
  const result = await f.service.develop(
    f.task,
    developProductionDesignSchema.parse({ kind: 'location', name: '雨棚' }),
  );
  expect(result).toMatchObject({ status: 'saved', version: 2 });
  expect(result.recoveryWarning).toBeUndefined();
  expect(
    f.production.document.current.content.locations.some((l) => l.locationName === '雨棚'),
  ).toBe(true);
});
