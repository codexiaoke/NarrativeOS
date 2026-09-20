import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  assembleFlatProjectCreate,
  assembleFlatProjectUpdate,
  flatProjectArgumentsSchema,
  flatProjectCreateArgumentsSchema,
} from './flat-project-tools';

test('advertises only explicit project fields and assembles their internal groups', () => {
  const schema = z.toJSONSchema(flatProjectArgumentsSchema);
  for (const field of Object.values(schema.properties ?? {}))
    expect(field).not.toMatchObject({ type: 'object' });
  expect(
    assembleFlatProjectCreate({
      name: '渡口',
      genre: '家庭',
      exclusions: '不要失忆',
      structureKind: 'single',
      targetDurationSeconds: 600,
    }),
  ).toMatchObject({
    name: '渡口',
    creativeBrief: { genre: '家庭', exclusions: '不要失忆' },
    deliveryClassification: { structure: { kind: 'single', targetDurationSeconds: 600 } },
  });
  expect(
    assembleFlatProjectCreate({
      structureKind: 'series',
      targetEpisodeCount: 6,
      targetEpisodeDurationSeconds: 90,
    }),
  ).toMatchObject({
    deliveryClassification: {
      structure: { kind: 'series', targetEpisodeCount: 6, targetEpisodeDurationSeconds: 90 },
    },
  });
  expect(() => assembleFlatProjectCreate({ creativeBrief: { genre: '悬疑' } })).toThrow();
  expect(() => assembleFlatProjectUpdate({ deliveryClassification: '{}' })).toThrow();
});

test('requires an explicit complete structure when creating a project', () => {
  const schema = z.toJSONSchema(flatProjectCreateArgumentsSchema);
  expect(schema.required).toContain('structureKind');
  expect(() => assembleFlatProjectCreate({ name: '五分钟短片' })).toThrow(
    /structureKind/u,
  );
  expect(() => assembleFlatProjectCreate({ structureKind: 'single' })).toThrow(
    /targetDurationSeconds/u,
  );
  expect(() =>
    assembleFlatProjectCreate({
      structureKind: 'series',
      targetEpisodeCount: 24,
    }),
  ).toThrow(/targetEpisodeDurationSeconds/u);
});

test('preserves omitted project fields and rejects incompatible structure fields', () => {
  expect(assembleFlatProjectUpdate({ genre: '家庭悬疑', targetEpisodeCount: 6 })).toEqual({
    creativeBrief: { genre: '家庭悬疑' },
    deliveryClassification: { structure: { targetEpisodeCount: 6 } },
  });
  expect(assembleFlatProjectUpdate({ exclusions: '' })).toEqual({
    creativeBrief: { exclusions: '' },
  });
  expect(() => assembleFlatProjectUpdate({})).toThrow();
  expect(() =>
    assembleFlatProjectCreate({ structureKind: 'single', targetEpisodeCount: 6 }),
  ).toThrow();
  expect(() =>
    assembleFlatProjectUpdate({ structureKind: 'single', targetEpisodeDurationSeconds: 600 }),
  ).toThrow();
});
