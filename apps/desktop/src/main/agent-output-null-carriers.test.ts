import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';
import { normalizeAgentOutputNullCarriers } from './agent-output-null-carriers';

const nullable = {
  anyOf: [
    {
      type: 'object',
      required: ['target'],
      properties: { target: { type: 'integer', enum: [0, 1] } },
      additionalProperties: false,
    },
    { type: 'null' },
  ],
};
const schema = {
  type: 'object',
  required: ['changes'],
  properties: {
    changes: {
      type: 'array',
      items: {
        anyOf: [0, 1].map((index) => ({
          type: 'object',
          required: ['index', 'value'],
          properties: { index: { const: index }, value: nullable },
          additionalProperties: false,
        })),
      },
    },
  },
  additionalProperties: false,
};
const validate = new Ajv2020({ strict: false }).compile(schema);
it('decodes exact nullable carriers across agreeing target variants without selecting references', () => {
  const original = {
    changes: [
      { index: 0, value: { $text: 'null' } },
      { index: 1, value: { $text: 'null' } },
    ],
  };
  const copy = structuredClone(original),
    result = normalizeAgentOutputNullCarriers(original, schema);
  expect(result).toEqual({
    output: {
      changes: [
        { index: 0, value: null },
        { index: 1, value: null },
      ],
    },
    paths: ['$/changes/0/value', '$/changes/1/value'],
  });
  expect(original).toEqual(copy);
  expect(validate(result.output)).toBe(true);
  const wrong = normalizeAgentOutputNullCarriers(
    { changes: [{ index: 999, value: { $text: 'null' } }] },
    schema,
  );
  expect(validate(wrong.output)).toBe(false);
  expect(
    validate(
      normalizeAgentOutputNullCarriers({ changes: [{ value: { $text: 'null' } }] }, schema).output,
    ),
  ).toBe(false);
});
it.each([
  'null',
  'NULL',
  { $text: 'NULL' },
  { $text: ' null ' },
  { $text: 'null', target: 0 },
  { $text: 0 },
])('does not infer a null from other representations (%j)', (value) => {
  const original = { changes: [{ index: 0, value }] };
  expect(normalizeAgentOutputNullCarriers(original, schema)).toEqual({
    output: original,
    paths: [],
  });
});
it.each([
  { type: 'object', properties: { $text: { type: 'string' } }, additionalProperties: false },
  { anyOf: [{ type: 'null' }, { type: 'object' }] },
  {
    anyOf: [
      { type: 'null' },
      { type: 'object', properties: { $text: { type: 'string' } }, additionalProperties: false },
    ],
  },
  {
    anyOf: [
      { type: 'null' },
      {
        type: 'object',
        properties: {},
        patternProperties: { '.*': {} },
        additionalProperties: false,
      },
    ],
  },
  { type: 'string' },
  {
    anyOf: [
      { type: 'object', properties: { value: nullable } },
      { type: 'object', properties: { value: { type: 'object' } } },
    ],
  },
])('keeps business objects and ambiguous branches unchanged (%j)', (shape) => {
  const original = { $text: 'null' };
  const input = { value: original };
  const root = { type: 'object', properties: { value: shape } };
  expect(normalizeAgentOutputNullCarriers(input, root)).toEqual({ output: input, paths: [] });
});
it('does not traverse unknown properties or disagreeing nullable variants', () => {
  const value = { item: { $text: 'null' } };
  const input = { value, unknown: { $text: 'null' } };
  const root = {
    type: 'object',
    properties: {
      value: {
        anyOf: [
          { type: 'object', properties: { item: nullable } },
          { type: 'object', properties: { item: { type: 'object' } } },
        ],
      },
    },
  };
  expect(normalizeAgentOutputNullCarriers(input, root)).toEqual({ output: input, paths: [] });
});
