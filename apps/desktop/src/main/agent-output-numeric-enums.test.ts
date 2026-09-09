import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';
import { normalizeAgentOutputNumericEnums } from './agent-output-numeric-enums';

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['evidence', 'dialogue'],
  properties: {
    evidence: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['shotIndex', 'field'],
        properties: {
          shotIndex: { type: 'number', enum: [0, 1, 2] },
          field: { type: 'string', enum: ['action', 'entry'] },
        },
        allOf: [
          {
            if: { properties: { shotIndex: { const: 0 } } },
            then: { properties: { field: { const: 'action' } } },
          },
        ],
      },
    },
    dialogue: { type: 'string' },
  },
};
const validate = new Ajv2020({ strict: false }).compile(schema);

it('normalizes exact enum encodings without changing evidence selections or source strings', () => {
  const original = {
    evidence: [
      { shotIndex: '0', field: 'action' },
      { shotIndex: '2', field: 'entry' },
    ],
    dialogue: '0',
  };
  const normalized = normalizeAgentOutputNumericEnums(original, schema);
  expect(validate(original)).toBe(false);
  expect(validate(normalized.output)).toBe(true);
  expect(normalized.output).toEqual({
    evidence: [
      { shotIndex: 0, field: 'action' },
      { shotIndex: 2, field: 'entry' },
    ],
    dialogue: '0',
  });
  expect(normalized.normalizations).toEqual([
    { path: '$/evidence/0/shotIndex', received: '0', value: 0 },
    { path: '$/evidence/1/shotIndex', received: '2', value: 2 },
  ]);
  expect(original.evidence[0]!.shotIndex).toBe('0');
});

it.each(['3', '00', ' 0', '0.0', '0e0', '-0', '', 'false'])(
  'leaves noncanonical or undeclared enum selection %j rejected',
  (shotIndex) => {
    const original = { evidence: [{ shotIndex, field: 'action' }], dialogue: '0' };
    const normalized = normalizeAgentOutputNumericEnums(original, schema);
    expect(normalized.output).toEqual(original);
    expect(normalized.normalizations).toEqual([]);
    expect(validate(normalized.output)).toBe(false);
  },
);

it('does not turn a format correction into permission to bypass conditional evidence constraints', () => {
  const normalized = normalizeAgentOutputNumericEnums(
    { evidence: [{ shotIndex: '0', field: 'entry' }], dialogue: '0' },
    schema,
  );
  expect(validate(normalized.output)).toBe(false);
});

it('does not infer ordinary numbers, union branches, defaults, booleans or text IDs', () => {
  const original = {
    ordinary: '1',
    union: '1',
    missing: null,
    flag: 'false',
    id: '1',
    constant: '1',
    mixed: '1',
  };
  const normalized = normalizeAgentOutputNumericEnums(original, {
    type: 'object',
    properties: {
      ordinary: { type: 'integer' },
      union: { anyOf: [{ type: 'integer', const: 1 }, { type: 'string' }] },
      missing: { type: 'integer', const: 1, default: 1 },
      flag: { type: 'boolean' },
      id: { type: 'string', enum: ['1'] },
      constant: { type: 'integer', const: 1 },
      mixed: { type: ['integer', 'string'], enum: [1, '1'] },
    },
  });
  expect(normalized.output).toEqual({ ...original, constant: 1 });
  expect(normalized.normalizations).toHaveLength(1);
});
