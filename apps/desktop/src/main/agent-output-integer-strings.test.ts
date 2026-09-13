import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';
import { normalizeAgentOutputIntegerStrings } from './agent-output-integer-strings';

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['targetDurationMilliseconds', 'dialogue', 'nullableDurationMilliseconds'],
  properties: {
    targetDurationMilliseconds: { type: 'integer', minimum: 100, maximum: 120_000 },
    dialogue: { type: 'string' },
    nullableDurationMilliseconds: {
      anyOf: [{ type: 'integer', minimum: 100 }, { type: 'null' }],
    },
  },
};
const validate = new Ajv2020({ strict: false }).compile(schema);

it('normalizes canonical integer strings at unambiguous integer fields', () => {
  const original = {
    targetDurationMilliseconds: '6000',
    dialogue: '6000',
    nullableDurationMilliseconds: '5000',
  };
  const normalized = normalizeAgentOutputIntegerStrings(original, schema);

  expect(validate(original)).toBe(false);
  expect(validate(normalized.output)).toBe(true);
  expect(normalized.output).toEqual({
    targetDurationMilliseconds: 6_000,
    dialogue: '6000',
    nullableDurationMilliseconds: 5_000,
  });
  expect(normalized.normalizations).toEqual([
    { path: '$/targetDurationMilliseconds', received: '6000', value: 6_000 },
    { path: '$/nullableDurationMilliseconds', received: '5000', value: 5_000 },
  ]);
  expect(original.targetDurationMilliseconds).toBe('6000');
});

it.each(['00', ' 100', '100.0', '1e3', '-0', '9007199254740992'])(
  'leaves noncanonical integer encoding %j rejected',
  (targetDurationMilliseconds) => {
    const original = {
      targetDurationMilliseconds,
      dialogue: '6000',
      nullableDurationMilliseconds: null,
    };
    const normalized = normalizeAgentOutputIntegerStrings(original, schema);
    expect(normalized.output).toEqual(original);
    expect(normalized.normalizations).toEqual([]);
    expect(validate(normalized.output)).toBe(false);
  },
);

it('does not bypass bounds, multiples, enums or constants', () => {
  const original = {
    belowMilliseconds: '99',
    aboveMilliseconds: '11',
    oddMilliseconds: '7',
    wrongEnumMilliseconds: '3',
    wrongConstMilliseconds: '2',
  };
  const normalized = normalizeAgentOutputIntegerStrings(original, {
    type: 'object',
    properties: {
      belowMilliseconds: { type: 'integer', minimum: 100 },
      aboveMilliseconds: { type: 'integer', exclusiveMaximum: 11 },
      oddMilliseconds: { type: 'integer', multipleOf: 2 },
      wrongEnumMilliseconds: { type: 'integer', enum: [1, 2] },
      wrongConstMilliseconds: { type: 'integer', const: 1 },
    },
  });
  expect(normalized.output).toEqual(original);
  expect(normalized.normalizations).toEqual([]);
});

it('does not choose ambiguous unions or coerce numbers, booleans and text', () => {
  const original = {
    integerOrTextMilliseconds: '1',
    twoIntegerBranchesMilliseconds: '1',
    numberMilliseconds: '1',
    flagMilliseconds: '1',
    id: '1',
    shotIndex: '1',
  };
  const normalized = normalizeAgentOutputIntegerStrings(original, {
    type: 'object',
    properties: {
      integerOrTextMilliseconds: { anyOf: [{ type: 'integer' }, { type: 'string' }] },
      twoIntegerBranchesMilliseconds: {
        oneOf: [{ type: 'integer', minimum: 0 }, { type: 'integer', maximum: 10 }],
      },
      numberMilliseconds: { type: 'number' },
      flagMilliseconds: { type: 'boolean' },
      id: { type: 'string' },
      shotIndex: { type: 'integer' },
    },
  });
  expect(normalized.output).toEqual(original);
  expect(normalized.normalizations).toEqual([]);
});

it('traverses nested arrays while preserving unrelated creative fields', () => {
  const normalized = normalizeAgentOutputIntegerStrings(
    {
      scenes: [
        {
          heading: '夜，报馆',
          elements: [
            { kind: 'action', text: '门被推开。' },
            { kind: 'dialogue', text: '六千。', targetDurationMilliseconds: '6000' },
          ],
        },
      ],
    },
    {
      type: 'object',
      properties: {
        scenes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              elements: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    kind: { type: 'string' },
                    text: { type: 'string' },
                    targetDurationMilliseconds: {
                      anyOf: [
                        { type: 'integer', minimum: 100, maximum: 120_000 },
                        { type: 'null' },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  );

  expect(normalized.output).toEqual({
    scenes: [
      {
        heading: '夜，报馆',
        elements: [
          { kind: 'action', text: '门被推开。' },
          { kind: 'dialogue', text: '六千。', targetDurationMilliseconds: 6_000 },
        ],
      },
    ],
  });
  expect(normalized.normalizations).toEqual([
    {
      path: '$/scenes/0/elements/1/targetDurationMilliseconds',
      received: '6000',
      value: 6_000,
    },
  ]);
});
