import Ajv2020 from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';
import { normalizeAgentOutputJsonContainers } from './agent-output-json-containers';

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['characters', 'metadata', 'dialogue'],
  properties: {
    characters: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'limitations'],
        properties: {
          name: { type: 'string' },
          limitations: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    metadata: {
      anyOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['tags'],
          properties: { tags: { type: 'array', items: { type: 'string' } } },
        },
        { type: 'null' },
      ],
    },
    dialogue: { type: 'string' },
  },
};

it('decodes only JSON containers required by the schema', () => {
  const original = {
    characters: '[{"name":"陈兰","limitations":"[\\"不擅长直说\\"]"}]',
    metadata: '{"tags":["家庭"]}',
    dialogue: '["这句话必须保留为文本"]',
  };
  const normalized = normalizeAgentOutputJsonContainers(original, schema);
  const validate = new Ajv2020({ strict: false }).compile(schema);

  expect(normalized.output).toEqual({
    characters: [{ name: '陈兰', limitations: ['不擅长直说'] }],
    metadata: { tags: ['家庭'] },
    dialogue: original.dialogue,
  });
  expect(normalized.paths).toEqual(['$/characters', '$/characters/0/limitations', '$/metadata']);
  expect(validate(normalized.output)).toBe(true);
  expect(original.characters).toBeTypeOf('string');
});

it('does not parse invalid JSON, scalar JSON, or a union that also permits strings', () => {
  const original = {
    invalid: '[not-json]',
    scalar: 'null',
    ambiguous: '["still text"]',
  };
  const normalized = normalizeAgentOutputJsonContainers(original, {
    type: 'object',
    properties: {
      invalid: { type: 'array', items: { type: 'string' } },
      scalar: { anyOf: [{ type: 'array' }, { type: 'null' }] },
      ambiguous: { anyOf: [{ type: 'array' }, { type: 'string' }] },
    },
  });

  expect(normalized).toEqual({ output: original, paths: [] });
});

it('decodes a JSON object when every oneOf branch is an object schema', () => {
  const normalized = normalizeAgentOutputJsonContainers(
    { element: '{"kind":"action","text":"关灯。"}' },
    {
      type: 'object',
      properties: {
        element: {
          oneOf: [
            { type: 'object', properties: { kind: { const: 'action' }, text: { type: 'string' } } },
            {
              type: 'object',
              properties: { kind: { const: 'dialogue' }, text: { type: 'string' } },
            },
          ],
        },
      },
    },
  );

  expect(normalized.output).toEqual({ element: { kind: 'action', text: '关灯。' } });
  expect(normalized.paths).toEqual(['$/element']);
});

it('unwraps an exact entries wrapper serialized inside an array field', () => {
  const normalized = normalizeAgentOutputJsonContainers(
    { values: '{"entries":["一","二"]}' },
    {
      type: 'object',
      properties: { values: { type: 'array', items: { type: 'string' } } },
    },
  );

  expect(normalized.output).toEqual({ values: ['一', '二'] });
  expect(normalized.paths).toEqual(['$/values']);
});
